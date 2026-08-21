// ==========================================================================
// Acente Plus — Poliçe No Çıkarıcı (PNÇ) Logic
// CRITICAL / DO NOT MODIFY WITHOUT EXPLICIT USER APPROVAL
// AGENTS.md PROTOCOL (RULE #2 & #7): PNÇ regex kuralları ve ayıklama mantığı dondurulmuştur.
// Değişiklik öncesi kullanıcı onayı ZORUNLUDUR.
// ==========================================================================

// Global state
let filesList = [];
let extractionRules = [];

// Default system rules for Turkish insurance companies
const DEFAULT_RULES = [
    { id: 'sys-sompo', name: 'Sompo Sigorta', keyword: 'Sompo', regex: '\\b(311\\d{12}|\\d{15})\\b', isSystem: true },
    { id: 'sys-hepiyi', name: 'Hepiyi Sigorta', keyword: 'Hepiyi', regex: '\\b(301\\d{12}|\\d{15})\\b', isSystem: true },
    { id: 'sys-neova', name: 'Neova Sigorta', keyword: 'Neova', regex: '(?:(?<!önceki\\s+|ö\\.\\s*|öncekı\\s+|ö\\.\\s*)Pol[iı]çe\\s*No\\s*[:\\-\\s]*(\\d{9})\\b|\\b(\\d{9})\\s*Pol[iı]çe\\s*No\\b)', isSystem: true },
    { id: 'sys-koru', name: 'Koru Sigorta', keyword: 'Koru', regex: '\\b(325\\d{6}|\\d{9})\\b', isSystem: true },
    { id: 'sys-ana', name: 'Ana Sigorta', keyword: 'Ana Sigorta', regex: '\\b(\\d{8})\\b', isSystem: true },
    { id: 'sys-unico', name: 'Unico Sigorta', keyword: 'Unico', regex: '\\b(199\\d{6}|\\d{9})\\b', isSystem: true },
    { id: 'sys-zurich', name: 'Zurich Sigorta', keyword: 'Zurich', regex: '\\b(33\\d{6}|\\d{8})\\b', isSystem: true },
    { id: 'sys-mapfre', name: 'Mapfre Sigorta', keyword: 'Mapfre', regex: '\\b(41\\d{11}|\\d{13})\\b', isSystem: true },
    { id: 'sys-emaa', name: 'Emaa Sigorta', keyword: 'Emaa', regex: '\\/([0-9]{8})\\/', isSystem: true },
    { id: 'sys-ray', name: 'Ray Sigorta', keyword: 'Ray', regex: '\\b(15[78]\\d{7}|127\\d{7}|\\d{10})\\b', isSystem: true },
    { id: 'sys-doga', name: 'Doğa Sigorta', keyword: 'Doğa', regex: '\\b(195\\d{6}|\\d{9})\\b', isSystem: true },
    { id: 'sys-hdi', name: 'Hdi Sigorta', keyword: 'HDI', regex: '\\b(200\\d{10}|\\d{13})\\b', isSystem: true },
    { id: 'sys-turkiye', name: 'Türkiye Sigorta', keyword: 'Türkiye Sigorta', regex: '\\b(959\\d{6}|\\d{9})\\b', isSystem: true },
    { id: 'sys-turknippon', name: 'Türk Nippon Sigorta', keyword: 'Nippon', regex: '\\b(229\\d{6}|\\d{9})\\b', isSystem: true },
    { id: 'sys-referans', name: 'Referans Sigorta', keyword: 'Referans', regex: '\\b(13\\d{7}|\\d{9})\\b', isSystem: true },
    { id: 'sys-seker', name: 'Şeker Sigorta', keyword: 'Şeker', regex: '\\b(29\\d{6}|\\d{8})\\b', isSystem: true },
    { id: 'sys-corpus', name: 'Corpus Sigorta', keyword: 'Corpus', regex: '\\b((?:209|211)\\d{6}|\\d{9})\\b', isSystem: true },
    { id: 'sys-allianz', name: 'Allianz Sigorta', keyword: 'Allianz', regex: '(?:(?<!önceki\\s+|ö\\.\\s*|öncekı\\s+|ö\\.\\s*)Pol[iı]çe\\s*(?:No|Numarası|Ödeme\\s*Numarası)|Policy\\s*No|Pol\\.\\s*No)\\s*[:\\-\\s]*(\\d{4}-\\d{4}-\\d{8}|\\d{16}|\\d{8,12}(?:/[0-9]+)?)|\\b(\\d{4}-\\d{4}-\\d{8}|\\d{16})\\b', isSystem: true },
    { id: 'sys-anadolu', name: 'Anadolu Sigorta', keyword: 'Anadolu', regex: '\\b(13\\d{8}|\\d{10})\\b', isSystem: true },
    { id: 'sys-ankara', name: 'Ankara Sigorta', keyword: 'Ankara', regex: '\\b\\d{3}\\s+(\\d{9})\\s+\\d+\\s+\\d+\\s+\\d{2}/\\d{2}/\\d{4}\\b|(?:Pol[iı]çe\\s*(?:No|Numarası)|Pol\\.\\s*No)\\s*[:\\-\\s]*(\\d{9})\\b', isSystem: true },
    { id: 'sys-axa', name: 'Axa Sigorta', keyword: 'Axa', regex: '(?:(?<!dask\\s)(?<!zds\\s)(?<!dask\\spoliçe\\s)(?<!dask\\spolice\\s)(?:Poliçe\\s*(?:No|Numarası)|Poliçe\\s*/\\s*Tecdit\\s*No))\\s*(?:[A-Za-z0-9ĞgıİöÖşŞüÜçÇ\\s/()\\-:\\.,]{0,150}?)\\b([0-9]{8,10})\\b', isSystem: true },
    { id: 'sys-aksigorta-standard', name: 'Aksigorta', keyword: 'Aksigorta', regex: '\\b[A-Z]-([0-9]{8,11})-\\d+-\\d+\\b', isSystem: true },
    { id: 'sys-aksigorta', name: 'Aksigorta', keyword: 'Aksigorta', regex: '(?:Poliçe\\s*(?:No|Numarası)|Poliçe\\s*/\\s*Tecdit\\s*No)\\s*[:\\-\\s]*([0-9]{8,11})', isSystem: true },
    { id: 'sys-aksigorta-hyphen', name: 'Aksigorta', keyword: 'Aksigorta', regex: '\\b\\d{4,6}-[A-Z]-([0-9]{8,11})', isSystem: true },
    { id: 'sys-quick', name: 'Quick Sigorta', keyword: 'Quick', regex: '\\b(100\\d{12}|\\d{15})\\b', isSystem: true },
    { id: 'sys-quick-hayat', name: 'Quick Sigorta', keyword: 'Quick', regex: 'Sertifika\\s*(?:No|Numarası)\\s*[:\\-\\s]*([0-9]{5,10})|:\\s*[A-Z]{3}[0-9]{3}\\s*:\\s*[0-9]{8}\\s*:\\s*([0-9]{5,10})', isSystem: true },
    { id: 'sys-ethica', name: 'Ethica Sigorta', keyword: 'Ethica', regex: '\\b(86\\d{6}|\\d{8})\\b', isSystem: true },
    { id: 'sys-orient', name: 'Orient Sigorta', keyword: 'Orient', regex: '\\b(67\\d{6}|\\d{8})\\b', isSystem: true },
    { id: 'sys-bereket', name: 'Bereket Sigorta', keyword: 'Bereket', regex: '\\b(110\\d{6}|\\d{9})\\b', isSystem: true },
    { id: 'sys-gncassist', name: 'GNC Asistans', keyword: 'GNC ASSIST', regex: '\\b(101888\\d{14})\\b', isSystem: true },
    { id: 'sys-gulf', name: 'Gulf Sigorta', keyword: 'Gulf', regex: '\\b(408\\d{12}|\\d{15})\\b', isSystem: true },
    { id: 'sys-magdeburger', name: 'Magdeburger Sigorta', keyword: 'Magdeburger', regex: '\\b(179\\d{6}|\\d{9})\\b', isSystem: true },
    // Generic fallback rule
    { id: 'sys-generic', name: 'Genel Eşleşme (Diğer)', keyword: '', regex: '(?:Poliçe|Policy|Pol|Referans)\\s*(?:\\/[A-Za-zĞgıİöÖşŞüÜçÇ\\s]+)?\\s*(?:No|Numarası|Tecdit|Kodu|Endeks)?\\s*[:\\-\\s]*((?=.*\\d)[0-9A-Za-z/\\-\\s]{5,25})', isSystem: true }
];

// Initialize application
document.addEventListener('DOMContentLoaded', () => {
    applyUserTheme();
    loadRules();
    setupEventListeners();
    renderRules();
});

// Load and apply theme color from user-settings.json dynamically
async function applyUserTheme() {
    try {
        const response = await fetch('../user-settings.json');
        if (response.ok) {
            const settings = await response.json();
            if (settings.accentColor) {
                const mainColor = settings.accentColor;
                document.documentElement.style.setProperty('--color-primary', mainColor);
                
                // Parse hex color to rgb components to compute glow alpha variables
                const r = parseInt(mainColor.slice(1, 3), 16);
                const g = parseInt(mainColor.slice(3, 5), 16);
                const b = parseInt(mainColor.slice(5, 7), 16);
                
                if (!isNaN(r) && !isNaN(g) && !isNaN(b)) {
                    document.documentElement.style.setProperty('--color-primary-glow', `rgba(${r}, ${g}, ${b}, 0.4)`);
                    document.documentElement.style.setProperty('--border-glow', `rgba(${r}, ${g}, ${b}, 0.35)`);
                }
            }
        }
    } catch (e) {
        console.warn('Failed to load user theme settings:', e);
    }
}

// Load rules from localStorage or load defaults
function loadRules() {
    const customRules = localStorage.getItem('acente_custom_rules');
    if (customRules) {
        try {
            extractionRules = JSON.parse(customRules);
        } catch (e) {
            console.error('Failed to parse custom rules, using defaults', e);
            extractionRules = [];
        }
    }
}

// Save custom rules to localStorage
function saveRules() {
    localStorage.setItem('acente_custom_rules', JSON.stringify(extractionRules));
}

