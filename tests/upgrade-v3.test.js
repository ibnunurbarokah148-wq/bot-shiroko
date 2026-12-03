const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { proto } = require('@whiskeysockets/baileys');

const botRoot = path.join(__dirname, '..');

function collectJsFiles(dir, ignored = new Set(['node_modules', '.git', 'auth_session', 'temp', 'tmp'])) {
    const out = [];
    if (!fs.existsSync(dir)) return out;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (ignored.has(entry.name) || entry.name.startsWith('.')) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...collectJsFiles(full, ignored));
        else if (entry.isFile() && entry.name.endsWith('.js')) out.push(full);
    }
    return out;
}

function createSilentWavBuffer(durationSec = 1, sampleRate = 16000) {
    const numSamples = Math.floor(durationSec * sampleRate);
    const dataSize = numSamples * 2;
    const buf = Buffer.alloc(44 + dataSize);
    buf.write('RIFF', 0);
    buf.writeUInt32LE(36 + dataSize, 4);
    buf.write('WAVE', 8);
    buf.write('fmt ', 12);
    buf.writeUInt32LE(16, 16);
    buf.writeUInt16LE(1, 20);
    buf.writeUInt16LE(1, 22);
    buf.writeUInt32LE(sampleRate, 24);
    buf.writeUInt32LE(sampleRate * 2, 28);
    buf.writeUInt16LE(2, 32);
    buf.writeUInt16LE(16, 34);
    buf.write('data', 36);
    buf.writeUInt32LE(dataSize, 40);
    for (let i = 0; i < numSamples; i++) {
        const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 8000);
        buf.writeInt16LE(sample, 44 + i * 2);
    }
    return buf;
}

function makeMockSock() {
    const sent = [];
    const relayed = [];
    return {
        user: { id: '628111111111:1@s.whatsapp.net' },
        sent,
        relayed,
        sendMessage: async (jid, content, opts) => {
            const msg = { key: { id: `MSG-${sent.length + 1}`, remoteJid: jid }, message: content, opts };
            sent.push({ jid, content, opts });
            return msg;
        },
        relayMessage: async (jid, message, opts) => {
            relayed.push({ jid, message, opts });
            return { key: { id: `REL-${relayed.length}` } };
        },
        groupMetadata: async (gid) => ({
            id: gid,
            subject: 'Grup Test v3',
            participants: [
                { id: '628111111111:1@s.whatsapp.net', admin: 'admin' },
                { id: '628999000111@s.whatsapp.net', admin: 'admin' },
                { id: '628999000222@s.whatsapp.net', admin: null }
            ]
        })
    };
}

function makeCtx(sock, textClean, { from = '628999000111@s.whatsapp.net', senderId = '628999000111@s.whatsapp.net', isOwner = false } = {}) {
    const replies = [];
    return {
        sock,
        from,
        senderId,
        isGroup: from.endsWith('@g.us'),
        isOwner,
        text: textClean,
        textClean,
        textLower: textClean.toLowerCase(),
        msgType: 'conversation',
        normalizedMessage: { conversation: textClean },
        msg: { key: { id: 'IN-1', remoteJid: from }, message: { conversation: textClean }, pushName: 'TesterV3' },
        isQuoted: false,
        quotedMsg: null,
        quotedType: null,
        quotedText: '',
        quotedParticipant: senderId,
        mentionedJid: [],
        replies,
        reply: async (txt) => { replies.push(txt); return sock.sendMessage(from, { text: txt }); },
        downloadMediaBaileys: async () => Buffer.from([])
    };
}

