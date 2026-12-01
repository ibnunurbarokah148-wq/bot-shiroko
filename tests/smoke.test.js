const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const ignored = new Set(['node_modules', '.git', 'auth_session', 'temp']);

function collectJavaScript(directory) {
    const files = [];
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        if (ignored.has(entry.name) || entry.name.startsWith('.')) continue;
        const entryPath = path.join(directory, entry.name);
        if (entry.isDirectory()) files.push(...collectJavaScript(entryPath));
        else if (entry.isFile() && entry.name.endsWith('.js')) files.push(entryPath);
    }
    return files;
}

const files = collectJavaScript(root);
assert(files.length > 0, 'Tidak ada file JavaScript untuk diperiksa.');

for (const file of files) {
    const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    if (result.status !== 0) {
        throw new Error(`Syntax error pada ${path.relative(root, file)}\n${result.stderr || result.stdout}`);
    }
}

const { WAIFU_CHARACTERS } = require('../config/waifu.characters');
const mediaQueue = require('../services/media-queue.service');
assert.strictEqual(WAIFU_CHARACTERS.length, 13, 'Roster waifu harus berisi 13 karakter.');
assert.strictEqual(new Set(WAIFU_CHARACTERS.map(character => character.id)).size, 13, 'ID karakter waifu harus unik.');
assert(WAIFU_CHARACTERS.some(character => character.id === 'mahiru_shiina'), 'Mahiru Shiina harus tersedia di roster waifu.');
assert(WAIFU_CHARACTERS.some(character => character.id === 'hayase_yuuka'), 'Hayase Yuuka harus tersedia di roster waifu.');
assert(WAIFU_CHARACTERS.some(character => character.id === 'zhuxin'), 'Zhuxin harus tersedia di roster waifu.');
for (const character of WAIFU_CHARACTERS) {
    assert(/istri|suami|pasangan/i.test(character.prompt), `Persona ${character.id} belum memiliki konteks pasangan.`);
    assert(/sayang|suamiku/i.test(character.prompt), `Persona ${character.id} belum memiliki sapaan pasangan.`);
}

assert.deepStrictEqual(mediaQueue.getStatus(), { active: 0, queued: 0, maxActive: 2 }, 'Queue media harus kosong saat test dimulai.');

const { parseJsonObject, extractOpenRouterText, extractGatewayError } = require('../services/ai/utils');
const activity = require('../services/activity.service');
const initialActivity = activity.recordActivity({ platform: 'whatsapp', type: 'test', message: 'Smoke test activity.' });
assert.strictEqual(initialActivity.platform, 'whatsapp', 'Activity harus menormalisasi platform WhatsApp.');
assert.strictEqual(activity.getRecentActivity(1)[0].message, 'Smoke test activity.', 'Ring buffer activity harus menyimpan event terbaru.');
assert.strictEqual(activity.getActivitySeries().whatsapp.reduce((sum, value) => sum + value, 0), 1, 'Activity series WhatsApp harus menghitung event.');
assert.deepStrictEqual(
    parseJsonObject('```json\n{"intent":"NORMAL_CHAT","renderRequested":false}\n```', 'test classifier'),
    { intent: 'NORMAL_CHAT', renderRequested: false },
    'Parser Companion harus menerima JSON dalam markdown fence.'
);
assert.deepStrictEqual(
    parseJsonObject('Hasil:\n{"intent":"OUTFIT_DISCUSSION","renderRequested":false}\nSelesai.', 'test classifier'),
    { intent: 'OUTFIT_DISCUSSION', renderRequested: false },
    'Parser Companion harus mengekstrak JSON object dari teks tambahan.'
);
assert.throws(
    () => parseJsonObject('Nn... Maaf Sayang, jalur Arisu terputus (Timeout/Error).', 'test classifier'),
    /bukan JSON object/,
    'Parser Companion harus menolak fallback teks provider tanpa memunculkan SyntaxError mentah.'
);