// Set up UI Event Listeners
function setupEventListeners() {
    const dropZone = document.getElementById('pdf-drop-zone');
    const fileInput = document.getElementById('pdf-file-input');
    const btnBrowse = document.querySelector('.btn-browse');
    const btnClear = document.getElementById('btn-clear');
    const btnCopy = document.getElementById('btn-copy');
    const filterInput = document.getElementById('results-filter');
    
    // Settings Drawer elements
    const btnSettingsToggle = document.getElementById('btn-settings-toggle');
    const btnSettingsClose = document.getElementById('btn-settings-close');
    const settingsDrawer = document.getElementById('settings-drawer');
    const btnAddRule = document.getElementById('btn-add-rule');

    // Drag and Drop
    ['dragenter', 'dragover'].forEach(eventName => {
        dropZone.addEventListener(eventName, (e) => {
            e.preventDefault();
            e.stopPropagation();
            dropZone.classList.add('dragover');
        }, false);
    });

    ['dragleave', 'drop'].forEach(eventName => {
        dropZone.addEventListener(eventName, (e) => {
            e.preventDefault();
            e.stopPropagation();
            dropZone.classList.remove('dragover');
        }, false);
    });

    dropZone.addEventListener('drop', (e) => {
        const dt = e.dataTransfer;
        const files = dt.files;
        handleFiles(files);
    });

    // File input browse
    btnBrowse.addEventListener('click', () => {
        fileInput.click();
    });

    fileInput.addEventListener('change', (e) => {
        handleFiles(e.target.files);
    });

    // Clear List
    btnClear.addEventListener('click', () => {
        filesList = [];
        updateUI();
        showNotification('Liste temizlendi.', 'info');
    });

    // Copy All Results
    btnCopy.addEventListener('click', () => {
        copyAllPolicyNumbers();
    });

    // Real-time filtering
    filterInput.addEventListener('input', (e) => {
        filterResults(e.target.value);
    });

    // Settings Toggle
    btnSettingsToggle.addEventListener('click', () => {
        settingsDrawer.classList.add('open');
    });

    btnSettingsClose.addEventListener('click', () => {
        settingsDrawer.classList.remove('open');
    });

    // Close drawer clicking outside
    settingsDrawer.addEventListener('click', (e) => {
        if (e.target === settingsDrawer) {
            settingsDrawer.classList.remove('open');
        }
    });

    // Add custom rule
    btnAddRule.addEventListener('click', () => {
        addCustomRule();
    });
}

// Handle selected/dropped PDF files
async function handleFiles(files) {
    const pdfFiles = Array.from(files).filter(file => file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'));
    
    if (pdfFiles.length === 0) {
        showNotification('Lütfen yalnızca PDF dosyası yükleyin.', 'warning');
        return;
    }

    showNotification(`${pdfFiles.length} dosya işleniyor...`, 'info');

    for (const file of pdfFiles) {
        // Prevent duplicate files
        if (filesList.some(item => item.name === file.name && item.size === file.size)) {
            continue;
        }

        const fileItem = {
            id: 'file-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9),
            name: file.name,
            size: file.size,
            file: file,
            status: 'loading', // loading, success, fail
            company: 'Tespit Ediliyor...',
            product: 'Tespit Ediliyor...',
            policyNumber: '',
            rawText: ''
        };

        filesList.push(fileItem);
        updateUI();

        // Process PDF asynchronously
        processPDF(file, fileItem);
    }
}

// Extract text from PDF and apply rules
async function processPDF(file, fileItem) {
    try {
        const originalArrayBuffer = await readFileAsArrayBuffer(file);
        const uint8 = new Uint8Array(originalArrayBuffer);

        // Find all %%EOF occurrences in the file buffer
        const eofIndices = [];
        for (let i = 0; i <= uint8.length - 5; i++) {
            if (uint8[i] === 37 && uint8[i + 1] === 37 && uint8[i + 2] === 69 && uint8[i + 3] === 79 && uint8[i + 4] === 70) {
                eofIndices.push(i);
            }
        }

        // Build list of candidate buffers to try (favoring clean %%EOF slices for corrupted/appended PDFs)
        const candidates = [];
        if (eofIndices.length > 0 && eofIndices[0] > 5000) {
            // First %%EOF slice (very effective for files with appended corrupt signature data like Unico Kasko)
            candidates.push(uint8.subarray(0, eofIndices[0] + 5));
        }
        if (eofIndices.length > 1 && eofIndices[eofIndices.length - 1] > eofIndices[0]) {
            // Last %%EOF slice if different from first
            candidates.push(uint8.subarray(0, eofIndices[eofIndices.length - 1] + 5));
        }
        // Always include original buffer as fallback
        candidates.push(originalArrayBuffer);

        let pdf = null;
        let fullText = '';
        let page1Text = '';

        // Helper function to read pages text
        const readPages = async (pdfDoc) => {
            let ft = '';
            let p1 = '';
            const pagesToRead = Math.min(pdfDoc.numPages, 15);
            for (let i = 1; i <= pagesToRead; i++) {
                try {
                    const page = await pdfDoc.getPage(i);
                    let textContent = null;
                    try {
                        textContent = await page.getTextContent();
                    } catch (e) {
                        try {
                            textContent = await page.getTextContent({ normalizeWhitespace: true });
                        } catch (e2) {
                            textContent = await page.getTextContent({ disableCombineTextItems: true });
                        }
                    }
                    
                    if (textContent && textContent.items) {
                        const pageText = textContent.items.map(item => item.str).join(' ').replace(/\u0307/g, '');
                        ft += pageText + '\n';
                        if (i === 1) {
                            p1 = pageText;
                        }
                    }
                } catch (pageErr) {
                    console.warn(`Error reading text on page ${i}:`, pageErr);
                }
            }
            
            // If still empty and doc has more pages, scan all pages as last resort
            if (!ft.trim() && pdfDoc.numPages > 15) {
                for (let i = 16; i <= pdfDoc.numPages; i++) {
                    try {
                        const page = await pdfDoc.getPage(i);
                        let textContent = null;
                        try {
                            textContent = await page.getTextContent();
                        } catch (e) {
                            try {
                                textContent = await page.getTextContent({ normalizeWhitespace: true });
                            } catch (e2) {
                                textContent = await page.getTextContent({ disableCombineTextItems: true });
                            }
                        }
                        if (textContent && textContent.items) {
                            const pageText = textContent.items.map(item => item.str).join(' ').replace(/\u0307/g, '');
                            ft += pageText + '\n';
                        }
                    } catch (e) {}
                }
            }
            return { fullText: ft, page1Text: p1 };
        };

        // Loop through candidate buffers until we successfully extract text
        let producer = "";
        for (const candidate of candidates) {
            try {
                const loadingTask = pdfjsLib.getDocument({ 
                    data: candidate,
                    stopAtErrors: false,
                    disableFontFace: true,
                    disableRange: true,
                    disableStream: true,
                    disableAutoFetch: true
                });
                const doc = await loadingTask.promise;
                const result = await readPages(doc);
                pdf = doc;
                fullText = result.fullText;
                page1Text = result.page1Text;
                
                const meta = await doc.getMetadata().catch(() => null);
                producer = meta && meta.info ? meta.info.Producer || "" : "";
                
                if (result.fullText.trim()) {
                    break; // Successfully got non-empty text!
                }
            } catch (errCandidate) {
                console.warn('PDF candidate buffer load failed, trying next candidate...', errCandidate);
            }
        }

        fileItem.rawText = fullText;
        
        let extraction = { company: 'Tespit Edilemedi', policyNumber: '' };
        let detectedProd = 'Diğer Sigorta';
        
        if (!fullText.trim()) {
            const fileNameLower = file.name.toLocaleLowerCase('tr-TR');
            const producerLower = producer.toLowerCase();
            
            // Safe scanned PDF fallback: Only match Mobil Asistans if PDF producer is jsPDF and filename contains yol yardim/asistan
            if (producerLower.includes('jspdf') && 
                (fileNameLower.includes('yol yardim') || fileNameLower.includes('yol yardım') || fileNameLower.includes('asistan'))) {
                extraction.company = 'Mobil Asistans';
                detectedProd = 'Yol Yardım';
            }
            
            // Keep policyNumber empty for scanned PDFs (user will fill manually)
            extraction.policyNumber = '';
        } else {
            // Normal PDF: parse text content
            extraction = extractPolicyData(fullText);
            
            detectedProd = detectProduct(page1Text);
            if (detectedProd === 'Diğer Sigorta') {
                detectedProd = detectProduct(fullText);
            }
        }
        
        const fileNameLowerForFallback = file.name.toLocaleLowerCase('tr-TR');
        if (extraction.company === 'Unico Sigorta' && fileNameLowerForFallback.includes('kasko')) {
            detectedProd = 'Kasko';
        }
        
        fileItem.company = extraction.company;
        fileItem.policyNumber = extraction.policyNumber;
        fileItem.product = detectedProd;
        
        if (fileItem.product === 'Makbuz') {
            fileItem.policyNumber = '';
            fileItem.status = 'warning';
        } else if (fileItem.product === 'Yeşil Kart Sertifikası') {
            fileItem.policyNumber = '';
            fileItem.status = 'info';
        } else if (fileItem.company === 'Mobil Asistans' || fileItem.company === 'GNC Asistans') {
            // Asistans products are styled as warning but status can be success if plate is extracted
            fileItem.status = 'success';
        } else if (extraction.policyNumber) {
            fileItem.status = 'success';
        } else {
            fileItem.status = 'fail';
        }
    } catch (err) {
        console.error('Error parsing PDF:', file.name, err);
        showNotification(`${file.name} ayrıştırılırken hata: ${err.message || err}`, 'danger');
        fileItem.status = 'fail';
        fileItem.company = 'Hata oluştu';
        fileItem.product = 'Hata oluştu';
        fileItem.policyNumber = '';
    }
    
    updateUI();
}

// Convert File object to ArrayBuffer
function readFileAsArrayBuffer(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(file);
    });
}

