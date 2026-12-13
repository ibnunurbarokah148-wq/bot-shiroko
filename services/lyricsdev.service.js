// ==========================================
// SERVICE: LYRICS DEV VIDEO GENERATOR
// Renders 9:16 coding-IDE lyric typography MP4 videos with @napi-rs/canvas + ffmpeg.
// ==========================================
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { once } = require('events');
const axios = require('axios');
const { createCanvas, GlobalFonts } = require('@napi-rs/canvas');

const downloaderService = require('./downloader.service');
const AIProvider = require('./ai/AIProvider');
const { temporaryAudioFile, cleanupTemp, normalizeAudioMime } = require('./ai/media.service');

const VIDEO_W = 720;
const VIDEO_H = 1280;
const VIDEO_FPS = 30;
const DEFAULT_DURATION = 25;
const MIN_DURATION = 5;
const MAX_DURATION = 40;

const THEMES = {
    dark: {
        key: 'dark',
        label: 'Dark Neon',
        bgTop: '#070913',
        bgBottom: '#11162B',
        glowA: 'rgba(56, 189, 248, 0.20)',
        glowB: 'rgba(236, 72, 153, 0.16)',
        windowBg: 'rgba(13, 17, 29, 0.94)',
        windowBorder: 'rgba(148, 163, 184, 0.22)',
        titleBarBg: '#0B0F1C',
        tabActiveBg: '#141B2E',
        tabText: '#94A3B8',
        tabActiveText: '#F8FAFC',
        gutterText: '#475569',
        activeLineBg: 'rgba(56, 189, 248, 0.10)',
        caret: '#38BDF8',
        selectionBg: 'rgba(56, 189, 248, 0.24)',
        selectionBorder: 'rgba(56, 189, 248, 0.65)',
        popupBg: '#161E33',
        popupBorder: 'rgba(148, 163, 184, 0.28)',
        popupActiveBg: 'rgba(56, 189, 248, 0.22)',
        popupText: '#E2E8F0',
        popupMuted: '#94A3B8',
        squiggle: '#F43F5E',
        sidebar: false,
        terminal: false,
        particleShape: 'spark',
        particleColors: ['#38BDF8', '#F472B6', '#A78BFA', '#34D399', '#FBBF24'],
        tiltAngle: -0.095,
        skewY: 0.035,
        tokens: {
            keyword: '#F472B6',
            string: '#FCD34D',
            comment: '#64748B',
            method: '#38BDF8',
            number: '#C084FC',
            operator: '#94A3B8',
            ident: '#E2E8F0',
            punct: '#94A3B8'
        },
        badges: {
            error: { bg: 'rgba(244, 63, 94, 0.22)', border: 'rgba(244, 63, 94, 0.65)', text: '#FDA4AF' },
            warn: { bg: 'rgba(245, 158, 11, 0.22)', border: 'rgba(245, 158, 11, 0.60)', text: '#FDE68A' },
            info: { bg: 'rgba(56, 189, 248, 0.20)', border: 'rgba(56, 189, 248, 0.55)', text: '#BAE6FD' },
            ok: { bg: 'rgba(16, 185, 129, 0.20)', border: 'rgba(16, 185, 129, 0.55)', text: '#A7F3D0' }
        }
    },
    ide: {
        key: 'ide',
        label: 'VS Code IDE',
        bgTop: '#080B10',
        bgBottom: '#0F172A',
        glowA: 'rgba(59, 130, 246, 0.16)',
        glowB: 'rgba(99, 102, 241, 0.14)',
        windowBg: 'rgba(13, 17, 23, 0.96)',
        windowBorder: 'rgba(148, 163, 184, 0.20)',
        titleBarBg: '#161B22',
        tabActiveBg: '#0D1117',
        tabText: '#8B949E',
        tabActiveText: '#F0F6FC',
        gutterText: '#484F58',
        activeLineBg: 'rgba(56, 139, 253, 0.10)',
        caret: '#58A6FF',
        selectionBg: 'rgba(56, 139, 253, 0.22)',
        selectionBorder: 'rgba(88, 166, 255, 0.60)',
        popupBg: '#1C2128',
        popupBorder: '#30363D',
        popupActiveBg: 'rgba(56, 139, 253, 0.24)',
        popupText: '#C9D1D9',
        popupMuted: '#8B949E',
        squiggle: '#F85149',
        sidebar: true,
        terminal: true,
        particleShape: 'spark',
        particleColors: ['#58A6FF', '#79C0FF', '#D2A8FF', '#7EE787'],
        tiltAngle: -0.055,
        skewY: 0.02,
        tokens: {
            keyword: '#FF7B72',
            string: '#A5D6FF',
            comment: '#8B949E',
            method: '#D2A8FF',
            number: '#79C0FF',
            operator: '#FF7B72',
            ident: '#E6EDF3',
            punct: '#8B949E'
        },
        badges: {
            error: { bg: 'rgba(248, 81, 73, 0.20)', border: 'rgba(248, 81, 73, 0.60)', text: '#FFA198' },
            warn: { bg: 'rgba(210, 153, 34, 0.20)', border: 'rgba(210, 153, 34, 0.55)', text: '#E3B341' },
            info: { bg: 'rgba(88, 166, 255, 0.18)', border: 'rgba(88, 166, 255, 0.55)', text: '#79C0FF' },
            ok: { bg: 'rgba(63, 185, 80, 0.20)', border: 'rgba(63, 185, 80, 0.55)', text: '#7EE787' }
        }
    },
    cyber: {
        key: 'cyber',
        label: 'Cyber Remix',
        bgTop: '#090614',
        bgBottom: '#180E2E',
        glowA: 'rgba(168, 85, 247, 0.24)',
        glowB: 'rgba(236, 72, 153, 0.20)',
        windowBg: 'rgba(15, 11, 29, 0.94)',
        windowBorder: 'rgba(192, 132, 252, 0.26)',
        titleBarBg: '#120C24',
        tabActiveBg: '#1B1336',
        tabText: '#9E8FB2',
        tabActiveText: '#FAF5FF',
        gutterText: '#5B4B75',
        activeLineBg: 'rgba(168, 85, 247, 0.14)',
        caret: '#F472B6',
        selectionBg: 'rgba(244, 114, 182, 0.24)',
        selectionBorder: 'rgba(244, 114, 182, 0.70)',
        popupBg: '#1E1538',
        popupBorder: 'rgba(192, 132, 252, 0.35)',
        popupActiveBg: 'rgba(244, 114, 182, 0.26)',
        popupText: '#F3E8FF',
        popupMuted: '#B79CED',
        squiggle: '#FB7185',
        sidebar: false,
        terminal: true,
        particleShape: 'spark',
        particleColors: ['#F472B6', '#C084FC', '#22D3EE', '#FACC15'],
        tiltAngle: -0.075,
        skewY: 0.028,
        tokens: {
            keyword: '#F472B6',
            string: '#FDE047',
            comment: '#7C6C99',
            method: '#22D3EE',
            number: '#C084FC',
            operator: '#E879F9',
            ident: '#F8FAFC',
            punct: '#A78BFA'
        },
        badges: {
            error: { bg: 'rgba(251, 113, 133, 0.22)', border: 'rgba(251, 113, 133, 0.65)', text: '#FECDD3' },
            warn: { bg: 'rgba(250, 204, 21, 0.20)', border: 'rgba(250, 204, 21, 0.60)', text: '#FEF08A' },
            info: { bg: 'rgba(34, 211, 238, 0.20)', border: 'rgba(34, 211, 238, 0.60)', text: '#A5F3FC' },
            ok: { bg: 'rgba(52, 211, 153, 0.20)', border: 'rgba(52, 211, 153, 0.60)', text: '#A7F3D0' }
        }
    },
    pastel: {
        key: 'pastel',
        label: 'Light Pastel',
        bgTop: '#EFF4FF',
        bgBottom: '#FCEEF8',
        glowA: 'rgba(147, 197, 253, 0.35)',
        glowB: 'rgba(249, 168, 212, 0.32)',
        windowBg: 'rgba(255, 255, 255, 0.96)',
        windowBorder: 'rgba(148, 163, 184, 0.28)',
        titleBarBg: '#F4F7FC',
        tabActiveBg: '#FFFFFF',
        tabText: '#94A3B8',
        tabActiveText: '#1E293B',
        gutterText: '#94A3B8',
        activeLineBg: 'rgba(59, 130, 246, 0.08)',
        caret: '#3B82F6',
        selectionBg: 'rgba(59, 130, 246, 0.16)',
        selectionBorder: 'rgba(59, 130, 246, 0.55)',
        popupBg: '#FFFFFF',
        popupBorder: 'rgba(148, 163, 184, 0.36)',
        popupActiveBg: 'rgba(59, 130, 246, 0.14)',
        popupText: '#1E293B',
        popupMuted: '#64748B',
        squiggle: '#EF4444',
        sidebar: false,
        terminal: false,
        particleShape: 'heart',
        particleColors: ['#F472B6', '#60A5FA', '#A78BFA', '#FB7185', '#34D399'],
        tiltAngle: -0.075,
        skewY: 0.025,
        tokens: {
            keyword: '#7C3AED',
            string: '#DB2777',
            comment: '#94A3B8',
            method: '#2563EB',
            number: '#D97706',
            operator: '#64748B',
            ident: '#0F172A',
            punct: '#64748B'
        },
        badges: {
            error: { bg: 'rgba(254, 226, 226, 0.95)', border: 'rgba(248, 113, 113, 0.65)', text: '#DC2626' },
            warn: { bg: 'rgba(254, 243, 199, 0.95)', border: 'rgba(251, 191, 36, 0.65)', text: '#B45309' },
            info: { bg: 'rgba(219, 234, 254, 0.95)', border: 'rgba(96, 165, 250, 0.65)', text: '#1D4ED8' },
            ok: { bg: 'rgba(209, 250, 229, 0.95)', border: 'rgba(52, 211, 153, 0.65)', text: '#047857' }
        }
    }
};

const THEME_ALIASES = {
    dark: 'dark',
    neon: 'dark',
    ide: 'ide',
    vscode: 'ide',
    antigravity: 'ide',
    cyber: 'cyber',
    remix: 'cyber',
    jj: 'cyber',
    pastel: 'pastel',
    light: 'pastel'
};

