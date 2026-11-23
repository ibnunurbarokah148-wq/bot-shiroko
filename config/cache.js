// ==========================================
// CACHE LOKAL (GHOST MODE / SNIPE)
// Menyimpan riwayat pesan per grup secara temporer (RAM)
// ==========================================

const messageCache = {};
const deletedMessages = {}; // groupId -> deletedMsgObj

const MAX_CACHE_PER_GROUP = 200;
const ALBUM_CACHE_TTL = 10 * 60 * 1000;
const MESSAGE_CACHE_TTL = 2 * 60 * 60 * 1000;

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

        for (const key of ['ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension', 'imageMessage', 'videoMessage']) {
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
        for (const key of ['ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension']) {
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

module.exports = {
    cacheMessage,
    getAlbumParentId,
    getMessageFromCache,
    getImageMessage,
    getAlbumMessages,
    saveDeletedMessage,
    getLastDeletedMessage
};
