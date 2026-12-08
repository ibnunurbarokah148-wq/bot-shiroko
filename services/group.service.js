const {
    dbGroupSettings,
    dbGroupWarnings,
    dbGroupAbsen,
    dbGroupChatStats,
    dbGroupCustomReplies,
    dbGroupSchedules
} = require('../config/db');
const { areJidsSameUser, jidNormalizedUser } = require('@whiskeysockets/baileys');
const sharp = require('sharp');
const axios = require('axios');

const metadataCache = new Map();
const spamCache = new Map();
const slowmodeCache = new Map();
const LINK_PATTERN = /(?:https?:\/\/|www\.|chat\.whatsapp\.com\/|wa\.me\/)[^\s]+/i;

const JUDOL_PATTERNS = [
    /\b(slot|gacor|pragmatic|zeus|olympus|maxwin|jackpot|depo|wd|scatter|hoki\d+|sensational|toptrend|habanero|microgaming|pg\s*soft|mahjong\s*ways|starlight\s*princess)\b/i,
    /\b(judi|judol|taruhan|togel|casino|sbobet|poker|dominoqq|bandarq|bola88|slot88)\b/i,
    /(?:daftar|link\s*alternatif|login|bonus\s*new\s*member)\s*(?:slot|gacor|maxwin|togel)/i,
    /(?:claim|ambil)\s*(?:dana\s*kaget|hadiah|saldo\s*gratis).*https?:\/\//i
];

const DEFAULT_TOXIC_WORDS = ['anjing', 'babi', 'bangsat', 'kontol', 'memek', 'ngentot', 'tolol', 'goblog', 'asu', 'jancok'];

function isJudol(text) {
    const raw = String(text || '').toLowerCase();
    return JUDOL_PATTERNS.some(pattern => pattern.test(raw));
}

function getSettings(groupJid) {
    const base = {
        antilink: false,
        antijudol: false,
        autogempa: false,
        autosholat: false,
        antitoxic: false,
        toxicWords: [],
        antisticker: false,
        antiviewonce: false,
        spyrvo: false,
        antitagsw: false,
        antivirtex: false,
        autodl: false,
        autosticker: false,
        slowmodeSeconds: 0,
        rulesText: '',
        mutedUsers: {},
        linkWhitelist: [],
        welcome: false,
        goodbye: false,
        welcomeCard: true,
        autokickWarn: false,
        warnLimit: 3,
        spamEnabled: false,
        spamLimit: 5,
        spamWindowSeconds: 10,
        spamAction: 'warn',
        welcomeText: 'Selamat datang @user di grup *@group*.',
        goodbyeText: '@user telah meninggalkan grup.'
    };
    return { ...base, ...(dbGroupSettings[groupJid] || {}) };
}

async function saveSettings(groupJid, patch, sock) {
    const adminRequiredKeys = ['antilink', 'antijudol', 'antitoxic', 'antisticker', 'antitagsw', 'antivirtex'];
    const turningOnAdminFeature = adminRequiredKeys.some(k => patch[k] === true);
    if (sock && turningOnAdminFeature && !(await isBotAdmin(sock, groupJid).catch(() => false))) {
        throw new Error('BOT_NOT_ADMIN');
    }
    dbGroupSettings[groupJid] = { ...getSettings(groupJid), ...patch };
    return getSettings(groupJid);
}

async function getMetadata(sock, groupJid, forceRefresh = false) {
    const cached = metadataCache.get(groupJid);
    if (!forceRefresh && cached && cached.expires > Date.now()) return cached.data;
    const data = await sock.groupMetadata(groupJid);
    metadataCache.set(groupJid, { data, expires: Date.now() + 60000 });
    return data;
}

function sameJid(left, right) {
    if (!left || !right) return false;
    try { return areJidsSameUser(left, right); } catch { return jidNormalizedUser(left) === jidNormalizedUser(right); }
}

function getBotJids(sock) {
    const candidates = [
        sock.user?.id,
        sock.user?.jid,
        sock.user?.lid,
        sock.authState?.creds?.me?.id,
        sock.authState?.creds?.me?.lid
    ].filter(Boolean);
    return [...new Set(candidates.flatMap(jid => [jid, jid.includes('@') ? jid : `${jid}@s.whatsapp.net`]))];
}

async function isAdmin(sock, groupJid, userJid, forceRefresh = false) {
    const check = async (refresh) => {
        const metadata = await getMetadata(sock, groupJid, refresh);
        const participant = metadata.participants.find(item =>
            [item.id, item.jid, item.lid, item.phoneNumber].some(candidate => sameJid(candidate, userJid))
        );
        return !!participant?.admin;
    };
    if (await check(forceRefresh)) return true;
    return forceRefresh ? false : check(true);
}