let fontsLoaded = false;
let codeFontFamily = 'monospace';
let uiFontFamily = 'sans-serif';

function ensureFontsLoaded() {
    if (fontsLoaded) return { codeFontFamily, uiFontFamily };
    fontsLoaded = true;

    const candidates = [
        { path: 'C:\\Windows\\Fonts\\consola.ttf', name: 'LyricsConsolas', type: 'code' },
        { path: 'C:\\Windows\\Fonts\\consolab.ttf', name: 'LyricsConsolas', type: 'code' },
        { path: 'C:\\Windows\\Fonts\\consolai.ttf', name: 'LyricsConsolas', type: 'code' },
        { path: 'C:\\Windows\\Fonts\\segoeui.ttf', name: 'LyricsSegoe', type: 'ui' },
        { path: 'C:\\Windows\\Fonts\\segoeuib.ttf', name: 'LyricsSegoe', type: 'ui' }
    ];

    for (const font of candidates) {
        try {
            if (fs.existsSync(font.path) && GlobalFonts.registerFromPath(font.path, font.name)) {
                if (font.type === 'code') codeFontFamily = font.name;
                if (font.type === 'ui') uiFontFamily = font.name;
            }
        } catch {
            // Fall back silently to system font family
        }
    }

    return { codeFontFamily, uiFontFamily };
}

function resolveTheme(name) {
    const key = THEME_ALIASES[String(name || '').trim().toLowerCase()] || 'dark';
    return THEMES[key] || THEMES.dark;
}

function clamp(v, min = 0, max = 1) {
    return Math.max(min, Math.min(max, v));
}

function mix(a, b, t) {
    return a + (b - a) * t;
}

function easeOutCubic(t) {
    const u = clamp(t);
    return 1 - Math.pow(1 - u, 3);
}

function easeOutBack(t) {
    const u = clamp(t);
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
}

function easeInOutSine(t) {
    return 0.5 - 0.5 * Math.cos(clamp(t) * Math.PI);
}

/**
 * Parse a timestamp string such as `00:53`, `1:21.5`, or `53` into seconds.
 */
function parseTimeSec(raw) {
    const value = String(raw || '').trim();
    if (!value) return NaN;
    if (/^\d+(?:\.\d+)?$/.test(value)) {
        return Number(value);
    }
    const mmss = value.match(/^(\d{1,2}):([0-5]?\d(?:\.\d+)?)$/);
    if (mmss) {
        return Number(mmss[1]) * 60 + Number(mmss[2]);
    }
    const hhmmss = value.match(/^(\d{1,2}):([0-5]\d):([0-5]?\d(?:\.\d+)?)$/);
    if (hhmmss) {
        return Number(hhmmss[1]) * 3600 + Number(hhmmss[2]) * 60 + Number(hhmmss[3]);
    }
    return NaN;
}

/**
 * Parse a time range (`00:53 - 01:21`, `53-81`, or single start `00:53`).
 */
function parseTimeRange(raw) {
    const text = String(raw || '').trim();
    if (!text) return null;

    const rangeMatch = text.match(/^(\d{1,2}:\d{2}(?:\.\d+)?|\d+(?:\.\d+)?)\s*[-–—]\s*(\d{1,2}:\d{2}(?:\.\d+)?|\d+(?:\.\d+)?)$/);
    if (rangeMatch) {
        const startSec = parseTimeSec(rangeMatch[1]);
        const endSec = parseTimeSec(rangeMatch[2]);
        if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || startSec < 0 || endSec <= startSec) {
            return null;
        }
        const rawDur = endSec - startSec;
        const duration = clamp(rawDur, MIN_DURATION, MAX_DURATION);
        return { startSec, endSec: startSec + duration, duration };
    }

    const single = parseTimeSec(text);
    if (Number.isFinite(single) && single >= 0) {
        return { startSec: single, endSec: null, duration: DEFAULT_DURATION };
    }
    return null;
}

/**
 * Parse command arguments after `,lyricsdev` into structured options.
 */
function parseCommandArgs(rawBody, hasQuotedMedia = false) {
    const normalized = String(rawBody || '').replace(/\r\n/g, '\n').trim();
    const lines = normalized.split('\n');
    const firstLine = (lines[0] || '').trim();
    const manualLyrics = lines
        .slice(1)
        .map(line => line.trim())
        .filter(Boolean);

    let themeKey = 'dark';
    let startSec = 0;
    let endSec = null;
    let duration = DEFAULT_DURATION;
    let hasExplicitRange = false;
    const queryParts = [];

    const segments = firstLine
        ? firstLine.split('|').map(part => part.trim()).filter(Boolean)
        : [];

    for (const seg of segments) {
        const lower = seg.toLowerCase();
        if (THEME_ALIASES[lower]) {
            themeKey = THEME_ALIASES[lower];
            continue;
        }
        const range = parseTimeRange(seg);
        if (range && !hasExplicitRange) {
            startSec = range.startSec;
            endSec = range.endSec;
            duration = range.duration;
            hasExplicitRange = true;
            continue;
        }
        queryParts.push(seg);
    }

    const query = queryParts.join(' ').trim();
    return {
        mode: hasQuotedMedia ? 'reply' : 'auto',
        query,
        startSec,
        endSec,
        duration,
        hasExplicitRange,
        themeKey,
        manualLyrics
    };
}

/**
 * Parse LRC formatted synced lyrics `[mm:ss.xx] line` into sorted entries.
 */
function parseLrc(lrcText) {
    const entries = [];
    const lines = String(lrcText || '').split(/\r?\n/);
    for (const rawLine of lines) {
        const matches = [...rawLine.matchAll(/\[(\d{1,2}):(\d{2}(?:\.\d+)?)\]/g)];
        if (!matches.length) continue;
        const text = rawLine.replace(/\[[^\]]+\]/g, '').trim();
        if (!text) continue;
        for (const m of matches) {
            const time = Number(m[1]) * 60 + Number(m[2]);
            if (Number.isFinite(time)) {
                entries.push({ time, text });
            }
        }
    }
    entries.sort((a, b) => a.time - b.time);
    return entries;
}

/**
 * Slice synced LRC entries to `[startSec, endSec]` and convert to relative `[0, duration]` windows.
 */
function sliceSyncedLyrics(entries, startSec, endSec) {
    const duration = Math.max(MIN_DURATION, endSec - startSec);
    const filtered = (entries || []).filter(item => item.time >= startSec - 0.6 && item.time < endSec - 0.35);
    if (!filtered.length) return [];

    return filtered.map((item, idx) => {
        const relStart = Math.max(0.15, item.time - startSec);
        const nextStart = idx + 1 < filtered.length
            ? Math.max(relStart + 0.65, filtered[idx + 1].time - startSec)
            : Math.min(duration - 0.4, relStart + 3.2);
        const relEnd = Math.min(duration - 0.25, Math.max(relStart + 0.55, nextStart - 0.12));
        return {
            start: Number(relStart.toFixed(2)),
            end: Number(relEnd.toFixed(2)),
            text: item.text
        };
    }).slice(0, 14);
}

/**
 * Evenly distribute plain lyric lines across the clip duration.
 */
function distributePlainLyrics(lines, durationSec) {
    const clean = (lines || []).map(l => String(l || '').trim()).filter(Boolean).slice(0, 14);
    if (!clean.length) return [];

    const dur = Math.max(MIN_DURATION, durationSec || DEFAULT_DURATION);
    const usableStart = 0.4;
    const usableEnd = Math.max(usableStart + 1.5, dur - 1.4);
    const step = (usableEnd - usableStart) / clean.length;

    return clean.map((text, idx) => {
        const start = usableStart + idx * step;
        const end = Math.min(usableEnd + 0.4, start + Math.max(0.75, step * 0.88));
        return {
            start: Number(start.toFixed(2)),
            end: Number(end.toFixed(2)),
            text
        };
    });
}

/**
 * Fetch reference lyrics and metadata from LRCLIB (used as spelling guide, not blindly as YouTube timestamps).
 */
async function fetchReferenceLyrics(query) {
    const searchUrl = `https://lrclib.net/api/search?q=${encodeURIComponent(query)}`;
    const { data } = await axios.get(searchUrl, {
        timeout: 10000,
        headers: { 'User-Agent': 'BotShiroko-LyricsDev/1.0' }
    });

    const list = Array.isArray(data) ? data : [];
    for (const item of list) {
        if (!item?.plainLyrics && !item?.syncedLyrics) continue;
        const rawPlain = item.plainLyrics
            || String(item.syncedLyrics || '').replace(/\[[^\]]+\]/g, '');
        const cleanLines = rawPlain
            .split(/\r?\n/)
            .map(s => s.trim())
            .filter(Boolean);
        if (cleanLines.length) {
            return {
                trackName: item.trackName || query,
                artistName: item.artistName || '',
                referenceLyrics: cleanLines.join('\n'),
                syncedLyrics: item.syncedLyrics || ''
            };
        }
    }
    return null;
}
/**
 * Fetch synced or plain lyrics from LRCLIB.
 */
async function fetchSyncedLyrics(query, startSec, endSec) {
    const searchUrl = `https://lrclib.net/api/search?q=${encodeURIComponent(query)}`;
    const { data } = await axios.get(searchUrl, {
        timeout: 10000,
        headers: { 'User-Agent': 'BotShiroko-LyricsDev/1.0' }
    });

    const list = Array.isArray(data) ? data : [];
    const duration = Math.max(MIN_DURATION, endSec - startSec);

    for (const item of list) {
        if (!item?.syncedLyrics) continue;
        const parsed = parseLrc(item.syncedLyrics);
        const sliced = sliceSyncedLyrics(parsed, startSec, endSec);
        if (sliced.length >= 2) {
            return {
                source: 'lrclib-synced',
                trackName: item.trackName || query,
                artistName: item.artistName || '',
                lines: sliced
            };
        }
    }

    for (const item of list) {
        if (!item?.plainLyrics) continue;
        const rawLines = item.plainLyrics.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
        if (rawLines.length) {
            const perLine = 2.8;
            const startIdx = Math.min(
                Math.max(0, Math.floor(startSec / perLine) % Math.max(1, rawLines.length - 4)),
                Math.max(0, rawLines.length - 1)
            );
            const approxCount = clamp(Math.round(duration / 2.6), 4, 12);
            const slice = rawLines.slice(startIdx, startIdx + approxCount);
            return {
                source: 'lrclib-plain',
                trackName: item.trackName || query,
                artistName: item.artistName || '',
                lines: distributePlainLyrics(slice, duration)
            };
        }
    }

    return null;
}

