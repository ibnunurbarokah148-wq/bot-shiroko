const { dbPremium } = require('../config/db');
const state = require('../config/state');
const paymentService = require('../services/payment.service');
const AIProvider = require('../services/ai/AIProvider');

async function handle(ctx) {
    const { textLower, reply, senderId, callTarget, sock, from } = ctx;
    const premiumIdentity = callTarget ? `${callTarget}@s.whatsapp.net` : null;

    if ([',premium'].includes(textLower)) {
        const dbEntry = dbPremium[senderId];
        const isPremium = AIProvider.hasActivePremium(senderId, premiumIdentity);
        const expiryText = typeof dbEntry === 'number' && dbEntry > Date.now()
            ? `\n⏳ *Berakhir Pada:* ${new Date(dbEntry).toLocaleString('id-ID')}`
            : '';

        let statusTeks = isPremium
            ? `🟢 *Status:* AKTIF${expiryText}`
            : `🔴 *Status:* NON-AKTIF`;

        const teks = `👑 *LAYANAN SHIROKO PREMIUM* 👑\n\n${statusTeks}\n\nNn... Jadilah Sensei VIP untuk mendapatkan fitur eksklusif!\n\n💳 *Biaya:* Rp 15.000 / Bulan\n\n✨ *Keuntungan Premium:*\n1. Limit harian ekstra besar (300 token/hari)\n2. Akses ComfyUI saat server GPU sedang online\n3. Akses model Premium UnoRouter (biaya limit per request)\n4. Akses mode NSFW untuk visual Waifu, Pixiv, dan Gacha\n5. Fitur *,kepo* (pesan dihapus) & *,rvo* / *,antiviewonce* (buka View Once ke grup atau DM sendiri)\n\n_Catatan: ComfyUI bergantung pada status server GPU dan tidak selalu online._\n\nKetik:\n*,premium beli* -> Untuk mulai berlangganan.`;
        
        await reply(teks);
        return true;
    }

    if ([',premium beli'].includes(textLower)) {
        if (!paymentService.isQrisPaymentAvailable()) {
            await reply('⚠️ Pembayaran QRIS belum dikonfigurasi oleh Owner.');
            return true;
        }
        try {
            const { invoice, qrImageBuffer, qrUrl, dynamicQris } = await paymentService.createPaymentInvoiceAsync({
                userId: senderId,
                chatId: from,
                type: 'premium',
                payload: { days: 30 },
                baseAmount: 15000,
                description: 'Shiroko VIP Premium 30 Hari'
            });

            if (invoice.provider === 'buatqris') {
                delete state.sesiPremium[senderId];
            } else {
                state.sesiPremium[senderId] = true;
            }

            const teks =
                `👑 *PEMBELIAN SHIROKO VIP PREMIUM (30 HARI)*\n\n` +
                paymentService.formatInvoiceCaptionBlock(invoice, {
                    autoVerifyNote: '⚡ Status VIP Premium akan *otomatis aktif* setelah transfer sesuai nominal persis.',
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
                title: 'VIP Premium 30 Hari',
                subtitle: 'Akses Eksklusif Shiroko',
                caption: teks
            });
        } catch (err) {
            console.error('Error generating QRIS for Premium:', err.message);
            await reply('Nn... Terjadi kegagalan saat membuat kode QRIS otomatis. Silakan lapor ke Komandan.');
        }
        return true;
    }

    return false;
}

module.exports = { handle };
