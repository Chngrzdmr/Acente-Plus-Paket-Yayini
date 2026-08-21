// ============================================================================
// CRITICAL / DO NOT MODIFY WITHOUT EXPLICIT USER APPROVAL
// AGENTS.md PROTOCOL (RULE #7): scanner-view.js içerisindeki kırpma, döndürme ve OpenCV
// mantıkları dondurulmuştur. Değişiklik öncesi kullanıcı onayı ZORUNLUDUR.
// ============================================================================
const { clipboard } = require('electron');
// Not: ipcRenderer app-ui.js'te global olarak tanımlıdır, burada tekrar tanımlanmaz.
let scannerImg = new Image();
let scannerCorners = [];
let scannerMidPoints = [];
let scannerMode = "none";
let scannerDragging = false,
  dragIdx = -1,
  isMid = false;
let outputRotation = 0; // toplam döndürme açısı (derece)
let allDetectedRects = [];
let currentRectIndex = 0;

// ── Splitter (Sol/Sağ panel boyutlandırma) ──────────────────────────────────
function initScannerSplitter() {
  const splitter = document.getElementById('scanner-splitter');
  const left     = document.getElementById('scanner-left-pane');
  const right    = document.getElementById('scanner-right-pane');
  const container= document.getElementById('scanner-split-container');
  if (!splitter || !left || !right) return;

  let dragging = false, startX = 0, startLeftW = 0;

  splitter.addEventListener('mousedown', (e) => {
    dragging = true;
    startX = e.clientX;
    startLeftW = left.getBoundingClientRect().width;
    splitter.classList.add('dragging');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    e.preventDefault();
  });

  document.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const total = container.getBoundingClientRect().width;
    const newLeftW = Math.max(250, Math.min(startLeftW + (e.clientX - startX), total - 220 - 6));
    const newRightW = total - newLeftW - 6; // 6px splitter
    left.style.width  = newLeftW  + 'px';
    right.style.width = newRightW + 'px';
  });

  document.addEventListener('mouseup', () => {
    if (!dragging) return;
    dragging = false;
    splitter.classList.remove('dragging');
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  });
}
initScannerSplitter();

// ── Sidebar Bildirim ────────────────────────────────────────────────────────
function showScannerNotification(message, type = 'success') {
  const el = document.getElementById('sidebar-alert');
  if (!el) return;
  const icon = type === 'success' ? 'check-circle' : type === 'warning' ? 'triangle-exclamation' : 'triangle-exclamation';
  el.innerHTML = `<i class="fa-solid fa-${icon} me-1"></i>${message}`;
  if (type === 'success') {
    el.className = 'p-2 mt-auto alert-success-custom';
  } else if (type === 'warning') {
    el.className = 'p-2 mt-auto alert-warning-custom';
  } else {
    el.className = 'p-2 mt-auto alert-error-custom';
  }
  clearTimeout(el._hideTimer);
  el._hideTimer = setTimeout(() => {
    el.innerHTML = '';
    el.className = 'p-2 mt-auto';
  }, 6000);
}

function onOpenCvReady() {
  const statusEl = document.getElementById("opencv-status");
  if (statusEl) {
    statusEl.innerText = "OpenCV Hazır";
    statusEl.className = "badge bg-success";
  }
}

if (window.cvReady) {
  onOpenCvReady();
}

// Main.js'den gelen emir
ipcRenderer.on("go-to-scanner", (event, data) => {
  try {
    document.getElementById("scanner-view").dataset.isRuhsat = "true";
    switchView("scanner");
    
    const plakaVal = data.plaka || '';
    const seriVal = data.serialNo || '';
    const tcvknVal = data.tcVkn || '';
    
    document.getElementById("scanner-plaka").value = plakaVal;
    document.getElementById("scanner-seri").value = seriVal;
    document.getElementById("scanner-tcvkn").value = tcvknVal;

    // Aktar butonunu güncelle ve göster
    updateScannerTransferButton();

    let imgData = null;
    if (data.base64Png) {
      imgData = 'data:image/png;base64,' + data.base64Png;
    } else {
      try {
        imgData = clipboard.readImage().toDataURL();
      } catch (clipErr) {
        console.error("Panodan resim okuma hatası:", clipErr);
      }
    }

    if (imgData) {
      loadScannerImage(imgData);
    } else {
      showNotification("Hata: Görsel verisi bulunamadı!", "error");
      if (typeof lastProcessedQR !== 'undefined') lastProcessedQR = null;
    }
  } catch (err) {
    showNotification("go-to-scanner hatası: " + err.message, "error");
    console.error("go-to-scanner listener hatası:", err);
    if (typeof lastProcessedQR !== 'undefined') lastProcessedQR = null;
  }
});

