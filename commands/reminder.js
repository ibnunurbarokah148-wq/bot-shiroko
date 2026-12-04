// ==========================================
// COMMAND: REMINDER & TODO
// ==========================================
const reminderService = require('../services/reminder.service');
const { dbTodos, dbTugas } = require('../config/db');
const { handleUserError } = require('../utils/error-handler');

const REMINDER_COMMANDS = new Set([',remind', ',reminder', ',ingatkan', ',r']);
const LEGACY_TUGAS_NOTE = '\n\n_Catatan: Fitur tugas kini terpusat di `,todo`._';
const MAX_TODO_ITEMS = 20;

function reminderUsage() {
    return [
        '⏰ *CARA PAKAI REMINDER*',
        '',
        '• `,remind 30m Meeting`',
        '• `,remind 2h Cek tugas`',
        '• `,remind 1d Bayar tagihan`',
        '',
        'Satuan: *s* detik, *m* menit, *h* jam, *d* hari (maks 7 hari).',
        '• `,remind list` — lihat pengingat aktif',
        '• `,remind hapus <kode>` — batalkan pengingat'
    ].join('\n');
}

function findReminder(userId, code) {
    const reminders = reminderService.listFor(userId);
    return reminders.find(reminder => reminder.id === code || reminder.id.endsWith(code));
}

function getTodos(userId) {
    const data = dbTodos[userId];
    if (data && Array.isArray(data.items)) return data;

    // Fallback migrasi malas bila data lama di user_tugas belum sempat dimigrasikan
    const legacy = dbTugas[userId];
    if (Array.isArray(legacy) && legacy.length > 0) {
        const migrated = {
            items: legacy
                .map(item => String(item || '').trim().slice(0, 200))
                .filter(Boolean)
                .slice(0, MAX_TODO_ITEMS)
                .map(text => ({ text, done: false, createdAt: Date.now() }))
        };
        dbTodos[userId] = migrated;
        return migrated;
    }
    return { items: [] };
}

function saveTodos(userId, data) {
    dbTodos[userId] = data;
}

function todoText(userId) {
    const data = getTodos(userId);
    if (!data.items.length) {
        return '📝 *TODO LIST*\n\nBelum ada tugas. Tambah dengan `,todo add <tugas>`.';
    }
    const lines = data.items.map((item, index) => `${index + 1}. ${item.done ? '✅' : '⬜'} ${item.text}`);
    return ['📝 *TODO LIST*', '', ...lines, '', '`,todo done <nomor>` • `,todo hapus <nomor>`'].join('\n');
}

async function handleReminder(ctx, rest) {
    const { senderId, from, reply } = ctx;

    if (!rest || ['help', 'bantuan'].includes(rest.toLowerCase())) {
        await reply(reminderUsage());
        return true;
    }

    const lowered = rest.toLowerCase();

    if (lowered === 'list' || lowered === 'daftar') {
        const reminders = reminderService.listFor(senderId);
        if (!reminders.length) {
            await reply('⏰ Belum ada pengingat aktif. Buat dengan `,remind 30m <pesan>`.');
            return true;
        }
        const lines = reminders.map((reminder, index) => {
            const code = reminder.id.slice(-6);
            return `${index + 1}. [${code}] ${reminder.message}\n   ⏳ ${reminderService.formatClock(reminder.dueAt)} (${reminderService.formatDuration(reminder.dueAt - Date.now())} lagi)`;
        });
        await reply(['⏰ *PENGINGAT AKTIF*', '', ...lines, '', 'Batalkan dengan `,remind hapus <kode>`.'].join('\n'));
        return true;
    }

    if (lowered.startsWith('hapus ') || lowered.startsWith('cancel ') || lowered.startsWith('batal ')) {
        const code = rest.split(/\s+/).slice(1).join(' ').trim();
        const reminder = findReminder(senderId, code);
        if (!reminder) {
            await reply('Nn... Pengingat tidak ditemukan. Cek dengan `,remind list`.');
            return true;
        }
        reminderService.cancelReminder(reminder.id, senderId);
        await reply(`🗑️ Pengingat *${reminder.message}* dibatalkan.`);
        return true;
    }

    const [durationArg, ...messageParts] = rest.split(/\s+/);
    const message = messageParts.join(' ').trim();
    const durationMs = reminderService.parseDuration(durationArg);

    if (!durationMs) {
        await reply('❌ Format waktu tidak valid. Pakai `10s`, `30m`, `2h`, atau `1d` (maks 7 hari).');
        return true;
    }

    if (!message) {
        await reply(reminderUsage());
        return true;
    }

    try {
        const reminder = reminderService.createReminder({
            chatId: from,
            userId: senderId,
            message,
            durationMs
        });
        await reply([
            '⏰ *PENGINGAT DIPASANG*',
            '',
            `📝 ${reminder.message}`,
            `⏳ ${reminderService.formatClock(reminder.dueAt)}`,
            `Kode: \`${reminder.id.slice(-6)}\``
        ].join('\n'));
    } catch (error) {
        await reply(handleUserError('REMINDER', error, '❌ Gagal mengatur pengingat. Pastikan format waktu benar.', { allowSafeMessage: true }));
    }
    return true;
}

