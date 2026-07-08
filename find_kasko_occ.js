const fs = require('fs');
const path = require('path');

const text = fs.readFileSync(path.join('C:\\Users\\Cihangir\\.gemini\\antigravity-ide\\brain\\a78399d5-5418-44f5-939f-0490e96afd89\\scratch\\ankara_text.txt'), 'utf-8');
const lowerText = text.toLocaleLowerCase('tr-TR');

const keyword = 'kasko sigortası poliçesi';
let idx = -1;
while ((idx = lowerText.indexOf(keyword, idx + 1)) !== -1) {
    console.log(`Found at index ${idx}:`);
    console.log(`Context: ${JSON.stringify(text.substring(idx - 40, idx + 60))}`);
}
