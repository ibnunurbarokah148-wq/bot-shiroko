// ==========================================
// BOARD & MULTIPLAYER GAMES SERVICE
// TicTacToe, Suit, Blackjack, Hangman, Math, Cerdas Cermat, Ular Tangga, Akinator
// ==========================================
const xpService = require('./xp.service');
const canvasService = require('./canvas.service');
const AIProvider = require('./ai/AIProvider');
const { sendButtonsSafe } = require('../utils/interactive');

const sessions = new Map(); // key: chatId

const HANGMAN_WORDS = [
    'ALGORITMA', 'SHIROKO', 'KIVOTOS', 'JAVASCRIPT', 'PESAWAT', 'INDONESIA',
    'MINECRAFT', 'ASTRONOMI', 'TEKNOLOGI', 'UNIVERSITAS', 'MATEMATIKA',
    'KOMPUTER', 'PROGRAMMER', 'WHATSAPP', 'DISCIPLINE', 'PERPUSTAKAAN'
];

const TRIVIA_BANK = [
    { q: 'Planet terbesar di tata surya kita adalah...', options: ['Mars', 'Jupiter', 'Saturnus', 'Neptunus'], ans: 'B' },
    { q: 'Bahasa pemrograman yang berjalan native di browser selain WebAssembly adalah...', options: ['Python', 'JavaScript', 'C++', 'Rust'], ans: 'B' },
    { q: 'Ibu kota negara Jepang sebelum Tokyo adalah...', options: ['Osaka', 'Sapporo', 'Kyoto', 'Nagoya'], ans: 'C' },
    { q: 'Simbol kimia untuk unsur Emas adalah...', options: ['Ag', 'Fe', 'Au', 'Cu'], ans: 'C' },
    { q: 'Proklamasi Kemerdekaan Indonesia dibacakan pada tahun...', options: ['1944', '1945', '1946', '1949'], ans: 'B' },
    { q: 'Gunung tertinggi di Pulau Jawa adalah...', options: ['Gunung Merapi', 'Gunung Semeru', 'Gunung Slamet', 'Gunung Arjuno'], ans: 'B' },
    { q: 'Port default protokol HTTPS adalah...', options: ['21', '80', '443', '8080'], ans: 'C' },
    { q: 'Satuan SI untuk hambatan listrik adalah...', options: ['Volt', 'Ampere', 'Watt', 'Ohm'], ans: 'D' }
];

const SNAKES = { 98: 79, 95: 75, 92: 73, 87: 24, 62: 19, 54: 34, 17: 7 };
const LADDERS = { 4: 14, 9: 31, 20: 38, 28: 84, 40: 59, 51: 67, 63: 81, 71: 91 };

const AKINATOR_FIRST_QUESTION = 'Apakah tokoh yang kamu pikirkan adalah karakter fiksi (anime/game/kartun/film)?';

function normalizeAkinatorAnswer(rawText) {
    const clean = String(rawText || '').trim().toLowerCase().replace(/[.!,?]+$/g, '');
    if (['batal', 'stop', 'keluar', 'quit', 'exit', 'nyerah'].includes(clean)) return 'batal';
    if (['ya', 'iya', 'y', 'yes', 'benar', 'bener', 'betul', 'yep'].includes(clean)) return 'ya';
    if (['tidak', 'tdk', 'gak', 'ga', 'nggak', 'ngga', 'enggak', 'no', 'n', 'bukan', 'salah'].includes(clean)) return 'tidak';
    if (['mungkin', 'mungkin ya', 'mungkin tidak', 'tidak tahu', 'gatau', 'gak tau', 'ga tau', 'entah', 'ragu', 'bisa jadi', 'kayaknya'].includes(clean)) return 'mungkin';
    return null;
}

function parseAkinatorJson(raw) {
    const cleaned = String(raw || '').replace(/```json/gi, '').replace(/```/g, '').trim();
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
        return JSON.parse(match[0]);
    } catch {
        return null;
    }
}

function clearSession(chatId) {
    const s = sessions.get(chatId);
    if (s?.timer) clearTimeout(s.timer);
    sessions.delete(chatId);
}

function scheduleExpiry(chatId, ms = 5 * 60 * 1000) {
    const s = sessions.get(chatId);
    if (!s) return;
    if (s.timer) clearTimeout(s.timer);
    s.timer = setTimeout(() => {
        if (sessions.get(chatId) === s) sessions.delete(chatId);
    }, ms);
    if (typeof s.timer.unref === 'function') s.timer.unref();
}

