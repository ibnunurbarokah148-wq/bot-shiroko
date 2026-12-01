// ==========================================
// WEREWOLF SERVICE — Multiplayer Social Deduction Game
// ==========================================
const rooms = new Map();

const MIN_PLAYERS = 4;
const MAX_PLAYERS = 15;
const NIGHT_DURATION_MS = 60 * 1000;
const DAY_DURATION_MS = 90 * 1000;

const ROLE_META = {
    werewolf: { name: 'Werewolf', emoji: '🐺', team: 'evil', desc: 'Pilih 1 warga untuk dimangsa tiap malam dengan `,ww kill <no>`.' },
    seer: { name: 'Seer', emoji: '🔮', team: 'good', desc: 'Terawang peran 1 pemain tiap malam dengan `,ww see <no>`.' },
    guardian: { name: 'Guardian', emoji: '🛡️', team: 'good', desc: 'Lindungi 1 pemain dari serangan malam dengan `,ww protect <no>`.' },
    sorcerer: { name: 'Sorcerer', emoji: '🧙', team: 'evil', desc: 'Bantu Werewolf dengan menerawang peran/mengutuk target via `,ww curse <no>`.' },
    warga: { name: 'Warga', emoji: '🧑‍🌾', team: 'good', desc: 'Diskusikan dan vote Werewolf saat siang dengan `,ww vote <no>`.' }
};

function clearRoomTimer(room) {
    if (room && room.timer) {
        clearTimeout(room.timer);
        room.timer = null;
    }
}

function getRoom(groupJid) {
    return rooms.get(groupJid) || null;
}

function findPlayerRoom(userJid) {
    for (const room of rooms.values()) {
        if (room.players.some(p => p.id === userJid)) return room;
    }
    return null;
}

function generateRoles(count) {
    let roles = [];
    if (count <= 5) {
        roles = ['werewolf', 'seer', 'guardian'];
    } else if (count <= 8) {
        roles = ['werewolf', 'werewolf', 'seer', 'guardian', 'sorcerer'];
    } else {
        roles = ['werewolf', 'werewolf', 'werewolf', 'seer', 'guardian', 'sorcerer'];
    }
    while (roles.length < count) roles.push('warga');

    // Fisher-Yates shuffle
    for (let i = roles.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [roles[i], roles[j]] = [roles[j], roles[i]];
    }
    return roles;
}

function createRoom(groupJid, hostJid, hostName) {
    if (rooms.has(groupJid)) {
        return { ok: false, reason: 'Room Werewolf sudah ada di grup ini.' };
    }
    const room = {
        groupJid,
        hostJid,
        phase: 'lobby', // lobby | night | day | ended
        round: 0,
        players: [{
            num: 1,
            id: hostJid,
            name: hostName || hostJid.split('@')[0],
            role: null,
            alive: true
        }],
        nightActions: { kill: null, protect: null, seerDone: false, sorcererDone: false },
        votes: new Map(), // voterId -> targetNum
        timer: null,
        createdAt: Date.now()
    };
    rooms.set(groupJid, room);
    return { ok: true, room };
}

function joinRoom(groupJid, userJid, userName) {
    const room = getRoom(groupJid);
    if (!room) return { ok: false, reason: 'Belum ada room Werewolf. Buat dengan `,ww create`.' };
    if (room.phase !== 'lobby') return { ok: false, reason: 'Game sudah berjalan!' };
    if (room.players.some(p => p.id === userJid)) return { ok: false, reason: 'Kamu sudah bergabung di room ini.' };
    if (room.players.length >= MAX_PLAYERS) return { ok: false, reason: `Room penuh (maks ${MAX_PLAYERS} pemain).` };

    room.players.push({
        num: room.players.length + 1,
        id: userJid,
        name: userName || userJid.split('@')[0],
        role: null,
        alive: true
    });
    return { ok: true, room };
}

function leaveRoom(groupJid, userJid) {
    const room = getRoom(groupJid);
    if (!room) return { ok: false, reason: 'Tidak ada room aktif.' };
    if (room.phase !== 'lobby') return { ok: false, reason: 'Tidak bisa keluar saat game sudah dimulai.' };
    const idx = room.players.findIndex(p => p.id === userJid);
    if (idx === -1) return { ok: false, reason: 'Kamu tidak berada di room ini.' };
    room.players.splice(idx, 1);
    room.players.forEach((p, i) => { p.num = i + 1; });
    if (room.players.length === 0) {
        stopRoom(groupJid);
        return { ok: true, disbanded: true };
    }
    if (room.hostJid === userJid) {
        room.hostJid = room.players[0].id;
    }
    return { ok: true, room };
}

