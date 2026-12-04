// ==========================================
// Patch Baileys 7.0.1 untuk Android Companion Mode (RVO)
// Baileys 7.0.1 sudah membawa Android mode bawaan di validate-connection.js
// (Platform.ANDROID, DeviceProps.PlatformType.ANDROID_PHONE, tanpa webInfo).
// Satu-satunya bagian yang perlu disesuaikan agar requestPairingCode() diterima
// server WhatsApp (mengikuti xhclintohn/Baileys#test getPairingCodePlatform):
//   - companion_platform_id      -> '1' (Chrome)
//   - companion_platform_display -> 'Chrome (Mac OS)'
//     (endpoint pairing code WA hanya menerima OS display Mac OS / Windows / Ubuntu)
//
// Idempoten, menyimpan backup .android.orig, mendukung --revert, tidak melempar fatal error.
// ==========================================
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const BAILEYS_DIR = path.join(ROOT, 'node_modules', '@whiskeysockets', 'baileys');
const LIB_DIR = path.join(BAILEYS_DIR, 'lib');
const VALIDATE_CONN = path.join(LIB_DIR, 'Utils', 'validate-connection.js');
const SOCKET_FILE = path.join(LIB_DIR, 'Socket', 'socket.js');

const MARK = 'SHIROKO-PATCH:ANDROID';
const tag = (id) => `/* ${MARK}:${id} */`;
const BR_ANDROID = "String(browser?.[1] || '').toLowerCase().includes('android')";

function log(msg) {
    console.log(`[baileys-android-patch] ${msg}`);
}

function patchSocketFile(src) {
    let out = src;
    let changed = 0;

    // 1. companion_platform_id: Chrome ('1') saat mode Android
    if (!out.includes(`${MARK}:PAIRID`)) {
        const re = /content:\s*(getCompanionPlatformId\(\s*browser\s*\)|getPlatformId\(\s*browser\[1\]\s*\))/;
        if (re.test(out)) {
            out = out.replace(
                re,
                (_m, origExpr) => `content: ${tag('PAIRID')} (${BR_ANDROID} ? (({ Chrome: '1', Firefox: '2', IE: '3', Opera: '4', Safari: '5', Edge: '6' })[browser[0]] || '1') : ${origExpr})`
            );
            changed++;
        }
    }

    // 2. companion_platform_display: gunakan format valid "Chrome (Mac OS)" saat mode Android
    //    agar endpoint link_code_companion_reg WhatsApp tidak menolak pairing code.
    if (!out.includes(`${MARK}:PAIRDISPLAY`)) {
        const re = /content:\s*`\$\{browser\[1\]\}\s*\(\$\{browser\[0\]\}\)`/;
        if (re.test(out)) {
            out = out.replace(
                re,
                `content: ${tag('PAIRDISPLAY')} (${BR_ANDROID} ? \`\${({ Chrome: 'Chrome', Firefox: 'Firefox', IE: 'IE', Opera: 'Opera', Safari: 'Safari', Edge: 'Edge' })[browser[0]] || 'Chrome'} (Mac OS)\` : \`\${browser[1]} (\${browser[0]})\`)`
            );
            changed++;
        }
    }

    return { out, changed };
}

function revertIfBackedUp(filePath) {
    const backupPath = `${filePath}.android.orig`;
    if (fs.existsSync(backupPath)) {
        fs.copyFileSync(backupPath, filePath);
        fs.unlinkSync(backupPath);
        return 'reverted';
    }
    return 'clean';
}

function applyFilePatch(filePath, patchFn, revert) {
    if (!fs.existsSync(filePath)) return { status: 'missing', changed: 0 };
    const backupPath = `${filePath}.android.orig`;

    if (revert) {
        const st = revertIfBackedUp(filePath);
        return { status: st === 'reverted' ? 'reverted' : 'no-backup', changed: st === 'reverted' ? 1 : 0 };
    }

    const original = fs.readFileSync(filePath, 'utf8');
    const { out, changed } = patchFn(original);
    if (changed > 0) {
        if (!fs.existsSync(backupPath)) {
            fs.writeFileSync(backupPath, original, 'utf8');
        }
        fs.writeFileSync(filePath, out, 'utf8');
        return { status: 'patched', changed };
    }
    return { status: 'already-ok', changed: 0 };
}

function applyBaileysAndroidPatch({ revert = false, silent = false } = {}) {
    if (!fs.existsSync(LIB_DIR)) {
        if (!silent) log('Baileys belum terpasang — patch dilewati.');
        return { ok: false, reason: 'missing-baileys' };
    }

    let version = 'unknown';
    try {
        version = JSON.parse(fs.readFileSync(path.join(BAILEYS_DIR, 'package.json'), 'utf8')).version || 'unknown';
    } catch {}

    // Pastikan validate-connection.js tetap memakai implementasi Android bawaan Baileys 7.0.1
    const vcStatus = revertIfBackedUp(VALIDATE_CONN);
    const sockRes = applyFilePatch(SOCKET_FILE, patchSocketFile, revert);

    if (!silent) {
        if (revert) {
            log(`revert selesai (validate-connection: ${vcStatus}, socket: ${sockRes.status}, Baileys ${version}).`);
        } else {
            log(sockRes.changed > 0
                ? `berhasil menerapkan ${sockRes.changed} patch pairing Android ke Baileys ${version}.`
                : `sudah terpasang / tidak ada perubahan (Baileys ${version}).`);
        }
    }
    return { ok: true, version, validateConnection: { status: vcStatus }, socket: sockRes };
}

if (require.main === module) {
    try {
        applyBaileysAndroidPatch({ revert: process.argv.includes('--revert') });
    } catch (error) {
        log(`dilewati karena error: ${error?.message || error}`);
    }
}

module.exports = {
    applyBaileysAndroidPatch,
    patchSocketFile
};
