const net = require('net');
const { ipcRenderer } = require('electron');

// Common service ports mapping
const commonPorts = {
    21: "FTP", 22: "SSH", 23: "Telnet", 25: "SMTP", 53: "DNS",
    80: "HTTP", 110: "POP3", 143: "IMAP", 443: "HTTPS", 993: "IMAPS",
    995: "POP3S", 1080: "SOCKS", 1433: "SQL Server", 3128: "HTTP Proxy",
    3306: "MySQL", 5432: "PostgreSQL", 6379: "Redis", 8080: "HTTP Alt",
    8443: "HTTPS Alt", 9050: "Tor", 27017: "MongoDB"
};

function getServiceName(port) {
    return commonPorts[port] || "Bilinmiyor";
}

// State variables
let isScanning = false;
let isCancelled = false;
let scannedPorts = 0;
let totalPorts = 0;
let openPortsCount = 0;
let closedPortsCount = 0;
let startTime = null;
let uiTimer = null;

// Open/Closed ports datasets for exporting
let openPortsData = [];
let closedPortsData = [];

// DOM Elements
const txtIPAddress = document.getElementById('txtIPAddress');
const txtStartPort = document.getElementById('txtStartPort');
const txtEndPort = document.getElementById('txtEndPort');
const numThreads = document.getElementById('numThreads');
const numTimeout = document.getElementById('numTimeout');
const btnStartScan = document.getElementById('btnStartScan');
const btnClearResults = document.getElementById('btnClearResults');
const btnExportResults = document.getElementById('btnExportResults');
const lblStatus = document.getElementById('lblStatus');
const progressBar = document.getElementById('progressBar');
const lblOpenPorts = document.getElementById('lblOpenPorts');
const lblClosedPorts = document.getElementById('lblClosedPorts');
const tbodyOpen = document.getElementById('tbodyOpen');
const tbodyClosed = document.getElementById('tbodyClosed');
const searchOpen = document.getElementById('searchOpen');

// Toast Elements
const toastEl = document.getElementById('notification-toast');
const toastContent = document.getElementById('notification-content');
const toastIcon = document.getElementById('notification-icon');
const toastMsg = document.getElementById('notification-message');
let toastTimeout = null;

// Custom showNotification function conforming to project rules
function showNotification(message, type = 'info') {
    if (toastTimeout) {
        clearTimeout(toastTimeout);
    }
    
    // Reset classes
    toastContent.className = 'toast-content';
    toastIcon.className = 'fas me-3 fs-5';
    
    // Set type styling and icon
    if (type === 'success') {
        toastContent.classList.add('toast-success');
        toastIcon.classList.add('fa-check-circle');
    } else if (type === 'error' || type === 'danger') {
        toastContent.classList.add('toast-error');
        toastIcon.classList.add('fa-times-circle');
    } else if (type === 'warning') {
        toastContent.classList.add('toast-warning');
        toastIcon.classList.add('fa-exclamation-triangle');
    } else {
        toastContent.classList.add('toast-info');
        toastIcon.classList.add('fa-info-circle');
    }
    
    toastMsg.textContent = message;
    toastEl.classList.add('show');
    
    toastTimeout = setTimeout(() => {
        toastEl.classList.remove('show');
    }, 3500);
}

// Prefill data from URL params
function initPrefilledData() {
    const urlParams = new URLSearchParams(window.location.search);
    const ip = urlParams.get('ip');
    const port = urlParams.get('port');
    
    if (ip) {
        txtIPAddress.value = ip;
    } else {
        txtIPAddress.value = '127.0.0.1';
    }
    
    if (port) {
        txtStartPort.value = port;
        txtEndPort.value = port;
    }
}

// IPC Listener for dynamic updates while window is open
ipcRenderer.on('set-prefilled-scanner-data', (event, data) => {
    if (data.ip) txtIPAddress.value = data.ip;
    if (data.port) {
        txtStartPort.value = data.port;
        txtEndPort.value = data.port;
    }
    showNotification('Arayüzdeki proxy bilgileri aktarıldı.', 'info');
});

// Single port scan Promise
function scanPort(ipAddress, port, timeout) {
    return new Promise((resolve) => {
        const start = Date.now();
        const socket = new net.Socket();
        let isResolved = false;

        const done = (result) => {
            if (isResolved) return;
            isResolved = true;
            socket.destroy();
            resolve({
                port,
                responseTime: Date.now() - start,
                ...result
            });
        };

        socket.connect(port, ipAddress, () => {
            done({
                isOpen: true,
                status: 'Açık',
                connectionType: 'Authorized',
                service: getServiceName(port)
            });
        });

        socket.on('error', (err) => {
            const delay = Date.now() - start;
            if (err.code === 'ECONNREFUSED') {
                done({
                    isOpen: false,
                    status: 'Kapalı',
                    reason: delay < 50 ? 'Refused (Hızlı)' : 'Refused (Yavaş)',
                    connectionType: 'Closed'
                });
            } else {
                done({
                    isOpen: false,
                    status: 'Hata',
                    reason: err.code || 'Hata',
                    connectionType: 'Error'
                });
            }
        });

        socket.setTimeout(timeout);
        socket.on('timeout', () => {
            done({
                isOpen: false,
                status: 'Kapalı',
                reason: 'Timeout',
                connectionType: 'Closed'
            });
        });
    });
}

