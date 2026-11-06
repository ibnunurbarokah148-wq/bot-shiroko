// ==========================================
// WATCHDOG — Notifikasi Owner via WhatsApp
// ==========================================
const { ID_OWNER } = require('../config/constants');
const { getSocket } = require('../utils/socket');

const ENABLED = String(process.env.WATCHDOG_ENABLED ?? 'true').toLowerCase() !== 'false';
const ALERT_COOLDOWN_MS = Math.max(0, Number(process.env.WATCHDOG_ALERT_COOLDOWN_MS || 300000));
const DOWNTIME_ALERT_MS = Math.max(0, Number(process.env.WATCHDOG_DOWNTIME_ALERT_MS || 120000));
const SEND_TIMEOUT_MS = Math.max(1000, Number(process.env.WATCHDOG_SEND_TIMEOUT_MS || 5000));

let disconnectedAt = null;
let lastAlertAt = 0;

function getOwnerJid() {
    const owner = Array.isArray(ID_OWNER) ? ID_OWNER[0] : ID_OWNER;
    const number = String(owner || '').replace(/[^0-9]/g, '');
    return number ? `${number}@s.whatsapp.net` : null;
}

function formatDuration(ms) {
    const totalSeconds = Math.max(0, Math.floor(ms / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    if (hours > 0) return `${hours} jam ${minutes} menit`;
    if (minutes > 0) return `${minutes} menit ${seconds} detik`;
    return `${seconds} detik`;
}

async function notifyOwner(text, { force = false } = {}) {
    if (!ENABLED) return false;

    const now = Date.now();
    if (!force && now - lastAlertAt < ALERT_COOLDOWN_MS) return false;

    const sock = getSocket();
    const jid = getOwnerJid();
    if (!sock || !jid) return false;

    let timer;
    try {
        await Promise.race([
            sock.sendMessage(jid, { text: `🛡️ *[WATCHDOG]*\n${text}` }),
            new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error('timeout mengirim alert')), SEND_TIMEOUT_MS);
            })
        ]);
        lastAlertAt = Date.now();
        return true;
    } catch (error) {
        console.error('[WATCHDOG] Gagal mengirim alert ke owner:', error.message);
        return false;
    } finally {
        clearTimeout(timer);
    }
}

function recordDisconnect() {
    if (!disconnectedAt) disconnectedAt = Date.now();
}

async function handleReconnect() {
    if (!disconnectedAt) return false;
    const downtime = Date.now() - disconnectedAt;
    disconnectedAt = null;

    if (downtime < DOWNTIME_ALERT_MS) return false;
    return notifyOwner(`Koneksi WhatsApp pulih setelah offline ${formatDuration(downtime)}.`, { force: true });
}

async function handleFatal(kind, error) {
    const detail = String(error?.stack || error?.message || error || 'Tanpa detail').slice(0, 1000);
    return notifyOwner(`${kind} terdeteksi. Process akan dimulai ulang.\n\n${detail}`, { force: true });
}

module.exports = {
    notifyOwner,
    recordDisconnect,
    handleReconnect,
    handleFatal,
    formatDuration
};
