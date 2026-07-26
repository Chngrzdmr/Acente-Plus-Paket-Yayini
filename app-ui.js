const { ipcRenderer, webUtils } = require("electron");

// Expose appAPI to window for backward compatibility (e.g. index.html calls window.appAPI.send)
window.appAPI = {
  send: (channel, data) => ipcRenderer.send(channel, data),
  on: (channel, func) => ipcRenderer.on(channel, (event, ...args) => func(...args)),
  invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args)
};
const jsQR = require("jsqr");

window.toggleSidebar = function () {
  ipcRenderer.send("toggle-sidebar");
};

// Sidebar event listeners

ipcRenderer.on("sidebar-navigate-view", (event, viewName) => {
  switchView(viewName);
});

// Generate custom QR tray icon on load if it doesn't exist
(function () {
  try {
    const fs = require("fs");
    const path = require("path");
    const qrIconPath = path.join(__dirname, "assets", "qr_icon.png");
    if (!fs.existsSync(qrIconPath)) {
      const canvas = document.createElement("canvas");
      canvas.width = 32;
      canvas.height = 32;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, 32, 32);
      ctx.fillStyle = "#000000";
      // TL
      ctx.fillRect(2, 2, 8, 8);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(4, 4, 4, 4);
      ctx.fillStyle = "#000000";
      ctx.fillRect(5, 5, 2, 2);
      // TR
      ctx.fillRect(22, 2, 8, 8);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(24, 4, 4, 4);
      ctx.fillStyle = "#000000";
      ctx.fillRect(25, 5, 2, 2);
      // BL
      ctx.fillRect(2, 22, 8, 8);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(4, 24, 4, 4);
      ctx.fillStyle = "#000000";
      ctx.fillRect(5, 25, 2, 2);
      // Noise
      ctx.fillRect(14, 6, 2, 2);
      ctx.fillRect(16, 10, 2, 2);
      ctx.fillRect(10, 14, 2, 2);
      ctx.fillRect(22, 14, 2, 2);
      ctx.fillRect(14, 18, 2, 2);
      ctx.fillRect(18, 22, 2, 2);
      ctx.fillRect(26, 26, 2, 2);

      const base64Data = canvas
        .toDataURL("image/png")
        .replace(/^data:image\/png;base64,/, "");
      fs.writeFileSync(qrIconPath, base64Data, "base64");
    }
  } catch (e) {
    console.error("Failed to generate qr_icon:", e);
  }
})();

let selectedExcelPath = "";
let appState = {
  corrections: [],
  nextRow: 1,
};
let pendingSonrakiAraciQueryData = null;

// ---- DEBUG AYARI ----
// Hata ayıklamak için true yapın. İşlemleri adım adım onaylayarak görmenizi sağlar.
// Sorun çözüldükten sonra false yapabilirsiniz.
const DEBUG_MODE = false;

// ---- TRAMER STATE ----
let tramerTabs = [];
let tramerTabCounter = 0;
let activeTramerTabId = null;
let tramerLoginInProgress = false;
let tramerLoginRetryTimer = null;

// ---- TRAMER KEEPALIVE STATE & LOGIC ----
let lastTramerInteractionTime = Date.now();
let isTramerRefreshingSession = false;

function updateTramerInteraction() {
  if (isTramerRefreshingSession) return;
  lastTramerInteractionTime = Date.now();
}

// ---- POTUS KEEPALIVE STATE & LOGIC ----
let lastPotusInteractionTime = Date.now();
function updatePotusInteraction() {
  lastPotusInteractionTime = Date.now();
}

window.refreshTramerSessionInBackground = function () {
  if (isTramerRefreshingSession) return;
  isTramerRefreshingSession = true;
  console.log("refreshTramerSessionInBackground: Refreshing Tramer session in background...");

  // Update UI indicator to refreshing state
  const indicator = document.getElementById("tramer-keepalive-indicator");
  const timerText = document.getElementById("session-keepalive-timer");
  if (indicator) {
    indicator.className = "session-keepalive-indicator refreshing-state ms-1";
  }
  if (timerText) {
    timerText.textContent = "Yenileniyor...";
  }

  // Create temporary hidden webview with same session/partition
  const hiddenWv = document.createElement("webview");
  hiddenWv.style.display = "none";
  hiddenWv.style.width = "0";
  hiddenWv.style.height = "0";
  hiddenWv.style.position = "absolute";
  hiddenWv.style.visibility = "hidden";
  hiddenWv.setAttribute("src", "https://online.sbm.org.tr");
  hiddenWv.setAttribute("partition", "persist:tramer");

  document.body.appendChild(hiddenWv);

  // We wait 12 seconds to ensure the request is completed, then clean up
  setTimeout(() => {
    try {
      if (hiddenWv && typeof hiddenWv.remove === "function") {
        hiddenWv.remove();
        console.log("refreshTramerSessionInBackground: Background Tramer refresh webview removed.");
      }
    } catch (e) {
      console.error("refreshTramerSessionInBackground: Error removing background webview:", e);
    }

    // Reset state
    isTramerRefreshingSession = false;
    lastTramerInteractionTime = Date.now();

    if (indicator) {
      indicator.className = "session-keepalive-indicator active-state ms-1";
    }
  }, 12000);
};

// Setup 1-second keep-alive loop
setInterval(() => {
  try {
    if (isTramerRefreshingSession) return;

    const elapsed = Date.now() - lastTramerInteractionTime;
    const totalDuration = 5 * 60 * 1000; // 5 minutes
    const remaining = Math.max(0, totalDuration - elapsed);

    const minutes = Math.floor(remaining / 60000);
    const seconds = Math.floor((remaining % 60000) / 1000);

    const formattedTime = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

    const timerText = document.getElementById("session-keepalive-timer");
    if (timerText) {
      timerText.textContent = formattedTime;
    }

    const indicator = document.getElementById("tramer-keepalive-indicator");
    if (indicator) {
      // If less than 1 minute remains, show warning (orange)
      if (remaining <= 60000) {
        indicator.className = "session-keepalive-indicator warning-state ms-1";
      } else {
        indicator.className = "session-keepalive-indicator active-state ms-1";
      }
    }

    if (remaining <= 0) {
      refreshTramerSessionInBackground();
    }
  } catch (err) {
    console.error("Keep-alive timer error:", err);
  }
}, 1000);

// Setup 10-second Potus keep-alive inactivity loop
setInterval(() => {
  try {
    const potusPage = document.getElementById("ank-group-potus-page");
    // Only verify inactivity if Potus view is currently visible
    if (potusPage && potusPage.style.display !== "none") {
      const elapsed = Date.now() - lastPotusInteractionTime;
      const timeoutLimit = 5 * 60 * 1000; // 5 minutes
      if (elapsed >= timeoutLimit) {
        console.log("Potus: 5 minutes of inactivity detected. Refreshing page to prevent session drop...");
        const wv = document.getElementById("ank-group-potus-webview");
        if (wv) {
          updatePotusInteraction(); // Reset interaction time
          wv.loadURL("https://potus.sigortashop.com/mutabakat").then(() => {
            setTimeout(() => {
              runAnkGroupPotusLogin();
            }, 3000);
          }).catch(err => {
            console.error("Potus keep-alive reload error:", err);
          });
        }
      }
    }
  } catch (err) {
    console.error("Potus Keep-alive timer error:", err);
  }
}, 10000);

// UI Helpers
function showLoading(text) {
  document.getElementById("loading-text").innerText = text;
  document.getElementById("loading-overlay").style.display = "flex";
}
function hideLoading() {
  document.getElementById("loading-overlay").style.display = "none";
}

function showNotification(message, type = 'success') {
  if (typeof showScannerNotification === 'function') {
    showScannerNotification(message, type);
  } else {
    const el = document.getElementById('sidebar-alert');
    if (el) {
      // Determine icon based on alert type
      let icon = 'check-circle';
      if (type === 'warning') icon = 'triangle-exclamation';
      else if (type === 'info') icon = 'circle-info';
      else if (type === 'error' || type === 'danger') icon = 'circle-exclamation';

      el.innerHTML = `<i class="fa-solid fa-${icon} me-1"></i>${message}`;
      
      if (type === 'success') {
        el.className = 'p-2 mt-auto alert-success-custom';
      } else if (type === 'warning') {
        el.className = 'p-2 mt-auto alert-warning-custom';
      } else if (type === 'info') {
        el.className = 'p-2 mt-auto alert-info-custom';
      } else {
        el.className = 'p-2 mt-auto alert-error-custom';
      }
      
      clearTimeout(el._hideTimer);
      el._hideTimer = setTimeout(() => {
        el.innerHTML = '';
        el.className = 'p-2 mt-auto';
      }, 7000); // 7 seconds visibility
    }
  }
}

// Override global window.alert to forward to our custom notification area
window.alert = function (message) {
  const msg = String(message).toLowerCase();
  
  // Smart categorizer
  let type = 'info';
  if (
    msg.includes('başarılı') || 
    msg.includes('harika') || 
    msg.includes('kopyalandı') || 
    msg.includes('kaydedildi') || 
    msg.includes('tamamlandı') || 
    msg.includes('oturum açıldı') || 
    msg.includes('✓') || 
    msg.includes('başarıyla')
  ) {
    type = 'success';
  } else if (
    msg.includes('hata') || 
    msg.includes('başarısız') || 
    msg.includes('failed') || 
    msg.includes('error') || 
    msg.includes('bulunamadı') || 
    msg.includes('yüklenemedi') || 
    msg.includes('şifre yanlış') || 
    msg.includes('✗') || 
    msg.includes('geersiz') || 
    msg.includes('geçersiz')
  ) {
    type = 'error';
  } else if (
    msg.includes('lütfen') || 
    msg.includes('bekleyin') || 
    msg.includes('uyarı') || 
    msg.includes('seçiniz') || 
    msg.includes('dikkat') || 
    msg.includes('tavsiye') ||
    msg.includes('istiyor')
  ) {
    type = 'warning';
  }
  
  showNotification(message, type);
};

// Gama Kontrol Modal Fonksiyonları
window.showGammaModal = function() {
  const modal = document.getElementById("gamma-control-modal");
  if (modal) modal.classList.add("show");
};

window.closeGammaModal = function() {
  const modal = document.getElementById("gamma-control-modal");
  if (modal) modal.classList.remove("show");
};

window.setGammaLevel = function(level) {
  ipcRenderer.send("set-gamma", level);
  
  let label = "Normal Seviye";
  if (level === "day") label = "Gündüz Modu (Yüksek Gama)";
  else if (level === "night") label = "Gece Modu (Düşük Gama)";

  showNotification(`Ekran gaması ${label} olarak ayarlandı.`, "success");
  closeGammaModal();
};

// Settings
async function loadSettings() {
  const settings = await ipcRenderer.invoke("get-gsheets-settings");
  document.getElementById("gs-json-path").value = settings.jsonPath || "";
  document.getElementById("gs-spreadsheet-id").value =
    settings.spreadsheetId || "";
  document.getElementById("gs-sheet-name").value =
    settings.sheetName || "Sayfa1";
}

async function selectJsonFile() {
  const path = await ipcRenderer.invoke("select-gsheets-json");
  if (path) document.getElementById("gs-json-path").value = path;
}

async function saveSettings() {
  const settings = {
    jsonPath: document.getElementById("gs-json-path").value,
    spreadsheetId: document.getElementById("gs-spreadsheet-id").value,
    sheetName: document.getElementById("gs-sheet-name").value,
  };
  await ipcRenderer.invoke("save-gsheets-settings", settings);
  alert("Ayarlar kaydedildi!");
}

function getTramerOtpSettings() {
  return {
    useEmulator: document.getElementById("tramer-use-emulator").checked,
    otpWindowTitle: document
      .getElementById("tramer-otp-window-title")
      .value.trim(),
    otpCropX: Number(document.getElementById("tramer-otp-crop-x").value) || 0,
    otpCropY: Number(document.getElementById("tramer-otp-crop-y").value) || 0,
    otpCropWidth:
      Number(document.getElementById("tramer-otp-crop-width").value) || 0,
    otpCropHeight:
      Number(document.getElementById("tramer-otp-crop-height").value) || 0,
  };
}

function toggleTramerOtpSettings() {
  const useEmulator = document.getElementById("tramer-use-emulator").checked;
  const otpGroup = document.getElementById("tramer-otp-settings-group");
  const previewButton = document.getElementById("tramer-otp-preview-btn");
  const previewImage = document.getElementById("tramer-otp-preview");
  const previewText = document.getElementById("tramer-otp-preview-text");

  otpGroup.style.display = useEmulator ? "flex" : "none";
  previewButton.disabled = !useEmulator;
  previewImage.style.display = "none";
  previewImage.removeAttribute("src");

  if (!useEmulator) {
    previewText.textContent = "Emülatör kullanımı kapalı. Ayarları açın.";
  } else {
    previewText.textContent = "Önizleme için “Önizle”ye basın.";
  }
}

function applyProxyVisibilityControls(packageType) {
  const isSuperAdmin = packageType === "Super Admin";

  const ipContainer = document.getElementById("tramer-proxy-ip-container");
  const portContainer = document.getElementById("tramer-proxy-port-container");
  const passContainer = document.getElementById("tramer-proxy-password-container");
  const restrictedAlert = document.getElementById("tramer-proxy-restricted-alert");

  if (ipContainer) ipContainer.style.display = isSuperAdmin ? "block" : "none";
  if (portContainer) portContainer.style.display = isSuperAdmin ? "block" : "none";
  if (passContainer) passContainer.style.display = isSuperAdmin ? "block" : "none";
  if (restrictedAlert) restrictedAlert.style.display = isSuperAdmin ? "none" : "block";

  const wizIpContainer = document.getElementById("wiz-tramer-proxy-ip-container");
  const wizPortContainer = document.getElementById("wiz-tramer-proxy-port-container");
  const wizBtnContainer = document.getElementById("wiz-btn-get-proxy-container");
  const wizRestrictedAlert = document.getElementById("wiz-tramer-proxy-restricted-alert");

  if (wizIpContainer) wizIpContainer.style.display = isSuperAdmin ? "block" : "none";
  if (wizPortContainer) wizPortContainer.style.display = isSuperAdmin ? "block" : "none";
  if (wizBtnContainer) wizBtnContainer.style.display = isSuperAdmin ? "block" : "none";
  if (wizRestrictedAlert) wizRestrictedAlert.style.display = isSuperAdmin ? "none" : "block";
}

// ---- TRAMER AYARLARI ----
async function loadTramerSettings() {
  const settings = await ipcRenderer.invoke("get-tramer-settings");
  document.getElementById("tramer-proxy-ip").value = settings.proxyIp || "";
  document.getElementById("tramer-proxy-port").value = settings.proxyPort || "";
  const proxyPassEl = document.getElementById("tramer-proxy-password");
  if (proxyPassEl) proxyPassEl.value = settings.proxyPassword || "";
  document.getElementById("tramer-username").value = settings.username || "";
  document.getElementById("tramer-password").value = settings.password || "";
  document.getElementById("tramer-use-emulator").checked = Boolean(
    settings.useEmulator,
  );
  const autoOpenEl = document.getElementById("tramer-auto-open");
  if (autoOpenEl) {
    autoOpenEl.checked = Boolean(settings.autoOpenTramerOnStartup);
  }
  document.getElementById("tramer-otp-window-title").value =
    settings.otpWindowTitle || "";
  document.getElementById("tramer-otp-crop-x").value = settings.otpCropX ?? 0;
  document.getElementById("tramer-otp-crop-y").value = settings.otpCropY ?? 0;
  document.getElementById("tramer-otp-crop-width").value =
    settings.otpCropWidth ?? 0;
  document.getElementById("tramer-otp-crop-height").value =
    settings.otpCropHeight ?? 0;
  // Varsayılan Sorgulama Yöntemi
  const defMethodEl = document.getElementById("tramer-default-query-method");
  if (defMethodEl) defMethodEl.value = settings.defaultQueryMethod || "";
  toggleTramerOtpSettings();
  // Apply saved dark mode preference
  try {
    const dark = Boolean(settings.darkMode);
    document.documentElement.setAttribute(
      "data-bs-theme",
      dark ? "dark" : "light",
    );
    // Apply to currently open webviews (Tramer sekmeleri)
    tramerTabs.forEach((t) => {
      const wv = document.getElementById(t.webviewId);
      if (!wv) return;
      if (dark) applyDarkToWebview(wv);
      else removeDarkFromWebview(wv);
    });
    // ADA PBS webview
    const adaPbsWv = document.getElementById("ada-pbs-webview");
    if (adaPbsWv) {
      if (dark) applyDarkToWebview(adaPbsWv);
      else removeDarkFromWebview(adaPbsWv);
    }
    // ANK GROUP Potus webview — NOT using dark reader (site has its own dark mode)
    // Sync via site's own #switchDark toggle instead
    setTimeout(() => {
      if (typeof window.__syncPotusDarkMode === "function") {
        window.__syncPotusDarkMode();
      }
    }, 500);
  } catch (e) {
    console.error("apply saved dark mode error:", e);
  }
}

async function previewTramerOtpCapture(isInteractive = false) {

  const settings = getTramerOtpSettings();
  if (!settings.useEmulator) {
    document.getElementById("tramer-otp-preview-text").textContent =
      "Emülatör kullanımı kapalı. Ayarları açın.";
    return;
  }

  if (!isInteractive) {
    showLoading("Ekran yakalanıyor...");
  }

  try {
    const preview = await ipcRenderer.invoke(
      "preview-tramer-otp-capture",
      getTramerOtpSettings(),
    );
    const previewImage = document.getElementById("tramer-otp-preview");
    const previewText = document.getElementById("tramer-otp-preview-text");

    if (preview.error) {
      previewImage.style.display = "none";
      previewText.textContent = "Hata: " + preview.error;
      if (!isInteractive) hideLoading();
      return;
    }

    if (preview.dataUrl) {
      previewImage.src = preview.dataUrl;
      previewImage.style.display = "block";
    } else {
      previewImage.style.display = "none";
    }

    const recognized = (preview.ocrText || "").trim();
    const rawText = (preview.rawText || "").trim();
    if (recognized) {
      previewText.textContent = `Yakalama başarılı. OCR sonucu: ${recognized}`;
    } else if (rawText) {
      previewText.textContent = `Yakalama başarılı. Ham OCR: ${rawText}`;
    } else {
      previewText.textContent =
        "Yakalama başarılı, ancak OCR sonucu okunamadı. Kırpma alanını büyütün veya daha geniş bir bölge seçin.";
    }

    if (!isInteractive) hideLoading();
  } catch (err) {
    if (!isInteractive) hideLoading();
    const previewImage = document.getElementById("tramer-otp-preview");
    const previewText = document.getElementById("tramer-otp-preview-text");
    previewImage.style.display = "none";
    previewText.textContent = "Hata: " + err.message;
  }
}

async function saveTramerSettings() {
  const defMethodEl = document.getElementById("tramer-default-query-method");
  const autoOpenEl = document.getElementById("tramer-auto-open");
  const settings = {
    proxyIp: document.getElementById("tramer-proxy-ip").value.trim(),
    proxyPort: document.getElementById("tramer-proxy-port").value.trim(),
    proxyPassword: (document.getElementById("tramer-proxy-password")?.value || "").trim(),
    username: document.getElementById("tramer-username").value.trim(),
    password: document.getElementById("tramer-password").value,
    defaultQueryMethod: defMethodEl ? defMethodEl.value : "",
    autoOpenTramerOnStartup: autoOpenEl ? autoOpenEl.checked : false,
    ...getTramerOtpSettings(),
  };
  const result = await ipcRenderer.invoke("save-tramer-settings", settings);
  if (result.success) {
    showNotification("Tramer ayarları kaydedildi! Proxy ayarları uygulandı.", "success");
  } else {
    showNotification("Hata: " + result.error, "danger");
  }
}

function toggleTramerPasswordVisibility(button) {
  const passwordInput = document.getElementById("tramer-password");
  const isPasswordHidden = passwordInput.type === "password";
  passwordInput.type = isPasswordHidden ? "text" : "password";
  const icon = button.querySelector("i");
  icon.classList.toggle("fa-eye", !isPasswordHidden);
  icon.classList.toggle("fa-eye-slash", isPasswordHidden);
  button.title = isPasswordHidden ? "Şifreyi gizle" : "Şifreyi göster";
}

function toggleProxyPasswordVisibility(button) {
  const passwordInput = document.getElementById("tramer-proxy-password");
  if (!passwordInput) return;
  const isPasswordHidden = passwordInput.type === "password";
  passwordInput.type = isPasswordHidden ? "text" : "password";
  const icon = button.querySelector("i");
  icon.classList.toggle("fa-eye", !isPasswordHidden);
  icon.classList.toggle("fa-eye-slash", isPasswordHidden);
  button.title = isPasswordHidden ? "Şifreyi gizle" : "Şifreyi göster";
}

async function fetchProxyConfigFromDb() {
  // Kullanıcının seçtiği ana acente
  const acenteEl = document.getElementById("user-agency");
  const acenteAdi = acenteEl ? acenteEl.value.trim() : "";
  if (!acenteAdi) {
    showNotification("Önce Kullanıcı Ayarları > Ana Acente seçimini yapın.", "warning");
    return;
  }
  const btn = document.getElementById("btn-get-proxy-config");
  if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin me-1"></i>Güncelleniyor...'; }
  try {
    const result = await ipcRenderer.invoke("get-proxy-config", acenteAdi);
    if (result.success) {
      const tramerSettings = await ipcRenderer.invoke("get-tramer-settings");
      const isSame = tramerSettings &&
                      tramerSettings.proxyIp === result.ip &&
                      tramerSettings.proxyPort === result.port &&
                      (tramerSettings.proxyPassword || "") === (result.proxy_password || "");

      if (isSame) {
        showNotification("Proxy ayarlarınız zaten güncel.", "info");
      } else {
        document.getElementById("tramer-proxy-ip").value = result.ip;
        document.getElementById("tramer-proxy-port").value = result.port;
        const proxyPassEl = document.getElementById("tramer-proxy-password");
        if (proxyPassEl) proxyPassEl.value = result.proxy_password || "";

        // Save immediately to file so it takes effect
        const updated = {
          ...tramerSettings,
          proxyIp: result.ip,
          proxyPort: result.port,
          proxyPassword: result.proxy_password || ""
        };
        const saveRes = await ipcRenderer.invoke("save-tramer-settings", updated);
        if (saveRes.success) {
          const isSuperAdmin = window.currentUserPackage === "Super Admin";
          if (isSuperAdmin) {
            showNotification(`✓ Proxy ayarı güncellendi: ${result.ip}:${result.port} (${result.assigned_count}. kullanıcı)`, "success");
          } else {
            showNotification("✓ Proxy ayarlarınız güncellendi.", "success");
          }
        } else {
          showNotification("Hata: " + saveRes.error, "danger");
        }
      }
    } else {
      showNotification("Proxy bulunamadı: " + result.error, "warning");
    }
  } catch (e) {
    showNotification("Hata: " + e.message, "danger");
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-arrows-rotate me-1"></i>Güncelle'; }
  }
}

function toggleAdaPbsPasswordVisibility(button) {
  const passwordInput = document.getElementById("user-adapbs-password");
  const isPasswordHidden = passwordInput.type === "password";

  passwordInput.type = isPasswordHidden ? "text" : "password";

  const icon = button.querySelector("i");
  icon.classList.toggle("fa-eye", !isPasswordHidden);
  icon.classList.toggle("fa-eye-slash", isPasswordHidden);
  button.title = isPasswordHidden ? "Şifreyi gizle" : "Şifreyi göster";
}

// Excel Actions
async function selectExcelFile() {
  const path = await ipcRenderer.invoke("select-excel-file");
  if (path) {
    selectedExcelPath = path;
    document.getElementById("excel-path-display").value = path;
    document.getElementById("btn-check-diff").disabled = false;
  }
}

async function checkDiff() {
  if (!selectedExcelPath) return;
  showLoading("Hücreler denetleniyor...");

  try {
    const result = await ipcRenderer.invoke(
      "check-excel-diff",
      selectedExcelPath,
    );
    hideLoading();

    if (result.success) {
      appState.corrections = result.corrections;
      appState.nextRow = result.nextRow; // Store nextRow globally

      if (appState.corrections.length === 0) {
        alert("Harika! Tüm hücre verileri Sheets ile birebir aynı görünüyor.");
        return;
      }
      showPreview(appState.corrections);
    } else {
      alert("Hata: " + result.error);
    }
  } catch (err) {
    hideLoading();
    alert("Hata: " + err.message);
  }
}

async function addNewRow(corIdx, btn) {
  const cor = appState.corrections[corIdx];
  const nextRow = appState.nextRow;

  btn.innerHTML =
    '<span class="spinner-border spinner-border-sm" role="status"></span>';
  btn.disabled = true;

  const selectedChanges = cor.diffs
    .filter((d) => !d.error)
    .map((d) => ({
      cell: d.cell.replace("?", nextRow),
      new: d.new,
    }));

  try {
    const result = await ipcRenderer.invoke("commit-excel-sync", {
      selectedChanges,
    });
    if (result.success) {
      btn.innerHTML = '<i class="fas fa-check"></i> Eklendi';
      btn.className = "btn btn-success btn-sm";
      appState.nextRow++;

      // Mark as done
      document.querySelectorAll(`tr[id^="row-${corIdx}-"]`).forEach((tr) => {
        tr.style.opacity = "0.7";
        tr.classList.remove("table-info");
        tr.classList.add("table-success");
        tr.dataset.done = "true";
        const badge = tr.querySelector(".cell-badge");
        if (badge) badge.textContent = badge.textContent.replace("?", nextRow);
      });
    } else {
      alert("Hata: " + result.error);
      btn.innerHTML = '<i class="fas fa-plus"></i> Satırı Ekle';
      btn.disabled = false;
    }
  } catch (err) {
    alert("Hata: " + err.message);
    btn.innerHTML = '<i class="fas fa-plus"></i> Satırı Ekle';
    btn.disabled = false;
  }
}

