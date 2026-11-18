// ==========================================
// PIXIV SERVICE — Login & Auto Refresh Token
// ==========================================
const PixivApi = require('pixiv-api-client');

const pixiv = new PixivApi();
let activeLoginPromise = null;

async function loginPixiv() {
    if (activeLoginPromise) return activeLoginPromise;
    activeLoginPromise = (async () => {
        try {
            if (!process.env.PIXIV_REFRESH_TOKEN) return;
            await pixiv.refreshAccessToken(process.env.PIXIV_REFRESH_TOKEN);
            console.log("✅ Berhasil menembus server Pixiv! Token aktif.");
        } catch (err) {
            console.error("❌ Gagal login Pixiv:", err.message);
        } finally {
            activeLoginPromise = null;
        }
    })();
    return activeLoginPromise;
}

async function ensurePixivAuth() {
    if (pixiv.auth?.access_token) return;
    await loginPixiv();
}

// Login awal saat modul di-require
loginPixiv();

// Refresh token otomatis tiap 1 jam
const refreshTimer = setInterval(loginPixiv, 3600000);
if (refreshTimer.unref) refreshTimer.unref();

module.exports = { pixiv, ensurePixivAuth };
