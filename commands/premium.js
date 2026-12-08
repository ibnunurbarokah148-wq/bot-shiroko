const { dbPremium } = require('../config/db');
const state = require('../config/state');
const { sendDynamicQris } = require('../utils/qris');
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
        state.sesiPremium[senderId] = true;
        try {
            let teks = `Nn... Silakan scan QRIS di atas sebesar *Rp 15.000* untuk berlangganan Premium 1 Bulan (nominal akan otomatis terkunci saat di-scan).\n\nJika sudah melakukan pembayaran, kirim/reply screenshot struk pembayaran dengan caption *,bukti*.`;
            await sendDynamicQris({ sock, from, amount: 15000, caption: teks });
        } catch (err) {
            console.error('Error generating dynamic QRIS for Premium:', err.message);
            await reply('Nn... Terjadi kegagalan saat membuat kode QRIS otomatis. Silakan lapor ke Komandan.');
        }
        return true;
    }

    return false;
}

module.exports = { handle };
