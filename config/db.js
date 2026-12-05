// ==========================================
// DATABASE LAYER — FACADE (Backward Compatible)
// ==========================================
// API tetap sama persis, tapi backend sekarang SQLite.
// Semua consumer (commands, handlers) tidak perlu diubah.
// ==========================================
const { AsyncLocalStorage } = require('node:async_hooks');
const { JATAH_HARIAN, JATAH_HARIAN_PREMIUM, JATAH_HARIAN_JADIBOT, ID_OWNER } = require('./constants');
const { getCoreNumber } = require('../utils/helpers');
const sqlite = require('./database');

const limitContextStorage = new AsyncLocalStorage();

// ==========================================
// PROXY OBJECTS — Backward Compatible
// ==========================================
// Sebelumnya data disimpan di objek JS biasa (dbLimit, dbRole, dll).
// Sekarang kita buat Proxy agar akses properti langsung ke SQLite.

function createDbProxy(table, valueColumn = 'amount') {
    return new Proxy({}, {
        get(target, prop) {
            if (typeof prop !== 'string') return undefined;
            const row = sqlite.getOne(table, prop);
            if (!row) return undefined;
            return row[valueColumn];
        },
        set(target, prop, value) {
            if (typeof prop !== 'string') return true;
            sqlite.upsert(table, { id: prop, [valueColumn]: value });
            return true;
        },
        deleteProperty(target, prop) {
            sqlite.deleteOne(table, prop);
            return true;
        },
        has(target, prop) {
            return sqlite.getOne(table, prop) !== null;
        },
        ownKeys() {
            return sqlite.getAll(table).map(r => r.id);
        },
        getOwnPropertyDescriptor(target, prop) {
            const row = sqlite.getOne(table, prop);
            if (row) return { configurable: true, enumerable: true, value: row[valueColumn] };
            return undefined;
        }
    });
}

// Proxy khusus untuk tabel dengan kolom 'data' (JSON)
function createJsonProxy(table, valueColumn = 'data') {
    return new Proxy({}, {
        get(target, prop) {
            if (typeof prop !== 'string') return undefined;
            const row = sqlite.getOne(table, prop);
            if (!row) return undefined;
            const rawValue = row[valueColumn];
            try { return JSON.parse(rawValue); } catch { return rawValue; }
        },
        set(target, prop, value) {
            if (typeof prop !== 'string') return true;
            sqlite.upsert(table, { id: prop, [valueColumn]: JSON.stringify(value) });
            return true;
        },
        deleteProperty(target, prop) {
            sqlite.deleteOne(table, prop);
            return true;
        },
        has(target, prop) {
            return sqlite.getOne(table, prop) !== null;
        },
        ownKeys() {
            return sqlite.getAll(table).map(r => r.id);
        },
        getOwnPropertyDescriptor(target, prop) {
            const row = sqlite.getOne(table, prop);
            if (row) {
                const rawValue = row[valueColumn];
                let val;
                try { val = JSON.parse(rawValue); } catch { val = rawValue; }
                return { configurable: true, enumerable: true, value: val };
            }
            return undefined;
        }
    });
}

// Proxy khusus untuk premium (kolom 'expires_at')
function createPremiumProxy() {
    return new Proxy({}, {
        get(target, prop) {
            if (typeof prop !== 'string') return undefined;
            const row = sqlite.getOne('user_premium', prop);
            if (!row) return undefined;
            // Kembalikan nilai asli: timestamp atau boolean-like
            return row.expires_at === 9999999999999 ? true : row.expires_at;
        },
        set(target, prop, value) {
            if (typeof prop !== 'string') return true;
            let expiresAt;
            if (typeof value === 'boolean') {
                expiresAt = value ? 9999999999999 : 0;
            } else {
                expiresAt = value;
            }
            sqlite.upsert('user_premium', { id: prop, expires_at: expiresAt });
            return true;
        },
        deleteProperty(target, prop) {
            sqlite.deleteOne('user_premium', prop);
            return true;
        },
        has(target, prop) {
            return sqlite.getOne('user_premium', prop) !== null;
        },
        ownKeys() {
            return sqlite.getAll('user_premium').map(r => r.id);
        },
        getOwnPropertyDescriptor(target, prop) {
            const row = sqlite.getOne('user_premium', prop);
            if (row) {
                const val = row.expires_at === 9999999999999 ? true : row.expires_at;
                return { configurable: true, enumerable: true, value: val };
            }
            return undefined;
        }
    });
}

