// ==========================================
// PROVIDER: AI HORDE (STABLE HORDE) — Free HD Anime Generator
// Locked Priority Models: Anima-Turbo-v1.1 & Animagine XL
// Official REST API v2: https://aihorde.net/api/v2
// ==========================================
const axios = require('axios');
const sharp = require('sharp');

const BASE_URL = String(process.env.AIHORDE_BASE_URL || 'https://aihorde.net/api/v2').replace(/\/$/, '');
const CLIENT_AGENT = 'ShirokoBot:3.0:shiroko-project';
const ANONYMOUS_KEY = '0000000000';

// Model anime terkunci sesuai pilihan owner (prioritas 1: Anima-Turbo-v1.1, prioritas 2: Animagine XL)
const LOCKED_MODELS = ['Anima-Turbo-v1.1', 'Animagine XL'];

// Profil parameter optimal per model (Portrait HD 832x1216, tetap 0 kudos dengan registered API key)
const MODEL_PROFILES = {
    'Anima-Turbo-v1.1': {
        width: 832,
        height: 1216,
        steps: 8,
        cfg_scale: 1,
        sampler_name: 'k_euler',
        karras: false,
        defaultNegative: 'worst quality, low quality, bad anatomy, bad hands, extra digits, blurry, watermark, signature, text, nsfw, nude, lewd, explicit'
    },
    'Animagine XL': {
        width: 832,
        height: 1216,
        steps: 22,
        cfg_scale: 7,
        sampler_name: 'k_euler_a',
        karras: true,
        defaultNegative: 'nsfw, lowres, bad anatomy, bad hands, text, error, missing fingers, extra digit, fewer digits, cropped, worst quality, low quality, normal quality, jpeg artifacts, signature, watermark, username, blurry, artist name'
    }
};

let modelCache = { expiresAt: 0, onlineModels: [] };

function getApiKey() {
    const key = String(process.env.AIHORDE_API_KEY || '').trim();
    return key || ANONYMOUS_KEY;
}

function isRegisteredKey() {
    const key = getApiKey();
    return Boolean(key && key !== ANONYMOUS_KEY);
}

function isConfigured() {
    return String(process.env.AIHORDE_DISABLED || '').toLowerCase() !== 'true';
}

function getHeaders() {
    return {
        apikey: getApiKey(),
        'Client-Agent': CLIENT_AGENT,
        'Content-Type': 'application/json'
    };
}

async function getOnlineModels(forceRefresh = false) {
    if (!forceRefresh && modelCache.expiresAt > Date.now() && modelCache.onlineModels.length) {
        return modelCache.onlineModels;
    }
    try {
        const res = await axios.get(`${BASE_URL}/status/models?type=image`, {
            headers: { 'Client-Agent': CLIENT_AGENT },
            timeout: 10000
        });
        if (Array.isArray(res.data)) {
            const active = res.data.filter(m => m && Number(m.count) > 0 && m.name);
            modelCache = { expiresAt: Date.now() + 2 * 60 * 1000, onlineModels: active };
            return active;
        }
    } catch (err) {
        console.warn('[AIHORDE] Gagal memuat daftar model online:', err.message);
    }
    return modelCache.onlineModels;
}

function getConfiguredLockedList() {
    const envModel = String(process.env.AIHORDE_MODEL || '').trim();
    if (envModel) {
        const parsed = envModel.split(',').map(s => s.trim()).filter(Boolean);
        if (parsed.length) return parsed;
    }
    return [...LOCKED_MODELS];
}

function resolveRequestedModelName(requestedModel) {
    if (!requestedModel) return null;
    const lower = String(requestedModel).trim().toLowerCase();
    if (lower === 'turbo' || lower.includes('anima-turbo')) return 'Anima-Turbo-v1.1';
    if (lower === 'animagine' || lower.includes('animagine')) return 'Animagine XL';
    return String(requestedModel).trim();
}

