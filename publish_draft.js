require('dotenv').config({ override: true });
const https = require('https');

const ghToken = process.env.GH_TOKEN;
if (!ghToken) {
    console.error('GH_TOKEN environment variable is not set!');
    process.exit(1);
}

function apiRequest(method, apiPath, data) {
    return new Promise((resolve, reject) => {
        const req = https.request({
            hostname: 'api.github.com',
            path: apiPath,
            method: method,
            headers: {
                'User-Agent': 'NodeJS-Release-Script',
                'Authorization': `token ${ghToken}`,
                'Content-Type': 'application/json'
            }
        }, res => {
            let resBody = '';
            res.on('data', chunk => resBody += chunk);
            res.on('end', () => {
                if (res.statusCode >= 200 && res.statusCode < 300) {
                    resolve(JSON.parse(resBody || '{}'));
                } else {
                    reject(new Error(`API Error: ${res.statusCode} ${resBody}`));
                }
            });
        });
        req.on('error', reject);
        if (data) {
            req.write(JSON.stringify(data));
        }
        req.end();
    });
}

async function main() {
    try {
        console.log("Fetching releases...");
        const releases = await apiRequest('GET', '/repos/Chngrzdmr/Acente-Plus-Paket-Yayini/releases');
        const draftRelease = releases.find(r => r.tag_name === 'v1.4.11' && r.draft);
        
        if (draftRelease) {
            console.log(`Found draft release for v1.4.11 (ID: ${draftRelease.id}). Publishing...`);
            const updateResult = await apiRequest('PATCH', `/repos/Chngrzdmr/Acente-Plus-Paket-Yayini/releases/${draftRelease.id}`, {
                draft: false
            });
            console.log("✅ Release published successfully!");
            console.log("Publish URL:", updateResult.html_url);
        } else {
            console.log("No draft release found for v1.4.11. Maybe it's already published or wasn't created.");
        }
    } catch (e) {
        console.error("Error publishing release:", e.message);
    }
}

main();
