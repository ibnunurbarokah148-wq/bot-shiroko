// ==========================================
// COMMAND: STICKER & KREATIF VIRAL
// Handler: ,qc, ,brat, ,bratvid, ,emojimix, ,tovideo, ,telestick, ,saudio
// ==========================================
const axios = require('axios');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const sharp = require('sharp');
const { resolveFfmpegLocation } = require('../services/downloader.service');
const { prepareWAMessageMedia, generateWAMessageFromContent } = require('@whiskeysockets/baileys');
require('../utils/proto-patch').patchSoundStickerProto();
const { cekDanPotongLimit, kembalikanLimit } = require('../config/db');
const { handleUserError } = require('../utils/error-handler');
const {
    DEFAULT_MAX_ANIM_WEBP_BYTES,
    MAX_SAUDIO_INPUT_BYTES,
    MAX_SAUDIO_VIDEO_SECONDS,
    tambahMetadataStiker,
    imageToStickerBuffer,
    imageToCircleStickerBuffer,
    stickerWebpToPngBuffer,
    isAnimatedWebp,
    probeMediaDurationSeconds,
    compressMediaBufferUnderLimit,
    compressAnimatedWebp,
    videoToStickerBuffer,
    convertAudioToOpusBuffer,
    extractStickerPngThumb
} = require('../utils/sticker');

const QC_COLORS = {
    pink: '#f68ac9', blue: '#6cace4', red: '#f44336', green: '#4caf50',
    yellow: '#ffeb3b', purple: '#9c27b0', darkblue: '#0d47a1', lightblue: '#03a9f4',
    ash: '#9e9e9e', orange: '#ff9800', black: '#000000', white: '#ffffff',
    teal: '#008080', lightpink: '#FFC0CB', chocolate: '#A52A2A', salmon: '#FFA07A',
    magenta: '#FF00FF', tan: '#D2B48C', wheat: '#F5DEB3', deeppink: '#FF1493',
    fire: '#B22222', skyblue: '#00BFFF', brightskyblue: '#1E90FF', hotpink: '#FF69B4',
    lightskyblue: '#87CEEB', seagreen: '#20B2AA', darkred: '#8B0000', orangered: '#FF4500',
    cyan: '#48D1CC', violet: '#BA55D3', mossgreen: '#00FF7F', darkgreen: '#008000',
    navyblue: '#191970', darkorange: '#FF8C00', darkpurple: '#9400D3', fuchsia: '#FF00FF',
    darkmagenta: '#8B008B', darkgray: '#2F4F4F', peachpuff: '#FFDAB9', darkishgreen: '#BDB76B',
    darkishred: '#DC143C', goldenrod: '#DAA520', darkishgray: '#696969', darkishpurple: '#483D8B',
    gold: '#FFD700', silver: '#C0C0C0'
};

const EMOJI_KITCHEN_DATES = [
    '20201001', '20210218', '20210521', '20210831', '20211115',
    '20220110', '20220203', '20220406', '20220506', '20220815',
    '20220823', '20221101', '20221107', '20230126', '20230301',
    '20230405', '20230418', '20230803', '20231113', '20231128',
    '20240206', '20240530'
];

function emojiToCodepoint(emoji) {
    return [...emoji.trim()]
        .map(ch => 'u' + ch.codePointAt(0).toString(16).toLowerCase())
        .join('-');
}

async function fetchEmojiKitchenBuffer(emoji1, emoji2) {
    const a = emojiToCodepoint(emoji1);
    const b = emojiToCodepoint(emoji2);
    const urls = [];
    for (const d of EMOJI_KITCHEN_DATES) {
        urls.push(`https://www.gstatic.com/android/keyboard/emojikitchen/${d}/${a}/${a}_${b}.png`);
        urls.push(`https://www.gstatic.com/android/keyboard/emojikitchen/${d}/${b}/${b}_${a}.png`);
    }
    const res = await Promise.any(
        urls.map(u => axios.get(u, { responseType: 'arraybuffer', timeout: 8000 }))
    );
    return Buffer.from(res.data);
}

function escapeXml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