async function addAllNewRows() {
  const btns = document.querySelectorAll(".add-new-row-btn:not([disabled])");
  if (btns.length === 0) return;

  if (!confirm(`${btns.length} adet yeni kaydı eklemek istiyor musunuz?`))
    return;

  for (const btn of btns) {
    const onclickStr = btn.getAttribute("onclick");
    const match = onclickStr.match(/addNewRow\((\d+)/);
    if (match) {
      await addNewRow(parseInt(match[1]), btn);
    }
  }
}

function showPreview(corrections) {
  document.getElementById("excel-selection-area").style.display = "none";
  document.getElementById("preview-area").style.display = "block";

  const tbody = document.getElementById("preview-table-body");
  tbody.innerHTML = "";

  // Check if there are any new rows to enable/disable "Add All New Rows" button
  const hasNewRows = corrections.some((cor) => cor.isNew === true);
  document.getElementById("btn-add-all-new-rows").style.display = hasNewRows
    ? "inline-block"
    : "none";

  corrections.forEach((cor, corIdx) => {
    const isNew = cor.isNew === true;

    // Group Header
    const headerTr = document.createElement("tr");
    headerTr.className = isNew
      ? "table-info-header group-header"
      : "group-header";
    headerTr.innerHTML = `
                    <td colspan="5" class="fw-bold">
                        <i class="fas ${isNew ? "fa-plus-circle text-info" : "fa-file-invoice"} me-2"></i>
                        Poliçe: ${cor.policyNo} | 
                        <span class="badge ${cor.type.includes("İPTAL") ? "bg-danger" : "bg-primary"}">${cor.type}</span>
                    </td>
                    <td class="text-center">
                        ${isNew
        ? `
                            <button class="btn btn-info btn-sm text-white add-new-row-btn" onclick="addNewRow(${corIdx}, this)">
                                <i class="fas fa-plus"></i> Satırı Ekle
                            </button>`
        : ""
      }
                    </td>
                `;
    tbody.appendChild(headerTr);

    // Diffs
    cor.diffs.forEach((d, dIdx) => {
      const tr = document.createElement("tr");
      tr.dataset.policy = cor.policyNo;
      tr.id = `row-${corIdx}-${dIdx}`; // Unique ID for each diff row

      let bgClass = "";
      if (isNew) bgClass = "table-info";
      else if (d.error) bgClass = "table-danger";
      else if (d.warning) bgClass = "table-warning";

      if (bgClass) tr.classList.add(bgClass);

      // If it's a new row, the cell has '?' which should be replaced by nextRow
      const displayCell = isNew
        ? d.cell.replace("?", appState.nextRow)
        : d.cell;

      tr.innerHTML = `
                        <td class="checkbox-cell">
                            ${d.writable === false || isNew
          ? "" // No checkbox for new rows or non-writable cells
          : `<input type="checkbox" class="form-check-input cell-checkbox" 
                                   data-cell="${d.cell}" data-new="${d.new}" 
                                   ${d.error ? "disabled" : "checked"}>`
        }
                        </td>
                        <td>
                            <span class="cell-badge ${isNew ? "bg-info" : d.error ? "bg-danger" : d.warning ? "bg-warning text-dark" : ""}">
                                ${displayCell}
                            </span>
                        </td>
                        <td>
                            ${d.field}
                            ${d.warning ? '<i class="fas fa-exclamation-triangle ms-1 text-warning" title="Şirket eşleşmiyor!"></i>' : ""}
                            ${d.error ? '<i class="fas fa-times-circle ms-1 text-danger" title="Şirket bulunamadı!"></i>' : ""}
                        </td>
                        <td class="val-old">${d.old}</td>
                        <td class="val-new">${d.new}</td>
                        <td class="text-center">
                            ${isNew
          ? ""
          : d.writable === false
            ? '<i class="fas fa-lock text-muted" title="Formüllü Hücre"></i>'
            : `<button class="btn btn-outline-success btn-sm btn-action" 
                                    onclick="correctSingleCell('${d.cell}', '${d.new}', this)"
                                    ${d.error ? "disabled" : ""}>
                                <i class="fas fa-magic"></i>
                            </button>`
        }
                        </td>
                    `;
      tbody.appendChild(tr);
    });
  });
}

async function correctSingleCell(cell, newVal, btn) {
  const tr = btn.closest("tr");
  const rowCheckbox = tr.querySelector(".cell-checkbox");
  const oldValCell = tr.querySelector(".val-old");

  btn.innerHTML =
    '<span class="spinner-border spinner-border-sm" role="status"></span>';
  btn.disabled = true;

  try {
    const result = await ipcRenderer.invoke("commit-excel-sync", {
      selectedChanges: [{ cell, new: newVal }],
    });

    if (result.success) {
      btn.innerHTML = '<i class="fas fa-check"></i>';
      btn.className = "btn btn-success btn-sm";
      if (rowCheckbox) {
        // Check before disable
        rowCheckbox.checked = false;
        rowCheckbox.disabled = true;
      }
      if (oldValCell) {
        oldValCell.innerHTML = `<span class="badge bg-success-subtle text-success border border-success-subtle">${newVal}</span>`;
        oldValCell.style.color = "var(--bs-success)";
      }
      tr.style.opacity = "0.7";
      tr.classList.remove("table-warning", "table-danger");
      tr.classList.add("table-success");
      tr.dataset.done = "true";
    } else {
      alert("Hata: " + result.error);
      btn.innerHTML = '<i class="fas fa-magic"></i>';
      btn.disabled = false;
    }
  } catch (e) {
    alert("Beklenmedik bir hata oluştu: " + e.message);
    btn.disabled = false;
  }
}

function toggleAll(checked) {
  document
    .querySelectorAll(".cell-checkbox, .row-toggle")
    .forEach((cb) => (cb.checked = checked));
}

function toggleRow(policyNo, checked) {
  document
    .querySelectorAll(`tr[data-policy="${policyNo}"] .cell-checkbox`)
    .forEach((cb) => (cb.checked = checked));
}

function cancelSync() {
  document.getElementById("excel-selection-area").style.display = "block";
  document.getElementById("preview-area").style.display = "none";
}

async function confirmSync() {
  const selectedChanges = [];
  document.querySelectorAll(".cell-checkbox:checked").forEach((cb) => {
    const tr = cb.closest("tr");
    if (tr.dataset.done !== "true") {
      selectedChanges.push({
        cell: cb.dataset.cell,
        new: cb.dataset.new,
      });
    }
  });

  if (selectedChanges.length === 0) {
    alert("Lütfen güncellenecek en az bir hücre seçin.");
    return;
  }

  if (
    !confirm(
      `${selectedChanges.length} adet hücre güncellemesi yapılacak. Emin misiniz?`,
    )
  )
    return;

  showLoading("Sheets güncelleniyor...");
  const result = await ipcRenderer.invoke("commit-excel-sync", {
    selectedChanges,
  });
  hideLoading();

  if (result.success) {
    document.getElementById("preview-area").style.display = "none";
    const resDiv = document.getElementById("sync-result");
    resDiv.style.display = "block";
    document.getElementById("sync-result-msg").innerHTML =
      `<i class="fas fa-check-circle me-2"></i> ${result.updatedCount} hücre başarıyla güncellendi!`;
  } else {
    alert("Hata: " + result.error);
  }
}

// Init
ipcRenderer.on("app-version", (event, v) => {
  document.getElementById("app-version-display").textContent = "v" + v;
  const aboutVer = document.getElementById("about-app-version");
  if (aboutVer) aboutVer.textContent = "v" + v;
});

function switchView(view) {
  if (view === "potus-settings") {
    view = "potus-reconciliation-settings";
  }
  try {
    ipcRenderer.send('update-online-status');
  } catch (err) {
    console.error("switchView: error sending online status update:", err);
  }

  document.getElementById("menu-tramer").classList.remove("active");
  document.getElementById("menu-excel").classList.remove("active");
  document.getElementById("menu-ada-pbs").classList.remove("active");
  const winGroupMenu = document.getElementById("menu-win-group-request");
  if (winGroupMenu) winGroupMenu.classList.remove("active");
  const ankGroupMenu = document.getElementById("menu-ank-group-potus");
  if (ankGroupMenu) ankGroupMenu.classList.remove("active");
  const potusReconciliationSettingsMenu = document.getElementById("menu-potus-reconciliation-settings");
  if (potusReconciliationSettingsMenu) potusReconciliationSettingsMenu.classList.remove("active");
  document.getElementById("menu-scanner").classList.remove("active");
  const pdfMergeMenu = document.getElementById("menu-pdf-merge");
  if (pdfMergeMenu) pdfMergeMenu.classList.remove("active");
  const araclarMenu = document.getElementById("menu-araclar");
  if (araclarMenu) araclarMenu.classList.remove("active");
  document.getElementById("menu-settings-parent").classList.remove("active");
  const userMgmtMenu = document.getElementById("menu-user-management");
  if (userMgmtMenu) userMgmtMenu.classList.remove("active");
  const superAdminSettingsMenu = document.getElementById("menu-super-admin-settings");
  if (superAdminSettingsMenu) superAdminSettingsMenu.classList.remove("active");

  document
    .querySelectorAll(".sidebar-submenu li")
    .forEach((li) => li.classList.remove("active"));

  if (view === "tramer") {
    document.getElementById("menu-tramer").classList.add("active");
  } else if (view === "excel") {
    document.getElementById("menu-excel").classList.add("active");
  } else if (view === "ada-pbs") {
    document.getElementById("menu-ada-pbs").classList.add("active");
  } else if (view === "tramer-settings") {
    document.getElementById("menu-settings-parent").classList.add("active");
    document.getElementById("menu-tramer-settings").classList.add("active");
  } else if (view === "gsheets-settings") {
    document.getElementById("menu-settings-parent").classList.add("active");
    document.getElementById("menu-gsheets-settings").classList.add("active");
  } else if (view === "user-settings") {
    document.getElementById("menu-settings-parent").classList.add("active");
    document.getElementById("menu-user-settings").classList.add("active");
  } else if (view === "super-admin-settings") {
    document.getElementById("menu-settings-parent").classList.add("active");
    if (superAdminSettingsMenu) superAdminSettingsMenu.classList.add("active");
  } else if (view === "doganium-settings") {
    document.getElementById("menu-settings-parent").classList.add("active");
    const dgnMenu = document.getElementById("menu-doganium-settings");
    if (dgnMenu) dgnMenu.classList.add("active");
  // potus-settings is redirected to potus-reconciliation-settings above
  } else if (view === "potus-reconciliation-settings") {
    document.getElementById("menu-settings-parent").classList.add("active");
    const prsMenu = document.getElementById("menu-potus-reconciliation-settings");
    if (prsMenu) prsMenu.classList.add("active");
  } else if (view === "about") {
    document.getElementById("menu-settings-parent").classList.add("active");
    document.getElementById("menu-about").classList.add("active");
  } else if (view === 'scanner') {
    document.getElementById('menu-scanner').classList.add('active');
  } else if (view === 'pdf-merge') {
    if (pdfMergeMenu) pdfMergeMenu.classList.add('active');
  } else if (view === "user-management") {
    if (userMgmtMenu) userMgmtMenu.classList.add("active");
  } else if (view === "win-group-request") {
    if (winGroupMenu) winGroupMenu.classList.add("active");
  } else if (view === "ank-group-potus") {
    if (ankGroupMenu) ankGroupMenu.classList.add("active");
  } else if (view === "araclar") {
    if (araclarMenu) araclarMenu.classList.add("active");
  }

  document.getElementById("tramer-view").style.display = "none";
  document.getElementById("excel-view").style.display = "none";
  document.getElementById("gsheets-settings-view").style.display = "none";
  document.getElementById("tramer-settings-view").style.display = "none";
  document.getElementById("user-settings-page").style.display = "none";
  const doganiumSettingsPage = document.getElementById("doganium-settings-page");
  if (doganiumSettingsPage) doganiumSettingsPage.style.display = "none";
  const potusReconciliationSettingsPage = document.getElementById("potus-reconciliation-settings-page");
  if (potusReconciliationSettingsPage) potusReconciliationSettingsPage.style.display = "none";
  document.getElementById("ada-pbs-page").style.display = "none";
  const ankGroupPotusPage = document.getElementById("ank-group-potus-page");
  if (ankGroupPotusPage) ankGroupPotusPage.style.display = "none";
  document.getElementById("about-page").style.display = "none";
  document.getElementById("scanner-view").style.display = "none";
  const winGroupPage = document.getElementById("win-group-request-page");
  if (winGroupPage) winGroupPage.style.display = "none";
  const ankGroupPage = document.getElementById("ank-group-request-page");
  if (ankGroupPage) ankGroupPage.style.display = "none";
  const pdfMergePage = document.getElementById("pdf-merge-page");
  if (pdfMergePage) pdfMergePage.style.display = "none";
  const userMgmtPage = document.getElementById("user-management-page");
  if (userMgmtPage) userMgmtPage.style.display = "none";
  const superAdminSettingsPage = document.getElementById("super-admin-settings-page");
  if (superAdminSettingsPage) superAdminSettingsPage.style.display = "none";
  const araclarPage = document.getElementById("araclar-page");
  if (araclarPage) araclarPage.style.display = "none";

  if (view === "tramer")
    document.getElementById("tramer-view").style.display = "flex";
  if (view === "excel")
    document.getElementById("excel-view").style.display = "block";
  if (view === "tramer-settings")
    document.getElementById("tramer-settings-view").style.display = "block";
  if (view === "gsheets-settings")
    document.getElementById("gsheets-settings-view").style.display = "block";
  if (view === "user-settings")
    document.getElementById("user-settings-page").style.display = "block";
  if (view === "super-admin-settings") {
    if (superAdminSettingsPage) {
      superAdminSettingsPage.style.display = "block";
      ipcRenderer.invoke("get-super-admin-settings")
        .then(sas => {
          window.superAdminSettings = sas;
          const toggle = document.getElementById("super-admin-show-all-agencies");
          if (toggle) toggle.checked = !!(sas && sas.showAllAgencies);
        })
        .catch(err => console.error("Error loading volatile super admin settings in UI:", err));
    }
  }
  if (view === "doganium-settings") {
    if (doganiumSettingsPage) doganiumSettingsPage.style.display = "block";
  }
  // Redirected to potus-reconciliation-settings above
  if (view === "potus-reconciliation-settings") {
    if (potusReconciliationSettingsPage) potusReconciliationSettingsPage.style.display = "block";
  }
  if (view === "ada-pbs")
    document.getElementById("ada-pbs-page").style.display = "flex";
  if (view === "ank-group-potus") {
    if (ankGroupPotusPage) ankGroupPotusPage.style.display = "flex";
    // Sync Potus dark mode when navigating to this page
    setTimeout(() => {
      if (typeof window.__syncPotusDarkMode === "function") {
        window.__syncPotusDarkMode();
      }
    }, 300);
  }
  if (view === "about")
    document.getElementById("about-page").style.display = "block";
  if (view === 'scanner') document.getElementById('scanner-view').style.display = 'block';
  if (view === 'pdf-merge') {
    if (pdfMergePage) pdfMergePage.style.display = "block";
  }
  if (view === "user-management") {
    if (userMgmtPage) userMgmtPage.style.display = "block";
    adminLoadUsers();
  }
  if (view === "win-group-request") {
    if (winGroupPage) winGroupPage.style.display = "block";
  }
  if (view === "araclar") {
    if (araclarPage) araclarPage.style.display = "block";
  }
  if (view === "ank-group-request") {
    if (ankGroupPage) ankGroupPage.style.display = "block";
  }

  // Update page title header dynamically
  const titleHeader = document.getElementById("page-title-header");
  if (titleHeader) {
    let displayTitle = "Acente Plus";
    if (view === "tramer") displayTitle = "Tramer Kontrolcüsü";
    else if (view === "excel") displayTitle = "Excel Kontrol";
    else if (view === "gsheets-settings") displayTitle = "Sheets Ayarları";
    else if (view === "tramer-settings") displayTitle = "Tramer Ayarları";
    else if (view === "user-settings") displayTitle = "Kullanıcı Ayarları";
    else if (view === "super-admin-settings") displayTitle = "Super Admin Ayarları";
    else if (view === "ada-pbs") displayTitle = "ADA PBS Mütabakat";
    else if (view === "ank-group-potus") displayTitle = "ANK GROUP Potus";
    else if (view === "potus-reconciliation-settings") displayTitle = "ANK GROUP Potus Ayarları";
    else if (view === "about") displayTitle = "Hakkında";
    else if (view === "scanner") displayTitle = "Belge Yakalama ve Düzenleme";
    else if (view === "pdf-merge") displayTitle = "PDF Birleştirme Paneli";
    else if (view === "araclar") displayTitle = "Yardımcı Araçlar";
    else if (view === "user-management") displayTitle = "Kullanıcı Yönetimi";
    else if (view === "win-group-request") displayTitle = "Win Grup Talep Takip";
    else if (view === "ank-group-request") displayTitle = "ANK Grup Talep Takip";
    titleHeader.textContent = displayTitle;
  }

  // Auto expand/collapse settings menu using native bootstrap Collapse API
  const settingsCollapse = document.getElementById("settingsSubmenu");
  if (settingsCollapse) {
    const bsCollapse = bootstrap.Collapse.getOrCreateInstance(
      settingsCollapse,
      { toggle: false },
    );
    if (view.includes("settings") || view === "about" || view === "super-admin-settings") {
      bsCollapse.show();
      document.getElementById("menu-settings-parent").classList.add("active");
    } else {
      bsCollapse.hide();
      document
        .getElementById("menu-settings-parent")
        .classList.remove("active");
    }
  }

  // Tramer tab initialization on first open
  if (view === "tramer" && tramerTabs.length === 0) {
    createNewTramerTab();
  }
}

async function handleTramerOtpPage(webview) {
  const settings = await ipcRenderer.invoke("get-tramer-settings");
  if (!settings.useEmulator) {
    hideLoading();
    return;
  }

  showLoading("2FA kodu okunuyor...");

  try {
    const result = await ipcRenderer.invoke("ocr-tramer-otp");
    if (result.error) {
      // Alert yerine showLoading penceresinde hatayı gösterip 3 saniye sonra kapatıyoruz
      showLoading(`<span class="text-danger fw-bold"><i class="fa-solid fa-triangle-exclamation me-1"></i> OCR Hatası</span><br><span style="font-size:0.75rem;">${result.error}</span>`);
      setTimeout(() => {
        hideLoading();
      }, 3500);
      return;
    }

    if (!result.otp) {
      showLoading(`<span class="text-warning fw-bold"><i class="fa-solid fa-triangle-exclamation me-1"></i> Kod Bulunamadı</span><br><span style="font-size:0.75rem;">Emülatör penceresinde 2FA kodunun görünür olduğundan emin olun.</span>`);
      setTimeout(() => {
        hideLoading();
      }, 3500);
      return;
    }

    const script = `
                    (function() {
                        var otpInput = document.getElementById('otpCode');
                        if (!otpInput) return false;
                        otpInput.value = '${result.otp}';
                        otpInput.dispatchEvent(new Event('input', { bubbles: true }));
                        otpInput.dispatchEvent(new Event('change', { bubbles: true }));

                        if (otpInput.form && typeof otpInput.form.requestSubmit === 'function') {
                            otpInput.form.requestSubmit();
                            return true;
                        }

                        if (otpInput.form && typeof otpInput.form.submit === 'function') {
                            otpInput.form.submit();
                            return true;
                        }

                        return true;
                    })()
                `;

    await webview.executeJavaScript(script);
    hideLoading();
  } catch (err) {
    hideLoading();
    console.error("handleTramerOtpPage hatası:", err);
    alert("2FA işleme hatası: " + err.message);
  }
}

// ---- TRAMER BROWSER LIFE CYCLE ----

/**
 * Güvenli URL okuyucu – webview henüz dom-ready olmadan getURL() çağrısı
 * "The WebView must be attached to the DOM and the dom-ready event emitted
 *  before this method can be called." hatasını fırlatır.
 * Bu yardımcı fonksiyon hatayı susturur ve fallback olarak src/url döner.
 */
function safeGetWebviewUrl(webview, fallback) {
  try {
    if (typeof webview.getURL === "function") {
      return webview.getURL() || fallback || "";
    }
  } catch (e) {
    // dom-ready henüz gelmedi, sessizce yok say
  }
  return webview.getAttribute("src") || fallback || "";
}

function createNewTramerTab(url = "https://online.sbm.org.tr") {

  tramerTabCounter++;
  const tabId = `tramer-tab-${tramerTabCounter}`;
  const webviewId = `tramer-webview-${tramerTabCounter}`;

  const newTab = {
    id: tabId,
    webviewId: webviewId,
    title: "Yeni Sekme",
    url: url,
    loading: false,
    domReady: false,
    otpHandledUrl: null,
    darkExtensionReloaded: false,
    darkCssApplied: false,
  };

  tramerTabs.push(newTab);

  // 1. Create Webview element
  const webviewsContainer = document.getElementById(
    "tramer-webviews-container",
  );
  const webview = document.createElement("webview");
  webview.id = webviewId;
  webview.className = "tramer-webview";
  webview.setAttribute("src", url);
  webview.setAttribute("partition", "persist:tramer"); // Proxy-isolated session
  // preload path for robust early injection into pages/iframes
  try {
    const path = require("path");
    const preloadPath = path.join(__dirname, "webview-preload.js");
    webview.setAttribute("preload", preloadPath);
  } catch (e) {
    console.warn("could not set webview preload", e);
  }

  // Listeners for load/nav
  webview.addEventListener("did-start-loading", () => {
    newTab.loading = true;
    renderTramerTabs();
  });

  webview.addEventListener("ipc-message", (event) => {
    if (event.channel === "tramer-interaction") {
      updateTramerInteraction();
    }
  });

  webview.addEventListener("dom-ready", () => {
    newTab.domReady = true;
    try {
      console.log("Tramer webview dom-ready:", webviewId, webview.getURL());
    } catch (e) { /* ignore */ }
  });

  webview.addEventListener("did-fail-load", (e) => {
    console.error("Tramer webview failed to load:", webviewId, e);
  });

  webview.addEventListener("did-frame-finish-load", (e) => {
    console.log("Tramer webview frame finished load:", webviewId, e);
  });

  webview.addEventListener("did-stop-loading", async () => {
    newTab.loading = false;
    updateTramerInteraction();
    try {
      newTab.url = safeGetWebviewUrl(webview, newTab.url);
    } catch (e) { /* ignore */ }
    const currentUrl = newTab.url || "";

    if (currentUrl.includes("home.sbm")) {
      try {
        const hasLoginFields = await webview.executeJavaScript(
          `!!(document.getElementById('hd_userName') && document.getElementById('hd_userPW'))`
        );
        if (!hasLoginFields) {
          if (!window.__tramerLoginNotified) {
            window.__tramerLoginNotified = true;
            if (tramerLoginInProgress) {
              showNotification("Tramer girişi yapıldı", "success");
            } else {
              showNotification("Tramer zaten açık ve kullanıma hazır", "success");
            }
            triggerSequentialPotusLogin();
          }
        } else {
          window.__tramerLoginNotified = false;
        }
      } catch(e) {}
    } else if (currentUrl.includes("sbm-tr-platform") || currentUrl.includes("teklif/platform")) {
      if (!window.__tramerLoginNotified) {
        window.__tramerLoginNotified = true;
        if (tramerLoginInProgress) {
          showNotification("Tramer girişi yapıldı", "success");
        } else {
          showNotification("Tramer zaten açık ve kullanıma hazır", "success");
        }
        triggerSequentialPotusLogin();
      }
    } else if (currentUrl.includes("login.sbm") || currentUrl.includes("Authenticator")) {
      window.__tramerLoginNotified = false;
    }

    // Check if SBM Platform Query details page loaded successfully (countdown page)
    if (currentUrl.includes("trm-teklif/teklif/platform/teklifBilgileri.sbm") && currentUrl.includes("keyHash=")) {
      if (newTab.pendingPlatformPlaka) {
        const plaka = newTab.pendingPlatformPlaka;
        newTab.pendingPlatformPlaka = null;
        newTab.pendingPlatformTime = null;
        console.log("SBM Platform Query successfully started. URL captured:", currentUrl, "for Plaka:", plaka);
        try {
          await ipcRenderer.invoke("add-platform-query", {
            plaka: plaka,
            url: currentUrl,
            timestamp: new Date().toISOString()
          });
        } catch (err) {
          console.error("Failed to add platform query:", err);
        }
      }
    }
    const isOtpPage =
      currentUrl.includes("twoFactorAuthenticator.sbm") ||
      currentUrl.includes("otpCode");
    if (isOtpPage && newTab.otpHandledUrl !== currentUrl) {
      newTab.otpHandledUrl = currentUrl;
      await handleTramerOtpPage(webview);
    } else if (!isOtpPage) {
      newTab.otpHandledUrl = null;
    }

    if (activeTramerTabId === tabId) {
      document.getElementById("tramer-url-display").value = newTab.url;
    }
    renderTramerTabs();

    // Apply persistent dark mode to newly created tab if enabled
    try {
      const settings = await ipcRenderer.invoke("get-tramer-settings");
      if (settings && settings.darkMode) {
        try {
          const mainState = await ipcRenderer.invoke(
            "get-tramer-extension-state",
          );
          if (mainState && mainState.id) {
            if (!newTab.darkExtensionReloaded) {
              newTab.darkExtensionReloaded = true;
              try {
                safeReloadWebview(webview, "initial-extension-apply");
              } catch (e) {
                applyDarkToWebview(webview);
              }
            }
          } else if (!newTab.darkCssApplied) {
            newTab.darkCssApplied = true;
            applyDarkToWebview(webview);
          }
        } catch (e) {
          if (!newTab.darkCssApplied) {
            newTab.darkCssApplied = true;
            applyDarkToWebview(webview);
          }
        }
      }
    } catch (e) {
      console.error("apply dark on new tab error:", e);
    }
  });

  // If a webview stays loading for too long, attempt one reload as a recovery.
  try {
    setTimeout(() => {
      try {
        if (webview && !webview.isDestroyed() && newTab.loading) {
          console.warn(
            "Tramer webview still loading after timeout, attempting reload:",
            webviewId,
          );
          try {
            webview.reload();
          } catch (e) {
            console.error("reload failed", e);
          }
        }
      } catch (e) {
        console.error("webview reload watchdog error", e);
      }
    }, 30000);
  } catch (e) {
    console.error("failed to setup webview reload watchdog", e);
  }

  webview.addEventListener("page-title-updated", (e) => {
    newTab.title = e.title || "Yeni Sekme";
    renderTramerTabs();
  });

  // Handle target="_blank" links
  webview.addEventListener("new-window", (e) => {
    createNewTramerTab(e.url);
  });

  // initialize tracking keys
  try {
    webview.__acente_css_key = null;
  } catch (e) { }
  webviewsContainer.appendChild(webview);

  // 2. Focus this new tab
  selectTramerTab(tabId);

  return webview;
}

function selectTramerTab(tabId) {
  activeTramerTabId = tabId;
  updateTramerInteraction();
  renderTramerTabs();

  // Show active webview, hide others
  tramerTabs.forEach((t) => {
    const wv = document.getElementById(t.webviewId);
    if (wv) {
      if (t.id === tabId) {
        wv.classList.add("active");
        document.getElementById("tramer-url-display").value =
          safeGetWebviewUrl(wv, t.url);
      } else {
        wv.classList.remove("active");
      }
    }
  });
}

function closeTramerTab(tabId, event) {
  if (event) event.stopPropagation(); // Avoid triggering selectTramerTab

  const tabIndex = tramerTabs.findIndex((t) => t.id === tabId);
  if (tabIndex === -1) return;

  const closingTab = tramerTabs[tabIndex];

  const wv = document.getElementById(closingTab.webviewId);
  if (wv) wv.remove();

  tramerTabs.splice(tabIndex, 1);

  if (activeTramerTabId === tabId) {
    if (tramerTabs.length > 0) {
      const nextActiveIndex = Math.min(tabIndex, tramerTabs.length - 1);
      selectTramerTab(tramerTabs[nextActiveIndex].id);
    } else {
      activeTramerTabId = null;
      document.getElementById("tramer-url-display").value = "";
    }
  }

  renderTramerTabs();
}

function closeOtherTramerTabs() {
  if (tramerTabs.length <= 1) return;

  const activeTab = tramerTabs.find((t) => t.id === activeTramerTabId);
  if (!activeTab) return;

  tramerTabs.forEach((tab) => {
    if (tab.id !== activeTramerTabId) {
      const wv = document.getElementById(tab.webviewId);
      if (wv) wv.remove();
    }
  });

  tramerTabs = [activeTab];
  renderTramerTabs();
}

function renderTramerTabs() {
  const container = document.getElementById("tramer-tabs-container");
  const tabsElements = container.querySelectorAll(".tab-item");
  tabsElements.forEach((el) => el.remove());

  tramerTabs.forEach((tab, index) => {
    const tabDiv = document.createElement("div");
    tabDiv.className = `tab-item ${tab.id === activeTramerTabId ? "active" : ""}`;
    tabDiv.setAttribute("onclick", `selectTramerTab('${tab.id}')`);

    const titleSpan = document.createElement("span");
    titleSpan.className = "text-truncate";
    titleSpan.style.maxWidth = "110px";

    if (tab.loading) {
      titleSpan.innerHTML = `<span class="spinner-border spinner-border-sm me-1 text-warning" style="width:10px; height:10px;"></span> Yükleniyor...`;
    } else {
      titleSpan.textContent = tab.title;
    }

    const closeSpan = document.createElement("span");
    closeSpan.className = "tab-close";
    closeSpan.innerHTML = '<i class="fa-solid fa-xmark"></i>';
    closeSpan.setAttribute("onclick", `closeTramerTab('${tab.id}', event)`);

    tabDiv.appendChild(titleSpan);
    tabDiv.appendChild(closeSpan);

    const newTabBtn = container.querySelector(".tab-add");
    container.insertBefore(tabDiv, newTabBtn);
  });
}

function getActiveWebview() {
  const activeTab = tramerTabs.find((t) => t.id === activeTramerTabId);
  return activeTab ? document.getElementById(activeTab.webviewId) : null;
}

// ---- DARK MODE INJECTION FOR WEBVIEWS ----
const DARK_CSS = `
            /* Acente Plus - improved Tramer dark mode (site-specific tweaks) */
            :root { color-scheme: dark; --acente-bg: #181a1b; --acente-text: #e8e6e3; --acente-accent: #3391ff; }
            html, body { background: var(--acente-bg) !important; color: var(--acente-text) !important; }
            a { color: #3391ff !important; }
            input, textarea, select, button { background: #151618 !important; color: #e8e6e3 !important; border-color: #3a3a3a !important; }
            header, nav, .navbar, .container, .card, .panel, .modal { background-color: transparent !important; }
            /* Tramer-specific adjustments */
            .main-toolbar, .navbar-default, .dropdown-menu, .ui-menu, .contextMenu, .cboxContent { background-color: #161718 !important; color: #e8e6e3 !important; }
            .btn, button { background-color: #232427 !important; color: #e8e6e3 !important; border-color: #2f3235 !important; }
            table, th, td { border-color: #444 !important; color: #e8e6e3 !important; }
            /* prevent blanket inversion of small icons and logos */
            img, svg { filter: none !important; max-width: 100% !important; }
            /* invert embedded PDF / canvas content if necessary (keeps images intact) */
            embed[type="application/pdf"] { filter: invert(1) contrast(0.9) !important; }
            /* selection */
            ::selection { background: #004daa !important; color: #e8e6e3 !important; }
            /* hide noisy bright background images */
            [style*="background:#fff"], [style*="background: #fff"], [style*="background-color:#fff"], [style*="background-color: #fff"] { background-color: var(--dark-bg, #181a1b) !important; }
            /* Menu / navbar readability fixes */
            .navbar-default .navbar-nav > li > a, .navbar-default .navbar-brand, .navbar-default .user-code, .navbar-default .nav--quick a { color: #e8e6e3 !important; }
            .dropdown-menu, .ui-menu, .contextMenu { background-color: #0f1416 !important; border: 1px solid #2b2b2b !important; }
            .dropdown-menu li a, .dropdown-menu a { color: #e8e6e3 !important; background: transparent !important; }
            .dropdown-menu li:hover > a, .dropdown-menu li:focus > a, .dropdown-menu .active > a, .dropdown.open > a, .dropdown.show > a {
                background: linear-gradient(90deg, rgba(255,255,255,0.08), rgba(255,255,255,0.04)) !important;
                color: #ffffff !important;
                box-shadow: 0 6px 18px rgba(0,0,0,0.55) inset !important;
                border-left: 4px solid var(--acente-accent) !important;
            }
            .navbar-default .navbar-nav > li:hover > a {
                background: rgba(255,255,255,0.05) !important;
                color: #ffffff !important;
                outline: 2px solid rgba(51,145,255,0.12) !important;
            }
            .dropdown-menu li a:focus, .dropdown-menu li a:hover { box-shadow: none !important; }
            .dropdown-menu { box-shadow: 0 8px 28px rgba(0,0,0,0.7) !important; }
            .dropdown-header { color: #bfbfbf !important; }
            /* keep favorite/selection highlight readable */
            .dropdown-menu .js-fav-items a, .dropdown-menu .js-fav-items { color: #e8e6e3 !important; }
            /* Avoid inverting icons used in menu buttons */
            .navbar .fa, .dropdown-menu .fa { filter: none !important; color: #cfd6da !important; }
            /* ensure high specificity for interactive states */
            body .dropdown-menu li:hover > a, body .dropdown-menu li:focus > a { background-color: rgba(255,255,255,0.10) !important; color: #ffffff !important; }
            /* avoid removing all background-images globally (keeps UI skinning intact) */

            /* Aggressive Tramer-specific overrides */
            .container, .panel, .portlet, .card, .modal-content, .ui-widget, .dataTables_wrapper, table, th, td, .result, .search-result, .info-panel {
                background-color: #0f1213 !important; color: #e6e6e6 !important; border-color: #222428 !important;
            }
            table th, table td { background: transparent !important; color: #e6e6e6 !important; }
            .list-group-item, .panel-title, h1, h2, h3, h4, h5, h6, label, .field-label { color: #e6e6e6 !important; }
            .btn, .button, .ui-button { background-color: #1a1c1d !important; color: #e6e6e6 !important; border-color: #2b2b2b !important; }
            input[type="text"], input[type="password"], textarea, select, .form-control { background-color: #131516 !important; color: #e6e6e6 !important; border-color: #2b2b2b !important; }
            .navbar, .navbar-default, header, .topbar { background-color: #0e0f10 !important; color: #e6e6e6 !important; }
            .dropdown, .dropdown-menu, .contextMenu, .ui-menu { background-color: #0e1213 !important; }
            a, a * { color: #4aa3ff !important; }
            .fa, i, svg { color: #cfd6da !important; filter: none !important; }
            img, svg { opacity: 0.98 !important; }
            [style*="background"] { background-color: transparent !important; }
            ::-webkit-input-placeholder { color: #9aa0a6 !important; }
            ::-moz-placeholder { color: #9aa0a6 !important; }
            :-ms-input-placeholder { color: #9aa0a6 !important; }
            :focus { outline: 2px solid rgba(51,145,255,0.14) !important; box-shadow: none !important; }
        `;

async function applyDarkToWebview(wv) {
  if (!wv || (typeof wv.isDestroyed === "function" && wv.isDestroyed())) return;
  // ANK GROUP Potus has its own dark mode — skip dark reader entirely
  if (wv.id === "ank-group-potus-webview") return;
  try {
    if (typeof wv.insertCSS === "function") {
      // store the returned key so we can remove it later
      wv.insertCSS(DARK_CSS)
        .then(function (key) {
          try {
            wv.__acente_css_key = key;
          } catch (e) {
            /* ignore */
          }
        })
        .catch(function (e) {
          /* ignore */
        });
    }
  } catch (e) { }

  const inject = `(function() {
                try {
                    if (document.getElementById('acente-dark-style')) {
                        return true;
                    }
                    var s = document.createElement('style');
                    s.id = 'acente-dark-style';
                    s.type = 'text/css';
                    s.appendChild(document.createTextNode(${JSON.stringify(DARK_CSS)}));
                    (document.head || document.documentElement).appendChild(s);

                    // Try to inject into same-origin iframes
                    var iframes = document.querySelectorAll('iframe');
                    function tryInjectIframe(iframe){
                        try {
                            var doc = iframe.contentDocument || iframe.contentWindow.document;
                            if (!doc) return;
                            if (doc.getElementById('acente-dark-style')) return;
                            var s2 = s.cloneNode(true);
                            (doc.head || doc.documentElement).appendChild(s2);
                        } catch(e) {
                            return; // cross-origin
                        }
                    }
                    for (var i = 0; i < iframes.length; i++) tryInjectIframe(iframes[i]);

                    // Observe for new iframes added later and inject when they load (same-origin only)
                    var mo = new MutationObserver(function(mutations){
                        mutations.forEach(function(m){
                            m.addedNodes && m.addedNodes.forEach(function(node){
                                if (node && node.tagName === 'IFRAME'){
                                    node.addEventListener('load', function(){ tryInjectIframe(node); });
                                    // also attempt immediately (sometimes accessible)
                                    tryInjectIframe(node);
                                }
                            });
                        });
                    });
                    try { mo.observe(document.documentElement || document.body, {childList:true, subtree:true}); } catch(e){}
                    return true;
                } catch(e) {
                    return false;
                }
            })()`;
  wv.executeJavaScript(inject).catch((err) =>
    console.error("inject dark css failed:", err),
  );
  // Also notify preload to enable dark mode in case it's loaded — prefer our CSS implementation
  try {
    wv.executeJavaScript(
      "window.postMessage({type:'acente-dark-toggle', enabled:true, prefer:'acente-css'}, '*')",
    );
  } catch (e) { }
}

function removeDarkFromWebview(wv) {
  if (!wv || (typeof wv.isDestroyed === "function" && wv.isDestroyed())) return;
  // ANK GROUP Potus has its own dark mode — skip dark reader entirely
  if (wv.id === "ank-group-potus-webview") return;
  const remove = `(function() {
                try {
                    // remove our injected style
                    var s = document.getElementById('acente-dark-style');
                    if (s) s.remove();
                    // remove DarkReader style tags
                    try{
                        var dr = document.querySelectorAll('style[class^="darkreader"], style[class*="darkreader"], style.darkreader');
                        for (var di=0; di<dr.length; di++){ try{ dr[di].remove(); }catch(e){} }
                    }catch(e){}
                    // remove darkreader classes on html/body
                    try{
                        [document.documentElement, document.body].forEach(function(el){
                            if(!el || !el.classList) return;
                            Array.from(el.classList).filter(function(c){ return c && c.indexOf('darkreader')===0; }).forEach(function(c){ try{ el.classList.remove(c); }catch(e){} });
                        });
                    }catch(e){}
                    // same-origin iframes: remove our style and DarkReader styles
                    var iframes = document.querySelectorAll('iframe');
                    for (var i = 0; i < iframes.length; i++) {
                        try {
                            var doc = iframes[i].contentDocument || iframes[i].contentWindow.document;
                            if (!doc) continue;
                            var s2 = doc.getElementById('acente-dark-style');
                            if (s2) s2.remove();
                            try{
                                var dr2 = doc.querySelectorAll('style[class^="darkreader"], style[class*="darkreader"], style.darkreader');
                                for (var dj=0; dj<dr2.length; dj++){ try{ dr2[dj].remove(); }catch(e){} }
                            }catch(e){}
                            try{ [doc.documentElement, doc.body].forEach(function(el2){ if(!el2||!el2.classList) return; Array.from(el2.classList).filter(function(c){ return c && c.indexOf('darkreader')===0; }).forEach(function(c){ try{ el2.classList.remove(c); }catch(e){} }); }); }catch(e){}
                        } catch(e) { continue; }
                    }
                    return true;
                } catch(e) {
                    return false;
                }
            })()`;
  wv.executeJavaScript(remove).catch((err) =>
    console.error("remove dark css failed:", err),
  );
  try {
    wv.executeJavaScript(
      "window.postMessage({type:'acente-dark-toggle', enabled:false}, '*')",
    );
  } catch (e) { }
  // ask main to unload the DarkReader extension from the Tramer session so styles won't reapply
  // Guard: only unload once at a time to prevent infinite reload loop
  if (!window.__darkReaderUnloading) {
    window.__darkReaderUnloading = true;
    try {
      ipcRenderer
        .invoke("unload-darkreader-extension")
        .then(function (res) {
          window.__darkReaderUnloading = false;
          if (res && res.success) {
            try {
              safeReloadWebview(wv, "unload-darkreader-success");
            } catch (e) { }
          } else {
            console.warn("unload-darkreader-extension returned", res);
          }
        })
        .catch(function (err) {
          window.__darkReaderUnloading = false;
          console.error("unload-darkreader-extension error", err);
        });
    } catch (e) {
      window.__darkReaderUnloading = false;
    }
  }
  // Also attempt to remove any inserted CSS key
  try {
    if (wv.__acente_css_key && typeof wv.removeInsertedCSS === "function") {
      const key = wv.__acente_css_key;
      wv.removeInsertedCSS(key)
        .then(() => {
          try {
            delete wv.__acente_css_key;
          } catch (e) { }
          try {
            safeReloadWebview(wv, "removeInsertedCSS");
          } catch (e) { }
        })
        .catch(() => {
          try {
            delete wv.__acente_css_key;
          } catch (e) { }
        });
    } else if (wv.__acente_css_key) {
      // if removeInsertedCSS not supported, just delete our marker
      try {
        delete wv.__acente_css_key;
      } catch (e) { }
    }
  } catch (e) { }
}

// aggressive fallback function: inject a high-specificity light override and force reload on a given webview
function cleanupAndForceOn(wv) {
  try {
    const cleanupAndForce = `(function(){
                    try{
                        try{ var dr = document.querySelectorAll('style[class^="darkreader"], style[class*="darkreader"], style.darkreader'); for(var i=0;i<dr.length;i++){ try{ dr[i].remove(); }catch(e){} } }catch(e){}
                        try{ [document.documentElement, document.body].forEach(function(el){ if(!el||!el.classList) return; Array.from(el.classList).filter(function(c){ return c && c.indexOf('darkreader')===0; }).forEach(function(c){ try{ el.classList.remove(c); }catch(e){} }); }); }catch(e){}
                        try{
                            if(!document.getElementById('acente-light-override')){
                                var css = '\n:root, html, body { color-scheme: light !important; background-color: #ffffff !important; color: #111111 !important; }\n'
                                    + 'header, .navbar-default, .navbar, .dropdown-menu, .ui-menu, .contextMenu { background-color: #ffffff !important; color: #111111 !important; }\n'
                                    + 'a, a * { color: #0b5ed7 !important; }\n'
                                    + 'input, textarea, select, button { background-color: #ffffff !important; color: #111111 !important; border-color: #cfcfcf !important; filter: none !important; }\n'
                                    + '[class*="darkreader"], [class^="darkreader"] { all: initial !important; }\n';
                                var s = document.createElement('style'); s.id = 'acente-light-override'; s.appendChild(document.createTextNode(css)); (document.head||document.documentElement).appendChild(s);
                            }
                        }catch(e){}
                        return true;
                    }catch(e){ return false; }
                })()`;
    if (wv && typeof wv.executeJavaScript === "function") {
      wv.executeJavaScript(cleanupAndForce)
        .then(() => {
          try {
            safeReloadWebview(wv, "cleanupAndForce");
          } catch (e) { }
        })
        .catch(() => {
          try {
            safeReloadWebview(wv, "cleanupAndForce-failed");
          } catch (e) { }
        });
    }
  } catch (e) {
    try {
      safeReloadWebview(wv, "cleanupAndForce-exception");
    } catch (e) { }
  }
}

function webviewBack() {
  const wv = getActiveWebview();
  if (wv && wv.canGoBack()) wv.goBack();
}

// Safe reload helper to prevent rapid reload loops and log reasons
function safeReloadWebview(wv, reason) {
  try {
    if (!wv || (typeof wv.isDestroyed === "function" && wv.isDestroyed()))
      return;
    try {
      console.warn(
        "safeReloadWebview called",
        wv.id || (wv.getAttribute && wv.getAttribute("id")),
        reason,
      );
    } catch (e) { }
    const now = Date.now();
    try {
      if (!wv.__reload_meta) wv.__reload_meta = { last: 0, count: 0 };
    } catch (e) {
      wv.__reload_meta = { last: 0, count: 0 };
    }
    const meta = wv.__reload_meta;
    // if last reload was within 5s, increment count and bail after 3 attempts
    if (now - (meta.last || 0) < 5000) {
      meta.count = (meta.count || 0) + 1;
    } else {
      meta.count = 0;
    }
    meta.last = now;
    if (meta.count > 3) {
      try {
        console.error(
          "Skipping reload due to rapid retries",
          wv.id || (wv.getAttribute && wv.getAttribute("id")),
          meta,
        );
      } catch (e) { }
      return;
    }
    if (typeof wv.reload === "function") wv.reload();
  } catch (e) {
    console.error("safeReloadWebview error", e);
  }
}

function webviewForward() {
  const wv = getActiveWebview();
  if (wv && wv.canGoForward()) wv.goForward();
}

function webviewReload() {
  const wv = getActiveWebview();
  if (wv) safeReloadWebview(wv, "user-reload");
}

// Diagnostic: inspect dark-mode related state inside the active webview
async function getActiveWebviewDarkState() {
  const wv = getActiveWebview();
  if (!wv) {
    console.warn("No active webview");
    return;
  }
  const script = `(() => {
                try {
                    const result = {};
                    result.hasAcenteDarkStyle = !!document.getElementById('acente-dark-style');
                    result.hasLightOverride = !!document.getElementById('acente-light-override');
                    result.darkreaderStyleCount = document.querySelectorAll('style[class^="darkreader"], style[class*="darkreader"], style.darkreader').length;
                    result.htmlClasses = Array.from(document.documentElement.classList || []);
                    result.bodyClasses = Array.from(document.body.classList || []);
                    result.darkreaderClasses = result.htmlClasses.filter(c => c && c.indexOf('darkreader')===0).concat(result.bodyClasses.filter(c => c && c.indexOf('darkreader')===0));
                    result.hasWindowDarkReader = !!(window.DarkReader);
                    result.drEnabled = (window.DarkReader && typeof window.DarkReader.isEnabled === 'function') ? window.DarkReader.isEnabled() : null;
                    result.inlineStyleCount = document.querySelectorAll('[style]').length;
                    return result;
                } catch(e) { return { error: e && e.message } }
            })()`;

  try {
    const res = await wv.executeJavaScript(script, true);
    try {
      const mainRes = await ipcRenderer.invoke("get-tramer-extension-state");
      res.mainProcess = mainRes;
    } catch (e) {
      res.mainProcess = { error: "failed to get main state" };
    }
    // show result directly to user (no DevTools needed)
    try {
      const pretty = JSON.stringify(res, null, 2);
      // limit size to avoid huge alerts
      if (pretty.length > 8000) {
        alert("Dark state (truncated):\n" + pretty.slice(0, 8000) + "\n...");
      } else {
        alert("Dark state:\n" + pretty);
      }
    } catch (e) {
      console.log("Webview dark-state:", res);
      alert("Dark state logged to console.");
    }
    return res;
  } catch (err) {
    console.error("Failed to get webview dark state", err);
    alert("Failed to inspect webview. See console.");
  }
}

function navigateActiveWebview(url) {
  const wv = getActiveWebview();
  if (wv) {
    let targetUrl = url.trim();
    if (!/^https?:\/\//i.test(targetUrl)) {
      targetUrl = "https://" + targetUrl;
    }
    wv.setAttribute("src", targetUrl);
  }
}

function copyUrlToClipboard() {
  const urlInput = document.getElementById("tramer-url-display");
  if (urlInput && urlInput.value) {
    navigator.clipboard
      .writeText(urlInput.value)
      .then(() => {
        alert("Web adresi panoya kopyalandı!");
      })
      .catch((err) => {
        console.error("Kopyalama hatası:", err);
      });
  }
}

async function runTramerLogin() {
  if (tramerLoginInProgress) {
    console.warn(
      "Tramer login already in progress, skipping duplicate request.",
    );
    return;
  }

  if (tramerLoginRetryTimer) {
    clearTimeout(tramerLoginRetryTimer);
    tramerLoginRetryTimer = null;
  }

  const settings = await ipcRenderer.invoke("get-tramer-settings");
  if (!settings.username || !settings.password) {
    alert(
      'Hata: Tramer kullanıcı adı veya şifreniz ayarlanmamış! Lütfen önce "Tramer Ayarları" sayfasından bilgilerinizi kaydedin.',
    );
    return;
  }

  const wv = getActiveWebview();
  if (!wv) {
    alert("Hata: Aktif bir tarayıcı sekmesi bulunamadı.");
    return;
  }

  await ensureWebviewReady(wv);

  tramerLoginInProgress = true;

  try {
    const currentUrl = wv.getURL();
    if (currentUrl.includes("twoFactorAuthenticator.sbm")) {
      showLoading("2FA sayfası algılandı, kod okunuyor...");
      await handleTramerOtpPage(wv);
      hideLoading();
      return;
    }

    const isOnHomePage =
      currentUrl && currentUrl.includes("sbm-admin/cweb/public/home.sbm");

    if (!isOnHomePage) {
      showLoading("Hedef sayfaya yönlendiriliyor...");
      try {
        await wv.loadURL(
          "https://online.sbm.org.tr/sbm-admin/cweb/public/home.sbm",
        );
        tramerLoginRetryTimer = setTimeout(() => {
          tramerLoginRetryTimer = null;
          runTramerLogin();
        }, 3000);
      } catch (err) {
        hideLoading();
        alert("Yönlendirme hatası: " + err.message);
      }
      return;
    }

    let hasLoginFields = false;
    try {
      hasLoginFields = await wv.executeJavaScript(
        `(function() {
                        return !!(document.getElementById('hd_userName') && document.getElementById('hd_userPW'));
                    })()`,
        true,
      );
    } catch (err) {
      console.warn("Tramer login alanları kontrol edilemedi:", err);
    }

    if (!hasLoginFields) {
      hideLoading();
      console.info(
        "Tramer ana sayfada ve giriş alanı yok; tekrar giriş döngüsü atlanıyor.",
      );
      return;
    }

    showLoading("Bilgiler dolduruluyor...");
    const username = settings.username;
    const password = settings.password;

    const fillScript = `
                    (function() {
                        var userEl = document.getElementById('hd_userName');
                        var passEl = document.getElementById('hd_userPW');
                        if (userEl && passEl) {
                            userEl.value = '${username}';
                            passEl.value = '${password}';
                            userEl.dispatchEvent(new Event('input', { bubbles: true }));
                            passEl.dispatchEvent(new Event('input', { bubbles: true }));
                            return true;
                        }
                        return false;
                    })()
                `;

    const success = await wv.executeJavaScript(fillScript);
    if (success) {
      setTimeout(async () => {
        const clickScript = `
                            (function() {
                                var loginBtn = document.getElementById('hd_login');
                                if (loginBtn) {
                                    loginBtn.click();
                                    return true;
                                }
                                return false;
                            })()
                        `;
        await wv.executeJavaScript(clickScript);
        hideLoading();
      }, 1000);
    } else {
      hideLoading();
      console.warn(
        "Giriş alanları bulunamadı, giriş sayfasına yönlendiriliyor...",
      );
      try {
        await wv.loadURL(
          "https://online.sbm.org.tr/sbm-admin/cweb/public/home.sbm",
        );
        tramerLoginRetryTimer = setTimeout(() => {
          tramerLoginRetryTimer = null;
          runTramerLogin();
        }, 3000);
      } catch (redirectErr) {
        console.error("Yönlendirme hatası:", redirectErr);
      }
    }
  } catch (err) {
    hideLoading();
    alert("Javascript çalıştırma hatası: " + err.message);
  } finally {
    tramerLoginInProgress = false;
  }
}

// ---- DOĞANIUM DATA & TRAMER SORGU MODAL SİSTEMİ ----
let _cachedDoganiumResult = null; // Modal'dan sorgu başlatıldığında kullanılacak

async function fetchDoganiumDataRaw() {
  showLoading("Doğanium verileri okunuyor...");
  let result = await ipcRenderer.invoke("read-doganium-data");
  hideLoading();

  if (result.error) {
    const errorMessages = {
      DOGANIUM_NOT_FOUND:
        'Doğanium programı açık değil veya "Sorgulama Ekranı" penceresi bulunamadı.\n\nLütfen Doğanium\'u açık ve içinde iş bilgileri yazılı iken tekrar deneyin.',
      EDIT_CONTROLS_NOT_FOUND:
        "Doğanium penceresi bulundu fakat içindeki giriş alanları okunamadı.\n\nLütfen Doğanium'da bir iş kaydı açık olduğundan emin olun.",
      JSON_PARSE_ERROR: `Doğanium scripti beklenmeyen bir çıktı döndürdü.\nHam çıktı:\n${result.raw || "(boş)"}`,
    };
    alert("Hata: " + (errorMessages[result.error] || result.error));
    return null;
  }

  if (!result.tc || !result.plaka) {
    alert(
      "Hata: Doğanium uygulamasından geçerli kimlik (TC) veya Plaka bilgisi alınamadı.\n\nOkunan TC: " +
      (result.tc || "(boş)") +
      "\nOkunan Plaka: " +
      (result.plaka || "(boş)"),
    );
    return null;
  }

  // --- MOTOR & ŞASİ NO MASKELİ (*) VERİ KONTROLÜ VE OTOMATİK EGM TAMAMLAMA ---
  const hasStar = (val) => typeof val === "string" && val.includes("*");
  if (hasStar(result.sasiNo) || hasStar(result.motorNo)) {
    showNotification(
      "Şasi/Motor numarasında maske (*) tespit edildi! EGM Sorgulaması tetikleniyor...",
      "warning"
    );
    showLoading("EGM Sorgusu başlatılıyor ve verilerin güncellenmesi bekleniyor...");

    try {
      await ipcRenderer.invoke("trigger-doganium-egm");
    } catch (e) {
      console.error("EGM Sorgula tetikleme hatası:", e);
    }

    const startTime = Date.now();
    const maxWaitMs = 15000; // Maksimum 15 saniye bekleme

    try {
      while (Date.now() - startTime < maxWaitMs) {
        await new Promise((resolve) => setTimeout(resolve, 800));
        try {
          const pollResult = await ipcRenderer.invoke("read-doganium-data");
          if (pollResult && !pollResult.error) {
            const noStarsLeft = !hasStar(pollResult.sasiNo) && !hasStar(pollResult.motorNo);
            if (noStarsLeft) {
              result = pollResult;
              showNotification("✓ EGM verileri başarıyla çekildi (Maskesiz Şasi/Motor No).", "success");
              break;
            }
          }
        } catch (pollErr) {
          console.error("EGM polling okuma hatası:", pollErr);
        }
      }
    } finally {
      hideLoading();
    }

    if (hasStar(result.sasiNo) || hasStar(result.motorNo)) {
      alert(
        "Uyarı: EGM sorgulaması tetiklendi ancak Şasi/Motor numarasındaki '*' maskesi henüz kalkmadı.\n\nMaskeli verilerle sorgulama yapılamayacağı için işlem durduruldu. Lütfen Doğanium ekranından EGM sorgusunun tamamlandığını kontrol edip tekrar deneyin."
      );
      return null;
    }
  }

  if (result && result.sasiNo) {
  }

  _cachedDoganiumResult = result;
  return result;
}

async function fetchPotusDataRaw() {
  showLoading("Potus verileri okunuyor...");
  const result = await ipcRenderer.invoke("read-potus-data");
  hideLoading();

  if (result.error) {
    const errorMessages = {
      POTUS_NOT_FOUND:
        'Potus programı açık değil veya "Potus Sigortacılık" penceresi bulunamadı.\n\nLütfen Potus\'u açık ve içinde iş bilgileri yazılı iken tekrar deneyin.',
      EDIT_CONTROLS_NOT_FOUND:
        "Potus penceresi bulundu fakat içindeki giriş alanları okunamadı.\n\nLütfen Potus'ta bir iş kaydı açık olduğundan emin olun.",
      JSON_PARSE_ERROR: `Potus scripti beklenmeyen bir çıktı döndürdü.\nHam çıktı:\n${result.raw || "(boş)"}`,
    };
    alert("Hata: " + (errorMessages[result.error] || result.error));
    return null;
  }

  if (!result.tc || !result.plaka) {
    alert(
      "Hata: Potus uygulamasından geçerli kimlik (TC) veya Plaka bilgisi alınamadı.\n\nOkunan TC: " +
      (result.tc || "(boş)") +
      "\nOkunan Plaka: " +
      (result.plaka || "(boş)"),
    );
    return null;
  }

  if (result && result.sasiNo) {
  }

  return result;
}

// Kimlik tipi hesaplama
function getKimlikTipi(tc) {
  if (!tc) return { kod: "2", label: "Vergi No" };
  tc = tc.trim();
  if (tc.length === 11) {
    if (tc.startsWith("99")) return { kod: "3", label: "Yabancı Kimlik" };
    return { kod: "1", label: "TC Kimlik" };
  }
  if (tc.length === 10) return { kod: "2", label: "Vergi No" };
  return { kod: "2", label: "Bilinmeyen" };
}

// Plaka parse
function parsePlaka(plaka) {
  if (!plaka) return { ilKodu: "", no: "", raw: "" };
  let p = plaka.trim().toUpperCase().replace(/\s+/g, " ");
  const ilMatch = p.match(/^\d+/);
  const ilKodu = ilMatch ? "0" + ilMatch[0] : "";
  let no = ilKodu
    ? p.substring(ilMatch[0].length).replace(/\s+/g, "").trim()
    : p.replace(/\s+/g, "").trim();
  return { ilKodu, no, raw: p };
}

// Modal'ı aç ve verileri göster
function openTramerSorguModal(result) {
  _cachedDoganiumResult = result;
  const kimlik = getKimlikTipi(result.tc);
  const plaka = parsePlaka(result.plaka);

  // --- VERİ KARTLARI ---
  const dataCards = document.getElementById("dgn-data-cards");
  const fields = [
    {
      label: kimlik.label,
      value: result.tc,
      highlight: true,
      icon: "fa-id-card",
    },
    { label: "Plaka", value: result.plaka, highlight: true, icon: "fa-car" },
    { label: "Ad Soyad", value: result.adSoyad, icon: "fa-user" },
    { label: "Doğum Tarihi", value: result.dogumT, icon: "fa-calendar" },
    { label: "Tescil Belge No", value: result.belgeNo, icon: "fa-file-lines" },
    { label: "Şasi No", value: result.sasiNo, icon: "fa-barcode" },
    { label: "Motor No", value: result.motorNo, icon: "fa-gears" },
    {
      label: "Marka / Model",
      value: [result.marka, result.model].filter(Boolean).join(" — ") || "",
      icon: "fa-car-side",
    },
    { label: "Araç Yılı", value: result.aracYil, icon: "fa-calendar-check" },
    { label: "Yakıt Tipi", value: result.yakitTip, icon: "fa-gas-pump" },
  ];

  dataCards.innerHTML = fields
    .map((f) => {
      const val = f.value ? f.value.trim() : "";
      return `<div class="data-card ${f.highlight && val ? "highlight" : ""}">
                    <div class="data-label"><i class="fa-solid ${f.icon} me-1"></i>${f.label}</div>
                    <div class="data-value ${!val ? "empty" : ""}">${val || "—"}</div>
                </div>`;
    })
    .join("");

  // --- SORGU KARTLARI ---
  const hasTc = !!result.tc;
  const hasPlaka = !!result.plaka;
  const hasSasi = !!(result.sasiNo && result.sasiNo.trim());
  const hasMotor = !!(result.motorNo && result.motorNo.trim());
  const hasBelge = !!(result.belgeNo && result.belgeNo.trim());

  const queryTypes = [
    {
      id: "kimlik",
      section: 2,
      icon: "bg-kimlik",
      faIcon: "fa-id-card",
      title: "Sigortalı Kimlik Bilgileri ile",
      desc: `${kimlik.label}: ${result.tc || "—"}`,
      tags: [kimlik.label],
      enabled: hasTc,
      missingTag: !hasTc ? "TC/VKN eksik" : null,
    },
    {
      id: "plaka-kimlik",
      section: 4,
      icon: "bg-plaka",
      faIcon: "fa-car",
      title: "Plaka + Sigortalı Kimlik ile",
      desc: `${plaka.raw || "—"} + ${kimlik.label}`,
      tags: ["Plaka", kimlik.label],
      enabled: hasTc && hasPlaka,
      missingTag: !hasPlaka ? "Plaka eksik" : !hasTc ? "Kimlik eksik" : null,
    },
    {
      id: "sasi-kimlik",
      section: 5,
      icon: "bg-sasi",
      faIcon: "fa-barcode",
      title: "Şasi No + Sigortalı Kimlik ile",
      desc: `${result.sasiNo || "—"} + ${kimlik.label}`,
      tags: ["Şasi No", kimlik.label],
      enabled: hasTc && hasSasi,
      missingTag: !hasSasi ? "Şasi No eksik" : !hasTc ? "Kimlik eksik" : null,
    },
    {
      id: "motor-kimlik",
      section: 6,
      icon: "bg-motor",
      faIcon: "fa-gears",
      title: "Motor No + Sigortalı Kimlik ile",
      desc: `${result.motorNo || "—"} + ${kimlik.label}`,
      tags: ["Motor No", kimlik.label],
      enabled: hasTc && hasMotor,
      missingTag: !hasMotor ? "Motor No eksik" : !hasTc ? "Kimlik eksik" : null,
    },
    {
      id: "plaka-only",
      section: 8,
      icon: "bg-plaka",
      faIcon: "fa-car",
      title: "Sadece Plaka ile",
      desc: `${plaka.raw || "—"}`,
      tags: ["Plaka"],
      enabled: hasPlaka,
      missingTag: !hasPlaka ? "Plaka eksik" : null,
    },
    {
      id: "sasi-only",
      section: 9,
      icon: "bg-sasi",
      faIcon: "fa-barcode",
      title: "Sadece Şasi No ile",
      desc: `${result.sasiNo || "—"}`,
      tags: ["Şasi No"],
      enabled: hasSasi,
      missingTag: !hasSasi ? "Şasi No eksik" : null,
    },
    {
      id: "motor-only",
      section: 10,
      icon: "bg-motor",
      faIcon: "fa-gears",
      title: "Sadece Motor No ile",
      desc: `${result.motorNo || "—"}`,
      tags: ["Motor No"],
      enabled: hasMotor,
      missingTag: !hasMotor ? "Motor No eksik" : null,
    },
    {
      id: "tescil-kimlik",
      section: 16,
      icon: "bg-tescil",
      faIcon: "fa-file-lines",
      title: "Tescil No + Sigortalı Kimlik ile",
      desc: `${result.belgeNo || "—"} + ${kimlik.label}`,
      tags: ["Tescil No", kimlik.label],
      enabled: hasTc && hasBelge,
      missingTag: !hasBelge
        ? "Tescil No eksik"
        : !hasTc
          ? "Kimlik eksik"
          : null,
    },
  ];

  const grid = document.getElementById("query-flow-grid");
  grid.innerHTML = queryTypes
    .map((q) => {
      const disabledCls = q.enabled ? "" : "disabled";
      const tagsHtml =
        q.tags.map((t) => `<span class="qc-tag">${t}</span>`).join("") +
        (q.missingTag
          ? `<span class="qc-tag missing"><i class="fa-solid fa-triangle-exclamation me-1"></i>${q.missingTag}</span>`
          : "");

      return `<div class="query-card ${disabledCls}" onclick="${q.enabled ? `executeTramerQuery(${q.section})` : ""}">
                    <span class="section-badge">S${q.section}</span>
                    <div class="qc-icon ${q.icon}"><i class="fa-solid ${q.faIcon}"></i></div>
                    <div class="qc-content">
                        <div class="qc-title">${q.title}</div>
                        <div class="qc-desc">${q.desc}</div>
                        <div class="qc-tags">${tagsHtml}</div>
                    </div>
                    <div class="qc-arrow"><i class="fa-solid fa-chevron-right"></i></div>
                </div>`;
    })
    .join("");

  document.getElementById("tramer-sorgu-modal").classList.add("show");
}

function closeTramerSorguModal() {
  document.getElementById("tramer-sorgu-modal").classList.remove("show");
}

// ---- GENERIC TRAMER QUERY EXECUTOR ----
function executeTramerQuery(section) {
  closeTramerSorguModal();
  const result = _cachedDoganiumResult;
  if (!result) return;

  // Open a new Tramer tab for this query so it doesn't disturb user's active tab
  let wv = getActiveWebview();
  if (!wv) {
    wv = createNewTramerTab(
      "https://online.sbm.org.tr/ovm-police/police/sorgu.sbm",
    );
  }
  if (!wv) {
    alert("Tramer sekmesi bulunamadı veya açılamadı.");
    return;
  }

  const tc = result.tc.trim();
  const kimlik = getKimlikTipi(tc);
  const plaka = parsePlaka(result.plaka);
  const sasiNo = (result.sasiNo || "").trim();
  const motorNo = (result.motorNo || "").trim();
  const belgeNo = (result.belgeNo || "").trim();

  showLoading("Tramer sorgu sayfası açılıyor...");
  wv.setAttribute(
    "src",
    "https://online.sbm.org.tr/ovm-police/police/sorgu.sbm",
  );

  let loadTimeout = setTimeout(() => {
    hideLoading();
    wv.removeEventListener("did-stop-loading", onLoad);
    alert(
      "Tramer sayfası zaman aşımına uğradı. Lütfen giriş yaptığınızdan emin olun.",
    );
  }, 15000);

  const onLoad = async () => {
    wv.removeEventListener("did-stop-loading", onLoad);
    clearTimeout(loadTimeout);

    const currentUrl = wv.getURL() || "";
    if (currentUrl.includes("home.sbm") || currentUrl.includes("login")) {
      hideLoading();
      console.warn("Oturum yok: otomatik giriş deneniyor...");
      try {
        await runTramerLogin();
      } catch (e) {
        console.error("Otomatik giriş denemesi başarısız:", e);
      }
      setTimeout(() => {
        executeTramerQuery(section);
      }, 5000);
      return;
    }

    hideLoading();
    showLoading("Tramer Poliçe Sorgusu gönderiliyor...");

    // Tüm form alanlarını varsayılan olarak boş tanımlayalım (Yetki hatasını engellemek için)
    let formData = {
      konuKodu: "",
      sirketKodu: "",
      acenteNo: "",
      policeNo: "",
      yenilemeNo: "",
      tarafKimlikTipi: "",
      tarafKimlikNo: "",
      plakaIlKoduForSigortaliKimlik: "",
      plakaNoForSigortaliKimlik: "",
      sigortaliKimlikTipiForPlaka: "",
      sigortaliKimlikNoForPlaka: "",
      sasiNoForSigortaliKimlik: "",
      sigortaliKimlikTipiForSasiNo: "",
      sigortaliKimlikNoForSasiNo: "",
      motorNoForSigortaliKimlik: "",
      sigortaliKimlikTipiForMotorNo: "",
      sigortaliKimlikNoForMotorNo: "",
      plakaIlKodu: "",
      plakaNo: "",
      selectedSection: section.toString(),
      sasiNo: "",
      motorNo: "",
      tescilNoForTku: "",
      sigortaliKimlikTipiForTku: "",
      sigortaliKimlikNoForTku: "",
      oncekiSirketKodu: "",
      oncekiAcenteNo: "",
      oncekiPoliceNo: "",
      oncekiYenilemeNo: "",
      "g-recaptcha-response": "",
    };

    // Section'a göre gerekli alanları doldur
    switch (section) {
      case 2: // Kimlik ile
        formData.tarafKimlikTipi = kimlik.kod;
        formData.tarafKimlikNo = tc;
        break;
      case 4: // Plaka + Kimlik
        formData.plakaIlKoduForSigortaliKimlik = plaka.ilKodu;
        formData.plakaNoForSigortaliKimlik = plaka.no;
        formData.sigortaliKimlikTipiForPlaka = kimlik.kod;
        formData.sigortaliKimlikNoForPlaka = tc;
        break;
      case 5: // Şasi + Kimlik
        formData.sasiNoForSigortaliKimlik = sasiNo;
        formData.sigortaliKimlikTipiForSasiNo = kimlik.kod;
        formData.sigortaliKimlikNoForSasiNo = tc;
        break;
      case 6: // Motor + Kimlik
        formData.motorNoForSigortaliKimlik = motorNo;
        formData.sigortaliKimlikTipiForMotorNo = kimlik.kod;
        formData.sigortaliKimlikNoForMotorNo = tc;
        break;
      case 8: // Plaka only
        formData.plakaIlKodu = plaka.ilKodu;
        formData.plakaNo = plaka.no;
        break;
      case 9: // Şasi only
        formData.sasiNo = sasiNo;
        break;
      case 10: // Motor only
        formData.motorNo = motorNo;
        break;
      case 16: // Tescil + Kimlik
        formData.tescilNoForTku = belgeNo;
        formData.sigortaliKimlikTipiForTku = kimlik.kod;
        formData.sigortaliKimlikNoForTku = tc;
        break;
      default:
        hideLoading();
        alert("Bilinmeyen sorgu tipi: " + section);
        return;
    }

    const submitScript = `
                    (function() {
                        try {
                            var csrfEl = document.querySelector('input[name="_csrf"]') || document.querySelector('meta[name="_csrf"]');
                            var csrfToken = csrfEl ? (csrfEl.value || csrfEl.content) : '';

                            var form = document.createElement('form');
                            form.method = 'POST';
                            form.action = 'https://online.sbm.org.tr/ovm-police/police/list.sbm';

                            var dataObj = ${JSON.stringify(formData)};
                            dataObj["_csrf"] = csrfToken || '';

                            for (var key in dataObj) {
                                if (dataObj.hasOwnProperty(key)) {
                                    var input = document.createElement('input');
                                    input.type = 'hidden';
                                    input.name = key;
                                    input.value = dataObj[key];
                                    form.appendChild(input);
                                }
                            }

                            document.body.appendChild(form);
                            form.submit();
                            return 'OK';
                        } catch(e) {
                            return 'ERROR: ' + e.message;
                        }
                    })()
                `;

    wv.executeJavaScript(submitScript).catch((err) => {
      console.error(
        "executeJavaScript hatası (beklenen - sayfa yönlendi):",
        err,
      );
    });

    setTimeout(() => {
      hideLoading();
    }, 500);
  };

  wv.addEventListener("did-stop-loading", onLoad);
}

// ---- DOĞANIUM → TRAMER SORGULA (Modal Aç veya Doğrudan Sorgu) ----
async function runDoganiumTramerSorgusu() {
  const result = await fetchDoganiumDataRaw();
  if (!result) return;

  // Varsayılan sorgu yöntemi ayarlıysa modal atla
  try {
    const settings = await ipcRenderer.invoke("get-tramer-settings");
    const defaultMethod = settings && settings.defaultQueryMethod;
    if (defaultMethod && defaultMethod !== "") {
      // Sorgu tipi section ID'si integer bekleniyor
      const sectionId = parseInt(defaultMethod, 10);
      if (!isNaN(sectionId)) {
        _cachedDoganiumResult = result;
        executeTramerQuery(sectionId);
        return;
      }
    }
  } catch (e) {
    console.error("defaultQueryMethod okuma hatası:", e);
  }

  openTramerSorguModal(result);
}

// ---- DOĞANIUM → TRAMER SORGULA (Her zaman Modal — Varsayılan yöntemi bypass eder) ----
async function runDoganiumTramerSorgusuModal() {
  const result = await fetchDoganiumDataRaw();
  if (!result) return;
  // defaultQueryMethod ayarı ne olursa olsun her zaman modal açar
  openTramerSorguModal(result);
}

// ---- GENERIC PLATFORM SORGUSU FLOW (YENİ AKIŞ) ----
async function runPlatformSorgusuFlow(isPotus) {
  // 1. Hemen yeni bir sekme aç (Standart SBM ana sayfasına yönlendirir, oturum korunur)
  let wv = createNewTramerTab();
  if (!wv) {
    alert("Tramer sekmesi bulunamadı veya açılamadı.");
    return;
  }

  const newTab = tramerTabs.find((t) => t.webviewId === wv.id);

  let result = null;
  try {
    if (isPotus) {
      result = await fetchPotusDataRaw();
    } else {
      result = await fetchDoganiumDataRaw();
    }
  } catch (err) {
    console.error("Platform sorgu veri okuma hatası:", err);
  }

  // Veri okuma başarısız olursa sekmeyi kapat
  if (!result) {
    if (newTab) {
      closeTramerTab(newTab.id);
    }
    return;
  }

  // 2. Doğum tarihi, marka, model gibi bilgileri barındıran onay penceresi
  const sourceName = isPotus ? "Potus'tan" : "Doğanium'dan";
  const confirmMsg =
    `${sourceName} Okunan Veriler:\n\n` +
    `TC/Vergi No : ${result.tc}\n` +
    `Plaka       : ${result.plaka}\n` +
    `Belge Seri  : ${result.belgeNo || "—"}\n` +
    `Doğum Tarihi: ${result.dogumT || "—"}\n` +
    `Araç Yılı   : ${result.aracYil || "—"}\n` +
    `Marka       : ${result.marka || "—"}\n` +
    `Model       : ${result.model || "—"}\n` +
    `Ad Soyad    : ${result.adSoyad || "—"}\n` +
    `─────────────────────────\n` +
    `Sınıf       : ${result.activeClass || "—"}\n` +
    `Kontrol Sayı: ${result.controlCount || 0}\n\n` +
    `Platform sorgusu başlatılsın mı?`;

  if (!confirm(confirmMsg)) {
    // İptal edilirse sekmeyi kapat
    if (newTab) {
      closeTramerTab(newTab.id);
    }
    return;
  }

  // 3. Kullanıcı onaylarsa sorguyu bu yeni sekmede başlat
  runPlatformSorgusuInternal(result, wv);
}

async function runDoganiumPlatformSorgusu() {
  await runPlatformSorgusuFlow(false);
}

// ---- POTUS → TRAMER SORGULA (Modal Aç veya Doğrudan Sorgu) ----
async function runPotusTramerSorgusu() {
  const result = await fetchPotusDataRaw();
  if (!result) return;

  try {
    const settings = await ipcRenderer.invoke("get-tramer-settings");
    const defaultMethod = settings && settings.defaultQueryMethod;
    if (defaultMethod && defaultMethod !== "") {
      const sectionId = parseInt(defaultMethod, 10);
      if (!isNaN(sectionId)) {
        _cachedDoganiumResult = result;
        executeTramerQuery(sectionId);
        return;
      }
    }
  } catch (e) {
    console.error("defaultQueryMethod okuma hatası (Potus):", e);
  }

  openTramerSorguModal(result);
}

// ---- POTUS → TRAMER SORGULA (Her zaman Modal — Varsayılan yöntemi bypass eder) ----
async function runPotusTramerSorgusuModal() {
  const result = await fetchPotusDataRaw();
  if (!result) return;
  openTramerSorguModal(result);
}

async function runPotusPlatformSorgusu() {
  await runPlatformSorgusuFlow(true);
}

// ---- GENERIC PLATFORM SORGUSU INTERNAL ----
function runPlatformSorgusuInternal(result, wv) {
  const dgnTCkimlik = result.tc.trim();
  const plaka = parsePlaka(result.plaka);
  const kimlik = getKimlikTipi(dgnTCkimlik);

  if (!wv) {
    alert("Tramer sekmesi bulunamadı veya açılamadı.");
    return;
  }

  // Plaka bilgisini yeni açılan sekmeye bağla (böylece did-stop-loading event'inde URL'i kaydedebilelim)
  const newTab = tramerTabs.find((t) => t.webviewId === wv.id);
  if (newTab) {
    newTab.pendingPlatformPlaka = result.plaka;
    newTab.pendingPlatformTime = new Date().toISOString();
  }

  let belgeSeriKod = "";
  let belgeSeriNo = "";
  if (result.belgeNo) {
    belgeSeriKod = result.belgeNo.replace(/[^A-Za-z]/g, "");
    belgeSeriNo = result.belgeNo.replace(/[^0-9]/g, "");
  }

  const dogumT = (result.dogumT || "").replace(/\./g, "/");
  const fallbackMarkaKodu = result.marka ? result.marka.substring(0, 3) : "";
  const fallbackTipKodu = result.model ? result.model.split("-")[0].trim() : "";
  const fallbackAracGrupKodu = result.kullanimCinsi
    ? result.kullanimCinsi.substring(0, 2)
    : "";

  showLoading("Platform sorgu sayfası açılıyor...");

  // Mevcut sekmede sorgu sayfasına git (CSRF token bu sayfadan alınacak)
  wv.setAttribute(
    "src",
    "https://online.sbm.org.tr/trm-teklif/teklif/platform/sorgu.sbm",
  );

  let loadTimeout = setTimeout(() => {
    hideLoading();
    wv.removeEventListener("did-stop-loading", onPlatformPageLoad);
    alert(
      "Platform sayfası zaman aşımına uğradı. Lütfen Tramer sistemine giriş yaptığınızdan emin olun.",
    );
  }, 15000);

  const onPlatformPageLoad = () => {
    const currentUrl = wv.getURL() || "";

    // SBM platform sorgu formu başarıyla yüklendiğinde otomatik doldurup gönderiyoruz
    if (currentUrl.includes("teklif/platform/sorgu.sbm")) {
      wv.removeEventListener("did-stop-loading", onPlatformPageLoad);
      clearTimeout(loadTimeout);

      hideLoading();
      showLoading("Platform Sorgusu gönderiliyor...");

      const submitScript = `
                    (async function() {
                        try {
                            var rawMarka = ${JSON.stringify(result.marka || "")};
                            var rawModel = ${JSON.stringify(result.model || "")};
                            var rawKullanim = ${JSON.stringify(result.kullanimCinsi || "")};
                            var rawAracKodu = ${JSON.stringify(result.aracKodu || "")};

                            function normalizeString(str) {
                                if (!str) return "";
                                return str.toUpperCase()
                                    .replace(/İ/g, "I")
                                    .replace(/ı/g, "I")
                                    .replace(/Ğ/g, "G")
                                    .replace(/ğ/g, "G")
                                    .replace(/Ü/g, "U")
                                    .replace(/ü/g, "U")
                                    .replace(/Ş/g, "S")
                                    .replace(/ş/g, "S")
                                    .replace(/Ö/g, "O")
                                    .replace(/ö/g, "O")
                                    .replace(/Ç/g, "C")
                                    .replace(/ç/g, "C")
                                    .trim();
                            }

                            function getMatchScore(optText, targetText) {
                                var optNorm = normalizeString(optText);
                                var targetNorm = normalizeString(targetText);
                                
                                if (optNorm === targetNorm) return 10000;
                                
                                var optTokens = optNorm.split(/[\\s\\-]+/);
                                var targetTokens = targetNorm.split(/[\\s\\-]+/);
                                var score = 0;
                                for (var i = 0; i < optTokens.length; i++) {
                                    var oToken = optTokens[i];
                                    if (!oToken) continue;
                                    if (targetTokens.indexOf(oToken) !== -1) {
                                        score += 100;
                                    } else {
                                        for (var j = 0; j < targetTokens.length; j++) {
                                            if (targetTokens[j] && (targetTokens[j].indexOf(oToken) !== -1 || oToken.indexOf(targetTokens[j]) !== -1)) {
                                                score += 50;
                                                break;
                                            }
                                        }
                                    }
                                }
                                score -= Math.abs(optTokens.length - targetTokens.length) * 10;
                                return score;
                            }

                            // 1. Resolve Marka Kodu
                            var markaKodu = "";
                            if (rawAracKodu && rawAracKodu.length >= 4 && !isNaN(rawAracKodu)) {
                                markaKodu = rawAracKodu.substring(0, 3);
                            } else {
                                var markaMatch = rawMarka.match(/^(\\d+)\\s*-\\s*(.*)$/);
                                if (markaMatch) {
                                    markaKodu = markaMatch[1];
                                } else {
                                    var markaSelect = document.getElementById("markaKodu");
                                    if (markaSelect) {
                                        var bestMarkaOpt = null;
                                        var maxMarkaScore = -9999;
                                        for (var i = 0; i < markaSelect.options.length; i++) {
                                            var opt = markaSelect.options[i];
                                            if (!opt.value) continue;
                                            var score = getMatchScore(opt.text, rawMarka);
                                            if (score > maxMarkaScore) {
                                                maxMarkaScore = score;
                                                bestMarkaOpt = opt;
                                            }
                                        }
                                        if (bestMarkaOpt) {
                                            markaKodu = bestMarkaOpt.value;
                                        }
                                    }
                                }
                            }

                            // 2. Resolve Arac Grup Kodu
                            var aracGrupKodu = "";
                            var kullanimMatch = rawKullanim.match(/^(\\d+)\\s*-\\s*(.*)$/);
                            if (kullanimMatch) {
                                aracGrupKodu = kullanimMatch[1];
                            } else {
                                var grupSelect = document.getElementById("aracGrupKodu");
                                if (grupSelect) {
                                    var bestGrupOpt = null;
                                    var maxGrupScore = -9999;
                                    for (var i = 0; i < grupSelect.options.length; i++) {
                                        var opt = grupSelect.options[i];
                                        if (!opt.value) continue;
                                        var score = getMatchScore(opt.text, rawKullanim);
                                        if (score > maxGrupScore) {
                                            maxGrupScore = score;
                                            bestGrupOpt = opt;
                                        }
                                    }
                                    if (bestGrupOpt) {
                                        aracGrupKodu = bestGrupOpt.value;
                                    }
                                }
                            }

                            // 3. Resolve Tip Kodu
                            var tipKodu = "";
                            if (rawAracKodu && rawAracKodu.length >= 4 && !isNaN(rawAracKodu)) {
                                tipKodu = rawAracKodu.substring(3);
                            } else {
                                var modelMatch = rawModel.match(/^(\\d+)\\s*-\\s*(.*)$/);
                                if (modelMatch) {
                                    tipKodu = modelMatch[1];
                                } else if (markaKodu) {
                                    var markaSelect = document.getElementById("markaKodu");
                                    if (markaSelect) {
                                        markaSelect.value = markaKodu;
                                        var evt = document.createEvent("HTMLEvents");
                                        evt.initEvent("change", true, true);
                                        markaSelect.dispatchEvent(evt);

                                        var tipSelect = document.getElementById("tipKodu");
                                        if (tipSelect) {
                                            var start = Date.now();
                                            while (tipSelect.options.length <= 1 && (Date.now() - start) < 5000) {
                                                await new Promise(resolve => setTimeout(resolve, 100));
                                            }

                                            var bestTipOpt = null;
                                            var maxTipScore = -9999;
                                            for (var i = 0; i < tipSelect.options.length; i++) {
                                                var opt = tipSelect.options[i];
                                                if (!opt.value) continue;
                                                var score = getMatchScore(opt.text, rawModel);
                                                if (score > maxTipScore) {
                                                    maxTipScore = score;
                                                    bestTipOpt = opt;
                                                }
                                            }
                                            if (bestTipOpt) {
                                                tipKodu = bestTipOpt.value;
                                            }
                                        }
                                    }
                                }
                            }

                            if (!markaKodu) markaKodu = "${fallbackMarkaKodu}";
                            if (!tipKodu) tipKodu = "${fallbackTipKodu}";
                            if (!aracGrupKodu) aracGrupKodu = "${fallbackAracGrupKodu}";

                            var csrfEl = document.querySelector('input[name="_csrf"]') || document.querySelector('meta[name="_csrf"]');
                            var csrfToken = csrfEl ? (csrfEl.value || csrfEl.content) : '';

                            var form = document.createElement('form');
                            form.method = 'POST';
                            form.action = 'https://online.sbm.org.tr/trm-teklif/teklif/platform/list.sbm';

                            var formData = {
                                "kimlikTipi": "${kimlik.kod}",
                                "kimlikNo": "${dgnTCkimlik}",
                                "dogumTarihi": "${dogumT}",
                                "plakaDurumu": "VAR",
                                "markaKodu": markaKodu,
                                "tipKodu": tipKodu,
                                "aracGrupKodu": aracGrupKodu,
                                "_csrf": csrfToken,
                                "plakaNo": "${plaka.no}",
                                "tescilBelgeSeriKod": "${belgeSeriKod}",
                                "tescilBelgeSeriNo": "${belgeSeriNo}",
                                "plakaIlKodu": "${plaka.ilKodu}"
                            };

                            for (var key in formData) {
                                if (formData.hasOwnProperty(key)) {
                                    var input = document.createElement('input');
                                    input.type = 'hidden';
                                    input.name = key;
                                    input.value = formData[key];
                                    form.appendChild(input);
                                }
                            }

                            document.body.appendChild(form);
                            form.submit();
                            return 'OK';
                        } catch(e) {
                            return 'ERROR: ' + e.message;
                        }
                    })()
                `;

      wv.executeJavaScript(submitScript).catch((err) => {
        console.error(
          "executeJavaScript hatası (beklenen - sayfa yönlendi):",
          err,
        );
      });
      setTimeout(() => {
        hideLoading();
      }, 500);
      return;
    }

    // Eğer oturum açılmamışsa veya oturum düşmüşse giriş sayfasına yönlendirir
    if (currentUrl.includes("login") || currentUrl.includes("twoFactorAuthenticator")) {
      wv.removeEventListener("did-stop-loading", onPlatformPageLoad);
      clearTimeout(loadTimeout);
      hideLoading();
      alert(
        'Tramer sistemine giriş yapmanız gerekiyor. Önce "Tramer Giriş" butonunu kullanın.',
      );
      return;
    }

    // Bunun dışındaki URL değişimlerini (örneğin ilk açılan home.sbm yüklenmesini) dikkate almayıp bekliyoruz.
  };

  wv.addEventListener("did-stop-loading", onPlatformPageLoad);
}

async function runSonrakiAraciSorgula() {
  const wv = getActiveWebview();
  if (!wv) {
    alert("Tramer sekmesi bulunamadı.");
    return;
  }

  const result = await wv.executeJavaScript(
    `
                (function() {
                    var selectedRow = document.querySelector('tr.odd.selected, tr.even.selected, tr.selected');
                    if (!selectedRow) {
                        return { error: 'noRow' };
                    }
                    var tds = selectedRow.querySelectorAll('td');
                    if (tds.length < 4) {
                        return { error: 'noCells' };
                    }
                    return {
                        sirketKodu: (tds[0].innerText || '').trim().split(' - ')[0],
                        acenteNo: (tds[1].innerText || '').trim().split(' - ')[0],
                        policeNo: (tds[2].innerText || '').trim(),
                        yenilemeNo: (tds[3].innerText || '').trim()
                    };
                })();
            `,
    true,
  );

  if (!result || result.error) {
    alert("Sorgu sonuçlarından satır seçimi yapınız.");
    return;
  }

  if (!result.sirketKodu || !result.policeNo) {
    alert("Seçili satırdan gerekli bilgiler alınamadı.");
    return;
  }

  pendingSonrakiAraciQueryData = {
    konuKodu: "",
    sirketKodu: "",
    acenteNo: "",
    policeNo: "",
    yenilemeNo: "",
    tarafKimlikTipi: "",
    tarafKimlikNo: "",
    plakaIlKoduForSigortaliKimlik: "",
    plakaNoForSigortaliKimlik: "",
    sigortaliKimlikTipiForPlaka: "",
    sigortaliKimlikNoForPlaka: "",
    sasiNoForSigortaliKimlik: "",
    sigortaliKimlikTipiForSasiNo: "",
    sigortaliKimlikNoForSasiNo: "",
    motorNoForSigortaliKimlik: "",
    sigortaliKimlikTipiForMotorNo: "",
    sigortaliKimlikNoForMotorNo: "",
    plakaIlKodu: "",
    plakaNo: "",
    sasiNo: "",
    motorNo: "",
    tescilNoForTku: "",
    sigortaliKimlikTipiForTku: "",
    sigortaliKimlikNoForTku: "",
    selectedSection: "17",
    oncekiSirketKodu: result.sirketKodu,
    oncekiAcenteNo: result.acenteNo,
    oncekiPoliceNo: result.policeNo,
    oncekiYenilemeNo: result.yenilemeNo,
    "g-recaptcha-response": "",
  };

  showLoading("Sonraki aracı sorgulama sayfası açılıyor...");
  wv.setAttribute(
    "src",
    "https://online.sbm.org.tr/ovm-police/police/sorgu.sbm",
  );

  let loadTimeout = setTimeout(() => {
    hideLoading();
    wv.removeEventListener("did-stop-loading", onLoad);
    pendingSonrakiAraciQueryData = null;
    alert("Tramer sorgu sayfası yüklenemedi. Lütfen tekrar deneyin.");
  }, 15000);

  const onLoad = async () => {
    wv.removeEventListener("did-stop-loading", onLoad);
    clearTimeout(loadTimeout);

    const currentUrl = wv.getURL() || "";
    if (currentUrl.includes("home.sbm") || currentUrl.includes("login")) {
      hideLoading();
      pendingSonrakiAraciQueryData = null;
      alert(
        'Tramer sistemine giriş yapmanız gerekiyor. Önce "Tramer Giriş" butonunu kullanın.',
      );
      return;
    }

    if (!pendingSonrakiAraciQueryData) {
      hideLoading();
      return;
    }

    const submitScript = `
                    (function() {
                        try {
                            var csrfEl = document.querySelector('input[name="_csrf"]') || document.querySelector('meta[name="_csrf"]');
                            var csrfToken = csrfEl ? (csrfEl.value || csrfEl.content) : '';
                            var form = document.createElement('form');
                            form.method = 'POST';
                            form.action = 'https://online.sbm.org.tr/ovm-police/police/list.sbm';

                            var dataObj = ${JSON.stringify(pendingSonrakiAraciQueryData)};
                            dataObj["_csrf"] = csrfToken || '';

                            for (var key in dataObj) {
                                if (dataObj.hasOwnProperty(key)) {
                                    var input = document.createElement('input');
                                    input.type = 'hidden';
                                    input.name = key;
                                    input.value = dataObj[key];
                                    form.appendChild(input);
                                }
                            }

                            document.body.appendChild(form);
                            form.submit();
                            return 'OK';
                        } catch (e) {
                            return 'ERROR: ' + e.message;
                        }
                    })();
                `;

    const nextLoadHandler = () => {
      wv.removeEventListener("did-stop-loading", nextLoadHandler);
      hideLoading();
    };
    wv.addEventListener("did-stop-loading", nextLoadHandler);

    wv.executeJavaScript(submitScript).catch((err) => {
      console.error("Sonraki aracı sorgu form submit hatası:", err);
      hideLoading();
    });
    pendingSonrakiAraciQueryData = null;
  };

  wv.addEventListener("did-stop-loading", onLoad);
}

// Tray üzerinden gelen tetiklemeleri dinle
if (ipcRenderer && ipcRenderer.on) {
  ipcRenderer.on("tray-doganium-tramer", async () => {
    try {
      switchView("tramer");
      setTimeout(() => {
        runDoganiumTramerSorgusu();
      }, 300);
    } catch (e) {
      console.error("tray-doganium-tramer handler error:", e);
    }
  });

  ipcRenderer.on("tray-doganium-platform", async () => {
    try {
      switchView("tramer");
      setTimeout(() => {
        runDoganiumPlatformSorgusu();
      }, 300);
    } catch (e) {
      console.error("tray-doganium-platform handler error:", e);
    }
  });

  // POTUS tray event listeners
  ipcRenderer.on("tray-potus-tramer", async () => {
    try {
      switchView("tramer");
      setTimeout(() => {
        runPotusTramerSorgusu();
      }, 300);
    } catch (e) {
      console.error("tray-potus-tramer handler error:", e);
    }
  });

  ipcRenderer.on("tray-potus-platform", async () => {
    try {
      switchView("tramer");
      setTimeout(() => {
        runPotusPlatformSorgusu();
      }, 300);
    } catch (e) {
      console.error("tray-potus-platform handler error:", e);
    }
  });

  // Sidebar'daki "Tramer Sorgusu Başlat" butonundan gelen sinyal
  ipcRenderer.on("run-tramer-sorgu-from-sidebar", async () => {
    try {
      switchView("tramer");
      setTimeout(async () => {
        try {
          const settings = await ipcRenderer.invoke("get-user-settings");
          const isShop = settings && settings.mainAgency && settings.mainAgency.includes("Sigorta Shop");
          if (isShop) {
            runPotusTramerSorgusu();
          } else {
            runDoganiumTramerSorgusu();
          }
        } catch (e) {
          console.error("Sidebar trigger process error:", e);
        }
      }, 300);
    } catch (e) {
      console.error("run-tramer-sorgu-from-sidebar handler error:", e);
    }
  });

  // Sidebar büyüteç butonu: Her zaman sorgu yöntemi seçim modal'ını açar
  ipcRenderer.on("run-tramer-sorgu-modal-from-sidebar", async () => {
    try {
      switchView("tramer");
      setTimeout(async () => {
        try {
          const settings = await ipcRenderer.invoke("get-user-settings");
          const isShop = settings && settings.mainAgency && settings.mainAgency.includes("Sigorta Shop");
          const result = isShop ? await fetchPotusDataRaw() : await fetchDoganiumDataRaw();
          if (!result) return;
          openTramerSorguModal(result);
        } catch (e) {
          console.error("Modal-from-sidebar fetch error:", e);
        }
      }, 300);
    } catch (e) {
      console.error("run-tramer-sorgu-modal-from-sidebar handler error:", e);
    }
  });

  // Sidebar Platform Sorgu butonu dinleyicisi
  ipcRenderer.on("run-platform-sorgu-from-sidebar", async () => {
    try {
      switchView("tramer");
      setTimeout(async () => {
        try {
          const settings = await ipcRenderer.invoke("get-user-settings");
          const isShop = settings && settings.mainAgency && settings.mainAgency.includes("Sigorta Shop");
          if (isShop) {
            runPotusPlatformSorgusu();
          } else {
            runDoganiumPlatformSorgusu();
          }
        } catch (e) {
          console.error("Sidebar Platform query trigger error:", e);
        }
      }, 300);
    } catch (e) {
      console.error("run-platform-sorgu-from-sidebar handler error:", e);
    }
  });

  // SBM Platform Sorgusu listesi guncellendiginde tetiklenir
  ipcRenderer.on("platform-queries-updated", () => {
    renderPlatformQueriesList();
  });

  ipcRenderer.on("super-admin-settings-changed", (event, sas) => {
    window.superAdminSettings = sas;
    const toggle = document.getElementById("super-admin-show-all-agencies");
    if (toggle) toggle.checked = !!(sas && sas.showAllAgencies);
    
    const agencyVal = document.getElementById("user-agency") ? document.getElementById("user-agency").value : "";
    checkAgencyForAdaPbs(agencyVal || "Acente Seçiniz");
    
    // Refresh status check immediately
    startQuickAppStatusCheck();
  });
}

// SBM Platform Sorgusu Dropdown listesini gunceller
async function renderPlatformQueriesList() {
  const dropdownList = document.getElementById("platform-queries-list");
  if (!dropdownList) {
    console.log("renderPlatformQueriesList: dropdownList NOT found");
    return;
  }

  try {
    const queries = await ipcRenderer.invoke("get-platform-queries");
    console.log("renderPlatformQueriesList: queries =", JSON.stringify(queries));
    if (!queries || queries.length === 0) {
      dropdownList.innerHTML = '<li><a class="dropdown-item disabled text-white-50" href="#"><i class="fa-solid fa-triangle-exclamation me-1 text-warning"></i>Sorgu bulunamadı (Son 1 saat)</a></li>';
      return;
    }

    // Sort by timestamp descending (most recent first)
    queries.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

    dropdownList.innerHTML = queries
      .map((q) => {
        const date = new Date(q.timestamp);
        const hours = date.getHours().toString().padStart(2, '0');
        const minutes = date.getMinutes().toString().padStart(2, '0');
        const timeStr = `${hours}:${minutes}`;
        const safeUrl = q.url.replace(/"/g, '&quot;');
        return `<li><a class="dropdown-item" href="#" onclick="openPlatformQueryUrl('${safeUrl}', event)"><i class="fa-solid fa-car me-2 text-primary"></i><strong>${q.plaka}</strong> Platform Sorgusu (${timeStr})</a></li>`;
      })
      .join("");
  } catch (e) {
    console.error("renderPlatformQueriesList error:", e);
  }
}

window.openPlatformQueryUrl = function (url, event) {
  if (event) event.preventDefault();
  createNewTramerTab(url);
};

function toggleDarkMode() {
  const newTheme =
    document.documentElement.getAttribute("data-bs-theme") === "dark"
      ? "light"
      : "dark";
  document.documentElement.setAttribute("data-bs-theme", newTheme);

  // Persist preference in tramer settings
  (async () => {
    try {
      const settings = await ipcRenderer.invoke("get-tramer-settings");
      settings.darkMode = newTheme === "dark";
      await ipcRenderer.invoke("save-tramer-settings", settings);

      // Apply or remove dark mode to all existing tramer webviews
      tramerTabs.forEach(async (t) => {
        const wv = document.getElementById(t.webviewId);
        if (!wv) return;
        if (settings.darkMode) {
          // If extension was loaded at startup, prefer it (but we don't dynamically load it now)
          try {
            const mainState = await ipcRenderer.invoke(
              "get-tramer-extension-state",
            );
            if (mainState && mainState.id) {
              // Extension present — reload webview to let extension apply (do not inject app CSS)
              try {
                safeReloadWebview(wv, "toggleDarkMode-extension-present");
              } catch (e) {
                applyDarkToWebview(wv);
              }
              return;
            }
          } catch (e) {
            /* ignore */
          }
          // No extension loaded — inform user via sidebar notification (no blocking alert)
          try {
            const sidebarAlert = document.getElementById('sidebar-alert');
            if (sidebarAlert) {
              sidebarAlert.innerHTML = '<i class="fa-solid fa-circle-info me-1"></i>Dark Reader tam yüklenmedi. Tam destek için uygulamayı yeniden başlatın.';
              sidebarAlert.className = 'p-2 mt-auto';
              sidebarAlert.style.cssText = 'background: rgba(13,110,253,0.18); border-left: 3px solid #0d6efd; border-radius: 6px; color: #6ea8fe; padding: 8px 10px; font-size: 0.78em;';
              clearTimeout(sidebarAlert._hideTimer);
              sidebarAlert._hideTimer = setTimeout(() => {
                sidebarAlert.innerHTML = '';
                sidebarAlert.className = 'p-2 mt-auto';
                sidebarAlert.style.cssText = '';
              }, 8000);
            }
          } catch (e) { }
          applyDarkToWebview(wv);
        } else {
          removeDarkFromWebview(wv);
        }
      });

      // ADA PBS webview dark mode
      const adaPbsWv = document.getElementById("ada-pbs-webview");
      if (adaPbsWv) {
        if (settings.darkMode) applyDarkToWebview(adaPbsWv);
        else removeDarkFromWebview(adaPbsWv);
      }

      // ANK GROUP Potus — sync site's own dark mode switch
      setTimeout(() => {
        if (typeof window.__syncPotusDarkMode === "function") {
          window.__syncPotusDarkMode();
        }
      }, 400);

    } catch (e) {
      console.error("toggleDarkMode persistence error:", e);
    }
  })();
}

document.getElementById("sidebarCollapse").addEventListener("click", () => {
  document.getElementById("sidebar").classList.toggle("collapsed");
  document.getElementById("content-wrapper").classList.toggle("expanded");
});

// ==========================================
// KULLANICI AYARLARI VE ADA PBS MANTIKLARI
// ==========================================

// Custom SelectBox Logic
function toggleAgencyDropdown() {
  const dropdown = document.getElementById("mainAgencyDropdown");
  dropdown.classList.toggle("show");
  document.getElementById("mainAgencyIcon").classList.toggle("rotate-180");
}

function selectAgency(agencyName) {
  document.getElementById("mainAgencyText").innerText = agencyName;
  document.getElementById("user-agency").value = agencyName;
  toggleAgencyDropdown();
  checkAgencyForAdaPbs(agencyName);

  // Sigorta Shop seçilirse uyarı modalını göster
  if (agencyName && agencyName.includes("Sigorta Shop")) {
    const modal = document.getElementById("sigortaShopWarningModal");
    if (modal) {
      modal.style.display = "flex";
    }
  }
}

function checkAgencyForAdaPbs(agencyName) {
  let isTimurlar = agencyName && agencyName.includes("Timurlar Sigorta");
  let isShop = agencyName && agencyName.includes("Sigorta Shop");

  if (window.superAdminSettings && window.superAdminSettings.showAllAgencies) {
    isTimurlar = true;
    isShop = true;
  }

  const card = document.getElementById("adaPbsSettingsCard");
  const menu = document.getElementById("menu-ada-pbs");
  const winGroupMenu = document.getElementById("menu-win-group-request");
  const ankGroupMenu = document.getElementById("menu-ank-group-potus");
  const potusReconciliationSettingsMenu = document.getElementById("menu-potus-reconciliation-settings");
  
  if (card) card.style.display = isTimurlar ? "block" : "none";
  if (menu) menu.style.display = isTimurlar ? "block" : "none";
  if (winGroupMenu) winGroupMenu.style.display = isTimurlar ? "block" : "none";
  if (ankGroupMenu) ankGroupMenu.style.display = isShop ? "block" : "none";
  if (potusReconciliationSettingsMenu) potusReconciliationSettingsMenu.style.display = isShop ? "block" : "none";

  // Toggle Quick App Ayar Menüleri
  const dgnMenu = document.getElementById("menu-doganium-settings");
  if (dgnMenu) dgnMenu.style.display = isTimurlar ? "block" : "none";

  // Toggle Doğanium and Potus Tramer Toolbar buttons
  const doganiumElements = document.querySelectorAll(".doganium-only-element");
  const potusElements = document.querySelectorAll(".potus-only-element");

  if (isShop && isTimurlar) {
    doganiumElements.forEach(el => el.style.display = "");
    potusElements.forEach(el => el.style.display = "");
  } else if (isShop) {
    doganiumElements.forEach(el => el.style.display = "none");
    potusElements.forEach(el => el.style.display = "");
  } else {
    // Default to Timurlar / Doganium
    doganiumElements.forEach(el => el.style.display = "");
    potusElements.forEach(el => el.style.display = "none");
  }
}

document.addEventListener("click", function (event) {
  const wrapper = document.getElementById("mainAgencySelectWrapper");
  if (wrapper && !wrapper.contains(event.target)) {
    const dropdown = document.getElementById("mainAgencyDropdown");
    if (dropdown && dropdown.classList.contains("show")) {
      dropdown.classList.remove("show");
      document.getElementById("mainAgencyIcon").classList.remove("rotate-180");
    }
  }
});

// User Settings Load/Save
async function loadUserSettings(isStartup = true) {
  try {
    console.log("loadUserSettings: fetching user settings...");
    const settings = await ipcRenderer.invoke("get-user-settings");
    console.log("loadUserSettings: fetched settings:", JSON.stringify(settings));

    try {
      const sas = await ipcRenderer.invoke("get-super-admin-settings");
      window.superAdminSettings = sas || { showAllAgencies: false };
    } catch (sasErr) {
      console.error("Failed to load volatile super admin settings:", sasErr);
      window.superAdminSettings = { showAllAgencies: false };
    }

    const mainColor = settings.accentColor || "#4f46e5";
    const hoverColor = settings.accentColorHover || "#4338ca";
    document.documentElement.style.setProperty('--accent', mainColor);
    document.documentElement.style.setProperty('--accent-hover', hoverColor);
    const dot = document.getElementById("current-theme-color-dot");
    if (dot) dot.style.backgroundColor = mainColor;

    // Check if Setup Wizard needs to be shown (empty profile name or agency)
    const isNewUser = !settings.nameSurname ||
      settings.nameSurname.trim() === "" ||
      settings.nameSurname === "null" ||
      !settings.mainAgency ||
      settings.mainAgency === "Acente Seçiniz" ||
      settings.mainAgency === "null";
    console.log("loadUserSettings: isNewUser check result:", isNewUser);
    if (isNewUser) {
      console.log("loadUserSettings: Scheduling openSetupWizard in 300ms...");
      setTimeout(() => {
        console.log("loadUserSettings: Timeout fired, calling openSetupWizard...");
        openSetupWizard(settings, false);
      }, 300);
    }

    // Load agency immediately and set menus as the highest priority startup action
    const agency = settings.mainAgency || "Acente Seçiniz";
    const agencyTextEl = document.getElementById("mainAgencyText");
    if (agencyTextEl) agencyTextEl.innerText = agency;

    const agencyHiddenEl = document.getElementById("user-agency");
    if (agencyHiddenEl) {
      agencyHiddenEl.value = agency === "Acente Seçiniz" ? "" : agency;
    }

    checkAgencyForAdaPbs(agency);

    // Load rest of settings defensively so errors do not block execution
    try {
      // Lock Ad Soyad if already filled
      const nameEl = document.getElementById("user-name");
      if (nameEl) {
        if (settings.nameSurname && settings.nameSurname.trim() !== "") {
          nameEl.value = settings.nameSurname;
          nameEl.disabled = true;
          nameEl.title = "Ad Soyad alanı kaydedildikten sonra değiştirilemez.";
        } else {
          nameEl.value = settings.nameSurname || "";
          nameEl.disabled = false;
        }
      }
    } catch (err) {
      console.error("loadUserSettings nameSurname error:", err);
    }

    try {
      // Lock Cep Telefonu if already filled
      const phoneEl = document.getElementById("user-phone");
      if (phoneEl) {
        if (settings.phone && settings.phone.trim() !== "") {
          phoneEl.value = settings.phone;
          phoneEl.disabled = true;
          phoneEl.title = "Cep telefonu alanı kaydedildikten sonra değiştirilemez.";
        } else {
          phoneEl.value = settings.phone || "";
          phoneEl.disabled = false;
        }
      }
    } catch (err) {
      console.error("loadUserSettings phone error:", err);
    }

    let pkg = settings.packageType || "Deneme Paketi";
    try {
      // Normalise packageType values from old configurations
      if (pkg === "basic") pkg = "Standart Paket";
      if (pkg === "pro") pkg = "Pro Paket";
      if (pkg === "premium") pkg = "Super Admin";
      const packageEl = document.getElementById("user-package");
      if (packageEl) packageEl.value = pkg;
      window.currentUserPackage = pkg;
      applyProxyVisibilityControls(pkg);

      // Remaining Trial days display
      const packageLabel = document.querySelector('label[for="user-package"]') || (document.getElementById("user-package") ? document.getElementById("user-package").parentElement.previousElementSibling : null);
      if (packageLabel) {
        if (pkg === "Deneme Paketi" && settings.registrationDate) {
          const regDate = new Date(settings.registrationDate);
          const now = new Date();
          const diffTime = Math.abs(now - regDate);
          const diffDays = diffTime / (1000 * 60 * 60 * 24);
          const daysLeft = Math.max(0, 7 - diffDays);
          packageLabel.innerHTML = `Kullanım Paketi <span class="badge bg-warning text-dark ms-2" style="font-size: 0.72rem; vertical-align: middle;"><i class="fa-solid fa-clock me-1"></i>Deneme: ${daysLeft.toFixed(1)} Gün Kaldı</span>`;
        } else if (pkg === "Test Kullanıcısı" && settings.registrationDate) {
          const regDate = new Date(settings.registrationDate);
          const now = new Date();
          const diffTime = Math.abs(now - regDate);
          const diffDays = diffTime / (1000 * 60 * 60 * 24);
          const daysLeft = Math.max(0, 365 - diffDays);
          packageLabel.innerHTML = `Kullanım Paketi <span class="badge bg-info text-white ms-2" style="font-size: 0.72rem; vertical-align: middle;"><i class="fa-solid fa-clock me-1"></i>Test Hesabı: ${daysLeft.toFixed(0)} Gün Kaldı</span>`;
        } else {
          packageLabel.innerHTML = `Kullanım Paketi`;
        }
      }

      // Hide or show Tıklama Yöntemi Test Paneli based on packageType
      const testPanel = document.getElementById("scanner-test-click-panel");
      if (testPanel) {
        if (pkg === "Super Admin") {
          testPanel.style.display = "";
        } else {
          testPanel.style.display = "none";
        }
      }
    } catch (err) {
      console.error("loadUserSettings package/trial error:", err);
    }

    try {
      const adaPbsUsernameEl = document.getElementById("user-adapbs-username");
      if (adaPbsUsernameEl) {
        adaPbsUsernameEl.value = settings.adaPbsUsername || "";
        if (settings.adaPbsUsername && settings.adaPbsUsername.trim() !== "") {
          adaPbsUsernameEl.disabled = true;
          adaPbsUsernameEl.title = "Kullanıcı adı alanı kaydedildikten sonra değiştirilemez.";
        } else {
          adaPbsUsernameEl.disabled = false;
        }
      }

      const adaPbsPasswordEl = document.getElementById("user-adapbs-password");
      if (adaPbsPasswordEl) {
        adaPbsPasswordEl.value = settings.adaPbsPassword || "";
        if (settings.adaPbsPassword && settings.adaPbsPassword.trim() !== "") {
          adaPbsPasswordEl.disabled = true;
          adaPbsPasswordEl.title = "Şifre alanı kaydedildikten sonra değiştirilemez.";
        } else {
          adaPbsPasswordEl.disabled = false;
        }
      }

      const potusReconciliationUsernameEl = document.getElementById("user-potus-reconciliation-username");
      if (potusReconciliationUsernameEl) {
        potusReconciliationUsernameEl.value = settings.potusReconciliationUsername || settings.potusUser || "";
        potusReconciliationUsernameEl.disabled = false;
      }

      const potusReconciliationPasswordEl = document.getElementById("user-potus-reconciliation-password");
      if (potusReconciliationPasswordEl) {
        potusReconciliationPasswordEl.value = settings.potusReconciliationPassword || settings.potusPass || "";
        potusReconciliationPasswordEl.disabled = false;
      }

      const potusFollowRequestsEl = document.getElementById("user-potus-follow-requests");
      if (potusFollowRequestsEl) {
        potusFollowRequestsEl.checked = settings.potusFollowRequests === true;
        const warningEl = document.getElementById("potus-follow-requests-warning");
        if (warningEl) {
          warningEl.style.display = settings.potusFollowRequests === true ? "block" : "none";
        }
      }

      const potusAutoOpenEl = document.getElementById("user-potus-auto-open");
      if (potusAutoOpenEl) {
        potusAutoOpenEl.checked = settings.potusAutoOpen !== false; // default to true
      }

      // Ruhsat yakalama toggle (default true)
      const toggleEl = document.getElementById("user-auto-capture-ruhsat");
      if (toggleEl) toggleEl.checked = settings.autoCaptureRuhsat !== false;

      // Zaten kayıtlı ruhsat olsa da işlem yap toggle (default true)
      const existingToggleEl = document.getElementById("user-process-existing-ruhsat");
      if (existingToggleEl) existingToggleEl.checked = settings.processAlreadyExistingRuhsat !== false;

      // Load capture save path
      const pathEl = document.getElementById("user-capture-path");
      if (pathEl) pathEl.value = settings.captureSavePath || "";

      // Quick App settings
      const doganiumPathEl = document.getElementById("user-doganium-path");
      if (doganiumPathEl) doganiumPathEl.value = settings.doganiumPath || "C:\\Program Files (x86)\\Doğanium Hızlı Teklif\\Doganium.FormUI.exe";

      const doganiumUserEl = document.getElementById("user-doganium-user");
      if (doganiumUserEl) doganiumUserEl.value = settings.doganiumUser || "";

      const doganiumPassEl = document.getElementById("user-doganium-pass");
      if (doganiumPassEl) doganiumPassEl.value = settings.doganiumPass || "";

      const doganiumSecretEl = document.getElementById("user-doganium-secret");
      if (doganiumSecretEl) doganiumSecretEl.value = settings.doganiumSecret || "";

      const doganiumSecondEnableEl = document.getElementById("user-doganium-second-enable");
      if (doganiumSecondEnableEl) {
        doganiumSecondEnableEl.checked = settings.doganiumSecondEnable === true;
        toggleDoganiumSecondAccount(settings.doganiumSecondEnable === true);
      }

      const doganiumUser2El = document.getElementById("user-doganium-user2");
      if (doganiumUser2El) doganiumUser2El.value = settings.doganiumUser2 || "";

      const doganiumPass2El = document.getElementById("user-doganium-pass2");
      if (doganiumPass2El) doganiumPass2El.value = settings.doganiumPass2 || "";

      const doganiumSecret2El = document.getElementById("user-doganium-secret2");
      if (doganiumSecret2El) doganiumSecret2El.value = settings.doganiumSecret2 || "";

      const potusPathEl = document.getElementById("user-potus-path");
      if (potusPathEl) potusPathEl.value = settings.potusPath || "C:\\Program Files (x86)\\Tamirrane\\Potus\\PotusDesktop.exe";

      // Unified username and password are loaded above into user-potus-reconciliation-username / password

      const potusSecondEnableEl = document.getElementById("user-potus-second-enable");
      if (potusSecondEnableEl) {
        potusSecondEnableEl.checked = settings.potusSecondEnable === true;
        togglePotusSecondAccount(settings.potusSecondEnable === true);
      }

      const potusUser2El = document.getElementById("user-potus-user2");
      if (potusUser2El) potusUser2El.value = settings.potusUser2 || "";

      const potusPass2El = document.getElementById("user-potus-pass2");
      if (potusPass2El) potusPass2El.value = settings.potusPass2 || "";

      const potusMaxZeyilEl = document.getElementById("user-potus-max-zeyil");
      if (potusMaxZeyilEl) {
        potusMaxZeyilEl.value = settings.potusMaxZeyil !== undefined ? settings.potusMaxZeyil : 5;
      }

      const potusMaxYenilemeEl = document.getElementById("user-potus-max-yenileme");
      if (potusMaxYenilemeEl) {
        potusMaxYenilemeEl.value = settings.potusMaxYenileme !== undefined ? settings.potusMaxYenileme : 5;
      }

      const potusAutoSaveEl = document.getElementById("user-potus-auto-save-results");
      if (potusAutoSaveEl) {
        potusAutoSaveEl.checked = settings.potusAutoSaveResults === true; // default false
      }
    } catch (err) {
      console.error("loadUserSettings inputs error:", err);
    }

    // Toggle Admin-only menu items visibility
    const isSuperAdmin = pkg === "Super Admin";

    const excelMenu = document.getElementById("menu-excel");
    if (excelMenu) excelMenu.style.display = isSuperAdmin ? "block" : "none";

    const gsheetsMenu = document.getElementById("menu-gsheets-settings");
    if (gsheetsMenu) gsheetsMenu.style.display = isSuperAdmin ? "block" : "none";

    const userMgmtMenu = document.getElementById("menu-user-management");
    if (userMgmtMenu) userMgmtMenu.style.display = isSuperAdmin ? "block" : "none";

    const superAdminSettingsMenu = document.getElementById("menu-super-admin-settings");
    if (superAdminSettingsMenu) superAdminSettingsMenu.style.display = isSuperAdmin ? "block" : "none";

    const testPanel = document.getElementById("scanner-test-click-panel");
    if (testPanel) testPanel.style.display = isSuperAdmin ? "block" : "none";

    if (isStartup) {
      if (settings.isFirstRun === true) {
        switchView("about");
        settings.isFirstRun = false;
        await ipcRenderer.invoke("save-user-settings", settings);
      } else {
        try {
          const tramerSettings = await ipcRenderer.invoke("get-tramer-settings");
          console.log("loadUserSettings: tramerSettings.autoOpenTramerOnStartup =", tramerSettings && tramerSettings.autoOpenTramerOnStartup);
          let startupView = "araclar";
          if (tramerSettings && tramerSettings.autoOpenTramerOnStartup) {
            startupView = "tramer";
          } else if (agency && agency.includes("Sigorta Shop")) {
            startupView = "ank-group-potus";
          } else if (agency && agency.includes("Timurlar")) {
            startupView = "ada-pbs";
          }

          // Switch to the determined startup view
          setTimeout(() => switchView(startupView), 200);

          // Always trigger Tramer login if we are starting on Tramer
          if (startupView === "tramer") {
            setTimeout(() => {
              runTramerLogin().catch(e => console.error("Tramer startup login error:", e));
            }, 1200);
          }

          // Trigger Potus login (visible if Potus is startup view, silent in background otherwise)
          // If Tramer auto-open is enabled, Potus login will be triggered sequentially instead!
          if (agency && agency.includes("Sigorta Shop") && startupView !== "tramer") {
            if (settings.potusAutoOpen !== false) {
              setTimeout(() => {
                runAnkGroupPotusLogin(false).catch(err => console.error("Potus startup login error:", err));
              }, 1200);
            }
          }

          // Trigger ADA PBS login (visible if PBS is startup view, silent in background otherwise)
          if (agency && agency.includes("Timurlar")) {
            const isSilent = (startupView !== "ada-pbs");
            setTimeout(() => {
              runAdaPbsLogin(isSilent).catch(err => console.error("Ada PBS startup login error:", err));
            }, isSilent ? 2000 : 1200);
          }
        } catch (err) {
          console.error("tramer settings check error on startup:", err);
          setTimeout(() => switchView("araclar"), 200);
        }
      }
    }
  } catch (e) {
    console.error("loadUserSettings error", e);
    switchView("araclar");
  }
}

async function saveUserSettingsUI() {
  const toggleEl = document.getElementById("user-auto-capture-ruhsat");
  const existingToggleEl = document.getElementById("user-process-existing-ruhsat");
  const pathEl = document.getElementById("user-capture-path");
  try {
    const existing = await ipcRenderer.invoke("get-user-settings");
    const settings = {
      ...existing,
      nameSurname: document.getElementById("user-name").value,
      phone: document.getElementById("user-phone").value,
      packageType: document.getElementById("user-package").value,
      mainAgency: document.getElementById("user-agency").value,
      adaPbsUsername: document.getElementById("user-adapbs-username").value,
      adaPbsPassword: document.getElementById("user-adapbs-password").value,
      autoCaptureRuhsat: toggleEl ? toggleEl.checked : true,
      processAlreadyExistingRuhsat: existingToggleEl ? existingToggleEl.checked : true,
      captureSavePath: pathEl ? pathEl.value : "",

      // Quick App settings
      doganiumPath: document.getElementById("user-doganium-path").value,
      doganiumUser: document.getElementById("user-doganium-user").value,
      doganiumPass: document.getElementById("user-doganium-pass").value,
      doganiumSecret: document.getElementById("user-doganium-secret").value,
      doganiumSecondEnable: document.getElementById("user-doganium-second-enable").checked,
      doganiumUser2: document.getElementById("user-doganium-user2").value,
      doganiumPass2: document.getElementById("user-doganium-pass2").value,
      doganiumSecret2: document.getElementById("user-doganium-secret2").value,

      potusPath: document.getElementById("user-potus-path").value,
      potusUser: document.getElementById("user-potus-reconciliation-username") ? document.getElementById("user-potus-reconciliation-username").value : (existing.potusUser || ""),
      potusPass: document.getElementById("user-potus-reconciliation-password") ? document.getElementById("user-potus-reconciliation-password").value : (existing.potusPass || ""),
      potusSecondEnable: document.getElementById("user-potus-second-enable").checked,
      potusUser2: document.getElementById("user-potus-user2").value,
      potusPass2: document.getElementById("user-potus-pass2").value,

      potusReconciliationUsername: document.getElementById("user-potus-reconciliation-username") ? document.getElementById("user-potus-reconciliation-username").value : (existing.potusReconciliationUsername || ""),
      potusReconciliationPassword: document.getElementById("user-potus-reconciliation-password") ? document.getElementById("user-potus-reconciliation-password").value : (existing.potusReconciliationPassword || ""),
      potusFollowRequests: document.getElementById("user-potus-follow-requests") ? document.getElementById("user-potus-follow-requests").checked : (existing.potusFollowRequests === true),
      potusAutoOpen: document.getElementById("user-potus-auto-open") ? document.getElementById("user-potus-auto-open").checked : (existing.potusAutoOpen !== false),
      potusMaxZeyil: document.getElementById("user-potus-max-zeyil") ? Math.max(0, Math.min(25, Number(document.getElementById("user-potus-max-zeyil").value || 5))) : (existing.potusMaxZeyil !== undefined ? existing.potusMaxZeyil : 5),
      potusMaxYenileme: document.getElementById("user-potus-max-yenileme") ? Math.max(0, Math.min(25, Number(document.getElementById("user-potus-max-yenileme").value || 5))) : (existing.potusMaxYenileme !== undefined ? existing.potusMaxYenileme : 5),
      potusAutoSaveResults: document.getElementById("user-potus-auto-save-results") ? document.getElementById("user-potus-auto-save-results").checked : (existing.potusAutoSaveResults === true)
    };
    const result = await ipcRenderer.invoke("save-user-settings", settings);
    if (result && result.success) {
      alert("Kullanıcı ayarlarınız başarıyla kaydedildi.");
      checkAgencyForAdaPbs(settings.mainAgency);
      await loadUserSettings(false); // Refresh UI only (no startup logins)
      startQuickAppStatusCheck(); // Refresh quick app status indicator
    } else {
      alert("Hata: " + (result ? result.error : "Bilinmeyen hata"));
    }
  } catch (e) {
    console.error(e);
  }
}

// Turkey Phone Number Input Masking
function applyPhoneMasking(elementId) {
  const el = document.getElementById(elementId);
  if (!el) return;
  el.addEventListener("input", function (e) {
    let input = e.target.value.replace(/\D/g, "");
    if (input.startsWith("0")) {
      input = input.substring(1);
    }
    input = input.substring(0, 10);
    let formatted = "";
    if (input.length > 0) {
      formatted += "(" + input.substring(0, 3);
      if (input.length > 3) {
        formatted += ") " + input.substring(3, 6);
        if (input.length > 6) {
          formatted += " " + input.substring(6, 8);
          if (input.length > 8) {
            formatted += " " + input.substring(8, 10);
          }
        }
      }
    }
    e.target.value = formatted;
  });
}

applyPhoneMasking("user-phone");
applyPhoneMasking("wiz-user-phone");

// ADA PBS Controllers
function adaPbsBack() {
  const wv = document.getElementById("ada-pbs-webview");
  if (wv && wv.canGoBack()) wv.goBack();
}
function adaPbsForward() {
  const wv = document.getElementById("ada-pbs-webview");
  if (wv && wv.canGoForward()) wv.goForward();
}
function adaPbsReload() {
  const wv = document.getElementById("ada-pbs-webview");
  if (wv) wv.reload();
}

// ANK GROUP Potus Controllers
function ankGroupPotusBack() {
  const wv = document.getElementById("ank-group-potus-webview");
  if (wv && wv.canGoBack()) wv.goBack();
}
function ankGroupPotusForward() {
  const wv = document.getElementById("ank-group-potus-webview");
  if (wv && wv.canGoForward()) wv.goForward();
}
function ankGroupPotusReload() {
  const wv = document.getElementById("ank-group-potus-webview");
  if (wv) wv.reload();
}

function applyAnkGroupPotusFilters() {
  const hideBasarili = document.getElementById('filter-potus-hide-basarili')?.checked || false;
  const hideZatenEkli = document.getElementById('filter-potus-hide-zaten-ekli')?.checked || false;
  const rows = document.querySelectorAll('#ank-group-potus-result-body tr');
  rows.forEach(row => {
    const status = row.getAttribute('data-status') || '';
    let hidden = false;
    if (hideBasarili && status === 'basarili') hidden = true;
    if (hideZatenEkli && status === 'zaten-ekli') hidden = true;
    row.style.display = hidden ? 'none' : '';
  });
}

// ── Poliçe Bağlama Durdurma (Tüm Acenteler) ──────────────────────────────────
let _potusBindingAborted = false;
let _adaPbsBindingAborted = false;

function stopPoliceBinding(agency) {
  if (agency === 'potus') {
    _potusBindingAborted = true;
    showNotification('Potus poliçe bağlama durduruldu.', 'warning');
  } else if (agency === 'ada-pbs') {
    _adaPbsBindingAborted = true;
    showNotification('ADA PBS poliçe bağlama durduruldu.', 'warning');
  }
}

async function startAnkGroupPotusBinding() {
  _potusBindingAborted = false;
  const settings = await ipcRenderer.invoke("get-user-settings").catch(() => ({}));
  const raw = document.getElementById("ank-group-potus-policeler").value || "";
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.length) {
    alert("Lütfen en az bir poliçe numarası girin.");
    return;
  }

  const wv = document.getElementById("ank-group-potus-webview");
  if (!wv) {
    alert("ANK GROUP Potus webview bulunamadı.");
    return;
  }

  const currentUrl = wv.getURL && wv.getURL();
  if (!currentUrl || !currentUrl.includes("potus.sigortashop.com")) {
    alert("Lütfen önce ANK GROUP Potus sayfasını açın ve oturumunuzu yükleyin.");
    return;
  }

  const resultBody = document.getElementById("ank-group-potus-result-body");
  // resultBody.innerHTML = ""; // DO NOT clear the previous results, append instead
  document.getElementById("ank-group-potus-result-section").style.display = "block";

  // Durdur butonunu göster
  const stopBtn = document.getElementById("btn-potus-stop-binding");
  if (stopBtn) stopBtn.style.display = "inline-block";

  // Inline progress bar
  const progressBar = document.getElementById("ank-group-potus-progress-bar");
  const progressFill = document.getElementById("ank-group-potus-progress-fill");
  const progressText = document.getElementById("ank-group-potus-progress-text");
  if (progressBar) {
    progressBar.style.display = "block";
    progressFill.style.width = "0%";
    progressText.textContent = `0 / ${lines.length} poliçe işleniyor...`;
  }
  document.getElementById("ank-group-potus-result-summary").textContent =
    `0 / ${lines.length} poliçe işlendi`;

  const basariliList = [];

  // Helper function to execute post binding request inside webview
  const executeBindingFetch = async (cleanPNo, cleanZNo, cleanYNo, tokenVal) => {
    const executeBindingScript = `
      (async function() {
        try {
          const formData = new FormData();
          formData.append("PoliceNo", "${cleanPNo}");
          formData.append("ZeylNo", "${cleanZNo}");
          formData.append("YenilemeNo", "${cleanYNo}");
          formData.append("__RequestVerificationToken", "${tokenVal}");

          const response = await fetch('/Consensus/Production/0', {
            method: 'POST',
            body: formData
          });

          if (!response.ok) {
            return { success: false, status: 'HATA', message: 'HTTP Hatası: ' + response.status };
          }

          const resJson = await response.json();
          return { success: true, data: resJson };
        } catch(err) {
          return { success: false, status: 'HATA', message: err.message || String(err) };
        }
      })()
    `;
    return await wv.executeJavaScript(executeBindingScript);
  };

  for (let i = 0; i < lines.length; i++) {
    if (_potusBindingAborted) {
      showNotification(`Bağlama ${i} / ${lines.length} poliçede durduruldu.`, 'warning');
      break;
    }
    const rawPolicy = lines[i];
    
    // Parse line into PoliceNo, ZeylNo, YenilemeNo
    const parts = rawPolicy.split(/[\s\/\-\t]+/);
    const cleanPoliceNo = parts[0] ? parts[0].replace(/[^0-9]/g, "") : "";
    let cleanZeylNo = "0";
    let cleanYenilemeNo = "0";
    if (parts.length > 1) {
      cleanZeylNo = parts[1].replace(/[^0-9]/g, "") || "0";
    }
    if (parts.length > 2) {
      cleanYenilemeNo = parts[2].replace(/[^0-9]/g, "") || "0";
    }

    // Update progress
    const pct = Math.round((i / lines.length) * 100);
    if (progressFill) {
      progressFill.style.width = pct + "%";
      progressText.textContent = `${i + 1} / ${lines.length} işleniyor: ${cleanPoliceNo} (Zeyl: ${cleanZeylNo}, Yenileme: ${cleanYenilemeNo})`;
    }

    if (!cleanPoliceNo) {
      const row = document.createElement("tr");
      row.className = "table-danger-row";
      row.setAttribute("data-status", "diger");
      row.innerHTML = `
        <td><strong>${rawPolicy}</strong></td>
        <td><span class="badge bg-danger py-1 px-2"><i class="fa-solid fa-circle-xmark me-1"></i>HATA</span></td>
        <td>-</td>
        <td>-</td>
        <td>-</td>
        <td>-</td>
        <td>-</td>
        <td class="text-center"><button class="btn btn-sm btn-link text-danger p-0 border-0" onclick="deletePotusRow(this)" title="Sil"><i class="fa-solid fa-trash-can"></i></button></td>
      `;
      resultBody.prepend(row);
      applyAnkGroupPotusFilters();
      continue;
    }

    try {
      // Get Anti-Forgery Token
      const tokenScript = `
        (function() {
          const input = document.querySelector('input[name="__RequestVerificationToken"]');
          return input ? input.value : '';
        })()
      `;
      const token = await wv.executeJavaScript(tokenScript);

      // Helper function to check if response means success or already added
      const isSuccessResponse = (res) => {
        if (!res || !res.success || !res.data) return false;
        const gid = res.data.gid;
        const msg = String(res.data.mesaj || "").toLowerCase();
        // Check gid as 0 (success) or 2 (already added). Compare loosely (string/number)
        if (gid == 0 || gid == 2) return true;
        // Check text fallbacks
        if (msg.includes("zaten") || msg.includes("eklenmiş") || msg.includes("kayıtlı") || msg.includes("önce")) return true;
        return false;
      };

      let successData = null;
      let usedZeylNo = "0";
      let usedYenilemeNo = "0";

      // 1. Her zaman ilk olarak 0-0 kombinasyonunu öncelikli olarak dene
      let result = await executeBindingFetch(cleanPoliceNo, "0", "0", token);
      console.log("Potus policy initial bind 0-0 raw response:", JSON.stringify(result));

      if (isSuccessResponse(result)) {
        successData = result.data;
      } else {
        // Eğer 0-0 başarısız olursa ve satırdan okunan değerler 0-0'dan farklıysa, satırdaki değerleri dene
        if (cleanZeylNo !== "0" || cleanYenilemeNo !== "0") {
          await new Promise((resolve) => setTimeout(resolve, 500));
          const lineResult = await executeBindingFetch(cleanPoliceNo, cleanZeylNo, cleanYenilemeNo, token);
          console.log(`Potus parsed line combo (Zeyil: ${cleanZeylNo}, Yenileme: ${cleanYenilemeNo}) response:`, JSON.stringify(lineResult));
          if (isSuccessResponse(lineResult)) {
            successData = lineResult.data;
            usedZeylNo = cleanZeylNo;
            usedYenilemeNo = cleanYenilemeNo;
          }
        }

        // Hala başarı elde edilemediyse, diğer tüm kombinasyonları sırayla dene
        if (!successData) {
          if (progressText) {
            progressText.innerHTML = `<span class="badge bg-warning text-dark me-1 animate-pulse"><i class="fa-solid fa-circle-nodes me-1"></i>KOMBO</span> ${cleanPoliceNo} için Zeyil ve Yenile No olasılıkları deneniyor...`;
          }

          const maxZeyil = Math.max(0, Math.min(25, Number(settings.potusMaxZeyil !== undefined ? settings.potusMaxZeyil : 5)));
          const maxYenileme = Math.max(0, Math.min(25, Number(settings.potusMaxYenileme !== undefined ? settings.potusMaxYenileme : 5)));

          const combinations = [];
          for (let z = 0; z <= maxZeyil; z++) {
            for (let y = 0; y <= maxYenileme; y++) {
              // 0-0 ve satırdan okunan değerleri zaten denedik, onları atla
              if ((z === 0 && y === 0) || (String(z) === cleanZeylNo && String(y) === cleanYenilemeNo)) continue;
              combinations.push({ z: String(z), y: String(y) });
            }
          }

          // Sort combinations by z + y (lower sum first)
          combinations.sort((a, b) => {
            const sumA = Number(a.z) + Number(a.y);
            const sumB = Number(b.z) + Number(b.y);
            if (sumA !== sumB) return sumA - sumB;
            if (Number(a.z) !== Number(b.z)) return Number(a.z) - Number(b.z);
            return Number(a.y) - Number(b.y);
          });

          for (const comb of combinations) {
            await new Promise((resolve) => setTimeout(resolve, 500));
            const fbResult = await executeBindingFetch(cleanPoliceNo, comb.z, comb.y, token);
            console.log(`Potus fallback combo (Zeyil: ${comb.z}, Yenileme: ${comb.y}) response:`, JSON.stringify(fbResult));
            if (isSuccessResponse(fbResult)) {
              successData = fbResult.data;
              usedZeylNo = comb.z;
              usedYenilemeNo = comb.y;
              break;
            }
          }
        }
      }

      let status = "diger";
      let badge = "";
      let customerName = "-";
      let sirket = "-";
      let brans = "-";
      let netBrut = "-";
      let komisyon = "-";

      if (successData) {
        const msg = String(successData.mesaj || "").toLowerCase();
        const gid = successData.gid;
        
        // "zaten-ekli" durumunu belirlerken başarı mesajlarında da geçebilecek "eklenmiş/kayıtlı" kelimelerini doğrudan aramıyoruz.
        // Bunun yerine "zaten", "önce" kelimelerini veya gid = 2 bilgisini kontrol ediyoruz.
        if (msg.includes("zaten") || msg.includes("önce") || gid == 2) {
          status = "zaten-ekli";
          badge = `<span class="badge bg-info py-1 px-2"><i class="fa-solid fa-circle-info me-1"></i>ZATEN EKLİ</span>`;
        } else {
          status = "basarili";
          badge = `<span class="badge bg-success py-1 px-2"><i class="fa-solid fa-circle-check me-1"></i>BAŞARILI</span>`;
        }
        basariliList.push(rawPolicy);

        // Parse fields from response HTML
        if (successData.html) {
          try {
            const parser = new DOMParser();
            const doc = parser.parseFromString(successData.html, 'text/html');
            const tableRows = doc.querySelectorAll('#Produced tbody tr');
            for (const r of tableRows) {
              const tds = r.querySelectorAll('td');
              if (tds.length >= 13) {
                const rowPolicyNo = tds[5].textContent.trim();
                if (rowPolicyNo === cleanPoliceNo) {
                  sirket = fixTurkishChars(tds[2].textContent.trim());
                  brans = fixTurkishChars(tds[3].textContent.trim());
                  customerName = fixTurkishChars(tds[4].textContent.trim());
                  const netVal = tds[9].textContent.trim();
                  const brutVal = tds[10].textContent.trim();
                  netBrut = `${netVal} / ${brutVal}`;
                  
                  let komText = tds[12].textContent.trim();
                  komText = komText.split(/\s+/)[0];
                  komisyon = komText;
                  break;
                }
              }
            }
          } catch(e) {
            console.error("Müşteri verileri ayrıştırılamadı:", e);
          }
        }
      } else {
        status = "diger";
        badge = `<span class="badge bg-danger py-1 px-2"><i class="fa-solid fa-circle-xmark me-1"></i>BULUNAMADI</span>`;
      }

      // Add row to result table
      const row = document.createElement("tr");
      row.setAttribute("data-status", status);
      if (status === "basarili") row.className = "table-success-row";
      else if (status === "zaten-ekli") row.className = "table-info-row";
      else row.className = "table-danger-row";

      row.innerHTML = `
        <td><strong>${cleanPoliceNo}</strong> <small class="text-muted">(Zeyl: ${usedZeylNo}, Yen: ${usedYenilemeNo})</small></td>
        <td>${badge}</td>
        <td>${customerName}</td>
        <td>${sirket}</td>
        <td>${brans}</td>
        <td>${netBrut}</td>
        <td><strong>${komisyon}</strong></td>
        <td class="text-center"><button class="btn btn-sm btn-link text-danger p-0 border-0" onclick="deletePotusRow(this)" title="Sil"><i class="fa-solid fa-trash-can"></i></button></td>
      `;
      resultBody.prepend(row);
      applyAnkGroupPotusFilters();

    } catch (err) {
      console.error("[POTUS BIND LOOP EXCEPTION]:", err);
      const row = document.createElement("tr");
      row.className = "table-danger-row";
      row.setAttribute("data-status", "diger");
      row.innerHTML = `
        <td><strong>${cleanPoliceNo}</strong></td>
        <td><span class="badge bg-danger py-1 px-2"><i class="fa-solid fa-triangle-exclamation me-1"></i>HATA</span></td>
        <td>-</td>
        <td>-</td>
        <td>-</td>
        <td>-</td>
        <td>-</td>
        <td class="text-center"><button class="btn btn-sm btn-link text-danger p-0 border-0" onclick="deletePotusRow(this)" title="Sil"><i class="fa-solid fa-trash-can"></i></button></td>
      `;
      resultBody.prepend(row);
      applyAnkGroupPotusFilters();
    }

    // Delay a bit to prevent rate limit/congestion
    await new Promise((resolve) => setTimeout(resolve, 800));
  }

  // Update final progress
  updatePotusResultsCount();

  if (progressBar && progressFill && progressText) {
    progressFill.style.width = "100%";
    progressFill.classList.remove("progress-bar-animated");
    progressText.textContent = `Tamamlandı — ${lines.length} poliçe işlendi.`;
    setTimeout(() => {
      progressBar.style.display = "none";
      progressFill.classList.add("progress-bar-animated");
    }, 2000);
  }

  if (basariliList.length > 0) {
    const updatedLines = raw
      .split(/\r?\n/)
      .filter((line) => {
        const trimmed = line.trim();
        return trimmed && !basariliList.includes(trimmed);
      });
    document.getElementById("ank-group-potus-policeler").value = updatedLines.join("\n");
  }

  showNotification(`İşlem tamamlandı. ${basariliList.length} poliçe başarıyla bağlandı/zaten ekli.`, 'success');

  // Durdur butonunu gizle
  const stopBtnEnd = document.getElementById("btn-potus-stop-binding");
  if (stopBtnEnd) stopBtnEnd.style.display = "none";

  // Otomatik Kaydet ayarı kontrolü
  if (settings.potusAutoSaveResults === true) {
    try {
      if (typeof exportPotusReconciliationResults === 'function') {
        exportPotusReconciliationResults();
      }
    } catch (e) {
      console.error('Otomatik kaydetme hatası:', e);
    }
  }
}

function formatAdaPbsAmount(value) {
  const numeric = Number(
    String(value || "")
      .replace(/[^0-9,.-]/g, "")
      .replace(",", "."),
  );
  if (!Number.isFinite(numeric)) return "-";
  return new Intl.NumberFormat("tr-TR", {
    style: "currency",
    currency: "TRY",
    maximumFractionDigits: 2,
  }).format(numeric);
}

// ── Türkçe karakter düzeltici (Windows-1254 / Latin-1 bozulmaları için) ────
function fixTurkishChars(str) {
  if (!str || typeof str !== 'string') return str || '';
  return str
    .replace(/Ã§/g, 'ç').replace(/Ã‡/g, 'Ç')
    .replace(/ÄŸ/g, 'ğ').replace(/Äž/g, 'Ğ')
    .replace(/Ä±/g, 'ı').replace(/Ä°/g, 'İ')
    .replace(/Ã¶/g, 'ö').replace(/Ã–/g, 'Ö')
    .replace(/Ã¼/g, 'ü').replace(/Ãœ/g, 'Ü')
    .replace(/ÅŸ/g, 'ş').replace(/Åž/g, 'Ş')
    .replace(/Ã¢/g, 'â').replace(/ÃŽ/g, 'Î');
}

// ── Filtre uygulayıcı ────────────────────────────────────────────────────────
function applyAdaPbsFilters() {
  const hideBasarili = document.getElementById('filter-hide-basarili')?.checked || false;
  const hideZatenEkli = document.getElementById('filter-hide-zaten-ekli')?.checked || false;
  const rows = document.querySelectorAll('#ada-pbs-result-body tr');
  rows.forEach(row => {
    const status = row.getAttribute('data-status') || '';
    let hidden = false;
    if (hideBasarili && status === 'basarili') hidden = true;
    if (hideZatenEkli && status === 'zaten-ekli') hidden = true;
    row.style.display = hidden ? 'none' : '';
  });
}

async function startAdaPbsBinding() {
  _adaPbsBindingAborted = false;
  const raw = document.getElementById("ada-pbs-policeler").value || "";
  const policies = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!policies.length) {
    alert("Lütfen en az bir poliçe numarası girin.");
    return;
  }

  const wv = document.getElementById("ada-pbs-webview");
  if (!wv) {
    alert("ADA PBS webview bulunamadı.");
    return;
  }

  const currentUrl = wv.getURL && wv.getURL();
  if (!currentUrl || !currentUrl.includes("pbs.timurlarsigorta.com")) {
    alert("Lütfen önce ADA PBS sayfasını açın ve oturumunuzu yükleyin.");
    return;
  }

  const resultBody = document.getElementById("ada-pbs-result-body");
  // resultBody.innerHTML = ""; // DO NOT clear the previous results, append instead
  document.getElementById("ada-pbs-result-section").style.display = "block";

  // Durdur butonunu göster
  const adaStopBtn = document.getElementById("btn-ada-pbs-stop-binding");
  if (adaStopBtn) adaStopBtn.style.display = "inline-block";

  // Inline progress bar göster (global overlay kullanmıyoruz)
  const progressBar = document.getElementById("ada-pbs-progress-bar");
  const progressFill = document.getElementById("ada-pbs-progress-fill");
  const progressText = document.getElementById("ada-pbs-progress-text");
  if (progressBar) {
    progressBar.style.display = "block";
    progressFill.style.width = "0%";
    progressText.textContent = `0 / ${policies.length} poliçe işleniyor...`;
  }
  document.getElementById("ada-pbs-result-summary").textContent =
    `0 / ${policies.length} poliçe işlendi`;

  const basariliList = [];

  for (let i = 0; i < policies.length; i++) {
    if (_adaPbsBindingAborted) {
      showNotification(`Bağlama ${i} / ${policies.length} poliçede durduruldu.`, 'warning');
      break;
    }
    const rawPolicy = policies[i];
    const cleanPoliceNo = rawPolicy.replace(/[^0-9]/g, "");

    // Progress güncelle
    const pct = Math.round((i / policies.length) * 100);
    if (progressFill) {
      progressFill.style.width = pct + "%";
      progressText.textContent = `${i + 1} / ${policies.length} işleniyor: ${rawPolicy}`;
    }

    if (!cleanPoliceNo) {
      const row = document.createElement("tr");
      row.className = "table-danger";
      row.setAttribute("data-status", "diger");
      row.innerHTML = `
        <td><strong>${rawPolicy}</strong></td>
        <td><span class="badge bg-danger py-1 px-2"><i class="fa-solid fa-circle-xmark me-1"></i>HATA</span></td>
        <td>-</td>
        <td>Geçersiz poliçe numarası (Rakam bulunamadı)</td>
      `;
      resultBody.prepend(row);
      applyAdaPbsFilters();
      continue;
    }

    try {
      // Webview içinde çalışacak script — TextDecoder ile charset duyarlı parse
      const script = `
        (async function() {
          try {
            const policyNo = "${cleanPoliceNo}";
            const searchPayload = [{ PoliceNo: policyNo }];
            const searchResponse = await fetch('/KolayAramaHttpHandler.PoliceKolayAramaYap.aaws', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(searchPayload)
            });

            if (!searchResponse.ok) {
              return { success: false, status: 'HATA', message: 'Arama HTTP Hatası: ' + searchResponse.status };
            }

            // Charset'e göre doğru decode
            const contentType = searchResponse.headers.get('content-type') || '';
            let charset = 'utf-8';
            const csMatch = contentType.match(/charset=([^;\\s]+)/i);
            if (csMatch) {
              const cs = csMatch[1].trim().toLowerCase();
              if (cs === 'iso-8859-9' || cs === 'windows-1254' || cs === 'iso-8859-1') charset = 'windows-1254';
            }
            const buf = await searchResponse.arrayBuffer();
            const searchResult = JSON.parse(new TextDecoder(charset).decode(buf));

            if (searchResult && searchResult.Basarili && searchResult.Nesne && searchResult.Nesne.length > 0) {
              let results = [];
              for (const policeItem of searchResult.Nesne) {
                const linkPayload = [policeItem.Key];
                const linkResponse = await fetch('/KolayAramaHttpHandler.PoliceyiBuTaliyeBagla.aaws', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(linkPayload)
                });

                if (!linkResponse.ok) {
                  results.push({ sigAdi: policeItem.SigAdi || '', success: false, status: 'HATA', message: 'Bağlama HTTP Hatası: ' + linkResponse.status });
                  continue;
                }

                const linkText = await linkResponse.text();
                const linkTextLower = linkText.toLowerCase();

                if (linkTextLower.includes('zaten') || linkTextLower.includes('ekli')) {
                  results.push({ sigAdi: policeItem.SigAdi || '', success: true, status: 'ZATEN EKLİ', message: 'Daha önce eklenmiş.' });
                } else if (!linkTextLower.includes('hata') && !linkTextLower.includes('false')) {
                  results.push({ sigAdi: policeItem.SigAdi || '', success: true, status: 'BAŞARILI', message: 'Bağlandı.' });
                } else {
                  results.push({ sigAdi: policeItem.SigAdi || '', success: false, status: 'HATA', message: linkText.substring(0, 200) });
                }
              }
              return { success: true, results: results };
            } else {
              const msg = searchResult ? (searchResult.Mesaj || '') : '';
              if (msg.toLowerCase().includes('zaten')) {
                return { success: true, status: 'ZATEN EKLİ', customer: '-', message: msg };
              } else {
                return { success: false, status: 'BULUNAMADI', customer: '-', message: msg || 'Poliçe bulunamadı.' };
              }
            }
          } catch (err) {
            return { success: false, status: 'HATA', message: err.message || String(err) };
          }
        })()
      `;

      const result = await wv.executeJavaScript(script);

      if (result && result.success && result.results && result.results.length > 0) {
        let policyHasAnySuccess = false;

        // Satırları oluştur, sonra reverse order ile prepend et
        // (böylece tabloda doğal sıra korunur, ama grup en üste çıkar)
        const policyRows = [];
        for (const item of result.results) {
          if (item.success) policyHasAnySuccess = true;

          const statusKey = item.status === 'BAŞARILI' ? 'basarili'
            : item.status === 'ZATEN EKLİ' ? 'zaten-ekli'
              : 'diger';

          const row = document.createElement("tr");
          row.setAttribute("data-status", statusKey);
          row.innerHTML = `
            <td><strong>${rawPolicy}</strong></td>
            <td></td>
            <td>${fixTurkishChars(item.sigAdi || '-')}</td>
            <td>${item.message || '-'}</td>
            <td class="text-center"><button class="btn btn-sm btn-link text-danger p-0 border-0" onclick="deleteAdaPbsRow(this)" title="Sil"><i class="fa-solid fa-trash-can"></i></button></td>
          `;

          if (item.status === 'BAŞARILI') {
            row.className = "table-success";
            row.cells[1].innerHTML = `<span class="badge bg-success py-1 px-2"><i class="fa-solid fa-check me-1"></i>BAŞARILI</span>`;
          } else if (item.status === 'ZATEN EKLİ') {
            row.className = "table-info";
            row.cells[1].innerHTML = `<span class="badge bg-info text-dark py-1 px-2"><i class="fa-solid fa-info me-1"></i>ZATEN EKLİ</span>`;
          } else {
            row.className = "table-danger";
            row.cells[1].innerHTML = `<span class="badge bg-danger py-1 px-2"><i class="fa-solid fa-circle-xmark me-1"></i>HATA</span>`;
          }
          policyRows.push(row);
        }

        // Reverse prepend: son eleman önce eklenir, böylece tablo başına grubun ilk satırı gelir
        for (let ri = policyRows.length - 1; ri >= 0; ri--) {
          resultBody.prepend(policyRows[ri]);
        }

        if (policyHasAnySuccess) basariliList.push(rawPolicy);

      } else {
        const status = result ? result.status : 'HATA';
        const message = result ? result.message : 'Bilinmeyen hata';
        const customer = result ? (result.customer || '-') : '-';

        const row = document.createElement("tr");
        row.innerHTML = `
          <td><strong>${rawPolicy}</strong></td>
          <td></td>
          <td>${fixTurkishChars(customer)}</td>
          <td>${message}</td>
          <td class="text-center"><button class="btn btn-sm btn-link text-danger p-0 border-0" onclick="deleteAdaPbsRow(this)" title="Sil"><i class="fa-solid fa-trash-can"></i></button></td>
        `;

        if (status === 'ZATEN EKLİ') {
          row.className = "table-info";
          row.setAttribute("data-status", "zaten-ekli");
          row.cells[1].innerHTML = `<span class="badge bg-info text-dark py-1 px-2"><i class="fa-solid fa-info me-1"></i>ZATEN EKLİ</span>`;
          basariliList.push(rawPolicy);
        } else if (status === 'BULUNAMADI') {
          row.className = "table-warning";
          row.setAttribute("data-status", "diger");
          row.cells[1].innerHTML = `<span class="badge bg-warning text-dark py-1 px-2"><i class="fa-solid fa-circle-exclamation me-1"></i>BULUNAMADI</span>`;
        } else {
          row.className = "table-danger";
          row.setAttribute("data-status", "diger");
          row.cells[1].innerHTML = `<span class="badge bg-danger py-1 px-2"><i class="fa-solid fa-circle-xmark me-1"></i>HATA</span>`;
        }
        resultBody.prepend(row);
      }

    } catch (err) {
      const row = document.createElement("tr");
      row.className = "table-danger";
      row.setAttribute("data-status", "diger");
      row.innerHTML = `
        <td><strong>${rawPolicy}</strong></td>
        <td><span class="badge bg-danger py-1 px-2"><i class="fa-solid fa-circle-xmark me-1"></i>HATA</span></td>
        <td>-</td>
        <td>Hata: ${err.message || String(err)}</td>
        <td class="text-center"><button class="btn btn-sm btn-link text-danger p-0 border-0" onclick="deleteAdaPbsRow(this)" title="Sil"><i class="fa-solid fa-trash-can"></i></button></td>
      `;
      resultBody.prepend(row);
    }

    // Update final progress
    updateAdaPbsResultsCount();

    // Her satır eklendikten sonra filtreyi uygula
    applyAdaPbsFilters();
  }

  // Progress bar tamamlandı
  if (progressBar) {
    progressFill.style.width = "100%";
    progressFill.classList.remove("progress-bar-animated");
    progressText.textContent = `Tamamlandı — ${policies.length} poliçe işlendi.`;
    setTimeout(() => {
      progressBar.style.display = "none";
      progressFill.classList.add("progress-bar-animated");
    }, 2000);
  }

  if (basariliList.length > 0) {
    const updatedLines = raw
      .split(/\r?\n/)
      .filter((line) => {
        const trimmed = line.trim();
        return trimmed && !basariliList.includes(trimmed);
      });
    document.getElementById("ada-pbs-policeler").value = updatedLines.join("\n");
  }

  showNotification(`İşlem tamamlandı. ${basariliList.length} poliçe başarıyla bağlandı/zaten ekli.`, 'success');

  // Durdur butonunu gizle
  const adaStopBtnEnd = document.getElementById("btn-ada-pbs-stop-binding");
  if (adaStopBtnEnd) adaStopBtnEnd.style.display = "none";
}


