// ==========================================
// AI IMAGE HUB — Curated Models (Civitai + AI Horde + Cloud + ComfyUI)
// ==========================================
const { dbUserImagePrefs } = require('../../config/db');
const unoImage = require('./providers/unorouter-image');
const tmImage = require('./providers/tokenmurah-image');
const civitaiImage = require('./providers/civitai-image');
const hordeImage = require('./providers/aihorde-image');
const pixaiService = require('../pixai.service');
const comfyService = require('../comfyui.service');
const pixaiAuth = require('../../pixai-auth');
const AIProvider = require('./AIProvider');

const CURATED_MODELS = [
    {
        index: 1,
        key: 'animagine',
        aliases: ['1', 'animagine', 'animagine4', 'anime', 'anime-free', 'civitai', 'pixai', 'pixai-anime', 'pixai/anime'],
        label: 'Animagine XL 4.0',
        shortDesc: 'Anime HD cepat & bersih (default gratis)',
        category: 'anime',
        tier: 'free',
        vipRequired: false,
        cost: 2,
        providerPriceIdr: 0,
        supportsImg2Img: false,
        providers: { primary: 'civitai', civitaiModel: 'animagine', fallback: 'aihorde', hordeModel: 'Animagine XL' }
    },
    {
        index: 2,
        key: 'nova',
        aliases: ['2', 'nova', 'nova-anime', 'nova-xl'],
        label: 'Nova Anime XL',
        shortDesc: 'Ilustrasi anime tajam & estetik',
        category: 'anime',
        tier: 'free',
        vipRequired: false,
        cost: 2,
        providerPriceIdr: 0,
        supportsImg2Img: false,
        providers: { primary: 'civitai', civitaiModel: 'nova', fallback: 'aihorde', hordeModel: null }
    },
    {
        index: 3,
        key: 'noob',
        aliases: ['3', 'noob', 'noobai', 'noobai-xl'],
        label: 'NoobAI-XL',
        shortDesc: 'Akurat untuk karakter anime & game',
        category: 'anime',
        tier: 'free',
        vipRequired: false,
        cost: 2,
        providerPriceIdr: 0,
        supportsImg2Img: false,
        providers: { primary: 'civitai', civitaiModel: 'noob', fallback: 'aihorde', hordeModel: null }
    },
    {
        index: 4,
        key: 'fabricated',
        aliases: ['4', 'fab', 'fabricated', 'fabricated-xl'],
        label: 'Fabricated XL v7.0',
        shortDesc: 'Ilustrasi anime detail tinggi',
        category: 'anime',
        tier: 'free',
        vipRequired: false,
        cost: 2,
        providerPriceIdr: 0,
        supportsImg2Img: false,
        providers: { primary: 'civitai', civitaiModel: 'fabricated', fallback: 'aihorde', hordeModel: null }
    },
    {
        index: 5,
        key: 'juggernaut',
        aliases: ['5', 'real', 'juggernaut', 'juggernaut-xl', 'realism'],
        label: 'Juggernaut XL (Realistis)',
        shortDesc: 'Fotorealistis HD',
        category: 'anime',
        tier: 'free',
        vipRequired: false,
        cost: 2,
        providerPriceIdr: 0,
        supportsImg2Img: false,
        providers: { primary: 'civitai', civitaiModel: 'real', fallback: 'aihorde', hordeModel: null }
    },
    {
        index: 6,
        key: 'aihorde',
        aliases: ['6', 'horde', 'aihorde', 'turbo', 'anima-turbo'],
        label: 'Anima-Turbo / Animagine (Horde)',
        shortDesc: 'Generator anime komunitas gratis',
        category: 'anime',
        tier: 'free',
        vipRequired: false,
        cost: 2,
        providerPriceIdr: 0,
        supportsImg2Img: false,
        providers: { primary: 'aihorde', hordeModel: null, fallback: null }
    },
    {
        index: 7,
        key: 'gemini-3.1-flash-image',
        aliases: ['7', 'flash', 'gemini', 'gemini31', 'gemini-3.1', '3.1', 'gemini-3.1-flash', 'banana', 'nanobanana', 'nano-banana', 'nano-banana-2.1', 'gemini-nano-banana-2.1'],
        label: 'Gemini 3.1 Flash Image',
        shortDesc: 'Cepat, serbaguna & support edit foto',
        category: 'cloud',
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
        index: 8,
        key: 'gpt-image-2.5-flare',
        aliases: ['8', 'flare', 'gpt', 'gpt-image', 'gpt25', '2.5', 'gpt-image-2.5'],
        label: 'GPT Image 2.5 Flare',
        shortDesc: 'Prompt akurat & tipografi tajam',
        category: 'cloud',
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
        index: 9,
        key: 'gemini-3-pro-image',
        aliases: ['9', 'pro', 'gemini3pro', 'gemini-3-pro', 'gemini-3-pro-image-preview', '3pro'],
        label: 'Gemini 3 Pro Image',
        shortDesc: 'Kualitas tinggi Pro (VIP)',
        category: 'vip',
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
        index: 10,
        key: 'gpt-image-2-performance',
        aliases: ['10', 'gpt2', 'gpt-image-2', 'performance', 'gpt2perf'],
        label: 'GPT Image 2 Performance',
        shortDesc: 'Render stabil kualitas tinggi (VIP)',
        category: 'vip',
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
        index: 11,
        key: 'seedream-5.5',
        aliases: ['11', 'seedream', 'seedream55', 'seedream-5.5-hd'],
        label: 'Seedream 5.5 HD',
        shortDesc: 'Detail sinematik flagship (VIP)',
        category: 'vip',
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
        index: 12,
        key: 'comfyui',
        aliases: ['12', 'comfy', 'comfyui', 'vast', 'vast-comfyui', 'comfyui/vast'],
        label: 'ComfyUI Cloud GPU',
        shortDesc: 'Custom SDXL GPU pribadi (VIP)',
        category: 'vip',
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
    if (civitaiImage.isConfigured()) return 'animagine';
    if (tmImage.isConfigured() || unoImage.isConfigured()) return 'gemini-3.1-flash-image';
    return 'aihorde';
}

function findModelByInput(input) {
    const raw = String(input || '').trim().toLowerCase();
    if (!raw) return null;
    const stripped = raw.replace(/^(tokenmurah|unorouter|civitai|pixai|aihorde|horde|comfyui)\//, '');
    return CURATED_MODELS.find(m =>
        String(m.index) === raw ||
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
    return CURATED_MODELS.find(m => m.key === getDefaultModelKey()) || CURATED_MODELS[0];
}

function setUserModel(senderId, input, { isPremium = false, isOwner = false } = {}) {
    const chosen = findModelByInput(input);
    if (!chosen) {
        throw new Error(`Model "${input}" tidak ditemukan. Ketik ,settingmodel lalu balas angka 1-${CURATED_MODELS.length}.`);
    }
    if (chosen.vipRequired && !isPremium && !isOwner) {
        const maxFree = CURATED_MODELS.filter(m => !m.vipRequired).length;
        throw new Error(`Model ${chosen.label} khusus pengguna VIP Premium (${chosen.cost} token). Ketik ,premium untuk aktivasi atau pilih model gratis nomor 1-${maxFree}.`);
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

function getUserPref(senderId) {
    const m = getUserModel(senderId);
    return { modelKey: m.key, provider: m.providers.primary, model: m.key };
}

function setUserPref(senderId, provider, model) {
    return setUserModel(senderId, model || provider, { isOwner: true, isPremium: true });
}

async function getModelsWithLiveStatus() {
    const pixaiOnline = pixaiAuth.getAllTokens().length > 0;
    const civitaiOnline = civitaiImage.isConfigured();
    const unoOnline = unoImage.isConfigured();
    let hordeSummary = { online: hordeImage.isConfigured(), status: 'ONLINE', workers: 0 };
    try {
        hordeSummary = await hordeImage.getHealthSummary();
    } catch {}
    let comfySummary = { online: false, status: 'OFFLINE', reason: 'Server GPU belum aktif' };
    try {
        comfySummary = await comfyService.getComfyStatusSummary();
    } catch {}

    return CURATED_MODELS.map(m => {
        if (m.providers.primary === 'civitai') {
            const isOnline = civitaiOnline || Boolean(hordeSummary.online) || pixaiOnline;
            return {
                ...m,
                online: isOnline,
                statusLabel: isOnline ? 'ONLINE' : 'OFFLINE'
            };
        }
        if (m.providers.primary === 'aihorde') {
            return {
                ...m,
                online: Boolean(hordeSummary.online),
                statusLabel: hordeSummary.online ? 'ONLINE' : 'OFFLINE'
            };
        }
        if (m.key === 'comfyui') {
            return {
                ...m,
                online: Boolean(comfySummary.online),
                statusLabel: comfySummary.online ? 'ONLINE' : 'OFFLINE',
                statusReason: comfySummary.reason || ''
            };
        }
        const tmTier = m.providers.tokenmurahKeyTier || 'any';
        const tmOnline = tmImage.isConfigured(tmTier);
        const cloudOnline = tmOnline || unoOnline;
        return {
            ...m,
            online: cloudOnline,
            statusLabel: cloudOnline ? 'ONLINE' : 'OFFLINE'
        };
    });
}

function parsePromptFlags(rawInput) {
    let text = String(rawInput || '').trim();
    const flags = {
        pixai: false,
        civitai: false,
        civitaiModel: null,
        horde: false,
        hordeModel: null,
        comfy: false,
        flash: false,
        banana: false,
        flare: false,
        pro: false,
        gpt2: false,
        seedream: false,
        tm: false,
        aspect: 'portrait',
        hasExplicitAspect: false,
        model: null
    };

    const modelFlag = text.match(/--model=([^\s]+)/i);
    if (modelFlag) {
        flags.model = modelFlag[1].trim();
        text = text.replace(modelFlag[0], '').trim();
    }
    if (/--fabricated\b|--fab\b/i.test(text)) { flags.civitai = true; flags.civitaiModel = 'fabricated'; text = text.replace(/--fabricated\b|--fab\b/gi, '').trim(); }
    if (/--animagine3\b/i.test(text)) { flags.civitai = true; flags.civitaiModel = 'animagine3'; text = text.replace(/--animagine3\b/gi, '').trim(); }
    if (/--animagine\b/i.test(text)) { flags.civitai = true; flags.civitaiModel = 'animagine'; flags.hordeModel = 'Animagine XL'; text = text.replace(/--animagine\b/gi, '').trim(); }
    if (/--nova\b/i.test(text)) { flags.civitai = true; flags.civitaiModel = 'nova'; text = text.replace(/--nova\b/gi, '').trim(); }
    if (/--noob\b/i.test(text)) { flags.civitai = true; flags.civitaiModel = 'noob'; text = text.replace(/--noob\b/gi, '').trim(); }
    if (/--real\b|--juggernaut\b/i.test(text)) { flags.civitai = true; flags.civitaiModel = 'real'; text = text.replace(/--real\b|--juggernaut\b/gi, '').trim(); }
    if (/--meina\b/i.test(text)) { flags.civitai = true; flags.civitaiModel = 'meina'; text = text.replace(/--meina\b/gi, '').trim(); }
    if (/--civitai\b/i.test(text)) { flags.civitai = true; text = text.replace(/--civitai\b/gi, '').trim(); }
    if (/--turbo\b|--anima-turbo\b/i.test(text)) { flags.horde = true; flags.hordeModel = 'Anima-Turbo-v1.1'; text = text.replace(/--turbo\b|--anima-turbo\b/gi, '').trim(); }
    if (/--horde\b|--aihorde\b/i.test(text)) { flags.horde = true; text = text.replace(/--horde\b|--aihorde\b/gi, '').trim(); }
    if (/--pixai\b|--anime\b/i.test(text)) { flags.pixai = true; text = text.replace(/--pixai\b|--anime\b/gi, '').trim(); }
    if (/--comfy\b/i.test(text)) { flags.comfy = true; text = text.replace(/--comfy\b/gi, '').trim(); }
    if (/--flash\b/i.test(text)) { flags.flash = true; text = text.replace(/--flash\b/gi, '').trim(); }
    if (/--banana\b/i.test(text)) { flags.banana = true; text = text.replace(/--banana\b/gi, '').trim(); }
    if (/--flare\b/i.test(text)) { flags.flare = true; text = text.replace(/--flare\b/gi, '').trim(); }
    if (/--pro\b/i.test(text)) { flags.pro = true; text = text.replace(/--pro\b/gi, '').trim(); }
    if (/--gpt2\b|--perf\b/i.test(text)) { flags.gpt2 = true; text = text.replace(/--gpt2\b|--perf\b/gi, '').trim(); }
    if (/--seedream\b/i.test(text)) { flags.seedream = true; text = text.replace(/--seedream\b/gi, '').trim(); }
    if (/--landscape\b|--wide\b/i.test(text)) { flags.aspect = 'landscape'; flags.hasExplicitAspect = true; text = text.replace(/--landscape\b|--wide\b/gi, '').trim(); }
    if (/--square\b|--kotak\b/i.test(text)) { flags.aspect = 'square'; flags.hasExplicitAspect = true; text = text.replace(/--square\b|--kotak\b/gi, '').trim(); }
    if (/--portrait\b|--potrait\b/i.test(text)) { flags.aspect = 'portrait'; flags.hasExplicitAspect = true; text = text.replace(/--portrait\b|--potrait\b/gi, '').trim(); }
    if (/--tm\b|--tokenmurah\b/i.test(text)) { flags.tm = true; text = text.replace(/--tm\b|--tokenmurah\b/gi, '').trim(); }

    return { prompt: text.replace(/\s+/g, ' ').trim(), flags };
}

function resolveTargetRoute(senderId, flags = {}) {
    let target = null;
    if (flags.comfy) target = findModelByInput('comfyui');
    else if (flags.horde && !flags.civitai) target = findModelByInput('aihorde');
    else if (flags.civitaiModel) target = findModelByInput(flags.civitaiModel) || findModelByInput('animagine');
    else if (flags.civitai || flags.pixai) target = findModelByInput('animagine');
    else if (flags.seedream) target = findModelByInput('seedream-5.5');
    else if (flags.gpt2) target = findModelByInput('gpt-image-2-performance');
    else if (flags.flare) target = findModelByInput('gpt-image-2.5-flare');
    else if (flags.banana || flags.flash) target = findModelByInput('gemini-3.1-flash-image');
    else if (flags.pro) target = findModelByInput('gemini-3-pro-image');
    else if (flags.model) target = findModelByInput(flags.model);

    if (!target) {
        target = getUserModel(senderId);
    }

    if (target.providers.primary === 'civitai') {
        const usePixai = Boolean(flags.pixai && !flags.civitai && !flags.civitaiModel && !civitaiImage.isConfigured() && pixaiAuth.getAllTokens().length > 0);
        if (usePixai) {
            return {
                modelKey: target.key,
                label: 'PixAI Anime Generator',
                provider: 'pixai',
                model: 'pixai',
                cost: target.cost,
                vipRequired: target.vipRequired,
                tier: target.tier
            };
        }
        const civitaiKey = flags.civitaiModel || target.providers.civitaiModel || 'animagine';
        if (civitaiImage.isConfigured()) {
            const preset = civitaiImage.resolvePreset(civitaiKey);
            return {
                modelKey: target.key,
                label: preset.label,
                provider: 'civitai',
                model: preset.key,
                fallbackProvider: hordeImage.isConfigured() ? 'aihorde' : null,
                fallbackModel: flags.hordeModel || target.providers.hordeModel || null,
                cost: target.cost,
                vipRequired: target.vipRequired,
                tier: target.tier
            };
        }
        return {
            modelKey: target.key,
            label: flags.hordeModel || target.label,
            provider: 'aihorde',
            model: flags.hordeModel || target.providers.hordeModel || null,
            cost: target.cost,
            vipRequired: target.vipRequired,
            tier: target.tier
        };
    }

    if (target.providers.primary === 'aihorde') {
        return {
            modelKey: target.key,
            label: flags.hordeModel || target.label,
            provider: 'aihorde',
            model: flags.hordeModel || null,
            cost: target.cost,
            vipRequired: target.vipRequired,
            tier: target.tier
        };
    }

    if (target.key === 'comfyui') {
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

function aspectToCloudSize(aspect = 'portrait') {
    if (aspect === 'landscape') return '1536x1024';
    if (aspect === 'square') return '1024x1024';
    return '1024x1536';
}

async function callCloudGenerate(route, prompt, aspect = 'portrait') {
    const size = aspectToCloudSize(aspect);
    const orientationHint = aspect === 'landscape'
        ? `${prompt}, wide horizontal landscape composition (3:2)`
        : aspect === 'portrait'
            ? `${prompt}, vertical portrait composition (2:3)`
            : prompt;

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
                return await tmImage.generateImage({ prompt: orientationHint, model: step.model, size, keyTier: step.keyTier });
            }
            if (step.provider === 'unorouter' && unoImage.isConfigured()) {
                return await unoImage.generateImage({ prompt: orientationHint, model: step.model, size });
            }
        } catch (err) {
            errors.push(`${step.provider}/${step.model}: ${err.message}`);
        }
    }
    throw new Error(errors.length ? errors.join(' | ') : 'Belum ada provider cloud image yang aktif.');
}

async function generateImageBuffer({ prompt, senderId, flags = {} }) {
    const route = resolveTargetRoute(senderId, flags);
    const aspect = flags.aspect || 'portrait';
    if (route.provider === 'pixai' || route.provider === 'comfyui') {
        throw new Error(`Model ${route.label} memakai sistem antrean.`);
    }
    if (route.provider === 'civitai') {
        try {
            const res = await civitaiImage.generateImage({ prompt, model: route.model, aspect });
            return { ...res, modelKey: route.modelKey, label: res.model || route.label, aspect };
        } catch (err) {
            if (route.fallbackProvider === 'aihorde' && hordeImage.isConfigured()) {
                console.warn(`[IMAGE HUB] Civitai gagal (${err.message}), auto-fallback ke AI Horde...`);
                const fb = await hordeImage.generateImage({ prompt, model: route.fallbackModel, aspect });
                return { ...fb, modelKey: route.modelKey, label: `${fb.model} (Fallback)`, aspect };
            }
            throw err;
        }
    }
    if (route.provider === 'aihorde') {
        const res = await hordeImage.generateImage({ prompt, model: route.model, aspect });
        return { ...res, modelKey: route.modelKey, label: res.model || route.label, aspect };
    }
    const res = await callCloudGenerate(route, prompt, aspect);
    return { ...res, modelKey: route.modelKey, label: route.label, aspect };
}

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

    throw new Error(errors.length ? errors.join(' | ') : 'Belum ada provider Image-to-Image aktif.');
}

function getProviderStatuses() {
    return {
        civitai: civitaiImage.isConfigured(),
        aihorde: hordeImage.isConfigured(),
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