// Ruhsat dışı genel belgeleri sessizce yükleyen dinleyici
ipcRenderer.on("load-generic-document", (event, data) => {
  try {
    document.getElementById("scanner-view").dataset.isRuhsat = "false";
    
    // Ruhsat alanlarını temizle
    document.getElementById("scanner-plaka").value = '';
    document.getElementById("scanner-seri").value = '';
    document.getElementById("scanner-tcvkn").value = '';

    // Aktar butonunu gizle
    updateScannerTransferButton();

    let imgData = null;
    if (data.base64Png) {
      imgData = 'data:image/png;base64,' + data.base64Png;
    } else {
      try {
        imgData = clipboard.readImage().toDataURL();
      } catch (clipErr) {
        console.error("Panodan resim okuma hatası:", clipErr);
      }
    }

    if (imgData) {
      loadScannerImage(imgData);
    }
  } catch (err) {
    console.error("load-generic-document listener hatası:", err);
  }
});

function loadScannerImage(base64) {
  try {
    scannerImg.src = base64;
    scannerImg.onload = () => {
      try {
        outputRotation = 0; // Yeni görsel yüklendiğinde döndürmeyi sıfırla
        const canvas = document.getElementById('canvasInput');
        canvas.width = scannerImg.width;
        canvas.height = scannerImg.height;
        autoDetectCorners();
        drawScannerUI();
        processPerspective();
      } catch (onloadErr) {
        showNotification("Görsel işleme hatası: " + onloadErr.message, "error");
        if (typeof lastProcessedQR !== 'undefined') lastProcessedQR = null;
      }
    };
  } catch (err) {
    showNotification("loadScannerImage hatası: " + err.message, "error");
    if (typeof lastProcessedQR !== 'undefined') lastProcessedQR = null;
  }
}

function clearScanner() {
    if(!confirm("Mevcut çalışmayı temizlemek istediğinize emin misiniz?")) return;
    
    // Verileri sıfırla
    document.getElementById('scanner-plaka').value = '';
    document.getElementById('scanner-seri').value = '';
    document.getElementById('scanner-tcvkn').value = '';
    
    // Canvas'ları temizle
    const canvasIn = document.getElementById('canvasInput');
    const ctxIn = canvasIn.getContext('2d');
    ctxIn.clearRect(0, 0, canvasIn.width, canvasIn.height);
    
    const ctxOut = document.getElementById('canvasOutput').getContext('2d');
    ctxOut.clearRect(0, 0, 1240, 1754);
    
    // Pano önbelleğini sıfırla
    scannerImg = new Image();
    scannerCorners = [];
    outputRotation = 0; // Döndürme açısını sıfırla
    if (typeof lastProcessedQR !== 'undefined') lastProcessedQR = null;

    // Aktar butonunu gizle
    updateScannerTransferButton();
}

// CRITICAL: DO NOT SIMPLIFY — Akıllı 3 aşamalı belge tespiti.
// Ruhsat arka plandan (koyu zemin / açık belge) gerçek köşeleri yakalar.
// İç bölmelerin seçilmesini önlemek için RETR_EXTERNAL + skor filtresi kullanılır.
function autoDetectCorners() {
  const imgW = scannerImg.width;
  const imgH = scannerImg.height;
  const totalArea = imgW * imgH;

  let src = cv.imread(scannerImg);
  let gray = new cv.Mat();
  let blurred = new cv.Mat();
  cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
  cv.GaussianBlur(gray, blurred, new cv.Size(7, 7), 0);

  allDetectedRects = [];
  currentRectIndex = 0;

  // ── Aşama 1: Otsu global threshold (koyu zemin / açık belge ayrımı) ──────
  // Bu yaklaşım ruhsatın arka plandan net ayrılmasını sağlar.
  // Adaptif threshold'dan farkı: iç çizgileri kontur YAPMAZ.
  let otsuThresh = new cv.Mat();
  cv.threshold(blurred, otsuThresh, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU);

  // Morfolojik kapama: küçük delikleri kapatarak belgeyi sağlamlaştır
  let kernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(9, 9));
  let closed = new cv.Mat();
  cv.morphologyEx(otsuThresh, closed, cv.MORPH_CLOSE, kernel);
  kernel.delete();

  _extractDocumentContours(closed, totalArea, 'otsu');
  closed.delete();
  otsuThresh.delete();

  // ── Aşama 2: Eğer Otsu iyi sonuç vermediyse — Canny edge yedek ───────────
  if (!_hasBestDocumentCandidate(totalArea)) {
    let cannyEdges = new cv.Mat();
    cv.Canny(blurred, cannyEdges, 50, 150);

    // Dilation: edge hatlarını birleştir
    let dKernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(5, 5));
    let dilated = new cv.Mat();
    cv.dilate(cannyEdges, dilated, dKernel);
    dKernel.delete();
    cannyEdges.delete();

    _extractDocumentContours(dilated, totalArea, 'canny');
    dilated.delete();
  }

  // ── Aşama 3: Adaptif threshold yedek (eski yöntem, son çare) ─────────────
  if (!_hasBestDocumentCandidate(totalArea)) {
    let adaptThresh = new cv.Mat();
    cv.adaptiveThreshold(blurred, adaptThresh, 255,
      cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY_INV, 11, 2);
    _extractDocumentContours(adaptThresh, totalArea, 'adaptive');
    adaptThresh.delete();
  }

  // ── Sıralama: En iyi belge adayını öne al ────────────────────────────────
  // Skor = Alan büyüklüğü × konveksite × aspect-ratio uyumu
  allDetectedRects.sort((a, b) => b.score - a.score);

  // ── Çift sayfa birleştirme: Ruhsat açık kitap gibi 2 sayfa olabilir ───────
  // İki komşu/benzer sayfa bulunursa birleştirilmiş seçim en öne eklenir.
  _tryMergeAdjacentPages(totalArea);

  if (allDetectedRects.length > 0) {
    scannerCorners = allDetectedRects[0].pts;
  } else {
    scannerCorners = [
      { x: imgW * 0.05, y: imgH * 0.05 },
      { x: imgW * 0.95, y: imgH * 0.05 },
      { x: imgW * 0.95, y: imgH * 0.95 },
      { x: imgW * 0.05, y: imgH * 0.95 },
    ];
  }

  updateScannerMidPoints();
  src.delete();
  gray.delete();
  blurred.delete();
}

