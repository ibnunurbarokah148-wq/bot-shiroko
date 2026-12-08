const assert = require('assert');
const downloaderService = require('../services/downloader.service');
const groupService = require('../services/group.service');
const gamesCmd = require('../commands/games');

// 1. Test Downloader Platform Detection (termasuk TikTok)
assert.strictEqual(downloaderService.detectPlatform('https://www.instagram.com/reel/C3x9Zb/'), 'instagram');
assert.strictEqual(downloaderService.detectPlatform('https://youtu.be/dQw4w9WgXcQ'), 'youtube');
assert.strictEqual(downloaderService.detectPlatform('https://vt.tiktok.com/ZSY12345/'), 'tiktok');
assert.strictEqual(downloaderService.detectPlatform('https://pin.it/7a8b9c'), 'pinterest');
assert.strictEqual(downloaderService.detectPlatform('https://www.facebook.com/watch/?v=123'), 'facebook');
assert.strictEqual(downloaderService.detectPlatform('https://x.com/username/status/123'), 'twitter');
assert.strictEqual(downloaderService.detectPlatform('https://www.capcut.com/template-detail/123'), 'capcut');
assert.strictEqual(downloaderService.detectPlatform('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT'), 'spotify');
assert.strictEqual(downloaderService.detectPlatform('https://www.mediafire.com/file/abc123xyz/document.pdf/file'), 'mediafire');
assert.strictEqual(typeof downloaderService.downloadTikTok, 'function');
assert.strictEqual(typeof downloaderService.fetchTikTokDetail, 'function');

// 2. Test Judol & Phishing Pattern Detection
assert.strictEqual(groupService.isJudol('Ayo daftar slot gacor hari ini maxwin zeus!'), true);
assert.strictEqual(groupService.isJudol('Depo 25 bonus 25 pragmatic play'), true);
assert.strictEqual(groupService.isJudol('Claim dana kaget gratis di https://scam.example.com'), true);
assert.strictEqual(groupService.isJudol('Halo teman-teman besok ada kerja kelompok ya'), false);

// 3. Test Games cleanText Unicode & Mojibake Normalization
assert.strictEqual(gamesCmd.cleanText('Halo\u2026 apa kabar\u2013teman'), 'Halo... apa kabar-teman');

// 4. Test Module Exports & Encoding Cleanliness
const downloaderCmd = require('../commands/downloader');
const stickerCmd = require('../commands/sticker');
const toolsCmd = require('../commands/tools');
const animeCmd = require('../commands/anime');

assert.strictEqual(typeof downloaderCmd.handle, 'function');
assert.strictEqual(typeof stickerCmd.handle, 'function');
assert.strictEqual(typeof toolsCmd.handle, 'function');
assert.strictEqual(typeof animeCmd.handle, 'function');

const fs = require('fs');
const path = require('path');
for (const file of ['commands/anime.js', 'commands/downloader.js', 'commands/sticker.js', 'commands/tools.js', 'commands/data.js', 'commands-dc/waifu.js']) {
    const content = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    assert.strictEqual(/dY\s+|dYZ|dY\?|dY~/.test(content), false, `Masih ada mojibake emoji di ${file}`);
}

const dataCmd = require('../commands/data');
const reminderCmd = require('../commands/reminder');
const discordWaifu = require('../commands-dc/waifu');
const { dbTodos } = require('../config/db');

