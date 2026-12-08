// ==========================================
// CACHE LOKAL (GHOST MODE / SNIPE)
// Menyimpan riwayat pesan per grup secara temporer (RAM)
// & cache View Once persisten ke disk
// ==========================================
const fs = require('fs');
const path = require('path');

const VIEW_ONCE_CACHE_FILE = path.join(__dirname, '..', 'data', 'viewonce-cache.json');

const messageCache = {};
const deletedMessages = {}; // groupId -> deletedMsgObj
const viewOnceCache = new Map(); // messageId -> { chats, key, mediaType, mediaNode, cachedAt }
const viewOnceUnavailable = new Map(); // messageId -> timestamp

const MAX_CACHE_PER_GROUP = 200;
const ALBUM_CACHE_TTL = 10 * 60 * 1000;
const MESSAGE_CACHE_TTL = 2 * 60 * 60 * 1000;
const VIEW_ONCE_CACHE_TTL = 24 * 60 * 60 * 1000;
const MAX_VIEW_ONCE_CACHE = 250;
const MAX_VIEW_ONCE_UNAVAILABLE = 500;
const VIEW_ONCE_KEPT_FIELDS = [
    'url',
    'directPath',
    'mediaKey',
    'mediaKeyTimestamp',
    'fileSha256',
    'fileEncSha256',
    'fileLength',
    'mimetype',
    'caption',
    'ptt',
    'seconds',
    'width',
    'height',
    'viewOnce',
    'fileName',
    'title',
    'pageCount',
    'isAnimated',
    'isLottie',
    'waveform'
];

let persistTimer = null;

function serializeValue(val) {
    if (val === null || val === undefined) return val;
    if (Buffer.isBuffer(val) || ArrayBuffer.isView(val)) {
        return { __b64: Buffer.from(val.buffer, val.byteOffset, val.byteLength).toString('base64') };
    }
    if (typeof val === 'object' && typeof val.toNumber === 'function') {
        return val.toNumber();
    }
    if (
        typeof val === 'object' &&
        !Array.isArray(val) &&
        typeof val.low === 'number' &&
        typeof val.high === 'number' &&
        ('unsigned' in val || Object.keys(val).length <= 3)
    ) {
        return val.unsigned
            ? ((val.high >>> 0) * 0x100000000) + (val.low >>> 0)
            : (val.high * 0x100000000) + (val.low >>> 0);
    }
    if (Array.isArray(val)) return val.map(serializeValue);
    if (typeof val === 'object') {
        const out = {};
        for (const [k, v] of Object.entries(val)) {
            if (v !== undefined) out[k] = serializeValue(v);
        }
        return out;
    }
    return val;
}

function deserializeValue(val) {
    if (val === null || val === undefined || typeof val !== 'object') return val;
    if (typeof val.__b64 === 'string' && Object.keys(val).length === 1) {
        return Buffer.from(val.__b64, 'base64');
    }
    if (Array.isArray(val)) return val.map(deserializeValue);
    const out = {};
    for (const [k, v] of Object.entries(val)) {
        out[k] = deserializeValue(v);
    }
    return out;
}

function flushViewOnceCacheSync(filePath = VIEW_ONCE_CACHE_FILE) {
    if (persistTimer) {
        clearTimeout(persistTimer);
        persistTimer = null;
    }
    try {
        const dir = path.dirname(filePath);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        const payload = {
            version: 1,
            savedAt: Date.now(),
            entries: Array.from(viewOnceCache.entries()).map(([id, entry]) => [id, serializeValue(entry)]),
            unavailable: Array.from(viewOnceUnavailable.entries())
        };
        const tmpPath = `${filePath}.tmp`;
        fs.writeFileSync(tmpPath, JSON.stringify(payload), 'utf8');
        fs.renameSync(tmpPath, filePath);
        return true;
    } catch {
        return false;
    }
}

function scheduleViewOncePersist(filePath = VIEW_ONCE_CACHE_FILE) {
    if (persistTimer) return;
    persistTimer = setTimeout(() => {
        persistTimer = null;
        flushViewOnceCacheSync(filePath);
    }, 500);
    if (typeof persistTimer.unref === 'function') {
        persistTimer.unref();
    }
}

