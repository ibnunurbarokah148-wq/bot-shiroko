// ==========================================
// COMMAND ADAPTER: MAKER ESM PLUGINS
// Bridges ESM maker/canvas plugins into Shiroko's CommonJS handler pipeline.
// ==========================================
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const mediaQueue = require('../services/media-queue.service');
const { handleUserError } = require('../utils/error-handler');

const PLUGIN_DIR = path.join(__dirname, '..', 'plugins', 'maker');
const ASSET_DIR = path.join(__dirname, '..', 'assets', 'maker-plugins');
const ASSET_FETCH_SYMBOL = Symbol.for('shiroko.makerLocalAssetFetch');
const VIDEO_COOLDOWN_MS = 15000;

const PLUGIN_COMMANDS = {
    ',calliphone': 'calliphone.mjs',
    ',catatanimg': 'catatan.mjs',
    ',catatankertas': 'catatan.mjs',
    ',chatml': 'chatml.mjs',
    ',fakecalldc2': 'fakecalldc2.mjs',
    ',fakefb': 'fakefb.mjs',
    ',fakefacebook': 'fakefb.mjs',
    ',ffb': 'fakefb.mjs',
    ',grupip': 'fakegrupip.mjs',
    ',fakegrupip': 'fakegrupip.mjs',
    ',globalml': 'globalml.mjs',
    ',grupwaandro': 'grupwaandro.mjs',
    ',historyml': 'historyml.mjs',
    ',igreply': 'igreply.mjs',
    ',iqc4': 'iqc4.mjs',
    ',iqc5': 'iqc5.mjs',
    ',iqcgrup': 'iqcgrup.mjs',
    ',memetesla': 'memetesla.mjs',
    ',nulis2': 'nulis2.mjs',
    ',nulissurat': 'nulissurat.mjs',
    ',postermusic': 'postermusicvid.mjs',
    ',postermusicvid': 'postermusicvid.mjs',
    ',postermusicimg': 'postermusicvid.mjs',
    ',pmvid': 'postermusicvid.mjs',
    ',postermusic2': 'postermusic2.mjs',
    ',postermusic2vid': 'postermusic2.mjs',
    ',postermusic2img': 'postermusic2.mjs',
    ',pm2': 'postermusic2.mjs',
    ',postermusic3': 'postermusic3.mjs',
    ',postermusic3vid': 'postermusic3.mjs',
    ',postermusic4': 'postermusic4.mjs',
    ',postermusic4vid': 'postermusic4.mjs',
    ',postermusic4img': 'postermusic4.mjs',
    ',pm4': 'postermusic4.mjs',
    ',profileig2': 'profileig2.mjs',
    ',profiletiktok': 'profiletiktok.mjs',
    ',profiletiktok2': 'profiletiktok2.mjs',
    ',quote': 'quote.mjs',
    ',quote2': 'quote2.mjs',
    ',quotefoto': 'quotechat.mjs',
    ',telegramprofile': 'telegramprofile.mjs'
};

const VIDEO_POSTER_COMMANDS = new Set([
    ',postermusic',
    ',postermusicvid',
    ',pmvid',
    ',postermusic2',
    ',postermusic2vid',
    ',pm2',
    ',postermusic3vid',
    ',postermusic4',
    ',postermusic4vid',
    ',pm4'
]);

const MEDIA_KEY_TO_BAILEYS_TYPE = {
    imageMessage: 'image',
    stickerMessage: 'sticker',
    documentMessage: 'document',
    videoMessage: 'video'
};

const MIME_BY_EXT = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp'
};

const pluginCache = new Map();
const beforeHandlers = new Set();
const videoCooldowns = new Map();

/**
 * Install an idempotent global fetch wrapper that serves cached u.pone.rs assets locally.
 */
function installLocalAssetFetch() {
    if (globalThis[ASSET_FETCH_SYMBOL] || typeof globalThis.fetch !== 'function') return;
    const originalFetch = globalThis.fetch.bind(globalThis);
    globalThis.fetch = async (input, init) => {
        const rawUrl = typeof input === 'string'
            ? input
            : (input && typeof input.url === 'string' ? input.url : '');
        const match = rawUrl.match(/^https:\/\/u\.pone\.rs\/([A-Za-z0-9._-]+)$/);
        if (match) {
            const safeName = path.basename(match[1]);
            const localPath = path.join(ASSET_DIR, safeName);
            try {
                const buf = await fs.promises.readFile(localPath);
                const ext = path.extname(safeName).toLowerCase();
                return new Response(buf, {
                    status: 200,
                    headers: { 'content-type': MIME_BY_EXT[ext] || 'application/octet-stream' }
                });
            } catch {
                // Fall through to remote fetch if local cache file is missing
            }
        }
        return originalFetch(input, init);
    };
    globalThis[ASSET_FETCH_SYMBOL] = true;
}