(async () => {
    const mockUser = '6281234567890@s.whatsapp.net';

    // 5. Pastikan ,neko sudah dihapus & ,waifu/,pixiv ditangani commands/data.js
    const nekoReplies = [];
    const nekoHandled = await dataCmd.handle({
        senderId: mockUser, from: mockUser, isOwner: false, isGroup: false,
        textClean: ',neko', textLower: ',neko', msg: { key: { id: 'm1' } },
        reply: async (t) => nekoReplies.push(t), sock: {}
    });
    assert.strictEqual(nekoHandled, false, ',neko harus tidak lagi ditangani');

    const waifuReplies = [];
    const waifuHandled = await dataCmd.handle({
        senderId: mockUser, from: mockUser, isOwner: false, isGroup: false,
        textClean: ',waifu', textLower: ',waifu', msg: { key: { id: 'm2' } },
        reply: async (t) => waifuReplies.push(t), sock: {}
    });
    assert.strictEqual(waifuHandled, true, ',waifu tanpa argumen harus ditangani commands/data.js');
    assert(/,waifu shiroko/i.test(waifuReplies[0]) && /,mybini/i.test(waifuReplies[0]), 'Panduan ,waifu harus memberi contoh dan membedakan dari ,mybini');

    const sentGatewayMenus = [];
    const state = require('../config/state');
    const waifuSearchHandled = await dataCmd.handle({
        senderId: mockUser, from: mockUser, isOwner: false, isGroup: false,
        textClean: ',waifu shiroko', textLower: ',waifu shiroko', msg: { key: { id: 'm2b' } },
        reply: async () => {},
        sock: { sendMessage: async (_jid, payload) => { sentGatewayMenus.push(payload.text); return { key: { id: 'gw1' } }; } }
    });
    delete state.sesiWaifu[mockUser];
    assert.strictEqual(waifuSearchHandled, true, ',waifu shiroko harus ditangani');
    assert(/Pixiv/i.test(sentGatewayMenus[0]) && /Zerochan/i.test(sentGatewayMenus[0]) && /Danbooru/i.test(sentGatewayMenus[0]), 'Menu gateway ,waifu harus menampilkan Pixiv, Zerochan, dan Danbooru');

    const pixivReplies = [];
    const pixivHandled = await dataCmd.handle({
        senderId: mockUser, from: mockUser, isOwner: false, isGroup: false,
        textClean: ',pixiv', textLower: ',pixiv', msg: { key: { id: 'm3' } },
        reply: async (t) => pixivReplies.push(t), sock: {}
    });
    assert.strictEqual(pixivHandled, true, ',pixiv tanpa argumen harus memberi panduan tag');
    assert(/Contoh:/i.test(pixivReplies[0]));

    // Pastikan ,next tanpa sesi aktif memberi panduan, bukan jatuh ke AI
    const nextNoSessionReplies = [];
    const nextNoSessionHandled = await dataCmd.handle({
        senderId: mockUser, from: mockUser, isOwner: false, isGroup: false,
        textClean: ',next', textLower: ',next', msg: { key: { id: 'm3b' } },
        reply: async (t) => nextNoSessionReplies.push(t), sock: {}
    });
    assert.strictEqual(nextNoSessionHandled, true, ',next tanpa sesi aktif harus ditangani commands/data.js');
    assert(/,waifu/i.test(nextNoSessionReplies[0]) && /,pixiv/i.test(nextNoSessionReplies[0]), 'Pesan ,next tanpa sesi harus mengarahkan ke ,waifu / ,pixiv');

    // Pastikan sesiWaifu pada step gateway tidak mencegat chat acak non-reply
    await dataCmd.handle({
        senderId: mockUser, from: mockUser, isOwner: false, isGroup: false,
        textClean: ',waifu shiroko', textLower: ',waifu shiroko', msg: { key: { id: 'm3c' } },
        reply: async () => {},
        sock: { sendMessage: async () => ({ key: { id: 'gw2' } }) }
    });
    assert(state.sesiWaifu[mockUser], 'Sesi waifu harus aktif setelah ,waifu shiroko');
    const strayReplies = [];
    const strayHandled = await dataCmd.handle({
        senderId: mockUser, from: mockUser, isOwner: false, isGroup: false,
        isQuoted: false, quotedStanzaId: null,
        textClean: 'halo lagi ngapain', textLower: 'halo lagi ngapain', msg: { key: { id: 'm3d' } },
        reply: async (t) => strayReplies.push(t), sock: {}
    });
    assert.strictEqual(strayHandled, false, 'Chat acak non-reply saat step gateway harus melepas sesi dan return false');
    assert.strictEqual(state.sesiWaifu[mockUser], undefined, 'Sesi waifu harus dihapus setelah dilewati chat acak non-reply');

    // Pastikan komikuService & ,komik / ,komiku tanpa argumen berfungsi aman
    const komikuService = require('../services/komiku.service');
    assert.strictEqual(
        komikuService.normalizeKomikuUrl('solo-leveling-id', 'manga'),
        'https://komiku.org/manga/solo-leveling-id/'
    );
    assert.strictEqual(
        komikuService.normalizeKomikuUrl('https://komiku.org/manga/solo-leveling-id/', 'manga'),
        'https://komiku.org/manga/solo-leveling-id/'
    );
    assert.throws(() => komikuService.normalizeKomikuUrl('https://evil.example.com/manga/test', 'manga'), /komiku\.org/);
    assert.throws(() => komikuService.normalizeKomikuUrl('http://127.0.0.1/admin', 'manga'), /SSRF|internal/i);

    for (const cmd of [',komik', ',komiku']) {
        const kReplies = [];
        const kHandled = await animeCmd.handle({
            senderId: mockUser, from: mockUser, isOwner: false, isGroup: false,
            textClean: cmd, isQuoted: false, quotedMsg: null, quotedType: null,
            reply: async (t) => kReplies.push(t), sock: {},
            downloadMediaBaileys: async () => Buffer.alloc(0)
        });
        assert.strictEqual(kHandled, true, `${cmd} tanpa argumen harus ditangani commands/anime.js`);
        assert(/detail/i.test(kReplies[0]) && /baca/i.test(kReplies[0]), `${cmd} harus menampilkan panduan detail dan baca`);
    }

    // Pastikan auto-read selalu dipanggil sebelum bot mulai mengetik / mengirim balasan
    const {
        createInteractionAckHelper,
        createAckWrappedSocket
    } = require('../handlers/message');
    {
        const events = [];
        const testMsg = { key: { id: 'ack-1', remoteJid: mockUser, fromMe: false } };
        const fakeSock = {
            readMessages: async (keys) => events.push(['read', keys.map(k => k.id)]),
            sendPresenceUpdate: async (p, jid) => events.push(['presence', p, jid]),
            sendMessage: async (jid, content) => events.push(['send', jid, content])
        };
        const ack = createInteractionAckHelper(fakeSock, testMsg, mockUser);
        await ack.startTyping('composing');
        await ack.startTyping('composing');
        await ack.stopTyping();
        await ack.stopTyping();
        assert.deepStrictEqual(events, [
            ['read', ['ack-1']],
            ['presence', 'composing', mockUser],
            ['presence', 'composing', mockUser],
            ['presence', 'paused', mockUser]
        ], 'readMessages harus dipanggil sekali sebelum composing dan stopTyping paused sekali');

        // Abaikan status@broadcast dan fromMe: true
        const skipEvents = [];
        const skipSock = {
            readMessages: async () => skipEvents.push('read'),
            sendPresenceUpdate: async () => skipEvents.push('presence')
        };
        const ackBroadcast = createInteractionAckHelper(skipSock, { key: { id: 'b1', fromMe: false } }, 'status@broadcast');
        await ackBroadcast.startTyping('composing');
        const ackFromMe = createInteractionAckHelper(skipSock, { key: { id: 'f1', fromMe: true } }, mockUser);
        await ackFromMe.startTyping('composing');
        assert.deepStrictEqual(skipEvents, [], 'status@broadcast dan fromMe tidak boleh memicu read/typing');

        // Uji createAckWrappedSocket
        const wrapEvents = [];
        const baseSock = {
            readMessages: async (keys) => wrapEvents.push(['read', keys[0].id]),
            sendPresenceUpdate: async (p, jid) => wrapEvents.push(['presence', p, jid]),
            sendMessage: async (jid, content) => wrapEvents.push(['send', jid, Object.keys(content)[0]])
        };
        const ackWrap = createInteractionAckHelper(baseSock, { key: { id: 'w1', fromMe: false } }, mockUser);
        const wrapped = createAckWrappedSocket(baseSock, mockUser, ackWrap);
        await wrapped.sendMessage(mockUser, { delete: { id: 'old' } });
        assert.deepStrictEqual(wrapEvents, [['send', mockUser, 'delete']], 'Pesan delete tidak boleh memicu readMessages');
        await wrapped.sendPresenceUpdate('composing', mockUser);
        await wrapped.sendMessage(mockUser, { text: 'halo' });
        assert.deepStrictEqual(wrapEvents, [
            ['send', mockUser, 'delete'],
            ['read', 'w1'],
            ['presence', 'composing', mockUser],
            ['send', mockUser, 'text']
        ], 'Wrapped socket harus memanggil readMessages sebelum composing dan sendMessage');

        const wrapSendEvents = [];
        const baseSock2 = {
            readMessages: async (keys) => wrapSendEvents.push(['read', keys[0].id]),
            sendPresenceUpdate: async (p, jid) => wrapSendEvents.push(['presence', p, jid]),
            sendMessage: async (jid, content) => wrapSendEvents.push(['send', jid, Object.keys(content)[0]])
        };
        const ackWrap2 = createInteractionAckHelper(baseSock2, { key: { id: 'w2', fromMe: false } }, mockUser);
        const wrapped2 = createAckWrappedSocket(baseSock2, mockUser, ackWrap2);
        await wrapped2.sendMessage(mockUser, { text: 'langsung' });
        assert.deepStrictEqual(wrapSendEvents, [
            ['read', 'w2'],
            ['send', mockUser, 'text']
        ], 'Wrapped sendMessage langsung harus memicu readMessages sebelum sendMessage');
    }

    // Pastikan error-handler menyembunyikan kode error/detail teknis dari user
    const { isSafeUserErrorMessage, handleUserError } = require('../utils/error-handler');
    {
        const origConsoleError = console.error;
        const logged = [];
        console.error = (...args) => logged.push(args.join(' '));
        try {
            const techSamples = [
                new Error('Request failed with status code 500'),
                new Error('connect ETIMEDOUT 135.181.39.91:443'),
                new Error('FFmpeg gagal: [mp3 @ 0x123] Invalid data'),
                new Error('UnoRouter Error (request id: 202612031501): status_code=429'),
                new TypeError("Cannot read properties of undefined (reading 'title')"),
                new Error('ENOENT: no such file or directory, open /home/user/bot-shiroko/tmp/a.mp3'),
                new Error('HTTP 502 Bad Gateway')
            ];
            for (const err of techSamples) {
                assert.strictEqual(isSafeUserErrorMessage(err.message), false, `Harus dianggap error teknis: ${err.message}`);
                const msgOut = handleUserError('TEST', err, '❌ Terjadi kesalahan.', { allowSafeMessage: true });
                assert.strictEqual(msgOut, '❌ Terjadi kesalahan.', `Error teknis tidak boleh bocor ke user: ${err.message}`);
            }

            const friendly = new Error('Anime "xyz" tidak ditemukan di AniList.');
            assert.strictEqual(isSafeUserErrorMessage(friendly.message), true, 'Pesan validasi/not-found ramah harus dianggap aman');
            assert.strictEqual(
                handleUserError('TEST', friendly, '❌ Fallback.', { allowSafeMessage: true }),
                '❌ Anime "xyz" tidak ditemukan di AniList.'
            );
            assert.strictEqual(
                handleUserError('TEST', friendly, '❌ Fallback.'),
                '❌ Fallback.'
            );
            assert(logged.length >= techSamples.length + 2, 'Detail error harus tetap dicatat ke terminal log');
        } finally {
            console.error = origConsoleError;
        }
    }

    // 6. Pastikan ,bucin aktif dari config/game-data/bucin.json
    const bucinReplies = [];
    const bucinHandled = await gamesCmd.handle({
        senderId: mockUser, from: mockUser, isOwner: false, isGroup: false,
        textClean: ',bucin', textLower: ',bucin', msg: { key: { id: 'm4' } },
        reply: async (t) => bucinReplies.push(t), sock: {}
    });
    assert.strictEqual(bucinHandled, true, ',bucin harus ditangani commands/games.js');
    assert(bucinReplies.length === 1 && bucinReplies[0].length > 10, ',bucin harus mengirim kutipan gombal');

    // 7. Pastikan kompatibilitas alias ,tugas diarahkan ke todo
    const tugasReplies = [];
    const tugasHandled = await reminderCmd.handle({
        senderId: '__test_tugas__@s.whatsapp.net', from: mockUser, isOwner: false, isGroup: false,
        textClean: ',tugas', textLower: ',tugas', msg: { key: { id: 'm5' } },
        reply: async (t) => tugasReplies.push(t), sock: {}
    });
    delete dbTodos['__test_tugas__@s.whatsapp.net'];
    assert.strictEqual(tugasHandled, true, ',tugas harus ditangani sebagai alias kompatibilitas di commands/reminder.js');
    assert(/TODO LIST/i.test(tugasReplies[0]) && /,todo/i.test(tugasReplies[0]), 'Alias ,tugas harus menampilkan todo dan catatan migrasi');

    // 8. Pastikan Discord !waifu & !next mempertahankan prefix !
    const dcReplies = [];
    await discordWaifu.handle({
        author: { id: 'u1' },
        channel: { id: 'c1', nsfw: false },
        content: '!waifu',
        reply: async (t) => dcReplies.push(t)
    });
    assert(/!waifu/i.test(dcReplies[0]), 'Discord !waifu harus mempertahankan prefix !');

    const dcNextReplies = [];
    await discordWaifu.handleNext({
        author: { id: 'u_none' },
        channel: { id: 'c_none', nsfw: false },
        reply: async (t) => dcNextReplies.push(t)
    });
    assert(/!waifu/i.test(dcNextReplies[0]), 'Discord !next tanpa sesi harus memberi arahan !waifu');

    // 9. Pastikan cache fallback, unwrap/merge pesan View Once, dan handler ,rvo bekerja
    const { cacheMessage, getMessageFromCache } = require('../config/cache');
    const {
        unwrapMessage,
        getPrimaryMessageType,
        mergeQuotedMessages,
        hasDownloadableMedia
    } = require('../handlers/message');

    const voMsgId = 'test-vo-msg-1';
    const voSenderLid = '123456789@lid';
    const voRawMessage = {
        key: { id: voMsgId, remoteJid: voSenderLid, participant: voSenderLid },
        message: {
            messageContextInfo: { deviceListMetadataVersion: 2 },
            ephemeralMessage: {
                message: {
                    viewOnceMessageV2: {
                        message: {
                            imageMessage: {
                                url: 'https://mmg.whatsapp.net/v/t62.7118-24/test-vo.enc',
                                directPath: '/v/t62.7118-24/test-vo.enc',
                                mediaKey: Buffer.from([1, 2, 3, 4]),
                                mimetype: 'image/jpeg',
                                caption: 'Rahasia',
                                viewOnce: true
                            }
                        }
                    }
                }
            }
        }
    };
    cacheMessage(voSenderLid, voRawMessage);
    const cachedByDifferentJid = getMessageFromCache(mockUser, voMsgId);
    assert.strictEqual(cachedByDifferentJid?.key?.id, voMsgId, 'getMessageFromCache harus mendukung fallback lintas JID');

    const unwrappedCached = unwrapMessage(cachedByDifferentJid.message);
    assert.strictEqual(getPrimaryMessageType(unwrappedCached), 'imageMessage', 'unwrapMessage & getPrimaryMessageType harus mengekstrak imageMessage dari nested wrapper');

    const strippedReplyQuoted = unwrapMessage({ viewOnceMessageV2: {} });
    const mergedEmptyWrapper = mergeQuotedMessages(strippedReplyQuoted, unwrappedCached);
    assert.strictEqual(getPrimaryMessageType(mergedEmptyWrapper), 'imageMessage', 'mergeQuotedMessages harus memulihkan imageMessage dari cache saat quoted wrapper kosong');
    assert.strictEqual(hasDownloadableMedia(mergedEmptyWrapper.imageMessage), true, 'Media hasil merge harus memiliki mediaKey dan url/directPath');

    const strippedPartialReply = unwrapMessage({
        viewOnceMessageV2: {
            message: {
                imageMessage: { mimetype: 'image/jpeg', viewOnce: true }
            }
        }
    });
    const mergedPartial = mergeQuotedMessages(strippedPartialReply, unwrappedCached);
    assert.strictEqual(hasDownloadableMedia(mergedPartial.imageMessage), true, 'mergeQuotedMessages harus menambal mediaKey & directPath yang dipangkas WhatsApp');

    // Uji handler ,rvo untuk imageMessage, ptvMessage, audioMessage (ptt), dan error mediaKey kosong
    const rvoSentPayloads = [];
    const rvoReplies = [];
    const rvoHandledImg = await toolsCmd.handle({
        sock: { sendMessage: async (_jid, payload) => { rvoSentPayloads.push(payload); } },
        msg: { key: { id: 'rvo-1' } },
        from: mockUser,
        senderId: mockUser,
        isOwner: true,
        quotedParticipant: voSenderLid,
        textClean: ',rvo',
        isQuoted: true,
        quotedMsg: mergedPartial,
        quotedType: 'imageMessage',
        reply: async (t) => rvoReplies.push(t),
        downloadMediaBaileys: async (node, type) => {
            assert.strictEqual(type, 'image');
            assert(node.mediaKey && node.directPath);
            return Buffer.from('fake-image-bytes');
        }
    });
    assert.strictEqual(rvoHandledImg, true, ',rvo image View Once harus ditangani');
    assert(Buffer.isBuffer(rvoSentPayloads[0]?.image), ',rvo harus mengirim ulang buffer gambar');
    assert(/Rahasia/.test(rvoSentPayloads[0]?.caption), ',rvo harus menyertakan caption asli');

    const rvoPtvPayloads = [];
    await toolsCmd.handle({
        sock: { sendMessage: async (_jid, payload) => { rvoPtvPayloads.push(payload); } },
        msg: { key: { id: 'rvo-2' } },
        from: mockUser,
        senderId: mockUser,
        isOwner: true,
        quotedParticipant: voSenderLid,
        textClean: ',rvo',
        isQuoted: true,
        quotedMsg: {
            ptvMessage: {
                directPath: '/v/t62.7161-24/test-ptv.enc',
                mediaKey: Buffer.from([5, 6, 7, 8]),
                mimetype: 'video/mp4'
            }
        },
        quotedType: 'ptvMessage',
        reply: async () => {},
        downloadMediaBaileys: async (_node, type) => {
            assert.strictEqual(type, 'video');
            return Buffer.from('fake-ptv-bytes');
        }
    });
    assert(Buffer.isBuffer(rvoPtvPayloads[0]?.video), ',rvo harus mendukung ptvMessage dan mengirimnya sebagai video');

    const rvoAudioPayloads = [];
    await toolsCmd.handle({
        sock: { sendMessage: async (_jid, payload) => { rvoAudioPayloads.push(payload); } },
        msg: { key: { id: 'rvo-3' } },
        from: mockUser,
        senderId: mockUser,
        isOwner: true,
        quotedParticipant: voSenderLid,
        textClean: ',rvo',
        isQuoted: true,
        quotedMsg: {
            audioMessage: {
                url: 'https://mmg.whatsapp.net/v/t62.7114-24/test-vn.enc',
                mediaKey: Buffer.from([9, 10, 11, 12]),
                mimetype: 'audio/ogg; codecs=opus',
                ptt: true
            }
        },
        quotedType: 'audioMessage',
        reply: async () => {},
        downloadMediaBaileys: async (_node, type) => {
            assert.strictEqual(type, 'audio');
            return Buffer.from('fake-audio-bytes');
        }
    });
    assert(Buffer.isBuffer(rvoAudioPayloads[0]?.audio), ',rvo harus mengirim ulang buffer audio');
    assert.strictEqual(rvoAudioPayloads[0]?.ptt, true, ',rvo harus mempertahankan flag ptt untuk voice note');

    const rvoMissingKeyReplies = [];
    await toolsCmd.handle({
        sock: { sendMessage: async () => { throw new Error('Tidak boleh memanggil sendMessage saat mediaKey kosong'); } },
        msg: { key: { id: 'rvo-4' } },
        from: mockUser,
        senderId: mockUser,
        isOwner: true,
        textClean: ',rvo',
        isQuoted: true,
        quotedMsg: { viewOnceMessageV2: {} },
        quotedType: 'viewOnceMessageV2',
        reply: async (t) => rvoMissingKeyReplies.push(t),
        downloadMediaBaileys: async () => { throw new Error('Tidak boleh dipanggil'); }
    });
    assert(/kunci medianya tidak tersedia/i.test(rvoMissingKeyReplies[0]), ',rvo harus memberi pesan informatif saat wrapper viewOnce kosong / belum ter-cache');

    // 9b. Uji Android companion mode, cache khusus View Once 24 jam, dan deteksi rekursif View Once
    const {
        cacheViewOnceMessage,
        getViewOnceFromCache,
        markViewOnceUnavailable,
        isViewOnceUnavailable,
        flushViewOnceCacheSync,
        loadViewOnceCacheSync
    } = require('../config/cache');
    const { isViewOnceMessage, isViewOnceUnavailableStub } = require('../handlers/message');
    const { resolveWaDeviceConfig, resolveJadibotDeviceConfig, resolveWaLoginBrowser } = require('../utils/wa-device');
    const { patchSocketFile } = require('../scripts/apply-baileys-android-patch');
    const { resolveOwnerDmJid, resolveUserDmJid, parseDeliveryTarget, buildCleanRelayContent, sendViewOnceMedia } = require('../utils/viewonce');

    assert.deepStrictEqual(resolveWaDeviceConfig({}).browser, ['Ubuntu', 'Chrome', '20.0.04'], 'Default WA_DEVICE_MODE harus mode web stabil');
    assert.deepStrictEqual(resolveWaDeviceConfig({ WA_DEVICE_MODE: 'android' }).browser, ['Chrome', 'Android', ''], 'WA_DEVICE_MODE=android harus memakai identitas Android companion');
    assert.strictEqual(resolveJadibotDeviceConfig({ WA_DEVICE_MODE: 'android' }).mode, 'web', 'Jadibot harus tetap terkunci di mode web meski WA_DEVICE_MODE=android');
    assert.strictEqual(resolveJadibotDeviceConfig({ WA_JADIBOT_DEVICE_MODE: 'android' }).mode, 'android', 'WA_JADIBOT_DEVICE_MODE=android dapat mengoverride mode Jadibot secara terpisah');
    const androidCfg = resolveWaDeviceConfig({ WA_DEVICE_MODE: 'android' });
    assert.deepStrictEqual(resolveWaLoginBrowser(androidCfg, false), ['Chrome', 'Android', ''], 'Saat belum tertaut, mode Android harus memakai identitas Android untuk pairing');
    assert.deepStrictEqual(resolveWaLoginBrowser(androidCfg, true), ['Mac OS', 'Chrome', '10.15.7'], 'Pasca-pairing mode Android default harus memakai Mac OS / Chrome agar bebas 401');
    assert.deepStrictEqual(resolveWaLoginBrowser(androidCfg, true, { WA_LOGIN_PLATFORM: 'web' }), ['Ubuntu', 'Chrome', '20.0.04'], 'WA_LOGIN_PLATFORM=web harus memakai identitas Ubuntu Chrome');

    assert.strictEqual(
        resolveOwnerDmJid(['6281298793016', '181488624615651']),
        '6281298793016@s.whatsapp.net',
        'resolveOwnerDmJid harus memprioritaskan nomor telepon standar dibanding LID'
    );
    assert.strictEqual(
        resolveOwnerDmJid(['181488624615651', '+62 812-9879-3016']),
        '6281298793016@s.whatsapp.net',
        'resolveOwnerDmJid harus melewati LID dan menormalisasi nomor telepon'
    );

    const relayedMsgs = [];
    let downloadCalledOnRelay = false;
    const relayRes = await sendViewOnceMedia({
        sock: {
            user: { id: '6285134342695:1@s.whatsapp.net' },
            relayMessage: async (jid, message, opts) => {
                relayedMsgs.push({ jid, message, opts });
            },
            sendMessage: async () => { throw new Error('Tidak boleh memanggil sendMessage untuk image relay'); }
        },
        targetJid: '6281298793016@s.whatsapp.net',
        mediaType: 'imageMessage',
        mediaNode: {
            directPath: '/v/t62.7118-24/relay-test.enc',
            mediaKey: Buffer.from([1, 2, 3, 4]),
            mimetype: 'image/jpeg',
            viewOnce: true,
            contextInfo: { stanzaId: 'old-quote' }
        },
        caption: 'Spy RVO Caption',
        mentions: ['628999999@s.whatsapp.net'],
        downloadMediaBaileys: async () => {
            downloadCalledOnRelay = true;
            return Buffer.from('should-not-download');
        }
    });
    assert.strictEqual(relayRes.method, 'relay', 'sendViewOnceMedia harus memakai zero-download proto relay saat sock.relayMessage tersedia');
    assert.strictEqual(downloadCalledOnRelay, false, 'Zero-download relay tidak boleh memanggil downloadMediaBaileys');
    assert.strictEqual(relayedMsgs.length, 1);
    assert.strictEqual(relayedMsgs[0].jid, '6281298793016@s.whatsapp.net');
    const cleaned = buildCleanRelayContent('imageMessage', {
        directPath: '/v/t62.7118-24/relay-test.enc',
        mediaKey: Buffer.from([1, 2, 3, 4]),
        viewOnce: true,
        contextInfo: { stanzaId: 'old' }
    }, { caption: 'Test' });
    assert.strictEqual(cleaned.content.imageMessage.viewOnce, undefined, 'buildCleanRelayContent harus menghapus flag viewOnce');
    assert.strictEqual(cleaned.content.imageMessage.contextInfo, undefined, 'buildCleanRelayContent harus membersihkan contextInfo lama');
    assert.strictEqual(cleaned.content.imageMessage.url, 'https://mmg.whatsapp.net/v/t62.7118-24/relay-test.enc', 'buildCleanRelayContent harus melengkapi url dari directPath');

    const fallbackSent = [];
    const fallbackRes = await sendViewOnceMedia({
        sock: {
            user: { id: '6285134342695:1@s.whatsapp.net' },
            relayMessage: async () => { throw new Error('relay failed'); },
            sendMessage: async (jid, payload) => { fallbackSent.push({ jid, payload }); }
        },
        targetJid: '6281298793016@s.whatsapp.net',
        mediaType: 'imageMessage',
        mediaNode: {
            directPath: '/v/t62.7118-24/fallback-test.enc',
            mediaKey: Buffer.from([1, 2, 3, 4]),
            mimetype: 'image/jpeg'
        },
        caption: 'Fallback Caption',
        downloadMediaBaileys: async (_node, type) => {
            assert.strictEqual(type, 'image');
            return Buffer.from('fallback-image-bytes');
        }
    });
    assert.strictEqual(fallbackRes.method, 'download', 'sendViewOnceMedia harus fallback ke downloadMediaBaileys jika relayMessage gagal');
    assert(Buffer.isBuffer(fallbackSent[0]?.payload?.image), 'Fallback harus mengirim buffer via sendMessage');

    const rvoDocPayloads = [];
    await toolsCmd.handle({
        sock: { sendMessage: async (_jid, payload) => { rvoDocPayloads.push(payload); } },
        msg: { key: { id: 'rvo-doc-1' } },
        from: mockUser,
        senderId: mockUser,
        isOwner: true,
        quotedParticipant: voSenderLid,
        textClean: ',rvo',
        isQuoted: true,
        quotedMsg: {
            documentMessage: {
                directPath: '/v/t62.7118-24/test-doc.enc',
                mediaKey: Buffer.from([7, 8, 9, 10]),
                mimetype: 'application/pdf',
                fileName: 'rahasia.pdf'
            }
        },
        quotedType: 'documentMessage',
        reply: async () => {},
        downloadMediaBaileys: async (_node, type) => {
            assert.strictEqual(type, 'document');
            return Buffer.from('fake-pdf-bytes');
        }
    });
    assert(Buffer.isBuffer(rvoDocPayloads[0]?.document), ',rvo harus mendukung documentMessage');
    assert.strictEqual(rvoDocPayloads[0]?.fileName, 'rahasia.pdf');

    const rvoStickerPayloads = [];
    await toolsCmd.handle({
        sock: { sendMessage: async (_jid, payload) => { rvoStickerPayloads.push(payload); } },
        msg: { key: { id: 'rvo-stk-1' } },
        from: mockUser,
        senderId: mockUser,
        isOwner: true,
        quotedParticipant: voSenderLid,
        textClean: ',rvo',
        isQuoted: true,
        quotedMsg: {
            stickerMessage: {
                directPath: '/v/t62.7118-24/test-stk.enc',
                mediaKey: Buffer.from([1, 3, 5, 7]),
                mimetype: 'image/webp'
            }
        },
        quotedType: 'stickerMessage',
        reply: async () => {},
        downloadMediaBaileys: async (_node, type) => {
            assert.strictEqual(type, 'sticker');
            return Buffer.from('fake-webp-bytes');
        }
    });
    assert(Buffer.isBuffer(rvoStickerPayloads[0]?.sticker), ',rvo harus mendukung stickerMessage');

    // 9c. Uji helper target & gating VIP Premium + pilihan grup/DM pada ,rvo dan ,antiviewonce
    assert.strictEqual(resolveUserDmJid('123456@lid', '628111222333'), '628111222333@s.whatsapp.net', 'resolveUserDmJid harus memprioritaskan callTarget nomor telepon');
    assert.strictEqual(resolveUserDmJid('628111222333@s.whatsapp.net', null), '628111222333@s.whatsapp.net');
    assert.strictEqual(parseDeliveryTarget('1'), 'group');
    assert.strictEqual(parseDeliveryTarget('grup'), 'group');
    assert.strictEqual(parseDeliveryTarget('2'), 'dm');
    assert.strictEqual(parseDeliveryTarget('dm'), 'dm');
    assert.strictEqual(parseDeliveryTarget('batal'), 'cancel');
    assert.strictEqual(parseDeliveryTarget('tidakjelas'), null);

    // Non-premium ditolak di ,rvo
    const rvoFreeReplies = [];
    await toolsCmd.handle({
        sock: { sendMessage: async () => { throw new Error('Non-premium tidak boleh mengirim RVO'); } },
        msg: { key: { id: 'rvo-free-1' } },
        from: '120363000000000000@g.us',
        senderId: '6280000000001@s.whatsapp.net',
        isGroup: true,
        isOwner: false,
        textClean: ',rvo',
        isQuoted: true,
        quotedMsg: mergedPartial,
        quotedType: 'imageMessage',
        reply: async (t) => rvoFreeReplies.push(t),
        downloadMediaBaileys: async () => { throw new Error('Tidak boleh dipanggil'); }
    });
    assert(/VIP Premium/i.test(rvoFreeReplies[0]), ',rvo harus menolak user non-premium');

    // ,rvo dm langsung kirim ke DM user (menggunakan callTarget) dan konfirmasi di grup
    const rvoDirectDmSent = [];
    const rvoDirectDmReplies = [];
    await toolsCmd.handle({
        sock: { sendMessage: async (jid, payload) => { rvoDirectDmSent.push({ jid, payload }); } },
        msg: { key: { id: 'rvo-dm-1' } },
        from: '120363000000000000@g.us',
        senderId: '999888777666@lid',
        callTarget: '628123450001',
        isGroup: true,
        isOwner: true,
        quotedParticipant: voSenderLid,
        textClean: ',rvo dm',
        isQuoted: true,
        quotedMsg: mergedPartial,
        quotedType: 'imageMessage',
        reply: async (t) => rvoDirectDmReplies.push(t),
        downloadMediaBaileys: async () => Buffer.from('dm-image-bytes')
    });
    assert.strictEqual(rvoDirectDmSent[0]?.jid, '628123450001@s.whatsapp.net', ',rvo dm harus mengirim ke DM pribadi user');
    assert(Buffer.isBuffer(rvoDirectDmSent[0]?.payload?.image));
    assert(/DM/i.test(rvoDirectDmReplies[1] || ''), ',rvo dm harus memberi konfirmasi di grup');

    // ,rvo grup langsung kirim ke grup
    const rvoDirectGcSent = [];
    await toolsCmd.handle({
        sock: { sendMessage: async (jid, payload) => { rvoDirectGcSent.push({ jid, payload }); } },
        msg: { key: { id: 'rvo-gc-1' } },
        from: '120363000000000000@g.us',
        senderId: '628123450001@s.whatsapp.net',
        isGroup: true,
        isOwner: true,
        quotedParticipant: voSenderLid,
        textClean: ',rvo grup',
        isQuoted: true,
        quotedMsg: mergedPartial,
        quotedType: 'imageMessage',
        reply: async () => {},
        downloadMediaBaileys: async () => Buffer.from('gc-image-bytes')
    });
    assert.strictEqual(rvoDirectGcSent[0]?.jid, '120363000000000000@g.us', ',rvo grup harus mengirim langsung ke grup');

    // ,rvo tanpa argumen di grup memunculkan pilihan, lalu balasan "2" mengirim ke DM & "batal" membatalkan
    const rvoPromptGroup = '120363000000000001@g.us';
    const rvoPromptUser = '628123450002@s.whatsapp.net';
    const rvoInteractiveReplies = [];
    const rvoInteractiveSent = [];
    await toolsCmd.handle({
        sock: { sendMessage: async (jid, payload) => { rvoInteractiveSent.push({ jid, payload }); } },
        msg: { key: { id: 'rvo-prompt-1' } },
        from: rvoPromptGroup,
        senderId: rvoPromptUser,
        isGroup: true,
        isOwner: true,
        quotedParticipant: voSenderLid,
        textClean: ',rvo',
        isQuoted: true,
        quotedMsg: mergedPartial,
        quotedType: 'imageMessage',
        reply: async (t) => rvoInteractiveReplies.push(t),
        downloadMediaBaileys: async () => Buffer.from('prompt-dm-bytes')
    });
    assert(/Pilih Tujuan/i.test(rvoInteractiveReplies[0]), ',rvo tanpa argumen di grup harus menanyakan tujuan kirim');
    assert.strictEqual(rvoInteractiveSent.length, 0);

    await toolsCmd.handle({
        sock: { sendMessage: async (jid, payload) => { rvoInteractiveSent.push({ jid, payload }); } },
        msg: { key: { id: 'rvo-prompt-2' } },
        from: rvoPromptGroup,
        senderId: rvoPromptUser,
        isGroup: true,
        isOwner: true,
        textClean: '2',
        reply: async (t) => rvoInteractiveReplies.push(t)
    });
    assert.strictEqual(rvoInteractiveSent[0]?.jid, rvoPromptUser, 'Balasan "2" pada prompt ,rvo harus mengirim ke DM user');

    const rvoCancelReplies = [];
    await toolsCmd.handle({
        sock: { sendMessage: async () => {} },
        msg: { key: { id: 'rvo-cancel-1' } },
        from: rvoPromptGroup,
        senderId: rvoPromptUser,
        isGroup: true,
        isOwner: true,
        quotedParticipant: voSenderLid,
        textClean: ',rvo',
        isQuoted: true,
        quotedMsg: mergedPartial,
        quotedType: 'imageMessage',
        reply: async (t) => rvoCancelReplies.push(t),
        downloadMediaBaileys: async () => Buffer.from('unused')
    });
    await toolsCmd.handle({
        sock: { sendMessage: async () => { throw new Error('Tidak boleh mengirim setelah batal'); } },
        msg: { key: { id: 'rvo-cancel-2' } },
        from: rvoPromptGroup,
        senderId: rvoPromptUser,
        isGroup: true,
        isOwner: true,
        textClean: 'batal',
        reply: async (t) => rvoCancelReplies.push(t)
    });
    assert(/dibatalkan/i.test(rvoCancelReplies[1] || ''), 'Balasan "batal" harus membatalkan sesi ,rvo');

    const spyTestGroup = `test-spyrvo-${Date.now()}@g.us`;
    const spyNonOwnerReplies = [];
    const spyOwnerReplies = [];
    const spyDbPath = require.resolve('../config/db');
    const spyGroupServicePath = require.resolve('../services/group.service');
    const spyGroupCmdPath = require.resolve('../commands/group');
    const origSpyDbCache = require.cache[spyDbPath];
    const origSpyGroupServiceCache = require.cache[spyGroupServicePath];
    const origSpyGroupCmdCache = require.cache[spyGroupCmdPath];
    const inMemorySpySettings = {};
    try {
        require.cache[spyDbPath] = {
            ...origSpyDbCache,
            exports: {
                ...origSpyDbCache.exports,
                dbGroupSettings: inMemorySpySettings
            }
        };
        delete require.cache[spyGroupServicePath];
        delete require.cache[spyGroupCmdPath];
        const isolatedSpyGroupService = require('../services/group.service');
        const isolatedSpyGroupCmd = require('../commands/group');

        await isolatedSpyGroupCmd.handle({
            sock: {},
            from: spyTestGroup,
            senderId: '628999999@s.whatsapp.net',
            isGroup: true,
            isOwner: false,
            textClean: ',spyrvo on',
            textLower: ',spyrvo on',
            reply: async (t) => spyNonOwnerReplies.push(t),
            msg: { key: { id: 'spy-cmd-1' } }
        });
        assert(/khusus untuk Owner/i.test(spyNonOwnerReplies[0]), ',spyrvo harus menolak non-owner');
        assert.strictEqual(isolatedSpyGroupService.getSettings(spyTestGroup).spyrvo, false);

        await isolatedSpyGroupCmd.handle({
            sock: {},
            from: spyTestGroup,
            senderId: '6281298793016@s.whatsapp.net',
            isGroup: true,
            isOwner: true,
            textClean: ',spyrvo on',
            textLower: ',spyrvo on',
            reply: async (t) => spyOwnerReplies.push(t),
            msg: { key: { id: 'spy-cmd-2' } }
        });
        assert(/ON/i.test(spyOwnerReplies[0]), ',spyrvo on harus mengaktifkan spyrvo untuk owner');
        assert.strictEqual(isolatedSpyGroupService.getSettings(spyTestGroup).spyrvo, true);

        await isolatedSpyGroupCmd.handle({
            sock: {},
            from: spyTestGroup,
            senderId: '6281298793016@s.whatsapp.net',
            isGroup: true,
            isOwner: true,
            textClean: ',spyrvo off',
            textLower: ',spyrvo off',
            reply: async (t) => spyOwnerReplies.push(t),
            msg: { key: { id: 'spy-cmd-3' } }
        });
        assert.strictEqual(isolatedSpyGroupService.getSettings(spyTestGroup).spyrvo, false, ',spyrvo off harus menonaktifkan spyrvo');

        // Non-premium admin grup tidak boleh menyalakan ,antiviewonce on
        const avoNonVipReplies = [];
        const nonVipAdmin = '628999888777@s.whatsapp.net';
        await isolatedSpyGroupCmd.handle({
            sock: {
                groupMetadata: async () => ({
                    id: spyTestGroup,
                    participants: [{ id: nonVipAdmin, admin: 'admin' }]
                })
            },
            from: spyTestGroup,
            senderId: nonVipAdmin,
            isGroup: true,
            isOwner: false,
            textClean: ',antiviewonce on',
            textLower: ',antiviewonce on',
            reply: async (t) => avoNonVipReplies.push(t),
            msg: { key: { id: 'avo-vip-1' } }
        });
        assert(/VIP Premium/i.test(avoNonVipReplies[0] || ''), ',antiviewonce on harus menolak admin non-premium');
        assert.strictEqual(isolatedSpyGroupService.getSettings(spyTestGroup).antiviewonce, false);
    } finally {
        delete inMemorySpySettings[spyTestGroup];
        require.cache[spyDbPath] = origSpyDbCache;
        require.cache[spyGroupServicePath] = origSpyGroupServiceCache;
        require.cache[spyGroupCmdPath] = origSpyGroupCmdCache;
    }

    assert.strictEqual(isViewOnceMessage(voRawMessage.message), true, 'isViewOnceMessage harus mendeteksi viewOnce di dalam ephemeralMessage');
    assert.strictEqual(isViewOnceMessage({ imageMessage: { viewOnce: true } }), true, 'isViewOnceMessage harus mendeteksi flag viewOnce: true langsung');
    assert.strictEqual(isViewOnceMessage({ ptvMessage: { mimetype: 'video/mp4' } }), true, 'isViewOnceMessage harus mendeteksi ptvMessage');
    assert.strictEqual(isViewOnceMessage({ imageMessage: { mimetype: 'image/jpeg' } }), false, 'isViewOnceMessage tidak boleh false-positive pada gambar biasa');
    assert.strictEqual(isViewOnceUnavailableStub({ key: { id: 'vo-stub-1', isViewOnce: true } }), true, 'isViewOnceUnavailableStub harus mendeteksi stub isViewOnce tanpa payload');

    const voDedicatedId = 'test-vo-dedicated-1';
    const cachedVoOk = cacheViewOnceMessage(
        { key: { id: voDedicatedId, remoteJid: voSenderLid, remoteJidAlt: mockUser } },
        'imageMessage',
        {
            url: 'https://mmg.whatsapp.net/v/t62.7118-24/vo24h.enc',
            directPath: '/v/t62.7118-24/vo24h.enc',
            mediaKey: Buffer.from([11, 22, 33, 44]),
            mimetype: 'image/jpeg',
            jpegThumbnail: Buffer.from('should-be-stripped'),
            caption: 'VO 24h'
        }
    );
    assert.strictEqual(cachedVoOk, true, 'cacheViewOnceMessage harus menyimpan View Once valid');
    const recalledVo = getViewOnceFromCache(voDedicatedId, [mockUser]);
    assert.strictEqual(recalledVo?.message?.imageMessage?.caption, 'VO 24h', 'getViewOnceFromCache harus bisa recall lintas PN/LID');
    assert.strictEqual(recalledVo?.message?.imageMessage?.jpegThumbnail, undefined, 'cacheViewOnceMessage harus membuang jpegThumbnail agar hemat RAM');

    const tmpVoCacheFile = path.join(require('os').tmpdir(), `shiroko-vo-cache-${Date.now()}.json`);
    try {
        assert.strictEqual(flushViewOnceCacheSync(tmpVoCacheFile), true, 'flushViewOnceCacheSync harus berhasil menulis ke disk');
        assert.strictEqual(loadViewOnceCacheSync(tmpVoCacheFile), true, 'loadViewOnceCacheSync harus berhasil membaca ulang dari disk');
        const reloadedVo = getViewOnceFromCache(voDedicatedId, [mockUser]);
        assert(Buffer.isBuffer(reloadedVo?.message?.imageMessage?.mediaKey), 'Round-trip cache disk harus mengembalikan mediaKey sebagai Buffer');
        assert.deepStrictEqual(reloadedVo?.message?.imageMessage?.mediaKey, Buffer.from([11, 22, 33, 44]));
    } finally {
        if (fs.existsSync(tmpVoCacheFile)) fs.unlinkSync(tmpVoCacheFile);
    }

    const voStubId = 'test-vo-stub-unavailable';
    markViewOnceUnavailable(voStubId);
    assert.strictEqual(isViewOnceUnavailable(voStubId), true, 'isViewOnceUnavailable harus menandai pesan stub View Once');

    const rvoUnavailableReplies = [];
    await toolsCmd.handle({
        sock: { sendMessage: async () => { throw new Error('Tidak boleh dipanggil'); } },
        msg: { key: { id: 'rvo-5' } },
        from: mockUser,
        senderId: mockUser,
        isOwner: true,
        textClean: ',rvo',
        isQuoted: true,
        quotedMsg: { viewOnceMessageV3: {} },
        quotedType: 'viewOnceMessageV3',
        quotedViewOnceUnavailable: true,
        reply: async (t) => rvoUnavailableReplies.push(t),
        downloadMediaBaileys: async () => { throw new Error('Tidak boleh dipanggil'); }
    });
    assert(/WA_DEVICE_MODE=android/i.test(rvoUnavailableReplies[0]), ',rvo harus menyertakan petunjuk Android mode saat View Once ditahan WhatsApp');

    const sampleSock = `content: getCompanionPlatformId(browser)\ncontent: \`\${browser[1]} (\${browser[0]})\``;
    const patchedSock = patchSocketFile(sampleSock);
    assert.strictEqual(patchedSock.changed, 2, 'patchSocketFile harus menerapkan 2 patch pairing Android sekaligus');
    assert(/Chrome.*Mac OS/.test(patchedSock.out), 'patchSocketFile harus memetakan companion_platform_display Android ke format valid Mac OS');
    assert.strictEqual(patchSocketFile(patchedSock.out).changed, 0, 'patchSocketFile harus idempoten');

    // 10. Test deteksi platform tambahan & ekstraksi ID YouTube
    assert.strictEqual(downloaderService.detectPlatform('https://www.youtube.com/live/jfKfPfyJRdk?si=abc'), 'youtube');
    assert.strictEqual(downloaderService.detectPlatform('https://music.youtube.com/watch?v=dQw4w9WgXcQ'), 'youtube');
    assert.strictEqual(downloaderService.detectPlatform('https://www.instagram.com/stories/user/12345/'), 'instagram');
    assert.strictEqual(downloaderService.detectPlatform('https://www.pinterest.co.uk/pin/99360735500167749/'), 'pinterest');
    assert.strictEqual(downloaderService.detectPlatform('https://x.com/i/web/status/1845858529682780420'), 'twitter');
    assert.strictEqual(downloaderService.detectPlatform('https://www.mediafire.com/download/abc123xyz'), 'mediafire');
    assert.strictEqual(downloaderService.detectPlatform('https://open.spotify.com/intl-id/track/4cOdK2wGLETKBW3PvgPWqT'), 'spotify');
    assert.strictEqual(downloaderService.extractYouTubeId('https://www.youtube.com/live/jfKfPfyJRdk?si=abc'), 'jfKfPfyJRdk');
    assert.strictEqual(downloaderService.extractYouTubeId('https://youtu.be/dQw4w9WgXcQ?t=15'), 'dQw4w9WgXcQ');

    // 11. Test deteksi cross-platform yt-dlp (Windows vs Ubuntu/Linux Snap)
    assert.strictEqual(downloaderService.isPathCompatibleWithOs('/snap/bin/yt-dlp', 'win32'), false);
    assert.strictEqual(downloaderService.isPathCompatibleWithOs('C:\\tools\\yt-dlp.exe', 'linux'), false);
    assert.strictEqual(downloaderService.isPathCompatibleWithOs('yt-dlp', 'win32'), true);
    assert.strictEqual(downloaderService.isPathCompatibleWithOs('yt-dlp', 'linux'), true);

    const winResolved = downloaderService.resolveYtDlpCommand({
        platform: 'win32',
        env: { YTDLP_PATH: '/snap/bin/yt-dlp', LOCALAPPDATA: 'C:\\Users\\Test\\AppData\\Local' },
        existsSync: (p) => p === 'C:\\Users\\Test\\AppData\\Local\\Python\\bin\\yt-dlp.exe',
        readdirSync: () => [],
        probe: (bin, args) => bin === 'C:\\Users\\Test\\AppData\\Local\\Python\\bin\\yt-dlp.exe' && args[0] === '--version'
    });
    assert.deepStrictEqual(winResolved, {
        bin: 'C:\\Users\\Test\\AppData\\Local\\Python\\bin\\yt-dlp.exe',
        prefixArgs: [],
        isSnap: false,
        platform: 'win32'
    }, 'Di Windows, env Linux /snap/bin/yt-dlp harus diabaikan dan fallback ke binary Windows');

    const winPyFallback = downloaderService.resolveYtDlpCommand({
        platform: 'win32',
        env: {},
        existsSync: () => false,
        readdirSync: () => [],
        probe: (bin, args) => bin === 'python' && args[0] === '-m' && args[1] === 'yt_dlp'
    });
    assert.deepStrictEqual(winPyFallback, {
        bin: 'python',
        prefixArgs: ['-m', 'yt_dlp'],
        isSnap: false,
        platform: 'win32'
    });

    const linuxSnapResolved = downloaderService.resolveYtDlpCommand({
        platform: 'linux',
        env: { YTDLP_PATH: 'C:\\yt-dlp.exe', HOME: '/home/ubuntu' },
        existsSync: (p) => p === '/snap/bin/yt-dlp',
        probe: (bin) => bin === '/snap/bin/yt-dlp',
        which: () => '/snap/bin/yt-dlp'
    });
    assert.deepStrictEqual(linuxSnapResolved, {
        bin: '/snap/bin/yt-dlp',
        prefixArgs: [],
        isSnap: true,
        platform: 'linux'
    }, 'Di Linux, env Windows harus diabaikan dan Snap yt-dlp harus terdeteksi isSnap: true');

    const snapTempDir = downloaderService.createYtDlpTempDir(linuxSnapResolved, {
        platform: 'linux',
        homedir: '/home/ubuntu',
        mkdirSync: () => {},
        mkdtempSync: (prefix) => `${prefix}xyz`
    });
    assert.strictEqual(snapTempDir, '/home/ubuntu/snap/yt-dlp/common/shiroko-dl-xyz', 'Snap yt-dlp di Linux harus memakai folder bersama ~/snap/yt-dlp/common');

    // 12. Test parser Facebook (Siputzx downloads[]) dan Twitter (Delirius image vs video & description)
    const fbParsed = downloaderService.parseSiputzxFacebook({
        status: true,
        data: {
            title: 'FB Clip',
            downloads: [
                { quality: '360p (SD)', url: 'https://cdn.example.com/sd.mp4' },
                { quality: '720p (HD)', url: 'https://cdn.example.com/hd.mp4' }
            ]
        }
    });
    assert.deepStrictEqual(fbParsed, {
        title: 'FB Clip',
        url: 'https://cdn.example.com/hd.mp4',
        type: 'video'
    });

    const twImgParsed = downloaderService.parseTwitterDelirius({
        creator: 'Delirius',
        status: true,
        data: {
            description: 'Foto uji coba',
            author: { username: 'nasa' },
            media: [
                { type: 'photo', url: 'https://pbs.twimg.com/media/abc.jpg' },
                { type: 'video', url: 'https://video.twimg.com/ext_tw_video/1.mp4' }
            ]
        }
    });
    assert.strictEqual(twImgParsed.title, 'Foto uji coba');
    assert.strictEqual(twImgParsed.media[0].type, 'image');
    assert.strictEqual(twImgParsed.media[1].type, 'video');

    // 13. Test validateMediaResponse (menolak HTML/JSON/kosong, menerima video/audio/image)
    assert.throws(() => downloaderService.validateMediaResponse({ 'content-type': 'text/html' }, Buffer.from('<html>error</html>'), 'video'), /bukan file media/i);
    assert.throws(() => downloaderService.validateMediaResponse({ 'content-type': 'application/json' }, Buffer.from('{"ok":false}'), 'audio'), /bukan file media/i);
    assert.throws(() => downloaderService.validateMediaResponse({ 'content-type': 'application/octet-stream' }, Buffer.from('<!DOCTYPE html><html></html>'), 'video'), /HTML\/XML/i);
    assert.throws(() => downloaderService.validateMediaResponse({ 'content-type': 'video/mp4' }, Buffer.alloc(0), 'video'), /kosong/i);
    assert.strictEqual(downloaderService.validateMediaResponse({ 'content-type': 'video/mp4' }, Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]), 'video'), true);
    assert.strictEqual(downloaderService.validateMediaResponse({ 'content-type': 'audio/mpeg' }, Buffer.from('ID3fake'), 'audio'), true);
    assert.strictEqual(downloaderService.validateMediaResponse({ 'content-type': 'image/png' }, Buffer.from([0x89, 0x50, 0x4e, 0x47]), 'image'), true);

    // 14. Test commands/downloader.js: extractUrl, alias ,yt/,yta/,ytdl, validasi domain sebelum potong limit, & sesi TikTok
    assert.strictEqual(downloaderCmd.extractUrl('tolong unduh (https://youtu.be/dQw4w9WgXcQ).'), 'https://youtu.be/dQw4w9WgXcQ');
    assert.strictEqual(downloaderCmd.extractUrl('cek _https://youtu.be/dQw4w9WgXcQ_'), 'https://youtu.be/dQw4w9WgXcQ');
    assert.strictEqual(downloaderCmd.extractUrl('https://youtu.be/dQw4w9WgXc_'), 'https://youtu.be/dQw4w9WgXc_');
    assert.strictEqual(downloaderCmd.extractUrl(',yt', 'ini linknya https://youtu.be/dQw4w9WgXcQ!'), 'https://youtu.be/dQw4w9WgXcQ');

    const dbPath = require.resolve('../config/db');
    const dlCmdPath = require.resolve('../commands/downloader');
    const dataCmdPath = require.resolve('../commands/data');
    const origDbCache = require.cache[dbPath];
    const origDlCache = require.cache[dlCmdPath];
    const origDataCache = require.cache[dataCmdPath];
    const origDownloadYouTube = downloaderService.downloadYouTube;

    try {
        let cutCount = 0;
        let refundCount = 0;
        const origDbExports = origDbCache.exports;
        require.cache[dbPath] = {
            ...origDbCache,
            exports: {
                ...origDbExports,
                cekDanPotongLimit: () => { cutCount++; return true; },
                kembalikanLimit: () => { refundCount++; }
            }
        };
        delete require.cache[dlCmdPath];
        delete require.cache[dataCmdPath];

        const isolatedDownloader = require('../commands/downloader');
        const isolatedData = require('../commands/data');

        // Domain mismatch tidak boleh memotong limit
        const mismatchReplies = [];
        const mismatchHandled = await isolatedDownloader.handle({
            sock: {},
            msg: { key: { id: 'dl-mismatch' } },
            from: mockUser,
            senderId: mockUser,
            textClean: ',ig https://youtu.be/dQw4w9WgXcQ',
            quotedText: '',
            reply: async (t) => mismatchReplies.push(t)
        });
        assert.strictEqual(mismatchHandled, true);
        assert.strictEqual(cutCount, 0, 'Domain mismatch tidak boleh memotong limit');
        assert(/INSTAGRAM/i.test(mismatchReplies[0]));

        // Alias ,yt, ,ytdl, ,yta harus merutekan ke downloadYouTube
        const ytCalls = [];
        downloaderService.downloadYouTube = async (u, format) => {
            ytCalls.push({ u, format });
            return {
                title: 'Test Video',
                author: 'Tester',
                duration: '0:10',
                buffer: Buffer.from('fake-media-bytes'),
                mimetype: format === 'mp3' ? 'audio/mpeg' : 'video/mp4',
                ext: format === 'mp3' ? 'mp3' : 'mp4'
            };
        };

        const ytPayloads = [];
        await isolatedDownloader.handle({
            sock: { sendMessage: async (_j, payload) => { ytPayloads.push(payload); } },
            msg: { key: { id: 'dl-yt1' } },
            from: mockUser,
            senderId: mockUser,
            textClean: ',yt',
            quotedText: 'https://youtu.be/dQw4w9WgXcQ)',
            reply: async () => {}
        });
        await isolatedDownloader.handle({
            sock: { sendMessage: async (_j, payload) => { ytPayloads.push(payload); } },
            msg: { key: { id: 'dl-yt2' } },
            from: mockUser,
            senderId: mockUser,
            textClean: ',ytdl https://www.youtube.com/live/jfKfPfyJRdk',
            quotedText: '',
            reply: async () => {}
        });
        await isolatedDownloader.handle({
            sock: { sendMessage: async (_j, payload) => { ytPayloads.push(payload); } },
            msg: { key: { id: 'dl-yta' } },
            from: mockUser,
            senderId: mockUser,
            textClean: ',yta https://youtu.be/dQw4w9WgXcQ',
            quotedText: '',
            reply: async () => {}
        });
        assert.deepStrictEqual(ytCalls, [
            { u: 'https://youtu.be/dQw4w9WgXcQ', format: 'mp4' },
            { u: 'https://www.youtube.com/live/jfKfPfyJRdk', format: 'mp4' },
            { u: 'https://youtu.be/dQw4w9WgXcQ', format: 'mp3' }
        ]);
        assert.strictEqual(ytPayloads[0].mimetype, 'video/mp4');
        assert(Buffer.isBuffer(ytPayloads[2].document), ',yta harus mengirim dokumen audio beserta metadata');

        // Uji sesi TikTok: input salah harus me-rearm timer, timeout harus kembalikan limit
        const firstTimer = setTimeout(() => {}, 60000);
        state.sesiTikTok[mockUser] = {
            isImage: false,
            data: { title: 'TT', play: 'https://example.com/v.mp4', music: 'https://example.com/a.mp3' },
            timer: firstTimer
        };
        const ttInvalidReplies = [];
        await isolatedData.handle({
            sock: { sendMessage: async () => {} },
            msg: { key: { id: 'tt-1' } },
            from: mockUser,
            senderId: mockUser,
            textClean: '99',
            textLower: '99',
            isQuoted: false,
            quotedStanzaId: null,
            quotedText: '',
            reply: async (t) => ttInvalidReplies.push(t)
        });
        assert(/Pilihan tidak valid/i.test(ttInvalidReplies[0]));
        assert(state.sesiTikTok[mockUser], 'Sesi TikTok tetap aktif saat pilihan salah');
        assert.notStrictEqual(state.sesiTikTok[mockUser].timer, firstTimer, 'Timer sesi TikTok harus di-rearm saat pilihan salah');
        clearTimeout(state.sesiTikTok[mockUser].timer);
        delete state.sesiTikTok[mockUser];

        // Timeout sesi TikTok harus menghapus sesi & memanggil kembalikanLimit
        const timeoutMsgs = [];
        const beforeRefund = refundCount;
        state.sesiTikTok[mockUser] = { isImage: false, data: {} };
        const shortTimer = isolatedData.scheduleTikTokTimer(mockUser, mockUser, {
            sendMessage: async (_j, payload) => { timeoutMsgs.push(payload.text); }
        }, 20);
        state.sesiTikTok[mockUser].timer = shortTimer;
        await new Promise(resolve => setTimeout(resolve, 60));
        assert.strictEqual(state.sesiTikTok[mockUser], undefined, 'Sesi TikTok harus dihapus setelah timeout');
        assert.strictEqual(refundCount, beforeRefund + 1, 'Timeout sesi TikTok harus mengembalikan limit');
        assert(/kedaluwarsa/i.test(timeoutMsgs[0]));
    } finally {
        downloaderService.downloadYouTube = origDownloadYouTube;
        require.cache[dbPath] = origDbCache;
        require.cache[dlCmdPath] = origDlCache;
        require.cache[dataCmdPath] = origDataCache;
        delete state.sesiTikTok[mockUser];
    }

    // 15. Test Sound Sticker (,saudio): WAProto runtime patch, FFmpeg helpers, dan command handler
    const os = require('os');
    const { proto, encodeWAMessage, generateWAMessageFromContent } = require('@whiskeysockets/baileys');
    const { patchSoundStickerProto } = require('../utils/proto-patch');
    const stickerUtils = require('../utils/sticker');
    const { unwrapMessage: unwrapWaMsg } = require('../handlers/message');

    // 15a. Idempotency & WAProto StickerMessage.audioMessage round-trip
    patchSoundStickerProto();
    const secondPatch = patchSoundStickerProto();
    assert.deepStrictEqual(secondPatch, { stickerPatched: false, messagePatched: false }, 'patchSoundStickerProto harus idempoten');

    const sampleStickerObj = {
        url: 'https://mmg.whatsapp.net/test-sticker',
        directPath: '/v/test-sticker',
        mediaKey: Buffer.from([1, 2, 3, 4]),
        fileSha256: Buffer.from([5, 6, 7, 8]),
        fileEncSha256: Buffer.from([9, 10, 11, 12]),
        mimetype: 'image/webp',
        isAnimated: true,
        premium: 1,
        emojis: '🐺',
        audioMessage: {
            url: 'https://mmg.whatsapp.net/test-audio',
            directPath: '/v/test-audio',
            mediaKey: Buffer.from([13, 14, 15, 16]),
            mimetype: 'audio/ogg; codecs=opus',
            ptt: true,
            seconds: 3
        }
    };

    const fromObjMsg = proto.Message.StickerMessage.fromObject(sampleStickerObj);
    assert.strictEqual(fromObjMsg.audioMessage?.url, 'https://mmg.whatsapp.net/test-audio', 'StickerMessage.fromObject harus mempertahankan audioMessage');
    assert.strictEqual(fromObjMsg.premium, 1);
    assert.strictEqual(fromObjMsg.emojis, '🐺');

    const toObjWithOneof = proto.Message.StickerMessage.toObject(fromObjMsg, { oneofs: true });
    assert.strictEqual(toObjWithOneof.audioMessage?.ptt, true, 'StickerMessage.toObject harus mempertahankan audioMessage');
    assert.strictEqual(toObjWithOneof.audio, 'audioMessage');

    const generatedSoundSticker = generateWAMessageFromContent(
        mockUser,
        { stickerMessage: fromObjMsg },
        {
            quoted: { key: { id: 'q-saudio', remoteJid: mockUser, fromMe: false }, message: { conversation: 'halo' } },
            userJid: mockUser
        }
    );
    const encodedRaw = proto.Message.encode(generatedSoundSticker.message).finish();
    const paddedWire = encodeWAMessage(generatedSoundSticker.message);
    assert(Buffer.isBuffer(paddedWire) && paddedWire.length > encodedRaw.length, 'encodeWAMessage harus menghasilkan wire buffer dengan padding');

    const decodedSoundSticker = proto.Message.decode(encodedRaw);
    assert.strictEqual(decodedSoundSticker.stickerMessage?.url, 'https://mmg.whatsapp.net/test-sticker');
    assert.strictEqual(decodedSoundSticker.stickerMessage?.isAnimated, true);
    assert.strictEqual(decodedSoundSticker.stickerMessage?.audioMessage?.url, 'https://mmg.whatsapp.net/test-audio');
    assert.strictEqual(decodedSoundSticker.stickerMessage?.audioMessage?.mimetype, 'audio/ogg; codecs=opus');
    assert.strictEqual(decodedSoundSticker.stickerMessage?.audioMessage?.ptt, true);
    assert.strictEqual(decodedSoundSticker.stickerMessage?.audioMessage?.seconds, 3);
    assert.strictEqual(decodedSoundSticker.stickerMessage?.contextInfo?.stanzaId, 'q-saudio');

    // 15b. audioStickerMessage (tag 134) encode/decode round-trip & unwrapMessage
    const wrappedProtoMsg = proto.Message.fromObject({
        audioStickerMessage: {
            message: { stickerMessage: sampleStickerObj }
        }
    });
    const encodedWrapped = proto.Message.encode(wrappedProtoMsg).finish();
    const decodedWrapped = proto.Message.decode(encodedWrapped);
    assert.strictEqual(decodedWrapped.audioStickerMessage?.message?.stickerMessage?.audioMessage?.ptt, true, 'audioStickerMessage tag 134 harus bertahan saat encode/decode');
    const unwrappedAudioSticker = unwrapWaMsg(decodedWrapped);
    assert.strictEqual(unwrappedAudioSticker.stickerMessage?.audioMessage?.url, 'https://mmg.whatsapp.net/test-audio', 'unwrapMessage harus membuka audioStickerMessage ke stickerMessage');

    // 15c. Real FFmpeg media helpers test (synthetic MP4 non-square -> WebP 1:1 animasi, PNG thumb, OGG Opus)
    const sharpLib = require('sharp');
    const saudioTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiroko-saudio-test-'));
    let sampleMp4Buf;
    let longAudioBuf;
    let widePng;
    try {
        const sampleMp4Path = path.join(saudioTmpDir, 'sample.mp4');
        await stickerUtils.runFfmpeg([
            '-hide_banner',
            '-loglevel', 'error',
            '-y',
            '-f', 'lavfi', '-i', 'color=c=blue:s=240x120:d=1',
            '-f', 'lavfi', '-i', 'sine=f=440:d=1',
            '-c:v', 'libx264',
            '-pix_fmt', 'yuv420p',
            '-c:a', 'aac',
            '-shortest',
            sampleMp4Path
        ], 30000);
        sampleMp4Buf = fs.readFileSync(sampleMp4Path);

        const webpAnimBuf = await stickerUtils.videoToStickerBuffer(sampleMp4Buf, {
            packName: 'Test Sound Sticker',
            authorName: 'Bot Shiroko'
        });
        assert.strictEqual(webpAnimBuf.subarray(0, 4).toString('ascii'), 'RIFF');
        assert.strictEqual(webpAnimBuf.subarray(8, 12).toString('ascii'), 'WEBP');
        assert.strictEqual(stickerUtils.isAnimatedWebp(webpAnimBuf), true, 'videoToStickerBuffer harus menghasilkan WebP animasi');
        assert(webpAnimBuf.length <= 480 * 1024, 'videoToStickerBuffer harus menjaga ukuran WebP animasi <= 480 KB');
        const animMeta = await sharpLib(webpAnimBuf).metadata();
        assert.strictEqual(animMeta.width, animMeta.height, 'videoToStickerBuffer harus menghasilkan rasio 1:1');

        widePng = await sharpLib({
            create: { width: 300, height: 150, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 1 } }
        }).png().toBuffer();
        const staticSquareWebp = await stickerUtils.imageToStickerBuffer(widePng);
        const staticMeta = await sharpLib(staticSquareWebp).metadata();
        assert.strictEqual(staticMeta.width, 512, 'imageToStickerBuffer harus menghasilkan lebar 512');
        assert.strictEqual(staticMeta.height, 512, 'imageToStickerBuffer harus menghasilkan tinggi 512 (1:1)');

        const pngThumbBuf = await stickerUtils.extractStickerPngThumb(webpAnimBuf, 64);
        assert.deepStrictEqual(pngThumbBuf.subarray(0, 4), Buffer.from([0x89, 0x50, 0x4e, 0x47]), 'extractStickerPngThumb harus menghasilkan PNG valid');

        const opusRes = await stickerUtils.convertAudioToOpusBuffer(sampleMp4Buf, { maxSeconds: 30 });
        assert.strictEqual(opusRes.buffer.subarray(0, 4).toString('ascii'), 'OggS', 'convertAudioToOpusBuffer harus menghasilkan OGG Opus valid');
        assert(opusRes.seconds >= 1, 'convertAudioToOpusBuffer harus mengembalikan durasi >= 1 detik');

        const midAudioPath = path.join(saudioTmpDir, 'mid.wav');
        await stickerUtils.runFfmpeg([
            '-hide_banner',
            '-loglevel', 'error',
            '-y',
            '-f', 'lavfi', '-i', 'sine=f=440:d=25',
            midAudioPath
        ], 30000);
        const midAudioBuf = fs.readFileSync(midAudioPath);
        const fullTwentyFiveRes = await stickerUtils.convertAudioToOpusBuffer(midAudioBuf, { maxSeconds: 30 });
        assert.strictEqual(fullTwentyFiveRes.buffer.subarray(0, 4).toString('ascii'), 'OggS');
        assert.strictEqual(fullTwentyFiveRes.seconds, 25, 'convertAudioToOpusBuffer maxSeconds=30 harus mempertahankan durasi 25 detik');
        assert(fullTwentyFiveRes.buffer.length < 130 * 1024, 'convertAudioToOpusBuffer 24k voip 25 detik harus < 130 KB');

        const longAudioPath = path.join(saudioTmpDir, 'long.wav');
        await stickerUtils.runFfmpeg([
            '-hide_banner',
            '-loglevel', 'error',
            '-y',
            '-f', 'lavfi', '-i', 'sine=f=440:d=35',
            longAudioPath
        ], 30000);
        longAudioBuf = fs.readFileSync(longAudioPath);
        const defaultThirtyRes = await stickerUtils.convertAudioToOpusBuffer(longAudioBuf);
        assert.strictEqual(defaultThirtyRes.buffer.subarray(0, 4).toString('ascii'), 'OggS');
        assert.strictEqual(defaultThirtyRes.seconds, 30, 'convertAudioToOpusBuffer default harus membatasi durasi 30 detik');
        assert(defaultThirtyRes.buffer.length < 150 * 1024, 'convertAudioToOpusBuffer 24k voip 30 detik harus < 150 KB');

        const cappedOpus = await stickerUtils.convertAudioToOpusBuffer(longAudioBuf, { maxSeconds: 5 });
        assert.strictEqual(cappedOpus.buffer.subarray(0, 4).toString('ascii'), 'OggS');
        assert(cappedOpus.seconds <= 5, 'convertAudioToOpusBuffer dengan maxSeconds=5 harus membatasi durasi <= 5 detik');
        assert(cappedOpus.buffer.length < 40 * 1024, 'convertAudioToOpusBuffer 24k voip 5 detik harus < 40 KB');
    } finally {
        fs.rmSync(saudioTmpDir, { recursive: true, force: true });
    }

    // 15d. Handler ,saudio (missing target & Mode 3 video-to-sound-sticker + --wrap)
    const stickerCmdPath = require.resolve('../commands/sticker');
    const origStickerCache = require.cache[stickerCmdPath];
    try {
        let saudioCutCount = 0;
        let saudioRefundCount = 0;
        const origDbExports = origDbCache.exports;
        require.cache[dbPath] = {
            ...origDbCache,
            exports: {
                ...origDbExports,
                cekDanPotongLimit: () => { saudioCutCount++; return true; },
                kembalikanLimit: () => { saudioRefundCount++; }
            }
        };
        delete require.cache[stickerCmdPath];
        const isolatedSticker = require('../commands/sticker');

        // Tanpa media / URL -> tampilkan panduan, tidak memotong limit
        const helpReplies = [];
        const helpHandled = await isolatedSticker.handle({
            sock: {},
            msg: { key: { id: 'saudio-help' } },
            normalizedMessage: { conversation: ',saudio' },
            from: mockUser,
            senderId: mockUser,
            textClean: ',saudio',
            isQuoted: false,
            quotedMsg: null,
            reply: async (t) => helpReplies.push(t),
            downloadMediaBaileys: async () => Buffer.alloc(0)
        });
        assert.strictEqual(helpHandled, true);
        assert(/SOUND STICKER MAKER/i.test(helpReplies[0]));
        assert.strictEqual(saudioCutCount, 0, ',saudio tanpa media tidak boleh memotong limit');

        // Mode 3: reply video -> ambil visual + audio dari video yang sama
        const relayCalls = [];
        const mockSock = {
            user: { id: '628999999999@s.whatsapp.net' },
            waUploadToServer: async (_filePath, { mediaType }) => ({
                mediaUrl: `https://mmg.whatsapp.net/v/mock-${mediaType}`,
                directPath: `/v/mock-${mediaType}`
            }),
            relayMessage: async (jid, payload, opts) => {
                relayCalls.push({ jid, payload, opts });
            }
        };

        const mode3Handled = await isolatedSticker.handle({
            sock: mockSock,
            msg: { key: { id: 'saudio-m3', remoteJid: mockUser }, message: { conversation: ',saudio' } },
            normalizedMessage: { conversation: ',saudio' },
            from: mockUser,
            senderId: mockUser,
            textClean: ',saudio',
            isQuoted: true,
            quotedMsg: { videoMessage: { mimetype: 'video/mp4', mediaKey: Buffer.from([1]), url: 'https://mmg.whatsapp.net/v/src.mp4' } },
            quotedType: 'videoMessage',
            reply: async () => {},
            downloadMediaBaileys: async () => sampleMp4Buf
        });
        assert.strictEqual(mode3Handled, true);
        assert.strictEqual(saudioCutCount, 1);
        assert.strictEqual(saudioRefundCount, 0);
        assert.strictEqual(relayCalls.length, 1);

        const relayedEncoded = proto.Message.encode(relayCalls[0].payload).finish();
        const relayedDecoded = proto.Message.decode(relayedEncoded);
        assert.strictEqual(relayedDecoded.stickerMessage?.isAnimated, true);
        assert(relayedDecoded.stickerMessage?.pngThumbnail?.length > 0, 'pngThumbnail harus disertakan pada stiker animasi');
        assert.strictEqual(relayedDecoded.stickerMessage?.audioMessage?.ptt, true);
        assert.strictEqual(relayedDecoded.stickerMessage?.audioMessage?.mimetype, 'audio/ogg; codecs=opus');
        assert(relayedDecoded.stickerMessage?.audioMessage?.seconds >= 1);

        // Mode 3 + --wrap -> kirim dalam wrapper audioStickerMessage
        const wrapRelayCalls = [];
        mockSock.relayMessage = async (jid, payload, opts) => {
            wrapRelayCalls.push({ jid, payload, opts });
        };
        await isolatedSticker.handle({
            sock: mockSock,
            msg: { key: { id: 'saudio-wrap', remoteJid: mockUser }, message: { conversation: ',saudio --wrap' } },
            normalizedMessage: { conversation: ',saudio --wrap' },
            from: mockUser,
            senderId: mockUser,
            textClean: ',saudio --wrap',
            isQuoted: true,
            quotedMsg: { videoMessage: { mimetype: 'video/mp4', mediaKey: Buffer.from([1]), url: 'https://mmg.whatsapp.net/v/src.mp4' } },
            quotedType: 'videoMessage',
            reply: async () => {},
            downloadMediaBaileys: async () => sampleMp4Buf
        });
        assert.strictEqual(wrapRelayCalls.length, 1);
        assert.strictEqual(wrapRelayCalls[0].opts?.additionalAttributes?.mediatype, 'sticker');
        const wrappedDecoded = proto.Message.decode(proto.Message.encode(wrapRelayCalls[0].payload).finish());
        assert.strictEqual(wrappedDecoded.audioStickerMessage?.message?.stickerMessage?.audioMessage?.ptt, true);

        // Mode 2: self imageMessage + quoted audioMessage berdurasi 35 detik -> dipotong ke 30 detik
        const mode2RelayCalls = [];
        mockSock.relayMessage = async (jid, payload, opts) => {
            mode2RelayCalls.push({ jid, payload, opts });
        };
        const mode2Handled = await isolatedSticker.handle({
            sock: mockSock,
            msg: {
                key: { id: 'saudio-m2', remoteJid: mockUser },
                message: { imageMessage: { caption: ',saudio', mimetype: 'image/png' } }
            },
            normalizedMessage: { imageMessage: { caption: ',saudio', mimetype: 'image/png' } },
            from: mockUser,
            senderId: mockUser,
            textClean: ',saudio',
            isQuoted: true,
            quotedMsg: { audioMessage: { mimetype: 'audio/ogg; codecs=opus', ptt: true } },
            quotedType: 'audioMessage',
            reply: async () => {},
            downloadMediaBaileys: async (_node, dlType) => (dlType === 'audio' ? longAudioBuf : widePng)
        });
        assert.strictEqual(mode2Handled, true);
        assert.strictEqual(mode2RelayCalls.length, 1);
        const mode2Decoded = proto.Message.decode(proto.Message.encode(mode2RelayCalls[0].payload).finish());
        assert.strictEqual(mode2Decoded.stickerMessage?.audioMessage?.ptt, true);
        assert.strictEqual(mode2Decoded.stickerMessage?.audioMessage?.seconds, 30, 'Mode 2 ,saudio harus mendukung audio hingga 30 detik');

        // 15e. Video >= 25 detik harus ditolak (baik dari metadata seconds maupun durasi aktual FFmpeg)
        const rejectMetaReplies = [];
        const cutBeforeRejectMeta = saudioCutCount;
        await isolatedSticker.handle({
            sock: mockSock,
            msg: { key: { id: 'saudio-too-long-meta', remoteJid: mockUser }, message: { conversation: ',saudio' } },
            normalizedMessage: { conversation: ',saudio' },
            from: mockUser,
            senderId: mockUser,
            textClean: ',saudio',
            isQuoted: true,
            quotedMsg: { videoMessage: { mimetype: 'video/mp4', seconds: 25 } },
            quotedType: 'videoMessage',
            reply: async (t) => rejectMetaReplies.push(t),
            downloadMediaBaileys: async () => sampleMp4Buf
        });
        assert(rejectMetaReplies.some(r => /25 detik/i.test(r)), 'Video dengan metadata 25 detik harus ditolak dengan notif 25 detik');
        assert.strictEqual(saudioCutCount, cutBeforeRejectMeta, 'Penolakan metadata video >= 25 detik tidak boleh memotong limit');

        // Video aktual 25 detik tanpa metadata seconds -> probe FFmpeg menolak & mengembalikan limit
        const longVidDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiroko-saudio-25s-'));
        try {
            const longVidPath = path.join(longVidDir, 'long25.mp4');
            await stickerUtils.runFfmpeg([
                '-hide_banner', '-loglevel', 'error', '-y',
                '-f', 'lavfi', '-i', 'color=c=black:s=160x160:d=25:r=10',
                '-f', 'lavfi', '-i', 'sine=f=440:d=25',
                '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
                '-c:a', 'aac', '-shortest',
                longVidPath
            ], 30000);
            const longVidBuf = fs.readFileSync(longVidPath);
            const probedDur = await stickerUtils.probeMediaDurationSeconds(longVidBuf);
            assert(probedDur >= 24.9, 'probeMediaDurationSeconds harus mendeteksi durasi ~25 detik');

            const rejectProbeReplies = [];
            const refundBeforeProbe = saudioRefundCount;
            await isolatedSticker.handle({
                sock: mockSock,
                msg: { key: { id: 'saudio-too-long-probe', remoteJid: mockUser }, message: { conversation: ',saudio' } },
                normalizedMessage: { conversation: ',saudio' },
                from: mockUser,
                senderId: mockUser,
                textClean: ',saudio',
                isQuoted: true,
                quotedMsg: { videoMessage: { mimetype: 'video/mp4' } },
                quotedType: 'videoMessage',
                reply: async (t) => rejectProbeReplies.push(t),
                downloadMediaBaileys: async () => longVidBuf
            });
            assert(rejectProbeReplies.some(r => /25 detik/i.test(r)), 'Video aktual 25 detik harus ditolak dengan notif 25 detik');
            assert.strictEqual(saudioRefundCount, refundBeforeProbe + 1, 'Penolakan video aktual >= 25 detik harus mengembalikan limit');

            // 15f. Video > 2 MB otomatis dikompres hingga < 2 MB sebelum dibuat Sound Sticker
            const bigVidPath = path.join(longVidDir, 'big3mb.mp4');
            await stickerUtils.runFfmpeg([
                '-hide_banner', '-loglevel', 'error', '-y',
                '-f', 'lavfi', '-i', 'testsrc2=s=480x480:r=24:d=2',
                '-f', 'lavfi', '-i', 'sine=f=440:d=2',
                '-vf', 'noise=alls=100:allf=t',
                '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '0', '-pix_fmt', 'yuv420p',
                '-c:a', 'aac', '-shortest',
                bigVidPath
            ], 30000);
            const bigVidBuf = fs.readFileSync(bigVidPath);
            assert(bigVidBuf.length > stickerUtils.MAX_SAUDIO_INPUT_BYTES, `Video uji harus > 2 MB (aktual: ${bigVidBuf.length})`);

            const cmpRes = await stickerUtils.compressVideoUnderLimit(bigVidBuf, {
                maxBytes: stickerUtils.MAX_SAUDIO_INPUT_BYTES
            });
            assert.strictEqual(cmpRes.compressed, true, 'Video > 2 MB harus ditandai compressed=true');
            assert(cmpRes.buffer.length < stickerUtils.MAX_SAUDIO_INPUT_BYTES, `Hasil kompresi harus < 2 MB (aktual: ${cmpRes.buffer.length})`);

            const bigReplies = [];
            const bigRelayCalls = [];
            mockSock.relayMessage = async (jid, payload, opts) => {
                bigRelayCalls.push({ jid, payload, opts });
            };
            await isolatedSticker.handle({
                sock: mockSock,
                msg: { key: { id: 'saudio-big-2mb', remoteJid: mockUser }, message: { conversation: ',saudio' } },
                normalizedMessage: { conversation: ',saudio' },
                from: mockUser,
                senderId: mockUser,
                textClean: ',saudio',
                isQuoted: true,
                quotedMsg: { videoMessage: { mimetype: 'video/mp4', seconds: 3 } },
                quotedType: 'videoMessage',
                reply: async (t) => bigReplies.push(t),
                downloadMediaBaileys: async () => bigVidBuf
            });
            assert(bigReplies.some(r => /2 MB/i.test(r)), 'Video > 2 MB harus memberi tahu proses kompresi < 2 MB');
            assert.strictEqual(bigRelayCalls.length, 1, 'Video > 2 MB yang sudah dikompres harus sukses dikirim sebagai Sound Sticker');

            // 15g. Video panjang 18 detik (high-motion) harus dikonversi penuh > 15 detik, prioritas 24 fps, & <= 480 KB
            const longAnimPath = path.join(longVidDir, 'motion18s.mp4');
            await stickerUtils.runFfmpeg([
                '-hide_banner', '-loglevel', 'error', '-y',
                '-f', 'lavfi', '-i', 'testsrc2=s=320x320:r=24:d=18',
                '-f', 'lavfi', '-i', 'sine=f=440:d=18',
                '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '28', '-pix_fmt', 'yuv420p',
                '-c:a', 'aac', '-shortest',
                longAnimPath
            ], 30000);
            const longAnimBuf = fs.readFileSync(longAnimPath);
            const longAnimWebp = await stickerUtils.videoToStickerBuffer(longAnimBuf, {
                packName: 'Test Long Sticker',
                authorName: 'Bot Shiroko',
                maxSeconds: stickerUtils.MAX_SAUDIO_VIDEO_SECONDS,
                durationSeconds: 18
            });
            assert.strictEqual(stickerUtils.isAnimatedWebp(longAnimWebp), true, 'Video 18 detik harus menghasilkan WebP animasi');
            assert(longAnimWebp.length <= 480 * 1024, `WebP animasi 18 detik harus <= 480 KB (aktual: ${longAnimWebp.length})`);
            const longAnimMeta = await sharpLib(longAnimWebp, { animated: true }).metadata();
            assert.strictEqual(longAnimMeta.width, longAnimMeta.pageHeight || longAnimMeta.height, 'WebP animasi 18 detik harus 1:1');
            const totalAnimMs = Array.isArray(longAnimMeta.delay)
                ? longAnimMeta.delay.reduce((sum, d) => sum + Number(d || 0), 0)
                : 0;
            assert(totalAnimMs >= 15000, `Durasi animasi WebP 18 detik harus >= 15000ms (aktual: ${totalAnimMs}ms)`);
            const avgFps = totalAnimMs > 0 ? (longAnimMeta.pages * 1000) / totalAnimMs : 0;
            assert(avgFps >= 20 && avgFps <= 25, `FPS animasi WebP 18 detik harus mendekati 24 fps (aktual: ${avgFps.toFixed(1)} fps)`);
        } finally {
            fs.rmSync(longVidDir, { recursive: true, force: true });
        }
    } finally {
        require.cache[dbPath] = origDbCache;
        require.cache[stickerCmdPath] = origStickerCache;
    }

    // 10. Test Welcome / Goodbye Handler untuk Baileys v7 GroupParticipant objects & legacy strings
    const inMemoryGroupSettings = {};
    const groupServicePath = require.resolve('../services/group.service');
    const origGroupServiceCache = require.cache[groupServicePath];
    const testWelcomeGroup = `test-welcome-v7-${Date.now()}@g.us`;
    try {
        require.cache[dbPath] = {
            ...origDbCache,
            exports: {
                ...origDbCache.exports,
                dbGroupSettings: inMemoryGroupSettings
            }
        };
        delete require.cache[groupServicePath];
        const isolatedGroupService = require('../services/group.service');

        // Case 1: Baileys v7 LID participant object + welcomeCard: true
        await isolatedGroupService.saveSettings(testWelcomeGroup, { welcome: true, goodbye: true, welcomeCard: true });
        const cardMessages = [];
        const mockCardSock = {
            groupMetadata: async () => ({
                subject: 'Grup Abydos v7',
                participants: [{ id: '123456789012345@lid', phoneNumber: '628123456789@s.whatsapp.net', admin: null }]
            }),
            profilePictureUrl: async () => null,
            sendMessage: async (jid, payload) => { cardMessages.push({ jid, payload }); }
        };
        await isolatedGroupService.handleParticipants(mockCardSock, {
            id: testWelcomeGroup,
            action: 'add',
            participants: [{ id: '123456789012345@lid', phoneNumber: '628123456789@s.whatsapp.net', admin: null }]
        });
        assert.strictEqual(cardMessages.length, 1, 'Welcome card harus terkirim untuk Baileys v7 participant object');
        assert(Buffer.isBuffer(cardMessages[0].payload.image), 'Welcome card harus berupa Buffer gambar');
        assert.strictEqual(cardMessages[0].payload.image.subarray(0, 4).toString('hex'), '89504e47', 'Welcome card harus berformat PNG');
        assert(cardMessages[0].payload.caption.includes('@123456789012345'), 'Caption welcome harus mention user');
        assert(cardMessages[0].payload.caption.includes('Grup Abydos v7'), 'Caption welcome harus memuat nama grup');
        assert.deepStrictEqual(cardMessages[0].payload.mentions, ['123456789012345@lid']);

        // Case 2: Baileys v7 PN participant object + welcomeCard: false
        await isolatedGroupService.saveSettings(testWelcomeGroup, { welcome: true, welcomeCard: false });
        const pnMessages = [];
        const mockTextSock = {
            groupMetadata: async () => ({ subject: 'Grup Abydos v7', participants: [] }),
            profilePictureUrl: async () => null,
            sendMessage: async (jid, payload) => { pnMessages.push({ jid, payload }); }
        };
        await isolatedGroupService.handleParticipants(mockTextSock, {
            id: testWelcomeGroup,
            action: 'add',
            participants: [{ id: '628987654321@s.whatsapp.net', lid: '999888777@lid', admin: null }]
        });
        assert.strictEqual(pnMessages.length, 1);
        assert(pnMessages[0].payload.text.includes('@628987654321'));
        assert.deepStrictEqual(pnMessages[0].payload.mentions, ['628987654321@s.whatsapp.net']);

        // Case 3: Legacy string participant + action remove
        const removeMessages = [];
        await isolatedGroupService.handleParticipants({
            ...mockTextSock,
            sendMessage: async (jid, payload) => { removeMessages.push({ jid, payload }); }
        }, {
            id: testWelcomeGroup,
            action: 'remove',
            participants: ['628555666777@s.whatsapp.net']
        });
        assert.strictEqual(removeMessages.length, 1);
        assert(removeMessages[0].payload.text.includes('@628555666777'));
        assert.deepStrictEqual(removeMessages[0].payload.mentions, ['628555666777@s.whatsapp.net']);

        // Case 4: Malformed entries + device-suffixed JID
        const normalizedMessages = [];
        await isolatedGroupService.handleParticipants({
            ...mockTextSock,
            sendMessage: async (jid, payload) => { normalizedMessages.push({ jid, payload }); }
        }, {
            id: testWelcomeGroup,
            action: 'add',
            participants: [null, {}, { id: '628111222333:12@s.whatsapp.net' }]
        });
        assert.strictEqual(normalizedMessages.length, 1);
        assert(normalizedMessages[0].payload.text.includes('@628111222333'));
        assert(!normalizedMessages[0].payload.text.includes(':12'));
        assert.deepStrictEqual(normalizedMessages[0].payload.mentions, ['628111222333@s.whatsapp.net']);
    } finally {
        delete inMemoryGroupSettings[testWelcomeGroup];
        require.cache[dbPath] = origDbCache;
        require.cache[groupServicePath] = origGroupServiceCache;
    }

    console.log('Unit tests untuk fitur-fitur baru (Downloader, Judol filter, Stickers, Tools, Anime, Waifu 3-Gateway, Bucin, Todo, RVO, Sound Sticker) LULUS 100%! 🎉');
    process.exit(0);
})().catch((err) => {
    console.error(err);
    process.exit(1);
});
