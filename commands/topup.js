// ==========================================
// COMMAND: TOP-UP & OWNER APPROVAL
// Handler: ,topup, ,beli, ,bukti, ,acc, ,tolak, ,accapi, ,tolakapi
// ==========================================
const fs = require('fs');
const { ID_OWNER, DAFTAR_PAKET, JATAH_HARIAN } = require('../config/constants');
const { dbLimit, dbRole, dbSaldo, dbPaymentInvoices, simpanDB, simpanRole, getCoreNumber } = require('../config/db');
const state = require('../config/state');
const paymentService = require('../services/payment.service');
const buatqrisService = require('../services/buatqris.service');
const sewaService = require('../services/sewa.service');
const { handleUserError } = require('../utils/error-handler');

async function callShirokoApiTopupAction({ invoiceId, action, actor, reason = '' }) {
    const baseUrl = String(process.env.SHIROKO_API_URL || 'http://127.0.0.1:3100').trim().replace(/\/+$/, '');
    const adminSecret = String(process.env.SHIROKO_API_ADMIN_SECRET || '').trim();
    if (!adminSecret) {
        return { ok: false, status: 500, error: 'SHIROKO_API_ADMIN_SECRET belum diatur di .env bot.' };
    }

    const cleanId = String(invoiceId || '').trim();
    if (!/^[A-Za-z0-9_-]{4,64}$/.test(cleanId)) {
        return { ok: false, status: 400, error: 'Format Invoice ID tidak valid.' };
    }

    const isApprove = action === 'approve';
    const endpoint = `${baseUrl}/admin/topup/invoices/${encodeURIComponent(cleanId)}/${isApprove ? 'approve' : 'reject'}`;
    const payload = isApprove
        ? { approved_by: actor || 'wa_owner' }
        : { rejected_by: actor || 'wa_owner', reason: String(reason || '').trim() };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
        const res = await fetch(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-admin-secret': adminSecret
            },
            body: JSON.stringify(payload),
            signal: controller.signal
        });
        let data = {};
        try {
            data = await res.json();
        } catch {}
        if (!res.ok) {
            return {
                ok: false,
                status: res.status,
                data,
                error: data?.error?.message || data?.message || `HTTP ${res.status}`
            };
        }
        return { ok: true, status: res.status, data };
    } catch (err) {
        return { ok: false, status: 0, error: err.message };
    } finally {
        clearTimeout(timer);
    }
}

function formatShirokoApiTopupReply(action, result, invoiceId, reason = '') {
    if (!result.ok) {
        return `⚠️ *GAGAL PROSES TOP-UP SHIROKO API*\n*Invoice:* \`${invoiceId}\`\n*Detail:* ${result.error}`;
    }
    const inv = result.data?.invoice || {};
    const usr = result.data?.user || {};
    const fmtIdr = (v) => `Rp ${Math.round(Number(v || 0)).toLocaleString('id-ID')}`;
    if (action === 'approve') {
        return [
            '✅ *TOP-UP SHIROKO API DISETUJUI*',
            `*Invoice:* \`${inv.id || invoiceId}\``,
            `*User:* ${inv.user_name || usr.name || '-'} (${inv.user_email || usr.email || '-'})`,
            `*Saldo Ditambahkan:* +${fmtIdr(inv.base_amount_idr || inv.total_amount_idr)}`,
            `*Saldo User Sekarang:* *${fmtIdr(usr.balance_idr)}*`
        ].join('\n');
    }
    return [
        '❌ *TOP-UP SHIROKO API DITOLAK*',
        `*Invoice:* \`${inv.id || invoiceId}\``,
        `*User:* ${inv.user_name || '-'} (${inv.user_email || '-'})`,
        `*Alasan:* ${reason || inv.rejection_reason || 'Ditolak oleh owner.'}`
    ].join('\n');
}

function toWhatsAppJid(identifier) {
    const value = String(identifier || '').trim();
    return value.includes('@') ? value : `${value}@s.whatsapp.net`;
}