function loadViewOnceCacheSync(filePath = VIEW_ONCE_CACHE_FILE, now = Date.now()) {
    try {
        if (!fs.existsSync(filePath)) return false;
        const raw = fs.readFileSync(filePath, 'utf8');
        if (!raw) return false;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.entries)) {
            for (const item of parsed.entries) {
                if (!Array.isArray(item) || item.length < 2) continue;
                const [id, rawEntry] = item;
                if (!id || !rawEntry) continue;
                const entry = deserializeValue(rawEntry);
                if (entry.cachedAt && now - entry.cachedAt > VIEW_ONCE_CACHE_TTL) continue;
                viewOnceCache.set(id, entry);
            }
        }
        if (Array.isArray(parsed?.unavailable)) {
            for (const item of parsed.unavailable) {
                if (!Array.isArray(item) || item.length < 2) continue;
                const [id, ts] = item;
                if (!id || typeof ts !== 'number') continue;
                if (now - ts > VIEW_ONCE_CACHE_TTL) continue;
                if (!viewOnceCache.has(id)) {
                    viewOnceUnavailable.set(id, ts);
                }
            }
        }
        pruneMapByTtlAndSize(viewOnceCache, VIEW_ONCE_CACHE_TTL, MAX_VIEW_ONCE_CACHE, now);
        pruneMapByTtlAndSize(viewOnceUnavailable, VIEW_ONCE_CACHE_TTL, MAX_VIEW_ONCE_UNAVAILABLE, now);
        return true;
    } catch {
        return false;
    }
}

function getAlbumParentId(message) {
    const visited = new Set();
    const stack = [message?.message || message];

    while (stack.length) {
        const current = stack.pop();
        if (!current || typeof current !== 'object' || visited.has(current)) continue;
        visited.add(current);

        const association = current.messageContextInfo?.messageAssociation || current.messageAssociation;
        const parentKey = association?.parentMessageKey;
        const parentId = parentKey?.id || parentKey?.keyId || parentKey?.messageId;
        if (parentId) return parentId;

        for (const key of ['ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension', 'viewOnceMessageV3', 'viewOnceMessageV3Extension', 'imageMessage', 'videoMessage']) {
            if (current[key]) stack.push(current[key]);
        }
    }
    return null;
}

function cacheMessage(groupId, msgObj) {
    if (!groupId || !msgObj) return;
    if (!messageCache[groupId]) {
        messageCache[groupId] = [];
    }

    const now = Date.now();
    messageCache[groupId] = messageCache[groupId].filter(message =>
        !message.cachedAt || now - message.cachedAt < MESSAGE_CACHE_TTL
    );
    const cachedMessage = { ...msgObj, cachedAt: now };
    if (!messageCache[groupId].some(message => message.key?.id === msgObj.key?.id)) {
        messageCache[groupId].push(cachedMessage);
    }

    // Batasi ukuran cache
    if (messageCache[groupId].length > MAX_CACHE_PER_GROUP) {
        messageCache[groupId].shift();
    }
}

function getMessageFromCache(groupId, messageId) {
    if (!messageId) return null;
    const directHit = messageCache[groupId]?.find(m => m.key?.id === messageId);
    if (directHit) return directHit;

    // Fallback ke seluruh cache chat jika JID berbeda (mis. @lid vs @s.whatsapp.net)
    for (const messages of Object.values(messageCache)) {
        const match = messages.find(m => m.key?.id === messageId);
        if (match) return match;
    }
    return null;
}

function getAlbumMessages(groupId, parentMessageId) {
    if (!messageCache[groupId] || !parentMessageId) return [];
    const now = Date.now();
    return messageCache[groupId].filter(message => {
        if (message.cachedAt && now - message.cachedAt >= ALBUM_CACHE_TTL) return false;
        return message.key?.id === parentMessageId || getAlbumParentId(message) === parentMessageId;
    });
}

function getImageMessage(message) {
    const visited = new Set();
    const stack = [message?.message || message];
    while (stack.length) {
        const current = stack.pop();
        if (!current || typeof current !== 'object' || visited.has(current)) continue;
        visited.add(current);
        if (current.imageMessage) return current.imageMessage;
        for (const key of ['ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension', 'viewOnceMessageV3', 'viewOnceMessageV3Extension']) {
            if (current[key]) stack.push(current[key]);
        }
    }
    return null;
}

