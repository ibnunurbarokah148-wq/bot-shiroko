// ==========================================
// VIEW ONCE HELPERS (Zero-Download Proto Relay + Owner DM Resolver)
// ==========================================
const { generateWAMessageFromContent } = require('@whiskeysockets/baileys');
const { ID_OWNER } = require('../config/constants');

const VIEW_ONCE_MEDIA_KEYS = [
    'imageMessage',
    'videoMessage',
    'ptvMessage',
    'audioMessage',
    'documentMessage',
    'stickerMessage'
];

const CAPTION_SUPPORTED_RELAY_TYPES = new Set([
    'imageMessage',
    'videoMessage',
    'documentMessage'
]);

const DOWNLOAD_TYPE_MAP = {
    imageMessage: 'image',
    videoMessage: 'video',
    ptvMessage: 'video',
    audioMessage: 'audio',
    documentMessage: 'document',
    stickerMessage: 'sticker'
};

/**
 * Mengambil JID DM Owner utama (@s.whatsapp.net) dengan memprioritaskan
 * nomor telepon standar (8-14 digit) dibanding ID LID (15+ digit).
 */
function resolveOwnerDmJid(ownerList = ID_OWNER) {
    const rawItems = Array.isArray(ownerList)
        ? ownerList
        : String(ownerList || '').split(',');
    const digitsList = rawItems
        .map(item => String(item || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, ''))
        .filter(Boolean);
    if (!digitsList.length) return null;

    const preferredPhone = digitsList.find(d => d.length >= 8 && d.length <= 14);
    const chosen = preferredPhone || digitsList[0];
    return `${chosen}@s.whatsapp.net`;
}

/**
 * Mengambil JID DM pribadi user (@s.whatsapp.net) dengan memprioritaskan
 * nomor telepon callTarget jika tersedia agar pengiriman DM tidak nyasar ke LID.
 */
function resolveUserDmJid(senderId, callTarget = null) {
    const phoneDigits = String(callTarget || '').replace(/[^0-9]/g, '');
    if (phoneDigits) {
        return `${phoneDigits}@s.whatsapp.net`;
    }
    return senderId || null;
}

/**
 * Mem-parse pilihan tujuan pengiriman (,rvo / ,kepo):
 * 'group' | 'dm' | 'cancel' | null
 */
function parseDeliveryTarget(rawText) {
    const normalized = String(rawText || '').trim().toLowerCase();
    if (!normalized) return null;
    if (['1', 'grup', 'group', 'gc', 'sini', 'here', 'publik', 'public', 'rvo_pick_group', 'kepo_pick_group'].includes(normalized)) {
        return 'group';
    }
    if (['2', 'dm', 'pm', 'japri', 'pribadi', 'private', 'me', 'sendiri', 'diri', 'rvo_pick_dm', 'kepo_pick_dm'].includes(normalized)) {
        return 'dm';
    }
    if (['0', 'batal', 'cancel', 'rvo_pick_cancel', 'kepo_pick_cancel'].includes(normalized)) {
        return 'cancel';
    }
    return null;
}

/**
 * Menyiapkan payload proto media yang bersih dari flag viewOnce dan contextInfo grup
 * agar bisa di-relay langsung tanpa download/re-upload.
 */
function buildCleanRelayContent(mediaType, mediaNode, { caption = '' } = {}) {
    const body = { ...mediaNode };
    delete body.viewOnce;
    delete body.contextInfo;

    if (!body.url && body.directPath) {
        body.url = `https://mmg.whatsapp.net${body.directPath.startsWith('/') ? '' : '/'}${body.directPath}`;
    }

    const relayType = mediaType === 'ptvMessage' ? 'videoMessage' : mediaType;
    const supportsCaption = CAPTION_SUPPORTED_RELAY_TYPES.has(relayType);
    if (supportsCaption && caption) {
        body.caption = caption;
    }

    return {
        relayType,
        content: { [relayType]: body },
        supportsCaption
    };
}

/**
 * Mengirim ulang media View Once dengan prioritas Zero-Download Proto Relay,
 * dan fallback ke downloadMediaBaileys + sock.sendMessage jika relay tidak didukung/gagal.
 */
async function sendViewOnceMedia({
    sock,
    targetJid,
    mediaType,
    mediaNode,
    caption = '',
    mentions = [],
    quoted = undefined,
    headerText = '',
    downloadMediaBaileys = null
}) {
    if (!sock || !targetJid || !mediaType || !mediaNode) {
        throw new Error('Parameter sendViewOnceMedia tidak lengkap.');
    }

    const hasMediaLocator = Boolean(mediaNode.mediaKey && (mediaNode.url || mediaNode.directPath));
    const canRelay = typeof sock.relayMessage === 'function' && hasMediaLocator;
    const sendOptions = quoted ? { quoted } : {};

    if (canRelay) {
        try {
            const { relayType, content, supportsCaption } = buildCleanRelayContent(mediaType, mediaNode, { caption });
            if (mentions.length && supportsCaption) {
                content[relayType].contextInfo = { mentionedJid: mentions };
            }
            const userJid = sock.user?.id || sock.authState?.creds?.me?.id || targetJid;
            const waMsg = generateWAMessageFromContent(targetJid, content, {
                userJid,
                ...(quoted ? { quoted } : {})
            });
            await sock.relayMessage(targetJid, waMsg.message, { messageId: waMsg.key.id });

            if (!supportsCaption && headerText) {
                await sock.sendMessage(targetJid, {
                    text: headerText,
                    ...(mentions.length ? { mentions } : {})
                }, sendOptions);
            }
            return { method: 'relay', relayType };
        } catch (relayErr) {
            console.warn(`[RVO][relay-fallback] ${relayErr?.message || relayErr}`);
            if (typeof downloadMediaBaileys !== 'function') throw relayErr;
        }
    }

    if (typeof downloadMediaBaileys !== 'function') {
        throw new Error('downloadMediaBaileys tidak tersedia untuk fallback media View Once.');
    }

    const dlType = DOWNLOAD_TYPE_MAP[mediaType] || 'image';
    const buffer = await downloadMediaBaileys(mediaNode, dlType);
    const mentionOpt = mentions.length ? { mentions } : {};

    if (dlType === 'image') {
        await sock.sendMessage(targetJid, { image: buffer, caption, ...mentionOpt }, sendOptions);
    } else if (dlType === 'video') {
        await sock.sendMessage(targetJid, { video: buffer, caption, ...mentionOpt }, sendOptions);
    } else if (dlType === 'audio') {
        await sock.sendMessage(targetJid, {
            audio: buffer,
            mimetype: mediaNode?.mimetype || 'audio/mp4',
            ptt: Boolean(mediaNode?.ptt)
        }, sendOptions);
    } else if (dlType === 'document') {
        await sock.sendMessage(targetJid, {
            document: buffer,
            mimetype: mediaNode?.mimetype || 'application/octet-stream',
            fileName: mediaNode?.fileName || 'viewonce-file',
            caption,
            ...mentionOpt
        }, sendOptions);
    } else if (dlType === 'sticker') {
        await sock.sendMessage(targetJid, { sticker: buffer }, sendOptions);
    }

    if ((dlType === 'audio' || dlType === 'sticker') && headerText) {
        await sock.sendMessage(targetJid, { text: headerText, ...mentionOpt }, sendOptions);
    }

    return { method: 'download', relayType: mediaType };
}

module.exports = {
    VIEW_ONCE_MEDIA_KEYS,
    resolveOwnerDmJid,
    resolveUserDmJid,
    parseDeliveryTarget,
    buildCleanRelayContent,
    sendViewOnceMedia
};
