// ==========================================
// COMMAND: REMINDER & TODO
// ==========================================
const reminderService = require('../services/reminder.service');
const { dbTodos } = require('../config/db');

const REMINDER_COMMANDS = new Set(['!remind', '!reminder', '!ingatkan', '!r', ',remind', ',reminder', ',ingatkan', ',r']);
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
    if (!data || !Array.isArray(data.items)) return { items: [] };
    return data;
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
        await reply(`❌ ${error.message}`);
    }
    return true;
}

async function handleTodo(ctx, rest) {
    const { senderId, reply } = ctx;
    const data = getTodos(senderId);
    const lowered = rest.toLowerCase();

    if (!rest || lowered === 'list' || lowered === 'daftar') {
        await reply(todoText(senderId));
        return true;
    }

    if (lowered.startsWith('add ') || lowered.startsWith('tambah ')) {
        const text = rest.split(/\s+/).slice(1).join(' ').trim();
        if (!text) {
            await reply('❌ Tulis tugasnya. Contoh: `,todo add belajar fisika`.');
            return true;
        }
        if (data.items.length >= MAX_TODO_ITEMS) {
            await reply(`❌ Maksimal ${MAX_TODO_ITEMS} tugas. Hapus beberapa dulu.`);
            return true;
        }
        data.items.push({ text: text.slice(0, 200), done: false, createdAt: Date.now() });
        saveTodos(senderId, data);
        await reply(`✅ Tugas ditambahkan: *${text}*`);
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
        await reply(`${item.done ? '✅' : '⬜'} *${item.text}* — ${item.done ? 'selesai' : 'belum selesai'}.`);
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
        await reply(`🗑️ Tugas *${item.text}* dihapus.`);
        return true;
    }

    if (lowered === 'reset' || lowered === 'hapus semua') {
        saveTodos(senderId, { items: [] });
        await reply('🗑️ Semua tugas dihapus.');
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

    if (firstToken === '!todo' || firstToken === '!todos' || firstToken === ',todo' || firstToken === ',todos') {
        const rest = textClean.slice(firstToken.length).trim();
        return handleTodo(ctx, rest);
    }

    return false;
}

module.exports = { handle };
