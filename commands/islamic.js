// ==========================================
// COMMAND: ISLAMIC SUITE — Al-Quran, Tafsir, Murottal, Asmaul Husna, Doa, Niat Sholat, Kisah Nabi
// ==========================================
const { requestWithGuard } = require('../utils/scraper-runner');
const { handleUserError } = require('../utils/error-handler');

const ASMAUL_HUSNA = [
    ['Ar-Rahman', 'Yang Maha Pengasih'], ['Ar-Rahim', 'Yang Maha Penyayang'], ['Al-Malik', 'Yang Maha Merajai'],
    ['Al-Quddus', 'Yang Maha Suci'], ['As-Salam', 'Yang Maha Memberi Kesejahteraan'], ['Al-Mu\'min', 'Yang Maha Memberi Keamanan'],
    ['Al-Muhaimin', 'Yang Maha Pemelihara'], ['Al-Aziz', 'Yang Maha Perkasa'], ['Al-Jabbar', 'Yang Maha Memaksa/Kehendak'],
    ['Al-Mutakabbir', 'Yang Maha Megah'], ['Al-Khaliq', 'Yang Maha Pencipta'], ['Al-Bari\'', 'Yang Maha Melepaskan'],
    ['Al-Mushawwir', 'Yang Maha Membentuk Rupa'], ['Al-Ghaffar', 'Yang Maha Pengampun'], ['Al-Qahhar', 'Yang Maha Menundukkan'],
    ['Al-Wahhab', 'Yang Maha Pemberi Karunia'], ['Ar-Razzaq', 'Yang Maha Pemberi Rezeki'], ['Al-Fattah', 'Yang Maha Pembuka Rahmat'],
    ['Al-Alim', 'Yang Maha Mengetahui'], ['Al-Qabidh', 'Yang Maha Menyempitkan'], ['Al-Basith', 'Yang Maha Melapangkan'],
    ['Al-Khafidh', 'Yang Maha Merendahkan'], ['Ar-Rafi\'', 'Yang Maha Meninggikan'], ['Al-Mu\'izz', 'Yang Maha Memuliakan'],
    ['Al-Mudzill', 'Yang Maha Menghinakan'], ['As-Sami\'', 'Yang Maha Mendengar'], ['Al-Bashir', 'Yang Maha Melihat'],
    ['Al-Hakam', 'Yang Maha Menetapkan'], ['Al-Adl', 'Yang Maha Adil'], ['Al-Lathif', 'Yang Maha Lembut'],
    ['Al-Khabir', 'Yang Maha Mengenal'], ['Al-Halim', 'Yang Maha Penyantun'], ['Al-Azhim', 'Yang Maha Agung'],
    ['Al-Ghafur', 'Yang Maha Pengampun'], ['Asy-Syakur', 'Yang Maha Pembalas Budi'], ['Al-Aliyy', 'Yang Maha Tinggi'],
    ['Al-Kabir', 'Yang Maha Besar'], ['Al-Hafizh', 'Yang Maha Memelihara'], ['Al-Muqit', 'Yang Maha Pemberi Kecukupan'],
    ['Al-Hasib', 'Yang Maha Membuat Perhitungan'], ['Al-Jalil', 'Yang Maha Luhur'], ['Al-Karim', 'Yang Maha Pemurah'],
    ['Ar-Raqib', 'Yang Maha Mengawasi'], ['Al-Mujib', 'Yang Maha Mengabulkan'], ['Al-Wasi\'', 'Yang Maha Luas'],
    ['Al-Hakim', 'Yang Maha Bijaksana'], ['Al-Wadud', 'Yang Maha Mengasihi'], ['Al-Majid', 'Yang Maha Mulia'],
    ['Al-Ba\'its', 'Yang Maha Membangkitkan'], ['Asy-Syahid', 'Yang Maha Menyaksikan'], ['Al-Haqq', 'Yang Maha Benar'],
    ['Al-Wakil', 'Yang Maha Memelihara'], ['Al-Qawiyy', 'Yang Maha Kuat'], ['Al-Matin', 'Yang Maha Kokoh'],
    ['Al-Waliyy', 'Yang Maha Melindungi'], ['Al-Hamid', 'Yang Maha Terpuji'], ['Al-Muhshi', 'Yang Maha Menghitung'],
    ['Al-Mubdi\'', 'Yang Maha Memulai'], ['Al-Mu\'id', 'Yang Maha Mengembalikan'], ['Al-Muhyi', 'Yang Maha Menghidupkan'],
    ['Al-Mumit', 'Yang Maha Mematikan'], ['Al-Hayyu', 'Yang Maha Hidup'], ['Al-Qayyum', 'Yang Maha Mandiri'],
    ['Al-Wajid', 'Yang Maha Penemu'], ['Al-Majid', 'Yang Maha Mulia'], ['Al-Wahid', 'Yang Maha Tunggal'],
    ['Al-Ahad', 'Yang Maha Esa'], ['Ash-Shamad', 'Yang Maha Dibutuhkan'], ['Al-Qadir', 'Yang Maha Menentukan'],
    ['Al-Muqtadir', 'Yang Maha Berkuasa'], ['Al-Muqaddim', 'Yang Maha Mendahulukan'], ['Al-Mu\'akhkhir', 'Yang Maha Mengakhirkan'],
    ['Al-Awwal', 'Yang Maha Awal'], ['Al-Akhir', 'Yang Maha Akhir'], ['Azh-Zhahir', 'Yang Maha Nyata'],
    ['Al-Bathin', 'Yang Maha Ghaib'], ['Al-Wali', 'Yang Maha Memerintah'], ['Al-Muta\'ali', 'Yang Maha Tinggi'],
    ['Al-Barr', 'Yang Maha Penderma'], ['At-Tawwab', 'Yang Maha Penerima Tobat'], ['Al-Muntaqim', 'Yang Maha Pemberi Balasan'],
    ['Al-Afuww', 'Yang Maha Pemaaf'], ['Ar-Ra\'uf', 'Yang Maha Pengasuh'], ['Malikul-Mulk', 'Yang Maha Penguasa Kerajaan'],
    ['Dzul-Jalali wal-Ikram', 'Pemilik Kebesaran dan Kemuliaan'], ['Al-Muqsith', 'Yang Maha Pemberi Keadilan'], ['Al-Jami\'', 'Yang Maha Mengumpulkan'],
    ['Al-Ghaniyy', 'Yang Maha Kaya'], ['Al-Mughni', 'Yang Maha Pemberi Kekayaan'], ['Al-Mani\'', 'Yang Maha Mencegah'],
    ['Adh-Dharr', 'Yang Maha Penimpa Kemudaratan'], ['An-Nafi\'', 'Yang Maha Memberi Manfaat'], ['An-Nur', 'Yang Maha Bercahaya'],
    ['Al-Hadi', 'Yang Maha Pemberi Petunjuk'], ['Al-Badi\'', 'Yang Maha Pencipta yang Tiada Bandingnya'], ['Al-Baqi', 'Yang Maha Kekal'],
    ['Al-Warits', 'Yang Maha Pewaris'], ['Ar-Rasyid', 'Yang Maha Pandai'], ['Ash-Shabur', 'Yang Maha Sabar']
];

