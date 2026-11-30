const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const axios = require('axios');

const botRoot = path.join(__dirname, '..');
const webRoot = path.join(botRoot, '..', 'Web Shiroko Project');

function collectJsFiles(dir, ignored = new Set(['node_modules', '.git', 'auth_session', 'temp'])) {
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
    const sock = {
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
            return { key: { id: opts?.messageId || `REL-${relayed.length}` } };
        },
        groupMetadata: async (gid) => ({
            id: gid,
            subject: 'Grup Uji Shiroko',
            participants: [
                { id: '628111111111:1@s.whatsapp.net', admin: 'admin' },
                { id: '628999000111@s.whatsapp.net', admin: 'admin' },
                { id: '628999000222@s.whatsapp.net', admin: null }
            ]
        }),
        groupSettingUpdate: async () => {}
    };
    return sock;
}

function makeCtx(sock, textClean, { from = '628999000111@s.whatsapp.net', senderId = '628999000111@s.whatsapp.net', isOwner = false, msgType = 'conversation', quotedMsg = null, quotedType = null } = {}) {
    const replies = [];
    return {
        sock,
        from,
        senderId,
        isGroup: from.endsWith('@g.us'),
        isOwner,
        callTarget: senderId.split('@')[0],
        text: textClean,
        textClean,
        textLower: textClean.toLowerCase(),
        msgType,
        normalizedMessage: { conversation: textClean },
        msg: { key: { id: 'IN-1', remoteJid: from }, message: { conversation: textClean }, pushName: 'Tester' },
        isQuoted: Boolean(quotedMsg),
        quotedMsg,
        quotedType,
        quotedText: quotedMsg?.conversation || '',
        quotedParticipant: senderId,
        mentionedJid: [],
        replies,
        reply: async (txt) => { replies.push(txt); return sock.sendMessage(from, { text: txt }); },
        downloadMediaBaileys: async () => Buffer.from([])
    };
}

