// ==========================================
// COMMAND: USER PROFILE, XP, DAILY & LEADERBOARD
// ==========================================
const xpService = require('../services/xp.service');

function resolveTarget(ctx) {
    if (ctx.mentionedJid?.length) return ctx.mentionedJid[0];
    if (ctx.isQuoted && ctx.quotedParticipant) return ctx.quotedParticipant;
    return ctx.senderId;
}

function displayName(profile, ctx, targetId) {
    if (targetId === ctx.senderId && ctx.msg.pushName) return ctx.msg.pushName;
    return profile.name || String(targetId).split('@')[0];
}

function profileText(ctx, targetId) {
    const profile = xpService.getProfile(targetId);
    const level = xpService.levelFromXp(profile.xp);
    const role = xpService.getRole(level);
    const rank = xpService.getRank(targetId);
    const nextXp = xpService.xpForLevel(level + 1);

    return [
        '👤 *PROFIL SENSEI*',
        '',
        `Nama   : *${displayName(profile, ctx, targetId)}*`,
        `Level  : *${level}* (${role})`,
        `Rank   : *${rank ? `#${rank}` : '-'}*`,
        `XP     : *${profile.xp.toLocaleString('id-ID')} / ${nextXp.toLocaleString('id-ID')}*`,
        `Progress: ${xpService.progressBar(profile.xp)}`,
        '',
        `🎮 Menang game : *${profile.wins}*`,
        `🔥 Streak daily: *${profile.streak} hari*`,
        `🗓️ Klaim terakhir: *${profile.lastDaily || 'belum pernah'}*`
    ].join('\n');
}

function leaderboardText() {
    const top = xpService.getLeaderboard(10);
    if (!top.length) return 'Nn... Belum ada data XP. Mulai chat atau main game dulu.';

    const lines = top.map((row, index) => {
        const level = xpService.levelFromXp(row.xp);
        const name = row.name || String(row.id).split('@')[0];
        return `${index + 1}. *${name}* — Lv.${level} (${row.xp.toLocaleString('id-ID')} XP)`;
    });

    return ['🏆 *LEADERBOARD XP SHIROKO*', '', ...lines].join('\n');
}

async function handle(ctx) {
    const { textLower, senderId, msg, reply } = ctx;

    if (['!profile', '!profil', '!me', '!level', '!lvl', '!xp', ',profile', ',profil', ',me', ',level', ',lvl', ',xp'].includes(textLower)) {
        await reply(profileText(ctx, resolveTarget(ctx)));
        return true;
    }

    if (['!top', '!leaderboard', '!rank', '!peringkat', ',top', ',leaderboard', ',rank', ',peringkat'].includes(textLower)) {
        await reply(leaderboardText());
        return true;
    }

    if (['!daily', '!harian', '!claim', ',daily', ',harian', ',claim'].includes(textLower)) {
        const result = xpService.claimDaily(senderId, msg.pushName);

        if (!result.ok) {
            await reply(`Nn... XP harian sudah Sensei klaim hari ini.\n🔥 Streak: *${result.profile.streak} hari*.\nCoba lagi besok ya.`);
            return true;
        }

        await reply([
            '🎁 *DAILY XP DIKLAIM!*',
            '',
            `+${result.xp} XP`,
            `🔥 Streak: *${result.streak} hari*`,
            `Level sekarang: *${result.newLevel}* (${xpService.getRole(result.newLevel)})`,
            result.leveledUp ? `🎉 Level up dari ${result.previousLevel} ke ${result.newLevel}!` : ''
        ].filter(Boolean).join('\n'));
        return true;
    }

    return false;
}

module.exports = { handle };
