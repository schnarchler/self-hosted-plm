// Datenordner anzeigen, ändern und samt Daten verschieben.

const express = require('express');
const path = require('path');
const fs = require('fs');
const router = express.Router();

module.exports = {
  router,
  get dataMove() { return dataMove; },
};

const konfig = require('./konfig');
const { PLM_CONFIG_PATH, loadConfig, saveConfig, setDataDir } = require('./konfig');
const datenbank = require('./datenbank');
const { flushDb, _adoptDbOnDisk } = require('./datenbank');
const sperre = require('./sperre');
const { writeLock, releaseLock } = require('./sperre');

// Während einer laufenden Datenverschiebung keine Schreibzugriffe zulassen,
// sonst landen Änderungen im alten Verzeichnis und gehen verloren.
router.use((req, res, next) => {
  if (dataMove.running && req.method !== 'GET' && !req.path.startsWith('/api/data-path')) {
    return res.status(503).json({ error: 'Daten werden gerade verschoben — bitte warten.' });
  }
  next();
});

// -- DATA PATH -------------------------------------------------
router.get('/api/data-path', (req, res) => {
  const cfg = loadConfig();
  res.json({ data_dir: konfig.DATA_DIR, db_path: konfig.DB_PATH, files_dir: konfig.FILES_DIR, trash_dir: konfig.TRASH_DIR,
    config_file: PLM_CONFIG_PATH, configured: !!cfg.data_dir });
});

// Papierkorb im Dateimanager öffnen: ersetzte und gelöschte Dateien der letzten 30 Tage
router.post('/api/data-path/open-trash', (req, res) => {
  if (!require('./zugriff')._isLocalRequest(req)) return res.status(403).json({ error: 'Ordner lassen sich nur auf dem PC öffnen, auf dem das PLM läuft.' });
  try { fs.mkdirSync(konfig.TRASH_DIR, { recursive: true }); }
  catch (e) { return res.status(500).json({ error: 'Papierkorb nicht verfügbar: ' + e.message }); }
  require('./programme').openFolder(konfig.TRASH_DIR).catch(e => console.error('Ordner öffnen:', e.message));
  res.json({ success: true, dir: konfig.TRASH_DIR });
});

router.put('/api/data-path', (req, res) => {
  const { data_dir } = req.body;
  if (!data_dir || typeof data_dir !== 'string') return res.status(400).json({ error: 'Datenverzeichnis fehlt' });
  const cfg = loadConfig();
  cfg.data_dir = data_dir.trim();
  saveConfig(cfg);
  res.json({ ok: true, message: 'Pfad gespeichert. Bitte Server neu starten damit die Änderung wirksam wird.' });
});

// -- DATA MOVE -------------------------------------------------
// Verschiebt das komplette Datenverzeichnis (Datenbank, Dateien, Backups,
// Checkout …) an einen neuen Ort: kopieren → prüfen → umschalten → aufräumen.
const dataMove = {
  running: false, done: false, error: null, phase: '', message: '',
  from: '', to: '', total_bytes: 0, copied_bytes: 0, total_files: 0, keep_source: false,
};

function dirStats(dir) {
  let bytes = 0, files = 0;
  const stack = [dir];
  while (stack.length) {
    let entries = [];
    const d = stack.pop();
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) stack.push(p);
      else if (e.isFile()) { files++; try { bytes += fs.statSync(p).size; } catch {} }
    }
  }
  return { bytes, files };
}

// Asynchron kopieren, damit der Server während des Umzugs erreichbar bleibt
// (Fortschrittsabfrage im Frontend) und nicht blockiert.
async function copyTree(src, dest, onBytes) {
  await fs.promises.mkdir(dest, { recursive: true });
  for (const e of await fs.promises.readdir(src, { withFileTypes: true })) {
    const s = path.join(src, e.name);
    const d = path.join(dest, e.name);
    if (e.isDirectory()) await copyTree(s, d, onBytes);
    else if (e.isFile()) {
      await fs.promises.copyFile(s, d);
      onBytes((await fs.promises.stat(d)).size);
    }
    // Symlinks/Sonderdateien werden übersprungen
  }
}

// true wenn child gleich parent ist oder darin liegt
function isInside(parent, child) {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel));
}

function fmtMB(b) { return (b / 1024 / 1024).toFixed(1) + ' MB'; }

