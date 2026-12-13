// ==========================================
// COMMAND CATALOG — Single Source of Truth untuk Menu Bot & Web Shiroko
// ==========================================
const { similarity } = require('../utils/similarity');

const CATEGORIES = [
    {
        key: 'ai',
        label: 'AI Assistant & Call',
        emoji: '🤖',
        description: 'Chat AI bermemori, Voice Call AI real-time, mode waifu, dan transkrip.',
        commands: [
            { cmd: ',shiroko', aliases: [], desc: 'Chat AI Shiroko (mode default)', tier: 'free' },
            { cmd: ',shiroko_pintar', aliases: [], desc: 'Chat AI mode penalaran mendalam', tier: 'free' },
            { cmd: ',aimode', aliases: [], desc: 'Pilih model & provider AI (UnoRouter/Gemini/dll)', tier: 'free' },
            { cmd: ',peran', aliases: [',profesi'], desc: 'Atur peran/gaya respons AI untukmu', tier: 'free' },
            { cmd: ',lupa', aliases: [], desc: 'Reset memori percakapan AI', tier: 'free' },
            { cmd: ',chat', aliases: [',bini', ',mybini'], desc: 'Aktifkan/obrolan mode karakter waifu', tier: 'free' },
            { cmd: ',gantiwaifu', aliases: [], desc: 'Pilih karakter waifu pendamping', tier: 'free' },
            { cmd: ',waifustatus', aliases: [], desc: 'Cek status sesi waifu aktif', tier: 'free' },
            { cmd: ',stopwaifu', aliases: [], desc: 'Hentikan sesi waifu', tier: 'free' },
            { cmd: ',callai', aliases: [',telponai'], desc: 'Panggilan suara AI langsung ke WhatsApp (khusus PM)', tier: 'free' },
            { cmd: ',callstatus', aliases: [], desc: 'Cek status panggilan AI/Musik', tier: 'free' },
            { cmd: ',hangup', aliases: [',tutuptelepon'], desc: 'Akhiri panggilan yang sedang berlangsung', tier: 'free' },
            { cmd: ',play', aliases: [], desc: 'Putar lagu via Voice Call WhatsApp', tier: 'vip' },
            { cmd: ',pause', aliases: [',pausemusic'], desc: 'Jeda musik di panggilan', tier: 'free' },
            { cmd: ',resume', aliases: [',resumemusic'], desc: 'Lanjutkan musik di panggilan', tier: 'free' },
            { cmd: ',skip', aliases: [], desc: 'Lewati lagu saat ini', tier: 'free' },
            { cmd: ',stopmusic', aliases: [], desc: 'Hentikan pemutaran musik panggilan', tier: 'free' },
            { cmd: ',queue', aliases: [], desc: 'Lihat antrean musik panggilan', tier: 'free' }
        ]
    },
    {
        key: 'ai_image',
        label: 'AI Image Hub & Style',
        emoji: '🎨',
        description: '6 Model Pilihan (Free & VIP), PixAI Web Auth, & filter img2img.',
        commands: [
            { cmd: ',gambar', aliases: [',img'], desc: 'Buat gambar AI sesuai model pilihanmu di ,settingmodel', tier: 'free' },
            { cmd: ',settingmodel', aliases: [',setimgmodel'], desc: 'Pilih & atur model AI Image aktif (Free 1-3, VIP 4-6)', tier: 'free' },
            { cmd: ',pixai', aliases: [], desc: 'Render cepat khusus engine anime PixAI.art', tier: 'free' },
            { cmd: ',api-pixai', aliases: [',pixailink'], desc: 'Minta OTP untuk PixAI Web Auth di website', tier: 'free' },
            { cmd: ',cekpixai', aliases: [',pixaitoken'], desc: 'Cek status token pool PixAI', tier: 'owner' },
            { cmd: ',buatpixai', aliases: [',genpixai'], desc: 'Generate token PixAI via japri', tier: 'free' },
            { cmd: ',toghibli', aliases: [], desc: 'Ubah foto menjadi gaya Studio Ghibli', tier: 'free' },
            { cmd: ',tochibi', aliases: [], desc: 'Ubah foto menjadi karakter Chibi imut', tier: 'free' },
            { cmd: ',tofigura', aliases: [], desc: 'Ubah foto menjadi action figure koleksi', tier: 'free' },
            { cmd: ',toanime', aliases: [], desc: 'Ubah foto menjadi ilustrasi anime', tier: 'free' },
            { cmd: ',tolego', aliases: [], desc: 'Ubah foto menjadi figur Lego brick', tier: 'free' },
            { cmd: ',to3d', aliases: [], desc: 'Ubah foto menjadi render 3D stylized', tier: 'free' },
            { cmd: ',tozombie', aliases: [], desc: 'Ubah foto bertema zombie apokalips', tier: 'free' },
            { cmd: ',tohijab', aliases: [], desc: 'Tambahkan gaya hijab rapi pada potret', tier: 'free' },
            { cmd: ',toreal', aliases: [], desc: 'Ubah ilustrasi menjadi foto realistis', tier: 'free' },
            { cmd: ',editimg', aliases: [], desc: 'Edit gambar sesuai instruksi prompt bebas', tier: 'free' },
            { cmd: ',hd', aliases: [], desc: 'Tingkatkan resolusi & ketajaman gambar', tier: 'free' }
        ]
    },
    {
        key: 'audio',
        label: 'Audio FX & Voice',
        emoji: '🎧',
        description: 'Efek audio lokal berbasis FFmpeg, TTS suara, dan transkrip.',
        commands: [
            { cmd: ',nightcore', aliases: [], desc: 'Efek cepat & pitch tinggi ala Nightcore', tier: 'free' },
            { cmd: ',bass', aliases: [], desc: 'Boost frekuensi bass audio/VN', tier: 'free' },
            { cmd: ',slow', aliases: [], desc: 'Perlambat tempo audio', tier: 'free' },
            { cmd: ',fast', aliases: [], desc: 'Percepat tempo audio', tier: 'free' },
            { cmd: ',8d', aliases: [], desc: 'Efek audio berputar 8D surround', tier: 'free' },
            { cmd: ',robot', aliases: [], desc: 'Efek suara robotik', tier: 'free' },
            { cmd: ',chipmunk', aliases: [',tupai'], desc: 'Efek suara tinggi ala tupai', tier: 'free' },
            { cmd: ',deep', aliases: [], desc: 'Efek suara berat / bass deep', tier: 'free' },
            { cmd: ',reverse', aliases: [], desc: 'Putar audio secara terbalik', tier: 'free' },
            { cmd: ',echo', aliases: [], desc: 'Tambahkan efek gema (echo)', tier: 'free' },
            { cmd: ',reverb', aliases: [], desc: 'Tambahkan efek ruangan (reverb)', tier: 'free' },
            { cmd: ',earrape', aliases: [], desc: 'Distorsi volume ekstrem (parodi)', tier: 'free' },
            { cmd: ',chorus', aliases: [], desc: 'Efek paduan suara chorus', tier: 'free' },
            { cmd: ',flanger', aliases: [], desc: 'Efek modulasi flanger', tier: 'free' },
            { cmd: ',tremolo', aliases: [], desc: 'Efek getaran volume tremolo', tier: 'free' },
            { cmd: ',distortion', aliases: [], desc: 'Efek distorsi gitar/overdrive', tier: 'free' },
            { cmd: ',pitch', aliases: [], desc: 'Naikkan pitch audio (+15%)', tier: 'free' },
            { cmd: ',apulsator', aliases: [], desc: 'Efek auto-panning pulsator', tier: 'free' },
            { cmd: ',blown', aliases: [], desc: 'Efek speaker pecah blown bass', tier: 'free' },
            { cmd: ',smooth', aliases: [], desc: 'Efek lo-fi halus & kompresi lembut', tier: 'free' },
            { cmd: ',fat', aliases: [], desc: 'Efek suara tebal & hangat', tier: 'free' },
            { cmd: ',cut', aliases: [], desc: 'Potong audio (,cut mulai durasi)', tier: 'free' },
            { cmd: ',tomp3', aliases: [], desc: 'Ekstrak MP3 dari video/VN', tier: 'free' },
            { cmd: ',tovn', aliases: [], desc: 'Konversi audio/video ke Voice Note PTT', tier: 'free' },
            { cmd: ',tts', aliases: [',suara'], desc: 'Ubah teks menjadi suara AI', tier: 'free' },
            { cmd: ',dengar', aliases: [',transkrip'], desc: 'Transkripsi audio/VN menjadi teks', tier: 'free' }
        ]
    },
    {
        key: 'downloader',
        label: 'Downloader & Sosmed',
        emoji: '📥',
        description: 'Unduh video, foto, dan audio dari berbagai platform populer.',
        commands: [
            { cmd: ',dl', aliases: [',aio'], desc: 'Auto downloader semua link sosmed', tier: 'free' },
            { cmd: ',tiktok', aliases: [',tt'], desc: 'Download video/slide TikTok tanpa watermark', tier: 'free' },
            { cmd: ',ig', aliases: [',reels', ',igdl'], desc: 'Download Reels, Post & Story Instagram', tier: 'free' },
            { cmd: ',yt', aliases: [',ytmp4', ',ytmp3'], desc: 'Download video atau audio YouTube', tier: 'free' },
            { cmd: ',pin', aliases: [',pindl', ',pinterest'], desc: 'Cari atau download media Pinterest', tier: 'free' },
            { cmd: ',fb', aliases: [',facebook'], desc: 'Download video Facebook', tier: 'free' },
            { cmd: ',tw', aliases: [',twitter', ',x'], desc: 'Download media Twitter / X', tier: 'free' },
            { cmd: ',capcut', aliases: [',cc'], desc: 'Download template CapCut tanpa watermark', tier: 'free' },
            { cmd: ',spotify', aliases: [',spotdl'], desc: 'Cari & download lagu Spotify', tier: 'free' },
            { cmd: ',mediafire', aliases: [',mf'], desc: 'Download file dari link MediaFire', tier: 'free' }
        ]
    },
    {
        key: 'sticker',
        label: 'Stiker & Canvas',
        emoji: '🖼️',
        description: 'Pembuat stiker viral, kartu profil visual, dan generator tema Blue Archive.',
        commands: [
            { cmd: ',stiker', aliases: [], desc: 'Ubah gambar/video/GIF menjadi stiker WA', tier: 'free' },
            { cmd: ',circle', aliases: [',stikerbulat'], desc: 'Buat stiker foto berbentuk bulat', tier: 'free' },
            { cmd: ',qc', aliases: [',quotechat'], desc: 'Ubah teks/reply chat jadi stiker quote', tier: 'free' },
            { cmd: ',brat', aliases: [',bratvid'], desc: 'Stiker teks tren Brat (statis/animasi)', tier: 'free' },
            { cmd: ',emojimix', aliases: [',emix'], desc: 'Gabungkan 2 emoji menjadi stiker', tier: 'free' },
            { cmd: ',saudio', aliases: [',stikersuara'], desc: 'Buat stiker yang bisa bersuara', tier: 'free' },
            { cmd: ',toimg', aliases: [], desc: 'Ubah stiker menjadi gambar PNG', tier: 'free' },
            { cmd: ',tovideo', aliases: [',tovid'], desc: 'Ubah stiker gerak menjadi video MP4', tier: 'free' },
            { cmd: ',meme', aliases: [], desc: 'Tambah teks meme atas-bawah pada foto', tier: 'free' },
            { cmd: ',wm', aliases: [], desc: 'Ubah watermark/packname stiker & foto', tier: 'free' },
            { cmd: ',balogo', aliases: [], desc: 'Generator logo gaya judul Blue Archive', tier: 'free' },
            { cmd: ',carbon', aliases: [',codesnap'], desc: 'Render potongan kode estetik ala macOS', tier: 'free' },
            { cmd: ',iqc', aliases: [], desc: 'Kartu quote gaya tampilan iPhone', tier: 'free' },
            { cmd: ',faketweet', aliases: [], desc: 'Generator gambar tweet parodi', tier: 'free' },
            { cmd: ',fakechat', aliases: [], desc: 'Generator bubble chat parodi', tier: 'free' },
            { cmd: ',musiccard', aliases: [], desc: 'Kartu pemutar musik Hi-Fi estetik', tier: 'free' },
            { cmd: ',ship', aliases: [], desc: 'Kartu meteran kecocokan 2 user', tier: 'free' },
            { cmd: ',wanted', aliases: [], desc: 'Poster buronan klasik dari foto', tier: 'free' },
            { cmd: ',wasted', aliases: [], desc: 'Overlay efek GTA Wasted', tier: 'free' },
            { cmd: ',triggered', aliases: [], desc: 'Overlay efek merah Triggered', tier: 'free' },
            { cmd: ',fakenotifwa', aliases: [], desc: 'Generator notifikasi WhatsApp parodi', tier: 'free' },
            { cmd: ',sertifikat', aliases: [], desc: 'Generator sertifikat penghargaan lokal', tier: 'free' },
            { cmd: ',calliphone', aliases: [], desc: 'Mockup layar panggilan iPhone dari teks dan foto', tier: 'free' },
            { cmd: ',catatanimg', aliases: [',catatankertas'], desc: 'Tulis catatan di atas gambar kertas estetik', tier: 'free' },
            { cmd: ',chatml', aliases: [], desc: 'Mockup chat lobby Mobile Legends', tier: 'free' },
            { cmd: ',fakecalldc2', aliases: [], desc: 'Mockup layar panggilan Discord', tier: 'free' },
            { cmd: ',fakefb', aliases: [',fakefacebook', ',ffb'], desc: 'Mockup postingan Facebook parodi', tier: 'free' },
            { cmd: ',grupip', aliases: [',fakegrupip'], desc: 'Mockup chat grup WhatsApp ala iPhone', tier: 'free' },
            { cmd: ',globalml', aliases: [], desc: 'Mockup chat global Mobile Legends', tier: 'free' },
            { cmd: ',grupwaandro', aliases: [], desc: 'Mockup chat grup WhatsApp ala Android', tier: 'free' },
            { cmd: ',historyml', aliases: [], desc: 'Mockup riwayat pertandingan Mobile Legends', tier: 'free' },
            { cmd: ',igreply', aliases: [], desc: 'Mockup balasan komentar/DM Instagram', tier: 'free' },
            { cmd: ',iqc4', aliases: [], desc: 'Kartu quote iPhone gaya latar kustom v4', tier: 'free' },
            { cmd: ',iqc5', aliases: [], desc: 'Kartu quote iPhone dengan foto/stiker v5', tier: 'free' },
            { cmd: ',iqcgrup', aliases: [], desc: 'Kartu quote grup WhatsApp gaya iPhone', tier: 'free' },
            { cmd: ',memetesla', aliases: [], desc: 'Generator meme kutipan Nikola Tesla', tier: 'free' },
            { cmd: ',nulis2', aliases: [], desc: 'Tulis teks tulisan tangan di buku catatan', tier: 'free' },
            { cmd: ',nulissurat', aliases: [], desc: 'Tulis surat tulisan tangan di kertas surat', tier: 'free' },
            { cmd: ',postermusic', aliases: [',postermusicvid', ',postermusicimg', ',pmvid'], desc: 'Poster pemutar musik melayang (gambar/video MP4)', tier: 'free' },
            { cmd: ',postermusic2', aliases: [',postermusic2vid', ',postermusic2img', ',pm2'], desc: 'Poster musik v2 dengan video/foto removeBG', tier: 'free' },
            { cmd: ',postermusic3', aliases: [',postermusic3vid'], desc: 'Poster musik v3 dengan efek animasi video', tier: 'free' },
            { cmd: ',postermusic4', aliases: [',postermusic4vid', ',postermusic4img', ',pm4'], desc: 'Poster musik v4 dengan kartu melingkar', tier: 'free' },
            { cmd: ',lyricsdev', aliases: [',codedev', ',lirikcode'], desc: 'Video typography lirik style coding IDE (auto judul / reply audio)', tier: 'free' },
            { cmd: ',profileig2', aliases: [], desc: 'Mockup halaman profil Instagram HD', tier: 'free' },
            { cmd: ',profiletiktok', aliases: [], desc: 'Mockup halaman profil TikTok v1', tier: 'free' },
            { cmd: ',profiletiktok2', aliases: [], desc: 'Mockup halaman profil TikTok HD v2', tier: 'free' },
            { cmd: ',quote', aliases: [], desc: 'Kartu kutipan serif estetik v1', tier: 'free' },
            { cmd: ',quote2', aliases: [], desc: 'Kartu kutipan gaya mesin ketik/kertas v2', tier: 'free' },
            { cmd: ',quotefoto', aliases: [], desc: 'Kartu kutipan dengan latar foto estetik', tier: 'free' },
            { cmd: ',telegramprofile', aliases: [], desc: 'Mockup halaman profil Telegram', tier: 'free' }
        ]
    },
    {
        key: 'tools',
        label: 'Tools & Utilitas',
        emoji: '🧰',
        description: 'Alat produktivitas harian: QR, PDF, cuaca, translate, kalkulator, OCR.',
        commands: [
            { cmd: ',rvo', aliases: [',readviewonce'], desc: 'Buka media View Once (VIP, bisa pilih kirim ke grup atau DM)', tier: 'vip' },
            { cmd: ',tourl', aliases: [',upload'], desc: 'Upload media menjadi link publik', tier: 'free' },
            { cmd: ',whatmusic', aliases: [',shazam'], desc: 'Deteksi judul lagu dari audio/video', tier: 'free' },
            { cmd: ',ssweb', aliases: [',ss'], desc: 'Screenshot halaman website', tier: 'free' },
            { cmd: ',tempmail', aliases: [',mail'], desc: 'Buat & cek inbox email sementara', tier: 'free' },
            { cmd: ',pdf2jpg', aliases: [], desc: 'Konversi halaman PDF menjadi gambar', tier: 'free' },
            { cmd: ',img2pdf', aliases: [], desc: 'Gabungkan gambar menjadi dokumen PDF', tier: 'free' },
            { cmd: ',compress', aliases: [], desc: 'Kompres ukuran gambar atau video', tier: 'free' },
            { cmd: ',qr', aliases: [], desc: 'Buat gambar QR Code dari teks/link', tier: 'free' },
            { cmd: ',scanqr', aliases: [], desc: 'Baca isi teks dari gambar QR Code', tier: 'free' },
            { cmd: ',tr', aliases: [], desc: 'Terjemahkan teks ke berbagai bahasa', tier: 'free' },
            { cmd: ',kbbi', aliases: [], desc: 'Cari arti kata di KBBI', tier: 'free' },
            { cmd: ',wiki', aliases: [], desc: 'Cari ringkasan artikel Wikipedia', tier: 'free' },
            { cmd: ',cuaca', aliases: [], desc: 'Cek prakiraan cuaca per kota', tier: 'free' },
            { cmd: ',kurs', aliases: [], desc: 'Konversi nilai tukar mata uang', tier: 'free' },
            { cmd: ',crypto', aliases: [], desc: 'Cek harga kripto real-time', tier: 'free' },
            { cmd: ',calc', aliases: [], desc: 'Kalkulator ekspresi matematika aman', tier: 'free' },
            { cmd: ',konversi', aliases: [], desc: 'Konversi satuan panjang, berat, suhu, data', tier: 'free' },
            { cmd: ',lirik', aliases: [], desc: 'Cari lirik lagu', tier: 'free' },
            { cmd: ',chord', aliases: [], desc: 'Cari kunci gitar lagu', tier: 'free' },
            { cmd: ',shortlink', aliases: [], desc: 'Perpendek tautan URL panjang', tier: 'free' },
            { cmd: ',ocr', aliases: [], desc: 'Ekstrak teks dari gambar memakai AI Vision', tier: 'free' },
            { cmd: ',ytsummarize', aliases: [',ringkasyt'], desc: 'Rangkum isi video YouTube dengan AI', tier: 'free' },
            { cmd: ',cekphishing', aliases: [',ceklink'], desc: 'Periksa skor keamanan & indikasi phishing URL', tier: 'free' },
            { cmd: ',harilibur', aliases: [], desc: 'Daftar hari libur nasional Indonesia', tier: 'free' },
            { cmd: ',jadwalbola', aliases: [',livescore'], desc: 'Skor & jadwal pertandingan sepakbola', tier: 'free' },
            { cmd: ',cekresi', aliases: [], desc: 'Lacak nomor resi paket pengiriman', tier: 'free' },
            { cmd: ',removebg', aliases: [',nobg'], desc: 'Hapus latar belakang foto menjadi PNG transparan', tier: 'free' },
            { cmd: ',compresspdf', aliases: [], desc: 'Kompres ukuran file dokumen PDF', tier: 'free' },
            { cmd: ',bypass', aliases: [',skiplink'], desc: 'Bypass shortlink & safelink (SFL, SafelinkU, Ouo, Linkvertise, Bit.ly, dll)', tier: 'free' },
            { cmd: ',github', aliases: [], desc: 'Cari repository GitHub populer', tier: 'free' },
            { cmd: ',githubstalk', aliases: [',ghstalk'], desc: 'Lihat profil akun GitHub', tier: 'free' },
            { cmd: ',robloxstalk', aliases: [], desc: 'Cek profil akun Roblox', tier: 'free' },
            { cmd: ',genshin', aliases: [], desc: 'Cek profil Genshin Impact via UID', tier: 'free' },
            { cmd: ',hsr', aliases: [], desc: 'Cek profil Honkai: Star Rail via UID', tier: 'free' },
            { cmd: ',steam', aliases: [], desc: 'Cek profil akun Steam', tier: 'free' },
            { cmd: ',mlstalk', aliases: [], desc: 'Cek nickname akun Mobile Legends', tier: 'free' },
            { cmd: ',ffstalk', aliases: [], desc: 'Cek nickname akun Free Fire', tier: 'free' },
            { cmd: ',igstalk', aliases: [], desc: 'Cek info profil publik Instagram', tier: 'free' },
            { cmd: ',ttstalk', aliases: [], desc: 'Cek info profil publik TikTok', tier: 'free' }
        ]
    },
    {
        key: 'group',
        label: 'Manajemen & Keamanan Grup',
        emoji: '🛡️',
        description: 'Moderasi grup, absen, poll, statistik sider, custom reply & notif otomatis.',
        commands: [
            { cmd: ',infogc', aliases: [], desc: 'Informasi lengkap grup saat ini', tier: 'free' },
            { cmd: ',listadmin', aliases: [], desc: 'Daftar admin grup', tier: 'free' },
            { cmd: ',tagall', aliases: [], desc: 'Mention seluruh anggota grup', tier: 'free' },
            { cmd: ',hidetag', aliases: [], desc: 'Kirim pengumuman tersembunyi ke semua member', tier: 'free' },
            { cmd: ',closegc', aliases: [], desc: 'Tutup chat grup (hanya admin)', tier: 'free' },
            { cmd: ',opengc', aliases: [], desc: 'Buka chat grup untuk semua member', tier: 'free' },
            { cmd: ',jadwalgrup', aliases: [',ocgc'], desc: 'Atur jam buka/tutup grup otomatis', tier: 'free' },
            { cmd: ',mulaiabsen', aliases: [], desc: 'Mulai sesi absensi anggota grup', tier: 'free' },
            { cmd: ',absen', aliases: [], desc: 'Isi absensi aktif di grup', tier: 'free' },
            { cmd: ',cekabsen', aliases: [], desc: 'Lihat rekap peserta absen', tier: 'free' },
            { cmd: ',hapusabsen', aliases: [], desc: 'Tutup/hapus sesi absen grup', tier: 'free' },
            { cmd: ',poll', aliases: [], desc: 'Buat polling native WhatsApp', tier: 'free' },
            { cmd: ',topchat', aliases: [], desc: 'Peringkat member paling aktif chat', tier: 'free' },
            { cmd: ',totalpesan', aliases: [], desc: 'Total pesan tercatat di grup', tier: 'free' },
            { cmd: ',sider', aliases: [], desc: 'Deteksi member pasif (silent reader)', tier: 'free' },
            { cmd: ',risetsider', aliases: [], desc: 'Reset statistik aktivitas chat grup', tier: 'free' },
            { cmd: ',warn', aliases: [',warnings', ',unwarn', ',resetwarn'], desc: 'Sistem peringatan & pelanggaran member', tier: 'free' },
            { cmd: ',setwarnlimit', aliases: [',autokickwarn'], desc: 'Atur batas warn & auto-kick', tier: 'free' },
            { cmd: ',antispam', aliases: [], desc: 'Toggle perlindungan spam beruntun', tier: 'free' },
            { cmd: ',antilink', aliases: [], desc: 'Toggle hapus pesan ber-tautan', tier: 'free' },
            { cmd: ',antijudol', aliases: [], desc: 'Toggle blokir otomatis promosi slot/phishing', tier: 'free' },
            { cmd: ',antitoxic', aliases: [',addtoxic', ',deltoxic', ',listtoxic'], desc: 'Filter kata kasar custom per grup', tier: 'free' },
            { cmd: ',antisticker', aliases: [], desc: 'Toggle blokir stiker di grup', tier: 'free' },
            { cmd: ',antiviewonce', aliases: [], desc: 'Buka otomatis pesan View Once di grup (VIP)', tier: 'vip' },
            { cmd: ',antitagsw', aliases: [], desc: 'Toggle blokir tag status WA ke grup', tier: 'free' },
            { cmd: ',antivirtex', aliases: [], desc: 'Toggle blokir pesan virtex/spam karakter panjang', tier: 'free' },
            { cmd: ',slowmode', aliases: [], desc: 'Batasi jeda kirim pesan member (detik)', tier: 'free' },
            { cmd: ',mute', aliases: [',unmute'], desc: 'Bisukan sementara member tertentu', tier: 'free' },
            { cmd: ',welcome', aliases: [',goodbye', ',setwelcome', ',setgoodbye'], desc: 'Atur sambutan member masuk/keluar', tier: 'free' },
            { cmd: ',testwelcome', aliases: [',teswelcome', ',testgoodbye', ',testbye', ',tesgoodbye'], desc: 'Preview banner welcome & goodbye tanpa perlu grup', tier: 'free' },
            { cmd: ',setrules', aliases: [',rules'], desc: 'Atur & tampilkan peraturan grup', tier: 'free' },
            { cmd: ',addreply', aliases: [',delreply', ',listreply'], desc: 'Auto-reply kata kunci custom per grup', tier: 'free' },
            { cmd: ',addcmdsticker', aliases: [',delcmdsticker'], desc: 'Jadikan stiker sebagai shortcut perintah', tier: 'free' },
            { cmd: ',autogempa', aliases: [], desc: 'Notif gempa BMKG otomatis ke grup', tier: 'free' },
            { cmd: ',autosholat', aliases: [], desc: 'Notif waktu sholat otomatis ke grup', tier: 'free' },
            { cmd: ',gempa', aliases: [], desc: 'Cek info gempa terbaru dari BMKG', tier: 'free' },
            { cmd: ',afk', aliases: [',back', ',afklist'], desc: 'Status AFK di dalam grup', tier: 'free' },
            { cmd: ',autodl', aliases: [], desc: 'Toggle auto-download link sosmed di grup', tier: 'free' },
            { cmd: ',autosticker', aliases: [], desc: 'Toggle auto-sticker media di grup', tier: 'free' },
            { cmd: ',subscribe', aliases: [], desc: 'Langganan info & broadcast resmi bot', tier: 'free' },
            { cmd: ',sewa', aliases: [',ceksewa'], desc: 'Info, perpanjang & cek masa sewa bot grup', tier: 'free' }
        ]
    },
    {
        key: 'games',
        label: 'Mini Games & Social',
        emoji: '🎮',
        description: '13 kuis tebak-tebakan, board game multiplayer, anonymous chat & confess.',
        commands: [
            { cmd: ',game', aliases: [], desc: 'Daftar semua mini game tersedia', tier: 'free' },
            { cmd: ',caklontong', aliases: [], desc: 'Kuis teka-teki ala Cak Lontong', tier: 'free' },
            { cmd: ',family100', aliases: [], desc: 'Tebak survei multi-jawaban Family 100', tier: 'free' },
            { cmd: ',tebakgambar', aliases: [], desc: 'Tebak makna dari gambar petunjuk', tier: 'free' },
            { cmd: ',tebaklagu', aliases: [',tebaklirik'], desc: 'Tebak judul & lirik lagu', tier: 'free' },
            { cmd: ',tebakkata', aliases: [',susunkata'], desc: 'Susun & tebak kata rahasia', tier: 'free' },
            { cmd: ',siapakahaku', aliases: [',asahotak', ',tekateki'], desc: 'Tebak teka-teki logika & pengetahuan', tier: 'free' },
            { cmd: ',tebakhewan', aliases: [',tebakfilm', ',tebaktebakan'], desc: 'Tebak hewan, film & humor ringan', tier: 'free' },
            { cmd: ',tod', aliases: [',truth', ',dare', ',bucin', ',gombal'], desc: 'Truth or Dare & gombalan', tier: 'free' },
            { cmd: ',jawab', aliases: [',hint', ',nyerah', ',stopgame'], desc: 'Jawab, minta petunjuk, atau akhiri game', tier: 'free' },
            { cmd: ',ttt', aliases: [], desc: 'TicTacToe 3x3 lawan teman atau Shiroko', tier: 'free' },
            { cmd: ',suit', aliases: [], desc: 'Batu-Gunting-Kertas lawan Bot/Teman', tier: 'free' },
            { cmd: ',blackjack', aliases: [',hit', ',stand'], desc: 'Kartu 21 Blackjack virtual', tier: 'free' },
            { cmd: ',hangman', aliases: [], desc: 'Tebak kata huruf demi huruf', tier: 'free' },
            { cmd: ',math', aliases: [], desc: 'Tantangan berhitung cepat berbatas waktu', tier: 'free' },
            { cmd: ',cerdascermat', aliases: [], desc: 'Kuis pilihan ganda A/B/C/D', tier: 'free' },
            { cmd: ',ulartangga', aliases: [',lempar'], desc: 'Ular Tangga multiplayer dengan papan visual', tier: 'free' },
            { cmd: ',akinator', aliases: [], desc: 'Tebak tokoh/benda lewat 20 pertanyaan AI', tier: 'free' },
            { cmd: ',ww', aliases: [',werewolf'], desc: 'Game sosial Werewolf multiplayer di grup', tier: 'free' },
            { cmd: ',arcade', aliases: [',htmlgames', ',minigame', ',main', ',playgame'], desc: 'Daftar & mainkan 21 game HTML5 di bubble chat WA', tier: 'free' },
            { cmd: ',2048', aliases: [',blockblast', ',breakout', ',chess', ',catur', ',dino', ',flappy', ',fruitslot', ',geometrydash', ',labirin', ',memory', ',minesweeper', ',pacman', ',puzzle15', ',simon', ',snake', ',stack', ',supermario', ',tetris', ',htmlttt', ',whackamole', ',wordle'], desc: 'Luncurkan langsung salah satu dari 21 game HTML5', tier: 'free' },
            { cmd: ',anon', aliases: [',startanon', ',nextanon', ',stopanon', ',sendkontak'], desc: 'Obrolan anonim acak via Japri', tier: 'free' },
            { cmd: ',confess', aliases: [',menfess', ',balasconfess'], desc: 'Kirim & balas pesan rahasia anonim', tier: 'free' }
        ]
    },
    {
        key: 'islamic',
        label: 'Islamic & Jadwal Ibadah',
        emoji: '🕌',
        description: 'Al-Quran, tafsir, murottal, doa harian, asmaul husna, dan jadwal sholat.',
        commands: [
            { cmd: ',jadwal', aliases: [',jadwalsholat', ',sholat'], desc: 'Jadwal sholat & imsakiyah (support nama kota)', tier: 'free' },
            { cmd: ',alquran', aliases: [',quran'], desc: 'Baca ayat Al-Quran + terjemahan Indonesia', tier: 'free' },
            { cmd: ',murottal', aliases: [], desc: 'Putar audio murottal surah Al-Quran', tier: 'free' },
            { cmd: ',tafsir', aliases: [], desc: 'Baca tafsir ringkas ayat Al-Quran', tier: 'free' },
            { cmd: ',asmaulhusna', aliases: [], desc: '99 Asmaul Husna beserta arti', tier: 'free' },
            { cmd: ',doaharian', aliases: [], desc: 'Kumpulan doa harian lengkap', tier: 'free' },
            { cmd: ',niatsholat', aliases: [], desc: 'Niat sholat wajib & sunnah', tier: 'free' },
            { cmd: ',bacaansholat', aliases: [], desc: 'Panduan bacaan sholat lengkap', tier: 'free' },
            { cmd: ',kisahnabi', aliases: [], desc: 'Ringkasan kisah teladan para Nabi', tier: 'free' }
        ]
    },
    {
        key: 'anime',
        label: 'Anime & Blue Archive',
        emoji: '⛩️',
        description: 'Database murid Kivotos, trace anime dari screenshot, Pixiv & gacha.',
        commands: [
            { cmd: ',bachar', aliases: [',schale'], desc: 'Info lengkap murid Blue Archive', tier: 'free' },
            { cmd: ',whatanime', aliases: [',trace'], desc: 'Cari judul anime dari potongan adegan', tier: 'free' },
            { cmd: ',waifu', aliases: [], desc: 'Cari ilustrasi karakter anime (Pixiv/Zerochan/Danbooru)', tier: 'free' },
            { cmd: ',pixiv', aliases: [',next'], desc: 'Jelajahi artwork Pixiv per tag/karakter', tier: 'free' },
            { cmd: ',gacha', aliases: [], desc: 'Gacha ilustrasi karakter', tier: 'free' },
            { cmd: ',anischedule', aliases: [',jadwalanime'], desc: 'Jadwal tayang anime mingguan', tier: 'free' },
            { cmd: ',animeseason', aliases: [], desc: 'Daftar anime ongoing musim ini', tier: 'free' },
            { cmd: ',topanime', aliases: [], desc: 'Peringkat anime terbaik AniList', tier: 'free' },
            { cmd: ',animeinfo', aliases: [',anilist'], desc: 'Detail informasi anime via AniList', tier: 'free' },
            { cmd: ',komik', aliases: [',komiku'], desc: 'Cari, lihat detail & baca chapter komik (PDF) dari Komiku', tier: 'free' },
            { cmd: ',mangadex', aliases: [',mangasearch'], desc: 'Cari informasi manga global di MangaDex', tier: 'free' }
        ]
    },
    {
        key: 'akademik',
        label: 'Akademik, LMS & Supervisi',
        emoji: '🎓',
        description: 'Asisten tugas kuliah/sekolah, PDDIKTI, dan integrasi Web Supervisi Guru.',
        commands: [
            { cmd: ',pddikti', aliases: [',dikti'], desc: 'Cek data mahasiswa, dosen & kampus PDDIKTI', tier: 'free' },
            { cmd: ',nulis', aliases: [',tulis'], desc: 'Render teks ke kertas buku tulis folio', tier: 'free' },
            { cmd: ',humanize', aliases: [], desc: 'Haluskan gaya bahasa teks AI agar natural', tier: 'free' },
            { cmd: ',karyailmiah', aliases: [',jurnal'], desc: 'Asisten penulisan karya ilmiah & review jurnal', tier: 'free' },
            { cmd: ',para', aliases: [',ringkas', ',ide'], desc: 'Parafrase, ringkasan, dan brainstorming ide', tier: 'free' },
            { cmd: ',supervisi', aliases: [',ceknilai'], desc: 'Cek skor & status instrumen dari Web Supervisi', tier: 'free' },
            { cmd: ',podcast', aliases: [], desc: 'Dengarkan audio ulasan evaluasi Supervisi', tier: 'free' },
            { cmd: ',ujian', aliases: [], desc: 'Ikuti ujian LMS langsung di WhatsApp', tier: 'free' },
            { cmd: ',reg_guru', aliases: [',reg_siswa', ',submit_reg'], desc: 'Registrasi akun guru/siswa LMS', tier: 'free' },
            { cmd: ',tambah_soal', aliases: [',list_soal', ',hapus_soal', ',resign'], desc: 'Kelola bank soal LMS', tier: 'free' },
            { cmd: ',divisi', aliases: [',daftar_anggota', ',daftar_tugas'], desc: 'Info divisi & tugas kepanitiaan', tier: 'free' },
            { cmd: ',tambah_panitia', aliases: [',cabut_divisi', ',tambah_tugas', ',selesai_tugas'], desc: 'Kelola anggota & progres panitia', tier: 'free' }
        ]
    },
    {
        key: 'user',
        label: 'Profil, Store & Layanan',
        emoji: '👤',
        description: 'XP/Level, agenda pribadi, store manual grup, top-up QRIS & Jadibot.',
        commands: [
            { cmd: ',profile', aliases: [',profil', ',me', ',level'], desc: 'Kartu profil visual, XP, rank & streak', tier: 'free' },
            { cmd: ',daily', aliases: [',claim'], desc: 'Klaim XP & bonus harian', tier: 'free' },
            { cmd: ',top', aliases: [',leaderboard'], desc: 'Peringkat XP user teratas', tier: 'free' },
            { cmd: ',limit', aliases: [',cekid'], desc: 'Cek sisa token harian & ID WhatsApp', tier: 'free' },
            { cmd: ',remind', aliases: [',todo'], desc: 'Pengingat jadwal & daftar tugas pribadi', tier: 'free' },
            { cmd: ',catatan', aliases: [',note', ',notes'], desc: 'Simpan & kelola catatan pribadi', tier: 'free' },
            { cmd: ',setbirthday', aliases: [',setultah', ',birthday', ',ultah', ',birthdaylist', ',listultah'], desc: 'Pengingat & daftar ulang tahun member', tier: 'free' },
            { cmd: ',list', aliases: [',addlist', ',editlist', ',hapuslist'], desc: 'Katalog informasi & daftar harga grup', tier: 'free' },
            { cmd: ',listproduk', aliases: [',addproduk', ',addstok', ',hapusproduk', ',hapusstok', ',proses', ',done'], desc: 'Manajemen produk & status order manual', tier: 'free' },
            { cmd: ',autobeli', aliases: [',autoorder', ',beliproduk'], desc: 'Beli produk digital otomatis via saldo/QRIS', tier: 'free' },
            { cmd: ',saldo', aliases: [',topupsaldo', ',cekinvoice'], desc: 'Cek & isi saldo toko serta riwayat invoice QRIS', tier: 'free' },
            { cmd: ',topup', aliases: [',beli', ',bukti'], desc: 'Top-up token harian via QRIS dinamis', tier: 'free' },
            { cmd: ',premium', aliases: [], desc: 'Info & aktivasi status VIP Premium', tier: 'free' },
            { cmd: ',jadibot', aliases: [',stopbot'], desc: 'Sewa/jalankan sub-bot di nomormu (+150 limit/hari khusus bot)', tier: 'free' },
            { cmd: ',kepo', aliases: [',snipe'], desc: 'Lihat pesan yang baru dihapus (VIP, bisa pilih kirim ke grup atau DM)', tier: 'vip' },
            { cmd: ',carifitur', aliases: [], desc: 'Cari perintah berdasarkan kata kunci', tier: 'free' },
            { cmd: ',totalfitur', aliases: [], desc: 'Hitung total fitur terdaftar', tier: 'free' },
            { cmd: ',statserver', aliases: [',speedtest', ',scraperhealth'], desc: 'Diagnostik server & kesehatan scraper', tier: 'free' },
            { cmd: ',ping', aliases: [',p'], desc: 'Cek respons bot', tier: 'free' }
        ]
    },
    {
        key: 'owner',
        label: 'Owner & Kontrol Khusus',
        emoji: '👑',
        description: 'Kontrol Minecraft, mood Shiroko, approval transaksi, dan manajemen server.',
        commands: [
            { cmd: ',mc', aliases: [], desc: 'Kontrol Minecraft Bot di server', tier: 'owner' },
            { cmd: ',mood', aliases: [',resetmood'], desc: 'Lihat/reset mood AI Shiroko', tier: 'owner' },
            { cmd: ',setpixai', aliases: [], desc: 'Pasang token PixAI manual ke pool', tier: 'owner' },
            { cmd: ',acc', aliases: [',tolak'], desc: 'Setujui atau tolak bukti pembayaran/registrasi', tier: 'owner' },
            { cmd: ',accinvoice', aliases: [',testgopay'], desc: 'Konfirmasi invoice QRIS & cek status GoBiz', tier: 'owner' },
            { cmd: ',addsewa', aliases: [',delsewa', ',listsewa'], desc: 'Kelola masa sewa grup secara manual', tier: 'owner' },
            { cmd: ',addsaldo', aliases: [',kurangsaldo'], desc: 'Tambah atau kurangi saldo toko user', tier: 'owner' },
            { cmd: ',bcsub', aliases: [], desc: 'Broadcast ke grup yang mengaktifkan ,subscribe', tier: 'owner' },
            { cmd: ',cabut_role', aliases: [], desc: 'Cabut role LMS user', tier: 'owner' },
            { cmd: ',alarmstatus', aliases: [',aktifkanalarm', ',matikanalarm', ',maafshiroko'], desc: 'Kontrol alarm subuh & pengingat', tier: 'owner' },
            { cmd: ',spyrvo', aliases: [], desc: 'Tangkap otomatis View Once grup ke DM Owner (diam-diam)', tier: 'owner' }
        ]
    }
];

