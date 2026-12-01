# Bot Shiroko (Sunaookami Shiroko WhatsApp & Discord Multi-Device Assistant)

Bot WhatsApp berbasis **Node.js** dan **Baileys v7** (disertai integrasi **Discord** serta controller **Minecraft Bot**) dengan persona karakter **Sunaookami Shiroko** (*Blue Archive*). Dirancang dengan arsitektur *multi-provider AI engine*, **Multi-Engine AI Image Hub** (*PixAI, UnoRouter, TokenMurah.net, ComfyUI*), **FFmpeg Audio FX lokal**, **Canvas Visual Studio (`@napi-rs/canvas`)**, **All-in-One Media Downloader**, **Group Guard pintar**, **Mini-Games & Board Games**, **Fitur Islami**, **LMS & Web Supervisi Akademik**, hingga **Voice/Music Call AI** dalam satu ekosistem terpadu.

> **Prefix Command Default:**
> - **WhatsApp:** tanda koma **`,`** (contoh: `,menu`, `,img --anime shiroko`, `,nightcore`, `,dl`, `,balogo Blue | Archive`). Bot juga merespons sapaan natural seperti *"halo shiroko"* atau pesan teks biasa, serta mendukung pencarian fitur via `,carifitur <kata>`.
> - **Discord:** mempertahankan tanda seru **`!`** (contoh: `!waifu shiroko`, `!next`, `!gacha`, `!gambar`).

---

## ✨ Sorotan Rilis v3.0

1. **Auto-QRIS GoBiz, Auto-Order Store & Sewa Grup (`,beli`, `,topupsaldo`, `,autobeli`, `,sewa`)**:
   - Pembayaran QRIS dinamis kini dilengkapi kartu pembayaran visual (`@napi-rs/canvas`), kode unik transaksi, auto-verifikasi mutasi **GoBiz Merchant** + webhook `POST /api/payment/webhook`.
   - Store grup mendukung pembelian otomatis (`,autobeli`) dengan pemotongan `,saldo` & pengiriman stok digital langsung ke PM, serta manajemen masa `,sewa` grup otomatis.
2. **21 HTML5 Arcade Mini-Games di Bubble Chat WA & Werewolf Multiplayer**:
   - Mainkan **21 game HTML5 interaktif** langsung di chat WhatsApp via `,arcade` / `,2048` / `,tetris` / `,chess` / `,blockblast` / `,wordle`, dll.
   - Game sosial grup **Werewolf Multiplayer** (`,ww create/join/start/vote/kill/see/protect/curse`).
3. **Smart UX Middleware (`DidYouMean`, `Auto-DL`, `Auto-Sticker`) & Produktivitas**:
   - Koreksi typo perintah otomatis (*DidYouMean* berbasis Damerau-Levenshtein), `,autodl on/off`, `,autosticker on/off`, pengingat ulang tahun (`,setbirthday`), catatan pribadi (`,catatan`), dan broadcast opt-in (`,subscribe`, `,bcsub`).
4. **Ekspansi Audio FX, Canvas Lokal, Anime/Manga, Stalker & Utilitas**:
   - +9 preset Audio FX FFmpeg (`chorus`, `flanger`, `tremolo`, `distortion`, `pitch`, `apulsator`, `blown`, `smooth`, `fat`), stiker bulat `,circle`, Canvas `,musiccard`, `,ship`, `,wanted`, `,wasted`, `,triggered`, `,fakenotifwa`, `,sertifikat`.
   - Intel anime/manga (`,anischedule`, `,animeseason`, `,topanime`, `,animeinfo`, `,komik`), game/sosmed stalker (`,githubstalk`, `,robloxstalk`, `,genshin`, `,hsr`, `,steam`, `,mlstalk`, `,ffstalk`, `,igstalk`, `,ttstalk`), serta `,ytsummarize`, `,cekphishing`, `,harilibur`, `,jadwalbola`, `,cekresi`, `,removebg`, `,compresspdf`, `,bypass`, `,github`, dan `scripts/livetest.js`.

---

## ✨ Sorotan Rilis v2.0

