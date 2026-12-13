/**
 * Name : Poster Music 3  support video
 * Bot  : Alya Ai
 * Creator : Sinjuganteng
 * Usage :
 *       .postermusic3 teks | judul lagu
 *   - Video animasi (default 8s, maks 20s):
 *       .postermusic3vid teks | judul lagu
 *       .postermusic3vid 6s teks | judul lagu
 *   - Judul lagu boleh "judul - artis 
**/
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import { once } from 'node:events'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const BASE_W = 1080
const BASE_H = 1920
const VIDEO_W = 720
const VIDEO_H = 1280
const VIDEO_FPS = 24
const DEFAULT_DURATION = 8
const MIN_DURATION = 3
const MAX_DURATION = 20
const MAX_BYTES = 12 * 1024 * 1024
const MAX_TEXT = 140
const MAX_SONG = 80
const REMOVEBG_TIMEOUT = 20000
const CACHE_MAX = 24

const ZX = 44
const ZW = 992
const ZTOP = 66
const MAXF = 310
const CARD_X = 46
const CARD_Y = 904
const CARD_W = 988
const CARD_H = 488
const CARD_R = 86
const CARD_PAD = 150
const TEXT_GAP = 44
const ZH = CARD_Y - TEXT_GAP - ZTOP
const TILTS = [0.016, -0.022, 0.012, -0.019, 0.021, -0.014, 0.017, -0.02, 0.013]

const FONT_BASE = 'https://cdn.jsdelivr.net/npm/@fontsource/inter@5.0.8/files/'
const F = { black: 'PM3Black', bold: 'PM3Bold', reg: 'PM3Reg' }
const FONT_FILES = { black: 'inter-latin-900-normal', bold: 'inter-latin-700-normal', reg: 'inter-latin-400-normal' }
const STACK = f => `"${f}", "Inter", "Helvetica Neue", Arial, sans-serif`

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v))
const mix = (a, b, t) => a + (b - a) * t
const easeOutQuint = t => 1 - Math.pow(1 - clamp(t), 5)
const easeInOutSine = t => 0.5 - 0.5 * Math.cos(clamp(t) * Math.PI)
const white = a => `rgba(255,255,255,${a})`
const tick = () => new Promise(r => setImmediate(r))

