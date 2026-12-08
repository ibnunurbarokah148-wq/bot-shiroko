// ==========================================
// COMMAND: TOOLS & UTILITY WHATSAPP
// Handler: ,rvo, ,tourl, ,ssweb, ,tempmail, ,whatmusic
// ==========================================
const axios = require('axios');
const FormData = require('form-data');
const { cekDanPotongLimit, kembalikanLimit } = require('../config/db');
const { transcribeAudio } = require('../services/ai/media.service');
const toolsService = require('../services/tools.service');
const { handleUserError } = require('../utils/error-handler');
const AIProvider = require('../services/ai/AIProvider');
const state = require('../config/state');
const { isInteractiveEnabled, sendButtonsSafe } = require('../utils/interactive');
const {
    VIEW_ONCE_MEDIA_KEYS,
    resolveUserDmJid,
    parseDeliveryTarget,
    sendViewOnceMedia
} = require('../utils/viewonce');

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

async function uploadToTmpfiles(buffer, filename = 'file.bin') {
    const form = new FormData();
    form.append('file', buffer, { filename });

    const { data } = await axios.post('https://tmpfiles.org/api/v1/upload', form, {
        headers: form.getHeaders(),
        timeout: 45000
    });

    const pageUrl = data?.data?.url;
    if (data?.status === 'success' && typeof pageUrl === 'string' && pageUrl.startsWith('http')) {
        const directUrl = pageUrl.replace(/^https?:\/\/tmpfiles\.org\//i, 'https://tmpfiles.org/dl/');
        return { host: 'Tmpfiles (Sementara)', url: directUrl };
    }
    throw new Error('Gagal mengunggah ke Tmpfiles');
}

async function uploadMediaMultiHost(buffer, filename = 'file.bin') {
    const uploaders = [uploadToQuax, uploadToTmpfiles, uploadToCatbox, uploadToLitterbox];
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

async function deliverRvo({ sock, targetMode, from, userDmJid, mediaType, mediaNode, authorJid, msg, reply, downloadMediaBaileys }) {
    const authorTag = `@${String(authorJid).split('@')[0]}`;
    if (targetMode === 'dm') {
        const caption = `👁️ *Pesan Sekali Lihat (View Once)*\n\n*Sumber:* Grup\n*Pengirim:* ${authorTag}\n*Caption Asli:* ${mediaNode?.caption || '-'}`;
        await sendViewOnceMedia({
            sock,
            targetJid: userDmJid,
            mediaType,
            mediaNode,
            caption,
            headerText: caption,
            mentions: [authorJid],
            downloadMediaBaileys
        });
        await reply('✅ Nn... Media sekali lihat berhasil dikirim ke DM (Japri) kamu secara rahasia. 🤫');
        return;
    }

    const caption = `👁️ *Pesan Sekali Lihat (View Once)*\n\n*Pengirim:* ${authorTag}\n*Caption Asli:* ${mediaNode?.caption || '-'}`;
    await sendViewOnceMedia({
        sock,
        targetJid: from,
        mediaType,
        mediaNode,
        caption,
        mentions: [authorJid],
        quoted: msg,
        downloadMediaBaileys
    });
}

async function handle(ctx) {
    const { sock, msg, from, senderId, textClean, isQuoted, quotedMsg, quotedType, reply, downloadMediaBaileys } = ctx;

    const rvoSessionKey = `${from}:${senderId}`;
    const pendingRvo = state.sesiRvo?.[rvoSessionKey];
    if (pendingRvo) {
        if (Date.now() > pendingRvo.expiresAt) {
            if (pendingRvo.timer) clearTimeout(pendingRvo.timer);
            delete state.sesiRvo[rvoSessionKey];
        } else {
            const choice = parseDeliveryTarget(textClean);
            if (choice === 'cancel') {
                if (pendingRvo.timer) clearTimeout(pendingRvo.timer);
                delete state.sesiRvo[rvoSessionKey];
                await reply('Nn... Permintaan *,rvo* dibatalkan.');
                return true;
            }
            if (choice === 'group' || choice === 'dm') {
                if (pendingRvo.timer) clearTimeout(pendingRvo.timer);
                delete state.sesiRvo[rvoSessionKey];
                await reply('Nn... Sedang mengekstraksi media sekali lihat... ⏳');
                try {
                    await deliverRvo({
                        sock,
                        targetMode: choice,
                        from: pendingRvo.from,
                        userDmJid: pendingRvo.userDmJid,
                        mediaType: pendingRvo.mediaType,
                        mediaNode: pendingRvo.mediaNode,
                        authorJid: pendingRvo.authorJid,
                        msg: pendingRvo.msg,
                        reply,
                        downloadMediaBaileys: pendingRvo.downloadMediaBaileys
                    });
                } catch (error) {
                    console.error('[RVO] Error:', error.message);
                    await reply('Nn... Gagal membuka media sekali lihat (mungkin file sudah kedaluwarsa atau dihapus dari server WhatsApp).');
                }
                return true;
            }
        }
    }

    const parts = textClean.trim().split(/\s+/);
    const command = parts[0].toLowerCase();
    const args = parts.slice(1);

    // ==========================================
    // 1. READ VIEW ONCE (,rvo) — Khusus VIP Premium
    // ==========================================
    if ([',rvo', ',readviewonce', ',readvo', ',readview'].includes(command)) {
        const premiumIdentity = ctx.callTarget ? `${ctx.callTarget}@s.whatsapp.net` : null;
        const isPremium = Boolean(ctx.isOwner) || AIProvider.hasActivePremium(senderId, premiumIdentity);
        if (!isPremium) {
            await reply('❌ Nn... Fitur *,rvo* (Read View Once) dikunci secara eksklusif untuk pengguna *VIP Premium*.\n\nKetik *,premium* untuk berlangganan.');
            return true;
        }

        if (!isQuoted) {
            await reply('Nn... Balas (reply) pesan sekali lihat (View Once) dengan *,rvo* untuk membukanya.');
            return true;
        }

        const isEmptyViewOnce = [
            'viewOnceMessage',
            'viewOnceMessageV2',
            'viewOnceMessageV2Extension',
            'viewOnceMessageV3',
            'viewOnceMessageV3Extension'
        ].includes(quotedType);
        const isMedia = VIEW_ONCE_MEDIA_KEYS.includes(quotedType);
        if (!isMedia && !isEmptyViewOnce) {
            await reply('Nn... Pesan yang di-reply bukan media (foto, video, voice note, dokumen, atau stiker).');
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
            const detailHint = ctx.quotedViewOnceUnavailable
                ? 'WhatsApp menahan pengiriman payload View Once ke sesi ini (pastikan bot sudah di-pairing ulang dengan mode Android / `WA_DEVICE_MODE=android`).'
                : 'mungkin pesan dikirim sebelum bot aktif, sudah dibuka sebelum bot menerimanya, kedaluwarsa, atau sesi bot belum di-pairing ulang dengan mode Android (`WA_DEVICE_MODE=android`).';
            await reply(`Nn... Media sekali lihat tidak bisa dibuka karena kunci medianya tidak tersedia (${detailHint})`);
            return true;
        }

        const authorJid = ctx.quotedParticipant || senderId;
        const userDmJid = resolveUserDmJid(senderId, ctx.callTarget);
        const explicitTarget = parseDeliveryTarget(args[0]);

        if (ctx.isGroup && (!explicitTarget || explicitTarget === 'cancel')) {
            if (state.sesiRvo[rvoSessionKey]?.timer) {
                clearTimeout(state.sesiRvo[rvoSessionKey].timer);
            }
            const timer = setTimeout(() => {
                delete state.sesiRvo[rvoSessionKey];
            }, 60000);
            if (typeof timer.unref === 'function') timer.unref();

            state.sesiRvo[rvoSessionKey] = {
                from,
                senderId,
                userDmJid,
                mediaType: quotedType,
                mediaNode: mediaObj,
                authorJid,
                msg,
                downloadMediaBaileys,
                expiresAt: Date.now() + 60000,
                timer
            };

            const promptText = [
                '👁️ *Pilih Tujuan Kirim View Once (,rvo)*',
                '',
                '1. *Grup ini* — balas `1` atau `grup`',
                '2. *DM pribadi kamu* — balas `2` atau `dm`',
                '0. *Batal* — balas `batal`',
                '',
                '_Tips cepat: langsung ketik `,rvo grup` atau `,rvo dm`._'
            ].join('\n');

            if (isInteractiveEnabled() && typeof sock?.sendMessage === 'function') {
                await sendButtonsSafe(sock, from, {
                    title: '👁️ Pilih Tujuan View Once',
                    text: 'Mau dikirim ke grup ini atau langsung ke DM pribadimu?',
                    footer: 'Berlaku 60 detik • atau pakai ,rvo grup / ,rvo dm',
                    buttons: [
                        { id: 'rvo_pick_group', text: '1. Kirim di Grup Ini' },
                        { id: 'rvo_pick_dm', text: '2. Kirim ke DM Sendiri' },
                        { id: 'rvo_pick_cancel', text: 'Batal' }
                    ],
                    quoted: msg,
                    fallbackText: promptText
                });
            } else {
                await reply(promptText);
            }
            return true;
        }

        const targetMode = ctx.isGroup ? explicitTarget : 'group';
        await reply('Nn... Sedang mengekstraksi media sekali lihat... ⏳');
        try {
            await deliverRvo({
                sock,
                targetMode,
                from,
                userDmJid,
                mediaType: quotedType,
                mediaNode: mediaObj,
                authorJid,
                msg,
                reply,
                downloadMediaBaileys
            });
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
            kembalikanLimit(senderId);
            await reply(handleUserError('TOOLS:TOURL', error, 'Nn... Gagal mengunggah media ke hosting saat ini. Silakan coba lagi nanti.'));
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

    // ==========================================
    // 6. QR CODE GENERATOR & SCANNER (,qr, ,scanqr)
    // ==========================================
    if (command === ',qr') {
        const text = textClean.slice(',qr'.length).trim() || ctx.quotedText;
        if (!text) { await reply('📱 Format: *,qr <teks atau link>*'); return true; }
        try {
            const buf = await toolsService.generateQr(text);
            await sock.sendMessage(from, { image: buf, caption: `📱 *QR Code Generated*\n\nIsi: \`${text.slice(0, 120)}\`` }, { quoted: msg });
        } catch (err) {
            await reply(handleUserError('TOOLS:QR', err, '❌ Gagal membuat QR Code. Silakan coba lagi.', { allowSafeMessage: true }));
        }
        return true;
    }

    if (command === ',scanqr') {
        const isImg = ctx.msgType === 'imageMessage' || (isQuoted && quotedType === 'imageMessage');
        if (!isImg) { await reply('📷 Kirim atau reply gambar QR Code dengan *,scanqr*.'); return true; }
        try {
            const node = (isQuoted && quotedType === 'imageMessage') ? quotedMsg.imageMessage : ctx.normalizedMessage.imageMessage;
            const buf = await downloadMediaBaileys(node, 'image');
            const decoded = await toolsService.scanQr(buf);
            await reply(`🔍 *HASIL SCAN QR CODE*\n\n${decoded}`);
        } catch (err) {
            await reply(handleUserError('TOOLS:SCANQR', err, '❌ Gagal membaca QR Code. Pastikan gambar jelas.', { allowSafeMessage: true }));
        }
        return true;
    }

    // ==========================================
    // 7. IMG2PDF & COMPRESS (,img2pdf, ,compress)
    // ==========================================
    if (command === ',img2pdf') {
        const buffers = [];
        try {
            if (ctx.albumMessages?.length) {
                for (const item of ctx.albumMessages) {
                    const imgNode = item.message?.imageMessage || item.imageMessage;
                    if (imgNode) buffers.push(await downloadMediaBaileys(imgNode, 'image'));
                }
            } else if (ctx.msgType === 'imageMessage') {
                buffers.push(await downloadMediaBaileys(ctx.normalizedMessage.imageMessage, 'image'));
            } else if (isQuoted && quotedType === 'imageMessage') {
                buffers.push(await downloadMediaBaileys(quotedMsg.imageMessage, 'image'));
            }
            if (!buffers.length) {
                await reply('📄 Kirim atau reply gambar/album foto dengan caption *,img2pdf*.');
                return true;
            }
            const pdfBuf = await toolsService.imagesToPdf(buffers);
            await sock.sendMessage(from, {
                document: pdfBuf,
                mimetype: 'application/pdf',
                fileName: `shiroko-${Date.now()}.pdf`,
                caption: `📄 PDF berhasil dibuat dari *${buffers.length} gambar*.`
            }, { quoted: msg });
        } catch (err) {
            await reply(handleUserError('TOOLS:IMG2PDF', err, '❌ Gagal membuat dokumen PDF. Silakan coba lagi nanti.'));
        }
        return true;
    }

    if (command === ',compress') {
        const targetType = (isQuoted && ['imageMessage', 'videoMessage'].includes(quotedType))
            ? quotedType
            : ['imageMessage', 'videoMessage'].includes(ctx.msgType) ? ctx.msgType : null;
        if (!targetType) { await reply('🗜️ Kirim atau reply gambar/video dengan *,compress*.'); return true; }
        try {
            const node = isQuoted ? quotedMsg[targetType] : ctx.normalizedMessage[targetType];
            const mediaType = targetType === 'imageMessage' ? 'image' : 'video';
            const buf = await downloadMediaBaileys(node, mediaType);
            const res = mediaType === 'image' ? await toolsService.compressImage(buf) : await toolsService.compressVideo(buf);
            const savedPct = Math.max(0, Math.round((1 - res.afterBytes / Math.max(1, res.beforeBytes)) * 100));
            const cap = `🗜️ *Kompresi Selesai*\nSebelum: *${(res.beforeBytes / 1024).toFixed(1)} KB*\nSesudah: *${(res.afterBytes / 1024).toFixed(1)} KB* (-${savedPct}%)`;
            if (mediaType === 'image') await sock.sendMessage(from, { image: res.buffer, caption: cap }, { quoted: msg });
            else await sock.sendMessage(from, { video: res.buffer, caption: cap }, { quoted: msg });
        } catch (err) {
            await reply(handleUserError('TOOLS:COMPRESS', err, '❌ Gagal mengompres media. Pastikan ukuran dan format media valid.'));
        }
        return true;
    }

    // ==========================================
    // 8. CALCULATOR & UNIT CONVERTER (,calc, ,konversi)
    // ==========================================
    if (command === ',calc') {
        const expr = textClean.slice(',calc'.length).trim();
        if (!expr) { await reply('🧮 Contoh: *,calc (25 + 15) * 3 / sqrt(16)*'); return true; }
        try {
            const result = toolsService.evaluateMath(expr);
            await reply(`🧮 *HASIL PERHITUNGAN*\n\n\`${expr}\` = *${result}*`);
        } catch (err) {
            await reply(handleUserError('TOOLS:CALC', err, '❌ Ekspresi matematika tidak valid.', { allowSafeMessage: true }));
        }
        return true;
    }

    if (command === ',konversi') {
        if (args.length < 3) {
            await reply('📐 Format: *,konversi <nilai> <asal> <tujuan>*\nContoh: *,konversi 100 c f*, *,konversi 5 km m*, *,konversi 2 gb mb*, *,konversi 10 kg lb*');
            return true;
        }
        try {
            const res = toolsService.convertUnit(args[0], args[1], args[2]);
            await reply(`📐 *KONVERSI SATUAN*\n\n*${args[0]} ${res.from}* = *${res.value} ${res.to}*`);
        } catch (err) {
            await reply(handleUserError('TOOLS:KONVERSI', err, '❌ Gagal mengonversi satuan. Cek kembali format satuan.', { allowSafeMessage: true }));
        }
        return true;
    }

    // ==========================================
    // 9. TRANSLATE, KBBI, WIKI, CUACA, KURS, CRYPTO, LIRIK, CHORD, SHORTLINK
    // ==========================================
    if (command === ',tr') {
        const targetLang = args[0] || 'id';
        const bodyText = args.slice(1).join(' ').trim() || ctx.quotedText;
        if (!bodyText) { await reply('🌐 Format: *,tr <kode_bahasa> <teks>*\nContoh: *,tr en Selamat pagi Sensei!* (atau reply pesan dengan *,tr id*)'); return true; }
        try {
            const res = await toolsService.translateText(targetLang, bodyText);
            await reply(`🌐 *TERJEMAHAN (${res.detected} → ${res.target})*\n\n${res.translated}`);
        } catch (err) {
            await reply(handleUserError('TOOLS:TRANSLATE', err, '❌ Gagal menerjemahkan teks saat ini. Silakan coba lagi nanti.', { allowSafeMessage: true }));
        }
        return true;
    }

    if (command === ',kbbi') {
        const word = args.join(' ').trim();
        if (!word) { await reply('📖 Format: *,kbbi <kata>*'); return true; }
        try {
            const res = await toolsService.lookupKbbi(word);
            await reply(`📖 *KBBI: ${res.word}*\n\n${res.definitions.map((d, i) => `${i + 1}. ${d}`).join('\n')}`);
        } catch (err) {
            await reply(handleUserError('TOOLS:KBBI', err, '❌ Gagal mencari kata di KBBI saat ini. Silakan coba lagi nanti.', { allowSafeMessage: true }));
        }
        return true;
    }

    if (command === ',wiki') {
        const q = args.join(' ').trim();
        if (!q) { await reply('📚 Format: *,wiki <topik>*'); return true; }
        try {
            const res = await toolsService.searchWikipedia(q);
            await reply(`📚 *WIKIPEDIA: ${res.title}*\n${res.description ? `_${res.description}_\n` : ''}\n${res.extract}\n\n🔗 ${res.url}`);
        } catch (err) {
            await reply(handleUserError('TOOLS:WIKI', err, '❌ Gagal mencari artikel Wikipedia saat ini. Silakan coba lagi nanti.', { allowSafeMessage: true }));
        }
        return true;
    }

    if (command === ',cuaca') {
        const city = args.join(' ').trim() || 'Jakarta';
        try {
            const w = await toolsService.fetchWeather(city);
            await reply(`🌤️ *CUACA SAAT INI: ${w.name}*\n\n• 🌡️ Suhu: *${w.temp}°C* (terasa ${w.feelsLike}°C)\n• 💧 Kelembapan: *${w.humidity}%*\n• 💨 Kecepatan Angin: *${w.wind} km/j*`);
        } catch (err) {
            await reply(handleUserError('TOOLS:CUACA', err, '❌ Gagal mengambil data cuaca saat ini. Silakan coba lagi nanti.', { allowSafeMessage: true }));
        }
        return true;
    }

    if (command === ',kurs') {
        if (args.length < 3) { await reply('💱 Format: *,kurs <jumlah> <dari> <ke>*\nContoh: *,kurs 10 USD IDR*'); return true; }
        try {
            const res = await toolsService.convertCurrency(args[0], args[1], args[2]);
            await reply(`💱 *KURS MATA UANG*\n\n*${res.amount.toLocaleString('id-ID')} ${res.from}* = *${res.converted.toLocaleString('id-ID', { maximumFractionDigits: 2 })} ${res.to}*\n_Rate: 1 ${res.from} = ${res.rate.toLocaleString('id-ID')} ${res.to}_`);
        } catch (err) {
            await reply(handleUserError('TOOLS:KURS', err, '❌ Gagal mengambil data kurs saat ini. Silakan coba lagi nanti.', { allowSafeMessage: true }));
        }
        return true;
    }

    if (command === ',crypto') {
        const coin = args[0] || 'bitcoin';
        try {
            const c = await toolsService.fetchCrypto(coin);
            const chg = typeof c.change24h === 'number' ? `${c.change24h >= 0 ? '📈 +' : '📉 '}${c.change24h.toFixed(2)}%` : '-';
            await reply(`🪙 *HARGA KRIPTO: ${c.id.toUpperCase()}*\n\n• 🇮🇩 IDR: *Rp ${Number(c.idr || 0).toLocaleString('id-ID')}*\n• 🇺🇸 USD: *\$${Number(c.usd || 0).toLocaleString('en-US')}*\n• 24j: ${chg}`);
        } catch (err) {
            await reply(handleUserError('TOOLS:CRYPTO', err, '❌ Gagal mengambil harga kripto saat ini. Silakan coba lagi nanti.', { allowSafeMessage: true }));
        }
        return true;
    }

    if (command === ',lirik') {
        const q = args.join(' ').trim();
        if (!q) { await reply('🎶 Format: *,lirik <judul lagu / artis>*'); return true; }
        try {
            const res = await toolsService.searchLyrics(q);
            await reply(`🎶 *${res.title} — ${res.artist}*\n\n${res.lyrics.slice(0, 3500)}`);
        } catch (err) {
            await reply(handleUserError('TOOLS:LIRIK', err, '❌ Gagal mencari lirik lagu saat ini. Silakan coba lagi nanti.', { allowSafeMessage: true }));
        }
        return true;
    }

    if (command === ',chord') {
        const q = args.join(' ').trim();
        if (!q) { await reply('🎸 Format: *,chord <judul lagu>*'); return true; }
        try {
            const res = await toolsService.searchChord(q);
            await reply(`🎸 *${res.title}*\n\n${res.chord}\n\n🔗 ${res.url}`);
        } catch (err) {
            await reply(handleUserError('TOOLS:CHORD', err, '❌ Gagal mencari chord gitar saat ini. Silakan coba lagi nanti.', { allowSafeMessage: true }));
        }
        return true;
    }

    if (command === ',shortlink') {
        const url = args[0] || ctx.quotedText;
        if (!url) { await reply('🔗 Format: *,shortlink https://contoh.com/panjang*'); return true; }
        try {
            const short = await toolsService.createShortlink(url);
            await reply(`🔗 *SHORTLINK BERHASIL*\n\n${short}`);
        } catch (err) {
            await reply(handleUserError('TOOLS:SHORTLINK', err, '❌ Gagal memperpendek tautan. Pastikan URL valid lalu coba lagi.', { allowSafeMessage: true }));
        }
        return true;
    }

    // ==========================================
    // 10. OCR VIA AI VISION (,ocr)
    // ==========================================
    if (command === ',ocr') {
        const isImg = ctx.msgType === 'imageMessage' || (isQuoted && quotedType === 'imageMessage');
        if (!isImg) { await reply('📝 Kirim atau reply gambar berisi teks dengan perintah *,ocr*.'); return true; }
        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token limit kamu habis.'); return true; }
        await reply('📝 Nn... Sedang membaca teks pada gambar via AI Vision...');
        try {
            const node = (isQuoted && quotedType === 'imageMessage') ? quotedMsg.imageMessage : ctx.normalizedMessage.imageMessage;
            const buf = await downloadMediaBaileys(node, 'image');
            const text = await toolsService.extractTextOcr(buf, node?.mimetype || 'image/jpeg');
            await reply(`📝 *HASIL OCR*\n\n${text}`);
        } catch (err) {
            kembalikanLimit(senderId);
            await reply(handleUserError('TOOLS:OCR', err, '❌ Gagal membaca teks dari gambar saat ini. Silakan coba lagi nanti.'));
        }
        return true;
    }

    // ==========================================
    // 11. YT SUMMARIZE, PHISHING, LIBUR, BOLA, RESI, REMOVEBG, PDF, BYPASS, GITHUB
    // ==========================================
    if ([',ytsummarize', ',ringkasyt'].includes(command)) {
        const url = args[0] || ctx.quotedText;
        if (!url) { await reply('📺 Format: *,ytsummarize <link_youtube>*'); return true; }
        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token limit kamu habis.'); return true; }
        await reply('📺 Nn... Sedang merangkum video YouTube...');
        try {
            const res = await toolsService.summarizeYoutube(url);
            await reply(`📺 *RINGKASAN YOUTUBE*\n*Judul:* ${res.title}\n*Sumber:* ${res.hasTranscript ? 'Transkrip Subtitle' : 'Metadata Video'}\n\n${res.summary}`);
        } catch (err) {
            kembalikanLimit(senderId);
            await reply(handleUserError('TOOLS:YTSUM', err, '❌ Gagal merangkum video YouTube saat ini. Silakan coba lagi nanti.'));
        }
        return true;
    }

    if ([',cekphishing', ',ceklink'].includes(command)) {
        const url = args[0] || ctx.quotedText;
        if (!url) { await reply('🛡️ Format: *,cekphishing <https://...>*'); return true; }
        try {
            const res = await toolsService.checkPhishingUrl(url);
            const reasonLines = res.reasons.length ? res.reasons.map(r => `• ${r}`).join('\n') : '• Tidak ditemukan indikator phishing umum.';
            await reply(
                `🛡️ *ANALISIS KEAMANAN LINK*\n\n` +
                `• *URL:* ${res.url}\n` +
                (res.finalUrl !== res.url ? `• *Tujuan Akhir:* ${res.finalUrl}\n` : '') +
                `• *Skor Risiko:* ${res.score}/100 (*${res.level}*)\n\n` +
                `*Catatan:*\n${reasonLines}`
            );
        } catch (err) {
            await reply(handleUserError('TOOLS:PHISHING', err, '❌ Gagal memeriksa tautan. Pastikan URL valid.', { allowSafeMessage: true }));
        }
        return true;
    }

    if (command === ',harilibur') {
        const year = parseInt(args[0], 10) || new Date().getFullYear();
        try {
            const res = await toolsService.getHariLibur(year);
            const lines = res.items.slice(0, 20).map(h => `• *${h.tanggal || h.date}* — ${h.keterangan || h.name}`);
            await reply(`📅 *HARI LIBUR NASIONAL ${res.year}*\n_(Sumber: ${res.source})_\n\n${lines.join('\n')}`);
        } catch (err) {
            await reply(handleUserError('TOOLS:LIBUR', err, '❌ Gagal memuat daftar hari libur saat ini. Silakan coba lagi nanti.'));
        }
        return true;
    }

    if ([',jadwalbola', ',livescore'].includes(command)) {
        try {
            const events = await toolsService.getFootballScores();
            if (!events.length) { await reply('⚽ Belum ada pertandingan sepak bola aktif tercatat saat ini.'); return true; }
            const lines = events.map(e => `• *${e.home}* ${e.homeScore} - ${e.awayScore} *${e.away}* _(${e.status})_`);
            await reply(`⚽ *LIVESCORE & JADWAL SEPAKBOLA*\n\n${lines.join('\n')}`);
        } catch (err) {
            await reply(handleUserError('TOOLS:BOLA', err, '❌ Gagal mengambil jadwal dan skor sepakbola saat ini. Silakan coba lagi nanti.'));
        }
        return true;
    }

    if (command === ',cekresi') {
        const courier = args[0];
        const awb = args[1];
        if (!courier || !awb) {
            await reply('📦 Format: *,cekresi <kurir> <no_resi>*\nContoh: *,cekresi jne JP123456789*');
            return true;
        }
        try {
            const data = await toolsService.checkResi(courier, awb);
            const sum = data.summary || {};
            const hist = (data.history || []).slice(0, 5).map(h => `• [${h.date}] ${h.desc}`).join('\n');
            await reply(
                `📦 *LACAK RESI (${String(courier).toUpperCase()})*\n\n` +
                `• *AWB:* ${sum.awb || awb}\n` +
                `• *Status:* ${sum.status || '-'}\n` +
                `• *Layanan:* ${sum.service || '-'}\n\n` +
                `*Riwayat Terakhir:*\n${hist || '-'}`
            );
        } catch (err) {
            await reply(handleUserError('TOOLS:RESI', err, '❌ Gagal melacak nomor resi saat ini. Periksa kurir & nomor resi lalu coba lagi.', { allowSafeMessage: true }));
        }
        return true;
    }

    if ([',removebg', ',nobg'].includes(command)) {
        const isImg = ctx.msgType === 'imageMessage' || (isQuoted && quotedType === 'imageMessage');
        if (!isImg) { await reply('✂️ Kirim atau reply gambar dengan caption *,removebg*!'); return true; }
        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token limit kamu habis.'); return true; }
        try {
            const node = (isQuoted && quotedType === 'imageMessage') ? quotedMsg.imageMessage : ctx.normalizedMessage.imageMessage;
            const buf = await downloadMediaBaileys(node, 'image');
            const res = await toolsService.removeBackground(buf);
            await sock.sendMessage(from, {
                document: res.buffer,
                mimetype: 'image/png',
                fileName: 'nobg.png',
                caption: `✂️ Background dihapus (${res.mode === 'removebg-api' ? 'Remove.bg API' : 'Mode cutout lokal'})`
            }, { quoted: msg });
        } catch (err) {
            kembalikanLimit(senderId);
            await reply(handleUserError('TOOLS:REMOVEBG', err, '❌ Gagal menghapus background foto saat ini. Silakan coba lagi nanti.'));
        }
        return true;
    }

    if (command === ',compresspdf') {
        const isDoc = ctx.msgType === 'documentMessage' || (isQuoted && quotedType === 'documentMessage');
        if (!isDoc) { await reply('📄 Kirim atau reply file PDF dengan caption *,compresspdf*!'); return true; }
        try {
            const node = (isQuoted && quotedType === 'documentMessage') ? quotedMsg.documentMessage : ctx.normalizedMessage.documentMessage;
            const buf = await downloadMediaBaileys(node, 'document');
            const res = await toolsService.compressPdf(buf);
            await sock.sendMessage(from, {
                document: res.buffer,
                mimetype: 'application/pdf',
                fileName: `compressed_${Date.now()}.pdf`,
                caption: `📄 PDF dikompres: ${(res.beforeBytes / 1024).toFixed(1)} KB → ${(res.afterBytes / 1024).toFixed(1)} KB`
            }, { quoted: msg });
        } catch (err) {
            await reply(handleUserError('TOOLS:COMPRESSPDF', err, '❌ Gagal mengompres file PDF saat ini. Silakan coba lagi nanti.'));
        }
        return true;
    }

    if (command === ',bypass' || command === ',skiplink') {
        const rawUrl = args[0] || ctx.quotedText;
        const urlMatch = String(rawUrl || '').match(/(https?:\/\/[^\s]+|(?:[a-z0-9-]+\.)+[a-z]{2,}\/[^\s]+)/i);
        const url = urlMatch ? urlMatch[1].trim() : '';
        if (!url) {
            await reply(
                `*SKIP LINK BYPASS*\n` +
                `Format: *,bypass <url_shortlink>*\n\n` +
                `Mendukung SafelinkU, SFL, MoveLink, Sub4Unlock, Linkvertise, Ouo, ShrinkMe, MBoost, Bit.ly, TinyURL, dan lainnya.`
            );
            return true;
        }
        await reply('Memproses bypass link... Mohon tunggu.');
        try {
            const res = await toolsService.bypassShortlink(url);
            const providerLabel = res.provider_info?.provider
                ? `${res.provider_info.provider} (${res.provider_info.hostname})`
                : '-';
            await reply(
                `*HASIL BYPASS LINK*\n` +
                `--------------------------------\n` +
                `Provider : ${providerLabel}\n` +
                `Awal     : ${res.original}\n` +
                `Tujuan   : ${res.destination}`
            );
        } catch (err) {
            await reply(handleUserError('TOOLS:BYPASS', err, 'Gagal membuka link tujuan. Pastikan URL shortlink/safelink valid dan didukung.', { allowSafeMessage: true }));
        }
        return true;
    }

    if (command === ',github') {
        const q = args.join(' ').trim();
        if (!q) { await reply('🐙 Format: *,github <kata kunci repo>*'); return true; }
        try {
            const list = await toolsService.searchGithubRepos(q);
            if (!list.length) { await reply(`🐙 Tidak ditemukan repository untuk "${q}".`); return true; }
            const lines = list.map((r, i) => `${i + 1}. *${r.fullName}* ⭐ ${r.stars} (${r.language})\n   _${r.desc}_\n   🔗 ${r.url}`);
            await reply(`🐙 *HASIL GITHUB: ${q}*\n\n${lines.join('\n\n')}`);
        } catch (err) {
            await reply(handleUserError('TOOLS:GITHUB', err, '❌ Gagal mencari repository GitHub saat ini. Silakan coba lagi nanti.', { allowSafeMessage: true }));
        }
        return true;
    }

    return false;
}

module.exports = { handle };
