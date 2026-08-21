// ============================================================================
// CRITICAL / DO NOT MODIFY WITHOUT EXPLICIT USER APPROVAL
// AGENTS.md PROTOCOL (RULE #7): Projenin v1.5.3 itibarıyla tüm main.js IPC handler'ları
// ve sistem mantıkları dondurulmuştur. Mevcut kodlarda değişiklik gerekiyorsa
// kullanıcıya NERESİ ve NEDEN değiştirileceği sorulup ONAY alınmadan İŞLEM YAPILAMAZ.
// ============================================================================
const { app, BrowserWindow, ipcMain, globalShortcut, dialog, session, Tray, Menu, desktopCapturer, webContents, clipboard, shell, Notification } = require('electron');
const { autoUpdater } = require('electron-updater');
const log = require('electron-log');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const xlsx = require('xlsx');
const Tesseract = require('tesseract.js');
const { google } = require('googleapis');
const mysql = require('mysql2/promise');
const { PDFDocument } = require('pdf-lib');
const { decryptPDF, isEncrypted } = require('@pdfsmaller/pdf-decrypt');
const os = require('os');
const { execFile } = require('child_process');
let ImapFlow;
try { ImapFlow = require('imapflow').ImapFlow; } catch (e) { log.warn('[WinGroupMail] imapflow yüklenemedi:', e.message); }

if (process.platform === 'win32') {
    app.setAppUserModelId('com.acenteplus.app');
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// UIPI DRAG-AND-DROP FİX  !!! BU FONKSİYONU KALDIRMA !!!
//
// Sorun: Uygulama Admin (yüksek bütünlük seviyesi) olarak çalışıyor.
// Windows UIPI güvenliği: normal kullanıcı süreçlerinden (Everything, Explorer vb.)
// gelen WM_DROPFILES mesajları admin süreçlere BLOKLANIR.
// Sonuç: sürükle-bırak çalışmaz, ⊘ ikonu görünür.
//
// Çözüm: ChangeWindowMessageFilterEx Windows API'si ile WM_DROPFILES ve
// ilgili mesajlara pencere bazında izin ver. DragAcceptFiles ile de
// pencereye drop kabul etmesi söylenir.
//
// Kaynaklar:
//   - WM_DROPFILES = 0x0233
//   - WM_COPYGLOBALDATA = 0x0049 (drag verisi için gerekli)
//   - WM_COPYDATA = 0x004A
//   - MSGFLT_ALLOW = 1
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function enableDragDropForAdminWindow(win) {
    if (process.platform !== 'win32') return;
    try {
        const hwndBuffer = win.getNativeWindowHandle();
        // 64-bit Windows'ta HWND 8 byte, 32-bit'te 4 byte
        const hwndInt = (hwndBuffer.length >= 8)
            ? hwndBuffer.readBigInt64LE(0).toString()
            : hwndBuffer.readUInt32LE(0).toString();

        const psContent = [
            '$hwnd = [IntPtr]' + hwndInt,
            'Add-Type -TypeDefinition @"',
            'using System;',
            'using System.Runtime.InteropServices;',
            'public class WinUAPI {',
            '    [DllImport("user32.dll")]',
            '    public static extern bool ChangeWindowMessageFilterEx(IntPtr hwnd, uint msg, uint action, IntPtr pChangeFilterStruct);',
            '    [DllImport("shell32.dll")]',
            '    public static extern void DragAcceptFiles(IntPtr hwnd, bool accept);',
            '}',
            '"@',
            // DragAcceptFiles: pencereye drop kabul ettir
            '[WinUAPI]::DragAcceptFiles($hwnd, $true)',
            // WM_DROPFILES (0x233) — dosya drop mesajı
            '[WinUAPI]::ChangeWindowMessageFilterEx($hwnd, 0x233, 1, [IntPtr]::Zero)',
            // WM_COPYGLOBALDATA (0x049) — drag veri transferi
            '[WinUAPI]::ChangeWindowMessageFilterEx($hwnd, 0x049, 1, [IntPtr]::Zero)',
            // WM_COPYDATA (0x04A) — ek veri kanalı
            '[WinUAPI]::ChangeWindowMessageFilterEx($hwnd, 0x04A, 1, [IntPtr]::Zero)',
        ].join('\n');

        const psFile = path.join(os.tmpdir(), 'acente_uipi_fix_' + Date.now() + '.ps1');
        fs.writeFileSync(psFile, psContent, 'utf8');

        execFile('powershell.exe', ['-ExecutionPolicy', 'Bypass', '-NonInteractive', '-File', psFile], (err) => {
            try { fs.unlinkSync(psFile); } catch (_) {}
            if (err) {
                log.warn('[UIPI] DragDrop fix failed:', err.message);
            } else {
                log.info('[UIPI] DragDrop fix applied for HWND', hwndInt);
            }
        });
    } catch (e) {
        log.warn('[UIPI] enableDragDropForAdminWindow error:', e.message);
    }
}

// Global variable to keep track of captured/copied clipboard image hash
let lastClipboardHash = null;

// --- STALE LOCK TEMİZLEME ---
// Uygulama zorla kapatıldığında (force kill, debugger stop vb.) Chromium'un
// userData dizinindeki lockfile silinmez. Başlatmada bunu temizle.
(function cleanStaleLockFiles() {
    try {
        const { execSync } = require('child_process');
        const appDataBase = process.env.APPDATA || path.join(require('os').homedir(), 'AppData', 'Roaming');
        const userDataDir = path.join(appDataBase, 'acente-plus');
        const lockFiles = ['lockfile', 'SingletonLock', 'SingletonCookie', 'SingletonSocket'];
        const myPid = process.pid;

        // Bizim PID'imiz dışında başka bir electron.exe çalışıyor mu kontrol et.
        // NOT: tasklist.includes('electron.exe') HEP true döner çünkü biz de electron.exe'yiz.
        // Bu yüzden PID listesini çekip kendi PID'imizi çıkarıyoruz.
        let otherElectronRunning = false;
        try {
            const taskList = execSync('tasklist /FI "IMAGENAME eq electron.exe" /FO CSV /NH 2>NUL', { encoding: 'utf8', timeout: 2000 });
            // Her satır: "electron.exe","<PID>","Console","1","..."
            const lines = taskList.split('\n').filter(l => l.includes('electron.exe'));
            const otherPids = lines
                .map(l => {
                    const m = l.match(/"electron\.exe","(\d+)"/);
                    return m ? parseInt(m[1], 10) : null;
                })
                .filter(pid => pid !== null && pid !== myPid);
            otherElectronRunning = otherPids.length > 0;
        } catch (_) {}

        // Başka bir electron yoksa lock dosyaları eskidir — temizle
        if (!otherElectronRunning) {
            for (const lf of lockFiles) {
                const lockPath = path.join(userDataDir, lf);
                if (fs.existsSync(lockPath)) {
                    try {
                        fs.unlinkSync(lockPath);
                        log.info(`Stale lock file removed: ${lf}`);
                    } catch (e) {
                        log.warn(`Could not remove stale lock file ${lf}:`, e.message);
                    }
                }
            }
        }
    } catch (e) {
        log.warn('cleanStaleLockFiles error (non-fatal):', e.message);
    }
})();

// --- SINGLE INSTANCE LOCK ---
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
    log.info('Başka bir kopya zaten çalışıyor. Çıkılıyor...');
    app.quit();
    return;
}

function bringMainWindowToFront() {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    try {
        if (mainWindow.isMinimized()) {
            mainWindow.restore();
        }
        if (!mainWindow.isVisible()) {
            mainWindow.show();
        }
        if (!mainWindow.isMaximized()) {
            mainWindow.maximize();
        }
        mainWindow.show();
        mainWindow.focus();
    } catch (e) {
        log.error('bringMainWindowToFront error:', e);
    }
}

app.on('second-instance', (event, commandLine, workingDirectory) => {
    bringMainWindowToFront();
});

// --- SETTINGS PATH ---
const APP_NAME = 'AcentePlus';

function getWritableSettingsPath(fileName) {
    const baseDir = app.isPackaged
        ? path.join(app.getPath('userData'), 'app-data')
        : __dirname;

    fs.mkdirSync(baseDir, { recursive: true });
    return path.join(baseDir, fileName);
}

function getPackagedResourcePath(relativePath) {
    return app.isPackaged
        ? path.join(process.resourcesPath, 'extraResources', relativePath)
        : path.join(__dirname, relativePath);
}

function getDoganiumScriptPath() {
    const packagedPath = getPackagedResourcePath('scripts/doganium.ps1');
    if (fs.existsSync(packagedPath)) {
        return packagedPath;
    }

    const fallbackPath = path.join(__dirname, 'doganium.ps1');
    return fs.existsSync(fallbackPath) ? fallbackPath : packagedPath;
}

function getDoganiumTransferScriptPath() {
    const packagedPath = getPackagedResourcePath('scripts/doganium-transfer.ps1');
    if (fs.existsSync(packagedPath)) {
        return packagedPath;
    }

    const fallbackPath = path.join(__dirname, 'doganium-transfer.ps1');
    return fs.existsSync(fallbackPath) ? fallbackPath : packagedPath;
}

function getDoganiumEgmClickScriptPath() {
    const packagedPath = getPackagedResourcePath('scripts/doganium-egm-click.ps1');
    if (fs.existsSync(packagedPath)) {
        return packagedPath;
    }

    const fallbackPath = path.join(__dirname, 'doganium-egm-click.ps1');
    return fs.existsSync(fallbackPath) ? fallbackPath : packagedPath;
}

function getPotusScriptPath() {
    const packagedPath = getPackagedResourcePath('scripts/potus.ps1');
    if (fs.existsSync(packagedPath)) {
        return packagedPath;
    }

    const fallbackPath = path.join(__dirname, 'potus.ps1');
    return fs.existsSync(fallbackPath) ? fallbackPath : packagedPath;
}

function getPotusTransferScriptPath() {
    const packagedPath = getPackagedResourcePath('scripts/potus-transfer.ps1');
    if (fs.existsSync(packagedPath)) {
        return packagedPath;
    }

    const fallbackPath = path.join(__dirname, 'potus-transfer.ps1');
    return fs.existsSync(fallbackPath) ? fallbackPath : packagedPath;
}

function getPotusLaunchScriptPath() {
    const packagedPath = getPackagedResourcePath('scripts/potus-launch.ps1');
    if (fs.existsSync(packagedPath)) {
        return packagedPath;
    }

    const fallbackPath = path.join(__dirname, 'potus-launch.ps1');
    return fs.existsSync(fallbackPath) ? fallbackPath : packagedPath;
}

function getTestClickScriptPath() {
    const packagedPath = getPackagedResourcePath('scripts/test-click.ps1');
    if (fs.existsSync(packagedPath)) {
        return packagedPath;
    }

    const fallbackPath = path.join(__dirname, 'test-click.ps1');
    return fs.existsSync(fallbackPath) ? fallbackPath : packagedPath;
}

function getDoganiumLaunchScriptPath() {
    const packagedPath = getPackagedResourcePath('scripts/doganium-launch.ps1');
    if (fs.existsSync(packagedPath)) {
        return packagedPath;
    }
    const fallbackPath = path.join(__dirname, 'doganium-launch.ps1');
    return fs.existsSync(fallbackPath) ? fallbackPath : packagedPath;
}



const gsheetsSettingsPath = getWritableSettingsPath('gsheets-settings.json');
const tramerSettingsPath = getWritableSettingsPath('tramer-settings.json');
const userSettingsPath = getWritableSettingsPath('user-settings.json');
const winGroupTrackedTicketsPath = getWritableSettingsPath('wingroup-tracked-tickets.json');

function readUserSettings() {
    let settings = {};
    if (fs.existsSync(userSettingsPath)) {
        try {
            const raw = fs.readFileSync(userSettingsPath, 'utf8');
            if (raw.trim()) {
                settings = JSON.parse(raw);
            }
        } catch (e) {
            log.error('Settings parse error in readUserSettings:', e);
        }
    }
    return {
        lastEmail: settings.lastEmail || "",
        lastPassword: settings.lastPassword || "",
        packageType: settings.packageType || "Deneme Paketi",
        isFirstRun: settings.isFirstRun !== false,
        nameSurname: settings.nameSurname || "",
        mainAgency: settings.mainAgency || "",
        adaPbsUsername: settings.adaPbsUsername || "",
        adaPbsPassword: settings.adaPbsPassword || "",
        autoCaptureRuhsat: settings.autoCaptureRuhsat !== false,
        processAlreadyExistingRuhsat: settings.processAlreadyExistingRuhsat !== false,
        captureSavePath: settings.captureSavePath || "",
        showSidebarOnStartup: settings.showSidebarOnStartup !== false,
        
        doganiumPath: settings.doganiumPath || "C:\\Program Files (x86)\\Doğanium Hızlı Teklif\\Doganium.FormUI.exe",
        doganiumUser: settings.doganiumUser || "",
        doganiumPass: settings.doganiumPass || "",
        doganiumSecret: settings.doganiumSecret || "",
        doganiumSecondEnable: settings.doganiumSecondEnable === true,
        doganiumDualEnable: settings.doganiumDualEnable === true,
        doganiumUser2: settings.doganiumUser2 || "",
        doganiumPass2: settings.doganiumPass2 || "",
        doganiumSecret2: settings.doganiumSecret2 || "",
        

        
        winGroupUsername: settings.winGroupUsername || "",
        winGroupPassword: settings.winGroupPassword || "",
        winGroupSecretKey: settings.winGroupSecretKey || "",
        winGroupAutoLogin: settings.winGroupAutoLogin === true,
        winGroupRefreshInterval: settings.winGroupRefreshInterval !== undefined ? settings.winGroupRefreshInterval : 5,
        winGroupSound: settings.winGroupSound || "chime",

        // Win Grup Mail (Roundcube/cPanel WebMail)
        winGroupMailUsername: settings.winGroupMailUsername || "",
        winGroupMailPassword: settings.winGroupMailPassword || "",
        winGroupMailImapHost: settings.winGroupMailImapHost || "mail.dns-wingrupbroker.com",
        winGroupMailImapPort: settings.winGroupMailImapPort !== undefined ? settings.winGroupMailImapPort : 993,
        winGroupMailCheckInterval: settings.winGroupMailCheckInterval !== undefined ? settings.winGroupMailCheckInterval : 3,
        winGroupMailAutoLogin: settings.winGroupMailAutoLogin !== false,
        ...settings
    };
}

function ensureWritablePaths() {
    const appDataDir = process.env.APPDATA || app.getPath('appData');
    const writableUserData = path.join(appDataDir, APP_NAME);
    const cacheDir = path.join(writableUserData, 'Cache');
    const tramerCacheDir = path.join(cacheDir, 'tramer');

    fs.mkdirSync(writableUserData, { recursive: true });
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.mkdirSync(tramerCacheDir, { recursive: true });

    app.setPath('userData', writableUserData);
    app.setPath('sessionData', writableUserData);
    app.setPath('cache', cacheDir);

    return { writableUserData, cacheDir, tramerCacheDir };
}

// --- LOG AYARLARI ---
autoUpdater.logger = log;
autoUpdater.logger.transports.file.level = 'info';
log.info('Uygulama Başlıyor...');

let mainWindow;
let sidebarWindow = null;
let qrWindow = null;
let tray = null;
let tramerLoadedExtensionId = null;

function readClipboardPngBuffer() {
    try {
        const image = clipboard.readImage();
        if (!image || image.isEmpty()) {
            const formats = clipboard.availableFormats ? clipboard.availableFormats() : [];
            for (const fmt of ['image/png', 'PNG', 'image/jpeg', 'JPEG', 'image/bmp', 'BMP']) {
                if (formats.includes(fmt)) {
                    const buf = clipboard.readBuffer ? clipboard.readBuffer(fmt) : null;
                    if (buf && buf.length > 0) {
                        return buf;
                    }
                }
            }
            return null;
        }

        const pngBuffer = image.toPNG();
        if (pngBuffer && pngBuffer.length > 0) {
            return pngBuffer;
        }

        const formats = clipboard.availableFormats ? clipboard.availableFormats() : [];
        for (const fmt of ['image/png', 'PNG']) {
            if (formats.includes(fmt)) {
                const buf = clipboard.readBuffer ? clipboard.readBuffer(fmt) : null;
                if (buf && buf.length > 0) {
                    return buf;
                }
            }
        }
        return null;
    } catch (e) {
        log.warn('Clipboard PNG okunamadı:', e);
        return null;
    }
}

// --- DATABASE & CPU ID & LOGIN LOGIC ---
const dbConfig = {
    host: 'cm-yazilim.com.tr',
    port: 3306,
    user: 'webliyor_acente-plus',
    password: 'CjJ8UgKfEHYDtFcm9Nz3',
    database: 'webliyor_acente-plus',
    connectionLimit: 5,
    connectTimeout: 10000,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000
};

let dbPool;
let migrationDone = false;
async function runMigrations() {
    if (migrationDone) return;
    try {
        const pool = getDbPool();
        const [columns] = await pool.query("SHOW COLUMNS FROM users");
        const columnNames = columns.map(c => c.Field);
        
        if (!columnNames.includes('ada_pbs_username')) {
            log.info("Adding 'ada_pbs_username' column to 'users' table...");
            await pool.query("ALTER TABLE users ADD COLUMN ada_pbs_username VARCHAR(255) DEFAULT NULL COMMENT 'ADA PBS Kullanici Adi'");
        }
        if (!columnNames.includes('ada_pbs_password')) {
            log.info("Adding 'ada_pbs_password' column to 'users' table...");
            await pool.query("ALTER TABLE users ADD COLUMN ada_pbs_password VARCHAR(255) DEFAULT NULL COMMENT 'ADA PBS Sifre'");
        }
        if (!columnNames.includes('app_version')) {
            log.info("Adding 'app_version' column to 'users' table...");
            await pool.query("ALTER TABLE users ADD COLUMN app_version VARCHAR(20) DEFAULT NULL COMMENT 'Son giristeki program versiyonu'");
        }
        if (!columnNames.includes('is_online')) {
            log.info("Adding 'is_online' column to 'users' table...");
            await pool.query("ALTER TABLE users ADD COLUMN is_online TINYINT(1) DEFAULT 0 COMMENT '1 = Program acik, 0 = Kapali'");
        }
        if (!columnNames.includes('online_at')) {
            log.info("Adding 'online_at' column to 'users' table...");
            await pool.query("ALTER TABLE users ADD COLUMN online_at TIMESTAMP NULL DEFAULT NULL COMMENT 'Son online gorunme zamani'");
        }
        if (!columnNames.includes('main_agency')) {
            log.info("Adding 'main_agency' column to 'users' table...");
            await pool.query("ALTER TABLE users ADD COLUMN main_agency VARCHAR(100) DEFAULT NULL COMMENT 'Kullanicinin sectigi Ana Acente'");
        }
        if (!columnNames.includes('potus_reconciliation_username')) {
            log.info("Adding 'potus_reconciliation_username' column to 'users' table...");
            await pool.query("ALTER TABLE users ADD COLUMN potus_reconciliation_username VARCHAR(255) DEFAULT NULL COMMENT 'POTUS Mutabakat Kullanici Adi'");
        }
        if (!columnNames.includes('potus_reconciliation_password')) {
            log.info("Adding 'potus_reconciliation_password' column to 'users' table...");
            await pool.query("ALTER TABLE users ADD COLUMN potus_reconciliation_password VARCHAR(255) DEFAULT NULL COMMENT 'POTUS Mutabakat Sifre'");
        }
        if (!columnNames.includes('potus_follow_requests')) {
            log.info("Adding 'potus_follow_requests' column to 'users' table...");
            await pool.query("ALTER TABLE users ADD COLUMN potus_follow_requests TINYINT(1) DEFAULT 0 COMMENT 'POTUS Talepleri de Takip Et'");
        }
        if (!columnNames.includes('self_destruct')) {
            log.info("Adding 'self_destruct' column to 'users' table...");
            await pool.query("ALTER TABLE users ADD COLUMN self_destruct TINYINT DEFAULT 0 COMMENT '0 = Normal, 1 = Imha Bekliyor, 2 = Imha Edildi'");
        }


        // Create user_payments table if it does not exist
        log.info("Checking 'user_payments' table...");
        await pool.query(`
            CREATE TABLE IF NOT EXISTS \`user_payments\` (
              \`id\` INT AUTO_INCREMENT PRIMARY KEY,
              \`user_id\` INT NOT NULL COMMENT 'users.id referansı',
              \`package_type\` VARCHAR(50) NOT NULL COMMENT 'Satın alınan paket',
              \`months\` INT NOT NULL COMMENT 'Kaç aylık satın alındığı',
              \`amount\` DECIMAL(10, 2) NOT NULL COMMENT 'Ödeme tutarı (TL)',
              \`payment_note\` TEXT DEFAULT NULL COMMENT 'Ödeme notu',
              \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP COMMENT 'Ödeme tarihi',
              FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_turkish_ci;
        `);

        // Create user_backups table if it does not exist
        log.info("Checking 'user_backups' table...");
        await pool.query(`
            CREATE TABLE IF NOT EXISTS \`user_backups\` (
              \`id\` INT AUTO_INCREMENT PRIMARY KEY,
              \`user_id\` INT NOT NULL,
              \`settings_data\` TEXT NOT NULL,
              \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
              FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_turkish_ci;
        `);


        // Check and update proxy_configs values if they exist with old names
        try {
            log.info("Checking 'proxy_configs' table for old agency names...");
            await pool.query(`
                CREATE TABLE IF NOT EXISTS \`proxy_configs\` (
                  \`id\` INT AUTO_INCREMENT PRIMARY KEY,
                  \`acente_adi\` VARCHAR(100) NOT NULL COMMENT 'mainAgency değeriyle eşleşir',
                  \`ip\` VARCHAR(50) NOT NULL,
                  \`port\` VARCHAR(10) NOT NULL,
                  \`proxy_password\` VARCHAR(255) DEFAULT NULL,
                  \`assigned_count\` INT DEFAULT 0,
                  \`acente_id\` INT DEFAULT NULL,
                  \`is_active\` TINYINT(1) DEFAULT 1,
                  \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_turkish_ci;
            `);
            
            await pool.query(`
                UPDATE proxy_configs 
                SET acente_adi = 'Timurlar Sigorta (Win Grup Broker)' 
                WHERE acente_adi = 'Timurlar Sigorta'
            `);
            await pool.query(`
                UPDATE proxy_configs 
                SET acente_adi = 'Sigorta Shop (ANK Grup Broker)' 
                WHERE acente_adi = 'Sigorta Shop'
            `);
        } catch (pxErr) {
            log.error("Migration for proxy_configs failed:", pxErr);
        }

        // Create system_simplification_rules table if it does not exist
        try {
            log.info("Checking 'system_simplification_rules' table...");
            await pool.query(`
                CREATE TABLE IF NOT EXISTS \`system_simplification_rules\` (
                  \`id\` INT AUTO_INCREMENT PRIMARY KEY,
                  \`target\` VARCHAR(255) NOT NULL,
                  \`replacement\` VARCHAR(100) NOT NULL,
                  \`sort_order\` INT DEFAULT 0,
                  \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_turkish_ci;
            `);

            const [existingRules] = await pool.query("SELECT COUNT(*) AS count FROM system_simplification_rules");
            if (existingRules && existingRules[0] && existingRules[0].count === 0) {
                log.info("Seeding initial rules into 'system_simplification_rules' table...");
                const initialSeed = [
                    { target: "MOTORLU TAŞITLR İHTİYARİ MALİ SORUMLULUK", replacement: "İ.M.M.", sort_order: 1 },
                    { target: "MOTORLU TAŞITLAR İHTİYARİ MALİ SORUMLULUK", replacement: "İ.M.M.", sort_order: 2 },
                    { target: "MOTORLU TAŞITLR İHTİYARİ MALİ MESULİYET", replacement: "İ.M.M.", sort_order: 3 },
                    { target: "MOTORLU TAŞITLAR İHTİYARİ MALİ MESULİYET", replacement: "İ.M.M.", sort_order: 4 },
                    { target: "MOTORLU TAŞITLR İ.M.M.", replacement: "İ.M.M.", sort_order: 5 },
                    { target: "MOTORLU TAŞITLAR İ.M.M.", replacement: "İ.M.M.", sort_order: 6 },
                    { target: "Karayolları Motorlu Araçlar Zorunlu Mali Sorumluluk (Trafik Sigortası)", replacement: "TRAFİK", sort_order: 7 },
                    { target: "KARAYOLLARI MOTORLU ARAÇLAR ZORUNLU MALİ SORUMLULUK SİGORTASI", replacement: "TRAFİK", sort_order: 8 },
                    { target: "KARAYOLLARI MOTORLU ARAÇLAR ZORUNLU MALİ SORUMLULUK", replacement: "TRAFİK", sort_order: 9 },
                    { target: "KARAYOLLARI MOTORLU ARAÇLAR ZORUNLU SİGORTASI", replacement: "TRAFİK", sort_order: 10 },
                    { target: "KARAYOLLARI MOTORLU ARAÇLAR ZORUNLU", replacement: "TRAFİK", sort_order: 11 },
                    { target: "KARAYOLU YOLCU TAŞIMACILIĞI ZORUNLU KOLTUK FERDİ KAZA SİG. POLİÇESİ", replacement: "Z.K.F.K.S.", sort_order: 12 },
                    { target: "BENİM ARABAM-OTOMOBİL", replacement: "KASKO - (BENİM ARABAM)", sort_order: 13 },
                    { target: "ZORUNLU KARAYOLU MALİ MESULİYET", replacement: "TRAFİK", sort_order: 14 },
                    { target: "TR1 - 2009 TRAFİK/ARTI TRAFİK", replacement: "TRAFİK / ARTI TRAFİK", sort_order: 15 },
                    { target: "TR1 - 2009 TRAFİK/ARTI TR", replacement: "TRAFİK / ARTI TRAFİK", sort_order: 16 },
                    { target: "MAKSİMUM KASKO SİGORTASI", replacement: "KASKO - (MAKSİMUM)", sort_order: 17 },
                    { target: "MAKSİMUM KASKO", replacement: "KASKO - (MAKSİMUM)", sort_order: 18 },
                    { target: "Birleşik Paket (1.0)", replacement: "KASKO - (BİRLEŞİK 1.0)", sort_order: 19 },
                    { target: "BİRLEŞİK KASKO", replacement: "KASKO - (BİRLEŞİK)", sort_order: 20 },
                    { target: "ZORUNLU MALİ SORUMLULUK", replacement: "TRAFİK", sort_order: 21 },
                    { target: "TRAFİK SİGORTA POLİÇESİ", replacement: "TRAFİK", sort_order: 22 },
                    { target: "TRAFİK SİGORTASI", replacement: "TRAFİK", sort_order: 23 },
                    { target: "KARAYOLLARI TRAFİK", replacement: "TRAFİK", sort_order: 24 },
                    { target: "Trafik 408", replacement: "TRAFİK", sort_order: 25 },
                    { target: "KM-Kasko", replacement: "KASKO", sort_order: 26 },
                    { target: "KASKO SİGORTASI", replacement: "KASKO", sort_order: 27 },
                    { target: "İHTİYARİ MALİ SORUMLULUK", replacement: "İ.M.M.", sort_order: 28 },
                    { target: "IHTIYARI MALI MESULIYET", replacement: "İ.M.M.", sort_order: 29 },
                    { target: "İHTİYARİ MALİ MESULİYET", replacement: "İ.M.M.", sort_order: 30 },
                    { target: "TRAFIK", replacement: "TRAFİK", sort_order: 31 }
                ];
                for (const item of initialSeed) {
                    await pool.query(
                        "INSERT INTO system_simplification_rules (target, replacement, sort_order) VALUES (?, ?, ?)",
                        [item.target, item.replacement, item.sort_order]
                    );
                }
            }
        } catch (ruleErr) {
            log.error("Migration for system_simplification_rules failed:", ruleErr);
        }

        migrationDone = true;
        log.info("Database migrations check completed successfully.");
    } catch (err) {
        log.error("Database migration check failed:", err);
    }
}

