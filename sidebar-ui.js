const { ipcRenderer, webUtils, clipboard } = require('electron');

let currentPosition = 'right';
let isCollapsed = false;
let activePanel = null;
let pdfFiles = [];
let clipboardTimer = null;
let sidebarOpacity = 85; // 20-100, sadece icon-bar modundayken uygulanır

// DOM Elements
const sidebarContainer = document.getElementById('sidebar-container');
const collapseHandle = document.getElementById('collapse-handle');
const flyoutPanel = document.getElementById('flyout-panel');
const mainArea = document.getElementById('main-area');

// Navigation buttons — tüm icon-bar içindeki data-target butonlarını secer (footer-icons dahil)
const btnToggleMain = document.getElementById('btn-toggle-main-window');
const navButtons = document.querySelectorAll('#icon-bar .icon-btn[data-target]');
const btnCloseSidebar = document.getElementById('btn-close-sidebar');

// Panel Section views
const panelSections = document.querySelectorAll('.panel-section');

// Startup / Setup
document.addEventListener('DOMContentLoaded', async () => {
    try {
        const settings = await ipcRenderer.invoke('get-user-settings');
        if (settings) {
            applyThemeColor(settings);
        }
    } catch (e) {
        console.warn("Theme load error in sidebar:", e);
    }

    // 1. Get initial state from main process
    const state = await ipcRenderer.invoke('get-sidebar-state');
    if (state) {
        currentPosition = state.position || 'right';
        isCollapsed = state.collapsed || false;
        sidebarOpacity = state.opacity ?? 85;
        
        // Apply position class
        updatePositionClasses(currentPosition);
        
        // Apply startup checkbox
        const startupOpenCheck = document.getElementById('sidebar-startup-open');
        if (startupOpenCheck) {
            startupOpenCheck.checked = !!state.showOnStartup;
        }
        
        // Apply saved opacity
        const slider = document.getElementById('sidebar-opacity-slider');
        const label = document.getElementById('sidebar-opacity-label');
        if (slider) slider.value = sidebarOpacity;
        if (label) label.textContent = `%${sidebarOpacity}`;
        applyOpacity(false); // flyout kapalı, opasıte uygulanır
    }

    // 2. Bind navigation buttons
    navButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            const targetId = btn.getAttribute('data-target');
            toggleFlyoutPanel(targetId, btn);
        });
    });

    // Main window toggle
    btnToggleMain.addEventListener('click', () => {
        ipcRenderer.send('toggle-main-window');
    });

    // Tramer Sorgusu Başlat – Ana pencereyi Tramer görünümüne geçirir ve sorguyu başlatır
    const btnTramerSorgu = document.getElementById('btn-tramer-sorgu');
    if (btnTramerSorgu) {
        btnTramerSorgu.addEventListener('click', () => {
            ipcRenderer.send('navigate-main-view', 'tramer');
            // Kısa gecikme sonra renderer'a sorguyu tetikleme sinyali gönder
            setTimeout(() => {
                ipcRenderer.send('trigger-tramer-sorgu');
            }, 350);
        });
    }

    // Büyüteç Butonu – Her zaman sorgu yöntemi seçim modalını açar (default'u pas geçer)
    const btnTramerSorguSecim = document.getElementById('btn-tramer-sorgu-secim');
    if (btnTramerSorguSecim) {
        btnTramerSorguSecim.addEventListener('click', () => {
            ipcRenderer.send('navigate-main-view', 'tramer');
            setTimeout(() => {
                ipcRenderer.send('trigger-tramer-sorgu-modal');
            }, 350);
        });
    }

    // Platform Sorgu Butonları (Doğanium ve Potus)
    const btnDoganiumPlatformSorgu = document.getElementById('btn-doganium-platform-sorgu');
    if (btnDoganiumPlatformSorgu) {
        btnDoganiumPlatformSorgu.addEventListener('click', () => {
            ipcRenderer.send('navigate-main-view', 'tramer');
            setTimeout(() => {
                ipcRenderer.send('trigger-platform-sorgu');
            }, 350);
        });
    }

    const btnPotusPlatformSorgu = document.getElementById('btn-potus-platform-sorgu');
    if (btnPotusPlatformSorgu) {
        btnPotusPlatformSorgu.addEventListener('click', () => {
            ipcRenderer.send('navigate-main-view', 'tramer');
            setTimeout(() => {
                ipcRenderer.send('trigger-platform-sorgu');
            }, 350);
        });
    }



    // Close entire sidebar
    btnCloseSidebar.addEventListener('click', () => {
        ipcRenderer.send('close-sidebar');
    });

    // Panel close buttons (crosses)
    document.querySelectorAll('.panel-close-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            closeFlyoutPanel();
        });
    });

    // Collapse handle
    collapseHandle.addEventListener('click', () => {
        toggleCollapse();
    });

    // Positioning Buttons
    document.getElementById('btn-pos-left').addEventListener('click', () => setSidebarPosition('left'));
    document.getElementById('btn-pos-right').addEventListener('click', () => setSidebarPosition('right'));

    // Startup settings checkbox listener
    document.getElementById('sidebar-startup-open').addEventListener('change', (e) => {
        ipcRenderer.send('set-sidebar-startup-open', e.target.checked);
    });

    // Şeffaflık slider
    const opacitySlider = document.getElementById('sidebar-opacity-slider');
    const opacityLabel = document.getElementById('sidebar-opacity-label');
    if (opacitySlider) {
        opacitySlider.addEventListener('input', () => {
            sidebarOpacity = parseInt(opacitySlider.value, 10);
            if (opacityLabel) opacityLabel.textContent = `%${sidebarOpacity}`;
            applyOpacity(!activePanel ? false : true); // flyout durumuna göre
            ipcRenderer.send('set-sidebar-opacity', sidebarOpacity);
        });
    }

    // Gelişmiş Ayarlar kısayollarını yükle (dinamik)
    loadSettingsShortcuts();

    // 3. Initialize PDF dropzone & search
    initPdfFeatures();
    initSearchFeatures();
    
    // 4. Start clipboard monitoring
    startClipboardMonitoring();

    // 5. Load agency-based buttons visibility
    await updateAgencyElements();

    // 6. Listen for settings updates to reload agency-based UI
    ipcRenderer.on('user-settings-updated', async () => {
        await updateAgencyElements();
        try {
            const settings = await ipcRenderer.invoke('get-user-settings');
            if (settings) {
                applyThemeColor(settings);
            }
        } catch (e) {
            console.warn("Theme update error in sidebar:", e);
        }
        if (activePanel === 'panel-logo') {
            await renderLogoMenu();
        }
    });
});