async function renderLocalBratWebp(text, bgColor = '#ffffff') {
    const words = String(text || '').trim().split(/\s+/);
    const lines = [];
    let current = '';
    const maxChars = words.length <= 3 ? 12 : 18;
    for (const w of words) {
        if ((current + ' ' + w).trim().length > maxChars && current) {
            lines.push(current);
            current = w;
        } else {
            current = current ? `${current} ${w}` : w;
        }
    }
    if (current) lines.push(current);

    const fontSize = Math.max(34, Math.min(84, Math.floor(380 / Math.max(1, lines.length, Math.max(...lines.map(l => l.length)) * 0.55))));
    const lineHeight = Math.round(fontSize * 1.18);
    const totalHeight = lines.length * lineHeight;
    const startY = Math.max(70, Math.round((512 - totalHeight) / 2) + fontSize * 0.8);

    const textNodes = lines.map((line, idx) =>
        `<text x="256" y="${Math.round(startY + idx * lineHeight)}" text-anchor="middle" font-family="Arial Narrow, Arial, Helvetica, sans-serif" font-weight="bold" font-size="${fontSize}" fill="#111111">${escapeXml(line)}</text>`
    ).join('');

    const svg = `<svg width="512" height="512" xmlns="http://www.w3.org/2000/svg">
        <rect width="512" height="512" fill="${bgColor}"/>
        ${textNodes}
    </svg>`;

    return sharp(Buffer.from(svg))
        .blur(1.1)
        .webp({ quality: 88 })
        .toBuffer();
}

function resolveVisualMedia(messageObj) {
    if (!messageObj || typeof messageObj !== 'object') return null;
    if (messageObj.stickerMessage) return { kind: 'sticker', dlType: 'sticker', node: messageObj.stickerMessage };
    if (messageObj.videoMessage) return { kind: 'video', dlType: 'video', node: messageObj.videoMessage };
    if (messageObj.ptvMessage) return { kind: 'video', dlType: 'video', node: messageObj.ptvMessage };
    if (messageObj.imageMessage) return { kind: 'image', dlType: 'image', node: messageObj.imageMessage };
    return null;
}

function resolveAudioMedia(messageObj) {
    if (!messageObj || typeof messageObj !== 'object') return null;
    if (messageObj.audioMessage) return { dlType: 'audio', node: messageObj.audioMessage };
    if (messageObj.documentMessage && /^audio\//i.test(messageObj.documentMessage.mimetype || '')) {
        return { dlType: 'document', node: messageObj.documentMessage };
    }
    return null;
}

async function fetchAudioFromUrl(audioUrl) {
    const audioRes = await axios.get(audioUrl, {
        responseType: 'arraybuffer',
        timeout: 25000,
        maxContentLength: 15 * 1024 * 1024,
        maxBodyLength: 15 * 1024 * 1024,
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        }
    });

    const contentType = String(audioRes.headers?.['content-type'] || '').toLowerCase();
    const rawAudioBuffer = Buffer.from(audioRes.data || []);
    if (!rawAudioBuffer.length) {
        throw new Error('File audio dari URL kosong.');
    }
    if (contentType.includes('text/html') || contentType.includes('application/json')) {
        throw new Error('URL tidak mengembalikan file audio langsung (terdeteksi HTML/JSON).');
    }

    const head = rawAudioBuffer.subarray(0, 64).toString('utf8').trim().toLowerCase();
    if (head.startsWith('<!doctype html') || head.startsWith('<html')) {
        throw new Error('URL mengembalikan halaman HTML, bukan file audio langsung.');
    }

    return rawAudioBuffer;
}

async function prepareStickerWebp(visual, rawVisual, packName, authorName, options = {}) {
    const maxSeconds = Number(options.maxSeconds) > 0 ? Number(options.maxSeconds) : MAX_SAUDIO_VIDEO_SECONDS;
    if (visual.kind === 'video') {
        const stickerWebpBuffer = await videoToStickerBuffer(rawVisual, {
            packName,
            authorName,
            maxSeconds,
            durationSeconds: options.durationSeconds
        });
        return { stickerWebpBuffer, isAnimated: true };
    }
    if (visual.kind === 'image') {
        const stickerWebpBuffer = await imageToStickerBuffer(rawVisual, { packName, authorName });
        return { stickerWebpBuffer, isAnimated: false };
    }

    const isAnimated = Boolean(visual.node?.isAnimated) || isAnimatedWebp(rawVisual);
    const meta = await sharp(rawVisual).metadata().catch(() => ({}));
    const needsSquare = Boolean(meta.width && meta.height && meta.width !== meta.height);
    let stickerWebpBuffer = rawVisual;

    if (!isAnimated && needsSquare) {
        stickerWebpBuffer = await imageToStickerBuffer(rawVisual, { packName, authorName });
        return { stickerWebpBuffer, isAnimated: false };
    }

    if (isAnimated && (needsSquare || stickerWebpBuffer.length > DEFAULT_MAX_ANIM_WEBP_BYTES)) {
        stickerWebpBuffer = await compressAnimatedWebp(stickerWebpBuffer, DEFAULT_MAX_ANIM_WEBP_BYTES, {
            forceSquare: needsSquare,
            maxSeconds
        });
    }
    try {
        stickerWebpBuffer = await tambahMetadataStiker(stickerWebpBuffer, packName, authorName);
    } catch {}
    return { stickerWebpBuffer, isAnimated };
}