async function isBotAdmin(sock, groupJid) {
    const check = async (forceRefresh) => {
        const metadata = await getMetadata(sock, groupJid, forceRefresh);
        return metadata.participants.some(participant => {
            if (!participant?.admin) return false;
            const participantJids = [participant.id, participant.jid, participant.lid, participant.phoneNumber];
            return getBotJids(sock).some(botJid => participantJids.some(candidate => sameJid(candidate, botJid)));
        });
    };
    if (await check(false)) return true;
    return check(true);
}

function warningKey(groupJid, userJid) { return `${groupJid}:${userJid}`; }
function getWarning(groupJid, userJid) { return dbGroupWarnings[warningKey(groupJid, userJid)] || { count: 0, entries: [] }; }
function addWarning(groupJid, userJid, reason, adminJid) {
    const current = getWarning(groupJid, userJid);
    const entry = { reason: String(reason || 'Tidak ada alasan').slice(0, 300), adminJid, at: Date.now() };
    const next = { count: current.count + 1, entries: [...(current.entries || []).slice(-9), entry] };
    dbGroupWarnings[warningKey(groupJid, userJid)] = next;
    return next;
}
function removeWarning(groupJid, userJid) {
    const current = getWarning(groupJid, userJid);
    if (current.count <= 1) delete dbGroupWarnings[warningKey(groupJid, userJid)];
    else dbGroupWarnings[warningKey(groupJid, userJid)] = { count: current.count - 1, entries: (current.entries || []).slice(0, -1) };
    return getWarning(groupJid, userJid);
}
function resetWarnings(groupJid, userJid) { delete dbGroupWarnings[warningKey(groupJid, userJid)]; }

function extractDomains(text) {
    return [...String(text || '').matchAll(/(?:https?:\/\/|www\.)?([^\s/]+\.[a-z]{2,})(?:\/[^\s]*)?/gi)].map(match => match[1].toLowerCase().replace(/^www\./, ''));
}
function isWhitelistedLink(text, groupJid) {
    const whitelist = getSettings(groupJid).linkWhitelist || [];
    return extractDomains(text).some(domain => whitelist.some(allowed => domain === allowed || domain.endsWith(`.${allowed}`)));
}
function hasLink(text) { return LINK_PATTERN.test(text || ''); }

function hasToxicWord(text, groupJid) {
    const settings = getSettings(groupJid);
    const words = (settings.toxicWords && settings.toxicWords.length) ? settings.toxicWords : DEFAULT_TOXIC_WORDS;
    const raw = String(text || '').toLowerCase();
    return words.find(w => {
        const clean = String(w || '').trim().toLowerCase();
        if (!clean) return false;
        const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp(`(?:^|\\b|\\s)${escaped}(?:$|\\b|\\s)`, 'i').test(raw);
    }) || null;
}

function isVirtex(text) {
    const raw = String(text || '');
    if (raw.length > 4000) return true;
    const rtlOrCombining = raw.match(/[\u200B-\u200F\u202A-\u202E\u0300-\u036F]/g);
    return Boolean(rtlOrCombining && rtlOrCombining.length > 80);
}

function checkSlowmode(groupJid, userJid, slowmodeSeconds) {
    const sec = Number(slowmodeSeconds || 0);
    if (!sec || sec <= 0) return { limited: false, waitSec: 0 };
    const key = `${groupJid}:${userJid}`;
    const now = Date.now();
    const last = slowmodeCache.get(key) || 0;
    const diff = now - last;
    if (diff < sec * 1000) {
        return { limited: true, waitSec: Math.ceil((sec * 1000 - diff) / 1000) };
    }
    slowmodeCache.set(key, now);
    return { limited: false, waitSec: 0 };
}

function isMuted(groupJid, userJid) {
    const settings = getSettings(groupJid);
    const muted = settings.mutedUsers || {};
    const until = muted[userJid];
    if (!until) return false;
    if (until !== true && Date.now() > until) {
        delete muted[userJid];
        dbGroupSettings[groupJid] = { ...settings, mutedUsers: muted };
        return false;
    }
    return true;
}

function muteUser(groupJid, userJid, minutes = 10) {
    const settings = getSettings(groupJid);
    const muted = { ...(settings.mutedUsers || {}) };
    const mins = Math.max(1, Math.min(1440, Number(minutes) || 10));
    muted[userJid] = Date.now() + mins * 60 * 1000;
    dbGroupSettings[groupJid] = { ...settings, mutedUsers: muted };
    return muted[userJid];
}

