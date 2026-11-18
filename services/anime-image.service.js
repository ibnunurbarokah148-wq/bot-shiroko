// ==========================================
// SERVICE: ANIME IMAGE GATEWAY (Pixiv, Zerochan, Danbooru)
// Digunakan bersama oleh WhatsApp (,waifu / ,pixiv) dan Discord (!waifu)
// ==========================================
const axios = require('axios');
const cheerio = require('cheerio');
const { pixiv, ensurePixivAuth } = require('./pixiv.service');

const ZEROCHAN_UA = process.env.ZEROCHAN_USER_AGENT || 'ShirokoBot - bot_shiroko';
const DANBOORU_UA = 'ShirokoBot/1.0 (WhatsApp & Discord Bot)';
const PIXIV_HEADERS = {
    'Referer': 'https://app-api.pixiv.net/',
    'User-Agent': 'PixivIOSApp/7.13.3 (iOS 14.6; iPhone13,2)'
};

const GATEWAYS = {
    pixiv: { key: 'pixiv', label: 'Pixiv', supportsNsfw: true },
    zerochan: { key: 'zerochan', label: 'Zerochan', supportsNsfw: false },
    danbooru: { key: 'danbooru', label: 'Danbooru', supportsNsfw: true }
};

const ZEROCHAN_NOISE_TAGS = new Set([
    'ai art',
    'screenshot',
    'anime wallpaper',
    'hd wallpaper',
    'android & iphone wallpaper',
    'fanart',
    'wallpaper',
    'official art',
    'sketch',
    'monochrome'
]);

function shuffle(list) {
    const copy = [...list];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

function normalizeQuery(query) {
    return String(query || '').trim().replace(/\s+/g, ' ');
}

async function fetchTextWithTimeout(url, headers = {}, timeoutMs = 22000) {
    const response = await fetch(url, {
        headers,
        signal: AbortSignal.timeout(timeoutMs)
    });
    if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
    }
    return response.text();
}

// ==========================================
// 1. TAG / CHARACTER DISCOVERY PER GATEWAY
// ==========================================
async function searchPixivTags(query, limit = 15) {
    const clean = normalizeQuery(query);
    if (!clean) return [];

    const results = [];
    const seen = new Set();

    const addEntry = (tagName, translatedName = '') => {
        const tag = String(tagName || '').trim();
        if (!tag || seen.has(tag)) return;
        seen.add(tag);
        const trans = String(translatedName || '').trim();
        const label = trans && trans.toLowerCase() !== tag.toLowerCase()
            ? `${trans} (${tag})`
            : tag;
        results.push({ gateway: 'pixiv', tag, translatedName: trans, label });
    };

    try {
        await ensurePixivAuth();
        const res = await pixiv.searchAutoCompleteV2(clean);
        for (const item of res?.tags || []) {
            addEntry(item.name, item.translated_name);
        }
    } catch (err) {
        console.warn('[ANIME-IMG] Pixiv searchAutoCompleteV2 fallback:', err?.message || err);
    }

    if (results.length === 0) {
        try {
            const { data } = await axios.get(`https://www.pixiv.net/rpc/cps.php?keyword=${encodeURIComponent(clean)}`, {
                headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://www.pixiv.net/' },
                timeout: 12000
            });
            for (const item of data?.candidates || []) {
                addEntry(item.tag_name, '');
            }
        } catch (err) {
            console.warn('[ANIME-IMG] Pixiv cps.php fallback error:', err.message);
        }
    }

    if (results.length === 0) {
        addEntry(clean, '');
    }

    return results.slice(0, limit);
}

