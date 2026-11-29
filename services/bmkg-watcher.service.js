// ==========================================
// BMKG WATCHER SERVICE — Auto-Notif Gempa ke Grup Opt-In
// ==========================================
const axios = require('axios');
const cron = require('node-cron');
const { getSocket } = require('../utils/socket');
const { dbGroupSettings } = require('../config/db');
const { fetchGempaData } = require('../commands/group');

let lastGempaKey = null;
let initialized = false;

async function checkAndBroadcast(sockOverride = null) {
    const sock = sockOverride || getSocket();
    if (!sock) return { checked: false, reason: 'NO_SOCKET' };

    const g = await fetchGempaData().catch(() => null);
    if (!g) return { checked: false, reason: 'FETCH_FAILED' };

    const key = `${g.DateTime || `${g.Tanggal}_${g.Jam}`}_${g.Magnitude}_${g.Wilayah}`;
    if (!lastGempaKey) {
        lastGempaKey = key;
        return { checked: true, broadcasted: 0, seeded: true };
    }
    if (key === lastGempaKey) return { checked: true, broadcasted: 0 };
    lastGempaKey = key;

    const groupIds = Object.keys(dbGroupSettings || {}).filter(id => id.endsWith('@g.us') && dbGroupSettings[id]?.autogempa === true);
    if (!groupIds.length) return { checked: true, broadcasted: 0 };

    const teks = [
        '🚨 *PERINGATAN GEMPA TERKINI (AUTO BMKG)*',
        '',
        `📅 *Tanggal:* ${g.Tanggal}`,
        `⏰ *Waktu:* ${g.Jam}`,
        `💥 *Magnitudo:* *${g.Magnitude}*`,
        `📏 *Kedalaman:* ${g.Kedalaman}`,
        g.Lintang && g.Bujur ? `🧭 *Koordinat:* ${g.Lintang}, ${g.Bujur}` : null,
        `📍 *Lokasi:* ${g.Wilayah}`,
        `🌊 *Potensi:* ${g.Potensi}`,
        g.Dirasakan ? `👥 *Dirasakan:* ${g.Dirasakan}` : null,
        '',
        '_Sumber: BMKG RI • Nonaktifkan dengan ,autogempa off_'
    ].filter(Boolean).join('\n');

    let imgBuffer = null;
    if (g.Shakemap) {
        try {
            const res = await axios.get(`https://data.bmkg.go.id/DataMKG/TEWS/${g.Shakemap}`, {
                responseType: 'arraybuffer',
                timeout: 15000
            });
            imgBuffer = Buffer.from(res.data);
        } catch {}
    }

    let broadcasted = 0;
    for (const gid of groupIds) {
        try {
            if (imgBuffer) await sock.sendMessage(gid, { image: imgBuffer, caption: teks });
            else await sock.sendMessage(gid, { text: teks });
            broadcasted++;
        } catch (err) {
            console.warn(`[BMKG WATCHER] Gagal kirim ke ${gid}:`, err.message);
        }
    }
    return { checked: true, broadcasted };
}

function init() {
    if (initialized) return;
    initialized = true;
    // Seed kondisi awal tanpa spam saat restart
    checkAndBroadcast().catch(() => {});
    cron.schedule('*/5 * * * *', () => {
        checkAndBroadcast().catch(err => console.warn('[BMKG WATCHER]', err.message));
    }, { timezone: 'Asia/Jakarta' });
    console.log('[BMKG WATCHER] Pemantau gempa otomatis setiap 5 menit aktif.');
}

module.exports = {
    init,
    checkAndBroadcast,
    _resetSeed: () => { lastGempaKey = null; }
};