function ensureWebviewReady(wv) {
  return new Promise((resolve) => {
    if (!wv) {
      resolve();
      return;
    }
    // Check if getURL is a function and doesn't throw (meaning webview is ready)
    if (typeof wv.getURL === "function") {
      try {
        wv.getURL();
        resolve();
        return;
      } catch (e) {
        // webview exists but is not fully ready
      }
    }
    const onReady = () => {
      wv.removeEventListener("dom-ready", onReady);
      resolve();
    };
    wv.addEventListener("dom-ready", onReady);
    
    // Safety timeout in case dom-ready never fires or already fired
    setTimeout(resolve, 5000);
  });
}

async function runAdaPbsLogin(silent = false) {
  const settings = await ipcRenderer.invoke("get-user-settings");
  if (!settings.adaPbsUsername || !settings.adaPbsPassword) {
    showNotification("ADA PBS giriş bilgileri girilmediği için otomatik giriş yapılamadı.", "warning");
    if (!silent) {
      alert(
        'ADA PBS kullanıcı adı veya şifreniz ayarlanmamış! Lütfen önce "Kullanıcı Ayarları" sayfasından bilgilerinizi kaydedin.',
      );
    }
    return;
  }

  const wv = document.getElementById("ada-pbs-webview");
  if (!wv) return;

  await ensureWebviewReady(wv);

  const currentUrl = wv.getURL ? wv.getURL() : "";
  if (!currentUrl.includes("login.aspx")) {
    if (!silent) showLoading("ADA PBS Giriş sayfasına yönlendiriliyor...");
    try {
      await wv.loadURL(
        "https://pbs.timurlarsigorta.com/login.aspx?cont=%2FV2%2FAnaSayfa",
      );
      setTimeout(() => {
        runAdaPbsLogin(silent);
      }, 3000);
    } catch (err) {
      if (!silent) {
        hideLoading();
        alert("Yönlendirme hatası: " + err.message);
      }
    }
    return;
  }

  if (!silent) showLoading("ADA PBS Bilgileri dolduruluyor...");
  const username = settings.adaPbsUsername;
  const password = settings.adaPbsPassword;

  const fillScript = `
                (function() {
                    try {
                        var userInputs = document.querySelectorAll('input[type=text], input[name*=user], input[id*=user], input[placeholder*=Kullanıcı]');
                        if(userInputs.length > 0) {
                            userInputs[0].value = '${username}';
                            userInputs[0].dispatchEvent(new Event('input', { bubbles: true }));
                        }
                        var passInputs = document.querySelectorAll('input[type=password]');
                        if(passInputs.length > 0) {
                            passInputs[0].value = '${password}';
                            passInputs[0].dispatchEvent(new Event('input', { bubbles: true }));
                        }
                        return true;
                    } catch(e) { return false; }
                })()
            `;

  try {
    await wv.executeJavaScript(fillScript);
    setTimeout(async () => {
      const clickScript = `
                        (function() {
                            try {
                                var xpath = '//*[@id="divGiris"]/div/button';
                                var element = document.evaluate(xpath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
                                if (element) {
                                    element.click();
                                    return true;
                                } else {
                                    var btn = document.querySelector('button[type=submit]');
                                    if(btn) { btn.click(); return true; }
                                }
                                return false;
                            } catch(e) { return false; }
                        })()
                    `;
      await wv.executeJavaScript(clickScript);
      if (!silent) hideLoading();
    }, 1000);
  } catch (err) {
    if (!silent) {
      hideLoading();
      alert("Javascript çalıştırma hatası: " + err.message);
    }
  }
}