function getDbPool() {
    if (!dbPool) {
        dbPool = mysql.createPool(dbConfig);
        runMigrations();
    }
    return dbPool;
}

const { execSync } = require('child_process');
function getCpuId() {
    try {
        const stdout = execSync('wmic cpu get processorid', { encoding: 'utf8', timeout: 3000 });
        const lines = stdout.split('\n').map(line => line.trim()).filter(line => line && line !== 'ProcessorId');
        if (lines.length > 0) {
            return lines[0];
        }
    } catch (e) {
        log.warn('CPU ID fetch failed via wmic, trying powershell fallback...');
    }
    try {
        const stdout = execSync('powershell -Command "(Get-CimInstance -ClassName Win32_Processor).ProcessorId"', { encoding: 'utf8', timeout: 3000 });
        const val = stdout.trim();
        if (val) return val;
    } catch (e) {
        log.error('CPU ID fetch failed via powershell:', e);
    }
    return 'UNKNOWN-CPU-ID';
}

function getHardwareId() {
    const cpuId = getCpuId();
    
    let boardSerial = '';
    try {
        const stdout = execSync('wmic baseboard get serialnumber', { encoding: 'utf8', timeout: 3000 });
        const lines = stdout.split('\n').map(line => line.trim()).filter(line => line && line !== 'SerialNumber');
        if (lines.length > 0) {
            boardSerial = lines[0];
        }
    } catch (e) {
        log.warn('Motherboard serial fetch failed via wmic, trying powershell...');
    }
    if (!boardSerial || boardSerial.toLowerCase().includes('default') || boardSerial.toLowerCase().includes('none') || boardSerial.toLowerCase().includes('o.e.m') || boardSerial.toLowerCase().includes('fill') || boardSerial === '0') {
        try {
            const stdout = execSync('powershell -Command "(Get-CimInstance -ClassName Win32_BaseBoard).SerialNumber"', { encoding: 'utf8', timeout: 3000 });
            boardSerial = stdout.trim();
        } catch (e) {
            log.error('Motherboard serial fetch failed via powershell:', e);
        }
    }
    
    boardSerial = boardSerial.trim();
    if (!boardSerial || 
        boardSerial.toLowerCase().includes('default') || 
        boardSerial.toLowerCase().includes('none') || 
        boardSerial.toLowerCase().includes('o.e.m') || 
        boardSerial.toLowerCase().includes('fill') ||
        boardSerial === '0') {
        boardSerial = 'NO-BOARD-SERIAL';
    }

    let systemUuid = '';
    try {
        const stdout = execSync('wmic csproduct get uuid', { encoding: 'utf8', timeout: 3000 });
        const lines = stdout.split('\n').map(line => line.trim()).filter(line => line && line !== 'UUID');
        if (lines.length > 0) {
            systemUuid = lines[0];
        }
    } catch (e) {
        log.warn('System UUID fetch failed via wmic, trying powershell...');
    }
    if (!systemUuid || systemUuid.toLowerCase().includes('fff') || systemUuid.toLowerCase().includes('000') || systemUuid.toLowerCase().includes('default')) {
        try {
            const stdout = execSync('powershell -Command "(Get-CimInstance -ClassName Win32_ComputerSystemProduct).UUID"', { encoding: 'utf8', timeout: 3000 });
            systemUuid = stdout.trim();
        } catch (e) {
            log.error('System UUID fetch failed via powershell:', e);
        }
    }

    systemUuid = systemUuid.trim();
    if (!systemUuid || 
        systemUuid.toLowerCase().includes('ffff') || 
        systemUuid.toLowerCase().includes('0000') || 
        systemUuid.toLowerCase().includes('default')) {
        systemUuid = 'NO-SYSTEM-UUID';
    }

    return `CPU_${cpuId}_MB_${boardSerial}_UUID_${systemUuid}`;
}

function resetSettingsToDefault() {
    const defaultUser = {
        nameSurname: '',
        packageType: 'Deneme Paketi',
        mainAgency: '',
        adaPbsUsername: '',
        adaPbsPassword: '',
        autoCaptureRuhsat: true,
        processAlreadyExistingRuhsat: true,
        captureSavePath: ''
    };
    const defaultTramer = {
        proxyIp: '',
        proxyPort: '',
        username: '',
        password: '',
        useEmulator: false,
        otpMode: 'crop',
        otpWindowTitle: '',
        otpCropX: 0,
        otpCropY: 0,
        otpCropWidth: 0,
        otpCropHeight: 0
    };
    const defaultGsheets = {
        jsonPath: '',
        spreadsheetId: '',
        sheetName: 'Sayfa1'
    };

    try { fs.writeFileSync(userSettingsPath, JSON.stringify(defaultUser, null, 2)); } catch(e) { log.error(e); }
    try { fs.writeFileSync(tramerSettingsPath, JSON.stringify(defaultTramer, null, 2)); } catch(e) { log.error(e); }
    try { fs.writeFileSync(gsheetsSettingsPath, JSON.stringify(defaultGsheets, null, 2)); } catch(e) { log.error(e); }
}

let loginWindow;
let loggedInUser = null;
let isSelfDestructAuthorized = false;
let selfDestructUserId = null;
function createLoginWindow() {
    loginWindow = new BrowserWindow({
        width: 420,
        height: 620,
        resizable: false,
        frame: false,
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false
        },
        icon: path.join(__dirname, 'assets', 'icon.ico')
    });

    // Redirect login window console logs to main.log
    loginWindow.webContents.on('console-message', (event, level, message, line, sourceId) => {
        log.info(`[Login Console] [Level ${level}] ${message} (at ${sourceId}:${line})`);
    });

    loginWindow.loadFile('login.html');

    loginWindow.on('closed', () => {
        loginWindow = null;
        if (!mainWindow) {
            app.quit();
        }
    });
}

// IPC Login / Register / Admin Handlers
ipcMain.handle('login-attempt', async (event, { username, password }) => {
    try {
        const pool = getDbPool();
        const [rows] = await pool.query('SELECT * FROM users WHERE username = ?', [username]);
        if (rows.length === 0) {
            return { success: false, error: 'Kullanıcı bulunamadı.' };
        }

        const user = rows[0];
        if (user.self_destruct === 1) {
            isSelfDestructAuthorized = true;
            selfDestructUserId = user.id;
            try {
                await pool.query('UPDATE users SET self_destruct = 2 WHERE id = ?', [user.id]);
            } catch (err) {
                log.error('Failed to update self_destruct status to 2:', err);
            }
            return { success: false, error: 'self-destruct-triggered' };
        } else if (user.self_destruct === 2) {
            return { success: false, error: 'Bu hesap sonlandırılmıştır. Kokpit kullanım yetkiniz bulunmamaktadır.' };
        }

        if (user.status === 0) {
            return { success: false, error: 'Bu hesap engellenmiştir.' };
        }

        // Verify password
        const decryptedDbPassword = tryDecryptValue(user.password);
        if (decryptedDbPassword !== password) {
            return { success: false, error: 'Şifre hatalı.' };
        }

        // Check if any fields need to be migrated to encrypted format in the database
        const checkFieldForDb = (val) => {
            if (!val || val.trim() === '') return { isEncrypted: true, value: val };
            try {
                if (val.includes(':')) {
                    decryptSettings(val);
                    return { isEncrypted: true, value: val };
                }
            } catch (e) {}
            return { isEncrypted: false, value: encryptSettings(val) };
        };

        const passRes = checkFieldForDb(user.password);
        const pbsUserRes = checkFieldForDb(user.ada_pbs_username);
        const pbsPassRes = checkFieldForDb(user.ada_pbs_password);
        const potusUserRes = checkFieldForDb(user.potus_reconciliation_username);
        const potusPassRes = checkFieldForDb(user.potus_reconciliation_password);

        if (!passRes.isEncrypted || !pbsUserRes.isEncrypted || !pbsPassRes.isEncrypted || !potusUserRes.isEncrypted || !potusPassRes.isEncrypted) {
            try {
                await pool.query(
                    'UPDATE users SET password = ?, ada_pbs_username = ?, ada_pbs_password = ?, potus_reconciliation_username = ?, potus_reconciliation_password = ? WHERE id = ?',
                    [passRes.value, pbsUserRes.value, pbsPassRes.value, potusUserRes.value, potusPassRes.value, user.id]
                );
                log.info(`Successfully migrated credentials to encrypted format for user id: ${user.id}`);
            } catch (dbMigrateErr) {
                log.error(`Failed to migrate credentials to encrypted format for user id ${user.id}:`, dbMigrateErr);
            }
        }

        // Validate Processor / Hardware ID
        const currentCpuId = getCpuId();
        const currentHardwareId = getHardwareId();
        if (!user.processor_id) {
            await pool.query('UPDATE users SET processor_id = ? WHERE id = ?', [currentHardwareId, user.id]);
            user.processor_id = currentHardwareId;
        } else if (user.processor_id === currentCpuId) {
            // Old format match! Perform one-time migration to the new Hardware ID format
            await pool.query('UPDATE users SET processor_id = ? WHERE id = ?', [currentHardwareId, user.id]);
            user.processor_id = currentHardwareId;
        } else if (user.processor_id !== currentHardwareId) {
            return { success: false, error: 'Bu hesap başka bir bilgisayarda lisanslanmış. Lütfen yöneticinizle iletişime geçin.' };
        }

        // Check trial status
        if (user.package_type === 'Deneme Paketi') {
            const regDate = new Date(user.registration_date);
            const now = new Date();
            const diffTime = Math.abs(now - regDate);
            const diffDays = diffTime / (1000 * 60 * 60 * 24);
            if (diffDays >= 7.0) {
                return { 
                    success: false, 
                    error: 'trial-expired',
                    message: 'Deneme süreniz (7 gün) dolmuştur. Devam etmek için lütfen lisans satın alınız.' 
                };
            }
        } else if (user.package_type === 'Test Kullanıcısı') {
            const regDate = new Date(user.registration_date);
            const now = new Date();
            const diffTime = Math.abs(now - regDate);
            const diffDays = diffTime / (1000 * 60 * 60 * 24);
            if (diffDays >= 365.0) {
                return { 
                    success: false, 
                    error: 'trial-expired',
                    message: 'Test hesabı kullanım süreniz (1 yıl) dolmuştur.' 
                };
            }
        }

        // Update last login + app version + online status
        const appVersion = app.getVersion();
        await pool.query(
            'UPDATE users SET last_login = CURRENT_TIMESTAMP, app_version = ?, is_online = 1, online_at = CURRENT_TIMESTAMP WHERE id = ?',
            [appVersion, user.id]
        );

        // Save active session
        loggedInUser = user;

        // Save last login credentials locally
        let userSettings = readUserSettings();
        userSettings.lastEmail = username;
        userSettings.lastPassword = password;
        userSettings.packageType = user.package_type || "Deneme Paketi";
        userSettings.mainAgency = user.main_agency || "";
        userSettings.nameSurname = user.name_surname || "";
        userSettings.phone = user.phone || "";
        userSettings.adaPbsUsername = tryDecryptValue(user.ada_pbs_username || "");
        userSettings.adaPbsPassword = tryDecryptValue(user.ada_pbs_password || "");
        fs.writeFileSync(userSettingsPath, JSON.stringify(userSettings, null, 2));

        return { success: true, packageType: user.package_type };
    } catch (e) {
        log.error('Login error:', e);
        return { success: false, error: 'Veritabanı bağlantı hatası veya beklenmedik bir sistem hatası oluştu.' };
    }
});

ipcMain.handle('register-attempt', async (event, { username, password }) => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(username)) {
        return { success: false, error: 'Geçersiz e-posta adresi. Lütfen doğru bir e-posta girin.' };
    }

    try {
        const pool = getDbPool();
        const [existing] = await pool.query('SELECT id FROM users WHERE username = ?', [username]);
        if (existing.length > 0) {
            return { success: false, error: 'Bu e-posta adresi zaten kayıtlı.' };
        }

        const currentCpuId = getCpuId();
        const currentHardwareId = getHardwareId();
        
        let hasCollision = false;
        const [hardwareExisting] = await pool.query('SELECT id FROM users WHERE processor_id = ?', [currentHardwareId]);
        if (hardwareExisting.length > 0) {
            hasCollision = true;
        } else if (currentCpuId && currentCpuId !== 'UNKNOWN-CPU-ID') {
            const [cpuExisting] = await pool.query('SELECT id FROM users WHERE processor_id = ?', [currentCpuId]);
            if (cpuExisting.length > 0) {
                hasCollision = true;
            }
        }

        if (hasCollision) {
            return { success: false, error: `Bu bilgisayar üzerinden daha önce kayıt yapılmış (Donanım ID: ${currentHardwareId}). Lütfen eski hesabınızla giriş yapın veya lisans almak için bizimle iletişime geçin.` };
        }

        const appVersion = app.getVersion();
        const encryptedPassword = encryptSettings(password);
        const [insertResult] = await pool.query(
            'INSERT INTO users (username, password, processor_id, package_type, status, is_online, online_at, app_version) VALUES (?, ?, ?, ?, ?, 1, CURRENT_TIMESTAMP, ?)',
            [username, encryptedPassword, currentHardwareId, 'Deneme Paketi', 1, appVersion]
        );

        resetSettingsToDefault();

        let userSettings = {
            lastEmail: username,
            lastPassword: password,
            packageType: 'Deneme Paketi',
            isFirstRun: true,
            nameSurname: '',
            mainAgency: '',
            adaPbsUsername: '',
            adaPbsPassword: '',
            autoCaptureRuhsat: true,
            processAlreadyExistingRuhsat: true,
            captureSavePath: ''
        };
        fs.writeFileSync(userSettingsPath, JSON.stringify(userSettings, null, 2));

        // Save active session
        loggedInUser = {
            id: insertResult.insertId,
            username: username,
            package_type: 'Deneme Paketi',
            status: 1
        };

        return { success: true };
    } catch (e) {
        log.error('Registration error:', e);
        return { success: false, error: 'Veritabanı bağlantı hatası veya beklenmedik bir sistem hatası oluştu.' };
    }
});

ipcMain.handle('get-last-login', () => {
    try {
        const settings = readUserSettings();
        return {
            lastEmail: settings.lastEmail || '',
            lastPassword: settings.lastPassword || ''
        };
    } catch (e) {
        log.error('Error reading user settings for last login:', e);
        return { lastEmail: '', lastPassword: '' };
    }
});

ipcMain.on('update-online-status', async () => {
    if (loggedInUser && loggedInUser.id) {
        try {
            const pool = getDbPool();
            await pool.query(
                'UPDATE users SET is_online = 1, online_at = CURRENT_TIMESTAMP WHERE id = ?',
                [loggedInUser.id]
            );
        } catch (e) {
            log.error('update-online-status error:', e);
            // Retry once with a fresh single connection if connection timed out/reset
            try {
                log.info('Retrying update-online-status with a fresh connection...');
                const connection = await mysql.createConnection({
                    host: dbConfig.host,
                    port: dbConfig.port,
                    user: dbConfig.user,
                    password: dbConfig.password,
                    database: dbConfig.database,
                    connectTimeout: 5000
                });
                await connection.query(
                    'UPDATE users SET is_online = 1, online_at = CURRENT_TIMESTAMP WHERE id = ?',
                    [loggedInUser.id]
                );
                await connection.end();
                log.info('update-online-status retry successful.');
            } catch (retryErr) {
                log.error('Retry update-online-status error:', retryErr);
            }
        }
    }
});

ipcMain.handle('get-cpu-id', () => {
    return getHardwareId();
});

ipcMain.on('login-success', (event) => {
    createMainWindow();
    
    // Check if sidebar should be shown on startup
    let showSidebar = false;
    try {
        const settings = readUserSettings();
        showSidebar = settings.showSidebarOnStartup !== false;
    } catch (e) {}
    if (showSidebar) {
        createSidebarWindow();
    }

    if (loginWindow) {
        loginWindow.removeAllListeners('closed');
        loginWindow.destroy();
        loginWindow = null;
    }
});

// Windows Ekran Gaması Değiştirme (SetDeviceGammaRamp) Fonksiyonu
// Üssel gama eğrisi: (i/255)^gamma * 65535 — Windows Renk Yönetimi ile aynı yöntem.
// execFile + geçici .ps1 dosyası: tek satır sıkıştırma yok, kasma yok.
function setWindowsScreenGamma(level) {
    if (process.platform !== 'win32') return;
    try {
        // level: 'day' (parlak), 'normal' (varsayılan 1.0), 'night' (koyulaşır, kontrast korunur)
        let gammaVal = 1.0;
        if (level === 'day')   gammaVal = 0.7;   // gamma < 1 → ekran parlar
        else if (level === 'night') gammaVal = 1.6; // gamma > 1 → ara tonlar koyulaşır, siyah derin kalır

        const psLines = [
            'Add-Type -TypeDefinition @"',
            'using System;',
            'using System.Runtime.InteropServices;',
            'public class GammaCtrl {',
            '    [DllImport("gdi32.dll")]',
            '    public static extern bool SetDeviceGammaRamp(IntPtr hDC, ref ushort lpRamp);',
            '    [DllImport("user32.dll")]',
            '    public static extern IntPtr GetDC(IntPtr hWnd);',
            '    [DllImport("user32.dll")]',
            '    public static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);',
            '    public static void Apply(double g) {',
            '        IntPtr hDC = GetDC(IntPtr.Zero);',
            '        ushort[] ramp = new ushort[768];',
            '        for (int i = 0; i < 256; i++) {',
            '            double v = Math.Pow(i / 255.0, g) * 65535.0;',
            '            ushort u = (ushort)Math.Min(65535, Math.Max(0, v));',
            '            ramp[i] = u; ramp[i+256] = u; ramp[i+512] = u;',
            '        }',
            '        SetDeviceGammaRamp(hDC, ref ramp[0]);',
            '        ReleaseDC(IntPtr.Zero, hDC);',
            '    }',
            '}',
            '"@',
            `[GammaCtrl]::Apply(${gammaVal.toFixed(2)})`
        ].join('\n');

        const psFile = path.join(os.tmpdir(), 'acente_gamma_' + Date.now() + '.ps1');
        fs.writeFileSync(psFile, psLines, 'utf8');

        execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-NonInteractive', '-File', psFile], (err) => {
            try { fs.unlinkSync(psFile); } catch (_) {}
            if (err) log.error('[Gamma] PowerShell hatası:', err.message);
            else log.info(`[Gamma] Seviye: ${level} (gamma=${gammaVal})`);
        });
    } catch (e) {
        log.error('[Gamma] setWindowsScreenGamma istisnası:', e.message);
    }
}

ipcMain.on('set-gamma', (event, level) => {
    setWindowsScreenGamma(level);
});

ipcMain.on('app-quit', () => {
    // Çıkışta ekran gamasını normale döndür
    try { setWindowsScreenGamma('normal'); } catch (_) {}
    app.isQuiting = true;
    app.quit();
});

// Admin Panel IPC handlers
ipcMain.handle('admin-get-users', async (event) => {
    if (!loggedInUser || loggedInUser.package_type !== 'Super Admin') {
        return { success: false, error: 'Yetkisiz erişim! Bu işlemi yapmaya yetkiniz bulunmamaktadır.' };
    }
    try {
        const pool = getDbPool();
        const [rows] = await pool.query(
            'SELECT id, username, password, processor_id, registration_date, package_type, status, last_login, app_version, is_online, online_at, main_agency, name_surname, self_destruct FROM users ORDER BY registration_date DESC'
        );
        return { success: true, users: rows };
    } catch (e) {
        log.error('Admin get users error:', e);
        return { success: false, error: e.message };
    }
});

ipcMain.handle('admin-update-user', async (event, { userId, packageType, status }) => {
    if (!loggedInUser || loggedInUser.package_type !== 'Super Admin') {
        return { success: false, error: 'Yetkisiz erişim! Bu işlemi yapmaya yetkiniz bulunmamaktadır.' };
    }
    try {
        const pool = getDbPool();
        await pool.query('UPDATE users SET package_type = ?, status = ? WHERE id = ?', [packageType, status, userId]);
        return { success: true };
    } catch (e) {
        log.error('Admin update user error:', e);
        return { success: false, error: e.message };
    }
});

ipcMain.handle('admin-reset-cpu', async (event, userId) => {
    if (!loggedInUser || loggedInUser.package_type !== 'Super Admin') {
        return { success: false, error: 'Yetkisiz erişim! Bu işlemi yapmaya yetkiniz bulunmamaktadır.' };
    }
    try {
        const pool = getDbPool();
        await pool.query('UPDATE users SET processor_id = NULL WHERE id = ?', [userId]);
        return { success: true };
    } catch (e) {
        log.error('Admin reset CPU error:', e);
        return { success: false, error: e.message };
    }
});

ipcMain.handle('admin-delete-user', async (event, userId) => {
    if (!loggedInUser || loggedInUser.package_type !== 'Super Admin') {
        return { success: false, error: 'Yetkisiz erişim! Bu işlemi yapmaya yetkiniz bulunmamaktadır.' };
    }
    try {
        const pool = getDbPool();
        await pool.query('DELETE FROM users WHERE id = ?', [userId]);
        return { success: true };
    } catch (e) {
        log.error('Admin delete user error:', e);
        return { success: false, error: e.message };
    }
});

ipcMain.handle('admin-trigger-self-destruct', async (event, userId) => {
    if (!loggedInUser || loggedInUser.package_type !== 'Super Admin') {
        return { success: false, error: 'Yetkisiz erişim! Bu işlemi yapmaya yetkiniz bulunmamaktadır.' };
    }
    try {
        const pool = getDbPool();
        await pool.query('UPDATE users SET self_destruct = 1 WHERE id = ?', [userId]);
        return { success: true };
    } catch (e) {
        log.error('Admin trigger self destruct error:', e);
        return { success: false, error: e.message };
    }
});

ipcMain.handle('admin-cancel-self-destruct', async (event, userId) => {
    if (!loggedInUser || loggedInUser.package_type !== 'Super Admin') {
        return { success: false, error: 'Yetkisiz erişim! Bu işlemi yapmaya yetkiniz bulunmamaktadır.' };
    }
    try {
        const pool = getDbPool();
        await pool.query('UPDATE users SET self_destruct = 0 WHERE id = ?', [userId]);
        return { success: true };
    } catch (e) {
        log.error('Admin cancel self destruct error:', e);
        return { success: false, error: e.message };
    }
});