// Verilen binary mask üzerinde kontur bulup allDetectedRects'e ekler
function _extractDocumentContours(mask, totalArea, source) {
  const imgW = scannerImg.width;
  const imgH = scannerImg.height;

  let contours = new cv.MatVector();
  let hierarchy = new cv.Mat();
  // RETR_EXTERNAL: sadece en dış konturlar → iç bölmeler YOK SAYILIR
  cv.findContours(mask, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

  for (let i = 0; i < contours.size(); ++i) {
    let cnt = contours.get(i);
    let area = cv.contourArea(cnt);

    // Çok küçük (<= görüntünün %2'si) ve çok büyük (>= %99'u) alanları atla
    if (area < totalArea * 0.02 || area > totalArea * 0.99) {
      cnt.delete();
      continue;
    }

    // Border-proximity filtresi: 3+ kenara dokunan konturlar arka plandır
    // (pencere çerçevesi, masa yüzeyi vb.) — ruhsat kenarda olmaz
    const br = cv.boundingRect(cnt);
    const bm = 0.04; // %4 kenar marjı
    const touchesT = br.y                    < imgH * bm;
    const touchesB = (br.y + br.height)      > imgH * (1 - bm);
    const touchesL = br.x                    < imgW * bm;
    const touchesR = (br.x + br.width)       > imgW * (1 - bm);
    const touchCount = [touchesT, touchesB, touchesL, touchesR].filter(Boolean).length;
    if (touchCount >= 3) {
      cnt.delete();
      continue;
    }

    let hull = new cv.Mat();
    cv.convexHull(cnt, hull);
    const hullArea = cv.contourArea(hull);
    const convexity = hullArea > 0 ? area / hullArea : 0;

    // Birden fazla epsilon ile dene — belge biraz bükülmüş olabilir
    const epsilons = [0.02, 0.03, 0.04, 0.06];
    for (const eps of epsilons) {
      let approx = new cv.Mat();
      cv.approxPolyDP(hull, approx, eps * cv.arcLength(hull, true), true);

      if (approx.rows === 4) {
        let pts = [];
        for (let j = 0; j < 4; j++) {
          pts.push({
            x: approx.data32S[j * 2],
            y: approx.data32S[j * 2 + 1],
          });
        }
        const ordered = orderPoints(pts);

        // Aspect ratio filtresi: makul bir dikdörtgen (0.3 – 3.5 arası oran)
        const w = Math.hypot(ordered[1].x - ordered[0].x, ordered[1].y - ordered[0].y);
        const h = Math.hypot(ordered[3].x - ordered[0].x, ordered[3].y - ordered[0].y);
        const aspect = w > 0 && h > 0 ? Math.max(w, h) / Math.min(w, h) : 99;
        if (aspect > 3.5 || aspect < 0.3) {
          approx.delete();
          continue;
        }

        // Skor hesapla: büyük, konveks ve uygun oranlı belgeler öne çıkar
        const areaNorm = area / totalArea;          // 0-1
        const aspectScore = 1 - Math.abs(aspect - 1.41) / 3; // A4'e yakınlık
        const score = areaNorm * 0.7 + convexity * 0.2 + Math.max(0, aspectScore) * 0.1;

        // Aynı kontur birden fazla epsilon ile eklenmemesi için kontrol
        const isDuplicate = allDetectedRects.some(r => {
          const d0 = Math.hypot(r.pts[0].x - ordered[0].x, r.pts[0].y - ordered[0].y);
          return d0 < 20;
        });

        if (!isDuplicate) {
          allDetectedRects.push({ area, score, pts: ordered, source });
        }
        approx.delete();
        break; // İlk geçerli epsilon yeterli
      }
      approx.delete();
    }
    hull.delete();
    cnt.delete();
  }
  contours.delete();
  hierarchy.delete();
}

// Toplam alanın %20'sinden büyük ve makul skora sahip aday var mı?
function _hasBestDocumentCandidate(totalArea) {
  return allDetectedRects.some(r => r.area >= totalArea * 0.20 && r.score >= 0.3);
}

// CRITICAL: DO NOT REMOVE — Ruhsat çift sayfa birleştirme mantığı.
// Açık kitap gibi fotoğraflanan ruhsatlarda iki yarı ayrı yakalanır.
// Bu fonksiyon iki komşu/benzer dikdörtgeni tek seçime birleştirir ve
// allDetectedRects listesinin BAŞINA ekler (varsayılan seçim olur).
function _tryMergeAdjacentPages(totalArea) {
  // En az 2 aday gerekli
  if (allDetectedRects.length < 2) return;

  const imgW = scannerImg.width;
  const imgH = scannerImg.height;
  // Fotoğrafın kısa kenar uzunluğu — mesafe eşiği için referans
  const shortSide = Math.min(imgW, imgH);

  // İlk 6 adayı karşılaştır (performans)
  const candidates = allDetectedRects.slice(0, 6);

  let bestMerge = null;
  let bestMergeScore = -1;

  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      const a = candidates[i];
      const b = candidates[j];

      // 1) Boyut benzerliği: ikisi de benzer büyüklükte olmalı (maks 3x fark)
      const sizeRatio = Math.max(a.area, b.area) / Math.min(a.area, b.area);
      if (sizeRatio > 3.0) continue;

      // 2) Her iki sayfanın merkezi
      const cA = {
        x: (a.pts[0].x + a.pts[1].x + a.pts[2].x + a.pts[3].x) / 4,
        y: (a.pts[0].y + a.pts[1].y + a.pts[2].y + a.pts[3].y) / 4,
      };
      const cB = {
        x: (b.pts[0].x + b.pts[1].x + b.pts[2].x + b.pts[3].x) / 4,
        y: (b.pts[0].y + b.pts[1].y + b.pts[2].y + b.pts[3].y) / 4,
      };

      // 3) Merkezler arası mesafe: kısa kenarın %80'inden az olmalı (komşu sayfalar)
      const dist = Math.hypot(cA.x - cB.x, cA.y - cB.y);
      if (dist > shortSide * 0.80) continue;

      // 4) Sekiz noktanın Convex Hull'u → approxPolyDP ile sıkı 4 köşe
      // (Eski min/max bounding box eğimli belgelerde çok büyük alan yaratıyordu)
      const allPts = [...a.pts, ...b.pts];
      const ptsFlat = allPts.flatMap(p => [Math.round(p.x), Math.round(p.y)]);
      let ptsMat = cv.matFromArray(allPts.length, 1, cv.CV_32SC2, ptsFlat);
      let hullMat = new cv.Mat();
      cv.convexHull(ptsMat, hullMat, false, true); // returnPoints = true
      const mergedArea = cv.contourArea(hullMat);

      // Alan oranı kontrolü: birleşik hull alanı iki sayfanın toplamının
      // 1.4 katından fazlaysa sayfalar gerçekten komşu değildir — atla
      const sumAreas = a.area + b.area;
      if (mergedArea > sumAreas * 1.4 || mergedArea > totalArea * 0.92) {
        ptsMat.delete();
        hullMat.delete();
        continue;
      }

      // 5) Birleşik aspect ratio makul mu?
      let approxMat = new cv.Mat();
      cv.approxPolyDP(hullMat, approxMat, 0.05 * cv.arcLength(hullMat, true), true);

      let mergedPts;
      if (approxMat.rows === 4) {
        mergedPts = [];
        for (let k = 0; k < 4; k++) {
          mergedPts.push({ x: approxMat.data32S[k * 2], y: approxMat.data32S[k * 2 + 1] });
        }
      } else {
        // approxPolyDP 4 nokta veremezse genişletilmiş epsilon ile tekrar dene
        approxMat.delete();
        approxMat = new cv.Mat();
        cv.approxPolyDP(hullMat, approxMat, 0.10 * cv.arcLength(hullMat, true), true);
        if (approxMat.rows === 4) {
          mergedPts = [];
          for (let k = 0; k < 4; k++) {
            mergedPts.push({ x: approxMat.data32S[k * 2], y: approxMat.data32S[k * 2 + 1] });
          }
        } else {
          // Son çare: min/max bounding box (eski yöntem)
          const xs = allPts.map(p => p.x);
          const ys = allPts.map(p => p.y);
          mergedPts = [
            { x: Math.min(...xs), y: Math.min(...ys) },
            { x: Math.max(...xs), y: Math.min(...ys) },
            { x: Math.max(...xs), y: Math.max(...ys) },
            { x: Math.min(...xs), y: Math.max(...ys) },
          ];
        }
      }
      ptsMat.delete();
      hullMat.delete();
      approxMat.delete();

      const ordered = orderPoints(mergedPts);
      const mW = Math.hypot(ordered[1].x - ordered[0].x, ordered[1].y - ordered[0].y);
      const mH = Math.hypot(ordered[3].x - ordered[0].x, ordered[3].y - ordered[0].y);
      const aspect = mW > 0 && mH > 0 ? Math.max(mW, mH) / Math.min(mW, mH) : 99;
      if (aspect > 4.0 || aspect < 0.25) continue;

      // 6) Merge skoru: iki sayfanın toplam alanı + birlik bonusu
      const mergeScore = (a.score + b.score) + 0.5; // Birleşik seçime bonus

      if (mergeScore > bestMergeScore) {
        bestMergeScore = mergeScore;
        bestMerge = {
          area: mergedArea,
          score: mergeScore,
          source: 'merged-pages',
          pts: ordered,
        };
      }
    }
  }

  if (bestMerge) {
    // Başa ekle → varsayılan seçim olarak gösterilir
    allDetectedRects.unshift(bestMerge);
  }
}

