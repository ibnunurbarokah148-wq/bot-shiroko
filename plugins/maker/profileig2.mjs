/**
 * Name : Instagram Profile 2
 * Bot  : Alya Ai
 * Creator : Sinjuganteng
 * Usage :
 *   Kirim foto atau reply foto (dipakai sebagai foto profil), lalu:
 *   .profileig2 nama | username | postingan | pengikut | mengikuti | bio | lagu | background | highlight | banner
 **/

import dns from 'node:dns/promises'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const REF_W = 720
const OUT_W = 1080
const S = OUT_W / REF_W
const MAX_BYTES = 12 * 1024 * 1024
const MAX_IMG = 12 * 1024 * 1024
const MAX_HL = 8
const MAX_NAME = 40
const MAX_USER = 30
const MAX_BIO = 300
const MAX_SONG = 60
const BIO_LINES = 8
const FETCH_TIMEOUT = 15000

const BG = '#081110'
const BTN = '#2b323c'
const RING = 'rgb(41,48,56)'
const MX = 32
const RIGHT = 24
const AV_CX = 120
const AV_BASE_Y = 118
const AV_R = 88
const TEXT_X = 241
const BANNER_BASE = 300
const HL_R = 75
const HL_PER_ROW = 4
const BIO_STEP = 29.5

