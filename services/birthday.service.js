// ==========================================
// BIRTHDAY SERVICE — Pengingat Ulang Tahun Member
// ==========================================
const { dbBirthdays, getCoreNumber } = require('../config/db');
const { getAll } = require('../config/database');

const MONTHS_ID = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

function getWibToday() {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(new Date());
    const map = Object.fromEntries(parts.map(p => [p.type, p.value]));
    return {
        year: Number(map.year),
        month: Number(map.month),
        day: Number(map.day)
    };
}

function parseBirthdayInput(raw) {
    const clean = String(raw || '').trim();
    const m = clean.match(/^(\d{1,2})[-/](\d{1,2})$/);
    if (!m) return null;
    const day = parseInt(m[1], 10);
    const month = parseInt(m[2], 10);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const maxDays = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
    if (day > maxDays) return null;
    return { day, month };
}

function daysUntilBirthday(day, month) {
    const today = getWibToday();
    const todayUtc = Date.UTC(today.year, today.month - 1, today.day);
    let nextUtc = Date.UTC(today.year, month - 1, day);
    if (nextUtc < todayUtc) {
        nextUtc = Date.UTC(today.year + 1, month - 1, day);
    }
    return Math.round((nextUtc - todayUtc) / (24 * 60 * 60 * 1000));
}

function setBirthday(userId, day, month, name = '', groupJid = '') {
    const core = getCoreNumber(userId) || userId;
    const existing = dbBirthdays[core] || {};
    const groups = new Set(Array.isArray(existing.groups) ? existing.groups : []);
    if (groupJid && groupJid.endsWith('@g.us')) groups.add(groupJid);

    const record = {
        id: core,
        jid: userId,
        day,
        month,
        name: name || existing.name || core,
        groups: [...groups],
        lastWishedYear: existing.lastWishedYear || 0,
        updatedAt: Date.now()
    };
    dbBirthdays[core] = record;
    return record;
}

function getBirthday(userId) {
    const core = getCoreNumber(userId) || userId;
    const rec = dbBirthdays[core];
    if (!rec || !rec.day || !rec.month) return null;
    const daysLeft = daysUntilBirthday(rec.day, rec.month);
    return {
        ...rec,
        monthName: MONTHS_ID[rec.month - 1] || String(rec.month),
        daysLeft,
        isToday: daysLeft === 0
    };
}

function listGroupBirthdays(groupJid = '') {
    const rows = getAll('user_birthdays');
    const items = [];
    for (const row of rows) {
        let rec = null;
        try { rec = JSON.parse(row.data); } catch {}
        if (!rec || !rec.day || !rec.month) continue;
        if (groupJid && groupJid.endsWith('@g.us')) {
            if (!Array.isArray(rec.groups) || !rec.groups.includes(groupJid)) continue;
        }
        const daysLeft = daysUntilBirthday(rec.day, rec.month);
        items.push({
            ...rec,
            monthName: MONTHS_ID[rec.month - 1] || String(rec.month),
            daysLeft
        });
    }
    return items.sort((a, b) => a.daysLeft - b.daysLeft);
}

async function tickBirthdayWishes(sock) {
    if (!sock) return 0;
    const today = getWibToday();
    let sent = 0;

    for (const row of getAll('user_birthdays')) {
        let rec = null;
        try { rec = JSON.parse(row.data); } catch {}
        if (!rec || rec.day !== today.day || rec.month !== today.month) continue;
        if (rec.lastWishedYear === today.year) continue;

        rec.lastWishedYear = today.year;
        dbBirthdays[row.id] = rec;

        const mentionJid = rec.jid || `${row.id}@s.whatsapp.net`;
        const text = `🎂 *SELAMAT ULANG TAHUN!* 🎉\n\nNn... Hari ini adalah hari spesial untuk @${mentionJid.split('@')[0]} (${rec.name || row.id})! Semoga panjang umur, sehat selalu, dan semua harapannya tercapai! ✨`;
        for (const gJid of (rec.groups || [])) {
            try {
                await sock.sendMessage(gJid, { text, mentions: [mentionJid] });
                sent++;
            } catch {}
        }
        try {
            await sock.sendMessage(mentionJid, { text: `🎂 Selamat Ulang Tahun, ${rec.name || 'Sensei'}! Semoga harimu menyenangkan! ✨` });
            sent++;
        } catch {}
    }

    return sent;
}

module.exports = {
    MONTHS_ID,
    parseBirthdayInput,
    daysUntilBirthday,
    setBirthday,
    getBirthday,
    listGroupBirthdays,
    tickBirthdayWishes
};