// Proxy khusus untuk panitia (key-based instead of id)
function createPanitiaProxy() {
    return new Proxy({}, {
        get(target, prop) {
            if (typeof prop !== 'string') return undefined;
            // Gunakan query langsung karena panitia pakai kolom 'key' bukan 'id'
            const db = sqlite.getDb();
            if (!db) return undefined;
            const stmt = db.prepare('SELECT * FROM panitia WHERE key = ?');
            stmt.bind([prop]);
            if (stmt.step()) {
                const row = stmt.getAsObject();
                stmt.free();
                try { return JSON.parse(row.data); } catch { return row.data; }
            }
            stmt.free();
            return undefined;
        },
        set(target, prop, value) {
            if (typeof prop !== 'string') return true;
            const db = sqlite.getDb();
            if (!db) return true;
            db.run('INSERT OR REPLACE INTO panitia (key, data) VALUES (?, ?)', [prop, JSON.stringify(value)]);
            sqlite.saveToDisk();
            return true;
        },
        deleteProperty(target, prop) {
            const db = sqlite.getDb();
            if (!db) return true;
            db.run('DELETE FROM panitia WHERE key = ?', [prop]);
            sqlite.saveToDisk();
            return true;
        },
        has(target, prop) {
            const db = sqlite.getDb();
            if (!db) return false;
            const stmt = db.prepare('SELECT 1 FROM panitia WHERE key = ?');
            stmt.bind([prop]);
            const found = stmt.step();
            stmt.free();
            return found;
        },
        ownKeys() {
            return sqlite.getAll('panitia').map(r => r.key);
        },
        getOwnPropertyDescriptor(target, prop) {
            const db = sqlite.getDb();
            if (!db) return undefined;
            const stmt = db.prepare('SELECT * FROM panitia WHERE key = ?');
            stmt.bind([prop]);
            if (stmt.step()) {
                const row = stmt.getAsObject();
                stmt.free();
                let val;
                try { val = JSON.parse(row.data); } catch { val = row.data; }
                return { configurable: true, enumerable: true, value: val };
            }
            stmt.free();
            return undefined;
        }
    });
}

// ==========================================
// PROXY INSTANCES
// ==========================================
const dbLimit = createDbProxy('user_limits', 'amount');
const dbRole = createJsonProxy('user_roles', 'role');
const dbAIRole = createJsonProxy('user_ai_roles', 'role');
const dbTugas = createJsonProxy('user_tugas');
const dbCoba = createJsonProxy('user_coba');
const dbJadibot = createJsonProxy('user_jadibot');
const dbOutfit = createJsonProxy('user_outfits');
const dbAFK = createJsonProxy('afk_status');
const dbGroupSettings = createJsonProxy('group_settings');
const dbGroupWarnings = createJsonProxy('group_warnings');
const dbProfile = createJsonProxy('user_profiles');
const dbTodos = createJsonProxy('user_todos');
const dbGroupAbsen = createJsonProxy('group_absen');
const dbGroupChatStats = createJsonProxy('group_chat_stats');
const dbGroupCustomReplies = createJsonProxy('group_custom_replies');
const dbStickerCommands = createJsonProxy('sticker_commands');
const dbGroupSchedules = createJsonProxy('group_schedules');
const dbUserImagePrefs = createJsonProxy('user_image_prefs');
const dbStoreLists = createJsonProxy('store_lists');
const dbStoreProducts = createJsonProxy('store_products');
const dbSaldo = createDbProxy('user_saldo', 'amount');
const dbGroupSewa = createJsonProxy('group_sewa');
const dbUserNotes = createJsonProxy('user_notes');
const dbBirthdays = createJsonProxy('user_birthdays');
const dbBroadcastSubs = createJsonProxy('broadcast_subs');
const dbPaymentInvoices = createJsonProxy('payment_invoices');
const dbPremium = createPremiumProxy();
const dbPanitia = createPanitiaProxy();

