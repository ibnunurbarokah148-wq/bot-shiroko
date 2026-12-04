// ==========================================
// TOOLS SERVICE — QR, PDF, Compress, Safe Calc, Konversi, Search APIs
// ==========================================
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const QRCode = require('qrcode');
const jsQR = require('jsqr');
const sharp = require('sharp');
const PDFDocument = require('pdfkit');
const cheerio = require('cheerio');
const { resolveFfmpegLocation } = require('./downloader.service');
const { requestWithGuard } = require('../utils/scraper-runner');
const AIProvider = require('./ai/AIProvider');

async function generateQr(text) {
    const clean = String(text || '').trim();
    if (!clean) throw new Error('Teks atau URL tidak boleh kosong.');
    if (clean.length > 2000) throw new Error('Teks terlalu panjang untuk QR (maks 2000 karakter).');
    return QRCode.toBuffer(clean, { type: 'png', width: 512, margin: 2, errorCorrectionLevel: 'M' });
}

async function scanQr(imageBuffer) {
    if (!Buffer.isBuffer(imageBuffer) || !imageBuffer.length) throw new Error('Gambar QR tidak valid.');
    const { data, info } = await sharp(imageBuffer)
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
    const decoded = jsQR(new Uint8ClampedArray(data), info.width, info.height);
    if (!decoded || !decoded.data) throw new Error('QR Code tidak terbaca pada gambar ini.');
    return decoded.data;
}

async function imagesToPdf(imageBuffers = []) {
    if (!Array.isArray(imageBuffers) || !imageBuffers.length) throw new Error('Minimal 1 gambar diperlukan.');
    const normalized = [];
    for (const buf of imageBuffers.slice(0, 20)) {
        const png = await sharp(buf).jpeg({ quality: 90 }).toBuffer();
        const meta = await sharp(png).metadata();
        normalized.push({ buf: png, width: meta.width || 595, height: meta.height || 842 });
    }

    return new Promise((resolve, reject) => {
        const first = normalized[0];
        const doc = new PDFDocument({ size: [first.width, first.height], margin: 0 });
        const chunks = [];
        doc.on('data', c => chunks.push(c));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

        normalized.forEach((item, idx) => {
            if (idx > 0) doc.addPage({ size: [item.width, item.height], margin: 0 });
            doc.image(item.buf, 0, 0, { width: item.width, height: item.height });
        });
        doc.end();
    });
}

async function compressImage(buffer) {
    const meta = await sharp(buffer).metadata();
    const out = await sharp(buffer)
        .resize({ width: Math.min(meta.width || 1280, 1280), withoutEnlargement: true })
        .jpeg({ quality: 62, mozjpeg: true })
        .toBuffer();
    return { buffer: out, beforeBytes: buffer.length, afterBytes: out.length, mimetype: 'image/jpeg' };
}

