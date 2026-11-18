// ==========================================
// COMMAND: DATA INTEL & ANIME VISUAL
// Handler: ,tiktok, ,pixiv, ,waifu, ,gacha, ,next + sesi handlers
// ==========================================
const axios = require('axios');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const ffmpegPath = require('ffmpeg-static');
const { imageToStickerBuffer } = require('../utils/sticker');
const state = require('../config/state');
const { cekDanPotongLimit, kembalikanLimit } = require('../config/db');
const AIProvider = require('../services/ai/AIProvider');
const downloaderService = require('../services/downloader.service');
const animeImageService = require('../services/anime-image.service');

const execFileAsync = promisify(execFile);
// ffmpeg-static belum menyediakan binary untuk sebagian arsitektur Termux.
const ffmpegBinary = ffmpegPath || 'ffmpeg';

async function normalizeTikTokVideo(videoBuffer) {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiroko-tiktok-'));
    const inputPath = path.join(tempDir, 'input-video');
    const outputPath = path.join(tempDir, 'output.mp4');
    fs.writeFileSync(inputPath, videoBuffer);
    try {
        await execFileAsync(ffmpegBinary, [
            '-y', '-i', inputPath,
            '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23',
            '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
            '-c:a', 'aac', '-b:a', '128k', '-ar', '44100',
            outputPath
        ], { timeout: 120000, maxBuffer: 1024 * 1024 });
        return fs.readFileSync(outputPath);
    } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
}

function formatTagDiscoveryText(gateway, tags) {
    const headerMap = {
        pixiv: 'TAG PIXIV DITEMUKAN',
        zerochan: 'KARAKTER DITEMUKAN (ZEROCHAN)',
        danbooru: 'TAG DANBOORU DITEMUKAN'
    };
    const footerMap = {
        pixiv: '[ Pixiv ] Reply pesan ini dengan nomor urut karakter (atau tambah sfw/nsfw, misal: *1* atau *1 nsfw*).',
        zerochan: '[ Zerochan ] Reply pesan ini dengan nomor urut karakter untuk melihat gambar.',
        danbooru: '[ Danbooru ] Reply pesan ini dengan nomor urut tag (atau tambah sfw/nsfw, misal: *1* atau *1 nsfw*).'
    };

    const lines = tags.map((tag, index) => `[${index + 1}] ${tag.label}`);
    return `*${headerMap[gateway] || 'TAG DITEMUKAN'}*\n\n${lines.join('\n')}\n\n_${footerMap[gateway] || 'Reply dengan nomor urut.'}_\n_Ketik *batal* untuk membatalkan._`;
}

function formatAnimeImageCaption(item, index, total, tagLabel) {
    const gatewayName = animeImageService.GATEWAYS[item.gateway]?.label || item.gateway;
    const parts = [
        `🖼️ *${gatewayName.toUpperCase()} — ${tagLabel}*`,
        `*Judul:* ${item.title || '-'}`,
        `*Artist / Karakter:* ${item.author || '-'}`,
        item.likes > 0 ? `*Likes / Bookmark:* ❤️ ${item.likes}` : null,
        `*Mode:* ${item.isNsfw ? 'NSFW 🔴' : 'SFW 🟢'}`,
        `*Gambar:* ${index + 1}/${total}`,
        item.sourceUrl ? `*Sumber:* ${item.sourceUrl}` : null,
        '',
        `_[ ${gatewayName} ] Reply pesan ini atau ketik *,next* untuk gambar selanjutnya._`
    ].filter(line => line !== null);

    return parts.join('\n');
}

async function sendCurrentAnimeImage(ctx, sesi) {
    const { sock, from, msg, senderId, reply } = ctx;
    const currentItem = sesi.items[sesi.index];
    if (!currentItem) {
        delete state.sesiWaifu[senderId];
        await reply('Nn... Arsip gambar sudah habis.');
        return;
    }

    const { buffer, item: resolved } = await animeImageService.downloadGatewayImage(currentItem);
    sesi.items[sesi.index] = resolved;
    const caption = formatAnimeImageCaption(resolved, sesi.index, sesi.items.length, sesi.chosenTag?.label || sesi.query);
    const sent = await sock.sendMessage(from, { image: buffer, caption }, { quoted: msg });
    if (sent?.key?.id) sesi.msgIds.add(sent.key.id);
}