function cycleScannerRect() {
  if (allDetectedRects.length <= 1) return; // Döngü yapacak bir şey yok
  
  currentRectIndex = (currentRectIndex + 1) % allDetectedRects.length;
  scannerCorners = allDetectedRects[currentRectIndex].pts;
  updateScannerMidPoints();
  drawScannerUI();
  processPerspective();
}

function orderPoints(pts) {
  const sum = pts.map((p) => p.x + p.y);
  const diff = pts.map((p) => p.x - p.y);
  return [
    pts[sum.indexOf(Math.min(...sum))],
    pts[diff.indexOf(Math.max(...diff))],
    pts[sum.indexOf(Math.max(...sum))],
    pts[diff.indexOf(Math.min(...diff))],
  ];
}

function setScannerMode(m) {
  scannerMode = m;
  document
    .querySelectorAll(".btn-outline-primary")
    .forEach((b) => b.classList.remove("active"));
  document
    .getElementById("mode" + m.charAt(0).toUpperCase() + m.slice(1))
    .classList.add("active");
  // "4 Köşe Normal" modunda köşeleri yeniden otomatik algıla
  if (m === "none" && scannerImg.src && scannerImg.width > 0) {
    autoDetectCorners();
  }
  updateScannerMidPoints();
  drawScannerUI();
}

