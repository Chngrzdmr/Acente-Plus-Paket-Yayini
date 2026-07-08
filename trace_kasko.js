const fs = require('fs');
const path = require('path');

const text = fs.readFileSync(path.join('C:\\Users\\Cihangir\\.gemini\\antigravity-ide\\brain\\a78399d5-5418-44f5-939f-0490e96afd89\\scratch\\ankara_text.txt'), 'utf-8');
const lowerText = text.toLocaleLowerCase('tr-TR');

const conditions = [
    'kasko sigorta poliçesi',
    'kasko sigortası poliçesi',
    'kasko poliçesi',
    'kasko poliçesı',
    'genişletilmiş kasko',
    'genisletilmis kasko',
    'birleşik kasko',
    'birlesik kasko'
];

conditions.forEach(cond => {
    console.log(`${cond}:`, lowerText.includes(cond));
});