// Core parsing engine
function extractPolicyData(text) {
    // Normalize text (remove excessive spaces, uniform casing)
    const normalizedText = text.replace(/\s+/g, ' ');
    const lowerText = normalizedText.toLocaleLowerCase('tr-TR');

    // Clean previous/old insurance company mentions and central office regions to avoid matching them as the issuer
    const cleanedTextForCompany = lowerText
        .replace(/(?:eski|eskı)\s*(?:sigorta\s+|pol[iı]çe\s+)?(?:şirket(?:[iı\uFFFD]|\s+ad[iı\uFFFD])|şir\.?)\s*[:\-\s]*[a-zçğıöşü\uFFFD\s\.0-9\\\/:]+/gi, '')
        .replace(/(?:önceki|öncekı|onceki|ö\.|o\.)\s*(?:sigorta\s+|pol[iı]çe\s+)?(?:şirket(?:[iı\uFFFD]|\s+ad[iı\uFFFD])|şir\.?)\s*[:\-\s]*[a-zçğıöşü\uFFFD\s\.0-9\\\/:]+/gi, '')
        .replace(/orta\s+anadolu/gi, '')
        .replace(/g[uü]neydo[gğ]u\s+anadolu/gi, '')
        .replace(/do[gğ]u\s+anadolu/gi, '')
        .replace(/i[cç]\s+anadolu/gi, '')
        // Prevent "Doğal Afet" in DASK policies from being matched as "Doğa Sigorta"
        .replace(/do[gğ]al\s+afet(?:\s+sigortası?)?/gi, '')
        .replace(/do[gğ]al\s+(?:risk|tehlike|felaket)/gi, '');


    // Check for GNC Assist / Assistant companies that are not insurance policies
    if (lowerText.includes('gnc assist') || 
        lowerText.includes('gncassist') || 
        lowerText.includes('gnc asistan') ||
        lowerText.includes('gncassist.com')) {
        return {
            company: 'GNC Assist (Sigorta Değil)',
            policyNumber: 'Es Geçildi'
        };
    }

    // 0. Check for standardized DASK Sigorta Şirketi Poliçe No first (common for all ZDS policies)
    const daskSigortaMatch = normalizedText.match(/Sigorta\s*Şirketi\s*Poliçe\s*No\s*[:\-\s]*([0-9]{8,20})/i);
    if (daskSigortaMatch && daskSigortaMatch[1]) {
        let company = 'DASK (Şirket Belirlenemedi)';
        if (hasWord(lowerText, 'hepiyi')) company = 'Hepiyi Sigorta';
        else if (hasWord(lowerText, 'hdi') || hasWord(lowerText, 'hdı')) company = 'Hdi Sigorta';
        else if (hasWord(lowerText, 'sompo')) company = 'Sompo Sigorta';
        else if (hasWord(lowerText, 'allianz')) company = 'Allianz Sigorta';
        else if (hasWord(lowerText, 'anadolu')) company = 'Anadolu Sigorta';
        else if (hasWord(lowerText, 'axa')) company = 'Axa Sigorta';
        else if (hasWord(lowerText, 'aksigorta')) company = 'Aksigorta';
        else if (hasWord(lowerText, 'quick')) company = 'Quick Sigorta';
        else if (hasWord(lowerText, 'unico')) company = 'Unico Sigorta';
        else if (hasWord(lowerText, 'zurich')) company = 'Zurich Sigorta';
        else if (hasWord(lowerText, 'mapfre')) company = 'Mapfre Sigorta';
        else if (hasWord(lowerText, 'emaa')) company = 'Emaa Sigorta';
        else if (hasWord(lowerText, 'koru')) company = 'Koru Sigorta';
        else if (hasWord(lowerText, 'ana sigorta')) company = 'Ana Sigorta';
        else if (hasWord(lowerText, 'neova')) company = 'Neova Sigorta';
        else if (hasWord(lowerText, 'corpus')) company = 'Corpus Sigorta';
        else if (hasWord(lowerText, 'ray')) company = 'Ray Sigorta';
        else if (hasWord(lowerText, 'doğa') || hasWord(lowerText, 'doga')) company = 'Doğa Sigorta';
        else if (hasWord(lowerText, 'türkiye') || hasWord(lowerText, 'turkiye')) company = 'Türkiye Sigorta';
        else if (hasWord(lowerText, 'nippon')) company = 'Türk Nippon Sigorta';
        else if (hasWord(lowerText, 'referans')) company = 'Referans Sigorta';
        else if (hasWord(lowerText, 'şeker') || hasWord(lowerText, 'seker')) company = 'Şeker Sigorta';
        else if (hasWord(lowerText, 'ankara')) company = 'Ankara Sigorta';
        else if (hasWord(lowerText, 'ethica')) company = 'Ethica Sigorta';
        
        return {
            company: company,
            policyNumber: cleanPolicyNumber(daskSigortaMatch[1])
        };
    }

    // Clean up sensitive/irrelevant 10-11 digit numbers (Vergi No, TCKN, Phone/Fax numbers)
    // to avoid capturing them as policy numbers
    const textForPolicyNumber = normalizedText.toLocaleLowerCase('tr-TR')
        .replace(/(?:vergi\s+no|vergi\s+kimlik\s+no|vkn)\s*[:\-\s]*[0-9]+/gi, '')
        .replace(/(?:t\.c\.\s*(?:kimlik\s+)?no|tckn|ykn)\s*[:\-\s]*[0-9]+/gi, '')
        .replace(/(?:telefon|gsm|faks|tel)\s*[:\-\s]*[0-9\-()]+/gi, '')
        .replace(/(?:motor\s+no|motor)\s*[:\-\s]*[a-z0-9]+/gi, '')
        .replace(/(?:şasi\s+no|sasi\s+no|şase\s+no|sase\s+no|şasi|sasi|şase|sase|chassis\s+no)\s*[:\-\s]*[a-z0-9]+/gi, '')
        .replace(/(?:[öo\uFFFDn]?ncek[iı\uFFFD]?|eski|esk[iı\uFFFD]|ba[gğ]l[iı\uFFFD]|[gğ]e[cç]m[iı\uFFFD]s)\s*(?:sigorta\s+|pol[iı\uFFFD]çe\s+|pol\.|acn\.|acente\s+)?\s*(?:no|numaras[iı\uFFFD]|pol|kodu)?\s*[:\-\s\.]*[0-9]+/gi, '');

    // High-priority signature pre-checks to instantly identify the company
    let forcedRuleId = null;

    if (lowerText.includes('magdeburger.com.tr') || lowerText.includes('magdeburger sigorta') || lowerText.includes('magdeburger')) {
        forcedRuleId = 'sys-magdeburger';
    } else if (/zur[iı\uFFFD]ch\s+s[iı\uFFFD]gorta\s+(?:a\.[ş\uFFFD]\.)?\s*acentes[iı\uFFFD]/i.test(lowerText) || lowerText.includes('zurichsigorta.com')) {
        forcedRuleId = 'sys-zurich';
    } else if (lowerText.includes('corpussigorta.com') || lowerText.includes('corpus yardım') || lowerText.includes('corpus yardim')) {
        forcedRuleId = 'sys-corpus';
    } else if (lowerText.includes('turkiyesigorta.com')) {
        forcedRuleId = 'sys-turkiye';
    } else if (lowerText.includes('hepiyisigorta.com') || lowerText.includes('hepiyi.com.tr') || /(?<!eski\s+sigorta\s+şirketi\s*[:\-]*\s*)(?<!eski\s+şirket\s*[:\-]*\s*)hepiyi\s+sigorta/i.test(lowerText) || lowerText.includes('hepiyisigorta')) {
        forcedRuleId = 'sys-hepiyi';
    } else if (lowerText.includes('unicosigorta.com')) {
        forcedRuleId = 'sys-unico';
    } else if (lowerText.includes('hdisigorta.com')) {
        forcedRuleId = 'sys-hdi';
    } else if (lowerText.includes('korusigorta.com')) {
        forcedRuleId = 'sys-koru';
    } else if (lowerText.includes('neova.com')) {
        forcedRuleId = 'sys-neova';
    } else if (lowerText.includes('somposigorta.com')) {
        forcedRuleId = 'sys-sompo';
    } else if (lowerText.includes('allianz.com') || lowerText.includes('allianzsigorta.com')) {
        forcedRuleId = 'sys-allianz';
    } else if (lowerText.includes('anadolusigorta.com')) {
        forcedRuleId = 'sys-anadolu';
    } else if (lowerText.includes('axasigorta.com')) {
        forcedRuleId = 'sys-axa';
    } else if (lowerText.includes('mapfre.com')) {
        forcedRuleId = 'sys-mapfre';
    } else if (lowerText.includes('raysigorta.com')) {
        forcedRuleId = 'sys-ray';
    } else if (lowerText.includes('quickhayat.com') || lowerText.includes('quick hayat') || lowerText.includes('hayat sigortası sertifikası') || lowerText.includes('hayat sigortasi sertifikasi')) {
        forcedRuleId = 'sys-quick-hayat';
    } else if (lowerText.includes('gulf sigorta') || lowerText.includes('gig sigorta') || lowerText.includes('gulfsigorta.com.tr') || lowerText.includes('gig.com.tr')) {
        forcedRuleId = 'sys-gulf';
    } else if (/gnc\s*ass[iı\uFFFD]st/i.test(lowerText) || /gnc\s*as[iı\uFFFD]stan/i.test(lowerText) || lowerText.includes('gncassist.com')) {
        forcedRuleId = 'sys-gncassist';
    } else if (lowerText.includes('referanssigorta.net') || lowerText.includes('referans sigorta') || lowerText.includes('referanssigorta')) {
        forcedRuleId = 'sys-referans';
    } else if (lowerText.includes('ethicasigorta.com') || lowerText.includes('ethica sigorta') || lowerText.includes('ethicasigorta')) {
        forcedRuleId = 'sys-ethica';
    } else if (lowerText.includes('orientsigorta.com') || lowerText.includes('orient sigorta') || lowerText.includes('orientsigorta')) {
        forcedRuleId = 'sys-orient';
    } else if (lowerText.includes('sekersigorta.com.tr') || lowerText.includes('seker sigorta') || lowerText.includes('şeker sigorta') || lowerText.includes('sekersigorta')) {
        forcedRuleId = 'sys-seker';
    } else if (lowerText.includes('turknippon.com') || lowerText.includes('türk nippon') || lowerText.includes('turk nippon') || lowerText.includes('turknippon')) {
        forcedRuleId = 'sys-turknippon';
    } else if (lowerText.includes('ankarasigorta.com.tr') || lowerText.includes('ankarasigorta.com') || hasWord(lowerText, 'ankara sigorta') || lowerText.includes('ankarasigorta')) {
        forcedRuleId = 'sys-ankara';
    } else if (lowerText.includes('bereketsigorta.com') || lowerText.includes('bereket sigorta') || lowerText.includes('bereketsigorta')) {
        forcedRuleId = 'sys-bereket';
    }

    // If a forced company signature was found, use that rule directly for policy number extraction
    if (forcedRuleId) {
        const rule = DEFAULT_RULES.find(r => r.id === forcedRuleId);
        if (rule) {
            try {
                const regexObj = new RegExp(rule.regex, 'i');
                // Try lowercase cleaned text first, then original normalized text (important for [A-Z] patterns like Aksigorta)
                let match = textForPolicyNumber.match(regexObj);
                if (!match || !match.slice(1).find(val => val !== undefined)) {
                    match = normalizedText.match(regexObj);
                }
                const captured = match ? (match.slice(1).find(val => val !== undefined) || '') : '';
                let cleanedNum = cleanPolicyNumber(captured);
                if (rule.id === 'sys-allianz' || rule.name.toLocaleLowerCase('tr-TR').includes('allianz')) {
                    cleanedNum = cleanedNum.replace(/-/g, '');
                }
                return {
                    company: rule.name,
                    policyNumber: cleanedNum
                };
            } catch (e) {
                console.error(`Forced signature match error for ${forcedRuleId}:`, e);
                return { company: rule.name, policyNumber: '' };
            }
        }
    }

    // Check all active rules: Custom rules first, then System rules
    const allRules = [...extractionRules, ...DEFAULT_RULES];

    // 1. Try to find a rule where the company keyword matches
    for (const rule of allRules) {
        let isMatch = false;
        if (rule.keyword) {
            isMatch = hasWord(cleanedTextForCompany, rule.keyword.toLocaleLowerCase('tr-TR'));
            // Extra alias check for Aksigorta
            if (!isMatch && rule.keyword.toLocaleLowerCase('tr-TR') === 'aksigorta') {
                isMatch = hasWord(cleanedTextForCompany, 'ak sigorta') || hasWord(cleanedTextForCompany, 'aksigorta');
            }
            // Extra alias check for Unico Sigorta
            if (!isMatch && rule.keyword.toLocaleLowerCase('tr-TR') === 'unico') {
                isMatch = hasWord(cleanedTextForCompany, 'unico') || 
                          hasWord(cleanedTextForCompany, 'unıco') || 
                          hasWord(cleanedTextForCompany, 'unikasko') || 
                          hasWord(cleanedTextForCompany, 'unıkasko');
            }
            // Extra alias check for Türkiye Sigorta (to avoid matching country name "Türkiye")
            if (!isMatch && (rule.id === 'sys-turkiye' || rule.keyword.toLocaleLowerCase('tr-TR') === 'türkiye sigorta')) {
                isMatch = hasWord(cleanedTextForCompany, 'turkiye sigorta') || 
                          hasWord(cleanedTextForCompany, 'türkiye hayat') || 
                          hasWord(cleanedTextForCompany, 'turkiye hayat') ||
                          hasWord(cleanedTextForCompany, 'türkiye a.ş.');
            }
        }
        
        if (isMatch) {
            try {
                const regex = new RegExp(rule.regex, 'i');
                const match = textForPolicyNumber.match(regex);
                const captured = match ? match.slice(1).find(val => val !== undefined) : null;
                if (captured) {
                    let cleanedNum = cleanPolicyNumber(captured);
                    if (rule.id === 'sys-allianz' || rule.name.toLocaleLowerCase('tr-TR').includes('allianz')) {
                        cleanedNum = cleanedNum.replace(/-/g, '');
                    }
                    return {
                        company: rule.name,
                        policyNumber: cleanedNum
                    };
                }
            } catch (e) {
                console.error('Invalid regex in rule:', rule.name, e);
            }
        }
    }

    // 2. If no company keyword matched or regex failed, try a global regex search with fallback rules
    for (const rule of allRules) {
        try {
            const regex = new RegExp(rule.regex, 'i');
            const match = textForPolicyNumber.match(regex);
            const captured = match ? match.slice(1).find(val => val !== undefined) : null;
            if (captured) {
                let cleanedNum = cleanPolicyNumber(captured);
                if (rule.id === 'sys-allianz' || rule.name.toLocaleLowerCase('tr-TR').includes('allianz')) {
                    cleanedNum = cleanedNum.replace(/-/g, '');
                }
                
                let detectedCompany = (rule.keyword && hasWord(cleanedTextForCompany, rule.keyword.toLocaleLowerCase('tr-TR'))) ? rule.name : 'Tespit Edilemedi';
                
                // Fallback for 13-digit policy numbers starting with 200 with no company keyword in text
                if (detectedCompany === 'Tespit Edilemedi' && cleanedNum.length === 13 && cleanedNum.startsWith('200')) {
                    detectedCompany = 'Hdi Sigorta';
                }
                
                // Fallback for 15-digit policy numbers with no company keyword in text
                if (detectedCompany === 'Tespit Edilemedi' && cleanedNum.length === 15) {
                    if (cleanedNum.startsWith('301')) {
                        detectedCompany = 'Hepiyi Sigorta';
                    } else if (cleanedNum.startsWith('100')) {
                        detectedCompany = 'Quick Sigorta';
                    } else {
                        detectedCompany = 'Sompo Sigorta';
                    }
                }

                return {
                    company: detectedCompany,
                    policyNumber: cleanedNum
                };
            }
        } catch (e) {
            // Silently fail for global regexes
        }
    }

    // Fallback: search for any sequence of 8-15 digits after common keywords
    const fallbackKeywords = ['poliçe', 'police', 'pol.no', 'referans'];
    for (const kw of fallbackKeywords) {
        const index = lowerText.indexOf(kw);
        if (index !== -1) {
            const searchArea = normalizedText.substring(index, index + 60);
            const digitMatch = searchArea.match(/\b\d{7,15}\b/);
            if (digitMatch) {
                let cleanedNum = digitMatch[0];
                let detectedCompany = 'Tahmini Eşleşme';
                if (cleanedNum.length === 15) {
                    if (cleanedNum.startsWith('301')) {
                        detectedCompany = 'Hepiyi Sigorta';
                    } else if (cleanedNum.startsWith('100')) {
                        detectedCompany = 'Quick Sigorta';
                    } else {
                        detectedCompany = 'Sompo Sigorta';
                    }
                }
                return {
                    company: detectedCompany,
                    policyNumber: cleanedNum
                };
            }
        }
    }

    return {
        company: 'Bilinmiyor',
        policyNumber: ''
    };
}

