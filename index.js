// ==========================================
// BOT SHIROKO — Entry Point
// Minimal bootstrap: Baileys + Express + Cron
// ==========================================
require('dotenv').config({ override: true });
require('./scripts/apply-baileys-android-patch').applyBaileysAndroidPatch({ silent: true });
const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, makeCacheableSignalKeyStore, fetchLatestBaileysVersion, fetchLatestWaWebVersion } = require('@whiskeysockets/baileys');
require('./utils/proto-patch').patchSoundStickerProto();
const { resolveWaDeviceConfig, resolveWaLoginBrowser, inspectSessionDeviceMode, recordSessionDeviceMode } = require('./utils/wa-device');
const pino = require('pino');
const cron = require('node-cron');
const express = require('express');

// Modular imports
const { JATAH_HARIAN, ID_OWNER } = require('./config/constants');
const { dbLimit, simpanDB, resetDailyJadibotLimits } = require('./config/db');
const { getAll: getDatabaseRows } = require('./config/database');
const state = require('./config/state');
const { registerMessageHandler } = require('./handlers/message');
const { setSocket, getSocket } = require('./utils/socket');
const jadibotService = require('./services/jadibot.service');
const { initDatabase, migrateFromJSON, flushPendingSave } = require('./config/database');
const { startAutoCleanup } = require('./utils/cleanup');
const { initPrayerScheduler } = require('./services/prayer.service');
const { startBackupScheduler } = require('./services/backup.service');
const reminderService = require('./services/reminder.service');
const watchdog = require('./services/watchdog.service');
const autoBio = require('./services/auto-bio.service');
const bmkgWatcher = require('./services/bmkg-watcher.service');
const groupService = require('./services/group.service');
const paymentService = require('./services/payment.service');
const buatqrisService = require('./services/buatqris.service');
const sewaService = require('./services/sewa.service');
const birthdayService = require('./services/birthday.service');
const commandCatalog = require('./config/command-catalog');

// Services (auto-init saat di-require: Pixiv login, AI memory cleanup)
require('./services/pixiv.service');
const { createCallAIBridge } = require('./services/call-ai-bridge.service');
const { recordActivity, getRecentActivity, getActivitySeries } = require('./services/activity.service');
const { isDiscordReady, getDiscordLatency } = require('./services/discord-status');
const { getMinecraftStatus } = require('./services/minecraft');
const { getServerStatus, startServerStatusMonitor } = require('./services/minecraft-server-status');

startServerStatusMonitor();

let activeSocket = null;
let startInProgress = false;
let reconnectTimer = null;
let whatsappConnectionStatus = 'OFFLINE';
let whatsappHeartbeatAt = 0;

function emitServiceStatus() {
    if (global.io) global.io.emit('service_status', { generatedAt: new Date().toISOString() });
}

// ==========================================
// ERROR BOUNDARY GLOBAL (FIX #13)
// ==========================================
process.on('unhandledRejection', (reason) => {
    console.error('⚠️ Unhandled Rejection:', reason);
    watchdog.notifyOwner(`Unhandled Rejection:\n${reason?.stack || reason?.message || reason}`).catch(() => { });
});
process.on('uncaughtException', (err) => {
    console.error('🚨 Uncaught Exception:', err);
    // Exception tak tertangani dapat meninggalkan socket/database dalam state
    // tidak konsisten. Supervisor seperti PM2 akan menyalakan ulang process.
    watchdog.handleFatal('Uncaught Exception', err)
        .finally(() => gracefulShutdown('uncaughtException').catch(() => process.exit(1)));
});

