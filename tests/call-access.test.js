const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');

const callService = require('../services/call.service');
const aiCmd = require('../commands/ai');
const AIProvider = require('../services/ai/AIProvider');
const { createCallAIBridge, isOwnerPeer } = require('../services/call-ai-bridge.service');
const { resolveCallTarget } = require('../handlers/message');

function makeCtx(overrides = {}) {
    const replies = [];
    return {
        replies,
        ctx: {
            sock: {},
            msg: { key: { id: 'msg-1' } },
            normalizedMessage: {},
            from: '6289911223344@s.whatsapp.net',
            senderId: '6289911223344@s.whatsapp.net',
            callTarget: '6289911223344',
            isOwner: false,
            isGroup: false,
            textClean: ',callai',
            textLower: ',callai',
            msgType: 'conversation',
            isQuoted: false,
            quotedMsg: null,
            quotedType: null,
            reply: async (text) => replies.push(text),
            replyNow: async (text) => replies.push(text),
            downloadMediaBaileys: async () => Buffer.alloc(0),
            ...overrides
        }
    };
}

function postJson(port, pathname, headers, body) {
    return new Promise((resolve, reject) => {
        const data = JSON.stringify(body);
        const req = http.request({
            hostname: '127.0.0.1',
            port,
            path: pathname,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(data),
                ...headers
            }
        }, (res) => {
            const chunks = [];
            res.on('data', chunk => chunks.push(chunk));
            res.on('end', () => {
                const raw = Buffer.concat(chunks).toString('utf8');
                let json = null;
                try { json = JSON.parse(raw); } catch {}
                resolve({ status: res.statusCode, body: json, raw });
            });
        });
        req.on('error', reject);
        req.write(data);
        req.end();
    });
}

