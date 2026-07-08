const fs = require('fs');
const path = require('path');

const text = fs.readFileSync(path.join('C:\\Users\\Cihangir\\.gemini\\antigravity-ide\\brain\\a78399d5-5418-44f5-939f-0490e96afd89\\scratch\\ankara_text.txt'), 'utf-8');
const lowerText = text.toLocaleLowerCase('tr-TR');

// Test cleaning
const cleanedForZeyil = lowerText
    .replace(/pol[iı\uFFFD]çe\s*\/\s*yenileme\s*\/\s*zey[iı\uFFFD]?l/gi, '')
    .replace(/police\s*\/\s*yenileme\s*\/\s*zey[iı\uFFFD]?l/gi, '')
    .replace(/pol[iı\uFFFD]çe\s*-\s*yenileme\s*-\s*zey[iı\uFFFD]?l/gi, '')
    .replace(/police\s*-\s*yenileme\s*-\s*zey[iı\uFFFD]?l/gi, '')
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

console.log("cleanedForZeyil.includes('ekbelge'):", cleanedForZeyil.includes('ekbelge'));
console.log("cleanedForZeyil.includes('ek belge'):", cleanedForZeyil.includes('ek belge'));
console.log("/e\\s*k\\s*b\\s*e\\s*l\\s*g\\s*e/i:", /e\s*k\s*b\s*e\s*l\s*g\s*e/i.test(lowerText));
console.log("police eki regex 1:", /p\s*o\s*l\s*[iı\uFFFD]\s*ç\s*e\s*e\s*k\s*[iı\uFFFD]/i.test(lowerText));
console.log("police eki regex 2:", /p\s*o\s*l\s*[iı\uFFFD]\s*ç\s*e\s*s\s*[iı\uFFFD]\s*e\s*k\s*[iı\uFFFD]/i.test(lowerText));
console.log("ek no regex:", /ek\s*no\s*[:\-\s]*([1-9]\d*)\b/i.test(lowerText));
console.log("zeyilname:", /zey[iı\uFFFD]?lname/i.test(cleanedForZeyil));
console.log("zeyil:", /zey[iı\uFFFD]?l/i.test(cleanedForZeyil));
console.log("dash zeyil no:", /\b\d{8,10}\s*-\s*(?!000\b|00\b|0\b)\d{1,3}\b/.test(lowerText));
console.log("tarz değişikliği:", lowerText.includes('tarz değişikliği') || lowerText.includes('tarz degisikligi'));
console.log("plaka değişikliği:", lowerText.includes('plaka değişikliği') || lowerText.includes('plaka degisikligi'));
