const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const webpmux = require('node-webpmux');
const sharp = require('sharp');
const { resolveFfmpegLocation } = require('../services/downloader.service');

async function tambahMetadataStiker(bufferWebp, packName, authorName) {
    const img = new webpmux.Image();
    await img.load(bufferWebp);

    // Format JSON wajib standar WhatsApp
    const jsonMeta = {
        "sticker-pack-id": "ShirokoSystem",
        "sticker-pack-name": packName,
        "sticker-pack-publisher": authorName,
        "emojis": ["🐺", "✨"]
    };

    // Header byte khusus untuk format EXIF WEBP
    const exifAttr = Buffer.from([0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
    const jsonBuff = Buffer.from(JSON.stringify(jsonMeta), "utf-8");
    const exif = Buffer.concat([exifAttr, jsonBuff]);
    exif.writeUIntLE(jsonBuff.length, 14, 4);

    img.exif = exif;
    return await img.save(null); // Kembalikan sebagai buffer yang sudah disuntik
}

async function imageToStickerBuffer(inputBuffer, options = {}) {
    const packName = options.packName || 'Dibuat oleh';
    const authorName = options.authorName || 'Bot Shiroko';
    const animated = options.animated === true;
    const quality = Number(options.quality || 82);
    const fit = options.fit || 'cover';

    const sharpOpts = animated ? { animated: true, pages: -1 } : undefined;
    const webpBuffer = await sharp(inputBuffer, sharpOpts)
        .resize(512, 512, {
            fit,
            position: options.position || 'centre',
            background: options.background || { r: 0, g: 0, b: 0, alpha: 0 }
        })
        .webp({ quality })
        .toBuffer();

    return tambahMetadataStiker(webpBuffer, packName, authorName);
}

async function stickerWebpToPngBuffer(webpBuffer) {
    return sharp(webpBuffer).png({ quality: 100 }).toBuffer();
}

function isAnimatedWebp(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 21) return false;
    try {
        const riff = buffer.subarray(0, 4).toString('ascii');
        const webp = buffer.subarray(8, 12).toString('ascii');
        if (riff !== 'RIFF' || webp !== 'WEBP') return false;
        if (buffer.subarray(12, 16).toString('ascii') === 'VP8X' && (buffer[20] & 0x02) !== 0) {
            return true;
        }
        return buffer.includes(Buffer.from('ANIM')) || buffer.includes(Buffer.from('ANMF'));
    } catch {
        return false;
    }
}

function runFfmpeg(args, timeoutMs = 45000) {
    const ffmpegBin = resolveFfmpegLocation() || 'ffmpeg';
    return new Promise((resolve, reject) => {
        execFile(
            ffmpegBin,
            args,
            { timeout: timeoutMs, maxBuffer: 10 * 1024 * 1024 },
            (err, stdout, stderr) => {
                if (err) {
                    const detail = String(stderr || err.message || 'FFmpeg gagal dijalankan').trim();
                    const wrapped = new Error(detail);
                    wrapped.stderr = stderr;
                    wrapped.cause = err;
                    return reject(wrapped);
                }
                resolve({ stdout: stdout || '', stderr: stderr || '' });
            }
        );
    });
}

function makeTempFilePath(prefix, ext) {
    const id = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    return path.join(os.tmpdir(), `${prefix}_${id}.${ext}`);
}

async function cleanupFiles(paths) {
    for (const filePath of paths) {
        if (!filePath) continue;
        try {
            if (fs.existsSync(filePath)) await fs.promises.unlink(filePath);
        } catch {}
    }
}

const DEFAULT_MAX_ANIM_WEBP_BYTES = 480 * 1024;
const DEFAULT_MAX_AUDIO_SECONDS = 30;

async function encodeAnimatedWebpWithLadder(inPath, outPath, presets, maxSize) {
    const targetBytes = Math.max(64 * 1024, maxSize - 512);
    let smallestBuffer = null;
    for (const preset of presets) {
        const vf = `fps=${preset.fps},scale=${preset.size}:${preset.size}:flags=lanczos:force_original_aspect_ratio=increase,crop=${preset.size}:${preset.size},format=rgba,setsar=1`;
        await runFfmpeg([
            '-hide_banner',
            '-loglevel', 'error',
            '-y',
            '-i', inPath,
            '-vcodec', 'libwebp',
            '-vf', vf,
            '-lossless', '0',
            '-compression_level', '6',
            '-q:v', String(preset.q),
            '-loop', '0',
            '-preset', 'default',
            '-an',
            '-t', String(preset.t),
            outPath
        ], 45000);

        if (fs.existsSync(outPath)) {
            const candidate = await fs.promises.readFile(outPath);
            if (candidate.length > 0 && (!smallestBuffer || candidate.length < smallestBuffer.length)) {
                smallestBuffer = candidate;
            }
            if (candidate.length > 0 && candidate.length <= targetBytes) {
                return candidate;
            }
        }
    }
    return smallestBuffer;
}

async function compressAnimatedWebp(webpBuffer, maxSize = DEFAULT_MAX_ANIM_WEBP_BYTES, options = {}) {
    const forceSquare = options.forceSquare === true;
    const maxSeconds = Number(options.maxSeconds) > 0 ? Number(options.maxSeconds) : 10;
    if (!Buffer.isBuffer(webpBuffer) || (!forceSquare && webpBuffer.length <= maxSize)) return webpBuffer;
    const inPath = makeTempFilePath('saudio_anim_in', 'webp');
    const outPath = makeTempFilePath('saudio_anim_out', 'webp');
    try {
        await fs.promises.writeFile(inPath, webpBuffer);
        const compressed = await encodeAnimatedWebpWithLadder(
            inPath,
            outPath,
            [
                { size: 240, fps: 24, q: 25, t: maxSeconds },
                { size: 160, fps: 24, q: 18, t: maxSeconds },
                { size: 192, fps: 15, q: 20, t: maxSeconds },
                { size: 160, fps: 12, q: 15, t: maxSeconds }
            ],
            maxSize
        );
        if (compressed && compressed.length > 0) return compressed;
    } catch {
        // Kembalikan buffer awal bila ffmpeg pada platform ini gagal men-decode WebP animasi.
    } finally {
        await cleanupFiles([inPath, outPath]);
    }
    return webpBuffer;
}

async function videoToStickerBuffer(videoBuffer, options = {}) {
    if (!Buffer.isBuffer(videoBuffer) || videoBuffer.length === 0) {
        throw new Error('Buffer video kosong.');
    }
    const packName = options.packName || 'Dibuat oleh';
    const authorName = options.authorName || 'Bot Shiroko';
    const maxSeconds = Number(options.maxSeconds) > 0 ? Number(options.maxSeconds) : 10;
    const maxSize = Number(options.maxSize) > 0 ? Number(options.maxSize) : DEFAULT_MAX_ANIM_WEBP_BYTES;

    const inPath = makeTempFilePath('saudio_vid_in', 'mp4');
    const outPath = makeTempFilePath('saudio_vid_out', 'webp');
    try {
        await fs.promises.writeFile(inPath, videoBuffer);
        const webpBuffer = await encodeAnimatedWebpWithLadder(
            inPath,
            outPath,
            [
                { size: 320, fps: 24, q: 35, t: maxSeconds },
                { size: 240, fps: 24, q: 25, t: maxSeconds },
                { size: 160, fps: 24, q: 18, t: maxSeconds },
                { size: 192, fps: 15, q: 20, t: maxSeconds },
                { size: 160, fps: 12, q: 15, t: maxSeconds }
            ],
            maxSize
        );

        if (!webpBuffer || webpBuffer.length === 0) {
            throw new Error('Gagal mengonversi video menjadi stiker WebP.');
        }

        try {
            return await tambahMetadataStiker(webpBuffer, packName, authorName);
        } catch {
            return webpBuffer;
        }
    } finally {
        await cleanupFiles([inPath, outPath]);
    }
}

function parseDurationFromFfmpegStderr(stderrText, maxSeconds) {
    const matches = [...String(stderrText || '').matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)];
    if (!matches.length) return 1;
    const last = matches[matches.length - 1];
    const hours = Number(last[1]) || 0;
    const minutes = Number(last[2]) || 0;
    const seconds = Number(last[3]) || 0;
    const total = hours * 3600 + minutes * 60 + seconds;
    const rounded = Math.max(1, Math.round(total));
    return Number(maxSeconds) > 0 ? Math.min(Math.ceil(maxSeconds), rounded) : rounded;
}

