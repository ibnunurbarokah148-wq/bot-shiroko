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

    console.log('Unit tests untuk fitur-fitur baru (Downloader, Judol filter, Stickers, Tools, Anime, Waifu 3-Gateway, Bucin, Todo) LULUS 100%! 🎉');
    process.exit(0);
})().catch((err) => {
    console.error(err);
    process.exit(1);
});