function loadWebviewURL(wv, targetUrl) {
  return new Promise((resolve, reject) => {
    if (!wv) {
      resolve();
      return;
    }
    const currentUrl = wv.getURL ? wv.getURL() : "";
    if (currentUrl.includes("giris") || currentUrl.includes("Login") || currentUrl.includes("login.aspx")) {
      resolve();
      return;
    }

    let resolved = false;
    const onLoad = () => {
      if (resolved) return;
      const url = wv.getURL ? wv.getURL() : "";
      if (url.includes("giris") || url.includes("Login") || url.includes("login.aspx")) {
        resolved = true;
        wv.removeEventListener("did-finish-load", onLoad);
        wv.removeEventListener("dom-ready", onLoad);
        resolve();
      }
    };

    wv.addEventListener("did-finish-load", onLoad);
    wv.addEventListener("dom-ready", onLoad);

    wv.loadURL(targetUrl).catch(err => {
      if (!resolved) {
        resolved = true;
        wv.removeEventListener("did-finish-load", onLoad);
        wv.removeEventListener("dom-ready", onLoad);
        reject(err);
      }
    });

    // Safety timeout
    setTimeout(() => {
      if (!resolved) {
        resolved = true;
        wv.removeEventListener("did-finish-load", onLoad);
        wv.removeEventListener("dom-ready", onLoad);
        resolve();
      }
    }, 8000);
  });
}

