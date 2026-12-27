// Die Datenbank: sql.js hält sie ganz im Speicher, gespeichert wird immer die
// ganze Datei (verzögert, atomar). Dazu die Abfragen run/get/all/count/tx, der
// Vergleich mit plm.db auf der Platte und der Datenstand.

const fs = require('fs');
const crypto = require('crypto');
const initSqlJs = require('sql.js');

module.exports = {
  flushDb, _adoptDbOnDisk, dbChangedOnDisk, saveDb, run, tx, get, all, count, runGetId, initDb,
  afterDbLoaded, getSetting,
  get db() { return db; }, set db(v) { db = v; },
  get saveTimer() { return saveTimer; },
  get dbDirty() { return dbDirty; }, set dbDirty(v) { dbDirty = v; },
  get SQL() { return SQL; }, set SQL(v) { SQL = v; },
};

const konfig = require('./konfig');
const { autoBackupDb, recoverFilesFromTrash, _filesInBackups } = require('./sicherungen');
const { applySchema } = require('./schema');
const { _replaceFile, purgeTrash } = require('./dateien');
const { migrateCheckoutDir } = require('./checkout');
const { _mayWrite, releaseLock, stillOurs } = require('./sperre');
const { migrateCadPath } = require('./programme');
const { APP_VERSION } = require('./version');

let db;
let saveTimer;
let dbDirty = false;

// Atomar schreiben (tmp + rename), damit ein Absturz mitten im
// Schreiben die plm.db nicht korrumpiert. Vorher nachsehen, ob die Daten
// noch diesem PLM gehören (siehe sperre.js) — sonst nichts überschreiben.
function flushDb() {
  if (!dbDirty || !db || !_mayWrite()) return;
  clearTimeout(saveTimer);
  if (!stillOurs()) return;
  const buf = Buffer.from(db.export());
  const tmpPath = konfig.DB_PATH + '.tmp';
  fs.writeFileSync(tmpPath, buf);
  if (_replaceFile(tmpPath, konfig.DB_PATH) === 'copied') {
    console.warn('  plm.db war gesperrt (Sync-Programm, Virenscanner?) - direkt geschrieben statt umbenannt.');
  }
  _rememberDb(buf);
  dbDirty = false;
}

let _dbOnDisk = null;   // plm.db, wie PLM sie zuletzt gelesen oder geschrieben hat

// plm.db zum Vergleichen merken: Grösse, Änderungszeit, Datei-Nr. und Prüfsumme
const _sha1 = buf => crypto.createHash('sha1').update(buf).digest('hex');
function _dbStat() {
  try { const st = fs.statSync(konfig.DB_PATH); return { size: st.size, mtimeMs: st.mtimeMs, ino: st.ino }; }
  catch (err) { if (err.code === 'ENOENT') return null; throw err; }
}
function _rememberDb(buf) {
  let st = null;
  try { st = _dbStat(); } catch {}
  // Ohne Angaben zur Datei vergleicht der nächste Blick den Inhalt
  _dbOnDisk = { ...(st || { size: -1, mtimeMs: -1, ino: -1 }), hash: _sha1(buf) };
}
// Was jetzt auf der Platte liegt, gilt als eigener Stand (nach dem Verschieben)
function _adoptDbOnDisk() {
  try { const st = _dbStat(); _dbOnDisk = st && { ...st, hash: _sha1(fs.readFileSync(konfig.DB_PATH)) }; }
  catch { _dbOnDisk = null; }
}
// Hat seit dem Lesen oder dem letzten eigenen Speichern jemand anderes
// plm.db geschrieben? Gleiche Grösse, Zeit und Datei-Nr.: nein. Sonst
// entscheidet der Inhalt — Sync-Programme fassen Dateien auch nur an.
function dbChangedOnDisk() {
  let now;
  try { now = _dbStat(); } catch { return false; }   // Netzlaufwerk weg: Speichern scheitert ohnehin
  if (!now) return false;                            // gelöscht: Speichern legt sie wieder an
  if (!_dbOnDisk) return true;                       // beim Laden gab es sie nicht, jetzt schon
  if (now.size === _dbOnDisk.size && now.mtimeMs === _dbOnDisk.mtimeMs && now.ino === _dbOnDisk.ino) return false;
  let hash;
  try { hash = _sha1(fs.readFileSync(konfig.DB_PATH)); } catch { return false; }
  if (hash !== _dbOnDisk.hash) return true;
  _dbOnDisk = { ...now, hash };
  return false;
}