// Check if a keyword exists as a standalone word in lowercased text
function hasWord(text, keyword) {
    if (!keyword) return false;
    // Escape regex characters
    const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Replace vowels and Turkish characters with a character class that also matches \uFFFD (replacement character)
    const flexibleKeyword = escaped.replace(/[aeiıoöuüşğç]/g, (char) => {
        if (char === 'i' || char === 'ı') return '[iı\\uFFFD]';
        return `[${char}\\uFFFD]`;
    });
    // Boundary check (text and keyword are already lowercased, so no 'i' flag is needed)
    const pattern = new RegExp('(?:^|[^a-zA-Z0-9çğıöşü\\uFFFD])' + flexibleKeyword + '(?:$|[^a-zA-Z0-9çğıöşü\\uFFFD])');
    return pattern.test(text);
}

// Clean policy number string (remove trailing punctuation or spaces)
function cleanPolicyNumber(str) {
    if (!str) return '';
    // Trim spaces and remove wrapping quotes/colons if any
    let cleaned = str.trim();
    
    // If it ends with punctuation like dot, comma or slash without number, clean it
    cleaned = cleaned.replace(/[:\.\s\-]+$/, '');
    
    return cleaned;
}

// Detect policy product type (Trafik, Kasko, DASK, Sağlık, Konut)
function detectProduct(text) {
    const lowerText = text.replace(/\u0307/g, '').toLocaleLowerCase('tr-TR');
    const normalizedNoSpaces = lowerText.replace(/\s+/g, '');
    const first150 = lowerText.substring(0, 150);
    const first150NoSpaces = first150.replace(/\s+/g, '');
    const first800 = lowerText.substring(0, 800);
    const first800NoSpaces = first800.replace(/\s+/g, '');
    const first2000 = lowerText.substring(0, 2000);
    const first2000NoSpaces = first2000.replace(/\s+/g, '');
    let product = 'Diğer Sigorta';
    
    // Check for Makbuz / Payment Receipts / Credit Card Payment Forms first (takes absolute priority)
    if (/tahs[iı\uFFFD]lat\s+makbuzu\b/i.test(lowerText) ||
        /pr[iı\uFFFD]m\s+tahs[iı\uFFFD]lat\s+makbuzu\b/i.test(lowerText) ||
        /(?<!prim\s+)ödem[eı\uFFFD]\s+makbuzu\b/i.test(lowerText) ||
        /makbuz\s*no\b/i.test(lowerText) ||
        /\bmakbuzudur\b/i.test(lowerText) ||
        /kredi\s*kart[ıi]\s*ödeme\s*(?:formu|talimat[ıi])/i.test(lowerText) ||
        /kredi\s*kart[ıi]\s*sahibinin\s*ad/i.test(lowerText) ||
        /kart\s*sahibi\s*\/\s*i̇mza/i.test(lowerText) ||
        /kart\s*sahibi\s*\/\s*imza/i.test(lowerText) ||
        /kredi\s*kart[ıi]\s*tahs[iı\uFFFD]lat\s+belges[iı\uFFFD]/i.test(lowerText) ||
        /tahs[iı\uFFFD]lat\s+belges[iı\uFFFD]/i.test(lowerText) ||
        normalizedNoSpaces.includes('tahsilatbelgesi') ||
        normalizedNoSpaces.includes('tahsılatbelgesı') ||
        normalizedNoSpaces.includes('kredikartıtahsilatbelgesi') ||
        normalizedNoSpaces.includes('kredikartıtahsılatbelgesı') ||
        normalizedNoSpaces.includes('kredikartıödemeformu') ||
        normalizedNoSpaces.includes('kredikartıodemeformu') ||
        normalizedNoSpaces.includes('tahsilatmakbuzu') ||
        normalizedNoSpaces.includes('tahsılatmakbuzu') ||
        /kredi\s*kart[ıi]\s*makbuzu\b/i.test(lowerText) ||
        /makbuz\s*numaras[ıi]\b/i.test(lowerText) ||
        normalizedNoSpaces.includes('kredikartımakbuzu') ||
        normalizedNoSpaces.includes('makbuznumarası') ||
        normalizedNoSpaces.includes('makbuznumarasi') ||
        normalizedNoSpaces.includes('makbuznumarasıl') ||
        ((normalizedNoSpaces.includes('primödememakbuzu') ||
          normalizedNoSpaces.includes('prımödememakbuzu') ||
          normalizedNoSpaces.includes('kredikartıileprimödememakbuzu') ||
          normalizedNoSpaces.includes('kredikartııleprımödememakbuzu') ||
          normalizedNoSpaces.includes('primödemeformu') ||
          normalizedNoSpaces.includes('prımödemeformu') ||
          normalizedNoSpaces.includes('kredikartıileprimödemeformu') ||
          normalizedNoSpaces.includes('kredikartııleprımödemeformu')) && !normalizedNoSpaces.includes('makbuzunuz')) ||
        normalizedNoSpaces.includes('iadebelgesi') ||
        normalizedNoSpaces.includes('ıadebelgesı') ||
        normalizedNoSpaces.includes('kredikartıiadebelgesi') ||
        normalizedNoSpaces.includes('kredikartııadebelgesı') ||
        /ödeme\s*talimat[ıi]\s*formu/i.test(lowerText)) {
        return 'Makbuz';
    }

    // GNC Assist / Asistans has only Yol Yardım product
    if (/gnc\s*ass[iı\uFFFD]st/i.test(lowerText) || /gnc\s*as[iı\uFFFD]stan/i.test(lowerText) || lowerText.includes('gncassist.com')) {
        return 'Yol Yardım';
    }

    // Brand name overrides (take absolute priority over cover page mentions)
    let detectedProd = null;
    if (/un[iı\uFFFD]kasko/i.test(lowerText) || /\bneokasko\b/i.test(lowerText) || /\bneo\s+kasko\b/i.test(lowerText)) {
        detectedProd = 'Kasko';
    }

    if (detectedProd) {
        product = detectedProd;
    } else if (
        first800NoSpaces.includes('uluslararasımotorlu') ||
        first800NoSpaces.includes('uluslararasımotor') ||
        first800NoSpaces.includes('uluslararasitasit') ||
        first800NoSpaces.includes('internationalmotor') ||
        first800NoSpaces.includes('carteinternationale') ||
        first800NoSpaces.includes('taşıtsigortakartı') ||
        first800NoSpaces.includes('tasitsigortakarti') ||
        /u\s*l\s*u\s*s\s*l\s*a\s*r\s*a\s*s\s*[iı\uFFFD]/i.test(first800)
    ) {
        product = 'Yeşil Kart Sertifikası';
    } else if (
        /y\s*e\s*[şs]\s*[iı\uFFFD]\s*l\s*k\s*a\s*r\s*t/i.test(first800) ||
        first800NoSpaces.includes('yeşilkart') ||
        first800NoSpaces.includes('yesilkart') ||
        first800NoSpaces.includes('yesılkart')
    ) {
        product = 'Yeşil Kart';
    } else if (
        /zorunlu\s+mal[iı\uFFFD]\s+sorumluluk/i.test(first150) ||
        /zorunlu\s+mal[iı\uFFFD]\s+mesul[iı\uFFFD]yet/i.test(first150) ||
        first150NoSpaces.includes('zorunlumalisorumluluk') ||
        first150NoSpaces.includes('zorunlumalimesuliyet') ||
        first150NoSpaces.includes('trafiksigorta') ||
        first150NoSpaces.includes('trafıksıgorta') ||
        (lowerText.includes('emaa') && (lowerText.includes('zorunlu mali sorumluluk') || lowerText.includes('zorunlumalisorumluluk'))) ||
        (lowerText.includes('hepiyi') && (lowerText.includes('zorunlu mali sorumluluk') || lowerText.includes('karayolları trafik')))
    ) {
        product = 'Trafik';
    } else if (lowerText.includes('konut paket') ||
        lowerText.includes('konut sigorta') ||
        lowerText.includes('konut poliçe') ||
        lowerText.includes('konut polıçe') ||
        lowerText.includes('süper plus konut') ||
        lowerText.includes('super plus konut') ||
        lowerText.includes('yuvam') ||
        lowerText.includes('yuvam sigorta') ||
        lowerText.includes('yuvam poliçe') ||
        lowerText.includes('yuvam polıçe') ||
        lowerText.includes('evim paket') ||
        lowerText.includes('lüks evim') ||
        lowerText.includes('luks evim') ||
        lowerText.includes('bina yangın') ||
        lowerText.includes('bina yangin') ||
        lowerText.includes('eşya yangın') ||
        lowerText.includes('esya yangin')) {
        product = 'Konut';
    } else if (
        /\bkasko\s+pol[iı\uFFFD]çe/i.test(first2000) ||
        /\b(?:gen[iı\uFFFD]şlet[iı\uFFFD]l[m\uFFFD][iı\uFFFD]ş|genisletilmis|b[iı\uFFFD]rle[şs][iı\uFFFD]k|birlesik)\s+kasko/i.test(first2000) ||
        /b\s+i\s+r\s+l\s+e\s+[şs]\s+[iı\uFFFD]\s+k\s+k\s+a\s+s\s+k\s+o/i.test(first2000) ||
        /g\s+e\s+n\s+[iı\uFFFD]\s+[şs]\s+l\s+e\s+t\s+[iı\uFFFD]\s+l\s+m\s+[iı\uFFFD]\s+[şs]\s+k\s+a\s+s\s+k\s+o/i.test(first2000) ||
        /k\s+a\s+s\s+k\s+o\s+s\s+[iı\uFFFD]\s+g\s+o\s+r\s+t/i.test(first2000) ||
        lowerText.substring(0, 300).includes('kasko')
    ) {
        product = 'Kasko';
    } else if (
        first2000.includes('ihtiyari mali mesuliyet') ||
        first2000.includes('i̇hti̇yari̇ mali̇ mesuli̇yet') ||
        first2000.includes('ihtiyari mali sorumluluk') ||
        first2000.includes('i̇hti̇yari̇ mali̇ sorumluluk') ||
        /ihtiyari\s+mali/i.test(first2000) ||
        /i̇hti̇yari̇\s+mali̇/i.test(first2000) ||
        /\bi\s*m\s*m\b/i.test(first2000) ||
        /\bi\s*h\s*t\s*i\s*y\s*a\s*r\s*i\b/i.test(first2000) ||
        first2000NoSpaces.includes('ihtiyari') ||
        first2000NoSpaces.includes('i̇hti̇yari̇')
    ) {
        product = 'İMM';
    } else if (lowerText.includes('zorunlu mali sorumluluk') ||
        lowerText.includes('trafik') ||
        lowerText.includes('trafık') ||
        lowerText.includes('karayolları motorlu araçlar zorunlu') ||
        normalizedNoSpaces.includes('zorunlumalisorumluluk') ||
        normalizedNoSpaces.includes('zorunlumalimesuliyet') ||
        normalizedNoSpaces.includes('karayollarımotorluaraçlarzorunlu') ||
        /zorunlu\s+mal[iı\uFFFD]\s+sorumluluk/i.test(lowerText) ||
        /traf[iı\uFFFD]k/i.test(lowerText) ||
        /zorunlu\s+mali\s+sorumluluk\s+(?:sigorta\s+)?poliçe/i.test(lowerText) ||
        /zorunlu\s+mal[iı\uFFFD]\s+sorumluluk\s+(?:sigorta\s+)?poliçe/i.test(lowerText) ||
        /trafik\s+sigorta\s+poliçe/i.test(lowerText) ||
        /traf[iı\uFFFD]k\s+sigorta\s+poliçe/i.test(lowerText) ||
        /karayolları\s+motorlu\s+araçlar\s+zorunlu\s+mali\s+sorumluluk\s+(?:sigorta\s+)?poliçe/i.test(lowerText) ||
        /karayollar[iı\uFFFD]\s+motorlu\s+ara[cç]lar\s+zorunlu\s+mal[iı\uFFFD]\s+sorumluluk\s+(?:sigorta\s+)?pol[iı\uFFFD]çe/i.test(lowerText)) {
        product = 'Trafik';
    } else if (/ferd[iı\uFFFD]\s+kaza/i.test(lowerText)) {
        product = 'Ferdi Kaza';
    } else if (
        (lowerText.includes('servis') || lowerText.includes('servıs') || /s\s*e\s*r\s*v\s*[iı\uFFFD]\s*s/i.test(lowerText)) &&
        (lowerText.includes('koltuk') || /k\s*o\s*l\s*t\s*u\s*k/i.test(lowerText)) &&
        (lowerText.includes('kaza') || /k\s*a\s*z\s*a/i.test(lowerText))
    ) {
        product = 'Servis Koltuk';
    } else if (lowerText.includes('zorunlu koltuk') ||
        lowerText.includes('koltuk ferdi kaza') ||
        lowerText.includes('yolcu taşımacılığı zorunlu') ||
        lowerText.includes('yolcu taşımaciliği zorunlu')) {
        product = 'Zorunlu Koltuk';
    } else if (lowerText.includes('kasko') ||
        lowerText.includes('unikasko') ||
        lowerText.includes('birleşik motorlu') ||
        lowerText.includes('motorlu kara araçları ihtiyar')) {
        product = 'Kasko';
    } else if (lowerText.includes('deprem sigortası') ||
        lowerText.includes('deprem sigorta') ||
        lowerText.includes('dask')) {
        product = 'DASK';
    } else if (lowerText.includes('tamamlayıcı sağlık') ||
        lowerText.includes('tss') ||
        lowerText.includes('tamamlayici saglik') ||
        lowerText.includes('t.s.s.') ||
        lowerText.includes('tamamlayan sağlık') ||
        lowerText.includes('tamamlayan saglik')) {
        product = 'TSS';
    } else if (lowerText.includes('sağlık sigorta') ||
        lowerText.includes('özel sağlık') ||
        lowerText.includes('saglik sigorta') ||
        lowerText.includes('ozel saglik')) {
        product = 'Sağlık';
    } else if (
        /[iı\uFFFD]?ht[iı\uFFFD]yar[iı\uFFFD]?\s+mal[iı\uFFFD]?\s+(?:sorumluluk|mesul[iı\uFFFD]yet)/i.test(lowerText) ||
        /(?:^|[^a-z0-9çğıöşü\uFFFD])[iı\uFFFD]?imm\b/i.test(lowerText) ||
        /(?:^|[^a-z0-9çğıöşü\uFFFD])i\.m\.m\.\b/i.test(lowerText)
    ) {
        product = 'İMM';
    } else if (
        (lowerText.includes('hayat') || lowerText.includes('sigorta')) &&
        (lowerText.includes('sertifika') || lowerText.includes('sertıfıka') || lowerText.includes('sertifikalı') || lowerText.includes('sertıfıkalı'))
    ) {
        product = 'Sertifikalı Hayat';
    } else if (lowerText.includes('hayat sigortası') ||
        lowerText.includes('hayat sigorta')) {
        product = 'Hayat';
    } else if (lowerText.includes('seyahat') ||
        lowerText.includes('vize') ||
        lowerText.includes('yurt dışı seyahat') ||
        lowerText.includes('travel')) {
        product = 'Seyahat Sağlık';
    } else if (lowerText.includes('işyeri') ||
        lowerText.includes('isyeri') ||
        lowerText.includes('oto galeri') ||
        lowerText.includes('galeri paket')) {
        product = 'İşyeri Paket';
    } else if (lowerText.includes('hukuksal koruma') ||
        lowerText.includes('hukuksal koruma sigortası') ||
        lowerText.includes('hukuksal koruma sigorta')) {
        product = 'Hukuksal Koruma';
    }
    // Check if it is a Zeyil / Endorsement
    // If the text explicitly specifies Zeyil No as 0, then it's definitely NOT a zeyil!
    const noSpacesText = lowerText.replace(/\s+/g, '');
    if (
        /zey(?:[iı\uFFFD]|i\u0307)?l\s*(?:no|numarası)?\s*[:\-\s]*0+(?!\d)/i.test(lowerText) || 
        /zey(?:[iı\uFFFD]|i\u0307)?l(?:no|numarası)?[:\-]?0+yenileme/i.test(noSpacesText)
    ) {
        return product;
    }
    
    // Clean common headers containing the word "zeyil" or "zeyl" to avoid false positives on main policies
    const cleanedTextForZeyil = lowerText
        .replace(/ek\s*no\s*\(\s*zey[iı\uFFFD]?l\s*\)/gi, '')
        .replace(/zey[iı\uFFFD]?l(?:name)?\s*(?:no)?\s*[\d/\s\.:\-]{0,150}?[:\-\s]*0+(?!\d)/gi, '')
        .replace(/\b0+\s*[:\-\s]*\s*zey[iı\uFFFD]?l(?:name)?(?:\s*no)?\b/gi, '')
        .replace(/ek\s*belge\s*no/gi, '')
        .replace(/ekbelge\s*no/gi, '')
        .replace(/ek\s*belge\s*(?:no)?\s*[:\-\s]*[-0]+\b/gi, '')
        .replace(/ekbelge\s*(?:no)?\s*[:\-\s]*[-0]+\b/gi, '')
        .replace(/i[sş]bu\s+zey[iı\uFFFD]l/gi, '')
        // Kloz başlıklarında geçen "zeyli" ifadelerini temizle (Ana poliçe genel şartlarında standart klozlar)
        // Not: PDF'den bozuk Unicode gelen İ harfi için i\u0307 (combining dot) de eşleştir
        .replace(/hasar\s+(?:[iı\uFFFD]|i\u0307)kame\s+zey(?:[iı\uFFFD]|i\u0307)?l[iı\uFFFD]?\s+yap(?:[iı\uFFFD]|i\u0307)lmama\s+klozu/gi, '')
        .replace(/zey(?:[iı\uFFFD]|i\u0307)?l[iı\uFFFD]?\s+yap(?:[iı\uFFFD]|i\u0307)lmama\s+klozu/gi, '')
        .replace(/[a-z\u00c0-\u024f\s]+\s+zey(?:[iı\uFFFD]|i\u0307)?l[iı\uFFFD]?\s+klozu/gi, '')
        .replace(/[a-z\u00c0-\u024f\s]+\s+zey(?:[iı\uFFFD]|i\u0307)?l[iı\uFFFD]?\s+maddesi/gi, '')
        // "ek teminat" ve "ek belgeler" listesi başlıklarını temizle (ana poliçe içinde ek teminat tabloları)
        .replace(/ek\s+tem(?:[iı\uFFFD]|i\u0307)nat\s+(?:listesi|tablosu|bilgileri)/gi, '')
        .replace(/ek\s+belgeler?\s+listesi/gi, '')
        // Genel şartlarda geçen "ek belge ile ..." cümleleri ("düzenlenecek ek belge ile indirim" gibi)
        .replace(/(?:d[uü]zenlenecek|verilecek|tanzim\s+edilecek)\s+ek\s+belge\s+ile\b/gi, '')
        // Tablo başlıklarının (sütun isimlerinin) birleşmesinden kaynaklanan false positive durumları temizle
        .replace(/[a-z0-9\u00c0-\u024f]*zey(?:[iı\uFFFD]|i\u0307)?l\s*(?:no|numaras[iı\uFFFD])?\s*(?:m[uü]şteri|acente|teklif|pol[iı]çe|ürün|plaka|tarih|para|prim|tutar|durum|tanzim|sigortal[iı\uFFFD]|arac[iı\uFFFD])\b/gi, '')
        .replace(/(?:teklif|pol[iı]çe|m[uü]şteri|acente)\s*(?:no|numaras[iı\uFFFD])?\s*zey(?:[iı\uFFFD]|i\u0307)?l\s*(?:no|numaras[iı\uFFFD])?/gi, '')
        .replace(/(?:pol[iı\uFFFD]|yen[iı\uFFFD]leme|teklif|m[uü]şteri|acente|ürün)\s*[\/\-\s]+\s*(?:pol[iı\uFFFD]|yen[iı\uFFFD]leme|teklif|m[uü]şteri|acente|ürün|zey(?:[iı\uFFFD]|i\u0307)?l)\s*[\/\-\s]*\s*(?:zey(?:[iı\uFFFD]|i\u0307)?l|ürün|no|numaras[iı\uFFFD])*\s*(?:no|numaras[iı\uFFFD])?/gi, '')
        .replace(/(?:ürün|kodu|poliçe|no|yenileme|acente|levha|başlangıcı|sonu|süresi)\s+(?:ürün|kodu|poliçe|no|yenileme|acente|levha|başlangıcı|sonu|süresi|\s)*zey(?:[iı\uFFFD]|i\u0307)?l\s*(?:no|numarası)?/gi, '');

    const first600Zeyil = cleanedTextForZeyil.substring(0, 600);
    if (first600Zeyil.includes('ekbelge') || 
        first600Zeyil.includes('ek belge') || 
        /e\s*k\s*b\s*e\s*l\s*g\s*e\b/i.test(first600Zeyil) ||
        /p\s*o\s*l\s*[iı\uFFFD]\s*ç\s*e\s*e\s*k\s*[iı\uFFFD]\b/i.test(lowerText) ||
        /p\s*o\s*l\s*[iı\uFFFD]\s*ç\s*e\s*s\s*[iı\uFFFD]\s*e\s*k\s*[iı\uFFFD]\b/i.test(lowerText) ||
        /ek\s*no\s*[:\-\s]*([1-9]\d*)\b/i.test(lowerText) ||
        /zey[iı\uFFFD]?lname/i.test(first600Zeyil) || 
        /zey[iı\uFFFD]?l/i.test(first600Zeyil) ||
        /\b\d{8,10}\s*-\s*(?!000\b|00\b|0\b)\d{1,3}\b/.test(lowerText) ||
        lowerText.includes('tarz değişikliği') ||
        lowerText.includes('tarz degisikligi') ||
        lowerText.includes('plaka değişikliği') ||
        lowerText.includes('plaka degisikligi')) {
        product += ' (Zeyil)';
    }
    
    return product;
}
function updateUI() {
    const tbody = document.getElementById('results-body');
    const resultsCount = document.getElementById('results-count');
    const successCountLabel = document.getElementById('success-count');
    const failCountLabel = document.getElementById('fail-count');
    const btnClear = document.getElementById('btn-clear');
    const btnCopy = document.getElementById('btn-copy');
    
    // Filter out rows using the search query
    const filterText = document.getElementById('results-filter').value.toLowerCase();
    const visibleFiles = filesList.filter(item => 
        item.name.toLowerCase().includes(filterText) || 
        item.policyNumber.toLowerCase().includes(filterText) ||
        item.company.toLowerCase().includes(filterText) ||
        item.product.toLowerCase().includes(filterText)
    );

    // Update Counts
    resultsCount.textContent = `${filesList.length} Dosya`;
    const successes = filesList.filter(f => f.status === 'success').length;
    const fails = filesList.filter(f => f.status === 'fail').length;
    
    successCountLabel.innerHTML = `<i class="fa-solid fa-circle-check"></i> ${successes} Başarılı`;
    failCountLabel.innerHTML = `<i class="fa-solid fa-circle-xmark"></i> ${fails} Bulunamadı`;

    // Toggle Action Buttons
    btnClear.disabled = filesList.length === 0;
    btnCopy.disabled = successes === 0 && filesList.every(f => !f.policyNumber);

    if (filesList.length === 0) {
        tbody.innerHTML = `
            <tr class="empty-state">
                <td colspan="6">
                    <div class="empty-state-content">
                        <i class="fa-solid fa-file-pdf"></i>
                        <p>Henüz PDF dosyası yüklenmedi.</p>
                        <span class="sub-text">PDF dosyalarını sol taraftaki alana sürükleyip bırakarak başlayın.</span>
                    </div>
                </td>
            </tr>
        `;
        return;
    }

    tbody.innerHTML = '';

    visibleFiles.forEach(file => {
        const tr = document.createElement('tr');
        tr.dataset.id = file.id;

        if (file.product && file.product.includes('(Zeyil)')) {
            tr.classList.add('zeyil-row');
        }

        // File name cell
        const nameCell = document.createElement('td');
        const nameLink = document.createElement('span');
        nameLink.className = 'file-name-link';
        nameLink.textContent = file.name;
        nameLink.title = 'PDF Dosyasını Göster (Yeni Sekme)';
        nameLink.addEventListener('click', () => {
            if (file.file) {
                const fileURL = URL.createObjectURL(file.file);
                window.open(fileURL, '_blank');
            }
        });
        nameCell.appendChild(nameLink);
        tr.appendChild(nameCell);

        // Company badge cell
        const companyCell = document.createElement('td');
        const compBadge = document.createElement('span');
        compBadge.className = 'company-badge';
        // Strip trailing ' Sigorta' suffix for compact display (internal data unchanged)
        compBadge.textContent = file.company.replace(/\s*sigorta\s*$/i, '');
        companyCell.appendChild(compBadge);
        tr.appendChild(companyCell);

        // Product cell
        const productCell = document.createElement('td');
        productCell.textContent = file.product;
        tr.appendChild(productCell);

        // Policy input cell (Editable)
        const policyCell = document.createElement('td');
        const inputWrapper = document.createElement('div');
        inputWrapper.className = 'policy-input-wrapper';
        
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'policy-input' + (file.policyNumber ? '' : ' empty');
        input.value = file.policyNumber;
        
        if (file.company === 'GNC Asistans' || file.company === 'Mobil Asistans') {
            tr.style.background = 'linear-gradient(90deg, rgba(249, 115, 22, 0.22) 0%, rgba(249, 115, 22, 0.05) 100%)';
            tr.style.borderLeft = '6px solid #f97316';
            tr.style.boxShadow = 'inset 4px 0 12px rgba(249, 115, 22, 0.25)';
            
            input.placeholder = `⚠️ ${file.company.toUpperCase()} POLİÇESİ - MUTABAKATTA KULLANILMAZ`;
            input.title = `${file.company.toUpperCase()} POLİÇESİDİR, MUTABAKAT TARAFINDA İŞİNİZE YARAMAYABİLİR.`;
            input.style.border = '2px solid #f97316';
            input.style.backgroundColor = 'rgba(15, 23, 42, 0.95)';
            input.style.color = '#f97316';
            input.style.fontWeight = '700';
            input.style.boxShadow = '0 0 10px rgba(249, 115, 22, 0.2)';
        } else if (file.product === 'Yeşil Kart Sertifikası') {
            tr.style.background = 'linear-gradient(90deg, rgba(239, 68, 68, 0.22) 0%, rgba(239, 68, 68, 0.05) 100%)';
            tr.style.borderLeft = '6px solid #ef4444';
            tr.style.boxShadow = 'inset 4px 0 12px rgba(239, 68, 68, 0.25)';
            
            productCell.innerHTML = '<span style="background: #ef4444; color: #ffffff; padding: 4px 10px; border-radius: 6px; font-weight: 700; font-size: 13px; display: inline-flex; align-items: center; gap: 6px; box-shadow: 0 0 8px rgba(239, 68, 68, 0.4);"><i class="fa-solid fa-passport"></i> Yeşil Kart Sertifikası</span>';
            
            input.placeholder = '⚠️ GERÇEK POLİÇE NO OLMAZ (ESAS POLİÇEDEN ALIN)';
            input.title = 'YEŞİL KART SERTİFİKA BASIMINDA GERÇEK POLİÇE NO OLMAZ. ESAS POLİÇEDEN GERÇEK POLİÇE NUMARASINI ALDIĞINIZDAN EMİN OLUN.';
            input.style.border = '2px solid #ef4444';
            input.style.backgroundColor = 'rgba(15, 23, 42, 0.95)';
            input.style.color = '#ef4444';
            input.style.fontWeight = '700';
            input.style.boxShadow = '0 0 10px rgba(239, 68, 68, 0.2)';
        } else if (file.product === 'Makbuz') {
            tr.style.background = 'linear-gradient(90deg, rgba(217, 119, 6, 0.28) 0%, rgba(217, 119, 6, 0.08) 100%)';
            tr.style.borderLeft = '6px solid #d97706';
            tr.style.boxShadow = 'inset 4px 0 12px rgba(217, 119, 6, 0.3)';
            
            productCell.innerHTML = '<span style="background: #d97706; color: #ffffff; padding: 4px 10px; border-radius: 6px; font-weight: 700; font-size: 13px; display: inline-flex; align-items: center; gap: 6px; box-shadow: 0 0 8px rgba(217, 119, 6, 0.5);"><i class="fa-solid fa-receipt"></i> Makbuz</span>';
            
            input.placeholder = '⚠️ MAKBUZDUR (POLİÇENİN ASLINI YÜKLEDİĞİNİZDEN EMİN OLUN)';
            input.title = 'MAKBUZ YÜKLEDİNİZ, POLİÇENİN ASLINI YÜKLEDİĞİNİZDEN EMİN OLUN.';
            input.style.border = '2px solid #fbbf24';
            input.style.backgroundColor = 'rgba(15, 23, 42, 0.95)';
            input.style.color = '#fbbf24';
            input.style.fontWeight = '700';
            input.style.boxShadow = '0 0 10px rgba(251, 191, 36, 0.3)';
        } else {
            input.placeholder = 'Poliçe Numarası Girin...';
        }
        
        // Update model on manual change
        input.addEventListener('change', (e) => {
            file.policyNumber = e.target.value.trim();
            file.status = file.policyNumber ? 'success' : 'fail';
            if (file.policyNumber) {
                input.classList.remove('empty');
            } else {
                input.classList.add('empty');
            }
            updateCountsOnly();
        });
        
        inputWrapper.appendChild(input);
        
        // Add a "Show raw text" button if parsing failed or for debugging
        const textBtn = document.createElement('button');
        textBtn.className = 'btn-delete-rule';
        textBtn.innerHTML = '<i class="fa-solid fa-eye" title="Dosya Metnini Gör"></i>';
        textBtn.style.padding = '6px';
        textBtn.addEventListener('click', () => {
            showRawTextModal(file.name, file.rawText);
        });
        inputWrapper.appendChild(textBtn);

        policyCell.appendChild(inputWrapper);
        tr.appendChild(policyCell);

        // Status cell
        const statusCell = document.createElement('td');
        statusCell.style.textAlign = 'center';
        
        const statusIcon = document.createElement('span');
        if (file.status === 'loading') {
            statusIcon.className = 'status-badge loading';
            statusIcon.innerHTML = '<i class="fa-solid fa-circle-notch"></i>';
        } else if (file.company === 'GNC Asistans' || file.company === 'Mobil Asistans') {
            statusIcon.className = 'status-badge warning';
            statusIcon.style.backgroundColor = '#f97316';
            statusIcon.style.color = '#ffffff';
            statusIcon.style.padding = '5px 12px';
            statusIcon.style.borderRadius = '20px';
            statusIcon.style.fontWeight = '800';
            statusIcon.style.fontSize = '12px';
            statusIcon.style.letterSpacing = '0.5px';
            statusIcon.style.boxShadow = '0 0 10px rgba(249, 115, 22, 0.6)';
            statusIcon.innerHTML = '<i class="fa-solid fa-triangle-exclamation me-1"></i> ASİSTANS';
            statusIcon.title = `${file.company.toUpperCase()} POLİÇESİDİR, MUTABAKAT TARAFINDA İŞİNİZE YARAMAYABİLİR.`;
        } else if (file.product === 'Makbuz') {
            statusIcon.className = 'status-badge warning';
            statusIcon.style.backgroundColor = '#d97706';
            statusIcon.style.color = '#ffffff';
            statusIcon.style.padding = '5px 12px';
            statusIcon.style.borderRadius = '20px';
            statusIcon.style.fontWeight = '800';
            statusIcon.style.fontSize = '12px';
            statusIcon.style.letterSpacing = '0.5px';
            statusIcon.style.boxShadow = '0 0 10px rgba(217, 119, 6, 0.6)';
            statusIcon.innerHTML = '<i class="fa-solid fa-receipt me-1"></i> MAKBUZ';
            statusIcon.title = 'MAKBUZ YÜKLEDİNİZ, POLİÇENİN ASLINI YÜKLEDİĞİNİZDEN EMİN OLUN.';
        } else if (file.product === 'Yeşil Kart Sertifikası') {
            statusIcon.className = 'status-badge danger';
            statusIcon.style.backgroundColor = '#ef4444';
            statusIcon.style.color = '#ffffff';
            statusIcon.style.padding = '5px 12px';
            statusIcon.style.borderRadius = '20px';
            statusIcon.style.fontWeight = '800';
            statusIcon.style.fontSize = '12px';
            statusIcon.style.letterSpacing = '0.5px';
            statusIcon.style.boxShadow = '0 0 10px rgba(239, 68, 68, 0.6)';
            statusIcon.innerHTML = '<i class="fa-solid fa-passport me-1"></i> SERTİFİKA';
            statusIcon.title = 'YEŞİL KART SERTİFİKA BASIMINDA GERÇEK POLİÇE NO OLMAZ. ESAS POLİÇEDEN GERÇEK POLİÇE NUMARASINI ALDIĞINIZDAN EMİN OLUN.';
        } else if (file.status === 'success' && file.policyNumber) {
            statusIcon.className = 'status-badge success';
            statusIcon.innerHTML = '<i class="fa-solid fa-check"></i>';
            statusIcon.title = 'Başarıyla Ayıklandı';
        } else {
            statusIcon.className = 'status-badge fail';
            statusIcon.innerHTML = '<i class="fa-solid fa-exclamation"></i>';
            statusIcon.title = 'Bulunamadı, Manuel Girin';
        }
        
        statusCell.appendChild(statusIcon);
        tr.appendChild(statusCell);

        // Delete action cell
        const deleteCell = document.createElement('td');
        deleteCell.style.textAlign = 'center';
        
        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'btn-delete-rule';
        deleteBtn.innerHTML = '<i class="fa-solid fa-trash-can" title="Dosyayı Listeden Kaldır"></i>';
        deleteBtn.style.padding = '6px';
        deleteBtn.addEventListener('click', () => {
            deleteFile(file.id);
        });
        deleteCell.appendChild(deleteBtn);
        tr.appendChild(deleteCell);

        tbody.appendChild(tr);
    });
}