// ==========================================
// SIMPAN FUNCTIONS — No-op (SQLite auto-persist)
// Tetap di-export untuk backward compatibility.
// ==========================================
const simpanDB = () => {};
const simpanRole = () => {};
const simpanTugas = () => {};
const simpanPanitia = () => {};
const simpanCoba = () => {};
const simpanJadibot = () => {};
const simpanPremium = () => {};

// ==========================================
// JADIBOT LICENSE & BOT-SCOPED LIMIT HELPERS
// ==========================================

function getTodayWibDate(now = Date.now()) {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).format(new Date(now));
}

function normalizeCoreIdList(values = []) {
    const out = [];
    for (const val of values) {
        const core = getCoreNumber(val);
        if (core && !out.includes(core)) out.push(core);
    }
    return out;
}

function isJadibotExpiryActive(expiresAt, now = Date.now()) {
    if (expiresAt === true) return true;
    return typeof expiresAt === 'number' && Number.isFinite(expiresAt) && expiresAt > now;
}

function normalizeJadibotEntry(raw, ownerKey = '', now = Date.now()) {
    if (raw === undefined || raw === null) return null;
    const today = getTodayWibDate(now);
    const defaultDaily = JATAH_HARIAN_JADIBOT;

    if (typeof raw === 'boolean' || typeof raw === 'number') {
        const expiresAt = raw;
        const active = isJadibotExpiryActive(expiresAt, now);
        return {
            expiresAt,
            botNumber: '',
            botJid: '',
            botLid: '',
            dailyLimit: defaultDaily,
            limitBalance: active ? defaultDaily : 0,
            limitMode: 'public',
            lastLimitResetDate: today,
            ownerIds: normalizeCoreIdList([ownerKey])
        };
    }

    if (typeof raw === 'object') {
        const expiresAt = raw.expiresAt !== undefined ? raw.expiresAt : 0;
        const dailyLimit = Number.isFinite(Number(raw.dailyLimit)) && Number(raw.dailyLimit) > 0
            ? Math.round(Number(raw.dailyLimit))
            : defaultDaily;
        const hasBalance = raw.limitBalance !== undefined && Number.isFinite(Number(raw.limitBalance));
        const limitBalance = hasBalance ? Math.max(0, Math.round(Number(raw.limitBalance))) : dailyLimit;
        const limitMode = raw.limitMode === 'owner' ? 'owner' : 'public';
        const lastLimitResetDate = typeof raw.lastLimitResetDate === 'string' && raw.lastLimitResetDate
            ? raw.lastLimitResetDate
            : today;
        const ownerIds = normalizeCoreIdList([ownerKey, ...(Array.isArray(raw.ownerIds) ? raw.ownerIds : [])]);
        return {
            expiresAt,
            botNumber: String(raw.botNumber || '').replace(/[^0-9]/g, ''),
            botJid: String(raw.botJid || ''),
            botLid: String(raw.botLid || ''),
            dailyLimit,
            limitBalance,
            limitMode,
            lastLimitResetDate,
            ownerIds
        };
    }

    return null;
}

function findJadibotLicenseKey(identifier, altIdentifier = null) {
    const candidates = normalizeCoreIdList([identifier, altIdentifier]);
    if (!candidates.length) return null;

    const keys = Object.keys(dbJadibot);
    for (const key of keys) {
        const keyCore = getCoreNumber(key);
        if (keyCore && candidates.includes(keyCore)) return key;
    }
    for (const key of keys) {
        const entry = normalizeJadibotEntry(dbJadibot[key], key);
        if (entry && entry.ownerIds.some(id => candidates.includes(id))) {
            return key;
        }
    }
    return null;
}

function getJadibotLicense(identifier, altIdentifier = null, now = Date.now()) {
    const key = findJadibotLicenseKey(identifier, altIdentifier);
    if (!key) return null;

    const raw = dbJadibot[key];
    const entry = normalizeJadibotEntry(raw, key, now);
    if (!entry) return null;

    const isActive = isJadibotExpiryActive(entry.expiresAt, now);
    const today = getTodayWibDate(now);

    // Lazy daily reset: jika hari WIB berganti (misal server sempat restart melewati 00:00 WIB)
    if (isActive && entry.lastLimitResetDate !== today) {
        entry.limitBalance = Math.max(entry.limitBalance, entry.dailyLimit);
        entry.lastLimitResetDate = today;
        dbJadibot[key] = entry;
    }

    return { key, ...entry, isActive };
}

