// ==========================================
// AI IMAGE HUB — Unified Multi-Engine Router (PixAI + UnoRouter + TokenMurah + ComfyUI)
// ==========================================
const { dbUserImagePrefs } = require('../../config/db');
const unoImage = require('./providers/unorouter-image');
const tmImage = require('./providers/tokenmurah-image');
const pixaiService = require('../pixai.service');
const comfyService = require('../comfyui.service');
const AIProvider = require('./AIProvider');

function getUserPref(senderId) {
    return dbUserImagePrefs[senderId] || { provider: 'unorouter', model: process.env.UNOROUTER_IMAGE_DEFAULT_MODEL || 'flux.1-schnell:free' };
}

function setUserPref(senderId, provider, model) {
    const cleanProvider = String(provider || '').trim().toLowerCase();
    const cleanModel = String(model || '').trim();
    const validProviders = ['unorouter', 'tokenmurah', 'pixai', 'comfyui'];
    if (!validProviders.includes(cleanProvider)) {
        throw new Error(`Provider "${cleanProvider}" tidak valid. Gunakan: ${validProviders.join(', ')}`);
    }
    const pref = { provider: cleanProvider, model: cleanModel || (cleanProvider === 'unorouter' ? 'flux.1-schnell:free' : cleanProvider === 'tokenmurah' ? (process.env.TOKENMURAH_IMAGE_MODEL || 'dall-e-3') : 'default'), updatedAt: Date.now() };
    dbUserImagePrefs[senderId] = pref;
    return pref;
}

function parsePromptFlags(rawInput) {
    let text = String(rawInput || '').trim();
    const flags = {
        anime: false,
        real: false,
        pro: false,
        pixai: false,
        tm: false,
        comfy: false,
        model: null
    };

    const modelFlag = text.match(/--model=([^\s]+)/i);
    if (modelFlag) {
        flags.model = modelFlag[1].trim();
        text = text.replace(modelFlag[0], '').trim();
    }
    if (/--anime\b/i.test(text)) { flags.anime = true; text = text.replace(/--anime\b/gi, '').trim(); }
    if (/--real\b/i.test(text)) { flags.real = true; text = text.replace(/--real\b/gi, '').trim(); }
    if (/--pro\b/i.test(text)) { flags.pro = true; text = text.replace(/--pro\b/gi, '').trim(); }
    if (/--pixai\b/i.test(text)) { flags.pixai = true; text = text.replace(/--pixai\b/gi, '').trim(); }
    if (/--tm\b|--tokenmurah\b/i.test(text)) { flags.tm = true; text = text.replace(/--tm\b|--tokenmurah\b/gi, '').trim(); }
    if (/--comfy\b/i.test(text)) { flags.comfy = true; text = text.replace(/--comfy\b/gi, '').trim(); }

    return { prompt: text.replace(/\s+/g, ' ').trim(), flags };
}

function resolveTargetRoute(senderId, flags) {
    if (flags.comfy) return { provider: 'comfyui', model: 'vast-comfyui', cost: 4, vipRequired: true };
    if (flags.pixai) return { provider: 'pixai', model: 'pixai-anime', cost: 2, vipRequired: false };
    if (flags.tm) return { provider: 'tokenmurah', model: flags.model || process.env.TOKENMURAH_IMAGE_MODEL || 'dall-e-3', cost: 3, vipRequired: false };
    if (flags.anime) return { provider: 'pixai', model: 'pixai-anime', fallbackProvider: 'unorouter', fallbackModel: 'nova-anime-xl:free', cost: 2, vipRequired: false };
    if (flags.real) return { provider: 'unorouter', model: flags.model || 'juggernaut-xl:free', cost: 1, vipRequired: false };
    if (flags.pro) {
        if (unoImage.isConfigured()) return { provider: 'unorouter', model: flags.model || 'flux.2-pro', cost: 3, vipRequired: false };
        if (tmImage.isConfigured()) return { provider: 'tokenmurah', model: flags.model || process.env.TOKENMURAH_IMAGE_MODEL || 'dall-e-3', cost: 3, vipRequired: false };
    }
    if (flags.model) {
        if (flags.model.includes('/')) {
            const [prov, ...rest] = flags.model.split('/');
            return { provider: prov.toLowerCase(), model: rest.join('/'), cost: prov === 'tokenmurah' ? 3 : 2, vipRequired: false };
        }
        return { provider: 'unorouter', model: flags.model, cost: flags.model.includes(':free') ? 1 : 2, vipRequired: false };
    }

    const pref = getUserPref(senderId);
    const cost = pref.provider === 'comfyui' ? 4 : pref.provider === 'tokenmurah' ? 3 : pref.provider === 'pixai' ? 2 : (String(pref.model || '').includes(':free') ? 1 : 2);
    return { provider: pref.provider, model: pref.model, cost, vipRequired: pref.provider === 'comfyui' };
}