/**
 * Lazily import and cache an ESM plugin handler from plugins/maker/.
 */
async function loadPlugin(fileName) {
    if (pluginCache.has(fileName)) return pluginCache.get(fileName);
    installLocalAssetFetch();
    const fullPath = path.join(PLUGIN_DIR, fileName);
    const mod = await import(pathToFileURL(fullPath).href);
    const fn = mod?.default || mod;
    if (typeof fn !== 'function') {
        throw new Error(`Plugin ${fileName} tidak mengekspor fungsi handler default.`);
    }
    if (typeof fn.before === 'function') {
        beforeHandlers.add(fn.before);
    }
    pluginCache.set(fileName, fn);
    return fn;
}

/**
 * Locate the first downloadable media node inside a Baileys message object.
 */
function resolveMediaNode(rawMessage, typeHint) {
    if (!rawMessage || typeof rawMessage !== 'object') return null;
    const candidates = [];
    if (typeHint && MEDIA_KEY_TO_BAILEYS_TYPE[typeHint]) {
        candidates.push(typeHint);
    }
    for (const key of Object.keys(MEDIA_KEY_TO_BAILEYS_TYPE)) {
        if (!candidates.includes(key)) candidates.push(key);
    }
    for (const key of candidates) {
        if (rawMessage[key]) {
            return {
                key,
                node: rawMessage[key],
                baileysType: MEDIA_KEY_TO_BAILEYS_TYPE[key]
            };
        }
    }
    return null;
}

/**
 * Build a Baileys/Alya-compatible (m, extra) context from Shiroko's ctx.
 */
function buildPluginContext(ctx, cmdName, body) {
    const rawOwnMessage = ctx.normalizedMessage || ctx.msg?.message || null;
    const ownMedia = resolveMediaNode(rawOwnMessage, ctx.msgType);
    const ownMsgType = ctx.msgType || (ownMedia?.key || '');

    let quoted = null;
    if (ctx.isQuoted && (ctx.quotedMsg || ctx.quotedStanzaId)) {
        const quotedMedia = resolveMediaNode(ctx.quotedMsg, ctx.quotedType);
        const quotedType = ctx.quotedType || (quotedMedia?.key || '');
        quoted = {
            mtype: quotedType,
            message: ctx.quotedMsg || null,
            msg: quotedMedia?.node || (ctx.quotedMsg && quotedType ? ctx.quotedMsg[quotedType] : {}) || {},
            mimetype: quotedMedia?.node?.mimetype || '',
            text: ctx.quotedText || '',
            caption: quotedMedia?.node?.caption || ctx.quotedText || '',
            sender: ctx.quotedParticipant || ctx.from,
            chat: ctx.from,
            id: ctx.quotedStanzaId || '',
            key: {
                remoteJid: ctx.from,
                id: ctx.quotedStanzaId || ctx.msg?.key?.id || '',
                participant: ctx.quotedParticipant || undefined
            }
        };
        if (quotedMedia && typeof ctx.downloadMediaBaileys === 'function') {
            quoted.download = async () => ctx.downloadMediaBaileys(quotedMedia.node, quotedMedia.baileysType);
        }
    }

    const fullText = ctx.textClean || '';
    const m = {
        key: ctx.msg?.key,
        message: rawOwnMessage,
        mtype: ownMsgType,
        msg: ownMedia?.node || (rawOwnMessage && ownMsgType ? rawOwnMessage[ownMsgType] : {}) || {},
        mimetype: ownMedia?.node?.mimetype || '',
        chat: ctx.from,
        sender: ctx.senderId,
        pushName: ctx.msg?.pushName || 'Sensei',
        text: fullText,
        body: fullText,
        quoted,
        reply: async (t) => ctx.reply(typeof t === 'string' ? t : String(t || ''))
    };
    if (ownMedia && typeof ctx.downloadMediaBaileys === 'function') {
        m.download = async () => ctx.downloadMediaBaileys(ownMedia.node, ownMedia.baileysType);
    }

    const baseSock = ctx.sock || {};
    const adaptedSock = new Proxy(baseSock, {
        get(target, prop, receiver) {
            if (prop === 'sendMessage') {
                return async (jid, content, options) => {
                    const safeOptions = options && options.quoted === m
                        ? { ...options, quoted: ctx.msg }
                        : options;
                    if (content && content.react) {
                        try {
                            if (typeof target.sendMessage === 'function') {
                                return await target.sendMessage(jid, content, safeOptions);
                            }
                        } catch {
                            return null;
                        }
                    }
                    if (typeof target.sendMessage === 'function') {
                        return target.sendMessage(jid, content, safeOptions);
                    }
                    return null;
                };
            }
            if (prop === 'downloadMediaMessage') {
                return async (targetMsg) => {
                    if (typeof targetMsg?.download === 'function') {
                        return targetMsg.download();
                    }
                    throw new Error('Media tidak tersedia atau tidak dapat diunduh.');
                };
            }
            if (prop === 'profilePictureUrl') {
                return async (jid, type) => {
                    if (typeof target.profilePictureUrl === 'function') {
                        return target.profilePictureUrl(jid, type);
                    }
                    return null;
                };
            }
            const value = Reflect.get(target, prop, receiver);
            return typeof value === 'function' ? value.bind(target) : value;
        }
    });

    const trimmedBody = (body || '').trim();
    const extra = {
        sock: adaptedSock,
        conn: adaptedSock,
        usedPrefix: ',',
        command: cmdName,
        text: body || '',
        args: trimmedBody ? trimmedBody.split(/\s+/) : []
    };

    return { m, extra };
}

