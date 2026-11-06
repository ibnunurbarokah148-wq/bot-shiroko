// ==========================================
// REMINDER SERVICE — Pengingat Persisten
// ==========================================
const { getAll, getOne, upsert, deleteOne } = require('../config/database');
const { getSocket } = require('../utils/socket');

const MAX_DURATION_MS = 7 * 24 * 60 * 60 * 1000;
const MIN_DURATION_MS = 5 * 1000;
const MAX_REMINDERS_PER_USER = 10;
const RETRY_DELAY_MS = 60 * 1000;
const MAX_RETRIES = 30;

const timers = new Map();
let initialized = false;

function parseDuration(input) {
    const match = String(input || '').trim().match(/^(\d+)\s*([smhd])$/i);
    if (!match) return null;

    const value = Number(match[1]);
    if (!Number.isFinite(value) || value <= 0) return null;

    const unit = match[2].toLowerCase();
    const multiplier = { s: 1000, m: 60 * 1000, h: 60 * 60 * 1000, d: 24 * 60 * 60 * 1000 }[unit];
    const ms = value * multiplier;
    if (ms < MIN_DURATION_MS || ms > MAX_DURATION_MS) return null;
    return ms;
}

function formatDuration(ms) {
    const totalSeconds = Math.max(0, Math.floor(ms / 1000));
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const parts = [];
    if (days) parts.push(`${days} hari`);
    if (hours) parts.push(`${hours} jam`);
    if (minutes) parts.push(`${minutes} menit`);
    if (!days && !hours && seconds) parts.push(`${seconds} detik`);
    return parts.join(' ') || 'beberapa detik';
}

function formatClock(timestamp) {
    return new Date(timestamp).toLocaleString('id-ID', {
        timeZone: 'Asia/Jakarta',
        dateStyle: 'medium',
        timeStyle: 'short'
    });
}

function loadReminder(id) {
    const row = getOne('reminders', id);
    if (!row?.data) return null;
    try { return JSON.parse(row.data); } catch (error) { return null; }
}

function saveReminder(reminder) {
    upsert('reminders', { id: reminder.id, data: JSON.stringify(reminder) });
    return reminder;
}

function clearTimer(id) {
    const timer = timers.get(id);
    if (timer) clearTimeout(timer);
    timers.delete(id);
}

function schedule(reminder) {
    clearTimer(reminder.id);
    const delay = Math.max(0, Number(reminder.dueAt) - Date.now());
    const timer = setTimeout(() => { deliver(reminder.id); }, delay);
    timers.set(reminder.id, timer);
}

async function deliver(id) {
    timers.delete(id);
    const reminder = loadReminder(id);
    if (!reminder) return;

    const sock = getSocket();
    if (!sock) {
        reminder.retries = Number(reminder.retries) || 0;
        if (reminder.retries < MAX_RETRIES) {
            reminder.retries += 1;
            saveReminder(reminder);
            const timer = setTimeout(() => { deliver(reminder.id); }, RETRY_DELAY_MS);
            timers.set(reminder.id, timer);
        } else {
            console.warn(`[REMINDER] Bot offline terlalu lama, pengingat ${id} disimpan untuk percobaan berikutnya.`);
        }
        return;
    }

    try {
        await sock.sendMessage(reminder.chatId, {
            text: `🔔 *PENGINGAT*\n\nHalo @${String(reminder.userId).split('@')[0]}! Waktunya:\n> ${reminder.message}`,
            mentions: [reminder.userId]
        });
        deleteOne('reminders', reminder.id);
    } catch (error) {
        console.error(`[REMINDER] Gagal mengirim ${reminder.id}:`, error.message);
        reminder.retries = Number(reminder.retries) || 0;
        if (reminder.retries < MAX_RETRIES) {
            reminder.retries += 1;
            saveReminder(reminder);
            const timer = setTimeout(() => { deliver(reminder.id); }, RETRY_DELAY_MS);
            timers.set(reminder.id, timer);
        }
    }
}

function createReminder({ chatId, userId, message, durationMs }) {
    if (!chatId || !userId || !message) throw new Error('Data pengingat tidak lengkap.');
    if (!Number.isFinite(durationMs) || durationMs < MIN_DURATION_MS || durationMs > MAX_DURATION_MS) {
        throw new Error('Durasi pengingat tidak valid.');
    }

    const active = listFor(userId);
    if (active.length >= MAX_REMINDERS_PER_USER) {
        throw new Error(`Maksimal ${MAX_REMINDERS_PER_USER} pengingat aktif per user.`);
    }

    const now = Date.now();
    const reminder = {
        id: `rem_${now}_${Math.random().toString(36).slice(2, 7)}`,
        chatId,
        userId,
        message: String(message).slice(0, 500),
        dueAt: now + durationMs,
        createdAt: now,
        retries: 0
    };

    saveReminder(reminder);
    schedule(reminder);
    return reminder;
}

function listFor(userId) {
    return getAll('reminders')
        .map(row => {
            try { return JSON.parse(row.data); } catch (error) { return null; }
        })
        .filter(reminder => reminder && reminder.userId === userId)
        .sort((a, b) => a.dueAt - b.dueAt);
}

function cancelReminder(id, userId) {
    const reminder = loadReminder(id);
    if (!reminder || reminder.userId !== userId) return false;
    clearTimer(id);
    deleteOne('reminders', id);
    return true;
}

function init() {
    if (initialized) return;
    initialized = true;

    const reminders = getAll('reminders')
        .map(row => {
            try { return JSON.parse(row.data); } catch (error) { return null; }
        })
        .filter(Boolean);

    for (const reminder of reminders) schedule(reminder);
    if (reminders.length) console.log(`[REMINDER] ${reminders.length} pengingat dipulihkan dari database.`);
}

function stop() {
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
    initialized = false;
}

module.exports = {
    parseDuration,
    formatDuration,
    formatClock,
    createReminder,
    listFor,
    cancelReminder,
    init,
    stop,
    MAX_REMINDERS_PER_USER
};
