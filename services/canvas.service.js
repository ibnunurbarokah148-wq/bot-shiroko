// ==========================================
// CANVAS SERVICE — Visual Cards & Blue Archive Theme (@napi-rs/canvas)
// ==========================================
const path = require('path');
const fs = require('fs');
const sharp = require('sharp');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');

const IMPACT_PATH = path.join(__dirname, '..', 'impact.ttf');
if (fs.existsSync(IMPACT_PATH)) {
    try { GlobalFonts.registerFromPath(IMPACT_PATH, 'Impact'); } catch {}
}

const WELCOME_BG_PATH = path.join(__dirname, '..', 'assets', 'welcome-bg.jpg');
let cachedWelcomeBgImage = null;

async function getWelcomeBgImage() {
    if (cachedWelcomeBgImage) return cachedWelcomeBgImage;
    if (!fs.existsSync(WELCOME_BG_PATH)) return null;
    try {
        cachedWelcomeBgImage = await loadImage(fs.readFileSync(WELCOME_BG_PATH));
        return cachedWelcomeBgImage;
    } catch {
        return null;
    }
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

async function drawCircularAvatar(ctx, avatarBuffer, cx, cy, radius, fallbackLabel = 'S', ringColor = '#38bdf8') {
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

    ctx.strokeStyle = ringColor;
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
 * Kartu Welcome / Goodbye Grup (Shiroko Autumn Artwork + Left Frosted Glass Box)
 */
async function renderWelcomeCard({ title = 'Grup WhatsApp', subtitle = 'Selamat datang!', userName = '', memberCount = 1, avatarBuffer = null, isGoodbye = false }) {
    const W = 1200;
    const H = 600;
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d');

    const accentHex = isGoodbye ? '#fb7185' : '#38bdf8';
    const accentLight = isGoodbye ? '#fda4af' : '#7dd3fc';

    const bgImg = await getWelcomeBgImage();
    if (bgImg) {
        // 1. Full-bleed cover backdrop for natural cityscape hues on left edge
        const coverScale = Math.max(W / bgImg.width, H / bgImg.height);
        const coverW = bgImg.width * coverScale;
        const coverH = bgImg.height * coverScale;
        ctx.drawImage(bgImg, (W - coverW) / 2, (H - coverH) / 2, coverW, coverH);
        ctx.fillStyle = isGoodbye ? 'rgba(30, 10, 22, 0.28)' : 'rgba(8, 18, 36, 0.22)';
        ctx.fillRect(0, 0, W, H);

        // 2. Crisp right-aligned full-height artwork with smooth left edge fade
        const artW = Math.round(bgImg.width * (H / bgImg.height));
        const artH = H;
        const artCanvas = createCanvas(artW, artH);
        const artCtx = artCanvas.getContext('2d');
        artCtx.drawImage(bgImg, 0, 0, artW, artH);
        artCtx.globalCompositeOperation = 'destination-in';
        const solidFade = artCtx.createLinearGradient(0, 0, artW, 0);
        solidFade.addColorStop(0, 'rgba(0, 0, 0, 0)');
        solidFade.addColorStop(120 / artW, 'rgba(0, 0, 0, 1)');
        solidFade.addColorStop(1, 'rgba(0, 0, 0, 1)');
        artCtx.fillStyle = solidFade;
        artCtx.fillRect(0, 0, artW, artH);

        ctx.drawImage(artCanvas, W - artW, 0);

        // 3. Gentle left-to-right contrast scrim
        const scrim = ctx.createLinearGradient(0, 0, 560, 0);
        scrim.addColorStop(0, 'rgba(8, 15, 30, 0.34)');
        scrim.addColorStop(1, 'rgba(8, 15, 30, 0)');
        ctx.fillStyle = scrim;
        ctx.fillRect(0, 0, 560, H);
    } else {
        const grad = ctx.createLinearGradient(0, 0, W, H);
        grad.addColorStop(0, isGoodbye ? '#1f1024' : '#061529');
        grad.addColorStop(1, isGoodbye ? '#381533' : '#0f2f57');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);
    }

    // Left Frosted Translucent Glass Box
    const cardX = 36;
    const cardY = 38;
    const cardW = 470;
    const cardH = 524;
    const cardR = 28;
    const cx = cardX + cardW / 2;

    // Extract & blur region behind glass card using sharp
    const bgSnapshot = canvas.toBuffer('image/png');
    let blurredCardImg = null;
    try {
        const blurredBuf = await sharp(bgSnapshot)
            .extract({ left: cardX, top: cardY, width: cardW, height: cardH })
            .blur(14)
            .png()
            .toBuffer();
        blurredCardImg = await loadImage(blurredBuf);
    } catch {}

    // Subtle drop shadow behind rounded glass box
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.42)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 10;
    roundRectPath(ctx, cardX, cardY, cardW, cardH, cardR);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.fill();
    ctx.restore();

    // Clip to glass card bounds
    ctx.save();
    roundRectPath(ctx, cardX, cardY, cardW, cardH, cardR);
    ctx.clip();

    if (blurredCardImg) {
        ctx.drawImage(blurredCardImg, cardX, cardY, cardW, cardH);
    }

    // Translucent glass tint
    ctx.fillStyle = isGoodbye ? 'rgba(34, 12, 26, 0.54)' : 'rgba(8, 20, 40, 0.50)';
    ctx.fillRect(cardX, cardY, cardW, cardH);

    // Subtle vertical glass sheen
    const sheen = ctx.createLinearGradient(0, cardY, 0, cardY + cardH);
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
    sheen.addColorStop(1, 'rgba(255, 255, 255, 0.03)');
    ctx.fillStyle = sheen;
    ctx.fillRect(cardX, cardY, cardW, cardH);

    // Top accent glow bar inside card
    ctx.fillStyle = accentHex;
    ctx.fillRect(cardX, cardY, cardW, 5);
    ctx.restore();

    // Crisp glass border
    ctx.save();
    roundRectPath(ctx, cardX, cardY, cardW, cardH, cardR);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.restore();

    // Top pill badge
    const pillLabel = isGoodbye ? 'GOODBYE' : 'WELCOME';
    const pillW = 148;
    const pillH = 32;
    const pillX = cx - pillW / 2;
    const pillY = 60;
    ctx.save();
    roundRectPath(ctx, pillX, pillY, pillW, pillH, 16);
    ctx.fillStyle = isGoodbye ? 'rgba(251, 113, 133, 0.18)' : 'rgba(56, 189, 248, 0.18)';
    ctx.fill();
    ctx.strokeStyle = isGoodbye ? 'rgba(253, 164, 175, 0.55)' : 'rgba(125, 211, 252, 0.55)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = accentHex;
    ctx.beginPath();
    ctx.arc(pillX + 24, pillY + pillH / 2, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = accentLight;
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pillLabel, cx + 8, pillY + pillH / 2 + 1);
    ctx.restore();

    // Avatar with subtle outer halo + themed ring
    const avatarCy = 186;
    const avatarR = 66;
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, avatarCy, avatarR + 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    await drawCircularAvatar(ctx, avatarBuffer, cx, avatarCy, avatarR, userName || title, accentHex);

    // Main heading
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 40px sans-serif';
    ctx.fillText(isGoodbye ? 'GOODBYE' : 'WELCOME', cx, 296);
    ctx.restore();

    // Target user / primary display name (auto-shrink 30px -> 20px)
    const displayName = String(userName || title || 'Sensei').trim();
    const maxNameWidth = cardW - 56;
    let nameSize = 30;
    while (nameSize > 20) {
        ctx.font = `bold ${nameSize}px sans-serif`;
        if (ctx.measureText(displayName).width <= maxNameWidth) break;
        nameSize -= 2;
    }
    let shownName = displayName;
    ctx.font = `bold ${nameSize}px sans-serif`;
    if (ctx.measureText(shownName).width > maxNameWidth) {
        while (shownName.length > 3 && ctx.measureText(`${shownName}…`).width > maxNameWidth) {
            shownName = shownName.slice(0, -1);
        }
        shownName = `${shownName}…`;
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = accentLight;
    ctx.fillText(shownName, cx, 342);

    // Group name & greeting lines
    const hasExplicitUser = Boolean(String(userName || '').trim());
    if (hasExplicitUser) {
        let groupTitle = String(title || 'Grup WhatsApp').trim();
        ctx.font = 'bold 20px sans-serif';
        if (ctx.measureText(groupTitle).width > cardW - 64) {
            while (groupTitle.length > 3 && ctx.measureText(`${groupTitle}…`).width > cardW - 64) {
                groupTitle = groupTitle.slice(0, -1);
            }
            groupTitle = `${groupTitle}…`;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillText(groupTitle, cx, 382);

        ctx.fillStyle = '#e2e8f0';
        ctx.font = '18px sans-serif';
        const subLines = wrapTextLines(ctx, subtitle, 400, 2);
        subLines.forEach((line, idx) => {
            ctx.fillText(line, cx, 414 + idx * 25);
        });
    } else {
        ctx.fillStyle = '#e2e8f0';
        ctx.font = '20px sans-serif';
        const subLines = wrapTextLines(ctx, subtitle, 400, 2);
        subLines.forEach((line, idx) => {
            ctx.fillText(line, cx, 392 + idx * 28);
        });
    }

    // Bottom divider & footer
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cardX + 36, 492);
    ctx.lineTo(cardX + cardW - 36, 492);
    ctx.stroke();

    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 15px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`Total Anggota: ${memberCount}  •  Shiroko Bot`, cx, 526);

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

async function renderMusicCard({ title = 'Unknown Track', artist = 'Unknown Artist', album = 'Shiroko Player', coverBuffer = null, duration = '03:45', elapsed = '01:28' } = {}) {
    const width = 900;
    const height = 340;
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');

    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, '#0f172a');
    grad.addColorStop(0.55, '#1e293b');
    grad.addColorStop(1, '#0c4a6e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Cover art square
    ctx.save();
    roundRectPath(ctx, 36, 36, 268, 268, 22);
    ctx.clip();
    if (Buffer.isBuffer(coverBuffer) && coverBuffer.length > 0) {
        try {
            const img = await loadImage(coverBuffer);
            const scale = Math.max(268 / img.width, 268 / img.height);
            ctx.drawImage(img, 36 + (268 - img.width * scale) / 2, 36 + (268 - img.height * scale) / 2, img.width * scale, img.height * scale);
        } catch {
            ctx.fillStyle = '#38bdf8';
            ctx.fillRect(36, 36, 268, 268);
        }
    } else {
        const coverGrad = ctx.createLinearGradient(36, 36, 304, 304);
        coverGrad.addColorStop(0, '#38bdf8');
        coverGrad.addColorStop(1, '#6366f1');
        ctx.fillStyle = coverGrad;
        ctx.fillRect(36, 36, 268, 268);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 84px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('🎵', 170, 170);
    }
    ctx.restore();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText('NOW PLAYING • SHIROKO HI-FI', 340, 74);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText(String(title).slice(0, 26), 340, 126);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '24px sans-serif';
    ctx.fillText(String(artist).slice(0, 32), 340, 166);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '18px sans-serif';
    ctx.fillText(String(album).slice(0, 38), 340, 200);

    // Progress bar
    const barX = 340;
    const barY = 246;
    const barW = 510;
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    roundRectPath(ctx, barX, barY, barW, 10, 5);
    ctx.fill();

    ctx.fillStyle = '#38bdf8';
    roundRectPath(ctx, barX, barY, Math.round(barW * 0.42), 10, 5);
    ctx.fill();

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '16px sans-serif';
    ctx.fillText(String(elapsed), barX, 282);
    ctx.textAlign = 'right';
    ctx.fillText(String(duration), barX + barW, 282);

    return canvas.toBuffer('image/png');
}

async function renderShipCard({ name1 = 'User 1', name2 = 'User 2', avatar1 = null, avatar2 = null, percent = 75, verdict = '' } = {}) {
    const width = 900;
    const height = 420;
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');

    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, '#3b0764');
    grad.addColorStop(0.5, '#831843');
    grad.addColorStop(1, '#1e1b4b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    roundRectPath(ctx, 28, 28, width - 56, height - 56, 28);
    ctx.fill();

    await drawCircularAvatar(ctx, avatar1, 185, 195, 86, name1.slice(0, 1).toUpperCase(), '#f472b6');
    await drawCircularAvatar(ctx, avatar2, 715, 195, 86, name2.slice(0, 1).toUpperCase(), '#38bdf8');

    ctx.textAlign = 'center';
    ctx.fillStyle = '#fbcfe8';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText('COMPATIBILITY METER', 450, 74);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 64px sans-serif';
    ctx.fillText(`${percent}%`, 450, 200);

    const status = verdict || (percent >= 85 ? 'Jodoh Banget! 💖' : percent >= 60 ? 'Cocok & Serasi ✨' : percent >= 35 ? 'Lumayan Nyambung 🙂' : 'Teman Aja Dulu 😅');
    ctx.fillStyle = '#f9a8d4';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText(status, 450, 245);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText(String(name1).slice(0, 18), 185, 326);
    ctx.fillText(String(name2).slice(0, 18), 715, 326);

    return canvas.toBuffer('image/png');
}

async function renderOverlayEffect({ imageBuffer, effect = 'wanted' } = {}) {
    if (!Buffer.isBuffer(imageBuffer) || !imageBuffer.length) throw new Error('Gambar tidak valid.');
    const mode = String(effect || 'wanted').toLowerCase();
    const img = await loadImage(imageBuffer);

    if (mode === 'wanted') {
        const width = 620;
        const height = 820;
        const canvas = createCanvas(width, height);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#e7d3ad';
        ctx.fillRect(0, 0, width, height);
        ctx.strokeStyle = '#5b3a1a';
        ctx.lineWidth = 10;
        ctx.strokeRect(20, 20, width - 40, height - 40);

        ctx.fillStyle = '#3b220d';
        ctx.textAlign = 'center';
        ctx.font = 'bold 74px serif';
        ctx.fillText('WANTED', width / 2, 112);
        ctx.font = 'bold 26px serif';
        ctx.fillText('DEAD OR ALIVE', width / 2, 152);

        const boxX = 75, boxY = 180, boxW = 470, boxH = 440;
        ctx.save();
        ctx.beginPath();
        ctx.rect(boxX, boxY, boxW, boxH);
        ctx.clip();
        const scale = Math.max(boxW / img.width, boxH / img.height);
        ctx.drawImage(img, boxX + (boxW - img.width * scale) / 2, boxY + (boxH - img.height * scale) / 2, img.width * scale, img.height * scale);
        ctx.fillStyle = 'rgba(112, 66, 20, 0.25)';
        ctx.fillRect(boxX, boxY, boxW, boxH);
        ctx.restore();
        ctx.strokeRect(boxX, boxY, boxW, boxH);

        ctx.fillStyle = '#3b220d';
        ctx.font = 'bold 34px serif';
        ctx.fillText('ABYDOS BOUNTY', width / 2, 685);
        ctx.font = 'bold 42px serif';
        ctx.fillText('$ 500,000,000', width / 2, 745);
        return canvas.toBuffer('image/png');
    }

    const size = 640;
    const canvas = createCanvas(size, size);
    const ctx = canvas.getContext('2d');
    const scale = Math.max(size / img.width, size / img.height);
    ctx.drawImage(img, (size - img.width * scale) / 2, (size - img.height * scale) / 2, img.width * scale, img.height * scale);

    if (mode === 'wasted') {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
        ctx.fillRect(0, 0, size, size);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
        ctx.fillRect(0, size / 2 - 68, size, 136);
        ctx.fillStyle = '#ef4444';
        ctx.font = 'bold 84px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('WASTED', size / 2, size / 2);
        return canvas.toBuffer('image/png');
    }

    // triggered
    ctx.fillStyle = 'rgba(220, 38, 38, 0.28)';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(0, size - 108, size, 108);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 64px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TRIGGERED', size / 2, size - 54);
    return canvas.toBuffer('image/png');
}

async function renderFakeNotifWa({ name = 'Shiroko', message = 'Halo Sensei!', time = 'Sekarang', avatarBuffer = null } = {}) {
    const width = 920;
    const height = 220;
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = '#1e293b';
    roundRectPath(ctx, 24, 24, width - 48, height - 48, 28);
    ctx.fill();

    await drawCircularAvatar(ctx, avatarBuffer, 96, 110, 44, name.slice(0, 1).toUpperCase(), '#22c55e');

    ctx.textAlign = 'left';
    ctx.fillStyle = '#22c55e';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText('WhatsApp', 164, 66);

    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'right';
    ctx.fillText(String(time).slice(0, 20), width - 56, 66);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText(String(name).slice(0, 28), 164, 106);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '22px sans-serif';
    ctx.fillText(String(message).slice(0, 56), 164, 148);

    return canvas.toBuffer('image/png');
}

async function renderCertificate({ title = 'SERTIFIKAT PENGHARGAAN', recipient = 'Sensei', reason = 'Atas dedikasi dan kontribusi luar biasa.', dateText = '' } = {}) {
    const width = 1000;
    const height = 680;
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#fffdf7';
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 14;
    ctx.strokeRect(24, 24, width - 48, height - 48);

    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 4;
    ctx.strokeRect(42, 42, width - 84, height - 84);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#0369a1';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText('ABYDOS ACADEMY • OFFICIAL CERTIFICATE', width / 2, 112);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 46px serif';
    ctx.fillText(String(title).toUpperCase().slice(0, 32), width / 2, 178);

    ctx.fillStyle = '#475569';
    ctx.font = '22px sans-serif';
    ctx.fillText('Diberikan dengan hormat kepada:', width / 2, 245);

    ctx.fillStyle = '#0284c7';
    ctx.font = 'bold 54px serif';
    ctx.fillText(String(recipient).slice(0, 26), width / 2, 326);

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(220, 352);
    ctx.lineTo(780, 352);
    ctx.stroke();

    ctx.fillStyle = '#334155';
    ctx.font = '24px sans-serif';
    const lines = wrapTextLines(ctx, reason, 720, 3);
    lines.forEach((line, idx) => {
        ctx.fillText(line, width / 2, 412 + idx * 34);
    });

    const dateLabel = dateText || new Date().toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'long' });
    ctx.fillStyle = '#64748b';
    ctx.font = '18px sans-serif';
    ctx.fillText(`Diterbitkan: ${dateLabel}`, 240, 585);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText('Sunaookami Shiroko', 760, 585);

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
    renderSnakesLaddersBoard,
    renderMusicCard,
    renderShipCard,
    renderOverlayEffect,
    renderFakeNotifWa,
    renderCertificate
};
