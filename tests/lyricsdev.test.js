const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const lyricsdevService = require('../services/lyricsdev.service');
const lyricsdevCmd = require('../commands/lyricsdev');

function createMockCtx(overrides = {}) {
    const sent = [];
    const replies = [];
    const rawMsg = overrides.msg || { key: { remoteJid: '628123@s.whatsapp.net', id: 'MSG_LD_1' }, pushName: 'Sensei' };
    const ctx = {
        sock: {
            sendMessage: async (jid, content, options) => {
                sent.push({ jid, content, options });
                return { key: { id: 'SENT_LD_1' } };
            }
        },
        msg: rawMsg,
        normalizedMessage: overrides.normalizedMessage || null,
        from: overrides.from || '628123@s.whatsapp.net',
        senderId: overrides.senderId || '628123@s.whatsapp.net',
        isOwner: Boolean(overrides.isOwner),
        isGroup: false,
        text: overrides.textClean || '',
        textClean: overrides.textClean || '',
        textLower: (overrides.textClean || '').toLowerCase(),
        msgType: overrides.msgType || 'conversation',
        isQuoted: Boolean(overrides.isQuoted),
        quotedMsg: overrides.quotedMsg || null,
        quotedType: overrides.quotedType || null,
        downloadMediaBaileys: overrides.downloadMediaBaileys || (async () => {
            throw new Error('No media');
        }),
        reply: async (t) => {
            replies.push(t);
        }
    };
    return { ctx, sent, replies, rawMsg };
}

function hasFtypHeader(buf) {
    return Buffer.isBuffer(buf) && buf.length > 12 && buf.slice(4, 8).toString('ascii') === 'ftyp';
}

