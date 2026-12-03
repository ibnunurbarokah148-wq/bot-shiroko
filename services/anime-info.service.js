// ==========================================
// ANIME INFO SERVICE — AniList & MangaDex
// ==========================================
const { requestWithGuard } = require('../utils/scraper-runner');

const DAY_ALIAS = {
    senin: 'monday', monday: 'monday',
    selasa: 'tuesday', tuesday: 'tuesday',
    rabu: 'wednesday', wednesday: 'wednesday',
    kamis: 'thursday', thursday: 'thursday',
    jumat: 'friday', friday: 'friday',
    sabtu: 'saturday', saturday: 'saturday',
    minggu: 'sunday', ahad: 'sunday', sunday: 'sunday'
};

const DAY_INDEX = {
    sunday: 0,
    monday: 1,
    tuesday: 2,
    wednesday: 3,
    thursday: 4,
    friday: 5,
    saturday: 6
};

const DAY_LABEL_ID = {
    sunday: 'Minggu',
    monday: 'Senin',
    tuesday: 'Selasa',
    wednesday: 'Rabu',
    thursday: 'Kamis',
    friday: 'Jumat',
    saturday: 'Sabtu'
};

const INDEX_TO_DAY = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const WIB_OFFSET_MS = 7 * 3600 * 1000;

function getCurrentAnimeSeason(date = new Date()) {
    const wib = new Date(date.getTime() + WIB_OFFSET_MS);
    const m = wib.getUTCMonth() + 1;
    const year = wib.getUTCFullYear();
    let season = 'FALL';
    if (m >= 1 && m <= 3) season = 'WINTER';
    else if (m >= 4 && m <= 6) season = 'SPRING';
    else if (m >= 7 && m <= 9) season = 'SUMMER';
    return { season, year };
}

async function queryAniList(query, variables = {}, { allowNotFound = false } = {}) {
    return requestWithGuard('https://graphql.anilist.co', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        data: { query, variables },
        timeout: 15000,
        ...(allowNotFound ? { validateStatus: s => s < 500 } : {})
    });
}

async function getAnimeSchedule(dayInput = '') {
    const clean = String(dayInput || '').trim().toLowerCase();
    const nowWib = new Date(Date.now() + WIB_OFFSET_MS);
    const currentDow = nowWib.getUTCDay();

    let dayKey;
    if (!clean) {
        dayKey = INDEX_TO_DAY[currentDow];
    } else if (DAY_ALIAS[clean]) {
        dayKey = DAY_ALIAS[clean];
    } else {
        throw new Error('Hari tidak dikenali. Gunakan: senin, selasa, rabu, kamis, jumat, sabtu, atau minggu.');
    }

    const targetDow = DAY_INDEX[dayKey];
    const diffDays = (targetDow - currentDow + 7) % 7;
    const startUtcMs = Date.UTC(nowWib.getUTCFullYear(), nowWib.getUTCMonth(), nowWib.getUTCDate() + diffDays) - WIB_OFFSET_MS;
    const startSec = Math.floor(startUtcMs / 1000);
    const endSec = startSec + 86400 - 1;

    const gql = `
        query ($start: Int, $end: Int) {
            Page(page: 1, perPage: 40) {
                airingSchedules(airingAt_greater: $start, airingAt_lesser: $end, sort: TIME) {
                    airingAt
                    episode
                    media {
                        id
                        title { romaji english }
                        isAdult
                        format
                    }
                }
            }
        }
    `;
    const res = await queryAniList(gql, { start: startSec, end: endSec });
    const schedules = Array.isArray(res.data?.data?.Page?.airingSchedules)
        ? res.data.data.Page.airingSchedules
        : [];

    const seenIds = new Set();
    const items = [];
    for (const s of schedules) {
        if (!s?.media || s.media.isAdult) continue;
        if (seenIds.has(s.media.id)) continue;
        seenIds.add(s.media.id);

        const d = new Date(Number(s.airingAt) * 1000 + WIB_OFFSET_MS);
        const hh = String(d.getUTCHours()).padStart(2, '0');
        const mm = String(d.getUTCMinutes()).padStart(2, '0');
        const title = s.media.title?.romaji || s.media.title?.english || 'Untitled';
        const ep = s.episode || null;

        items.push({
            id: s.media.id,
            title,
            episode: ep,
            broadcast: { string: `${hh}:${mm} WIB${ep ? ` • Ep ${ep}` : ''}` }
        });
        if (items.length >= 15) break;
    }

    return { day: DAY_LABEL_ID[dayKey], items };
}