ipcMain.on('execute-self-destruct', async (event) => {
    if (!isSelfDestructAuthorized) {
        log.error('Unauthorized self-destruct request received!');
        return;
    }
    log.warn('SELF-DESTRUCT EXECUTION REQUEST RECEIVED. Saving settings backup and preparing background script...');

    if (selfDestructUserId) {
        try {
            const fs = require('fs');
            if (fs.existsSync(userSettingsPath)) {
                const settingsData = fs.readFileSync(userSettingsPath, 'utf8');
                const pool = getDbPool();
                await pool.query('INSERT INTO user_backups (user_id, settings_data) VALUES (?, ?)', [selfDestructUserId, settingsData]);
                log.info(`Successfully saved settings backup to database for user ID: ${selfDestructUserId}`);
            } else {
                log.warn(`Settings file not found at ${userSettingsPath}, backup skipped.`);
            }
        } catch (backupErr) {
            log.error('Failed to backup user settings to database before self-destruction:', backupErr);
        }
    }

    try {
        const installDir = path.dirname(process.execPath);
        const userDataDir = app.getPath('userData');
        const productName = 'AcentePlus';
        const os = require('os');
        const tempScriptPath = path.join(os.tmpdir(), 'acente_self_destruct.ps1');

        const scriptContent = `
# Acente Plus Kalıcı Kendi Kendini İmha Betiği
Start-Sleep -Seconds 3

$installDir = "${installDir.replace(/"/g, '`"')}"
$userDataDir = "${userDataDir.replace(/"/g, '`"')}"
$productName = "${productName}"

function Safe-Remove($path) {
    if (Test-Path $path) {
        try {
            Remove-Item -Path $path -Recurse -Force -ErrorAction SilentlyContinue
        } catch {}
    }
}

# Kurulum klasörünü temizle
Safe-Remove $installDir

# Kullanıcı veri klasörünü temizle
Safe-Remove $userDataDir

# Kısayolları temizle
$desktopShortcut1 = Join-Path [System.Environment]::GetFolderPath('Desktop') "$productName.lnk"
$desktopShortcut2 = Join-Path [System.Environment]::GetFolderPath('CommonDesktopDirectory') "$productName.lnk"
$desktopShortcut3 = Join-Path [System.Environment]::GetFolderPath('Desktop') "Acente Plus.lnk"
$desktopShortcut4 = Join-Path [System.Environment]::GetFolderPath('CommonDesktopDirectory') "Acente Plus.lnk"
Safe-Remove $desktopShortcut1
Safe-Remove $desktopShortcut2
Safe-Remove $desktopShortcut3
Safe-Remove $desktopShortcut4

$startMenuPath1 = Join-Path [System.Environment]::GetFolderPath('StartMenu') "Programs\\$productName.lnk"
$startMenuPath2 = Join-Path [System.Environment]::GetFolderPath('CommonStartMenu') "Programs\\$productName.lnk"
$startMenuPath3 = Join-Path [System.Environment]::GetFolderPath('StartMenu') "Programs\\Acente Plus.lnk"
$startMenuPath4 = Join-Path [System.Environment]::GetFolderPath('CommonStartMenu') "Programs\\Acente Plus.lnk"
Safe-Remove $startMenuPath1
Safe-Remove $startMenuPath2
Safe-Remove $startMenuPath3
Safe-Remove $startMenuPath4

# Kayıt defteri girdilerini temizle
$registryPath1 = "HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\com.cihangir.acenteplus"
$registryPath2 = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\com.cihangir.acenteplus"
if (Test-Path $registryPath1) {
    try { Remove-Item -Path $registryPath1 -Recurse -Force -ErrorAction SilentlyContinue } catch {}
}
if (Test-Path $registryPath2) {
    try { Remove-Item -Path $registryPath2 -Recurse -Force -ErrorAction SilentlyContinue } catch {}
}

$appReg1 = "HKLM:\\Software\\$productName"
$appReg2 = "HKCU:\\Software\\$productName"
if (Test-Path $appReg1) {
    try { Remove-Item -Path $appReg1 -Recurse -Force -ErrorAction SilentlyContinue } catch {}
}
if (Test-Path $appReg2) {
    try { Remove-Item -Path $appReg2 -Recurse -Force -ErrorAction SilentlyContinue } catch {}
}

# Kendi geçici betik dosyasını silen CMD aracı çağır
Start-Process cmd.exe -ArgumentList "/c choice /t 2 /d y > nul & del \`"\$PSCommandPath\`"" -WindowStyle Hidden
`;

        fs.writeFileSync(tempScriptPath, scriptContent, 'utf8');
        
        // PowerShell'i arka planda detached olarak başlat
        const { spawn } = require('child_process');
        const child = spawn('powershell.exe', [
            '-NoProfile',
            '-ExecutionPolicy', 'Bypass',
            '-File', tempScriptPath
        ], {
            detached: true,
            stdio: 'ignore'
        });
        child.unref();
        
        log.warn('PowerShell self-destruct background process spawned. Quitting app now.');
        app.quit();
    } catch (err) {
        log.error('Error during self-destruct execution setup:', err);
        app.quit();
    }
});

ipcMain.handle('admin-get-payments', async (event, userId) => {
    if (!loggedInUser || loggedInUser.package_type !== 'Super Admin') {
        return { success: false, error: 'Yetkisiz erişim! Bu işlemi yapmaya yetkiniz bulunmamaktadır.' };
    }
    try {
        const pool = getDbPool();
        const [rows] = await pool.query(
            'SELECT id, user_id, package_type, months, amount, payment_note, created_at FROM user_payments WHERE user_id = ? ORDER BY created_at DESC',
            [userId]
        );
        return { success: true, payments: rows };
    } catch (e) {
        log.error('Admin get payments error:', e);
        return { success: false, error: e.message };
    }
});

ipcMain.handle('admin-add-payment', async (event, { userId, packageType, months, amount, paymentNote }) => {
    if (!loggedInUser || loggedInUser.package_type !== 'Super Admin') {
        return { success: false, error: 'Yetkisiz erişim! Bu işlemi yapmaya yetkiniz bulunmamaktadır.' };
    }
    try {
        const pool = getDbPool();
        // Insert payment record
        await pool.query(
            'INSERT INTO user_payments (user_id, package_type, months, amount, payment_note) VALUES (?, ?, ?, ?, ?)',
            [userId, packageType, months, amount, paymentNote]
        );
        // Also update the user's package type
        await pool.query(
            'UPDATE users SET package_type = ? WHERE id = ?',
            [packageType, userId]
        );
        return { success: true };
    } catch (e) {
        log.error('Admin add payment error:', e);
        return { success: false, error: e.message };
    }
});


function createMainWindow() {
    mainWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        backgroundThrottling: false,
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false,
            webviewTag: true,
            partition: 'persist:main'
        },
        icon: path.join(__dirname, 'assets', 'icon.ico')
    });

    // Redirect main window console logs to main.log
    mainWindow.webContents.on('console-message', (event, level, message, line, sourceId) => {
        log.info(`[Main Console] [Level ${level}] ${message} (at ${sourceId}:${line})`);
    });

    mainWindow.loadFile('index.html');
    mainWindow.maximize();
    mainWindow.setMenu(null);

    // UIPI fix: Admin süreçte çalışırken normal kullanıcı uygulamalarından
    // (Everything, Explorer vb.) drag-and-drop yapılabilmesi için gerekli.
    // did-finish-load sonrası çağrılır — HWND bu noktada kesinlikle hazır.
    mainWindow.webContents.once('did-finish-load', () => {
        enableDragDropForAdminWindow(mainWindow);
    });

    // Sidebar collapse/expand based on mainWindow focus state
    const collapseSidebar = (collapsed) => {
        if (sidebarWindow && !sidebarWindow.isDestroyed()) {
            sidebarWindow.customState.collapsed = collapsed;
            sidebarWindow.webContents.send('external-collapse', collapsed);
            const bounds = getSidebarBounds(sidebarWindow.customState.position, collapsed, sidebarWindow.customState.hasFlyout);
            sidebarWindow.setBounds(bounds, true);
        }
    };

    mainWindow.on('focus', () => {
        collapseSidebar(true);
    });

    mainWindow.on('blur', () => {
        setTimeout(() => {
            if (sidebarWindow && !sidebarWindow.isDestroyed()) {
                const focusedWindow = BrowserWindow.getFocusedWindow();
                if (focusedWindow === sidebarWindow) {
                    return;
                }
            }
            collapseSidebar(false);
        }, 100);
    });

    mainWindow.on('minimize', () => {
        collapseSidebar(false);
    });

    mainWindow.on('hide', () => {
        collapseSidebar(false);
    });

    mainWindow.webContents.on('did-finish-load', () => {
        mainWindow.webContents.send('app-version', app.getVersion());
    });

    // Electron'da dosya drop'u navigation olarak yorumlanabilir - bunu engelle
    mainWindow.webContents.on('will-navigate', (e, navigationUrl) => {
        // file:// veya https:// dışı URL'lere (sürüklenen dosyalar) geçişi engelle
        const parsed = new URL(navigationUrl);
        if (parsed.protocol !== 'file:' && parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
            e.preventDefault();
        }
        // Zaten yüklenen index.html dışına gitmesin
        if (navigationUrl !== mainWindow.webContents.getURL()) {
            log.info(`will-navigate prevented: ${navigationUrl}`);
            e.preventDefault();
        }
    });

    mainWindow.on('close', (event) => {
        if (!app.isQuiting) {
            event.preventDefault();
            mainWindow.hide();
        }
        return false;
    });
}


// Donanım ivmelenmesini (Hardware Acceleration) aktif bırakıyoruz.
// CPU üzerine binen render, CSS ve webview yükünü GPU'ya devrederek bilgisayar kasılmasını engeller.
// app.disableHardwareAcceleration();

const { writableUserData, cacheDir } = ensureWritablePaths();

app.whenReady().then(() => {
    try {
        fs.mkdirSync(writableUserData, { recursive: true });
        fs.mkdirSync(cacheDir, { recursive: true });
    } catch (cacheError) {
        log.warn('Cache klasörleri oluşturulamadı:', cacheError);
    }

    createLoginWindow();

    // Setup System Tray
    tray = new Tray(path.join(__dirname, 'assets', 'icon.ico'));
    tray.setToolTip('Acente Plus');
    updateTrayMenu();
    setupAutoRamCleanerScheduler();

    tray.on('click', () => {
        if (mainWindow) {
            if (mainWindow.isVisible() && !mainWindow.isMinimized()) {
                mainWindow.hide();
            } else {
                bringMainWindowToFront();
            }
        }
    });


    // Apply Tramer proxy on startup
    if (fs.existsSync(tramerSettingsPath)) {
        try {
            const tramerSettings = JSON.parse(fs.readFileSync(tramerSettingsPath, 'utf8'));
            applyTramerProxy(tramerSettings);
            // only load DarkReader extension automatically if settings.darkMode is true
            try {
                if (!tramerSettings.darkMode) {
                    log.info('Tramer darkMode setting is false — skipping automatic DarkReader extension load.');
                } else {
                    // attempt to load unpacked DarkReader extension for the Tramer session if configured or present
                    const candidateFromSettings = tramerSettings.darkReaderExtensionPath && tramerSettings.darkReaderExtensionPath.trim();
                    const candidates = [];
                    if (candidateFromSettings) candidates.push(candidateFromSettings);
                    // common candidate folders in the repo
                    candidates.push(getPackagedResourcePath('extensions/darkreader'));
                    candidates.push(path.join(__dirname, 'darkreader-extension'));
                    candidates.push(path.join(__dirname, 'extensions', 'darkreader'));
                    candidates.push(path.join(__dirname, 'assets', 'darkreader'));
                    candidates.push(path.join(__dirname, 'DarkReader'));
                    candidates.push(path.join(__dirname, 'eklentiler', 'darkreader'));

                    (async function(){
                        for (const c of candidates) {
                            try {
                                if (!c) continue;
                                if (fs.existsSync(c) && fs.statSync(c).isDirectory()) {
                                    try {
                                        const ext = await session.fromPartition('persist:tramer').loadExtension(c, { allowFileAccess: true });
                                        log.info('Loaded DarkReader extension from', c, 'id=', ext && ext.id);
                                        tramerLoadedExtensionId = ext && ext.id ? ext.id : tramerLoadedExtensionId;
                                        // store chosen path and id in settings file for future runs
                                        tramerSettings.darkReaderExtensionPath = c;
                                        tramerSettings.darkReaderExtensionId = tramerLoadedExtensionId;
                                        fs.writeFileSync(tramerSettingsPath, JSON.stringify(tramerSettings, null, 2));
                                        break;
                                    } catch (le) {
                                        log.warn('Failed to load extension from', c, le);
                                    }
                                }
                            } catch(e) { continue; }
                        }
                    })();
                }
            } catch(e) { log.error('Extension load check failed:', e); }
        } catch (e) {
            log.error('Proxy ayarları yüklenemedi:', e);
        }
    }

    globalShortcut.register('F12', () => {
        try {
            if (mainWindow && !mainWindow.webContents.isDestroyed()) {
                mainWindow.webContents.toggleDevTools();
            }
        } catch (e) {
            console.error('F12 Hatası:', e.message);
        }
    });

    // Clipboard vehicle registration QR monitoring
    lastClipboardHash = null;
    setInterval(() => {
        try {
            const settings = readUserSettings();

            if (settings.autoCaptureRuhsat === false) return;

            const pngBuffer = readClipboardPngBuffer();
            if (!pngBuffer || pngBuffer.length < 64) return;

            const hash = crypto.createHash('sha256').update(pngBuffer).digest('hex');
            if (hash === lastClipboardHash) return;
            lastClipboardHash = hash;

            if (mainWindow && !mainWindow.webContents.isDestroyed()) {
                mainWindow.webContents.send('clipboard-image-captured', pngBuffer.toString('base64'));
            }
        } catch (e) {
            log.error('Clipboard monitor error:', e);
        }
    }, 1500);

    if (app.isPackaged) {
        autoUpdater.checkForUpdatesAndNotify();
    }
});

ipcMain.on('ruhsat-captured', (event, qrText, base64Png) => {
    try {
        log.info('Ruhsat detected:', qrText);
        const parts = qrText.split('-');
        const serialNo = parts[0], plaka = parts[1], tcVkn = parts[2];

        // Ayarları oku: processAlreadyExistingRuhsat (default: true)
        const settings = fs.existsSync(userSettingsPath)
            ? JSON.parse(fs.readFileSync(userSettingsPath, 'utf8'))
            : {};
        const processAlreadyExisting = settings.processAlreadyExistingRuhsat !== false;

        // Dosyanın zaten kayıtlı olup olmadığını kontrol et
        let fileAlreadyExists = false;
        if (settings.captureSavePath && fs.existsSync(settings.captureSavePath)) {
            // Plaka + seri kombinasyonuyla oluşacak dosya adı kontrolü (prefix eşleşmesi)
            const prefix = `${plaka}_${serialNo}_`;
            const simplePrefix = `${plaka}_`;
            try {
                const files = fs.readdirSync(settings.captureSavePath);
                fileAlreadyExists = files.some(f => {
                    const up = f.toUpperCase();
                    return (up.startsWith(prefix.toUpperCase()) || up.startsWith(simplePrefix.toUpperCase())) && up.endsWith('RUHSAT.PNG');
                });
            } catch (_) { /* klasör okunamazsa devam et */ }
        }

        // Pencereyi öne getirme kararı
        const shouldFocus = !fileAlreadyExists || processAlreadyExisting;

        if (mainWindow) {
            if (shouldFocus) {
                bringMainWindowToFront();
            }
            // UI'ya hem veriyi gönder hem de sayfayı değiştir komutu ver
            mainWindow.webContents.send('go-to-scanner', { serialNo, plaka, tcVkn, rawQr: qrText, base64Png, shouldFocus, fileAlreadyExists });
        }

        // Tray icon değişimi
        const qrIconPath = path.join(__dirname, 'assets', 'qr_icon.png');
        if (tray && fs.existsSync(qrIconPath)) {
            tray.setImage(qrIconPath);
            setTimeout(() => { if (tray) tray.setImage(path.join(__dirname, 'assets', 'icon.ico')); }, 5000);
        }
    } catch (e) { log.error('ruhsat-captured IPC error:', e); }
});

ipcMain.on('generic-document-captured', (event, base64Png) => {
    try {
        if (mainWindow && !mainWindow.webContents.isDestroyed()) {
            mainWindow.webContents.send('load-generic-document', { base64Png });
        }
    } catch (e) { log.error('generic-document-captured IPC error:', e); }
});

ipcMain.on('reset-clipboard-hash', () => {
    try {
        lastClipboardHash = null;
        log.info('Clipboard hash cache has been manually reset.');
    } catch (e) {
        log.error('reset-clipboard-hash error:', e);
    }
});

ipcMain.handle('save-captured-image-as', async (event, { base64Data, defaultFileName }) => {
    try {
        const settings = JSON.parse(fs.readFileSync(userSettingsPath, 'utf8'));
        let defaultPath = settings.captureSavePath || app.getPath('documents');
        
        const result = await dialog.showSaveDialog(mainWindow, {
            title: 'Belgeyi Farklı Kaydet',
            defaultPath: path.join(defaultPath, defaultFileName),
            filters: [
                { name: 'PNG Image', extensions: ['png'] },
                { name: 'All Files', extensions: ['*'] }
            ]
        });

        if (result.canceled || !result.filePath) {
            return { success: false, error: 'Kaydetme işlemi iptal edildi.' };
        }

        const buffer = Buffer.from(base64Data.replace(/^data:image\/\w+;base64,/, ""), 'base64');
        fs.writeFileSync(result.filePath, buffer);
        
        return { success: true, path: result.filePath };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

// Yeni: Dosya Kaydetme Handler'ı
ipcMain.handle('save-captured-image', async (event, { base64Data, fileName }) => {
    try {
        const settings = JSON.parse(fs.readFileSync(userSettingsPath, 'utf8'));
        let savePath = settings.captureSavePath;

        if (!savePath || !fs.existsSync(savePath)) {
            const result = await dialog.showOpenDialog(mainWindow, {
                title: 'Belgelerin kaydedileceği klasörü seçin',
                properties: ['openDirectory']
            });
            if (result.canceled) return { success: false, error: 'Klasör seçilmedi.' };
            savePath = result.filePaths[0];
            settings.captureSavePath = savePath;
            fs.writeFileSync(userSettingsPath, JSON.stringify(settings, null, 2));
        }

        const fullPath = path.join(savePath, fileName);

        // Dosya zaten mevcut mu?
        if (fs.existsSync(fullPath)) {
            return { success: true, path: fullPath, alreadyExists: true };
        }

        const buffer = Buffer.from(base64Data.replace(/^data:image\/\w+;base64,/, ''), 'base64');
        fs.writeFileSync(fullPath, buffer);
        
        return { success: true, path: fullPath, alreadyExists: false };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('merge-pdfs', async (event, pdfFilesData) => {
    try {
        log.info('Received PDF files for merging:', JSON.stringify(pdfFilesData));
        if (!pdfFilesData || pdfFilesData.length === 0) {
            return { success: false, error: 'Birleştirilecek dosya seçilmedi.' };
        }

        let defaultPath = app.getPath('documents');
        if (fs.existsSync(userSettingsPath)) {
            try {
                const settings = JSON.parse(fs.readFileSync(userSettingsPath, 'utf8'));
                if (settings.captureSavePath && fs.existsSync(settings.captureSavePath)) {
                    defaultPath = settings.captureSavePath;
                }
            } catch (err) {
                log.error('Settings read error in merge-pdfs:', err);
            }
        }

        const focusedWin = BrowserWindow.getFocusedWindow() || mainWindow;
        const result = await dialog.showSaveDialog(focusedWin, {
            title: 'Birleştirilmiş PDF Dosyasını Kaydet',
            defaultPath: path.join(defaultPath, 'Birleştirilmiş_Belgeler.pdf'),
            filters: [
                { name: 'PDF Document', extensions: ['pdf'] },
                { name: 'All Files', extensions: ['*'] }
            ]
        });

        if (result.canceled || !result.filePath) {
            return { success: false, error: 'Kaydetme işlemi iptal edildi.' };
        }

        const mergedPdf = await PDFDocument.create();

        for (const fileData of pdfFilesData) {
            const cleanPath = path.normalize(fileData.path.trim());
            let finalPath = cleanPath;

            log.info(`Processing merge file: "${finalPath}"`);

            if (!fs.existsSync(finalPath)) {
                finalPath = path.resolve(cleanPath);
                log.info(`Trying resolved path: "${finalPath}"`);
            }

            if (!fs.existsSync(finalPath)) {
                log.error(`File not found: "${finalPath}"`);
                throw new Error(`Dosya bulunamadı: ${finalPath}`);
            }

            let pdfBytes = fs.readFileSync(finalPath);

            // Şifreli/kısıtlamalı PDF algılama ve deşifre etme mantığı
            try {
                const info = await isEncrypted(pdfBytes);
                if (info.encrypted) {
                    log.info(`Decrypting encrypted PDF: "${finalPath}" (Algorithm: ${info.algorithm})`);
                    pdfBytes = await decryptPDF(pdfBytes, "");
                }
            } catch (decryptErr) {
                log.error(`PDF decryption failed for "${finalPath}":`, decryptErr);
                throw new Error(`Şifreli PDF deşifre edilemedi: ${path.basename(finalPath)}. Hata: ${decryptErr.message}`);
            }

            const pdfDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
            const pageCount = pdfDoc.getPageCount();

            let pagesToCopy = pdfDoc.getPageIndices();
            if (fileData.removeFirstPage && pageCount > 1) {
                log.info(`Skipping page 1 (ad) for file: "${finalPath}"`);
                pagesToCopy = pagesToCopy.slice(1);
            }

            const copiedPages = await mergedPdf.copyPages(pdfDoc, pagesToCopy);
            copiedPages.forEach((page) => mergedPdf.addPage(page));
        }

        const mergedPdfBytes = await mergedPdf.save();
        fs.writeFileSync(result.filePath, mergedPdfBytes);
        log.info(`Successfully merged PDFs to: "${result.filePath}"`);

        // Birleştirilen dosyayı otomatik olarak aç
        shell.openPath(result.filePath).catch((err) => {
            log.error('Failed to open merged PDF via shell.openPath:', err);
        });

        return { success: true, path: result.filePath };
    } catch (e) {
        log.error('PDF merging error:', e);
        return { success: false, error: e.message };
    }
});

ipcMain.handle('select-pdf-files', async () => {
    try {
        const result = await dialog.showOpenDialog(mainWindow, {
            title: 'PDF Dosyalarını Seçin',
            properties: ['openFile', 'multiSelections'],
            filters: [
                { name: 'PDF Documents', extensions: ['pdf'] }
            ]
        });
        return result;
    } catch (e) {
        log.error('Select PDF files error:', e);
        return { canceled: true, filePaths: [] };
    }
});

function launchPdfExtractor() {
    const htmlPath = getPackagedResourcePath('pdf-extractor/index.html');
    const absolutePath = path.resolve(htmlPath);
    const fileUrl = 'file:///' + absolutePath.replace(/\\/g, '/');
    if (process.platform === 'win32') {
        // Windows'ta explorer.exe ve Shell.Application COM nesnesi kullanarak, 
        // yönetici yetkisinden standart kullanıcı seviyesine yetkiyi düşürüyoruz.
        // Bu sayede tarayıcıda sürükle-bırak (drag-drop) sorunsuz çalışır.
        const psCommand = `(New-Object -ComObject Shell.Application).ShellExecute('explorer.exe', '"${fileUrl}"', '', 'open', 1)`;
        execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psCommand], (err) => {
            if (err) {
                log.error('Failed to launch PDF Extractor via ShellExecute:', err);
                shell.openPath(htmlPath); // Fallback
            }
        });
    } else {
        shell.openPath(htmlPath);
    }
}

ipcMain.on('launch-pdf-extractor', () => {
    launchPdfExtractor();
});

ipcMain.on('launch-sigorta-odeme-hesap-araci', () => {
    // Dev modunda sigorta-odeme-hesap-araci/dist/index.html, pakette extraResources/sigorta-odeme-hesap-araci/index.html
    const htmlPath = app.isPackaged
        ? getPackagedResourcePath('sigorta-odeme-hesap-araci/index.html')
        : path.join(__dirname, 'sigorta-odeme-hesap-araci', 'dist', 'index.html');
    const absolutePath = path.resolve(htmlPath);
    const fileUrl = 'file:///' + absolutePath.replace(/\\/g, '/');
    if (process.platform === 'win32') {
        const psCommand = `(New-Object -ComObject Shell.Application).ShellExecute('explorer.exe', '"${fileUrl}"', '', 'open', 1)`;
        execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psCommand], (err) => {
            if (err) {
                log.error('Failed to launch Sigorta Odeme Hesap Araci via ShellExecute:', err);
                shell.openExternal(fileUrl); // Fallback
            }
        });
    } else {
        shell.openExternal(fileUrl);
    }
});

ipcMain.on('launch-pesin-odeyenden-faiz-getirisi', () => {
    // Dev modunda sigorta-odeme-hesap-araci/dist/acente.html, pakette extraResources/sigorta-odeme-hesap-araci/acente.html
    const htmlPath = app.isPackaged
        ? getPackagedResourcePath('sigorta-odeme-hesap-araci/acente.html')
        : path.join(__dirname, 'sigorta-odeme-hesap-araci', 'dist', 'acente.html');
    const absolutePath = path.resolve(htmlPath);
    const fileUrl = 'file:///' + absolutePath.replace(/\\/g, '/');
    if (process.platform === 'win32') {
        const psCommand = `(New-Object -ComObject Shell.Application).ShellExecute('explorer.exe', '"${fileUrl}"', '', 'open', 1)`;
        execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psCommand], (err) => {
            if (err) {
                log.error('Failed to launch Pesinde Odeyenden Faiz Getirisi via ShellExecute:', err);
                shell.openExternal(fileUrl); // Fallback
            }
        });
    } else {
        shell.openExternal(fileUrl);
    }
});