// Acente seçimine göre Doğanium veya Potus butonlarını göster/gizle
async function updateAgencyElements() {
    try {
        const settings = await ipcRenderer.invoke('get-user-settings');
        const agency = settings.mainAgency || '';
        const isShop = agency && agency.includes("Sigorta Shop");

        const doganiumElements = document.querySelectorAll('.doganium-only-element');
        const potusElements = document.querySelectorAll('.potus-only-element');

        if (isShop) {
            doganiumElements.forEach(el => el.style.display = 'none');
            potusElements.forEach(el => el.style.display = 'flex');
        } else {
            doganiumElements.forEach(el => el.style.display = 'flex');
            potusElements.forEach(el => el.style.display = 'none');
        }
    } catch (e) {
        console.error("updateAgencyElements hatası:", e);
    }
}

// Şeffaflık uygulama yardımcısı
// flyoutOpen: true = tam opak arka plan, false = ayarlı şeffaflık
// CSS opacity yerine background alpha'sını değiştiriyoruz:
// opacity ile tüm element (ikon + metin) şeffaf olurdu; biz sadece arka planı şeffaflaştırıyoruz.
function applyOpacity(flyoutOpen) {
    if (!mainArea) return;
    const alpha = flyoutOpen ? 1.0 : (sidebarOpacity / 100);
    mainArea.style.background = `rgba(15, 23, 42, ${alpha.toFixed(2)})`;
    // backdrop-filter'i sadece şeffaf moddayken uygula (tam opakta gereksiz)
    mainArea.style.backdropFilter = alpha < 1 ? 'blur(20px)' : 'none';
    mainArea.style.webkitBackdropFilter = alpha < 1 ? 'blur(20px)' : 'none';
}

