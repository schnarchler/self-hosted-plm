// Rohmaterial: Bestand, Lots, Bewegungen, Preise und Etiketten.

const express = require('express');
const router = express.Router();

module.exports = { router };

const datenbank = require('./datenbank');
const { saveDb, run, get, all, runGetId, getSetting } = require('./datenbank');
const { normUnit, unitLabel } = require('./einheiten');
const { nextCounter, padN } = require('./nummern');
const { log } = require('./historie');

// Artikel-Nummer einem Lot zuweisen (idempotent)
router.post('/api/raw-materials/:id/lots/assign-number', (req, res) => {
  const rmId = parseInt(req.params.id);
  const { lot_number } = req.body;
  const rm = get('SELECT * FROM raw_materials WHERE id=?', [rmId]);
  if (!rm) return res.status(404).json({ error: 'Nicht gefunden' });

  const lot = lot_number || '';

  // Existiert schon?
  const existing = get(
    `SELECT article_number FROM raw_material_movements WHERE raw_material_id=? AND lot_number=? AND article_number IS NOT NULL LIMIT 1`,
    [rmId, lot]
  );
  if (existing?.article_number) return res.json({ article_number: existing.article_number });

  // Counter sicherstellen (falls Migration noch nicht gelaufen)
  datenbank.db.run(`INSERT OR IGNORE INTO counters VALUES ('rm_lot',0)`);

  // Neue Nummer generieren
  const pre = getSetting('prefix_rm_lot', 'RM');
  const yr  = getSetting('num_yearly', '1') !== '0' ? new Date().getFullYear() + '-' : '';
  const num = padN(nextCounter('rm_lot'), 'pad_rm_lot', 4);
  const articleNumber = `${pre}-${yr}${num}`;

  // Subquery statt UPDATE...LIMIT (sql.js unterstützt kein UPDATE...LIMIT)
  run(
    `UPDATE raw_material_movements SET article_number=? WHERE id=(SELECT id FROM raw_material_movements WHERE raw_material_id=? AND lot_number=? AND type='in' ORDER BY id LIMIT 1)`,
    [articleNumber, rmId, lot]
  );
  saveDb();
  log('raw_material', rmId, 'Artikel-Nr. vergeben', `${articleNumber} für Lot ${lot || '(ohne)'}`);
  res.json({ article_number: articleNumber });
});

// Label-Daten für Etikettendruck
router.get('/api/raw-materials/:id/label', (req, res) => {
  const rm  = get('SELECT * FROM raw_materials WHERE id=?', [req.params.id]);
  if (!rm) return res.status(404).json({ error: 'Nicht gefunden' });
  const lot = req.query.lot_number || '';
  const mov = get(
    `SELECT article_number FROM raw_material_movements WHERE raw_material_id=? AND lot_number=? AND article_number IS NOT NULL LIMIT 1`,
    [rm.id, lot]
  );
  const remaining = get(
    `SELECT COALESCE(SUM(CASE WHEN type='in' THEN qty ELSE -qty END),0) as qty FROM raw_material_movements WHERE raw_material_id=? AND lot_number=?`,
    [rm.id, lot]
  );
  res.json({
    article_number: mov?.article_number || null,
    name:        rm.name,
    material_type: rm.material_type,
    color:       rm.color,
    brand:       rm.brand,
    lot_number:  lot,
    remaining_qty: Math.max(0, remaining?.qty || 0),
    unit:        unitLabel(rm.unit),
    print_temp:  rm.print_temp,
    bed_temp:    rm.bed_temp,
    dimensions:  rm.dimensions,
  });
});

router.get('/api/raw-materials', (req, res) => {
  const mats = all('SELECT * FROM raw_materials ORDER BY material_type, color, name');
  mats.forEach(m => {
    const withLot = all(`SELECT MIN(id) as id, lot_number,
      SUM(CASE WHEN type='in' THEN qty ELSE 0 END) as qty,
      SUM(CASE WHEN type='in' THEN qty ELSE -qty END) as remaining_qty,
      MAX(CASE WHEN type='in' THEN unit_price ELSE NULL END) as unit_price,
      MAX(created_at) as last_date,
      MIN(CASE WHEN type='in' THEN created_at ELSE NULL END) as received_at,
      MAX(article_number) as article_number
      FROM raw_material_movements
      WHERE raw_material_id=? AND lot_number IS NOT NULL AND lot_number!=''
      GROUP BY lot_number`, [m.id]);
    const withoutLot = all(`SELECT id, '' as lot_number, qty, qty as remaining_qty, unit_price, created_at as last_date, created_at as received_at, notes, article_number
      FROM raw_material_movements
      WHERE raw_material_id=? AND type='in' AND (lot_number IS NULL OR lot_number='')`, [m.id]);
    // Zuerst alle mit Restmenge, dann die leeren; je chronologisch nach dem
    // Eingang, das älteste zuerst — so, wie sie aufgebraucht werden (FIFO)
    const empty = l => (l.remaining_qty ?? l.qty ?? 0) <= 0;
    m.lots = [...withLot, ...withoutLot].sort((a, b) => empty(a) - empty(b)
      || String(a.received_at || a.last_date || '').localeCompare(String(b.received_at || b.last_date || ''))
      || a.id - b.id);
  });
  res.json(mats);
});

