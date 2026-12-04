// ==========================================
// COMMAND: AUDIO FX & VOICE CHANGER (FFmpeg Lokal)
// ==========================================
const audioService = require('../services/audio.service');
const { handleUserError } = require('../utils/error-handler');

const EFFECT_COMMANDS = Object.keys(audioService.EFFECTS).map(k => `,${k}`);

function extractTargetAudioOrVideo(ctx) {
    const { msg, msgType, isQuoted, quotedMsg, quotedType } = ctx;
    if (isQuoted && (quotedType === 'audioMessage' || quotedType === 'videoMessage' || quotedType === 'ptvMessage')) {
        const type = quotedType === 'audioMessage' ? 'audio' : 'video';
        const node = quotedMsg?.[quotedType];
        return { node, type, ext: type === 'audio' ? 'ogg' : 'mp4' };
    }
    if (msgType === 'audioMessage' || msgType === 'videoMessage' || msgType === 'ptvMessage') {
        const type = msgType === 'audioMessage' ? 'audio' : 'video';
        const node = ctx.normalizedMessage?.[msgType] || msg.message?.[msgType];
        return { node, type, ext: type === 'audio' ? 'ogg' : 'mp4' };
    }
    return null;
}

async function handle(ctx) {
    const { sock, msg, from, textClean, textLower, reply, downloadMediaBaileys } = ctx;
    const cmd = textLower.split(/\s+/)[0];

    const isEffect = EFFECT_COMMANDS.includes(cmd);
    const isCut = cmd === ',cut';
    const isToMp3 = cmd === ',tomp3';
    const isToVn = cmd === ',tovn';

    if (!isEffect && !isCut && !isToMp3 && !isToVn) return false;

    const target = extractTargetAudioOrVideo(ctx);
    if (!target || !target.node) {
        await reply(`🎧 Reply atau kirim audio/VN/video dengan caption *${cmd}*!`);
        return true;
    }

    try {
        const inputBuffer = await downloadMediaBaileys(target.node, target.type);

        if (isCut) {
            const args = textClean.split(/\s+/).slice(1);
            if (args.length < 2) {
                await reply('✂️ Format: *,cut <mulai> <durasi>*\nContoh: *,cut 00:15 20* (potong mulai detik ke-15 sepanjang 20 detik).');
                return true;
            }
            const res = await audioService.cutAudio(inputBuffer, args[0], args[1], target.ext);
            await sock.sendMessage(from, { audio: res.buffer, mimetype: res.mimetype, ptt: false }, { quoted: msg });
            return true;
        }

        if (isToMp3) {
            const res = await audioService.toMp3(inputBuffer, target.ext);
            await sock.sendMessage(from, { audio: res.buffer, mimetype: res.mimetype, ptt: false }, { quoted: msg });
            return true;
        }

        if (isToVn) {
            const res = await audioService.toVoiceNote(inputBuffer, target.ext);
            await sock.sendMessage(from, { audio: res.buffer, mimetype: res.mimetype, ptt: true }, { quoted: msg });
            return true;
        }

        const effectKey = cmd.slice(1);
        const res = await audioService.applyEffect(inputBuffer, effectKey, target.ext);
        const asPtt = target.type === 'audio' && Boolean(target.node?.ptt);
        await sock.sendMessage(from, { audio: res.buffer, mimetype: res.mimetype, ptt: asPtt }, { quoted: msg });
    } catch (err) {
        await reply(handleUserError(`AUDIO FX:${cmd}`, err, '❌ Nn... Gagal memproses audio. Pastikan file audio valid lalu coba lagi.'));
    }
    return true;
}

module.exports = { handle };
