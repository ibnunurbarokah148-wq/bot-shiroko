const {
    getCoreNumber,
    getJadibotLicense,
    hasActiveJadibotLicense,
    updateJadibotMetadata,
    setJadibotLimitMode
} = require('../config/db');
const { startJadibot, stopJadibot, isJadibotRunning } = require('../services/jadibot.service');
const { ID_OWNER, JATAH_HARIAN_JADIBOT } = require('../config/constants');
const state = require('../config/state');
const paymentService = require('../services/payment.service');

function isOwnerId(senderId, callTarget = null) {
    const coreSender = getCoreNumber(senderId);
    const coreAlt = getCoreNumber(callTarget);
    return ID_OWNER.some(owner => {
        const coreOwner = getCoreNumber(owner);
        return coreOwner === coreSender || (coreAlt && coreOwner === coreAlt);
    });
}

function formatExpiry(expiresAt) {
    if (expiresAt === true) return 'Permanen';
    if (typeof expiresAt === 'number' && expiresAt > 0) {
        return new Date(expiresAt).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }) + ' WIB';
    }
    return '-';
}

function formatLicenseSummary(license) {
    if (!license) return '';
    const running = isJadibotRunning(license.key);
    const modeLabel = license.limitMode === 'owner'
        ? 'OWNER (khusus pemilik saat chat ke nomor bot)'
        : 'PUBLIC (berlaku untuk semua chat ke nomor bot)';
    return [
        `📊 *STATUS LISENSI JADIBOT-MU*`,
        `• *Status Lisensi:* ${license.isActive ? '🟢 AKTIF' : '🔴 KEDALUWARSA'}`,
        `• *Status Bot:* ${running ? '🟢 ONLINE' : '⚪ OFFLINE'}`,
        `• *Nomor Bot:* ${license.botNumber || 'Belum di-pairing'}`,
        `• *Kuota Khusus Bot:* *${license.limitBalance}/${license.dailyLimit} token/hari* _(reset 00:00 WIB)_`,
        `• *Mode Kuota:* ${modeLabel}`,
        `• *Berakhir Pada:* ${formatExpiry(license.expiresAt)}`
    ].join('\n');
}