// Ana penceredeki Ayarlar alt menülerini okuyup sidebar'da dinamik butonlar oluşturur.
// Yeni alt menü eklendiğinde otomatik görünür — hiçbir şey hardcode değil.
async function loadSettingsShortcuts() {
    const container = document.getElementById('sidebar-settings-shortcuts');
    if (!container) return;

    // Ana pencereden mevcut ayar menü öğelerini al
    let items = [];
    try {
        items = await ipcRenderer.invoke('get-settings-menu-items');
    } catch (e) {
        console.warn('get-settings-menu-items hatası:', e);
    }

    if (!items || items.length === 0) {
        container.innerHTML = '<p class="text-white-50" style="font-size:0.75rem;">Ayar bulunamadı.</p>';
        return;
    }

    container.innerHTML = items.map(item => `
        <button class="btn btn-outline-secondary btn-sm text-white border-secondary sidebar-settings-btn"
                data-view="${item.view}"
                style="text-align:left; font-size:0.78rem;">
            <i class="${item.icon} me-1"></i>${item.label}
        </button>
    `).join('');

    container.querySelectorAll('.sidebar-settings-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            ipcRenderer.send('navigate-main-view', btn.dataset.view);
        });
    });
}

// Update position-related UI classes
function updatePositionClasses(position) {
    sidebarContainer.className = ''; // Reset
    sidebarContainer.classList.add(`pos-${position}`);
    if (isCollapsed) {
        sidebarContainer.classList.add('collapsed');
    }
    
    // Highlight position button
    ['left', 'right'].forEach(pos => {
        const btn = document.getElementById(`btn-pos-${pos}`);
        if (btn) {
            if (pos === position) {
                btn.className = 'btn btn-info';
            } else {
                btn.className = 'btn btn-outline-info';
            }
        }
    });
}

// Toggle flyout sub-panels
async function toggleFlyoutPanel(panelId, btnElement) {
    if (activePanel === panelId) {
        // Clicked the active one -> close it
        closeFlyoutPanel();
    } else {
        if (panelId === 'panel-logo') {
            await renderLogoMenu();
        }

        if (panelId === 'panel-search') {
            const btn = document.getElementById('btn-nav-search');
            if (btn) btn.classList.remove('ihale-match-glow');
        }
        
        // Open the target panel
        activePanel = panelId;
        
        // Deactivate all panels & buttons
        panelSections.forEach(sec => sec.classList.remove('active'));
        navButtons.forEach(btn => btn.classList.remove('active'));
        
        // Activate target panel
        const targetSec = document.getElementById(panelId);
        if (targetSec) targetSec.classList.add('active');
        if (btnElement) btnElement.classList.add('active');
        
        // Add flyout-open class
        sidebarContainer.classList.add('flyout-open');
        
        // Tam opak yap
        applyOpacity(true);
        
        // Tell main to expand window size to fit flyout
        ipcRenderer.send('set-sidebar-flyout', true);
    }
}

function closeFlyoutPanel() {
    activePanel = null;
    panelSections.forEach(sec => sec.classList.remove('active'));
    navButtons.forEach(btn => btn.classList.remove('active'));
    
    // Remove flyout-open class
    sidebarContainer.classList.remove('flyout-open');
    
    // Şeffaflığa geri dön
    applyOpacity(false);
    
    // Tell main to shrink window size back to slim bar
    ipcRenderer.send('set-sidebar-flyout', false);
}

// Collapse / Expand Entire Sidebar
function toggleCollapse() {
    isCollapsed = !isCollapsed;
    
    if (isCollapsed) {
        // Close flyout first if it was open
        closeFlyoutPanel();
        sidebarContainer.classList.add('collapsed');
    } else {
        sidebarContainer.classList.remove('collapsed');
    }
    
    ipcRenderer.send('set-sidebar-collapsed', isCollapsed);
}

// Change Position
function setSidebarPosition(position) {
    currentPosition = position;
    updatePositionClasses(position);
    ipcRenderer.send('set-sidebar-position', position);
}