function formatPlayerList(room, showRoles = false) {
    return room.players.map(p => {
        const status = p.alive ? '🟢' : '💀';
        const roleTxt = showRoles && p.role ? ` — ${ROLE_META[p.role]?.emoji || ''} ${ROLE_META[p.role]?.name || p.role}` : '';
        return `${p.num}. ${status} ${p.name}${roleTxt}`;
    }).join('\n');
}

function checkWinner(room) {
    const alive = room.players.filter(p => p.alive);
    const wolves = alive.filter(p => p.role === 'werewolf');
    const villagers = alive.filter(p => p.role !== 'werewolf');
    if (wolves.length === 0) return 'good';
    if (wolves.length >= villagers.length) return 'evil';
    return null;
}

function schedulePhaseTimer(room, ms, fn) {
    clearRoomTimer(room);
    room.timer = setTimeout(fn, ms);
    if (typeof room.timer.unref === 'function') room.timer.unref();
}

async function beginNight(room, sock) {
    room.phase = 'night';
    room.round += 1;
    room.nightActions = { kill: null, protect: null, seerDone: false, sorcererDone: false };
    room.votes.clear();

    if (sock) {
        const aliveList = formatPlayerList(room, false);
        try {
            await sock.sendMessage(room.groupJid, {
                text: `🌙 *MALAM KE-${room.round} TIBA*\n\nSemua warga tertidur. Pemilik peran malam silakan kirim perintah lewat Japri (PM) bot (60 detik):\n• 🐺 Werewolf: \`,ww kill <no>\`\n• 🔮 Seer: \`,ww see <no>\`\n• 🛡️ Guardian: \`,ww protect <no>\`\n• 🧙 Sorcerer: \`,ww curse <no>\`\n\n*Daftar Pemain:*\n${aliveList}`
            });
        } catch {}
    }

    schedulePhaseTimer(room, NIGHT_DURATION_MS, () => {
        resolveNight(room.groupJid, sock).catch(() => {});
    });
}

async function startGame(groupJid, sock = null, { autoTimer = true } = {}) {
    const room = getRoom(groupJid);
    if (!room) return { ok: false, reason: 'Room tidak ditemukan.' };
    if (room.phase !== 'lobby') return { ok: false, reason: 'Game sudah berjalan.' };
    if (room.players.length < MIN_PLAYERS) {
        return { ok: false, reason: `Minimal ${MIN_PLAYERS} pemain untuk memulai (saat ini ${room.players.length}).` };
    }

    const roles = generateRoles(room.players.length);
    room.players.forEach((p, idx) => {
        p.role = roles[idx];
        p.alive = true;
    });

    if (sock) {
        for (const p of room.players) {
            const meta = ROLE_META[p.role];
            try {
                await sock.sendMessage(p.id, {
                    text: `🎭 *PERAN WEREWOLF KAMU*\n\n${meta.emoji} *Role:* *${meta.name}*\n📌 *Tugas:* ${meta.desc}\n\n*Nomor Kamu:* #${p.num}`
                });
            } catch {}
        }
    }

    if (autoTimer) {
        await beginNight(room, sock);
    } else {
        room.phase = 'night';
        room.round = 1;
    }

    return { ok: true, room };
}

function allNightActionsDone(room) {
    const alive = room.players.filter(p => p.alive);
    const hasWolf = alive.some(p => p.role === 'werewolf');
    const hasSeer = alive.some(p => p.role === 'seer');
    const hasGuardian = alive.some(p => p.role === 'guardian');
    const hasSorcerer = alive.some(p => p.role === 'sorcerer');

    if (hasWolf && !room.nightActions.kill) return false;
    if (hasSeer && !room.nightActions.seerDone) return false;
    if (hasGuardian && !room.nightActions.protect) return false;
    if (hasSorcerer && !room.nightActions.sorcererDone) return false;
    return true;
}

