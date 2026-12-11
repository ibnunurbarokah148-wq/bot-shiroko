/**
 * Name : TikTok Profile 2
 * Bot  : Alya Ai
 * Creator : Sinjuganteng
 * Usage :
 *   Kirim foto atau reply foto (dipakai sebagai foto profil), lalu:
 *   .profiletiktok2 nama | username | following | followers | likes | bio | background | story | banner
 *   - contoh: .profiletiktok2 lia | liliinaxy | 67 | 5382 | 181K | die\nyou won't escape | - | https://a.jpg, https://b.jpg Bunga | https://banner.jpg
**/

import dns from 'node:dns/promises'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const REF_W = 735
const OUT_W = 1080
const S = OUT_W / REF_W
const MAX_BYTES = 12 * 1024 * 1024
const MAX_IMG = 12 * 1024 * 1024
const MAX_STORY = 8
const MAX_NAME = 40
const MAX_USER = 30
const MAX_BIO = 300
const BIO_LINES = 7
const FETCH_TIMEOUT = 15000

const PAD = 30
const AV_R = 89
const AV_CX = REF_W - PAD - AV_R
const AV_CY = 213
const LEFT_MAX = AV_CX - AV_R - 24 - PAD
const BANNER_H = 235
const BTN_Y = 336
const BTN_H = 74
const ST_SIZE = 110
const ST_PITCH = 153.7
const ST_ROW = 195
const ST_PER_ROW = 4

const FONT_BASE = 'https://cdn.jsdelivr.net/npm/@fontsource/inter@5.0.8/files/'
const F = { bold: 'PT2Bold', semi: 'PT2Semi', reg: 'PT2Reg' }
const FONT_FILES = { bold: 'inter-latin-700-normal', semi: 'inter-latin-600-normal', reg: 'inter-latin-400-normal' }
const STACK = f => `"${f}", "Inter", "Helvetica Neue", Arial, sans-serif`
const UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Mobile Safari/537.36'

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v))
const none = v => !v || /^(-|skip|none|kosong|no|null)$/i.test(v.trim())

const active = new Set()