async function handle(ctx) {
    const { textLower, textClean, reply, senderId, callTarget, sock, from, isOwner } = ctx;
    const ownerAccess = isOwner || isOwnerId(senderId, callTarget);
    const altIdentity = callTarget || null;
    const license = getJadibotLicense(senderId, altIdentity);
    const hasLicense = hasActiveJadibotLicense(senderId, altIdentity);

    if (textLower === ',jadibot') {
        const statusBlock = license ? `\n\n${formatLicenseSummary(license)}` : '';
        const teks =
            `🤖 *LAYANAN JADIBOT SHIROKO* 🤖\n\n` +
            `Nn... Sensei ingin punya bot WhatsApp sendiri dengan kemampuan Shiroko? Bisa!\n\n` +
            `💳 *Biaya:* Rp 20.000 (Sewa 30 Hari)\n\n` +
            `✨ *Benefit Jadibot:*\n` +
            `1. Jalankan sub-bot Shiroko di nomor WA sendiri (PM/Japri)\n` +
            `2. *Bonus Limit Khusus Jadibot:* *${JATAH_HARIAN_JADIBOT} token/hari* (reset 00:00 WIB, khusus berlaku di nomor yang dijadikan bot)\n` +
            `3. Pengaturan mode kuota bot (*public* / *owner*)${statusBlock}\n\n` +
            `📌 *Perintah:*\n` +
            `*,jadibot beli* -> Bayar sewa 30 hari via QRIS\n` +
            `*,jadibot [nomor_wa]* -> Pairing nomor bot (contoh: *,jadibot 6281234567890*)\n` +
            `*,jadibot status* -> Cek status lisensi & sisa kuota khusus bot\n` +
            `*,jadibot limit public* -> Kuota bot bisa dipakai pemilik & tamu di nomor bot\n` +
            `*,jadibot limit owner* -> Kuota bot khusus pemilik saat chat ke nomor bot\n` +
            `*,stopbot* -> Matikan & logout bot-mu`;
        await reply(teks);
        return true;
    }

    if (textLower === ',jadibot status') {
        if (!license) {
            await reply('Nn... Sensei belum memiliki lisensi Jadibot. Ketik *,jadibot* untuk melihat detail layanan.');
            return true;
        }
        await reply(formatLicenseSummary(license));
        return true;
    }

    if (textLower === ',jadibot limit' || textLower.startsWith(',jadibot limit ')) {
        if (!hasLicense) {
            await reply('Nn... Pengaturan mode kuota hanya tersedia untuk pemilik lisensi Jadibot aktif. Ketik *,jadibot beli* dulu.');
            return true;
        }
        const modeArg = textLower.split(/\s+/)[2] || '';
        if (!['public', 'owner'].includes(modeArg)) {
            await reply(
                `⚙️ *PENGATURAN KUOTA KHUSUS JADIBOT*\n\n` +
                `Mode saat ini: *${license.limitMode.toUpperCase()}*\n` +
                `Sisa kuota bot hari ini: *${license.limitBalance}/${license.dailyLimit} token*\n\n` +
                `Pilih mode:\n` +
                `• *,jadibot limit public* — Kuota khusus bot dipakai untuk pemilik & tamu yang chat ke nomor Jadibot.\n` +
                `• *,jadibot limit owner* — Kuota khusus bot hanya dipakai oleh pemilik lisensi saat chat ke nomor Jadibot (tamu memakai limit pribadi masing-masing).`
            );
            return true;
        }
        const updated = setJadibotLimitMode(senderId, modeArg, altIdentity);
        if (updated && altIdentity) {
            updateJadibotMetadata(updated.key, { ownerIds: [senderId, altIdentity] });
        }
        const desc = modeArg === 'owner'
            ? 'hanya bisa dipakai oleh *pemilik lisensi* saat chat ke nomor Jadibot'
            : 'bisa dipakai oleh *pemilik & semua user* yang chat ke nomor Jadibot';
        await reply(`✅ Mode kuota khusus Jadibot diubah ke *${modeArg.toUpperCase()}*.\nNn... Sekarang kuota *${updated.limitBalance}/${updated.dailyLimit} token/hari* ${desc}.`);
        return true;
    }

    if (textLower === ',jadibot beli') {
        if (hasLicense || ownerAccess) {
            await reply('Nn... Sensei masih memiliki masa aktif Jadibot. Silakan langsung ketik *,jadibot [nomormu]* atau *,jadibot status*.');
            return true;
        }
        if (!paymentService.isQrisPaymentAvailable()) {
            await reply('⚠️ Pembayaran QRIS belum dikonfigurasi oleh Owner.');
            return true;
        }

        try {
            const { invoice, qrImageBuffer, qrUrl, dynamicQris } = await paymentService.createPaymentInvoiceAsync({
                userId: senderId,
                chatId: from,
                type: 'jadibot',
                payload: { days: 30 },
                baseAmount: 20000,
                description: 'Lisensi Jadibot Shiroko 30 Hari'
            });

            if (invoice.provider === 'buatqris') {
                delete state.sesiJadibot[senderId];
            } else {
                state.sesiJadibot[senderId] = true;
            }

            const teks =
                `🤖 *SEWA LISENSI JADIBOT 30 HARI*\n(+ Bonus limit khusus bot *${JATAH_HARIAN_JADIBOT} token/hari*)\n\n` +
                paymentService.formatInvoiceCaptionBlock(invoice, {
                    autoVerifyNote: '⚡ Lisensi Jadibot akan *otomatis aktif* setelah transfer sesuai nominal persis.',
                    manualNote: 'Jika sudah melakukan pembayaran, kirim/reply screenshot struk pembayaran dengan caption *,bukti*.'
                });

            await paymentService.sendInvoiceQrisMessage({
                sock,
                from,
                msg: ctx.msg,
                invoice,
                qrImageBuffer,
                qrUrl,
                dynamicQris,
                title: 'Lisensi Jadibot 30 Hari',
                subtitle: `Bonus ${JATAH_HARIAN_JADIBOT} Token/Hari`,
                caption: teks
            });
        } catch (err) {
            console.error('Error generating QRIS for Jadibot:', err.message);
            await reply('Nn... Terjadi kegagalan saat membuat kode QRIS otomatis. Silakan lapor ke Komandan.');
        }
        return true;
    }

    if (textLower.startsWith(',jadibot ')) {
        if (!hasLicense && !ownerAccess) {
            await reply('Nn... Sensei belum membeli atau masa aktif lisensi Jadibot sudah habis. Ketik *,jadibot beli* dulu.');
            return true;
        }

        const nomorTelepon = textClean.split(/\s+/)[1]?.replace(/[^0-9]/g, '');
        if (!nomorTelepon || nomorTelepon.length < 10) {
            await reply('Nn... Format nomor salah. Contoh: *,jadibot 6281234567890*');
            return true;
        }

        const sessionKey = license?.key || getCoreNumber(senderId);
        if (license) {
            updateJadibotMetadata(license.key, {
                botNumber: nomorTelepon,
                ownerIds: [senderId, altIdentity].filter(Boolean)
            });
        }

        await reply(`Nn... Menyiapkan sistem untuk nomor ${nomorTelepon}. Mohon tunggu sebentar...`);
        await startJadibot(sessionKey, nomorTelepon, reply);
        return true;
    }

    if (textLower === ',stopbot') {
        if (!hasLicense && !ownerAccess) {
            await reply('Nn... Sensei belum punya jadibot.');
            return true;
        }

        const sessionKey = license?.key || getCoreNumber(senderId);
        const stopped = stopJadibot(sessionKey);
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
