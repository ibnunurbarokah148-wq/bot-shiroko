// ==========================================
// SERVICE: ALL-IN-ONE MEDIA DOWNLOADER
// Mendukung Instagram, YouTube, TikTok, Pinterest, Facebook, Twitter, CapCut, Spotify, MediaFire
// ==========================================
const axios = require('axios');
const cheerio = require('cheerio');

const DEFAULT_TIMEOUT = 35000;
const HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36'
};

const PLATFORMS = [
    { key: 'instagram', patterns: ['instagram.com/p/', 'instagram.com/reel/', 'instagram.com/reels/', 'instagram.com/tv/', 'instagram.com/share/', 'instagr.am/'] },
    { key: 'youtube', patterns: ['youtube.com/watch', 'youtu.be/', 'youtube.com/shorts/'] },
    { key: 'tiktok', patterns: ['tiktok.com/', 'vt.tiktok.com/', 'vm.tiktok.com/'] },
    { key: 'pinterest', patterns: ['pinterest.com/pin/', 'pin.it/'] },
    { key: 'facebook', patterns: ['facebook.com/', 'fb.watch/', 'fb.com/'] },
    { key: 'twitter', patterns: ['twitter.com/', 'x.com/'] },
    { key: 'capcut', patterns: ['capcut.com/'] },
    { key: 'spotify', patterns: ['open.spotify.com/track/', 'open.spotify.com/playlist/', 'open.spotify.com/album/'] },
    { key: 'mediafire', patterns: ['mediafire.com/file/'] }
];

function detectPlatform(url) {
    const raw = String(url || '').trim().toLowerCase();
    for (const p of PLATFORMS) {
        if (p.patterns.some(pattern => raw.includes(pattern))) return p.key;
    }
    return null;
}

// ==========================================
// 1. INSTAGRAM DOWNLOADER
// ==========================================
async function downloadInstagram(url) {
    // Endpoint 1: Delirius API
    try {
        const { data } = await axios.get(`https://api.delirius.online/download/instagram?url=${encodeURIComponent(url)}`, {
            headers: HEADERS,
            timeout: DEFAULT_TIMEOUT
        });
        if (data?.data && Array.isArray(data.data) && data.data.length > 0) {
            const media = data.data.map(item => ({
                type: (item.type === 'video' || String(item.url || '').includes('.mp4')) ? 'video' : 'image',
                url: item.url || item.download,
                thumbnail: item.thumbnail || null
            })).filter(m => !!m.url);
            if (media.length > 0) {
                return { title: 'Instagram Media', author: 'Instagram', media };
            }
        }
    } catch {}

    // Endpoint 2: Azbry API (carousel support)
    try {
        const { data } = await axios.get('https://api.azbry.com/api/download/instagramv2', {
            params: { url },
            headers: HEADERS,
            timeout: DEFAULT_TIMEOUT
        });
        if (data && data.status && Array.isArray(data.links) && data.links.length > 0) {
            const media = data.links.map(item => {
                const isVid = String(item.type || '').toLowerCase().includes('video') || String(item.url || '').includes('.mp4');
                return {
                    type: isVid ? 'video' : 'image',
                    url: item.url,
                    thumbnail: item.thumbnail || null
                };
            });
            return {
                title: data.links[0]?.text || data.author || 'Instagram Media',
                author: data.author || 'Instagram User',
                media
            };
        }
    } catch {}

    // Endpoint 3: Siputzx API
    try {
        const { data } = await axios.get(`https://api.siputzx.my.id/api/d/ig?url=${encodeURIComponent(url)}`, {
            headers: HEADERS,
            timeout: DEFAULT_TIMEOUT
        });
        const items = data?.data || data?.result;
        if (Array.isArray(items) && items.length > 0) {
            const media = items.map(item => ({
                type: (item.type === 'video' || String(item.url || '').includes('.mp4')) ? 'video' : 'image',
                url: item.url || item.link,
                thumbnail: item.thumbnail || null
            })).filter(m => !!m.url);
            if (media.length > 0) {
                return { title: 'Instagram Media', author: 'Instagram', media };
            }
        }
    } catch {}

    throw new Error('Gagal mengambil media Instagram dari semua server penyedia.');
}

