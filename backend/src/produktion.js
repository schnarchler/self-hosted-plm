// Produktionsaufträge: Positionen, Status, Materialverbrauch und
// Lieferschein.

const express = require('express');
const path = require('path');
const fs = require('fs');
const router = express.Router();

module.exports = { router, attachDeliveredRevision, setDeliveryStatus, positionCost, unreleasedOfOrder };

const { saveDb, run, tx, get, all, count, runGetId, getSetting } = require('./datenbank');
const { rejectPhantom, getEffectiveWeight } = require('./kosten');
const { calculate, findPrinter, laborRate, calcParams, pricePerGram } = require('./kalkulation');
const { normUnit, unitLabel } = require('./einheiten');
const { nextDeliveryNumber } = require('./nummern');
const {
  getActiveRevision, snapshotStructure, freezeDeliveryItem, onDeliveryStatusChange
} = require('./revisionsstand');
const {
  log, ORDER_ST_LABEL, DELIVERY_ST_LABEL, _histNum, HIST_FMT, logChanges, _histPos, _histDoc,
  DELIVERY_HIST, DELIVERY_ITEM_HIST, erpLog
} = require('./historie');
const {
  logStatus, orderItemsMissingInProduction, syncPriceFromOrderItem, deliveryNetPrice, linkOrphanProduction
} = require('./auftraege');