// Delete a single file from the list
function deleteFile(id) {
    const file = filesList.find(f => f.id === id);
    if (!file) return;
    filesList = filesList.filter(f => f.id !== id);
    updateUI();
    showNotification(`"${file.name}" listeden kaldırıldı.`, 'info');
}

// Light weight counts updater for performance during typing
function updateCountsOnly() {
    const successCountLabel = document.getElementById('success-count');
    const failCountLabel = document.getElementById('fail-count');
    const btnCopy = document.getElementById('btn-copy');

    const successes = filesList.filter(f => f.status === 'success').length;
    const fails = filesList.filter(f => f.status === 'fail').length;
    
    successCountLabel.innerHTML = `<i class="fa-solid fa-circle-check"></i> ${successes} Başarılı`;
    failCountLabel.innerHTML = `<i class="fa-solid fa-circle-xmark"></i> ${fails} Bulunamadı`;
    
    btnCopy.disabled = successes === 0 && filesList.every(f => !f.policyNumber);
}

// Search filtering
function filterResults(query) {
    const lowerQuery = query.toLowerCase();
    const rows = document.querySelectorAll('#results-body tr');
    
    if (filesList.length === 0) return;

    rows.forEach(row => {
        const id = row.dataset.id;
        const file = filesList.find(f => f.id === id);
        if (file) {
            const matches = file.name.toLowerCase().includes(lowerQuery) || 
                            file.policyNumber.toLowerCase().includes(lowerQuery) ||
                            file.company.toLowerCase().includes(lowerQuery);
            row.style.display = matches ? '' : 'none';
        }
    });
}

