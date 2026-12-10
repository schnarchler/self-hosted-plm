// Stücklisten: Positionen, Mengen, Reihenfolge, Import aus STEP.

const express = require('express');
const router = express.Router();

module.exports = { router };

const { saveDb, run, get, all } = require('./datenbank');
const { flatBom, calcItemCost } = require('./kosten');
const { normUnit } = require('./einheiten');
const { getLatestRevision, getActiveRevision, rejectIfLocked } = require('./revisionsstand');
const { log } = require('./historie');

router.post('/api/revisions/:revId/bom', (req, res) => {
  const { child_item_id, quantity, unit, position, notes, child_rev_id } = req.body;
  if (rejectIfLocked(res, req.params.revId)) return;
  // Revision nur uebernehmen, wenn sie wirklich zu diesem Kind gehoert
  const pin = child_rev_id
    ? get('SELECT id FROM revisions WHERE id=? AND item_id=?', [child_rev_id, child_item_id])?.id || null
    : null;
  try {
    run('INSERT INTO bom (parent_rev_id,child_item_id,quantity,unit,position,notes,child_rev_id) VALUES (?,?,?,?,?,?,?)',
      [req.params.revId, child_item_id, quantity || 1, normUnit(unit), position || 999, notes || '', pin]);
    const childNo = get('SELECT item_number FROM items WHERE id=?', [child_item_id])?.item_number || ('Item ' + child_item_id);
    log('revision', req.params.revId, 'BOM: Position hinzugefügt', childNo + ' x' + (quantity || 1));
    res.json({ success: true });
  } catch { res.status(400).json({ error: 'Bereits in der BOM oder ungültig' }); }
});

router.put('/api/bom/:id/quantity', (req, res) => {
  const { quantity, unit } = req.body;
  if (rejectIfLocked(res, get('SELECT parent_rev_id FROM bom WHERE id=?', [req.params.id])?.parent_rev_id)) return;
  run('UPDATE bom SET quantity=?, unit=? WHERE id=?', [Math.max(1, Math.round(parseFloat(quantity)||1)), normUnit(unit), req.params.id]);
  saveDb();
  res.json({ success: true });
});

// Revision einer Stuecklistenposition fixieren oder wieder automatisch folgen lassen.
// rev_id = null/leer -> automatisch (Standard).
router.put('/api/bom/:id/revision', (req, res) => {
  const { rev_id } = req.body;
  const bom = get('SELECT b.*, i.item_number FROM bom b JOIN items i ON b.child_item_id=i.id WHERE b.id=?', [req.params.id]);
  if (!bom) return res.status(404).json({ error: 'Position nicht gefunden' });
  if (rejectIfLocked(res, bom.parent_rev_id)) return;

  if (rev_id == null || rev_id === '') {
    run('UPDATE bom SET child_rev_id=NULL WHERE id=?', [bom.id]);
    log('revision', bom.parent_rev_id, 'BOM: Revision', `${bom.item_number}: folgt wieder automatisch`);
    saveDb();
    return res.json({ success: true, child_rev_id: null });
  }

  const target = get('SELECT * FROM revisions WHERE id=? AND item_id=?', [rev_id, bom.child_item_id]);
  if (!target) return res.status(400).json({ error: 'Revision gehört nicht zu diesem Teil' });
  run('UPDATE bom SET child_rev_id=? WHERE id=?', [target.id, bom.id]);
  log('revision', bom.parent_rev_id, 'BOM: Revision', `${bom.item_number}: fixiert auf rev${target.rev}`);
  saveDb();
  res.json({ success: true, child_rev_id: target.id, rev: target.rev, status: target.status });
});

router.put('/api/revisions/:revId/bom-reorder', (req, res) => {
  const { order } = req.body; // array of bom ids in new order
  if (rejectIfLocked(res, req.params.revId)) return;
  order.forEach((id, idx) => run('UPDATE bom SET position=? WHERE id=? AND parent_rev_id=?', [idx+1, id, req.params.revId]));
  saveDb();
  res.json({ success: true });
});

router.delete('/api/bom/:id', (req, res) => {
  const bom = get('SELECT b.*, i.item_number FROM bom b JOIN items i ON b.child_item_id=i.id WHERE b.id=?', [req.params.id]);
  if (bom && rejectIfLocked(res, bom.parent_rev_id)) return;
  if (bom) log('revision', bom.parent_rev_id, 'BOM: Position entfernt', bom.item_number + ' x' + bom.quantity);
  run('DELETE FROM bom WHERE id=?', [req.params.id]);
  res.json({ success: true });
});

router.get('/api/projects/:id/items-for-bom', (req, res) => {
  const items = all("SELECT * FROM items WHERE project_id=? AND item_type IN ('asm','prt')", [req.params.id]);
  items.forEach(i => { i.latest_revision = getLatestRevision(i.id); });
  res.json(items);
});

router.get('/api/items-for-bom', (req, res) => {
  const q = req.query.q ? '%' + req.query.q + '%' : '%';
  const items = all(`SELECT i.*, p.number as project_number, p.name as project_name
    FROM items i JOIN projects p ON i.project_id=p.id
    WHERE i.item_type IN ('asm','prt') AND (i.item_number LIKE ? OR i.name LIKE ? OR p.number LIKE ?)
    ORDER BY p.number, i.item_number LIMIT 40`, [q, q, q]);
  items.forEach(i => { i.latest_revision = getLatestRevision(i.id); });
  res.json(items);
});

router.post('/api/revisions/:revId/bom-bulk', (req, res) => {
  const { entries } = req.body;
  if (!Array.isArray(entries) || !entries.length) return res.status(400).json({ error: 'Keine Einträge' });
  const rev = get('SELECT * FROM revisions WHERE id=?', [req.params.revId]);
  if (!rev) return res.status(404).json({ error: 'Revision nicht gefunden' });
  if (rejectIfLocked(res, rev.id)) return;
  try {
    let pos = (get('SELECT MAX(position) as m FROM bom WHERE parent_rev_id=?', [req.params.revId])?.m || 0) + 1;
    let count = 0;
    for (const e of entries) {
      try {
        run('INSERT INTO bom (parent_rev_id,child_item_id,quantity,unit,position) VALUES (?,?,?,?,?)',
          [req.params.revId, e.child_item_id, e.quantity || 1, normUnit(e.unit), pos++]);
        count++;
      } catch {} // skip duplicates
    }
    log('revision', req.params.revId, 'BOM importiert', `${count} Positionen aus STEP importiert`);
    res.json({ success: true, count });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Teile einer Baugruppe mit Kalkulationsdaten — für „Aus BOM kalkulieren“ im Auftrag
router.get('/api/items/:id/bom-for-quote', (req, res) => {
  const item = get('SELECT * FROM items WHERE id=?', [req.params.id]);
  if (!item) return res.status(404).json({ error: 'Nicht gefunden' });
  const rev = getActiveRevision(item.id);
  if (!rev) return res.json([]);
  // Virtuelle Baugruppen aufgelöst: kalkuliert werden ihre Teile, Mengen multipliziert
  const bom = flatBom(rev.id, 'i.id, i.item_number, i.name, i.item_type, i.weight_g, i.default_price')
    .map(({ child_item_id, position, ...b }) => b);
  bom.forEach(b => { b.manufacturing_cost = calcItemCost(b.id); });
  res.json(bom);
});
