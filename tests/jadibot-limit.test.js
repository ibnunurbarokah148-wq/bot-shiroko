const assert = require('assert');
const { initDatabase, flushPendingSave } = require('../config/database');
const {
    dbLimit,
    dbJadibot,
    cekDanPotongLimit,
    kembalikanLimit,
    runWithLimitContext,
    getJadibotLicense,
    hasActiveJadibotLicense,
    activateJadibotLicense,
    updateJadibotMetadata,
    setJadibotLimitMode,
    resetDailyJadibotLimits
} = require('../config/db');
const { JATAH_HARIAN, JATAH_HARIAN_JADIBOT } = require('../config/constants');
const jadibotCmd = require('../commands/jadibot');
const generalCmd = require('../commands/general');

async function run() {
    await initDatabase();

    const ownerLid = '999000111222333@lid';
    const ownerCore = '999000111222333';
    const ownerPhone = '62899000111222';
    const ownerPhoneJid = `${ownerPhone}@s.whatsapp.net`;
    const pairedBotNumber = '62899000999888';
    const wrongBotNumber = '62899000777666';
    const guestJid = '62899000555444@s.whatsapp.net';
    const legacyKey = '999000444555';
    const expiredKey = '999000666777';

    const cleanup = () => {
        delete dbJadibot[ownerCore];
        delete dbJadibot[legacyKey];
        delete dbJadibot[expiredKey];
        delete dbLimit[ownerLid];
        delete dbLimit[ownerPhoneJid];
        delete dbLimit[guestJid];
    };

    cleanup();

    try {
        // 1. Aktivasi lisensi baru memberi 150 token/hari khusus Jadibot
        const activated = activateJadibotLicense(ownerCore, 30 * 24 * 60 * 60 * 1000, {
            botNumber: pairedBotNumber,
            ownerIds: [ownerLid, ownerPhone]
        });
        assert.strictEqual(activated.isActive, true, 'Lisensi jadibot baru harus aktif.');
        assert.strictEqual(activated.dailyLimit, JATAH_HARIAN_JADIBOT, 'Daily limit jadibot harus 150.');
        assert.strictEqual(activated.limitBalance, JATAH_HARIAN_JADIBOT, 'Saldo awal kuota jadibot harus 150.');
        assert.strictEqual(activated.limitMode, 'public', 'Mode default kuota jadibot harus public.');
        assert.strictEqual(hasActiveJadibotLicense(ownerLid), true, 'Cek lisensi via LID harus aktif.');
        assert.strictEqual(hasActiveJadibotLicense(ownerPhoneJid), true, 'Cek lisensi via nomor WA pemilik harus aktif.');

        // 2. Kompatibilitas data lama (timestamp angka biasa)
        dbJadibot[legacyKey] = Date.now() + 86400000;
        const legacyLicense = getJadibotLicense(legacyKey);
        assert.strictEqual(legacyLicense.isActive, true, 'Entri legacy timestamp harus terbaca aktif.');
        assert.strictEqual(legacyLicense.dailyLimit, JATAH_HARIAN_JADIBOT, 'Entri legacy harus otomatis mendapat 150/hari.');
        assert.strictEqual(legacyLicense.limitBalance, JATAH_HARIAN_JADIBOT, 'Entri legacy harus punya saldo 150.');

        // 3. Isolasi Bot Utama: limit khusus Jadibot TIDAK boleh terpakai di Bot Utama
        dbLimit[ownerPhoneJid] = JATAH_HARIAN;
        assert.strictEqual(cekDanPotongLimit(ownerPhoneJid, 3), true, 'Pemotongan di bot utama harus berhasil.');
        assert.strictEqual(dbLimit[ownerPhoneJid], JATAH_HARIAN - 3, 'Bot utama harus memotong limit pribadi.');
        assert.strictEqual(getJadibotLicense(ownerCore).limitBalance, JATAH_HARIAN_JADIBOT, 'Kuota khusus Jadibot tidak boleh berkurang di bot utama.');

        // 4. Di nomor Jadibot yang ter-pairing (mode public): pemilik & tamu memakai kuota khusus Jadibot
        await runWithLimitContext({
            isJadibot: true,
            jadibotKey: ownerCore,
            botNumber: pairedBotNumber,
            senderId: ownerPhoneJid,
            callTarget: ownerPhone
        }, async () => {
            assert.strictEqual(cekDanPotongLimit(ownerPhoneJid, 5), true);
            assert.strictEqual(getJadibotLicense(ownerCore).limitBalance, JATAH_HARIAN_JADIBOT - 5, 'Pemilik di nomor Jadibot harus memotong kuota Jadibot.');
            assert.strictEqual(dbLimit[ownerPhoneJid], JATAH_HARIAN - 3, 'Limit pribadi pemilik tidak boleh berkurang selama kuota Jadibot cukup.');
        });

        dbLimit[guestJid] = JATAH_HARIAN;
        await runWithLimitContext({
            isJadibot: true,
            jadibotKey: ownerCore,
            botNumber: pairedBotNumber,
            senderId: guestJid,
            callTarget: '62899000555444'
        }, async () => {
            assert.strictEqual(cekDanPotongLimit(guestJid, 4), true);
            assert.strictEqual(getJadibotLicense(ownerCore).limitBalance, JATAH_HARIAN_JADIBOT - 9, 'Mode public: tamu di nomor Jadibot memakai kuota Jadibot.');
            assert.strictEqual(dbLimit[guestJid], JATAH_HARIAN, 'Limit pribadi tamu tidak terpotong saat kuota Jadibot cukup.');
        });

        // 5. Nomor bot berbeda (mismatch) TIDAK boleh memakai kuota khusus Jadibot
        await runWithLimitContext({
            isJadibot: true,
            jadibotKey: ownerCore,
            botNumber: wrongBotNumber,
            senderId: ownerPhoneJid,
            callTarget: ownerPhone
        }, async () => {
            assert.strictEqual(cekDanPotongLimit(ownerPhoneJid, 2), true);
            assert.strictEqual(getJadibotLicense(ownerCore).limitBalance, JATAH_HARIAN_JADIBOT - 9, 'Nomor bot yang tidak cocok tidak boleh memakai kuota Jadibot.');
            assert.strictEqual(dbLimit[ownerPhoneJid], JATAH_HARIAN - 5, 'Harus jatuh ke limit pribadi jika nomor bot tidak cocok.');
        });

        // 6. Mode OWNER: hanya pemilik lisensi yang memakai kuota Jadibot, tamu memakai limit pribadi
        setJadibotLimitMode(ownerLid, 'owner');
        assert.strictEqual(getJadibotLicense(ownerCore).limitMode, 'owner');

        await runWithLimitContext({
            isJadibot: true,
            jadibotKey: ownerCore,
            botNumber: pairedBotNumber,
            senderId: guestJid,
            callTarget: '62899000555444'
        }, async () => {
            assert.strictEqual(cekDanPotongLimit(guestJid, 2), true);
            assert.strictEqual(getJadibotLicense(ownerCore).limitBalance, JATAH_HARIAN_JADIBOT - 9, 'Mode owner: tamu tidak boleh memotong kuota Jadibot.');
            assert.strictEqual(dbLimit[guestJid], JATAH_HARIAN - 2, 'Mode owner: tamu harus memotong limit pribadi.');
        });

        await runWithLimitContext({
            isJadibot: true,
            jadibotKey: ownerCore,
            botNumber: pairedBotNumber,
            senderId: ownerLid,
            callTarget: ownerPhone
        }, async () => {
            assert.strictEqual(cekDanPotongLimit(ownerLid, 1), true);
            assert.strictEqual(getJadibotLicense(ownerCore).limitBalance, JATAH_HARIAN_JADIBOT - 10, 'Mode owner: pemilik tetap memakai kuota Jadibot.');
        });

        // 7. Split deduction & refund akurat via kembalikanLimit
        updateJadibotMetadata(ownerCore, { limitBalance: 2, limitMode: 'public' });
        dbLimit[ownerPhoneJid] = 10;
        await runWithLimitContext({
            isJadibot: true,
            jadibotKey: ownerCore,
            botNumber: pairedBotNumber,
            senderId: ownerPhoneJid,
            callTarget: ownerPhone
        }, async () => {
            assert.strictEqual(cekDanPotongLimit(ownerPhoneJid, 5), true, 'Split deduction (2 bot + 3 pribadi) harus berhasil.');
            assert.strictEqual(getJadibotLicense(ownerCore).limitBalance, 0, 'Kuota Jadibot harus habis terpakai.');
            assert.strictEqual(dbLimit[ownerPhoneJid], 7, 'Sisa biaya (3) harus dipotong dari limit pribadi.');

            kembalikanLimit(ownerPhoneJid, 5);
            assert.strictEqual(getJadibotLicense(ownerCore).limitBalance, 2, 'Refund harus mengembalikan tepat 2 ke kuota Jadibot.');
            assert.strictEqual(dbLimit[ownerPhoneJid], 10, 'Refund harus mengembalikan tepat 3 ke limit pribadi.');
        });

        // 8. Lisensi kedaluwarsa tidak mendapat bonus limit & tidak ikut di-reset harian
        dbJadibot[expiredKey] = {
            expiresAt: Date.now() - 10000,
            botNumber: '62899000333222',
            dailyLimit: JATAH_HARIAN_JADIBOT,
            limitBalance: 50,
            limitMode: 'public',
            lastLimitResetDate: '2020-01-01',
            ownerIds: [expiredKey]
        };
        assert.strictEqual(hasActiveJadibotLicense(expiredKey), false, 'Lisensi expired harus non-aktif.');
        dbLimit[guestJid] = 10;
        await runWithLimitContext({
            isJadibot: true,
            jadibotKey: expiredKey,
            botNumber: '62899000333222',
            senderId: guestJid,
            callTarget: '62899000555444'
        }, async () => {
            assert.strictEqual(cekDanPotongLimit(guestJid, 2), true);
            assert.strictEqual(dbLimit[guestJid], 8, 'Jadibot expired tidak boleh memakai kuota khusus bot.');
        });

        // 9. Reset harian WIB mengembalikan kuota aktif ke 150
        resetDailyJadibotLimits();
        assert.strictEqual(getJadibotLicense(ownerCore).limitBalance, JATAH_HARIAN_JADIBOT, 'Reset harian harus memulihkan kuota Jadibot aktif ke 150.');
        assert.strictEqual(getJadibotLicense(expiredKey).limitBalance, 50, 'Reset harian tidak boleh mengisi ulang lisensi expired.');

        // 10. Command ,jadibot status / ,jadibot limit / ,limit (Bot Utama vs Jadibot)
        const replies = [];
        const makeCtx = (overrides = {}) => ({
            textLower: ',jadibot status',
            textClean: ',jadibot status',
            senderId: ownerLid,
            callTarget: ownerPhone,
            from: ownerLid,
            isOwner: false,
            isGroup: false,
            isJadibot: false,
            jadibotKey: '',
            msg: { pushName: 'Tester' },
            sock: {},
            reply: async (txt) => { replies.push(txt); },
            ...overrides
        });

        assert.strictEqual(await jadibotCmd.handle(makeCtx({ textLower: ',jadibot status', textClean: ',jadibot status' })), true);
        assert(/150\/150 token\/hari/i.test(replies.at(-1)), 'Output ,jadibot status harus menampilkan kuota 150/150.');

        assert.strictEqual(await jadibotCmd.handle(makeCtx({ textLower: ',jadibot limit owner', textClean: ',jadibot limit owner' })), true);
        assert.strictEqual(getJadibotLicense(ownerCore).limitMode, 'owner', 'Command ,jadibot limit owner harus mengubah mode.');

        assert.strictEqual(await generalCmd.handle(makeCtx({ textLower: ',limit', textClean: ',limit', isJadibot: false })), true);
        assert(/Kuota Khusus Jadibot/i.test(replies.at(-1)), 'Command ,limit di bot utama harus memberi info kuota khusus Jadibot bagi pemilik lisensi.');

        assert.strictEqual(await generalCmd.handle(makeCtx({
            textLower: ',limit',
            textClean: ',limit',
            isJadibot: true,
            jadibotKey: ownerCore
        })), true);
        assert(/Kuota Khusus Jadibot ini/i.test(replies.at(-1)), 'Command ,limit di nomor Jadibot harus menampilkan kuota khusus Jadibot.');

        console.log('Jadibot limit test lulus: semua 10 skenario valid.');
    } finally {
        cleanup();
        flushPendingSave();
    }
}

run().then(() => {
    process.exit(0);
}).catch(err => {
    console.error('Jadibot limit test GAGAL:', err);
    process.exit(1);
});