function getVisibleCategories(isOwner = false) {
    return CATEGORIES.filter(cat => isOwner || cat.key !== 'owner');
}

function getCategory(query) {
    const q = String(query || '').trim().toLowerCase().replace(/^,/, '');
    if (!q) return null;
    return CATEGORIES.find(cat =>
        cat.key === q ||
        cat.key.replace('_', '') === q.replace(/[\s_-]/g, '') ||
        cat.label.toLowerCase().includes(q)
    ) || null;
}

function getAllCommands(includeOwner = true) {
    const out = [];
    for (const cat of CATEGORIES) {
        if (!includeOwner && cat.key === 'owner') continue;
        for (const item of cat.commands) {
            out.push({ ...item, categoryKey: cat.key, categoryLabel: cat.label, categoryEmoji: cat.emoji });
        }
    }
    return out;
}

function countStats(includeOwner = true) {
    const list = getAllCommands(includeOwner);
    let aliasCount = 0;
    for (const item of list) aliasCount += (item.aliases || []).length;
    return {
        categories: getVisibleCategories(includeOwner).length,
        uniqueCommands: list.length,
        totalWithAliases: list.length + aliasCount
    };
}

function searchCommands(query, { isOwner = false, limit = 12 } = {}) {
    const q = String(query || '').trim().toLowerCase().replace(/^,/, '');
    if (!q) return [];
    const list = getAllCommands(isOwner);
    const scored = [];

    for (const item of list) {
        const names = [item.cmd, ...(item.aliases || [])].map(s => s.toLowerCase().replace(/^,/, ''));
        const desc = item.desc.toLowerCase();
        let score = 0;
        if (names.includes(q)) score = 1.0;
        else if (names.some(n => n.startsWith(q))) score = 0.92;
        else if (names.some(n => n.includes(q))) score = 0.85;
        else if (desc.includes(q)) score = 0.72;
        else {
            const bestSim = Math.max(...names.map(n => similarity(q, n)));
            if (bestSim >= 0.45) score = bestSim * 0.7;
        }
        if (score > 0) scored.push({ ...item, score });
    }

    return scored.sort((a, b) => b.score - a.score).slice(0, limit);
}

