// ==========================================
// COMMAND: EKSEKUSI MEDIA
// Handler: ,stiker, ,toimg, ,pdf2jpg, ,gambar, ,dengar, ,meme + sesi handler
// ==========================================
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const axios = require('axios');
const state = require('../config/state');
const { cekDanPotongLimit, kembalikanLimit } = require('../config/db');
const { tambahMetadataStiker, imageToStickerBuffer, stickerWebpToPngBuffer } = require('../utils/sticker');
const { antrianGambar, prosesAntrianGambar, isComfyUIActive } = require('../services/comfyui.service');
const sharp = require('sharp');
const pixaiService = require('../services/pixai.service');
const AIProvider = require('../services/ai/AIProvider');
const { getCoreNumber } = require('../utils/helpers');
const mediaQueue = require('../services/media-queue.service');
const imageHub = require('../services/ai/image-hub.service');
const { sendButtonsSafe } = require('../utils/interactive');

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
                    caption: `🎨 *[ PIXAI.ART GENERATED ]*\n\n*Prompt:* ${prompt}\n*Engine:* PixAI.art Anime Generator`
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
    // HANDLER ,PIXAI (PIXAI.ART ANIME GENERATOR)
    // ==========================================
    if (textLower.startsWith(',pixai')) {
        const prompt = textClean.split(' ').slice(1).join(' ').trim();
        if (!prompt) {
            await reply('Nn... Tolong masukkan prompt setelah perintah *,pixai*.\n\nContoh:\n*,pixai 1girl, sunaookami shiroko, halo, blue archive, detailed eyes*');
            return true;
        }

        const cost = 2;
        if (!cekDanPotongLimit(senderId, cost)) {
            await reply(`Nn... Token harian Sensei tidak cukup. Perintah *,pixai* membutuhkan *${cost} limit token*.`);
            return true;
        }

        const pos = dispatchPixaiRender({ targetFrom: from, targetMsg: msg, prompt, cost });
        await reply(`🎨 *[ PIXAI.ART ANIME GENERATOR ]*\n\nNn... Pesanan diterima! Posisi antreanmu saat ini: *${pos}*.\nMohon tunggu sebentar ya, Sensei... 🐺✨`);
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
            await reply(`❌ *[ GENERATE TOKEN GAGAL ]*\n\n_${err.message}_\n\n💡 *Catatan:* Pastikan Email & Password akun PixAI sudah benar.`);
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
    // HANDLER ,IMGMODELS & ,SETIMGMODEL (AI IMAGE HUB)
    // ==========================================
    if (textLower === ',imgmodels' || textLower.startsWith(',imgmodels ')) {
        const filter = textClean.split(/\s+/)[1] || 'all';
        try {
            const grouped = await imageHub.listModelsGrouped(filter);
            const pref = imageHub.getUserPref(senderId);
            const lines = [
                '🎨 *KATALOG MODEL AI IMAGE HUB*',
                `Model aktifmu sekarang: \`${pref.provider}/${pref.model}\``,
                ''
            ];
            lines.push(`✨ *PixAI.art:* \`pixai/anime\` (Anime Generator, 2 limit)`);
            if (grouped.unorouter.length) {
                lines.push(`\n🌐 *UnoRouter (${grouped.unorouter.length} model, filter: ${filter}):*`);
                grouped.unorouter.slice(0, 14).forEach(m => {
                    lines.push(`• \`unorouter/${m.id}\` (${m.tier.toUpperCase()}, ${m.cost} limit)`);
                });
            }
            if (grouped.tokenmurah.length) {
                lines.push(`\n💎 *TokenMurah.net:*`);
                grouped.tokenmurah.slice(0, 8).forEach(m => {
                    lines.push(`• \`tokenmurah/${m.id}\` (${m.cost} limit)`);
                });
            } else {
                lines.push(`\n💎 *TokenMurah.net:* _(belum dikonfigurasi / ketik ,imgmodels tm)_`);
            }
            lines.push(`\n🖥️ *ComfyUI Cloud GPU:* \`comfyui/vast\` (${imageHub.comfyService.isComfyUIActive() ? 'ONLINE' : 'OFFLINE'}, VIP, 4 limit)`);
            lines.push('');
            lines.push('Gunakan *,setimgmodel <provider/model>* untuk mengganti default, atau pakai flag: *,img --anime ...*, *,img --real ...*, *,img --pro ...*, *,img --tm ...*');
            await reply(lines.join('\n'));
        } catch (err) {
            await reply(`❌ Gagal memuat katalog model gambar: ${err.message}`);
        }
        return true;
    }

    if (textLower.startsWith(',setimgmodel')) {
        const raw = textClean.split(/\s+/).slice(1).join(' ').trim();
        if (!raw) {
            const cur = imageHub.getUserPref(senderId);
            await reply(`🎨 Model gambar default-mu: \`${cur.provider}/${cur.model}\`\n\nContoh ganti:\n*,setimgmodel unorouter/nova-anime-xl:free*\n*,setimgmodel pixai/anime*\n*,setimgmodel tokenmurah/dall-e-3*`);
            return true;
        }
        try {
            let provider = 'unorouter';
            let model = raw;
            if (raw.includes('/')) {
                const idx = raw.indexOf('/');
                provider = raw.slice(0, idx).trim();
                model = raw.slice(idx + 1).trim();
            }
            const saved = imageHub.setUserPref(senderId, provider, model);
            await reply(`✅ Model gambar default berhasil disimpan: \`${saved.provider}/${saved.model}\``);
        } catch (err) {
            await reply(`❌ ${err.message}`);
        }
        return true;
    }

    // ==========================================
    // HANDLER ,GAMBAR / ,IMG (AI IMAGE HUB 1-LANGKAH + PILIH MODE)
    // ==========================================
    if (textLower === ',gambar' || textLower.startsWith(',gambar ') || textLower === ',img' || textLower.startsWith(',img ')) {
        const rawArg = textClean.slice(textClean.indexOf(' ') !== -1 ? textClean.indexOf(' ') + 1 : textClean.length).trim();
        if (!rawArg) {
            await reply(
                '🎨 *AI IMAGE HUB SHIROKO*\n\n' +
                'Langsung buat gambar dalam 1 langkah:\n' +
                '• *,img kucing putih di cyber city*\n' +
                '• *,img --anime shiroko blue archive*\n' +
                '• *,img --real foto gunung bersalju*\n' +
                '• *,img --pro poster futuristik*\n' +
                '• *,img --tm pemandangan cyberpunk*\n' +
                '• *,gambar pilih <prompt>* (pilih engine manual)\n\n' +
                'Cek model tersedia: *,imgmodels*'
            );
            return true;
        }

        // Mode pilih manual jika diawali "pilih "
        if (/^pilih\s+/i.test(rawArg)) {
            const prompt = rawArg.replace(/^pilih\s+/i, '').trim();
            state.sesiArisu[senderId] = { step: 1, promptMentah: prompt, from, msg };
            await reply(
                'Nn... Pilih Engine AI Image Hub dengan membalas angka:\n' +
                '1️⃣ *ComfyUI* (Vast.ai Cloud GPU — VIP/NSFW 🔞, 4 limit)\n' +
                '2️⃣ *UnoRouter* (30+ Model Free & Pro — Flux/SDXL/Anime ⚡, 1-3 limit)\n' +
                '3️⃣ *TokenMurah.net* (OpenAI-Compatible Gateway 💎, 3 limit)\n' +
                '4️⃣ *PixAI.art* (Anime Generator ✨, 2 limit)\n' +
                '\nKetik *batal* untuk membatalkan.'
            );
            return true;
        }

        const { prompt, flags } = imageHub.parsePromptFlags(rawArg);
        if (!prompt) { await reply('Nn... Prompt gambar tidak boleh kosong.'); return true; }

        const route = imageHub.resolveTargetRoute(senderId, flags);
        if (route.vipRequired) {
            const isPremium = AIProvider.hasActivePremium(senderId, premiumIdentity);
            if (!isPremium && !isOwner) {
                await reply('❌ Mesin ComfyUI hanya tersedia untuk pengguna *VIP Premium*. Ketik *,premium* atau gunakan flag lain seperti *--anime* / *--pro*.');
                return true;
            }
            if (!isComfyUIActive()) {
                await reply('❌ Mesin ComfyUI sedang dimatikan (07:00 - 23:00 WIB). Gunakan engine lain seperti *,img --anime* atau *,img --pro*.');
                return true;
            }
        }

        if (!isOwner && !cekDanPotongLimit(senderId, route.cost)) {
            await reply(`Nn... Token limit tidak cukup (butuh *${route.cost} limit*).`);
            return true;
        }

        if (route.provider === 'comfyui') {
            antrianGambar.push({ from, msg, promptMentah: prompt, senderId, reply });
            await reply('Nn... Mengirimkan pesanan ke antrean ComfyUI (Vast.ai). Mohon tunggu...');
            prosesAntrianGambar();
            return true;
        }

        if (route.provider === 'pixai') {
            try {
                const pos = dispatchPixaiRender({ targetFrom: from, targetMsg: msg, prompt, cost: route.cost });
                await reply(`🎨 *[ PIXAI.ART ANIME GENERATOR ]*\n\nPesanan diterima! Posisi antrean: *${pos}*. Mohon tunggu... 🐺✨`);
                return true;
            } catch (err) {
                if (route.fallbackProvider === 'unorouter') {
                    // Failover langsung ke UnoRouter anime jika PixAI gagal antre
                    try {
                        const res = await imageHub.generateImageBuffer({ prompt, senderId, flags: { model: `unorouter/${route.fallbackModel}` }, isOwner });
                        await sock.sendMessage(from, { image: res.buffer, mimetype: res.mime, caption: `🎨 *Prompt:* ${prompt}\n⚙️ *Engine:* UnoRouter (${res.model})` }, { quoted: msg });
                        return true;
                    } catch {}
                }
                if (!isOwner) kembalikanLimit(senderId, route.cost);
                await reply(`❌ Gagal memproses PixAI: ${err.message}`);
                return true;
            }
        }

        await reply(`🎨 Nn... Merender gambar via *${route.provider}* (\`${route.model}\`)... Mohon tunggu ⚡`);
        try {
            const res = await imageHub.generateImageBuffer({ prompt, senderId, flags, isOwner });
            await sock.sendMessage(from, {
                image: res.buffer,
                mimetype: res.mime || 'image/png',
                caption: `🎨 *Ide Sensei:* ${prompt}\n⚙️ *Engine:* ${res.provider} (\`${res.model}\`)\n\nKetik *,imgmodels* untuk ganti model favorit!`
            }, { quoted: msg });
            await sendButtonsSafe(sock, from, {
                text: 'Ingin membuat ulang atau ubah gaya?',
                buttons: [
                    { id: `,img ${rawArg}`, text: '🔄 Render Ulang' },
                    { id: `,img --anime ${prompt}`, text: '✨ Versi Anime' },
                    { id: `,imgmodels`, text: '🎛️ Daftar Model' }
                ],
                quoted: msg,
                fallbackText: ''
            }).catch(() => {});
            const { incrementStat } = require('../config/database');
            incrementStat('imageGenerated');
        } catch (err) {
            if (!isOwner) kembalikanLimit(senderId, route.cost);
            console.error('🚨 ERROR IMAGE HUB:', err.message);
            await reply(`❌ Nn... Gagal membuat gambar: ${err.message}\n_Token limit dikembalikan._`);
        }
        return true;
    }

    // ==========================================
    // HANDLER SESI RENDER GAMBAR (INTERAKTIF STEP 2 — mode ,gambar pilih)
    // ==========================================
    if (state.sesiArisu[senderId]) {
        const sesi = state.sesiArisu[senderId];
        const pilihan = textLower.trim();

        if (pilihan === 'batal' || pilihan === 'cancel') {
            delete state.sesiArisu[senderId];
            await reply('Nn... Operasi dibatalkan.');
            return true;
        }

        if (sesi.step === 1 || !sesi.step) {
            if (pilihan === '1') {
                if (!isComfyUIActive()) {
                    await reply('❌ Nn... Mesin ComfyUI sedang dimatikan (07:00 - 23:00 WIB). Pilih engine lain (2, 3, atau 4).');
                    return true;
                }
                const isPremium = AIProvider.hasActivePremium(senderId, premiumIdentity);
                if (!isPremium && !isOwner) {
                    await reply('❌ Mesin ComfyUI khusus *VIP Premium*. Ketik *,premium* atau pilih nomor 2/3/4.');
                    return true;
                }
                const cost = 4;
                if (!isOwner && !cekDanPotongLimit(senderId, cost)) {
                    await reply(`Nn... Tokenmu tidak cukup (${cost} limit).`);
                    return true;
                }
                delete state.sesiArisu[senderId];
                antrianGambar.push({ from: sesi.from, msg: sesi.msg, promptMentah: sesi.promptMentah, senderId, reply });
                await reply('Nn... Mengirimkan permintaan ke ComfyUI (Vast.ai). Mohon tunggu...');
                prosesAntrianGambar();
                return true;
            } else if (pilihan === '2') {
                sesi.step = 2;
                sesi.provider = 'unorouter';
                await reply(
                    '🌐 *PILIH PRESET UNOROUTER:*\n' +
                    '1️⃣ *Flux.1 Schnell (Free)* — Cepat & serbaguna (1 limit)\n' +
                    '2️⃣ *Nova Anime XL (Free)* — Gaya anime modern (1 limit)\n' +
                    '3️⃣ *Juggernaut XL (Free)* — Gaya realistis (1 limit)\n' +
                    '4️⃣ *Flux.2 Pro (Pro)* — Kualitas tinggi (3 limit)\n' +
                    '\nBalas 1-4 atau ketik *batal*.'
                );
                return true;
            } else if (pilihan === '3') {
                const cost = 3;
                if (!isOwner && !cekDanPotongLimit(senderId, cost)) {
                    await reply(`Nn... Tokenmu tidak cukup (${cost} limit).`);
                    return true;
                }
                const promptMentah = sesi.promptMentah;
                const targetFrom = sesi.from;
                const targetMsg = sesi.msg;
                delete state.sesiArisu[senderId];
                try {
                    await reply('💎 Nn... Merender via TokenMurah.net...');
                    const res = await imageHub.generateImageBuffer({ prompt: promptMentah, senderId, flags: { tm: true }, isOwner });
                    await sock.sendMessage(targetFrom, { image: res.buffer, mimetype: res.mime, caption: `🎨 *Ide Sensei:* ${promptMentah}\n💎 *Engine:* TokenMurah (${res.model})` }, { quoted: targetMsg });
                    const { incrementStat } = require('../config/database');
                    incrementStat('imageGenerated');
                } catch (err) {
                    if (!isOwner) kembalikanLimit(senderId, cost);
                    await reply(`⚠️ Gagal via TokenMurah: ${err.message}\nToken limit dikembalikan.`);
                }
                return true;
            } else if (pilihan === '4') {
                const cost = 2;
                if (!cekDanPotongLimit(senderId, cost)) {
                    await reply(`Nn... Tokenmu tidak cukup (${cost} limit).`);
                    return true;
                }
                const promptMentah = sesi.promptMentah;
                const targetFrom = sesi.from;
                const targetMsg = sesi.msg;
                delete state.sesiArisu[senderId];
                const pos = dispatchPixaiRender({ targetFrom, targetMsg, prompt: promptMentah, cost });
                await reply(`🎨 *[ PIXAI.ART ANIME GENERATOR ]*\n\nPesanan diterima! Posisi antrean: *${pos}*. Mohon tunggu... 🐺✨`);
                return true;
            } else {
                await reply('Nn... Pilihan tidak valid. Balas 1, 2, 3, atau 4. Atau ketik *batal*.');
                return true;
            }
        }

        if (sesi.step === 2 && sesi.provider === 'unorouter') {
            const presetMap = {
                '1': { model: 'flux.1-schnell:free', cost: 1 },
                '2': { model: 'nova-anime-xl:free', cost: 1 },
                '3': { model: 'juggernaut-xl:free', cost: 1 },
                '4': { model: 'flux.2-pro', cost: 3 }
            };
            const chosen = presetMap[pilihan];
            if (!chosen) { await reply('Balas dengan angka 1 - 4 atau ketik *batal*.'); return true; }
            if (!isOwner && !cekDanPotongLimit(senderId, chosen.cost)) {
                await reply(`Nn... Tokenmu tidak cukup (${chosen.cost} limit).`);
                return true;
            }
            const promptMentah = sesi.promptMentah;
            const targetFrom = sesi.from;
            const targetMsg = sesi.msg;
            delete state.sesiArisu[senderId];
            try {
                await reply(`🌐 Nn... Merender via UnoRouter (\`${chosen.model}\`)...`);
                const res = await imageHub.generateImageBuffer({ prompt: promptMentah, senderId, flags: { model: `unorouter/${chosen.model}` }, isOwner });
                await sock.sendMessage(targetFrom, { image: res.buffer, mimetype: res.mime, caption: `🎨 *Ide Sensei:* ${promptMentah}\n🌐 *Engine:* UnoRouter (${res.model})` }, { quoted: targetMsg });
                const { incrementStat } = require('../config/database');
                incrementStat('imageGenerated');
            } catch (err) {
                if (!isOwner) kembalikanLimit(senderId, chosen.cost);
                await reply(`⚠️ Gagal via UnoRouter: ${err.message}\nToken limit dikembalikan.`);
            }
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
            let posisiY = '';
            if (pilihan === '1' || pilihan === 'atas') posisiY = '10';
            else if (pilihan === '2' || pilihan === 'bawah') posisiY = 'h-text_h-10';
            else { await reply('Nn... Pilihan tidak valid. Balas dengan angka *1* (Atas) atau *2* (Bawah).'); return true; }

            await reply(`Nn... Memproses ${sesi.format} meme di server lokal, mohon tunggu...`);

            const tempDir = path.join(__dirname, '..', 'temp');
            if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir);

            const namaID = Date.now();
            const tempInput = path.join(tempDir, `meme_in_${namaID}.jpg`);
            const tempTeks = path.join(tempDir, `meme_teks_${namaID}.txt`);
            const tempOutput = path.join(tempDir, `meme_out_${namaID}.${sesi.format === 'stiker' ? 'webp' : 'jpg'}`);

            try {
                fs.writeFileSync(tempInput, sesi.buffer);
                fs.writeFileSync(tempTeks, sesi.teks);

                const fontPath = path.join(__dirname, '..', 'impact.ttf').replace(/\\/g, '/').replace(/:/g, '\\:');
                const textFileFfmpeg = tempTeks.replace(/\\/g, '/').replace(/:/g, '\\:');

                let vfFilter = `drawtext=fontfile='${fontPath}':textfile='${textFileFfmpeg}':fontcolor=white:bordercolor=black:borderw=2:fontsize=(w/8):x=(w-text_w)/2:y=${posisiY}`;

                if (sesi.format === 'stiker') {
                    vfFilter = `scale=512:512:force_original_aspect_ratio=increase,crop=512:512,${vfFilter},format=rgba,setsar=1`;
                }

                let command = '';
                if (sesi.format === 'stiker') {
                    command = `ffmpeg -i "${tempInput}" -vcodec libwebp -vf "${vfFilter}" -lossless 0 -qscale 50 -preset default -loop 0 -an -vsync 0 "${tempOutput}"`;
                } else {
                    command = `ffmpeg -i "${tempInput}" -vf "${vfFilter}" -y "${tempOutput}"`;
                }

                exec(command, async (err) => {
                    if (err) {
                        console.error('🚨 ERROR MEME:', err);
                        await reply('Nn... FFMPEG gagal memproses meme. Pastikan font Impact ada di sistem OS Sensei.');
                    } else {
                        const outBuffer = fs.readFileSync(tempOutput);
                        if (sesi.format === 'stiker') {
                            await sock.sendMessage(from, { sticker: outBuffer }, { quoted: msg });
                        } else {
                            await sock.sendMessage(from, { image: outBuffer, caption: 'Nn... Mememu sudah jadi, Sensei. 🐺✨' }, { quoted: msg });
                        }
                    }

                    if (fs.existsSync(tempInput)) fs.unlinkSync(tempInput);
                    if (fs.existsSync(tempTeks)) fs.unlinkSync(tempTeks);
                    if (fs.existsSync(tempOutput)) fs.unlinkSync(tempOutput);
                    delete state.sesiMeme[senderId];
                });

            } catch (err) {
                console.error(err);
                await reply('Nn... Terjadi kesalahan sistem saat membuat meme.');
                delete state.sesiMeme[senderId];
                kembalikanLimit(senderId);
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
    // Menggunakan FFmpeg drawtext seperti ,meme agar teks
    // benar-benar dirender ke pixel output.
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

            const tempDir = path.join(__dirname, '..', 'temp');
            if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
            const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
            const inputPath = path.join(tempDir, `wm_in_${id}.${targetSticker ? 'webp' : 'jpg'}`);
            const textPath = path.join(tempDir, `wm_text_${id}.txt`);
            const outputPath = path.join(tempDir, `wm_out_${id}.${targetSticker ? 'webp' : 'jpg'}`);
            fs.writeFileSync(inputPath, input);
            fs.writeFileSync(textPath, options.text.replace(/\r?\n/g, ' '));

            const fontPath = path.join(__dirname, '..', 'impact.ttf').replace(/\\/g, '/').replace(/:/g, '\\:');
            const escapedTextPath = textPath.replace(/\\/g, '/').replace(/:/g, '\\:');
            const drawText = `drawtext=fontfile='${fontPath}':textfile='${escapedTextPath}':fontcolor=white@0.52:bordercolor=black@0.32:borderw=1:fontsize=min(w\\,h)/18:x=20:y=h-text_h-20`;
            const videoFilter = targetSticker
                ? `scale=512:512:force_original_aspect_ratio=increase,crop=512:512,format=rgba,setsar=1,${drawText}`
                : drawText;
            const command = targetSticker
                ? `ffmpeg -y -i "${inputPath}" -vf "${videoFilter}" -vcodec libwebp -lossless 0 -qscale 50 -preset default -loop 0 -an -vsync 0 "${outputPath}"`
                : `ffmpeg -y -i "${inputPath}" -vf "${videoFilter}" -q:v 3 "${outputPath}"`;

            try {
                await new Promise((resolve, reject) => exec(command, (error, stdout, stderr) => error ? reject(new Error(stderr || error.message)) : resolve()));
                const output = fs.readFileSync(outputPath);
                if (targetSticker) {
                    const finalSticker = await tambahMetadataStiker(output, 'Watermark Shiroko', options.text);
                    await sock.sendMessage(from, { sticker: finalSticker }, { quoted: msg });
                } else await sock.sendMessage(from, { image: output }, { quoted: msg });
            } finally {
                for (const file of [inputPath, textPath, outputPath]) if (fs.existsSync(file)) fs.unlinkSync(file);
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

module.exports = { handle };
