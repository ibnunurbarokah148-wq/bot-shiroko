# Bot Shiroko (Sunaookami Shiroko WhatsApp Multi-Device Assistant)

Bot WhatsApp pintar berbasis **Node.js** dan **Baileys** dengan kepribadian karakter **Sunaookami Shiroko** (*Blue Archive*). Dirancang dengan arsitektur *multi-provider AI engine*, *All-in-One Media Downloader*, *Viral Sticker & Creative Studio*, integrasi sistem akademik kampus (SPADA / LMS & Supervisi Magang), *Voice/Music Call AI* interaktif, *Waifu Relationship System*, 13+ Mini Games & Leveling, hingga *Minecraft Bot Controller* dalam satu ekosistem terpadu.

> **Prefix Command Default:** Menggunakan tanda koma **`,`** (contoh: `,menu`, `,help`, `,dl`, `,qc`, `,brat`). Bot juga merespons sapaan natural seperti *"halo shiroko"* atau pesan teks biasa (chat AI langsung).

---

## ✨ Update Terbaru (Major Feature & Stability Release)

Berikut adalah pembaruan besar yang baru saja diimplementasikan dan diperbaiki:

1. **Migrasi Prefix ke Koma (`,`)**: Seluruh command kini menggunakan prefix `,` yang lebih ergonomis di keyboard HP maupun PC.
2. **All-in-One (AIO) Media Downloader**:
   - **Auto-Detect Link** (`,dl` / `,aio`) untuk mengunduh otomatis dari TikTok, Instagram, YouTube, Twitter/X, Facebook, dan CapCut.
   - **TikTok Downloader** (`,tiktok` / `,tt`) mendukung video *no-watermark* dan *slideshow* foto via TikWM.
   - **YouTube Video & Audio** (`,ytmp4`, `,ytmp3`, `,play`) dengan *multi-fallback converter* + `yt-dlp`.
   - **Instagram, Twitter/X, Facebook, Pinterest, CapCut, Google Drive, MediaFire** dengan *scraper* dan *fallback* API berlapis.
3. **Sticker & Creative Viral Studio**:
   - **Quote Chat (`,qc`)**: Pembuat stiker balon chat ala Telegram/WA dengan **45+ pilihan warna** (contoh: `,qc pink halo sensei`) dan deteksi foto profil otomatis.
   - **Brat Generator Statis & Video Animasi (`,brat`, `,bratvid`, `,bratgreen`)**: Mendukung stiker teks Brat charli xcx statis, animasi teks berjalan (*animated WebP*), serta *local SVG fallback* anti-down.
   - **EmojiMix Kitchen (`,emojimix` / `,emix`)**: Menggabungkan 2 emoji menjadi 1 stiker unik langsung via *Google Emoji Kitchen CDN* (contoh: `,emix 😂+🔥`).
   - **Sticker to Video/Image (`,tovideo` / `,tovid` / `,toimg`)**: Mengubah stiker gerak (*animated WebP*) menjadi video `.mp4` (via `sharp` + `ffmpeg`) atau stiker statis menjadi `.png`.
   - **Telegram Sticker Importer (`,telestick`)**: Mengunduh satu pak stiker Telegram menjadi stiker WhatsApp.
4. **WhatsApp Utility & OSINT Tools**:
   - **Read View Once (`,rvo`)**: Membuka foto, video, atau voice note * sekali lihat (View Once)* secara instan.
   - **Multi-Host Media Uploader (`,tourl`)**: Mengubah foto/video/dokumen menjadi link publik via *Catbox.moe*, *Qu.ax*, dan *Litterbox*.
   - **Web Screenshot (`,ssweb`)**: Mengambil tangkapan layar website mode Desktop maupun HP (`--mobile`).
   - **TempMail Generator & Inbox (`,tempmail`)**: Membuat email sementara instan (`temp-mail.io`) dengan memori sesi otomatis & pembaca kotak masuk OTP/pesan.
   - **Music Recognizer (`,whatmusic` / `,shazam`)**: Mendeteksi judul lagu dari potongan audio/video (AudD + AI Audio Analysis fallback).
5. **Blue Archive & Anime Intelligence**:
   - **SchaleDB Character Info (`,bachar` / `,schale`)**: Database lengkap murid *Blue Archive* langsung dari SchaleDB resmi (stats, senjata, *school*, *role*, *mystic*, dan potret karakter).
   - **WhatAnime Scene Finder (`,whatanime` / `,animeapaini`)**: Mencari judul anime, episode, dan *timestamp* dari tangkapan layar adegan anime (`trace.moe` + fallback checker).
   - **Anime & Manga Info (`,anime`, `,manga`, `,waifu`, `,neko`)**.
