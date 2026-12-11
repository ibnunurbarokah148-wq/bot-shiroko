/**
 * Name : Nulis Buku 
 * Bot  : Alya Ai
 * Creator : Sinjuganteng
 * Usage : .nulis2 (warna) (text) atau reply pesan teks dengan .nulis2 (warna)
 * Warna : biru (default), hitam, merah
 * Contoh : .nulis2 merah Halo, aku sinju
**/

import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas'

const BACKGROUND = 'https://u.pone.rs/vmsohlbi.jpg'
const FAMILY = 'TulisTangan'
const FONT_URLS = [
    'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/indieflower/IndieFlower-Regular.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/ofl/indieflower/IndieFlower-Regular.ttf',
    'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/patrickhand/PatrickHand-Regular.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/ofl/patrickhand/PatrickHand-Regular.ttf'
]

const REF_W = 735
const SCALE = 2
const MAX_CHARS = 5000
const MAX_PAGES = 5
const FONT_SIZE = 22
const SPACING = 0.4
const LINES = 29
const FIRST_LINE = 165.5
const LAST_LINE = 980.5
const LEFT = 78
const RIGHT = 692
const BASELINE_UP = 6
const PENS = { biru: '#1b2a6b', hitam: '#17171a', merah: '#b3141c' }

const active = new Set()
const keyOf = m => `${m.chat || m.key?.remoteJid}|${m.sender || m.key?.participant || m.key?.remoteJid}`

const react = async (bot, chat, key, text) => {
    try { await bot.sendMessage(chat, { react: { text, key } }) } catch {}
}

let bgImg = null
async function loadBackground() {
    if (bgImg) return bgImg
    const res = await fetch(BACKGROUND, { signal: AbortSignal.timeout(10000) })
    if (!res.ok) throw new Error('Gagal mengambil gambar buku.')
    bgImg = await loadImage(Buffer.from(await res.arrayBuffer()))
    return bgImg
}

let fontReady = null
function loadFont() {
    if (!fontReady) {
        fontReady = (async () => {
            for (const url of FONT_URLS) {
                try {
                    const res = await fetch(url, { signal: AbortSignal.timeout(10000) })
                    if (!res.ok) continue
                    const buf = Buffer.from(await res.arrayBuffer())
                    if (GlobalFonts.register(buf, FAMILY)) return true
                } catch {}
            }
            throw new Error('Gagal memuat font tulisan tangan.')
        })().catch(e => {
            fontReady = null
            throw e
        })
    }
    return fontReady
}

const advCache = new Map()
const adv = (ctx, ch) => {
    let v = advCache.get(ch)
    if (v === undefined) {
        v = ctx.measureText(ch).width + SPACING
        advCache.set(ch, v)
    }
    return v
}
const widthOf = (ctx, s) => {
    let w = 0
    for (const ch of s) w += adv(ctx, ch)
    return w
}

function layout(ctx, text, maxW) {
    const rows = []
    const paras = text.replace(/\r/g, '').replace(/\t/g, '    ').split('\n')
    for (const para of paras) {
        if (!para.trim()) {
            rows.push('')
            continue
        }
        let line = ''
        for (const word of para.split(/ +/).filter(Boolean)) {
            let w = word
            while (widthOf(ctx, w) > maxW && w.length > 1) {
                let cut = w.length - 1
                while (cut > 1 && widthOf(ctx, w.slice(0, cut)) > maxW) cut--
                if (line) {
                    rows.push(line)
                    line = ''
                }
                rows.push(w.slice(0, cut))
                w = w.slice(cut)
            }
            const test = line ? `${line} ${w}` : w
            if (widthOf(ctx, test) <= maxW) line = test
            else {
                rows.push(line)
                line = w
            }
        }
        if (line) rows.push(line)
    }
    return rows
}

function drawRow(ctx, row, x, base) {
    const drift = (Math.random() - 0.5) * 1.6
    const slope = (Math.random() - 0.5) * 0.012
    let cx = x
    for (const ch of row) {
        const a = adv(ctx, ch)
        if (ch !== ' ') {
            const s = 0.95 + Math.random() * 0.1
            ctx.save()
            ctx.translate(cx, base + drift + (cx - x) * slope + (Math.random() - 0.5) * 1.6)
            ctx.rotate((Math.random() - 0.5) * 0.07)
            ctx.scale(s, s)
            ctx.globalAlpha = 0.86 + Math.random() * 0.1
            ctx.fillText(ch, 0, 0)
            ctx.restore()
        }
        cx += a
    }
}

