// ==========================================
// PROVIDER: UNOROUTER IMAGE — Text2Img & Img2Img (Multimodal + Diffusion)
// ==========================================
const axios = require('axios');

const BASE_URL = String(process.env.UNOROUTER_BASE_URL || 'https://api.unorouter.com/v1').replace(/\/$/, '');
const CACHE_TTL_MS = 5 * 60 * 1000;
let cachedModels = { expiresAt: 0, list: [] };

const CURATED_FALLBACK = [
    { id: 'flux.1-schnell:free', category: 'free', tier: 'free', cost: 1, label: 'Flux.1 Schnell (Free)' },
    { id: 'nova-anime-xl:free', category: 'anime', tier: 'free', cost: 1, label: 'Nova Anime XL (Free)' },
    { id: 'flat-2d-animerge:free', category: 'anime', tier: 'free', cost: 1, label: 'Flat 2D Animerge (Free)' },
    { id: 'anything-v5:free', category: 'anime', tier: 'free', cost: 1, label: 'Anything V5 (Free)' },
    { id: 'amponyxl:free', category: 'anime', tier: 'free', cost: 1, label: 'Ampony XL (Free)' },
    { id: 'wai-cute-pony:free', category: 'anime', tier: 'free', cost: 1, label: 'WAI Cute Pony (Free)' },
    { id: 'juggernaut-xl:free', category: 'real', tier: 'free', cost: 1, label: 'Juggernaut XL (Free)' },
    { id: 'dreamshaper-8-lcm:free', category: 'free', tier: 'free', cost: 1, label: 'Dreamshaper 8 LCM (Free)' },
    { id: 'rev-animated:free', category: 'anime', tier: 'free', cost: 1, label: 'Rev Animated (Free)' },
    { id: 'gemini-3.1-flash-image', category: 'pro', tier: 'pro', cost: 3, multimodal: true, label: 'Gemini 3.1 Flash Image (Pro)' },
    { id: 'gpt-4o-image', category: 'pro', tier: 'pro', cost: 3, multimodal: true, label: 'GPT-4o Image (Pro)' },
    { id: 'flux.2-pro', category: 'pro', tier: 'pro', cost: 3, label: 'Flux.2 Pro' },
    { id: 'flux.2-max', category: 'pro', tier: 'pro', cost: 3, label: 'Flux.2 Max' },
    { id: 'flux.2-dev', category: 'pro', tier: 'pro', cost: 2, label: 'Flux.2 Dev' },
    { id: 'hassaku-xl-illustrious', category: 'anime', tier: 'pro', cost: 2, label: 'Hassaku XL Illustrious' },
    { id: 'epicrealism', category: 'real', tier: 'pro', cost: 2, label: 'EpicRealism' }
];

const IMAGE_MODEL_PATTERN = /(image|flux|sdxl|stable-diffusion|illustrious|pony|anime|dreamshaper|realism|absolutereality|rev-animated|deliberate|albedobase|majicmix|anything|hassaku|fustercluck|icbinp|quiet-goodnight)/i;

function getApiKeys() {
    return String(process.env.UNOROUTER_API_KEY || '').split(',').map(k => k.trim()).filter(Boolean);
}

function isConfigured() {
    return getApiKeys().length > 0;
}

function getRandomKey() {
    const keys = getApiKeys();
    if (!keys.length) throw new Error('UNOROUTER_API_KEY belum dikonfigurasi di .env.');
    return keys[Math.floor(Math.random() * keys.length)];
}

function classifyModel(id) {
    const lower = String(id || '').toLowerCase();
    const isFree = lower.includes(':free');
    const multimodal = /(gpt-4o-image|gemini-.*image)/i.test(lower);
    let category = isFree ? 'free' : 'pro';
    if (/(anime|pony|illustrious|animerge|anything|rev-animated|hassaku|wai-)/i.test(lower)) category = 'anime';
    else if (/(real|juggernaut|epicrealism|absolutereality|icbinp|majicmix)/i.test(lower)) category = 'real';
    return {
        id,
        category,
        tier: isFree ? 'free' : 'pro',
        cost: isFree ? 1 : multimodal ? 3 : 2,
        multimodal,
        label: id
    };
}

async function fetchImageModels({ forceRefresh = false } = {}) {
    if (!forceRefresh && cachedModels.expiresAt > Date.now() && cachedModels.list.length) {
        return cachedModels.list;
    }
    if (!isConfigured()) return CURATED_FALLBACK;

    try {
        const res = await axios.get(`${BASE_URL}/models`, {
            headers: { Authorization: `Bearer ${getRandomKey()}` },
            timeout: 15000
        });
        const rows = Array.isArray(res.data?.data) ? res.data.data : [];
        const discovered = rows
            .map(m => String(m?.id || m?.name || '').trim())
            .filter(id => id && IMAGE_MODEL_PATTERN.test(id))
            .map(classifyModel);

        if (discovered.length) {
            const byId = new Map(discovered.map(m => [m.id, m]));
            for (const fb of CURATED_FALLBACK) {
                if (!byId.has(fb.id)) byId.set(fb.id, fb);
            }
            const merged = [...byId.values()];
            cachedModels = { expiresAt: Date.now() + CACHE_TTL_MS, list: merged };
            return merged;
        }
    } catch {}

    cachedModels = { expiresAt: Date.now() + 60000, list: CURATED_FALLBACK };
    return CURATED_FALLBACK;
}

