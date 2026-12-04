// ==========================================
// COMMAND: DATA INTEL & ANIME VISUAL
// Handler: ,tiktok, ,pixiv, ,waifu, ,gacha, ,next + sesi handlers
// ==========================================
const { imageToStickerBuffer } = require('../utils/sticker');
const state = require('../config/state');
const { cekDanPotongLimit, kembalikanLimit } = require('../config/db');
const AIProvider = require('../services/ai/AIProvider');
const downloaderService = require('../services/downloader.service');
const animeImageService = require('../services/anime-image.service');
const { extractUrl } = require('./downloader');
const { handleUserError } = require('../utils/error-handler');

const TIKTOK_SESSION_TIMEOUT_MS = 120000;
const WAIFU_SESSION_TTL_MS = 3 * 60 * 1000;

function scheduleTikTokTimer(senderId, from, sock, timeoutMs = TIKTOK_SESSION_TIMEOUT_MS) {
    const timer = setTimeout(() => {
        delete state.sesiTikTok[senderId];
        kembalikanLimit(senderId);
        try {
            Promise.resolve(sock.sendMessage(from, {
                text: 'Nn... Sesi TikTok kedaluwarsa karena Sensei terlalu lama merespons. Token limit dikembalikan.'
            })).catch(() => {});
        } catch {}
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
    return timer;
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
    const { sock, msg, from, senderId, callTarget, isOwner, textClean, textLower, isQuoted, quotedStanzaId, quotedText, reply } = ctx;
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
                const fetchSlideBuffers = async (urls) => {
                    const settled = await Promise.allSettled(
                        urls.map(u => downloaderService.fetchBuffer(u, { timeout: 60000, expectedKind: 'image' }))
                    );
                    const buffers = settled.filter(r => r.status === 'fulfilled').map(r => r.value);
                    if (!buffers.length) throw new Error('Semua gambar slide TikTok gagal diunduh.');
                    return buffers;
                };

                const getTikTokVideoBuffer = async () => {
                    if (Buffer.isBuffer(data.buffer)) return data.buffer;
                    if (!data.play) throw new Error('Link video TikTok tidak tersedia.');
                    const rawBuffer = await downloaderService.fetchBuffer(data.play, { timeout: 60000, expectedKind: 'video' });
                    try {
                        return await downloaderService.normalizeVideoForWhatsApp(rawBuffer);
                    } catch (normErr) {
                        console.warn('[TIKTOK][FFMPEG] Gagal normalisasi video, mengirim buffer asli:', normErr.message);
                        return rawBuffer;
                    }
                };

                if (sesi.isImage) {
                    if (pilihan === '1') {
                        const imageUrls = data.images.slice(0, 16);
                        await reply(`Nn... Mengunduh ${imageUrls.length} foto TikTok...`);
                        const imageBuffers = await fetchSlideBuffers(imageUrls);
                        if (imageBuffers.length === 1) {
                            await sock.sendMessage(from, { image: imageBuffers[0], caption: 'Gambar TikTok' }, { quoted: msg });
                        } else {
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
                        }
                    } else if (pilihan === '2') {
                        const imageUrls = data.images.slice(0, 16);
                        await reply(`Nn... Mengubah ${imageUrls.length} foto menjadi stiker...`);
                        const imageBuffers = await fetchSlideBuffers(imageUrls);
                        for (const imageBuffer of imageBuffers) {
                            await sock.sendMessage(from, { sticker: await imageToStickerBuffer(imageBuffer) }, { quoted: msg });
                        }
                    } else if (pilihan === '3') {
                        if (!data.music) {
                            sesi.timer = scheduleTikTokTimer(senderId, from, sock);
                            await reply('Nn... Audio tidak tersedia untuk postingan TikTok ini. Pilih opsi lain atau ketik *batal*.');
                            return true;
                        }
                        await reply('Nn... Mengamankan audio...');
                        const audioBuffer = await downloaderService.fetchBuffer(data.music, { timeout: 60000, expectedKind: 'audio' });
                        await sock.sendMessage(from, { audio: audioBuffer, mimetype: 'audio/mp4', ptt: false }, { quoted: msg });
                    } else if (!isNaN(pilihan) && parseInt(pilihan, 10) >= 4 && parseInt(pilihan, 10) <= (data.images.length + 3)) {
                        const i = parseInt(pilihan, 10) - 4;
                        await reply(`Nn... Mengamankan gambar urutan ke-${i + 1}...`);
                        const imageBuffer = await downloaderService.fetchBuffer(data.images[i], { timeout: 60000, expectedKind: 'image' });
                        await sock.sendMessage(from, { image: imageBuffer }, { quoted: msg });
                    } else if (!isNaN(pilihan) && parseInt(pilihan, 10) >= data.images.length + 4 && parseInt(pilihan, 10) <= (data.images.length * 2 + 3)) {
                        const i = parseInt(pilihan, 10) - data.images.length - 4;
                        await reply(`Nn... Mengubah gambar urutan ke-${i + 1} menjadi stiker...`);
                        const imageBuffer = await downloaderService.fetchBuffer(data.images[i], { timeout: 60000, expectedKind: 'image' });
                        await sock.sendMessage(from, { sticker: await imageToStickerBuffer(imageBuffer) }, { quoted: msg });
                    } else {
                        sesi.timer = scheduleTikTokTimer(senderId, from, sock);
                        await reply('Nn... Pilihan tidak valid.');
                        return true;
                    }
                } else {
                    if (pilihan === '1') {
                        await reply('Nn... Mengamankan dan mengonversi video...');
                        const video = await getTikTokVideoBuffer();
                        await sock.sendMessage(from, { video, mimetype: 'video/mp4', caption: 'Nn... Video tanpa watermark.' }, { quoted: msg });
                    } else if (pilihan === '2') {
                        if (!data.music) {
                            sesi.timer = scheduleTikTokTimer(senderId, from, sock);
                            await reply('Nn... Audio tidak tersedia untuk video TikTok ini. Pilih *1* untuk video atau ketik *batal*.');
                            return true;
                        }
                        await reply('Nn... Mengirim audio...');
                        const audioBuffer = await downloaderService.fetchBuffer(data.music, { timeout: 60000, expectedKind: 'audio' });
                        await sock.sendMessage(from, { audio: audioBuffer, mimetype: 'audio/mp4', ptt: false }, { quoted: msg });
                    } else if (pilihan === '3') {
                        await reply('Nn... Mengamankan video dan audio...');
                        const video = await getTikTokVideoBuffer();
                        await sock.sendMessage(from, { video, mimetype: 'video/mp4', caption: 'Nn... Video tanpa watermark.' }, { quoted: msg });
                        if (data.music) {
                            try {
                                const audioBuffer = await downloaderService.fetchBuffer(data.music, { timeout: 60000, expectedKind: 'audio' });
                                await sock.sendMessage(from, { audio: audioBuffer, mimetype: 'audio/mp4', ptt: false }, { quoted: msg });
                            } catch (audioErr) {
                                console.error('[TIKTOK][AUDIO]', audioErr.message);
                                await reply('Nn... Video berhasil dikirim, tetapi audionya gagal diunduh.');
                            }
                        } else {
                            await reply('Nn... Video berhasil dikirim, namun audio terpisah tidak tersedia dari penyedia.');
                        }
                    } else {
                        sesi.timer = scheduleTikTokTimer(senderId, from, sock);
                        await reply('Nn... Pilihan tidak valid. Pilih 1, 2, atau 3.');
                        return true;
                    }
                }
                delete state.sesiTikTok[senderId];
                return true;
            } catch (error) {
                delete state.sesiTikTok[senderId];
                kembalikanLimit(senderId);
                await reply(handleUserError('TIKTOK', error, 'Nn... Gagal mengunduh media TikTok saat ini. Silakan coba lagi nanti.'));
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
        const isReplyingSession = isQuoted && Boolean(sesi.msgIds?.has(quotedStanzaId));

        if (sesi.expiresAt && Date.now() > sesi.expiresAt) {
            delete state.sesiWaifu[senderId];
        } else if (pilihan.startsWith(',') && pilihan !== ',next' && pilihan !== ',batal') {
            delete state.sesiWaifu[senderId];
            // Jatuh ke handler command lain
        } else if (pilihan === 'batal' || pilihan === 'cancel' || pilihan === ',batal') {
            delete state.sesiWaifu[senderId];
            await reply('Nn... Pencarian gambar anime dibatalkan.');
            return true;
        } else if (pilihan === ',next' && sesi.step !== 'viewing') {
            sesi.expiresAt = Date.now() + WAIFU_SESSION_TTL_MS;
            await reply('Nn... Selesaikan pilihan sumber/tag terlebih dahulu sebelum memakai *,next*, atau ketik *batal*.');
            return true;
        } else if (sesi.step === 'viewing') {
            sesi.expiresAt = Date.now() + WAIFU_SESSION_TTL_MS;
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
            if (!isReplyingSession) {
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
                if (!isReplyingSession) {
                    delete state.sesiWaifu[senderId];
                    // Jatuh ke handler lain agar chat biasa tidak terus-menerus dicegat
                } else {
                    sesi.expiresAt = Date.now() + WAIFU_SESSION_TTL_MS;
                    await reply('Nn... Pilihan tidak valid. Balas dengan angka *1* (Pixiv), *2* (Zerochan), atau *3* (Danbooru).');
                    return true;
                }
            } else {
                sesi.expiresAt = Date.now() + WAIFU_SESSION_TTL_MS;
                try {
                    await startTagDiscovery(ctx, sesi, chosenGateway);
                } catch (err) {
                    delete state.sesiWaifu[senderId];
                    await reply(handleUserError(`WAIFU:${chosenGateway}`, err, `Nn... Gagal menghubungi server ${chosenGateway}. Silakan coba lagi nanti.`));
                }
                return true;
            }
        } else if (sesi.step === 'pick_tag') {
            const match = pilihan.match(/^(\d+)(?:\s+(sfw|nsfw))?$/i);
            if (!match) {
                if (!isReplyingSession) {
                    delete state.sesiWaifu[senderId];
                } else {
                    sesi.expiresAt = Date.now() + WAIFU_SESSION_TTL_MS;
                    await reply(`Nn... Balas dengan nomor urut tag (1-${sesi.tags.length}), atau ketik *batal*.`);
                    return true;
                }
            } else {
                const idx = parseInt(match[1], 10) - 1;
                const chosenTag = sesi.tags[idx];
                if (!chosenTag) {
                    sesi.expiresAt = Date.now() + WAIFU_SESSION_TTL_MS;
                    await reply(`Nn... Nomor tidak tersedia. Pilih angka 1 sampai ${sesi.tags.length}.`);
                    return true;
                }

                sesi.expiresAt = Date.now() + WAIFU_SESSION_TTL_MS;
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
            }
        } else if (sesi.step === 'pick_mode') {
            let isNsfw = null;
            if (pilihan === '1' || pilihan === 'sfw') isNsfw = false;
            else if (pilihan === '2' || pilihan === 'nsfw') isNsfw = true;

            if (isNsfw === null) {
                if (!isReplyingSession) {
                    delete state.sesiWaifu[senderId];
                } else {
                    sesi.expiresAt = Date.now() + WAIFU_SESSION_TTL_MS;
                    await reply('Nn... Balas dengan *1 / SFW* atau *2 / NSFW*, atau ketik *batal*.');
                    return true;
                }
            } else {
                sesi.expiresAt = Date.now() + WAIFU_SESSION_TTL_MS;
                return executeAnimeImageSearch(ctx, sesi, sesi.chosenTag, isNsfw);
            }
        }
    }

    // ==========================================
    // TIKTOK DOWNLOADER (via downloader.service.js)
    // ==========================================
    if ([',tiktok', ',tt'].includes(command)) {
        const url = extractUrl(textClean, quotedText);
        if (!url) {
            await reply('Nn... Masukkan link TikTok-nya. Contoh: *,tiktok https://vt.tiktok.com/...*');
            return true;
        }
        if (downloaderService.detectPlatform(url) !== 'tiktok') {
            await reply('Nn... Link tersebut bukan URL TikTok yang valid. Gunakan *,dl <url>* untuk platform lain.');
            return true;
        }
        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token habis.'); return true; }

        try {
            await reply('Nn... Menganalisis target TikTok...');
            const data = await downloaderService.fetchTikTokDetail(url);
            const isImage = data.images && data.images.length > 0;
            if (state.sesiTikTok[senderId]?.timer) {
                clearTimeout(state.sesiTikTok[senderId].timer);
            }
            const timeoutId = scheduleTikTokTimer(senderId, from, sock);

            state.sesiTikTok[senderId] = { isImage, data, timer: timeoutId };

            let teks = `*Data Intel:* ${data.title || 'Tanpa Judul'}\n\nNn... Target adalah ${isImage ? 'gambar' : 'video'}. Pilih metode ekstraksi:\n${isImage ? '1️⃣ *Semua gambar sebagai album*\n2️⃣ *Semua gambar jadi stiker*\n3️⃣ *Sound saja*\n4️⃣ dst. *Gambar nomor tertentu*\n' : '1️⃣ *Video saja*\n2️⃣ *Sound saja*\n3️⃣ *Video & sound*\n'}\n_Ketik *batal* membatalkan._`;
            if (isImage) teks += `\nNomor stiker tertentu: *${data.images.length + 4}* sampai *${data.images.length * 2 + 3}*.\n`;
            await reply(teks);
        } catch (error) {
            console.error('[TIKTOK]', error.message);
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
            msgIds: new Set(),
            expiresAt: Date.now() + WAIFU_SESSION_TTL_MS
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
            msgIds: new Set(),
            expiresAt: Date.now() + WAIFU_SESSION_TTL_MS
        };
        state.sesiWaifu[senderId] = sesi;

        try {
            await startTagDiscovery(ctx, sesi, 'pixiv');
        } catch (err) {
            delete state.sesiWaifu[senderId];
            await reply(handleUserError('PIXIV', err, 'Nn... Gagal mencari tag Pixiv saat ini. Silakan coba lagi nanti.'));
        }
        return true;
    }

    if (command === ',next') {
        await reply('Nn... Belum ada sesi pencarian gambar aktif.\nMulai dulu dengan *,waifu <karakter>* atau *,pixiv <tag>*.');
        return true;
    }

    return false;
}

module.exports = { handle, scheduleTikTokTimer };
