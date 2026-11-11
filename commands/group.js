const axios = require('axios');
const cheerio = require('cheerio');
const groupService = require('../services/group.service');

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

    // Fallback ke endpoint XML BMKG (Referensi Elaina-MD bmkggempa.js)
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

async function handle(ctx) {
    const { sock, from, senderId, isGroup, isOwner, textClean, textLower, reply, msg } = ctx;

    // Info Gempa BMKG dapat diakses baik di Grup maupun di Chat Pribadi (PM)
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

    if (!isGroup) return false;
    const adminOnly = async () => !isOwner && !(await groupService.isAdmin(sock, from, senderId).catch(() => false));

    if ([',warn', ',warnings', ',unwarn', ',resetwarn', ',setwarnlimit', ',autokickwarn'].some(p => textLower === p || textLower.startsWith(p + ' '))) {
        if (await adminOnly()) { await reply('Nn... Perintah ini hanya untuk admin grup.'); return true; }
        const metadata = await groupService.getMetadata(sock, from);
        const target = ctx.mentionedJid?.[0] || metadata.participants.find(participant => [participant.id, participant.jid, participant.lid, participant.phoneNumber].includes(ctx.quotedParticipant))?.id;
        const settings = groupService.getSettings(from);
        if (textLower.startsWith(',setwarnlimit')) {
            const value = Number(textClean.split(/\s+/)[1]);
            if (!Number.isInteger(value) || value < 1 || value > 20) { await reply('Format: ,setwarnlimit [1-20]'); return true; }
            groupService.saveSettings(from, { warnLimit: value });
            await reply(`Nn... Batas warning grup diatur menjadi *${value}*.`); return true;
        }
        if (textLower.startsWith(',autokickwarn')) {
            const value = textLower.split(/\s+/)[1];
            if (!['on', 'off'].includes(value)) { await reply(`Status autokick warning: *${settings.autokickWarn ? 'ON' : 'OFF'}*`); return true; }
            groupService.saveSettings(from, { autokickWarn: value === 'on' });
            await reply(`Nn... Autokick warning sekarang *${value.toUpperCase()}*.`); return true;
        }
        if (!target) { await reply('Nn... Mention atau reply pesan user yang dituju.'); return true; }
        if (target === senderId || target === sock.user?.id || (await groupService.isAdmin(sock, from, target).catch(() => false))) { await reply('Nn... Target tidak valid atau merupakan admin grup.'); return true; }
        const current = groupService.getWarning(from, target);
        if (textLower.startsWith(',warnings')) {
            await reply(`@${target.split('@')[0]} memiliki *${current.count}* warning.`, { mentions: [target] }); return true;
        }
        if (textLower.startsWith(',unwarn')) {
            const next = groupService.removeWarning(from, target);
            await reply(`Nn... Satu warning @${target.split('@')[0]} dihapus. Sisa: *${next.count}*`, { mentions: [target] }); return true;
        }
        if (textLower.startsWith(',resetwarn')) {
            groupService.resetWarnings(from, target);
            await reply(`Nn... Semua warning @${target.split('@')[0]} dihapus.`, { mentions: [target] }); return true;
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
        await sock.sendMessage(from, { text: action, mentions: [target] }, { quoted: msg }); return true;
    }

    if (textLower === ',antispam' || textLower.startsWith(',antispam ')) {
        if (await adminOnly()) { await reply('Nn... Perintah ini hanya untuk admin grup.'); return true; }
        const args = textClean.split(/\s+/).slice(1);
        const settings = groupService.getSettings(from);
        if (!args.length || args[0] === 'status') { await reply(`Status antispam: *${settings.spamEnabled ? 'ON' : 'OFF'}*\nBatas: *${settings.spamLimit} pesan/${settings.spamWindowSeconds} detik*\nAksi: *${settings.spamAction}*`); return true; }
        if (['on', 'off'].includes(args[0])) groupService.saveSettings(from, { spamEnabled: args[0] === 'on' });
        else if (args[0] === 'limit' && Number.isInteger(Number(args[1])) && Number(args[1]) >= 3 && Number(args[1]) <= 30) groupService.saveSettings(from, { spamLimit: Number(args[1]) });
        else if (args[0] === 'window' && Number.isInteger(Number(args[1])) && Number(args[1]) >= 3 && Number(args[1]) <= 60) groupService.saveSettings(from, { spamWindowSeconds: Number(args[1]) });
        else if (args[0] === 'action' && ['delete', 'warn', 'kick'].includes(args[1])) groupService.saveSettings(from, { spamAction: args[1] });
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
        groupService.saveSettings(from, { linkWhitelist: whitelist }); await reply('Nn... Whitelist link diperbarui.'); return true;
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
    if ([',welcome card', ',welcome text'].includes(textLower)) {
        if (await adminOnly()) { await reply('Nn... Perintah ini hanya untuk admin grup.'); return true; }
        groupService.saveSettings(from, { welcomeCard: textLower.endsWith('card') });
        await reply(`Nn... Mode welcome sekarang *${textLower.endsWith('card') ? 'CARD' : 'TEXT'}*.`); return true;
    }
    if ([',welcome', ',goodbye', ',setwelcome', ',setgoodbye'].some(p => textLower === p || textLower.startsWith(p + ' '))) {
        if (await adminOnly()) { await reply('Nn... Perintah ini hanya untuk admin grup.'); return true; }
        const isWelcome = textLower.startsWith(',welcome') || textLower.startsWith(',setwelcome');
        const type = isWelcome ? 'welcome' : 'goodbye';
        const isSet = textLower.startsWith(',setwelcome') || textLower.startsWith(',setgoodbye');
        const parts = textClean.split(/\s+/);
        const arg = parts[1]?.toLowerCase();
        if (!isSet && (arg === 'on' || arg === 'off')) groupService.saveSettings(from, { [type]: arg === 'on' });
        else if (isSet && parts.length > 1) groupService.saveSettings(from, { [isWelcome ? 'welcomeText' : 'goodbyeText']: parts.slice(1).join(' ') });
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
    if ([',closegc', ',opengc'].includes(textLower)) {
        if (await adminOnly()) { await reply('Nn... Perintah ini hanya untuk admin grup.'); return true; }
        if (!(await groupService.isBotAdmin(sock, from).catch(() => false))) { await reply('Nn... Bot harus menjadi admin grup.'); return true; }
        await sock.groupSettingUpdate(from, textLower === ',closegc' ? 'announcement' : 'not_announcement');
        await reply(`Nn... Grup berhasil ${textLower === ',closegc' ? 'ditutup untuk anggota' : 'dibuka untuk semua anggota'}.`);
        return true;
    }
    return false;
}
module.exports = { handle };
