-- Acente Plus Kullanıcı Tablo Yapısı
-- Bu kodu PhpMyAdmin -> SQL alanına yapıştırıp çalıştırabilirsiniz.

CREATE TABLE IF NOT EXISTS `users` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `username` VARCHAR(255) NOT NULL UNIQUE COMMENT 'E-posta adresi',
  `password` VARCHAR(255) NOT NULL COMMENT 'Düz metin şifre',
  `processor_id` VARCHAR(255) DEFAULT NULL COMMENT 'Bilgisayar İşlemci (CPU) ID',
  `name_surname` VARCHAR(100) DEFAULT NULL COMMENT 'Adı Soyadı (İlk kayıttan sonra kilitlenir)',
  `phone` VARCHAR(20) DEFAULT NULL COMMENT 'Cep Telefonu (İlk kayıttan sonra kilitlenir)',
  `ada_pbs_username` VARCHAR(255) DEFAULT NULL COMMENT 'ADA PBS Kullanıcı Adı (İlk kayıttan sonra kilitlenir)',
  `ada_pbs_password` VARCHAR(255) DEFAULT NULL COMMENT 'ADA PBS Şifre (İlk kayıttan sonra kilitlenir)',
  `registration_date` TIMESTAMP DEFAULT CURRENT_TIMESTAMP COMMENT 'Kayıt Tarihi',
  `package_type` VARCHAR(50) DEFAULT 'Deneme Paketi' COMMENT 'Paket Tipi',
  `status` TINYINT DEFAULT 1 COMMENT '1 = Aktif, 0 = Engelli',
  `last_login` TIMESTAMP NULL DEFAULT NULL COMMENT 'Son Giriş Tarihi',
  `app_version` VARCHAR(20) DEFAULT NULL COMMENT 'Son girişteki program versiyonu',
  `is_online` TINYINT(1) DEFAULT 0 COMMENT '1 = Program açık, 0 = Kapalı',
  `online_at` TIMESTAMP NULL DEFAULT NULL COMMENT 'Son online görünme zamanı',
  `main_agency` VARCHAR(100) DEFAULT NULL COMMENT 'Kullanıcının seçtiği Ana Acente',
  `self_destruct` TINYINT DEFAULT 0 COMMENT '0 = Normal, 1 = İmha Bekliyor, 2 = İmha Edildi'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_turkish_ci;

-- ALTER (mevcut DB için):
-- ALTER TABLE `users`
--   ADD COLUMN `app_version` VARCHAR(20) DEFAULT NULL COMMENT 'Son girişteki program versiyonu',
--   ADD COLUMN `is_online` TINYINT(1) DEFAULT 0 COMMENT '1 = Program açık, 0 = Kapalı',
--   ADD COLUMN `online_at` TIMESTAMP NULL DEFAULT NULL COMMENT 'Son online görünme zamanı',
--   ADD COLUMN `main_agency` VARCHAR(100) DEFAULT NULL COMMENT 'Kullanıcının seçtiği Ana Acente',
--   ADD COLUMN `self_destruct` TINYINT DEFAULT 0 COMMENT '0 = Normal, 1 = İmha Bekliyor, 2 = İmha Edildi';

-- Acente bazlı proxy konfigürasyon tablosu
CREATE TABLE IF NOT EXISTS `proxy_configs` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `acente_adi` VARCHAR(100) NOT NULL COMMENT 'mainAgency değeriyle eşleşir',
  `ip` VARCHAR(50) NOT NULL COMMENT 'Proxy IP adresi',
  `port` VARCHAR(10) NOT NULL COMMENT 'Proxy port numarası',
  `proxy_password` VARCHAR(255) DEFAULT NULL COMMENT 'Proxy şifresi (varsa)',
  `assigned_count` INT DEFAULT 0 COMMENT 'Bu proxy ayarını çeken kullanıcı sayısı',
  `acente_id` INT DEFAULT NULL COMMENT 'Aynı acente alternatif proxy sıralaması',
  `is_active` TINYINT(1) DEFAULT 1 COMMENT '1 = Aktif, 0 = Pasif',
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_turkish_ci;

-- Başlangıç proxy verileri (acente adları user-settings mainAgency ile tam eşleşmeli)
INSERT INTO `proxy_configs` (`acente_adi`, `ip`, `port`, `proxy_password`, `assigned_count`, `acente_id`) VALUES
('Timurlar Sigorta (Win Grup Broker)', '81.90.177.161', '8184', NULL, 0, 1),
('Sigorta Shop (ANK Grup Broker)',     '185.195.254.66', '2356', NULL, 0, 2);