1. **Multi-Engine AI Image Hub & Style Presets (`,img` / `,gambar`, `,settingmodel`, `,api-pixai`)**:
   - **6 Model Terkurasi (Free & VIP)** dengan rute otomatis **TokenMurah.net** (utama) → **UnoRouter** (failover) + **PixAI** + **ComfyUI Vast.ai** (status Online/Offline dinamis):
     - *Gratis:* **PixAI.art** (`2` token), **Gemini 3.1 Flash Image** (`3` token, default), **Gemini Nano Banana 2.1** (`4` token).
     - *VIP Premium:* **GPT Image 2.5 Flare** (`6` token), **ComfyUI Cloud GPU** (`8` token), **Gemini 3 Pro Image** (`10` token).
   - Pilih model interaktif lewat **`,settingmodel`** (balas angka `1–6`), dan pilihanmu otomatis diterapkan ke `,img`, `,gambar`, dan semua preset transformasi foto: `,toghibli`, `,tochibi`, `,tofigura`, `,toanime`, `,tolego`, `,to3d`, `,tozombie`, `,tohijab`, `,toreal`, `,editimg <prompt>`, serta `,hd`.
2. **Audio FX Lokal FFmpeg & Voice Note (`,nightcore`, `,bass`, `,tovn`, `,tomp3`, `,cut`)**:
   - 12 efek audio lokal berkecepatan tinggi berbasis FFmpeg: `,nightcore`, `,bass`, `,slow`, `,fast`, `,8d`, `,robot`, `,chipmunk`/`,tupai`, `,deep`, `,reverse`, `,echo`, `,reverb`, `,earrape`.
   - Utilitas audio: `,cut <mulai> <durasi>`, `,tomp3`, `,tovn`, `,tts`/`,suara`, `,dengar`/`,transkrip`, serta `,saudio` (stiker suara via `utils/proto-patch.js`).
   - Resolusi binary lintas OS otomatis (`resolveFfmpegLocation()` di `services/downloader.service.js`), tetap aman meskipun `.env` memakai path Linux di VPS saat dites di Windows.
3. **Canvas Visual Studio (`@napi-rs/canvas`) & Utility Produktivitas**:
   - Render lokal tanpa API berbayar: `,balogo <teks1|teks2>`, `,carbon`, `,iqc`, `,faketweet`, `,fakechat`, kartu visual `,profile`, dan papan `,ulartangga`.
   - Produktivitas harian: `,qr`, `,scanqr`, `,img2pdf`, `,compress`, `,tr`, `,kbbi`, `,wiki`, `,cuaca`, `,kurs`, `,crypto`, `,calc`, `,konversi`, `,lirik`, `,chord`, `,shortlink`, dan `,ocr` (AI Vision).
4. **Menu Kategorial, Pencarian Fitur, Auto-Bio & API Portal**:
   - Katalog terpusat (`config/command-catalog.js`, **196+ fitur** / **318 perintah termasuk alias** dalam **13 kategori**): `,menu`, `,menu <kategori>`, `,menu all`/`,allmenu`, `,carifitur <kata>`, `,totalfitur`.
   - Diagnostik server: `,statserver`, `,speedtest`, `,scraperhealth` (SSRF guard + circuit breaker).
   - Mode tombol interaktif (`utils/interactive.js` via `vendor/zqbaileys_helper`) dibuat opt-in (`INTERACTIVE_BUTTONS=false` secara default demi keandalan pengiriman di klien WA reguler).
   - **Auto-Bio WhatsApp** (`AUTO_BIO=true`) dan endpoint API terproteksi `x-api-key` (`GET /api/dashboard`, `GET /api/catalog`) untuk **Web Shiroko Project**.
5. **Group Guard Lanjutan, Polling, Absen, Sider & Jadwal Otomatis**:
   - Moderasi lengkap: `,antijudol`, `,antilink`, `,antispam`, `,antitoxic` (+ `,addtoxic`, `,deltoxic`, `,listtoxic`), `,antisticker`, `,antiviewonce`, `,antitagsw`, `,antivirtex`, `,slowmode`, `,mute`/`,unmute`, `,warn` & `,autokickwarn`.
   - Manajemen & statistik: `,jadwalgrup`/`,ocgc` (jadwal buka/tutup otomatis), `,mulaiabsen`/`,absen`/`,cekabsen`/`,hapusabsen`, `,poll` (polling native WA), `,topchat`, `,totalpesan`, `,sider`, `,risetsider`, `,setrules`/`,rules`, `,addreply`/`,delreply`/`,listreply`, `,addcmdsticker`/`,delcmdsticker`.
   - Siaran otomatis grup & Owner: **BMKG Gempa Watcher** setiap 5 menit (`,autogempa`, `,gempa`) & **Pengingat Sholat** (`,autosholat`, `,jadwal <kota>`).
