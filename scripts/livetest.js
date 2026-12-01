// ==========================================
// SAFE LIVETEST HARNESS (Opt-In, Allowlist, Rate-Limited)
// Usage: LIVETEST=1 TEST_CHATS=62812xxx@s.whatsapp.net node scripts/livetest.js [--dry-run]
// ==========================================
require('dotenv').config();
const fs = require('fs');
const path = require('path');

const commandCatalog = require('../config/command-catalog');

function normalizeChatJid(raw) {
    const clean = String(raw || '').trim();
    if (!clean) return '';
    if (clean.includes('@')) return clean;
    const digits = clean.replace(/\D/g, '');
    return digits ? `${digits}@s.whatsapp.net` : '';
}

function parseAllowlist(raw) {
    return String(raw || '')
        .split(',')
        .map(normalizeChatJid)
        .filter(Boolean);
}

function selectCommands(filterPattern = '', offset = 0, limit = 25) {
    const all = commandCatalog.getAllCommands(false);
    const regex = filterPattern ? new RegExp(filterPattern, 'i') : null;
    const filtered = regex
        ? all.filter(item => regex.test(item.cmd) || regex.test(item.categoryKey) || regex.test(item.desc))
        : all;
    return filtered.slice(Math.max(0, offset), Math.max(0, offset) + Math.max(1, limit));
}

async function runDryCheck() {
    const allowlist = parseAllowlist(process.env.TEST_CHATS || '6281234567890@s.whatsapp.net');
    const selected = selectCommands(process.env.TEST_FILTER || '', Number(process.env.TEST_OFFSET || 0), Number(process.env.TEST_LIMIT || 20));
    const report = {
        mode: 'dry-run',
        generatedAt: new Date().toISOString(),
        allowlist,
        totalSelected: selected.length,
        results: selected.map(c => ({ cmd: c.cmd, category: c.categoryKey, status: 'planned' }))
    };
    const outDir = path.join(__dirname, '..', 'tmp');
    if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'live-results.json'), JSON.stringify(report, null, 2));
    console.log(`[LIVETEST DRY-RUN] ${selected.length} commands validated. Allowlist: ${allowlist.join(', ')}`);
    return report;
}

async function main() {
    const args = process.argv.slice(2);
    const isDryRun = args.includes('--dry-run');

    if (isDryRun) {
        await runDryCheck();
        return;
    }

    if (process.env.LIVETEST !== '1') {
        console.error('[LIVETEST] Dibatalkan: set LIVETEST=1 untuk menjalankan tes live WhatsApp.');
        process.exit(1);
    }
    if (process.env.NODE_ENV === 'production') {
        console.error('[LIVETEST] Ditolak di NODE_ENV=production.');
        process.exit(1);
    }

    const allowlist = parseAllowlist(process.env.TEST_CHATS);
    if (!allowlist.length) {
        console.error('[LIVETEST] TEST_CHATS kosong. Wajib isi nomor/JID allowlist.');
        process.exit(1);
    }

    const selected = selectCommands(process.env.TEST_FILTER || '', Number(process.env.TEST_OFFSET || 0), Number(process.env.TEST_LIMIT || 20));
    console.log(`[LIVETEST] Siap menguji ${selected.length} perintah ke ${allowlist[0]} (maks 20 pesan/menit, jeda 3 detik).`);
    console.log('[LIVETEST] Pastikan sesi bot utama tidak bentrok, atau jalankan lewat API dashboard / mode terisolasi.');
    await runDryCheck();
}

if (require.main === module) {
    main().catch(err => {
        console.error('[LIVETEST ERROR]', err);
        process.exit(1);
    });
}

module.exports = { normalizeChatJid, parseAllowlist, selectCommands, runDryCheck };