function unmuteUser(groupJid, userJid) {
    const settings = getSettings(groupJid);
    const muted = { ...(settings.mutedUsers || {}) };
    const existed = Boolean(muted[userJid]);
    delete muted[userJid];
    dbGroupSettings[groupJid] = { ...settings, mutedUsers: muted };
    return existed;
}

function recordSpam(groupJid, userJid, fingerprint, settings) {
    const key = `${groupJid}:${userJid}`;
    const now = Date.now();
    const windowMs = (settings.spamWindowSeconds || 10) * 1000;
    const current = spamCache.get(key) || [];
    const recent = current.filter(entry => now - entry.at <= windowMs);
    recent.push({ at: now, fingerprint });
    spamCache.set(key, recent);
    const sameCount = recent.filter(entry => entry.fingerprint === fingerprint).length;
    return { count: recent.length, sameCount, triggered: recent.length >= (settings.spamLimit || 5) || sameCount >= 3 };
}
function clearSpam(groupJid, userJid) { spamCache.delete(`${groupJid}:${userJid}`); }

// ==========================================
// STATISTIK CHAT & SIDER
// ==========================================
function recordChatActivity(groupJid, userJid, pushName = '') {
    if (!groupJid || !userJid || !groupJid.endsWith('@g.us')) return;
    const stats = dbGroupChatStats[groupJid] || { total: 0, members: {} };
    const prev = stats.members[userJid] || { count: 0, lastSeen: 0, name: '' };
    stats.total = (stats.total || 0) + 1;
    stats.members[userJid] = {
        count: (prev.count || 0) + 1,
        lastSeen: Date.now(),
        name: pushName || prev.name || userJid.split('@')[0]
    };
    dbGroupChatStats[groupJid] = stats;
}

function getTopChat(groupJid, limit = 10) {
    const stats = dbGroupChatStats[groupJid] || { total: 0, members: {} };
    const list = Object.entries(stats.members || {})
        .map(([jid, info]) => ({ jid, ...info }))
        .sort((a, b) => (b.count || 0) - (a.count || 0))
        .slice(0, limit);
    return { total: stats.total || 0, list };
}

function getSiders(groupJid, participants = [], inactiveDays = 3) {
    const stats = dbGroupChatStats[groupJid] || { total: 0, members: {} };
    const cutoff = Date.now() - Math.max(1, Number(inactiveDays) || 3) * 24 * 60 * 60 * 1000;
    const siders = [];
    for (const p of participants) {
        const jid = p.id || p.jid;
        if (!jid) continue;
        const entry = stats.members?.[jid];
        if (!entry || !entry.lastSeen || entry.lastSeen < cutoff) {
            siders.push({ jid, lastSeen: entry?.lastSeen || 0, count: entry?.count || 0 });
        }
    }
    return siders;
}

function resetSiders(groupJid) {
    delete dbGroupChatStats[groupJid];
}

// ==========================================
// ABSENSI GRUP
// ==========================================
function getAbsen(groupJid) {
    return dbGroupAbsen[groupJid] || null;
}
function startAbsen(groupJid, title = 'Absensi Grup', starterJid = '') {
    const data = { title: String(title || 'Absensi Grup').slice(0, 120), startedBy: starterJid, startedAt: Date.now(), entries: [] };
    dbGroupAbsen[groupJid] = data;
    return data;
}
function markAbsen(groupJid, userJid, name = '', note = '') {
    const absen = dbGroupAbsen[groupJid];
    if (!absen) return { ok: false, reason: 'NO_ABSEN' };
    const existing = absen.entries.find(e => sameJid(e.jid, userJid));
    if (existing) return { ok: false, reason: 'ALREADY', absen };
    absen.entries.push({
        jid: userJid,
        name: name || userJid.split('@')[0],
        note: String(note || 'Hadir').slice(0, 80),
        at: Date.now()
    });
    dbGroupAbsen[groupJid] = absen;
    return { ok: true, absen };
}
function clearAbsen(groupJid) {
    const existed = Boolean(dbGroupAbsen[groupJid]);
    delete dbGroupAbsen[groupJid];
    return existed;
}

