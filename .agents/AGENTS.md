# Acente Plus Geliştirme Kuralları (Project Rules)

## 1. Bildirim ve Mesaj Kutuları (Notifications & Alerts)

- **KESİNLİKLE** tarayıcının varsayılan mesaj kutusu olan `alert()` fonksiyonunu doğrudan kullanmayın.
- Tüm kullanıcı bildirimleri için projenin kendi özel bildirim fonksiyonu olan `showNotification(message, type)` tercih edilmelidir.
- Bildirim tipi (`type`) duruma göre şu şekilde renklendirilmelidir:
  - `'success'` (Yeşil): Başarılı işlemler, kopyalama, kaydetme ve tamamlanan aksiyonlar.
  - `'error'` veya `'danger'` (Kırmızı): Hatalar, başarısız sorgular, çökmeler ve engeller.
  - `'warning'` (Sarı): Bekleme gerektiren durumlar, kullanıcı onayları, dikkat edilmesi gereken uyarılar.
  - `'info'` (Mavi): Genel bilgilendirmeler, durum değişiklikleri ve yönlendirmeler.
- Sistemde global olarak `window.alert` ezilmiş olsa dahi, geliştirme yaparken doğrudan `showNotification(...)` çağrıları yazılmalıdır.

## 2. Terminoloji ve İsimlendirmeler

- Projedeki PDF Poliçe Ayıklayıcı (pdf-extractor) yan uygulamasından bahsederken ve kullanıcı ile konuşurken kalıcı olarak **"PNÇ"** (Poliçe No Çıkarıcı) ismi kullanılacaktır.

## 3. "Kural Yap / Kurala Bağla" Otomatik İş Akışı

Kullanıcı *"bunu kural yap"*, *"bu özelliği kurala bağla"*, *"bu mantığı koru"* veya benzeri bir talep verdiğinde, yapay zeka **otomatik olarak** şu 3 koruma adımını sırayla uygular:

1. **`AGENTS.md` Kural Kaydı:** İlgili hassas davranışı veya mimari kararı `.agents/AGENTS.md` dosyasına kalıcı bir kural maddesi olarak ekler.
2. **Kod İçi Koruma Yorumu (Code Guard):** İlgili dosya/kod bloğunun tam üstüne `# CRITICAL / DO NOT REMOVE:` veya `// CRITICAL:` başlığıyla koruma yorumu ekler.
3. **Git Commit (Güvenlik Noktası):** Özelliğin çalışan halini ve eklenen koruma yorumlarını Git deposuna kayıt altına alır (`git add` & `git commit`).

## 4. Doğanium / PNÇ Hassas Mantık Korumaları

- `doganium.ps1`, `doganium-transfer.ps1` ve `doganium-egm-click.ps1` dosyalarındaki `editCount` (<= 40 vs > 40) ve dinamik `INSTANCE` (46 vs 5) tespit mantıkları **KESİNLİKLE** silinemez, basitleştirilemez veya UIA ile ezilemez.
- Bu betiklerde düzenleme yapılırken var olan Win32 / AutoIt / UIA fallback mantıkları bütün olarak korunmalıdır.

## 5. Değişiklik Öncesi Etki Analizi ve Risk Bildirimi (Pre-edit Impact Analysis)