/**
 * Ordered list of UnoRouter model IDs for lyricsdev (env override -> Neon -> Hydrogen -> default).
 */
function getLyricsDevUnoRouterModels() {
    const configured = String(process.env.LYRICSDEV_AI_MODEL || '')
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
    const candidates = [
        ...configured,
        'gemini-4-neon',
        'gemini-4-hydrogen',
        String(process.env.UNOROUTER_DEFAULT_MODEL || '').trim() || 'gemini-3.5-flash'
    ];
    return [...new Set(candidates.filter(Boolean))];
}

/**
 * Parse a transcript string (JSON timeline array or plain text lines) into clamped lyric cues.
 */
function parseTranscriptTimeline(rawText, durationSec = DEFAULT_DURATION) {
    const raw = String(rawText || '').trim();
    if (!raw) return [];

    const jsonMatch = raw.match(/\[[\s\S]*\]/);
    if (jsonMatch) {
        try {
            const parsed = JSON.parse(jsonMatch[0]);
            if (Array.isArray(parsed)) {
                const cleaned = parsed
                    .map(row => {
                        const text = String(row?.text || '').trim();
                        const start = clamp(Number(row?.start) || 0, 0.15, Math.max(0.5, durationSec - 0.8));
                        const end = clamp(Number(row?.end) || start + 2.2, start + 0.5, Math.max(start + 0.6, durationSec - 0.2));
                        return text ? { start: Number(start.toFixed(2)), end: Number(end.toFixed(2)), text } : null;
                    })
                    .filter(Boolean)
                    .slice(0, 14);
                if (cleaned.length) return cleaned;
            }
        } catch {
            // Fall back to line split below
        }
    }

    const plainLines = raw
        .replace(/```[\s\S]*?```/g, '')
        .split(/\r?\n/)
        .map(s => s.replace(/^[-*\d.)\s]+/, '').trim())
        .filter(s => s && !/^[\[\]{}]+$/.test(s));
    return distributePlainLyrics(plainLines, durationSec);
}

/**
 * Align lyrics to the exact trimmed audio clip using UnoRouter (Gemini Neon / Hydrogen / default)
 * or direct Gemini fallback, optionally guided by reference lyrics or user-supplied manual lyrics.
 */
async function alignLyricsWithAudio(audioBuffer, mimeType = 'audio/mpeg', durationSec = DEFAULT_DURATION, options = {}) {
    const { referenceLyrics = '', manualLyrics = [], title = '' } = options || {};
    const hasManual = Array.isArray(manualLyrics) && manualLyrics.length > 0;

    const lines = [
        `Dengarkan audio lagu${title ? ` "${title}"` : ''} berdurasi ${durationSec.toFixed(1)} detik ini dengan teliti dari 0.0 detik sampai ${durationSec.toFixed(1)} detik.`,
        'Tugasmu: sinkronkan lirik yang BENAR-BENAR terdengar di klip audio ini dengan timestamp tepat (dalam detik relatif mulai dari 0.0).'
    ];

    if (hasManual) {
        lines.push(
            'User sudah memberi baris lirik di bawah. Cocokkan waktu start dan end setiap baris tersebut sesuai momen vokal aslinya di audio:',
            ...manualLyrics.map((l, i) => `${i + 1}. ${l}`)
        );
    } else if (referenceLyrics) {
        lines.push(
            'Berikut teks lirik referensi lagu ini sebagai panduan ejaan (AMBIL HANYA bagian yang benar-benar dinyanyikan di klip audio ini, JANGAN masukkan bagian lain):',
            String(referenceLyrics).slice(0, 1800)
        );
    } else {
        lines.push('Transkripsikan frasa lirik yang terdengar di audio.');
    }

    lines.push(
        'Kembalikan HANYA JSON array valid tanpa markdown/komentar, format:',
        '[{"start": 0.4, "end": 2.9, "text": "frasa lirik pendek"}]',
        `Aturan ketat: start >= 0.1, end <= ${durationSec.toFixed(1)}, start < end, 5 sampai 14 frasa pendek (maks 7 kata per baris).`
    );

    const prompt = lines.join('\n');
    return runAudioTranscriptionPrompt(audioBuffer, mimeType, durationSec, prompt);
}

async function runAudioTranscriptionPrompt(audioBuffer, mimeType, durationSec, prompt) {
    const unorouterProvider = AIProvider.providers?.unorouter;
    const hasUnoKey = typeof unorouterProvider?.hasApiKey === 'function'
        ? unorouterProvider.hasApiKey()
        : Boolean(String(process.env.UNOROUTER_API_KEY || '').trim());

    if (unorouterProvider?.transcribe && hasUnoKey) {
        for (const model of getLyricsDevUnoRouterModels()) {
            try {
                const rawText = await unorouterProvider.transcribe({
                    audioBuffer,
                    mimeType,
                    model,
                    isOwner: true,
                    prompt
                });
                const timeline = parseTranscriptTimeline(rawText, durationSec);
                if (timeline.length) return { lines: timeline, source: 'unorouter-aligned' };
            } catch {
                // Try next UnoRouter model candidate
            }
        }
    }

    const geminiProvider = AIProvider.providers?.gemini;
    if (geminiProvider && Array.isArray(geminiProvider.GEMINI_API_KEYS) && geminiProvider.GEMINI_API_KEYS.length > 0) {
        const { fileManager, genAI } = geminiProvider.getGeminiComponents();
        const normalized = normalizeAudioMime(mimeType);
        const temp = temporaryAudioFile(audioBuffer, normalized.mime);
        let uploaded = null;

        try {
            uploaded = await fileManager.uploadFile(temp.filePath, {
                mimeType: normalized.mime,
                displayName: 'LyricsDev Audio Clip'
            });
            if (uploaded?.file?.uri) {
                const model = genAI.getGenerativeModel({ model: 'gemini-2.5-flash-lite' });
                const result = await model.generateContent([
                    prompt,
                    { fileData: { fileUri: uploaded.file.uri, mimeType: uploaded.file.mimeType || normalized.mime } }
                ]);
                const parsed = parseTranscriptTimeline(result?.response?.text?.(), durationSec);
                if (parsed.length) return { lines: parsed, source: 'ai-aligned' };
            }
        } catch {
            // Fall through to TokenMurah fallback
        } finally {
            if (uploaded?.file?.name) {
                await fileManager.deleteFile(uploaded.file.name).catch(() => {});
            }
            cleanupTemp(temp.dir);
        }
    }

    const tokenmurahProvider = AIProvider.providers?.tokenmurah;
    if (tokenmurahProvider?.transcribe && tokenmurahProvider.hasApiKey()) {
        try {
            console.warn(`[FALLBACK] lyricsdev audio align UnoRouter & Gemini gagal. Mencoba TokenMurah (${tokenmurahProvider.getDefaultModel()}).`);
            const rawText = await tokenmurahProvider.transcribe({
                audioBuffer,
                mimeType,
                prompt
            });
            const timeline = parseTranscriptTimeline(rawText, durationSec);
            if (timeline.length) return { lines: timeline, source: 'tokenmurah-aligned' };
        } catch {
            // Fall through to empty result
        }
    }

    return { lines: [], source: null };
}

/**
 * Transcribe sung lyrics with timestamps from an audio clip.
 * Prioritizes UnoRouter (Gemini Neon / Hydrogen / default), falling back to direct Gemini.
 */
async function transcribeAudioLyrics(audioBuffer, mimeType = 'audio/mpeg', durationSec = DEFAULT_DURATION) {
    const res = await alignLyricsWithAudio(audioBuffer, mimeType, durationSec, {});
    return res.lines;
}

function resolveFfmpeg() {
    const loc = downloaderService.resolveFfmpegLocation?.();
    if (loc) return loc;
    try {
        // eslint-disable-next-line global-require
        const staticBin = require('ffmpeg-static');
        if (staticBin && fs.existsSync(staticBin)) return staticBin;
    } catch {
        // Ignore and fall back to PATH
    }
    return 'ffmpeg';
}

