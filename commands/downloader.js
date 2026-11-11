// ==========================================
// COMMAND: ALL-IN-ONE DOWNLOADER
// Handler: ,dl, ,aio, ,ig, ,ytmp3, ,ytmp4, ,pin, ,fb, ,tw, ,capcut, ,spotify, ,mediafire
// ==========================================
const { cekDanPotongLimit, kembalikanLimit } = require('../config/db');
const downloaderService = require('../services/downloader.service');

function extractUrl(text) {
    const match = text.match(/https?:\/\/[^\s]+/i);
    return match ? match[0] : null;
}

async function handle(ctx) {
    const { sock, msg, from, senderId, textClean, reply } = ctx;

    const parts = textClean.trim().split(/\s+/);
    const command = parts[0].toLowerCase();
    const rawArgs = parts.slice(1).join(' ').trim();
    const url = extractUrl(textClean);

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
            if (platform === 'instagram') {
                const result = await downloaderService.downloadInstagram(url);
                for (let i = 0; i < Math.min(result.media.length, 10); i++) {
                    const item = result.media[i];
                    const buffer = await downloaderService.fetchBuffer(item.url);
                    const caption = i === 0 ? `📥 *Instagram Downloader*\n\n*Akun:* ${result.author}\n*Caption:* ${result.title.slice(0, 150)}` : '';
                    if (item.type === 'video') {
                        await sock.sendMessage(from, { video: buffer, caption }, { quoted: msg });
                    } else {
                        await sock.sendMessage(from, { image: buffer, caption }, { quoted: msg });
                    }
                }
            } else if (platform === 'tiktok') {
                const result = await downloaderService.downloadTikTok(url);
                for (let i = 0; i < Math.min(result.media.length, 10); i++) {
                    const item = result.media[i];
                    const buffer = await downloaderService.fetchBuffer(item.url);
                    const caption = i === 0 ? `🎬 *TikTok Downloader*\n\n*Author:* ${result.author}\n*Judul:* ${result.title.slice(0, 150)}` : '';
                    if (item.type === 'video') {
                        await sock.sendMessage(from, { video: buffer, caption }, { quoted: msg });
                    } else {
                        await sock.sendMessage(from, { image: buffer, caption }, { quoted: msg });
                    }
                }
            } else if (platform === 'youtube') {
                const result = await downloaderService.downloadYouTube(url, 'mp4');
                const buffer = await downloaderService.fetchBuffer(result.url);
                await sock.sendMessage(from, {
                    video: buffer,
                    caption: `🎬 *YouTube Video*\n\n*Judul:* ${result.title}\n*Durasi:* ${result.duration}\n*Author:* ${result.author}`
                }, { quoted: msg });
            } else if (platform === 'pinterest') {
                const result = await downloaderService.downloadPinterest(url);
                const buffer = await downloaderService.fetchBuffer(result.url);
                if (result.type === 'video') {
                    await sock.sendMessage(from, { video: buffer, caption: `📌 *Pinterest Video*\n\n*Judul:* ${result.title}` }, { quoted: msg });
                } else {
                    await sock.sendMessage(from, { image: buffer, caption: `📌 *Pinterest Image*\n\n*Judul:* ${result.title}` }, { quoted: msg });
                }
            } else if (platform === 'facebook') {
                const result = await downloaderService.downloadFacebook(url);
                const buffer = await downloaderService.fetchBuffer(result.url);
                await sock.sendMessage(from, { video: buffer, caption: `🎬 *Facebook Video*\n\n*Judul:* ${result.title}` }, { quoted: msg });
            } else if (platform === 'twitter') {
                const result = await downloaderService.downloadTwitter(url);
                const buffer = await downloaderService.fetchBuffer(result.url);
                if (result.type === 'image') {
                    await sock.sendMessage(from, { image: buffer, caption: `🐦 *Twitter/X Image*\n\n*Caption:* ${result.title}` }, { quoted: msg });
                } else {
                    await sock.sendMessage(from, { video: buffer, caption: `🐦 *Twitter/X Video*\n\n*Caption:* ${result.title}` }, { quoted: msg });
                }
            } else if (platform === 'capcut') {
                const result = await downloaderService.downloadCapCut(url);
                const buffer = await downloaderService.fetchBuffer(result.url);
                await sock.sendMessage(from, { video: buffer, caption: `🎬 *CapCut Video (No WM)*\n\n*Judul:* ${result.title}` }, { quoted: msg });
            } else if (platform === 'spotify') {
                const result = await downloaderService.downloadSpotify(url);
                const buffer = await downloaderService.fetchBuffer(result.url);
                await sock.sendMessage(from, {
                    audio: buffer,
                    mimetype: 'audio/mpeg',
                    ptt: false,
                    fileName: `${result.artist} - ${result.title}.mp3`,
                    caption: `🎵 *Spotify Track*\n\n*Judul:* ${result.title}\n*Artis:* ${result.artist}`
                }, { quoted: msg });
            } else if (platform === 'mediafire') {
                const result = await downloaderService.downloadMediaFire(url);
                await reply(`📦 *MediaFire File*\n\n*Nama:* ${result.title}\n*Ukuran:* ${result.size}\n*Direct Link:* ${result.url}`);
            }
        } catch (error) {
            console.error('[DOWNLOADER] AIO error:', error.message);
            kembalikanLimit(senderId);
            await reply(`Nn... Gagal mengunduh media dari link tersebut (${error.message || 'Error server'}).`);
        }
        return true;
    }

    // ==========================================
    // 2. INSTAGRAM DIRECT (,ig / ,reels)
    // ==========================================
    if ([',ig', ',igdl', ',reels', ',instagram'].includes(command)) {
        if (!url) {
            await reply('Nn... Masukkan link Instagram. Contoh: *,ig https://www.instagram.com/reel/...*');
            return true;
        }
        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token limit kamu habis.'); return true; }

        await reply('Nn... Sedang mengambil media Instagram, mohon tunggu... ⏳');
        try {
            const result = await downloaderService.downloadInstagram(url);
            for (let i = 0; i < Math.min(result.media.length, 10); i++) {
                const item = result.media[i];
                const buffer = await downloaderService.fetchBuffer(item.url);
                const caption = i === 0 ? `📥 *Instagram Downloader*\n\n*Akun:* ${result.author}\n*Caption:* ${result.title.slice(0, 150)}` : '';
                if (item.type === 'video') {
                    await sock.sendMessage(from, { video: buffer, caption }, { quoted: msg });
                } else {
                    await sock.sendMessage(from, { image: buffer, caption }, { quoted: msg });
                }
            }
        } catch (error) {
            kembalikanLimit(senderId);
            await reply(`Nn... Gagal mengunduh Instagram: ${error.message}`);
        }
        return true;
    }

    // ==========================================
    // 3. YOUTUBE MP4 / MP3 (,ytmp4 / ,ytmp3)
    // ==========================================
    if ([',ytmp4', ',ytvideo', ',youtubemp4'].includes(command)) {
        if (!url) { await reply('Nn... Masukkan link YouTube. Contoh: *,ytmp4 https://youtu.be/...*'); return true; }
        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token limit kamu habis.'); return true; }

        await reply('Nn... Mengunduh video YouTube, mohon tunggu... ⏳');
        try {
            const result = await downloaderService.downloadYouTube(url, 'mp4');
            const buffer = await downloaderService.fetchBuffer(result.url);
            await sock.sendMessage(from, {
                video: buffer,
                caption: `🎬 *YouTube Video*\n\n*Judul:* ${result.title}\n*Durasi:* ${result.duration}\n*Author:* ${result.author}`
            }, { quoted: msg });
        } catch (error) {
            kembalikanLimit(senderId);
            await reply(`Nn... Gagal mengunduh video YouTube: ${error.message}`);
        }
        return true;
    }

    if ([',ytmp3', ',ytaudio', ',youtubemp3'].includes(command)) {
        if (!url) { await reply('Nn... Masukkan link YouTube. Contoh: *,ytmp3 https://youtu.be/...*'); return true; }
        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token limit kamu habis.'); return true; }

        await reply('Nn... Mengonversi audio YouTube ke MP3, mohon tunggu... ⏳');
        try {
            const result = await downloaderService.downloadYouTube(url, 'mp3');
            const buffer = await downloaderService.fetchBuffer(result.url);
            await sock.sendMessage(from, {
                audio: buffer,
                mimetype: 'audio/mpeg',
                ptt: false,
                fileName: `${result.title || 'audio'}.mp3`,
                caption: `🎵 *YouTube Audio*\n\n*Judul:* ${result.title}\n*Durasi:* ${result.duration}`
            }, { quoted: msg });
        } catch (error) {
            kembalikanLimit(senderId);
            await reply(`Nn... Gagal mengunduh audio YouTube: ${error.message}`);
        }
        return true;
    }

    // ==========================================
    // 4. PINTEREST DIRECT (,pin / ,pindl)
    // ==========================================
    if ([',pin', ',pindl', ',pinterest'].includes(command)) {
        if (!url) { await reply('Nn... Masukkan link Pinterest. Contoh: *,pin https://pin.it/...*'); return true; }
        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token limit kamu habis.'); return true; }

        await reply('Nn... Mengambil media Pinterest... ⏳');
        try {
            const result = await downloaderService.downloadPinterest(url);
            const buffer = await downloaderService.fetchBuffer(result.url);
            if (result.type === 'video') {
                await sock.sendMessage(from, { video: buffer, caption: `📌 *Pinterest Video*\n\n*Judul:* ${result.title}` }, { quoted: msg });
            } else {
                await sock.sendMessage(from, { image: buffer, caption: `📌 *Pinterest Image*\n\n*Judul:* ${result.title}` }, { quoted: msg });
            }
        } catch (error) {
            kembalikanLimit(senderId);
            await reply(`Nn... Gagal mengambil Pinterest: ${error.message}`);
        }
        return true;
    }

    // ==========================================
    // 5. FACEBOOK DIRECT (,fb)
    // ==========================================
    if ([',fb', ',fbdl', ',facebook'].includes(command)) {
        if (!url) { await reply('Nn... Masukkan link Facebook. Contoh: *,fb https://www.facebook.com/...*'); return true; }
        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token limit kamu habis.'); return true; }

        await reply('Nn... Mengunduh video Facebook... ⏳');
        try {
            const result = await downloaderService.downloadFacebook(url);
            const buffer = await downloaderService.fetchBuffer(result.url);
            await sock.sendMessage(from, { video: buffer, caption: `🎬 *Facebook Video*\n\n*Judul:* ${result.title}` }, { quoted: msg });
        } catch (error) {
            kembalikanLimit(senderId);
            await reply(`Nn... Gagal mengunduh video Facebook: ${error.message}`);
        }
        return true;
    }

    // ==========================================
    // 6. TWITTER / X DIRECT (,tw)
    // ==========================================
    if ([',tw', ',twitter', ',x'].includes(command)) {
        if (!url) { await reply('Nn... Masukkan link Twitter/X. Contoh: *,tw https://x.com/...*'); return true; }
        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token limit kamu habis.'); return true; }

        await reply('Nn... Mengunduh media Twitter/X... ⏳');
        try {
            const result = await downloaderService.downloadTwitter(url);
            const buffer = await downloaderService.fetchBuffer(result.url);
            if (result.type === 'image') {
                await sock.sendMessage(from, { image: buffer, caption: `🐦 *Twitter/X Image*\n\n*Caption:* ${result.title}` }, { quoted: msg });
            } else {
                await sock.sendMessage(from, { video: buffer, caption: `🐦 *Twitter/X Video*\n\n*Caption:* ${result.title}` }, { quoted: msg });
            }
        } catch (error) {
            kembalikanLimit(senderId);
            await reply(`Nn... Gagal mengunduh media Twitter: ${error.message}`);
        }
        return true;
    }

    // ==========================================
    // 7. CAPCUT DIRECT (,capcut)
    // ==========================================
    if ([',capcut', ',ccdl', ',cc'].includes(command)) {
        if (!url) { await reply('Nn... Masukkan link CapCut. Contoh: *,capcut https://www.capcut.com/...*'); return true; }
        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token limit kamu habis.'); return true; }

        await reply('Nn... Mengunduh template CapCut tanpa watermark... ⏳');
        try {
            const result = await downloaderService.downloadCapCut(url);
            const buffer = await downloaderService.fetchBuffer(result.url);
            await sock.sendMessage(from, { video: buffer, caption: `🎬 *CapCut (No Watermark)*\n\n*Judul:* ${result.title}` }, { quoted: msg });
        } catch (error) {
            kembalikanLimit(senderId);
            await reply(`Nn... Gagal mengunduh CapCut: ${error.message}`);
        }
        return true;
    }

    // ==========================================
    // 8. SPOTIFY DIRECT (,spotify / ,spotdl)
    // ==========================================
    if ([',spotify', ',spotdl', ',spdl'].includes(command)) {
        const query = rawArgs;
        if (!query) { await reply('Nn... Masukkan judul lagu atau link Spotify.\nContoh: *,spotify Blue Bird* atau *,spotify https://open.spotify.com/track/...*'); return true; }
        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token limit kamu habis.'); return true; }

        await reply(`Nn... Mencari dan mengunduh lagu Spotify: *${query}*... ⏳`);
        try {
            const result = await downloaderService.downloadSpotify(query);
            const buffer = await downloaderService.fetchBuffer(result.url);
            await sock.sendMessage(from, {
                audio: buffer,
                mimetype: 'audio/mpeg',
                ptt: false,
                fileName: `${result.artist} - ${result.title}.mp3`,
                caption: `🎵 *Spotify Music*\n\n*Judul:* ${result.title}\n*Artis:* ${result.artist}`
            }, { quoted: msg });
        } catch (error) {
            kembalikanLimit(senderId);
            await reply(`Nn... Gagal mengunduh lagu Spotify: ${error.message}`);
        }
        return true;
    }

    // ==========================================
    // 9. MEDIAFIRE DIRECT (,mediafire)
    // ==========================================
    if ([',mediafire', ',mf', ',mfdl'].includes(command)) {
        if (!url) { await reply('Nn... Masukkan link MediaFire. Contoh: *,mediafire https://www.mediafire.com/file/...*'); return true; }
        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token limit kamu habis.'); return true; }

        await reply('Nn... Mengekstrak link unduhan MediaFire... ⏳');
        try {
            const result = await downloaderService.downloadMediaFire(url);
            await reply(`📦 *MediaFire File Info*\n\n*Nama File:* ${result.title}\n*Ukuran:* ${result.size}\n*Direct Download:* ${result.url}`);
        } catch (error) {
            kembalikanLimit(senderId);
            await reply(`Nn... Gagal mengekstrak MediaFire: ${error.message}`);
        }
        return true;
    }

    return false;
}

module.exports = { handle };