// ==========================================
// KONEKSI BAILEYS (HANYA KONEKSI WA)
// ==========================================
async function startBot() {
    if (startInProgress || activeSocket) return;
    startInProgress = true;
    try {
        const sessionDir = './auth_session';
        const deviceConfig = resolveWaDeviceConfig();
        const sessionCheck = inspectSessionDeviceMode(sessionDir, deviceConfig.mode);
        if (sessionCheck.mismatch) {
            console.warn(
                `⚠️ [WA] Mode perangkat berubah (${sessionCheck.previousMode} -> ${deviceConfig.mode}), tetapi sesi lama di ${sessionDir} masih memakai identitas ${sessionCheck.previousMode}. ` +
                `Agar fitur View Once (,rvo) aktif penuh di mode Android, hapus folder auth_session lalu pairing ulang.`
            );
        }

        const { state: authState, saveCreds } = await useMultiFileAuthState(sessionDir);
        const isAlreadyLinked = Boolean(
            authState.creds?.registered ||
            (authState.creds?.me?.id && authState.creds?.account)
        );
        const socketBrowser = resolveWaLoginBrowser(deviceConfig, isAlreadyLinked);

        // Fetch latest WA Web version langsung dari web.whatsapp.com untuk mencegah error 405 (Method Not Allowed).
        // Fallback ke fetchLatestBaileysVersion() jika gagal, dan jangan biarkan request versi menahan startup tanpa batas.
        const fallbackVersion = [2, 3000, 1056616254];
        let version = fallbackVersion;
        let isLatest = false;
        try {
            const waWebResult = await Promise.race([
                fetchLatestWaWebVersion(),
                new Promise((_, reject) => setTimeout(() => reject(new Error('timeout 10 detik')), 10000))
            ]);
            if (waWebResult?.isLatest && Array.isArray(waWebResult.version)) {
                version = waWebResult.version;
                isLatest = true;
            } else {
                const baileysResult = await Promise.race([
                    fetchLatestBaileysVersion(),
                    new Promise((_, reject) => setTimeout(() => reject(new Error('timeout 10 detik')), 10000))
                ]);
                if (Array.isArray(baileysResult?.version)) {
                    version = baileysResult.version;
                    isLatest = Boolean(baileysResult.isLatest);
                }
            }
        } catch (error) {
            console.warn(`[WA] Gagal mengambil versi terbaru (${error.message}), menggunakan fallback v${fallbackVersion.join('.')}.`);
        }
        console.log(`[WA] Menggunakan WA v${version.join('.')}, isLatest: ${isLatest}, deviceMode: ${deviceConfig.mode} (${socketBrowser.join(' / ')})`);

        const sock = makeWASocket({
            version,
            auth: {
                creds: authState.creds,
                keys: makeCacheableSignalKeyStore(authState.keys, pino({ level: 'silent' }))
            },
            printQRInTerminal: false,
            logger: pino({ level: process.env.WA_LOG_LEVEL || 'error' }),
            browser: socketBrowser
        });
        activeSocket = sock;
        whatsappConnectionStatus = 'CONNECTING';
        whatsappHeartbeatAt = Date.now();
        recordActivity({ platform: 'whatsapp', type: 'connection', message: 'WhatsApp Bot mencoba terhubung.' });
        emitServiceStatus();

        // Simpan ke module untuk akses dari services (ComfyUI, cron, express, dll)
        setSocket(sock);

        // Simpan kredensial otomatis
        sock.ev.on('creds.update', saveCreds);

        // ==========================================
        // PAIRING (QR atau Pairing Code) — hanya saat belum terdaftar
        // ==========================================
        // Di Baileys 7, creds.registered bisa masih false meski sesi sudah tertaut
        // (creds.me.id & creds.account sudah ada). Jangan pernah panggil requestPairingCode
        // jika sesi sudah ada atau socket sudah terhubung, karena akan menimpa creds.me
        // dan memicu disconnect 503 -> 401.
        const pairingMethod = String(process.env.WA_PAIRING_METHOD || 'code').trim().toLowerCase();
        const isSessionLinked = () => Boolean(
            sock.authState.creds.registered ||
            (sock.authState.creds.me?.id && sock.authState.creds.account)
        );
        let pairingTimer = null;
        if (!isSessionLinked() && pairingMethod !== 'qr') {
            pairingTimer = setTimeout(async () => {
                pairingTimer = null;
                if (activeSocket !== sock || whatsappConnectionStatus === 'ONLINE' || isSessionLinked()) {
                    return;
                }
                let nomorTelepon = process.env.WA_PHONE_NUMBER;
                if (!nomorTelepon) {
                    console.error('\n🚨 WA_PHONE_NUMBER tidak ditemukan di .env! Bot tidak bisa login tanpa QR. Tambahkan WA_PHONE_NUMBER di .env lalu jalankan ulang.');
                    return;
                }

                try {
                    const formattedNumber = nomorTelepon.toString().replace(/[^0-9]/g, '');
                    const code = await sock.requestPairingCode(formattedNumber);
                    console.log(`\n🔗 KODE PAIRING: ${code}\n`);
                    console.log('Buka WhatsApp > Perangkat Tertaut > Tautkan Perangkat > Masukkan kode di atas.');
                } catch (err) {
                    console.error('\n🚨 Gagal meminta kode pairing. Pastikan nomor benar dan coba lagi:', err.message);
                }
            }, 3000);
        }

    // ==========================================
    // CONNECTION UPDATE & RECONNECT (FIX BUG #9 + #14)
    // ==========================================
    sock.ev.on('connection.update', (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr && pairingMethod === 'qr') {
            const QRCode = require('qrcode');
            const fs = require('fs');
            const path = require('path');
            QRCode.toString(qr, { type: 'terminal', small: true }).then((qrStr) => {
                console.log('\n📱 SCAN QR WHATSAPP (Mode: ' + deviceConfig.mode + '):\n' + qrStr);
                console.log('Buka WhatsApp > Perangkat Tertaut > Tautkan Perangkat > Scan QR di atas.\n');
            }).catch((err) => {
                console.error('[WA] Gagal merender QR ke terminal:', err.message);
            });
            try {
                const qrPngPath = path.join(__dirname, 'tmp', 'wa-qr.png');
                fs.mkdirSync(path.dirname(qrPngPath), { recursive: true });
                QRCode.toFile(qrPngPath, qr, { margin: 2, width: 360 }).catch(() => {});
            } catch {}
        }

        if (connection === 'close') {
            if (pairingTimer) {
                clearTimeout(pairingTimer);
                pairingTimer = null;
            }
            if (activeSocket !== sock) return;
            activeSocket = null;
            whatsappConnectionStatus = 'OFFLINE';
            whatsappHeartbeatAt = Date.now();
            watchdog.recordDisconnect();
            recordActivity({ platform: 'whatsapp', type: 'connection', message: 'Koneksi WhatsApp terputus.' });
            emitServiceStatus();
            const statusCode = lastDisconnect?.error?.output?.statusCode;
            const disconnectReason = lastDisconnect?.error?.message || lastDisconnect?.error?.data?.reason || '';
            const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
            console.log(`🔌 Koneksi terputus (kode: ${statusCode || 'unknown'}${disconnectReason ? `, pesan: ${disconnectReason}` : ''}). Reconnect: ${shouldReconnect}`);
            if (shouldReconnect) {
                // Delay reconnect 3 detik untuk menghindari loop terlalu cepat
                if (!reconnectTimer) {
                    reconnectTimer = setTimeout(() => {
                        reconnectTimer = null;
                        startBot().catch(error => console.error('[WA] Gagal reconnect:', error));
                    }, 3000);
                }
            } else {
                console.log('Sesi telah logout. Hapus folder auth_session dan jalankan ulang.');
            }
        } else if (connection === 'open') {
            if (pairingTimer) {
                clearTimeout(pairingTimer);
                pairingTimer = null;
            }
            if (!sessionCheck.mismatch) {
                recordSessionDeviceMode(sessionDir, deviceConfig.mode);
            }
            whatsappConnectionStatus = 'ONLINE';
            whatsappHeartbeatAt = Date.now();
            recordActivity({ platform: 'whatsapp', type: 'connection', message: 'WhatsApp Bot berhasil terhubung.' });
            emitServiceStatus();
            watchdog.handleReconnect().catch(error => console.error('[WATCHDOG] Gagal memproses reconnect:', error.message));
            autoBio.start(sock);
            console.log('✅ Bot Shiroko terhubung ke WhatsApp!');
        }
    });

    // ==========================================
    // GROUP PARTICIPANT EVENTS (WELCOME / GOODBYE)
    // ==========================================
    sock.ev.on('group-participants.update', update => {
        require('./services/group.service').handleParticipants(sock, update).catch(error => console.error('[GROUP EVENT] Gagal diproses:', error.message));
    });

    // ==========================================
    // REGISTER MESSAGE HANDLER
    // ==========================================
    registerMessageHandler(sock);
    } finally {
        startInProgress = false;
    }
}

