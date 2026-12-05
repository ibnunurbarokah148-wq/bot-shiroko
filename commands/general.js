// ==========================================
// COMMAND: GENERAL — Menu Kategorial, Pencarian Fitur, Diagnostik, Ping, Cekid, Limit
// ==========================================
const os = require('os');
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { ID_OWNER, JATAH_HARIAN } = require('../config/constants');
const { dbLimit, dbRole, dbCoba, simpanCoba, getJadibotLicense, isJadibotLicenseOwner } = require('../config/db');
const prayerService = require('../services/prayer.service');
const afkService = require('../services/afk.service');
const xpService = require('../services/xp.service');
const AIProvider = require('../services/ai/AIProvider');
const commandCatalog = require('../config/command-catalog');
const { sendButtonsSafe, sendListSafe } = require('../utils/interactive');
const { getHealthReport } = require('../utils/scraper-runner');
const { logError } = require('../utils/error-handler');

const DB_FILE_PATH = path.join(__dirname, '..', 'data', 'bot.db');

function buildUserInfo(ctx) {
    const { msg, senderId, isOwner, callTarget } = ctx;
    const namaProfilWa = msg.pushName || (isOwner ? 'Owner' : 'Sensei');
    const namaUser = dbRole[senderId] ? dbRole[senderId].nama : namaProfilWa;
    const sisaLimit = isOwner
        ? 'Unlimited'
        : (dbLimit[senderId] !== undefined ? dbLimit[senderId] : JATAH_HARIAN);
    const profile = xpService.getProfile(senderId);
    const level = xpService.levelFromXp(profile.xp);
    const isPremium = AIProvider.hasActivePremium(senderId, callTarget ? `${callTarget}@s.whatsapp.net` : null);
    return {
        namaUser,
        sisaLimit,
        level,
        statusPremium: isPremium ? 'Ya' : 'Tidak'
    };
}

