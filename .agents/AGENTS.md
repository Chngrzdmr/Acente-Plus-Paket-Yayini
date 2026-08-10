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


