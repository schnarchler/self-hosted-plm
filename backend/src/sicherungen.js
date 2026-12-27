// Sicherungen: tägliche Sicherung mit Aufbewahrung, Sicherungen von Hand,
// Wiederherstellen.

const express = require('express');
const AdmZip = require('adm-zip');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const os = require('os');
const router = express.Router();

module.exports = {
  router, autoBackupDb, startAutoBackupTimer, timestampName, recoverFilesFromTrash, _filesInBackups,
  get BACKUP_NAME_RE() { return BACKUP_NAME_RE; },
};

const konfig = require('./konfig');
const datenbank = require('./datenbank');
const { flushDb, get, all, count } = require('./datenbank');
const { applySchema } = require('./schema');
const { TRASH_KEEP_DAYS } = require('./dateien');
const { log } = require('./historie');
const { _keepUser } = require('./benutzer');
const { dataMove } = require('./datenpfad');
const { lockState } = require('./sperre');

// Automatisches Backup: eine Kopie pro Tag, beim Start und stündlich geprüft,
// solange der Server läuft. Aufbewahrung: jede Tagessicherung der letzten
// 7 Tage, danach die erste Sicherung jedes Monats für 6 Monate, und die erste
// jedes Jahres, bis sie jemand von Hand löscht.
// Von Hand erstellte Sicherungen und die Sicherung vor einer Wiederherstellung
// haben einen Zusatz im Namen und fallen nicht unter diese Rotation.
const BACKUP_KEEP_DAYS = 7;
const BACKUP_KEEP_MONTHS = 6;
const AUTO_BACKUP_RE = /^plm-(\d{4}-\d{2}-\d{2})\.db$/;
// Rolle jeder Tagessicherung, gemessen an `today` (JJJJ-MM-TT): 'auto'
// (letzte 7 Tage), 'jaehrlich', 'monatlich' oder null (kommt weg)
function autoBackupRoles(names, today = new Date().toISOString().slice(0, 10)) {
  const shift = (fn) => { const d = new Date(today + 'T00:00:00Z'); fn(d); return d.toISOString().slice(0, 10); };
  const dailyFrom = shift(d => d.setUTCDate(d.getUTCDate() - (BACKUP_KEEP_DAYS - 1)));
  const monthlyFrom = shift(d => d.setUTCMonth(d.getUTCMonth() - BACKUP_KEEP_MONTHS));
  const dates = names.map(n => n.match(AUTO_BACKUP_RE)?.[1]).filter(Boolean).sort();
  // Erste vorhandene Sicherung je Monat (JJJJ-MM) bzw. Jahr (JJJJ)
  const first = len => { const seen = new Set(); return new Set(dates.filter(d => !seen.has(d.slice(0, len)) && seen.add(d.slice(0, len)))); };
  const firstOfMonth = first(7), firstOfYear = first(4);
  const roles = new Map();
  for (const d of dates) roles.set(`plm-${d}.db`, d >= dailyFrom ? 'auto' : firstOfYear.has(d) ? 'jaehrlich'
    : firstOfMonth.has(d) && d >= monthlyFrom ? 'monatlich' : null);
  return roles;
}
// Welche Tagessicherungen wegkommen (Namen)
function expiredAutoBackups(names, today) {
  return [...autoBackupRoles(names, today)].filter(([, role]) => !role).map(([name]) => name);
}
function autoBackupDb() {
  const today = new Date().toISOString().slice(0, 10);
  if (fs.existsSync(konfig.DB_PATH)) {
    fs.mkdirSync(konfig.BACKUP_DIR, { recursive: true });
    const dest = path.join(konfig.BACKUP_DIR, `plm-${today}.db`);
    if (!fs.existsSync(dest)) {
      fs.copyFileSync(konfig.DB_PATH, dest);
      console.log('  DB-Backup erstellt: ' + dest);
    }
  }
  let names;
  try { names = fs.readdirSync(konfig.BACKUP_DIR); } catch { return; }
  for (const f of expiredAutoBackups(names, today)) {
    try { fs.unlinkSync(path.join(konfig.BACKUP_DIR, f)); } catch {}
  }
}
// Läuft der Server über Mitternacht, kommt die Tagessicherung trotzdem —
// nur wenn die Daten diesem PLM gehören und nicht gerade umziehen
function startAutoBackupTimer() {
  setInterval(() => {
    if (lockState.mode !== 'own' || dataMove.running) return;
    try { flushDb(); autoBackupDb(); }
    catch (err) { console.error('DB-Backup fehlgeschlagen:', err.message); }
  }, 60 * 60 * 1000).unref();
}

