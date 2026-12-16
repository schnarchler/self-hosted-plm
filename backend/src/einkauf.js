// Einkauf: Bestellungen, Wareneingang, Nachbestellen und Ausgaben.

const express = require('express');
const path = require('path');
const fs = require('fs');
const router = express.Router();

module.exports = { router, openPoForArticle, purchaseCostLines };

const konfig = require('./konfig');
const { run, tx, get, all, runGetId } = require('./datenbank');
const { trashFile, mimeType, upload } = require('./dateien');
const { normUnit, normInvCategory, unitLabel } = require('./einheiten');
const { nextPoNumber } = require('./nummern');
const {
  log, PO_ST_LABEL, _histNum, HIST_FMT, logChanges, _histPos, PO_HIST, PO_ITEM_HIST, erpLog
} = require('./historie');
const { logStatus } = require('./auftraege');
const { _setPayment } = require('./zahlungen');

function poWithItems(po) {
  if (!po) return null;
  po.items = all(`SELECT poi.*, ii.name as inv_name, ii.stock_qty,
    rm.name as rm_name, rm.unit as rm_unit, sp.designation as sp_name
    FROM purchase_order_items poi
    LEFT JOIN inventory_items ii ON poi.inventory_item_id=ii.id
    LEFT JOIN raw_materials rm ON poi.raw_material_id=rm.id
    LEFT JOIN standard_parts sp ON poi.std_part_id=sp.id
    WHERE poi.po_id=? ORDER BY poi.position,poi.id`, [po.id]);
  return po;
}

// Bestellpositionen, die ein Normteil oder Rohmaterial verknüpfen — neuste
// Bestellung zuerst. Für den Reiter „Bestellungen“ im Normteil / Rohmaterial.
router.get('/api/purchase-order-lines', (req, res) => {
  const col = req.query.std_part_id ? 'std_part_id' : req.query.raw_material_id ? 'raw_material_id' : null;
  if (!col) return res.status(400).json({ error: 'Normteil oder Rohmaterial fehlt' });
  res.json(all(`SELECT poi.id, poi.description, poi.quantity, poi.unit, poi.unit_price,
      po.id AS po_id, po.number, po.status, po.paid_at, po.due_date,
      COALESCE(po.order_date, substr(po.created_at,1,10)) AS date,
      COALESCE(s.name, NULLIF(po.supplier_name_free,'')) AS supplier_name
    FROM purchase_order_items poi JOIN purchase_orders po ON po.id=poi.po_id
    LEFT JOIN suppliers s ON s.id=po.supplier_id
    WHERE poi.${col}=? ORDER BY date DESC, po.id DESC`, [req.query[col]]));
});

router.get('/api/purchase-orders', (req, res) => {
  const rows = all(`SELECT po.*, COALESCE(s.name, po.supplier_name_free) as supplier_name,
    COUNT(poi.id) as item_count,
    COALESCE(SUM(poi.quantity * poi.unit_price), 0) as total,
    (SELECT COUNT(*) FROM purchase_order_files f WHERE f.po_id=po.id) as file_count,
    COALESCE(SUM(poi.received_qty), 0) as received_qty
    FROM purchase_orders po
    LEFT JOIN suppliers s ON po.supplier_id=s.id
    LEFT JOIN purchase_order_items poi ON poi.po_id=po.id
    GROUP BY po.id ORDER BY po.id DESC`);
  res.json(rows);
});

