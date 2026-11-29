// ==========================================
// AUTO-BIO SERVICE — Update Bio WhatsApp Bot Otomatis
// ==========================================
let bioTimer = null;
let startedAt = Date.now();

function isAutoBioEnabled() {
    return process.env.AUTO_BIO !== 'false';
}

function formatRuntime(ms) {
    const totalMin = Math.max(0, Math.floor(ms / 60000));
    const days = Math.floor(totalMin / 1440);
    const hours = Math.floor((totalMin % 1440) / 60);
    const mins = totalMin % 60;
    if (days > 0) return `${days}h ${hours}j ${mins}m`;
    if (hours > 0) return `${hours}j ${mins}m`;
    return `${mins}m`;
}

function buildBioText(online = true) {
    if (!online) {
        return process.env.BIO_OFF_TEMPLATE || '🐺 Shiroko Bot | OFFLINE • Sedang maintenance';
    }
    const tpl = process.env.BIO_ON_TEMPLATE || '🐺 Shiroko Bot • ONLINE | Uptime {runtime} | Ketik ,menu';
    return tpl.replace(/\{runtime\}/g, formatRuntime(Date.now() - startedAt));
}

async function updateBio(sock, online = true) {
    if (!isAutoBioEnabled() || !sock || typeof sock.updateProfileStatus !== 'function') return false;
    try {
        await sock.updateProfileStatus(buildBioText(online).slice(0, 139));
        return true;
    } catch (err) {
        console.warn('[AUTO-BIO] Gagal memperbarui bio profil:', err.message);
        return false;
    }
}

function start(sock) {
    stop();
    if (!isAutoBioEnabled()) return;
    startedAt = Date.now();
    updateBio(sock, true).catch(() => {});
    bioTimer = setInterval(() => {
        updateBio(sock, true).catch(() => {});
    }, 5 * 60 * 1000);
    if (typeof bioTimer.unref === 'function') bioTimer.unref();
}

function stop() {
    if (bioTimer) {
        clearInterval(bioTimer);
        bioTimer = null;
    }
}

module.exports = {
    isAutoBioEnabled,
    formatRuntime,
    buildBioText,
    updateBio,
    start,
    stop
};