function saveDeletedMessage(groupId, messageId) {
    const msg = getMessageFromCache(groupId, messageId);
    if (msg) {
        // Simpan pesan terakhir yang dihapus per grup
        deletedMessages[groupId] = msg;
        return true;
    }
    return false;
}

function getLastDeletedMessage(groupId) {
    return deletedMessages[groupId];
}

function pruneMapByTtlAndSize(map, ttlMs, maxSize, now = Date.now()) {
    for (const [key, entry] of map.entries()) {
        const ts = typeof entry === 'number' ? entry : entry?.cachedAt;
        if (ts && now - ts > ttlMs) {
            map.delete(key);
        }
    }
    while (map.size > maxSize) {
        const oldestKey = map.keys().next().value;
        if (oldestKey === undefined) break;
        map.delete(oldestKey);
    }
}

function cacheViewOnceMessage(msgObj, mediaType, mediaNode, now = Date.now()) {
    const id = msgObj?.key?.id;
    if (!id || !mediaType || !mediaNode) return false;
    if (!mediaNode.mediaKey || !(mediaNode.url || mediaNode.directPath)) return false;

    const slimMedia = {};
    for (const field of VIEW_ONCE_KEPT_FIELDS) {
        if (mediaNode[field] !== undefined && mediaNode[field] !== null) {
            slimMedia[field] = mediaNode[field];
        }
    }

    const chats = [msgObj.key?.remoteJid, msgObj.key?.remoteJidAlt].filter(Boolean);
    viewOnceCache.delete(id);
    viewOnceCache.set(id, {
        chats,
        key: { ...msgObj.key },
        mediaType,
        mediaNode: slimMedia,
        cachedAt: now
    });
    viewOnceUnavailable.delete(id);
    pruneMapByTtlAndSize(viewOnceCache, VIEW_ONCE_CACHE_TTL, MAX_VIEW_ONCE_CACHE, now);
    scheduleViewOncePersist();
    return true;
}

function getViewOnceFromCache(messageId, chatJids = [], now = Date.now()) {
    if (!messageId) return null;
    const entry = viewOnceCache.get(messageId);
    if (!entry) return null;
    if (now - entry.cachedAt > VIEW_ONCE_CACHE_TTL) {
        viewOnceCache.delete(messageId);
        scheduleViewOncePersist();
        return null;
    }
    const wanted = (Array.isArray(chatJids) ? chatJids : [chatJids]).filter(Boolean);
    if (wanted.length && entry.chats.length && !entry.chats.some(chat => wanted.includes(chat))) {
        // Tetap izinkan fallback lintas PN/LID jika ID pesan cocok, karena stanzaId unik
        // namun prioritaskan kecocokan chat yang sama.
    }
    return {
        key: entry.key,
        message: { [entry.mediaType]: { ...entry.mediaNode } },
        cachedAt: entry.cachedAt
    };
}

function markViewOnceUnavailable(messageId, now = Date.now()) {
    if (!messageId) return false;
    if (viewOnceCache.has(messageId)) return false;
    viewOnceUnavailable.delete(messageId);
    viewOnceUnavailable.set(messageId, now);
    pruneMapByTtlAndSize(viewOnceUnavailable, VIEW_ONCE_CACHE_TTL, MAX_VIEW_ONCE_UNAVAILABLE, now);
    scheduleViewOncePersist();
    return true;
}

function isViewOnceUnavailable(messageId, now = Date.now()) {
    if (!messageId) return false;
    const ts = viewOnceUnavailable.get(messageId);
    if (!ts) return false;
    if (now - ts > VIEW_ONCE_CACHE_TTL) {
        viewOnceUnavailable.delete(messageId);
        scheduleViewOncePersist();
        return false;
    }
    return true;
}

// Muat cache View Once dari disk saat startup
loadViewOnceCacheSync();

module.exports = {
    cacheMessage,
    getAlbumParentId,
    getMessageFromCache,
    getImageMessage,
    getAlbumMessages,
    saveDeletedMessage,
    getLastDeletedMessage,
    cacheViewOnceMessage,
    getViewOnceFromCache,
    markViewOnceUnavailable,
    isViewOnceUnavailable,
    flushViewOnceCacheSync,
    loadViewOnceCacheSync,
    serializeValue,
    deserializeValue,
    VIEW_ONCE_CACHE_FILE
};