async function handle(ctx) {
    const { sock, senderId, isOwner, isGroup, from, textClean, textLower, msg, reply, callTarget } = ctx;

    // ==========================================
    // AFK GRUP
    // ==========================================
    if (isGroup && textLower === ',afklist') {
        const rows = afkService.list(from);
        if (!rows.length) { await reply('Nn... Tidak ada anggota yang sedang AFK.'); return true; }
        await sock.sendMessage(from, {
            text: `*DAFTAR AFK GRUP*\n\n${rows.map((row, i) => `${i + 1}. @${row.userJid.split('@')[0]} — ${row.reason} (${afkService.formatDuration(row.since)})`).join('\n')}`,
            mentions: rows.map(row => row.userJid)
        }, { quoted: msg });
        return true;
    }
    if (isGroup && (textLower === ',afk' || textLower.startsWith(',afk '))) {
        const spaceIdx = textClean.indexOf(' ');
        const reason = spaceIdx !== -1 ? textClean.slice(spaceIdx + 1).trim() : 'Sedang AFK';
        afkService.set(from, senderId, reason || 'Sedang AFK');
        await reply(`Nn... Status AFK aktif: *${reason || 'Sedang AFK'}*`);
        return true;
    }
    if (isGroup && textLower === ',back') {
        if (afkService.get(from, senderId)) {
            afkService.clear(ctx.from, senderId);
            await reply('Nn... Selamat datang kembali. Status AFK dihapus.');
        } else await reply('Nn... Kamu tidak sedang AFK.');
        return true;
    }

    // ==========================================
    // CEK ID & LIMIT & PING & NAK COBA
    // ==========================================
    if (textLower === ',cekid') {
        await reply(`🔍 *DIAGNOSTIK SISTEM BAILEYS*\n\n*ID Anda:* ${senderId}\n*Status:* ${isOwner ? '👑 OWNER (UNLIMITED)' : '👤 USER BIASA'}\n\n_Nn... Jika token habis, kirim ID Anda kepada Owner._`);
        return true;
    }

    if (textLower === ',limit') {
        if (isOwner) {
            await reply('Nn... Sensei adalah Owner. Token Sensei Unlimited. 🌟');
            return true;
        }
        const sisa = dbLimit[senderId] !== undefined ? dbLimit[senderId] : JATAH_HARIAN;

        if (ctx.isJadibot && ctx.jadibotKey) {
            const jbLicense = getJadibotLicense(ctx.jadibotKey);
            if (jbLicense && jbLicense.isActive) {
                const senderIsJbOwner = isJadibotLicenseOwner(jbLicense.key, senderId, callTarget);
                const canUseJbPool = jbLicense.limitMode !== 'owner' || senderIsJbOwner;
                const lines = [
                    `Nn... Berikut status token taktis saat ini:`,
                    `• *Token Pribadi:* *${sisa} token*`
                ];
                if (canUseJbPool) {
                    lines.push(`• *Kuota Khusus Jadibot ini:* *${jbLicense.limitBalance}/${jbLicense.dailyLimit} token/hari* _(mode: ${jbLicense.limitMode})_`);
                    lines.push(`\n_Kuota khusus Jadibot diprioritaskan saat memakai nomor bot ini dan reset setiap 00:00 WIB._`);
                } else {
                    lines.push(`• *Kuota Khusus Jadibot:* Terkunci ke pemilik bot _(mode: owner)_`);
                }
                await reply(lines.join('\n'));
                return true;
            }
        }

        const ownJbLicense = getJadibotLicense(senderId, callTarget);
        let teks = `Nn... Sisa token taktis Sensei hari ini adalah: *${sisa} token*.`;
        if (ownJbLicense && ownJbLicense.isActive) {
            const botLabel = ownJbLicense.botNumber ? ` (${ownJbLicense.botNumber})` : '';
            teks += `\n\n🤖 *Kuota Khusus Jadibot${botLabel}:* *${ownJbLicense.limitBalance}/${ownJbLicense.dailyLimit} token/hari*\n_Hanya berlaku saat digunakan di nomor Jadibot-mu (mode: ${ownJbLicense.limitMode})._`;
        }
        await reply(teks);
        return true;
    }

    if ([',ping', ',p'].includes(textLower)) {
        const t0 = Date.now();
        await sendButtonsSafe(sock, from, {
            title: 'SHIROKO STATUS',
            text: `Nn... Pong! Shiroko standby via Baileys, Sensei. (${Date.now() - t0} ms)`,
            footer: 'Shiroko Bot Tactical System',
            buttons: [
                { id: ',menu', text: 'Buka Menu' },
                { id: ',statserver', text: 'Statistik Server' }
            ],
            quoted: msg
        });
        return true;
    }

    if (textLower === 'nak coba') {
        if (dbCoba[senderId]) {
            await reply(`Nn... Sensei, kamu kan sudah pernah menyapa Shiroko sebelumnya. Jangan diulang terus ya, nanti memorinya penuh. ✨`);
            return true;
        }
        dbCoba[senderId] = true;
        simpanCoba();
        await sendButtonsSafe(sock, from, {
            title: 'HALO SENSEI 🐺',
            text: `Nn... Halo Sensei! Selamat datang di sistem komunikasi Shiroko. 🐺✨\n\nTerima kasih sudah berkunjung dari website resmi kami. Shiroko siap membantu segala keperluan Sensei di sini.\n\nKetik *,menu* untuk melihat perlengkapan taktis Shiroko.`,
            footer: 'Shiroko Project',
            buttons: [
                { id: ',menu', text: 'Lihat Menu' },
                { id: ',profile', text: 'Profil Saya' },
                { id: ',api-pixai', text: 'PixAI API Key' }
            ],
            quoted: msg
        });
        return true;
    }

    // ==========================================
    // JADWAL SALAT (MENDUKUNG NAMA KOTA: ,jadwal jakarta)
    // ==========================================
    if ([',jadwal', ',jadwalsholat', ',sholat', ',jadwalsalat', ',salat'].some(cmd => textLower === cmd || textLower.startsWith(`${cmd} `))) {
        const city = textClean.split(/\s+/).slice(1).join(' ').trim();
        const scheduleMsg = await prayerService.getFormattedPrayerSchedule(city);
        await reply(scheduleMsg);
        return true;
    }

    // ==========================================
    // CARI FITUR & TOTAL FITUR
    // ==========================================
    if (textLower === ',carifitur' || textLower.startsWith(',carifitur ')) {
        const q = textClean.slice(',carifitur'.length).trim();
        if (!q) {
            await reply('🔎 Gunakan: *,carifitur <kata kunci>*\nContoh: *,carifitur ghibli*, *,carifitur qr*, *,carifitur bass*');
            return true;
        }
        const results = commandCatalog.searchCommands(q, { isOwner, limit: 10 });
        if (!results.length) {
            await reply(`Nn... Tidak ditemukan perintah yang cocok dengan "${q}". Ketik *,menu* untuk melihat seluruh kategori.`);
            return true;
        }
        const lines = [`🔎 *HASIL PENCARIAN FITUR: "${q}"*`, ''];
        for (const r of results) {
            const aliases = r.aliases?.length ? ` (${r.aliases.join(', ')})` : '';
            lines.push(`${r.categoryEmoji} *${r.cmd}*${aliases}`);
            lines.push(`   ↳ ${r.desc} _[${r.categoryLabel}]_`);
        }
        await reply(lines.join('\n'));
        return true;
    }

    if (textLower === ',totalfitur') {
        const stats = commandCatalog.countStats(isOwner);
        await reply(`📊 *STATISTIK KATALOG SHIROKO*\n\n• Kategori aktif : *${stats.categories}*\n• Fitur unik     : *${stats.uniqueCommands}*\n• Total perintah : *${stats.totalWithAliases}* (termasuk alias)\n\nKetik *,menu* atau *,carifitur <kata>* untuk menjelajah.`);
        return true;
    }

    // ==========================================
    // DIAGNOSTIK SERVER, SPEEDTEST & SCRAPER HEALTH
    // ==========================================
    if (textLower === ',statserver') {
        const totalMem = os.totalmem();
        const freeMem = os.freemem();
        const usedMem = totalMem - freeMem;
        const rss = process.memoryUsage().rss;
        const uptimeSec = Math.floor(process.uptime());
        const h = Math.floor(uptimeSec / 3600);
        const m = Math.floor((uptimeSec % 3600) / 60);
        const s = uptimeSec % 60;
        let dbSizeKb = 0;
        try { dbSizeKb = Math.round(fs.statSync(DB_FILE_PATH).size / 1024); } catch {}
        const stats = commandCatalog.countStats(isOwner);

        let userCount = 0;
        let groupCount = 0;
        try {
            const { getAll } = require('../config/database');
            userCount = getAll('user_limits').length;
            groupCount = getAll('group_settings').length;
        } catch {}

        const teks = [
            '🖥️ *DIAGNOSTIK SERVER SHIROKO*',
            '',
            `• *Platform:* ${os.platform()} (${os.arch()})`,
            `• *Node.js:* ${process.version}`,
            `• *CPU:* ${os.cpus()?.[0]?.model || 'N/A'} (${os.cpus()?.length || 1} core)`,
            `• *RAM Sistem:* ${(usedMem / 1024 ** 3).toFixed(2)} / ${(totalMem / 1024 ** 3).toFixed(2)} GB`,
            `• *RAM Bot (RSS):* ${(rss / 1024 ** 2).toFixed(1)} MB`,
            `• *Uptime Bot:* ${h}j ${m}m ${s}d`,
            `• *Ukuran SQLite:* ${dbSizeKb} KB`,
            `• *User / Grup:* ${userCount} user • ${groupCount} grup`,
            `• *Total Fitur:* ${stats.uniqueCommands} fitur (${stats.totalWithAliases} perintah)`
        ].join('\n');
        await reply(teks);
        return true;
    }

    if (textLower === ',speedtest') {
        await reply('⚡ Nn... Mengukur latensi koneksi server...');
        const targets = [
            { name: 'Cloudflare', url: 'https://1.1.1.1/cdn-cgi/trace' },
            { name: 'Google', url: 'https://www.google.com/generate_204' },
            { name: 'GitHub API', url: 'https://api.github.com/zen' }
        ];
        const lines = ['⚡ *HASIL UJI LATENSI JARINGAN*', ''];
        for (const t of targets) {
            const start = Date.now();
            try {
                await axios.get(t.url, { timeout: 6000 });
                lines.push(`🟢 *${t.name}:* ${Date.now() - start} ms`);
            } catch (err) {
                logError(`SPEEDTEST:${t.name}`, err);
                lines.push(`🔴 *${t.name}:* Gagal terhubung`);
            }
        }
        await reply(lines.join('\n'));
        return true;
    }

    if (textLower === ',scraperhealth') {
        const report = getHealthReport();
        if (!report.length) {
            await reply('🩺 *SCRAPER HEALTH*\n\nBelum ada trafik scraper eksternal tercatat sejak bot menyala. Semua sirkuit dalam kondisi siap.');
            return true;
        }
        const lines = ['🩺 *STATUS SIRKUIT SCRAPER*', ''];
        for (const r of report.slice(0, 20)) {
            const icon = r.state === 'OPEN' ? '🔴 OPEN' : '🟢 CLOSED';
            lines.push(`• *${r.host}* — ${icon} (ok: ${r.successes}, fail: ${r.failures})`);
        }
        await reply(lines.join('\n'));
        return true;
    }

    // ==========================================
    // MENU UTAMA, MENU KATEGORI, & MENU ALL
    // ==========================================
    if ([',allmenu', ',menu all', ',fitur all'].includes(textLower)) {
        const userInfo = buildUserInfo(ctx);
        await reply(commandCatalog.renderAllMenu(userInfo, isOwner));
        return true;
    }

    if (textLower.startsWith(',menu ') || textLower.startsWith(',fitur ')) {
        const arg = textClean.split(/\s+/).slice(1).join(' ').trim();
        const userInfo = buildUserInfo(ctx);
        const cat = commandCatalog.getCategory(arg);
        const rendered = cat ? commandCatalog.renderCategoryMenu(cat.key, userInfo, isOwner) : null;
        if (!rendered) {
            await reply(`Nn... Kategori *"${arg}"* tidak ditemukan. Ketik *,menu* untuk melihat daftar kategori atau *,carifitur ${arg}* untuk mencari perintah.`);
            return true;
        }
        await sendButtonsSafe(sock, from, {
            title: `${cat.emoji} ${cat.label}`,
            text: rendered,
            footer: 'Shiroko Bot',
            buttons: [
                { id: ',menu', text: 'Semua Kategori' },
                { id: ',menu all', text: 'Semua Perintah' }
            ],
            quoted: msg,
            fallbackText: rendered
        });
        return true;
    }

    if ([',menu', ',fitur'].includes(textLower)) {
        const userInfo = buildUserInfo(ctx);
        const fallback = commandCatalog.renderMainMenu(userInfo, isOwner);
        const cats = commandCatalog.getVisibleCategories(isOwner);

        await sendListSafe(sock, from, {
            title: '🐺 SHIROKO BOT MENU',
            text: fallback,
            footer: 'Pilih kategori dari daftar atau ketik ,menu <kategori>',
            buttonText: 'Pilih Kategori',
            sections: [
                {
                    title: 'Kategori Fitur Shiroko',
                    rows: cats.map(c => ({
                        id: `,menu ${c.key}`,
                        title: `${c.emoji} ${c.label}`,
                        description: `${c.commands.length} fitur — ${c.description.slice(0, 52)}`
                    }))
                }
            ],
            extraButtons: [
                { id: ',menu all', text: 'Semua Perintah' },
                { id: ',profile', text: 'Profil' }
            ],
            quoted: msg,
            fallbackText: fallback
        });
        return true;
    }

    return false;
}

module.exports = { handle };