const DOA_HARIAN = [
    { judul: 'Doa Sebelum Makan', arab: 'اَللّٰهُمَّ بَارِكْ لَنَا فِيْمَا رَزَقْتَنَا وَقِنَا عَذَابَ النَّارِ', latin: 'Allaahumma baarik lanaa fiimaa razaqtanaa wa qinaa adzaaban-naar.', arti: 'Ya Allah, berkahilah kami dalam rezeki yang telah Engkau berikan kepada kami dan peliharalah kami dari siksa api neraka.' },
    { judul: 'Doa Sesudah Makan', arab: 'اَلْحَمْدُ لِلّٰهِ الَّذِيْ اَطْعَمَنَا وَسَقَانَا وَجَعَلَنَا مِنَ الْمُسْلِمِيْنَ', latin: 'Alhamdulillaahil-ladzii ath-amanaa wa saqaanaa wa ja-alanaa minal muslimiin.', arti: 'Segala puji bagi Allah yang telah memberi kami makan dan minum serta menjadikan kami termasuk golongan orang muslim.' },
    { judul: 'Doa Sebelum Tidur', arab: 'بِسْمِكَ اللّٰهُمَّ اَحْيَا وَبِسْمِكَ اَمُوْتُ', latin: 'Bismika Allaahumma ahyaa wa bismika amuut.', arti: 'Dengan nama-Mu ya Allah aku hidup dan dengan nama-Mu aku mati.' },
    { judul: 'Doa Bangun Tidur', arab: 'اَلْحَمْدُ لِلّٰهِ الَّذِيْ اَحْيَانَا بَعْدَ مَا اَمَاتَنَا وَاِلَيْهِ النُّشُوْرُ', latin: 'Alhamdulillaahil-ladzii ahyaanaa ba-da maa amaatanaa wa ilaihin-nusyuur.', arti: 'Segala puji bagi Allah yang telah menghidupkan kami sesudah mati dan hanya kepada-Nya kami dikembalikan.' },
    { judul: 'Doa Keluar Rumah', arab: 'بِسْمِ اللّٰهِ تَوَكَّلْتُ عَلَى اللّٰهِ لَا حَوْلَ وَلَا قُوَّةَ اِلَّا بِاللّٰهِ', latin: 'Bismillaahi tawakkaltu alallaahi laa haula wa laa quwwata illaa billaah.', arti: 'Dengan nama Allah, aku bertawakkal kepada Allah, tiada daya dan kekuatan melainkan dengan pertolongan Allah.' },
    { judul: 'Doa Sebelum Belajar', arab: 'رَبِّ زِدْنِيْ عِلْمًا وَارْزُقْنِيْ فَهْمًا', latin: 'Rabbi zidnii ilmaa warzuqnii fahmaa.', arti: 'Ya Tuhanku, tambahkanlah kepadaku ilmu dan berilah aku kefahaman yang baik.' },
    { judul: 'Doa Kebaikan Dunia Akhirat', arab: 'رَبَّنَا آتِنَا فِي الدُّنْيَا حَسَنَةً وَفِي الآخِرَةِ حَسَنَةً وَقِنَا عَذَابَ النَّارِ', latin: 'Rabbanaa aatinaa fid-dunyaa hasanatan wa fil-aakhirati hasanatan wa qinaa adzaaban-naar.', arti: 'Ya Tuhan kami, berilah kami kebaikan di dunia dan kebaikan di akhirat serta lindungilah kami dari azab neraka.' }
];

