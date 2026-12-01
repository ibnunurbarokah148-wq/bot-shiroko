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
const MAX_SAUDIO_INPUT_BYTES = 2 * 1024 * 1024;
const MAX_SAUDIO_VIDEO_SECONDS = 25;

function parseDurationHeaderFromStderr(stderrText) {
    const match = String(stderrText || '').match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/i);
    if (!match) return null;
    const hours = Number(match[1]) || 0;
    const minutes = Number(match[2]) || 0;
    const seconds = Number(match[3]) || 0;
    const total = hours * 3600 + minutes * 60 + seconds;
    return Number.isFinite(total) && total > 0 ? total : null;
}

async function probeMediaDurationSeconds(inputBuffer) {
    if (!Buffer.isBuffer(inputBuffer) || inputBuffer.length === 0) return null;
    const inPath = makeTempFilePath('saudio_probe', 'bin');
    const ffmpegBin = resolveFfmpegLocation() || 'ffmpeg';
    try {
        await fs.promises.writeFile(inPath, inputBuffer);
        const stderr = await new Promise((resolve) => {
            execFile(
                ffmpegBin,
                ['-hide_banner', '-i', inPath],
                { timeout: 15000, maxBuffer: 4 * 1024 * 1024 },
                (_err, _stdout, errOut) => resolve(String(errOut || ''))
            );
        });
        return parseDurationHeaderFromStderr(stderr);
    } catch {
        return null;
    } finally {
        await cleanupFiles([inPath]);
    }
}

async function compressVideoUnderLimit(videoBuffer, options = {}) {
    if (!Buffer.isBuffer(videoBuffer) || videoBuffer.length === 0) {
        throw new Error('Buffer video kosong.');
    }
    const maxBytes = Number(options.maxBytes) > 0 ? Number(options.maxBytes) : MAX_SAUDIO_INPUT_BYTES;
    if (videoBuffer.length <= maxBytes) {
        return {
            buffer: videoBuffer,
            compressed: false,
            originalBytes: videoBuffer.length,
            finalBytes: videoBuffer.length
        };
    }

    const durationSec = Math.max(
        1,
        Number(options.durationSeconds) > 0
            ? Number(options.durationSeconds)
            : ((await probeMediaDurationSeconds(videoBuffer)) || 15)
    );

    // Target aman ~90% dari batas 2MB agar hasil pasti < maxBytes
    const targetBytes = Math.max(128 * 1024, Math.floor(maxBytes * 0.90));
    const totalKbps = Math.floor((targetBytes * 8) / (durationSec * 1000));

    const presets = [
        { maxDim: 480, fps: 24, audioKbps: 64, videoKbps: Math.max(120, Math.min(900, totalKbps - 72)) },
        { maxDim: 360, fps: 20, audioKbps: 48, videoKbps: Math.max(96, Math.min(600, Math.floor((totalKbps - 56) * 0.72))) },
        { maxDim: 280, fps: 15, audioKbps: 32, videoKbps: Math.max(64, Math.min(350, Math.floor((totalKbps - 40) * 0.50))) },
        { maxDim: 240, fps: 12, audioKbps: 24, videoKbps: Math.max(48, Math.min(200, Math.floor((totalKbps - 32) * 0.35))) }
    ];

    const inPath = makeTempFilePath('saudio_vid_cmp_in', 'mp4');
    const outPath = makeTempFilePath('saudio_vid_cmp_out', 'mp4');
    let smallestBuffer = null;

    try {
        await fs.promises.writeFile(inPath, videoBuffer);
        for (const preset of presets) {
            const vf = `fps=${preset.fps},scale='min(${preset.maxDim},iw)':-2:flags=lanczos,scale=trunc(iw/2)*2:trunc(ih/2)*2`;
            await runFfmpeg([
                '-hide_banner',
                '-loglevel', 'error',
                '-y',
                '-i', inPath,
                '-map', '0:v:0',
                '-map', '0:a?',
                '-vf', vf,
                '-c:v', 'libx264',
                '-preset', 'veryfast',
                '-pix_fmt', 'yuv420p',
                '-b:v', `${preset.videoKbps}k`,
                '-maxrate', `${Math.ceil(preset.videoKbps * 1.25)}k`,
                '-bufsize', `${Math.ceil(preset.videoKbps * 2)}k`,
                '-c:a', 'aac',
                '-b:a', `${preset.audioKbps}k`,
                '-ac', '1',
                '-movflags', '+faststart',
                outPath
            ], 60000);

            if (fs.existsSync(outPath)) {
                const candidate = await fs.promises.readFile(outPath);
                if (candidate.length > 0 && (!smallestBuffer || candidate.length < smallestBuffer.length)) {
                    smallestBuffer = candidate;
                }
                if (candidate.length > 0 && candidate.length < maxBytes) {
                    return {
                        buffer: candidate,
                        compressed: true,
                        originalBytes: videoBuffer.length,
                        finalBytes: candidate.length
                    };
                }
            }
        }

        if (smallestBuffer && smallestBuffer.length < maxBytes) {
            return {
                buffer: smallestBuffer,
                compressed: true,
                originalBytes: videoBuffer.length,
                finalBytes: smallestBuffer.length
            };
        }
        throw new Error('Gagal mengompres video hingga di bawah 2 MB.');
    } finally {
        await cleanupFiles([inPath, outPath]);
    }
}

