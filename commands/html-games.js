// ==========================================
// COMMAND: HTML5 ARCADE GAMES IN WHATSAPP BUBBLE
// Handler: ,arcade, ,htmlgames, ,minigame, ,main, ,playgame, + 21 game triggers
// ==========================================
const htmlGamesService = require('../services/html-games.service');
const { handleUserError } = require('../utils/error-handler');

const DIRECT_GAME_COMMANDS = new Set([
    ',2048', ',blockblast', ',breakout', ',chess', ',catur', ',dino', ',flappy',
    ',fruitslot', ',geometrydash', ',labirin', ',memory', ',minesweeper', ',pacman',
    ',puzzle15', ',simon', ',snake', ',stack', ',supermario', ',tetris',
    ',htmlttt', ',whackamole', ',wordle'
]);

function formatArcadeMenu() {
    const lines = [
        '🕹️ *SHIROKO HTML5 ARCADE (21 GAME)*',
        'Mainkan game langsung di dalam bubble chat WhatsApp!',
        ''
    ];
    for (const g of htmlGamesService.HTML_GAMES) {
        const trigger = g.id === 'tictactoe' ? ',htmlttt' : `,${g.id}`;
        const extra = g.id === 'chess' ? ' / `,catur`' : '';
        lines.push(`${g.emoji} *${g.title}* — \`${trigger}\`${extra}`);
        lines.push(`   _${g.desc}_`);
    }
    lines.push('', 'Atau ketik *,main <nama_game>* (contoh: *,main tetris*).');
    return lines.join('\n');
}

async function handle(ctx) {
    const { sock, from, senderId, msg, textClean, textLower, reply } = ctx;
    const parts = textClean.trim().split(/\s+/);
    const cmd = (parts[0] || '').toLowerCase();
    const arg = parts.slice(1).join(' ').trim();

    if ([',arcade', ',htmlgames', ',minigame'].includes(cmd)) {
        await reply(formatArcadeMenu());
        return true;
    }

    let gameQuery = '';
    if ([',main', ',playgame'].includes(cmd)) {
        if (!arg) {
            await reply(formatArcadeMenu());
            return true;
        }
        gameQuery = arg;
    } else if (DIRECT_GAME_COMMANDS.has(cmd)) {
        gameQuery = cmd === ',htmlttt' ? 'tictactoe' : cmd.slice(1);
    } else {
        return false;
    }

    const game = htmlGamesService.getGame(gameQuery);
    if (!game) {
        await reply(`🕹️ Game *${gameQuery}* tidak ditemukan. Ketik *,arcade* untuk daftar game HTML5.`);
        return true;
    }

    try {
        await htmlGamesService.sendHtmlGame(sock, from, game.id, {
            vars: {
                gameId: game.id,
                player: msg?.pushName || senderId.split('@')[0]
            }
        });
    } catch (err) {
        await reply(handleUserError(`HTML GAME:${game.id}`, err, `❌ Nn... Gagal mengirim game *${game.title}*. Silakan coba lagi nanti.`));
    }
    return true;
}

module.exports = { handle, formatArcadeMenu };