// ──────────────────────────────────────────────────────────────────────────────────
// ── PDF Merging Logic ─────────────────────────────────────────────────────────────
// ──────────────────────────────────────────────────────────────────────────────────
function initPdfFeatures() {
    const dropzone = document.getElementById('sidebar-pdf-dropzone');
    const fileInput = document.getElementById('sidebar-pdf-file-input');
    const mergeBtn = document.getElementById('btn-sidebar-merge-pdf');

    if (!dropzone || !fileInput || !mergeBtn) return;

    // Trigger file dialog on click
    window.sidebarSelectFiles = function() {
        fileInput.click();
    };
    
    fileInput.addEventListener('change', (e) => {
        handlePdfFiles(Array.from(e.target.files));
        // Reset input so same file can be re-added
        e.target.value = '';
    });

    // Helper: Pano'dan veya IPC'den gelen ham dosya yollarını ekleme
    window.handlePdfPathsSidebar = function(paths) {
        if (!paths || paths.length === 0) return;
        const pathModule = require('path');
        const fsModule = require('fs');
        let addedCount = 0;

        paths.forEach(filePath => {
            if (!filePath.toLowerCase().endsWith('.pdf')) return;
            try {
                if (!fsModule.existsSync(filePath)) {
                    console.warn(`[PDF] File path does not exist on disk: ${filePath}`);
                    return;
                }
                const stat = fsModule.statSync(filePath);
                const isDuplicate = pdfFiles.some(f => f.path === filePath);
                if (!isDuplicate) {
                    pdfFiles.push({
                        name: pathModule.basename(filePath),
                        path: filePath,
                        size: stat.size,
                        removeFirstPage: false
                    });
                    addedCount++;
                }
            } catch (err) {
                console.error("handlePdfPathsSidebar error:", err);
            }
        });

        if (addedCount > 0) {
            renderPdfList();
        }
    };

    // Pano Yapıştırma Butonu fonksiyonu
    window.pasteSidebarClipboardPdfs = async function() {
        const btn = document.getElementById('sidebar-pdf-paste-btn');
        let origHTML = '';
        if (btn) {
            origHTML = btn.innerHTML;
            btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>...';
            btn.disabled = true;
        }

        try {
            const allPaths = await ipcRenderer.invoke('get-clipboard-files');
            const pdfPaths = (allPaths || []).filter(p => p.toLowerCase().endsWith('.pdf'));

            if (pdfPaths.length === 0) {
                if (btn) {
                    btn.innerHTML = '<i class="fa-solid fa-xmark"></i> Yok';
                    btn.classList.add('btn-danger');
                    btn.classList.remove('btn-outline-light');
                    setTimeout(() => {
                        btn.innerHTML = origHTML;
                        btn.classList.remove('btn-danger');
                        btn.classList.add('btn-outline-light');
                        btn.disabled = false;
                    }, 2000);
                }
                return;
            }
            window.handlePdfPathsSidebar(pdfPaths);
        } catch (e) {
            console.error('pasteSidebarClipboardPdfs error:', e);
        } finally {
            if (btn) {
                btn.innerHTML = origHTML;
                btn.disabled = false;
            }
        }
    };

    // Ctrl+V ile Pano'dan PDF Yapıştırma (Sidebar aktif panel iken)
    document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'v') {
            const pdfPanel = document.getElementById('panel-pdf');
            if (pdfPanel && pdfPanel.style.display !== 'none' && pdfPanel.classList.contains('active')) {
                e.preventDefault();
                window.pasteSidebarClipboardPdfs();
            }
        }
    });


    // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
    // SIDEBAR PDF DROP ZONE  !!! BU BLOĞU DEĞİŞTİRME !!!
    //
    // ÇALIŞAN YÖNTEM: CAPTURING PHASE (true) + stopImmediatePropagation
    //
    // Capturing phase: dropzone, child elementlerden ÖNCE event'i yakalar.
    // stopImmediatePropagation: event'in child'lara ve global handler'lara
    // ulaşmasını engeller. Global handler sadece dropzone DIŞI için çalışır.
    //
    // BU YÖNTEM KULLANICININ ONAYLADIĞI — ÇALIŞIYOR — DEĞİŞTİRME!
    // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
    dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        dropzone.classList.add('dragover');
        e.dataTransfer.dropEffect = 'copy';
    }, true);

    dropzone.addEventListener('dragenter', (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        dropzone.classList.add('dragover');
    }, true);

    dropzone.addEventListener('dragleave', (e) => {
        e.stopImmediatePropagation();
        if (!dropzone.contains(e.relatedTarget)) {
            dropzone.classList.remove('dragover');
        }
    }, true);

    dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        dropzone.classList.remove('dragover');

        const droppedFiles = e.dataTransfer ? e.dataTransfer.files : null;
        const droppedItems = e.dataTransfer ? e.dataTransfer.items : null;

        if (droppedFiles && droppedFiles.length > 0) {
            handlePdfFiles(Array.from(droppedFiles), droppedItems ? Array.from(droppedItems) : null);
        }
    }, true);

    // Global window handler — SADECE dropzone DIŞI alanlar için
    window.addEventListener('dragover', (e) => {
        if (!dropzone.contains(e.target)) { e.preventDefault(); }
    }, false);
    window.addEventListener('drop', (e) => {
        if (!dropzone.contains(e.target)) { e.preventDefault(); }
    }, false);

    mergeBtn.addEventListener('click', async () => {
        if (pdfFiles.length < 2) {
            alert('Lütfen birleştirmek için en az 2 PDF dosyası ekleyin.');
            return;
        }

        // Check if any file is missing a path
        const missingPath = pdfFiles.filter(f => !f.path);
        if (missingPath.length > 0) {
            alert(`Hata: ${missingPath.length} dosyanın yolu alınamadı. Lütfen dosyaları tekrar ekleyin.`);
            return;
        }

        const filesData = pdfFiles.map(f => ({
            path: f.path,
            removeFirstPage: !!f.removeFirstPage
        }));

        mergeBtn.disabled = true;
        const oldText = mergeBtn.innerHTML;
        mergeBtn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span> Birleştiriliyor...';

        try {
            const result = await ipcRenderer.invoke('merge-pdfs', filesData);
            if (result && result.success) {
                alert(`PDF'ler başarıyla birleştirildi!\nKaydedilen Konum: ${result.path}`);
                clearPdfFiles();
            } else if (result && result.error && result.error !== 'Kaydetme işlemi iptal edildi.') {
                alert(`Hata: ${result.error}`);
            }
        } catch (err) {
            alert(`Beklenmeyen Hata: ${err.message}`);
        } finally {
            mergeBtn.disabled = false;
            mergeBtn.innerHTML = oldText;
        }
    });
}

