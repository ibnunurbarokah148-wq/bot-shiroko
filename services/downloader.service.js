// ==========================================
// SERVICE: ALL-IN-ONE MEDIA DOWNLOADER
// Mendukung Instagram, YouTube, TikTok, Pinterest, Facebook, Twitter, CapCut, Spotify, MediaFire
// ==========================================
const axios = require('axios');
const cheerio = require('cheerio');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, execFileSync } = require('child_process');
const { promisify } = require('util');
const { requestWithGuard } = require('../utils/scraper-runner');

const NEXRAY_BASE = 'https://api.nexray.eu.cc';

let ffmpegStaticPath = null;
try {
    ffmpegStaticPath = require('ffmpeg-static');
} catch {}

const execFileAsync = promisify(execFile);

const DEFAULT_TIMEOUT = 15000;
const MAX_DOWNLOAD_MB = Math.max(1, Number(process.env.DOWNLOADER_MAX_MB) || 60);
const MAX_DURATION_SEC = Math.max(0, Number(process.env.DOWNLOADER_MAX_DURATION_SEC) || 900);

const HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36'
};

const YOUTUBE_ID_REGEX = /(?:youtube\.com\/(?:[^/]+\/.+\/|(?:v|e(?:mbed)?|shorts|live)\/|.*[?&]v=)|youtu\.be\/)([^"&?/\s]{11})/i;

const PLATFORMS = [
    { key: 'instagram', patterns: ['instagram.com/p/', 'instagram.com/reel/', 'instagram.com/reels/', 'instagram.com/tv/', 'instagram.com/share/', 'instagram.com/stories/', 'instagr.am/'] },
    { key: 'youtube', patterns: ['youtube.com/watch', 'youtu.be/', 'youtube.com/shorts/', 'youtube.com/live/', 'youtube.com/embed/', 'music.youtube.com/watch'] },
    { key: 'tiktok', patterns: ['tiktok.com/', 'vt.tiktok.com/', 'vm.tiktok.com/'] },
    { key: 'pinterest', patterns: [/pinterest\.[a-z.]+\/pin\//i, 'pin.it/'] },
    { key: 'facebook', patterns: ['facebook.com/', 'fb.watch/', 'fb.com/'] },
    { key: 'twitter', patterns: ['twitter.com/', 'x.com/', 'fxtwitter.com/', 'vxtwitter.com/'] },
    { key: 'capcut', patterns: ['capcut.com/'] },
    { key: 'spotify', patterns: [/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:track|playlist|album)\//i, 'spotify.link/', 'spoti.fi/'] },
    { key: 'mediafire', patterns: ['mediafire.com/file/', 'mediafire.com/download/'] }
];

const MIME_MAP = {
    '7z': 'application/x-7z-compressed',
    zip: 'application/zip',
    rar: 'application/x-rar-compressed',
    apk: 'application/vnd.android.package-archive',
    exe: 'application/x-msdownload',
    pdf: 'application/pdf',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ppt: 'application/vnd.ms-powerpoint',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif',
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
    mp4: 'video/mp4',
    txt: 'text/plain',
    json: 'application/json'
};

/** Error kebijakan/validasi input pengguna yang menghentikan fallback. */
class DownloaderUserError extends Error {
    constructor(message) {
        super(message);
        this.name = 'DownloaderUserError';
        this.skipFallback = true;
    }
}

function logProviderError(platform, provider, err) {
    const code = err?.response?.status || err?.code || '';
    const detail = err?.message || String(err || 'Unknown error');
    console.warn(`[DOWNLOADER][${platform}][${provider}]`, code, detail);
}

function detectPlatform(url) {
    const raw = String(url || '').trim().toLowerCase();
    for (const p of PLATFORMS) {
        if (p.patterns.some(pattern => (pattern instanceof RegExp ? pattern.test(raw) : raw.includes(pattern)))) {
            return p.key;
        }
    }
    return null;
}

function extractYouTubeId(url) {
    return String(url || '').match(YOUTUBE_ID_REGEX)?.[1] || null;
}

function formatDurationSec(seconds) {
    const sec = Number(seconds);
    if (!Number.isFinite(sec) || sec <= 0) return '-';
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return `${m}:${String(s).padStart(2, '0')}`;
}

function getMimeTypeFromUrl(url) {
    const fileName = String(url || '').split('/').pop()?.split('?')[0] || '';
    const ext = fileName.includes('.') ? fileName.split('.').pop().toLowerCase() : '';
    return MIME_MAP[ext] || 'application/octet-stream';
}

async function getJson(url, opts = {}) {
    const { timeout = DEFAULT_TIMEOUT, headers = {}, params } = opts;
    const { data } = await requestWithGuard(url, {
        method: 'GET',
        headers: { ...HEADERS, ...headers },
        params,
        timeout,
        retries: 0
    });
    return data;
}

// ==========================================
// CROSS-PLATFORM YT-DLP & FFMPEG RESOLVER (WINDOWS / UBUNTU)
// ==========================================

/** Memastikan path env/konfigurasi cocok dengan OS tempat bot berjalan. */
function isPathCompatibleWithOs(candidate, platform = process.platform) {
    const val = String(candidate || '').trim();
    if (!val) return false;
    if (platform === 'win32') {
        return !val.startsWith('/');
    }
    return !/^[a-zA-Z]:[\\/]/.test(val) && !val.startsWith('\\\\') && !/\.(?:exe|cmd|bat)$/i.test(val);
}

function probeExecutable(bin, args = ['--version']) {
    try {
        execFileSync(bin, args, {
            timeout: 5000,
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true
        });
        return true;
    } catch {
        return false;
    }
}

function defaultWhich(cmd, platform = process.platform) {
    const locator = platform === 'win32' ? 'where.exe' : 'which';
    try {
        const out = execFileSync(locator, [cmd], {
            timeout: 3000,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true
        });
        return String(out || '').split(/\r?\n/).map(s => s.trim()).find(Boolean) || null;
    } catch {
        return null;
    }
}

function findWindowsPythonScriptBins(env, existsSyncFn, readdirSyncFn) {
    const bins = [];
    const bases = [
        env.LOCALAPPDATA ? path.win32.join(env.LOCALAPPDATA, 'Programs', 'Python') : null,
        env.LOCALAPPDATA ? path.win32.join(env.LOCALAPPDATA, 'Python') : null,
        env.APPDATA ? path.win32.join(env.APPDATA, 'Python') : null
    ].filter(Boolean);

    for (const base of bases) {
        try {
            if (!existsSyncFn(base)) continue;
            const entries = readdirSyncFn(base, { withFileTypes: true });
            for (const entry of entries) {
                const name = typeof entry === 'string' ? entry : entry.name;
                if (name && /^python/i.test(name)) {
                    bins.push(path.win32.join(base, name, 'Scripts', 'yt-dlp.exe'));
                }
            }
        } catch {}
    }
    return bins;
}

let cachedYtDlpCommand;

/** Mendeteksi binary atau modul yt-dlp yang valid sesuai OS aktif. */
function resolveYtDlpCommand(options = {}) {
    const hasCustomOptions = options && Object.keys(options).length > 0;
    const forceRefresh = Boolean(options?.forceRefresh);
    if (!hasCustomOptions && !forceRefresh && cachedYtDlpCommand !== undefined) {
        return cachedYtDlpCommand;
    }

    const platform = options.platform || process.platform;
    const env = options.env || process.env;
    const existsSyncFn = options.existsSync || fs.existsSync;
    const readdirSyncFn = options.readdirSync || fs.readdirSync;
    const probe = options.probe || probeExecutable;
    const which = options.which || ((cmd) => defaultWhich(cmd, platform));
    const homeDir = options.homedir || env.HOME || env.USERPROFILE || os.homedir();
    const pathMod = platform === 'win32' ? path.win32 : path.posix;
    const isFilePath = (cmd) => cmd.includes('/') || cmd.includes('\\');

    const envCandidates = [env.YTDLP_PATH, env.CALL_YTDLP_PATH]
        .map(v => String(v || '').trim())
        .filter(v => v && isPathCompatibleWithOs(v, platform));

    const candidates = [...envCandidates];

    if (platform === 'win32') {
        candidates.push('yt-dlp.exe', 'yt-dlp');
        if (env.LOCALAPPDATA) {
            candidates.push(
                pathMod.join(env.LOCALAPPDATA, 'Python', 'bin', 'yt-dlp.exe'),
                pathMod.join(env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', 'yt-dlp.exe')
            );
        }
        candidates.push(...findWindowsPythonScriptBins(env, existsSyncFn, readdirSyncFn));
        candidates.push(pathMod.join(process.cwd(), 'node_modules', 'youtube-dl-exec', 'bin', 'yt-dlp.exe'));
    } else {
        candidates.push('yt-dlp', '/snap/bin/yt-dlp', '/usr/local/bin/yt-dlp', '/usr/bin/yt-dlp');
        if (homeDir) {
            candidates.push(pathMod.join(homeDir, '.local', 'bin', 'yt-dlp'));
        }
        candidates.push(pathMod.join(process.cwd(), 'node_modules', 'youtube-dl-exec', 'bin', 'yt-dlp'));
    }

    const seen = new Set();
    for (const candidate of candidates) {
        if (!candidate || seen.has(candidate)) continue;
        seen.add(candidate);
        if (!isPathCompatibleWithOs(candidate, platform)) continue;
        if (isFilePath(candidate) && !existsSyncFn(candidate)) continue;
        if (probe(candidate, ['--version'])) {
            let resolvedPath = candidate;
            if (platform !== 'win32' && !isFilePath(candidate)) {
                resolvedPath = which(candidate) || candidate;
            }
            const isSnap = platform !== 'win32' && (
                path.posix.normalize(candidate).startsWith('/snap/bin/') ||
                path.posix.normalize(String(resolvedPath)).startsWith('/snap/bin/')
            );
            const result = { bin: candidate, prefixArgs: [], isSnap, platform };
            if (!hasCustomOptions) cachedYtDlpCommand = result;
            return result;
        }
    }

    const moduleFallbacks = platform === 'win32'
        ? [['python', ['-m', 'yt_dlp']], ['py', ['-m', 'yt_dlp']]]
        : [['python3', ['-m', 'yt_dlp']], ['python', ['-m', 'yt_dlp']]];

    for (const [bin, prefixArgs] of moduleFallbacks) {
        if (probe(bin, [...prefixArgs, '--version'])) {
            const result = { bin, prefixArgs, isSnap: false, platform };
            if (!hasCustomOptions) cachedYtDlpCommand = result;
            return result;
        }
    }

    if (!hasCustomOptions && !forceRefresh) cachedYtDlpCommand = null;
    return null;
}

/** Membuat direktori kerja sementara yang kompatibel dengan confinement Snap di Ubuntu. */
function createYtDlpTempDir(resolved, options = {}) {
    const platform = options.platform || resolved?.platform || process.platform;
    const homedir = options.homedir || os.homedir();
    const tmpdir = options.tmpdir || os.tmpdir();
    const mkdirSyncFn = options.mkdirSync || fs.mkdirSync;
    const mkdtempSyncFn = options.mkdtempSync || fs.mkdtempSync;

    if (platform !== 'win32' && resolved?.isSnap) {
        const pathMod = String(homedir).startsWith('/') ? path.posix : path;
        const sharedDir = pathMod.join(homedir, 'snap', 'yt-dlp', 'common');
        mkdirSyncFn(sharedDir, { recursive: true, mode: 0o700 });
        return mkdtempSyncFn(pathMod.join(sharedDir, 'shiroko-dl-'));
    }

    const pathMod = (platform !== 'win32' && String(tmpdir).startsWith('/')) ? path.posix : path;
    return mkdtempSyncFn(pathMod.join(tmpdir, 'shiroko-dl-'));
}

/** Mendeteksi path ffmpeg yang valid di Windows atau Linux/Ubuntu. */
function resolveFfmpegLocation(options = {}) {
    const platform = options.platform || process.platform;
    const env = options.env || process.env;
    const existsSyncFn = options.existsSync || fs.existsSync;
    const probe = options.probe || probeExecutable;
    const staticPath = 'ffmpegStatic' in options ? options.ffmpegStatic : ffmpegStaticPath;
    const isFilePath = (cmd) => cmd.includes('/') || cmd.includes('\\');

    const candidates = [env.FFMPEG_PATH, env.CALL_FFMPEG_PATH]
        .map(v => String(v || '').trim())
        .filter(v => v && isPathCompatibleWithOs(v, platform));

    candidates.push(platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
    if (platform === 'win32') candidates.push('ffmpeg');
    if (staticPath && isPathCompatibleWithOs(staticPath, platform)) {
        candidates.push(staticPath);
    }

    const seen = new Set();
    for (const candidate of candidates) {
        if (!candidate || seen.has(candidate)) continue;
        seen.add(candidate);
        if (isFilePath(candidate) && !existsSyncFn(candidate)) continue;
        if (probe(candidate, ['-version'])) return candidate;
    }

    if (staticPath && isPathCompatibleWithOs(staticPath, platform) && existsSyncFn(staticPath)) {
        return staticPath;
    }
    return 'ffmpeg';
}

async function normalizeVideoForWhatsApp(videoBuffer) {
    if (!Buffer.isBuffer(videoBuffer) || !videoBuffer.length) {
        throw new Error('Buffer video kosong.');
    }
    const ffmpegBin = resolveFfmpegLocation() || 'ffmpeg';
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiroko-vidnorm-'));
    const inputPath = path.join(tempDir, 'input-video');
    const outputPath = path.join(tempDir, 'output.mp4');
    fs.writeFileSync(inputPath, videoBuffer);
    try {
        await execFileAsync(ffmpegBin, [
            '-y', '-i', inputPath,
            '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23',
            '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
            '-c:a', 'aac', '-b:a', '128k', '-ar', '44100',
            outputPath
        ], { timeout: 120000, maxBuffer: 1024 * 1024, windowsHide: true });
        return fs.readFileSync(outputPath);
    } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
}

async function downloadWithYtDlp(url, { mode = 'video', maxMb = MAX_DOWNLOAD_MB, maxDurationSec = MAX_DURATION_SEC } = {}) {
    const resolved = resolveYtDlpCommand();
    if (!resolved) {
        throw new Error('Binary/modul yt-dlp tidak ditemukan di sistem.');
    }

    const tempDir = createYtDlpTempDir(resolved);
    const outputTemplate = path.join(tempDir, 'media.%(ext)s');
    const args = [
        ...resolved.prefixArgs,
        '--no-playlist',
        '--no-warnings',
        '--no-progress',
        '--restrict-filenames',
        '--write-info-json',
        '--max-filesize', `${maxMb}M`,
        '--output', outputTemplate
    ];

    if (maxDurationSec > 0) {
        args.push('--match-filter', `duration <=? ${maxDurationSec} & !is_live`);
    }

    const ffmpegLoc = resolveFfmpegLocation();
    if (ffmpegLoc && (ffmpegLoc.includes('/') || ffmpegLoc.includes('\\') || fs.existsSync(ffmpegLoc))) {
        args.push('--ffmpeg-location', ffmpegLoc);
    }

    const cookiesFile = String(process.env.YTDLP_COOKIES_FILE || '').trim();
    if (cookiesFile && fs.existsSync(cookiesFile)) {
        args.push('--cookies', cookiesFile);
    }

    if (mode === 'audio') {
        args.push('-f', 'bestaudio/best', '-x', '--audio-format', 'mp3', '--audio-quality', '192K');
    } else {
        args.push(
            '-f', 'bestvideo[height<=720][vcodec^=avc1][ext=mp4]+bestaudio[ext=m4a]/best[height<=720][ext=mp4]/best[ext=mp4]/best',
            '--merge-output-format', 'mp4'
        );
    }

    args.push(url);

    try {
        let stdout = '';
        let stderr = '';
        try {
            const res = await execFileAsync(resolved.bin, args, {
                cwd: tempDir,
                timeout: 180000,
                maxBuffer: 10 * 1024 * 1024,
                windowsHide: true
            });
            stdout = res.stdout || '';
            stderr = res.stderr || '';
        } catch (err) {
            stdout = err.stdout || '';
            stderr = err.stderr || '';
            const combined = `${stdout}\n${stderr}\n${err.message}`.toLowerCase();
            if (combined.includes('does not pass filter')) {
                if (combined.includes('is_live')) {
                    throw new DownloaderUserError('Video livestream aktif belum didukung untuk diunduh.');
                }
                throw new DownloaderUserError(`Durasi media melebihi batas maksimal ${Math.round(maxDurationSec / 60)} menit.`);
            }
            if (combined.includes('larger than max-filesize')) {
                throw new DownloaderUserError(`Ukuran media melebihi batas maksimal ${maxMb} MB.`);
            }
            throw err;
        }

        const files = fs.readdirSync(tempDir);
        const infoFile = files.find(f => f.endsWith('.info.json'));
        let info = {};
        if (infoFile) {
            try {
                info = JSON.parse(fs.readFileSync(path.join(tempDir, infoFile), 'utf8'));
            } catch {}
        }

        const allowedExts = mode === 'audio'
            ? ['.mp3', '.m4a', '.opus', '.ogg', '.wav', '.webm']
            : ['.mp4', '.mkv', '.webm', '.mov'];
        const targetExt = mode === 'audio' ? '.mp3' : '.mp4';
        const mediaFiles = files
            .filter(f => !f.endsWith('.info.json') && !f.endsWith('.part') && !f.endsWith('.ytdl'))
            .filter(f => allowedExts.some(ext => f.toLowerCase().endsWith(ext)))
            .sort((a, b) => (b.toLowerCase().endsWith(targetExt) ? 1 : 0) - (a.toLowerCase().endsWith(targetExt) ? 1 : 0));

        const chosenFile = mediaFiles[0];
        if (!chosenFile) {
            const combined = `${stdout}\n${stderr}`.toLowerCase();
            if (combined.includes('does not pass filter') || combined.includes('duration')) {
                if (combined.includes('is_live')) {
                    throw new DownloaderUserError('Video livestream aktif belum didukung untuk diunduh.');
                }
                throw new DownloaderUserError(`Durasi media melebihi batas maksimal ${Math.round(maxDurationSec / 60)} menit.`);
            }
            if (combined.includes('larger than max-filesize')) {
                throw new DownloaderUserError(`Ukuran media melebihi batas maksimal ${maxMb} MB.`);
            }
            throw new Error(`yt-dlp tidak menghasilkan file media (${stderr.trim().slice(-200) || stdout.trim().slice(-200) || 'empty'})`);
        }

        let buffer = fs.readFileSync(path.join(tempDir, chosenFile));
        if (!buffer.length) throw new Error('File hasil yt-dlp kosong.');
        if (buffer.length > maxMb * 1024 * 1024) {
            throw new DownloaderUserError(`Ukuran media melebihi batas maksimal ${maxMb} MB.`);
        }

        let ext = path.extname(chosenFile).replace('.', '').toLowerCase() || (mode === 'audio' ? 'mp3' : 'mp4');
        if (mode === 'video' && ext !== 'mp4') {
            buffer = await normalizeVideoForWhatsApp(buffer);
            ext = 'mp4';
        }
        const mimetype = mode === 'audio'
            ? (ext === 'm4a' ? 'audio/mp4' : 'audio/mpeg')
            : 'video/mp4';

        return {
            title: info.title || 'Media',
            author: info.uploader || info.channel || info.creator || '-',
            duration: Number.isFinite(Number(info.duration)) && Number(info.duration) > 0
                ? formatDurationSec(info.duration)
                : (info.duration_string || '-'),
            thumbnail: info.thumbnail || null,
            buffer,
            mimetype,
            ext,
            type: mode === 'audio' ? 'audio' : 'video',
            via: 'yt-dlp'
        };
    } finally {
        try {
            fs.rmSync(tempDir, { recursive: true, force: true });
        } catch {}
    }
}

// ==========================================
// VALIDASI & FETCH BUFFER MEDIA
// ==========================================

/** Memvalidasi bahwa respons HTTP berisi media valid dan bukan halaman HTML/JSON error. */
function validateMediaResponse(headers = {}, buffer, expectedKind = 'any') {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        throw new Error('Respons media kosong (0 byte).');
    }

    const rawCt = String(headers['content-type'] || headers['Content-Type'] || '').toLowerCase();
    const ct = rawCt.split(';')[0].trim();

    if (
        ct.includes('text/html') ||
        ct.includes('application/xhtml') ||
        ct.includes('application/json') ||
        ct.includes('text/xml') ||
        ct.includes('application/xml') ||
        (ct === 'text/plain' && expectedKind !== 'any' && expectedKind !== 'document')
    ) {
        throw new Error(`Respons server bukan file media (${ct || 'unknown'}).`);
    }

    const headText = buffer.subarray(0, 64).toString('utf8').trimStart().toLowerCase();
    if (headText.startsWith('<!doctype html') || headText.startsWith('<html') || headText.startsWith('<?xml')) {
        throw new Error('Respons server berupa halaman HTML/XML (bukan file media).');
    }
    if (headText.startsWith('{') && expectedKind !== 'document') {
        try {
            const parsed = JSON.parse(buffer.toString('utf8'));
            if (parsed && typeof parsed === 'object') {
                throw new Error('Respons server berupa JSON (bukan file media).');
            }
        } catch (err) {
            if (err.message.includes('bukan file media')) throw err;
        }
    }

    if (expectedKind === 'video' && (ct.startsWith('image/') || ct.startsWith('audio/'))) {
        throw new Error(`Tipe konten tidak sesuai untuk video (${ct}).`);
    }
    if (expectedKind === 'image' && (ct.startsWith('video/') || ct.startsWith('audio/'))) {
        throw new Error(`Tipe konten tidak sesuai untuk gambar (${ct}).`);
    }
    if (expectedKind === 'audio' && ct.startsWith('image/')) {
        throw new Error(`Tipe konten tidak sesuai untuk audio (${ct}).`);
    }

    return true;
}

async function fetchBuffer(url, options = 45000) {
    const opts = typeof options === 'number' ? { timeout: options } : (options || {});
    const {
        timeout = 45000,
        headers = {},
        expectedKind = 'any',
        maxBytes = MAX_DOWNLOAD_MB * 1024 * 1024
    } = opts;

    const response = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout,
        headers: { ...HEADERS, ...headers },
        maxContentLength: maxBytes,
        maxBodyLength: maxBytes,
        maxRedirects: 5
    });
    const buffer = Buffer.from(response.data);
    if (buffer.length > maxBytes) {
        throw new Error(`Ukuran file melebihi batas ${Math.round(maxBytes / (1024 * 1024))} MB.`);
    }
    validateMediaResponse(response.headers, buffer, expectedKind);
    return buffer;
}

// ==========================================
// 1. INSTAGRAM DOWNLOADER
// ==========================================
function parseInstagramList(items, title = 'Instagram Media', author = 'Instagram') {
    if (!Array.isArray(items) || items.length === 0) return null;
    const media = items.map(item => {
        const u = typeof item === 'string' ? item : (item?.url || item?.link || item?.download);
        if (!u) return null;
        const rawType = String(item?.type || '').toLowerCase();
        const isVid = rawType.includes('video') || rawType === 'mp4' || String(u).toLowerCase().includes('.mp4');
        return {
            type: isVid ? 'video' : 'image',
            url: u,
            thumbnail: item?.thumbnail || null
        };
    }).filter(Boolean);
    if (!media.length) return null;
    return { title, author, media };
}

async function downloadInstagram(url) {
    // Provider 1: Nexray eu.cc
    try {
        const data = await getJson(`${NEXRAY_BASE}/downloader/instagram?url=${encodeURIComponent(url)}`, { timeout: 12000 });
        const res = data?.result;
        if (data?.status && res) {
            const list = Array.isArray(res) ? res : (res.data || res.media || (res.url ? [{ url: res.url, type: res.type }] : null));
            const parsed = parseInstagramList(list, res.title || res.caption || 'Instagram Media', res.author?.username || res.author || 'Instagram');
            if (parsed) return parsed;
        }
    } catch (err) { logProviderError('instagram', 'nexray', err); }

    // Provider 2: Izuka API (Reels & video publik)
    try {
        const data = await getJson(`https://my.izuka-api.xyz/api/downloader/instagram?url=${encodeURIComponent(url)}`, { timeout: 12000 });
        const res = data?.result;
        if (data?.status && res) {
            const list = Array.isArray(res) ? res : (res.data || res.medias || res.media || (res.url ? [{ url: res.url, type: res.type }] : null));
            const parsed = parseInstagramList(list, res.title || 'Instagram Media', res.author || 'Instagram');
            if (parsed) return parsed;
        }
    } catch (err) { logProviderError('instagram', 'izuka', err); }

    // Provider 3: yt-dlp lokal (Reels & video publik, mendukung YTDLP_COOKIES_FILE)
    try {
        const yt = await downloadWithYtDlp(url, { mode: 'video' });
        if (yt?.buffer) {
            return {
                title: yt.title || 'Instagram Video',
                author: yt.author && yt.author !== '-' ? yt.author : 'Instagram',
                media: [{ type: 'video', buffer: yt.buffer }]
            };
        }
    } catch (err) {
        if (err?.skipFallback) throw err;
        logProviderError('instagram', 'yt-dlp', err);
    }

    // Provider 4: Azbry API (carousel support)
    try {
        const data = await getJson('https://api.azbry.com/api/download/instagramv2', { params: { url }, timeout: 12000 });
        if (data?.status && Array.isArray(data.links) && data.links.length > 0) {
            const parsed = parseInstagramList(
                data.links,
                data.links[0]?.text || data.author || 'Instagram Media',
                data.author || 'Instagram User'
            );
            if (parsed) return parsed;
        }
    } catch (err) { logProviderError('instagram', 'azbry', err); }

    throw new Error('Gagal mengambil media Instagram dari semua server penyedia.');
}

// ==========================================
// 2. YOUTUBE DOWNLOADER (MP4 / MP3)
// ==========================================
async function fetchYouTubeOembed(url) {
    try {
        const data = await getJson(`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`, { timeout: 8000 });
        return { title: data?.title || null, author: data?.author_name || null };
    } catch {
        return { title: null, author: null };
    }
}

async function downloadYouTube(url, type = 'mp4') {
    const isAudio = type === 'mp3' || type === 'audio';
    const videoId = extractYouTubeId(url);
    const targetUrl = videoId ? `https://www.youtube.com/watch?v=${videoId}` : url;
    const cookiesFile = String(process.env.YTDLP_COOKIES_FILE || '').trim();
    const hasCookies = Boolean(cookiesFile && fs.existsSync(cookiesFile));

    const tryYtDlp = async () => {
        try {
            const yt = await downloadWithYtDlp(targetUrl, { mode: isAudio ? 'audio' : 'video' });
            if (yt?.buffer) {
                return {
                    title: yt.title || 'YouTube Media',
                    author: yt.author && yt.author !== '-' ? yt.author : 'YouTube',
                    duration: yt.duration || '-',
                    thumbnail: yt.thumbnail || null,
                    buffer: yt.buffer,
                    mimetype: yt.mimetype,
                    ext: yt.ext,
                    type: isAudio ? 'audio' : 'video',
                    via: 'yt-dlp'
                };
            }
        } catch (err) {
            if (err?.skipFallback) throw err;
            logProviderError('youtube', 'yt-dlp', err);
        }
        return null;
    };

    // Jika YTDLP_COOKIES_FILE tersedia, prioritaskan yt-dlp lokal terlebih dahulu
    if (hasCookies) {
        const ytRes = await tryYtDlp();
        if (ytRes) return ytRes;
    }

    // Provider Audio Cepat: Nexray eu.cc ytmp3
    if (isAudio) {
        try {
            const data = await getJson(`${NEXRAY_BASE}/downloader/ytmp3?url=${encodeURIComponent(targetUrl)}`, { timeout: 15000 });
            if (data?.status && data?.result?.url) {
                const buffer = await fetchBuffer(data.result.url, { expectedKind: 'audio' });
                return {
                    title: data.result.title || 'YouTube Audio',
                    author: 'YouTube',
                    duration: formatDurationSec(data.result.duration),
                    thumbnail: null,
                    url: data.result.url,
                    buffer,
                    mimetype: 'audio/mpeg',
                    ext: 'mp3',
                    type: 'audio',
                    via: 'nexray-ytmp3'
                };
            }
        } catch (err) { logProviderError('youtube', 'nexray-ytmp3', err); }
    }

    // Provider Utama (Video & Audio): Izuka API (pilih itag=18 agar ada audio, atau .m4a untuk audio)
    try {
        const data = await getJson(`https://my.izuka-api.xyz/api/downloader/ytmp4?url=${encodeURIComponent(targetUrl)}`);
        const d = data?.result?.data;
        const medias = Array.isArray(d?.medias) ? d.medias.filter(m => m?.url && !m.locked) : [];
        if (data?.status && medias.length > 0) {
            if (isAudio) {
                const audioItem = medias.find(m => /[.\[]m4a/i.test(String(m.format || '')) || String(m.url).includes('itag=140'))
                    || medias.find(m => /[.\[](mp3|weba|opus)/i.test(String(m.format || '')));
                if (audioItem?.url) {
                    const buffer = await fetchBuffer(audioItem.url, { expectedKind: 'audio' });
                    const meta = d.title ? { title: d.title, author: null } : await fetchYouTubeOembed(targetUrl);
                    return {
                        title: meta.title || 'YouTube Audio',
                        author: meta.author || 'YouTube',
                        duration: formatDurationSec(d.duration),
                        thumbnail: d.imageUrl || null,
                        url: audioItem.url,
                        buffer,
                        mimetype: 'audio/mp4',
                        ext: 'm4a',
                        type: 'audio',
                        via: 'izuka'
                    };
                }
            } else {
                const videoItem = medias.find(m => /(?:^|[?&])itag=18(?:&|$)/.test(String(m.url)))
                    || medias.find(m => String(m.quality) === '360p' && !m.requiresMerge && /mp4/i.test(String(m.format || '')));
                if (videoItem?.url) {
                    const buffer = await fetchBuffer(videoItem.url, { expectedKind: 'video' });
                    const meta = d.title ? { title: d.title, author: null } : await fetchYouTubeOembed(targetUrl);
                    return {
                        title: meta.title || 'YouTube Video',
                        author: meta.author || 'YouTube',
                        duration: formatDurationSec(d.duration),
                        thumbnail: d.imageUrl || null,
                        url: videoItem.url,
                        buffer,
                        mimetype: 'video/mp4',
                        ext: 'mp4',
                        type: 'video',
                        via: 'izuka'
                    };
                }
            }
        }
    } catch (err) { logProviderError('youtube', 'izuka', err); }

    // Provider Fallback: Nexray eu.cc AIO
    try {
        const data = await getJson(`${NEXRAY_BASE}/downloader/aio?url=${encodeURIComponent(targetUrl)}`, { timeout: 20000 });
        const r = data?.result;
        const medias = Array.isArray(r?.medias) ? r.medias.filter(m => m?.url) : [];
        if (data?.status && medias.length > 0) {
            if (isAudio) {
                const audioItem = medias.find(m => m.type === 'audio' && /m4a/i.test(String(m.quality || '')))
                    || medias.find(m => m.type === 'audio');
                if (audioItem?.url) {
                    const buffer = await fetchBuffer(audioItem.url, { expectedKind: 'audio' });
                    const isOpus = /opus/i.test(String(audioItem.quality || ''));
                    return {
                        title: r.title || 'YouTube Audio',
                        author: r.author || 'YouTube',
                        duration: formatDurationSec(r.duration),
                        thumbnail: r.thumbnail || null,
                        url: audioItem.url,
                        buffer,
                        mimetype: isOpus ? 'audio/ogg' : 'audio/mp4',
                        ext: isOpus ? 'ogg' : 'm4a',
                        type: 'audio',
                        via: 'nexray-aio'
                    };
                }
            } else {
                const videoItem = medias.find(m => m.type === 'video' && m.is_audio);
                if (videoItem?.url) {
                    const buffer = await fetchBuffer(videoItem.url, { expectedKind: 'video' });
                    return {
                        title: r.title || 'YouTube Video',
                        author: r.author || 'YouTube',
                        duration: formatDurationSec(r.duration),
                        thumbnail: r.thumbnail || null,
                        url: videoItem.url,
                        buffer,
                        mimetype: 'video/mp4',
                        ext: 'mp4',
                        type: 'video',
                        via: 'nexray-aio'
                    };
                }
            }
        }
    } catch (err) { logProviderError('youtube', 'nexray-aio', err); }

    // Fallback terakhir: yt-dlp lokal (bila belum dicoba di atas)
    if (!hasCookies) {
        const ytRes = await tryYtDlp();
        if (ytRes) return ytRes;
    }

    throw new Error(`Gagal mengunduh media YouTube (${type}).`);
}

// ==========================================
// 2B. TIKTOK DOWNLOADER
// ==========================================
async function fetchTikTokFromMusicalDown(url) {
    const reqHeaders = {
        'user-agent': 'Mozilla/5.0 (Linux; Android 15; SM-F958) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36'
    };
    const { data: html, headers } = await axios.get('https://musicaldown.com/en', {
        timeout: DEFAULT_TIMEOUT,
        headers: reqHeaders
    });
    const $ = cheerio.load(html);
    const payload = {};
    $('#submit-form input').each((_, elem) => {
        const name = $(elem).attr('name');
        if (name) payload[name] = $(elem).attr('value') || '';
    });
    const urlField = Object.keys(payload).find(k => !payload[k]);
    if (urlField) payload[urlField] = url;

    const cookieHeader = Array.isArray(headers['set-cookie']) ? headers['set-cookie'].join('; ') : '';
    const { data: resHtml } = await axios.post(
        'https://musicaldown.com/download',
        new URLSearchParams(payload).toString(),
        {
            timeout: DEFAULT_TIMEOUT,
            headers: {
                ...reqHeaders,
                'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
                cookie: cookieHeader,
                origin: 'https://musicaldown.com',
                referer: 'https://musicaldown.com/'
            }
        }
    );

    const $$ = cheerio.load(resHtml);
    let hdPlay = null;
    let mp4Play = null;
    let music = null;
    const images = [];

    $$('a.download').each((_, elem) => {
        const $el = $$(elem);
        const ev = String($el.data('event') || '').toLowerCase();
        const href = $el.attr('href');
        if (!href || !/^https?:/i.test(href)) return;
        if (ev.includes('hd_download')) hdPlay = hdPlay || href;
        else if (ev.includes('mp4_download')) mp4Play = mp4Play || href;
        else if (ev.includes('mp3_download')) music = music || href;
        else if (ev.includes('photo') || ev.includes('image')) images.push(href);
    });

    if (!images.length) {
        $$('.card-image img').each((_, elem) => {
            const src = $$(elem).attr('src');
            if (src && /^https?:/i.test(src)) images.push(src);
        });
    }

    const play = hdPlay || mp4Play;
    if (!images.length && !play) return null;
    return {
        title: $$('.video-desc').text().trim() || 'TikTok Media',
        author: $$('.video-author b').text().trim() || 'TikTok User',
        images,
        play,
        music
    };
}

async function fetchTikTokDetail(url) {
    // Provider 1: Nexray eu.cc TikTok
    try {
        const body = await getJson(`${NEXRAY_BASE}/downloader/tiktok?url=${encodeURIComponent(url)}`, { timeout: 12000 });
        const r = body?.result;
        if (body?.status && r) {
            const images = Array.isArray(r.data)
                ? r.data.map(x => (typeof x === 'string' ? x : x?.url)).filter(Boolean)
                : [];
            const play = typeof r.data === 'string' ? r.data : (Array.isArray(r.alternatives) ? r.alternatives.find(Boolean) : null);
            const music = r.music_info?.url || null;
            const author = r.author?.nickname || r.author?.fullname || 'TikTok User';
            if (images.length > 0 || play) {
                return { title: r.title || 'TikTok Media', author, images, play, music, raw: r };
            }
        }
    } catch (err) { logProviderError('tiktok', 'nexray', err); }

    // Provider 2: MusicalDown (direct scrape)
    try {
        const md = await fetchTikTokFromMusicalDown(url);
        if (md) return md;
    } catch (err) { logProviderError('tiktok', 'musicaldown', err); }

    // Provider 3: yt-dlp lokal
    try {
        const yt = await downloadWithYtDlp(url, { mode: 'video' });
        if (yt?.buffer) {
            return {
                title: yt.title || 'TikTok Media',
                author: yt.author && yt.author !== '-' ? yt.author : 'TikTok User',
                images: [],
                play: null,
                buffer: yt.buffer,
                music: null
            };
        }
    } catch (err) {
        if (err?.skipFallback) throw err;
        logProviderError('tiktok', 'yt-dlp', err);
    }

    // Provider 4: TikWM (cadangan)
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
                timeout: 10000
            }
        );

        const res = body?.data;
        if (body?.code === 0 && res) {
            const normalizeTikWmUrl = (raw) => (!raw ? null : (String(raw).startsWith('http') ? raw : `https://www.tikwm.com${raw}`));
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
    } catch (err) { logProviderError('tiktok', 'tikwm', err); }

    throw new Error('Gagal mengunduh media TikTok.');
}

async function downloadTikTok(url) {
    const detail = await fetchTikTokDetail(url);
    let media = [];
    if (detail.images.length > 0) {
        media = detail.images.map(imgUrl => ({ type: 'image', url: imgUrl }));
    } else if (detail.play) {
        media = [{ type: 'video', url: detail.play }];
    } else if (detail.buffer) {
        media = [{ type: 'video', buffer: detail.buffer }];
    }

    if (!media.length) throw new Error('Gagal mengunduh media TikTok.');
    return {
        title: detail.title,
        author: detail.author,
        media,
        music: detail.music
    };
}

// ==========================================
// 3. PINTEREST DOWNLOADER & SEARCH
// ==========================================
function pickPinterestResult(r) {
    if (!r) return null;
    const mediaItem = Array.isArray(r.medias) ? r.medias.find(m => m?.url) : null;
    const dlUrl = r.video || r.url || r.image || mediaItem?.url || r.thumbnail;
    if (!dlUrl) return null;
    const isVideo = r.type === 'video' || String(dlUrl).toLowerCase().includes('.mp4');
    return {
        title: r.title || r.description || 'Pinterest Media',
        url: dlUrl,
        type: isVideo ? 'video' : 'image'
    };
}

async function downloadPinterest(url) {
    // Provider 1: Direct HTML Scraping (tercepat & tanpa ketergantungan API eksternal)
    try {
        const { data: html } = await axios.get(url, { headers: HEADERS, timeout: DEFAULT_TIMEOUT, maxRedirects: 5 });
        const $ = cheerio.load(html);
        const rawTitle = $('meta[property="og:title"]').attr('content')
            || $('title').text().replace(/\s*\|\s*Pinterest.*$/i, '').trim()
            || 'Pinterest Media';

        const ogVideo = $('meta[property="og:video"]').attr('content')
            || $('meta[property="og:video:url"]').attr('content')
            || $('meta[property="og:video:secure_url"]').attr('content');
        if (ogVideo && ogVideo.includes('.mp4')) {
            return { title: rawTitle, url: ogVideo, type: 'video' };
        }

        let ldUrl = null;
        let ldType = 'image';
        $('script[type="application/ld+json"]').each((_, el) => {
            if (ldUrl) return;
            try {
                const json = JSON.parse($(el).html() || '{}');
                const items = Array.isArray(json) ? json : [json];
                for (const item of items) {
                    const candidate = item?.contentUrl || item?.embedUrl || (typeof item?.image === 'string' ? item.image : item?.image?.url);
                    if (candidate && /^https?:/i.test(candidate)) {
                        ldUrl = candidate;
                        ldType = candidate.includes('.mp4') ? 'video' : 'image';
                        break;
                    }
                }
            } catch {}
        });
        if (ldUrl) return { title: rawTitle, url: ldUrl, type: ldType };

        const ogImage = $('meta[property="og:image"]').attr('content');
        if (ogImage && ogImage.includes('i.pinimg.com') && !/logo|favicon/i.test(ogImage)) {
            return { title: rawTitle, url: ogImage.replace(/\/(?:236x|474x|564x|736x)\//, '/originals/'), type: 'image' };
        }

        const mp4 = html.match(/https:\/\/v1\.pinimg\.com\/videos\/[^\s"'\\]+\.mp4/i)?.[0];
        const img = html.match(/https:\/\/i\.pinimg\.com\/originals\/[^\s"'\\]+\.(?:jpg|jpeg|png|webp|gif)/i)?.[0]
            || html.match(/https:\/\/i\.pinimg\.com\/736x\/[^\s"'\\]+\.(?:jpg|jpeg|png|webp)/i)?.[0];
        if (mp4 || img) {
            return { title: rawTitle, url: mp4 || img, type: mp4 ? 'video' : 'image' };
        }
    } catch (err) { logProviderError('pinterest', 'direct-scrape', err); }

    // Provider 2: Nexray eu.cc
    try {
        const data = await getJson(`${NEXRAY_BASE}/downloader/pinterest?url=${encodeURIComponent(url)}`, { timeout: 12000 });
        if (data?.status) {
            const parsed = pickPinterestResult(data.result);
            if (parsed) return parsed;
        }
    } catch (err) { logProviderError('pinterest', 'nexray', err); }

    // Provider 3: Azbry
    try {
        const data = await getJson(`https://api.azbry.com/api/download/pinterest?url=${encodeURIComponent(url)}`, { timeout: 12000 });
        if (data?.status) {
            const parsed = pickPinterestResult(data.result);
            if (parsed) return parsed;
        }
    } catch (err) { logProviderError('pinterest', 'azbry', err); }

    throw new Error('Gagal mengambil media Pinterest.');
}

async function searchPinterest(query, limit = 5) {
    // Provider 1: Nexray eu.cc Pinterest Search
    try {
        const data = await getJson(`${NEXRAY_BASE}/search/pinterest?q=${encodeURIComponent(query)}`, { timeout: 12000 });
        const items = Array.isArray(data?.result) ? data.result : [];
        const hits = items
            .map(item => ({
                title: item.grid_title || item.description?.trim() || item.seo_alt_text || query,
                url: item.images_url || item.image_url || item.image || item.url,
                pinUrl: item.pin || '',
                type: item.type === 'video' || String(item.images_url || item.image_url || '').includes('.mp4') ? 'video' : 'image'
            }))
            .filter(item => Boolean(item.url))
            .slice(0, limit);
        if (hits.length > 0) return hits;
    } catch (err) { logProviderError('pinterest-search', 'nexray', err); }

    // Provider 2: Siputzx Pinterest Search
    try {
        const data = await getJson(`https://api.siputzx.my.id/api/s/pinterest?query=${encodeURIComponent(query)}`, { timeout: 12000 });
        const items = Array.isArray(data?.data) ? data.data : [];
        const hits = items
            .map(item => {
                const u = item?.video_url || item?.image_url || item?.images_url || item?.url;
                return u ? {
                    title: item.grid_title || item.description?.trim() || item.seo_alt_text || query,
                    url: u,
                    pinUrl: item.pin || '',
                    type: item.video_url || item.type === 'video' || String(u).includes('.mp4') ? 'video' : 'image'
                } : null;
            })
            .filter(Boolean)
            .slice(0, limit);
        if (hits.length > 0) return hits;
    } catch (err) { logProviderError('pinterest-search', 'siputzx', err); }

    // Provider 3: Izuka Pinterest Search
    try {
        const data = await getJson(`https://my.izuka-api.xyz/api/search/pinterest?query=${encodeURIComponent(query)}`, { timeout: 12000 });
        const items = Array.isArray(data?.result) ? data.result : [];
        const hits = items
            .map(item => {
                const u = item?.sizes?.orig?.url || item?.mediaUrl || item?.thumbnail;
                return u ? {
                    title: (item.title && item.title.trim()) || (item.description && item.description.trim()) || query,
                    url: u,
                    pinUrl: item.pinUrl || '',
                    type: item.type === 'video' || String(u).includes('.mp4') ? 'video' : 'image'
                } : null;
            })
            .filter(Boolean)
            .slice(0, limit);
        if (hits.length > 0) return hits;
    } catch (err) { logProviderError('pinterest-search', 'izuka', err); }

    throw new Error(`Tidak ditemukan hasil Pinterest untuk "${query}".`);
}

// ==========================================
// 4. FACEBOOK DOWNLOADER
// ==========================================
function parseSiputzxFacebook(data) {
    const res = data?.data || data?.result;
    if (!res) return null;
    let dlUrl = null;
    if (Array.isArray(res.downloads) && res.downloads.length > 0) {
        const hd = res.downloads.find(d => /hd|720|1080/i.test(String(d?.quality || '')) && d?.url);
        const sd = res.downloads.find(d => /sd|360|480/i.test(String(d?.quality || '')) && d?.url);
        const first = res.downloads.find(d => d?.url);
        dlUrl = (hd || sd || first)?.url || null;
    }
    dlUrl = dlUrl || res?.hd || res?.sd || res?.url || (Array.isArray(res) ? res[0]?.url : null);
    if (!dlUrl) return null;
    return {
        title: res?.title || 'Facebook Video',
        url: dlUrl,
        type: 'video'
    };
}

async function downloadFacebook(url) {
    // Provider 1: Azbry
    try {
        const data = await getJson(`https://api.azbry.com/api/download/facebook?url=${encodeURIComponent(url)}`, { timeout: 12000 });
        const res = data?.result;
        if (data?.status && res) {
            const medias = Array.isArray(res.medias) ? res.medias : [];
            const hd = medias.find(m => /hd/i.test(String(m?.quality || '')) && m?.url);
            const sd = medias.find(m => /sd/i.test(String(m?.quality || '')) && m?.url);
            const dlUrl = (hd || sd || medias.find(m => m?.url))?.url || res.hd || res.sd || res.url;
            if (dlUrl) {
                return { title: res.title || 'Facebook Video', url: dlUrl, type: 'video' };
            }
        }
    } catch (err) { logProviderError('facebook', 'azbry', err); }

    // Provider 2: Siputzx (mendukung res.downloads[])
    try {
        const data = await getJson(`https://api.siputzx.my.id/api/d/facebook?url=${encodeURIComponent(url)}`, { timeout: 12000 });
        const parsed = parseSiputzxFacebook(data);
        if (parsed) return parsed;
    } catch (err) { logProviderError('facebook', 'siputzx', err); }

    // Provider 3: Nexray eu.cc
    try {
        const data = await getJson(`${NEXRAY_BASE}/downloader/facebook?url=${encodeURIComponent(url)}`, { timeout: 12000 });
        const res = data?.result;
        if (data?.status && res) {
            const items = Array.isArray(res.data) ? res.data : [];
            const chosen = items.find(x => x?.type === 'video' && x?.url) || items.find(x => x?.url);
            if (chosen?.url) {
                return { title: res.title || 'Facebook Video', url: chosen.url, type: 'video' };
            }
        }
    } catch (err) { logProviderError('facebook', 'nexray', err); }

    // Provider 4: yt-dlp lokal
    try {
        const yt = await downloadWithYtDlp(url, { mode: 'video' });
        if (yt?.buffer) {
            return { title: yt.title || 'Facebook Video', buffer: yt.buffer, type: 'video' };
        }
    } catch (err) {
        if (err?.skipFallback) throw err;
        logProviderError('facebook', 'yt-dlp', err);
    }

    throw new Error('Gagal mengunduh video Facebook.');
}

// ==========================================
// 5. TWITTER / X DOWNLOADER
// ==========================================
function parseTwitterDelirius(data) {
    const res = data?.data;
    if (!res || data?.status === false) return null;
    const rawMedia = Array.isArray(res.media) ? res.media : [];
    const media = rawMedia.map(item => {
        const u = typeof item === 'string' ? item : (item?.url || item?.HD || item?.SD);
        if (!u) return null;
        const rawType = String(item?.type || '').toLowerCase();
        const isImage = rawType === 'image' || rawType === 'photo' || /\.(?:jpg|jpeg|png|webp)(?:\?|$)/i.test(u);
        return { type: isImage ? 'image' : 'video', url: u };
    }).filter(Boolean);

    const fallbackUrl = res?.HD || res?.SD || res?.url;
    if (media.length === 0 && fallbackUrl) {
        const isImage = /\.(?:jpg|jpeg|png|webp)(?:\?|$)/i.test(String(fallbackUrl));
        media.push({ type: isImage ? 'image' : 'video', url: fallbackUrl });
    }
    if (!media.length) return null;
    return {
        title: res?.description || res?.caption || res?.title || 'Twitter / X Media',
        author: res?.author?.username || 'Twitter',
        media,
        url: media[0].url,
        type: media[0].type
    };
}

async function downloadTwitter(url) {
    // Provider 1: FxTwitter API (mendukung multi-media foto & video, /i/web/status/...)
    try {
        const match = String(url).match(/(?:twitter\.com|x\.com|fxtwitter\.com|vxtwitter\.com)\/(?:i\/web|([^/]+))\/status\/(\d+)/i);
        if (match) {
            const user = match[1] || 'i';
            const statusId = match[2];
            const data = await getJson(`https://api.fxtwitter.com/${user}/status/${statusId}`);
            const tweet = data?.tweet;
            const rawItems = Array.isArray(tweet?.media?.all) && tweet.media.all.length > 0
                ? tweet.media.all
                : [...(tweet?.media?.videos || []), ...(tweet?.media?.photos || [])];
            const media = rawItems
                .filter(item => item?.url)
                .map(item => ({
                    type: item.type === 'photo' || item.type === 'image' ? 'image' : 'video',
                    url: item.url
                }));
            if (media.length > 0) {
                return {
                    title: tweet.text || 'Twitter / X Media',
                    author: tweet.author?.screen_name || 'Twitter',
                    media,
                    url: media[0].url,
                    type: media[0].type
                };
            }
        }
    } catch (err) { logProviderError('twitter', 'fxtwitter', err); }

    // Provider 2: Nexray eu.cc
    try {
        const data = await getJson(`${NEXRAY_BASE}/downloader/twitter?url=${encodeURIComponent(url)}`, { timeout: 12000 });
        const res = data?.result;
        if (data?.status && Array.isArray(res?.data) && res.data.length > 0) {
            const media = res.data.map(item => {
                const u = typeof item === 'string' ? item : item?.url;
                if (!u) return null;
                const t = String(item?.type || '').toLowerCase();
                const isImg = t === 'image' || t === 'photo' || /\.(?:jpg|jpeg|png|webp)(?:\?|$)/i.test(u);
                return { type: isImg ? 'image' : 'video', url: u };
            }).filter(Boolean);
            if (media.length > 0) {
                return {
                    title: res.title || 'Twitter / X Media',
                    author: res.author?.username || 'Twitter',
                    media,
                    url: media[0].url,
                    type: media[0].type
                };
            }
        }
    } catch (err) { logProviderError('twitter', 'nexray', err); }

    // Provider 3: yt-dlp lokal
    try {
        const yt = await downloadWithYtDlp(url, { mode: 'video' });
        if (yt?.buffer) {
            return {
                title: yt.title || 'Twitter / X Media',
                author: yt.author && yt.author !== '-' ? yt.author : 'Twitter',
                media: [{ type: 'video', buffer: yt.buffer }],
                type: 'video'
            };
        }
    } catch (err) {
        if (err?.skipFallback) throw err;
        logProviderError('twitter', 'yt-dlp', err);
    }

    throw new Error('Gagal mengunduh media Twitter/X.');
}

// ==========================================
// 6. CAPCUT DOWNLOADER (No Watermark)
// ==========================================
async function downloadCapCut(url) {
    // Provider 1: yt-dlp lokal
    try {
        const yt = await downloadWithYtDlp(url, { mode: 'video' });
        if (yt?.buffer) {
            return {
                title: yt.title || 'CapCut Template Video',
                author: yt.author || '-',
                buffer: yt.buffer,
                type: 'video'
            };
        }
    } catch (err) {
        if (err?.skipFallback) throw err;
        logProviderError('capcut', 'yt-dlp', err);
    }

    // Provider 2: Direct HTML scrape (og:video / CDN regex)
    try {
        const { data: html } = await axios.get(url, { headers: HEADERS, timeout: DEFAULT_TIMEOUT, maxRedirects: 5 });
        const $ = cheerio.load(html);
        const title = $('meta[property="og:title"]').attr('content') || $('title').text().trim() || 'CapCut Template Video';
        const ogVideo = $('meta[property="og:video"]').attr('content')
            || $('meta[property="og:video:url"]').attr('content')
            || $('meta[name="twitter:player:stream"]').attr('content');
        const cdnVideo = html.match(/https?:\/\/[^\s"'\\]+capcutcdn[^\s"'\\]+\.mp4[^\s"'\\]*/i)?.[0];
        const dlUrl = ogVideo || cdnVideo;
        if (dlUrl && /^https?:/i.test(dlUrl)) {
            return { title, author: '-', url: dlUrl, type: 'video' };
        }
    } catch (err) { logProviderError('capcut', 'direct-scrape', err); }

    // Provider 3: Nexray eu.cc
    try {
        const data = await getJson(`${NEXRAY_BASE}/downloader/capcut?url=${encodeURIComponent(url)}`, { timeout: 12000 });
        const res = data?.result;
        const dlUrl = res?.video || res?.url || res?.data;
        if (data?.status && dlUrl) {
            return { title: res?.title || 'CapCut Video', author: res?.author || '-', url: dlUrl, type: 'video' };
        }
    } catch (err) { logProviderError('capcut', 'nexray', err); }

    // Provider 4: Siputzx
    try {
        const data = await getJson(`https://api.siputzx.my.id/api/d/capcut?url=${encodeURIComponent(url)}`, { timeout: 12000 });
        const res = data?.data || data?.result;
        const dlUrl = res?.video || res?.url || res?.link;
        if (dlUrl) {
            return { title: res?.title || 'CapCut Video', author: res?.author || '-', url: dlUrl, type: 'video' };
        }
    } catch (err) { logProviderError('capcut', 'siputzx', err); }

    throw new Error('Gagal mengambil template CapCut tanpa watermark.');
}

// ==========================================
// 7. SPOTIFY DOWNLOADER / SEARCH
// ==========================================
async function fetchSpotifyTrackMeta(url) {
    let title = null;
    let thumbnail = null;
    let artist = null;

    try {
        const oembed = await getJson(`https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`, { timeout: 8000 });
        title = oembed?.title || null;
        thumbnail = oembed?.thumbnail_url || null;
    } catch {}

    try {
        const { data: html } = await axios.get(url, { headers: HEADERS, timeout: 8000, maxRedirects: 5 });
        const $ = cheerio.load(html);
        const pageTitle = $('title').text().trim();
        const match = pageTitle.match(/^(.+?)\s*-\s*song(?:\s+and\s+lyrics)?\s+by\s+(.+?)\s*\|\s*Spotify$/i);
        if (match) {
            if (!title) title = match[1].trim();
            artist = match[2].trim();
        } else {
            const ogDesc = $('meta[property="og:description"]').attr('content') || '';
            const descMatch = ogDesc.match(/^([^·•|]+?)\s*[·•]/);
            if (!artist && descMatch) artist = descMatch[1].trim();
        }
    } catch {}

    return title ? { title, artist, thumbnail } : null;
}

async function downloadSpotify(urlOrQuery, depth = 0) {
    const raw = String(urlOrQuery || '').trim();
    if (/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:playlist|album|artist)\//i.test(raw)) {
        throw new DownloaderUserError('Spotify downloader saat ini hanya mendukung link lagu tunggal (open.spotify.com/track/...) atau pencarian judul lagu.');
    }

    const isUrl = /(?:open\.)?spotify\.com\/|spotify\.link\/|spoti\.fi\//i.test(raw);

    if (isUrl) {
        // Provider 1: Spotify oEmbed/meta + yt-dlp lokal (paling cepat & stabil)
        try {
            const meta = await fetchSpotifyTrackMeta(raw);
            if (meta?.title) {
                const searchQuery = `${meta.artist ? `${meta.artist} - ` : ''}${meta.title} audio`;
                const yt = await downloadWithYtDlp(`ytsearch1:${searchQuery}`, { mode: 'audio' });
                if (yt?.buffer) {
                    return {
                        title: meta.title,
                        artist: meta.artist || (yt.author && yt.author !== '-' ? yt.author : 'Artist'),
                        thumbnail: meta.thumbnail || yt.thumbnail || null,
                        buffer: yt.buffer,
                        mimetype: yt.mimetype,
                        ext: yt.ext,
                        type: 'audio',
                        via: 'spotify-ytdlp'
                    };
                }
            }
        } catch (err) {
            if (err?.skipFallback) throw err;
            logProviderError('spotify', 'yt-dlp', err);
        }

        // Provider 2: Nexray eu.cc
        try {
            const data = await getJson(`${NEXRAY_BASE}/downloader/spotify?url=${encodeURIComponent(raw)}`, { timeout: 15000 });
            if (data?.status && data?.result?.url) {
                return {
                    title: data.result.title || 'Spotify Track',
                    artist: data.result.artist || 'Artist',
                    thumbnail: data.result.thumbnail || null,
                    url: data.result.url,
                    type: 'audio'
                };
            }
        } catch (err) { logProviderError('spotify', 'nexray-eu', err); }
    } else if (depth < 1) {
        // Search by title: yt-dlp lokal utama (cepat & akurat), Nexray eu.cc sebagai fallback
        try {
            const yt = await downloadWithYtDlp(`ytsearch1:${raw} audio`, { mode: 'audio' });
            if (yt?.buffer) {
                return {
                    title: yt.title || raw,
                    artist: yt.author && yt.author !== '-' ? yt.author : 'YouTube Audio',
                    thumbnail: yt.thumbnail || null,
                    buffer: yt.buffer,
                    mimetype: yt.mimetype,
                    ext: yt.ext,
                    type: 'audio',
                    via: 'spotify-search-ytdlp'
                };
            }
        } catch (err) {
            if (err?.skipFallback) throw err;
            logProviderError('spotify-search', 'yt-dlp', err);
        }

        try {
            const data = await getJson(`${NEXRAY_BASE}/search/spotify?q=${encodeURIComponent(raw)}`, { timeout: 12000 });
            const firstHit = Array.isArray(data?.result) ? data.result.find(x => x?.url) : null;
            if (firstHit?.url) {
                return downloadSpotify(firstHit.url, depth + 1);
            }
        } catch (err) { logProviderError('spotify-search', 'nexray', err); }
    }

    throw new Error('Gagal mengunduh audio Spotify.');
}

// ==========================================
// 8. MEDIAFIRE DOWNLOADER
// ==========================================
async function downloadMediaFire(url) {
    // Provider 1: Direct HTML scrape (mendukung #downloadButton + data-scrambled-url base64)
    try {
        const { data: html } = await axios.get(url, { headers: HEADERS, timeout: DEFAULT_TIMEOUT });
        const $ = cheerio.load(html);
        const $btn = $('#downloadButton');
        const scrambled = $btn.attr('data-scrambled-url');
        let dlUrl = null;
        if (scrambled) {
            try {
                const decoded = Buffer.from(scrambled, 'base64').toString('utf8').trim();
                if (/^https?:/i.test(decoded)) dlUrl = decoded;
            } catch {}
        }
        if (!dlUrl) {
            const href = $btn.attr('href') || $('a[aria-label="Download file"]').attr('href') || '';
            if (/^https?:/i.test(href)) dlUrl = href;
        }

        const filename = $('.dl-btn-label').attr('title')
            || $('.filename').first().text().trim()
            || $('meta[property="og:title"]').attr('content')?.trim()
            || 'mediafire_file';
        const btnSizeMatch = $btn.text().trim().match(/\(([^)]+)\)/);
        const size = $('.details li:contains("File size") span').text().trim() || btnSizeMatch?.[1] || '';

        if (dlUrl) {
            return {
                title: filename,
                size,
                mimetype: getMimeTypeFromUrl(dlUrl),
                url: dlUrl
            };
        }
    } catch (err) { logProviderError('mediafire', 'direct-scrape', err); }

    // Provider 2: Nexray eu.cc
    try {
        const data = await getJson(`${NEXRAY_BASE}/downloader/mediafire?url=${encodeURIComponent(url)}`, { timeout: 12000 });
        const res = data?.result;
        const dlUrl = res?.link || res?.url || res?.download;
        if (data?.status && dlUrl) {
            return {
                title: res.filename || res.title || 'mediafire_file',
                size: res.size || '-',
                mimetype: res.mimetype || getMimeTypeFromUrl(dlUrl),
                url: dlUrl
            };
        }
    } catch (err) { logProviderError('mediafire', 'nexray', err); }

    throw new Error('Gagal mengambil direct link MediaFire.');
}

module.exports = {
    detectPlatform,
    extractYouTubeId,
    isPathCompatibleWithOs,
    resolveYtDlpCommand,
    resolveFfmpegLocation,
    createYtDlpTempDir,
    normalizeVideoForWhatsApp,
    validateMediaResponse,
    parseSiputzxFacebook,
    parseTwitterDelirius,
    DownloaderUserError,
    downloadInstagram,
    downloadYouTube,
    fetchTikTokDetail,
    downloadTikTok,
    downloadPinterest,
    searchPinterest,
    downloadFacebook,
    downloadTwitter,
    downloadCapCut,
    downloadSpotify,
    downloadMediaFire,
    fetchBuffer
};
