const fs = require('fs');
const path = require('path');
const db = require('./db');

const BACKUP_DIR = path.join(__dirname, 'backups');

async function createDatabaseBackup(label = 'auto') {
  if (!fs.existsSync(BACKUP_DIR)) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fileName = `app-backup-${label}-${stamp}.db`;
  const destPath = path.join(BACKUP_DIR, fileName);
  await db.backup(destPath);

  // Retain only latest 10 backups to keep disk usage tidy
  const files = fs.readdirSync(BACKUP_DIR)
    .filter(f => f.endsWith('.db'))
    .map(f => ({ name: f, mtime: fs.statSync(path.join(BACKUP_DIR, f)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);

  for (const old of files.slice(10)) {
    try { fs.unlinkSync(path.join(BACKUP_DIR, old.name)); } catch (_) {}
  }

  return { fileName, path: destPath, createdAt: new Date().toISOString() };
}

function listBackups() {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs.readdirSync(BACKUP_DIR)
    .filter(f => f.endsWith('.db'))
    .map(f => {
      const st = fs.statSync(path.join(BACKUP_DIR, f));
      return { fileName: f, sizeBytes: st.size, createdAt: st.mtime.toISOString() };
    })
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

// Schedule automatic daily backup (every 24h)
function scheduleDailyBackup() {
  const interval = setInterval(() => {
    createDatabaseBackup('daily').catch(err => console.warn('Daily backup note:', err.message));
  }, 24 * 60 * 60 * 1000);
  if (interval.unref) interval.unref();
}

module.exports = { createDatabaseBackup, listBackups, scheduleDailyBackup, BACKUP_DIR };