async function run() {
    console.log('1. Checking JS syntax across bot-iseng and Web Shiroko Project...');
    for (const file of [...collectJsFiles(botRoot), ...collectJsFiles(webRoot)]) {
        const res = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
        assert.strictEqual(res.status, 0, `Syntax error in ${file}: ${res.stderr}`);
    }

    console.log('2. Initializing SQLite & verifying new tables/proxies...');
    const database = require('../config/database');
    await database.initDatabase();
    const db = require('../config/db');
    const testGroup = '120363999999999@g.us';
    const testUser = '628999000111@s.whatsapp.net';

    db.dbUserImagePrefs[testUser] = { provider: 'unorouter', model: 'nova-anime-xl:free' };
    assert.strictEqual(db.dbUserImagePrefs[testUser].model, 'nova-anime-xl:free');
    delete db.dbUserImagePrefs[testUser];

    console.log('3. Testing FFmpeg Audio FX (real sine WAV -> nightcore, cut, mp3, tovn)...');
    const audioService = require('../services/audio.service');
    const wav = createSilentWavBuffer(1.2);
    const prevFfmpegEnv = process.env.CALL_FFMPEG_PATH;
    process.env.CALL_FFMPEG_PATH = '/usr/bin/ffmpeg';
    let nc;
    try {
        nc = await audioService.applyEffect(wav, 'nightcore', 'wav');
    } finally {
        if (prevFfmpegEnv === undefined) delete process.env.CALL_FFMPEG_PATH;
        else process.env.CALL_FFMPEG_PATH = prevFfmpegEnv;
    }
    assert(Buffer.isBuffer(nc.buffer) && nc.buffer.length > 500, 'Nightcore harus menghasilkan buffer MP3 valid');
    const vn = await audioService.toVoiceNote(wav, 'wav');
    assert(Buffer.isBuffer(vn.buffer) && vn.buffer.slice(0, 4).toString() === 'OggS', 'toVoiceNote harus menghasilkan OggS header');
    const cut = await audioService.cutAudio(wav, '0', '0.5', 'wav');
    assert(Buffer.isBuffer(cut.buffer) && cut.buffer.length > 300, 'cutAudio harus menghasilkan buffer audio');

    console.log('4. Testing @napi-rs/canvas renderers (PNG signature check)...');
    const canvasService = require('../services/canvas.service');
    const PNG_SIG = '89504e47';
    for (const [label, buf] of [
        ['balogo', await canvasService.renderBlueArchiveLogo('Blue', 'Archive')],
        ['profile', await canvasService.renderProfileCard({ name: 'Shiroko Tester', level: 5, role: 'Kapten', rank: 1, xp: 5200, nextXp: 9000, wins: 7, streak: 3, isPremium: true })],
        ['welcome', await canvasService.renderWelcomeCard({ title: 'Abydos', subtitle: 'Selamat datang', memberCount: 42 })],
        ['carbon', await canvasService.renderCarbonCode('const hi = "Shiroko";', 'js')],
        ['iqc', await canvasService.renderIqcCard('Nn... Ayo rampok bank.', '09:41')],
        ['faketweet', await canvasService.renderFakeTweet({ name: 'Shiroko', handle: 'shiroko', text: 'Test tweet' })],
        ['fakechat', await canvasService.renderFakeChat({ name: 'Shiroko', text: 'Halo Sensei' })],
        ['ulartangga', await canvasService.renderSnakesLaddersBoard([{ name: 'P1', pos: 14 }, { name: 'Bot', pos: 28 }], { 98: 79 }, { 4: 14 })]
    ]) {
        assert(Buffer.isBuffer(buf) && buf.subarray(0, 4).toString('hex') === PNG_SIG, `${label} harus menghasilkan PNG valid`);
    }

    console.log('5. Testing QR round-trip, img2pdf, safe calc, unit converter & circuit breaker...');
    const toolsService = require('../services/tools.service');
    const qrBuf = await toolsService.generateQr('shiroko-live-verify-2026');
    assert.strictEqual(await toolsService.scanQr(qrBuf), 'shiroko-live-verify-2026', 'QR round-trip harus cocok');
    const pdfBuf = await toolsService.imagesToPdf([qrBuf]);
    assert.strictEqual(pdfBuf.subarray(0, 5).toString(), '%PDF-', 'img2pdf harus menghasilkan PDF valid');
    assert.strictEqual(toolsService.evaluateMath('(2+3)*4^2/5'), 16);
    assert.strictEqual(toolsService.evaluateMath('sqrt(81)+2'), 11);
    assert.throws(() => toolsService.evaluateMath('process.exit(1)'));
    assert.strictEqual(toolsService.convertUnit(100, 'c', 'f').value, 212);
    assert.strictEqual(toolsService.convertUnit(5, 'km', 'm').value, 5000);

    const runner = require('../utils/scraper-runner');
    runner.resetHealth();
    runner.recordFailure('bad.example.com', new Error('fail 1'));
    runner.recordFailure('bad.example.com', new Error('fail 2'));
    assert.strictEqual(runner.isCircuitOpen('bad.example.com'), false);
    runner.recordFailure('bad.example.com', new Error('fail 3'));
    assert.strictEqual(runner.isCircuitOpen('bad.example.com'), true);
    assert.throws(() => runner.assertSafeUrl('http://127.0.0.1:4000/api/dashboard'), /SSRF/);
    runner.resetHealth();

    console.log('6. Testing interactive buttons (opt-in default off + zqbaileys_helper + fallback) & extraction...');
    const interactive = require('../utils/interactive');
    assert.strictEqual(interactive.extractButtonCommand({ buttonsResponseMessage: { selectedButtonId: ',menu ai' } }), ',menu ai');
    assert.strictEqual(interactive.extractButtonCommand({ listResponseMessage: { singleSelectReply: { selectedRowId: ',menu audio' } } }), ',menu audio');
    assert.strictEqual(interactive.extractButtonCommand({ templateButtonReplyMessage: { selectedId: ',ping' } }), ',ping');
    assert.strictEqual(interactive.extractButtonCommand({ interactiveResponseMessage: { nativeFlowResponseMessage: { paramsJson: '{"id":",carifitur"}' } } }), ',carifitur');

    const mockSock = makeMockSock();
    const prevInteractiveEnv = process.env.INTERACTIVE_BUTTONS;
    delete process.env.INTERACTIVE_BUTTONS;
    try {
        assert.strictEqual(interactive.isInteractiveEnabled(), false, 'INTERACTIVE_BUTTONS harus default false (teks aman)');
        const sentDefaultBefore = mockSock.sent.length;
        const relayedDefaultBefore = mockSock.relayed.length;
        await interactive.sendButtonsSafe(mockSock, testUser, { title: 'Test', text: 'Pilih', buttons: [{ id: ',ping', text: 'Ping' }] });
        await interactive.sendListSafe(mockSock, testUser, {
            title: 'Menu',
            text: 'Pilih kategori',
            sections: [{ title: 'Kategori', rows: [{ id: ',menu ai', title: 'AI' }] }]
        });
        assert.strictEqual(mockSock.sent.length, sentDefaultBefore + 2, 'sendButtonsSafe & sendListSafe default harus mengirim via sendMessage teks');
        assert.strictEqual(mockSock.relayed.length, relayedDefaultBefore, 'Default tidak boleh mengirim native_flow relayMessage');

        process.env.INTERACTIVE_BUTTONS = 'true';
        assert.strictEqual(interactive.isInteractiveEnabled(), true, 'zqbaileys_helper harus aktif saat INTERACTIVE_BUTTONS=true');
        await interactive.sendButtonsSafe(mockSock, testUser, { title: 'Test', text: 'Pilih', buttons: [{ id: ',ping', text: 'Ping' }] });
        assert.strictEqual(mockSock.relayed.length, relayedDefaultBefore + 1, 'sendButtonsSafe harus memanggil zqbaileys_helper relayMessage saat INTERACTIVE_BUTTONS=true');

        const brokenSock = { sendMessage: mockSock.sendMessage, relayMessage: async () => { throw new Error('relay blocked'); } };
        const sentBefore = mockSock.sent.length;
        await interactive.sendButtonsSafe(brokenSock, testUser, { text: 'Halo', buttons: [{ id: ',ping', text: 'Ping' }] });
        assert.strictEqual(mockSock.sent.length, sentBefore + 1, 'sendButtonsSafe harus fallback ke sendMessage teks bila relay gagal');
    } finally {
        if (prevInteractiveEnv === undefined) delete process.env.INTERACTIVE_BUTTONS;
        else process.env.INTERACTIVE_BUTTONS = prevInteractiveEnv;
    }

    console.log('7. Testing command handlers (general, games, social, store, group, islamic, media hub)...');
    const general = require('../commands/general');
    const games = require('../commands/games');
    const social = require('../commands/social');
    const store = require('../commands/store');
    const groupCmd = require('../commands/group');
    const islamic = require('../commands/islamic');
    const media = require('../commands/media');
    const groupService = require('../services/group.service');

    const cMenu = makeCtx(mockSock, ',menu');
    assert.strictEqual(await general.handle(cMenu), true);
    const cMenuAudio = makeCtx(mockSock, ',menu audio');
    assert.strictEqual(await general.handle(cMenuAudio), true);
    const cSearch = makeCtx(mockSock, ',carifitur ghibli');
    assert.strictEqual(await general.handle(cSearch), true);
    assert(cSearch.replies[0].includes(',toghibli'), ',carifitur ghibli harus menemukan ,toghibli');
    const cStat = makeCtx(mockSock, ',statserver');
    assert.strictEqual(await general.handle(cStat), true);
    assert(cStat.replies[0].includes('DIAGNOSTIK SERVER'));

    // Games: Suit, TTT, Blackjack, Math
    assert.strictEqual(await games.handle(makeCtx(mockSock, ',suit batu')), true);
    assert.strictEqual(await games.handle(makeCtx(mockSock, ',ttt')), true);
    assert.strictEqual(await games.handle(makeCtx(mockSock, '5')), true);
    assert.strictEqual(await games.handle(makeCtx(mockSock, ',stopboard')), true);
    assert.strictEqual(await games.handle(makeCtx(mockSock, ',blackjack')), true);
    await games.handle(makeCtx(mockSock, ',stand'));
    assert.strictEqual(await games.handle(makeCtx(mockSock, ',math easy')), true);
    await games.handle(makeCtx(mockSock, ',stopboard'));

    // Social: Anonymous & Confess
    const userA = '6281110001@s.whatsapp.net';
    const userB = '6281110002@s.whatsapp.net';
    assert.strictEqual(await social.handle(makeCtx(mockSock, ',anon', { from: userA, senderId: userA })), true);
    assert.strictEqual(await social.handle(makeCtx(mockSock, ',anon', { from: userB, senderId: userB })), true);
    assert.strictEqual(await social.handle(makeCtx(mockSock, 'halo partner!', { from: userA, senderId: userA })), true);
    assert.strictEqual(await social.handle(makeCtx(mockSock, ',stopanon', { from: userA, senderId: userA })), true);
    assert.strictEqual(await social.handle(makeCtx(mockSock, ',confess 081110002 | Secret | Semangat!', { from: userA, senderId: userA })), true);
    assert.strictEqual(await social.handle(makeCtx(mockSock, ',balasconfess Makasih!', { from: userB, senderId: userB })), true);

    // Store Manual
    assert.strictEqual(await store.handle(makeCtx(mockSock, ',addlist harga | Paket A 10k', { from: testGroup, isOwner: true })), true);
    const cList = makeCtx(mockSock, ',list harga', { from: testGroup });
    assert.strictEqual(await store.handle(cList), true);
    assert(cList.replies[0].includes('Paket A 10k'));
    assert.strictEqual(await store.handle(makeCtx(mockSock, ',proses Order #1', { from: testGroup, isOwner: true })), true);
    assert.strictEqual(await store.handle(makeCtx(mockSock, ',done Order #1', { from: testGroup, isOwner: true })), true);

    // Group v2: absen, topchat, antitoxic, custom reply, schedule
    assert.strictEqual(await groupCmd.handle(makeCtx(mockSock, ',mulaiabsen Rapat Malam', { from: testGroup, isOwner: true })), true);
    assert.strictEqual(await groupCmd.handle(makeCtx(mockSock, ',absen Hadir siap!', { from: testGroup })), true);
    assert.strictEqual(await groupCmd.handle(makeCtx(mockSock, ',cekabsen', { from: testGroup })), true);
    groupService.recordChatActivity(testGroup, testUser, 'Tester');
    assert.strictEqual(await groupCmd.handle(makeCtx(mockSock, ',topchat', { from: testGroup })), true);
    assert.strictEqual(await groupCmd.handle(makeCtx(mockSock, ',addtoxic katakasar', { from: testGroup, isOwner: true })), true);
    assert(groupService.hasToxicWord('dasar katakasar banget', testGroup));
    assert.strictEqual(await groupCmd.handle(makeCtx(mockSock, ',addreply halo | Halo juga Sensei!', { from: testGroup, isOwner: true })), true);
    assert.strictEqual(groupService.matchCustomReply(testGroup, 'Halo'), 'Halo juga Sensei!');
    assert.strictEqual(await groupCmd.handle(makeCtx(mockSock, ',jadwalgrup 06:00 22:00', { from: testGroup, isOwner: true })), true);
    assert.strictEqual(groupService.getGroupSchedule(testGroup).openTime, '06:00');

    // Islamic local commands
    const cAsma = makeCtx(mockSock, ',asmaulhusna 1');
    assert.strictEqual(await islamic.handle(cAsma), true);
    assert(cAsma.replies[0].includes('Ar-Rahman'));
    assert.strictEqual(await islamic.handle(makeCtx(mockSock, ',doaharian')), true);
    assert.strictEqual(await islamic.handle(makeCtx(mockSock, ',niatsholat subuh')), true);

    // AI Image Hub: 6 Curated Models, ,settingmodel session, VIP tiering, TokenMurah primary -> UnoRouter failover
    assert.strictEqual(await media.handle(makeCtx(mockSock, ',imgmodels')), false, ',imgmodels harus sudah dihapus');

    const cSetOpen = makeCtx(mockSock, ',settingmodel');
    assert.strictEqual(await media.handle(cSetOpen), true);
    assert(cSetOpen.replies[0].includes('Gemini 3.1 Flash Image') && cSetOpen.replies[0].includes('GPT Image 2.5 Flare') && cSetOpen.replies[0].includes('ComfyUI'));

    const cSetPickFree = makeCtx(mockSock, '3');
    assert.strictEqual(await media.handle(cSetPickFree), true);
    assert(cSetPickFree.replies[0].includes('Gemini Nano Banana 2.1'));

    const imageHub = require('../services/ai/image-hub.service');
    assert.strictEqual(imageHub.getCuratedModels().length, 6);
    assert.strictEqual(imageHub.getUserModel(testUser).key, 'nano-banana-2.1');
    assert.throws(() => imageHub.setUserModel(testUser, '4', { isPremium: false, isOwner: false }), /VIP Premium/);
    assert.strictEqual(imageHub.setUserModel(testUser, '4', { isPremium: true, isOwner: false }).key, 'gpt-image-2.5-flare');
    assert.strictEqual(imageHub.setUserModel(testUser, '3', { isPremium: false, isOwner: false }).key, 'nano-banana-2.1');

    const vastSvc = require('../services/vast.service');
    const prevVastKey = process.env.VAST_API_KEY;
    const prevVastId = process.env.VAST_INSTANCE_ID;
    process.env.VAST_API_KEY = '';
    process.env.VAST_INSTANCE_ID = '';
    assert.strictEqual(vastSvc.isVastConfigured(), false, 'Vast belum diset harus OFFLINE');
    process.env.VAST_API_KEY = prevVastKey || '';
    process.env.VAST_INSTANCE_ID = prevVastId || '';

    const parsed = imageHub.parsePromptFlags('--pixai --pro shiroko night');
    assert.strictEqual(parsed.flags.pixai, true);
    assert.strictEqual(parsed.flags.pro, true);
    assert.strictEqual(parsed.prompt, 'shiroko night');

    const origPost = axios.post;
    const origUnoKey = process.env.UNOROUTER_API_KEY;
    const origTmKey = process.env.TOKENMURAH_API_KEY;
    process.env.UNOROUTER_API_KEY = 'test-uno-key';
    process.env.TOKENMURAH_API_KEY = 'test-tm-key';
    try {
        const tinyPngB64 = qrBuf.toString('base64');
        const seenCalls = [];
        axios.post = async (url, body) => {
            seenCalls.push({ url, model: body?.model });
            if (url.includes('tokenmurah')) {
                if (body?.model === 'nano-banana-2.1') {
                    throw new Error('Simulasi TokenMurah gangguan -> failover ke UnoRouter');
                }
                if (url.includes('/images/generations')) {
                    return { data: { data: [{ b64_json: tinyPngB64 }] } };
                }
            }
            if (url.includes('/chat/completions')) {
                return { data: { choices: [{ message: { content: `data:image/png;base64,${tinyPngB64}` } }] } };
            }
            if (url.includes('unorouter') && url.includes('/images/generations')) {
                return { data: { data: [{ b64_json: tinyPngB64 }] } };
            }
            throw new Error(`Unexpected URL ${url}`);
        };

        // Aktif user adalah nano-banana-2.1 -> TokenMurah gagal -> otomatis failover ke UnoRouter gemini-nano-banana-2.1
        const failoverRes = await imageHub.generateImageBuffer({ prompt: 'shiroko', senderId: testUser, flags: {} });
        assert.strictEqual(failoverRes.provider, 'unorouter');
        assert.strictEqual(failoverRes.model, 'gemini-nano-banana-2.1');
        assert(Buffer.isBuffer(failoverRes.buffer) && failoverRes.buffer.length > 100);

        // User set Gemini 3.1 Flash Image -> TokenMurah primary sukses
        imageHub.setUserModel(testUser, '2', { isPremium: false, isOwner: false });
        const tmRes = await imageHub.generateImageBuffer({ prompt: 'shiroko', senderId: testUser, flags: {} });
        assert.strictEqual(tmRes.provider, 'tokenmurah');
        assert.strictEqual(tmRes.model, 'gemini-3.1-flash-image');

        const editRes = await imageHub.editImageWithPresets({ imageBuffer: qrBuf, prompt: 'make ghibli', senderId: testUser });
        assert(Buffer.isBuffer(editRes.buffer) && editRes.buffer.length > 100);
    } finally {
        axios.post = origPost;
        process.env.UNOROUTER_API_KEY = origUnoKey || '';
        process.env.TOKENMURAH_API_KEY = origTmKey || '';
        delete db.dbUserImagePrefs[testUser];
    }

    // Cleanup test keys in DB so bot.db stays clean
    delete db.dbStoreLists[testGroup];
    delete db.dbGroupAbsen[testGroup];
    delete db.dbGroupChatStats[testGroup];
    delete db.dbGroupCustomReplies[testGroup];
    delete db.dbGroupSchedules[testGroup];
    delete db.dbGroupSettings[testGroup];
    database.flushPendingSave();

    console.log('✅ ALL upgrade-v2 tests passed!');
    process.exit(0);
}

run().catch(err => {
    console.error('❌ upgrade-v2 test failed:', err);
    process.exit(1);
});