function runFfmpeg(ffmpegBin, args, timeoutMs = 90000) {
    return new Promise((resolve, reject) => {
        const proc = spawn(ffmpegBin, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
        let stderr = '';
        proc.stderr.on('data', chunk => {
            stderr += chunk.toString();
        });
        const timer = setTimeout(() => {
            proc.kill('SIGKILL');
            reject(new Error('FFmpeg timeout saat memproses media.'));
        }, timeoutMs);
        proc.on('error', err => {
            clearTimeout(timer);
            reject(err);
        });
        proc.on('close', code => {
            clearTimeout(timer);
            if (code === 0) resolve(stderr);
            else reject(new Error(`FFmpeg gagal (${code}): ${stderr.slice(-300)}`));
        });
    });
}

function probeAudioDuration(ffmpegBin, filePath) {
    return new Promise((resolve) => {
        const proc = spawn(ffmpegBin, ['-hide_banner', '-i', filePath], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
        let stderr = '';
        proc.stderr.on('data', chunk => {
            stderr += chunk.toString();
        });
        proc.on('error', () => resolve(null));
        proc.on('close', () => {
            const m = stderr.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
            if (!m) return resolve(null);
            const total = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
            resolve(Number.isFinite(total) && total > 0 ? total : null);
        });
    });
}

/**
 * Prepare a trimmed MP3 audio clip in a temporary directory.
 */
async function prepareAudioClip({ mode, query, inputBuffer, inputExt = 'mp3', startSec = 0, endSec = null }) {
    const ffmpegBin = resolveFfmpeg();
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiroko-lyricsdev-'));

    try {
        let rawPath;
        let title = query || 'My Track';
        let artist = '';

        if (mode === 'reply') {
            if (!Buffer.isBuffer(inputBuffer) || !inputBuffer.length) {
                throw new Error('Buffer audio/video kosong.');
            }
            rawPath = path.join(tempDir, `input.${inputExt || 'mp3'}`);
            fs.writeFileSync(rawPath, inputBuffer);
            if (!query) title = 'custom_track';
        } else {
            if (!query) {
                throw new Error('Masukkan judul lagu atau reply audio/video.');
            }
            const dl = await downloaderService.downloadSpotify(query);
            if (!dl?.buffer?.length) {
                throw new Error(`Audio untuk "${query}" tidak ditemukan.`);
            }
            title = dl.title || query;
            artist = dl.artist || '';
            rawPath = path.join(tempDir, `input.${dl.ext || 'mp3'}`);
            fs.writeFileSync(rawPath, dl.buffer);
        }

        const probedDuration = await probeAudioDuration(ffmpegBin, rawPath);
        const safeStart = Math.max(0, Number.isFinite(startSec) ? startSec : 0);

        let effectiveEnd = endSec;
        if (effectiveEnd == null) {
            if (probedDuration && probedDuration > safeStart + 1) {
                effectiveEnd = Math.min(probedDuration, safeStart + DEFAULT_DURATION);
            } else {
                effectiveEnd = safeStart + DEFAULT_DURATION;
            }
        } else if (probedDuration && probedDuration > safeStart + 1) {
            effectiveEnd = Math.min(probedDuration, effectiveEnd);
        }

        const duration = clamp(effectiveEnd - safeStart, MIN_DURATION, MAX_DURATION);
        const clipPath = path.join(tempDir, 'clip.mp3');

        await runFfmpeg(ffmpegBin, [
            '-y', '-hide_banner', '-loglevel', 'error',
            '-ss', String(safeStart),
            '-t', String(duration),
            '-i', rawPath,
            '-vn',
            '-acodec', 'libmp3lame',
            '-ar', '44100',
            '-ac', '2',
            '-b:a', '128k',
            clipPath
        ]);

        const clipDuration = (await probeAudioDuration(ffmpegBin, clipPath)) || duration;
        return {
            tempDir,
            audioPath: clipPath,
            title,
            artist,
            startSec: safeStart,
            endSec: safeStart + clipDuration,
            duration: clamp(clipDuration, 1, MAX_DURATION)
        };
    } catch (err) {
        cleanupTemp(tempDir);
        throw err;
    }
}

/**
 * Extract per-frame normalized RMS energy and beat-trigger flags via FFmpeg PCM output.
 */
async function extractAudioEnvelope(ffmpegBin, audioPath, duration, totalFrames, fps = VIDEO_FPS) {
    const energies = new Float32Array(totalFrames);
    const isBeat = new Uint8Array(totalFrames);

    const applyFallback = () => {
        for (let i = 0; i < totalFrames; i++) {
            const t = i / fps;
            energies[i] = 0.28 + 0.22 * Math.abs(Math.sin(t * Math.PI * 1.8));
            isBeat[i] = i % Math.max(1, Math.round(fps * 0.55)) === 0 ? 1 : 0;
        }
        return { energies, isBeat };
    };

    if (!audioPath || !fs.existsSync(audioPath)) {
        return applyFallback();
    }

    try {
        const sampleRate = 8000;
        const pcmBuffer = await new Promise((resolve, reject) => {
            const proc = spawn(ffmpegBin, [
                '-hide_banner', '-loglevel', 'error',
                '-i', audioPath,
                '-t', String(duration),
                '-vn',
                '-ac', '1',
                '-ar', String(sampleRate),
                '-f', 's16le',
                'pipe:1'
            ], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });

            const chunks = [];
            proc.stdout.on('data', d => chunks.push(d));
            proc.on('error', reject);
            proc.on('close', code => {
                if (code === 0) resolve(Buffer.concat(chunks));
                else reject(new Error(`PCM extract exit ${code}`));
            });
        });

        const totalSamples = Math.floor(pcmBuffer.length / 2);
        if (totalSamples < 100) return applyFallback();

        const samplesPerFrame = Math.max(1, Math.floor(sampleRate / fps));
        let maxRms = 1e-6;
        const rawRms = new Float32Array(totalFrames);

        for (let f = 0; f < totalFrames; f++) {
            const startSample = f * samplesPerFrame;
            const endSample = Math.min(totalSamples, startSample + samplesPerFrame);
            if (startSample >= totalSamples) break;
            let sumSq = 0;
            let count = 0;
            for (let s = startSample; s < endSample; s++) {
                const val = pcmBuffer.readInt16LE(s * 2) / 32768;
                sumSq += val * val;
                count++;
            }
            const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
            rawRms[f] = rms;
            if (rms > maxRms) maxRms = rms;
        }

        for (let f = 0; f < totalFrames; f++) {
            energies[f] = clamp(rawRms[f] / maxRms, 0, 1);
        }

        let cooldown = 0;
        for (let f = 2; f < totalFrames - 1; f++) {
            if (cooldown > 0) {
                cooldown--;
                continue;
            }
            let avg = 0;
            const winStart = Math.max(0, f - 6);
            for (let k = winStart; k < f; k++) avg += energies[k];
            avg /= Math.max(1, f - winStart);
            if (energies[f] > avg * 1.32 && energies[f] > 0.35 && energies[f] >= energies[f + 1]) {
                isBeat[f] = 1;
                cooldown = Math.max(4, Math.round(fps * 0.25));
            }
        }
        return { energies, isBeat };
    } catch {
        return applyFallback();
    }
}

function toIdentifier(word) {
    const clean = String(word || '')
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, '')
        .replace(/^\d+/, '');
    return clean || 'feelings';
}

/**
 * Deterministic fallback transforming lyric lines into playful JS/TS code syntax.
 */