function normalizeWhatsAppTargetJid(value) {
    const raw = String(value || '').trim();
    if (!raw || /\s/.test(raw)) return '';

    if (raw.includes('@')) {
        const parts = raw.split('@');
        if (parts.length !== 2) return '';
        const [userPart, serverPart] = parts;
        const server = serverPart.toLowerCase();
        const localBase = userPart.split(':')[0];

        if (server === 'lid') {
            return /^\d{5,20}$/.test(localBase) ? `${localBase}@lid` : '';
        }
        if (server === 's.whatsapp.net' || server === 'c.us') {
            if (!/^\d+$/.test(localBase)) return '';
            let number = localBase;
            if (number.startsWith('0')) number = `62${number.slice(1)}`;
            else if (number.startsWith('8')) number = `62${number}`;
            return /^\d{8,15}$/.test(number) ? `${number}@s.whatsapp.net` : '';
        }
        return '';
    }

    // Fallback laporan format lama tanpa domain (nomor WA polos)
    let number = raw.replace(/^\+/, '');
    if (!/^\d+$/.test(number)) return '';
    if (number.startsWith('0')) number = `62${number.slice(1)}`;
    else if (number.startsWith('8')) number = `62${number}`;
    return /^\d{8,15}$/.test(number) ? `${number}@s.whatsapp.net` : '';
}

