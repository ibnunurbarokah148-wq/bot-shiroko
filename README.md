# Bot Shiroko (Sunaookami Shiroko WhatsApp & Discord Multi-Device Assistant)

Bot WhatsApp berbasis **Node.js** dan **Baileys** (disertai integrasi **Discord** pada [`bot-dc.js`](bot-dc.js)) dengan kepribadian karakter **Sunaookami Shiroko** (*Blue Archive*). Dirancang dengan arsitektur *multi-provider AI engine*, *All-in-One Media Downloader*, *Viral Sticker & Creative Studio*, sistem akademik & ujian LMS, *Supervisi Magang*, *Voice/Music Call AI* interaktif, *Waifu Roleplay Companion*, **3-Gateway Anime Art Discovery** (*Pixiv / Zerochan / Danbooru*), 13+ Mini Games & Leveling, hingga *Minecraft Bot Controller* dalam satu ekosistem terpadu.

> **Prefix Command Default:**
> - **WhatsApp:** tanda koma **`,`** (contoh: `,menu`, `,dl`, `,qc`, `,waifu shiroko`). Bot juga merespons sapaan natural seperti *"halo shiroko"* atau pesan teks biasa (chat AI langsung).
> - **Discord (`bot-dc.js`):** tetap mempertahankan tanda seru **`!`** (contoh: `!waifu shiroko`, `!next`, `!gacha`, `!gambar`).

---

## ✨ Update Terbaru (Major Feature & Stability Release)

Berikut adalah pembaruan besar yang telah diimplementasikan:

1. **Multi-Gateway Anime Visual & Tag Discovery (`,waifu` WA & `!waifu` Discord)**:
   - Saat menjalankan `,waifu <karakter>` (WA) atau `!waifu <karakter>` (Discord), pengguna memilih salah satu dari 3 gateway: **Pixiv**, **Zerochan**, atau **Danbooru**.
   - Bot terlebih dahulu melakukan pencarian daftar tag/karakter (Pixiv mendukung tag Jepang + prioritas artwork `100users入り` / bookmark populer; Zerochan list karakter/kostum; Danbooru tag terurut berdasarkan `post_count`).
   - Pengguna cukup membalas nomor urut tag yang diinginkan, lalu dapat menekan/mengetik `,next` (WA) atau **`Next ⏭️` / `!next`** (Discord) untuk melanjutkan pencarian gambar berikutnya.
2. **All-in-One (AIO) Media Downloader**:
   - **Auto-Detect Link** (`,dl` / `,aio`) untuk mengunduh otomatis dari TikTok, Instagram, YouTube, Twitter/X, Facebook, dan CapCut.
   - **TikTok Downloader Interaktif** (`,tiktok` / `,tt`) berbagi backend `services/downloader.service.js` yang sama dengan `,dl`, dengan menu interaktif pilih kirim album foto, audio MP3, atau konversi thumbnail menjadi stiker.
   - **YouTube Video & Audio** (`,ytmp4`, `,ytmp3`) dengan *multi-fallback converter* + `yt-dlp`.
   - **Instagram, Twitter/X, Facebook, Pinterest, CapCut, Spotify, MediaFire** dengan *scraper* dan *fallback* API berlapis.
3. **Sticker & Creative Viral Studio**:
   - **Quote Chat (`,qc`)**: Pembuat stiker balon chat ala Telegram/WA dengan pilihan warna dan deteksi foto profil otomatis.
   - **Brat Generator Statis & Video Animasi (`,brat`, `,bratvid`, `,bratgreen`)**: Mendukung stiker teks Brat statis, animasi teks berjalan (*animated WebP*), serta *local SVG fallback* anti-down.
   - **EmojiMix Kitchen (`,emojimix` / `,emix`)**: Menggabungkan 2 emoji menjadi 1 stiker unik langsung via *Google Emoji Kitchen CDN* (contoh: `,emix 😂+🔥`).
   - **Sticker to Video/Image (`,tovideo` / `,tovid` / `,toimg`)**: Mengubah stiker gerak (*animated WebP*) menjadi video `.mp4` (via `sharp` + `ffmpeg`) atau stiker statis menjadi `.png`.
   - **Telegram Sticker Importer (`,telestick`)**: Mengunduh satu pak stiker Telegram menjadi stiker WhatsApp.