// ── AUSGABEN ──────────────────────────────────────────────────
// Was im Einkauf ausgegeben wurde, im Zeitraum from..to (YYYY-MM-DD, beide
// optional). Ausgabe = Bestellung ab „Bestellt“ (Entwürfe und Stornos nicht),
// Datum = Bestelldatum. Dazu Rohmaterial, das mit Preis direkt im Lager
// gebucht wurde — ein Wareneingang aus einer Bestellung zählt nicht doppelt.
function purchaseCostLines(from, to) {
  const inRange = d => (!from || d >= from) && (!to || d <= to);
  const po = all(`SELECT poi.id, poi.description, poi.quantity, poi.unit, poi.unit_price,
      poi.raw_material_id, poi.std_part_id, poi.inventory_item_id, ii.category AS inv_category,
      po.id AS po_id, po.number AS po_number, po.status, po.supplier_id, po.paid_at, po.due_date,
      COALESCE(s.name, NULLIF(po.supplier_name_free,'')) AS supplier_name,
      COALESCE(po.order_date, substr(po.created_at,1,10)) AS date
    FROM purchase_order_items poi JOIN purchase_orders po ON po.id=poi.po_id
    LEFT JOIN suppliers s ON s.id=po.supplier_id
    LEFT JOIN inventory_items ii ON ii.id=poi.inventory_item_id
    WHERE po.status IN ('ORDERED','RECEIVED')`).map(r => ({
      source: 'po', date: r.date, po_id: r.po_id, po_number: r.po_number, status: r.status, paid_at: r.paid_at, due_date: r.due_date,
      supplier_id: r.supplier_id, supplier_name: r.supplier_name, description: r.description,
      category: r.raw_material_id ? 'raw' : r.std_part_id ? 'std_parts' : r.inventory_item_id ? (r.inv_category || 'other') : 'other',
      qty: r.quantity, unit: r.unit, unit_price: r.unit_price,
      amount: r.unit_price != null ? (r.quantity || 0) * r.unit_price : null,
    }));
  const stock = all(`SELECT m.id, m.qty, m.unit_price, m.notes, substr(m.created_at,1,10) AS date,
      rm.name, rm.unit, rm.material_type, rm.color
    FROM raw_material_movements m JOIN raw_materials rm ON rm.id=m.raw_material_id
    WHERE m.type='in' AND m.unit_price IS NOT NULL
      AND m.po_id IS NULL AND NOT EXISTS (SELECT 1 FROM purchase_orders p WHERE m.notes = 'Wareneingang ' || p.number)`).map(r => ({
      source: 'stock', date: r.date, po_id: null, po_number: null, status: 'RECEIVED',
      supplier_id: null, supplier_name: null,
      description: r.name, note: r.notes || '',
      category: 'raw', qty: r.qty, unit: r.unit, unit_price: r.unit_price, amount: (r.qty || 0) * r.unit_price,
    }));
  return [...po, ...stock].filter(l => inRange(l.date)).sort((a, b) => b.date.localeCompare(a.date) || (b.po_id || 0) - (a.po_id || 0));
}
router.get('/api/purchasing/costs', (req, res) => {
  const day = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null;
  const from = day(req.query.from), to = day(req.query.to);
  const lines = purchaseCostLines(from, to);
  const priced = lines.filter(l => l.amount != null);
  const sum = rows => rows.reduce((s, l) => s + l.amount, 0);
  const group = (key, extra) => {
    const m = new Map();
    for (const l of priced) {
      const k = key(l);
      if (!m.has(k)) m.set(k, { ...extra(l), amount: 0, lines: 0 });
      const g = m.get(k); g.amount += l.amount; g.lines++;
    }
    return [...m.values()].sort((a, b) => b.amount - a.amount);
  };
  // Vergleich: derselbe Zeitraum ein Jahr früher
  const back = d => d && (+d.slice(0, 4) - 1) + d.slice(4);
  const prev = from && to ? sum(purchaseCostLines(back(from), back(to)).filter(l => l.amount != null)) : null;
  const drafts = all(`SELECT COUNT(DISTINCT po.id) AS n, COALESCE(SUM(poi.quantity * poi.unit_price),0) AS amount
    FROM purchase_orders po LEFT JOIN purchase_order_items poi ON poi.po_id=po.id WHERE po.status='DRAFT'`)[0];
  res.json({
    from, to, lines,
    total: sum(priced),
    open: sum(priced.filter(l => l.status === 'ORDERED')),
    stock: sum(priced.filter(l => l.source === 'stock')),
    orders: new Set(lines.filter(l => l.po_id).map(l => l.po_id)).size,
    unpriced: lines.filter(l => l.amount == null).length,
    previous: prev,
    drafts: { count: drafts.n, amount: drafts.amount },
    months: group(l => l.date.slice(0, 7), l => ({ month: l.date.slice(0, 7) })).sort((a, b) => a.month.localeCompare(b.month)),
    categories: group(l => l.category, l => ({ category: l.category })),
    suppliers: group(l => l.supplier_id ? 's' + l.supplier_id : l.source === 'stock' ? 'stock' : 'n:' + (l.supplier_name || ''),
      l => ({ id: l.supplier_id, name: l.supplier_name, stock: l.source === 'stock' })),
    top: group(l => l.category + ':' + String(l.description || '').toLowerCase(), l => ({ description: l.description, category: l.category })).slice(0, 10),
  });
});

router.post('/api/purchase-orders', (req, res) => {
  const { supplier_id, supplier_name_free, order_date, expected_date, notes } = req.body;
  const number = nextPoNumber();
  const id = runGetId('INSERT INTO purchase_orders (number,supplier_id,supplier_name_free,order_date,expected_date,notes) VALUES (?,?,?,?,?,?)',
    [number, supplier_id||null, supplier_name_free||'', order_date||null, expected_date||null, notes||'']);
  log('purchase_order', id, 'Erstellt', number);
  res.json(poWithItems(get('SELECT * FROM purchase_orders WHERE id=?', [id])));
});

router.get('/api/purchase-orders/:id', (req, res) => {
  const po = get(`SELECT po.*, COALESCE(s.name, po.supplier_name_free) as supplier_name, s.email as supplier_email, s.phone as supplier_phone, s.address as supplier_address
    FROM purchase_orders po LEFT JOIN suppliers s ON po.supplier_id=s.id WHERE po.id=?`, [req.params.id]);
  if (!po) return res.status(404).json({ error: 'Nicht gefunden' });
  po.changelog = erpLog(req, 'purchase_order', po.id);
  po.files = all('SELECT * FROM purchase_order_files WHERE po_id=? ORDER BY uploaded_at DESC, id DESC', [po.id]);
  res.json(poWithItems(po));
});