const handler = async (m, { sock, text, command, usedPrefix }) => {
    const { createCanvas, loadImage, GlobalFonts } = await import('@napi-rs/canvas')

    const chat = m.chat || m.key?.remoteJid
    const sender = m.sender || m.key?.participant || chat
    const lockKey = `${chat}|${sender}`
    const prefix = usedPrefix || '.'
    const cmdName = String(command || String(m.text || '').trim().split(/\s+/)[0] || '').replace(/^[^a-z0-9]+/i, '').toLowerCase()
    const isVideo = /vid/.test(cmdName)

    const say = t => sock.sendMessage(chat, { text: t }, { quoted: m })
    const react = async emoji => {
        try { await sock.sendMessage(chat, { react: { text: emoji, key: m.key } }) } catch {}
    }

    const usage =
        `Format:\n` +
        `• ${prefix}postermusic3 teks | judul lagu\n` +
        `• ${prefix}postermusic3vid teks | judul lagu\n` +
        `• ${prefix}postermusic3vid 6s teks | judul lagu\n\n` +
        `Kirim atau reply foto bersama command. Judul lagu bisa "judul - artis". Video maksimal ${MAX_DURATION} detik.`

    let input = String(text ?? String(m.text || '').replace(/^\S+\s*/, '')).trim()
    let duration = DEFAULT_DURATION
    if (isVideo) {
        const dm = input.match(/^(\d{1,2}(?:[.,]\d+)?)\s*(?:s|dtk|detik|sec)\b\s*(.*)$/is)
        if (dm) {
            duration = clamp(parseFloat(dm[1].replace(',', '.')), MIN_DURATION, MAX_DURATION)
            input = dm[2].trim()
        }
    }

    const sep = input.indexOf('|')
    const clipWords = (str, max) => {
        if (str.length <= max) return str
        const cut = str.slice(0, max)
        const at = cut.lastIndexOf(' ')
        return (at > max * 0.6 ? cut.slice(0, at) : cut).trim()
    }
    const posterText = clipWords((sep >= 0 ? input.slice(0, sep) : '').replace(/\s+/g, ' ').trim(), MAX_TEXT)
    const songQuery = (sep >= 0 ? input.slice(sep + 1) : '').replace(/\s+/g, ' ').trim().slice(0, MAX_SONG)

    const isImage = msg => {
        if (!msg) return false
        const mime = msg.mimetype || msg.msg?.mimetype || ''
        return mime.startsWith('image/') || msg.mtype === 'imageMessage' || Boolean(msg.message?.imageMessage)
    }

    const target = m.quoted || m
    if (!isImage(target)) return say(`Kirim atau reply foto dulu ya.\n\n${usage}`)
    if (!posterText || !songQuery) return say(usage)
    if (active.has(lockKey)) return say('Tunggu proses sebelumnya selesai dulu ya.')

    const grab = async (url, ms = 12000) => {
        const res = await fetch(url, { signal: AbortSignal.timeout(ms) })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return Buffer.from(await res.arrayBuffer())
    }

    const resolveFfmpeg = async () => {
        if (handler.ffmpegBin) return handler.ffmpegBin
        try {
            const dl = await import('../../services/downloader.service.js')
            const resolveLoc = dl.resolveFfmpegLocation || dl.default?.resolveFfmpegLocation
            const loc = resolveLoc?.()
            if (loc) return (handler.ffmpegBin = loc)
        } catch {}
        if (process.env.FFMPEG_PATH) {
            try {
                await fs.access(process.env.FFMPEG_PATH)
                return (handler.ffmpegBin = process.env.FFMPEG_PATH)
            } catch {}
        }
        try {
            const mod = await import('ffmpeg-static')
            if (mod?.default) {
                await fs.access(mod.default)
                return (handler.ffmpegBin = mod.default)
            }
        } catch {}
        return (handler.ffmpegBin = 'ffmpeg')
    }

    const loadFont = async key => {
        const name = F[key]
        const file = FONT_FILES[key]
        const cachePath = path.join(os.tmpdir(), `pm3-${file}.woff`)
        try {
            const cached = await fs.readFile(cachePath)
            if (cached.length > 10000 && GlobalFonts.register(cached, name)) return true
        } catch {}
        for (const ext of ['woff', 'woff2']) {
            try {
                const buf = await grab(`${FONT_BASE}${file}.${ext}`, 30000)
                if (buf.length > 10000 && GlobalFonts.register(buf, name)) {
                    if (ext === 'woff') await fs.writeFile(cachePath, buf).catch(() => {})
                    return true
                }
            } catch {}
        }
        return false
    }

    const loadFonts = () => {
        if (!handler.fonts) {
            handler.fonts = Promise.all(Object.keys(F).map(loadFont)).then(r => {
                if (r.some(ok => !ok)) handler.fonts = null
                return r
            })
        }
        return handler.fonts
    }

    const getPhoto = async msg => {
        if (Number(msg.msg?.fileLength || 0) > MAX_BYTES) throw new Error('Ukuran foto maksimal 12 MB.')
        let buffer
        if (typeof msg.download === 'function') buffer = await msg.download()
        else if (typeof sock.downloadMediaMessage === 'function') buffer = await sock.downloadMediaMessage(msg)
        else throw new Error('Serializer bot tidak menyediakan fungsi download gambar.')
        if (!buffer?.length) throw new Error('Foto gagal diunduh.')
        if (buffer.length > MAX_BYTES) throw new Error('Ukuran foto maksimal 12 MB.')
        return Buffer.from(buffer)
    }

    const splitQuery = q => {
        const parts = q.split(/\s+[-–—]\s+/)
        return parts.length > 1 ? { title: parts[0].trim(), artist: parts.slice(1).join(' - ').trim() } : { title: q.trim(), artist: '' }
    }

    const lookup = async query => {
        const manual = splitQuery(query)
        const term = encodeURIComponent(query.replace(/\s+[-–—]\s+/g, ' '))
        for (const country of ['&country=ID', '']) {
            try {
                const data = JSON.parse((await grab(`https://itunes.apple.com/search?term=${term}&media=music&entity=song&limit=1${country}`)).toString())
                const hit = data.results?.[0]
                if (hit) return { title: hit.trackName, artist: hit.artistName, ms: hit.trackTimeMillis || 0, previewUrl: hit.previewUrl || null }
            } catch {}
        }
        return { title: manual.title, artist: manual.artist || 'Unknown Artist', ms: 0, previewUrl: null }
    }

    const lookupCached = query => {
        const cache = (handler.lookups ??= new Map())
        const k = query.toLowerCase()
        let p = cache.get(k)
        if (!p) {
            p = lookup(query).then(r => {
                if (!r.previewUrl) cache.delete(k)
                return r
            })
            cache.set(k, p)
            if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value)
        }
        return p.then(r => ({ ...r }))
    }

    const hasAlpha = img => {
        const c = createCanvas(64, 64).getContext('2d')
        c.drawImage(img, 0, 0, 64, 64)
        const d = c.getImageData(0, 0, 64, 64).data
        let n = 0
        for (let i = 3; i < d.length; i += 4) if (d[i] < 245) n++
        return n > 64 * 64 * 0.02
    }

    const removeBg = async buffer => {
        const { default: axios } = await import('axios')
        const { default: FormData } = await import('form-data')
        const form = new FormData()
        form.append('image', buffer, { filename: 'image.jpg' })
        form.append('format', 'png')
        form.append('model', 'v1')
        const res = await axios.post('https://api2.pixelcut.app/image/matte/v1', form, {
            headers: {
                ...form.getHeaders(),
                'User-Agent': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Mobile Safari/537.36',
                'Accept': 'application/json, text/plain, */*',
                'sec-ch-ua': '"Chromium";v="139", "Not;A=Brand";v="99"',
                'x-locale': 'en',
                'x-client-version': 'web:pixa.com:4a5b0af2',
                'sec-ch-ua-mobile': '?1',
                'sec-ch-ua-platform': '"Android"',
                'origin': 'https://www.pixa.com',
                'referer': 'https://www.pixa.com/'
            },
            responseType: 'arraybuffer',
            timeout: REMOVEBG_TIMEOUT
        })
        return Buffer.from(res.data)
    }

    const cutOut = async photo => {
        for (let i = 0; i < 2; i++) {
            try {
                return await loadImage(await removeBg(photo))
            } catch {}
        }
        return null
    }

    const preparePhoto = async photo => {
        const img = await loadImage(photo).catch(() => { throw new Error('Foto tidak valid.') })
        if (!img.width || !img.height || img.width * img.height > 25000000) throw new Error('Dimensi gambar tidak valid.')
        if (hasAlpha(img)) return { img, bg: null, person: img, cutPromise: Promise.resolve(null) }
        return { img, bg: img, person: null, cutPromise: cutOut(photo) }
    }

    const alphaBox = img => {
        const w = 96
        const h = Math.max(16, Math.round((96 * img.height) / img.width))
        const c = createCanvas(w, h)
        const x = c.getContext('2d')
        x.drawImage(img, 0, 0, w, h)
        const d = x.getImageData(0, 0, w, h).data
        let x0 = w, y0 = h, x1 = -1, y1 = -1, n = 0
        for (let y = 0; y < h; y++) {
            for (let xx = 0; xx < w; xx++) {
                if (d[(y * w + xx) * 4 + 3] > 24) {
                    n++
                    if (xx < x0) x0 = xx
                    if (xx > x1) x1 = xx
                    if (y < y0) y0 = y
                    if (y > y1) y1 = y
                }
            }
        }
        if (x1 < 0 || n < w * h * 0.01) return null
        return { x0: x0 / w, x1: (x1 + 1) / w, y0: y0 / h, y1: (y1 + 1) / h }
    }

    const boxBlur = (data, w, h, radius, passes = 3) => {
        const r = Math.max(0, Math.round(radius))
        if (!r || w <= 1 || h <= 1) return
        const inv = 1 / (r * 2 + 1)
        const tmp = new Uint8ClampedArray(data.length)
        for (let p = 0; p < passes; p++) {
            for (let y = 0; y < h; y++) {
                const row = y * w
                const first = row * 4
                let s0 = data[first] * (r + 1)
                let s1 = data[first + 1] * (r + 1)
                let s2 = data[first + 2] * (r + 1)
                let s3 = data[first + 3] * (r + 1)
                for (let k = 1; k <= r; k++) {
                    const idx = (row + Math.min(w - 1, k)) * 4
                    s0 += data[idx]
                    s1 += data[idx + 1]
                    s2 += data[idx + 2]
                    s3 += data[idx + 3]
                }
                for (let x = 0; x < w; x++) {
                    const out = (row + x) * 4
                    tmp[out] = s0 * inv
                    tmp[out + 1] = s1 * inv
                    tmp[out + 2] = s2 * inv
                    tmp[out + 3] = s3 * inv
                    const leave = (row + Math.max(0, x - r)) * 4
                    const enter = (row + Math.min(w - 1, x + r + 1)) * 4
                    s0 += data[enter] - data[leave]
                    s1 += data[enter + 1] - data[leave + 1]
                    s2 += data[enter + 2] - data[leave + 2]
                    s3 += data[enter + 3] - data[leave + 3]
                }
            }
            for (let x = 0; x < w; x++) {
                const first = x * 4
                let s0 = tmp[first] * (r + 1)
                let s1 = tmp[first + 1] * (r + 1)
                let s2 = tmp[first + 2] * (r + 1)
                let s3 = tmp[first + 3] * (r + 1)
                for (let k = 1; k <= r; k++) {
                    const idx = (Math.min(h - 1, k) * w + x) * 4
                    s0 += tmp[idx]
                    s1 += tmp[idx + 1]
                    s2 += tmp[idx + 2]
                    s3 += tmp[idx + 3]
                }
                for (let y = 0; y < h; y++) {
                    const out = (y * w + x) * 4
                    data[out] = s0 * inv
                    data[out + 1] = s1 * inv
                    data[out + 2] = s2 * inv
                    data[out + 3] = s3 * inv
                    const leave = (Math.max(0, y - r) * w + x) * 4
                    const enter = (Math.min(h - 1, y + r + 1) * w + x) * 4
                    s0 += tmp[enter] - tmp[leave]
                    s1 += tmp[enter + 1] - tmp[leave + 1]
                    s2 += tmp[enter + 2] - tmp[leave + 2]
                    s3 += tmp[enter + 3] - tmp[leave + 3]
                }
            }
        }
    }

    const rr = (c, x, y, w, h, r) => {
        r = Math.min(r, w / 2, h / 2)
        c.beginPath()
        c.moveTo(x + r, y)
        c.arcTo(x + w, y, x + w, y + h, r)
        c.arcTo(x + w, y + h, x, y + h, r)
        c.arcTo(x, y + h, x, y, r)
        c.arcTo(x, y, x + w, y, r)
        c.closePath()
    }

    const fit = (c, str, maxW) => {
        if (c.measureText(str).width <= maxW) return str
        let s = str
        while (s.length > 1 && c.measureText(`${s}…`).width > maxW) s = s.slice(0, -1)
        return `${s.trimEnd()}…`
    }

    const fmt = sec => {
        const s = Math.max(0, Math.floor(sec))
        return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
    }

    const partition = (ws, space, k) => {
        const n = ws.length
        const pre = [0]
        ws.forEach(w => pre.push(pre[pre.length - 1] + w))
        const span = (i, j) => pre[j] - pre[i] + (j - i - 1) * space
        const target = span(0, n) / k
        const INF = 1e18
        const best = Array.from({ length: k + 1 }, () => new Array(n + 1).fill(INF))
        const cut = Array.from({ length: k + 1 }, () => new Array(n + 1).fill(0))
        best[0][0] = 0
        for (let l = 1; l <= k; l++) {
            for (let j = l; j <= n; j++) {
                for (let i = l - 1; i < j; i++) {
                    if (best[l - 1][i] >= INF) continue
                    const c = best[l - 1][i] + (span(i, j) - target) ** 2
                    if (c < best[l][j]) {
                        best[l][j] = c
                        cut[l][j] = i
                    }
                }
            }
        }
        const out = []
        let j = n
        for (let l = k; l >= 1; l--) {
            const i = cut[l][j]
            out.unshift([i, j])
            j = i
        }
        return out
    }

    const heart = (c, cx, cy, s) => {
        c.beginPath()
        c.moveTo(cx, cy + s * 0.95)
        c.bezierCurveTo(cx - s * 1.55, cy - s * 0.1, cx - s * 0.75, cy - s * 1.25, cx, cy - s * 0.38)
        c.bezierCurveTo(cx + s * 0.75, cy - s * 1.25, cx + s * 1.55, cy - s * 0.1, cx, cy + s * 0.95)
        c.closePath()
        c.fill()
    }

    const triangle = (c, cx, cy, w, h, dir) => {
        c.beginPath()
        c.moveTo(cx + (dir * w) / 2, cy)
        c.lineTo(cx - (dir * w) / 2, cy - h / 2)
        c.lineTo(cx - (dir * w) / 2, cy + h / 2)
        c.closePath()
        c.lineJoin = 'round'
        c.lineWidth = 6
        c.stroke()
        c.fill()
    }

    const listIcon = (c, cx, cy) => {
        c.lineCap = 'round'
        c.lineWidth = 5
        for (const dy of [-17, 0, 17]) {
            c.beginPath()
            c.arc(cx - 26, cy + dy, 3.6, 0, Math.PI * 2)
            c.fill()
            c.beginPath()
            c.moveTo(cx - 12, cy + dy)
            c.lineTo(cx + 28, cy + dy)
            c.stroke()
        }
    }

    const EQ = [0.34, 0.62, 1, 0.74, 0.5, 0.86, 0.4]

    const equalizer = (c, cx, cy, t, live) => {
        c.lineCap = 'round'
        c.lineWidth = 5
        EQ.forEach((v, i) => {
            const k = live ? 0.3 + 0.7 * Math.abs(Math.sin(t * (2.1 + i * 0.37) + i * 1.3)) : v
            const hh = 8 + 40 * k * (i === 0 || i === EQ.length - 1 ? 0.55 : 1)
            const x = cx + (i - (EQ.length - 1) / 2) * 11
            c.beginPath()
            c.moveTo(x, cy - hh / 2)
            c.lineTo(x, cy + hh / 2)
            c.stroke()
        })
    }

    active.add(lockKey)
    const tmpFiles = []
    try {
        await react('⏳')

        const photoBuf = await getPhoto(target)
        const prepared = await preparePhoto(photoBuf)
        const metaP = lookupCached(songQuery)
        const audioP = isVideo
            ? metaP.then(mt => (mt.previewUrl ? grab(mt.previewUrl, 25000).catch(() => null) : null))
            : Promise.resolve(null)
        const [meta, , cut, audioBuf] = await Promise.all([metaP, loadFonts(), prepared.cutPromise, audioP])

        const person = prepared.person || cut
        const bgImg = prepared.bg
        const baseImg = bgImg || person
        const iw = baseImg.width
        const ih = baseImg.height

        const OW = isVideo ? VIDEO_W : BASE_W
        const OH = isVideo ? VIDEO_H : BASE_H
        const K = OW / BASE_W

        const box = person ? alphaBox(person) : null
        const focusX = box ? clamp((box.x0 + box.x1) / 2, 0.15, 0.85) : 0.5
        const scale = Math.max(OW / iw, OH / ih)
        const geo = {
            w: iw * scale,
            h: ih * scale,
            x: clamp(OW / 2 - focusX * iw * scale, OW - iw * scale, 0),
            y: clamp((OH - ih * scale) / 2, OH - ih * scale, 0)
        }

        const grade = c => {
            c.save()
            c.globalCompositeOperation = 'source-atop'
            c.fillStyle = 'rgba(0,0,0,0.14)'
            c.fillRect(0, 0, OW, OH)
            const g = c.createLinearGradient(0, 0, 0, OH)
            g.addColorStop(0, 'rgba(0,0,0,0.5)')
            g.addColorStop(0.45, 'rgba(0,0,0,0.12)')
            g.addColorStop(0.7, 'rgba(0,0,0,0)')
            g.addColorStop(1, 'rgba(0,0,0,0.42)')
            c.fillStyle = g
            c.fillRect(0, 0, OW, OH)
            c.restore()
        }

        const photoLayer = createCanvas(OW, OH)
        {
            const c = photoLayer.getContext('2d')
            c.imageSmoothingEnabled = true
            c.imageSmoothingQuality = 'high'
            if (bgImg) c.drawImage(bgImg, geo.x, geo.y, geo.w, geo.h)
            else {
                const avg = createCanvas(1, 1).getContext('2d')
                avg.drawImage(person, 0, 0, 1, 1)
                const a = avg.getImageData(0, 0, 1, 1).data
                const tone = [mix(a[0], 34, 0.55), mix(a[1], 38, 0.55), mix(a[2], 48, 0.55)].map(Math.round)
                const g = c.createLinearGradient(0, 0, OW * 0.4, OH)
                g.addColorStop(0, `rgb(${tone[0] + 22},${tone[1] + 24},${tone[2] + 30})`)
                g.addColorStop(0.55, `rgb(${tone})`)
                g.addColorStop(1, '#0b0c10')
                c.fillStyle = g
                c.fillRect(0, 0, OW, OH)
                const rg = c.createRadialGradient(OW * 0.7, OH * 0.2, 0, OW * 0.7, OH * 0.2, OW * 0.9)
                rg.addColorStop(0, `rgba(${tone[0] + 70},${tone[1] + 70},${tone[2] + 80},0.38)`)
                rg.addColorStop(1, 'rgba(0,0,0,0)')
                c.fillStyle = rg
                c.fillRect(0, 0, OW, OH)
            }
            grade(c)
        }

        let personLayer = null
        if (person) {
            personLayer = createCanvas(OW, OH)
            const c = personLayer.getContext('2d')
            c.imageSmoothingEnabled = true
            c.imageSmoothingQuality = 'high'
            c.drawImage(person, geo.x, geo.y, geo.w, geo.h)
            grade(c)
        }

        const thumb = (() => {
            const side = Math.min(iw, ih)
            if (!box) return [(iw - side) / 2, (ih - side) * 0.3, side, side]
            const bw = (box.x1 - box.x0) * iw
            const bh = (box.y1 - box.y0) * ih
            const s = clamp(Math.max(bw * 1.15, bh * 0.5), side * 0.3, side)
            const cx = ((box.x0 + box.x1) / 2) * iw
            return [clamp(cx - s / 2, 0, iw - s), clamp(box.y0 * ih - s * 0.06, 0, ih - s), s, s]
        })()

        const title = meta.title
        const artist = meta.artist
        const total = meta.ms ? Math.max(40, Math.round(meta.ms / 1000)) : 190 + ((title.length * 13) % 80)
        const baseElapsed = Math.max(8, Math.floor(total * (0.12 + ((title.length * 7) % 16) / 100)))

        const mc = createCanvas(16, 16).getContext('2d')

        const SPACE = 0.3

        const lineWidth = (label, size) => {
            mc.font = `${size}px ${STACK(F.black)}`
            const parts = label.split(' ')
            return parts.reduce((t, w) => t + mc.measureText(w).width, 0) + (parts.length - 1) * size * SPACE
        }

        const lineMetrics = (label, size, idx) => {
            const lw = lineWidth(label, size)
            const tilt = TILTS[idx % TILTS.length]
            const amp = size * 0.022
            const shift = Math.ceil(Math.abs(tilt) * lw / 2 + amp + size * 0.03)
            return { lw, tilt, amp, shift, slot: size * 0.73 + shift * 2 + 14 }
        }

        const layoutText = () => {
            const words = posterText.toUpperCase().split(' ').filter(Boolean)
            mc.font = `100px ${STACK(F.black)}`
            const ws = words.map(w => mc.measureText(w).width)
            const space = 100 * SPACE
            let best = null
            for (let k = 1; k <= Math.min(words.length, 9); k++) {
                const labels = partition(ws, space, k).map(([i, j]) => words.slice(i, j).join(' '))
                const sizes = labels.map(l => Math.min(MAXF, (ZW * 100) / Math.max(1, lineWidth(l, 100))))
                const mets = labels.map((l, i) => lineMetrics(l, sizes[i], i))
                const sum = mets.reduce((t, mt) => t + mt.slot, 0)
                const cand = { labels, sizes, sum }
                const fits = sum <= ZH
                if (!best || (fits && (!best.fits || sum > best.sum)) || (!fits && !best.fits && sum < best.sum)) best = { ...cand, fits }
            }
            let { labels, sizes, sum } = best
            if (sum > ZH) {
                const f = (ZH / sum) * 0.97
                sizes = sizes.map(s => s * f)
            }
            const mets = labels.map((l, i) => lineMetrics(l, sizes[i], i))
            sum = mets.reduce((t, mt) => t + mt.slot, 0)
            let cursor = ZTOP + Math.max(0, ZH - sum) * 0.28
            return labels.map((label, idx) => {
                const size = sizes[idx]
                const met = mets[idx]
                const center = cursor + met.slot / 2
                cursor += met.slot
                return { label, size, idx, ...met, center }
            })
        }

        const buildLine = ln => {
            const { label, size, lw, tilt, amp, shift, idx, center } = ln
            const padX = Math.ceil(size * 0.24)
            const padY = Math.ceil(size * 0.24)
            const cw = Math.ceil(lw + padX * 2)
            const chh = Math.ceil(size * 0.9) + padY * 2
            const raw = createCanvas(Math.ceil(cw * K), Math.ceil(chh * K))
            const rc = raw.getContext('2d')
            rc.scale(K, K)
            rc.font = `${size}px ${STACK(F.black)}`
            rc.textBaseline = 'alphabetic'
            rc.fillStyle = '#ffffff'
            const by = padY + size * 0.76
            const words = label.split(' ')
            const paint = () => {
                let x = padX
                for (const w of words) {
                    rc.fillText(w, x, by)
                    x += rc.measureText(w).width + size * SPACE
                }
            }
            rc.shadowColor = 'rgba(255,255,255,0.62)'
            rc.shadowBlur = size * 0.2 * K
            paint()
            rc.shadowColor = 'rgba(255,255,255,0.5)'
            rc.shadowBlur = size * 0.05 * K
            paint()
            rc.shadowColor = 'transparent'
            rc.shadowBlur = 0
            paint()

            const cyc = 0.7 + 0.35 * (idx % 3)
            const ph = idx * 1.37
            const persp = (idx % 2 ? 1 : -1) * 0.05
            const out = createCanvas(raw.width, Math.ceil((chh + shift * 2) * K))
            const oc = out.getContext('2d')
            oc.imageSmoothingEnabled = true
            oc.imageSmoothingQuality = 'high'
            const step = 2
            for (let sx = 0; sx < raw.width; sx += step) {
                const sw = Math.min(step, raw.width - sx)
                const xb = (sx + sw / 2) / K
                const u = xb / cw
                const dy = tilt * (xb - cw / 2) + amp * Math.sin(Math.PI * 2 * cyc * u + ph)
                const sy = 1 + persp * (u - 0.5)
                const dh = raw.height * sy
                oc.drawImage(raw, sx, 0, sw, raw.height, sx, (shift + dy) * K - (dh - raw.height) / 2, sw, dh)
            }
            return {
                canvas: out,
                x: ZX - padX,
                y: center - (shift + padY + size * 0.4),
                w: out.width / K,
                h: out.height / K,
                idx,
                start: 0.12 + idx * 0.17
            }
        }

        const lines = layoutText().map(buildLine)

        const buildCard = () => {
            const cw = CARD_W + CARD_PAD * 2
            const ch = CARD_H + CARD_PAD * 2
            const canvas = createCanvas(Math.ceil(cw * K), Math.ceil(ch * K))
            const c = canvas.getContext('2d')
            c.imageSmoothingEnabled = true
            c.imageSmoothingQuality = 'high'
            c.scale(K, K)
            c.translate(CARD_PAD, CARD_PAD)

            c.save()
            c.shadowColor = 'rgba(0,0,0,0.55)'
            c.shadowBlur = 80 * K
            c.shadowOffsetY = 28 * K
            c.fillStyle = '#000'
            rr(c, 0, 0, CARD_W, CARD_H, CARD_R)
            c.fill()
            c.restore()
            c.save()
            c.globalCompositeOperation = 'destination-out'
            c.fillStyle = '#000'
            rr(c, 0, 0, CARD_W, CARD_H, CARD_R)
            c.fill()
            c.restore()

            const M = 70
            const rx = Math.max(0, Math.floor((CARD_X - M) * K))
            const ry = Math.max(0, Math.floor((CARD_Y - M) * K))
            const rw = Math.min(OW - rx, Math.ceil((CARD_W + M * 2) * K))
            const rh = Math.min(OH - ry, Math.ceil((CARD_H + M * 2) * K))
            const bw = Math.max(8, Math.round(rw / 4))
            const bh = Math.max(8, Math.round(rh / 4))
            const bc = createCanvas(bw, bh)
            const bx = bc.getContext('2d')
            bx.imageSmoothingEnabled = true
            bx.imageSmoothingQuality = 'high'
            bx.drawImage(photoLayer, rx, ry, rw, rh, 0, 0, bw, bh)
            const bi = bx.getImageData(0, 0, bw, bh)
            boxBlur(bi.data, bw, bh, 6, 3)
            bx.putImageData(bi, 0, 0)

            c.save()
            rr(c, 0, 0, CARD_W, CARD_H, CARD_R)
            c.clip()
            c.drawImage(bc, 0, 0, bw, bh, rx / K - CARD_X, ry / K - CARD_Y, rw / K, rh / K)
            c.fillStyle = 'rgba(8,10,14,0.2)'
            c.fillRect(0, 0, CARD_W, CARD_H)
            c.fillStyle = 'rgba(236,241,250,0.1)'
            c.fillRect(0, 0, CARD_W, CARD_H)
            const sheen = c.createLinearGradient(0, 0, CARD_W * 0.62, CARD_H)
            sheen.addColorStop(0, 'rgba(255,255,255,0.2)')
            sheen.addColorStop(0.35, 'rgba(255,255,255,0.05)')
            sheen.addColorStop(0.62, 'rgba(255,255,255,0)')
            sheen.addColorStop(1, 'rgba(255,255,255,0.08)')
            c.fillStyle = sheen
            c.fillRect(0, 0, CARD_W, CARD_H)
            rr(c, 0, 0, CARD_W, CARD_H, CARD_R)
            c.lineJoin = 'round'
            for (const [lw, a] of [[44, 0.03], [28, 0.05], [15, 0.08], [6, 0.14]]) {
                c.lineWidth = lw
                c.strokeStyle = white(a)
                c.stroke()
            }
            c.restore()

            const rim = c.createLinearGradient(0, 0, CARD_W, CARD_H)
            rim.addColorStop(0, white(0.78))
            rim.addColorStop(0.3, white(0.22))
            rim.addColorStop(0.7, white(0.16))
            rim.addColorStop(1, white(0.55))
            c.strokeStyle = rim
            c.lineWidth = 3.5
            rr(c, 1.75, 1.75, CARD_W - 3.5, CARD_H - 3.5, CARD_R - 1.75)
            c.stroke()

            c.save()
            c.shadowColor = 'rgba(0,0,0,0.38)'
            c.shadowBlur = 24 * K
            c.shadowOffsetY = 8 * K
            c.fillStyle = '#2a2a30'
            rr(c, 52, 66, 158, 158, 26)
            c.fill()
            c.restore()
            c.save()
            rr(c, 52, 66, 158, 158, 26)
            c.clip()
            c.drawImage(baseImg, thumb[0], thumb[1], thumb[2], thumb[3], 52, 66, 158, 158)
            c.restore()
            c.strokeStyle = white(0.24)
            c.lineWidth = 2
            rr(c, 53, 67, 156, 156, 25)
            c.stroke()

            c.textAlign = 'left'
            c.textBaseline = 'alphabetic'
            c.fillStyle = '#ffffff'
            c.font = `41px ${STACK(F.bold)}`
            c.fillText(fit(c, title, 560), 244, 140)
            c.font = `35px ${STACK(F.reg)}`
            c.fillStyle = white(0.7)
            c.fillText(fit(c, artist, 560), 244, 192)

            const iy = 415
            c.fillStyle = '#ffffff'
            c.strokeStyle = '#ffffff'
            heart(c, 138, iy - 2, 24)
            triangle(c, 316 - 17, iy, 33, 40, -1)
            triangle(c, 316 + 17, iy, 33, 40, -1)
            for (const dx of [-26, 8]) {
                c.fillStyle = '#ffffff'
                rr(c, 494 + dx, iy - 29, 18, 58, 5)
                c.fill()
            }
            c.fillStyle = '#ffffff'
            triangle(c, 672 - 17, iy, 33, 40, 1)
            triangle(c, 672 + 17, iy, 33, 40, 1)
            c.fillStyle = '#ffffff'
            c.strokeStyle = '#ffffff'
            listIcon(c, 850, iy)
            return canvas
        }

        const cardCanvas = buildCard()

        const drawText = (ctx, t, mul, still) => {
            for (const ln of lines) {
                const p = still ? 1 : easeOutQuint((t - ln.start) / 0.95)
                if (p <= 0.001) continue
                const bob = still ? 0 : Math.sin(t * 0.9 + ln.idx * 0.8) * 4
                const slide = (1 - p) * 70 * (ln.idx % 2 ? 1 : -1)
                ctx.globalAlpha = p * mul
                ctx.drawImage(ln.canvas, ln.x + slide, ln.y + bob, ln.w, ln.h)
            }
            ctx.globalAlpha = 1
        }

        const drawCard = (ctx, t, still) => {
            const p = still ? 1 : easeOutQuint((t - 0.55) / 0.9)
            if (p <= 0.001) return
            const bob = still ? 0 : Math.sin(t * 1.3) * 5 * p
            ctx.save()
            ctx.globalAlpha = p
            ctx.translate(CARD_X - CARD_PAD, CARD_Y - CARD_PAD + (1 - p) * 150 + bob)
            ctx.drawImage(cardCanvas, 0, 0, CARD_W + CARD_PAD * 2, CARD_H + CARD_PAD * 2)
            ctx.translate(CARD_PAD, CARD_PAD)

            const el = clamp(baseElapsed + (still ? 0 : t), 0, total - 1)
            const prog = clamp(el / total, 0.02, 0.99)
            const barX = 150
            const barY = 297
            const barW = 674
            ctx.fillStyle = white(0.34)
            rr(ctx, barX, barY, barW, 9, 4.5)
            ctx.fill()
            ctx.fillStyle = white(0.97)
            rr(ctx, barX, barY, Math.max(9, barW * prog), 9, 4.5)
            ctx.fill()

            ctx.font = `32px ${STACK(F.reg)}`
            ctx.fillStyle = white(0.9)
            ctx.textBaseline = 'alphabetic'
            ctx.textAlign = 'left'
            ctx.fillText(fmt(el), 56, 312)
            ctx.textAlign = 'right'
            ctx.fillText(`-${fmt(total - el)}`, CARD_W - 52, 312)
            ctx.textAlign = 'left'

            ctx.strokeStyle = white(0.95)
            equalizer(ctx, 884, 123, t, !still)

            if (!still) {
                ctx.save()
                rr(ctx, 0, 0, CARD_W, CARD_H, CARD_R)
                ctx.clip()
                const cycle = (t * 0.28) % 1.7
                const sx = -200 + cycle * (CARD_W + 400)
                ctx.transform(1, 0, -0.35, 1, CARD_H * 0.35 * 0.5, 0)
                const g = ctx.createLinearGradient(sx - 110, 0, sx + 110, 0)
                g.addColorStop(0, 'rgba(255,255,255,0)')
                g.addColorStop(0.5, 'rgba(255,255,255,0.14)')
                g.addColorStop(1, 'rgba(255,255,255,0)')
                ctx.fillStyle = g
                ctx.fillRect(sx - 110, 0, 220, CARD_H)
                ctx.restore()
            }
            ctx.restore()
        }

        const coverage = (() => {
            if (!personLayer) return 0
            const w = 108
            const h = Math.round((w * OH) / OW)
            const tl = createCanvas(OW, OH)
            const tc = tl.getContext('2d')
            tc.setTransform(K, 0, 0, K, 0, 0)
            drawText(tc, 99, 1, true)
            const read = src => {
                const s = createCanvas(w, h).getContext('2d')
                s.drawImage(src, 0, 0, w, h)
                return s.getImageData(0, 0, w, h).data
            }
            const a = read(tl)
            const b = read(personLayer)
            let all = 0
            let hidden = 0
            for (let i = 3; i < a.length; i += 4) {
                const ta = a[i] / 255
                all += ta
                hidden += ta * (b[i] / 255)
            }
            return all > 0 ? hidden / all : 0
        })()
        const ghost = coverage > 0.45 ? 0.3 : 0

        const frame = (ctx, t, still) => {
            const z = still ? 1 : 1 + 0.04 * easeInOutSine(t / duration)
            const drawPhoto = layer => {
                ctx.setTransform(z, 0, 0, z, (OW - OW * z) / 2, (OH - OH * z) / 2)
                ctx.drawImage(layer, 0, 0)
            }
            ctx.globalAlpha = 1
            drawPhoto(photoLayer)
            ctx.setTransform(K, 0, 0, K, 0, 0)
            drawText(ctx, t, 1, still)
            drawCard(ctx, t, still)
            if (personLayer) {
                drawPhoto(personLayer)
                if (ghost) {
                    ctx.setTransform(K, 0, 0, K, 0, 0)
                    drawText(ctx, t, ghost, still)
                }
            }
            ctx.setTransform(1, 0, 0, 1, 0, 0)
        }

        const out = createCanvas(OW, OH)
        const octx = out.getContext('2d')
        octx.imageSmoothingEnabled = true
        octx.imageSmoothingQuality = 'high'

        const warn = !person ? '\n⚠️ Background gagal dihapus, jadi efek orang di depan teks tidak aktif.' : ''

        if (!isVideo) {
            frame(octx, 99, true)
            const jpg = out.toBuffer('image/jpeg', 95)
            const png = out.toBuffer('image/png')
            await sock.sendMessage(chat, { image: jpg, caption: `✅ Poster Music HD ${OW}x${OH}\n🎵 ${title} — ${artist}${warn}` }, { quoted: m })
            await sock.sendMessage(chat, { document: png, mimetype: 'image/png', fileName: `PosterMusic3-HD-${Date.now()}.png` }, { quoted: m })
        } else {
            const ffmpeg = await resolveFfmpeg()
            const id = crypto.randomBytes(5).toString('hex')
            const outPath = path.join(os.tmpdir(), `pm3-${id}.mp4`)
            tmpFiles.push(outPath)
            let audioPath = null
            if (audioBuf?.length > 2000) {
                audioPath = path.join(os.tmpdir(), `pm3-${id}.m4a`)
                tmpFiles.push(audioPath)
                await fs.writeFile(audioPath, audioBuf)
            }
            const frames = Math.round(duration * VIDEO_FPS)
            const fadeOut = Math.max(0, duration - 0.5)
            const args = [
                '-y', '-loglevel', 'error',
                '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${OW}x${OH}`, '-r', String(VIDEO_FPS), '-i', 'pipe:0'
            ]
            if (audioPath) args.push('-i', audioPath)
            args.push('-vf', `fade=t=in:st=0:d=0.4,fade=t=out:st=${fadeOut}:d=0.5,format=yuv420p`)
            if (audioPath) args.push('-af', `afade=t=in:st=0:d=0.5,afade=t=out:st=${fadeOut}:d=0.5`, '-c:a', 'aac', '-b:a', '128k', '-map', '0:v', '-map', '1:a')
            args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '22', '-r', String(VIDEO_FPS), '-t', String(duration), '-movflags', '+faststart', outPath)

            const proc = spawn(ffmpeg, args, { stdio: ['pipe', 'ignore', 'pipe'] })
            let errTail = ''
            let closed = false
            let exitCode = null
            const exited = new Promise(resolve => {
                proc.on('close', code => {
                    closed = true
                    exitCode = code
                    resolve(code)
                })
                proc.on('error', e => {
                    closed = true
                    errTail += e.message
                    resolve(-1)
                })
            })
            proc.stderr.on('data', d => { errTail = (errTail + d.toString()).slice(-500) })
            proc.stdin.on('error', () => {})

            for (let i = 0; i < frames && !closed; i++) {
                frame(octx, i / VIDEO_FPS, false)
                const ok = proc.stdin.write(Buffer.from(out.data()))
                if (!ok && !closed) await Promise.race([once(proc.stdin, 'drain').catch(() => {}), exited])
                if (i % 3 === 0) await tick()
            }
            if (!closed) proc.stdin.end()
            await exited
            if (exitCode !== 0) throw new Error(`Gagal membuat video. ${errTail.trim().split('\n').pop() || ''}`.trim())

            const video = await fs.readFile(outPath)
            await sock.sendMessage(chat, {
                video,
                mimetype: 'video/mp4',
                caption: `✅ Poster Music Video ${duration}s\n🎵 ${title} — ${artist}${audioPath ? '' : '\n(preview audio tidak ditemukan)'}${warn}`
            }, { quoted: m })
        }
        await react('✅')
    } catch (e) {
        await react('❌')
        await say(`❌ ${e?.message || 'Terjadi kesalahan saat membuat poster.'}`)
    } finally {
        active.delete(lockKey)
        for (const f of tmpFiles) fs.rm(f, { force: true }).catch(() => {})
    }
}

const active = new Set()

handler.help = ['postermusic3 teks | judul lagu', 'postermusic3vid teks | judul lagu']
handler.tags = ['canvas']
handler.command = ['postermusic3', 'postermusic3vid']

export default handler