function updateScannerMidPoints() {
  scannerMidPoints = [];
  if (scannerMode === "vert") {
    scannerMidPoints.push({
      x: (scannerCorners[0].x + scannerCorners[1].x) / 2,
      y: (scannerCorners[0].y + scannerCorners[1].y) / 2,
    });
    scannerMidPoints.push({
      x: (scannerCorners[2].x + scannerCorners[3].x) / 2,
      y: (scannerCorners[2].y + scannerCorners[3].y) / 2,
    });
  } else if (scannerMode === "horz") {
    scannerMidPoints.push({
      x: (scannerCorners[1].x + scannerCorners[2].x) / 2,
      y: (scannerCorners[1].y + scannerCorners[2].y) / 2,
    });
    scannerMidPoints.push({
      x: (scannerCorners[0].x + scannerCorners[3].x) / 2,
      y: (scannerCorners[0].y + scannerCorners[3].y) / 2,
    });
  }
}

function drawScannerUI() {
  const canvas = document.getElementById("canvasInput");
  const ctx = canvas.getContext("2d");
  ctx.drawImage(scannerImg, 0, 0);

  ctx.lineWidth = Math.max(canvas.width / 200, 3);
  ctx.strokeStyle = "#00FF00";
  ctx.beginPath();
  ctx.moveTo(scannerCorners[0].x, scannerCorners[0].y);
  ctx.lineTo(scannerCorners[1].x, scannerCorners[1].y);
  ctx.lineTo(scannerCorners[2].x, scannerCorners[2].y);
  ctx.lineTo(scannerCorners[3].x, scannerCorners[3].y);
  ctx.closePath();
  ctx.stroke();

  scannerCorners.forEach((p) => {
    ctx.fillStyle = "#007bff";
    ctx.beginPath();
    ctx.arc(p.x, p.y, ctx.lineWidth * 3, 0, Math.PI * 2);
    ctx.fill();
  });
  scannerMidPoints.forEach((p) => {
    ctx.fillStyle = "#ff4444";
    ctx.beginPath();
    ctx.arc(p.x, p.y, ctx.lineWidth * 3, 0, Math.PI * 2);
    ctx.fill();
  });
}

// Mouse Eventleri (Canvas etkileşimi)
const cvIn = document.getElementById("canvasInput");
cvIn.onmousedown = (e) => {
  const r = cvIn.getBoundingClientRect(),
    s = cvIn.width / r.width;
  const mx = (e.clientX - r.left) * s,
    my = (e.clientY - r.top) * s;
  const threshold = 30 * s;
  scannerMidPoints.forEach((p, i) => {
    if (Math.hypot(p.x - mx, p.y - my) < threshold) {
      scannerDragging = true;
      dragIdx = i;
      isMid = true;
    }
  });
  if (!scannerDragging)
    scannerCorners.forEach((p, i) => {
      if (Math.hypot(p.x - mx, p.y - my) < threshold) {
        scannerDragging = true;
        dragIdx = i;
        isMid = false;
      }
    });
};
window.onmousemove = (e) => {
  if (!scannerDragging) return;
  const r = cvIn.getBoundingClientRect(),
    s = cvIn.width / r.width;
  const target = isMid ? scannerMidPoints : scannerCorners;
  target[dragIdx].x = (e.clientX - r.left) * s;
  target[dragIdx].y = (e.clientY - r.top) * s;
  drawScannerUI();
};
window.onmouseup = () => {
  if (scannerDragging) processPerspective();
  scannerDragging = false;
};

