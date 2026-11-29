// ==========================================
// COMMAND: STORE MANUAL GRUP (Tanpa Auto-QRIS)
// Handler: ,list, ,addlist, ,editlist, ,hapuslist, ,addproduk, ,addstok, ,listproduk, ,proses, ,done
// ==========================================
const { dbStoreLists, dbStoreProducts } = require('../config/db');
const groupService = require('../services/group.service');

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

    return false;
}

module.exports = { handle };
