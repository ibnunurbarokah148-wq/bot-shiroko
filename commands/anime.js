// ==========================================
// COMMAND: BLUE ARCHIVE & ANIME INTEL
// Handler: ,bachar, ,schale, ,whatanime, ,animeapaini
// ==========================================
const axios = require('axios');
const FormData = require('form-data');
const sharp = require('sharp');
const { cekDanPotongLimit, kembalikanLimit } = require('../config/db');

let baCharacterCache = null;
let lastBaCacheTime = 0;
const CACHE_TTL = 24 * 60 * 60 * 1000;

async function getBaCharacters() {
    const now = Date.now();
    if (baCharacterCache && (now - lastBaCacheTime < CACHE_TTL)) {
        return baCharacterCache;
    }
    const { data } = await axios.get('https://schaledb.com/data/en/students.min.json', {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/125.0.0.0' },
        timeout: 15000
    });
    const list = Array.isArray(data) ? data : Object.values(data || {});
    baCharacterCache = list;
    lastBaCacheTime = now;
    return list;
}

function findStudent(query, characters) {
    const clean = query.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!clean) return null;

    let best = characters.find(c =>
        String(c.Name || '').toLowerCase().replace(/[^a-z0-9]/g, '') === clean ||
        String(c.PathName || '').toLowerCase().replace(/[^a-z0-9]/g, '') === clean
    );
    if (best) return best;

    const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
    best = characters.find(c => {
        const full = `${c.Name || ''} ${c.FamilyName || ''} ${c.PersonalName || ''} ${c.PathName || ''}`.toLowerCase();
        return words.every(w => full.includes(w));
    });
    if (best) return best;

    return characters.find(c => String(c.Name || '').toLowerCase().includes(clean)) || null;
}