const gatewayErrorPayload = {
    error: {
        message: 'status_code=429, the upstream provider is saturated and did not respond in time. Please retry: the request has already been failed over to any other provider serving this model (request id: 202612011102557103787738268d9d6aXjBG6LS)',
        type: 'channel:response_time_exceeded',
        param: '',
        code: 'channel:response_time_exceeded'
    }
};
const gatewayErrorJson = JSON.stringify(gatewayErrorPayload);
assert(extractGatewayError(gatewayErrorPayload)?.includes('status_code=429'), 'extractGatewayError harus mendeteksi payload error object.');
assert(extractGatewayError(gatewayErrorJson)?.includes('status_code=429'), 'extractGatewayError harus mendeteksi payload error JSON string.');
assert.strictEqual(extractOpenRouterText(gatewayErrorPayload), '', 'extractOpenRouterText tidak boleh mengembalikan JSON mentah untuk error object.');
assert.strictEqual(extractOpenRouterText(gatewayErrorJson), '', 'extractOpenRouterText tidak boleh mengembalikan JSON mentah untuk error string.');
assert.strictEqual(extractGatewayError({ choices: [{ error: { message: 'upstream busy' } }] }), 'upstream busy', 'extractGatewayError harus mendeteksi choices[0].error.');
assert.strictEqual(extractOpenRouterText({ choices: [{ error: { message: 'upstream busy' } }] }), '', 'extractOpenRouterText harus mengosongkan output jika choices[0].error ada.');
assert.strictEqual(extractOpenRouterText({ status: 'queued' }), '', 'extractOpenRouterText tidak boleh men-stringify object tanpa choices.');
assert.strictEqual(extractGatewayError({ choices: [{ message: { content: 'Nn... Waktunya salat.' } }] }), null, 'extractGatewayError harus mengembalikan null untuk respons valid.');
assert.strictEqual(extractOpenRouterText({ choices: [{ message: { content: 'Nn... Waktunya salat.' } }] }), 'Nn... Waktunya salat.', 'extractOpenRouterText harus mengekstrak konten respons valid.');

const modelCatalog = require('../services/ai/model.catalog');
const premiumModelMap = Object.fromEntries(modelCatalog.getFamilies()
    .filter(family => family.premiumProvider === 'unorouter')
    .map(family => [family.key, family.premiumModel]));
assert.deepStrictEqual(premiumModelMap, {
    ds3: 'deepseek-v3.2',
    ds4: 'deepseek-v4-pro',
    gemini: 'gemini-3.5-flash',
    glm: 'glm-5.3',
    qwen: 'qwen3.8-max',
    gpt: 'gpt-5.6-luna',
    grok: 'grok-4.6'
}, 'Mapping model Premium UnoRouter harus sesuai menu !aimode.');

const { checkAnswer } = require('../utils/similarity');
assert.strictEqual(checkAnswer('matahari', 'Matahari'), 'correct', 'checkAnswer harus cocok');
assert.strictEqual(checkAnswer('matahri', 'Matahari'), 'close', 'checkAnswer harus deteksi typo dekat');

const { GAMES } = require('../commands/games');
assert.strictEqual(Object.keys(GAMES).length, 13, 'Harus ada 13 mini-game yang terdaftar');

const reminderService = require('../services/reminder.service');
assert.strictEqual(reminderService.parseDuration('30m'), 30 * 60 * 1000, 'parseDuration harus menghitung menit dengan tepat');

const xpService = require('../services/xp.service');
assert.strictEqual(xpService.levelFromXp(2000), 3, 'xpService harus mengonversi XP ke level dengan tepat');

const stickerUtils = require('../utils/sticker');
assert.strictEqual(typeof stickerUtils.imageToStickerBuffer, 'function', 'stickerUtils.imageToStickerBuffer harus tersedia');
assert.strictEqual(typeof stickerUtils.stickerWebpToPngBuffer, 'function', 'stickerUtils.stickerWebpToPngBuffer harus tersedia');

const qrisUtils = require('../utils/qris');
assert.strictEqual(typeof qrisUtils.sendDynamicQris, 'function', 'qrisUtils.sendDynamicQris harus tersedia');

const animeImageService = require('../services/anime-image.service');
assert.deepStrictEqual(Object.keys(animeImageService.GATEWAYS), ['pixiv', 'zerochan', 'danbooru'], 'Gateway waifu harus Pixiv, Zerochan, Danbooru');
assert.strictEqual(typeof animeImageService.searchTags, 'function');
assert.strictEqual(typeof animeImageService.fetchPosts, 'function');
assert.strictEqual(typeof animeImageService.downloadGatewayImage, 'function');