function formatUserHeader(userInfo = {}) {
    const { namaUser = 'Sensei', sisaLimit = '-', level = 1, statusPremium = 'Tidak' } = userInfo;
    return [
        '*╔═══「 INFORMASI USER 」*',
        `*║* \`\`\`Nama     : ${namaUser}\`\`\``,
        `*║* \`\`\`Limit    : ${sisaLimit}\`\`\``,
        `*║* \`\`\`Level    : ${level}\`\`\``,
        `*║* \`\`\`Premium  : ${statusPremium}\`\`\``,
        '*╚════════════════════*'
    ].join('\n');
}

function renderCategoryMenu(catKey, userInfo = {}, isOwner = false) {
    const cat = getCategory(catKey);
    if (!cat || (!isOwner && cat.key === 'owner')) return null;

    const lines = [
        formatUserHeader(userInfo),
        '',
        `*╔═══「 ${cat.emoji} ${cat.label.toUpperCase()} 」*`,
        `*║* _${cat.description}_`,
        '*║*'
    ];
    for (const item of cat.commands) {
        const aliasTxt = item.aliases?.length ? ` (${item.aliases.join(', ')})` : '';
        const tierBadge = item.tier === 'vip' ? ' [VIP]' : item.tier === 'owner' ? ' [OWNER]' : '';
        lines.push(`*║* ➸ ${item.cmd}${aliasTxt}${tierBadge}`);
        lines.push(`*║*   ↳ _${item.desc}_`);
    }
    lines.push('*╚════════════════════*');
    lines.push('');
    lines.push('Ketik *,menu* untuk kembali ke daftar kategori, atau *,carifitur <kata>* untuk mencari cepat.');
    return lines.join('\n');
}

