// ==========================================
// KOMIKU SERVICE — Cari, Detail & Baca Komik (PDF) dari komiku.org
// ==========================================
const axios = require('axios');
const cheerio = require('cheerio');
const sharp = require('sharp');
const PDFDocument = require('pdfkit');
const { requestWithGuard, assertSafeUrl } = require('../utils/scraper-runner');

const BASE_URL = 'https://komiku.org';
const API_URL = 'https://api.komiku.org';
const KOMIKU_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
    'Referer': 'https://komiku.org/'
};

function cleanText(str) {
    return str ? String(str).replace(/\s+/g, ' ').trim() : '';
}

function extractSlug(urlStr) {
    try {
        const parsed = new URL(urlStr, BASE_URL);
        const segs = parsed.pathname.split('/').filter(Boolean);
        return segs[segs.length - 1] || '';
    } catch {
        const segs = String(urlStr || '').split('/').filter(Boolean);
        return segs[segs.length - 1] || '';
    }
}

function normalizeKomikuUrl(input, kind = 'manga') {
    const raw = String(input || '').trim();
    if (!raw) throw new Error('Masukkan slug atau URL komik Komiku.');

    if (/^https?:\/\//i.test(raw)) {
        const parsed = assertSafeUrl(raw);
        const host = parsed.hostname.toLowerCase();
        if (host !== 'komiku.org' && host !== 'www.komiku.org') {
            throw new Error('URL harus berasal dari domain komiku.org.');
        }
        return parsed.toString();
    }

    let slug = raw.replace(/^\/+|\/+$/g, '');
    if (kind === 'manga') {
        slug = slug.replace(/^manga\//i, '');
    }
    if (!/^[a-z0-9][a-z0-9._-]*$/i.test(slug)) {
        throw new Error('Format slug Komiku tidak valid.');
    }
    return kind === 'manga' ? `${BASE_URL}/manga/${slug}/` : `${BASE_URL}/${slug}/`;
}

function isValidKomikuPageImage(src) {
    if (!src || !/^https?:\/\//i.test(src)) return false;
    const lower = src.toLowerCase();
    const blocked = ['/asset/img/', 'opening.', 'closing.', 'logo', 'banner', '.svg', 'wmkomiku', 'iklan'];
    return !blocked.some(tok => lower.includes(tok));
}

async function searchKomiku(query, limit = 8) {
    const clean = cleanText(query);
    if (!clean) throw new Error('Masukkan judul komik yang ingin dicari.');

    let html = '';
    try {
        const res = await requestWithGuard(`${API_URL}/?post_type=manga&s=${encodeURIComponent(clean)}`, {
            responseType: 'text',
            headers: KOMIKU_HEADERS,
            timeout: 15000
        });
        html = typeof res.data === 'string' ? res.data : '';
    } catch {}

    if (!html || !html.includes('bge')) {
        const res = await requestWithGuard(`${BASE_URL}/?post_type=manga&s=${encodeURIComponent(clean)}`, {
            responseType: 'text',
            headers: KOMIKU_HEADERS,
            timeout: 15000
        });
        html = typeof res.data === 'string' ? res.data : '';
    }

    if (!html) throw new Error('Gagal mengambil data pencarian dari Komiku.');

    const $ = cheerio.load(html);
    const items = [];
    const seen = new Set();

    $('.bge').each((_, el) => {
        const a = $(el).find('.kan a').first();
        const title = cleanText($(el).find('h3').text() || $(el).find('.kan h3').text());
        let mangaUrl = a.attr('href') || '';
        if (mangaUrl && !mangaUrl.startsWith('http')) {
            mangaUrl = `${BASE_URL}${mangaUrl.startsWith('/') ? '' : '/'}${mangaUrl}`;
        }
        if (!title || !mangaUrl || seen.has(mangaUrl)) return;
        seen.add(mangaUrl);

        const image = $(el).find('.bgei img').attr('src') || $(el).find('.bgei img').attr('data-src') || '';
        const description = cleanText($(el).find('.kan p').text());
        const latestChapter = cleanText($(el).find('.new1 a, .new1 span, .kan .new1').last().text());

        items.push({
            title,
            slug: extractSlug(mangaUrl),
            url: mangaUrl,
            image,
            description,
            latestChapter: latestChapter || null
        });
    });

    if (!items.length) throw new Error(`Komik "${clean}" tidak ditemukan di Komiku.`);
    return items.slice(0, limit);
}

async function getKomikuDetail(slugOrUrl) {
    const targetUrl = normalizeKomikuUrl(slugOrUrl, 'manga');
    const res = await requestWithGuard(targetUrl, {
        responseType: 'text',
        headers: KOMIKU_HEADERS,
        timeout: 15000
    });
    const html = typeof res.data === 'string' ? res.data : '';
    if (!html) throw new Error('Halaman detail komik Komiku kosong.');

    const $ = cheerio.load(html);
    const title = cleanText($('h1[itemprop="name"]').text() || $('h1').first().text());
    const image = $('.ims img').attr('src') || $('meta[property="og:image"]').attr('content') || null;
    const synopsis = cleanText($('.desc').text() || $('#sinopsis').text());

    const metadata = {};
    $('table tr').each((_, el) => {
        const tds = $(el).find('td');
        if (tds.length === 2) {
            const k = cleanText($(tds[0]).text()).replace(/:$/, '').toLowerCase();
            const v = cleanText($(tds[1]).text());
            if (!k || !v || k.startsWith('chapter')) return;
            if (k.length < 30 && v.length < 150) metadata[k] = v;
        }
    });

    const genres = [];
    $('ul.genre li a, .genre a').each((_, el) => {
        const g = cleanText($(el).text());
        if (g && !genres.includes(g)) genres.push(g);
    });

    const chapters = [];
    const seenCh = new Set();
    $('#Daftar_Chapter tr, table.tbl tr, .cl li, #chapterlist li').each((_, el) => {
        const a = $(el).find('a').first();
        let cUrl = a.attr('href') || '';
        const cTitle = cleanText(a.text() || $(el).find('.chapternum').text());
        if (!cTitle || !cUrl) return;
        if (!cUrl.startsWith('http')) {
            cUrl = `${BASE_URL}${cUrl.startsWith('/') ? '' : '/'}${cUrl}`;
        }
        if (!(cUrl.includes('-chapter-') || cUrl.includes('/ch/')) || seenCh.has(cUrl)) return;
        seenCh.add(cUrl);

        const date = cleanText($(el).find('.tanggalseries, .tgl, .date').text()) ||
            cleanText($(el).find('td').last().text());
        chapters.push({
            title: cTitle,
            slug: extractSlug(cUrl),
            url: cUrl,
            date: date && date !== cTitle ? date : null
        });
    });

    if (!title && !chapters.length) {
        throw new Error('Detail komik tidak ditemukan di Komiku.');
    }

    return {
        title: title || extractSlug(targetUrl),
        slug: extractSlug(targetUrl),
        url: targetUrl,
        image,
        synopsis,
        metadata,
        genres,
        chapters
    };
}

async function getKomikuChapter(slugOrUrl) {
    const chapterUrl = normalizeKomikuUrl(slugOrUrl, 'chapter');
    const res = await requestWithGuard(chapterUrl, {
        responseType: 'text',
        headers: KOMIKU_HEADERS,
        timeout: 15000
    });
    const html = typeof res.data === 'string' ? res.data : '';
    if (!html) throw new Error('Halaman chapter komik Komiku kosong.');

    const $ = cheerio.load(html);
    const title = cleanText($('h1').first().text() || $('title').text()) || extractSlug(chapterUrl);

    const images = [];
    const seenImgs = new Set();
    $('#Baca_Komik img, #chimg img, #readerarea img, div.reader-area img, .baca img').each((_, el) => {
        const src = cleanText($(el).attr('src') || $(el).attr('data-src') || $(el).attr('data-lazy-src'));
        if (!isValidKomikuPageImage(src) || seenImgs.has(src)) return;
        seenImgs.add(src);
        images.push(src);
    });

    if (!images.length) {
        throw new Error('Halaman gambar chapter tidak ditemukan di Komiku.');
    }

    return {
        title,
        slug: extractSlug(chapterUrl),
        chapterUrl,
        totalImages: images.length,
        images
    };
}

async function buildKomikuChapterPdf(slugOrUrl, { maxPages = 100, concurrency = 5 } = {}) {
    const chapter = await getKomikuChapter(slugOrUrl);
    const targetUrls = chapter.images.slice(0, maxPages);
    const results = new Array(targetUrls.length).fill(null);

    let cursor = 0;
    const workerCount = Math.min(concurrency, targetUrls.length);
    const workers = Array.from({ length: workerCount }, async () => {
        while (cursor < targetUrls.length) {
            const idx = cursor++;
            const imgUrl = targetUrls[idx];
            try {
                assertSafeUrl(imgUrl);
                const imgRes = await axios.get(imgUrl, {
                    responseType: 'arraybuffer',
                    headers: KOMIKU_HEADERS,
                    timeout: 15000,
                    maxContentLength: 10 * 1024 * 1024
                });
                const jpegBuf = await sharp(Buffer.from(imgRes.data))
                    .resize({ width: 960, withoutEnlargement: true })
                    .jpeg({ quality: 75 })
                    .toBuffer();
                const meta = await sharp(jpegBuf).metadata();
                results[idx] = {
                    buf: jpegBuf,
                    width: meta.width || 800,
                    height: meta.height || 1200
                };
            } catch {}
        }
    });

    await Promise.all(workers);

    const pages = results.filter(Boolean);
    if (!pages.length) {
        throw new Error('Gagal mengunduh gambar halaman chapter dari Komiku.');
    }

    const pdfBuffer = await new Promise((resolve, reject) => {
        const first = pages[0];
        const doc = new PDFDocument({ size: [first.width, first.height], margin: 0 });
        const chunks = [];
        doc.on('data', chunk => chunks.push(chunk));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

        pages.forEach((page, i) => {
            if (i > 0) doc.addPage({ size: [page.width, page.height], margin: 0 });
            doc.image(page.buf, 0, 0, { width: page.width, height: page.height });
        });
        doc.end();
    });

    const safeBase = String(chapter.slug || chapter.title || 'komik-chapter')
        .replace(/[^a-z0-9._-]+/gi, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 76) || 'komik-chapter';

    return {
        title: chapter.title,
        slug: chapter.slug,
        chapterUrl: chapter.chapterUrl,
        totalImages: chapter.totalImages,
        downloadedPages: pages.length,
        truncated: chapter.totalImages > maxPages,
        fileName: `${safeBase}.pdf`,
        buffer: pdfBuffer
    };
}

module.exports = {
    BASE_URL,
    API_URL,
    extractSlug,
    normalizeKomikuUrl,
    searchKomiku,
    getKomikuDetail,
    getKomikuChapter,
    buildKomikuChapterPdf
};
