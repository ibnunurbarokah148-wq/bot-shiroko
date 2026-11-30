// ==========================================
// AI IMAGE HUB — 6 Curated Models + Smart Token Pricing (TokenMurah Primary -> UnoRouter Failover)
// ==========================================
const { dbUserImagePrefs } = require('../../config/db');
const unoImage = require('./providers/unorouter-image');
const tmImage = require('./providers/tokenmurah-image');
const pixaiService = require('../pixai.service');
const comfyService = require('../comfyui.service');
const pixaiAuth = require('../../pixai-auth');
const AIProvider = require('./AIProvider');

const CURATED_MODELS = [
    {
        index: 1,
        key: 'pixai',
        aliases: ['1', 'pixai', 'pixai-anime', 'anime', 'pixai/anime'],
        label: 'PixAI.art (Anime Generator)',
        shortDesc: 'Ilustrasi anime detail (token pool PixAI)',
        tier: 'free',
        vipRequired: false,
        cost: 2,
        supportsImg2Img: false,
        providers: { primary: 'pixai', fallback: null }
    },
    {
        index: 2,
        key: 'gemini-3.1-flash-image',
        aliases: ['2', 'flash', 'gemini31', 'gemini-3.1', '3.1', 'gemini-3.1-flash'],
        label: 'Gemini 3.1 Flash Image',
        shortDesc: 'Cepat, serbaguna & hemat (Default Gratis)',
        tier: 'free',
        vipRequired: false,
        cost: 3,
        supportsImg2Img: true,
        providers: {
            primary: 'tokenmurah',
            fallback: 'unorouter',
            tokenmurahModel: 'gemini-3.1-flash-image',
            unorouterModel: 'gemini-3.1-flash-image'
        }
    },
    {
        index: 3,
        key: 'nano-banana-2.1',
        aliases: ['3', 'banana', 'nanobanana', 'nano-banana', 'gemini-nano-banana-2.1', '2.1'],
        label: 'Gemini Nano Banana 2.1',
        shortDesc: 'Kreatif & edit foto bersih untuk user gratis',
        tier: 'free',
        vipRequired: false,
        cost: 4,
        supportsImg2Img: true,
        providers: {
            primary: 'tokenmurah',
            fallback: 'unorouter',
            tokenmurahModel: 'nano-banana-2.1',
            unorouterModel: 'gemini-nano-banana-2.1'
        }
    },
    {
        index: 4,
        key: 'gpt-image-2.5-flare',
        aliases: ['4', 'flare', 'gpt', 'gpt-image', 'gpt25', '2.5', 'gpt-image-2.5'],
        label: 'GPT Image 2.5 Flare',
        shortDesc: 'Prompt adherence & tipografi tajam (OpenAI)',
        tier: 'vip',
        vipRequired: true,
        cost: 6,
        supportsImg2Img: true,
        providers: {
            primary: 'tokenmurah',
            fallback: 'unorouter',
            tokenmurahModel: 'gpt-image-2.5-flare',
            unorouterModel: 'gpt-image-2.5-flare'
        }
    },
    {
        index: 5,
        key: 'gemini-3-pro-image',
        aliases: ['5', 'pro', 'gemini3pro', 'gemini-3-pro', '3pro'],
        label: 'Gemini 3 Pro Image',
        shortDesc: 'Kualitas flagship detail tertinggi (Google Pro)',
        tier: 'vip',
        vipRequired: true,
        cost: 10,
        supportsImg2Img: true,
        providers: {
            primary: 'tokenmurah',
            fallback: 'unorouter',
            tokenmurahModel: 'gemini-3-pro-image',
            unorouterModel: 'gemini-3-pro-image'
        }
    },
    {
        index: 6,
        key: 'comfyui',
        aliases: ['6', 'comfy', 'comfyui', 'vast', 'vast-comfyui', 'comfyui/vast'],
        label: 'ComfyUI (Vast.ai Cloud GPU)',
        shortDesc: 'Custom SDXL / NSFW GPU pribadi (VIP Only)',
        tier: 'vip',
        vipRequired: true,
        cost: 8,
        supportsImg2Img: false,
        providers: { primary: 'comfyui', fallback: null }
    }
];

function getCuratedModels() {
    return CURATED_MODELS;
}

function getDefaultModelKey() {
    return (tmImage.isConfigured() || unoImage.isConfigured()) ? 'gemini-3.1-flash-image' : 'pixai';
}

