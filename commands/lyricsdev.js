// ==========================================
// COMMAND: LYRICS DEV VIDEO (,lyricsdev / ,codedev / ,lirikcode)
// ==========================================
const mediaQueue = require('../services/media-queue.service');
const lyricsdevService = require('../services/lyricsdev.service');
const { handleUserError } = require('../utils/error-handler');

const COMMANDS = new Set([',lyricsdev', ',codedev', ',lirikcode']);
const COOLDOWN_MS = 20000;
const userCooldowns = new Map();

function extractTargetMedia(ctx) {
    const { msg, msgType, isQuoted, quotedMsg, quotedType, normalizedMessage } = ctx;
    if (isQuoted && (quotedType === 'audioMessage' || quotedType === 'videoMessage' || quotedType === 'ptvMessage')) {
        const type = quotedType === 'audioMessage' ? 'audio' : 'video';
        const node = quotedMsg?.[quotedType];
        if (node) {
            return {
                node,
                type,
                ext: type === 'audio' ? 'ogg' : 'mp4',
                mime: node.mimetype || (type === 'audio' ? 'audio/ogg' : 'video/mp4')
            };
        }
    }
    if (msgType === 'audioMessage' || msgType === 'videoMessage' || msgType === 'ptvMessage') {
        const type = msgType === 'audioMessage' ? 'audio' : 'video';
        const node = normalizedMessage?.[msgType] || msg?.message?.[msgType];
        if (node) {
            return {
                node,
                type,
                ext: type === 'audio' ? 'ogg' : 'mp4',
                mime: node.mimetype || (type === 'audio' ? 'audio/ogg' : 'video/mp4')
            };
        }
    }
    return null;
}

function buildHelpText() {
    return [
        '💻 *Lyrics Dev Video (Coding Typography)*',
        '',
        '*1. Mode Auto (cari lagu + lirik otomatis):*',
        '• `,lyricsdev On my way | 00:53 - 01:21`',
        '• `,lyricsdev Desember | 01:10 - 01:35 | pastel`',
        '',
        '*2. Mode Reply Audio / Video / VN:*',
        '• Reply audio/video lalu ketik `,lyricsdev 00:10 - 00:35 | cyber`',
        '• Atau tanpa waktu: `,lyricsdev ide` (ambil 25 detik pertama)',
        '',
        '*3. Lirik Manual (opsional, untuk lagu remix/JJ):*',
        'Tulis lirik di baris baru setelah command:',
        '`,lyricsdev 00:05 - 00:25 | dark`',
        '`belum juga kah kau menyadarinya`',
        '`akulah yang pantas untuk kau cintai`',
        '',
        '*Pilihan Tema:* `dark` (neon), `ide` (vscode), `cyber` (remix), `pastel` (light)'
    ].join('\n');
}

async function handle(ctx) {
    const { sock, msg, from, senderId, isOwner, textClean, textLower, reply, downloadMediaBaileys } = ctx;
    const cmd = (textLower || '').split(/\s+/)[0];
    if (!COMMANDS.has(cmd)) return false;

    const firstTokenMatch = (textClean || '').match(/^\S+/);
    const rawBody = firstTokenMatch
        ? (textClean || '').slice(firstTokenMatch[0].length).replace(/^[ \t]+/, '')
        : '';

    const targetMedia = extractTargetMedia(ctx);
    const parsed = lyricsdevService.parseCommandArgs(rawBody, Boolean(targetMedia));

    if (/^help$/i.test(rawBody.trim()) || (!targetMedia && !parsed.query)) {
        await reply(buildHelpText());
        return true;
    }

    const senderKey = senderId || from || 'unknown';
    if (!isOwner) {
        const lastRun = userCooldowns.get(senderKey) || 0;
        const remainingMs = COOLDOWN_MS - (Date.now() - lastRun);
        if (remainingMs > 0) {
            const secs = Math.ceil(remainingMs / 1000);
            await reply(`⏳ Tunggu ${secs} detik lagi sebelum membuat video lyricsdev berikutnya.`);
            return true;
        }
        userCooldowns.set(senderKey, Date.now());
    }

    const executeJob = async () => {
        await reply(`🎬 Membuat video lyrics coding (tema *${lyricsdevService.resolveTheme(parsed.themeKey).label}*)...`);

        let inputBuffer = null;
        if (targetMedia) {
            inputBuffer = await downloadMediaBaileys(targetMedia.node, targetMedia.type);
        }

        const result = await lyricsdevService.generateLyricsDevVideo({
            mode: parsed.mode,
            query: parsed.query,
            inputBuffer,
            inputExt: targetMedia?.ext || 'mp3',
            inputMime: targetMedia?.mime || 'audio/mpeg',
            startSec: parsed.startSec,
            endSec: parsed.endSec,
            themeKey: parsed.themeKey,
            manualLyrics: parsed.manualLyrics,
            senderId: senderKey
        });

        const caption = [
            `💻 *Lyrics Dev* — ${result.title}${result.artist ? ` (${result.artist})` : ''}`,
            `🎨 Tema: *${result.themeLabel}* • ⏱️ ${Math.round(result.duration)}s • 📝 ${result.lineCount} baris (${result.lyricsSource})`
        ].join('\n');

        await sock.sendMessage(from, {
            video: result.buffer,
            mimetype: 'video/mp4',
            caption
        }, { quoted: msg });
    };

    try {
        await mediaQueue.enqueue(executeJob, {
            senderId: senderKey,
            type: 'lyricsdev-video',
            command: cmd
        });
    } catch (err) {
        await reply(handleUserError('LYRICSDEV', err, '❌ Gagal membuat video lyrics coding. Coba lagi atau sertakan lirik manual di baris baru.'));
    }

    return true;
}

module.exports = {
    handle,
    COMMANDS,
    extractTargetMedia,
    buildHelpText
};
