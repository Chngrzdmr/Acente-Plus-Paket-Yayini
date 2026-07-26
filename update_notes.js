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

const body = `- Neova Sigorta Trafik poliçelerinde "Önceki Poliçe No" bilgisinin asıl poliçe numarası yerine yanlışlıkla okunması engellendi.
- Potus poliçe bağlama sistemi güncellenerek, her poliçe için her zaman ilk olarak "0-0" (Zeyil 0, Yenileme 0) olasılığının öncelikli olarak sorgulanması sağlandı.
- Potus poliçe bağlama sonrasında ilk defa eklenen poliçelerin hatalı bir şekilde "Zaten Ekli" yerine doğru şekilde "BAŞARILI" olarak etiketlenmesi sağlandı.
- Quick Sigorta Hayat Sertifikası (Sertifikalı Hayat) poliçelerinde poliçe numarası algılaması düzeltildi.
- Sompo Sigorta metinsiz 15 haneli iptal zeyillerinin önek analiz yöntemiyle otomatik Sompo olarak algılanması sağlandı.
- Anadolu Sigorta Kasko Zeyil poliçeleri ve boşluklu "poliçe eki" içeren belgeler zeyil olarak doğru tespit edildi.
- Ankara Sigorta İMM esas poliçesindeki Kasko ve Zeyil yanlış algılama hataları giderildi.
- PNÇ (Poliçe No Çıkarıcı) arayüzündeki tablo kolonları optimize edilerek poliçe no giriş alanı genişletildi ve şirket adı kaydırması eklendi.`;

async function main() {
    try {
        console.log("Fetching release tag v1.4.11...");
        const release = await apiRequest('GET', '/repos/Chngrzdmr/Acente-Plus-Paket-Yayini/releases/tags/v1.4.11');
        if (release && release.id) {
            console.log(`Found release ID ${release.id}. Updating body...`);
            await apiRequest('PATCH', `/repos/Chngrzdmr/Acente-Plus-Paket-Yayini/releases/${release.id}`, {
                body: body
            });
            console.log("✅ Release notes updated successfully!");
        }
    } catch (e) {
        console.error("Error:", e.message);
    }
}

main();