async function getAnimeSeasonNow(limit = 12) {
    const { season, year } = getCurrentAnimeSeason();
    const gql = `
        query ($season: MediaSeason, $year: Int, $perPage: Int) {
            Page(page: 1, perPage: $perPage) {
                media(type: ANIME, season: $season, seasonYear: $year, isAdult: false, sort: POPULARITY_DESC) {
                    id
                    title { romaji english }
                    averageScore
                    episodes
                    season
                    seasonYear
                    format
                }
            }
        }
    `;
    const res = await queryAniList(gql, { season, year, perPage: limit });
    const list = Array.isArray(res.data?.data?.Page?.media) ? res.data.data.Page.media : [];
    return list.slice(0, limit).map(m => ({
        id: m.id,
        title: m.title?.romaji || m.title?.english || 'Untitled',
        score: m.averageScore ? (m.averageScore / 10).toFixed(1) : null,
        episodes: m.episodes || null,
        season: m.season,
        seasonYear: m.seasonYear
    }));
}

async function getTopAnime(limit = 12) {
    const gql = `
        query ($perPage: Int) {
            Page(page: 1, perPage: $perPage) {
                media(type: ANIME, isAdult: false, sort: SCORE_DESC) {
                    id
                    title { romaji english }
                    averageScore
                    episodes
                    format
                }
            }
        }
    `;
    const res = await queryAniList(gql, { perPage: limit });
    const list = Array.isArray(res.data?.data?.Page?.media) ? res.data.data.Page.media : [];
    return list.slice(0, limit).map(m => ({
        id: m.id,
        title: m.title?.romaji || m.title?.english || 'Untitled',
        score: m.averageScore ? (m.averageScore / 10).toFixed(1) : null,
        episodes: m.episodes || null
    }));
}

async function searchAniList(query) {
    const clean = String(query || '').trim();
    if (!clean) throw new Error('Masukkan judul anime.');
    const gql = `
        query ($search: String) {
            Media(search: $search, type: ANIME) {
                id
                siteUrl
                title { romaji english native }
                format
                status
                episodes
                averageScore
                season
                seasonYear
                genres
                description(asHtml: false)
                coverImage { large }
            }
        }
    `;
    const res = await queryAniList(gql, { search: clean }, { allowNotFound: true });
    const media = res.data?.data?.Media;
    if (!media) throw new Error(`Anime "${clean}" tidak ditemukan di AniList.`);
    return media;
}

async function searchMangaDex(query) {
    const clean = String(query || '').trim();
    if (!clean) throw new Error('Masukkan judul komik/manga.');
    const res = await requestWithGuard('https://api.mangadex.org/manga', {
        headers: {
            'User-Agent': 'ShirokoBot/3.0',
            'Accept': 'application/json'
        },
        params: {
            title: clean,
            limit: 8,
            'includes[]': 'cover_art',
            'order[followedCount]': 'desc'
        },
        timeout: 15000
    });
    if (!res.data || typeof res.data !== 'object' || !Array.isArray(res.data.data)) {
        throw new Error('Layanan MangaDex mengembalikan respons tidak valid. Coba lagi nanti.');
    }
    const list = res.data.data;
    if (!list.length) throw new Error(`Komik "${clean}" tidak ditemukan di MangaDex.`);
    return list.map(m => {
        const attr = m.attributes || {};
        const title = attr.title?.en || attr.title?.id || attr.title?.ja || Object.values(attr.title || {})[0] || 'Untitled';
        const desc = attr.description?.en || attr.description?.id || '';
        const tags = (attr.tags || []).slice(0, 4).map(t => t.attributes?.name?.en).filter(Boolean);
        return {
            id: m.id,
            title,
            status: attr.status || '-',
            year: attr.year || '-',
            tags,
            desc: String(desc).replace(/\r?\n/g, ' ').slice(0, 160),
            url: `https://mangadex.org/title/${m.id}`
        };
    });
}

module.exports = {
    DAY_ALIAS,
    getCurrentAnimeSeason,
    getAnimeSchedule,
    getAnimeSeasonNow,
    getTopAnime,
    searchAniList,
    searchMangaDex
};