// ---------- TICTACTOE ----------
function formatTttBoard(board) {
    const mapCell = (v, i) => (v === 'X' ? '❌' : v === 'O' ? '⭕' : `${i + 1}️⃣`);
    return [
        `${mapCell(board[0], 0)} ${mapCell(board[1], 1)} ${mapCell(board[2], 2)}`,
        `${mapCell(board[3], 3)} ${mapCell(board[4], 4)} ${mapCell(board[5], 5)}`,
        `${mapCell(board[6], 6)} ${mapCell(board[7], 7)} ${mapCell(board[8], 8)}`
    ].join('\n');
}

function checkTttWinner(board) {
    const lines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
    for (const [a, b, c] of lines) {
        if (board[a] && board[a] === board[b] && board[a] === board[c]) return board[a];
    }
    return board.every(Boolean) ? 'DRAW' : null;
}

function pickBotTttMove(board) {
    const empties = board.map((v, i) => (v ? -1 : i)).filter(i => i >= 0);
    for (const idx of empties) {
        const copy = [...board]; copy[idx] = 'O';
        if (checkTttWinner(copy) === 'O') return idx;
    }
    for (const idx of empties) {
        const copy = [...board]; copy[idx] = 'X';
        if (checkTttWinner(copy) === 'X') return idx;
    }
    if (!board[4]) return 4;
    return empties[Math.floor(Math.random() * empties.length)];
}

// ---------- BLACKJACK ----------
function drawCard() {
    const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
    const suits = ['♠️', '♥️', '♦️', '♣️'];
    const rank = ranks[Math.floor(Math.random() * ranks.length)];
    const suit = suits[Math.floor(Math.random() * suits.length)];
    return { rank, suit, label: `${rank}${suit}` };
}

function handValue(cards) {
    let total = 0;
    let aces = 0;
    for (const c of cards) {
        if (c.rank === 'A') { total += 11; aces += 1; }
        else if (['J', 'Q', 'K'].includes(c.rank)) total += 10;
        else total += Number(c.rank);
    }
    while (total > 21 && aces > 0) { total -= 10; aces -= 1; }
    return total;
}

// ---------- HANGMAN ----------
function renderHangmanState(word, guessed) {
    const masked = [...word].map(ch => (guessed.has(ch) ? ch : '_')).join(' ');
    const won = ![...word].some(ch => !guessed.has(ch));
    return { masked, won };
}

// ---------- MATH CHALLENGE ----------
function createMathProblem(difficulty = 'medium') {
    const diff = ['easy', 'medium', 'hard'].includes(difficulty) ? difficulty : 'medium';
    const max = diff === 'easy' ? 20 : diff === 'hard' ? 120 : 50;
    const a = Math.floor(Math.random() * max) + 2;
    const b = Math.floor(Math.random() * max) + 2;
    const ops = diff === 'easy' ? ['+', '-'] : ['+', '-', '*'];
    const op = ops[Math.floor(Math.random() * ops.length)];
    const ans = op === '+' ? a + b : op === '-' ? a - b : a * b;
    return { question: `${a} ${op} ${b} = ?`, answer: String(ans), xp: diff === 'hard' ? 35 : diff === 'easy' ? 15 : 25 };
}