async function handleTodo(ctx, rest, legacyNote = '') {
    const { senderId, reply } = ctx;
    const data = getTodos(senderId);
    const lowered = rest.toLowerCase();

    if (!rest || lowered === 'list' || lowered === 'daftar') {
        await reply(todoText(senderId) + legacyNote);
        return true;
    }

    if (lowered.startsWith('add ') || lowered.startsWith('tambah ')) {
        const text = rest.split(/\s+/).slice(1).join(' ').trim();
        if (!text) {
            await reply('❌ Tulis tugasnya. Contoh: `,todo add belajar fisika`.' + legacyNote);
            return true;
        }
        if (data.items.length >= MAX_TODO_ITEMS) {
            await reply(`❌ Maksimal ${MAX_TODO_ITEMS} tugas. Hapus beberapa dulu.`);
            return true;
        }
        data.items.push({ text: text.slice(0, 200), done: false, createdAt: Date.now() });
        saveTodos(senderId, data);
        await reply(`✅ Tugas ditambahkan: *${text}*${legacyNote}`);
        return true;
    }

    if (lowered.startsWith('done ') || lowered.startsWith('selesai ')) {
        const index = Number(rest.split(/\s+/)[1]) - 1;
        const item = data.items[index];
        if (!item) {
            await reply('❌ Nomor tugas tidak ditemukan. Lihat `,todo`.');
            return true;
        }
        item.done = !item.done;
        saveTodos(senderId, data);
        await reply(`${item.done ? '✅' : '⬜'} *${item.text}* — ${item.done ? 'selesai' : 'belum selesai'}.${legacyNote}`);
        return true;
    }

    if (lowered.startsWith('hapus ') || lowered.startsWith('delete ') || lowered.startsWith('del ')) {
        const index = Number(rest.split(/\s+/)[1]) - 1;
        const item = data.items[index];
        if (!item) {
            await reply('❌ Nomor tugas tidak ditemukan. Lihat `,todo`.');
            return true;
        }
        data.items.splice(index, 1);
        saveTodos(senderId, data);
        await reply(`🗑️ Tugas *${item.text}* dihapus.${legacyNote}`);
        return true;
    }

    if (lowered === 'reset' || lowered === 'hapus semua') {
        saveTodos(senderId, { items: [] });
        await reply('🗑️ Semua tugas dihapus.' + legacyNote);
        return true;
    }

    await reply('📝 Format: `,todo add <tugas>`, `,todo done <nomor>`, `,todo hapus <nomor>`, `,todo reset`.');
    return true;
}

async function handle(ctx) {
    const { textClean, textLower } = ctx;
    const firstToken = textLower.split(/\s+/)[0];

    if (REMINDER_COMMANDS.has(firstToken)) {
        const rest = textClean.slice(firstToken.length).trim();
        return handleReminder(ctx, rest);
    }

    if (firstToken === ',todo' || firstToken === ',todos') {
        const rest = textClean.slice(firstToken.length).trim();
        return handleTodo(ctx, rest);
    }

    // Alias kompatibilitas dari modul tugas.js lama → ,todo
    if (firstToken === ',tugas' || firstToken === ',list_tugas') {
        return handleTodo(ctx, 'list', LEGACY_TUGAS_NOTE);
    }
    if (firstToken === ',simpan_tugas') {
        const isi = textClean.slice(firstToken.length).trim();
        return handleTodo(ctx, isi ? `add ${isi}` : 'add', LEGACY_TUGAS_NOTE);
    }
    if (firstToken === ',hapus_tugas') {
        const arg = textClean.slice(firstToken.length).trim();
        return handleTodo(ctx, `hapus ${arg}`, LEGACY_TUGAS_NOTE);
    }

    return false;
}

module.exports = { handle };
