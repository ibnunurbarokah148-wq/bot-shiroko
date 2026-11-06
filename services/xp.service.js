// ==========================================
// XP & LEVEL SERVICE
// ==========================================
const { getOne, getAll, upsert } = require('../config/database');

const XP_PER_LEVEL = 1000;
const CHAT_XP = 2;
const CHAT_XP_COOLDOWN_MS = 60 * 1000;
const DAILY_BASE_XP = 50;
const DAILY_STREAK_BONUS_XP = 10;
const DAILY_MAX_STREAK_BONUS = 6;

const chatCooldowns = new Map();
const jakartaDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
});

function dateKey(date = new Date()) {
    return jakartaDate.format(date);
}

function previousDateKey() {
    return dateKey(new Date(Date.now() - 24 * 60 * 60 * 1000));
}

function defaultProfile() {
    return {
        xp: 0,
        wins: 0,
        games: 0,
        streak: 0,
        lastDaily: '',
        name: '',
        createdAt: Date.now()
    };
}

function getProfile(id) {
    if (!id) return { id: '', ...defaultProfile() };
    const row = getOne('user_profiles', id);
    let data = {};
    if (row?.data) {
        try { data = JSON.parse(row.data) || {}; } catch (error) { data = {}; }
    }
    return {
        id,
        ...defaultProfile(),
        ...data,
        xp: Math.max(0, Number(data.xp) || 0),
        wins: Math.max(0, Number(data.wins) || 0),
        games: Math.max(0, Number(data.games) || 0),
        streak: Math.max(0, Number(data.streak) || 0)
    };
}

function saveProfile(profile) {
    upsert('user_profiles', { id: profile.id, data: JSON.stringify(profile) });
    return profile;
}

function levelFromXp(xp) {
    return Math.floor(Math.max(0, Number(xp) || 0) / XP_PER_LEVEL) + 1;
}

function xpForLevel(level) {
    return Math.max(0, level - 1) * XP_PER_LEVEL;
}

function xpToNextLevel(xp) {
    const level = levelFromXp(xp);
    return xpForLevel(level + 1) - Math.max(0, Number(xp) || 0);
}

function getRole(level) {
    if (level >= 100) return '🐉 Mythic';
    if (level >= 80) return '⚔️ Legend';
    if (level >= 60) return '💜 Epic';
    if (level >= 40) return '💪 Grandmaster';
    if (level >= 20) return '🎖️ Master';
    if (level >= 10) return '⭐ Elite';
    return '🛡️ Warrior';
}

function progressBar(xp, length = 10) {
    const level = levelFromXp(xp);
    const start = xpForLevel(level);
    const next = xpForLevel(level + 1);
    const ratio = next > start ? Math.max(0, Math.min(1, (xp - start) / (next - start))) : 1;
    const filled = Math.round(ratio * length);
    return `${'▰'.repeat(filled)}${'▱'.repeat(length - filled)}`;
}

function applyXp(profile, amount, name) {
    const previousLevel = levelFromXp(profile.xp);
    profile.xp = Math.max(0, profile.xp + Math.max(0, Number(amount) || 0));
    if (name) profile.name = String(name).slice(0, 80);
    const newLevel = levelFromXp(profile.xp);
    return { previousLevel, newLevel, leveledUp: newLevel > previousLevel };
}

function addXp(id, amount, name) {
    const profile = getProfile(id);
    const result = applyXp(profile, amount, name);
    saveProfile(profile);
    return { profile, ...result };
}

function addChatXp(id, name) {
    if (!id) return null;
    const now = Date.now();
    if (now - (chatCooldowns.get(id) || 0) < CHAT_XP_COOLDOWN_MS) return null;
    chatCooldowns.set(id, now);
    return addXp(id, CHAT_XP, name);
}

function recordGameWin(id, xp, name) {
    const profile = getProfile(id);
    profile.wins += 1;
    profile.games += 1;
    const result = applyXp(profile, xp, name);
    saveProfile(profile);
    return { profile, ...result };
}

function claimDaily(id, name) {
    const profile = getProfile(id);
    const today = dateKey();

    if (profile.lastDaily === today) {
        return { ok: false, reason: 'already_claimed', profile };
    }

    profile.streak = profile.lastDaily === previousDateKey() ? profile.streak + 1 : 1;
    profile.lastDaily = today;
    const bonus = Math.min(profile.streak - 1, DAILY_MAX_STREAK_BONUS) * DAILY_STREAK_BONUS_XP;
    const xp = DAILY_BASE_XP + bonus;
    const result = applyXp(profile, xp, name);

    saveProfile(profile);
    return { ok: true, xp, streak: profile.streak, profile, ...result };
}

function getLeaderboard(limit = 10) {
    return getAll('user_profiles')
        .map(row => {
            let data = {};
            try { data = JSON.parse(row.data) || {}; } catch (error) { data = {}; }
            return {
                id: row.id,
                name: data.name || '',
                xp: Math.max(0, Number(data.xp) || 0),
                wins: Math.max(0, Number(data.wins) || 0)
            };
        })
        .sort((a, b) => b.xp - a.xp)
        .slice(0, Math.max(1, limit));
}

function getRank(id) {
    const rows = getAll('user_profiles')
        .map(row => {
            let data = {};
            try { data = JSON.parse(row.data) || {}; } catch (error) { data = {}; }
            return { id: row.id, xp: Math.max(0, Number(data.xp) || 0) };
        })
        .sort((a, b) => b.xp - a.xp);
    const index = rows.findIndex(row => row.id === id);
    return index === -1 ? null : index + 1;
}

module.exports = {
    XP_PER_LEVEL,
    CHAT_XP,
    CHAT_XP_COOLDOWN_MS,
    getProfile,
    saveProfile,
    levelFromXp,
    xpForLevel,
    xpToNextLevel,
    getRole,
    progressBar,
    addXp,
    addChatXp,
    recordGameWin,
    claimDaily,
    getLeaderboard,
    getRank
};
