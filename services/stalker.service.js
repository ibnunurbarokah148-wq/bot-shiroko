// ==========================================
// STALKER SERVICE — Game & Sosmed Lookup (with Scraper Runner)
// ==========================================
const { requestWithGuard } = require('../utils/scraper-runner');

async function stalkGithub(username) {
    const clean = String(username || '').trim().replace(/^@/, '');
    if (!clean) throw new Error('Masukkan username GitHub.');
    const res = await requestWithGuard(`https://api.github.com/users/${encodeURIComponent(clean)}`, {
        headers: { 'User-Agent': 'Bot-Shiroko/3.0', 'Accept': 'application/vnd.github+json' },
        timeout: 12000
    });
    const u = res.data || {};
    return {
        login: u.login,
        name: u.name || u.login,
        bio: u.bio || '-',
        followers: u.followers ?? 0,
        following: u.following ?? 0,
        publicRepos: u.public_repos ?? 0,
        company: u.company || '-',
        location: u.location || '-',
        url: u.html_url,
        avatar: u.avatar_url
    };
}

async function stalkRoblox(username) {
    const clean = String(username || '').trim().replace(/^@/, '');
    if (!clean) throw new Error('Masukkan username Roblox.');
    const searchRes = await requestWithGuard('https://users.roblox.com/v1/usernames/users', {
        method: 'POST',
        data: { usernames: [clean], excludeBannedUsers: false },
        headers: { 'Content-Type': 'application/json' },
        timeout: 12000
    });
    const hit = searchRes.data?.data?.[0];
    if (!hit) throw new Error(`Akun Roblox "${clean}" tidak ditemukan.`);
    const [detailRes, friendsRes, followersRes] = await Promise.all([
        requestWithGuard(`https://users.roblox.com/v1/users/${hit.id}`, { timeout: 12000 }),
        requestWithGuard(`https://friends.roblox.com/v1/users/${hit.id}/friends/count`, { timeout: 12000 }).catch(() => ({ data: { count: 0 } })),
        requestWithGuard(`https://friends.roblox.com/v1/users/${hit.id}/followers/count`, { timeout: 12000 }).catch(() => ({ data: { count: 0 } }))
    ]);
    const d = detailRes.data || {};
    return {
        id: hit.id,
        name: d.name || hit.name,
        displayName: d.displayName || hit.displayName,
        description: d.description || '-',
        created: d.created ? String(d.created).slice(0, 10) : '-',
        isBanned: Boolean(d.isBanned),
        friends: friendsRes.data?.count ?? 0,
        followers: followersRes.data?.count ?? 0,
        url: `https://www.roblox.com/users/${hit.id}/profile`
    };
}

async function stalkGenshin(uid) {
    const clean = String(uid || '').replace(/\D/g, '');
    if (clean.length < 9) throw new Error('UID Genshin Impact harus 9-10 digit.');
    const res = await requestWithGuard(`https://enka.network/api/uid/${clean}/`, {
        headers: { 'User-Agent': 'Bot-Shiroko/3.0' },
        timeout: 15000
    });
    const p = res.data?.playerInfo;
    if (!p) throw new Error(`UID Genshin ${clean} tidak ditemukan atau profil tidak publik.`);
    return {
        uid: clean,
        nickname: p.nickname || '-',
        level: p.level || '-',
        worldLevel: p.worldLevel ?? '-',
        signature: p.signature || '-',
        finishAchievementNum: p.finishAchievementNum ?? 0,
        towerFloorIndex: p.towerFloorIndex || '-',
        towerLevelIndex: p.towerLevelIndex || '-',
        showcaseCount: Array.isArray(p.showAvatarInfoList) ? p.showAvatarInfoList.length : 0
    };
}

async function stalkHsr(uid) {
    const clean = String(uid || '').replace(/\D/g, '');
    if (clean.length < 9) throw new Error('UID Honkai: Star Rail harus 9-10 digit.');
    const res = await requestWithGuard(`https://api.mihomo.me/sr_info_parsed/${clean}?lang=en`, {
        headers: { 'User-Agent': 'Bot-Shiroko/3.0' },
        timeout: 15000
    });
    const p = res.data?.player;
    if (!p) throw new Error(`UID HSR ${clean} tidak ditemukan.`);
    return {
        uid: p.uid || clean,
        nickname: p.nickname || '-',
        level: p.level || '-',
        worldLevel: p.world_level ?? '-',
        signature: p.signature || '-',
        friends: p.friend_count ?? 0,
        achievements: p.space_info?.achievement_count ?? 0,
        avatar: p.avatar?.icon ? `https://raw.githubusercontent.com/Mar-7th/StarRailRes/master/${p.avatar.icon}` : null
    };
}