// Debounce 500ms — aber spätestens nach 5s flushen, damit ununterbrochene
// Schreibvorgänge das Speichern nicht endlos hinauszögern.
const MAX_FLUSH_DELAY = 5000;
let dirtySince = 0;
function saveDb() {
  if (!dbDirty) { dbDirty = true; dirtySince = Date.now(); }
  clearTimeout(saveTimer);
  const overdue = Date.now() - dirtySince >= MAX_FLUSH_DELAY;
  // Schlägt das Speichern fehl, nicht auf die nächste Änderung warten
  saveTimer = setTimeout(function attempt() {
    try { flushDb(); }
    catch (err) {
      console.error('  DB-Speichern fehlgeschlagen: ' + err.message + ' - neuer Versuch in 5 s');
      saveTimer = setTimeout(attempt, 5000);
    }
  }, overdue ? 0 : 500);
}

// Ausstehende Änderungen beim Beenden sichern (Debounce-Fenster = 500ms)
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => {
    try { flushDb(); } catch (err) { console.error('DB-Speichern beim Beenden fehlgeschlagen:', err.message); }
    process.exit(0);
  });
}
process.on('exit', () => { try { flushDb(); } catch {} releaseLock(); });

function run(sql, params = []) {
  db.run(sql, params);
  saveDb();
}

// Mehrere Statements atomar ausführen: schlägt eines fehl, wird alles zurückgerollt.
function tx(fn) {
  db.run('BEGIN');
  try {
    const result = fn();
    db.run('COMMIT');
    saveDb();
    return result;
  } catch (err) {
    try { db.run('ROLLBACK'); } catch {}
    throw err;
  }
}

// ── ABFRAGEN-CACHE (getestet in test/abfragen.test.js)
// Vorbereitete Abfragen wiederverwenden: prepare (SQL parsen, planen) kostet
// in sql.js mehr als die Abfrage selbst. Der Cache gehört zum Datenbankobjekt
// (beim Übernehmen oder Zurückspielen kommt ein neues, der alte Cache fällt
// weg). export() gibt in sql.js alle Statements frei — deshalb leert sich der
// Cache dabei selbst, egal wer exportiert (Speichern, Sicherung, Export).
const STMT_CACHE_MAX = 400;
const _stmtCaches = new WeakMap();
function _cacheFor(d) {
  let c = _stmtCaches.get(d);
  if (!c) {
    c = new Map();
    _stmtCaches.set(d, c);
    const origExport = d.export;
    d.export = function (...args) { c.clear(); return origExport.apply(this, args); };
  }
  return c;
}
function _stmt(sql) {
  const c = _cacheFor(db);
  let stmt = c.get(sql);
  if (stmt) { c.delete(sql); c.set(sql, stmt); return stmt; }   // zuletzt benutzt ans Ende
  stmt = db.prepare(sql);
  c.set(sql, stmt);
  if (c.size > STMT_CACHE_MAX) {   // SQL mit eingesetzten Werten: den ältesten verwerfen
    const [oldSql, old] = c.entries().next().value;
    c.delete(oldSql);
    try { old.free(); } catch {}
  }
  return stmt;
}

function get(sql, params = []) {
  const stmt = _stmt(sql);
  try {
    stmt.bind(params);
    return stmt.step() ? stmt.getAsObject() : undefined;
  } finally { stmt.reset(); }   // keine Abfrage offen lassen
}

function all(sql, params = []) {
  const stmt = _stmt(sql);
  try {
    stmt.bind(params);
    const rows = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    return rows;
  } finally { stmt.reset(); }
}
// ── ENDE ABFRAGEN-CACHE