function fallbackCodeifyLines(lines, songTitle = 'track') {
    const safeLines = (lines || []).filter(item => item && String(item.text || '').trim());
    const templates = [
        (words, text) => ({
            code: `const ${toIdentifier(words[0])} = "${text}";`,
            indent: 1,
            badge: null,
            tooltip: null
        }),
        (words, text) => ({
            code: `await ${toIdentifier(words[0])}.${toIdentifier(words[1] || 'sing')}("${words.slice(1).join(' ') || text}");`,
            indent: 1,
            badge: { type: 'info', label: '⚡ beat synced' },
            tooltip: null
        }),
        (words, text) => ({
            code: `if (${toIdentifier(words[0])} === "${words.slice(1).join(' ') || 'true'}") {`,
            indent: 1,
            badge: null,
            tooltip: `{ state: "${toIdentifier(words[words.length - 1])}", sync: 100% }`
        }),
        (words, text) => ({
            code: `throw new Rindu("${text}");`,
            indent: 2,
            badge: { type: 'error', label: '✗ error: telat' },
            tooltip: null
        }),
        (words, text) => ({
            code: `while (${toIdentifier(words[0])}.still("${words.slice(1).join(' ') || text}")) {`,
            indent: 1,
            badge: { type: 'warn', label: '⚠ loop active' },
            tooltip: null
        }),
        (words, text) => ({
            code: `return ${toIdentifier(words[0])}.remember("${text}");`,
            indent: 1,
            badge: { type: 'ok', label: `✓ ${toIdentifier(songTitle)}` },
            tooltip: 'handle with care ♥'
        }),
        (words, text) => ({
            code: `console.log("${text}");`,
            indent: 1,
            badge: null,
            tooltip: null
        })
    ];

    return safeLines.map((item, idx) => {
        const cleanText = String(item.text).replace(/"/g, "'").trim();
        const words = cleanText.split(/\s+/).filter(Boolean);
        const highlightWord = (words.find(w => w.length >= 4) || words[words.length - 1] || 'sync')
            .replace(/[^a-zA-Z0-9_]/g, '') || 'sync';
        const tpl = templates[idx % templates.length](words, cleanText);
        const base = toIdentifier(highlightWord);
        const autocomplete = [
            highlightWord,
            `${base}Async`,
            words[0] ? toIdentifier(words[0]) : 'forever'
        ];
        return {
            start: item.start,
            end: item.end,
            lyric: cleanText,
            code: tpl.code,
            indent: tpl.indent,
            highlightWord,
            autocomplete: [...new Set(autocomplete)].slice(0, 3),
            badge: tpl.badge,
            tooltip: tpl.tooltip,
            terminalLog: `sync[${idx + 1}] ${cleanText.slice(0, 38)}`
        };
    });
}

function parseCodeifiedRows(rawText, safeLines, fallback) {
    const match = String(rawText || '').match(/\[[\s\S]*\]/);
    if (!match) return null;
    const parsed = JSON.parse(match[0]);
    if (!Array.isArray(parsed) || parsed.length !== safeLines.length) {
        return null;
    }

    return safeLines.map((item, idx) => {
        const fb = fallback[idx];
        const row = parsed[idx] || {};
        const code = typeof row.code === 'string' && row.code.trim()
            ? row.code.replace(/\r?\n/g, ' ').trim().slice(0, 50)
            : fb.code;
        const indent = Number.isFinite(Number(row.indent)) ? clamp(Math.round(Number(row.indent)), 0, 2) : fb.indent;
        const highlightWord = typeof row.highlightWord === 'string' && row.highlightWord.trim()
            ? row.highlightWord.trim().slice(0, 24)
            : fb.highlightWord;
        const autocomplete = Array.isArray(row.autocomplete) && row.autocomplete.length
            ? row.autocomplete.map(x => String(x || '').trim()).filter(Boolean).slice(0, 3)
            : fb.autocomplete;
        const badge = row.badge && typeof row.badge === 'object' && row.badge.label
            ? {
                type: ['error', 'warn', 'info', 'ok'].includes(row.badge.type) ? row.badge.type : 'info',
                label: String(row.badge.label).slice(0, 22)
            }
            : null;
        const tooltip = typeof row.tooltip === 'string' && row.tooltip.trim()
            ? row.tooltip.trim().slice(0, 32)
            : null;
        const terminalLog = typeof row.terminalLog === 'string' && row.terminalLog.trim()
            ? row.terminalLog.trim().slice(0, 46)
            : fb.terminalLog;

        return {
            start: item.start,
            end: item.end,
            lyric: item.text,
            code,
            indent,
            highlightWord,
            autocomplete: autocomplete.length ? autocomplete : fb.autocomplete,
            badge,
            tooltip,
            terminalLog
        };
    });
}

/**
 * Use UnoRouter (Gemini Neon/Hydrogen) first, then fallback providers, to convert lyrics into JS/TS code.
 */
async function codeifyLyrics(lines, songTitle = 'track', themeKey = 'dark', senderId = 'system') {
    const safeLines = (lines || []).filter(item => item && String(item.text || '').trim());
    if (!safeLines.length) return [];

    const fallback = fallbackCodeifyLines(safeLines, songTitle);
    const systemPrompt = 'Kamu generator JSON kreatif yang mengubah lirik lagu menjadi sintaks JavaScript/TypeScript estetik dan puitis. Output wajib murni JSON array valid.';
    const prompt = [
        `Ubah ${safeLines.length} baris lirik lagu "${songTitle}" menjadi baris kode JavaScript/TypeScript pendek ala video TikTok lyric coding (tema: ${themeKey}).`,
        'Aturan:',
        `- Keluarkan HANYA JSON array dengan TEPAT ${safeLines.length} objek (urutan sama).`,
        '- Setiap objek wajib punya field: code (string 1 baris PENDEK max 44 karakter, pakai camelCase/method/string/if/await/throw/while/console.log yang nyambung sama arti lirik), indent (0..2), highlightWord (1 kata penting dari code), autocomplete (array 3 kata pendek), badge (null atau {"type":"error"|"warn"|"info"|"ok","label":"teks max 18 char"}), tooltip (null atau string max 26 char), terminalLog (string pendek).',
        'Lirik:',
        ...safeLines.map((l, i) => `${i + 1}. ${l.text}`)
    ].join('\n');

    const unorouterProvider = AIProvider.providers?.unorouter;
    const hasUnoKey = typeof unorouterProvider?.hasApiKey === 'function'
        ? unorouterProvider.hasApiKey()
        : Boolean(String(process.env.UNOROUTER_API_KEY || '').trim());

    if (unorouterProvider?.generate && hasUnoKey) {
        for (const model of getLyricsDevUnoRouterModels()) {
            try {
                const raw = await unorouterProvider.generate({
                    prompt,
                    senderId,
                    isOwner: true,
                    model,
                    systemPrompt,
                    useMemory: false
                });
                const parsed = parseCodeifiedRows(raw, safeLines, fallback);
                if (parsed) return parsed;
            } catch {
                // Try next UnoRouter model candidate
            }
        }
    }

    try {
        const raw = await AIProvider.generateResponse({
            prompt,
            senderId,
            isOwner: false,
            systemPrompt,
            useMemory: false,
            throwOnError: true
        });
        const parsed = parseCodeifiedRows(raw, safeLines, fallback);
        if (parsed) return parsed;
    } catch {
        // Fall through to TokenMurah fallback
    }

    const tokenmurahProvider = AIProvider.providers?.tokenmurah;
    if (tokenmurahProvider?.generate && tokenmurahProvider.hasApiKey()) {
        try {
            console.warn(`[FALLBACK] lyricsdev codeifyLyrics gagal di provider utama. Mencoba TokenMurah (${tokenmurahProvider.getDefaultModel()}).`);
            const raw = await tokenmurahProvider.generate({
                prompt,
                senderId,
                isOwner: true,
                model: tokenmurahProvider.getDefaultModel(),
                systemPrompt,
                useMemory: false
            });
            const parsed = parseCodeifiedRows(raw, safeLines, fallback);
            if (parsed) return parsed;
        } catch {
            // Fall through to static fallback
        }
    }

    return fallback;
}

const JS_KEYWORDS = new Set([
    'const', 'let', 'var', 'function', 'async', 'await', 'return', 'if', 'else',
    'while', 'for', 'throw', 'new', 'import', 'from', 'export', 'true', 'false', 'null'
]);

/**
 * Tokenize a single JS/TS code line for syntax highlighting.
 */
function tokenizeJsLine(code) {
    const src = String(code || '');
    const tokens = [];
    let i = 0;

    while (i < src.length) {
        const ch = src[i];

        if (ch === '/' && src[i + 1] === '/') {
            tokens.push({ type: 'comment', text: src.slice(i) });
            break;
        }

        if (ch === '"' || ch === "'" || ch === '`') {
            const quote = ch;
            let j = i + 1;
            while (j < src.length && src[j] !== quote) {
                if (src[j] === '\\') j++;
                j++;
            }
            if (j < src.length) j++;
            tokens.push({ type: 'string', text: src.slice(i, j) });
            i = j;
            continue;
        }

        if (/\s/.test(ch)) {
            let j = i + 1;
            while (j < src.length && /\s/.test(src[j])) j++;
            tokens.push({ type: 'ws', text: src.slice(i, j) });
            i = j;
            continue;
        }

        if (/[0-9]/.test(ch)) {
            let j = i + 1;
            while (j < src.length && /[0-9.]/.test(src[j])) j++;
            tokens.push({ type: 'number', text: src.slice(i, j) });
            i = j;
            continue;
        }

        if (/[A-Za-z_$]/.test(ch)) {
            let j = i + 1;
            while (j < src.length && /[A-Za-z0-9_$]/.test(src[j])) j++;
            const word = src.slice(i, j);
            let nextIdx = j;
            while (nextIdx < src.length && src[nextIdx] === ' ') nextIdx++;
            let type = 'ident';
            if (JS_KEYWORDS.has(word)) type = 'keyword';
            else if (src[nextIdx] === '(') type = 'method';
            tokens.push({ type, text: word });
            i = j;
            continue;
        }

        if ('=<>!+-*/&|?'.includes(ch)) {
            let j = i + 1;
            while (j < src.length && '=<>!+-*/&|?'.includes(src[j])) j++;
            tokens.push({ type: 'operator', text: src.slice(i, j) });
            i = j;
            continue;
        }

        tokens.push({ type: 'punct', text: ch });
        i++;
    }

    return tokens;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
}

function drawHeart(ctx, x, y, size) {
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    const s = size * 0.5;
    ctx.moveTo(0, s * 0.6);
    ctx.bezierCurveTo(-s * 1.4, -s * 0.4, -s * 0.7, -s * 1.4, 0, -s * 0.45);
    ctx.bezierCurveTo(s * 0.7, -s * 1.4, s * 1.4, -s * 0.4, 0, s * 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}

function drawSquiggly(ctx, x, y, width, color) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    const step = 5;
    for (let dx = 0; dx <= width; dx += step) {
        const dy = (Math.floor(dx / step) % 2 === 0) ? 0 : 3;
        if (dx === 0) ctx.moveTo(x + dx, y + dy);
        else ctx.lineTo(x + dx, y + dy);
    }
    ctx.stroke();
    ctx.restore();
}

function makeSlug(title) {
    const clean = String(title || 'lyrics')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 18);
    return clean || 'lyrics';
}

function drawCodedTokens(ctx, text, startX, baselineY, theme, charWidth) {
    const tokens = tokenizeJsLine(text);
    let cursorX = startX;
    for (const tok of tokens) {
        if (tok.type === 'ws') {
            cursorX += tok.text.length * charWidth;
            continue;
        }
        ctx.fillStyle = theme.tokens[tok.type] || theme.tokens.ident;
        ctx.fillText(tok.text, cursorX, baselineY);
        cursorX += tok.text.length * charWidth;
    }
    return cursorX;
}

/**
 * Render the 720x1280 @ 30fps coding-IDE lyric typography MP4 and return its Buffer.
 */
