// Lager: Artikel, Bewegungen und Bestandsprüfung.

const express = require('express');
const router = express.Router();

module.exports = { router, withUnitCost };

const { run, tx, get, all, runGetId } = require('./datenbank');
const { rejectPhantom, calcItemCost } = require('./kosten');
const { normUnit, normInvCategory } = require('./einheiten');

// „Geplant" sind nur Aufträge, die noch ans Lager gehen: in Arbeit, nicht
// geliefert. Angebote sind nicht zugesagt, Geliefertes und Fakturiertes ist
// schon raus, Abgelehntes und Storniertes kommt nicht.
const STOCK_PLANNED_STATUSES = ['DRAFT', 'CONFIRMED'];
const STOCK_PLANNED_SQL = STOCK_PLANNED_STATUSES.map(s => `'${s}'`).join(',');

// Stock check for a PLM item: returns linked inventory item + planned qty in open orders
// Lagerwert zu Kosten: ein eigenes Teil (mit PLM-Item) zu den Herstellkosten aus
// der Kalkulation; ohne Kalkulation (z. B. Zukaufteil) und ohne PLM-Item zum
// Einstandspreis. unit_cost null = unbekannt. Die einzige Stelle für den Wert
// eines Lagerartikels — Lager, Teil und Kennzahlen lesen hier.
function withUnitCost(inv) {
  const calc = inv.item_id ? calcItemCost(inv.item_id)?.total : null;
  inv.unit_cost = calc > 0 ? calc : inv.price_per_unit ?? null;
  inv.cost_source = calc > 0 ? 'calc' : inv.unit_cost != null ? 'purchase' : null;
  return inv;
}

router.get('/api/inventory/stock-check', (req, res) => {
  const { item_id } = req.query;
  if (!item_id) return res.json(null);
  const inv = get(`SELECT ii.* FROM inventory_items ii WHERE ii.item_id=? LIMIT 1`, [parseInt(item_id)]);
  if (!inv) return res.json(null);
  const planned = get(`
    SELECT COALESCE(SUM(oi.quantity),0) as qty
    FROM order_items oi
    JOIN orders o ON oi.order_id=o.id
    WHERE oi.item_id=? AND o.status IN (${STOCK_PLANNED_SQL})
  `, [parseInt(item_id)]);
  res.json({ ...inv, planned_qty: planned?.qty || 0 });
});

router.get('/api/inventory', (req, res) => {
  const { item_id } = req.query;
  const base = `SELECT ii.*, s.name as supplier_name, it.item_number as linked_item_number, it.name as linked_item_name,
    COALESCE((
      SELECT SUM(oi.quantity) FROM order_items oi JOIN orders o ON oi.order_id=o.id
      WHERE oi.item_id=ii.item_id AND ii.item_id IS NOT NULL AND o.status IN (${STOCK_PLANNED_SQL})
    ), 0) as planned_qty
    FROM inventory_items ii
    LEFT JOIN suppliers s ON ii.supplier_id=s.id
    LEFT JOIN items it ON ii.item_id=it.id`;
  const rows = item_id ? all(base + ' WHERE ii.item_id=? ORDER BY ii.category, ii.name', [parseInt(item_id)])
    : all(base + ' ORDER BY ii.category, ii.name');
  res.json(rows.map(withUnitCost));
});

router.post('/api/inventory', (req, res) => {
  const { name, category, sku, unit, min_qty, price_per_unit, supplier_id, notes, item_id, color, material, raw_material_id, lot_number } = req.body;
  if (rejectPhantom(res, item_id)) return;
  if (!name) return res.status(400).json({ error: 'Name fehlt' });
  const id = runGetId('INSERT INTO inventory_items (name,category,sku,unit,stock_qty,min_qty,price_per_unit,supplier_id,notes,item_id,color,material,raw_material_id,lot_number) VALUES (?,?,?,?,0,?,?,?,?,?,?,?,?,?)',
    [name, normInvCategory(category), sku||'', normUnit(unit), parseFloat(min_qty)||0,
     price_per_unit!=null&&price_per_unit!==''?parseFloat(price_per_unit):null, supplier_id||null, notes||'',
     item_id||null, color||null, material||null, raw_material_id||null, raw_material_id ? (String(lot_number || '').trim() || null) : null]);
  res.json(get('SELECT * FROM inventory_items WHERE id=?', [id]));
});