async function listModelsGrouped(filter = 'all') {
    const unoModels = await unoImage.fetchImageModels();
    const tmModels = await tmImage.fetchImageModels();
    const f = String(filter || 'all').toLowerCase();

    const result = {
        pixai: [{ id: 'pixai/anime', label: 'PixAI.art Anime Generator', tier: 'free/pool', cost: 2 }],
        unorouter: unoModels.filter(m => f === 'all' || m.category === f || m.tier === f),
        tokenmurah: (f === 'all' || f === 'tm' || f === 'pro') ? tmModels : [],
        comfyui: [{ id: 'comfyui/vast', label: `ComfyUI Cloud GPU (${comfyService.isComfyUIActive() ? 'ONLINE' : 'OFFLINE'})`, tier: 'vip', cost: 4 }]
    };
    return result;
}

/**
 * Eksekusi sinkron untuk provider teks->gambar non-antrean (UnoRouter / TokenMurah) dengan failover.
 */
async function generateImageBuffer({ prompt, senderId, flags = {}, isOwner = false }) {
    const route = resolveTargetRoute(senderId, flags);
    if (route.provider === 'unorouter') {
        try {
            return await unoImage.generateImage({ prompt, model: route.model });
        } catch (err) {
            if (tmImage.isConfigured()) {
                return await tmImage.generateImage({ prompt });
            }
            throw err;
        }
    }
    if (route.provider === 'tokenmurah') {
        try {
            return await tmImage.generateImage({ prompt, model: route.model });
        } catch (err) {
            if (unoImage.isConfigured()) {
                return await unoImage.generateImage({ prompt, model: 'flux.1-schnell:free' });
            }
            throw err;
        }
    }
    throw new Error(`Provider ${route.provider} memakai sistem antrean.`);
}

/**
 * Image-to-Image edit / style preset dengan rantai failover:
 * UnoRouter multimodal -> TokenMurah -> ComfyUI (info)
 */
async function editImageWithPresets({ imageBuffer, imageMimeType = 'image/jpeg', prompt }) {
    const errors = [];
    if (unoImage.isConfigured()) {
        for (const model of ['gemini-3.1-flash-image', 'gpt-4o-image']) {
            try {
                return await unoImage.editImage({ imageBuffer, imageMimeType, prompt, model });
            } catch (err) {
                errors.push(`UnoRouter/${model}: ${err.message}`);
            }
        }
    }
    if (tmImage.isConfigured()) {
        try {
            return await tmImage.editImage({ imageBuffer, imageMimeType, prompt });
        } catch (err) {
            errors.push(`TokenMurah: ${err.message}`);
        }
    }
    throw new Error(errors.length ? errors.join(' | ') : 'Belum ada provider Image-to-Image aktif (isi UNOROUTER_API_KEY atau TOKENMURAH_API_KEY di .env).');
}

function getProviderStatuses() {
    return {
        pixai: Boolean(process.env.PIXAI_TOKEN),
        unorouter: unoImage.isConfigured(),
        tokenmurah: tmImage.isConfigured(),
        comfyui: comfyService.isComfyUIActive(),
        hasVipAccess: (senderId, premiumIdentity) => AIProvider.hasActivePremium(senderId, premiumIdentity)
    };
}

module.exports = {
    getUserPref,
    setUserPref,
    parsePromptFlags,
    resolveTargetRoute,
    listModelsGrouped,
    generateImageBuffer,
    editImageWithPresets,
    getProviderStatuses,
    pixaiService,
    comfyService
};