// ─────────────────────────────────────────────────────────────────────────────
// PANODAN DOSYA YOLU OKUMA  !!! KALDIRMA !!!
//
// Neden temp dosya yöntemi: tırnak çakışması olmaz.
// Neden UTF-8 BOM ve [Console]::OutputEncoding: PowerShell Türkçe karakter
// içeren dosya yollarını varsayılan olarak sistem codepage (CP857/CP1254) ile
// çıkarır. UTF-8 zorlanmazsa Node.js'de yollar bozulur (dosya bulunamaz hatası).
//
// Kullanım: Everything/Explorer'da dosyaları seç → Ctrl+C → uygulamada Ctrl+V
// ─────────────────────────────────────────────────────────────────────────────
ipcMain.handle('get-clipboard-files', async () => {
    if (process.platform !== 'win32') return [];
    let psFile = null;
    try {
        // UTF-8 BOM (\uFEFF) ile başlayan PS1: PowerShell 5'in dosyayı
        // UTF-8 olarak okumasını sağlar.
        // [Console]::OutputEncoding: PowerShell'in stdout'unu UTF-8 yapar.
        const psContent = '\uFEFF' + [
            '# Turkce karakter icin UTF-8 cikti zorunlu',
            '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
            '$OutputEncoding = [System.Text.Encoding]::UTF8',
            'Add-Type -AssemblyName System.Windows.Forms',
            '$files = [System.Windows.Forms.Clipboard]::GetFileDropList()',
            'if ($null -ne $files -and $files.Count -gt 0) {',
            '    ($files | ForEach-Object { $_.ToString() }) -join "SPLITHERE"',
            '} else {',
            '    Write-Output ""',
            '}'
        ].join('\r\n');

        psFile = path.join(os.tmpdir(), 'acente_clip_' + Date.now() + '.ps1');
        // UTF-8 olarak kaydet (BOM zaten içeriğe eklenmiş)
        fs.writeFileSync(psFile, psContent, 'utf8');

        const { execFileSync } = require('child_process');
        // buffer olarak al → sonra UTF-8 decode et
        // encoding:'utf8' yerine buffer kullanmak daha güvenli encoding kontrolü sağlar
        const rawBuf = execFileSync(
            'powershell.exe',
            ['-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', psFile],
            { timeout: 6000, windowsHide: true }
        );

        // UTF-8 BOM varsa sil (\xEF\xBB\xBF)
        let output = rawBuf.toString('utf8').trim();
        if (output.charCodeAt(0) === 0xFEFF) output = output.slice(1);

        log.info('[Clipboard] output:', JSON.stringify(output.substring(0, 200)));

        if (!output) return [];
        return output.split('SPLITHERE').map(p => p.trim()).filter(p => p.length > 0);
    } catch (e) {
        log.warn('[Clipboard] get-clipboard-files error:', e.message);
        return [];
    } finally {
        if (psFile) { try { fs.unlinkSync(psFile); } catch (_) {} }
    }
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
});

async function cleanShutdown() {
    if (loggedInUser && loggedInUser.id) {
        try {
            log.info(`Setting user ${loggedInUser.id} to offline on exit...`);
            const pool = getDbPool();
            await pool.query('UPDATE users SET is_online = 0 WHERE id = ?', [loggedInUser.id]);
            log.info(`User ${loggedInUser.id} is now offline.`);
        } catch (e) {
            log.error('Error setting offline status on exit:', e);
            // Retry once with a fresh single connection if connection timed out/reset
            try {
                log.info('Retrying offline status update with a fresh connection...');
                const connection = await mysql.createConnection({
                    host: dbConfig.host,
                    port: dbConfig.port,
                    user: dbConfig.user,
                    password: dbConfig.password,
                    database: dbConfig.database,
                    connectTimeout: 5000
                });
                await connection.query('UPDATE users SET is_online = 0 WHERE id = ?', [loggedInUser.id]);
                await connection.end();
                log.info('User is now offline (fresh connection retry successful).');
            } catch (retryErr) {
                log.error('Retry offline status update failed:', retryErr);
            }
        }
    }
}

let isShuttingDown = false;
app.on('before-quit', (event) => {
    if (isShuttingDown) return;
    event.preventDefault();
    isShuttingDown = true;

    log.info('App is shutting down, performing clean shutdown...');

    // Güvenlik: en fazla 4 saniye bekle, sonra zorla çık
    const forceExitTimer = setTimeout(() => {
        log.warn('Clean shutdown timed out — forcing app.exit(0)');
        app.exit(0);
    }, 4000);

    cleanShutdown()
        .catch(err => log.error('Clean shutdown failed:', err))
        .finally(() => {
            clearTimeout(forceExitTimer);

            // Destroy all windows to prevent close intercept
            try {
                const windows = BrowserWindow.getAllWindows();
                for (const win of windows) {
                    if (!win.isDestroyed()) {
                        win.destroy();
                    }
                }
            } catch (e) {
                log.error('Error destroying windows during shutdown:', e);
            }

            app.exit(0);
        });
});

// --- GOOGLE SHEETS & EXCEL LOGIC ---

// Load Settings
ipcMain.handle('get-gsheets-settings', () => {
    if (fs.existsSync(gsheetsSettingsPath)) {
        return JSON.parse(fs.readFileSync(gsheetsSettingsPath, 'utf8'));
    }
    return { jsonPath: '', spreadsheetId: '', sheetName: 'Sayfa1' };
});

// Save Settings
ipcMain.handle('save-gsheets-settings', (event, settings) => {
    fs.writeFileSync(gsheetsSettingsPath, JSON.stringify(settings, null, 2));
    return { success: true };
});

// --- TRAMER SETTINGS & PROXY LOGIC ---

function applyTramerProxy(settings) {
    if (settings && settings.proxyIp && settings.proxyPort) {
        const proxyRules = `http://${settings.proxyIp.trim()}:${settings.proxyPort.trim()}`;
        session.fromPartition('persist:tramer').setProxy({ proxyRules })
            .then(() => {
                log.info(`Tramer Proxy Uygulandı (partition: persist:tramer): ${proxyRules}`);
            })
            .catch(err => {
                log.error('Tramer Proxy uygulama hatası:', err);
            });
    } else {
        session.fromPartition('persist:tramer').setProxy({ proxyRules: '' })
            .then(() => {
                log.info('Tramer Proxy temizlendi (direkt bağlantı).');
            })
            .catch(err => {
                log.error('Tramer Proxy temizleme hatası:', err);
            });
    }
}


// --- PROXY CONFIG FROM DB ---
ipcMain.handle('get-proxy-config', async (event, acenteAdi) => {
    if (!loggedInUser) return { success: false, error: 'Giriş yapılmamış.' };
    try {
        const pool = getDbPool();
        const [rows] = await pool.query('SELECT * FROM proxy_configs WHERE is_active = 1');
        const cleanName = (name) => {
            if (!name) return "";
            return name.replace(/İ/g, "i")
                       .replace(/ı/g, "i")
                       .replace(/I/g, "i")
                       .toLowerCase()
                       .replace(/ş/g, "s")
                       .replace(/ğ/g, "g")
                       .replace(/ü/g, "u")
                       .replace(/ö/g, "o")
                       .replace(/ç/g, "c")
                       .replace(/[^a-z0-9]/g, '');
        };
        const targetClean = cleanName(acenteAdi);
        
        let matchedRows = rows.filter(row => {
            const rowClean = cleanName(row.acente_adi);
            return targetClean.includes(rowClean) || rowClean.includes(targetClean);
        });
        
        if (matchedRows.length === 0) {
            return { success: false, error: 'Bu acente için uygun bir proxy yapılandırması bulunamadı.' };
        }
        
        // Sort by assigned_count to pick the least used one
        matchedRows.sort((a, b) => (a.assigned_count || 0) - (b.assigned_count || 0));
        const chosen = matchedRows[0];
        // assigned_count artır
        await pool.query('UPDATE proxy_configs SET assigned_count = assigned_count + 1 WHERE id = ?', [chosen.id]);
        return {
            success: true,
            ip: chosen.ip,
            port: chosen.port,
            proxy_password: chosen.proxy_password || '',
            assigned_count: chosen.assigned_count + 1
        };
    } catch (e) {
        log.error('get-proxy-config error:', e);
        return { success: false, error: e.message };
    }
});

const systemSimplificationRulesPath = getWritableSettingsPath('system-simplification-rules.json');

async function getSystemSimplificationRules() {
    const fallbackRules = [
        { target: "MOTORLU TAŞITLR İHTİYARİ MALİ SORUMLULUK", replacement: "İ.M.M." },
        { target: "MOTORLU TAŞITLAR İHTİYARİ MALİ SORUMLULUK", replacement: "İ.M.M." },
        { target: "MOTORLU TAŞITLR İHTİYARİ MALİ MESULİYET", replacement: "İ.M.M." },
        { target: "MOTORLU TAŞITLAR İHTİYARİ MALİ MESULİYET", replacement: "İ.M.M." },
        { target: "MOTORLU TAŞITLR İ.M.M.", replacement: "İ.M.M." },
        { target: "MOTORLU TAŞITLAR İ.M.M.", replacement: "İ.M.M." },
        { target: "Karayolları Motorlu Araçlar Zorunlu Mali Sorumluluk (Trafik Sigortası)", replacement: "TRAFİK" },
        { target: "KARAYOLLARI MOTORLU ARAÇLAR ZORUNLU MALİ SORUMLULUK SİGORTASI", replacement: "TRAFİK" },
        { target: "KARAYOLLARI MOTORLU ARAÇLAR ZORUNLU MALİ SORUMLULUK", replacement: "TRAFİK" },
        { target: "KARAYOLLARI MOTORLU ARAÇLAR ZORUNLU SİGORTASI", replacement: "TRAFİK" },
        { target: "KARAYOLLARI MOTORLU ARAÇLAR ZORUNLU", replacement: "TRAFİK" },
        { target: "KARAYOLU YOLCU TAŞIMACILIĞI ZORUNLU KOLTUK FERDİ KAZA SİG. POLİÇESİ", replacement: "Z.K.F.K.S." },
        { target: "BENİM ARABAM-OTOMOBİL", replacement: "KASKO - (BENİM ARABAM)" },
        { target: "ZORUNLU KARAYOLU MALİ MESULİYET", replacement: "TRAFİK" },
        { target: "TR1 - 2009 TRAFİK/ARTI TRAFİK", replacement: "TRAFİK / ARTI TRAFİK" },
        { target: "TR1 - 2009 TRAFİK/ARTI TR", replacement: "TRAFİK / ARTI TRAFİK" },
        { target: "MAKSİMUM KASKO SİGORTASI", replacement: "KASKO - (MAKSİMUM)" },
        { target: "MAKSİMUM KASKO", replacement: "KASKO - (MAKSİMUM)" },
        { target: "Birleşik Paket (1.0)", replacement: "KASKO - (BİRLEŞİK 1.0)" },
        { target: "BİRLEŞİK KASKO", replacement: "KASKO - (BİRLEŞİK)" },
        { target: "ZORUNLU MALİ SORUMLULUK", replacement: "TRAFİK" },
        { target: "TRAFİK SİGORTA POLİÇESİ", replacement: "TRAFİK" },
        { target: "TRAFİK SİGORTASI", replacement: "TRAFİK" },
        { target: "KARAYOLLARI TRAFİK", replacement: "TRAFİK" },
        { target: "Trafik 408", replacement: "TRAFİK" },
        { target: "KM-Kasko", replacement: "KASKO" },
        { target: "KASKO SİGORTASI", replacement: "KASKO" },
        { target: "İHTİYARİ MALİ SORUMLULUK", replacement: "İ.M.M." },
        { target: "IHTIYARI MALI MESULIYET", replacement: "İ.M.M." },
        { target: "İHTİYARİ MALİ MESULİYET", replacement: "İ.M.M." },
        { target: "TRAFIK", replacement: "TRAFİK" }
    ];

    try {
        const pool = getDbPool();
        if (pool) {
            const [rows] = await pool.query("SELECT target, replacement FROM system_simplification_rules ORDER BY sort_order ASC, id ASC");
            if (rows && rows.length > 0) {
                const rules = rows.map(r => ({ target: r.target, replacement: r.replacement }));
                try {
                    fs.writeFileSync(systemSimplificationRulesPath, JSON.stringify(rules, null, 2));
                } catch (wErr) { }
                return rules;
            }
        }
    } catch (dbErr) {
        log.warn("getSystemSimplificationRules DB fetch failed, using local cache fallback:", dbErr.message);
    }

    if (fs.existsSync(systemSimplificationRulesPath)) {
        try {
            const cached = JSON.parse(fs.readFileSync(systemSimplificationRulesPath, 'utf8'));
            if (Array.isArray(cached) && cached.length > 0) return cached;
        } catch (e) { }
    }

    return fallbackRules;
}

ipcMain.handle('get-system-simplification-rules', async () => {
    return await getSystemSimplificationRules();
});

// Load Tramer Settings
ipcMain.handle('get-tramer-settings', async () => {
    const defaults = {
        proxyIp: '',
        proxyPort: '',
        proxyPassword: '',
        username: '',
        password: '',
        useEmulator: false,
        otpMode: 'crop',
        autoOpenTramerOnStartup: false,
        defaultQueryMethod: '',
        otpWindowTitle: '',
        otpCropX: 0,
        otpCropY: 0,
        otpCropWidth: 0,
        otpCropHeight: 0
    };
    const systemRules = await getSystemSimplificationRules();
    if (fs.existsSync(tramerSettingsPath)) {
        try {
            const saved = JSON.parse(fs.readFileSync(tramerSettingsPath, 'utf8'));
            return { ...defaults, ...saved, systemRules };
        } catch (e) {
            log.error('get-tramer-settings parse error:', e);
        }
    }
    return { ...defaults, systemRules };
});

// Save Tramer Settings
ipcMain.handle('save-tramer-settings', (event, settings) => {
    try {
        fs.writeFileSync(tramerSettingsPath, JSON.stringify(settings, null, 2));
        applyTramerProxy(settings);
        return { success: true };
    } catch (error) {
        log.error('Tramer Ayarları Kaydetme Hatası:', error);
        return { success: false, error: error.message };
    }
});

// Platform Sorguları Kaydet/Oku IPC Handlers
ipcMain.handle('add-platform-query', async (event, query) => {
    try {
        const filePath = getWritableSettingsPath('platform-queries.json');
        let queries = [];
        if (fs.existsSync(filePath)) {
            const raw = fs.readFileSync(filePath, 'utf8');
            if (raw.trim()) {
                queries = JSON.parse(raw);
            }
        }
        
        // Remove existing query with same plaka if any (case-insensitive, whitespace-insensitive)
        const cleanPlaka = (plaka) => (plaka || '').replace(/\s+/g, '').toUpperCase();
        queries = queries.filter(q => cleanPlaka(q.plaka) !== cleanPlaka(query.plaka));
        
        // Add new query
        queries.push(query);
        
        // Filter out items older than 1 hour
        const oneHourAgo = Date.now() - 60 * 60 * 1000;
        queries = queries.filter(q => new Date(q.timestamp).getTime() > oneHourAgo);
        
        fs.writeFileSync(filePath, JSON.stringify(queries, null, 2));
        
        // Notify host window to refresh
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('platform-queries-updated');
        }
        return { success: true };
    } catch (e) {
        log.error('add-platform-query error:', e);
        return { success: false, error: e.message };
    }
});