// Start scanning routine
async function startScan() {
    const ip = txtIPAddress.value.trim();
    const startPort = parseInt(txtStartPort.value);
    const endPort = parseInt(txtEndPort.value);
    const concurrency = parseInt(numThreads.value);
    const timeout = parseInt(numTimeout.value);

    // Validations
    if (!ip) {
        showNotification('Lütfen geçerli bir IP adresi girin.', 'warning');
        return;
    }
    if (isNaN(startPort) || startPort < 1 || startPort > 65535) {
        showNotification('Başlangıç portu 1-65535 arasında olmalıdır.', 'warning');
        return;
    }
    if (isNaN(endPort) || endPort < 1 || endPort > 65535) {
        showNotification('Bitiş portu 1-65535 arasında olmalıdır.', 'warning');
        return;
    }
    if (startPort > endPort) {
        showNotification('Başlangıç portu bitiş portundan büyük olamaz.', 'warning');
        return;
    }

    // Set UI State
    isScanning = true;
    isCancelled = false;
    scannedPorts = 0;
    openPortsCount = 0;
    closedPortsCount = 0;
    openPortsData = [];
    closedPortsData = [];
    totalPorts = endPort - startPort + 1;
    startTime = Date.now();

    tbodyOpen.innerHTML = '';
    tbodyClosed.innerHTML = '';
    lblOpenPorts.textContent = 'Açık Portlar (0)';
    lblClosedPorts.textContent = 'Kapalı/Hata Portlar (0)';
    progressBar.style.width = '0%';
    
    btnStartScan.className = 'btn btn-danger w-100 fw-bold';
    btnStartScan.innerHTML = '<i class="fas fa-stop me-2"></i>Taramayı Durdur';

    // Start UI interval
    uiTimer = setInterval(updateUI, 100);

    // Prepare port list
    const portsToScan = [];
    for (let p = startPort; p <= endPort; p++) {
        portsToScan.push(p);
    }

    // Concurrency pool worker logic
    const workers = [];
    const runWorker = async () => {
        while (portsToScan.length > 0 && !isCancelled) {
            const port = portsToScan.shift();
            if (port === undefined) break;

            const res = await scanPort(ip, port, timeout);
            scannedPorts++;

            if (res.isOpen) {
                openPortsCount++;
                openPortsData.push(res);
                addOpenPortToUI(res);
            } else {
                closedPortsCount++;
                // Save closed ports but only add first 200 to DOM to avoid browser lag
                closedPortsData.push(res);
                if (closedPortsCount <= 200) {
                    addClosedPortToUI(res);
                } else if (closedPortsCount === 201) {
                    addLimitRowToClosedUI();
                }
            }
        }
    };

    // Spawn concurrent workers
    for (let i = 0; i < Math.min(concurrency, portsToScan.length); i++) {
        workers.push(runWorker());
    }

    // Wait for all workers to finish
    await Promise.all(workers);

    // Scan complete or cancelled
    stopScan();
}

function stopScan() {
    if (!isScanning) return;
    
    isScanning = false;
    clearInterval(uiTimer);
    
    btnStartScan.className = 'btn btn-success w-100 fw-bold';
    btnStartScan.innerHTML = '<i class="fas fa-play me-2"></i>Taramayı Başlat';
    
    progressBar.style.width = '100%';
    
    if (isCancelled) {
        lblStatus.innerHTML = '<i class="fas fa-exclamation-circle text-warning me-1"></i>Tarama durduruldu.';
        showNotification('Tarama kullanıcı tarafından durduruldu.', 'warning');
    } else {
        const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
        lblStatus.innerHTML = `<i class="fas fa-check-circle text-success me-1"></i>Tarama tamamlandı! Süre: ${elapsed} sn`;
        showNotification(`Tarama tamamlandı! Açık: ${openPortsCount}, Kapalı/Hata: ${closedPortsCount}`, 'success');
    }
}

