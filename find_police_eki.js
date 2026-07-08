const fs = require('fs');
const path = require('path');

const text = fs.readFileSync(path.join('C:\\Users\\Cihangir\\.gemini\\antigravity-ide\\brain\\a78399d5-5418-44f5-939f-0490e96afd89\\scratch\\ankara_text.txt'), 'utf-8');
const lowerText = text.toLocaleLowerCase('tr-TR');

const rx = /p\s*o\s*l\s*[iı\uFFFD]\s*ç\s*e\s*e\s*k\s*[iı\uFFFD]/i;
const match = lowerText.match(rx);

if (match) {
    console.log("Matched text:", JSON.stringify(match[0]));
    console.log("Index:", match.index);
    console.log("Context:", JSON.stringify(lowerText.substring(match.index - 30, match.index + 50)));
} else {
    console.log("No match");
}
