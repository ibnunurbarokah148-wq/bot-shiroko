// ==========================================
// SERVICE: SKIP LINK & SHORTLINK BYPASS
// Reusable module (ready for WhatsApp Bot & future REST API)
// ==========================================
'use strict';

const axios = require('axios');

const BASE_URL = 'https://sannxyz.my.id/';
const PROCESS_URL = 'https://sannxyz.my.id/process';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const PROVIDER_PATTERNS = [
    { provider: 'sfl', domains: ['sfl.gl', 'sfl.ink', 'sfl.io', 'sfl.xyz'] },
    { provider: 'movelink', domains: ['movelink.id', 'movelink.my.id', 'movelink.site', 'movelink.xyz', 'movelink.co'] },
    { provider: 'safelink', domains: ['safelink.id', 'safelink.my.id', 'safelinku.com', 'safelinkblogger.com'] },
    { provider: 'ouo', domains: ['ouo.io', 'ouo.press'] },
    { provider: 'shrink', domains: ['shrinkme.io', 'shrinkearn.com', 'shrinke.me'] },
    { provider: 'linkvertise', domains: ['linkvertise.com', 'link-to.net', 'link-hub.net', 'link-target.net'] },
    { provider: 'shorte', domains: ['sh.st', 'gestyy.com', 'corneey.com'] },
    { provider: 'adfly', domains: ['adf.ly', 'j.gs', 'q.gs', 'u.bb'] },
    { provider: 'cuty', domains: ['cuty.io', 'cutty.app'] },
    { provider: 'exe', domains: ['exe.io', 'exey.io'] },
    { provider: 'fc', domains: ['fc.lc', 'fc-lc.xyz'] },
    { provider: 'gplinks', domains: ['gplinks.co'] },
    { provider: 'lootlabs', domains: ['loot-link.com', 'lootdest.org', 'loot-links.com'] },
    { provider: 'shorte_st', domains: ['shorte.st'] },
    { provider: 'sub4unlock', domains: ['sub4unlock.com', 'sub4unlock.io', 'sub4unlock.net'] },
    { provider: 'mboost', domains: ['mboost.me'] },
    { provider: 'bitly', domains: ['bit.ly', 'j.mp'] },
    { provider: 'tinyurl', domains: ['tinyurl.com'] }
];

const PRIVATE_HOST_PATTERN = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.0\.0\.0|::1|169\.254\.)/i;

