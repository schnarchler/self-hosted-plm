// Kopie auf eine externe Festplatte, von Hand angestossen: Festplatte
// anschliessen → Einstellungen → Sicherung & Export → „Jetzt kopieren“.
// Ziel ist der Ordner PLM-Kopie im gewählten Ordner — ein vollständiges
// Datenverzeichnis (plm.db, files, backups, papierkorb). Kopiert wird nur, was
// neu oder geändert ist; auf der Festplatte wird nie etwas gelöscht. Zielordner
// und Zeitpunkt der letzten Kopie stehen in plm.config: Die Festplatte hängt
// an diesem PC (Laufwerksbuchstabe, Mount-Punkt).

const express = require('express');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const router = express.Router();

module.exports = { router, externalCopy: () => copyState, _needsCopy, _copyTarget };

const konfig = require('./konfig');
const datenbank = require('./datenbank');
const { flushDb } = require('./datenbank');
const { APP_VERSION } = require('./version');

const COPY_FOLDER = 'PLM-Kopie';
const COPY_DIRS = ['files', 'backups', 'papierkorb'];
const REMIND_DAYS = 7;   // so lange darf die letzte Kopie her sein, dann erinnert „Beenden“

const copyState = { running: false, phase: null, error: null, result: null,
  total_files: 0, done_files: 0, total_bytes: 0, done_bytes: 0, copied_files: 0, copied_bytes: 0 };

// Der Ordner PLM-Kopie im gewählten Ordner — oder der gewählte selbst, wenn er schon so heisst
function _copyTarget(dir) {
  return path.basename(dir) === COPY_FOLDER ? dir : path.join(dir, COPY_FOLDER);
}
const _inside = (parent, child) => {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};

// Angeschlossene Laufwerke zum Anklicken
function _drives() {
  const out = [];
  const isDir = p => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
  const list = (base, skip = []) => {
    let names = [];
    try { names = fs.readdirSync(base); } catch { return; }
    for (const n of names) if (!skip.includes(n) && !n.startsWith('.') && isDir(path.join(base, n))) out.push(path.join(base, n));
  };
  if (process.platform === 'win32') {
    const system = (process.env.SystemDrive || 'C:').toUpperCase();
    for (const l of 'DEFGHIJKLMNOPQRSTUVWXYZ') if (`${l}:` !== system && isDir(`${l}:\\`)) out.push(`${l}:\\`);
  } else if (process.platform === 'darwin') {
    list('/Volumes', ['Macintosh HD']);
  } else {
    let user = '';
    try { user = os.userInfo().username; } catch {}
    if (user) { list(`/run/media/${user}`); list(`/media/${user}`); }
    list('/media', [user]);
  }
  return [...new Set(out)];
}

// Kopieren, wenn es am Ziel fehlt oder anders ist. FAT/exFAT speichern die
// Zeit nur auf 2 s genau — darum mit Spielraum vergleichen.
function _needsCopy(src, dst) {
  if (!dst) return true;
  return src.size !== dst.size || Math.abs(src.mtimeMs - dst.mtimeMs) > 2000;
}

async function _collect(dir, out = []) {
  let entries = [];
  try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) await _collect(p, out);
    else if (e.isFile() && !e.name.endsWith('.tmp')) {
      try { const st = await fsp.stat(p); out.push({ p, size: st.size, mtimeMs: st.mtimeMs }); } catch {}
    }
  }
  return out;
}

async function _copyOne(j, src, dst) {
  let d = null;
  try { d = await fsp.stat(dst); } catch {}
  if (!_needsCopy(j, d)) return false;
  await fsp.mkdir(path.dirname(dst), { recursive: true });
  const tmp = dst + '.tmp';
  await fsp.copyFile(src, tmp);
  await fsp.rename(tmp, dst);
  try { await fsp.utimes(dst, new Date(), new Date(j.mtimeMs)); } catch {}
  return true;
}

const _README = at => `PLM-Kopie vom ${at.toLocaleString('de-CH')}

Dieser Ordner ist eine vollständige Kopie des PLM-Datenverzeichnisses:
  plm.db       die Datenbank (Stand der letzten Kopie)
  files/       alle Dateien
  backups/     die Sicherungen (ältere Stände der Datenbank)
  papierkorb/  ersetzte und gelöschte Dateien

PLM kopiert jedes Mal nur, was neu oder geändert ist, und löscht hier nie etwas.

Im Notfall (Festplatte des PCs defekt):
  1. PLM installieren, aber noch nicht starten.
  2. Diesen Ordner auf den PC kopieren, z. B. nach C:\\PLM-Daten.
  3. In plm.config die Zeile  data_dir=C:\\PLM-Daten  eintragen.
  4. PLM starten.
`;