function hasActiveJadibotLicense(identifier, altIdentifier = null, now = Date.now()) {
    const license = getJadibotLicense(identifier, altIdentifier, now);
    return Boolean(license && license.isActive);
}

function isJadibotLicenseOwner(licenseKey, senderId, altSenderId = null) {
    const license = getJadibotLicense(licenseKey);
    const senderCores = normalizeCoreIdList([senderId, altSenderId]);
    if (!senderCores.length) return false;
    const keyCore = getCoreNumber(license?.key || licenseKey);
    if (keyCore && senderCores.includes(keyCore)) return true;
    return Boolean(license && license.ownerIds.some(id => senderCores.includes(id)));
}

function activateJadibotLicense(ownerId, durationMs = 30 * 24 * 60 * 60 * 1000, meta = {}, now = Date.now()) {
    const existingKey = findJadibotLicenseKey(ownerId, meta.altOwnerId || null);
    const key = existingKey || getCoreNumber(ownerId) || String(ownerId || '').trim();
    const existing = existingKey ? normalizeJadibotEntry(dbJadibot[existingKey], existingKey, now) : null;
    const today = getTodayWibDate(now);
    const dailyLimit = Number.isFinite(Number(meta.dailyLimit)) && Number(meta.dailyLimit) > 0
        ? Math.round(Number(meta.dailyLimit))
        : (existing?.dailyLimit || JATAH_HARIAN_JADIBOT);

    let newExpiresAt;
    if (existing?.expiresAt === true) {
        newExpiresAt = true;
    } else {
        const baseTime = existing && typeof existing.expiresAt === 'number' && existing.expiresAt > now
            ? existing.expiresAt
            : now;
        newExpiresAt = baseTime + durationMs;
    }

    const updated = {
        expiresAt: newExpiresAt,
        botNumber: String(meta.botNumber || existing?.botNumber || '').replace(/[^0-9]/g, ''),
        botJid: String(meta.botJid || existing?.botJid || ''),
        botLid: String(meta.botLid || existing?.botLid || ''),
        dailyLimit,
        limitBalance: Math.max(existing?.limitBalance || 0, dailyLimit),
        limitMode: meta.limitMode === 'owner' ? 'owner' : (existing?.limitMode || 'public'),
        lastLimitResetDate: today,
        ownerIds: normalizeCoreIdList([
            key,
            ownerId,
            meta.altOwnerId,
            ...(existing?.ownerIds || []),
            ...(Array.isArray(meta.ownerIds) ? meta.ownerIds : [])
        ])
    };

    dbJadibot[key] = updated;
    return { key, ...updated, isActive: isJadibotExpiryActive(updated.expiresAt, now) };
}

function updateJadibotMetadata(identifier, patch = {}, altIdentifier = null, now = Date.now()) {
    const key = findJadibotLicenseKey(identifier, altIdentifier);
    if (!key) return null;

    const current = normalizeJadibotEntry(dbJadibot[key], key, now);
    if (!current) return null;

    const updated = {
        ...current,
        botNumber: patch.botNumber !== undefined ? String(patch.botNumber || '').replace(/[^0-9]/g, '') : current.botNumber,
        botJid: patch.botJid !== undefined ? String(patch.botJid || '') : current.botJid,
        botLid: patch.botLid !== undefined ? String(patch.botLid || '') : current.botLid,
        limitMode: patch.limitMode === 'owner' ? 'owner' : (patch.limitMode === 'public' ? 'public' : current.limitMode),
        dailyLimit: Number.isFinite(Number(patch.dailyLimit)) && Number(patch.dailyLimit) > 0
            ? Math.round(Number(patch.dailyLimit))
            : current.dailyLimit,
        limitBalance: patch.limitBalance !== undefined && Number.isFinite(Number(patch.limitBalance))
            ? Math.max(0, Math.round(Number(patch.limitBalance)))
            : current.limitBalance,
        lastLimitResetDate: patch.lastLimitResetDate || current.lastLimitResetDate,
        ownerIds: normalizeCoreIdList([
            key,
            ...current.ownerIds,
            ...(Array.isArray(patch.ownerIds) ? patch.ownerIds : [])
        ])
    };

    dbJadibot[key] = updated;
    return { key, ...updated, isActive: isJadibotExpiryActive(updated.expiresAt, now) };
}

