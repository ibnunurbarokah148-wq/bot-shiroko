// ==========================================
// COMMAND: STORE MANUAL GRUP (Tanpa Auto-QRIS)
// Handler: ,list, ,addlist, ,editlist, ,hapuslist, ,addproduk, ,addstok, ,listproduk, ,proses, ,done
// ==========================================
const { dbStoreLists, dbStoreProducts, dbSaldo, getCoreNumber } = require('../config/db');
const groupService = require('../services/group.service');
const paymentService = require('../services/payment.service');

async function handle(ctx) {
    const { sock, from, senderId, isGroup, isOwner, textClean, textLower, reply, isQuoted, quotedText } = ctx;
    const parts = textClean.trim().split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const body = textClean.slice(cmd.length).trim();
    const storeScope = isGroup ? from : 'GLOBAL';

    const canManage = async () => {
        if (isOwner) return true;
        if (!isGroup) return false;
        return groupService.isAdmin(sock, from, senderId).catch(() => false);
    };

    // ,list [key]
    if (cmd === ',list') {
        const listMap = dbStoreLists[storeScope] || {};
        const keys = Object.keys(listMap);
        if (!body) {
            if (!keys.length) { await reply('📋 Daftar list belum ada. Admin dapat menambah dengan *,addlist nama | isi*.'); return true; }
            await reply(`📋 *DAFTAR INFORMASI / KATALOG*\n\n${keys.map((k, i) => `${i + 1}. *${k}*`).join('\n')}\n\nKetik *,list <nama>* untuk melihat detailnya.`);
            return true;
        }
        const matchedKey = keys.find(k => k.toLowerCase() === body.toLowerCase());
        if (!matchedKey) { await reply(`Nn... Item *"${body}"* tidak ditemukan di daftar.`); return true; }
        await reply(`📌 *${matchedKey}*\n\n${listMap[matchedKey]}`);
        return true;
    }

    if (cmd === ',addlist' || cmd === ',editlist') {
        if (!(await canManage())) { await reply('❌ Hanya admin grup atau Owner yang dapat mengubah list.'); return true; }
        const sep = body.indexOf('|');
        if (sep === -1) { await reply(`Format: *${cmd} <nama> | <isi>*`); return true; }
        const key = body.slice(0, sep).trim();
        const val = body.slice(sep + 1).trim();
        if (!key || !val) { await reply('Nama dan isi list tidak boleh kosong.'); return true; }
        const map = { ...(dbStoreLists[storeScope] || {}), [key]: val };
        dbStoreLists[storeScope] = map;
        await reply(`✅ List *"${key}"* berhasil disimpan.`);
        return true;
    }

    if (cmd === ',hapuslist') {
        if (!(await canManage())) { await reply('❌ Hanya admin grup atau Owner yang dapat menghapus list.'); return true; }
        const map = { ...(dbStoreLists[storeScope] || {}) };
        const matchedKey = Object.keys(map).find(k => k.toLowerCase() === body.toLowerCase());
        if (!matchedKey) { await reply(`List *"${body}"* tidak ditemukan.`); return true; }
        delete map[matchedKey];
        dbStoreLists[storeScope] = map;
        await reply(`✅ List *"${matchedKey}"* dihapus.`);
        return true;
    }

    // Produk & Stok Manual
    if (cmd === ',listproduk') {
        const prods = dbStoreProducts[storeScope] || {};
        const entries = Object.entries(prods);
        if (!entries.length) { await reply('🛍️ Katalog produk masih kosong.'); return true; }
        const lines = ['🛍️ *KATALOG PRODUK*', ''];
        for (const [code, p] of entries) {
            lines.push(`• *${p.name}* (\`${code}\`) — *Rp ${Number(p.price || 0).toLocaleString('id-ID')}*`);
            lines.push(`  Stok: *${(p.stock || []).length}* | _${p.desc || '-'}_`);
        }
        await reply(lines.join('\n'));
        return true;
    }

    if (cmd === ',addproduk') {
        if (!(await canManage())) { await reply('❌ Hanya admin/Owner.'); return true; }
        const segs = body.split('|').map(s => s.trim());
        if (segs.length < 3) { await reply('Format: *,addproduk kode | nama | harga | deskripsi*'); return true; }
        const [code, name, priceRaw, ...rest] = segs;
        const price = Number(String(priceRaw).replace(/\D/g, '')) || 0;
        const prods = { ...(dbStoreProducts[storeScope] || {}) };
        prods[code.toLowerCase()] = { name, price, desc: rest.join(' | ') || '', stock: prods[code.toLowerCase()]?.stock || [] };
        dbStoreProducts[storeScope] = prods;
        await reply(`✅ Produk *${name}* (\`${code.toLowerCase()}\`) seharga *Rp ${price.toLocaleString('id-ID')}* disimpan.`);
        return true;
    }

    if (cmd === ',addstok') {
        if (!(await canManage())) { await reply('❌ Hanya admin/Owner.'); return true; }
        const sep = body.indexOf('|');
        if (sep === -1) { await reply('Format: *,addstok kode_produk | data stok*'); return true; }
        const code = body.slice(0, sep).trim().toLowerCase();
        const item = body.slice(sep + 1).trim();
        const prods = { ...(dbStoreProducts[storeScope] || {}) };
        if (!prods[code]) { await reply(`Produk \`${code}\` tidak ditemukan.`); return true; }
        prods[code].stock = [...(prods[code].stock || []), item];
        dbStoreProducts[storeScope] = prods;
        await reply(`✅ Stok produk \`${code}\` bertambah! Total stok: *${prods[code].stock.length}*.`);
        return true;
    }

    // ,proses & ,done
    if ([',proses', ',done'].includes(cmd)) {
        if (!(await canManage())) { await reply('❌ Hanya admin/Owner.'); return true; }
        const isDone = cmd === ',done';
        const nowWib = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' });
        const detail = body || (isQuoted ? quotedText : '') || 'Pesanan Kakak';
        const statusText = isDone
            ? `✅ *PESANAN SELESAI (DONE)*\n\n📦 *Detail:* ${detail.slice(0, 300)}\n🕒 *Waktu:* ${nowWib} WIB\n\nTerima kasih sudah berbelanja! 🙏`
            : `⏳ *PESANAN SEDANG DIPROSES*\n\n📦 *Detail:* ${detail.slice(0, 300)}\n🕒 *Waktu:* ${nowWib} WIB\n\nMohon tunggu sebentar ya kak! ✨`;
        await reply(statusText);
        return true;
    }

    // ,hapusproduk <kode>
    if (cmd === ',hapusproduk') {
        if (!(await canManage())) { await reply('❌ Hanya admin/Owner.'); return true; }
        const code = body.trim().toLowerCase();
        const prods = { ...(dbStoreProducts[storeScope] || {}) };
        if (!code || !prods[code]) { await reply(`Produk \`${code || '-'}\` tidak ditemukan.`); return true; }
        delete prods[code];
        dbStoreProducts[storeScope] = prods;
        await reply(`✅ Produk \`${code}\` dihapus dari katalog.`);
        return true;
    }

    // ,hapusstok <kode> <nomor>
    if (cmd === ',hapusstok') {
        if (!(await canManage())) { await reply('❌ Hanya admin/Owner.'); return true; }
        const [codeRaw, indexRaw] = body.split(/\s+/).filter(Boolean);
        const code = String(codeRaw || '').toLowerCase();
        const idx = parseInt(indexRaw, 10) - 1;
        const prods = { ...(dbStoreProducts[storeScope] || {}) };
        if (!prods[code]) { await reply(`Produk \`${code || '-'}\` tidak ditemukan.`); return true; }
        const stock = [...(prods[code].stock || [])];
        if (!Number.isInteger(idx) || idx < 0 || idx >= stock.length) {
            await reply(`Format: *,hapusstok <kode> <nomor_urutan>* (1..${stock.length || 1}).`);
            return true;
        }
        stock.splice(idx, 1);
        prods[code].stock = stock;
        dbStoreProducts[storeScope] = prods;
        await reply(`✅ Stok ke-${idx + 1} produk \`${code}\` dihapus. Sisa stok: *${stock.length}*.`);
        return true;
    }

    // ,addsaldo & ,kurangsaldo (Owner)
    if (cmd === ',addsaldo' || cmd === ',kurangsaldo') {
        if (!isOwner) { await reply('❌ Khusus Owner.'); return true; }
        const mentioned = ctx.mentionedJid?.[0];
        const segs = body.split(/\s+/).filter(Boolean);
        const amountRaw = segs.length >= 2 ? segs[segs.length - 1] : '';
        const targetRaw = mentioned || segs[0];
        const targetCore = getCoreNumber(targetRaw);
        const amount = parseInt(String(amountRaw).replace(/\D/g, ''), 10);
        if (!targetCore || !Number.isFinite(amount) || amount <= 0) {
            await reply(`Format: *${cmd} <@user|nomor> <nominal>*`);
            return true;
        }
        const current = Number(dbSaldo[targetCore] || 0);
        if (cmd === ',addsaldo') {
            dbSaldo[targetCore] = current + amount;
            await reply(`✅ Saldo \`${targetCore}\` ditambah *+Rp ${amount.toLocaleString('id-ID')}*.\nTotal saldo: *Rp ${dbSaldo[targetCore].toLocaleString('id-ID')}*.`);
        } else {
            if (current < amount) {
                await reply(`❌ Saldo \`${targetCore}\` hanya Rp ${current.toLocaleString('id-ID')}.`);
                return true;
            }
            dbSaldo[targetCore] = current - amount;
            await reply(`✅ Saldo \`${targetCore}\` dikurangi *-Rp ${amount.toLocaleString('id-ID')}*.\nSisa saldo: *Rp ${dbSaldo[targetCore].toLocaleString('id-ID')}*.`);
        }
        return true;
    }

    // ,autobeli <kode> [qty]
    if ([',autobeli', ',autoorder', ',beliproduk'].includes(cmd)) {
        const segs = body.split(/\s+/).filter(Boolean);
        const code = String(segs[0] || '').toLowerCase();
        const qty = Math.max(1, Math.min(20, parseInt(segs[1], 10) || 1));
        if (!code) {
            await reply('🛒 Format: *,autobeli <kode_produk> [jumlah]*\nLihat daftar produk dengan *,listproduk*.');
            return true;
        }
        const prods = { ...(dbStoreProducts[storeScope] || {}) };
        const prod = prods[code];
        if (!prod) {
            await reply(`❌ Produk \`${code}\` tidak ditemukan. Cek *,listproduk*.`);
            return true;
        }
        const stock = Array.isArray(prod.stock) ? prod.stock : [];
        if (stock.length < qty) {
            await reply(`❌ Stok produk *${prod.name}* tidak cukup (tersedia: ${stock.length}, diminta: ${qty}).`);
            return true;
        }
        const unitPrice = Number(prod.price || 0);
        const total = unitPrice * qty;
        const coreSender = getCoreNumber(senderId) || senderId;
        const currentSaldo = Number(dbSaldo[coreSender] || 0);

        if (currentSaldo >= total) {
            const delivered = stock.slice(0, qty);
            prod.stock = stock.slice(qty);
            prods[code] = prod;
            dbStoreProducts[storeScope] = prods;
            dbSaldo[coreSender] = currentSaldo - total;

            const dmText =
                `🛒 *PESANAN AUTO-ORDER BERHASIL*\n\n` +
                `• *Produk:* ${prod.name} (\`${code}\`)\n` +
                `• *Jumlah:* ${qty}x\n` +
                `• *Total:* Rp ${total.toLocaleString('id-ID')}\n` +
                `• *Sisa Saldo:* Rp ${dbSaldo[coreSender].toLocaleString('id-ID')}\n\n` +
                `🔑 *Data / Stok:*\n${delivered.map((item, i) => `${i + 1}. ${item}`).join('\n')}`;

            try {
                await sock.sendMessage(senderId, { text: dmText });
            } catch {}

            if (isGroup) {
                await reply(`✅ Pembelian *${prod.name} (x${qty})* berhasil! Detail produk telah dikirim ke chat pribadi (PM) kamu. Sisa saldo: *Rp ${dbSaldo[coreSender].toLocaleString('id-ID')}*.`);
            } else {
                await reply(dmText);
            }
            return true;
        }

        if (paymentService.isQrisPaymentAvailable() && total > 0) {
            try {
                const { invoice, qrImageBuffer, qrUrl, dynamicQris } = await paymentService.createPaymentInvoiceAsync({
                    userId: senderId,
                    chatId: from,
                    type: 'autoorder',
                    payload: { scope: storeScope, code, qty },
                    baseAmount: total,
                    description: `Auto-Order ${prod.name} (x${qty})`
                });
                const caption =
                    `🛒 *INVOICE AUTO-ORDER*\nSaldo tidak cukup (saldo: Rp ${currentSaldo.toLocaleString('id-ID')}).\n` +
                    `📦 *Produk:* ${prod.name} (x${qty})\n\n` +
                    paymentService.formatInvoiceCaptionBlock(invoice, {
                        manualNote: `Kirim bukti ke Owner dengan menyebutkan Invoice \`${invoice.id}\`.`
                    });
                await paymentService.sendInvoiceQrisMessage({
                    sock,
                    from,
                    msg: ctx.msg,
                    invoice,
                    qrImageBuffer,
                    qrUrl,
                    dynamicQris,
                    title: `${prod.name} (x${qty})`,
                    subtitle: `Auto-Order Toko (${code})`,
                    caption
                });
                return true;
            } catch {}
        }

        await reply(`❌ Saldo tidak mencukupi (dibutuhkan *Rp ${total.toLocaleString('id-ID')}*, saldo kamu *Rp ${currentSaldo.toLocaleString('id-ID')}*).\nIsi saldo dulu via *,topupsaldo ${total}* atau hubungi Owner.`);
        return true;
    }

    return false;
}

module.exports = { handle };