// ==========================================
// CUSTOM AUTO-REPLY GRUP
// ==========================================
function listCustomReplies(groupJid) {
    return dbGroupCustomReplies[groupJid] || {};
}
function addCustomReply(groupJid, trigger, response) {
    const key = String(trigger || '').trim().toLowerCase();
    if (!key) throw new Error('Trigger tidak boleh kosong.');
    const map = { ...listCustomReplies(groupJid), [key]: String(response || '').trim() };
    dbGroupCustomReplies[groupJid] = map;
    return map;
}
function delCustomReply(groupJid, trigger) {
    const key = String(trigger || '').trim().toLowerCase();
    const map = { ...listCustomReplies(groupJid) };
    if (!(key in map)) return false;
    delete map[key];
    dbGroupCustomReplies[groupJid] = map;
    return true;
}
function matchCustomReply(groupJid, textClean) {
    const raw = String(textClean || '').trim().toLowerCase();
    if (!raw) return null;
    const map = listCustomReplies(groupJid);
    return map[raw] || null;
}

// ==========================================
// JADWAL BUKA/TUTUP GRUP OTOMATIS
// ==========================================
function isValidHHMM(str) {
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(str || '').trim());
}
function getGroupSchedule(groupJid) {
    return dbGroupSchedules[groupJid] || null;
}
function setGroupSchedule(groupJid, openTime, closeTime) {
    if (!isValidHHMM(openTime) || !isValidHHMM(closeTime)) {
        throw new Error('Format jam harus HH:MM (24 jam), contoh: 06:00 22:00');
    }
    if (openTime === closeTime) throw new Error('Jam buka dan jam tutup tidak boleh sama.');
    const sched = { openTime, closeTime, enabled: true, lastActionKey: '' };
    dbGroupSchedules[groupJid] = sched;
    return sched;
}
function clearGroupSchedule(groupJid) {
    const existed = Boolean(dbGroupSchedules[groupJid]);
    delete dbGroupSchedules[groupJid];
    return existed;
}
async function tickGroupSchedules(sock, nowDate = new Date()) {
    if (!sock) return { processed: 0 };
    const wib = new Date(nowDate.toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
    const hhmm = `${String(wib.getHours()).padStart(2, '0')}:${String(wib.getMinutes()).padStart(2, '0')}`;
    const dayKey = `${wib.getFullYear()}-${wib.getMonth() + 1}-${wib.getDate()}-${hhmm}`;
    let processed = 0;

    for (const groupJid of Object.keys(dbGroupSchedules || {})) {
        const sched = dbGroupSchedules[groupJid];
        if (!sched || !sched.enabled) continue;
        if (sched.lastActionKey === dayKey) continue;

        let action = null;
        if (hhmm === sched.openTime) action = 'not_announcement';
        else if (hhmm === sched.closeTime) action = 'announcement';
        if (!action) continue;

        try {
            if (!(await isBotAdmin(sock, groupJid).catch(() => false))) continue;
            await sock.groupSettingUpdate(groupJid, action);
            const msgText = action === 'not_announcement'
                ? `🔓 *JADWAL OTOMATIS (${hhmm} WIB)*\nGrup dibuka kembali. Selamat beraktivitas!`
                : `🔒 *JADWAL OTOMATIS (${hhmm} WIB)*\nGrup ditutup sementara sesuai jadwal. Hanya admin yang dapat mengirim pesan.`;
            await sock.sendMessage(groupJid, { text: msgText });
            dbGroupSchedules[groupJid] = { ...sched, lastActionKey: dayKey };
            processed++;
        } catch (err) {
            console.warn(`[GROUP SCHEDULE] Gagal update ${groupJid}:`, err.message);
        }
    }
    return { processed };
}

function normalizeJid(value) {
    if (typeof value !== 'string') return '';
    const trimmed = value.trim();
    if (!trimmed) return '';
    try {
        return jidNormalizedUser(trimmed) || trimmed;
    } catch {
        return trimmed;
    }
}

function extractJidUser(jid) {
    const normalized = normalizeJid(jid);
    return normalized ? normalized.split('@')[0].split(':')[0] : '';
}

function resolveParticipant(participant, metadataParticipants = []) {
    let mentionJid = '';
    if (typeof participant === 'string') {
        mentionJid = normalizeJid(participant);
    } else if (participant && typeof participant === 'object') {
        const rawJid = participant.id || participant.jid || participant.phoneNumber || participant.lid || '';
        mentionJid = normalizeJid(rawJid);
    }
    if (!mentionJid) return null;

    const matched = (metadataParticipants || []).find(item =>
        [item.id, item.jid, item.lid, item.phoneNumber].some(candidate => sameJid(candidate, mentionJid))
    );
    const phoneJid = normalizeJid(
        (typeof participant === 'object' ? participant.phoneNumber : '') ||
        matched?.phoneNumber ||
        (mentionJid.endsWith('@s.whatsapp.net') ? mentionJid : '')
    );
    const displayName = String(
        (typeof participant === 'object' ? (participant.notify || participant.name || participant.username) : '') ||
        matched?.notify ||
        matched?.name ||
        matched?.username ||
        ''
    ).trim();
    const cardLabel = displayName || (phoneJid ? `@${extractJidUser(phoneJid)}` : `@${extractJidUser(mentionJid)}`);
    const avatarCandidates = [...new Set([mentionJid, phoneJid].filter(Boolean))];

    return { mentionJid, phoneJid, displayName, cardLabel, avatarCandidates };
}

function renderTemplate(template, userJid, groupName) {
    const resolved = resolveParticipant(userJid);
    const userLabel = extractJidUser(resolved ? resolved.mentionJid : userJid);
    return String(template).replace(/@user/g, `@${userLabel}`).replace(/@group/g, groupName || 'grup');
}

async function handleParticipants(sock, update) {
    if (!update || !update.id) return;
    const { id: groupJid, participants = [], action } = update;
    if (!['add', 'remove'].includes(action)) return;
    const settings = getSettings(groupJid);
    if (!(action === 'add' ? settings.welcome : settings.goodbye) || !participants.length) return;
    const metadata = await getMetadata(sock, groupJid, true).catch(() => ({ subject: 'grup', participants: [] }));

    for (const rawParticipant of participants) {
        const resolved = resolveParticipant(rawParticipant, metadata.participants || []);
        if (!resolved) continue;
        const { mentionJid, cardLabel, avatarCandidates } = resolved;
        const template = action === 'add' ? settings.welcomeText : settings.goodbyeText;
        if (settings.welcomeCard) {
            try {
                let avatarUrl = null;
                for (const candidate of avatarCandidates) {
                    avatarUrl = await sock.profilePictureUrl(candidate, 'image').catch(() => null);
                    if (avatarUrl) break;
                }
                const avatar = avatarUrl ? Buffer.from((await axios.get(avatarUrl, { responseType: 'arraybuffer', timeout: 10000 })).data) : null;
                let cardBuffer = null;
                try {
                    const canvasService = require('./canvas.service');
                    cardBuffer = await canvasService.renderWelcomeCard({
                        title: metadata.subject || 'Grup WhatsApp',
                        userName: cardLabel,
                        subtitle: action === 'add' ? 'Selamat datang di grup!' : 'Terima kasih sudah bergabung!',
                        memberCount: metadata.participants?.length || 1,
                        avatarBuffer: avatar,
                        isGoodbye: action === 'remove'
                    });
                } catch {
                    const background = Buffer.from(`<svg width="900" height="500"><rect width="900" height="500" fill="#0d2238"/><text x="450" y="350" text-anchor="middle" fill="white" font-size="42" font-family="sans-serif">${escapeXml(metadata.subject)}</text><text x="450" y="410" text-anchor="middle" fill="#9bdcff" font-size="28" font-family="sans-serif">${action === 'add' ? 'Selamat datang' : 'Sampai jumpa'} ${escapeXml(cardLabel)}</text></svg>`);
                    let image = sharp(background);
                    if (avatar) image = image.composite([{ input: await sharp(avatar).resize(220, 220, { fit: 'cover' }).png().toBuffer(), left: 340, top: 55 }]);
                    cardBuffer = await image.png().toBuffer();
                }
                await sock.sendMessage(groupJid, { image: cardBuffer, caption: renderTemplate(template, mentionJid, metadata.subject), mentions: [mentionJid] });
                continue;
            } catch (error) {
                console.warn('[GROUP CARD] fallback text:', error.message);
            }
        }
        await sock.sendMessage(groupJid, { text: renderTemplate(template, mentionJid, metadata.subject), mentions: [mentionJid] });
    }
}

function escapeXml(value) {
    return String(value || '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[char]));
}

module.exports = {
    getSettings,
    saveSettings,
    getMetadata,
    isAdmin,
    isBotAdmin,
    hasLink,
    extractDomains,
    isWhitelistedLink,
    hasToxicWord,
    isVirtex,
    checkSlowmode,
    isMuted,
    muteUser,
    unmuteUser,
    recordSpam,
    clearSpam,
    getWarning,
    addWarning,
    removeWarning,
    resetWarnings,
    recordChatActivity,
    getTopChat,
    getSiders,
    resetSiders,
    getAbsen,
    startAbsen,
    markAbsen,
    clearAbsen,
    listCustomReplies,
    addCustomReply,
    delCustomReply,
    matchCustomReply,
    getGroupSchedule,
    setGroupSchedule,
    clearGroupSchedule,
    tickGroupSchedules,
    resolveParticipant,
    handleParticipants,
    isJudol
};