-- Ödeme Takip Sistemi Tablo Yapısı
CREATE TABLE IF NOT EXISTS `user_payments` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `user_id` INT NOT NULL COMMENT 'users.id referansı',
  `package_type` VARCHAR(50) NOT NULL COMMENT 'Satın alınan paket',
  `months` INT NOT NULL COMMENT 'Kaç aylık satın alındığı',
  `amount` DECIMAL(10, 2) NOT NULL COMMENT 'Ödeme tutarı (TL)',
  `payment_note` TEXT DEFAULT NULL COMMENT 'Ödeme notu',
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP COMMENT 'Ödeme tarihi',
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_turkish_ci;

-- Ayar yedekleme tablosu (imha öncesi son yedekler)
CREATE TABLE IF NOT EXISTS `user_backups` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `user_id` INT NOT NULL,
  `settings_data` TEXT NOT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_turkish_ci;

-- İhale Araçları Tablo Yapısı
CREATE TABLE IF NOT EXISTS `ihale_araclar` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `sasi_no` VARCHAR(50) NOT NULL UNIQUE COMMENT 'Şasi Numarası',
  `plaka` VARCHAR(20) DEFAULT NULL COMMENT 'Plaka',
  `marka_model` VARCHAR(255) DEFAULT NULL COMMENT 'Marka Model',
  `yil` INT DEFAULT NULL COMMENT 'Yıl',
  `sorgu_tarihi` TIMESTAMP DEFAULT CURRENT_TIMESTAMP COMMENT 'Sorgu Tarihi',
  `foto_yolu` VARCHAR(255) DEFAULT NULL COMMENT 'Araç Fotoğraf Yolu',
  `hasar_yolu` VARCHAR(255) DEFAULT NULL COMMENT 'SBM Hasar Kaydı Görseli Yolu',
  `muayene_yolu` VARCHAR(255) DEFAULT NULL COMMENT 'Muayene KM Görseli Yolu',
  `boya_yolu` VARCHAR(255) DEFAULT NULL COMMENT 'Boya/Değişen Şeması Görseli Yolu',
  `ekspertiz_yolu` VARCHAR(255) DEFAULT NULL COMMENT 'Ekspertiz Raporu Görseli Yolu',
  `aciklama` TEXT DEFAULT NULL COMMENT 'Araç Detay Açıklaması'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_turkish_ci;

-- Başlangıç İhale Araç Örnek Verileri
INSERT INTO `ihale_araclar` (`sasi_no`, `plaka`, `marka_model`, `yil`, `foto_yolu`, `hasar_yolu`, `muayene_yolu`, `boya_yolu`, `ekspertiz_yolu`, `aciklama`)
VALUES 
('VF33NVV838248', '33NVV83', 'CITROEN C-ELYSEE FEEL 1.5 BLUEHDI 100', 2019, 'assets/ihale-ornek/foto_1.webp', 'assets/ihale-ornek/hasar_sorgusu.png', 'assets/ihale-ornek/muayene.jpg', 'assets/ihale-ornek/hata_boya_ss.png', 'assets/ihale-ornek/ekspertiz.png', 'Arabam.com ihale platformundan satın alınan bu aracın TRAMER kayıtlarında hasar bulunmamaktadır. PTT muayene geçmişine göre kilometre doğrulanmış olup, ekspertiz raporunda kaporta-boya durumu şemada belirtildiği gibi sağ ön kapı boyalı, sağ ön çamurluk boyalı ve ön tampon boyalı olarak raporlanmıştır. Yürüyen aksam ve motor kondisyonu gayet iyi durumdadır.'),
('VF33NVV83', '33NVV83', 'CITROEN C-ELYSEE FEEL 1.5 BLUEHDI 100', 2019, 'assets/ihale-ornek/foto_1.webp', 'assets/ihale-ornek/hasar_sorgusu.png', 'assets/ihale-ornek/muayene.jpg', 'assets/ihale-ornek/hata_boya_ss.png', 'assets/ihale-ornek/ekspertiz.png', 'Arabam.com ihale platformundan satın alınan bu aracın TRAMER kayıtlarında hasar bulunmamaktadır. PTT muayene geçmişine göre kilometre doğrulanmış olup, ekspertiz raporunda kaporta-boya durumu şemada belirtildiği gibi sağ ön kapı boyalı, sağ ön çamurluk boyalı ve ön tampon boyalı olarak raporlanmıştır. Yürüyen aksam ve motor kondisyonu gayet iyi durumdadır.');


