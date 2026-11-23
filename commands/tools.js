// ==========================================
// COMMAND: TOOLS & UTILITY WHATSAPP
// Handler: ,rvo, ,tourl, ,ssweb, ,tempmail, ,whatmusic
// ==========================================
const axios = require('axios');
const FormData = require('form-data');
const { cekDanPotongLimit, kembalikanLimit } = require('../config/db');
const { transcribeAudio } = require('../services/ai/media.service');

const userTempMail = new Map();

function generateCorsToken(length = 15) {
    const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let result = '';
    for (let i = 0; i < length; i++) {
        result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return result;
}

function buildTempMailHeaders() {
    return {
        'Content-Type': 'application/json',
        'Application-Name': 'web',
        'Application-Version': '4.0.0',
        'X-CORS-Header': generateCorsToken(),
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
        'Referer': 'https://temp-mail.io/'
    };
}

async function createTempMail() {
    const { data } = await axios.post(
        'https://api.internal.temp-mail.io/api/v3/email/new',
        { min_name_length: 10, max_name_length: 12 },
        { headers: buildTempMailHeaders(), timeout: 20000 }
    );
    if (!data?.email) throw new Error('Gagal membuat email baru');
    return data.email;
}

async function getTempMailMessages(email) {
    const cleanEmail = String(email || '').trim();
    const { data } = await axios.get(
        `https://api.internal.temp-mail.io/api/v3/email/${cleanEmail}/messages`,
        { headers: buildTempMailHeaders(), timeout: 20000 }
    );
    return Array.isArray(data) ? data : [];
}

async function uploadToCatbox(buffer, filename = 'file.bin') {
    const form = new FormData();
    form.append('reqtype', 'fileupload');
    form.append('fileToUpload', buffer, { filename });

    const { data } = await axios.post('https://catbox.moe/user/api.php', form, {
        headers: form.getHeaders(),
        timeout: 45000
    });

    if (typeof data === 'string' && data.startsWith('http')) {
        return { host: 'Catbox (Permanen)', url: data.trim() };
    }
    throw new Error('Gagal mengunggah ke Catbox');
}

async function uploadToLitterbox(buffer, filename = 'file.bin') {
    const form = new FormData();
    form.append('reqtype', 'fileupload');
    form.append('time', '72h');
    form.append('fileToUpload', buffer, { filename });

    const { data } = await axios.post('https://litterbox.catbox.moe/resources/internals/api.php', form, {
        headers: form.getHeaders(),
        timeout: 45000
    });

    if (typeof data === 'string' && data.startsWith('http')) {
        return { host: 'Litterbox (72 Jam)', url: data.trim() };
    }
    throw new Error('Gagal mengunggah ke Litterbox');
}

async function uploadToQuax(buffer, filename = 'file.bin') {
    const form = new FormData();
    form.append('file', buffer, { filename });

    const { data } = await axios.post('https://qu.ax/upload.php', form, {
        headers: form.getHeaders(),
        timeout: 45000
    });

    if (data?.success && Array.isArray(data.files) && data.files[0]?.url) {
        return { host: 'Qu.ax (Permanen)', url: data.files[0].url };
    }
    throw new Error('Gagal mengunggah ke Qu.ax');
}

async function uploadMediaMultiHost(buffer, filename = 'file.bin') {
    const uploaders = [uploadToCatbox, uploadToQuax, uploadToLitterbox];
    let lastErr = null;
    for (const fn of uploaders) {
        try {
            return await fn(buffer, filename);
        } catch (err) {
            lastErr = err;
        }
    }
    throw lastErr || new Error('Semua server upload sedang sibuk');
}

async function handle(ctx) {
    const { sock, msg, from, senderId, textClean, isQuoted, quotedMsg, quotedType, reply, downloadMediaBaileys } = ctx;

    const parts = textClean.trim().split(/\s+/);
    const command = parts[0].toLowerCase();
    const args = parts.slice(1);

    // ==========================================
    // 1. READ VIEW ONCE (,rvo)
    // ==========================================
    if ([',rvo', ',readviewonce', ',readvo', ',readview'].includes(command)) {
        if (!isQuoted) {
            await reply('Nn... Balas (reply) pesan sekali lihat (View Once) dengan *,rvo* untuk membukanya.');
            return true;
        }

        const isEmptyViewOnce = ['viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension'].includes(quotedType);
        const isMedia = ['imageMessage', 'videoMessage', 'ptvMessage', 'audioMessage'].includes(quotedType);
        if (!isMedia && !isEmptyViewOnce) {
            await reply('Nn... Pesan yang di-reply bukan media (foto, video, atau voice note).');
            return true;
        }

        const mediaObj = isMedia ? quotedMsg?.[quotedType] : null;
        const hasMediaKey = Boolean(
            mediaObj?.mediaKey &&
            (typeof mediaObj.mediaKey === 'string'
                ? mediaObj.mediaKey.length > 0
                : (mediaObj.mediaKey.byteLength ?? mediaObj.mediaKey.length ?? Object.keys(mediaObj.mediaKey).length) > 0)
        );
        if (isEmptyViewOnce || !hasMediaKey || !(mediaObj?.url || mediaObj?.directPath)) {
            await reply('Nn... Media sekali lihat tidak bisa dibuka karena kunci medianya tidak tersedia (mungkin pesan dikirim sebelum bot aktif, sudah dibuka sebelum bot menerimanya, atau sudah kedaluwarsa dari cache/server WhatsApp).');
            return true;
        }

        await reply('Nn... Sedang mengekstraksi media sekali lihat... ⏳');
        try {
            const mediaType = quotedType === 'imageMessage'
                ? 'image'
                : (quotedType === 'videoMessage' || quotedType === 'ptvMessage')
                    ? 'video'
                    : 'audio';
            const buffer = await downloadMediaBaileys(mediaObj, mediaType);

            const authorJid = ctx.quotedParticipant || senderId;
            const caption = `👁️ *Pesan Sekali Lihat (View Once)*\n\n*Pengirim:* @${String(authorJid).split('@')[0]}\n*Caption Asli:* ${mediaObj?.caption || '-'}`;

            if (mediaType === 'image') {
                await sock.sendMessage(from, { image: buffer, caption, mentions: [authorJid] }, { quoted: msg });
            } else if (mediaType === 'video') {
                await sock.sendMessage(from, { video: buffer, caption, mentions: [authorJid] }, { quoted: msg });
            } else if (mediaType === 'audio') {
                await sock.sendMessage(from, {
                    audio: buffer,
                    mimetype: mediaObj?.mimetype || 'audio/mp4',
                    ptt: Boolean(mediaObj?.ptt)
                }, { quoted: msg });
            }
        } catch (error) {
            console.error('[RVO] Error:', error.message);
            await reply('Nn... Gagal membuka media sekali lihat (mungkin file sudah kedaluwarsa atau dihapus dari server WhatsApp).');
        }
        return true;
    }

    // ==========================================
    // 2. TO URL (,tourl)
    // ==========================================
    if ([',tourl', ',tolink', ',upload', ',catbox'].includes(command)) {
        const isTargetMedia = ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage'].includes(ctx.msgType);
        const isQuotedMedia = isQuoted && ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage'].includes(quotedType);

        if (!isTargetMedia && !isQuotedMedia) {
            await reply('Nn... Kirim atau balas media (foto, video, audio, dokumen) dengan *,tourl* untuk mendapatkan URL tautan publik.');
            return true;
        }

        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token limit kamu habis.'); return true; }

        await reply('Nn... Mengunggah media ke server awan... ⏳');
        try {
            const targetType = isQuotedMedia ? quotedType : ctx.msgType;
            const targetNode = isQuotedMedia ? quotedMsg[quotedType] : ctx.normalizedMessage[ctx.msgType];
            const typeStr = targetType.replace('Message', '');
            const buffer = await downloadMediaBaileys(targetNode, typeStr);

            const ext = typeStr === 'image' ? 'jpg' : typeStr === 'video' ? 'mp4' : typeStr === 'audio' ? 'mp3' : 'bin';
            const uploaded = await uploadMediaMultiHost(buffer, `shiroko_${Date.now()}.${ext}`);

            const sizeMb = (buffer.length / (1024 * 1024)).toFixed(2);
            await reply(`🔗 *Upload Berhasil!*\n\n*Server:* ${uploaded.host}\n*Link URL:* ${uploaded.url}\n*Ukuran:* ${sizeMb} MB\n*Format:* ${ext.toUpperCase()}`);
        } catch (error) {
            console.error('[TOURL] Error:', error.message);
            kembalikanLimit(senderId);
            await reply(`Nn... Gagal mengunggah media ke hosting: ${error.message}`);
        }
        return true;
    }

    // ==========================================
    // 3. SCREENSHOT WEBSITE (,ssweb)
    // ==========================================
    if ([',ssweb', ',ss', ',webss'].includes(command)) {
        const rawInput = args.join(' ').trim();
        if (!rawInput) {
            await reply('Nn... Masukkan URL website yang ingin discreenshot.\nContoh:\n*,ssweb https://google.com*\n*,ssweb https://github.com --mobile*');
            return true;
        }

        const isMobile = /--mobile|--hp/i.test(rawInput);
        let targetUrl = rawInput.replace(/--mobile|--hp/gi, '').trim().split(/\s+/)[0];
        if (!targetUrl.startsWith('http://') && !targetUrl.startsWith('https://')) {
            targetUrl = 'https://' + targetUrl;
        }

        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token limit kamu habis.'); return true; }

        await reply(`Nn... Mengambil tangkapan layar website *${targetUrl}* (${isMobile ? 'Mobile' : 'Desktop'})... ⏳`);
        try {
            const width = isMobile ? 720 : 1280;
            const screenshotUrl = `https://image.thum.io/get/width/${width}/crop/900/noanimate/${targetUrl}`;
            const response = await axios.get(screenshotUrl, { responseType: 'arraybuffer', timeout: 35000 });

            await sock.sendMessage(from, {
                image: Buffer.from(response.data),
                caption: `📸 *Screenshot Website (${isMobile ? 'Mobile' : 'Desktop'})*\n\n*URL:* ${targetUrl}`
            }, { quoted: msg });
        } catch (error) {
            console.error('[SSWEB] Error:', error.message);
            kembalikanLimit(senderId);
            await reply('Nn... Gagal mengambil screenshot website tersebut.');
        }
        return true;
    }

    // ==========================================
    // 4. TEMPORARY EMAIL (,tempmail) — Referensi Elaina-MD (temp-mail.io)
    // ==========================================
    if ([',tempmail', ',tmpmail', ',mail'].includes(command)) {
        const subCommand = args[0]?.toLowerCase();

        // Cek Inbox
        if (['cek', 'check', 'inbox', 'baca', 'read'].includes(subCommand)) {
            const targetMail = (args[1] && args[1].includes('@')) ? args[1].trim() : userTempMail.get(senderId);
            if (!targetMail || !targetMail.includes('@')) {
                await reply('Nn... Sensei belum memiliki email sementara aktif.\nKetik *,tempmail create* untuk membuat email baru, atau *,tempmail cek <email>*.');
                return true;
            }

            await reply(`Nn... Memeriksa kotak masuk untuk *${targetMail}*... ⏳`);
            try {
                const messages = await getTempMailMessages(targetMail);
                if (!messages.length) {
                    await reply(`📭 *Kotak Masuk Kosong*\n\n*Email:* \`${targetMail}\`\nBelum ada pesan masuk. Coba periksa lagi beberapa saat lagi.`);
                    return true;
                }

                let text = `📬 *Kotak Masuk (${messages.length} Pesan)*\n*Email:* \`${targetMail}\`\n\n`;
                for (const item of messages.slice(0, 5)) {
                    const body = (item.body_text || item.body_html?.replace(/<[^>]+>/g, '') || '(Tidak ada isi)').trim();
                    text += `━━━━━━━━━━━━━━━━━━━━\n`;
                    text += `📧 *Dari:* ${item.from || '-'}\n`;
                    text += `📌 *Subjek:* ${item.subject || '(Tanpa Subjek)'}\n`;
                    text += `🕒 *Waktu:* ${item.created_at || '-'}\n`;
                    text += `📝 *Isi:* ${body.slice(0, 500)}\n\n`;
                }
                await reply(text.trim());
            } catch (error) {
                console.error('[TEMPMAIL] Inbox error:', error.message);
                await reply('Nn... Gagal mengambil data inbox email sementara.');
            }
            return true;
        }

        // Buat Email Baru (default jika tanpa subcommand atau `,tempmail create`)
        await reply('Nn... Membuat alamat email sementara baru... ⏳');
        try {
            const email = await createTempMail();
            userTempMail.set(senderId, email);
            await reply(
                `📧 *Temporary Email Dibuat!*\n\n` +
                `*Email:* \`${email}\`\n\n` +
                `*Cara Cek Pesan Masuk:*\n` +
                `• Ketik *,tempmail inbox*\n` +
                `• Atau *,tempmail cek ${email}*\n\n` +
                `_Email ini bersifat sementara untuk menerima kode OTP / verifikasi._`
            );
        } catch (error) {
            console.error('[TEMPMAIL] Create error:', error.message);
            await reply('Nn... Gagal membuat email sementara.');
        }
        return true;
    }

    // ==========================================
    // 5. SHAZAM / WHAT MUSIC (,whatmusic)
    // ==========================================
    if ([',whatmusic', ',shazam'].includes(command)) {
        if (!isQuoted || (quotedType !== 'audioMessage' && quotedType !== 'videoMessage')) {
            await reply('Nn... Sensei harus me-reply file audio, voice note, atau video dengan perintah *,whatmusic*.');
            return true;
        }

        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token limit kamu habis.'); return true; }

        await reply('Nn... Mendengarkan dan mengidentifikasi judul lagu... ⏳');
        try {
            const mediaNode = quotedMsg[quotedType];
            const buffer = await downloadMediaBaileys(mediaNode, quotedType === 'videoMessage' ? 'video' : 'audio');

            let identified = null;
            try {
                const uploaded = await uploadMediaMultiHost(buffer, `audio_${Date.now()}.mp3`);
                const { data } = await axios.get(`https://api.siputzx.my.id/api/tools/whatmusic?url=${encodeURIComponent(uploaded.url)}`, {
                    timeout: 25000
                });
                const res = data?.data || data?.result;
                if (res && (res.title || res.track)) {
                    identified = {
                        title: res.title || res.track,
                        artist: res.artists || res.artist || '-',
                        album: res.album || '-',
                        release: res.release_date || '-'
                    };
                }
            } catch {}

            if (identified) {
                await reply(`🎵 *Musik Berhasil Teridentifikasi!*\n\n*Judul:* ${identified.title}\n*Artis:* ${identified.artist}\n*Album:* ${identified.album}\n*Rilis:* ${identified.release}`);
                return true;
            }

            // Fallback ke AI Audio Transcription + Analisis Lirik jika API Shazam sedang down
            const mime = mediaNode?.mimetype || (quotedType === 'videoMessage' ? 'video/mp4' : 'audio/ogg');
            const analysis = await transcribeAudio(
                buffer,
                mime,
                'Dengarkan potongan audio/lagu ini. Identifikasi judul lagu, penyanyi/artis, serta tuliskan lirik yang terdengar secara singkat dalam bahasa Indonesia.',
                { senderId, isOwner: ctx.isOwner }
            );
            await reply(`🎵 *Hasil Analisis Audio / Musik*\n\n${analysis}`);
        } catch (error) {
            console.error('[WHATMUSIC] Error:', error.message);
            kembalikanLimit(senderId);
            await reply('Nn... Gagal mengidentifikasi lagu.');
        }
        return true;
    }

    return false;
}

module.exports = { handle };
