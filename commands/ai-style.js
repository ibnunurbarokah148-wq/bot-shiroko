// ==========================================
// COMMAND: AI IMAGE-TO-IMAGE STYLE PRESETS (,toghibli, ,tochibi, ,tofigura, ,editimg, dll)
// ==========================================
const imageHub = require('../services/ai/image-hub.service');
const AIProvider = require('../services/ai/AIProvider');
const { cekDanPotongLimit, kembalikanLimit } = require('../config/db');
const { incrementStat } = require('../config/database');
const { handleUserError } = require('../utils/error-handler');

const STYLE_PRESETS = {
    ',toghibli': {
        title: 'Studio Ghibli Style',
        prompt: 'Transform this image into a hand-painted Studio Ghibli anime film still, soft warm sunlight, lush painterly background, expressive eyes, keep the original subject pose and composition.'
    },
    ',tochibi': {
        title: 'Chibi Kawaii Style',
        prompt: 'Transform the person/character in this image into an adorable 2D chibi anime character with big expressive eyes, cute proportions, clean cel-shading, pastel highlights, keeping clothing and hair traits.'
    },
    ',tofigura': {
        title: 'Collectible Action Figure',
        prompt: 'Turn the subject of this photo into a realistic 1/7 scale PVC anime collectible figurine standing on a circular acrylic display base on a neat desk with soft studio lighting and packaging box blurred in background.'
    },
    ',toanime': {
        title: 'Modern Anime Illustration',
        prompt: 'Convert this photo into a crisp high-budget modern Japanese anime illustration, clean lineart, vibrant cel shading, detailed eyes, preserving pose, outfit, and expression.'
    },
    ',tolego': {
        title: 'LEGO Minifigure / Brick Style',
        prompt: 'Recreate this entire scene and subject as authentic glossy LEGO bricks and LEGO minifigures, macro toy photography lighting, realistic plastic stud textures.'
    },
    ',to3d': {
        title: '3D Stylized Render',
        prompt: 'Transform this image into a high-quality 3D stylized animated movie render (Pixar/Unreal Engine aesthetic), soft subsurface scattering, cinematic rim lighting, keeping original likeness.'
    },
    ',tozombie': {
        title: 'Zombie Apocalypse Style',
        prompt: 'Transform the subject into a dramatic cinematic zombie apocalypse character with eerie atmospheric lighting, tattered clothes, and spooky makeup effects while keeping recognizable facial structure.'
    },
    ',tohijab': {
        title: 'Modest Hijab Portrait',
        prompt: 'Edit the portrait in this photo so the person wears an elegant, neat modern hijab matching their outfit colors naturally, realistic lighting and fabric folds, preserving face identity.'
    },
    ',toreal': {
        title: 'Photorealistic Conversion',
        prompt: 'Convert this illustration/anime artwork into a hyper-realistic DSLR candid photograph of a real person/scene, natural skin texture, 50mm f/1.8 lens bokeh, accurate lighting.'
    }
};

function getTargetImageNode(ctx) {
    if (ctx.msgType === 'imageMessage') return ctx.normalizedMessage?.imageMessage || ctx.msg?.message?.imageMessage;
    if (ctx.isQuoted && ctx.quotedType === 'imageMessage') return ctx.quotedMsg?.imageMessage;
    return null;
}

async function handle(ctx) {
    const { sock, msg, from, senderId, callTarget, isOwner, textClean, textLower, reply, downloadMediaBaileys } = ctx;
    const cmd = textLower.split(/\s+/)[0];
    const extraArg = textClean.slice(cmd.length).trim();

    const isPreset = Object.prototype.hasOwnProperty.call(STYLE_PRESETS, cmd);
    const isEdit = cmd === ',editimg';
    if (!isPreset && !isEdit) return false;

    const imageNode = getTargetImageNode(ctx);
    if (!imageNode) {
        await reply(`🎨 Kirim atau reply sebuah gambar dengan caption *${cmd}*${isEdit ? ' <instruksi edit>' : ''}.`);
        return true;
    }

    if (isEdit && !extraArg) {
        await reply('✏️ Format: *,editimg <instruksi>* (sambil kirim/reply gambar).\nContoh: *,editimg ubah latar belakang jadi malam hari di Tokyo dengan lampu neon*');
        return true;
    }

    const premiumIdentity = callTarget ? `${callTarget}@s.whatsapp.net` : null;
    const isPremium = AIProvider.hasActivePremium(senderId, premiumIdentity);
    const savedModel = imageHub.getUserModel(senderId);
    const fallbackModel = imageHub.findModelByInput('gemini-3.1-flash-image');
    const activeModel = (savedModel.supportsImg2Img && (!savedModel.vipRequired || isPremium || isOwner))
        ? savedModel
        : fallbackModel;

    const cost = activeModel.cost;
    if (!isOwner && !cekDanPotongLimit(senderId, cost)) {
        await reply(`Nn... Token harianmu tidak cukup (butuh *${cost} limit* untuk *${activeModel.label}*).`);
        return true;
    }

    const styleTitle = isPreset ? STYLE_PRESETS[cmd].title : 'Custom AI Edit';
    const finalPrompt = isPreset
        ? `${STYLE_PRESETS[cmd].prompt}${extraArg ? ` Additional note: ${extraArg}` : ''}`
        : extraArg;

    await reply(`🎨 Nn... Sedang memproses *${styleTitle}* via *${activeModel.label}* (${cost} limit)... Mohon tunggu ✨`);

    try {
        const buffer = await downloadMediaBaileys(imageNode, 'image');
        const result = await imageHub.editImageWithPresets({
            imageBuffer: buffer,
            imageMimeType: imageNode.mimetype || 'image/jpeg',
            prompt: finalPrompt,
            senderId,
            isPremium,
            isOwner
        });

        await sock.sendMessage(from, {
            image: result.buffer,
            mimetype: result.mime || 'image/png',
            caption: `🎨 *${styleTitle}*\n🤖 *Model:* ${result.label || activeModel.label}\n\nKetik *,settingmodel* kalau mau ganti model!`
        }, { quoted: msg });
        incrementStat('imageGenerated');
    } catch (err) {
        if (!isOwner) kembalikanLimit(senderId, cost);
        await reply(handleUserError(`AI STYLE:${cmd}`, err, '❌ Nn... Gagal memproses gambar saat ini. Silakan coba lagi nanti.\n_Token limit dikembalikan._'));
    }

    return true;
}

module.exports = { handle, STYLE_PRESETS };
