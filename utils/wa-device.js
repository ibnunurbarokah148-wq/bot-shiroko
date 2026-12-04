// ==========================================
// WA DEVICE IDENTITY HELPER (Web vs Android Companion Mode)
// Default: 'web' (stabil). Mode 'android' bersifat eksperimental via WA_DEVICE_MODE=android.
// ==========================================
const fs = require('fs');
const path = require('path');

const MARKER_FILENAME = '.wa-device-mode';

function resolveWaDeviceConfig(env = process.env) {
    const rawMode = String(env.WA_DEVICE_MODE || 'web').trim().toLowerCase();
    const mode = rawMode === 'android' ? 'android' : 'web';
    const browserName = String(env.WA_DEVICE_BROWSER || 'Chrome').trim() || 'Chrome';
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
        // Sesi lama sebelum fitur WA_DEVICE_MODE dibuat terdaftar sebagai 'web'
        previousMode = 'web';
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
    inspectSessionDeviceMode,
    recordSessionDeviceMode
};