const FONT_BASE = 'https://cdn.jsdelivr.net/npm/@fontsource/inter@5.0.8/files/'
const F = { bold: 'PIG2Bold', semi: 'PIG2Semi', reg: 'PIG2Reg' }
const FONT_FILES = { bold: 'inter-latin-700-normal', semi: 'inter-latin-600-normal', reg: 'inter-latin-400-normal' }
const STACK = f => `"${f}", "Inter", "Helvetica Neue", Arial, sans-serif`
const UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Mobile Safari/537.36'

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
        `${prefix}profileig2 nama | username | postingan | pengikut | mengikuti | bio | lagu | background | highlight | banner\n\n` +
        `• nama wajib, sisanya opsional (kosongkan dengan - )\n` +
        `• username opsional, hanya untuk caption (tidak tampil di gambar)\n` +
        `• bio boleh beberapa baris (pakai \\n)\n` +
        `• lagu: Judul - Artis\n` +
        `• background, highlight, dan banner pakai URL gambar\n` +
        `• highlight dipisah koma, boleh pakai nama: Nama URL atau URL Nama (maks ${MAX_HL})\n\n` +
        `Contoh:\n${prefix}profileig2 Jynx | jynx.x | 0 | 70 | 112 | The silence of the grave\\nis more comforting | Yellow - Wisp | - | https://a.jpg, https://b.jpg Mata | https://banner.jpg`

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
    const userName = (none(parts[1] || '') ? '' : parts[1]).replace(/^@+/, '').replace(/\s+/g, '').slice(0, MAX_USER)
    if (!displayName) return say(usage)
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

    const trimNum = (n, d) => n.toFixed(d).replace('.', ',').replace(/,?0+$/, '')

    const fmtCount = v => {
        const s = String(none(v || '') ? '0' : v).trim()
        if (/^\d+$/.test(s) || /^\d{1,3}([.,]\d{3})+$/.test(s)) {
            const n = Number(s.replace(/[.,]/g, ''))
            if (n < 10000) return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
            if (n < 1e6) return `${trimNum(n / 1000, n < 100000 ? 1 : 0)} rb`
            if (n < 1e9) return `${trimNum(n / 1e6, n < 1e7 ? 1 : 0)} jt`
            return `${trimNum(n / 1e9, 1)} M`
        }
        return s.slice(0, 12)
    }

    const posts = fmtCount(parts[2])
    const followers = fmtCount(parts[3])
    const followingCount = fmtCount(parts[4])
    const bioRaw = (none(parts[5] || '') ? '' : parts[5]).replace(/\\n/g, '\n').replace(/[ \t]+\n/g, '\n').trim()
    const bio = bioRaw.length > MAX_BIO
        ? `${bioRaw.slice(0, bioRaw.lastIndexOf(' ', MAX_BIO) > MAX_BIO * 0.6 ? bioRaw.lastIndexOf(' ', MAX_BIO) : MAX_BIO).trim()}…`
        : bioRaw
    const songRaw = (none(parts[6] || '') ? '' : parts[6]).replace(/\s+/g, ' ').slice(0, MAX_SONG)
    const songSplit = songRaw.split(/\s+[-–—]\s+/)
    const songTitle = songSplit[0] || ''
    const songArtist = songSplit.slice(1).join(' - ')
    const bgUrl = urlOrNull(parts[7], 'background')
    const bannerUrl = urlOrNull(parts[9], 'banner')

    const highlights = (none(parts[8] || '') ? [] : parts[8].split(/\s*;\s*|\n+|,\s+|,(?=https?:\/\/)/))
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
        .slice(0, MAX_HL)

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
        const cachePath = path.join(os.tmpdir(), `pig2-${file}.woff`)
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

    const circle = (c, cx, cy, r) => {
        c.beginPath()
        c.arc(cx, cy, r, 0, Math.PI * 2)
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
        str.split('\n').forEach(p => {
            const words = p.split(/\s+/).filter(Boolean)
            if (!words.length) {
                out.push('')
                return
            }
            let line = ''
            for (const w of words) {
                let word = w
                while (c.measureText(word).width > maxW) {
                    let cut = word.length
                    while (cut > 1 && c.measureText(word.slice(0, cut)).width > maxW) cut--
                    if (line) {
                        out.push(line)
                        line = ''
                    }
                    out.push(word.slice(0, cut))
                    word = word.slice(cut)
                }
                const test = line ? `${line} ${word}` : word
                if (c.measureText(test).width <= maxW) line = test
                else {
                    out.push(line)
                    line = word
                }
            }
            if (line) out.push(line)
        })
        while (out.length && !out[out.length - 1]) out.pop()
        if (out.length > maxLines) {
            const kept = out.slice(0, maxLines)
            kept[maxLines - 1] = fit(c, `${kept[maxLines - 1]}…`, maxW)
            return kept
        }
        return out
    }

    active.add(lockKey)
    try {
        await react('⏳')

        const photoBuf = await getPhoto(target)
        const [ppImg, , bgImg, bannerImg, hlImgs] = await Promise.all([
            loadImage(photoBuf).catch(() => { throw new Error('Foto tidak valid.') }),
            loadFonts(),
            bgUrl ? loadRemote(bgUrl) : null,
            bannerUrl ? loadRemote(bannerUrl) : null,
            Promise.all(highlights.map(h => loadRemote(h.url)))
        ])
        if (!ppImg.width || !ppImg.height || ppImg.width * ppImg.height > 25000000) throw new Error('Dimensi foto tidak valid.')
        if (bgUrl && !bgImg) warns.push('background gagal dimuat')
        if (bannerUrl && !bannerImg) warns.push('banner gagal dimuat')
        const failed = hlImgs.filter(i => !i).length
        if (failed) warns.push(`${failed} highlight gagal dimuat`)

        const mc = createCanvas(16, 16).getContext('2d')

        const avCy = AV_BASE_Y
        const statsMax = REF_W - RIGHT - TEXT_X

        let nameSize = 22
        mc.font = `${nameSize}px ${STACK(F.bold)}`
        while (nameSize > 15 && mc.measureText(displayName).width > statsMax) {
            nameSize -= 0.5
            mc.font = `${nameSize}px ${STACK(F.bold)}`
        }

        const stats = [
            { num: posts, label: 'postingan' },
            { num: followers, label: 'pengikut' },
            { num: followingCount, label: 'mengikuti' }
        ]
        const statWidths = k => {
            const ns = 24.5 * k
            const ls = 24 * k
            const ws = stats.map(s => {
                mc.font = `${ns}px ${STACK(F.bold)}`
                const a = mc.measureText(s.num).width
                mc.font = `${ls}px ${STACK(F.reg)}`
                return Math.max(a, mc.measureText(s.label).width)
            })
            return { ws, ns, ls, gap: 50 * k, total: ws.reduce((t, w) => t + w, 0) + 100 * k }
        }
        let statScale = 1
        while (statScale > 0.6 && statWidths(statScale).total > statsMax) statScale -= 0.03
        const st = statWidths(statScale)

        mc.font = `23.5px ${STACK(F.reg)}`
        const bioLines = bio ? wrap(mc, bio, REF_W - MX - RIGHT, BIO_LINES) : []

        const avBottom = avCy + AV_R
        const bioBase = avBottom + 27
        const lastBio = bioBase + Math.max(0, bioLines.length - 1) * BIO_STEP
        const transBase = lastBio + BIO_STEP
        const contentBottom = bioLines.length ? transBase + 10 : avBottom + 4

        let pillTop = 0
        let pillBottom = contentBottom
        let titleSize = 19.3
        let pillTextMax = REF_W - RIGHT - 84 - 16
        if (songTitle) {
            pillTop = contentBottom + 12
            pillBottom = pillTop + 47
        }

        const btnTop = pillBottom + 25
        const btnBottom = btnTop + 63

        const hasNames = highlights.some(h => h.name)
        const hlPitchX = highlights.length <= 3 ? 186 : 175
        const hlRows = Math.ceil(highlights.length / HL_PER_ROW)
        const hlRowH = HL_R * 2 + (hasNames ? 48 : 0) + 24
        const hlTop = btnBottom + 37
        const hlBottom = highlights.length ? hlTop + (hlRows - 1) * hlRowH + HL_R * 2 + (hasNames ? 40 : 0) : btnBottom
        const tabY = highlights.length ? hlBottom + 113 : btnBottom + 85
        const refH = tabY + 47

        const W = OUT_W
        const H = Math.ceil(refH * S)
        const canvas = createCanvas(W, H)
        const c = canvas.getContext('2d')
        c.imageSmoothingEnabled = true
        c.imageSmoothingQuality = 'high'
        c.scale(S, S)

        c.fillStyle = BG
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

        if (bannerImg) {
            const bh = BANNER_BASE
            const bl = createCanvas(Math.ceil(REF_W * S), Math.ceil(bh * S))
            const bx = bl.getContext('2d')
            bx.imageSmoothingEnabled = true
            bx.imageSmoothingQuality = 'high'
            bx.scale(S, S)
            cover(bx, bannerImg, 0, 0, REF_W, bh)
            bx.fillStyle = 'rgba(0,0,0,0.38)'
            bx.fillRect(0, 0, REF_W, bh)
            bx.globalCompositeOperation = 'destination-in'
            const mask = bx.createLinearGradient(0, 0, 0, bh)
            mask.addColorStop(0, 'rgba(0,0,0,1)')
            mask.addColorStop(0.3, 'rgba(0,0,0,0.92)')
            mask.addColorStop(0.62, 'rgba(0,0,0,0.42)')
            mask.addColorStop(1, 'rgba(0,0,0,0)')
            bx.fillStyle = mask
            bx.fillRect(0, 0, REF_W, bh)
            c.drawImage(bl, 0, 0, REF_W, bh)
        }

        c.lineCap = 'round'
        c.lineJoin = 'round'

        circle(c, AV_CX, avCy, 83)
        c.fillStyle = 'rgba(8,17,16,0.94)'
        c.fill()
        circle(c, AV_CX, avCy, 85)
        c.lineWidth = 6
        c.strokeStyle = RING
        c.stroke()
        c.save()
        circle(c, AV_CX, avCy, 75)
        c.clip()
        cover(c, ppImg, AV_CX - 75, avCy - 75, 150, 150)
        c.restore()

        c.textAlign = 'left'
        c.textBaseline = 'alphabetic'
        c.fillStyle = '#ffffff'
        c.font = `${nameSize}px ${STACK(F.bold)}`
        c.fillText(fit(c, displayName, statsMax), TEXT_X, 78)

        let sx = TEXT_X
        stats.forEach((s, i) => {
            c.fillStyle = '#ffffff'
            c.font = `${st.ns}px ${STACK(F.bold)}`
            c.fillText(s.num, sx, 153)
            c.font = `${st.ls}px ${STACK(F.reg)}`
            c.fillText(s.label, sx, 186)
            sx += st.ws[i] + st.gap
        })

        c.font = `23.5px ${STACK(F.reg)}`
        c.fillStyle = '#ffffff'
        bioLines.forEach((ln, i) => c.fillText(ln, MX, bioBase + i * BIO_STEP))
        if (bioLines.length) {
            c.font = `23px ${STACK(F.semi)}`
            c.fillText('Lihat terjemahan', MX, transBase)
        }

        if (songTitle) {
            c.font = `${titleSize}px ${STACK(F.bold)}`
            const tShown = fit(c, songTitle, pillTextMax)
            const tw = c.measureText(tShown).width
            let aShown = ''
            let aw = 0
            if (songArtist) {
                c.font = `19px ${STACK(F.reg)}`
                aShown = fit(c, songArtist, Math.max(40, pillTextMax - tw - 6))
                aw = c.measureText(aShown).width + 6
            }
            const pw = 84 - MX + tw + aw + 16
            rr(c, MX, pillTop, pw, 47, 23.5)
            c.lineWidth = 1.6
            c.strokeStyle = 'rgba(255,255,255,0.17)'
            c.stroke()
            c.strokeStyle = '#ffffff'
            c.lineWidth = 2.2
            const py = pillTop + 23.5
            c.beginPath()
            c.moveTo(53, py - 9.5)
            c.lineTo(53, py + 9.5)
            c.lineTo(69, py)
            c.closePath()
            c.stroke()
            c.fillStyle = '#ffffff'
            c.font = `${titleSize}px ${STACK(F.bold)}`
            c.fillText(tShown, 84, py + 7)
            if (aShown) {
                c.font = `19px ${STACK(F.reg)}`
                c.fillText(aShown, 84 + tw + 6, py + 7)
            }
        }

        c.fillStyle = BTN
        rr(c, 24, btnTop, 330, 63, 15)
        c.fill()
        rr(c, 366, btnTop, 330, 63, 15)
        c.fill()
        c.fillStyle = '#ffffff'
        c.font = `23.3px ${STACK(F.semi)}`
        const fw = c.measureText('Mengikuti').width
        const gw = fw + 12 + 15
        const gx = 24 + (330 - gw) / 2
        c.fillText('Mengikuti', gx, btnTop + 40)
        c.strokeStyle = '#ffffff'
        c.lineWidth = 2.8
        c.beginPath()
        c.moveTo(gx + fw + 12, btnTop + 28)
        c.lineTo(gx + fw + 19.5, btnTop + 35.5)
        c.lineTo(gx + fw + 27, btnTop + 28)
        c.stroke()
        c.textAlign = 'center'
        c.fillText('Kirim Pesan', 366 + 165, btnTop + 40)
        c.textAlign = 'left'

        highlights.forEach((h, i) => {
            const col = i % HL_PER_ROW
            const row = Math.floor(i / HL_PER_ROW)
            const cx = 22 + HL_R + col * hlPitchX
            const cy = hlTop + HL_R + row * hlRowH
            circle(c, cx, cy, 70)
            c.fillStyle = 'rgba(8,17,16,0.94)'
            c.fill()
            circle(c, cx, cy, 72)
            c.lineWidth = 6
            c.strokeStyle = RING
            c.stroke()
            c.save()
            circle(c, cx, cy, 61)
            c.clip()
            const img = hlImgs[i]
            if (img) cover(c, img, cx - 61, cy - 61, 122, 122)
            else {
                const g = c.createLinearGradient(cx - 61, cy - 61, cx + 61, cy + 61)
                g.addColorStop(0, '#34343a')
                g.addColorStop(1, '#1b1b1f')
                c.fillStyle = g
                c.fillRect(cx - 61, cy - 61, 122, 122)
            }
            c.restore()
            if (h.name) {
                c.fillStyle = 'rgba(255,255,255,0.92)'
                c.font = `21px ${STACK(F.reg)}`
                c.textAlign = 'center'
                c.fillText(fit(c, h.name, hlPitchX - 16), cx, cy + HL_R + 30)
                c.textAlign = 'left'
            }
        })

        c.strokeStyle = '#ffffff'
        c.lineWidth = 3.4
        c.lineJoin = 'round'
        c.lineCap = 'round'

        c.save()
        c.translate(120, tabY)
        c.scale(1.18, 1.18)
        rr(c, -18, -18, 36, 36, 5)
        c.stroke()
        c.beginPath()
        c.moveTo(-6, -18)
        c.lineTo(-6, 18)
        c.moveTo(6, -18)
        c.lineTo(6, 18)
        c.moveTo(-18, -6)
        c.lineTo(18, -6)
        c.moveTo(-18, 6)
        c.lineTo(18, 6)
        c.stroke()
        c.restore()

        c.save()
        c.translate(360, tabY)
        c.scale(1.18, 1.18)
        for (const dir of [1, -1]) {
            c.save()
            c.scale(dir, dir)
            c.beginPath()
            c.moveTo(-16, -2)
            c.lineTo(-16, -8)
            c.quadraticCurveTo(-16, -15, -9, -15)
            c.lineTo(15, -15)
            c.moveTo(8, -22)
            c.lineTo(15, -15)
            c.lineTo(8, -8)
            c.stroke()
            c.restore()
        }
        c.restore()

        c.save()
        c.translate(600, tabY)
        c.scale(1.18, 1.18)
        rr(c, -18, -19, 36, 38, 8)
        c.stroke()
        circle(c, 0, -5, 5.5)
        c.stroke()
        c.beginPath()
        c.moveTo(-10, 13)
        c.quadraticCurveTo(-10, 3, 0, 3)
        c.quadraticCurveTo(10, 3, 10, 13)
        c.stroke()
        c.restore()

        c.fillStyle = '#ffffff'
        rr(c, 296, refH - 3, 128, 3, 1.5)
        c.fill()

        const png = canvas.toBuffer('image/png')
        const caption = `✅ Instagram Profile ${userName ? `@${userName}` : displayName}${warns.length ? `\n⚠️ ${warns.join(', ')}` : ''}`
        await sock.sendMessage(chat, { image: png, caption }, { quoted: m })
        await react('✅')
    } catch (e) {
        await react('❌')
        await say(`❌ ${e?.message || 'Terjadi kesalahan saat membuat profil.'}`)
    } finally {
        active.delete(lockKey)
    }
}

handler.help = ['profileig2 nama | username | postingan | pengikut | mengikuti | bio | lagu | background | highlight | banner']
handler.tags = ['canvas']
handler.command = ['profileig2']

export default handler