router.get('/api/inventory/:id', (req, res) => {
  const item = get(`SELECT ii.*, s.name as supplier_name, it.item_number as linked_item_number, it.name as linked_item_name,
      rm.name as rm_name, rm.material_type as rm_type, rm.color as rm_color
    FROM inventory_items ii
    LEFT JOIN suppliers s ON ii.supplier_id=s.id
    LEFT JOIN items it ON ii.item_id=it.id
    LEFT JOIN raw_materials rm ON ii.raw_material_id=rm.id
    WHERE ii.id=?`, [req.params.id]);
  if (!item) return res.status(404).json({ error: 'Nicht gefunden' });
  item.movements = all('SELECT * FROM inventory_movements WHERE item_id=? ORDER BY created_at DESC LIMIT 50', [item.id]);
  res.json(withUnitCost(item));
});

router.put('/api/inventory/:id', (req, res) => {
  const { name, category, sku, unit, min_qty, price_per_unit, supplier_id, notes, item_id, color, material } = req.body;
  if (rejectPhantom(res, item_id)) return;
  // Rohmaterial / Lot nur mitgeschickt ändern (ältere Oberfläche lässt sie stehen)
  const cur = get('SELECT raw_material_id, lot_number FROM inventory_items WHERE id=?', [req.params.id]) || {};
  const rmId = 'raw_material_id' in req.body ? (req.body.raw_material_id || null) : cur.raw_material_id ?? null;
  const lot = !rmId ? null : 'lot_number' in req.body ? (String(req.body.lot_number || '').trim() || null) : cur.lot_number ?? null;
  run(`UPDATE inventory_items SET name=?,category=?,sku=?,unit=?,min_qty=?,price_per_unit=?,supplier_id=?,notes=?,item_id=?,color=?,material=?,raw_material_id=?,lot_number=?,updated_at=datetime('now') WHERE id=?`,
    [name, normInvCategory(category), sku||'', normUnit(unit), parseFloat(min_qty)||0,
     price_per_unit!=null&&price_per_unit!==''?parseFloat(price_per_unit):null, supplier_id||null, notes||'',
     item_id||null, color||null, material||null, rmId, lot, req.params.id]);
  res.json(get('SELECT * FROM inventory_items WHERE id=?', [req.params.id]));
});

router.delete('/api/inventory/:id', (req, res) => {
  tx(() => {
    run('DELETE FROM inventory_movements WHERE item_id=?', [req.params.id]);
    run('DELETE FROM inventory_items WHERE id=?', [req.params.id]);
  });
  res.json({ success: true });
});

router.post('/api/inventory/:id/movement', (req, res) => {
  const { type, qty, reference, notes } = req.body;
  if (!type || qty == null) return res.status(400).json({ error: 'Art und Menge fehlen' });
  if (!['in', 'out', 'adjust'].includes(type)) return res.status(400).json({ error: 'Unbekannte Buchungsart' });
  const n = parseFloat(qty);
  if (!Number.isFinite(n) || n < 0) return res.status(400).json({ error: 'Ungültige Menge' });
  const item = get('SELECT * FROM inventory_items WHERE id=?', [req.params.id]);
  if (!item) return res.status(404).json({ error: 'Nicht gefunden' });
  // Korrektur: qty ist der neue Bestand, gebucht wird die Differenz
  const delta = type === 'adjust' ? n - (item.stock_qty || 0) : type === 'out' ? -n : n;
  if (type === 'adjust' && delta === 0) return res.status(400).json({ error: `Der Bestand ist schon ${n}` });
  tx(() => {
    run('INSERT INTO inventory_movements (item_id,type,qty,reference,notes) VALUES (?,?,?,?,?)',
      [req.params.id, type, delta, reference||'', notes||'']);
    run(`UPDATE inventory_items SET stock_qty=stock_qty+?,updated_at=datetime('now') WHERE id=?`, [delta, req.params.id]);
  });
  res.json(get('SELECT * FROM inventory_items WHERE id=?', [req.params.id]));
});