6. **Akademik & Produktivitas Kampus**:
   - **Cek Data PDDIKTI (`,pddikti`)**: Pencarian profil Mahasiswa, Dosen, dan Perguruan Tinggi seluruh Indonesia.
   - **AI Text Humanizer (`,humanize`)**: Mengubah tulisan kaku/terdeteksi AI menjadi bahasa manusia natural.
   - **Nulis Buku Otomatis (`,nulis`)**: Mengubah teks ketikan menjadi foto tulisan tangan di atas kertas buku tulis.
7. **13+ Mini Games, XP/Leveling, Reminder & Moderasi Grup**:
   - Penambahan game interaktif (`,susunkata`, `,asahotak`, `,siapakahaku`, `,tekateki`, `,math`, `,caklontong`, `,suit`, `,slot`, `,tod` Truth or Dare, `,family100`, `,tebakkata`, `,tebakgambar`, `,bom`).
   - Sistem **Leveling & XP** otomatis tiap mengobrol (`,level`, `,rank`, `,leaderboard`).
   - Sistem **Reminder & Todo List** pribadi (`,ingatkan 10m Matikan kompor`, `,todo`).
   - **Anti-Judol & Anti-Phishing Otomatis (`,antijudol`)** untuk grup WhatsApp serta **Info Gempa BMKG Real-Time (`,gempa`)** beserta peta guncangan (*shakemap*).

---

## 📋 Daftar Lengkap Fitur Bot Shiroko

### 1. 🧠 Multi-Provider AI Engine & Vision
- **Smart Auto-Routing & Fallback**: Mendukung **Groq** (`llama-3.3-70b`), **Google Gemini**, **OpenRouter**, **DeepSeek**, **Together AI**, **Mistral**, **Cohere**, **xAI (Grok)**, dan **Z.ai**.
- **AI Multimodal & Vision**: Kirim foto/stiker untuk dianalisis, dibaca teksnya (OCR), atau dikomentari oleh Shiroko.
- **Voice Note Recognition (STT & TTS)**: Kirim *Voice Note* ke bot, Shiroko akan mentranskripsi suara dan membalas dengan teks atau suara anime Jepang (Voicevox TTS).
- **Web Search Real-Time**: Terintegrasi dengan **Tavily Search API** dan **Google Custom Search** untuk informasi berita/fakta terkini.
- **Per-User Chat Memory**: Menyimpan riwayat konteks obrolan per pengguna (SQLite) dan merangkum memori jangka panjang secara otomatis.

### 2. 📥 All-in-One (AIO) Media Downloader
- `,dl <url>` / `,aio <url>` — Auto-detect link sosial media & unduh otomatis.
- `,tiktok <url>` / `,tt <url>` — Unduh video TikTok tanpa watermark & album slide foto.
- `,ig <url>` / `,igdl <url>` — Unduh Reels, Post, dan Story Instagram.
- `,ytmp4 <url>` & `,ytmp3 <url>` — Unduh video MP4 atau audio MP3 dari YouTube.
- `,play <judul lagu>` — Cari dan putar lagu langsung dari YouTube.
- `,fb <url>` — Unduh video Facebook HD/SD.
- `,tw <url>` / `,twitter <url>` — Unduh video/foto dari X (Twitter).
- `,pin <kata kunci / url>` — Cari gambar atau unduh video/foto dari Pinterest.
- `,capcut <url>` — Unduh template video CapCut tanpa watermark.
- `,gdrive <url>` & `,mediafire <url>` — Unduh file langsung dari Google Drive & MediaFire.

### 3. 🎨 Sticker & Creative Viral Studio
- `,s` / `,stiker` — Ubah foto, GIF, atau video pendek menjadi stiker WhatsApp.
- `,qc [warna] <teks>` — Buat stiker *Quote Chat* (mendukung 45+ warna & reply pesan orang lain).
- `,brat <teks>` & `,bratgreen <teks>` — Buat stiker teks ala album *Brat* (putih & hijau neon).
- `,bratvid <teks>` — Buat stiker animasi video teks *Brat* berjalan.
- `,emojimix 😂+🔥` / `,emix` — Gabungkan dua emoji menjadi satu stiker baru.
- `,smeme <atas>|<bawah>` — Buat stiker meme dengan teks atas dan bawah dari foto/stiker.
- `,tovideo` / `,tovid` — Ubah stiker bergerak (animated WebP) menjadi video MP4.
- `,toimg` — Ubah stiker menjadi gambar PNG.
- `,telestick <url>` — Import seluruh paket stiker dari link Telegram ke WhatsApp.
- `,aiimg <prompt>` — Generate gambar ilustrasi AI dari deskripsi teks.

