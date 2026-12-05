// ==========================================
// COMMAND: EKSEKUSI MEDIA
// Handler: ,stiker, ,toimg, ,pdf2jpg, ,gambar, ,dengar, ,meme + sesi handler
// ==========================================
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const state = require('../config/state');
const { cekDanPotongLimit, kembalikanLimit } = require('../config/db');
const { tambahMetadataStiker, imageToStickerBuffer, stickerWebpToPngBuffer } = require('../utils/sticker');
const { antrianGambar, prosesAntrianGambar, isComfyUIActive } = require('../services/comfyui.service');
const sharp = require('sharp');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');
const pixaiService = require('../services/pixai.service');
const AIProvider = require('../services/ai/AIProvider');
const { handleUserError } = require('../utils/error-handler');
const { getCoreNumber } = require('../utils/helpers');
const mediaQueue = require('../services/media-queue.service');
const imageHub = require('../services/ai/image-hub.service');
const { sendButtonsSafe } = require('../utils/interactive');

const IMPACT_FONT_PATH = path.join(__dirname, '..', 'impact.ttf');
if (fs.existsSync(IMPACT_FONT_PATH)) {
    try { GlobalFonts.registerFromPath(IMPACT_FONT_PATH, 'Impact'); } catch {}
}

function wrapCanvasText(ctx, text, maxWidth) {
    const paragraphs = String(text || '').replace(/\r/g, '').split('\n');
    const lines = [];
    for (const para of paragraphs) {
        const words = para.trim().split(/\s+/).filter(Boolean);
        if (!words.length) continue;
        let current = '';
        for (const word of words) {
            const candidate = current ? `${current} ${word}` : word;
            if (ctx.measureText(candidate).width <= maxWidth) {
                current = candidate;
            } else if (current) {
                lines.push(current);
                current = word;
            } else {
                // Pecah kata tunggal yang terlalu panjang
                let chunk = '';
                for (const ch of word) {
                    if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
                        lines.push(chunk);
                        chunk = ch;
                    } else {
                        chunk += ch;
                    }
                }
                current = chunk;
            }
        }
        if (current) lines.push(current);
    }
    return lines.length ? lines : [String(text || '').trim()];
}

