// ==========================================
// SERVICE: DYNAMIC PRAYER SCHEDULE & SCHEDULER
// Default Presisi: Kp. Cibuntu, Kec. Cibitung, Kab. Bekasi, Jawa Barat
// Mendukung pencarian lintas kota via MyQuran v2 / Aladhan API
// ==========================================
const axios = require('axios');
const cron = require('node-cron');
const state = require('../config/state');
const alarmService = require('./alarm.service');
const { getSocket } = require('../utils/socket');
const { dbGroupSettings } = require('../config/db');

const LOCATION_NAME = 'Kp. Cibuntu, Kec. Cibitung, Kab. Bekasi';
const LAT = -6.2625;
const LNG = 107.0984;

let cachedSchedule = null;
let lastFetchDate = null;
const cityScheduleCache = new Map();
const triggeredToday = new Set();

function getTodayDateWib() {
    const d = new Date();
    const wib = new Date(d.toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
    const yyyy = wib.getFullYear();
    const mm = String(wib.getMonth() + 1).padStart(2, '0');
    const dd = String(wib.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

async function fetchTodayPrayerTimes() {
    const today = getTodayDateWib();
    if (cachedSchedule && lastFetchDate === today) {
        return cachedSchedule;
    }

    try {
        const url = `https://api.aladhan.com/v1/timings?latitude=${LAT}&longitude=${LNG}&method=11`;
        const res = await axios.get(url, { timeout: 8000 });
        const timings = res.data.data.timings;

        cachedSchedule = {
            date: today,
            lokasi: LOCATION_NAME,
            Imsak: timings.Imsak ? timings.Imsak.substring(0, 5) : '04:32',
            Subuh: timings.Fajr ? timings.Fajr.substring(0, 5) : '04:42',
            Terbit: timings.Sunrise ? timings.Sunrise.substring(0, 5) : '06:03',
            Dzuhur: timings.Dhuhr ? timings.Dhuhr.substring(0, 5) : '11:58',
            Ashar: timings.Asr ? timings.Asr.substring(0, 5) : '15:19',
            Maghrib: timings.Maghrib ? timings.Maghrib.substring(0, 5) : '17:53',
            Isya: timings.Isha ? timings.Isha.substring(0, 5) : '19:06'
        };
        lastFetchDate = today;
        triggeredToday.clear();
        return cachedSchedule;
    } catch (err) {
        console.warn('[Prayer Service] Gagal fetch Aladhan API, menggunakan fallback Kemenag Bekasi:', err.message);
        if (cachedSchedule) return cachedSchedule;
        return {
            date: today,
            lokasi: LOCATION_NAME,
            Imsak: '04:32',
            Subuh: '04:42',
            Terbit: '06:03',
            Dzuhur: '11:58',
            Ashar: '15:19',
            Maghrib: '17:53',
            Isya: '19:06'
        };
    }
}

async function fetchCityPrayerTimes(cityQuery) {
    const today = getTodayDateWib();
    const cleanCity = String(cityQuery || '').trim();
    if (!cleanCity) return fetchTodayPrayerTimes();

    const cacheKey = `${today}::${cleanCity.toLowerCase()}`;
    if (cityScheduleCache.has(cacheKey)) return cityScheduleCache.get(cacheKey);

    try {
        const searchRes = await axios.get(`https://api.myquran.com/v2/sholat/kota/cari/${encodeURIComponent(cleanCity)}`, { timeout: 8000 });
        const kota = searchRes.data?.data?.[0];
        if (kota?.id) {
            const [yyyy, mm, dd] = today.split('-');
            const schedRes = await axios.get(`https://api.myquran.com/v2/sholat/jadwal/${kota.id}/${yyyy}/${mm}/${dd}`, { timeout: 8000 });
            const j = schedRes.data?.data?.jadwal;
            if (j) {
                const out = {
                    date: today,
                    lokasi: schedRes.data.data.lokasi || kota.lokasi || cleanCity,
                    Imsak: j.imsak,
                    Subuh: j.subuh,
                    Terbit: j.terbit,
                    Dzuhur: j.dzuhur,
                    Ashar: j.ashar,
                    Maghrib: j.maghrib,
                    Isya: j.isya
                };
                cityScheduleCache.set(cacheKey, out);
                return out;
            }
        }
    } catch {}

    // Fallback Aladhan by City
    try {
        const res = await axios.get(`https://api.aladhan.com/v1/timingsByCity`, {
            params: { city: cleanCity, country: 'Indonesia', method: 11 },
            timeout: 8000
        });
        const t = res.data?.data?.timings;
        if (t) {
            const out = {
                date: today,
                lokasi: cleanCity.toUpperCase(),
                Imsak: String(t.Imsak || '').slice(0, 5),
                Subuh: String(t.Fajr || '').slice(0, 5),
                Terbit: String(t.Sunrise || '').slice(0, 5),
                Dzuhur: String(t.Dhuhr || '').slice(0, 5),
                Ashar: String(t.Asr || '').slice(0, 5),
                Maghrib: String(t.Maghrib || '').slice(0, 5),
                Isya: String(t.Isha || '').slice(0, 5)
            };
            cityScheduleCache.set(cacheKey, out);
            return out;
        }
    } catch {}

    return null;
}

async function getFormattedPrayerSchedule(cityQuery = '') {
    const times = cityQuery ? await fetchCityPrayerTimes(cityQuery) : await fetchTodayPrayerTimes();
    if (!times) {
        return `🕌 Nn... Kota *"${cityQuery}"* tidak ditemukan. Coba tulis nama kota/kabupaten lain (contoh: *,jadwal jakarta* atau *,jadwal bandung*).`;
    }
    const d = new Date();
    const wib = new Date(d.toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
    const tanggalIndo = wib.toLocaleDateString('id-ID', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

    return `🕌 *JADWAL SALAT & IMSAKIYAH* 🕌\n` +
        `📍 \`\`\`Wilayah: ${times.lokasi}\`\`\`\n` +
        `📅 \`\`\`Hari   : ${tanggalIndo}\`\`\`\n` +
        `⏱️ \`\`\`Zona   : WIB (UTC+7)\`\`\`\n\n` +
        `┌─「 *WAKTU IBADAH* 」\n` +
        `│ ⏳ *Imsak*   : ${times.Imsak} WIB\n` +
        `│ 🌅 *Subuh*   : ${times.Subuh} WIB\n` +
        `│ ☀️ *Terbit*  : ${times.Terbit} WIB\n` +
        `│ ☀️ *Dzuhur*  : ${times.Dzuhur} WIB\n` +
        `│ ⛅ *Ashar*   : ${times.Ashar} WIB\n` +
        `│ 🌇 *Maghrib* : ${times.Maghrib} WIB\n` +
        `│ 🌙 *Isya*    : ${times.Isya} WIB\n` +
        `└───────────────────\n\n` +
        `_Nn... Jangan lupa salat tepat waktu ya, Sensei! Ketik ,jadwal <kota> untuk cek daerah lain. 🐺✨_`;
}

async function broadcastPrayerToOptInGroups(prayerName, timeStr) {
    const sock = getSocket();
    if (!sock) return 0;
    const groupIds = Object.keys(dbGroupSettings || {}).filter(id => id.endsWith('@g.us') && dbGroupSettings[id]?.autosholat === true);
    let sent = 0;
    const text = `🕌 *PENGINGAT WAKTU SHOLAT*\n\nTelah masuk waktu *${prayerName}* (${timeStr} WIB) untuk wilayah ${LOCATION_NAME} & sekitarnya.\nMari tunaikan sholat tepat waktu! 🤲`;
    for (const gid of groupIds) {
        try {
            await sock.sendMessage(gid, { text });
            sent++;
        } catch {}
    }
    return sent;
}

function initPrayerScheduler() {
    fetchTodayPrayerTimes();

    cron.schedule('1 0 * * *', () => {
        fetchTodayPrayerTimes();
    }, { timezone: 'Asia/Jakarta' });

    cron.schedule('* * * * *', async () => {
        const d = new Date();
        const wib = new Date(d.toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
        const currentHourMin = `${String(wib.getHours()).padStart(2, '0')}:${String(wib.getMinutes()).padStart(2, '0')}`;
        const todayStr = getTodayDateWib();

        const schedule = await fetchTodayPrayerTimes();
        const prayers = [
            { name: 'Subuh', time: schedule.Subuh },
            { name: 'Dzuhur', time: schedule.Dzuhur },
            { name: 'Ashar', time: schedule.Ashar },
            { name: 'Maghrib', time: schedule.Maghrib },
            { name: 'Isya', time: schedule.Isya }
        ];

        for (const p of prayers) {
            const triggerKey = `${todayStr}::${p.name}::${p.time}`;
            if (p.time === currentHourMin && !triggeredToday.has(triggerKey)) {
                triggeredToday.add(triggerKey);
                console.log(`[Prayer Scheduler] Waktu ${p.name} (${p.time} WIB) telah tiba!`);

                if (state.alarmSalatAktif) {
                    if (p.name === 'Subuh') await alarmService.triggerSubuhAlarm();
                    else await alarmService.triggerSalatAlarm(p.name, p.time);
                }
                await broadcastPrayerToOptInGroups(p.name, p.time).catch(() => {});
            }
        }
    }, { timezone: 'Asia/Jakarta' });

    console.log(`[Prayer Scheduler] Pengingat salat otomatis presisi aktif untuk ${LOCATION_NAME}.`);
}

module.exports = {
    fetchTodayPrayerTimes,
    fetchCityPrayerTimes,
    getFormattedPrayerSchedule,
    broadcastPrayerToOptInGroups,
    initPrayerScheduler,
    LOCATION_NAME
};