function processPerspective() {
  // Canvas boşsa veya resim yüklü değilse çalışma
  if (!scannerImg.src || scannerImg.width === 0 || scannerCorners.length === 0) return;
  let src = cv.imread(scannerImg);

  // Dinamik W ve H hesaplama (orijinal çözünürlüğü korumak için)
  const p0 = scannerCorners[0];
  const p1 = scannerCorners[1];
  const p2 = scannerCorners[2];
  const p3 = scannerCorners[3];

  const w1 = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  const w2 = Math.hypot(p2.x - p3.x, p2.y - p3.y);
  let W = Math.round(Math.max(w1, w2));

  const h1 = Math.hypot(p3.x - p0.x, p3.y - p0.y);
  const h2 = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  let H = Math.round(Math.max(h1, h2));

  // Minimum boyut garantisi
  if (W < 100) W = 100;
  if (H < 100) H = 100;

  let dst = new cv.Mat.zeros(H, W, cv.CV_8UC4);

  if (scannerMode === "none") {
    applyWarp(src, dst, scannerCorners, [0, 0, W, 0, W, H, 0, H], W, H);
  } else if (scannerMode === "vert") {
    applyWarp(
      src,
      dst,
      [
        scannerCorners[0],
        scannerMidPoints[0],
        scannerMidPoints[1],
        scannerCorners[3],
      ],
      [0, 0, W / 2, 0, W / 2, H, 0, H],
      W,
      H,
    );
    applyWarp(
      src,
      dst,
      [
        scannerMidPoints[0],
        scannerCorners[1],
        scannerCorners[2],
        scannerMidPoints[1],
      ],
      [W / 2, 0, W, 0, W, H, W / 2, H],
      W,
      H,
    );
  } else if (scannerMode === "horz") {
    applyWarp(
      src,
      dst,
      [
        scannerCorners[0],
        scannerCorners[1],
        scannerMidPoints[0],
        scannerMidPoints[1],
      ],
      [0, 0, W, 0, W, H / 2, 0, H / 2],
      W,
      H,
    );
    applyWarp(
      src,
      dst,
      [
        scannerMidPoints[1],
        scannerMidPoints[0],
        scannerCorners[2],
        scannerCorners[3],
      ],
      [0, H / 2, W, H / 2, W, H, 0, H],
      W,
      H,
    );
  }
  cv.imshow("canvasOutput", dst);
  document.getElementById("saveDocBtn").disabled = false;
  src.delete();
  dst.delete();

  // Döndürme durumunu uygula
  if (outputRotation !== 0) {
    const srcCanvas = document.getElementById('canvasOutput');
    const isLandscape = outputRotation === 90 || outputRotation === 270;
    const dstW = isLandscape ? srcCanvas.height : srcCanvas.width;
    const dstH = isLandscape ? srcCanvas.width  : srcCanvas.height;

    const tmp = document.createElement('canvas');
    tmp.width  = dstW;
    tmp.height = dstH;
    const ctx = tmp.getContext('2d');
    ctx.translate(dstW / 2, dstH / 2);
    ctx.rotate((outputRotation * Math.PI) / 180);
    ctx.drawImage(srcCanvas, -srcCanvas.width / 2, -srcCanvas.height / 2);

    srcCanvas.width  = dstW;
    srcCanvas.height = dstH;
    srcCanvas.getContext('2d').drawImage(tmp, 0, 0);
  }

  // Otomatik döndürme devre dışı bırakıldı — kullanıcı sola/sağa döndür butonlarını kullanır
}

function autoRotateRuhsat(canvas) {
  try {
    const jsQR = require("jsqr");
    // Hızlı tarama için küçültülmüş bir kopya oluşturalım
    const scale = Math.min(1, 800 / Math.max(canvas.width, canvas.height));
    const w = Math.round(canvas.width * scale);
    const h = Math.round(canvas.height * scale);
    
    const tmp = document.createElement('canvas');
    tmp.width = w;
    tmp.height = h;
    const ctx = tmp.getContext('2d');
    ctx.drawImage(canvas, 0, 0, w, h);
    
    // jsQR ile QR kodu ara
    const imgData = ctx.getImageData(0, 0, w, h);
    const code = jsQR(imgData.data, w, h, { inversionAttempts: "dontInvert" });
    
    if (code && code.location) {
      const qrY = code.location.topRightCorner.y;
      // QR üst yarıdaysa, sağa döndür (90). QR alt yarıdaysa sola döndür (270)
      if (qrY < h / 2) {
        outputRotation = 90;
      } else {
        outputRotation = 270;
      }
    } else {
      // QR bulunamazsa varsayılan olarak sağa döndür
      outputRotation = 90;
    }
    
    // Yeni döndürme açısıyla görünümü tazele
    processPerspective();
  } catch (e) {
    console.error("Auto rotate failed:", e);
    outputRotation = 90;
    processPerspective();
  }
}

