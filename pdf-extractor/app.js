// ==========================================================================
// Acente Plus — PDF Policy Extractor Logic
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
    { id: 'sys-referans', name: 'Referans Sigorta', keyword: 'Referans', regex: '\\b130\\d{6}\\b', isSystem: true },
    { id: 'sys-seker', name: 'Şeker Sigorta', keyword: 'Şeker', regex: '\\b(29\\d{6}|\\d{8})\\b', isSystem: true },
    { id: 'sys-corpus', name: 'Corpus Sigorta', keyword: 'Corpus', regex: '\\b((?:209|211)\\d{6}|\\d{9})\\b', isSystem: true },
    { id: 'sys-allianz', name: 'Allianz Sigorta', keyword: 'Allianz', regex: '(?:(?<!önceki\\s+|ö\\.\\s*|öncekı\\s+|ö\\.\\s*)Pol[iı]çe\\s*(?:No|Numarası|Ödeme\\s*Numarası)|Policy\\s*No|Pol\\.\\s*No)\\s*[:\\-\\s]*(\\d{4}-\\d{4}-\\d{8}|\\d{16}|\\d{8,12}(?:/[0-9]+)?)|\\b(\\d{4}-\\d{4}-\\d{8}|\\d{16})\\b', isSystem: true },
    { id: 'sys-anadolu', name: 'Anadolu Sigorta', keyword: 'Anadolu', regex: '\\b(13\\d{8}|\\d{10})\\b', isSystem: true },
    { id: 'sys-ankara', name: 'Ankara Sigorta', keyword: 'Ankara', regex: '\\b\\d{3}\\s+(\\d{9})\\s+\\d+\\s+\\d+\\s+\\d{2}/\\d{2}/\\d{4}\\b', isSystem: true },
    { id: 'sys-axa', name: 'Axa Sigorta', keyword: 'Axa', regex: '(?:Poliçe\\s*(?:No|Numarası)|Poliçe\\s*/\\s*Tecdit\\s*No)\\s*[:\\-\\s]*([0-9]{7,10}(?:/[0-9]+)?)', isSystem: true },
    { id: 'sys-aksigorta-standard', name: 'Aksigorta', keyword: 'Aksigorta', regex: '\\b[A-Z]-([0-9]{8,11})-\\d+-\\d+\\b', isSystem: true },
    { id: 'sys-aksigorta', name: 'Aksigorta', keyword: 'Aksigorta', regex: '(?:Poliçe\\s*(?:No|Numarası)|Poliçe\\s*/\\s*Tecdit\\s*No)\\s*[:\\-\\s]*([0-9]{8,11})', isSystem: true },
    { id: 'sys-aksigorta-hyphen', name: 'Aksigorta', keyword: 'Aksigorta', regex: '\\b\\d{4,6}-[A-Z]-([0-9]{8,11})', isSystem: true },
    { id: 'sys-quick', name: 'Quick Sigorta', keyword: 'Quick', regex: '\\b(100\\d{12}|\\d{15})\\b', isSystem: true },
    { id: 'sys-quick-hayat', name: 'Quick Sigorta', keyword: 'Quick', regex: 'Sertifika\\s*(?:No|Numarası)\\s*[:\\-\\s]*([0-9]{5,10})|:\\s*[A-Z]{3}[0-9]{3}\\s*:\\s*[0-9]{8}\\s*:\\s*([0-9]{5,10})', isSystem: true },
    // Generic fallback rule
    { id: 'sys-generic', name: 'Genel Eşleşme (Diğer)', keyword: '', regex: '(?:Poliçe\\s*(?:No|Numarası|Tecdit|/|No/Endeks)|Policy\\s*No|Pol\\.\\s*No|Referans\\s*(?:No|Kodu))\\s*[:\\-\\s]*([A-Z0-9/\\-]{5,20})', isSystem: true }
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
        const arrayBuffer = await readFileAsArrayBuffer(file);
        
        // Load PDF using pdf.js
        const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
        const pdf = await loadingTask.promise;
        
        let fullText = '';
        let page1Text = '';
        
        // Read text page by page (usually policy number is on page 1/2, but we parse up to 5 pages for completeness)
        const pagesToRead = Math.min(pdf.numPages, 5);
        for (let i = 1; i <= pagesToRead; i++) {
            const page = await pdf.getPage(i);
            const textContent = await page.getTextContent();
            const pageText = textContent.items.map(item => item.str).join(' ');
            fullText += pageText + '\n';
            if (i === 1) {
                page1Text = pageText;
            }
        }

        fileItem.rawText = fullText;
        
        // Detect company & extract policy number
        const extraction = extractPolicyData(fullText);
        fileItem.company = extraction.company;
        fileItem.policyNumber = extraction.policyNumber;
        
        // Try page 1 first, fallback to fullText if "Diğer Sigorta"
        let detectedProd = detectProduct(page1Text);
        if (detectedProd === 'Diğer Sigorta') {
            detectedProd = detectProduct(fullText);
        }
        fileItem.product = detectedProd;
        
        fileItem.status = extraction.policyNumber ? 'success' : 'fail';
    } catch (err) {
        console.error('Error parsing PDF:', file.name, err);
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
        .replace(/i[cç]\s+anadolu/gi, '');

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
        if (lowerText.includes('hepiyi')) company = 'Hepiyi Sigorta';
        else if (lowerText.includes('hdi')) company = 'Hdi Sigorta';
        else if (lowerText.includes('sompo')) company = 'Sompo Sigorta';
        else if (lowerText.includes('allianz')) company = 'Allianz Sigorta';
        else if (lowerText.includes('anadolu')) company = 'Anadolu Sigorta';
        else if (lowerText.includes('axa')) company = 'Axa Sigorta';
        else if (lowerText.includes('aksigorta')) company = 'Aksigorta';
        else if (lowerText.includes('quick')) company = 'Quick Sigorta';
        else if (lowerText.includes('unico')) company = 'Unico Sigorta';
        else if (lowerText.includes('zurich')) company = 'Zurich Sigorta';
        else if (lowerText.includes('mapfre')) company = 'Mapfre Sigorta';
        else if (lowerText.includes('emaa')) company = 'Emaa Sigorta';
        else if (lowerText.includes('koru')) company = 'Koru Sigorta';
        else if (lowerText.includes('ana sigorta')) company = 'Ana Sigorta';
        else if (lowerText.includes('neova')) company = 'Neova Sigorta';
        else if (lowerText.includes('corpus')) company = 'Corpus Sigorta';
        else if (lowerText.includes('ray')) company = 'Ray Sigorta';
        else if (lowerText.includes('doga') || lowerText.includes('doğa')) company = 'Doğa Sigorta';
        else if (lowerText.includes('turkiye') || lowerText.includes('türkiye')) company = 'Türkiye Sigorta';
        else if (lowerText.includes('nippon')) company = 'Türk Nippon Sigorta';
        else if (lowerText.includes('referans')) company = 'Referans Sigorta';
        else if (lowerText.includes('seker') || lowerText.includes('şeker')) company = 'Şeker Sigorta';
        else if (lowerText.includes('ankara')) company = 'Ankara Sigorta';
        
        return {
            company: company,
            policyNumber: cleanPolicyNumber(daskSigortaMatch[1])
        };
    }

    // Clean up sensitive/irrelevant 10-11 digit numbers (Vergi No, TCKN, Phone/Fax numbers)
    // to avoid capturing them as policy numbers
    const textForPolicyNumber = normalizedText
        .replace(/(?:vergi\s+no|vergi\s+kimlik\s+no|vkn)\s*[:\-\s]*[0-9]+/gi, '')
        .replace(/(?:t\.c\.\s*(?:kimlik\s+)?no|tckn|ykn)\s*[:\-\s]*[0-9]+/gi, '')
        .replace(/(?:telefon|gsm|faks|tel)\s*[:\-\s]*[0-9\-()]+/gi, '');

    // High-priority signature pre-checks to instantly identify the company
    let forcedRuleId = null;

    if (/zur[iı\uFFFD]ch\s+s[iı\uFFFD]gorta\s+(?:a\.[ş\uFFFD]\.)?\s*acentes[iı\uFFFD]/i.test(lowerText) || lowerText.includes('zurichsigorta.com')) {
        forcedRuleId = 'sys-zurich';
    } else if (lowerText.includes('corpussigorta.com') || lowerText.includes('corpus yardım') || lowerText.includes('corpus yardim')) {
        forcedRuleId = 'sys-corpus';
    } else if (lowerText.includes('turkiyesigorta.com')) {
        forcedRuleId = 'sys-turkiye';
    } else if (lowerText.includes('hepiyisigorta.com')) {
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
    }

    if (forcedRuleId) {
        const rule = DEFAULT_RULES.find(r => r.id === forcedRuleId);
        if (rule) {
            try {
                const regexObj = new RegExp(rule.regex, 'i');
                const match = textForPolicyNumber.match(regexObj);
                const captured = match ? (match.slice(1).find(val => val !== undefined) || match[0]) : '';
                return {
                    company: rule.name,
                    policyNumber: cleanPolicyNumber(captured)
                };
            } catch (e) {
                console.error(`Forced signature match error for ${forcedRuleId}:`, e);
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
    const lowerText = text.toLocaleLowerCase('tr-TR');
    let product = 'Diğer Sigorta';
    
    // Top priority: Distinct Kasko title keywords (to avoid matching IMM clause inside Kasko as standalone IMM)
    if (
        /\bkasko\s+sigorta(?:sı)?\s+poliçes[iı]\b/i.test(lowerText) ||
        /\bkasko\s+poliçes[iı]\b/i.test(lowerText) ||
        /\b(?:genişletilmiş|genisletilmis|birleşik|birlesik)\s+kasko\b/i.test(lowerText)
    ) {
        product = 'Kasko';
    } else if (
        /[iı\uFFFD]?ht[iı\uFFFD]yar[iı\uFFFD]?\s+mal[iı\uFFFD]?\s+(?:sorumluluk|mesul[iı\uFFFD]yet)/i.test(lowerText) ||
        /(?:^|[^a-z0-9çğıöşü\uFFFD])[iı\uFFFD]?imm\b/i.test(lowerText) ||
        /(?:^|[^a-z0-9çğıöşü\uFFFD])i\.m\.m\.\b/i.test(lowerText)
    ) {
        product = 'İMM';
    } else if (lowerText.includes('tıbbi kötü') || 
        lowerText.includes('tibbi kotu') || 
        lowerText.includes('hekim sorumluluk') || 
        lowerText.includes('hekim zorunlu') ||
        lowerText.includes('tıbbi kötü uygulamaya') ||
        lowerText.includes('tıbbi kötü uygulama')) {
        product = 'Hekim Sorumluluk';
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
    } else if (lowerText.includes('zorunlu mali sorumluluk') || 
        lowerText.includes('trafik') || 
        lowerText.includes('trafık') ||
        lowerText.includes('karayolları motorlu araçlar zorunlu') ||
        /zorunlu\s+mal[iı\uFFFD]\s+sorumluluk/i.test(lowerText) || 
        /traf[iı\uFFFD]k/i.test(lowerText)) {
        product = 'Trafik';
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
        /[iı\uFFFD]?ht[iı\uFFFD]yar[iı\uFFFD]?/i.test(lowerText) || 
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
    } else if (lowerText.includes('konut paket') || 
        lowerText.includes('konut sigorta') ||
        lowerText.includes('evim paket')) {
        product = 'Konut';
    }
    
    // Check if it is a Zeyil / Endorsement
    // Clean common headers containing the word "zeyil" or "zeyl" to avoid false positives on main policies
    const cleanedForZeyil = lowerText
        .replace(/pol[iı\uFFFD]çe\s*\/\s*yenileme\s*\/\s*zey[iı\uFFFD]?l/gi, '')
        .replace(/police\s*\/\s*yenileme\s*\/\s*zey[iı\uFFFD]?l/gi, '')
        .replace(/pol[iı\uFFFD]çe\s*-\s*yenileme\s*-\s*zey[iı\uFFFD]?l/gi, '')
        .replace(/police\s*-\s*yenileme\s*-\s*zey[iı\uFFFD]?l/gi, '')
        // Remove Zurich table header '(Zeyl)' in parentheses (e.g. 'EK NO (Zeyl) /YENİLEME NO')
        .replace(/\(\s*zey[iı\uFFFD]?l(?:\s*no)?\s*\)/gi, '')
        .replace(/ek\s+no\s+\/\s*yen[iı\uFFFD]leme\s+no/gi, '')
        .replace(/tecd[iı\uFFFD]t\s+no\s+zey[iı\uFFFD]?l\s+no/gi, '')
        .replace(/tecdit\s+no\s+zey[iı\uFFFD]?l\s+no/gi, '')
        .replace(/rev[iı\uFFFD]zyon\s+no\s+zey[iı\uFFFD]?l\s+no/gi, '')
        .replace(/revizyon\s+no\s+zey[iı\uFFFD]?l\s+no/gi, '')
        .replace(/zey[iı\uFFFD]?l\s+no\s+(?=(?:tanzim|ba[sş]lama|biti[sş]|g[uü]n|acente|pol[iı\uFFFD]çe|m[uü]şteri|musteri|ürün|urun|bran[sş]|tar[iı]h|s[uü]re|yen[iı\uFFFD]leme|s[iı\uFFFD]gorta|sigorta))/gi, '')
        .replace(/zey[iı\uFFFD]?l(?:name)?\s*(?:no)?\s*[:\-\s]*0\b/gi, '')
        .replace(/ek\s*belge\s*no/gi, '')
        .replace(/ekbelge\s*no/gi, '')
        .replace(/ek\s*belge\s*(?:no)?\s*[:\-\s]*[-0]+\b/gi, '')
        .replace(/ekbelge\s*(?:no)?\s*[:\-\s]*[-0]+\b/gi, '')
        .replace(/i[sş]bu\s+zey[iı\uFFFD]l/gi, '');

    if (cleanedForZeyil.includes('ekbelge') || 
        cleanedForZeyil.includes('ek belge') || 
        /e\s*k\s*b\s*e\s*l\s*g\s*e\b/i.test(lowerText) ||
        /p\s*o\s*l\s*[iı\uFFFD]\s*ç\s*e\s*e\s*k\s*[iı\uFFFD]\b/i.test(lowerText) ||
        /p\s*o\s*l\s*[iı\uFFFD]\s*ç\s*e\s*s\s*[iı\uFFFD]\s*e\s*k\s*[iı\uFFFD]\b/i.test(lowerText) ||
        /ek\s*no\s*[:\-\s]*([1-9]\d*)\b/i.test(lowerText) ||
        /zey[iı\uFFFD]?lname/i.test(cleanedForZeyil) || 
        /zey[iı\uFFFD]?l/i.test(cleanedForZeyil) ||
        /\b\d{8,10}\s*-\s*(?!000\b|00\b|0\b)\d{1,3}\b/.test(lowerText) ||
        lowerText.includes('tarz değişikliği') ||
        lowerText.includes('tarz degisikligi') ||
        lowerText.includes('plaka değişikliği') ||
        lowerText.includes('plaka degisikligi')) {
        product += ' (Zeyil)';
    }
    
    return product;
}

// Render the results list table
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
        input.placeholder = 'Poliçe Numarası Girin...';
        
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
        } else if (file.status === 'success') {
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
