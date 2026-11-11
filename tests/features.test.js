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
for (const file of ['commands/anime.js', 'commands/downloader.js', 'commands/sticker.js', 'commands/tools.js']) {
    const content = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    assert.strictEqual(/dY\s+|dYZ|dY\?|dY~/.test(content), false, `Masih ada mojibake emoji di ${file}`);
}

console.log('Unit tests untuk fitur-fitur baru (Downloader, Judol filter, Stickers, Tools, Anime) LULUS 100%! 🎉');
