// ==========================================
// ANONYMOUS CHAT & CONFESS SERVICE
// ==========================================
const waitingQueue = [];
const activePairs = new Map(); // jid -> partnerJid
const lastConfessSent = new Map(); // senderJid -> timestamp
const confessReplies = new Map(); // targetJid -> senderJid (untuk ,balasconfess)

function startMatch(jid) {
    if (activePairs.has(jid)) {
        return { status: 'ALREADY_PAIRED', partner: activePairs.get(jid) };
    }
    while (waitingQueue.length) {
        const candidate = waitingQueue.shift();
        if (candidate && candidate !== jid && !activePairs.has(candidate)) {
            activePairs.set(jid, candidate);
            activePairs.set(candidate, jid);
            return { status: 'PAIRED', partner: candidate };
        }
    }
    if (!waitingQueue.includes(jid)) waitingQueue.push(jid);
    return { status: 'WAITING' };
}

function stopMatch(jid) {
    const qIdx = waitingQueue.indexOf(jid);
    if (qIdx >= 0) waitingQueue.splice(qIdx, 1);
    const partner = activePairs.get(jid);
    if (!partner) return null;
    activePairs.delete(jid);
    activePairs.delete(partner);
    return partner;
}

function getPartner(jid) {
    return activePairs.get(jid) || null;
}

function normalizePhoneJid(raw) {
    let digits = String(raw || '').replace(/\D/g, '');
    if (digits.startsWith('0')) digits = `62${digits.slice(1)}`;
    else if (digits.startsWith('8')) digits = `62${digits}`;
    if (!/^\d{8,15}$/.test(digits)) return null;
    return `${digits}@s.whatsapp.net`;
}

function recordConfessCooldown(senderJid, cooldownMs = 60000) {
    const last = lastConfessSent.get(senderJid) || 0;
    const remain = cooldownMs - (Date.now() - last);
    if (remain > 0) return Math.ceil(remain / 1000);
    lastConfessSent.set(senderJid, Date.now());
    return 0;
}

function setConfessSender(targetJid, senderJid) {
    confessReplies.set(targetJid, senderJid);
}

function getConfessSender(targetJid) {
    return confessReplies.get(targetJid) || null;
}

module.exports = {
    startMatch,
    stopMatch,
    getPartner,
    normalizePhoneJid,
    recordConfessCooldown,
    setConfessSender,
    getConfessSender
};