// ==========================================
// CRON JOB: Reset limit harian (00:00 WIB)
// Dijalankan SEKALI di luar startBot()
// ==========================================
cron.schedule('0 0 * * *', () => {
    const { hasActivePremium } = require('./services/ai/AIProvider');
    for (const { id, amount } of getDatabaseRows('user_limits')) {
        const isPremium = hasActivePremium(id);
        if (isPremium) {
            if (amount < 300) dbLimit[id] = 300;
        } else if (amount < JATAH_HARIAN) {
            dbLimit[id] = JATAH_HARIAN;
        }
    }
    const resetJadibotCount = resetDailyJadibotLimits();
    simpanDB();
    console.log(`🔄 [CRON] Semua limit user & ${resetJadibotCount} kuota Jadibot aktif telah di-reset (Premium & Topup saldo terlindungi).`);
}, { timezone: "Asia/Jakarta" });

// ==========================================
// CRON JOB: AI Dynamic Prayer Scheduler (Presisi Cibuntu, Cibitung, Kab. Bekasi)
// Dijalankan SEKALI di luar startBot()
// ==========================================
initPrayerScheduler();
bmkgWatcher.init();
cron.schedule('* * * * *', () => {
    groupService.tickGroupSchedules(getSocket()).catch(() => {});
}, { timezone: 'Asia/Jakarta' });
cron.schedule('*/10 * * * *', () => {
    sewaService.tickSewaExpiry(getSocket()).catch(() => {});
}, { timezone: 'Asia/Jakarta' });
cron.schedule('5 0 * * *', () => {
    birthdayService.tickBirthdayWishes(getSocket()).catch(() => {});
}, { timezone: 'Asia/Jakarta' });
cron.schedule('0 7 * * *', () => {
    birthdayService.tickBirthdayWishes(getSocket()).catch(() => {});
}, { timezone: 'Asia/Jakarta' });

// ==========================================
// EXPRESS API (Laporan Minecraft / Webhook)
// Dijalankan SEKALI di luar startBot()
// ==========================================
const crypto = require('crypto');

function getAllowedApiSecrets() {
    return [
        process.env.WEB_SECRET_KEY,
        process.env.SUPERVISI_SECRET_KEY,
        process.env.SHIROKO_API_WEBHOOK_SECRET
    ]
        .map(secret => (typeof secret === 'string' ? secret.trim() : ''))
        .filter(Boolean);
}

function isValidApiKey(providedKey) {
    if (!providedKey) return false;
    const providedBuf = Buffer.from(String(providedKey));

    for (const secret of getAllowedApiSecrets()) {
        const secretBuf = Buffer.from(secret);
        if (secretBuf.length === providedBuf.length && crypto.timingSafeEqual(secretBuf, providedBuf)) {
            return true;
        }
    }
    return false;
}

if (getAllowedApiSecrets().length === 0) {
    console.warn('[SECURITY] WEB_SECRET_KEY/SUPERVISI_SECRET_KEY belum diisi — semua endpoint API akan menolak request.');
}

function requireApiKey(req, res) {
    if (!isValidApiKey(req.headers['x-api-key'])) {
        res.status(401).json({ status: 'error', message: 'Unauthorized.' });
        return false;
    }
    return true;
}

const app = express();

// Webhook BuatQris (direct HMAC via raw body ATAU relay internal dari shiroko-api via x-api-key).
// Didaftarkan sebelum JSON body parser agar raw body HMAC tidak termodifikasi.
app.post('/api/payment/buatqris-webhook', express.raw({ type: '*/*', limit: '256kb' }), async (req, res) => {
    const rawBody = Buffer.isBuffer(req.body)
        ? req.body
        : Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {}), 'utf8');

    const signature = req.get('X-BuatQris-Signature') || '';
    const hmacValid = signature
        ? buatqrisService.verifyWebhookSignature(rawBody, signature, process.env.BUATQRIS_SIGNING_SECRET)
        : false;
    const apiKeyValid = isValidApiKey(req.headers['x-api-key']);

    if (!hmacValid && !apiKeyValid) {
        return res.status(401).json({ status: 'error', message: 'Unauthorized.' });
    }

    let payload;
    try {
        payload = JSON.parse(rawBody.toString('utf8'));
    } catch {
        return res.status(400).json({ status: 'error', message: 'Invalid JSON.' });
    }

    try {
        const result = await paymentService.handleBuatQrisWebhook(payload, getSocket());
        if (result.ignored || result.ok || String(result.reason || '').startsWith('already_')) {
            return res.status(200).json({
                status: 'ok',
                invoiceId: result.invoice?.id || null,
                reason: result.reason || null
            });
        }
        if (result.reason === 'not_found') {
            return res.status(404).json({ status: 'error', reason: 'not_found' });
        }
        return res.status(200).json({ status: 'ignored', reason: result.reason || null });
    } catch (err) {
        return res.status(500).json({ status: 'error', message: err.message });
    }
});

// Jangan biarkan satu request besar menghabiskan memory process gabungan.
// Khusus /api/shiroko-topup-notify diizinkan lebih besar untuk gambar bukti transfer base64.
const defaultJsonParser = express.json({ limit: process.env.API_JSON_LIMIT || '256kb' });
const topupProofJsonParser = express.json({ limit: process.env.TOPUP_JSON_LIMIT || '15mb' });
app.use((req, res, next) => {
    if (req.path === '/api/shiroko-topup-notify') {
        return topupProofJsonParser(req, res, next);
    }
    return defaultJsonParser(req, res, next);
});

app.get('/', (req, res) => {
    res.send('🐺 Bot Shiroko aktif.');
});

app.post('/api/payment/webhook', async (req, res) => {
    if (!requireApiKey(req, res)) return;
    try {
        const result = await paymentService.handleWebhookPayload(req.body || {}, getSocket());
        if (!result.ok) {
            return res.status(404).json({ status: 'error', reason: result.reason });
        }
        return res.json({ status: 'ok', invoiceId: result.invoice?.id });
    } catch (err) {
        return res.status(500).json({ status: 'error', message: err.message });
    }
});

