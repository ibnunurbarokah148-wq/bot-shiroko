// ==========================================
// SEWA SERVICE — Manajemen Masa Sewa Bot Grup
// ==========================================
const { dbGroupSewa } = require('../config/db');
const { getAll } = require('../config/database');

const DAY_MS = 24 * 60 * 60 * 1000;

const SEWA_PLANS = {
    '1': { id: '1', name: 'Sewa 7 Hari', days: 7, price: 10000 },
    '2': { id: '2', name: 'Sewa 30 Hari', days: 30, price: 25000 },
    '3': { id: '3', name: 'Sewa 90 Hari', days: 90, price: 65000 }
};

function formatWib(ts) {
    return new Date(ts).toLocaleString('id-ID', {
        timeZone: 'Asia/Jakarta',
        dateStyle: 'medium',
        timeStyle: 'short'
    }) + ' WIB';
}

function getSewa(groupJid) {
    if (!groupJid) return null;
    const record = dbGroupSewa[groupJid];
    if (!record || !record.expiresAt) return null;
    return record;
}

function addSewa(groupJid, days, meta = {}) {
    const numDays = Math.max(1, Math.min(3650, parseInt(days, 10) || 30));
    const now = Date.now();
    const existing = getSewa(groupJid);
    const baseTime = existing && existing.expiresAt > now ? existing.expiresAt : now;
    const expiresAt = baseTime + numDays * DAY_MS;

    const record = {
        groupJid,
        expiresAt,
        daysAdded: numDays,
        planName: meta.planName || `${numDays} Hari`,
        addedBy: meta.addedBy || 'system',
        updatedAt: now,
        warned24h: false,
        notifiedExpired: false
    };
    dbGroupSewa[groupJid] = record;
    return record;
}

function removeSewa(groupJid) {
    if (!groupJid || !dbGroupSewa[groupJid]) return false;
    delete dbGroupSewa[groupJid];
    return true;
}

function listSewa() {
    const rows = getAll('group_sewa');
    const now = Date.now();
    return rows.map(row => {
        let data = {};
        try { data = JSON.parse(row.data); } catch {}
        const expiresAt = Number(data.expiresAt || 0);
        return {
            groupJid: row.id,
            ...data,
            active: expiresAt > now,
            remainingMs: Math.max(0, expiresAt - now)
        };
    }).sort((a, b) => (a.expiresAt || 0) - (b.expiresAt || 0));
}

function formatRemaining(ms) {
    if (ms <= 0) return 'Kedaluwarsa';
    const days = Math.floor(ms / DAY_MS);
    const hours = Math.floor((ms % DAY_MS) / (60 * 60 * 1000));
    const mins = Math.floor((ms % (60 * 60 * 1000)) / (60 * 1000));
    if (days > 0) return `${days} hari ${hours} jam`;
    if (hours > 0) return `${hours} jam ${mins} menit`;
    return `${Math.max(1, mins)} menit`;
}

async function tickSewaExpiry(sock) {
    if (!sock) return { warned: 0, expired: 0 };
    const now = Date.now();
    let warned = 0;
    let expired = 0;

    for (const item of listSewa()) {
        const { groupJid, expiresAt } = item;
        if (!groupJid || !expiresAt) continue;

        if (expiresAt <= now) {
            if (!item.notifiedExpired) {
                const updated = { ...item, notifiedExpired: true };
                delete updated.active;
                delete updated.remainingMs;
                dbGroupSewa[groupJid] = updated;
                expired++;
                try {
                    await sock.sendMessage(groupJid, {
                        text: '⏰ *MASA SEWA BOT BERAKHIR*\n\nNn... Masa sewa Bot Shiroko di grup ini sudah habis. Hubungi Owner atau ketik *,sewa* untuk memperpanjang.'
                    });
                    if (process.env.SEWA_AUTO_LEAVE === 'true' && typeof sock.groupLeave === 'function') {
                        await sock.groupLeave(groupJid).catch(() => {});
                    }
                } catch {}
            }
            continue;
        }

        if (!item.warned24h && (expiresAt - now) <= DAY_MS) {
            const updated = { ...item, warned24h: true };
            delete updated.active;
            delete updated.remainingMs;
            dbGroupSewa[groupJid] = updated;
            warned++;
            try {
                await sock.sendMessage(groupJid, {
                    text: `⏳ *PENGINGAT SEWA BOT*\n\nNn... Masa sewa Bot Shiroko di grup ini tersisa *${formatRemaining(expiresAt - now)}* (berakhir ${formatWib(expiresAt)}).\nKetik *,sewa* untuk memperpanjang.`
                });
            } catch {}
        }
    }

    return { warned, expired };
}

module.exports = {
    SEWA_PLANS,
    getSewa,
    addSewa,
    removeSewa,
    listSewa,
    formatRemaining,
    formatWib,
    tickSewaExpiry
};
