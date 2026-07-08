const fs = require('fs');
const path = require('path');

const text = fs.readFileSync(path.join('C:\\Users\\Cihangir\\.gemini\\antigravity-ide\\brain\\a78399d5-5418-44f5-939f-0490e96afd89\\scratch\\ankara_text.txt'), 'utf-8');
const lowerText = text.toLocaleLowerCase('tr-TR');

const r1 = /\bkasko\s+sigorta(?:sı)?\s+poliçes[iı]\b/i.test(lowerText);
const r2 = /\bkasko\s+poliçes[iı]\b/i.test(lowerText);
const r3 = /\b(?:genişletilmiş|genisletilmis|birleşik|birlesik)\s+kasko\b/i.test(lowerText);

console.log("r1 (kasko sigorta(sı) poliçesi):", r1);
console.log("r2 (kasko poliçesi):", r2);
console.log("r3 (genişletilmiş/birleşik kasko):", r3);
console.log("Overall Kasko Title Match:", (r1 || r2 || r3));
