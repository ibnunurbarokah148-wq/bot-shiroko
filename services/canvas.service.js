// ==========================================
// CANVAS SERVICE — Visual Cards & Blue Archive Theme (@napi-rs/canvas)
// ==========================================
const path = require('path');
const fs = require('fs');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');

const IMPACT_PATH = path.join(__dirname, '..', 'impact.ttf');
if (fs.existsSync(IMPACT_PATH)) {
    try { GlobalFonts.registerFromPath(IMPACT_PATH, 'Impact'); } catch {}
}

function roundRectPath(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
}

function wrapTextLines(ctx, text, maxWidth, maxLines = 10) {
    const words = String(text || '').replace(/\r/g, '').split(/\s+/);
    const lines = [];
    let current = '';
    for (const word of words) {
        const test = current ? `${current} ${word}` : word;
        if (ctx.measureText(test).width > maxWidth && current) {
            lines.push(current);
            current = word;
            if (lines.length >= maxLines) break;
        } else {
            current = test;
        }
    }
    if (current && lines.length < maxLines) lines.push(current);
    return lines;
}

async function drawCircularAvatar(ctx, avatarBuffer, cx, cy, radius, fallbackLabel = 'S') {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();

    let drawn = false;
    if (Buffer.isBuffer(avatarBuffer) && avatarBuffer.length > 0) {
        try {
            const img = await loadImage(avatarBuffer);
            const scale = Math.max((radius * 2) / img.width, (radius * 2) / img.height);
            const w = img.width * scale;
            const h = img.height * scale;
            ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h);
            drawn = true;
        } catch {}
    }
    if (!drawn) {
        const grad = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
        grad.addColorStop(0, '#128cf1');
        grad.addColorStop(1, '#09203f');
        ctx.fillStyle = grad;
        ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
        ctx.fillStyle = '#e0f4ff';
        ctx.font = `bold ${Math.round(radius * 0.85)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(fallbackLabel || 'S').slice(0, 1).toUpperCase(), cx, cy + 2);
    }
    ctx.restore();

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, radius + 2, 0, Math.PI * 2);
    ctx.stroke();
}

/**
 * Generator Logo Gaya Judul Blue Archive (,balogo)
 */
async function renderBlueArchiveLogo(leftText = 'Blue', rightText = 'Archive') {
    const left = String(leftText || 'Blue').trim().slice(0, 24);
    const right = String(rightText || 'Archive').trim().slice(0, 24);

    const measureCanvas = createCanvas(10, 10);
    const mCtx = measureCanvas.getContext('2d');
    const fontStr = 'italic 900 84px sans-serif';
    mCtx.font = fontStr;
    const leftW = mCtx.measureText(left).width;
    const rightW = mCtx.measureText(right).width;
    const width = Math.max(540, Math.ceil(leftW + rightW + 170));
    const height = 220;

    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    // Subtle geometric Shiroko cyan grid accent
    ctx.strokeStyle = 'rgba(18, 138, 250, 0.08)';
    ctx.lineWidth = 1;
    for (let x = 0; x < width; x += 28) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke();
    }

    const startX = (width - (leftW + rightW + 14)) / 2;
    const baseY = 142;

    // Halo icon behind split point
    const haloX = startX + leftW + 4;
    const haloY = 72;
    ctx.save();
    ctx.strokeStyle = '#128afa';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.ellipse(haloX, haloY, 34, 15, -0.35, 0, Math.PI * 2);
    ctx.stroke();

    // Tilted cross slash
    ctx.fillStyle = '#0ea5e9';
    ctx.translate(haloX + 6, haloY + 34);
    ctx.rotate(0.28);
    ctx.fillRect(-5, -62, 10, 136);
    ctx.restore();

    ctx.font = fontStr;
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 12;
    ctx.strokeStyle = '#ffffff';

    ctx.strokeText(left, startX, baseY);
    ctx.fillStyle = '#128afa';
    ctx.fillText(left, startX, baseY);

    const rightX = startX + leftW + 14;
    ctx.strokeText(right, rightX, baseY);
    ctx.fillStyle = '#24292f';
    ctx.fillText(right, rightX, baseY);

    // Bottom subtitle bar
    ctx.fillStyle = '#64748b';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SHIROKO • ABYDOS HIGH SCHOOL ARCHIVE', width / 2, height - 24);

    return canvas.toBuffer('image/png');
}

/**
 * Kartu Profil Visual Shiroko (,profile)
 */
async function renderProfileCard({ name = 'Sensei', avatarBuffer = null, level = 1, role = 'Murid Baru', rank = '-', xp = 0, nextXp = 1000, wins = 0, streak = 0, isPremium = false }) {
    const W = 960;
    const H = 420;
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d');

    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#071022');
    bg.addColorStop(0.55, '#0e1d3a');
    bg.addColorStop(1, '#102c52');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Tactical blueprint lines
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 40) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    }
    for (let y = 0; y < H; y += 40) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }

    // Cyan accent stripe
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(0, 0, 10, H);

    // Card frame
    roundRectPath(ctx, 28, 28, W - 56, H - 56, 22);
    ctx.fillStyle = 'rgba(13, 24, 46, 0.78)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Avatar
    await drawCircularAvatar(ctx, avatarBuffer, 155, 195, 86, name);

    // Badge
    ctx.fillStyle = isPremium ? '#fbbf24' : '#38bdf8';
    roundRectPath(ctx, 90, 305, 130, 32, 16);
    ctx.fill();
    ctx.fillStyle = '#071022';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(isPremium ? 'VIP PREMIUM' : 'SENSEI MEMBER', 155, 326);

    // Header text
    ctx.textAlign = 'left';
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText('SCHALE TACTICAL PROFILE CARD', 285, 76);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 38px sans-serif';
    ctx.fillText(String(name).slice(0, 26), 285, 122);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '20px sans-serif';
    ctx.fillText(`${role}  •  Rank #${rank || '-'}`, 285, 156);

    // Stat boxes
    const stats = [
        { label: 'LEVEL', value: `${level}` },
        { label: 'MENANG GAME', value: `${wins}` },
        { label: 'STREAK DAILY', value: `${streak} hari` }
    ];
    stats.forEach((st, idx) => {
        const bx = 285 + idx * 205;
        roundRectPath(ctx, bx, 185, 188, 86, 14);
        ctx.fillStyle = 'rgba(23, 39, 72, 0.9)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = '#7dd3fc';
        ctx.font = 'bold 12px sans-serif';
        ctx.fillText(st.label, bx + 18, 212);

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 26px sans-serif';
        ctx.fillText(st.value, bx + 18, 250);
    });

    // XP progress bar
    const prevThreshold = level <= 1 ? 0 : Math.pow(level - 1, 2) * 250;
    const span = Math.max(1, nextXp - prevThreshold);
    const ratio = Math.max(0.03, Math.min(1, (xp - prevThreshold) / span));

    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText(`XP Progress: ${xp.toLocaleString('id-ID')} / ${nextXp.toLocaleString('id-ID')}`, 285, 310);

    roundRectPath(ctx, 285, 326, 600, 24, 12);
    ctx.fillStyle = '#1e293b';
    ctx.fill();

    const barGrad = ctx.createLinearGradient(285, 0, 885, 0);
    barGrad.addColorStop(0, '#0ea5e9');
    barGrad.addColorStop(1, '#38bdf8');
    roundRectPath(ctx, 285, 326, Math.max(24, Math.round(600 * ratio)), 24, 12);
    ctx.fillStyle = barGrad;
    ctx.fill();

    return canvas.toBuffer('image/png');
}