router.put('/api/purchase-orders/:id', (req, res) => {
  const { supplier_id, supplier_name_free, order_date, expected_date, notes } = req.body;
  const before = get('SELECT * FROM purchase_orders WHERE id=?', [req.params.id]);
  run(`UPDATE purchase_orders SET supplier_id=?,supplier_name_free=?,order_date=?,expected_date=?,notes=?,updated_at=datetime('now') WHERE id=?`,
    [supplier_id||null, supplier_name_free||'', order_date||null, expected_date||null, notes||'', req.params.id]);
  const po = get(`SELECT po.*, COALESCE(s.name, po.supplier_name_free) as supplier_name FROM purchase_orders po LEFT JOIN suppliers s ON po.supplier_id=s.id WHERE po.id=?`, [req.params.id]);
  if (before && po) logChanges('purchase_order', before.id, before, po, PO_HIST);
  res.json(poWithItems(po));
});

// ── NACHBESTELLEN ─────────────────────────────────────────────
// Artikel: kind 'inv' (Lagerartikel), 'rm' (Rohmaterial), 'std' (Normteil).
// Spalten der Bestellposition, über die er verknüpft ist — ein Lagerartikel
// eines Normteils läuft auch über das Normteil.
function _articleCols(kind, id) {
  if (kind === 'rm') return [['raw_material_id', id]];
  if (kind === 'std') return [['std_part_id', id]];
  const inv = get('SELECT std_part_id FROM inventory_items WHERE id=?', [id]);
  return [['inventory_item_id', id], ...(inv?.std_part_id ? [['std_part_id', inv.std_part_id]] : [])];
}
const _artWhere = cols => '(' + cols.map(([c]) => `poi.${c}=?`).join(' OR ') + ')';
// Offene Bestellung mit diesem Artikel (Entwurf oder bestellt, noch nicht ganz da)
function openPoForArticle(kind, id) {
  const cols = _articleCols(kind, id);
  return get(`SELECT po.id, po.number, po.status FROM purchase_order_items poi JOIN purchase_orders po ON po.id=poi.po_id
    WHERE ${_artWhere(cols)} AND po.status IN ('DRAFT','ORDERED') AND COALESCE(poi.received_qty,0) < poi.quantity
    ORDER BY po.id DESC LIMIT 1`, cols.map(c => c[1])) || null;
}
// Letzte Bestellposition dieses Artikels (nicht storniert) — Lieferant, Menge, Preis
function lastPoLineForArticle(kind, id) {
  const cols = _articleCols(kind, id);
  return get(`SELECT poi.*, po.supplier_id, po.supplier_name_free FROM purchase_order_items poi JOIN purchase_orders po ON po.id=poi.po_id
    WHERE ${_artWhere(cols)} AND po.status!='CANCELLED'
    ORDER BY COALESCE(po.order_date, substr(po.created_at,1,10)) DESC, po.id DESC LIMIT 1`, cols.map(c => c[1])) || null;
}
// Nachbestellen: pro Lieferant eine Bestellung im Entwurf — eine schon offene
// im Entwurf beim selben Lieferanten bekommt die Positionen dazu. Lieferant,
// Menge, Bezeichnung und Preis aus der letzten Bestellung des Artikels; ohne
// eine: Lieferant des Lagerartikels, Menge bis zum Mindestbestand, Preis aus
// dem Artikel. Schon offen bestellte Artikel werden übersprungen (force: trotzdem).
//   body: { items: [{ kind, id, qty? }], force? }
router.post('/api/purchase-orders/reorder', (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  const groups = new Map(), skipped = [];
  for (const it of items) {
    const kind = ['inv', 'rm', 'std'].includes(it.kind) ? it.kind : null;
    const art = kind && get(`SELECT * FROM ${{ inv: 'inventory_items', rm: 'raw_materials', std: 'standard_parts' }[kind]} WHERE id=?`, [it.id]);
    if (!art) continue;
    const name = kind === 'std' ? (art.designation || art.name) : art.name;
    const open = openPoForArticle(kind, art.id);
    if (open && !req.body?.force) { skipped.push({ kind, id: art.id, name, po: open }); continue; }
    const last = lastPoLineForArticle(kind, art.id);
    const supplierId = last ? last.supplier_id : kind === 'inv' ? art.supplier_id : null;
    const supplierFree = last && !last.supplier_id ? (last.supplier_name_free || '') : '';
    const qty = parseFloat(it.qty) > 0 ? parseFloat(it.qty)
      : last ? last.quantity : Math.max(1, Math.ceil((art.min_qty || 0) - (art.stock_qty || 0)));
    const price = last?.unit_price ?? (kind === 'std' ? art.unit_price : kind === 'inv' ? art.price_per_unit : null) ?? null;
    const key = supplierId ? 's' + supplierId : 'f:' + supplierFree;
    if (!groups.has(key)) groups.set(key, { supplierId, supplierFree, lines: [] });
    groups.get(key).lines.push({ kind, art, name, qty, price, unit: last?.unit || art.unit || 'pcs', description: last?.description || name });
  }
  const pos = [];
  tx(() => {
    for (const g of groups.values()) {
      let po = get(`SELECT * FROM purchase_orders WHERE status='DRAFT' AND ${g.supplierId ? 'supplier_id=?' : "supplier_id IS NULL AND COALESCE(supplier_name_free,'')=?"}
        ORDER BY id DESC LIMIT 1`, [g.supplierId || g.supplierFree]);
      if (!po) {
        const number = nextPoNumber();
        const id = runGetId('INSERT INTO purchase_orders (number,supplier_id,supplier_name_free,notes) VALUES (?,?,?,?)',
          [number, g.supplierId || null, g.supplierFree, 'Nachbestellung']);
        log('purchase_order', id, 'Erstellt', `${number} · Nachbestellung`);
        po = get('SELECT * FROM purchase_orders WHERE id=?', [id]);
      }
      let p = get('SELECT COALESCE(MAX(position),0) AS m FROM purchase_order_items WHERE po_id=?', [po.id]).m;
      for (const l of g.lines) {
        const link = { rm: null, inv: null, std: null };
        if (l.kind === 'rm') link.rm = l.art.id;
        else if (l.kind === 'std') link.std = l.art.id;
        else { link.inv = l.art.id; link.std = l.art.std_part_id || null; }
        runGetId('INSERT INTO purchase_order_items (po_id,description,quantity,unit,unit_price,inventory_item_id,raw_material_id,std_part_id,notes,position) VALUES (?,?,?,?,?,?,?,?,?,?)',
          [po.id, l.description, l.qty, normUnit(l.unit), l.price, link.inv, link.rm, link.std, '', ++p]);
        log('purchase_order', po.id, 'Position hinzugefügt', `„${HIST_FMT.text(l.description)}" · ${_histNum(l.qty)} ${unitLabel(normUnit(l.unit))} · nachbestellt`);
      }
      pos.push({ id: po.id, number: po.number, lines: g.lines.length });
    }
  });
  res.json({ purchase_orders: pos, skipped });
});

