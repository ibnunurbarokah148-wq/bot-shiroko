const assert = require('assert');
const crypto = require('crypto');

process.env.BUATQRIS_ACCOUNT_ID = 'acc_bot_test';
process.env.BUATQRIS_SECRET_TOKEN = 'sk_live_bot_test_secret_123456';
process.env.BUATQRIS_SIGNING_SECRET = 'bq_bot_signing_secret_12345';
process.env.BUATQRIS_FEE_BY = 'buyer';
process.env.BUATQRIS_TEST_MODE = 'false';
process.env.BUATQRIS_SANDBOX_CREDIT_BALANCE = 'false';

const { initDatabase, flushPendingSave } = require('../config/database');
const buatqrisService = require('../services/buatqris.service');
const paymentService = require('../services/payment.service');
const sewaService = require('../services/sewa.service');
const topupCmd = require('../commands/topup');
const premiumCmd = require('../commands/premium');
const jadibotCmd = require('../commands/jadibot');
const storeCmd = require('../commands/store');
const state = require('../config/state');
const {
    dbLimit,
    dbPremium,
    dbSaldo,
    dbJadibot,
    dbStoreProducts,
    dbPaymentInvoices,
    getCoreNumber,
    hasActiveJadibotLicense
} = require('../config/db');

const TINY_PNG_DATA_URI =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

