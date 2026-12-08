// ==========================================
// COMMAND: GROUP MANAGEMENT, MODERATION, POLL, ABSEN & STICKER CMD
// ==========================================
const axios = require('axios');
const cheerio = require('cheerio');
const groupService = require('../services/group.service');
const { dbStickerCommands } = require('../config/db');
const { handleUserError } = require('../utils/error-handler');
const AIProvider = require('../services/ai/AIProvider');

const BMKG_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
    'Accept': 'application/json, text/plain, */*',
    'Referer': 'https://www.bmkg.go.id/'
};

async function fetchGempaData() {
    try {
        const { data } = await axios.get('https://data.bmkg.go.id/DataMKG/TEWS/autogempa.json', {
            headers: BMKG_HEADERS,
            timeout: 15000
        });
        if (data?.Infogempa?.gempa) return data.Infogempa.gempa;
    } catch {}

    const { data: xml } = await axios.get('https://data.bmkg.go.id/DataMKG/TEWS/autogempa.xml', {
        headers: BMKG_HEADERS,
        timeout: 15000
    });
    const $ = cheerio.load(xml, { xmlMode: true });
    const node = $('Infogempa gempa').first();
    if (!node.length) return null;
    return {
        Tanggal: node.find('Tanggal').text(),
        Jam: node.find('Jam').text(),
        Magnitude: node.find('Magnitude').text(),
        Kedalaman: node.find('Kedalaman').text(),
        Lintang: node.find('Lintang').text(),
        Bujur: node.find('Bujur').text(),
        Wilayah: node.find('Wilayah').text(),
        Potensi: node.find('Potensi').text(),
        Dirasakan: node.find('Dirasakan').text(),
        Shakemap: node.find('Shakemap').text()
    };
}

function getStickerSha256(stickerNode) {
    const raw = stickerNode?.fileSha256;
    if (!raw) return null;
    return Buffer.isBuffer(raw) ? raw.toString('base64') : Buffer.from(raw).toString('base64');
}

async function resolveMentionOrReplyTarget(ctx) {
    const { sock, from, mentionedJid, quotedParticipant } = ctx;
    if (mentionedJid?.length) return mentionedJid[0];
    if (!quotedParticipant) return null;
    const metadata = await groupService.getMetadata(sock, from).catch(() => ({ participants: [] }));
    return metadata.participants?.find(p => [p.id, p.jid, p.lid, p.phoneNumber].includes(quotedParticipant))?.id || quotedParticipant;
}

