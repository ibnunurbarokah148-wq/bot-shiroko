// ==========================================
// WA DEVICE IDENTITY HELPER (Web vs Android Companion Mode)
// Default: 'web' (stabil). Mode 'android' bersifat eksperimental via WA_DEVICE_MODE=android.
// ==========================================
const fs = require('fs');
const path = require('path');

const MARKER_FILENAME = '.wa-device-mode';

function buildWaDeviceConfig(rawModeValue, rawBrowserValue) {
    const rawMode = String(rawModeValue || 'web').trim().toLowerCase();
    const mode = rawMode === 'android' ? 'android' : 'web';
    const browserName = String(rawBrowserValue || 'Chrome').trim() || 'Chrome';
    const browser = mode === 'android'
        ? [browserName, 'Android', '']
        : ['Ubuntu', browserName, '20.0.04'];

    return {
        mode,
        isAndroid: mode === 'android',
        browserName,
        browser
    };
}

function resolveWaDeviceConfig(env = process.env) {
    return buildWaDeviceConfig(env.WA_DEVICE_MODE, env.WA_DEVICE_BROWSER);
}

// Kunci mode Jadibot terpisah dari WA_DEVICE_MODE agar perubahan identitas bot utama
// tidak memaksa sesi Jadibot lama (web) login ulang sebagai Android dan terkena 401.
function resolveJadibotDeviceConfig(env = process.env) {
    return buildWaDeviceConfig(env.WA_JADIBOT_DEVICE_MODE, env.WA_DEVICE_BROWSER);
}

// Identitas login pasca-pairing saat WA_DEVICE_MODE=android (mencegah 401 Connection Failure
// saat reconnect menggunakan endpoint WA Web 2.3000.x setelah pairing sukses).
function resolveWaLoginBrowser(deviceConfig, isLinked, env = process.env) {
    if (!deviceConfig?.isAndroid || !isLinked) {
        return deviceConfig.browser;
    }
    const browserName = deviceConfig.browserName || 'Chrome';
    const loginPlatform = String(env.WA_LOGIN_PLATFORM || 'macos').trim().toLowerCase();
    if (loginPlatform === 'same' || loginPlatform === 'android') {
        return deviceConfig.browser;
    }
    if (loginPlatform === 'web') {
        return ['Ubuntu', browserName, '20.0.04'];
    }
    return ['Mac OS', browserName, '10.15.7'];
}

function inspectSessionDeviceMode(sessionDir, currentMode) {
    const markerPath = path.join(sessionDir, MARKER_FILENAME);
    const credsPath = path.join(sessionDir, 'creds.json');
    const hasExistingSession = fs.existsSync(credsPath);

    let previousMode = null;
    if (fs.existsSync(markerPath)) {
        try {
            previousMode = fs.readFileSync(markerPath, 'utf8').trim().toLowerCase() || null;
        } catch {}
    } else if (hasExistingSession) {
        try {
            const parsed = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
            if (parsed?.registered === false || String(parsed?.platform || '').toLowerCase() === 'android') {
                previousMode = currentMode;
            } else {
                previousMode = 'web';
            }
        } catch {
            // Sesi lama sebelum fitur WA_DEVICE_MODE dibuat terdaftar sebagai 'web'
            previousMode = 'web';
        }
    }

    const mismatch = Boolean(hasExistingSession && previousMode && previousMode !== currentMode);
    return {
        hasExistingSession,
        previousMode,
        currentMode,
        mismatch,
        markerPath
    };
}

function recordSessionDeviceMode(sessionDir, mode) {
    try {
        if (!fs.existsSync(sessionDir)) {
            fs.mkdirSync(sessionDir, { recursive: true });
        }
        fs.writeFileSync(path.join(sessionDir, MARKER_FILENAME), `${mode}\n`, 'utf8');
    } catch {}
}

module.exports = {
    resolveWaDeviceConfig,
    resolveJadibotDeviceConfig,
    resolveWaLoginBrowser,
    inspectSessionDeviceMode,
    recordSessionDeviceMode
};