function triggerSequentialPotusLogin() {
  if (window.__sequentialPotusLoginTriggered) {
    console.log("Sequential trigger: Potus login already triggered once this session. Bypassing.");
    return;
  }
  window.__sequentialPotusLoginTriggered = true;

  ipcRenderer.invoke("get-user-settings").then((settings) => {
    const agency = settings.mainAgency || "";
    if (agency.includes("Sigorta Shop")) {
      if (settings.potusAutoOpen !== false) {
        console.log("Sequential trigger: Switching to Potus view and starting login...");
        switchView("ank-group-potus");
        
        // Wait 1.5 seconds for the view to switch and render fully, then run login visibly
        setTimeout(() => {
          runAnkGroupPotusLogin(false).catch(err => console.error("Potus sequential login error:", err));
        }, 1500);
      } else {
        console.info("Potus sequential trigger bypassed: potusAutoOpen is false.");
      }
    }
  });
}

async function runAnkGroupPotusLogin(silent = false) {
  const settings = await ipcRenderer.invoke("get-user-settings");
  const username = settings.potusReconciliationUsername || settings.potusUser || "";
  const password = settings.potusReconciliationPassword || settings.potusPass || "";

  if (!username || !password) {
    showNotification("Potus giriş bilgileri girilmediği için otomatik giriş yapılamadı.", "warning");
    if (!silent) {
      alert(
        'ANK GROUP Potus kullanıcı adı veya şifreniz ayarlanmamış! Lütfen önce "Potus Ayarları" sayfasından bilgilerinizi kaydedin.',
      );
    }
    return;
  }

  const wv = document.getElementById("ank-group-potus-webview");
  if (!wv) return;

  await ensureWebviewReady(wv);

  // Fast "already logged in" check — first by URL, then immediately by DOM
  const currentUrl = wv.getURL ? wv.getURL() : "";
  const isOnLoggedInUrl = currentUrl && 
    !currentUrl.includes("giris") && 
    !currentUrl.includes("Login") && 
    !currentUrl.includes("Account") &&
    !currentUrl.includes("about:blank");

  if (isOnLoggedInUrl) {
    // Quick DOM check — no waiting needed
    let hasNavbar = false;
    try {
      hasNavbar = await wv.executeJavaScript("!!document.querySelector('.navbar-right')").catch(() => false);
    } catch(e) {}

    if (hasNavbar) {
      console.info("Potus is already logged in (navbar-right found).");
      if (!window.__potusLoginNotified) {
        window.__potusLoginNotified = true;
        showNotification("ANK GROUP Potus CRM zaten açık ve kullanıma hazır", "success");
      }
      // Sync dark mode
      if (typeof window.__syncPotusDarkMode === "function") window.__syncPotusDarkMode();
      return;
    }
  }

  const isLoginPage = currentUrl.includes("giris") || currentUrl.includes("Login") || currentUrl.includes("login") || currentUrl.includes("Account");
  
  if (!isLoginPage) {
    if (!silent) showLoading("Potus Giriş sayfasına yönlendiriliyor...");
    try {
      await loadWebviewURL(wv, "https://potus.sigortashop.com/giris?ReturnUrl=%2Fmutabakat");
    } catch (err) {
      if (!silent) {
        hideLoading();
        alert("Yönlendirme hatası: " + err.message);
      }
      return;
    }
  }

  // Brief pause for page settling
  await new Promise((resolve) => setTimeout(resolve, 1000));

  if (!silent) showLoading("Potus Giriş Bilgileri dolduruluyor...");

  const fillScript = `
    (function() {
      try {
        // Find Email Input using multiple robust strategies
        var emailInput = document.querySelector('input[type=email]');
        if (!emailInput) {
          var textInputs = document.querySelectorAll('input[type=text]');
          for (var i = 0; i < textInputs.length; i++) {
            var pl = (textInputs[i].placeholder || '').toLowerCase();
            var name = (textInputs[i].name || '').toLowerCase();
            var id = (textInputs[i].id || '').toLowerCase();
            if (pl.includes('e-posta') || pl.includes('eposta') || pl.includes('email') || pl.includes('kullanıcı') ||
                name.includes('email') || name.includes('user') || name.includes('eposta') ||
                id.includes('email') || id.includes('user') || id.includes('eposta')) {
              emailInput = textInputs[i];
              break;
            }
          }
        }
        if (!emailInput) {
          // Fallback to first text input if no specific one is found
          emailInput = document.querySelector('input[type=text]');
        }

        // Find Password Input using multiple robust strategies
        var passInput = document.querySelector('input[type=password]');
        if (!passInput) {
          var allInputs = document.querySelectorAll('input');
          for (var i = 0; i < allInputs.length; i++) {
            var pl = (allInputs[i].placeholder || '').toLowerCase();
            var name = (allInputs[i].name || '').toLowerCase();
            var id = (allInputs[i].id || '').toLowerCase();
            if (pl.includes('şifre') || pl.includes('parola') || pl.includes('pass') ||
                name.includes('pass') || name.includes('şifre') || name.includes('sifre') ||
                id.includes('pass') || id.includes('şifre') || id.includes('sifre')) {
              passInput = allInputs[i];
              break;
            }
          }
        }

        if (emailInput) {
          emailInput.focus();
          emailInput.value = '${username}';
          emailInput.dispatchEvent(new Event('input', { bubbles: true }));
          emailInput.dispatchEvent(new Event('change', { bubbles: true }));
          emailInput.blur();
        }
        if (passInput) {
          passInput.focus();
          passInput.value = '${password}';
          passInput.dispatchEvent(new Event('input', { bubbles: true }));
          passInput.dispatchEvent(new Event('change', { bubbles: true }));
          passInput.blur();
        }
        return !!(emailInput && passInput);
      } catch(e) { return false; }
    })()
  `;

  try {
    const filled = await wv.executeJavaScript(fillScript);
    if (!filled) {
      // Inputs not found, check if we are actually already logged in
      const checkLoggedIn = await wv.executeJavaScript("!!document.querySelector('.navbar-right')");
      if (checkLoggedIn) {
        console.log("Potus login bypassed: Already logged in.");
        if (!window.__potusLoginNotified) {
          window.__potusLoginNotified = true;
          showNotification("ANK GROUP Potus CRM zaten açık ve kullanıma hazır", "success");
        }
        if (!silent) hideLoading();
        return;
      }
    }

    // Delay for validation to pick up values
    await new Promise((resolve) => setTimeout(resolve, 1000));

    const clickScript = `
      (function() {
        try {
          var btn = document.getElementById('Giris') || document.getElementById('giris') || document.querySelector('button[type=submit]');
          if (!btn) {
            var buttons = document.querySelectorAll('button, input[type=button], input[type=submit], a.btn');
            for (var i = 0; i < buttons.length; i++) {
              var txt = (buttons[i].innerText || buttons[i].value || '').toLowerCase();
              if (txt.includes('giriş') || txt.includes('giris')) {
                btn = buttons[i];
                break;
              }
            }
          }
          if (btn) {
            btn.focus();
            btn.click();
            return true;
          }
          return false;
        } catch(e) { return false; }
      })()
    `;
    await wv.executeJavaScript(clickScript);
    
    // Check login success after click
    setTimeout(async () => {
      try {
        const checkSuccessScript = `
          (function() {
            return !!document.querySelector('.navbar-right');
          })()
        `;
        const loggedIn = await wv.executeJavaScript(checkSuccessScript);
        if (loggedIn) {
          console.log("Potus login succeeded.");
          if (!window.__potusLoginNotified) {
            window.__potusLoginNotified = true;
            showNotification("ANK GROUP Potus CRM e giriş yapıldı", "success");
          }
        } else {
          console.warn("Potus login element .navbar-right not found yet.");
        }
      } catch(e) {
        console.error("Error checking Potus login status:", e);
      }
      if (!silent) hideLoading();
    }, 4000);

  } catch (err) {
    if (!silent) {
      hideLoading();
      alert("Javascript çalıştırma hatası: " + err.message);
    }
  }
}

// ---- RUHSAT YAKALAMA (CLIPBOARD QR DETECTION) ----

// QR format from sample ruhsats: SERIALNO-PLATE-TCVKN
// e.g. HZ122259-06FHA899-65740003926
//      IM114866-06FYP868-65740003926
//      ID179860-06FNJ796-6201168181
function looksLikeRuhsatQr(value) {
  const cleaned = String(value || "")
    .trim()
    .replace(/\s+/g, "")
    .toUpperCase();
  if (!cleaned) return false;

  const parts = cleaned
    .split("-")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length < 3) return false;

  const [serialNo, plate, tcVkn] = parts;
  const serialOk = /^[A-Z0-9]{5,14}$/.test(serialNo);
  const plateOk = /^\d{2}[A-Z0-9]{3,8}$/.test(plate);
  const tcVknOk = /^\d{10,11}$/.test(tcVkn) || /^[A-Z0-9]{10,14}$/.test(tcVkn);

  return serialOk && plateOk && tcVknOk;
}

let lastProcessedQR = null;

function sharpenCanvas(ctx, width, height) {
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;
  const kernel = [0, -1, 0, -1, 5, -1, 0, -1, 0];
  const result = new Uint8ClampedArray(data.length);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0,
        g = 0,
        b = 0;
      for (let ky = -1; ky <= 1; ky++) {
        for (let kx = -1; kx <= 1; kx++) {
          const px = Math.min(Math.max(x + kx, 0), width - 1);
          const py = Math.min(Math.max(y + ky, 0), height - 1);
          const idx = (py * width + px) * 4;
          const weight = kernel[(ky + 1) * 3 + (kx + 1)];
          r += data[idx] * weight;
          g += data[idx + 1] * weight;
          b += data[idx + 2] * weight;
        }
      }
      const i = (y * width + x) * 4;
      result[i] = Math.min(255, Math.max(0, r));
      result[i + 1] = Math.min(255, Math.max(0, g));
      result[i + 2] = Math.min(255, Math.max(0, b));
      result[i + 3] = data[i + 3];
    }
  }
  imageData.data.set(result);
  ctx.putImageData(imageData, 0, 0);
}

function applyThreshold(ctx, width, height, threshold = 130) {
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;
  for (let i = 0; i < data.length; i += 4) {
    const avg = (data[i] + data[i + 1] + data[i + 2]) / 3;
    const value = avg > threshold ? 255 : 0;
    data[i] = value;
    data[i + 1] = value;
    data[i + 2] = value;
  }
  ctx.putImageData(imageData, 0, 0);
}

function tryDecodeFromCanvas(canvas, width, height) {
  const ctx = canvas.getContext("2d");
  const imageData = ctx.getImageData(0, 0, width, height);
  const code = jsQR(imageData.data, width, height, {
    inversionAttempts: "attemptBoth",
  });
  return code ? code.data : null;
}

