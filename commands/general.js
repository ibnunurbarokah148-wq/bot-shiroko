// ==========================================
// COMMAND: GENERAL — Menu, Ping, Cekid, Limit, Nak Coba
// ==========================================
const { ID_OWNER, JATAH_HARIAN } = require('../config/constants');
const { dbLimit, dbRole, dbCoba, dbPremium, simpanCoba } = require('../config/db');
const prayerService = require('../services/prayer.service');
const afkService = require('../services/afk.service');
const xpService = require('../services/xp.service');

async function handle(ctx) {
    const { sock, senderId, isOwner, isGroup, from, textClean, textLower, msg, reply } = ctx;

    // ==========================================
    // AFK GRUP
    // ==========================================
    if (isGroup && ['!afklist', ',afklist'].includes(textLower)) {
        const rows = afkService.list(from);
        if (!rows.length) { await reply('Nn... Tidak ada anggota yang sedang AFK.'); return true; }
        await sock.sendMessage(from, { text: `*DAFTAR AFK GRUP*\n\n${rows.map((row, i) => `${i + 1}. @${row.userJid.split('@')[0]} — ${row.reason} (${afkService.formatDuration(row.since)})`).join('\n')}`, mentions: rows.map(row => row.userJid) }, { quoted: msg });
        return true;
    }
    if (isGroup && (['!afk', ',afk'].includes(textLower) || textLower.startsWith('!afk ') || textLower.startsWith(',afk '))) {
        const spaceIdx = textClean.indexOf(' ');
        const reason = spaceIdx !== -1 ? textClean.slice(spaceIdx + 1).trim() : 'Sedang AFK';
        afkService.set(from, senderId, reason || 'Sedang AFK');
        await reply(`Nn... Status AFK aktif: *${reason || 'Sedang AFK'}*`);
        return true;
    }
    if (isGroup && ['!back', ',back'].includes(textLower)) {
        if (afkService.get(from, senderId)) {
            afkService.clear(ctx.from, senderId);
            await reply('Nn... Selamat datang kembali. Status AFK dihapus.');
        } else await reply('Nn... Kamu tidak sedang AFK.');
        return true;
    }

    // ==========================================
    // CEK ID
    // ==========================================
    if (['!cekid', ',cekid'].includes(textLower)) {
        let teks = `🔍 *DIAGNOSTIK SISTEM BAILEYS*\n\n*ID Anda:* ${senderId}\n*Status:* ${isOwner ? '👑 OWNER (UNLIMITED)' : '👤 USER BIASA'}\n\n_Nn... Jika token habis, kirim ID Anda kepada Owner._`;
        await reply(teks);
        return true;
    }

    // ==========================================
    // LIMIT
    // ==========================================
    if (['!limit', ',limit'].includes(textLower)) {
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
    if (['!ping', ',ping', '!p', ',p'].includes(textLower)) {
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
    if (['!jadwal', '!jadwalsholat', '!sholat', '!jadwalsalat', '!salat',
         ',jadwal', ',jadwalsholat', ',sholat', ',jadwalsalat', ',salat'].includes(textLower)) {
        const scheduleMsg = await prayerService.getFormattedPrayerSchedule();
        await reply(scheduleMsg);
        return true;
    }

    // ==========================================
    // MENU UTAMA BOT (FORMAT ARISUSOFT KLASIK)
    // ==========================================
    if (['!menu', '!fitur', ',menu', ',fitur'].includes(textLower)) {
        const namaProfilWa = msg.pushName || (isOwner ? 'Owner' : 'Sensei');
        const namaUser = dbRole[senderId] ? dbRole[senderId].nama : namaProfilWa;
        const sisaLimit = isOwner
            ? 'Unlimited'
            : (dbLimit[senderId] !== undefined ? dbLimit[senderId] : JATAH_HARIAN);

        const profile = xpService.getProfile(senderId);
        const level = xpService.levelFromXp(profile.xp);

        const dbEntry = dbPremium[senderId];
        const isPremium = dbEntry && (typeof dbEntry === 'boolean' || dbEntry > Date.now());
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
*║* ➸ ,lupa
*║* ➸ ,chat
*║* ➸ ,bini
*║* ➸ ,mybini
*║* ➸ ,waifustatus
*║* ➸ ,stopwaifu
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
*║* ➸ ,cekpixai
*║* ➸ ,buatpixai
*║* ➸ ,tts
*║* ➸ ,suara
*║* ➸ ,dengar
*║* ➸ ,transkrip
*║* ➸ ,stiker
*║* ➸ ,toimg
*║* ➸ ,wm
*║* ➸ ,hd
*║* ➸ ,meme
*║* ➸ ,pdf2jpg
*║* ➸ ,tiktok
*║* 
*╠═══「 ANIME & DATA INTEL 」*
*║* ➸ ,pixiv
*║* ➸ ,waifu
*║* ➸ ,gacha
*║* ➸ ,neko
*║* 
*╠═══「 MANAJEMEN GRUP 」*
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
*╠═══「 AKADEMIK & TUGAS 」*
*║* ➸ ,karyailmiah
*║* ➸ ,jurnal
*║* ➸ ,para
*║* ➸ ,ringkas
*║* ➸ ,ide
*║* ➸ ,simpan_tugas
*║* ➸ ,tugas
*║* ➸ ,hapus_tugas
*║* 
*╠═══「 LMS & SUPERVISI 」*
*║* ➸ ,supervisi
*║* ➸ ,ceknilai
*║* ➸ ,podcast
*║* ➸ ,ujian
*║* ➸ ,reg_guru
*║* ➸ ,reg_siswa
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
*║* ➸ ,bukti
*║* ➸ ,jadibot
*║* ➸ ,stopbot
*║* ➸ ,kepo
*║* 
*╠═══「 INFORMASI UMUM 」*
*║* ➸ ,jadwal
*║* ➸ ,ping
*║* 
${isOwner ? `*╠═══「 KHUSUS OWNER 」*
*║* ➸ ,mc
*║* ➸ ,mood
*║* ➸ ,resetmood
*║* ➸ ,setpixai
*║* ➸ ,alarmstatus
*║* ➸ ,aktifkanalarm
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