async function handleSoundStickerCommand({ sock, msg, from, senderId, rawArgs, selfMsg, qMsg, reply, downloadMediaBaileys }) {
    const useAudioStickerWrapper = /(?:^|\s)--wrap(?=\s|$)/i.test(rawArgs);
    const argsWithoutWrap = rawArgs.replace(/(?:^|\s)--wrap(?=\s|$)/gi, ' ').trim();
    const urlMatch = argsWithoutWrap.match(/https?:\/\/[^\s]+/i);
    const audioUrl = urlMatch ? urlMatch[0].replace(/[).,\]!?;:'"]+$/, '') : null;

    const selfVisual = resolveVisualMedia(selfMsg);
    const quotedVisual = resolveVisualMedia(qMsg);
    const quotedAudio = resolveAudioMedia(qMsg);

    let visual = null;
    let audioSource = null;

    if (audioUrl) {
        visual = quotedVisual || selfVisual;
        audioSource = { mode: 'url', url: audioUrl };
    } else if (selfVisual && quotedAudio) {
        visual = selfVisual;
        audioSource = { mode: 'quoted', dlType: quotedAudio.dlType, node: quotedAudio.node };
    } else {
        const candidateVisual = quotedVisual || selfVisual;
        if (candidateVisual && candidateVisual.kind === 'video') {
            visual = candidateVisual;
            audioSource = { mode: 'self_video' };
        }
    }

    if (!visual || !audioSource) {
        await reply(
            `🔊 *SOUND STICKER MAKER (,saudio)* 🎵\n\n` +
            `Nn... Format penggunaan (video wajib di bawah ${MAX_SAUDIO_VIDEO_SECONDS} detik, file > 2 MB otomatis dikompres):\n` +
            `1️⃣ *Reply stiker/foto/video* dengan:\n` +
            `   \`,saudio <URL Audio MP3/OGG>\`\n` +
            `2️⃣ *Reply audio/VN* lalu kirim foto/video dengan caption:\n` +
            `   \`,saudio\`\n` +
            `3️⃣ *Reply atau kirim video* (otomatis pakai suara video):\n` +
            `   \`,saudio\`\n\n` +
            `_Opsional: tambahkan \`--wrap\` bila klien WhatsApp memerlukan pembungkus \`audioStickerMessage\`._`
        );
        return true;
    }

    if (visual.kind === 'video') {
        const metaSeconds = Number(visual.node?.seconds || 0);
        if (Number.isFinite(metaSeconds) && metaSeconds >= MAX_SAUDIO_VIDEO_SECONDS) {
            await reply(
                `❌ Nn... Video ditolak! Durasi video (${Math.round(metaSeconds)} detik) terlalu panjang.\n` +
                `Untuk fitur Sound Sticker (\`,saudio\`), video wajib di bawah ${MAX_SAUDIO_VIDEO_SECONDS} detik.`
            );
            return true;
        }
    }

    if (!cekDanPotongLimit(senderId)) {
        await reply('Nn... Token limit habis.');
        return true;
    }

    await reply('⏳ Nn... Sedang membuat Sound Sticker...');

    try {
        const rawVisual = await downloadMediaBaileys(visual.node, visual.dlType);
        if (!rawVisual || !Buffer.isBuffer(rawVisual) || rawVisual.length === 0) {
            throw new Error('Gagal mengunduh media visual target. Pastikan media belum kedaluwarsa di WhatsApp.');
        }

        let probedVideoDuration = null;
        if (visual.kind === 'video') {
            probedVideoDuration = await probeMediaDurationSeconds(rawVisual);
            if (probedVideoDuration !== null && probedVideoDuration >= MAX_SAUDIO_VIDEO_SECONDS) {
                kembalikanLimit(senderId);
                await reply(
                    `❌ Nn... Video ditolak! Durasi video (${probedVideoDuration.toFixed(1)} detik) terlalu panjang.\n` +
                    `Untuk fitur Sound Sticker (\`,saudio\`), video wajib di bawah ${MAX_SAUDIO_VIDEO_SECONDS} detik.`
                );
                return true;
            }
        }

        let workingVisual = rawVisual;
        if (workingVisual.length > MAX_SAUDIO_INPUT_BYTES) {
            const origMb = (workingVisual.length / (1024 * 1024)).toFixed(2);
            await reply(`🗜️ Nn... File media berukuran ${origMb} MB (> 2 MB). Sedang mengompres ke bawah 2 MB terlebih dahulu...`);
            const compressed = await compressMediaBufferUnderLimit(workingVisual, visual.kind, {
                maxBytes: MAX_SAUDIO_INPUT_BYTES,
                durationSeconds: probedVideoDuration
            });
            workingVisual = compressed.buffer;
        }

        const { stickerWebpBuffer, isAnimated } = await prepareStickerWebp(
            visual,
            workingVisual,
            'Sound Sticker',
            'Bot Shiroko',
            {
                maxSeconds: MAX_SAUDIO_VIDEO_SECONDS,
                durationSeconds: probedVideoDuration
            }
        );

        let rawAudioBuffer;
        if (audioSource.mode === 'url') {
            rawAudioBuffer = await fetchAudioFromUrl(audioSource.url);
        } else if (audioSource.mode === 'quoted') {
            rawAudioBuffer = await downloadMediaBaileys(audioSource.node, audioSource.dlType);
        } else {
            rawAudioBuffer = workingVisual;
        }

        if (!rawAudioBuffer || !Buffer.isBuffer(rawAudioBuffer) || rawAudioBuffer.length === 0) {
            throw new Error('Gagal memperoleh data audio untuk stiker.');
        }

        if (audioSource.mode !== 'self_video' && rawAudioBuffer.length > MAX_SAUDIO_INPUT_BYTES) {
            const compressedAudio = await compressMediaBufferUnderLimit(rawAudioBuffer, 'audio', {
                maxBytes: MAX_SAUDIO_INPUT_BYTES
            });
            rawAudioBuffer = compressedAudio.buffer;
        }

        const { buffer: opusBuffer, seconds: opusSeconds } = await convertAudioToOpusBuffer(rawAudioBuffer, {
            maxSeconds: visual.kind === 'video' && audioSource.mode === 'self_video' ? MAX_SAUDIO_VIDEO_SECONDS : 30
        });

        const [stickerMedia, audioMedia] = await Promise.all([
            prepareWAMessageMedia({ sticker: stickerWebpBuffer }, { upload: sock.waUploadToServer }),
            prepareWAMessageMedia(
                { audio: opusBuffer, mimetype: 'audio/ogg; codecs=opus', ptt: true, seconds: opusSeconds },
                { upload: sock.waUploadToServer }
            )
        ]);

        const stickerMsg = stickerMedia?.stickerMessage;
        const audioMsg = audioMedia?.audioMessage;
        if (!stickerMsg || !audioMsg) {
            throw new Error('Gagal mengunggah media stiker atau audio ke server WhatsApp.');
        }

        if (isAnimated) {
            stickerMsg.isAnimated = true;
            try {
                const pngThumb = await extractStickerPngThumb(stickerWebpBuffer, 64);
                if (pngThumb && pngThumb.length) {
                    stickerMsg.pngThumbnail = pngThumb;
                }
            } catch {}
        }

        stickerMsg.stickerSentTs = Date.now();
        audioMsg.mimetype = 'audio/ogg; codecs=opus';
        audioMsg.ptt = true;
        if (!audioMsg.seconds && opusSeconds) {
            audioMsg.seconds = opusSeconds;
        }
        stickerMsg.audioMessage = audioMsg;

        const waMsg = generateWAMessageFromContent(
            from,
            { stickerMessage: stickerMsg },
            { quoted: msg?.message ? msg : undefined, userJid: sock.user?.id || from }
        );

        if (useAudioStickerWrapper) {
            await sock.relayMessage(
                from,
                { audioStickerMessage: { message: waMsg.message } },
                { messageId: waMsg.key.id, additionalAttributes: { mediatype: 'sticker' } }
            );
        } else {
            await sock.relayMessage(from, waMsg.message, { messageId: waMsg.key.id });
        }
    } catch (error) {
        kembalikanLimit(senderId);
        await reply(handleUserError('SAUDIO', error, 'Nn... Gagal membuat Sound Sticker. Pastikan media valid lalu coba lagi.', { allowSafeMessage: true, prefix: 'Nn... ' }));
    }

    return true;
}