(async () => {
    const origStartCall = callService.startCall;
    const origHangup = callService.hangup;
    const origStatus = callService.status;

    const origTranscribe = AIProvider.transcribe;
    const origGenerate = AIProvider.generate;
    const origTTS = AIProvider.textToSpeech;

    const prevSecret = process.env.CALL_SERVICE_SECRET;
    const prevBridgeHost = process.env.CALL_AI_BRIDGE_HOST;
    const prevBridgePort = process.env.CALL_AI_BRIDGE_PORT;

    let bridgeServer = null;

    try {
        // 1. Test ,callai / ,telponai
        const startedTargets = [];
        callService.startCall = async (target) => {
            startedTargets.push(target);
            return { state: 'ringing', peer: target };
        };

        for (const cmd of [',callai', ',telponai']) {
            const { ctx, replies } = makeCtx({
                textClean: cmd,
                textLower: cmd,
                isOwner: false,
                isGroup: false,
                callTarget: '6289911223344'
            });
            const handled = await aiCmd.handle(ctx);
            assert.strictEqual(handled, true, `${cmd} harus ditangani untuk non-owner di PM`);
            assert.match(replies[0], /Panggilan AI sedang dimulai.*ringing/i, `${cmd} harus membalas status panggilan`);
        }
        assert.deepStrictEqual(startedTargets, ['6289911223344', '6289911223344']);

        for (const isOwner of [false, true]) {
            const { ctx, replies } = makeCtx({
                textClean: ',callai',
                textLower: ',callai',
                isOwner,
                isGroup: true,
                from: '120363000000000@g.us',
                callTarget: '6281298793016'
            });
            const handled = await aiCmd.handle(ctx);
            assert.strictEqual(handled, true);
            assert.match(replies[0], /chat pribadi \(PM\)/i, `,callai di grup harus ditolak (isOwner=${isOwner})`);
        }
        assert.strictEqual(startedTargets.length, 2, ',callai di grup tidak boleh memanggil callService.startCall');

        callService.startCall = async () => {
            throw new Error('Call service: masih ada panggilan aktif');
        };
        {
            const { ctx, replies } = makeCtx({ textClean: ',callai', textLower: ',callai' });
            await aiCmd.handle(ctx);
            assert.match(replies[0], /Sedang ada panggilan lain yang aktif/i);
        }

        // 2. Test ,hangup / ,tutuptelepon
        const hangupArgs = [];
        callService.hangup = async (peer) => {
            hangupArgs.push(peer);
            return { ok: true };
        };

        for (const cmd of [',hangup', ',tutuptelepon']) {
            const { ctx, replies } = makeCtx({
                textClean: cmd,
                textLower: cmd,
                isOwner: false,
                isGroup: false,
                callTarget: '6289911223344'
            });
            const handled = await aiCmd.handle(ctx);
            assert.strictEqual(handled, true);
            assert.match(replies[0], /sudah diakhiri/i);
        }
        {
            const { ctx, replies } = makeCtx({
                textClean: ',hangup',
                textLower: ',hangup',
                isOwner: true,
                isGroup: false,
                callTarget: '6281298793016'
            });
            const handled = await aiCmd.handle(ctx);
            assert.strictEqual(handled, true);
            assert.match(replies[0], /sudah diakhiri/i);
        }
        assert.deepStrictEqual(hangupArgs, ['6289911223344', '6289911223344', '']);

        {
            const { ctx, replies } = makeCtx({
                textClean: ',hangup',
                textLower: ',hangup',
                isOwner: false,
                isGroup: true,
                from: '120363000000000@g.us'
            });
            const handled = await aiCmd.handle(ctx);
            assert.strictEqual(handled, true);
            assert.match(replies[0], /chat pribadi \(PM\)/i);
        }

        callService.hangup = async () => {
            throw new Error('Call service: kamu tidak sedang dalam panggilan aktif ini');
        };
        {
            const { ctx, replies } = makeCtx({ textClean: ',hangup', textLower: ',hangup', isOwner: false });
            await aiCmd.handle(ctx);
            assert.match(replies[0], /tidak sedang berada dalam panggilan aktif/i);
        }

        // 3. Test ,callstatus
        callService.status = async () => ({
            connected: true,
            loggedIn: true,
            state: 'active',
            peer: '6287778889990'
        });

        {
            const { ctx, replies } = makeCtx({
                textClean: ',callstatus',
                textLower: ',callstatus',
                isOwner: false,
                isGroup: false,
                callTarget: '6289911223344'
            });
            await aiCmd.handle(ctx);
            assert.match(replies[0], /Sedang digunakan pengguna lain/);
            assert(!replies[0].includes('6287778889990'), 'Nomor user lain harus disamarkan untuk non-owner');
        }
        {
            const { ctx, replies } = makeCtx({
                textClean: ',callstatus',
                textLower: ',callstatus',
                isOwner: false,
                isGroup: false,
                callTarget: '6287778889990'
            });
            await aiCmd.handle(ctx);
            assert(replies[0].includes('6287778889990'), 'User yang sedang menelepon harus melihat nomornya sendiri');
        }
        {
            const { ctx, replies } = makeCtx({
                textClean: ',callstatus',
                textLower: ',callstatus',
                isOwner: true,
                isGroup: false,
                callTarget: '6281298793016'
            });
            await aiCmd.handle(ctx);
            assert(replies[0].includes('6287778889990'), 'Owner harus melihat nomor peer aktif');
        }
        {
            const { ctx, replies } = makeCtx({
                textClean: ',callstatus',
                textLower: ',callstatus',
                isOwner: false,
                isGroup: true,
                from: '120363000000000@g.us'
            });
            await aiCmd.handle(ctx);
            assert.match(replies[0], /chat pribadi \(PM\)/i);
        }

        // 4. Test call-ai-bridge.service.js
        const recordedPrompts = [];
        AIProvider.transcribe = async () => 'Halo Shiroko';
        AIProvider.generate = async (opts) => {
            recordedPrompts.push(opts.systemPrompt);
            return 'Nn... Halo, ada yang bisa dibantu?';
        };
        AIProvider.textToSpeech = async () => ({
            buffer: Buffer.from('fake-mp3-audio'),
            format: 'mp3',
            mime: 'audio/mpeg'
        });

        process.env.CALL_SERVICE_SECRET = 'test-call-secret-123';
        process.env.CALL_AI_BRIDGE_HOST = '127.0.0.1';
        process.env.CALL_AI_BRIDGE_PORT = '0';

        bridgeServer = createCallAIBridge();
        await new Promise((resolve) => {
            if (bridgeServer.listening) resolve();
            else bridgeServer.once('listening', resolve);
        });
        const bridgePort = bridgeServer.address().port;
        const headers = { 'x-call-secret': 'test-call-secret-123' };
        const audioB64 = Buffer.from('RIFFfakewavdata').toString('base64');

        const nonOwnerRes = await postJson(bridgePort, '/turn', headers, {
            peer: '6289911223344',
            audio: audioB64
        });
        assert.strictEqual(nonOwnerRes.status, 200, `Non-owner peer harus diterima, dapat ${nonOwnerRes.status}: ${nonOwnerRes.raw}`);
        assert.match(recordedPrompts[0], /Sensei/, 'Non-owner harus memakai persona Sensei');
        assert(!/SUAMIMU/.test(recordedPrompts[0]), 'Non-owner tidak boleh memakai persona SUAMIMU');

        const { ID_OWNER } = require('../config/constants');
        const ownerNumber = String(ID_OWNER[0] || '6281298793016').replace(/\D/g, '');
        assert.strictEqual(isOwnerPeer(ownerNumber), true);
        assert.strictEqual(isOwnerPeer('6289911223344'), false);

        const ownerRes = await postJson(bridgePort, '/turn', headers, {
            peer: ownerNumber,
            audio: audioB64
        });
        assert.strictEqual(ownerRes.status, 200, `Owner peer harus diterima, dapat ${ownerRes.status}`);
        assert.match(recordedPrompts[1], /SUAMIMU/, 'Owner harus memakai persona SUAMIMU');

        const emptyPeerRes = await postJson(bridgePort, '/turn', headers, {
            peer: '',
            audio: audioB64
        });
        assert.strictEqual(emptyPeerRes.status, 400, 'Peer kosong harus ditolak dengan 400');

        // 5. Test resolveCallTarget in handlers/message.js
        assert.strictEqual(
            await resolveCallTarget({ key: {} }, '628111222333@s.whatsapp.net', false, {}),
            '628111222333',
            'resolveCallTarget harus mengekstrak nomor dari @s.whatsapp.net saat remoteJidAlt kosong'
        );
        assert.strictEqual(
            await resolveCallTarget({ key: { remoteJidAlt: '123456789012345@lid' } }, '628111222333@s.whatsapp.net', false, {}),
            '628111222333',
            'resolveCallTarget harus mengabaikan @lid di remoteJidAlt dan memakai nomor @s.whatsapp.net'
        );
        assert.strictEqual(
            await resolveCallTarget({ key: { remoteJidAlt: '628555666777@s.whatsapp.net' } }, '123456789012345@lid', false, {}),
            '628555666777',
            'resolveCallTarget harus memprioritaskan remoteJidAlt non-LID untuk pengirim @lid'
        );
        assert.strictEqual(
            await resolveCallTarget(
                { key: {} },
                '123456789012345@lid',
                false,
                { signalRepository: { lidMapping: { getPNForLID: async () => '628444555666@s.whatsapp.net' } } }
            ),
            '628444555666',
            'resolveCallTarget harus fallback ke lidMapping.getPNForLID untuk @lid'
        );

        // 6. Static checks on call-service/main.go
        const goSrc = fs.readFileSync(path.join(__dirname, '..', 'call-service', 'main.go'), 'utf8');
        assert(!/\bisAllowed\b/.test(goSrc), 'call-service/main.go tidak boleh lagi memiliki isAllowed');
        assert(!/target tidak ada dalam ID_OWNER/.test(goSrc), 'call-service/main.go tidak boleh menolak target non-owner');
        assert(/types\.GroupServer/.test(goSrc), 'call-service/main.go harus menolak incoming call grup');
        assert(/kamu tidak sedang dalam panggilan aktif ini/.test(goSrc), 'hangupHandler harus memvalidasi kepemilikan panggilan jika peer dikirim');

        console.log('Call access tests lulus: ,callai/,hangup/,callstatus PM-only, bridge AI non-owner & owner, resolveCallTarget, dan validasi Go sidecar.');
    } finally {
        callService.startCall = origStartCall;
        callService.hangup = origHangup;
        callService.status = origStatus;

        AIProvider.transcribe = origTranscribe;
        AIProvider.generate = origGenerate;
        AIProvider.textToSpeech = origTTS;

        if (prevSecret === undefined) delete process.env.CALL_SERVICE_SECRET;
        else process.env.CALL_SERVICE_SECRET = prevSecret;

        if (prevBridgeHost === undefined) delete process.env.CALL_AI_BRIDGE_HOST;
        else process.env.CALL_AI_BRIDGE_HOST = prevBridgeHost;

        if (prevBridgePort === undefined) delete process.env.CALL_AI_BRIDGE_PORT;
        else process.env.CALL_AI_BRIDGE_PORT = prevBridgePort;

        if (bridgeServer) {
            await new Promise((resolve) => bridgeServer.close(resolve));
        }
    }
    process.exit(0);
})().catch((err) => {
    console.error(err);
    process.exit(1);
});
