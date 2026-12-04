// ==========================================
// ERROR HANDLER — Log Detail ke Terminal, Pesan Bersih ke User
// ==========================================

const TECHNICAL_ERROR_PATTERNS = [
    /\bE(?:ACCES|ADDRINUSE|AI_AGAIN|CONNABORTED|CONNREFUSED|CONNRESET|HOSTUNREACH|NETUNREACH|NOENT|NOSPC|NOTFOUND|PERM|PIPE|TIMEDOUT|PROTO)\b/i,
    /\bERR_[A-Z0-9_]+\b/,
    /\bSQLITE_[A-Z_]+\b/,
    /\bHTTP\s*\d{3}\b/i,
    /\bstatus\s*(?:code)?\s*[=:]?\s*\d{3}\b/i,
    /\brequest\s+failed\b/i,
    /\btimeout\s+of\s+\d+\s*ms\b/i,
    /\b(?:socket hang up|network error|tls|ssl|certificate|dns|getaddrinfo)\b/i,
    /\b(?:TypeError|ReferenceError|SyntaxError|RangeError|AggregateError|AxiosError|AbortError|TimeoutError)\b/,
    /\b(?:Cannot read propert|is not a function|is not defined|Unexpected token|JSON|undefined|null)\b/i,
    /\b(?:ffmpeg|ffprobe|yt-dlp|stderr|stdout|axios|puppeteer|playwright|sharp|canvas|baileys|cheerio|pdfkit)\b/i,
    /\b(?:request id:|upstream|provider|tokenmurah|unorouter|openrouter|cloudflare|groq|rate limit|cooldown)\b/i,
    /\bat\s+[^\n]+\([^)]+:\d+:\d+\)/,
    /(?:\/home\/|\/usr\/|\/tmp\/|\/var\/|[A-Z]:\\)/
];

function isSafeUserErrorMessage(message) {
    if (typeof message !== 'string') return false;
    const clean = message.trim();
    if (!clean || clean.length > 180 || clean.includes('\n')) return false;
    return !TECHNICAL_ERROR_PATTERNS.some(re => re.test(clean));
}

function logError(tag, err) {
    const prefix = tag ? `[${tag}]` : '[ERROR]';
    if (err instanceof Error) {
        console.error(`${prefix} ${err.message || err.code || err.name}`);
        if (err.stack) console.error(err.stack);
    } else {
        console.error(prefix, err);
    }
}

/**
 * Catat detail error ke terminal log dan kembalikan pesan bersih untuk user
 * tanpa kode error, HTTP status, stack trace, atau detail teknis.
 *
 * @param {string} tag Label konteks untuk log terminal (mis. 'ANIME', 'TOOLS')
 * @param {unknown} err Objek error yang tertangkap
 * @param {string} fallbackMessage Pesan ramah default yang ditampilkan ke user
 * @param {{ allowSafeMessage?: boolean, prefix?: string }} [options]
 * @returns {string}
 */
function handleUserError(
    tag,
    err,
    fallbackMessage = '❌ Nn... Terjadi kesalahan saat memproses permintaan. Silakan coba lagi nanti.',
    options = {}
) {
    logError(tag, err);
    const { allowSafeMessage = false, prefix = '❌ ' } = options;
    if (allowSafeMessage) {
        const rawMsg = typeof err === 'string' ? err : err?.message;
        if (isSafeUserErrorMessage(rawMsg)) {
            const trimmed = rawMsg.trim();
            return trimmed.startsWith('❌') || trimmed.startsWith('Nn...')
                ? trimmed
                : `${prefix}${trimmed}`;
        }
    }
    return fallbackMessage;
}

module.exports = {
    isSafeUserErrorMessage,
    logError,
    handleUserError
};
