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
    // Updated lookahead to include sigorta / sįgorta
    .replace(/zey[iı\uFFFD]?l\s+no\s+(?=(?:tanzim|ba[sş]lama|biti[sş]|g[uü]n|acente|pol[iı\uFFFD]çe|m[uü]şteri|musteri|ürün|urun|bran[sş]|tar[iı]h|s[uü]re|yen[iı\uFFFD]leme|s[iı\uFFFD]gorta|sigorta))/gi, '')
    .replace(/zey[iı\uFFFD]?l(?:name)?\s*(?:no)?\s*[:\-\s]*0\b/gi, '')
    .replace(/ek\s*belge\s*no/gi, '')
    .replace(/ekbelge\s*no/gi, '')
    .replace(/ek\s*belge\s*(?:no)?\s*[:\-\s]*[-0]+\b/gi, '')
    .replace(/ekbelge\s*(?:no)?\s*[:\-\s]*[-0]+\b/gi, '')
    // Clean "işbu zeyil"
    .replace(/i[sş]bu\s+zey[iı\uFFFD]l/gi, '');

const isZeyil = cleanedForZeyil.includes('ekbelge') || 
    cleanedForZeyil.includes('ek belge') || 
    /e\s*k\s*b\s*e\s*l\s*g\s*e/i.test(lowerText) ||
    /p\s*o\s*l\s*[iı\uFFFD]\s*ç\s*e\s*e\s*k\s*[iı\uFFFD]/i.test(lowerText) ||
    /p\s*o\s*l\s*[iı\uFFFD]\s*ç\s*e\s*s\s*[iı\uFFFD]\s*e\s*k\s*[iı\uFFFD]/i.test(lowerText) ||
    /ek\s*no\s*[:\-\s]*([1-9]\d*)\b/i.test(lowerText) ||
    /zey[iı\uFFFD]?lname/i.test(cleanedForZeyil) || 
    /zey[iı\uFFFD]?l/i.test(cleanedForZeyil) ||
    /\b\d{8,10}\s*-\s*(?!000\b|00\b|0\b)\d{1,3}\b/.test(lowerText) ||
    lowerText.includes('tarz değişikliği') ||
    lowerText.includes('tarz degisikligi') ||
    lowerText.includes('plaka değişikliği') ||
    lowerText.includes('plaka degisikligi');

console.log("Is Zeyil with updated rules:", isZeyil);

const zeyilRegex = /zey[iı\uFFFD]?l/gi;
let match;
console.log("\nRemaining matches for zeyil in cleanedForZeyil:");
while ((match = zeyilRegex.exec(cleanedForZeyil)) !== null) {
    console.log(`- Match: ${match[0]} at index ${match.index}`);
    console.log(`  Context: ${JSON.stringify(cleanedForZeyil.substring(match.index - 30, match.index + 50))}`);
}
