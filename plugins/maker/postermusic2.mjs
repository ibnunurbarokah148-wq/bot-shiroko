/**
 * Name : Poster Music 2
 * Bot  : Alya Ai
 * Usage :
 *   .postermusic2 lagu1 | lagu2 | lagu3 | lagu4 | lagu5   > vid
 *   .postermusic2img lagu1 | ... | lagu5          >img        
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
    const CUTOUT_FPS = 10
    const CUTOUT_WORKERS = 3
    const MIN_DURATION = 3
    const MAX_DURATION = 10
    const MAX_IMAGE_BYTES = 10 * 1024 * 1024
    const MAX_VIDEO_BYTES = 40 * 1024 * 1024
    const MAX_SONGS = 5
    const MAX_QUERY = 80

    const REF_W = 736
    const TW = 600

    const REG = 'PM2Reg'
    const BOLD = 'PM2Bold'
    const FONT_BASE = 'https://cdn.jsdelivr.net/npm/@fontsource/inter@5.0.8/files/'
    const font = (size, bold = false) => `${size}px "${bold ? BOLD : REG}", "Helvetica Neue", Arial, sans-serif`

    const CARDS = [
        { quad: [[125, -8], [398, 178], [264, 538], [13, 524]], th: 1000, art: [24, 40, 552, 516], enter: [-60, -70] },
        { quad: [[398, 271], [622, 106], [737, 590], [542, 607]], th: 1080, art: [40, 28, 520, 524], enter: [70, -55] },
        { quad: [[-2, 622], [300, 588], [405, 1022], [150, 1163]], th: 1050, art: [22, 36, 522, 526], enter: [-90, 30] },
        { quad: [[468, 697], [724, 640], [732, 1196], [425, 1075]], th: 950, art: [42, 40, 528, 514], enter: [90, 40] }
    ]
    const WIDGET = { x: 237, y: 878, s: 1 }
    const WW = 355
    const WH = 155

    const ORDER = { 1: [0], 2: [0, 3], 3: [0, 1, 2], 4: [0, 1, 2, 3] }

    const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v))
    const white = a => `rgba(255,255,255,${a})`
    const black = a => `rgba(0,0,0,${a})`
    const easeOut = t => 1 - Math.pow(1 - clamp(t), 4)
    const easeSine = t => 0.5 - 0.5 * Math.cos(clamp(t) * Math.PI)
    const sleep = ms => new Promise(r => setTimeout(r, ms))
    const mix = (a, b, t) => a + (b - a) * t
    const lumaOf = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b
    const mixRgb = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)]
    const rgba = (c, a) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`
    const TRANS = 0.2
    const BEVEL = 26
    let pulse = null
    const CORNER = 46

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

    function bar(ctx, x, y, w, h, color) {
        ctx.fillStyle = color
        roundRect(ctx, x, y, w, h, h / 2)
        ctx.fill()
    }

    function triangle(ctx, cx, cy, w, h, dir) {
        ctx.beginPath()
        ctx.moveTo(cx + (dir * w) / 2, cy)
        ctx.lineTo(cx - (dir * w) / 2, cy - h / 2)
        ctx.lineTo(cx - (dir * w) / 2, cy + h / 2)
        ctx.closePath()
        ctx.fill()
    }

    function skip(ctx, cx, cy, s, dir, color) {
        ctx.fillStyle = color
        triangle(ctx, cx - s * 0.46, cy, s, s * 1.05, dir)
        triangle(ctx, cx + s * 0.46, cy, s, s * 1.05, dir)
    }

    function pause(ctx, cx, cy, h, color) {
        const w = h * 0.26
        ctx.fillStyle = color
        for (const x of [cx - w * 1.55, cx + w * 0.55]) {
            roundRect(ctx, x, cy - h / 2, w, h, w * 0.22)
            ctx.fill()
        }
    }

    function speaker(ctx, x, y, s, waves, color) {
        ctx.save()
        ctx.translate(x, y)
        ctx.scale(s, s)
        ctx.fillStyle = color
        ctx.strokeStyle = color
        ctx.lineWidth = 3
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(-12, -6)
        ctx.lineTo(-5, -6)
        ctx.lineTo(4, -14)
        ctx.lineTo(4, 14)
        ctx.lineTo(-5, 6)
        ctx.lineTo(-12, 6)
        ctx.closePath()
        ctx.fill()
        for (let i = 1; i <= waves; i++) {
            ctx.beginPath()
            ctx.arc(2, 0, 6 + i * 6, -0.85, 0.85)
            ctx.stroke()
        }
        ctx.restore()
    }

    function airplay(ctx, x, y, r, color) {
        ctx.strokeStyle = color
        ctx.fillStyle = color
        ctx.lineWidth = r * 0.15
        for (const k of [1, 0.6, 0.22]) {
            ctx.beginPath()
            ctx.arc(x, y, r * k, Math.PI * 0.75, Math.PI * 2.25)
            ctx.stroke()
        }
        ctx.beginPath()
        ctx.moveTo(x, y + r * 0.15)
        ctx.lineTo(x + r * 0.7, y + r)
        ctx.lineTo(x - r * 0.7, y + r)
        ctx.closePath()
        ctx.fill()
    }

    function equalizer(ctx, x, y, h, t, color) {
        ctx.fillStyle = color
        const base = [0.2, 0.55, 1, 0.65, 0.85, 0.25]
        for (let i = 0; i < base.length; i++) {
            const wob = t === null ? 1 : Math.abs(Math.sin(t * (5 + i) + i * 1.7))
            const v = t === null ? base[i] : pulse === null ? base[i] * (0.55 + 0.45 * wob) : clamp(base[i] * (0.25 + 0.95 * pulse * (0.55 + 0.45 * wob)), 0.12, 1)
            const bh = Math.max(h * 0.14, h * v)
            ctx.fillRect(x + i * h * 0.22, y - bh / 2, h * 0.11, bh)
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

    function twoLines(ctx, text, maxW, size) {
        ctx.font = font(size, true)
        if (ctx.measureText(text).width <= maxW) return [text]
        const words = text.split(/\s+/)
        let first = words.shift()
        while (words.length && ctx.measureText(`${first} ${words[0]}`).width <= maxW) first += ` ${words.shift()}`
        return words.length ? [first, words.join(' ')] : [first]
    }

    const timeDot = s => `${Math.floor(s / 60)}.${String(Math.floor(s % 60)).padStart(2, '0')}`
    const timeColon = s => timeDot(s).replace('.', ':')

    function squareToQuad([[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
        const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3
        const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3
        const den = dx1 * dy2 - dx2 * dy1
        const g = (dx3 * dy2 - dx2 * dy3) / den
        const h = (dx1 * dy3 - dx3 * dy1) / den
        return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1]
    }

    function invert3([a, b, c, d, e, f, g, h, i]) {
        const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g
        const det = a * A + b * B + c * C
        return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map(v => v / det)
    }

    function project(card, x, y) {
        const m = card.m
        const u = x / TW
        const v = y / card.th
        const w = m[6] * u + m[7] * v + 1
        return [(m[0] * u + m[1] * v + m[2]) / w, (m[3] * u + m[4] * v + m[5]) / w]
    }

    function onCard(ctx, card, x, y, draw) {
        const p = project(card, x, y)
        const px = project(card, x + 20, y)
        const py = project(card, x, y + 20)
        ctx.save()
        ctx.transform((px[0] - p[0]) / 20, (px[1] - p[1]) / 20, (py[0] - p[0]) / 20, (py[1] - p[1]) / 20, p[0], p[1])
        draw()
        ctx.restore()
    }

    function warp(texture, quad, shade = null) {
        const tw = texture.width
        const th = texture.height
        const src = texture.getContext('2d').getImageData(0, 0, tw, th).data
        const inv = invert3(squareToQuad(quad))
        const xs = quad.map(p => p[0])
        const ys = quad.map(p => p[1])
        const x0 = Math.floor(Math.min(...xs)) - 1
        const y0 = Math.floor(Math.min(...ys)) - 1
        const bw = Math.ceil(Math.max(...xs)) - x0 + 2
        const bh = Math.ceil(Math.max(...ys)) - y0 + 2
        const canvas = createCanvas(bw, bh)
        const ctx = canvas.getContext('2d')
        const img = ctx.createImageData(bw, bh)
        const out = img.data
        const SUB = [0.25, 0.75]
        const px = [0, 0, 0]

        for (let y = 0; y < bh; y++) {
            for (let x = 0; x < bw; x++) {
                let r = 0, g = 0, b = 0, a = 0, cnt = 0, su = 0, sv = 0
                for (const oy of SUB) {
                    for (const ox of SUB) {
                        const X = x0 + x + ox
                        const Y = y0 + y + oy
                        const w = inv[6] * X + inv[7] * Y + inv[8]
                        const u = (inv[0] * X + inv[1] * Y + inv[2]) / w
                        const v = (inv[3] * X + inv[4] * Y + inv[5]) / w
                        if (u < 0 || u > 1 || v < 0 || v > 1) continue
                        cnt++
                        su += u
                        sv += v
                        const sx = clamp(u * tw - 0.5, 0, tw - 1.001)
                        const sy = clamp(v * th - 0.5, 0, th - 1.001)
                        const ix = sx | 0
                        const iy = sy | 0
                        const fx = sx - ix
                        const fy = sy - iy
                        for (let k = 0; k < 4; k++) {
                            const i = ((iy + (k >> 1)) * tw + ix + (k & 1)) * 4
                            const wt = (k & 1 ? fx : 1 - fx) * (k >> 1 ? fy : 1 - fy) * src[i + 3]
                            r += src[i] * wt
                            g += src[i + 1] * wt
                            b += src[i + 2] * wt
                            a += wt
                        }
                    }
                }
                if (a <= 0) continue
                const o = (y * bw + x) * 4
                if (shade) {
                    px[0] = r / a
                    px[1] = g / a
                    px[2] = b / a
                    const alpha = shade(px, a / (255 * cnt), su / cnt, sv / cnt, x0 + x + 0.5, y0 + y + 0.5)
                    out[o] = px[0]
                    out[o + 1] = px[1]
                    out[o + 2] = px[2]
                    out[o + 3] = alpha * 255 * (cnt / 4)
                    continue
                }
                out[o] = r / a
                out[o + 1] = g / a
                out[o + 2] = b / a
                out[o + 3] = a / 4
            }
        }
        ctx.putImageData(img, 0, 0)
        return { canvas, x: x0, y: y0 }
    }

    function safeWidth(card, x, y, maxW, dir, block) {
        for (let d = 0; d <= maxW; d += 5) {
            for (const dy of [-34, 10]) {
                const [px, py] = project(card, x + dir * d, y + dy)
                if (px > block.x0 && px < block.x1 && py > block.y0 && py < block.y1) return d - 14
            }
        }
        return maxW
    }

    function cardBackground(ctx, slot, track, th) {
        const [r, g, b] = track.tint
        const shade = k => `rgb(${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)})`
        const peak = Math.max(r, g, b, 1)
        const grad = ctx.createLinearGradient(0, 0, 0, th)
        if (slot === 0) {
            grad.addColorStop(0, shade(26 / peak))
            grad.addColorStop(0.55, shade(48 / peak))
            grad.addColorStop(1, shade(98 / peak))
        } else if (slot === 1) {
            grad.addColorStop(0, '#515154')
            grad.addColorStop(0.55, '#1d1d1f')
            grad.addColorStop(1, '#0b0b0c')
        } else if (slot === 2) {
            grad.addColorStop(0, '#131315')
            grad.addColorStop(0.65, '#101012')
            grad.addColorStop(1, shade(42 / peak))
        } else {
            grad.addColorStop(0, '#b6b6b8')
            grad.addColorStop(0.6, '#9a9a9c')
            grad.addColorStop(1, '#858588')
        }
        ctx.fillStyle = grad
        ctx.globalAlpha = 1 - TRANS
        ctx.fillRect(0, 0, TW, th)
        ctx.globalAlpha = 1
    }

    function cardTexture(card, block) {
        const { slot, th, track } = card
        const tex = createCanvas(TW, th)
        const x = tex.getContext('2d')
        roundRect(x, 0, 0, TW, th, CORNER)
        x.clip()
        cardBackground(x, slot, track, th)
        const [ax, ay, aw, ah] = CARDS[slot].art
        drawArt(x, track, ax, ay, aw, ah, 26)

        const dim = white(0.62)
        const say = (str, px, py, maxW, size, bold, color, align) => {
            const span = fitText(x, str, px, py, maxW, size, bold, color, align)
            if (span) card.guard.push([span[0] - 10, py - size, span[1] - span[0] + 20, size * 1.4])
        }
        const controls = (cx, cy) => {
            skip(x, cx - 160, cy, 38, -1, white(slot === 0 || slot === 1 ? 0.38 : 0.7))
            pause(x, cx, cy, 70, '#fff')
            skip(x, cx + 160, cy, 38, 1, '#fff')
        }

        if (slot === 0) {
            say('iPhone', 40, 622, 200, 28, false, dim)
            say(track.title, 40, 664, safeWidth(card, 40, 664, 490, 1, block), 46, true, '#fff')
            airplay(x, 556, 694, 13, white(0.75))
            bar(x, 38, 744, 524, 9, white(0.26))
            controls(306, 842)
            speaker(x, 48, 936, 1.05, 0, dim)
            bar(x, 86, 932, 430, 9, white(0.3))
            bar(x, 86, 932, 145, 9, white(0.9))
            x.fillStyle = '#fff'
            x.beginPath()
            x.arc(231, 936, 24, 0, Math.PI * 2)
            x.fill()
            speaker(x, 546, 936, 1.05, 2, dim)
            card.guard.push([30, 660, 540, 60], [30, 760, 540, 44])
            x.fillStyle = '#1ed760'
            x.beginPath()
            x.arc(544, 524, 17, 0, Math.PI * 2)
            x.fill()
        } else if (slot === 1) {
            say(track.title, 38, 610, safeWidth(card, 38, 610, 440, 1, block), 33, true, '#fff')
            say(track.artist, 38, 648, safeWidth(card, 38, 648, 440, 1, block), 29, false, white(0.48))
            bar(x, 40, 693, 520, 11, white(0.24))
            controls(306, 820)
            speaker(x, 48, 933, 0.8, 0, dim)
            bar(x, 82, 929, 436, 8, white(0.32))
            bar(x, 82, 929, 24, 8, white(0.9))
            speaker(x, 540, 933, 0.95, 2, dim)
            card.guard.push([30, 715, 540, 42])
            bar(x, 218, 985, 184, 54, white(0.13))
            airplay(x, 250, 1011, 12, white(0.6))
            say('iPhone', 328, 1022, 120, 28, false, dim, 'center')
        } else if (slot === 2) {
            say('Pro3', 24, 606, safeWidth(card, 24, 606, 200, 1, block), 28, false, dim)
            say(track.title, 24, 648, safeWidth(card, 24, 648, 520, 1, block), 46, true, '#fff')
            say(track.artist, 24, 690, safeWidth(card, 24, 690, 520, 1, block), 40, false, white(0.55))
            bar(x, 104, 743, 456, 14, white(0.24))
            controls(300, 857)
            speaker(x, 48, 973, 1.05, 0, dim)
            bar(x, 92, 967, 468, 13, white(0.28))
            bar(x, 92, 967, 270, 13, white(0.9))
            card.guard.push([20, 750, 260, 42])
        } else {
            const maxW = safeWidth(card, 558, 640, 500, -1, block)
            if (maxW >= 40) {
                const lines = twoLines(x, track.title, maxW, 34)
                lines.forEach((line, i) => say(line, 558, 646 - (lines.length - 1 - i) * 36, maxW, 34, true, '#fff', 'right'))
            }
            say(track.artist, 558, 682, safeWidth(card, 558, 682, 500, -1, block), 28, false, white(0.78), 'right')
            bar(x, 40, 700, 520, 11, white(0.3))
            controls(276, 815)
            airplay(x, 530, 808, 32, white(0.8))
            speaker(x, 40, 904, 0.9, 0, white(0.85))
            bar(x, 70, 898, 440, 12, white(0.3))
            bar(x, 70, 898, 150, 12, '#fff')
            speaker(x, 540, 904, 1.1, 2, white(0.85))
            card.guard.push([420, 712, 150, 46])
        }
        return tex
    }

    function glassShader(look, backdrop, card, W, H, S) {
        const th = card.th
        const o0 = project(card, 0, 0)
        const o1 = project(card, 60, 0)
        const o2 = project(card, 0, 60)
        let tx = o1[0] - o0[0], ty = o1[1] - o0[1]
        let bx = o2[0] - o0[0], by = o2[1] - o0[1]
        const tl = Math.hypot(tx, ty) || 1
        const bl = Math.hypot(bx, by) || 1
        tx /= tl; ty /= tl; bx /= bl; by /= bl
        let lu = look.lx * tx + look.ly * ty
        let lv = look.lx * bx + look.ly * by
        const ll = Math.hypot(lu, lv) || 1
        lu /= ll
        lv /= ll

        const L = look.light.map(v => v / 255)
        const lightPow = clamp(lumaOf(...look.light) / 255, 0.38, 1)
        const edgeBase = mixRgb(card.track.accent, look.light, 0.28)
        const eg = lumaOf(...edgeBase)
        const edgeCol = mixRgb(edgeBase, [eg, eg, eg], look.mono * 0.72)
        const envMult = mix(0.72, 1.24, clamp(look.exposure * 0.85 + look.outdoorSky * 0.25))
        const edgeGlow = mix(0.18, 0.56, look.night * 0.75 + look.neon * 0.35) * (1 - look.outdoorSky * 0.35)
        const bdLift = mix(2.5, 10, clamp(look.exposure))
        const bdScale = mix(0.78, 0.9, clamp(look.exposure))
        const edgeCap = mix(30, 60, clamp(look.night * 0.8 + look.neon * 0.5))
        const tintStrength = mix(0.38, 0.56, 1 - look.mono * 0.5)
        const amb = [0, 0, 0], refl = [0, 0, 0], bd = [0, 0, 0]

        return (c, texA, u, v, X, Y) => {
            const px = u * TW
            const py = v * th
            const qx = Math.abs(px - TW / 2) - (TW / 2 - CORNER)
            const qy = Math.abs(py - th / 2) - (th / 2 - CORNER)
            let ox = qx > 0 ? qx : 0
            let oy = qy > 0 ? qy : 0
            const edge = CORNER - Math.hypot(ox, oy) - Math.min(qx > qy ? qx : qy, 0)
            if (!ox && !oy) {
                if (qx > qy) ox = 1
                else oy = 1
            }
            const ol = Math.hypot(ox, oy) || 1
            ox = ((px < TW / 2 ? -1 : 1) * ox) / ol
            oy = ((py < th / 2 ? -1 : 1) * oy) / ol

            const t = clamp(1 - edge / BEVEL)
            const s = t * Math.sqrt(t)
            const g = clamp((1 - texA) / TRANS)
            const facing = ox * lu + oy * lv
            const ocx = ox * tx + oy * bx
            const ocy = ox * ty + oy * by
            const nu = X / W
            const nv = Y / H

            sampleMap(look.env, nu, nv, amb)
            sampleMap(look.env, nu + ocx * 0.08, nv + ocy * 0.045, refl)
            sampleMap(backdrop, (X - ocx * s * 34 * S) / W, (Y - ocy * s * 34 * S) / H, bd)
            const ambL = Math.max(1, lumaOf(amb[0], amb[1], amb[2]))

            const side = ((px - TW / 2) * lu + (py - th / 2) * lv) / TW
            const band = Math.exp(-(((side * 0.72 - 0.1) / 0.13) ** 2))
            const lipD = (t - 0.54) / 0.23
            const lip = Math.exp(-(lipD * lipD))
            const fres = 0.04 + 0.96 * s * s * s
            const frost = clamp(TRANS * g * (1.05 + s * 1.1), 0, 0.34)
            const cap = edgeCap * (0.3 + 0.7 * g)
            const lit = Math.max(0, facing)
            const rimGlow = (lip * 0.65 + s * s * 0.55) * edgeGlow * (0.45 + 0.55 * g)

            for (let n = 0; n < 3; n++) {
                const tint = clamp(amb[n] / ambL, 0.68, 1.42)
                let k = c[n] * (1 + (tint - 1) * tintStrength * (0.4 + 0.6 * g))
                k = k * 0.92 + (look.dark[n] * 0.05 + amb[n] * 0.03) * g
                k = mix(k, bd[n] * bdScale + bdLift, frost)
                const add =
                    refl[n] * fres * 0.55 * envMult * (0.35 + 0.65 * g) +
                    band * 15 * lightPow * L[n] * g +
                    (s * s * lit * 30 + lip * Math.max(0, facing + 0.3) * 13) * lightPow * L[n] +
                    edgeCol[n] * rimGlow
                k += 108 * (1 - Math.exp(-add / 108))
                const rise = k - c[n]
                if (rise > 0) k = c[n] + cap * (1 - Math.exp(-rise / cap))
                k *= 1 - s * Math.max(0, -facing) * 0.14
                c[n] = clamp(k, 0, 255)
            }
            return clamp(texA / (1 - TRANS))
        }
    }

    function bakeCard(card, S, look, backdrop, W, H) {
        const warped = warp(cardTexture(card, card.block), card.quad, glassShader(look, backdrop, card, W, H, S))
        const pad = Math.round(100 * S)
        const w = warped.canvas.width + pad * 2
        const h = warped.canvas.height + pad * 2

        const padded = createCanvas(w, h)
        padded.getContext('2d').drawImage(warped.canvas, pad, pad)

        const sprite = createCanvas(w, h)
        const c = sprite.getContext('2d')
        const shadow = mixRgb(look.dark, [0, 0, 0], 0.55)
        const weight = mix(0.8, 1.1, clamp(look.exposure))
        for (const [alpha, blur, dist] of [[0.3, 46, 26], [0.26, 12, 5]]) {
            c.save()
            c.shadowColor = rgba(shadow, clamp(alpha * weight, 0.1, 0.5))
            c.shadowBlur = blur * S
            c.shadowOffsetX = -look.lx * dist * S
            c.shadowOffsetY = -look.ly * dist * S
            c.drawImage(padded, 0, 0)
            c.restore()
        }
        c.drawImage(warped.canvas, pad, pad)

        card.sprite = sprite
        card.sx = warped.x - pad
        card.sy = warped.y - pad
    }

    function marquee(ctx, card, t) {
        const { track, lineW } = card
        if (lineW < 40) return
        const text = track.album ? `${track.artist} — ${track.album}` : track.artist
        const strip = createCanvas(Math.round(lineW), 52)
        const c = strip.getContext('2d')
        c.font = font(36)
        c.fillStyle = white(0.8)
        const width = c.measureText(text).width
        if (width <= lineW) c.fillText(text, 0, 38)
        else if (t === null) c.fillText(ellipsize(c, text, lineW), 0, 38)
        else {
            const gap = 70
            const shift = (Math.max(0, t - 1.2) * 55) % (width + gap)
            c.fillText(text, -shift, 38)
            c.fillText(text, width + gap - shift, 38)
        }
        const quad = [[36, 666], [36 + strip.width, 666], [36 + strip.width, 718], [36, 718]].map(([x, y]) => project(card, x, y))
        const line = warp(strip, quad)
        ctx.drawImage(line.canvas, line.x, line.y)
    }

    function drawLive(ctx, card, t) {
        const { slot, track } = card
        const cur = Math.min(track.total - 1, track.start + (t || 0))
        const p = clamp(cur / track.total, 0.04, 0.98)
        const left = track.total - Math.floor(cur)
        const label = (text, x, y, size, alpha, align = 'left') => onCard(ctx, card, x, y, () => {
            ctx.font = font(size)
            ctx.textAlign = align
            ctx.textBaseline = 'alphabetic'
            ctx.fillStyle = white(alpha)
            ctx.fillText(text, 0, 0)
        })
        const progress = (x, y, w, h, color) => {
            const r = h / 2
            const end = x + Math.max(h, w * p)
            ctx.beginPath()
            for (let k = 0; k <= 16; k++) {
                const right = k > 8
                const a = Math.PI / 2 + ((right ? k - 9 : k) / (right ? 7 : 8)) * Math.PI + (right ? Math.PI : 0)
                ctx.lineTo(...project(card, (right ? end - r : x + r) + Math.cos(a) * r, y + r + Math.sin(a) * r))
            }
            ctx.closePath()
            ctx.fillStyle = color
            ctx.fill()
        }

        if (slot === 0) {
            progress(38, 744, 524, 9, white(0.95))
            label(timeDot(cur), 40, 786, 26, 0.45)
            label(`-${timeDot(left)}`, 560, 786, 22, 0.3, 'right')
            marquee(ctx, card, t)
        } else if (slot === 1) {
            onCard(ctx, card, 522, 590, () => equalizer(ctx, 0, 0, 30, t, white(0.6)))
            progress(40, 693, 520, 11, white(0.45))
            label(timeDot(cur), 40, 745, 24, 0.7)
            label(`-${timeDot(left)}`, 558, 745, 30, 0.9, 'right')
        } else if (slot === 2) {
            progress(104, 743, 456, 14, white(0.92))
            label(timeDot(cur), 26, 778, 30, 0.75)
        } else {
            progress(40, 700, 520, 11, white(0.85))
            label(`-${timeDot(left)}`, 558, 748, 34, 0.95, 'right')
        }
    }

    function drawWidget(ctx, widget, track, S, t) {
        const cur = Math.min(track.total - 1, track.start + (t || 0))
        const p = clamp(cur / track.total, 0.04, 0.98)
        ctx.save()
        ctx.translate(widget.x * S, widget.y * S)
        ctx.scale(S * widget.s, S * widget.s)

        ctx.save()
        ctx.shadowColor = black(0.35)
        ctx.shadowBlur = 24 * S
        ctx.shadowOffsetY = 8 * S
        const g = ctx.createLinearGradient(0, 0, WW, WH)
        g.addColorStop(0, '#a9a9aa')
        g.addColorStop(0.45, '#bcbcbd')
        g.addColorStop(1, '#a6a6a7')
        ctx.fillStyle = g
        roundRect(ctx, 0, 0, WW, WH, 5)
        ctx.fill()
        ctx.restore()

        drawArt(ctx, track, 7, 12, 52, 52, 7)
        fitText(ctx, track.title, 71, 35, 232, 15, true, '#0d0d0f')
        fitText(ctx, track.artist, 71, 54, 232, 14, false, '#565659')
        equalizer(ctx, 326, 34, 14, t, '#454548')

        ctx.textBaseline = 'alphabetic'
        ctx.font = font(10)
        ctx.fillStyle = '#4a4a4d'
        ctx.textAlign = 'left'
        ctx.fillText(timeColon(cur), 11, 87)
        ctx.textAlign = 'right'
        ctx.fillText(`-${timeColon(track.total - Math.floor(cur))}`, 347, 87)
        bar(ctx, 46, 81, 260, 6, '#858588')
        bar(ctx, 46, 81, 260 * p, 6, '#38383b')

        skip(ctx, 101, 122, 14, -1, '#0b0b0c')
        pause(ctx, 178, 122, 29, '#0b0b0c')
        skip(ctx, 255, 122, 14, 1, '#0b0b0c')
        airplay(ctx, 331, 121, 12, '#48484b')
        ctx.restore()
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

    function drawSky(ctx, W, H) {
        const g = ctx.createLinearGradient(0, 0, 0, H)
        g.addColorStop(0, '#8fb3d4')
        g.addColorStop(0.14, '#cfdce8')
        g.addColorStop(0.4, '#e9edf1')
        g.addColorStop(0.72, '#dde3e8')
        ctx.fillStyle = g
        ctx.fillRect(0, 0, W, H)
        for (let i = 0; i < 26; i++) {
            const x = ((i * 293) % 100) / 100 * W
            const y = (0.03 + ((i * 131) % 34) / 100) * H
            const r = (0.06 + ((i * 57) % 11) / 100) * W
            ctx.save()
            ctx.translate(x, y)
            ctx.scale(2.4, 0.55)
            const c = ctx.createRadialGradient(0, 0, 0, 0, 0, r)
            c.addColorStop(0, white(0.34))
            c.addColorStop(1, white(0))
            ctx.fillStyle = c
            ctx.fillRect(-r, -r, r * 2, r * 2)
            ctx.restore()
        }
        ctx.fillStyle = '#0b1220'
        ctx.beginPath()
        ctx.moveTo(0, H * 0.68)
        for (let i = 0; i <= 24; i++) ctx.lineTo((i / 24) * W, H * (0.7 - 0.025 * Math.sin(i * 0.9) - ((i * 7) % 5) * 0.004))
        ctx.lineTo(W, H)
        ctx.lineTo(0, H)
        ctx.fill()
    }

    function drawCover(ctx, img, W, H) {
        const k = Math.max(W / img.width, H / img.height)
        ctx.drawImage(img, (W - img.width * k) / 2, (H - img.height * k) / 2, img.width * k, img.height * k)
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

    function placement(iw, ih, box, W, H) {
        const headY = H * 0.37
        const centerX = W * 0.52
        const k = Math.max(W / iw, (H - headY) / (ih * (1 - box.y0)))
        const cx = ((box.x0 + box.x1) / 2) * iw * k
        const dx = clamp(centerX - cx, W - iw * k, 0)
        const dy = headY - box.y0 * ih * k
        const fits = (box.x1 - box.x0) * iw * k <= W * 0.8 && Math.abs(dx + cx - centerX) <= W * 0.08 && dy <= H * 0.3
        return { fits, dx, dy, w: iw * k, h: ih * k }
    }

    function drawShifted(ctx, W, H, img, spot) {
        if (spot.dy <= 0) {
            ctx.drawImage(img, spot.dx, spot.dy, spot.w, spot.h)
            return
        }
        const strip = createCanvas(24, 3)
        strip.getContext('2d').drawImage(img, 0, 0, img.width, Math.max(2, img.height * 0.015), 0, 0, 24, 3)
        ctx.drawImage(strip, spot.dx, 0, spot.w, spot.dy + H * 0.08)
        const layer = createCanvas(W, H)
        const lc = layer.getContext('2d')
        lc.drawImage(img, spot.dx, spot.dy, spot.w, spot.h)
        const fade = lc.createLinearGradient(0, spot.dy, 0, spot.dy + H * 0.07)
        fade.addColorStop(0, black(0))
        fade.addColorStop(1, black(1))
        lc.globalCompositeOperation = 'destination-in'
        lc.fillStyle = fade
        lc.fillRect(0, 0, W, H)
        ctx.drawImage(layer, 0, 0)
    }

    function drawRearranged(ctx, W, H, cut, box) {
        const sw = (box.x1 - box.x0) * cut.width
        const sh = (box.y1 - box.y0) * cut.height
        const k = Math.min((W * 0.72) / sw, (H * 0.63) / sh)
        ctx.drawImage(cut, box.x0 * cut.width, box.y0 * cut.height, sw, sh, W * 0.52 - (sw * k) / 2, H - sh * k, sw * k, sh * k)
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

    function insideQuad(quad, x, y) {
        let sign = 0
        for (let i = 0; i < 4; i++) {
            const [ax, ay] = quad[i]
            const [bx, by] = quad[(i + 1) % 4]
            const c = (bx - ax) * (y - ay) - (by - ay) * (x - ax)
            if (c === 0) continue
            if (sign && Math.sign(c) !== sign) return false
            sign = Math.sign(c)
        }
        return true
    }

    function findSeam(alpha, W, H, card, S) {
        const solid = (x, y) => x >= 0 && x < W && y >= 0 && y < H && alpha[(Math.floor(y) * W + Math.floor(x)) * 4 + 3] > 60
        const left = (WIDGET.x + 3) * S
        const right = (WIDGET.x + WW - 3) * S
        const cut = y => {
            let n = 0
            for (let x = 0; x < W; x += 3) {
                if (x > left && x < right) continue
                if (insideQuad(card.quad, x, y) && solid(x, y)) n++
            }
            return n
        }
        const middle = (WIDGET.y + WH / 2) * S
        let best = middle
        let score = Infinity
        for (let off = 0; off <= WH / 2 - 10; off += 6) {
            for (const y of [middle + off * S, middle - off * S]) {
                const n = cut(y) + off * 0.05
                if (n < score) {
                    score = n
                    best = y
                }
            }
        }
        return best
    }

    function buildCards(tracks, S) {
        const block = {
            x0: (WIDGET.x - 6) * S,
            x1: (WIDGET.x + WW + 6) * S,
            y0: (WIDGET.y - 6) * S,
            y1: (WIDGET.y + WH + 6) * S
        }
        const order = ORDER[tracks.length]
        return tracks.map((track, i) => {
            const slot = order[i]
            const def = CARDS[slot]
            const quad = def.quad.map(([x, y]) => [x * S, y * S])
            const card = { slot, th: def.th, track, quad, m: squareToQuad(quad), enter: def.enter, seam: null, guard: [], block }
            card.cx = quad.reduce((s, p) => s + p[0], 0) / 4
            card.cy = quad.reduce((s, p) => s + p[1], 0) / 4
            card.outline = outlineOf(card)
            card.rad = Math.max(...quad.map(([x, y]) => Math.hypot(x - card.cx, y - card.cy)))
            card.lineW = slot === 0 ? safeWidth(card, 36, 704, 480, 1, block) : 0
            return card
        })
    }

    function makeScene({ W, H, tracks, widgetTrack, background, subject, mask, moving = false, look, average = null, clip = null, energy = null }) {
        const S = W / REF_W
        const cards = buildCards(tracks, S)
        const scene = { W, H, S, background, subject, cards, widgetTrack, moving, look, energy, pulse: null, shadow: null, fx: makeFx() }

        const paint = first => {
            shadeBackground(background, look)
            if (first) look.env = makeMap(background, 72, 128, 7, 3)
            if (!subject) return
            harmonizeSubject(subject, look)
            scene.pulse = rimLight(subject, look, cards, W, H)
            scene.shadow = personShadow(subject, look, W, H)
        }
        paint(true)
        if (clip) clip.after = () => paint(false)

        let source = average
        if (!source) {
            source = createCanvas(W, H)
            const sc = source.getContext('2d')
            sc.drawImage(background, 0, 0)
            if (subject) sc.drawImage(subject, 0, 0)
        }
        const backdrop = makeMap(source, 54, 96, 2, 3)
        for (const card of cards) bakeCard(card, S, look, backdrop, W, H)

        if (mask) {
            const alpha = mask.getContext('2d').getImageData(0, 0, W, H).data
            for (const card of cards) if (card.slot >= 2) card.seam = findSeam(alpha, W, H, card, S)
        }
        return scene
    }

    async function preparePhoto(W, H, photoBuffer) {
        const layers = await composePhoto(W, H, photoBuffer)
        layers.look = readScene(layers.background)
        return layers
    }

    async function composePhoto(W, H, photoBuffer) {
        const background = createCanvas(W, H)
        const bg = background.getContext('2d')
        bg.imageSmoothingQuality = 'high'
        drawSky(bg, W, H)
        if (!photoBuffer) return { background, subject: null }

        let img = await loadImage(photoBuffer).catch(() => { throw new Error('Foto tidak valid.') })
        if (!img.width || !img.height || img.width * img.height > 25000000) throw new Error('Dimensi gambar tidak valid.')

        const subject = createCanvas(W, H)
        const pen = subject.getContext('2d')
        pen.imageSmoothingQuality = 'high'

        if (hasAlpha(img)) {
            const box = alphaBox(img)
            if (!box) return { background, subject: null }
            drawRearranged(pen, W, H, img, box)
        } else {
            const k = Math.min(1, 1920 / Math.max(img.width, img.height))
            const small = createCanvas(Math.round(img.width * k), Math.round(img.height * k))
            small.getContext('2d').drawImage(img, 0, 0, small.width, small.height)
            const input = await small.encode('jpeg', 92)
            img = await loadImage(input)
            const cut = await loadImage(await cutout(input))
            const box = alphaBox(cut)
            drawCover(bg, img, W, H)
            if (!box) return { background, subject: null }

            const spot = placement(img.width, img.height, box, W, H)
            if (spot.fits) {
                drawShifted(bg, W, H, img, spot)
                pen.drawImage(cut, spot.dx, spot.dy, spot.w, spot.h)
            } else {
                const blur = createCanvas(54, 96)
                drawCover(blur.getContext('2d'), img, 54, 96)
                bg.drawImage(blur, -W * 0.03, -H * 0.03, W * 1.06, H * 1.06)
                drawRearranged(pen, W, H, cut, box)
            }
        }
        cleanEdge(subject)
        return { background, subject }
    }

    async function cutFrames(dir, frames) {
        const masks = new Array(frames.length).fill(null)
        const one = async i => {
            const out = await cutout(await fs.readFile(path.join(dir, frames[i])))
            const file = path.join(dir, `m${String(i).padStart(4, '0')}.png`)
            await fs.writeFile(file, out)
            masks[i] = file
        }
        await one(0)

        let next = 1
        let failed = 0
        let streak = 0
        const worker = async () => {
            while (next < frames.length && streak < 6) {
                const i = next++
                try {
                    await one(i)
                    streak = 0
                } catch {
                    failed++
                    streak++
                }
            }
        }
        await Promise.all(Array.from({ length: CUTOUT_WORKERS }, worker))
        if (streak >= 6 || failed > frames.length * 0.2) throw new Error('Server remove bg menolak terlalu banyak frame. Coba lagi nanti atau pakai video lebih pendek.')

        let previous = masks[0]
        return masks.map(file => (previous = file || previous))
    }

    async function prepareClip(W, H, dir, frames) {
        const masks = await cutFrames(dir, frames)

        let box = null
        for (const file of masks) {
            const b = alphaBox(await loadImage(await fs.readFile(file)))
            if (!b) continue
            box = box
                ? { x0: Math.min(box.x0, b.x0), y0: Math.min(box.y0, b.y0), x1: Math.max(box.x1, b.x1), y1: Math.max(box.y1, b.y1) }
                : b
        }

        let spot = { dx: 0, dy: 0, w: W, h: H }
        if (box) {
            const wanted = placement(W, H, box, W, H)
            if (wanted.fits && wanted.dy <= 0) spot = wanted
        }

        const union = createCanvas(W, H)
        const uc = union.getContext('2d')
        for (const file of masks) uc.drawImage(await loadImage(await fs.readFile(file)), spot.dx, spot.dy, spot.w, spot.h)

        const background = createCanvas(W, H)
        const subject = createCanvas(W, H)
        const bg = background.getContext('2d')
        const pen = subject.getContext('2d')
        const clip = { background, subject, union, look: null, average: null, after: null }
        let shown = -1
        clip.show = async i => {
            if (i === shown) return
            shown = i
            const frame = await loadImage(await fs.readFile(path.join(dir, frames[i])))
            const mask = await loadImage(await fs.readFile(masks[i]))
            bg.drawImage(frame, spot.dx, spot.dy, spot.w, spot.h)
            pen.globalCompositeOperation = 'source-over'
            pen.clearRect(0, 0, W, H)
            pen.drawImage(frame, spot.dx, spot.dy, spot.w, spot.h)
            pen.globalCompositeOperation = 'destination-in'
            pen.drawImage(mask, spot.dx, spot.dy, spot.w, spot.h)
            cleanEdge(subject)
            if (clip.after) clip.after()
        }
        await clip.show(0)
        clip.look = readScene(background)

        const avg = createCanvas(135, 240)
        const ac = avg.getContext('2d')
        ac.imageSmoothingQuality = 'high'
        const picks = [...new Set([0, 0.25, 0.5, 0.75, 0.97].map(f => Math.floor(f * frames.length)))]
        for (let n = 0; n < picks.length; n++) {
            const img = await loadImage(await fs.readFile(path.join(dir, frames[picks[n]])))
            ac.globalAlpha = 1 / (n + 1)
            ac.drawImage(img, (spot.dx * 135) / W, (spot.dy * 240) / H, (spot.w * 135) / W, (spot.h * 240) / H)
        }
        clip.average = avg
        return clip
    }

    function tracePath(ctx, pts) {
        ctx.beginPath()
        pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
        ctx.closePath()
    }

    function outlineOf(card) {
        const pts = []
        const corners = [
            [CORNER, CORNER, Math.PI, 1.5 * Math.PI],
            [TW - CORNER, CORNER, 1.5 * Math.PI, 2 * Math.PI],
            [TW - CORNER, card.th - CORNER, 0, 0.5 * Math.PI],
            [CORNER, card.th - CORNER, 0.5 * Math.PI, Math.PI]
        ]
        for (const [cx, cy, a0, a1] of corners) {
            for (let k = 0; k <= 6; k++) {
                const a = a0 + ((a1 - a0) * k) / 6
                pts.push(project(card, cx + Math.cos(a) * CORNER, cy + Math.sin(a) * CORNER))
            }
        }
        return pts
    }

    function shrink(src, w, h) {
        const c = createCanvas(Math.max(2, w), Math.max(2, h))
        const x = c.getContext('2d')
        x.imageSmoothingQuality = 'high'
        x.drawImage(src, 0, 0, c.width, c.height)
        return c
    }

    function rimLight(subject, look, cards, W, H) {
        const k = W / 1080
        const f = Math.max(3, Math.round(7 * k))
        const band = createCanvas(W, H)
        const bc = band.getContext('2d')
        bc.imageSmoothingQuality = 'high'
        bc.drawImage(subject, 0, 0)
        bc.globalCompositeOperation = 'destination-out'
        bc.drawImage(shrink(subject, Math.round(W / f), Math.round(H / f)), 0, 0, W, H)

        const glow = createCanvas(Math.round(W / 16), Math.round(H / 16))
        const gc = glow.getContext('2d')
        gc.lineJoin = 'round'
        gc.lineWidth = 2.4
        for (const card of cards) {
            const col = mixRgb(card.track.accent, [255, 255, 255], 0.16)
            gc.fillStyle = rgba(col, 1)
            gc.strokeStyle = rgba(col, 0.55)
            gc.beginPath()
            card.outline.forEach(([x, y], i) => (i ? gc.lineTo(x / 16, y / 16) : gc.moveTo(x / 16, y / 16)))
            gc.closePath()
            gc.fill()
            gc.stroke()
        }
        const rim = createCanvas(W, H)
        const rc = rim.getContext('2d')
        rc.imageSmoothingQuality = 'high'
        rc.drawImage(glow, 0, 0, W, H)
        rc.globalCompositeOperation = 'destination-in'
        rc.drawImage(band, 0, 0)

        const key = createCanvas(W, H)
        const kc = key.getContext('2d')
        kc.drawImage(subject, 0, 0)
        kc.globalCompositeOperation = 'destination-out'
        kc.drawImage(subject, -look.lx * 7 * k, -look.ly * 7 * k)
        kc.globalCompositeOperation = 'source-in'
        kc.fillStyle = rgba(look.tint, 1)
        kc.fillRect(0, 0, W, H)

        const cardPow = mix(0.54, 0.96, clamp(look.night * 0.8 + look.neon * 0.35)) * (1 - look.highKey * 0.25)
        const keyPow = mix(0.16, 0.36, clamp(look.outdoorSky * 0.7 + look.lightFocus * 0.45))
        const sc = subject.getContext('2d')
        sc.save()
        sc.globalCompositeOperation = 'screen'
        sc.globalAlpha = keyPow * 1.5
        sc.drawImage(key, 0, 0)
        sc.globalAlpha = cardPow * 0.55
        sc.drawImage(rim, 0, 0)
        sc.restore()
        return rim
    }

    function personShadow(subject, look, W, H) {
        const c = shrink(subject, Math.round(W / 10), Math.round(H / 10))
        const x = c.getContext('2d')
        x.globalCompositeOperation = 'source-in'
        x.fillStyle = rgba(mixRgb(look.dark, [0, 0, 0], 0.62), mix(0.32, 0.46, clamp(look.exposure)))
        x.fillRect(0, 0, c.width, c.height)
        return c
    }

    function drawSpill(ctx, scene, e) {
        const { look, cards, W, H } = scene
        const base = mix(0.06, 0.28, clamp(look.night * 0.85 + look.neon * 0.35)) * (1 - look.outdoorSky * 0.45)
        const str = base * (1 + (e || 0) * 0.55)
        if (str <= 0.02) return
        ctx.save()
        ctx.globalCompositeOperation = 'screen'
        for (const card of cards) {
            let col = mixRgb(card.track.accent, look.tint, 0.18)
            if (look.mono > 0.6) {
                const l = lumaOf(...col)
                col = mixRgb(col, [l, l, l], look.mono * 0.78)
            }
            const rg = ctx.createRadialGradient(card.cx, card.cy, card.rad * 0.2, card.cx, card.cy, card.rad * (1.55 + (e || 0) * 0.14))
            rg.addColorStop(0, rgba(col, str))
            rg.addColorStop(0.48, rgba(col, str * 0.38))
            rg.addColorStop(1, rgba(col, 0))
            ctx.fillStyle = rg
            ctx.fillRect(0, 0, W, H)
        }
        ctx.restore()
    }

    function drawSheen(ctx, scene, card, t, e) {
        const { look } = scene
        const lightPow = clamp(lumaOf(...look.light) / 255, 0.38, 1)
        const pos = t === null ? 0.05 : ((t / 7 + card.slot * 0.23) % 1) * 2.8 - 1.4
        const R = card.rad
        const a = 0.09 * lightPow * (1 + (e || 0) * 0.6) * (t === null ? 1 : clamp(t / 0.6))
        const g = ctx.createLinearGradient(
            card.cx + look.lx * R * (pos - 0.38), card.cy + look.ly * R * (pos - 0.38),
            card.cx + look.lx * R * (pos + 0.38), card.cy + look.ly * R * (pos + 0.38)
        )
        g.addColorStop(0, rgba(look.tint, 0))
        g.addColorStop(0.5, rgba(look.tint, a))
        g.addColorStop(1, rgba(look.tint, 0))
        ctx.save()
        tracePath(ctx, card.outline)
        ctx.clip()
        ctx.globalCompositeOperation = 'screen'
        ctx.fillStyle = g
        ctx.fillRect(card.cx - R, card.cy - R, R * 2, R * 2)
        ctx.restore()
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

    function finishFrame(ctx, scene, frame, e) {
        const { W, H, look, fx } = scene
        const pc = fx.probe.getContext('2d')
        pc.imageSmoothingQuality = 'high'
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
        ctx.imageSmoothingQuality = 'high'
        ctx.globalCompositeOperation = 'screen'
        ctx.globalAlpha = clamp(glow, 0, 0.8)
        ctx.drawImage(fx.probe, 0, 0, W, H)
        const ox = (frame * 97) % 256
        const oy = (frame * 61) % 256
        ctx.globalCompositeOperation = 'overlay'
        ctx.globalAlpha = mix(0.085, 0.05, clamp(look.exposure))
        ctx.translate(ox, oy)
        ctx.fillStyle = ctx.createPattern(fx.tiles[frame % 4], 'repeat')
        ctx.fillRect(-ox, -oy, W, H)
        ctx.restore()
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

    function renderFrame(ctx, scene, t, duration) {
        const { W, H, S, background, subject, cards, widgetTrack, moving, look } = scene
        const frame = t === null ? 0 : Math.round(t * FPS)
        const e = t !== null && scene.energy ? scene.energy[Math.min(scene.energy.length - 1, frame)] : null
        pulse = e
        const zoom = t === null || moving ? 1 : 1 + 0.022 * easeSine(t / duration)

        ctx.save()
        ctx.translate(W / 2, H * 0.52)
        ctx.scale(zoom, zoom)
        ctx.translate(-W / 2, -H * 0.52)
        ctx.drawImage(background, 0, 0)
        drawSpill(ctx, scene, e)

        const placeCard = card => {
            if (t === null) return
            const k = easeOut(t / 0.9)
            const ph = card.slot * 1.7
            const dx = (Math.cos(t * 0.9 + ph) * 2 + card.enter[0] * (1 - k)) * S
            const dy = (Math.sin(t * 1.25 + ph) * 3.5 + card.enter[1] * (1 - k)) * S
            ctx.translate(card.cx + dx, card.cy + dy)
            ctx.rotate(Math.sin(t * 0.8 + ph) * 0.005)
            ctx.translate(-card.cx, -card.cy)
        }
        const drawCard = (card, fromY = null, guard = false) => {
            ctx.save()
            if (fromY !== null) {
                ctx.beginPath()
                ctx.rect(-W, fromY, W * 3, H * 2)
                ctx.clip()
            }
            placeCard(card)
            if (guard) {
                ctx.beginPath()
                for (const [gx, gy, gw, gh] of card.guard) {
                    [[gx, gy], [gx + gw, gy], [gx + gw, gy + gh], [gx, gy + gh]].forEach(([u, v], i) => {
                        const [px, py] = project(card, u, v)
                        if (i) ctx.lineTo(px, py)
                        else ctx.moveTo(px, py)
                    })
                    ctx.closePath()
                }
                ctx.clip()
            }
            if (t !== null && (guard || card.seam === null)) ctx.globalAlpha = clamp(t / 0.35)
            ctx.drawImage(card.sprite, card.sx, card.sy)
            if (!guard) drawSheen(ctx, scene, card, t, e)
            drawLive(ctx, card, t)
            ctx.restore()
        }

        cards.forEach(c => drawCard(c))
        if (subject) {
            for (const card of cards) {
                ctx.save()
                placeCard(card)
                tracePath(ctx, card.outline)
                ctx.clip()
                ctx.imageSmoothingQuality = 'high'
                ctx.globalAlpha = 0.78
                ctx.drawImage(scene.shadow, -look.lx * 38 * S, -look.ly * 38 * S, W, H)
                ctx.globalAlpha = 0.52
                ctx.drawImage(scene.shadow, -look.lx * 12 * S, -look.ly * 12 * S, W, H)
                ctx.restore()
            }
            ctx.drawImage(subject, 0, 0)
            ctx.save()
            ctx.globalCompositeOperation = 'lighter'
            ctx.globalAlpha = t === null ? 0.3 : 0.12 + 0.6 * (e === null ? 0.4 : e)
            ctx.drawImage(scene.pulse, 0, 0)
            ctx.restore()
            cards.filter(c => c.seam !== null).forEach(c => drawCard(c, c.seam))
            cards.forEach(c => drawCard(c, null, true))
        }

        drawWidget(ctx, WIDGET, widgetTrack, S, t)
        ctx.restore()
        finishFrame(ctx, scene, frame, e)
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

    async function renderStatic({ queries, photo, video }) {
        const tracks = await loadTracks(queries)
        const tmpDir = path.join(os.tmpdir(), `postermusic2-${crypto.randomUUID()}`)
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
            const scene = makeScene({ W: STATIC_W, H: STATIC_H, tracks: tracks.slice(0, 4), widgetTrack: tracks[4] || tracks[0], ...layers, mask: layers.subject })
            const canvas = createCanvas(STATIC_W, STATIC_H)
            const ctx = canvas.getContext('2d')
            ctx.imageSmoothingQuality = 'high'
            renderFrame(ctx, scene, null, 0)
            return { buffer: await canvas.encode('jpeg', 94) }
        } finally {
            await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {})
        }
    }

    async function renderVideo({ queries, photo, video, duration, audioIdx, originalAudio, notify }) {
        const ffmpegBin = await resolveFfmpeg()
        const tracks = await loadTracks(queries)
        const tmpDir = path.join(os.tmpdir(), `postermusic2-${crypto.randomUUID()}`)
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
                    '-vf', `fps=${CUTOUT_FPS},scale=${VIDEO_W}:${VIDEO_H}:force_original_aspect_ratio=increase,crop=${VIDEO_W}:${VIDEO_H}`,
                    '-q:v', '3', path.join(tmpDir, 'f%04d.jpg')
                ])
                frames = (await fs.readdir(tmpDir)).filter(f => /^f\d+\.jpg$/.test(f)).sort()
                if (!frames.length) throw new Error('Video tidak bisa dibaca.')
                duration = Math.min(duration, frames.length / CUTOUT_FPS)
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

            const widgetTrack = tracks[4] || tracks[audioIdx] || tracks[0]
            let clip = null
            let layers
            if (video) {
                await notify(`⏳ Menghapus background ${frames.length} frame video, tunggu, prosesnya lebih lama dari foto.`)
                clip = await prepareClip(VIDEO_W, VIDEO_H, tmpDir, frames)
                layers = clip
            } else layers = await preparePhoto(VIDEO_W, VIDEO_H, photo)
            const energy = audioPath ? await audioEnergy(ffmpegBin, audioPath, duration).catch(() => null) : null
            const scene = makeScene({
                W: VIDEO_W,
                H: VIDEO_H,
                tracks: tracks.slice(0, 4),
                widgetTrack,
                background: layers.background,
                subject: layers.subject,
                look: layers.look,
                average: clip ? clip.average : null,
                clip,
                energy,
                mask: clip ? clip.union : layers.subject,
                moving: Boolean(clip)
            })

            const canvas = createCanvas(VIDEO_W, VIDEO_H)
            const ctx = canvas.getContext('2d')
            ctx.imageSmoothingQuality = 'high'

            const args = [
                '-y', '-hide_banner', '-loglevel', 'error',
                '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${VIDEO_W}x${VIDEO_H}`, '-r', String(FPS), '-i', 'pipe:0'
            ]
            if (audioPath) args.push('-i', audioPath, '-map', '0:v:0', '-map', '1:a:0')
            args.push('-t', String(duration), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-movflags', '+faststart')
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
                if (clip) await clip.show(Math.min(frames.length - 1, Math.floor((f * CUTOUT_FPS) / FPS)))
                renderFrame(ctx, scene, f / FPS, duration)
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

    const CMD = /^(\S?)(postermusic2(?:vid|img)?|pm2)\b/i
    const rawText = (m.text || m.msg?.caption || m.body || '').trim()
    const cmdMatch = rawText.match(CMD)
    const prefix = cmdMatch?.[1] ?? '.'
    const usedCmd = (cmdMatch?.[2] || 'postermusic2').toLowerCase()

    const strip = v => (v || '').trim().replace(CMD, '').trim()
    let raw = [strip(m.text), strip(m.msg?.caption), strip(m.body)].find(Boolean) || ''
    const source = mediaType(m) ? m : mediaType(m.quoted) ? m.quoted : null
    const sourceType = source ? mediaType(source) : null
    if (!raw && m.quoted && !source) raw = (m.quoted.text || '').trim()

    let mode = usedCmd === 'postermusic2img' ? 'image' : 'video'
    let duration = MAX_DURATION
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
        else if ((f = seg.match(/^(?:#|audio\s*[:=]\s*)([1-5])\b/i))) audioIdx = Number(f[1]) - 1
        else if ((f = seg.match(/^(?:foto|img|gambar)\b(?=\s*(?:\||$))/i))) mode = 'image'
        else if ((f = seg.match(/^asli\b(?=\s*(?:\||$))/i))) originalAudio = true
        else return null
        return seg.slice(f[0].length).replace(/^\s*\|?\s*/, '')
    }
    for (let next = takeFlag(raw); next !== null; next = takeFlag(raw)) raw = next

    const queries = []
    for (const seg of raw.split(/\s*[|\n]\s*/).map(s => s.trim()).filter(Boolean)) {
        if (/^(?:(?:dur(?:asi)?\s*[:=]\s*)?\d{1,3}(?:\.\d+)?\s*(?:s|sec|detik|dtk)|(?:#|audio\s*[:=]\s*)[1-5]|foto|img|gambar|asli)$/i.test(seg)) {
            takeFlag(seg)
            continue
        }
        queries.push(seg.slice(0, MAX_QUERY))
    }
    const finalQueries = queries.slice(0, MAX_SONGS)
    if (audioIdx === null || audioIdx >= finalQueries.length) audioIdx = finalQueries.length >= 5 ? 4 : 0

    const p = `${prefix}${usedCmd}`
    const usage =
        `🎬 *Poster Music 2*\n` +
        `Kirim/reply foto atau video dengan caption (background orang dihapus otomatis):\n` +
        `• Video (maks ${MAX_DURATION}s):\n` +
        `  ${p} lagu1 | lagu2 | lagu3 | lagu4 | lagu5\n` +
        `  ${p} 7s #2 | lagu1 | lagu2 | lagu3 | lagu4\n` +
        `• Poster HD:\n` +
        `  ${prefix}postermusic2img lagu1 | lagu2 | lagu3 | lagu4 | lagu5\n` +
        `• Pakai suara asli video:\n` +
        `  ${p} asli | lagu1 | lagu2\n\n` +
        `Lagu 1–4 jadi kartu, lagu 5 jadi widget tengah. Contoh:\n` +
        `${p} Mata Air Hindia | Everything U Are Hindia | Kita Ke Sana Hindia | Secukupnya Hindia | Cinnamon Girl Lana Del Rey`

    const chat = m.chat || m.key?.remoteJid
    const say = t => m.reply(t)
    const key = keyOf(m)

    if (durationErr !== null) {
        return say(`⏱️ Durasi video minimal *${MIN_DURATION} detik* dan maksimal *${MAX_DURATION} detik* (kamu isi ${durationErr}s).\nContoh: ${p} 8s | lagu1 | lagu2`)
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
                : `🎬 Poster Music 2 (${length}s)`
            await sock.sendMessage(chat, { video: result.buffer, mimetype: 'video/mp4', caption }, { quoted: m })
        }

        await react(sock, chat, m.key, '✅')
    } catch (error) {
        console.error('[POSTERMUSIC2]', error)
        await react(sock, chat, m.key, '❌')
        await say(`❌ Gagal: ${error.message}`)
    } finally {
        active.delete(key)
    }
}

handler.command = ['postermusic2', 'postermusic2vid', 'postermusic2img', 'pm2']

export default handler