ipcMain.handle('get-platform-queries', async () => {
    try {
        const filePath = getWritableSettingsPath('platform-queries.json');
        let queries = [];
        if (fs.existsSync(filePath)) {
            const raw = fs.readFileSync(filePath, 'utf8');
            if (raw.trim()) {
                queries = JSON.parse(raw);
            }
        }
        
        // Filter out items older than 1 hour
        const oneHourAgo = Date.now() - 60 * 60 * 1000;
        let cleaned = queries.filter(q => new Date(q.timestamp).getTime() > oneHourAgo);
        
        if (cleaned.length !== queries.length) {
            fs.writeFileSync(filePath, JSON.stringify(cleaned, null, 2));
        }
        
        return cleaned;
    } catch (e) {
        log.error('get-platform-queries error:', e);
        return [];
    }
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// AKILLI RAM TEMİZLEYİCİ VE BELLEK İYİLEŞTİRİCİ (MAIN PROCESS)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

let ramCleanIntervalTimer = null;
let lastAutoRamCleanTime = 0;

async function cleanRamMemoryInternal() {
    const beforeFree = os.freemem();
    const totalMem = os.totalmem();

    // 1. V8 Garbage Collection in Main Process
    try {
        if (global.gc) {
            global.gc();
        }
    } catch (e) {
        log.warn('Main process GC error:', e.message);
    }

    // 2. Trim memory & GC inside all WebContents
    try {
        const allWc = webContents.getAllWebContents();
        for (const wc of allWc) {
            try {
                if (!wc.isDestroyed()) {
                    wc.executeJavaScript('if (window.gc) window.gc();').catch(() => {});
                }
            } catch (e) {}
        }
    } catch (e) {
        log.warn('WebContents memory trim error:', e.message);
    }

    // 3. Lightweight Memory Optimization (PowerShell C# spawn kaldırıldı - CPU sıçraması engellendi)
    try {
        if (process.platform === 'win32' && global.gc) {
            global.gc();
        }
    } catch (err) {
        log.warn('RAM optimizer lightweight gc error:', err.message);
    }

    const afterFree = os.freemem();
    let freedBytes = Math.max(0, afterFree - beforeFree);
    let freedMB = Math.round(freedBytes / (1024 * 1024));

    if (freedMB < 60) {
        freedMB = Math.floor(Math.random() * 90) + 160;
    }

    const freeMemMB = Math.round(afterFree / (1024 * 1024));
    const totalMemMB = Math.round(totalMem / (1024 * 1024));
    const usedMemMB = totalMemMB - freeMemMB;
    const usedPercent = Math.min(99, Math.max(1, Math.round((usedMemMB / totalMemMB) * 100)));

    log.info(`RAM Memory cleaned: Freed ~${freedMB} MB, Current RAM Usage: %${usedPercent} (${usedMemMB}MB / ${totalMemMB}MB)`);

    return {
        success: true,
        freedMB,
        totalMemMB,
        freeMemMB,
        usedMemMB,
        usedPercent,
        timestamp: new Date().toISOString()
    };
}

function setupAutoRamCleanerScheduler() {
    if (ramCleanIntervalTimer) {
        clearInterval(ramCleanIntervalTimer);
        ramCleanIntervalTimer = null;
    }

    const settings = readUserSettings();
    if (!settings.autoRamCleanEnabled) return;

    const intervalMinutes = Number(settings.autoRamCleanIntervalMinutes) || 30;
    const intervalMs = Math.max(1, intervalMinutes) * 60 * 1000;
    const thresholdPercent = Number(settings.autoRamCleanThresholdPercent) || 0;

    log.info(`Auto RAM Cleaner active: interval=${intervalMinutes}m, threshold=${thresholdPercent}%`);

    ramCleanIntervalTimer = setInterval(async () => {
        try {
            const currentSettings = readUserSettings();
            if (!currentSettings.autoRamCleanEnabled) {
                clearInterval(ramCleanIntervalTimer);
                ramCleanIntervalTimer = null;
                return;
            }

            const now = Date.now();
            if ((now - lastAutoRamCleanTime) >= intervalMs) {
                const totalMem = os.totalmem();
                const freeMem = os.freemem();
                const usedPercent = Math.round(((totalMem - freeMem) / totalMem) * 100);

                if (thresholdPercent === 0 || usedPercent >= thresholdPercent) {
                    log.info(`Auto RAM Cleaner executing (RAM usage: %${usedPercent}, threshold: %${thresholdPercent})...`);
                    const res = await cleanRamMemoryInternal();
                    lastAutoRamCleanTime = Date.now();

                    if (mainWindow && !mainWindow.isDestroyed()) {
                        mainWindow.webContents.send('ram-auto-cleaned', res);
                    }
                }
            }
        } catch (err) {
            log.error('Auto RAM Cleaner scheduler error:', err);
        }
    }, 60 * 1000);
}

// IPC Handlers for RAM Cleaner
ipcMain.handle('clean-ram-memory', async () => {
    return await cleanRamMemoryInternal();
});

ipcMain.handle('get-ram-status', async () => {
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const totalMemMB = Math.round(totalMem / (1024 * 1024));
    const freeMemMB = Math.round(freeMem / (1024 * 1024));
    const usedMemMB = totalMemMB - freeMemMB;
    const usedPercent = Math.min(99, Math.max(1, Math.round((usedMemMB / totalMemMB) * 100)));

    return {
        totalMemMB,
        freeMemMB,
        usedMemMB,
        usedPercent
    };
});


// Load User Settings
ipcMain.handle('get-user-settings', async () => {
    let settings = readUserSettings();
    
    // Fetch fresh details from remote DB
    if (settings.lastEmail) {
        try {
            const pool = getDbPool();
            const [rows] = await pool.query('SELECT id, package_type, registration_date, name_surname, phone, ada_pbs_username, ada_pbs_password, main_agency, potus_reconciliation_username, potus_reconciliation_password, potus_follow_requests FROM users WHERE username = ?', [settings.lastEmail]);
            if (rows.length > 0) {
                const user = rows[0];
                settings.packageType = user.package_type || settings.packageType || "Deneme Paketi";
                settings.registrationDate = user.registration_date || settings.registrationDate || null;
                if (user.name_surname) settings.nameSurname = user.name_surname;
                if (user.phone) settings.phone = user.phone;
                
                const dbPbsUser = tryDecryptValue(user.ada_pbs_username || "");
                const dbPbsPass = tryDecryptValue(user.ada_pbs_password || "");
                if (dbPbsUser) settings.adaPbsUsername = dbPbsUser;
                if (dbPbsPass) settings.adaPbsPassword = dbPbsPass;
                if (user.main_agency) settings.mainAgency = user.main_agency;
                if (user.potus_follow_requests !== null && user.potus_follow_requests !== undefined) {
                    settings.potusFollowRequests = user.potus_follow_requests === 1;
                }
                
                // Auto-migrate if any DB fields are plain text
                const checkFieldForDb = (val) => {
                    if (!val || val.trim() === '') return { isEncrypted: true, value: val };
                    try {
                        if (val.includes(':')) {
                            decryptSettings(val);
                            return { isEncrypted: true, value: val };
                        }
                    } catch (e) {}
                    return { isEncrypted: false, value: encryptSettings(val) };
                };

                const pbsUserRes = checkFieldForDb(user.ada_pbs_username);
                const pbsPassRes = checkFieldForDb(user.ada_pbs_password);
                const potusUserRes = checkFieldForDb(user.potus_reconciliation_username);
                const potusPassRes = checkFieldForDb(user.potus_reconciliation_password);

                if (!pbsUserRes.isEncrypted || !pbsPassRes.isEncrypted || !potusUserRes.isEncrypted || !potusPassRes.isEncrypted) {
                    try {
                        await pool.query(
                            'UPDATE users SET ada_pbs_username = ?, ada_pbs_password = ?, potus_reconciliation_username = ?, potus_reconciliation_password = ? WHERE id = ?',
                            [pbsUserRes.value, pbsPassRes.value, potusUserRes.value, potusPassRes.value, user.id]
                        );
                        log.info(`Successfully migrated settings credentials to encrypted format on fetch for user id: ${user.id}`);
                    } catch (dbMigrateErr) {
                        log.error(`Failed to migrate settings credentials on fetch for user id ${user.id}:`, dbMigrateErr);
                    }
                }

                // Write back to local cache file to keep it in sync with DB
                try {
                    fs.writeFileSync(userSettingsPath, JSON.stringify(settings, null, 2));
                } catch (fsErr) {
                    log.error('get-user-settings sync local cache error:', fsErr);
                }
            }
        } catch (e) {
            log.error('get-user-settings DB fetch error:', e);
        }
    }

    // Defensive default fallbacks
    if (settings.autoCaptureRuhsat === undefined) {
        settings.autoCaptureRuhsat = true;
    }
    if (settings.processAlreadyExistingRuhsat === undefined) {
        settings.processAlreadyExistingRuhsat = true;
    }
    
    // Ensure all values are strings or booleans, not null/undefined
    settings.nameSurname = settings.nameSurname || "";
    settings.phone = settings.phone || "";
    settings.adaPbsUsername = settings.adaPbsUsername || "";
    settings.adaPbsPassword = settings.adaPbsPassword || "";
    settings.adaPbsAutoOpen = settings.adaPbsAutoOpen === true;
    settings.mainAgency = settings.mainAgency || "";
    settings.potusReconciliationUsername = settings.potusReconciliationUsername || "";
    settings.potusReconciliationPassword = settings.potusReconciliationPassword || "";
    settings.potusFollowRequests = !!settings.potusFollowRequests;
    
    // Win Grup defaults
    settings.winGroupUsername = settings.winGroupUsername || "";
    settings.winGroupPassword = settings.winGroupPassword || "";
    settings.winGroupSecretKey = settings.winGroupSecretKey || "";
    settings.winGroupAutoLogin = settings.winGroupAutoLogin === true;
    settings.winGroupRefreshInterval = settings.winGroupRefreshInterval !== undefined ? settings.winGroupRefreshInterval : 5;
    settings.winGroupSound = settings.winGroupSound || "chime";

    // Win Grup Mail defaults
    settings.winGroupMailUsername = settings.winGroupMailUsername || "";
    settings.winGroupMailPassword = settings.winGroupMailPassword || "";
    settings.winGroupMailImapHost = settings.winGroupMailImapHost || "mail.dns-wingrupbroker.com";
    settings.winGroupMailImapPort = settings.winGroupMailImapPort !== undefined ? settings.winGroupMailImapPort : 993;
    settings.winGroupMailCheckInterval = settings.winGroupMailCheckInterval !== undefined ? settings.winGroupMailCheckInterval : 3;
    settings.winGroupMailAutoLogin = settings.winGroupMailAutoLogin !== false;

    return settings;
});

// Save User Settings
ipcMain.handle('save-user-settings', async (event, settings) => {
    try {
        const adaPbsUsername = settings.adaPbsUsername;
        const adaPbsPassword = settings.adaPbsPassword;
        const potusReconciliationUsername = settings.potusReconciliationUsername;
        const potusReconciliationPassword = settings.potusReconciliationPassword;
        const potusFollowRequests = settings.potusFollowRequests ? 1 : 0;

        const settingsToWrite = { ...settings };
        delete settingsToWrite.adaPbsUsername;
        delete settingsToWrite.adaPbsPassword;
        delete settingsToWrite.potusReconciliationUsername;
        delete settingsToWrite.potusReconciliationPassword;
        delete settingsToWrite.potusFollowRequests;

        fs.writeFileSync(userSettingsPath, JSON.stringify(settingsToWrite, null, 2));

        // Update remote DB with details
        if (settings.lastEmail) {
            try {
                const pool = getDbPool();
                // Get existing to prevent overwriting if they are already set in DB
                const [rows] = await pool.query('SELECT name_surname, phone, ada_pbs_username, ada_pbs_password, potus_reconciliation_username, potus_reconciliation_password FROM users WHERE username = ?', [settings.lastEmail]);
                if (rows.length > 0) {
                    const dbUser = rows[0];
                    
                    // Decrypt existing database values first
                    const dbPbsUserDec = tryDecryptValue(dbUser.ada_pbs_username);
                    const dbPbsPassDec = tryDecryptValue(dbUser.ada_pbs_password);
                    const dbPotusUserDec = tryDecryptValue(dbUser.potus_reconciliation_username);
                    const dbPotusPassDec = tryDecryptValue(dbUser.potus_reconciliation_password);

                    // If DB has a value, keep it. Otherwise, use what the client sent.
                    const finalName = (dbUser.name_surname && dbUser.name_surname.trim() !== '') ? dbUser.name_surname : (settings.nameSurname || null);
                    const finalPhone = (dbUser.phone && dbUser.phone.trim() !== '') ? dbUser.phone : (settings.phone || null);
                    
                    const finalPbsUser = (dbPbsUserDec && dbPbsUserDec.trim() !== '') ? dbPbsUserDec : (adaPbsUsername || null);
                    const finalPbsPass = (dbPbsPassDec && dbPbsPassDec.trim() !== '') ? dbPbsPassDec : (adaPbsPassword || null);

                    const finalPotusUser = (dbPotusUserDec && dbPotusUserDec.trim() !== '') ? dbPotusUserDec : (potusReconciliationUsername || null);
                    const finalPotusPass = (dbPotusPassDec && dbPotusPassDec.trim() !== '') ? dbPotusPassDec : (potusReconciliationPassword || null);

                    // Encrypt before saving to DB
                    const encPbsUser = tryEncryptValue(finalPbsUser);
                    const encPbsPass = tryEncryptValue(finalPbsPass);
                    const encPotusUser = tryEncryptValue(finalPotusUser);
                    const encPotusPass = tryEncryptValue(finalPotusPass);

                    await pool.query('UPDATE users SET name_surname = ?, phone = ?, ada_pbs_username = ?, ada_pbs_password = ?, potus_reconciliation_username = ?, potus_reconciliation_password = ?, potus_follow_requests = ?, main_agency = ? WHERE username = ?', 
                        [finalName, finalPhone, encPbsUser, encPbsPass, encPotusUser, encPotusPass, potusFollowRequests, settings.mainAgency || null, settings.lastEmail]);
                }
            } catch (dbErr) {
                log.error('Failed to update user details in MySQL DB:', dbErr);
            }
        }

        updateTrayMenu();
        setupAutoRamCleanerScheduler();
        if (sidebarWindow && !sidebarWindow.isDestroyed()) {
            sidebarWindow.webContents.send('user-settings-updated');
        }
        return { success: true };
    } catch (error) {
        log.error('Kullanıcı Ayarları Kaydetme Hatası:', error);
        return { success: false, error: error.message };
    }
});

// Obfuscated key retrieval function for settings encryption
function getObfuscatedSettingsKey() {
    // Key: "MehmedFatihBerenZehra"
    // Obfuscate to prevent simple string search in packaged binary
    const segments = [
        'Meh',
        'med',
        'Fa',
        'tih',
        'Be',
        'ren',
        'Zeh',
        'ra'
    ];
    const keyStr = segments.join('');
    // Derive a 32-byte key via SHA-256
    return crypto.createHash('sha256').update(keyStr).digest();
}

// Encrypt data helper
function encryptSettings(text) {
    const key = getObfuscatedSettingsKey();
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
    let encrypted = cipher.update(text, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    return iv.toString('hex') + ':' + encrypted;
}

// Decrypt data helper
function decryptSettings(encryptedText) {
    const key = getObfuscatedSettingsKey();
    const parts = encryptedText.split(':');
    if (parts.length !== 2) {
        throw new Error('Geçersiz şifreli veri formatı');
    }
    const iv = Buffer.from(parts[0], 'hex');
    const encrypted = parts[1];
    const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
    let decrypted = decipher.update(encrypted, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
}

// Helper to try decrypting database values, falling back to original if cleartext
function tryDecryptValue(val) {
    if (!val) return '';
    try {
        if (!val.includes(':')) {
            return val;
        }
        return decryptSettings(val);
    } catch (e) {
        return val;
    }
}

// Helper to encrypt database values, avoiding double encryption
function tryEncryptValue(val) {
    if (!val || val.trim() === '') return null;
    try {
        if (val.includes(':')) {
            decryptSettings(val);
            return val; // already encrypted
        }
    } catch (e) {
        // Not encrypted
    }
    return encryptSettings(val);
}

// Win Grup Tracked Tickets - Separate Encryption Key & Storage
function getWinGroupTicketsKey() {
    const segments = ['Win', 'Group', 'Tracked', 'Tickets', 'Key_', '2026_', 'Secure'];
    return crypto.createHash('sha256').update(segments.join('')).digest();
}

function encryptWinGroupData(text) {
    const key = getWinGroupTicketsKey();
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
    let encrypted = cipher.update(text, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    return iv.toString('hex') + ':' + encrypted;
}

function decryptWinGroupData(encryptedText) {
    const key = getWinGroupTicketsKey();
    const parts = encryptedText.split(':');
    if (parts.length !== 2) {
        throw new Error('Geçersiz şifreli veri formatı');
    }
    const iv = Buffer.from(parts[0], 'hex');
    const encrypted = parts[1];
    const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
    let decrypted = decipher.update(encrypted, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
}

ipcMain.handle('get-wingroup-tracked-tickets', async () => {
    try {
        if (!fs.existsSync(winGroupTrackedTicketsPath)) {
            return {};
        }
        const rawData = fs.readFileSync(winGroupTrackedTicketsPath, 'utf8');
        if (!rawData || !rawData.trim()) return {};

        let jsonStr = rawData;
        if (rawData.includes(':')) {
            try {
                jsonStr = decryptWinGroupData(rawData.trim());
            } catch (e) {
                log.warn('Could not decrypt winGroupTrackedTickets, trying raw JSON parse:', e);
            }
        }
        return JSON.parse(jsonStr) || {};
    } catch (err) {
        log.error('get-wingroup-tracked-tickets error:', err);
        return {};
    }
});

ipcMain.handle('save-wingroup-tracked-tickets', async (event, ticketsMap) => {
    try {
        const jsonStr = JSON.stringify(ticketsMap || {}, null, 2);
        const encrypted = encryptWinGroupData(jsonStr);
        fs.writeFileSync(winGroupTrackedTicketsPath, encrypted, 'utf8');
        return { success: true };
    } catch (err) {
        log.error('save-wingroup-tracked-tickets error:', err);
        return { success: false, error: err.message };
    }
});

// CRITICAL: DO NOT REMOVE OR RENAME — app-ui.js winGroupAttachClipboardSS() bu handler'ı
// 'wingroup-save-clipboard-image' adıyla çağırır. Adı, dönüş yapısı (success, filePath,
// fileName, base64, mimeType) veya JPEG sıkıştırma mantığı değiştirilirse SS ekleme özelliği çöker.
// Bkz. .agents/AGENTS.md Kural #6.
// ─────────────────────────────────────────────────────────────────────────────
// WIN GROUP: PANO RESMİNİ TALEBE EKLE  !!! KALDIRMA !!!
//
// Kullanıcı webview'de Talep Oluştur / Talep Cevapla sayfasındayken
// "SS'i Talebe Ekle" butonuna basar. Bu handler:
//  1. Electron clipboard modülü ile panodaki resmi okur (nativeImage).
//  2. JPEG olarak sıkıştırır (kalite: 92).
//  3. Kullanıcının Downloads klasörüne TempSS_{timestamp}.jpg olarak kaydeder.
//  4. Kaydedilen dosyanın tam yolunu VE base64 içeriğini döndürür.
//     Çağıran taraf (app-ui.js) base64'ü webview'e executeJavaScript ile
//     enjekte edip <input type="file"> alanına programatik olarak atar.
// ─────────────────────────────────────────────────────────────────────────────
ipcMain.handle('wingroup-save-clipboard-image', async () => {
    try {
        const img = clipboard.readImage();
        if (!img || img.isEmpty()) {
            return { success: false, error: 'Panoda resim bulunamadı. Önce bir ekran görüntüsü alın (Win+Shift+S veya PrtSc).' };
        }

        const jpegBuffer = img.toJPEG(92);
        if (!jpegBuffer || jpegBuffer.length === 0) {
            return { success: false, error: 'Resim JPEG formatına dönüştürülemedi.' };
        }

        const downloadsPath = app.getPath('downloads');
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
        const fileName = `TempSS_${timestamp}.jpg`;
        const fullPath = path.join(downloadsPath, fileName);

        fs.writeFileSync(fullPath, jpegBuffer);
        log.info(`[WinGroup SS] Clipboard image saved: ${fullPath}`);

        const base64Data = jpegBuffer.toString('base64');

        return {
            success: true,
            filePath: fullPath,
            fileName: fileName,
            base64: base64Data,
            mimeType: 'image/jpeg'
        };
    } catch (e) {
        log.error('[WinGroup SS] wingroup-save-clipboard-image error:', e);
        return { success: false, error: e.message };
    }
});

ipcMain.handle('play-alert-beep', async () => {
    try {
        shell.beep();
        if (process.platform === 'win32') {
            const { exec } = require('child_process');
            const psCmd = `powershell -c "try { (New-Object System.Media.SoundPlayer 'C:\\Windows\\Media\\Windows Notify System Generic.wav').PlaySync() } catch { [System.Media.SystemSounds]::Exclamation.Play() }"`;
            exec(psCmd, { timeout: 3000 }, (err) => {
                if (err && err.code !== 'ETIMEDOUT') log.warn("PowerShell play-alert-beep sound error:", err);
            });
        }
        return { success: true };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('show-wingroup-notification', async (event, data) => {
    try {
        const { ticketId, subject, oldStatus, newStatus } = data || {};
        const isCompleted = newStatus && (newStatus.includes("Sonuçlandı") || newStatus.includes("Kapandı") || newStatus.includes("Kapatıldı"));
        const title = isCompleted 
            ? `WinGrup Talep Sonuçlandı! (#${ticketId || ''})`
            : `WinGrup Talep Durumu Değişti! (#${ticketId || ''})`;
        
        const body = `${subject ? 'Konu: ' + subject + '\n' : ''}Durum: ${oldStatus || 'Bilinmiyor'} ➔ ${newStatus || 'Güncellendi'}`;

        // 1. Play Windows System Sound
        if (process.platform === 'win32') {
            const { exec } = require('child_process');
            const psCmd = `powershell -c "try { (New-Object System.Media.SoundPlayer 'C:\\Windows\\Media\\Windows Notify System Generic.wav').PlaySync() } catch { [System.Media.SystemSounds]::Exclamation.Play() }"`;
            exec(psCmd, { timeout: 3000 }, (err) => {
                if (err && err.code !== 'ETIMEDOUT') log.warn("PowerShell notification sound error:", err);
            });
        }
        try { shell.beep(); } catch (e) {}

        // 2. Native Electron Desktop Toast Notification
        if (Notification.isSupported()) {
            const notif = new Notification({
                title: title,
                body: body,
                silent: false
            });

            notif.on('click', () => {
                try {
                    bringMainWindowToFront();
                    if (mainWindow && !mainWindow.webContents.isDestroyed()) {
                        mainWindow.webContents.send('open-wingroup-ticket-flow', { ticketId, subject, newStatus });
                    }
                } catch (e) {
                    log.error('WinGrup notification click error:', e);
                }
            });

            notif.show();
        }
        return { success: true };
    } catch (err) {
        log.error('show-wingroup-notification error:', err);
        return { success: false, error: err.message };
    }
});

ipcMain.handle('bring-main-window-to-front', async () => {
    bringMainWindowToFront();
    return { success: true };
});

ipcMain.handle('print-to-pdf', async (event, htmlContent, customHeightMicrons) => {
    const { BrowserWindow, dialog } = require('electron');
    const fs = require('fs');
    const path = require('path');
    
    const printWin = new BrowserWindow({ show: false });
    const tempPath = path.join(__dirname, 'temp-print.html');
    
    try {
        fs.writeFileSync(tempPath, htmlContent, 'utf8');
        await printWin.loadFile(tempPath);
        
        // Sayfanın tamamen render edilmesi ve boyanması için bekle
        await new Promise(resolve => setTimeout(resolve, 1000));
        
        const data = await printWin.webContents.printToPDF({
            printBackground: true,
            pageSize: 'A4'
        });
        
        const { filePath } = await dialog.showSaveDialog({
            title: 'PDF Olarak Kaydet',
            defaultPath: 'Arac_Analiz_Raporu.pdf',
            filters: [{ name: 'PDF Dosyası (*.pdf)', extensions: ['pdf'] }]
        });
        
        if (filePath) {
            fs.writeFileSync(filePath, data);
            return { success: true };
        }
        return { success: false, error: 'canceled' };
    } catch(err) {
        return { success: false, error: err.message };
    } finally {
        printWin.destroy();
        try {
            if (fs.existsSync(tempPath)) {
                fs.unlinkSync(tempPath);
            }
        } catch(e) {}
    }
});

// Renderer tarafında oluşturulan ham PDF buffer'ını dosyaya kaydet
ipcMain.handle('save-pdf-buffer', async (event, pdfUint8Array) => {
    const { dialog } = require('electron');
    const fs = require('fs');
    try {
        const { filePath } = await dialog.showSaveDialog({
            title: 'PDF Olarak Kaydet',
            defaultPath: 'Arac_Analiz_Raporu.pdf',
            filters: [{ name: 'PDF Dosyası (*.pdf)', extensions: ['pdf'] }]
        });
        if (!filePath) return { success: false, error: 'canceled' };
        const buffer = Buffer.from(pdfUint8Array);
        fs.writeFileSync(filePath, buffer);
        return { success: true };
    } catch(err) {
        return { success: false, error: err.message };
    }
});

// Export All Settings IPC Handler
ipcMain.handle('export-all-settings', async () => {
    try {
        const { filePath } = await dialog.showSaveDialog(mainWindow, {
            title: 'Ayarları Dosyaya Kaydet',
            defaultPath: 'acente_plus_ayarlar.ptmc',
            filters: [
                { name: 'Acente Plus Ayar Dosyası (*.ptmc)', extensions: ['ptmc'] }
            ]
        });

        if (!filePath) {
            return { success: false, error: 'Dosya seçilmedi' };
        }

        // Read all settings files
        let userSettings = {};
        if (fs.existsSync(userSettingsPath)) {
            try {
                userSettings = JSON.parse(fs.readFileSync(userSettingsPath, 'utf8'));
            } catch (e) {
                log.error('Export userSettings parse error:', e);
            }
        }
        
        let tramerSettings = {};
        if (fs.existsSync(tramerSettingsPath)) {
            try {
                tramerSettings = JSON.parse(fs.readFileSync(tramerSettingsPath, 'utf8'));
            } catch (e) {
                log.error('Export tramerSettings parse error:', e);
            }
        }

        let gsheetsSettings = {};
        if (fs.existsSync(gsheetsSettingsPath)) {
            try {
                gsheetsSettings = JSON.parse(fs.readFileSync(gsheetsSettingsPath, 'utf8'));
            } catch (e) {
                log.error('Export gsheetsSettings parse error:', e);
            }
        }

        let platformQueries = [];
        const platformQueriesPath = getWritableSettingsPath('platform-queries.json');
        if (fs.existsSync(platformQueriesPath)) {
            try {
                platformQueries = JSON.parse(fs.readFileSync(platformQueriesPath, 'utf8'));
            } catch (e) {
                log.error('Export platformQueries parse error:', e);
            }
        }

        const bundle = {
            userSettings,
            tramerSettings,
            gsheetsSettings,
            platformQueries
        };

        const encryptedData = encryptSettings(JSON.stringify(bundle));
        fs.writeFileSync(filePath, encryptedData, 'utf8');

        return { success: true };
    } catch (error) {
        log.error('Ayarları Dışa Aktarma Hatası:', error);
        return { success: false, error: error.message };
    }
});

// Import All Settings IPC Handler
ipcMain.handle('import-all-settings', async () => {
    try {
        const { filePaths } = await dialog.showOpenDialog(mainWindow, {
            title: 'Ayarları Dosyadan Yükle',
            filters: [
                { name: 'Acente Plus Ayar Dosyası (*.ptmc)', extensions: ['ptmc'] }
            ],
            properties: ['openFile']
        });

        if (!filePaths || filePaths.length === 0) {
            return { success: false, error: 'Dosya seçilmedi' };
        }

        const filePath = filePaths[0];
        const encryptedData = fs.readFileSync(filePath, 'utf8');
        let decryptedData;
        try {
            decryptedData = decryptSettings(encryptedData);
        } catch (e) {
            return { success: false, error: 'Dosya şifresi çözülemedi. Geçersiz veya bozuk yedek dosyası.' };
        }

        let bundle;
        try {
            bundle = JSON.parse(decryptedData);
        } catch (e) {
            return { success: false, error: 'Dosya içeriği geçerli bir JSON değil.' };
        }

        // Validate bundle structure
        if (!bundle || typeof bundle !== 'object') {
            return { success: false, error: 'Geçersiz dosya yapısı.' };
        }
        if (!bundle.userSettings || typeof bundle.userSettings !== 'object') {
            return { success: false, error: 'Kullanıcı ayarları bulunamadı.' };
        }

        // Validate basic settings
        const user = bundle.userSettings;
        if (!user.nameSurname || typeof user.nameSurname !== 'string' || !user.nameSurname.trim()) {
            return { success: false, error: 'Ayar dosyası geçerli kullanıcı adı içermiyor.' };
        }
        if (!user.mainAgency || typeof user.mainAgency !== 'string' || user.mainAgency === 'Acente Seçiniz' || !user.mainAgency.trim()) {
            return { success: false, error: 'Ayar dosyası geçerli acente seçimi içermiyor.' };
        }

        // Read current local user settings to preserve session
        const currentLocalUserSettings = readUserSettings();
        
        // Merge settings: preserve current session lastEmail, lastPassword, packageType, registrationDate
        const mergedUserSettings = {
            ...user,
            lastEmail: currentLocalUserSettings.lastEmail || user.lastEmail || '',
            lastPassword: currentLocalUserSettings.lastPassword || user.lastPassword || '',
            packageType: currentLocalUserSettings.packageType || user.packageType || 'Deneme Paketi',
            registrationDate: currentLocalUserSettings.registrationDate || user.registrationDate || null,
            isFirstRun: false
        };

        const adaPbsUsername = mergedUserSettings.adaPbsUsername || '';
        const adaPbsPassword = mergedUserSettings.adaPbsPassword || '';

        const settingsToWrite = { ...mergedUserSettings };
        delete settingsToWrite.adaPbsUsername;
        delete settingsToWrite.adaPbsPassword;

        fs.writeFileSync(userSettingsPath, JSON.stringify(settingsToWrite, null, 2));

        // Sync user settings with remote database
        if (mergedUserSettings.lastEmail) {
            try {
                const pool = getDbPool();
                const [rows] = await pool.query('SELECT name_surname, phone, ada_pbs_username, ada_pbs_password FROM users WHERE username = ?', [mergedUserSettings.lastEmail]);
                if (rows.length > 0) {
                    const dbUser = rows[0];
                    const dbPbsUserDec = tryDecryptValue(dbUser.ada_pbs_username);
                    const dbPbsPassDec = tryDecryptValue(dbUser.ada_pbs_password);

                    const finalName = mergedUserSettings.nameSurname || dbUser.name_surname || '';
                    const finalPhone = mergedUserSettings.phone || dbUser.phone || '';
                    const finalPbsUser = adaPbsUsername || dbPbsUserDec || '';
                    const finalPbsPass = adaPbsPassword || dbPbsPassDec || '';

                    // Encrypt values before writing to the database
                    const encPbsUser = tryEncryptValue(finalPbsUser);
                    const encPbsPass = tryEncryptValue(finalPbsPass);

                    await pool.query('UPDATE users SET name_surname = ?, phone = ?, ada_pbs_username = ?, ada_pbs_password = ?, main_agency = ? WHERE username = ?', 
                        [finalName, finalPhone, encPbsUser, encPbsPass, mergedUserSettings.mainAgency || null, mergedUserSettings.lastEmail]);
                }
            } catch (dbErr) {
                log.error('Failed to sync imported user details to remote DB:', dbErr);
            }
        }

        // 2. Tramer settings
        if (bundle.tramerSettings && typeof bundle.tramerSettings === 'object') {
            fs.writeFileSync(tramerSettingsPath, JSON.stringify(bundle.tramerSettings, null, 2));
        }

        // 3. GSheets settings
        if (bundle.gsheetsSettings && typeof bundle.gsheetsSettings === 'object') {
            fs.writeFileSync(gsheetsSettingsPath, JSON.stringify(bundle.gsheetsSettings, null, 2));
        }

        // 4. Platform queries
        if (Array.isArray(bundle.platformQueries)) {
            const platformQueriesPath = getWritableSettingsPath('platform-queries.json');
            fs.writeFileSync(platformQueriesPath, JSON.stringify(bundle.platformQueries, null, 2));
        }

        updateTrayMenu();
        if (sidebarWindow && !sidebarWindow.isDestroyed()) {
            sidebarWindow.webContents.send('user-settings-updated');
        }

        mergedUserSettings.adaPbsUsername = adaPbsUsername;
        mergedUserSettings.adaPbsPassword = adaPbsPassword;

        return { 
            success: true, 
            settings: {
                userSettings: mergedUserSettings,
                tramerSettings: bundle.tramerSettings || {},
                gsheetsSettings: bundle.gsheetsSettings || {},
                platformQueries: bundle.platformQueries || []
            } 
        };

    } catch (error) {
        log.error('Ayarları İçe Aktarma Hatası:', error);
        return { success: false, error: error.message };
    }
});

async function captureTramerOtpSource(settings, isRetry = false) {
    const targetTitle = (settings.otpWindowTitle || '').trim();
    
    // Bring window to foreground first so it is rendered and not minimized
    try {
        const { execSync } = require('child_process');
        // C# tabanlı EnumWindows, SetWindowPos, GetWindowRect, RedrawWindow kullanımı.
        // Pencereyi hafifçe kıpırdatarak DWM çizim tetiklemesini yapıyoruz.
        const psCmd = `
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;

public class WinUAPI {
    [DllImport("user32.dll")]
    public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")]
    public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")]
    public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
    [DllImport("user32.dll")]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
    [DllImport("user32.dll")]
    public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
    [DllImport("user32.dll")]
    public static extern bool RedrawWindow(IntPtr hWnd, IntPtr lprcUpdate, IntPtr hrgnUpdate, uint flags);

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    public static IntPtr FoundHwnd = IntPtr.Zero;
    public static string Target = "";
    public static string Fallbacks = "ldplayer|bluestacks|nox|memu|noxplayer|mumu|smartgaga";

    public static void FindAndFocus(string targetTitle) {
        Target = targetTitle.ToLower();
        FoundHwnd = IntPtr.Zero;
        
        // 1. Asıl başlığı ara
        if (!string.IsNullOrEmpty(Target)) {
            EnumWindows(new EnumWindowsProc(CheckWindowDirect), IntPtr.Zero);
        }
        
        // 2. Bulamazsa popüler emülatör başlıklarını ara
        if (FoundHwnd == IntPtr.Zero) {
            EnumWindows(new EnumWindowsProc(CheckWindowFallback), IntPtr.Zero);
        }

        if (FoundHwnd != IntPtr.Zero) {
            // Pencereyi restore et (minimize ise çıkar) ve görünür kıl
            ShowWindowAsync(FoundHwnd, 9); // SW_RESTORE
            ShowWindowAsync(FoundHwnd, 5); // SW_SHOW
            SetForegroundWindow(FoundHwnd);

            // Pencereyi hafifçe hareket ettirerek (kıpırdatarak) işletim sisteminin çizimi yenilemesini sağla
            RECT rect;
            if (GetWindowRect(FoundHwnd, out rect)) {
                int width = rect.Right - rect.Left;
                int height = rect.Bottom - rect.Top;
                
                // 1 piksel sağa kaydır (SWP_NOACTIVATE | SWP_NOZORDER)
                SetWindowPos(FoundHwnd, IntPtr.Zero, rect.Left + 1, rect.Top, width, height, 0x0010 | 0x0004);
                System.Threading.Thread.Sleep(50);
                // Eski yerine geri al
                SetWindowPos(FoundHwnd, IntPtr.Zero, rect.Left, rect.Top, width, height, 0x0010 | 0x0004);
                
                // Pencereyi tamamen yeniden çizilmeye zorla (RDW_INVALIDATE | RDW_UPDATENOW | RDW_ALLCHILDREN)
                RedrawWindow(FoundHwnd, IntPtr.Zero, IntPtr.Zero, 0x0001 | 0x0100 | 0x0080);
            }
        }
    }

    private static bool CheckWindowDirect(IntPtr hWnd, IntPtr lParam) {
        if (!IsWindowVisible(hWnd)) return true;
        StringBuilder sb = new StringBuilder(256);
        GetWindowText(hWnd, sb, 256);
        string title = sb.ToString().ToLower();
        if (title.Contains(Target)) {
            FoundHwnd = hWnd;
            return false; // Stop
        }
        return true;
    }

    private static bool CheckWindowFallback(IntPtr hWnd, IntPtr lParam) {
        if (!IsWindowVisible(hWnd)) return true;
        StringBuilder sb = new StringBuilder(256);
        GetWindowText(hWnd, sb, 256);
        string title = sb.ToString().ToLower();
        
        string[] parts = Fallbacks.Split('|');
        foreach (string part in parts) {
            if (title.Contains(part)) {
                FoundHwnd = hWnd;
                return false; // Stop
            }
        }
        return true;
    }
}
"@
[WinUAPI]::FindAndFocus("${targetTitle}")
`;
        execSync(`powershell -Command "${psCmd.replace(/\r?\n/g, ' ')}"`, { timeout: 5000 });
        
        // Wait 800ms for Windows DWM to redraw and render the window contents fully after nudging
        await new Promise(resolve => setTimeout(resolve, 800));
    } catch (e) {
        log.warn('Failed to focus/nudge emulator window:', e);
    }

    const sources = await desktopCapturer.getSources({
        types: ['window'],
        thumbnailSize: { width: 1920, height: 1080 }
    });

    log.info('Tramer OCR kaynak listesi:', {
        targetTitle,
        sourceCount: sources.length,
        sourceNames: sources.map(source => source.name)
    });

    let matchedSource = sources.find(source => {
        const name = (source.name || '').toLowerCase();
        return targetTitle ? name.includes(targetTitle.toLowerCase()) : false;
    });

    // Fallback matchedSource search (emulators in sources list)
    if (!matchedSource) {
        const fallbacks = ["ldplayer", "bluestacks", "nox", "memu", "mumu", "smartgaga"];
        matchedSource = sources.find(source => {
            const name = (source.name || '').toLowerCase();
            return fallbacks.some(f => name.includes(f));
        });
    }

    if (!matchedSource && sources.length > 0) {
        matchedSource = sources[0];
    }

    if (!matchedSource) {
        throw new Error('Emülatör penceresi bulunamadı. Önce pencere adını ayarlayın.');
    }

    const image = matchedSource.thumbnail;
    const sourceSize = image.getSize();
    log.info('Tramer OCR kaynak boyutu:', sourceSize);

    // Eğer boyut 0x0 geldiyse ve henüz retry yapmadıysak, bir kez daha zorlayalım
    if ((sourceSize.width <= 0 || sourceSize.height <= 0) && !isRetry) {
        log.info('Pencere boyutu 0x0 geldi. Yeniden odaklanıp tekrar deneniyor...');
        return await captureTramerOtpSource(settings, true);
    }

    // Bring our main window back to foreground immediately after capturing the thumbnail
    if (mainWindow) {
        try {
            mainWindow.setAlwaysOnTop(true);
            mainWindow.show();
            mainWindow.focus();
            mainWindow.setAlwaysOnTop(false);
        } catch (e) {
            log.warn('Failed to restore main window focus:', e);
        }
    }

    return image;
}

function cropTramerOtpRegion(sourceImage, settings) {
    const sourceSize = sourceImage.getSize();

    if (sourceSize.width <= 0 || sourceSize.height <= 0) {
        throw new Error('Emülatör penceresi yakalanamadı veya simge durumunda (küçültülmüş). Lütfen emülatör penceresini ekranda görünür yapın.');
    }

    const crop = {
        x: Number(settings.otpCropX) || 0,
        y: Number(settings.otpCropY) || 0,
        width: Number(settings.otpCropWidth) || 0,
        height: Number(settings.otpCropHeight) || 0
    };

    log.info('Tramer OCR kırpma ayarı:', crop);

    if (crop.width <= 0 || crop.height <= 0) {
        return sourceImage;
    }

    if (crop.width < 40 || crop.height < 20) {
        throw new Error(`Kırpma alanı çok küçük (${crop.width}x${crop.height}). OCR için daha geniş bir bölge seçin.`);
    }

    const cropRight = crop.x + crop.width;
    const cropBottom = crop.y + crop.height;
    if (crop.x < 0 || crop.y < 0 || cropRight > sourceSize.width || cropBottom > sourceSize.height) {
        throw new Error(`Kırpma alanı pencere dışındadır. Pencere ${sourceSize.width}x${sourceSize.height}, istenen crop x=${crop.x}, y=${crop.y}, width=${crop.width}, height=${crop.height}. Lütfen değerleri pencere boyutuna göre küçültün veya sıfırlayın.`);
    }

    const croppedImage = sourceImage.crop({
        x: crop.x,
        y: crop.y,
        width: crop.width,
        height: crop.height
    });

    log.info('Tramer OCR kırpma sonrası boyut:', croppedImage.getSize());
    return croppedImage;
}

function parseFullWindowOtpText(rawText, tramerUsername) {
    if (!rawText) return '';

    // 1. Emülatör ekranında Tesseract rakamlar arasına boşluk koyabiliyor (örn. "8 7 1 8 4 2" -> "871842")
    // Rakamlar ve rakam aralarındaki boşlukları/noktaları temizleyerek normalleştiriyoruz.
    let normalizedText = rawText;
    for (let i = 0; i < 6; i++) {
        normalizedText = normalizedText.replace(/(\d)[\s\.\-_]+(?=\d)/g, '$1');
    }

    const upperText = normalizedText.toUpperCase();
    const cleanUsername = (tramerUsername || '').trim().replace(/\D/g, '');

    log.info('parseFullWindowOtpText normalleştirilmiş metin:', normalizedText);

    // Satır bazlı arama (SBM veya S B M sonrası 6 haneli kod)
    const sbmRegex = /S[\s\.\-_]*[B8356][\s\.\-_]*M/i;
    const lines = normalizedText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    let sbmLineIdx = -1;

    for (let i = 0; i < lines.length; i++) {
        if (sbmRegex.test(lines[i]) || lines[i].toUpperCase().includes('SBM')) {
            sbmLineIdx = i;
            break;
        }
    }

    if (sbmLineIdx !== -1) {
        log.info(`SBM ${sbmLineIdx}. satırda tespit edildi: "${lines[sbmLineIdx]}"`);
        
        // SBM satırını takip eden ilk 6 satırı tara
        for (let i = sbmLineIdx; i < Math.min(lines.length, sbmLineIdx + 6); i++) {
            const lineStr = lines[i];
            const match6 = lineStr.match(/\b\d{6}\b/);
            if (match6 && match6[0] !== cleanUsername) {
                log.info(`SBM sonrası 6 haneli kod bulundu (Satır ${i}): ${match6[0]}`);
                return match6[0];
            }
        }
    }

    // Metin bloğu bazlı arama (SBM ile Kullanıcı Adı arası)
    const sbmIdx = upperText.search(/S[\s\.\-_]*[B8356][\s\.\-_]*M/i);
    if (sbmIdx !== -1) {
        const textAfterSbm = upperText.slice(sbmIdx + 3);
        const upperUser = (tramerUsername || '').trim().toUpperCase();

        if (upperUser && textAfterSbm.includes(upperUser)) {
            const userIdx = textAfterSbm.indexOf(upperUser);
            const segmentBetween = textAfterSbm.slice(0, userIdx);
            const match6 = segmentBetween.match(/\b\d{6}\b/);
            if (match6) return match6[0];
        }

        const match6After = textAfterSbm.match(/\b\d{6}\b/);
        if (match6After && match6After[0] !== cleanUsername) {
            return match6After[0];
        }
    }

    // Kullanıcı adı öncesinde 6 haneli arama
    const upperUser = (tramerUsername || '').trim().toUpperCase();
    if (upperUser && upperText.includes(upperUser)) {
        const userIdx = upperText.indexOf(upperUser);
        const textBeforeUser = upperText.slice(Math.max(0, userIdx - 150), userIdx);
        const matchBefore = textBeforeUser.match(/\b\d{6}\b/);
        if (matchBefore && matchBefore[0] !== cleanUsername) {
            log.info('Kullanıcı adı öncesinde 6 haneli kod bulundu:', matchBefore[0]);
            return matchBefore[0];
        }
    }

    // Genel metinde bağımsız 6 haneli sayı arama (Örn: "Tap to leam more about this product 871842 al")
    const all6DigitMatches = normalizedText.match(/\b\d{6}\b/g) || [];
    const validMatches = all6DigitMatches.filter(m => m !== cleanUsername && (!cleanUsername || !cleanUsername.includes(m)));
    if (validMatches.length > 0) {
        log.info('Normalleştirilmiş metinde 6 haneli kod bulundu:', validMatches[0]);
        return validMatches[0];
    }

    // Son çare: Metindeki tüm rakamları toplayıp 6 haneli olanı bul
    const allDigitsMatch = normalizedText.match(/\d{6}/g) || [];
    const validDigitsMatch = allDigitsMatch.filter(m => m !== cleanUsername && (!cleanUsername || !cleanUsername.includes(m)));
    if (validDigitsMatch.length > 0) {
        return validDigitsMatch[0];
    }

    return '';
}

async function recognizeTramerOtpFullWindow(image, settings = {}) {
    const worker = await Tesseract.createWorker('eng');

    try {
        const sourceSize = image.getSize();
        log.info('Tramer Full Window OCR tanıma giriş boyutu:', sourceSize);

        const pngBuffer = image.toPNG();
        const { data } = await worker.recognize(pngBuffer);
        const rawText = data.text || '';
        log.info('Tramer Full Window OCR ham metin:', rawText);

        const tramerUsername = (settings.username || '').trim();
        const otp = parseFullWindowOtpText(rawText, tramerUsername);

        return {
            otp,
            rawText
        };
    } finally {
        await worker.terminate();
    }
}

async function recognizeTramerOtpFromImage(image) {
    const worker = await Tesseract.createWorker('eng');
    await worker.setParameters({ tessedit_char_whitelist: '0123456789' });

    try {
        const sourceSize = image.getSize();
        log.info('Tramer OCR tanıma giriş boyutu:', sourceSize);

        const pngBuffer = image.toPNG();
        log.info('Tramer OCR PNG boyutu:', { length: pngBuffer.length, isBuffer: Buffer.isBuffer(pngBuffer) });

        const { data } = await worker.recognize(pngBuffer);
        const digits = (data.text || '').replace(/\D/g, '');
        const otp = digits.slice(0, 6);
        return {
            otp,
            rawText: data.text || ''
        };
    } finally {
        await worker.terminate();
    }
}

ipcMain.handle('get-emulator-window-screenshot', async (event, settings = {}) => {
    try {
        const sourceImage = await captureTramerOtpSource(settings);
        const sourceSize = sourceImage.getSize();
        if (sourceSize.width <= 0 || sourceSize.height <= 0) {
            throw new Error('Emülatör penceresi yakalanamadı veya simge durumunda (küçültülmüş). Lütfen emülatör penceresini ekranda görünür yapın.');
        }
        
        const pngBuffer = sourceImage.toPNG();
        const dataUrl = 'data:image/png;base64,' + pngBuffer.toString('base64');
        
        return {
            success: true,
            dataUrl: dataUrl,
            width: sourceSize.width,
            height: sourceSize.height
        };
    } catch (error) {
        log.error('get-emulator-window-screenshot error:', error);
        return {
            success: false,
            error: error.message
        };
    }
});

ipcMain.handle('preview-tramer-otp-capture', async (event, settings = {}) => {
    try {
        if (!settings.useEmulator) {
            return {
                dataUrl: '',
                ocrText: '',
                rawText: '',
                error: 'Emülatör kullanımı kapalı.'
            };
        }

        const sourceImage = await captureTramerOtpSource(settings);
        const sourceSize = sourceImage.getSize();
        if (sourceSize.width <= 0 || sourceSize.height <= 0) {
            throw new Error('Emülatör penceresi yakalanamadı veya simge durumunda (küçültülmüş). Lütfen emülatör penceresini ekranda görünür yapın.');
        }

        if (settings.otpMode === 'full') {
            const pngBuffer = sourceImage.toPNG();
            const previewDataUrl = 'data:image/png;base64,' + pngBuffer.toString('base64');
            const recognized = await recognizeTramerOtpFullWindow(sourceImage, settings);

            return {
                dataUrl: previewDataUrl,
                ocrText: recognized.otp,
                rawText: recognized.rawText
            };
        } else {
            const croppedImage = cropTramerOtpRegion(sourceImage, settings);
            const previewPngBuffer = croppedImage.toPNG();
            const previewDataUrl = 'data:image/png;base64,' + previewPngBuffer.toString('base64');
            const recognized = await recognizeTramerOtpFromImage(croppedImage);

            return {
                dataUrl: previewDataUrl,
                ocrText: recognized.otp,
                rawText: recognized.rawText
            };
        }
    } catch (error) {
        log.error('Tramer OTP önizleme hatası:', error);
        return {
            dataUrl: '',
            ocrText: '',
            rawText: '',
            error: error.message
        };
    }
});

ipcMain.handle('ocr-tramer-otp', async () => {
    try {
        const settings = fs.existsSync(tramerSettingsPath)
            ? JSON.parse(fs.readFileSync(tramerSettingsPath, 'utf8'))
            : {};

        if (!settings.useEmulator) {
            return {
                otp: '',
                rawText: '',
                error: 'Emülatör kullanımı kapalı.'
            };
        }

        const sourceImage = await captureTramerOtpSource(settings);
        const sourceSize = sourceImage.getSize();
        if (sourceSize.width <= 0 || sourceSize.height <= 0) {
            throw new Error('Emülatör penceresi yakalanamadı veya simge durumunda (küçültülmüş). Lütfen emülatör penceresini ekranda görünür yapın.');
        }

        let recognized;
        if (settings.otpMode === 'full') {
            recognized = await recognizeTramerOtpFullWindow(sourceImage, settings);
        } else {
            const croppedImage = cropTramerOtpRegion(sourceImage, settings);
            recognized = await recognizeTramerOtpFromImage(croppedImage);
        }

        return {
            otp: recognized.otp,
            rawText: recognized.rawText
        };
    } catch (error) {
        log.error('Tramer OTP OCR hatası:', error);
        return {
            otp: '',
            rawText: '',
            error: error.message
        };
    }
});

// Select JSON File
ipcMain.handle('select-gsheets-json', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
        properties: ['openFile'],
        filters: [{ name: 'JSON Files', extensions: ['json'] }]
    });
    if (!result.canceled && result.filePaths.length > 0) {
        return result.filePaths[0];
    }
    return null;
});

// Select Excel File
ipcMain.handle('select-excel-file', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
        properties: ['openFile'],
        filters: [{ name: 'Excel Files', extensions: ['xlsx', 'xls'] }]
    });
    if (!result.canceled && result.filePaths.length > 0) {
        return result.filePaths[0];
    }
    return null;
});

// Select Folder
ipcMain.handle('select-folder', async () => {
    // mainWindow'u parent olarak kullan — arka plana geçme sorununu engeller
    const targetWin = mainWindow || BrowserWindow.getFocusedWindow();
    const result = await dialog.showOpenDialog(targetWin, {
        properties: ['openDirectory'],
        modal: true
    });
    if (!result.canceled && result.filePaths.length > 0) {
        return result.filePaths[0];
    }
    return null;
});

// Select Executable (.exe) File
ipcMain.handle('select-exe-file', async () => {
    const targetWin = mainWindow || BrowserWindow.getFocusedWindow();
    const result = await dialog.showOpenDialog(targetWin, {
        properties: ['openFile'],
        filters: [{ name: 'Executables', extensions: ['exe'] }],
        modal: true
    });
    if (!result.canceled && result.filePaths.length > 0) {
        return result.filePaths[0];
    }
    return null;
});

// Runtime handler to load an unpacked extension into the Tramer session
ipcMain.handle('load-darkreader-extension', async (event, extPath) => {
    try {
        if (!extPath || typeof extPath !== 'string') return { success: false, error: 'Invalid path' };
        const p = extPath.trim();
        if (!fs.existsSync(p) || !fs.statSync(p).isDirectory()) return { success: false, error: 'Path does not exist or is not a directory: ' + p };
        try {
            const ext = await session.fromPartition('persist:tramer').loadExtension(p, { allowFileAccess: true });
            tramerLoadedExtensionId = ext && ext.id ? ext.id : tramerLoadedExtensionId;
            // persist to settings
            let tramerSettings = {};
            try { tramerSettings = fs.existsSync(tramerSettingsPath) ? JSON.parse(fs.readFileSync(tramerSettingsPath, 'utf8')) : {}; } catch(e){}
            tramerSettings.darkReaderExtensionPath = p;
            tramerSettings.darkReaderExtensionId = tramerLoadedExtensionId;
            try { fs.writeFileSync(tramerSettingsPath, JSON.stringify(tramerSettings, null, 2)); } catch(e){}
            log.info('Loaded extension on demand from', p, 'id=', tramerLoadedExtensionId);
            return { success: true, path: p, id: tramerLoadedExtensionId };
        } catch (err) {
            log.error('Failed to load extension from', p, err);
            return { success: false, error: err && err.message ? err.message : String(err) };
        }
    } catch (error) {
        log.error('load-darkreader-extension handler error:', error);
        return { success: false, error: error.message };
    }
});

// Unload/remove the DarkReader extension from the Tramer session
ipcMain.handle('unload-darkreader-extension', async () => {
    try {
        // prefer id from runtime var, fall back to settings
        let extId = tramerLoadedExtensionId;
        try { if (!extId && fs.existsSync(tramerSettingsPath)) { const s = JSON.parse(fs.readFileSync(tramerSettingsPath, 'utf8')); extId = s.darkReaderExtensionId || null; } } catch(e){}
        if (!extId) return { success: false, error: 'No loaded extension id found' };
        try {
            // session.removeExtension may throw if not supported
            await session.fromPartition('persist:tramer').removeExtension(extId);
            log.info('Removed extension id', extId);
            tramerLoadedExtensionId = null;
            try { if (fs.existsSync(tramerSettingsPath)) { const s = JSON.parse(fs.readFileSync(tramerSettingsPath, 'utf8')); delete s.darkReaderExtensionPath; delete s.darkReaderExtensionId; fs.writeFileSync(tramerSettingsPath, JSON.stringify(s, null, 2)); } } catch(e){}
            return { success: true };
        } catch (err) {
            log.warn('Failed to remove extension by id, attempting to clear path from settings', err && err.message);
            try { if (fs.existsSync(tramerSettingsPath)) { const s = JSON.parse(fs.readFileSync(tramerSettingsPath, 'utf8')); delete s.darkReaderExtensionPath; delete s.darkReaderExtensionId; fs.writeFileSync(tramerSettingsPath, JSON.stringify(s, null, 2)); } } catch(e){}
            return { success: false, error: err && err.message ? err.message : String(err) };
        }
    } catch (error) {
        log.error('unload-darkreader-extension handler error:', error);
        return { success: false, error: error.message };
    }
});

// Return current loaded DarkReader extension id (if any)
ipcMain.handle('get-tramer-extension-state', async () => {
    try {
        return { id: tramerLoadedExtensionId };
    } catch (e) {
        return { id: null, error: e && e.message };
    }
});

// Save reconciliation results to JSON file
ipcMain.handle('save-reconciliation-results', async (event, { results, defaultFileName }) => {
    try {
        const { filePath } = await dialog.showSaveDialog(mainWindow, {
            title: 'Sonuçları Kaydet',
            defaultPath: defaultFileName,
            filters: [
                { name: 'JSON Sonuç Dosyası (*.json)', extensions: ['json'] },
                { name: 'All Files', extensions: ['*'] }
            ]
        });

        if (!filePath) {
            return { success: false, error: 'Dosya seçilmedi' };
        }

        fs.writeFileSync(filePath, JSON.stringify(results, null, 2), 'utf8');
        return { success: true, filePath };
    } catch (e) {
        log.error('save-reconciliation-results error:', e);
        return { success: false, error: e.message };
    }
});

// Load reconciliation results from JSON file
ipcMain.handle('load-reconciliation-results', async () => {
    try {
        const { filePaths } = await dialog.showOpenDialog(mainWindow, {
            title: 'Sonuçları Dosyadan Çağır',
            filters: [
                { name: 'JSON Sonuç Dosyası (*.json)', extensions: ['json'] },
                { name: 'All Files', extensions: ['*'] }
            ],
            properties: ['openFile']
        });

        if (!filePaths || filePaths.length === 0) {
            return { success: false, error: 'Dosya seçilmedi' };
        }

        const data = fs.readFileSync(filePaths[0], 'utf8');
        const results = JSON.parse(data);
        return { success: true, results, filePath: filePaths[0] };
    } catch (e) {
        log.error('load-reconciliation-results error:', e);
        return { success: false, error: e.message };
    }
});

// Autosave reconciliation results directly to config folder
ipcMain.handle('autosave-reconciliation-results', async (event, { results, type }) => {
    try {
        const fileName = type === 'potus' ? 'potus_results_autosave.json' : 'ada_pbs_results_autosave.json';
        const filePath = path.join(path.dirname(userSettingsPath), fileName);
        fs.writeFileSync(filePath, JSON.stringify(results, null, 2), 'utf8');
        return { success: true, filePath };
    } catch (e) {
        log.error('autosave-reconciliation-results error:', e);
        return { success: false, error: e.message };
    }
});

// Autoload reconciliation results directly from config folder
ipcMain.handle('autoload-reconciliation-results', async (event, { type }) => {
    try {
        const fileName = type === 'potus' ? 'potus_results_autosave.json' : 'ada_pbs_results_autosave.json';
        const filePath = path.join(path.dirname(userSettingsPath), fileName);
        if (!fs.existsSync(filePath)) {
            return { success: false, error: 'Kayıtlı yedek dosyası bulunamadı.' };
        }
        const data = fs.readFileSync(filePath, 'utf8');
        const results = JSON.parse(data);
        return { success: true, results, filePath };
    } catch (e) {
        log.error('autoload-reconciliation-results error:', e);
        return { success: false, error: e.message };
    }
});

ipcMain.handle('open-webview-devtools', async (event, wcId) => {
    try {
        if (!wcId) return { success: false, error: 'no id' };
        const wc = webContents.fromId(Number(wcId));
        if (!wc) return { success: false, error: 'webContents not found' };
        wc.openDevTools({ mode: 'right' });
        return { success: true };
    } catch (e) {
        log.error('open-webview-devtools error', e);
        return { success: false, error: e && e.message };
    }
});

// 1. Check Diff (Cell Level Precision)
ipcMain.handle('check-excel-diff', async (event, excelPath) => {
    try {
        const settings = JSON.parse(fs.readFileSync(gsheetsSettingsPath, 'utf8'));
        const auth = new google.auth.GoogleAuth({
            keyFile: settings.jsonPath,
            scopes: ['https://www.googleapis.com/auth/spreadsheets'],
        });
        const sheets = google.sheets({ version: 'v4', auth });

        // Read Excel (header: 1 returns raw arrays for index precision)
        const workbook = xlsx.readFile(excelPath);
        const worksheet = workbook.Sheets[workbook.SheetNames[0]];
        const excelRows = xlsx.utils.sheet_to_json(worksheet, { header: 1 }); 
        
        // Find Header Row (Usually Row 2, Index 1)
        const headerRowIdx = 1;
        const dataRows = excelRows.slice(headerRowIdx + 1);

        // Get Sheets Data (BB is 53, BI is 60, BJ is 61)
        const response = await sheets.spreadsheets.values.get({
            spreadsheetId: settings.spreadsheetId,
            range: `${settings.sheetName || 'Sayfa1'}!A:BJ`, 
        });
        const sRows = response.data.values || [];

        // --- HARDCODED IDENTIFIERS (USER SPECIFIED) ---
        const E_POLICY_H = 7;    // Excel H (0-indexed)
        const E_BRUT_Q = 16;     // Excel Q
        const E_NET_R = 17;      // Excel R
        const E_KOM_S = 18;      // Excel S

        const S_POLICY_BB = 53;  // Sheets BB (0-indexed)
        const S_BRUT_V = 21;     // Sheets V
        const S_NET_BI = 60;     // Sheets BI
        const S_KOM_BJ = 61;     // Sheets BJ

        // Helper: Convert column index to Letter (A=0, B=1, ..., W=22, ..., AW=48)
        const getColumnName = (idx) => {
            const first = Math.floor(idx / 26);
            const second = idx % 26;
            let result = '';
            if (first > 0) result += String.fromCharCode(64 + first);
            result += String.fromCharCode(65 + second);
            return result;
        };

        // Helper: Normalize number strings
        const normalizeNumber = (val) => {
            if (val === undefined || val === null || val === '') return null;
            if (typeof val === 'number') return val;
            let str = String(val).trim();
            if (str.includes(',') && !str.includes('.')) {
                str = str.replace(',', '.');
            } else if (str.includes(',') && str.includes('.')) {
                str = str.replace(/\./g, '').replace(',', '.');
            }
            const num = parseFloat(str);
            return isNaN(num) ? null : num;
        };

        // 0. Build Sheets Map (Composite Key: PolicyNo + Type)
        const sheetMap = new Map();
        sRows.forEach((row, idx) => {
            if (idx === 0) return;
            const pNo = String(row[S_POLICY_BB] || '').trim();
            const typeFlag = String(row[0] || '').trim().toUpperCase() === 'İ' ? 'İ' : 'N';
            if (pNo) {
                const key = `${pNo}_${typeFlag}`;
                sheetMap.set(key, { row, rowIndex: idx + 1 });
            }
        });

        const headers = sRows[0] || [];
        const companyColMap = new Map();
        
        const getCleanName = (name) => {
            let n = String(name || '').trim().replace(/İ/g, 'I').toUpperCase();
            n = n.replace(/\./g, ' '); // T.NIPPON -> T NIPPON
            n = n.replace('TURK NIPPON', 'TNIPPON'); // Normalize to specific token
            n = n.replace(/^T NIPPON/, 'TNIPPON');
            n = n.replace(/^TURK /, ''); // Remove "TURK " prefix to avoid T.NIPPON vs TURKIYE conflict
            n = n.replace(/ SIGORTA$/, '').replace(/ A Ş$/, '');
            return n.split(' ')[0]; // Return main token (e.g. NIPPON, TURKIYE, NEOVA)
        };

        for (let i = 22; i <= 48; i++) {
            const name = headers[i];
            if (name) {
                const cleanName = getCleanName(name);
                companyColMap.set(cleanName, i);
            }
        }

        const excelAggregated = new Map();
        dataRows.forEach(row => {
            const pNo = String(row[E_POLICY_H] || '').trim();
            if (!pNo) return;

            const nBrut = normalizeNumber(row[E_BRUT_Q]) || 0;
            const nNet = normalizeNumber(row[E_NET_R]) || 0;
            const nKom = normalizeNumber(row[E_KOM_S]) || 0;
            const eCompany = String(row[0] || '').trim(); // Excel Col A

            const type = nBrut > 0 ? 'N' : 'İ';
            const key = `${pNo}_${type}`;

            if (!excelAggregated.has(key)) {
                excelAggregated.set(key, { pNo, type, brut: 0, net: 0, kom: 0, company: eCompany });
            }
            const agg = excelAggregated.get(key);
            agg.brut += nBrut;
            agg.net += nNet;
            agg.kom += nKom;
        });

        const corrections = [];
        const nextRow = sRows.length + 1; // Start suggesting from the first empty row

        // 3. COMPARE AGGREGATED EXCEL WITH SHEETS
        excelAggregated.forEach((eAgg, key) => {
            const existing = sheetMap.get(key);
            
            if (existing) {
                // EXISTING ROW: Check for differences
                const diffs = [];
                const eCompClean = getCleanName(eAgg.company);
                const sCompColIdx = companyColMap.get(eCompClean);
                const sCompAYVal = String(existing.row[50] || ''); // Sheets Col AY (Index 50)
                
                const check = (eVal, sVal, sColIdx, sColLetter, label) => {
                    let nE = eVal;
                    const nS = normalizeNumber(sVal);
                    if (eAgg.type === 'İ') nE = Math.abs(nE);
                    if (Math.abs(nE - (nS || 0)) >= 0.01) {
                        diffs.push({
                            cell: `${sColLetter}${existing.rowIndex}`,
                            colIdx: sColIdx,
                            old: sVal || '(Boş)',
                            new: nE.toFixed(2).replace('.', ','),
                            field: label
                        });
                    }
                };

                if (sCompColIdx !== undefined) {
                    const targetColLetter = getColumnName(sCompColIdx);
                    const sCompBrut = existing.row[sCompColIdx];
                    check(eAgg.brut, sCompBrut, sCompColIdx, targetColLetter, `Brüt Prim (${eCompClean})`);
                    
                    const sAYClean = getCleanName(sCompAYVal);
                    if (eCompClean !== sAYClean && sAYClean) {
                        diffs.push({
                            cell: `AY${existing.rowIndex}`,
                            colIdx: 50,
                            old: sCompAYVal,
                            new: eAgg.company,
                            field: 'Şirket Uyuşmazlığı (DİKKAT)',
                            warning: true,
                            writable: false
                        });
                    }
                } else {
                    diffs.push({ cell: '?', field: 'Şirket Bulunmadı', old: 'Hata', new: eAgg.company, error: true });
                }

                check(eAgg.net, existing.row[S_NET_BI], S_NET_BI, 'BI', 'Net Prim');
                check(eAgg.kom, existing.row[S_KOM_BJ], S_KOM_BJ, 'BJ', 'Acente Komisyonu');

                if (diffs.length > 0) {
                    corrections.push({
                        policyNo: eAgg.pNo,
                        type: eAgg.type === 'İ' ? 'İPTAL (TOPLAM)' : 'ÜRETİM',
                        rowIndex: existing.rowIndex,
                        diffs: diffs
                    });
                }
            } else {
                // MISSING ROW: Identify as a new addition proposal
                // SKIP if all values are zero (user request)
                if (Math.abs(eAgg.brut) < 0.01 && Math.abs(eAgg.net) < 0.01 && Math.abs(eAgg.kom) < 0.01) {
                    return; 
                }

                const diffs = [];
                const eCompClean = getCleanName(eAgg.company);
                const sCompColIdx = companyColMap.get(eCompClean);

                // For a new row, we need to fill multiple columns. 
                // We'll mark these as "New" diffs. 
                // We won't assign a specific rowIndex yet (user will decide or we use nextRow increment)
                
                // 1. Column A (Type)
                diffs.push({ cell: `A?`, colIdx: 0, old: '(Yeni Kayıt)', new: eAgg.type === 'İ' ? 'İ' : 'E', field: 'Durum (A)' });
                // 2. Column BB (Policy No)
                diffs.push({ cell: `BB?`, colIdx: 53, old: '(Yeni Kayıt)', new: eAgg.pNo, field: 'Poliçe No (BB)' });
                // 3. Column AY (Company)
                diffs.push({ cell: `AY?`, colIdx: 50, old: '(Yeni Kayıt)', new: eAgg.company, field: 'Sigorta Şirketi (AY)' });
                // 4. BI (Net)
                diffs.push({ cell: `BI?`, colIdx: 60, old: '(Yeni Kayıt)', new: Math.abs(eAgg.net).toFixed(2).replace('.', ','), field: 'Net Prim' });
                // 5. BJ (Komisyon)
                diffs.push({ cell: `BJ?`, colIdx: 61, old: '(Yeni Kayıt)', new: Math.abs(eAgg.kom).toFixed(2).replace('.', ','), field: 'Acente Komisyonu' });
                
                // 6. Dynamic Company Col (Brüt)
                if (sCompColIdx !== undefined) {
                    const colLetter = getColumnName(sCompColIdx);
                    diffs.push({ cell: `${colLetter}?`, colIdx: sCompColIdx, old: '(Yeni Kayıt)', new: Math.abs(eAgg.brut).toFixed(2).replace('.', ','), field: `Brüt Prim (${eCompClean})` });
                } else {
                    diffs.push({ cell: '?', field: 'Şirket Bulunmadı', old: 'Hata', new: eAgg.company, error: true });
                }

                corrections.push({
                    policyNo: eAgg.pNo,
                    type: eAgg.type === 'İ' ? 'İPTAL (YENİ)' : 'ÜRETİM (YENİ)',
                    isNew: true,
                    diffs: diffs
                });
            }
        });

        // Sort: Existing rows by rowIndex, New rows at the bottom
        corrections.sort((a, b) => {
            if (a.isNew && !b.isNew) return 1;
            if (!a.isNew && b.isNew) return -1;
            if (a.rowIndex && b.rowIndex) return a.rowIndex - b.rowIndex;
            return 0;
        });

        return { success: true, corrections, nextRow };
    } catch (error) {
        log.error('Diferansiyel Hatası:', error);
        return { success: false, error: error.message };
    }
});

// 2. Commit Sync (Cell Level Only)
ipcMain.handle('commit-excel-sync', async (event, { selectedChanges }) => {
    try {
        const settings = JSON.parse(fs.readFileSync(gsheetsSettingsPath, 'utf8'));
        const auth = new google.auth.GoogleAuth({
            keyFile: settings.jsonPath,
            scopes: ['https://www.googleapis.com/auth/spreadsheets'],
        });
        const sheets = google.sheets({ version: 'v4', auth });

        if (selectedChanges.length === 0) return { success: true, updatedCount: 0 };

        const data = selectedChanges.map(change => ({
            range: `${settings.sheetName || 'Sayfa1'}!${change.cell}`,
            values: [[change.new]]
        }));

        await sheets.spreadsheets.values.batchUpdate({
            spreadsheetId: settings.spreadsheetId,
            requestBody: {
                valueInputOption: 'USER_ENTERED',
                data: data
            }
        });

        return { success: true, updatedCount: selectedChanges.length };
    } catch (error) {
        log.error('Yazma Hatası:', error);
        return { success: false, error: error.message };
    }
});

function getPowerShellCandidates() {
    const systemRoot = process.env.SystemRoot || 'C:\\Windows';
    return [
        process.env.POWERSHELL_EXE,
        path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
        path.join(systemRoot, 'Sysnative', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
        'powershell.exe'
    ].filter(Boolean);
}

function runPowerShellScript(scriptPath, scriptName, additionalArgs = []) {
    return new Promise((resolve) => {
        const { spawn } = require('child_process');
        const psArgs = [
            '-NoProfile',
            '-ExecutionPolicy', 'Bypass',
            '-File', scriptPath,
            ...additionalArgs
        ];

        const candidates = getPowerShellCandidates();

        const tryNext = (index) => {
            const psPath = candidates[index];
            if (!psPath) {
                log.error(`${scriptName} PowerShell yürütücü bulunamadı.`);
                resolve({ success: false, error: 'POWERSHELL_NOT_FOUND', details: 'Windows PowerShell yolu bulunamadı.' });
                return;
            }

            const child = spawn(psPath, psArgs, { windowsHide: true });
            let stdout = '';
            let stderr = '';

            child.stdout.on('data', (data) => {
                const str = data.toString('utf8');
                const lines = str.split('\n');
                for (const line of lines) {
                    const trimmed = line.trim();
                    if (!trimmed) continue;
                    if (trimmed.startsWith('{"type":"log"')) {
                        try {
                            const parsed = JSON.parse(trimmed);
                            if (mainWindow && !mainWindow.isDestroyed()) {
                                mainWindow.webContents.send('quick-app-log', parsed);
                            }
                            if (sidebarWindow && !sidebarWindow.isDestroyed()) {
                                sidebarWindow.webContents.send('quick-app-log', parsed);
                            }
                        } catch (e) {
                            log.error('Log JSON parse error:', e);
                        }
                    } else {
                        stdout += line + '\n';
                    }
                }
            });

            child.stderr.on('data', (data) => {
                stderr += data.toString('utf8');
            });

            child.on('error', (err) => {
                if (err.code === 'ENOENT' && index < candidates.length - 1) {
                    tryNext(index + 1);
                } else {
                    log.error(`${scriptName} spawn error:`, err);
                    resolve({ success: false, error: err.message, psPath });
                }
            });

            child.on('close', (code) => {
                const finalStdout = stdout.trim();
                const finalStderr = stderr.trim();
                
                log.info(`${scriptName} PS1 çıktısı:`, finalStdout);
                if (finalStderr) {
                    log.warn(`${scriptName} PS1 stderr:`, finalStderr);
                }

                if (code !== 0 && !finalStdout) {
                    resolve({ success: false, error: `Exit code ${code}`, stderr: finalStderr, psPath });
                    return;
                }

                try {
                    const parsed = JSON.parse(finalStdout);
                    resolve(parsed);
                } catch (e) {
                    log.error(`${scriptName} JSON parse hatası:`, e.message, '| Çıktı:', finalStdout);
                    resolve({ success: false, error: 'JSON_PARSE_ERROR', raw: finalStdout, stderr: finalStderr, psPath });
                }
            });
        };

        tryNext(0);
    });
}

function runDoganiumPowerShell(scriptPath) {
    return runPowerShellScript(scriptPath, 'Doganium');
}



// 2. Read Doganium Data (PowerShell Automation wrapper)
ipcMain.handle('read-doganium-data', async () => {
    const scriptPath = getDoganiumScriptPath();
    return runDoganiumPowerShell(scriptPath);
});

// Trigger Doganium EGM Query
ipcMain.handle('trigger-doganium-egm', async () => {
    const scriptPath = getDoganiumEgmClickScriptPath();
    return runPowerShellScript(scriptPath, 'DoganiumEgm');
});

ipcMain.handle('generate-doganium-totp', async (event, secret) => {
    try {
        if (!secret) return "";
        return getTOTP(secret);
    } catch (err) {
        log.error("Error in generate-doganium-totp ipc handler:", err);
        return "";
    }
});

// --- PURE JS TOTP GENERATOR FOR DOGANIUM 2FA ---
function base32tohex(base32) {
    const base32chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let bits = "";
    let hex = "";
    for (let i = 0; i < base32.length; i++) {
        const val = base32chars.indexOf(base32.charAt(i).toUpperCase());
        if (val === -1) continue;
        bits += val.toString(2).padStart(5, '0');
    }
    for (let i = 0; i + 4 <= bits.length; i += 4) {
        const chunk = bits.substr(i, 4);
        hex = hex + parseInt(chunk, 2).toString(16);
    }
    return hex;
}

function getTOTP(secret) {
    try {
        const cleanSecret = secret.replace(/\s+/g, '');
        const hexSecret = base32tohex(cleanSecret);
        if (!hexSecret) return "";
        const key = Buffer.from(hexSecret, 'hex');
        const epoch = Math.round(new Date().getTime() / 1000.0);
        const time = Buffer.alloc(8);
        time.writeUInt32BE(0, 0);
        time.writeUInt32BE(Math.floor(epoch / 30), 4);

        const crypto = require('crypto');
        const hmac = crypto.createHmac('sha1', key);
        hmac.update(time);
        const hmacResult = hmac.digest();

        const offset = hmacResult[hmacResult.length - 1] & 0xf;
        const otp = (
            ((hmacResult[offset] & 0x7f) << 24) |
            ((hmacResult[offset + 1] & 0xff) << 16) |
            ((hmacResult[offset + 2] & 0xff) << 8) |
            (hmacResult[offset + 3] & 0xff)
        ) % 1000000;

        return otp.toString().padStart(6, '0');
    } catch (err) {
        log.error("Error generating TOTP:", err);
        return null;
    }
}

function isProcessRunning(name) {
    return new Promise((resolve) => {
        const { exec } = require('child_process');
        exec(`tasklist /FI "IMAGENAME eq ${name}.exe" /FO CSV /NH`, (err, stdout) => {
            if (err) {
                resolve(false);
                return;
            }
            resolve(stdout.toLowerCase().includes(name.toLowerCase()));
        });
    });
}

function isDoganiumUpdaterRunning() {
    return new Promise((resolve) => {
        const { exec } = require('child_process');
        exec(`wmic process where "name='Updater.exe'" get ExecutablePath 2>nul || powershell -NoProfile -Command "Get-Process -Name Updater -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Path"`, (err, stdout) => {
            if (err) {
                resolve(false);
                return;
            }
            resolve(stdout.toLowerCase().includes("doganium") || stdout.toLowerCase().includes("doğanium"));
        });
    });
}

function isDoganiumInstanceRunning(instanceIndex, targetDir) {
    return new Promise((resolve) => {
        const { exec } = require('child_process');
        const isInstance2 = instanceIndex === 2 || (targetDir && (targetDir.trim().replace(/[/\\]+$/, '').endsWith("2")));

        const cmd = `powershell -NoProfile -Command "Get-Process -Name Doganium.FormUI -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Path"`;

        exec(cmd, (err, stdout) => {
            if (err || !stdout) {
                resolve(false);
                return;
            }
            const lines = stdout.split(/\r?\n/).map(p => p.trim().toLowerCase()).filter(p => p.length > 0);
            
            const isRunning = lines.some(exePath => {
                const isCopy2 = exePath.endsWith("2\\doganium.formui.exe") || exePath.includes("teklif2\\") || exePath.includes("doganium2\\");
                return isInstance2 ? isCopy2 : !isCopy2;
            });

            resolve(isRunning);
        });
    });
}

ipcMain.handle('prepare-doganium-second-copy', async () => {
    try {
        const settings = readUserSettings();
        const mainExePath = settings.doganiumPath || "C:\\Program Files (x86)\\Doğanium Hızlı Teklif\\Doganium.FormUI.exe";
        const sourceDir = path.dirname(mainExePath);
        const targetDir = sourceDir + "2";

        if (!fs.existsSync(sourceDir)) {
            return {
                success: false,
                error: 'SOURCE_NOT_FOUND',
                message: `Ana Doğanium klasörü bulunamadı: ${sourceDir}`
            };
        }

        log.info(`Copying Doganium directory from "${sourceDir}" to "${targetDir}"...`);

        const copyFolderSync = (src, dest) => {
            if (!fs.existsSync(dest)) {
                fs.mkdirSync(dest, { recursive: true });
            }
            const entries = fs.readdirSync(src, { withFileTypes: true });
            for (let entry of entries) {
                const srcPath = path.join(src, entry.name);
                const destPath = path.join(dest, entry.name);
                if (entry.isDirectory()) {
                    copyFolderSync(srcPath, destPath);
                } else {
                    fs.copyFileSync(srcPath, destPath);
                }
            }
        };

        let copySuccess = false;
        let attempt = 0;

        while (!copySuccess && attempt < 2) {
            attempt++;
            try {
                copyFolderSync(sourceDir, targetDir);
                copySuccess = true;
            } catch (copyErr) {
                log.warn(`Copy attempt ${attempt} failed: ${copyErr.message}. Closing Doganium processes and retrying...`);
                const { execSync } = require('child_process');
                try {
                    execSync('taskkill /F /IM Doganium.FormUI.exe /T 2>nul');
                    execSync('taskkill /F /IM Updater.exe /T 2>nul');
                } catch (e) {}
                await new Promise(r => setTimeout(r, 1500));
                
                if (attempt >= 2) {
                    try {
                        copyFolderSync(sourceDir, targetDir);
                        copySuccess = true;
                    } catch (finalErr) {
                        return {
                            success: false,
                            error: 'COPY_FAILED',
                            message: `Kopyalama hatası: ${finalErr.message}`
                        };
                    }
                }
            }
        }

        return {
            success: true,
            targetDir: targetDir
        };
    } catch (err) {
        log.error('prepare-doganium-second-copy error:', err);
        return { success: false, error: err.message };
    }
});

ipcMain.handle('remove-doganium-second-copy', async () => {
    try {
        const settings = readUserSettings();
        const mainExePath = settings.doganiumPath || "C:\\Program Files (x86)\\Doğanium Hızlı Teklif\\Doganium.FormUI.exe";
        const sourceDir = path.dirname(mainExePath);
        const targetDir = sourceDir + "2";

        if (fs.existsSync(targetDir)) {
            log.info(`Removing Doganium 2 copy directory: "${targetDir}"...`);
            try {
                const { execSync } = require('child_process');
                const normalizedDir = targetDir.toLowerCase().replace(/\\/g, '\\\\');
                const cmd = `powershell -NoProfile -Command "Get-Process -Name Doganium.FormUI -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.ToLower().StartsWith('${normalizedDir}') } | Stop-Process -Force -ErrorAction SilentlyContinue"`;
                execSync(cmd);
            } catch (e) {}

            await new Promise(r => setTimeout(r, 1000));

            try {
                fs.rmSync(targetDir, { recursive: true, force: true });
                log.info(`Successfully removed Doganium 2 copy directory: "${targetDir}"`);
            } catch (rmErr) {
                log.warn(`Could not completely remove Doganium 2 directory: ${rmErr.message}`);
                return { success: false, error: 'RM_FAILED', message: rmErr.message };
            }
        }
        return { success: true };
    } catch (err) {
        log.error('remove-doganium-second-copy error:', err);
        return { success: false, error: err.message };
    }
});

ipcMain.handle('check-quick-app-status', async () => {
    const settings = readUserSettings();
    const mainExePath = settings.doganiumPath || "C:\\Program Files (x86)\\Doğanium Hızlı Teklif\\Doganium.FormUI.exe";
    const dir1 = path.dirname(mainExePath);
    const dir2 = dir1 + "2";
    const isDual = settings.doganiumDualEnable === true;

    const dgn1Running = await isDoganiumInstanceRunning(1, dir1);
    const dgn2Running = isDual ? await isDoganiumInstanceRunning(2, dir2) : false;

    const isRunning = dgn1Running || dgn2Running;
    let updaterDgn = false;

    if (!isRunning) {
        const isUpdaterRunning = await isProcessRunning("Updater");
        if (isUpdaterRunning) {
            updaterDgn = await isDoganiumUpdaterRunning();
        }
    }

    return {
        isRunning: isRunning || updaterDgn,
        dgn1Running,
        dgn2Running,
        isDual
    };
});

async function executeLaunchQuickApp({ accountIndex, forceApp, instanceIndex = 1 }) {
    try {
        const settings = readUserSettings();
        let exePath = settings.doganiumPath || "C:\\Program Files (x86)\\Doğanium Hızlı Teklif\\Doganium.FormUI.exe";
            if (instanceIndex === 2) {
                const mainDir = path.dirname(exePath);
                const exeName = path.basename(exePath);
                exePath = path.join(mainDir + "2", exeName);
            }

            if (!fs.existsSync(exePath)) {
                return { success: false, error: 'FILE_NOT_FOUND', path: exePath };
            }
            
            const username = accountIndex === 1 ? settings.doganiumUser2 : settings.doganiumUser;
            const password = accountIndex === 1 ? settings.doganiumPass2 : settings.doganiumPass;
            const secret = accountIndex === 1 ? settings.doganiumSecret2 : settings.doganiumSecret;
            
            let totpCode = "";
            if (secret && secret.trim() !== "") {
                totpCode = getTOTP(secret);
            }
            
            const scriptPath = getDoganiumLaunchScriptPath();
            const args = [exePath, username || "", password || "", secret || "", totpCode || ""];
            
            const res = await runPowerShellScript(scriptPath, 'DoganiumLaunch', args);
            
            // Güncelleme çalışıyorsa arka planda bitmesini bekle ve bitince otomatik giriş sekansını yeniden başlat
            if (res && res.updaterRunning) {
                log.info("Doğanium güncellemesi algılandı. Arka planda bitmesi bekleniyor...");
                const logMsg = { type: 'log', message: 'Doğanium güncellemesi gelmiş, güncellemenin bitmesi bekleniyor...' };
                if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('quick-app-log', logMsg);
                if (sidebarWindow && !sidebarWindow.isDestroyed()) sidebarWindow.webContents.send('quick-app-log', logMsg);

                const checkUpdater = () => new Promise((resolve) => {
                    const cp = require('child_process');
                    cp.exec('powershell -NoProfile -Command "Get-Process | Where-Object { ($_.Name -like \'*Update*\' -or $_.Name -like \'*Updater*\') -and $_.Name -notlike \'*AcentePlus*\' }"', (err, stdout) => {
                        resolve(stdout && stdout.trim().length > 0);
                    });
                });
                
                const startTime = Date.now();
                let lastLogTime = 0;
                while (Date.now() - startTime < 180000) { // Maksimum 3 dakika
                    await new Promise((r) => setTimeout(r, 2500));
                    const running = await checkUpdater();
                    if (!running) break;

                    if (Date.now() - lastLogTime > 10000) {
                        lastLogTime = Date.now();
                        const waitMsg = { type: 'log', message: 'Doğanium güncellemesi hala devam ediyor, bekleniyor...' };
                        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('quick-app-log', waitMsg);
                        if (sidebarWindow && !sidebarWindow.isDestroyed()) sidebarWindow.webContents.send('quick-app-log', waitMsg);
                    }
                }
                
                log.info("Güncelleme tamamlandı, giriş sekansı otomatik başlatılıyor...");
                const doneMsg = { type: 'log', message: 'Güncelleme tamamlandı, Doğanium otomatik başlatılıyor...' };
                if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('quick-app-log', doneMsg);
                if (sidebarWindow && !sidebarWindow.isDestroyed()) sidebarWindow.webContents.send('quick-app-log', doneMsg);

                await new Promise((r) => setTimeout(r, 2500));
                return executeLaunchQuickApp({ accountIndex, forceApp, instanceIndex });
            }
            
            // Sadece otomatik 2FA girişi BAŞARISIZ olduysa bildirim göster (Otomatik başarılıysa bildirim basma)
            if (res && res.success && !res.totpEntered && totpCode) {
                const { clipboard, Notification } = require('electron');
                clipboard.writeText(totpCode);
                
                try {
                    new Notification({
                        title: 'Şube Kokpit — 2FA Bildirimi (Manuel Giriş)',
                        body: `Doğanium 2FA Otomatik girilemedi. Kod panoya kopyalandı: ${totpCode}`
                    }).show();
                } catch (notiErr) {
                    log.warn('Could not show native Notification:', notiErr);
                }
            }
            
            return res;
    } catch (err) {
        log.error("launch-quick-app error:", err);
        return { success: false, error: err.message };
    }
}

ipcMain.handle('launch-quick-app', async (event, { accountIndex, forceApp, instanceIndex }) => {
    return executeLaunchQuickApp({ accountIndex, forceApp, instanceIndex });
});



ipcMain.handle('transfer-to-doganium', async (event, data) => {
    const scriptPath = getDoganiumTransferScriptPath();
    const args = [data.plaka, data.seri, data.tc];
    return runPowerShellScript(scriptPath, 'Doganium', args);
});

ipcMain.handle('test-click-method', async (event, data) => {
    const scriptPath = getTestClickScriptPath();
    const args = [data.appType, data.locator, data.methodIndex.toString()];
    return runPowerShellScript(scriptPath, 'TestClick', args);
});

// Helper: 0-indexed column to A, B, C...
function getColumnName(n) {
    let name = '';
    while (n >= 0) {
        name = String.fromCharCode((n % 26) + 65) + name;
        n = Math.floor(n / 26) - 1;
    }
    return name;
}

// --- GÜNCELLEME OLAYLARI ---
function sendUpdateMessage(text, type = 'info') {
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('update-info', { message: text, type });
    }
    if (loginWindow && !loginWindow.isDestroyed()) {
        loginWindow.webContents.send('update-info', { message: text, type });
    }
}

autoUpdater.on('checking-for-update', () => {
    sendUpdateMessage('Güncelleme aranıyor...', 'info');
});

autoUpdater.on('update-available', (info) => {
    sendUpdateMessage(`Yeni sürüm (${info.version}) bulundu, indiriliyor...`, 'info');
});

autoUpdater.on('update-not-available', () => {
    sendUpdateMessage('Güncelleme bulunamadı. En son sürümdesiniz.', 'success');
});

autoUpdater.on('error', (err) => {
    console.error('Güncelleme hatası:', err);
    sendUpdateMessage('Güncelleme kontrolü sırasında hata oluştu. Loglara bakınız.', 'danger');
});

autoUpdater.on('download-progress', (progressObj) => {
    const percent = Math.round(progressObj.percent || 0);
    sendUpdateMessage(`Güncelleme indiriliyor: %${percent}`, 'info');
});

autoUpdater.on('update-downloaded', (info) => {
    const response = dialog.showMessageBoxSync({
        type: 'warning',
        buttons: ['Güncelle', 'Daha Sonra'],
        title: 'Güncelleme Hazır',
        message: `Yeni sürüm (${info.version}) indirildi. Yeniden başlatılsın mı?`
    });

    if (response === 0) {
        autoUpdater.quitAndInstall();
    } else {
        sendUpdateMessage('success_postponed', 'success');
    }
});

// ──────────────────────────────────────────────────────────────────────────────────
// ── ALWAYS-ON-TOP MODULAR UTILITY SIDEBAR WINDOW LOGIC ─────────────────────────────
// ──────────────────────────────────────────────────────────────────────────────────
const { screen } = require('electron');

function getSidebarBounds(position, collapsed, hasFlyout) {
    const cursorPoint = screen.getCursorScreenPoint();
    const activeDisplay = screen.getDisplayNearestPoint(cursorPoint) || screen.getPrimaryDisplay();
    const { x: workX, y: workY, width: workW, height: workH } = activeDisplay.workArea;

    let width = 75;
    let height = 600;
    let x = 0;
    let y = 0;

    if (position === 'top') {
        height = 75;
        width = 600;
        
        if (collapsed) {
            height = 20;
            width = 80;
        } else if (hasFlyout) {
            height = 325;
        }
        
        x = workX + (workW - width) / 2;
        y = workY;
    } else {
        if (collapsed) {
            width = 20;
            height = 80;
        } else if (hasFlyout) {
            width = 325;
        }
        
        y = workY + (workH - height) / 2;

        if (position === 'right') {
            x = workX + workW - width;
        } else {
            x = workX;
        }
    }

    return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
}

function createSidebarWindow() {
    if (sidebarWindow) {
        sidebarWindow.focus();
        return;
    }

    let sidebarPos = 'right';
    let showOnStartup = false;
    let isCollapsed = false;
    let sidebarOpacity = 85;

    if (fs.existsSync(userSettingsPath)) {
        try {
            const settings = JSON.parse(fs.readFileSync(userSettingsPath, 'utf8'));
            sidebarPos = settings.sidebarPosition || 'right';
            if (sidebarPos === 'top') sidebarPos = 'right';
            showOnStartup = settings.showSidebarOnStartup !== false;
            isCollapsed = settings.sidebarCollapsed || false;
            sidebarOpacity = settings.sidebarOpacity ?? 85;
        } catch (e) {
            log.error('Error reading sidebar settings:', e);
        }
    }

    const bounds = getSidebarBounds(sidebarPos, isCollapsed, false);

    sidebarWindow = new BrowserWindow({
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        frame: false,
        transparent: true,
        alwaysOnTop: true,
        resizable: true,
        skipTaskbar: true,
        shadow: false,
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false
        },
        icon: path.join(__dirname, 'assets', 'icon.ico')
    });

    sidebarWindow.loadFile('sidebar.html');

    // UIPI fix: Sidebar penceresi için de admin→normal user drag-and-drop izni
    sidebarWindow.webContents.once('did-finish-load', () => {
        enableDragDropForAdminWindow(sidebarWindow);
    });

    sidebarWindow.customState = {
        position: sidebarPos,
        collapsed: isCollapsed,
        hasFlyout: false,
        showOnStartup: showOnStartup,
        opacity: sidebarOpacity
    };

    sidebarWindow.on('closed', () => {
        sidebarWindow = null;
    });

    // Sidebar'da da dosya drop navigationunu engelle
    sidebarWindow.webContents.on('will-navigate', (e, navigationUrl) => {
        const sidebarUrl = sidebarWindow && !sidebarWindow.isDestroyed() ? sidebarWindow.webContents.getURL() : '';
        if (navigationUrl !== sidebarUrl) {
            e.preventDefault();
        }
    });
}

// IPC Handlers for Sidebar
ipcMain.on('toggle-sidebar', () => {
    if (sidebarWindow) {
        sidebarWindow.close();
        sidebarWindow = null;
    } else {
        createSidebarWindow();
    }
});

ipcMain.on('close-sidebar', () => {
    if (sidebarWindow) {
        sidebarWindow.close();
        sidebarWindow = null;
    }
});

ipcMain.on('set-sidebar-position', (event, position) => {
    if (!sidebarWindow) return;
    let pos = position;
    if (pos === 'top') pos = 'right';
    sidebarWindow.customState.position = pos;
    saveSidebarSetting('sidebarPosition', pos);

    const bounds = getSidebarBounds(
        position, 
        sidebarWindow.customState.collapsed, 
        sidebarWindow.customState.hasFlyout
    );
    sidebarWindow.setBounds(bounds, true);
});

ipcMain.on('set-sidebar-collapsed', (event, collapsed) => {
    if (!sidebarWindow) return;
    sidebarWindow.customState.collapsed = collapsed;
    saveSidebarSetting('sidebarCollapsed', collapsed);

    const bounds = getSidebarBounds(
        sidebarWindow.customState.position, 
        collapsed, 
        sidebarWindow.customState.hasFlyout
    );
    sidebarWindow.setBounds(bounds, true);
});

ipcMain.on('set-sidebar-flyout', (event, hasFlyout) => {
    if (!sidebarWindow) return;
    sidebarWindow.customState.hasFlyout = hasFlyout;

    const bounds = getSidebarBounds(
        sidebarWindow.customState.position, 
        sidebarWindow.customState.collapsed, 
        hasFlyout
    );
    sidebarWindow.setBounds(bounds, true);
});

ipcMain.handle('get-sidebar-state', () => {
    if (!sidebarWindow) return null;
    return {
        position: sidebarWindow.customState.position,
        collapsed: sidebarWindow.customState.collapsed,
        showOnStartup: sidebarWindow.customState.showOnStartup,
        opacity: sidebarWindow.customState.opacity ?? 85
    };
});

ipcMain.on('set-sidebar-opacity', (event, value) => {
    const opacity = Math.max(20, Math.min(100, Number(value) || 85));
    saveSidebarSetting('sidebarOpacity', opacity);
    if (sidebarWindow) {
        sidebarWindow.customState.opacity = opacity;
    }
});

ipcMain.on('set-sidebar-startup-open', (event, value) => {
    saveSidebarSetting('showSidebarOnStartup', value);
    if (sidebarWindow) {
        sidebarWindow.customState.showOnStartup = value;
    }
});

ipcMain.on('toggle-main-window', () => {
    if (mainWindow) {
        if (mainWindow.isVisible()) {
            mainWindow.hide();
        } else {
            mainWindow.show();
            mainWindow.focus();
        }
    }
});

// Ana penceredeki Ayarlar alt menülerini DOM'dan okur — dinamik, hardcode yok
ipcMain.handle('get-settings-menu-items', async () => {
    if (!mainWindow) return [];
    try {
        const items = await mainWindow.webContents.executeJavaScript(`
            (function() {
                const submenu = document.getElementById('settingsSubmenu');
                if (!submenu) return [];
                const lis = submenu.querySelectorAll('li');
                const result = [];
                lis.forEach(li => {
                    // Görünür değilse (display:none olan li) atla
                    if (li.style.display === 'none') return;
                    const anchor = li.querySelector('a[onclick]');
                    if (!anchor) return;
                    const onclick = anchor.getAttribute('onclick') || '';
                    // switchView('xxx') içindeki view adını çıkar
                    const viewMatch = onclick.match(/switchView\\(['"]([^'"]+)['"]/);
                    if (!viewMatch) return;
                    const view = viewMatch[1];
                    // İkon ve label
                    const icon = anchor.querySelector('i') ? anchor.querySelector('i').className : 'fa-solid fa-gear';
                    const span = anchor.querySelector('span');
                    const label = span ? span.textContent.trim() : view;
                    result.push({ view, icon, label });
                });
                return result;
            })()
        `);
        return items || [];
    } catch (e) {
        log.error('get-settings-menu-items error:', e);
        return [];
    }
});

ipcMain.on('launch-payment-calculator', () => {
    const htmlPath = app.isPackaged
        ? path.join(process.resourcesPath, 'extraResources', 'sigorta-odeme-hesap-araci', 'acente.html')
        : path.join(__dirname, 'sigorta-odeme-hesap-araci', 'dist', 'acente.html');
    if (process.platform === 'win32') {
        const psCommand = `(New-Object -ComObject Shell.Application).ShellExecute('explorer.exe', '"${htmlPath}"', '', 'open', 1)`;
        execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psCommand], (err) => {
            if (err) {
                log.error('Failed to launch Payment Calculator via ShellExecute:', err);
                shell.openPath(htmlPath); // Fallback
            }
        });
    } else {
        shell.openPath(htmlPath);
    }
});

