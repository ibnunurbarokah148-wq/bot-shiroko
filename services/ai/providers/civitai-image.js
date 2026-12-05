// ==========================================
// PROVIDER: CIVITAI ORCHESTRATION API v2 — Fast HD Anime & Realism Generator
// Supports Blue Buzz (free) with curated checkpoints (default: Fabricated XL v7.0)
// ==========================================
const axios = require('axios');
const sharp = require('sharp');

const BASE_URL = String(process.env.CIVITAI_ORCHESTRATION_URL || 'https://orchestration.civitai.com/v2/consumer').replace(/\/$/, '');

const DEFAULT_ANIME_NEG = 'nsfw, nude, lewd, explicit, lowres, bad anatomy, bad hands, text, error, missing fingers, extra digit, fewer digits, cropped, worst quality, low quality, normal quality, jpeg artifacts, signature, watermark, username, blurry';
const DEFAULT_REAL_NEG = 'nsfw, nude, explicit, deformed, blurry, bad anatomy, disfigured, poorly drawn face, mutation, mutated, extra limb, ugly, watermark, signature, text, low quality, worst quality';

const PRESET_MODELS = {
    fabricated: {
        key: 'fabricated',
        label: 'Fabricated XL v7.0',
        air: 'urn:air:illustrious:checkpoint:civitai:1203050@2565333',
        width: 832,
        height: 1216,
        steps: 24,
        cfgScale: 6,
        scheduler: 'EulerA',
        negative: DEFAULT_ANIME_NEG,
        qualityPrefix: 'masterpiece, best quality, very aesthetic'
    },
    animagine: {
        key: 'animagine',
        label: 'Animagine XL 4.0',
        air: 'urn:air:sdxl:checkpoint:civitai:1188071@1408658',
        width: 832,
        height: 1216,
        steps: 24,
        cfgScale: 5,
        scheduler: 'EulerA',
        negative: DEFAULT_ANIME_NEG,
        qualityPrefix: 'masterpiece, high score, great score, absurdres'
    },
    animagine3: {
        key: 'animagine3',
        label: 'Animagine XL V3.1',
        air: 'urn:air:sdxl:checkpoint:civitai:260267@403131',
        width: 832,
        height: 1216,
        steps: 22,
        cfgScale: 7,
        scheduler: 'EulerA',
        negative: DEFAULT_ANIME_NEG,
        qualityPrefix: 'masterpiece, best quality, very aesthetic, absurdres'
    },
    nova: {
        key: 'nova',
        label: 'Nova Anime XL (IL v19)',
        air: 'urn:air:illustrious:checkpoint:civitai:376130@2940478',
        width: 832,
        height: 1216,
        steps: 24,
        cfgScale: 6,
        scheduler: 'EulerA',
        negative: DEFAULT_ANIME_NEG,
        qualityPrefix: 'masterpiece, best quality, amazing quality, very aesthetic'
    },
    noob: {
        key: 'noob',
        label: 'NoobAI-XL (V-Pred 1.0)',
        air: 'urn:air:noobai:checkpoint:civitai:833294@1190596',
        width: 832,
        height: 1216,
        steps: 24,
        cfgScale: 5.5,
        scheduler: 'EulerA',
        negative: DEFAULT_ANIME_NEG,
        qualityPrefix: 'masterpiece, best quality, newest, absurdres'
    },
    real: {
        key: 'real',
        label: 'Juggernaut XL (Realism)',
        air: 'urn:air:sdxl:checkpoint:civitai:133005@782002',
        width: 832,
        height: 1216,
        steps: 24,
        cfgScale: 6,
        scheduler: 'EulerA',
        negative: DEFAULT_REAL_NEG,
        qualityPrefix: 'photorealistic, ultra detailed, 8k uhd, sharp focus'
    },
    meina: {
        key: 'meina',
        label: 'MeinaMix V12',
        air: 'urn:air:sd1:checkpoint:civitai:7240@948574',
        width: 512,
        height: 768,
        steps: 22,
        cfgScale: 7,
        scheduler: 'EulerA',
        negative: DEFAULT_ANIME_NEG,
        qualityPrefix: 'masterpiece, best quality, detailed'
    }
};

function getApiKeys() {
    return String(process.env.CIVITAI_API_KEY || '')
        .split(',')
        .map(k => k.trim())
        .filter(Boolean);
}

function isConfigured() {
    return getApiKeys().length > 0 && String(process.env.CIVITAI_DISABLED || '').toLowerCase() !== 'true';
}

function getApiKey() {
    const keys = getApiKeys();
    if (!keys.length) throw new Error('CIVITAI_API_KEY belum dikonfigurasi di .env.');
    return keys[Math.floor(Math.random() * keys.length)];
}

function resolvePreset(modelInput) {
    const fallbackKey = String(process.env.CIVITAI_DEFAULT_MODEL || 'animagine').trim().toLowerCase();
    const raw = String(modelInput || fallbackKey).trim().toLowerCase();

    if (PRESET_MODELS[raw]) return PRESET_MODELS[raw];
    if (raw.includes('fab')) return PRESET_MODELS.fabricated;
    if (raw.includes('animagine3') || raw.includes('3.1')) return PRESET_MODELS.animagine3;
    if (raw.includes('animagine')) return PRESET_MODELS.animagine;
    if (raw.includes('nova')) return PRESET_MODELS.nova;
    if (raw.includes('noob')) return PRESET_MODELS.noob;
    if (raw.includes('real') || raw.includes('juggernaut')) return PRESET_MODELS.real;
    if (raw.includes('meina')) return PRESET_MODELS.meina;

    // Jika user langsung mengirim AIR URN valid
    if (/^urn:air:/i.test(String(modelInput || '').trim())) {
        return {
            key: 'custom',
            label: 'Civitai Custom Model',
            air: String(modelInput).trim(),
            width: 832,
            height: 1216,
            steps: 24,
            cfgScale: 6,
            scheduler: 'EulerA',
            negative: DEFAULT_ANIME_NEG,
            qualityPrefix: 'masterpiece, best quality'
        };
    }

    return PRESET_MODELS[fallbackKey] || PRESET_MODELS.animagine;
}