async function searchZerochanTags(query, limit = 20) {
    const clean = normalizeQuery(query);
    if (!clean) return [];

    const results = [];
    const seen = new Set();
    const queryWords = clean.toLowerCase().split(/\s+/).filter(Boolean);

    const addEntry = (name, category = '') => {
        const tag = String(name || '').trim();
        const key = tag.toLowerCase();
        if (!tag || seen.has(key)) return;
        if (queryWords.some(w => key === `${w} ai art`) || [...ZEROCHAN_NOISE_TAGS].some(noise => key.endsWith(` ${noise}`))) {
            return;
        }
        seen.add(key);
        results.push({ gateway: 'zerochan', tag, category, label: tag });
    };

    // 1. Endpoint suggest resmi Zerochan (cepat & menangkap relasi karakter utama)
    let discoveredParent = '';
    try {
        const suggestUrl = `https://www.zerochan.net/suggest?q=${encodeURIComponent(clean)}&limit=30`;
        const data = await fetchTextWithTimeout(suggestUrl, { 'User-Agent': ZEROCHAN_UA }, 18000);
        const lines = String(data || '').trim().split(/\r?\n/).filter(Boolean);
        for (const line of lines) {
            const [name, category, parent] = line.split('|');
            if (!discoveredParent && parent && parent !== '-' && queryWords.every(w => parent.toLowerCase().includes(w))) {
                discoveredParent = parent.trim();
            }
            if (name) addEntry(name, category || '');
        }
    } catch (err) {
        console.warn('[ANIME-IMG] Zerochan suggest error:', err.message);
    }

    // 2. Fallback suggest parent atau search HTML jika hasil awal masih sedikit
    if (results.length < 6 && discoveredParent) {
        try {
            const parentUrl = `https://www.zerochan.net/suggest?q=${encodeURIComponent(discoveredParent)}&limit=20`;
            const data = await fetchTextWithTimeout(parentUrl, { 'User-Agent': ZEROCHAN_UA }, 15000);
            const lines = String(data || '').trim().split(/\r?\n/).filter(Boolean);
            for (const line of lines) {
                const [name, category] = line.split('|');
                if (name) addEntry(name, category || '');
            }
        } catch {}
    }

    if (results.length < 3) {
        try {
            const searchUrl = `https://www.zerochan.net/search?q=${encodeURIComponent(clean)}`;
            const html = await fetchTextWithTimeout(searchUrl, { 'User-Agent': ZEROCHAN_UA, 'Accept': 'text/html' }, 22000);
            const $ = cheerio.load(String(html || ''));
            $('#menu a, #tags a, ul.tags a, .tag-list a').each((_, el) => {
                const text = $(el).text().trim();
                const lower = text.toLowerCase();
                if (text && queryWords.every(w => lower.includes(w))) {
                    addEntry(text, 'Tag');
                }
            });
        } catch (err) {
            console.warn('[ANIME-IMG] Zerochan search tags error:', err.message);
        }
    }

    if (results.length === 0) {
        addEntry(clean, 'Query');
    }

    return results.slice(0, limit);
}

async function searchDanbooruTags(query, limit = 20) {
    const clean = normalizeQuery(query).toLowerCase().replace(/\s+/g, '_').replace(/[*?]/g, '');
    if (!clean) return [];

    const fetchTags = async (pattern) => {
        const { data } = await axios.get('https://danbooru.donmai.us/tags.json', {
            params: {
                'search[name_or_alias_matches]': pattern,
                'search[order]': 'count',
                limit: 30
            },
            headers: { 'User-Agent': DANBOORU_UA },
            timeout: 15000
        });
        return Array.isArray(data) ? data : [];
    };

    let tags = [];
    try {
        tags = await fetchTags(`*${clean}*`);
        if (tags.length === 0 && clean.includes('_')) {
            const firstWord = clean.split('_')[0];
            if (firstWord.length >= 2) tags = await fetchTags(`*${firstWord}*`);
        }
    } catch (err) {
        console.warn('[ANIME-IMG] Danbooru tags error:', err.message);
    }

    const valid = tags
        .filter(t => t && !t.is_deprecated && Number(t.post_count) > 0)
        .sort((a, b) => Number(b.post_count) - Number(a.post_count))
        .slice(0, limit)
        .map(t => ({
            gateway: 'danbooru',
            tag: t.name,
            postCount: Number(t.post_count),
            label: `${String(t.name).replace(/_/g, ' ')} (${t.post_count} posts)`
        }));

    if (valid.length === 0) {
        return [{
            gateway: 'danbooru',
            tag: clean,
            postCount: 0,
            label: clean.replace(/_/g, ' ')
        }];
    }

    return valid;
}