async function compressVideo(buffer) {
    if (buffer.length > 40 * 1024 * 1024) throw new Error('Video maksimal 40 MB untuk kompresi.');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiroko-vcomp-'));
    const inPath = path.join(dir, 'in.mp4');
    const outPath = path.join(dir, 'out.mp4');
    try {
        fs.writeFileSync(inPath, buffer);
        const ffmpegBin = resolveFfmpegLocation() || 'ffmpeg';
        await new Promise((resolve, reject) => {
            execFile(ffmpegBin, [
                '-y', '-i', inPath,
                '-vcodec', 'libx264', '-crf', '29', '-preset', 'veryfast',
                '-vf', 'scale=min(720\\,iw):-2', '-acodec', 'aac', '-b:a', '96k',
                outPath
            ], { timeout: 90000, windowsHide: true }, (err, _o, stderr) => {
                if (err) return reject(new Error(String(stderr || err.message).slice(-300)));
                resolve();
            });
        });
        const out = fs.readFileSync(outPath);
        return { buffer: out, beforeBytes: buffer.length, afterBytes: out.length, mimetype: 'video/mp4' };
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

// ==========================================
// SAFE MATH EVALUATOR (Tanpa eval / Function)
// ==========================================
function evaluateMath(exprRaw) {
    const expr = String(exprRaw || '').trim();
    if (!expr || expr.length > 200) throw new Error('Ekspresi matematika tidak valid.');
    if (/[^0-9+\-*/%^().,\s a-zA-Z]/.test(expr)) throw new Error('Karakter tidak diizinkan dalam ekspresi.');

    const tokens = [];
    let i = 0;
    while (i < expr.length) {
        const ch = expr[i];
        if (/\s/.test(ch)) { i++; continue; }
        if (/\d|\./.test(ch)) {
            let num = '';
            while (i < expr.length && /[\d.]/.test(expr[i])) num += expr[i++];
            const parsed = Number(num);
            if (!Number.isFinite(parsed)) throw new Error(`Angka tidak valid: ${num}`);
            tokens.push({ type: 'num', value: parsed });
            continue;
        }
        if (/[a-zA-Z]/.test(ch)) {
            let id = '';
            while (i < expr.length && /[a-zA-Z0-9]/.test(expr[i])) id += expr[i++];
            tokens.push({ type: 'id', value: id.toLowerCase() });
            continue;
        }
        if ('+-*/%^(),'.includes(ch)) {
            tokens.push({ type: 'op', value: ch });
            i++;
            continue;
        }
        throw new Error(`Token tidak dikenal: ${ch}`);
    }

    let pos = 0;
    const peek = () => tokens[pos];
    const consume = () => tokens[pos++];

    const CONSTANTS = { pi: Math.PI, e: Math.E };
    const FUNCS = {
        sqrt: Math.sqrt, abs: Math.abs, sin: Math.sin, cos: Math.cos, tan: Math.tan,
        log: Math.log10, ln: Math.log, floor: Math.floor, ceil: Math.ceil, round: Math.round,
        min: Math.min, max: Math.max, pow: Math.pow
    };

    function parseExpr() {
        let left = parseTerm();
        while (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
            const op = consume().value;
            const right = parseTerm();
            left = op === '+' ? left + right : left - right;
        }
        return left;
    }

    function parseTerm() {
        let left = parsePower();
        while (peek()?.type === 'op' && (peek().value === '*' || peek().value === '/' || peek().value === '%')) {
            const op = consume().value;
            const right = parsePower();
            if (op === '*') left *= right;
            else if (op === '/') {
                if (right === 0) throw new Error('Pembagian dengan nol.');
                left /= right;
            } else {
                if (right === 0) throw new Error('Modulo dengan nol.');
                left %= right;
            }
        }
        return left;
    }

    function parsePower() {
        const base = parseUnary();
        if (peek()?.type === 'op' && peek().value === '^') {
            consume();
            const exp = parsePower();
            return Math.pow(base, exp);
        }
        return base;
    }

    function parseUnary() {
        if (peek()?.type === 'op' && peek().value === '-') { consume(); return -parseUnary(); }
        if (peek()?.type === 'op' && peek().value === '+') { consume(); return parseUnary(); }
        return parsePrimary();
    }

    function parsePrimary() {
        const t = peek();
        if (!t) throw new Error('Ekspresi tidak lengkap.');
        if (t.type === 'num') { consume(); return t.value; }
        if (t.type === 'op' && t.value === '(') {
            consume();
            const val = parseExpr();
            if (peek()?.type !== 'op' || peek().value !== ')') throw new Error('Kurung tutup ")" tidak ditemukan.');
            consume();
            return val;
        }
        if (t.type === 'id') {
            consume();
            if (t.value in CONSTANTS) return CONSTANTS[t.value];
            if (t.value in FUNCS) {
                if (peek()?.type !== 'op' || peek().value !== '(') throw new Error(`Fungsi ${t.value} butuh tanda kurung ().`);
                consume();
                const args = [parseExpr()];
                while (peek()?.type === 'op' && peek().value === ',') {
                    consume();
                    args.push(parseExpr());
                }
                if (peek()?.type !== 'op' || peek().value !== ')') throw new Error(`Kurung tutup fungsi ${t.value} kurang.`);
                consume();
                return FUNCS[t.value](...args);
            }
            throw new Error(`Identifier "${t.value}" tidak diizinkan.`);
        }
        throw new Error('Sintaks ekspresi matematika salah.');
    }

    const result = parseExpr();
    if (pos < tokens.length) throw new Error('Terdapat token berlebih pada ekspresi.');
    if (!Number.isFinite(result)) throw new Error('Hasil perhitungan tidak terdefinisi.');
    return Math.round(result * 1e10) / 1e10;
}

// ==========================================
// KONVERSI SATUAN
// ==========================================
const UNIT_GROUPS = {
    length: { m: 1, km: 1000, cm: 0.01, mm: 0.001, mile: 1609.344, mi: 1609.344, ft: 0.3048, inch: 0.0254, yd: 0.9144 },
    mass: { kg: 1, g: 0.001, mg: 0.000001, ton: 1000, lb: 0.45359237, oz: 0.0283495 },
    time: { s: 1, detik: 1, min: 60, menit: 60, h: 3600, jam: 3600, d: 86400, hari: 86400 },
    data: { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3, tb: 1024 ** 4 }
};

function convertUnit(valueRaw, fromRaw, toRaw) {
    const val = Number(valueRaw);
    if (!Number.isFinite(val)) throw new Error('Nilai angka tidak valid.');
    const from = String(fromRaw || '').trim().toLowerCase();
    const to = String(toRaw || '').trim().toLowerCase();
    if (!from || !to) throw new Error('Satuan asal dan tujuan wajib diisi.');

    const tempAliases = { c: 'c', celcius: 'c', celsius: 'c', f: 'f', fahrenheit: 'f', k: 'k', kelvin: 'k' };
    if (from in tempAliases && to in tempAliases) {
        const f = tempAliases[from];
        const t = tempAliases[to];
        let cVal = f === 'c' ? val : f === 'f' ? (val - 32) * 5 / 9 : val - 273.15;
        let out = t === 'c' ? cVal : t === 'f' ? (cVal * 9 / 5) + 32 : cVal + 273.15;
        return { value: Math.round(out * 1e6) / 1e6, from: f.toUpperCase(), to: t.toUpperCase() };
    }

    for (const group of Object.values(UNIT_GROUPS)) {
        if (from in group && to in group) {
            const base = val * group[from];
            const out = base / group[to];
            return { value: Math.round(out * 1e8) / 1e8, from, to };
        }
    }
    throw new Error(`Konversi dari "${from}" ke "${to}" tidak didukung.`);
}

async function translateText(targetLang, text) {
    const tl = String(targetLang || 'id').trim().toLowerCase();
    const q = String(text || '').trim();
    if (!q) throw new Error('Teks terjemahan kosong.');
    try {
        const res = await requestWithGuard('https://translate.googleapis.com/translate_a/single', {
            params: { client: 'gtx', sl: 'auto', tl, dt: 't', q },
            timeout: 10000
        });
        const chunks = res.data?.[0];
        if (Array.isArray(chunks)) {
            const translated = chunks.map(c => c?.[0] || '').join('');
            const detected = res.data?.[2] || 'auto';
            if (translated) return { translated, detected, target: tl };
        }
    } catch {}

    const mm = await requestWithGuard('https://api.mymemory.translated.net/get', {
        params: { q, langpair: `id|${tl}` },
        timeout: 10000
    });
    const out = mm.data?.responseData?.translatedText;
    if (!out) throw new Error('Layanan terjemahan tidak merespons.');
    return { translated: out, detected: 'id', target: tl };
}

async function searchWikipedia(query) {
    const clean = String(query || '').trim();
    if (!clean) throw new Error('Kata kunci Wikipedia kosong.');
    const wikiHeaders = {
        'User-Agent': 'Bot-Shiroko/3.0 (https://shiroko-project.com; contact@shiroko-project.com)',
        'Accept': 'application/json'
    };
    const search = await requestWithGuard('https://id.wikipedia.org/w/api.php', {
        params: { action: 'opensearch', search: clean, limit: 1, namespace: 0, format: 'json' },
        headers: wikiHeaders,
        timeout: 10000
    });
    const title = search.data?.[1]?.[0] || clean;
    const summaryRes = await requestWithGuard(`https://id.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`, {
        headers: wikiHeaders,
        timeout: 10000
    });
    const d = summaryRes.data;
    if (!d?.extract) throw new Error(`Artikel "${clean}" tidak ditemukan di Wikipedia ID.`);
    return {
        title: d.title,
        description: d.description || '',
        extract: d.extract,
        url: d.content_urls?.desktop?.page || `https://id.wikipedia.org/wiki/${encodeURIComponent(d.title)}`
    };
}

async function lookupKbbi(word) {
    const clean = String(word || '').trim().toLowerCase();
    if (!clean) throw new Error('Kata KBBI kosong.');
    // Primary: KBBI Kemendikdasmen resmi (domain baru pengganti kbbi.kemdikbud.go.id)
    try {
        const res = await requestWithGuard(`https://kbbi.kemendikdasmen.go.id/entri/${encodeURIComponent(clean)}`, {
            responseType: 'text',
            timeout: 10000
        });
        const $ = cheerio.load(res.data);
        const defs = [];
        $('ol li, ul.adjusted-par li').each((_, el) => {
            const txt = $(el).text().replace(/\s+/g, ' ').trim();
            if (txt && defs.length < 6) defs.push(txt);
        });
        if (defs.length) return { word: clean, definitions: defs };
    } catch {}

    // Fallback: kbbi.web.id
    try {
        const res = await requestWithGuard(`https://kbbi.web.id/${encodeURIComponent(clean)}`, {
            responseType: 'text',
            timeout: 10000
        });
        const $ = cheerio.load(res.data);
        const rawText = $('#d1').text().replace(/\s+/g, ' ').trim();
        if (rawText) {
            const parts = rawText
                .split(/\s+(?=\d+\s+[a-z]\b)|;\s*/)
                .map(s => s.trim())
                .filter(Boolean)
                .slice(0, 6);
            if (parts.length) return { word: clean, definitions: parts };
        }
    } catch {}

    throw new Error(`Entri "${clean}" tidak ditemukan atau server KBBI sedang sibuk.`);
}

async function fetchWeather(city) {
    const clean = String(city || '').trim();
    if (!clean) throw new Error('Nama kota kosong.');
    const geo = await requestWithGuard('https://geocoding-api.open-meteo.com/v1/search', {
        params: { name: clean, count: 1, language: 'id', format: 'json' },
        timeout: 10000
    });
    const place = geo.data?.results?.[0];
    if (!place) throw new Error(`Lokasi "${clean}" tidak ditemukan.`);
    const wx = await requestWithGuard('https://api.open-meteo.com/v1/forecast', {
        params: {
            latitude: place.latitude,
            longitude: place.longitude,
            current: 'temperature_2m,relative_humidity_2m,apparent_temperature,wind_speed_10m,weather_code',
            timezone: 'Asia/Jakarta'
        },
        timeout: 10000
    });
    const cur = wx.data?.current || {};
    return {
        name: `${place.name}${place.admin1 ? `, ${place.admin1}` : ''} (${place.country || ''})`,
        temp: cur.temperature_2m,
        feelsLike: cur.apparent_temperature,
        humidity: cur.relative_humidity_2m,
        wind: cur.wind_speed_10m
    };
}

async function convertCurrency(amountRaw, fromRaw, toRaw) {
    const amount = Number(amountRaw || 1);
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('Nominal harus angka positif.');
    const from = String(fromRaw || 'USD').toUpperCase().trim();
    const to = String(toRaw || 'IDR').toUpperCase().trim();
    const res = await requestWithGuard(`https://open.er-api.com/v6/latest/${encodeURIComponent(from)}`, { timeout: 10000 });
    const rate = res.data?.rates?.[to];
    if (!rate) throw new Error(`Kode mata uang "${from}" atau "${to}" tidak ditemukan.`);
    return { amount, from, to, rate, converted: amount * rate };
}

async function fetchCrypto(coinRaw) {
    const clean = String(coinRaw || 'bitcoin').trim().toLowerCase();
    const alias = { btc: 'bitcoin', eth: 'ethereum', sol: 'solana', bnb: 'binancecoin', doge: 'dogecoin', usdt: 'tether', ton: 'the-open-network', xrp: 'ripple' };
    const id = alias[clean] || clean;
    const res = await requestWithGuard('https://api.coingecko.com/api/v3/simple/price', {
        params: { ids: id, vs_currencies: 'idr,usd', include_24hr_change: 'true' },
        timeout: 10000
    });
    const entry = res.data?.[id];
    if (!entry) throw new Error(`Koin "${clean}" tidak ditemukan di CoinGecko.`);
    return { id, idr: entry.idr, usd: entry.usd, change24h: entry.idr_24h_change ?? entry.usd_24h_change };
}

async function searchLyrics(query) {
    const clean = String(query || '').trim();
    if (!clean) throw new Error('Judul lagu kosong.');
    const res = await requestWithGuard('https://lrclib.net/api/search', {
        params: { q: clean },
        timeout: 10000
    });
    const list = Array.isArray(res.data) ? res.data : [];
    const hit = list.find(item => item.plainLyrics) || list[0];
    if (!hit || !hit.plainLyrics) throw new Error(`Lirik untuk "${clean}" tidak ditemukan.`);
    return { title: hit.trackName, artist: hit.artistName, lyrics: hit.plainLyrics };
}

async function searchChord(query) {
    const clean = String(query || '').trim();
    if (!clean) throw new Error('Judul lagu kosong.');
    try {
        const res = await requestWithGuard('https://www.gitagram.com/', {
            params: { s: clean },
            responseType: 'text',
            timeout: 12000
        });
        const $ = cheerio.load(res.data);
        let link = null;
        $('a[href*="/chords/"], a[href*="/chord/"], h3 a, .entry-title a').each((_, el) => {
            if (link) return;
            const href = $(el).attr('href');
            if (!href || !/^https?:\/\/(?:www\.)?gitagram\.com\/chords?\/[^/?#]+/i.test(href)) return;
            link = href;
        });
        if (link) {
            const page = await requestWithGuard(link, { responseType: 'text', timeout: 12000 });
            const $p = cheerio.load(page.data);
            const pre = $p('pre').first().text().trim();
            const title = $p('h1').first().text().trim() || clean;
            if (pre) return { title, chord: pre.slice(0, 3500), url: link };
        }
    } catch {}
    throw new Error(`Chord untuk "${clean}" tidak tersedia atau situs sedang diblokir.`);
}

async function createShortlink(rawUrl) {
    const url = String(rawUrl || '').trim();
    if (!/^https?:\/\//i.test(url)) throw new Error('URL harus diawali http:// atau https://');
    // Provider 1: TinyURL (wajib raw query string karena TinyURL menolak %3A%2F%2F dengan HTTP 400)
    try {
        const res = await requestWithGuard(`https://tinyurl.com/api-create.php?url=${encodeURI(url)}`, {
            responseType: 'text',
            checkSsrf: true,
            timeout: 10000
        });
        const out = String(res.data || '').trim();
        if (/^https?:\/\//i.test(out)) return out;
    } catch {}
    // Provider 2: da.gd
    try {
        const res2 = await requestWithGuard('https://da.gd/s', {
            params: { url },
            responseType: 'text',
            checkSsrf: true,
            timeout: 10000
        });
        const out = String(res2.data || '').trim();
        if (/^https?:\/\//i.test(out)) return out;
    } catch {}
    // Provider 3: clck.ru
    try {
        const res3 = await requestWithGuard('https://clck.ru/--', {
            params: { url },
            responseType: 'text',
            checkSsrf: true,
            timeout: 10000
        });
        const out = String(res3.data || '').trim();
        if (/^https?:\/\//i.test(out)) return out;
    } catch {}
    // Provider 4: is.gd
    const res4 = await requestWithGuard('https://is.gd/create.php', {
        params: { format: 'simple', url },
        responseType: 'text',
        checkSsrf: true,
        timeout: 10000
    });
    if (!String(res4.data).startsWith('http')) throw new Error('Gagal memperpendek tautan.');
    return String(res4.data).trim();
}

async function extractTextOcr(imageBuffer, mimeType = 'image/jpeg') {
    if (!Buffer.isBuffer(imageBuffer) || !imageBuffer.length) throw new Error('Gambar tidak valid.');
    const res = await AIProvider.generateResponse({
        prompt: 'Ekstrak seluruh teks yang terlihat pada gambar ini secara presisi kata demi kata. Jangan menambahkan komentar lain selain teks hasil OCR.',
        senderId: 'system-ocr',
        isOwner: true,
        imageBuffer,
        imageMimeType: mimeType,
        useMemory: false
    });
    return typeof res === 'string' ? res : res?.text || String(res || '');
}

function extractYoutubeId(rawUrl) {
    const raw = String(rawUrl || '').trim();
    const m = raw.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
    return m ? m[1] : null;
}

async function fetchYoutubeMetadataAndTranscript(videoId) {
    let title = '';
    let shortDesc = '';
    let transcriptText = '';

    const parseCaptionXml = (xml) => {
        const $ = cheerio.load(String(xml || ''), { xmlMode: true });
        return $('text, p, s').map((_, el) => $(el).text()).get().join(' ').replace(/\s+/g, ' ').trim();
    };

    const pickPreferredTrack = (tracks) => {
        if (!Array.isArray(tracks) || !tracks.length) return null;
        return tracks.find(t => /^id/i.test(t.languageCode))
            || tracks.find(t => /^en/i.test(t.languageCode))
            || tracks[0];
    };

    // Primary: YouTube Innertube ANDROID client (menghindari HTTP 429 pada halaman watch)
    try {
        const ytAndroidUa = 'com.google.android.youtube/20.10.38 (Linux; U; Android 14)';
        const res = await requestWithGuard('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'User-Agent': ytAndroidUa },
            data: {
                videoId,
                context: { client: { clientName: 'ANDROID', clientVersion: '20.10.38', hl: 'id', gl: 'ID' } }
            },
            timeout: 12000
        });
        const vd = res.data?.videoDetails;
        if (vd?.title) title = String(vd.title).trim();
        if (vd?.shortDescription) shortDesc = String(vd.shortDescription).trim();
        const tracks = res.data?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
        const preferred = pickPreferredTrack(tracks);
        if (preferred?.baseUrl) {
            try {
                const capRes = await requestWithGuard(preferred.baseUrl, {
                    responseType: 'text',
                    headers: { 'User-Agent': ytAndroidUa },
                    timeout: 12000
                });
                transcriptText = parseCaptionXml(capRes.data);
            } catch {}
        }
    } catch {}

    // Fallback 1: Direct watch HTML scrape
    if (!title && !transcriptText) {
        try {
            const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
            const res = await requestWithGuard(watchUrl, {
                responseType: 'text',
                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/125.0.0.0', 'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8' },
                timeout: 15000
            });
            const html = String(res.data || '');
            const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
            if (titleMatch) title = titleMatch[1].replace(/\s*-\s*YouTube\s*$/i, '').trim();
            const descMatch = html.match(/"shortDescription":"((?:[^"\\]|\\.)*)"/);
            if (descMatch) {
                try { shortDesc = JSON.parse(`"${descMatch[1]}"`); } catch { shortDesc = descMatch[1]; }
            }
            const capMatch = html.match(/"captionTracks":\s*(\[[\s\S]*?\])/);
            if (capMatch) {
                try {
                    const preferred = pickPreferredTrack(JSON.parse(capMatch[1]));
                    if (preferred?.baseUrl) {
                        const capRes = await requestWithGuard(preferred.baseUrl, { responseType: 'text', timeout: 12000 });
                        transcriptText = parseCaptionXml(capRes.data);
                    }
                } catch {}
            }
        } catch {}
    }

    // Fallback 2: YouTube oEmbed
    if (!title) {
        try {
            const oembed = await requestWithGuard(`https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`, { timeout: 8000 });
            if (oembed.data?.title) {
                title = String(oembed.data.title).trim();
                if (!shortDesc && oembed.data?.author_name) {
                    shortDesc = `Channel: ${oembed.data.author_name}`;
                }
            }
        } catch {}
    }

    if (!title && !shortDesc && !transcriptText) {
        throw new Error('Gagal mengambil metadata atau subtitle video YouTube.');
    }
    return { title: title || videoId, shortDesc, transcriptText };
}

async function summarizeYoutube(rawUrl) {
    const videoId = extractYoutubeId(rawUrl);
    if (!videoId) throw new Error('Link YouTube tidak valid.');
    const { title, shortDesc, transcriptText } = await fetchYoutubeMetadataAndTranscript(videoId);

    const material = transcriptText
        ? transcriptText.slice(0, 5000)
        : (shortDesc || title);
    const aiRes = await AIProvider.generateResponse({
        prompt: `Ringkas isi video YouTube berikut dalam Bahasa Indonesia menjadi poin-poin inti yang jelas dan mudah dibaca:\n\nJudul: ${title}\nKonten:\n${material}`,
        senderId: 'system-ytsummarize',
        isOwner: true,
        useMemory: false
    });
    const summary = typeof aiRes === 'string' ? aiRes : aiRes?.text || String(aiRes || '');
    return { videoId, title, hasTranscript: Boolean(transcriptText), summary };
}

const SUSPICIOUS_TLDS = ['.xyz', '.top', '.club', '.click', '.tk', '.ml', '.ga', '.cf', '.gq', '.buzz', '.work', '.loan'];
const PHISHING_KEYWORDS = ['dana-kaget', 'danakaget', 'saldo-gratis', 'claim-hadiah', 'login-verify', 'verifikasi-akun', 'blokir-rekening', 'slot', 'gacor', 'maxwin', 'pragmatic'];

async function checkPhishingUrl(rawUrl, { followRedirect = true } = {}) {
    const clean = String(rawUrl || '').trim();
    if (!/^https?:\/\//i.test(clean)) throw new Error('URL harus diawali http:// atau https://');
    let parsed;
    try { parsed = new URL(clean); } catch { throw new Error('Format URL tidak valid.'); }

    const reasons = [];
    let score = 0;
    const host = parsed.hostname.toLowerCase();

    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) { score += 45; reasons.push('Menggunakan alamat IP mentah bukan domain resmi.'); }
    if (host.includes('xn--')) { score += 35; reasons.push('Mengandung domain Punycode (potensi homoglyph/penyamaran).'); }
    if (SUSPICIOUS_TLDS.some(tld => host.endsWith(tld))) { score += 25; reasons.push('Menggunakan TLD yang sering dipakai kampanye spam/phishing.'); }
    if ((host.match(/\./g) || []).length >= 3) { score += 15; reasons.push('Subdomain berlapis tidak wajar.'); }
    if (parsed.protocol === 'http:') { score += 10; reasons.push('Tidak menggunakan enkripsi HTTPS.'); }
    const fullLower = clean.toLowerCase();
    for (const kw of PHISHING_KEYWORDS) {
        if (fullLower.includes(kw)) { score += 25; reasons.push(`Mengandung kata kunci berisiko: "${kw}".`); }
    }

    let finalUrl = clean;
    if (followRedirect) {
        try {
            const res = await requestWithGuard(clean, { method: 'HEAD', checkSsrf: true, maxRedirects: 5, timeout: 8000 });
            finalUrl = res.request?.res?.responseUrl || clean;
        } catch {}
    }

    const level = score >= 50 ? 'BERBAHAYA / TINGGI' : score >= 25 ? 'MENCURIGAKAN' : 'RENDAH (Relatif Aman)';
    return { url: clean, finalUrl, score: Math.min(100, score), level, reasons };
}

const FALLBACK_HOLIDAYS_2026 = [
    { tanggal: '2026-01-01', keterangan: 'Tahun Baru 2026 Masehi' },
    { tanggal: '2026-01-16', keterangan: 'Isra Mikraj Nabi Muhammad SAW' },
    { tanggal: '2026-02-17', keterangan: 'Tahun Baru Imlek 2577 Kongzili' },
    { tanggal: '2026-03-19', keterangan: 'Hari Suci Nyepi Tahun Baru Saka 1948' },
    { tanggal: '2026-03-20', keterangan: 'Hari Raya Idulfitri 1447 Hijriah' },
    { tanggal: '2026-03-21', keterangan: 'Hari Raya Idulfitri 1447 Hijriah' },
    { tanggal: '2026-04-03', keterangan: 'Wafat Yesus Kristus' },
    { tanggal: '2026-05-01', keterangan: 'Hari Buruh Internasional' },
    { tanggal: '2026-05-14', keterangan: 'Kenaikan Yesus Kristus' },
    { tanggal: '2026-05-27', keterangan: 'Hari Raya Iduladha 1447 Hijriah' },
    { tanggal: '2026-05-31', keterangan: 'Hari Raya Waisak 2570 BE' },
    { tanggal: '2026-06-01', keterangan: 'Hari Lahir Pancasila' },
    { tanggal: '2026-06-16', keterangan: 'Tahun Baru Islam 1448 Hijriah' },
    { tanggal: '2026-08-17', keterangan: 'Hari Kemerdekaan Republik Indonesia' },
    { tanggal: '2026-08-25', keterangan: 'Maulid Nabi Muhammad SAW' },
    { tanggal: '2026-12-25', keterangan: 'Hari Raya Natal' }
];

async function getHariLibur(year = new Date().getFullYear()) {
    // Primary: Nager.Date Public Holidays API (gratis, tanpa API key, mendukung lintas tahun)
    try {
        const res = await requestWithGuard(`https://date.nager.at/api/v3/PublicHolidays/${encodeURIComponent(year)}/ID`, { timeout: 10000 });
        if (Array.isArray(res.data) && res.data.length > 0) {
            const items = res.data.map(h => ({
                tanggal: h.date,
                keterangan: h.localName || h.name
            }));
            return { year, source: 'nager.date', items };
        }
    } catch {}
    // Fallback 1: dayoffapi
    try {
        const res = await requestWithGuard('https://dayoffapi.vercel.app/api', { params: { year }, timeout: 8000 });
        if (Array.isArray(res.data) && res.data.length > 0) {
            return { year, source: 'dayoffapi', items: res.data };
        }
    } catch {}
    return { year: 2026, source: 'fallback-lokal', items: FALLBACK_HOLIDAYS_2026 };
}

async function getFootballScores() {
    const res = await requestWithGuard('https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard', { timeout: 12000 });
    const events = Array.isArray(res.data?.events) ? res.data.events : [];
    return events.slice(0, 12).map(ev => {
        const comp = ev.competitions?.[0];
        const home = comp?.competitors?.find(c => c.homeAway === 'home') || comp?.competitors?.[0];
        const away = comp?.competitors?.find(c => c.homeAway === 'away') || comp?.competitors?.[1];
        return {
            name: ev.shortName || ev.name,
            status: ev.status?.type?.shortDetail || '-',
            home: home?.team?.shortDisplayName || home?.team?.name || '-',
            away: away?.team?.shortDisplayName || away?.team?.name || '-',
            homeScore: home?.score ?? '-',
            awayScore: away?.score ?? '-'
        };
    });
}

async function checkResi(courier, awb) {
    const c = String(courier || '').trim().toLowerCase();
    const r = String(awb || '').trim();
    if (!c || !r) throw new Error('Format kurir & resi tidak boleh kosong.');
    const apiKey = String(process.env.BINDERBYTE_API_KEY || '').trim();
    if (!apiKey) {
        throw new Error('BINDERBYTE_API_KEY belum diisi di .env oleh Owner.');
    }
    const res = await requestWithGuard('https://api.binderbyte.com/v1/track', {
        params: { api_key: apiKey, courier: c, awb: r },
        timeout: 15000
    });
    if (res.data?.status !== 200 || !res.data?.data) {
        throw new Error(res.data?.message || 'Resi tidak ditemukan.');
    }
    return res.data.data;
}

async function removeBackground(imageBuffer) {
    if (!Buffer.isBuffer(imageBuffer) || !imageBuffer.length) throw new Error('Gambar tidak valid.');
    const apiKey = String(process.env.REMOVEBG_API_KEY || '').trim();
    if (apiKey) {
        const FormData = require('form-data');
        const form = new FormData();
        form.append('image_file', imageBuffer, { filename: 'image.png' });
        form.append('size', 'auto');
        const res = await require('axios').post('https://api.remove.bg/v1.0/removebg', form, {
            headers: { ...form.getHeaders(), 'X-Api-Key': apiKey },
            responseType: 'arraybuffer',
            timeout: 25000
        });
        return { buffer: Buffer.from(res.data), mode: 'removebg-api' };
    }

    // Fallback lokal: deteksi warna background dari sudut gambar dan jadikan transparan
    const { data, info } = await sharp(imageBuffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const bgR = data[0], bgG = data[1], bgB = data[2];
    const tolerance = 42;
    const out = Buffer.from(data);
    for (let i = 0; i < out.length; i += 4) {
        const dist = Math.abs(out[i] - bgR) + Math.abs(out[i + 1] - bgG) + Math.abs(out[i + 2] - bgB);
        if (dist <= tolerance * 3) {
            out[i + 3] = 0;
        }
    }
    const png = await sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
    return { buffer: png, mode: 'local-cutout' };
}

async function compressPdf(pdfBuffer) {
    if (!Buffer.isBuffer(pdfBuffer) || !pdfBuffer.length) throw new Error('File PDF tidak valid.');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiroko-pdf-'));
    const inPath = path.join(dir, 'in.pdf');
    const outPath = path.join(dir, 'out.pdf');
    try {
        fs.writeFileSync(inPath, pdfBuffer);
        const gsBin = process.platform === 'win32' ? 'gswin64c' : 'gs';
        await new Promise((resolve, reject) => {
            execFile(gsBin, [
                '-sDEVICE=pdfwrite', '-dCompatibilityLevel=1.4', '-dPDFSETTINGS=/ebook',
                '-dNOPAUSE', '-dQUIET', '-dBATCH', `-sOutputFile=${outPath}`, inPath
            ], { timeout: 60000, windowsHide: true }, (err) => {
                if (err) return reject(err);
                resolve();
            });
        });
        const out = fs.readFileSync(outPath);
        return { buffer: out, beforeBytes: pdfBuffer.length, afterBytes: out.length, mode: 'ghostscript' };
    } catch {
        throw new Error(`Kompresi PDF membutuhkan Ghostscript (${process.platform === 'win32' ? 'gswin64c' : 'gs'}) terpasang di PATH server. Ukuran asli file: ${(pdfBuffer.length / 1024).toFixed(1)} KB.`);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

async function bypassShortlink(rawUrl) {
    const clean = String(rawUrl || '').trim();
    if (!/^https?:\/\//i.test(clean)) throw new Error('URL harus diawali http:// atau https://');
    let current = clean;
    const chain = [clean];

    for (let i = 0; i < 8; i++) {
        const parsed = new URL(current);
        const directParam = parsed.searchParams.get('url') || parsed.searchParams.get('u') || parsed.searchParams.get('dest') || parsed.searchParams.get('target');
        if (directParam && /^https?:\/\//i.test(directParam)) {
            current = directParam;
            chain.push(current);
            continue;
        }
        const res = await requestWithGuard(current, {
            method: 'GET',
            checkSsrf: true,
            maxRedirects: 0,
            validateStatus: s => s >= 200 && s < 400,
            responseType: 'text',
            timeout: 10000
        });
        const loc = res.headers?.location;
        if (!loc) break;
        current = new URL(loc, current).toString();
        chain.push(current);
    }
    return { original: clean, destination: current, hops: chain.length - 1, chain };
}

async function searchGithubRepos(query) {
    const clean = String(query || '').trim();
    if (!clean) throw new Error('Masukkan kata kunci pencarian repository GitHub.');
    const res = await requestWithGuard('https://api.github.com/search/repositories', {
        params: { q: clean, sort: 'stars', order: 'desc', per_page: 6 },
        headers: { 'User-Agent': 'Bot-Shiroko/3.0', 'Accept': 'application/vnd.github+json' },
        timeout: 12000
    });
    const items = Array.isArray(res.data?.items) ? res.data.items : [];
    return items.map(r => ({
        fullName: r.full_name,
        desc: r.description || '-',
        stars: r.stargazers_count ?? 0,
        language: r.language || '-',
        url: r.html_url
    }));
}

module.exports = {
    generateQr,
    scanQr,
    imagesToPdf,
    compressImage,
    compressVideo,
    evaluateMath,
    convertUnit,
    translateText,
    searchWikipedia,
    lookupKbbi,
    fetchWeather,
    convertCurrency,
    fetchCrypto,
    searchLyrics,
    searchChord,
    createShortlink,
    extractTextOcr,
    extractYoutubeId,
    fetchYoutubeMetadataAndTranscript,
    summarizeYoutube,
    checkPhishingUrl,
    getHariLibur,
    getFootballScores,
    checkResi,
    removeBackground,
    compressPdf,
    bypassShortlink,
    searchGithubRepos
};