async function decodeQRFromBase64(base64Png) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = async () => {
      try {
        // Step 1: Rescale large images to max 1000px dimension to avoid heavy CPU processing
        const maxDim = 1000;
        let scale = 1.0;
        if (img.width > maxDim || img.height > maxDim) {
          scale = maxDim / Math.max(img.width, img.height);
        }

        const baseW = Math.max(1, Math.round(img.width * scale));
        const baseH = Math.max(1, Math.round(img.height * scale));

        // Helper to run jsQR decode in a non-blocking timeout
        const tryDecode = (cvs) => {
          return new Promise((res) => {
            setTimeout(() => {
              const ctx = cvs.getContext("2d");
              const imgData = ctx.getImageData(0, 0, cvs.width, cvs.height);
              const code = jsQR(imgData.data, cvs.width, cvs.height, {
                inversionAttempts: "attemptBoth"
              });
              res(code ? code.data : null);
            }, 0);
          });
        };

        // Helper to apply threshold to a canvas
        const applyThresholdToCanvas = (cvs, threshold = 130) => {
          const ctx = cvs.getContext("2d");
          const imgData = ctx.getImageData(0, 0, cvs.width, cvs.height);
          const data = imgData.data;
          for (let i = 0; i < data.length; i += 4) {
            const avg = (data[i] + data[i + 1] + data[i + 2]) / 3;
            const val = avg > threshold ? 255 : 0;
            data[i] = val;
            data[i + 1] = val;
            data[i + 2] = val;
          }
          ctx.putImageData(imgData, 0, 0);
        };

        // 1. Try Normal (No filters) at base size
        const canvasNormal = document.createElement("canvas");
        canvasNormal.width = baseW;
        canvasNormal.height = baseH;
        canvasNormal.getContext("2d").drawImage(img, 0, 0, baseW, baseH);

        let qr = await tryDecode(canvasNormal);
        if (qr) { resolve(qr); return; }

        // 2. Try Threshold at base size
        const canvasThresh = document.createElement("canvas");
        canvasThresh.width = baseW;
        canvasThresh.height = baseH;
        canvasThresh.getContext("2d").drawImage(canvasNormal, 0, 0);
        applyThresholdToCanvas(canvasThresh, 140);

        qr = await tryDecode(canvasThresh);
        if (qr) { resolve(qr); return; }

        // 3. Try Normal at half base size (approx 500px, very fast)
        const halfW = Math.max(1, Math.round(baseW * 0.5));
        const halfH = Math.max(1, Math.round(baseH * 0.5));
        const canvasHalfNormal = document.createElement("canvas");
        canvasHalfNormal.width = halfW;
        canvasHalfNormal.height = halfH;
        canvasHalfNormal.getContext("2d").drawImage(canvasNormal, 0, 0, halfW, halfH);

        qr = await tryDecode(canvasHalfNormal);
        if (qr) { resolve(qr); return; }

        // 4. Try Threshold at half base size
        const canvasHalfThresh = document.createElement("canvas");
        canvasHalfThresh.width = halfW;
        canvasHalfThresh.height = halfH;
        canvasHalfThresh.getContext("2d").drawImage(canvasHalfNormal, 0, 0);
        applyThresholdToCanvas(canvasHalfThresh, 140);

        qr = await tryDecode(canvasHalfThresh);
        if (qr) { resolve(qr); return; }

        // 5. Try Regional Crop of the bottom-right quadrant of the original image
        // (Ruhsat QR is in the bottom-right, let's crop and scale it to max 500px for speed)
        try {
          const cropW = Math.floor(img.width / 2);
          const cropH = Math.floor(img.height / 2);
          const cropX = img.width - cropW;
          const cropY = img.height - cropH;

          let cropScale = 1.0;
          if (cropW > 500 || cropH > 500) {
            cropScale = 500 / Math.max(cropW, cropH);
          }
          const finalCropW = Math.max(1, Math.round(cropW * cropScale));
          const finalCropH = Math.max(1, Math.round(cropH * cropScale));

          const canvasCrop = document.createElement("canvas");
          canvasCrop.width = finalCropW;
          canvasCrop.height = finalCropH;
          canvasCrop.getContext("2d").drawImage(img, cropX, cropY, cropW, cropH, 0, 0, finalCropW, finalCropH);

          qr = await tryDecode(canvasCrop);
          if (qr) { resolve(qr); return; }

          // Try threshold on crop
          applyThresholdToCanvas(canvasCrop, 140);
          qr = await tryDecode(canvasCrop);
          if (qr) { resolve(qr); return; }
        } catch (e) {
          // ignore regional crop errors
        }

        resolve(null);
      } catch (err) {
        console.error("decodeQRFromBase64 internal error:", err);
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = "data:image/png;base64," + base64Png;
  });
}

// Listen for clipboard images from main process
ipcRenderer.on("clipboard-image-captured", async (event, base64Png) => {
  try {
    const qrText = await decodeQRFromBase64(base64Png);

    let isRuhsat = false;
    let normalizedQr = "";
    if (qrText) {
      normalizedQr = String(qrText).trim().replace(/\s+/g, "").toUpperCase();
      if (looksLikeRuhsatQr(normalizedQr)) {
        isRuhsat = true;
      }
    }

    if (isRuhsat) {
      if (normalizedQr === lastProcessedQR) return;
      lastProcessedQR = normalizedQr;
      // Notify main process to change tray icon, focus window, send back structured data and base64Png
      ipcRenderer.send("ruhsat-captured", normalizedQr, base64Png);
    } else {
      // Disable auto-capture of generic documents/screenshots to prevent overwriting active ruhsat data.
      // Generic documents can be loaded manually using the "Paste from Clipboard" button.
      console.log("Captured image is not a ruhsat QR, ignoring automatic load to protect active fields.");
    }
  } catch (e) {
    console.error("Clipboard QR processing error:", e);
  }
});

// Listen for structured ruhsat data from main process
ipcRenderer.on("ruhsat-detected-ui", (event, { serialNo, plaka, tcVkn }) => {
  showRuhsatModal(serialNo, plaka, tcVkn);
});

// Show ruhsat captured modal
function showRuhsatModal(serialNo, plaka, tcVkn) {
  document.getElementById("ruhsat-modal-serial").textContent = serialNo || "—";
  document.getElementById("ruhsat-modal-plaka").textContent = plaka || "—";
  document.getElementById("ruhsat-modal-tcvkn").textContent = tcVkn || "—";
  // Store for action buttons
  document.getElementById("ruhsatCapturedModal").dataset.serialNo = serialNo;
  document.getElementById("ruhsatCapturedModal").dataset.plaka = plaka;
  document.getElementById("ruhsatCapturedModal").dataset.tcVkn = tcVkn;

  const modal = new bootstrap.Modal(
    document.getElementById("ruhsatCapturedModal"),
    { backdrop: true },
  );
  modal.show();
}

function ruhsatCopyToClipboard() {
  const modal = document.getElementById("ruhsatCapturedModal");
  const text = `Ruhsat Seri No: ${modal.dataset.serialNo}\nPlaka: ${modal.dataset.plaka}\nTC/VKN: ${modal.dataset.tcVkn}`;
  navigator.clipboard.writeText(text).then(() => {
    const btn = document.getElementById("ruhsat-copy-btn");
    const original = btn.innerHTML;
    btn.innerHTML = '<i class="fa-solid fa-check me-2"></i>Kopyalandı!';
    btn.className = "btn btn-success";
    setTimeout(() => {
      btn.innerHTML = original;
      btn.className = "btn btn-outline-secondary";
    }, 2000);
  });
}

function ruhsatQueryTramer() {
  const modal = document.getElementById("ruhsatCapturedModal");
  const plaka = modal.dataset.plaka || "";
  const tcVkn = modal.dataset.tcVkn || "";

  bootstrap.Modal.getInstance(
    document.getElementById("ruhsatCapturedModal"),
  )?.hide();

  // Build a synthetic doganium-style result and open the Tramer sorgu modal
  const syntheticResult = {
    tc: tcVkn,
    plaka: plaka,
    adSoyad: "",
    dogumT: "",
    belgeNo: "",
    sasiNo: "",
    motorNo: "",
    marka: "",
    model: "",
    aracYil: "",
    yakitTip: "",
    kullanimCinsi: "",
    activeClass: "",
    controlCount: 0,
  };
  switchView("tramer");
  setTimeout(() => {
    _cachedDoganiumResult = syntheticResult;
    openTramerSorguModal(syntheticResult);
  }, 200);
}

// Admin Panel Functions
let adminUsersList = [];

async function adminLoadUsers() {
  const tbody = document.getElementById("admin-users-tbody");
  if (!tbody) return;
  tbody.innerHTML = `
    <tr>
      <td colspan="8" class="text-center py-4 text-muted">
        <div class="spinner-border spinner-border-sm text-info me-2"></div> Yükleniyor...
      </td>
    </tr>
  `;
  try {
    const res = await ipcRenderer.invoke("admin-get-users");
    if (res.success) {
      adminUsersList = res.users;
      adminRenderUsers(adminUsersList);
    } else {
      tbody.innerHTML = `<tr><td colspan="8" class="text-center text-danger py-4">Hata: ${res.error}</td></tr>`;
    }
  } catch (e) {
    console.error("adminLoadUsers error", e);
    tbody.innerHTML = `<tr><td colspan="8" class="text-center text-danger py-4">Hata: ${e.message}</td></tr>`;
  }
}

function adminRenderUsers(users) {
  const tbody = document.getElementById("admin-users-tbody");
  if (!tbody) return;
  tbody.innerHTML = "";

  const countEl = document.getElementById("admin-user-count");
  if (countEl) countEl.textContent = `Kullanıcı Sayısı: ${users.length}`;

  if (users.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" class="text-center text-muted py-4">Kullanıcı bulunamadı.</td></tr>`;
    return;
  }

  users.forEach(user => {
    const tr = document.createElement("tr");

    // Format Registration Date
    let regStr = "-";
    if (user.registration_date) {
      const d = new Date(user.registration_date);
      regStr = d.toLocaleString("tr-TR");
    }

    // Format Last Login Date
    let loginStr = "-";
    if (user.last_login) {
      const d = new Date(user.last_login);
      loginStr = d.toLocaleString("tr-TR");
    }

    const cpuStr = user.processor_id ? `<code>${user.processor_id}</code>` : '<span class="text-muted">Lisanslanmamış</span>';

    // Online durumu göstergesi
    const isOnline = user.is_online == 1;
    const onlineBadge = isOnline
      ? `<span class="badge bg-success" title="Program açık"><i class="fa-solid fa-circle" style="font-size:0.6rem;"></i> Online</span>`
      : `<span class="badge bg-secondary" title="Program kapalı"><i class="fa-regular fa-circle" style="font-size:0.6rem;"></i> Offline</span>`;

    // Versiyon
    const versionStr = user.app_version ? `<code style="font-size:0.75rem;">v${user.app_version}</code>` : '<span class="text-muted">-</span>';

    tr.innerHTML = `
      <td>
        <div class="d-flex flex-column gap-1">
          <div class="d-flex align-items-center gap-2">
            ${onlineBadge}
            <strong>${user.username}</strong>
          </div>
          <span class="text-muted small">${user.name_surname || '-'}</span>
        </div>
      </td>
      <td>${regStr}</td>
      <td>${cpuStr}</td>
      <td>
        <select class="form-select form-select-sm" id="admin-pkg-${user.id}" style="width: 140px;">
          <option value="Deneme Paketi" ${user.package_type === "Deneme Paketi" ? "selected" : ""}>Deneme Paketi</option>
          <option value="Test Kullanıcısı" ${user.package_type === "Test Kullanıcısı" ? "selected" : ""}>Test Kullanıcısı</option>
          <option value="Standart Paket" ${user.package_type === "Standart Paket" ? "selected" : ""}>Standart Paket</option>
          <option value="Pro Paket" ${user.package_type === "Pro Paket" ? "selected" : ""}>Pro Paket</option>
          <option value="Super Admin" ${user.package_type === "Super Admin" ? "selected" : ""}>Super Admin</option>
        </select>
      </td>
      <td>
        <span class="badge bg-light text-dark border p-2" style="font-size:0.75rem; font-weight:500;">
          ${user.main_agency || '<span class="text-muted">Seçilmemiş</span>'}
        </span>
      </td>
      <td>
        <select class="form-select form-select-sm" id="admin-status-${user.id}" style="width: 100px;">
          <option value="1" ${user.status == 1 ? "selected" : ""}>Aktif</option>
          <option value="0" ${user.status == 0 ? "selected" : ""}>Engelli</option>
        </select>
      </td>
      <td>
        <div class="d-flex flex-column gap-1">
          <span style="font-size:0.8rem;">${loginStr}</span>
          ${versionStr}
        </div>
      </td>
      <td class="text-center">
        <div class="btn-group btn-group-sm">
          <button class="btn btn-primary" onclick="adminUpdateUser(${user.id})" title="Kaydet">
            <i class="fa-solid fa-floppy-disk"></i>
          </button>
          <button class="btn btn-outline-info" onclick="toggleUserPayments(${user.id})" title="Ödeme Takip">
            <i class="fa-solid fa-credit-card"></i>
          </button>
          <button class="btn btn-outline-warning" onclick="adminResetCpu(${user.id})" title="CPU Sıfırla">
            <i class="fa-solid fa-key"></i>
          </button>
          <button class="btn btn-outline-danger" onclick="adminDeleteUser(${user.id})" title="Sil">
            <i class="fa-solid fa-trash"></i>
          </button>
        </div>
      </td>
    `;

    // Collapse panel for User Payments (Payment Tracking System)
    const payTr = document.createElement("tr");
    payTr.id = `user-payments-row-${user.id}`;
    payTr.style.display = "none";
    payTr.className = "user-payments-details-row";
    payTr.innerHTML = `
      <td colspan="8" class="p-3" style="background-color: rgba(255, 255, 255, 0.02);">
        <div class="row g-3">
          <!-- Sol Kısım: Ödeme Ekleme Formu -->
          <div class="col-md-4 border-end border-secondary-subtle">
            <h6 class="text-info mb-3"><i class="fa-solid fa-plus-circle me-1"></i> Yeni Ödeme Ekle</h6>
            <form id="payment-form-${user.id}" onsubmit="submitUserPayment(event, ${user.id})">
              <div class="mb-2">
                <label class="form-label small mb-1">Paket Türü</label>
                <select class="form-select form-select-sm" id="pay-pkg-${user.id}" required>
                  <option value="Deneme Paketi">Deneme Paketi</option>
                  <option value="Test Kullanıcısı">Test Kullanıcısı</option>
                  <option value="Standart Paket">Standart Paket</option>
                  <option value="Pro Paket">Pro Paket</option>
                  <option value="Super Admin">Super Admin</option>
                </select>
              </div>
              <div class="mb-2">
                <label class="form-label small mb-1">Süre (Ay)</label>
                <select class="form-select form-select-sm" id="pay-months-${user.id}" required>
                  <option value="1">1 Ay</option>
                  <option value="3">3 Ay</option>
                  <option value="6">6 Ay</option>
                  <option value="12">12 Ay</option>
                  <option value="24">24 Ay</option>
                </select>
              </div>
              <div class="mb-2">
                <label class="form-label small mb-1">Ödeme Tutarı (TL)</label>
                <input type="number" step="0.01" class="form-control form-control-sm" id="pay-amount-${user.id}" placeholder="Tutar Girin (TL)" required>
              </div>
              <div class="mb-3">
                <label class="form-label small mb-1">Ödeme Notu</label>
                <textarea class="form-control form-control-sm" id="pay-note-${user.id}" rows="2" placeholder="Ödeme ile ilgili notlar..."></textarea>
              </div>
              <button type="submit" class="btn btn-info btn-sm w-100">
                <i class="fa-solid fa-save me-1"></i> Ödemeyi Kaydet
              </button>
            </form>
          </div>
          <!-- Sağ Kısım: Geçmiş Ödemeler Tablosu -->
          <div class="col-md-8">
            <h6 class="text-info mb-3"><i class="fa-solid fa-history me-1"></i> Geçmiş Ödemeler</h6>
            <div class="table-responsive" style="max-height: 250px; overflow-y: auto;">
              <table class="table table-sm table-striped table-bordered align-middle text-nowrap mb-0" style="font-size: 0.85rem;">
                <thead class="table-dark">
                  <tr>
                    <th>Tarih</th>
                    <th>Paket</th>
                    <th>Süre</th>
                    <th>Tutar</th>
                    <th>Not</th>
                  </tr>
                </thead>
                <tbody id="payments-tbody-${user.id}">
                  <tr>
                    <td colspan="5" class="text-center py-3 text-muted">
                      Henüz ödeme kaydı bulunmuyor.
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </td>
    `;

    tbody.appendChild(tr);
    tbody.appendChild(payTr);
  });
}

function adminFilterUsers() {
  const query = document.getElementById("admin-search-user").value.toLowerCase().trim();
  const filtered = adminUsersList.filter(user =>
    user.username.toLowerCase().includes(query) ||
    (user.name_surname && user.name_surname.toLowerCase().includes(query))
  );
  adminRenderUsers(filtered);
}

async function adminUpdateUser(userId) {
  const pkgVal = document.getElementById(`admin-pkg-${userId}`).value;
  const statusVal = parseInt(document.getElementById(`admin-status-${userId}`).value, 10);

  showLoading("Kullanıcı güncelleniyor...");
  try {
    const res = await ipcRenderer.invoke("admin-update-user", { userId, packageType: pkgVal, status: statusVal });
    hideLoading();
    if (res.success) {
      alert("Kullanıcı başarıyla güncellendi!");
      // update local state
      const user = adminUsersList.find(u => u.id === userId);
      if (user) {
        user.package_type = pkgVal;
        user.status = statusVal;
      }
    } else {
      alert("Hata: " + res.error);
    }
  } catch (e) {
    hideLoading();
    console.error("adminUpdateUser error", e);
    alert("Hata: " + e.message);
  }
}

async function adminResetCpu(userId) {
  if (!confirm("Bu kullanıcının CPU ID kaydını sıfırlamak istediğinize emin misiniz? Kullanıcı ilk giriş yaptığı başka bir bilgisayarda lisanslanabilecektir.")) return;

  showLoading("İşlemci kaydı sıfırlanıyor...");
  try {
    const res = await ipcRenderer.invoke("admin-reset-cpu", userId);
    hideLoading();
    if (res.success) {
      alert("İşlemci kaydı başarıyla sıfırlandı!");
      adminLoadUsers();
    } else {
      alert("Hata: " + res.error);
    }
  } catch (e) {
    hideLoading();
    console.error("adminResetCpu error", e);
    alert("Hata: " + e.message);
  }
}

async function adminDeleteUser(userId) {
  if (!confirm("Bu kullanıcıyı tamamen silmek istediğinize emin misiniz? Bu işlem geri alınamaz!")) return;

  showLoading("Kullanıcı siliniyor...");
  try {
    const res = await ipcRenderer.invoke("admin-delete-user", userId);
    hideLoading();
    if (res.success) {
      alert("Kullanıcı başarıyla silindi!");
      adminLoadUsers();
    } else {
      alert("Hata: " + res.error);
    }
  } catch (e) {
    hideLoading();
    console.error("adminDeleteUser error", e);
    alert("Hata: " + e.message);
  }
}

async function toggleUserPayments(userId) {
  const rowId = `user-payments-row-${userId}`;
  const el = document.getElementById(rowId);
  if (!el) return;

  if (el.style.display === "none" || el.style.display === "") {
    el.style.display = "table-row";
    await loadUserPaymentsList(userId);
  } else {
    el.style.display = "none";
  }
}

async function loadUserPaymentsList(userId) {
  const tbody = document.getElementById(`payments-tbody-${userId}`);
  if (!tbody) return;

  tbody.innerHTML = `
    <tr>
      <td colspan="5" class="text-center py-3">
        <div class="spinner-border spinner-border-sm text-info"></div> Yükleniyor...
      </td>
    </tr>
  `;

  try {
    const res = await ipcRenderer.invoke("admin-get-payments", userId);
    if (res.success) {
      tbody.innerHTML = "";
      if (res.payments.length === 0) {
        tbody.innerHTML = `
          <tr>
            <td colspan="5" class="text-center py-3 text-muted">
              Henüz ödeme kaydı bulunmuyor.
            </td>
          </tr>
        `;
        return;
      }
      res.payments.forEach(pay => {
        const d = new Date(pay.created_at);
        const dateStr = d.toLocaleDateString("tr-TR") + " " + d.toLocaleTimeString("tr-TR", { hour: '2-digit', minute: '2-digit' });
        const amountStr = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" }).format(pay.amount);

        const tr = document.createElement("tr");
        tr.innerHTML = `
          <td>${dateStr}</td>
          <td><span class="badge bg-secondary">${pay.package_type}</span></td>
          <td>${pay.months} Ay</td>
          <td><strong>${amountStr}</strong></td>
          <td style="max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${pay.payment_note || ''}">
            ${pay.payment_note || '-'}
          </td>
        `;
        tbody.appendChild(tr);
      });
    } else {
      tbody.innerHTML = `<tr><td colspan="5" class="text-center text-danger py-3">Hata: ${res.error}</td></tr>`;
    }
  } catch (e) {
    console.error("loadUserPaymentsList error", e);
    tbody.innerHTML = `<tr><td colspan="5" class="text-center text-danger py-3">Hata: ${e.message}</td></tr>`;
  }
}

async function submitUserPayment(event, userId) {
  if (event) event.preventDefault();

  const packageType = document.getElementById(`pay-pkg-${userId}`).value;
  const months = parseInt(document.getElementById(`pay-months-${userId}`).value, 10);
  const amountVal = document.getElementById(`pay-amount-${userId}`).value;
  const paymentNote = document.getElementById(`pay-note-${userId}`).value.trim();

  if (!amountVal) {
    alert("Lütfen ödeme tutarını girin.");
    return;
  }

  const amount = parseFloat(amountVal);

  showLoading("Ödeme kaydediliyor...");
  try {
    const res = await ipcRenderer.invoke("admin-add-payment", {
      userId,
      packageType,
      months,
      amount,
      paymentNote
    });
    hideLoading();

    if (res.success) {
      alert("Ödeme kaydı başarıyla eklendi!");

      // Formu temizle
      document.getElementById(`pay-amount-${userId}`).value = "";
      document.getElementById(`pay-note-${userId}`).value = "";

      // Arayüzdeki paket seçeneğini güncelle
      const adminPkgSelect = document.getElementById(`admin-pkg-${userId}`);
      if (adminPkgSelect) {
        adminPkgSelect.value = packageType;
      }

      // Yerel durum listesini güncelle
      const localUser = adminUsersList.find(u => u.id === userId);
      if (localUser) {
        localUser.package_type = packageType;
      }

      // Ödemeleri yeniden yükle
      await loadUserPaymentsList(userId);
    } else {
      alert("Hata: " + res.error);
    }
  } catch (e) {
    hideLoading();
    console.error("submitUserPayment error", e);
    alert("Hata: " + e.message);
  }
}


// ---- OTP VISUAL CROP SELECTOR LOGIC ----
let ocrThrottleTimeout = null;
let cropSelectorInitialized = false;

async function getEmulatorWindowScreenshot() {
  const windowTitle = document.getElementById("tramer-otp-window-title").value.trim();
  if (!windowTitle) {
    alert("Lütfen önce emülatör pencere adını girin.");
    return;
  }

  showLoading("Emülatör penceresi yakalanıyor...");

  try {
    const result = await ipcRenderer.invoke("get-emulator-window-screenshot", {
      otpWindowTitle: windowTitle
    });

    hideLoading();

    if (!result.success) {
      alert("Hata: " + result.error);
      return;
    }

    const container = document.getElementById("otp-crop-selector-container");
    const screenshotImg = document.getElementById("otp-full-screenshot");

    container.style.display = "block";
    screenshotImg.src = result.dataUrl;

    screenshotImg.onload = () => {
      initOtpCropSelector();
    };

  } catch (err) {
    hideLoading();
    alert("Ekran görüntüsü alınamadı: " + err.message);
  }
}

function initOtpCropSelector() {
  const screenshotImg = document.getElementById("otp-full-screenshot");
  const cropBox = document.getElementById("otp-crop-box");
  const cropWrapper = document.getElementById("otp-crop-wrapper");

  if (!screenshotImg || !cropBox || !cropWrapper) return;

  const naturalWidth = screenshotImg.naturalWidth;
  const naturalHeight = screenshotImg.naturalHeight;

  let x = Number(document.getElementById("tramer-otp-crop-x").value) || 0;
  let y = Number(document.getElementById("tramer-otp-crop-y").value) || 0;
  let w = Number(document.getElementById("tramer-otp-crop-width").value) || 0;
  let h = Number(document.getElementById("tramer-otp-crop-height").value) || 0;

  // Default values centered if they are zero
  if (w <= 0 || h <= 0) {
    w = 120;
    h = 45;
    x = Math.max(0, Math.round((naturalWidth - w) / 2));
    y = Math.max(0, Math.round((naturalHeight - h) / 2));

    document.getElementById("tramer-otp-crop-x").value = x;
    document.getElementById("tramer-otp-crop-y").value = y;
    document.getElementById("tramer-otp-crop-width").value = w;
    document.getElementById("tramer-otp-crop-height").value = h;
  }

  updateCropBoxFromInputs();

  if (cropSelectorInitialized) {
    previewTramerOtpCapture(true);
    return;
  }

  let isDraggingBox = false;
  let activeHandle = null;
  let startMouseX = 0, startMouseY = 0;
  let startBoxLeft = 0, startBoxTop = 0;
  let startBoxWidth = 0, startBoxHeight = 0;

  cropBox.addEventListener("mousedown", (e) => {
    if (e.target.classList.contains("otp-handle")) return;
    e.preventDefault();
    isDraggingBox = true;
    startMouseX = e.clientX;
    startMouseY = e.clientY;
    startBoxLeft = parseFloat(cropBox.style.left) || 0;
    startBoxTop = parseFloat(cropBox.style.top) || 0;

    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", onMouseUp);
  });

  cropBox.querySelectorAll(".otp-handle").forEach(handle => {
    handle.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();

      if (handle.classList.contains("handle-nw")) activeHandle = "nw";
      else if (handle.classList.contains("handle-ne")) activeHandle = "ne";
      else if (handle.classList.contains("handle-sw")) activeHandle = "sw";
      else if (handle.classList.contains("handle-se")) activeHandle = "se";

      startMouseX = e.clientX;
      startMouseY = e.clientY;
      startBoxLeft = parseFloat(cropBox.style.left) || 0;
      startBoxTop = parseFloat(cropBox.style.top) || 0;
      startBoxWidth = parseFloat(cropBox.style.width) || 0;
      startBoxHeight = parseFloat(cropBox.style.height) || 0;

      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
    });
  });

  function onMouseMove(e) {
    const dx = e.clientX - startMouseX;
    const dy = e.clientY - startMouseY;

    const wrapperWidth = cropWrapper.clientWidth;
    const wrapperHeight = cropWrapper.clientHeight;

    if (isDraggingBox) {
      let newLeft = startBoxLeft + dx;
      let newTop = startBoxTop + dy;
      const boxWidth = parseFloat(cropBox.style.width) || 0;
      const boxHeight = parseFloat(cropBox.style.height) || 0;

      if (newLeft < 0) newLeft = 0;
      if (newTop < 0) newTop = 0;
      if (newLeft + boxWidth > wrapperWidth) newLeft = wrapperWidth - boxWidth;
      if (newTop + boxHeight > wrapperHeight) newTop = wrapperHeight - boxHeight;

      cropBox.style.left = newLeft + "px";
      cropBox.style.top = newTop + "px";

      updateInputsFromCropBox();
    } else if (activeHandle) {
      let newLeft = startBoxLeft;
      let newTop = startBoxTop;
      let newWidth = startBoxWidth;
      let newHeight = startBoxHeight;

      const minSize = 15;

      if (activeHandle === "nw") {
        newLeft = startBoxLeft + dx;
        newTop = startBoxTop + dy;
        newWidth = startBoxWidth - dx;
        newHeight = startBoxHeight - dy;

        if (newWidth < minSize) {
          newLeft = startBoxLeft + startBoxWidth - minSize;
          newWidth = minSize;
        }
        if (newHeight < minSize) {
          newTop = startBoxTop + startBoxHeight - minSize;
          newHeight = minSize;
        }
        if (newLeft < 0) {
          newWidth += newLeft;
          newLeft = 0;
        }
        if (newTop < 0) {
          newHeight += newTop;
          newTop = 0;
        }
      } else if (activeHandle === "ne") {
        newTop = startBoxTop + dy;
        newWidth = startBoxWidth + dx;
        newHeight = startBoxHeight - dy;

        if (newWidth < minSize) newWidth = minSize;
        if (newHeight < minSize) {
          newTop = startBoxTop + startBoxHeight - minSize;
          newHeight = minSize;
        }
        if (newLeft + newWidth > wrapperWidth) newWidth = wrapperWidth - newLeft;
        if (newTop < 0) {
          newHeight += newTop;
          newTop = 0;
        }
      } else if (activeHandle === "sw") {
        newLeft = startBoxLeft + dx;
        newWidth = startBoxWidth - dx;
        newHeight = startBoxHeight + dy;

        if (newWidth < minSize) {
          newLeft = startBoxLeft + startBoxWidth - minSize;
          newWidth = minSize;
        }
        if (newHeight < minSize) newHeight = minSize;
        if (newLeft < 0) {
          newWidth += newLeft;
          newLeft = 0;
        }
        if (newTop + newHeight > wrapperHeight) newHeight = wrapperHeight - newTop;
      } else if (activeHandle === "se") {
        newWidth = startBoxWidth + dx;
        newHeight = startBoxHeight + dy;

        if (newWidth < minSize) newWidth = minSize;
        if (newHeight < minSize) newHeight = minSize;
        if (newLeft + newWidth > wrapperWidth) newWidth = wrapperWidth - newLeft;
        if (newTop + newHeight > wrapperHeight) newHeight = wrapperHeight - newTop;
      }

      cropBox.style.left = newLeft + "px";
      cropBox.style.top = newTop + "px";
      cropBox.style.width = newWidth + "px";
      cropBox.style.height = newHeight + "px";

      updateInputsFromCropBox();
    }
  }

  function onMouseUp() {
    isDraggingBox = false;
    activeHandle = null;
    document.removeEventListener("mousemove", onMouseMove);
    document.removeEventListener("mouseup", onMouseUp);

    previewTramerOtpCapture(true);
  }

  cropSelectorInitialized = true;
  previewTramerOtpCapture(true);
}

function updateCropBoxFromInputs() {
  const screenshotImg = document.getElementById("otp-full-screenshot");
  const cropBox = document.getElementById("otp-crop-box");
  if (!screenshotImg || !cropBox) return;

  const naturalWidth = screenshotImg.naturalWidth;
  const naturalHeight = screenshotImg.naturalHeight;
  const displayWidth = screenshotImg.clientWidth;
  const displayHeight = screenshotImg.clientHeight;

  if (!displayWidth || !displayHeight || !naturalWidth || !naturalHeight) return;

  const scaleX = displayWidth / naturalWidth;
  const scaleY = displayHeight / naturalHeight;

  const x = Number(document.getElementById("tramer-otp-crop-x").value) || 0;
  const y = Number(document.getElementById("tramer-otp-crop-y").value) || 0;
  const w = Number(document.getElementById("tramer-otp-crop-width").value) || 0;
  const h = Number(document.getElementById("tramer-otp-crop-height").value) || 0;

  cropBox.style.left = (x * scaleX) + "px";
  cropBox.style.top = (y * scaleY) + "px";
  cropBox.style.width = (w * scaleX) + "px";
  cropBox.style.height = (h * scaleY) + "px";
}

function updateInputsFromCropBox() {
  const screenshotImg = document.getElementById("otp-full-screenshot");
  const cropBox = document.getElementById("otp-crop-box");

  const naturalWidth = screenshotImg.naturalWidth;
  const naturalHeight = screenshotImg.naturalHeight;
  const displayWidth = screenshotImg.clientWidth;
  const displayHeight = screenshotImg.clientHeight;

  if (!displayWidth || !displayHeight || !naturalWidth || !naturalHeight) return;

  const scaleX = naturalWidth / displayWidth;
  const scaleY = naturalHeight / displayHeight;

  const cssLeft = parseFloat(cropBox.style.left) || 0;
  const cssTop = parseFloat(cropBox.style.top) || 0;
  const cssWidth = parseFloat(cropBox.style.width) || 0;
  const cssHeight = parseFloat(cropBox.style.height) || 0;

  const x = Math.max(0, Math.round(cssLeft * scaleX));
  const y = Math.max(0, Math.round(cssTop * scaleY));
  const w = Math.max(1, Math.round(cssWidth * scaleX));
  const h = Math.max(1, Math.round(cssHeight * scaleY));

  document.getElementById("tramer-otp-crop-x").value = x;
  document.getElementById("tramer-otp-crop-y").value = y;
  document.getElementById("tramer-otp-crop-width").value = w;
  document.getElementById("tramer-otp-crop-height").value = h;

  if (ocrThrottleTimeout) clearTimeout(ocrThrottleTimeout);
  ocrThrottleTimeout = setTimeout(() => {
    previewTramerOtpCapture(true);
  }, 150);
}

function setupOtpCropInputListeners() {
  ["tramer-otp-crop-x", "tramer-otp-crop-y", "tramer-otp-crop-width", "tramer-otp-crop-height"].forEach(id => {
    const input = document.getElementById(id);
    if (input) {
      input.addEventListener("input", () => {
        updateCropBoxFromInputs();
        if (ocrThrottleTimeout) clearTimeout(ocrThrottleTimeout);
        ocrThrottleTimeout = setTimeout(() => {
          previewTramerOtpCapture(true);
        }, 150);
      });
    }
  });

  window.addEventListener("resize", () => {
    updateCropBoxFromInputs();
  });
}

// App Initialization
function initializeApp() {
  console.log("initializeApp: starting UI initialization...");
  loadSettings().catch(e => console.error("initializeApp: loadSettings failed:", e));
  loadTramerSettings().catch(e => console.error("initializeApp: loadTramerSettings failed:", e));
  loadUserSettings().catch(e => console.error("initializeApp: loadUserSettings failed:", e));

  try {
    setupOtpCropInputListeners();
  } catch (err) {
    console.error("initializeApp: setupOtpCropInputListeners failed:", err);
  }

  try {
    initPdfMergePage();
  } catch (err) {
    console.error("initializeApp: initPdfMergePage failed:", err);
  }

  try {
    initAdaPbsSplitter();
  } catch (err) {
    console.error("initializeApp: initAdaPbsSplitter failed:", err);
  }

  try {
    initAnkGroupPotusSplitter();
  } catch (err) {
    console.error("initializeApp: initAnkGroupPotusSplitter failed:", err);
  }

  // ADA PBS Webview — dark mode: her sayfa yüklemesinde dark modeyse CSS enjekte et
  try {
    const adaPbsWv = document.getElementById("ada-pbs-webview");
    if (adaPbsWv) {
      const applyAdaPbsDark = async () => {
        try {
          const settings = await ipcRenderer.invoke("get-tramer-settings");
          if (settings && settings.darkMode) {
            applyDarkToWebview(adaPbsWv);
          }
        } catch (e) {
          console.error("ADA PBS dark mode apply error:", e);
        }
      };
      adaPbsWv.addEventListener("dom-ready", applyAdaPbsDark);
      adaPbsWv.addEventListener("did-finish-load", applyAdaPbsDark);
    }
  } catch (err) {
    console.error("initializeApp: ADA PBS webview dark mode setup failed:", err);
  }

  // ANK GROUP Potus Webview — dark mode sync & interaction tracking
  try {
    const potusWv = document.getElementById("ank-group-potus-webview");
    if (potusWv) {

      // Sync Potus site's own dark mode switch with Kokpit's dark mode setting
      // We do NOT use dark reader / CSS injection on this site — it has its own dark mode
      const syncPotusDarkMode = async () => {
        try {
          // darkMode is stored in tramer settings, not user settings
          const tramerSettings = await ipcRenderer.invoke("get-tramer-settings");
          const kokpitIsDark = Boolean(tramerSettings && tramerSettings.darkMode);
          const syncScript = `
            (function() {
              try {
                var sw = document.getElementById('switchDark');
                if (!sw) return 'no-switch';
                var isChecked = sw.checked;
                if (${kokpitIsDark} === isChecked) return 'in-sync';
                // Directly set the checked property and fire events
                // (Bootstrap custom switch listens for change event on the input)
                sw.checked = ${kokpitIsDark};
                sw.dispatchEvent(new Event('change', {bubbles: true}));
                sw.dispatchEvent(new Event('input', {bubbles: true}));
                return 'toggled-to-' + ${kokpitIsDark};
              } catch(e) { return 'error: ' + e.message; }
            })()
          `;
          const result = await potusWv.executeJavaScript(syncScript);
          console.log("Potus dark mode sync result:", result);
        } catch (e) {
          console.error("Potus dark mode sync error:", e);
        }
      };

      // Immediately check if already logged in and notify — also sync dark mode
      const checkPotusState = async () => {
        try {
          const currentUrl = potusWv.getURL ? potusWv.getURL() : "";
          const isLoggedInPage = currentUrl.includes("mutabakat") &&
            !currentUrl.includes("giris") &&
            !currentUrl.includes("Login") &&
            !currentUrl.includes("Account");

          if (isLoggedInPage) {
            // Quick DOM check to confirm
            const hasNavbar = await potusWv.executeJavaScript(
              "!!document.querySelector('.navbar-right')"
            ).catch(() => false);

            if (hasNavbar) {
              if (!window.__potusLoginNotified) {
                window.__potusLoginNotified = true;
                showNotification("ANK GROUP Potus CRM zaten açık ve kullanıma hazır", "success");
              }
              // Sync dark mode now that we know the page is ready
              syncPotusDarkMode();
            }
          } else if (currentUrl.includes("giris") || currentUrl.includes("Login") || currentUrl.includes("Account")) {
            window.__potusLoginNotified = false;
          } else if (currentUrl && !currentUrl.includes("about:blank")) {
            // Could be a dashboard/other page — still try to sync dark mode
            syncPotusDarkMode();
          }
        } catch(e) {
          console.error("Potus state check error:", e);
        }
      };

      const injectInteractionScript = () => {
        const script = `
          (function() {
            try {
              if (window.__potusInteractionBound) return;
              window.__potusInteractionBound = true;
              const notifyHost = () => {
                console.log('potus-interaction');
              };
              document.addEventListener('click', notifyHost);
              document.addEventListener('keypress', notifyHost);
              document.addEventListener('mousedown', notifyHost);
            } catch(e){}
          })()
        `;
        potusWv.executeJavaScript(script).catch(e => {});
      };

      potusWv.addEventListener("dom-ready", () => {
        injectInteractionScript();
        checkPotusState();
      });
      potusWv.addEventListener("did-finish-load", () => {
        injectInteractionScript();
        checkPotusState();
      });
      potusWv.addEventListener("did-stop-loading", () => {
        updatePotusInteraction();
        checkPotusState();
      });
      potusWv.addEventListener("console-message", (e) => {
        if (e.message === "potus-interaction") {
          updatePotusInteraction();
        }
      });

      // Expose for use in other functions (e.g. runAnkGroupPotusLogin)
      window.__syncPotusDarkMode = syncPotusDarkMode;
    }
  } catch (err) {
    console.error("initializeApp: Potus webview setup failed:", err);
  }


  try {
    ipcRenderer.invoke("get-user-settings").then(settings => {
      if (settings && settings.mainAgency) {
        checkAgencyForAdaPbs(settings.mainAgency);

        // Sigorta Shop ANK GROUP kullanıcıları için uyarı modalını göster
        if (settings.mainAgency.includes("Sigorta Shop")) {
          const modal = document.getElementById("sigortaShopWarningModal");
          if (modal) {
            modal.style.display = "flex";
          }
        }
      }
    }).catch(e => console.error("initializeApp: get-user-settings check failed:", e));
  } catch (err) {
    console.error("initializeApp: get-user-settings check catch error:", err);
  }

  try {
    renderPlatformQueriesList();
    const dropdownEl = document.getElementById("platform-queries-dropdown");
    if (dropdownEl) {
      dropdownEl.addEventListener("show.bs.dropdown", () => {
        renderPlatformQueriesList();
      });
    }
  } catch (err) {
    console.error("initializeApp: renderPlatformQueriesList failed:", err);
  }

  try {
    startQuickAppStatusCheck();
  } catch (err) {
    console.error("initializeApp: startQuickAppStatusCheck failed:", err);
  }
}

if (document.readyState === "loading") {
  console.log("document.readyState is 'loading', registering DOMContentLoaded listener...");
  document.addEventListener("DOMContentLoaded", initializeApp);
} else {
  console.log("document.readyState is '" + document.readyState + "', running initializeApp immediately...");
  initializeApp();
}

window.addEventListener("load", () => {
  console.log("window load event fired.");
  ipcRenderer.invoke("get-user-settings").then(settings => {
    if (settings && settings.mainAgency) {
      checkAgencyForAdaPbs(settings.mainAgency);
    }
  }).catch(e => console.error("window load agency check error:", e));
});