async function pickTargetModelOrder(requestedModel = null) {
    const online = await getOnlineModels();
    const onlineMap = new Map(online.map(m => [m.name.toLowerCase(), m]));
    const forced = resolveRequestedModelName(requestedModel);

    if (forced) {
        return [forced];
    }

    const locked = getConfiguredLockedList();
    // Urutkan model terkunci yang sedang online (prioritaskan yang punya worker aktif & ETA lebih cepat)
    const onlineLocked = locked
        .map((name, idx) => ({ name, idx, info: onlineMap.get(name.toLowerCase()) }))
        .filter(item => Boolean(item.info && item.info.count > 0))
        .sort((a, b) => {
            const etaA = Number.isFinite(a.info.eta) ? a.info.eta : 999;
            const etaB = Number.isFinite(b.info.eta) ? b.info.eta : 999;
            // Jika ETA beda jauh (>25s), pilih yang jauh lebih cepat; selain itu ikut urutan prioritas terkunci
            if (Math.abs(etaA - etaB) > 25) return etaA - etaB;
            return a.idx - b.idx;
        })
        .map(item => item.info.name);

    return onlineLocked.length ? onlineLocked : locked;
}

function buildHordePrompt(rawPrompt, modelName, negativePrompt) {
    const clean = String(rawPrompt || '').trim();
    if (clean.includes('###')) return clean;
    const profile = MODEL_PROFILES[modelName] || MODEL_PROFILES['Animagine XL'];
    const hasQualityTags = /(masterpiece|best quality|detailed)/i.test(clean);
    const enhanced = hasQualityTags ? clean : `${clean}, masterpiece, best quality, very aesthetic, absurdres`;
    const neg = String(negativePrompt || process.env.AIHORDE_NEGATIVE_PROMPT || profile.defaultNegative).trim();
    return `${enhanced} ### ${neg}`;
}

async function renderSingleModel({ prompt, modelName, aspect = 'portrait', width, height, steps, negativePrompt, timeoutMs }) {
    const profile = MODEL_PROFILES[modelName] || MODEL_PROFILES['Animagine XL'];
    const registered = isRegisteredKey();

    let defaultW = registered ? profile.width : 512;
    let defaultH = registered ? profile.height : 768;
    if (aspect === 'landscape') {
        const tmp = defaultW;
        defaultW = defaultH;
        defaultH = tmp;
    } else if (aspect === 'square') {
        defaultW = registered ? 1024 : 512;
        defaultH = registered ? 1024 : 512;
    }
    let finalWidth = Number(width) || defaultW;
    let finalHeight = Number(height) || defaultH;
    let finalSteps = Number(steps) || profile.steps;

    const buildPayload = (w, h, st) => ({
        prompt: buildHordePrompt(prompt, modelName, negativePrompt),
        params: {
            sampler_name: profile.sampler_name,
            cfg_scale: profile.cfg_scale,
            width: w,
            height: h,
            steps: st,
            karras: profile.karras,
            n: 1
        },
        nsfw: false,
        censor_nsfw: false,
        trusted_workers: false,
        slow_workers: true,
        r2: true,
        shared: false,
        models: [modelName]
    });

    console.log(`[AIHORDE] Mengirim job render model="${modelName}" (${finalWidth}x${finalHeight}, ${finalSteps} steps, cfg=${profile.cfg_scale})...`);

    let submitRes = await axios.post(`${BASE_URL}/generate/async`, buildPayload(finalWidth, finalHeight, finalSteps), {
        headers: getHeaders(),
        timeout: 15000,
        validateStatus: () => true
    });

    // Jika terkena KudosUpfront di 1024x1024, otomatis turunkan ke 512x512 pada model yang sama
    if (submitRes.status === 403 && /kudos/i.test(String(submitRes.data?.rc || submitRes.data?.message || ''))) {
        console.warn(`[AIHORDE] Kudos tidak cukup untuk ${finalWidth}x${finalHeight} di ${modelName}, fallback ke 512x512...`);
        finalWidth = 512;
        finalHeight = 512;
        finalSteps = Math.min(finalSteps, 20);
        submitRes = await axios.post(`${BASE_URL}/generate/async`, buildPayload(finalWidth, finalHeight, finalSteps), {
            headers: getHeaders(),
            timeout: 15000,
            validateStatus: () => true
        });
    }

    if (submitRes.status >= 400 || !submitRes.data?.id) {
        const reason = submitRes.data?.message || submitRes.data?.rc || `HTTP ${submitRes.status}`;
        throw new Error(`${modelName} submit gagal (${reason})`);
    }

    const jobId = submitRes.data.id;
    const startedAt = Date.now();
    let lastWaitTime = null;

    while (Date.now() - startedAt < timeoutMs) {
        await new Promise(resolve => setTimeout(resolve, 3000));

        let checkData;
        try {
            const checkRes = await axios.get(`${BASE_URL}/generate/check/${jobId}`, {
                headers: { 'Client-Agent': CLIENT_AGENT },
                timeout: 10000
            });
            checkData = checkRes.data || {};
        } catch {
            continue;
        }

        if (checkData.faulted) {
            throw new Error(`Worker ${modelName} mengalami error saat merender.`);
        }
        if (checkData.is_possible === false || checkData.eligible_workers === 0) {
            axios.delete(`${BASE_URL}/generate/status/${jobId}`, { headers: getHeaders(), timeout: 5000 }).catch(() => {});
            throw new Error(`Worker ${modelName} sedang tidak tersedia.`);
        }
        if (checkData.wait_time !== undefined) {
            lastWaitTime = checkData.wait_time;
        }
        if (checkData.done) {
            break;
        }
    }

    const statusRes = await axios.get(`${BASE_URL}/generate/status/${jobId}`, {
        headers: { 'Client-Agent': CLIENT_AGENT },
        timeout: 15000
    });

    const statusData = statusRes.data || {};
    const gen = Array.isArray(statusData.generations) ? statusData.generations[0] : null;
    if (!statusData.done || !gen || !gen.img) {
        // Batalkan job yang timeout agar tidak menumpuk di antrean
        axios.delete(`${BASE_URL}/generate/status/${jobId}`, { headers: getHeaders(), timeout: 5000 }).catch(() => {});
        throw new Error(`Render ${modelName} timeout (${Math.round(timeoutMs / 1000)}s${lastWaitTime ? `, estimasi ${lastWaitTime}s` : ''}).`);
    }
    if (gen.censored) {
        throw new Error('Hasil gambar disaring filter keamanan AI Horde. Coba ubah prompt agar lebih aman.');
    }

    let rawBuffer;
    if (/^https?:\/\//i.test(gen.img)) {
        const imgRes = await axios.get(gen.img, { responseType: 'arraybuffer', timeout: 30000 });
        rawBuffer = Buffer.from(imgRes.data);
    } else {
        rawBuffer = Buffer.from(gen.img, 'base64');
    }

    const pngBuffer = await sharp(rawBuffer).png({ quality: 92 }).toBuffer();
    const usedModel = gen.model || modelName;

    console.log(`[AIHORDE] Render selesai dalam ${((Date.now() - startedAt) / 1000).toFixed(1)}s via "${usedModel}" (${finalWidth}x${finalHeight})!`);
    return {
        buffer: pngBuffer,
        mime: 'image/png',
        provider: 'aihorde',
        model: usedModel
    };
}

