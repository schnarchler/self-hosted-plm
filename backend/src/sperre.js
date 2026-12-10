// Sperre: Nur ein PLM zur Zeit arbeitet mit denselben Daten (plm.lock). Dazu
// das Öffnen, Laden und Übernehmen der Daten und die Routen /api/lock.

const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const initSqlJs = require('sql.js');
const os = require('os');
const router = express.Router();

module.exports = {
  router, writeLock, releaseLock, stillOurs, openData, startLockBeat,
  get _lockFile() { return _lockFile; },
  get _thisPc() { return _thisPc; },
  get _isThisPc() { return _isThisPc; },
  get lockState() { return lockState; },
  get _mayWrite() { return _mayWrite; },
  get _isDir() { return _isDir; },
};

const konfig = require('./konfig');
const { DEFAULT_DATA_DIR } = require('./konfig');
const datenbank = require('./datenbank');
const { dbChangedOnDisk, initDb, afterDbLoaded } = require('./datenbank');
const { timestampName } = require('./sicherungen');
const { _replaceFile, _samePath } = require('./dateien');
const { _isLocalRequest } = require('./zugriff');
const { dataMove } = require('./datenpfad');
const { getCheckoutDir } = require('./checkout');
const { APP_VERSION } = require('./version');

// Das Datenverzeichnis darf auf einem Netzlaufwerk liegen und von
// verschiedenen PCs aus benutzt werden — aber nur von einem PLM zur Zeit:
// Jedes hält die ganze Datenbank im Speicher und schreibt sie als Ganzes
// zurück, ein zweites überschriebe still, was das erste geändert hat.
// plm.lock im Datenverzeichnis sagt, welches PLM die Daten hat; es meldet
// sich dort alle zwei Minuten. Gehört die Sperre beim Start einem laufenden
// PLM, lädt dieses hier nichts und fragt im Browser, ob es übernehmen soll.
// Das andere merkt das spätestens vor der nächsten Änderung und speichert
// danach nichts mehr. Zusätzlich vergleicht flushDb plm.db mit dem Stand,
// den PLM zuletzt gelesen oder geschrieben hat — das schützt auch, wenn die
// Sperre zu spät ankommt (Sync-Ordner) oder jemand sie gelöscht hat.
const LOCK_BEAT_MS = 2 * 60 * 1000;
const LOCK_STALE_MS = 10 * 60 * 1000;   // so lange still: abgestürzt, PC aus oder im Ruhezustand
const LOCK_GRACE_MS = 1500;             // nach dem Übernehmen: ein Speichern, das beim anderen gerade läuft, ankommen lassen
const LOCK_ID = crypto.randomBytes(8).toString('hex');
const _lockFile = () => path.join(konfig.DATA_DIR, 'plm.lock');
const _thisPc = () => os.hostname();
const _isThisPc = host => String(host || '').toLowerCase() === _thisPc().toLowerCase();
// mode — own: Die Daten gehören diesem PLM. waiting: Beim Start hatte sie
// ein anderes, die Datenbank ist noch nicht geladen. loading: wird gerade
// geladen. lost: Ein anderes PLM hat übernommen (reason 'takeover') oder
// plm.db wurde von aussen geändert ('changed') — der Stand hier ist alt.
// missing: Im eingetragenen Datenordner liegt keine Datenbank ('no-dir',
// 'no-db'). version: Die Daten stammen von einem neueren PLM-Stand (newer).
const lockState = { mode: 'own', reason: null, holder: null, at: null, saved_as: null, newer: null, checkouts: null };
const _mayWrite = () => lockState.mode === 'own' || lockState.mode === 'loading';
let _lockSince = null;

