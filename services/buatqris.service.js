// ==========================================
// BUATQRIS OPEN API CLIENT SERVICE
// ==========================================
const crypto = require('crypto');
const axios = require('axios');

const STATUS_COOLDOWN_MS = 20_000;
const REQUEST_TIMEOUT_MS = 15_000;

let customFetcher = null;
const statusCooldownMap = new Map();

function parseBool(raw, defaultValue = false) {
    if (raw === undefined || raw === null || raw === '') return defaultValue;
    return ['1', 'true', 'yes', 'on'].includes(String(raw).trim().toLowerCase());
}

function getBuatQrisConfig() {
    const baseUrl = String(process.env.BUATQRIS_BASE_URL || 'https://api.buatqris.site').trim().replace(/\/+$/, '');
    const accountId = String(process.env.BUATQRIS_ACCOUNT_ID || '').trim();
    const secretToken = String(process.env.BUATQRIS_SECRET_TOKEN || '').trim();
    const signingSecret = String(process.env.BUATQRIS_SIGNING_SECRET || '').trim();
    const rawFeeBy = String(process.env.BUATQRIS_FEE_BY || 'buyer').trim().toLowerCase();
    const feeBy = ['user', 'buyer'].includes(rawFeeBy) ? rawFeeBy : 'buyer';
    return {
        baseUrl,
        accountId,
        secretToken,
        signingSecret,
        feeBy,
        method: String(process.env.BUATQRIS_METHOD || '').trim(),
        qrisName: String(process.env.BUATQRIS_QRIS_NAME || '').trim(),
        callbackUrl: String(process.env.BUATQRIS_CALLBACK_URL || '').trim(),
        testMode: parseBool(process.env.BUATQRIS_TEST_MODE, false),
        sandboxCreditBalance: parseBool(process.env.BUATQRIS_SANDBOX_CREDIT_BALANCE, false),
        enabled: Boolean(accountId && secretToken)
    };
}

function isBuatQrisConfigured() {
    return getBuatQrisConfig().enabled;
}

function setBuatQrisFetcherForTest(fn) {
    customFetcher = typeof fn === 'function' ? fn : null;
}

function resetStatusCooldownForTest() {
    statusCooldownMap.clear();
}

function verifyWebhookSignature(rawBody, signatureHeader, signingSecret = getBuatQrisConfig().signingSecret) {
    const secret = String(signingSecret || '').trim();
    const sig = String(signatureHeader || '').trim();
    if (!secret || !sig || !rawBody) return false;

    const payloadBuf = Buffer.isBuffer(rawBody)
        ? rawBody
        : Buffer.from(String(rawBody), 'utf8');
    if (!payloadBuf.length) return false;

    const expected = `sha256=${crypto.createHmac('sha256', secret).update(payloadBuf).digest('hex')}`;
    const expectedBuf = Buffer.from(expected, 'utf8');
    const sigBuf = Buffer.from(sig, 'utf8');
    if (expectedBuf.length !== sigBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, sigBuf);
}

async function postForm(action, params) {
    const cfg = getBuatQrisConfig();
    if (!cfg.enabled) {
        throw new Error('BuatQris account_id atau secret_token belum dikonfigurasi.');
    }

    const form = new URLSearchParams();
    form.set('action', action);
    form.set('account_id', cfg.accountId);
    form.set('secret_token', cfg.secretToken);
    for (const [k, v] of Object.entries(params || {})) {
        if (v !== undefined && v !== null && v !== '') {
            form.set(k, String(v));
        }
    }

    if (customFetcher) {
        const res = await customFetcher(cfg.baseUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                Accept: 'application/json'
            },
            body: form.toString()
        });
        const text = await res.text();
        let json = {};
        try {
            json = text ? JSON.parse(text) : {};
        } catch {}
        return { status: res.status, ok: res.ok, headers: res.headers, json };
    }

    const res = await axios.post(cfg.baseUrl, form.toString(), {
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json'
        },
        timeout: REQUEST_TIMEOUT_MS,
        validateStatus: () => true
    });

    return {
        status: res.status,
        ok: res.status >= 200 && res.status < 300,
        headers: res.headers || {},
        json: typeof res.data === 'object' && res.data !== null ? res.data : {}
    };
}

