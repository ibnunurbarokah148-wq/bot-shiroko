// ==========================================
// COMMAND: USER PROFILE, XP, DAILY & LEADERBOARD (With Canvas Visual Card)
// ==========================================
const axios = require('axios');
const xpService = require('../services/xp.service');
const canvasService = require('../services/canvas.service');
const AIProvider = require('../services/ai/AIProvider');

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
    const { sock, textLower, senderId, msg, from, reply } = ctx;

    if ([',profile', ',profil', ',me', ',level', ',lvl', ',xp'].includes(textLower)) {
        const targetId = resolveTarget(ctx);
        const caption = profileText(ctx, targetId);
        try {
            const profile = xpService.getProfile(targetId);
            const level = xpService.levelFromXp(profile.xp);
            const role = xpService.getRole(level);
            const rank = xpService.getRank(targetId);
            const nextXp = xpService.xpForLevel(level + 1);
            const name = displayName(profile, ctx, targetId);
            const isPremium = AIProvider.hasActivePremium(targetId);

            let avatarBuffer = null;
            if (typeof sock?.profilePictureUrl === 'function') {
                try {
                    const url = await sock.profilePictureUrl(targetId, 'image');
                    if (url) avatarBuffer = Buffer.from((await axios.get(url, { responseType: 'arraybuffer', timeout: 8000 })).data);
                } catch {}
            }

            const card = await canvasService.renderProfileCard({
                name, avatarBuffer, level, role, rank, xp: profile.xp, nextXp, wins: profile.wins, streak: profile.streak, isPremium
            });
            await sock.sendMessage(from, { image: card, caption }, { quoted: msg });
        } catch {
            await reply(caption);
        }
        return true;
    }

    if ([',top', ',leaderboard', ',rank', ',peringkat'].includes(textLower)) {
        await reply(leaderboardText());
        return true;
    }

    if ([',daily', ',harian', ',claim'].includes(textLower)) {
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