// ==============================================================
// SICHERUNGEN WIEDERHERSTELLEN
// ==============================================================
// Jede Sicherung in backups/ ist eine vollständige plm.db. Wiederherstellen
// geht aus dieser Liste, aus einer hochgeladenen .db oder aus einem
// Gesamtexport (.zip, dann kommen fehlende Dateien gleich mit).
const BACKUP_NAME_RE = /^plm-[\w.-]+\.db$/;
// roles: autoBackupRoles() über alle Sicherungen im Ordner
function backupKind(name, roles) {
  if (AUTO_BACKUP_RE.test(name)) return roles?.get(name) || 'auto';
  if (name.includes('-vor-wiederherstellung')) return 'vor-wiederherstellung';
  if (name.includes('-manuell')) return 'manuell';
  if (name.includes('-nicht-gespeichert')) return 'nicht-gespeichert';
  return 'sonstige';
}
function timestampName(suffix) {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return `plm-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${suffix}.db`;
}
const STAT_TABLES = ['projects', 'items', 'revisions', 'datasets', 'orders', 'deliveries', 'customers'];
// Kennzahlen einer Datenbankdatei, ohne sie zu laden
function databaseStats(buf) {
  const tmp = new datenbank.SQL.Database(buf);
  try {
    const one = sql => { try { return tmp.exec(sql)[0]?.values?.[0]?.[0] ?? null; } catch { return null; } };
    // Ältere Sicherungen haben noch keinen ERP-Verlauf
    const last = [one('SELECT MAX(created_at) FROM changelog'), one('SELECT MAX(created_at) FROM erp_log')].filter(Boolean).sort().pop() || null;
    const stats = { ok: one('PRAGMA integrity_check') === 'ok', last_change: last };
    STAT_TABLES.forEach(t => { stats[t] = one(`SELECT COUNT(*) FROM ${t}`); });
    return stats;
  } finally { tmp.close(); }
}
function currentStats() {
  const stats = { last_change: get('SELECT MAX(m) as m FROM (SELECT MAX(created_at) m FROM changelog UNION ALL SELECT MAX(created_at) FROM erp_log)')?.m || null };
  STAT_TABLES.forEach(t => { stats[t] = count(`SELECT COUNT(*) as c FROM ${t}`); });
  return stats;
}

// Dateien, auf die die Datenbank verweist, die aber im Dateiordner fehlen:
// aus dem Papierkorb zurückholen, den Rest melden.
const FILE_TABLES = ['datasets', 'documents', 'standard_part_files', 'purchase_order_files'];
function recoverFilesFromTrash() {
  const refs = FILE_TABLES.flatMap(t => all(`SELECT filename, original_name FROM ${t}`)).filter(f => f.filename);
  let restored = 0;
  const missing = [];
  for (const f of refs) {
    const dest = path.join(konfig.FILES_DIR, f.filename);
    if (fs.existsSync(dest)) continue;
    const src = path.join(konfig.TRASH_DIR, f.filename);
    if (fs.existsSync(src)) {
      try { fs.renameSync(src, dest); } catch { try { fs.copyFileSync(src, dest); fs.unlinkSync(src); } catch {} }
      if (fs.existsSync(dest)) { restored++; continue; }
    }
    missing.push(f.original_name || f.filename);
  }
  return { restored_from_trash: restored, missing: missing.length, missing_names: missing.slice(0, 20) };
}

// Dateien, auf die irgendeine Sicherung verweist: Die bleiben im Papierkorb,
// auch wenn sie älter als TRASH_KEEP_DAYS sind (siehe purgeTrash).
function _filesInBackups() {
  const names = new Set();
  let list = [];
  try { list = fs.readdirSync(konfig.BACKUP_DIR).filter(f => BACKUP_NAME_RE.test(f)); } catch {}
  for (const f of list) {
    let tmp;
    try { tmp = new datenbank.SQL.Database(fs.readFileSync(path.join(konfig.BACKUP_DIR, f))); } catch { continue; }
    try {
      for (const t of FILE_TABLES) {
        try { for (const [n] of tmp.exec(`SELECT filename FROM ${t}`)[0]?.values || []) if (n) names.add(n); } catch {}
      }
    } finally { tmp.close(); }
  }
  return names;
}

// Ablauf: prüfen → aktuellen Stand sichern → Dateien aus dem ZIP ergänzen →
// Datenbank tauschen und aufs aktuelle Schema bringen → fehlende Dateien aus
// dem Papierkorb holen. Scheitert der Tausch, bleibt der bisherige Stand aktiv.
function restoreDatabase(buf, source, zipFiles) {
  let stats = null;
  try { stats = databaseStats(buf); } catch {}
  if (!stats?.ok) throw new Error('Die Datei ist keine gültige PLM-Datenbank.');
  if (stats.projects == null || stats.items == null) throw new Error('Die Datenbank enthält keine PLM-Tabellen.');

  fs.mkdirSync(konfig.BACKUP_DIR, { recursive: true });
  const safetyName = timestampName('vor-wiederherstellung');
  fs.writeFileSync(path.join(konfig.BACKUP_DIR, safetyName), Buffer.from(datenbank.db.export()));

  // Gespeicherte Dateien tragen eindeutige Namen — vorhandene bleiben unberührt
  let extracted = 0;
  for (const e of zipFiles || []) {
    const name = path.basename(e.entryName);
    if (!name || name.startsWith('.')) continue;
    const dest = path.join(konfig.FILES_DIR, name);
    if (fs.existsSync(dest)) continue;
    fs.writeFileSync(dest, e.getData());
    extracted++;
  }

  const previous = datenbank.db;
  try {
    datenbank.db = new datenbank.SQL.Database(buf);
    applySchema();
    log('settings', 0, 'Sicherung wiederhergestellt', `${source} · vorheriger Stand gesichert als ${safetyName}`);
    datenbank.dbDirty = true;
    flushDb();
  } catch (err) {
    try { datenbank.db.close(); } catch {}
    datenbank.db = previous;
    throw new Error('Wiederherstellen fehlgeschlagen: ' + err.message + ' — der bisherige Stand ist weiter aktiv.');
  }
  try { previous.close(); } catch {}

  const files = recoverFilesFromTrash();
  console.log(`Sicherung wiederhergestellt: ${source} (vorher gesichert als ${safetyName})`);
  return { ok: true, source, safety_backup: safetyName, stats: currentStats(), files: { ...files, extracted } };
}