async function handle(ctx) {
    const { sock, msg, from, senderId, isOwner, textClean, textLower, msgType,
            isQuoted, quotedMsg, quotedType, quotedStanzaId, reply, downloadMediaBaileys } = ctx;
    const isGroup = ctx.isGroup !== undefined ? Boolean(ctx.isGroup) : String(from || '').endsWith('@g.us');

    // ==========================================
    // DAFTAR PAKET TOP-UP
    // ==========================================
    if ([',topup'].includes(textLower)) {
        let teks = `🏦 *LAYANAN BOT SHIROKO* 🏦\n\nNn... Token Sensei menipis? Ini daftar token yang tersedia:\n\n📦 *Paket 1:* 50 Token - Rp 5.000\n📦 *Paket 2:* 150 Token - Rp 10.000\n📦 *Paket 3:* 500 Token - Rp 25.000\n📦 *Paket 4:* 1500 Token - Rp 50.000\n\nKirim perintah ini untuk membeli:\n*,beli [nomor_paket]*`;
        await reply(teks);
        return true;
    }

    // ==========================================
    // BELI PAKET
    // ==========================================
    if (textLower.startsWith(',beli ')) {
        const pilihan = textClean.split(' ')[1];
        if (!DAFTAR_PAKET[pilihan]) { await reply('Nn... Paket tidak ditemukan.'); return true; }

        const paket = DAFTAR_PAKET[pilihan];

        try {
            const { invoice, qrImageBuffer, qrUrl, dynamicQris } = await paymentService.createPaymentInvoiceAsync({
                userId: senderId,
                chatId: from,
                type: 'topup',
                payload: { token: paket.token },
                baseAmount: paket.harga,
                description: `Top-Up ${paket.token} Token Shiroko`
            });

            if (invoice.provider === 'buatqris') {
                delete state.sesiTopup[senderId];
            } else {
                state.sesiTopup[senderId] = { token: paket.token, harga: paket.harga };
            }

            const teks =
                `Nn... Sensei memilih paket *${paket.token} Token* seharga *Rp ${paket.harga.toLocaleString('id-ID')}*.\n\n` +
                paymentService.formatInvoiceCaptionBlock(invoice, {
                    autoVerifyNote: invoice.provider === 'buatqris'
                        ? '⚡ Pembayaran akan *terverifikasi otomatis* setelah transfer sesuai nominal persis (tidak perlu kirim *,bukti*).'
                        : '⚡ Pembayaran akan *terverifikasi otomatis* jika transfer sesuai nominal persis.\nAtau balas struk dengan *,bukti* jika ingin verifikasi manual.'
                });

            await paymentService.sendInvoiceQrisMessage({
                sock,
                from,
                msg,
                invoice,
                qrImageBuffer,
                qrUrl,
                dynamicQris,
                title: `Top-Up ${paket.token} Token`,
                subtitle: 'Logistik Amunisi Shiroko',
                caption: teks
            });
        } catch (err) {
            console.error('Error generating QRIS for Topup:', err.message);
            await reply('Nn... Terjadi kegagalan saat membuat kode QRIS otomatis. Silakan lapor ke Komandan.');
        }
        return true;
    }

    // ==========================================
    // SALDO TOKO, TOPUPSALDO & INVOICE
    // ==========================================
    const cmd = textLower.split(/\s+/)[0];
    const body = textClean.slice(cmd.length).trim();

    if (cmd === ',saldo') {
        const core = getCoreNumber(senderId) || senderId;
        const saldo = Number(dbSaldo[core] || 0);
        await reply(`💰 *SALDO TOKO SHIROKO*\n\nSaldo Sensei: *Rp ${saldo.toLocaleString('id-ID')}*\n\nIsi saldo dengan *,topupsaldo <nominal>* atau gunakan untuk *,autobeli <kode>*.`);
        return true;
    }

    if (cmd === ',topupsaldo') {
        const amount = parseInt(String(body || '').replace(/\D/g, ''), 10);
        if (!Number.isFinite(amount) || amount < 1000 || amount > 5000000) {
            await reply('💳 Format: *,topupsaldo <nominal>*\nMinimal Rp 1.000, maksimal Rp 5.000.000.\nContoh: *,topupsaldo 15000*');
            return true;
        }
        if (!paymentService.isQrisPaymentAvailable()) {
            await reply('⚠️ Pembayaran QRIS belum dikonfigurasi oleh Owner. Hubungi Owner untuk isi saldo manual via *,addsaldo*.');
            return true;
        }
        try {
            const { invoice, qrImageBuffer, qrUrl, dynamicQris } = await paymentService.createPaymentInvoiceAsync({
                userId: senderId,
                chatId: from,
                type: 'saldo',
                payload: { amount },
                baseAmount: amount,
                description: `Top-Up Saldo Toko Rp ${amount.toLocaleString('id-ID')}`
            });
            const caption =
                `💳 *INVOICE TOP-UP SALDO*\n\n` +
                paymentService.formatInvoiceCaptionBlock(invoice, {
                    manualNote: `Kirim bukti ke Owner dengan menyebutkan Invoice \`${invoice.id}\`.`
                });
            await paymentService.sendInvoiceQrisMessage({
                sock,
                from,
                msg,
                invoice,
                qrImageBuffer,
                qrUrl,
                dynamicQris,
                title: 'Top-Up Saldo Toko',
                subtitle: `Nominal Rp ${amount.toLocaleString('id-ID')}`,
                caption
            });
        } catch (err) {
            await reply(handleUserError('TOPUP:QRIS', err, '❌ Gagal membuat invoice QRIS saat ini. Silakan coba lagi nanti.'));
        }
        return true;
    }

    if (cmd === ',cekinvoice') {
        paymentService.expireOverdueInvoices();
        if (body) {
            let inv = dbPaymentInvoices[body.trim().toUpperCase()] || dbPaymentInvoices[body.trim()];
            if (!inv) {
                await reply(`🧾 Invoice \`${body.trim()}\` tidak ditemukan.`);
                return true;
            }
            const coreSender = getCoreNumber(senderId);
            if (!isOwner && getCoreNumber(inv.userId) !== coreSender) {
                await reply('❌ Kamu hanya dapat melihat invoice milikmu sendiri.');
                return true;
            }
            let rateLimitNote = '';
            if (inv.provider === 'buatqris' && inv.status === 'pending') {
                const syncRes = await paymentService.syncBuatQrisInvoiceStatus(inv.id, { sock });
                if (syncRes.invoice) inv = syncRes.invoice;
                if (syncRes.rateLimited) {
                    rateLimitNote = `\n⏳ _Status baru saja dicek, coba lagi dalam ${syncRes.retryAfterSec} detik._`;
                }
            }
            await reply(
                `🧾 *DETAIL INVOICE ${inv.id}*${inv.isTest ? ' _(SANDBOX)_' : ''}\n\n` +
                `• *Tipe:* ${inv.type}\n` +
                `• *Status:* ${String(inv.status).toUpperCase()}\n` +
                `• *Total:* Rp ${Number(inv.totalAmount).toLocaleString('id-ID')}\n` +
                `• *Dibuat:* ${sewaService.formatWib(inv.createdAt)}` +
                (inv.paymentUrl && inv.status === 'pending' ? `\n• *Link Bayar:* ${inv.paymentUrl}` : '') +
                rateLimitNote
            );
            return true;
        }
        const list = paymentService.listUserInvoices(senderId).slice(0, 8);
        if (!list.length) {
            await reply('🧾 Belum ada riwayat invoice.');
            return true;
        }
        const lines = list.map(i => `• \`${i.id}\` [${i.type}] — Rp ${Number(i.totalAmount).toLocaleString('id-ID')} (*${i.status}*)`);
        await reply(`🧾 *INVOICE TERAKHIR KAMU*\n\n${lines.join('\n')}`);
        return true;
    }

    if (cmd === ',accinvoice') {
        if (!isOwner) { await reply('Nn... Khusus Owner.'); return true; }
        const invId = body.trim();
        if (!invId) { await reply('Format: *,accinvoice <INV-...>*'); return true; }
        const res = await paymentService.confirmInvoice(invId, { sock, verifiedBy: 'owner_manual' });
        if (!res.ok) {
            await reply(`❌ Gagal konfirmasi invoice \`${invId}\`: ${res.reason}`);
            return true;
        }
        await reply(`✅ Invoice \`${invId}\` berhasil dikonfirmasi manual dan diproses.`);
        return true;
    }

    if (cmd === ',testbuatqris') {
        if (!isOwner) { await reply('Nn... Khusus Owner.'); return true; }
        const cfg = buatqrisService.getBuatQrisConfig();
        const pendingBuatQris = paymentService.listPendingInvoices().filter(i => i.provider === 'buatqris').length;
        await reply(
            `⚡ *STATUS BUATQRIS OPEN API*\n\n` +
            `• *Konfigurasi:* ${cfg.enabled ? '✅ Aktif' : '⚠️ Belum diisi (pakai STATIC_QRIS)'}\n` +
            `• *Signing Secret:* ${cfg.signingSecret ? '✅ Terpasang' : '⚠️ Kosong'}\n` +
            `• *Fee By:* ${cfg.feeBy}\n` +
            `• *Mode Sandbox:* ${cfg.testMode ? '🧪 AKTIF (test=1)' : '🟢 PRODUKSI (uang asli)'}\n` +
            `• *Sandbox Credit:* ${cfg.sandboxCreditBalance ? 'Ya' : 'Tidak (uji webhook saja)'}\n` +
            `• *Invoice BuatQris Pending:* ${pendingBuatQris}`
        );
        return true;
    }

    if (cmd === ',testgopay') {
        if (!isOwner) { await reply('Nn... Khusus Owner.'); return true; }
        if (!paymentService.isGobizConfigured()) {
            await reply('⚠️ GoBiz belum dikonfigurasi. Isi `GOBIZ_ACCESS_TOKEN` atau `GOBIZ_EMAIL` & `GOBIZ_PASSWORD` di `.env`.');
            return true;
        }
        const mutations = await paymentService.fetchGobizMutations();
        const pending = paymentService.listPendingInvoices();
        await reply(
            `💳 *STATUS GOBIZ MERCHANT*\n\n` +
            `• *Konfigurasi:* Aktif\n` +
            `• *Mutasi 2 jam terakhir:* ${mutations.length} transaksi\n` +
            `• *Invoice Pending:* ${pending.length}`
        );
        return true;
    }

    // ==========================================
    // SEWA GRUP (,sewa, ,ceksewa, ,addsewa, ,delsewa, ,listsewa)
    // ==========================================
    if (cmd === ',sewa') {
        const plan = sewaService.SEWA_PLANS[body];
        if (!plan) {
            const lines = Object.values(sewaService.SEWA_PLANS).map(
                p => `• *Paket ${p.id}:* ${p.name} — *Rp ${p.price.toLocaleString('id-ID')}*`
            );
            await reply(
                `🏠 *LAYANAN SEWA BOT GRUP SHIROKO*\n\n${lines.join('\n')}\n\n` +
                (isGroup
                    ? `Ketik *,sewa <nomor_paket>* di grup ini untuk membuat invoice QRIS.\nCek masa aktif dengan *,ceksewa*.`
                    : `Jalankan *,sewa <nomor_paket>* di dalam grup yang ingin disewa.`)
            );
            return true;
        }
        if (!isGroup) {
            await reply('🏠 Jalankan *,sewa <paket>* di dalam grup tujuan.');
            return true;
        }
        if (!paymentService.isQrisPaymentAvailable()) {
            await reply(`🏠 Paket *${plan.name}* (Rp ${plan.price.toLocaleString('id-ID')}).\nHubungi Owner untuk aktivasi manual dengan *,addsewa ${plan.days}*.`);
            return true;
        }
        try {
            const { invoice, qrImageBuffer, qrUrl, dynamicQris } = await paymentService.createPaymentInvoiceAsync({
                userId: senderId,
                chatId: from,
                type: 'sewa',
                payload: { groupJid: from, days: plan.days, planName: plan.name },
                baseAmount: plan.price,
                description: `Sewa Grup ${plan.name}`
            });
            const caption =
                `🏠 *INVOICE SEWA GRUP*\n📦 *Paket:* ${plan.name}\n\n` +
                paymentService.formatInvoiceCaptionBlock(invoice, {
                    manualNote: `Kirim bukti ke Owner dengan menyebutkan Invoice \`${invoice.id}\`.`
                });
            await paymentService.sendInvoiceQrisMessage({
                sock,
                from,
                msg,
                invoice,
                qrImageBuffer,
                qrUrl,
                dynamicQris,
                title: plan.name,
                subtitle: 'Aktivasi Sewa Bot Grup',
                caption
            });
        } catch (err) {
            await reply(handleUserError('TOPUP:SEWA', err, '❌ Gagal membuat invoice sewa saat ini. Silakan coba lagi nanti.'));
        }
        return true;
    }

    if (cmd === ',ceksewa') {
        const targetGc = body.includes('@g.us') ? body : (isGroup ? from : '');
        if (!targetGc) {
            await reply('🏠 Gunakan perintah ini di grup atau sertakan JID grup.');
            return true;
        }
        const rec = sewaService.getSewa(targetGc);
        if (!rec) {
            await reply('🏠 Grup ini belum terdaftar memiliki masa sewa.');
            return true;
        }
        const remaining = rec.expiresAt - Date.now();
        await reply(
            `🏠 *STATUS SEWA GRUP*\n\n` +
            `• *Paket:* ${rec.planName || '-'}\n` +
            `• *Status:* ${remaining > 0 ? '✅ Aktif' : '❌ Kedaluwarsa'}\n` +
            `• *Sisa Waktu:* ${sewaService.formatRemaining(remaining)}\n` +
            `• *Berakhir:* ${sewaService.formatWib(rec.expiresAt)}`
        );
        return true;
    }

    if (cmd === ',addsewa') {
        if (!isOwner) { await reply('Nn... Khusus Owner.'); return true; }
        const parts = body.split(/\s+/).filter(Boolean);
        const days = parseInt(parts[0], 10);
        const targetGc = parts[1] && parts[1].includes('@g.us') ? parts[1] : (isGroup ? from : '');
        if (!days || days <= 0 || !targetGc) {
            await reply('Format: *,addsewa <jumlah_hari> [groupJid]*');
            return true;
        }
        const rec = sewaService.addSewa(targetGc, days, { addedBy: senderId, planName: `Manual ${days} Hari` });
        await reply(`✅ Sewa grup \`${targetGc}\` ditambah *${days} hari*.\nBerakhir: *${sewaService.formatWib(rec.expiresAt)}*`);
        return true;
    }

    if (cmd === ',delsewa') {
        if (!isOwner) { await reply('Nn... Khusus Owner.'); return true; }
        const targetGc = body.includes('@g.us') ? body : (isGroup ? from : '');
        if (!targetGc) { await reply('Format: *,delsewa [groupJid]*'); return true; }
        const ok = sewaService.removeSewa(targetGc);
        await reply(ok ? `✅ Data sewa grup \`${targetGc}\` dihapus.` : '❌ Data sewa grup tidak ditemukan.');
        return true;
    }

    if (cmd === ',listsewa') {
        if (!isOwner) { await reply('Nn... Khusus Owner.'); return true; }
        const list = sewaService.listSewa();
        if (!list.length) {
            await reply('🏠 Belum ada grup yang terdaftar dalam data sewa.');
            return true;
        }
        const lines = list.map((s, i) => `${i + 1}. \`${s.groupJid}\`\n   ${s.active ? '✅' : '❌'} ${sewaService.formatRemaining(s.remainingMs)} (${sewaService.formatWib(s.expiresAt)})`);
        await reply(`🏠 *DAFTAR SEWA GRUP (${list.length})*\n\n${lines.join('\n')}`);
        return true;
    }

    // ==========================================
    // KIRIM BUKTI TRANSFER
    // ==========================================
    if (textLower.startsWith(',bukti')) {
        if (!state.sesiTopup[senderId] && !state.sesiJadibot[senderId] && !state.sesiPremium[senderId]) { await reply('Nn... Sensei belum memesan paket apapun. Ketik *,topup*, *,jadibot*, atau *,premium* dulu.'); return true; }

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
                    laporan = `🚨 *LAPORAN TRANSAKSI PREMIUM* 🚨\n\n*ID Pembeli:* ${senderId}\n*Total Bayar:* Rp 15.000\n\nNn... Komandan, periksa mutasi rekening. Silakan Reply pesan ini dengan:\n✅ *,acc*\n❌ *,tolak [alasan]*`;
                } else if (state.sesiJadibot[senderId]) {
                    laporan = `🚨 *LAPORAN TRANSAKSI JADIBOT* 🚨\n\n*ID Pembeli:* ${senderId}\n*Total Bayar:* Rp 20.000\n\nNn... Komandan, periksa mutasi rekening. Silakan Reply pesan ini dengan:\n✅ *,acc*\n❌ *,tolak [alasan]*`;
                } else {
                    const paket = state.sesiTopup[senderId];
                    laporan = `🚨 *LAPORAN TRANSAKSI LOGISTIK* 🚨\n\n*ID Pembeli:* ${senderId}\n*Jumlah Token:* ${paket.token}\n*Total Bayar:* Rp ${paket.harga.toLocaleString('id-ID')}\n\nNn... Komandan, periksa mutasi rekening. Silakan Reply pesan ini dengan:\n✅ *,acc*\n❌ *,tolak [alasan]*`;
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
            await reply('Nn... Fotonya mana, Sensei? Harus kirim foto bukti transfer dengan caption *,bukti*.');
        }
        return true;
    }

    // ==========================================
    // ACCAPI / TOLAKAPI (Top-Up PAYG Shiroko API langsung via Invoice ID)
    // ==========================================
    if (cmd === ',accapi' || cmd === ',tolakapi') {
        if (!isOwner) { await reply('Nn... Akses ditolak. Tangan di atas kepala! 🔫'); return true; }
        const parts = body.split(/\s+/).filter(Boolean);
        const invoiceId = parts[0] || '';
        if (!invoiceId) {
            await reply(
                cmd === ',accapi'
                    ? 'Format: *,accapi <invoice_id>*'
                    : 'Format: *,tolakapi <invoice_id> [alasan]*'
            );
            return true;
        }
        const action = cmd === ',accapi' ? 'approve' : 'reject';
        const reason = action === 'reject'
            ? (body.slice(invoiceId.length).trim() || 'Dana tidak masuk / bukti tidak valid.')
            : '';
        const result = await callShirokoApiTopupAction({
            invoiceId,
            action,
            actor: `wa_owner:${senderId}`,
            reason
        });
        await reply(formatShirokoApiTopupReply(action, result, invoiceId, reason));
        return true;
    }

    // ==========================================
    // ACC / TOLAK (Top-Up & Registrasi)
    // ==========================================
    if (textLower === ',acc' || textLower === ',tolak' || textLower.startsWith(',tolak ')) {
        if (!isOwner) { await reply('Nn... Akses ditolak. Tangan di atas kepala! 🔫'); return true; }
        if (!isQuoted) { await reply('Nn... Komandan harus membalas (reply) pesan laporan dari Shiroko.'); return true; }

        const isAcc = textLower === ',acc';
        let alasanTolak = textClean.substring(6).trim() || 'Tidak ada alasan khusus dari komando pusat.';

        const teksLaporan = quotedMsg?.conversation || quotedMsg?.extendedTextMessage?.text || quotedMsg?.imageMessage?.caption || '';

        // Anti-replay: cegah approval/penolakan ganda pada laporan yang sama.
        // Tandai setelah validasi lolos agar laporan yang gagal validasi tidak terkunci permanen.
        const approvalKey = quotedStanzaId || teksLaporan;
        if (approvalKey && state.processedApprovals.has(approvalKey)) {
            await reply('Nn... Laporan ini sudah diproses sebelumnya. Tidak bisa diulang.');
            return true;
        }
        const markProcessed = () => {
            if (approvalKey) state.processedApprovals.add(approvalKey);
        };

        if (teksLaporan.includes('LAPORAN TOP-UP SHIROKO API')) {
            const matchInv = teksLaporan.match(/\*Invoice ID:\*\s*([A-Za-z0-9_-]{4,64})/);
            if (!matchInv) { await reply('Nn... Invoice ID tidak ditemukan di laporan Shiroko API.'); return true; }
            const invoiceId = matchInv[1].trim();
            const action = isAcc ? 'approve' : 'reject';
            const result = await callShirokoApiTopupAction({
                invoiceId,
                action,
                actor: `wa_owner:${senderId}`,
                reason: isAcc ? '' : alasanTolak
            });
            if (result.ok || result.status === 409) {
                markProcessed();
            }
            await reply(formatShirokoApiTopupReply(action, result, invoiceId, isAcc ? '' : alasanTolak));
            return true;
        } else if (teksLaporan.includes('LAPORAN TRANSAKSI LOGISTIK')) {
            const matchId = teksLaporan.match(/\*ID Pembeli:\*\s*([^\n]+)/);
            if (!matchId) { await reply('Nn... Format laporan tidak dikenali.'); return true; }
            const targetJid = normalizeWhatsAppTargetJid(matchId[1].trim());

            // Jangan pernah memakai identifier bebas dari pesan sebagai tujuan
            // pengiriman atau saldo. Laporan harus berisi JID WA (@lid / @s.whatsapp.net) atau nomor WA yang valid.
            if (!targetJid) {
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

                markProcessed();
                if (dbLimit[targetJid] === undefined) dbLimit[targetJid] = JATAH_HARIAN;
                dbLimit[targetJid] += jumlahToken;
                simpanDB();

                await reply(`✅ *TRANSAKSI BERHASIL*\nNn... Top-up disetujui.\n*Target:* ${targetJid}\n*Jumlah:* +${jumlahToken} Token`);
                try { await sock.sendMessage(targetJid, { text: `🏦 *PEMBAYARAN DITERIMA*\n\nNn... Logistik amunisi sebesar *+${jumlahToken} Token* sudah ditambahkan. Saldo: *${dbLimit[targetJid]}*` }); } catch (err) { }
            } else {
                markProcessed();
                await reply(`❌ *TRANSAKSI DITOLAK*\nNn... Laporan dikirim ke target.`);
                try { await sock.sendMessage(targetJid, { text: `⚠️ *PEMBAYARAN DITOLAK*\n\nNn... Dana tidak masuk.\n*Alasan:* ${alasanTolak}` }); } catch (err) { }
            }
        } else if (teksLaporan.includes('PENDAFTARAN USER BARU')) {
            const matchId = teksLaporan.match(/\*ID Pendaftar:\*\s*([^\n]+)/);
            const matchRole = teksLaporan.match(/\*Role Diminta:\*\s*([^\n]+)/);
            const matchNama = teksLaporan.match(/\*Nama:\*\s*([^\n]+)/);

            if (!matchId || !matchRole) { await reply('Nn... Format laporan registrasi tidak dikenali.'); return true; }

            const targetJid = normalizeWhatsAppTargetJid(matchId[1].trim());
            if (!targetJid) { await reply('Nn... ID pendaftar tidak valid.'); return true; }
            const targetRole = matchRole[1].trim().toLowerCase();
            const targetNama = matchNama?.[1] ? matchNama[1].trim() : 'User';

            markProcessed();
            if (isAcc) {
                dbRole[targetJid] = { role: targetRole, nama: targetNama, bank_soal: [] };
                simpanRole();
                await reply(`✅ *REGISTRASI BERHASIL*\nNn... Otoritas diberikan.\n*Target:* ${targetJid}`);
                try { await sock.sendMessage(targetJid, { text: `🎓 *AKSES DIBERIKAN* 🎓\n\nNn... Halo ${targetNama}, Komando Pusat menyetujui aksesmu sebagai *${targetRole.toUpperCase()}*.` }); } catch (err) { }
            } else {
                await reply(`❌ *REGISTRASI DITOLAK*`);
                try { await sock.sendMessage(targetJid, { text: `⚠️ *REGISTRASI DITOLAK*\n\nNn... Maaf, permohonan akses LMS ditolak.\n*Alasan:* ${alasanTolak}` }); } catch (err) { }
            }
        } else if (teksLaporan.includes('LAPORAN TRANSAKSI JADIBOT')) {
            const matchId = teksLaporan.match(/\*ID Pembeli:\*\s*([^\n]+)/);
            if (!matchId) { await reply('Nn... Format laporan jadibot tidak dikenali.'); return true; }
            const targetJid = normalizeWhatsAppTargetJid(matchId[1].trim());
            if (!targetJid) { await reply('Nn... ID pembeli tidak valid.'); return true; }
            const targetKey = getCoreNumber(targetJid);

            markProcessed();
            if (isAcc) {
                const { activateJadibotLicense, simpanJadibot } = require('../config/db');
                const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;
                const activated = activateJadibotLicense(targetKey, THIRTY_DAYS, { ownerIds: [targetJid, targetKey] });
                simpanJadibot();
                
                await reply(`✅ *TRANSAKSI BERHASIL*\nNn... Pembayaran Jadibot disetujui (Aktif 30 Hari + Kuota Khusus Bot ${activated.dailyLimit} token/hari).\n*Target:* ${targetJid}`);
                try { await sock.sendMessage(targetJid, { text: `🎉 *PEMBAYARAN DITERIMA*\n\nNn... Fitur Jadibot milikmu sudah aktif selama 30 hari ke depan!\n🤖 *Bonus Limit Khusus Jadibot:* *${activated.dailyLimit} token/hari* (reset 00:00 WIB, berlaku khusus di nomor yang dijadikan bot).\n\nSilakan ketik *,jadibot* lalu ikuti instruksi untuk pairing.` }); } catch (err) { }
            } else {
                await reply(`❌ *TRANSAKSI DITOLAK*\nNn... Laporan dikirim ke target.`);
                try { await sock.sendMessage(targetJid, { text: `⚠️ *PEMBAYARAN DITOLAK*\n\nNn... Dana Jadibot tidak masuk.\n*Alasan:* ${alasanTolak}` }); } catch (err) { }
            }
        } else if (teksLaporan.includes('LAPORAN TRANSAKSI PREMIUM')) {
            const matchId = teksLaporan.match(/\*ID Pembeli:\*\s*([^\n]+)/);
            if (!matchId) { await reply('Nn... Format laporan premium tidak dikenali.'); return true; }
            const targetJid = normalizeWhatsAppTargetJid(matchId[1].trim());
            if (!targetJid) { await reply('Nn... ID pembeli tidak valid.'); return true; }

            markProcessed();
            if (isAcc) {
                const { dbPremium, simpanPremium, dbLimit, simpanDB } = require('../config/db');
                const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;
                if (!dbPremium[targetJid] || dbPremium[targetJid] < Date.now()) {
                    dbPremium[targetJid] = Date.now() + THIRTY_DAYS;
                } else {
                    dbPremium[targetJid] += THIRTY_DAYS;
                }
                simpanPremium();

                // Naikkan limit ke 300 hanya jika saldo saat ini lebih rendah (jangan hapus saldo top-up).
                if (dbLimit[targetJid] === undefined || dbLimit[targetJid] < 300) {
                    dbLimit[targetJid] = 300;
                    simpanDB();
                }

                
                await reply(`✅ *TRANSAKSI BERHASIL*\nNn... Pembayaran Premium disetujui (Aktif 30 Hari).\n*Target:* ${targetJid}`);
                try { await sock.sendMessage(targetJid, { text: `🎉 *PEMBAYARAN DITERIMA*\n\nNn... Statusmu sekarang menjadi **VIP Premium** selama 30 hari ke depan! Token harianmu telah ditingkatkan ke 300/hari, dengan akses NSFW serta ComfyUI saat server GPU online.\nKetik *,premium* untuk info lebih lanjut.` }); } catch (err) { }
            } else {
                await reply(`❌ *TRANSAKSI DITOLAK*\nNn... Laporan dikirim ke target.`);
                try { await sock.sendMessage(targetJid, { text: `⚠️ *PEMBAYARAN DITOLAK*\n\nNn... Dana Premium tidak masuk.\n*Alasan:* ${alasanTolak}` }); } catch (err) { }
            }
        } else {
            await reply('Nn... Laporan apa ini Komandan? Format tidak sesuai protokol.');
        }
        return true;
    }

    return false;
}

module.exports = { handle, normalizeWhatsAppTargetJid };