// ── WARENEINGANG ──────────────────────────────────────────────
// Eine Position (ganz oder teilweise) ins Lager buchen. lots: [{ qty, lot }]
// für Rohmaterial — ihre Summe ist die Menge; ohne lots eine Buchung ohne Lot.
// Die Buchung trägt die Bestellung (po_id): so verlinkt sie und zählt in den
// Ausgaben nicht doppelt.
function bookPoItemReceipt(po, item, qty, lots, note) {
  if (!(qty > 0)) return;
  // Normteile haben keinen eigenen Bestand. Beim ersten Wareneingang wird
  // ein Lagerartikel angelegt und fest mit dem Normteil verknuepft — danach
  // laeuft alles ueber den normalen Lagerweg, ohne doppelte Pflege.
  if (item.std_part_id && !item.inventory_item_id) {
    let inv = get('SELECT * FROM inventory_items WHERE std_part_id=?', [item.std_part_id]);
    if (!inv) {
      const sp = get('SELECT * FROM standard_parts WHERE id=?', [item.std_part_id]);
      if (sp) {
        const newId = runGetId(`INSERT INTO inventory_items (name,category,sku,unit,stock_qty,min_qty,price_per_unit,notes,std_part_id)
          VALUES (?,?,?,?,0,0,?,?,?)`,
          [sp.designation || sp.name || 'Normteil', 'std_parts', sp.std_number || '',
           normUnit(item.unit), sp.unit_price ?? null, 'Automatisch aus Einkauf angelegt', sp.id]);
        inv = get('SELECT * FROM inventory_items WHERE id=?', [newId]);
        log('inventory', newId, 'Erstellt', `Lagerartikel für Normteil ${sp.designation} aus ${po.number}`);
      }
    }
    if (inv) {
      run('UPDATE purchase_order_items SET inventory_item_id=? WHERE id=?', [inv.id, item.id]);
      item.inventory_item_id = inv.id;
    }
  }
  if (item.inventory_item_id) {
    run(`UPDATE inventory_items SET stock_qty=stock_qty+?,updated_at=datetime('now') WHERE id=?`, [qty, item.inventory_item_id]);
    runGetId('INSERT INTO inventory_movements (item_id,type,qty,reference,notes) VALUES (?,?,?,?,?)',
      [item.inventory_item_id, 'IN', qty, po.number, note || 'Wareneingang EK']);
  }
  if (item.raw_material_id) {
    run(`UPDATE raw_materials SET stock_qty=stock_qty+?,updated_at=datetime('now') WHERE id=?`, [qty, item.raw_material_id]);
    const parts = (lots || []).filter(l => l.qty > 0);
    let lastLot = '';
    for (const l of parts.length ? parts : [{ qty, lot: '' }]) {
      run('INSERT INTO raw_material_movements (raw_material_id,qty,type,notes,unit_price,lot_number,po_id) VALUES (?,?,?,?,?,?,?)',
        [item.raw_material_id, l.qty, 'in', note || 'Wareneingang ' + po.number, item.unit_price ?? null, l.lot || null, po.id]);
      if (l.lot) lastLot = l.lot;
    }
    if (lastLot) run(`UPDATE raw_materials SET lot_number=? WHERE id=?`, [lastLot, item.raw_material_id]);
  }
  run('UPDATE purchase_order_items SET received_qty=COALESCE(received_qty,0)+? WHERE id=?', [qty, item.id]);
}