async function handle(ctx) {
    const { sock, msg, from, senderId, textClean, isQuoted, quotedMsg, quotedType, reply, downloadMediaBaileys } = ctx;

    const parts = textClean.trim().split(/\s+/);
    const command = parts[0].toLowerCase();
    const query = parts.slice(1).join(' ').trim();

    // ==========================================
    // 1. BLUE ARCHIVE STUDENT INTEL (,bachar / ,schale)
    // ==========================================
    if ([',bachar', ',ba', ',schale', ',murid', ',bluearchive-char'].includes(command)) {
        if (!query) {
            await reply('Nn... Masukkan nama murid Blue Archive yang ingin diperiksa.\nContoh: *,bachar shiroko* atau *,bachar hoshino*');
            return true;
        }

        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token limit kamu habis.'); return true; }

        await reply(`Nn... Mengakses arsip database Schale untuk murid *${query}*... ⏳`);
        try {
            const characters = await getBaCharacters();
            const detail = findStudent(query, characters);

            if (!detail) {
                kembalikanLimit(senderId);
                const prefix = query.slice(0, 3).toLowerCase();
                const saran = characters
                    .filter(c => String(c.Name || '').toLowerCase().includes(prefix))
                    .slice(0, 5)
                    .map(c => c.Name)
                    .join(', ');
                await reply(`Nn... Murid *${query}* tidak ditemukan dalam database Schale.${saran ? `\nMungkin maksudmu: *${saran}*` : ''}`);
                return true;
            }

            const fullName = detail.FamilyName
                ? `${detail.FamilyName} ${detail.PersonalName || detail.Name}`
                : detail.Name;
            const role = `${detail.SquadType || '-'} / ${detail.TacticRole || '-'} (${detail.Position || '-'})`;
            const school = detail.School || '-';
            const club = detail.Club || '-';
            const age = detail.CharAge || '-';
            const height = detail.CharHeightMetric || '-';
            const birthday = detail.Birthday || '-';
            const hobby = detail.Hobby || '-';
            const va = detail.CharacterVoice || '-';
            const weaponType = detail.WeaponType || '-';
            const weaponName = detail.Weapon?.Name || '-';
            const attackType = detail.BulletType || '-';
            const armorType = detail.ArmorType || '-';
            const bio = detail.ProfileIntroduction || 'Murid teladan Kivotos.';

            let caption = `🎓 *ARSIP SCHALE: ${String(detail.Name || query).toUpperCase()}*\n\n`;
            caption += `🔹 *Nama Lengkap:* ${fullName}\n`;
            caption += `🔹 *Sekolah:* ${school}\n`;
            caption += `🔹 *Klub:* ${club}\n`;
            caption += `🔹 *Role / Posisi:* ${role}\n`;
            caption += `🔹 *Tipe Serangan:* ${attackType}\n`;
            caption += `🔹 *Tipe Armor:* ${armorType}\n`;
            caption += `🔹 *Senjata:* ${weaponType}${weaponName !== '-' ? ` (${weaponName})` : ''}\n`;
            caption += `🔹 *Ulang Tahun:* ${birthday}\n`;
            caption += `🔹 *Tinggi Badan:* ${height}\n`;
            caption += `🔹 *Hobi:* ${hobby}\n`;
            caption += `🔹 *Voice Actor (CV):* ${va}\n`;
            caption += `🔹 *Usia:* ${age}\n\n`;
            caption += `*Profil Singkat:*\n_${String(bio).slice(0, 320)}${String(bio).length > 320 ? '...' : ''}_\n\n`;
            caption += `Nn... Data berhasil diverifikasi oleh Shiroko. ✨`;

            if (detail.Id) {
                try {
                    const imgUrl = `https://schaledb.com/images/student/collection/${detail.Id}.webp`;
                    const { data: imgBuffer } = await axios.get(imgUrl, { responseType: 'arraybuffer', timeout: 20000 });
                    const pngBuffer = await sharp(Buffer.from(imgBuffer)).png().toBuffer();
                    await sock.sendMessage(from, { image: pngBuffer, caption }, { quoted: msg });
                } catch {
                    await reply(caption);
                }
            } else {
                await reply(caption);
            }
        } catch (error) {
            console.error('[BACHAR] Error:', error.message);
            kembalikanLimit(senderId);
            await reply('Nn... Terjadi kesalahan saat menghubungi server Schale.');
        }
        return true;
    }

    // ==========================================
    // 2. TRACE ANIME (,whatanime / ,animeapaini)
    // ==========================================
    if ([',whatanime', ',animeapaini', ',trace', ',animesearch'].includes(command)) {
        const isTargetImage = ctx.msgType === 'imageMessage';
        const isQuotedImage = isQuoted && quotedType === 'imageMessage';

        if (!isTargetImage && !isQuotedImage) {
            await reply('Nn... Kirim atau balas (reply) screenshot gambar adegan anime dengan *,whatanime*.');
            return true;
        }

        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token limit kamu habis.'); return true; }

        await reply('Nn... Menelusuri database anime visual (Trace.moe)... ⏳');
        try {
            const messageToDownload = isQuotedImage ? quotedMsg.imageMessage : ctx.normalizedMessage.imageMessage;
            const buffer = await downloadMediaBaileys(messageToDownload, 'image');

            let hit = null;
            try {
                const { data } = await axios.post('https://api.trace.moe/search?anilistInfo', buffer, {
                    headers: { 'Content-Type': 'image/jpeg' },
                    timeout: 35000
                });
                if (data?.result && data.result.length > 0) {
                    hit = data.result[0];
                }
            } catch (traceErr) {
                // Fallback ke Izuka anime-checker seperti di Elaina-MD
                const form = new FormData();
                form.append('image', buffer, { filename: 'image.jpg', contentType: 'image/jpeg' });
                const { data: izuka } = await axios.post('https://my.izuka-api.xyz/api/anime/anime-checker', form, {
                    headers: form.getHeaders(),
                    timeout: 45000
                });
                if (izuka?.status && izuka?.result?.full_matches?.length) {
                    hit = izuka.result.full_matches[0];
                } else {
                    throw traceErr;
                }
            }

            if (!hit) {
                kembalikanLimit(senderId);
                await reply('Nn... Tidak dapat menemukan adegan anime yang cocok dari gambar tersebut.');
                return true;
            }

            const similarity = (Number(hit.similarity || 0) * 100).toFixed(1);
            const romaji = hit.anilist?.title?.romaji || hit.filename || 'Unknown Anime';
            const native = hit.anilist?.title?.native || '';
            const english = hit.anilist?.title?.english || '';
            const episode = hit.episode || '-';
            const fromSec = Math.floor(Number(hit.from) || 0);
            const min = Math.floor(fromSec / 60);
            const sec = fromSec % 60;
            const timeStr = `${min}:${sec < 10 ? '0' : ''}${sec}`;
            const anilistUrl = hit.anilist?.siteUrl || (hit.anilist?.id ? `https://anilist.co/anime/${hit.anilist.id}` : '');

            let teks = `🔍 *HASIL IDENTIFIKASI ANIME*\n\n`;
            teks += `🎬 *Judul:* ${romaji}${native ? ` (${native})` : ''}\n`;
            if (english && english !== romaji) teks += `🌐 *Judul English:* ${english}\n`;
            teks += `📺 *Episode:* ${episode}\n`;
            teks += `⏱️ *Adegan di Menit:* ${timeStr}\n`;
            teks += `📊 *Tingkat Kecocokan:* *${similarity}%*\n`;
            if (anilistUrl) teks += `🔗 *AniList:* ${anilistUrl}\n`;
            teks += `\n_Nn... Screenshot anime berhasil diidentifikasi._ ✨`;

            if (hit.image) {
                try {
                    const { data: previewImg } = await axios.get(hit.image, { responseType: 'arraybuffer', timeout: 20000 });
                    await sock.sendMessage(from, { image: Buffer.from(previewImg), caption: teks }, { quoted: msg });
                } catch {
                    await reply(teks);
                }
            } else {
                await reply(teks);
            }
        } catch (error) {
            console.error('[WHATANIME] Error:', error.message);
            kembalikanLimit(senderId);
            await reply('Nn... Gagal mengidentifikasi anime. Server Trace.moe sedang padat.');
        }
        return true;
    }

    return false;
}

module.exports = { handle };
