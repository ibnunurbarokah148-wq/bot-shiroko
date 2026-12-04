// ==========================================
// COMMAND: VISUAL CANVAS GENERATORS (,balogo, ,carbon, ,iqc, ,faketweet, ,fakechat)
// ==========================================
const canvasService = require('../services/canvas.service');
const axios = require('axios');
const { handleUserError } = require('../utils/error-handler');

async function getAvatarBuffer(sock, jid) {
    if (!sock || !jid || typeof sock.profilePictureUrl !== 'function') return null;
    try {
        const url = await sock.profilePictureUrl(jid, 'image');
        if (!url) return null;
        const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 8000 });
        return Buffer.from(res.data);
    } catch {
        return null;
    }
}

async function handle(ctx) {
    const { sock, msg, from, senderId, textClean, textLower, reply, quotedText, quotedParticipant } = ctx;
    const cmd = textLower.split(/\s+/)[0];
    const body = textClean.slice(cmd.length).trim();

    if (cmd === ',balogo') {
        let left = 'Blue';
        let right = 'Archive';
        if (body.includes('|')) {
            const [l, r] = body.split('|');
            left = l.trim() || 'Blue';
            right = r.trim() || 'Archive';
        } else if (body) {
            const parts = body.split(/\s+/);
            if (parts.length >= 2) {
                left = parts[0];
                right = parts.slice(1).join(' ');
            } else {
                left = parts[0];
                right = 'Archive';
            }
        }
        try {
            const png = await canvasService.renderBlueArchiveLogo(left, right);
            await sock.sendMessage(from, { image: png, caption: `✨ *Blue Archive Logo*\n${left} ${right}` }, { quoted: msg });
        } catch (err) {
            await reply(handleUserError('CANVAS:BALOGO', err, '❌ Gagal merender logo. Silakan coba lagi nanti.'));
        }
        return true;
    }

    if ([',carbon', ',codesnap'].includes(cmd)) {
        const code = body || quotedText;
        if (!code) {
            await reply('💻 Format: *,carbon <potongan kode>* (atau reply pesan kode).');
            return true;
        }
        try {
            const png = await canvasService.renderCarbonCode(code, 'code');
            await sock.sendMessage(from, { image: png, caption: '💻 *CodeSnap Rendered*' }, { quoted: msg });
        } catch (err) {
            await reply(handleUserError('CANVAS:CARBON', err, '❌ Gagal merender kode. Silakan coba lagi nanti.'));
        }
        return true;
    }

    if (cmd === ',iqc') {
        const text = body || quotedText;
        if (!text) {
            await reply('💬 Format: *,iqc <teks kutipan>*');
            return true;
        }
        try {
            const nowWib = new Date().toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' });
            const png = await canvasService.renderIqcCard(text, nowWib);
            await sock.sendMessage(from, { image: png }, { quoted: msg });
        } catch (err) {
            await reply(handleUserError('CANVAS:IQC', err, '❌ Gagal membuat iQC. Silakan coba lagi nanti.'));
        }
        return true;
    }

    if (cmd === ',faketweet') {
        const parts = body.split('|').map(s => s.trim());
        if (parts.length < 2) {
            await reply('🐦 Format: *,faketweet Nama | username | isi tweet*\nAtau: *,faketweet Nama | isi tweet*');
            return true;
        }
        const name = parts[0];
        const handleName = parts.length >= 3 ? parts[1] : name.toLowerCase().replace(/\s+/g, '');
        const tweetText = parts.length >= 3 ? parts.slice(2).join(' | ') : parts[1];
        try {
            const avatar = await getAvatarBuffer(sock, quotedParticipant || senderId);
            const png = await canvasService.renderFakeTweet({ name, handle: handleName, text: tweetText, avatarBuffer: avatar });
            await sock.sendMessage(from, { image: png, caption: '_Parodi generator_' }, { quoted: msg });
        } catch (err) {
            await reply(handleUserError('CANVAS:FAKETWEET', err, '❌ Gagal membuat Fake Tweet. Silakan coba lagi nanti.'));
        }
        return true;
    }

    if (cmd === ',fakechat') {
        const parts = body.split('|').map(s => s.trim());
        const name = parts.length >= 2 ? parts[0] : (msg.pushName || 'Sensei');
        const chatText = parts.length >= 2 ? parts.slice(1).join(' | ') : (body || quotedText);
        if (!chatText) {
            await reply('💬 Format: *,fakechat Nama | isi chat*');
            return true;
        }
        try {
            const avatar = await getAvatarBuffer(sock, quotedParticipant || senderId);
            const png = await canvasService.renderFakeChat({ name, text: chatText, avatarBuffer: avatar });
            await sock.sendMessage(from, { image: png, caption: '_Parodi generator_' }, { quoted: msg });
        } catch (err) {
            await reply(handleUserError('CANVAS:FAKECHAT', err, '❌ Gagal membuat Fake Chat. Silakan coba lagi nanti.'));
        }
        return true;
    }

    if (cmd === ',musiccard') {
        const parts = body.split('|').map(s => s.trim());
        if (!parts[0]) {
            await reply('🎵 Format: *,musiccard Judul Lagu | Artis | Album*\n(Opsional: kirim/reply gambar untuk cover art)');
            return true;
        }
        try {
            let coverBuffer = null;
            if (ctx.isQuoted && ctx.quotedType === 'imageMessage') {
                coverBuffer = await ctx.downloadMediaBaileys(ctx.quotedMsg.imageMessage, 'image').catch(() => null);
            } else if (ctx.msgType === 'imageMessage') {
                coverBuffer = await ctx.downloadMediaBaileys(ctx.normalizedMessage?.imageMessage || msg.message?.imageMessage, 'image').catch(() => null);
            }
            const png = await canvasService.renderMusicCard({
                title: parts[0],
                artist: parts[1] || 'Unknown Artist',
                album: parts[2] || 'Shiroko Hi-Fi',
                coverBuffer
            });
            await sock.sendMessage(from, { image: png, caption: `🎵 *${parts[0]}* — ${parts[1] || 'Unknown Artist'}` }, { quoted: msg });
        } catch (err) {
            await reply(handleUserError('CANVAS:MUSICCARD', err, '❌ Gagal membuat Music Card. Silakan coba lagi nanti.'));
        }
        return true;
    }

    if (cmd === ',ship') {
        const mentioned = ctx.mentionedJid || [];
        const parts = body ? body.split('|').map(s => s.trim()).filter(Boolean) : [];
        let jid1 = mentioned[0] || senderId;
        let jid2 = mentioned[1] || ctx.quotedParticipant || null;
        const name1 = parts[0] || `@${jid1.split('@')[0]}`;
        const name2 = parts[1] || (jid2 ? `@${jid2.split('@')[0]}` : 'Shiroko');
        if (!parts.length && !jid2) {
            await reply('💘 Format: *,ship @user1 @user2* atau *,ship Nama 1 | Nama 2*');
            return true;
        }
        try {
            const [avatar1, avatar2] = await Promise.all([
                getAvatarBuffer(sock, jid1),
                jid2 ? getAvatarBuffer(sock, jid2) : Promise.resolve(null)
            ]);
            const seed = (name1 + '|' + name2).toLowerCase().split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
            const percent = (seed % 91) + 10;
            const png = await canvasService.renderShipCard({ name1, name2, avatar1, avatar2, percent });
            await sock.sendMessage(from, { image: png, caption: `💘 Kecocokan *${name1}* & *${name2}*: *${percent}%*` }, { quoted: msg });
        } catch (err) {
            await reply(handleUserError('CANVAS:SHIP', err, '❌ Gagal membuat Ship Card. Silakan coba lagi nanti.'));
        }
        return true;
    }

    if ([',wanted', ',wasted', ',triggered'].includes(cmd)) {
        const effect = cmd.slice(1);
        try {
            let imgBuf = null;
            if (ctx.isQuoted && ctx.quotedType === 'imageMessage') {
                imgBuf = await ctx.downloadMediaBaileys(ctx.quotedMsg.imageMessage, 'image');
            } else if (ctx.msgType === 'imageMessage') {
                imgBuf = await ctx.downloadMediaBaileys(ctx.normalizedMessage?.imageMessage || msg.message?.imageMessage, 'image');
            } else {
                const target = ctx.mentionedJid?.[0] || quotedParticipant || senderId;
                imgBuf = await getAvatarBuffer(sock, target);
            }
            if (!imgBuf) {
                await reply(`🖼️ Kirim/reply foto atau mention user dengan caption *${cmd}*!`);
                return true;
            }
            const png = await canvasService.renderOverlayEffect({ imageBuffer: imgBuf, effect });
            await sock.sendMessage(from, { image: png, caption: `✨ Efek *${effect.toUpperCase()}*` }, { quoted: msg });
        } catch (err) {
            await reply(handleUserError(`CANVAS:${effect.toUpperCase()}`, err, `❌ Gagal menerapkan efek ${effect}. Silakan coba lagi nanti.`));
        }
        return true;
    }

    if (cmd === ',fakenotifwa') {
        const parts = body.split('|').map(s => s.trim());
        const name = parts.length >= 2 ? parts[0] : (msg.pushName || 'Shiroko');
        const message = parts.length >= 2 ? parts.slice(1).join(' | ') : (body || quotedText);
        if (!message) {
            await reply('📱 Format: *,fakenotifwa Nama | Isi Pesan*');
            return true;
        }
        try {
            const avatar = await getAvatarBuffer(sock, quotedParticipant || senderId);
            const png = await canvasService.renderFakeNotifWa({ name, message, avatarBuffer: avatar });
            await sock.sendMessage(from, { image: png, caption: '_Parodi notifikasi_' }, { quoted: msg });
        } catch (err) {
            await reply(handleUserError('CANVAS:FAKENOTIF', err, '❌ Gagal membuat Fake Notif WA. Silakan coba lagi nanti.'));
        }
        return true;
    }

    if (cmd === ',sertifikat') {
        const parts = body.split('|').map(s => s.trim());
        if (parts.length < 2) {
            await reply('🏆 Format: *,sertifikat Judul | Nama Penerima | Keterangan*');
            return true;
        }
        try {
            const png = await canvasService.renderCertificate({
                title: parts[0],
                recipient: parts[1],
                reason: parts[2] || 'Atas pencapaian dan kontribusi terbaiknya.'
            });
            await sock.sendMessage(from, { image: png, caption: `🏆 *${parts[0]}* — ${parts[1]}` }, { quoted: msg });
        } catch (err) {
            await reply(handleUserError('CANVAS:SERTIFIKAT', err, '❌ Gagal membuat sertifikat. Silakan coba lagi nanti.'));
        }
        return true;
    }

    return false;
}

module.exports = { handle };
