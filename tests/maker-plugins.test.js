const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { createCanvas } = require('@napi-rs/canvas');

const makerPlugins = require('../commands/maker-plugins');
const mediaQueue = require('../services/media-queue.service');
const commandCatalog = require('../config/command-catalog');

const root = path.join(__dirname, '..');
const pluginDir = path.join(root, 'plugins', 'maker');
const assetDir = path.join(root, 'assets', 'maker-plugins');

function createMockCtx(overrides = {}) {
    const sent = [];
    const replies = [];
    const rawMsg = overrides.msg || { key: { remoteJid: '628123@s.whatsapp.net', id: 'MSG_1' }, pushName: 'Sensei' };
    const ctx = {
        sock: {
            sendMessage: async (jid, content, options) => {
                sent.push({ jid, content, options });
                return { key: { id: 'SENT_1' } };
            },
            profilePictureUrl: async () => null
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
        quotedText: overrides.quotedText || '',
        quotedStanzaId: overrides.quotedStanzaId || null,
        quotedParticipant: overrides.quotedParticipant || null,
        downloadMediaBaileys: overrides.downloadMediaBaileys || (async () => {
            throw new Error('No media');
        }),
        reply: async (t) => {
            replies.push(t);
        }
    };
    return { ctx, sent, replies, rawMsg };
}

(async () => {
    // 1. Check all 27 .mjs plugin files exist and pass node --check
    const mjsFiles = fs.readdirSync(pluginDir).filter(f => f.endsWith('.mjs')).sort();
    assert.strictEqual(mjsFiles.length, 27, `Harus ada 27 file .mjs di plugins/maker, ditemukan ${mjsFiles.length}`);
    for (const file of mjsFiles) {
        const res = spawnSync(process.execPath, ['--check', path.join(pluginDir, file)], { encoding: 'utf8' });
        assert.strictEqual(res.status, 0, `Syntax check gagal untuk ${file}: ${res.stderr}`);
    }

    // 2. Every PLUGIN_COMMANDS entry maps to a loadable ESM handler function
    const uniqueFiles = [...new Set(Object.values(makerPlugins.PLUGIN_COMMANDS))];
    assert.strictEqual(uniqueFiles.length, 27, 'PLUGIN_COMMANDS harus memetakan tepat 27 file plugin unik');
    for (const file of uniqueFiles) {
        const fn = await makerPlugins.loadPlugin(file);
        assert.strictEqual(typeof fn, 'function', `Plugin ${file} harus mengekspor function handler`);
    }

    // 3. No duplicate command/alias across command-catalog.js
    const allCatalogTokens = [];
    for (const cat of commandCatalog.COMMAND_CATALOG || []) {
        for (const item of cat.commands || []) {
            allCatalogTokens.push(item.cmd.toLowerCase());
            for (const alias of item.aliases || []) {
                allCatalogTokens.push(alias.toLowerCase());
            }
        }
    }
    const seen = new Set();
    const dupes = [];
    for (const tok of allCatalogTokens) {
        if (seen.has(tok)) dupes.push(tok);
        seen.add(tok);
    }
    assert.deepStrictEqual(dupes, [], `Tidak boleh ada duplikat command/alias di command-catalog.js: ${dupes.join(', ')}`);

    // 4. All 25 local u.pone.rs assets exist and local fetch returns 200 JPEG
    const assetFiles = fs.readdirSync(assetDir);
    assert.strictEqual(assetFiles.length, 25, `Harus ada 25 aset lokal u.pone.rs, ditemukan ${assetFiles.length}`);
    makerPlugins.installLocalAssetFetch();
    const localResp = await fetch('https://u.pone.rs/cewntvyy.jpg');
    assert.strictEqual(localResp.status, 200, 'Fetch lokal u.pone.rs harus mengembalikan HTTP 200');
    const localBuf = Buffer.from(await localResp.arrayBuffer());
    assert(localBuf.length > 1000 && localBuf[0] === 0xff && localBuf[1] === 0xd8, 'Aset lokal cewntvyy.jpg harus berupa JPEG valid');

    // 5. Non-matching commands must return false (e.g. ,catatan tetap milik productivity.js)
    const nonMatch = createMockCtx({ textClean: ',catatan tes saja' });
    assert.strictEqual(await makerPlugins.handle(nonMatch.ctx), false, ',catatan harus dilewati oleh makerPlugins');

    // 6. Render test 1: ,catatanimg (text-only + local u.pone.rs background + quoted unwrap)
    const catatanMock = createMockCtx({ textClean: ',catatanimg Halo Sensei\nBaris kedua' });
    assert.strictEqual(await makerPlugins.handle(catatanMock.ctx), true, ',catatanimg harus ditangani');
    const imgMsg1 = catatanMock.sent.find(s => s.content && Buffer.isBuffer(s.content.image));
    assert(imgMsg1, ',catatanimg harus mengirim buffer gambar');
    assert.strictEqual(imgMsg1.options?.quoted, catatanMock.rawMsg, 'options.quoted harus berupa ctx.msg asli');

    // 7. Render test 2: ,calliphone (image-input plugin via quoted image download)
    const sampleCanvas = createCanvas(64, 64);
    const sctx = sampleCanvas.getContext('2d');
    sctx.fillStyle = '#3366ff';
    sctx.fillRect(0, 0, 64, 64);
    const samplePng = await sampleCanvas.encode('png');

    const callMock = createMockCtx({
        textClean: ',calliphone Shiroko | 01:23:45',
        isQuoted: true,
        quotedType: 'imageMessage',
        quotedMsg: { imageMessage: { mimetype: 'image/png', fileLength: samplePng.length } },
        downloadMediaBaileys: async () => samplePng
    });
    assert.strictEqual(await makerPlugins.handle(callMock.ctx), true, ',calliphone harus ditangani');
    const imgMsg2 = callMock.sent.find(s => s.content && Buffer.isBuffer(s.content.image));
    assert(imgMsg2, ',calliphone harus mengirim buffer gambar PNG');

    // 8. Render test 3: ,fakecalldc2 (2-step interactive photo1 -> reply photo2 flow)
    const dcStep1 = createMockCtx({
        textClean: ',fakecalldc2',
        msgType: 'imageMessage',
        normalizedMessage: { imageMessage: { mimetype: 'image/png', fileLength: samplePng.length } },
        downloadMediaBaileys: async () => samplePng
    });
    assert.strictEqual(await makerPlugins.handle(dcStep1.ctx), true, ',fakecalldc2 tahap 1 harus ditangani');
    assert(dcStep1.sent.some(s => /Foto 1 diterima/i.test(s.content?.text || '')), ',fakecalldc2 tahap 1 harus meminta foto ke 2');

    const dcStep2 = createMockCtx({
        textClean: '',
        msgType: 'imageMessage',
        normalizedMessage: { imageMessage: { mimetype: 'image/png', fileLength: samplePng.length } },
        isQuoted: true,
        quotedType: 'conversation',
        quotedMsg: { conversation: '📷 Foto 1 diterima.' },
        quotedStanzaId: 'SENT_1',
        downloadMediaBaileys: async () => samplePng
    });
    assert.strictEqual(await makerPlugins.handle(dcStep2.ctx), true, ',fakecalldc2 tahap 2 (reply foto ke-2) harus ditangani');
    const imgMsg3 = dcStep2.sent.find(s => s.content && Buffer.isBuffer(s.content.image));
    assert(imgMsg3, ',fakecalldc2 tahap 2 harus mengirim buffer gambar');

    // 9. Render test 4: ,quote (pure canvas text quote)
    const quoteMock = createMockCtx({ textClean: ',quote Hidup tenang bersama Shiroko' });
    assert.strictEqual(await makerPlugins.handle(quoteMock.ctx), true, ',quote harus ditangani');
    const imgMsg4 = quoteMock.sent.find(s => s.content && Buffer.isBuffer(s.content.image));
    assert(imgMsg4, ',quote harus mengirim buffer gambar');

    // 10. Verify mediaQueue is clean
    assert.deepStrictEqual(mediaQueue.getStatus(), { active: 0, queued: 0, maxActive: 2 }, 'mediaQueue harus bersih setelah pengujian');

    console.log(`Maker plugins test lulus: ${mjsFiles.length} plugin ESM valid, ${assetFiles.length} aset lokal siap, 3 render end-to-end berhasil.`);
    process.exit(0);
})().catch(err => {
    console.error(err);
    process.exit(1);
});