function setJadibotLimitMode(identifier, mode, altIdentifier = null) {
    const normalizedMode = String(mode || '').trim().toLowerCase();
    if (!['public', 'owner'].includes(normalizedMode)) return null;
    return updateJadibotMetadata(identifier, { limitMode: normalizedMode }, altIdentifier);
}

function resetDailyJadibotLimits(now = Date.now()) {
    const today = getTodayWibDate(now);
    let resetCount = 0;
    for (const key of Object.keys(dbJadibot)) {
        const entry = normalizeJadibotEntry(dbJadibot[key], key, now);
        if (!entry || !isJadibotExpiryActive(entry.expiresAt, now)) continue;
        entry.limitBalance = Math.max(entry.limitBalance, entry.dailyLimit);
        entry.lastLimitResetDate = today;
        dbJadibot[key] = entry;
        resetCount++;
    }
    return resetCount;
}

// ==========================================
// LIMIT CONTEXT & LIMIT FUNCTIONS
// ==========================================

function runWithLimitContext(context, fn) {
    if (!context) return fn();
    const store = {
        ...context,
        deductions: Array.isArray(context.deductions) ? context.deductions : []
    };
    return limitContextStorage.run(store, fn);
}

function getLimitContext() {
    return limitContextStorage.getStore() || null;
}

function isBotNumberBoundMatch(license, ctxBotNumber) {
    const expectedCore = getCoreNumber(license?.botNumber);
    const runtimeCore = getCoreNumber(ctxBotNumber);
    if (!expectedCore || !runtimeCore) return true;
    return expectedCore === runtimeCore;
}

function getOrInitPersonalLimit(targetID) {
    const premiumVal = dbPremium[targetID];
    const isPremium = premiumVal && (premiumVal === true || premiumVal > Date.now());
    const dailyJatah = isPremium ? JATAH_HARIAN_PREMIUM : JATAH_HARIAN;

    let currentLimit = dbLimit[targetID];
    if (currentLimit === undefined) {
        dbLimit[targetID] = dailyJatah;
        currentLimit = dailyJatah;
    } else if (isPremium && currentLimit < JATAH_HARIAN_PREMIUM) {
        dbLimit[targetID] = JATAH_HARIAN_PREMIUM;
        currentLimit = JATAH_HARIAN_PREMIUM;
    }
    return currentLimit;
}

function cekDanPotongLimit(targetID, amount = 1) {
    const coreTarget = getCoreNumber(targetID);
    // Owner bypass — unlimited
    if (ID_OWNER.some(owner => getCoreNumber(owner) === coreTarget)) return true;

    const cost = Math.max(1, Math.round(Number(amount) || 1));
    const limitCtx = getLimitContext();

    // Limit tambahan khusus Jadibot: HANYA berlaku saat request masuk melalui nomor Jadibot aktif.
    if (limitCtx && limitCtx.isJadibot && limitCtx.jadibotKey) {
        const license = getJadibotLicense(limitCtx.jadibotKey);
        if (license && license.isActive && isBotNumberBoundMatch(license, limitCtx.botNumber)) {
            const senderIsLicenseOwner = isJadibotLicenseOwner(license.key, targetID, limitCtx.callTarget);
            const canUseJadibotPool = license.limitMode !== 'owner' || senderIsLicenseOwner;

            if (canUseJadibotPool && license.limitBalance > 0) {
                if (license.limitBalance >= cost) {
                    updateJadibotMetadata(license.key, { limitBalance: license.limitBalance - cost });
                    if (Array.isArray(limitCtx.deductions)) {
                        limitCtx.deductions.push({ targetID, fromJadibot: cost, fromUser: 0, jadibotKey: license.key });
                    }
                    return true;
                }

                // Gabungan sisa kuota Jadibot + saldo limit pribadi jika 1 request butuh > sisa kuota bot
                const personalLimit = getOrInitPersonalLimit(targetID);
                const remainingCost = cost - license.limitBalance;
                if (personalLimit >= remainingCost) {
                    const usedFromJadibot = license.limitBalance;
                    updateJadibotMetadata(license.key, { limitBalance: 0 });
                    dbLimit[targetID] = personalLimit - remainingCost;
                    if (Array.isArray(limitCtx.deductions)) {
                        limitCtx.deductions.push({
                            targetID,
                            fromJadibot: usedFromJadibot,
                            fromUser: remainingCost,
                            jadibotKey: license.key
                        });
                    }
                    return true;
                }
                return false;
            }
        }
    }

    const currentLimit = getOrInitPersonalLimit(targetID);
    if (currentLimit < cost) return false;

    dbLimit[targetID] = currentLimit - cost;
    if (limitCtx && Array.isArray(limitCtx.deductions)) {
        limitCtx.deductions.push({ targetID, fromJadibot: 0, fromUser: cost, jadibotKey: null });
    }
    return true;
}

