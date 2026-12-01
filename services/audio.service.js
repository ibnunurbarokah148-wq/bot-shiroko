// ==========================================
// AUDIO SERVICE — FFmpeg Local Audio Effects & Converter
// ==========================================
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { resolveFfmpegLocation } = require('./downloader.service');

const MAX_INPUT_BYTES = 25 * 1024 * 1024;
const FFMPEG_TIMEOUT_MS = 60 * 1000;

const EFFECTS = {
    nightcore: { label: 'Nightcore', filter: 'asetrate=44100*1.25,aresample=44100,atempo=1.06' },
    bass: { label: 'Bass Boost', filter: 'equalizer=f=94:width_type=o:width=2:g=18' },
    slow: { label: 'Slowed', filter: 'atempo=0.8' },
    fast: { label: 'Fast (1.35x)', filter: 'atempo=1.35' },
    '8d': { label: '8D Surround', filter: 'apulsator=hz=0.125' },
    robot: { label: 'Robot', filter: "afftfilt=real='hypot(re,im)*sin(0)':imag='hypot(re,im)*cos(0)':win_size=512:overlap=0.75" },
    chipmunk: { label: 'Chipmunk / Tupai', filter: 'asetrate=44100*1.5,aresample=44100' },
    tupai: { label: 'Chipmunk / Tupai', filter: 'asetrate=44100*1.5,aresample=44100' },
    deep: { label: 'Deep Voice', filter: 'asetrate=44100*0.75,aresample=44100' },
    reverse: { label: 'Reverse', filter: 'areverse' },
    echo: { label: 'Echo', filter: 'aecho=0.8:0.9:500:0.4' },
    reverb: { label: 'Reverb', filter: 'aecho=0.8:0.88:60:0.4' },
    earrape: { label: 'Earrape', filter: 'volume=12dB,acrusher=level_in=4:level_out=8:bits=8:mode=log:aa=1' },
    chorus: { label: 'Chorus', filter: 'chorus=0.7:0.9:55:0.4:0.25:2' },
    flanger: { label: 'Flanger', filter: 'flanger' },
    tremolo: { label: 'Tremolo', filter: 'tremolo=f=5:d=0.8' },
    distortion: { label: 'Distortion', filter: 'acrusher=level_in=8:level_out=18:bits=8:mode=log:aa=1' },
    pitch: { label: 'Pitch Up', filter: 'asetrate=44100*1.15,aresample=44100' },
    apulsator: { label: 'Auto Pulsator', filter: 'apulsator=hz=0.25' },
    blown: { label: 'Blown Bass', filter: 'acrusher=.1:1:64:0:log' },
    smooth: { label: 'Smooth Lo-Fi', filter: 'lowpass=f=4500,acompressor=threshold=-20dB:ratio=3:attack=20:release=250' },
    fat: { label: 'Fat Warm', filter: 'equalizer=f=120:width_type=o:width=2:g=10,aecho=0.8:0.88:40:0.3' }
};

function runFfmpeg(args) {
    const ffmpegBin = resolveFfmpegLocation() || 'ffmpeg';
    return new Promise((resolve, reject) => {
        execFile(ffmpegBin, args, { timeout: FFMPEG_TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024, windowsHide: true }, (err, _stdout, stderr) => {
            if (err) {
                return reject(new Error(`FFmpeg gagal: ${String(stderr || err.message).slice(-350)}`));
            }
            resolve();
        });
    });
}

function validateInputBuffer(buffer) {
    if (!Buffer.isBuffer(buffer) || !buffer.length) throw new Error('Buffer audio/video kosong.');
    if (buffer.length > MAX_INPUT_BYTES) throw new Error('Ukuran media melebihi batas 25 MB.');
}

async function processWithTemp(buffer, inputExt, outputExt, buildArgs) {
    validateInputBuffer(buffer);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiroko-audiofx-'));
    const inPath = path.join(dir, `in.${inputExt || 'bin'}`);
    const outPath = path.join(dir, `out.${outputExt || 'mp3'}`);
    try {
        fs.writeFileSync(inPath, buffer);
        await runFfmpeg(buildArgs(inPath, outPath));
        const result = fs.readFileSync(outPath);
        if (!result.length) throw new Error('Output audio kosong.');
        return result;
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

async function applyEffect(buffer, effectKey, inputExt = 'ogg') {
    const def = EFFECTS[String(effectKey || '').toLowerCase()];
    if (!def) throw new Error(`Efek "${effectKey}" tidak dikenal.`);
    const outBuffer = await processWithTemp(buffer, inputExt, 'mp3', (inPath, outPath) => [
        '-y', '-i', inPath, '-vn', '-af', def.filter, '-b:a', '128k', outPath
    ]);
    return { buffer: outBuffer, label: def.label, mimetype: 'audio/mpeg' };
}

function parseTimeArg(val) {
    const raw = String(val || '').trim();
    if (/^\d+(?:\.\d+)?$/.test(raw)) return Number(raw);
    const m = raw.match(/^(\d{1,2}):([0-5]?\d(?:\.\d+)?)$/);
    if (m) return Number(m[1]) * 60 + Number(m[2]);
    return NaN;
}

async function cutAudio(buffer, startRaw, durationRaw, inputExt = 'ogg') {
    const startSec = parseTimeArg(startRaw);
    const durSec = parseTimeArg(durationRaw);
    if (!Number.isFinite(startSec) || startSec < 0) throw new Error('Waktu mulai tidak valid (contoh: 00:10 atau 10).');
    if (!Number.isFinite(durSec) || durSec <= 0 || durSec > 600) throw new Error('Durasi potong harus 1 - 600 detik.');

    const outBuffer = await processWithTemp(buffer, inputExt, 'mp3', (inPath, outPath) => [
        '-y', '-ss', String(startSec), '-t', String(durSec), '-i', inPath, '-vn', '-b:a', '128k', outPath
    ]);
    return { buffer: outBuffer, mimetype: 'audio/mpeg', startSec, durSec };
}

async function toMp3(buffer, inputExt = 'mp4') {
    const outBuffer = await processWithTemp(buffer, inputExt, 'mp3', (inPath, outPath) => [
        '-y', '-i', inPath, '-vn', '-acodec', 'libmp3lame', '-b:a', '192k', outPath
    ]);
    return { buffer: outBuffer, mimetype: 'audio/mpeg' };
}

async function toVoiceNote(buffer, inputExt = 'mp3') {
    const outBuffer = await processWithTemp(buffer, inputExt, 'ogg', (inPath, outPath) => [
        '-y', '-i', inPath, '-vn', '-c:a', 'libopus', '-b:a', '64k', '-vbr', 'on', '-application', 'voip', outPath
    ]);
    return { buffer: outBuffer, mimetype: 'audio/ogg; codecs=opus' };
}

module.exports = {
    EFFECTS,
    applyEffect,
    cutAudio,
    toMp3,
    toVoiceNote,
    parseTimeArg
};
