// ==========================================
// MESSAGE HANDLER — Routing Pesan ke Command Modules
// ==========================================
const { downloadMediaMessage, downloadContentFromMessage } = require('@whiskeysockets/baileys');
require('../utils/proto-patch').patchSoundStickerProto();
const { ID_OWNER, COMMAND_PREFIX } = require('../config/constants');
const { getCoreNumber, dbStickerCommands, runWithLimitContext, getJadibotLicense } = require('../config/db');
const {
    cacheMessage,
    getAlbumParentId,
    getMessageFromCache,
    getAlbumMessages,
    getImageMessage,
    saveDeletedMessage,
    getLastDeletedMessage,
    cacheViewOnceMessage,
    getViewOnceFromCache,
    markViewOnceUnavailable,
    isViewOnceUnavailable
} = require('../config/cache');
const state = require('../config/state');
const { extractButtonCommand, isInteractiveEnabled, sendButtonsSafe } = require('../utils/interactive');
const {
    VIEW_ONCE_MEDIA_KEYS,
    resolveOwnerDmJid,
    resolveUserDmJid,
    parseDeliveryTarget,
    sendViewOnceMedia
} = require('../utils/viewonce');

const VIEW_ONCE_WRAPPER_KEYS = [
    'viewOnceMessage',
    'viewOnceMessageV2',
    'viewOnceMessageV2Extension',
    'viewOnceMessageV3',
    'viewOnceMessageV3Extension'
];
const WRAPPER_MESSAGE_KEYS = [
    'ephemeralMessage',
    ...VIEW_ONCE_WRAPPER_KEYS,
    'documentWithCaptionMessage',
    'editedMessage',
    'associatedChildMessage',
    'deviceSentMessage',
    'audioStickerMessage',
    'lottieStickerMessage'
];
const PRIORITY_MESSAGE_KEYS = [
    'interactiveResponseMessage',
    'buttonsResponseMessage',
    'listResponseMessage',
    'templateButtonReplyMessage',
    'imageMessage',
    'videoMessage',
    'ptvMessage',
    'audioMessage',
    'documentMessage',
    'documentWithCaptionMessage',
    'stickerMessage',
    'protocolMessage',
    'extendedTextMessage',
    'conversation'
];
const METADATA_MESSAGE_KEYS = new Set(['messageContextInfo', 'senderKeyDistributionMessage']);
const MEDIA_NODE_KEYS = ['imageMessage', 'videoMessage', 'ptvMessage', 'audioMessage', 'documentMessage', 'stickerMessage'];

function hasNonEmptyBytes(value) {
    if (!value) return false;
    if (Buffer.isBuffer(value) || ArrayBuffer.isView(value)) return value.byteLength > 0;
    if (Array.isArray(value)) return value.length > 0;
    if (typeof value === 'object') return Object.keys(value).length > 0;
    return true;
}

function hasDownloadableMedia(node) {
    return Boolean(node && hasNonEmptyBytes(node.mediaKey) && (node.url || node.directPath));
}

// Buka wrapper pesan WhatsApp agar audio/image dalam ephemeral/view-once tetap terdeteksi.
function unwrapMessage(message) {
    let current = message;
    for (let i = 0; i < 10 && current && typeof current === 'object'; i++) {
        let next = null;
        for (const key of WRAPPER_MESSAGE_KEYS) {
            if (current[key]?.message) {
                next = current[key].message;
                break;
            }
        }
        if (!next) break;
        current = next;
    }
    return current || message;
}

// Deteksi pesan View Once secara rekursif (termasuk yang dibungkus ephemeralMessage,
// ptvMessage, atau media dengan properti viewOnce: true).
function isViewOnceMessage(rawMessage) {
    if (!rawMessage || typeof rawMessage !== 'object') return false;
    let current = rawMessage;
    for (let i = 0; i < 10 && current && typeof current === 'object'; i++) {
        if (VIEW_ONCE_WRAPPER_KEYS.some(key => current[key] !== undefined && current[key] !== null)) {
            return true;
        }
        if (current.ptvMessage) return true;
        for (const mediaKey of VIEW_ONCE_MEDIA_KEYS) {
            if (current[mediaKey]?.viewOnce === true) return true;
        }
        let next = null;
        for (const key of WRAPPER_MESSAGE_KEYS) {
            if (current[key]?.message) {
                next = current[key].message;
                break;
            }
        }
        if (!next) break;
        current = next;
    }
    return false;
}

async function deliverKepo({ sock, targetMode, from, userDmJid, isGroup, deletedMsg, msg, reply }) {
    const targetJid = targetMode === 'dm' ? userDmJid : from;
    const sendOpts = targetMode === 'group' && msg ? { quoted: msg } : {};
    if (targetMode === 'dm' && isGroup) {
        await reply('✅ Nn... Data berhasil diendus. Pesan yang dihapus sedang dikirim ke DM (Japri) kamu secara rahasia... 🤫');
    }

    const unwrapped = unwrapMessage(deletedMsg?.message);
    const textOriginal = unwrapped?.conversation || unwrapped?.extendedTextMessage?.text;
    const senderLabel = deletedMsg?.key?.participant || deletedMsg?.key?.remoteJid || '-';

    try {
        if (textOriginal) {
            await sock.sendMessage(targetJid, {
                text: `👻 *SISTEM GHOST MODE (,kepo)*\n\n*Sumber:* ${isGroup ? 'Grup' : 'Japri'}\n*Pengirim:* ${senderLabel}\n\n*Pesan Asli:*\n${textOriginal}`
            }, sendOpts);
        } else {
            await sock.sendMessage(targetJid, {
                text: `👻 *SISTEM GHOST MODE (,kepo)*\n\n*Sumber:* ${isGroup ? 'Grup' : 'Japri'}\n*Pengirim:* ${senderLabel}\n\nNn... Berikut adalah media yang dihapusnya:`
            }, sendOpts);
            await sock.sendMessage(targetJid, { forward: deletedMsg }, sendOpts);
        }
    } catch (err) {
        console.error('ERROR KEPO:', err);
        await sock.sendMessage(targetJid, {
            text: 'Nn... Gagal meneruskan pesan yang dihapus (mungkin file aslinya sudah tidak tersedia di server WhatsApp).'
        }, sendOpts);
    }
}

function isViewOnceUnavailableStub(msg) {
    if (!msg || typeof msg !== 'object') return false;
    if (msg.key?.isViewOnce === true && !msg.message) return true;
    const params = Array.isArray(msg.messageStubParameters) ? msg.messageStubParameters : [];
    if (params.some(p => /view_once_unavailable/i.test(String(p)))) return true;
    return false;
}

function getPrimaryMessageType(messageObj) {
    if (!messageObj || typeof messageObj !== 'object') return null;
    for (const key of PRIORITY_MESSAGE_KEYS) {
        if (messageObj[key]) return key;
    }
    const keys = Object.keys(messageObj);
    const nonMetaKey = keys.find(key =>
        !METADATA_MESSAGE_KEYS.has(key) &&
        !WRAPPER_MESSAGE_KEYS.includes(key) &&
        messageObj[key] !== undefined &&
        messageObj[key] !== null
    );
    if (nonMetaKey) return nonMetaKey;
    const wrapperKey = WRAPPER_MESSAGE_KEYS.find(key => key in messageObj);
    return wrapperKey || keys[0] || null;
}