4. **WhatsApp Utility & OSINT Tools**:
   - **Read View Once (`,rvo`)**: Membuka foto, video, atau voice note *sekali lihat (View Once)* secara instan.
   - **Multi-Host Media Uploader (`,tourl`)**: Mengubah foto/video/dokumen menjadi link publik via *Catbox.moe*, *Qu.ax*, dan *Litterbox*.
   - **Web Screenshot (`,ssweb`)**: Mengambil tangkapan layar website mode Desktop maupun HP (`--mobile`).
   - **TempMail Generator & Inbox (`,tempmail`)**: Membuat email sementara instan dengan pembaca kotak masuk OTP/pesan.
   - **Music Recognizer (`,whatmusic` / `,shazam`)**: Mendeteksi judul lagu dari potongan audio/video.
5. **Blue Archive & Anime Intelligence**:
   - **SchaleDB Character Info (`,bachar` / `,schale`)**: Database murid *Blue Archive* langsung dari SchaleDB (stats, senjata, *school*, *role*, *mystic*, dan potret karakter).
   - **WhatAnime Scene Finder (`,whatanime` / `,animeapaini`)**: Mencari judul anime, episode, dan *timestamp* dari tangkapan layar adegan anime (`trace.moe`).
6. **Akademik & Produktivitas Kampus**:
   - **Cek Data PDDIKTI (`,pddikti`)**: Pencarian profil Mahasiswa, Dosen, dan Perguruan Tinggi seluruh Indonesia.
   - **AI Text Humanizer (`,humanize`)** & **Nulis Buku Otomatis (`,nulis`)**.
   - **Asisten Riset & Parafrase**: `,karyailmiah`, `,jurnal`, `,para`, `,ringkas`, `,ide`.
7. **13+ Mini Games, XP/Leveling, Reminder/Todo & Moderasi Grup**:
   - **Game Kuis & Hiburan**: `,game`, `,caklontong`, `,family100`, `,tebakgambar`, `,tebaklagu`, `,tebaklirik`, `,tebakkata`, `,siapakahaku`, `,asahotak`, `,susunkata`, `,tekateki`, `,tebakhewan`, `,tebakfilm`, `,tebaktebakan`, `,tod` (*Truth or Dare*), dan `,bucin` / `,gombal`.
   - **Leveling, Reminder & Todo**: `,level`, `,top`, `,daily`, `,remind` / `,ingatkan`, dan `,todo` (dengan alias kompatibilitas `,tugas`, `,list_tugas`, `,simpan_tugas`, `,hapus_tugas` yang datanya otomatis dimigrasikan ke SQLite `user_todos`).
   - **Anti-Judol, Anti-Link, Anti-Spam (`,antijudol`, `,antilink`, `,antispam`)** serta **Info Gempa BMKG Real-Time (`,gempa`)**.

---

## 📋 Daftar Lengkap Fitur Bot Shiroko

### 1. 🧠 Multi-Provider AI Engine & Roleplay Persona
- **Smart Auto-Routing & Fallback**: Mendukung **Groq**, **Google Gemini**, **OpenRouter**, **DeepSeek**, **Together AI**, **Mistral**, **Cohere**, **xAI (Grok)**, **Z.ai**, dan **OpenAI**.
- **AI Multimodal & Vision**: Kirim foto/stiker untuk dianalisis atau dikomentari oleh Shiroko.
- **Voice Note Recognition (STT & TTS)**: Kirim *Voice Note* ke bot, atau gunakan `,dengar` / `,transkrip` untuk transkripsi audio dan `,tts` / `,suara` untuk suara AI.
- **Persona & Memori**: `,aimode`, `,peran` / `,profesi`, `,mood` / `,resetmood`, `,mybini` / `,bini` / `,gantiwaifu`, `,waifustatus`, `,stopwaifu`, `,lupa` (hapus memori obrolan).

### 2. 📥 All-in-One (AIO) Media Downloader
- `,dl <url>` / `,aio <url>` — Auto-detect link sosial media & unduh langsung.
- `,tiktok <url>` / `,tt <url>` — Mode interaktif TikTok (video no-watermark, slide album foto/stiker, & audio MP3).
- `,ig <url>` / `,igdl <url>` / `,reels <url>` — Unduh Reels, Post, dan Story Instagram.
- `,ytmp4 <url>` & `,ytmp3 <url>` — Unduh video MP4 atau audio MP3 dari YouTube.
- `,fb <url>` — Unduh video Facebook HD/SD.
- `,tw <url>` / `,twitter <url>` / `,x <url>` — Unduh video/foto dari X (Twitter).
- `,pin <kata kunci / url>` — Cari gambar atau unduh video/foto dari Pinterest.
- `,capcut <url>` — Unduh template video CapCut tanpa watermark.
- `,spotify <url / judul>` — Cari/unduh lagu Spotify.
- `,mediafire <url>` — Unduh file dari MediaFire.

