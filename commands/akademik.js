// ==========================================
// COMMAND: AKADEMIK
// Handler: ,karyailmiah, ,jurnal, ,para, ,ringkas, ,ide, ,pddikti, ,humanize, ,nulis + sesi handler
// ==========================================
const axios = require('axios');
const sharp = require('sharp');
const state = require('../config/state');
const { cekDanPotongLimit, kembalikanLimit } = require('../config/db');
const AIProvider = require('../services/ai/AIProvider');

async function handle(ctx) {
    const { sock, from, senderId, callTarget, isOwner, textClean, textLower, quotedText, isQuoted, reply, msg } = ctx;
    const premiumIdentity = callTarget ? `${callTarget}@s.whatsapp.net` : null;

    function getAiCost(mode) {
        const costMap = {
            'ds3': 2, 'ds4': 4, 'glm': 2, 'qwen': 2,
            'arisu-gemini': 2, 'gpt': 2, 'grok': 2,
            'gemini': 2, 'ollama': 0
        };
        return costMap[mode] || 2;
    }

    /**
     * Hitung biaya limit sekaligus pastikan akses provider valid.
     * UnoRouter premium hanya boleh dipakai Owner atau VIP Premium.
     */
    function resolveAkademikAccess() {
        const userMode = AIProvider.getUserMode(senderId);
        const { provider, model } = AIProvider.resolveMode(userMode, senderId);
        const access = AIProvider.validateModelAccess(provider, model, { senderId, alternateId: premiumIdentity, isOwner });
        if (!access.allowed) return { allowed: false, reason: access.reason };
        const cost = provider === 'unorouter' ? access.cost : getAiCost(userMode);
        if (!Number.isInteger(cost) || cost < 0) {
            return { allowed: false, reason: 'Biaya model ini tidak dapat ditentukan. Pilih ulang model lewat *,aimode*.' };
        }
        return { allowed: true, provider, model, cost };
    }

    /**
     * Helper eksekusi AI untuk fitur akademik.
     */
    async function prosesAkademikAI(promptAI) {
        const userMode = AIProvider.getUserMode(senderId);
        const { provider, model } = AIProvider.resolveMode(userMode, senderId);
        
        // Custom system prompt agar AI menjawab dengan gaya asisten akademik formal (bukan Shiroko yang biasa)
        const systemPrompt = "Kamu adalah asisten akademik profesional. Jawablah dengan bahasa Indonesia formal, terstruktur, akurat, dan gunakan referensi jika diperlukan.";
        
        return await AIProvider.generate({
            provider,
            model,
            prompt: promptAI,
            senderId,
            isOwner,
            isPremium: AIProvider.hasActivePremium(senderId, premiumIdentity),
            alternateId: premiumIdentity,
            systemPrompt
        });
    }

    // ==========================================
    // HANDLER SESI KARYA ILMIAH (INTERAKTIF)
    // ==========================================
    if (state.sesiKaryaIlmiah[senderId]) {
        const sesi = state.sesiKaryaIlmiah[senderId];
        if (textLower === 'batal') {
            delete state.sesiKaryaIlmiah[senderId];
            kembalikanLimit(senderId, sesi.cost || 1);
            await reply('Nn... Pembuatan karya ilmiah dibatalkan.');
            return true;
        }

        if (sesi.step === 1) {
            if (textLower !== 'makalah' && textLower !== 'artikel' && textLower !== 'laporan') {
                await reply(`Nn... Pilihan tidak valid.\nPilih: makalah, artikel, laporan.`);
                return true;
            }
            sesi.jenis = textLower;
            sesi.step = 2;
            await reply(`Nn... Jenis karya dipilih: *${textLower}*\nSekarang kirim topik pembahasan.`);
            return true;
        }

        if (sesi.step === 2) {
            await reply(`Nn... Menyusun ${sesi.jenis}. Proses ini mungkin cukup lama...`);
            try {
                const promptAI = `Buatkan ${sesi.jenis} akademik lengkap.\nTOPIK:\n${textClean}\nATURAN: Gunakan bahasa Indonesia formal akademik. Minimal 700 kata. Beri referensi.`;
                const hasilTeks = await prosesAkademikAI(promptAI);
                await reply(`📚 *HASIL ${sesi.jenis.toUpperCase()}*\n\n${hasilTeks}`);
            } catch (err) {
                kembalikanLimit(senderId, sesi.cost || 1);
                await reply('Nn... Mesin penulis akademik mengalami gangguan.');
            }
            delete state.sesiKaryaIlmiah[senderId];
            return true;
        }
    }

    // ==========================================
    // ENTRY POINT KARYA ILMIAH
    // ==========================================
    if (textLower === ',karyailmiah') {
        const access = resolveAkademikAccess();
        if (!access.allowed) { await reply(`Nn... ${access.reason}`); return true; }
        const cost = access.cost;
        if (!cekDanPotongLimit(senderId, cost)) { await reply(`Nn... Token harian Sensei habis. Butuh ${cost} limit.`); return true; }
        state.sesiKaryaIlmiah[senderId] = { step: 1, cost };
        await reply('Nn... Sensei ingin membuat karya ilmiah? Pilih jenisnya:\n\n*makalah*\n*artikel*\n*laporan*\n\n_Ketik *batal* untuk membatalkan._');
        return true;
    }

    // ==========================================
    // JURNAL
    // ==========================================
    if (textLower.startsWith(',jurnal ')) {
        const query = textClean.substring(8).trim();
        if (!query) { await reply('Nn... Masukkan topik jurnal.'); return true; }
        try {
            await reply(`Nn... Menelusuri database akademik untuk topik *${query}*...`);
            const randomOffset = Math.floor(Math.random() * 50);
            const response = await axios.get(`https://api.crossref.org/works?query=${encodeURIComponent(query)}&rows=5&offset=${randomOffset}&filter=from-pub-date:2020-01-01`);
            let items = response.data.message.items;

            if (!items || items.length === 0) { await reply('Nn... Tidak ada jurnal yang ditemukan.'); return true; }
            let replyText = `📚 *HASIL PENCARIAN JURNAL*\n\n🔍 Topik: *${query}*\n\n`;
            items.forEach((paper, index) => {
                const title = paper.title?.[0] || 'Tanpa Judul';
                let authors = paper.author ? paper.author.slice(0, 3).map(a => `${a.given || ''} ${a.family || ''}`.trim()).join(', ') : 'Tidak diketahui';
                let tahun = paper['published-print']?.['date-parts']?.[0]?.[0] || '-';
                replyText += `*${index + 1}. ${title}*\n👤 Penulis: ${authors}\n📅 Tahun: ${tahun}\n🔗 Link: ${paper.URL || '-'}\n━━━━━━━━━━━━━━\n\n`;
            });
            await reply(replyText);
        } catch (error) { await reply('Nn... Server akademik sedang sibuk.'); }
        return true;
    }

    // ==========================================
    // PARAFRASE
    // ==========================================
    if (textLower.startsWith(',para ') || textLower.startsWith(',paraphrase ')) {
        const teksAsli = textClean.replace(/^,(para|paraphrase)\s+/i, '').trim();
        if (!teksAsli) { await reply('Nn... Mana teks yang mau diparafrase?'); return true; }
        let chargedCost = 0;
        try {
            await reply('Nn... Mengaktifkan protokol Anti-Plagiasi...');
            const access = resolveAkademikAccess();
            if (!access.allowed) { await reply(`Nn... ${access.reason}`); return true; }
            const cost = access.cost;
            if (!cekDanPotongLimit(senderId, cost)) { await reply(`Nn... Token habis. Butuh ${cost} limit.`); return true; }
            chargedCost = cost;

            const promptAI = `Parafrase teks ini ke bahasa Indonesia akademik formal: "${teksAsli}"`;
            const hasilTeks = await prosesAkademikAI(promptAI);

            await reply(`*📝 HASIL PARAFRASE*\n\n${hasilTeks}`);
        } catch (error) {
            if (chargedCost > 0) kembalikanLimit(senderId, chargedCost);
            await reply('Nn... Mesin pengolah kata error.');
        }
        return true;
    }

    // ==========================================
    // RINGKAS
    // ==========================================
    if (textLower === ',ringkas' || textLower.startsWith(',ringkas ')) {
        const teksInline = textClean.substring(8).trim();
        const teksAsli = teksInline || (isQuoted ? quotedText.trim() : '');
        if (!teksAsli) { await reply('Nn... Mana teks yang mau diringkas?'); return true; }
        let chargedCost = 0;
        try {
            const access = resolveAkademikAccess();
            if (!access.allowed) { await reply(`Nn... ${access.reason}`); return true; }
            const cost = access.cost;
            if (!cekDanPotongLimit(senderId, cost)) { await reply(`Nn... Token habis. Butuh ${cost} limit.`); return true; }
            chargedCost = cost;

            const promptAI = `Buatkan ringkasan bullet points dari teks ini: "${teksAsli}"`;
            const hasilTeks = await prosesAkademikAI(promptAI);

            await reply(`*📑 HASIL RINGKASAN*\n\n${hasilTeks}`);
        } catch (error) {
            if (chargedCost > 0) kembalikanLimit(senderId, chargedCost);
            await reply('Nn... Gagal meringkas.');
        }
        return true;
    }

    // ==========================================
    // IDE SKRIPSI
    // ==========================================
    if (textLower.startsWith(',ide ')) {
        const jurusanTopik = textClean.substring(5).trim();
        if (!jurusanTopik) { await reply('Nn... Masukkan jurusan.'); return true; }
        let chargedCost = 0;
        try {
            const access = resolveAkademikAccess();
            if (!access.allowed) { await reply(`Nn... ${access.reason}`); return true; }
            const cost = access.cost;
            if (!cekDanPotongLimit(senderId, cost)) { await reply(`Nn... Token habis. Butuh ${cost} limit.`); return true; }
            chargedCost = cost;

            const promptAI = `Berikan 3 ide judul skripsi untuk jurusan "${jurusanTopik}" beserta fokus masalahnya.`;
            const hasilTeks = await prosesAkademikAI(promptAI);

            await reply(`*💡 REKOMENDASI PENELITIAN*\n\n${hasilTeks}`);
        } catch (error) {
            if (chargedCost > 0) kembalikanLimit(senderId, chargedCost);
            await reply('Nn... Generator ide error.');
        }
        return true;
    }

    // ==========================================
    // CEK DATA PDDIKTI KEMDIKBUD (,pddikti)
    // ==========================================
    if ([',pddikti', ',dikti', ',carimahasiswa'].some(p => textLower === p || textLower.startsWith(p + ' '))) {
        const rawArgs = textClean.replace(/^,(pddikti|dikti|carimahasiswa)\s*/i, '').trim();
        if (!rawArgs) {
            await reply('Nn... Masukkan nama/NIM yang ingin dicari di PDDIKTI.\n\nContoh:\n*,pddikti Gibran*\n*,pddikti all Gibran*\n*,pddikti mhs K1322045*\n*,pddikti dosen Budi*\n*,pddikti pt Universitas Gadjah Mada*');
            return true;
        }

        const parts = rawArgs.split(/\s+/);
        let mode = 'mhs';
        let querySearch = rawArgs;
        if (['all', 'mhs', 'mahasiswa', 'dosen', 'pt', 'prodi'].includes(parts[0].toLowerCase())) {
            mode = parts[0].toLowerCase() === 'mahasiswa' ? 'mhs' : parts[0].toLowerCase();
            querySearch = parts.slice(1).join(' ').trim();
        }

        if (!querySearch || querySearch.length < 3) {
            await reply('Nn... Kata kunci pencarian minimal 3 karakter.');
            return true;
        }

        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token limit kamu habis.'); return true; }

        await reply(`Nn... Menghubungi server PDDIKTI Kemdiktisaintek untuk kategori *${mode.toUpperCase()}* (*${querySearch}*)... ⏳`);
        try {
            const pathUrl = `/pencarian/${mode}/${encodeURIComponent(querySearch)}`;
            const apiBase = 'https://api-pddikti.kemdiktisaintek.go.id';
            const corsProxy = 'https://cors.rifkyshre.biz.id/';
            let data = null;

            try {
                const res = await axios.get(`${apiBase}${pathUrl}`, {
                    headers: {
                        'Accept': 'application/json',
                        'Origin': 'https://pddikti.kemdiktisaintek.go.id',
                        'Referer': 'https://pddikti.kemdiktisaintek.go.id/',
                        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/125.0.0.0'
                    },
                    timeout: 15000
                });
                data = res.data;
            } catch {
                const res = await axios.get(`${corsProxy}${apiBase}${pathUrl}`, {
                    headers: {
                        'Accept': 'application/json',
                        'X-Cors-Spoof-Origin': 'https://pddikti.kemdiktisaintek.go.id'
                    },
                    timeout: 20000
                });
                data = res.data;
            }

            if (mode === 'all' && data && typeof data === 'object' && !Array.isArray(data)) {
                const mhs = Array.isArray(data.mahasiswa) ? data.mahasiswa.slice(0, 3) : [];
                const dsn = Array.isArray(data.dosen) ? data.dosen.slice(0, 3) : [];
                const pt = Array.isArray(data.pt) ? data.pt.slice(0, 3) : [];
                const prd = Array.isArray(data.prodi) ? data.prodi.slice(0, 3) : [];
                if (!mhs.length && !dsn.length && !pt.length && !prd.length) {
                    kembalikanLimit(senderId);
                    await reply(`Nn... Tidak ditemukan data PDDIKTI dengan kata kunci *${querySearch}*.`);
                    return true;
                }
                let textOut = `🎓 *PDDIKTI SEARCH (ALL)*\nKata kunci: *${querySearch}*\n\n`;
                if (mhs.length) {
                    textOut += `👨‍🎓 *MAHASISWA:*\n` + mhs.map(m => `- ${m.nama} [${m.nim || '-'}] — ${m.nama_prodi || '-'}, ${m.nama_pt || '-'}`).join('\n') + `\n\n`;
                }
                if (dsn.length) {
                    textOut += `👨‍🏫 *DOSEN:*\n` + dsn.map(d => `- ${d.nama} [NIDN ${d.nidn || '-'}] — ${d.nama_prodi || '-'}, ${d.nama_pt || '-'}`).join('\n') + `\n\n`;
                }
                if (pt.length) {
                    textOut += `🏛️ *PERGURUAN TINGGI:*\n` + pt.map(p => `- ${p.nama || p.nama_pt} (${p.nama_singkat || p.sinkatan_pt || '-'})`).join('\n') + `\n\n`;
                }
                if (prd.length) {
                    textOut += `📚 *PRODI:*\n` + prd.map(p => `- ${p.nama || p.nama_prodi} @ ${p.nama_pt || '-'}`).join('\n') + `\n\n`;
                }
                textOut += `_Sumber data resmi PDDIKTI Kemdiktisaintek RI._`;
                await reply(textOut.trim());
                return true;
            }

            const results = Array.isArray(data) ? data : data?.data;
            if (!Array.isArray(results) || results.length === 0) {
                kembalikanLimit(senderId);
                await reply(`Nn... Tidak ditemukan data ${mode.toUpperCase()} dengan kata kunci *${querySearch}*.`);
                return true;
            }

            let textOut = `🎓 *PDDIKTI SEARCH (${mode.toUpperCase()})*\nKata kunci: *${querySearch}*\n\n`;
            for (let i = 0; i < Math.min(results.length, 6); i++) {
                const item = results[i];
                if (mode === 'mhs') {
                    textOut += `*${i + 1}. ${item.nama}*\n`;
                    textOut += `  NIM: ${item.nim || '-'}\n`;
                    textOut += `  Kampus: ${item.nama_pt || '-'} (${item.sinkatan_pt || '-'})\n`;
                    textOut += `  Prodi: ${item.nama_prodi || '-'}\n\n`;
                } else if (mode === 'dosen') {
                    textOut += `*${i + 1}. ${item.nama}*\n`;
                    textOut += `  NIDN: ${item.nidn || '-'}\n`;
                    textOut += `  Kampus: ${item.nama_pt || '-'}\n`;
                    textOut += `  Prodi: ${item.nama_prodi || '-'}\n\n`;
                } else if (mode === 'pt') {
                    textOut += `*${i + 1}. ${item.nama_pt || item.nama}*\n`;
                    textOut += `  Kode PT: ${item.kode_pt || item.kode || '-'}\n`;
                    textOut += `  Singkatan: ${item.nama_singkat || item.sinkatan_pt || '-'}\n\n`;
                } else if (mode === 'prodi') {
                    textOut += `*${i + 1}. ${item.nama_prodi || item.nama}*\n`;
                    textOut += `  Jenjang: ${item.jenjang || '-'}\n`;
                    textOut += `  Kampus: ${item.nama_pt || '-'}\n\n`;
                }
            }
            textOut += `_Sumber data resmi PDDIKTI Kemdiktisaintek RI._`;
            await reply(textOut);
        } catch (error) {
            console.error('[PDDIKTI] Error:', error.message);
            kembalikanLimit(senderId);
            await reply(
                `Nn... Server PDDIKTI Kemdiktisaintek sedang mengaktifkan proteksi reCAPTCHA v3 pada endpoint pencarian publik.\n\n` +
                `🔗 Cek langsung di portal resmi:\nhttps://pddikti.kemdiktisaintek.go.id/search/${encodeURIComponent(querySearch)}\n` +
                `_(Token limit Sensei telah dikembalikan utuh)_`
            );
        }
        return true;
    }

    // ==========================================
    // AI TEXT HUMANIZER (,humanize)
    // ==========================================
    if ([',humanize', ',humanizer', ',aihumanize', ',zerogpt'].some(p => textLower === p || textLower.startsWith(p + ' '))) {
        const textInline = textClean.replace(/^,(humanize|humanizer|aihumanize|zerogpt)\s*/i, '').trim();
        const textTarget = textInline || (isQuoted ? quotedText.trim() : '');

        if (!textTarget) {
            await reply('Nn... Mana teks yang ingin di-humanize? Format:\n*,humanize [teks AI]* atau balas chat teks dengan *,humanize*');
            return true;
        }

        let chargedCost = 0;
        try {
            const access = resolveAkademikAccess();
            if (!access.allowed) { await reply(`Nn... ${access.reason}`); return true; }
            const cost = access.cost;
            if (!cekDanPotongLimit(senderId, cost)) { await reply(`Nn... Token habis. Butuh ${cost} limit.`); return true; }
            chargedCost = cost;

            await reply('Nn... Mengonversi pola tulisan AI menjadi gaya penulisan manusia yang alami (Anti-AI Detector)... ⏳');

            let hasilTeks = '';
            // Coba API Nexray Humanizer (Referensi Elaina-MD humanizer.js) terlebih dahulu jika >= 50 karakter
            if (textTarget.length >= 50) {
                try {
                    const { data: nexRes } = await axios.get(`https://api.nexray.web.id/ai/humanizer?teks=${encodeURIComponent(textTarget)}`, {
                        timeout: 25000
                    });
                    if ((nexRes?.success || nexRes?.status) && nexRes?.result) {
                        hasilTeks = String(nexRes.result).trim();
                    }
                } catch {}
            }

            if (!hasilTeks) {
                const promptAI = `Tulis ulang teks berikut dalam bahasa Indonesia sehingga terkesan 100% ditulis oleh manusia asli dan lolos deteksi AI detector (seperti Turnitin/ZeroGPT).\nAturan:\n- Variasikan ritme dan panjang kalimat.\n- Hilangkan frasa klise robotik seperti "Dapat disimpulkan bahwa", "Secara keseluruhan", "Penting untuk dicatat".\n- Pertahankan argumen, esensi, dan fakta utama.\n- Gunakan bahasa yang wajar, santun, dan mengalir alami.\n\nTEKS:\n"${textTarget}"\n\nKeluarkan HANYA hasil penulisan ulangnya tanpa komentar atau pengantar.`;
                hasilTeks = await prosesAkademikAI(promptAI);
            }

            await reply(`✨ *HASIL HUMANISASI TEKS (BYPASS AI)*\n\n${hasilTeks}`);
        } catch (error) {
            if (chargedCost > 0) kembalikanLimit(senderId, chargedCost);
            await reply('Nn... Terjadi kesalahan pada modul humanizer.');
        }
        return true;
    }

    // ==========================================
    // BOT NULIS DI KERTAS BUKU FOLIO (,nulis)
    // ==========================================
    if ([',nulis', ',tulis'].some(p => textLower === p || textLower.startsWith(p + ' '))) {
        const textTarget = textClean.replace(/^,(nulis|tulis)\s*/i, '').trim() || (isQuoted ? quotedText.trim() : '');

        if (!textTarget) {
            await reply('Nn... Mana teks yang ingin ditulis di kertas buku? Format:\n*,nulis [teks]* atau balas chat dengan *,nulis*');
            return true;
        }

        if (textTarget.length > 800) {
            await reply('Nn... Teks terlalu panjang untuk 1 lembar kertas buku (maksimal 800 karakter).');
            return true;
        }

        if (!cekDanPotongLimit(senderId)) { await reply('Nn... Token limit kamu habis.'); return true; }

        await reply('Nn... Sedang menulis teks di lembaran kertas bergaris... ⏳');
        try {
            const width = 800;
            const height = 1000;

            // Word wrap
            const words = textTarget.split(' ');
            const lines = [];
            let currentLine = '';
            for (const word of words) {
                if ((currentLine + ' ' + word).length > 44) {
                    lines.push(currentLine);
                    currentLine = word;
                } else {
                    currentLine = currentLine ? currentLine + ' ' + word : word;
                }
            }
            if (currentLine) lines.push(currentLine);

            const now = new Date();
            const dateStr = `${now.getDate()}/${now.getMonth() + 1}/${now.getFullYear()}`;

            let svgLines = '';
            for (let y = 130; y <= 940; y += 30) {
                svgLines += `<line x1="60" y1="${y}" x2="740" y2="${y}" stroke="#99badd" stroke-width="1.2" opacity="0.6"/>`;
            }

            let svgText = '';
            lines.slice(0, 26).forEach((line, index) => {
                const y = 153 + (index * 30);
                const safeLine = line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
                svgText += `<text x="135" y="${y}" font-family="Comic Sans MS, cursive, sans-serif" font-size="16" fill="#1b2a47">${safeLine}</text>`;
            });

            const svg = `<svg width="${width}" height="${height}">
                <rect width="${width}" height="${height}" fill="#fbf9f3"/>
                <line x1="120" y1="70" x2="120" y2="950" stroke="#f28b82" stroke-width="2" opacity="0.8"/>
                ${svgLines}
                <text x="630" y="95" font-family="sans-serif" font-size="13" fill="#666">Tgl: ${dateStr}</text>
                ${svgText}
            </svg>`;

            const buffer = await sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();
            await sock.sendMessage(from, { image: buffer, caption: 'Nn... Ini dia lembaran tugas tulis tangannya, Sensei! ✍️' }, { quoted: msg });
        } catch (error) {
            console.error('[NULIS] Error:', error.message);
            kembalikanLimit(senderId);
            await reply('Nn... Gagal membuat tulisan di kertas.');
        }
        return true;
    }

    return false;
}

module.exports = { handle };