async function startTagDiscovery(ctx, sesi, gateway) {
    const { sock, from, msg, senderId, reply } = ctx;
    const gatewayLabel = animeImageService.GATEWAYS[gateway]?.label || gateway;
    await reply(`Nn... Mencari daftar karakter/tag *${sesi.query}* di *${gatewayLabel}*... ⏳`);

    const tags = await animeImageService.searchTags(gateway, sesi.query);
    if (!tags.length) {
        delete state.sesiWaifu[senderId];
        await reply(`Nn... Tidak ditemukan tag yang cocok di *${gatewayLabel}* untuk kata kunci *${sesi.query}*.`);
        return true;
    }

    sesi.step = 'pick_tag';
    sesi.gateway = gateway;
    sesi.tags = tags;

    const sent = await sock.sendMessage(from, { text: formatTagDiscoveryText(gateway, tags) }, { quoted: msg });
    if (sent?.key?.id) sesi.msgIds.add(sent.key.id);
    return true;
}

async function executeAnimeImageSearch(ctx, sesi, chosenTag, isNsfw) {
    const { senderId, isOwner, callTarget, reply } = ctx;
    const premiumIdentity = callTarget ? `${callTarget}@s.whatsapp.net` : null;

    if (isNsfw && !isOwner && !AIProvider.hasActivePremium(senderId, premiumIdentity)) {
        delete state.sesiWaifu[senderId];
        await reply('❌ Nn... Mode NSFW (R-18) dikunci secara eksklusif untuk pengguna *VIP Premium*.\n\nKetik *,premium* untuk berlangganan.');
        return true;
    }

    if (!cekDanPotongLimit(senderId)) {
        delete state.sesiWaifu[senderId];
        await reply('Nn... Token habis.');
        return true;
    }

    const gatewayLabel = animeImageService.GATEWAYS[sesi.gateway]?.label || sesi.gateway;
    await reply(`Nn... Mengambil gambar *${chosenTag.label}* dari *${gatewayLabel}* (${isNsfw ? 'NSFW' : 'SFW'})... ⏳`);

    try {
        const result = await animeImageService.fetchPosts(sesi.gateway, chosenTag.tag, { isNsfw, page: 1 });
        if (!result.items.length) {
            kembalikanLimit(senderId);
            delete state.sesiWaifu[senderId];
            await reply(`Nn... Tidak ditemukan gambar ${isNsfw ? 'NSFW' : 'SFW'} untuk tag *${chosenTag.label}* di *${gatewayLabel}*.`);
            return true;
        }

        sesi.step = 'viewing';
        sesi.chosenTag = chosenTag;
        sesi.isNsfw = isNsfw;
        sesi.page = 1;
        sesi.activeQuery = result.usedQuery;
        sesi.hasMore = result.hasMore;
        sesi.items = result.items;
        sesi.index = 0;

        await sendCurrentAnimeImage(ctx, sesi);
    } catch (error) {
        console.error(`[ANIME-IMG] Error ${sesi.gateway}:`, error.message);
        kembalikanLimit(senderId);
        delete state.sesiWaifu[senderId];
        await reply(`Nn... Gagal mengambil gambar dari *${gatewayLabel}*. Coba lagi beberapa saat lagi.`);
    }
    return true;
}