// Fehlende Auftragspositionen in einen Produktionsauftrag übernehmen — wie beim
// Anlegen: Preis, Rabatt, Material, Notizen, verknüpft mit der Auftragsposition
router.post('/api/deliveries/:id/take-order-items', (req, res) => {
  const d = get('SELECT * FROM deliveries WHERE id=?', [req.params.id]);
  if (!d) return res.status(404).json({ error: 'Nicht gefunden' });
  if (!d.order_id) return res.status(400).json({ error: 'Kein Auftrag zu diesem Produktionsauftrag' });
  if (d.status === 'DELIVERED') return res.status(409).json({ error: 'Der Produktionsauftrag ist schon geliefert.' });
  const want = Array.isArray(req.body?.order_item_ids) ? new Set(req.body.order_item_ids.map(Number)) : null;
  const missing = orderItemsMissingInProduction(d.order_id).filter(m => !want || want.has(m.id));
  let pos = get('SELECT COALESCE(MAX(position),0) AS p FROM delivery_items WHERE delivery_id=?', [d.id]).p;
  tx(() => {
    for (const m of missing) {
      const oi = get('SELECT * FROM order_items WHERE id=?', [m.id]);
      run(`INSERT INTO delivery_items (delivery_id,item_id,description,quantity,unit,unit_price,notes,position,order_item_id,discount_pct,raw_material_id)
           VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        [d.id, oi.item_id||null, oi.description, oi.quantity, normUnit(oi.unit), oi.unit_price||null, oi.notes||'', ++pos, oi.id, oi.discount_pct||0, oi.raw_material_id||null]);
      log('delivery', d.id, 'Position hinzugefügt', `„${HIST_FMT.text(oi.description)}" · ${_histNum(oi.quantity)} ${unitLabel(normUnit(oi.unit))} · aus Auftrag`);
    }
  });
  res.json({ added: missing.length });
});

router.put('/api/delivery-items/:id/move', (req, res) => {
  const { direction } = req.body;
  const item = get('SELECT * FROM delivery_items WHERE id=?', [req.params.id]);
  if (!item) return res.status(404).json({ error: 'Nicht gefunden' });
  const siblings = all('SELECT id FROM delivery_items WHERE delivery_id=? ORDER BY COALESCE(position,id),id', [item.delivery_id]);
  siblings.forEach((s, i) => run('UPDATE delivery_items SET position=? WHERE id=?', [i+1, s.id]));
  const idx = siblings.findIndex(s => s.id === item.id);
  if (direction === 'up' && idx > 0) {
    run('UPDATE delivery_items SET position=? WHERE id=?', [idx, item.id]);
    run('UPDATE delivery_items SET position=? WHERE id=?', [idx+1, siblings[idx-1].id]);
  } else if (direction === 'down' && idx < siblings.length-1) {
    run('UPDATE delivery_items SET position=? WHERE id=?', [idx+2, item.id]);
    run('UPDATE delivery_items SET position=? WHERE id=?', [idx+1, siblings[idx+1].id]);
  }
  saveDb(); res.json({ success: true });
});

// ==============================================================
// DELIVERIES (LIEFERSCHEINE / PRODUKTIONSBLÄTTER)
// ==============================================================
router.get('/api/deliveries', (req, res) => {
  const rows = all(`SELECT d.*,COALESCE(c.name,d.customer_name_free) as customer_name,o.number as order_number
    FROM deliveries d
    LEFT JOIN customers c ON d.customer_id=c.id
    LEFT JOIN orders o ON d.order_id=o.id
    ORDER BY d.number DESC`);
  rows.forEach(d => {
    d.item_count = count('SELECT COUNT(*) as c FROM delivery_items WHERE delivery_id=?', [d.id]);
  });
  res.json(rows);
});

router.post('/api/deliveries', (req, res) => {
  const { title, order_id, customer_id, customer_name_free, status, delivery_date, manufacture_date, notes } = req.body;
  if (!title) return res.status(400).json({ error: 'Bezeichnung fehlt' });
  const number = nextDeliveryNumber();
  const id = runGetId(`INSERT INTO deliveries (number,title,order_id,customer_id,customer_name_free,status,delivery_date,manufacture_date,notes)
    VALUES (?,?,?,?,?,?,?,?,?)`,
    [number, title, order_id||null, customer_id||null, customer_name_free||null, status||'DRAFT', delivery_date||null, manufacture_date||null, notes||'']);
  log('delivery', id, 'Erstellt', `${number} – ${title}`);
  res.json(get('SELECT * FROM deliveries WHERE id=?', [id]));
});

router.get('/api/deliveries/:id', (req, res) => {
  // Produktionsauftrag: Fertigungs- und Kundenhinweis — der Konstruktionshinweis
  // betrifft die Fertigung nicht
  const d = deliveryWithItems(+req.params.id, ['hint_production', 'hint_customer']);
  if (!d) return res.status(404).json({ error: 'Nicht gefunden' });
  d.items.forEach(item => {
    // Rabatt aus dem Auftrag: Position und ganzer Auftrag
    item.delivery_discount_pct = d.discount_pct || 0;
    item.net_price = deliveryNetPrice(item.unit_price, item.discount_pct, d.discount_pct);
    // Herstellung: effektiv, wo erfasst, sonst Plan — für die Anzeige an der Position
    item.cost = positionCost(item);
    try { item.actual_filaments = item.actual_filaments_json ? JSON.parse(item.actual_filaments_json) : []; } catch { item.actual_filaments = []; }
  });
  d.unreleased = unreleasedParts(d.id);
  d.changelog = erpLog(req, 'delivery', d.id);
  res.json(d);
});

// Revision einer Produktionsposition für die Anzeige: fixierte oder (vor der
// Lieferung) die aktive, dazu ob es inzwischen eine neuere gibt. Bei
// gelieferten Baugruppen die festgehaltene Struktur.
function attachDeliveredRevision(di, delivered) {
  if (!di.item_id) return;
  const active = getActiveRevision(di.item_id);
  const fixed = di.revision_id ? get('SELECT id, rev, status FROM revisions WHERE id=?', [di.revision_id]) : null;
  di.active_rev = active ? { id: active.id, rev: active.rev, status: active.status } : null;
  di.effective_rev = fixed || di.active_rev;
  di.rev_outdated = !!(fixed && active && fixed.id !== active.id);
  if (delivered && di.item_type === 'asm') {
    di.structure = all(`SELECT ds.*, r.status as rev_status, COALESCE(it.phantom,0) AS phantom FROM delivery_structure ds
      LEFT JOIN revisions r ON r.id=ds.revision_id
      LEFT JOIN items it ON it.id=ds.item_id
      WHERE ds.delivery_item_id=? ORDER BY ds.position`, [di.id]);
    for (const row of di.structure) {
      const a = getActiveRevision(row.item_id);
      row.active_rev = a ? a.rev : null;
      row.rev_outdated = !!(a && row.revision_id && a.id !== row.revision_id);
    }
  }
}

router.put('/api/deliveries/:id', (req, res) => {
  const { title, order_id, customer_id, customer_name_free, status, delivery_date, manufacture_date, notes } = req.body;
  const prev = get('SELECT * FROM deliveries WHERE id=?', [req.params.id]);
  if (!prev) return res.status(404).json({ error: 'Nicht gefunden' });
  if (status && !DELIVERY_ST_LABEL[status]) return res.status(400).json({ error: 'Ungültiger Status' });
  tx(() => {
    run(`UPDATE deliveries SET title=?,order_id=?,customer_id=?,customer_name_free=?,status=?,delivery_date=?,manufacture_date=?,notes=?,updated_at=datetime('now') WHERE id=?`,
      [title, order_id||null, customer_id||null, customer_name_free||null, status||'DRAFT', delivery_date||null, manufacture_date||null, notes||'', req.params.id]);
    // Einem anderen Auftrag zugeordnet: dessen Rabatt gilt
    if ((order_id || null) !== (prev.order_id || null)) {
      const o = order_id ? get('SELECT discount_pct FROM orders WHERE id=?', [order_id]) : null;
      run('UPDATE deliveries SET discount_pct=? WHERE id=?', [o?.discount_pct || 0, req.params.id]);
    }
    onDeliveryStatusChange(req.params.id, prev.status, status || 'DRAFT');
  });
  const after = get('SELECT * FROM deliveries WHERE id=?', [req.params.id]);
  logChanges('delivery', prev.id, prev, after, DELIVERY_HIST);
  if (status === 'DELIVERED') autoDeliverOrder(req.params.id);
  res.json(after);
});

function autoDeliverOrder(deliveryId) {
  const d = get('SELECT order_id FROM deliveries WHERE id=?', [deliveryId]);
  if (!d?.order_id) return;
  const order = get('SELECT status FROM orders WHERE id=?', [d.order_id]);
  if (!order || order.status === 'DELIVERED' || order.status === 'INVOICED' || order.status === 'CANCELLED') return;
  const counts = get(`SELECT COUNT(*) as total, SUM(CASE WHEN status='DELIVERED' THEN 1 ELSE 0 END) as done FROM deliveries WHERE order_id=?`, [d.order_id]);
  if (counts.total > 0 && counts.total === counts.done) {
    logStatus('order', d.order_id, ORDER_ST_LABEL, order.status, 'DELIVERED', 'automatisch, alle Produktionsaufträge geliefert');
    run(`UPDATE orders SET status='DELIVERED', delivery_date=COALESCE(delivery_date,date('now')), updated_at=datetime('now') WHERE id=?`, [d.order_id]);
  }
}

// ── MATERIALVERBRAUCH EINES PRODUKTIONSAUFTRAGS ───────────────
// Rohmaterial wird in Spulen (stock_qty) gefuehrt, der Verbrauch faellt in
// Gramm an. weight_g ist das Gewicht einer vollen Spule — darueber wird
// umgerechnet. Ohne weight_g ist keine Umrechnung moeglich.
function _usedGramsPerPiece(di, item) {
  // 0. Effektiv verbraucht (Total der Position) — gilt vor allen Plänen
  const qtyAll = parseFloat(di.quantity) || 0;
  if (di.actual_filament_g > 0 && qtyAll > 0) return { grams: di.actual_filament_g / qtyAll, source: 'Effektiv' };
  return _plannedGramsPerPiece(di, item);
}
// Geplantes Filament pro Stück: Position, Druckparameter, Teilegewicht
function _plannedGramsPerPiece(di, item) {
  // 1. Am Produktionsposten erfasstes Filamentgewicht
  if (di.print_settings_json) {
    try {
      const o = JSON.parse(di.print_settings_json);
      const raw = o._filament_weight ?? o.filament_weight ?? null;
      if (raw != null) {
        const n = parseFloat(String(raw).replace(/[^\d.,-]/g, '').replace(',', '.'));
        if (Number.isFinite(n) && n > 0) return { grams: n, source: 'Produktionsposition' };
      }
    } catch {}
  }
  if (!item) return null;
  // 2. Druckparameter der aktiven Revision des verknuepften Teils
  const rev = getActiveRevision(item.id);
  if (rev) {
    const ps = get('SELECT filament_weight_total, part_weight FROM print_settings WHERE revision_id=?', [rev.id]);
    const w = ps?.filament_weight_total ?? ps?.part_weight ?? null;
    const n = w == null ? NaN : parseFloat(w);
    if (Number.isFinite(n) && n > 0) return { grams: n, source: 'Druckparameter' };
  }
  // 3. Hinterlegtes Teilegewicht
  const eff = getEffectiveWeight(item.id);
  if (Number.isFinite(eff) && eff > 0) return { grams: eff, source: 'Teilegewicht' };
  return null;
}

// Geplante Druckzeit pro Stück: Position (manuelle Eingabe), sonst Druckparameter des Teils
function _plannedPrintHoursPerPiece(di) {
  try {
    const o = di.print_settings_json ? JSON.parse(di.print_settings_json) : {};
    const n = parseFloat(String(o._duration ?? '').replace(',', '.'));
    if (n > 0) return n;
  } catch {}
  const rev = di.item_id ? getActiveRevision(di.item_id) : null;
  const ps = rev ? get('SELECT print_duration FROM print_settings WHERE revision_id=?', [rev.id]) : null;
  return ps?.print_duration > 0 ? ps.print_duration : null;
}
// Drucker der Position: aus den Druckparametern (gleicher Name, oder der Name
// steckt im Profil der 3MF: „P1S“ in „Bambu Lab P1S 0.4 nozzle“), sonst aus der
// Auftragsposition, sonst der einzige angelegte Drucker.
function _positionPrinter(di) {
  let names = [];
  try { const o = di.print_settings_json ? JSON.parse(di.print_settings_json) : {}; names = [o.print_settings_id, o.printer_settings_id, o.printer_model]; } catch {}
  if (di.order_item_id) names.push(get('SELECT printer_name FROM order_items WHERE id=?', [di.order_item_id])?.printer_name);
  return findPrinter(names);
}
// Herstellkosten einer Produktionsposition — gleicher Rechenweg wie Angebot und
// Auftrag (kalkulation.js). Effektive Werte (Total der Position) gehen vor; was
// nicht erfasst ist, kommt aus dem Plan. actual = mindestens ein effektiver Wert.
// Material: Gramm × Preis pro Gramm der letzten Lieferung; Druck: Stunden ×
// Druckerkosten; Arbeit: Stunden × Satz des Benutzers (Ansprechpartner des
// Auftrags), sonst Standard-Stundensatz; Ausschuss nur auf geplante Werte.
function positionCost(di) {
  const qty = parseFloat(di.quantity) || 0;
  const item = di.item_id ? get('SELECT * FROM items WHERE id=?', [di.item_id]) : null;
  const oi = di.order_item_id ? get('SELECT * FROM order_items WHERE id=?', [di.order_item_id]) : null;
  const d = get('SELECT order_id FROM deliveries WHERE id=?', [di.delivery_id]);
  const o = get('SELECT * FROM orders WHERE id=?', [oi?.order_id ?? d?.order_id ?? 0]);
  const printer = _positionPrinter(di);
  const r = calculate({
    qty,
    grams: _plannedGramsPerPiece(di, item)?.grams ?? 0,
    print_h: _plannedPrintHoursPerPiece(di) ?? 0,
    work_h: oi?.estimated_hours || 0, setup_h: oi?.setup_hours || 0,
    price_per_g: pricePerGram(di.raw_material_id).value,
    machine_rate: printer?.cost_per_hour > 0 ? printer.cost_per_hour : 0,
    labor_rate: laborRate(o?.contact_user_id).value,
    scrap_pct: calcParams().scrap_pct,
    actual: { grams: di.actual_filament_g, print_h: di.actual_print_h, work_h: di.actual_work_h },
  });
  return { actual: r.actual, qty, grams: r.grams, print_h: r.print_h, work_h: r.work_h,
    material: r.material, scrap: r.scrap, machine: r.machine, work: r.work + r.setup, total: r.total,
    printer: printer?.name || null, no_printer_cost: r.print_h > 0 && !(printer?.cost_per_hour > 0),
    per_piece: qty > 0 ? r.total / qty : null };
}

// Effektive Werte aus dem Request: leer = nicht erfasst (null). Nur mitgeschickte
// Felder zählen; fehlt eins, bleibt der bisherige Wert (before).
const ACTUAL_COLS = ['actual_print_h', 'actual_filament_g', 'actual_work_h'];
function _actualValues(body, before = {}) {
  const out = {};
  for (const k of ACTUAL_COLS) {
    if (!(k in (body || {}))) { out[k] = before[k] ?? null; continue; }
    const v = body[k];
    const n = v == null || v === '' ? null : parseFloat(String(v).replace(',', '.'));
    out[k] = Number.isFinite(n) && n >= 0 ? n : null;
  }
  if ('actual_filaments' in (body || {})) {
    const list = Array.isArray(body.actual_filaments) ? body.actual_filaments
      .map(f => ({ type: f?.type ? String(f.type).slice(0, 40) : null, color: f?.color ? String(f.color).slice(0, 40) : null, grams: parseFloat(f?.grams) }))
      .filter(f => f.grams > 0) : [];
    out.actual_filaments_json = list.length > 1 ? JSON.stringify(list) : null;
  } else out.actual_filaments_json = before.actual_filaments_json ?? null;
  return out;
}
const _actualSummary = a => [
  a.actual_print_h != null && `Druck ${_histNum(a.actual_print_h)} h`,
  a.actual_filament_g != null && `Filament ${_histNum(a.actual_filament_g)} g`,
  a.actual_work_h != null && `Arbeit ${_histNum(a.actual_work_h)} h`,
].filter(Boolean).join(' · ') || '—';

// Vorschlag berechnen — bucht nichts, zeigt nur was anfallen wuerde.
router.get('/api/deliveries/:id/material-usage', (req, res) => {
  const d = get('SELECT * FROM deliveries WHERE id=?', [req.params.id]);
  if (!d) return res.status(404).json({ error: 'Nicht gefunden' });

  const rows = [];
  for (const di of all('SELECT * FROM delivery_items WHERE delivery_id=? ORDER BY position', [d.id])) {
    if (!di.raw_material_id) continue;
    const mat = get('SELECT * FROM raw_materials WHERE id=?', [di.raw_material_id]);
    if (!mat) continue;
    const item = di.item_id ? get('SELECT * FROM items WHERE id=?', [di.item_id]) : null;
    const per = _usedGramsPerPiece(di, item);
    const qty = parseFloat(di.quantity) || 0;
    const totalG = per ? per.grams * qty : null;
    const spoolG = parseFloat(mat.weight_g) || 0;
    const lots = all(`SELECT lot_number,
        SUM(CASE WHEN type='in' THEN qty ELSE -qty END) as remaining_qty,
        MAX(created_at) as last_date
      FROM raw_material_movements
      WHERE raw_material_id=? GROUP BY lot_number
      HAVING remaining_qty > 0
      ORDER BY MIN(created_at)`, [mat.id]);   // aelteste zuerst (FIFO)
    rows.push({
      delivery_item_id: di.id,
      lot_number: di.lot_number || null,   // in der Position gewählt — im Dialog vorbelegt
      description: di.description,
      quantity: qty,
      raw_material_id: mat.id,
      raw_material_name: mat.name,
      unit: normUnit(mat.unit),
      spool_weight_g: spoolG || null,
      grams_per_piece: per ? per.grams : null,
      total_grams: totalG,
      // Umrechnung in die Lagereinheit; ohne Spulengewicht nicht moeglich
      qty_to_deduct: (totalG != null && spoolG > 0) ? +(totalG / spoolG).toFixed(4) : null,
      source: per ? per.source : null,
      stock_qty: mat.stock_qty,
      lots,
    });
  }
  res.json({
    delivery: { id: d.id, number: d.number, status: d.status, material_consumed: !!d.material_consumed },
    rows,
  });
});

// Verbrauch buchen. Mengen kommen aus dem Dialog und sind dort korrigierbar.
router.post('/api/deliveries/:id/consume-material', (req, res) => {
  const d = get('SELECT * FROM deliveries WHERE id=?', [req.params.id]);
  if (!d) return res.status(404).json({ error: 'Nicht gefunden' });
  if (d.material_consumed) return res.status(400).json({ error: 'Für diesen Produktionsauftrag wurde bereits Material abgebucht.' });

  const list = Array.isArray(req.body?.consumptions) ? req.body.consumptions : [];
  const booked = [];
  for (const c of list) {
    const qty = parseFloat(c.qty);
    if (!Number.isFinite(qty) || qty <= 0) continue;
    const mat = get('SELECT * FROM raw_materials WHERE id=?', [c.raw_material_id]);
    if (!mat) continue;
    const newQty = Math.max(0, (parseFloat(mat.stock_qty) || 0) - qty);
    run("UPDATE raw_materials SET stock_qty=?,updated_at=datetime('now') WHERE id=?", [newQty, mat.id]);
    // Rückverfolgung: Charge fest mit der Position verknüpfen. Kommt keine
    // Position mit, gilt die einzige Position mit diesem Material.
    let pos = c.delivery_item_id
      ? get('SELECT id FROM delivery_items WHERE id=? AND delivery_id=?', [c.delivery_item_id, d.id]) : null;
    if (!pos) {
      const same = all('SELECT id FROM delivery_items WHERE delivery_id=? AND raw_material_id=?', [d.id, mat.id]);
      if (same.length === 1) pos = same[0];
    }
    run('INSERT INTO raw_material_movements (raw_material_id,qty,type,notes,lot_number,delivery_id,delivery_item_id) VALUES (?,?,?,?,?,?,?)',
      [mat.id, qty, 'out', 'Verbrauch ' + d.number, c.lot_number || '', d.id, pos?.id ?? null]);
    booked.push({ raw_material_id: mat.id, name: mat.name, qty, stock_qty: newQty });
  }

  run('UPDATE deliveries SET material_consumed=1 WHERE id=?', [d.id]);
  log('delivery', d.id, 'Material abgebucht',
    booked.length ? booked.map(b => `${b.name}: ${b.qty}`).join(', ') : 'keine Positionen');
  saveDb();
  res.json({ booked });
});

// Status eines Produktionsauftrags setzen. Geliefert: Lieferdatum (falls leer),
// Revisionen fixieren; zurück: wieder lösen. Liefert das neue Lieferdatum oder null.
function setDeliveryStatus(id, status, details = '') {
  const existing = get('SELECT status, delivery_date FROM deliveries WHERE id=?', [id]);
  if (!existing || existing.status === status) return null;
  let deliveryDate = null;
  logStatus('delivery', id, DELIVERY_ST_LABEL, existing.status, status, details);
  tx(() => {
    if (status === 'DELIVERED' && !existing.delivery_date) {
      deliveryDate = new Date().toISOString().slice(0, 10);
      run(`UPDATE deliveries SET status=?,delivery_date=?,updated_at=datetime('now') WHERE id=?`, [status, deliveryDate, id]);
    } else {
      run(`UPDATE deliveries SET status=?,updated_at=datetime('now') WHERE id=?`, [status, id]);
    }
    onDeliveryStatusChange(id, existing.status, status);
  });
  return deliveryDate;
}
router.put('/api/deliveries/:id/status', (req, res) => {
  const { status } = req.body;
  if (!DELIVERY_ST_LABEL[status]) return res.status(400).json({ error: 'Ungültiger Status' });
  if (!get('SELECT id FROM deliveries WHERE id=?', [req.params.id])) return res.status(404).json({ error: 'Nicht gefunden' });
  const deliveryDate = setDeliveryStatus(req.params.id, status);
  if (status === 'DELIVERED') autoDeliverOrder(req.params.id);
  res.json(deliveryDate ? { success: true, delivery_date: deliveryDate } : { success: true });
});

router.delete('/api/deliveries/:id', (req, res) => {
  const d = get('SELECT * FROM deliveries WHERE id=?', [req.params.id]);
  if (d) log('delivery', d.id, 'Gelöscht', _histDoc(d));
  tx(() => {
    run('DELETE FROM delivery_structure WHERE delivery_item_id IN (SELECT id FROM delivery_items WHERE delivery_id=?)', [req.params.id]);
    run('DELETE FROM delivery_items WHERE delivery_id=?', [req.params.id]);
    run('DELETE FROM deliveries WHERE id=?', [req.params.id]);
  });
  res.json({ success: true });
});

router.post('/api/deliveries/:id/items', (req, res) => {
  const { item_id, description, quantity, unit, unit_price, print_settings_json, notes, position, raw_material_id, lot_number } = req.body;
  if (!description) return res.status(400).json({ error: 'Beschreibung fehlt' });
  if (rejectPhantom(res, item_id)) return;
  const act = _actualValues(req.body);
  const id = runGetId(`INSERT INTO delivery_items (delivery_id,item_id,description,quantity,unit,unit_price,print_settings_json,notes,position,raw_material_id,lot_number,
      actual_print_h,actual_filament_g,actual_work_h,actual_filaments_json)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [req.params.id, item_id||null, description, quantity||1, normUnit(unit),
     unit_price!=null ? parseFloat(unit_price) : null,
     print_settings_json||null, notes||'', position||999, raw_material_id||null, raw_material_id ? (String(lot_number || '').trim() || null) : null,
     act.actual_print_h, act.actual_filament_g, act.actual_work_h, act.actual_filaments_json]);
  // Nachträglich in einen gelieferten Auftrag aufgenommen: gleich fixieren
  if (get("SELECT 1 as y FROM deliveries WHERE id=? AND status='DELIVERED'", [req.params.id])) {
    freezeDeliveryItem(get('SELECT * FROM delivery_items WHERE id=?', [id]), 'delivery');
  }
  log('delivery', req.params.id, 'Position hinzugefügt', `„${HIST_FMT.text(description)}" · ${_histNum(quantity || 1)} ${unitLabel(normUnit(unit))}`);
  // Gehört die Position zu einer Auftragsposition ohne Produktion (gleiches Teil)? Dann verknüpfen
  const orderId = get('SELECT order_id FROM deliveries WHERE id=?', [req.params.id])?.order_id;
  if (orderId) linkOrphanProduction(orderId);
  res.json(get('SELECT di.*, rm.name as rm_name, rm.material_type as rm_type, rm.color as rm_color FROM delivery_items di LEFT JOIN raw_materials rm ON di.raw_material_id=rm.id WHERE di.id=?', [id]));
});

router.put('/api/delivery-items/:id', (req, res) => {
  const { item_id, description, quantity, unit, unit_price, print_settings_json, notes, position, raw_material_id } = req.body;
  if (rejectPhantom(res, item_id)) return;
  const before = get(`SELECT di.*, d.status as delivery_status, d.material_consumed FROM delivery_items di
    JOIN deliveries d ON d.id=di.delivery_id WHERE di.id=?`, [req.params.id]);
  if (!before) return res.status(404).json({ error: 'Position nicht gefunden' });
  // Lot-Nr. nur mitgeschickt ändern; ohne Rohmaterial keine Lot-Nr.
  const rmId = raw_material_id ? Number(raw_material_id) : null;
  const lot = !rmId ? null : 'lot_number' in req.body ? (String(req.body.lot_number || '').trim() || null)
    : (rmId === before.raw_material_id ? before.lot_number : null);
  // Material schon abgebucht: Rohmaterial und Lot stehen in der Rückverfolgung fest
  if (before.material_consumed && (rmId !== (before.raw_material_id || null) || lot !== (before.lot_number || null)))
    return res.status(409).json({ error: 'Das Material ist schon abgebucht — Rohmaterial und Lot-Nr. bleiben, wie sie sind.' });
  const act = _actualValues(req.body, before);
  run(`UPDATE delivery_items SET item_id=?,description=?,quantity=?,unit=?,unit_price=?,print_settings_json=?,notes=?,position=?,raw_material_id=?,lot_number=?,
      actual_print_h=?,actual_filament_g=?,actual_work_h=?,actual_filaments_json=? WHERE id=?`,
    [item_id||null, description, quantity||1, normUnit(unit),
     unit_price!=null ? parseFloat(unit_price) : null,
     print_settings_json??null, notes||'', position||999, rmId, lot,
     act.actual_print_h, act.actual_filament_g, act.actual_work_h, act.actual_filaments_json, req.params.id]);
  if (ACTUAL_COLS.some(k => (before[k] ?? null) !== act[k])) {
    log('delivery', before.delivery_id, 'Effektive Herstellung', `„${HIST_FMT.text(description)}": ${_actualSummary(before)} → ${_actualSummary(act)}`);
  }
  // Anderes Item verknüpft: die Revision des alten gilt nicht mehr
  if ((before.item_id || null) !== (item_id || null)) {
    run('UPDATE delivery_items SET revision_id=NULL, rev_fixed=NULL WHERE id=?', [req.params.id]);
    run('DELETE FROM delivery_structure WHERE delivery_item_id=?', [req.params.id]);
    if (before.delivery_status === 'DELIVERED') {
      freezeDeliveryItem(get('SELECT * FROM delivery_items WHERE id=?', [req.params.id]), 'delivery');
    }
  }
  // Preis zurück in den verknüpften Auftrag (und weitere Produktionsaufträge) übernehmen
  let priceSynced = 0;
  const di = get('SELECT di.*, d.order_id as _order_id FROM delivery_items di JOIN deliveries d ON di.delivery_id=d.id WHERE di.id=?', [req.params.id]);
  if (di && di.unit_price != null && di._order_id) {
    let oiId = di.order_item_id;
    if (!oiId) {
      const oi = get(`SELECT id FROM order_items WHERE order_id=? AND COALESCE(item_id,-1)=COALESCE(?,-1) AND description=?`,
        [di._order_id, di.item_id ?? null, di.description]);
      if (oi) { oiId = oi.id; run('UPDATE delivery_items SET order_item_id=? WHERE id=?', [oiId, di.id]); }
    }
    if (oiId) {
      run('UPDATE order_items SET unit_price=? WHERE id=?', [di.unit_price, oiId]);
      priceSynced = 1;
      syncPriceFromOrderItem(oiId);
    }
  }
  const row = get('SELECT di.*, rm.name as rm_name, rm.material_type as rm_type, rm.color as rm_color FROM delivery_items di LEFT JOIN raw_materials rm ON di.raw_material_id=rm.id WHERE di.id=?', [req.params.id]);
  if (row) logChanges('delivery', before.delivery_id, before, row, DELIVERY_ITEM_HIST, 'Position geändert', _histPos(before) + ': ');
  if (row) row.price_synced = priceSynced;
  res.json(row);
});

router.delete('/api/delivery-items/:id', (req, res) => {
  const di = get('SELECT * FROM delivery_items WHERE id=?', [req.params.id]);
  if (di) log('delivery', di.delivery_id, 'Position entfernt', `${_histPos(di)} · ${_histNum(di.quantity)} ${unitLabel(di.unit)}`);
  run('DELETE FROM delivery_structure WHERE delivery_item_id=?', [req.params.id]);
  run('DELETE FROM delivery_items WHERE id=?', [req.params.id]);
  res.json({ success: true });
});

// Revision einer Produktionsposition wählen. Vor der Lieferung: rev_id = null
// heisst „folgt automatisch", sonst wird von Hand fixiert. Nach der Lieferung
// lässt sich der Stand nur noch korrigieren (falsche Revision erfasst), nicht
// mehr lösen — dafür den Status zurücksetzen.
router.put('/api/delivery-items/:id/revision', (req, res) => {
  const { rev_id } = req.body || {};
  const di = get(`SELECT di.*, d.status as delivery_status, d.id as d_id, i.item_number
    FROM delivery_items di JOIN deliveries d ON d.id=di.delivery_id
    LEFT JOIN items i ON i.id=di.item_id WHERE di.id=?`, [req.params.id]);
  if (!di) return res.status(404).json({ error: 'Position nicht gefunden' });
  if (!di.item_id) return res.status(400).json({ error: 'Die Position ist mit keinem Item verknüpft.' });
  const delivered = di.delivery_status === 'DELIVERED';

  if (rev_id == null || rev_id === '') {
    if (delivered) return res.status(400).json({ error: 'Der gelieferte Stand bleibt fixiert. Zum Lösen den Status zurücksetzen.' });
    run('UPDATE delivery_items SET revision_id=NULL, rev_fixed=NULL WHERE id=?', [di.id]);
    log('delivery', di.d_id, 'Revision', `${di.item_number}: folgt wieder automatisch`);
    return res.json({ success: true, revision_id: null });
  }

  const target = get('SELECT * FROM revisions WHERE id=? AND item_id=?', [rev_id, di.item_id]);
  if (!target) return res.status(400).json({ error: 'Revision gehört nicht zu diesem Item' });
  tx(() => {
    run("UPDATE delivery_items SET revision_id=?, rev_fixed='manual' WHERE id=?", [target.id, di.id]);
    if (delivered) {
      const item = get('SELECT item_type FROM items WHERE id=?', [di.item_id]);
      if (item?.item_type === 'asm') snapshotStructure(di.id, di.item_id, target.id);
    }
  });
  log('delivery', di.d_id, delivered ? 'Stand korrigiert' : 'Revision',
    `${di.item_number}: fest auf rev${target.rev}`);
  res.json({ success: true, revision_id: target.id, rev: target.rev, status: target.status });
});

router.get('/api/deliveries/:id/delivery-data', (req, res) => {
  // Lieferschein geht an den Kunden: nur der Kundenhinweis, nie die internen
  const d = deliveryWithItems(+req.params.id, ['hint_customer']);
  if (!d) return res.status(404).json({ error: 'Nicht gefunden' });
  res.json(d);
});

// Produktionsauftrag mit Kunde, Auftrag und Positionen — für die Ansicht und
// den Lieferschein. hints: die Hinweise der Teile, die mitkommen.
function deliveryWithItems(id, hints) {
  const d = get(`SELECT d.*,c.name as customer_name,c.email as customer_email,
    c.street as customer_street,c.postal_code as customer_postal_code,
    c.city as customer_city,c.country as customer_country,c.number as customer_number,
    o.number as order_number,o.title as order_title
    FROM deliveries d
    LEFT JOIN customers c ON d.customer_id=c.id
    LEFT JOIN orders o ON d.order_id=o.id
    WHERE d.id=?`, [id]);
  if (!d) return null;
  d.items = all(`SELECT di.*,i.item_number,i.item_type,i.name as item_name,i.short_code,
    ${hints.map(h => 'i.' + h).join(',')},
    rm.name as rm_name, rm.material_type as rm_type, rm.color as rm_color
    FROM delivery_items di LEFT JOIN items i ON di.item_id=i.id
    LEFT JOIN raw_materials rm ON di.raw_material_id=rm.id
    WHERE di.delivery_id=? ORDER BY di.position,di.id`, [d.id]);
  for (const item of d.items) {
    if (item.print_settings_json) {
      try { item.print_settings = JSON.parse(item.print_settings_json); } catch {}
    }
    attachDeliveredRevision(item, d.status === 'DELIVERED');
  }
  return d;
}

// ── DRUCKDATEIEN IN EINEN ORDNER ──────────────────────────────
// Alle Teile eines Produktionsauftrags zum Drucken: Kopien der Dateien in
// <Checkout>/Produktion/<Nummer>/, die Stückzahl vorn im Namen (4x_…), dazu
// _Inhalt.txt. Baugruppen werden in ihre Teile aufgelöst (Menge × Stückliste);
// die STEP einer Baugruppe ist das zusammengebaute Modell und bleibt dann weg.
// Revision: die der Position (fixiert oder aktiv), darunter jeweils die aktive.
// Eine schon vorhandene, geänderte Datei (z. B. im Slicer gespeichert) bleibt.
const PRINT_TYPES = { '3mf': ['.3mf'], stl: ['.stl'], step: ['.step', '.stp'], obj: ['.obj'] };
const _safeName = s => String(s || '').replace(/[^a-zA-Z0-9äöüÄÖÜß _-]/g, '_').replace(/\s+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
const _fmtQty = q => String(Math.round(q * 1000) / 1000);
function collectPrintParts(deliveryId, expand = true) {
  return collectParts(all('SELECT * FROM delivery_items WHERE delivery_id=? AND item_id IS NOT NULL ORDER BY COALESCE(position,id)', [deliveryId]), expand);
}
// Teile zu Positionen { item_id, revision_id?, quantity } — Baugruppen über
// ihre Stückliste aufgelöst (expand), gleiche Revision einmal mit Gesamtmenge
function collectParts(positions, expand = true) {
  const parts = new Map();   // revision_id → { item, rev, qty }
  const add = (item, rev, qty, asm) => {
    const k = rev.id;
    const p = parts.get(k) || { item, rev, qty: 0, asm };
    p.qty += qty;
    parts.set(k, p);
  };
  const walk = (itemId, rev, qty, seen) => {
    const item = get('SELECT id, item_number, name, item_type, short_code, COALESCE(phantom,0) AS phantom FROM items WHERE id=?', [itemId]);
    if (!item || item.item_type === 'doc' || !rev || seen.has(item.id) || seen.size > 30) return;
    const asm = item.item_type === 'asm';
    if (!item.phantom) add(item, rev, qty, asm && expand);
    if (!asm || !expand) return;
    const next = new Set(seen).add(item.id);
    for (const b of all('SELECT child_item_id, quantity FROM bom WHERE parent_rev_id=? ORDER BY COALESCE(position,id)', [rev.id]))
      walk(b.child_item_id, getActiveRevision(b.child_item_id), qty * (parseFloat(b.quantity) || 1), next);
  };
  for (const di of positions) {
    const rev = di.revision_id ? get('SELECT * FROM revisions WHERE id=?', [di.revision_id]) : getActiveRevision(di.item_id);
    walk(di.item_id, rev, parseFloat(di.quantity) || 1, new Set());
  }
  return [...parts.values()];
}

// Teile, deren Stand nicht freigegeben ist (Entwurf, in Review) — Baugruppen
// aufgelöst wie beim Drucken. Nur die Freigabe hält einen Stand fest: wer ein
// solches Teil fertigt, fertigt einen Stand, der sich danach noch ändern kann.
// Die Fertigung zeigt das an; Druckdateien gibt es erst nach Bestätigung.
const RELEASED_STATUS = ['REL', 'ECO', 'OBS'];
const _unreleased = parts => parts
  .filter(p => !RELEASED_STATUS.includes(p.rev.status))
  .map(p => ({ item_id: p.item.id, item_number: p.item.item_number, name: p.item.name, rev: p.rev.rev, status: p.rev.status }));
function unreleasedParts(deliveryId, expand = true) { return _unreleased(collectPrintParts(deliveryId, expand)); }
// Schon im bestätigten Auftrag, vor der Produktion: so bleibt Zeit, die Teile
// freizugeben. Positionen, die gefertigt werden — ohne Konstruktion und ohne
// „gehört nicht in die Produktion“.
function unreleasedOfOrder(orderId) {
  return _unreleased(collectParts(all(`SELECT item_id, quantity FROM order_items WHERE order_id=? AND item_id IS NOT NULL
    AND COALESCE(kind,'')!='design' AND COALESCE(skip_production,0)=0 ORDER BY COALESCE(position,id)`, [orderId])));
}

router.post('/api/deliveries/:id/print-files', async (req, res) => {
  const d = get('SELECT * FROM deliveries WHERE id=?', [req.params.id]);
  if (!d) return res.status(404).json({ error: 'Nicht gefunden' });
  const types = (Array.isArray(req.body?.types) ? req.body.types : ['3mf', 'stl', 'step']).filter(t => PRINT_TYPES[t]);
  if (!types.length) return res.status(400).json({ error: 'Bitte mindestens einen Dateityp wählen' });
  const exts = types.flatMap(t => PRINT_TYPES[t]);
  // Nicht freigegeben: erst nachfragen; „Trotzdem ausgeben“ übersteuert
  const unreleased = unreleasedParts(d.id, req.body?.expand !== false);
  if (unreleased.length && !req.body?.allow_unreleased) return res.json({ ask: 'unreleased', parts: unreleased });
  const { getCheckoutDir } = require('./checkout');
  const konfig = require('./konfig');
  const { printCode } = require('./kurzcode');
  const dir = path.join(getCheckoutDir(), 'Produktion', _safeName(d.number) || 'Produktion-' + d.id);
  try { fs.mkdirSync(dir, { recursive: true }); }
  catch (e) { return res.status(500).json({ error: 'Ordner konnte nicht erstellt werden: ' + e.message }); }

  const files = [], missing = [], lines = [];
  for (const p of collectPrintParts(d.id, req.body?.expand !== false)) {
    const ds = all('SELECT * FROM datasets WHERE revision_id=? ORDER BY id', [p.rev.id])
      .filter(x => exts.includes(path.extname(x.original_name || '').toLowerCase()))
      // Baugruppe aufgelöst: ihre STEP ist das zusammengebaute Modell
      .filter(x => !(p.asm && ['.step', '.stp'].includes(path.extname(x.original_name).toLowerCase())));
    const code = p.item.short_code ? printCode(p.item.short_code, p.rev.rev) : `${p.item.item_number}_rev${p.rev.rev}`;
    const label = `${_fmtQty(p.qty)} × ${p.item.item_number} rev ${p.rev.rev} ${p.item.name || ''}`.trim();
    if (!ds.length) { if (!p.asm) { missing.push({ item_number: p.item.item_number, name: p.item.name, rev: p.rev.rev }); lines.push(`${label}\n    — keine Druckdatei`); } continue; }
    const perExt = {};
    const names = [];
    for (const x of ds) {
      const ext = path.extname(x.original_name).toLowerCase();
      perExt[ext] = (perExt[ext] || 0) + 1;
      const name = `${_fmtQty(p.qty)}x_${_safeName(code)}${p.item.name ? '_' + _safeName(p.item.name) : ''}${perExt[ext] > 1 ? '_' + perExt[ext] : ''}${ext}`;
      const src = path.join(konfig.FILES_DIR, x.filename), dest = path.join(dir, name);
      let kept = false;
      try {
        if (!fs.existsSync(dest)) fs.copyFileSync(src, dest);
        else kept = !fs.readFileSync(src).equals(fs.readFileSync(dest));
      } catch { missing.push({ item_number: p.item.item_number, name: p.item.name, rev: p.rev.rev, error: true }); continue; }
      files.push({ name, item_number: p.item.item_number, qty: p.qty, kept });
      names.push(name + (kept ? '  (deine geänderte Fassung blieb)' : ''));
    }
    lines.push(`${label}\n${names.map(n => '    ' + n).join('\n')}`);
  }
  const head = [`Produktionsauftrag ${d.number}${d.title ? ' – ' + d.title : ''}`,
    `Erstellt ${new Date().toLocaleString('de-CH')} aus dem PLM`, ''];
  try { fs.writeFileSync(path.join(dir, '_Inhalt.txt'), [...head, ...lines, ''].join('\n')); } catch {}
  log('delivery', d.id, 'Druckdateien ausgegeben', `${files.length} Dateien → ${dir}`
    + (unreleased.length ? ` — trotz nicht freigegebener Teile: ${unreleased.map(p => `${p.item_number} rev${p.rev} (${p.status})`).join(', ')}` : ''));

  let opened = false;
  if (req.body?.open && files.length && require('./zugriff')._isLocalRequest(req)) {
    require('./programme').openFolder(dir).catch(e => console.error('Ordner öffnen:', e.message));
    opened = true;
  }
  res.json({ dir, files, missing, opened });
});
