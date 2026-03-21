const { app, BrowserWindow, ipcMain, globalShortcut, dialog } = require('electron');
const { autoUpdater } = require('electron-updater');
const log = require('electron-log');
const path = require('path');
const fs = require('fs');
const xlsx = require('xlsx');
const { google } = require('googleapis');

// --- SETTINGS PATH ---
const gsheetsSettingsPath = path.join(app.getPath('userData'), 'gsheets-settings.json');

// --- LOG AYARLARI ---
autoUpdater.logger = log;
autoUpdater.logger.transports.file.level = 'info';
log.info('Uygulama Başlıyor...');

let mainWindow;

function createMainWindow() {
    mainWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false
        },
        icon: path.join(__dirname, 'assets', 'icon.ico')
    });

    mainWindow.loadFile('index.html');
    mainWindow.maximize();
    mainWindow.setMenu(null);

    mainWindow.webContents.on('did-finish-load', () => {
        mainWindow.webContents.send('app-version', app.getVersion());
    });
}

app.whenReady().then(() => {
    createMainWindow();

    globalShortcut.register('F12', () => {
        try {
            if (mainWindow && !mainWindow.webContents.isDestroyed()) {
                mainWindow.webContents.toggleDevTools();
            }
        } catch (e) {
            console.error('F12 Hatası:', e.message);
        }
    });

    if (app.isPackaged) {
        autoUpdater.checkForUpdatesAndNotify();
    }
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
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

// Sync Logic
ipcMain.handle('run-excel-sync', async (event, excelPath) => {
    try {
        // 1. Load Settings
        if (!fs.existsSync(gsheetsSettingsPath)) throw new Error('Google Sheets ayarları bulunamadı.');
        const settings = JSON.parse(fs.readFileSync(gsheetsSettingsPath, 'utf8'));
        if (!settings.jsonPath || !settings.spreadsheetId) throw new Error('Eksik ayarlar: JSON yolu veya Spreadsheet ID.');

        const auth = new google.auth.GoogleAuth({
            keyFile: settings.jsonPath,
            scopes: ['https://www.googleapis.com/auth/spreadsheets'],
        });
        const sheets = google.sheets({ version: 'v4', auth });

        // 2. Read Excel
        const workbook = xlsx.readFile(excelPath);
        const sheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[sheetName];
        // Header on Row 2 based on previous peek
        const excelData = xlsx.utils.sheet_to_json(worksheet, { range: 1 }); 
        
        if (excelData.length === 0) throw new Error('Excel dosyası boş veya okunamadı.');

        // 3. Get Existing Sheets Data
        const response = await sheets.spreadsheets.values.get({
            spreadsheetId: settings.spreadsheetId,
            range: `${settings.sheetName || 'Sayfa1'}!A:Z`,
        });
        const rows = response.data.values || [];
        
        // Find 'Poliçe No' column index in Sheets (Assuming Row 1 is header)
        const sheetHeaders = rows[0] || [];
        const policyNoIdx = sheetHeaders.findIndex(h => h.includes('Poliçe No'));
        
        // If Sheets is empty, use Excel headers
        let headersToUse = sheetHeaders;
        if (rows.length === 0) {
            headersToUse = Object.keys(excelData[0]);
            await sheets.spreadsheets.values.update({
                spreadsheetId: settings.spreadsheetId,
                range: `${settings.sheetName || 'Sayfa1'}!A1`,
                valueInputOption: 'RAW',
                requestBody: { values: [headersToUse] }
            });
        }

        const existingPolicies = new Set(rows.slice(1).map(r => r[policyNoIdx]));

        // 4. Find Missing Rows
        const missingRows = excelData.filter(row => {
            const pNo = String(row['Poliçe No'] || row['Tam Poliçe No'] || '');
            return pNo && !existingPolicies.has(pNo);
        });

        if (missingRows.length === 0) {
             return { success: true, message: 'Tüm kayıtlar zaten güncel. Eklenecek yeni poliçe bulunamadı.', addedCount: 0 };
        }

        // 5. Append Missing Rows
        const valuesToAppend = missingRows.map(row => headersToUse.map(h => row[h] || ''));
        
        await sheets.spreadsheets.values.append({
            spreadsheetId: settings.spreadsheetId,
            range: `${settings.sheetName || 'Sayfa1'}!A2`,
            valueInputOption: 'USER_ENTERED',
            requestBody: { values: valuesToAppend }
        });

        return { success: true, message: `${missingRows.length} yeni poliçe başarıyla eklendi.`, addedCount: missingRows.length };

    } catch (error) {
        log.error('Senkronizasyon Hatası:', error);
        return { success: false, error: error.message };
    }
});

// --- GÜNCELLEME OLAYLARI ---
function sendUpdateMessage(text, type = 'info') {
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('update-info', { message: text, type });
    }
}

autoUpdater.on('update-available', (info) => {
    sendUpdateMessage(`Yeni sürüm (${info.version}) bulundu, indiriliyor...`, 'info');
});

autoUpdater.on('update-downloaded', (info) => {
    const response = dialog.showMessageBoxSync({
        type: 'warning',
        buttons: ['Güncelle', 'Daha Sonra'],
        title: 'Güncelleme Hazır',
        message: `Yeni sürüm (${info.version}) indirildi. Yeniden başlatılsın mı?`
    });
    if (response === 0) autoUpdater.quitAndInstall();
});
