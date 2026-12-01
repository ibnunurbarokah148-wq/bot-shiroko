// ==========================================
// HTML5 MINI-GAMES SERVICE — WhatsApp Rich Response Bubble (21 Games)
// ==========================================
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');

const GAMES_DIR = path.join(__dirname, '..', 'assets', 'html-games');
const GAME_BOT_JID = '0@bot';
const GAME_FORWARD_ORIGIN = 4;

const HTML_GAMES = [
    { id: '2048', title: 'Shiroko 2048', aliases: [], emoji: '🔢', desc: 'Gabungkan angka hingga 2048' },
    { id: 'blockblast', title: 'Shiroko Block Blast', aliases: [], emoji: '🧱', desc: 'Susun balok & bersihkan baris' },
    { id: 'breakout', title: 'Shiroko Breakout', aliases: [], emoji: '🏓', desc: 'Pantulkan bola hancurkan bata' },
    { id: 'chess', title: 'Shiroko Chess', aliases: ['catur'], emoji: '♟️', desc: 'Catur klasik interaktif' },
    { id: 'dino', title: 'Shiroko Dino Run', aliases: [], emoji: '🦖', desc: 'Lari & lompati rintangan kaktus' },
    { id: 'flappy', title: 'Shiroko Flappy', aliases: [], emoji: '🐤', desc: 'Terbang melewati celah pipa' },
    { id: 'fruitslot', title: 'Shiroko Fruit Slot', aliases: [], emoji: '🍒', desc: 'Mini slot arcade buah virtual' },
    { id: 'geometrydash', title: 'Shiroko Geometry Dash', aliases: [], emoji: '🟦', desc: 'Lompat ritmik hindari duri' },
    { id: 'labirin', title: 'Shiroko Labirin', aliases: [], emoji: '🌀', desc: 'Cari jalan keluar dari labirin' },
    { id: 'memory', title: 'Shiroko Memory Match', aliases: [], emoji: '🃏', desc: 'Cocokkan pasangan kartu' },
    { id: 'minesweeper', title: 'Shiroko Minesweeper', aliases: [], emoji: '💣', desc: 'Buka kotak tanpa mengenai ranjau' },
    { id: 'pacman', title: 'Shiroko Pacman', aliases: [], emoji: '🟡', desc: 'Makan titik & hindari hantu' },
    { id: 'puzzle15', title: 'Shiroko Puzzle 15', aliases: [], emoji: '🧩', desc: 'Urutkan angka 1-15' },
    { id: 'simon', title: 'Shiroko Simon Says', aliases: [], emoji: '🎨', desc: 'Ikuti pola urutan warna' },
    { id: 'snake', title: 'Shiroko Snake', aliases: [], emoji: '🐍', desc: 'Ular klasik makan apel' },
    { id: 'stack', title: 'Shiroko Stack Tower', aliases: [], emoji: '🗼', desc: 'Tumpuk balok setinggi mungkin' },
    { id: 'supermario', title: 'Shiroko Super Runner', aliases: [], emoji: '🍄', desc: 'Platformer lari & kumpulkan koin' },
    { id: 'tetris', title: 'Shiroko Tetris', aliases: [], emoji: '🟦', desc: 'Susun tetromino klasik' },
    { id: 'tictactoe', title: 'Shiroko Tic Tac Toe', aliases: ['htmlttt'], emoji: '⭕', desc: 'Tic Tac Toe interaktif 3x3' },
    { id: 'whackamole', title: 'Shiroko Whack-a-Mole', aliases: [], emoji: '🔨', desc: 'Pukul tikus tanah secepatnya' },
    { id: 'wordle', title: 'Shiroko Wordle', aliases: [], emoji: '🔤', desc: 'Tebak kata rahasia 5 huruf' }
];

function getGame(query) {
    const q = String(query || '').trim().toLowerCase().replace(/^,/, '');
    if (!q) return null;
    return HTML_GAMES.find(g => g.id === q || g.aliases.includes(q)) || null;
}

