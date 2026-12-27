// Datensätze: die Dateien einer Revision hochladen, herunterladen, ändern
// und löschen.

const express = require('express');
const path = require('path');
const fs = require('fs');
const router = express.Router();

module.exports = { router, apply3mfPrintSettings };

const konfig = require('./konfig');
const { saveDb, run, get, all, runGetId } = require('./datenbank');
const { trashFile, guessType, upload } = require('./dateien');
const { printSettingsFrom3mf, parse3mfSettings, parse3mfSlice } = require('./dateiformate');
const { rejectIfLocked } = require('./revisionsstand');
const { log } = require('./historie');
const { thumbPath, meshPath } = require('./vorschau');

// 3MF enthält die Slicer-Konfiguration — Druckparameter automatisch übernehmen,
// statt sie noch einmal von Hand einzutippen. Beim Hinzufügen werden nur leere
// Felder gefüllt; overwrite (eine geänderte 3MF ersetzt die alte, z. B. beim
// Einchecken) übernimmt alle Werte, die in der Datei stehen.
// Werte aus einer 3MF: Slicer-Einstellungen und, wenn geslict, Druckzeit und
// Filament pro Stück (Platte ÷ Teile darauf). Wirft, wenn die Datei kaputt ist.
function read3mfPrintValues(filePath) {
  const buf = fs.readFileSync(filePath);
  const parsed = parse3mfSettings(buf);
  const vals = parsed.settings ? printSettingsFrom3mf(parsed.settings) : {};
  const slice = parse3mfSlice(buf);
  if (slice) {
    const n = slice.objects || 1;
    if (slice.print_h > 0) vals.print_duration = Math.round(slice.print_h / n * 1000) / 1000;
    if (slice.filament_g > 0) vals.filament_weight_total = Math.round(slice.filament_g / n * 100) / 100;
  }
  for (const k of Object.keys(vals)) if (vals[k] === null || vals[k] === undefined) delete vals[k];
  return vals;
}

// Werte in die Druckparameter der Revision schreiben; gibt die Zahl der
// geänderten Felder zurück
function writePrintValues(revId, vals, displayName, overwrite) {
  const cur = get('SELECT * FROM print_settings WHERE revision_id=?', [revId]);
  const empty = k => !cur || cur[k] === null || cur[k] === '';
  const cols = Object.keys(vals).filter(k => overwrite ? !cur || String(cur[k]) !== String(vals[k]) : empty(k));
  if (!cols.length) return 0;
  if (!cur) run('INSERT INTO print_settings (revision_id) VALUES (?)', [revId]);
  run(`UPDATE print_settings SET ${cols.map(c => c + '=?').join(',')} WHERE revision_id=?`,
    [...cols.map(c => vals[c]), revId]);
  log('revision', revId, 'Druckparameter', `${cols.length} Werte aus ${displayName} ${overwrite ? 'aktualisiert' : 'übernommen'}`);
  return cols.length;
}

function apply3mfPrintSettings(revId, filePath, displayName, { overwrite = false } = {}) {
  try {
    return writePrintValues(revId, read3mfPrintValues(filePath), displayName, overwrite);
  } catch (e) {
    console.error('3MF-Auswertung fehlgeschlagen:', e.message);
    return 0;
  }
}

router.post('/api/revisions/:revId/datasets', upload.single('file'), (req, res) => {
  const rev = get('SELECT * FROM revisions WHERE id=?', [req.params.revId]);
  if (!rev) return res.status(404).json({ error: 'Revision nicht gefunden' });
  if (!req.file) return res.status(400).json({ error: 'Keine Datei' });
  if (rejectIfLocked(res, rev.id)) {
    try { fs.unlinkSync(req.file.path); } catch {}
    return;
  }
  const { notes, version } = req.body;
  const dsType = guessType(req.file.originalname);
  const item = get('SELECT item_number FROM items WHERE id=?', [rev.item_id]);
  const ext  = path.extname(req.file.originalname).toLowerCase();
  const base = item ? `${item.item_number}_rev${rev.rev}` : path.basename(req.file.originalname, ext);
  // Avoid duplicate names: check existing datasets for this revision
  const existing = all('SELECT original_name FROM datasets WHERE revision_id=?', [rev.id]);
  let displayName = base + ext;
  if (existing.some(d => d.original_name === displayName)) {
    let n = 2;
    while (existing.some(d => d.original_name === `${base}_${n}${ext}`)) n++;
    displayName = `${base}_${n}${ext}`;
  }
  // Die Datei wird auf {Artikelnr}_rev{X} umbenannt — den ursprünglichen Dateinamen
  // als Notiz festhalten, sonst geht er verloren.
  const origName = req.file.originalname;
  const finalNotes = displayName !== origName
    ? (notes ? `${notes} · ${origName}` : origName)
    : (notes || '');
  const id = runGetId('INSERT INTO datasets (revision_id,ds_type,filename,original_name,file_size,version,notes) VALUES (?,?,?,?,?,?,?)',
    [rev.id, dsType, req.file.filename, displayName, req.file.size, version || '1', finalNotes]);
  log('revision', rev.id, 'Datei hinzugefügt', displayName + ' (' + dsType + ')');

  // Bereits gefüllte Druckparameter bleiben beim Hinzufügen unangetastet
  if (ext === '.3mf') apply3mfPrintSettings(rev.id, path.join(konfig.FILES_DIR, req.file.filename), displayName);

  saveDb();
  res.json(get('SELECT * FROM datasets WHERE id=?', [id]));
});

