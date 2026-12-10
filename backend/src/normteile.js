// Normteile, ihre Dateien und Normteile in Stücklisten.

const express = require('express');
const path = require('path');
const fs = require('fs');
const router = express.Router();

module.exports = { router };

const konfig = require('./konfig');
const { saveDb, run, get, all, runGetId } = require('./datenbank');
const { trashFile, guessType, upload } = require('./dateien');
const { normUnit, normStandard } = require('./einheiten');
const { rejectIfLocked } = require('./revisionsstand');
const { log } = require('./historie');
const { meshPath } = require('./vorschau');

router.get('/api/standard-parts', (req, res) => {
  res.json(all('SELECT * FROM standard_parts ORDER BY standard, std_number, size, designation'));
});

router.get('/api/standard-parts/export', (req, res) => {
  const parts = all('SELECT designation,standard,std_number,name,size,material,manufacturer,unit_price,weight_g,notes FROM standard_parts ORDER BY standard,std_number,size,designation');
  res.setHeader('Content-Disposition', 'attachment; filename="normteile.json"');
  res.setHeader('Content-Type', 'application/json');
  res.send(JSON.stringify({ version: 1, exported: new Date().toISOString(), parts }, null, 2));
});

router.post('/api/standard-parts/import', (req, res) => {
  const { parts } = req.body;
  if (!Array.isArray(parts)) return res.status(400).json({ error: 'Ungültiges Format' });
  const existing = new Set(all('SELECT designation FROM standard_parts').map(p => p.designation));
  let added = 0, skipped = 0;
  for (const p of parts) {
    if (!p.designation) continue;
    if (existing.has(p.designation)) { skipped++; continue; }
    runGetId('INSERT INTO standard_parts (designation,standard,std_number,name,size,material,manufacturer,unit_price,weight_g,notes) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [p.designation, normStandard(p.standard), p.std_number||'', p.name||'', p.size||'', p.material||'', p.manufacturer||'', p.unit_price||null, p.weight_g||null, p.notes||'']);
    existing.add(p.designation);
    added++;
  }
  saveDb();
  res.json({ added, skipped });
});

router.post('/api/standard-parts', (req, res) => {
  const { designation, standard, std_number, name, size, material, manufacturer, unit_price, weight_g, notes } = req.body;
  if (!designation) return res.status(400).json({ error: 'Bezeichnung fehlt' });
  const id = runGetId('INSERT INTO standard_parts (designation,standard,std_number,name,size,material,manufacturer,unit_price,weight_g,notes) VALUES (?,?,?,?,?,?,?,?,?,?)',
    [designation, normStandard(standard), std_number||'', name||'', size||'', material||'', String(manufacturer||'').trim(), unit_price||null, weight_g||null, notes||'']);
  res.json(get('SELECT * FROM standard_parts WHERE id=?', [id]));
});

router.post('/api/standard-parts/:id/clone', (req, res) => {
  const p = get('SELECT * FROM standard_parts WHERE id=?', [req.params.id]);
  if (!p) return res.status(404).json({ error: 'Nicht gefunden' });
  const newId = runGetId('INSERT INTO standard_parts (designation,standard,std_number,name,size,material,manufacturer,unit_price,weight_g,notes) VALUES (?,?,?,?,?,?,?,?,?,?)',
    [p.designation, normStandard(p.standard), p.std_number||'', p.name||'', p.size||'', p.material||'', p.manufacturer||'', p.unit_price||null, p.weight_g||null, p.notes||'']);
  saveDb();
  res.json(get('SELECT * FROM standard_parts WHERE id=?', [newId]));
});

router.put('/api/standard-parts/:id', (req, res) => {
  const { designation, standard, std_number, name, size, material, manufacturer, unit_price, weight_g, notes } = req.body;
  if (!designation) return res.status(400).json({ error: 'Bezeichnung fehlt' });
  const cur = get('SELECT manufacturer FROM standard_parts WHERE id=?', [req.params.id]);
  // Ohne Feld (ältere Oberfläche) bleibt der Hersteller stehen
  const mf = 'manufacturer' in req.body ? String(manufacturer || '').trim() : (cur?.manufacturer || '');
  run('UPDATE standard_parts SET designation=?,standard=?,std_number=?,name=?,size=?,material=?,manufacturer=?,unit_price=?,weight_g=?,notes=? WHERE id=?',
    [designation, normStandard(standard), std_number||'', name||'', size||'', material||'', mf, unit_price||null, weight_g||null, notes||'', req.params.id]);
  res.json(get('SELECT * FROM standard_parts WHERE id=?', [req.params.id]));
});

router.delete('/api/standard-parts/:id', (req, res) => {
  // delete associated files from disk
  const files = all('SELECT * FROM standard_part_files WHERE std_part_id=?', [req.params.id]);
  files.forEach(f => { trashFile(f.filename); try { fs.unlinkSync(meshPath(f)); } catch {} });
  run('DELETE FROM standard_parts WHERE id=?', [req.params.id]);
  res.json({ success: true });
});

router.get('/api/standard-parts/:id/files', (req, res) => {
  res.json(all('SELECT * FROM standard_part_files WHERE std_part_id=? ORDER BY uploaded_at DESC', [req.params.id]));
});

router.post('/api/standard-parts/:id/files', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Keine Datei' });
  const dsType = guessType(req.file.originalname);
  const id = runGetId('INSERT INTO standard_part_files (std_part_id,filename,original_name,file_size,ds_type,notes) VALUES (?,?,?,?,?,?)',
    [req.params.id, req.file.filename, req.file.originalname, req.file.size, dsType, req.body.notes || req.file.originalname]);
  res.json(get('SELECT * FROM standard_part_files WHERE id=?', [id]));
});