### 4. 🛠️ WhatsApp Utility & Productivity Tools
- `,rvo` — Buka pesan *View Once* (sekali lihat) untuk foto, video, dan audio.
- `,tourl` — Upload media (foto/video/file) menjadi URL publik permanen/semi-permanen.
- `,ssweb <url> [--mobile]` — Ambil screenshot halaman website secara penuh.
- `,tempmail` & `,tempmail inbox` — Buat email sementara & cek pesan/kode OTP masuk.
- `,whatmusic` / `,shazam` — Identifikasi judul lagu dan penyanyi dari potongan audio/video.
- `,tr <kode_bahasa> <teks>` — Terjemahkan bahasa secara instan.
- `,kbbi <kata>` — Cek arti kata di Kamus Besar Bahasa Indonesia.
- `,ocr` — Ekstrak tulisan dari gambar/foto secara akurat.
- `,qr <teks/link>` — Buat kode QR dari teks atau tautan.
- `,remini` / `,hd` — Perjelas dan tingkatkan resolusi foto buram.
- `,removebg` / `,nobg` — Hapus latar belakang foto secara otomatis.
- `,fetch <url>` — Inspeksi *response* HTTP / JSON / halaman dari sebuah URL.

### 5. 🎓 Akademik, Kampus (LMS SPADA) & Supervisi Magang
- `,akademik <pertanyaan>` — Asisten pengerjaan tugas kuliah, rangkuman jurnal, dan penjelasan materi.
- `,pddikti <nama/nim>` — Cari data mahasiswa, dosen, atau kampus terdaftar di PDDIKTI.
- `,humanize <teks>` — Parafrase & humanisasi teks AI agar lolos deteksi AI detector.
- `,nulis <teks>` — Konversi teks menjadi foto tulisan tangan di buku tulis.
- `,dokumen` / `,buatpdf` / `,buatword` / `,buatppt` — Buat file laporan `.pdf`, `.docx`, atau presentasi `.pptx` otomatis.
- `,lms` / `,spada` — Cek tugas aktif, jadwal kuis, dan pantau pengumuman dari LMS kampus (Moodle/SPADA).
- `,supervisi` — Automasi pengisian logbook/laporan supervisi magang lengkap dengan titik koordinat GPS dan dokumentasi.

### 6. 🌸 Blue Archive, Anime Intel & Waifu Companion
- `,bachar <nama>` / `,schale <nama>` — Lihat profil lengkap murid Blue Archive dari SchaleDB.
- `,whatanime` / `,animeapaini` — Cari judul anime dan menit adegan dari potongan gambar.
- `,anime <judul>` & `,manga <judul>` — Cari sinopsis, rating, dan info anime/manga dari MyAnimeList.
- `,waifu` & `,neko` — Kirim gambar ilustrasi karakter anime acak berkualitas tinggi.
- `,status` / `,afeksi` — Cek status hubungan (*Affection Points* & *Mood*) dengan Shiroko.
- `,kencan` & `,gift` — Ajak Shiroko berkencan virtual atau berikan hadiah item untuk menaikkan level afeksi.

### 7. 📞 Interactive Voice Call AI & Music Call
- `,callme` — Minta Shiroko menelepon nomor WhatsApp-mu dan mengobrol langsung lewat suara (via WebRTC Bridge + Whisper STT + AI TTS).
- `,callmusic <judul lagu>` — Minta Shiroko meneleponmu dan memutarkan lagu pilihanmu langsung di dalam panggilan suara WhatsApp.

### 8. 🎮 13+ Mini Games, XP Leveling & Ekonomi
- **Kuis & Teka-Teki**: `,family100`, `,tebakkata`, `,tebakgambar`, `,susunkata`, `,asahotak`, `,siapakahaku`, `,tekateki`, `,caklontong`, `,math`.
- **Arcade & Party**: `,bom` (Ranjau angka), `,suit` (Batu-Gunting-Kertas), `,slot`, `,tod` (Truth or Dare).
- **Progression & Sosial**: `,level` / `,rank`, `,leaderboard` (Top XP & Koin), `,profile`, `,daily` (Klaim hadiah harian).
- **Reminder & Catatan**: `,ingatkan <waktu> <pesan>` (contoh: `,ingatkan 30m Rapat kelompok`) dan `,todo`.

