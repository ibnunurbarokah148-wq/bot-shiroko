// ==========================================
// CACHE LOKAL (GHOST MODE / SNIPE)
// Menyimpan riwayat pesan per grup secara temporer (RAM)
// ==========================================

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
    'viewOnce'
];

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
    return true;
}

function getViewOnceFromCache(messageId, chatJids = [], now = Date.now()) {
    if (!messageId) return null;
    const entry = viewOnceCache.get(messageId);
    if (!entry) return null;
    if (now - entry.cachedAt > VIEW_ONCE_CACHE_TTL) {
        viewOnceCache.delete(messageId);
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
    return true;
}

function isViewOnceUnavailable(messageId, now = Date.now()) {
    if (!messageId) return false;
    const ts = viewOnceUnavailable.get(messageId);
    if (!ts) return false;
    if (now - ts > VIEW_ONCE_CACHE_TTL) {
        viewOnceUnavailable.delete(messageId);
        return false;
    }
    return true;
}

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
    isViewOnceUnavailable
};