async function searchTags(gateway, query, limit = 20) {
    if (gateway === 'pixiv') return searchPixivTags(query, Math.min(limit, 15));
    if (gateway === 'zerochan') return searchZerochanTags(query, limit);
    if (gateway === 'danbooru') return searchDanbooruTags(query, limit);
    throw new Error(`Gateway tidak dikenali: ${gateway}`);
}

// ==========================================
// 2. POST / ARTWORK FETCHING PER GATEWAY
// ==========================================
function filterPixivIllusts(illusts, isNsfw) {
    return (illusts || []).filter(img => {
        if (!img) return false;
        const imgUrl = img.image_urls?.large || img.image_urls?.medium;
        if (!imgUrl) return false;
        const hasR18Tag = Array.isArray(img.tags) && img.tags.some(t => /r-18/i.test(t?.name || ''));
        const isImgNsfw = Number(img.x_restrict) > 0 || hasR18Tag;
        return isNsfw ? isImgNsfw : !isImgNsfw;
    });
}

function mapPixivIllust(illust, isNsfw) {
    const primaryUrl = illust.image_urls?.large || illust.image_urls?.medium;
    const fallbackUrl = illust.image_urls?.medium || primaryUrl;
    return {
        gateway: 'pixiv',
        id: String(illust.id),
        title: illust.title || 'Pixiv Artwork',
        author: illust.user?.name || 'Unknown Artist',
        likes: Number(illust.total_bookmarks || 0),
        sourceUrl: `https://www.pixiv.net/artworks/${illust.id}`,
        imageUrl: primaryUrl,
        fallbackImageUrl: fallbackUrl,
        referer: 'https://app-api.pixiv.net/',
        headers: PIXIV_HEADERS,
        isNsfw: Boolean(isNsfw)
    };
}

async function fetchPixivPosts(tagName, { isNsfw = false, page = 1, activeQuery = null } = {}) {
    await ensurePixivAuth();
    const cleanTag = String(tagName || '').trim();
    const offset = Math.max(0, (page - 1) * 30);

    // Jika sudah ada query tier yang terbukti menghasilkan data pada halaman 1,
    // gunakan query tersebut untuk pagination (,next).
    const candidates = activeQuery
        ? [activeQuery]
        : (cleanTag.includes('users')
            ? [cleanTag]
            : [
                `${cleanTag} 1000users入り`,
                `${cleanTag} 500users入り`,
                `${cleanTag} 100users入り`,
                cleanTag
            ]);

    let bestItems = [];
    let bestQuery = candidates[candidates.length - 1];
    let hasMore = false;

    for (const q of candidates) {
        try {
            const res = await pixiv.searchIllust(q, offset > 0 ? { offset } : undefined);
            let filtered = filterPixivIllusts(res?.illusts || [], isNsfw);

            // Jika memakai raw tag tanpa users入り, prioritaskan yang >= 100 bookmark bila tersedia
            if (q === cleanTag && !cleanTag.includes('users')) {
                const popular = filtered.filter(item => Number(item.total_bookmarks || 0) >= 100);
                if (popular.length >= 3) filtered = popular;
            }

            if (filtered.length > bestItems.length) {
                bestItems = filtered;
                bestQuery = q;
                hasMore = Boolean(res?.next_url);
            }

            if (filtered.length >= 3) break;
        } catch (err) {
            console.warn(`[ANIME-IMG] Pixiv search error (${q}):`, err?.message || err);
        }
    }

    return {
        items: shuffle(bestItems).map(illust => mapPixivIllust(illust, isNsfw)),
        usedQuery: bestQuery,
        hasMore
    };
}