(async () => {
    // 1. Time parsing tests
    assert.strictEqual(lyricsdevService.parseTimeSec('00:53'), 53);
    assert.strictEqual(lyricsdevService.parseTimeSec('01:21'), 81);
    assert.strictEqual(lyricsdevService.parseTimeSec('1:05.5'), 65.5);
    assert(Number.isNaN(lyricsdevService.parseTimeSec('invalid')));

    const range1 = lyricsdevService.parseTimeRange('00:53 - 01:21');
    assert.deepStrictEqual(range1, { startSec: 53, endSec: 81, duration: 28 });

    const range2 = lyricsdevService.parseTimeRange('10 - 20');
    assert.deepStrictEqual(range2, { startSec: 10, endSec: 20, duration: 10 });

    const range3 = lyricsdevService.parseTimeRange('00:30');
    assert.strictEqual(range3.startSec, 30);
    assert.strictEqual(range3.endSec, null);

    // 2. Command argument parsing tests
    const autoParsed = lyricsdevService.parseCommandArgs('On my way | 00:53 - 01:21 | neon', false);
    assert.strictEqual(autoParsed.mode, 'auto');
    assert.strictEqual(autoParsed.query, 'On my way');
    assert.strictEqual(autoParsed.startSec, 53);
    assert.strictEqual(autoParsed.endSec, 81);
    assert.strictEqual(autoParsed.duration, 28);
    assert.strictEqual(autoParsed.themeKey, 'dark');

    const replyParsed = lyricsdevService.parseCommandArgs('00:10 - 00:25 | light\nbaris satu\nbaris dua', true);
    assert.strictEqual(replyParsed.mode, 'reply');
    assert.strictEqual(replyParsed.startSec, 10);
    assert.strictEqual(replyParsed.endSec, 25);
    assert.strictEqual(replyParsed.themeKey, 'pastel');
    assert.deepStrictEqual(replyParsed.manualLyrics, ['baris satu', 'baris dua']);

    // 3. LRC & codeify helpers
    const lrcParsed = lyricsdevService.parseLrc('[00:50.00] line zero\n[00:54.50] line one\n[00:58.00] line two\n[01:25.00] outside');
    assert.strictEqual(lrcParsed.length, 4);
    const sliced = lyricsdevService.sliceSyncedLyrics(lrcParsed, 53, 81);
    assert.strictEqual(sliced.length, 2);
    assert.strictEqual(sliced[0].text, 'line one');
    assert(sliced[0].start >= 0 && sliced[0].end > sliced[0].start);

    const distributed = lyricsdevService.distributePlainLyrics(['satu', 'dua', 'tiga'], 10);
    assert.strictEqual(distributed.length, 3);
    assert(distributed[0].start < distributed[1].start && distributed[1].start < distributed[2].start);

    const coded = lyricsdevService.fallbackCodeifyLines(distributed, 'Test Track');
    assert.strictEqual(coded.length, 3);
    assert(coded[0].code.length > 0);
    assert(Array.isArray(coded[0].autocomplete) && coded[0].autocomplete.length >= 1);

    const tokens = lyricsdevService.tokenizeJsLine('const hati = "rindu"; // ok');
    assert(tokens.some(t => t.type === 'keyword' && t.text === 'const'));
    assert(tokens.some(t => t.type === 'string' && t.text === '"rindu"'));
    assert(tokens.some(t => t.type === 'comment'));

    // 3b. UnoRouter model priority & transcript parser tests
    const prevLyricsModel = process.env.LYRICSDEV_AI_MODEL;
    const prevUnoDefault = process.env.UNOROUTER_DEFAULT_MODEL;
    const prevUnoKey = process.env.UNOROUTER_API_KEY;
    const AIProvider = require('../services/ai/AIProvider');
    const uno = AIProvider.providers.unorouter;
    const origHasApiKey = uno.hasApiKey;
    const origTranscribe = uno.transcribe;
    const origGenerate = uno.generate;

    try {
        delete process.env.LYRICSDEV_AI_MODEL;
        delete process.env.UNOROUTER_DEFAULT_MODEL;
        assert.deepStrictEqual(
            lyricsdevService.getLyricsDevUnoRouterModels(),
            ['gemini-4-neon', 'gemini-4-hydrogen', 'gemini-3.5-flash']
        );

        process.env.LYRICSDEV_AI_MODEL = 'gemini-4-hydrogen, gemini-4-neon';
        assert.deepStrictEqual(
            lyricsdevService.getLyricsDevUnoRouterModels().slice(0, 2),
            ['gemini-4-hydrogen', 'gemini-4-neon']
        );
        delete process.env.LYRICSDEV_AI_MODEL;

        const parsedJsonTimeline = lyricsdevService.parseTranscriptTimeline(
            '[{"start": 0.4, "end": 2.5, "text": "baris pertama"}, {"start": 2.6, "end": 5.0, "text": "baris kedua"}]',
            6
        );
        assert.strictEqual(parsedJsonTimeline.length, 2);
        assert.strictEqual(parsedJsonTimeline[0].text, 'baris pertama');

        const parsedPlainTimeline = lyricsdevService.parseTranscriptTimeline('1. satu\n2. dua', 8);
        assert.strictEqual(parsedPlainTimeline.length, 2);
        assert.strictEqual(parsedPlainTimeline[1].text, 'dua');

        const transcribeCalls = [];
        const generateCalls = [];
        uno.hasApiKey = () => true;
        uno.transcribe = async ({ model }) => {
            transcribeCalls.push(model);
            if (model === 'gemini-4-neon') throw new Error('neon busy');
            return '[{"start": 0.5, "end": 2.2, "text": "kau datang lagi"}]';
        };
        uno.generate = async ({ model }) => {
            generateCalls.push(model);
            if (model === 'gemini-4-neon') throw new Error('neon busy');
            return '[{"code":"await kau.datang(\\"lagi\\");","indent":1,"highlightWord":"datang","autocomplete":["datang","dulu","dirimu"],"badge":{"type":"info","label":"⚡ synced"},"tooltip":"still here","terminalLog":"sync ok"}]';
        };

        const unoLines = await lyricsdevService.transcribeAudioLyrics(Buffer.from('fake'), 'audio/mpeg', 5);
        assert.deepStrictEqual(transcribeCalls, ['gemini-4-neon', 'gemini-4-hydrogen']);
        assert.strictEqual(unoLines[0].text, 'kau datang lagi');

        const unoCoded = await lyricsdevService.codeifyLyrics(unoLines, 'Test Uno', 'dark', 'test-user');
        assert.deepStrictEqual(generateCalls, ['gemini-4-neon', 'gemini-4-hydrogen']);
        assert.strictEqual(unoCoded[0].highlightWord, 'datang');
        assert.strictEqual(unoCoded[0].badge?.label, '⚡ synced');

        let capturedPrompt = '';
        uno.transcribe = async ({ prompt }) => {
            capturedPrompt = prompt;
            return '[{"start": 0.4, "end": 2.6, "text": "hold me close"}]';
        };
        const aligned = await lyricsdevService.alignLyricsWithAudio(
            Buffer.from('fake'),
            'audio/mpeg',
            5,
            { referenceLyrics: 'hold me close\nnever let go', title: 'Unity' }
        );
        assert(capturedPrompt.includes('hold me close'), 'Prompt alignLyricsWithAudio harus menyertakan referenceLyrics');
        assert.strictEqual(aligned.source, 'unorouter-aligned');
        assert.strictEqual(aligned.lines[0].text, 'hold me close');
    } finally {
        uno.hasApiKey = origHasApiKey;
        uno.transcribe = origTranscribe;
        uno.generate = origGenerate;
        if (prevLyricsModel !== undefined) process.env.LYRICSDEV_AI_MODEL = prevLyricsModel;
        else delete process.env.LYRICSDEV_AI_MODEL;
        if (prevUnoDefault !== undefined) process.env.UNOROUTER_DEFAULT_MODEL = prevUnoDefault;
        else delete process.env.UNOROUTER_DEFAULT_MODEL;
        if (prevUnoKey !== undefined) process.env.UNOROUTER_API_KEY = prevUnoKey;
        else delete process.env.UNOROUTER_API_KEY;
    }

    // 4. Synthetic audio + renderLyricsDevMp4 for dark & pastel themes
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiroko-lyricsdev-test-'));
    try {
        const downloaderService = require('../services/downloader.service');
        const ffmpegBin = downloaderService.resolveFfmpegLocation() || 'ffmpeg';
        const synthMp3 = path.join(tmpDir, 'synth.mp3');
        const synthRes = spawnSync(ffmpegBin, [
            '-y', '-hide_banner', '-loglevel', 'error',
            '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3.5',
            '-acodec', 'libmp3lame', '-ar', '44100', '-ac', '2', '-b:a', '128k',
            synthMp3
        ], { encoding: 'utf8' });
        assert.strictEqual(synthRes.status, 0, `Synthetic MP3 gagal dibuat: ${synthRes.stderr}`);
        const synthBuf = fs.readFileSync(synthMp3);
        assert(synthBuf.length > 5000, 'Synthetic MP3 harus valid');

        const shortTimeline = lyricsdevService.distributePlainLyrics([
            'belum juga kah kau menyadarinya',
            'akulah yang pantas untuk kau cintai'
        ], 3.2);
        const shortCoded = lyricsdevService.fallbackCodeifyLines(shortTimeline, 'Cuma Kamu');

        for (const themeKey of ['dark', 'pastel']) {
            const mp4 = await lyricsdevService.renderLyricsDevMp4({
                audioPath: synthMp3,
                duration: 3.2,
                title: 'Cuma Kamu',
                artist: 'Bot Shiroko',
                themeKey,
                codedLines: shortCoded,
                fps: 15
            });
            assert(mp4.length > 20 * 1024, `MP4 (${themeKey}) terlalu kecil: ${mp4.length} bytes`);
            assert(hasFtypHeader(mp4), `MP4 (${themeKey}) harus punya header ftyp yang valid`);
        }

        // 4b. End-to-end Remotion render test
        const remotionMp4 = await lyricsdevService.renderLyricsDevRemotion({
            audioPath: synthMp3,
            duration: 3.0,
            title: 'Unity Test',
            artist: 'Alan Walker',
            themeKey: 'ide',
            codedLines: shortCoded,
            fps: 15
        });
        assert(remotionMp4.length > 20 * 1024, `Remotion MP4 terlalu kecil: ${remotionMp4.length} bytes`);
        assert(hasFtypHeader(remotionMp4), 'Remotion MP4 harus punya header ftyp yang valid');

        // 5. Command handler integration tests
        const ignored = createMockCtx({ textClean: ',ping' });
        assert.strictEqual(await lyricsdevCmd.handle(ignored.ctx), false, 'Command lain tidak boleh ditangani lyricsdev');

        const helpMock = createMockCtx({ textClean: ',lyricsdev' });
        assert.strictEqual(await lyricsdevCmd.handle(helpMock.ctx), true, ',lyricsdev tanpa argumen harus tampilkan bantuan');
        assert(helpMock.replies[0]?.includes('Mode Auto') && helpMock.replies[0]?.includes('Mode Reply'), 'Teks bantuan harus lengkap');

        const replyMock = createMockCtx({
            textClean: ',codedev 00:00 - 00:05 | cyber\nbelum juga kah kau\nmenyadarinya sekarang',
            isOwner: true,
            isQuoted: true,
            quotedType: 'audioMessage',
            quotedMsg: { audioMessage: { mimetype: 'audio/mpeg', fileLength: synthBuf.length } },
            downloadMediaBaileys: async () => synthBuf
        });
        assert.strictEqual(await lyricsdevCmd.handle(replyMock.ctx), true, ',codedev reply harus ditangani');
        const videoMsg = replyMock.sent.find(s => s.content && Buffer.isBuffer(s.content.video));
        assert(videoMsg, ',codedev reply harus mengirim buffer video MP4');
        assert(hasFtypHeader(videoMsg.content.video), 'Video yang dikirim harus berupa MP4 valid');
        assert.strictEqual(videoMsg.options?.quoted, replyMock.rawMsg, 'options.quoted harus merujuk ke ctx.msg asli');
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }

    console.log('✅ All lyricsdev tests passed!');
    process.exit(0);
})().catch(err => {
    console.error('❌ Test failed:', err);
    process.exit(1);
});