// Copy all policy numbers to clipboard
function copyAllPolicyNumbers() {
    // Get all non-empty policy numbers
    const numbers = filesList
        .map(f => f.policyNumber.trim())
        .filter(num => num.length > 0);

    if (numbers.length === 0) {
        showNotification('Kopyalanacak geçerli poliçe numarası yok.', 'warning');
        return;
    }

    const textToCopy = numbers.join('\n');
    
    navigator.clipboard.writeText(textToCopy).then(() => {
        showNotification(`${numbers.length} poliçe numarası kopyalandı! Mütabakat listenize yapıştırabilirsiniz.`, 'success');
    }).catch(err => {
        console.error('Failed to copy text:', err);
        showNotification('Kopyalama başarısız oldu.', 'error');
    });
}

// Add Custom Rule
function addCustomRule() {
    const nameInput = document.getElementById('rule-name');
    const keywordInput = document.getElementById('rule-keyword');
    const regexInput = document.getElementById('rule-regex');

    const name = nameInput.value.trim();
    const keyword = keywordInput.value.trim();
    let regex = regexInput.value.trim();

    if (!name) {
        showNotification('Lütfen Kural/Şirket Adı girin.', 'warning');
        return;
    }

    if (!keyword && !regex) {
        showNotification('Lütfen aranacak kelime veya regex deseni girin.', 'warning');
        return;
    }

    // If no regex provided, build a default one matching numbers after the keyword
    if (!regex && keyword) {
        // Escapes the keyword to be safe inside RegExp constructor
        const escapedKeyword = keyword.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        regex = `${escapedKeyword}\\s*[:\\-\\s]*([A-Z0-9/\\-]{5,20})`;
    }

    // Verify regex compilation
    try {
        new RegExp(regex);
    } catch (e) {
        showNotification('Geçersiz Regex deseni girdiniz.', 'error');
        return;
    }

    const newRule = {
        id: 'cust-' + Date.now(),
        name: name,
        keyword: keyword,
        regex: regex,
        isSystem: false
    };

    extractionRules.push(newRule);
    saveRules();
    renderRules();
    
    // Clear form
    nameInput.value = '';
    keywordInput.value = '';
    regexInput.value = '';

    showNotification(`"${name}" kuralı başarıyla eklendi.`, 'success');
}