async function handle(ctx) {
    const { sock, from, senderId, textClean, textLower, reply, msg, mentionedJid } = ctx;
    const parts = textClean.trim().split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const args = parts.slice(1);

    // Stop board game
    if ([',stopboard', ',stopttt', ',stopbj', ',stopular'].includes(cmd)) {
        if (!sessions.has(from)) { await reply('Nn... Tidak ada board game aktif di chat ini.'); return true; }
        clearSession(from);
        await reply('🛑 Board game dihentikan.');
        return true;
    }

    // 1. TICTACTOE (,ttt [@user])
    if (cmd === ',ttt') {
        if (sessions.has(from)) { await reply('🎮 Masih ada board game aktif di chat ini. Selesaikan dulu atau ketik *,stopboard*.'); return true; }
        const opponent = mentionedJid?.[0] && mentionedJid[0] !== senderId ? mentionedJid[0] : 'BOT';
        const session = {
            type: 'ttt',
            board: Array(9).fill(null),
            playerX: senderId,
            playerO: opponent,
            turn: 'X'
        };
        sessions.set(from, session);
        scheduleExpiry(from);
        const oppLabel = opponent === 'BOT' ? 'Shiroko Bot (⭕)' : `@${opponent.split('@')[0]} (⭕)`;
        await sock.sendMessage(from, {
            text: `❌⭕ *TICTACTOE*\n❌: @${senderId.split('@')[0]}\n⭕: ${oppLabel}\n\n${formatTttBoard(session.board)}\n\nGiliran *❌* — balas dengan angka *1 - 9*!`,
            mentions: opponent === 'BOT' ? [senderId] : [senderId, opponent]
        }, { quoted: msg });
        return true;
    }

    // 2. SUIT (,suit [batu|gunting|kertas])
    if (cmd === ',suit') {
        const pick = (args[0] || '').toLowerCase();
        const valid = ['batu', 'gunting', 'kertas'];
        if (!valid.includes(pick)) {
            await sendButtonsSafe(sock, from, {
                title: '✊✌️✋ SUIT SHIROKO',
                text: 'Pilih gerakanmu:',
                buttons: [
                    { id: ',suit batu', text: '✊ Batu' },
                    { id: ',suit gunting', text: '✌️ Gunting' },
                    { id: ',suit kertas', text: '✋ Kertas' }
                ],
                quoted: msg
            });
            return true;
        }
        const botPick = valid[Math.floor(Math.random() * valid.length)];
        const icon = { batu: '✊', gunting: '✌️', kertas: '✋' };
        let status = 'SERI 🤝';
        let xpGain = 5;
        if ((pick === 'batu' && botPick === 'gunting') || (pick === 'gunting' && botPick === 'kertas') || (pick === 'kertas' && botPick === 'batu')) {
            status = 'MENANG! 🎉 (+15 XP)';
            xpGain = 15;
            xpService.recordGameWin(senderId, xpGain, msg.pushName);
        } else if (pick !== botPick) {
            status = 'KALAH 😅';
            xpGain = 0;
        }
        await reply(`✊✌️✋ *HASIL SUIT*\n\nKamu: ${icon[pick]} *${pick}*\nShiroko: ${icon[botPick]} *${botPick}*\n\nHasil: *${status}*`);
        return true;
    }

    // 3. BLACKJACK (,blackjack, ,hit, ,stand)
    if (cmd === ',blackjack' || cmd === ',bj') {
        if (sessions.has(from)) { await reply('🎮 Masih ada game aktif di chat ini. Ketik *,stopboard* untuk mereset.'); return true; }
        const player = [drawCard(), drawCard()];
        const dealer = [drawCard(), drawCard()];
        const pVal = handValue(player);
        const session = { type: 'blackjack', owner: senderId, player, dealer };

        if (pVal === 21) {
            xpService.recordGameWin(senderId, 35, msg.pushName);
            await reply(`🃏 *BLACKJACK!*\nKartu Kamu: ${player.map(c => c.label).join(' ')} (*21*)\nKartu Bandar: ${dealer.map(c => c.label).join(' ')}\n\n🎉 Natural Blackjack! *+35 XP*`);
            return true;
        }
        sessions.set(from, session);
        scheduleExpiry(from);
        await sendButtonsSafe(sock, from, {
            title: '🃏 BLACKJACK 21',
            text: `Kartu Kamu: ${player.map(c => c.label).join(' ')} (Total: *${pVal}*)\nKartu Bandar: ${dealer[0].label} ❓\n\nPilih *,hit* untuk tambah kartu atau *,stand* untuk bertahan.`,
            buttons: [
                { id: ',hit', text: '🃏 Hit' },
                { id: ',stand', text: '✋ Stand' }
            ],
            quoted: msg
        });
        return true;
    }

    if (cmd === ',hit' || cmd === ',stand') {
        const s = sessions.get(from);
        if (!s || s.type !== 'blackjack') { await reply('Nn... Tidak ada sesi Blackjack aktif. Mulai dengan *,blackjack*.'); return true; }
        if (s.owner !== senderId) { await reply('Nn... Ini sesi Blackjack milik pemain lain.'); return true; }

        if (cmd === ',hit') {
            s.player.push(drawCard());
            const pVal = handValue(s.player);
            if (pVal > 21) {
                clearSession(from);
                await reply(`🃏 *BUST! (${pVal})*\nKartu Kamu: ${s.player.map(c => c.label).join(' ')}\nKamu melebihi 21 dan kalah!`);
                return true;
            }
            scheduleExpiry(from);
            await sendButtonsSafe(sock, from, {
                title: '🃏 BLACKJACK 21',
                text: `Kartu Kamu: ${s.player.map(c => c.label).join(' ')} (Total: *${pVal}*)\nKartu Bandar: ${s.dealer[0].label} ❓`,
                buttons: [
                    { id: ',hit', text: '🃏 Hit' },
                    { id: ',stand', text: '✋ Stand' }
                ],
                quoted: msg
            });
            return true;
        }

        // ,stand
        clearSession(from);
        while (handValue(s.dealer) < 17) s.dealer.push(drawCard());
        const pVal = handValue(s.player);
        const dVal = handValue(s.dealer);
        let outcome = 'SERI 🤝';
        if (dVal > 21 || pVal > dVal) {
            outcome = 'MENANG! 🎉 (+25 XP)';
            xpService.recordGameWin(senderId, 25, msg.pushName);
        } else if (pVal < dVal) {
            outcome = 'KALAH 😅';
        }
        await reply(`🃏 *HASIL BLACKJACK*\n\nKamu (${pVal}): ${s.player.map(c => c.label).join(' ')}\nBandar (${dVal}): ${s.dealer.map(c => c.label).join(' ')}\n\nHasil: *${outcome}*`);
        return true;
    }

    // 4. HANGMAN (,hangman)
    if (cmd === ',hangman') {
        if (sessions.has(from)) { await reply('🎮 Masih ada game aktif di chat ini. Ketik *,stopboard* untuk mereset.'); return true; }
        const word = HANGMAN_WORDS[Math.floor(Math.random() * HANGMAN_WORDS.length)];
        const session = { type: 'hangman', word, guessed: new Set(), lives: 6 };
        sessions.set(from, session);
        scheduleExpiry(from);
        const { masked } = renderHangmanState(word, session.guessed);
        await reply(`🪢 *HANGMAN*\n\nKata: \`${masked}\` (${word.length} huruf)\nNyawa: ❤️ x${session.lives}\n\nBalas dengan *1 huruf* (A-Z) untuk menebak!`);
        return true;
    }

    // 5. MATH CHALLENGE (,math [easy|medium|hard])
    if (cmd === ',math') {
        if (sessions.has(from)) { await reply('🎮 Masih ada game aktif di chat ini.'); return true; }
        const prob = createMathProblem((args[0] || 'medium').toLowerCase());
        sessions.set(from, { type: 'math', ...prob });
        scheduleExpiry(from, 60 * 1000);
        await reply(`🧮 *TANTANGAN BERHITUNG*\n\n*${prob.question}*\n\n⏱️ 60 detik | 🏆 +${prob.xp} XP\nBalas langsung dengan angkanya!`);
        return true;
    }

    // 6. CERDAS CERMAT (,cerdascermat)
    if (cmd === ',cerdascermat') {
        if (sessions.has(from)) { await reply('🎮 Masih ada game aktif di chat ini.'); return true; }
        const item = TRIVIA_BANK[Math.floor(Math.random() * TRIVIA_BANK.length)];
        sessions.set(from, { type: 'cerdascermat', item });
        scheduleExpiry(from, 90 * 1000);
        const letters = ['A', 'B', 'C', 'D'];
        const text = `🎓 *CERDAS CERMAT*\n\n${item.q}\n\n${item.options.map((o, i) => `*${letters[i]}.* ${o}`).join('\n')}\n\nJawab dengan mengetik *A*, *B*, *C*, atau *D*!`;
        await sendButtonsSafe(sock, from, {
            title: '🎓 CERDAS CERMAT',
            text,
            buttons: letters.map(l => ({ id: l, text: l })),
            quoted: msg,
            fallbackText: text
        });
        return true;
    }

    // 7. ULAR TANGGA (,ulartangga, ,lempar)
    if (cmd === ',ulartangga') {
        if (sessions.has(from)) { await reply('🎲 Masih ada game aktif di chat ini. Ketik *,stopboard* untuk mereset.'); return true; }
        const players = [{ jid: senderId, name: msg.pushName || 'Pemain 1', pos: 1 }];
        if (mentionedJid?.length) {
            for (const m of mentionedJid.slice(0, 3)) {
                if (m !== senderId) players.push({ jid: m, name: m.split('@')[0], pos: 1 });
            }
        } else {
            players.push({ jid: 'BOT', name: 'Shiroko Bot', pos: 1 });
        }
        sessions.set(from, { type: 'ulartangga', players, turnIdx: 0 });
        scheduleExpiry(from, 10 * 60 * 1000);
        const boardBuf = await canvasService.renderSnakesLaddersBoard(players, SNAKES, LADDERS);
        await sock.sendMessage(from, {
            image: boardBuf,
            caption: `🎲 *ULAR TANGGA DIMULAI!*\nPemain:\n${players.map((p, i) => `${i + 1}. ${p.name} (Petak ${p.pos})`).join('\n')}\n\nGiliran *${players[0].name}* — ketik *,lempar* untuk melempar dadu!`
        }, { quoted: msg });
        return true;
    }

    if (cmd === ',lempar') {
        const s = sessions.get(from);
        if (!s || s.type !== 'ulartangga') { await reply('🎲 Belum ada game Ular Tangga aktif. Mulai dengan *,ulartangga [@teman]*.'); return true; }
        const current = s.players[s.turnIdx];
        if (current.jid !== senderId && current.jid !== 'BOT') {
            await reply(`🎲 Sekarang giliran *${current.name}*, bukan kamu!`);
            return true;
        }

        const runTurn = async (player) => {
            const dice = Math.floor(Math.random() * 6) + 1;
            let nextPos = player.pos + dice;
            if (nextPos > 100) nextPos = 100 - (nextPos - 100);
            let eventNote = '';
            if (LADDERS[nextPos]) {
                eventNote = ` 🪜 Naik tangga ke ${LADDERS[nextPos]}!`;
                nextPos = LADDERS[nextPos];
            } else if (SNAKES[nextPos]) {
                eventNote = ` 🐍 Turun ular ke ${SNAKES[nextPos]}!`;
                nextPos = SNAKES[nextPos];
            }
            player.pos = nextPos;
            return { dice, nextPos, eventNote };
        };

        const logs = [];
        const r1 = await runTurn(current);
        logs.push(`🎲 *${current.name}* melempar dadu: *${r1.dice}* → Petak *${r1.nextPos}*${r1.eventNote}`);

        if (r1.nextPos === 100) {
            clearSession(from);
            xpService.recordGameWin(senderId, 40, msg.pushName);
            const boardBuf = await canvasService.renderSnakesLaddersBoard(s.players, SNAKES, LADDERS);
            await sock.sendMessage(from, { image: boardBuf, caption: `${logs.join('\n')}\n\n🏆 *${current.name} MENANG ULAR TANGGA!* (+40 XP)` }, { quoted: msg });
            return true;
        }

        s.turnIdx = (s.turnIdx + 1) % s.players.length;
        if (s.players[s.turnIdx].jid === 'BOT') {
            const botP = s.players[s.turnIdx];
            const rb = await runTurn(botP);
            logs.push(`🤖 *${botP.name}* melempar dadu: *${rb.dice}* → Petak *${rb.nextPos}*${rb.eventNote}`);
            if (rb.nextPos === 100) {
                clearSession(from);
                const boardBuf = await canvasService.renderSnakesLaddersBoard(s.players, SNAKES, LADDERS);
                await sock.sendMessage(from, { image: boardBuf, caption: `${logs.join('\n')}\n\n🏆 *${botP.name} MENANG!*` }, { quoted: msg });
                return true;
            }
            s.turnIdx = (s.turnIdx + 1) % s.players.length;
        }

        scheduleExpiry(from, 10 * 60 * 1000);
        const boardBuf = await canvasService.renderSnakesLaddersBoard(s.players, SNAKES, LADDERS);
        await sock.sendMessage(from, {
            image: boardBuf,
            caption: `${logs.join('\n')}\n\nGiliran berikutnya: *${s.players[s.turnIdx].name}* (ketik *,lempar*)`
        }, { quoted: msg });
        return true;
    }

    // 8. AKINATOR (,akinator)
    if (cmd === ',akinator') {
        if (sessions.has(from)) { await reply('🎮 Masih ada game aktif di chat ini.'); return true; }
        const session = {
            type: 'akinator',
            owner: senderId,
            step: 1,
            currentQuestion: AKINATOR_FIRST_QUESTION,
            history: []
        };
        sessions.set(from, session);
        scheduleExpiry(from);
        const text = `🧞 *SHIROKO AKINATOR (1/15)*\n\nPikirkan satu tokoh/karakter anime/game/orang terkenal!\n\nPertanyaan 1: ${AKINATOR_FIRST_QUESTION}\nBalas: *ya*, *tidak*, atau *mungkin*.`;
        await sendButtonsSafe(sock, from, {
            title: '🧞 AKINATOR',
            text,
            buttons: [
                { id: 'ya', text: 'Ya' },
                { id: 'tidak', text: 'Tidak' },
                { id: 'mungkin', text: 'Mungkin' }
            ],
            quoted: msg,
            fallbackText: text
        });
        return true;
    }

    // ==========================================
    // INPUT UNTUK SESI BOARD GAME AKTIF
    // ==========================================
    const active = sessions.get(from);
    if (!active || textLower.startsWith(',')) return false;

    if (active.type === 'ttt' && /^[1-9]$/.test(textLower)) {
        const expectedJid = active.turn === 'X' ? active.playerX : active.playerO;
        if (expectedJid !== senderId) return false;
        const idx = Number(textLower) - 1;
        if (active.board[idx]) { await reply('Petak itu sudah terisi! Pilih angka lain (1-9).'); return true; }

        active.board[idx] = active.turn;
        let winner = checkTttWinner(active.board);
        if (!winner && active.playerO === 'BOT') {
            const botIdx = pickBotTttMove(active.board);
            if (botIdx >= 0) active.board[botIdx] = 'O';
            winner = checkTttWinner(active.board);
        } else if (!winner) {
            active.turn = active.turn === 'X' ? 'O' : 'X';
        }

        if (winner) {
            clearSession(from);
            let resText = winner === 'DRAW' ? '🤝 Permainan berakhir *SERI*!' : `🏆 Pemenang: *${winner === 'X' ? '❌' : '⭕'}*!`;
            if (winner === 'X') { xpService.recordGameWin(active.playerX, 25, msg.pushName); resText += ' (+25 XP)'; }
            else if (winner === 'O' && active.playerO !== 'BOT') { xpService.recordGameWin(active.playerO, 25, ''); resText += ' (+25 XP)'; }
            await reply(`❌⭕ *TICTACTOE SELESAI*\n\n${formatTttBoard(active.board)}\n\n${resText}`);
            return true;
        }
        scheduleExpiry(from);
        const nextLabel = active.playerO === 'BOT' ? '❌ Giliranmu (1-9)' : `Giliran ${active.turn === 'X' ? '❌' : '⭕'}`;
        await reply(`❌⭕ *TICTACTOE*\n\n${formatTttBoard(active.board)}\n\n${nextLabel}`);
        return true;
    }

    if (active.type === 'hangman' && /^[a-z]$/i.test(textLower)) {
        const ch = textLower.toUpperCase();
        if (active.guessed.has(ch)) { await reply(`Huruf *${ch}* sudah ditebak!`); return true; }
        active.guessed.add(ch);
        if (!active.word.includes(ch)) active.lives -= 1;
        const { masked, won } = renderHangmanState(active.word, active.guessed);
        if (won) {
            clearSession(from);
            xpService.recordGameWin(senderId, 30, msg.pushName);
            await reply(`🎉 *HANGMAN MENANG!* (+30 XP)\n\nKata: *${active.word}*`);
            return true;
        }
        if (active.lives <= 0) {
            clearSession(from);
            await reply(`💀 *GAME OVER!*\n\nKata yang benar adalah: *${active.word}*`);
            return true;
        }
        scheduleExpiry(from);
        await reply(`🪢 *HANGMAN*\n\nKata: \`${masked}\`\nNyawa: ❤️ x${active.lives}\nTebakan: ${[...active.guessed].join(', ')}`);
        return true;
    }

    if (active.type === 'math' && /^-?\d+$/.test(textLower)) {
        if (textLower === active.answer) {
            clearSession(from);
            xpService.recordGameWin(senderId, active.xp, msg.pushName);
            await reply(`🎉 *BENAR!* Jawabannya *${active.answer}* (+${active.xp} XP)`);
            return true;
        }
        return false;
    }

    if (active.type === 'cerdascermat' && ['a', 'b', 'c', 'd'].includes(textLower)) {
        clearSession(from);
        if (textLower.toUpperCase() === active.item.ans) {
            xpService.recordGameWin(senderId, 25, msg.pushName);
            await reply(`🎉 *TEPAT!* Jawabannya *${active.item.ans}* (+25 XP)`);
        } else {
            await reply(`❌ Kurang tepat! Jawaban yang benar adalah *${active.item.ans}*.`);
        }
        return true;
    }

    if (active.type === 'akinator' && active.owner === senderId) {
        const ans = normalizeAkinatorAnswer(textLower);
        if (!ans) return false;
        if (ans === 'batal') {
            clearSession(from);
            await reply('🧞 Permainan Akinator dihentikan.');
            return true;
        }

        const askedQuestion = active.currentQuestion || AKINATOR_FIRST_QUESTION;
        active.history.push({ q: askedQuestion, a: ans });
        const mustGuess = active.history.length >= 15;

        try {
            const historyLines = active.history
                .map((item, idx) => `Q${idx + 1}: "${item.q}" -> Jawaban: ${item.a}`)
                .join('\n');
            const systemPrompt = 'Kamu adalah mesin game Akinator penebak tokoh/karakter (anime, game, film, tokoh terkenal) berbahasa Indonesia. Balas HANYA satu objek JSON valid tanpa markdown dan tanpa teks tambahan.';
            const prompt = [
                'Riwayat tanya-jawab sejauh ini:',
                historyLines,
                '',
                mustGuess
                    ? 'Kesempatan pertanyaan sudah mencapai 15/15. WAJIB tebak tokoh paling mungkin sekarang dengan {"action":"guess","guess":"Nama Tokoh","reason":"alasan singkat 1 kalimat"}.'
                    : 'Jika sudah sangat yakin (>85%) menebak tokohnya, balas {"action":"guess","guess":"Nama Tokoh","reason":"alasan singkat 1 kalimat"}. Jika belum yakin, ajukan 1 pertanyaan ya/tidak baru yang paling mempersempit kemungkinan dan TIDAK mengulang pertanyaan di atas: {"action":"ask","question":"pertanyaan singkat ya/tidak berikutnya"}.'
            ].join('\n');

            const raw = await AIProvider.generateResponse({
                prompt,
                systemPrompt,
                senderId: 'system-akinator',
                isOwner: true,
                useMemory: false
            });
            const parsed = parseAkinatorJson(raw);

            if ((parsed?.action === 'guess' || mustGuess) && parsed?.guess) {
                clearSession(from);
                const reasonText = parsed.reason ? `\n_${parsed.reason}_` : '';
                await reply(`🧞 *TEBAKAN SHIROKO:*\n\nApakah tokoh yang kamu pikirkan adalah *${parsed.guess}*? ✨${reasonText}\n\nKetik *,akinator* untuk main lagi!`);
                return true;
            }
            if (parsed?.question) {
                active.currentQuestion = String(parsed.question).trim();
                active.step = active.history.length + 1;
                scheduleExpiry(from);
                const qText = `🧞 *SHIROKO AKINATOR (${active.step}/15)*\n\nPertanyaan ${active.step}: ${active.currentQuestion}\n_(Balas: ya / tidak / mungkin, atau batal)_`;
                await sendButtonsSafe(sock, from, {
                    title: '🧞 AKINATOR',
                    text: qText,
                    buttons: [
                        { id: 'ya', text: 'Ya' },
                        { id: 'tidak', text: 'Tidak' },
                        { id: 'mungkin', text: 'Mungkin' }
                    ],
                    quoted: msg,
                    fallbackText: qText
                });
                return true;
            }
            throw new Error(`Respons AI tidak berformat JSON Akinator: ${String(raw || '').slice(0, 120)}`);
        } catch (err) {
            console.error('[AKINATOR] Error:', err.message);
            active.history.pop();
            scheduleExpiry(from);
            await reply('🧞 Maaf, Shiroko sempat bingung memproses jawabanmu. Coba balas ulang (*ya* / *tidak* / *mungkin*), atau ketik *batal*.');
            return true;
        }
    }

    return false;
}

module.exports = {
    handle,
    evaluateBoard: checkTttWinner,
    createMathProblem,
    handValue
};