function count(sql, params = []) {
  return (get(sql, params) || {c: 0}).c;
}

function runGetId(sql, params = []) {
  db.run(sql, params);
  saveDb();
  const r = get('SELECT last_insert_rowid() as id');
  return r ? r.id : null;
}

let SQL;
// Über loadData (siehe sperre.js). Gibt den Datenstand zurück, wenn die Daten
// von einem neueren PLM stammen — dann bleibt die Datenbank ungeladen.
async function initDb(olderOk = false) {
  SQL = SQL || await initSqlJs();
  try { autoBackupDb(); }
  catch (err) { console.error('DB-Backup fehlgeschlagen:', err.message); }
  try { purgeTrash(_filesInBackups); }
  catch (err) { console.error('Papierkorb aufräumen fehlgeschlagen:', err.message); }
  let next, st = null, fileBuffer = null;
  if (fs.existsSync(konfig.DB_PATH)) {
    // Erst die Angaben, dann der Inhalt: Schreibt jemand dazwischen, zeigt
    // der nächste Vergleich eine Änderung, und es entscheidet der Inhalt
    st = _dbStat();
    fileBuffer = fs.readFileSync(konfig.DB_PATH);
    next = new SQL.Database(fileBuffer);
  } else {
    next = new SQL.Database();
  }
  const newer = olderOk ? null : _newerStand(next);
  if (newer) { next.close(); return newer; }
  db = next;
  _dbOnDisk = st && { ...st, hash: _sha1(fileBuffer) };
  applySchema();
  _recordStand();
  return null;
}

// ── DATENSTAND ────────────────────────────────────────────────
// Jeder PC aktualisiert PLM für sich. Ein älterer Stand kennt die
// Umstellungen eines neueren nicht und schriebe Daten womöglich im alten
// Format — darum merkt sich die Datenbank, welcher Stand sie zuletzt
// geöffnet hat, und ein älterer fragt erst nach. Verglichen wird das Datum
// des Commits: Die Versionsnummer zählt Commits und taugt über Branches
// hinweg nicht, eine ZIP-Kopie kennt sie oft erst nach der Prüfung bei GitHub.
function _standOf(d) {
  try { return JSON.parse(d.exec("SELECT value FROM settings WHERE key='data_stand'")[0]?.values?.[0]?.[0] || 'null'); }
  catch { return null; }   // ältere Datenbank ohne Eintrag
}
const _standTime = s => Date.parse(s?.date || '') || 0;
function _newerStand(d) {
  const s = _standOf(d), mine = _standTime(APP_VERSION);
  return mine && _standTime(s) > mine ? s : null;
}
// Nur vorwärts: Wer trotz Rückfrage mit einem älteren Stand öffnet, wird
// beim nächsten Start wieder gefragt
function _recordStand() {
  const mine = _standTime(APP_VERSION);
  if (!mine || _standTime(_standOf(db)) >= mine) return;
  run("INSERT INTO settings (key,value) VALUES ('data_stand',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    [JSON.stringify({ version: APP_VERSION.version, date: APP_VERSION.date, commit: APP_VERSION.commit })]);
}
// Was die geladene Datenbank braucht: frühere Einträge nach plm.config
function afterDbLoaded() {
  migrateCadPath();
  migrateCheckoutDir();
  // Absturz zwischen „Datei in den Papierkorb“ und dem Speichern der Datenbank
  // (bis 5 s): plm.db verweist dann noch auf die alte Datei — zurückholen
  try {
    const r = recoverFilesFromTrash();
    if (r.restored_from_trash) console.log(`  Papierkorb: ${r.restored_from_trash} Datei(en) zurückgeholt, auf die die Datenbank noch verweist`);
  } catch (err) { console.error('Dateien aus dem Papierkorb holen fehlgeschlagen:', err.message); }
}

function getSetting(key, def='') { return get('SELECT value FROM settings WHERE key=?', [key])?.value ?? def; }
