// ==========================================
// AI IMAGE HUB — 7 Curated Models + Smart Token Pricing (TokenMurah Cheap/Performance -> UnoRouter Failover)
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
        providerPriceIdr: 0,
        supportsImg2Img: false,
        providers: { primary: 'pixai', fallback: null }
    },
    {
        index: 2,
        key: 'gemini-3.1-flash-image',
        aliases: ['2', 'flash', 'gemini', 'gemini31', 'gemini-3.1', '3.1', 'gemini-3.1-flash', 'banana', 'nanobanana', 'nano-banana', 'nano-banana-2.1', 'gemini-nano-banana-2.1'],
        label: 'Gemini 3.1 Flash Image',
        shortDesc: 'Cepat, serbaguna & hemat ~Rp133/img (Default Gratis)',
        tier: 'free',
        vipRequired: false,
        cost: 3,
        providerPriceIdr: 133,
        supportsImg2Img: true,
        providers: {
            primary: 'tokenmurah',
            fallback: 'unorouter',
            tokenmurahKeyTier: 'cheap',
            tokenmurahModel: 'gemini-3.1-flash-image',
            unorouterModel: 'gemini-3.1-flash-image',
            unorouterBackupModel: 'gemini-nano-banana-2.1'
        }
    },
    {
        index: 3,
        key: 'gpt-image-2.5-flare',
        aliases: ['3', 'flare', 'gpt', 'gpt-image', 'gpt25', '2.5', 'gpt-image-2.5'],
        label: 'GPT Image 2.5 Flare',
        shortDesc: 'Prompt adherence & tipografi tajam ~Rp193/img',
        tier: 'free',
        vipRequired: false,
        cost: 4,
        providerPriceIdr: 193,
        supportsImg2Img: true,
        providers: {
            primary: 'tokenmurah',
            fallback: 'unorouter',
            tokenmurahKeyTier: 'cheap',
            tokenmurahModel: 'gpt-image-2.5-flare',
            unorouterModel: 'gpt-image-2.5-flare'
        }
    },
    {
        index: 4,
        key: 'gemini-3-pro-image',
        aliases: ['4', 'pro', 'gemini3pro', 'gemini-3-pro', 'gemini-3-pro-image-preview', '3pro'],
        label: 'Gemini 3 Pro Image',
        shortDesc: 'Kualitas tinggi Google Pro ~Rp199/img (VIP)',
        tier: 'vip',
        vipRequired: true,
        cost: 5,
        providerPriceIdr: 199,
        supportsImg2Img: true,
        providers: {
            primary: 'tokenmurah',
            fallback: 'unorouter',
            tokenmurahKeyTier: 'cheap',
            tokenmurahModel: 'gemini-3-pro-image-preview',
            unorouterModel: 'gemini-3.1-flash-image',
            unorouterBackupModel: 'gemini-nano-banana-2.1'
        }
    },
    {
        index: 5,
        key: 'gpt-image-2-performance',
        aliases: ['5', 'gpt2', 'gpt-image-2', 'performance', 'gpt2perf'],
        label: 'GPT Image 2 Performance',
        shortDesc: 'OpenAI Performance stabil ~Rp337/img (VIP)',
        tier: 'vip',
        vipRequired: true,
        cost: 7,
        providerPriceIdr: 337,
        supportsImg2Img: true,
        providers: {
            primary: 'tokenmurah',
            fallback: 'unorouter',
            tokenmurahKeyTier: 'regular',
            tokenmurahModel: 'gpt-image-2-performance',
            unorouterModel: 'gpt-image-2'
        }
    },
    {
        index: 6,
        key: 'seedream-5.5',
        aliases: ['6', 'seedream', 'seedream55', 'seedream-5.5-hd'],
        label: 'Seedream 5.5 HD',
        shortDesc: 'Detail sinematik flagship ByteDance ~Rp644/img (VIP)',
        tier: 'vip',
        vipRequired: true,
        cost: 12,
        providerPriceIdr: 644,
        supportsImg2Img: true,
        providers: {
            primary: 'tokenmurah',
            fallback: 'unorouter',
            tokenmurahKeyTier: 'regular',
            tokenmurahModel: 'seedream-5.5',
            unorouterModel: 'flux.2-pro'
        }
    },
    {
        index: 7,
        key: 'comfyui',
        aliases: ['7', 'comfy', 'comfyui', 'vast', 'vast-comfyui', 'comfyui/vast'],
        label: 'ComfyUI (Vast.ai Cloud GPU)',
        shortDesc: 'Custom SDXL / NSFW GPU pribadi (VIP Only)',
        tier: 'vip',
        vipRequired: true,
        cost: 8,
        providerPriceIdr: 0,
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
        throw new Error(`Model "${input}" tidak ditemukan. Ketik *,settingmodel* lalu balas angka *1–${CURATED_MODELS.length}*.`);
    }
    if (chosen.vipRequired && !isPremium && !isOwner) {
        throw new Error(`Model *${chosen.label}* khusus pengguna *VIP Premium* (${chosen.cost} token). Ketik *,premium* untuk aktivasi atau pilih model gratis nomor *1–3*.`);
    }

    const tmTier = chosen.providers.tokenmurahKeyTier || 'any';
    const activeProvider = chosen.providers.primary === 'tokenmurah' && !tmImage.isConfigured(tmTier) && unoImage.isConfigured()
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
    const unoOnline = unoImage.isConfigured();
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
        const tmTier = m.providers.tokenmurahKeyTier || 'any';
        const tmOnline = tmImage.isConfigured(tmTier);
        const cloudOnline = tmOnline || unoOnline;
        return {
            ...m,
            online: cloudOnline,
            statusLabel: tmOnline
                ? `ONLINE (TokenMurah ${tmTier === 'cheap' ? 'Cheap' : 'Performance'})`
                : (unoOnline ? 'ONLINE (UnoRouter)' : 'OFFLINE (API key belum diset)')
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
        gpt2: false,
        seedream: false,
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
    if (/--gpt2\b|--perf\b/i.test(text)) { flags.gpt2 = true; text = text.replace(/--gpt2\b|--perf\b/gi, '').trim(); }
    if (/--seedream\b/i.test(text)) { flags.seedream = true; text = text.replace(/--seedream\b/gi, '').trim(); }
    if (/--tm\b|--tokenmurah\b/i.test(text)) { flags.tm = true; text = text.replace(/--tm\b|--tokenmurah\b/gi, '').trim(); }

    return { prompt: text.replace(/\s+/g, ' ').trim(), flags };
}