// ==========================================
// 2. YOUTUBE DOWNLOADER (MP4 / MP3)
// ==========================================
const YOUTUBE_ID_REGEX = /(?:youtube\.com\/(?:[^/]+\/.+\/|(?:v|e(?:mbed)?|shorts)\/|.*[?&]v=)|youtu\.be\/)([^"&?/\s]{11})/;

async function downloadYouTubeYmcdn(url, isAudio) {
    const videoId = String(url || '').match(YOUTUBE_ID_REGEX)?.[1];
    if (!videoId) return null;

    const client = axios.create({
        timeout: 45000,
        headers: {
            'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36',
            'Referer': 'https://id.ytmp3.mobi/'
        }
    });

    const { data: init } = await client.get('https://d.ymcdn.org/api/v1/init', {
        params: { p: 'y', 23: '1llum1n471', _: Math.random() }
    });
    if (!init?.convertURL) return null;

    const { data: convert } = await client.get(init.convertURL, {
        params: { v: videoId, f: isAudio ? 'mp3' : 'mp4', _: Math.random() }
    });
    if (!convert?.progressURL || !convert?.downloadURL) return null;

    let progress = 0;
    let title = convert.title || 'YouTube Media';
    for (let attempt = 0; attempt < 20 && progress < 3; attempt++) {
        const { data } = await client.get(convert.progressURL);
        if ((data?.error || 0) > 0) return null;
        progress = Number(data?.progress || 0);
        title = data?.title || title;
        if (progress < 3) await new Promise(r => setTimeout(r, 300));
    }

    if (progress < 3) return null;
    return {
        title,
        author: 'YouTube',
        duration: '-',
        thumbnail: null,
        url: convert.downloadURL,
        type: isAudio ? 'audio' : 'video'
    };
}

async function downloadYouTube(url, type = 'mp4') {
    const isAudio = type === 'mp3' || type === 'audio';

    // Endpoint 1: Delirius API
    try {
        const endpoint = isAudio
            ? `https://api.delirius.online/download/ytmp3?url=${encodeURIComponent(url)}`
            : `https://api.delirius.online/download/ytmp4?url=${encodeURIComponent(url)}`;
        const { data } = await axios.get(endpoint, { headers: HEADERS, timeout: DEFAULT_TIMEOUT });
        const d = data?.data;
        const dlUrl = d?.download && (typeof d.download === 'string' ? d.download : d.download.url);
        if (dlUrl) {
            return {
                title: d.title || 'YouTube Media',
                author: d.author || 'YouTube',
                duration: d.duration || '-',
                thumbnail: d.image || null,
                url: dlUrl,
                type: isAudio ? 'audio' : 'video'
            };
        }
    } catch {}

    // Endpoint 2: Ymcdn Direct Converter (Referensi Elaina-MD ytdl.js)
    try {
        const ymRes = await downloadYouTubeYmcdn(url, isAudio);
        if (ymRes?.url) return ymRes;
    } catch {}

    // Endpoint 3: Nexray API
    try {
        const endpoint = isAudio
            ? `https://api.nexray.eu.cc/downloader/v1/ytmp3?url=${encodeURIComponent(url)}`
            : `https://api.nexray.eu.cc/downloader/v1/ytmp4?url=${encodeURIComponent(url)}`;
        const { data } = await axios.get(endpoint, { headers: HEADERS, timeout: DEFAULT_TIMEOUT });
        if (data?.status && data?.result?.url) {
            return {
                title: data.result.title || 'YouTube Media',
                author: 'YouTube',
                duration: data.result.duration || '-',
                thumbnail: null,
                url: data.result.url,
                type: isAudio ? 'audio' : 'video'
            };
        }
    } catch {}

    throw new Error(`Gagal mengunduh media YouTube (${type}).`);
}

// ==========================================
// 2B. TIKTOK DOWNLOADER (Referensi Elaina-MD aio.js)
// ==========================================
async function fetchTikTokDetail(url) {
    try {
        const { data: body } = await axios.post(
            'https://www.tikwm.com/api/',
            {},
            {
                headers: {
                    Accept: 'application/json, text/javascript, */*; q=0.01',
                    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                    Origin: 'https://www.tikwm.com',
                    Referer: 'https://www.tikwm.com/',
                    'User-Agent': HEADERS['User-Agent'],
                    'X-Requested-With': 'XMLHttpRequest'
                },
                params: { url, count: 12, cursor: 0, web: 1, hd: 1 },
                timeout: DEFAULT_TIMEOUT
            }
        );

        const res = body?.data;
        if (body?.code === 0 && res) {
            const normalizeTikWmUrl = (raw) => {
                if (!raw) return null;
                return String(raw).startsWith('http') ? raw : `https://www.tikwm.com${raw}`;
            };
            const playUrl = normalizeTikWmUrl(res.hdplay || res.play || res.wmplay);
            const musicUrl = normalizeTikWmUrl(res.music);
            const images = Array.isArray(res.images) ? res.images.map(normalizeTikWmUrl).filter(Boolean) : [];
            if (images.length > 0 || playUrl) {
                return {
                    title: res.title || 'TikTok Media',
                    author: res.author?.nickname || res.author?.unique_id || 'TikTok User',
                    images,
                    play: playUrl,
                    music: musicUrl,
                    raw: res
                };
            }
        }
    } catch {}

    throw new Error('Gagal mengunduh media TikTok.');
}

async function downloadTikTok(url) {
    const detail = await fetchTikTokDetail(url);
    const media = detail.images.length > 0
        ? detail.images.map(imgUrl => ({ type: 'image', url: imgUrl }))
        : (detail.play ? [{ type: 'video', url: detail.play }] : []);

    if (!media.length) throw new Error('Gagal mengunduh media TikTok.');
    return {
        title: detail.title,
        author: detail.author,
        media,
        music: detail.music
    };
}

// ==========================================
// 3. PINTEREST DOWNLOADER (Foto / Video)
// ==========================================
async function downloadPinterest(url) {
    // Endpoint 1: Direct Scraping Pinimg (paling cepat & tidak butuh pihak ketiga)
    try {
        const { data: html } = await axios.get(url, {
            headers: HEADERS,
            timeout: 20000,
            maxRedirects: 5
        });
        const mp4 = html.match(/https:\/\/v1\.pinimg\.com\/videos\/[^\s"'\\]+\.mp4/i)?.[0];
        const img = html.match(/https:\/\/i\.pinimg\.com\/originals\/[^\s"'\\]+\.(?:jpg|jpeg|png|webp|gif)/i)?.[0]
            || html.match(/https:\/\/i\.pinimg\.com\/736x\/[^\s"'\\]+\.(?:jpg|jpeg|png|webp)/i)?.[0];
        const rawTitle = html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.replace(/\s*\|\s*Pinterest.*$/i, '')?.trim();

        if (mp4 || img) {
            return {
                title: rawTitle || 'Pinterest Media',
                url: mp4 || img,
                type: mp4 ? 'video' : 'image'
            };
        }
    } catch {}

    // Endpoint 2: Delirius API
    try {
        const { data } = await axios.get(`https://api.delirius.online/download/pinterest?url=${encodeURIComponent(url)}`, {
            headers: HEADERS,
            timeout: DEFAULT_TIMEOUT
        });
        const res = data?.data;
        const dlUrl = res?.url || res?.download || (Array.isArray(res) ? res[0]?.url : null);
        if (dlUrl) {
            const isVideo = String(dlUrl).includes('.mp4');
            return {
                title: res.title || 'Pinterest Media',
                url: dlUrl,
                type: isVideo ? 'video' : 'image'
            };
        }
    } catch {}

    throw new Error('Gagal mengambil media Pinterest.');
}

// ==========================================
// 4. FACEBOOK DOWNLOADER
// ==========================================
async function downloadFacebook(url) {
    // Endpoint 1: Delirius API
    try {
        const { data } = await axios.get(`https://api.delirius.online/download/facebook?url=${encodeURIComponent(url)}`, {
            headers: HEADERS,
            timeout: DEFAULT_TIMEOUT
        });
        const res = data?.data;
        const dlUrl = res?.hd || res?.sd || res?.url || (Array.isArray(res?.urls) ? res.urls[0] : null);
        if (dlUrl) {
            return {
                title: res?.title || 'Facebook Video',
                url: dlUrl,
                type: 'video'
            };
        }
    } catch {}

    // Endpoint 2: Siputzx API
    try {
        const { data } = await axios.get(`https://api.siputzx.my.id/api/d/facebook?url=${encodeURIComponent(url)}`, {
            headers: HEADERS,
            timeout: DEFAULT_TIMEOUT
        });
        const res = data?.data || data?.result;
        const dlUrl = res?.hd || res?.sd || res?.url || (Array.isArray(res) ? res[0]?.url : null);
        if (dlUrl) {
            return {
                title: res?.title || 'Facebook Video',
                url: dlUrl,
                type: 'video'
            };
        }
    } catch {}

    throw new Error('Gagal mengunduh video Facebook.');
}

// ==========================================
// 5. TWITTER / X DOWNLOADER
// ==========================================
async function downloadTwitter(url) {
    // Endpoint 1: Delirius API
    try {
        const { data } = await axios.get(`https://api.delirius.online/download/twitter?url=${encodeURIComponent(url)}`, {
            headers: HEADERS,
            timeout: DEFAULT_TIMEOUT
        });
        const res = data?.data;
        const dlUrl = res?.HD || res?.SD || res?.url || (Array.isArray(res?.media) ? res.media[0]?.url : null);
        if (dlUrl) {
            return {
                title: res?.caption || res?.title || 'Twitter / X Media',
                url: dlUrl,
                type: 'video'
            };
        }
    } catch {}

    // Endpoint 2: FxTwitter API fallback
    try {
        const match = String(url).match(/(?:twitter\.com|x\.com)\/([^/]+)\/status\/(\d+)/i);
        if (match) {
            const { data } = await axios.get(`https://api.fxtwitter.com/${match[1]}/status/${match[2]}`, {
                headers: HEADERS,
                timeout: 15000
            });
            const tweet = data?.tweet;
            const mediaItem = tweet?.media?.videos?.[0] || tweet?.media?.all?.[0];
            if (mediaItem?.url) {
                return {
                    title: tweet.text || 'Twitter / X Media',
                    url: mediaItem.url,
                    type: mediaItem.type === 'photo' ? 'image' : 'video'
                };
            }
        }
    } catch {}

    throw new Error('Gagal mengunduh media Twitter/X.');
}

// ==========================================
// 6. CAPCUT DOWNLOADER (No Watermark)
// ==========================================
async function downloadCapCut(url) {
    try {
        const { data } = await axios.get(`https://api.delirius.online/download/capcut?url=${encodeURIComponent(url)}`, {
            headers: HEADERS,
            timeout: DEFAULT_TIMEOUT
        });
        const res = data?.data;
        const dlUrl = res?.video || res?.url || res?.download;
        if (dlUrl) {
            return {
                title: res?.title || 'CapCut Template Video',
                author: res?.author || '-',
                url: dlUrl,
                type: 'video'
            };
        }
    } catch {}

    try {
        const { data } = await axios.get(`https://api.siputzx.my.id/api/d/capcut?url=${encodeURIComponent(url)}`, {
            headers: HEADERS,
            timeout: DEFAULT_TIMEOUT
        });
        const res = data?.data || data?.result;
        const dlUrl = res?.video || res?.url || res?.link;
        if (dlUrl) {
            return {
                title: res?.title || 'CapCut Video',
                author: res?.author || '-',
                url: dlUrl,
                type: 'video'
            };
        }
    } catch {}

    throw new Error('Gagal mengambil template CapCut tanpa watermark.');
}

// ==========================================
// 7. SPOTIFY DOWNLOADER / SEARCH
// ==========================================
async function downloadSpotify(urlOrQuery) {
    const isUrl = urlOrQuery.includes('spotify.com');

    if (isUrl) {
        try {
            const { data } = await axios.get(`https://api.delirius.online/download/spotifydl?url=${encodeURIComponent(urlOrQuery)}`, {
                headers: HEADERS,
                timeout: DEFAULT_TIMEOUT
            });
            const d = data?.data;
            const dlUrl = d?.url || d?.download;
            if (dlUrl) {
                return {
                    title: d.title || 'Spotify Track',
                    artist: d.author || d.artist || 'Artist',
                    thumbnail: d.image || null,
                    url: typeof dlUrl === 'string' ? dlUrl : dlUrl.url,
                    type: 'audio'
                };
            }
        } catch {}

        try {
            const { data } = await axios.get(`https://api.nexray.eu.cc/downloader/spotify?url=${encodeURIComponent(urlOrQuery)}`, {
                headers: HEADERS,
                timeout: DEFAULT_TIMEOUT
            });
            if (data?.status && data?.result?.url) {
                return {
                    title: data.result.title || 'Spotify Track',
                    artist: data.result.artist || 'Artist',
                    thumbnail: null,
                    url: data.result.url,
                    type: 'audio'
                };
            }
        } catch {}
    } else {
        // Search by title
        try {
            const { data } = await axios.get(`https://api.delirius.online/search/spotify?q=${encodeURIComponent(urlOrQuery)}&limit=1`, {
                headers: HEADERS,
                timeout: DEFAULT_TIMEOUT
            });
            const firstHit = data?.data?.[0];
            if (firstHit?.url) {
                return downloadSpotify(firstHit.url);
            }
        } catch {}
    }

    throw new Error('Gagal mengunduh audio Spotify.');
}

// ==========================================
// 8. MEDIAFIRE DOWNLOADER
// ==========================================
async function downloadMediaFire(url) {
    try {
        const { data: html } = await axios.get(url, { headers: HEADERS, timeout: DEFAULT_TIMEOUT });
        const $ = cheerio.load(html);
        const dlBtn = $('#downloadButton').attr('href');
        const filename = $('.filename').text().trim() || $('.dl-btn-label').attr('title') || 'mediafire_file';
        const size = $('.details li:contains("File size") span').text().trim() || '';

        if (dlBtn && dlBtn.startsWith('http')) {
            return {
                title: filename,
                size,
                url: dlBtn
            };
        }
    } catch {}

    // Fallback API
    try {
        const { data } = await axios.get(`https://api.delirius.online/download/mediafire?url=${encodeURIComponent(url)}`, {
            headers: HEADERS,
            timeout: DEFAULT_TIMEOUT
        });
        const res = data?.data;
        if (res?.link || res?.url) {
            return {
                title: res.filename || res.title || 'mediafire_file',
                size: res.size || '-',
                url: res.link || res.url
            };
        }
    } catch {}

    throw new Error('Gagal mengambil direct link MediaFire.');
}

// Helper download buffer media
async function fetchBuffer(url, timeout = 45000) {
    const response = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout,
        headers: HEADERS,
        maxContentLength: 95 * 1024 * 1024,
        maxBodyLength: 95 * 1024 * 1024
    });
    return Buffer.from(response.data);
}

module.exports = {
    detectPlatform,
    downloadInstagram,
    downloadYouTube,
    fetchTikTokDetail,
    downloadTikTok,
    downloadPinterest,
    downloadFacebook,
    downloadTwitter,
    downloadCapCut,
    downloadSpotify,
    downloadMediaFire,
    fetchBuffer
};