async function runCopy(dir) {
  const dest = _copyTarget(dir);
  Object.assign(copyState, { running: true, phase: 'prepare', error: null, result: null,
    total_files: 0, done_files: 0, total_bytes: 0, done_bytes: 0, copied_files: 0, copied_bytes: 0 });
  const started = Date.now();
  try {
    await fsp.mkdir(dest, { recursive: true });
    // Zuerst den Stand der Datenbank festhalten: Jede Datei, auf die er verweist,
    // liegt jetzt schon im Datenordner und wird gleich mitkopiert. Die Datenbank
    // selbst kommt zuletzt — sie verweist so nie auf eine Datei, die noch fehlt.
    flushDb();
    const dbBuf = Buffer.from(datenbank.db.export());
    const source = konfig.DATA_DIR;
    const jobs = {};
    for (const sub of COPY_DIRS) jobs[sub] = await _collect(path.join(source, sub));
    copyState.total_files = Object.values(jobs).reduce((s, l) => s + l.length, 0);
    copyState.total_bytes = Object.values(jobs).reduce((s, l) => s + l.reduce((a, j) => a + j.size, 0), 0) + dbBuf.length;
    copyState.phase = 'copy';
    let vanished = 0;
    for (const sub of COPY_DIRS) {
      // Der Papierkorb zuletzt und frisch gelesen: Wurde eine Datei inzwischen
      // gelöscht, liegt sie jetzt dort
      const list = sub === 'papierkorb' ? await _collect(path.join(source, sub)) : jobs[sub];
      for (const j of list) {
        const dst = path.join(dest, path.relative(source, j.p));
        try {
          if (await _copyOne(j, j.p, dst)) { copyState.copied_files++; copyState.copied_bytes += j.size; }
        } catch (err) {
          if (err.code === 'ENOENT' && !fs.existsSync(j.p)) { vanished++; continue; }   // eben gelöscht oder ersetzt
          throw err;
        }
        copyState.done_files++;
        copyState.done_bytes += j.size;
      }
    }
    copyState.phase = 'db';
    await fsp.writeFile(path.join(dest, 'plm.db.tmp'), dbBuf);
    await fsp.rename(path.join(dest, 'plm.db.tmp'), path.join(dest, 'plm.db'));
    copyState.done_bytes += dbBuf.length;

    // Prüfen: Jede Datei des Datenordners liegt am Ziel, gleich gross
    copyState.phase = 'verify';
    let missing = 0;
    for (const j of jobs.files) {
      if (!fs.existsSync(j.p)) continue;
      try { if ((await fsp.stat(path.join(dest, 'files', path.relative(path.join(source, 'files'), j.p)))).size !== j.size) missing++; }
      catch { missing++; }
    }
    if (missing) throw new Error(`Prüfung fehlgeschlagen: ${missing} Datei(en) fehlen auf der Festplatte oder sind unvollständig.`);

    const at = new Date();
    const result = { at: at.toISOString(), dir: dest, files: jobs.files.length - vanished, copied_files: copyState.copied_files,
      copied_bytes: copyState.copied_bytes, seconds: Math.round((Date.now() - started) / 1000) };
    await fsp.writeFile(path.join(dest, 'kopie.json'), JSON.stringify({ ...result, from: source, version: APP_VERSION?.version || null }, null, 2));
    await fsp.writeFile(path.join(dest, 'LIESMICH.txt'), _README(at));
    konfig.saveConfig({ external_copy_last: result.at, external_copy_last_files: result.files });
    copyState.result = result;
    copyState.phase = 'done';
    console.log(`Externe Kopie: ${result.copied_files} neue/geänderte Datei(en) nach ${dest}`);
  } catch (err) {
    copyState.error = _copyError(err, dest);
    copyState.phase = 'error';
    console.error('Externe Kopie fehlgeschlagen:', err.message);
  } finally {
    copyState.running = false;
  }
}
function _copyError(err, dest) {
  if (err.code === 'ENOSPC') return `Kein Platz mehr auf der Festplatte (${dest}).`;
  if (err.code === 'EACCES' || err.code === 'EPERM' || err.code === 'EROFS') return `Kein Schreibrecht auf der Festplatte (${dest}).`;
  if (err.code === 'ENOENT' || err.code === 'EIO') return `Die Festplatte ist nicht mehr erreichbar — abgezogen? (${dest})`;
  return err.message;
}