function enhancePrompt(rawPrompt, preset) {
    const clean = String(rawPrompt || '').trim();
    if (/(masterpiece|best quality|photorealistic|absurdres)/i.test(clean)) {
        return clean;
    }
    return preset.qualityPrefix ? `${clean}, ${preset.qualityPrefix}` : clean;
}

async function generateImage({ prompt, model = null, aspect = 'portrait', width = null, height = null, steps = null, cfgScale = null, negativePrompt = null, timeoutMs = 90000 } = {}) {
    if (!isConfigured()) {
        throw new Error('CIVITAI_API_KEY belum dikonfigurasi.');
    }

    const apiKey = getApiKey();
    const preset = resolvePreset(model);
    const isSd1 = preset.width <= 512;
    let defaultW = preset.width;
    let defaultH = preset.height;
    if (aspect === 'landscape') {
        defaultW = preset.height;
        defaultH = preset.width;
    } else if (aspect === 'square') {
        defaultW = isSd1 ? 512 : 1024;
        defaultH = isSd1 ? 512 : 1024;
    }
    const finalWidth = Number(width) || defaultW;
    const finalHeight = Number(height) || defaultH;
    const finalSteps = Number(steps) || preset.steps;
    const finalCfg = Number(cfgScale) || preset.cfgScale;
    const finalPrompt = enhancePrompt(prompt, preset);
    const finalNeg = String(negativePrompt || preset.negative || DEFAULT_ANIME_NEG).trim();

    const headers = {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json'
    };

    const workflowPayload = {
        steps: [
            {
                $type: 'textToImage',
                input: {
                    model: preset.air,
                    prompt: finalPrompt,
                    negativePrompt: finalNeg,
                    scheduler: preset.scheduler,
                    steps: finalSteps,
                    cfgScale: finalCfg,
                    width: finalWidth,
                    height: finalHeight,
                    quantity: 1
                }
            }
        ]
    };

    console.log(`[CIVITAI] Mengirim job render "${preset.label}" (${finalWidth}x${finalHeight}, ${finalSteps} steps)...`);

    const submitRes = await axios.post(`${BASE_URL}/workflows`, workflowPayload, {
        headers,
        timeout: 15000,
        validateStatus: () => true
    });

    if (submitRes.status >= 400 || !submitRes.data?.id) {
        const msg = submitRes.data?.detail || submitRes.data?.title || submitRes.data?.message || `HTTP ${submitRes.status}`;
        throw new Error(`Civitai submit gagal (${submitRes.status}: ${msg})`);
    }

    if (submitRes.data?.transactions?.insufficientBuzz) {
        throw new Error('Saldo Blue Buzz Civitai tidak cukup.');
    }

    const workflowId = submitRes.data.id;
    const txInfo = submitRes.data?.transactions?.list?.[0];
    const startedAt = Date.now();
    let finalData = submitRes.data;

    while (Date.now() - startedAt < timeoutMs) {
        const st = String(finalData?.status || '').toLowerCase();
        if (['succeeded', 'failed', 'expired', 'canceled'].includes(st)) {
            break;
        }
        // Jika model cold/belum ter-cache di worker >45 detik masih 'preparing'/'unassigned', batalkan agar Buzz di-refund
        if ((st === 'preparing' || st === 'unassigned') && Date.now() - startedAt > 45000) {
            break;
        }
        await new Promise(resolve => setTimeout(resolve, 2000));
        const pollRes = await axios.get(`${BASE_URL}/workflows/${workflowId}`, {
            headers,
            timeout: 12000,
            validateStatus: () => true
        });
        if (pollRes.status >= 200 && pollRes.status < 300 && pollRes.data) {
            finalData = pollRes.data;
        }
    }

    const finalStatus = String(finalData?.status || '').toLowerCase();
    if (finalStatus !== 'succeeded') {
        // Batalkan workflow agar saldo Blue Buzz otomatis di-refund oleh Civitai
        axios.delete(`${BASE_URL}/workflows/${workflowId}`, { headers, timeout: 8000 }).catch(() => {});
        throw new Error(`Civitai render belum selesai (status: ${finalStatus || 'timeout'}).`);
    }

    const imgEntry = finalData?.steps?.[0]?.output?.images?.[0];
    if (!imgEntry || !imgEntry.url) {
        throw new Error('Civitai tidak mengembalikan URL gambar.');
    }
    if (imgEntry.blockedReason) {
        throw new Error(`Gambar diblokir filter keamanan Civitai (${imgEntry.blockedReason}).`);
    }

    const imgRes = await axios.get(imgEntry.url, {
        headers: { Authorization: `Bearer ${apiKey}` },
        responseType: 'arraybuffer',
        timeout: 30000
    });

    const pngBuffer = await sharp(Buffer.from(imgRes.data)).png({ quality: 92 }).toBuffer();
    const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
    const buzzNote = txInfo ? `${txInfo.amount} ${txInfo.accountType} Buzz` : 'Blue Buzz';
    console.log(`[CIVITAI] Render selesai dalam ${elapsed}s via "${preset.label}" (${buzzNote})!`);

    return {
        buffer: pngBuffer,
        mime: 'image/png',
        provider: 'civitai',
        model: preset.label,
        buzzCost: txInfo ? txInfo.amount : null
    };
}

module.exports = {
    PRESET_MODELS,
    isConfigured,
    resolvePreset,
    generateImage
};
