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
        textClean: ',rvo',
        isQuoted: true,
        quotedMsg: { viewOnceMessageV2: {} },
        quotedType: 'viewOnceMessageV2',
        reply: async (t) => rvoMissingKeyReplies.push(t),
        downloadMediaBaileys: async () => { throw new Error('Tidak boleh dipanggil'); }
    });
    assert(/kunci medianya tidak tersedia/i.test(rvoMissingKeyReplies[0]), ',rvo harus memberi pesan informatif saat wrapper viewOnce kosong / belum ter-cache');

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

    console.log('Unit tests untuk fitur-fitur baru (Downloader, Judol filter, Stickers, Tools, Anime, Waifu 3-Gateway, Bucin, Todo, RVO) LULUS 100%! 🎉');
    process.exit(0);
})().catch((err) => {
    console.error(err);
    process.exit(1);
});