const NIAT_SHOLAT = {
    subuh: 'أُصَلِّي فَرْضَ الصُّبْحِ رَكْعَتَيْنِ مُسْتَقْبِلَ الْقِبْلَةِ أَدَاءً لِلَّهِ تَعَالَى\nLatin: Ushalli fardhash-shubhi rak-ataini mustaqbilal qiblati adaa-an lillaahi ta-aalaa.\nArti: Aku berniat sholat fardhu Subuh dua rakaat menghadap kiblat karena Allah Ta-ala.',
    dzuhur: 'أُصَلِّي فَرْضَ الظُّهْرِ أَرْبَعَ رَكَعَاتٍ مُسْتَقْبِلَ الْقِبْلَةِ أَدَاءً لِلَّهِ تَعَالَى\nLatin: Ushalli fardhazh-zhuhri arba-a raka-aatin mustaqbilal qiblati adaa-an lillaahi ta-aalaa.',
    ashar: 'أُصَلِّي فَرْضَ الْعَصْرِ أَرْبَعَ رَكَعَاتٍ مُسْتَقْبِلَ الْقِبْلَةِ أَدَاءً لِلَّهِ تَعَالَى\nLatin: Ushalli fardhal-ashri arba-a raka-aatin mustaqbilal qiblati adaa-an lillaahi ta-aalaa.',
    maghrib: 'أُصَلِّي فَرْضَ الْمَغْرِبِ ثَلاثَ رَكَعَاتٍ مُسْتَقْبِلَ الْقِبْلَةِ أَدَاءً لِلَّهِ تَعَالَى\nLatin: Ushalli fardhal-maghribi tsalaatsa raka-aatin mustaqbilal qiblati adaa-an lillaahi ta-aalaa.',
    isya: 'أُصَلِّي فَرْضَ الْعِشَاءِ أَرْبَعَ رَكَعَاتٍ مُسْتَقْبِلَ الْقِبْلَةِ أَدَاءً لِلَّهِ تَعَالَى\nLatin: Ushalli fardhal-isyaa-i arba-a raka-aatin mustaqbilal qiblati adaa-an lillaahi ta-aalaa.'
};

