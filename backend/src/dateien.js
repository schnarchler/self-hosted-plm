// Dateien im Datenordner: sicher ersetzen (Sperren unter Windows), Papierkorb,
// Hochladen (multer) und Dateitypen.

const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

module.exports = {
  _replaceFile, trashFile, trashExternal, purgeTrash, mimeType, guessType,
  get TRASH_KEEP_DAYS() { return TRASH_KEEP_DAYS; },
  get upload() { return upload; },
  get _samePath() { return _samePath; },
};

const konfig = require('./konfig');
const { _keepUser } = require('./benutzer');

// ── DATEI ERSETZEN ────────────────────────────────────────────
// Unter Windows sperren Sync-Programme (Proton Drive, OneDrive), Virenscanner
// und die Suche eine Datei, während sie sie lesen — Umbenennen darüber
// scheitert dann mit EPERM/EBUSY. Kurz warten und neu versuchen; hält die
// Sperre an, den Inhalt direkt hineinkopieren: Gesperrt ist meist nur das
// Ersetzen, nicht das Schreiben. Die .tmp-Datei bleibt bis dahin als
// vollständige Kopie liegen.
const FILE_LOCK_CODES = ['EPERM', 'EBUSY', 'EACCES'];
function _sleepSync(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }
function _replaceFile(tmpPath, destPath, { tries = 8, sleep = _sleepSync } = {}) {
  for (let i = 0; ; i++) {
    try { fs.renameSync(tmpPath, destPath); return 'renamed'; }
    catch (err) {
      if (!FILE_LOCK_CODES.includes(err.code)) throw err;
      if (i < tries) { sleep(40 * (i + 1)); continue; }   // zusammen höchstens ~1.4 s
      fs.copyFileSync(tmpPath, destPath);
      try { fs.unlinkSync(tmpPath); } catch {}
      return 'copied';
    }
  }
}
// ── ENDE DATEI ERSETZEN

