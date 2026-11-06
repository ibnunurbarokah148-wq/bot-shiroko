// ==========================================
// BACKUP SERVICE — SQLite + WhatsApp Session
// ==========================================
const fs = require('fs');
const path = require('path');
const cron = require('node-cron');
const AdmZip = require('adm-zip');
const { flushPendingSave } = require('../config/database');
const { recordActivity } = require('./activity.service');
const watchdog = require('./watchdog.service');

const ROOT_DIR = path.join(__dirname, '..');
const BACKUP_DIR = path.resolve(ROOT_DIR, process.env.BACKUP_DIR || 'backups');
const DB_PATH = path.join(ROOT_DIR, 'data', 'bot.db');
const AUTH_DIR = path.join(ROOT_DIR, 'auth_session');
const BACKUP_CRON = process.env.BACKUP_CRON || '0 3 * * *';
const RETENTION = Math.max(1, Number(process.env.BACKUP_RETENTION || 7) || 7);
const ENABLED = String(process.env.BACKUP_ENABLED ?? 'true').toLowerCase() !== 'false';

let running = false;

function timestamp() {
    const now = new Date();
    const pad = value => String(value).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
}

function cleanupOldBackups() {
    if (!fs.existsSync(BACKUP_DIR)) return 0;

    const backups = fs.readdirSync(BACKUP_DIR)
        .filter(name => /^shiroko-backup-.*\.zip$/.test(name))
        .map(name => {
            const filePath = path.join(BACKUP_DIR, name);
            return { filePath, mtime: fs.statSync(filePath).mtimeMs };
        })
        .sort((a, b) => b.mtime - a.mtime);

    let deleted = 0;
    for (const file of backups.slice(RETENTION)) {
        try {
            fs.unlinkSync(file.filePath);
            deleted++;
        } catch (error) {
            console.error(`[BACKUP] Gagal menghapus backup lama ${path.basename(file.filePath)}:`, error.message);
        }
    }
    return deleted;
}

async function runBackup() {
    if (!ENABLED || running) return null;
    running = true;

    try {
        if (!fs.existsSync(BACKUP_DIR)) fs.mkdirSync(BACKUP_DIR, { recursive: true });
        if (!fs.existsSync(DB_PATH)) throw new Error('Database data/bot.db belum tersedia.');

        flushPendingSave();

        const zip = new AdmZip();
        zip.addLocalFile(DB_PATH, 'data');
        if (fs.existsSync(AUTH_DIR)) zip.addLocalFolder(AUTH_DIR, 'auth_session');

        const targetPath = path.join(BACKUP_DIR, `shiroko-backup-${timestamp()}.zip`);
        zip.writeZip(targetPath);

        const sizeMb = (fs.statSync(targetPath).size / 1024 / 1024).toFixed(1);
        const deleted = cleanupOldBackups();

        recordActivity({ platform: 'system', type: 'backup', message: `Backup harian dibuat (${sizeMb} MB).` });
        console.log(`[BACKUP] ${path.basename(targetPath)} dibuat (${sizeMb} MB), ${deleted} backup lama dihapus.`);
        return targetPath;
    } catch (error) {
        console.error('[BACKUP] Gagal membuat backup:', error.message);
        await watchdog.notifyOwner(`Backup otomatis gagal: ${error.message}`);
        return null;
    } finally {
        running = false;
    }
}

function startBackupScheduler() {
    if (!ENABLED) {
        console.log('[BACKUP] Backup otomatis dinonaktifkan.');
        return;
    }

    if (!cron.validate(BACKUP_CRON)) {
        console.error(`[BACKUP] BACKUP_CRON tidak valid: "${BACKUP_CRON}". Backup otomatis tidak dijalankan.`);
        return;
    }

    cron.schedule(BACKUP_CRON, () => { runBackup(); }, { timezone: 'Asia/Jakarta' });
    console.log(`[BACKUP] Backup otomatis aktif (${BACKUP_CRON} WIB, retensi ${RETENTION} file).`);
}

module.exports = {
    runBackup,
    startBackupScheduler,
    cleanupOldBackups
};