router.post('/api/raw-materials', (req, res) => {
  const { name, material_type, color, brand, stock_qty, min_qty, unit, notes, lot_number, dimensions, weight_g, print_temp, bed_temp, nozzle } = req.body;
  if (!name) return res.status(400).json({ error: 'Name fehlt' });
  const id = runGetId('INSERT INTO raw_materials (name,material_type,color,brand,stock_qty,min_qty,unit,notes,lot_number,dimensions,weight_g,print_temp,bed_temp,nozzle) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    [name, material_type||'', color||'', brand||'', parseFloat(stock_qty)||0, parseFloat(min_qty)||0, normUnit(unit), notes||'', lot_number||'', dimensions||'', weight_g!=null?parseFloat(weight_g):null, print_temp||null, bed_temp||null, nozzle||'']);
  res.json(get('SELECT * FROM raw_materials WHERE id=?', [id]));
});

router.put('/api/raw-materials/:id', (req, res) => {
  const { name, material_type, color, brand, min_qty, unit, notes, lot_number, dimensions, weight_g, print_temp, bed_temp, nozzle } = req.body;
  run(`UPDATE raw_materials SET name=?,material_type=?,color=?,brand=?,min_qty=?,unit=?,notes=?,lot_number=?,dimensions=?,weight_g=?,print_temp=?,bed_temp=?,nozzle=?,updated_at=datetime('now') WHERE id=?`,
    [name, material_type||'', color||'', brand||'', parseFloat(min_qty)||0, normUnit(unit), notes||'', lot_number||'', dimensions||'', weight_g!=null?parseFloat(weight_g):null, print_temp||null, bed_temp||null, nozzle||'', req.params.id]);
  res.json(get('SELECT * FROM raw_materials WHERE id=?', [req.params.id]));
});

router.delete('/api/raw-materials/:id', (req, res) => {
  run('DELETE FROM raw_materials WHERE id=?', [req.params.id]);
  res.json({ success: true });
});

router.post('/api/raw-materials/:id/adjust', (req, res) => {
  const { qty, type, notes, unit_price, lot_number } = req.body;
  const mat = get('SELECT * FROM raw_materials WHERE id=?', [req.params.id]);
  if (!mat) return res.status(404).json({ error: 'Nicht gefunden' });
  const delta = type === 'out' ? -Math.abs(parseFloat(qty)) : Math.abs(parseFloat(qty));
  const newQty = Math.max(0, mat.stock_qty + delta);
  run(`UPDATE raw_materials SET stock_qty=?,updated_at=datetime('now') WHERE id=?`, [newQty, req.params.id]);
  // Update main lot_number if a new one is provided on incoming booking
  if (type === 'in' && lot_number) run(`UPDATE raw_materials SET lot_number=? WHERE id=?`, [lot_number, req.params.id]);
  run('INSERT INTO raw_material_movements (raw_material_id,qty,type,notes,unit_price,lot_number) VALUES (?,?,?,?,?,?)',
    [req.params.id, Math.abs(parseFloat(qty)), type, notes||'', unit_price||null, lot_number||'']);
  res.json({ stock_qty: newQty });
});

router.put('/api/raw-material-movements/:id', (req, res) => {
  const { lot_number, unit_price, qty, notes } = req.body;
  run(`UPDATE raw_material_movements SET lot_number=?,unit_price=?,qty=?,notes=? WHERE id=?`,
    [lot_number||'', unit_price!=null?parseFloat(unit_price):null, parseFloat(qty)||0, notes||'', req.params.id]);
  // recalculate stock
  const mov = get('SELECT * FROM raw_material_movements WHERE id=?', [req.params.id]);
  if (mov) {
    const total = all(`SELECT SUM(CASE WHEN type='in' THEN qty ELSE -qty END) as s FROM raw_material_movements WHERE raw_material_id=?`, [mov.raw_material_id])[0]?.s || 0;
    run(`UPDATE raw_materials SET stock_qty=MAX(0,?),lot_number=COALESCE((SELECT lot_number FROM raw_material_movements WHERE raw_material_id=? AND type='in' AND lot_number!='' ORDER BY created_at DESC LIMIT 1),''),updated_at=datetime('now') WHERE id=?`,
      [total, mov.raw_material_id, mov.raw_material_id]);
  }
  res.json({ success: true });
});

router.get('/api/raw-materials/:id/movements', (req, res) => {
  // Wareneingang aus einer Bestellung: deren id, damit die Buchung auf sie verlinkt
  const rows = all(`SELECT m.*, COALESCE(m.po_id, (SELECT po.id FROM purchase_orders po WHERE m.notes = 'Wareneingang ' || po.number)) AS po_id
    FROM raw_material_movements m WHERE m.raw_material_id=? ORDER BY m.created_at ASC, m.id ASC`, [req.params.id]);
  // Calculate running balance
  let balance = 0;
  rows.forEach(r => { balance += r.type === 'in' ? r.qty : -r.qty; r.balance = Math.max(0, balance); });
  rows.reverse(); // newest first for display
  res.json(rows);
});

router.get('/api/raw-materials/:id/prices', (req, res) => {
  const prices = all(`SELECT unit_price, notes, created_at FROM raw_material_movements
    WHERE raw_material_id=? AND type='in' AND unit_price IS NOT NULL
    ORDER BY created_at DESC`, [req.params.id]);
  // Return distinct prices (deduplicated by value)
  const seen = new Set();
  const distinct = prices.filter(p => { const k = p.unit_price; return seen.has(k) ? false : seen.add(k); });
  res.json(distinct);
});