async function handleNightAction(userJid, action, targetNum, sock = null, { autoAdvance = true } = {}) {
    const room = findPlayerRoom(userJid);
    if (!room || room.phase !== 'night') {
        return { ok: false, reason: 'Saat ini bukan fase malam Werewolf aktif untukmu.' };
    }
    const actor = room.players.find(p => p.id === userJid);
    if (!actor || !actor.alive) return { ok: false, reason: 'Pemain yang sudah mati tidak bisa beraksi.' };

    const target = room.players.find(p => p.num === Number(targetNum));
    if (!target || !target.alive) return { ok: false, reason: 'Target tidak ditemukan atau sudah mati.' };

    let message = '';
    if (action === 'kill') {
        if (actor.role !== 'werewolf') return { ok: false, reason: 'Hanya Werewolf yang bisa menggunakan `kill`.' };
        if (target.role === 'werewolf') return { ok: false, reason: 'Tidak bisa memangsa sesama Werewolf.' };
        room.nightActions.kill = target.num;
        message = `🐺 Target malam ini dikunci: *#${target.num} ${target.name}*.`;
    } else if (action === 'protect') {
        if (actor.role !== 'guardian') return { ok: false, reason: 'Hanya Guardian yang bisa menggunakan `protect`.' };
        room.nightActions.protect = target.num;
        message = `🛡️ Kamu melindungi *#${target.num} ${target.name}* malam ini.`;
    } else if (action === 'see') {
        if (actor.role !== 'seer') return { ok: false, reason: 'Hanya Seer yang bisa menggunakan `see`.' };
        if (room.nightActions.seerDone) return { ok: false, reason: 'Kamu sudah menerawang malam ini.' };
        room.nightActions.seerDone = true;
        const meta = ROLE_META[target.role];
        message = `🔮 Hasil terawangan *#${target.num} ${target.name}*: ${meta.emoji} *${meta.name}* (${meta.team === 'evil' ? 'Jahat' : 'Baik'}).`;
    } else if (action === 'curse') {
        if (actor.role !== 'sorcerer') return { ok: false, reason: 'Hanya Sorcerer yang bisa menggunakan `curse`.' };
        if (room.nightActions.sorcererDone) return { ok: false, reason: 'Kamu sudah menggunakan kemampuan malam ini.' };
        room.nightActions.sorcererDone = true;
        const meta = ROLE_META[target.role];
        message = `🧙 Kamu mengintai *#${target.num} ${target.name}*: ${meta.emoji} *${meta.name}*.`;
    } else {
        return { ok: false, reason: 'Aksi malam tidak dikenal.' };
    }

    if (autoAdvance && allNightActionsDone(room)) {
        await resolveNight(room.groupJid, sock);
    }
    return { ok: true, message, room };
}

async function resolveNight(groupJid, sock = null, { autoTimer = true } = {}) {
    const room = getRoom(groupJid);
    if (!room || room.phase !== 'night') return null;
    clearRoomTimer(room);

    const killNum = room.nightActions.kill;
    const protectNum = room.nightActions.protect;
    let summary = '';

    if (killNum && killNum !== protectNum) {
        const victim = room.players.find(p => p.num === killNum);
        if (victim && victim.alive) {
            victim.alive = false;
            summary = `☀️ *PAGI HARI KE-${room.round}*\n\n💀 Tragis! *#${victim.num} ${victim.name}* (${ROLE_META[victim.role].name}) ditemukan tewas dimangsa Werewolf semalam.`;
        }
    } else if (killNum && killNum === protectNum) {
        summary = `☀️ *PAGI HARI KE-${room.round}*\n\n🛡️ Serangan Werewolf berhasil digagalkan oleh Guardian! Tidak ada korban jiwa semalam.`;
    } else {
        summary = `☀️ *PAGI HARI KE-${room.round}*\n\n🌤️ Malam berlalu dengan tenang tanpa korban.`;
    }

    const winner = checkWinner(room);
    if (winner) {
        return finishGame(room, winner, summary, sock);
    }

    room.phase = 'day';
    room.votes.clear();

    if (sock) {
        try {
            await sock.sendMessage(room.groupJid, {
                text: `${summary}\n\n🗳️ *FASE DISKUSI & VOTING (90 detik)*\nVote tersangka dengan \`,ww vote <nomor>\`:\n\n${formatPlayerList(room, false)}`
            });
        } catch {}
    }

    if (autoTimer) {
        schedulePhaseTimer(room, DAY_DURATION_MS, () => {
            resolveDay(room.groupJid, sock).catch(() => {});
        });
    }
    return { phase: 'day', summary, room };
}

