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
function apply3mfPrintSettings(revId, filePath, displayName, { overwrite = false } = {}) {
  try {
    const buf = fs.readFileSync(filePath);
    const parsed = parse3mfSettings(buf);
    const vals = parsed.settings ? printSettingsFrom3mf(parsed.settings) : {};
    // Geslict: Druckzeit und Filament pro Stück (Platte ÷ Teile darauf)
    const slice = parse3mfSlice(buf);
    if (slice) {
      const n = slice.objects || 1;
      if (slice.print_h > 0) vals.print_duration = Math.round(slice.print_h / n * 1000) / 1000;
      if (slice.filament_g > 0) vals.filament_weight_total = Math.round(slice.filament_g / n * 100) / 100;
    }
    if (!Object.keys(vals).length) return 0;
    const cur = get('SELECT * FROM print_settings WHERE revision_id=?', [revId]);
    const empty = k => !cur || cur[k] === null || cur[k] === '';
    const cols = Object.keys(vals).filter(k => vals[k] !== null && (overwrite ? !cur || String(cur[k]) !== String(vals[k]) : empty(k)));
    if (!cols.length) return 0;
    if (!cur) run('INSERT INTO print_settings (revision_id) VALUES (?)', [revId]);
    run(`UPDATE print_settings SET ${cols.map(c => c + '=?').join(',')} WHERE revision_id=?`,
      [...cols.map(c => vals[c]), revId]);
    log('revision', revId, 'Druckparameter', `${cols.length} Werte aus ${displayName} ${overwrite ? 'aktualisiert' : 'übernommen'}`);
    return cols.length;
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

router.get('/api/datasets/:id/download', (req, res) => {
  const ds = get('SELECT * FROM datasets WHERE id=?', [req.params.id]);
  if (!ds) return res.status(404).json({ error: 'Nicht gefunden' });
  const fp = path.join(konfig.FILES_DIR, ds.filename);
  if (!fs.existsSync(fp)) return res.status(404).json({ error: 'Datei fehlt' });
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
