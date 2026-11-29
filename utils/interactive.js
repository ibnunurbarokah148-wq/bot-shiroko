// ==========================================
// INTERACTIVE MESSAGE HELPER (zqbaileys_helper + Safe Plain-Text Fallback)
// ==========================================
let zqHelper = null;
try {
    zqHelper = require('zqbaileys_helper');
} catch (err) {
    console.warn('[INTERACTIVE] zqbaileys_helper tidak dapat dimuat, fallback ke teks biasa:', err.message);
}

function isInteractiveEnabled() {
    return String(process.env.INTERACTIVE_BUTTONS || '').trim().toLowerCase() === 'true' && Boolean(zqHelper);
}

function normalizeButtons(buttons = []) {
    return (Array.isArray(buttons) ? buttons : []).slice(0, 10).map((btn, idx) => {
        if (!btn || typeof btn !== 'object') return null;
        if (btn.name && btn.buttonParamsJson) return btn;
        if (btn.url) {
            return {
                name: 'cta_url',
                buttonParamsJson: JSON.stringify({
                    display_text: String(btn.text || btn.label || 'Buka Tautan').slice(0, 40),
                    url: String(btn.url),
                    merchant_url: String(btn.url)
                })
            };
        }
        if (btn.copy) {
            return {
                name: 'cta_copy',
                buttonParamsJson: JSON.stringify({
                    display_text: String(btn.text || btn.label || 'Salin').slice(0, 40),
                    id: String(btn.id || `copy_${idx}`),
                    copy_code: String(btn.copy)
                })
            };
        }
        return {
            id: String(btn.id || `btn_${idx + 1}`),
            text: String(btn.text || btn.label || btn.id || `Opsi ${idx + 1}`).slice(0, 40)
        };
    }).filter(Boolean);
}

function buildFallbackText({ title, text, footer, buttons = [], sections = [], fallbackText }) {
    if (fallbackText) return String(fallbackText);
    const lines = [];
    if (title) lines.push(`*${title}*`, '');
    if (text) lines.push(String(text));

    if (Array.isArray(sections) && sections.length) {
        lines.push('');
        for (const sec of sections) {
            if (sec?.title) lines.push(`*${sec.title}*`);
            for (const row of (sec?.rows || [])) {
                const cmd = row.id ? `\`${row.id}\`` : '';
                lines.push(`• ${row.title || row.id}${cmd ? ` (${cmd})` : ''}${row.description ? ` — ${row.description}` : ''}`);
            }
        }
    } else if (Array.isArray(buttons) && buttons.length) {
        lines.push('');
        for (const btn of buttons) {
            if (btn.url) lines.push(`• ${btn.text || 'Link'}: ${btn.url}`);
            else if (btn.copy) lines.push(`• ${btn.text || 'Salin'}: \`${btn.copy}\``);
            else if (btn.id) lines.push(`• ${btn.text || btn.id}: \`${btn.id}\``);
        }
    }

    if (footer) lines.push('', `_${footer}_`);
    return lines.join('\n').trim();
}

/**
 * Mengirim pesan dengan quick-reply / CTA buttons menggunakan zqbaileys_helper,
 * otomatis jatuh ke pesan teks biasa jika gagal atau dimatikan via env.
 */
async function sendButtonsSafe(sock, jid, options = {}) {
    const { title, text = '', footer = '', buttons = [], quoted = null, fallbackText } = options;
    const normalized = normalizeButtons(buttons);
    const plainFallback = buildFallbackText({ title, text, footer, buttons, fallbackText });

    if (!isInteractiveEnabled() || !sock || typeof sock.relayMessage !== 'function' || !normalized.length) {
        return sock.sendMessage(jid, { text: plainFallback }, quoted ? { quoted } : {});
    }

    const safeRelayOpts = (quoted && quoted.key && quoted.message) ? { quoted } : {};
    try {
        return await zqHelper.sendButtons(sock, jid, {
            title: title || undefined,
            text: String(text || 'Pilih opsi:'),
            footer: footer || undefined,
            buttons: normalized
        }, safeRelayOpts);
    } catch (err) {
        console.warn('[INTERACTIVE] sendButtons fallback ke teks:', err.message);
        return sock.sendMessage(jid, { text: plainFallback }, quoted ? { quoted } : {});
    }
}

/**
 * Mengirim pesan dengan single_select list menggunakan zqbaileys_helper,
 * otomatis jatuh ke pesan teks biasa jika gagal atau dimatikan via env.
 */
async function sendListSafe(sock, jid, options = {}) {
    const {
        title,
        text = '',
        footer = '',
        buttonText = 'Pilih Menu',
        sections = [],
        extraButtons = [],
        quoted = null,
        fallbackText
    } = options;
    const plainFallback = buildFallbackText({ title, text, footer, buttons: extraButtons, sections, fallbackText });

    if (!isInteractiveEnabled() || !sock || typeof sock.relayMessage !== 'function' || !sections.length) {
        return sock.sendMessage(jid, { text: plainFallback }, quoted ? { quoted } : {});
    }

    try {
        const interactiveButtons = [
            {
                name: 'single_select',
                buttonParamsJson: JSON.stringify({
                    title: String(buttonText).slice(0, 24),
                    sections
                })
            },
            ...normalizeButtons(extraButtons).map(b => b.name ? b : {
                name: 'quick_reply',
                buttonParamsJson: JSON.stringify({ display_text: b.text, id: b.id })
            })
        ];

        const safeRelayOpts = (quoted && quoted.key && quoted.message) ? { quoted } : {};
        return await zqHelper.sendInteractiveMessage(sock, jid, {
            title: title || undefined,
            text: String(text || 'Pilih kategori:'),
            footer: footer || undefined,
            interactiveButtons
        }, safeRelayOpts);
    } catch (err) {
        console.warn('[INTERACTIVE] sendListSafe fallback ke teks:', err.message);
        return sock.sendMessage(jid, { text: plainFallback }, quoted ? { quoted } : {});
    }
}

/**
 * Mengekstrak ID command dari berbagai tipe balasan tombol WhatsApp Baileys.
 */
function extractButtonCommand(normalizedMessage) {
    if (!normalizedMessage || typeof normalizedMessage !== 'object') return '';

    const btnReply = normalizedMessage.buttonsResponseMessage;
    if (btnReply?.selectedButtonId) return String(btnReply.selectedButtonId).trim();

    const listReply = normalizedMessage.listResponseMessage;
    if (listReply?.singleSelectReply?.selectedRowId) {
        return String(listReply.singleSelectReply.selectedRowId).trim();
    }

    const templateReply = normalizedMessage.templateButtonReplyMessage;
    if (templateReply?.selectedId) return String(templateReply.selectedId).trim();

    const interactive = normalizedMessage.interactiveResponseMessage?.nativeFlowResponseMessage;
    if (interactive?.paramsJson) {
        try {
            const parsed = JSON.parse(interactive.paramsJson);
            if (parsed?.id) return String(parsed.id).trim();
            if (parsed?.selectedRowId) return String(parsed.selectedRowId).trim();
        } catch {}
    }

    return '';
}

module.exports = {
    isInteractiveEnabled,
    sendButtonsSafe,
    sendListSafe,
    extractButtonCommand,
    buildFallbackText
};