async function renderLyricsDevMp4({
    audioPath,
    duration,
    title = 'Track',
    artist = '',
    themeKey = 'dark',
    codedLines = [],
    energyData = null,
    fps = VIDEO_FPS
}) {
    const theme = resolveTheme(themeKey);
    const { codeFontFamily: monoFont, uiFontFamily: sansFont } = ensureFontsLoaded();
    const ffmpegBin = resolveFfmpeg();
    const totalFrames = Math.max(15, Math.round(duration * fps));
    const envelope = energyData || await extractAudioEnvelope(ffmpegBin, audioPath, duration, totalFrames, fps);

    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiroko-render-'));
    const outPath = path.join(outDir, 'lyricsdev.mp4');

    const slug = makeSlug(title);
    const headerLines = [
        `// ${title}${artist ? ` - ${artist}` : ''}`,
        `import { beatSync } from "@/studio/${slug}";`,
        `async function ${toIdentifier(slug)}() {`
    ];

    const allDisplayLines = [
        ...headerLines.map((code, i) => ({
            isHeader: true,
            start: 0,
            end: 0,
            code,
            indent: 0,
            highlightWord: '',
            autocomplete: [],
            badge: null,
            tooltip: null,
            terminalLog: i === 0 ? `compiled /studio/${slug}.ts` : ''
        })),
        ...codedLines.map(line => ({
            isHeader: false,
            ...line,
            code: `${'  '.repeat(clamp(line.indent || 0, 0, 2))}${line.code}`
        })),
        {
            isHeader: true,
            start: Math.max(0, duration - 1.5),
            end: Math.max(0, duration - 0.8),
            code: `} // exit 0 · ${slug}`,
            indent: 0,
            highlightWord: '',
            autocomplete: [],
            badge: null,
            tooltip: null,
            terminalLog: `✓ finished (${codedLines.length} lines synced)`
        }
    ];

    const canvas = createCanvas(VIDEO_W, VIDEO_H);
    const ctx = canvas.getContext('2d');

    const fontSize = 23;
    ctx.font = `600 ${fontSize}px "${monoFont}", monospace`;
    const measuredW = ctx.measureText('M').width;
    const charW = measuredW > 8 ? measuredW : fontSize * 0.6;

    const lineHeight = 56;
    const winW = 780;
    const sidebarW = theme.sidebar ? 132 : 0;
    const terminalH = theme.terminal ? 176 : 0;
    const topBarH = 74;
    const codePaddingTop = 36;
    const codeAreaHeight = Math.max(580, allDisplayLines.length * lineHeight + 130);
    const winH = topBarH + codeAreaHeight + terminalH;

    // Seed ambient particles + burst slots
    const ambient = Array.from({ length: 28 }, (_, i) => ({
        x: ((i * 197) % VIDEO_W),
        y: ((i * 313) % VIDEO_H),
        vx: ((i % 5) - 2) * 7,
        vy: -18 - (i % 4) * 9,
        size: 5 + (i % 6) * 2.2,
        alpha: 0.25 + (i % 5) * 0.1,
        color: theme.particleColors[i % theme.particleColors.length]
    }));

    const bursts = [];
    const rings = [];
    const seenLineDone = new Set();

    let camX = 0;
    let camY = 0;
    let camZoom = 1.06;

    const ffArgs = [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-f', 'rawvideo',
        '-vcodec', 'rawvideo',
        '-pix_fmt', 'rgba',
        '-s', `${VIDEO_W}x${VIDEO_H}`,
        '-r', String(fps),
        '-i', 'pipe:0'
    ];
    const hasAudio = Boolean(audioPath && fs.existsSync(audioPath));
    if (hasAudio) {
        ffArgs.push('-i', audioPath);
    }
    ffArgs.push(
        '-t', String(duration),
        '-c:v', 'libx264',
        '-preset', 'veryfast',
        '-crf', '22',
        '-pix_fmt', 'yuv420p',
        '-movflags', '+faststart'
    );
    if (hasAudio) {
        const fadeOutStart = Math.max(0, duration - 1.0).toFixed(2);
        ffArgs.push(
            '-af', `afade=t=in:st=0:d=0.25,afade=t=out:st=${fadeOutStart}:d=1.0`,
            '-c:a', 'aac',
            '-b:a', '128k',
            '-ar', '44100',
            '-ac', '2',
            '-shortest'
        );
    } else {
        ffArgs.push('-an');
    }
    ffArgs.push(outPath);

    try {
        const ff = spawn(ffmpegBin, ffArgs, { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
        let ffErr = '';
        ff.stderr.on('data', d => {
            ffErr += d.toString();
        });

        const ffDone = new Promise((resolve, reject) => {
            ff.on('error', err => reject(err));
            ff.on('close', code => {
                if (code === 0) resolve();
                else reject(new Error(`FFmpeg render gagal (${code}): ${ffErr.slice(-300)}`));
            });
        });
        ff.stdin.on('error', () => {});

        for (let f = 0; f < totalFrames; f++) {
            const tSec = f / fps;
            const energy = envelope.energies[f] ?? 0.3;
            const beat = envelope.isBeat[f] === 1;

            // Locate active lyric line
            let activeIdx = 3;
            for (let idx = 3; idx < allDisplayLines.length; idx++) {
                const ln = allDisplayLines[idx];
                if (tSec >= ln.start) activeIdx = idx;
                if (tSec >= ln.start && tSec <= ln.end) {
                    activeIdx = idx;
                    break;
                }
            }

            const activeLine = allDisplayLines[activeIdx];
            const lineSpan = Math.max(0.35, (activeLine.end || activeLine.start + 1) - activeLine.start);
            const rawProgress = activeLine.isHeader
                ? (tSec >= activeLine.start ? 1 : 0)
                : clamp((tSec - activeLine.start) / Math.max(0.28, lineSpan * 0.85), 0, 1);

            const typedChars = activeLine.isHeader
                ? (tSec >= activeLine.start ? activeLine.code.length : 0)
                : Math.floor(rawProgress * activeLine.code.length);

            // Spawn celebration particles when a lyric line finishes typing
            if (!activeLine.isHeader && rawProgress >= 0.98 && !seenLineDone.has(activeIdx)) {
                seenLineDone.add(activeIdx);
                const burstY = -winH * 0.5 + topBarH + codePaddingTop + activeIdx * lineHeight + 24;
                const burstX = -winW * 0.5 + sidebarW + 78 + typedChars * charW * 0.72;
                rings.push({ x: burstX, y: burstY, born: tSec, color: theme.caret });
                for (let p = 0; p < 16; p++) {
                    const ang = (Math.PI * 2 * p) / 16 + (p % 3) * 0.15;
                    const spd = 70 + (p % 5) * 34;
                    bursts.push({
                        x: burstX,
                        y: burstY,
                        vx: Math.cos(ang) * spd,
                        vy: Math.sin(ang) * spd,
                        born: tSec,
                        size: 5 + (p % 4) * 1.8,
                        color: theme.particleColors[p % theme.particleColors.length]
                    });
                }
            }

            // Camera target follows active caret, then smoothly zooms out near ending
            const outroMix = duration > 4 ? easeInOutSine(clamp((tSec - (duration - 2.3)) / 1.8)) : 0;
            const activeLocalY = -winH * 0.5 + topBarH + codePaddingTop + activeIdx * lineHeight;
            const caretLocalX = -winW * 0.5 + sidebarW + 78 + Math.min(typedChars, 26) * charW;

            const targetZoom = mix(1.08 + energy * 0.03 + (beat ? 0.025 : 0), 0.76, outroMix);
            const targetCamX = mix(-caretLocalX * 0.28 + 30, 0, outroMix);
            const targetCamY = mix(-activeLocalY * 0.78 - 20, -25, outroMix);

            camX += (targetCamX - camX) * 0.14;
            camY += (targetCamY - camY) * 0.12;
            camZoom += (targetZoom - camZoom) * 0.14;

            // 1. Background
            const bgGrad = ctx.createLinearGradient(0, 0, 0, VIDEO_H);
            bgGrad.addColorStop(0, theme.bgTop);
            bgGrad.addColorStop(1, theme.bgBottom);
            ctx.fillStyle = bgGrad;
            ctx.fillRect(0, 0, VIDEO_W, VIDEO_H);

            const glow1 = ctx.createRadialGradient(
                VIDEO_W * 0.25, VIDEO_H * 0.3, 10,
                VIDEO_W * 0.25, VIDEO_H * 0.3, 420 + energy * 90
            );
            glow1.addColorStop(0, theme.glowA);
            glow1.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = glow1;
            ctx.fillRect(0, 0, VIDEO_W, VIDEO_H);

            const glow2 = ctx.createRadialGradient(
                VIDEO_W * 0.8, VIDEO_H * 0.72, 10,
                VIDEO_W * 0.8, VIDEO_H * 0.72, 390 + energy * 80
            );
            glow2.addColorStop(0, theme.glowB);
            glow2.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = glow2;
            ctx.fillRect(0, 0, VIDEO_W, VIDEO_H);

            // 2. Ambient background particles
            for (const pt of ambient) {
                const px = ((pt.x + pt.vx * tSec) % VIDEO_W + VIDEO_W) % VIDEO_W;
                const py = ((pt.y + pt.vy * tSec) % VIDEO_H + VIDEO_H) % VIDEO_H;
                ctx.save();
                ctx.globalAlpha = pt.alpha * (0.7 + energy * 0.6);
                ctx.fillStyle = pt.color;
                if (theme.particleShape === 'heart') {
                    drawHeart(ctx, px, py, pt.size);
                } else {
                    ctx.beginPath();
                    ctx.arc(px, py, pt.size * 0.36, 0, Math.PI * 2);
                    ctx.fill();
                }
                ctx.restore();
            }

            // 3. 2.5D Tilted Editor Stage
            ctx.save();
            const wobbleRot = Math.sin(tSec * 1.1) * 0.008;
            const tilt = mix(theme.tiltAngle + wobbleRot, -0.025, outroMix);
            ctx.translate(VIDEO_W * 0.5 + camX, VIDEO_H * 0.5 + camY);
            ctx.scale(camZoom, camZoom);
            ctx.rotate(tilt);
            ctx.transform(1, mix(theme.skewY, 0.006, outroMix), 0, 1, 0, 0);

            const wx = -winW * 0.5;
            const wy = -winH * 0.5;

            // Window drop shadow
            ctx.save();
            ctx.shadowColor = theme.key === 'pastel' ? 'rgba(30, 41, 59, 0.16)' : 'rgba(0, 0, 0, 0.55)';
            ctx.shadowBlur = 46;
            ctx.shadowOffsetY = 20;
            drawRoundedRect(ctx, wx, wy, winW, winH, 20);
            ctx.fillStyle = theme.windowBg;
            ctx.fill();
            ctx.restore();

            ctx.lineWidth = 1.5;
            ctx.strokeStyle = theme.windowBorder;
            drawRoundedRect(ctx, wx, wy, winW, winH, 20);
            ctx.stroke();

            // Titlebar
            ctx.save();
            drawRoundedRect(ctx, wx, wy, winW, winH, 20);
            ctx.clip();
            ctx.fillStyle = theme.titleBarBg;
            ctx.fillRect(wx, wy, winW, 44);

            // Traffic lights
            const dots = ['#FF5F56', '#FFBD2E', '#27C93F'];
            dots.forEach((c, idx) => {
                ctx.fillStyle = c;
                ctx.beginPath();
                ctx.arc(wx + 24 + idx * 20, wy + 22, 6, 0, Math.PI * 2);
                ctx.fill();
            });

            // Active tab
            drawRoundedRect(ctx, wx + 96, wy + 8, 178, 36, 8);
            ctx.fillStyle = theme.tabActiveBg;
            ctx.fill();
            ctx.font = `600 13px "${sansFont}", sans-serif`;
            ctx.fillStyle = theme.tabActiveText;
            ctx.fillText(`TS  ${slug}.ts`, wx + 112, wy + 31);

            ctx.fillStyle = theme.tabText;
            ctx.fillText('audioSync.ts', wx + 292, wy + 31);

            // Breadcrumb bar
            ctx.fillStyle = theme.windowBg;
            ctx.fillRect(wx, wy + 44, winW, 30);
            ctx.font = `500 12px "${sansFont}", sans-serif`;
            ctx.fillStyle = theme.gutterText;
            ctx.fillText(`src  ›  studio  ›  ${slug}.ts  ›  ${toIdentifier(slug)}()`, wx + sidebarW + 20, wy + 63);

            // Optional sidebar for IDE theme
            if (theme.sidebar) {
                ctx.fillStyle = theme.titleBarBg;
                ctx.fillRect(wx, wy + 44, sidebarW, winH - 44 - terminalH);
                ctx.font = `600 11px "${sansFont}", sans-serif`;
                ctx.fillStyle = theme.tabText;
                ctx.fillText('EXPLORER', wx + 14, wy + 70);
                const tree = ['▾ src', '  ▾ studio', `    ● ${slug}.ts`, '    ○ beat.ts', '  ○ index.ts'];
                ctx.font = `500 12px "${monoFont}", monospace`;
                tree.forEach((entry, idx) => {
                    ctx.fillStyle = idx === 2 ? theme.tabActiveText : theme.gutterText;
                    ctx.fillText(entry, wx + 12, wy + 96 + idx * 22);
                });
            }

            // Code lines
            const codeOriginX = wx + sidebarW + 76;
            const codeOriginY = wy + topBarH + codePaddingTop;

            for (let idx = 0; idx < allDisplayLines.length; idx++) {
                const ln = allDisplayLines[idx];
                const ly = codeOriginY + idx * lineHeight;
                const isActive = idx === activeIdx;
                const isDone = idx < activeIdx;

                if (!ln.isHeader && !isActive && !isDone && tSec < ln.start) {
                    continue;
                }

                // Active row highlight band
                if (isActive) {
                    ctx.fillStyle = theme.activeLineBg;
                    ctx.fillRect(wx + sidebarW, ly - 24, winW - sidebarW, lineHeight - 6);
                }

                // Line number
                ctx.font = `500 16px "${monoFont}", monospace`;
                ctx.fillStyle = isActive ? theme.tabActiveText : theme.gutterText;
                const numStr = String(idx + 1).padStart(2, '0');
                ctx.fillText(numStr, wx + sidebarW + 22, ly + 8);

                // Determine visible text
                const visibleText = (isDone || ln.isHeader)
                    ? ln.code
                    : ln.code.slice(0, typedChars);

                ctx.save();
                if (isDone && !ln.isHeader && activeIdx - idx > 2) {
                    ctx.globalAlpha = 0.56;
                }
                ctx.font = `600 ${fontSize}px "${monoFont}", monospace`;

                // Highlight box around highlightWord when reached
                if (!ln.isHeader && ln.highlightWord) {
                    const hwIdx = ln.code.indexOf(ln.highlightWord);
                    if (hwIdx >= 0 && visibleText.length > hwIdx) {
                        const shownLen = Math.min(ln.highlightWord.length, visibleText.length - hwIdx);
                        const boxX = codeOriginX + hwIdx * charW - 4;
                        const boxW = shownLen * charW + 8;
                        if (isActive) {
                            drawRoundedRect(ctx, boxX, ly - 17, boxW, 32, 6);
                            ctx.fillStyle = theme.selectionBg;
                            ctx.fill();
                            ctx.strokeStyle = theme.selectionBorder;
                            ctx.lineWidth = 1.2;
                            ctx.stroke();
                        }
                        if (ln.badge?.type === 'error' && shownLen === ln.highlightWord.length) {
                            drawSquiggly(ctx, boxX + 2, ly + 13, boxW - 4, theme.squiggle);
                        }
                    }
                }

                const endX = drawCodedTokens(ctx, visibleText, codeOriginX, ly + 8, theme, charW);

                // Blinking / glowing caret on active line
                if (isActive) {
                    const caretPulse = 0.65 + 0.35 * Math.sin(tSec * 12);
                    ctx.save();
                    ctx.globalAlpha = caretPulse;
                    ctx.shadowColor = theme.caret;
                    ctx.shadowBlur = 12;
                    ctx.fillStyle = theme.caret;
                    ctx.fillRect(endX + 2, ly - 15, 3, 28);
                    ctx.restore();
                }

                // Inline pill badge
                if (!ln.isHeader && ln.badge && (isDone || rawProgress > 0.82)) {
                    const pop = isDone ? 1 : easeOutBack((rawProgress - 0.82) / 0.18);
                    const badgeStyle = theme.badges[ln.badge.type] || theme.badges.info;
                    ctx.font = `600 13px "${sansFont}", sans-serif`;
                    const bText = ln.badge.label;
                    const bW = ctx.measureText(bText).width + 20;
                    const bX = Math.min(endX + 14, wx + winW - bW - 14);
                    ctx.save();
                    ctx.translate(bX + bW * 0.5, ly + 1);
                    ctx.scale(pop, pop);
                    drawRoundedRect(ctx, -bW * 0.5, -13, bW, 26, 13);
                    ctx.fillStyle = badgeStyle.bg;
                    ctx.fill();
                    ctx.strokeStyle = badgeStyle.border;
                    ctx.lineWidth = 1;
                    ctx.stroke();
                    ctx.fillStyle = badgeStyle.text;
                    ctx.fillText(bText, -bW * 0.5 + 10, 5);
                    ctx.restore();
                }

                // Autocomplete popup while typing highlight word
                if (isActive && !ln.isHeader && ln.autocomplete?.length && rawProgress > 0.18 && rawProgress < 0.88) {
                    const popScale = easeOutBack(clamp((rawProgress - 0.18) / 0.14));
                    const px = clamp(endX - 40, codeOriginX, wx + winW - 230);
                    const py = ly + 22;
                    const itemH = 28;
                    const popH = ln.autocomplete.length * itemH + 12;
                    const popW = 210;

                    ctx.save();
                    ctx.translate(px, py);
                    ctx.scale(popScale, popScale);
                    ctx.shadowColor = 'rgba(0,0,0,0.28)';
                    ctx.shadowBlur = 18;
                    drawRoundedRect(ctx, 0, 0, popW, popH, 10);
                    ctx.fillStyle = theme.popupBg;
                    ctx.fill();
                    ctx.shadowBlur = 0;
                    ctx.strokeStyle = theme.popupBorder;
                    ctx.lineWidth = 1;
                    ctx.stroke();

                    ln.autocomplete.forEach((cand, cIdx) => {
                        if (cIdx === 0) {
                            drawRoundedRect(ctx, 6, 6, popW - 12, itemH - 2, 6);
                            ctx.fillStyle = theme.popupActiveBg;
                            ctx.fill();
                        }
                        ctx.font = `600 14px "${monoFont}", monospace`;
                        ctx.fillStyle = cIdx === 0 ? theme.caret : theme.popupMuted;
                        ctx.fillText(cIdx === 0 ? '▸' : '◆', 14, 24 + cIdx * itemH);
                        ctx.fillStyle = cIdx === 0 ? theme.popupText : theme.popupMuted;
                        ctx.fillText(String(cand).slice(0, 18), 32, 24 + cIdx * itemH);
                    });
                    ctx.restore();
                }

                // Tooltip card when line completes
                if (!ln.isHeader && ln.tooltip && (isDone || rawProgress > 0.84) && activeIdx - idx <= 1) {
                    const pop = isDone ? 1 : easeOutBack((rawProgress - 0.84) / 0.16);
                    ctx.font = `600 13px "${sansFont}", sans-serif`;
                    const tW = Math.min(270, ctx.measureText(ln.tooltip).width + 26);
                    const tx = clamp(codeOriginX + 18, codeOriginX, wx + winW - tW - 16);
                    const ty = ly - 42;
                    ctx.save();
                    ctx.translate(tx + tW * 0.5, ty + 14);
                    ctx.scale(pop, pop);
                    drawRoundedRect(ctx, -tW * 0.5, -14, tW, 28, 8);
                    ctx.fillStyle = theme.popupBg;
                    ctx.fill();
                    ctx.strokeStyle = theme.popupBorder;
                    ctx.lineWidth = 1;
                    ctx.stroke();
                    ctx.fillStyle = theme.popupText;
                    ctx.fillText(ln.tooltip, -tW * 0.5 + 12, 5);
                    ctx.restore();
                }

                ctx.restore();
            }

            // Burst rings & sparks inside editor stage
            for (let i = rings.length - 1; i >= 0; i--) {
                const rg = rings[i];
                const age = tSec - rg.born;
                if (age > 0.7) {
                    rings.splice(i, 1);
                    continue;
                }
                const prog = age / 0.7;
                ctx.save();
                ctx.globalAlpha = (1 - prog) * 0.65;
                ctx.strokeStyle = rg.color;
                ctx.lineWidth = 2.5 * (1 - prog * 0.5);
                ctx.beginPath();
                ctx.arc(rg.x, rg.y, 12 + easeOutCubic(prog) * 76, 0, Math.PI * 2);
                ctx.stroke();
                ctx.restore();
            }

            for (let i = bursts.length - 1; i >= 0; i--) {
                const b = bursts[i];
                const age = tSec - b.born;
                if (age > 0.75) {
                    bursts.splice(i, 1);
                    continue;
                }
                const prog = age / 0.75;
                const bx = b.x + b.vx * age;
                const by = b.y + b.vy * age + 45 * age * age;
                ctx.save();
                ctx.globalAlpha = 1 - prog;
                ctx.fillStyle = b.color;
                if (theme.particleShape === 'heart') {
                    drawHeart(ctx, bx, by, b.size);
                } else {
                    ctx.translate(bx, by);
                    ctx.rotate(prog * 4);
                    ctx.fillRect(-b.size * 0.5, -1.6, b.size, 3.2);
                }
                ctx.restore();
            }

            // Bottom terminal panel (IDE & Cyber themes)
            if (theme.terminal) {
                const termY = wy + winH - terminalH;
                ctx.fillStyle = theme.titleBarBg;
                ctx.fillRect(wx, termY, winW, terminalH);
                ctx.strokeStyle = theme.windowBorder;
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(wx, termY);
                ctx.lineTo(wx + winW, termY);
                ctx.stroke();

                ctx.font = `700 12px "${sansFont}", sans-serif`;
                ctx.fillStyle = theme.tabActiveText;
                ctx.fillText('TERMINAL', wx + 22, termY + 24);
                ctx.fillStyle = theme.gutterText;
                ctx.fillText('PROBLEMS   OUTPUT   LIVE SYNC', wx + 106, termY + 24);

                const logs = allDisplayLines
                    .slice(0, activeIdx + 1)
                    .map(l => l.terminalLog)
                    .filter(Boolean)
                    .slice(-4);
                ctx.font = `500 14px "${monoFont}", monospace`;
                logs.forEach((logLine, idx) => {
                    ctx.fillStyle = idx === logs.length - 1 ? theme.caret : theme.tabText;
                    ctx.fillText(`› ${logLine}`, wx + 22, termY + 56 + idx * 26);
                });
            }

            ctx.restore(); // end clip
            ctx.restore(); // end 2.5D transform

            // 4. Subtle vignette
            const vig = ctx.createRadialGradient(
                VIDEO_W * 0.5, VIDEO_H * 0.5, VIDEO_W * 0.35,
                VIDEO_W * 0.5, VIDEO_H * 0.5, VIDEO_H * 0.7
            );
            vig.addColorStop(0, 'rgba(0,0,0,0)');
            vig.addColorStop(1, theme.key === 'pastel' ? 'rgba(148,163,184,0.16)' : 'rgba(0,0,0,0.45)');
            ctx.fillStyle = vig;
            ctx.fillRect(0, 0, VIDEO_W, VIDEO_H);

            const frameData = ctx.getImageData(0, 0, VIDEO_W, VIDEO_H).data;
            const frameBuf = Buffer.from(frameData.buffer, frameData.byteOffset, frameData.byteLength);
            if (!ff.stdin.write(frameBuf)) {
                await once(ff.stdin, 'drain');
            }
        }

        ff.stdin.end();
        await ffDone;
        const mp4Buffer = fs.readFileSync(outPath);
        if (!mp4Buffer.length) throw new Error('Output video MP4 kosong.');
        return mp4Buffer;
    } finally {
        cleanupTemp(outDir);
    }
}

const REMOTION_RENDERER_SCRIPT = path.join(__dirname, '..', 'remotion-lyricsdev', 'render.mjs');

/**
 * Render the 720x1280 MP4 via the isolated Remotion composition and mux trimmed audio with FFmpeg.
 */
async function renderLyricsDevRemotion({
    audioPath,
    duration,
    title = 'Track',
    artist = '',
    themeKey = 'dark',
    codedLines = [],
    energyData = null,
    fps = VIDEO_FPS
}) {
    if (!fs.existsSync(REMOTION_RENDERER_SCRIPT)) {
        throw new Error('Remotion renderer script tidak ditemukan.');
    }

    const theme = resolveTheme(themeKey);
    const ffmpegBin = resolveFfmpeg();
    const totalFrames = Math.max(15, Math.round(duration * fps));
    const envelope = energyData || await extractAudioEnvelope(ffmpegBin, audioPath, duration, totalFrames, fps);

    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiroko-remotion-'));
    const propsPath = path.join(outDir, 'props.json');
    const silentPath = path.join(outDir, 'silent.mp4');
    const finalPath = path.join(outDir, 'final.mp4');

    try {
        fs.writeFileSync(propsPath, JSON.stringify({
            title,
            artist,
            themeKey: theme.key,
            duration,
            fps,
            codedLines,
            energies: Array.from(envelope.energies || []),
            isBeat: Array.from(envelope.isBeat || [])
        }));

        await new Promise((resolve, reject) => {
            const proc = spawn(process.execPath, [REMOTION_RENDERER_SCRIPT, propsPath, silentPath], {
                windowsHide: true,
                stdio: ['ignore', 'pipe', 'pipe']
            });
            let stderr = '';
            proc.stderr.on('data', d => {
                stderr += d.toString();
            });
            const timer = setTimeout(() => {
                proc.kill('SIGKILL');
                reject(new Error('Remotion render timeout (180s).'));
            }, 180000);
            proc.on('error', err => {
                clearTimeout(timer);
                reject(err);
            });
            proc.on('close', code => {
                clearTimeout(timer);
                if (code === 0) resolve();
                else reject(new Error(`Remotion render gagal (${code}): ${stderr.slice(-400)}`));
            });
        });

        const hasAudio = Boolean(audioPath && fs.existsSync(audioPath));
        if (!hasAudio) {
            const silentBuf = fs.readFileSync(silentPath);
            if (!silentBuf.length) throw new Error('Output Remotion MP4 kosong.');
            return silentBuf;
        }

        const fadeOutStart = Math.max(0, duration - 1.0).toFixed(2);
        await runFfmpeg(ffmpegBin, [
            '-y', '-hide_banner', '-loglevel', 'error',
            '-i', silentPath,
            '-i', audioPath,
            '-t', String(duration),
            '-c:v', 'copy',
            '-af', `afade=t=in:st=0:d=0.25,afade=t=out:st=${fadeOutStart}:d=1.0`,
            '-c:a', 'aac',
            '-b:a', '128k',
            '-ar', '44100',
            '-ac', '2',
            '-movflags', '+faststart',
            '-shortest',
            finalPath
        ]);

        const finalBuf = fs.readFileSync(finalPath);
        if (!finalBuf.length) throw new Error('Output video MP4 kosong.');
        return finalBuf;
    } finally {
        cleanupTemp(outDir);
    }
}

/**
 * Full end-to-end pipeline: audio clip -> audio-grounded lyric alignment -> code-ification -> Remotion MP4 render.
 */
async function generateLyricsDevVideo(options) {
    const {
        mode = 'auto',
        query = '',
        inputBuffer = null,
        inputExt = 'mp3',
        inputMime = 'audio/mpeg',
        startSec = 0,
        endSec = null,
        themeKey = 'dark',
        manualLyrics = [],
        senderId = 'system',
        engine = 'remotion'
    } = options || {};

    const resolvedTheme = resolveTheme(themeKey);
    const clip = await prepareAudioClip({ mode, query, inputBuffer, inputExt, startSec, endSec });

    try {
        let lyricsSource = 'manual';
        let rawTimeline = [];
        let refData = null;

        if (query) {
            try {
                refData = await fetchReferenceLyrics(query);
                if (refData) {
                    if (!clip.artist && refData.artistName) clip.artist = refData.artistName;
                    if (mode === 'reply' && refData.trackName) clip.title = refData.trackName;
                }
            } catch {
                // Reference lookup optional; audio alignment still works directly
            }
        }

        const hasManual = Array.isArray(manualLyrics) && manualLyrics.length > 0;
        const clipBuffer = fs.readFileSync(clip.audioPath);
        const aligned = await alignLyricsWithAudio(
            clipBuffer,
            mode === 'reply' ? inputMime : 'audio/mpeg',
            clip.duration,
            {
                referenceLyrics: refData?.referenceLyrics || '',
                manualLyrics: hasManual ? manualLyrics : [],
                title: clip.title
            }
        );

        if (aligned?.lines?.length) {
            rawTimeline = aligned.lines;
            lyricsSource = hasManual ? 'manual-aligned' : (aligned.source || 'unorouter-aligned');
        } else if (hasManual) {
            rawTimeline = distributePlainLyrics(manualLyrics, clip.duration);
            lyricsSource = 'manual';
        } else if (refData?.syncedLyrics) {
            const parsedLrc = parseLrc(refData.syncedLyrics);
            const sliced = sliceSyncedLyrics(parsedLrc, clip.startSec, clip.endSec);
            if (sliced.length >= 2) {
                rawTimeline = sliced;
                lyricsSource = 'lrclib-synced';
            }
        }

        if (!rawTimeline.length && query) {
            try {
                const lrclibRes = await fetchSyncedLyrics(query, clip.startSec, clip.endSec);
                if (lrclibRes?.lines?.length) {
                    rawTimeline = lrclibRes.lines;
                    lyricsSource = lrclibRes.source;
                }
            } catch {
                // Handled by missing-lyrics error below
            }
        }

        if (!rawTimeline.length) {
            throw new Error(
                'Lirik tidak ditemukan atau gagal disinkronkan secara otomatis. Coba sertakan lirik manual di baris baru setelah command, misalnya:\n'
                + `,lyricsdev ${query || '00:10 - 00:35'} | ${resolvedTheme.key}\nbaris lirik 1\nbaris lirik 2`
            );
        }

        const codedLines = await codeifyLyrics(rawTimeline, clip.title, resolvedTheme.key, senderId);
        const renderArgs = {
            audioPath: clip.audioPath,
            duration: clip.duration,
            title: clip.title,
            artist: clip.artist,
            themeKey: resolvedTheme.key,
            codedLines
        };

        let mp4Buffer;
        let renderEngine = engine;
        if (engine === 'canvas') {
            mp4Buffer = await renderLyricsDevMp4(renderArgs);
        } else {
            try {
                mp4Buffer = await renderLyricsDevRemotion(renderArgs);
                renderEngine = 'remotion';
            } catch {
                mp4Buffer = await renderLyricsDevMp4(renderArgs);
                renderEngine = 'canvas-fallback';
            }
        }

        return {
            buffer: mp4Buffer,
            title: clip.title,
            artist: clip.artist,
            themeKey: resolvedTheme.key,
            themeLabel: resolvedTheme.label,
            duration: clip.duration,
            lineCount: codedLines.length,
            lyricsSource,
            renderEngine
        };
    } finally {
        cleanupTemp(clip.tempDir);
    }
}

module.exports = {
    VIDEO_W,
    VIDEO_H,
    VIDEO_FPS,
    DEFAULT_DURATION,
    MIN_DURATION,
    MAX_DURATION,
    THEMES,
    resolveTheme,
    parseTimeSec,
    parseTimeRange,
    parseCommandArgs,
    parseLrc,
    sliceSyncedLyrics,
    distributePlainLyrics,
    fetchReferenceLyrics,
    fetchSyncedLyrics,
    getLyricsDevUnoRouterModels,
    parseTranscriptTimeline,
    alignLyricsWithAudio,
    transcribeAudioLyrics,
    prepareAudioClip,
    extractAudioEnvelope,
    fallbackCodeifyLines,
    codeifyLyrics,
    tokenizeJsLine,
    renderLyricsDevMp4,
    renderLyricsDevRemotion,
    generateLyricsDevVideo
};