router.get('/api/standard-part-files/:id/download', (req, res) => {
  const f = get('SELECT * FROM standard_part_files WHERE id=?', [req.params.id]);
  if (!f) return res.status(404).json({ error: 'Nicht gefunden' });
  const fp = path.join(konfig.FILES_DIR, f.filename);
  if (!fs.existsSync(fp)) return res.status(404).json({ error: 'Datei fehlt' });
  res.download(fp, f.original_name);
});

router.delete('/api/standard-part-files/:id', (req, res) => {
  const f = get('SELECT * FROM standard_part_files WHERE id=?', [req.params.id]);
  if (!f) return res.status(404).json({ error: 'Nicht gefunden' });
  trashFile(f.filename);
  try { fs.unlinkSync(meshPath(f)); } catch {}   // Netz der 3D-Vorschau
  run('DELETE FROM standard_part_files WHERE id=?', [req.params.id]);
  res.json({ success: true });
});

router.post('/api/revisions/:revId/bom-std', (req, res) => {
  const { std_part_id, quantity, unit, notes } = req.body;
  if (rejectIfLocked(res, req.params.revId)) return;
  const sp = get('SELECT * FROM standard_parts WHERE id=?', [std_part_id]);
  if (!sp) return res.status(404).json({ error: 'Normteil nicht gefunden' });
  try {
    const pos = (get('SELECT MAX(position) as m FROM bom_std_parts WHERE parent_rev_id=?', [req.params.revId])?.m || 0) + 1;
    const id = runGetId('INSERT INTO bom_std_parts (parent_rev_id,std_part_id,quantity,unit,position,notes) VALUES (?,?,?,?,?,?)',
      [req.params.revId, std_part_id, quantity||1, normUnit(unit), pos, notes||'']);
    log('revision', req.params.revId, 'BOM: Position hinzugefügt', sp.designation + ' x' + (quantity||1));
    res.json({ success: true, id });
  } catch { res.status(400).json({ error: 'Bereits in der BOM vorhanden' }); }
});

router.put('/api/bom-std/:id/quantity', (req, res) => {
  const { quantity, unit } = req.body;
  if (rejectIfLocked(res, get('SELECT parent_rev_id FROM bom_std_parts WHERE id=?', [req.params.id])?.parent_rev_id)) return;
  run('UPDATE bom_std_parts SET quantity=?, unit=? WHERE id=?', [Math.max(1, Math.round(parseFloat(quantity)||1)), normUnit(unit), req.params.id]);
  saveDb();
  res.json({ success: true });
});

router.put('/api/revisions/:revId/bom-std-reorder', (req, res) => {
  const { order } = req.body; // array of bom_std_parts ids in new order
  if (rejectIfLocked(res, req.params.revId)) return;
  order.forEach((id, idx) => run('UPDATE bom_std_parts SET position=? WHERE id=? AND parent_rev_id=?', [idx+1, id, req.params.revId]));
  saveDb();
  res.json({ success: true });
});

router.delete('/api/bom-std/:id', (req, res) => {
  const row = get('SELECT bs.*, sp.designation FROM bom_std_parts bs JOIN standard_parts sp ON bs.std_part_id=sp.id WHERE bs.id=?', [req.params.id]);
  if (row && rejectIfLocked(res, row.parent_rev_id)) return;
  if (row) log('revision', row.parent_rev_id, 'BOM: Position entfernt', row.designation);
  run('DELETE FROM bom_std_parts WHERE id=?', [req.params.id]);
  res.json({ success: true });
});