const databaseConfig = require('../config/database');
assert.strictEqual(typeof databaseConfig.migrateTugasToTodos, 'function', 'Helper migrasi user_tugas -> user_todos harus tersedia');
assert.strictEqual(fs.existsSync(path.join(root, 'commands', 'tugas.js')), false, 'commands/tugas.js harus sudah dihapus');

const mediaService = require('../services/ai/media.service');
assert.strictEqual(mediaService.convertAudioToWav, undefined, 'convertAudioToWav tidak terpakai harus sudah dihapus');

const geminiProvider = require('../services/ai/providers/gemini');
assert.strictEqual(geminiProvider.getShirokoModel, undefined, 'getShirokoModel tidak terpakai harus sudah dihapus');
assert.strictEqual(geminiProvider.getAkademikModel, undefined, 'getAkademikModel tidak terpakai harus sudah dihapus');

const state = require('../config/state');
for (const deadKey of ['afkStatus', 'sesiPixiv', 'sesiModelGambar', 'groupSettings', 'mentionCooldowns']) {
    assert.strictEqual(deadKey in state, false, `Dead key state.${deadKey} harus sudah dibersihkan`);
}

const generalContent = fs.readFileSync(path.join(root, 'commands', 'general.js'), 'utf8');
const commandCatalog = require('../config/command-catalog');
const catalogNames = commandCatalog.getAllCommands(true).flatMap(c => [c.cmd, ...(c.aliases || [])]).map(s => s.toLowerCase());
assert.strictEqual(catalogNames.includes(',neko'), false, ',neko harus sudah dihapus dari catalog');
assert.strictEqual(catalogNames.includes(',bucin'), true, ',bucin harus tercantum di catalog');
assert.strictEqual(generalContent.includes('commandCatalog'), true, 'commands/general.js harus menggunakan commandCatalog');

const aiContent = fs.readFileSync(path.join(root, 'commands', 'ai.js'), 'utf8');
assert.strictEqual(/\b',waifu'/.test(aiContent), false, 'commands/ai.js tidak boleh mengklaim command ,waifu lagi');

const messageHandler = require('../handlers/message');
assert.strictEqual(typeof messageHandler.registerMessageHandler, 'function', 'handlers/message harus mengekspor registerMessageHandler');
const discordWaifu = require('../commands-dc/waifu');
assert.strictEqual(typeof discordWaifu.handle, 'function', 'commands-dc/waifu harus mengekspor handle');
assert.strictEqual(typeof discordWaifu.handleNext, 'function', 'commands-dc/waifu harus mengekspor handleNext');

// Pastikan seluruh command yang tertulis di config/command-catalog.js memiliki handler di commands/*.js atau services/board-games.service.js
const allCommandSources = [
    ...fs.readdirSync(path.join(root, 'commands')).filter(f => f.endsWith('.js')).map(f => fs.readFileSync(path.join(root, 'commands', f), 'utf8')),
    fs.readFileSync(path.join(root, 'services', 'board-games.service.js'), 'utf8'),
    fs.readFileSync(path.join(root, 'services', 'audio.service.js'), 'utf8'),
    fs.readFileSync(path.join(root, 'handlers', 'message.js'), 'utf8')
].join('\n').toLowerCase();
const gameKeys = Object.keys(GAMES).map(k => `,${k}`);
const audioEffects = Object.keys(require('../services/audio.service').EFFECTS).map(k => `,${k}`);
for (const cmd of [...new Set(catalogNames)]) {
    if (gameKeys.includes(cmd) || audioEffects.includes(cmd)) continue;
    const bare = cmd.slice(1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regexGroupMatch = new RegExp(`(?:,|\\|)${bare}(?:[^a-z0-9_-]|$)`, 'i').test(allCommandSources);
    assert(
        allCommandSources.includes(cmd) || regexGroupMatch,
        `Command catalog ${cmd} tidak ditemukan implementasinya di commands/ atau services/`
    );
}

console.log(`Smoke test lulus: ${files.length} file JavaScript valid, roster ${WAIFU_CHARACTERS.length} waifu, parser Companion, 13 mini-game, dan services valid.`);
process.exit(0);