- Herhangi bir kod yazılmadan veya mevcut fonksiyon/script üzerinde değişiklik yapılmadan önce, yapay zeka bu değişikliğin projedeki diğer modülleri, bağımlılıkları veya dinamik mantıkları (örneğin UI indeksleri, regex'ler, IPC kanalları) bozma riskini analiz eder.
- Eğer yapılacak değişiklik var olan çalışan bir mantığı ezme veya yan etki oluşturma riski taşıyorsa:
  1. Yapay zeka kodu değiştirmeden önce **hangi kısımların etkilenebileceğini ve riskleri** kullanıcıya kısaca özetler.
  2. Kritik mimari değişikliklerde kullanıcıdan onay alarak kodu yazar.
  3. Var olan geriye dönük uyumluluğu (backward compatibility) koruyacak yedekli (fallback) mantıklar ekler.

## 6. Win Grup "SS'i Talebe Ekle" Özelliği — Koruma Kuralları

Bu özellik 3 dosyada birden çalışır. Hiçbir parçası bağımsız değiştirilemez:

### `main.js` — IPC Handler (`wingroup-save-clipboard-image`)
- `clipboard.readImage()` ile Electron panodaki resmi okur.
- JPEG olarak sıkıştırıp (kalite 92) `app.getPath('downloads')` altına `TempSS_{timestamp}.jpg` formatında kaydeder.
- **Hem** dosya yolunu **hem** base64 içeriğini döndürür — ikisi de zorunludur.
- Handler adı `wingroup-save-clipboard-image` değiştirilmemelidir; `app-ui.js` bu adla çağırır.

### `app-ui.js` — `winGroupAttachClipboardSS()` Fonksiyonu
- URL kontrolü: yalnızca `/user/tickets/create` veya `/user/tickets/{id}` pattern'iyle eşleşen sayfalarda çalışır; başka sayfalarda `warning` bildirimi verir.
- Webview'e `executeJavaScript` ile base64 enjekte edilir; `DataTransfer` + `File` API ile `<input id="files" name="files[]">` alanına atanır.
- **Mevcut dosyalar korunur** (`fileInput.files` önceden döngüyle `DataTransfer`'e eklenir), yeni dosya üstüne eklenir.
- `showNotification()` kullanılır; `alert()` yasaktır (Kural #1).

### `index.html` — Buton (`btn-wingroup-attach-ss`)
- Buton, Win Grup toolbar'ında **Ayarlar** ile **Panel Toggle** arasında yer alır.
- `id="btn-wingroup-attach-ss"` değiştirilmemelidir; fonksiyon bu ID ile bulur ve disabled/enabled döngüsünü yönetir.

### Win Grup Webview Bağlantı Hata Yönetimi (`did-fail-load`)
- `initWinGroupWebviewEvents()` içindeki `did-fail-load` listener **kaldırılamaz**.
- `-3` (ERR_ABORTED) ve `-2` (ERR_FAILED) hataları sessiz geçilir; diğerleri "Son Hareketler" paneline Türkçe açıklamayla yazılır.
- Hata mesajı HTML içerebilir (`<strong>`, `<br>`, `&nbsp;`); `logWinGroupActivity()` bunu destekler.

## 7. Mevcut Kod Dondurma ve Değişiklik Onay Protokolü (Code Freeze & User Approval Protocol)

> [!CAUTION]
> **KRİTİK UYARI — TÜM YAPAY ZEKA / LLM MODELLERİ İÇİN ZORUNLU KURAL:**
> 
> Projede **v1.5.3** sürümü itibarıyla yazılmış olan tüm mevcut kodlar, IPC kanalları, UI bileşenleri, CSS stilleri ve PowerShell otomasyon betikleri **TAMAMEN DONDURULMUŞTUR (CODE FREEZE)**.

### Katı Kurallar ve Uygulama Adımları:

1. **Mevcut Koda Doğrudan Müdahale Yasağı:**
   - Projede var olan çalışan hiçbir fonksiyon, dosya, IPC handler, değişken, HTML yapısı veya betik **KAZARA VEYA DOĞRUDAN DEĞİŞTİRİLEMEZ, SİLİNEMEZ, REFACTOR EDİLEMEZ VEYA EZİLEMEZ.**

2. **Değişiklik Öncesi Kullanıcı Açıklaması ve Onay Şartı (ZORUNLU):**
   - Eğer gelecekteki yeni bir özelliğin eklenmesi veya bir hatanın düzeltilmesi için var olan/çalışan bir koda dokunulması **MUTLAKA GEREKİYORSA**, hangi LLM olursa olsun kodu değiştirmeden önce kullanıcıya şu 4 maddeyi sormak ve onay almak zorundadır:
     1. **NERESİ:** Değiştirilmesi gereken tam dosya yolu, fonksiyon adı ve satır aralığı.
     2. **NEDEN:** Değişikliğin teknik gerekçesi ve yapılmama durumundaki alternatifler.
     3. **RİSK:** Bu değişikliğin sistemdeki diğer bağımlılıklara ve çalışan özelliklere olası yan etkileri.
     4. **ONAY:** Kullanıcı açıkça *"Evet, onaylıyorum / değiştir"* yanıtı vermediği sürece mevcut koda **TEK BİR SATIR DAHİ MÜDAHALE EDİLEMEZ!**

3. **Ekleme Tabanlı Modüler Geliştirme (Additive Only Development):**
   - İleriki tüm geliştirmeler mevcut koda dokunmadan; **YENİ bağımsız fonksiyonlar**, **YENİ modüller** veya **YENİ ek dosyalar** oluşturularak (decoupled/additive) sisteme entegre edilmelidir.
   - Var olan geriye dönük uyumluluk (backward compatibility) %100 korunmalıdır.