function resolveTargetRoute(senderId, flags = {}) {
    let target = null;
    if (flags.comfy) target = findModelByInput('comfyui');
    else if (flags.pixai) target = findModelByInput('pixai');
    else if (flags.seedream) target = findModelByInput('seedream-5.5');
    else if (flags.gpt2) target = findModelByInput('gpt-image-2-performance');
    else if (flags.flare) target = findModelByInput('gpt-image-2.5-flare');
    else if (flags.banana || flags.flash) target = findModelByInput('gemini-3.1-flash-image');
    else if (flags.pro) target = findModelByInput('gemini-3-pro-image');
    else if (flags.model) target = findModelByInput(flags.model);

    if (!target) {
        target = getUserModel(senderId);
    }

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

    const keyTier = target.providers.tokenmurahKeyTier || 'any';
    const tmReady = tmImage.isConfigured(keyTier);
    const useTm = target.providers.primary === 'tokenmurah' && (flags.tm || tmReady);

    return {
        modelKey: target.key,
        label: target.label,
        provider: useTm ? 'tokenmurah' : (unoImage.isConfigured() ? 'unorouter' : 'tokenmurah'),
        model: useTm ? target.providers.tokenmurahModel : target.providers.unorouterModel,
        keyTier,
        fallbackProvider: useTm && unoImage.isConfigured() ? 'unorouter' : (tmReady ? 'tokenmurah' : null),
        fallbackModel: useTm ? target.providers.unorouterModel : target.providers.tokenmurahModel,
        unorouterBackupModel: target.providers.unorouterBackupModel || null,
        cost: target.cost,
        vipRequired: target.vipRequired,
        tier: target.tier
    };
}

async function callCloudGenerate(route, prompt) {
    const attempts = [{ provider: route.provider, model: route.model, keyTier: route.keyTier }];
    if (route.fallbackProvider && route.fallbackModel) {
        attempts.push({ provider: route.fallbackProvider, model: route.fallbackModel, keyTier: route.keyTier });
    }
    if (route.unorouterBackupModel && unoImage.isConfigured() && !attempts.some(a => a.provider === 'unorouter' && a.model === route.unorouterBackupModel)) {
        attempts.push({ provider: 'unorouter', model: route.unorouterBackupModel, keyTier: null });
    }

    const errors = [];
    for (const step of attempts) {
        try {
            if (step.provider === 'tokenmurah' && tmImage.isConfigured(step.keyTier || 'any')) {
                return await tmImage.generateImage({ prompt, model: step.model, keyTier: step.keyTier });
            }
            if (step.provider === 'unorouter' && unoImage.isConfigured()) {
                return await unoImage.generateImage({ prompt, model: step.model });
            }
        } catch (err) {
            errors.push(`${step.provider}/${step.model}: ${err.message}`);
        }
    }
    throw new Error(errors.length ? errors.join(' | ') : 'Belum ada provider cloud image yang aktif (isi TOKENMURAH_CHEAP_API_KEY / TOKENMURAH_API_KEY atau UNOROUTER_API_KEY).');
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
 * atau fallback otomatis ke Gemini 3.1 Flash Image (TokenMurah Cheap -> UnoRouter).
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
        const keyTier = candidate.providers.tokenmurahKeyTier || 'any';
        if (tmImage.isConfigured(keyTier)) {
            try {
                const res = await tmImage.editImage({
                    imageBuffer,
                    imageMimeType,
                    prompt,
                    model: candidate.providers.tokenmurahModel,
                    keyTier
                });
                return { ...res, label: candidate.label, modelKey: candidate.key };
            } catch (err) {
                errors.push(`tokenmurah/${candidate.providers.tokenmurahModel}: ${err.message}`);
            }
        }
        if (unoImage.isConfigured()) {
            const unoModels = [candidate.providers.unorouterModel, candidate.providers.unorouterBackupModel].filter(Boolean);
            for (const unoModel of [...new Set(unoModels)]) {
                try {
                    const res = await unoImage.editImage({
                        imageBuffer,
                        imageMimeType,
                        prompt,
                        model: unoModel
                    });
                    return { ...res, label: candidate.label, modelKey: candidate.key };
                } catch (err) {
                    errors.push(`unorouter/${unoModel}: ${err.message}`);
                }
            }
        }
    }

    throw new Error(errors.length ? errors.join(' | ') : 'Belum ada provider Image-to-Image aktif (isi TOKENMURAH_CHEAP_API_KEY / TOKENMURAH_API_KEY atau UNOROUTER_API_KEY di .env).');
}

function getProviderStatuses() {
    return {
        pixai: pixaiAuth.getAllTokens().length > 0,
        unorouter: unoImage.isConfigured(),
        tokenmurah: tmImage.isConfigured(),
        tokenmurahCheap: tmImage.isConfigured('cheap'),
        tokenmurahRegular: tmImage.isConfigured('regular'),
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
