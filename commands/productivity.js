// ==========================================
// COMMAND: PRODUCTIVITY — Birthday, Catatan Pribadi & Broadcast Opt-In
// Handler: ,setbirthday, ,birthday, ,birthdaylist, ,catatan, ,subscribe, ,bcsub
// ==========================================
const { dbUserNotes, dbBroadcastSubs, getCoreNumber } = require('../config/db');
const { getAll } = require('../config/database');
const birthdayService = require('../services/birthday.service');
const groupService = require('../services/group.service');

const MAX_NOTES = 30;

function getUserNotes(userId) {
    const core = getCoreNumber(userId) || userId;
    const rec = dbUserNotes[core];
    return Array.isArray(rec?.items) ? rec.items : [];
}

function saveUserNotes(userId, items) {
    const core = getCoreNumber(userId) || userId;
    dbUserNotes[core] = { items: items.slice(0, MAX_NOTES), updatedAt: Date.now() };
}

async function handle(ctx) {
    const { sock, msg, from, senderId, isGroup, isOwner, textClean, textLower, reply } = ctx;
    const parts = textClean.trim().split(/\s+/);
    const cmd = (parts[0] || '').toLowerCase();
    const body = textClean.slice(cmd.length).trim();

    // ==========================================
    // BIRTHDAY
    // ==========================================
    if ([',setbirthday', ',setultah'].includes(cmd)) {
        const parsed = birthdayService.parseBirthdayInput(body);
        if (!parsed) {
            await reply('🎂 Format: *,setbirthday DD-MM*\nContoh: *,setbirthday 25-12*');
            return true;
        }
        const rec = birthdayService.setBirthday(
            senderId,
            parsed.day,
            parsed.month,
            msg?.pushName || '',
            isGroup ? from : ''
        );
        const monthName = birthdayService.MONTHS_ID[rec.month - 1];
        await reply(`✅ Tanggal ulang tahunmu disimpan: *${rec.day} ${monthName}*.\nShiroko akan mengucapkan selamat saat hari spesialmu tiba! 🎂`);
        return true;
    }

    if ([',birthday', ',ultah'].includes(cmd)) {
        const target = ctx.mentionedJid?.[0] || ctx.quotedParticipant || senderId;
        const info = birthdayService.getBirthday(target);
        if (!info) {
            const msgText = target === senderId
                ? '🎂 Kamu belum mengatur ulang tahun. Gunakan *,setbirthday DD-MM*.'
                : '🎂 User tersebut belum mengatur tanggal ulang tahun.';
            await reply(msgText);
            return true;
        }
        const statusLine = info.isToday
            ? '🎉 *HARI INI ULANG TAHUNNYA!*'
            : `⏳ *${info.daysLeft} hari lagi*`;
        await sock.sendMessage(from, {
            text: `🎂 *INFO ULANG TAHUN*\n\n• *User:* @${target.split('@')[0]}\n• *Tanggal:* ${info.day} ${info.monthName}\n• ${statusLine}`,
            mentions: [target]
        }, { quoted: msg });
        return true;
    }

    if ([',birthdaylist', ',listultah'].includes(cmd)) {
        const list = birthdayService.listGroupBirthdays(isGroup ? from : '').slice(0, 20);
        if (!list.length) {
            await reply('🎂 Belum ada data ulang tahun tercatat di sini. Daftar dengan *,setbirthday DD-MM*.');
            return true;
        }
        const lines = list.map((b, i) => `${i + 1}. *${b.name}* — ${b.day} ${b.monthName} (${b.daysLeft === 0 ? '🎉 Hari ini!' : `${b.daysLeft} hari lagi`})`);
        await reply(`🎂 *DAFTAR ULANG TAHUN TERDEKAT*\n\n${lines.join('\n')}`);
        return true;
    }

    // ==========================================
    // CATATAN PRIBADI (,catatan / ,note / ,notes)
    // ==========================================
    if ([',catatan', ',note', ',notes'].includes(cmd)) {
        const notes = getUserNotes(senderId);
        const sub = (parts[1] || '').toLowerCase();
        const rest = textClean.slice(cmd.length).trim().slice(sub.length).trim();

        if (!sub || sub === 'list' || sub === 'daftar') {
            if (!notes.length) {
                await reply('📒 *CATATAN PRIBADI*\n\nBelum ada catatan.\n• *,catatan add Judul | Isi catatan*\n• *,catatan baca <nomor|judul>*\n• *,catatan edit <nomor> | <isi baru>*\n• *,catatan hapus <nomor>*');
                return true;
            }
            const lines = notes.map((n, i) => `${i + 1}. *${n.title}* _(${n.content.slice(0, 40)}${n.content.length > 40 ? '...' : ''})_`);
            await reply(`📒 *CATATAN PRIBADI (${notes.length}/${MAX_NOTES})*\n\n${lines.join('\n')}\n\nBaca detail: *,catatan baca <nomor>*`);
            return true;
        }

        if (sub === 'add' || sub === 'tambah') {
            if (notes.length >= MAX_NOTES) {
                await reply(`📒 Maksimal ${MAX_NOTES} catatan pribadi tercapai. Hapus catatan lama dengan *,catatan hapus <nomor>*.`);
                return true;
            }
            const sep = rest.indexOf('|');
            if (sep === -1) {
                await reply('Format: *,catatan add <judul> | <isi catatan>*');
                return true;
            }
            const title = rest.slice(0, sep).trim().slice(0, 80);
            const content = rest.slice(sep + 1).trim().slice(0, 1500);
            if (!title || !content) {
                await reply('Judul dan isi catatan tidak boleh kosong.');
                return true;
            }
            notes.push({ title, content, createdAt: Date.now(), updatedAt: Date.now() });
            saveUserNotes(senderId, notes);
            await reply(`✅ Catatan *${title}* disimpan (#${notes.length}).`);
            return true;
        }

        if (sub === 'baca' || sub === 'read' || sub === 'lihat') {
            if (!rest) { await reply('Format: *,catatan baca <nomor|judul>*'); return true; }
            const idx = parseInt(rest, 10) - 1;
            const note = Number.isInteger(idx) && notes[idx]
                ? notes[idx]
                : notes.find(n => n.title.toLowerCase().includes(rest.toLowerCase()));
            if (!note) { await reply(`📒 Catatan "${rest}" tidak ditemukan.`); return true; }
            await reply(`📒 *${note.title}*\n\n${note.content}`);
            return true;
        }

        if (sub === 'edit' || sub === 'ubah') {
            const sep = rest.indexOf('|');
            if (sep === -1) { await reply('Format: *,catatan edit <nomor> | <isi baru>*'); return true; }
            const idx = parseInt(rest.slice(0, sep).trim(), 10) - 1;
            const newContent = rest.slice(sep + 1).trim().slice(0, 1500);
            if (!Number.isInteger(idx) || !notes[idx] || !newContent) {
                await reply('Nomor catatan tidak valid atau isi baru kosong.');
                return true;
            }
            notes[idx].content = newContent;
            notes[idx].updatedAt = Date.now();
            saveUserNotes(senderId, notes);
            await reply(`✅ Catatan *${notes[idx].title}* berhasil diperbarui.`);
            return true;
        }

        if (sub === 'hapus' || sub === 'del' || sub === 'delete') {
            const idx = parseInt(rest, 10) - 1;
            if (!Number.isInteger(idx) || !notes[idx]) {
                await reply('Format: *,catatan hapus <nomor>*');
                return true;
            }
            const [removed] = notes.splice(idx, 1);
            saveUserNotes(senderId, notes);
            await reply(`🗑️ Catatan *${removed.title}* dihapus.`);
            return true;
        }

        await reply('Sub-perintah tidak dikenal. Gunakan *,catatan list/add/baca/edit/hapus*.');
        return true;
    }

    // ==========================================
    // BROADCAST OPT-IN (,subscribe & ,bcsub)
    // ==========================================
    if (cmd === ',subscribe') {
        const targetId = from;
        if (isGroup && !isOwner) {
            const isAdmin = await groupService.isAdmin(sock, from, senderId).catch(() => false);
            if (!isAdmin) { await reply('❌ Hanya admin grup yang bisa mengatur langganan broadcast.'); return true; }
        }
        const arg = body.toLowerCase();
        const cur = Boolean(dbBroadcastSubs[targetId]?.enabled);
        if (arg === 'off' || arg === 'stop') {
            delete dbBroadcastSubs[targetId];
            await reply('🔕 Langganan info & broadcast Shiroko di chat ini telah *dinonaktifkan*.');
            return true;
        }
        if (arg === 'on' || !arg) {
            const next = arg === 'on' ? true : !cur;
            if (next) {
                dbBroadcastSubs[targetId] = { enabled: true, chatId: targetId, updatedAt: Date.now(), by: senderId };
                await reply('🔔 Chat ini sekarang *berlangganan* pengumuman resmi Bot Shiroko!');
            } else {
                delete dbBroadcastSubs[targetId];
                await reply('🔕 Langganan info & broadcast Shiroko di chat ini telah *dinonaktifkan*.');
            }
            return true;
        }
        await reply(`Status langganan: *${cur ? 'AKTIF' : 'NONAKTIF'}*\nGunakan *,subscribe on* atau *,subscribe off*.`);
        return true;
    }

    if (cmd === ',bcsub') {
        if (!isOwner) { await reply('Nn... Khusus Owner.'); return true; }
        const message = body || (ctx.isQuoted ? ctx.quotedText : '');
        if (!message) {
            await reply('📢 Format: *,bcsub <pesan pengumuman>*');
            return true;
        }
        const subs = getAll('broadcast_subs').map(row => {
            try { return JSON.parse(row.data); } catch { return null; }
        }).filter(s => s && s.enabled && s.chatId);

        if (!subs.length) {
            await reply('📢 Belum ada grup/chat yang mengaktifkan *,subscribe*.');
            return true;
        }

        await reply(`📢 Mengirim broadcast ke *${subs.length}* pelanggan opt-in...`);
        let ok = 0;
        let fail = 0;
        for (let i = 0; i < subs.length; i++) {
            try {
                await sock.sendMessage(subs[i].chatId, { text: `📢 *PENGUMUMAN SHIROKO*\n\n${message}` });
                ok++;
            } catch {
                fail++;
            }
            if (i < subs.length - 1) {
                await new Promise(r => setTimeout(r, 2500));
            }
        }
        await reply(`✅ Broadcast selesai!\n• Berhasil: *${ok}*\n• Gagal: *${fail}*`);
        return true;
    }

    return false;
}

module.exports = { handle, getUserNotes, saveUserNotes };
