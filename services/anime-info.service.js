// ==========================================
// ANIME INFO SERVICE — Jikan, AniList & MangaDex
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

async function getAnimeSchedule(dayInput = '') {
    const clean = String(dayInput || '').trim().toLowerCase();
    const day = DAY_ALIAS[clean] || '';
    const params = day ? { filter: day, limit: 15 } : { limit: 15 };
    const res = await requestWithGuard('https://api.jikan.moe/v4/schedules', { params, timeout: 15000 });
    const list = Array.isArray(res.data?.data) ? res.data.data : [];
    return { day: day || 'semua hari', items: list.slice(0, 12) };
}

async function getAnimeSeasonNow(limit = 12) {
    const res = await requestWithGuard('https://api.jikan.moe/v4/seasons/now', { params: { limit }, timeout: 15000 });
    return (res.data?.data || []).slice(0, limit);
}

async function getTopAnime(limit = 12) {
    const res = await requestWithGuard('https://api.jikan.moe/v4/top/anime', { params: { limit }, timeout: 15000 });
    return (res.data?.data || []).slice(0, limit);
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
    const res = await requestWithGuard('https://graphql.anilist.co', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        data: { query: gql, variables: { search: clean } },
        timeout: 15000
    });
    const media = res.data?.data?.Media;
    if (!media) throw new Error(`Anime "${clean}" tidak ditemukan di AniList.`);
    return media;
}

async function searchMangaDex(query) {
    const clean = String(query || '').trim();
    if (!clean) throw new Error('Masukkan judul komik/manga.');
    const res = await requestWithGuard('https://api.mangadex.org/manga', {
        params: {
            title: clean,
            limit: 8,
            'includes[]': 'cover_art',
            'order[followedCount]': 'desc'
        },
        timeout: 15000
    });
    const list = Array.isArray(res.data?.data) ? res.data.data : [];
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
    getAnimeSchedule,
    getAnimeSeasonNow,
    getTopAnime,
    searchAniList,
    searchMangaDex
};
