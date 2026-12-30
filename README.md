# Erasmus+ Proje Portalı (Supabase + Render Free ile %100 Ücretsiz)

Erasmus+ projelerinde **ülkeleri**, **ortak okulları**, **öğrencileri** tanıtan ve **okulların / öğretmenlerin etkinlik girişi** yapabildiği, **Türkçe / İngilizce (TR / EN)** dil destekli web portalı.

- Veritabanı **tamamen boş** başlar; yalnızca yönetici hesabı (`admin` / `silifke1`) otomatik oluşturulur.
- **Canlı yayında**: Ücretsiz **Supabase PostgreSQL** kullanır (yüklenen fotoğraflar dahil tüm veriler kalıcıdır, ücretsiz sunucu yeniden başlasa bile asla silinmez).
- **Yerelde**: `DATABASE_URL` girilmediğinde otomatik olarak yerleşik **SQLite** ile çalışır.

---

## %100 Ücretsiz ve Kredi Kartsız Yayınlama Adımları (Supabase + Render Free)

### 1. Adım: Ücretsiz Supabase Veritabanı Oluşturma
1. [supabase.com](https://supabase.com) sitesine gidip ücretsiz hesap açın ve **New Project** diyerek bir proje oluşturun (bir veritabanı şifresi belirleyip not alın).
2. Proje açıldığında üstteki **Connect** butonuna tıklayın.
3. **ORMs / Connection String** sekmesinde **Session pooler** (IPv4 uyumlu, port `5432`) URI bağlantısını kopyalayın. Şuna benzer:
   ```
   postgresql://postgres.xxxxx:[SIFRENIZ]@aws-0-eu-central-1.pooler.supabase.com:5432/postgres
   ```
   `[SIFRENIZ]` yerine 1. adımda belirlediğiniz şifreyi yazın.
   *(Tabloları elle oluşturmanıza gerek yoktur; sunucu ilk açılışta tüm tabloları ve `admin` hesabını otomatik oluşturur. İsterseniz [supabase/schema.sql](supabase/schema.sql) dosyasını da inceleyebilirsiniz.)*

### 2. Adım: Projeyi GitHub’a Yükleme
Bu klasörü yeni bir GitHub deposuna (Repository) yükleyin:
```powershell
cd "C:\Users\LENOVO LOQ\.gemini\antigravity\scratch\erasmus-portal"
git init
git add .
git commit -m "Erasmus+ Proje Portalı"
git branch -M main
git remote add origin https://github.com/KULLANICI_ADINIZ/erasmus-portal.git
git push -u origin main
```

### 3. Adım: Render.com Free Plan ile Yayınlama (Kredi Kartsız)
1. [render.com](https://render.com) üzerinde ücretsiz hesap açın (GitHub ile giriş yapabilirsiniz).
2. **New → Blueprint** seçeneğini tıklayıp GitHub deponuzu seçin (`render.yaml` içindeki **Free** plan otomatik tanınır).
3. Ortam değişkenleri sorulduğunda **`DATABASE_URL`** alanına 1. adımda kopyaladığınız Supabase bağlantısını yapıştırın.
4. **Apply / Deploy** butonuna basın. 1–2 dakika içinde siteniz `https://erasmus-portal.onrender.com` gibi ücretsiz HTTPS adresiyle yayında olacak!

### 4. Adım (İsteğe Bağlı): Gerçek Google (Gmail) ile Öğretmen Girişi
1. [Google Cloud Console](https://console.cloud.google.com/) → **APIs & Services → Credentials → Create Credentials → OAuth Client ID (Web application)** oluşturun.
2. **Authorized JavaScript origins** bölümüne canlı site adresinizi ekleyin (ör. `https://erasmus-portal.onrender.com`).
3. Oluşan Client ID değerini Render → **Environment → `GOOGLE_CLIENT_ID`** alanına kaydedin.

### 5. Adım (İsteğe Bağlı): Supabase Storage CDN Kullanımı
Yüklenen fotoğraflar varsayılan olarak zaten Supabase PostgreSQL (`media_files` tablosu) içinde kalıcı olarak saklanır ve hiçbir ekstra ayar gerekmez. İsterseniz daha yüksek depolama (1 GB ücretsiz) için Render Environment ayarlarına `SUPABASE_URL` ve `SUPABASE_SERVICE_ROLE_KEY` ekleyerek otomatik olarak Supabase Storage kullanmasını sağlayabilirsiniz.

---

## Yönetici Girişi
- Üst menüdeki **🔒 Yönetici** butonundan giriş yapılır.
- **Kullanıcı adı:** `admin`
- **Şifre:** `silifke1`

## Yerelde Çalıştırma
```powershell
cd "C:\Users\LENOVO LOQ\.gemini\antigravity\scratch\erasmus-portal"
npm install
node server.js
```
Tarayıcıda `http://localhost:3000` adresini açın.