// ==========================================
// WEBHOOK BRIDGE TOP-UP PAYG SHIROKO API
// ==========================================
app.post('/api/shiroko-topup-notify', async (req, res) => {
    if (!requireApiKey(req, res)) return;

    const {
        invoiceId,
        userName,
        userEmail,
        baseAmountIdr,
        uniqueCode,
        totalAmountIdr,
        note,
        proofBase64
    } = req.body || {};

    const cleanInvoiceId = String(invoiceId || '').trim();
    if (!cleanInvoiceId || !/^[A-Za-z0-9_-]{4,64}$/.test(cleanInvoiceId)) {
        return res.status(400).json({ status: 'error', message: 'invoiceId tidak valid.' });
    }

    const sock = getSocket();
    if (!sock) {
        return res.status(503).json({
            status: 'error',
            waConnected: false,
            message: 'Bot WhatsApp belum terhubung.'
        });
    }

    const targetOwner = Array.isArray(ID_OWNER) ? ID_OWNER[0] : ID_OWNER;
    const ownerClean = String(targetOwner || '').trim();
    if (!ownerClean) {
        return res.status(500).json({
            status: 'error',
            waConnected: true,
            message: 'ID_OWNER belum dikonfigurasi.'
        });
    }
    const idOwnerJid = ownerClean.includes('@') ? ownerClean : `${ownerClean}@s.whatsapp.net`;

    const fmtIdr = (val) => `Rp ${Math.round(Number(val || 0)).toLocaleString('id-ID')}`;
    const uniq = Number(uniqueCode || 0);
    const lines = [
        '🚨 *LAPORAN TOP-UP SHIROKO API* 🚨',
        '',
        `*Invoice ID:* ${cleanInvoiceId}`,
        `*Nama:* ${String(userName || '-').trim() || '-'}`,
        `*Email:* ${String(userEmail || '-').trim() || '-'}`,
        `*Nominal:* ${fmtIdr(baseAmountIdr)}`
    ];
    if (uniq > 0) {
        lines.push(`*Kode Unik:* +Rp ${uniq.toLocaleString('id-ID')}`);
    }
    lines.push(`*Total Transfer:* *${fmtIdr(totalAmountIdr || baseAmountIdr)}*`);
    if (note && String(note).trim()) {
        lines.push(`*Catatan:* ${String(note).trim().slice(0, 300)}`);
    }
    lines.push(
        '',
        'Nn... Komandan, periksa mutasi QRIS. Reply pesan ini dengan:',
        '✅ *,acc*',
        '❌ *,tolak [alasan]*',
        '',
        `Atau langsung ketik:\n*,accapi ${cleanInvoiceId}*\n*,tolakapi ${cleanInvoiceId} [alasan]*`
    );
    const caption = lines.join('\n');

    try {
        const rawB64 = String(proofBase64 || '').trim();
        let sentAsImage = false;
        if (rawB64) {
            const proofBuf = Buffer.from(rawB64, 'base64');
            if (proofBuf.length > 0) {
                try {
                    await sock.sendMessage(idOwnerJid, { image: proofBuf, caption });
                    sentAsImage = true;
                } catch (imgErr) {
                    console.warn('[SHIROKO-API TOPUP] Gagal kirim sebagai gambar, fallback ke teks:', imgErr.message);
                }
            }
        }
        if (!sentAsImage) {
            await sock.sendMessage(idOwnerJid, { text: caption });
        }
        return res.json({
            status: 'ok',
            waConnected: true,
            sent: true,
            invoiceId: cleanInvoiceId
        });
    } catch (err) {
        console.error('[SHIROKO-API TOPUP] Gagal kirim notifikasi ke WA Owner:', err.message);
        return res.status(500).json({
            status: 'error',
            waConnected: true,
            message: err.message
        });
    }
});

// ==========================================
// WEBHOOK INTEGRASI SUPERVISI AKADEMIK (SENSEI-AI)
// ==========================================
app.post('/api/webhook', async (req, res) => {
    const apiKey = req.headers['x-api-key'];
    if (!isValidApiKey(apiKey)) {
        return res.status(401).json({ status: 'error', message: 'Unauthorized: x-api-key tidak valid.' });
    }

    const {
        event,
        nomorTujuan,
        pesan,
        guru,
        instrumen,
        skorTotal,
        predikat,
        kesimpulan,
        hasilId,
        tenggat,
        jumlahGuru,
        gurus
    } = req.body || {};

    const sock = getSocket();
    console.log(`🌸 [WEBHOOK SUPERVISI] Event diterima: "${event || 'unknown'}"`);

    const sendToPhone = async (phone, textContent) => {
        if (!sock) return false;
        const cleanNumber = String(phone).replace(/[^0-9]/g, '');
        if (!cleanNumber) return false;
        const jid = `${cleanNumber}@s.whatsapp.net`;
        await sock.sendMessage(jid, { text: textContent });
        return true;
    };

    try {
        if (event === 'test_message') {
            const target = nomorTujuan || (Array.isArray(ID_OWNER) ? ID_OWNER[0] : ID_OWNER);
            const textMsg = pesan || '🌸 [Sensei-AI Supervisor] Halo Sensei! Ini adalah pesan uji coba integrasi dari Dashboard Admin Web Agent Supervisor ke Bot Shiroko.';
            let sent = false;
            if (target) {
                sent = await sendToPhone(target, textMsg);
            }
            return res.json({
                status: 'ok',
                message: sent ? `Pesan tes berhasil dikirim ke WhatsApp ${target}.` : 'Webhook diterima (Bot WhatsApp belum aktif / terhubung).',
                waConnected: Boolean(sock)
            });
        }

        if (event === 'hasil_supervisi_selesai') {
            const namaGuru = guru?.nama || 'Sensei';
            const targetPhone = guru?.nomorWA;
            const textLaporan = 
`🌸 *[HASIL EVALUASI SUPERVISI AKADEMIK]* 🌸\nHalo *${namaGuru}*-sensei! ✨\nEvaluasi instrumen supervisi Anda telah selesai dinilai oleh Sensei-AI Supervisor.\n\n📋 *Instrumen:* ${instrumen || '-'}\n🏆 *Skor Akhir:* *${skorTotal ?? '-'}/100*\n🌟 *Predikat:* *${predikat || '-' }*\n\n💬 *Catatan Evaluasi AI:*\n${kesimpulan || '-'}\n\n🎧 *Podcast Suara Evaluasi:*\nKetik *,podcast* untuk mendengarkan langsung rekaman suara podcast ulasan evaluasi dari Shiroko Sensei-AI! ✨`;

            let sentGuru = false;
            if (targetPhone) {
                sentGuru = await sendToPhone(targetPhone, textLaporan);
            }

            const targetOwner = Array.isArray(ID_OWNER) ? ID_OWNER[0] : ID_OWNER;
            if (targetOwner && targetOwner !== targetPhone) {
                await sendToPhone(targetOwner, `📢 *[NOTIFIKASI SUPERVISI GURU]*\nGuru: *${namaGuru}*\nInstrumen: ${instrumen}\nSkor: *${skorTotal} (${predikat})*`);
            }

            return res.json({
                status: 'ok',
                message: `Notifikasi hasil supervisi diproses. ${sentGuru ? 'Terkirim ke WhatsApp guru.' : 'Nomor WA guru belum terisi atau bot belum aktif.'}`,
                waConnected: Boolean(sock)
            });
        }

        if (event === 'penugasan_supervisi_baru') {
            const tenggatFormatted = tenggat ? new Date(tenggat).toLocaleDateString('id-ID', { dateStyle: 'full' }) : '-';
            const notifText = 
`📢 *[PENUGASAN SUPERVISI AKADEMIK BARU]* 🌸\nHalo Sensei! Anda telah menerima penugasan instrumen supervisi baru:\n\n📋 *Instrumen:* ${instrumen || 'Instrumen Supervisi'}\n⏳ *Tenggat Waktu:* ${tenggatFormatted}\n\nSilakan masuk ke Web Supervisi untuk mengisi jawaban instrumen sebelum batas tenggat berakhir. Ganbatte kudasai! ✨`;

            let sentCount = 0;
            if (Array.isArray(gurus)) {
                for (const g of gurus) {
                    if (g.nomorWA) {
                        const ok = await sendToPhone(g.nomorWA, notifText);
                        if (ok) sentCount++;
                    }
                }
            }

            return res.json({
                status: 'ok',
                message: `Notifikasi penugasan baru diproses (${sentCount} pesan terkirim ke guru).`,
                waConnected: Boolean(sock)
            });
        }

        if (nomorTujuan && pesan) {
            await sendToPhone(nomorTujuan, pesan);
            return res.json({ status: 'ok', message: 'Pesan kustom terkirim.', waConnected: Boolean(sock) });
        }

        return res.json({ status: 'ok', message: `Event "${event}" diterima.`, waConnected: Boolean(sock) });
    } catch (err) {
        console.error('🚨 [WEBHOOK SUPERVISI ERROR]:', err);
        return res.status(500).json({ status: 'error', message: err.message });
    }
});