function handlePdfFiles(fileArray, itemsArray) {
    if (!fileArray || fileArray.length === 0) return;

    let addedCount = 0;

    for (let i = 0; i < fileArray.length; i++) {
        const file = fileArray[i];
        
        // Only process PDF files
        if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
            continue;
        }

        // Get absolute file path — try all methods
        // NOTE: DO NOT MODIFY THIS LOGIC. IT IS CRITICAL FOR SIDEBAR PDF DRAG-AND-DROP.
        let filePath = '';

        // 1st priority: Direct file.path (standard Electron behavior, most reliable)
        if (file.path) {
            filePath = file.path;
        }

        // 2nd priority: Electron webUtils.getPathForFile (Electron 28+)
        if (!filePath && typeof webUtils !== 'undefined' && webUtils && typeof webUtils.getPathForFile === 'function') {
            try {
                const p = webUtils.getPathForFile(file);
                if (p) filePath = p;
            } catch (e) {
                console.warn('[PDF] webUtils.getPathForFile error:', e.message);
            }
        }

        // 3rd priority: DataTransferItem.getAsEntry() fullPath (usually a relative path, not ideal)
        if (!filePath && itemsArray && itemsArray[i]) {
            try {
                const item = itemsArray[i];
                const entry = item.webkitGetAsEntry ? item.webkitGetAsEntry() : null;
                if (entry && entry.fullPath) filePath = entry.fullPath;
            } catch (_) {}
        }

        if (!filePath) {
            console.warn(`[PDF] Could not get path for file: ${file.name}`);
        }

        // Avoid duplicate paths (allow adding if path is empty — will show error at merge time)
        const isDuplicate = filePath && pdfFiles.some(f => f.path === filePath);
        if (!isDuplicate) {
            pdfFiles.push({
                name: file.name,
                path: filePath,
                size: file.size,
                removeFirstPage: false
            });
            addedCount++;
        }
    }

    if (addedCount > 0) {
        renderPdfList();
    }
}

function renderPdfList() {
    const list = document.getElementById('sidebar-pdf-list');
    const emptyText = document.getElementById('pdf-empty-text');
    list.innerHTML = '';
    
    if (pdfFiles.length === 0) {
        emptyText.style.display = 'block';
        return;
    }
    emptyText.style.display = 'none';

    pdfFiles.forEach((file, index) => {
        const li = document.createElement('li');
        li.className = 'd-flex flex-column align-items-stretch p-2 mb-2';
        li.style.background = 'rgba(255, 255, 255, 0.05)';
        li.style.borderRadius = '6px';
        
        // Truncate name for display
        const displayName = file.name.length > 22 ? file.name.substring(0, 19) + '...' : file.name;
        
        li.innerHTML = `
            <div class="d-flex justify-content-between align-items-center mb-1 w-100">
                <span title="${file.name} (${(file.size / 1024 / 1024).toFixed(2)} MB)" style="font-size: 0.75rem; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 180px;">${displayName}</span>
                <button class="remove-btn" onclick="removePdfFile(${index})" style="border: none; background: none; color: rgba(255, 255, 255, 0.5); cursor: pointer; padding: 0 4px;">&times;</button>
            </div>
            <div class="form-check form-switch mt-1">
                <input class="form-check-input" type="checkbox" id="pdf-skip-${index}" style="font-size: 0.7rem; cursor: pointer;" ${file.removeFirstPage ? 'checked' : ''} onchange="updatePdfSkipState(${index}, this.checked)">
                <label class="form-check-label text-white-50" for="pdf-skip-${index}" style="font-size: 0.7rem; cursor: pointer;">1. Sayfayı Çıkar</label>
            </div>
        `;
        list.appendChild(li);
    });
}

