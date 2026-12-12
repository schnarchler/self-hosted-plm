// Datensätze: die Dateien einer Revision hochladen, herunterladen, ändern
// und löschen.

const express = require('express');
const path = require('path');
const fs = require('fs');
const router = express.Router();

module.exports = { router };

const konfig = require('./konfig');
const { saveDb, run, get, all, runGetId } = require('./datenbank');
const { trashFile, guessType, upload } = require('./dateien');
const { printSettingsFrom3mf, parse3mfSettings } = require('./dateiformate');
const { rejectIfLocked } = require('./revisionsstand');
const { log } = require('./historie');
const { thumbPath, meshPath } = require('./vorschau');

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

  // 3MF enthaelt die Slicer-Konfiguration — Druckparameter automatisch
  // uebernehmen, statt sie noch einmal von Hand einzutippen. Bereits
  // gefuellte Felder bleiben unangetastet.
  if (ext === '.3mf') {
    try {
      const parsed = parse3mfSettings(fs.readFileSync(path.join(konfig.FILES_DIR, req.file.filename)));
      if (parsed.settings) {
        const vals = printSettingsFrom3mf(parsed.settings);
        const cur = get('SELECT * FROM print_settings WHERE revision_id=?', [rev.id]);
        const cols = Object.keys(vals).filter(k => vals[k] !== null && (!cur || cur[k] === null || cur[k] === ''));
        if (cols.length) {
          if (!cur) run('INSERT INTO print_settings (revision_id) VALUES (?)', [rev.id]);
          run(`UPDATE print_settings SET ${cols.map(c => c + '=?').join(',')} WHERE revision_id=?`,
            [...cols.map(c => vals[c]), rev.id]);
          log('revision', rev.id, 'Druckparameter', `${cols.length} Werte aus ${displayName} übernommen`);
        }
      }
    } catch (e) { console.error('3MF-Auswertung fehlgeschlagen:', e.message); }
  }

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