async function runDataMove(target, keepSource, targetExisted) {
  const source = konfig.DATA_DIR;
  try {
    dataMove.phase = 'prepare';
    flushDb();                                  // ausstehende DB-Änderungen sichern
    dataMove.phase = 'copy';
    await copyTree(source, target, b => { dataMove.copied_bytes += b; });

    dataMove.phase = 'verify';
    const a = dirStats(source), b = dirStats(target);
    if (a.files !== b.files || a.bytes !== b.bytes) {
      throw new Error(`Prüfung fehlgeschlagen: alt ${a.files} Dateien / ${fmtMB(a.bytes)}, neu ${b.files} Dateien / ${fmtMB(b.bytes)}. Es wurde nichts gelöscht.`);
    }

    dataMove.phase = 'switch';
    const cfg = loadConfig();
    cfg.data_dir = target;
    saveConfig(cfg);
    const oldLock = sperre._lockFile();
    setDataDir(target);
    // Sperre und plm.db am neuen Ort gehören diesem PLM — es hat sie eben kopiert
    try { writeLock(); } catch {}
    _adoptDbOnDisk();
    datenbank.dbDirty = true;
    flushDb();                                  // DB aus dem Speicher an den neuen Ort schreiben
    if (keepSource) releaseLock(oldLock);       // die alte Kopie darf ein anderes PLM wieder nehmen

    if (!keepSource) {
      dataMove.phase = 'cleanup';
      fs.rmSync(source, { recursive: true, force: true });
    }

    dataMove.phase = 'done';
    dataMove.message = keepSource
      ? 'Daten kopiert. Der neue Pfad ist aktiv, die Daten am alten Ort bleiben erhalten.'
      : 'Daten verschoben. Der neue Pfad ist aktiv, der alte Ordner wurde gelöscht.';
    console.log('Datenverzeichnis umgestellt: ' + source + ' -> ' + target);
  } catch (err) {
    dataMove.error = err.message;
    console.error('Verschieben fehlgeschlagen:', err.message);
    // Nur aufräumen solange noch nicht umgeschaltet wurde — die Quelle bleibt unangetastet
    if (konfig.DATA_DIR === source) {
      try {
        if (targetExisted) for (const e of fs.readdirSync(target)) fs.rmSync(path.join(target, e), { recursive: true, force: true });
        else fs.rmSync(target, { recursive: true, force: true });
      } catch {}
    }
  } finally {
    dataMove.running = false;
    dataMove.done = !dataMove.error;
  }
}

router.post('/api/data-path/move', (req, res) => {
  if (dataMove.running) return res.status(409).json({ error: 'Es läuft bereits eine Verschiebung.' });
  const raw = String(req.body?.target_dir || '').trim();
  const keepSource = !!req.body?.keep_source;
  if (!raw) return res.status(400).json({ error: 'Zielpfad fehlt' });
  if (!path.isAbsolute(raw)) return res.status(400).json({ error: 'Bitte einen absoluten Pfad angeben.' });

  const target = path.resolve(raw);
  if (target === konfig.DATA_DIR) return res.status(400).json({ error: 'Das ist bereits das aktuelle Datenverzeichnis.' });
  if (isInside(konfig.DATA_DIR, target)) return res.status(400).json({ error: 'Das Ziel darf nicht innerhalb des aktuellen Datenverzeichnisses liegen.' });
  if (isInside(target, konfig.DATA_DIR)) return res.status(400).json({ error: 'Das Ziel darf kein übergeordneter Ordner des aktuellen Datenverzeichnisses sein.' });

  let targetExisted = false;
  try {
    const st = fs.statSync(target);
    if (!st.isDirectory()) return res.status(400).json({ error: 'Das Ziel ist eine Datei, kein Ordner.' });
    targetExisted = true;
    if (fs.readdirSync(target).length) return res.status(400).json({ error: 'Der Zielordner ist nicht leer. Bitte einen leeren oder noch nicht vorhandenen Ordner wählen.' });
    try { fs.accessSync(target, fs.constants.W_OK); }
    catch { return res.status(400).json({ error: 'Kein Schreibrecht im Zielordner: ' + target }); }
  } catch (err) {
    if (err.code !== 'ENOENT') return res.status(400).json({ error: 'Ziel nicht lesbar: ' + err.message });
    // Nicht probeweise anlegen: nächstgelegenen vorhandenen Ordner auf Schreibrecht prüfen.
    let parent = path.dirname(target);
    while (parent !== path.dirname(parent) && !fs.existsSync(parent)) parent = path.dirname(parent);
    try { fs.accessSync(parent, fs.constants.W_OK); }
    catch { return res.status(400).json({ error: 'Zielordner kann nicht angelegt werden — kein Schreibrecht in: ' + parent }); }
  }

  const src = dirStats(konfig.DATA_DIR);
  try {                                          // Platz am Ziel prüfen (10% Reserve)
    const st = fs.statfsSync(targetExisted ? target : path.dirname(target));
    const free = st.bsize * st.bavail;
    if (free < src.bytes * 1.1) {
      return res.status(400).json({ error: `Zu wenig Speicherplatz am Ziel: ${fmtMB(free)} frei, ${fmtMB(src.bytes)} benötigt.` });
    }
  } catch {}

  Object.assign(dataMove, {
    running: true, done: false, error: null, phase: 'prepare', message: '',
    from: konfig.DATA_DIR, to: target, total_bytes: src.bytes, copied_bytes: 0,
    total_files: src.files, keep_source: keepSource,
  });
  res.json({ ok: true, started: true, total_bytes: src.bytes, total_files: src.files });
  setImmediate(() => runDataMove(target, keepSource, targetExisted));
});

router.get('/api/data-path/move-status', (req, res) => {
  res.json({ ...dataMove, data_dir: konfig.DATA_DIR, db_path: konfig.DB_PATH, files_dir: konfig.FILES_DIR });
});