function applyWarp(src, dst, srcPts, dstCoords, W, H) {
  let sCoords = cv.matFromArray(4, 1, cv.CV_32FC2, [
    srcPts[0].x,
    srcPts[0].y,
    srcPts[1].x,
    srcPts[1].y,
    srcPts[2].x,
    srcPts[2].y,
    srcPts[3].x,
    srcPts[3].y,
  ]);
  let dCoords = cv.matFromArray(4, 1, cv.CV_32FC2, dstCoords);
  let M = cv.getPerspectiveTransform(sCoords, dCoords);
  let temp = new cv.Mat();
  cv.warpPerspective(src, temp, M, new cv.Size(W, H));
  let rect = new cv.Rect(
    dstCoords[0],
    dstCoords[1],
    dstCoords[4] - dstCoords[0] || W,
    dstCoords[5] - dstCoords[1] || H,
  );
  temp.roi(rect).copyTo(dst.roi(rect));
  sCoords.delete();
  dCoords.delete();
  M.delete();
  temp.delete();
}

async function saveScannerResult() {
  const isRuhsat = document.getElementById("scanner-view").dataset.isRuhsat !== "false";
  
  const plaka  = document.getElementById('scanner-plaka').value || 'BELGE';
  const seri   = document.getElementById('scanner-seri').value  || '';
  const tcvkn  = document.getElementById('scanner-tcvkn').value || '';

  // Benzersiz kimlik: önce TC/VKN, sonra Seri No, son çare timestamp
  const uniqueId = tcvkn || seri || Date.now();
  const seriSuffix = seri ? `_${seri}` : '';

  // Döndürme uygulanmış tam çözünürlüklü veri
  const base64Data = document.getElementById('canvasOutput').toDataURL('image/png');
  document.getElementById('saveDocBtn').disabled = true;

  let result;
  if (isRuhsat) {
    // Dosya adı: PLAKA_SERİNO_TCVKN RUHSAT.png — TC aynı kaldığı sürece aynı ad
    const fileName = `${plaka}${seriSuffix}_${uniqueId} RUHSAT.png`;
    result = await ipcRenderer.invoke('save-captured-image', { base64Data, fileName });
  } else {
    const defaultFileName = `SATIŞ SÖZLEŞMESİ.png`;
    result = await ipcRenderer.invoke('save-captured-image-as', { base64Data, defaultFileName });
  }
  
  document.getElementById('saveDocBtn').disabled = false;

  if (result.success) {
    if (result.alreadyExists) {
      showScannerNotification(`⚠ Bu ruhsat zaten kayıtlı — dosya yeniden yazılmadı.`, 'warning');
    } else {
      showScannerNotification(`✓ Belge başarıyla kaydedildi.`, 'success');
    }
  } else {
    if (result.error !== 'Kaydetme işlemi iptal edildi.') {
      showScannerNotification(`✗ Kayıt hatası: ${result.error}`, 'error');
    }
  }
}

async function selectCaptureFolder() {
    const folder = await ipcRenderer.invoke('select-folder'); 
    if (folder) document.getElementById('user-capture-path').value = folder;
}

function scannerQueryTramer() {
  const plaka = document.getElementById("scanner-plaka").value || "";
  const tcVkn = document.getElementById("scanner-tcvkn").value || "";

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
    window._cachedDoganiumResult = syntheticResult;
    window.openTramerSorguModal(syntheticResult);
  }, 200);
}

function scannerCopyToClipboard() {
  const plaka = document.getElementById("scanner-plaka").value || "";
  const tcVkn = document.getElementById("scanner-tcvkn").value || "";
  const serialNo = document.getElementById("scanner-seri").value || "";
  const text = `Ruhsat Seri No: ${serialNo}\nPlaka: ${plaka}\nTC/VKN: ${tcVkn}`;
  navigator.clipboard.writeText(text).then(() => {
    const btn = document.getElementById("scanner-copy-btn");
    const original = btn.innerHTML;
    btn.innerHTML = '<i class="fa-solid fa-check me-2"></i>Kopyalandı!';
    btn.className = "btn btn-success btn-sm";
    setTimeout(() => {
      btn.innerHTML = original;
      btn.className = "btn btn-outline-info btn-sm";
    }, 2000);
  });
}

// ── Döndürme ────────────────────────────────────────────────────────────────
function rotateOutput(degrees) {
  outputRotation = ((outputRotation + degrees) % 360 + 360) % 360;
  processPerspective();
}


// ── Önizleme Modalı ─────────────────────────────────────────────────────────
function openScannerPreview() {
  const out = document.getElementById('canvasOutput');
  if (!out.width || !out.height) return;
  const img = document.getElementById('scanner-preview-img');
  img.src = out.toDataURL('image/png');
  const modal = new bootstrap.Modal(document.getElementById('scannerPreviewModal'));
  modal.show();
}