6. **Board Games Multiplayer, Social & Store Manual**:
   - **Board & Strategy Games**: `,ttt`, `,suit`, `,blackjack` (`,hit`, `,stand`), `,hangman`, `,math`, `,cerdascermat`, `,ulartangga` (`,lempar`), `,akinator` — melengkapi **13+ kuis & tebak-tebakan** sebelumnya.
   - **Social & Store Manual**: `,anon`/`,nextanon`/`,stopanon`/`,sendkontak`, `,confess`/`,menfess`/`,balasconfess`, `,list`/`,addlist`/`,editlist`/`,hapuslist`, dan `,listproduk`/`,addproduk`/`,addstok`/`,proses`/`,done`.
7. **Suite Fitur Islami**:
   - `,alquran`, `,murottal`, `,tafsir`, `,asmaulhusna`, `,doaharian`, `,niatsholat`, `,bacaansholat`, `,kisahnabi`, dan `,jadwal <nama kota>`.

---

## 📋 Daftar Lengkap Fitur Bot Shiroko

### 1. 🧠 AI Assistant, Persona Waifu & Voice Call AI
- **Multi-Provider AI**: Mendukung **UnoRouter**, **Google Gemini**, **OpenRouter**, **Groq**, **Cloudflare Workers AI**, **HuggingFace**, dan gateway lain dengan rotasi key otomatis.
- **Chat, Vision & Memori**: `,shiroko`, `,shiroko_pintar`, `,aimode`, `,peran`/`,profesi`, `,mood`/`,resetmood`, `,lupa`.
- **Waifu Companion**: `,chat`/`,bini`/`,mybini`, `,gantiwaifu`, `,waifustatus`, `,stopwaifu`.
- **Voice Call AI & Music Call** (`call-service/`): `,callai`/`,telponai`, `,callstatus`, `,hangup`/`,tutuptelepon`, `,play`, `,pause`, `,resume`, `,skip`, `,stopmusic`, `,queue`.