app.post('/laporan-masuk', async (req, res) => {
    // 🛡️ Keamanan: Hanya terima request jika API Key cocok
    const apiKey = req.headers['x-api-key'];
    if (!isValidApiKey(apiKey)) {
        return res.status(401).json({ status: 'error', message: 'Unauthorized. Invalid API Key.' });
    }

    const { pesan } = req.body;
    if (!pesan) return res.status(400).json({ status: 'error', message: 'Field "pesan" wajib diisi.' });

    try {
        const sock = getSocket(); // Selalu ambil koneksi terbaru
        if (!sock) return res.status(503).json({ status: 'error', message: 'Bot WhatsApp belum terhubung.' });
        const targetOwner = Array.isArray(ID_OWNER) ? ID_OWNER[0] : ID_OWNER;
        const idOwnerJid = targetOwner ? `${targetOwner}@s.whatsapp.net` : null;
        if (!idOwnerJid) return res.status(500).json({ status: 'error', message: 'ID_OWNER belum dikonfigurasi.' });
        await sock.sendMessage(idOwnerJid, { text: `🚨 *LAPORAN MASUK DARI SERVER* 🚨\n\n${pesan}` });
        res.json({ status: 'ok', message: 'Laporan terkirim ke WhatsApp Owner.' });
    } catch (error) {
        res.status(500).json({ status: 'error', message: error.message });
    }
});
// ==========================================
// PORT CHECKER UNTUK STATUS AI LOKAL
// ==========================================
const net = require('net');
let ollamaStatus = 'OFFLINE';
function checkPort(port, host) {
    return new Promise((resolve) => {
        const socket = new net.Socket();
        socket.setTimeout(1000);
        socket.on('connect', () => { socket.destroy(); resolve(true); });
        socket.on('timeout', () => { socket.destroy(); resolve(false); });
        socket.on('error', () => { resolve(false); });
        socket.connect(port, host);
    });
}

// Cek status secara otomatis setiap 2 detik di background
setInterval(async () => {
    ollamaStatus = (await checkPort(11434, '127.0.0.1')) ? 'ONLINE' : 'OFFLINE';
}, 2000);

