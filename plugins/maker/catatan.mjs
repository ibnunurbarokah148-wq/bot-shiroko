/**
 * Name : Catatan
 * Bot  : Alya Ai
 * Creator : Sinjuganteng
 * Usage : .catatan teks (enter untuk baris baru, atau reply pesan teks)
 * Contoh : .catatan Dear Rina, thank you for being you.
**/

import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas'

const background = 'https://u.pone.rs/cewntvyy.jpg'
const FONT_URL = 'https://cdn.jsdelivr.net/gh/rsms/inter@v3.19/docs/font-files/Inter-Regular.otf'
const MAX_CHARS = 3000

const REF_W = 604
const AREA = { x: 40, top: 138, right: 566, bottom: 795 }
const ERASE = { top: 134, bottom: 802 }
const SIZE = 20, MIN_SIZE = 10, LEAD = 1.51

function wrap(ctx, text, maxW) {
    const lines = []
    for (const para of text.replace(/\r/g, '').split('\n')) {
        let line = ''
        for (const word of para.split(/\s+/).filter(Boolean)) {
            const test = line ? `${line} ${word}` : word
            if (ctx.measureText(test).width <= maxW) { line = test; continue }
            if (line) lines.push(line)
            line = ''
            for (const ch of word) {
                if (line && ctx.measureText(line + ch).width > maxW) { lines.push(line); line = '' }
                line += ch
            }
        }
        lines.push(line)
    }
    return lines
}

function draw(ctx, bg, text) {
    ctx.drawImage(bg, 0, 0)
    const k = bg.width / REF_W
    ctx.save()
    ctx.scale(k, k)
    ctx.fillStyle = '#000'
    ctx.fillRect(0, ERASE.top, REF_W, ERASE.bottom - ERASE.top)

    const maxW = AREA.right - AREA.x
    let size = SIZE, lines, lh, max
    for (;;) {
        ctx.font = `${size}px NoteFont, sans-serif`
        lines = wrap(ctx, text, maxW)
        lh = size * LEAD
        max = Math.floor((AREA.bottom - AREA.top) / lh)
        if (lines.length <= max || size <= MIN_SIZE) break
        size -= 0.5
    }
    if (lines.length > max) {
        lines = lines.slice(0, max)
        let last = lines[max - 1]
        while (last && ctx.measureText(`${last}…`).width > maxW) last = last.slice(0, -1)
        lines[max - 1] = `${last}…`
    }

    ctx.fillStyle = '#fff'
    ctx.textBaseline = 'middle'
    lines.forEach((line, i) => ctx.fillText(line, AREA.x, AREA.top + lh * i + lh / 2))

    ctx.fillStyle = '#e0b020'
    const y = AREA.top + lh * (lines.length - 1) + lh / 2
    ctx.fillRect(AREA.x + ctx.measureText(lines[lines.length - 1]).width + 2, y - size * 0.65, 2, size * 1.3)
    ctx.restore()
}

const grab = async url => {
    const res = await fetch(url, { signal: AbortSignal.timeout(20000) })
    if (!res.ok) throw new Error(`Gagal unduh (HTTP ${res.status})`)
    return Buffer.from(await res.arrayBuffer())
}

let bgBuffer, fontLoaded

const handler = async (m, { sock, conn, usedPrefix, command, text }) => {
    const bot = sock || conn
    const say = t => bot.sendMessage(m.chat, { text: t }, { quoted: m })
    const typed = (m.text || '').replace(/^\S+[ \t]*/, '').trim()
    const input = typed || (text || '').trim() || (m.quoted?.text || '').trim()

    if (!input) return say(`Contoh: ${usedPrefix}${command} hari ini capek banget`)
    if (input.length > MAX_CHARS) return say(`Teks maksimal ${MAX_CHARS} karakter.`)

    try {
        if (!fontLoaded) {
            try { fontLoaded = Boolean(GlobalFonts.register(await grab(FONT_URL), 'NoteFont')) } catch {}
        }
        bgBuffer ||= await grab(background)
        const bg = await loadImage(bgBuffer)
        const canvas = createCanvas(bg.width, bg.height)
        draw(canvas.getContext('2d'), bg, input)
        await bot.sendMessage(m.chat, { image: await canvas.encode('jpeg', 95), mimetype: 'image/jpeg' }, { quoted: m })
    } catch (error) {
        console.error('[CATATAN]', error)
        await say(`❌ Gagal: ${error.message}`)
    }
}

handler.help = ['catatanimg']
handler.tags = ['maker']
handler.command = ['catatanimg', 'catatankertas']
handler.limit = true

export default handler