/**
 * Kartu Welcome / Goodbye Grup
 */
async function renderWelcomeCard({ title = 'Grup WhatsApp', subtitle = 'Selamat datang!', memberCount = 1, avatarBuffer = null, isGoodbye = false }) {
    const W = 960;
    const H = 400;
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d');

    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, isGoodbye ? '#1f1024' : '#061529');
    grad.addColorStop(1, isGoodbye ? '#381533' : '#0f2f57');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = isGoodbye ? '#f43f5e' : '#38bdf8';
    ctx.fillRect(0, 0, W, 8);

    await drawCircularAvatar(ctx, avatarBuffer, W / 2, 125, 68, title);

    ctx.textAlign = 'center';
    ctx.fillStyle = isGoodbye ? '#fda4af' : '#7dd3fc';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText(isGoodbye ? 'GOODBYE • MEMBER KELUAR' : 'WELCOME • MEMBER BARU', W / 2, 232);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText(String(title).slice(0, 34), W / 2, 280);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '22px sans-serif';
    ctx.fillText(String(subtitle).slice(0, 48), W / 2, 322);

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(`Total Anggota: ${memberCount}  •  Shiroko Group Guard`, W / 2, 362);

    return canvas.toBuffer('image/png');
}

/**
 * Kartu Level-Up
 */