function normalizeUrl(raw) {
    if (typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    return `https://${trimmed}`;
}

function detectProvider(hostname) {
    const host = String(hostname || '').toLowerCase().replace(/^www\./, '');
    if (!host) return { provider: 'unknown', matchedDomain: null };

    for (const entry of PROVIDER_PATTERNS) {
        for (const domain of entry.domains) {
            if (host === domain || host.endsWith(`.${domain}`)) {
                return { provider: entry.provider, matchedDomain: domain };
            }
        }
    }

    const parts = host.split('.');
    const baseName = parts.length > 1 ? parts[0] : host;
    return {
        provider: baseName || 'unknown',
        matchedDomain: host
    };
}

function inspectUrl(rawInput) {
    const normalized = normalizeUrl(rawInput);
    if (!normalized) {
        const err = new Error('Input URL skip link kosong atau tidak valid.');
        err.statusCode = 400;
        throw err;
    }

    let parsed;
    try {
        parsed = new URL(normalized);
    } catch (_) {
        const err = new Error('Format URL tidak valid.');
        err.statusCode = 400;
        throw err;
    }

    const isHttp = parsed.protocol === 'http:' || parsed.protocol === 'https:';
    const hasHost = Boolean(parsed.hostname && parsed.hostname.includes('.'));
    if (!isHttp || !hasHost || PRIVATE_HOST_PATTERN.test(parsed.hostname)) {
        const err = new Error('Format URL tidak valid atau tidak diizinkan.');
        err.statusCode = 400;
        throw err;
    }

    const hostname = parsed.hostname.toLowerCase();
    const { provider, matchedDomain } = detectProvider(hostname);
    const slug = parsed.pathname.replace(/^\/+|\/+$/g, '') || null;

    return {
        href: parsed.href,
        provider,
        hostname,
        matched_domain: matchedDomain,
        slug
    };
}

function extractCookieHeader(setCookieHeader) {
    if (!setCookieHeader) return '';
    const list = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
    const cookies = [];
    for (const entry of list) {
        const pair = String(entry || '').split(';')[0].trim();
        if (pair && pair.includes('=')) {
            cookies.push(pair);
        }
    }
    return cookies.join('; ');
}

function mergeCookieStrings(...sources) {
    const map = new Map();
    for (const src of sources) {
        if (!src || typeof src !== 'string') continue;
        const parts = src.split(';');
        for (const part of parts) {
            const trimmed = part.trim();
            const idx = trimmed.indexOf('=');
            if (idx > 0) {
                const name = trimmed.slice(0, idx).trim();
                const val = trimmed.slice(idx + 1).trim();
                map.set(name, val);
            }
        }
    }
    return Array.from(map.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
}

function extractCsrfFromHtml(html) {
    if (!html || typeof html !== 'string') {
        return { name: 'csrf_test_name', hash: '' };
    }
    const inputMatch =
        html.match(/<input[^>]*name=["']([^"']*csrf[^"']*)["'][^>]*value=["']([^"']*)["'][^>]*>/i) ||
        html.match(/<input[^>]*value=["']([^"']*)["'][^>]*name=["']([^"']*csrf[^"']*)["'][^>]*>/i);

    if (inputMatch) {
        if (/value=/i.test(inputMatch[0].split('name=')[0])) {
            return { name: inputMatch[2] || 'csrf_test_name', hash: inputMatch[1] || '' };
        }
        return { name: inputMatch[1] || 'csrf_test_name', hash: inputMatch[2] || '' };
    }

    const fallbackHash = html.match(/name=["']csrf_test_name["'][^>]*value=["']([a-f0-9]+)["']/i);
    return {
        name: 'csrf_test_name',
        hash: fallbackHash ? fallbackHash[1] : ''
    };
}

function stripTags(str) {
    if (!str || typeof str !== 'string') return '';
    return str
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#039;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/\s+/g, ' ')
        .trim();
}

function extractUrlsFromText(text) {
    if (!text || typeof text !== 'string') return [];
    const matches = text.match(/https?:\/\/[^\s"'<>\\)]+/gi) || [];
    const unique = [];
    const seen = new Set();
    for (const raw of matches) {
        const cleaned = raw.replace(/[.,;]+$/, '');
        if (!cleaned.includes('sannxyz.my.id') && !cleaned.includes('sfl.gl') && !seen.has(cleaned)) {
            seen.add(cleaned);
            unique.push(cleaned);
        }
    }
    return unique;
}

function extractSkipLinkFromResponse(payload) {
    let url = null;
    let message = null;
    let serverOk = null;

    if (payload && typeof payload === 'object') {
        if (typeof payload.ok === 'boolean') serverOk = payload.ok;
        if (typeof payload.message === 'string') message = payload.message.trim();

        const directKeys = ['skip_link', 'skiplink', 'url', 'target', 'destination', 'link', 'result'];
        for (const key of directKeys) {
            const val = payload[key];
            if (typeof val === 'string' && /^https?:\/\//i.test(val) && !val.includes('sfl.gl')) {
                url = val.trim();
                break;
            }
        }

        if (typeof payload.html === 'string' && payload.html.length > 0) {
            const hrefMatch = payload.html.match(/href=["'](https?:\/\/[^"']+)["']/i);
            const dataUrlMatch = payload.html.match(/data-(?:url|link|href|target)=["'](https?:\/\/[^"']+)["']/i);
            const textUrls = extractUrlsFromText(payload.html);

            if (!url) {
                if (dataUrlMatch && !dataUrlMatch[1].includes('sfl.gl')) {
                    url = dataUrlMatch[1].trim();
                } else if (hrefMatch && !hrefMatch[1].includes('sfl.gl') && !hrefMatch[1].includes('sannxyz.my.id')) {
                    url = hrefMatch[1].trim();
                } else if (textUrls.length > 0) {
                    url = textUrls[0];
                }
            }

            if (!message) {
                const plain = stripTags(payload.html);
                if (plain) message = plain;
            }
        }

        if (!url) {
            const foundUrls = extractUrlsFromText(JSON.stringify(payload));
            if (foundUrls.length > 0) url = foundUrls[0];
        }
    } else if (typeof payload === 'string') {
        const hrefMatch = payload.match(/href=["'](https?:\/\/[^"']+)["']/i);
        const textUrls = extractUrlsFromText(payload);
        if (hrefMatch && !hrefMatch[1].includes('sfl.gl') && !hrefMatch[1].includes('sannxyz.my.id')) {
            url = hrefMatch[1].trim();
        } else if (textUrls.length > 0) {
            url = textUrls[0];
        }
        const plain = stripTags(payload);
        if (plain) message = plain;
    }

    return {
        url,
        message: message || null,
        serverOk
    };
}

async function bypassViaSannxyz(targetUrl) {
    const commonHeaders = {
        'User-Agent': UA,
        'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7'
    };

    const pageRes = await axios.get(BASE_URL, {
        headers: {
            ...commonHeaders,
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
        },
        timeout: 20000,
        validateStatus: () => true
    });

    if (pageRes.status < 200 || pageRes.status >= 400) {
        const err = new Error(`Gagal memuat layanan bypass (HTTP ${pageRes.status})`);
        err.statusCode = pageRes.status;
        throw err;
    }

    const pageCookies = extractCookieHeader(pageRes.headers['set-cookie']);
    const csrf = extractCsrfFromHtml(String(pageRes.data || ''));

    if (!csrf.hash) {
        const err = new Error('Token sesi bypass tidak ditemukan.');
        err.statusCode = 502;
        throw err;
    }

    const params = new URLSearchParams();
    params.append(csrf.name, csrf.hash);
    params.append('url', targetUrl);

    const postRes = await axios.post(PROCESS_URL, params.toString(), {
        headers: {
            ...commonHeaders,
            Accept: 'application/json, text/plain, */*',
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'X-Requested-With': 'XMLHttpRequest',
            Origin: 'https://sannxyz.my.id',
            Referer: BASE_URL,
            ...(pageCookies ? { Cookie: mergeCookieStrings(pageCookies) } : {})
        },
        timeout: 40000,
        validateStatus: () => true
    });

    let parsedData = postRes.data;
    if (typeof postRes.data === 'string') {
        try {
            parsedData = JSON.parse(postRes.data);
        } catch (_) {}
    }

    const extracted = extractSkipLinkFromResponse(parsedData);

    if (postRes.status >= 400 || extracted.serverOk === false) {
        const err = new Error(extracted.message || `Permintaan bypass gagal (HTTP ${postRes.status})`);
        err.statusCode = postRes.status >= 400 ? postRes.status : 400;
        throw err;
    }

    if (!extracted.url) {
        const err = new Error('Link tujuan tidak ditemukan pada respons bypass.');
        err.statusCode = 404;
        throw err;
    }

    return {
        status: postRes.status || 200,
        url: extracted.url,
        message: extracted.message
    };
}

async function followDirectRedirects(targetUrl) {
    let current = targetUrl;
    const chain = [targetUrl];

    for (let i = 0; i < 8; i++) {
        const parsed = new URL(current);
        if (PRIVATE_HOST_PATTERN.test(parsed.hostname)) {
            throw new Error('Redirect menuju host internal diblokir.');
        }
        const directParam = parsed.searchParams.get('url') || parsed.searchParams.get('u') || parsed.searchParams.get('dest') || parsed.searchParams.get('target');
        if (directParam && /^https?:\/\//i.test(directParam)) {
            const nextParsed = new URL(directParam);
            if (!PRIVATE_HOST_PATTERN.test(nextParsed.hostname)) {
                current = nextParsed.href;
                chain.push(current);
                continue;
            }
        }
        const res = await axios.get(current, {
            headers: { 'User-Agent': UA },
            maxRedirects: 0,
            validateStatus: s => s >= 200 && s < 400,
            responseType: 'text',
            timeout: 10000
        });
        const loc = res.headers?.location;
        if (!loc) break;
        const resolved = new URL(loc, current);
        if (PRIVATE_HOST_PATTERN.test(resolved.hostname)) break;
        current = resolved.href;
        chain.push(current);
    }

    return {
        destination: current,
        hops: chain.length - 1,
        chain
    };
}

async function bypassSkipLink(rawInput) {
    const info = inspectUrl(rawInput);
    const targetUrl = info.href;
    let primaryErr = null;

    try {
        const res = await bypassViaSannxyz(targetUrl);
        return {
            status: res.status || 200,
            method: 'skiplink',
            original: targetUrl,
            destination: res.url,
            hops: 1,
            message: res.message || null,
            provider_info: {
                provider: info.provider,
                hostname: info.hostname,
                matched_domain: info.matched_domain,
                slug: info.slug
            }
        };
    } catch (err) {
        primaryErr = err;
    }

    // Fallback: ikuti HTTP redirect langsung untuk shortlink standar (bit.ly, tinyurl, s.id, t.co, dll.)
    try {
        const redir = await followDirectRedirects(targetUrl);
        if (redir.hops > 0 && redir.destination !== targetUrl) {
            return {
                status: 200,
                method: 'redirect',
                original: targetUrl,
                destination: redir.destination,
                hops: redir.hops,
                chain: redir.chain,
                message: null,
                provider_info: {
                    provider: info.provider,
                    hostname: info.hostname,
                    matched_domain: info.matched_domain,
                    slug: info.slug
                }
            };
        }
    } catch (_) {}

    throw primaryErr || new Error('Gagal membuka link tujuan.');
}

module.exports = {
    bypassSkipLink,
    inspectUrl,
    detectProvider
};