// Set global functions so inline handlers can see them
window.removePdfFile = function(index) {
    pdfFiles.splice(index, 1);
    renderPdfList();
};

window.updatePdfSkipState = function(index, checked) {
    if (pdfFiles[index]) {
        pdfFiles[index].removeFirstPage = checked;
    }
};

function clearPdfFiles() {
    pdfFiles = [];
    renderPdfList();
    const fileInput = document.getElementById('sidebar-pdf-file-input');
    if (fileInput) fileInput.value = '';
}

// ──────────────────────────────────────────────────────────────────────────────────
// ── Vehicle Query Logic ───────────────────────────────────────────────────────────
// ──────────────────────────────────────────────────────────────────────────────────
let lastQueryResultSasi = '';

function initSearchFeatures() {
    const runBtn = document.getElementById('btn-run-query');
    const input = document.getElementById('query-sasi-input');
    const showInMainBtn = document.getElementById('btn-show-in-main');
    
    runBtn.addEventListener('click', () => {
        runVehicleQuery(input.value.trim());
    });
    
    input.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            runVehicleQuery(input.value.trim());
        }
    });

    showInMainBtn.addEventListener('click', () => {
        if (lastQueryResultSasi) {
            ipcRenderer.send('show-vehicle-in-main', lastQueryResultSasi);
            if (!isCollapsed) {
                toggleCollapse();
            }
            const badge = document.getElementById('sidebar-car-badge');
            if (badge) badge.style.display = 'none';
        }
    });

    // Clipboard query button
    document.getElementById('btn-query-clipboard').addEventListener('click', () => {
        const clipText = clipboard.readText().trim();
        input.value = clipText;
        document.getElementById('clipboard-detect-card').style.display = 'none';
        runVehicleQuery(clipText);
    });
}

async function runVehicleQuery(sasiNo) {
    const loader = document.getElementById('sidebar-search-loading');
    const resultCard = document.getElementById('sidebar-search-result');
    const errAlert = document.getElementById('sidebar-search-error');
    
    if (!sasiNo) return;
    
    loader.style.display = 'block';
    resultCard.style.display = 'none';
    errAlert.style.display = 'none';
    
    try {
        const res = await ipcRenderer.invoke('query-ihale-arac', { sasiNo });
        loader.style.display = 'none';
        
        if (res && res.success) {
            const v = res.vehicle;
            lastQueryResultSasi = v.sasiNo;
            
            document.getElementById('res-title').textContent = v.markaModel || '';
            document.getElementById('res-plaka').textContent = v.plaka || '—';
            document.getElementById('res-yil').textContent = v.yil || '—';
            document.getElementById('res-sasi').textContent = v.sasiNo || '—';
            
            // Image source
            const imgEl = document.getElementById('res-img');
            imgEl.src = v.fotoYolu || 'assets/ihale-ornek/foto_1.webp';
            
            resultCard.style.display = 'block';
        } else {
            errAlert.textContent = res.error || 'Araç bulunamadı.';
            errAlert.style.display = 'block';
        }
    } catch (e) {
        loader.style.display = 'none';
        errAlert.textContent = 'Arama hatası: ' + e.message;
        errAlert.style.display = 'block';
    }
}

