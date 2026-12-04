// ==========================================
// COMMAND: ALL-IN-ONE DOWNLOADER
// Handler: ,dl, ,aio, ,ig, ,yt, ,ytmp3, ,ytmp4, ,pin, ,fb, ,tw, ,capcut, ,spotify, ,mediafire
// ==========================================
const { cekDanPotongLimit, kembalikanLimit } = require('../config/db');
const downloaderService = require('../services/downloader.service');
const { handleUserError } = require('../utils/error-handler');

function extractUrl(text, quotedText = '') {
    const cleanMatch = (source) => {
        const str = String(source || '');
        const match = str.match(/https?:\/\/[^\s]+/i);
        if (!match) return null;
        let url = match[0].replace(/[).,;!?*`>"'\]\}]+$/g, '');
        if (match.index > 0 && str[match.index - 1] === '_' && url.endsWith('_')) {
            url = url.slice(0, -1);
        }
        return url || null;
    };
    return cleanMatch(text) || cleanMatch(quotedText);
}

function safeStr(value, fallback = '-', maxLen = 200) {
    if (value === undefined || value === null) return fallback;
    const str = String(value).trim();
    if (!str) return fallback;
    return maxLen > 0 ? str.slice(0, maxLen) : str;
}

function sanitizeFileName(name, fallback = 'media') {
    const cleaned = String(name || '')
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 100);
    return cleaned || fallback;
}

async function sendVideoItem(ctx, item, caption, { normalize = false } = {}) {
    const { sock, msg, from } = ctx;
    let buffer = Buffer.isBuffer(item?.buffer)
        ? item.buffer
        : await downloaderService.fetchBuffer(item.url, { expectedKind: 'video' });

    if (normalize) {
        try {
            buffer = await downloaderService.normalizeVideoForWhatsApp(buffer);
        } catch (normErr) {
            console.warn('[DOWNLOADER][FFMPEG] Gagal normalisasi video, mengirim buffer asli:', normErr.message);
        }
    }

    await sock.sendMessage(from, {
        video: buffer,
        mimetype: 'video/mp4',
        caption
    }, { quoted: msg });
}

async function sendImageItem(ctx, item, caption) {
    const { sock, msg, from } = ctx;
    const buffer = Buffer.isBuffer(item?.buffer)
        ? item.buffer
        : await downloaderService.fetchBuffer(item.url, { expectedKind: 'image' });
    await sock.sendMessage(from, { image: buffer, caption }, { quoted: msg });
}

async function sendAudioItem(ctx, result, caption, fileBaseName) {
    const { sock, msg, from } = ctx;
    const buffer = Buffer.isBuffer(result?.buffer)
        ? result.buffer
        : await downloaderService.fetchBuffer(result.url, { expectedKind: 'audio' });

    const rawExt = String(result?.ext || '').toLowerCase();
    const isM4a = rawExt === 'm4a' || result?.mimetype === 'audio/mp4';
    const isOgg = rawExt === 'ogg' || result?.mimetype === 'audio/ogg';
    const ext = isM4a ? 'm4a' : (isOgg ? 'ogg' : 'mp3');
    const docMime = isM4a ? 'audio/mp4' : (isOgg ? 'audio/ogg' : 'audio/mpeg');
    const fileName = `${sanitizeFileName(fileBaseName, 'audio')}.${ext}`;

    await sock.sendMessage(from, {
        document: buffer,
        mimetype: docMime,
        fileName,
        caption
    }, { quoted: msg });

    try {
        await sock.sendMessage(from, {
            audio: buffer,
            mimetype: 'audio/mp4',
            ptt: false
        }, { quoted: msg });
    } catch {}
}

async function sendMediaItems(ctx, items, buildCaption, { normalizeVideo = false } = {}) {
    const list = Array.isArray(items) ? items.slice(0, 10) : [];
    let sentCount = 0;
    let lastError = null;

    for (let i = 0; i < list.length; i++) {
        const item = list[i];
        const caption = buildCaption(i) || '';
        try {
            if (item.type === 'video') {
                await sendVideoItem(ctx, item, caption, { normalize: normalizeVideo });
            } else {
                await sendImageItem(ctx, item, caption);
            }
            sentCount++;
        } catch (err) {
            lastError = err;
            console.error(`[DOWNLOADER][ITEM #${i + 1}]`, err.message);
        }
    }

    if (sentCount === 0) {
        throw lastError || new Error('Tidak ada media yang berhasil diunduh dan dikirim.');
    }
    return sentCount;
}

async function executePlatformDownload(ctx, platform, urlOrQuery) {
    const { reply } = ctx;

    if (platform === 'instagram') {
        const result = await downloaderService.downloadInstagram(urlOrQuery);
        await sendMediaItems(ctx, result.media, (i) =>
            i === 0 ? `📥 *Instagram Downloader*\n\n*Akun:* ${safeStr(result.author, 'Instagram')}\n*Caption:* ${safeStr(result.title, '-', 150)}` : ''
        );
        return;
    }

    if (platform === 'tiktok') {
        const result = await downloaderService.downloadTikTok(urlOrQuery);
        await sendMediaItems(
            ctx,
            result.media,
            (i) => i === 0 ? `🎬 *TikTok Downloader*\n\n*Author:* ${safeStr(result.author, 'TikTok')}\n*Judul:* ${safeStr(result.title, '-', 150)}` : '',
            { normalizeVideo: true }
        );
        return;
    }

    if (platform === 'youtube') {
        const result = await downloaderService.downloadYouTube(urlOrQuery, 'mp4');
        const caption = `🎬 *YouTube Video*\n\n*Judul:* ${safeStr(result.title, 'YouTube Video')}\n*Durasi:* ${safeStr(result.duration)}\n*Author:* ${safeStr(result.author, 'YouTube')}`;
        await sendVideoItem(ctx, result, caption);
        return;
    }

    if (platform === 'youtube_audio') {
        const result = await downloaderService.downloadYouTube(urlOrQuery, 'mp3');
        const caption = `🎵 *YouTube Audio*\n\n*Judul:* ${safeStr(result.title, 'YouTube Audio')}\n*Durasi:* ${safeStr(result.duration)}\n*Author:* ${safeStr(result.author, 'YouTube')}`;
        await sendAudioItem(ctx, result, caption, safeStr(result.title, 'youtube_audio', 80));
        return;
    }

    if (platform === 'pinterest') {
        const result = await downloaderService.downloadPinterest(urlOrQuery);
        const caption = `📌 *Pinterest ${result.type === 'video' ? 'Video' : 'Image'}*\n\n*Judul:* ${safeStr(result.title, 'Pinterest Media', 150)}`;
        if (result.type === 'video') {
            await sendVideoItem(ctx, result, caption);
        } else {
            await sendImageItem(ctx, result, caption);
        }
        return;
    }

    if (platform === 'facebook') {
        const result = await downloaderService.downloadFacebook(urlOrQuery);
        await sendVideoItem(ctx, result, `🎬 *Facebook Video*\n\n*Judul:* ${safeStr(result.title, 'Facebook Video', 150)}`);
        return;
    }

    if (platform === 'twitter') {
        const result = await downloaderService.downloadTwitter(urlOrQuery);
        const items = Array.isArray(result.media) && result.media.length > 0
            ? result.media
            : [{ type: result.type || 'video', url: result.url, buffer: result.buffer }];
        await sendMediaItems(ctx, items, (i) =>
            i === 0 ? `🐦 *Twitter/X Media*\n\n*Author:* ${safeStr(result.author, 'Twitter')}\n*Caption:* ${safeStr(result.title, '-', 150)}` : ''
        );
        return;
    }

    if (platform === 'capcut') {
        const result = await downloaderService.downloadCapCut(urlOrQuery);
        await sendVideoItem(ctx, result, `🎬 *CapCut Video (No WM)*\n\n*Judul:* ${safeStr(result.title, 'CapCut Video', 150)}`);
        return;
    }

    if (platform === 'spotify') {
        const result = await downloaderService.downloadSpotify(urlOrQuery);
        const title = safeStr(result.title, 'Spotify Track', 80);
        const artist = safeStr(result.artist, 'Artist', 60);
        const caption = `🎵 *Spotify Track*\n\n*Judul:* ${title}\n*Artis:* ${artist}`;
        await sendAudioItem(ctx, result, caption, `${artist} - ${title}`);
        return;
    }

    if (platform === 'mediafire') {
        const result = await downloaderService.downloadMediaFire(urlOrQuery);
        const fileName = sanitizeFileName(result.title, 'mediafire_file');
        const infoText = `📦 *MediaFire File*\n\n*Nama:* ${safeStr(result.title, fileName)}\n*Ukuran:* ${safeStr(result.size)}\n*Direct Link:* ${result.url}`;
        try {
            const buffer = await downloaderService.fetchBuffer(result.url, {
                maxBytes: 40 * 1024 * 1024,
                expectedKind: 'document',
                timeout: 45000
            });
            await ctx.sock.sendMessage(ctx.from, {
                document: buffer,
                mimetype: result.mimetype || 'application/octet-stream',
                fileName,
                caption: infoText
            }, { quoted: ctx.msg });
        } catch (docErr) {
            console.warn('[DOWNLOADER][mediafire] Kirim dokumen fallback ke link:', docErr.message);
            await reply(infoText);
        }
    }
}

const DIRECT_URL_COMMANDS = [
    {
        cmds: [',ig', ',igdl', ',reels', ',instagram'],
        platform: 'instagram',
        expectedUrlPlatform: 'instagram',
        usage: 'Nn... Masukkan link Instagram. Contoh: *,ig https://www.instagram.com/reel/...*',
        waitMsg: 'Nn... Sedang mengambil media Instagram, mohon tunggu... ⏳',
        failPrefix: 'Nn... Gagal mengunduh Instagram'
    },
    {
        cmds: [',yt', ',youtube', ',ytdl', ',ytv', ',ytmp4', ',ytvideo', ',youtubemp4'],
        platform: 'youtube',
        expectedUrlPlatform: 'youtube',
        usage: 'Nn... Masukkan link YouTube. Contoh: *,yt https://youtu.be/...*',
        waitMsg: 'Nn... Mengunduh video YouTube, mohon tunggu... ⏳',
        failPrefix: 'Nn... Gagal mengunduh video YouTube'
    },
    {
        cmds: [',yta', ',ytmp3', ',ytaudio', ',youtubemp3'],
        platform: 'youtube_audio',
        expectedUrlPlatform: 'youtube',
        usage: 'Nn... Masukkan link YouTube. Contoh: *,ytmp3 https://youtu.be/...*',
        waitMsg: 'Nn... Mengonversi audio YouTube ke MP3, mohon tunggu... ⏳',
        failPrefix: 'Nn... Gagal mengunduh audio YouTube'
    },
    {
        cmds: [',fb', ',fbdl', ',facebook'],
        platform: 'facebook',
        expectedUrlPlatform: 'facebook',
        usage: 'Nn... Masukkan link Facebook. Contoh: *,fb https://www.facebook.com/...*',
        waitMsg: 'Nn... Mengunduh video Facebook... ⏳',
        failPrefix: 'Nn... Gagal mengunduh video Facebook'
    },
    {
        cmds: [',tw', ',twitter', ',x', ',twdl', ',xdl'],
        platform: 'twitter',
        expectedUrlPlatform: 'twitter',
        usage: 'Nn... Masukkan link Twitter/X. Contoh: *,tw https://x.com/...*',
        waitMsg: 'Nn... Mengunduh media Twitter/X... ⏳',
        failPrefix: 'Nn... Gagal mengunduh media Twitter'
    },
    {
        cmds: [',capcut', ',ccdl', ',cc'],
        platform: 'capcut',
        expectedUrlPlatform: 'capcut',
        usage: 'Nn... Masukkan link CapCut. Contoh: *,capcut https://www.capcut.com/...*',
        waitMsg: 'Nn... Mengunduh template CapCut tanpa watermark... ⏳',
        failPrefix: 'Nn... Gagal mengunduh CapCut'
    },
    {
        cmds: [',mediafire', ',mf', ',mfdl'],
        platform: 'mediafire',
        expectedUrlPlatform: 'mediafire',
        usage: 'Nn... Masukkan link MediaFire. Contoh: *,mediafire https://www.mediafire.com/file/...*',
        waitMsg: 'Nn... Mengekstrak link unduhan MediaFire... ⏳',
        failPrefix: 'Nn... Gagal mengekstrak MediaFire'
    }
];

async function handle(ctx) {
    const { senderId, textClean, quotedText, reply } = ctx;

    const parts = String(textClean || '').trim().split(/\s+/);
    const command = (parts[0] || '').toLowerCase();
    const rawArgs = parts.slice(1).join(' ').trim();
    const url = extractUrl(textClean, quotedText);

    // ==========================================
    // 1. AUTO AIO DOWNLOADER (,dl / ,aio)
    // ==========================================
    if ([',dl', ',aio', ',download'].includes(command)) {
        if (!url) {
            await reply('Nn... Mana link media yang ingin diunduh? Format: *,dl <url>*\nContoh: *,dl https://www.instagram.com/reel/...*');
            return true;
        }

        const platform = downloaderService.detectPlatform(url);
        if (!platform) {
            await reply('Nn... Platform tidak didukung atau URL tidak valid.\nDidukung: *Instagram, YouTube, TikTok, Pinterest, Facebook, Twitter, CapCut, Spotify, MediaFire*.');
            return true;
        }

        if (!cekDanPotongLimit(senderId)) {
            await reply('Nn... Token limit kamu sudah habis untuk hari ini.');
            return true;
        }

        await reply(`Nn... Mendeteksi link *${platform.toUpperCase()}*, sedang mengambil media... ⏳`);
        try {
            await executePlatformDownload(ctx, platform, url);
        } catch (error) {
            kembalikanLimit(senderId);
            await reply(handleUserError(`DOWNLOADER:${command}`, error, 'Nn... Gagal mengunduh media dari tautan tersebut. Pastikan link publik dan coba lagi nanti.'));
        }
        return true;
    }

    // ==========================================
    // 2. PINTEREST DIRECT / KEYWORD SEARCH (,pin / ,pindl)
    // ==========================================
    if ([',pin', ',pindl', ',pinterest'].includes(command)) {
        if (!url && !rawArgs) {
            await reply('Nn... Masukkan link Pin atau kata kunci pencarian Pinterest.\nContoh: *,pin https://pin.it/...* atau *,pin sunaookami shiroko*');
            return true;
        }

        if (url) {
            const detected = downloaderService.detectPlatform(url);
            if (detected !== 'pinterest') {
                await reply('Nn... Link tersebut bukan URL Pinterest yang valid. Gunakan *,dl <url>* untuk platform lain.');
                return true;
            }
        }

        if (!cekDanPotongLimit(senderId)) {
            await reply('Nn... Token limit kamu habis.');
            return true;
        }

        await reply(url ? 'Nn... Mengambil media Pinterest... ⏳' : `Nn... Mencari gambar Pinterest untuk *${rawArgs}*... ⏳`);
        try {
            if (url) {
                await executePlatformDownload(ctx, 'pinterest', url);
            } else {
                const hits = await downloaderService.searchPinterest(rawArgs, 3);
                await sendMediaItems(ctx, hits, (i) =>
                    i === 0 ? `📌 *Pinterest Search:* ${rawArgs}\n*Judul:* ${safeStr(hits[i]?.title, rawArgs, 120)}` : ''
                );
            }
        } catch (error) {
            kembalikanLimit(senderId);
            await reply(handleUserError(`DOWNLOADER:${command}`, error, 'Nn... Gagal mengambil media Pinterest saat ini. Silakan coba lagi nanti.'));
        }
        return true;
    }

    // ==========================================
    // 3. SPOTIFY DIRECT / SEARCH (,spotify / ,spotdl)
    // ==========================================
    if ([',spotify', ',spotdl', ',spdl'].includes(command)) {
        const query = url || rawArgs;
        if (!query) {
            await reply('Nn... Masukkan judul lagu atau link Spotify.\nContoh: *,spotify Blue Bird* atau *,spotify https://open.spotify.com/track/...*');
            return true;
        }

        if (url) {
            const detected = downloaderService.detectPlatform(url);
            if (detected !== 'spotify') {
                await reply('Nn... Link tersebut bukan URL Spotify yang valid. Masukkan link Spotify atau judul lagu.');
                return true;
            }
        }

        if (!cekDanPotongLimit(senderId)) {
            await reply('Nn... Token limit kamu habis.');
            return true;
        }

        await reply(`Nn... Mencari dan mengunduh lagu Spotify: *${query}*... ⏳`);
        try {
            await executePlatformDownload(ctx, 'spotify', query);
        } catch (error) {
            kembalikanLimit(senderId);
            await reply(handleUserError(`DOWNLOADER:${command}`, error, 'Nn... Gagal mengunduh lagu Spotify saat ini. Silakan coba lagi nanti.'));
        }
        return true;
    }

    // ==========================================
    // 4. DIRECT URL COMMANDS (IG, YT, FB, TW, CAPCUT, MEDIAFIRE)
    // ==========================================
    const directSpec = DIRECT_URL_COMMANDS.find(spec => spec.cmds.includes(command));
    if (directSpec) {
        if (!url) {
            await reply(directSpec.usage);
            return true;
        }

        const detected = downloaderService.detectPlatform(url);
        if (detected !== directSpec.expectedUrlPlatform) {
            await reply(`Nn... Link tersebut bukan URL *${directSpec.expectedUrlPlatform.toUpperCase()}* yang valid. Gunakan *,dl <url>* untuk deteksi otomatis.`);
            return true;
        }

        if (!cekDanPotongLimit(senderId)) {
            await reply('Nn... Token limit kamu habis.');
            return true;
        }

        await reply(directSpec.waitMsg);
        try {
            await executePlatformDownload(ctx, directSpec.platform, url);
        } catch (error) {
            kembalikanLimit(senderId);
            await reply(handleUserError(`DOWNLOADER:${command}`, error, `${directSpec.failPrefix}. Silakan coba lagi nanti.`));
        }
        return true;
    }

    return false;
}

module.exports = { handle, extractUrl };
