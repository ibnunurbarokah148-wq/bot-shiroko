// ==========================================
// COMMAND: TOP-UP & OWNER APPROVAL
// Handler: !topup, !beli, !bukti, !acc, !tolak
// ==========================================
const fs = require('fs');
const { ID_OWNER, DAFTAR_PAKET, JATAH_HARIAN } = require('../config/constants');
const { dbLimit, dbRole, simpanDB, simpanRole, getCoreNumber } = require('../config/db');
const state = require('../config/state');

function toWhatsAppJid(identifier) {
    const value = String(identifier || '').trim();
    return value.includes('@') ? value : `${value}@s.whatsapp.net`;
}

function normalizeWhatsAppNumber(value) {
    let number = String(value || '').replace(/\D/g, '');
    if (number.startsWith('0')) number = `62${number.slice(1)}`;
    else if (number.startsWith('8')) number = `62${number}`;
    return /^62\d{8,13}$/.test(number) ? number : '';
}

async function handle(ctx) {
    const { sock, msg, from, senderId, isOwner, textClean, textLower, msgType,
            isQuoted, quotedMsg, quotedType, quotedStanzaId, reply, downloadMediaBaileys } = ctx;

    // ==========================================
    // DAFTAR PAKET TOP-UP
    // ==========================================
    if (['!topup', ',topup'].includes(textLower)) {
        let teks = `🏦 *LAYANAN BOT SHIROKO* 🏦\n\nNn... Token Sensei menipis? Ini daftar token yang tersedia:\n\n📦 *Paket 1:* 50 Token - Rp 5.000\n📦 *Paket 2:* 150 Token - Rp 10.000\n📦 *Paket 3:* 500 Token - Rp 25.000\n📦 *Paket 4:* 1500 Token - Rp 50.000\n\nKirim perintah ini untuk membeli:\n*!beli [nomor_paket]*`;
        await reply(teks);
        return true;
    }

    // ==========================================
    // BELI PAKET
    // ==========================================
    if ((textLower.startsWith(',beli ') || textLower.startsWith('!beli '))) {
        const pilihan = textClean.split(' ')[1];
        if (!DAFTAR_PAKET[pilihan]) { await reply('Nn... Paket tidak ditemukan.'); return true; }

        const paket = DAFTAR_PAKET[pilihan];
        state.sesiTopup[senderId] = { token: paket.token, harga: paket.harga };

        try {
            const staticQris = process.env.STATIC_QRIS;
            if (!staticQris) {
                throw new Error('STATIC_QRIS not set in .env');
            }
            const { makeDynamicQris } = require('../utils/qris');
            const dynamicQris = makeDynamicQris(staticQris, paket.harga);
            const qrImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&margin=10&data=${encodeURIComponent(dynamicQris)}`;

            let teks = `Nn... Sensei memilih paket *${paket.token} Token* seharga *Rp ${paket.harga.toLocaleString('id-ID')}*.\n\nSilakan scan QRIS di atas (nominal akan otomatis terkunci saat di-scan).\n\nJika sudah melakukan pembayaran, kirim/reply screenshot struk pembayaran dengan caption *!bukti*.`;
            await sock.sendMessage(from, { image: { url: qrImageUrl }, caption: teks });
        } catch (err) {
            console.error('Error generating dynamic QRIS for Topup:', err.message);
            await reply('Nn... Terjadi kegagalan saat membuat kode QRIS otomatis. Silakan lapor ke Komandan.');
        }
        return true;
    }

    // ==========================================
    // KIRIM BUKTI TRANSFER
    // ==========================================
    if ((textLower.startsWith(',bukti') || textLower.startsWith('!bukti'))) {
        if (!state.sesiTopup[senderId] && !state.sesiJadibot[senderId] && !state.sesiPremium[senderId]) { await reply('Nn... Sensei belum memesan paket apapun. Ketik *!topup*, *!jadibot*, atau *!premium* dulu.'); return true; }

        const isTargetImage = msgType === 'imageMessage';
        const isQuotedImage = isQuoted && quotedType === 'imageMessage';

        if (isTargetImage || isQuotedImage) {
            try {
                const messageToDownload = isQuotedImage ? quotedMsg?.imageMessage : msg?.message?.imageMessage;
                if (!messageToDownload) throw new Error("Media tidak ditemukan");

                const mediaBuffer = await downloadMediaBaileys(messageToDownload, 'image');
                const idOwnerUtama = toWhatsAppJid(ID_OWNER[0]);

                let laporan = '';
                if (state.sesiPremium[senderId]) {
                    laporan = `🚨 *LAPORAN TRANSAKSI PREMIUM* 🚨\n\n*ID Pembeli:* ${senderId}\n*Total Bayar:* Rp 15.000\n\nNn... Komandan, periksa mutasi rekening. Silakan Reply pesan ini dengan:\n✅ *!acc*\n❌ *!tolak [alasan]*`;
                } else if (state.sesiJadibot[senderId]) {
                    laporan = `🚨 *LAPORAN TRANSAKSI JADIBOT* 🚨\n\n*ID Pembeli:* ${senderId}\n*Total Bayar:* Rp 20.000\n\nNn... Komandan, periksa mutasi rekening. Silakan Reply pesan ini dengan:\n✅ *!acc*\n❌ *!tolak [alasan]*`;
                } else {
                    const paket = state.sesiTopup[senderId];
                    laporan = `🚨 *LAPORAN TRANSAKSI LOGISTIK* 🚨\n\n*ID Pembeli:* ${senderId}\n*Jumlah Token:* ${paket.token}\n*Total Bayar:* Rp ${paket.harga.toLocaleString('id-ID')}\n\nNn... Komandan, periksa mutasi rekening. Silakan Reply pesan ini dengan:\n✅ *!acc*\n❌ *!tolak [alasan]*`;
                }

                await sock.sendMessage(idOwnerUtama, { image: mediaBuffer, caption: laporan });
                await reply('Nn... Bukti transfer sudah diteruskan ke markas komando pusat. Tunggu sebentar ya.');
                delete state.sesiTopup[senderId];
                delete state.sesiJadibot[senderId];
                delete state.sesiPremium[senderId];
            } catch (error) {
                await reply('Nn... Gagal mengamankan gambar bukti.');
            }
        } else {
            await reply('Nn... Fotonya mana, Sensei? Harus kirim foto bukti transfer dengan caption *!bukti*.');
        }
        return true;
    }

    // ==========================================
    // ACC / TOLAK (Top-Up & Registrasi)
    // ==========================================
    if ((textLower === ',acc' || textLower === '!acc' || textLower.startsWith(',tolak') || textLower.startsWith('!tolak'))) {
        if (!isOwner) { await reply('Nn... Akses ditolak. Tangan di atas kepala! 🔫'); return true; }
        if (!isQuoted) { await reply('Nn... Komandan harus membalas (reply) pesan laporan dari Shiroko.'); return true; }

        const isAcc = textLower === ',acc' || textLower === '!acc';
        let alasanTolak = textClean.substring(6).trim() || 'Tidak ada alasan khusus dari komando pusat.';

        const teksLaporan = quotedMsg?.conversation || quotedMsg?.extendedTextMessage?.text || quotedMsg?.imageMessage?.caption || '';

        // Anti-replay: cegah approval/penolakan ganda pada laporan yang sama.
        const approvalKey = quotedStanzaId || teksLaporan;
        if (approvalKey) {
            if (state.processedApprovals.has(approvalKey)) {
                await reply('Nn... Laporan ini sudah diproses sebelumnya. Tidak bisa diulang.');
                return true;
            }
            state.processedApprovals.add(approvalKey);
        }

        if (teksLaporan.includes('LAPORAN TRANSAKSI LOGISTIK')) {
            const matchId = teksLaporan.match(/\*ID Pembeli:\*\s*([^\n]+)/);
            if (!matchId) { await reply('Nn... Format laporan tidak dikenali.'); return true; }
            const targetNomor = normalizeWhatsAppNumber(matchId[1].trim());

            // Jangan pernah memakai identifier bebas dari pesan sebagai tujuan
            // pengiriman atau saldo. Laporan harus berisi nomor WA yang valid.
            if (!/^\d{8,15}$/.test(targetNomor)) {
                await reply('Nn... ID pembeli tidak valid. Transaksi dibatalkan.');
                return true;
            }

            if (isAcc) {
                const matchToken = teksLaporan.match(/\*Jumlah Token:\*\s*(\d+)/);
                if (!matchToken) { await reply('Nn... Format jumlah token tidak dikenali.'); return true; }
                const jumlahToken = parseInt(matchToken[1], 10);
                if (!Number.isSafeInteger(jumlahToken) || jumlahToken <= 0 || jumlahToken > 100000) {
                    await reply('Nn... Jumlah token tidak valid atau melewati batas approval.');
                    return true;
                }

                if (dbLimit[targetNomor] === undefined) dbLimit[targetNomor] = JATAH_HARIAN;
                dbLimit[targetNomor] += jumlahToken;
                simpanDB();

                await reply(`✅ *TRANSAKSI BERHASIL*\nNn... Top-up disetujui.\n*Target:* ${targetNomor}\n*Jumlah:* +${jumlahToken} Token`);
                try { await sock.sendMessage(toWhatsAppJid(targetNomor), { text: `🏦 *PEMBAYARAN DITERIMA*\n\nNn... Logistik amunisi sebesar *+${jumlahToken} Token* sudah ditambahkan. Saldo: *${dbLimit[targetNomor]}*` }); } catch (err) { }
            } else {
                await reply(`❌ *TRANSAKSI DITOLAK*\nNn... Laporan dikirim ke target.`);
                try { await sock.sendMessage(toWhatsAppJid(targetNomor), { text: `⚠️ *PEMBAYARAN DITOLAK*\n\nNn... Dana tidak masuk.\n*Alasan:* ${alasanTolak}` }); } catch (err) { }
            }
        } else if (teksLaporan.includes('PENDAFTARAN USER BARU')) {
            const matchId = teksLaporan.match(/\*ID Pendaftar:\*\s*([^\n]+)/);
            const matchRole = teksLaporan.match(/\*Role Diminta:\*\s*([^\n]+)/);
            const matchNama = teksLaporan.match(/\*Nama:\*\s*([^\n]+)/);

            if (!matchId || !matchRole) { await reply('Nn... Format laporan registrasi tidak dikenali.'); return true; }

            const targetNomor = normalizeWhatsAppNumber(matchId[1].trim());
            if (!targetNomor) { await reply('Nn... ID pendaftar tidak valid.'); return true; }
            const targetRole = matchRole[1].trim().toLowerCase();
            const targetNama = matchNama[1] ? matchNama[1].trim() : 'User';

            if (isAcc) {
                dbRole[targetNomor] = { role: targetRole, nama: targetNama, bank_soal: [] };
                simpanRole();
                await reply(`✅ *REGISTRASI BERHASIL*\nNn... Otoritas diberikan.\n*Target:* ${targetNomor}`);
                try { await sock.sendMessage(toWhatsAppJid(targetNomor), { text: `🎓 *AKSES DIBERIKAN* 🎓\n\nNn... Halo ${targetNama}, Komando Pusat menyetujui aksesmu sebagai *${targetRole.toUpperCase()}*.` }); } catch (err) { }
            } else {
                await reply(`❌ *REGISTRASI DITOLAK*`);
                try { await sock.sendMessage(toWhatsAppJid(targetNomor), { text: `⚠️ *REGISTRASI DITOLAK*\n\nNn... Maaf, permohonan akses LMS ditolak.\n*Alasan:* ${alasanTolak}` }); } catch (err) { }
            }
        } else if (teksLaporan.includes('LAPORAN TRANSAKSI JADIBOT')) {
            const matchId = teksLaporan.match(/\*ID Pembeli:\*\s*([^\n]+)/);
            if (!matchId) { await reply('Nn... Format laporan jadibot tidak dikenali.'); return true; }
            const targetNomor = normalizeWhatsAppNumber(matchId[1].trim());
            if (!targetNomor) { await reply('Nn... ID pembeli tidak valid.'); return true; }
            const targetKey = getCoreNumber(targetNomor);

            if (isAcc) {
                const { dbJadibot, simpanJadibot } = require('../config/db');
                const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;
                if (!dbJadibot[targetKey] || dbJadibot[targetKey] < Date.now()) {
                    dbJadibot[targetKey] = Date.now() + THIRTY_DAYS;
                } else {
                    dbJadibot[targetKey] += THIRTY_DAYS;
                }
                simpanJadibot();
                
                await reply(`✅ *TRANSAKSI BERHASIL*\nNn... Pembayaran Jadibot disetujui (Aktif 30 Hari).\n*Target:* ${targetNomor}`);
                try { await sock.sendMessage(toWhatsAppJid(targetNomor), { text: `🎉 *PEMBAYARAN DITERIMA*\n\nNn... Fitur Jadibot milikmu sudah aktif selama 30 hari ke depan! Silakan ketik *!jadibot* lalu ikuti instruksi untuk meminta kode pairing dari pusat.` }); } catch (err) { }
            } else {
                await reply(`❌ *TRANSAKSI DITOLAK*\nNn... Laporan dikirim ke target.`);
                try { await sock.sendMessage(toWhatsAppJid(targetNomor), { text: `⚠️ *PEMBAYARAN DITOLAK*\n\nNn... Dana Jadibot tidak masuk.\n*Alasan:* ${alasanTolak}` }); } catch (err) { }
            }
        } else if (teksLaporan.includes('LAPORAN TRANSAKSI PREMIUM')) {
            const matchId = teksLaporan.match(/\*ID Pembeli:\*\s*([^\n]+)/);
            if (!matchId) { await reply('Nn... Format laporan premium tidak dikenali.'); return true; }
            const targetNomor = normalizeWhatsAppNumber(matchId[1].trim());
            if (!targetNomor) { await reply('Nn... ID pembeli tidak valid.'); return true; }

            if (isAcc) {
                const { dbPremium, simpanPremium, dbLimit, simpanDB } = require('../config/db');
                const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;
                if (!dbPremium[targetNomor] || dbPremium[targetNomor] < Date.now()) {
                    dbPremium[targetNomor] = Date.now() + THIRTY_DAYS;
                } else {
                    dbPremium[targetNomor] += THIRTY_DAYS;
                }
                simpanPremium();

                // Naikkan limit ke 300 hanya jika saldo saat ini lebih rendah (jangan hapus saldo top-up).
                if (dbLimit[targetNomor] === undefined || dbLimit[targetNomor] < 300) {
                    dbLimit[targetNomor] = 300;
                    simpanDB();
                }

                
                await reply(`✅ *TRANSAKSI BERHASIL*\nNn... Pembayaran Premium disetujui (Aktif 30 Hari).\n*Target:* ${targetNomor}`);
                try { await sock.sendMessage(toWhatsAppJid(targetNomor), { text: `🎉 *PEMBAYARAN DITERIMA*\n\nNn... Statusmu sekarang menjadi **VIP Premium** selama 30 hari ke depan! Token harianmu telah ditingkatkan ke 300/hari, dengan akses NSFW serta ComfyUI saat server GPU online.\nKetik *!premium* untuk info lebih lanjut.` }); } catch (err) { }
            } else {
                await reply(`❌ *TRANSAKSI DITOLAK*\nNn... Laporan dikirim ke target.`);
                try { await sock.sendMessage(toWhatsAppJid(targetNomor), { text: `⚠️ *PEMBAYARAN DITOLAK*\n\nNn... Dana Premium tidak masuk.\n*Alasan:* ${alasanTolak}` }); } catch (err) { }
            }
        } else {
            await reply('Nn... Laporan apa ini Komandan? Format tidak sesuai protokol.');
        }
        return true;
    }

    return false;
}

module.exports = { handle };