### 2. 🎨 AI Image Hub & Style Presets
- `,gambar <prompt>` / `,img <prompt>` — generate gambar sesuai model aktif pilihanmu.
- `,settingmodel` (alias `,setimgmodel`) — pilih interaktif 6 model terkurasi (Free 1–3 & VIP 4–6) lengkap dengan status Vast.ai/PixAI live.
- `,pixai`, `,buatpixai`, `,cekpixai` *(Owner)*, `,setpixai` *(Owner)*, `,api-pixai` (generate OTP untuk [Web PixAI Auth](https://github.com/ibnunurbarokah148-wq/web-shiroko)).
- `,toghibli`, `,tochibi`, `,tofigura`, `,toanime`, `,tolego`, `,to3d`, `,tozombie`, `,tohijab`, `,toreal`, `,editimg <prompt>`, `,hd`.

### 3. 🎧 Audio FX Lokal & Voice Note
- `,nightcore`, `,bass`, `,slow`, `,fast`, `,8d`, `,robot`, `,chipmunk`/`,tupai`, `,deep`, `,reverse`, `,echo`, `,reverb`, `,earrape`.
- `,cut <mulai> <durasi>`, `,tomp3`, `,tovn`, `,tts`/`,suara`, `,dengar`/`,transkrip`, `,saudio`/`,stikersuara`.

### 4. 📥 All-in-One (AIO) Media Downloader
- `,dl <url>` / `,aio <url>` — auto-detect platform media.
- `,tiktok`/`,tt`, `,ig`/`,reels`/`,igdl`, `,yt`/`,ytmp4`/`,ytmp3`, `,pin`/`,pindl`, `,fb`, `,tw`/`,twitter`/`,x`, `,capcut`/`,cc`, `,spotify`/`,spotdl`, `,mediafire`/`,mf`.

### 5. 🖼️ Stiker, Meme & Canvas Visual Studio
- `,stiker`, `,qc` [warna] `<teks>`, `,brat`, `,bratgreen`, `,bratvid`, `,emojimix`/`,emix`, `,meme`, `,wm`, `,toimg`, `,tovideo`/`,tovid`, `,telestick <url>`.
- `,balogo <teks1|teks2>`, `,carbon`/`,codesnap`, `,iqc`, `,faketweet`, `,fakechat`.

### 6. 🧰 Tools, Utilitas & Diagnostik
- `,rvo`, `,tourl`, `,whatmusic`/`,shazam`, `,ssweb <url> [--mobile]`, `,tempmail`, `,pdf2jpg`, `,img2pdf`, `,compress`, `,qr`, `,scanqr`, `,tr`, `,kbbi`, `,wiki`, `,cuaca`, `,kurs`, `,crypto`, `,calc`, `,konversi`, `,lirik`, `,chord`, `,shortlink`, `,ocr`.
- `,menu`, `,menu <kategori>`, `,allmenu` / `,menu all`, `,carifitur <kata>`, `,totalfitur`, `,statserver`, `,speedtest`, `,scraperhealth`, `,limit`, `,cekid`, `,ping`/`,p`.

### 7. 🛡️ Manajemen, Absen, Polling & Keamanan Grup
- **Keamanan**: `,antijudol`, `,antilink`, `,antispam`, `,antitoxic`, `,addtoxic`, `,deltoxic`, `,listtoxic`, `,antisticker`, `,antiviewonce`, `,antitagsw`, `,antivirtex`, `,slowmode`, `,mute`, `,unmute`, `,warn`, `,warnings`, `,unwarn`, `,resetwarn`, `,setwarnlimit`, `,autokickwarn`.
- **Operasional Grup**: `,infogc`, `,listadmin`, `,tagall`, `,hidetag`, `,closegc`, `,opengc`, `,jadwalgrup`/`,ocgc`, `,mulaiabsen`, `,absen`, `,cekabsen`, `,hapusabsen`, `,poll`, `,topchat`, `,totalpesan`, `,sider`, `,risetsider`, `,welcome`, `,goodbye`, `,setwelcome`, `,setgoodbye`, `,setrules`, `,rules`, `,addreply`, `,delreply`, `,listreply`, `,addcmdsticker`, `,delcmdsticker`, `,autogempa`, `,autosholat`, `,gempa`, `,afk`, `,back`, `,afklist`.

### 8. 🎮 Mini Games, Board Games & Social
- **Kuis**: `,game`, `,caklontong`, `,family100`, `,tebakgambar`, `,tebaklagu`, `,tebaklirik`, `,tebakkata`, `,susunkata`, `,siapakahaku`, `,asahotak`, `,tekateki`, `,tebakhewan`, `,tebakfilm`, `,tebaktebakan`, `,tod`, `,truth`, `,dare`, `,bucin`, `,gombal`, `,jawab`, `,hint`, `,nyerah`, `,stopgame`.
- **Board & Strategy**: `,ttt`, `,suit`, `,blackjack` (`,hit`, `,stand`), `,hangman`, `,math`, `,cerdascermat`, `,ulartangga` (`,lempar`), `,akinator`, `,stopboard`.
- **Social**: `,anon`/`,startanon`, `,nextanon`, `,stopanon`, `,sendkontak`, `,confess`/`,menfess`, `,balasconfess`.

### 9. 🕌 Islamic, 🌸 Anime/Blue Archive & 🎓 Akademik/LMS
- **Islamic**: `,jadwal [kota]`, `,alquran`/`,quran`, `,murottal`, `,tafsir`, `,asmaulhusna`, `,doaharian`, `,niatsholat`, `,bacaansholat`, `,kisahnabi`.
- **Anime**: `,bachar`/`,schale`, `,whatanime`/`,trace`, `,waifu`, `,pixiv`, `,next`, `,gacha`.
- **Akademik, LMS & Supervisi**: `,pddikti`, `,nulis`, `,humanize`, `,karyailmiah`, `,jurnal`, `,para`, `,ringkas`, `,ide`, `,supervisi`/`,ceknilai`, `,podcast`, `,ujian`, `,reg_guru`, `,reg_siswa`, `,submit_reg`, `,tambah_soal`, `,list_soal`, `,hapus_soal`, `,resign`, `,divisi`, `,daftar_anggota`, `,daftar_tugas`, `,tambah_panitia`, `,cabut_divisi`, `,tambah_tugas`, `,selesai_tugas`.

### 10. 💳 Profil, Store Manual, VIP, Jadibot & Owner
- **Progression & Agenda**: `,profile`/`,me`/`,level`, `,daily`/`,claim`, `,top`/`,leaderboard`, `,remind`, `,todo` (kompatibel `,tugas`).
- **Store Manual Grup**: `,list`, `,addlist`, `,editlist`, `,hapuslist`, `,listproduk`, `,addproduk`, `,addstok`, `,proses`, `,done`.
- **VIP, Top-Up & Jadibot**: `,topup`, `,beli`, `,bukti` *(verifikasi manual ke Owner)*, `,premium`, `,jadibot`, `,stopbot`.
- **Owner & Minecraft**: `,mc`, `,mood`, `,resetmood`, `,acc`, `,tolak`, `,cabut_role`, `,alarmstatus`, `,aktifkanalarm`, `,matikanalarm`, `,maafshiroko`.

---

## 🛠️ Persyaratan Sistem (Prerequisites)

- **Node.js** versi **20.x LTS** atau lebih baru (v20/v22 direkomendasikan).
- **Git**.
- **FFmpeg** (sangat disarankan terpasang di OS/PATH seperti `apt install ffmpeg` di Linux/Termux atau `winget install Gyan.FFmpeg` di Windows; bot juga punya `ffmpeg-static` fallback serta resolver lintas OS).
- **Go 1.22+** (opsional, hanya jika ingin build ulang sidecar `call-service` untuk `,callai` / `,play`).
- Minimal 1 API Key AI aktif (contoh: **Gemini**, **Groq**, **OpenRouter**, atau **UnoRouter**).

---

## 🚀 Cara Instalasi & Menjalankan

### 1. Clone & Instal Dependensi
```bash
git clone https://github.com/ibnunurbarokah148-wq/bot-shiroko.git
cd bot-shiroko
npm install
```

### 2. Konfigurasi `.env`
Salin template [`.env.example`](.env.example) menjadi `.env`:
```bash
cp .env.example .env
```
Sesuaikan variabel penting sesuai kebutuhan (jangan pernah unggah `.env` ke Git):
- `PORT=4000` (port API internal & Socket.IO untuk dashboard web)
- `WEB_SECRET_KEY` & `SUPERVISI_SECRET_KEY` (secret autentikasi `x-api-key` antar layanan)
- `OWNER_NUMBER` / `WA_PHONE_NUMBER`
- API AI & Image Hub: `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `CLOUDFLARE_API_TOKEN`, `UNOROUTER_API_KEY`, `UNOROUTER_IMAGE_DEFAULT_MODEL`, `TOKENMURAH_API_KEY`, `TOKENMURAH_BASE_URL`, `PIXAI_TOKEN`, `VAST_API_KEY`, `VAST_INSTANCE_ID`
- Runtime behavior:
  - `INTERACTIVE_BUTTONS=false` (default pesan teks stabil; set `true` untuk mode eksperimental `zqbaileys_helper`)
  - `AUTO_BIO=true` (update bio WA berkala)

### 3. Jalankan Bot
Untuk pengetesan pertama / scan QR atau pairing code:
```bash
npm start
```
Untuk produksi / background dengan **PM2** (nama proses yang dipakai panel admin web adalah `shiroko-wa`):
```bash
npm install -g pm2
pm2 start index.js --name shiroko-wa
pm2 save
```
Pantau log dengan `pm2 logs shiroko-wa`.

---

## 🧪 Pengujian (Testing)

```bash
# Smoke test seluruh file JS, catalog, parser, dan services
npm test

# Suite fitur v1 (downloaders, pixai, stiker suara, LMS, dsb.)
node tests/features.test.js

# Suite fitur v2 (FFmpeg audio FX lintas-OS, canvas PNG, QR/PDF, interactive, Hub gambar, handlers)
node tests/upgrade-v2.test.js
```

---

## 📁 Struktur Direktori Utama

```text
bot-iseng/
├── call-service/       # Sidecar Go WebRTC/VoIP untuk Voice Call AI & Music Call
├── commands/           # Modul command per kategori (ai, ai-style, audio, canvas, downloader, games, general, group, islamic, media, profile, social, sticker, store, tools, dll)
├── commands-dc/        # Modul command bot Discord
├── config/             # Database SQLite (sql.js), command-catalog.js, persona, konstanta & cache
├── data/               # Penyimpanan lokal SQLite (bot.db)
├── handlers/           # Router pesan WhatsApp, handler grup & Discord
├── scripts/            # Utilitas maintenance & setup
├── services/           # Layanan bisnis (AI Hub & providers, audio, canvas, downloader, group, prayer, bmkg, board-games, tools, dll)
├── tests/              # Suite pengujian (smoke.test.js, features.test.js, upgrade-v2.test.js)
├── utils/              # Helper interaktif (zqbaileys wrapper), SSRF/circuit-breaker scraper-runner, proto-patch stiker suara
├── vendor/             # Dependensi lokal (zqbaileys_helper)
├── index.js            # Entry point utama Bot WhatsApp, Discord, Minecraft & API Express
└── .env.example        # Template konfigurasi environment
```

---

## ⚠️ Catatan Keamanan
- **Jangan pernah** mengunggah file `.env`, `data/bot.db`, `auth_session/`, atau file backup ke repositori publik.
- Gunakan akun/nomor WhatsApp khusus bot dan hindari mengirim spam massal agar sesi Baileys tetap aman.