// -- PAPIERKORB -------------------------------------------------
// Gelöschte Dateien wandern in den Papierkorb, statt sofort zu verschwinden.
// Wird eine ältere Sicherung wiederhergestellt, holt PLM die Dateien, auf die
// sie noch verweist, von dort zurück. Nach TRASH_KEEP_DAYS werden sie beim
// Start endgültig entfernt.
const TRASH_KEEP_DAYS = 30;
function trashFile(filename) {
  if (!filename) return;
  const src = path.join(konfig.FILES_DIR, filename);
  if (!fs.existsSync(src)) return;
  try {
    fs.mkdirSync(konfig.TRASH_DIR, { recursive: true });
    const dest = path.join(konfig.TRASH_DIR, filename);
    try { fs.renameSync(src, dest); }
    catch { fs.copyFileSync(src, dest); fs.unlinkSync(src); }
    const now = new Date();
    fs.utimesSync(dest, now, now);   // Löschzeitpunkt, nicht Upload-Zeitpunkt
  } catch (err) {
    console.error('Papierkorb nicht verfügbar, Datei wird direkt gelöscht:', err.message);
    try { fs.unlinkSync(src); } catch {}
  }
}
// Datei ausserhalb des Datenordners (Checkout, Slicer, Produktion), die PLM
// nicht hat, in den Papierkorb legen statt löschen: Name mit Zeitstempel und
// Herkunft, z. B. 2026-12-27_1430_0028-prt-001_Entwurf.par. Liefert false,
// wenn das nicht ging — dann bleibt die Datei, wo sie ist.
function trashExternal(src, label = path.basename(src)) {
  try {
    fs.mkdirSync(konfig.TRASH_DIR, { recursive: true });
    const now = new Date();
    const two = n => String(n).padStart(2, '0');   // Ortszeit, wie im Dateimanager
    const stamp = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}_${two(now.getHours())}${two(now.getMinutes())}`;
    const safe = String(label).replace(/[\\/:*?"<>|]+/g, '_');
    let dest = path.join(konfig.TRASH_DIR, `${stamp}_${safe}`);
    for (let n = 2; fs.existsSync(dest); n++) dest = path.join(konfig.TRASH_DIR, `${stamp}_${n}_${safe}`);
    try { fs.renameSync(src, dest); }
    catch { fs.copyFileSync(src, dest); try { fs.chmodSync(src, 0o666); } catch {} fs.unlinkSync(src); }   // anderes Laufwerk
    try { fs.chmodSync(dest, 0o666); } catch {}   // ausgecheckt schreibgeschützt
    fs.utimesSync(dest, now, now);
    return true;
  } catch (err) {
    console.error('Papierkorb nicht verfügbar, Datei bleibt:', src, err.message);
    return false;
  }
}
// Endgültig gelöscht wird nach TRASH_KEEP_DAYS — ausser eine Sicherung verweist
// noch auf die Datei (keep): Sonst fehlte sie, wenn jemand eine Monats- oder
// Jahressicherung zurückspielt.
function purgeTrash(keep = () => new Set()) {
  if (!fs.existsSync(konfig.TRASH_DIR)) return;
  const limit = Date.now() - TRASH_KEEP_DAYS * 86400000;
  const old = [];
  for (const f of fs.readdirSync(konfig.TRASH_DIR)) {
    const p = path.join(konfig.TRASH_DIR, f);
    try { const st = fs.statSync(p); if (st.isFile() && st.mtimeMs < limit) old.push({ f, p }); } catch {}
  }
  if (!old.length) return;
  const needed = keep();
  let removed = 0;
  for (const { f, p } of old) {
    if (needed.has(f)) continue;
    try { fs.unlinkSync(p); removed++; } catch {}
  }
  if (removed) console.log(`  Papierkorb: ${removed} Datei(en) älter als ${TRASH_KEEP_DAYS} Tage entfernt`);
  if (old.length - removed) console.log(`  Papierkorb: ${old.length - removed} ältere Datei(en) bleiben, Sicherungen brauchen sie noch`);
}

function mimeType(filename) {
  const ext = path.extname(filename).toLowerCase().slice(1);
  const map = {
    pdf: 'application/pdf',
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
    gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp',
    txt: 'text/plain', md: 'text/plain', csv: 'text/csv',
    gcode: 'text/plain', nc: 'text/plain', bgcode: 'text/plain',
    json: 'application/json',
    stl: 'model/stl', obj: 'model/obj', '3mf': 'model/3mf',
    step: 'application/step', stp: 'application/step',
    iges: 'application/iges', igs: 'application/iges',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    doc: 'application/msword',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    xls: 'application/vnd.ms-excel',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    ppt: 'application/vnd.ms-powerpoint',
    zip: 'application/zip', '7z': 'application/x-7z-compressed',
  };
  return map[ext] || 'application/octet-stream';
}

function guessType(filename) {
  const ext = path.extname(filename).toLowerCase().slice(1);
  if (['stl','obj','3mf','step','stp','iges','igs','f3d','blend','fcstd','ipt','iam','sldprt','sldasm','par','asm','prt','catpart','catproduct','jt','x_t','x_b'].includes(ext)) return 'CAD';
  if (['gcode','bgcode','nc','cnc'].includes(ext)) return 'GCODE';
  if (['pdf'].includes(ext)) return 'PDF';
  if (['png','jpg','jpeg','gif','webp','svg'].includes(ext)) return 'IMAGE';
  if (['xlsx','xls','csv','ods'].includes(ext)) return 'SPREADSHEET';
  if (['docx','doc','odt','txt','md'].includes(ext)) return 'DOC';
  return 'OTHER';
}

// -- MULTER -----------------------------------------------------
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, konfig.FILES_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, Date.now() + '-' + crypto.randomBytes(4).toString('hex') + ext);
  }
});
// defParamCharset utf8: sonst kommen Umlaute in hochgeladenen Dateinamen als Zeichensalat an
const upload = _keepUser(multer({ storage, limits: { fileSize: 1024 * 1024 * 1024 }, defParamCharset: 'utf8' }));

// Derselbe Pfad? Unter Windows ohne Unterschied von Gross- und Kleinschreibung
const _samePath = (a, b) => process.platform === 'win32'
  ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase() : path.resolve(a) === path.resolve(b);
