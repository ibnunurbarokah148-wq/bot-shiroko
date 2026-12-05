// ==========================================
// PAYMENT SERVICE — QRIS Invoice, GoBiz Auto-Verify & Canvas Receipt
// ==========================================
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const axios = require('axios');
const QRCode = require('qrcode');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const {
    dbLimit,
    dbPremium,
    dbJadibot,
    dbSaldo,
    dbStoreProducts,
    dbPaymentInvoices,
    getCoreNumber,
    activateJadibotLicense
} = require('../config/db');
const { getAll } = require('../config/database');
const { makeDynamicQris } = require('../utils/qris');
const sewaService = require('./sewa.service');

const GOBIZ_CACHE_PATH = path.join(__dirname, '..', 'data', '.gobiz_cache.json');
let watcherTimer = null;
let pollInFlight = false;

function toWhatsAppJid(identifier) {
    const value = String(identifier || '').trim();
    return value.includes('@') ? value : `${value}@s.whatsapp.net`;
}

function parseQrisDetails(str) {
    if (!str || typeof str !== 'string') return {};
    let pos = 0;
    const tags = {};
    while (pos < str.length - 4) {
        const id = str.slice(pos, pos + 2);
        const len = parseInt(str.slice(pos + 2, pos + 4), 10);
        if (Number.isNaN(len) || len <= 0) break;
        tags[id] = str.slice(pos + 4, pos + 4 + len);
        pos += 4 + len;
    }
    return {
        merchantName: tags['59'] || 'Shiroko Merchant',
        merchantCity: tags['60'] || 'Indonesia',
        postalCode: tags['61'] || '',
        tags
    };
}

function isGobizConfigured() {
    if (String(process.env.GOBIZ_ACCESS_TOKEN || '').trim()) return true;
    return Boolean(
        String(process.env.GOBIZ_EMAIL || '').trim() &&
        String(process.env.GOBIZ_PASSWORD || '').trim()
    );
}

function isAutoVerifyEnabled() {
    return isGobizConfigured() || String(process.env.QRIS_UNIQUE_CODE || '').trim().toLowerCase() === 'true';
}