function _info() {
  const cfg = konfig.loadConfig();
  const dir = cfg.external_copy_dir || '';
  const last = cfg.external_copy_last || null;
  const days = last ? Math.floor((Date.now() - Date.parse(last)) / 86400000) : null;
  let reachable = false;
  try { reachable = !!dir && fs.statSync(dir).isDirectory(); } catch {}
  return { dir, target: dir ? _copyTarget(dir) : null, reachable, last, last_files: +cfg.external_copy_last_files || null,
    days_since: days, remind: !!dir && (days == null || days >= REMIND_DAYS), remind_days: REMIND_DAYS,
    state: copyState, ...(copyState.phase === 'error' ? { message: copyState.error } : {}) };
}

router.get('/api/external-copy', (req, res) => res.json({ ..._info(), drives: _drives() }));

// Fehlt der Zielordner, legt „Jetzt kopieren“ ihn an — aber nur auf einem
// erreichbaren Laufwerk. Unter Linux und macOS ist eine nicht angeschlossene
// Festplatte bloss ein fehlender (oder leerer) Ordner unter /media, /run/media,
// /mnt oder /Volumes: Dort anzulegen hiesse, unbemerkt auf die interne Platte zu
// kopieren. Darum muss unter einem Einhängeort der vorhandene Teil des Pfads auf
// einem anderen Laufwerk liegen als der Einhängeort selbst. Unter Windows gibt es
// ein fehlendes Laufwerk (E:\) gar nicht erst — dort scheitert schon das Suchen.
function _mountPoints() {
  let user = '';
  try { user = os.userInfo().username; } catch {}
  return ['/Volumes', '/run/media', '/media', '/mnt', user && `/run/media/${user}`, user && `/media/${user}`].filter(Boolean);
}
function _driveReachable(abs) {
  let p = abs;
  while (!fs.existsSync(p)) {
    const up = path.dirname(p);
    if (up === p) return false;   // nicht einmal das Laufwerk ist da
    p = up;
  }
  if (process.platform === 'win32') return true;
  const mount = _mountPoints().find(m => _inside(m, abs) && m !== abs);
  if (!mount) return true;
  try { return fs.statSync(p).dev !== fs.statSync(mount).dev; } catch { return false; }
}

// Zielordner prüfen und merken: ein vorhandener Ordner, nicht im Datenordner.
// create: einen fehlenden Ordner auf einem erreichbaren Laufwerk anlegen
function _checkDir(raw, { create = false } = {}) {
  const dir = String(raw || '').trim();
  if (!dir) return { error: 'Bitte einen Ordner auf der externen Festplatte angeben.' };
  if (!path.isAbsolute(dir)) return { error: 'Bitte einen absoluten Pfad angeben.' };
  const abs = path.resolve(dir);
  if (_inside(konfig.DATA_DIR, abs) || _inside(_copyTarget(abs), konfig.DATA_DIR)) return { error: 'Die Kopie darf nicht im Datenverzeichnis liegen.' };
  let st, created = false;
  try { st = fs.statSync(abs); } catch {
    if (!create || !_driveReachable(abs)) return { error: 'Ordner nicht gefunden — ist die Festplatte angeschlossen?', missing: true };
    try { fs.mkdirSync(abs, { recursive: true }); st = fs.statSync(abs); created = true; }
    catch (e) { return { error: e.code === 'EACCES' || e.code === 'EPERM' || e.code === 'EROFS' ? 'Kein Schreibrecht im Zielordner.' : 'Ordner nicht gefunden — ist die Festplatte angeschlossen?', missing: true }; }
  }
  if (!st.isDirectory()) return { error: 'Das Ziel ist eine Datei, kein Ordner.' };
  try { fs.accessSync(abs, fs.constants.W_OK); } catch { return { error: 'Kein Schreibrecht im Zielordner.' }; }
  return { dir: abs, created };
}

router.put('/api/external-copy', (req, res) => {
  const c = _checkDir(req.body?.dir);
  if (c.error && !c.missing) return res.status(400).json({ error: c.error });
  // Nicht angeschlossen: trotzdem merken — kopiert wird, sobald sie da ist
  konfig.saveConfig({ external_copy_dir: c.dir || path.resolve(String(req.body.dir).trim()) });
  res.json(_info());
});

router.post('/api/external-copy', (req, res) => {
  if (copyState.running) return res.status(409).json({ error: 'Es läuft bereits eine Kopie.' });
  const c = _checkDir(req.body?.dir || konfig.loadConfig().external_copy_dir, { create: true });
  if (c.error) return res.status(400).json({ error: c.error });
  if (konfig.loadConfig().external_copy_dir !== c.dir) konfig.saveConfig({ external_copy_dir: c.dir });
  copyState.running = true;   // sofort, damit ein zweiter Klick abgewiesen wird
  setImmediate(() => runCopy(c.dir));
  res.json({ started: true, target: _copyTarget(c.dir), created: c.created ? c.dir : null });
});