function updateUI() {
    const elapsed = (Date.now() - startTime) / 1000; // in seconds
    const percent = Math.floor((scannedPorts / totalPorts) * 100);
    progressBar.style.width = `${percent}%`;

    lblOpenPorts.textContent = `Açık Portlar (${openPortsCount})`;
    lblClosedPorts.textContent = `Kapalı/Hata Portlar (${closedPortsCount})`;

    if (elapsed > 0 && scannedPorts > 0) {
        const rate = (scannedPorts / elapsed).toFixed(0);
        const remaining = totalPorts - scannedPorts;
        const eta = Math.ceil(remaining / (scannedPorts / elapsed));
        
        let etaStr = "Hesaplanıyor...";
        if (isFinite(eta)) {
            const m = Math.floor(eta / 60);
            const s = eta % 60;
            etaStr = `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
        }
        
        lblStatus.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> Taranıyor... ${scannedPorts}/${totalPorts} (${percent}%) - Hız: ${rate}/sn - ETA: ${etaStr}`;
    }
}

function addOpenPortToUI(res) {
    const tr = document.createElement('tr');
    tr.dataset.port = res.port;
    tr.dataset.service = res.service.toLowerCase();
    
    let badgeClass = 'badge-open';
    if (res.connectionType === 'Filtered') {
        badgeClass = 'badge-filtered';
    }
    
    tr.innerHTML = `
        <td class="fw-bold text-white">${res.port}</td>
        <td><span class="badge ${badgeClass}">${res.status}</span></td>
        <td>${res.responseTime} ms</td>
        <td class="text-info">${res.service}</td>
    `;
    tbodyOpen.appendChild(tr);
}

function addClosedPortToUI(res) {
    const tr = document.createElement('tr');
    tr.innerHTML = `
        <td class="text-muted">${res.port}</td>
        <td><span class="badge badge-closed">${res.status}</span></td>
        <td>${res.responseTime} ms</td>
        <td class="text-danger small">${res.reason}</td>
    `;
    tbodyClosed.appendChild(tr);
}

function addLimitRowToClosedUI() {
    const tr = document.createElement('tr');
    tr.innerHTML = `
        <td colspan="4" class="text-center text-muted py-2 italic small">
            <i class="fas fa-info-circle me-1"></i> Arayüz performansı için sonraki kapalı portlar listede gösterilmeyecektir (Dışa aktarıma dahil edilir).
        </td>
    `;
    tbodyClosed.appendChild(tr);
}

// Search filter for open ports
searchOpen.addEventListener('input', (e) => {
    const query = e.target.value.toLowerCase().trim();
    const rows = tbodyOpen.querySelectorAll('tr');
    
    rows.forEach(row => {
        if (!row.dataset.port) return; // Skip info or empty rows
        
        const portMatch = row.dataset.port.includes(query);
        const serviceMatch = row.dataset.service.includes(query);
        
        if (query === '' || portMatch || serviceMatch) {
            row.classList.remove('d-none');
        } else {
            row.classList.add('d-none');
        }
    });
});

// Clear results
btnClearResults.addEventListener('click', () => {
    if (isScanning) {
        showNotification('Tarama devam ederken sonuçlar temizlenemez.', 'warning');
        return;
    }
    tbodyOpen.innerHTML = '';
    tbodyClosed.innerHTML = '';
    openPortsData = [];
    closedPortsData = [];
    openPortsCount = 0;
    closedPortsCount = 0;
    lblOpenPorts.textContent = 'Açık Portlar (0)';
    lblClosedPorts.textContent = 'Kapalı/Hata Portlar (0)';
    progressBar.style.width = '0%';
    lblStatus.innerHTML = '<i class="fas fa-info-circle me-1"></i>Hazır.';
    showNotification('Arayüz temizlendi.', 'success');
});

// Trigger Start/Stop
btnStartScan.addEventListener('click', () => {
    if (isScanning) {
        isCancelled = true;
        btnStartScan.disabled = true; // Temporary disable while cancellation takes effect
        setTimeout(() => { btnStartScan.disabled = false; }, 500);
    } else {
        startScan();
    }
});

// Export Results logic
function performExport(format) {
    if (openPortsData.length === 0 && closedPortsData.length === 0) {
        showNotification('Dışa aktarılacak sonuç bulunmuyor.', 'warning');
        return;
    }

    const ip = txtIPAddress.value.trim();
    const dateStr = new Date().toISOString().slice(0, 19).replace(/T|:/g, "_");
    const filename = `PortTarama_${ip}_${dateStr}.${format}`;
    
    let content = "";
    const separator = format === 'csv' ? ',' : '\t';
    
    content += `IP Adresi: ${ip}\n`;
    content += `Tarama Tarihi: ${new Date().toLocaleString()}\n`;
    content += `Toplam Açık Port: ${openPortsData.length}\n`;
    content += `Toplam Kapalı/Hata Port: ${closedPortsData.length}\n\n`;
    
    // Open Ports section
    content += "ACIK PORTLAR:\n";
    content += `Port${separator}Durum${separator}Sure (ms)${separator}Servis\n`;
    openPortsData.forEach(p => {
        content += `${p.port}${separator}${p.status}${separator}${p.responseTime}${separator}${p.service}\n`;
    });
    
    content += "\nKAPALI PORTLAR:\n";
    content += `Port${separator}Durum${separator}Sure (ms)${separator}Neden\n`;
    closedPortsData.forEach(p => {
        content += `${p.port}${separator}${p.status}${separator}${p.responseTime}${separator}${p.reason}\n`;
    });

    try {
        const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        
        showNotification('Sonuçlar başarıyla dışa aktarıldı!', 'success');
    } catch (err) {
        showNotification(`Dışa aktarma hatası: ${err.message}`, 'error');
    }
}

document.getElementById('exportTxt').addEventListener('click', (e) => {
    e.preventDefault();
    performExport('txt');
});

document.getElementById('exportCsv').addEventListener('click', (e) => {
    e.preventDefault();
    performExport('csv');
});

// Start initialization
window.addEventListener('DOMContentLoaded', () => {
    initPrefilledData();
});