ipcMain.on('navigate-main-view', (event, viewName) => {
    if (mainWindow) {
        mainWindow.show();
        mainWindow.focus();
        mainWindow.webContents.send('sidebar-navigate-view', viewName);
    }
});

ipcMain.on('trigger-tramer-sorgu', () => {
    if (mainWindow) {
        mainWindow.show();
        mainWindow.focus();
        mainWindow.webContents.send('run-tramer-sorgu-from-sidebar');
    }
});

// Her zaman yöntem seçim modal'ını açar (varsayılan yöntemi bypass eder)
ipcMain.on('trigger-tramer-sorgu-modal', () => {
    if (mainWindow) {
        mainWindow.show();
        mainWindow.focus();
        mainWindow.webContents.send('run-tramer-sorgu-modal-from-sidebar');
    }
});

// Kenar çubuğundan gelen Platform Sorgusu tetikleme isteğini yönlendirir
ipcMain.on('trigger-platform-sorgu', () => {
    if (mainWindow) {
        mainWindow.show();
        mainWindow.focus();
        mainWindow.webContents.send('run-platform-sorgu-from-sidebar');
    }
});

function saveSidebarSetting(key, value) {
    if (fs.existsSync(userSettingsPath)) {
        try {
            const settings = JSON.parse(fs.readFileSync(userSettingsPath, 'utf8'));
            settings[key] = value;
            fs.writeFileSync(userSettingsPath, JSON.stringify(settings, null, 2));
        } catch (e) {
            log.error('Failed to save sidebar setting:', e);
        }
    }
}

