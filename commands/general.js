// ==========================================
// COMMAND: GENERAL — Menu, Ping, Cekid, Limit, Nak Coba
// ==========================================
const { ID_OWNER, JATAH_HARIAN } = require('../config/constants');
const { dbLimit, dbRole, dbCoba, simpanCoba } = require('../config/db');
const prayerService = require('../services/prayer.service');
const afkService = require('../services/afk.service');
const xpService = require('../services/xp.service');
const AIProvider = require('../services/ai/AIProvider');

async function handle(ctx) {
    const { sock, senderId, isOwner, isGroup, from, textClean, textLower, msg, reply, callTarget } = ctx;

    // ==========================================
    // AFK GRUP
    // ==========================================
    if (isGroup && textLower === ',afklist') {
        const rows = afkService.list(from);
        if (!rows.length) { await reply('Nn... Tidak ada anggota yang sedang AFK.'); return true; }
        await sock.sendMessage(from, { text: `*DAFTAR AFK GRUP*\n\n${rows.map((row, i) => `${i + 1}. @${row.userJid.split('@')[0]} — ${row.reason} (${afkService.formatDuration(row.since)})`).join('\n')}`, mentions: rows.map(row => row.userJid) }, { quoted: msg });
        return true;
    }
    if (isGroup && (textLower === ',afk' || textLower.startsWith(',afk '))) {
        const spaceIdx = textClean.indexOf(' ');
        const reason = spaceIdx !== -1 ? textClean.slice(spaceIdx + 1).trim() : 'Sedang AFK';
        afkService.set(from, senderId, reason || 'Sedang AFK');
        await reply(`Nn... Status AFK aktif: *${reason || 'Sedang AFK'}*`);
        return true;
    }
    if (isGroup && textLower === ',back') {
        if (afkService.get(from, senderId)) {
            afkService.clear(ctx.from, senderId);
            await reply('Nn... Selamat datang kembali. Status AFK dihapus.');
        } else await reply('Nn... Kamu tidak sedang AFK.');
        return true;
    }

    // ==========================================
    // CEK ID
    // ==========================================
    if (textLower === ',cekid') {
        let teks = `🔍 *DIAGNOSTIK SISTEM BAILEYS*\n\n*ID Anda:* ${senderId}\n*Status:* ${isOwner ? '👑 OWNER (UNLIMITED)' : '👤 USER BIASA'}\n\n_Nn... Jika token habis, kirim ID Anda kepada Owner._`;
        await reply(teks);
        return true;
    }

    // ==========================================
    // LIMIT
    // ==========================================
    if (textLower === ',limit') {
        if (isOwner) {
            await reply('Nn... Sensei adalah Owner. Token Sensei Unlimited. 🌟');
            return true;
        }
        let sisa = dbLimit[senderId] !== undefined ? dbLimit[senderId] : JATAH_HARIAN;
        await reply(`Nn... Sisa token taktis Sensei hari ini adalah: *${sisa} token*.`);
        return true;
    }

    // ==========================================
    // PING
    // ==========================================
    if ([',ping', ',p'].includes(textLower)) {
        await reply('Nn... Pong. Shiroko standby via Baileys, Sensei.');
        return true;
    }

    // ==========================================
    // NAK COBA (dari Website)
    // ==========================================
    if (textLower === 'nak coba') {
        if (dbCoba[senderId]) {
            await reply(`Nn... Sensei, kamu kan sudah pernah menyapa Shiroko sebelumnya. Jangan diulang terus ya, nanti memorinya penuh. ✨`);
            return true;
        }
        dbCoba[senderId] = true;
        simpanCoba();
        await reply(`Nn... Halo Sensei! Selamat datang di sistem komunikasi Shiroko. 🐺✨\n\nTerima kasih sudah berkunjung dari website resmi kami. Shiroko siap membantu segala keperluan Sensei di sini.\n\nKetik *,menu* untuk melihat perlengkapan taktis Shiroko.`);
        return true;
    }

    // ==========================================
    // JADWAL SALAT & IMSAKIYAH (PRESISI BEKASI)
    // ==========================================
    if ([',jadwal', ',jadwalsholat', ',sholat', ',jadwalsalat', ',salat'].includes(textLower)) {
        const scheduleMsg = await prayerService.getFormattedPrayerSchedule();
        await reply(scheduleMsg);
        return true;
    }

    // ==========================================
    // MENU UTAMA BOT (FORMAT ARISUSOFT KLASIK)
    // ==========================================
    if ([',menu', ',fitur'].includes(textLower)) {
        const namaProfilWa = msg.pushName || (isOwner ? 'Owner' : 'Sensei');
        const namaUser = dbRole[senderId] ? dbRole[senderId].nama : namaProfilWa;
        const sisaLimit = isOwner
            ? 'Unlimited'
            : (dbLimit[senderId] !== undefined ? dbLimit[senderId] : JATAH_HARIAN);

        const profile = xpService.getProfile(senderId);
        const level = xpService.levelFromXp(profile.xp);

        const isPremium = AIProvider.hasActivePremium(senderId, callTarget ? `${callTarget}@s.whatsapp.net` : null);
        const statusPremium = isPremium ? 'Ya' : 'Tidak';

        const teksMenu = `*╔═══「 INFORMASI USER 」*
*║* \`\`\`Nama     : ${namaUser}\`\`\`
*║* \`\`\`Limit    : ${sisaLimit}\`\`\`
*║* \`\`\`Level    : ${level}\`\`\`
*║* \`\`\`Premium  : ${statusPremium}\`\`\`
*╚════════════════════*

*╔═══「 AI ASSISTANT 」*
*║* ➸ ,shiroko
*║* ➸ ,shiroko_pintar
*║* ➸ ,aimode
*║* ➸ ,peran / ,profesi
*║* ➸ ,lupa
*║* ➸ ,chat
*║* ➸ ,bini / ,mybini
*║* ➸ ,gantiwaifu
*║* ➸ ,waifustatus
*║* ➸ ,stopwaifu
*║* 
*╠═══「 DOWNLOADER & SOSMED 」*
*║* ➸ ,dl (AIO Auto Downloader)
*║* ➸ ,ig / ,reels
*║* ➸ ,yt / ,ytmp4 / ,ytmp3
*║* ➸ ,pin / ,pindl (URL / Cari)
*║* ➸ ,fb / ,facebook
*║* ➸ ,tw / ,twitter
*║* ➸ ,capcut
*║* ➸ ,spotify
*║* ➸ ,mediafire
*║* ➸ ,tiktok / ,tt (Interaktif)
*║* 
*╠═══「 STIKER & KREATIF VIRAL 」*
*║* ➸ ,qc (Quote Chat to Sticker)
*║* ➸ ,brat / ,bratvid
*║* ➸ ,emojimix / ,emix
*║* ➸ ,stiker
*║* ➸ ,toimg
*║* ➸ ,tovideo
*║* ➸ ,meme
*║* ➸ ,wm
*║* 
*╠═══「 TOOLS & UTILITY 」*
*║* ➸ ,rvo (Read View Once)
*║* ➸ ,tourl (Upload to Catbox)
*║* ➸ ,whatmusic / ,shazam
*║* ➸ ,ssweb
*║* ➸ ,tempmail
*║* ➸ ,pdf2jpg
*║* 
*╠═══「 CALL & MUSIC 」*
*║* ➸ ,callai
*║* ➸ ,callstatus
*║* ➸ ,hangup
*║* ➸ ,play
*║* ➸ ,pause
*║* ➸ ,resume
*║* ➸ ,skip
*║* ➸ ,stopmusic
*║* ➸ ,queue
*║* 
*╠═══「 MINI GAMES & KUIS 」*
*║* ➸ ,game
*║* ➸ ,caklontong
*║* ➸ ,family100
*║* ➸ ,tod / ,truth / ,dare
*║* ➸ ,bucin / ,gombal
*║* ➸ ,tebakgambar
*║* ➸ ,tebaklagu
*║* ➸ ,tebaklirik
*║* ➸ ,tebakkata
*║* ➸ ,siapakahaku
*║* ➸ ,asahotak
*║* ➸ ,susunkata
*║* ➸ ,tekateki
*║* ➸ ,tebakhewan
*║* ➸ ,tebakfilm
*║* ➸ ,tebaktebakan
*║* ➸ ,jawab
*║* ➸ ,hint
*║* ➸ ,nyerah
*║* ➸ ,stopgame
*║* 
*╠═══「 AKADEMIK 」*
*║* ➸ ,pddikti (Cek Mahasiswa/Dosen/PT)
*║* ➸ ,nulis (Tulis Kertas Folio)
*║* ➸ ,humanize (AI Anti-Detector)
*║* ➸ ,karyailmiah
*║* ➸ ,jurnal
*║* ➸ ,para
*║* ➸ ,ringkas
*║* ➸ ,ide
*║* 
*╠═══「 ANIME & BLUE ARCHIVE 」*
*║* ➸ ,bachar / ,schale (Info Murid Kivotos)
*║* ➸ ,whatanime (Trace.moe)
*║* ➸ ,waifu <karakter> (Pixiv/Zerochan/Danbooru)
*║* ➸ ,pixiv <karakter> / ,next
*║* ➸ ,gacha
*║* 
*╠═══「 USER & LEVELING 」*
*║* ➸ ,profile
*║* ➸ ,level
*║* ➸ ,daily
*║* ➸ ,top
*║* ➸ ,limit
*║* ➸ ,cekid
*║* ➸ ,afk
*║* ➸ ,back
*║* ➸ ,afklist
*║* 
*╠═══「 PENGINGAT & AGENDA 」*
*║* ➸ ,remind
*║* ➸ ,todo
*║* 
*╠═══「 MEDIA & AI GENERATOR 」*
*║* ➸ ,gambar
*║* ➸ ,pixai
*║* ➸ ,api-pixai / ,pixailink
*║* ➸ ,cekpixai
*║* ➸ ,buatpixai
*║* ➸ ,tts
*║* ➸ ,suara
*║* ➸ ,dengar
*║* ➸ ,transkrip
*║* ➸ ,hd
*║* 
*╠═══「 MANAJEMEN GRUP 」*
*║* ➸ ,antijudol (Anti Slot & Phishing)
*║* ➸ ,gempa (Info Gempa BMKG)
*║* ➸ ,infogc
*║* ➸ ,listadmin
*║* ➸ ,tagall
*║* ➸ ,hidetag
*║* ➸ ,closegc
*║* ➸ ,opengc
*║* ➸ ,warn
*║* ➸ ,warnings
*║* ➸ ,unwarn
*║* ➸ ,resetwarn
*║* ➸ ,setwarnlimit
*║* ➸ ,autokickwarn
*║* ➸ ,antispam
*║* ➸ ,antilink
*║* ➸ ,welcome
*║* ➸ ,goodbye
*║* ➸ ,setwelcome
*║* ➸ ,setgoodbye
*║* 
*╠═══「 LMS & SUPERVISI 」*
*║* ➸ ,supervisi
*║* ➸ ,ceknilai
*║* ➸ ,podcast
*║* ➸ ,ujian
*║* ➸ ,reg_guru
*║* ➸ ,reg_siswa
*║* ➸ ,submit_reg
*║* ➸ ,tambah_soal
*║* ➸ ,list_soal
*║* ➸ ,hapus_soal
*║* ➸ ,resign
*║* 
*╠═══「 KEPANITIAAN 」*
*║* ➸ ,divisi
*║* ➸ ,daftar_anggota
*║* ➸ ,daftar_tugas
*║* ➸ ,tambah_panitia
*║* ➸ ,cabut_divisi
*║* ➸ ,tambah_tugas
*║* ➸ ,selesai_tugas
*║* 
*╠═══「 VIP & JADIBOT 」*
*║* ➸ ,premium
*║* ➸ ,topup
*║* ➸ ,beli
*║* ➸ ,bukti
*║* ➸ ,jadibot
*║* ➸ ,stopbot
*║* ➸ ,kepo / ,snipe
*║* 
*╠═══「 INFORMASI UMUM 」*
*║* ➸ ,jadwal
*║* ➸ ,ping
*║* ➸ ,menu / ,fitur
*║* 
${isOwner ? `*╠═══「 KHUSUS OWNER 」*
*║* ➸ ,mc
*║* ➸ ,mood
*║* ➸ ,resetmood
*║* ➸ ,setpixai
*║* ➸ ,cabut_role
*║* ➸ ,alarmstatus
*║* ➸ ,aktifkanalarm / ,maafshiroko
*║* ➸ ,matikanalarm
*║* ➸ ,testsalat
*║* ➸ ,testsubuh
*║* ➸ ,acc
*║* ➸ ,tolak
*║* 
` : ''}*╚═══▼△▼△▼△▼△▼*`;

        await reply(teksMenu);
        return true;
    }

    return false;
}

module.exports = { handle };
