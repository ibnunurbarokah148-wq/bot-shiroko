// ==========================================
// COMMAND: WEREWOLF MULTIPLAYER (,ww / ,werewolf)
// ==========================================
const ww = require('../services/werewolf.service');

function wwHelpText() {
    return [
        '🐺 *WEREWOLF MULTIPLAYER SHIROKO*',
        '',
        '• `,ww create` — buat room baru di grup',
        '• `,ww join` — gabung ke room (min 4 pemain)',
        '• `,ww leave` — keluar dari lobby',
        '• `,ww start` — mulai permainan',
        '• `,ww player` — lihat daftar pemain',
        '• `,ww vote <no>` — vote tersangka saat siang',
        '• `,ww status` — cek fase permainan',
        '• `,ww stop` — hentikan sesi Werewolf',
        '',
        '*Perintah Malam (via Japri/PM ke Bot):*',
        '• `,ww kill <no>` (Werewolf)',
        '• `,ww see <no>` (Seer)',
        '• `,ww protect <no>` (Guardian)',
        '• `,ww curse <no>` (Sorcerer)'
    ].join('\n');
}

async function handle(ctx) {
    const { sock, msg, from, senderId, isGroup, textClean, textLower, reply } = ctx;
    const parts = textClean.trim().split(/\s+/);
    const cmd = (parts[0] || '').toLowerCase();
    if (cmd !== ',ww' && cmd !== ',werewolf') return false;

    const sub = (parts[1] || '').toLowerCase();
    const arg = parts[2] || '';
    const senderName = msg?.pushName || senderId.split('@')[0];

    if (!sub || sub === 'rules' || sub === 'help') {
        await reply(wwHelpText());
        return true;
    }

    // Night actions can be sent from PM (or group)
    if (['kill', 'see', 'protect', 'curse'].includes(sub)) {
        const res = await ww.handleNightAction(senderId, sub, arg, sock);
        await reply(res.ok ? res.message : `❌ ${res.reason}`);
        return true;
    }

    if (!isGroup) {
        await reply('🐺 Perintah lobby & voting Werewolf dijalankan di dalam grup! (Gunakan Japri hanya untuk aksi malam: `,ww kill/see/protect/curse <no>`).');
        return true;
    }

    if (sub === 'create') {
        const res = ww.createRoom(from, senderId, senderName);
        if (!res.ok) { await reply(`❌ ${res.reason}`); return true; }
        await reply(`🐺 *ROOM WEREWOLF DIBUAT!*\n\nHost: *${senderName}*\nKetik *,ww join* untuk bergabung (minimal ${ww.MIN_PLAYERS} pemain), lalu *,ww start* untuk mulai.`);
        return true;
    }

    if (sub === 'join') {
        const res = ww.joinRoom(from, senderId, senderName);
        if (!res.ok) { await reply(`❌ ${res.reason}`); return true; }
        await reply(`✅ *${senderName}* bergabung! (${res.room.players.length}/${ww.MAX_PLAYERS} pemain)\n\n${ww.formatPlayerList(res.room)}`);
        return true;
    }

    if (sub === 'leave') {
        const res = ww.leaveRoom(from, senderId);
        if (!res.ok) { await reply(`❌ ${res.reason}`); return true; }
        await reply(res.disbanded ? '🗑️ Room Werewolf dibubarkan karena tidak ada pemain tersisa.' : `👋 *${senderName}* keluar dari lobby.`);
        return true;
    }

    if (sub === 'player' || sub === 'list') {
        const room = ww.getRoom(from);
        if (!room) { await reply('Belum ada room Werewolf di grup ini. Buat dengan `,ww create`.'); return true; }
        await reply(`📋 *PEMAIN WEREWOLF (${room.players.length})*\n\n${ww.formatPlayerList(room)}`);
        return true;
    }

    if (sub === 'status') {
        const room = ww.getRoom(from);
        if (!room) { await reply('Tidak ada room Werewolf aktif di grup ini.'); return true; }
        await reply(`🐺 *STATUS WEREWOLF*\nFase: *${room.phase.toUpperCase()}* | Ronde: *${room.round}*\n\n${ww.formatPlayerList(room)}`);
        return true;
    }

    if (sub === 'start') {
        const res = await ww.startGame(from, sock);
        if (!res.ok) { await reply(`❌ ${res.reason}`); return true; }
        await reply(`🎮 *WEREWOLF DIMULAI!* (${res.room.players.length} pemain)\nPeran rahasia sudah dikirim ke chat pribadi (PM) masing-masing.`);
        return true;
    }

    if (sub === 'vote') {
        const res = await ww.handleVote(from, senderId, arg, sock);
        if (!res.ok) { await reply(`❌ ${res.reason}`); return true; }
        await reply(`🗳️ *${senderName}* memilih *#${res.votedFor.num} ${res.votedFor.name}* (${res.voteCount}/${res.aliveCount} suara).`);
        return true;
    }

    if (sub === 'stop') {
        const ok = ww.stopRoom(from);
        await reply(ok ? '🛑 Sesi Werewolf di grup ini dihentikan.' : 'Tidak ada sesi Werewolf aktif.');
        return true;
    }

    await reply(wwHelpText());
    return true;
}

module.exports = { handle, wwHelpText };