async function fetchZerochanPosts(tagName, { page = 1 } = {}) {
    const slug = encodeURIComponent(String(tagName || '').trim()).replace(/%20/g, '+');
    const url = `https://www.zerochan.net/${slug}?s=fav&p=${page}`;

    const html = await fetchTextWithTimeout(url, { 'User-Agent': ZEROCHAN_UA, 'Accept': 'text/html' }, 25000);

    const $ = cheerio.load(String(html || ''));
    const rawItems = [];
    const seenIds = new Set();

    $('#thumbs2 li').each((_, el) => {
        const href = $(el).find('a').first().attr('href') || '';
        const id = $(el).attr('data-id') || href.replace(/[^0-9]/g, '');
        if (!id || seenIds.has(id)) return;
        seenIds.add(id);
        const img = $(el).find('img').first();
        rawItems.push({
            gateway: 'zerochan',
            id: String(id),
            tag: tagName,
            title: img.attr('alt') || tagName,
            author: tagName,
            thumb: img.attr('data-src') || img.attr('src') || null,
            sourceUrl: `https://www.zerochan.net/${id}`,
            needsResolve: true,
            isNsfw: false
        });
    });

    return {
        items: shuffle(rawItems),
        usedQuery: tagName,
        hasMore: rawItems.length >= 20
    };
}

async function resolveZerochanItem(item) {
    if (!item?.needsResolve) return item;

    let full = null;
    let large = null;
    let source = item.sourceUrl;
    let primary = item.tag || item.title;

    try {
        const jsonText = await fetchTextWithTimeout(`https://www.zerochan.net/${item.id}?json`, { 'User-Agent': ZEROCHAN_UA }, 20000);
        const data = JSON.parse(jsonText);
        full = data?.full || null;
        large = data?.large || null;
        if (data?.source && String(data.source).startsWith('http')) source = data.source;
        if (data?.primary) primary = data.primary;
    } catch {
        // Fallback scrape halaman post jika endpoint ?json bermasalah
        try {
            const html = await fetchTextWithTimeout(`https://www.zerochan.net/${item.id}`, {
                'User-Agent': ZEROCHAN_UA,
                'Accept': 'text/html'
            }, 20000);
            const $ = cheerio.load(String(html || ''));
            full = $('a.preview').attr('href') || $('meta[property="og:image"]').attr('content') || null;
            large = $('#large img').attr('src') || full;
            const extSrc = $('a[href*="pixiv.net"], a[href*="twitter.com"], a[href*="x.com"]').first().attr('href');
            if (extSrc) source = extSrc;
        } catch {}
    }

    const imageUrl = large || full || item.thumb;
    if (!imageUrl) throw new Error('URL gambar Zerochan tidak ditemukan.');

    return {
        ...item,
        title: primary || item.title,
        author: primary || item.author,
        sourceUrl: source,
        imageUrl,
        fallbackImageUrl: full || large || item.thumb,
        headers: { 'User-Agent': ZEROCHAN_UA, 'Referer': 'https://www.zerochan.net/' },
        needsResolve: false
    };
}