// Delete custom rule
function deleteRule(id) {
    const idx = extractionRules.findIndex(r => r.id === id);
    if (idx !== -1) {
        const removed = extractionRules.splice(idx, 1)[0];
        saveRules();
        renderRules();
        showNotification(`"${removed.name}" kuralı silindi.`, 'info');
    }
}

// Render rules inside settings drawer
function renderRules() {
    const container = document.getElementById('rules-list');
    container.innerHTML = '';

    const allRules = [...extractionRules, ...DEFAULT_RULES];

    allRules.forEach(rule => {
        const item = document.createElement('div');
        item.className = 'rule-item' + (rule.isSystem ? ' system-rule' : '');

        // Name
        const nameDiv = document.createElement('div');
        nameDiv.className = 'rule-item-name';
        nameDiv.textContent = rule.name;
        if (rule.isSystem) {
            const badge = document.createElement('span');
            badge.className = 'rule-badge-sys';
            badge.textContent = 'Sistem';
            nameDiv.appendChild(badge);
        }
        item.appendChild(nameDiv);

        // Pattern representation
        const patternDiv = document.createElement('div');
        patternDiv.className = 'rule-item-pattern';
        patternDiv.textContent = rule.keyword 
            ? `Anahtar: "${rule.keyword}"` 
            : `Desen: ${rule.regex}`;
        patternDiv.title = `Tam Regex: ${rule.regex}`;
        item.appendChild(patternDiv);

        // Action button
        const actionDiv = document.createElement('div');
        actionDiv.style.textAlign = 'right';
        if (!rule.isSystem) {
            const deleteBtn = document.createElement('button');
            deleteBtn.className = 'btn-delete-rule';
            deleteBtn.innerHTML = '<i class="fa-solid fa-trash"></i>';
            deleteBtn.addEventListener('click', () => deleteRule(rule.id));
            actionDiv.appendChild(deleteBtn);
        } else {
            actionDiv.innerHTML = '<span style="color: var(--text-muted); font-size: 11px;">Kilitli</span>';
        }
        item.appendChild(actionDiv);

        container.appendChild(item);
    });
}