async function renderLevelUpCard({ name = 'Sensei', newLevel = 2, role = 'Anggota', avatarBuffer = null }) {
    const W = 800;
    const H = 260;
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d');

    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#09152b');
    grad.addColorStop(1, '#123968');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    await drawCircularAvatar(ctx, avatarBuffer, 125, 130, 68, name);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText('LEVEL UP!', 230, 74);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 36px sans-serif';
    ctx.fillText(String(name).slice(0, 24), 230, 122);

    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText(`Naik ke Level ${newLevel}`, 230, 168);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '18px sans-serif';
    ctx.fillText(`Pangkat: ${role}`, 230, 204);

    return canvas.toBuffer('image/png');
}

/**
 * Carbon / CodeSnap macOS Window
 */
async function renderCarbonCode(code = 'console.log("Shiroko")', lang = 'code') {
    const rawLines = String(code || '').replace(/\t/g, '  ').split('\n').slice(0, 32);
    const lineHeight = 26;
    const W = 920;
    const H = Math.max(240, 130 + rawLines.length * lineHeight);
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d');

    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#0ea5e9');
    bg.addColorStop(1, '#4f46e5');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    roundRectPath(ctx, 36, 36, W - 72, H - 72, 18);
    ctx.fillStyle = '#0f172a';
    ctx.fill();

    // Window dots
    ['#ef4444', '#f59e0b', '#10b981'].forEach((c, idx) => {
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.arc(66 + idx * 22, 66, 7, 0, Math.PI * 2);
        ctx.fill();
    });

    ctx.fillStyle = '#64748b';
    ctx.font = 'bold 13px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(String(lang || 'snippet').toUpperCase(), W - 62, 70);

    ctx.textAlign = 'left';
    ctx.font = '18px monospace';
    rawLines.forEach((line, idx) => {
        const y = 112 + idx * lineHeight;
        ctx.fillStyle = '#475569';
        ctx.fillText(String(idx + 1).padStart(2, ' '), 56, y);
        ctx.fillStyle = '#e2e8f0';
        ctx.fillText(line.slice(0, 74), 96, y);
    });

    return canvas.toBuffer('image/png');
}

/**
 * iQC — iPhone Quote Card
 */