### 9. 🛡️ Moderasi Grup, Anti-Judol & Info Bencana
- `,antijudol <on/off/kick/remove>` — Filter otomatis penghapus pesan promosi situs judi online & link phishing di grup.
- `,antilink`, `,antitoxic`, `,antispam` — Proteksi grup dari spammer dan tautan liar.
- `,kick`, `,add`, `,promote`, `,demote`, `,tagall`, `,hidetag`, `,grup <buka/tutup>`.
- `,gempa` / `,bmkg` — Informasi gempa bumi terkini langsung dari BMKG lengkap dengan peta *shakemap*.

### 10. 💳 Sistem VIP, Topup QRIS, Jadibot & Minecraft Controller
- **Ekonomi & VIP**: `,topup`, `,beli`, `,transfer` — Pembayaran otomatis terintegrasi **Pakasir QRIS** untuk upgrade VIP atau beli limit.
- **Jadibot (Multi-Tenant)**: `,jadibot` — Sewa atau jadikan nomor WhatsApp lain sebagai cabang bot aktif.
- **Minecraft Bot Controller**: `,mc start`, `,mc stop`, `,mc status`, `,mc cmd <perintah>` — Kendalikan bot *Mineflayer* di server Minecraft langsung dari WhatsApp.
- **Web Dashboard & Auto-Backup**: Panel pemantauan web (`localhost:3000`) dan pencadangan database SQLite otomatis.

---

## 🛠️ Persyaratan Sistem (Prerequisites)

Sebelum menginstal, pastikan perangkat Anda memiliki:
- **Node.js** versi **20.x LTS** atau lebih baru (disarankan v20 atau v22).
- **Git** untuk mengunduh repositori.
- **FFmpeg** (opsional di PC karena sudah ada `ffmpeg-static`, namun **wajib diinstal di Termux/Linux** untuk pemrosesan audio/video yang optimal).
- Minimal **1 API Key AI** (disarankan **Groq API Key** atau **Google Gemini API Key** — keduanya **GRATIS**).

---

## 📱 1. Cara Instalasi di Termux (Android)

Jalankan perintah berikut secara berurutan di aplikasi **Termux** (unduh Termux versi terbaru dari **F-Droid**, bukan Play Store lama):

### Langkah 1: Update Paket & Instal Dependensi Sistem
```bash
pkg update && pkg upgrade -y
pkg install git nodejs-lts ffmpeg python make clang pkg-config libwebp -y
```

### Langkah 2: Clone Repositori & Masuk ke Folder Project
```bash
git clone https://github.com/ibnunurbarokah148-wq/bot-shiroko.git
cd bot-shiroko
```

### Langkah 3: Instal Node Modules
> Karena beberapa modul native (seperti `better-sqlite3` atau `sharp`) membutuhkan kompilasi di arsitektur ARM Android, gunakan perintah berikut:
```bash
npm install --no-audit --no-fund
```

