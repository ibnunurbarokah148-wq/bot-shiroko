// ==========================================
// COMMAND: GAMES & KUIS
// ==========================================
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { checkAnswer, normalizeAnswer } = require('../utils/similarity');
const xpService = require('../services/xp.service');
const boardGames = require('../services/board-games.service');

const DATA_DIR = path.join(__dirname, '..', 'config', 'game-data');
const DEFAULT_DURATION_MS = 120 * 1000;
const dataCache = new Map();
const sessions = new Map();

const GAMES = {
    tebakgambar: { file: 'tebakgambar.json', title: 'Tebak Gambar', type: 'image', xp: 35 },
    tebaklagu: { file: 'tebaklagu.json', title: 'Tebak Lagu', type: 'text', xp: 30 },
    tebaklirik: { file: 'tebaklirik.json', title: 'Tebak Lirik', type: 'text', xp: 30 },
    tebakkata: { file: 'tebakkata.json', title: 'Tebak Kata', type: 'text', xp: 25 },
    caklontong: { file: 'caklontong.json', title: 'Cak Lontong', type: 'text', xp: 30, showDescription: true },
    siapakahaku: { file: 'siapakahaku.json', title: 'Siapakah Aku', type: 'text', xp: 25 },
    asahotak: { file: 'asahotak.json', title: 'Asah Otak', type: 'text', xp: 25 },
    susunkata: { file: 'susunkata.json', title: 'Susun Kata', type: 'text', xp: 25 },
    tekateki: { file: 'tekateki.json', title: 'Teka Teki', type: 'text', xp: 25 },
    tebakhewan: { file: 'tebakhewan.json', title: 'Tebak Hewan', type: 'text', xp: 20 },
    tebakfilm: { file: 'tebakfilm.json', title: 'Tebak Film', type: 'text', xp: 20 },
    tebaktebakan: { file: 'tebaktebakan.json', title: 'Tebak-tebakan', type: 'text', xp: 25 },
    family100: { file: 'family100.json', title: 'Family 100', type: 'family', xp: 15, durationMs: 180 * 1000 }
};

