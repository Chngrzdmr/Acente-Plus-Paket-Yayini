const fs = require('fs');
const path = require('path');

const text = fs.readFileSync(path.join('C:\\Users\\Cihangir\\.gemini\\antigravity-ide\\brain\\a78399d5-5418-44f5-939f-0490e96afd89\\scratch\\ankara_text.txt'), 'utf-8');
const lowerText = text.toLocaleLowerCase('tr-TR');

const rx1 = /p\s*o\s*l\s*[iı\uFFFD]\s*ç\s*e\s*e\s*k\s*[iı\uFFFD]\b/i;
const rx2 = /p\s*o\s*l\s*[iı\uFFFD]\s*ç\s*e\s*s\s*[iı\uFFFD]\s*e\s*k\s*[iı\uFFFD]\b/i;

console.log("police eki regex 1 with boundary:", rx1.test(lowerText));
console.log("police eki regex 2 with boundary:", rx2.test(lowerText));
