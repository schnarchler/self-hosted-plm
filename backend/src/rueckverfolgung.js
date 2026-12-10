// Rückverfolgung: welche Revision und welches Material in einer Lieferung
// steckt.

const express = require('express');
const router = express.Router();

module.exports = {
  router,
  get _userName() { return _userName; },
};

const { run, get, all } = require('./datenbank');
const { getActiveRevision } = require('./revisionsstand');
const { log } = require('./historie');
const { userContext } = require('./benutzer');

// Pro Position eines Produktionsauftrags: Revision, verbrauchte Material-
// Chargen und die Prüfung. Umgekehrt pro Rohmaterial: welche Charge in welchen
// Produktionsauftrag und zu welchem Kunden ging — für einen Rückruf.
const _userName = () => userContext.getStore()?.name || null;
function _positionRev(di) {
  const rev = di.revision_id ? get('SELECT id, rev, status FROM revisions WHERE id=?', [di.revision_id])
    : di.item_id ? getActiveRevision(di.item_id) : null;
  return rev ? { rev: rev.rev, status: rev.status, fixed: !!di.revision_id } : null;
}
const _usedLots = (where, params) => all(`SELECT m.qty, m.lot_number, m.created_at, rm.id AS raw_material_id,
    rm.name AS material, rm.unit
  FROM raw_material_movements m JOIN raw_materials rm ON rm.id=m.raw_material_id
  WHERE m.type='out' AND ${where} ORDER BY m.id`, params);

router.get('/api/deliveries/:id/trace', (req, res) => {
  const d = get(`SELECT d.*, COALESCE(c.name, d.customer_name_free) AS customer_name FROM deliveries d
    LEFT JOIN customers c ON c.id=d.customer_id WHERE d.id=?`, [req.params.id]);
  if (!d) return res.status(404).json({ error: 'Nicht gefunden' });
  const positions = all(`SELECT di.*, i.item_number, i.item_type FROM delivery_items di
    LEFT JOIN items i ON i.id=di.item_id WHERE di.delivery_id=? ORDER BY di.position, di.id`, [d.id]).map(di => ({
    id: di.id, description: di.description, item_id: di.item_id, item_number: di.item_number, item_type: di.item_type,
    quantity: di.quantity, unit: di.unit, revision: _positionRev(di),
    lots: _usedLots('m.delivery_item_id=?', [di.id]),
    inspection: di.inspection_result ? { result: di.inspection_result, note: di.inspection_note,
      by: di.inspected_by, at: di.inspected_at } : null,
  }));
  res.json({ id: d.id, number: d.number, title: d.title, status: d.status, customer_name: d.customer_name,
    delivery_date: d.delivery_date, material_consumed: !!d.material_consumed, positions,
    unassigned_lots: _usedLots('m.delivery_id=? AND m.delivery_item_id IS NULL', [d.id]) });
});

// Prüfung einer Position: OK, NOK oder zurücksetzen (ohne result)
router.put('/api/delivery-items/:id/inspection', (req, res) => {
  const di = get('SELECT * FROM delivery_items WHERE id=?', [req.params.id]);
  if (!di) return res.status(404).json({ error: 'Nicht gefunden' });
  const result = ['OK', 'NOK'].includes(req.body?.result) ? req.body.result : null;
  const note = result ? String(req.body?.note ?? '').trim().slice(0, 500) : '';
  run(`UPDATE delivery_items SET inspection_result=?, inspection_note=?, inspected_by=?,
    inspected_at=${result ? "datetime('now')" : 'NULL'} WHERE id=?`, [result, note || null, result ? _userName() : null, di.id]);
  log('delivery', di.delivery_id, 'Prüfung', `${di.description}: ${
    result === 'OK' ? 'in Ordnung' : result === 'NOK' ? 'nicht in Ordnung' : 'zurückgesetzt'}${note ? ' – ' + note : ''}`);
  res.json(get('SELECT id, inspection_result, inspection_note, inspected_by, inspected_at FROM delivery_items WHERE id=?', [di.id]));
});

// Lagerartikel aus diesem Rohmaterial (z. B. gedruckte Teile auf Vorrat)
router.get('/api/raw-materials/:id/stock-items', (req, res) => {
  res.json(all(`SELECT id, name, category, unit, stock_qty, lot_number FROM inventory_items
    WHERE raw_material_id=? ORDER BY lot_number, name`, [req.params.id]));
});

router.get('/api/raw-materials/:id/trace', (req, res) => {
  const rows = all(`SELECT m.lot_number, m.qty, m.created_at, d.id AS delivery_id, d.number AS delivery_number,
      d.title AS delivery_title, d.status AS delivery_status, d.delivery_date,
      COALESCE(c.name, d.customer_name_free) AS customer_name,
      di.id AS delivery_item_id, di.description, di.item_id, di.revision_id, i.item_number
    FROM raw_material_movements m
    JOIN deliveries d ON d.id=m.delivery_id
    LEFT JOIN customers c ON c.id=d.customer_id
    LEFT JOIN delivery_items di ON di.id=m.delivery_item_id
    LEFT JOIN items i ON i.id=di.item_id
    WHERE m.raw_material_id=? AND m.type='out'
    ORDER BY m.lot_number, m.id DESC`, [req.params.id]);
  rows.forEach(r => { r.revision = r.delivery_item_id ? _positionRev(r) : null; delete r.revision_id; });
  res.json(rows);
});