router.put('/api/purchase-orders/:id/status', (req, res) => {
  const { status, lot_numbers } = req.body;
  const valid = ['DRAFT','ORDERED','RECEIVED','CANCELLED'];
  if (!valid.includes(status)) return res.status(400).json({ error: 'Ungültiger Status' });
  const prevPo = get('SELECT * FROM purchase_orders WHERE id=?', [req.params.id]);
  if (!prevPo) return res.status(404).json({ error: 'Nicht gefunden' });
  logStatus('purchase_order', req.params.id, PO_ST_LABEL, prevPo.status, status,
    status === 'RECEIVED' ? 'Wareneingang gebucht' : '');
  run(`UPDATE purchase_orders SET status=?,updated_at=datetime('now') WHERE id=?`, [status, req.params.id]);
  // Direkt auf „Erhalten“ (ohne Wareneingangskontrolle): alles noch Offene einbuchen.
  // lot_numbers je Position: eine Lot-Nr. für alles oder eine Liste pro Stück.
  if (status === 'RECEIVED' && prevPo.status !== 'RECEIVED') {
    for (const item of all('SELECT * FROM purchase_order_items WHERE po_id=?', [prevPo.id])) {
      const qty = item.quantity - (item.received_qty || 0);
      const lotData = lot_numbers && lot_numbers[item.id];
      let lots;
      if (Array.isArray(lotData) && lotData.length) {
        const grouped = {};
        lotData.forEach(l => { const k = l || ''; grouped[k] = (grouped[k] || 0) + 1; });
        lots = Object.entries(grouped).map(([lot, n]) => ({ lot, qty: n }));
        if (lots.reduce((s, l) => s + l.qty, 0) !== qty) lots = null;
      } else if (typeof lotData === 'string' && lotData) lots = [{ qty, lot: lotData }];
      bookPoItemReceipt(prevPo, item, qty, lots);
    }
  }
  res.json({ ok: true });
});