async function stalkSteam(query) {
    const clean = String(query || '').trim();
    if (!clean) throw new Error('Masukkan Steam ID64 atau custom vanity URL.');
    const isId64 = /^\d{17}$/.test(clean);
    const profileUrl = isId64
        ? `https://steamcommunity.com/profiles/${clean}/?xml=1`
        : `https://steamcommunity.com/id/${encodeURIComponent(clean)}/?xml=1`;
    const res = await requestWithGuard(profileUrl, { responseType: 'text', timeout: 12000 });
    const xml = String(res.data || '');
    const pick = (tag) => {
        const m = xml.match(new RegExp(`<${tag}><!\\[CDATA\\[([\\s\\S]*?)\\]\\]></${tag}>|<${tag}>([^<]*)</${tag}>`));
        return m ? (m[1] || m[2] || '').trim() : '';
    };
    const steamID = pick('steamID');
    const steamID64 = pick('steamID64');
    if (!steamID64 && !steamID) throw new Error(`Profil Steam "${clean}" tidak ditemukan.`);
    return {
        steamID: steamID || clean,
        steamID64: steamID64 || '-',
        onlineState: pick('onlineState') || '-',
        stateMessage: pick('stateMessage') || '-',
        location: pick('location') || '-',
        memberSince: pick('memberSince') || '-',
        url: isId64 ? `https://steamcommunity.com/profiles/${clean}` : `https://steamcommunity.com/id/${encodeURIComponent(clean)}`
    };
}

async function stalkMlbb(id, zone) {
    const cleanId = String(id || '').replace(/\D/g, '');
    const cleanZone = String(zone || '').replace(/\D/g, '');
    if (!cleanId || !cleanZone) throw new Error('Format MLBB: ID dan Server/Zone (contoh: 12345678 1234).');
    try {
        const res = await requestWithGuard('https://order-sg.codashop.com/initPayment.action', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'Mozilla/5.0' },
            data: new URLSearchParams({
                'voucherPricePoint.id': '4150',
                'voucherPricePoint.price': '1579.0',
                'voucherPricePoint.variablePrice': '0',
                'user.userId': cleanId,
                'user.zoneId': cleanZone,
                'voucherTypeName': 'MOBILE_LEGENDS',
                'shopLang': 'id_ID'
            }).toString(),
            timeout: 12000
        });
        const nickname = res.data?.confirmationFields?.username;
        if (!nickname) throw new Error('Nickname tidak ditemukan.');
        return { id: cleanId, zone: cleanZone, nickname: decodeURIComponent(nickname) };
    } catch (err) {
        console.error('[STALKER:MLBB] Error:', err?.message || err);
        throw new Error('Lookup MLBB gagal atau ID tidak ditemukan.');
    }
}

async function stalkFf(id) {
    const cleanId = String(id || '').replace(/\D/g, '');
    if (!cleanId) throw new Error('Masukkan UID Free Fire yang valid.');
    try {
        const res = await requestWithGuard('https://order-sg.codashop.com/initPayment.action', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'Mozilla/5.0' },
            data: new URLSearchParams({
                'voucherPricePoint.id': '8050',
                'voucherPricePoint.price': '1000.0',
                'voucherPricePoint.variablePrice': '0',
                'user.userId': cleanId,
                'voucherTypeName': 'FREEFIRE',
                'shopLang': 'id_ID'
            }).toString(),
            timeout: 12000
        });
        const nickname = res.data?.confirmationFields?.roles?.[0]?.role || res.data?.confirmationFields?.username;
        if (!nickname) throw new Error('Nickname tidak ditemukan.');
        return { id: cleanId, nickname: decodeURIComponent(nickname) };
    } catch (err) {
        console.error('[STALKER:FF] Error:', err?.message || err);
        throw new Error('Lookup Free Fire gagal atau UID tidak ditemukan.');
    }
}