function extractAmountFromNotificationText(text) {
    const raw = String(text || '').trim();
    if (!raw) return 0;
    const match = raw.match(/(?:Rp\.?|IDR)\s*([0-9][0-9.,]*)/i);
    if (!match) return 0;
    let numStr = match[1].replace(/[.,]00$/, '');
    numStr = numStr.replace(/[.,]/g, '');
    const parsed = parseInt(numStr, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function loadGobizCache() {
    try {
        if (!fs.existsSync(GOBIZ_CACHE_PATH)) return {};
        return JSON.parse(fs.readFileSync(GOBIZ_CACHE_PATH, 'utf8')) || {};
    } catch {
        return {};
    }
}

function saveGobizCache(data) {
    try {
        const dir = path.dirname(GOBIZ_CACHE_PATH);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(GOBIZ_CACHE_PATH, JSON.stringify(data, null, 2));
    } catch {}
}

function listAllInvoices() {
    return getAll('payment_invoices').map(row => {
        try { return JSON.parse(row.data); } catch { return null; }
    }).filter(Boolean);
}

function listPendingInvoices() {
    const now = Date.now();
    return listAllInvoices().filter(inv => inv.status === 'pending' && Number(inv.expiresAt || 0) > now);
}

function listUserInvoices(userId) {
    const core = getCoreNumber(userId);
    return listAllInvoices()
        .filter(inv => getCoreNumber(inv.userId) === core || inv.userId === userId)
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

function pickUniqueCode(baseAmount) {
    const pendingTotals = new Set(listPendingInvoices().map(inv => Number(inv.totalAmount)));
    const candidates = [];
    for (let code = 1; code <= 299; code++) {
        if (!pendingTotals.has(baseAmount + code)) candidates.push(code);
    }
    if (!candidates.length) {
        return Math.floor(Math.random() * 299) + 1;
    }
    return candidates[Math.floor(Math.random() * candidates.length)];
}

function createInvoice({ userId, chatId, type, payload = {}, baseAmount, ttlMs = 15 * 60 * 1000 }) {
    const cleanBase = Math.max(100, Math.round(Number(baseAmount) || 0));
    const now = Date.now();
    const uniqueCode = isAutoVerifyEnabled() ? pickUniqueCode(cleanBase) : 0;
    const totalAmount = cleanBase + uniqueCode;
    const invoiceId = `INV-${now.toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const invoice = {
        id: invoiceId,
        userId,
        chatId: chatId || userId,
        type,
        payload,
        baseAmount: cleanBase,
        uniqueCode,
        totalAmount,
        status: 'pending',
        createdAt: now,
        expiresAt: now + ttlMs
    };
    dbPaymentInvoices[invoiceId] = invoice;

    const staticQris = String(process.env.STATIC_QRIS || '').trim();
    const dynamicQris = staticQris ? makeDynamicQris(staticQris, totalAmount) : '';

    return { invoice, dynamicQris };
}

async function renderQrisCardBuffer({
    qrisString,
    title = 'Pembayaran QRIS',
    subtitle = 'Bot Shiroko Auto Payment',
    baseAmount = 0,
    uniqueCode = 0,
    totalAmount = 0,
    invoiceId = '-',
    expiresAt = Date.now() + 15 * 60 * 1000
}) {
    if (!qrisString) throw new Error('QRIS string kosong.');
    const details = parseQrisDetails(qrisString);
    const qrPng = await QRCode.toBuffer(qrisString, {
        type: 'png',
        width: 340,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: { dark: '#0f172a', light: '#ffffff' }
    });
    const qrImg = await loadImage(qrPng);

    const width = 920;
    const height = 460;
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');

    // Background Shiroko gradient
    const bg = ctx.createLinearGradient(0, 0, width, height);
    bg.addColorStop(0, '#0b132b');
    bg.addColorStop(0.55, '#1c2541');
    bg.addColorStop(1, '#0f3460');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    // Subtle accent bar
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(0, 0, 12, height);

    // QR card panel on right
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(530, 45, 345, 370, 20);
    ctx.fill();
    ctx.drawImage(qrImg, 548, 56, 308, 308);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SCAN QRIS (ALL E-WALLET & BANK)', 702, 392);

    // Left details
    ctx.textAlign = 'left';
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText('ABYDOS PAYMENT GATEWAY', 44, 62);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 30px sans-serif';
    ctx.fillText(String(title).slice(0, 28), 44, 108);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '18px sans-serif';
    ctx.fillText(String(subtitle).slice(0, 42), 44, 138);

    // Info box
    ctx.fillStyle = 'rgba(15, 23, 42, 0.65)';
    ctx.beginPath();
    ctx.roundRect(44, 165, 450, 185, 16);
    ctx.fill();

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '17px sans-serif';
    ctx.fillText(`Merchant  : ${details.merchantName}`, 64, 200);
    ctx.fillText(`Invoice   : ${invoiceId}`, 64, 230);
    ctx.fillText(`Nominal   : Rp ${Number(baseAmount).toLocaleString('id-ID')}`, 64, 260);
    if (uniqueCode > 0) {
        ctx.fillText(`Kode Unik : +Rp ${uniqueCode}`, 64, 290);
    } else {
        ctx.fillText(`Mode      : Verifikasi Manual (,bukti)`, 64, 290);
    }

    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText(`Total: Rp ${Number(totalAmount).toLocaleString('id-ID')}`, 64, 332);

    const expStr = new Date(expiresAt).toLocaleTimeString('id-ID', {
        timeZone: 'Asia/Jakarta',
        hour: '2-digit',
        minute: '2-digit'
    });
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '16px sans-serif';
    ctx.fillText(`Berlaku hingga ${expStr} WIB • Transfer nominal persis`, 44, 395);

    return canvas.toBuffer('image/png');
}

async function getGobizToken() {
    const envToken = String(process.env.GOBIZ_ACCESS_TOKEN || '').trim();
    if (envToken) return envToken;

    const cache = loadGobizCache();
    if (cache.accessToken && (!cache.expiresAt || cache.expiresAt > Date.now() + 60000)) {
        return cache.accessToken;
    }

    const email = String(process.env.GOBIZ_EMAIL || '').trim();
    const password = String(process.env.GOBIZ_PASSWORD || '').trim();
    if (!email || !password) return null;

    try {
        const res = await axios.post('https://api.gobiz.co.id/goid/token', {
            client_id: 'go-biz-web-new',
            grant_type: 'password',
            username: email,
            password
        }, {
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            timeout: 15000
        });
        const token = res.data?.access_token;
        if (!token) return null;
        saveGobizCache({
            accessToken: token,
            refreshToken: res.data?.refresh_token || '',
            expiresAt: Date.now() + ((Number(res.data?.expires_in) || 3600) * 1000)
        });
        return token;
    } catch (err) {
        console.warn('[GOBIZ] Login gagal:', err.response?.status || err.message);
        return null;
    }
}

async function fetchGobizMutations() {
    if (!isGobizConfigured()) return [];
    const token = await getGobizToken();
    if (!token) return [];

    const now = new Date();
    const fromIso = new Date(now.getTime() - 2 * 60 * 60 * 1000).toISOString();
    const toIso = now.toISOString();

    try {
        const res = await axios.post('https://api.gobiz.co.id/journals/search', {
            from: 0,
            size: 30,
            sort: { time: { order: 'desc' } },
            included_categories: { incoming: ['transaction_share', 'action'] },
            query: [
                {
                    op: 'and',
                    clauses: [
                        { field: 'metadata.transaction.transaction_time', op: 'gte', value: fromIso },
                        { field: 'metadata.transaction.transaction_time', op: 'lte', value: toIso }
                    ]
                }
            ]
        }, {
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json',
                'Accept': 'application/json'
            },
            timeout: 15000
        });
        const hits = res.data?.hits || res.data?.data || [];
        return hits.map(item => {
            const amount = Number(
                item?.amount ??
                item?.metadata?.transaction?.gross_amount ??
                item?.metadata?.transaction?.amount ??
                0
            );
            const timeStr = item?.time || item?.metadata?.transaction?.transaction_time || '';
            return {
                id: String(item?.id || item?.reference_id || `${amount}-${timeStr}`),
                amount: Math.round(amount),
                time: timeStr ? Date.parse(timeStr) : Date.now(),
                raw: item
            };
        }).filter(m => m.amount > 0);
    } catch (err) {
        if (err.response?.status === 401) {
            saveGobizCache({});
        }
        console.warn('[GOBIZ] Gagal mengambil mutasi:', err.response?.status || err.message);
        return [];
    }
}

async function confirmInvoice(invoiceId, { sock = null, verifiedBy = 'gobiz' } = {}) {
    const invoice = dbPaymentInvoices[invoiceId];
    if (!invoice) return { ok: false, reason: 'not_found' };
    if (invoice.status !== 'pending') return { ok: false, reason: `already_${invoice.status}`, invoice };

    const updated = {
        ...invoice,
        status: 'paid',
        paidAt: Date.now(),
        verifiedBy
    };
    dbPaymentInvoices[invoiceId] = updated;

    const coreUser = getCoreNumber(invoice.userId) || invoice.userId;
    const payload = invoice.payload || {};
    let fulfillmentText = '';

    if (invoice.type === 'topup') {
        const tokens = Number(payload.token || 0);
        const limitKey = invoice.userId || coreUser;
        const prev = Number(dbLimit[limitKey] || 0);
        dbLimit[limitKey] = prev + tokens;
        fulfillmentText = `🏦 *PEMBAYARAN DITERIMA (${invoiceId})*\n\nNn... Logistik *+${tokens} Token* otomatis ditambahkan! Total token: *${dbLimit[limitKey]}*.`;
    } else if (invoice.type === 'premium') {
        const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;
        const premKey = invoice.userId || coreUser;
        const cur = Number(dbPremium[premKey] || 0);
        dbPremium[premKey] = (cur > Date.now() ? cur : Date.now()) + THIRTY_DAYS;
        if ((dbLimit[premKey] || 0) < 300) dbLimit[premKey] = 300;
        fulfillmentText = `🎉 *VIP PREMIUM AKTIF (${invoiceId})*\n\nNn... Status VIP Premium aktif 30 hari & limit dinaikkan ke minimal 300!`;
    } else if (invoice.type === 'jadibot') {
        const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;
        const activated = activateJadibotLicense(coreUser, THIRTY_DAYS, { ownerIds: [invoice.userId, coreUser] });
        fulfillmentText = `🤖 *LISENSI JADIBOT AKTIF (${invoiceId})*\n\nNn... Lisensi Jadibot aktif selama 30 hari!\n✨ *Bonus Limit Khusus Jadibot:* *${activated.dailyLimit} token/hari* (berlaku khusus di nomor Jadibot-mu, reset 00:00 WIB).\n\nKetik *,jadibot* untuk pairing.`;
    } else if (invoice.type === 'saldo') {
        const addAmt = Number(payload.amount || invoice.baseAmount || 0);
        const prev = Number(dbSaldo[coreUser] || 0);
        dbSaldo[coreUser] = prev + addAmt;
        fulfillmentText = `💰 *TOP-UP SALDO BERHASIL (${invoiceId})*\n\nSaldo toko bertambah *+Rp ${addAmt.toLocaleString('id-ID')}*.\nSaldo saat ini: *Rp ${dbSaldo[coreUser].toLocaleString('id-ID')}*.`;
    } else if (invoice.type === 'sewa') {
        const rec = sewaService.addSewa(payload.groupJid, payload.days || 30, {
            addedBy: invoice.userId,
            planName: payload.planName
        });
        fulfillmentText = `🏠 *SEWA GRUP AKTIF (${invoiceId})*\n\nGrup diperpanjang *${payload.days || 30} hari* hingga *${sewaService.formatWib(rec.expiresAt)}*.`;
    } else if (invoice.type === 'autoorder') {
        const scope = payload.scope || 'GLOBAL';
        const code = String(payload.code || '').toLowerCase();
        const qty = Math.max(1, parseInt(payload.qty, 10) || 1);
        const prods = { ...(dbStoreProducts[scope] || {}) };
        const prod = prods[code];
        if (!prod || !Array.isArray(prod.stock) || prod.stock.length < qty) {
            // Refund ke saldo toko jika stok keburu habis
            dbSaldo[coreUser] = Number(dbSaldo[coreUser] || 0) + Number(invoice.baseAmount || 0);
            fulfillmentText = `⚠️ *STOK HABIS (${invoiceId})*\n\nDana sebesar *Rp ${Number(invoice.baseAmount).toLocaleString('id-ID')}* otomatis dikembalikan ke *,saldo* kamu.`;
        } else {
            const delivered = prod.stock.slice(0, qty);
            prod.stock = prod.stock.slice(qty);
            prods[code] = prod;
            dbStoreProducts[scope] = prods;
            fulfillmentText = `🛒 *AUTO-ORDER BERHASIL (${invoiceId})*\n\n📦 *Produk:* ${prod.name} (x${qty})\n🔑 *Item Pesanan:*\n${delivered.map((s, i) => `${i + 1}. ${s}`).join('\n')}`;
        }
    }

    if (sock && fulfillmentText) {
        const dmTarget = toWhatsAppJid(invoice.userId);
        try {
            await sock.sendMessage(dmTarget, { text: fulfillmentText });
        } catch {}
        if (invoice.chatId && invoice.chatId !== dmTarget && invoice.type !== 'autoorder') {
            try {
                await sock.sendMessage(invoice.chatId, {
                    text: `✅ Invoice *${invoiceId}* telah lunas dan diproses otomatis!`
                });
            } catch {}
        }
    }

    return { ok: true, invoice: updated, fulfillmentText };
}

async function handleWebhookPayload(body = {}, sock = null) {
    const invoiceId = String(body.invoiceId || body.invoice_id || '').trim();
    let amount = Math.round(Number(body.amount || body.totalAmount || 0));
    if (!amount || amount <= 0) {
        const notifText = [body.title, body.text || body.notification || body.message].filter(Boolean).join(' ');
        amount = extractAmountFromNotificationText(notifText);
    }

    if (invoiceId && dbPaymentInvoices[invoiceId]) {
        return confirmInvoice(invoiceId, { sock, verifiedBy: body.source || 'webhook' });
    }
    if (amount > 0) {
        const match = listPendingInvoices().find(inv => Number(inv.totalAmount) === amount);
        if (match) {
            return confirmInvoice(match.id, { sock, verifiedBy: body.source || 'webhook' });
        }
    }
    return { ok: false, reason: 'no_matching_pending_invoice' };
}

function expireOverdueInvoices() {
    const now = Date.now();
    let expiredCount = 0;
    for (const inv of listAllInvoices()) {
        if (inv.status === 'pending' && Number(inv.expiresAt || 0) <= now) {
            dbPaymentInvoices[inv.id] = { ...inv, status: 'expired', expiredAt: now };
            expiredCount++;
        }
    }
    return expiredCount;
}

async function pollMutationsOnce(sock = null) {
    expireOverdueInvoices();
    if (!isGobizConfigured()) return { checked: false, matched: 0 };
    const pending = listPendingInvoices();
    if (!pending.length) return { checked: true, matched: 0, pending: 0 };

    const mutations = await fetchGobizMutations();
    let matched = 0;
    for (const mut of mutations) {
        const inv = pending.find(p =>
            Number(p.totalAmount) === Number(mut.amount) &&
            mut.time >= (p.createdAt - 60000)
        );
        if (inv) {
            const res = await confirmInvoice(inv.id, { sock, verifiedBy: `gobiz:${mut.id}` });
            if (res.ok) matched++;
        }
    }
    return { checked: true, matched, pending: pending.length };
}

function startWatcher(getSockFn) {
    stopWatcher();
    const intervalMs = Math.max(5000, parseInt(process.env.GOBIZ_POLL_INTERVAL_MS || '15000', 10) || 15000);
    watcherTimer = setInterval(async () => {
        if (pollInFlight) return;
        pollInFlight = true;
        try {
            const sock = typeof getSockFn === 'function' ? getSockFn() : null;
            await pollMutationsOnce(sock);
        } catch (err) {
            console.warn('[PAYMENT WATCHER]', err.message);
        } finally {
            pollInFlight = false;
        }
    }, intervalMs);
    if (typeof watcherTimer.unref === 'function') watcherTimer.unref();
}

function stopWatcher() {
    if (watcherTimer) {
        clearInterval(watcherTimer);
        watcherTimer = null;
    }
}

module.exports = {
    parseQrisDetails,
    isGobizConfigured,
    isAutoVerifyEnabled,
    extractAmountFromNotificationText,
    createInvoice,
    renderQrisCardBuffer,
    fetchGobizMutations,
    confirmInvoice,
    handleWebhookPayload,
    expireOverdueInvoices,
    listPendingInvoices,
    listUserInvoices,
    pollMutationsOnce,
    startWatcher,
    stopWatcher
};