function findModelByInput(input) {
    const raw = String(input || '').trim().toLowerCase();
    if (!raw) return null;
    const stripped = raw.replace(/^(tokenmurah|unorouter|pixai|comfyui)\//, '');
    return CURATED_MODELS.find(m =>
        m.key === raw ||
        m.key === stripped ||
        m.aliases.includes(raw) ||
        m.aliases.includes(stripped)
    ) || null;
}

function getUserModel(senderId) {
    const saved = dbUserImagePrefs[senderId];
    if (saved) {
        const matched = findModelByInput(saved.modelKey || saved.model || saved.provider);
        if (matched) return matched;
    }
    return CURATED_MODELS.find(m => m.key === getDefaultModelKey()) || CURATED_MODELS[1];
}

function setUserModel(senderId, input, { isPremium = false, isOwner = false } = {}) {
    const chosen = findModelByInput(input);
    if (!chosen) {
        throw new Error(`Model "${input}" tidak ditemukan. Ketik *,settingmodel* lalu balas angka *1–6*.`);
    }
    if (chosen.vipRequired && !isPremium && !isOwner) {
        throw new Error(`Model *${chosen.label}* khusus pengguna *VIP Premium* (${chosen.cost} token). Ketik *,premium* untuk aktivasi atau pilih model gratis nomor *1–3*.`);
    }

    const activeProvider = chosen.providers.primary === 'tokenmurah' && !tmImage.isConfigured() && unoImage.isConfigured()
        ? 'unorouter'
        : chosen.providers.primary;

    dbUserImagePrefs[senderId] = {
        modelKey: chosen.key,
        provider: activeProvider,
        model: chosen.key,
        updatedAt: Date.now()
    };
    return chosen;
}

// Kompatibilitas alias helper lama
function getUserPref(senderId) {
    const m = getUserModel(senderId);
    return { modelKey: m.key, provider: m.providers.primary, model: m.key };
}

function setUserPref(senderId, provider, model) {
    return setUserModel(senderId, model || provider, { isOwner: true, isPremium: true });
}

async function getModelsWithLiveStatus() {
    const pixaiOnline = pixaiAuth.getAllTokens().length > 0;
    const cloudOnline = tmImage.isConfigured() || unoImage.isConfigured();
    let comfySummary = { online: false, status: 'OFFLINE', reason: 'Vast.ai belum disetting' };
    try {
        comfySummary = await comfyService.getComfyStatusSummary();
    } catch {}

    return CURATED_MODELS.map(m => {
        if (m.key === 'pixai') {
            return {
                ...m,
                online: pixaiOnline,
                statusLabel: pixaiOnline ? 'ONLINE' : 'OFFLINE (Token PixAI kosong)'
            };
        }
        if (m.key === 'comfyui') {
            return {
                ...m,
                online: Boolean(comfySummary.online),
                statusLabel: comfySummary.status || (comfySummary.online ? 'ONLINE' : 'OFFLINE'),
                statusReason: comfySummary.reason || ''
            };
        }
        return {
            ...m,
            online: cloudOnline,
            statusLabel: cloudOnline ? 'ONLINE' : 'OFFLINE (API key belum diset)'
        };
    });
}

function parsePromptFlags(rawInput) {
    let text = String(rawInput || '').trim();
    const flags = {
        pixai: false,
        comfy: false,
        flash: false,
        banana: false,
        flare: false,
        pro: false,
        tm: false,
        model: null
    };

    const modelFlag = text.match(/--model=([^\s]+)/i);
    if (modelFlag) {
        flags.model = modelFlag[1].trim();
        text = text.replace(modelFlag[0], '').trim();
    }
    if (/--pixai\b|--anime\b/i.test(text)) { flags.pixai = true; text = text.replace(/--pixai\b|--anime\b/gi, '').trim(); }
    if (/--comfy\b/i.test(text)) { flags.comfy = true; text = text.replace(/--comfy\b/gi, '').trim(); }
    if (/--flash\b/i.test(text)) { flags.flash = true; text = text.replace(/--flash\b/gi, '').trim(); }
    if (/--banana\b/i.test(text)) { flags.banana = true; text = text.replace(/--banana\b/gi, '').trim(); }
    if (/--flare\b/i.test(text)) { flags.flare = true; text = text.replace(/--flare\b/gi, '').trim(); }
    if (/--pro\b/i.test(text)) { flags.pro = true; text = text.replace(/--pro\b/gi, '').trim(); }
    if (/--tm\b|--tokenmurah\b/i.test(text)) { flags.tm = true; text = text.replace(/--tm\b|--tokenmurah\b/gi, '').trim(); }

    return { prompt: text.replace(/\s+/g, ' ').trim(), flags };
}

function resolveTargetRoute(senderId, flags = {}) {
    let target = null;
    if (flags.comfy) target = findModelByInput('comfyui');
    else if (flags.pixai) target = findModelByInput('pixai');
    else if (flags.flare) target = findModelByInput('gpt-image-2.5-flare');
    else if (flags.banana) target = findModelByInput('nano-banana-2.1');
    else if (flags.flash) target = findModelByInput('gemini-3.1-flash-image');
    else if (flags.pro) target = findModelByInput('gemini-3-pro-image');
    else if (flags.model) target = findModelByInput(flags.model);

    if (!target) {
        target = getUserModel(senderId);
    }

    const useTm = target.providers.primary === 'tokenmurah' && (flags.tm || tmImage.isConfigured());
    if (target.key === 'pixai' || target.key === 'comfyui') {
        return {
            modelKey: target.key,
            label: target.label,
            provider: target.providers.primary,
            model: target.key,
            cost: target.cost,
            vipRequired: target.vipRequired,
            tier: target.tier
        };
    }

    return {
        modelKey: target.key,
        label: target.label,
        provider: useTm ? 'tokenmurah' : (unoImage.isConfigured() ? 'unorouter' : 'tokenmurah'),
        model: useTm ? target.providers.tokenmurahModel : target.providers.unorouterModel,
        fallbackProvider: useTm && unoImage.isConfigured() ? 'unorouter' : (tmImage.isConfigured() ? 'tokenmurah' : null),
        fallbackModel: useTm ? target.providers.unorouterModel : target.providers.tokenmurahModel,
        cost: target.cost,
        vipRequired: target.vipRequired,
        tier: target.tier
    };
}

async function callCloudGenerate(route, prompt) {
    const attempts = [{ provider: route.provider, model: route.model }];
    if (route.fallbackProvider && route.fallbackModel) {
        attempts.push({ provider: route.fallbackProvider, model: route.fallbackModel });
    }

    const errors = [];
    for (const step of attempts) {
        try {
            if (step.provider === 'tokenmurah' && tmImage.isConfigured()) {
                return await tmImage.generateImage({ prompt, model: step.model });
            }
            if (step.provider === 'unorouter' && unoImage.isConfigured()) {
                return await unoImage.generateImage({ prompt, model: step.model });
            }
        } catch (err) {
            errors.push(`${step.provider}/${step.model}: ${err.message}`);
        }
    }
    throw new Error(errors.length ? errors.join(' | ') : 'Belum ada provider cloud image yang aktif (isi TOKENMURAH_API_KEY atau UNOROUTER_API_KEY).');
}

/**
 * Eksekusi sinkron untuk provider teks->gambar cloud (TokenMurah Primary -> UnoRouter Failover).
 */
async function generateImageBuffer({ prompt, senderId, flags = {} }) {
    const route = resolveTargetRoute(senderId, flags);
    if (route.provider === 'pixai' || route.provider === 'comfyui') {
        throw new Error(`Model ${route.label} memakai sistem antrean.`);
    }
    const res = await callCloudGenerate(route, prompt);
    return { ...res, modelKey: route.modelKey, label: route.label };
}

/**
 * Image-to-Image edit / style preset mengikuti model aktif user jika mendukung img2img,
 * atau fallback otomatis ke Gemini 3.1 Flash Image (TokenMurah -> UnoRouter).
 */
async function editImageWithPresets({ imageBuffer, imageMimeType = 'image/jpeg', prompt, senderId = null, isPremium = false, isOwner = false }) {
    const userModel = senderId ? getUserModel(senderId) : null;
    const defaultImg2Img = CURATED_MODELS.find(m => m.key === 'gemini-3.1-flash-image');
    const chosen = (userModel && userModel.supportsImg2Img && (!userModel.vipRequired || isPremium || isOwner))
        ? userModel
        : defaultImg2Img;

    const candidates = [chosen];
    if (chosen.key !== 'gemini-3.1-flash-image') candidates.push(defaultImg2Img);

    const errors = [];
    for (const candidate of candidates) {
        if (tmImage.isConfigured()) {
            try {
                const res = await tmImage.editImage({
                    imageBuffer,
                    imageMimeType,
                    prompt,
                    model: candidate.providers.tokenmurahModel
                });
                return { ...res, label: candidate.label, modelKey: candidate.key };
            } catch (err) {
                errors.push(`tokenmurah/${candidate.providers.tokenmurahModel}: ${err.message}`);
            }
        }
        if (unoImage.isConfigured()) {
            try {
                const res = await unoImage.editImage({
                    imageBuffer,
                    imageMimeType,
                    prompt,
                    model: candidate.providers.unorouterModel
                });
                return { ...res, label: candidate.label, modelKey: candidate.key };
            } catch (err) {
                errors.push(`unorouter/${candidate.providers.unorouterModel}: ${err.message}`);
            }
        }
    }

    throw new Error(errors.length ? errors.join(' | ') : 'Belum ada provider Image-to-Image aktif (isi TOKENMURAH_API_KEY atau UNOROUTER_API_KEY di .env).');
}

function getProviderStatuses() {
    return {
        pixai: pixaiAuth.getAllTokens().length > 0,
        unorouter: unoImage.isConfigured(),
        tokenmurah: tmImage.isConfigured(),
        comfyui: comfyService.isComfyUIActive(),
        hasVipAccess: (senderId, premiumIdentity) => AIProvider.hasActivePremium(senderId, premiumIdentity)
    };
}

module.exports = {
    CURATED_MODELS,
    getCuratedModels,
    getDefaultModelKey,
    findModelByInput,
    getUserModel,
    setUserModel,
    getUserPref,
    setUserPref,
    getModelsWithLiveStatus,
    parsePromptFlags,
    resolveTargetRoute,
    generateImageBuffer,
    editImageWithPresets,
    getProviderStatuses,
    pixaiService,
    comfyService
};
