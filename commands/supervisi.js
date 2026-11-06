// ==========================================
// COMMAND: SUPERVISI AKADEMIK (SENSEI-AI)
// Handler: !supervisi, !ceknilai, !podcast
// ==========================================
const axios = require('axios');
const { getCoreNumber } = require('../config/db');

function getSupervisiUrl() {
    return (process.env.SUPERVISI_WEB_URL || 'http://localhost:3000').replace(/\/+$/, '');
}

function getSupervisiSecret() {
    return process.env.SUPERVISI_SECRET_KEY || process.env.WEB_SECRET_KEY || '';
}

async function handle(ctx) {
    const { sock, msg, from, senderId, callTarget, textClean, textLower, reply } = ctx;

    // Normalisasi nomor HP pengirim (prioritaskan callTarget / core number)
    const rawNumber = callTarget || getCoreNumber(senderId) || senderId.split('@')[0];
    const cleanPhone = String(rawNumber).replace(/[^0-9]/g, '');

    // ==========================================
    // 1. COMMAND: !supervisi / !ceknilai
    // ==========================================
    if (['!supervisi', '!ceknilai', '!raporsupervisi', ',supervisi', ',ceknilai', ',raporsupervisi'].includes(textLower)) {
        const baseUrl = getSupervisiUrl();
        const secret = getSupervisiSecret();
        if (!secret) {
            await reply('⚠️ *Konfigurasi Belum Lengkap*\nSUPERVISI_SECRET_KEY atau WEB_SECRET_KEY belum diisi di .env server bot.');
            return true;
        }

        try {
            await sock.sendPresenceUpdate('composing', from);

            const res = await axios.get(`${baseUrl}/api/integrasi/shiroko/hasil/${cleanPhone}`, {
                headers: {
                    'x-api-key': secret,
                },
                timeout: 10000,
            });

            const data = res.data;
            const guru = data.guru || {};
            const hasil = data.hasilTerakhir;
            const tugasPending = data.tugasBelumSelesai || [];

            let responseText = `🌸 *[STATUS SUPERVISI AKADEMIK - SENSEI-AI]* 🌸\n\n`;
            responseText += `👤 *Nama:* ${guru.nama || 'Sensei'}\n`;
            responseText += `📚 *Mata Pelajaran:* ${guru.mapel || 'Umum'}\n`;
            responseText += `📱 *Nomor WA Terdaftar:* ${guru.nomorWA || cleanPhone}\n`;
            responseText += `────────────────────────────\n\n`;

            if (hasil) {
                const tgl = hasil.tanggal
                    ? new Date(hasil.tanggal).toLocaleDateString('id-ID', { dateStyle: 'full' })
                    : '-';
                responseText += `🏆 *Hasil Supervisi Terakhir:*\n`;
                responseText += `📋 *Instrumen:* ${hasil.instrumen}\n`;
                responseText += `📊 *Skor Total:* *${hasil.skorTotal}/100*\n`;
                responseText += `🌟 *Predikat:* *${hasil.predikat}*\n`;
                responseText += `📅 *Tanggal Penilaian:* ${tgl}\n\n`;

                if (hasil.kesimpulan) {
                    responseText += `💬 *Kesimpulan Evaluator AI:*\n_${hasil.kesimpulan}_\n\n`;
                }

                if (Array.isArray(hasil.saran) && hasil.saran.length > 0) {
                    responseText += `💡 *Rekomendasi Pengembangan:*\n`;
                    hasil.saran.forEach((s, idx) => {
                        responseText += `  ${idx + 1}. ${s}\n`;
                    });
                    responseText += `\n`;
                }

                if (hasil.podcastReady) {
                    responseText += `🎧 *Audio Podcast Tersedia!*\nKetik *!podcast* untuk mendengarkan ulasan suara podcast dari Shiroko Sensei-AI. ✨\n\n`;
                } else {
                    responseText += `ℹ️ _Audio podcast belum di-generate oleh admin/sistem._\n\n`;
                }
            } else {
                responseText += `ℹ️ *Belum ada riwayat hasil supervisi yang selesai dinilai.*\n\n`;
            }

            if (tugasPending.length > 0) {
                responseText += `⏳ *Instrumen Supervisi Aktif (${tugasPending.length}):*\n`;
                tugasPending.forEach((t, idx) => {
                    const tenggatStr = t.tenggat
                        ? new Date(t.tenggat).toLocaleDateString('id-ID', { dateStyle: 'medium' })
                        : '-';
                    responseText += `  ${idx + 1}. *${t.judul}* (Tenggat: ${tenggatStr})\n`;
                });
                responseText += `\n_Silakan isi jawaban instrumen melalui Dashboard Web Supervisi sebelum batas tenggat berakhir._\n`;
            } else {
                responseText += `✅ *Semua tugas instrumen supervisi telah tuntas.* Bagus sekali Sensei!\n`;
            }

            await reply(responseText);
            return true;
        } catch (err) {
            if (err.response?.status === 404) {
                await reply(
                    `❌ *Nn... Guru Tidak Ditemukan*\n\nNomor WhatsApp Sensei (*${cleanPhone}*) belum terdaftar dalam sistem Supervisi Akademik Sensei-AI.\n\nHarap hubungi Admin Sekolah untuk mendaftarkan atau memperbarui nomor WhatsApp Sensei di data profil guru.`
                );
                return true;
            }

            if (err.response?.status === 401) {
                await reply(`⚠️ *Nn... Akses Ditolak*\nSecret key bot tidak cocok dengan pengaturan server Supervisi.`);
                return true;
            }

            console.error('🚨 [SUPERVISI ERROR]:', err.message);
            await reply(
                `⚠️ *Nn... Server Supervisi Tidak Merespons*\nTidak dapat terhubung ke sistem web supervisi (${baseUrl}). Pastikan web server supervisi sudah aktif.`
            );
            return true;
        }
    }

    // ==========================================
    // 2. COMMAND: !podcast / !podcast_supervisi
    // ==========================================
    if (['!podcast', '!podcast_supervisi', '!audiosupervisi', ',podcast', ',podcast_supervisi', ',audiosupervisi'].includes(textLower)) {
        const baseUrl = getSupervisiUrl();
        const secret = getSupervisiSecret();
        if (!secret) {
            await reply('⚠️ *Konfigurasi Belum Lengkap*\nSUPERVISI_SECRET_KEY atau WEB_SECRET_KEY belum diisi di .env server bot.');
            return true;
        }

        try {
            await reply(`Nn... Sedang mengambil rekaman audio podcast supervisi dari server Sensei-AI, tunggu sebentar ya... ⏳`);
            await sock.sendPresenceUpdate('recording', from);

            const res = await axios.post(
                `${baseUrl}/api/integrasi/shiroko/kirim-podcast`,
                { nomorWA: cleanPhone },
                {
                    headers: {
                        'x-api-key': secret,
                    },
                    timeout: 25000,
                }
            );

            const { audioBase64, mimeType, caption, fileName } = res.data;
            if (!audioBase64) {
                await reply('❌ File audio podcast tidak ditemukan pada respons server.');
                return true;
            }

            const audioBuffer = Buffer.from(audioBase64, 'base64');

            // Kirim file audio sebagai Voice Note (PTT)
            try {
                await sock.sendMessage(from, {
                    audio: audioBuffer,
                    mimetype: 'audio/mp4',
                    ptt: true,
                }, { quoted: msg });
            } catch (sendErr) {
                // Fallback kirim sebagai file dokumen jika voice note ditolak
                await sock.sendMessage(from, {
                    document: audioBuffer,
                    mimetype: mimeType || 'audio/mpeg',
                    fileName: fileName || 'podcast-evaluasi-supervisi.mp3',
                    caption: caption || '🎧 Podcast Evaluasi Supervisi Guru',
                }, { quoted: msg });
            }

            if (caption) {
                await reply(caption);
            }

            return true;
        } catch (err) {
            if (err.response?.status === 404) {
                const errMsg = err.response?.data?.error || 'Audio podcast belum tersedia.';
                await reply(`❌ *Nn... Podcast Belum Tersedia*\n\n${errMsg}\nPastikan instrumen supervisi Sensei telah selesai dievaluasi oleh AI dan podcast telah di-generate di web.`);
                return true;
            }

            if (err.response?.status === 401) {
                await reply(`⚠️ *Nn... Akses Ditolak*\nSecret key bot tidak cocok dengan pengaturan server Supervisi.`);
                return true;
            }

            console.error('🚨 [PODCAST SUPERVISI ERROR]:', err.message);
            await reply(
                `⚠️ *Nn... Gagal Mengambil Podcast*\nTidak dapat mengunduh audio podcast dari server web supervisi (${baseUrl}). Pastikan web server supervisi sudah aktif.`
            );
            return true;
        }
    }

    return false;
}

module.exports = { handle };