const _backupStatsCache = new Map();
router.get('/api/backups', (req, res) => {
  let names = [];
  try { names = fs.readdirSync(konfig.BACKUP_DIR).filter(f => BACKUP_NAME_RE.test(f)); } catch {}
  const roles = autoBackupRoles(names);
  const backups = names.map(name => {
    const st = fs.statSync(path.join(konfig.BACKUP_DIR, name));
    const key = `${name}:${st.size}:${st.mtimeMs}`;
    let stats = _backupStatsCache.get(key);
    if (!stats) {
      try { stats = databaseStats(fs.readFileSync(path.join(konfig.BACKUP_DIR, name))); }
      catch { stats = { ok: false }; }
      _backupStatsCache.set(key, stats);
    }
    return { name, kind: backupKind(name, roles), size: st.size, modified_at: st.mtime.toISOString(), stats };
  }).sort((a, b) => b.modified_at.localeCompare(a.modified_at));
  res.json({ backups, current: currentStats(), dir: konfig.BACKUP_DIR, keep_days: BACKUP_KEEP_DAYS, keep_months: BACKUP_KEEP_MONTHS, trash_days: TRASH_KEEP_DAYS });
});

router.post('/api/backups', (req, res) => {
  fs.mkdirSync(konfig.BACKUP_DIR, { recursive: true });
  const name = timestampName('manuell');
  fs.writeFileSync(path.join(konfig.BACKUP_DIR, name), Buffer.from(datenbank.db.export()));
  log('settings', 0, 'Sicherung erstellt', name);
  res.json({ name });
});

router.delete('/api/backups/:name', (req, res) => {
  const name = path.basename(req.params.name);
  if (!BACKUP_NAME_RE.test(name)) return res.status(400).json({ error: 'Ungültiger Name' });
  try { fs.unlinkSync(path.join(konfig.BACKUP_DIR, name)); }
  catch { return res.status(404).json({ error: 'Sicherung nicht gefunden' }); }
  res.json({ success: true });
});

// Sicherung als Datei herunterladen, ohne den Ordner suchen zu müssen
router.get('/api/backups/:name/download', (req, res) => {
  const name = path.basename(req.params.name);
  if (!BACKUP_NAME_RE.test(name)) return res.status(400).json({ error: 'Ungültiger Name' });
  const file = path.join(konfig.BACKUP_DIR, name);
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'Sicherung nicht gefunden' });
  res.download(file, name);
});

router.post('/api/backups/:name/restore', (req, res) => {
  const name = path.basename(req.params.name);
  if (!BACKUP_NAME_RE.test(name)) return res.status(400).json({ error: 'Ungültiger Name' });
  const file = path.join(konfig.BACKUP_DIR, name);
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'Sicherung nicht gefunden' });
  try { res.json(restoreDatabase(fs.readFileSync(file), name)); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

const uploadRestore = _keepUser(multer({ dest: os.tmpdir(), limits: { fileSize: 8 * 1024 * 1024 * 1024 }, defParamCharset: 'utf8' }));
router.post('/api/backups/restore-upload', uploadRestore.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Keine Datei' });
  try {
    const ext = path.extname(req.file.originalname).toLowerCase();
    let buf, zipFiles = null;
    if (ext === '.zip') {
      const zip = new AdmZip(req.file.path);
      const entry = zip.getEntry('plm.db');
      if (!entry) throw new Error('Im ZIP fehlt die Datenbank (plm.db). Bitte den Gesamtexport verwenden.');
      buf = entry.getData();
      zipFiles = zip.getEntries().filter(e => !e.isDirectory && e.entryName.startsWith('files/'));
    } else if (ext === '.db') {
      buf = fs.readFileSync(req.file.path);
    } else {
      throw new Error('Bitte eine Sicherung (.db) oder einen Gesamtexport (.zip) wählen.');
    }
    res.json(restoreDatabase(buf, req.file.originalname, zipFiles));
  } catch (e) {
    res.status(400).json({ error: e.message });
  } finally {
    try { fs.unlinkSync(req.file.path); } catch {}
  }
});