const KISAH_NABI = {
    adam: 'Nabi Adam AS adalah manusia dan nabi pertama yang diciptakan Allah SWT dari tanah. Allah mengajarkan nama-nama segala sesuatu kepada beliau dan menempatkannya di surga bersama Hawa sebelum diturunkan ke bumi sebagai khalifah.',
    nuh: 'Nabi Nuh AS berdakwah selama 950 tahun mengajak kaumnya menyembah Allah. Atas perintah Allah, beliau membuat bahtera besar yang menyelamatkan orang-orang beriman dan pasangan hewan saat banjir besar melanda.',
    ibrahim: 'Nabi Ibrahim AS dikenal sebagai Khalilullah (kekasih Allah) dan bapak para nabi. Beliau teguh menentang penyembahan berhala Raja Namrud, selamat dari kobaran api, serta bersama Nabi Ismail AS meninggikan fondasi Ka\'bah.',
    musa: 'Nabi Musa AS diutus menghadapi Fir\'aun yang zalim di Mesir. Dengan mukjizat tongkat yang membelah Laut Merah, beliau menyelamatkan Bani Israil dan menerima Kitab Taurat di Bukit Sinai.',
    isa: 'Nabi Isa AS lahir tanpa ayah atas kehendak Allah melalui Maryam yang suci. Beliau diberi Kitab Injil serta mukjizat berbicara saat bayi, menyembuhkan orang sakit, dan menghidupkan orang mati atas izin Allah.',
    muhammad: 'Nabi Muhammad SAW adalah nabi terakhir (Khatamul Anbiya) yang menerima wahyu Al-Quran di Gua Hira pada usia 40 tahun. Beliau berdakwah di Makkah dan Madinah dengan akhlak mulia sebagai rahmatan lil \'alamin.'
};

async function fetchSurah(surahNo) {
    const res = await requestWithGuard(`https://equran.id/api/v2/surat/${surahNo}`, { timeout: 12000 });
    return res.data?.data;
}

async function fetchTafsir(surahNo) {
    const res = await requestWithGuard(`https://equran.id/api/v2/tafsir/${surahNo}`, { timeout: 12000 });
    return res.data?.data;
}

async function resolveSurahNumber(input) {
    const clean = String(input || '').trim().toLowerCase();
    if (/^\d+$/.test(clean)) return Number(clean);
    const listRes = await requestWithGuard('https://equran.id/api/v2/surat', { timeout: 12000 });
    const list = listRes.data?.data || [];
    const match = list.find(s => s.namaLatin.toLowerCase().includes(clean));
    return match ? match.nomor : null;
}