### Langkah 4: Konfigurasi File `.env`
Salin template konfigurasi `.env.example` menjadi `.env`, lalu edit menggunakan `nano`:
```bash
cp .env.example .env
nano .env
```
Isi minimal variabel berikut di dalam `.env`:
- `OWNER_NUMBER=628xxxxxxxxxx` (Nomor WA kamu dengan awalan `62`)
- `GROQ_API_KEY=gsk_xxxx` (Dapatkan gratis di [console.groq.com](https://console.groq.com))
- `GEMINI_API_KEY=AIzaSyxxxx` (Dapatkan gratis di [aistudio.google.com](https://aistudio.google.com))

Simpan di `nano` dengan menekan `CTRL + X`, ketik `Y`, lalu tekan `Enter`.

### Langkah 5: Jalankan Bot & Tautkan WhatsApp
```bash
npm start
```
- Pilih metode login (**Scan QR Code** atau **Pairing Code**).
- Buka WhatsApp di HP -> **Perangkat Tertaut (Linked Devices)** -> **Tautkan Perangkat**.
- Agar bot tetap berjalan di latar belakang Termux, aktifkan *Acquire Wakelock* di notifikasi Termux atau jalankan dengan `pm2`:
  ```bash
  npm install -g pm2
  pm2 start index.js --name shiroko
  pm2 logs shiroko
  ```

---

## 💻 2. Cara Instalasi di Windows (PC / Laptop / RDP)

### Langkah 1: Instal Software Pendukung
1. Unduh dan instal **[Node.js v20 LTS](https://nodejs.org/)** (centang opsi *"Automatically install the necessary tools"* jika ingin mengompilasi modul native dengan lancar).
2. Unduh dan instal **[Git for Windows](https://git-scm.com/download/win)**.

### Langkah 2: Clone Repositori & Instal Dependensi
Buka **PowerShell** atau **Command Prompt (CMD)**, lalu jalankan:
```powershell
git clone https://github.com/ibnunurbarokah148-wq/bot-shiroko.git
cd bot-shiroko
npm install
```

### Langkah 3: Konfigurasi File `.env`
Salin file `.env.example` menjadi `.env`:
```powershell
copy .env.example .env
notepad .env
```
Isi minimal `OWNER_NUMBER` serta `GROQ_API_KEY` atau `GEMINI_API_KEY` di Notepad, lalu tekan `CTRL + S` untuk menyimpan.

### Langkah 4: Jalankan Bot
```powershell
npm start
```
Scan QR Code yang tampil di terminal menggunakan WhatsApp kamu. Kamu juga bisa membuka Web Dashboard lokal di browser melalui alamat `http://localhost:3000`.

---

## 🐧 3. Cara Instalasi di Linux (Ubuntu / Debian / VPS)

Cocok untuk dijalankan 24 jam nonstop di **VPS Ubuntu 20.04 / 22.04 / 24.04** atau **Debian 11 / 12**:

### Langkah 1: Update Server & Instal Paket Sistem
```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl git ffmpeg build-essential python3 libvips-dev
```

### Langkah 2: Instal Node.js v20 LTS (via NodeSource)
```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
node -v && npm -v
```

### Langkah 3: Clone Repositori & Instal Dependensi
```bash
git clone https://github.com/ibnunurbarokah148-wq/bot-shiroko.git
cd bot-shiroko
npm install
```

### Langkah 4: Konfigurasi Environment (`.env`)
```bash
cp .env.example .env
nano .env
```
Lengkapi `OWNER_NUMBER`, `GROQ_API_KEY`, `GEMINI_API_KEY`, dan konfigurasi opsional lainnya, lalu simpan (`CTRL + X` -> `Y` -> `Enter`).

### Langkah 5: Jalankan dengan PM2 (Background 24/7 + Auto-Restart)
Untuk penggunaan pertama kali, jalankan `npm start` terlebih dahulu agar mudah melakukan scan QR / Pairing Code:
```bash
npm start
```
Setelah tertulis **Connected / Terhubung**, tekan `CTRL + C` lalu jalankan menggunakan **PM2** agar online 24 jam:
```bash
sudo npm install -g pm2
pm2 start ecosystem.config.js
pm2 save
pm2 startup
```
Untuk memantau log aktivitas bot:
```bash
pm2 logs
```

---

## 🧪 Pengujian Fitur (Testing)

Sebelum menjalankan bot di produksi, kamu dapat memvalidasi seluruh modul dan fitur menggunakan skrip pengujian bawaan:
```bash
# Smoke test arsitektur & core engine
node tests/smoke.test.js

# Unit & integration test seluruh fitur baru
node tests/features.test.js
```

---

## 📁 Struktur Direktori Utama

```text
Bot-Shiroko/
├── commands/           # Modul command per kategori (downloader, sticker, tools, games, anime, akademik, dll)
├── config/             # Konfigurasi sistem, persona Shiroko, dan konstanta
├── core/               # Core engine, plugin loader, state & database manager
├── handlers/           # Router pesan masuk, event grup, dan middleware
├── lib/                # Pustaka utilitas (EXIF stiker, AI router, media converter, helper)
├── services/           # Layanan bisnis & integrasi eksternal (Downloader, Group, LMS, BMKG, dll)
├── tests/              # Suite pengujian otomatis (smoke.test.js & features.test.js)
├── web/                # Antarmuka Web Dashboard & API monitoring
├── index.js            # Entry point utama aplikasi & proses watchdog
└── .env.example        # Template konfigurasi environment
```

---

## ⚠️ Catatan Keamanan
- **Jangan pernah** membagikan atau mengunggah file `.env` dan folder `auth_session/` ke publik atau GitHub.
- Gunakan akun/nomor WhatsApp khusus bot untuk menghindari pembatasan spam dari pihak WhatsApp apabila digunakan di banyak grup bervolume tinggi.