async function resolveImagePayloadToBuffer(data) {
    // 1. Standard OpenAI /images/generations format
    const item = data?.data?.[0] || data?.images?.[0];
    if (item?.b64_json) {
        return { buffer: Buffer.from(item.b64_json, 'base64'), mime: 'image/png' };
    }
    const directUrl = item?.url || data?.url || data?.image_url || data?.image;
    if (typeof directUrl === 'string') {
        if (directUrl.startsWith('data:image/')) {
            const m = directUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
            if (m) return { buffer: Buffer.from(m[2], 'base64'), mime: m[1] };
        }
        if (/^https?:\/\//i.test(directUrl)) {
            const imgRes = await axios.get(directUrl, { responseType: 'arraybuffer', timeout: 30000 });
            return { buffer: Buffer.from(imgRes.data), mime: imgRes.headers['content-type'] || 'image/png' };
        }
    }

    // 2. Multimodal chat/completions response (data URI or markdown image URL in choices[0].message)
    const msg = data?.choices?.[0]?.message;
    if (msg) {
        if (Array.isArray(msg.images) && msg.images[0]?.image_url?.url) {
            return resolveImagePayloadToBuffer({ url: msg.images[0].image_url.url });
        }
        const contentStr = typeof msg.content === 'string'
            ? msg.content
            : Array.isArray(msg.content)
                ? msg.content.map(c => c?.image_url?.url || c?.text || '').join('\n')
                : '';
        const b64Match = contentStr.match(/data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)/);
        if (b64Match) return { buffer: Buffer.from(b64Match[2], 'base64'), mime: b64Match[1] };

        const mdUrl = contentStr.match(/!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/i) || contentStr.match(/(https?:\/\/[^\s)]+\.(?:png|jpe?g|webp)(?:\?[^\s)]*)?)/i);
        if (mdUrl?.[1]) return resolveImagePayloadToBuffer({ url: mdUrl[1] });
    }

    throw new Error('Respons UnoRouter tidak mengandung gambar yang valid.');
}

async function generateImage({ prompt, model = null, size = '1024x1024' }) {
    const modelId = model || process.env.UNOROUTER_IMAGE_DEFAULT_MODEL || 'gemini-3.1-flash-image';
    const headers = { Authorization: `Bearer ${getRandomKey()}`, 'Content-Type': 'application/json' };
    const timeout = Number(process.env.UNOROUTER_TIMEOUT || 120000);
    const isMultimodal = /(gpt-4o-image|gemini-.*image|gemini-nano-banana)/i.test(modelId);

    if (!isMultimodal) {
        try {
            const res = await axios.post(`${BASE_URL}/images/generations`, {
                model: modelId,
                prompt,
                n: 1,
                size,
                response_format: 'b64_json'
            }, { headers, timeout });
            const resolved = await resolveImagePayloadToBuffer(res.data);
            return { ...resolved, model: modelId, provider: 'unorouter' };
        } catch (err) {
            // Sebagian gateway menyalurkan model tertentu lewat /chat/completions
            if (err.response?.status && err.response.status < 500 && err.response.status !== 404 && err.response.status !== 400) {
                throw new Error(`UnoRouter Image (${modelId}): ${err.response?.data?.error?.message || err.message}`);
            }
        }
    }

    const chatRes = await axios.post(`${BASE_URL}/chat/completions`, {
        model: modelId,
        messages: [{ role: 'user', content: `Generate an image: ${prompt}` }]
    }, { headers, timeout });
    const resolved = await resolveImagePayloadToBuffer(chatRes.data);
    return { ...resolved, model: modelId, provider: 'unorouter' };
}

async function editImage({ imageBuffer, imageMimeType = 'image/jpeg', prompt, model = null }) {
    const modelId = model || 'gemini-3.1-flash-image';
    const headers = { Authorization: `Bearer ${getRandomKey()}`, 'Content-Type': 'application/json' };
    const timeout = Number(process.env.UNOROUTER_TIMEOUT || 120000);
    const dataUri = `data:${imageMimeType || 'image/jpeg'};base64,${imageBuffer.toString('base64')}`;

    const res = await axios.post(`${BASE_URL}/chat/completions`, {
        model: modelId,
        messages: [{
            role: 'user',
            content: [
                { type: 'text', text: prompt },
                { type: 'image_url', image_url: { url: dataUri } }
            ]
        }]
    }, { headers, timeout });

    const resolved = await resolveImagePayloadToBuffer(res.data);
    return { ...resolved, model: modelId, provider: 'unorouter' };
}

module.exports = {
    BASE_URL,
    CURATED_FALLBACK,
    isConfigured,
    fetchImageModels,
    generateImage,
    editImage,
    resolveImagePayloadToBuffer
};
