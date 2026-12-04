// ==========================================
// COMMAND: STALKER GAME & SOSMED
// Handler: ,githubstalk, ,robloxstalk, ,genshin, ,hsr, ,steam, ,mlstalk, ,ffstalk, ,igstalk, ,ttstalk
// ==========================================
const stalkerService = require('../services/stalker.service');
const { cekDanPotongLimit, kembalikanLimit } = require('../config/db');
const { handleUserError } = require('../utils/error-handler');

async function handle(ctx) {
    const { sock, msg, from, senderId, textClean, reply } = ctx;
    const parts = textClean.trim().split(/\s+/);
    const cmd = (parts[0] || '').toLowerCase();
    const args = parts.slice(1);
    const body = args.join(' ').trim();

    const supported = [
        ',githubstalk', ',ghstalk', ',robloxstalk', ',genshin', ',hsr',
        ',steam', ',mlstalk', ',ffstalk', ',igstalk', ',ttstalk'
    ];
    if (!supported.includes(cmd)) return false;

    if (!body) {
        const usage = cmd === ',mlstalk'
            ? 'Format: *,mlstalk <user_id> <zone_id>*\nContoh: *,mlstalk 12345678 1234*'
            : `Format: *${cmd} <username/id>*`;
        await reply(`🔍 ${usage}`);
        return true;
    }

    if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token limit kamu habis.'); return true; }

    try {
        if (cmd === ',githubstalk' || cmd === ',ghstalk') {
            const u = await stalkerService.stalkGithub(body);
            await reply(
                `🐙 *GITHUB STALK: ${u.login}*\n\n` +
                `• *Nama:* ${u.name}\n` +
                `• *Bio:* ${u.bio}\n` +
                `• *Followers / Following:* ${u.followers} / ${u.following}\n` +
                `• *Public Repo:* ${u.publicRepos}\n` +
                `• *Lokasi:* ${u.location}\n` +
                `• *URL:* ${u.url}`
            );
            return true;
        }

        if (cmd === ',robloxstalk') {
            const u = await stalkerService.stalkRoblox(body);
            await reply(
                `🧱 *ROBLOX STALK: ${u.name}*\n\n` +
                `• *Display Name:* ${u.displayName}\n` +
                `• *ID:* ${u.id}\n` +
                `• *Friends / Followers:* ${u.friends} / ${u.followers}\n` +
                `• *Dibuat:* ${u.created}\n` +
                `• *Banned:* ${u.isBanned ? 'Ya' : 'Tidak'}\n` +
                `• *Bio:* ${String(u.description).slice(0, 200)}\n` +
                `• *URL:* ${u.url}`
            );
            return true;
        }

        if (cmd === ',genshin') {
            const g = await stalkerService.stalkGenshin(body);
            await reply(
                `⚔️ *GENSHIN IMPACT UID ${g.uid}*\n\n` +
                `• *Nickname:* ${g.nickname}\n` +
                `• *AR / World Level:* ${g.level} / WL ${g.worldLevel}\n` +
                `• *Achievements:* ${g.finishAchievementNum}\n` +
                `• *Spiral Abyss:* Floor ${g.towerFloorIndex}-${g.towerLevelIndex}\n` +
                `• *Signature:* ${g.signature}`
            );
            return true;
        }

        if (cmd === ',hsr') {
            const h = await stalkerService.stalkHsr(body);
            await reply(
                `🚂 *HONKAI: STAR RAIL UID ${h.uid}*\n\n` +
                `• *Nickname:* ${h.nickname}\n` +
                `• *Trailblaze Level / EQ:* ${h.level} / EQ ${h.worldLevel}\n` +
                `• *Achievements:* ${h.achievements}\n` +
                `• *Friends:* ${h.friends}\n` +
                `• *Signature:* ${h.signature}`
            );
            return true;
        }

        if (cmd === ',steam') {
            const s = await stalkerService.stalkSteam(body);
            await reply(
                `🎮 *STEAM STALK*\n\n` +
                `• *Nama:* ${s.steamID}\n` +
                `• *SteamID64:* ${s.steamID64}\n` +
                `• *Status:* ${s.onlineState} (${s.stateMessage})\n` +
                `• *Lokasi:* ${s.location}\n` +
                `• *Sejak:* ${s.memberSince}\n` +
                `• *Profil:* ${s.url}`
            );
            return true;
        }

        if (cmd === ',mlstalk') {
            const ml = await stalkerService.stalkMlbb(args[0], args[1]);
            await reply(`🛡️ *MOBILE LEGENDS CHECK*\n\n• *ID (Zone):* ${ml.id} (${ml.zone})\n• *Nickname:* *${ml.nickname}*`);
            return true;
        }

        if (cmd === ',ffstalk') {
            const ff = await stalkerService.stalkFf(args[0]);
            await reply(`🔥 *FREE FIRE CHECK*\n\n• *UID:* ${ff.id}\n• *Nickname:* *${ff.nickname}*`);
            return true;
        }

        if (cmd === ',igstalk') {
            const ig = await stalkerService.stalkInstagram(body);
            await reply(
                `📸 *INSTAGRAM STALK: @${ig.username}*\n\n` +
                `• *Nama:* ${ig.fullName} ${ig.isVerified ? '☑️' : ''}\n` +
                `• *Followers / Following:* ${ig.followers.toLocaleString('id-ID')} / ${ig.following.toLocaleString('id-ID')}\n` +
                `• *Postingan:* ${ig.posts}\n` +
                `• *Privat:* ${ig.isPrivate ? 'Ya' : 'Tidak'}\n` +
                `• *Bio:* ${ig.bio}`
            );
            return true;
        }

        if (cmd === ',ttstalk') {
            const tt = await stalkerService.stalkTiktok(body);
            await reply(
                `🎵 *TIKTOK STALK: @${tt.uniqueId}*\n\n` +
                `• *Nama:* ${tt.nickname} ${tt.verified ? '☑️' : ''}\n` +
                `• *Followers / Following:* ${tt.followers.toLocaleString('id-ID')} / ${tt.following.toLocaleString('id-ID')}\n` +
                `• *Total Likes:* ${tt.likes.toLocaleString('id-ID')} | *Video:* ${tt.videos}\n` +
                `• *Bio:* ${tt.signature}`
            );
            return true;
        }
    } catch (err) {
        kembalikanLimit(senderId);
        await reply(handleUserError('STALKER', err, '❌ Gagal mengambil data profil saat ini. Silakan coba lagi nanti.', { allowSafeMessage: true }));
    }
    return true;
}

module.exports = { handle };