async function handle(ctx) {
    const { sock, from, senderId, isGroup, isOwner, textClean, textLower, reply, msg, isQuoted, quotedMsg, quotedType } = ctx;

    // ==========================================
    // GEMPA BMKG (Bisa di Grup & Japri)
    // ==========================================
    if ([',gempa', ',bmkg', ',infogempa', ',gempabumi'].includes(textLower)) {
        await reply('Nn... Mengambil data gempa bumi terkini dari BMKG... ⏳');
        try {
            const g = await fetchGempaData();
            if (!g) { await reply('Nn... Gagal mengambil data gempa terkini dari BMKG.'); return true; }

            let teks = `🚨 *INFO GEMPA BUMI TERKINI (BMKG)*\n\n`;
            teks += `📅 *Tanggal:* ${g.Tanggal}\n`;
            teks += `⏰ *Waktu:* ${g.Jam}\n`;
            teks += `💥 *Magnitudo:* *${g.Magnitude}*\n`;
            teks += `📏 *Kedalaman:* ${g.Kedalaman}\n`;
            if (g.Lintang && g.Bujur) teks += `🧭 *Koordinat:* ${g.Lintang}, ${g.Bujur}\n`;
            teks += `📍 *Lokasi:* ${g.Wilayah}\n`;
            teks += `🌊 *Potensi:* ${g.Potensi}\n`;
            if (g.Dirasakan) teks += `👥 *Dirasakan:* ${g.Dirasakan}\n`;
            teks += `\n_Sumber resmi BMKG RI (data.bmkg.go.id)_`;

            if (g.Shakemap) {
                try {
                    const mapUrl = `https://data.bmkg.go.id/DataMKG/TEWS/${g.Shakemap}`;
                    const { data: imgBuffer } = await axios.get(mapUrl, {
                        headers: BMKG_HEADERS,
                        responseType: 'arraybuffer',
                        timeout: 20000
                    });
                    await sock.sendMessage(from, { image: Buffer.from(imgBuffer), caption: teks }, { quoted: msg });
                } catch {
                    await reply(teks);
                }
            } else {
                await reply(teks);
            }
        } catch (error) {
            console.error('[GEMPA] Error:', error.message);
            await reply('Nn... Server BMKG sedang sibuk atau tidak dapat dijangkau.');
        }
        return true;
    }

    // ==========================================
    // STICKER COMMAND SHORTCUT (Owner / Global)
    // ==========================================
    if (textLower.startsWith(',addcmdsticker')) {
        if (!isOwner) { await reply('❌ Perintah ini khusus Owner.'); return true; }
        if (!isQuoted || quotedType !== 'stickerMessage') {
            await reply('📌 Reply sebuah stiker dengan caption *,addcmdsticker <perintah>* (contoh: *,addcmdsticker ,menu*).');
            return true;
        }
        const cmdTarget = textClean.split(/\s+/).slice(1).join(' ').trim();
        if (!cmdTarget.startsWith(',')) {
            await reply('Format perintah harus diawali koma, contoh: *,addcmdsticker ,ping*');
            return true;
        }
        const sha = getStickerSha256(quotedMsg?.stickerMessage);
        if (!sha) { await reply('❌ Gagal membaca hash stiker.'); return true; }
        dbStickerCommands[sha] = { command: cmdTarget, addedBy: senderId, at: Date.now() };
        await reply(`✅ Stiker berhasil didaftarkan untuk menjalankan perintah *${cmdTarget}*.`);
        return true;
    }

    if (textLower === ',delcmdsticker') {
        if (!isOwner) { await reply('❌ Perintah ini khusus Owner.'); return true; }
        if (!isQuoted || quotedType !== 'stickerMessage') {
            await reply('📌 Reply stiker yang ingin dihapus shortcut-nya dengan *,delcmdsticker*.');
            return true;
        }
        const sha = getStickerSha256(quotedMsg?.stickerMessage);
        if (!sha || !dbStickerCommands[sha]) { await reply('Nn... Stiker tersebut tidak terdaftar.'); return true; }
        delete dbStickerCommands[sha];
        await reply('✅ Shortcut sticker command dihapus.');
        return true;
    }

    // ==========================================
    // UJI COBA BANNER WELCOME / GOODBYE (Bisa di Japri & Grup)
    // ==========================================
    const firstWord = textLower.split(/\s+/)[0];
    const testWelcomeCmds = [',testwelcome', ',teswelcome', ',previewwelcome'];
    const testGoodbyeCmds = [',testgoodbye', ',tesgoodbye', ',testbye', ',tesbye', ',previewgoodbye'];
    if ([...testWelcomeCmds, ...testGoodbyeCmds].includes(firstWord)) {
        const isGoodbye = testGoodbyeCmds.includes(firstWord);
        const rawArg = textClean.slice(firstWord.length).trim();
        const parts = rawArg ? rawArg.split('|').map(s => s.trim()).filter(Boolean) : [];

        const metadata = isGroup
            ? await groupService.getMetadata(sock, from).catch(() => ({ subject: 'Grup WhatsApp', participants: [] }))
            : null;

        const targetJid = ctx.mentionedJid?.[0] || ctx.quotedParticipant || senderId;
        const fallbackName = msg.pushName || senderId.split('@')[0];
        const userName = parts[0] || (ctx.mentionedJid?.[0] || ctx.quotedParticipant ? `@${targetJid.split('@')[0]}` : fallbackName);
        const groupTitle = parts[1] || (isGroup ? (metadata?.subject || 'Grup WhatsApp') : 'Abydos High School');
        const defaultSubtitle = isGoodbye ? 'Terima kasih sudah bergabung!' : 'Selamat datang di grup!';
        const subtitle = parts[2] || defaultSubtitle;
        const memberCount = isGroup ? (metadata?.participants?.length || 1) : 128;

        let avatarBuffer = null;
        try {
            const avatarUrl = await sock.profilePictureUrl(targetJid, 'image').catch(() => null);
            if (avatarUrl) {
                const resp = await axios.get(avatarUrl, { responseType: 'arraybuffer', timeout: 8000 });
                avatarBuffer = Buffer.from(resp.data);
            }
        } catch {}

        try {
            const canvasService = require('../services/canvas.service');
            const cardBuffer = await canvasService.renderWelcomeCard({
                title: groupTitle,
                userName,
                subtitle,
                memberCount,
                avatarBuffer,
                isGoodbye
            });

            const statusLabel = isGoodbye ? 'GOODBYE BANNER PREVIEW' : 'WELCOME BANNER PREVIEW';
            const bodyPreview = isGoodbye
                ? `${userName} telah meninggalkan *${groupTitle}*.`
                : `Selamat datang ${userName} di *${groupTitle}*!`;
            await sock.sendMessage(from, {
                image: cardBuffer,
                caption: `🖼️ *[ ${statusLabel} ]*\n${bodyPreview}\n\n_Tips: ${firstWord} Nama | Nama Grup | Pesan_`
            }, { quoted: msg });
        } catch (err) {
            await reply(handleUserError('TEST WELCOME/GOODBYE', err, '❌ Gagal merender preview banner. Silakan coba lagi nanti.'));
        }
        return true;
    }

    if (!isGroup) return false;
    const adminOnly = async () => !isOwner && !(await groupService.isAdmin(sock, from, senderId).catch(() => false));

    // ==========================================
    // WARN & MODERASI DASAR
    // ==========================================
    if ([',warn', ',warnings', ',unwarn', ',resetwarn', ',setwarnlimit', ',autokickwarn'].some(p => textLower === p || textLower.startsWith(p + ' '))) {
        if (await adminOnly()) { await reply('Nn... Perintah ini hanya untuk admin grup.'); return true; }
        const settings = groupService.getSettings(from);
        if (textLower.startsWith(',setwarnlimit')) {
            const value = Number(textClean.split(/\s+/)[1]);
            if (!Number.isInteger(value) || value < 1 || value > 20) { await reply('Format: ,setwarnlimit [1-20]'); return true; }
            await groupService.saveSettings(from, { warnLimit: value });
            await reply(`Nn... Batas warning grup diatur menjadi *${value}*.`); return true;
        }
        if (textLower.startsWith(',autokickwarn')) {
            const value = textLower.split(/\s+/)[1];
            if (!['on', 'off'].includes(value)) { await reply(`Status autokick warning: *${settings.autokickWarn ? 'ON' : 'OFF'}*`); return true; }
            await groupService.saveSettings(from, { autokickWarn: value === 'on' });
            await reply(`Nn... Autokick warning sekarang *${value.toUpperCase()}*.`); return true;
        }
        const target = await resolveMentionOrReplyTarget(ctx);
        if (!target) { await reply('Nn... Mention atau reply pesan user yang dituju.'); return true; }
        if (target === senderId || target === sock.user?.id || (await groupService.isAdmin(sock, from, target).catch(() => false))) {
            await reply('Nn... Target tidak valid atau merupakan admin grup.'); return true;
        }
        const current = groupService.getWarning(from, target);
        if (textLower.startsWith(',warnings')) {
            await sock.sendMessage(from, { text: `@${target.split('@')[0]} memiliki *${current.count}* warning.`, mentions: [target] }, { quoted: msg });
            return true;
        }
        if (textLower.startsWith(',unwarn')) {
            const next = groupService.removeWarning(from, target);
            await sock.sendMessage(from, { text: `Nn... Satu warning @${target.split('@')[0]} dihapus. Sisa: *${next.count}*`, mentions: [target] }, { quoted: msg });
            return true;
        }
        if (textLower.startsWith(',resetwarn')) {
            groupService.resetWarnings(from, target);
            await sock.sendMessage(from, { text: `Nn... Semua warning @${target.split('@')[0]} dihapus.`, mentions: [target] }, { quoted: msg });
            return true;
        }
        const reason = textClean.replace(/^,warn\s*/i, '').replace(/^@\S+\s*/, '').trim() || 'Tidak ada alasan';
        const warning = groupService.addWarning(from, target, reason, senderId);
        const limit = settings.warnLimit || 3;
        let action = `Warning *${warning.count}/${limit}* untuk @${target.split('@')[0]}: ${reason}`;
        if (warning.count >= limit && settings.autokickWarn && await groupService.isBotAdmin(sock, from).catch(() => false)) {
            await sock.groupParticipantsUpdate(from, [target], 'remove').catch(() => {});
            action += '\nBatas warning tercapai. User dikeluarkan otomatis.';
            groupService.resetWarnings(from, target);
        }
        await sock.sendMessage(from, { text: action, mentions: [target] }, { quoted: msg });
        return true;
    }

    // ==========================================
    // ANTISPAM, ANTILINK, ANTIJUDOL
    // ==========================================
    if (textLower === ',antispam' || textLower.startsWith(',antispam ')) {
        if (await adminOnly()) { await reply('Nn... Perintah ini hanya untuk admin grup.'); return true; }
        const args = textClean.split(/\s+/).slice(1);
        const settings = groupService.getSettings(from);
        if (!args.length || args[0] === 'status') { await reply(`Status antispam: *${settings.spamEnabled ? 'ON' : 'OFF'}*\nBatas: *${settings.spamLimit} pesan/${settings.spamWindowSeconds} detik*\nAksi: *${settings.spamAction}*`); return true; }
        if (['on', 'off'].includes(args[0])) await groupService.saveSettings(from, { spamEnabled: args[0] === 'on' });
        else if (args[0] === 'limit' && Number.isInteger(Number(args[1])) && Number(args[1]) >= 3 && Number(args[1]) <= 30) await groupService.saveSettings(from, { spamLimit: Number(args[1]) });
        else if (args[0] === 'window' && Number.isInteger(Number(args[1])) && Number(args[1]) >= 3 && Number(args[1]) <= 60) await groupService.saveSettings(from, { spamWindowSeconds: Number(args[1]) });
        else if (args[0] === 'action' && ['delete', 'warn', 'kick'].includes(args[1])) await groupService.saveSettings(from, { spamAction: args[1] });
        else { await reply('Format: ,antispam on/off/status, ,antispam limit 5, ,antispam window 10, ,antispam action delete/warn/kick'); return true; }
        await reply('Nn... Konfigurasi antispam grup diperbarui.'); return true;
    }

    if (textLower === ',antilink whitelist' || textLower.startsWith(',antilink whitelist ')) {
        if (await adminOnly()) { await reply('Nn... Perintah ini hanya untuk admin grup.'); return true; }
        const args = textClean.split(/\s+/).slice(2);
        const settings = groupService.getSettings(from);
        const whitelist = [...(settings.linkWhitelist || [])];
        if (!args.length || args[0] === 'list') { await reply(whitelist.length ? `Whitelist link:\n${whitelist.map(domain => `- ${domain}`).join('\n')}` : 'Nn... Whitelist link masih kosong.'); return true; }
        const domain = args[1]?.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
        if (!domain || !domain.includes('.')) { await reply('Format: ,antilink whitelist add/del domain.com'); return true; }
        if (args[0] === 'add' && !whitelist.includes(domain)) whitelist.push(domain);
        else if (args[0] === 'del') { const index = whitelist.indexOf(domain); if (index >= 0) whitelist.splice(index, 1); }
        else { await reply('Format: ,antilink whitelist add/del domain.com'); return true; }
        await groupService.saveSettings(from, { linkWhitelist: whitelist }); await reply('Nn... Whitelist link diperbarui.'); return true;
    }

    if (textLower === ',antilink' || textLower.startsWith(',antilink ')) {
        if (await adminOnly()) { await reply('Nn... Perintah ini hanya untuk admin grup.'); return true; }
        const value = textLower.split(/\s+/)[1];
        if (value === 'status' || !value) { await reply(`Status antilink: *${groupService.getSettings(from).antilink ? 'ON' : 'OFF'}*\nWhitelist: *${(groupService.getSettings(from).linkWhitelist || []).length} domain*`); return true; }
        if (!['on', 'off'].includes(value)) { await reply('Format: ,antilink on/off/status'); return true; }
        try { await groupService.saveSettings(from, { antilink: value === 'on' }, sock); }
        catch (error) { if (error.message === 'BOT_NOT_ADMIN') { await reply('Nn... Bot harus menjadi admin sebelum antilink diaktifkan.'); return true; } throw error; }
        await reply(`Nn... Antilink grup sekarang *${value.toUpperCase()}*.`);
        return true;
    }

    if ([',antijudol', ',antijudi', ',antislot'].some(p => textLower === p || textLower.startsWith(p + ' '))) {
        if (await adminOnly()) { await reply('Nn... Perintah ini hanya untuk admin grup.'); return true; }
        const value = textLower.split(/\s+/)[1];
        const settings = groupService.getSettings(from);
        if (value === 'status' || !value) {
            await reply(`Status antijudol: *${settings.antijudol ? 'ON' : 'OFF'}*\n(Blokir pesan promosi slot, judi online, dan link phishing)`);
            return true;
        }
        if (!['on', 'off', 'kick', 'remove', 'delete'].includes(value)) {
            await reply('Format: ,antijudol on/off/kick/remove/status');
            return true;
        }
        try {
            const patch = { antijudol: value !== 'off' };
            if (value === 'kick') patch.autokickWarn = true;
            await groupService.saveSettings(from, patch, sock);
        } catch (error) {
            if (error.message === 'BOT_NOT_ADMIN') { await reply('Nn... Bot harus menjadi admin grup terlebih dahulu.'); return true; }
            throw error;
        }
        await reply(`Nn... Proteksi antijudol & anti-phising grup sekarang *${value === 'off' ? 'OFF' : 'ON'}*${value === 'kick' ? ' (Mode Kick Aktif)' : ''}.`);
        return true;
    }

    // ==========================================
    // PROTEKSI TAMBAHAN: ANTITOXIC, ANTISTICKER, ANTIVIEWONCE, ANTITAGSW, ANTIVIRTEX, SLOWMODE, MUTE
    // ==========================================
    if (textLower === ',listtoxic') {
        const words = groupService.getSettings(from).toxicWords || [];
        await reply(words.length ? `🤬 *Daftar Kata Toxic Grup (${words.length}):*\n${words.join(', ')}` : 'Nn... Menggunakan wordlist default bawaan (belum ada kata custom).');
        return true;
    }
    if (textLower.startsWith(',addtoxic ') || textLower.startsWith(',deltoxic ')) {
        if (await adminOnly()) { await reply('Nn... Perintah ini hanya untuk admin grup.'); return true; }
        const isAdd = textLower.startsWith(',addtoxic ');
        const word = textClean.split(/\s+/).slice(1).join(' ').trim().toLowerCase();
        if (!word) { await reply(`Format: ${isAdd ? ',addtoxic' : ',deltoxic'} <kata>`); return true; }
        const settings = groupService.getSettings(from);
        const list = [...(settings.toxicWords || [])];
        if (isAdd) {
            if (!list.includes(word)) list.push(word);
            await groupService.saveSettings(from, { toxicWords: list });
            await reply(`✅ Kata *"${word}"* ditambahkan ke daftar toxic grup.`);
        } else {
            const next = list.filter(w => w !== word);
            await groupService.saveSettings(from, { toxicWords: next });
            await reply(`✅ Kata *"${word}"* dihapus dari daftar toxic grup.`);
        }
        return true;
    }

    if (textLower === ',spyrvo' || textLower.startsWith(',spyrvo ')) {
        if (!isOwner) { await reply('Nn... Perintah *,spyrvo* khusus untuk Owner bot.'); return true; }
        const arg = textLower.split(/\s+/)[1];
        const current = Boolean(groupService.getSettings(from).spyrvo);
        if (!arg || arg === 'status') {
            await reply(
                `🕵️ Status *Spy RVO* grup ini: *${current ? 'ON' : 'OFF'}*\n` +
                `Gunakan *,spyrvo on* atau *,spyrvo off*.\n` +
                `_Saat aktif, media View Once yang masuk di grup otomatis diteruskan diam-diam ke DM Owner._`
            );
            return true;
        }
        if (!['on', 'off'].includes(arg)) {
            await reply('Format: *,spyrvo on/off*');
            return true;
        }
        const next = arg === 'on';
        if (current === next) {
            await reply(`🕵️ *Spy RVO* grup ini sudah *${next ? 'ON' : 'OFF'}*.`);
            return true;
        }
        await groupService.saveSettings(from, { spyrvo: next });
        await reply(
            next
                ? '✅ *Spy RVO* grup sekarang *ON*.\nMedia View Once di grup ini akan otomatis diteruskan diam-diam ke DM Owner.'
                : '✅ *Spy RVO* grup sekarang *OFF*.'
        );
        return true;
    }

    const toggleMap = {
        ',antitoxic': { key: 'antitoxic', label: 'Anti-Toxic' },
        ',antisticker': { key: 'antisticker', label: 'Anti-Sticker' },
        ',antiviewonce': { key: 'antiviewonce', label: 'Anti-ViewOnce' },
        ',antitagsw': { key: 'antitagsw', label: 'Anti-TagSW' },
        ',antivirtex': { key: 'antivirtex', label: 'Anti-Virtex' },
        ',autogempa': { key: 'autogempa', label: 'Auto-Notif Gempa BMKG' },
        ',autosholat': { key: 'autosholat', label: 'Auto-Notif Sholat' }
    };
    const matchedToggleCmd = Object.keys(toggleMap).find(c => textLower === c || textLower.startsWith(c + ' '));
    if (matchedToggleCmd) {
        if (await adminOnly()) { await reply('Nn... Perintah ini hanya untuk admin grup.'); return true; }
        const { key, label } = toggleMap[matchedToggleCmd];
        const arg = textLower.split(/\s+/)[1];
        const current = groupService.getSettings(from)[key];
        if (!arg || arg === 'status') {
            await reply(`Status *${label}*: *${current ? 'ON' : 'OFF'}*\nGunakan *${matchedToggleCmd} on* atau *${matchedToggleCmd} off*.`);
            return true;
        }
        if (!['on', 'off'].includes(arg)) {
            await reply(`Format: *${matchedToggleCmd} on/off*`);
            return true;
        }
        if (matchedToggleCmd === ',antiviewonce' && arg === 'on') {
            const premiumIdentity = ctx.callTarget ? `${ctx.callTarget}@s.whatsapp.net` : null;
            const hasVip = Boolean(isOwner) || AIProvider.hasActivePremium(senderId, premiumIdentity);
            if (!hasVip) {
                await reply('❌ Nn... Fitur *,antiviewonce* dikunci secara eksklusif untuk pengguna *VIP Premium*.\n\nKetik *,premium* untuk berlangganan.');
                return true;
            }
        }
        try {
            await groupService.saveSettings(from, { [key]: arg === 'on' }, sock);
            await reply(`✅ *${label}* grup sekarang *${arg.toUpperCase()}*.`);
        } catch (err) {
            if (err.message === 'BOT_NOT_ADMIN') await reply('Nn... Jadikan bot sebagai admin grup terlebih dahulu.');
            else throw err;
        }
        return true;
    }

    if (textLower === ',slowmode' || textLower.startsWith(',slowmode ')) {
        if (await adminOnly()) { await reply('Nn... Perintah ini hanya untuk admin grup.'); return true; }
        const secArg = textClean.split(/\s+/)[1];
        const current = groupService.getSettings(from).slowmodeSeconds || 0;
        if (!secArg) { await reply(`⏱️ Slowmode grup saat ini: *${current} detik*. Gunakan *,slowmode <detik>* (0 untuk nonaktif).`); return true; }
        const sec = Number(secArg);
        if (!Number.isInteger(sec) || sec < 0 || sec > 3600) { await reply('Format: *,slowmode [0-3600]* (dalam detik).'); return true; }
        await groupService.saveSettings(from, { slowmodeSeconds: sec });
        await reply(sec === 0 ? '✅ Slowmode grup dinonaktifkan.' : `⏱️ Slowmode grup aktif: jeda minimal *${sec} detik* per pesan.`);
        return true;
    }

    if (textLower === ',mute' || textLower.startsWith(',mute ')) {
        if (await adminOnly()) { await reply('Nn... Perintah ini hanya untuk admin grup.'); return true; }
        const target = await resolveMentionOrReplyTarget(ctx);
        if (!target) { await reply('Format: *,mute @user [menit]* atau reply pesan target.'); return true; }
        if (target === senderId || (await groupService.isAdmin(sock, from, target).catch(() => false))) {
            await reply('Nn... Tidak bisa me-mute admin grup.'); return true;
        }
        const mins = Number(textClean.split(/\s+/).find(t => /^\d+$/.test(t))) || 10;
        groupService.muteUser(from, target, mins);
        await sock.sendMessage(from, { text: `🔇 @${target.split('@')[0]} dibisukan selama *${Math.max(1, Math.min(1440, mins))} menit*.`, mentions: [target] }, { quoted: msg });
        return true;
    }

    if (textLower === ',unmute' || textLower.startsWith(',unmute ')) {
        if (await adminOnly()) { await reply('Nn... Perintah ini hanya untuk admin grup.'); return true; }
        const target = await resolveMentionOrReplyTarget(ctx);
        if (!target) { await reply('Format: *,unmute @user* atau reply pesan target.'); return true; }
        groupService.unmuteUser(from, target);
        await sock.sendMessage(from, { text: `🔊 @${target.split('@')[0]} sudah di-unmute.`, mentions: [target] }, { quoted: msg });
        return true;
    }

    // ==========================================
    // JADWAL BUKA / TUTUP GRUP OTOMATIS
    // ==========================================
    if (textLower.startsWith(',jadwalgrup') || textLower.startsWith(',ocgc')) {
        if (await adminOnly()) { await reply('Nn... Perintah ini hanya untuk admin grup.'); return true; }
        const args = textClean.split(/\s+/).slice(1);
        if (!args.length) {
            const sched = groupService.getGroupSchedule(from);
            await reply(sched
                ? `⏰ *JADWAL GRUP OTOMATIS*\n• Buka: *${sched.openTime} WIB*\n• Tutup: *${sched.closeTime} WIB*\n\nKetik *,jadwalgrup off* untuk menonaktifkan.`
                : '⏰ Belum ada jadwal grup. Format: *,jadwalgrup 06:00 22:00* (jam buka & tutup WIB).');
            return true;
        }
        if (args[0].toLowerCase() === 'off') {
            groupService.clearGroupSchedule(from);
            await reply('✅ Jadwal buka/tutup grup otomatis dinonaktifkan.');
            return true;
        }
        if (args.length < 2) { await reply('Format: *,jadwalgrup <jam_buka> <jam_tutup>*\nContoh: *,jadwalgrup 06:00 22:00*'); return true; }
        if (!(await groupService.isBotAdmin(sock, from).catch(() => false))) {
            await reply('Nn... Jadikan bot sebagai admin grup dulu agar bisa membuka/menutup grup otomatis.');
            return true;
        }
        try {
            const sched = groupService.setGroupSchedule(from, args[0], args[1]);
            await reply(`✅ Jadwal otomatis grup diatur!\n🔓 Buka: *${sched.openTime} WIB*\n🔒 Tutup: *${sched.closeTime} WIB*`);
        } catch (err) {
            await reply(handleUserError('JADWAL GRUP', err, '❌ Gagal mengatur jadwal otomatis grup. Pastikan format jam benar (HH:MM).', { allowSafeMessage: true }));
        }
        return true;
    }

    // ==========================================
    // ABSEN GRUP & NATIVE POLLING
    // ==========================================
    if (textLower === ',mulaiabsen' || textLower.startsWith(',mulaiabsen ')) {
        if (await adminOnly()) { await reply('Nn... Hanya admin grup yang bisa memulai absensi.'); return true; }
        const title = textClean.slice(',mulaiabsen'.length).trim() || 'Absensi Anggota Grup';
        const data = groupService.startAbsen(from, title, senderId);
        await reply(`📋 *ABSENSI DIMULAI: ${data.title}*\n\nAnggota silakan ketik *,absen [keterangan]* untuk mengisi daftar hadir.`);
        return true;
    }

    if (textLower === ',absen' || textLower.startsWith(',absen ')) {
        const note = textClean.slice(',absen'.length).trim() || 'Hadir';
        const res = groupService.markAbsen(from, senderId, msg.pushName, note);
        if (!res.ok) {
            if (res.reason === 'NO_ABSEN') await reply('Nn... Belum ada sesi absen aktif. Admin bisa memulainya dengan *,mulaiabsen [judul]*.');
            else await reply('Nn... Kamu sudah tercatat di absensi saat ini.');
            return true;
        }
        await reply(`✅ Absensi tercatat: *${msg.pushName || senderId.split('@')[0]}* — _${note}_ (Total: ${res.absen.entries.length})`);
        return true;
    }

    if (textLower === ',cekabsen') {
        const absen = groupService.getAbsen(from);
        if (!absen) { await reply('Nn... Tidak ada sesi absensi aktif di grup ini.'); return true; }
        const lines = [`📋 *REKAP ABSEN: ${absen.title}*`, `Total hadir: *${absen.entries.length}*`, ''];
        absen.entries.forEach((e, idx) => {
            lines.push(`${idx + 1}. @${e.jid.split('@')[0]} — _${e.note}_`);
        });
        await sock.sendMessage(from, { text: lines.join('\n'), mentions: absen.entries.map(e => e.jid) }, { quoted: msg });
        return true;
    }

    if (textLower === ',hapusabsen') {
        if (await adminOnly()) { await reply('Nn... Hanya admin grup yang bisa menghapus absensi.'); return true; }
        const ok = groupService.clearAbsen(from);
        await reply(ok ? '✅ Sesi absensi grup ditutup & dihapus.' : 'Nn... Tidak ada sesi absensi aktif.');
        return true;
    }

    if (textLower === ',poll' || textLower.startsWith(',poll ')) {
        const raw = textClean.slice(',poll'.length).trim();
        const parts = raw.split('|').map(s => s.trim()).filter(Boolean);
        if (parts.length < 3) {
            await reply('📊 Format: *,poll Pertanyaan | Opsi 1 | Opsi 2 | ...*\nContoh: *,poll Mabar jam berapa? | 19:00 | 20:00 | 21:00*');
            return true;
        }
        const question = parts[0].slice(0, 200);
        const options = parts.slice(1, 13).map(o => o.slice(0, 100));
        await sock.sendMessage(from, {
            poll: { name: question, values: options, selectableCount: 1 }
        }, { quoted: msg });
        return true;
    }

    // ==========================================
    // STATISTIK CHAT & SIDER
    // ==========================================
    if ([',topchat', ',totalpesan'].includes(textLower)) {
        const { total, list } = groupService.getTopChat(from, 10);
        if (textLower === ',totalpesan') {
            await reply(`💬 *TOTAL PESAN GRUP*\n\nTercatat sebanyak *${total.toLocaleString('id-ID')} pesan* dari *${list.length}+ anggota aktif*.`);
            return true;
        }
        if (!list.length) { await reply('Nn... Belum ada statistik chat tercatat di grup ini.'); return true; }
        const lines = [`🏆 *TOP CHAT GRUP* (Total: ${total.toLocaleString('id-ID')} pesan)`, ''];
        list.forEach((item, idx) => {
            lines.push(`${idx + 1}. @${item.jid.split('@')[0]} — *${item.count} pesan*`);
        });
        await sock.sendMessage(from, { text: lines.join('\n'), mentions: list.map(i => i.jid) }, { quoted: msg });
        return true;
    }

    if (textLower === ',sider' || textLower.startsWith(',sider ')) {
        if (await adminOnly()) { await reply('Nn... Perintah ini khusus admin grup.'); return true; }
        const days = Number(textClean.split(/\s+/)[1]) || 3;
        const metadata = await groupService.getMetadata(sock, from);
        const siders = groupService.getSiders(from, metadata.participants || [], days);
        if (!siders.length) {
            await reply(`🎉 Tidak ada member pasif (sider) dalam *${days} hari* terakhir!`);
            return true;
        }
        const preview = siders.slice(0, 40);
        const lines = [`👀 *DETEKSI SIDER (>= ${days} hari pasif)*`, `Ditemukan *${siders.length} anggota* belum aktif:`, ''];
        preview.forEach((s, idx) => {
            lines.push(`${idx + 1}. @${s.jid.split('@')[0]}`);
        });
        if (siders.length > preview.length) lines.push(`\n...dan ${siders.length - preview.length} lainnya.`);
        await sock.sendMessage(from, { text: lines.join('\n'), mentions: preview.map(s => s.jid) }, { quoted: msg });
        return true;
    }

    if (textLower === ',risetsider') {
        if (await adminOnly()) { await reply('Nn... Hanya admin grup yang bisa mereset statistik chat.'); return true; }
        groupService.resetSiders(from);
        await reply('✅ Data statistik chat & sider grup telah direset.');
        return true;
    }

    // ==========================================
    // RULES & CUSTOM AUTO-REPLY GRUP
    // ==========================================
    if (textLower === ',rules') {
        const rules = groupService.getSettings(from).rulesText;
        await reply(rules ? `📜 *PERATURAN GRUP*\n\n${rules}` : '📜 Peraturan grup belum diatur. Admin dapat mengisinya dengan *,setrules <teks>*.');
        return true;
    }
    if (textLower.startsWith(',setrules ')) {
        if (await adminOnly()) { await reply('Nn... Hanya admin grup yang bisa mengubah peraturan.'); return true; }
        const rulesText = textClean.slice(',setrules '.length).trim();
        if (!rulesText) { await reply('Format: *,setrules <teks peraturan grup>*'); return true; }
        await groupService.saveSettings(from, { rulesText });
        await reply('✅ Peraturan grup berhasil disimpan. Cek dengan *,rules*.');
        return true;
    }

    if (textLower === ',listreply') {
        const map = groupService.listCustomReplies(from);
        const entries = Object.entries(map);
        if (!entries.length) { await reply('💬 Belum ada custom auto-reply di grup ini.'); return true; }
        await reply(`💬 *CUSTOM AUTO-REPLY GRUP*\n\n${entries.map(([k, v], i) => `${i + 1}. *${k}* → ${v.slice(0, 60)}`).join('\n')}`);
        return true;
    }
    if (textLower.startsWith(',addreply ')) {
        if (await adminOnly()) { await reply('Nn... Hanya admin grup yang bisa menambah auto-reply.'); return true; }
        const raw = textClean.slice(',addreply '.length).trim();
        const sep = raw.indexOf('|');
        if (sep === -1) { await reply('Format: *,addreply <pemicu> | <balasan>*\nContoh: *,addreply jadwal | Jadwal kuliah ada di deskripsi grup.*'); return true; }
        const trigger = raw.slice(0, sep).trim();
        const response = raw.slice(sep + 1).trim();
        if (!trigger || !response) { await reply('Pemicu dan balasan tidak boleh kosong.'); return true; }
        groupService.addCustomReply(from, trigger, response);
        await reply(`✅ Custom reply *"${trigger.toLowerCase()}"* disimpan.`);
        return true;
    }
    if (textLower.startsWith(',delreply ')) {
        if (await adminOnly()) { await reply('Nn... Hanya admin grup yang bisa menghapus auto-reply.'); return true; }
        const trigger = textClean.slice(',delreply '.length).trim();
        const ok = groupService.delCustomReply(from, trigger);
        await reply(ok ? `✅ Custom reply *"${trigger}"* dihapus.` : `Nn... Auto-reply *"${trigger}"* tidak ditemukan.`);
        return true;
    }

    // ==========================================
    // WELCOME / GOODBYE & ADMIN ACTION
    // ==========================================
    if ([',welcome card', ',welcome text', ',goodbye card', ',goodbye text'].includes(textLower)) {
        if (await adminOnly()) { await reply('Nn... Perintah ini hanya untuk admin grup.'); return true; }
        await groupService.saveSettings(from, { welcomeCard: textLower.endsWith('card') });
        await reply(`Nn... Mode banner welcome & goodbye sekarang *${textLower.endsWith('card') ? 'CARD' : 'TEXT'}*.`); return true;
    }
    if ([',welcome', ',goodbye', ',setwelcome', ',setgoodbye'].some(p => textLower === p || textLower.startsWith(p + ' '))) {
        if (await adminOnly()) { await reply('Nn... Perintah ini hanya untuk admin grup.'); return true; }
        const isWelcome = textLower.startsWith(',welcome') || textLower.startsWith(',setwelcome');
        const type = isWelcome ? 'welcome' : 'goodbye';
        const isSet = textLower.startsWith(',setwelcome') || textLower.startsWith(',setgoodbye');
        const parts = textClean.split(/\s+/);
        const arg = parts[1]?.toLowerCase();
        if (!isSet && (arg === 'on' || arg === 'off')) await groupService.saveSettings(from, { [type]: arg === 'on' });
        else if (isSet && parts.length > 1) await groupService.saveSettings(from, { [isWelcome ? 'welcomeText' : 'goodbyeText']: parts.slice(1).join(' ') });
        else { await reply(isSet ? `Format: *${isWelcome ? ',setwelcome' : ',setgoodbye'} teks @user @group*` : `Status ${type}: *${groupService.getSettings(from)[type] ? 'ON' : 'OFF'}*`); return true; }
        await reply(`Nn... Konfigurasi ${type} grup diperbarui.`);
        return true;
    }
    if ([',infogc', ',listadmin'].includes(textLower)) {
        const metadata = await groupService.getMetadata(sock, from);
        const admins = metadata.participants.filter(p => p.admin).map(p => `@${p.id.split('@')[0]}`);
        if (textLower === ',listadmin') { await sock.sendMessage(from, { text: `*DAFTAR ADMIN*\n\n${admins.join('\n')}`, mentions: metadata.participants.filter(p => p.admin).map(p => p.id) }, { quoted: msg }); return true; }
        await reply(`*INFO GRUP*\n\nNama: *${metadata.subject}*\nAnggota: *${metadata.participants.length}*\nAdmin: *${admins.length}*`);
        return true;
    }
    if ([',tagall', ',hidetag'].some(p => textLower === p || textLower.startsWith(p + ' '))) {
        if (await adminOnly()) { await reply('Nn... Perintah ini hanya untuk admin grup.'); return true; }
        const metadata = await groupService.getMetadata(sock, from);
        const mentions = metadata.participants.map(p => p.id);
        const isHideTag = textLower.startsWith(',hidetag');
        const body = textClean.split(/\s+/).slice(1).join(' ') || 'Panggilan seluruh anggota grup.';
        const messageText = isHideTag ? body : `${body}\n\n${mentions.map(jid => `@${jid.split('@')[0]}`).join(' ')}`;
        await sock.sendMessage(from, { text: messageText, mentions }, { quoted: msg });
        return true;
    }
    if ([',autodl', ',autosticker'].some(p => textLower === p || textLower.startsWith(p + ' '))) {
        if (await adminOnly()) { await reply('Nn... Perintah ini hanya untuk admin grup.'); return true; }
        const isAutoDl = textLower.startsWith(',autodl');
        const key = isAutoDl ? 'autodl' : 'autosticker';
        const label = isAutoDl ? 'Auto-Download link sosmed' : 'Auto-Sticker media';
        const arg = textLower.split(/\s+/)[1];
        const current = Boolean(groupService.getSettings(from)[key]);
        if (!['on', 'off'].includes(arg)) {
            await reply(`⚙️ Status *${label}*: *${current ? 'ON' : 'OFF'}*\nGunakan: *,${key} on* atau *,${key} off*`);
            return true;
        }
        await groupService.saveSettings(from, { [key]: arg === 'on' });
        await reply(`✅ *${label}* di grup ini sekarang *${arg.toUpperCase()}*.`);
        return true;
    }

    if ([',closegc', ',opengc'].includes(textLower)) {
        if (await adminOnly()) { await reply('Nn... Perintah ini hanya untuk admin grup.'); return true; }
        if (!(await groupService.isBotAdmin(sock, from).catch(() => false))) { await reply('Nn... Bot harus menjadi admin grup.'); return true; }
        await sock.groupSettingUpdate(from, textLower === ',closegc' ? 'announcement' : 'not_announcement');
        await reply(`Nn... Grup berhasil ${textLower === ',closegc' ? 'ditutup untuk anggota' : 'dibuka untuk semua anggota'}.`);
        return true;
    }

    return false;
}

module.exports = { fetchGempaData, handle };
