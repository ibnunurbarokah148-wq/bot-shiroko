// ==========================================
// PROVIDER: TOKENMURAH.NET IMAGE — OpenAI-Compatible Image Gateway
// ==========================================
const axios = require('axios');
const FormData = require('form-data');
const { resolveImagePayloadToBuffer } = require('./unorouter-image');

const CACHE_TTL_MS = 5 * 60 * 1000;
let cachedModels = { expiresAt: 0, list: [] };

function getBaseUrl() {
    return String(process.env.TOKENMURAH_BASE_URL || 'https://tokenmurah.net/v1').replace(/\/$/, '');
}

function getApiKeys() {
    return String(process.env.TOKENMURAH_API_KEY || '').split(',').map(k => k.trim()).filter(Boolean);
}

function isConfigured() {
    return getApiKeys().length > 0;
}

function getRandomKey() {
    const keys = getApiKeys();
    if (!keys.length) throw new Error('TOKENMURAH_API_KEY belum dikonfigurasi di .env.');
    return keys[Math.floor(Math.random() * keys.length)];
}

async function fetchImageModels({ forceRefresh = false } = {}) {
    if (!isConfigured()) return [];
    if (!forceRefresh && cachedModels.expiresAt > Date.now() && cachedModels.list.length) {
        return cachedModels.list;
    }

    const defaultModel = process.env.TOKENMURAH_IMAGE_MODEL || 'dall-e-3';
    try {
        const res = await axios.get(`${getBaseUrl()}/models`, {
            headers: { Authorization: `Bearer ${getRandomKey()}` },
            timeout: 15000
        });
        const rows = Array.isArray(res.data?.data) ? res.data.data : [];
        const filtered = rows
            .map(m => String(m?.id || m?.name || '').trim())
            .filter(id => /(dall-e|gpt-image|flux|imagen|image|sdxl|stable|banana|ideogram|seedream)/i.test(id))
            .map(id => ({ id, label: id, provider: 'tokenmurah', category: 'pro', tier: 'pro', cost: 3 }));

        if (filtered.length) {
            cachedModels = { expiresAt: Date.now() + CACHE_TTL_MS, list: filtered };
            return filtered;
        }
    } catch {}

    const fallback = [{ id: defaultModel, label: defaultModel, provider: 'tokenmurah', category: 'pro', tier: 'pro', cost: 3 }];
    cachedModels = { expiresAt: Date.now() + 60000, list: fallback };
    return fallback;
}

async function generateImage({ prompt, model = null, size = '1024x1024' }) {
    const modelId = model || process.env.TOKENMURAH_IMAGE_MODEL || 'gemini-3.1-flash-image';
    const baseUrl = getBaseUrl();
    const key = getRandomKey();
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
        return { ...resolved, model: modelId, provider: 'tokenmurah' };
    } catch (err) {
        const status = err.response?.status;
        if (status && status >= 500 && status !== 502) throw err;
        // Fallback ke multimodal /chat/completions jika gateway mengarahkan model Gemini/Nano-Banana ke endpoint chat
        const chatRes = await axios.post(`${baseUrl}/chat/completions`, {
            model: modelId,
            messages: [{ role: 'user', content: `Generate an image: ${prompt}` }]
        }, { headers, timeout });
        const resolved = await resolveImagePayloadToBuffer(chatRes.data);
        return { ...resolved, model: modelId, provider: 'tokenmurah' };
    }
}

async function editImage({ imageBuffer, imageMimeType = 'image/png', prompt, model = null }) {
    const modelId = model || process.env.TOKENMURAH_IMAGE_EDIT_MODEL || process.env.TOKENMURAH_IMAGE_MODEL || 'gemini-3.1-flash-image';
    const baseUrl = getBaseUrl();
    const key = getRandomKey();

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
        return { ...resolved, model: modelId, provider: 'tokenmurah' };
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
        return { ...resolved, model: modelId, provider: 'tokenmurah' };
    }
}

module.exports = {
    getBaseUrl,
    isConfigured,
    fetchImageModels,
    generateImage,
    editImage
};