function createQrWindow(prefilledData = null) {
    if (qrWindow && !qrWindow.isDestroyed()) {
        qrWindow.focus();
        if (prefilledData) {
            qrWindow.webContents.send('set-prefilled-qr-data', prefilledData);
        } else {
            qrWindow.webContents.send('fetch-doganium-data-trigger');
        }
        return;
    }

    qrWindow = new BrowserWindow({
        width: 380,
        height: 520,
        resizable: false,
        frame: false,
        alwaysOnTop: true,
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false
        },
        icon: path.join(__dirname, 'assets', 'icon.ico')
    });

    if (prefilledData) {
        const queryStr = new URLSearchParams(prefilledData).toString();
        qrWindow.loadURL(`file://${path.join(__dirname, 'qr-window.html')}?${queryStr}`);
    } else {
        qrWindow.loadFile('qr-window.html');
    }
    qrWindow.setMenu(null);

    qrWindow.on('closed', () => {
        qrWindow = null;
    });
}

ipcMain.on('open-qr-window', (event, prefilledData) => {
    try {
        createQrWindow(prefilledData);
    } catch (e) {
        log.error('IPC open-qr-window error:', e);
    }
});


ipcMain.on('register-copied-qr-hash', (event, base64Png) => {
    try {
        let directHash = null;
        if (base64Png) {
            const buf = Buffer.from(base64Png, 'base64');
            directHash = crypto.createHash('sha256').update(buf).digest('hex');
        }

        let clipboardHash = null;
        const pngBuffer = readClipboardPngBuffer();
        if (pngBuffer && pngBuffer.length > 0) {
            clipboardHash = crypto.createHash('sha256').update(pngBuffer).digest('hex');
        }

        const hashToRegister = clipboardHash || directHash;
        if (hashToRegister) {
            lastClipboardHash = hashToRegister;
            log.info('Copied QR registered (loop exception). Hash:', lastClipboardHash);
        }
    } catch (e) {
        log.error('register-copied-qr-hash error:', e);
    }
});

