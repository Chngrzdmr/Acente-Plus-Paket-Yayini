const fs = require('fs');
const path = require('path');

const text = fs.readFileSync(path.join('C:\\Users\\Cihangir\\.gemini\\antigravity-ide\\brain\\a78399d5-5418-44f5-939f-0490e96afd89\\scratch\\ankara_text.txt'), 'utf-8');
const lowerText = text.toLocaleLowerCase('tr-TR');

const regex1 = /ihtiyari\s+mali\s+(?:sorumluluk|mesuliyet)(?:\s+katıl[iı]m)?(?:\s+sigorta)?\s+(?:poliçes[iı]|sigortas[ıi])/i;
const regex2 = /ihtiyari\s+mali\s+mesuliyet/i;
const regex3 = /mesuliyet/i;
const regex4 = /ihtiyari\s+mali/i;

console.log("regex1 match:", regex1.test(lowerText));
console.log("regex2 match:", regex2.test(lowerText));
console.log("regex3 match:", regex3.test(lowerText));
console.log("regex4 match:", regex4.test(lowerText));

const idx = lowerText.indexOf("mesuliyet");
console.log("Context around mesuliyet:", JSON.stringify(lowerText.substring(idx - 20, idx + 50)));