function mergeMediaNode(rawNode, cachedNode) {
    if (!rawNode) return cachedNode;
    if (!cachedNode) return rawNode;
    if (!hasDownloadableMedia(rawNode) && hasDownloadableMedia(cachedNode)) {
        return {
            ...rawNode,
            ...cachedNode,
            caption: rawNode.caption || cachedNode.caption,
            mimetype: rawNode.mimetype || cachedNode.mimetype
        };
    }
    const merged = { ...cachedNode };
    for (const [key, val] of Object.entries(rawNode)) {
        if (val !== undefined && val !== null && val !== '' && ((!Buffer.isBuffer(val) && !ArrayBuffer.isView(val)) || val.byteLength > 0)) {
            merged[key] = val;
        }
    }
    return merged;
}

function mergeQuotedMessages(rawQuoted, cachedQuoted) {
    if (!rawQuoted) return cachedQuoted || null;
    if (!cachedQuoted) return rawQuoted;

    const merged = { ...cachedQuoted, ...rawQuoted };
    for (const mediaKey of MEDIA_NODE_KEYS) {
        if (rawQuoted[mediaKey] || cachedQuoted[mediaKey]) {
            merged[mediaKey] = mergeMediaNode(rawQuoted[mediaKey], cachedQuoted[mediaKey]);
        }
    }

    const hasContent = PRIORITY_MESSAGE_KEYS.some(key => Boolean(merged[key]));
    if (hasContent) {
        for (const wrapperKey of WRAPPER_MESSAGE_KEYS) {
            if (merged[wrapperKey] && !merged[wrapperKey].message) {
                delete merged[wrapperKey];
            }
        }
    }
    return merged;
}

// Command modules (urutan penting — AI harus terakhir karena punya catch-all chat)
const alarm = require('../commands/alarm');
const lms = require('../commands/lms');
const supervisi = require('../commands/supervisi');
const topup = require('../commands/topup');
const premium = require('../commands/premium');
const jadibot = require('../commands/jadibot');
const panitia = require('../commands/panitia');
const general = require('../commands/general');
const akademik = require('../commands/akademik');
const downloader = require('../commands/downloader');
const sticker = require('../commands/sticker');
const tools = require('../commands/tools');
const anime = require('../commands/anime');
const media = require('../commands/media');
const aiStyle = require('../commands/ai-style');
const audio = require('../commands/audio');
const islamic = require('../commands/islamic');
const canvas = require('../commands/canvas');
const makerPlugins = require('../commands/maker-plugins');
const lyricsdev = require('../commands/lyricsdev');
const social = require('../commands/social');
const store = require('../commands/store');
const data = require('../commands/data');
const minecraft = require('../commands/minecraft');
const group = require('../commands/group');
const games = require('../commands/games');
const htmlGames = require('../commands/html-games');
const werewolf = require('../commands/werewolf');
const productivity = require('../commands/productivity');
const stalker = require('../commands/stalker');
const profile = require('../commands/profile');
const reminder = require('../commands/reminder');
const xpService = require('../services/xp.service');
const ai = require('../commands/ai');
const memory = require('../services/ai/memory');
const { recordActivity } = require('../services/activity.service');

const processedMessageIds = new Map();
const MESSAGE_DEDUPE_TTL = 5 * 60 * 1000;
const autoStickerCooldowns = new Map();
const autoDlCooldowns = new Map();
const AUTO_DL_URL_REGEX = /https?:\/\/(?:(?:www\.|m\.|vm\.|vt\.)?tiktok\.com|(?:www\.)?instagram\.com\/(?:reel|p|tv|stories)|(?:www\.|m\.)?facebook\.com|fb\.watch|(?:www\.)?(?:x|twitter)\.com|(?:www\.)?capcut\.com|youtu\.be|(?:www\.)?youtube\.com\/(?:watch|shorts)|pin\.it|(?:www\.)?pinterest\.com\/pin)\/[^\s<>"{}|\\^`[\]]+/i;

function damerauLevenshtein(a, b) {
    const al = a.length;
    const bl = b.length;
    if (!al) return bl;
    if (!bl) return al;
    const matrix = Array.from({ length: al + 1 }, () => Array(bl + 1).fill(0));
    for (let i = 0; i <= al; i++) matrix[i][0] = i;
    for (let j = 0; j <= bl; j++) matrix[0][j] = j;
    for (let i = 1; i <= al; i++) {
        for (let j = 1; j <= bl; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            matrix[i][j] = Math.min(
                matrix[i - 1][j] + 1,
                matrix[i][j - 1] + 1,
                matrix[i - 1][j - 1] + cost
            );
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
                matrix[i][j] = Math.min(matrix[i][j], matrix[i - 2][j - 2] + 1);
            }
        }
    }
    return matrix[al][bl];
}

function findDidYouMean(typedCmd, isOwner = false) {
    const raw = String(typedCmd || '').trim().toLowerCase();
    if (!raw.startsWith(',') || raw.length < 3 || !/^,[a-z0-9_-]+$/i.test(raw)) return null;
    const bare = raw.slice(1);
    const catalog = require('../config/command-catalog');
    const { similarity } = require('../utils/similarity');
    const commands = catalog.getAllCommands(Boolean(isOwner));
    const threshold = bare.length <= 5 ? 0.65 : 0.58;

    let best = null;
    for (const item of commands) {
        if (!isOwner && item.tier === 'owner') continue;
        const candidates = [item.cmd, ...(item.aliases || [])];
        for (const cand of candidates) {
            const candLower = String(cand || '').toLowerCase();
            if (!candLower.startsWith(',')) continue;
            if (candLower === raw) return null;
            const candBare = candLower.slice(1);
            const maxLen = Math.max(bare.length, candBare.length) || 1;
            const editScore = 1 - (damerauLevenshtein(bare, candBare) / maxLen);
            const bigramScore = similarity(bare, candBare);
            const score = Math.max(editScore, bigramScore);
            if (score >= threshold && (!best || score > best.score)) {
                best = { cmd: candLower, desc: item.desc, score };
            }
        }
    }
    return best;
}