// Wareneingangskontrolle: was laut Lieferschein gekommen ist, Position für
// Position — erhaltene Menge, wohin ins Lager (bestehend, neu angelegt oder
// gar nicht) und die Lot-Nummern. Weniger als offen: Teillieferung, die
// Bestellung bleibt „Bestellt“ (oder wird mit complete abgeschlossen).
//   body: { delivery_note, complete, lines: [{ id, qty, link, lots: [{ qty, lot }] }] }
//   link: { type: 'keep' | 'none' | 'rm' | 'inv' | 'std', id }
//       | { type: 'new_rm', name, material_type, color } | { type: 'new_inv', name, category }
router.post('/api/purchase-orders/:id/receive', (req, res) => {
  const po = get('SELECT * FROM purchase_orders WHERE id=?', [req.params.id]);
  if (!po) return res.status(404).json({ error: 'Nicht gefunden' });
  if (po.status !== 'ORDERED') return res.status(409).json({ error: 'Wareneingang nur bei bestellten Bestellungen' });
  const items = new Map(all('SELECT * FROM purchase_order_items WHERE po_id=?', [po.id]).map(i => [i.id, i]));
  const lines = Array.isArray(req.body?.lines) ? req.body.lines : [];
  const ls = String(req.body?.delivery_note || '').trim();
  // Erst alles prüfen, dann buchen — nichts halb
  for (const l of lines) {
    const it = items.get(Number(l.id));
    if (!it) return res.status(400).json({ error: 'Position gehört nicht zu dieser Bestellung' });
    const qty = parseFloat(l.qty) || 0;
    if (qty < 0) return res.status(400).json({ error: 'Menge ungültig' });
    const lots = (l.lots || []).filter(x => parseFloat(x.qty) > 0);
    if (lots.length && Math.abs(lots.reduce((s, x) => s + parseFloat(x.qty), 0) - qty) > 1e-9)
      return res.status(400).json({ error: 'Die Mengen der Lots ergeben nicht die erhaltene Menge: ' + it.description });
    const t = l.link?.type;
    if ((t === 'new_rm' || t === 'new_inv') && !String(l.link.name || '').trim())
      return res.status(400).json({ error: 'Name für den neuen Artikel fehlt: ' + it.description });
    if (['rm', 'inv', 'std'].includes(t) && !get(`SELECT id FROM ${{ rm: 'raw_materials', inv: 'inventory_items', std: 'standard_parts' }[t]} WHERE id=?`, [l.link.id]))
      return res.status(400).json({ error: 'Verknüpfter Artikel nicht gefunden' });
  }
  const note = 'Wareneingang ' + po.number + (ls ? ' · LS ' + ls : '');
  const booked = [];
  tx(() => {
    for (const l of lines) {
      const it = items.get(Number(l.id));
      const t = l.link?.type || 'keep';
      // Wohin ins Lager — nur solange von der Position noch nichts eingegangen ist
      if (t !== 'keep' && !(it.received_qty > 0)) {
        let rm = null, inv = null, std = null;
        if (t === 'rm') rm = Number(l.link.id);
        else if (t === 'inv') inv = Number(l.link.id);
        else if (t === 'std') std = Number(l.link.id);
        else if (t === 'new_rm') {
          rm = runGetId('INSERT INTO raw_materials (name,material_type,color,unit,notes) VALUES (?,?,?,?,?)',
            [String(l.link.name).trim(), String(l.link.material_type || '').trim(), String(l.link.color || '').trim(), normUnit(it.unit),
             `Angelegt beim Wareneingang ${po.number}`]);
          log('inventory', rm, 'Erstellt', `Rohmaterial ${String(l.link.name).trim()} aus ${po.number}`);
        } else if (t === 'new_inv') {
          inv = runGetId('INSERT INTO inventory_items (name,category,unit,stock_qty,min_qty,price_per_unit,supplier_id,notes) VALUES (?,?,?,0,0,?,?,?)',
            [String(l.link.name).trim(), normInvCategory(l.link.category), normUnit(it.unit), it.unit_price ?? null, po.supplier_id || null,
             `Angelegt beim Wareneingang ${po.number}`]);
          log('inventory', inv, 'Erstellt', `Lagerartikel ${String(l.link.name).trim()} aus ${po.number}`);
        }
        run('UPDATE purchase_order_items SET raw_material_id=?, inventory_item_id=?, std_part_id=? WHERE id=?', [rm, inv, std, it.id]);
        Object.assign(it, { raw_material_id: rm, inventory_item_id: inv, std_part_id: std });
      }
      const qty = parseFloat(l.qty) || 0;
      const lots = (l.lots || []).map(x => ({ qty: parseFloat(x.qty) || 0, lot: String(x.lot || '').trim() })).filter(x => x.qty > 0);
      bookPoItemReceipt(po, it, qty, lots, note);
      // Stückpreis im Artikel auf den bezahlten Preis (Kalkulation rechnet damit)
      if (l.update_price && it.unit_price != null) {
        if (it.std_part_id) {
          const sp = get('SELECT unit_price, designation FROM standard_parts WHERE id=?', [it.std_part_id]);
          if (sp && sp.unit_price !== it.unit_price) {
            run('UPDATE standard_parts SET unit_price=? WHERE id=?', [it.unit_price, it.std_part_id]);
            log('purchase_order', po.id, 'Preis übernommen', `Normteil ${sp.designation}: ${_histNum(sp.unit_price ?? 0)} → ${_histNum(it.unit_price)}`);
          }
        }
        if (it.inventory_item_id) {
          const inv = get('SELECT price_per_unit, name FROM inventory_items WHERE id=?', [it.inventory_item_id]);
          if (inv && inv.price_per_unit !== it.unit_price) {
            run(`UPDATE inventory_items SET price_per_unit=?, updated_at=datetime('now') WHERE id=?`, [it.unit_price, it.inventory_item_id]);
            log('inventory', it.inventory_item_id, 'Preis geändert', `${_histNum(inv.price_per_unit ?? 0)} → ${_histNum(it.unit_price)} (Wareneingang ${po.number})`);
          }
        }
      }
      if (qty > 0) booked.push(`${_histPos(it)} ${_histNum(qty)} ${unitLabel(it.unit)}${lots.some(x => x.lot) ? ' (Lot ' + lots.map(x => x.lot).filter(Boolean).join(', ') + ')' : ''}`);
    }
    const rest = all('SELECT quantity, received_qty FROM purchase_order_items WHERE po_id=?', [po.id])
      .some(i => (i.received_qty || 0) < i.quantity - 1e-9);
    log('purchase_order', po.id, rest && !req.body?.complete ? 'Teillieferung erhalten' : 'Wareneingang',
      [ls ? 'LS ' + ls : '', booked.join(', ') || 'nichts eingebucht'].filter(Boolean).join(' · '));
    if (!rest || req.body?.complete) {
      logStatus('purchase_order', po.id, PO_ST_LABEL, po.status, 'RECEIVED', rest ? 'abgeschlossen, Rest kommt nicht' : 'alles erhalten');
      run(`UPDATE purchase_orders SET status='RECEIVED',updated_at=datetime('now') WHERE id=?`, [po.id]);
    }
  });
  res.json(poWithItems(get(`SELECT po.*, COALESCE(s.name, po.supplier_name_free) as supplier_name FROM purchase_orders po
    LEFT JOIN suppliers s ON po.supplier_id=s.id WHERE po.id=?`, [po.id])));
});