async function run() {
    console.log('1. Checking JS syntax across bot-iseng...');
    for (const file of collectJsFiles(botRoot)) {
        const res = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
        assert.strictEqual(res.status, 0, `Syntax error in ${file}: ${res.stderr}`);
    }

    console.log('2. Initializing SQLite & checking v3 tables/proxies...');
    const database = require('../config/database');
    await database.initDatabase();
    const db = require('../config/db');
    const testUser = '8999000777';
    const testUserJid = '628999000777@s.whatsapp.net';
    const testGroup = '120363999999777@g.us';

    db.dbSaldo[testUser] = 50000;
    assert.strictEqual(db.dbSaldo[testUser], 50000);
    db.dbGroupSewa[testGroup] = { expiresAt: Date.now() + 86400000 };
    assert(db.dbGroupSewa[testGroup].expiresAt > Date.now());
    db.dbUserNotes[testUser] = { items: [{ title: 'Test', content: 'Isi' }] };
    assert.strictEqual(db.dbUserNotes[testUser].items.length, 1);
    db.dbBirthdays[testUser] = { day: 1, month: 1, name: 'Test' };
    assert.strictEqual(db.dbBirthdays[testUser].day, 1);
    db.dbBroadcastSubs[testGroup] = { enabled: true, chatId: testGroup };
    assert.strictEqual(db.dbBroadcastSubs[testGroup].enabled, true);

    console.log('3. Testing payment.service.js (QRIS parse, invoice, card, confirm, webhook)...');
    const paymentService = require('../services/payment.service');
    const sewaService = require('../services/sewa.service');
    const mockSock = makeMockSock();

    const sampleStaticQris = '0002010102115204549953033605802ID5913Shiroko Merch6007Jakarta6105101106304ABCD';
    const parsedQris = paymentService.parseQrisDetails(sampleStaticQris);
    assert.strictEqual(parsedQris.merchantName, 'Shiroko Merch');
    assert.strictEqual(parsedQris.merchantCity, 'Jakarta');

    const prevGobiz = process.env.GOBIZ_ACCESS_TOKEN;
    const prevQris = process.env.STATIC_QRIS;
    const prevUniqueCode = process.env.QRIS_UNIQUE_CODE;
    process.env.GOBIZ_ACCESS_TOKEN = 'dummy-token-for-uniquecode-test';
    process.env.STATIC_QRIS = sampleStaticQris;
    const createdIds = [];
    try {
        const inv1 = paymentService.createInvoice({ userId: testUserJid, chatId: testUserJid, type: 'saldo', payload: { amount: 10000 }, baseAmount: 10000 });
        const inv2 = paymentService.createInvoice({ userId: testUserJid, chatId: testUserJid, type: 'saldo', payload: { amount: 10000 }, baseAmount: 10000 });
        createdIds.push(inv1.invoice.id, inv2.invoice.id);
        assert.notStrictEqual(inv1.invoice.totalAmount, inv2.invoice.totalAmount, 'Unique code collision must be avoided');

        const cardPng = await paymentService.renderQrisCardBuffer({
            qrisString: inv1.dynamicQris,
            title: 'Top-Up Saldo',
            subtitle: 'Test Card',
            baseAmount: inv1.invoice.baseAmount,
            uniqueCode: inv1.invoice.uniqueCode,
            totalAmount: inv1.invoice.totalAmount,
            invoiceId: inv1.invoice.id,
            expiresAt: inv1.invoice.expiresAt
        });
        assert(Buffer.isBuffer(cardPng) && cardPng.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])));

        const prevLimit = db.dbLimit[testUserJid] || 0;
        const invTopup = paymentService.createInvoice({ userId: testUserJid, chatId: testUserJid, type: 'topup', payload: { token: 50 }, baseAmount: 5000 });
        createdIds.push(invTopup.invoice.id);
        const c1 = await paymentService.confirmInvoice(invTopup.invoice.id, { sock: mockSock });
        assert.strictEqual(c1.ok, true);
        assert.strictEqual(db.dbLimit[testUserJid], prevLimit + 50);
        const c2 = await paymentService.confirmInvoice(invTopup.invoice.id, { sock: mockSock });
        assert.strictEqual(c2.ok, false, 'Confirming twice must be idempotent');

        const whRes = await paymentService.handleWebhookPayload({ amount: inv2.invoice.totalAmount }, mockSock);
        assert.strictEqual(whRes.ok, true);
        assert.strictEqual(db.dbSaldo[testUser], 60000);

        // Test MacroDroid DANA notification parser & QRIS_UNIQUE_CODE=true without GoBiz
        assert.strictEqual(paymentService.extractAmountFromNotificationText('Anda menerima Rp 15.137 dari BUDI'), 15137);
        assert.strictEqual(paymentService.extractAmountFromNotificationText('Dana masuk Rp5.042,00'), 5042);
        assert.strictEqual(paymentService.extractAmountFromNotificationText('Pembayaran QRIS sebesar IDR 25,188.00 berhasil'), 25188);

        process.env.GOBIZ_ACCESS_TOKEN = '';
        process.env.QRIS_UNIQUE_CODE = 'true';
        const invMacro = paymentService.createInvoice({ userId: testUserJid, chatId: testUserJid, type: 'saldo', payload: { amount: 20000 }, baseAmount: 20000 });
        createdIds.push(invMacro.invoice.id);
        assert(invMacro.invoice.uniqueCode > 0, 'QRIS_UNIQUE_CODE=true must generate unique code without GoBiz');
        const formattedAmt = invMacro.invoice.totalAmount.toLocaleString('id-ID');
        const macroRes = await paymentService.handleWebhookPayload({
            title: 'DANA',
            text: `Anda menerima Rp ${formattedAmt} dari Sensei`
        }, mockSock);
        assert.strictEqual(macroRes.ok, true);
        assert.strictEqual(db.dbSaldo[testUser], 80000);
    } finally {
        process.env.GOBIZ_ACCESS_TOKEN = prevGobiz || '';
        process.env.STATIC_QRIS = prevQris || '';
        process.env.QRIS_UNIQUE_CODE = prevUniqueCode || '';
    }

    console.log('4. Testing Auto-Order Store & Sewa Grup...');
    const store = require('../commands/store');
    await store.handle(makeCtx(mockSock, ',addproduk v3item | Voucher V3 | 15000 | Item test', { from: testGroup, isOwner: true }));
    await store.handle(makeCtx(mockSock, ',addstok v3item | KODE-AAA-111', { from: testGroup, isOwner: true }));
    await store.handle(makeCtx(mockSock, ',addstok v3item | KODE-BBB-222', { from: testGroup, isOwner: true }));

    const buyCtx = makeCtx(mockSock, ',autobeli v3item 1', { from: testGroup, senderId: testUserJid });
    assert.strictEqual(await store.handle(buyCtx), true);
    assert.strictEqual(db.dbSaldo[testUser], 65000);
    assert.strictEqual(db.dbStoreProducts[testGroup].v3item.stock.length, 1);
    assert(mockSock.sent.some(s => s.jid === testUserJid && String(s.content.text).includes('KODE-AAA-111')));

    await store.handle(makeCtx(mockSock, ',hapusstok v3item 1', { from: testGroup, isOwner: true }));
    assert.strictEqual(db.dbStoreProducts[testGroup].v3item.stock.length, 0);
    await store.handle(makeCtx(mockSock, ',hapusproduk v3item', { from: testGroup, isOwner: true }));
    assert.strictEqual(db.dbStoreProducts[testGroup].v3item, undefined);

    console.log('5. Testing sewa.service.js...');
    const sewaRec = sewaService.addSewa(testGroup, 7, { addedBy: testUserJid, planName: '7 Hari' });
    assert(sewaRec.expiresAt > Date.now());
    assert(sewaService.listSewa().some(s => s.groupJid === testGroup));
    // Trigger 24h warning check
    db.dbGroupSewa[testGroup] = { ...sewaRec, expiresAt: Date.now() + 2 * 60 * 60 * 1000, warned24h: false };
    const tickRes = await sewaService.tickSewaExpiry(mockSock);
    assert(tickRes.warned >= 1);

    console.log('6. Testing 21 HTML5 mini-games & Baileys proto round-trip...');
    const htmlGamesService = require('../services/html-games.service');
    const htmlGamesCmd = require('../commands/html-games');
    assert.strictEqual(htmlGamesService.HTML_GAMES.length, 21);
    for (const g of htmlGamesService.HTML_GAMES) {
        assert(fs.existsSync(htmlGamesService.getGameHtmlPath(g.id)), `Missing HTML game ${g.id}`);
    }
    const relay = htmlGamesService.buildGameRelay(testGroup, { title: 'Shiroko 2048', html: '<div>game</div>' });
    const protoMsg = proto.Message.fromObject(relay.content);
    const encoded = proto.Message.encode(protoMsg).finish();
    const decoded = proto.Message.decode(encoded);
    assert(decoded.botForwardedMessage?.message?.richResponseMessage?.unifiedResponse?.data);
    const arcadeCtx = makeCtx(mockSock, ',arcade', { from: testGroup });
    assert.strictEqual(await htmlGamesCmd.handle(arcadeCtx), true);
    assert(arcadeCtx.replies[0].includes('21 GAME'));
    assert.strictEqual(await htmlGamesCmd.handle(makeCtx(mockSock, ',2048', { from: testGroup })), true);
    assert(mockSock.relayed.length >= 1);

    console.log('7. Testing Smart UX (DidYouMean, Wrong-Prefix Notice, Auto-DL, Auto-Sticker toggles)...');
    const messageHandler = require('../handlers/message');
    const groupCmd = require('../commands/group');
    const groupService = require('../services/group.service');
    const dym = messageHandler.findDidYouMean(',stikr', false);
    assert(dym && dym.cmd === ',stiker', `Expected ,stiker suggestion, got ${JSON.stringify(dym)}`);
    assert.strictEqual(messageHandler.findDidYouMean('halo shiroko', false), null);
    const wpDot = messageHandler.detectWrongPrefix('.menu', false);
    assert(wpDot && wpDot.prefix === '.' && wpDot.suggestedCmd === ',menu', `Expected .menu -> ,menu, got ${JSON.stringify(wpDot)}`);
    const wpDotArgs = messageHandler.detectWrongPrefix('.brat halo dunia', false);
    assert(wpDotArgs && wpDotArgs.suggestedText === ',brat halo dunia', `Expected .brat args preserved, got ${JSON.stringify(wpDotArgs)}`);
    const wpBang = messageHandler.detectWrongPrefix('!stiker', false);
    assert(wpBang && wpBang.prefix === '!' && wpBang.suggestedCmd === ',stiker', `Expected !stiker -> ,stiker, got ${JSON.stringify(wpBang)}`);
    const wpSlash = messageHandler.detectWrongPrefix('/ping', false);
    assert(wpSlash && wpSlash.prefix === '/' && wpSlash.suggestedCmd === ',ping', `Expected /ping -> ,ping, got ${JSON.stringify(wpSlash)}`);
    const wpAlias = messageHandler.detectWrongPrefix('.s', false);
    assert(wpAlias && wpAlias.suggestedCmd === ',stiker', `Expected .s -> ,stiker, got ${JSON.stringify(wpAlias)}`);
    const wpHelp = messageHandler.detectWrongPrefix('/help', false);
    assert(wpHelp && wpHelp.suggestedCmd === ',menu', `Expected /help -> ,menu, got ${JSON.stringify(wpHelp)}`);
    const wpTypo = messageHandler.detectWrongPrefix('.stikr', false);
    assert(wpTypo && wpTypo.suggestedCmd === ',stiker', `Expected .stikr -> ,stiker, got ${JSON.stringify(wpTypo)}`);
    const wpNotice = messageHandler.formatWrongPrefixNotice(wpDot);
    assert(wpNotice.includes('koma (,)') && wpNotice.includes(',menu'), `Invalid wrong prefix notice: ${wpNotice}`);
    // Pastikan tidak false-positive pada chat normal / format WA / path / hashtag
    for (const safeMsg of [',menu', 'halo shiroko', '...', '..menu', '.env', '.com', '!mantap', '/s', '/usr/bin/node', '#fyp', '#ig #viral', '#me di pantai', '~menu~', '$2048', '#2048', '*menu*', ':p']) {
        assert.strictEqual(messageHandler.detectWrongPrefix(safeMsg, false), null, `Should not trigger wrong prefix for: ${safeMsg}`);
    }
    // Pastikan perintah owner tidak dibocorkan ke non-owner, tetapi tetap terdeteksi untuk owner
    assert.strictEqual(messageHandler.detectWrongPrefix('.cekpixai', false), null, 'Owner command must not match for non-owner');
    assert(messageHandler.detectWrongPrefix('.cekpixai', true)?.suggestedCmd === ',cekpixai', 'Owner command should match for owner');
    await groupCmd.handle(makeCtx(mockSock, ',autodl on', { from: testGroup, isOwner: true }));
    await groupCmd.handle(makeCtx(mockSock, ',autosticker on', { from: testGroup, isOwner: true }));
    assert.strictEqual(groupService.getSettings(testGroup).autodl, true);
    assert.strictEqual(groupService.getSettings(testGroup).autosticker, true);

    console.log('8. Testing Werewolf multiplayer flow...');
    const wwCmd = require('../commands/werewolf');
    const wwSvc = require('../services/werewolf.service');
    const p1 = '628111001@s.whatsapp.net';
    const p2 = '628111002@s.whatsapp.net';
    const p3 = '628111003@s.whatsapp.net';
    const p4 = '628111004@s.whatsapp.net';
    await wwCmd.handle(makeCtx(mockSock, ',ww create', { from: testGroup, senderId: p1 }));
    await wwCmd.handle(makeCtx(mockSock, ',ww join', { from: testGroup, senderId: p2 }));
    await wwCmd.handle(makeCtx(mockSock, ',ww join', { from: testGroup, senderId: p3 }));
    await wwCmd.handle(makeCtx(mockSock, ',ww join', { from: testGroup, senderId: p4 }));
    const startRes = await wwSvc.startGame(testGroup, mockSock, { autoTimer: false });
    assert.strictEqual(startRes.ok, true);
    const room = wwSvc.getRoom(testGroup);
    assert.strictEqual(room.players.length, 4);
    const wolf = room.players.find(p => p.role === 'werewolf');
    const victim = room.players.find(p => p.role === 'warga') || room.players.find(p => p.role !== 'werewolf');
    await wwSvc.handleNightAction(wolf.id, 'kill', victim.num, mockSock, { autoAdvance: false });
    await wwSvc.resolveNight(testGroup, mockSock, { autoTimer: false });
    assert.strictEqual(wwSvc.stopRoom(testGroup), true);

    console.log('9. Testing Birthday, Catatan, Subscribe...');
    const prodCmd = require('../commands/productivity');
    const bdaySvc = require('../services/birthday.service');
    assert.strictEqual(await prodCmd.handle(makeCtx(mockSock, ',setbirthday 25-12', { from: testGroup, senderId: testUserJid })), true);
    assert.strictEqual(bdaySvc.getBirthday(testUserJid).day, 25);
    assert.strictEqual(await prodCmd.handle(makeCtx(mockSock, ',birthday', { from: testGroup, senderId: testUserJid })), true);
    assert.strictEqual(await prodCmd.handle(makeCtx(mockSock, ',birthdaylist', { from: testGroup, senderId: testUserJid })), true);
    await prodCmd.handle(makeCtx(mockSock, ',catatan add Belanja | Susu & Roti', { senderId: testUserJid }));
    const catList = makeCtx(mockSock, ',catatan list', { senderId: testUserJid });
    await prodCmd.handle(catList);
    assert(catList.replies[0].includes('Belanja'));
    await prodCmd.handle(makeCtx(mockSock, ',catatan hapus 1', { senderId: testUserJid }));
    await prodCmd.handle(makeCtx(mockSock, ',subscribe on', { from: testGroup, isOwner: true }));
    assert.strictEqual(db.dbBroadcastSubs[testGroup].enabled, true);

    console.log('10. Testing 9 new FFmpeg Audio FX presets...');
    const audioService = require('../services/audio.service');
    const wavBuf = createSilentWavBuffer(0.6);
    for (const fx of ['chorus', 'flanger', 'tremolo', 'distortion', 'pitch', 'apulsator', 'blown', 'smooth', 'fat']) {
        const res = await audioService.applyEffect(wavBuf, fx, 'wav');
        assert(Buffer.isBuffer(res.buffer) && res.buffer.length > 100, `Audio FX ${fx} failed`);
    }

    console.log('11. Testing 5 new Canvas cards & Circle sticker...');
    const canvasService = require('../services/canvas.service');
    const stickerUtils = require('../utils/sticker');
    const musicBuf = await canvasService.renderMusicCard({ title: 'Shiroko Theme', artist: 'Mitsukiyo' });
    const shipBuf = await canvasService.renderShipCard({ name1: 'Sensei', name2: 'Shiroko', percent: 95 });
    const wantedBuf = await canvasService.renderOverlayEffect({ imageBuffer: musicBuf, effect: 'wanted' });
    const wastedBuf = await canvasService.renderOverlayEffect({ imageBuffer: musicBuf, effect: 'wasted' });
    const trigBuf = await canvasService.renderOverlayEffect({ imageBuffer: musicBuf, effect: 'triggered' });
    const notifBuf = await canvasService.renderFakeNotifWa({ name: 'Shiroko', message: 'Ayo rampok bank!' });
    const certBuf = await canvasService.renderCertificate({ title: 'Sertifikat', recipient: 'Sensei', reason: 'Terbaik' });
    for (const b of [musicBuf, shipBuf, wantedBuf, wastedBuf, trigBuf, notifBuf, certBuf]) {
        assert(Buffer.isBuffer(b) && b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])));
    }
    const circleWebp = await stickerUtils.imageToCircleStickerBuffer(musicBuf);
    assert(Buffer.isBuffer(circleWebp) && circleWebp.subarray(0, 4).toString('ascii') === 'RIFF');

    console.log('12. Testing extra tools, anime-info & stalker helpers...');
    const toolsService = require('../services/tools.service');
    assert.strictEqual(toolsService.extractYoutubeId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
    const phish = await toolsService.checkPhishingUrl('http://192.168.1.1/dana-kaget-gratis', { followRedirect: false });
    assert(phish.score >= 50, `Expected high phishing risk score, got ${phish.score}`);
    const libur = await toolsService.getHariLibur(2026);
    assert(Array.isArray(libur.items) && libur.items.length > 0);
    const animeInfoService = require('../services/anime-info.service');
    assert.strictEqual(animeInfoService.DAY_ALIAS.senin, 'monday');
    const stalkerCmd = require('../commands/stalker');
    assert.strictEqual(await stalkerCmd.handle(makeCtx(mockSock, ',githubstalk')), true);

    console.log('13. Testing scripts/livetest.js --dry-run...');
    const ltRes = spawnSync(process.execPath, [path.join(botRoot, 'scripts', 'livetest.js'), '--dry-run'], { encoding: 'utf8' });
    assert.strictEqual(ltRes.status, 0, `livetest dry-run failed: ${ltRes.stderr || ltRes.stdout}`);
    assert(ltRes.stdout.includes('LIVETEST DRY-RUN'));

    console.log('14. Cleaning up test records from bot.db...');
    for (const id of createdIds) delete db.dbPaymentInvoices[id];
    delete db.dbSaldo[testUser];
    delete db.dbLimit[testUserJid];
    delete db.dbUserNotes[testUser];
    delete db.dbBirthdays[testUser];
    delete db.dbGroupSewa[testGroup];
    delete db.dbBroadcastSubs[testGroup];
    delete db.dbStoreProducts[testGroup];
    delete db.dbGroupSettings[testGroup];
    database.flushPendingSave();

    console.log('✅ ALL upgrade-v3 tests passed!');
    process.exit(0);
}

run().catch(err => {
    console.error('❌ upgrade-v3 test failed:', err);
    process.exit(1);
});