async function renderMemeBuffer(inputBuffer, { text, position = 'bawah', format = 'stiker' }) {
    let pipeline = sharp(inputBuffer).rotate();
    if (format === 'stiker') {
        pipeline = pipeline.resize(512, 512, { fit: 'cover', position: 'centre' });
    } else {
        const meta = await sharp(inputBuffer).rotate().metadata();
        if (meta.width && meta.height && Math.max(meta.width, meta.height) > 2048) {
            pipeline = pipeline.resize(2048, 2048, { fit: 'inside', withoutEnlargement: true });
        }
    }

    const basePng = await pipeline.png().toBuffer();
    const img = await loadImage(basePng);
    const width = img.width;
    const height = img.height;

    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, width, height);

    const maxTextWidth = width * 0.92;
    const maxTextHeight = height * 0.45;
    const minFontSize = Math.max(16, Math.round(width / 20));
    let fontSize = Math.max(24, Math.round(width / 8));
    let lines = [];

    while (fontSize >= minFontSize) {
        ctx.font = `bold ${fontSize}px "Impact", "DejaVu Sans", sans-serif`;
        lines = wrapCanvasText(ctx, text, maxTextWidth);
        const lineHeight = Math.round(fontSize * 1.15);
        const widest = Math.max(...lines.map(l => ctx.measureText(l).width), 0);
        if (lines.length * lineHeight <= maxTextHeight && widest <= maxTextWidth) break;
        fontSize -= 2;
    }

    const lineHeight = Math.round(fontSize * 1.15);
    const padY = Math.max(10, Math.round(height * 0.03));
    const totalHeight = lines.length * lineHeight;
    const startY = position === 'atas'
        ? padY
        : Math.max(padY, height - totalHeight - padY);

    ctx.font = `bold ${fontSize}px "Impact", "DejaVu Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.lineWidth = Math.max(3, Math.round(fontSize / 10));
    ctx.strokeStyle = '#000000';
    ctx.fillStyle = '#FFFFFF';

    for (let i = 0; i < lines.length; i++) {
        const y = startY + i * lineHeight;
        ctx.strokeText(lines[i], width / 2, y);
        ctx.fillText(lines[i], width / 2, y);
    }

    const renderedPng = canvas.toBuffer('image/png');
    if (format === 'stiker') {
        const webp = await sharp(renderedPng).webp({ quality: 75 }).toBuffer();
        return tambahMetadataStiker(webp, 'Meme Shiroko', 'Bot Shiroko');
    }
    return sharp(renderedPng).jpeg({ quality: 90 }).toBuffer();
}

async function renderWatermarkBuffer(inputBuffer, { text, position = 'kiri bawah', fontSize = 18, isSticker = false }) {
    let pipeline = sharp(inputBuffer).rotate();
    if (isSticker) {
        pipeline = pipeline.resize(512, 512, { fit: 'cover', position: 'centre' });
    }
    const basePng = await pipeline.png().toBuffer();
    const img = await loadImage(basePng);
    const width = img.width;
    const height = img.height;

    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, width, height);

    const scale = Math.max(0.75, Math.min(width, height) / 512);
    const px = Math.max(16, Math.round((fontSize || 18) * scale));
    const margin = Math.max(16, Math.round(Math.min(width, height) * 0.035));
    const cleanText = String(text || 'Shiroko Bot').replace(/\r?\n/g, ' ').trim();

    ctx.font = `bold ${px}px "Impact", "DejaVu Sans", sans-serif`;
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.lineWidth = Math.max(2, Math.round(px / 14));
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.32)';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';

    const isRight = position.includes('kanan');
    const isCenter = position.includes('tengah');
    const isTop = position.includes('atas');

    ctx.textAlign = isRight ? 'right' : isCenter ? 'center' : 'left';
    ctx.textBaseline = isTop ? 'top' : isCenter ? 'middle' : 'bottom';

    const x = isRight ? width - margin : isCenter ? width / 2 : margin;
    const y = isTop ? margin : isCenter ? height / 2 : height - margin;

    ctx.strokeText(cleanText, x, y, width - margin * 2);
    ctx.fillText(cleanText, x, y, width - margin * 2);

    const renderedPng = canvas.toBuffer('image/png');
    if (isSticker) {
        const webp = await sharp(renderedPng).webp({ quality: 75 }).toBuffer();
        return tambahMetadataStiker(webp, 'Watermark Shiroko', cleanText);
    }
    return sharp(renderedPng).jpeg({ quality: 90 }).toBuffer();
}

function escapeSvgText(value) {
    return String(value || '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[ch]));
}

function parseWatermark(value) {
    const raw = value.trim().slice(0, 100);
    const positions = ['kiri atas', 'kanan atas', 'kiri bawah', 'kanan bawah', 'tengah'];
    const sizes = { kecil: 18, normal: 24, besar: 34 };
    let position = 'kiri bawah';
    let fontSize = sizes.kecil;
    let text = raw;
    for (const item of positions) if (text.toLowerCase().includes(item)) { position = item; text = text.replace(new RegExp(item, 'ig'), '').trim(); }
    for (const [name, size] of Object.entries(sizes)) if (text.toLowerCase().includes(name)) { fontSize = size; text = text.replace(new RegExp(name, 'ig'), '').trim(); }
    return { text: text || 'Shiroko Bot', position, fontSize };
}

function watermarkSvg(width, height, options) {
    const scale = Math.max(0.75, Math.min(width, height) / 512);
    const fontSize = Math.max(14, Math.round(options.fontSize * scale));
    const margin = Math.max(12, Math.round(Math.min(width, height) * 0.035));
    const anchor = options.position.includes('kanan') ? 'end' : options.position.includes('tengah') ? 'middle' : 'start';
    const x = anchor === 'end' ? width - margin : anchor === 'middle' ? width / 2 : margin;
    const y = options.position.includes('atas') ? margin + fontSize : options.position.includes('tengah') ? height / 2 : height - margin;
    return Buffer.from(`<svg width="${width}" height="${height}"><text x="${x}" y="${y}" text-anchor="${anchor}" font-family="sans-serif" font-size="${fontSize}" font-weight="bold" fill="white" stroke="black" stroke-width="${Math.max(1, Math.round(fontSize / 14))}" paint-order="stroke" opacity="0.52">${escapeSvgText(options.text)}</text></svg>`);
}

async function handle(ctx) {
    const { sock, msg, normalizedMessage, from, senderId, callTarget, isOwner, textClean, textLower, msgType,
            isQuoted, quotedMsg, quotedType, albumMessages, albumParentId,
            getAlbumMessagesForMessage, getImageMessage, reply, downloadMediaBaileys } = ctx;
    const premiumIdentity = callTarget ? `${callTarget}@s.whatsapp.net` : null;

    function dispatchPixaiRender({ targetFrom, targetMsg, prompt, cost }) {
        return pixaiService.tambahAntrianPixAI({
            prompt,
            senderId,
            reply,
            onSuccess: async (buffer) => {
                await sock.sendMessage(targetFrom, {
                    image: buffer,
                    caption: `🎨 *[ PIXAI.ART GENERATED ]*\n\n*Prompt:* ${prompt}\n🤖 *Model:* PixAI.art (Anime Generator)`
                }, { quoted: targetMsg });
            },
            onError: async (error) => {
                console.error('🚨 ERROR PIXAI:', error.message);
                kembalikanLimit(senderId, cost);
                await reply('❌ Nn... Gambar belum bisa dibuat sekarang. Silakan coba lagi nanti.');
            }
        });
    }

    // ==========================================
    // HANDLER ,PIXAI / ,CIVITAI / ,HORDE (ANIME HD GENERATOR)
    // ==========================================
    if (
        textLower.startsWith(',pixai ') || textLower === ',pixai' ||
        textLower.startsWith(',civitai ') || textLower === ',civitai' ||
        textLower.startsWith(',horde ') || textLower === ',horde'
    ) {
        const cmdUsed = textLower.split(' ')[0];
        const isHordeCmd = cmdUsed === ',horde';
        const isCivitaiCmd = cmdUsed === ',civitai';
        const prompt = textClean.split(' ').slice(1).join(' ').trim();
        if (!prompt) {
            await reply(
                `Nn... Tolong masukkan prompt setelah perintah *${cmdUsed}*.\n\n` +
                `Contoh:\n*${cmdUsed} 1girl, sunaookami shiroko, halo, blue archive, detailed eyes*\n\n` +
                `Flag model opsional:\n• \`--animagine\` (Animagine XL 4.0 — default, cepat)\n• \`--nova\` (Nova Anime XL)\n• \`--noob\` (NoobAI-XL)\n• \`--fab\` (Fabricated XL v7.0)\n• \`--real\` (Juggernaut XL)\n• \`--turbo\` (Anima-Turbo via AI Horde)`
            );
            return true;
        }

        const cost = 2;
        if (!isOwner && !cekDanPotongLimit(senderId, cost)) {
            await reply(`Nn... Token harian Sensei tidak cukup. Perintah ini membutuhkan *${cost} limit token*.`);
            return true;
        }

        const parsed = imageHub.parsePromptFlags(prompt);
        const cleanPrompt = parsed.prompt || prompt;
        const routeFlags = {
            ...parsed.flags,
            ...(isHordeCmd ? { horde: true } : { civitai: isCivitaiCmd || !parsed.flags.horde })
        };

        const pixaiAuth = require('../pixai-auth');
        const hasPixaiToken = !isHordeCmd && !isCivitaiCmd && !parsed.flags.civitai && !parsed.flags.horde && !process.env.CIVITAI_API_KEY && pixaiAuth.getAllTokens().length > 0;
        if (hasPixaiToken) {
            const pos = dispatchPixaiRender({ targetFrom: from, targetMsg: msg, prompt: cleanPrompt, cost });
            await reply(`🎨 *[ PIXAI.ART ANIME GENERATOR ]*\n\nNn... Pesanan diterima! Posisi antreanmu saat ini: *${pos}*.\nMohon tunggu sebentar ya, Sensei... 🐺✨`);
            return true;
        }

        const route = imageHub.resolveTargetRoute(senderId, routeFlags);
        await reply(`🎨 *[ ANIME HD GENERATOR ]*\n\nNn... Merender ilustrasi HD via *${route.label}*... Mohon tunggu sebentar ya, Sensei 🐺✨`);
        try {
            const res = await imageHub.generateImageBuffer({ prompt: cleanPrompt, senderId, flags: routeFlags, isOwner });
            await sock.sendMessage(from, {
                image: res.buffer,
                mimetype: res.mime || 'image/png',
                caption: `🎨 *[ ANIME HD GENERATOR ]*\n\n*Prompt:* ${cleanPrompt}\n🤖 *Model:* ${res.label || res.model || route.label}`
            }, { quoted: msg });
            const { incrementStat } = require('../config/database');
            incrementStat('imageGenerated');
        } catch (err) {
            if (!isOwner) kembalikanLimit(senderId, cost);
            await reply(handleUserError('MEDIA:ANIMEHD', err, '❌ Nn... Gagal merender gambar anime saat ini. Silakan coba lagi nanti.\n_Token limit dikembalikan._'));
        }
        return true;
    }

    // ==========================================
    // HANDLER ,API-PIXAI (WEB AUTH OTP GENERATOR)
    // ==========================================
    if ([',api-pixai', ',pixailink'].includes(textLower)) {
        const webAuth = require('../services/pixai-web-auth.service');
        const { otp, expiresInMinutes } = webAuth.createOtp(msg.key.remoteJid);

        const webUrl = process.env.WEB_SHIROKO_URL || 'https://shiroko-project.com';
        let linkMsg = `🌐 *[ PIXAI WEB AUTH OTP ]*\n\n`;
        linkMsg += `Nn... Akses generator Web Auth untuk akun Anda.\n\n`;
        linkMsg += `🔗 *Website:* ${webUrl}/pixai-api\n`;
        linkMsg += `🔑 *Kode OTP:* *${otp}*\n\n`;
        linkMsg += `_Kode ini hanya berlaku ${expiresInMinutes} menit, sekali pakai, dan jangan dibagikan ke siapa pun._ 🎨✨`;

        await reply(linkMsg);
        return true;
    }

    // ==========================================
    // HANDLER ,CEKPIXAI (CEK STATUS PIXAI TOKEN)
    // ==========================================
    if ([',cekpixai', ',pixaitoken'].includes(textLower)) {
        if (!isOwner) {
            await reply('❌ Perintah ini khusus Komandan (Owner).');
            return true;
        }
        const pixaiAuth = require('../pixai-auth');
        const tokens = pixaiAuth.getAllTokens();
        if (tokens.length === 0) {
            await reply('❌ *[ PIXAI TOKEN POOL ]*\n\nNn... Belum ada PIXAI_TOKEN yang terpasang pada .env server.');
            return true;
        }

        let textInfo = `🔑 *[ STATUS PIXAI TOKEN POOL ]*\nTotal Token: *${tokens.length} Key(s)*\n\n`;

        for (let idx = 0; idx < tokens.length; idx++) {
            const t = tokens[idx];
            const payload = pixaiAuth.decodeJwt(t);

            textInfo += `*🔑 Token #${idx + 1}:*\n`;
            if (payload) {
                textInfo += `• *User ID:* \`${payload.sub || 'N/A'}\`\n`;
                if (payload.exp) {
                    const expDate = new Date(payload.exp * 1000);
                    const now = new Date();
                    const diffDays = ((expDate - now) / (1000 * 60 * 60 * 24)).toFixed(1);
                    const isExpired = diffDays <= 0;
                    textInfo += `• *Masa Aktif:* ${isExpired ? 'KEDALUWARSA 🔴' : `*${diffDays} Hari Tersisa* 🟢`}\n`;
                }
            } else {
                textInfo += `• *Format:* Custom Token\n`;
            }
            textInfo += `• *Status Kredit:* *Aktif / Siap Render* 💎\n`;
            textInfo += `• *Status Server:* Siap Digunakan ✨\n\n`;
        }
        
        textInfo += `📊 *Antrean Aktif:* ${pixaiService.antrianPixAI.length} pesanan\n`;
        textInfo += '_Sistem pemantauan kredit & failover otomatis aktif untuk seluruh token pool._ 🎨✨';
        
        await reply(textInfo);
        return true;
    }

    // ==========================================
    // HANDLER ,BUATPIXAI / ,GENPIXAI (PIXAI API TOKEN GENERATOR)
    // ==========================================
    if (textLower.startsWith(',buatpixai') || textLower.startsWith(',genpixai')) {
        const isPrivateChat = !String(msg.key.remoteJid || '').endsWith('@g.us');
        if (!isPrivateChat) {
            await reply('🔒 Nn... Demi keamanan, perintah ini hanya bisa dijalankan di Private Chat (japri). Kredensial tidak boleh dikirim di grup.');
            return true;
        }
        const args = textClean.split(' ').slice(1);
        if (args.length < 2) {
            await reply('🔑 *[ PIXAI API TOKEN GENERATOR ]*\n\nNn... Fitur ini digunakan untuk membuat/mengambil Token API PixAI baru dari akun PixAI.\n\n*Format:* \n*,buatpixai [email_pixai] [password_pixai]*\n\n⚠️ *Perhatian:* Jalankan perintah ini di Private Chat (Japri) demi keamanan password Anda!');
            return true;
        }

        const email = args[0].trim();
        const password = args.slice(1).join(' ').trim();

        await reply(`🔑 Nn... Sedang memproses pembuatan API Token PixAI untuk *${email}*...`);

        try {
            const pixaiAuth = require('../pixai-auth');
            const newToken = await pixaiAuth.loginWithCredentials(email, password);

            const payload = pixaiAuth.decodeJwt(newToken);
            let diffDays = 'N/A';
            if (payload?.exp) {
                diffDays = ((new Date(payload.exp * 1000) - new Date()) / (1000 * 60 * 60 * 24)).toFixed(1);
            }

            let msgSuccess = `🎉 *[ PIXAI API TOKEN SUCCESS ]*\n\n`;
            msgSuccess += `Nn... Token API PixAI berhasil dibuat! ✨\n\n`;
            msgSuccess += `📌 *User ID:* \`${payload?.sub || 'N/A'}\`\n`;
            msgSuccess += `⏳ *Masa Aktif:* *${diffDays} Hari* 🟢\n\n`;
            msgSuccess += `🔑 *API TOKEN:* \`${newToken}\`\n\n`;

            if (isOwner) {
                pixaiAuth.addTokenToEnv(newToken);
                msgSuccess += `✅ *Info Owner:* Token ini telah otomatis ditambahkan ke \`PIXAI_TOKEN\` pool di server bot.`;
            } else {
                msgSuccess += `💡 *Petunjuk Dev:* Salin kode token di atas ke file \`.env\` (variabel \`PIXAI_TOKEN\`) atau gunakan pada header HTTP: \`Authorization: Bearer <TOKEN>\`.`;
            }

            await reply(msgSuccess);
        } catch (err) {
            await reply(handleUserError('PIXAI:AUTH', err, '❌ *[ GENERATE TOKEN GAGAL ]*\n\nGagal login ke PixAI. Pastikan Email & Password akun PixAI sudah benar lalu coba lagi.'));
        }
        return true;
    }

    // ==========================================
    // HANDLER !LOGINPIXAI (KHUSUS OWNER)
    // ==========================================
    // HANDLER ,SETPIXAI (SET PIXAI TOKEN MANUAL - KHUSUS OWNER)
    // ==========================================
    if (textLower.startsWith(',setpixai')) {
        if (!isOwner) {
            await reply('❌ Perintah ini khusus Komandan (Owner).');
            return true;
        }

        const newToken = textClean.split(' ').slice(1).join(' ').trim();
        if (!newToken) {
            await reply('⚠️ *[ SET PIXAI TOKEN ]*\n\nFormat:\n*,setpixai [JWT_TOKEN_BARU]*');
            return true;
        }

        const pixaiAuth = require('../pixai-auth');
        const payload = pixaiAuth.decodeJwt(newToken);
        if (!payload || !(payload.sub || payload.user_id)) {
            await reply('❌ *[ SET PIXAI TOKEN GAGAL ]*\n\nToken tidak berbentuk JWT PixAI yang valid (klaim `sub` tidak ditemukan).');
            return true;
        }
        if (payload.exp && payload.exp * 1000 <= Date.now()) {
            await reply('❌ *[ SET PIXAI TOKEN GAGAL ]*\n\nToken tersebut sudah kedaluwarsa.');
            return true;
        }

        pixaiAuth.addTokenToEnv(newToken);

        let diffDays = 'N/A';
        if (payload?.exp) {
            diffDays = ((new Date(payload.exp * 1000) - new Date()) / (1000 * 60 * 60 * 24)).toFixed(1);
        }

        await reply(`✅ *[ SET PIXAI TOKEN SUKSES ]*\n\nNn... PIXAI_TOKEN berhasil diperbarui pada file .env dan memori bot!\n\n📌 *User ID:* ${payload?.sub || 'N/A'}\n⏳ *Masa Aktif:* ${diffDays} Hari Tersisa 🟢`);
        return true;
    }

    // ==========================================
    // HELPER RENDER GAMBAR (DIPAKAI ,GAMBAR / ,IMG & SESI PILIH RASIO)
    // ==========================================
    async function executeImageRender({ prompt, cleanArg, flags, route, targetFrom, targetMsg }) {
        if (!isOwner && !cekDanPotongLimit(senderId, route.cost)) {
            await reply(`Token limit tidak cukup (butuh ${route.cost} token untuk ${route.label}).`);
            return true;
        }

        if (route.provider === 'comfyui') {
            antrianGambar.push({ from: targetFrom, msg: targetMsg, promptMentah: prompt, senderId, reply });
            await reply('Mengirimkan pesanan ke antrean ComfyUI Cloud GPU. Mohon tunggu...');
            prosesAntrianGambar();
            return true;
        }

        if (route.provider === 'pixai') {
            try {
                const pos = dispatchPixaiRender({ targetFrom, targetMsg, prompt, cost: route.cost });
                await reply(`[ ANIME GENERATOR ]\nPesanan diterima. Posisi antrean: ${pos}. Mohon tunggu...`);
                return true;
            } catch (err) {
                if (!isOwner) kembalikanLimit(senderId, route.cost);
                await reply(handleUserError('MEDIA:PIXAI', err, 'Gagal memproses gambar saat ini. Silakan coba lagi nanti.\nToken limit dikembalikan.'));
                return true;
            }
        }

        const aspectLabel = flags.aspect === 'landscape'
            ? 'Landscape'
            : (flags.aspect === 'square' ? 'Square' : 'Portrait');

        await reply(`Merender gambar (${aspectLabel}) via ${route.label} (${route.cost} token)... Mohon tunggu.`);
        try {
            const res = await imageHub.generateImageBuffer({ prompt, senderId, flags, isOwner });
            await sock.sendMessage(targetFrom, {
                image: res.buffer,
                mimetype: res.mime || 'image/png',
                caption:
                    `*HASIL GENERATE GAMBAR*\n` +
                    `Prompt : ${prompt}\n` +
                    `Model  : ${res.label || route.label}\n` +
                    `Rasio  : ${aspectLabel}\n\n` +
                    `Ketik ,settingmodel untuk ganti model.`
            }, { quoted: targetMsg });
            await sendButtonsSafe(sock, targetFrom, {
                text: 'Ingin membuat ulang atau ganti model?',
                buttons: [
                    { id: `,img --${flags.aspect || 'portrait'} ${cleanArg}`, text: 'Render Ulang' },
                    { id: `,settingmodel`, text: 'Setting Model' }
                ],
                quoted: targetMsg,
                fallbackText: ''
            }).catch(() => {});
            const { incrementStat } = require('../config/database');
            incrementStat('imageGenerated');
        } catch (err) {
            if (!isOwner) kembalikanLimit(senderId, route.cost);
            await reply(handleUserError('IMAGE HUB', err, 'Gagal membuat gambar saat ini. Silakan coba lagi nanti.\nToken limit dikembalikan.'));
        }
        return true;
    }

    // ==========================================
    // HANDLER ,SETTINGMODEL / ,SETIMGMODEL (RAPI & TANPA EMOJI)
    // ==========================================
    const firstCmd = textLower.split(/\s+/)[0];
    if ([',settingmodel', ',setimgmodel', ',setmodelgambar'].includes(firstCmd)) {
        const rawArg = textClean.slice(firstCmd.length).trim();
        const isPremium = AIProvider.hasActivePremium(senderId, premiumIdentity);
        delete state.sesiImageAspect[senderId];

        if (!rawArg) {
            try {
                const liveModels = await imageHub.getModelsWithLiveStatus();
                const current = imageHub.getUserModel(senderId);
                state.sesiImageModel[senderId] = { createdAt: Date.now() };

                const aksesLabel = isOwner ? 'Owner' : (isPremium ? 'VIP Premium' : 'Gratis');
                const formatLine = (m) => {
                    const num = String(m.index).padStart(2, ' ');
                    const stateTag = m.online ? '[ON]' : '[OFF]';
                    const activeTag = current.key === m.key ? ' *' : '';
                    return `${num}. ${m.label} (${m.cost}t) ${stateTag}${activeTag}`;
                };

                const animeList = liveModels.filter(m => !m.vipRequired && m.category === 'anime').map(formatLine).join('\n');
                const cloudList = liveModels.filter(m => !m.vipRequired && m.category !== 'anime').map(formatLine).join('\n');
                const vipList = liveModels.filter(m => m.vipRequired).map(formatLine).join('\n');

                await reply(
                    `*SETTING MODEL GAMBAR*\n` +
                    `Aktif : ${current.label}\n` +
                    `Biaya : ${current.cost} Token\n` +
                    `Akses : ${aksesLabel}\n` +
                    `--------------------------------\n\n` +
                    `*[ GRATIS - ANIME & REALISTIS ]*\n` +
                    `${animeList}\n\n` +
                    `*[ GRATIS - CLOUD MULTIMODAL ]*\n` +
                    `${cloudList}\n\n` +
                    `*[ VIP PREMIUM ]*\n` +
                    `${vipList}\n\n` +
                    `--------------------------------\n` +
                    `Balas angka *1-${liveModels.length}* untuk memilih, atau ketik *batal*.\n` +
                    `Keterangan: (t) = token | [ON]/[OFF] = status | * = aktif`
                );
            } catch (err) {
                delete state.sesiImageModel[senderId];
                await reply(handleUserError('MEDIA:MODELS', err, 'Gagal memuat daftar model gambar saat ini. Silakan coba lagi nanti.'));
            }
            return true;
        }

        try {
            const chosen = imageHub.setUserModel(senderId, rawArg, { isPremium, isOwner });
            delete state.sesiImageModel[senderId];
            let extraNotice = '';
            if (chosen.key === 'comfyui') {
                const comfySummary = await imageHub.comfyService.getComfyStatusSummary();
                if (!comfySummary.online) {
                    extraNotice = `\nCatatan: Status ComfyUI Cloud GPU saat ini ${comfySummary.status} (${comfySummary.reason}).`;
                }
            }
            await reply(
                `*MODEL GAMBAR DIPERBARUI*\n` +
                `--------------------------------\n` +
                `Model : ${chosen.label}\n` +
                `Akses : ${chosen.vipRequired ? 'VIP Premium' : 'Gratis'}\n` +
                `Biaya : ${chosen.cost} Token` +
                `${extraNotice}`
            );
        } catch (err) {
            await reply(handleUserError('MEDIA:SETMODEL', err, 'Gagal mengatur model gambar. Silakan coba lagi.', { allowSafeMessage: true }));
        }
        return true;
    }

    // ==========================================
    // HANDLER ,GAMBAR / ,IMG (PILIH PORTRAIT / LANDSCAPE)
    // ==========================================
    if (textLower === ',gambar' || textLower.startsWith(',gambar ') || textLower === ',img' || textLower.startsWith(',img ')) {
        const rawArg = textClean.slice(textClean.indexOf(' ') !== -1 ? textClean.indexOf(' ') + 1 : textClean.length).trim();
        const activeModel = imageHub.getUserModel(senderId);

        if (!rawArg || /^pilih$/i.test(rawArg)) {
            await reply(
                `*AI IMAGE GENERATOR*\n` +
                `Model aktif: ${activeModel.label} (${activeModel.cost} token)\n\n` +
                `Cara pakai:\n` +
                `- ,gambar kucing putih di kota cyberpunk\n` +
                `- ,img pemandangan danau malam berbintang\n\n` +
                `Untuk ganti model gambar, ketik ,settingmodel`
            );
            return true;
        }

        const cleanArg = rawArg.replace(/^pilih\s+/i, '').trim();
        const { prompt, flags } = imageHub.parsePromptFlags(cleanArg);
        if (!prompt) { await reply('Prompt gambar tidak boleh kosong.'); return true; }

        const route = imageHub.resolveTargetRoute(senderId, flags);
        const isPremium = AIProvider.hasActivePremium(senderId, premiumIdentity);
        if (route.vipRequired && !isPremium && !isOwner) {
            const maxFree = imageHub.getCuratedModels().filter(m => !m.vipRequired).length;
            await reply(`Model ${route.label} khusus pengguna VIP Premium (${route.cost} token).\nKetik ,premium untuk upgrade atau ganti ke model gratis via ,settingmodel (nomor 1-${maxFree}).`);
            return true;
        }

        if (route.modelKey === 'comfyui') {
            const comfySummary = await imageHub.comfyService.getComfyStatusSummary();
            if (!comfySummary.online) {
                await reply(`Mesin ComfyUI Cloud GPU sedang OFFLINE (${comfySummary.reason}).\nSilakan pilih model lain lewat ,settingmodel.`);
                return true;
            }
        }

        // Jika user sudah menyertakan flag rasio (--portrait/--landscape/--square) atau memakai antrean khusus, langsung render
        if (flags.hasExplicitAspect || route.provider === 'comfyui' || route.provider === 'pixai') {
            delete state.sesiImageAspect[senderId];
            return executeImageRender({ prompt, cleanArg, flags, route, targetFrom: from, targetMsg: msg });
        }

        // Simpan sesi untuk memilih orientasi Portrait atau Landscape terlebih dahulu
        delete state.sesiImageModel[senderId];
        state.sesiImageAspect[senderId] = {
            prompt,
            cleanArg,
            flags,
            route,
            createdAt: Date.now()
        };

        const previewPrompt = prompt.length > 90 ? `${prompt.slice(0, 87)}...` : prompt;
        await reply(
            `*PILIH ORIENTASI GAMBAR*\n` +
            `--------------------------------\n` +
            `Model  : ${route.label}\n` +
            `Biaya  : ${route.cost} Token\n` +
            `Prompt : ${previewPrompt}\n\n` +
            `1. Portrait  (Vertikal)\n` +
            `2. Landscape (Horizontal)\n` +
            `3. Square    (Kotak)\n\n` +
            `Balas angka *1* (Portrait), *2* (Landscape), *3* (Square), atau ketik *batal*.`
        );
        return true;
    }

    // ==========================================
    // HANDLER SESI INTERAKTIF PILIH ORIENTASI (,GAMBAR / ,IMG)
    // ==========================================
    if (state.sesiImageAspect[senderId]) {
        const sesi = state.sesiImageAspect[senderId];
        if (Date.now() - (sesi.createdAt || 0) > 3 * 60 * 1000) {
            delete state.sesiImageAspect[senderId];
        } else if (!textClean.startsWith(',')) {
            const pilihan = textLower.trim();
            if (pilihan === 'batal' || pilihan === 'cancel') {
                delete state.sesiImageAspect[senderId];
                await reply('Pembuatan gambar dibatalkan.');
                return true;
            }

            let chosenAspect = null;
            if (['1', 'portrait', 'potrait', 'vertikal', 'p'].includes(pilihan)) chosenAspect = 'portrait';
            else if (['2', 'landscape', 'lanskap', 'horizontal', 'wide', 'l'].includes(pilihan)) chosenAspect = 'landscape';
            else if (['3', 'square', 'kotak', 's'].includes(pilihan)) chosenAspect = 'square';

            if (chosenAspect) {
                delete state.sesiImageAspect[senderId];
                const finalFlags = { ...sesi.flags, aspect: chosenAspect, hasExplicitAspect: true };
                return executeImageRender({
                    prompt: sesi.prompt,
                    cleanArg: sesi.cleanArg,
                    flags: finalFlags,
                    route: sesi.route,
                    targetFrom: from,
                    targetMsg: msg
                });
            }
        }
    }

    // ==========================================
    // HANDLER SESI INTERAKTIF ,SETTINGMODEL (RAPI & TANPA EMOJI)
    // ==========================================
    if (state.sesiImageModel[senderId]) {
        const pilihan = textLower.trim();
        if (pilihan === 'batal' || pilihan === 'cancel') {
            delete state.sesiImageModel[senderId];
            await reply('Pengaturan model gambar dibatalkan.');
            return true;
        }
        if (/^\d+$/.test(pilihan) || imageHub.findModelByInput(pilihan)) {
            const isPremium = AIProvider.hasActivePremium(senderId, premiumIdentity);
            try {
                const chosen = imageHub.setUserModel(senderId, pilihan, { isPremium, isOwner });
                delete state.sesiImageModel[senderId];
                let extraNotice = '';
                if (chosen.key === 'comfyui') {
                    const comfySummary = await imageHub.comfyService.getComfyStatusSummary();
                    if (!comfySummary.online) {
                        extraNotice = `\nCatatan: Status ComfyUI Cloud GPU saat ini ${comfySummary.status} (${comfySummary.reason}).`;
                    }
                }
                await reply(
                    `*MODEL GAMBAR DIPERBARUI*\n` +
                    `--------------------------------\n` +
                    `Model : ${chosen.label}\n` +
                    `Akses : ${chosen.vipRequired ? 'VIP Premium' : 'Gratis'}\n` +
                    `Biaya : ${chosen.cost} Token` +
                    `${extraNotice}`
                );
            } catch (err) {
                delete state.sesiImageModel[senderId];
                await reply(handleUserError('MEDIA:MODEL_SESSION', err, 'Gagal memproses pilihan model gambar. Silakan coba lagi.', { allowSafeMessage: true }));
            }
            return true;
        }
    }

    // ==========================================
    // HANDLER SESI FALLBACK ARISUSOFT (JIKA TRIGGERED DARI COMFYUI TIMEOUT)
    // ==========================================
    if (state.sesiArisu[senderId]) {
        const sesi = state.sesiArisu[senderId];
        const pilihan = textLower.trim();
        if (pilihan === 'batal' || pilihan === 'cancel') {
            delete state.sesiArisu[senderId];
            await reply('Nn... Operasi dibatalkan.');
            return true;
        }
    }

    // ==========================================
    // HANDLER SESI INTERAKTIF ,TTS
    // ==========================================
    if (state.sesiTTS[senderId]) {
        const sesi = state.sesiTTS[senderId];
        const pilihan = textLower;

        if (pilihan === 'batal' || pilihan === 'cancel') {
            delete state.sesiTTS[senderId];
            await reply('Nn... Pembuatan suara (TTS) dibatalkan.');
            return true;
        }

        // TAHAP 1: PILIH PROVIDER (Cloudflare vs ArisuSoft)
        if (sesi.step === 1) {
            const { fetchCloudflareTTSModels } = require('../services/ai/providers/cloudflare');
            const { fetchTTSModels: fetchArisuTTSModels } = require('../services/ai/providers/arisu');

            if (pilihan === '1' || pilihan === 'cloudflare') {
                await reply('⏳ Nn... Memindai semua model suara dari Cloudflare Workers AI...');
                let cfModels;
                try {
                    cfModels = await fetchCloudflareTTSModels();
                } catch (error) {
                    delete state.sesiTTS[senderId];
                    console.error('ERROR SCAN TTS CLOUDFLARE:', error.message);
                    await reply('⚠️ Nn... Daftar model suara belum bisa dimuat. Sesi TTS dibatalkan.');
                    return true;
                }
                if (!Array.isArray(cfModels) || cfModels.length === 0) {
                    delete state.sesiTTS[senderId];
                    await reply('⚠️ Nn... Tidak ada model suara Cloudflare yang tersedia. Sesi TTS dibatalkan.');
                    return true;
                }

                sesi.step = 2;
                sesi.provider = 'cloudflare';
                sesi.models = cfModels;

                let menuText = `🎙️ *MODEL SUARA CLOUDFLARE WORKERS AI*\n\nNn... Balas dengan angka untuk memilih model suara (biaya 2 limit):\n\n`;
                cfModels.forEach((m, i) => {
                    menuText += `${i + 1}️⃣ *${m.name}*\n   └ 📌 _${m.desc}_\n\n`;
                });
                menuText += `Ketik *batal* untuk membatalkan.`;

                await reply(menuText);
                return true;

            } else if (pilihan === '3' || pilihan === 'fish') {
                if (!process.env.FISH_API_KEY || !process.env.SHIROKO_VOICE_ID) {
                    await reply('Nn... Fish Audio belum dikonfigurasi oleh Owner.');
                    return true;
                }
                sesi.step = 2;
                sesi.provider = 'fish';
                sesi.models = [{ id: process.env.SHIROKO_VOICE_ID, name: 'Fish Audio Shiroko Voice', desc: 'Reference voice' }];
                await reply('🎙️ *FISH AUDIO*\n\nBalas *1* untuk membuat audio dengan voice Shiroko.\nKetik *batal* untuk membatalkan.');
                return true;

            } else if (pilihan === '2' || pilihan === 'arisu') {
                let arisuModels;
                try {
                    arisuModels = fetchArisuTTSModels();
                } catch (error) {
                    delete state.sesiTTS[senderId];
                    console.error('ERROR SCAN TTS ARISU:', error.message);
                    await reply('⚠️ Nn... Daftar model suara belum bisa dimuat. Sesi TTS dibatalkan.');
                    return true;
                }
                if (!Array.isArray(arisuModels) || arisuModels.length === 0) {
                    delete state.sesiTTS[senderId];
                    await reply('⚠️ Nn... Tidak ada model suara ArisuSoft yang tersedia. Sesi TTS dibatalkan.');
                    return true;
                }

                sesi.step = 2;
                sesi.provider = 'arisu';
                sesi.models = arisuModels;

                let menuText = `🎙️ *MODEL SUARA ARISUSOFT SATELIT AI*\n\nNn... Balas dengan angka untuk memilih model suara (biaya 2 limit):\n\n`;
                arisuModels.forEach((m, i) => {
                    menuText += `${i + 1}️⃣ *${m.name}*\n   └ 📌 _${m.desc}_\n\n`;
                });
                menuText += `Ketik *batal* untuk membatalkan.`;

                await reply(menuText);
                return true;

            } else {
                await reply('Nn... Pilihan tidak valid. Balas *1* (Cloudflare), *2* (ArisuSoft), atau *3* (Fish Audio). Atau ketik *batal*.');
                return true;
            }
        }

        // TAHAP 2: PILIH MODEL SPESIFIK & GENERATE AUDIO
        if (sesi.step === 2) {
            const idx = parseInt(pilihan) - 1;
            const list = sesi.models || [];

            if (isNaN(idx) || idx < 0 || idx >= list.length) {
                await reply(`Nn... Pilihan model suara tidak valid. Balas dengan angka 1 sampai ${list.length} atau ketik *batal*.`);
                return true;
            }
            if (!sesi.provider || !sesi.textTTS || !sesi.from || !sesi.msg) {
                delete state.sesiTTS[senderId];
                await reply('⚠️ Nn... Data sesi TTS tidak valid. Sesi dibatalkan, silakan mulai ulang.');
                return true;
            }

            const cost = 2;
            const { cekDanPotongLimit, kembalikanLimit } = require('../config/db');
            if (!cekDanPotongLimit(senderId, cost)) {
                delete state.sesiTTS[senderId];
                await reply(`Nn... Tokenmu tidak cukup. Butuh ${cost} limit untuk menggunakan fitur Text-to-Speech.`);
                return true;
            }

            const chosenModel = list[idx];
            const textTTS = sesi.textTTS;
            const targetFrom = sesi.from;
            const targetMsg = sesi.msg;
            delete state.sesiTTS[senderId];

            try {
                await reply(`⏳ Nn... Mengubah teks menjadi suara menggunakan *${chosenModel.name}*. Mohon tunggu...`);
                
                let buffer, mime;
                if (sesi.provider === 'cloudflare') {
                    const { textToSpeechCloudflare } = require('../services/ai/providers/cloudflare');
                    const res = await textToSpeechCloudflare(textTTS, chosenModel.id);
                    buffer = res.buffer;
                    mime = res.mime;
                } else if (sesi.provider === 'arisu') {
                    const { textToSpeech: textToSpeechArisu } = require('../services/ai/providers/arisu');
                    const res = await textToSpeechArisu(textTTS, chosenModel.id);
                    buffer = res.buffer;
                    mime = res.mime;
                } else if (sesi.provider === 'fish') {
                    const res = await AIProvider.textToSpeech('fish', textTTS, chosenModel.id, { model: process.env.FISH_TTS_MODEL || 's2.1-pro-free', format: 'mp3' });
                    buffer = res.buffer;
                    mime = res.mime;
                } else {
                    throw new Error("Provider TTS tidak valid atau tidak dikenali.");
                }

                const ext = (mime || '').includes('wav') ? 'wav' : 'mp3';

                // Kirim file audio via Document Media (Paling Stabil & 100% Langsung Terkirim Tanpa Hang)
                await sock.sendMessage(targetFrom, {
                    document: buffer,
                    mimetype: mime || 'audio/mpeg',
                    fileName: `shiroko_tts_${chosenModel.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${Date.now()}.${ext}`,
                    caption: `🎙️ *Hasil Suara AI (${chosenModel.name}):*\n"${textTTS}"\n\nNn... Berhasil mengubah teks menjadi suara! 🔊`
                }, { quoted: targetMsg });

                // Kirim juga sebagai pemutar audio langsung jika memungkinkan
                try {
                    await sock.sendMessage(targetFrom, {
                        audio: buffer,
                        mimetype: 'audio/mp4',
                        ptt: false
                    });
                } catch (e) {
                    // Abaikan jika pemutar audio audio/mp4 ditolak WhatsApp
                }

            } catch (ttsErr) {
                if (!isOwner) kembalikanLimit(senderId, cost);
                console.error("🚨 ERROR TTS:", ttsErr.message);
                await reply('⚠️ Nn... Suara AI belum bisa dibuat sekarang. Token limit dikembalikan.');
            }
            return true;
        }
    }

    // ==========================================
    // HANDLER ,TTS / ,SUARA (TEXT-TO-SPEECH MULTI-PROVIDER)
    // ==========================================
    if (textLower.startsWith(',tts') || textLower.startsWith(',suara')) {
        const textTTS = textClean.split(' ').slice(1).join(' ').trim();
        if (!textTTS) {
            await reply('Nn... Masukkan teks yang ingin diubah menjadi suara. Contoh:\n,tts Halo Sensei, selamat pagi!');
            return true;
        }

        state.sesiTTS[senderId] = {
            step: 1,
            textTTS: textTTS,
            from: from,
            msg: msg
        };

        let menuText = `🎙️ *PILIH PROVIDER SUARA (TEXT-TO-SPEECH)*\n\n` +
            `Nn... Pilih Provider / Server Suara dengan membalas angka:\n\n` +
            `1️⃣ *Cloudflare Workers AI* ⚡ (Multi-Language & Realtime Voice)\n` +
            `2️⃣ *ArisuSoft Satelit AI* 🛰️ (Bahasa Indonesia & Voicevox Anime JP)\n` +
            `${process.env.FISH_API_KEY && process.env.SHIROKO_VOICE_ID ? '4️⃣ *Fish Audio* (Reference Voice)\n' : ''}\n` +
            `Ketik *batal* untuk membatalkan.`;

        await reply(menuText);
        return true;
    }

    // ==========================================
    // HANDLER SESI MEME (INTERAKTIF)
    // ==========================================
    if (state.sesiMeme[senderId]) {
        const sesi = state.sesiMeme[senderId];
        const pilihan = textLower;

        if (pilihan === 'batal' || pilihan === 'cancel') {
            delete state.sesiMeme[senderId];
            kembalikanLimit(senderId);
            await reply('Nn... Operasi pembuatan meme dibatalkan.');
            return true;
        }

        if (sesi.step === 1) {
            if (pilihan === '1' || pilihan === 'stiker') sesi.format = 'stiker';
            else if (pilihan === '2' || pilihan === 'gambar') sesi.format = 'gambar';
            else { await reply('Nn... Pilihan tidak valid. Balas dengan angka *1* (Stiker) atau *2* (Gambar).'); return true; }

            sesi.step = 2;
            await reply('Nn... Format dikunci. Sekarang pilih posisi teks:\n1️⃣ *Atas*\n2️⃣ *Bawah*');
            return true;
        }

        if (sesi.step === 2) {
            let posisi = '';
            if (pilihan === '1' || pilihan === 'atas') posisi = 'atas';
            else if (pilihan === '2' || pilihan === 'bawah') posisi = 'bawah';
            else { await reply('Nn... Pilihan tidak valid. Balas dengan angka *1* (Atas) atau *2* (Bawah).'); return true; }

            await reply(`Nn... Memproses ${sesi.format} meme di server lokal, mohon tunggu...`);

            try {
                const outBuffer = await renderMemeBuffer(sesi.buffer, {
                    text: sesi.teks,
                    position: posisi,
                    format: sesi.format
                });
                if (sesi.format === 'stiker') {
                    await sock.sendMessage(from, { sticker: outBuffer }, { quoted: msg });
                } else {
                    await sock.sendMessage(from, { image: outBuffer, caption: 'Nn... Mememu sudah jadi, Sensei. 🐺✨' }, { quoted: msg });
                }
            } catch (err) {
                console.error('🚨 ERROR MEME:', err);
                kembalikanLimit(senderId);
                await reply('Nn... Gagal memproses meme. Token sudah dikembalikan, silakan coba lagi dengan gambar lain.');
            } finally {
                delete state.sesiMeme[senderId];
            }
            return true;
        }
    }

    // ==========================================
    // DENGAR / TRANSKRIP AUDIO
    // ==========================================
    if ([',dengar', ',transkrip'].includes(textLower)) {
        const currentMode = AIProvider.getUserMode(senderId);
        const { provider, model } = AIProvider.resolveMode(currentMode, senderId);
        const audioAccess = AIProvider.validateModelAccess(provider, model, { senderId, alternateId: premiumIdentity, isOwner });
        if (!audioAccess.allowed) { await reply(`Nn... ${audioAccess.reason}`); return true; }
        const audioCost = audioAccess.cost;
        if (!Number.isInteger(audioCost) || audioCost < 0) { await reply('Nn... Biaya model ini tidak dapat ditentukan. Pilih ulang model lewat *,aimode*.'); return true; }
        if (!cekDanPotongLimit(senderId, audioCost)) { await reply(`Nn... Token harian Sensei tidak cukup. Butuh ${audioCost} limit.`); return true; }

        const isQuotedAudio = isQuoted && (quotedType === 'audioMessage' || quotedType === 'documentMessage');

        if (isQuotedAudio) {
            try {
                const messageToDownload = quotedMsg[quotedType];
                const isMimeAudio = messageToDownload.mimetype?.startsWith('audio/') || messageToDownload.mimetype?.includes('mp4');

                if (isMimeAudio) {
                    await reply('Nn... File diterima. Shiroko butuh waktu menyandikan data ini. Mohon tunggu...');

                    const mediaBuffer = await downloadMediaBaileys(messageToDownload, quotedType === 'audioMessage' ? 'audio' : 'document');
                    const core = getCoreNumber(senderId);
                    if (provider === 'arisu') {
                        await reply('Nn... Mode ArisuSoft belum mendukung transkripsi audio. Pilih UnoRouter, Gemini, OpenRouter, atau Cloudflare terlebih dahulu.');
                        kembalikanLimit(senderId, audioCost);
                        return true;
                    }
                    try {
                        const transcript = await AIProvider.transcribe({
                            provider,
                            model,
                            senderId,
                            isOwner,
                            isPremium: AIProvider.hasActivePremium(senderId, premiumIdentity),
                            alternateId: premiumIdentity,
                            audioBuffer: mediaBuffer,
                            mimeType: messageToDownload.mimetype || 'audio/ogg'
                        });
                         await reply(`*🎧 HASIL SADAP AUDIO (HD)*\n\n${transcript}`);
                     } catch (error) {
                         throw error;
                     }
                  } else {
                     kembalikanLimit(senderId, audioCost);
                     await reply('Nn... Format salah. Pastikan me-reply Audio/VN.');
                 }
             } catch (error) {
                kembalikanLimit(senderId, audioCost);
                console.error('[AUDIO ERROR]', error?.response?.data || error?.message || error);
                await reply('Nn... Audio belum bisa diproses sekarang. Silakan kirim ulang atau coba lagi nanti.');
            }
        } else {
            kembalikanLimit(senderId, audioCost);
            await reply('Nn... Sensei harus me-reply sebuah pesan suara sambil mengetik perintah ini.');
        }
        return true;
    }

    // ==========================================
    // WATERMARK FOTO / STIKER
    // Menggunakan @napi-rs/canvas + sharp agar teks
    // langsung dirender ke pixel output tanpa bergantung FFmpeg OS.
    // ==========================================
    if (textLower.startsWith(',wm ') || textLower.startsWith(',watermark ')) {
        const commandLength = textLower.startsWith(',wm ') ? 4 : 11;
        const targetImage = msgType === 'imageMessage' || (isQuoted && quotedType === 'imageMessage');
        const targetSticker = isQuoted && quotedType === 'stickerMessage';
        if (!targetImage && !targetSticker) { await reply('Nn... Kirim atau reply foto/stiker dengan format *,wm teks watermark*.'); return true; }
        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token habis.'); return true; }
        try {
            const queueStatus = mediaQueue.getStatus();
            await reply(`Nn... Watermark masuk antrean. Posisi: *${queueStatus.queued + 1}*.`);
            return await mediaQueue.enqueue(async () => {
            const options = parseWatermark(textClean.substring(commandLength));
            const source = targetSticker ? quotedMsg : (isQuoted ? quotedMsg : normalizedMessage);
            const input = await downloadMediaBaileys(source, targetSticker ? 'sticker' : 'image');
            const meta = await sharp(input).metadata();
            if (!meta.width || !meta.height || meta.width * meta.height > 16000000) throw new Error('Resolusi foto terlalu besar untuk diproses.');
            if (targetSticker && meta.pages && meta.pages > 1) throw new Error('Stiker animasi belum didukung.');

            const output = await renderWatermarkBuffer(input, {
                text: options.text,
                position: options.position,
                fontSize: options.fontSize,
                isSticker: targetSticker
            });

            if (targetSticker) {
                await sock.sendMessage(from, { sticker: output }, { quoted: msg });
            } else {
                await sock.sendMessage(from, { image: output }, { quoted: msg });
            }
        }, { senderId }).catch(async error => { kembalikanLimit(senderId); console.error('ERROR WM:', error.message); await reply('Nn... Gagal menambahkan watermark.'); });
        } catch (error) { kembalikanLimit(senderId); console.error('ERROR WM:', error.message); await reply('Nn... Gagal menambahkan watermark.'); }
        return true;
    }

    // ==========================================
    // HD / ENHANCE FOTO
    // ==========================================
    if (textLower === ',hd' || textLower.startsWith(',hd ')) {
        const targetImage = msgType === 'imageMessage' || (isQuoted && quotedType === 'imageMessage');
        if (!targetImage) { await reply('Nn... Kirim atau reply foto dengan perintah *,hd*.'); return true; }
        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token habis.'); return true; }
        try {
            const queueStatus = mediaQueue.getStatus();
            await reply(`Nn... HD masuk antrean. Posisi: *${queueStatus.queued + 1}*.`);
            return await mediaQueue.enqueue(async () => {
            const source = isQuoted ? quotedMsg.imageMessage : normalizedMessage.imageMessage;
            const input = await downloadMediaBaileys(source, 'image');
            if (input.length > 8 * 1024 * 1024) { kembalikanLimit(senderId); await reply('Nn... Ukuran foto terlalu besar (maksimal 8MB).'); return true; }
            const meta = await sharp(input).metadata();
            if (!meta.width || !meta.height || meta.width * meta.height > 16000000) { kembalikanLimit(senderId); await reply('Nn... Resolusi foto terlalu besar untuk diproses.'); return true; }
            const scale = textLower.includes('4x') ? 4 : 2;
            const output = await sharp(input).resize({ width: Math.min((meta.width || 1000) * scale, 2048), height: Math.min((meta.height || 1000) * scale, 2048), fit: 'inside', withoutEnlargement: false }).sharpen({ sigma: 0.8 }).jpeg({ quality: 92, chromaSubsampling: '4:4:4' }).toBuffer();
            await sock.sendMessage(from, { image: output, caption: `Nn... Foto sudah diproses HD ${scale}x.` }, { quoted: msg });
            }, { senderId }).catch(async error => { kembalikanLimit(senderId); console.error('ERROR HD:', error.message); await reply('Nn... Gagal meningkatkan kualitas foto.'); });
        } catch (error) { kembalikanLimit(senderId); console.error('ERROR HD:', error.message); await reply('Nn... Gagal meningkatkan kualitas foto.'); }
        return true;
    }

    // ==========================================
    // STIKER
    // ==========================================
    if ([',stiker'].includes(textLower)) {
        const isTargetImage = msgType === 'imageMessage';
        const isQuotedImage = isQuoted && quotedType === 'imageMessage';

        if (isTargetImage || isQuotedImage) {
            const albumKey = albumParentId || null;
            if (albumKey) {
                if (state.albumStikerProcessing[albumKey]) return true;
                state.albumStikerProcessing[albumKey] = true;
            }
            if (!cekDanPotongLimit(senderId)) {
                if (albumKey) delete state.albumStikerProcessing[albumKey];
                await reply('Nn... Token habis.');
                return true;
            }
            try {
                let failed = 0;
                // Beri waktu bagi event album lain yang datang berurutan untuk
                // masuk cache sebelum foto-foto mulai diproses.
                if (albumParentId) await new Promise(resolve => setTimeout(resolve, 1500));
                const albumImages = (albumParentId ? getAlbumMessagesForMessage(albumParentId) : albumMessages)
                    .filter(albumMessage => getImageMessage(albumMessage))
                    .slice(0, 16);
                const targets = albumImages.length > 1
                    ? albumImages
                    : [isQuotedImage ? quotedMsg : normalizedMessage];
                await reply(targets.length > 1
                    ? `Nn... Mencetak ${targets.length} foto album menjadi stiker. Mohon tunggu...`
                    : 'Nn... Sedang mencetak stiker di server lokal. Mohon tunggu...');
                for (const [index, target] of targets.entries()) {
                    try {
                        const mediaBuffer = await downloadMediaBaileys(getImageMessage(target) || target, 'image');
                        const stikerFinal = await imageToStickerBuffer(mediaBuffer, {
                            packName: 'Dibuat oleh',
                            authorName: 'Bot Shiroko'
                        });
                        await sock.sendMessage(from, { sticker: stikerFinal }, { quoted: msg });
                    } catch (stickerError) {
                        failed++;
                        console.error(`🚨 ERROR STIKER #${index + 1}:`, stickerError.message);
                    }
                }
                if (failed > 0) await reply(`Nn... ${failed} foto gagal dicetak, tetapi stiker lainnya tetap dikirim.`);

            } catch (error) {
                await reply('Nn... Terjadi kesalahan saat mengunduh gambar.');
                console.error('ERROR STIKER:', error.message);
            } finally {
                if (albumKey) delete state.albumStikerProcessing[albumKey];
            }
        } else {
            await reply('Nn... Gambarnya mana, Sensei? Harus kirim atau reply gambar dengan caption *,stiker*.');
        }
        return true;
    }

    // ==========================================
    // STIKER KE GAMBAR
    // ==========================================
    if ([',toimg', ',togambar'].includes(textLower)) {
        if (!isQuoted) { await reply('Nn... Sensei harus me-reply stiker yang ingin diubah menjadi gambar.'); return true; }

        const isQuotedSticker = quotedType === 'stickerMessage';
        if (!isQuotedSticker) { await reply('Nn... Maaf Sensei, perintah ini hanya berlaku untuk me-reply stiker.'); return true; }

        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token habis.'); return true; }

        try {
            await reply('Nn... Sedang mengekstraksi dan mengonversi visual stiker menjadi gambar nyata, mohon tunggu...');
            const stickerMessageObject = quotedMsg.stickerMessage;
            const mediaBuffer = await downloadMediaBaileys(stickerMessageObject, 'sticker');

            // Konversi dari WebP ke PNG berkualitas tinggi via helper terpusat
            const pngBuffer = await stickerWebpToPngBuffer(mediaBuffer);

            await sock.sendMessage(from,
                {
                    image: pngBuffer,
                    caption: 'Nn... Ini dia gambarnya, Sensei! 🐺🖼️'
                },
                { quoted: msg }
            );
        } catch (error) {
            console.error('🚨 ERROR TOIMG:', error.message);
            kembalikanLimit(senderId);
            await reply('Nn... Gagal mengonversi stiker. Pastikan stikernya valid dan bukan stiker animasi (GIF).');
        }
        return true;
    }

    // ==========================================
    // PDF KE JPG
    // ==========================================
    if ([',pdf2jpg'].includes(textLower)) {
        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token harian Sensei habis.'); return true; }
        const isQuotedDoc = isQuoted && quotedType === 'documentMessage';

        if (isQuotedDoc) {
            try {
                const docMsg = quotedMsg.documentMessage;
                if (docMsg.mimetype !== 'application/pdf') { kembalikanLimit(senderId); await reply('Nn... File bukan PDF.'); return true; }

                await reply('Nn... Mengirim PDF ke markas eksternal untuk dikonversi...');
                const mediaBuffer = await downloadMediaBaileys(docMsg, 'document');
                const base64Pdf = mediaBuffer.toString('base64');

                const convertResult = await axios.post('https://v2.convertapi.com/convert/pdf/to/jpg?Secret=' + process.env.CONVERT_API_KEY, {
                    Parameters: [{ Name: 'File', FileValue: { Name: 'dokumen.pdf', Data: base64Pdf } }, { Name: 'StoreFile', Value: false }]
                });

                const files = convertResult.data.Files;
                await reply(`Nn... Konversi berhasil. Menyiapkan pengiriman ${files.length} halaman gambar.`);

                for (let i = 0; i < files.length; i++) {
                    const bufferJpg = Buffer.from(files[i].FileData, 'base64');
                    await sock.sendMessage(from, {
                        image: bufferJpg,
                        caption: `📄 Halaman ${i + 1} dari ${files.length}`
                    }, { quoted: msg });
                }

            } catch (error) {
                kembalikanLimit(senderId);
                console.error('🚨 ERROR PDF2JPG:', error.message);
                await reply('Nn... PDF belum bisa dikonversi sekarang. Silakan coba lagi nanti.');
            }
        } else {
            await reply('Nn... Sensei harus me-reply sebuah file PDF dengan perintah *,pdf2jpg*.');
        }
        return true;
    }

    // ==========================================
    // MEME GENERATOR (ENTRY POINT)
    // ==========================================
    if (textLower.startsWith(',meme ')) {
        const teks = textClean.slice(6).trim();
        if (!teks) { await reply('Nn... Teks memenya apa? Format: *,meme [teks]*'); return true; }

        const isTargetImage = msgType === 'imageMessage';
        const isQuotedImage = isQuoted && quotedType === 'imageMessage';

        if (isTargetImage || isQuotedImage) {
            if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token habis.'); return true; }

            try {
                const messageToDownload = isQuotedImage ? quotedMsg.imageMessage : msg.message.imageMessage;
                const mediaBuffer = await downloadMediaBaileys(messageToDownload, 'image');

                state.sesiMeme[senderId] = { step: 1, teks: teks, buffer: mediaBuffer };
                await reply('Nn... Gambar diterima. Pilih format output dengan membalas angka:\n1️⃣ *Stiker*\n2️⃣ *Gambar*\n\n_Ketik *batal* untuk membatalkan._');
            } catch (err) {
                kembalikanLimit(senderId);
                await reply('Nn... Gagal mengunduh gambar.');
            }
        } else {
            await reply('Nn... Sensei harus mengirim gambar dengan caption *,meme [teks]* atau me-reply sebuah gambar.');
        }
        return true;
    }

    return false;
}

module.exports = { handle, renderMemeBuffer, renderWatermarkBuffer };
