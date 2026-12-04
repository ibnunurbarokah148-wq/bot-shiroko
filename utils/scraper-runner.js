// ==========================================
// SCRAPER RUNNER — Timeout, Retry, SSRF Guard & Circuit Breaker
// ==========================================
const axios = require('axios');
const net = require('net');

const hostStates = new Map();
const FAIL_THRESHOLD = 3;
const OPEN_DURATION_MS = 2 * 60 * 1000;

function isPrivateOrLoopbackHost(hostname) {
    const h = String(hostname || '').toLowerCase().trim().replace(/^\[|\]$/g, '');
    if (!h) return true;
    if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true;
    if (net.isIPv4(h)) {
        const parts = h.split('.').map(Number);
        if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
        if (parts[0] === 169 && parts[1] === 254) return true;
        if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
        if (parts[0] === 192 && parts[1] === 168) return true;
    }
    if (net.isIPv6(h)) {
        if (h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80')) return true;
    }
    return false;
}

function assertSafeUrl(rawUrl) {
    let parsed;
    try {
        parsed = new URL(rawUrl);
    } catch {
        throw new Error('URL tidak valid.');
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new Error('Protokol URL harus http atau https.');
    }
    if (isPrivateOrLoopbackHost(parsed.hostname)) {
        throw new Error('Akses ke alamat internal/lokal diblokir (SSRF Guard).');
    }
    return parsed;
}

function getHostState(host) {
    if (!hostStates.has(host)) {
        hostStates.set(host, {
            host,
            failures: 0,
            successes: 0,
            openUntil: 0,
            lastError: null,
            lastOkAt: null,
            lastFailAt: null
        });
    }
    return hostStates.get(host);
}

function recordSuccess(host) {
    const st = getHostState(host);
    st.failures = 0;
    st.openUntil = 0;
    st.successes += 1;
    st.lastOkAt = Date.now();
    st.lastError = null;
}

function formatErrorMessage(err) {
    if (!err) return 'Unknown error';
    if (err.message) return err.message;
    if (Array.isArray(err.errors) && err.errors.length > 0) {
        const subMsgs = err.errors
            .map(sub => sub?.message || sub?.code)
            .filter(Boolean);
        const detail = subMsgs[0] || '';
        if (err.code && detail) return `${err.code}: ${detail}`;
        if (detail) return detail;
    }
    return err.code || err.name || String(err);
}

function recordFailure(host, err) {
    const st = getHostState(host);
    st.failures += 1;
    st.lastFailAt = Date.now();
    st.lastError = formatErrorMessage(err);
    if (st.failures >= FAIL_THRESHOLD) {
        st.openUntil = Date.now() + OPEN_DURATION_MS;
    }
}

function isCircuitOpen(host) {
    const st = hostStates.get(host);
    if (!st || !st.openUntil) return false;
    if (Date.now() >= st.openUntil) {
        st.openUntil = 0;
        st.failures = 0;
        return false;
    }
    return true;
}

/**
 * Menjalankan HTTP request dengan SSRF guard opsional, circuit breaker, dan retry 1x.
 */
async function requestWithGuard(url, options = {}) {
    const {
        method = 'GET',
        timeout = 15000,
        headers = {},
        data = undefined,
        params = undefined,
        responseType = 'json',
        retries = 1,
        checkSsrf = false,
        maxContentLength = 25 * 1024 * 1024,
        maxRedirects = undefined,
        validateStatus = undefined
    } = options;

    const parsed = checkSsrf ? assertSafeUrl(url) : new URL(url);
    const host = parsed.hostname;

    if (isCircuitOpen(host)) {
        const st = getHostState(host);
        const remainSec = Math.max(1, Math.ceil((st.openUntil - Date.now()) / 1000));
        throw new Error(`Layanan ${host} sedang cooldown (${remainSec}d) karena gangguan berulang.`);
    }

    let lastErr = null;
    for (let attempt = 0; attempt <= retries; attempt++) {
        try {
            const res = await axios({
                url,
                method,
                timeout,
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
                    ...headers
                },
                data,
                params,
                responseType,
                maxContentLength,
                maxBodyLength: maxContentLength,
                ...(maxRedirects !== undefined ? { maxRedirects } : {}),
                ...(typeof validateStatus === 'function' ? { validateStatus } : {})
            });
            recordSuccess(host);
            return res;
        } catch (err) {
            lastErr = err;
            const status = err?.response?.status;
            const retryable = !status || status >= 500 || status === 429;
            if (attempt < retries && retryable) {
                await new Promise(r => setTimeout(r, 400 * (attempt + 1)));
                continue;
            }
            if (!err.message) {
                err.message = formatErrorMessage(err);
            }
            recordFailure(host, err);
            throw err;
        }
    }
    throw lastErr;
}

function getHealthReport() {
    const rows = [];
    for (const st of hostStates.values()) {
        const open = isCircuitOpen(st.host);
        rows.push({
            host: st.host,
            state: open ? 'OPEN' : 'CLOSED',
            failures: st.failures,
            successes: st.successes,
            lastError: st.lastError,
            lastOkAt: st.lastOkAt,
            openUntil: open ? st.openUntil : null
        });
    }
    return rows.sort((a, b) => a.host.localeCompare(b.host));
}

function resetHealth() {
    hostStates.clear();
}

module.exports = {
    assertSafeUrl,
    isPrivateOrLoopbackHost,
    requestWithGuard,
    recordSuccess,
    recordFailure,
    isCircuitOpen,
    getHealthReport,
    resetHealth
};
