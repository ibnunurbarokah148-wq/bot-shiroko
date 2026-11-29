// ==========================================
// COMMAND: VISUAL CANVAS GENERATORS (,balogo, ,carbon, ,iqc, ,faketweet, ,fakechat)
// ==========================================
const canvasService = require('../services/canvas.service');
const axios = require('axios');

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
            await reply(`❌ Gagal merender logo: ${err.message}`);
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
            await reply(`❌ Gagal merender kode: ${err.message}`);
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
            await reply(`❌ Gagal membuat iQC: ${err.message}`);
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
            await reply(`❌ Gagal membuat Fake Tweet: ${err.message}`);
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
            await reply(`❌ Gagal membuat Fake Chat: ${err.message}`);
        }
        return true;
    }

    return false;
}

module.exports = { handle };
