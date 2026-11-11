// ==========================================
// MESSAGE HANDLER — Routing Pesan ke Command Modules
// ==========================================
const { downloadMediaMessage } = require('@whiskeysockets/baileys');
const { ID_OWNER } = require('../config/constants');
const { getCoreNumber } = require('../config/db');
const { cacheMessage, getAlbumParentId, getMessageFromCache, getAlbumMessages, getImageMessage, saveDeletedMessage, getLastDeletedMessage } = require('../config/cache');
const state = require('../config/state');

// Command modules (urutan penting — AI harus terakhir karena punya catch-all chat)
const alarm = require('../commands/alarm');
const lms = require('../commands/lms');
const supervisi = require('../commands/supervisi');
const tugas = require('../commands/tugas');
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
const data = require('../commands/data');
const minecraft = require('../commands/minecraft');
const group = require('../commands/group');
const games = require('../commands/games');
const profile = require('../commands/profile');
const reminder = require('../commands/reminder');
const xpService = require('../services/xp.service');
const ai = require('../commands/ai');
const memory = require('../services/ai/memory');
const { recordActivity } = require('../services/activity.service');

const processedMessageIds = new Map();
const MESSAGE_DEDUPE_TTL = 5 * 60 * 1000;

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

function registerMessageHandler(sock, isJadibot = false) {
    sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (type !== 'notify') return;

        // Cache semua pesan dalam batch terlebih dahulu. Album dikirim sebagai
        // beberapa pesan, termasuk pesan fromMe jika albumnya berasal dari bot.
        for (const batchMessage of messages) {
            if (batchMessage?.message) cacheMessage(batchMessage.key.remoteJid, batchMessage);
        }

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
        const senderId = isGroup ? msg.key.participant : from;
        recordActivity({ platform: 'whatsapp', type: 'message', message: `Pesan WhatsApp dari ${msg.pushName || senderId || 'pengguna'}.` });

        // Baileys dapat menerima chat pribadi dengan remoteJid berbentuk LID.
        // Call service membutuhkan nomor telepon, jadi prioritaskan JID alternatif
        // lalu gunakan mapping LID bawaan Baileys sebagai fallback.
        async function resolveCallTarget() {
            const alternative = isGroup ? msg.key.participantAlt : msg.key.remoteJidAlt;
            const alternativeNumber = String(alternative || '').split('@')[0].split(':')[0].replace(/\D/g, '');
            if (alternativeNumber && !String(alternative || '').includes('@lid')) return alternativeNumber;

            const rawSender = String(senderId || '');
            if (!rawSender.includes('@lid') || !sock.signalRepository?.lidMapping?.getPNForLID) return alternativeNumber || null;
            try {
                const phoneJid = await sock.signalRepository.lidMapping.getPNForLID(rawSender);
                return phoneJid ? String(phoneJid).split('@')[0].split(':')[0].replace(/\D/g, '') || null : null;
            } catch (error) {
                console.warn(`[CALL] Gagal resolve LID ${rawSender}: ${error.message}`);
                return alternativeNumber || null;
            }
        }

        const callTarget = await resolveCallTarget();

        // Buka wrapper pesan WhatsApp agar audio/image dalam ephemeral/view-once tetap terdeteksi.
        function unwrapMessage(message) {
            let current = message;
            while (current) {
                const wrapper = current.ephemeralMessage || current.viewOnceMessage ||
                    current.viewOnceMessageV2 || current.viewOnceMessageV2Extension;
                if (!wrapper?.message) break;
                current = wrapper.message;
            }
            return current || message;
        }

        const normalizedMessage = unwrapMessage(msg.message);
        const unwrapQuotedMessage = (message) => unwrapMessage(message);
        const msgType = Object.keys(normalizedMessage)[0];

        // LOGIKA CACHE & GHOST MODE (REVOKE)
        if (msgType === 'protocolMessage') {
            const protoMsg = normalizedMessage.protocolMessage;
            if (protoMsg && (protoMsg.type === 14 || protoMsg.type === 'REVOKE') && protoMsg.key?.id) {
                saveDeletedMessage(from, protoMsg.key.id);
            }
        }

        // Ekstrak teks dari berbagai tipe pesan
        let textClean = '';
        if (normalizedMessage.conversation) textClean = normalizedMessage.conversation;
        else if (normalizedMessage.extendedTextMessage) textClean = normalizedMessage.extendedTextMessage.text;
        else if (normalizedMessage.imageMessage) textClean = normalizedMessage.imageMessage.caption || '';
        else if (normalizedMessage.videoMessage) textClean = normalizedMessage.videoMessage.caption || '';
        else if (normalizedMessage.documentMessage) textClean = normalizedMessage.documentMessage.caption || '';
        else if (normalizedMessage.documentWithCaptionMessage) textClean = normalizedMessage.documentWithCaptionMessage.message?.documentMessage?.caption || '';

        textClean = textClean.trim();
        const textLower = textClean.toLowerCase();

        // Identifikasi pesan yang di-reply (quoted)
        const contextInfo = normalizedMessage?.extendedTextMessage?.contextInfo ||
            normalizedMessage?.imageMessage?.contextInfo ||
            normalizedMessage?.videoMessage?.contextInfo ||
            normalizedMessage?.audioMessage?.contextInfo ||
            normalizedMessage?.documentMessage?.contextInfo ||
            normalizedMessage?.documentWithCaptionMessage?.message?.documentMessage?.contextInfo || null;
        const isQuoted = !!contextInfo?.quotedMessage;
        const quotedMsg = contextInfo?.quotedMessage ? unwrapQuotedMessage(contextInfo.quotedMessage) : null;
        const quotedType = quotedMsg ? Object.keys(quotedMsg)[0] : null;

        const repliedOriginal = contextInfo?.stanzaId ? getMessageFromCache(from, contextInfo.stanzaId) : null;
        const albumParentId = getAlbumParentId(msg) || getAlbumParentId(quotedMsg) ||
            getAlbumParentId(repliedOriginal) || null;
        const albumMessages = albumParentId ? getAlbumMessages(from, albumParentId) : [];

        let quotedText = '';
        if (quotedMsg) {
            if (quotedMsg.conversation) quotedText = quotedMsg.conversation;
            else if (quotedMsg.extendedTextMessage) quotedText = quotedMsg.extendedTextMessage.text || '';
            else if (quotedMsg.imageMessage) quotedText = quotedMsg.imageMessage.caption || '';
            else if (quotedMsg.videoMessage) quotedText = quotedMsg.videoMessage.caption || '';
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
            const mediaMessage = messageObj?.message || messageObj;
            const payload = mediaMessage?.[`${type}Message`] ? mediaMessage : { [`${type}Message`]: mediaMessage };
            // Pesan media lama/tidak lengkap bisa kehilangan mediaKey sehingga Baileys
            // melempar "Cannot derive from empty media key". Tolak lebih awal agar
            // stack trace panjang tidak membanjiri log.
            const mediaNode = payload?.[`${type}Message`];
            if (!mediaNode?.mediaKey || !(mediaNode.url || mediaNode.directPath)) {
                throw new Error(`Media ${type} tidak lengkap atau sudah kedaluwarsa di server WhatsApp.`);
            }
            const isQuotedMedia = messageObj === quotedMsg ||
                (quotedMsg && messageObj?.[`${type}Message`] === quotedMsg?.[`${type}Message`]);
            const sourceMessage = isQuotedMedia ? {
                ...msg,
                key: {
                    ...msg.key,
                    remoteJid: contextInfo?.remoteJid || msg.key.remoteJid,
                    participant: contextInfo?.participant || msg.key.participant,
                    id: contextInfo?.stanzaId || msg.key.id
                },
                message: payload
            } : (messageObj?.key ? { ...messageObj, message: payload } : { ...msg, message: payload });
            return downloadMediaMessage(sourceMessage, 'buffer', {});
        }

        // Helper function: reply ke pesan
        const requestGeneration = memory.generation(senderId);
        const replyNow = async (teks) => {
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
            sock, msg, normalizedMessage, from, senderId, callTarget, isOwner, isGroup,
            text: textClean, textClean, textLower, msgType,
            isQuoted, quotedMsg, quotedType, quotedText, quotedTextLower,
            quotedStanzaId: contextInfo?.stanzaId || null,
             quotedParticipant: contextInfo?.participant || null,
             mentionedJid, albumMessages, albumParentId, requestGeneration,
             getImageMessage,
             getAlbumMessagesForMessage: parentId => getAlbumMessages(from, parentId),
             reply, replyNow, isRequestCurrent: () => memory.isCurrent(senderId, requestGeneration), downloadMediaBaileys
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

        // Moderasi antispam, antilink, dan antijudol: admin dan owner dikecualikan.
        if (isGroup && textClean && !textClean.startsWith(',')) {
            const groupService = require('../services/group.service');
            const settings = groupService.getSettings(from);
            const senderIsAdmin = isOwner || await groupService.isAdmin(sock, from, senderId).catch(() => false);
            if (settings.spamEnabled && !senderIsAdmin) {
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
            if (settings.antijudol && groupService.isJudol(textClean) && !senderIsAdmin) {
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
            if (settings.antilink && groupService.hasLink(textClean) && !groupService.isWhitelistedLink(textClean, from) && !senderIsAdmin) {
                if (await groupService.isBotAdmin(sock, from).catch(() => false)) {
                    await sock.sendMessage(from, { delete: msg.key });
                    await reply('Nn... Link tidak diizinkan di grup ini.');
                    return;
                }
            }
        }

        // ==========================================
        // HANDLER KHUSUS GHOST MODE (,kepo)
        // ==========================================
        if (textLower === ',kepo' || textLower === ',snipe') {
            const { dbPremium } = require('../config/db');
            const dbEntry = dbPremium[senderId];
            const isPremium = dbEntry && (typeof dbEntry === 'boolean' || dbEntry > Date.now());
            
            if (!isPremium && !isOwner) {
                await reply('❌ Nn... Fitur *,kepo* (Ghost Mode) dikunci secara eksklusif untuk pengguna VIP Premium.\n\nKetik *,premium* untuk berlangganan.');
                return;
            }

            const deletedMsg = getLastDeletedMessage(from);
            if (!deletedMsg) {
                await reply('Nn... Tidak ada jejak pesan yang dihapus baru-baru ini di markas ini.');
                return;
            }

            await reply('Nn... Data berhasil diendus. Pesan yang dihapus sedang dikirim ke Japri (DM) Sensei secara rahasia... 🤫');
            
            try {
                const textOriginal = deletedMsg.message.conversation || deletedMsg.message.extendedTextMessage?.text;
                if (textOriginal) {
                    await sock.sendMessage(senderId, { text: `👻 *SISTEM GHOST MODE (,kepo)*\n\n*Sumber:* ${isGroup ? 'Grup' : 'Japri'}\n*Pengirim:* ${deletedMsg.key.participant || deletedMsg.key.remoteJid}\n\n*Pesan Asli:*\n${textOriginal}` });
                } else {
                    await sock.sendMessage(senderId, { text: `👻 *SISTEM GHOST MODE (,kepo)*\n\n*Sumber:* ${isGroup ? 'Grup' : 'Japri'}\n*Pengirim:* ${deletedMsg.key.participant || deletedMsg.key.remoteJid}\n\nNn... Berikut adalah media yang dihapusnya:` });
                    await sock.sendMessage(senderId, { forward: deletedMsg });
                }
            } catch (err) {
                console.error('ERROR KEPO:', err);
                await sock.sendMessage(senderId, { text: 'Nn... Gagal meneruskan pesan yang dihapus (mungkin file aslinya sudah tidak tersedia di server WhatsApp).' });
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

        // Berikan XP obrolan (cooldown 1 menit per user diatur di service)
        if (textClean) {
            try {
                xpService.addChatXp(senderId, msg.pushName);
            } catch (xpErr) {
                console.error('[XP] Gagal menambah chat XP:', xpErr.message);
            }
        }

        // Emit status ke Web Dashboard (via Socket.IO) jika aktif
        if (global.io) {
            global.io.emit('bot_status', { isTyping: true, user: msg.pushName || 'Seseorang' });
        }

        try {
            // Routing ke command modules — urutan sesuai arsitektur asli
            // Session handlers dicek di dalam masing-masing module
            if (await alarm.handle(ctx)) return;
            if (await reminder.handle(ctx)) return;
            if (await supervisi.handle(ctx)) return;
            if (await lms.handle(ctx)) return;
            if (await tugas.handle(ctx)) return;
            if (await jadibot.handle(ctx)) return;
            if (await premium.handle(ctx)) return;
            if (await topup.handle(ctx)) return;
            if (await panitia.handle(ctx)) return;
            if (await group.handle(ctx)) return;
            if (await profile.handle(ctx)) return;
            if (await games.handle(ctx)) return;
            if (await general.handle(ctx)) return;
            if (await akademik.handle(ctx)) return;
            if (await downloader.handle(ctx)) return;
            if (await sticker.handle(ctx)) return;
            if (await tools.handle(ctx)) return;
            if (await anime.handle(ctx)) return;
            if (await media.handle(ctx)) return;
            if (await data.handle(ctx)) return;
            if (await minecraft.handle(ctx)) return;
            if (await ai.handle(ctx)) return;  // HARUS TERAKHIR — punya catch-all chat
        } catch (error) {
            console.error('🚨 ERROR HANDLER PESAN:', error);
            try { await reply('Nn... Terjadi gangguan saat memproses pesan. Silakan kirim ulang beberapa saat lagi.'); } catch (replyError) {
                console.error('Gagal mengirim fallback error:', replyError.message);
            }
        } finally {
            // Matikan status ngetik setelah selesai memproses (kasih delay sedikit biar natural)
            if (global.io) {
                setTimeout(() => {
                    global.io.emit('bot_status', { isTyping: false });
                }, 1000);
            }
        }
        }

        for (const batchMessage of messages) {
            try {
                await processMessage(batchMessage);
            } catch (error) {
                console.error('🚨 ERROR MEMPROSES PESAN BATCH:', error);
            }
        }
    });
}

module.exports = { registerMessageHandler };