async function handle(ctx) {
    const { sock, msg, from, senderId, callTarget, isOwner, textClean, textLower, isQuoted, quotedStanzaId, reply } = ctx;
    const premiumIdentity = callTarget ? `${callTarget}@s.whatsapp.net` : null;
    const parts = textClean.trim().split(/\s+/);
    const command = parts[0].toLowerCase();
    const rawArgs = parts.slice(1).join(' ').trim();

    // ==========================================
    // HANDLER SESI TIKTOK (INTERAKTIF)
    // ==========================================
    if (state.sesiTikTok[senderId]) {
        const pilihan = textLower;
        const sesi = state.sesiTikTok[senderId];
        const data = sesi.data;
        clearTimeout(sesi.timer);

        if (pilihan.startsWith(',') && pilihan !== ',batal') {
            delete state.sesiTikTok[senderId];
            // Jatuh ke handler lain
        } else if (pilihan === 'batal' || pilihan === 'cancel' || pilihan === ',batal') {
            delete state.sesiTikTok[senderId];
            kembalikanLimit(senderId);
            await reply('Nn... Ekstraksi dibatalkan.');
            return true;
        } else {
            try {
                if (sesi.isImage) {
                    if (pilihan === '1') {
                        const imageUrls = data.images.slice(0, 16);
                        await reply(`Nn... Mengirim ${imageUrls.length} foto sebagai satu album...`);
                        const imageBuffers = await Promise.all(imageUrls.map(imageUrl => downloaderService.fetchBuffer(imageUrl, 60000)));
                        const album = await sock.sendMessage(from, {
                            album: { expectedImageCount: imageBuffers.length },
                            caption: `Gambar TikTok (${imageBuffers.length} foto)`
                        }, { quoted: msg });

                        for (const [index, imageBuffer] of imageBuffers.entries()) {
                            await sock.sendMessage(from, {
                                image: imageBuffer,
                                albumParentKey: album.key,
                                ...(index === imageBuffers.length - 1 ? { caption: 'Nn... Semua foto sudah dikirim dalam satu album.' } : {})
                            });
                        }
                    } else if (pilihan === '2') {
                        const imageUrls = data.images.slice(0, 16);
                        await reply(`Nn... Mengubah ${imageUrls.length} foto menjadi stiker...`);
                        const imageBuffers = await Promise.all(imageUrls.map(imageUrl => downloaderService.fetchBuffer(imageUrl, 60000)));
                        for (const imageBuffer of imageBuffers) {
                            await sock.sendMessage(from, { sticker: await imageToStickerBuffer(imageBuffer) }, { quoted: msg });
                        }
                    } else if (pilihan === '3') {
                        await reply('Nn... Mengamankan audio...');
                        await sock.sendMessage(from, { audio: { url: data.music }, mimetype: 'audio/mp4' });
                    } else if (!isNaN(pilihan) && parseInt(pilihan) >= 4 && parseInt(pilihan) <= (data.images.length + 3)) {
                        const i = parseInt(pilihan) - 4;
                        await reply(`Nn... Mengamankan gambar urutan ke-${i + 1}...`);
                        await sock.sendMessage(from, { image: { url: data.images[i] } });
                    } else if (!isNaN(pilihan) && parseInt(pilihan) >= data.images.length + 4 && parseInt(pilihan) <= (data.images.length * 2 + 3)) {
                        const i = parseInt(pilihan) - data.images.length - 4;
                        await reply(`Nn... Mengubah gambar urutan ke-${i + 1} menjadi stiker...`);
                        const imageBuffer = await downloaderService.fetchBuffer(data.images[i], 60000);
                        await sock.sendMessage(from, { sticker: await imageToStickerBuffer(imageBuffer) }, { quoted: msg });
                    } else {
                        await reply('Nn... Pilihan tidak valid.');
                        return true;
                    }
                } else {
                    if (pilihan === '1') {
                        await reply('Nn... Mengamankan dan mengonversi video...');
                        const video = await normalizeTikTokVideo(await downloaderService.fetchBuffer(data.play, 60000));
                        await sock.sendMessage(from, { video, mimetype: 'video/mp4', caption: 'Nn... Video tanpa watermark.' });
                    } else if (pilihan === '2') {
                        await reply('Nn... Mengirim audio...');
                        await sock.sendMessage(from, { audio: { url: data.music }, mimetype: 'audio/mp4' });
                    } else if (pilihan === '3') {
                        await reply('Nn... Mengamankan video dan audio...');
                        const video = await normalizeTikTokVideo(await downloaderService.fetchBuffer(data.play, 60000));
                        await sock.sendMessage(from, { video, mimetype: 'video/mp4', caption: 'Nn... Video tanpa watermark.' });
                        await sock.sendMessage(from, { audio: { url: data.music }, mimetype: 'audio/mp4' });
                    } else {
                        await reply('Nn... Pilihan tidak valid. Pilih 1, 2, atau 3.');
                        return true;
                    }
                }
                delete state.sesiTikTok[senderId];
                return true;
            } catch (error) {
                delete state.sesiTikTok[senderId];
                kembalikanLimit(senderId);
                await reply('Nn... Gagal mengunduh.');
                return true;
            }
        }
    }

    // ==========================================
    // HANDLER SESI WAIFU / PIXIV / ZEROCHAN / DANBOORU
    // ==========================================
    if (state.sesiWaifu[senderId]) {
        const sesi = state.sesiWaifu[senderId];
        const pilihan = textLower.trim();

        if (pilihan.startsWith(',') && pilihan !== ',next' && pilihan !== ',batal') {
            delete state.sesiWaifu[senderId];
            // Jatuh ke handler command lain
        } else if (pilihan === 'batal' || pilihan === 'cancel' || pilihan === ',batal') {
            delete state.sesiWaifu[senderId];
            await reply('Nn... Pencarian gambar anime dibatalkan.');
            return true;
        } else if (sesi.step === 'viewing') {
            if (pilihan === ',next' || pilihan === 'next' || pilihan === 'lanjut') {
                sesi.index += 1;
                if (sesi.index >= sesi.items.length && sesi.hasMore) {
                    try {
                        sesi.page += 1;
                        const nextPage = await animeImageService.fetchPosts(sesi.gateway, sesi.chosenTag.tag, {
                            isNsfw: sesi.isNsfw,
                            page: sesi.page,
                            activeQuery: sesi.activeQuery
                        });
                        if (nextPage.items.length > 0) {
                            sesi.items.push(...nextPage.items);
                            sesi.hasMore = nextPage.hasMore;
                        } else {
                            sesi.hasMore = false;
                        }
                    } catch {
                        sesi.hasMore = false;
                    }
                }

                if (sesi.index >= sesi.items.length) {
                    delete state.sesiWaifu[senderId];
                    await reply('Nn... Semua gambar pada pencarian ini sudah habis.');
                    return true;
                }

                try {
                    await reply('Nn... Memuat gambar selanjutnya... ⏳');
                    await sendCurrentAnimeImage(ctx, sesi);
                } catch (err) {
                    console.error('[ANIME-IMG] Next error:', err.message);
                    await reply('Nn... Gagal memuat gambar ini. Ketik *,next* lagi untuk mencoba gambar berikutnya.');
                }
                return true;
            }
            // Jika user membalas pesan gambar tapi bukan ,next, abaikan sesi bila user tidak me-reply pesan sesi
            if (!isQuoted || !sesi.msgIds?.has(quotedStanzaId)) {
                delete state.sesiWaifu[senderId];
                // Jatuh ke handler lain (mis. chat AI biasa di PM)
            } else {
                await reply('Nn... Ketik *,next* untuk gambar selanjutnya, atau *,batal* untuk selesai.');
                return true;
            }
        } else if (sesi.step === 'gateway') {
            const gatewayMap = {
                '1': 'pixiv', 'pixiv': 'pixiv',
                '2': 'zerochan', 'zerochan': 'zerochan',
                '3': 'danbooru', 'danbooru': 'danbooru'
            };
            const chosenGateway = gatewayMap[pilihan];
            if (!chosenGateway) {
                await reply('Nn... Pilihan tidak valid. Balas dengan angka *1* (Pixiv), *2* (Zerochan), atau *3* (Danbooru).');
                return true;
            }
            try {
                await startTagDiscovery(ctx, sesi, chosenGateway);
            } catch (err) {
                delete state.sesiWaifu[senderId];
                await reply(`Nn... Gagal menghubungi server ${chosenGateway}: ${err.message}`);
            }
            return true;
        } else if (sesi.step === 'pick_tag') {
            const match = pilihan.match(/^(\d+)(?:\s+(sfw|nsfw))?$/i);
            if (!match) {
                await reply(`Nn... Balas dengan nomor urut tag (1-${sesi.tags.length}), atau ketik *batal*.`);
                return true;
            }
            const idx = parseInt(match[1], 10) - 1;
            const chosenTag = sesi.tags[idx];
            if (!chosenTag) {
                await reply(`Nn... Nomor tidak tersedia. Pilih angka 1 sampai ${sesi.tags.length}.`);
                return true;
            }

            const inlineMode = match[2]?.toLowerCase() || null;
            if (sesi.gateway === 'zerochan') {
                return executeAnimeImageSearch(ctx, sesi, chosenTag, false);
            }
            if (inlineMode) {
                return executeAnimeImageSearch(ctx, sesi, chosenTag, inlineMode === 'nsfw');
            }

            sesi.step = 'pick_mode';
            sesi.chosenTag = chosenTag;
            const sent = await sock.sendMessage(from, {
                text: `Nn... Tag *${chosenTag.label}* dipilih.\nBalas dengan:\n1️⃣ *SFW* 🟢\n2️⃣ *NSFW* 🔴 _(Khusus VIP Premium)_\n\n_Ketik *batal* untuk membatalkan._`
            }, { quoted: msg });
            if (sent?.key?.id) sesi.msgIds.add(sent.key.id);
            return true;
        } else if (sesi.step === 'pick_mode') {
            let isNsfw = null;
            if (pilihan === '1' || pilihan === 'sfw') isNsfw = false;
            else if (pilihan === '2' || pilihan === 'nsfw') isNsfw = true;

            if (isNsfw === null) {
                await reply('Nn... Balas dengan *1 / SFW* atau *2 / NSFW*, atau ketik *batal*.');
                return true;
            }
            return executeAnimeImageSearch(ctx, sesi, sesi.chosenTag, isNsfw);
        }
    }

    // ==========================================
    // TIKTOK DOWNLOADER (via downloader.service.js)
    // ==========================================
    if ([',tiktok', ',tt'].includes(command)) {
        const urlMatch = textClean.match(/https?:\/\/[^\s]+/i);
        const url = urlMatch ? urlMatch[0] : '';
        if (!url) {
            await reply('Nn... Masukkan link TikTok-nya. Contoh: *,tiktok https://vt.tiktok.com/...*');
            return true;
        }
        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token habis.'); return true; }

        try {
            await reply('Nn... Menganalisis target TikTok...');
            const data = await downloaderService.fetchTikTokDetail(url);
            const isImage = data.images && data.images.length > 0;
            const timeoutId = setTimeout(() => {
                delete state.sesiTikTok[senderId];
                try { sock.sendMessage(from, { text: 'Nn... Sesi TikTok kedaluwarsa karena Sensei terlalu lama merespons.' }); } catch {}
            }, 120000);

            state.sesiTikTok[senderId] = { isImage, data, timer: timeoutId };

            let teks = `*Data Intel:* ${data.title || 'Tanpa Judul'}\n\nNn... Target adalah ${isImage ? 'gambar' : 'video'}. Pilih metode ekstraksi:\n${isImage ? '1️⃣ *Semua gambar sebagai album*\n2️⃣ *Semua gambar jadi stiker*\n3️⃣ *Sound saja*\n4️⃣ dst. *Gambar nomor tertentu*\n' : '1️⃣ *Video saja*\n2️⃣ *Sound saja*\n3️⃣ *Video & sound*\n'}\n_Ketik *batal* membatalkan._`;
            if (isImage) teks += `\nNomor stiker tertentu: *${data.images.length + 4}* sampai *${data.images.length * 2 + 3}*.\n`;
            await reply(teks);
        } catch (error) {
            kembalikanLimit(senderId);
            await reply('Nn... Gagal menembus TikTok.');
        }
        return true;
    }

    // ==========================================
    // GACHA PIXIV
    // ==========================================
    if (command === ',gacha') {
        const isNsfwRequest = textLower.includes('nsfw');
        if (isNsfwRequest && !isOwner && !AIProvider.hasActivePremium(senderId, premiumIdentity)) {
            await reply('❌ Nn... Mode *,gacha nsfw* dikunci secara eksklusif untuk pengguna *VIP Premium*.\n\nKetik *,premium* untuk berlangganan.');
            return true;
        }

        if (state.cooldownGacha.has(senderId)) {
            await reply('Nn... Jangan terburu-buru, Sensei. Tunggu 5-10 detik lagi agar server Pixiv tidak memblokir kita.');
            return true;
        }

        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token habis.'); return true; }

        state.cooldownGacha.add(senderId);
        setTimeout(() => state.cooldownGacha.delete(senderId), 7000);

        try {
            await reply('Nn... Mengundi target visual acak...');

            let gachaTags = ['オリジナル', '猫耳', 'ケモミミ', 'メイド', '制服', '女の子', '初音ミク', '風景'];
            if (isNsfwRequest) {
                gachaTags = ['魅惑の谷間', '極上の女体', '尻神様', '触手', 'おっぱい', 'R-18'];
            }
            const tagPilihan = gachaTags[Math.floor(Math.random() * gachaTags.length)];
            const result = await animeImageService.fetchPixivPosts(tagPilihan, { isNsfw: isNsfwRequest, page: 1 });
            if (!result.items.length) throw new Error('Tidak ada ilustrasi yang lolos filter');

            const chosen = result.items[0];
            const { buffer } = await animeImageService.downloadGatewayImage(chosen);
            await sock.sendMessage(from, {
                image: buffer,
                caption: `*Tema Undian:* ${tagPilihan}\n*Judul:* ${chosen.title}\n*Artist:* ${chosen.author}\n*Bookmark:* ❤️ ${chosen.likes}\n*Sumber:* ${chosen.sourceUrl}\n\nNn... Berhasil mengamankan target. 🎲`
            });
        } catch (error) {
            console.error('🚨 ERROR GACHA:', error.message);
            kembalikanLimit(senderId);
            await reply('Nn... Mesin gacha Pixiv sedang sibuk atau token Shiroko dibatasi sementara oleh Pixiv. Coba lagi nanti.');
        }
        return true;
    }

    // ==========================================
    // WAIFU (PILIH GATEWAY: PIXIV / ZEROCHAN / DANBOORU)
    // ==========================================
    if (command === ',waifu') {
        if (!rawArgs) {
            await reply('Nn... Masukkan nama karakter atau kata kunci yang ingin dicari.\nContoh: *,waifu shiroko*\n\n_Untuk mengganti karakter/istri chat AI, gunakan *,mybini*._');
            return true;
        }

        const sesi = {
            step: 'gateway',
            query: rawArgs,
            msgIds: new Set()
        };
        state.sesiWaifu[senderId] = sesi;

        const menuGateway = [
            '🖼️ *PENCARIAN GAMBAR WAIFU / ANIME*',
            `Kata kunci: *${rawArgs}*`,
            '',
            'Pilih sumber pencarian (gateway):',
            '1️⃣ *Pixiv* (Tag Jepang & Ilustrasi Populer)',
            '2️⃣ *Zerochan* (Karakter & Varian Kostum)',
            '3️⃣ *Danbooru* (Tag Booru + Jumlah Post)',
            '',
            '_Reply pesan ini dengan angka (1-3) atau ketik *batal*._'
        ].join('\n');

        const sent = await sock.sendMessage(from, { text: menuGateway }, { quoted: msg });
        if (sent?.key?.id) sesi.msgIds.add(sent.key.id);
        return true;
    }

    // ==========================================
    // PIXIV SEARCH (SHORTCUT LANGSUNG KE GATEWAY PIXIV)
    // ==========================================
    if (command === ',pixiv') {
        if (!rawArgs) {
            await reply('Nn... Masukkan nama karakter/kata kunci Pixiv.\nContoh: *,pixiv shiroko*');
            return true;
        }

        const sesi = {
            step: 'gateway',
            query: rawArgs,
            msgIds: new Set()
        };
        state.sesiWaifu[senderId] = sesi;

        try {
            await startTagDiscovery(ctx, sesi, 'pixiv');
        } catch (err) {
            delete state.sesiWaifu[senderId];
            await reply(`Nn... Gagal mencari tag Pixiv: ${err.message}`);
        }
        return true;
    }

    return false;
}

module.exports = { handle };
