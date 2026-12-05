// ==========================================
// PROVIDER: TOKENMURAH.NET IMAGE — OpenAI-Compatible Image Gateway
// ==========================================
const axios = require('axios');
const FormData = require('form-data');
const { resolveImagePayloadToBuffer } = require('./unorouter-image');

const CACHE_TTL_MS = 5 * 60 * 1000;
let cachedModels = { expiresAt: 0, list: [] };

const CHEAP_MODEL_PATTERN = /^(gemini-3\.1-flash-image|gemini-3-pro-image-preview|gpt-image-1\.5|gpt-image-2|gpt-image-2\.5|gpt-image-2\.5-flare|gpt-image-2\.5-sunburst|gpt-image-2\.6-flare|gpt-image-2\.6-sunburst)$/i;
const REGULAR_MODEL_PATTERN = /^(gpt-image-2-performance|seedream-5\.5|seedream-5\.5-uncensored)$/i;

function getBaseUrl() {
    return String(process.env.TOKENMURAH_BASE_URL || 'https://tokenmurah.net/v1').replace(/\/$/, '');
}

function parseKeyList(raw) {
    return String(raw || '').split(',').map(k => k.trim()).filter(Boolean);
}

function getCheapApiKeys() {
    return parseKeyList(process.env.TOKENMURAH_CHEAP_API_KEY);
}

function getRegularApiKeys() {
    return parseKeyList(process.env.TOKENMURAH_API_KEY);
}

function resolveKeyTier(modelId = '', explicitTier = null) {
    if (explicitTier === 'cheap' || explicitTier === 'regular' || explicitTier === 'performance') {
        return explicitTier === 'performance' ? 'regular' : explicitTier;
    }
    const id = String(modelId || '').trim();
    if (REGULAR_MODEL_PATTERN.test(id)) return 'regular';
    if (CHEAP_MODEL_PATTERN.test(id)) return 'cheap';
    return 'any';
}

function getApiKeys(tier = 'any') {
    const cheapKeys = getCheapApiKeys();
    const regularKeys = getRegularApiKeys();
    if (tier === 'cheap') return cheapKeys.length ? cheapKeys : regularKeys;
    if (tier === 'regular' || tier === 'performance') return regularKeys.length ? regularKeys : cheapKeys;
    return cheapKeys.length ? [...cheapKeys, ...regularKeys] : regularKeys;
}

function isConfigured(tier = 'any') {
    if (tier === 'cheap') return getCheapApiKeys().length > 0;
    if (tier === 'regular' || tier === 'performance') return getRegularApiKeys().length > 0;
    return getCheapApiKeys().length > 0 || getRegularApiKeys().length > 0;
}

function getRandomKey(tier = 'any') {
    const keys = getApiKeys(tier);
    if (!keys.length) throw new Error('TOKENMURAH_API_KEY / TOKENMURAH_CHEAP_API_KEY belum dikonfigurasi di .env.');
    return keys[Math.floor(Math.random() * keys.length)];
}

async function fetchImageModels({ forceRefresh = false } = {}) {
    if (!isConfigured()) return [];
    if (!forceRefresh && cachedModels.expiresAt > Date.now() && cachedModels.list.length) {
        return cachedModels.list;
    }

    const defaultModel = process.env.TOKENMURAH_IMAGE_MODEL || 'gemini-3.1-flash-image';
    const tiersToQuery = [];
    if (getCheapApiKeys().length) tiersToQuery.push('cheap');
    if (getRegularApiKeys().length) tiersToQuery.push('regular');

    const byId = new Map();
    for (const tier of tiersToQuery) {
        try {
            const res = await axios.get(`${getBaseUrl()}/models`, {
                headers: { Authorization: `Bearer ${getRandomKey(tier)}` },
                timeout: 15000
            });
            const rows = Array.isArray(res.data?.data) ? res.data.data : [];
            for (const m of rows) {
                const id = String(m?.id || m?.name || '').trim();
                if (!/(dall-e|gpt-image|flux|imagen|image|sdxl|stable|banana|ideogram|seedream)/i.test(id)) continue;
                const priceIdr = Number(m?.pricing?.per_request_idr || 0);
                if (!byId.has(id)) {
                    byId.set(id, {
                        id,
                        label: m?.display_name || id,
                        provider: 'tokenmurah',
                        keyTier: m?.key_tier || tier,
                        priceIdr,
                        category: 'pro',
                        tier: tier === 'cheap' ? 'free' : 'pro',
                        cost: priceIdr > 0 ? Math.max(2, Math.ceil(priceIdr / 50)) : 3
                    });
                }
            }
        } catch {}
    }

    if (byId.size) {
        const merged = [...byId.values()];
        cachedModels = { expiresAt: Date.now() + CACHE_TTL_MS, list: merged };
        return merged;
    }

    const fallback = [{ id: defaultModel, label: defaultModel, provider: 'tokenmurah', category: 'pro', tier: 'pro', cost: 3 }];
    cachedModels = { expiresAt: Date.now() + 60000, list: fallback };
    return fallback;
}

