const fs = require('fs');
const path = require('path');

const text = fs.readFileSync(path.join('C:\\Users\\Cihangir\\.gemini\\antigravity-ide\\brain\\a78399d5-5418-44f5-939f-0490e96afd89\\scratch\\ankara_text.txt'), 'utf-8');
const lowerText = text.toLocaleLowerCase('tr-TR');

console.log("kasko sigorta poliçesi:", lowerText.includes('kasko sigorta poliçesi'));
console.log("İMM regex 1:", /ihtiyari\s+mali\s+(?:sorumluluk|mesuliyet)(?:\s+katıl[iı]m)?(?:\s+sigorta)?\s+(?:poliçes[iı]|sigortas[ıi])/i.test(lowerText));
console.log("İMM regex 2:", /\bimm\s+(?:katıl[iı]m)?(?:\s+sigorta)?\s*(?:poliçes[iı]|sigortas[ıi])/i.test(lowerText));
console.log("İMM regex 3:", /\bi\.m\.m\.\s+(?:katıl[iı]m)?(?:\s+sigorta)?\s*(?:poliçes[iı]|sigortas[ıi])/i.test(lowerText));

console.log("kasko:", lowerText.includes('kasko'));
console.log("unikasko:", lowerText.includes('unikasko'));
console.log("birleşik motorlu:", lowerText.includes('birleşik motorlu'));
console.log("motorlu kara araçları ihtiyar:", lowerText.includes('motorlu kara araçları ihtiyar'));