const handler = async (m, { sock, text, usedPrefix }) => {
    const { createCanvas, loadImage, GlobalFonts } = await import('@napi-rs/canvas')

    const chat = m.chat || m.key?.remoteJid
    const sender = m.sender || m.key?.participant || chat
    const lockKey = `${chat}|${sender}`
    const prefix = usedPrefix || '.'

    const say = t => sock.sendMessage(chat, { text: t }, { quoted: m })
    const react = async emoji => {
        try { await sock.sendMessage(chat, { react: { text: emoji, key: m.key } }) } catch {}
    }

    const usage =
        `Kirim atau reply foto (untuk foto profil), lalu:\n` +
        `${prefix}profiletiktok2 nama | username | following | followers | likes | bio | background | story | banner\n\n` +
        `• nama & username wajib, sisanya opsional (kosongkan dengan - )\n` +
        `• bio boleh beberapa baris, baris pertama abu-abu\n` +
        `• background, story, dan banner pakai URL gambar\n` +
        `• story dipisah koma, boleh pakai nama: Nama URL atau URL Nama (maks ${MAX_STORY})\n\n` +
        `Contoh:\n${prefix}profiletiktok2 lia | liliinaxy | 67 | 5382 | 181K | die\\nyou won't escape | - | https://a.jpg Bunga, https://b.jpg | https://banner.jpg`

    const input = String(text ?? String(m.text || '').replace(/^\S+\s*/, '')).trim()
    const parts = input.split('|').map(s => s.trim())

    const isImage = msg => {
        if (!msg) return false
        const mime = msg.mimetype || msg.msg?.mimetype || ''
        return mime.startsWith('image/') || msg.mtype === 'imageMessage' || Boolean(msg.message?.imageMessage)
    }

    const target = m.quoted || m
    if (!isImage(target)) return say(`Kirim atau reply foto dulu untuk foto profilnya ya.\n\n${usage}`)

    const displayName = (none(parts[0]) ? '' : parts[0]).replace(/\s+/g, ' ').slice(0, MAX_NAME)
    const userName = (none(parts[1]) ? '' : parts[1]).replace(/^@+/, '').replace(/\s+/g, '').slice(0, MAX_USER)
    if (!displayName || !userName) return say(usage)
    if (active.has(lockKey)) return say('Tunggu proses sebelumnya selesai dulu ya.')

    const warns = []
    const urlOrNull = (v, label) => {
        if (none(v || '')) return null
        const mm = v.match(/https?:\/\/\S+/i)
        if (!mm) {
            warns.push(`${label} bukan URL`)
            return null
        }
        return mm[0]
    }

    const fmtCount = v => {
        const s = String(none(v || '') ? '0' : v).trim()
        if (/^\d+$/.test(s) || /^\d{1,3}([.,]\d{3})+$/.test(s)) {
            const n = Number(s.replace(/[.,]/g, ''))
            if (n < 10000) return n.toLocaleString('en-US')
            if (n < 1e6) return `${(n / 1000).toFixed(n < 100000 ? 1 : 0).replace(/\.0$/, '')}K`
            if (n < 1e9) return `${(n / 1e6).toFixed(n < 1e7 ? 2 : 1).replace(/\.?0+$/, '')}M`
            return `${(n / 1e9).toFixed(1).replace(/\.0$/, '')}B`
        }
        return s.toUpperCase().slice(0, 12)
    }

    const following = fmtCount(parts[2])
    const followers = fmtCount(parts[3])
    const likes = fmtCount(parts[4])
    const bioRaw = (none(parts[5] || '') ? '' : parts[5]).replace(/\\n/g, '\n').replace(/[ \t]+\n/g, '\n').trim()
    const bio = bioRaw.length > MAX_BIO ? `${bioRaw.slice(0, bioRaw.lastIndexOf(' ', MAX_BIO) > MAX_BIO * 0.6 ? bioRaw.lastIndexOf(' ', MAX_BIO) : MAX_BIO).trim()}…` : bioRaw
    const bgUrl = urlOrNull(parts[6], 'background')
    const bannerUrl = urlOrNull(parts[8], 'banner')

    const stories = (none(parts[7] || '') ? [] : parts[7].split(/\s*;\s*|\n+|,\s+|,(?=https?:\/\/)/))
        .map(s => s.trim())
        .filter(Boolean)
        .map(item => {
            const mm = item.match(/https?:\/\/\S+/i)
            if (!mm) return null
            const nm = `${item.slice(0, mm.index)} ${item.slice(mm.index + mm[0].length)}`
                .replace(/^[\s=:>\-–—]+|[\s=:>\-–—]+$/g, '')
                .replace(/\s+/g, ' ')
                .trim()
            return { url: mm[0], name: nm.slice(0, 24) }
        })
        .filter(Boolean)
        .slice(0, MAX_STORY)

    const isPrivateIp = ip => {
        const v = ip.toLowerCase()
        if (v.includes(':')) {
            return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') ||
                /^::ffff:(127|10|0)\./.test(v) || v.startsWith('::ffff:192.168.') || /^::ffff:172\.(1[6-9]|2\d|3[01])\./.test(v) || v.startsWith('::ffff:169.254.')
        }
        const [a, b] = v.split('.').map(Number)
        return a === 0 || a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127)
    }

    const assertPublic = async u => {
        const url = new URL(u)
        if (!/^https?:$/.test(url.protocol)) throw new Error('Protokol URL tidak didukung.')
        const host = url.hostname.replace(/^\[|\]$/g, '')
        if (/^(localhost|.*\.localhost|.*\.local|.*\.internal)$/i.test(host)) throw new Error('URL tidak diizinkan.')
        const addrs = await dns.lookup(host, { all: true })
        if (!addrs.length || addrs.some(a => isPrivateIp(a.address))) throw new Error('URL tidak diizinkan.')
    }

    const grabImage = async u => {
        let cur = u
        for (let i = 0; i < 4; i++) {
            await assertPublic(cur)
            const res = await fetch(cur, {
                redirect: 'manual',
                signal: AbortSignal.timeout(FETCH_TIMEOUT),
                headers: { 'User-Agent': UA, Accept: 'image/*,*/*;q=0.8' }
            })
            const loc = res.headers.get('location')
            if (res.status >= 300 && res.status < 400 && loc) {
                cur = new URL(loc, cur).toString()
                continue
            }
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            if (Number(res.headers.get('content-length') || 0) > MAX_IMG) throw new Error('Gambar terlalu besar.')
            const buf = Buffer.from(await res.arrayBuffer())
            if (buf.length > MAX_IMG) throw new Error('Gambar terlalu besar.')
            return buf
        }
        throw new Error('Terlalu banyak redirect.')
    }

    const loadRemote = async u => {
        try {
            return await loadImage(await grabImage(u))
        } catch {
            return null
        }
    }

    const grab = async (url, ms = 30000) => {
        const res = await fetch(url, { signal: AbortSignal.timeout(ms) })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return Buffer.from(await res.arrayBuffer())
    }

    const loadFont = async key => {
        const name = F[key]
        const file = FONT_FILES[key]
        const cachePath = path.join(os.tmpdir(), `pt2-${file}.woff`)
        try {
            const cached = await fs.readFile(cachePath)
            if (cached.length > 10000 && GlobalFonts.register(cached, name)) return true
        } catch {}
        for (const ext of ['woff', 'woff2']) {
            try {
                const buf = await grab(`${FONT_BASE}${file}.${ext}`)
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

    const cover = (c, img, x, y, w, h) => {
        const k = Math.max(w / img.width, h / img.height)
        c.drawImage(img, x + (w - img.width * k) / 2, y + (h - img.height * k) / 2, img.width * k, img.height * k)
    }

    const squircle = (c, cx, cy, half, n = 3.2) => {
        c.beginPath()
        const steps = 120
        for (let i = 0; i <= steps; i++) {
            const a = (i / steps) * Math.PI * 2
            const cs = Math.cos(a)
            const sn = Math.sin(a)
            const x = cx + half * Math.sign(cs) * Math.abs(cs) ** (2 / n)
            const y = cy + half * Math.sign(sn) * Math.abs(sn) ** (2 / n)
            if (i) c.lineTo(x, y)
            else c.moveTo(x, y)
        }
        c.closePath()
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

    const wrap = (c, str, maxW, maxLines) => {
        const out = []
        str.split('\n').forEach((p, pi) => {
            const words = p.split(/\s+/).filter(Boolean)
            if (!words.length) {
                out.push({ text: '', para: pi })
                return
            }
            let line = ''
            const flush = () => {
                out.push({ text: line, para: pi })
                line = ''
            }
            for (const w of words) {
                let word = w
                while (c.measureText(word).width > maxW) {
                    let cut = word.length
                    while (cut > 1 && c.measureText(word.slice(0, cut)).width > maxW) cut--
                    if (line) flush()
                    out.push({ text: word.slice(0, cut), para: pi })
                    word = word.slice(cut)
                }
                const test = line ? `${line} ${word}` : word
                if (c.measureText(test).width <= maxW) line = test
                else {
                    flush()
                    line = word
                }
            }
            if (line) flush()
        })
        while (out.length && !out[out.length - 1].text) out.pop()
        if (out.length > maxLines) {
            const kept = out.slice(0, maxLines)
            const last = kept[maxLines - 1]
            kept[maxLines - 1] = { ...last, text: fit(c, `${last.text}…`, maxW) }
            return kept
        }
        return out
    }

    active.add(lockKey)
    try {
        await react('⏳')

        const photoBuf = await getPhoto(target)
        const [ppImg, , bgImg, bannerImg, storyImgs] = await Promise.all([
            loadImage(photoBuf).catch(() => { throw new Error('Foto tidak valid.') }),
            loadFonts(),
            bgUrl ? loadRemote(bgUrl) : null,
            bannerUrl ? loadRemote(bannerUrl) : null,
            Promise.all(stories.map(s => loadRemote(s.url)))
        ])
        if (!ppImg.width || !ppImg.height || ppImg.width * ppImg.height > 25000000) throw new Error('Dimensi foto tidak valid.')
        if (bgUrl && !bgImg) warns.push('background gagal dimuat')
        if (bannerUrl && !bannerImg) warns.push('banner gagal dimuat')
        const failedStories = storyImgs.filter(i => !i).length
        if (failedStories) warns.push(`${failedStories} story gagal dimuat`)

        const mc = createCanvas(16, 16).getContext('2d')

        let nameSize = 53
        mc.font = `${nameSize}px ${STACK(F.bold)}`
        while (nameSize > 30 && mc.measureText(displayName).width > LEFT_MAX) {
            nameSize -= 1
            mc.font = `${nameSize}px ${STACK(F.bold)}`
        }

        const userText = `@${userName}`
        const stats = [
            { num: following, label: 'Following' },
            { num: followers, label: 'Followers' },
            { num: likes, label: 'Likes' }
        ]
        let statScale = 1
        const statWidths = k => {
            const ns = 29.5 * k
            const ls = 22 * k
            const ws = stats.map(s => {
                mc.font = `${ns}px ${STACK(F.bold)}`
                const a = mc.measureText(s.num).width
                mc.font = `${ls}px ${STACK(F.reg)}`
                return Math.max(a, mc.measureText(s.label).width)
            })
            return { ws, ns, ls, gap: 47 * k, total: ws.reduce((t, w) => t + w, 0) + 94 * k }
        }
        while (statScale > 0.6 && statWidths(statScale).total > LEFT_MAX) statScale -= 0.03
        const st = statWidths(statScale)

        mc.font = `24px ${STACK(F.reg)}`
        const bioLines = bio ? wrap(mc, bio, REF_W - PAD * 2, BIO_LINES) : []
        const grayFirst = bio.includes('\n')
        const bioBase = 460
        const bioStep = 35
        const lastBio = bioLines.length ? bioBase + (bioLines.length - 1) * bioStep : 0
        const storyTop = bioLines.length ? lastBio + 43 : BTN_Y + BTN_H + 44
        const rows = Math.ceil(stories.length / ST_PER_ROW)
        const refH = stories.length
            ? storyTop + (rows - 1) * ST_ROW + 148 + 28
            : (bioLines.length ? lastBio + 40 : BTN_Y + BTN_H + 40)

        const W = OUT_W
        const H = Math.ceil(refH * S)
        const canvas = createCanvas(W, H)
        const c = canvas.getContext('2d')
        c.imageSmoothingEnabled = true
        c.imageSmoothingQuality = 'high'
        c.scale(S, S)

        c.fillStyle = '#020203'
        c.fillRect(0, 0, REF_W, refH + 2)
        if (bgImg) {
            cover(c, bgImg, 0, 0, REF_W, refH)
            c.fillStyle = 'rgba(0,0,0,0.5)'
            c.fillRect(0, 0, REF_W, refH + 2)
            const g = c.createLinearGradient(0, 0, 0, refH)
            g.addColorStop(0, 'rgba(0,0,0,0.04)')
            g.addColorStop(1, 'rgba(0,0,0,0.16)')
            c.fillStyle = g
            c.fillRect(0, 0, REF_W, refH + 2)
        }

        const bl = createCanvas(Math.ceil(REF_W * S), Math.ceil(BANNER_H * S))
        const bx = bl.getContext('2d')
        bx.imageSmoothingEnabled = true
        bx.imageSmoothingQuality = 'high'
        bx.scale(S, S)
        if (bannerImg) cover(bx, bannerImg, 0, 0, REF_W, BANNER_H)
        else {
            const t1 = createCanvas(24, 8)
            const t1c = t1.getContext('2d')
            t1c.imageSmoothingQuality = 'high'
            cover(t1c, ppImg, 0, 0, 24, 8)
            const t2 = createCanvas(96, 32)
            const t2c = t2.getContext('2d')
            t2c.imageSmoothingQuality = 'high'
            t2c.drawImage(t1, 0, 0, 96, 32)
            bx.drawImage(t2, 0, 0, REF_W, BANNER_H)
            bx.fillStyle = 'rgba(0,0,0,0.3)'
            bx.fillRect(0, 0, REF_W, BANNER_H)
        }
        bx.fillStyle = 'rgba(0,0,0,0.08)'
        bx.fillRect(0, 0, REF_W, BANNER_H)
        bx.globalCompositeOperation = 'destination-in'
        const mask = bx.createLinearGradient(0, 0, 0, BANNER_H)
        mask.addColorStop(0, 'rgba(0,0,0,1)')
        mask.addColorStop(0.36, 'rgba(0,0,0,1)')
        mask.addColorStop(0.55, 'rgba(0,0,0,0.62)')
        mask.addColorStop(0.78, 'rgba(0,0,0,0.2)')
        mask.addColorStop(1, 'rgba(0,0,0,0)')
        bx.fillStyle = mask
        bx.fillRect(0, 0, REF_W, BANNER_H)
        c.drawImage(bl, 0, 0, REF_W, BANNER_H)

        c.fillStyle = 'rgba(0,0,0,0.28)'
        for (const cx of [54, 601, 680]) {
            c.beginPath()
            c.arc(cx, 58, 27, 0, Math.PI * 2)
            c.fill()
        }
        c.strokeStyle = '#ffffff'
        c.lineWidth = 3.2
        c.lineCap = 'round'
        c.lineJoin = 'round'
        c.beginPath()
        c.moveTo(68, 58)
        c.lineTo(40, 58)
        c.moveTo(51, 47)
        c.lineTo(40, 58)
        c.lineTo(51, 69)
        c.stroke()

        c.beginPath()
        c.moveTo(589, 67)
        c.lineTo(592.5, 67)
        c.bezierCurveTo(592.5, 63, 592, 60, 593, 56)
        c.bezierCurveTo(594.5, 50, 598, 47, 601, 47)
        c.bezierCurveTo(604, 47, 607.5, 50, 609, 56)
        c.bezierCurveTo(610, 60, 609.5, 63, 609.5, 67)
        c.lineTo(613, 67)
        c.stroke()
        c.beginPath()
        c.moveTo(601, 44)
        c.lineTo(601, 47)
        c.moveTo(597, 71)
        c.quadraticCurveTo(601, 76, 605, 71)
        c.stroke()

        c.beginPath()
        c.moveTo(665, 67)
        c.bezierCurveTo(666, 56, 672, 50, 682, 50)
        c.lineTo(682, 43)
        c.lineTo(695, 54)
        c.lineTo(682, 65)
        c.lineTo(682, 58)
        c.bezierCurveTo(675, 58, 670, 61, 665, 67)
        c.closePath()
        c.stroke()

        c.textAlign = 'left'
        c.textBaseline = 'alphabetic'
        c.fillStyle = '#ffffff'
        c.font = `${nameSize}px ${STACK(F.bold)}`
        c.fillText(fit(c, displayName, LEFT_MAX), PAD, 170)

        c.fillStyle = 'rgba(255,255,255,0.54)'
        c.font = `22.6px ${STACK(F.semi)}`
        c.fillText(fit(c, userText, LEFT_MAX), PAD, 211)

        let sx = PAD
        stats.forEach((s, i) => {
            c.fillStyle = '#ffffff'
            c.font = `${st.ns}px ${STACK(F.bold)}`
            c.fillText(s.num, sx, 270)
            c.fillStyle = 'rgba(255,255,255,0.56)'
            c.font = `${st.ls}px ${STACK(F.reg)}`
            c.fillText(s.label, sx, 299)
            sx += st.ws[i] + st.gap
        })

        c.save()
        c.beginPath()
        c.arc(AV_CX, AV_CY, AV_R, 0, Math.PI * 2)
        c.clip()
        cover(c, ppImg, AV_CX - AV_R, AV_CY - AV_R, AV_R * 2, AV_R * 2)
        c.restore()

        const btn = 'rgba(255,255,255,0.14)'
        c.fillStyle = btn
        rr(c, PAD, BTN_Y, 378, BTN_H, BTN_H / 2)
        c.fill()
        rr(c, 424, BTN_Y, 191, BTN_H, BTN_H / 2)
        c.fill()
        c.beginPath()
        c.arc(668.5, BTN_Y + BTN_H / 2, 37.5, 0, Math.PI * 2)
        c.fill()

        c.fillStyle = '#ffffff'
        c.textAlign = 'center'
        c.font = `27px ${STACK(F.semi)}`
        c.fillText('Message', PAD + 189, BTN_Y + 48)
        c.textAlign = 'left'
        const fw = c.measureText('Friends').width
        const groupW = fw + 5 + 16
        const gx = 424 + (191 - groupW) / 2
        c.fillText('Friends', gx, BTN_Y + 48)
        c.beginPath()
        c.moveTo(gx + fw + 5, BTN_Y + 33)
        c.lineTo(gx + fw + 21, BTN_Y + 33)
        c.lineTo(gx + fw + 13, BTN_Y + 44)
        c.closePath()
        c.fill()

        const ay = BTN_Y + BTN_H / 2
        c.beginPath()
        c.arc(679, ay - 10, 8.5, 0, Math.PI * 2)
        c.fill()
        c.beginPath()
        c.moveTo(664, ay + 16)
        c.bezierCurveTo(664, ay + 5, 671, ay + 1, 679, ay + 1)
        c.bezierCurveTo(687, ay + 1, 694, ay + 5, 694, ay + 16)
        c.closePath()
        c.fill()
        c.strokeStyle = '#ffffff'
        c.lineWidth = 3.2
        c.lineCap = 'round'
        c.beginPath()
        c.moveTo(647, ay - 2)
        c.lineTo(659, ay - 2)
        c.moveTo(653, ay - 8)
        c.lineTo(653, ay + 4)
        c.stroke()

        c.font = `24px ${STACK(F.reg)}`
        c.textAlign = 'left'
        bioLines.forEach((ln, i) => {
            c.fillStyle = grayFirst && ln.para === 0 ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.96)'
            c.fillText(ln.text, PAD, bioBase + i * bioStep)
        })

        stories.forEach((s, i) => {
            const col = i % ST_PER_ROW
            const row = Math.floor(i / ST_PER_ROW)
            const x = PAD + col * ST_PITCH
            const y = storyTop + row * ST_ROW
            const cx = x + ST_SIZE / 2
            const cy = y + ST_SIZE / 2

            squircle(c, cx, cy, 50)
            c.fillStyle = 'rgba(0,0,0,0.88)'
            c.fill()
            c.save()
            squircle(c, cx, cy, 45)
            c.clip()
            const img = storyImgs[i]
            if (img) cover(c, img, cx - 45, cy - 45, 90, 90)
            else {
                const g = c.createLinearGradient(cx - 45, cy - 45, cx + 45, cy + 45)
                g.addColorStop(0, '#34343a')
                g.addColorStop(1, '#1b1b1f')
                c.fillStyle = g
                c.fillRect(cx - 45, cy - 45, 90, 90)
            }
            c.restore()
            squircle(c, cx, cy, 52.5)
            c.lineWidth = 5
            c.strokeStyle = 'rgba(112,112,118,0.95)'
            c.stroke()
            squircle(c, cx, cy, 54.5)
            c.lineWidth = 1
            c.strokeStyle = 'rgba(255,255,255,0.08)'
            c.stroke()

            if (s.name) {
                c.fillStyle = 'rgba(255,255,255,0.88)'
                c.font = `20px ${STACK(F.reg)}`
                c.textAlign = 'center'
                c.fillText(fit(c, s.name, ST_PITCH - 14), cx, y + 148)
                c.textAlign = 'left'
            } else {
                c.fillStyle = 'rgba(255,255,255,0.88)'
                c.beginPath()
                c.arc(cx, y + 146, 2.4, 0, Math.PI * 2)
                c.fill()
            }
        })

        const png = canvas.toBuffer('image/png')
        const caption = `✅ TikTok Profile @${userName}${warns.length ? `\n⚠️ ${warns.join(', ')}` : ''}`
        await sock.sendMessage(chat, { image: png, caption }, { quoted: m })
        await react('✅')
    } catch (e) {
        await react('❌')
        await say(`❌ ${e?.message || 'Terjadi kesalahan saat membuat profil.'}`)
    } finally {
        active.delete(lockKey)
    }
}

handler.help = ['profiletiktok2 nama | username | following | followers | likes | bio | background | story | banner']
handler.tags = ['canvas']
handler.command = ['profiletiktok2']

export default handler