async function handle(ctx) {
    const { sock, msg, from, textClean, textLower, reply } = ctx;
    const parts = textClean.split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const args = parts.slice(1);

    if ([',alquran', ',quran'].includes(cmd)) {
        if (!args.length) {
            await reply('📖 Format: *,alquran <nomor/nama surah> [ayat]*\nContoh: *,alquran 1*, *,alquran al-ikhlas*, *,alquran 2 255*');
            return true;
        }
        try {
            const lastNum = args.length >= 2 && /^\d+$/.test(args[args.length - 1]) ? Number(args.pop()) : null;
            const surahQuery = args.join(' ');
            const surahNo = await resolveSurahNumber(surahQuery);
            if (!surahNo || surahNo < 1 || surahNo > 114) {
                await reply('Surah tidak ditemukan (nomor 1 - 114 atau tulis nama surah).');
                return true;
            }
            const surah = await fetchSurah(surahNo);
            if (!surah) { await reply('Gagal mengambil data Al-Quran.'); return true; }

            if (lastNum) {
                const ayat = surah.ayat?.find(a => a.nomorAyat === lastNum);
                if (!ayat) { await reply(`Ayat ${lastNum} tidak ada di Surah ${surah.namaLatin} (${surah.jumlahAyat} ayat).`); return true; }
                await reply(`📖 *QS. ${surah.namaLatin} (${surah.nomor}): Ayat ${ayat.nomorAyat}*\n\n${ayat.teksArab}\n\n_${ayat.teksLatin}_\n\n*Artinya:* ${ayat.teksIndonesia}`);
                return true;
            }

            const preview = (surah.ayat || []).slice(0, 5).map(a => `*${a.nomorAyat}.* ${a.teksArab}\n_${a.teksIndonesia}_`).join('\n\n');
            await reply(`📖 *QS. ${surah.namaLatin} (${surah.arti})* — ${surah.jumlahAyat} Ayat (${surah.tempatTurun})\n\n${preview}${surah.jumlahAyat > 5 ? `\n\n_Menampilkan 5 ayat pertama. Ketik *,alquran ${surah.nomor} <ayat>* untuk ayat tertentu._` : ''}`);
        } catch (err) {
            await reply(handleUserError('ISLAMIC:ALQURAN', err, '❌ Gagal mengambil data Al-Quran saat ini. Silakan coba lagi nanti.', { allowSafeMessage: true }));
        }
        return true;
    }

    if (cmd === ',murottal') {
        const q = args.join(' ').trim();
        if (!q) { await reply('🎧 Format: *,murottal <nomor/nama surah>*'); return true; }
        try {
            const surahNo = await resolveSurahNumber(q);
            if (!surahNo) { await reply('Surah tidak ditemukan.'); return true; }
            const surah = await fetchSurah(surahNo);
            const audioUrl = surah?.audioFull?.['05'] || Object.values(surah?.audioFull || {})[0];
            if (!audioUrl) { await reply('Audio murottal tidak tersedia untuk surah ini.'); return true; }
            await reply(`🎧 Mengirim murottal *QS. ${surah.namaLatin}*...`);
            await sock.sendMessage(from, { audio: { url: audioUrl }, mimetype: 'audio/mpeg', ptt: false }, { quoted: msg });
        } catch (err) {
            await reply(handleUserError('ISLAMIC:MUROTTAL', err, '❌ Gagal memuat audio murottal saat ini. Silakan coba lagi nanti.', { allowSafeMessage: true }));
        }
        return true;
    }

    if (cmd === ',tafsir') {
        if (args.length < 2) { await reply('📚 Format: *,tafsir <surah> <ayat>*\nContoh: *,tafsir 1 1*'); return true; }
        try {
            const ayatNo = Number(args[args.length - 1]);
            const surahNo = await resolveSurahNumber(args.slice(0, -1).join(' '));
            if (!surahNo || !ayatNo) { await reply('Surah atau nomor ayat tidak valid.'); return true; }
            const data = await fetchTafsir(surahNo);
            const item = data?.tafsir?.find(t => t.ayat === ayatNo);
            if (!item) { await reply('Tafsir ayat tidak ditemukan.'); return true; }
            await reply(`📚 *TAFSIR QS. ${data.namaLatin}: ${ayatNo}*\n\n${item.teks.slice(0, 3500)}`);
        } catch (err) {
            await reply(handleUserError('ISLAMIC:TAFSIR', err, '❌ Gagal mengambil tafsir saat ini. Silakan coba lagi nanti.', { allowSafeMessage: true }));
        }
        return true;
    }

    if (cmd === ',asmaulhusna') {
        const idx = Number(args[0]);
        if (idx >= 1 && idx <= 99) {
            const [name, meaning] = ASMAUL_HUSNA[idx - 1];
            await reply(`✨ *Asmaul Husna #${idx}*\n\n*${name}*\nArtinya: _${meaning}_`);
            return true;
        }
        const lines = ['✨ *99 ASMAUL HUSNA*', ''];
        ASMAUL_HUSNA.forEach(([name, meaning], i) => {
            lines.push(`${i + 1}. *${name}* — ${meaning}`);
        });
        await reply(lines.join('\n'));
        return true;
    }

    if (cmd === ',doaharian') {
        const q = args.join(' ').trim().toLowerCase();
        const found = q
            ? DOA_HARIAN.filter(d => d.judul.toLowerCase().includes(q) || d.arti.toLowerCase().includes(q))
            : DOA_HARIAN;
        if (!found.length) {
            await reply(`🤲 Doa "${q}" tidak ditemukan. Daftar tersedia:\n${DOA_HARIAN.map(d => `• ${d.judul}`).join('\n')}`);
            return true;
        }
        const pick = q ? found[0] : DOA_HARIAN[Math.floor(Math.random() * DOA_HARIAN.length)];
        const listNote = !q ? `\n\n_Ketik *,doaharian <kata>* untuk cari spesifik (${DOA_HARIAN.map(d => d.judul.replace('Doa ', '')).join(', ')})._` : '';
        await reply(`🤲 *${pick.judul}*\n\n${pick.arab}\n\n_${pick.latin}_\n\n*Artinya:* ${pick.arti}${listNote}`);
        return true;
    }

    if (cmd === ',niatsholat') {
        const key = (args[0] || '').toLowerCase();
        if (key && NIAT_SHOLAT[key]) {
            await reply(`🕌 *NIAT SHOLAT ${key.toUpperCase()}*\n\n${NIAT_SHOLAT[key]}`);
            return true;
        }
        const all = Object.entries(NIAT_SHOLAT).map(([k, v]) => `*${k.toUpperCase()}*\n${v}`).join('\n\n');
        await reply(`🕌 *KUMPULAN NIAT SHOLAT FARDHU*\n\n${all}`);
        return true;
    }

    if (cmd === ',bacaansholat') {
        await reply([
            '🕌 *PANDUAN RINGKAS BACAAN SHOLAT*',
            '',
            '1. *Takbiratul Ihram:* Allaahu Akbar',
            '2. *Doa Iftitah:* Allaahu akbar kabiiraa walhamdulillaahi katsiiraa wa subhaanallaahi bukrataw-wa ashiilaa...',
            '3. *Al-Fatihah* + Surat Pendek',
            '4. *Ruku:* Subhaana rabbiyal azhiimi wa bihamdih (3x)',
            '5. *I\'tidal:* Sami\'allaahu liman hamidah — Rabbanaa lakal hamdu',
            '6. *Sujud:* Subhaana rabbiyal a\'laa wa bihamdih (3x)',
            '7. *Duduk di antara 2 sujud:* Rabbighfirlii warhamnii wajburnii warfa\'nii warzuqnii wahdinii wa \'aafinii wa\'fu \'annii',
            '8. *Tasyahud Akhir & Shalawat* lalu *Salam*.'
        ].join('\n'));
        return true;
    }

    if (cmd === ',kisahnabi') {
        const q = args.join(' ').trim().toLowerCase();
        if (q && KISAH_NABI[q]) {
            await reply(`📜 *KISAH NABI ${q.toUpperCase()} AS*\n\n${KISAH_NABI[q]}`);
            return true;
        }
        await reply(`📜 *KISAH PARA NABI*\n\nPilih salah satu dengan perintah:\n${Object.keys(KISAH_NABI).map(n => `• *,kisahnabi ${n}*`).join('\n')}`);
        return true;
    }

    return false;
}

module.exports = { handle, ASMAUL_HUSNA, DOA_HARIAN };