router.put('/api/purchase-orders/:id/payment', (req, res) => {
  const po = _setPayment(res, 'purchase_orders', 'purchase_order', req.params.id, req.body, ['supplier_invoice_no', 'due_date', 'paid_at']);
  if (po) res.json(po);
});

// Belege einer Bestellung (Rechnung als PDF oder Foto, Lieferschein …)
router.get('/api/purchase-orders/:id/files', (req, res) => {
  res.json(all('SELECT * FROM purchase_order_files WHERE po_id=? ORDER BY uploaded_at DESC, id DESC', [req.params.id]));
});
router.post('/api/purchase-orders/:id/files', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Keine Datei' });
  if (!get('SELECT id FROM purchase_orders WHERE id=?', [req.params.id])) {
    trashFile(req.file.filename);
    return res.status(404).json({ error: 'Nicht gefunden' });
  }
  const id = runGetId('INSERT INTO purchase_order_files (po_id,filename,original_name,file_size) VALUES (?,?,?,?)',
    [req.params.id, req.file.filename, req.file.originalname, req.file.size]);
  log('purchase_order', req.params.id, 'Beleg angehängt', req.file.originalname);
  res.json(get('SELECT * FROM purchase_order_files WHERE id=?', [id]));
});
function _poFile(req, res) {
  const f = get('SELECT * FROM purchase_order_files WHERE id=?', [req.params.id]);
  if (!f) { res.status(404).json({ error: 'Nicht gefunden' }); return null; }
  const fp = path.join(konfig.FILES_DIR, f.filename);
  if (!fs.existsSync(fp)) { res.status(404).json({ error: 'Datei fehlt' }); return null; }
  return { f, fp };
}
router.get('/api/purchase-order-files/:id/download', (req, res) => {
  const r = _poFile(req, res);
  if (r) res.download(r.fp, r.f.original_name);
});
// Im Browser ansehen (PDF, Bild) statt herunterladen
router.get('/api/purchase-order-files/:id/view', (req, res) => {
  const r = _poFile(req, res);
  if (!r) return;
  res.setHeader('Content-Type', mimeType(r.f.original_name));
  res.setHeader('Content-Disposition', 'inline; filename="' + r.f.original_name.replace(/"/g, '') + '"');
  res.sendFile(r.fp);
});
router.delete('/api/purchase-order-files/:id', (req, res) => {
  const f = get('SELECT * FROM purchase_order_files WHERE id=?', [req.params.id]);
  if (!f) return res.status(404).json({ error: 'Nicht gefunden' });
  trashFile(f.filename);
  run('DELETE FROM purchase_order_files WHERE id=?', [f.id]);
  log('purchase_order', f.po_id, 'Beleg gelöscht', f.original_name);
  res.json({ success: true });
});

router.delete('/api/purchase-orders/:id', (req, res) => {
  const po = get('SELECT * FROM purchase_orders WHERE id=?', [req.params.id]);
  if (po) log('purchase_order', po.id, 'Gelöscht', po.number);
  // Belege in den Papierkorb — von dort lassen sie sich noch zurückholen
  for (const f of all('SELECT filename FROM purchase_order_files WHERE po_id=?', [req.params.id])) trashFile(f.filename);
  run('DELETE FROM purchase_order_files WHERE po_id=?', [req.params.id]);
  run('DELETE FROM purchase_order_items WHERE po_id=?', [req.params.id]);
  run('DELETE FROM purchase_orders WHERE id=?', [req.params.id]);
  res.json({ ok: true });
});

// Positionen hinzufügen und entfernen bis zum Wareneingang (Entwurf, Bestellt).
// Danach ist die Menge im Lager gebucht: nur noch Bezeichnung, Preis, Notizen.
const PO_ITEMS_OPEN = ['DRAFT', 'ORDERED'];
function _poForItems(res, poId) {
  const po = get('SELECT * FROM purchase_orders WHERE id=?', [poId]);
  if (!po) { res.status(404).json({ error: 'Nicht gefunden' }); return null; }
  if (!PO_ITEMS_OPEN.includes(po.status)) {
    res.status(409).json({ error: po.status === 'CANCELLED' ? 'Die Bestellung ist storniert.' : 'Die Ware ist schon eingebucht — Positionen lassen sich nicht mehr hinzufügen oder entfernen.' });
    return null;
  }
  return po;
}

router.post('/api/purchase-orders/:id/items', (req, res) => {
  const { description, quantity, unit, unit_price, inventory_item_id, raw_material_id, std_part_id, notes } = req.body;
  if (!description) return res.status(400).json({ error: 'Beschreibung fehlt' });
  if (!_poForItems(res, req.params.id)) return;
  const pos = (get('SELECT MAX(position) as m FROM purchase_order_items WHERE po_id=?', [req.params.id])?.m || 0) + 1;
  const iid = runGetId('INSERT INTO purchase_order_items (po_id,description,quantity,unit,unit_price,inventory_item_id,raw_material_id,std_part_id,notes,position) VALUES (?,?,?,?,?,?,?,?,?,?)',
    [req.params.id, description, parseFloat(quantity)||1, normUnit(unit), unit_price!=null&&unit_price!==''?parseFloat(unit_price):null, inventory_item_id||null, raw_material_id||null, std_part_id||null, notes||'', pos]);
  const row = get('SELECT * FROM purchase_order_items WHERE id=?', [iid]);
  log('purchase_order', req.params.id, 'Position hinzugefügt', `${_histPos(row)} · ${_histNum(row.quantity)} ${unitLabel(row.unit)}`);
  res.json(row);
});

router.put('/api/purchase-orders/:id/items/:itemId', (req, res) => {
  const { description, quantity, unit, unit_price, notes } = req.body;
  if (!description) return res.status(400).json({ error: 'Beschreibung fehlt' });
  const po = get('SELECT * FROM purchase_orders WHERE id=?', [req.params.id]);
  const before = get('SELECT * FROM purchase_order_items WHERE id=? AND po_id=?', [req.params.itemId, req.params.id]);
  if (!po || !before) return res.status(404).json({ error: 'Nicht gefunden' });
  if (po.status === 'CANCELLED') return res.status(409).json({ error: 'Die Bestellung ist storniert.' });
  const qty = parseFloat(quantity) || 1, u = normUnit(unit);
  const price = unit_price != null && unit_price !== '' ? parseFloat(unit_price) : null;
  // Erhalten: die Menge ist im Lager gebucht und bleibt, wie sie ist.
  // Teillieferung: nicht unter das schon Eingegangene, die Einheit bleibt.
  const got = before.received_qty || 0;
  if (po.status === 'RECEIVED' && (qty !== before.quantity || u !== before.unit))
    return res.status(409).json({ error: 'Die Ware ist schon eingebucht — Menge und Einheit bleiben. Korrekturen im Lager buchen.' });
  if (got > 0 && (qty < got || u !== before.unit))
    return res.status(409).json({ error: 'Ein Teil ist schon eingegangen — die Menge kann nicht darunter, die Einheit bleibt.' });
  // Verknüpfung (Rohmaterial, Lagerartikel, Normteil): änderbar, solange nichts eingegangen ist
  const link = req.body.link;
  if (link !== undefined) {
    if (got > 0 || !PO_ITEMS_OPEN.includes(po.status))
      return res.status(409).json({ error: 'Die Verknüpfung lässt sich nur ändern, solange nichts eingegangen ist.' });
    const [t, id] = String(link || '').split(':');
    const ids = { rm: null, inv: null, std: null };
    if (t in ids) {
      if (!get(`SELECT id FROM ${{ rm: 'raw_materials', inv: 'inventory_items', std: 'standard_parts' }[t]} WHERE id=?`, [id]))
        return res.status(400).json({ error: 'Verknüpfter Artikel nicht gefunden' });
      ids[t] = Number(id);
    }
    run('UPDATE purchase_order_items SET raw_material_id=?, inventory_item_id=?, std_part_id=? WHERE id=?', [ids.rm, ids.inv, ids.std, before.id]);
  }
  run(`UPDATE purchase_order_items SET description=?,quantity=?,unit=?,unit_price=?,notes=? WHERE id=? AND po_id=?`,
    [description, qty, u, price, notes||'', before.id, po.id]);
  // Preis nachträglich korrigiert: auch beim eingebuchten Rohmaterial, damit
  // Lot-Preise und Kalkulation stimmen (nur eindeutig — eine Position pro Material)
  if (got > 0 && before.raw_material_id && price !== before.unit_price
      && get('SELECT COUNT(*) AS n FROM purchase_order_items WHERE po_id=? AND raw_material_id=?', [po.id, before.raw_material_id]).n === 1) {
    run(`UPDATE raw_material_movements SET unit_price=? WHERE raw_material_id=? AND type='in' AND (po_id=? OR (po_id IS NULL AND notes=?))`,
      [price, before.raw_material_id, po.id, 'Wareneingang ' + po.number]);
  }
  const row = get('SELECT * FROM purchase_order_items WHERE id=?', [before.id]);
  logChanges('purchase_order', before.po_id, before, row, PO_ITEM_HIST, 'Position geändert', _histPos(before) + ': ');
  res.json(row);
});

router.delete('/api/purchase-orders/:id/items/:itemId', (req, res) => {
  if (!_poForItems(res, req.params.id)) return;
  const poi = get('SELECT * FROM purchase_order_items WHERE id=? AND po_id=?', [req.params.itemId, req.params.id]);
  if (poi?.received_qty > 0) return res.status(409).json({ error: 'Ein Teil ist schon eingegangen — die Position bleibt.' });
  if (poi) log('purchase_order', poi.po_id, 'Position entfernt', `${_histPos(poi)} · ${_histNum(poi.quantity)} ${unitLabel(poi.unit)}`);
  run('DELETE FROM purchase_order_items WHERE id=? AND po_id=?', [req.params.itemId, req.params.id]);
  res.json({ ok: true });
});