// ──────────────────────────────────────────────────────────────────────────────────
// ── Clipboard Monitor (Auto-detect 17-character chassis no) ──────────────────────
// ──────────────────────────────────────────────────────────────────────────────────
function startClipboardMonitoring() {
    if (clipboardTimer) clearInterval(clipboardTimer);
    
    let lastClip = '';
    
    clipboardTimer = setInterval(() => {
        try {
            const text = clipboard.readText().trim();
            if (text === lastClip) return;
            lastClip = text;
            
            // Chassis number regex (17 characters alphanumeric, ignoring I, O, Q standardly but let's be soft)
            const chassisRegex = /^[A-HJ-NPR-Z0-9]{17}$/i;
            const isChassis = chassisRegex.test(text);
            
            const clipCard = document.getElementById('clipboard-detect-card');
            if (clipCard) {
                if (isChassis) {
                    clipCard.style.display = 'block';
                    // Auto fade out after 8 seconds to prevent annoyance
                    clearTimeout(clipCard._fadeTimer);
                    clipCard._fadeTimer = setTimeout(() => {
                        clipCard.style.display = 'none';
                    }, 8000);
                } else {
                    clipCard.style.display = 'none';
                }
            }
        } catch (err) {
            console.error('Clipboard check error:', err);
        }
    }, 2000);
}

async function renderLogoMenu() {
    const container = document.getElementById('logo-menu-items');
    if (!container) return;

    let settings = {};
    try {
        settings = await ipcRenderer.invoke('get-user-settings') || {};
    } catch (e) {
        console.warn('get-user-settings error:', e);
    }

    const pkg = settings.packageType || 'Deneme Paketi';
    const agency = settings.mainAgency || '';

    // Normalise packageType
    let normPkg = pkg;
    if (normPkg === "basic") normPkg = "Standart Paket";
    if (normPkg === "pro") normPkg = "Pro Paket";
    if (normPkg === "premium") normPkg = "Super Admin";

    const isSuperAdmin = normPkg === "Super Admin";
    const isTimurlar = agency && agency.includes("Timurlar Sigorta");
    const isShop = agency && agency.includes("Sigorta Shop");

    let html = '';

    // 1. Tramer Kontrolcüsü (Always)
    html += `
        <button class="tramer-panel-btn tramer-panel-btn-primary" data-view="tramer">
            <i class="fa-solid fa-globe"></i>
            <span>Tramer Kontrolcüsü</span>
            <small>Tramer işlemlerini yönetin</small>
        </button>
    `;

    // 2. Belge Yakalama (Always)
    html += `
        <button class="tramer-panel-btn tramer-panel-btn-secondary" data-view="scanner">
            <i class="fa-solid fa-copy"></i>
            <span>Belge Yakalama</span>
            <small>Ruhsat tarama ve kaydetme</small>
        </button>
    `;

    // 3. PDF Birleştirme (Always)
    html += `
        <button class="tramer-panel-btn tramer-panel-btn-secondary" data-view="pdf-merge">
            <i class="fa-solid fa-file-pdf"></i>
            <span>PDF Birleştirme</span>
            <small>Pratik PDF birleştirici</small>
        </button>
    `;

    // 4. İhale Araçları (Always)
    html += `
        <button class="tramer-panel-btn tramer-panel-btn-secondary" data-view="ihale-araclar">
            <i class="fa-solid fa-car"></i>
            <span>İhale Araçları</span>
            <small>Hasar sorgulama ve detaylar</small>
        </button>
    `;

    // 5. ADA PBS Mütabakat (Timurlar only)
    if (isTimurlar) {
        html += `
            <button class="tramer-panel-btn tramer-panel-btn-navigate" data-view="ada-pbs">
                <i class="fa-solid fa-handshake"></i>
                <span>ADA PBS Mütabakat</span>
                <small>Komisyon mutabakatı yapın</small>
            </button>
            <button class="tramer-panel-btn tramer-panel-btn-navigate" data-view="win-group-request">
                <i class="fa-solid fa-headset"></i>
                <span>Win Group Talep Takip</span>
                <small>Talep durumlarını inceleyin</small>
            </button>
        `;
    } else if (isShop) {
        html += `
            <button class="tramer-panel-btn tramer-panel-btn-navigate" data-view="ank-group-request">
                <i class="fa-solid fa-headset"></i>
                <span>ANK Grup Talep Takip</span>
                <small>Talep durumlarını inceleyin</small>
            </button>
        `;
    }

    // 6. Excel Kontrol (Super Admin only)
    if (isSuperAdmin) {
        html += `
            <button class="tramer-panel-btn tramer-panel-btn-navigate" data-view="excel">
                <i class="fa-solid fa-file-excel"></i>
                <span>Excel Kontrol</span>
                <small>Excel verilerini karşılaştırın</small>
            </button>
            <button class="tramer-panel-btn tramer-panel-btn-navigate" data-view="user-management">
                <i class="fa-solid fa-users-gear"></i>
                <span>Kullanıcı Yönetimi</span>
                <small>Kullanıcı yetkilerini düzenleyin</small>
            </button>
            <button class="tramer-panel-btn tramer-panel-btn-navigate" data-view="gsheets-settings">
                <i class="fa-solid fa-file-csv"></i>
                <span>Sheets Ayarları</span>
                <small>Google Sheets entegrasyonu</small>
            </button>
        `;
    }

    container.innerHTML = html;

    // Add click listeners to navigate
    container.querySelectorAll('.tramer-panel-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const view = btn.dataset.view;
            closeFlyoutPanel();
            ipcRenderer.send('navigate-main-view', view);
        });
    });
}

