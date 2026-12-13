/**
 * Name : Poster Music 4 
 * Bot  : Alya Ai
 * Usage :
 *   .postermusic4 lagu1 | lagu2 | ... | lagu9           → video 
 *   .postermusic4 15s #2 | lagu1 | lagu2 | lagu3        → durasi 15s, audio lagu ke-2
 *   .postermusic4img lagu1 | lagu2 | lagu3 | lagu4      → poster
 **/

import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const handler = async (m, { sock }) => {
    const { createCanvas, loadImage, GlobalFonts } = await import('@napi-rs/canvas')
    const { default: axios } = await import('axios')
    const { default: FormData } = await import('form-data')

    const STATIC_W = 1080
    const STATIC_H = 1920
    const VIDEO_W = 720
    const VIDEO_H = 1280
    const FPS = 24
    const CUTOUT_WORKERS = 3
    const MIN_DURATION = 3
    const MAX_DURATION = 20
    const DEFAULT_DURATION = 12
    const MAX_IMAGE_BYTES = 10 * 1024 * 1024
    const MAX_VIDEO_BYTES = 60 * 1024 * 1024
    const MAX_SONGS = 9
    const MAX_QUERY = 80

    const TW = 640
    const TH = 400
    const RAD = 38
    const BARS = 43
    const SPIN = 0.5

    const REG = 'PM4Reg'
    const BOLD = 'PM4Bold'
    const FONT_BASE = 'https://cdn.jsdelivr.net/npm/@fontsource/inter@5.0.8/files/'
    const font = (size, bold = false) => `${size}px "${bold ? BOLD : REG}", "Helvetica Neue", Arial, sans-serif`

    const STYLES = [
        { kind: 'spotify', neon: [52, 238, 136] },
        { kind: 'spotify', neon: [255, 92, 164] },
        { kind: 'apple', neon: [222, 230, 240] },
        { kind: 'spotify', neon: [52, 238, 136] },
        { kind: 'apple', neon: [255, 96, 152] },
        { kind: 'spotify', neon: [70, 214, 255] },
        { kind: 'apple', neon: [222, 230, 240] },
        { kind: 'spotify', neon: [255, 92, 164] },
        { kind: 'apple', neon: [255, 188, 92] }
    ]

    const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v))
    const white = a => `rgba(255,255,255,${a})`
    const easeOut = t => 1 - Math.pow(1 - clamp(t), 3)
    const sleep = ms => new Promise(r => setTimeout(r, ms))
    const mix = (a, b, t) => a + (b - a) * t
    const lumaOf = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b
    const mixRgb = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)]
    const rgba = (c, a) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`

    const active = (handler.active ??= new Set())
    const keyOf = m => `${m.chat || m.key?.remoteJid}|${m.sender || m.key?.participant || m.key?.remoteJid}`

    const react = async (bot, chat, key, text) => {
        try { await bot.sendMessage(chat, { react: { text, key } }) } catch {}
    }


    async function resolveFfmpeg() {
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

    function runFfmpeg(bin, args, allowFail = false) {
        return new Promise((resolve, reject) => {
            const proc = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] })
            let err = ''
            proc.stderr.on('data', d => { err += d.toString() })
            proc.on('error', e => reject(e.code === 'ENOENT' ? new Error('FFmpeg tidak ditemukan di server bot.') : e))
            proc.on('close', code => (code === 0 || allowFail ? resolve(err) : reject(new Error(`FFmpeg gagal (code ${code}): ${err.trim().slice(-400)}`))))
        })
    }

    async function grab(url, ms = 12000) {
        const res = await fetch(url, { signal: AbortSignal.timeout(ms) })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return Buffer.from(await res.arrayBuffer())
    }

    function loadFonts() {
        const one = async (weight, name) => {
            for (const ext of ['woff', 'woff2']) {
                try {
                    const buf = await grab(`${FONT_BASE}inter-latin-${weight}-normal.${ext}`, 20000)
                    if (buf.length > 10000 && GlobalFonts.register(buf, name)) return true
                } catch {}
            }
            return false
        }
        handler.fontReady ??= Promise.all([one(400, REG), one(700, BOLD)]).then(ok => {
            if (!ok.every(Boolean)) handler.fontReady = null
        })
        return handler.fontReady
    }

    function mediaType(msg) {
        if (!msg) return null
        const mime = msg.mimetype || msg.msg?.mimetype || ''
        if (mime.startsWith('image/') || msg.mtype === 'imageMessage' || msg.message?.imageMessage) return 'image'
        if (mime.startsWith('video/') || msg.mtype === 'videoMessage' || msg.message?.videoMessage) return 'video'
        return null
    }

    async function download(sock, msg, type) {
        const limit = type === 'video' ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES
        const tooBig = `Ukuran ${type === 'video' ? 'video' : 'foto'} maksimal ${limit / 1048576} MB.`
        if (Number(msg.msg?.fileLength || 0) > limit) throw new Error(tooBig)
        let buffer
        if (typeof msg.download === 'function') buffer = await msg.download()
        else if (typeof sock.downloadMediaMessage === 'function') buffer = await sock.downloadMediaMessage(msg)
        else throw new Error('Serializer bot tidak menyediakan fungsi download media.')
        if (!buffer?.length) throw new Error('Media gagal diunduh.')
        if (buffer.length > limit) throw new Error(tooBig)
        return Buffer.from(buffer)
    }

    async function lookup(query) {
        const term = encodeURIComponent(query.replace(/\s+[-–—]\s+/g, ' '))
        for (const country of ['&country=ID', '']) {
            try {
                const data = JSON.parse((await grab(`https://itunes.apple.com/search?term=${term}&media=music&entity=song&limit=1${country}`)).toString())
                const hit = data.results?.[0]
                if (!hit) continue
                let art = null
                for (const size of ['600x600bb', '100x100bb']) {
                    try {
                        art = await loadImage(await grab(hit.artworkUrl100.replace('100x100bb', size)))
                        break
                    } catch {}
                }
                return {
                    title: hit.trackName,
                    artist: hit.artistName,
                    album: hit.collectionName || '',
                    art,
                    ms: hit.trackTimeMillis || 0,
                    previewUrl: hit.previewUrl || null
                }
            } catch {}
        }
        const part = query.split(/\s+[-–—]\s+/)
        return { title: part[0].trim(), artist: part.slice(1).join(' - ').trim() || 'Unknown Artist', album: '', art: null, ms: 0, previewUrl: null }
    }

    function prepareTrack(track, idx) {
        const total = track.ms ? Math.max(40, Math.round(track.ms / 1000)) : 150 + ((track.title.length * 17) % 120)
        const start = Math.floor(total * (0.2 + ((track.title.length * 7 + idx * 13) % 45) / 100))
        let tint = [92, 64, 30]
        let accent = null
        if (track.art) {
            const c = createCanvas(8, 8).getContext('2d')
            c.drawImage(track.art, 0, 0, 8, 8)
            const d = c.getImageData(0, 0, 8, 8).data
            tint = [0, 1, 2].map(n => {
                let s = 0
                for (let i = n; i < d.length; i += 4) s += d[i]
                return s / 64
            })
            let aw = 0, ar = 0, ag = 0, ab = 0
            for (let i = 0; i < d.length; i += 4) {
                const mx = Math.max(d[i], d[i + 1], d[i + 2])
                const mn = Math.min(d[i], d[i + 1], d[i + 2])
                const l = (mx + mn) / 510
                const sat = mx === mn ? 0 : Math.min(1, (mx - mn) / 255 / (1 - Math.abs(2 * l - 1) || 1))
                const wt = Math.pow(sat, 1.8) * (0.25 + 0.75 * Math.sin(clamp(l, 0.08, 0.92) * Math.PI))
                aw += wt
                ar += d[i] * wt
                ag += d[i + 1] * wt
                ab += d[i + 2] * wt
            }
            if (aw > 0.2) accent = [ar / aw, ag / aw, ab / aw]
        }
        return { ...track, total, start, tint, accent: accent || tint.map(v => Math.min(255, v * 1.5 + 20)) }
    }

    function roundRect(ctx, x, y, w, h, r) {
        r = Math.max(0, Math.min(r, w / 2, h / 2))
        ctx.beginPath()
        ctx.moveTo(x + r, y)
        ctx.arcTo(x + w, y, x + w, y + h, r)
        ctx.arcTo(x + w, y + h, x, y + h, r)
        ctx.arcTo(x, y + h, x, y, r)
        ctx.arcTo(x, y, x + w, y, r)
        ctx.closePath()
    }

    function triangle(ctx, cx, cy, w, h, dir) {
        ctx.beginPath()
        ctx.moveTo(cx + (dir * w) / 2, cy)
        ctx.lineTo(cx - (dir * w) / 2, cy - h / 2)
        ctx.lineTo(cx - (dir * w) / 2, cy + h / 2)
        ctx.closePath()
        ctx.fill()
    }

    function pause(ctx, cx, cy, h, color) {
        const w = h * 0.26
        ctx.fillStyle = color
        for (const x of [cx - w * 1.55, cx + w * 0.55]) {
            roundRect(ctx, x, cy - h / 2, w, h, w * 0.22)
            ctx.fill()
        }
    }

    function noteGlyph(ctx, cx, cy, s) {
        ctx.beginPath()
        ctx.ellipse(cx - s * 0.32, cy + s * 0.42, s * 0.26, s * 0.2, -0.4, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillRect(cx - s * 0.12, cy - s * 0.55, s * 0.08, s * 0.98)
        ctx.fillRect(cx - s * 0.12, cy - s * 0.55, s * 0.55, s * 0.18)
    }

    function drawArt(ctx, track, x, y, w, h, radius) {
        ctx.save()
        roundRect(ctx, x, y, w, h, radius)
        ctx.clip()
        if (track.art) {
            const k = Math.max(w / track.art.width, h / track.art.height)
            ctx.drawImage(track.art, x + (w - track.art.width * k) / 2, y + (h - track.art.height * k) / 2, track.art.width * k, track.art.height * k)
        } else {
            const g = ctx.createLinearGradient(x, y, x + w, y + h)
            g.addColorStop(0, `rgb(${track.tint.map(v => Math.round(v * 1.2)).join(',')})`)
            g.addColorStop(1, '#14141a')
            ctx.fillStyle = g
            ctx.fillRect(x, y, w, h)
            ctx.fillStyle = white(0.75)
            noteGlyph(ctx, x + w / 2, y + h / 2, Math.min(w, h) * 0.3)
        }
        ctx.restore()
    }

    function ellipsize(ctx, text, maxW) {
        if (ctx.measureText(text).width <= maxW) return text
        let s = text
        while (s.length > 1 && ctx.measureText(`${s}…`).width > maxW) s = s.slice(0, -1)
        return `${s.trimEnd()}…`
    }

    function fitText(ctx, text, x, y, maxW, size, bold, color, align = 'left') {
        if (maxW < 40) return null
        ctx.textAlign = align
        ctx.textBaseline = 'alphabetic'
        ctx.fillStyle = color
        let px = size
        ctx.font = font(px, bold)
        while (px > size * 0.72 && ctx.measureText(text).width > maxW) ctx.font = font(--px, bold)
        const shown = ellipsize(ctx, text, maxW)
        const w = ctx.measureText(shown).width
        ctx.fillText(shown, x, y)
        return align === 'right' ? [x - w, x] : align === 'center' ? [x - w / 2, x + w / 2] : [x, x + w]
    }

    function blurRgb(d, w, h, r, passes = 2) {
        const buf = new Float32Array(Math.max(w, h) * 3)
        const size = r * 2 + 1
        for (let p = 0; p < passes; p++) {
            for (const horizontal of [true, false]) {
                const len = horizontal ? w : h
                const lines = horizontal ? h : w
                const step = horizontal ? 4 : w * 4
                const stride = horizontal ? w * 4 : 4
                for (let l = 0; l < lines; l++) {
                    const base = l * stride
                    let sr = 0, sg = 0, sb = 0
                    for (let k = -r; k <= r; k++) {
                        const o = base + Math.min(len - 1, Math.max(0, k)) * step
                        sr += d[o]
                        sg += d[o + 1]
                        sb += d[o + 2]
                    }
                    for (let i = 0; i < len; i++) {
                        buf[i * 3] = sr / size
                        buf[i * 3 + 1] = sg / size
                        buf[i * 3 + 2] = sb / size
                        const add = base + Math.min(len - 1, i + r + 1) * step
                        const sub = base + Math.max(0, i - r) * step
                        sr += d[add] - d[sub]
                        sg += d[add + 1] - d[sub + 1]
                        sb += d[add + 2] - d[sub + 2]
                    }
                    for (let i = 0; i < len; i++) {
                        const o = base + i * step
                        d[o] = buf[i * 3]
                        d[o + 1] = buf[i * 3 + 1]
                        d[o + 2] = buf[i * 3 + 2]
                    }
                }
            }
        }
    }

    function makeMap(canvas, w, h, r, passes = 3) {
        const c = createCanvas(w, h)
        const x = c.getContext('2d')
        x.imageSmoothingQuality = 'high'
        x.drawImage(canvas, 0, 0, w, h)
        const data = Float32Array.from(x.getImageData(0, 0, w, h).data)
        blurRgb(data, w, h, r, passes)
        return { data, w, h }
    }

    function sampleMap(m, u, v, out) {
        const fx = clamp(u) * (m.w - 1)
        const fy = clamp(v) * (m.h - 1)
        const ix = Math.min(m.w - 2, fx | 0)
        const iy = Math.min(m.h - 2, fy | 0)
        const tx = fx - ix
        const ty = fy - iy
        const a = (iy * m.w + ix) * 4
        const b = a + m.w * 4
        const d = m.data
        for (let k = 0; k < 3; k++) out[k] = (d[a + k] * (1 - tx) + d[a + 4 + k] * tx) * (1 - ty) + (d[b + k] * (1 - tx) + d[b + 4 + k] * tx) * ty
    }

    function readScene(canvas) {
        const w = 72
        const h = 128
        const n = w * h
        const small = createCanvas(w, h)
        const sc = small.getContext('2d')
        sc.imageSmoothingQuality = 'high'
        sc.drawImage(canvas, 0, 0, w, h)
        const raw = sc.getImageData(0, 0, w, h).data
        const lums = new Float32Array(n)
        const sats = new Float32Array(n)
        let sumLum = 0, sumWarm = 0, darkN = 0
        let skyL = 0, skyN = 0, gndL = 0, gndN = 0
        let aw = 0, ar = 0, ag = 0, ab = 0

        for (let i = 0; i < n; i++) {
            const r = raw[i * 4], g = raw[i * 4 + 1], b = raw[i * 4 + 2]
            const y = lumaOf(r, g, b)
            const mx = Math.max(r, g, b)
            const mn = Math.min(r, g, b)
            const l = (mx + mn) / 510
            const s = mx === mn ? 0 : Math.min(1, (mx - mn) / 255 / (1 - Math.abs(2 * l - 1) || 1))
            const py = Math.floor(i / w) / (h - 1)
            lums[i] = y
            sats[i] = s
            sumLum += y
            sumWarm += (r - b) / 255
            if (y < 55) darkN++
            if (py < 0.3) { skyL += y; skyN++ }
            if (py > 0.58) { gndL += y; gndN++ }
            const wt = Math.pow(s, 1.8) * (0.25 + 0.75 * Math.sin(clamp(l, 0.08, 0.92) * Math.PI))
            if (wt > 0.04) {
                aw += wt
                ar += r * wt
                ag += g * wt
                ab += b * wt
            }
        }

        const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => lums[a] - lums[b])
        const sortedSat = Float32Array.from(sats).sort()
        const at = p => lums[order[Math.min(n - 1, Math.floor(n * p))]]
        const p10 = at(0.1), p50 = at(0.5), p88 = at(0.88), p90 = at(0.9)
        const p85Sat = sortedSat[Math.floor(n * 0.85)]
        const avgLum = sumLum / n
        const colorOf = (from, to) => {
            const c = [0, 0, 0]
            for (let k = from; k < to; k++) for (let m = 0; m < 3; m++) c[m] += raw[order[k] * 4 + m]
            return c.map(v => v / Math.max(1, to - from))
        }
        const light = colorOf(n - Math.max(12, Math.round(n * 0.1)), n)
        const dark = colorOf(0, Math.max(12, Math.round(n * 0.18)))
        const accent = aw > 0.5 ? [ar / aw, ag / aw, ab / aw] : light

        const hi = Math.max(p88, avgLum + 20)
        let wx = 0, wy = 0, ws = 0
        for (let i = 0; i < n; i++) {
            if (lums[i] <= hi) continue
            const k = Math.pow((lums[i] - hi) / Math.max(12, 255 - hi), 1.5)
            wx += ((i % w) / (w - 1)) * k
            wy += (Math.floor(i / w) / (h - 1)) * k
            ws += k
        }
        const lightX = ws > 0.05 ? clamp(wx / ws, 0.06, 0.94) : 0.5
        const lightY = ws > 0.05 ? clamp(wy / ws, 0.04, 0.88) : 0.14
        let spread = 0.45
        if (ws > 0.05) {
            spread = 0
            for (let i = 0; i < n; i++) {
                if (lums[i] <= hi) continue
                const k = Math.pow((lums[i] - hi) / Math.max(12, 255 - hi), 1.5)
                spread += Math.hypot((i % w) / (w - 1) - lightX, Math.floor(i / w) / (h - 1) - lightY) * k
            }
            spread /= ws
        }
        const lightFocus = clamp((0.42 - spread) / 0.28)
        let vx = (lightX - 0.5) * 2.4
        let vy = (lightY - 0.5) * 2.4 - 0.24
        if (Math.hypot(vx, vy) < 0.25) {
            vx = 0.18
            vy = -0.85
        }
        const vl = Math.hypot(vx, vy)

        const skyLum = skyL / Math.max(1, skyN)
        const groundLum = gndL / Math.max(1, gndN)
        const highlightWarmth = clamp((light[0] - light[2]) / 255, -1, 1)
        const overallWarmth = clamp((sumWarm / n) * 2.4, -1, 1)
        const mono = clamp(1 - (p85Sat - 0.08) / 0.14)
        const night = clamp((98 - p50) / 56) * clamp((darkN / n - 0.18) / 0.46)
        const highKey = clamp((p50 - 152) / 56)
        const outdoorSky = clamp((skyLum - groundLum - 10) / 72) * clamp((skyLum - 118) / 84) * (1 - night * 0.72)
        const golden = clamp((highlightWarmth * 0.7 + overallWarmth * 0.3 - 0.05) / 0.26) * (1 - mono)
        const cool = clamp((-highlightWarmth * 0.7 - overallWarmth * 0.3 - 0.04) / 0.24) * (1 - mono)
        const neon = clamp((p85Sat - 0.52) / 0.34) * clamp(night * 0.82 + (1 - outdoorSky) * 0.38) * (1 - mono)
        const flat = clamp((118 - (p90 - p10)) / 68)
        const exposure = clamp(p50 / 158, 0.22, 1.2)

        let tint = mixRgb([255, 255, 255], light, 0.65)
        if (golden > 0.2) tint = mixRgb(tint, [255, 214, 152], golden * 0.55)
        else if (cool > 0.2) tint = mixRgb(tint, [175, 212, 255], cool * 0.48)
        else if (neon > 0.25) tint = mixRgb(tint, accent, neon * 0.42)
        const tl = lumaOf(...tint)
        tint = mixRgb(tint, [tl, tl, tl], mono)

        return {
            light, dark, accent, tint,
            lx: vx / vl, ly: vy / vl, lightX, lightY, lightFocus,
            avgLum, p10, p50, p90, p85Sat,
            mono, night, highKey, outdoorSky, golden, cool, neon, flat, exposure
        }
    }

    function shadeBackground(canvas, look) {
        const W = canvas.width
        const H = canvas.height
        const ctx = canvas.getContext('2d')
        const img = ctx.getImageData(0, 0, W, H)
        const d = img.data
        const keep = 1 - look.mono
        const darkL = Math.max(1, lumaOf(...look.dark))
        const hiL = Math.max(1, lumaOf(...look.light))
        const shadowTint = [0, 1, 2].map(n => clamp((look.dark[n] / darkL - 1) * 18, -10, 12) * keep * (1 - look.night * 0.25))
        const highTint = [0, 1, 2].map(n => clamp((look.light[n] / hiL - 1) * 20, -12, 16) * keep)
        const power = mix(0.14, 0.34, look.flat) * (1 - look.night * 0.32)
        const curve = new Float32Array(256)
        for (let v = 0; v < 256; v++) {
            let t = v / 255
            t += (t * t * (3 - 2 * t) - t) * power
            if (look.highKey > 0.2) t -= Math.max(0, t - 0.78) * look.highKey * 0.14
            curve[v] = clamp(t * 255, 0, 255)
        }
        const vib = mix(0.2, 0.05, clamp(look.p85Sat / 0.85)) * keep
        const at = v => curve[v < 0 ? 0 : v > 255 ? 255 : v | 0]

        for (let i = 0; i < d.length; i += 4) {
            const r = d[i], g = d[i + 1], b = d[i + 2]
            const l = 0.2126 * r + 0.7152 * g + 0.0722 * b
            const mx = r > g ? (r > b ? r : b) : (g > b ? g : b)
            const mn = r < g ? (r < b ? r : b) : (g < b ? g : b)
            const sat = mx > 1 ? (mx - mn) / mx : 0
            const skin = r > g && g > b && r - b > 14
                ? clamp(1 - Math.abs((g - b) / Math.max(1, r - b) - 0.45) * 2.1) * clamp((l - 52) / 58) * clamp((236 - l) / 54)
                : 0
            const sm = 1 + vib * (1 - sat * 0.72) * (1 - skin * 0.68)
            const t = l / 255
            const sw = (1 - t) * (1 - t)
            const hw = t * t
            d[i] = at(l + (r - l) * sm) + shadowTint[0] * sw + highTint[0] * hw
            d[i + 1] = at(l + (g - l) * sm) + shadowTint[1] * sw + highTint[1] * hw
            d[i + 2] = at(l + (b - l) * sm) + shadowTint[2] * sw + highTint[2] * hw
        }
        ctx.putImageData(img, 0, 0)

        const bw = 135
        const bh = 240
        const probe = createCanvas(bw, bh)
        const pc = probe.getContext('2d')
        pc.imageSmoothingQuality = 'high'
        pc.drawImage(canvas, 0, 0, bw, bh)
        const pd = pc.getImageData(0, 0, bw, bh)
        const q = pd.data
        const threshold = clamp(Math.max(mix(178, 128, look.night * 0.75 + look.neon * 0.35), look.p90 * 0.92), 118, 232)
        const inv = 1 / Math.max(20, 255 - threshold)
        for (let i = 0; i < q.length; i += 4) {
            const m = clamp((lumaOf(q[i], q[i + 1], q[i + 2]) - threshold) * inv)
            const k = m * Math.sqrt(m)
            q[i] *= k
            q[i + 1] *= k
            q[i + 2] *= k
            q[i + 3] = 255
        }
        const wideCanvas = createCanvas(bw, bh)
        const wc = wideCanvas.getContext('2d')
        const wide = wc.createImageData(bw, bh)
        wide.data.set(q)
        blurRgb(q, bw, bh, 3, 2)
        blurRgb(wide.data, bw, bh, 9, 3)
        pc.putImageData(pd, 0, 0)
        wc.putImageData(wide, 0, 0)

        const tightPow = mix(0.28, 0.44, look.night * 0.6 + look.neon * 0.45 + look.highKey * 0.25)
        const widePow = mix(0.32, 0.56, look.night * 0.55 + look.neon * 0.5 + look.golden * 0.2)
        const haloPow = mix(0.14, 0.44, look.outdoorSky * 0.65 + look.lightFocus * 0.5) * (1 - look.night * 0.45)
        const vigPow = mix(0.46, 0.26, look.night * 0.75)

        ctx.save()
        ctx.imageSmoothingQuality = 'high'
        ctx.globalCompositeOperation = 'screen'
        ctx.globalAlpha = tightPow
        ctx.drawImage(probe, 0, 0, W, H)
        ctx.globalAlpha = widePow
        ctx.drawImage(wideCanvas, 0, 0, W, H)
        ctx.globalAlpha = 1
        const hx = look.lightX * W
        const hy = (look.outdoorSky > 0.3 ? mix(look.lightY, Math.min(look.lightY, 0.08), look.outdoorSky * 0.7) : look.lightY) * H
        const halo = ctx.createRadialGradient(hx, hy, 0, hx, hy, H * 0.62)
        const ha = haloPow * clamp(look.exposure + 0.25, 0.35, 1) * 0.8
        halo.addColorStop(0, rgba(look.tint, ha))
        halo.addColorStop(0.45, rgba(look.tint, ha * 0.28))
        halo.addColorStop(1, rgba(look.tint, 0))
        ctx.fillStyle = halo
        ctx.fillRect(0, 0, W, H)
        ctx.restore()

        ctx.save()
        ctx.translate(W / 2, H / 2)
        ctx.scale(W / H, 1)
        const vig = ctx.createRadialGradient(0, 0, H * 0.3, 0, 0, H * 0.72)
        vig.addColorStop(0, rgba(look.dark, 0))
        vig.addColorStop(1, rgba(mixRgb(look.dark, [0, 0, 0], 0.6), vigPow * 0.78))
        ctx.fillStyle = vig
        ctx.fillRect(-H, -H, H * 2, H * 2)
        ctx.restore()
    }

    function harmonizeSubject(subject, look) {
        const W = subject.width
        const H = subject.height
        const ctx = subject.getContext('2d')
        const env = createCanvas(72, 128)
        const ec = env.getContext('2d')
        const data = ec.createImageData(72, 128)
        for (let i = 0; i < data.data.length; i++) data.data[i] = look.env.data[i]
        ec.putImageData(data, 0, 0)
        ctx.save()
        ctx.globalCompositeOperation = 'source-atop'
        ctx.imageSmoothingQuality = 'high'
        ctx.globalAlpha = 0.16
        ctx.drawImage(env, 0, 0, W, H)
        ctx.globalAlpha = 1
        const fade = ctx.createLinearGradient(0, H * 0.74, 0, H)
        fade.addColorStop(0, rgba(look.dark, 0))
        fade.addColorStop(1, rgba(mixRgb(look.dark, [0, 0, 0], 0.5), 0.34))
        ctx.fillStyle = fade
        ctx.fillRect(0, H * 0.7, W, H * 0.3)
        ctx.restore()
    }

    function hasAlpha(img) {
        const c = createCanvas(64, 64).getContext('2d')
        c.drawImage(img, 0, 0, 64, 64)
        const d = c.getImageData(0, 0, 64, 64).data
        let n = 0
        for (let i = 3; i < d.length; i += 4) if (d[i] < 245) n++
        return n > 64 * 64 * 0.02
    }

    async function removeBg(buffer) {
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
            timeout: 25000
        })
        return Buffer.from(res.data)
    }

    function alphaBox(img) {
        const w = 200
        const h = Math.max(2, Math.round((img.height / img.width) * w))
        const c = createCanvas(w, h).getContext('2d')
        c.drawImage(img, 0, 0, w, h)
        const d = c.getImageData(0, 0, w, h).data
        let x0 = w, y0 = h, x1 = -1, y1 = -1, n = 0
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                if (d[(y * w + x) * 4 + 3] < 128) continue
                n++
                x0 = Math.min(x0, x)
                x1 = Math.max(x1, x)
                y0 = Math.min(y0, y)
                y1 = Math.max(y1, y)
            }
        }
        if (n < w * h * 0.02) return null
        return { x0: x0 / w, y0: y0 / h, x1: (x1 + 1) / w, y1: (y1 + 1) / h }
    }

    async function cutout(buffer, tries = 3) {
        let last
        for (let i = 1; i <= tries; i++) {
            try {
                const out = await removeBg(buffer)
                await loadImage(out)
                return out
            } catch (e) {
                last = e
                if (i < tries) await sleep(900 * i)
            }
        }
        throw new Error(`Gagal menghapus background (${last.message}). Coba lagi sebentar.`)
    }

    function cleanEdge(canvas) {
        const { width: w, height: h } = canvas
        const ctx = canvas.getContext('2d')
        const img = ctx.getImageData(0, 0, w, h)
        const d = img.data
        const r = Math.max(1, Math.round(w / 720))
        const rows = new Uint8ClampedArray(w * h)
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                let a = d[(y * w + x) * 4 + 3]
                for (let k = -r; k <= r && a; k++) a = Math.min(a, d[(y * w + Math.max(0, Math.min(w - 1, x + k))) * 4 + 3])
                rows[y * w + x] = a
            }
        }
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                let a = rows[y * w + x]
                for (let k = -r; k <= r && a; k++) a = Math.min(a, rows[Math.max(0, Math.min(h - 1, y + k)) * w + x])
                d[(y * w + x) * 4 + 3] = ((a - 40) * 255) / 190
            }
        }
        ctx.putImageData(img, 0, 0)
    }

    function makeFx() {
        const tiles = []
        for (let n = 0; n < 4; n++) {
            const c = createCanvas(256, 256)
            const x = c.getContext('2d')
            const img = x.createImageData(256, 256)
            for (let i = 0; i < img.data.length; i += 4) {
                const v = 128 + (Math.random() + Math.random() + Math.random() - 1.5) * 90
                img.data[i] = v
                img.data[i + 1] = v
                img.data[i + 2] = v
                img.data[i + 3] = 255
            }
            x.putImageData(img, 0, 0)
            tiles.push(c)
        }
        return { tiles, probe: createCanvas(90, 160) }
    }

    async function audioEnergy(bin, file, duration) {
        const chunks = []
        await new Promise((resolve, reject) => {
            const ff = spawn(bin, ['-v', 'error', '-i', file, '-t', String(duration), '-ac', '1', '-ar', '8000', '-f', 's16le', 'pipe:1'], { stdio: ['ignore', 'pipe', 'ignore'] })
            ff.stdout.on('data', d => chunks.push(d))
            ff.on('error', reject)
            ff.on('close', resolve)
        })
        const pcm = Buffer.concat(chunks)
        const frames = Math.max(1, Math.ceil(duration * FPS))
        const per = 8000 / FPS
        const raw = new Float32Array(frames)
        for (let f = 0; f < frames; f++) {
            let sum = 0
            let n = 0
            for (let i = Math.floor(f * per); i < Math.floor((f + 1) * per) && i * 2 + 1 < pcm.length; i++, n++) {
                const v = pcm.readInt16LE(i * 2) / 32768
                sum += v * v
            }
            raw[f] = n ? Math.sqrt(sum / n) : 0
        }
        const sorted = Float32Array.from(raw).sort()
        const top = sorted[Math.floor(frames * 0.95)] || sorted[frames - 1]
        if (!(top > 0.003)) return null
        const out = new Float32Array(frames)
        let level = 0
        for (let f = 0; f < frames; f++) {
            const v = clamp(raw[f] / top)
            level += (v - level) * (v > level ? 0.6 : 0.16)
            out[f] = level
        }
        return out
    }

    async function loadTracks(queries) {
        await loadFonts()
        const found = await Promise.all(queries.map(lookup))
        return found.map(prepareTrack)
    }

    async function videoInfo(bin, file) {
        const log = await runFfmpeg(bin, ['-hide_banner', '-i', file], true)
        const d = log.match(/Duration:\s*(\d+):(\d+):([\d.]+)/)
        return {
            seconds: d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : 0,
            hasAudio: /Stream #.*Audio:/.test(log)
        }
    }

    function spotifyGlyph(g, cx, cy, r) {
        g.fillStyle = '#1ed760'
        g.beginPath()
        g.arc(cx, cy, r, 0, Math.PI * 2)
        g.fill()
        g.strokeStyle = '#07130c'
        g.lineCap = 'round'
        for (const [k, w] of [[0.98, 0.17], [0.74, 0.15], [0.5, 0.13]]) {
            g.lineWidth = r * w
            g.beginPath()
            g.arc(cx, cy + r * 0.78, r * k, Math.PI * 1.2, Math.PI * 1.8)
            g.stroke()
        }
    }

    function appleGlyph(g, x, y, s) {
        const grad = g.createLinearGradient(x, y, x, y + s)
        grad.addColorStop(0, '#ff6b87')
        grad.addColorStop(1, '#f9243f')
        g.fillStyle = grad
        roundRect(g, x, y, s, s, s * 0.25)
        g.fill()
        g.fillStyle = white(1)
        noteGlyph(g, x + s * 0.5, y + s * 0.5, s * 0.5)
    }

    function cardBase(track, style) {
        const c = createCanvas(TW, TH)
        const g = c.getContext('2d')
        g.imageSmoothingQuality = 'high'
        g.textBaseline = 'alphabetic'
        g.textAlign = 'left'
        if (style.kind === 'spotify') {
            spotifyGlyph(g, 54, 56, 21)
            g.font = font(28, true)
            g.fillStyle = white(0.96)
            g.fillText('Spotify', 86, 66)
            spotifyGlyph(g, TW - 58, 56, 27)
        } else {
            appleGlyph(g, 32, 36, 40)
            g.font = font(28, true)
            g.fillStyle = white(0.96)
            g.fillText('Music', 82, 66)
            g.fillStyle = rgba(style.neon, 0.95)
            noteGlyph(g, TW - 58, 56, 30)
        }
        drawArt(g, track, 34, 106, 172, 172, 22)
        g.strokeStyle = white(0.24)
        g.lineWidth = 2
        roundRect(g, 34, 106, 172, 172, 22)
        g.stroke()
        fitText(g, track.title, 232, 172, TW - 232 - 34, 46, true, white(0.98))
        fitText(g, track.artist, 232, 218, TW - 232 - 34, 32, false, white(0.72))
        g.fillStyle = white(0.96)
        triangle(g, 52, 338, 26, 30, 1)
        return c
    }

    function waveShape(seedText) {
        let s = 2166136261
        for (const ch of seedText) s = Math.imul(s ^ ch.charCodeAt(0), 16777619) >>> 0
        const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296)
        const raw = []
        let v = 0.55
        for (let i = 0; i < BARS; i++) {
            v = clamp(v + (rnd() - 0.5) * 0.95, 0.1, 1)
            raw.push(v)
        }
        return raw.map((x, i) => 0.5 * x + 0.25 * (raw[Math.max(0, i - 1)] + raw[Math.min(BARS - 1, i + 1)]))
    }

    function paintTexture(item, t, e) {
        const g = item.ctx
        g.clearRect(0, 0, TW, TH)
        g.drawImage(item.base, 0, 0)
        const head = t === null ? item.head0 : (item.head0 + t * 0.11) % 1
        const x0 = 98
        const pitch = (TW - 34 - x0) / BARS
        const bw = pitch * 0.58
        for (let i = 0; i < BARS; i++) {
            const d = i / (BARS - 1) - head
            const bump = Math.exp(-(((d * BARS) / 2.6) ** 2))
            const live = t === null ? 0 : 0.12 * e * Math.sin(t * 8 + i * 0.9)
            const h = (14 + item.wave[i] * 58) * (1 + bump * (0.22 + 0.5 * e) + live)
            g.fillStyle = d <= 0 ? white(0.96) : white(0.4)
            roundRect(g, x0 + i * pitch, 338 - h / 2, bw, h, bw / 2)
            g.fill()
        }
    }

    function outlineUV(inset, lineN, arcN) {
        const r = RAD - inset
        const x0 = inset
        const y0 = inset
        const x1 = TW - inset
        const y1 = TH - inset
        const pts = []
        const line = (ax, ay, bx, by) => {
            for (let i = 0; i < lineN; i++) pts.push([ax + ((bx - ax) * i) / lineN, ay + ((by - ay) * i) / lineN])
        }
        const arc = (cx, cy, a0) => {
            for (let i = 0; i <= arcN; i++) {
                const a = a0 + (Math.PI / 2) * (i / arcN)
                pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)])
            }
        }
        line(x0 + r, y0, x1 - r, y0)
        arc(x1 - r, y0 + r, -Math.PI / 2)
        arc(x1 - r, y1 - r, 0)
        line(x1 - r, y1, x0 + r, y1)
        arc(x0 + r, y1 - r, Math.PI / 2)
        arc(x0 + r, y0 + r, Math.PI)
        return pts
    }

    const OUT = outlineUV(0, 14, 6)
    const OUT_IN = outlineUV(8, 14, 6)
    const OUT_SIM = outlineUV(0, 4, 3)
    const ORB_UV = Array.from({ length: 18 }, (_, i) => [Math.cos((i / 18) * Math.PI * 2), Math.sin((i / 18) * Math.PI * 2)])

    function projector(pose) {
        const { cx, cy, sc, yaw, roll, bulge, persp } = pose
        const cyw = Math.cos(yaw)
        const syw = Math.sin(yaw)
        const cr = Math.cos(roll)
        const sr = Math.sin(roll)
        const wc = TW * sc
        const D = persp * wc
        return (u, v) => {
            const X = (u - TW / 2) * sc
            const r = (2 * X) / wc
            const zb = bulge * wc * (1 - r * r)
            const k = D / (D - (X * syw + zb * cyw))
            const x = (X * cyw - zb * syw) * k
            const y = (v - TH / 2) * sc * k
            return [cx + x * cr - y * sr, cy + x * sr + y * cr]
        }
    }

    function itemPoly(item, pose, sim = false) {
        if (item.kind === 'orb') {
            const r = pose.sc * TW * 0.5
            return ORB_UV.map(([x, y]) => [pose.cx + x * r, pose.cy + y * r])
        }
        const P = projector(pose)
        return (sim ? OUT_SIM : OUT).map(([u, v]) => P(u, v))
    }

    function trace(g, pts) {
        g.beginPath()
        g.moveTo(pts[0][0], pts[0][1])
        for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1])
        g.closePath()
    }

    function boundsOf(pts) {
        let x0 = Infinity
        let y0 = Infinity
        let x1 = -Infinity
        let y1 = -Infinity
        for (const [x, y] of pts) {
            if (x < x0) x0 = x
            if (x > x1) x1 = x
            if (y < y0) y0 = y
            if (y > y1) y1 = y
        }
        return { x0, y0, x1, y1 }
    }

    function layerFor(item, w, h) {
        let l = item.layer
        if (!l || l.width < w || l.height < h) {
            l = item.layer = createCanvas(Math.ceil(w * 1.2) + 4, Math.ceil(h * 1.2) + 4)
            item.soft = []
        }
        const g = l.getContext('2d')
        g.setTransform(1, 0, 0, 1, 0, 0)
        g.globalAlpha = 1
        g.globalCompositeOperation = 'source-over'
        g.shadowBlur = 0
        g.imageSmoothingQuality = 'high'
        g.clearRect(0, 0, w + 2, h + 2)
        return g
    }

    function paintCard(scene, item, pose, t, e, front) {
        const { W, H, look } = scene
        const P = projector(pose)
        const pts = OUT.map(([u, v]) => P(u, v))
        const inner = OUT_IN.map(([u, v]) => P(u, v))
        const b = boundsOf(pts)
        const pad = Math.ceil(pose.sc * 100 + 8)
        const lx = Math.floor(b.x0 - pad)
        const ly = Math.floor(b.y0 - pad)
        const lw = Math.ceil(b.x1 - b.x0 + pad * 2)
        const lh = Math.ceil(b.y1 - b.y0 + pad * 2)
        const g = layerFor(item, lw, lh)
        g.translate(-lx, -ly)

        const tmp = [0, 0, 0]
        sampleMap(scene.map, clamp(pose.cx / W), clamp(pose.cy / H), tmp)
        const back = lumaOf(tmp[0], tmp[1], tmp[2])
        const dark = mixRgb(look.dark, [0, 0, 0], 0.55)
        const neon = item.neon
        const a0 = clamp(0.34 + 0.3 * (back / 255), 0.38, 0.7)
        const tl = P(0, 0)
        const br = P(TW, TH)

        g.save()
        trace(g, pts)
        g.clip()
        g.globalAlpha = 0.96
        g.drawImage(front ? scene.glassAll : scene.glassBack, 0, 0, W, H)
        g.globalAlpha = 1
        const body = g.createLinearGradient(tl[0], tl[1], br[0], br[1])
        body.addColorStop(0, rgba(mixRgb(dark, neon, 0.42), a0))
        body.addColorStop(1, rgba(mixRgb(dark, neon, 0.16), Math.min(0.9, a0 + 0.1)))
        g.fillStyle = body
        g.fillRect(b.x0 - 2, b.y0 - 2, b.x1 - b.x0 + 4, b.y1 - b.y0 + 4)
        const spec = g.createRadialGradient(tl[0], tl[1], 0, tl[0], tl[1], pose.sc * TW * 0.9)
        spec.addColorStop(0, white(0.17))
        spec.addColorStop(1, white(0))
        g.fillStyle = spec
        g.fillRect(b.x0 - 2, b.y0 - 2, b.x1 - b.x0 + 4, b.y1 - b.y0 + 4)
        if (t !== null) {
            const pos = ((t * 0.16 + item.phase * 0.13) % 1.4) - 0.2
            const sheen = g.createLinearGradient(tl[0], tl[1], br[0], br[1])
            const L = look.light
            sheen.addColorStop(clamp(pos - 0.14), rgba(L, 0))
            sheen.addColorStop(clamp(pos), rgba(L, 0.15))
            sheen.addColorStop(clamp(pos + 0.14), rgba(L, 0))
            g.fillStyle = sheen
            g.fillRect(b.x0 - 2, b.y0 - 2, b.x1 - b.x0 + 4, b.y1 - b.y0 + 4)
        }
        g.restore()

        paintTexture(item, t, e)
        const strips = clamp(Math.round((pose.sc * TW) / 9), 12, 32)
        const du = TW / strips
        for (let i = 0; i < strips; i++) {
            const u0 = i * du
            const a = P(u0, 0)
            const c = P(u0, TH)
            const d = P(u0 + du, 0)
            const ax = (d[0] - a[0]) / du
            const ay = (d[1] - a[1]) / du
            const bx = (c[0] - a[0]) / TH
            const by = (c[1] - a[1]) / TH
            const sw = Math.min(du + 0.9, TW - u0)
            g.setTransform(ax, ay, bx, by, a[0] - ax * u0 - lx, a[1] - ay * u0 - ly)
            g.drawImage(item.tex, u0, 0, sw, TH, u0, 0, sw, TH)
        }
        g.setTransform(1, 0, 0, 1, -lx, -ly)

        const wide = Math.max(1.8, 7.5 * pose.sc)
        const glowK = scene.glow * (0.82 + 0.4 * e)
        g.lineJoin = 'round'
        g.save()
        trace(g, pts)
        g.clip()
        g.strokeStyle = rgba(neon, 0.2 * glowK)
        g.lineWidth = wide * 4.5
        trace(g, pts)
        g.stroke()
        g.restore()
        g.save()
        g.shadowColor = rgba(neon, clamp(0.95 * glowK))
        g.shadowBlur = 46 * pose.sc * (0.85 + 0.45 * e)
        g.strokeStyle = rgba(neon, 0.9)
        g.lineWidth = wide
        trace(g, pts)
        g.stroke()
        g.restore()
        g.strokeStyle = rgba(mixRgb(neon, [255, 255, 255], 0.62), 0.94)
        g.lineWidth = wide * 0.42
        trace(g, pts)
        g.stroke()
        g.strokeStyle = white(0.2)
        g.lineWidth = wide * 0.3
        trace(g, inner)
        g.stroke()
        return { lx, ly, lw, lh }
    }

    function paintOrb(scene, item, pose, t, e) {
        const r = pose.sc * TW * 0.5 * (1 + 0.09 * e)
        const pad = Math.ceil(r * 0.9 + 10)
        const c = Math.ceil(r + pad)
        const size = c * 2
        const g = layerFor(item, size, size)
        const neon = item.neon
        const glowK = scene.glow * (0.82 + 0.4 * e)
        g.save()
        g.shadowColor = rgba(mixRgb(neon, [255, 255, 255], 0.5), clamp(0.85 * glowK))
        g.shadowBlur = r * 0.9
        const fill = g.createRadialGradient(c - r * 0.3, c - r * 0.35, r * 0.05, c, c, r)
        fill.addColorStop(0, white(0.98))
        fill.addColorStop(1, 'rgba(214,224,238,0.9)')
        g.fillStyle = fill
        g.beginPath()
        g.arc(c, c, r, 0, Math.PI * 2)
        g.fill()
        g.restore()
        g.strokeStyle = white(0.85)
        g.lineWidth = Math.max(1.5, r * 0.05)
        g.beginPath()
        g.arc(c, c, r * 0.94, 0, Math.PI * 2)
        g.stroke()
        const on = t === null ? true : Math.floor(t / 2.2 + item.phase) % 2 === 0
        g.fillStyle = 'rgba(38,44,58,0.94)'
        if (on) pause(g, c, c, r * 0.72, 'rgba(38,44,58,0.94)')
        else triangle(g, c + r * 0.06, c, r * 0.62, r * 0.74, 1)
        return { lx: Math.round(pose.cx - c), ly: Math.round(pose.cy - c), lw: size, lh: size }
    }

    function softOf(item, level, box) {
        const f = 2 ** level
        const w = Math.max(2, Math.ceil(box.lw / f))
        const h = Math.max(2, Math.ceil(box.lh / f))
        let c = item.soft[level]
        if (!c || c.width < w + 2 || c.height < h + 2) c = item.soft[level] = createCanvas(w + 4, h + 4)
        const g = c.getContext('2d')
        g.setTransform(1, 0, 0, 1, 0, 0)
        g.clearRect(0, 0, c.width, c.height)
        g.imageSmoothingQuality = 'high'
        g.drawImage(item.layer, 0, 0, box.lw, box.lh, 0, 0, w, h)
        return { canvas: c, w, h }
    }

    function makeItems(tracks) {
        const items = tracks.map((track, i) => {
            const style = STYLES[i % STYLES.length]
            const tex = createCanvas(TW, TH)
            return {
                kind: 'card',
                track,
                style,
                base: cardBase(track, style),
                tex,
                ctx: tex.getContext('2d'),
                wave: waveShape(`${track.title}${track.artist}`),
                head0: 0.3 + ((i * 37) % 40) / 100,
                roll0: (i % 2 ? 1 : -1) * (0.025 + ((i * 13) % 5) * 0.011),
                phase: i * 1.9,
                size: 1
            }
        })
        items.splice(Math.min(items.length, Math.round((items.length + 1) / 4)), 0, { kind: 'orb', style: STYLES[2], phase: 4.2, roll0: 0, size: 0.4 })
        const n = items.length
        items.forEach((it, i) => {
            it.slot = i
            it.lift = it.kind === 'orb' ? 0 : i % 2 ? 1 : -1
            it.phi = Math.PI / n + (Math.PI * 2 * i) / n
        })
        return items
    }

    function poseAt(ring, item, t, e, grow = 1, spin = 0) {
        const phi = item.phi + ring.omega * t + spin
        const s = Math.sin(phi)
        const c = Math.cos(phi)
        const k = ring.scale * grow * (1 + 0.016 * e)
        const pw = 1 + 0.26 * c
        const py = 1 + 0.16 * c
        return {
            cx: ring.cx + ring.Rx * k * s * (1 + 0.12 * c),
            cy: ring.cy + ring.Ry * k * c * py + item.lift * ring.rise * k + ring.bob * Math.sin(t * 1.35 + item.phase),
            sc: (ring.card * item.size * pw * grow) / TW,
            yaw: ring.yaw * s,
            roll: item.roll0 + 0.025 * Math.sin(t * 0.8 + item.phase),
            bulge: 0.17 * c,
            persp: 2.4,
            c,
            s,
            phi
        }
    }

    function segDist(p, a, b) {
        const dx = b[0] - a[0]
        const dy = b[1] - a[1]
        const l = dx * dx + dy * dy
        const k = l ? clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l) : 0
        return Math.hypot(p[0] - a[0] - k * dx, p[1] - a[1] - k * dy)
    }

    function segCross(a, b, c, d) {
        const side = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]))
        return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b)
    }

    function insidePoly(pt, poly) {
        let inside = false
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
            const [xi, yi] = poly[i]
            const [xj, yj] = poly[j]
            if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside
        }
        return inside
    }

    function polyGap(A, B) {
        let best = Infinity
        for (let i = 0; i < A.length; i++) {
            const a0 = A[i]
            const a1 = A[(i + 1) % A.length]
            for (let j = 0; j < B.length; j++) {
                const b0 = B[j]
                const b1 = B[(j + 1) % B.length]
                if (segCross(a0, a1, b0, b1)) return 0
                best = Math.min(best, segDist(b0, a0, a1), segDist(a0, b0, b1))
            }
        }
        if (insidePoly(A[0], B) || insidePoly(B[0], A)) return 0
        return best
    }

    function ringGap(ring, items, W, H, margin) {
        const steps = 180
        const period = (Math.PI * 2) / ring.omega
        let best = Infinity
        let worst = 0
        for (let k = 0; k < steps; k++) {
            const t = (k / steps) * period
            const polys = items.map(it => itemPoly(it, poseAt(ring, it, t, 0), true))
            const boxes = polys.map(boundsOf)
            for (let i = 0; i < boxes.length; i++) {
                const a = boxes[i]
                worst = Math.max(worst, margin - a.x0, a.x1 - (W - margin), margin - a.y0, a.y1 - (H - margin))
                for (let j = i + 1; j < boxes.length; j++) {
                    const b = boxes[j]
                    const dx = Math.max(b.x0 - a.x1, a.x0 - b.x1, 0)
                    const dy = Math.max(b.y0 - a.y1, a.y0 - b.y1, 0)
                    if (Math.hypot(dx, dy) > best) continue
                    best = Math.min(best, polyGap(polys[i], polys[j]))
                }
            }
        }
        return worst > 0 ? -1 - worst : best
    }

    function fitRing(items, W, H, box) {
        const cx = box ? clamp(mix(((box.x0 + box.x1) / 2) * W, W / 2, 0.55), W * 0.42, W * 0.58) : W / 2
        const top = box ? box.y0 * H : H * 0.18
        const height = box ? (box.y1 - box.y0) * H : H * 0.7
        const cy = clamp(top + height * 0.42, H * 0.4, H * 0.52)
        const margin = W * 0.02
        const need = W * 0.015 + H * 0.008
        const make = (Ry, rise, card) => ({
            cx,
            cy,
            Ry,
            rise,
            card,
            Rx: clamp(Math.min(cx, W - cx) - margin - card * 0.62, W * 0.12, W * 0.42),
            omega: SPIN,
            scale: 1,
            bob: H * 0.004,
            yaw: 0.55
        })
        const gapOf = ring => ringGap(ring, items, W, H, margin)
        let best = null
        let fallback = null
        for (const k of [0.27, 0.23, 0.19]) {
            for (const r of [0.02, 0.05, 0.08]) {
                let lo = W * 0.1
                let hi = W * 0.4
                const first = make(H * k, H * r, lo)
                const g0 = gapOf(first)
                if (!fallback || g0 > fallback.gap) fallback = { ring: first, gap: g0 }
                if (g0 < need) continue
                for (let i = 0; i < 7; i++) {
                    const mid = (lo + hi) / 2
                    if (gapOf(make(H * k, H * r, mid)) >= need) lo = mid
                    else hi = mid
                }
                if (!best || lo > best.card * 1.02) best = make(H * k, H * r, lo)
            }
        }
        return best || fallback.ring
    }

    function refreshGlass(scene) {
        const { background, subject } = scene
        scene.gs ??= [createCanvas(40, 71), createCanvas(40, 71)]
        const [a, b] = scene.gs
        const ga = a.getContext('2d')
        const gb = b.getContext('2d')
        ga.imageSmoothingQuality = 'high'
        gb.imageSmoothingQuality = 'high'
        ga.clearRect(0, 0, 40, 71)
        gb.clearRect(0, 0, 40, 71)
        ga.drawImage(background, 0, 0, 40, 71)
        gb.drawImage(background, 0, 0, 40, 71)
        if (subject) gb.drawImage(subject, 0, 0, 40, 71)
        scene.glassBack = a
        scene.glassAll = b
        scene.map = makeMap(b, 40, 71, 1, 2)
    }

    function buildScene({ W, H, tracks, background, subject, box, look, energy = null, clip = null }) {
        const items = makeItems(tracks)
        const ring = fitRing(items, W, H, box)
        for (const it of items) it.neon = mixRgb(it.style.neon, look.accent, 0.1)
        const glow = mix(0.62, 1, clamp(look.night * 0.8 + look.neon * 0.4 + (1 - look.exposure) * 0.3))
        const region = box
            ? { x: Math.floor(clamp(box.x0 - 0.03) * W), y: Math.floor(clamp(box.y0 - 0.03) * H), w: 0, h: 0 }
            : { x: 0, y: 0, w: W, h: H }
        if (box) {
            region.w = Math.min(W - region.x, Math.ceil((clamp(box.x1 + 0.03) - clamp(box.x0 - 0.03)) * W))
            region.h = Math.min(H - region.y, Math.ceil((clamp(box.y1 + 0.03) - clamp(box.y0 - 0.03)) * H))
        }
        const scene = {
            W,
            H,
            S: W / 1080,
            items,
            ring,
            background,
            subject,
            look,
            energy,
            glow,
            region,
            fx: makeFx(),
            lit: null
        }
        scene.paint = first => {
            shadeBackground(background, look)
            if (first) look.env = makeMap(background, 72, 128, 7, 3)
            if (subject) harmonizeSubject(subject, look)
            scene.tick = (scene.tick || 0) + 1
            if (first || scene.tick % 3 === 0) refreshGlass(scene)
        }
        scene.paint(true)
        if (clip) clip.after = () => scene.paint(false)
        return scene
    }

    function ringPoint(ring, phi, k, lift) {
        const c = Math.cos(phi)
        return [ring.cx + ring.Rx * k * Math.sin(phi) * (1 + 0.12 * c), ring.cy + ring.Ry * k * c * (1 + 0.16 * c) + lift, c]
    }

    function finishFrame(ctx, scene, frame, e, grain) {
        const { W, H, look, fx } = scene
        const pc = fx.probe.getContext('2d')
        pc.imageSmoothingQuality = 'low'
        pc.drawImage(ctx.canvas, 0, 0, 90, 160)
        const img = pc.getImageData(0, 0, 90, 160)
        const q = img.data
        const thresh = mix(148, 184, clamp(look.exposure))
        const inv = 1 / Math.max(30, 255 - thresh)
        for (let i = 0; i < q.length; i += 4) {
            const k = Math.pow(clamp((lumaOf(q[i], q[i + 1], q[i + 2]) - thresh) * inv), 1.45)
            q[i] *= k
            q[i + 1] *= k
            q[i + 2] *= k
        }
        blurRgb(q, 90, 160, 2, 3)
        pc.putImageData(img, 0, 0)
        const glow = mix(0.3, 0.5, look.night * 0.55 + look.golden * 0.25 + look.neon * 0.35) * (1 - look.highKey * 0.55) * (1 + (e || 0) * 0.35)

        ctx.save()
        ctx.imageSmoothingQuality = 'low'
        ctx.globalCompositeOperation = 'screen'
        ctx.globalAlpha = clamp(glow, 0, 0.8)
        ctx.drawImage(fx.probe, 0, 0, W, H)
        if (grain) {
            const ox = (frame * 97) % 256
            const oy = (frame * 61) % 256
            ctx.globalCompositeOperation = 'overlay'
            ctx.globalAlpha = mix(0.085, 0.05, clamp(look.exposure))
            ctx.translate(ox, oy)
            ctx.fillStyle = ctx.createPattern(fx.tiles[frame % 4], 'repeat')
            ctx.fillRect(-ox, -oy, W, H)
        }
        ctx.restore()
    }

    function lightSubject(scene, poses, e) {
        const { subject, W, H, items, region } = scene
        const { x, y, w, h } = region
        scene.lit ??= createCanvas(W, H)
        const g = scene.lit.getContext('2d')
        g.globalCompositeOperation = 'source-over'
        g.clearRect(x, y, w, h)
        g.drawImage(subject, x, y, w, h, x, y, w, h)
        g.save()
        g.beginPath()
        g.rect(x, y, w, h)
        g.clip()
        g.globalCompositeOperation = 'source-atop'
        for (let i = 0; i < items.length; i++) {
            const p = poses[i]
            const r = p.sc * TW * 0.95
            const near = 0.45 + 0.55 * ((p.c + 1) / 2)
            const k = g.createRadialGradient(p.cx, p.cy, 0, p.cx, p.cy, r)
            k.addColorStop(0, rgba(items[i].neon, (0.2 + 0.2 * e) * near * scene.glow))
            k.addColorStop(1, rgba(items[i].neon, 0))
            g.fillStyle = k
            g.fillRect(p.cx - r, p.cy - r, r * 2, r * 2)
        }
        g.restore()
        return scene.lit
    }

    function drawTrail(ctx, scene, item, pose, k, e, alpha) {
        const { ring, S } = scene
        const steps = 16
        const span = 0.62
        const lift = item.lift * ring.rise * k
        const base = pose.sc * TH * 0.2 * (1 + 0.15 * pose.c)
        const path = []
        for (let i = 0; i <= steps; i++) path.push(ringPoint(ring, pose.phi - (span * i) / steps, k, lift))
        const left = []
        const right = []
        for (let i = 0; i <= steps; i++) {
            const a = path[Math.max(0, i - 1)]
            const b = path[Math.min(steps, i + 1)]
            const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
            const nx = -(b[1] - a[1]) / len
            const ny = (b[0] - a[0]) / len
            const w = Math.max(1.2 * S, base * Math.pow(1 - i / steps, 0.8)) / 2
            left.push([path[i][0] + nx * w, path[i][1] + ny * w])
            right.push([path[i][0] - nx * w, path[i][1] - ny * w])
        }
        const head = path[0]
        const tail = path[steps]
        const grad = ctx.createLinearGradient(head[0], head[1], tail[0], tail[1])
        const peak = alpha * scene.glow * (0.36 + 0.4 * e)
        grad.addColorStop(0, rgba(item.neon, peak))
        grad.addColorStop(0.45, rgba(item.neon, peak * 0.32))
        grad.addColorStop(1, rgba(item.neon, 0))
        ctx.save()
        ctx.globalCompositeOperation = 'lighter'
        ctx.fillStyle = grad
        ctx.beginPath()
        ctx.moveTo(left[0][0], left[0][1])
        for (let i = 1; i <= steps; i++) ctx.lineTo(left[i][0], left[i][1])
        for (let i = steps; i >= 0; i--) ctx.lineTo(right[i][0], right[i][1])
        ctx.closePath()
        ctx.fill()
        ctx.restore()
    }

    function showItem(ctx, scene, item, pose, prev, t, e, alpha, front) {
        const box = item.kind === 'orb' ? paintOrb(scene, item, pose, t, e) : paintCard(scene, item, pose, t, e, front)
        const vx = pose.cx - prev.cx
        const vy = pose.cy - prev.cy
        const level = Math.round(clamp(-pose.c * 1.15 - 0.1) * 2.2)
        ctx.save()
        ctx.imageSmoothingQuality = 'high'
        if (Math.hypot(vx, vy) > 4 * scene.S) {
            const soft = softOf(item, 2, box)
            for (const [k, a] of [[0.8, 0.2], [1.6, 0.11], [2.4, 0.05]]) {
                ctx.globalAlpha = alpha * a
                ctx.drawImage(soft.canvas, 0, 0, soft.w, soft.h, box.lx - vx * k, box.ly - vy * k, box.lw, box.lh)
            }
        }
        ctx.globalAlpha = alpha
        if (level > 0) {
            const soft = softOf(item, level, box)
            ctx.drawImage(soft.canvas, 0, 0, soft.w, soft.h, box.lx, box.ly, box.lw, box.lh)
        } else ctx.drawImage(item.layer, 0, 0, box.lw, box.lh, box.lx, box.ly, box.lw, box.lh)
        ctx.restore()
    }

    function introAt(t) {
        const k = clamp(t / 1.7)
        return { grow: 0.5 + 0.5 * easeOut(k), spin: (1 - easeOut(k)) * 2.6 }
    }

    function energyAt(scene, t, frame) {
        if (t === null) return 0.5
        if (scene.energy) return scene.energy[Math.min(frame, scene.energy.length - 1)]
        return 0.38 + 0.2 * Math.sin(t * 5.2) * Math.sin(t * 1.3 + 1)
    }

    function renderFrame(ctx, scene, t, grain = true) {
        const { items, ring, background, subject } = scene
        const still = t === null
        const frame = still ? 0 : Math.round(t * FPS)
        const e = energyAt(scene, t, frame)
        const tt = still ? 0 : t
        const dt = still ? 0.16 : 0.07
        const now = still ? { grow: 1, spin: 0 } : introAt(t)
        const before = still ? now : introAt(t - dt)
        const poses = items.map(it => poseAt(ring, it, tt, e, now.grow, now.spin))
        const prevs = items.map(it => poseAt(ring, it, tt - dt, e, before.grow, before.spin))
        const k = now.grow * (1 + 0.016 * e)
        const order = items.map((_, i) => i).sort((a, b) => poses[a].c - poses[b].c)
        const alphaOf = i => {
            const fade = still ? 1 : clamp((t - 0.08 * i) / 0.55)
            return fade * (1 - 0.32 * Math.max(0, -poses[i].c))
        }

        ctx.save()
        ctx.globalAlpha = 1
        ctx.globalCompositeOperation = 'source-over'
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(background, 0, 0)
        for (const i of order) {
            if (poses[i].c >= 0) continue
            drawTrail(ctx, scene, items[i], poses[i], k, e, alphaOf(i))
            showItem(ctx, scene, items[i], poses[i], prevs[i], still ? null : t, e, alphaOf(i), false)
        }
        if (subject) {
            const { x, y, w, h } = scene.region
            ctx.drawImage(lightSubject(scene, poses, e), x, y, w, h, x, y, w, h)
        }
        for (const i of order) {
            if (poses[i].c < 0) continue
            drawTrail(ctx, scene, items[i], poses[i], k, e, alphaOf(i))
            showItem(ctx, scene, items[i], poses[i], prevs[i], still ? null : t, e, alphaOf(i), true)
        }
        ctx.restore()
        finishFrame(ctx, scene, frame, e, grain)
    }

    function drawNight(ctx, W, H) {
        const g = ctx.createLinearGradient(0, 0, 0, H)
        g.addColorStop(0, '#04060f')
        g.addColorStop(0.45, '#0a1230')
        g.addColorStop(0.78, '#141a34')
        g.addColorStop(1, '#0a0d18')
        ctx.fillStyle = g
        ctx.fillRect(0, 0, W, H)
        const cols = [[255, 196, 96], [255, 92, 164], [90, 210, 255], [255, 232, 170]]
        for (let i = 0; i < 38; i++) {
            const x = (((i * 197) % 100) / 100) * W
            const y = (0.16 + ((i * 89) % 50) / 100) * H
            const r = (0.012 + ((i * 53) % 7) / 100) * W
            const c = ctx.createRadialGradient(x, y, 0, x, y, r)
            c.addColorStop(0, rgba(cols[i % 4], 0.8))
            c.addColorStop(1, rgba(cols[i % 4], 0))
            ctx.fillStyle = c
            ctx.fillRect(x - r, y - r, r * 2, r * 2)
        }
        const floor = ctx.createLinearGradient(0, H * 0.72, 0, H)
        floor.addColorStop(0, 'rgba(10,14,28,0)')
        floor.addColorStop(1, 'rgba(6,8,16,0.85)')
        ctx.fillStyle = floor
        ctx.fillRect(0, H * 0.72, W, H * 0.28)
    }

    async function composePhoto(W, H, photoBuffer) {
        const background = createCanvas(W, H)
        const bg = background.getContext('2d')
        bg.imageSmoothingQuality = 'high'
        if (!photoBuffer) {
            drawNight(bg, W, H)
            return { background, subject: null, box: null }
        }

        let img = await loadImage(photoBuffer).catch(() => { throw new Error('Foto tidak valid.') })
        if (!img.width || !img.height || img.width * img.height > 25000000) throw new Error('Dimensi gambar tidak valid.')
        const subject = createCanvas(W, H)
        const pen = subject.getContext('2d')
        pen.imageSmoothingQuality = 'high'

        if (hasAlpha(img)) {
            const box = alphaBox(img)
            drawNight(bg, W, H)
            if (!box) return { background, subject: null, box: null }
            const sw = (box.x1 - box.x0) * img.width
            const sh = (box.y1 - box.y0) * img.height
            const k = Math.min((W * 0.6) / sw, (H * 0.72) / sh)
            pen.drawImage(img, box.x0 * img.width, box.y0 * img.height, sw, sh, W / 2 - (sw * k) / 2, H * 0.9 - sh * k, sw * k, sh * k)
        } else {
            const k0 = Math.min(1, 1920 / Math.max(img.width, img.height))
            const small = createCanvas(Math.round(img.width * k0), Math.round(img.height * k0))
            small.getContext('2d').drawImage(img, 0, 0, small.width, small.height)
            const input = await small.encode('jpeg', 92)
            img = await loadImage(input)
            const cut = await loadImage(await cutout(input))
            const box = alphaBox(cut)
            let k = Math.max(W / img.width, H / img.height)
            let ox = (W - img.width * k) / 2
            let oy = (H - img.height * k) / 2
            if (box) {
                const ph = (box.y1 - box.y0) * img.height * k
                if (ph < H * 0.55) k *= Math.min(1.6, (H * 0.55) / ph)
                ox = clamp(W / 2 - ((box.x0 + box.x1) / 2) * img.width * k, W - img.width * k, 0)
                oy = clamp(H * 0.52 - ((box.y0 + box.y1) / 2) * img.height * k, H - img.height * k, 0)
            }
            bg.drawImage(img, ox, oy, img.width * k, img.height * k)
            if (!box) return { background, subject: null, box: null }
            pen.drawImage(cut, ox, oy, img.width * k, img.height * k)
        }
        cleanEdge(subject)
        return { background, subject, box: alphaBox(subject) }
    }

    async function preparePhoto(W, H, photoBuffer) {
        const layers = await composePhoto(W, H, photoBuffer)
        layers.look = readScene(layers.background)
        return layers
    }

    async function cutKeys(dir, frames, keys) {
        const files = new Array(keys.length).fill(null)
        const one = async n => {
            const out = await cutout(await fs.readFile(path.join(dir, frames[keys[n]])))
            const file = path.join(dir, `m${String(n).padStart(4, '0')}.png`)
            await fs.writeFile(file, out)
            files[n] = file
        }
        await one(0)

        let next = 1
        let failed = 0
        let streak = 0
        const worker = async () => {
            while (next < keys.length && streak < 6) {
                const n = next++
                try {
                    await one(n)
                    streak = 0
                } catch {
                    failed++
                    streak++
                }
            }
        }
        await Promise.all(Array.from({ length: CUTOUT_WORKERS }, worker))
        if (streak >= 6 || failed > keys.length * 0.2) throw new Error('Server remove bg menolak terlalu banyak frame. Coba lagi nanti atau pakai video lebih pendek.')

        let previous = files[0]
        return files.map(f => (previous = f || previous))
    }

    async function prepareClip(W, H, dir, frames, rate) {
        const step = Math.max(1, Math.round(FPS / rate))
        const keys = []
        for (let i = 0; i < frames.length; i += step) keys.push(i)
        if (keys[keys.length - 1] !== frames.length - 1) keys.push(frames.length - 1)
        const files = await cutKeys(dir, frames, keys)

        let box = null
        for (let n = 0; n < files.length; n += 2) {
            const b = alphaBox(await loadImage(await fs.readFile(files[n])))
            if (!b) continue
            box = box
                ? { x0: Math.min(box.x0, b.x0), y0: Math.min(box.y0, b.y0), x1: Math.max(box.x1, b.x1), y1: Math.max(box.y1, b.y1) }
                : b
        }

        const background = createCanvas(W, H)
        const subject = createCanvas(W, H)
        const matte = createCanvas(W, H)
        const bg = background.getContext('2d')
        const pen = subject.getContext('2d')
        const mc = matte.getContext('2d')
        const cache = new Map()
        const mask = async n => {
            if (!cache.has(n)) {
                if (cache.size > 3) cache.delete(cache.keys().next().value)
                cache.set(n, await loadImage(await fs.readFile(files[n])))
            }
            return cache.get(n)
        }

        const clip = { background, subject, box, look: null, after: null }
        let shown = -1
        clip.show = async f => {
            if (f === shown) return
            shown = f
            const frame = await loadImage(await fs.readFile(path.join(dir, frames[f])))
            let a = 0
            while (a < keys.length - 2 && keys[a + 1] <= f) a++
            const b = Math.min(keys.length - 1, a + 1)
            const w = keys[b] === keys[a] ? 0 : clamp((f - keys[a]) / (keys[b] - keys[a]))
            mc.globalCompositeOperation = 'source-over'
            mc.clearRect(0, 0, W, H)
            mc.globalAlpha = 1 - w
            mc.drawImage(await mask(a), 0, 0, W, H)
            if (w > 0) {
                mc.globalCompositeOperation = 'lighter'
                mc.globalAlpha = w
                mc.drawImage(await mask(b), 0, 0, W, H)
            }
            mc.globalAlpha = 1
            mc.globalCompositeOperation = 'source-over'
            bg.drawImage(frame, 0, 0, W, H)
            pen.globalCompositeOperation = 'source-over'
            pen.clearRect(0, 0, W, H)
            pen.drawImage(frame, 0, 0, W, H)
            pen.globalCompositeOperation = 'destination-in'
            pen.drawImage(matte, 0, 0)
            pen.globalCompositeOperation = 'source-over'
            cleanEdge(subject)
            if (clip.after) clip.after()
        }
        await clip.show(0)
        clip.look = readScene(background)
        return clip
    }

    async function renderStatic({ queries, photo, video }) {
        const tracks = await loadTracks(queries)
        const tmpDir = path.join(os.tmpdir(), `postermusic4-${crypto.randomUUID()}`)
        await fs.mkdir(tmpDir, { recursive: true })
        try {
            if (video) {
                const input = path.join(tmpDir, 'in.bin')
                const first = path.join(tmpDir, 'first.jpg')
                await fs.writeFile(input, video)
                await runFfmpeg(await resolveFfmpeg(), ['-y', '-loglevel', 'error', '-i', input, '-frames:v', '1', '-q:v', '2', first])
                photo = await fs.readFile(first)
            }
            const layers = await preparePhoto(STATIC_W, STATIC_H, photo)
            const scene = buildScene({ W: STATIC_W, H: STATIC_H, tracks, ...layers })
            const canvas = createCanvas(STATIC_W, STATIC_H)
            const ctx = canvas.getContext('2d')
            ctx.imageSmoothingQuality = 'high'
            renderFrame(ctx, scene, null)
            return { buffer: await canvas.encode('jpeg', 94) }
        } finally {
            await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {})
        }
    }

    async function renderVideo({ queries, photo, video, duration, audioIdx, originalAudio, notify }) {
        const ffmpegBin = await resolveFfmpeg()
        const tracks = await loadTracks(queries)
        const tmpDir = path.join(os.tmpdir(), `postermusic4-${crypto.randomUUID()}`)
        await fs.mkdir(tmpDir, { recursive: true })
        const outPath = path.join(tmpDir, 'out.mp4')

        try {
            let frames = []
            let inputPath = null
            let inputHasAudio = false

            if (video) {
                inputPath = path.join(tmpDir, 'in.bin')
                await fs.writeFile(inputPath, video)
                const info = await videoInfo(ffmpegBin, inputPath)
                inputHasAudio = info.hasAudio
                if (info.seconds > 0) duration = Math.min(duration, Math.round(info.seconds * 10) / 10)
                await runFfmpeg(ffmpegBin, [
                    '-y', '-hide_banner', '-loglevel', 'error', '-i', inputPath, '-t', String(duration),
                    '-vf', `fps=${FPS},scale=${VIDEO_W}:${VIDEO_H}:force_original_aspect_ratio=increase,crop=${VIDEO_W}:${VIDEO_H}`,
                    '-q:v', '4', path.join(tmpDir, 'f%04d.jpg')
                ])
                frames = (await fs.readdir(tmpDir)).filter(f => /^f\d+\.jpg$/.test(f)).sort()
                if (!frames.length) throw new Error('Video tidak bisa dibaca.')
                duration = Math.min(duration, frames.length / FPS)
            }

            const chosen = tracks[audioIdx]?.previewUrl ? tracks[audioIdx] : tracks.find(t => t.previewUrl)
            let audioPath = null
            let audioTrack = null
            if (!(originalAudio && inputHasAudio) && chosen) {
                try {
                    const buf = await grab(chosen.previewUrl, 15000)
                    if (buf.length > 4096) {
                        audioPath = path.join(tmpDir, 'preview.m4a')
                        await fs.writeFile(audioPath, buf)
                        audioTrack = chosen
                    }
                } catch {}
            }
            if (!audioPath && inputHasAudio) audioPath = inputPath

            let clip = null
            let layers
            if (video) {
                const rate = duration <= 10 ? 8 : duration <= 15 ? 6 : 5
                const cuts = Math.ceil(frames.length / Math.max(1, Math.round(FPS / rate))) + 1
                await notify(`⏳ Menghapus background ${cuts} frame video, tunggu, prosesnya lebih lama dari foto.`)
                clip = await prepareClip(VIDEO_W, VIDEO_H, tmpDir, frames, rate)
                layers = clip
            } else layers = await preparePhoto(VIDEO_W, VIDEO_H, photo)
            const energy = audioPath ? await audioEnergy(ffmpegBin, audioPath, duration).catch(() => null) : null
            const scene = buildScene({
                W: VIDEO_W,
                H: VIDEO_H,
                tracks,
                background: layers.background,
                subject: layers.subject,
                box: layers.box,
                look: layers.look,
                energy,
                clip
            })

            const canvas = createCanvas(VIDEO_W, VIDEO_H)
            const ctx = canvas.getContext('2d')
            ctx.imageSmoothingQuality = 'high'

            const args = [
                '-y', '-hide_banner', '-loglevel', 'error',
                '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${VIDEO_W}x${VIDEO_H}`, '-r', String(FPS), '-i', 'pipe:0'
            ]
            if (audioPath) args.push('-i', audioPath, '-map', '0:v:0', '-map', '1:a:0')
            args.push('-t', String(duration), '-vf', 'noise=alls=5:allf=t+u', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-movflags', '+faststart')
            if (audioPath) {
                const fadeAt = Math.max(0, duration - 1).toFixed(2)
                args.push('-af', `afade=t=in:st=0:d=0.3,afade=t=out:st=${fadeAt}:d=1,apad`, '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2')
            } else args.push('-an')
            args.push(outPath)

            const ff = spawn(ffmpegBin, args, { stdio: ['pipe', 'ignore', 'pipe'] })
            let ffErr = ''
            ff.stderr.on('data', d => { ffErr += d.toString() })
            ff.stdin.on('error', () => {})
            let closed = false
            const done = new Promise((resolve, reject) => {
                ff.on('error', e => {
                    closed = true
                    reject(e.code === 'ENOENT' ? new Error('FFmpeg tidak ditemukan di server bot.') : e)
                })
                ff.on('close', code => {
                    closed = true
                    code === 0 ? resolve() : reject(new Error(`FFmpeg gagal (code ${code}): ${ffErr.trim().slice(-400)}`))
                })
            })
            done.catch(() => {})

            const total = Math.round(duration * FPS)
            for (let f = 0; f < total && !closed; f++) {
                if (clip) await clip.show(Math.min(frames.length - 1, f))
                renderFrame(ctx, scene, f / FPS, false)
                const data = ctx.getImageData(0, 0, VIDEO_W, VIDEO_H).data
                if (!ff.stdin.write(Buffer.from(data.buffer, data.byteOffset, data.byteLength))) {
                    await Promise.race([new Promise(r => ff.stdin.once('drain', r)), done])
                }
                await new Promise(r => setImmediate(r))
            }
            ff.stdin.end()
            await done
            return { buffer: await fs.readFile(outPath), audioTrack, duration }
        } finally {
            await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {})
        }
    }

    const CMD = /^(\S?)(postermusic4(?:vid|img)?|pm4)\b/i
    const rawText = (m.text || m.msg?.caption || m.body || '').trim()
    const cmdMatch = rawText.match(CMD)
    const prefix = cmdMatch?.[1] ?? '.'
    const usedCmd = (cmdMatch?.[2] || 'postermusic4').toLowerCase()

    const strip = v => (v || '').trim().replace(CMD, '').trim()
    let raw = [strip(m.text), strip(m.msg?.caption), strip(m.body)].find(Boolean) || ''
    const source = mediaType(m) ? m : mediaType(m.quoted) ? m.quoted : null
    const sourceType = source ? mediaType(source) : null
    if (!raw && m.quoted && !source) raw = (m.quoted.text || '').trim()

    let mode = usedCmd === 'postermusic4img' ? 'image' : 'video'
    let duration = DEFAULT_DURATION
    let audioIdx = null
    let originalAudio = false
    let durationErr = null

    const setDuration = val => {
        if (val < MIN_DURATION || val > MAX_DURATION) durationErr = val
        else duration = Math.round(val * 10) / 10
    }
    const takeFlag = seg => {
        let f
        if ((f = seg.match(/^(?:dur(?:asi)?\s*[:=]\s*)?(\d{1,3}(?:\.\d+)?)\s*(?:s|sec|detik|dtk)\b/i))) setDuration(Number(f[1]))
        else if ((f = seg.match(/^(?:#|audio\s*[:=]\s*)([1-9])\b/i))) audioIdx = Number(f[1]) - 1
        else if ((f = seg.match(/^(?:foto|img|gambar)\b(?=\s*(?:\||$))/i))) mode = 'image'
        else if ((f = seg.match(/^asli\b(?=\s*(?:\||$))/i))) originalAudio = true
        else return null
        return seg.slice(f[0].length).replace(/^\s*\|?\s*/, '')
    }
    for (let next = takeFlag(raw); next !== null; next = takeFlag(raw)) raw = next

    const queries = []
    for (const seg of raw.split(/\s*[|\n]\s*/).map(s => s.trim()).filter(Boolean)) {
        if (/^(?:(?:dur(?:asi)?\s*[:=]\s*)?\d{1,3}(?:\.\d+)?\s*(?:s|sec|detik|dtk)|(?:#|audio\s*[:=]\s*)[1-9]|foto|img|gambar|asli)$/i.test(seg)) {
            takeFlag(seg)
            continue
        }
        queries.push(seg.slice(0, MAX_QUERY))
    }
    const finalQueries = queries.slice(0, MAX_SONGS)
    if (audioIdx === null || audioIdx >= finalQueries.length) audioIdx = 0

    const p = `${prefix}${usedCmd}`
    const usage =
        `🌀 *Poster Music 4*\n` +
        `Kirim/reply foto atau video dengan caption (background orang dihapus otomatis, kartu musik mengelilingi orang):\n` +
        `• Video orbit (maks ${MAX_DURATION}s):\n` +
        `  ${p} lagu1 | lagu2 | lagu3 | lagu4 | lagu5 | lagu6\n` +
        `  ${p} 15s #2 | lagu1 | lagu2 | lagu3\n` +
        `• Poster HD:\n` +
        `  ${prefix}postermusic4img lagu1 | lagu2 | lagu3 | lagu4 | lagu5 | lagu6\n` +
        `• Pakai suara asli video:\n` +
        `  ${p} asli | lagu1 | lagu2\n\n` +
        `Isi 1–${MAX_SONGS} lagu, makin banyak lagu makin ramai orbitnya. Contoh:\n` +
        `${p} Mata Air Hindia | Everything U Are Hindia | Kita Ke Sana Hindia | Cinnamon Girl Lana Del Rey`

    const chat = m.chat || m.key?.remoteJid
    const say = t => m.reply(t)
    const key = keyOf(m)

    if (durationErr !== null) {
        return say(`⏱️ Durasi video minimal *${MIN_DURATION} detik* dan maksimal *${MAX_DURATION} detik* (kamu isi ${durationErr}s).\nContoh: ${p} 15s | lagu1 | lagu2`)
    }
    if (!finalQueries.length) return say(usage)
    if (active.has(key)) {
        await react(sock, chat, m.key, '⏳')
        return say('⏳ Prosesmu sebelumnya masih berjalan, tunggu sebentar.')
    }

    active.add(key)
    await react(sock, chat, m.key, '⏳')

    try {
        const media = source ? await download(sock, source, sourceType) : null
        const photo = sourceType === 'image' ? media : null
        const video = sourceType === 'video' ? media : null

        if (mode === 'image') {
            const { buffer } = await renderStatic({ queries: finalQueries, photo, video })
            await sock.sendMessage(chat, { image: buffer, mimetype: 'image/jpeg' }, { quoted: m })
        } else {
            const result = await renderVideo({ queries: finalQueries, photo, video, duration, audioIdx, originalAudio, notify: say })
            const length = Math.round(result.duration * 10) / 10
            const caption = result.audioTrack
                ? `🎵 ${result.audioTrack.title} — ${result.audioTrack.artist} (${length}s)`
                : `🌀 Poster Music 4 (${length}s)`
            await sock.sendMessage(chat, { video: result.buffer, mimetype: 'video/mp4', caption }, { quoted: m })
        }

        await react(sock, chat, m.key, '✅')
    } catch (error) {
        console.error('[POSTERMUSIC4]', error)
        await react(sock, chat, m.key, '❌')
        await say(`❌ Gagal: ${error.message}`)
    } finally {
        active.delete(key)
    }
}

handler.command = ['postermusic4', 'postermusic4vid', 'postermusic4img', 'pm4']

export default handler
