require('dotenv').config();
const { Client, Events, GatewayIntentBits } = require('discord.js');
const cmdGacha = require('./commands-dc/gacha');
const cmdMybini = require('./commands-dc/mybini');
const cmdWaifu = require('./commands-dc/waifu');
const cmdGambar = require('./commands-dc/gambar');
const cmdAntrian = require('./commands-dc/antrian');
const cmdPixai = require('./commands-dc/pixai');

// 1. SETUP DISCORD CLIENT
const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMessageReactions,
        GatewayIntentBits.GuildVoiceStates
    ]
});
global.discordClient = client;

// ==========================================
// MODULE SHARE DENGAN WHATSAPP
// ==========================================
const { pixiv } = require('./services/pixiv.service');
const { upsert, incrementStat } = require('./config/database');
const { setDiscordClient } = require('./services/discord-status');
const { recordActivity } = require('./services/activity.service');
setDiscordClient(client);

// 2. KETIKA BOT ONLINE
client.once(Events.ClientReady, async () => {
    console.log(`Nn... Sistem komunikasi Discord ${client.user.tag} sudah aktif, Sensei.`);
    
    const updateDiscordUsersCount = () => {
        let count = 0;
        client.guilds.cache.forEach(guild => {
            count += guild.memberCount;
        });
        upsert('statistics', { id: 'discordUsers', value: count });
    };

    updateDiscordUsersCount(); // Run once at startup
    setInterval(updateDiscordUsersCount, 60000); // And every minute
    recordActivity({ platform: 'discord', type: 'connection', message: 'Discord Bot siap digunakan.' });
});

client.on(Events.Error, error => console.error('[DISCORD] Client error:', error.message));
client.on(Events.ShardError, error => console.error('[DISCORD] Shard error:', error.message));
client.on(Events.ShardDisconnect, (event, shardId) => {
    console.warn(`[DISCORD] Shard ${shardId} disconnect (${event.code}). discord.js akan menangani reconnect bila memungkinkan.`);
});

// 3. DETEKSI PESAN DARI USER
client.on('messageCreate', async (message) => {
    if (message.author.bot) return;

    recordActivity({ platform: 'discord', type: 'message', message: `Pesan Discord dari ${message.author.username}.` });

    const lower = message.content.toLowerCase().trim();

    // Deteksi command
    if (lower === '!gacha' || lower === '!mybini' || lower === '!waifu' || lower.startsWith('!waifu ') || lower === '!next' || lower.startsWith('!gambar ') || lower.startsWith('!bikin ') || lower.startsWith('!pixai') || lower === '!antrian') {
        incrementStat('commands');
        
        // Command yang memanggil AI secara langsung
        if (lower.startsWith('!gambar ') || lower.startsWith('!bikin ') || lower.startsWith('!pixai')) {
            incrementStat('aiRequests');
        }
    }

    if (lower === '!gacha') return cmdGacha.handle(message, { pixiv });
    if (lower === '!mybini') return cmdMybini.handle(message, { client });
    if (lower === '!waifu' || lower.startsWith('!waifu ')) return cmdWaifu.handle(message);
    if (lower === '!next') return cmdWaifu.handleNext(message);
    if (lower.startsWith('!gambar ') || lower.startsWith('!bikin ')) return cmdGambar.handle(message);
    if (lower.startsWith('!pixai')) return cmdPixai.handle(message);
    if (lower === '!antrian') return cmdAntrian.handle(message);
});

if (process.env.DISCORD_TOKEN && process.env.DISCORD_TOKEN.trim() && !process.env.DISCORD_TOKEN.includes('masukkan')) {
    let loginAttempt = 0;
    const loginDiscord = async () => {
        try {
            await client.login(process.env.DISCORD_TOKEN);
            loginAttempt = 0;
        } catch (err) {
            loginAttempt += 1;
            const delay = Math.min(60_000, 2_000 * (2 ** Math.min(loginAttempt - 1, 5)));
            console.warn(`⚠️ [DISCORD] Login gagal (percobaan ${loginAttempt}), retry dalam ${delay}ms:`, err.message);
            setTimeout(loginDiscord, delay).unref?.();
        }
    };
    loginDiscord();
} else {
    console.log('ℹ️ [DISCORD] DISCORD_TOKEN tidak terpasang di .env. Fitur Discord nonaktif.');
}