async function compressMediaBufferUnderLimit(inputBuffer, kind, options = {}) {
    if (!Buffer.isBuffer(inputBuffer) || inputBuffer.length === 0) {
        throw new Error('Buffer media kosong.');
    }
    const maxBytes = Number(options.maxBytes) > 0 ? Number(options.maxBytes) : MAX_SAUDIO_INPUT_BYTES;
    if (inputBuffer.length <= maxBytes) {
        return {
            buffer: inputBuffer,
            compressed: false,
            originalBytes: inputBuffer.length,
            finalBytes: inputBuffer.length
        };
    }

    if (kind === 'video') {
        return compressVideoUnderLimit(inputBuffer, { ...options, maxBytes });
    }

    if (kind === 'image') {
        const steps = [
            { size: 1024, quality: 80 },
            { size: 768, quality: 70 },
            { size: 512, quality: 65 },
            { size: 512, quality: 45 }
        ];
        let smallest = null;
        for (const step of steps) {
            const candidate = await sharp(inputBuffer)
                .resize(step.size, step.size, { fit: 'inside', withoutEnlargement: true })
                .webp({ quality: step.quality })
                .toBuffer();
            if (!smallest || candidate.length < smallest.length) smallest = candidate;
            if (candidate.length < maxBytes) {
                return {
                    buffer: candidate,
                    compressed: true,
                    originalBytes: inputBuffer.length,
                    finalBytes: candidate.length
                };
            }
        }
        if (smallest && smallest.length < maxBytes) {
            return { buffer: smallest, compressed: true, originalBytes: inputBuffer.length, finalBytes: smallest.length };
        }
        throw new Error('Gagal mengompres gambar hingga di bawah 2 MB.');
    }

    if (kind === 'sticker') {
        if (isAnimatedWebp(inputBuffer)) {
            const compressed = await compressAnimatedWebp(inputBuffer, Math.min(DEFAULT_MAX_ANIM_WEBP_BYTES, maxBytes - 1024), {
                maxSeconds: MAX_SAUDIO_VIDEO_SECONDS
            });
            if (compressed && compressed.length < maxBytes) {
                return { buffer: compressed, compressed: true, originalBytes: inputBuffer.length, finalBytes: compressed.length };
            }
        } else {
            return compressMediaBufferUnderLimit(inputBuffer, 'image', { ...options, maxBytes });
        }
        throw new Error('Gagal mengompres stiker hingga di bawah 2 MB.');
    }

    if (kind === 'audio') {
        const inPath = makeTempFilePath('saudio_aud_cmp_in', 'bin');
        const outPath = makeTempFilePath('saudio_aud_cmp_out', 'ogg');
        try {
            await fs.promises.writeFile(inPath, inputBuffer);
            for (const kbps of [24, 16, 12]) {
                await runFfmpeg([
                    '-hide_banner',
                    '-loglevel', 'error',
                    '-y',
                    '-i', inPath,
                    '-vn',
                    '-c:a', 'libopus',
                    '-application', 'voip',
                    '-b:a', `${kbps}k`,
                    '-ar', '48000',
                    '-ac', '1',
                    outPath
                ], 45000);
                if (fs.existsSync(outPath)) {
                    const candidate = await fs.promises.readFile(outPath);
                    if (candidate.length > 0 && candidate.length < maxBytes) {
                        return {
                            buffer: candidate,
                            compressed: true,
                            originalBytes: inputBuffer.length,
                            finalBytes: candidate.length
                        };
                    }
                }
            }
            throw new Error('Gagal mengompres audio hingga di bawah 2 MB.');
        } finally {
            await cleanupFiles([inPath, outPath]);
        }
    }

    return { buffer: inputBuffer, compressed: false, originalBytes: inputBuffer.length, finalBytes: inputBuffer.length };
}