async function generateImage({ prompt, model = null, size = '1024x1024', keyTier = null }) {
    const modelId = model || process.env.TOKENMURAH_IMAGE_MODEL || 'gemini-3.1-flash-image';
    const resolvedTier = resolveKeyTier(modelId, keyTier);
    const baseUrl = getBaseUrl();
    const key = getRandomKey(resolvedTier);
    const timeout = Number(process.env.TOKENMURAH_TIMEOUT || 120000);
    const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };

    try {
        const res = await axios.post(`${baseUrl}/images/generations`, {
            model: modelId,
            prompt,
            n: 1,
            size
        }, { headers, timeout });
        const resolved = await resolveImagePayloadToBuffer(res.data);
        return { ...resolved, model: modelId, provider: 'tokenmurah', keyTier: resolvedTier };
    } catch (err) {
        const status = err.response?.status;
        if (status && status >= 500 && status !== 502) throw err;
        // Fallback ke multimodal /chat/completions jika gateway mengarahkan model Gemini/Nano-Banana ke endpoint chat
        const chatRes = await axios.post(`${baseUrl}/chat/completions`, {
            model: modelId,
            messages: [{ role: 'user', content: `Generate an image: ${prompt}` }]
        }, { headers, timeout });
        const resolved = await resolveImagePayloadToBuffer(chatRes.data);
        return { ...resolved, model: modelId, provider: 'tokenmurah', keyTier: resolvedTier };
    }
}

async function editImage({ imageBuffer, imageMimeType = 'image/png', prompt, model = null, keyTier = null }) {
    const modelId = model || process.env.TOKENMURAH_IMAGE_EDIT_MODEL || process.env.TOKENMURAH_IMAGE_MODEL || 'gemini-3.1-flash-image';
    const resolvedTier = resolveKeyTier(modelId, keyTier);
    const baseUrl = getBaseUrl();
    const key = getRandomKey(resolvedTier);

    try {
        const form = new FormData();
        form.append('model', modelId);
        form.append('prompt', prompt);
        form.append('image', imageBuffer, { filename: 'input.png', contentType: imageMimeType });
        const res = await axios.post(`${baseUrl}/images/edits`, form, {
            headers: { ...form.getHeaders(), Authorization: `Bearer ${key}` },
            timeout: 120000
        });
        const resolved = await resolveImagePayloadToBuffer(res.data);
        return { ...resolved, model: modelId, provider: 'tokenmurah', keyTier: resolvedTier };
    } catch {
        // Fallback ke multimodal chat/completions jika endpoint /images/edits tidak didukung model
        const dataUri = `data:${imageMimeType};base64,${imageBuffer.toString('base64')}`;
        const res2 = await axios.post(`${baseUrl}/chat/completions`, {
            model: modelId,
            messages: [{
                role: 'user',
                content: [
                    { type: 'text', text: prompt },
                    { type: 'image_url', image_url: { url: dataUri } }
                ]
            }]
        }, {
            headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
            timeout: 120000
        });
        const resolved = await resolveImagePayloadToBuffer(res2.data);
        return { ...resolved, model: modelId, provider: 'tokenmurah', keyTier: resolvedTier };
    }
}

module.exports = {
    getBaseUrl,
    isConfigured,
    getCheapApiKeys,
    getRegularApiKeys,
    resolveKeyTier,
    fetchImageModels,
    generateImage,
    editImage
};