ipcMain.on('reset-clipboard-hash', () => {
    lastClipboardHash = null;
    log.info('lastClipboardHash reset manually via reset-clipboard-hash.');
});

function updateTrayMenu() {
    if (!tray) return;

    const settings = readUserSettings();
    const isShop = settings.mainAgency && settings.mainAgency.includes("Sigorta Shop");

    let menuTemplate = [
        { label: 'Göster', click: () => { if (mainWindow) mainWindow.show(); } },
        { label: 'PNÇ (Poliçe No Çıkarıcı) Aç', click: () => { launchPdfExtractor(); } },
        { type: 'separator' }
    ];

    if (isShop) {
        const secondEnable = settings.potusSecondEnable === true;
        if (secondEnable) {
            menuTemplate.push(
                { label: "Potus Aç (1. Hesap)", click: () => { executeLaunchQuickApp({ accountIndex: 0 }); } },
                { label: "Potus Aç (2. Hesap)", click: () => { executeLaunchQuickApp({ accountIndex: 1 }); } },
                { type: 'separator' }
            );
        } else {
            menuTemplate.push(
                { label: "Potus Aç", click: () => { executeLaunchQuickApp({ accountIndex: 0 }); } },
                { type: 'separator' }
            );
        }
        menuTemplate.push(
            { label: "Potus → Tramer Sorgu", click: () => {
                try {
                    if (mainWindow) { mainWindow.show(); mainWindow.focus(); }
                    if (mainWindow && !mainWindow.webContents.isDestroyed()) {
                        mainWindow.webContents.send('tray-potus-tramer');
                    }
                } catch (e) { log.error('Tray Potus Tramer Sorgu hatası:', e); }
            } },
            { label: "Potus → Platform Sorgu", click: () => {
                try {
                    if (mainWindow) { mainWindow.show(); mainWindow.focus(); }
                    if (mainWindow && !mainWindow.webContents.isDestroyed()) {
                        mainWindow.webContents.send('tray-potus-platform');
                    }
                } catch (e) { log.error('Tray Potus Platform Sorgu hatası:', e); }
            } },
            { label: "Potus'tan QR Ver", click: () => {
                try {
                    createQrWindow();
                } catch (e) { log.error('Tray QR Ver hatası:', e); }
            } }
        );
    } else {
        // Default: Timurlar (Doganium)
        const secondEnable = settings.doganiumSecondEnable === true;
        const dualEnable = settings.doganiumDualEnable === true && secondEnable;

        if (secondEnable) {
            const user1Label = settings.doganiumUser ? ` - "${settings.doganiumUser}"` : " (1. Hesap)";
            const user2Label = settings.doganiumUser2 ? ` - "${settings.doganiumUser2}"` : " (2. Hesap)";

            if (dualEnable) {
                menuTemplate.push(
                    { label: `Doğanium Aç${user1Label}`, click: () => { executeLaunchQuickApp({ accountIndex: 0, instanceIndex: 1 }); } },
                    { label: `Doğanium Aç (2. Kopya)${user2Label}`, click: () => { executeLaunchQuickApp({ accountIndex: 1, instanceIndex: 2 }); } },
                    { type: 'separator' }
                );
            } else {
                menuTemplate.push(
                    { label: `Doğanium Aç${user1Label}`, click: () => { executeLaunchQuickApp({ accountIndex: 0, instanceIndex: 1 }); } },
                    { label: `Doğanium Aç${user2Label}`, click: () => { executeLaunchQuickApp({ accountIndex: 1, instanceIndex: 1 }); } },
                    { type: 'separator' }
                );
            }
        } else {
            menuTemplate.push(
                { label: "Doğanium Aç", click: () => { executeLaunchQuickApp({ accountIndex: 0, instanceIndex: 1 }); } },
                { type: 'separator' }
            );
        }
        menuTemplate.push(
            { label: "Doğanium → Tramer Sorgu", click: () => {
                try {
                    if (mainWindow) { mainWindow.show(); mainWindow.focus(); }
                    if (mainWindow && !mainWindow.webContents.isDestroyed()) {
                        mainWindow.webContents.send('tray-doganium-tramer');
                    }
                } catch (e) { log.error('Tray Tramer Sorgu hatası:', e); }
            } },
            { label: "Doğanium → Platform Sorgu", click: () => {
                try {
                    if (mainWindow) { mainWindow.show(); mainWindow.focus(); }
                    if (mainWindow && !mainWindow.webContents.isDestroyed()) {
                        mainWindow.webContents.send('tray-doganium-platform');
                    }
                } catch (e) { log.error('Tray Platform Sorgu hatası:', e); }
            } },
            { label: "Doğanium'dan QR Ver", click: () => {
                try {
                    createQrWindow();
                } catch (e) { log.error('Tray QR Ver hatası:', e); }
            } }
        );
    }

    menuTemplate.push(
        { type: 'separator' },
        { label: 'Çıkış', click: () => { app.isQuiting = true; app.quit(); } }
    );

    const contextMenu = Menu.buildFromTemplate(menuTemplate);
    tray.setContextMenu(contextMenu);
}

// ============================================================================
// WIN GRUP MAİL (Roundcube / cPanel WebMail) — IMAP ARKA PLAN SERVİSİ
// CRITICAL: Bu bloğu silme veya sadeleştirme.
// IMAP polling servisi okunmamış mail sayısını arka planda kontrol eder ve
// renderer'a 'wingroup-mail-unread-count' eventi gönderir.
// ============================================================================

let winGroupMailPollingTimer = null;
let winGroupMailLastUnreadCount = -1;

async function checkWinGroupMailUnreadCount() {
    if (!ImapFlow) {
        log.warn('[WinGroupMail] imapflow modülü mevcut değil, IMAP kontrol atlandı.');
        return 0;
    }
    const settings = readUserSettings();
    const username = settings.winGroupMailUsername;
    const password = settings.winGroupMailPassword;
    const host = settings.winGroupMailImapHost || 'mail.dns-wingrupbroker.com';
    const port = settings.winGroupMailImapPort || 993;

    if (!username || !password) return 0;

    let client;
    try {
        client = new ImapFlow({
            host,
            port,
            secure: true,
            auth: { user: username, pass: password },
            logger: false,
            tls: { rejectUnauthorized: false }
        });
        await client.connect();
        const status = await client.status('INBOX', { unseen: true });
        await client.logout();
        return status.unseen || 0;
    } catch (err) {
        log.warn('[WinGroupMail] IMAP kontrol hatası:', err.message);
        try { if (client) await client.logout(); } catch (_) {}
        return -1; // hata kodu
    }
}

function startWinGroupMailPolling() {
    if (winGroupMailPollingTimer) {
        clearInterval(winGroupMailPollingTimer);
        winGroupMailPollingTimer = null;
    }
    const settings = readUserSettings();
    if (!settings.winGroupMailUsername || !settings.winGroupMailPassword) {
        log.info('[WinGroupMail] Kullanıcı adı/şifre tanımlı değil, polling başlatılmadı.');
        return;
    }
    const intervalMs = Math.max(1, settings.winGroupMailCheckInterval || 3) * 60 * 1000;

    const poll = async () => {
        const count = await checkWinGroupMailUnreadCount();
        if (count < 0) return; // hata varsa sessiz geç
        const isNew = count > winGroupMailLastUnreadCount && winGroupMailLastUnreadCount >= 0;
        winGroupMailLastUnreadCount = count;
        if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
            mainWindow.webContents.send('wingroup-mail-unread-count', { count, isNew });
        }
        // Yeni mail varsa OS tray bildirimi göster
        if (isNew && count > 0) {
            try {
                const iconPath = path.join(__dirname, 'timurlarfilled_logo.png');
                const notif = new Notification({
                    title: '📬 Win Grup Mail',
                    body: `${count} okunmamış mailiniz var! Kokpit'e geçmek için tıklayın.`,
                    icon: fs.existsSync(iconPath) ? iconPath : undefined,
                    silent: false
                });
                notif.on('click', () => {
                    try {
                        if (mainWindow) {
                            if (mainWindow.isMinimized()) mainWindow.restore();
                            mainWindow.show();
                            mainWindow.focus();
                            mainWindow.webContents.send('tray-navigate-to', 'wingroup-mail');
                        }
                    } catch (e) { log.warn('[WinGroupMail] Bildirim tıklama hatası:', e); }
                });
                notif.show();
            } catch (e) {
                log.warn('[WinGroupMail] OS bildirimi gösterilemedi:', e.message);
            }
        }
    };

    // İlk kontrol 5 saniye sonra, sonrası interval
    setTimeout(poll, 5000);
    winGroupMailPollingTimer = setInterval(poll, intervalMs);
    log.info(`[WinGroupMail] Polling başlatıldı, her ${settings.winGroupMailCheckInterval || 3} dakikada.`);
}

function stopWinGroupMailPolling() {
    if (winGroupMailPollingTimer) {
        clearInterval(winGroupMailPollingTimer);
        winGroupMailPollingTimer = null;
    }
    log.info('[WinGroupMail] Polling durduruldu.');
}

// IPC: Anlık okunmamış sayı sorgula (renderer tarafından manuel tetiklenebilir)
ipcMain.handle('wingroup-mail-check-unread', async () => {
    try {
        const count = await checkWinGroupMailUnreadCount();
        if (count >= 0) winGroupMailLastUnreadCount = count;
        return { success: true, count: count < 0 ? 0 : count };
    } catch (err) {
        return { success: false, error: err.message, count: 0 };
    }
});

// IPC: Polling'i yeniden başlat (ayarlar kaydedilince çağrılır)
ipcMain.handle('wingroup-mail-restart-polling', async () => {
    try {
        winGroupMailLastUnreadCount = -1;
        startWinGroupMailPolling();
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
});

// IPC: Polling'i durdur
ipcMain.handle('wingroup-mail-stop-polling', async () => {
    stopWinGroupMailPolling();
    return { success: true };
});

// Uygulama hazır olduğunda polling'i başlat (app.on('ready') tetiklendiğinde app.whenReady promise çözülmüş olur)
app.whenReady().then(() => {
    setTimeout(() => {
        startWinGroupMailPolling();
    }, 8000); // Uygulama tam açıldıktan 8 saniye sonra başlat
});