// 3MF der Revision neu einlesen, z. B. wenn beim Hochladen etwas nicht sauber
// gelesen wurde: alle Werte aus der Datei ersetzen die Druckparameter, Felder,
// die in der Datei fehlen, bleiben. Ohne dataset_id die neueste 3MF.
router.post('/api/revisions/:revId/reread-3mf', (req, res) => {
  const rev = get('SELECT * FROM revisions WHERE id=?', [req.params.revId]);
  if (!rev) return res.status(404).json({ error: 'Revision nicht gefunden' });
  if (rejectIfLocked(res, rev.id)) return;
  const files = all('SELECT * FROM datasets WHERE revision_id=? ORDER BY id DESC', [rev.id])
    .filter(d => path.extname(d.original_name || d.filename || '').toLowerCase() === '.3mf');
  const ds = req.body?.dataset_id ? files.find(d => d.id === Number(req.body.dataset_id)) : files[0];
  if (!ds) return res.status(404).json({ error: 'Keine 3MF-Datei in dieser Revision' });
  const fp = path.join(konfig.FILES_DIR, ds.filename);
  if (!fs.existsSync(fp)) return res.status(404).json({ error: 'Datei fehlt' });
  let vals;
  try { vals = read3mfPrintValues(fp); }
  catch (e) { return res.status(422).json({ error: `Die 3MF-Datei lässt sich nicht lesen: ${e.message}` }); }
  const found = Object.keys(vals).length;
  if (!found) return res.status(422).json({ error: 'In der 3MF-Datei stehen keine Druckparameter' });
  const changed = writePrintValues(rev.id, vals, ds.original_name, true);
  saveDb();
  res.json({ file: ds.original_name, found, changed,
    print_settings: get('SELECT * FROM print_settings WHERE revision_id=?', [rev.id]) });
});

router.get('/api/datasets/:id/download', (req, res) => {
  const ds = get('SELECT * FROM datasets WHERE id=?', [req.params.id]);
  if (!ds) return res.status(404).json({ error: 'Nicht gefunden' });
  const fp = path.join(konfig.FILES_DIR, ds.filename);
  if (!fs.existsSync(fp)) return res.status(404).json({ error: 'Datei fehlt' });
  // Die 3D-Vorschau einer STL lädt von hier; nach dem Einchecken liegt unter
  // derselben Adresse eine neue Datei — nicht ungefragt die alte aus dem Cache
  res.setHeader('Cache-Control', 'private, no-cache');
  res.download(fp, ds.original_name);
});

// PDF im Browser anzeigen (Vorschau bei Dokumenten). Nur PDF: andere Dateien
// (z. B. HTML) inline auszuliefern, liesse sie im Browser laufen.
router.get('/api/datasets/:id/view', (req, res) => {
  const ds = get('SELECT * FROM datasets WHERE id=?', [req.params.id]);
  if (!ds) return res.status(404).json({ error: 'Nicht gefunden' });
  if (!/\.pdf$/i.test(ds.original_name || '')) return res.status(400).json({ error: 'Nur PDF-Dateien lassen sich so anzeigen' });
  const fp = path.join(konfig.FILES_DIR, ds.filename);
  if (!fs.existsSync(fp)) return res.status(404).json({ error: 'Datei fehlt' });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'inline; filename="' + String(ds.original_name).replace(/["\r\n]/g, '') + '"');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(fp);
});

router.put('/api/datasets/:id', (req, res) => {
  const { notes, original_name } = req.body;
  const ds = get('SELECT * FROM datasets WHERE id=?', [req.params.id]);
  if (!ds) return res.status(404).json({ error: 'Nicht gefunden' });
  if (rejectIfLocked(res, ds.revision_id)) return;
  run('UPDATE datasets SET notes=?,original_name=? WHERE id=?', [notes||'', original_name||ds.original_name, req.params.id]);
  res.json(get('SELECT * FROM datasets WHERE id=?', [req.params.id]));
});

router.delete('/api/datasets/:id', (req, res) => {
  const ds = get('SELECT * FROM datasets WHERE id=?', [req.params.id]);
  if (!ds) return res.status(404).json({ error: 'Nicht gefunden' });
  if (rejectIfLocked(res, ds.revision_id)) return;
  trashFile(ds.filename);
  try { fs.unlinkSync(thumbPath(ds)); } catch {}   // aus dem Papierkorb zurück: wird neu geholt
  try { fs.unlinkSync(meshPath(ds)); } catch {}
  run('DELETE FROM datasets WHERE id=?', [ds.id]);
  log('revision', ds.revision_id, 'Datei gelöscht', ds.original_name);
  res.json({ success: true });
});