(async () => {
    await initDatabase();

    let txSeq = 200050000000;
    let checkStatusCalls = 0;
    const createdInvIds = [];

    const user1 = '6289900011122@s.whatsapp.net';
    const user2 = '6289900033344@s.whatsapp.net';
    const testGroup = '120363999888777666@g.us';
    const core1 = getCoreNumber(user1);
    const core2 = getCoreNumber(user2);

    const cleanup = () => {
        delete dbLimit[user1];
        delete dbLimit[user2];
        delete dbPremium[user1];
        delete dbSaldo[core1];
        delete dbSaldo[core2];
        delete dbJadibot[core2];
        delete state.sesiTopup[user1];
        delete state.sesiPremium[user1];
        delete state.sesiJadibot[user2];
        sewaService.removeSewa(testGroup);
        if (dbStoreProducts.GLOBAL?.testbq) {
            const copy = { ...dbStoreProducts.GLOBAL };
            delete copy.testbq;
            dbStoreProducts.GLOBAL = copy;
        }
        for (const id of createdInvIds) {
            delete dbPaymentInvoices[id];
        }
    };

    cleanup();

    try {
        buatqrisService.resetStatusCooldownForTest();
        buatqrisService.setBuatQrisFetcherForTest(async (_url, opts) => {
            const params = new URLSearchParams(String(opts.body || ''));
            const action = params.get('action');

            if (action === 'api_create_qris') {
                txSeq += 1;
                const amt = Number(params.get('amount') || 0);
                const fee = Math.round(amt * 0.02);
                const uniq = 21;
                return {
                    ok: true,
                    status: 200,
                    headers: new Map(),
                    text: async () => JSON.stringify({
                        success: true,
                        data: {
                            transaction_id: String(txSeq),
                            amount: amt,
                            total_amount: amt + fee + uniq,
                            amount_uniq: uniq,
                            admin_fee: fee,
                            admin_fee_pct: 2,
                            credit_amount: amt,
                            fee_by: params.get('fee_by') || 'buyer',
                            qris_method: 'qris_one',
                            description: params.get('description'),
                            umkm_name: 'Shiroko Bot Shop',
                            qr_url: `https://app.buatqris.site/poto/qris/${txSeq}.png`,
                            qris_image: TINY_PNG_DATA_URI,
                            payment_url: `https://app.buatqris.site/trx/${txSeq}`,
                            expired_at: new Date(Date.now() + 15 * 60_000).toISOString(),
                            status: 'pending'
                        }
                    })
                };
            }

            if (action === 'api_check_status') {
                checkStatusCalls += 1;
                return {
                    ok: true,
                    status: 200,
                    headers: new Map(),
                    text: async () => JSON.stringify({
                        success: true,
                        data: {
                            transaction_id: params.get('transaction_id'),
                            status: 'pending',
                            amount: 10000,
                            total_amount: 10221
                        }
                    })
                };
            }

            throw new Error(`Unexpected BuatQris action: ${action}`);
        });

        // 1. HMAC verification
        const sampleBody = Buffer.from('{"event":"payment.success"}', 'utf8');
        const validSig = 'sha256=' + crypto.createHmac('sha256', process.env.BUATQRIS_SIGNING_SECRET).update(sampleBody).digest('hex');
        assert.strictEqual(buatqrisService.verifyWebhookSignature(sampleBody, validSig), true);
        assert.strictEqual(buatqrisService.verifyWebhookSignature(sampleBody, 'sha256=invalid'), false);
        assert.strictEqual(paymentService.isBuatQrisConfigured(), true);
        assert.strictEqual(paymentService.isAutoVerifyEnabled(), true);

        const sentMsgs = [];
        const mockSock = {
            sendMessage: async (jid, content) => {
                sentMsgs.push({ jid, content });
                return { key: { id: 'mock-' + sentMsgs.length } };
            }
        };

        // 2. ,beli 1 creates BuatQris invoice and does NOT set legacy state.sesiTopup
        state.sesiTopup[user1] = { stale: true };
        const handledBeli = await topupCmd.handle({
            sock: mockSock,
            msg: { key: { id: 'm-beli' } },
            from: user1,
            senderId: user1,
            isOwner: false,
            isGroup: false,
            textClean: ',beli 1',
            textLower: ',beli 1',
            reply: async () => {}
        });
        assert.strictEqual(handledBeli, true);
        assert.strictEqual(state.sesiTopup[user1], undefined, ',beli via BuatQris tidak boleh menyisakan sesiTopup manual');
        const beliMsg = sentMsgs[sentMsgs.length - 1];
        assert.ok(Buffer.isBuffer(beliMsg.content.image), 'Harus mengirim gambar kartu QRIS');
        assert.ok(beliMsg.content.caption.includes('https://app.buatqris.site/trx/200050000001'));

        const invBeli = paymentService.findInvoiceByExternalTxId('200050000001');
        assert.ok(invBeli);
        createdInvIds.push(invBeli.id);
        assert.strictEqual(invBeli.provider, 'buatqris');
        assert.strictEqual(invBeli.type, 'topup');
        assert.strictEqual(invBeli.totalAmount, 5121);

        // Guard: is_test=true webhook cannot approve non-test invoice
        const sbReject = await paymentService.handleBuatQrisWebhook({
            event: 'payment.success',
            transaction_id: '200050000001',
            status: 'success',
            total_amount: 5121,
            is_test: true
        }, mockSock);
        assert.strictEqual(sbReject.ok, false);
        assert.strictEqual(sbReject.reason, 'sandbox_mismatch');

        // Guard: amount mismatch rejected
        const amtReject = await paymentService.handleBuatQrisWebhook({
            event: 'payment.success',
            transaction_id: '200050000001',
            status: 'success',
            total_amount: 1000,
            is_test: false
        }, mockSock);
        assert.strictEqual(amtReject.ok, false);
        assert.strictEqual(amtReject.reason, 'amount_mismatch');

        // Valid webhook credits 50 tokens ONCE & is idempotent
        const okBeli = await paymentService.handleBuatQrisWebhook({
            event: 'payment.success',
            transaction_id: '200050000001',
            status: 'success',
            total_amount: 5121,
            is_test: false
        }, mockSock);
        assert.strictEqual(okBeli.ok, true);
        assert.strictEqual(dbLimit[user1], 50);

        const dupBeli = await paymentService.handleBuatQrisWebhook({
            event: 'payment.success',
            transaction_id: '200050000001',
            status: 'success',
            total_amount: 5121,
            is_test: false
        }, mockSock);
        assert.strictEqual(dupBeli.ok, false);
        assert.strictEqual(dupBeli.reason, 'already_paid');
        assert.strictEqual(dbLimit[user1], 50);

        // 3. ,premium beli creates BuatQris invoice (not legacy state.sesiPremium) & auto-activates on webhook
        state.sesiPremium[user1] = true;
        const premHandled = await premiumCmd.handle({
            sock: mockSock,
            msg: { key: { id: 'm-prem' } },
            from: user1,
            senderId: user1,
            textLower: ',premium beli',
            reply: async () => {}
        });
        assert.strictEqual(premHandled, true);
        assert.strictEqual(state.sesiPremium[user1], undefined);
        const invPrem = paymentService.findInvoiceByExternalTxId('200050000002');
        assert.ok(invPrem);
        createdInvIds.push(invPrem.id);
        assert.strictEqual(invPrem.type, 'premium');
        assert.strictEqual(invPrem.baseAmount, 15000);

        const okPrem = await paymentService.handleBuatQrisWebhook({
            event: 'payment.success',
            transaction_id: '200050000002',
            status: 'success',
            total_amount: invPrem.totalAmount,
            is_test: false
        }, mockSock);
        assert.strictEqual(okPrem.ok, true);
        assert.ok(dbPremium[user1] > Date.now());
        assert.ok(dbLimit[user1] >= 300);

        // 4. ,jadibot beli creates BuatQris invoice & auto-activates license on webhook
        state.sesiJadibot[user2] = true;
        const jbHandled = await jadibotCmd.handle({
            sock: mockSock,
            msg: { key: { id: 'm-jb' } },
            from: user2,
            senderId: user2,
            isOwner: false,
            textClean: ',jadibot beli',
            textLower: ',jadibot beli',
            reply: async () => {}
        });
        assert.strictEqual(jbHandled, true);
        assert.strictEqual(state.sesiJadibot[user2], undefined);
        const invJb = paymentService.findInvoiceByExternalTxId('200050000003');
        assert.ok(invJb);
        createdInvIds.push(invJb.id);
        assert.strictEqual(invJb.type, 'jadibot');
        assert.strictEqual(invJb.baseAmount, 20000);

        const okJb = await paymentService.handleBuatQrisWebhook({
            event: 'payment.success',
            transaction_id: '200050000003',
            status: 'success',
            total_amount: invJb.totalAmount,
            is_test: false
        }, mockSock);
        assert.strictEqual(okJb.ok, true);
        assert.strictEqual(hasActiveJadibotLicense(user2), true);

        // 5. ,autobeli QRIS fallback uses BuatQris & delivers product automatically
        dbStoreProducts.GLOBAL = {
            ...(dbStoreProducts.GLOBAL || {}),
            testbq: { name: 'Voucher Test', price: 7000, stock: ['CODE-BQ-1'] }
        };
        const storeHandled = await storeCmd.handle({
            sock: mockSock,
            msg: { key: { id: 'm-store' } },
            from: user1,
            senderId: user1,
            isOwner: false,
            isGroup: false,
            textClean: ',autobeli testbq 1',
            textLower: ',autobeli testbq 1',
            reply: async () => {}
        });
        assert.strictEqual(storeHandled, true);
        const invStore = paymentService.findInvoiceByExternalTxId('200050000004');
        assert.ok(invStore);
        createdInvIds.push(invStore.id);
        assert.strictEqual(invStore.type, 'autoorder');

        const okStore = await paymentService.handleBuatQrisWebhook({
            event: 'payment.success',
            transaction_id: '200050000004',
            status: 'success',
            total_amount: invStore.totalAmount,
            is_test: false
        }, mockSock);
        assert.strictEqual(okStore.ok, true);
        assert.ok(sentMsgs.some(m => String(m.content?.text || '').includes('CODE-BQ-1')));

        // 6. ,sewa 1 uses BuatQris & activates group rental
        const sewaHandled = await topupCmd.handle({
            sock: mockSock,
            msg: { key: { id: 'm-sewa' } },
            from: testGroup,
            senderId: user1,
            isOwner: false,
            isGroup: true,
            textClean: ',sewa 1',
            textLower: ',sewa 1',
            reply: async () => {}
        });
        assert.strictEqual(sewaHandled, true);
        const invSewa = paymentService.findInvoiceByExternalTxId('200050000005');
        assert.ok(invSewa);
        createdInvIds.push(invSewa.id);
        assert.strictEqual(invSewa.type, 'sewa');
        const okSewa = await paymentService.handleBuatQrisWebhook({
            event: 'payment.success',
            transaction_id: '200050000005',
            status: 'success',
            total_amount: invSewa.totalAmount,
            is_test: false
        }, mockSock);
        assert.strictEqual(okSewa.ok, true);
        assert.ok(sewaService.getSewa(testGroup)?.expiresAt > Date.now());

        // 7. ,cekinvoice respects 20s rate limit cooldown & payment.expired works
        await topupCmd.handle({
            sock: mockSock,
            msg: { key: { id: 'm-topupsaldo' } },
            from: user1,
            senderId: user1,
            isOwner: false,
            isGroup: false,
            textClean: ',topupsaldo 10000',
            textLower: ',topupsaldo 10000',
            reply: async () => {}
        });
        const invSaldo = paymentService.findInvoiceByExternalTxId('200050000006');
        assert.ok(invSaldo);
        createdInvIds.push(invSaldo.id);

        const cek1Replies = [];
        await topupCmd.handle({
            sock: mockSock,
            from: user1,
            senderId: user1,
            isOwner: false,
            isGroup: false,
            textClean: `,cekinvoice ${invSaldo.id}`,
            textLower: `,cekinvoice ${invSaldo.id.toLowerCase()}`,
            reply: async (t) => cek1Replies.push(t)
        });
        assert.strictEqual(checkStatusCalls, 1);

        const cek2Replies = [];
        await topupCmd.handle({
            sock: mockSock,
            from: user1,
            senderId: user1,
            isOwner: false,
            isGroup: false,
            textClean: `,cekinvoice ${invSaldo.id}`,
            textLower: `,cekinvoice ${invSaldo.id.toLowerCase()}`,
            reply: async (t) => cek2Replies.push(t)
        });
        assert.strictEqual(checkStatusCalls, 1, 'Cek kedua < 20 detik tidak boleh hit upstream');
        assert.ok(cek2Replies[0].includes('coba lagi dalam'), 'Harus menampilkan pesan cooldown');

        const expRes = await paymentService.handleBuatQrisWebhook({
            event: 'payment.expired',
            transaction_id: '200050000006',
            status: 'expired'
        }, mockSock);
        assert.strictEqual(expRes.ok, true);
        assert.strictEqual(dbPaymentInvoices[invSaldo.id].status, 'expired');

        // 8. Sandbox mode (BUATQRIS_TEST_MODE=true) marks paid without modifying balance/tokens & ,testbuatqris works
        process.env.BUATQRIS_TEST_MODE = 'true';
        process.env.BUATQRIS_SANDBOX_CREDIT_BALANCE = 'false';

        const statusReplies = [];
        await topupCmd.handle({
            sock: mockSock,
            from: user1,
            senderId: user1,
            isOwner: true,
            isGroup: false,
            textClean: ',testbuatqris',
            textLower: ',testbuatqris',
            reply: async (t) => statusReplies.push(t)
        });
        assert.ok(/Mode Sandbox:\*?\s*🧪?\s*AKTIF/i.test(statusReplies[0]));

        const tokensBefore = dbLimit[user1];
        await topupCmd.handle({
            sock: mockSock,
            msg: { key: { id: 'm-sb' } },
            from: user1,
            senderId: user1,
            isOwner: false,
            isGroup: false,
            textClean: ',beli 1',
            textLower: ',beli 1',
            reply: async () => {}
        });
        const invSb = paymentService.findInvoiceByExternalTxId('200050000007');
        createdInvIds.push(invSb.id);
        assert.strictEqual(invSb.isTest, true);

        const okSb = await paymentService.handleBuatQrisWebhook({
            event: 'payment.success',
            transaction_id: '200050000007',
            status: 'success',
            total_amount: invSb.totalAmount,
            is_test: true
        }, mockSock);
        assert.strictEqual(okSb.ok, true);
        assert.strictEqual(dbPaymentInvoices[invSb.id].status, 'paid');
        assert.strictEqual(dbPaymentInvoices[invSb.id].verifiedBy, 'buatqris_sandbox');
        assert.strictEqual(dbLimit[user1], tokensBefore, 'Sandbox mode tidak boleh menambah token asli');

        console.log('✅ buatqris-payment.test.js passed!');
    } finally {
        buatqrisService.setBuatQrisFetcherForTest(null);
        buatqrisService.resetStatusCooldownForTest();
        cleanup();
        flushPendingSave();
    }
})().then(() => {
    process.exit(0);
}).catch((err) => {
    console.error('❌ buatqris-payment.test.js failed:', err);
    process.exit(1);
});