async function createQris(options = {}) {
    const cfg = getBuatQrisConfig();
    const amount = Math.round(Number(options.amount || 0));
    if (!Number.isFinite(amount) || amount < 1000) {
        throw new Error('Nominal QRIS BuatQris minimal Rp 1.000.');
    }

    const feeByRaw = String(options.feeBy || cfg.feeBy || 'buyer').trim().toLowerCase();
    const feeBy = ['user', 'buyer'].includes(feeByRaw) ? feeByRaw : 'buyer';
    const isTest = options.test !== undefined ? Boolean(options.test) : Boolean(cfg.testMode);

    const params = {
        amount: String(amount),
        description: String(options.description || 'Pembayaran Bot Shiroko').trim().slice(0, 100),
        fee_by: feeBy
    };

    const method = String(options.method ?? cfg.method ?? '').trim();
    if (method) params.qris_method = method;

    const qrisName = String(options.qrisName ?? cfg.qrisName ?? '').trim();
    if (qrisName) params.qris_name = qrisName;

    const callbackUrl = String(options.callbackUrl ?? cfg.callbackUrl ?? '').trim();
    if (callbackUrl) params.callback_url = callbackUrl;

    if (isTest) params.test = '1';
    if (options.appName) params.app_name = String(options.appName).slice(0, 64);

    const { status, ok, json } = await postForm('api_create_qris', params);
    if (!ok || !json?.success || !json?.data?.transaction_id) {
        throw new Error(json?.message || `BuatQris api_create_qris gagal (HTTP ${status}).`);
    }

    const d = json.data;
    const parsedExp = d.expired_at ? Date.parse(d.expired_at) : NaN;
    const fallbackExp = Date.now() + 15 * 60_000;

    return {
        transactionId: String(d.transaction_id),
        amount: Math.round(Number(d.amount ?? amount)),
        totalAmount: Math.round(Number(d.total_amount ?? d.amount ?? amount)),
        uniqueCode: Math.max(0, Math.round(Number(d.amount_uniq || 0))),
        adminFee: Math.max(0, Math.round(Number(d.admin_fee || 0))),
        adminFeePct: Number(d.admin_fee_pct || 0),
        creditAmount: Math.max(0, Math.round(Number(d.credit_amount ?? d.amount ?? amount))),
        feeBy: String(d.fee_by || feeBy),
        qrisMethod: String(d.qris_method || ''),
        umkmName: String(d.umkm_name || 'Shiroko Merchant'),
        qrUrl: String(d.qr_url || ''),
        qrisImage: String(d.qris_image || ''),
        paymentUrl: String(d.payment_url || ''),
        expiredAt: Number.isFinite(parsedExp) ? parsedExp : fallbackExp,
        status: String(d.status || 'pending').toLowerCase(),
        isTest
    };
}

async function checkStatus(transactionId) {
    const txId = String(transactionId || '').trim();
    if (!txId) return { ok: false, message: 'transaction_id kosong.' };

    const now = Date.now();
    const blockedUntil = statusCooldownMap.get(txId) || 0;
    if (blockedUntil > now) {
        const retryAfterSec = Math.max(1, Math.ceil((blockedUntil - now) / 1000));
        return {
            ok: false,
            rateLimited: true,
            retryAfterSec,
            message: `Tunggu ${retryAfterSec} detik sebelum mengecek status lagi.`
        };
    }

    statusCooldownMap.set(txId, now + STATUS_COOLDOWN_MS);

    try {
        const { status, ok, headers, json } = await postForm('api_check_status', { transaction_id: txId });
        if (status === 429 || json?.error === 'rate_limited') {
            const headerRetry = typeof headers?.get === 'function' ? headers.get('retry-after') : headers?.['retry-after'];
            const retrySec = Math.max(1, Math.ceil(Number(json?.retry_after || headerRetry || 20)));
            statusCooldownMap.set(txId, Date.now() + retrySec * 1000);
            return {
                ok: false,
                rateLimited: true,
                retryAfterSec: retrySec,
                message: json?.message || `Rate limited. Coba lagi dalam ${retrySec} detik.`
            };
        }

        if (!ok || !json?.success || !json?.data) {
            return {
                ok: false,
                rateLimited: false,
                message: json?.message || `Gagal memeriksa status transaksi (HTTP ${status}).`
            };
        }

        const d = json.data;
        return {
            ok: true,
            data: {
                transactionId: String(d.transaction_id || txId),
                status: String(d.status || 'pending').toLowerCase(),
                amount: Math.round(Number(d.amount || 0)),
                totalAmount: Math.round(Number(d.total_amount || 0)),
                adminFee: Math.max(0, Math.round(Number(d.admin_fee || 0))),
                creditAmount: Math.max(0, Math.round(Number(d.credit_amount || 0))),
                qrisMethod: String(d.qris_method || ''),
                updatedAt: String(d.updated_at || '')
            }
        };
    } catch (err) {
        return { ok: false, rateLimited: false, message: err.message };
    }
}

async function decodeQrisImageToBuffer(qrisImage, qrUrl) {
    const rawDataUri = String(qrisImage || '').trim();
    const match = rawDataUri.match(/^data:image\/[a-z0-9.+-]+;base64,([A-Za-z0-9+/=\s]+)$/i);
    if (match) {
        const buf = Buffer.from(match[1].replace(/\s+/g, ''), 'base64');
        if (buf.length > 0) return buf;
    }

    const cleanUrl = String(qrUrl || '').trim();
    if (/^https?:\/\//i.test(cleanUrl)) {
        try {
            const res = await axios.get(cleanUrl, {
                responseType: 'arraybuffer',
                timeout: 10_000,
                validateStatus: (s) => s >= 200 && s < 300
            });
            const buf = Buffer.from(res.data);
            if (buf.length > 0) return buf;
        } catch {}
    }

    return null;
}

module.exports = {
    STATUS_COOLDOWN_MS,
    getBuatQrisConfig,
    isBuatQrisConfigured,
    setBuatQrisFetcherForTest,
    resetStatusCooldownForTest,
    verifyWebhookSignature,
    createQris,
    checkStatus,
    decodeQrisImageToBuffer
};
