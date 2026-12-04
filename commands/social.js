// ==========================================
// COMMAND: SOCIAL — Anonymous Chat (,anon) & Confess / Menfess (,confess)
// ==========================================
const anonService = require('../services/anonymous.service');
const { handleUserError } = require('../utils/error-handler');

async function handle(ctx) {
    const { sock, from, senderId, isGroup, textClean, textLower, reply, msg } = ctx;
    const cmd = textLower.split(/\s+/)[0];

    // 1. ANONYMOUS CHAT (Khusus Private Chat / DM)
    if ([',anon', ',startanon'].includes(cmd)) {
        if (isGroup) { await reply('🤫 Anonymous Chat hanya bisa dimainkan melalui Private Chat (Japri) bot.'); return true; }
        const res = anonService.startMatch(senderId);
        if (res.status === 'ALREADY_PAIRED') {
            await reply('💬 Kamu masih terhubung dengan partner! Ketik *,nextanon* untuk ganti atau *,stopanon* untuk berhenti.');
        } else if (res.status === 'PAIRED') {
            await reply('🎉 *PARTNER DITEMUKAN!* Mulai mengobrol sekarang.\nKetik *,nextanon* cari baru • *,stopanon* keluar • *,sendkontak* bagikan kontak.');
            await sock.sendMessage(res.partner, { text: '🎉 *PARTNER ANONIM DITEMUKAN!* Mulai mengobrol sekarang.\nKetik *,nextanon* • *,stopanon* • *,sendkontak*' });
        } else {
            await reply('⏳ Menunggu partner lain bergabung... Kamu akan otomatis terhubung saat ada pengguna lain mengetik *,anon*.');
        }
        return true;
    }

    if (cmd === ',stopanon') {
        if (isGroup) return false;
        const partner = anonService.stopMatch(senderId);
        await reply('🛑 Kamu keluar dari sesi Anonymous Chat.');
        if (partner) await sock.sendMessage(partner, { text: '🚪 Partner telah meninggalkan obrolan. Ketik *,anon* untuk mencari lagi.' });
        return true;
    }

    if (cmd === ',nextanon') {
        if (isGroup) return false;
        const oldPartner = anonService.stopMatch(senderId);
        if (oldPartner) await sock.sendMessage(oldPartner, { text: '🚪 Partner mencari teman ngobrol baru. Ketik *,anon* untuk mencari lagi.' });
        const res = anonService.startMatch(senderId);
        if (res.status === 'PAIRED') {
            await reply('🎉 *PARTNER BARU DITEMUKAN!* Mulai mengobrol!');
            await sock.sendMessage(res.partner, { text: '🎉 *PARTNER ANONIM DITEMUKAN!* Mulai mengobrol!' });
        } else {
            await reply('⏳ Mencari partner baru...');
        }
        return true;
    }

    if (cmd === ',sendkontak') {
        if (isGroup) return false;
        const partner = anonService.getPartner(senderId);
        if (!partner) { await reply('Nn... Kamu belum terhubung dengan partner anonim.'); return true; }
        const num = senderId.split('@')[0];
        await sock.sendMessage(partner, { text: `📇 Partner membagikan kontaknya:\nNama: *${msg.pushName || 'Anonim'}*\nNomor: wa.me/${num}` });
        await reply('✅ Kontakmu telah dikirim ke partner anonim.');
        return true;
    }

    // 2. CONFESS / MENFESS (,confess, ,menfess, ,balasconfess)
    if ([',confess', ',menfess'].includes(cmd)) {
        const body = textClean.slice(cmd.length).trim();
        const parts = body.split('|').map(s => s.trim());
        if (parts.length < 3) {
            await reply('💌 Format: *,confess 628xxx | Nama Samaran | Pesan rahasiamu*');
            return true;
        }
        const targetJid = anonService.normalizePhoneJid(parts[0]);
        if (!targetJid) { await reply('❌ Nomor tujuan tidak valid.'); return true; }
        const waitSec = anonService.recordConfessCooldown(senderId, 60000);
        if (waitSec > 0) { await reply(`⏳ Tunggu *${waitSec} detik* lagi sebelum mengirim confess berikutnya.`); return true; }

        const alias = parts[1].slice(0, 40) || 'Pengagum Rahasia';
        const message = parts.slice(2).join(' | ').slice(0, 1500);
        try {
            await sock.sendMessage(targetJid, {
                text: `💌 *PESAN CONFESS / MENFESS*\n\n*Dari:* ${alias}\n*Pesan:*\n"${message}"\n\n_Ingin membalas? Ketik *,balasconfess <pesan balasan>*_`
            });
            anonService.setConfessSender(targetJid, senderId);
            await reply(`✅ Pesan confess dari *${alias}* berhasil dikirim secara anonim!`);
        } catch (err) {
            await reply(handleUserError('SOCIAL:CONFESS', err, '❌ Gagal mengirim pesan confess. Pastikan nomor tujuan aktif di WhatsApp.'));
        }
        return true;
    }

    if (cmd === ',balasconfess') {
        const replyMsg = textClean.slice(',balasconfess'.length).trim();
        const originalSender = anonService.getConfessSender(senderId);
        if (!originalSender) { await reply('💌 Belum ada pesan confess yang bisa dibalas.'); return true; }
        if (!replyMsg) { await reply('Format: *,balasconfess <isi balasan>*'); return true; }
        await sock.sendMessage(originalSender, { text: `💌 *BALASAN CONFESS DITERIMA!*\n\n"${replyMsg}"` });
        await reply('✅ Balasan confessmu telah dikirim ke pengirim rahasia.');
        return true;
    }

    // Relay chat anonim (hanya di DM saat sedang berpasangan & bukan command)
    if (!isGroup && !textLower.startsWith(',')) {
        const partner = anonService.getPartner(senderId);
        if (partner && textClean) {
            await sock.sendMessage(partner, { text: `💬 *Anon:* ${textClean}` });
            return true;
        }
    }

    return false;
}

module.exports = { handle };