function playBlinkSound() {
    try {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return;
        const ctx = new AudioContext();
        const now = ctx.currentTime;
        
        // Polite double chime beep
        const osc1 = ctx.createOscillator();
        const gain1 = ctx.createGain();
        osc1.type = 'sine';
        osc1.frequency.setValueAtTime(587.33, now); // D5
        gain1.gain.setValueAtTime(0, now);
        gain1.gain.linearRampToValueAtTime(0.12, now + 0.02);
        gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
        osc1.connect(gain1);
        gain1.connect(ctx.destination);
        osc1.start(now);
        osc1.stop(now + 0.16);
        
        const osc2 = ctx.createOscillator();
        const gain2 = ctx.createGain();
        osc2.type = 'sine';
        osc2.frequency.setValueAtTime(880, now + 0.08); // A5
        gain2.gain.setValueAtTime(0, now + 0.08);
        gain2.gain.linearRampToValueAtTime(0.12, now + 0.10);
        gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
        osc2.connect(gain2);
        gain2.connect(ctx.destination);
        osc2.start(now + 0.08);
        osc2.stop(now + 0.26);
    } catch (err) {
        console.error("Audio synthesis failed:", err);
    }
}

ipcRenderer.on('ihale-match-found', (event, { sasiNo, vehicle }) => {
    // 1. Show the green badge
    const badge = document.getElementById('sidebar-car-badge');
    if (badge) badge.style.display = 'block';

    // Ayrıca arama paneli aktif değilse arama butonuna yeşil parlama efekti ekle
    if (activePanel !== 'panel-search') {
        const searchBtn = document.getElementById('btn-nav-search');
        if (searchBtn) searchBtn.classList.add('ihale-match-glow');
    }
    
    // 2. Play the synthesized blink sound
    playBlinkSound();
    
    // 3. Preload the matched vehicle in the sidebar search input and result panel
    const input = document.getElementById('query-sasi-input');
    if (input) input.value = sasiNo;
    
    // Populate results panel
    lastQueryResultSasi = vehicle.sasiNo || sasiNo;
    const resTitle = document.getElementById('res-title');
    if (resTitle) resTitle.textContent = vehicle.markaModel || '';
    const resPlaka = document.getElementById('res-plaka');
    if (resPlaka) resPlaka.textContent = vehicle.plaka || '—';
    const resYil = document.getElementById('res-yil');
    if (resYil) resYil.textContent = vehicle.yil || '—';
    const resSasi = document.getElementById('res-sasi');
    if (resSasi) resSasi.textContent = vehicle.sasiNo || sasiNo;
    
    const imgEl = document.getElementById('res-img');
    if (imgEl) {
        imgEl.src = vehicle.fotoYolu || '';
    }
    
    const resultCard = document.getElementById('sidebar-search-result');
    if (resultCard) resultCard.style.display = 'block';
    
    const errAlert = document.getElementById('sidebar-search-error');
    if (errAlert) errAlert.style.display = 'none';
});

function applyThemeColor(settings) {
    const main = settings.accentColor || "#4f46e5";
    const hover = settings.accentColorHover || "#4338ca";
    document.documentElement.style.setProperty('--accent', main);
    document.documentElement.style.setProperty('--accent-hover', hover);
}

ipcRenderer.on('external-collapse', (event, collapsed) => {
    isCollapsed = collapsed;
    if (sidebarContainer) {
        if (isCollapsed) {
            closeFlyoutPanel();
            sidebarContainer.classList.add('collapsed');
        } else {
            sidebarContainer.classList.remove('collapsed');
        }
    }
});