async function handle(ctx) {
    const { sock, msg, normalizedMessage, from, senderId, textClean, isQuoted, quotedMsg, quotedType, quotedText, reply, downloadMediaBaileys } = ctx;

    const parts = textClean.trim().split(/\s+/);
    const command = parts[0].toLowerCase();

    // ==========================================
    // 1. QUOTE CHAT TO STICKER (,qc)
    // ==========================================
    if ([',circle', ',stikerbulat'].includes(command)) {
        const visual = resolveVisualMedia(isQuoted ? quotedMsg : null) || resolveVisualMedia(normalizedMessage || msg.message);
        if (!visual || visual.kind === 'video') {
            await reply('⭕ Kirim atau reply foto dengan caption *,circle* untuk membuat stiker bulat!');
            return true;
        }
        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token limit habis.'); return true; }
        try {
            const rawBuf = await downloadMediaBaileys(visual.node, visual.dlType);
            const pngBuf = visual.kind === 'sticker' ? await stickerWebpToPngBuffer(rawBuf) : rawBuf;
            const webp = await imageToCircleStickerBuffer(pngBuf, {
                packName: 'Circle Sticker',
                authorName: msg.pushName || 'Bot Shiroko'
            });
            await sock.sendMessage(from, { sticker: webp }, { quoted: msg });
        } catch (err) {
            kembalikanLimit(senderId);
            await reply(handleUserError('STICKER:CIRCLE', err, '❌ Gagal membuat stiker bulat. Silakan coba lagi nanti.'));
        }
        return true;
    }

    if ([',qc', ',quotechat', ',quotesticker'].includes(command)) {
        const raw = textClean.slice(command.length).trim();
        const subParts = raw.split(/\s+/);
        const colorKey = subParts[0]?.toLowerCase();
        let textToQuote = '';
        let bgColor = '#000000';

        if (QC_COLORS[colorKey]) {
            bgColor = QC_COLORS[colorKey];
            textToQuote = subParts.slice(1).join(' ').trim();
        } else {
            textToQuote = raw;
        }

        if (isQuoted && !textToQuote) {
            textToQuote = quotedText || '';
        }

        if (!textToQuote) {
            const listWarna = Object.keys(QC_COLORS).slice(0, 20).join(', ');
            await reply(`Nn... Format: *,qc [warna] [teks]* atau balas chat dengan *,qc [warna]*\n\nPilihan warna:\n${listWarna}\n\nContoh: *,qc pink Halo Sensei!*`);
            return true;
        }

        if (textToQuote.length > 120) {
            await reply(`Nn... Teks quote terlalu panjang (maksimal 120 karakter, saat ini ${textToQuote.length}).`);
            return true;
        }

        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token limit habis.'); return true; }

        await reply('Nn... Sedang mencetak quote chat menjadi stiker estetik... ⏳');
        try {
            const targetSender = (isQuoted && !raw.trim() && ctx.quotedParticipant) ? ctx.quotedParticipant : senderId;
            const avatarUrl = await sock.profilePictureUrl(targetSender, 'image').catch(() => 'https://files.catbox.moe/nwvkbt.png');
            const username = (targetSender === senderId ? msg.pushName : null) || 'Sensei';

            const payload = {
                type: 'quote',
                format: 'png',
                backgroundColor: bgColor,
                width: 512,
                height: 512,
                scale: 2,
                emojiStyle: 'apple',
                messages: [{
                    entities: [],
                    avatar: true,
                    from: {
                        id: 1,
                        first_name: username,
                        last_name: '',
                        name: username,
                        photo: { url: avatarUrl }
                    },
                    text: textToQuote,
                    replyMessage: {}
                }]
            };

            const response = await axios.post('https://brat.siputzx.my.id/quoted', payload, {
                responseType: 'arraybuffer',
                timeout: 30000,
                headers: { 'Content-Type': 'application/json' }
            });

            const stikerFinal = await imageToStickerBuffer(Buffer.from(response.data), {
                packName: 'Quote Chat',
                authorName: username,
                quality: 90,
                fit: 'contain'
            });
            await sock.sendMessage(from, { sticker: stikerFinal }, { quoted: msg });
        } catch (error) {
            console.error('[QC] Gagal membuat quote stiker:', error.message);
            kembalikanLimit(senderId);
            await reply('Nn... Gagal membuat stiker quote chat. Server rendering sedang sibuk.');
        }
        return true;
    }

    // ==========================================
    // 2. BRAT & BRATVID GENERATOR (,brat & ,bratvid)
    // ==========================================
    if ([',brat', ',bratgreen', ',bratvid', ',bratgif', ',bratvideo'].includes(command)) {
        const isAnimated = command.includes('vid') || command.includes('gif');
        const isGreen = command === ',bratgreen';
        const teks = textClean.slice(command.length).trim() || (isQuoted ? quotedText : '');

        if (!teks) {
            await reply('Nn... Teks bratnya mana? Format: *,brat [teks]* atau *,bratvid [teks]*\nContoh: *,brat Shiroko*');
            return true;
        }

        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token limit habis.'); return true; }

        await reply(`Nn... Sedang merender stiker Brat ${isAnimated ? 'animasi ' : ''}... ⏳`);
        try {
            let webpBuffer = null;

            if (isAnimated) {
                const endpoints = [
                    `https://api.siputzx.my.id/api/m/brat?text=${encodeURIComponent(teks)}&isAnimated=true`,
                    `https://brat.siputzx.my.id/brat-animated?q=${encodeURIComponent(teks)}`
                ];
                let rawAnim = null;
                for (const ep of endpoints) {
                    try {
                        const res = await axios.get(ep, { responseType: 'arraybuffer', timeout: 25000 });
                        const ct = String(res.headers?.['content-type'] || '').toLowerCase();
                        if (ct.startsWith('image/') && res.data && res.data.byteLength > 200) {
                            rawAnim = Buffer.from(res.data);
                            break;
                        }
                    } catch {}
                }

                if (rawAnim) {
                    webpBuffer = await sharp(rawAnim, { animated: true, pages: -1 })
                        .resize(512, 512, { fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 1 } })
                        .webp({ quality: 82 })
                        .toBuffer();
                } else {
                    webpBuffer = await renderLocalBratWebp(teks, '#ffffff');
                }
            } else if (isGreen) {
                webpBuffer = await renderLocalBratWebp(teks, '#8ACE00');
            } else {
                const endpoints = [
                    `https://api.siputzx.my.id/api/m/brat?text=${encodeURIComponent(teks)}&isAnimated=false`,
                    `https://brat.siputzx.my.id/brat?q=${encodeURIComponent(teks)}`
                ];
                let rawStatic = null;
                for (const ep of endpoints) {
                    try {
                        const res = await axios.get(ep, { responseType: 'arraybuffer', timeout: 20000 });
                        const ct = String(res.headers?.['content-type'] || '').toLowerCase();
                        if (ct.startsWith('image/') && res.data && res.data.byteLength > 200) {
                            rawStatic = Buffer.from(res.data);
                            break;
                        }
                    } catch {}
                }

                if (rawStatic) {
                    webpBuffer = await sharp(rawStatic)
                        .resize(512, 512, { fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 1 } })
                        .webp({ quality: 90 })
                        .toBuffer();
                } else {
                    webpBuffer = await renderLocalBratWebp(teks, '#ffffff');
                }
            }

            const stikerFinal = await tambahMetadataStiker(webpBuffer, 'Brat Generator', 'Bot Shiroko');
            await sock.sendMessage(from, { sticker: stikerFinal }, { quoted: msg });
        } catch (error) {
            console.error('[BRAT] Error:', error.message);
            kembalikanLimit(senderId);
            await reply('Nn... Gagal menghasilkan stiker Brat. Coba teks yang lebih singkat.');
        }
        return true;
    }

    // ==========================================
    // 3. EMOJI MIX (,emojimix / ,emix)
    // ==========================================
    if ([',emojimix', ',emix', ',mixemoji'].includes(command)) {
        const raw = textClean.slice(command.length).trim();
        let emoji1 = '';
        let emoji2 = '';

        if (raw.includes('+')) {
            const split = raw.split('+');
            emoji1 = split[0]?.trim();
            emoji2 = split[1]?.trim();
        } else {
            const matches = raw.match(/\p{Extended_Pictographic}/gu) || [];
            emoji1 = matches[0] || '';
            emoji2 = matches[1] || '';
        }

        if (!emoji1 || !emoji2) {
            await reply('Nn... Format: *,emojimix <emoji1>+<emoji2>*\nContoh: *,emojimix 😂+🔥* atau *,emojimix 😂🔥*');
            return true;
        }

        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token limit habis.'); return true; }

        await reply(`Nn... Mencampur kombinasi ${emoji1} dan ${emoji2}... ⏳`);
        try {
            let imgBuffer = null;
            try {
                imgBuffer = await fetchEmojiKitchenBuffer(emoji1, emoji2);
            } catch {
                imgBuffer = null;
            }

            if (!imgBuffer) {
                kembalikanLimit(senderId);
                await reply('Nn... Kombinasi emoji tersebut belum didukung oleh Google Emoji Kitchen.');
                return true;
            }

            const stikerFinal = await imageToStickerBuffer(imgBuffer, {
                packName: 'Emoji Kitchen',
                authorName: `${emoji1}+${emoji2}`,
                quality: 90
            });
            await sock.sendMessage(from, { sticker: stikerFinal }, { quoted: msg });
        } catch (error) {
            console.error('[EMOJIMIX] Error:', error.message);
            kembalikanLimit(senderId);
            await reply('Nn... Gagal menggabungkan emoji.');
        }
        return true;
    }

    // ==========================================
    // 4. STIKER KE VIDEO (,tovideo / ,tovid)
    // ==========================================
    if ([',tovideo', ',tovid', ',stickertovideo', ',webmtomp4'].includes(command)) {
        const selfIsSticker = ctx.msgType === 'stickerMessage';
        const quotedIsSticker = isQuoted && quotedType === 'stickerMessage';

        if (!selfIsSticker && !quotedIsSticker) {
            await reply('Nn... Sensei harus me-reply stiker bergerak/animasi yang ingin diubah menjadi video.');
            return true;
        }

        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token limit habis.'); return true; }

        await reply('Nn... Mengonversi stiker menjadi media... ⏳');
        const tempDir = path.join(__dirname, '..', 'temp');
        if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
        const ts = Date.now();
        const inputGif = path.join(tempDir, `stk_${ts}.gif`);
        const outputMp4 = path.join(tempDir, `vid_${ts}.mp4`);

        try {
            const targetSticker = quotedIsSticker ? quotedMsg.stickerMessage : ctx.normalizedMessage.stickerMessage;
            const mediaBuffer = await downloadMediaBaileys(targetSticker, 'sticker');

            const meta = await sharp(mediaBuffer, { animated: true }).metadata().catch(() => ({}));
            const animated = isAnimatedWebp(mediaBuffer) || (meta.pages && meta.pages > 1);

            if (!animated) {
                const pngBuffer = await stickerWebpToPngBuffer(mediaBuffer);
                await sock.sendMessage(from, {
                    image: pngBuffer,
                    caption: 'Nn... Stiker tersebut statis (tidak bergerak), jadi Shiroko konversi ke gambar PNG (sama seperti *,toimg*)! 🖼️'
                }, { quoted: msg });
                return true;
            }

            // Konversi WebP animasi -> GIF terlebih dahulu (referensi Elaina-MD tovideo.js)
            const gifBuffer = await sharp(mediaBuffer, { animated: true, pages: -1 })
                .gif({ loop: 0 })
                .toBuffer();
            fs.writeFileSync(inputGif, gifBuffer);

            const bin = resolveFfmpegLocation() || 'ffmpeg';
            const args = [
                '-y',
                '-i', inputGif,
                '-movflags', '+faststart',
                '-pix_fmt', 'yuv420p',
                '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
                '-c:v', 'libx264',
                '-preset', 'ultrafast',
                '-crf', '23',
                '-an',
                outputMp4
            ];

            await new Promise((resolve, reject) => {
                execFile(bin, args, { timeout: 60000, windowsHide: true }, (err, _stdout, stderr) =>
                    err ? reject(new Error(stderr || err.message)) : resolve()
                );
            });

            const mp4Buffer = fs.readFileSync(outputMp4);
            await sock.sendMessage(from, {
                video: mp4Buffer,
                caption: 'Nn... Ini video hasil konversi dari stikernya, Sensei! 🎬'
            }, { quoted: msg });
        } catch (error) {
            console.error('[TOVIDEO] Error:', error.message);
            kembalikanLimit(senderId);
            await reply('Nn... Gagal mengonversi stiker ke video. Pastikan stiker tersebut valid.');
        } finally {
            for (const f of [inputGif, outputMp4]) {
                if (fs.existsSync(f)) try { fs.unlinkSync(f); } catch {}
            }
        }
        return true;
    }

    // ==========================================
    // 5. TELEGRAM STICKER IMPORTER (,telestick)
    // ==========================================
    if ([',telestick', ',tgsticker', ',telegramsticker'].includes(command)) {
        const url = parts[1]?.trim() || '';
        const match = url.match(/t\.me\/addstickers\/([^/?#\s]+)/i);
        if (!match) {
            await reply('Nn... Masukkan tautan sticker pack Telegram.\nContoh: *,telestick https://t.me/addstickers/AnimeSticker*');
            return true;
        }

        const botToken = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
        if (!botToken) {
            await reply('Nn... Fitur *,telestick* membutuhkan `TELEGRAM_BOT_TOKEN` di konfigurasi `.env` server.');
            return true;
        }

        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token limit habis.'); return true; }

        await reply(`Nn... Mengambil paket stiker Telegram *${match[1]}*... ⏳`);
        try {
            const base = `https://api.telegram.org/bot${botToken}`;
            const { data: setRes } = await axios.get(`${base}/getStickerSet`, {
                params: { name: match[1] },
                timeout: 20000
            });
            const stickerSet = setRes?.result;
            if (!stickerSet?.stickers?.length) {
                kembalikanLimit(senderId);
                await reply('Nn... Sticker pack Telegram tidak ditemukan.');
                return true;
            }

            const packName = stickerSet.title || 'Telegram Sticker';
            let sentCount = 0;
            for (const item of stickerSet.stickers.slice(0, 8)) {
                try {
                    const { data: fileRes } = await axios.get(`${base}/getFile`, {
                        params: { file_id: item.file_id },
                        timeout: 15000
                    });
                    const filePath = fileRes?.result?.file_path;
                    if (!filePath || filePath.endsWith('.tgs')) continue;

                    const { data: fileBuffer } = await axios.get(`https://api.telegram.org/file/bot${botToken}/${filePath}`, {
                        responseType: 'arraybuffer',
                        timeout: 30000
                    });
                    const stikerFinal = await imageToStickerBuffer(Buffer.from(fileBuffer), {
                        packName,
                        authorName: 'Bot Shiroko',
                        animated: true,
                        quality: 82
                    });
                    await sock.sendMessage(from, { sticker: stikerFinal }, { quoted: msg });
                    sentCount++;
                } catch {}
            }

            if (sentCount === 0) {
                kembalikanLimit(senderId);
                await reply('Nn... Stiker dalam pack tersebut berformat animasi Lottie (.tgs) yang tidak didukung secara langsung.');
            }
        } catch (error) {
            console.error('[TELESTICK] Error:', error.message);
            kembalikanLimit(senderId);
            await reply('Nn... Gagal mengambil stiker dari Telegram.');
        }
        return true;
    }

    // ==========================================
    // 6. SOUND STICKER (,saudio / ,stikersuara / ,soundsticker)
    // ==========================================
    if ([',saudio', ',stikersuara', ',soundsticker'].includes(command)) {
        const rawArgs = textClean.slice(command.length).trim();
        return handleSoundStickerCommand({
            sock,
            msg,
            from,
            senderId,
            rawArgs,
            selfMsg: normalizedMessage || msg?.message || {},
            qMsg: isQuoted ? quotedMsg : null,
            reply,
            downloadMediaBaileys
        });
    }

    return false;
}

module.exports = { handle };