function renderMainMenu(userInfo = {}, isOwner = false) {
    const cats = getVisibleCategories(isOwner);
    const stats = countStats(isOwner);
    const lines = [
        formatUserHeader(userInfo),
        '',
        `🐺 *SHIROKO BOT — PUSAT KENDALI* (${stats.uniqueCommands} fitur / ${stats.totalWithAliases} perintah)`,
        'Pilih kategori di bawah dengan mengetik *,menu <kategori>* atau klik tombol menu:',
        ''
    ];
    for (const cat of cats) {
        lines.push(`${cat.emoji} *,menu ${cat.key}* — ${cat.label} (${cat.commands.length})`);
    }
    lines.push('');
    lines.push('📌 *Pintasan Cepat:*');
    lines.push('• *,menu all* — Tampilkan seluruh perintah sekaligus');
    lines.push('• *,carifitur <kata>* — Cari fitur tertentu');
    lines.push('• *,statserver* — Status & performa server');
    return lines.join('\n');
}

function renderAllMenu(userInfo = {}, isOwner = false) {
    const cats = getVisibleCategories(isOwner);
    const lines = [formatUserHeader(userInfo), ''];
    for (const cat of cats) {
        lines.push(`*╠═══「 ${cat.emoji} ${cat.label.toUpperCase()} 」*`);
        for (const item of cat.commands) {
            const aliasTxt = item.aliases?.length ? ` / ${item.aliases.join(' / ')}` : '';
            lines.push(`*║* ➸ ${item.cmd}${aliasTxt}`);
        }
        lines.push('*║*');
    }
    lines.push('*╚════════════════════*');
    lines.push('_Ketik ,carifitur <kata> untuk mencari penjelasan suatu perintah._');
    return lines.join('\n');
}

function getCatalogPayload() {
    const stats = countStats(false);
    return {
        stats,
        categories: getVisibleCategories(false).map(cat => ({
            key: cat.key,
            label: cat.label,
            emoji: cat.emoji,
            description: cat.description,
            count: cat.commands.length,
            commands: cat.commands
        }))
    };
}

module.exports = {
    CATEGORIES,
    getVisibleCategories,
    getCategory,
    getAllCommands,
    countStats,
    searchCommands,
    renderMainMenu,
    renderCategoryMenu,
    renderAllMenu,
    getCatalogPayload
};