// =========================================================
// PDF BİRLEŞTİRME (PDF MERGER) FRONTEND İŞLEMLERİ
// =========================================================

// ─────────────────────────────────────────────────────────────────────────────
// PANODAN PDF YAPISTIRMA  !!! KALDIRMA !!!
//
// Neden IPC kullanılıyor (renderer'dan doğrudan clipboard değil):
//   Electron'un JS clipboard API'si Windows CF_HDROP formatını okuyamıyor.
//   Main process (main.js → get-clipboard-files handler) PowerShell aracılığıyla
//   System.Windows.Forms.Clipboard.GetFileDropList() çağırır — kesin çalışır.
//
// Kullanım: Everything/Explorer'da PDF seç → Ctrl+C → bu sayfada Ctrl+V
// ─────────────────────────────────────────────────────────────────────────────

// Ctrl+V ile veya butonla çağrılır — async çünkü IPC çağrısı yapıyor
async function pasteClipboardPdfs() {
  const btn = document.getElementById('pdf-paste-clipboard-btn');

  // Butonu "yükleniyor" durumuna getir
  let origHTML = '';
  if (btn) {
    origHTML = btn.innerHTML;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin me-1"></i> Pano okunuyor...';
    btn.disabled = true;
  }

  try {
    // Main process'ten dosya listesini al (PowerShell ile CF_HDROP okur)
    const allPaths = await ipcRenderer.invoke('get-clipboard-files');
    const pdfPaths = (allPaths || []).filter(p => p.toLowerCase().endsWith('.pdf'));

    if (pdfPaths.length === 0) {
      if (btn) {
        btn.innerHTML = '<i class="fa-solid fa-xmark me-1"></i> Panoda PDF yok';
        btn.classList.add('btn-danger');
        btn.classList.remove('btn-outline-secondary');
        setTimeout(() => {
          btn.innerHTML = origHTML;
          btn.classList.remove('btn-danger');
          btn.classList.add('btn-outline-secondary');
          btn.disabled = false;
        }, 2500);
      }
      return;
    }

    handlePdfPaths(pdfPaths);
  } catch (e) {
    console.error('pasteClipboardPdfs error:', e);
  } finally {
    if (btn) {
      btn.innerHTML = origHTML;
      btn.disabled = false;
    }
  }
}

let pdfFiles = [];
let pdfIdCounter = 0;

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// PDF DROP ZONE — ANA SAYFA  !!! BU BLOĞU DEĞİŞTİRME !!!
//
// ÇALIŞAN YÖNTEM: CAPTURING PHASE + stopImmediatePropagation
//
// NEDEN CAPTURING PHASE (true)?
//   Event akışı: window(capture)→document(capture)→dropzone(capture)→child(capture)→...
//   Capturing phase'de dropzone, child elementlerden ÖNCE event'i yakalar.
//   Böylece child element'in mouse/drag state'i ile çakışma olmaz.
//
// NEDEN stopImmediatePropagation?
//   Event'in hem aşağı (child'lara) hem de diğer handler'lara ulaşmasını keser.
//   Global window handler'ların dropzone event'lerine müdahale etmesini engeller.
//
// GLOBAL WINDOW HANDLER'LAR:
//   Sadece dropzone DIŞI alanlarda çalışır (!dropZone.contains(e.target) kontrolü).
//   Bu sayede dropzone içine gelince sadece dropzone'un capturing handler'ı çalışır.
//
// BU YÖNTEM KULLANICININ ONAYLADIĞI — ÇALIŞIYOR — DEĞİŞTİRME!
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function initPdfMergePage() {
  const dropZone = document.getElementById("pdf-drop-zone");
  if (!dropZone) return;

  // Tıklama ile dosya seçme — IPC üzerinden native openDialog tetikler
  // (Buton tıklamaları burada da çalışır; buton kendi onclick'ini stopPropagation ile işler)
  dropZone.addEventListener("click", async () => {
    try {
      const result = await ipcRenderer.invoke('select-pdf-files');
      if (result && !result.canceled && result.filePaths.length > 0) {
        handlePdfPaths(result.filePaths);
      }
    } catch (err) {
      console.error("Select PDF files dialog error:", err);
    }
  });

  // Ctrl+V: Pano'dan PDF yapıştırma
  // Admin olarak çalışan uygulamada sürükle-bırak UIPI nedeniyle çalışmaz.
  // Ctrl+C ile kopyalanan dosyaları Ctrl+V ile yapıştırabilirsin.
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'v') {
      // Sadece PDF birleştirme sayfası görünürken çalış
      const pdfPage = document.getElementById('pdf-merge-page');
      if (pdfPage && pdfPage.style.display !== 'none' && pdfPage.offsetParent !== null) {
        e.preventDefault();
        pasteClipboardPdfs();
      }
    }
  });

  // CAPTURING PHASE (true) — global handler'lardan ÖNCE tetiklenir
  dropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    dropZone.classList.add("dragover");
    e.dataTransfer.dropEffect = "copy";
  }, true);

  dropZone.addEventListener("dragenter", (e) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    dropZone.classList.add("dragover");
  }, true);

  dropZone.addEventListener("dragleave", (e) => {
    e.stopImmediatePropagation();
    // relatedTarget: imlecin gittiği element. Dropzone içindeyse class kaldırma.
    if (!dropZone.contains(e.relatedTarget)) {
      dropZone.classList.remove("dragover");
    }
  }, true);

  dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    dropZone.classList.remove("dragover");
    const paths = extractPathsFromDrop(e);
    if (paths.length > 0) {
      handlePdfPaths(paths);
    }
  }, true);

  // Global window handler — SADECE dropzone DIŞI alanlar için
  // (dropzone içine gelince capturing handler zaten stopImmediatePropagation yapıyor)
  window.addEventListener("dragover", (e) => {
    if (!dropZone.contains(e.target)) {
      e.preventDefault();
    }
  }, false);
  window.addEventListener("drop", (e) => {
    if (!dropZone.contains(e.target)) {
      e.preventDefault();
    }
  }, false);

  // Sıralanabilir liste olayları
  initPdfSortableList();
}

/**
 * ELECTRON DRAG-AND-DROP FILE PATH EXTRACTION
 * NOTE: DO NOT MODIFY THIS LOGIC. IT IS CRITICAL FOR PDF DRAG-AND-DROP MERGING.
 * We prioritize direct `file.path` (standard Electron behavior) and fall back to
 * `webUtils.getPathForFile` for compatibility.
 */
function extractPathsFromDrop(e) {
  const paths = [];
  const files = e.dataTransfer.files;
  if (!files || files.length === 0) return paths;

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    let filePath = "";

    // 1st priority: Direct file.path (standard Electron custom property, very reliable)
    if (file.path) {
      filePath = file.path;
    }
    
    // 2nd priority: Electron webUtils (Electron 32+)
    if (!filePath && typeof webUtils !== "undefined" && webUtils && typeof webUtils.getPathForFile === "function") {
      try {
        filePath = webUtils.getPathForFile(file) || "";
      } catch (err) {
        console.warn("webUtils.getPathForFile error:", err);
      }
    }

    // 3rd priority: webkitGetAsEntry fallback
    if (!filePath && e.dataTransfer.items && e.dataTransfer.items[i]) {
      try {
        const entry = e.dataTransfer.items[i].webkitGetAsEntry && e.dataTransfer.items[i].webkitGetAsEntry();
        if (entry && entry.fullPath) filePath = entry.fullPath;
      } catch (_) { }
    }

    if (filePath) {
      paths.push(filePath);
    } else {
      console.warn(`Dropped file '${file.name}' için yol çözümlenemedi.`);
    }
  }
  return paths;
}

function handlePdfPaths(paths) {
  const fsNode = require("fs");
  const pathNode = require("path");
  let invalidFilesCount = 0;

  for (let i = 0; i < paths.length; i++) {
    const filePath = paths[i];
    if (!filePath.toLowerCase().endsWith(".pdf")) {
      invalidFilesCount++;
      continue;
    }

    try {
      const cleanPath = pathNode.normalize(filePath.trim());
      if (!fsNode.existsSync(cleanPath)) {
        console.warn(`File path does not exist on disk: ${cleanPath}`);
        continue;
      }

      const stats = fsNode.statSync(cleanPath);
      pdfIdCounter++;

      const fileItem = {
        id: pdfIdCounter,
        name: pathNode.basename(cleanPath),
        path: cleanPath,
        size: stats.size,
        removeFirstPage: false
      };

      console.log("PDF added path:", fileItem.path);

      pdfFiles.push(fileItem);
      renderPdfItem(fileItem);
    } catch (err) {
      console.error("Error reading file metadata for path:", filePath, err);
      invalidFilesCount++;
    }
  }

  if (invalidFilesCount > 0) {
    alert(`${invalidFilesCount} dosya yüklenemedi (PDF formatında olduğundan ve mevcut olduğundan emin olun).`);
  }

  updatePdfCount();
}

function renderPdfItem(fileItem) {
  const listContainer = document.getElementById("pdf-sortable-list");
  if (!listContainer) return;

  const card = document.createElement("div");
  card.className = "pdf-item-card";
  card.setAttribute("draggable", "true");
  card.setAttribute("data-id", fileItem.id);

  // Dosya boyutunu hesapla
  const sizeKb = (fileItem.size / 1024).toFixed(1);
  const displaySize = sizeKb > 1024 ? (sizeKb / 1024).toFixed(1) + " MB" : sizeKb + " KB";

  card.innerHTML = `
    <i class="fa-solid fa-grip-lines pdf-drag-handle me-2"></i>
    <div class="pdf-preview-thumbnail" id="pdf-thumb-${fileItem.id}">
      <div class="spinner-border spinner-border-sm text-light"></div>
    </div>
    <div class="flex-grow-1 min-w-0">
      <div class="text-truncate fw-bold mb-0 text-body" style="font-size: 0.92rem;" title="${fileItem.name}">${fileItem.name}</div>
      <div class="d-flex align-items-center gap-3 mt-1 flex-wrap">
        <small class="text-muted" style="font-size: 0.75rem;">${displaySize}</small>
        <div class="form-check mb-0 d-flex align-items-center" style="min-height: auto; padding-left: 0;">
          <input class="form-check-input pdf-remove-first-cb me-1" type="checkbox" id="cb-remove-first-${fileItem.id}" data-id="${fileItem.id}" style="cursor: pointer; width: 0.85em; height: 0.85em; margin-top: 0;">
          <label class="form-check-label text-warning cursor-pointer" for="cb-remove-first-${fileItem.id}" style="font-size: 0.72rem; user-select: none; font-weight: 600;">
            <i class="fa-solid fa-rectangle-ad me-1"></i>1. Sayfayı Kaldır (Reklam)
          </label>
        </div>
      </div>
    </div>
    <button class="btn btn-link text-secondary p-1 pdf-remove-btn animate-btn" onclick="removePdf(${fileItem.id})">
      <i class="fa-solid fa-xmark"></i>
    </button>
  `;

  listContainer.appendChild(card);

  // Checkbox change listener
  const cb = card.querySelector(`.pdf-remove-first-cb`);
  if (cb) {
    cb.addEventListener("change", (e) => {
      const id = parseInt(e.target.getAttribute("data-id"));
      const found = pdfFiles.find((f) => f.id === id);
      if (found) {
        found.removeFirstPage = e.target.checked;
        console.log(`PDF id ${id} removeFirstPage flag:`, found.removeFirstPage);
      }
    });
  }

  // PDF.js ile ilk sayfa ön izlemesini asenkron oluştur
  const thumbEl = document.getElementById(`pdf-thumb-${fileItem.id}`);
  if (window.pdfjsLib) {
    generatePdfThumbnail(fileItem.path, thumbEl);
  } else {
    // PDF.js yüklenememişse yedek ikon koy
    thumbEl.innerHTML = `<i class="fa-solid fa-file-pdf pdf-preview-icon"></i>`;
  }
}

async function generatePdfThumbnail(filePath, containerEl) {
  try {
    const fsNode = require("fs");
    const buffer = fsNode.readFileSync(filePath);
    const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const page = await pdf.getPage(1);

    const viewport = page.getViewport({ scale: 0.2 });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;

    const context = canvas.getContext("2d");
    await page.render({ canvasContext: context, viewport: viewport }).promise;

    const dataUrl = canvas.toDataURL();
    containerEl.innerHTML = `<img src="${dataUrl}" alt="Önizleme">`;
  } catch (e) {
    console.error("PDF önizleme hatası:", e);
    containerEl.innerHTML = `<i class="fa-solid fa-file-pdf pdf-preview-icon"></i>`;
  }
}

function removePdf(id) {
  pdfFiles = pdfFiles.filter((f) => f.id !== id);
  const card = document.querySelector(`.pdf-item-card[data-id="${id}"]`);
  if (card) {
    card.remove();
  }
  updatePdfCount();
}

function clearPdfList() {
  pdfFiles = [];
  const listContainer = document.getElementById("pdf-sortable-list");
  if (listContainer) {
    listContainer.innerHTML = "";
  }
  updatePdfCount();
}

function updatePdfCount() {
  const countEl = document.getElementById("pdf-count");
  const listSection = document.getElementById("pdf-list-section");

  if (countEl) countEl.textContent = pdfFiles.length;

  if (listSection) {
    listSection.style.display = pdfFiles.length > 0 ? "block" : "none";
  }
}

function initPdfSortableList() {
  const listContainer = document.getElementById("pdf-sortable-list");
  if (!listContainer) return;

  listContainer.addEventListener("dragstart", (e) => {
    const item = e.target.closest(".pdf-item-card");
    if (item) {
      item.classList.add("dragging");
      e.dataTransfer.effectAllowed = "move";
    }
  });

  listContainer.addEventListener("dragend", (e) => {
    const item = e.target.closest(".pdf-item-card");
    if (item) {
      item.classList.remove("dragging");
    }
    reorderPdfListFromDOM();
  });

  listContainer.addEventListener("dragover", (e) => {
    e.preventDefault();
    const draggingItem = listContainer.querySelector(".pdf-item-card.dragging");
    if (!draggingItem) return;

    const siblings = [...listContainer.querySelectorAll(".pdf-item-card:not(.dragging)")];

    let nextSibling = siblings.find((sibling) => {
      const box = sibling.getBoundingClientRect();
      return e.clientY <= box.top + box.height / 2;
    });

    if (nextSibling) {
      listContainer.insertBefore(draggingItem, nextSibling);
    } else {
      listContainer.appendChild(draggingItem);
    }
  });
}

function reorderPdfListFromDOM() {
  const listContainer = document.getElementById("pdf-sortable-list");
  if (!listContainer) return;

  const items = [...listContainer.querySelectorAll(".pdf-item-card")];
  const newOrderedList = [];

  items.forEach((item) => {
    const id = parseInt(item.getAttribute("data-id"));
    const found = pdfFiles.find((f) => f.id === id);
    if (found) {
      newOrderedList.push(found);
    }
  });

  pdfFiles = newOrderedList;
  console.log("New PDF order:", pdfFiles.map(f => f.name));
}

async function mergePdfs() {
  if (pdfFiles.length < 2) {
    alert("Lütfen birleştirmek için en az 2 PDF dosyası ekleyin.");
    return;
  }

  // Map to list of object with path and removeFirstPage flag
  const filesData = pdfFiles.map((f) => ({
    path: f.path,
    removeFirstPage: !!f.removeFirstPage
  }));

  const btn = document.getElementById("btn-merge-pdfs");
  const originalText = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = `<span class="spinner-border spinner-border-sm me-2"></span> PDF'ler Birleştiriliyor...`;

  try {
    const result = await ipcRenderer.invoke("merge-pdfs", filesData);
    if (result && result.success) {
      // Sol alt menü altındaki bildirim alanında başarılı uyarısını verelim
      if (typeof showScannerNotification === "function") {
        showScannerNotification("Dosyalar başarıyla birleştirildi.", "success");
      } else {
        const el = document.getElementById('sidebar-alert');
        if (el) {
          el.innerHTML = `<i class="fa-solid fa-check-circle me-1"></i>Dosyalar başarıyla birleştirildi.`;
          el.className = 'p-2 mt-auto alert-success-custom';
          clearTimeout(el._hideTimer);
          el._hideTimer = setTimeout(() => {
            el.innerHTML = '';
            el.className = 'p-2 mt-auto';
          }, 8000);
        }
      }
      clearPdfList();
      // Birleşen pdf sayfamıza yüklensin
      handlePdfPaths([result.path]);
    } else if (result && result.error) {
      if (result.error !== "Kaydetme işlemi iptal edildi.") {
        if (typeof showScannerNotification === "function") {
          showScannerNotification(`Birleştirme başarısız: ${result.error}`, "error");
        } else {
          alert(`Birleştirme başarısız: ${result.error}`);
        }
      }
    }
  } catch (err) {
    console.error("PDF Merge IPC Error:", err);
    if (typeof showScannerNotification === "function") {
      showScannerNotification(`Birleştirme hatası: ${err.message}`, "error");
    } else {
      alert(`Birleştirme işlemi sırasında beklenmeyen hata oluştu:\n${err.message}`);
    }
  } finally {
    btn.disabled = false;
    btn.innerHTML = originalText;
  }
}

// ── ADA PBS Splitter (Sol/Sağ panel boyutlandırma) ──────────────────────────────────
function initAdaPbsSplitter() {
  const splitter = document.getElementById('ada-pbs-splitter');
  const left = document.getElementById('ada-pbs-webview-pane');
  const webview = document.getElementById('ada-pbs-webview');
  const right = document.getElementById('ada-pbs-panel-pane');
  const container = document.getElementById('ada-pbs-split-container');
  if (!splitter || !left || !right || !container) return;

  let dragging = false, startX = 0, startLeftW = 0;

  splitter.addEventListener('mousedown', (e) => {
    dragging = true;
    startX = e.clientX;
    startLeftW = left.getBoundingClientRect().width;
    splitter.classList.add('dragging');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    // Disable webview pointer events during drag so dragging isn't intercepted by the iframe/webview
    if (webview) webview.style.pointerEvents = 'none';

    e.preventDefault();
  });

  document.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const total = container.getBoundingClientRect().width;
    // Limit left panel width between 250px and total - 250px (accounting for 6px splitter)
    const newLeftW = Math.max(250, Math.min(startLeftW + (e.clientX - startX), total - 250 - 6));
    const newRightW = total - newLeftW - 6;
    left.style.width = newLeftW + 'px';
    left.style.flex = 'none';
    right.style.width = newRightW + 'px';
  });

  document.addEventListener('mouseup', () => {
    if (!dragging) return;
    dragging = false;
    splitter.classList.remove('dragging');
    document.body.style.cursor = '';
    document.body.style.userSelect = '';

    // Re-enable webview pointer events
    if (webview) webview.style.pointerEvents = 'auto';
  });
}

function initAnkGroupPotusSplitter() {
  const splitter = document.getElementById('ank-group-potus-splitter');
  const left = document.getElementById('ank-group-potus-webview-pane');
  const webview = document.getElementById('ank-group-potus-webview');
  const right = document.getElementById('ank-group-potus-panel-pane');
  const container = document.getElementById('ank-group-potus-split-container');
  if (!splitter || !left || !right || !container) return;

  let dragging = false, startX = 0, startLeftW = 0;

  splitter.addEventListener('mousedown', (e) => {
    dragging = true;
    startX = e.clientX;
    startLeftW = left.getBoundingClientRect().width;
    splitter.classList.add('dragging');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    // Disable webview pointer events during drag so dragging isn't intercepted by the iframe/webview
    if (webview) webview.style.pointerEvents = 'none';

    e.preventDefault();
  });

  document.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const total = container.getBoundingClientRect().width;
    // Limit left panel width between 250px and total - 250px (accounting for 6px splitter)
    const newLeftW = Math.max(250, Math.min(startLeftW + (e.clientX - startX), total - 250 - 6));
    const newRightW = total - newLeftW - 6;
    left.style.width = newLeftW + 'px';
    left.style.flex = 'none';
    right.style.width = newRightW + 'px';
  });

  document.addEventListener('mouseup', () => {
    if (!dragging) return;
    dragging = false;
    splitter.classList.remove('dragging');
    document.body.style.cursor = '';
    document.body.style.userSelect = '';

    // Re-enable webview pointer events
    if (webview) webview.style.pointerEvents = 'auto';
  });
}

// ── Panel Göster/Gizle Fonksiyonları (Sağ Panel) ──────────────────────────────
function toggleAdaPbsPanel() {
  const right = document.getElementById('ada-pbs-panel-pane');
  const splitter = document.getElementById('ada-pbs-splitter');
  const left = document.getElementById('ada-pbs-webview-pane');
  if (!right || !splitter || !left) return;

  if (right.style.display !== 'none') {
    right.dataset.savedWidth = right.getBoundingClientRect().width;
    right.style.display = 'none';
    splitter.style.display = 'none';
    left.style.width = '100%';
    left.style.flex = '1';
    
    const btn = document.getElementById('btn-ada-pbs-toggle-panel');
    if (btn) {
      btn.classList.remove('btn-outline-secondary');
      btn.classList.add('btn-secondary');
    }
  } else {
    right.style.display = 'flex';
    splitter.style.display = 'block';
    
    const savedW = right.dataset.savedWidth ? parseFloat(right.dataset.savedWidth) : 360;
    right.style.width = savedW + 'px';
    
    const container = document.getElementById('ada-pbs-split-container');
    if (container) {
      const total = container.getBoundingClientRect().width;
      const leftW = Math.max(250, total - savedW - 6);
      left.style.width = leftW + 'px';
      left.style.flex = 'none';
    }
    
    const btn = document.getElementById('btn-ada-pbs-toggle-panel');
    if (btn) {
      btn.classList.remove('btn-secondary');
      btn.classList.add('btn-outline-secondary');
    }
  }
}

function togglePotusPanel() {
  const right = document.getElementById('ank-group-potus-panel-pane');
  const splitter = document.getElementById('ank-group-potus-splitter');
  const left = document.getElementById('ank-group-potus-webview-pane');
  if (!right || !splitter || !left) return;

  if (right.style.display !== 'none') {
    right.dataset.savedWidth = right.getBoundingClientRect().width;
    right.style.display = 'none';
    splitter.style.display = 'none';
    left.style.width = '100%';
    left.style.flex = '1';
    
    const btn = document.getElementById('btn-potus-toggle-panel');
    if (btn) {
      btn.classList.remove('btn-outline-secondary');
      btn.classList.add('btn-secondary');
    }
  } else {
    right.style.display = 'flex';
    splitter.style.display = 'block';
    
    const savedW = right.dataset.savedWidth ? parseFloat(right.dataset.savedWidth) : 360;
    right.style.width = savedW + 'px';
    
    const container = document.getElementById('ank-group-potus-split-container');
    if (container) {
      const total = container.getBoundingClientRect().width;
      const leftW = Math.max(250, total - savedW - 6);
      left.style.width = leftW + 'px';
      left.style.flex = 'none';
    }
    
    const btn = document.getElementById('btn-potus-toggle-panel');
    if (btn) {
      btn.classList.remove('btn-secondary');
      btn.classList.add('btn-outline-secondary');
    }
  }
}

// ── Hızlı Ayar Yapılandırma Sihirbazı Logic ─────────────────────────────────────────
let wizCurrentStep = 1;
let wizWasSidebarOpen = false;
let wizBackupLoaded = false;

const wizIsTimurlar = () => {
  const agency = document.getElementById("wiz-user-agency").value;
  return agency && agency.includes("Timurlar");
};

function updateWizardUI() {
  // Bütün adımları gizle
  document.querySelectorAll('.wizard-step').forEach(el => el.style.display = 'none');

  // Aktif adımı göster
  const activeStepEl = document.getElementById(`wiz-step-${wizCurrentStep}`);
  if (activeStepEl) activeStepEl.style.display = 'block';

  const progressText = document.getElementById("wiz-progress-text");
  const progressBar = document.getElementById("wiz-progress-bar");
  const prevBtn = document.getElementById("wiz-btn-prev");
  const skipBtn = document.getElementById("wiz-btn-skip");
  const spacer = document.getElementById("wiz-btn-spacer");
  const nextBtn = document.getElementById("wiz-btn-next");

  if (wizIsTimurlar()) {
    // Toplam 5 adım var: 1, 2, 3, 4, 5
    progressText.textContent = `Adım ${wizCurrentStep} / 5`;
    progressBar.style.width = `${(wizCurrentStep / 5) * 100}%`;
  } else {
    // Toplam 4 adım var: 1, 3, 4, 5 (2. adım atlanıyor)
    let displayStep = 1;
    if (wizCurrentStep === 3) displayStep = 2;
    else if (wizCurrentStep === 4) displayStep = 3;
    else if (wizCurrentStep === 5) displayStep = 4;
    progressText.textContent = `Adım ${displayStep} / 4`;
    progressBar.style.width = `${(displayStep / 4) * 100}%`;
  }

  // Geri butonu görünürlüğü
  if (wizCurrentStep === 1) {
    prevBtn.style.display = 'none';
    spacer.style.display = 'block';
  } else {
    prevBtn.style.display = 'block';
    spacer.style.display = 'none';
  }

  // Skip (Bu Adımı Atla) butonu görünürlüğü
  if (wizCurrentStep === 5) {
    if (skipBtn) skipBtn.style.display = 'block';
  } else {
    if (skipBtn) skipBtn.style.display = 'none';
  }

  // İleri/Bitir/Kaydet butonu metni ve sınıfı
  if (wizCurrentStep === 5) {
    nextBtn.innerHTML = 'Kaydet ve Bitir <i class="fa-solid fa-check ms-2"></i>';
    nextBtn.className = "btn btn-success py-2 px-4 text-white fw-bold";
  } else if (wizCurrentStep === 1 && wizBackupLoaded) {
    nextBtn.innerHTML = 'Bitir <i class="fa-solid fa-check ms-2"></i>';
    nextBtn.className = "btn btn-success py-2 px-4 text-white fw-bold";
  } else {
    nextBtn.innerHTML = 'İleri <i class="fa-solid fa-arrow-right ms-2"></i>';
    nextBtn.className = "btn btn-info py-2 px-4 text-dark fw-bold";
  }
}

async function startSetupWizardManually() {
  try {
    wizCurrentStep = 1;
    const settings = await ipcRenderer.invoke("get-user-settings");
    openSetupWizard(settings, true);
  } catch (err) {
    console.error("startSetupWizardManually error:", err);
  }
}

function closeSetupWizard() {
  const modalEl = document.getElementById("setup-wizard-modal");
  if (modalEl) {
    modalEl.style.display = "none";
  }
  if (wizWasSidebarOpen) {
    console.log("Setup Wizard closed, re-opening sidebar...");
    ipcRenderer.send("toggle-sidebar");
    wizWasSidebarOpen = false;
  }
}

async function openSetupWizard(settings, isManual = false) {
  wizBackupLoaded = false;
  const pkg = window.currentUserPackage || "Deneme Paketi";
  applyProxyVisibilityControls(pkg);
  const alertEl = document.getElementById("wiz-import-success-alert");
  if (alertEl) alertEl.style.display = "none";

  const closeBtnEl = document.getElementById("wiz-close-btn");
  if (closeBtnEl) {
    closeBtnEl.style.display = isManual ? "flex" : "none";
  }

  console.log("openSetupWizard: started with settings:", JSON.stringify(settings));

  // Close sidebar if it's open, and remember to restore it
  try {
    const sidebarState = await ipcRenderer.invoke("get-sidebar-state");
    if (sidebarState) {
      console.log("openSetupWizard: Sidebar is open, closing it...");
      wizWasSidebarOpen = true;
      ipcRenderer.send("close-sidebar");
    } else {
      wizWasSidebarOpen = false;
    }
  } catch (err) {
    console.error("openSetupWizard: error checking/closing sidebar:", err);
  }

  try {
    const nameEl = document.getElementById("wiz-user-name");
    const phoneEl = document.getElementById("wiz-user-phone");
    const agencyEl = document.getElementById("wiz-user-agency");
    const adapbsUserEl = document.getElementById("wiz-user-adapbs-username");
    const adapbsPassEl = document.getElementById("wiz-user-adapbs-password");

    const autoCaptureEl = document.getElementById("wiz-user-auto-capture-ruhsat");
    const processExistingEl = document.getElementById("wiz-user-process-existing-ruhsat");
    const capturePathEl = document.getElementById("wiz-user-capture-path");

    if (nameEl) nameEl.value = settings.nameSurname || "";
    if (phoneEl) {
      phoneEl.value = settings.phone || "";
      phoneEl.dispatchEvent(new Event("input"));
    }
    if (agencyEl) agencyEl.value = (settings.mainAgency && settings.mainAgency !== "Acente Seçiniz") ? settings.mainAgency : "";
    if (adapbsUserEl) adapbsUserEl.value = settings.adaPbsUsername || "";
    if (adapbsPassEl) adapbsPassEl.value = settings.adaPbsPassword || "";

    if (autoCaptureEl) autoCaptureEl.checked = settings.autoCaptureRuhsat !== false;
    if (processExistingEl) processExistingEl.checked = settings.processAlreadyExistingRuhsat !== false;
    if (capturePathEl) capturePathEl.value = settings.captureSavePath || "";

    // Step 5 fields
    const wizDgnPath = document.getElementById("wiz-doganium-path");
    const wizDgnUser = document.getElementById("wiz-doganium-user");
    const wizDgnPass = document.getElementById("wiz-doganium-pass");
    const wizDgnSecret = document.getElementById("wiz-doganium-secret");
    const wizPtsPath = document.getElementById("wiz-potus-path");
    const wizPtsUser = document.getElementById("wiz-potus-user");
    const wizPtsPass = document.getElementById("wiz-potus-pass");

    if (wizDgnPath) wizDgnPath.value = settings.doganiumPath || "C:\\Program Files (x86)\\Doğanium Hızlı Teklif\\Doganium.FormUI.exe";
    if (wizDgnUser) wizDgnUser.value = settings.doganiumUser || "";
    if (wizDgnPass) wizDgnPass.value = settings.doganiumPass || "";
    if (wizDgnSecret) wizDgnSecret.value = settings.doganiumSecret || "";

    if (wizPtsPath) wizPtsPath.value = settings.potusPath || "C:\\Program Files (x86)\\Tamirrane\\Potus\\PotusDesktop.exe";
    if (wizPtsUser) wizPtsUser.value = settings.potusUser || "";
    if (wizPtsPass) wizPtsPass.value = settings.potusPass || "";
  } catch (err) {
    console.error("openSetupWizard: error populating user settings fields:", err);
  }

  // Tramer ayarlarını yükle
  try {
    ipcRenderer.invoke("get-tramer-settings").then(tramer => {
      console.log("openSetupWizard: loaded tramer settings:", JSON.stringify(tramer));
      const proxyIpEl = document.getElementById("wiz-tramer-proxy-ip");
      const proxyPortEl = document.getElementById("wiz-tramer-proxy-port");
      const tramerUserEl = document.getElementById("wiz-tramer-username");
      const tramerPassEl = document.getElementById("wiz-tramer-password");
      const tramerQueryEl = document.getElementById("wiz-tramer-default-query");

      if (proxyIpEl) proxyIpEl.value = tramer.proxyIp || "";
      if (proxyPortEl) proxyPortEl.value = tramer.proxyPort || "";
      if (tramerUserEl) tramerUserEl.value = tramer.username || "";
      if (tramerPassEl) tramerPassEl.value = tramer.password || "";
      if (tramerQueryEl) tramerQueryEl.value = tramer.defaultQueryMethod || "";
    }).catch(e => console.error("openSetupWizard: get-tramer-settings promise error:", e));
  } catch (err) {
    console.error("openSetupWizard: error loading tramer settings:", err);
  }

  wizCurrentStep = 1;
  try {
    console.log("openSetupWizard: calling updateWizardUI...");
    updateWizardUI();
  } catch (err) {
    console.error("openSetupWizard: error running updateWizardUI:", err);
  }

  try {
    const modalEl = document.getElementById("setup-wizard-modal");
    if (modalEl) {
      modalEl.style.display = "flex";
      console.log("openSetupWizard: set setup-wizard-modal display to flex.");
    } else {
      console.error("openSetupWizard: setup-wizard-modal element NOT found in DOM!");
    }
  } catch (err) {
    console.error("openSetupWizard: error displaying setup-wizard-modal:", err);
  }
}

function wizPrevStep() {
  if (wizCurrentStep === 5) {
    wizCurrentStep = 4;
  } else if (wizCurrentStep === 4) {
    wizCurrentStep = 3;
  } else if (wizCurrentStep === 3) {
    if (wizIsTimurlar()) {
      wizCurrentStep = 2;
    } else {
      wizCurrentStep = 1;
    }
  } else if (wizCurrentStep === 2) {
    wizCurrentStep = 1;
  }
  updateWizardUI();
}

function wizOnAgencyChange() {
  // Acente değiştiğinde adımları dinamik kontrol etmek için UI güncelle
  if (wizCurrentStep === 1) {
    updateWizardUI();
  }
}

async function wizNextStep() {
  if (wizCurrentStep === 1 && wizBackupLoaded) {
    const name = document.getElementById("wiz-user-name").value.trim();
    const phone = document.getElementById("wiz-user-phone").value.trim();
    const agency = document.getElementById("wiz-user-agency").value;

    if (document.getElementById("user-name")) document.getElementById("user-name").value = name;
    if (document.getElementById("user-phone")) document.getElementById("user-phone").value = phone;
    if (agency) selectAgency(agency);

    document.getElementById("setup-wizard-modal").style.display = "none";
    if (wizWasSidebarOpen) {
      console.log("Setup Wizard finished, re-opening sidebar...");
      ipcRenderer.send("toggle-sidebar");
      wizWasSidebarOpen = false;
    }

    await reloadAllSettingsUI();
    showNotification("Ayarlarınız yedek dosyasından başarıyla yüklendi! Acente Plus kullanıma hazır.", "success");
    return;
  }

  if (wizCurrentStep === 1) {
    const name = document.getElementById("wiz-user-name").value.trim();
    const phone = document.getElementById("wiz-user-phone").value.trim();
    const agency = document.getElementById("wiz-user-agency").value;

    const cleanPhone = phone.replace(/\D/g, "");

    if (!name || cleanPhone.length < 10 || !agency) {
      showNotification("Lütfen Ad Soyad, Cep Telefonu (10 haneli) ve Acente Seçimini eksiksiz doldurun.", "warning");
      return;
    }

    // Ana ayarlardaki inputlara da aynen kopyala
    document.getElementById("user-name").value = name;
    document.getElementById("user-phone").value = phone;

    // selectAgency ile acente seçimini tetikle (böylece menüler de güncellenir)
    selectAgency(agency);

    // If not super admin, pre-fetch proxy configuration silently in background
    if (window.currentUserPackage !== "Super Admin") {
      wizFetchProxyConfig(true).catch(e => console.error("Background wizard proxy fetch error:", e));
    }

    if (wizIsTimurlar()) {
      wizCurrentStep = 2;
    } else {
      wizCurrentStep = 3;
    }
    updateWizardUI();

  } else if (wizCurrentStep === 2) {
    const pbsUser = document.getElementById("wiz-user-adapbs-username").value.trim();
    const pbsPass = document.getElementById("wiz-user-adapbs-password").value.trim();

    if (!pbsUser || !pbsPass) {
      showNotification("Lütfen ADA PBS Giriş Bilgilerini doldurun.", "warning");
      return;
    }

    // Ana ayarlardaki inputlara kopyala
    document.getElementById("user-adapbs-username").value = pbsUser;
    document.getElementById("user-adapbs-password").value = pbsPass;

    wizCurrentStep = 3;
    updateWizardUI();

  } else if (wizCurrentStep === 3) {
    const proxyIp = document.getElementById("wiz-tramer-proxy-ip").value.trim();
    const proxyPort = document.getElementById("wiz-tramer-proxy-port").value.trim();
    const tramerUser = document.getElementById("wiz-tramer-username").value.trim();
    const tramerPass = document.getElementById("wiz-tramer-password").value;
    const defaultQuery = document.getElementById("wiz-tramer-default-query").value;

    if (!tramerUser || !tramerPass) {
      showNotification("Lütfen Tramer Kullanıcı Adı ve Şifrenizi doldurun.", "warning");
      return;
    }

    // Ana ayarlardaki inputlara kopyala
    document.getElementById("tramer-proxy-ip").value = proxyIp;
    document.getElementById("tramer-proxy-port").value = proxyPort;
    document.getElementById("tramer-username").value = tramerUser;
    document.getElementById("tramer-password").value = tramerPass;

    const defMethodEl = document.getElementById("tramer-default-query-method");
    if (defMethodEl) defMethodEl.value = defaultQuery;

    // Emülatör kullanımı sihirbazda sorulmaz ve varsayılan olarak kapalıdır
    document.getElementById("tramer-use-emulator").checked = false;
    toggleTramerOtpSettings();

    wizCurrentStep = 4;
    updateWizardUI();

  } else if (wizCurrentStep === 4) {
    const wizPath = document.getElementById("wiz-user-capture-path").value.trim();
    if (!wizPath) {
      showNotification("Lütfen Belge Kayıt Klasörünü seçin.", "warning");
      return;
    }

    // Copy path to main settings DOM inputs
    const mainPathEl = document.getElementById("user-capture-path");
    if (mainPathEl) mainPathEl.value = wizPath;

    // Show/hide wizard doganium/potus containers based on selected agency
    if (wizIsTimurlar()) {
      document.getElementById("wiz-doganium-container").style.display = "block";
      document.getElementById("wiz-potus-container").style.display = "none";
      document.getElementById("wiz-step-5-title").innerHTML = '<i class="fa-solid fa-bolt text-danger me-2"></i> Adım 5: Doğanium Hızlı Uygulama Ayarları (DDD)';
    } else {
      document.getElementById("wiz-doganium-container").style.display = "none";
      document.getElementById("wiz-potus-container").style.display = "block";
      document.getElementById("wiz-step-5-title").innerHTML = '<i class="fa-solid fa-rocket text-info me-2"></i> Adım 5: Potus Hızlı Uygulama Ayarları (PPP)';
    }

    wizCurrentStep = 5;
    updateWizardUI();

  } else if (wizCurrentStep === 5) {
    await wizSaveAndComplete();
  }
}

async function wizSkipQuickAppStep() {
  if (wizIsTimurlar()) {
    document.getElementById("wiz-doganium-path").value = "";
    document.getElementById("wiz-doganium-user").value = "";
    document.getElementById("wiz-doganium-pass").value = "";
    document.getElementById("wiz-doganium-secret").value = "";
  } else {
    document.getElementById("wiz-potus-path").value = "";
    document.getElementById("wiz-potus-user").value = "";
    document.getElementById("wiz-potus-pass").value = "";
  }
  await wizSaveAndComplete();
}