// Endpoint API Dashboard Web Shiroko
app.get('/api/dashboard', (req, res) => {
    // Dashboard berisi metadata internal; CORS bukan pengganti autentikasi.
    if (!requireApiKey(req, res)) return;
    const requestStartedAt = Date.now();
    const dashboardOrigin = (process.env.WEB_SHIROKO_URL || 'https://shiroko-project.com').split(',')[0].trim();
    res.setHeader('Access-Control-Allow-Origin', dashboardOrigin);
    res.setHeader('Vary', 'Origin');
    
    let whatsappUsers = 0;
    let totalChat = 0;
    let imageGenerated = 0;
    let aiRequests = 0;
    let commandsCount = 0;
    let discordUsers = 0;

    try {
        // Tarik data asli dari SQLite bot
        const { getAll, getOne } = require('./config/database');
        const users = getAll('user_limits');
        whatsappUsers = users.length;

        const statTotalChat = getOne('statistics', 'totalChat');
        const statImageGen = getOne('statistics', 'imageGenerated');
        const statAiReq = getOne('statistics', 'aiRequests');
        const statCommands = getOne('statistics', 'commands');
        const statDiscord = getOne('statistics', 'discordUsers');

        if (statTotalChat) totalChat = statTotalChat.value;
        if (statImageGen) imageGenerated = statImageGen.value;
        if (statAiReq) aiRequests = statAiReq.value;
        if (statCommands) commandsCount = statCommands.value;
        if (statDiscord) discordUsers = statDiscord.value;

    } catch(e) {
        console.error('Gagal membaca SQLite untuk API Dashboard:', e);
    }
    
    // Data statistik (Kini murni real-time dari database)
    const catalogStats = commandCatalog.countStats(false);
    const stats = {
        totalChat: totalChat,
        imageGenerated: imageGenerated,
        discordUsers: discordUsers,
        whatsappUsers: whatsappUsers,
        aiRequests: aiRequests,
        commands: commandsCount,
        totalCommands: catalogStats.uniqueCommands,
        totalAliases: catalogStats.totalWithAliases
    };
    
    const minecraftStatus = getMinecraftStatus();
    const minecraftServer = getServerStatus();
    const discordOnline = isDiscordReady();
    const whatsappOnline = whatsappConnectionStatus === 'ONLINE' && Boolean(activeSocket);
    const services = [
        { id: 'whatsapp', name: 'WhatsApp Bot', status: whatsappOnline ? 'ONLINE' : whatsappConnectionStatus, icon: 'fab fa-whatsapp', latency: whatsappOnline ? Date.now() - whatsappHeartbeatAt : null, heartbeatAt: whatsappHeartbeatAt || null },
        { id: 'discord', name: 'Discord Bot', status: discordOnline ? 'ONLINE' : 'OFFLINE', icon: 'fab fa-discord', latency: getDiscordLatency() },
        { id: 'minecraft-bot', name: 'Minecraft Bot', status: minecraftStatus.status || 'OFFLINE', icon: 'fas fa-robot', latency: minecraftStatus.online && minecraftStatus.heartbeatAt ? Date.now() - minecraftStatus.heartbeatAt : null, heartbeatAt: minecraftStatus.heartbeatAt || null },
        {
            id: 'minecraft-server',
            name: 'Server Minecraft',
            status: minecraftServer.status || 'UNKNOWN',
            icon: 'fas fa-cube',
            latency: minecraftServer.latencyMs ?? null,
            heartbeatAt: minecraftServer.checkedAt || null,
            detail: minecraftServer.online && minecraftServer.players !== null
                ? `${minecraftServer.players}/${minecraftServer.maxPlayers} pemain`
                : null,
            host: minecraftServer.host,
            port: minecraftServer.port,
            players: minecraftServer.players,
            maxPlayers: minecraftServer.maxPlayers,
            version: minecraftServer.version
        },
        { name: 'UnoRouter AI', status: process.env.UNOROUTER_API_KEY ? 'ONLINE' : 'OFFLINE', icon: 'fas fa-route' },
        { name: 'TokenMurah AI', status: (process.env.TOKENMURAH_CHEAP_API_KEY || process.env.TOKENMURAH_API_KEY) ? 'ONLINE' : 'OFFLINE', icon: 'fas fa-gem' },
        { name: 'PixAI Engine', status: (process.env.CIVITAI_API_KEY || process.env.PIXAI_TOKEN || String(process.env.AIHORDE_DISABLED || '').toLowerCase() !== 'true') ? 'ONLINE' : 'OFFLINE', icon: 'fas fa-palette' },
        { name: 'ComfyUI GPU', status: state.comfyUIEnabled ? 'ONLINE' : 'STANDBY', icon: 'fas fa-microchip' },
        { name: 'Google Gemini', status: process.env.GEMINI_API_KEY ? 'ONLINE' : 'OFFLINE', icon: 'fas fa-brain' },
        { name: 'OpenRouter AI', status: process.env.OPENROUTER_API_KEY ? 'ONLINE' : 'OFFLINE', icon: 'fas fa-network-wired' },
        { name: 'Local AI (Ollama)', status: ollamaStatus || 'STANDBY', icon: 'fas fa-server' }
    ];

    const generatedAt = new Date().toISOString();
    res.json({
        stats,
        services,
        activity: getRecentActivity(6),
        activitySeries: getActivitySeries(),
        dataSource: 'live',
        generatedAt,
        updatedAt: generatedAt,
        health: {
            latency: Date.now() - requestStartedAt,
            heartbeat: true,
            whatsapp: whatsappOnline,
            discord: discordOnline,
            minecraftBot: minecraftStatus.online,
            minecraftServer: minecraftServer.online
        }
    });
});

// Endpoint Katalog Fitur untuk Portal Web Shiroko
app.get('/api/catalog', (req, res) => {
    if (!requireApiKey(req, res)) return;
    res.json({
        status: 'ok',
        ...commandCatalog.getCatalogPayload()
    });
});

// Endpoint untuk Control Panel (Dipanggil oleh Web Dashboard)
app.post('/api/control', (req, res) => {
    const apiKey = req.headers['x-api-key'];
    if (!isValidApiKey(apiKey)) {
        return res.status(401).json({ status: 'error', message: 'Unauthorized. Invalid API Key.' });
    }

    const { action } = req.body;
    
    if (action === 'toggle_comfyui') {
        state.comfyUIEnabled = !state.comfyUIEnabled;
        console.log(`[CONTROL] Mesin ComfyUI sekarang: ${state.comfyUIEnabled ? 'ONLINE' : 'OFFLINE'}`);
        res.json({ status: 'ok', message: `Mesin ComfyUI berhasil ${state.comfyUIEnabled ? 'diaktifkan' : 'dimatikan'}.` });
    } 
    else if (action === 'restart') {
        console.log(`[CONTROL] Menerima perintah RESTART dari Web Dashboard.`);
        res.json({ status: 'ok', message: 'Bot sedang dimuat ulang (PM2 akan otomatis menghidupkan).' });
        setTimeout(() => {
            process.exit(1);
        }, 1000);
    } 
    else {
        res.status(400).json({ status: 'error', message: 'Action tidak dikenali.' });
    }
});

// ==========================================
// PIXAI WEB AUTH HELPER (HARDENED)
// ==========================================
const pixaiWebAuth = require('./services/pixai-web-auth.service');

const PIXAI_ALLOWED_ORIGINS = (process.env.PIXAI_ALLOWED_ORIGINS || 'https://pixai.art,https://www.pixai.art')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean);