function buildAnimatedWebpPresets(maxSeconds, durationSeconds = 10, startCompact = false) {
    const t = Number(maxSeconds) > 0 ? Number(maxSeconds) : MAX_SAUDIO_VIDEO_SECONDS;
    const dur = Number(durationSeconds) > 0 ? Math.min(t, Number(durationSeconds)) : Math.min(t, 10);

    if (dur > 16) {
        return [
            { size: 160, fps: 24, q: 16, t, cl: 4, denoise: true },
            { size: 144, fps: 24, q: 14, t, cl: 4, denoise: true },
            { size: 128, fps: 24, q: 12, t, cl: 4, denoise: true },
            { size: 112, fps: 24, q: 10, t, cl: 4, denoise: true },
            { size: 96, fps: 24, q: 8, t, cl: 4, denoise: true },
            { size: 112, fps: 18, q: 10, t, cl: 6, denoise: true },
            { size: 96, fps: 15, q: 8, t, cl: 6, denoise: true },
            { size: 96, fps: 10, q: 6, t, cl: 6, denoise: true, blur: 0.6 },
            { size: 96, fps: 6, q: 5, t, cl: 6, denoise: true, blur: 0.8 }
        ];
    }

    if (dur > 10) {
        return [
            { size: 192, fps: 24, q: 20, t, cl: 4 },
            { size: 160, fps: 24, q: 16, t, cl: 4, denoise: true },
            { size: 144, fps: 24, q: 14, t, cl: 4, denoise: true },
            { size: 128, fps: 24, q: 12, t, cl: 4, denoise: true },
            { size: 112, fps: 24, q: 10, t, cl: 4, denoise: true },
            { size: 112, fps: 18, q: 10, t, cl: 6, denoise: true },
            { size: 96, fps: 15, q: 8, t, cl: 6, denoise: true },
            { size: 96, fps: 10, q: 6, t, cl: 6, denoise: true, blur: 0.6 }
        ];
    }

    const shortPresets = [
        { size: 320, fps: 24, q: 35, t, cl: 4 },
        { size: 240, fps: 24, q: 25, t, cl: 4 },
        { size: 192, fps: 24, q: 22, t, cl: 4 },
        { size: 160, fps: 24, q: 18, t, cl: 4 },
        { size: 144, fps: 24, q: 14, t, cl: 4, denoise: true },
        { size: 128, fps: 24, q: 12, t, cl: 4, denoise: true },
        { size: 112, fps: 18, q: 10, t, cl: 6, denoise: true },
        { size: 96, fps: 12, q: 8, t, cl: 6, denoise: true }
    ];
    return startCompact ? shortPresets.slice(1) : shortPresets;
}