async function wizSaveAndComplete() {
  showLoading("Hızlı kurulum ayarları kaydediliyor...");
  try {
    const proxyIpEl = document.getElementById("wiz-tramer-proxy-ip");
    const proxyPortEl = document.getElementById("wiz-tramer-proxy-port");
    const tramerUserEl = document.getElementById("wiz-tramer-username");
    const tramerPassEl = document.getElementById("wiz-tramer-password");
    const defaultQueryEl = document.getElementById("wiz-tramer-default-query");

    const proxyIp = proxyIpEl ? proxyIpEl.value.trim() : "";
    const proxyPort = proxyPortEl ? proxyPortEl.value.trim() : "";
    const tramerUser = tramerUserEl ? tramerUserEl.value.trim() : "";
    const tramerPass = tramerPassEl ? tramerPassEl.value : "";
    const defaultQuery = defaultQueryEl ? defaultQueryEl.value : "sasi";

    // 1. Tramer ayarlarını kaydet
    const tramerSettings = {
      proxyIp,
      proxyPort,
      proxyPassword: "",
      username: tramerUser,
      password: tramerPass,
      defaultQueryMethod: defaultQuery,
      useEmulator: false,
      otpWindowTitle: "BlueStacks App Player",
      otpCropX: 0,
      otpCropY: 0,
      otpCropWidth: 0,
      otpCropHeight: 0
    };

    const resTramer = await ipcRenderer.invoke("save-tramer-settings", tramerSettings);
    if (!resTramer.success) {
      throw new Error(resTramer.error);
    }

    // 2. Kullanıcı ayarlarını kaydet
    const nameEl = document.getElementById("wiz-user-name");
    const phoneEl = document.getElementById("wiz-user-phone");
    const agencyEl = document.getElementById("wiz-user-agency");
    const pbsUserEl = document.getElementById("wiz-user-adapbs-username");
    const pbsPassEl = document.getElementById("wiz-user-adapbs-password");

    const name = nameEl ? nameEl.value.trim() : "";
    const phone = phoneEl ? phoneEl.value.trim() : "";
    const agency = agencyEl ? agencyEl.value : "";
    const pbsUser = pbsUserEl ? pbsUserEl.value.trim() : "";
    const pbsPass = pbsPassEl ? pbsPassEl.value.trim() : "";

    const wizAutoEl = document.getElementById("wiz-user-auto-capture-ruhsat");
    const wizExistingEl = document.getElementById("wiz-user-process-existing-ruhsat");
    const wizPathEl = document.getElementById("wiz-user-capture-path");

    const wizAuto = wizAutoEl ? wizAutoEl.checked : false;
    const wizExisting = wizExistingEl ? wizExistingEl.checked : false;
    const wizPath = wizPathEl ? wizPathEl.value.trim() : "";

    // Quick App values from Step 5
    const doganiumPathEl = document.getElementById("wiz-doganium-path");
    const doganiumUserEl = document.getElementById("wiz-doganium-user");
    const doganiumPassEl = document.getElementById("wiz-doganium-pass");
    const doganiumSecretEl = document.getElementById("wiz-doganium-secret");

    const doganiumPath = doganiumPathEl ? doganiumPathEl.value.trim() : "";
    const doganiumUser = doganiumUserEl ? doganiumUserEl.value.trim() : "";
    const doganiumPass = doganiumPassEl ? doganiumPassEl.value : "";
    const doganiumSecret = doganiumSecretEl ? doganiumSecretEl.value.trim() : "";

    const potusPathEl = document.getElementById("wiz-potus-path");
    const potusUserEl = document.getElementById("wiz-potus-user");
    const potusPassEl = document.getElementById("wiz-potus-pass");

    const potusPath = potusPathEl ? potusPathEl.value.trim() : "";
    const potusUser = potusUserEl ? potusUserEl.value.trim() : "";
    const potusPass = potusPassEl ? potusPassEl.value : "";

    // Copy to main settings DOM inputs
    const mainAutoEl = document.getElementById("user-auto-capture-ruhsat");
    if (mainAutoEl && wizAutoEl) mainAutoEl.checked = wizAuto;
    const mainExistingEl = document.getElementById("user-process-existing-ruhsat");
    if (mainExistingEl && wizExistingEl) mainExistingEl.checked = wizExisting;
    const mainPathEl = document.getElementById("user-capture-path");
    if (mainPathEl && wizPathEl) mainPathEl.value = wizPath;

    // Copy Quick App settings to main settings DOM inputs
    if (document.getElementById("user-doganium-path")) {
      document.getElementById("user-doganium-path").value = doganiumPath || "C:\\Program Files (x86)\\Doğanium Hızlı Teklif\\Doganium.FormUI.exe";
      if (document.getElementById("user-doganium-user")) document.getElementById("user-doganium-user").value = doganiumUser;
      if (document.getElementById("user-doganium-pass")) document.getElementById("user-doganium-pass").value = doganiumPass;
      if (document.getElementById("user-doganium-secret")) document.getElementById("user-doganium-secret").value = doganiumSecret;
    }
    if (document.getElementById("user-potus-path")) {
      document.getElementById("user-potus-path").value = potusPath || "C:\\Program Files (x86)\\Tamirrane\\Potus\\PotusDesktop.exe";
      if (document.getElementById("user-potus-user")) document.getElementById("user-potus-user").value = potusUser;
      if (document.getElementById("user-potus-pass")) document.getElementById("user-potus-pass").value = potusPass;
      
      const recUserEl = document.getElementById("user-potus-reconciliation-username");
      if (recUserEl) recUserEl.value = potusUser;
      
      const recPassEl = document.getElementById("user-potus-reconciliation-password");
      if (recPassEl) recPassEl.value = potusPass;
      
      const secondEnableEl = document.getElementById("user-potus-second-enable");
      if (secondEnableEl) secondEnableEl.checked = false;
      
      const autoOpenEl = document.getElementById("user-potus-auto-open");
      if (autoOpenEl) autoOpenEl.checked = true;
    }

    const existingSettings = await ipcRenderer.invoke("get-user-settings");
    const newSettings = {
      ...existingSettings,
      nameSurname: name,
      phone: phone,
      mainAgency: agency,
      adaPbsUsername: pbsUser || null,
      adaPbsPassword: pbsPass || null,
      autoCaptureRuhsat: wizAuto,
      processAlreadyExistingRuhsat: wizExisting,
      captureSavePath: wizPath,
      // Quick App settings
      doganiumPath: doganiumPath || "C:\\Program Files (x86)\\Doğanium Hızlı Teklif\\Doganium.FormUI.exe",
      doganiumUser: doganiumUser,
      doganiumPass: doganiumPass,
      doganiumSecret: doganiumSecret,
      potusPath: potusPath || "C:\\Program Files (x86)\\Tamirrane\\Potus\\PotusDesktop.exe",
      potusUser: potusUser,
      potusPass: potusPass,
      potusReconciliationUsername: potusUser,
      potusReconciliationPassword: potusPass,
      potusAutoOpen: true,
      potusSecondEnable: false
    };

    const resUser = await ipcRenderer.invoke("save-user-settings", newSettings);
    if (!resUser.success) {
      throw new Error(resUser.error);
    }

    hideLoading();
    alert("Hızlı Kurulum tamamlandı! Acente Plus kullanıma hazır.");
    document.getElementById("setup-wizard-modal").style.display = "none";

    // Re-open sidebar if it was open before
    if (wizWasSidebarOpen) {
      console.log("Setup Wizard finished, re-opening sidebar...");
      ipcRenderer.send("toggle-sidebar");
      wizWasSidebarOpen = false; // Reset
    }

    // Ana ayarlar sayfasını yeniden yükleyerek alanları kilitle
    await loadUserSettings();

  } catch (err) {
    hideLoading();
    alert("Hızlı kurulum kaydedilirken bir hata oluştu: " + err.message);
  }
}

async function wizSelectCaptureFolder() {
  try {
    const folder = await ipcRenderer.invoke('select-folder');
    if (folder) {
      const inputEl = document.getElementById("wiz-user-capture-path");
      if (inputEl) inputEl.value = folder;
    }
  } catch (err) {
    console.error("wizSelectCaptureFolder error:", err);
  }
}

async function wizFetchProxyConfig(isBackground = false) {
  const agency = document.getElementById("wiz-user-agency").value;
  if (!agency) {
    if (!isBackground) showNotification("Lütfen önce acente seçimini yapın.", "warning");
    return;
  }

  const btn = document.getElementById("wiz-btn-get-proxy");
  if (btn && !isBackground) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin me-1"></i>';
  }

  try {
    const result = await ipcRenderer.invoke("get-proxy-config", agency);
    if (result.success) {
      const ipEl = document.getElementById("wiz-tramer-proxy-ip");
      const portEl = document.getElementById("wiz-tramer-proxy-port");
      if (ipEl) ipEl.value = result.ip;
      if (portEl) portEl.value = result.port;
      if (!isBackground) showNotification("✓ Proxy ayarı otomatik olarak çekildi.", "success");
    } else {
      if (!isBackground) showNotification("Acentenize uygun bir proxy ayarı bulunamadı: " + result.error, "warning");
    }
  } catch (e) {
    if (!isBackground) showNotification("Hata: " + e.message, "danger");
  } finally {
    if (btn && !isBackground) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-cloud-arrow-down me-1"></i>Proxy Getir';
    }
  }
}

function toggleWizPassword(id) {
  const input = document.getElementById(id);
  if (input) {
    input.type = input.type === "password" ? "text" : "password";
  }
}

// ────────────────────────────────────────────────────────
// ── QUICK APP AUTOMATION FRONTEND IMPLEMENTATION ────────
// ────────────────────────────────────────────────────────
let quickAppStatusInterval = null;

function startQuickAppStatusCheck() {
  if (quickAppStatusInterval) clearInterval(quickAppStatusInterval);

  const checkStatus = async () => {
    try {
      const settings = await ipcRenderer.invoke("get-user-settings");
      const sas = window.superAdminSettings || { showAllAgencies: false };
      const showBoth = !!(sas && sas.showAllAgencies);

      const status = await ipcRenderer.invoke("check-quick-app-status");
      
      const isShop = settings && settings.mainAgency && settings.mainAgency.includes("Sigorta Shop");
      
      const wrapperPotus = document.getElementById("quick-app-status-wrapper-potus");
      if (wrapperPotus) {
        wrapperPotus.style.display = showBoth ? "inline-block" : "none";
      }

      // App 1 (Doğanium when showBoth is true, otherwise active selected app)
      const app1Name = showBoth ? "Doğanium" : (isShop ? "Potus" : "Doğanium");
      const app1Running = showBoth ? status.dgnRunning : status.isRunning;
      
      const dotEl = document.getElementById("quick-app-status-dot");
      const textEl = document.getElementById("quick-app-status-text");
      const menuEl = document.getElementById("quick-app-status-menu");

      if (dotEl) {
        dotEl.className = "pulse-dot " + (app1Running ? "dot-pulse-green" : "dot-pulse-red");
      }
      if (textEl) {
        textEl.textContent = `${app1Name} ` + (app1Running ? "Açık" : "Kapalı");
      }

      if (menuEl) {
        menuEl.innerHTML = "";
        const actionText = app1Running ? "Yeniden Aç" : "Aç";
        
        // Is App 1 Shop or Doganium?
        const app1IsShop = showBoth ? false : isShop;
        const hasSecondAccount = app1IsShop ? settings.potusSecondEnable : settings.doganiumSecondEnable;
        
        // We need to pass the app choice to launchQuickApp
        const forceApp1 = app1IsShop ? "Potus" : "Doganium";

        if (hasSecondAccount) {
          const user1 = (app1IsShop ? settings.potusUser : settings.doganiumUser) || '1. Hesap';
          const user2 = (app1IsShop ? settings.potusUser2 : settings.doganiumUser2) || '2. Hesap';

          const li1 = document.createElement("li");
          li1.innerHTML = `<a class="dropdown-item" href="#" onclick="launchQuickApp(0, event, '${forceApp1}')"><i class="fa-solid fa-play text-success me-2"></i>${app1Name} ${actionText} - "${user1}"</a>`;
          menuEl.appendChild(li1);

          const li2 = document.createElement("li");
          li2.innerHTML = `<a class="dropdown-item" href="#" onclick="launchQuickApp(1, event, '${forceApp1}')"><i class="fa-solid fa-play text-success me-2"></i>${app1Name} ${actionText} - "${user2}"</a>`;
          menuEl.appendChild(li2);
        } else {
          const li = document.createElement("li");
          li.innerHTML = `<a class="dropdown-item" href="#" onclick="launchQuickApp(0, event, '${forceApp1}')"><i class="fa-solid fa-play text-success me-2"></i>${app1Name} ${actionText}</a>`;
          menuEl.appendChild(li);
        }
      }

      // App 2 (Potus, only active if showBoth is true)
      if (showBoth) {
        const app2Name = "Potus";
        const app2Running = status.potusRunning;
        
        const dotEl2 = document.getElementById("quick-app-status-dot-potus");
        const textEl2 = document.getElementById("quick-app-status-text-potus");
        const menuEl2 = document.getElementById("quick-app-status-menu-potus");

        if (dotEl2) {
          dotEl2.className = "pulse-dot " + (app2Running ? "dot-pulse-green" : "dot-pulse-red");
        }
        if (textEl2) {
          textEl2.textContent = `${app2Name} ` + (app2Running ? "Açık" : "Kapalı");
        }

        if (menuEl2) {
          menuEl2.innerHTML = "";
          const actionText2 = app2Running ? "Yeniden Aç" : "Aç";
          const hasSecondAccount2 = settings.potusSecondEnable;
          
          if (hasSecondAccount2) {
            const user1 = settings.potusUser || '1. Hesap';
            const user2 = settings.potusUser2 || '2. Hesap';

            const li1 = document.createElement("li");
            li1.innerHTML = `<a class="dropdown-item" href="#" onclick="launchQuickApp(0, event, 'Potus')"><i class="fa-solid fa-play text-success me-2"></i>${app2Name} ${actionText2} - "${user1}"</a>`;
            menuEl2.appendChild(li1);

            const li2 = document.createElement("li");
            li2.innerHTML = `<a class="dropdown-item" href="#" onclick="launchQuickApp(1, event, 'Potus')"><i class="fa-solid fa-play text-success me-2"></i>${app2Name} ${actionText2} - "${user2}"</a>`;
            menuEl2.appendChild(li2);
          } else {
            const li = document.createElement("li");
            li.innerHTML = `<a class="dropdown-item" href="#" onclick="launchQuickApp(0, event, 'Potus')"><i class="fa-solid fa-play text-success me-2"></i>${app2Name} ${actionText2}</a>`;
            menuEl2.appendChild(li);
          }
        }
      }
    } catch (err) {
      console.error("Error in check-quick-app-status loop:", err);
    }
  };

  // Run immediately and then every 4s
  checkStatus();
  quickAppStatusInterval = setInterval(checkStatus, 4000);
}

function initThemeColorPicker() {
  const colors = [
    { name: "Mavi Mor (Varsayılan)", main: "#4f46e5", hover: "#4338ca" },
    { name: "Tuğla Kırmızısı", main: "#d35400", hover: "#a04000" },
    { name: "Zümrüt Yeşili", main: "#0f766e", hover: "#115e59" },
    { name: "Kraliyet Moru", main: "#7c3aed", hover: "#6d28d9" },
    { name: "Altın Bronz", main: "#b07504", hover: "#b06304" },
    { name: "Okyanus Mavisi", main: "#1d4ed8", hover: "#1e40af" },
    { name: "Gül Kurusu", main: "#be185d", hover: "#9d174d" },
    { name: "Çelik Grisi", main: "#475569", hover: "#334155" }
  ];

  const menu = document.getElementById("theme-color-menu");
  if (!menu) return;

  menu.innerHTML = colors.map(c => `
    <li>
      <a class="dropdown-item d-flex align-items-center gap-2" href="#" onclick="changeThemeColor('${c.main}', '${c.hover}', event)">
        <span class="rounded-circle" style="display: inline-block; width: 12px; height: 12px; background-color: ${c.main}; border: 1px solid rgba(255,255,255,0.2);"></span>
        <span>${c.name}</span>
      </a>
    </li>
  `).join("");
}

async function changeThemeColor(main, hover, event) {
  if (event) event.preventDefault();
  document.documentElement.style.setProperty('--accent', main);
  document.documentElement.style.setProperty('--accent-hover', hover);
  const dot = document.getElementById("current-theme-color-dot");
  if (dot) dot.style.backgroundColor = main;

  try {
    const settings = await ipcRenderer.invoke("get-user-settings") || {};
    settings.accentColor = main;
    settings.accentColorHover = hover;
    await ipcRenderer.invoke("save-user-settings", settings);
  } catch (err) {
    console.error("Failed to save theme color settings:", err);
  }
}

// Call on startup
initThemeColorPicker();

async function launchQuickApp(accountIndex, event, forceApp) {
  if (event) event.preventDefault();

  const agencyText = document.getElementById("mainAgencyText") ? document.getElementById("mainAgencyText").innerText : "";
  const isShop = forceApp ? (forceApp === "Potus") : agencyText.includes("Sigorta Shop");
  const appName = isShop ? "Potus" : "Doğanium";

  showNotification(`${appName} başlatılıyor ve giriş yapılıyor. Lütfen bekleyin...`, "info");
  try {
    const res = await ipcRenderer.invoke("launch-quick-app", { accountIndex, forceApp });
    if (res && res.success) {
      if (res.updaterRunning) {
        showNotification(`✓ ${appName} güncelleme ekranı açıldı. Lütfen güncellemenin tamamlanmasını bekleyin.`, "warning");
      } else {
        showNotification(`✓ ${appName} başarıyla başlatıldı ve giriş yapıldı.`, "success");
      }
    } else {
      const errDetail = res ? (res.error || res.details || "Bilinmeyen hata") : "Bilinmeyen hata";
      if (res && res.error === "FILE_NOT_FOUND") {
        alert(`Uygulama belirtilen yolda bulunamadı: ${res.path}\nLütfen Ayarlar sayfasından yolu kontrol edin.`);
      } else {
        showNotification(`✗ ${appName} başlatılamadı: ${errDetail}`, "error");
      }
    }
  } catch (err) {
    showNotification(`✗ Hata: ${err.message}`, "error");
  }
}

function toggleDoganiumSecondAccount(checked) {
  const fields = document.getElementById("doganiumSecondAccountFields");
  if (fields) fields.style.display = checked ? "block" : "none";
}

function togglePotusSecondAccount(checked) {
  const fields = document.getElementById("potusSecondAccountFields");
  if (fields) fields.style.display = checked ? "block" : "none";
}

function togglePasswordVisibility(inputId, btn) {
  const input = document.getElementById(inputId);
  if (input) {
    const isPass = input.type === "password";
    input.type = isPass ? "text" : "password";
    if (btn) {
      btn.innerHTML = isPass ? '<i class="fa-solid fa-eye-slash"></i>' : '<i class="fa-solid fa-eye"></i>';
    }
  }
}

function copyInputContent(inputId, fieldName) {
  const input = document.getElementById(inputId);
  if (!input || !input.value.trim()) {
    showNotification(`Kopyalanacak ${fieldName} bilgisi bulunamadı.`, 'warning');
    return;
  }
  navigator.clipboard.writeText(input.value.trim()).then(() => {
    showNotification(`${fieldName} panoya kopyalandı.`, 'success');
  }).catch(err => {
    console.error("Kopyalama hatası:", err);
    showNotification("Kopyalama başarısız oldu.", "danger");
  });
}

async function copyGenerated2FACode(inputId, fieldName) {
  const input = document.getElementById(inputId);
  if (!input || !input.value.trim()) {
    showNotification(`2FA kodu üretilebilmesi için ${fieldName} Secret Key girilmelidir.`, 'warning');
    return;
  }
  try {
    const secret = input.value.trim();
    const totpCode = await ipcRenderer.invoke('generate-doganium-totp', secret);
    if (!totpCode) {
      showNotification("Geçersiz Secret Key veya kod üretilemedi.", "danger");
      return;
    }
    navigator.clipboard.writeText(totpCode).then(() => {
      showNotification(`${fieldName} kodu panoya kopyalandı: ${totpCode}`, 'success');
    }).catch(err => {
      console.error("Kopyalama hatası:", err);
      showNotification("Kopyalama başarısız oldu.", "danger");
    });
  } catch (err) {
    console.error("2FA üretme hatası:", err);
    showNotification("2FA kodu üretilirken hata oluştu.", "danger");
  }
}

async function selectDoganiumExe() {
  try {
    const file = await ipcRenderer.invoke('select-exe-file');
    if (file) {
      const inputEl = document.getElementById("user-doganium-path");
      if (inputEl) inputEl.value = file;
    }
  } catch (err) {
    console.error("selectDoganiumExe error:", err);
  }
}

async function selectPotusExe() {
  try {
    const file = await ipcRenderer.invoke('select-exe-file');
    if (file) {
      const inputEl = document.getElementById("user-potus-path");
      if (inputEl) inputEl.value = file;
    }
  } catch (err) {
    console.error("selectPotusExe error:", err);
  }
}

function showNotification(message, type = 'success') {
  const el = document.getElementById('sidebar-alert');
  if (!el) return;
  const icon = type === 'success' ? 'check-circle' : type === 'warning' ? 'triangle-exclamation' : type === 'info' ? 'circle-info' : 'triangle-exclamation';
  el.innerHTML = `<i class="fa-solid fa-${icon} me-1"></i>${message}`;
  if (type === 'success') {
    el.className = 'p-2 mt-auto alert-success-custom';
  } else if (type === 'warning') {
    el.className = 'p-2 mt-auto alert-warning-custom';
  } else if (type === 'info') {
    el.className = 'p-2 mt-auto alert-info-custom';
  } else {
    el.className = 'p-2 mt-auto alert-error-custom';
  }
  clearTimeout(el._hideTimer);
  el._hideTimer = setTimeout(() => {
    el.innerHTML = '';
    el.className = 'p-2 mt-auto';
  }, 6000);
}

ipcRenderer.on('quick-app-log', (event, data) => {
  if (data && data.message) {
    showNotification(data.message, "info");
  }
});

// Bind to window for HTML events
window.launchQuickApp = launchQuickApp;
window.startQuickAppStatusCheck = startQuickAppStatusCheck;
window.toggleDoganiumSecondAccount = toggleDoganiumSecondAccount;
window.togglePotusSecondAccount = togglePotusSecondAccount;
window.togglePasswordVisibility = togglePasswordVisibility;
window.copyInputContent = copyInputContent;
window.copyGenerated2FACode = copyGenerated2FACode;
window.wizSkipQuickAppStep = wizSkipQuickAppStep;
window.selectDoganiumExe = selectDoganiumExe;
window.selectPotusExe = selectPotusExe;
window.showNotification = showNotification;
window.changeThemeColor = changeThemeColor;

async function exportSettingsToFile() {
  try {
    const result = await ipcRenderer.invoke('export-all-settings');
    if (result && result.success) {
      alert("Ayarlarınız başarıyla ptmc dosyasına kaydedildi.");
    } else if (result && result.error && result.error !== 'Dosya seçilmedi') {
      alert("Ayarları kaydetme sırasında hata oluştu: " + result.error);
    }
  } catch (e) {
    console.error("exportSettingsToFile error:", e);
    alert("Hata: " + e.message);
  }
}

async function importSettingsFromFile() {
  try {
    const result = await ipcRenderer.invoke('import-all-settings');
    if (result && result.success) {
      alert("Ayarlarınız başarıyla yüklendi!");
      await reloadAllSettingsUI();
    } else if (result && result.error && result.error !== 'Dosya seçilmedi') {
      alert("Ayarları yükleme sırasında hata oluştu: " + result.error);
    }
  } catch (e) {
    console.error("importSettingsFromFile error:", e);
    alert("Hata: " + e.message);
  }
}

async function importSettingsInWizard() {
  try {
    const result = await ipcRenderer.invoke('import-all-settings');
    if (result && result.success) {
      wizBackupLoaded = true;

      // Populate Step 1 fields
      const userSettings = result.settings.userSettings;
      if (userSettings) {
        const nameEl = document.getElementById("wiz-user-name");
        const phoneEl = document.getElementById("wiz-user-phone");
        const agencyEl = document.getElementById("wiz-user-agency");

        if (nameEl) nameEl.value = userSettings.nameSurname || "";
        if (phoneEl) {
          phoneEl.value = userSettings.phone || "";
          phoneEl.dispatchEvent(new Event("input"));
        }
        if (agencyEl) agencyEl.value = (userSettings.mainAgency && userSettings.mainAgency !== "Acente Seçiniz") ? userSettings.mainAgency : "";
      }

      // Show success alert inside Step 1
      const alertEl = document.getElementById("wiz-import-success-alert");
      if (alertEl) alertEl.style.display = "block";

      // Update wizard buttons
      updateWizardUI();
    } else if (result && result.error && result.error !== 'Dosya seçilmedi') {
      alert("Ayarları yükleme sırasında hata oluştu: " + result.error);
    }
  } catch (e) {
    console.error("importSettingsInWizard error:", e);
    alert("Hata: " + e.message);
  }
}

async function reloadAllSettingsUI() {
  try {
    await loadUserSettings();
    await loadTramerSettings();
    await loadSettings();
  } catch (e) {
    console.error("reloadAllSettingsUI error:", e);
  }
}

window.exportSettingsToFile = exportSettingsToFile;
window.importSettingsFromFile = importSettingsFromFile;
window.importSettingsInWizard = importSettingsInWizard;
window.reloadAllSettingsUI = reloadAllSettingsUI;

// --- RECONCILIATION RESULT MANAGEMENT HELPERS ---

function deletePotusRow(button) {
  const row = button.closest("tr");
  if (row) {
    row.remove();
    updatePotusResultsCount();
  }
}

function updatePotusResultsCount() {
  const rows = document.querySelectorAll("#ank-group-potus-result-body tr");
  document.getElementById("ank-group-potus-result-summary").textContent = `${rows.length} poliçe`;
}

function deleteAdaPbsRow(button) {
  const row = button.closest("tr");
  if (row) {
    row.remove();
    updateAdaPbsResultsCount();
  }
}

function updateAdaPbsResultsCount() {
  const rows = document.querySelectorAll("#ada-pbs-result-body tr");
  document.getElementById("ada-pbs-result-summary").textContent = `${rows.length} poliçe`;
}

function closePotusResultSection() {
  document.getElementById("ank-group-potus-result-section").style.display = "none";
  document.getElementById("ank-group-potus-result-body").innerHTML = "";
  updatePotusResultsCount();
}

function closeAdaPbsResultSection() {
  document.getElementById("ada-pbs-result-section").style.display = "none";
  document.getElementById("ada-pbs-result-body").innerHTML = "";
  updateAdaPbsResultsCount();
}

function togglePotusResultSection() {
  const sect = document.getElementById("ank-group-potus-result-section");
  if (sect) {
    sect.style.display = sect.style.display === "none" ? "block" : "none";
  }
}

function toggleAdaPbsResultSection() {
  const sect = document.getElementById("ada-pbs-result-section");
  if (sect) {
    sect.style.display = sect.style.display === "none" ? "block" : "none";
  }
}

async function exportPotusReconciliationResults() {
  try {
    const rows = document.querySelectorAll("#ank-group-potus-result-body tr");
    const dataToSave = [];
    rows.forEach(row => {
      if (row.style.display === "none") return;
      const cells = row.querySelectorAll("td");
      if (cells.length < 7) return;
      dataToSave.push({
        policeNo: cells[0].textContent.replace(/\(Zeyl:.*?\)/g, "").trim(),
        zeylInfo: cells[0].querySelector("small")?.textContent || "",
        badgeHtml: cells[1].innerHTML,
        status: row.getAttribute("data-status"),
        rowClass: row.className,
        customerName: cells[2].textContent.trim(),
        sirket: cells[3].textContent.trim(),
        brans: cells[4].textContent.trim(),
        netBrut: cells[5].textContent.trim(),
        komisyon: cells[6].textContent.trim()
      });
    });
    if (dataToSave.length === 0) {
      showNotification("Kaydedilecek sonuç bulunamadı (Tablo boş olabilir).", "warning");
      return;
    }
    const result = await ipcRenderer.invoke("autosave-reconciliation-results", {
      results: dataToSave,
      type: "potus"
    });
    if (result.success) {
      showNotification("Sonuçlar arka planda güvenle kaydedildi.", "success");
    } else {
      showNotification("Kaydetme Hatası: " + result.error, "danger");
    }
  } catch (e) {
    showNotification("Hata: " + e.message, "danger");
  }
}

async function importPotusReconciliationResults() {
  try {
    const result = await ipcRenderer.invoke("autoload-reconciliation-results", { type: "potus" });
    if (result.success && result.results) {
      const resultBody = document.getElementById("ank-group-potus-result-body");
      // Append to existing results instead of clearing (per user request: "listeyi sıfırlamasın üzerine eklemeye devam etsin")
      result.results.forEach(item => {
        const row = document.createElement("tr");
        row.className = item.rowClass || "";
        row.setAttribute("data-status", item.status || "diger");
        row.innerHTML = `
          <td><strong>${item.policeNo}</strong> ${item.zeylInfo ? `<small class="text-muted">${item.zeylInfo}</small>` : ""}</td>
          <td>${item.badgeHtml}</td>
          <td>${item.customerName}</td>
          <td>${item.sirket}</td>
          <td>${item.brans}</td>
          <td>${item.netBrut}</td>
          <td><strong>${item.komisyon}</strong></td>
          <td class="text-center"><button class="btn btn-sm btn-link text-danger p-0 border-0" onclick="deletePotusRow(this)" title="Sil"><i class="fa-solid fa-trash-can"></i></button></td>
        `;
        resultBody.appendChild(row);
      });
      document.getElementById("ank-group-potus-result-section").style.display = "block";
      updatePotusResultsCount();
      applyAnkGroupPotusFilters();
      showNotification("Sonuçlar kayıttan başarıyla çekildi ve listeye eklendi.", "success");
    } else {
      showNotification("Yükleme Hatası: " + (result.error || "Dosya okunamadı."), "danger");
    }
  } catch (e) {
    showNotification("Yükleme Hatası: " + e.message, "danger");
  }
}

async function exportAdaPbsReconciliationResults() {
  try {
    const rows = document.querySelectorAll("#ada-pbs-result-body tr");
    const dataToSave = [];
    rows.forEach(row => {
      if (row.style.display === "none") return;
      const cells = row.querySelectorAll("td");
      if (cells.length < 4) return;
      dataToSave.push({
        policeNo: cells[0].textContent.trim(),
        badgeHtml: cells[1].innerHTML,
        status: row.getAttribute("data-status"),
        rowClass: row.className,
        customerName: cells[2].textContent.trim(),
        message: cells[3].textContent.trim()
      });
    });
    if (dataToSave.length === 0) {
      showNotification("Kaydedilecek sonuç bulunamadı.", "warning");
      return;
    }
    const result = await ipcRenderer.invoke("autosave-reconciliation-results", {
      results: dataToSave,
      type: "adapbs"
    });
    if (result.success) {
      showNotification("Sonuçlar arka planda güvenle kaydedildi.", "success");
    } else {
      showNotification("Kaydetme Hatası: " + result.error, "danger");
    }
  } catch (e) {
    showNotification("Hata: " + e.message, "danger");
  }
}

async function importAdaPbsReconciliationResults() {
  try {
    const result = await ipcRenderer.invoke("autoload-reconciliation-results", { type: "adapbs" });
    if (result.success && result.results) {
      const resultBody = document.getElementById("ada-pbs-result-body");
      // Append to existing results instead of clearing (per user request: "listeyi sıfırlamasın üzerine eklemeye devam etsin")
      result.results.forEach(item => {
        const row = document.createElement("tr");
        row.className = item.rowClass || "";
        row.setAttribute("data-status", item.status || "diger");
        row.innerHTML = `
          <td><strong>${item.policeNo}</strong></td>
          <td>${item.badgeHtml}</td>
          <td>${item.customerName}</td>
          <td>${item.message}</td>
          <td class="text-center"><button class="btn btn-sm btn-link text-danger p-0 border-0" onclick="deleteAdaPbsRow(this)" title="Sil"><i class="fa-solid fa-trash-can"></i></button></td>
        `;
        resultBody.appendChild(row);
      });
      document.getElementById("ada-pbs-result-section").style.display = "block";
      updateAdaPbsResultsCount();
      applyAdaPbsFilters();
      showNotification("Sonuçlar kayıttan başarıyla çekildi ve listeye eklendi.", "success");
    } else {
      showNotification("Yükleme Hatası: " + (result.error || "Dosya okunamadı."), "danger");
    }
  } catch (e) {
    showNotification("Yükleme Hatası: " + e.message, "danger");
  }
}

function transferPotusVisiblePolicies() {
  const rows = document.querySelectorAll("#ank-group-potus-result-body tr");
  const activePolicies = [];
  rows.forEach(row => {
    if (row.style.display === "none") return;
    const cells = row.querySelectorAll("td");
    if (cells.length > 0) {
      const policeNo = cells[0].textContent.replace(/\(Zeyl:.*?\)/g, "").trim();
      if (policeNo) activePolicies.push(policeNo);
    }
  });
  if (activePolicies.length === 0) {
    showNotification("Aktarılacak görünür poliçe bulunamadı.", "warning");
    return;
  }
  const textarea = document.getElementById("ank-group-potus-policeler");
  const currentText = textarea.value.trim();
  const newText = currentText ? (currentText + "\n" + activePolicies.join("\n")) : activePolicies.join("\n");
  textarea.value = newText;
  showNotification(`${activePolicies.length} poliçe giriş listesine eklendi.`, "success");
}

function transferAdaPbsVisiblePolicies() {
  const rows = document.querySelectorAll("#ada-pbs-result-body tr");
  const activePolicies = [];
  rows.forEach(row => {
    if (row.style.display === "none") return;
    const cells = row.querySelectorAll("td");
    if (cells.length > 0) {
      const policeNo = cells[0].textContent.trim();
      if (policeNo) activePolicies.push(policeNo);
    }
  });
  if (activePolicies.length === 0) {
    showNotification("Aktarılacak görünür poliçe bulunamadı.", "warning");
    return;
  }
  const textarea = document.getElementById("ada-pbs-policeler");
  const currentText = textarea.value.trim();
  const newText = currentText ? (currentText + "\n" + activePolicies.join("\n")) : activePolicies.join("\n");
  textarea.value = newText;
  showNotification(`${activePolicies.length} poliçe giriş listesine eklendi.`, "success");
}

function clearAllPotusRows() {
  document.getElementById("ank-group-potus-result-body").innerHTML = "";
  updatePotusResultsCount();
  showNotification("Tüm Potus sonuçları temizlendi.", "success");
}

function clearAllAdaPbsRows() {
  document.getElementById("ada-pbs-result-body").innerHTML = "";
  updateAdaPbsResultsCount();
  showNotification("Tüm ADA PBS sonuçları temizlendi.", "success");
}

function sortTable(tableId, colIndex) {
  const table = document.getElementById(tableId);
  if (!table) return;
  const tbody = table.querySelector("tbody");
  if (!tbody) return;
  const rows = Array.from(tbody.querySelectorAll("tr"));
  
  const ths = table.querySelectorAll("thead th");
  const th = ths[colIndex];
  const isAsc = !th.classList.contains("sort-asc");
  
  // Clear other headings sort indicators
  ths.forEach(h => {
    h.classList.remove("sort-asc", "sort-desc");
    const icon = h.querySelector("i");
    if (icon) icon.className = "fa-solid fa-sort small ms-1 text-muted";
  });
  
  // Set current heading sort indicator
  th.classList.add(isAsc ? "sort-asc" : "sort-desc");
  const currentIcon = th.querySelector("i");
  if (currentIcon) {
    currentIcon.className = isAsc ? "fa-solid fa-sort-up small ms-1 text-primary" : "fa-solid fa-sort-down small ms-1 text-primary";
  }
  
  rows.sort((rowA, rowB) => {
    const cellsA = rowA.querySelectorAll("td");
    const cellsB = rowB.querySelectorAll("td");
    
    // Safely retrieve cells text content
    let cellA = cellsA[colIndex] ? cellsA[colIndex].textContent.trim() : "";
    let cellB = cellsB[colIndex] ? cellsB[colIndex].textContent.trim() : "";
    
    // If it's the policy column (index 0) in Potus, strip the zeyl/yen info text
    if (colIndex === 0 && tableId === "potus-results-table") {
      cellA = cellA.replace(/\(Zeyl:.*?\)/g, "").trim();
      cellB = cellB.replace(/\(Zeyl:.*?\)/g, "").trim();
    }
    
    // Check if cell is numeric (e.g. Komisyon or net/brüt)
    const rawValA = cellA.replace(/[^0-9,.-]/g, "").replace(",", ".");
    const rawValB = cellB.replace(/[^0-9,.-]/g, "").replace(",", ".");
    const numA = parseFloat(rawValA);
    const numB = parseFloat(rawValB);
    
    if (!isNaN(numA) && !isNaN(numB)) {
      return isAsc ? numA - numB : numB - numA;
    }
    
    return isAsc ? cellA.localeCompare(cellB, "tr") : cellB.localeCompare(cellA, "tr");
  });
  
  // Re-append rows in sorted order
  rows.forEach(row => tbody.appendChild(row));
}

// Bind to window context
window.deletePotusRow = deletePotusRow;
window.deleteAdaPbsRow = deleteAdaPbsRow;
window.closePotusResultSection = closePotusResultSection;
window.closeAdaPbsResultSection = closeAdaPbsResultSection;
window.togglePotusResultSection = togglePotusResultSection;
window.toggleAdaPbsResultSection = toggleAdaPbsResultSection;
window.exportPotusReconciliationResults = exportPotusReconciliationResults;
window.importPotusReconciliationResults = importPotusReconciliationResults;
window.exportAdaPbsReconciliationResults = exportAdaPbsReconciliationResults;
window.importAdaPbsReconciliationResults = importAdaPbsReconciliationResults;
window.transferPotusVisiblePolicies = transferPotusVisiblePolicies;
window.transferAdaPbsVisiblePolicies = transferAdaPbsVisiblePolicies;
window.clearAllPotusRows = clearAllPotusRows;
window.clearAllAdaPbsRows = clearAllAdaPbsRows;
window.sortTable = sortTable;

async function handleToggleShowAllAgencies(checked) {
  try {
    const sas = await ipcRenderer.invoke("update-super-admin-settings", { showAllAgencies: checked });
    window.superAdminSettings = sas;
    
    // Refresh local main window elements
    const agencyVal = document.getElementById("user-agency") ? document.getElementById("user-agency").value : "";
    checkAgencyForAdaPbs(agencyVal || "Acente Seçiniz");
    
    // Refresh status check immediately
    startQuickAppStatusCheck();
    
    if (checked) {
      showNotification("Super Admin ayarı güncellendi. Tüm acente ekranları aktif.", "success");
    } else {
      showNotification("Tüm acente ekranları devre dışı bırakıldı.", "info");
    }
  } catch (err) {
    console.error("Failed to toggle super admin show all agencies:", err);
    showNotification("Super Admin ayarı güncellenirken bir hata oluştu.", "error");
  }
}

window.handleToggleShowAllAgencies = handleToggleShowAllAgencies;