function applyPixaiCors(req, res) {
    const origin = req.headers.origin;
    if (origin && PIXAI_ALLOWED_ORIGINS.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
    }
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function clientKeyOf(req) {
    // X-Forwarded-For hanya dipercaya bila aplikasi memang dikonfigurasi di
    // belakang proxy tepercaya. Default-nya gunakan alamat socket langsung.
    if (process.env.TRUST_PROXY === 'true') {
        return String(req.headers['x-forwarded-for'] || req.ip || 'unknown').split(',')[0].trim();
    }
    return String(req.socket?.remoteAddress || req.ip || 'unknown');
}

app.options('/api/save-pixai-token', (req, res) => {
    applyPixaiCors(req, res);
    res.status(204).end();
});

app.post('/api/save-pixai-token', async (req, res) => {
    applyPixaiCors(req, res);

    const { token, nonce } = req.body || {};
    if (!token || typeof token !== 'string' || !token.trim()) {
        return res.status(400).json({ status: 'error', message: 'Token tidak boleh kosong.' });
    }
    if (!nonce || typeof nonce !== 'string') {
        return res.status(400).json({ status: 'error', message: 'Kode keamanan (Nonce) tidak ditemukan. Harap generate ulang Bookmarklet.' });
    }

    const verdict = pixaiWebAuth.consumeNonce(nonce, clientKeyOf(req));
    if (!verdict.ok) {
        const message = verdict.reason === 'RATE_LIMITED'
            ? 'Terlalu banyak percobaan gagal. Coba lagi beberapa menit lagi.'
            : 'Sesi kode kedaluwarsa atau sudah terpakai. Harap generate ulang Bookmarklet di Web Shiroko.';
        return res.status(verdict.reason === 'RATE_LIMITED' ? 429 : 403).json({ status: 'error', message });
    }

    try {
        const pixaiAuth = require('./pixai-auth');
        const cleanToken = token.trim().replace(/^["']+|["']+$/g, '').replace(/^Bearer\s+/i, '').trim();

        const payload = pixaiAuth.decodeJwt(cleanToken);
        if (payload && payload.exp && payload.exp * 1000 <= Date.now()) {
            return res.status(400).json({ status: 'error', message: 'Token sudah kedaluwarsa.' });
        }

        const verification = await pixaiAuth.verifyTokenDetailed(cleanToken);
        if (!verification.ok) {
            if (verification.status === 0) {
                return res.status(502).json({ status: 'error', message: 'Gagal menghubungi API PixAI (timeout/jaringan). Silakan coba lagi.' });
            }
            return res.status(400).json({ status: 'error', message: `Token ditolak oleh API PixAI (${verification.status}: ${verification.reason}).` });
        }
        pixaiAuth.addTokenToEnv(cleanToken);

        const pixaiUserId = verification.userId || payload?.sub || payload?.user_id || 'N/A';
        const diffDays = payload?.exp
            ? ((new Date(payload.exp * 1000) - new Date()) / (1000 * 60 * 60 * 24)).toFixed(1)
            : 'Permanent / API Key';

        // Kirim notifikasi ke pemilik OTP (bukan broadcast ke owner saja)
        try {
            const sock = getSocket();
            const targetOwner = Array.isArray(ID_OWNER) ? ID_OWNER[0] : ID_OWNER;
            const targetJid = verdict.session.ownerJid || (targetOwner ? `${targetOwner}@s.whatsapp.net` : null);
            if (sock && targetJid) {
                await sock.sendMessage(targetJid, {
                    text: `🎉 *[ TOKEN PIXAI BARU TERHUBUNG ]*\n\nNn... Token PixAI dari Web Auth Helper berhasil terhubung!\n\n📌 *User ID:* \`${pixaiUserId}\`\n⏳ *Masa Aktif:* *${diffDays}*\n✅ *Status:* PIXAI_TOKEN pool di server bot berhasil diperbarui!`
                });
            }
        } catch (eWa) { }

        recordActivity({ platform: 'system', type: 'pixai', message: 'Token PixAI baru berhasil didaftarkan melalui Web Auth.' });

        res.json({
            status: 'ok',
            message: `Token PixAI berhasil terhubung ke server bot Shiroko. Sisa masa aktif: ${diffDays} hari.`,
            diffDays
        });
    } catch (err) {
        res.status(500).json({ status: 'error', message: 'Gagal menyimpan token.' });
    }
});

app.options('/api/generate-bookmarklet', (req, res) => {
    applyPixaiCors(req, res);
    res.status(204).end();
});

app.post('/api/generate-bookmarklet', (req, res) => {
    applyPixaiCors(req, res);

    const { otp } = req.body || {};
    if (!otp || typeof otp !== 'string') {
        return res.status(400).json({ status: 'error', message: 'Kode OTP tidak boleh kosong.' });
    }

    const verdict = pixaiWebAuth.consumeOtp(otp, clientKeyOf(req));
    if (!verdict.ok) {
        if (verdict.reason === 'RATE_LIMITED') {
            return res.status(429).json({ status: 'error', message: 'Terlalu banyak percobaan OTP. Coba lagi beberapa menit lagi.' });
        }
        return res.status(403).json({ status: 'error', message: 'Kode OTP tidak valid atau sudah kedaluwarsa (maksimal 5 menit).' });
    }

    const nonce = pixaiWebAuth.createNonce(verdict.session);

    const botUrl = process.env.WEB_SHIROKO_URL || 'https://shiroko-project.com';

    const bookmarkletBody = [
        '(async function(){',
        'const _r=/eyJ[a-zA-Z0-9_-]+\\.[a-zA-Z0-9_-]+\\.[a-zA-Z0-9_-]+/g;',
        'const _seen=new Set(),_cands=[],_now=Math.floor(Date.now()/1000);',
        'function _pushRaw(val,src,prio){if(!val||typeof val!=="string")return;const clean=val.trim().replace(/^["\']+|["\']+$/g,"").replace(/^Bearer\\s+/i,"").trim();if(clean.length<20||clean.length>4000||/\\s/.test(clean)||_seen.has(clean))return;_seen.add(clean);_cands.push({t:clean,s:prio,src:src,iss:"raw"});}',
        'function _add(raw,src,prio){if(!raw||typeof raw!=="string")return;const m=raw.match(_r);if(m){for(const k of m){if(_seen.has(k))continue;try{let b=k.split(".")[1].replace(/-/g,"+").replace(/_/g,"/");while(b.length%4)b+="=";const p=JSON.parse(atob(b));if(p.exp&&p.exp<=_now+60)continue;_seen.add(k);const hasSub=(p.sub||p.user_id)?20:0;const iss=String(p.iss||p.aud||"");const isPix=/pixai/i.test(iss)?50:0;_cands.push({t:k,s:prio+hasSub+isPix,src:src,iss:iss||Object.keys(p).slice(0,4).join(",")});}catch(e){}}}}',
        'try{const pref=["api.pixai.art:token","token","user_token","pixai_token","auth_token","access_token"];',
        'for(const k of pref){const lv=localStorage.getItem(k);_add(lv,"ls:"+k,100);if(lv&&!lv.match(_r))_pushRaw(lv,"ls:"+k,92);try{const sv=sessionStorage.getItem(k);_add(sv,"ss:"+k,90);if(sv&&!sv.match(_r))_pushRaw(sv,"ss:"+k,82);}catch(e){}}',
        'const ck=document.cookie||"";const cm=ck.match(/(?:^|;\\s*)(?:user_token|token|pixai_token)=([^;]+)/i);if(cm){let v=cm[1];try{v=decodeURIComponent(v);}catch(e){}_add(v,"ck:token",95);if(!v.match(_r))_pushRaw(v,"ck:token",88);}',
        'try{_add(decodeURIComponent(ck),"ck",70);}catch(e){_add(ck,"ck",70);}',
        'for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i)||"";_add(localStorage.getItem(k),"ls:"+k,/pixai/i.test(k)?85:/token|auth/i.test(k)?60:10);}',
        'try{for(let i=0;i<sessionStorage.length;i++){const k=sessionStorage.key(i)||"";_add(sessionStorage.getItem(k),"ss:"+k,/pixai/i.test(k)?80:/token|auth/i.test(k)?55:5);}}catch(e){}',
        '}catch(err){}',
        '_cands.sort((a,b)=>b.s-a.s);',
        'let _t=null,_checked=false,_diag=[];',
        'for(const c of _cands.slice(0,12)){try{const r=await fetch("https://api.pixai.art/graphql",{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+c.t},body:JSON.stringify({query:"query { me { id } }"})});_checked=true;const j=await r.json().catch(()=>null);if(r.ok&&j&&j.data&&j.data.me&&j.data.me.id){_t=c.t;break;}_diag.push(c.src+"("+c.iss+")=>"+r.status);}catch(e){_diag.push(c.src+"=>ERR");}}',
        'if(!_t&&_cands.length&&!_checked)_t=_cands[0].t;',
        'if(!_t){let ckOk=false;try{const cr=await fetch("https://api.pixai.art/graphql",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({query:"query { me { id } }"})});const cj=await cr.json().catch(()=>null);ckOk=Boolean(cr.ok&&cj&&cj.data&&cj.data.me&&cj.data.me.id);}catch(e){}',
        'if(ckOk){alert("PixAI memakai cookie HttpOnly sehingga bookmarklet tidak bisa membaca token sesi otomatis.\\n\\nGunakan API Key dari pengaturan profil pixai.art atau salin Header Authorization/Cookie dari DevTools lalu tempel di Opsi B.\\nInfo: "+(_diag.join(", ")||"no-ls-token"));return;}',
        'alert("Token PixAI aktif tidak ditemukan. Pastikan sudah login di pixai.art.\\nInfo: "+(_diag.join(", ")||"kosong"));return;}',
        `const _u=${JSON.stringify(`${botUrl}/api/save-pixai-token`)},_n=${JSON.stringify(nonce)};`,
        'fetch(_u,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token:_t,nonce:_n})}).then(r=>r.json()).then(d=>{alert(d.message||"Selesai.");}).catch(()=>{prompt("Koneksi otomatis gagal. Salin Kode ini lalu paste di Opsi B Web Auth:",_t+"|"+_n);});',
        '})()'
    ].join('');
    const bookmarkletPayload = `javascript:${bookmarkletBody}`;

    res.json({ status: 'ok', payload: bookmarkletPayload });
});

const http = require('http');
const server = http.createServer(app);
const { Server } = require('socket.io');
const dashboardOrigins = (process.env.WEB_SHIROKO_URL || 'https://shiroko-project.com')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean);
const io = new Server(server, {
    cors: { origin: dashboardOrigins }
});
global.io = io; // Jadikan global agar bisa diakses handler
createCallAIBridge();

io.on('connection', (socket) => {
    console.log('[WEBSOCKET] Client Web Dashboard terhubung:', socket.id);
    socket.on('disconnect', () => {
        console.log('[WEBSOCKET] Client Web terputus:', socket.id);
    });
});

const PORT = process.env.PORT || 4000;
server.listen(PORT, () => {
    console.log(`🌐 Express & Socket.IO server berjalan di port ${PORT}`);
});

let shuttingDown = false;
async function gracefulShutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[SHUTDOWN] Menerima ${signal}, menyimpan database dan menutup koneksi...`);
    autoBio.stop();
    try { if (activeSocket) await autoBio.updateBio(activeSocket, false); } catch (_) { }
    try { flushPendingSave(); } catch (error) { console.error('[SHUTDOWN] Gagal menyimpan database:', error.message); }
    try { if (activeSocket) activeSocket.end(undefined); } catch (_) { }
    try { reminderService.stop(); } catch (_) { }
    try { paymentService.stopWatcher(); } catch (_) { }
    try { if (global.discordClient?.destroy) global.discordClient.destroy(); } catch (_) { }
    await new Promise(resolve => server.close(() => resolve()));
    process.exit(0);
}
process.once('SIGINT', () => { gracefulShutdown('SIGINT'); });
process.once('SIGTERM', () => { gracefulShutdown('SIGTERM'); });

// ==========================================
// MULAI BOT: INIT DATABASE → WHATSAPP → JADIBOT
// ==========================================
initDatabase().then(async () => {
    console.log('[STARTUP] Database SQLite berhasil diinisialisasi.');
    startBackupScheduler();
    try { reminderService.init(); } catch (error) { console.error('[REMINDER] Gagal inisialisasi reminder:', error.message); }
    try { paymentService.startWatcher(getSocket); } catch (error) { console.error('[PAYMENT] Gagal start watcher:', error.message); }

    // Koneksi WhatsApp diprioritaskan; pekerjaan pemeliharaan dijalankan paralel
    // agar migrasi/cleanup tidak menahan proses pairing atau reconnect WA.
    setImmediate(() => {
        try {
            migrateFromJSON();
            startAutoCleanup();
        } catch (error) {
            console.error('[STARTUP] Gagal menjalankan migrasi/cleanup:', error);
        }
    });

    await startBot();
}).then(() => {
    if (jadibotService.resumeAllJadibots) jadibotService.resumeAllJadibots();
}).catch((error) => {
    console.error('[STARTUP] Gagal memulai WhatsApp/database:', error);
    // Jangan biarkan process terlihat sehat ketika bootstrap gagal.
    setTimeout(() => process.exit(1), 100);
});

// ==========================================
// MULAI BOT DISCORD & MINECRAFT (SHARED MEMORY)
// ==========================================
require('./bot-dc.js');