// Unlesbar (halb geschrieben, Netzlaufwerk weg) gilt nicht als fremde Sperre
function readLock(file = _lockFile()) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (err) { return err.code === 'ENOENT' ? null : { unreadable: true }; }
}
const _foreign = lock => !!lock && !lock.unreadable && lock.id !== LOCK_ID;
function writeLock() {
  const now = new Date().toISOString();
  _lockSince = _lockSince || now;
  const tmp = `${_lockFile()}.${LOCK_ID}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ id: LOCK_ID, host: _thisPc(), pid: process.pid, port: konfig.PORT,
    version: APP_VERSION.version, since: _lockSince, beat: now }, null, 1));
  _replaceFile(tmp, _lockFile());
}
// Beim Beenden freigeben — nur, solange die Sperre diesem PLM gehört
function releaseLock(file = _lockFile()) {
  try { if (readLock(file)?.id === LOCK_ID) fs.unlinkSync(file); } catch {}
}
// Läuft das PLM, dem die Sperre gehört, noch? Länger still als
// LOCK_STALE_MS: nein. Auf diesem PC zählt zudem, ob der Prozess noch lebt.
function lockAlive(lock) {
  if (!_foreign(lock)) return false;
  if (!(Date.now() - Date.parse(lock.beat) < LOCK_STALE_MS)) return false;
  if (_isThisPc(lock.host)) {
    if (lock.pid === process.pid) return false;
    try { process.kill(lock.pid, 0); } catch (err) { if (err.code === 'ESRCH') return false; }
  }
  return true;
}
const lockHolder = lock => _foreign(lock) ? { host: lock.host, since: lock.since, beat: lock.beat,
  port: lock.port, version: lock.version, this_pc: _isThisPc(lock.host) } : null;

// Gehören die Daten noch diesem PLM? Wenn nicht, ab sofort nichts mehr
// speichern (loseLock).
function stillOurs() {
  if (!_mayWrite()) return false;
  const lock = readLock();
  if (_foreign(lock)) { loseLock('takeover', lockHolder(lock)); return false; }
  if (datenbank.db && dbChangedOnDisk()) { loseLock('changed', null); return false; }
  return true;
}
// Was hier noch nicht gespeichert war, kommt als Sicherung nach backups/ —
// so geht nichts verloren, und überschrieben wird auch nichts.
function loseLock(reason, holder) {
  if (!_mayWrite()) return;
  Object.assign(lockState, { mode: 'lost', reason, holder, at: new Date().toISOString(), saved_as: null });
  clearTimeout(datenbank.saveTimer);
  if (datenbank.dbDirty && datenbank.db) {
    try {
      fs.mkdirSync(konfig.BACKUP_DIR, { recursive: true });
      const name = timestampName('nicht-gespeichert');
      fs.writeFileSync(path.join(konfig.BACKUP_DIR, name), Buffer.from(datenbank.db.export()));
      lockState.saved_as = name;
    } catch (err) { console.error('  Nicht gespeicherte Aenderungen liessen sich nicht sichern: ' + err.message); }
  }
  datenbank.dbDirty = false;
  console.warn('\n  ' + (reason === 'takeover'
    ? `PLM auf ${holder?.host || 'einem anderen PC'} hat die Daten uebernommen`
    : 'plm.db wurde von aussen geaendert (anderer PC, Sync-Programm?)')
    + ' - hier wird nichts mehr gespeichert.'
    + (lockState.saved_as ? '\n  Nicht gespeicherte Aenderungen: backups/' + lockState.saved_as : '') + '\n');
}

// Beim Start: frei, verwaist oder von einem abgestürzten PLM auf diesem PC
// → nehmen. Gehört sie einem laufenden PLM, wartet dieses hier (waiting).
function claimLockAtStart() {
  const lock = readLock();
  if (lockAlive(lock)) {
    Object.assign(lockState, { mode: 'waiting', reason: null, holder: lockHolder(lock) });
    return false;
  }
  if (_foreign(lock)) console.log(`  Sperre von PLM auf ${lock.host} war verwaist (zuletzt aktiv ${lock.beat}) - uebernommen.`);
  try { writeLock(); } catch (err) { console.warn('  Sperrdatei nicht schreibbar: ' + err.message); }
  return true;
}

// Liegt im eingetragenen Datenordner keine Datenbank, legt PLM nicht still
// eine neue, leere an: Meist ist das Netzlaufwerk nicht verbunden oder der
// Sync-Ordner noch nicht abgeglichen. Ein leerer Ordner gilt als neu
// eingerichtet, der Standardordner backend/data ebenso.
const _isDir = p => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
function dataDirProblem() {
  if (_samePath(konfig.DATA_DIR, DEFAULT_DATA_DIR)) return null;   // auch Windows: c:\ = C:\
  if (!_isDir(konfig.DATA_DIR)) return 'no-dir';
  if (fs.existsSync(konfig.DB_PATH)) return null;
  let files = [];
  try { files = fs.readdirSync(konfig.FILES_DIR); } catch {}
  return files.length || _isDir(konfig.BACKUP_DIR) || _isDir(konfig.TRASH_DIR) ? 'no-db' : null;
}
// Datenordner prüfen, Sperre nehmen, Datenbank laden — beim Start und nach
// „Erneut versuchen“ oder „Neue Datenbank anlegen“ im Browser (missing)
async function openData(create = false) {
  const problem = create ? null : dataDirProblem();
  if (problem) { Object.assign(lockState, { mode: 'missing', reason: problem, holder: null }); return; }
  fs.mkdirSync(konfig.DATA_DIR, { recursive: true });
  fs.mkdirSync(konfig.FILES_DIR, { recursive: true });
  if (claimLockAtStart()) await loadData();
  else lockState.checkouts = await _checkoutsInDbFile(lockState.holder);
}
// Laden: beim Start, nach dem Übernehmen, nach „Trotzdem öffnen“. Stammen
// die Daten von einem neueren PLM-Stand, erst nachfragen (version, siehe
// datenbank.js, DATENSTAND). Scheitert das Laden, bleibt alles, wie es war.
async function loadData(olderOk = false) {
  const before = lockState.mode, old = datenbank.db;
  lockState.mode = 'loading';
  let newer;
  try { newer = await initDb(olderOk); }
  catch (err) {
    if (datenbank.db && datenbank.db !== old) try { datenbank.db.close(); } catch {}
    datenbank.db = old;
    lockState.mode = before;
    throw err;
  }
  if (newer) { Object.assign(lockState, { mode: 'version', reason: null, newer }); return; }
  if (old && old !== datenbank.db) try { old.close(); } catch {}
  Object.assign(lockState, { mode: 'own', reason: null, holder: null, at: null, saved_as: null, newer: null, checkouts: null });
  afterDbLoaded();
}
// Übernehmen (Knopf im Browser): Sperre setzen, kurz warten, dann plm.db
// lesen — nach dem Start zum ersten Mal, sonst den Stand, den das andere
// PLM hinterlassen hat.
async function takeOverLock() {
  const before = lockState.mode;
  lockState.mode = 'loading';
  try {
    writeLock();
    await new Promise(r => setTimeout(r, LOCK_GRACE_MS));
    await loadData();
  } catch (err) {
    lockState.mode = before;
    releaseLock();
    throw err;
  }
}
// Für den Dialog beim Warten: Was ist beim anderen PC noch ausgecheckt?
// Die Datenbank ist hier noch nicht geladen — nur kurz hineinschauen.
async function _checkoutsInDbFile(holder) {
  if (!holder || holder.this_pc || !fs.existsSync(konfig.DB_PATH)) return [];
  try {
    datenbank.SQL = datenbank.SQL || await initSqlJs();
    const d = new datenbank.SQL.Database(fs.readFileSync(konfig.DB_PATH));
    try {
      const st = d.prepare(`SELECT DISTINCT i.item_number, i.name AS item_name FROM checkouts c
        JOIN items i ON i.id=c.root_item_id WHERE LOWER(c.host)=LOWER(?) ORDER BY i.item_number`);
      st.bind([holder.host]);
      const rows = [];
      while (st.step()) rows.push(st.getAsObject());
      st.free();
      return rows;
    } finally { d.close(); }
  } catch { return []; }   // ältere Datenbank ohne Vermerke
}
// Auf diesem PC noch ausgecheckt (Ordner im Checkout-Verzeichnis) — dafür
// braucht es die Datenbank nicht
function _localCheckoutCount() {
  try {
    const dir = getCheckoutDir();
    return fs.readdirSync(dir).filter(n => fs.existsSync(path.join(dir, n, '.checkout.json'))).length;
  } catch { return 0; }
}
function startLockBeat() {
  setInterval(() => {
    if (lockState.mode !== 'own' || dataMove.running) return;   // Verschieben vergleicht Dateien
    try { if (stillOurs()) writeLock(); }
    catch (err) { console.error('  Sperre nicht erneuert: ' + err.message); }
  }, LOCK_BEAT_MS).unref();
}

// Gehören die Daten einem anderen PLM (siehe oben), geht nur das Nötigste:
// Sperre abfragen und übernehmen, beenden, Version, Datenpfad (danach fragt
// ein weiterer Start) und der Update-Hinweis. Ob die Daten noch diesem PLM
// gehören — ein anderes könnte übernommen haben —, wird vor jeder Änderung
// nachgesehen, beim Lesen höchstens alle zwei Sekunden: Sonst zeigte die
// Oberfläche nach dem Zurückkommen an den PC den alten Stand.
const LOCK_FREE = ['GET /api/lock', 'POST /api/lock/takeover', 'POST /api/lock/open', 'POST /api/shutdown',
  'GET /api/version', 'GET /api/data-path', 'GET /api/update', 'POST /api/update/install'];
const LOCK_READ_CHECK_MS = 2000;
let _lockCheckedAt = 0;
function lockInfo(req) {
  return { mode: lockState.mode, reason: lockState.reason, holder: lockState.holder, at: lockState.at,
    saved_as: lockState.saved_as, newer: lockState.newer, checkouts: lockState.checkouts || [],
    local_checkouts: lockState.mode === 'lost' ? _localCheckoutCount() : 0, data_dir: konfig.DATA_DIR,
    stand: { version: APP_VERSION.version, date: APP_VERSION.date }, this_pc: _thisPc(), local: _isLocalRequest(req) };
}
function lockError() {
  const where = h => h ? (h.this_pc ? 'einem anderen PLM auf diesem PC' : 'PLM auf ' + h.host) : 'einem anderen PLM';
  if (lockState.mode === 'loading') return 'PLM lädt gerade die Daten — einen Moment.';
  if (lockState.mode === 'waiting') return `Die Daten sind in Benutzung: von ${where(lockState.holder)}.`;
  if (lockState.mode === 'missing') return (lockState.reason === 'no-dir' ? 'Datenordner nicht gefunden: '
    : 'Keine Datenbank im Datenordner: ') + konfig.DATA_DIR;
  if (lockState.mode === 'version') return `Die Daten stammen von einem neueren PLM (${lockState.newer?.version || '?'}).`;
  return (lockState.reason === 'takeover' ? `Die Daten wurden von ${where(lockState.holder)} übernommen`
    : 'plm.db wurde von aussen geändert') + ' — hier wird nichts mehr gespeichert.';
}
router.use((req, res, next) => {
  if (!req.path.startsWith('/api/') || LOCK_FREE.includes(req.method + ' ' + req.path)) return next();
  const reading = ['GET', 'HEAD', 'OPTIONS'].includes(req.method);
  if (lockState.mode === 'own' && (!reading || Date.now() - _lockCheckedAt > LOCK_READ_CHECK_MS)) {
    _lockCheckedAt = Date.now();
    stillOurs();
  }
  if (lockState.mode === 'own') return next();
  res.status(lockState.mode === 'loading' ? 503 : 409).json({ error: lockError(), lock: lockInfo(req) });
});
// Die Oberfläche fragt, wenn der Tab wieder sichtbar wird — zurück am PC,
// Laptop aus dem Ruhezustand: gleich nachsehen. Beim Warten: Ist die Sperre
// inzwischen frei, zeigt der Dialog das an.
router.get('/api/lock', (req, res) => {
  if (lockState.mode === 'own') stillOurs();
  if (lockState.mode === 'waiting') {
    const lock = readLock();
    lockState.holder = lockAlive(lock) ? lockHolder(lock) : null;
  }
  res.json(lockInfo(req));
});
router.post('/api/lock/takeover', async (req, res) => {
  if (!_isLocalRequest(req)) return res.status(403).json({ error: 'Übernehmen geht nur am PC, auf dem dieses PLM läuft.' });
  if (lockState.mode === 'loading') return res.status(409).json({ error: 'Wird bereits übernommen' });
  if (lockState.mode === 'waiting' || lockState.mode === 'lost') {
    try { await takeOverLock(); }
    catch (err) { return res.status(500).json({ error: 'Übernehmen fehlgeschlagen: ' + err.message }); }
    console.log('  Daten uebernommen - PLM arbeitet jetzt hier.');
  }
  res.json(lockInfo(req));
});
// Datenordner fehlt (missing): erneut nachsehen oder bewusst neu anlegen.
// Daten von einem neueren PLM (version): trotzdem öffnen. Anlegen und
// Öffnen nur am PC selbst, nachsehen darf jeder.
router.post('/api/lock/open', async (req, res) => {
  const create = !!req.body?.create, olderOk = !!req.body?.older_ok;
  if ((create || olderOk) && !_isLocalRequest(req)) {
    return res.status(403).json({ error: 'Das geht nur am PC, auf dem dieses PLM läuft.' });
  }
  try {
    if (lockState.mode === 'missing') await openData(create);
    else if (lockState.mode === 'version' && olderOk) await loadData(true);
  } catch (err) {
    return res.status(500).json({ error: (create ? 'Anlegen fehlgeschlagen: ' : 'Öffnen fehlgeschlagen: ') + err.message });
  }
  res.json(lockInfo(req));
});