// ── Tekil alan kopyalama ──────────────────────────────────────────────────
function scannerCopyField(inputId, btn) {
  const val = document.getElementById(inputId).value || '';
  if (!val) return;
  navigator.clipboard.writeText(val).then(() => {
    const icon = btn.querySelector('i');
    const origClass = icon ? icon.className : '';
    if (icon) icon.className = 'fa-solid fa-check';
    btn.classList.replace('btn-outline-secondary', 'btn-success');
    showScannerNotification(`📋 Kopyalandı: ${val}`, 'success');
    setTimeout(() => {
      if (icon) icon.className = origClass;
      btn.classList.replace('btn-success', 'btn-outline-secondary');
    }, 1800);
  });
}

// ── Plaka dropdown kopyalama ──────────────────────────────────────────────
function scannerCopyPlaka(mode) {
  const raw = (document.getElementById('scanner-plaka').value || '').trim();
  if (!raw) return;

  let text = raw;
  if (mode === 'short') {
    text = raw.replace(/^\d{2}/, '');
  }

  const label = mode === 'short' ? 'Plaka (Kısa)' : 'Plaka';

  navigator.clipboard.writeText(text).then(() => {
    showScannerNotification(`📋 Kopyalandı → ${label}: ${text}`, 'success');
    const input = document.getElementById('scanner-plaka');
    const origBg = input.style.background;
    input.style.background = 'rgba(25,135,84,0.18)';
    setTimeout(() => { input.style.background = origBg; }, 1500);
  });
}

// ── Seri No dropdown kopyalama ───────────────────────────────────────────────
function scannerCopySeri(mode) {
  const raw = (document.getElementById('scanner-seri').value || '').trim();
  if (!raw) return;

  let text = raw;
  if (mode === 'last6') {
    text = raw.slice(-6);
  }

  const label = mode === 'last6' ? 'Seri No (Son 6)' : 'Seri No';

  navigator.clipboard.writeText(text).then(() => {
    showScannerNotification(`📋 Kopyalandı → ${label}: ${text}`, 'success');
    const input = document.getElementById('scanner-seri');
    const origBg = input.style.background;
    input.style.background = 'rgba(25,135,84,0.18)';
    setTimeout(() => { input.style.background = origBg; }, 1500);
  });
}

// ── Veri Aktarma (Doğanium & Potus Otomasyonu) ──────────────────────────────
async function updateScannerTransferButton() {
  try {
    const transferBtn = document.getElementById("scanner-aktar-btn");
    const transferText = document.getElementById("scanner-aktar-btn-text");
    if (!transferBtn) return;

    const isRuhsat = document.getElementById("scanner-view").dataset.isRuhsat !== "false";
    if (!isRuhsat) {
      transferBtn.style.display = "none";
      return;
    }

    const settings = await ipcRenderer.invoke("get-user-settings").catch(() => ({}));
    const agency = settings.mainAgency || "";
    const isShop = agency.includes("Sigorta Shop");
    const appName = isShop ? "Potus'a" : "Doğanium'a";

    if (transferText) {
      transferText.innerText = `${appName} Aktar`;
    }
    transferBtn.style.display = "block";
  } catch (err) {
    console.error("updateScannerTransferButton error:", err);
  }
}

async function scannerTransferData() {
  const plakaVal = (document.getElementById('scanner-plaka').value || '').trim();
  const seriVal  = (document.getElementById('scanner-seri').value || '').trim();
  const tcVal    = (document.getElementById('scanner-tcvkn').value || '').trim();

  if (!plakaVal && !seriVal && !tcVal) {
    showNotification("Aktarılacak bilgi bulunamadı. Lütfen alanları kontrol edin.", "warning");
    return;
  }

  const transferBtn = document.getElementById("scanner-aktar-btn");
  if (transferBtn) transferBtn.disabled = true;

  try {
    const settings = await ipcRenderer.invoke("get-user-settings").catch(() => ({}));
    const agency = settings.mainAgency || "";
    const isShop = agency.includes("Sigorta Shop");
    const appName = isShop ? "Potus" : "Doğanium";
    const channel = isShop ? "transfer-to-potus" : "transfer-to-doganium";

    showNotification(`${appName} ekranına aktarılıyor, lütfen bekleyin...`, "info");

    const result = await ipcRenderer.invoke(channel, {
      plaka: plakaVal,
      seri: seriVal,
      tc: tcVal
    });

    if (result && result.success) {
      showNotification(`✓ Veriler başarıyla ${appName} ekranına aktarıldı.`, "success");
    } else {
      showNotification(`✗ Aktarım Başarısız: ${result ? result.error : 'Bilinmeyen hata'}`, "error");
    }
  } catch (err) {
    showNotification(`✗ Aktarım Hatası: ${err.message}`, "error");
    console.error("scannerTransferData error:", err);
  } finally {
    if (transferBtn) transferBtn.disabled = false;
  }
}

// İlk yüklemede buton durumunu kontrol et
updateScannerTransferButton();