### 3. 🎨 Sticker, Image Gen & Creative Viral Studio
- `,stiker` — Ubah foto, GIF, atau video pendek menjadi stiker WhatsApp.
- `,qc [warna] <teks>` — Buat stiker *Quote Chat* (reply pesan orang lain atau teks langsung).
- `,brat <teks>` & `,bratgreen <teks>` — Buat stiker teks ala album *Brat* (putih & hijau neon).
- `,bratvid <teks>` — Buat stiker animasi video teks *Brat* berjalan.
- `,emojimix 😂+🔥` / `,emix` — Gabungkan dua emoji menjadi satu stiker baru.
- `,meme <atas|bawah>` — Buat gambar/stiker meme dengan teks atas dan bawah dari foto.
- `,wm <author|pack>` — Ubah watermark/EXIF pack stiker.
- `,tovideo` / `,tovid` — Ubah stiker bergerak (animated WebP) menjadi video MP4.
- `,toimg` — Ubah stiker menjadi gambar PNG.
- `,telestick <url>` — Import seluruh paket stiker dari link Telegram ke WhatsApp.
- `,gambar <prompt>` — Generate gambar AI via multi-provider (Arisu / ComfyUI, Pollinations, SubNP, PixAI).
- `,pixai`, `,buatpixai`, `,cekpixai`, `,setpixai` — Render ilustrasi PixAI dan pengelolaan token akun.
- `,hd` — Tingkatkan resolusi & kejernihan foto (*upscale* AI).

### 4. 🛠️ WhatsApp Utility & Productivity Tools
- `,rvo` — Buka pesan *View Once* (sekali lihat) untuk foto, video, dan audio.
- `,tourl` — Upload media (foto/video/file) menjadi URL publik (*Catbox*, *Qu.ax*, *Litterbox*).
- `,ssweb <url> [--mobile]` — Ambil screenshot halaman website secara penuh.
- `,tempmail` — Buat email sementara & cek pesan/kode OTP masuk.
- `,whatmusic` / `,shazam` — Identifikasi judul lagu dan penyanyi dari potongan audio/video.
- `,pdf2jpg` — Konversi halaman file PDF menjadi gambar JPG.
- `,kepo` / `,snipe` — Pantau pesan yang dihapus/diedit di grup (VIP).
- `,jadwal`, `,afk`, `,afklist`, `,back`, `,ping`, `,limit`, `,cekid`, `,menu`.

### 5. 🎓 Akademik, Kampus, Ujian & Supervisi Magang
- `,karyailmiah`, `,jurnal`, `,para`, `,ringkas`, `,ide` — Asisten pengerjaan tugas kuliah, rangkuman jurnal, dan parafrase.
- `,pddikti <nama/nim>` — Cari data mahasiswa, dosen, atau kampus terdaftar di PDDIKTI.
- `,humanize <teks>` — Parafrase & humanisasi teks AI agar lebih natural.
- `,nulis <teks>` — Konversi teks menjadi foto tulisan tangan di kertas folio.
- `,reg_guru`, `,reg_siswa`, `,submit_reg`, `,tambah_soal`, `,list_soal`, `,hapus_soal`, `,ujian`, `,resign` — Sistem pendaftaran role dan ujian soal kampus.
- `,daftar_anggota`, `,daftar_tugas`, `,tambah_panitia`, `,cabut_divisi`, `,tambah_tugas`, `,selesai_tugas` — Koordinasi divisi & tugas panitia.
- `,supervisi`, `,ceknilai`, `,podcast` — Pendampingan & evaluasi supervisi magang.