async function convertAudioToOpusBuffer(inputBuffer, options = {}) {
    if (!Buffer.isBuffer(inputBuffer) || inputBuffer.length === 0) {
        throw new Error('Buffer audio kosong.');
    }
    const maxSeconds = Number(options.maxSeconds) > 0 ? Number(options.maxSeconds) : DEFAULT_MAX_AUDIO_SECONDS;

    const inPath = makeTempFilePath('saudio_aud_in', 'bin');
    const outPath = makeTempFilePath('saudio_aud_out', 'ogg');
    try {
        await fs.promises.writeFile(inPath, inputBuffer);
        const { stderr } = await runFfmpeg([
            '-hide_banner',
            '-y',
            '-i', inPath,
            '-vn',
            '-map_metadata', '-1',
            '-af', 'aresample=async=1:first_pts=0',
            '-c:a', 'libopus',
            '-application', 'voip',
            '-b:a', '24k',
            '-vbr', 'on',
            '-compression_level', '10',
            '-ar', '48000',
            '-ac', '1',
            '-t', String(maxSeconds),
            outPath
        ], 45000);

        const opusBuffer = await fs.promises.readFile(outPath);
        if (!opusBuffer || opusBuffer.length === 0) {
            throw new Error('Gagal mengonversi audio menjadi OGG Opus.');
        }
        return {
            buffer: opusBuffer,
            seconds: parseDurationFromFfmpegStderr(stderr, maxSeconds)
        };
    } catch (err) {
        const msg = String(err.stderr || err.message || '');
        if (/does not contain any stream|matches no streams/i.test(msg)) {
            throw new Error('Media tidak memiliki track audio.');
        }
        throw err;
    } finally {
        await cleanupFiles([inPath, outPath]);
    }
}

async function extractStickerPngThumb(webpBuffer, size = 64) {
    return sharp(webpBuffer)
        .resize(size, size, { fit: 'inside' })
        .png()
        .toBuffer();
}

module.exports = {
    tambahMetadataStiker,
    imageToStickerBuffer,
    stickerWebpToPngBuffer,
    isAnimatedWebp,
    runFfmpeg,
    compressAnimatedWebp,
    videoToStickerBuffer,
    convertAudioToOpusBuffer,
    extractStickerPngThumb
};