function loadData(file) {
    if (!dataCache.has(file)) {
        dataCache.set(file, JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf-8')));
    }
    return dataCache.get(file);
}

function cleanText(value) {
    return String(value || '')
        .replace(/\u00e2\u20ac\u00a6|\u2026/g, '...')
        .replace(/\u00e2\u20ac\u201c|\u2013|\u2014/g, '-')
        .replace(/\u00e2\u20ac\u2122|\u2018|\u2019/g, "'")
        .replace(/\u00e2\u20ac\u0153|\u00e2\u20ac|\u201c|\u201d/g, '"')
        .trim();
}

function pickRandom(list) {
    return list[Math.floor(Math.random() * list.length)];
}

function revealText(session) {
    const item = session.item;
    if (session.def.type === 'family') return item.jawaban.join(', ');
    const description = session.def.showDescription && item.deskripsi ? `\n_${cleanText(item.deskripsi)}_` : '';
    return `*${cleanText(item.jawaban)}*${description}`;
}

function buildQuestion(def, item) {
    const duration = Math.round((def.durationMs || DEFAULT_DURATION_MS) / 1000);
    const lines = [`🎮 *${def.title}*`, ''];

    if (item.soal) lines.push(cleanText(item.soal));
    if (item.tipe) lines.push(`_Kategori: ${cleanText(item.tipe)}_`);
    if (def.type === 'family') {
        lines.push(`Terdapat *${item.jawaban.length}* jawaban.`);
    }

    lines.push('');
    lines.push(`⏱️ ${duration} detik | 🏆 +${def.xp} XP`);
    lines.push('Balas pesan ini dengan jawabanmu, atau ketik *,jawab <jawaban>*.');
    lines.push('*,hint* untuk bantuan • *,nyerah* untuk menyerah');
    return lines.join('\n');
}

async function sendQuestion(ctx, def, item) {
    const caption = buildQuestion(def, item);
    if (def.type !== 'image') {
        return ctx.sock.sendMessage(ctx.from, { text: caption }, { quoted: ctx.msg });
    }

    try {
        return await ctx.sock.sendMessage(ctx.from, { image: { url: item.img }, caption }, { quoted: ctx.msg });
    } catch (error) {
        const response = await axios.get(item.img, {
            responseType: 'arraybuffer',
            timeout: 20000,
            maxContentLength: 15 * 1024 * 1024,
            headers: { 'User-Agent': 'Mozilla/5.0' }
        });
        return ctx.sock.sendMessage(ctx.from, { image: Buffer.from(response.data), caption }, { quoted: ctx.msg });
    }
}

function clearSession(chatId) {
    const session = sessions.get(chatId);
    if (!session) return null;
    clearTimeout(session.timer);
    sessions.delete(chatId);
    return session;
}

async function startGame(ctx, gameKey) {
    const { from, reply, senderId } = ctx;
    const def = GAMES[gameKey];

    if (sessions.has(from)) {
        await reply('Nn... Masih ada soal yang belum terjawab di chat ini. Jawab dulu atau ketik *,nyerah*.');
        return true;
    }

    const data = loadData(def.file);
    let sent = null;
    let item = null;

    for (let attempt = 0; attempt < 3; attempt++) {
        try {
            item = pickRandom(data);
            sent = await sendQuestion(ctx, def, item);
            break;
        } catch (error) {
            console.warn(`[GAME] Gagal mengirim soal ${gameKey} (percobaan ${attempt + 1}):`, error.message);
        }
    }

    if (!sent || !item) {
        await reply('Nn... Gagal memuat soal game. Coba lagi beberapa saat lagi.');
        return true;
    }

    const session = {
        gameKey,
        def,
        item,
        from,
        sock: ctx.sock,
        startedBy: senderId,
        questionMessageId: sent.key?.id || null,
        hintUsed: false,
        answered: def.type === 'family' ? item.jawaban.map(() => null) : null
    };

    const duration = def.durationMs || DEFAULT_DURATION_MS;
    session.timer = setTimeout(() => { timeOutSession(from); }, duration);
    sessions.set(from, session);
    return true;
}

function timeOutSession(chatId) {
    const session = clearSession(chatId);
    if (!session) return;
    session.sock.sendMessage(chatId, {
        text: `⏰ *Waktu habis!*\nJawaban: ${revealText(session)}`
    }).catch(error => console.error('[GAME] Gagal mengirim jawaban timeout:', error.message));
}

async function handleFamilyAnswer(ctx, session, input) {
    const { senderId, msg, reply, from } = ctx;
    const item = session.item;
    const normalized = normalizeAnswer(input);

    const index = item.jawaban.findIndex((answer, i) => {
        if (session.answered[i]) return false;
        return checkAnswer(normalized, answer) === 'correct';
    });

    if (index === -1) {
        const close = item.jawaban.some((answer, i) => !session.answered[i] && checkAnswer(normalized, answer) === 'close');
        await reply(close ? '🔥 *Dikit lagi!* Coba lagi.' : '❌ *Salah!* Coba lagi atau ketik *,nyerah*.');
        return true;
    }

    session.answered[index] = senderId;
    const result = xpService.recordGameWin(senderId, session.def.xp, msg.pushName);

    const remaining = session.answered.filter(value => !value).length;
    const list = item.jawaban.map((answer, i) => {
        const answeredBy = session.answered[i];
        return answeredBy
            ? `(${i + 1}) ${answer} — @${String(answeredBy).split('@')[0]}`
            : `(${i + 1}) ${'▱'.repeat(Math.min(12, answer.length))}`;
    }).join('\n');

    const mentions = session.answered.filter(Boolean);

    if (remaining === 0) {
        clearSession(from);
        await ctx.sock.sendMessage(from, {
            text: `🎉 *SEMUA JAWABAN TERBUKA!*\n\n${list}\n\n+${session.def.xp} XP untuk @${String(senderId).split('@')[0]}`,
            mentions
        }, { quoted: msg });
        return true;
    }

    await ctx.sock.sendMessage(from, {
        text: `✅ *Benar!* +${session.def.xp} XP\n\n${list}\n\nSisa *${remaining}* jawaban.${result.leveledUp ? `\n🎉 Level up! Sekarang level ${result.newLevel}.` : ''}`,
        mentions
    }, { quoted: msg });
    return true;
}

async function handleAnswer(ctx, input) {
    const session = sessions.get(ctx.from);
    if (!session) {
        await ctx.reply('Nn... Tidak ada game yang sedang berjalan di chat ini. Mulai dengan *,game*.');
        return true;
    }

    if (session.def.type === 'family') return handleFamilyAnswer(ctx, session, input);

    const verdict = checkAnswer(input, session.item.jawaban);
    if (verdict === 'correct') {
        clearSession(ctx.from);
        const baseXp = session.hintUsed ? Math.ceil(session.def.xp / 2) : session.def.xp;
        const result = xpService.recordGameWin(ctx.senderId, baseXp, ctx.msg.pushName);
        await ctx.sock.sendMessage(ctx.from, {
            text: `✅ *Benar!* Jawaban: *${cleanText(session.item.jawaban)}*\n+${baseXp} XP${result.leveledUp ? `\n🎉 Level up! Sekarang level ${result.newLevel}.` : ''}`
        }, { quoted: ctx.msg });
        return true;
    }

    if (verdict === 'close') {
        await ctx.reply('🔥 *Dikit lagi!* Coba lagi.');
        return true;
    }

    await ctx.reply('❌ *Salah!* Coba lagi atau ketik *,nyerah*.');
    return true;
}

async function handleHint(ctx) {
    const session = sessions.get(ctx.from);
    if (!session) {
        await ctx.reply('Nn... Tidak ada game aktif. Mulai dengan *,game*.');
        return true;
    }

    session.hintUsed = true;
    const answer = cleanText(session.item.jawaban);
    let hint;

    if (session.gameKey === 'tebakgambar') {
        hint = answer.replace(/[bcdfghjklmnpqrstvwxyz]/ig, '_');
    } else {
        hint = answer.split('').map((char, index) => {
            if (char === ' ' || char === '-') return char;
            return index === 0 ? char : '_';
        }).join('');
    }

    await ctx.reply(`💡 *Hint:* \`${hint}\`\nPanjang: *${answer.length}* karakter.\nXP benar dipotong 50%.`);
    return true;
}

async function handleSurrender(ctx) {
    const session = clearSession(ctx.from);
    if (!session) {
        await ctx.reply('Nn... Tidak ada game aktif untuk diakhiri.');
        return true;
    }
    await ctx.reply(`🏳️ *Menyerah!*\nJawaban: ${revealText(session)}`);
    return true;
}

async function handleStop(ctx) {
    const session = sessions.get(ctx.from);
    if (!session) {
        await ctx.reply('Nn... Tidak ada game aktif.');
        return true;
    }
    if (session.startedBy !== ctx.senderId && !ctx.isOwner) {
        await ctx.reply('Nn... Hanya yang memulai game atau Owner yang bisa menghentikan paksa.');
        return true;
    }
    clearSession(ctx.from);
    await ctx.reply('🛑 Game dihentikan.');
    return true;
}

function gameListText() {
    const lines = Object.entries(GAMES).map(([key, def]) => `• *,${key}* — ${def.title} (+${def.xp} XP)`);
    return [
        '🎮 *GAME & KUIS SHIROKO*',
        '',
        ...lines,
        '',
        '🎲 *BOARD & MULTIPLAYER*',
        '• *,ttt* [@teman] — TicTacToe 3x3',
        '• *,suit* [batu/gunting/kertas] — Suit cepat',
        '• *,blackjack* (,hit / ,stand) — Kartu 21',
        '• *,hangman* — Tebak kata huruf demi huruf',
        '• *,math* [easy/medium/hard] — Berhitung cepat',
        '• *,cerdascermat* — Kuis pilihan ganda A/B/C/D',
        '• *,ulartangga* [@teman] — Papan visual + dadu (,lempar)',
        '• *,akinator* — Tebak tokoh lewat pertanyaan AI',
        '',
        'Cara main: ketik command game, lalu balas pesan soalnya dengan jawaban.',
        '*,hint* bantuan • *,nyerah* menyerah • *,stopgame* / *,stopboard* hentikan'
    ].join('\n');
}

async function handle(ctx) {
    const { textClean, textLower, from, isQuoted, quotedStanzaId, reply } = ctx;
    const command = textLower.split(/\s+/)[0];
    const gameKey = command.startsWith(',') ? command.slice(1) : '';

    if ([',game', ',games', ',kuis'].includes(textLower)) {
        await reply(gameListText());
        return true;
    }

    if (Object.prototype.hasOwnProperty.call(GAMES, gameKey)) {
        return startGame(ctx, gameKey);
    }

    if (textLower.startsWith(',jawab ')) {
        return handleAnswer(ctx, textClean.slice(textClean.indexOf(' ') + 1).trim());
    }

    if ([',hint', ',bantuan', ',clue'].includes(textLower)) {
        return handleHint(ctx);
    }

    if ([',nyerah', ',menyerah'].includes(textLower)) {
        return handleSurrender(ctx);
    }

    if ([',stopgame', ',tutupgame'].includes(textLower)) {
        return handleStop(ctx);
    }

    // ==========================================
    // TRUTH OR DARE (,tod, ,truth, ,dare)
    // ==========================================
    if (command === ',truth') {
        const data = loadData('truth.json');
        const q = pickRandom(data);
        await reply(`🎭 *TRUTH*\n\n"${cleanText(q)}"`);
        return true;
    }

    if (command === ',dare') {
        const data = loadData('dare.json');
        const d = pickRandom(data);
        await reply(`🔥 *DARE*\n\n"${cleanText(d)}"`);
        return true;
    }

    if (command === ',tod') {
        const isTruth = Math.random() < 0.5;
        const file = isTruth ? 'truth.json' : 'dare.json';
        const data = loadData(file);
        const item = pickRandom(data);
        await reply(`🎲 *TRUTH OR DARE (${isTruth ? 'TRUTH 🎭' : 'DARE 🔥'})*\n\n"${cleanText(item)}"`);
        return true;
    }

    // ==========================================
    // QUOTES / GOMBALAN BUCIN (,bucin)
    // ==========================================
    if ([',bucin', ',gombal', ',quotesbucin'].includes(command)) {
        const data = loadData('bucin.json');
        const quote = pickRandom(data);
        await reply(`💕 *BUCIN*\n\n"${cleanText(quote)}"`);
        return true;
    }

    const session = sessions.get(from);
    if (session && textClean && !textLower.startsWith(',') && isQuoted && quotedStanzaId === session.questionMessageId) {
        return handleAnswer(ctx, textClean);
    }

    if (await boardGames.handle(ctx)) return true;

    return false;
}

module.exports = {
    handle,
    GAMES,
    buildQuestion,
    cleanText
};