async function encodeAnimatedWebpWithLadder(inPath, outPath, presets, maxSize) {
    const targetBytes = Math.max(64 * 1024, maxSize - 2048);
    let smallestBuffer = null;
    for (const preset of presets) {
        const vfParts = [
            `fps=${preset.fps}`,
            `scale=${preset.size}:${preset.size}:flags=lanczos:force_original_aspect_ratio=increase`,
            `crop=${preset.size}:${preset.size}`
        ];
        if (preset.denoise) {
            vfParts.push('hqdn3d=4:3:6:4');
        }
        if (preset.blur) {
            vfParts.push(`gblur=sigma=${preset.blur}`);
        }
        vfParts.push('format=rgba', 'setsar=1');
        const vf = vfParts.join(',');

        await runFfmpeg([
            '-hide_banner',
            '-loglevel', 'error',
            '-y',
            '-i', inPath,
            '-vcodec', 'libwebp',
            '-vf', vf,
            '-lossless', '0',
            '-compression_level', String(preset.cl ?? 4),
            '-q:v', String(preset.q),
            '-loop', '0',
            '-preset', 'default',
            '-an',
            '-t', String(preset.t),
            outPath
        ], 60000);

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
    const maxSeconds = Number(options.maxSeconds) > 0 ? Number(options.maxSeconds) : MAX_SAUDIO_VIDEO_SECONDS;
    if (!Buffer.isBuffer(webpBuffer) || (!forceSquare && webpBuffer.length <= maxSize)) return webpBuffer;
    const inPath = makeTempFilePath('saudio_anim_in', 'webp');
    const outPath = makeTempFilePath('saudio_anim_out', 'webp');
    try {
        await fs.promises.writeFile(inPath, webpBuffer);
        const presets = buildAnimatedWebpPresets(maxSeconds, options.durationSeconds || maxSeconds, true);
        const compressed = await encodeAnimatedWebpWithLadder(
            inPath,
            outPath,
            presets,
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
    const maxSeconds = Number(options.maxSeconds) > 0 ? Number(options.maxSeconds) : MAX_SAUDIO_VIDEO_SECONDS;
    const maxSize = Number(options.maxSize) > 0 ? Number(options.maxSize) : DEFAULT_MAX_ANIM_WEBP_BYTES;
    const durationSeconds = Number(options.durationSeconds) > 0
        ? Number(options.durationSeconds)
        : ((await probeMediaDurationSeconds(videoBuffer)) || Math.min(maxSeconds, 10));

    const inPath = makeTempFilePath('saudio_vid_in', 'mp4');
    const outPath = makeTempFilePath('saudio_vid_out', 'webp');
    try {
        await fs.promises.writeFile(inPath, videoBuffer);
        const presets = buildAnimatedWebpPresets(maxSeconds, durationSeconds, false);
        const webpBuffer = await encodeAnimatedWebpWithLadder(
            inPath,
            outPath,
            presets,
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

async function imageToCircleStickerBuffer(inputBuffer, options = {}) {
    const packName = options.packName || 'Dibuat oleh';
    const authorName = options.authorName || 'Bot Shiroko';
    const quality = Number(options.quality || 86);
    const circleSvg = Buffer.from('<svg width="512" height="512" xmlns="http://www.w3.org/2000/svg"><circle cx="256" cy="256" r="252" fill="#fff"/></svg>');
    const webpBuffer = await sharp(inputBuffer)
        .resize(512, 512, { fit: 'cover', position: 'centre' })
        .ensureAlpha()
        .composite([{ input: circleSvg, blend: 'dest-in' }])
        .webp({ quality })
        .toBuffer();
    return tambahMetadataStiker(webpBuffer, packName, authorName);
}

module.exports = {
    DEFAULT_MAX_ANIM_WEBP_BYTES,
    MAX_SAUDIO_INPUT_BYTES,
    MAX_SAUDIO_VIDEO_SECONDS,
    tambahMetadataStiker,
    imageToStickerBuffer,
    imageToCircleStickerBuffer,
    stickerWebpToPngBuffer,
    isAnimatedWebp,
    runFfmpeg,
    probeMediaDurationSeconds,
    compressVideoUnderLimit,
    compressMediaBufferUnderLimit,
    compressAnimatedWebp,
    videoToStickerBuffer,
    convertAudioToOpusBuffer,
    extractStickerPngThumb
};