function kembalikanLimit(targetID, amount = 1) {
    const coreTarget = getCoreNumber(targetID);
    // Owner tidak pernah dipotong, jadi refund tidak boleh membuat saldo semu.
    if (ID_OWNER.some(owner => getCoreNumber(owner) === coreTarget)) return;

    const refundAmount = Math.max(1, Math.round(Number(amount) || 1));
    const limitCtx = getLimitContext();

    if (limitCtx && Array.isArray(limitCtx.deductions) && limitCtx.deductions.length > 0) {
        let idx = -1;
        for (let i = limitCtx.deductions.length - 1; i >= 0; i--) {
            if (limitCtx.deductions[i].targetID === targetID) {
                idx = i;
                break;
            }
        }
        if (idx !== -1) {
            const record = limitCtx.deductions.splice(idx, 1)[0];
            let leftToRefund = refundAmount;

            const refundUser = Math.min(leftToRefund, record.fromUser || 0);
            if (refundUser > 0) {
                const currentLimit = dbLimit[targetID];
                if (currentLimit !== undefined) {
                    dbLimit[targetID] = currentLimit + refundUser;
                }
                leftToRefund -= refundUser;
            }

            const refundJadibot = Math.min(leftToRefund, record.fromJadibot || 0);
            if (refundJadibot > 0 && record.jadibotKey) {
                const license = getJadibotLicense(record.jadibotKey);
                if (license) {
                    updateJadibotMetadata(license.key, { limitBalance: license.limitBalance + refundJadibot });
                }
                leftToRefund -= refundJadibot;
            }

            if (leftToRefund <= 0) return;
        }
    }

    const currentLimit = dbLimit[targetID];
    if (currentLimit !== undefined) {
        dbLimit[targetID] = currentLimit + refundAmount;
    }
}

// ==========================================
// EXPORT (API TETAP SAMA PERSIS + JADIBOT LIMIT HELPERS)
// ==========================================
module.exports = {
    dbLimit, dbRole, dbAIRole, dbTugas, dbPanitia, dbCoba, dbJadibot, dbPremium, dbOutfit, dbAFK, dbGroupSettings, dbGroupWarnings, dbProfile, dbTodos,
    dbGroupAbsen, dbGroupChatStats, dbGroupCustomReplies, dbStickerCommands, dbGroupSchedules, dbUserImagePrefs, dbStoreLists, dbStoreProducts,
    dbSaldo, dbGroupSewa, dbUserNotes, dbBirthdays, dbBroadcastSubs, dbPaymentInvoices,
    simpanDB, simpanRole, simpanTugas, simpanPanitia, simpanCoba, simpanJadibot, simpanPremium,
    getCoreNumber, // Re-export dari utils/helpers untuk kemudahan
    cekDanPotongLimit, kembalikanLimit,
    runWithLimitContext, getLimitContext,
    getTodayWibDate,
    normalizeJadibotEntry,
    findJadibotLicenseKey,
    getJadibotLicense,
    hasActiveJadibotLicense,
    isJadibotLicenseOwner,
    activateJadibotLicense,
    updateJadibotMetadata,
    setJadibotLimitMode,
    resetDailyJadibotLimits
};