async function fetchDanbooruPosts(tagName, { isNsfw = false, page = 1 } = {}) {
    const cleanTag = String(tagName || '').trim().replace(/\s+/g, '_');

    // Danbooru membatasi max 2 tag untuk request anonim:
    // gunakan <tag> order:favcount (2 tag) agar mendapat karya populer (100+ fav) lalu filter rating secara lokal.
    let raw = [];
    try {
        const { data } = await axios.get('https://danbooru.donmai.us/posts.json', {
            params: {
                tags: `${cleanTag} order:favcount`,
                limit: 100,
                page
            },
            headers: { 'User-Agent': DANBOORU_UA },
            timeout: 15000
        });
        raw = Array.isArray(data) ? data : [];
    } catch {
        const ratingTag = isNsfw ? 'rating:e' : 'rating:g';
        const { data } = await axios.get('https://danbooru.donmai.us/posts.json', {
            params: {
                tags: `${cleanTag} ${ratingTag}`,
                limit: 50,
                page
            },
            headers: { 'User-Agent': DANBOORU_UA },
            timeout: 15000
        });
        raw = Array.isArray(data) ? data : [];
    }

    const baseValid = raw.filter(post => {
        if (!post || post.is_deleted) return false;
        const url = post.large_file_url || post.file_url;
        if (!url) return false;
        return /\.(?:jpg|jpeg|png|webp)(?:\?|$)/i.test(url);
    });

    let imagePosts;
    if (isNsfw) {
        imagePosts = baseValid.filter(p => p.rating === 'e' || p.rating === 'q');
        if (imagePosts.length === 0) imagePosts = baseValid.filter(p => p.rating !== 'g');
    } else {
        imagePosts = baseValid.filter(p => p.rating === 'g');
        if (imagePosts.length < 3) imagePosts = baseValid.filter(p => p.rating === 'g' || p.rating === 's');
    }

    // Prioritaskan post yang populer (fav_count/score >= 100 -> >= 20 -> >= 5) secara lokal
    let ranked = imagePosts.filter(p => Number(p.fav_count || 0) >= 100 || Number(p.score || 0) >= 100);
    if (ranked.length < 3) {
        const popular20 = imagePosts.filter(p => Number(p.fav_count || 0) >= 20 || Number(p.score || 0) >= 20);
        if (popular20.length >= 3) ranked = popular20;
    }
    if (ranked.length < 3) {
        const popular5 = imagePosts.filter(p => Number(p.fav_count || 0) >= 5 || Number(p.score || 0) >= 5);
        if (popular5.length >= 3) ranked = popular5;
    }
    if (ranked.length === 0) {
        ranked = imagePosts;
    }

    const mapped = shuffle(ranked).map(post => ({
        gateway: 'danbooru',
        id: String(post.id),
        title: (post.tag_string_character || cleanTag).replace(/_/g, ' '),
        author: (post.tag_string_artist || 'Unknown Artist').replace(/_/g, ' '),
        likes: Number(post.fav_count ?? post.score ?? 0),
        sourceUrl: `https://danbooru.donmai.us/posts/${post.id}`,
        imageUrl: post.large_file_url || post.file_url,
        fallbackImageUrl: post.file_url || post.large_file_url,
        headers: { 'User-Agent': DANBOORU_UA },
        isNsfw: Boolean(isNsfw)
    }));

    return {
        items: mapped,
        usedQuery: cleanTag,
        hasMore: raw.length >= 80
    };
}

async function fetchPosts(gateway, tagName, options = {}) {
    if (gateway === 'pixiv') return fetchPixivPosts(tagName, options);
    if (gateway === 'zerochan') return fetchZerochanPosts(tagName, options);
    if (gateway === 'danbooru') return fetchDanbooruPosts(tagName, options);
    throw new Error(`Gateway tidak dikenali: ${gateway}`);
}

async function downloadGatewayImage(item) {
    const resolved = item?.needsResolve ? await resolveZerochanItem(item) : item;
    const urls = [...new Set([resolved.imageUrl, resolved.fallbackImageUrl].filter(Boolean))];
    let lastError = null;

    for (const targetUrl of urls) {
        try {
            if (resolved.gateway === 'zerochan') {
                const res = await fetch(targetUrl, {
                    headers: resolved.headers || { 'User-Agent': ZEROCHAN_UA, 'Referer': 'https://www.zerochan.net/' },
                    signal: AbortSignal.timeout(25000)
                });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const buffer = Buffer.from(await res.arrayBuffer());
                if (buffer.length > 0) {
                    return { buffer, item: resolved };
                }
                continue;
            }
            const response = await axios.get(targetUrl, {
                responseType: 'arraybuffer',
                headers: resolved.headers || { 'User-Agent': DANBOORU_UA },
                timeout: 20000,
                maxContentLength: 20 * 1024 * 1024
            });
            const buffer = Buffer.from(response.data);
            if (buffer.length > 0) {
                return { buffer, item: resolved };
            }
        } catch (err) {
            lastError = err;
        }
    }

    throw lastError || new Error('Gagal mengunduh gambar dari server sumber.');
}

module.exports = {
    GATEWAYS,
    searchTags,
    searchPixivTags,
    searchZerochanTags,
    searchDanbooruTags,
    fetchPosts,
    fetchPixivPosts,
    fetchZerochanPosts,
    fetchDanbooruPosts,
    resolveZerochanItem,
    downloadGatewayImage
};