const lineY = i => FIRST_LINE + (i * (LAST_LINE - FIRST_LINE)) / (LINES - 1)

function fmtDate(date) {
    return new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
    }).format(date)
}

function renderPage(tpl, rows, pageNo, dateText, ink) {
    const k = tpl.width / REF_W
    const canvas = createCanvas(tpl.width * SCALE, tpl.height * SCALE)
    const ctx = canvas.getContext('2d')
    ctx.scale(SCALE, SCALE)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(tpl, 0, 0, tpl.width, tpl.height)
    ctx.scale(k, k)
    ctx.font = `${FONT_SIZE}px '${FAMILY}'`
    ctx.fillStyle = ink
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    drawRow(ctx, String(pageNo), 58, 121)
    drawRow(ctx, dateText, 532, 121)
    rows.forEach((row, i) => {
        if (row) drawRow(ctx, row, LEFT, lineY(i) - BASELINE_UP)
    })
    return canvas.encode('png')
}

async function render(text, ink) {
    const [tpl] = await Promise.all([loadBackground(), loadFont()])
    const measure = createCanvas(10, 10).getContext('2d')
    measure.font = `${FONT_SIZE}px '${FAMILY}'`
    const rows = layout(measure, text, RIGHT - LEFT)
    while (rows.length && !rows[rows.length - 1]) rows.pop()
    const pages = []
    for (let i = 0; i < rows.length; i += LINES) pages.push(rows.slice(i, i + LINES))
    if (!pages.length) throw new Error('Teks kosong.')
    if (pages.length > MAX_PAGES) throw new Error(`Teks terlalu panjang, maksimal ${MAX_PAGES} halaman.`)
    const dateText = fmtDate(new Date())
    const out = []
    for (let i = 0; i < pages.length; i++) out.push(await renderPage(tpl, pages[i], i + 1, dateText, ink))
    return out
}

const handler = async (m, { sock, conn, usedPrefix, command, text, args }) => {
    const bot = sock || conn
    const chat = m.chat || m.key?.remoteJid
    const say = t => bot.sendMessage(chat, { text: t }, { quoted: m })
    const key = keyOf(m)

    if (active.has(key)) {
        await react(bot, chat, m.key, '⏳')
        return say('⏳ Prosesmu sebelumnya masih berjalan, tunggu sebentar.')
    }

    let raw = (text ?? (Array.isArray(args) ? args.join(' ') : m.text?.replace(/^\S+\s*/, '')) ?? '').trim()
    let pen = 'biru'
    const first = raw.split(/\s/)[0].toLowerCase()
    if (PENS[first]) {
        pen = first
        raw = raw.slice(first.length).trim()
    }
    if (!raw) raw = String(m.quoted?.text || m.quoted?.msg?.text || m.quoted?.msg?.conversation || '').trim()
    const p = `${usedPrefix || '.'}${command || 'nulis2'}`

    if (!raw) return say(`Format: ${p} (warna) teks\nWarna pulpen: biru (default), hitam, merah\nAtau reply pesan teks dengan ${p} (warna)\nContoh: ${p} merah Halo, ini catatan hari ini`)
    if (raw.length > MAX_CHARS) {
        await react(bot, chat, m.key, '❌')
        return say(`Teks maksimal ${MAX_CHARS} karakter.`)
    }

    active.add(key)
    await react(bot, chat, m.key, '⏳')

    try {
        const images = await render(raw, PENS[pen])
        for (const image of images) await bot.sendMessage(chat, { image, mimetype: 'image/png' }, { quoted: m })
        await react(bot, chat, m.key, '✅')
    } catch (error) {
        console.error('[NULIS2]', error)
        await react(bot, chat, m.key, '❌')
        await say(`❌ Gagal: ${error.message}`)
    } finally {
        active.delete(key)
    }
}

handler.help = ['nulis2']
handler.tags = ['maker']
handler.command = ['nulis2']
handler.limit = true

export default handler
