const { default: makeWASocket, useMultiFileAuthState, Browsers, DisconnectReason, fetchLatestBaileysVersion, fetchLatestWaWebVersion } = require('@whiskeysockets/baileys');
const pino = require('pino');
const fs = require('fs');
const path = require('path');
const { getSocket } = require('../utils/socket');
const {
    dbJadibot,
    getCoreNumber,
    hasActiveJadibotLicense,
    updateJadibotMetadata
} = require('../config/db');
const { resolveJadibotDeviceConfig } = require('../utils/wa-device');

const jadibotSockets = new Map();

function toWhatsAppJid(identifier) {
    const value = String(identifier || '').trim();
    return value.includes('@') ? value : `${value}@s.whatsapp.net`;
}

function extractPhoneDigits(value) {
    return String(value || '').split(':')[0].split('@')[0].replace(/[^0-9]/g, '');
}

function isJadibotRunning(sessionName) {
    const key = getCoreNumber(sessionName) || String(sessionName || '').trim();
    return jadibotSockets.has(key);
}

async function startJadibot(sessionName, phoneNumber, replyFn) {
    const { registerMessageHandler } = require('../handlers/message');
    const normalizedSession = getCoreNumber(sessionName) || String(sessionName || '').trim();
    const formattedPhone = extractPhoneDigits(phoneNumber);

    if (jadibotSockets.has(normalizedSession)) {
        if (replyFn) await replyFn('Nn... Bot-mu sudah aktif, Sensei.');
        return;
    }

    if (formattedPhone) {
        updateJadibotMetadata(normalizedSession, { botNumber: formattedPhone });
    }

    const sessionDir = path.join(__dirname, `../session_${normalizedSession}`);
    if (!fs.existsSync(sessionDir)) {
        fs.mkdirSync(sessionDir, { recursive: true });
    }

    const { state, saveCreds } = await useMultiFileAuthState(sessionDir);
    const waWebResult = await fetchLatestWaWebVersion();
    const { version } = waWebResult?.isLatest && Array.isArray(waWebResult.version)
        ? waWebResult
        : await fetchLatestBaileysVersion();

    const deviceConfig = resolveJadibotDeviceConfig();
    const sock = makeWASocket({
        version,
        auth: state,
        printQRInTerminal: false,
        logger: pino({ level: 'silent' }),
        browser: deviceConfig.browser,
        markOnlineOnConnect: true
    });

    jadibotSockets.set(normalizedSession, sock);
    registerMessageHandler(sock, {
        isJadibot: true,
        jadibotKey: normalizedSession,
        botNumber: formattedPhone
    });

    sock.ev.on('creds.update', saveCreds);

    const isSessionLinked = () => Boolean(
        sock.authState.creds.registered ||
        (sock.authState.creds.me?.id && sock.authState.creds.account)
    );
    let pairingTimer = null;

    if (!isSessionLinked()) {
        if (formattedPhone) {
            pairingTimer = setTimeout(async () => {
                pairingTimer = null;
                if (jadibotSockets.get(normalizedSession) !== sock || isSessionLinked()) return;
                try {
                    const code = await sock.requestPairingCode(formattedPhone);
                    if (replyFn) {
                        await replyFn(`🔗 *KODE PAIRING JADIBOT*\n\nNn... Ini kodemu: *${code}*\n\nBuka WhatsApp > Perangkat Tertaut > Tautkan Perangkat > Masukkan kode di atas.`);
                    }
                } catch (err) {
                    console.error('Jadibot Pairing Error:', err);
                    if (replyFn) await replyFn('Nn... Gagal meminta kode pairing. Pastikan nomor benar.');
                    await sock.end(undefined);
                    jadibotSockets.delete(normalizedSession);
                }
            }, 3000);
        } else {
            sock.end(undefined);
            jadibotSockets.delete(normalizedSession);
        }
    } else {
        if (replyFn) await replyFn('Nn... Sesi ditemukan. Mencoba terhubung...');
    }

    sock.ev.on('connection.update', (update) => {
        const { connection, lastDisconnect } = update;
        if (connection === 'close') {
            if (pairingTimer) {
                clearTimeout(pairingTimer);
                pairingTimer = null;
            }
            const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
            jadibotSockets.delete(normalizedSession);
            
            if (shouldReconnect) {
                setTimeout(() => startJadibot(normalizedSession), 5000);
            } else {
                if (fs.existsSync(sessionDir)) {
                    fs.rmSync(sessionDir, { recursive: true, force: true });
                }
                const mainSock = getSocket();
                if (mainSock) {
                    mainSock.sendMessage(toWhatsAppJid(normalizedSession), { text: 'Nn... Sesi Jadibot-mu telah berakhir atau dilogout.' }).catch(()=>{});
                }
            }
        } else if (connection === 'open') {
            if (pairingTimer) {
                clearTimeout(pairingTimer);
                pairingTimer = null;
            }
            const connectedBotNumber = extractPhoneDigits(sock?.user?.id) || formattedPhone;
            updateJadibotMetadata(normalizedSession, {
                botNumber: connectedBotNumber,
                botJid: sock?.user?.id || '',
                botLid: sock?.user?.lid || ''
            });
            console.log(`Jadibot ${normalizedSession} connected (${connectedBotNumber || 'unknown'})!`);
            const mainSock = getSocket();
            if (mainSock) {
                mainSock.sendMessage(toWhatsAppJid(normalizedSession), { text: 'Nn... Jadibot berhasil terhubung dan siap digunakan! ✨' }).catch(()=>{});
            }
        }
    });
}

function stopJadibot(sessionName) {
    const normalizedSession = getCoreNumber(sessionName) || String(sessionName || '').trim();
    if (jadibotSockets.has(normalizedSession)) {
        const sock = jadibotSockets.get(normalizedSession);
        sock.logout();
        jadibotSockets.delete(normalizedSession);
        return true;
    }
    return false;
}

function resumeAllJadibots() {
    for (const targetNomor of Object.keys(dbJadibot)) {
        const isActive = hasActiveJadibotLicense(targetNomor);
        
        if (isActive) {
            const coreKey = getCoreNumber(targetNomor) || targetNomor;
            const sessionDir = path.join(__dirname, `../session_${coreKey}`);
            if (fs.existsSync(sessionDir)) {
                console.log(`Resuming Jadibot for ${targetNomor}...`);
                startJadibot(coreKey);
            }
        } else if (dbJadibot[targetNomor]) {
            console.log(`Jadibot expired for ${targetNomor}. Not resuming.`);
        }
    }
}

module.exports = {
    startJadibot,
    stopJadibot,
    resumeAllJadibots,
    isJadibotRunning
};