// Show modal containing raw PDF text to assist user
function showRawTextModal(fileName, text) {
    // Create dynamically a backdrop modal
    const modalBackdrop = document.createElement('div');
    modalBackdrop.style.position = 'fixed';
    modalBackdrop.style.inset = '0';
    modalBackdrop.style.background = 'rgba(0,0,0,0.7)';
    modalBackdrop.style.backdropFilter = 'blur(5px)';
    modalBackdrop.style.zIndex = '10000';
    modalBackdrop.style.display = 'flex';
    modalBackdrop.style.alignItems = 'center';
    modalBackdrop.style.justifyContent = 'center';
    modalBackdrop.style.padding = '24px';

    const modal = document.createElement('div');
    modal.style.background = '#0f121d';
    modal.style.border = '1px solid var(--border-color)';
    modal.style.borderRadius = '16px';
    modal.style.width = '100%';
    modal.style.maxWidth = '700px';
    modal.style.maxHeight = '80vh';
    modal.style.display = 'flex';
    modal.style.flexDirection = 'column';
    modal.style.overflow = 'hidden';
    modal.style.boxShadow = '0 10px 40px rgba(0,0,0,0.6)';

    // Modal Header
    const header = document.createElement('div');
    header.style.display = 'flex';
    header.style.justifyContent = 'space-between';
    header.style.alignItems = 'center';
    header.style.padding = '16px 20px';
    header.style.borderBottom = '1px solid var(--border-color)';

    const title = document.createElement('h3');
    title.style.fontSize = '15px';
    title.style.fontWeight = '600';
    title.textContent = `${fileName} — Ayıklanan Ham Metin`;
    header.appendChild(title);

    const closeBtn = document.createElement('button');
    closeBtn.className = 'drawer-close-btn';
    closeBtn.innerHTML = '&times;';
    closeBtn.addEventListener('click', () => document.body.removeChild(modalBackdrop));
    header.appendChild(closeBtn);
    modal.appendChild(header);

    // Modal Body (Scrollable container for text)
    const body = document.createElement('div');
    body.style.padding = '20px';
    body.style.overflowY = 'auto';
    body.style.flexGrow = '1';
    body.style.fontSize = '12px';
    body.style.fontFamily = 'monospace';
    body.style.whiteSpace = 'pre-wrap';
    body.style.background = 'rgba(0,0,0,0.3)';
    body.style.color = 'var(--text-secondary)';
    
    if (text && text.trim()) {
        body.textContent = text;
    } else {
        body.textContent = '[Dosya metni okunamadı veya boş]';
        body.style.fontStyle = 'italic';
    }
    modal.appendChild(body);

    // Modal Footer with dynamic help instructions
    const footer = document.createElement('div');
    footer.style.padding = '12px 20px';
    footer.style.borderTop = '1px solid var(--border-color)';
    footer.style.display = 'flex';
    footer.style.justifyContent = 'space-between';
    footer.style.alignItems = 'center';
    footer.style.fontSize = '11px';
    footer.style.color = 'var(--text-muted)';
    footer.innerHTML = '<span>İpucu: Kelimeleri kopyalayıp sağ üstteki Ayarlar menüsünden yeni kurallar oluşturabilirsiniz.</span>';
    
    const copyBtn = document.createElement('button');
    copyBtn.className = 'icon-btn-secondary';
    copyBtn.style.padding = '6px 12px';
    copyBtn.innerHTML = '<i class="fa-solid fa-copy"></i> Metni Kopyala';
    copyBtn.addEventListener('click', () => {
        navigator.clipboard.writeText(text).then(() => {
            showNotification('Ham metin kopyalandı.', 'success');
        });
    });
    footer.appendChild(copyBtn);
    modal.appendChild(footer);

    modal.appendChild(footer);
    modalBackdrop.appendChild(modal);

    // Close when clicking backdrop
    modalBackdrop.addEventListener('click', (e) => {
        if (e.target === modalBackdrop) {
            document.body.removeChild(modalBackdrop);
        }
    });

    document.body.appendChild(modalBackdrop);
}

// Custom Premium Toast Notification System (NO window.alert!)
function showNotification(message, type = 'info') {
    const container = document.getElementById('notification-container');
    
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    
    // Choose icon according to type
    let iconClass = 'fa-circle-info';
    if (type === 'success') iconClass = 'fa-circle-check';
    if (type === 'error') iconClass = 'fa-circle-xmark';
    if (type === 'warning') iconClass = 'fa-triangle-exclamation';
    
    toast.innerHTML = `
        <i class="fa-solid ${iconClass}"></i>
        <span>${message}</span>
    `;
    
    container.appendChild(toast);
    
    // Remove toast after 3.2 seconds
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(10px)';
        setTimeout(() => {
            if (toast.parentNode === container) {
                container.removeChild(toast);
            }
        }, 200);
    }, 3000);
}