async function generateImage({ prompt, model = null, aspect = 'portrait', width = null, height = null, steps = null, negativePrompt = null, timeoutMs = 240000 } = {}) {
    if (!isConfigured()) {
        throw new Error('AI Horde dinonaktifkan melalui AIHORDE_DISABLED.');
    }

    const candidates = await pickTargetModelOrder(model);
    const errors = [];

    for (const modelName of candidates) {
        try {
            return await renderSingleModel({
                prompt,
                modelName,
                aspect,
                width,
                height,
                steps,
                negativePrompt,
                timeoutMs: candidates.length > 1 ? Math.min(timeoutMs, 180000) : timeoutMs
            });
        } catch (err) {
            console.warn(`[AIHORDE] Gagal di model "${modelName}": ${err.message}`);
            errors.push(`${modelName}: ${err.message}`);
        }
    }

    throw new Error(`Render AI Horde gagal (${errors.join(' | ')})`);
}

async function getHealthSummary() {
    if (!isConfigured()) {
        return { online: false, status: 'OFFLINE', workers: 0 };
    }
    const online = await getOnlineModels();
    const onlineMap = new Map(online.map(m => [m.name.toLowerCase(), m]));
    const locked = getConfiguredLockedList();
    let workers = 0;
    const activeNames = [];
    for (const name of locked) {
        const info = onlineMap.get(name.toLowerCase());
        if (info && Number(info.count) > 0) {
            workers += Number(info.count);
            activeNames.push(`${info.name} (${info.count}w)`);
        }
    }
    return {
        online: workers > 0,
        status: workers > 0 ? `ONLINE — ${activeNames.join(', ')}` : 'STANDBY (worker terkunci sedang offline)',
        workers
    };
}

module.exports = {
    LOCKED_MODELS,
    isConfigured,
    isRegisteredKey,
    getOnlineModels,
    pickTargetModelOrder,
    generateImage,
    getHealthSummary
};