const WRONG_PREFIX_LABELS = {
    '.': 'titik',
    '!': 'tanda seru',
    '/': 'garis miring',
    '#': 'pagar',
    '$': 'dolar',
    '?': 'tanda tanya',
    '~': 'tilde',
    ';': 'titik koma',
    '>': 'panah',
    '\\': 'backslash'
};
const WRONG_PREFIX_REGEX = /^([.!\/#$?~;>\\])([a-z0-9_-]+)$/i;

// Perintah/alias yang aktif di handler namun tidak semuanya tercantum di command-catalog.
const EXTRA_PUBLIC_COMMANDS = new Set([
    ',menu', ',allmenu', ',fitur', ',kepo', ',snipe',
    ',bantuan', ',clue', ',games', ',kuis', ',menyerah', ',quotesbucin', ',tutupgame',
    ',jadwalsalat', ',salat',
    ',download', ',instagram', ',youtube', ',youtubemp3', ',youtubemp4', ',ytdl', ',yta', ',ytaudio', ',ytv', ',ytvideo',
    ',ccdl', ',fbdl', ',mfdl', ',spdl', ',twdl', ',xdl',
    ',bratgif', ',bratgreen', ',bratvideo', ',mixemoji', ',quotesticker', ',soundsticker',
    ',stickertovideo', ',telegramsticker', ',telestick', ',tgsticker', ',webmtomp4',
    ',setmodelgambar', ',togambar', ',watermark',
    ',catbox', ',readview', ',readvo', ',tmpmail', ',tolink', ',webss',
    ',harian', ',lvl', ',peringkat', ',rank', ',xp',
    ',hapus_tugas', ',ingatkan', ',list_tugas', ',r', ',reminder', ',simpan_tugas', ',todos', ',tugas',
    ',aihumanize', ',carimahasiswa', ',humanizer', ',paraphrase', ',zerogpt',
    ',animeapaini', ',animesearch', ',ba', ',bluearchive-char', ',murid',
    ',antijudi', ',antislot', ',bmkg', ',gempabumi', ',infogempa',
    ',previewgoodbye', ',previewwelcome', ',tesbye',
    ',list_anggota', ',list_tugas_panitia',
    ',stop', ',batal'
]);
const EXTRA_OWNER_COMMANDS = new Set([
    ',statusalarm', ',testsalat', ',testsubuh',
    ',audiosupervisi', ',podcast_supervisi', ',raporsupervisi'
]);
// Alias umum dari bot WhatsApp/Telegram lain agar tetap diarahkan ke perintah Shiroko.
const COMMON_ALIAS_REDIRECTS = {
    help: ',menu',
    start: ',menu',
    cmd: ',menu',
    commands: ',menu',
    listmenu: ',menu',
    sticker: ',stiker',
    stik: ',stiker',
    stkr: ',stiker',
    s: ',stiker'
};

let cachedPublicCommandSet = null;
let cachedOwnerCommandSet = null;

function getKnownCommandSet(isOwner = false) {
    if (isOwner && cachedOwnerCommandSet) return cachedOwnerCommandSet;
    if (!isOwner && cachedPublicCommandSet) return cachedPublicCommandSet;

    const catalog = require('../config/command-catalog');
    const commands = catalog.getAllCommands(Boolean(isOwner));
    const set = new Set(EXTRA_PUBLIC_COMMANDS);
    if (isOwner) {
        for (const cmd of EXTRA_OWNER_COMMANDS) set.add(cmd);
    }
    for (const item of commands) {
        if (!isOwner && item.tier === 'owner') continue;
        if (item.cmd) set.add(String(item.cmd).toLowerCase());
        for (const alias of (item.aliases || [])) {
            set.add(String(alias).toLowerCase());
        }
    }

    if (isOwner) cachedOwnerCommandSet = set;
    else cachedPublicCommandSet = set;
    return set;
}

function detectWrongPrefix(textClean, isOwner = false) {
    const trimmed = String(textClean || '').trim();
    if (!trimmed || trimmed.startsWith(COMMAND_PREFIX)) return null;

    const spaceIdx = trimmed.search(/\s/);
    const firstToken = spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx);
    const restArgs = spaceIdx === -1 ? '' : trimmed.slice(spaceIdx + 1).trim();

    const match = firstToken.match(WRONG_PREFIX_REGEX);
    if (!match) return null;

    const prefix = match[1];
    const bare = match[2].toLowerCase();

    // Hindari false positive pada format WhatsApp, hashtag berantai, /s (sarkasme), dan angka ($2048, #1)
    if (prefix === '~' && trimmed.slice(1).includes('~')) return null;
    if (prefix === '#' && /(?:^|\s)#[a-z0-9_-]+/i.test(restArgs)) return null;
    if (prefix === '/' && bare === 's') return null;
    if (/^\d+$/.test(bare) && !['.', '!', '/'].includes(prefix)) return null;

    // Penjagaan ketat untuk perintah 1 huruf agar tidak mengganggu obrolan biasa
    if (bare.length === 1) {
        if (bare === 's' && !(['.', '!', '#'].includes(prefix) && !restArgs)) return null;
        else if (bare === 'p' && !(['.', '!', '/'].includes(prefix) && !restArgs)) return null;
        else if (bare === 'x' && !(['.', '!', '/'].includes(prefix) && Boolean(restArgs))) return null;
        else if (bare === 'r' && !(['.', '!'].includes(prefix) && Boolean(restArgs))) return null;
        else if (!['s', 'p', 'x', 'r'].includes(bare)) return null;
    }

    // Hindari false positive pada hashtag 2 huruf di tengah kalimat (#me di pantai, #ig keren)
    if (prefix === '#' && bare.length === 2 && restArgs && !/^https?:\/\//i.test(restArgs)) return null;

    const candidateCmd = `${COMMAND_PREFIX}${bare}`;
    const knownCommands = getKnownCommandSet(isOwner);
    let suggestedCmd = null;

    if (knownCommands.has(candidateCmd)) {
        suggestedCmd = candidateCmd;
    } else if (COMMON_ALIAS_REDIRECTS[bare]) {
        suggestedCmd = COMMON_ALIAS_REDIRECTS[bare];
    } else if (bare.length >= 4 && ['.', '!', '/', '#', ';'].includes(prefix)) {
        const fuzzy = findDidYouMean(candidateCmd, isOwner);
        if (fuzzy && fuzzy.score >= 0.78) {
            suggestedCmd = fuzzy.cmd;
        }
    }

    if (!suggestedCmd) return null;

    const suggestedText = restArgs ? `${suggestedCmd} ${restArgs}` : suggestedCmd;
    return {
        prefix,
        prefixLabel: WRONG_PREFIX_LABELS[prefix] || prefix,
        typedCmd: firstToken,
        suggestedCmd,
        suggestedText
    };
}

function formatWrongPrefixNotice(info) {
    if (!info) return '';
    const example = info.suggestedText.length <= 80 ? info.suggestedText : info.suggestedCmd;
    return [
        `⚠️ *Prefix Perintah Menggunakan Koma (${COMMAND_PREFIX})*`,
        '',
        `Nn... Bot ini menggunakan prefix *koma (${COMMAND_PREFIX})*, bukan ${info.prefixLabel} (*${info.prefix}*).`,
        `Coba ketik: *${example}*`,
        '',
        `_Ketik *,menu* untuk melihat daftar perintah._`
    ].join('\n');
}

function wasAlreadyProcessed(messageId) {
    if (!messageId) return false;
    const now = Date.now();
    for (const [id, timestamp] of processedMessageIds) {
        if (now - timestamp > MESSAGE_DEDUPE_TTL) processedMessageIds.delete(id);
    }
    if (processedMessageIds.has(messageId)) return true;
    processedMessageIds.set(messageId, now);
    return false;
}

function createInteractionAckHelper(sock, msg, from) {
    const canAck = Boolean(
        from &&
        msg?.key?.id &&
        !msg.key.fromMe &&
        from !== 'status@broadcast' &&
        !from.endsWith('@broadcast') &&
        !from.endsWith('@newsletter')
    );
    let hasRead = false;
    let readPromise = null;
    let isTyping = false;

    async function ensureRead() {
        if (!canAck || hasRead) return;
        if (readPromise) return readPromise;
        readPromise = (async () => {
            if (typeof sock?.readMessages === 'function') {
                try {
                    await sock.readMessages([msg.key]);
                    hasRead = true;
                } catch (err) {
                    console.warn(`[MESSAGE] Gagal readMessages (${msg.key.id}):`, err?.message || err);
                }
            } else {
                hasRead = true;
            }
            readPromise = null;
        })();
        return readPromise;
    }

    async function startTyping(presence = 'composing') {
        if (!canAck) return;
        await ensureRead();
        if (typeof sock?.sendPresenceUpdate === 'function') {
            try {
                await sock.sendPresenceUpdate(presence, from);
                if (presence === 'composing' || presence === 'recording') {
                    isTyping = true;
                }
            } catch (err) {
                console.warn(`[MESSAGE] Gagal sendPresenceUpdate(${presence}):`, err?.message || err);
            }
        }
    }

    async function stopTyping() {
        if (!canAck || !isTyping) return;
        isTyping = false;
        if (typeof sock?.sendPresenceUpdate === 'function') {
            try {
                await sock.sendPresenceUpdate('paused', from);
            } catch {}
        }
    }

    return {
        ensureRead,
        startTyping,
        stopTyping,
        hasRead: () => hasRead,
        isTyping: () => isTyping
    };
}

function createAckWrappedSocket(sock, from, ack) {
    if (!sock || typeof sock !== 'object') return sock;
    return new Proxy(sock, {
        get(target, prop, receiver) {
            if (prop === 'sendPresenceUpdate') {
                return async (presence, jid, ...rest) => {
                    if (jid === from && (presence === 'composing' || presence === 'recording')) {
                        return ack.startTyping(presence);
                    }
                    if (typeof target.sendPresenceUpdate === 'function') {
                        return target.sendPresenceUpdate(presence, jid, ...rest);
                    }
                };
            }
            if (prop === 'sendMessage') {
                return async (jid, content, ...rest) => {
                    if (jid === from && content && !content.delete && !content.react) {
                        await ack.ensureRead();
                    }
                    if (typeof target.sendMessage === 'function') {
                        return target.sendMessage(jid, content, ...rest);
                    }
                };
            }
            const value = Reflect.get(target, prop, receiver);
            return typeof value === 'function' ? value.bind(target) : value;
        }
    });
}

async function resolveCallTarget(msg, senderId, isGroup, sock) {
    const alternative = isGroup ? msg?.key?.participantAlt : msg?.key?.remoteJidAlt;
    const altStr = String(alternative || '');
    if (altStr && !altStr.includes('@lid') && !altStr.includes('@g.us')) {
        const alternativeNumber = altStr.split('@')[0].split(':')[0].replace(/\D/g, '');
        if (alternativeNumber) return alternativeNumber;
    }

    const rawSender = String(senderId || '');
    if (rawSender && !rawSender.includes('@lid') && !rawSender.includes('@g.us')) {
        const senderNumber = rawSender.split('@')[0].split(':')[0].replace(/\D/g, '');
        if (senderNumber) return senderNumber;
    }

    if (!rawSender.includes('@lid') || !sock?.signalRepository?.lidMapping?.getPNForLID) {
        return null;
    }
    try {
        const phoneJid = await sock.signalRepository.lidMapping.getPNForLID(rawSender);
        return phoneJid ? String(phoneJid).split('@')[0].split(':')[0].replace(/\D/g, '') || null : null;
    } catch (error) {
        console.warn(`[CALL] Gagal resolve LID ${rawSender}: ${error.message}`);
        return null;
    }
}

function registerMessageHandler(sock, jadibotOption = false) {
    const isJadibot = typeof jadibotOption === 'object' && jadibotOption !== null
        ? Boolean(jadibotOption.isJadibot ?? true)
        : Boolean(jadibotOption);
    const configuredJadibotKey = typeof jadibotOption === 'object' && jadibotOption !== null
        ? String(jadibotOption.jadibotKey || jadibotOption.sessionName || '')
        : '';
    const configuredBotNumber = typeof jadibotOption === 'object' && jadibotOption !== null
        ? String(jadibotOption.botNumber || '').replace(/[^0-9]/g, '')
        : '';

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
        // Cache semua pesan dalam batch terlebih dahulu (termasuk event append/history).
        // Penting agar pesan View Once atau album tetap memiliki mediaKey utuh saat di-reply.
        for (const batchMessage of (messages || [])) {
            const batchChat = batchMessage?.key?.remoteJid || '';
            const batchId = batchMessage?.key?.id || '';
            const batchIsGroup = batchChat.endsWith('@g.us');
            if (isViewOnceUnavailableStub(batchMessage) && batchId) {
                markViewOnceUnavailable(batchId);
                console.log(`[VO] chat=${batchChat} id=${batchId} isGroup=${batchIsGroup} hasMedia=false unavailable=true`);
                continue;
            }
            if (batchMessage?.message && batchChat) {
                cacheMessage(batchChat, batchMessage);
                if (isViewOnceMessage(batchMessage.message)) {
                    const unwrappedVo = unwrapMessage(batchMessage.message);
                    const voType = getPrimaryMessageType(unwrappedVo);
                    if (VIEW_ONCE_MEDIA_KEYS.includes(voType)) {
                        const voNode = unwrappedVo?.[voType];
                        const hasMedia = hasDownloadableMedia(voNode);
                        console.log(`[VO] chat=${batchChat} id=${batchId} isGroup=${batchIsGroup} type=${voType} hasMedia=${hasMedia} unavailable=${!hasMedia}`);
                        if (hasMedia) {
                            cacheViewOnceMessage(batchMessage, voType, voNode);
                        } else if (batchId) {
                            markViewOnceUnavailable(batchId);
                        }
                    } else if (batchId) {
                        console.log(`[VO] chat=${batchChat} id=${batchId} isGroup=${batchIsGroup} type=${voType || 'unknown'} hasMedia=false unavailable=true`);
                        markViewOnceUnavailable(batchId);
                    }
                }
            }
        }

        if (type !== 'notify') return;

        async function processMessage(msg) {
        if (!msg || !msg.message) return;
        if (msg.key.fromMe) return;
        if (wasAlreadyProcessed(msg.key.id)) {
            console.log(`[MESSAGE] diabaikan: duplikat message ID ${msg.key.id}`);
            return;
        }

        const from = msg.key.remoteJid;
        const isGroup = from.endsWith('@g.us');

        // Sub-bot (Jadibot) khusus untuk penggunaan Personal (PM/Japri), abaikan chat grup
        if (isJadibot && isGroup) return;

        const runtimeBotNumber = String(sock?.user?.id || '').split(':')[0].split('@')[0].replace(/[^0-9]/g, '') || configuredBotNumber;
        const jadibotKey = isJadibot ? (configuredJadibotKey || getCoreNumber(runtimeBotNumber)) : '';
        if (isJadibot && jadibotKey) {
            const jadibotLicense = getJadibotLicense(jadibotKey);
            const jadibotKeyCore = getCoreNumber(jadibotKey);
            const jadibotOwnedByGlobalOwner = ID_OWNER.some(owner => getCoreNumber(owner) === jadibotKeyCore);
            if (jadibotLicense && !jadibotLicense.isActive && !jadibotOwnedByGlobalOwner) {
                console.log(`[JADIBOT] Lisensi untuk sesi ${jadibotKey} sudah kedaluwarsa. Pesan diabaikan.`);
                return;
            }
        }

        const senderId = isGroup ? msg.key.participant : from;
        recordActivity({ platform: 'whatsapp', type: 'message', message: `Pesan WhatsApp dari ${msg.pushName || senderId || 'pengguna'}.` });

        const callTarget = await resolveCallTarget(msg, senderId, isGroup, sock);

        const isViewOnceOriginal = isViewOnceMessage(msg.message);
        const normalizedMessage = unwrapMessage(msg.message);
        const unwrapQuotedMessage = (message) => unwrapMessage(message);
        const msgType = getPrimaryMessageType(normalizedMessage);

        // LOGIKA CACHE & GHOST MODE (REVOKE)
        if (msgType === 'protocolMessage') {
            const protoMsg = normalizedMessage.protocolMessage;
            if (protoMsg && (protoMsg.type === 14 || protoMsg.type === 'REVOKE') && protoMsg.key?.id) {
                saveDeletedMessage(from, protoMsg.key.id);
            }
        }

        // Ekstrak teks dari berbagai tipe pesan (termasuk balasan tombol interaktif & sticker cmd)
        let textClean = '';
        if (normalizedMessage.conversation) textClean = normalizedMessage.conversation;
        else if (normalizedMessage.extendedTextMessage) textClean = normalizedMessage.extendedTextMessage.text;
        else if (normalizedMessage.imageMessage) textClean = normalizedMessage.imageMessage.caption || '';
        else if (normalizedMessage.videoMessage) textClean = normalizedMessage.videoMessage.caption || '';
        else if (normalizedMessage.ptvMessage) textClean = normalizedMessage.ptvMessage.caption || '';
        else if (normalizedMessage.documentMessage) textClean = normalizedMessage.documentMessage.caption || '';
        else if (normalizedMessage.documentWithCaptionMessage) textClean = normalizedMessage.documentWithCaptionMessage.message?.documentMessage?.caption || '';
        else textClean = extractButtonCommand(normalizedMessage);

        if (!textClean && msgType === 'stickerMessage' && normalizedMessage.stickerMessage?.fileSha256) {
            const rawSha = normalizedMessage.stickerMessage.fileSha256;
            const sha = Buffer.isBuffer(rawSha) ? rawSha.toString('base64') : Buffer.from(rawSha).toString('base64');
            if (sha && dbStickerCommands[sha]?.command) {
                textClean = dbStickerCommands[sha].command;
            }
        }

        textClean = String(textClean || '').trim();
        const textLower = textClean.toLowerCase();

        // Identifikasi pesan yang di-reply (quoted)
        const contextInfo = normalizedMessage?.extendedTextMessage?.contextInfo ||
            normalizedMessage?.imageMessage?.contextInfo ||
            normalizedMessage?.videoMessage?.contextInfo ||
            normalizedMessage?.ptvMessage?.contextInfo ||
            normalizedMessage?.audioMessage?.contextInfo ||
            normalizedMessage?.documentMessage?.contextInfo ||
            normalizedMessage?.documentWithCaptionMessage?.message?.documentMessage?.contextInfo || null;
        const rawQuotedMsg = contextInfo?.quotedMessage ? unwrapQuotedMessage(contextInfo.quotedMessage) : null;
        const repliedOriginal = contextInfo?.stanzaId
            ? (getViewOnceFromCache(contextInfo.stanzaId, [from, msg.key?.remoteJidAlt]) || getMessageFromCache(from, contextInfo.stanzaId))
            : null;
        const cachedQuotedMsg = repliedOriginal?.message ? unwrapQuotedMessage(repliedOriginal.message) : null;
        const quotedMsg = mergeQuotedMessages(rawQuotedMsg, cachedQuotedMsg);
        const isQuoted = Boolean(contextInfo?.quotedMessage || quotedMsg);
        const quotedType = quotedMsg ? getPrimaryMessageType(quotedMsg) : null;
        const quotedViewOnceUnavailable = Boolean(contextInfo?.stanzaId && isViewOnceUnavailable(contextInfo.stanzaId));

        const albumParentId = getAlbumParentId(msg) || getAlbumParentId(quotedMsg) ||
            getAlbumParentId(repliedOriginal) || null;
        const albumMessages = albumParentId ? getAlbumMessages(from, albumParentId) : [];

        let quotedText = '';
        if (quotedMsg) {
            if (quotedMsg.conversation) quotedText = quotedMsg.conversation;
            else if (quotedMsg.extendedTextMessage) quotedText = quotedMsg.extendedTextMessage.text || '';
            else if (quotedMsg.imageMessage) quotedText = quotedMsg.imageMessage.caption || '';
            else if (quotedMsg.videoMessage) quotedText = quotedMsg.videoMessage.caption || '';
            else if (quotedMsg.ptvMessage) quotedText = quotedMsg.ptvMessage.caption || '';
            else if (quotedMsg.documentMessage) quotedText = quotedMsg.documentMessage.caption || '';
            else if (quotedMsg.documentWithCaptionMessage) quotedText = quotedMsg.documentWithCaptionMessage.message?.documentMessage?.caption || '';
        }
        const quotedTextLower = quotedText.toLowerCase();
        const mentionedJid = contextInfo?.mentionedJid || [];

        // Cek status Owner
        const coreSender = getCoreNumber(senderId);
        const isOwner = ID_OWNER.some(owner => getCoreNumber(owner) === coreSender);

        // Helper function: download media dari Baileys
        async function downloadMediaBaileys(messageObj, type) {
            const mediaKeyName = `${type}Message`;
            const mediaMessage = messageObj?.message ? unwrapMessage(messageObj.message) : messageObj;
            let mediaNode = mediaMessage?.[mediaKeyName]
                || (type === 'video' ? mediaMessage?.ptvMessage : null)
                || (mediaMessage && typeof mediaMessage === 'object' && !mediaMessage.conversation && !mediaMessage.extendedTextMessage ? mediaMessage : null);

            const isQuotedMedia = messageObj === quotedMsg ||
                messageObj === rawQuotedMsg ||
                (quotedMsg && (messageObj === quotedMsg?.[mediaKeyName] || (type === 'video' && messageObj === quotedMsg?.ptvMessage))) ||
                (rawQuotedMsg && (messageObj === rawQuotedMsg?.[mediaKeyName] || (type === 'video' && messageObj === rawQuotedMsg?.ptvMessage)));

            if (isQuotedMedia && !hasDownloadableMedia(mediaNode) && cachedQuotedMsg) {
                const cachedNode = cachedQuotedMsg?.[mediaKeyName] || (type === 'video' ? cachedQuotedMsg?.ptvMessage : null);
                if (hasDownloadableMedia(cachedNode)) {
                    mediaNode = mergeMediaNode(mediaNode, cachedNode);
                }
            }

            // Pesan media lama/tidak lengkap bisa kehilangan mediaKey sehingga Baileys
            // melempar "Cannot derive from empty media key". Tolak lebih awal agar
            // stack trace panjang tidak membanjiri log.
            if (!hasDownloadableMedia(mediaNode)) {
                throw new Error(`Media ${type} tidak lengkap atau sudah kedaluwarsa di server WhatsApp.`);
            }

            const normalizedMediaNode = {
                ...mediaNode,
                url: mediaNode.url || (mediaNode.directPath
                    ? `https://mmg.whatsapp.net${mediaNode.directPath.startsWith('/') ? '' : '/'}${mediaNode.directPath}`
                    : undefined)
            };
            const payload = { [mediaKeyName]: normalizedMediaNode };
            const sourceMessage = isQuotedMedia ? {
                ...(repliedOriginal || msg),
                key: repliedOriginal?.key || {
                    ...msg.key,
                    remoteJid: contextInfo?.remoteJid || msg.key.remoteJid,
                    participant: contextInfo?.participant || msg.key.participant,
                    id: contextInfo?.stanzaId || msg.key.id
                },
                message: payload
            } : (messageObj?.key ? { ...messageObj, message: payload } : { ...msg, message: payload });

            try {
                const reuploadOpts = sock && typeof sock.updateMediaMessage === 'function'
                    ? { logger: sock.logger, reuploadRequest: sock.updateMediaMessage }
                    : undefined;
                return await downloadMediaMessage(sourceMessage, 'buffer', {}, reuploadOpts);
            } catch (primaryErr) {
                const stream = await downloadContentFromMessage(normalizedMediaNode, type);
                const chunks = [];
                for await (const chunk of stream) {
                    chunks.push(chunk);
                }
                const buffer = Buffer.concat(chunks);
                if (!buffer.length) throw primaryErr;
                return buffer;
            }
        }

        // Helper function: auto-read + reply ke pesan
        const ack = createInteractionAckHelper(sock, msg, from);
        const ctxSock = createAckWrappedSocket(sock, from, ack);
        const requestGeneration = memory.generation(senderId);
        const replyNow = async (teks) => {
            await ack.ensureRead();
            await sock.sendMessage(from, { text: teks }, { quoted: msg });
        };
        const reply = async (teks) => {
            if (!memory.isCurrent(senderId, requestGeneration)) {
                console.log(`[MESSAGE] balasan dibuang: sesi ${senderId} sudah direset`);
                return;
            }
            return replyNow(teks);
        };

        // Objek konteks yang dikirim ke semua handler
        const ctx = {
            sock: ctxSock, msg, normalizedMessage, from, senderId, callTarget, isOwner, isGroup,
            isJadibot, jadibotKey, jadibotBotNumber: runtimeBotNumber,
            text: textClean, textClean, textLower, msgType,
            isQuoted, quotedMsg, quotedType, quotedText, quotedTextLower, quotedViewOnceUnavailable,
            quotedStanzaId: contextInfo?.stanzaId || null,
             quotedParticipant: contextInfo?.participant || repliedOriginal?.key?.participant || null,
             mentionedJid, albumMessages, albumParentId, requestGeneration,
             getImageMessage,
             getAlbumMessagesForMessage: parentId => getAlbumMessages(from, parentId),
             reply, replyNow, isRequestCurrent: () => memory.isCurrent(senderId, requestGeneration), downloadMediaBaileys,
             markMessageRead: ack.ensureRead,
             startTyping: ack.startTyping,
             stopTyping: ack.stopTyping
        };

        // Anggota album dikirim sebagai event terpisah tanpa caption. Jangan
        // biarkan event lanjutan jatuh ke handler AI ketika album sedang dicetak.
        if (albumParentId && state.albumStikerProcessing?.[albumParentId] && !textClean) return;

        // AFK: auto-back saat chat biasa dan notifikasi mention/reply.
        if (isGroup) {
            const afkService = require('../services/afk.service');
            if (!textClean.startsWith(',')) {
                const ownAfk = afkService.get(from, senderId);
                if (ownAfk) {
                    afkService.clear(from, senderId);
                    await sock.sendMessage(from, {
                        text: `Selamat datang kembali @${senderId.split('@')[0]}!\nStatus AFK kamu sudah dinonaktifkan otomatis setelah mengirim pesan.`,
                        mentions: [senderId]
                    }, { quoted: msg });
                }
            }
            const targets = new Set(mentionedJid);
            if (contextInfo?.participant) targets.add(contextInfo.participant);
            for (const target of targets) {
                const afk = afkService.get(from, target);
                if (afk && afkService.canNotify(`${from}:${senderId}:${target}`)) {
                    await sock.sendMessage(from, { text: `Nn... @${target.split('@')[0]} sedang AFK: *${afk.reason}* (${afkService.formatDuration(afk.since)}).`, mentions: [target] }, { quoted: msg });
                }
            }
        }

        // Moderasi grup (mute, slowmode, antivirtex, antitagsw, antisticker, antispam, antitoxic, antijudol, antilink, antiviewonce)
        if (isGroup) {
            const groupService = require('../services/group.service');
            const settings = groupService.getSettings(from);
            const senderIsAdmin = isOwner || await groupService.isAdmin(sock, from, senderId).catch(() => false);

            // Spy RVO diam-diam ke DM Owner (menggunakan raw sock tanpa ack/typing di grup)
            if (isGroup && !isJadibot && isViewOnceOriginal && settings.spyrvo && VIEW_ONCE_MEDIA_KEYS.includes(msgType)) {
                try {
                    const ownerJid = resolveOwnerDmJid();
                    if (ownerJid) {
                        const meta = await groupService.getMetadata(sock, from).catch(() => null);
                        const groupName = meta?.subject || from;
                        const mediaNode = normalizedMessage[msgType];
                        const senderNum = String(senderId || '').split('@')[0].split(':')[0];
                        const cap = `🕵️ *SPY RVO*\n*Grup:* ${groupName}\n*Pengirim:* @${senderNum} (${msg.pushName || '-'})\n*Caption Asli:* ${mediaNode?.caption || '-'}`;
                        await sendViewOnceMedia({
                            sock,
                            targetJid: ownerJid,
                            mediaType: msgType,
                            mediaNode,
                            caption: cap,
                            headerText: cap,
                            mentions: [senderId],
                            downloadMediaBaileys
                        });
                    }
                } catch (err) {
                    console.error('[SPYRVO] Error:', err?.message || err);
                }
            }

            // Auto-buka View Once ke grup jika antiviewonce diaktifkan
            if (isViewOnceOriginal && settings.antiviewonce && VIEW_ONCE_MEDIA_KEYS.includes(msgType)) {
                try {
                    const mediaNode = normalizedMessage[msgType];
                    const cap = `👁️ *ANTI VIEW ONCE*\nDari: @${String(senderId || '').split('@')[0]}\nCaption: ${mediaNode?.caption || '-'}`;
                    await sendViewOnceMedia({
                        sock: ctxSock,
                        targetJid: from,
                        mediaType: msgType,
                        mediaNode,
                        caption: cap,
                        headerText: cap,
                        mentions: [senderId],
                        quoted: msg,
                        downloadMediaBaileys
                    });
                } catch (err) {
                    console.error('[ANTIVIEWONCE] Error:', err?.message || err);
                }
            }

            if (!senderIsAdmin) {
                if (groupService.isMuted(from, senderId)) {
                    if (await groupService.isBotAdmin(sock, from).catch(() => false)) await sock.sendMessage(from, { delete: msg.key }).catch(() => {});
                    return;
                }
                if (settings.slowmodeSeconds > 0) {
                    const slow = groupService.checkSlowmode(from, senderId, settings.slowmodeSeconds);
                    if (slow.limited) {
                        if (await groupService.isBotAdmin(sock, from).catch(() => false)) await sock.sendMessage(from, { delete: msg.key }).catch(() => {});
                        return;
                    }
                }
                if (settings.antivirtex && textClean && groupService.isVirtex(textClean)) {
                    if (await groupService.isBotAdmin(sock, from).catch(() => false)) await sock.sendMessage(from, { delete: msg.key }).catch(() => {});
                    await reply('🛡️ Pesan terdeteksi sebagai Virtex/spam karakter panjang dan telah dihapus.');
                    return;
                }
                if (settings.antitagsw && (normalizedMessage.groupStatusMentionMessage || msg.message?.groupStatusMentionMessage)) {
                    if (await groupService.isBotAdmin(sock, from).catch(() => false)) await sock.sendMessage(from, { delete: msg.key }).catch(() => {});
                    await reply('🛡️ Mention status ke grup (TagSW) dilarang di grup ini.');
                    return;
                }
                if (settings.antisticker && msgType === 'stickerMessage' && !textClean) {
                    if (await groupService.isBotAdmin(sock, from).catch(() => false)) await sock.sendMessage(from, { delete: msg.key }).catch(() => {});
                    return;
                }
            }

            if (textClean && !textClean.startsWith(',') && !senderIsAdmin) {
                if (settings.spamEnabled) {
                    const fingerprint = textClean.toLowerCase().replace(/\s+/g, ' ').trim();
                    const spam = groupService.recordSpam(from, senderId, fingerprint, settings);
                    if (spam.triggered) {
                        if (await groupService.isBotAdmin(sock, from).catch(() => false)) await sock.sendMessage(from, { delete: msg.key });
                        if (settings.spamAction === 'warn' || settings.spamAction === 'kick') {
                            const warning = groupService.addWarning(from, senderId, 'Antispam: terlalu banyak pesan berulang.', sock.user?.id);
                            if (settings.spamAction === 'kick' && settings.autokickWarn && warning.count >= (settings.warnLimit || 3) && await groupService.isBotAdmin(sock, from).catch(() => false)) {
                                await sock.groupParticipantsUpdate(from, [senderId], 'remove').catch(() => {});
                                groupService.resetWarnings(from, senderId);
                            }
                        }
                        await reply('Nn... Aktivitas spam terdeteksi. Kurangi frekuensi pesan.');
                        groupService.clearSpam(from, senderId);
                        return;
                    }
                }
                if (settings.antitoxic && groupService.hasToxicWord(textClean, from)) {
                    if (await groupService.isBotAdmin(sock, from).catch(() => false)) {
                        await sock.sendMessage(from, { delete: msg.key }).catch(() => {});
                    }
                    const warning = groupService.addWarning(from, senderId, 'Antitoxic: penggunaan kata terlarang.', sock.user?.id);
                    if (settings.autokickWarn && warning.count >= (settings.warnLimit || 3) && await groupService.isBotAdmin(sock, from).catch(() => false)) {
                        await sock.groupParticipantsUpdate(from, [senderId], 'remove').catch(() => {});
                        groupService.resetWarnings(from, senderId);
                    }
                    await sock.sendMessage(from, { text: `🛡️ @${senderId.split('@')[0]} jaga ketikan di grup ini! (Warn ${warning.count}/${settings.warnLimit || 3})`, mentions: [senderId] }, { quoted: msg });
                    return;
                }
                if (settings.antijudol && groupService.isJudol(textClean)) {
                    if (await groupService.isBotAdmin(sock, from).catch(() => false)) {
                        await sock.sendMessage(from, { delete: msg.key });
                        const warning = groupService.addWarning(from, senderId, 'Antijudol: Pesan mengandung promosi judi online/phishing.', sock.user?.id);
                        if (settings.autokickWarn && warning.count >= (settings.warnLimit || 3)) {
                            await sock.groupParticipantsUpdate(from, [senderId], 'remove').catch(() => {});
                            groupService.resetWarnings(from, senderId);
                        }
                        await reply(`Nn... @${senderId.split('@')[0]} dilarang membagikan konten judi online atau promosi slot di grup ini.`);
                        return;
                    }
                }
                if (settings.antilink && groupService.hasLink(textClean) && !groupService.isWhitelistedLink(textClean, from)) {
                    if (await groupService.isBotAdmin(sock, from).catch(() => false)) {
                        await sock.sendMessage(from, { delete: msg.key });
                        await reply('Nn... Link tidak diizinkan di grup ini.');
                        return;
                    }
                }
            }
        }

        // ==========================================
        // AUTO-STICKER GRUP (OPT-IN)
        // ==========================================
        if (isGroup && !textClean && (msgType === 'imageMessage' || msgType === 'videoMessage')) {
            try {
                const groupService = require('../services/group.service');
                const settings = groupService.getSettings(from);
                const videoSec = Number(normalizedMessage.videoMessage?.seconds || 0);
                if (settings.autosticker && (msgType === 'imageMessage' || (videoSec > 0 && videoSec <= 10))) {
                    const cdKey = `${from}:${senderId}`;
                    const lastAt = autoStickerCooldowns.get(cdKey) || 0;
                    if (Date.now() - lastAt >= 5000) {
                        autoStickerCooldowns.set(cdKey, Date.now());
                        const stickerUtils = require('../utils/sticker');
                        if (msgType === 'imageMessage') {
                            const buf = await downloadMediaBaileys(normalizedMessage.imageMessage, 'image');
                            const webp = await stickerUtils.imageToStickerBuffer(buf, { packName: 'Auto Sticker', authorName: 'Bot Shiroko' });
                            await sock.sendMessage(from, { sticker: webp }, { quoted: msg });
                            return;
                        } else if (typeof stickerUtils.videoToStickerBuffer === 'function') {
                            const buf = await downloadMediaBaileys(normalizedMessage.videoMessage, 'video');
                            const webp = await stickerUtils.videoToStickerBuffer(buf, { packName: 'Auto Sticker', authorName: 'Bot Shiroko' });
                            await sock.sendMessage(from, { sticker: webp }, { quoted: msg });
                            return;
                        }
                    }
                }
            } catch (err) {
                console.warn('[AUTO-STICKER] Gagal konversi otomatis:', err.message);
            }
        }

        // ==========================================
        // HANDLER KHUSUS GHOST MODE (,kepo) — Khusus VIP Premium
        // ==========================================
        const kepoSessionKey = `${from}:${senderId}`;
        const pendingKepo = state.sesiKepo?.[kepoSessionKey];
        if (pendingKepo) {
            if (Date.now() > pendingKepo.expiresAt) {
                if (pendingKepo.timer) clearTimeout(pendingKepo.timer);
                delete state.sesiKepo[kepoSessionKey];
            } else {
                const choice = parseDeliveryTarget(textClean);
                if (choice === 'cancel') {
                    if (pendingKepo.timer) clearTimeout(pendingKepo.timer);
                    delete state.sesiKepo[kepoSessionKey];
                    await reply('Nn... Permintaan *,kepo* dibatalkan.');
                    return;
                }
                if (choice === 'group' || choice === 'dm') {
                    if (pendingKepo.timer) clearTimeout(pendingKepo.timer);
                    delete state.sesiKepo[kepoSessionKey];
                    try {
                        await ack.startTyping('composing');
                        await deliverKepo({
                            sock,
                            targetMode: choice,
                            from: pendingKepo.from,
                            userDmJid: pendingKepo.userDmJid,
                            isGroup: pendingKepo.isGroup,
                            deletedMsg: pendingKepo.deletedMsg,
                            msg: pendingKepo.msg,
                            reply
                        });
                    } finally {
                        await ack.stopTyping();
                    }
                    return;
                }
            }
        }

        const kepoCmd = textLower.split(/\s+/)[0];
        if (kepoCmd === ',kepo' || kepoCmd === ',snipe') {
            try {
                await ack.startTyping('composing');
                const AIProvider = require('../services/ai/AIProvider');
                const premiumIdentity = callTarget ? `${callTarget}@s.whatsapp.net` : null;
                const isPremium = AIProvider.hasActivePremium(senderId, premiumIdentity);

                if (!isPremium && !isOwner) {
                    await reply('❌ Nn... Fitur *,kepo* (Ghost Mode) dikunci secara eksklusif untuk pengguna VIP Premium.\n\nKetik *,premium* untuk berlangganan.');
                    return;
                }

                const deletedMsg = getLastDeletedMessage(from);
                if (!deletedMsg) {
                    await reply('Nn... Tidak ada jejak pesan yang dihapus baru-baru ini di markas ini.');
                    return;
                }

                const userDmJid = resolveUserDmJid(senderId, callTarget);
                const explicitTarget = parseDeliveryTarget(textLower.split(/\s+/)[1]);

                if (isGroup && (!explicitTarget || explicitTarget === 'cancel')) {
                    if (state.sesiKepo[kepoSessionKey]?.timer) {
                        clearTimeout(state.sesiKepo[kepoSessionKey].timer);
                    }
                    const timer = setTimeout(() => {
                        delete state.sesiKepo[kepoSessionKey];
                    }, 60000);
                    if (typeof timer.unref === 'function') timer.unref();

                    state.sesiKepo[kepoSessionKey] = {
                        from,
                        userDmJid,
                        isGroup,
                        deletedMsg,
                        msg,
                        expiresAt: Date.now() + 60000,
                        timer
                    };

                    const promptText = [
                        '👻 *Pilih Tujuan Kirim Ghost Mode (,kepo)*',
                        '',
                        '1. *Grup ini* — balas `1` atau `grup`',
                        '2. *DM pribadi kamu* — balas `2` atau `dm`',
                        '0. *Batal* — balas `batal`',
                        '',
                        '_Tips cepat: langsung ketik `,kepo grup` atau `,kepo dm`._'
                    ].join('\n');

                    if (isInteractiveEnabled() && typeof sock?.sendMessage === 'function') {
                        await sendButtonsSafe(sock, from, {
                            title: '👻 Pilih Tujuan Ghost Mode',
                            text: 'Mau kirim pesan terhapus di grup ini atau ke DM pribadimu?',
                            footer: 'Berlaku 60 detik • atau pakai ,kepo grup / ,kepo dm',
                            buttons: [
                                { id: 'kepo_pick_group', text: '1. Kirim di Grup Ini' },
                                { id: 'kepo_pick_dm', text: '2. Kirim ke DM Sendiri' },
                                { id: 'kepo_pick_cancel', text: 'Batal' }
                            ],
                            quoted: msg,
                            fallbackText: promptText
                        });
                    } else {
                        await reply(promptText);
                    }
                    return;
                }

                const targetMode = isGroup ? explicitTarget : 'dm';
                await deliverKepo({
                    sock,
                    targetMode,
                    from,
                    userDmJid,
                    isGroup,
                    deletedMsg,
                    msg,
                    reply
                });
            } finally {
                await ack.stopTyping();
            }
            return;
        }

        // Skip jika tidak ada teks dan bukan media yang bisa diproses
        if (!textClean && msgType !== 'imageMessage' && msgType !== 'audioMessage' &&
            msgType !== 'stickerMessage' && msgType !== 'documentMessage' &&
            msgType !== 'documentWithCaptionMessage') return;

        // INCREMENT STATS
        const { incrementStat } = require('../config/database');
        incrementStat('totalChat');
        if (textClean.startsWith(',')) {
            incrementStat('commands');
        }

        // Berikan XP obrolan & catat statistik chat grup
        if (textClean) {
            try {
                xpService.addChatXp(senderId, msg.pushName);
            } catch (xpErr) {
                console.error('[XP] Gagal menambah chat XP:', xpErr.message);
            }
            if (isGroup) {
                try {
                    require('../services/group.service').recordChatActivity(from, senderId, msg.pushName);
                } catch {}
            }
        }

        // Emit status ke Web Dashboard (via Socket.IO) jika aktif
        if (global.io) {
            global.io.emit('bot_status', { isTyping: true, user: msg.pushName || 'Seseorang' });
        }

        const limitContext = isJadibot ? {
            isJadibot: true,
            jadibotKey,
            botNumber: runtimeBotNumber,
            senderId,
            callTarget,
            deductions: []
        } : null;

        await runWithLimitContext(limitContext, async () => {
        try {
            // Pastikan pesan user di-read terlebih dahulu sebelum mulai mengetik / memproses
            const isDirectInteraction = !isGroup || textClean.startsWith(',');
            if (isDirectInteraction) {
                await ack.startTyping('composing');
            }

            // Routing ke command modules — urutan sesuai arsitektur asli
            // Session handlers dicek di dalam masing-masing module
            if (await alarm.handle(ctx)) return;
            if (await reminder.handle(ctx)) return;
            if (await supervisi.handle(ctx)) return;
            if (await lms.handle(ctx)) return;
            if (await jadibot.handle(ctx)) return;
            if (await premium.handle(ctx)) return;
            if (await topup.handle(ctx)) return;
            if (await panitia.handle(ctx)) return;
            if (await group.handle(ctx)) return;
            if (await productivity.handle(ctx)) return;
            if (await profile.handle(ctx)) return;
            if (await werewolf.handle(ctx)) return;
            if (await htmlGames.handle(ctx)) return;
            if (await games.handle(ctx)) return;
            if (await general.handle(ctx)) return;
            if (await akademik.handle(ctx)) return;
            if (await downloader.handle(ctx)) return;
            if (await sticker.handle(ctx)) return;
            if (await audio.handle(ctx)) return;
            if (await tools.handle(ctx)) return;
            if (await stalker.handle(ctx)) return;
            if (await islamic.handle(ctx)) return;
            if (await canvas.handle(ctx)) return;
            if (await makerPlugins.handle(ctx)) return;
            if (await lyricsdev.handle(ctx)) return;
            if (await anime.handle(ctx)) return;
            if (await aiStyle.handle(ctx)) return;
            if (await media.handle(ctx)) return;
            if (await store.handle(ctx)) return;
            if (await data.handle(ctx)) return;
            if (await minecraft.handle(ctx)) return;
            if (await social.handle(ctx)) return;
            if (isGroup && textClean && !textLower.startsWith(',')) {
                const groupService = require('../services/group.service');
                const settings = groupService.getSettings(from);
                if (settings.autodl) {
                    const urlMatch = textClean.match(AUTO_DL_URL_REGEX);
                    if (urlMatch) {
                        const lastDl = autoDlCooldowns.get(from) || 0;
                        if (Date.now() - lastDl >= 8000) {
                            autoDlCooldowns.set(from, Date.now());
                            await ack.startTyping('composing');
                            const dlText = `,dl ${urlMatch[0]}`;
                            await downloader.handle({
                                ...ctx,
                                text: dlText,
                                textClean: dlText,
                                textLower: dlText.toLowerCase()
                            });
                            return;
                        }
                    }
                }
                const customReply = groupService.matchCustomReply(from, textClean);
                if (customReply) { await reply(customReply); return; }
            }
            if (textClean.startsWith(',')) {
                const typedCmd = textClean.split(/\s+/)[0].toLowerCase();
                const suggestion = findDidYouMean(typedCmd, isOwner);
                if (suggestion) {
                    await reply(`Nn... Perintah *${typedCmd}* tidak dikenal.\nMaksud Sensei *${suggestion.cmd}* (${suggestion.desc})?\nKetik *,carifitur <kata>* untuk mencari perintah lain.`);
                    return;
                }
            } else if (textClean) {
                const wrongPrefix = detectWrongPrefix(textClean, isOwner);
                if (wrongPrefix) {
                    await ack.startTyping('composing');
                    console.log(`[PREFIX] ${msg.pushName || senderId} memakai prefix "${wrongPrefix.prefix}" (${wrongPrefix.typedCmd}) -> disarankan ${wrongPrefix.suggestedCmd}`);
                    await reply(formatWrongPrefixNotice(wrongPrefix));
                    return;
                }
            }
            if (await ai.handle(ctx)) return;  // HARUS TERAKHIR — punya catch-all chat
        } catch (error) {
            console.error('🚨 ERROR HANDLER PESAN:', error);
            try { await reply('Nn... Terjadi gangguan saat memproses pesan. Silakan kirim ulang beberapa saat lagi.'); } catch (replyError) {
                console.error('Gagal mengirim fallback error:', replyError.message);
            }
        } finally {
            await ack.stopTyping();
            // Matikan status ngetik setelah selesai memproses (kasih delay sedikit biar natural)
            if (global.io) {
                setTimeout(() => {
                    global.io.emit('bot_status', { isTyping: false });
                }, 1000);
            }
        }
        });
        }

        for (const batchMessage of (messages || [])) {
            try {
                await processMessage(batchMessage);
            } catch (error) {
                console.error('🚨 ERROR MEMPROSES PESAN BATCH:', error);
            }
        }
    });
}

module.exports = {
    registerMessageHandler,
    resolveCallTarget,
    unwrapMessage,
    isViewOnceMessage,
    isViewOnceUnavailableStub,
    getPrimaryMessageType,
    mergeQuotedMessages,
    hasDownloadableMedia,
    findDidYouMean,
    detectWrongPrefix,
    formatWrongPrefixNotice,
    createInteractionAckHelper,
    createAckWrappedSocket
};
