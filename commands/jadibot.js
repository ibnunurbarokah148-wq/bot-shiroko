const { dbJadibot, getCoreNumber } = require('../config/db');
const { startJadibot, stopJadibot } = require('../services/jadibot.service');
const { ID_OWNER } = require('../config/constants');
const state = require('../config/state');

function isOwnerId(senderId) {
    const coreSender = getCoreNumber(senderId);
    return ID_OWNER.some(owner => getCoreNumber(owner) === coreSender);
}

function hasActiveLicense(senderId) {
    const senderCore = getCoreNumber(senderId);
    const licenseKey = Object.keys(dbJadibot).find(key => getCoreNumber(key) === senderCore);
    const dbEntry = licenseKey ? dbJadibot[licenseKey] : undefined;
    return !!dbEntry && (typeof dbEntry === 'boolean' || dbEntry > Date.now());
}

async function handle(ctx) {
    const { textLower, textClean, reply, senderId, sock, from, isOwner } = ctx;
    const ownerAccess = isOwner || isOwnerId(senderId);

    if (['!jadibot', ',jadibot'].includes(textLower)) {
        const teks = `🤖 *LAYANAN JADIBOT SHIROKO* 🤖\n\nNn... Sensei ingin punya bot WhatsApp sendiri dengan kemampuan Shiroko? Bisa!\n\n💳 *Biaya:* Rp 20.000 (Sewa 30 Hari)\n\nKetik:\n*!jadibot beli* -> Untuk membayar via QRIS\n*!jadibot [nomor_wa]* -> Untuk menyambungkan nomor jika sudah membayar (contoh: *!jadibot 6281234567890*)\n*!stopbot* -> Untuk mematikan bot-mu`;
        await reply(teks);
        return true;
    }

    if (['!jadibot beli', ',jadibot beli'].includes(textLower)) {
        const isPremium = hasActiveLicense(senderId);
        if (isPremium || ownerAccess) {
            await reply('Nn... Sensei masih memiliki masa aktif Jadibot. Silakan langsung ketik *!jadibot [nomormu]*');
            return true;
        }

        state.sesiJadibot[senderId] = true;
        try {
            const staticQris = process.env.STATIC_QRIS;
            if (!staticQris) {
                throw new Error('STATIC_QRIS not set in .env');
            }
            const { makeDynamicQris } = require('../utils/qris');
            const dynamicQris = makeDynamicQris(staticQris, 20000);
            const qrImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&margin=10&data=${encodeURIComponent(dynamicQris)}`;

            let teks = `Nn... Silakan scan QRIS di atas sebesar *Rp 20.000* untuk sewa Jadibot 30 Hari (nominal akan otomatis terkunci saat di-scan).\n\nJika sudah melakukan pembayaran, kirim/reply screenshot struk pembayaran dengan caption *!bukti*.`;
            await sock.sendMessage(from, { image: { url: qrImageUrl }, caption: teks });
        } catch (err) {
            console.error('Error generating dynamic QRIS for Jadibot:', err.message);
            await reply('Nn... Terjadi kegagalan saat membuat kode QRIS otomatis. Silakan lapor ke Komandan.');
        }
        return true;
    }

    if ((textLower.startsWith(',jadibot ') || textLower.startsWith('!jadibot '))) {
        const isPremium = hasActiveLicense(senderId);
        if (!isPremium && !ownerAccess) {
            await reply('Nn... Sensei belum membeli atau masa aktif lisensi Jadibot sudah habis. Ketik *!jadibot beli* dulu.');
            return true;
        }

        const nomorTelepon = textClean.split(/\s+/)[1]?.replace(/[^0-9]/g, '');
        if (!nomorTelepon || nomorTelepon.length < 10) {
            await reply('Nn... Format nomor salah. Contoh: *!jadibot 6281234567890*');
            return true;
        }

        await reply(`Nn... Menyiapkan sistem untuk nomor ${nomorTelepon}. Mohon tunggu sebentar...`);
        await startJadibot(getCoreNumber(senderId), nomorTelepon, reply);
        return true;
    }

    if (['!stopbot', ',stopbot'].includes(textLower)) {
        const isPremium = hasActiveLicense(senderId);
        if (!isPremium && !ownerAccess) {
            await reply('Nn... Sensei belum punya jadibot.');
            return true;
        }

        const stopped = stopJadibot(getCoreNumber(senderId));
        if (stopped) {
            await reply('Nn... Bot-mu sudah dimatikan dan logout.');
        } else {
            await reply('Nn... Bot-mu sedang tidak aktif.');
        }
        return true;
    }

    return false;
}

module.exports = { handle };