function getGameHtmlPath(gameId) {
    return path.join(GAMES_DIR, gameId, 'index.html');
}

function toGameFragment(html) {
    const source = String(html ?? '');
    if (!/<\s*(?:!doctype|html|head|body)\b/i.test(source)) return source;
    const styles = [];
    const headMatch = source.match(/<head[^>]*>([\s\S]*?)<\/head>/i);
    if (headMatch) {
        for (const m of headMatch[1].matchAll(/<style[^>]*>[\s\S]*?<\/style>/gi)) {
            styles.push(m[0]);
        }
    }
    const bodyMatch = source.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    const body = bodyMatch
        ? bodyMatch[1]
        : source.replace(/<!doctype[^>]*>/gi, '').replace(/<\/?(?:html|head|body)[^>]*>/gi, '');
    const docStart = source.search(/<!doctype|<html\b/i);
    const prefix = docStart > 0 ? source.slice(0, docStart).trim() : '';
    return [prefix, ...styles, body.trim()].filter(Boolean).join('\n');
}

function buildGameHtml(html, gameVars) {
    const varsJson = JSON.stringify(gameVars ?? {})
        .replace(/</g, '\\u003c')
        .replace(/>/g, '\\u003e')
        .replace(/&/g, '\\u0026')
        .replace(/'/g, '\\u0027');
    const source = String(html ?? '');
    if (source.includes('__BOT_VARS_JSON__')) {
        return source.replace('__BOT_VARS_JSON__', () => varsJson);
    }
    const inject = `<script>window.__BOT = ${varsJson};</script>`;
    if (source.includes('</body>')) return source.replace('</body>', `${inject}</body>`);
    return source + inject;
}

function buildGameRelay(jid, { title, html, responseId = randomUUID() }) {
    const payload = toGameFragment(html);
    const content = {
        messageContextInfo: {
            deviceListMetadata: {},
            deviceListMetadataVersion: 2,
            botMetadata: {
                messageDisclaimerText: '',
                botResponseId: randomUUID()
            }
        },
        botForwardedMessage: {
            message: {
                richResponseMessage: {
                    messageType: 1,
                    submessages: [{ messageType: 2, messageText: title }],
                    unifiedResponse: {
                        data: Buffer.from(JSON.stringify({
                            response_id: responseId,
                            sections: [{
                                view_model: {
                                    primitive: {
                                        __typename: 'GenAIaeacdsnwHtmlPrimitive',
                                        payload,
                                        trusted_sources: []
                                    },
                                    __typename: 'GenAISingleLayoutViewModel'
                                }
                            }]
                        })).toString('base64')
                    },
                    contextInfo: {
                        forwardingScore: 1,
                        isForwarded: true,
                        forwardedAiBotMessageInfo: { botJid: GAME_BOT_JID },
                        forwardOrigin: GAME_FORWARD_ORIGIN
                    }
                }
            }
        }
    };
    return { jid, content, options: {} };
}

async function sendHtmlGame(sock, jid, gameId, { vars } = {}) {
    const game = getGame(gameId);
    if (!game) throw new Error(`Game HTML5 "${gameId}" tidak ditemukan.`);
    const htmlPath = getGameHtmlPath(game.id);
    if (!fs.existsSync(htmlPath)) throw new Error(`File game ${game.id} tidak tersedia.`);
    const rawHtml = fs.readFileSync(htmlPath, 'utf8');
    const html = vars ? buildGameHtml(rawHtml, vars) : rawHtml;
    const relay = buildGameRelay(jid, { title: game.title, html });
    if (typeof sock.relayMessage !== 'function') {
        throw new Error('Socket WhatsApp tidak mendukung relayMessage.');
    }
    return sock.relayMessage(relay.jid, relay.content, relay.options);
}

module.exports = {
    HTML_GAMES,
    GAME_BOT_JID,
    GAME_FORWARD_ORIGIN,
    getGame,
    getGameHtmlPath,
    toGameFragment,
    buildGameHtml,
    buildGameRelay,
    sendHtmlGame
};