### 6. 🌸 Blue Archive, Anime Discovery & Discord Parity
- `,bachar <nama>` / `,schale <nama>` — Lihat profil lengkap murid Blue Archive dari SchaleDB.
- `,whatanime` / `,animeapaini` — Cari judul anime dan menit adegan dari potongan gambar.
- `,waifu <karakter>` (WA) & `!waifu <karakter>` (Discord) — Pencarian gambar interaktif 3 gateway (**Pixiv**, **Zerochan**, **Danbooru**) dengan list pilihan tag/karakter dulu dan dukungan tombol/command lanjutan (`,next` / `!next`).
- `,pixiv <karakter>` & `,next` — Pintasan langsung mencari tag Jepang & artwork populer Pixiv.
- `,gacha` (WA) & `!gacha` (Discord) — Tarik ilustrasi anime acak (*SFW/NSFW sesuai kebijakan VIP / channel NSFW*).

### 7. 📞 Interactive Voice Call AI & Music Call
- `,callai` / `,telponai` — Minta Shiroko menelepon nomor WhatsApp-mu dan mengobrol lewat suara (WebRTC Bridge + STT + TTS), `,callstatus`, `,hangup`.
- `,play <judul lagu>` — Putar lagu di dalam panggilan suara WhatsApp, lengkap dengan kontrol `,pause`, `,resume`, `,skip`, `,stopmusic`, dan `,queue`.

### 8. 🎮 13+ Mini Games, XP Leveling & Catatan
- **Kuis & Teka-Teki**: `,game`, `,family100`, `,tebakkata`, `,tebakgambar`, `,tebaklagu`, `,tebaklirik`, `,tebakhewan`, `,tebakfilm`, `,tebaktebakan`, `,susunkata`, `,asahotak`, `,siapakahaku`, `,tekateki`, `,caklontong` (dilengkapi `,jawab`, `,hint`, `,nyerah`, `,stopgame`).
- **Hiburan**: `,tod` (*Truth or Dare*), `,truth`, `,dare`, dan `,bucin` / `,gombal`.
- **Progression**: `,profile`, `,level`, `,top` / `,leaderboard`, `,daily`.
- **Reminder & Catatan**: `,remind` / `,ingatkan <waktu> <pesan>` dan `,todo` (kompatibel alias `,tugas`, `,list_tugas`, `,simpan_tugas`, `,hapus_tugas`).

### 9. 🛡️ Moderasi Grup, Alarm Sholat & Info Bencana
- `,antijudol`, `,antilink`, `,antispam` — Filter otomatis penghapus pesan promosi judi online, spammer, dan tautan liar.
- `,warn`, `,warnings`, `,unwarn`, `,resetwarn`, `,setwarnlimit`, `,autokickwarn` — Sistem peringatan pelanggaran anggota grup.
- `,welcome`, `,goodbye`, `,setwelcome`, `,setgoodbye`, `,infogc`, `,listadmin`, `,tagall`, `,hidetag`, `,closegc`, `,opengc`.
- `,gempa` / `,bmkg` — Informasi gempa bumi terkini langsung dari BMKG lengkap dengan peta *shakemap*.
- `,alarmstatus`, `,aktifkanalarm`, `,matikanalarm` — Pengingat waktu sholat otomatis.

### 10. 💳 Sistem VIP, Topup QRIS, Jadibot & Minecraft Controller
- **Ekonomi & VIP**: `,topup`, `,beli`, `,bukti`, `,premium` — Pembayaran QRIS untuk upgrade VIP atau beli limit.
- **Jadibot (Multi-Tenant)**: `,jadibot`, `,stopbot` — Jalankan nomor WhatsApp lain sebagai cabang bot aktif.
- **Minecraft Bot Controller**: `,mc start`, `,mc stop`, `,mc status`, `,mc cmd <perintah>` — Kendalikan bot *Mineflayer* di server Minecraft langsung dari WhatsApp.
- **Web Dashboard & Auto-Backup**: Panel pemantauan web (`localhost:3000`) dan pencadangan database SQLite otomatis.

---

## 🗺️ Planned / Roadmap

Fitur berikut direncanakan pada pengembangan mendatang (belum tersedia pada build saat ini):
- Alias/command utility: `,s`, `,tr`, `,kbbi`, `,ocr`, `,qr`, `,remini`, `,removebg`, `,fetch`.
- Downloader & dokumen lanjutan: `,gdrive`, `,dokumen` / `,buatpdf` / `,buatword` / `,buatppt`, `,smeme`.
- Anime & sosial lanjutan: `,anime`, `,manga`, `,kencan`, `,gift`, `,transfer`.
- Mini games & moderasi grup tambahan: `,math`, `,bom`, `,suit`, `,slot`, `,kick`, `,add`, `,promote`, `,demote`, `,antitoxic`.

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