async function stalkInstagram(username) {
    const clean = String(username || '').trim().replace(/^@/, '');
    if (!clean) throw new Error('Masukkan username Instagram.');
    try {
        const res = await requestWithGuard(`https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(clean)}`, {
            headers: {
                'User-Agent': 'Instagram 219.0.0.12.117 Android',
                'x-ig-app-id': '936619743392459'
            },
            timeout: 12000
        });
        const user = res.data?.data?.user;
        if (!user) throw new Error('Profil tidak ditemukan.');
        return {
            username: user.username,
            fullName: user.full_name || '-',
            bio: user.biography || '-',
            followers: user.edge_followed_by?.count ?? 0,
            following: user.edge_follow?.count ?? 0,
            posts: user.edge_owner_to_timeline_media?.count ?? 0,
            isPrivate: Boolean(user.is_private),
            isVerified: Boolean(user.is_verified),
            avatar: user.profile_pic_url_hd || user.profile_pic_url
        };
    } catch (err) {
        console.error('[STALKER:IG] Error:', err?.message || err);
        throw new Error('Instagram sedang membatasi akses publik saat ini.');
    }
}

async function stalkTiktok(username) {
    const clean = String(username || '').trim().replace(/^@/, '');
    if (!clean) throw new Error('Masukkan username TikTok.');

    // Provider 1: Izuka Stalk TikTok
    try {
        const res = await requestWithGuard('https://my.izuka-api.xyz/api/stalk/tiktok', {
            params: { username: clean },
            timeout: 12000,
            retries: 0
        });
        const r = res.data?.result;
        if (res.data?.status && r && (r.username || r.nickname)) {
            return {
                uniqueId: r.username || clean,
                nickname: r.nickname || '-',
                signature: r.signature || '-',
                verified: Boolean(r.verified),
                followers: r.stats?.followers ?? 0,
                following: r.stats?.following ?? 0,
                likes: r.stats?.hearts ?? 0,
                videos: r.stats?.videos ?? 0,
                avatar: r.avatar?.larger || r.avatar?.medium || r.avatar?.thumb || null
            };
        }
    } catch (err) {
        console.warn('[STALKER:TIKTOK][izuka] Fallback:', err?.message || err);
    }

    // Provider 2: Nexray eu.cc Stalker TikTok
    try {
        const res = await requestWithGuard('https://api.nexray.eu.cc/stalker/tiktok', {
            params: { username: clean },
            timeout: 12000,
            retries: 0
        });
        const r = res.data?.result;
        if (res.data?.status && r && (r.username || r.name)) {
            return {
                uniqueId: r.username || clean,
                nickname: r.name || '-',
                signature: r.bio || '-',
                verified: String(r.verified || '').toLowerCase() === 'verified' || r.verified === true,
                followers: r.stats?.raw_followers ?? r.stats?.followers ?? 0,
                following: r.stats?.raw_following ?? r.stats?.following ?? 0,
                likes: r.stats?.raw_likes ?? r.stats?.likes ?? 0,
                videos: r.stats?.raw_videos ?? r.stats?.videos ?? 0,
                avatar: r.avatar || null
            };
        }
    } catch (err) {
        console.warn('[STALKER:TIKTOK][nexray] Fallback:', err?.message || err);
    }

    // Provider 3: TikWM (cadangan)
    try {
        const res = await requestWithGuard('https://www.tikwm.com/api/user/info', {
            params: { unique_id: clean },
            timeout: 10000,
            retries: 0
        });
        const user = res.data?.data?.user;
        const stats = res.data?.data?.stats;
        if (!user) throw new Error('Akun TikTok tidak ditemukan.');
        return {
            uniqueId: user.uniqueId || clean,
            nickname: user.nickname || '-',
            signature: user.signature || '-',
            verified: Boolean(user.verified),
            followers: stats?.followerCount ?? 0,
            following: stats?.followingCount ?? 0,
            likes: stats?.heartCount ?? 0,
            videos: stats?.videoCount ?? 0,
            avatar: user.avatarLarger || user.avatarMedium
        };
    } catch (err) {
        console.error('[STALKER:TIKTOK] Error:', err?.message || err);
        throw new Error('Lookup TikTok gagal saat ini.');
    }
}

module.exports = {
    stalkGithub,
    stalkRoblox,
    stalkGenshin,
    stalkHsr,
    stalkSteam,
    stalkMlbb,
    stalkFf,
    stalkInstagram,
    stalkTiktok
};