async function renderIqcCard(text = '', timeStr = '09:41') {
    const W = 820;
    const H = 320;
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d');

    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#0f172a');
    bg.addColorStop(1, '#1e293b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    roundRectPath(ctx, 40, 38, W - 80, H - 76, 26);
    ctx.fillStyle = '#090d16';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(`${timeStr}  •  iMessage Quote`, 74, 82);

    roundRectPath(ctx, 72, 104, W - 144, 140, 20);
    ctx.fillStyle = '#0a84ff';
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 24px sans-serif';
    const lines = wrapTextLines(ctx, text, W - 196, 4);
    lines.forEach((line, idx) => {
        ctx.fillText(line, 96, 148 + idx * 30);
    });

    return canvas.toBuffer('image/png');
}

/**
 * Fake Tweet (Parodi)
 */
async function renderFakeTweet({ name = 'Sensei', handle = 'sensei', text = '', avatarBuffer = null }) {
    const W = 860;
    const H = 360;
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#0f1419';
    ctx.fillRect(0, 0, W, H);

    await drawCircularAvatar(ctx, avatarBuffer, 92, 84, 38, name);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#e7e9ea';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText(String(name).slice(0, 26), 148, 78);

    ctx.fillStyle = '#71767b';
    ctx.font = '18px sans-serif';
    ctx.fillText(`@${String(handle).replace(/^@/, '').slice(0, 24)}`, 148, 106);

    ctx.fillStyle = '#e7e9ea';
    ctx.font = '26px sans-serif';
    const lines = wrapTextLines(ctx, text, W - 110, 5);
    lines.forEach((line, idx) => {
        ctx.fillText(line, 55, 168 + idx * 34);
    });

    ctx.fillStyle = '#71767b';
    ctx.font = '15px sans-serif';
    ctx.fillText('PARODI • Shiroko Canvas Generator', 55, H - 30);

    return canvas.toBuffer('image/png');
}

/**
 * Fake Chat Bubble (Parodi)
 */
async function renderFakeChat({ name = 'Sensei', text = '', avatarBuffer = null }) {
    const W = 820;
    const H = 260;
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#0b141a';
    ctx.fillRect(0, 0, W, H);

    await drawCircularAvatar(ctx, avatarBuffer, 76, 84, 36, name);

    roundRectPath(ctx, 130, 38, W - 170, 178, 20);
    ctx.fillStyle = '#202c33';
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#53bdeb';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText(String(name).slice(0, 26), 156, 74);

    ctx.fillStyle = '#e9edef';
    ctx.font = '24px sans-serif';
    const lines = wrapTextLines(ctx, text, W - 230, 4);
    lines.forEach((line, idx) => {
        ctx.fillText(line, 156, 114 + idx * 30);
    });

    ctx.fillStyle = '#8696a0';
    ctx.font = '13px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('PARODI', W - 56, H - 22);

    return canvas.toBuffer('image/png');
}

/**
 * Papan Ular Tangga Sederhana 10x10 (1..100)
 */
async function renderSnakesLaddersBoard(players = [], snakes = {}, ladders = {}) {
    const size = 640;
    const pad = 40;
    const cell = (size - pad * 2) / 10;
    const canvas = createCanvas(size, size);
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#0b132b';
    ctx.fillRect(0, 0, size, size);

    const cellCoord = (n) => {
        const idx = Math.max(1, Math.min(100, n)) - 1;
        const rowFromBottom = Math.floor(idx / 10);
        const colInRow = rowFromBottom % 2 === 0 ? idx % 10 : 9 - (idx % 10);
        const row = 9 - rowFromBottom;
        return {
            x: pad + colInRow * cell,
            y: pad + row * cell,
            cx: pad + colInRow * cell + cell / 2,
            cy: pad + row * cell + cell / 2
        };
    };

    for (let n = 1; n <= 100; n++) {
        const { x, y } = cellCoord(n);
        ctx.fillStyle = (Math.floor((n - 1) / 10) + (n - 1)) % 2 === 0 ? '#1c2541' : '#243255';
        ctx.fillRect(x, y, cell, cell);
        ctx.strokeStyle = '#3a506b';
        ctx.lineWidth = 1;
        ctx.strokeRect(x, y, cell, cell);

        ctx.fillStyle = '#94a3b8';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(String(n), x + 5, y + 15);
    }

    // Draw ladders (green)
    ctx.strokeStyle = '#22c55e';
    ctx.lineWidth = 4;
    for (const [from, to] of Object.entries(ladders)) {
        const a = cellCoord(Number(from));
        const b = cellCoord(Number(to));
        ctx.beginPath(); ctx.moveTo(a.cx, a.cy); ctx.lineTo(b.cx, b.cy); ctx.stroke();
    }

    // Draw snakes (red)
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 4;
    for (const [from, to] of Object.entries(snakes)) {
        const a = cellCoord(Number(from));
        const b = cellCoord(Number(to));
        ctx.beginPath(); ctx.moveTo(a.cx, a.cy); ctx.lineTo(b.cx, b.cy); ctx.stroke();
    }

    // Draw players
    const colors = ['#38bdf8', '#fbbf24', '#f472b6', '#4ade80'];
    players.forEach((p, idx) => {
        const pos = cellCoord(p.pos || 1);
        const ox = (idx % 2 === 0 ? -10 : 10);
        const oy = (idx < 2 ? -10 : 10);
        ctx.fillStyle = colors[idx % colors.length];
        ctx.beginPath();
        ctx.arc(pos.cx + ox, pos.cy + oy, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#0b132b';
        ctx.lineWidth = 2;
        ctx.stroke();
    });

    return canvas.toBuffer('image/png');
}

module.exports = {
    renderBlueArchiveLogo,
    renderProfileCard,
    renderWelcomeCard,
    renderLevelUpCard,
    renderCarbonCode,
    renderIqcCard,
    renderFakeTweet,
    renderFakeChat,
    renderSnakesLaddersBoard
};