function isVideoRenderRequest(cmd, body) {
    if (!VIDEO_POSTER_COMMANDS.has(cmd)) return false;
    return !/^(?:foto|img|gambar)(?:\s*(?:\||$))/i.test((body || '').trim());
}

/**
 * Route matching commands into plugins/maker/*.mjs.
 */
async function handle(ctx) {
    const textLower = ctx.textLower || '';
    const cmd = textLower.split(/\s+/)[0];
    const fileName = PLUGIN_COMMANDS[cmd];
    if (!fileName) {
        if (beforeHandlers.size > 0) {
            const { m, extra } = buildPluginContext(ctx, '', ctx.textClean || '');
            for (const beforeFn of beforeHandlers) {
                try {
                    const handled = await beforeFn(m, extra);
                    if (handled) return true;
                } catch (err) {
                    console.error('[MAKER:BEFORE]', err);
                }
            }
        }
        return false;
    }

    const textClean = ctx.textClean || '';
    const firstTokenMatch = textClean.match(/^\S+/);
    const body = firstTokenMatch
        ? textClean.slice(firstTokenMatch[0].length).replace(/^[ \t]+/, '')
        : '';
    const cmdName = cmd.slice(1);

    global.namaBot = global.namaBot || 'Shiroko';

    const executePlugin = async () => {
        const handler = await loadPlugin(fileName);
        const { m, extra } = buildPluginContext(ctx, cmdName, body);
        await handler(m, extra);
    };

    try {
        if (isVideoRenderRequest(cmd, body)) {
            const senderKey = ctx.senderId || ctx.from || 'unknown';
            if (!ctx.isOwner) {
                const lastRun = videoCooldowns.get(senderKey) || 0;
                const remainingMs = VIDEO_COOLDOWN_MS - (Date.now() - lastRun);
                if (remainingMs > 0) {
                    const secs = Math.ceil(remainingMs / 1000);
                    await ctx.reply(`⏳ Tunggu ${secs} detik lagi sebelum membuat poster video berikutnya.`);
                    return true;
                }
                videoCooldowns.set(senderKey, Date.now());
            }
            try {
                await mediaQueue.enqueue(executePlugin, {
                    senderId: senderKey,
                    type: 'maker-video',
                    command: cmd
                });
            } catch (queueErr) {
                await ctx.reply(`⏳ ${queueErr?.message || 'Antrean render video sedang penuh. Coba lagi sebentar.'}`);
            }
            return true;
        }

        await executePlugin();
    } catch (err) {
        await ctx.reply(handleUserError(
            `MAKER:${cmdName.toUpperCase()}`,
            err,
            '❌ Gagal memproses fitur maker. Silakan coba lagi nanti.'
        ));
    }

    return true;
}

module.exports = {
    handle,
    PLUGIN_COMMANDS,
    VIDEO_POSTER_COMMANDS,
    loadPlugin,
    buildPluginContext,
    installLocalAssetFetch
};