async function handleVote(groupJid, userJid, targetNum, sock = null, { autoAdvance = true } = {}) {
    const room = getRoom(groupJid);
    if (!room || room.phase !== 'day') {
        return { ok: false, reason: 'Voting hanya bisa dilakukan pada fase siang.' };
    }
    const voter = room.players.find(p => p.id === userJid);
    if (!voter || !voter.alive) return { ok: false, reason: 'Hanya pemain yang masih hidup yang dapat memilih.' };
    const target = room.players.find(p => p.num === Number(targetNum));
    if (!target || !target.alive) return { ok: false, reason: 'Target vote tidak valid atau sudah mati.' };

    room.votes.set(userJid, target.num);
    const aliveCount = room.players.filter(p => p.alive).length;
    const result = { ok: true, votedFor: target, voteCount: room.votes.size, aliveCount };

    if (autoAdvance && room.votes.size >= aliveCount) {
        await resolveDay(groupJid, sock);
    }
    return result;
}

async function resolveDay(groupJid, sock = null, { autoTimer = true } = {}) {
    const room = getRoom(groupJid);
    if (!room || room.phase !== 'day') return null;
    clearRoomTimer(room);

    const tally = new Map();
    for (const targetNum of room.votes.values()) {
        tally.set(targetNum, (tally.get(targetNum) || 0) + 1);
    }

    let topNum = null;
    let topVotes = 0;
    let tied = false;
    for (const [num, count] of tally.entries()) {
        if (count > topVotes) {
            topNum = num;
            topVotes = count;
            tied = false;
        } else if (count === topVotes) {
            tied = true;
        }
    }

    let summary = '';
    if (!topNum || tied) {
        summary = '⚖️ *HASIL VOTING SIANG*\n\nVoting seri atau tidak ada suara masuk. Tidak ada yang dieksekusi hari ini.';
    } else {
        const lynched = room.players.find(p => p.num === topNum);
        if (lynched && lynched.alive) {
            lynched.alive = false;
            summary = `⚖️ *HASIL VOTING SIANG*\n\n🔥 Warga sepakat mengeksekusi *#${lynched.num} ${lynched.name}* (${topVotes} suara).\nPeran aslinya adalah: ${ROLE_META[lynched.role].emoji} *${ROLE_META[lynched.role].name}*.`;
        }
    }

    const winner = checkWinner(room);
    if (winner) {
        return finishGame(room, winner, summary, sock);
    }

    if (sock && summary) {
        try {
            await sock.sendMessage(room.groupJid, { text: summary });
        } catch {}
    }

    if (autoTimer) {
        await beginNight(room, sock);
    } else {
        room.phase = 'night';
        room.round += 1;
        room.nightActions = { kill: null, protect: null, seerDone: false, sorcererDone: false };
        room.votes.clear();
    }
    return { phase: room.phase, summary, room };
}

async function finishGame(room, winner, prefixText, sock) {
    clearRoomTimer(room);
    room.phase = 'ended';
    const winLabel = winner === 'good'
        ? '🎉 *TIM WARGA MENANG!* Semua Werewolf berhasil dilenyapkan!'
        : '🐺 *TIM WEREWOLF MENANG!* Werewolf menguasai desa!';

    const reveal = formatPlayerList(room, true);
    const fullText = `${prefixText ? `${prefixText}\n\n` : ''}${winLabel}\n\n📋 *REKAP PERAN:*\n${reveal}`;
    rooms.delete(room.groupJid);

    if (sock) {
        try {
            await sock.sendMessage(room.groupJid, { text: fullText });
        } catch {}
    }
    return { phase: 'ended', winner, text: fullText };
}

function stopRoom(groupJid) {
    const room = getRoom(groupJid);
    if (!room) return false;
    clearRoomTimer(room);
    rooms.delete(groupJid);
    return true;
}

module.exports = {
    MIN_PLAYERS,
    MAX_PLAYERS,
    ROLE_META,
    getRoom,
    findPlayerRoom,
    createRoom,
    joinRoom,
    leaveRoom,
    startGame,
    handleNightAction,
    handleVote,
    resolveNight,
    resolveDay,
    stopRoom,
    formatPlayerList
};
