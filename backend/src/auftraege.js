// Aufträge: Positionen, Status, Preise, Rechnung und Angebot, Übergabe an
// die Produktion.

const express = require('express');
const router = express.Router();

module.exports = {
  router, logStatus, orderItemsMissingInProduction, syncPriceFromOrderItem, linkOrphanProduction,
  deliveryNetPrice, orderInvoiceAmounts, orderAmounts,
  get REVENUE_STATUSES() { return REVENUE_STATUSES; },
  get OPEN_ORDER_STATUSES() { return OPEN_ORDER_STATUSES; },
};

const { saveDb, run, tx, get, all, runGetId, getSetting } = require('./datenbank');
const { keepTimeOfOrder, billableTimeOfOrder, rejectPhantom, flatBom, calcDevHours, projectHours,
  calcDevCost, projectTimeByUser, teRateSql, stdHourlyRate } = require('./kosten');
const { orderItemCost, designCost, recordCalc, currentCalc, calcLocked, deleteCalcs, calcParams, laborRate,
  roundMoney } = require('./kalkulation');
const { normUnit, unitLabel, docText } = require('./einheiten');
const { nextOrderNumber, nextDeliveryNumber } = require('./nummern');
const { getActiveRevision } = require('./revisionsstand');
const {
  log, ORDER_ST_LABEL, _histNum, HIST_FMT, logChanges, _histPos, _histDoc, ORDER_HIST,
  ORDER_ITEM_HIST, erpLog
} = require('./historie');
const { setDeliveryStatus, positionCost, unreleasedOfOrder } = require('./produktion');
const { _today, _addDays, paymentDays } = require('./zahlungen');

// Auftragstotal wie auf dem Beleg: Positionen, Gesamtrabatt, MwSt. falls ausgewiesen
// Umsatz zaehlt erst ab Bestaetigung; Angebote, Entwuerfe und Abgelehntes nicht
const REVENUE_STATUSES = ['CONFIRMED', 'DELIVERED', 'INVOICED'];
const OPEN_ORDER_STATUSES = ['DRAFT', 'CONFIRMED', 'DELIVERED'];

// Projekt zum Auftrag: leer = keins, ein unbekanntes Projekt ist ein Fehler
function projectIdOf(v) {
  const id = +v || null;
  if (id && !get('SELECT 1 AS y FROM projects WHERE id=?', [id])) return { error: 'Projekt nicht gefunden' };
  return { id };
}
const PROJECT_JOIN = `LEFT JOIN projects p ON p.id=o.project_id`;
// Positionen auf Angebot, Rechnung und Bon: ohne nicht verrechnete Konstruktion
const ON_DOCS = `NOT (COALESCE(oi.kind,'')='design' AND COALESCE(oi.billable,1)=0)`;

// Felder einer Position aus dem Request. Eine Konstruktionsposition hat kein
// Teil, kein Material und keinen Drucker, Menge sind Stunden; nicht verrechnet
// kostet sie nichts, damit sie in keinem Total und auf keinem Beleg erscheint.
function orderItemFields(b, kind) {
  const f = {
    item_id: b.item_id || null, description: b.description, quantity: b.quantity || 1, unit: normUnit(b.unit),
    unit_price: b.unit_price || 0, discount_pct: b.discount_pct || 0, notes: b.notes || '',
    raw_material_id: b.raw_material_id || null, estimated_hours: b.estimated_hours || null,
    setup_hours: parseFloat(b.setup_hours) > 0 ? parseFloat(b.setup_hours) : null,
    printer_name: b.printer_name || '', estimated_print_hours: b.estimated_print_hours || null,
    kind: null, brief: null, billable: 1, design_item_id: null, design_project_id: null,
  };
  if (kind !== 'design') return f;
  const billable = !(b.billable === false || b.billable === 0 || b.billable === '0');
  // Wo die Konstruktionszeit gebucht wird: ein Item oder ein Projekt
  const design_item_id = +b.design_item_id || null;
  return { ...f, item_id: null, raw_material_id: null, estimated_hours: null, setup_hours: null, printer_name: '', estimated_print_hours: null,
    unit: b.unit ? normUnit(b.unit) : 'h', notes: '', kind: 'design', brief: String(b.brief || '').trim() || null,
    billable: billable ? 1 : 0, unit_price: billable ? f.unit_price : 0, discount_pct: billable ? f.discount_pct : 0,
    design_item_id, design_project_id: design_item_id ? null : +b.design_project_id || null };
}
const ITEM_COLS = ['item_id', 'description', 'quantity', 'unit', 'unit_price', 'discount_pct', 'notes', 'raw_material_id',
  'estimated_hours', 'setup_hours', 'printer_name', 'estimated_print_hours', 'kind', 'brief', 'billable', 'design_item_id', 'design_project_id'];
function designLinkError(f) {
  if (f.design_item_id && !get('SELECT 1 AS y FROM items WHERE id=?', [f.design_item_id])) return 'Item nicht gefunden';
  if (f.design_project_id && !get('SELECT 1 AS y FROM projects WHERE id=?', [f.design_project_id])) return 'Projekt nicht gefunden';
  return null;
}
// Ist der Konstruktion: die am verknüpften Item (samt Stückliste) bzw. Projekt
// (samt allen Teilen) gebuchte Zeit
const _h2 = h => Math.round((h || 0) * 100) / 100;
function designLink(oi) {
  if (oi.design_item_id) {
    const i = get('SELECT id, item_number, name, item_type, project_id FROM items WHERE id=?', [oi.design_item_id]);
    return i && { type: 'item', id: i.id, number: i.item_number, name: i.name, item_type: i.item_type,
      project_id: i.project_id, hours: _h2(calcDevHours(i.id)) };
  }
  if (oi.design_project_id) {
    const p = get('SELECT id, number, name, color FROM projects WHERE id=?', [oi.design_project_id]);
    return p && { type: 'project', id: p.id, number: p.number, name: p.name, color: p.color, hours: _h2(projectHours(p.id)) };
  }
  return null;
}
const PROJECT_COLS = `p.number AS project_number, p.name AS project_name, p.color AS project_color`;

// Herstellkosten pro Stück einer Position, aufgeschlüsselt (kalkulation.js)
function manufacturingCost(c) {
  const per = v => c.qty > 0 ? v / c.qty : v;
  return { material: per(c.material), machine: per(c.machine), scrap: per(c.scrap), work: per(c.work), setup: per(c.setup),
    std_parts: per(c.std_parts), external: per(c.external), total: c.per_piece ?? c.total, source: c.source };
}
// Kosten, Erlös und Marge aller Positionen (intern, nie auf einem Beleg).
// Erlös netto nach Positions- und Auftragsrabatt; Konstruktion zählt mit.
function calcSummary(o) {
  const orderDisc = 1 - (o.discount_pct || 0) / 100;
  const minPct = calcParams().min_margin_pct;
  let cost = 0, revenue = 0, missing = 0, below = 0;
  for (const li of o.items) {
    const net = (li.quantity || 0) * (li.unit_price || 0) * (1 - (li.discount_pct || 0) / 100) * orderDisc;
    revenue += li.kind === 'design' && !li.billable ? 0 : net;
    const c = li.kind === 'design' ? li.cost_total : li.manufacturing_cost ? li.manufacturing_cost.total * (li.quantity || 0) : null;
    if (c == null) { if (li.kind !== 'design') missing++; continue; }
    cost += c;
    if (li.kind === 'design' && !li.billable) continue;   // nicht verrechnet: kostet, bringt nichts
    if (net > 0 ? (net - c) / net * 100 < minPct : c > 0) below++;
  }
  const margin = revenue - cost;
  return { cost: roundMoney(cost), revenue: roundMoney(revenue), margin: roundMoney(margin),
    margin_pct: revenue > 0 ? Math.round(margin / revenue * 1000) / 10 : null,
    min_margin_pct: minPct, below_min: below, missing, locked: calcLocked(o) };
}

// ==============================================================
// ORDERS
// ==============================================================
router.get('/api/orders', (req, res) => {
  const orders = all(`SELECT o.*,COALESCE(c.name,o.customer_name_free) as customer_name, ${PROJECT_COLS}
    FROM orders o LEFT JOIN customers c ON o.customer_id=c.id ${PROJECT_JOIN} ORDER BY o.number DESC`);
  // Die Liste braucht nur Anzahl und Summe der Positionen — die Positionen
  // selbst liefert GET /api/orders/:id (sonst wächst die Liste mit jeder Position)
  const sums = {};
  for (const r of all(`SELECT order_id, COUNT(*) AS n,
      SUM(quantity * COALESCE(unit_price,0) * (1 - COALESCE(discount_pct,0) / 100.0)) AS sub,
      SUM(CASE WHEN kind='design' AND done_at IS NULL THEN 1 ELSE 0 END) AS design_open,
      SUM(CASE WHEN COALESCE(kind,'')<>'design' AND COALESCE(skip_production,0)=0 THEN 1 ELSE 0 END) AS prod_items
      FROM order_items GROUP BY order_id`)) sums[r.order_id] = r;
  // Für „Als Nächstes“: Stand der Produktionsaufträge und was dort noch fehlt
  const prod = {}, missing = {};
  for (const d of all('SELECT order_id, status, from_stock FROM deliveries WHERE order_id IS NOT NULL ORDER BY id'))
    (prod[d.order_id] ??= []).push({ status: d.status, from_stock: d.from_stock ? 1 : 0 });
  for (const r of all(`SELECT oi.order_id, COUNT(*) AS n FROM order_items oi
      WHERE COALESCE(oi.skip_production,0)=0 AND COALESCE(oi.kind,'')<>'design'
        AND EXISTS (SELECT 1 FROM deliveries d WHERE d.order_id=oi.order_id)
        AND NOT EXISTS (${_IN_PRODUCTION})
      GROUP BY oi.order_id`)) missing[r.order_id] = r.n;
  orders.forEach(o => {
    const s = sums[o.id];
    o.item_count = s?.n || 0;
    o.computed_total = orderInvoiceAmounts(o.id)?.total ?? 0;   // wie auf der Rechnung
    o.design_open = s?.design_open || 0;
    o.prod_items = s?.prod_items || 0;
    o.deliveries = prod[o.id] || [];
    o.missing_prod = missing[o.id] || 0;
  });
  res.json(orders);
});

// Ansprechpartner: eine Person aus Einstellungen → Benutzer. Fehlt sie im Body,
// gilt bei neuen Aufträgen die angemeldete Person, beim Ändern bleibt es, wie es war.
function contactIdOf(v, fallback) {
  if (v === undefined) return { id: fallback ?? null };
  if (v === null || v === '' || v === 0 || v === '0') return { id: null };
  const u = get('SELECT id FROM users WHERE id=?', [+v]);
  return u ? { id: u.id } : { error: 'Person nicht gefunden' };
}
// Für die Belege: der Ansprechpartner des Auftrags, sonst wer gerade druckt.
// Leere Angaben (Funktion, E-Mail, Telefon) bleiben weg.
function orderContact(o, req) {
  const id = o.contact_user_id || req.plmUser?.id;
  const u = id && get('SELECT name, job_title, email, phone FROM users WHERE id=?', [id]);
  return u ? { name: u.name, job_title: u.job_title || null, email: u.email || null, phone: u.phone || null } : null;
}

router.post('/api/orders', (req, res) => {
  const { customer_id, customer_name_free, title, notes, order_date, delivery_date, tax_rate, discount_pct, payment_terms, include_tax, estimated_hours, include_hours, status, valid_until } = req.body;
  if (!title) return res.status(400).json({ error: 'Bezeichnung fehlt' });
  const proj = projectIdOf(req.body.project_id);
  if (proj.error) return res.status(400).json({ error: proj.error });
  const contact = contactIdOf(req.body.contact_user_id, req.plmUser?.id);
  if (contact.error) return res.status(400).json({ error: contact.error });
  const number = nextOrderNumber();
  const id = runGetId('INSERT INTO orders (number,customer_id,customer_name_free,title,notes,order_date,delivery_date,valid_until,tax_rate,discount_pct,payment_terms,include_tax,estimated_hours,include_hours,status,project_id,contact_user_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    [number, customer_id||null, customer_name_free||null, title, notes||'', order_date||null, delivery_date||null, valid_until||null, tax_rate??19, discount_pct??0, payment_terms||'', include_tax?1:0, parseFloat(estimated_hours)||0, include_hours?1:0, status||'DRAFT', proj.id, contact.id]);
  log('order', id, status === 'QUOTE' ? 'Angebot erstellt' : 'Erstellt', `${number} – ${title}`);
  res.json(get('SELECT * FROM orders WHERE id=?', [id]));
});

router.get('/api/orders/:id', (req, res) => {
  const o = get(`SELECT o.*,c.name as customer_name,c.email as customer_email,
    c.street as customer_street,c.postal_code as customer_postal_code,
    c.city as customer_city,c.country as customer_country,c.number as customer_number, ${PROJECT_COLS},
    u.name as contact_name
    FROM orders o LEFT JOIN customers c ON o.customer_id=c.id ${PROJECT_JOIN} LEFT JOIN users u ON u.id=o.contact_user_id WHERE o.id=?`, [req.params.id]);
  if (!o) return res.status(404).json({ error: 'Nicht gefunden' });
  o.items = all('SELECT oi.*,i.item_number,i.item_type,i.default_price,i.weight_g FROM order_items oi LEFT JOIN items i ON oi.item_id=i.id WHERE oi.order_id=? ORDER BY COALESCE(oi.position,oi.id),oi.id', [o.id]);
  o.items.forEach(li => {
    if (li.kind === 'design') {
      li.design_link = designLink(li);
      li.cost_total = roundMoney(designCost(li, o));
      return;
    }
    const c = orderItemCost(li, o);
    li.manufacturing_cost = c.total > 0 ? manufacturingCost(c) : null;
    const cur = currentCalc(li.id);
    li.calc_info = cur && { created_at: cur.created_at, suggested_price: cur.suggested_price, locked: calcLocked(o), over: cur.over };
  });
  o.calc_summary = calcSummary(o);
  // Fertigungslose zum Auftrag — damit der Fertigung-Tab ohne zweiten Request
  // auskommt und man nicht in die Produktionsliste wechseln muss.
  o.deliveries = all(`SELECT d.*, (SELECT COUNT(*) FROM delivery_items di WHERE di.delivery_id=d.id) as item_count
    FROM deliveries d WHERE d.order_id=? ORDER BY d.id`, [o.id]);
  // Beträge wie auf der Rechnung: Aufschlüsselung für den Tab Positionen, Total für die Zahlung
  o.amounts = orderAmounts(o.id);
  o.invoice_total = o.amounts?.total ?? null;
  o.missing_in_production = o.deliveries.length ? orderItemsMissingInProduction(o.id) : [];
  o.quantity_mismatch = o.deliveries.length ? orderQuantityMismatch(o.id) : [];
  // Ab „Bestätigt“: Teile, die noch nicht freigegeben sind — vor der Produktion freigeben
  o.unreleased = o.status === 'CONFIRMED' ? unreleasedOfOrder(o.id) : [];
  o.changelog = erpLog(req, 'order', o.id);
  res.json(o);
});

router.put('/api/orders/:id', (req, res) => {
  const { customer_id, customer_name_free, title, status, notes, order_date, delivery_date, tax_rate, discount_pct, payment_terms, include_tax, estimated_hours, include_hours, valid_until } = req.body;
  const before = get('SELECT * FROM orders WHERE id=?', [req.params.id]);
  // Ohne project_id im Body bleibt das Projekt, wie es war
  const proj = req.body.project_id === undefined ? { id: before?.project_id ?? null } : projectIdOf(req.body.project_id);
  if (proj.error) return res.status(400).json({ error: proj.error });
  const contact = contactIdOf(req.body.contact_user_id, before?.contact_user_id);
  if (contact.error) return res.status(400).json({ error: contact.error });
  run(`UPDATE orders SET customer_id=?,customer_name_free=?,title=?,status=?,notes=?,order_date=?,delivery_date=?,
    valid_until=?,tax_rate=?,discount_pct=?,payment_terms=?,include_tax=?,estimated_hours=?,include_hours=?,project_id=?,contact_user_id=?,updated_at=datetime('now') WHERE id=?`,
    [customer_id||null, customer_name_free||null, title, status, notes, order_date, delivery_date,
     valid_until||null, tax_rate??19, discount_pct??0, payment_terms||'', include_tax?1:0, parseFloat(estimated_hours)||0, include_hours?1:0, proj.id, contact.id, req.params.id]);
  const after = get('SELECT * FROM orders WHERE id=?', [req.params.id]);
  if (before) logChanges('order', before.id, before, after, ORDER_HIST);
  if (after) syncDiscountFromOrder(after.id);
  // Liefertermin geändert: Produktionsaufträge, die noch den alten (oder keinen)
  // haben und nicht geliefert sind, ziehen nach — eigene Termine bleiben
  if (before && after && (before.delivery_date || null) !== (after.delivery_date || null)) {
    for (const d of all(`SELECT * FROM deliveries WHERE order_id=? AND status!='DELIVERED'
        AND (delivery_date IS NULL OR delivery_date='' OR delivery_date=?)`, [after.id, before.delivery_date || ''])) {
      run(`UPDATE deliveries SET delivery_date=?, updated_at=datetime('now') WHERE id=?`, [after.delivery_date || null, d.id]);
      logChanges('delivery', d.id, d, get('SELECT * FROM deliveries WHERE id=?', [d.id]), [['delivery_date', 'Lieferdatum', 'date']], 'Geändert (aus Auftrag)');
    }
  }
  // Über „Bearbeiten“ auf Geliefert gesetzt: die Produktionsaufträge folgen wie beim Status
  if (before && after && before.status !== 'DELIVERED' && after.status === 'DELIVERED') after.deliveries_delivered = deliverOrderDeliveries(after.id);
  res.json(after);
});

function logStatus(type, id, labels, from, to, details = '') {
  if (!from || from === to) return;
  log(type, id, 'Status → ' + (labels[to] || to), ['von ' + (labels[from] || from), details].filter(Boolean).join(' · '));
}

// Auftragspositionen, die in keinem Produktionsauftrag des Auftrags stehen —
// z. B. nach dem Anlegen der Produktion hinzugefügt. Ältere Produktions-
// positionen ohne Verknüpfung zählen über Item und Beschreibung (wie beim Preis-Sync).
// Steht die Auftragsposition oi in einem Produktionsauftrag des Auftrags?
// (verknüpft oder, bei alten Daten, gleiches Teil und gleiche Bezeichnung)
const _IN_PRODUCTION = `SELECT 1 FROM delivery_items di JOIN deliveries d ON d.id=di.delivery_id
      WHERE d.order_id=oi.order_id AND (di.order_item_id=oi.id
        OR (di.order_item_id IS NULL AND COALESCE(di.item_id,-1)=COALESCE(oi.item_id,-1) AND di.description=oi.description))`;
function orderItemsMissingInProduction(orderId) {
  return all(`SELECT oi.id, oi.description, oi.quantity, oi.unit FROM order_items oi
    WHERE oi.order_id=? AND COALESCE(oi.skip_production,0)=0 AND COALESCE(oi.kind,'')<>'design' AND NOT EXISTS (${_IN_PRODUCTION})
    ORDER BY COALESCE(oi.position,oi.id), oi.id`, [orderId]);
}

// Produktionspositionen eines Auftrags ohne Verknüpfung (direkt in der
// Produktion erfasst) einer Auftragsposition zuordnen, die selbst noch keine
// verknüpfte Produktionsposition hat: gleiches Teil, ohne Teil gleiche
// Bezeichnung. Je Auftragsposition höchstens eine. Map: Produktions- → Auftragsposition
function matchOrphanProduction(orderId) {
  const orphans = all(`SELECT di.id, di.item_id, di.description FROM delivery_items di JOIN deliveries d ON d.id=di.delivery_id
    WHERE d.order_id=? AND (di.order_item_id IS NULL OR di.order_item_id NOT IN (SELECT id FROM order_items WHERE order_id=?))
    ORDER BY di.id`, [orderId, orderId]);
  const map = new Map();
  if (!orphans.length) return map;
  const open = all(`SELECT oi.id, oi.item_id, oi.description FROM order_items oi
    WHERE oi.order_id=? AND COALESCE(oi.kind,'')<>'design' AND COALESCE(oi.skip_production,0)=0
      AND NOT EXISTS (SELECT 1 FROM delivery_items x WHERE x.order_item_id=oi.id)
    ORDER BY COALESCE(oi.position,oi.id), oi.id`, [orderId]);
  const norm = v => String(v || '').trim().toLowerCase();
  for (const oi of open) {
    const k = orphans.findIndex(di => oi.item_id ? di.item_id === oi.item_id
      : !di.item_id && norm(di.description) === norm(oi.description));
    if (k < 0) continue;
    map.set(orphans[k].id, oi.id);
    orphans.splice(k, 1);
  }
  return map;
}
// … und die Zuordnung speichern; gibt die Zahl der verknüpften zurück
function linkOrphanProduction(orderId) {
  const map = matchOrphanProduction(orderId);
  for (const [diId, oiId] of map) run('UPDATE delivery_items SET order_item_id=? WHERE id=?', [oiId, diId]);
  return map.size;
}
// Fehlende Positionen nachtragen: erst vorhandene Produktionspositionen
// verknüpfen, den Rest in den jüngsten offenen Produktionsauftrag — gibt es
// keinen, legt das Frontend einen neuen an (to-delivery mit den übrigen)
router.post('/api/orders/:id/link-production', (req, res) => {
  if (!get('SELECT 1 AS y FROM orders WHERE id=?', [req.params.id])) return res.status(404).json({ error: 'Nicht gefunden' });
  const linked = tx(() => linkOrphanProduction(+req.params.id));
  if (linked) log('order', +req.params.id, 'Produktion verknüpft', `${linked} Position${linked === 1 ? '' : 'en'}`);
  saveDb();
  const open = get(`SELECT id, number FROM deliveries WHERE order_id=? AND status<>'DELIVERED' AND COALESCE(from_stock,0)=0
    ORDER BY id DESC LIMIT 1`, [req.params.id]);
  res.json({ linked, missing: orderItemsMissingInProduction(+req.params.id).map(m => m.id), open_delivery: open || null });
});

// „Nicht in die Produktion“: der Hinweis auf fehlende Positionen lässt sie in Ruhe
router.post('/api/orders/:id/skip-production', (req, res) => {
  const ids = (Array.isArray(req.body?.order_item_ids) ? req.body.order_item_ids : []).map(Number).filter(Boolean);
  for (const id of ids) run('UPDATE order_items SET skip_production=1 WHERE id=? AND order_id=?', [id, req.params.id]);
  res.json({ skipped: ids.length });
});

// Produktion eines Auftrags weiterschalten: alle noch nicht so weit
// gekommenen (und nicht gelieferten) Produktionsaufträge auf den Status
const _PROD_RANK = { DRAFT: 0, PRODUCTION: 1, READY: 2, DELIVERED: 3 };
router.post('/api/orders/:id/production-status', (req, res) => {
  const { status } = req.body || {};
  if (!['PRODUCTION', 'READY'].includes(status)) return res.status(400).json({ error: 'Ungültiger Status' });
  const o = get('SELECT number FROM orders WHERE id=?', [req.params.id]);
  if (!o) return res.status(404).json({ error: 'Nicht gefunden' });
  const list = all('SELECT id, number, status FROM deliveries WHERE order_id=? ORDER BY id', [req.params.id])
    .filter(d => (_PROD_RANK[d.status] ?? 0) < _PROD_RANK[status]);
  for (const d of list) setDeliveryStatus(d.id, status, `mit Auftrag ${o.number}`);
  res.json({ changed: list.map(({ id, number }) => ({ id, number })) });
});

// Auftrag geliefert: seine Produktionsaufträge, die noch nicht geliefert sind,
// werden es mit — Revisionen fixiert, Lieferdatum gesetzt. Liefert die betroffenen.
function deliverOrderDeliveries(orderId) {
  const o = get('SELECT number FROM orders WHERE id=?', [orderId]);
  const list = all("SELECT id, number FROM deliveries WHERE order_id=? AND status!='DELIVERED' ORDER BY id", [orderId]);
  for (const d of list) setDeliveryStatus(d.id, 'DELIVERED', `automatisch mit Auftrag ${o?.number || ''}`.trim());
  return list;
}
router.put('/api/orders/:id/status', (req, res) => {
  const { status } = req.body;
  const prev = get('SELECT status, delivery_date FROM orders WHERE id=?', [req.params.id]);
  logStatus('order', req.params.id, ORDER_ST_LABEL, prev?.status, status);
  const delivered = status === 'DELIVERED' && prev?.status !== 'DELIVERED' ? deliverOrderDeliveries(req.params.id) : [];
  if (status === 'DELIVERED') {
    if (!prev?.delivery_date) {
      run(`UPDATE orders SET status=?,delivery_date=date('now'),updated_at=datetime('now') WHERE id=?`, [status, req.params.id]);
      return res.json({ success: true, delivery_date: new Date().toISOString().slice(0, 10), deliveries_delivered: delivered });
    }
  }
  run(`UPDATE orders SET status=?,updated_at=datetime('now') WHERE id=?`, [status, req.params.id]);
  // Fakturiert: Rechnungsdatum heute, fällig nach den Zahlungsbedingungen —
  // nur, was noch nicht gesetzt ist (ein zweites Fakturieren ändert nichts)
  if (status === 'INVOICED') {
    const o = get('SELECT * FROM orders WHERE id=?', [req.params.id]);
    if (o) {
      const inv = o.invoice_date || _today();
      run('UPDATE orders SET invoice_date=?, due_date=? WHERE id=?', [inv, o.due_date || _addDays(inv, paymentDays(o.payment_terms)), o.id]);
    }
  }
  res.json({ success: true, deliveries_delivered: delivered });
});

// Gelöschte Belege: Nummer und Titel in die Details, der Datensatz ist danach weg
// Produktionsaufträge bleiben: Sie halten fest, was an wen geliefert wurde
// (Rückverfolgung). Sie verlieren nur die Verknüpfung zum Auftrag.
router.delete('/api/orders/:id', (req, res) => {
  const o = get('SELECT * FROM orders WHERE id=?', [req.params.id]);
  if (!o) return res.status(404).json({ error: 'Nicht gefunden' });
  log('order', o.id, 'Gelöscht', _histDoc(o));
  const kept = all('SELECT id FROM deliveries WHERE order_id=?', [o.id]);
  tx(() => {
    keepTimeOfOrder(o.id);
    run('UPDATE delivery_items SET order_item_id=NULL WHERE order_item_id IN (SELECT id FROM order_items WHERE order_id=?)', [o.id]);
    run("UPDATE deliveries SET order_id=NULL, updated_at=datetime('now') WHERE order_id=?", [o.id]);
    deleteCalcs('order_id=?', [o.id]);
    run('DELETE FROM order_items WHERE order_id=?', [o.id]);
    run('DELETE FROM orders WHERE id=?', [o.id]);
  });
  for (const d of kept) log('delivery', d.id, 'Geändert', `Auftrag ${_histDoc(o)} gelöscht — bleibt ohne Auftrag`);
  res.json({ success: true, deliveries_kept: kept.length });
});

router.post('/api/orders/:id/items', (req, res) => {
  const f = orderItemFields(req.body, req.body.kind);
  if (f.kind === 'design' && !String(f.description || '').trim()) return res.status(400).json({ error: 'Titel fehlt' });
  const linkErr = designLinkError(f);
  if (linkErr) return res.status(400).json({ error: linkErr });
  if (rejectPhantom(res, f.item_id)) return;
  const id = runGetId(`INSERT INTO order_items (order_id,${ITEM_COLS.join(',')}) VALUES (?${',?'.repeat(ITEM_COLS.length)})`,
    [req.params.id, ...ITEM_COLS.map(c => f[c])]);
  if (f.kind === 'design') run('UPDATE order_items SET planned_hours=quantity WHERE id=?', [id]);   // Soll = offeriert
  else recordCalc(id, req.body.calc, req.plmUser?.id);
  const row = get('SELECT * FROM order_items WHERE id=?', [id]);
  log('order', row.order_id, 'Position hinzugefügt', `${_histPos(row)} · ${_histNum(row.quantity)} ${row.unit} à ${HIST_FMT.money(row.unit_price || 0)}`);
  res.json(row);
});

// ── Preis-Sync Auftrag ↔ Produktion ───────────────────────────
// Positionen sind über delivery_items.order_item_id verknüpft. Produktions-
// positionen aus der Zeit vor dieser Spalte werden über Auftrag + Artikel +
// Beschreibung gematcht und dabei dauerhaft nachverknüpft.
function linkedDeliveryItemIds(oi) {
  const direct = all('SELECT id FROM delivery_items WHERE order_item_id=?', [oi.id]).map(r => r.id);
  const legacy = all(`SELECT di.id FROM delivery_items di
    JOIN deliveries d ON di.delivery_id=d.id
    WHERE d.order_id=? AND di.order_item_id IS NULL
      AND COALESCE(di.item_id,-1)=COALESCE(?,-1) AND di.description=?`,
    [oi.order_id, oi.item_id ?? null, oi.description]).map(r => r.id);
  legacy.forEach(id => run('UPDATE delivery_items SET order_item_id=? WHERE id=?', [oi.id, id]));
  return direct.concat(legacy);
}

// Preis, Rabatt und Material der Auftragsposition in die Produktionspositionen.
// prevMaterialId: Material der Auftragsposition vor der Änderung — übergibt nur,
// wer die Auftragsposition ändert (undefined = Material dort nicht angefasst).
function syncPriceFromOrderItem(orderItemId, prevMaterialId) {
  const oi = get('SELECT * FROM order_items WHERE id=?', [orderItemId]);
  if (!oi) return 0;
  const ids = linkedDeliveryItemIds(oi);
  const newMat = oi.raw_material_id || null;
  const matChanged = prevMaterialId !== undefined && (prevMaterialId || null) !== newMat;
  for (const id of ids) {
    const before = get('SELECT * FROM delivery_items WHERE id=?', [id]);
    run('UPDATE delivery_items SET unit_price=?, discount_pct=? WHERE id=?', [oi.unit_price ?? 0, oi.discount_pct || 0, id]);
    // Material folgt dem Auftrag: im Auftrag geändert, oder die Produktion hat noch
    // keins. Abgebucht oder geliefert steht es fest (Rückverfolgung). Die Lot-Nr.
    // gehört zum alten Material und fällt beim Wechsel weg.
    const d = get('SELECT material_consumed, status FROM deliveries WHERE id=?', [before.delivery_id]);
    const fixed = !d || d.material_consumed || d.status === 'DELIVERED';
    if (!fixed && (before.raw_material_id || null) !== newMat && (matChanged || (newMat && !before.raw_material_id)))
      run('UPDATE delivery_items SET raw_material_id=?, lot_number=NULL WHERE id=?', [newMat, id]);
    const after = get('SELECT * FROM delivery_items WHERE id=?', [id]);
    logChanges('delivery', before.delivery_id, before, after,
      [['discount_pct', 'Rabatt', 'pct'], ['raw_material_id', 'Material', 'material'], ['lot_number', 'Lot-Nr.']],
      'Position geändert', _histPos(before) + ' (aus Auftrag): ');
  }
  return ids.length;
}
// ── Mengen-Sync Auftrag → Produktion ──────────────────────────
// Die verknüpften Produktionspositionen einer Auftragsposition mit dem, was
// ihre Menge festhält: geliefert, Material abgebucht oder aus dem Lager — dann
// bleibt sie, wie sie ist (Rückverfolgung, Lagerbuchung).
function _linkedPositions(oi) {
  const ids = linkedDeliveryItemIds(oi);
  if (!ids.length) return [];
  return all(`SELECT di.id, di.quantity, di.description, di.delivery_id, d.number, d.status,
      COALESCE(d.material_consumed,0) AS consumed, COALESCE(d.from_stock,0) AS from_stock
    FROM delivery_items di JOIN deliveries d ON d.id=di.delivery_id
    WHERE di.id IN (${ids.map(() => '?').join(',')}) ORDER BY di.id`, ids)
    .map(p => ({ ...p, blocked: p.from_stock ? 'from_stock' : p.status === 'DELIVERED' ? 'delivered' : p.consumed ? 'consumed' : null }));
}
// diff Stück in die Produktion: auf die neuste offene Position. Gibt zurück,
// was geändert wurde bzw. warum nicht.
function _applyQtyDiff(oi, diff) {
  if (!diff) return { synced: [], blocked: [] };
  const pos = _linkedPositions(oi);
  const open = pos.filter(p => !p.blocked);
  const target = open[open.length - 1];
  const to = target ? Math.round(((parseFloat(target.quantity) || 0) + diff) * 1e6) / 1e6 : null;
  if (!target || !(to > 0)) {
    const reason = target ? 'too_small' : (pos[pos.length - 1]?.blocked || 'none');
    return { synced: [], blocked: pos.length ? [{ number: (target || pos[pos.length - 1]).number, reason }] : [] };
  }
  run('UPDATE delivery_items SET quantity=? WHERE id=?', [to, target.id]);
  log('delivery', target.delivery_id, 'Position geändert', `${_histPos(target)} (aus Auftrag): Menge ${_histNum(target.quantity)} → ${_histNum(to)}`);
  return { synced: [{ number: target.number, from: target.quantity, to }], blocked: [] };
}
// Menge im Auftrag geändert: die Differenz mitnehmen — eine bewusst andere
// Menge in der Produktion (z. B. Reserve) bleibt so erhalten.
function syncQuantityFromOrderItem(orderItemId, prevQty) {
  const oi = get('SELECT * FROM order_items WHERE id=?', [orderItemId]);
  if (!oi || oi.kind === 'design' || prevQty == null) return { synced: [], blocked: [] };
  return _applyQtyDiff(oi, (parseFloat(oi.quantity) || 0) - (parseFloat(prevQty) || 0));
}
// Auftragspositionen, deren Menge in der Produktion (Summe der verknüpften
// Positionen) nicht der im Auftrag entspricht. Fehlende Positionen zählen nicht
// — die meldet orderItemsMissingInProduction.
function orderQuantityMismatch(orderId) {
  const out = [];
  for (const oi of all(`SELECT * FROM order_items WHERE order_id=? AND COALESCE(skip_production,0)=0 AND COALESCE(kind,'')<>'design'
      ORDER BY COALESCE(position,id), id`, [orderId])) {
    const pos = _linkedPositions(oi);
    if (!pos.length) continue;
    const inProd = Math.round(pos.reduce((s, p) => s + (parseFloat(p.quantity) || 0), 0) * 1e6) / 1e6;
    if (Math.abs(inProd - (parseFloat(oi.quantity) || 0)) < 1e-9) continue;
    const open = pos.filter(p => !p.blocked);
    const last = open[open.length - 1];
    const canSync = !!last && (parseFloat(last.quantity) || 0) + (oi.quantity - inProd) > 0;
    out.push({ id: oi.id, description: oi.description, unit: oi.unit, quantity: oi.quantity, in_production: inProd,
      can_sync: canSync, target: canSync ? last.number : null, blocked: canSync ? null : (last ? 'too_small' : pos[pos.length - 1].blocked) });
  }
  return out;
}
// „Menge übernehmen“: die Produktion auf die Menge des Auftrags bringen
router.post('/api/orders/:id/sync-quantities', (req, res) => {
  const ids = (Array.isArray(req.body?.order_item_ids) ? req.body.order_item_ids : []).map(Number).filter(Boolean);
  const result = { synced: [], blocked: [] };
  for (const m of orderQuantityMismatch(req.params.id).filter(m => !ids.length || ids.includes(m.id))) {
    const oi = get('SELECT * FROM order_items WHERE id=?', [m.id]);
    const r = _applyQtyDiff(oi, (parseFloat(oi.quantity) || 0) - m.in_production);
    result.synced.push(...r.synced); result.blocked.push(...r.blocked);
  }
  res.json(result);
});

// Rabatt des ganzen Auftrags in seine Produktionsaufträge
function syncDiscountFromOrder(orderId) {
  const o = get('SELECT discount_pct FROM orders WHERE id=?', [orderId]);
  if (!o) return;
  for (const d of all('SELECT * FROM deliveries WHERE order_id=?', [orderId])) {
    if ((d.discount_pct || 0) === (o.discount_pct || 0)) continue;
    run('UPDATE deliveries SET discount_pct=? WHERE id=?', [o.discount_pct || 0, d.id]);
    logChanges('delivery', d.id, d, get('SELECT * FROM deliveries WHERE id=?', [d.id]), [['discount_pct', 'Rabatt', 'pct']], 'Geändert (aus Auftrag)');
  }
}
// Preis einer Produktionsposition nach Rabatt (Position, dann ganzer Auftrag)
function deliveryNetPrice(unitPrice, itemPct, deliveryPct) {
  if (unitPrice == null) return null;
  return unitPrice * (1 - (itemPct || 0) / 100) * (1 - (deliveryPct || 0) / 100);
}

router.put('/api/order-items/:id', (req, res) => {
  const before = get('SELECT * FROM order_items WHERE id=?', [req.params.id]);
  if (!before) return res.status(404).json({ error: 'Nicht gefunden' });
  // Die Art bleibt, wie die Position angelegt wurde
  const f = orderItemFields(req.body, before.kind);
  if (f.kind === 'design' && !String(f.description || '').trim()) return res.status(400).json({ error: 'Titel fehlt' });
  // Ohne Angabe bleibt die Verknüpfung, wie sie war
  if (f.kind === 'design' && req.body.design_item_id === undefined && req.body.design_project_id === undefined)
    Object.assign(f, { design_item_id: before.design_item_id, design_project_id: before.design_project_id });
  const linkErr = designLinkError(f);
  if (linkErr) return res.status(400).json({ error: linkErr });
  if (rejectPhantom(res, f.item_id)) return;
  run(`UPDATE order_items SET ${ITEM_COLS.map(c => c + '=?').join(',')} WHERE id=?`, [...ITEM_COLS.map(c => f[c]), req.params.id]);
  // Bis das Ist übernommen ist, sind die Stunden der Position das Soll
  if (f.kind === 'design' && !before.actual_taken_at) run('UPDATE order_items SET planned_hours=quantity WHERE id=?', [req.params.id]);
  if (f.kind !== 'design') recordCalc(+req.params.id, req.body.calc, req.plmUser?.id);
  const priceSynced = syncPriceFromOrderItem(req.params.id, before.raw_material_id);
  const qtySync = syncQuantityFromOrderItem(req.params.id, before.quantity);
  const row = get('SELECT * FROM order_items WHERE id=?', [req.params.id]);
  if (before && row) logChanges('order', row.order_id, before, row, ORDER_ITEM_HIST, 'Position geändert', _histPos(before) + ': ');
  if (row) { row.price_synced = priceSynced; row.qty_synced = qtySync.synced; row.qty_blocked = qtySync.blocked; }
  res.json(row);
});

// Konstruktionsposition abhaken (done: true) oder wieder öffnen
router.put('/api/order-items/:id/done', (req, res) => {
  const oi = get('SELECT * FROM order_items WHERE id=?', [req.params.id]);
  if (!oi) return res.status(404).json({ error: 'Nicht gefunden' });
  if (oi.kind !== 'design') return res.status(400).json({ error: 'Nur Konstruktionspositionen lassen sich abhaken' });
  const done = !!req.body?.done;
  if (done === !!oi.done_at) return res.json(oi);
  run(`UPDATE order_items SET done_at=${done ? "datetime('now')" : 'NULL'} WHERE id=?`, [oi.id]);
  log('order', oi.order_id, done ? 'Konstruktion erledigt' : 'Konstruktion wieder offen', _histPos(oi));
  res.json(get('SELECT * FROM order_items WHERE id=?', [oi.id]));
});

// Konstruktionsplanung: alle offenen Konstruktionspositionen laufender Aufträge
// und Angebote mit Soll, Ist und Rest; dazu die Stunden pro Woche für Konstruktion
router.get('/api/design-plan', (req, res) => {
  const items = all(`SELECT oi.id, oi.order_id, oi.description, oi.quantity, oi.planned_hours, oi.billable,
      oi.design_item_id, oi.design_project_id, oi.actual_taken_at,
      o.number AS order_number, o.title AS order_title, o.status, o.delivery_date, o.valid_until, o.order_date,
      COALESCE(c.name, o.customer_name_free) AS customer_name, ${PROJECT_COLS}
    FROM order_items oi JOIN orders o ON o.id=oi.order_id LEFT JOIN customers c ON c.id=o.customer_id ${PROJECT_JOIN}
    WHERE oi.kind='design' AND oi.done_at IS NULL AND o.status IN ('QUOTE','DRAFT','CONFIRMED','DELIVERED','INVOICED')
    ORDER BY o.delivery_date IS NULL, o.delivery_date, o.number, COALESCE(oi.position,oi.id), oi.id`);
  for (const r of items) {
    r.design_link = designLink(r);
    r.planned = _h2(r.planned_hours ?? r.quantity);
    r.actual = r.design_link?.hours ?? 0;
    r.remaining = Math.max(0, _h2(r.planned - r.actual));   // ohne Verknüpfung: das ganze Soll
  }
  res.json({ hours_per_week: parseFloat(getSetting('design_hours_per_week', '')) || null, items });
});

// Soll/Ist: die Stunden der Konstruktionsposition auf das gebuchte Ist setzen
// (use: 'actual') oder zurück auf das offerierte Soll (use: 'planned')
router.put('/api/order-items/:id/hours', (req, res) => {
  const oi = get('SELECT * FROM order_items WHERE id=?', [req.params.id]);
  if (!oi) return res.status(404).json({ error: 'Nicht gefunden' });
  if (oi.kind !== 'design') return res.status(400).json({ error: 'Nur bei Konstruktionspositionen' });
  if (req.body?.use === 'planned') {
    if (oi.planned_hours == null) return res.status(400).json({ error: 'Kein Soll hinterlegt' });
    run('UPDATE order_items SET quantity=planned_hours, actual_taken_at=NULL WHERE id=?', [oi.id]);
  } else {
    const link = designLink(oi);
    if (!link) return res.status(400).json({ error: 'Erst ein Item oder Projekt verknüpfen, an dem die Zeit gebucht wird' });
    if (!(link.hours > 0)) return res.status(400).json({ error: 'Dort ist noch keine Zeit gebucht' });
    run(`UPDATE order_items SET planned_hours=COALESCE(planned_hours, quantity), quantity=?, actual_taken_at=datetime('now') WHERE id=?`,
      [link.hours, oi.id]);
  }
  const row = get('SELECT * FROM order_items WHERE id=?', [oi.id]);
  logChanges('order', oi.order_id, oi, row, [['quantity', 'Stunden', 'num']],
    req.body?.use === 'planned' ? 'Konstruktion zurück auf Soll' : 'Konstruktion: Ist übernommen', _histPos(oi) + ': ');
  res.json(row);
});

router.delete('/api/order-items/:id', (req, res) => {
  const oi = get('SELECT * FROM order_items WHERE id=?', [req.params.id]);
  if (oi) log('order', oi.order_id, 'Position entfernt', `${_histPos(oi)} · ${_histNum(oi.quantity)} ${unitLabel(oi.unit)}`);
  deleteCalcs('id=?', [req.params.id]);
  run('DELETE FROM order_items WHERE id=?', [req.params.id]);
  res.json({ success: true });
});

router.put('/api/order-items/:id/move', (req, res) => {
  const { direction } = req.body;
  const item = get('SELECT * FROM order_items WHERE id=?', [req.params.id]);
  if (!item) return res.status(404).json({ error: 'Nicht gefunden' });
  const siblings = all('SELECT id FROM order_items WHERE order_id=? ORDER BY COALESCE(position,id),id', [item.order_id]);
  siblings.forEach((s, i) => run('UPDATE order_items SET position=? WHERE id=?', [i+1, s.id]));
  const idx = siblings.findIndex(s => s.id === item.id);
  if (direction === 'up' && idx > 0) {
    run('UPDATE order_items SET position=? WHERE id=?', [idx, item.id]);
    run('UPDATE order_items SET position=? WHERE id=?', [idx+1, siblings[idx-1].id]);
  } else if (direction === 'down' && idx < siblings.length-1) {
    run('UPDATE order_items SET position=? WHERE id=?', [idx+2, item.id]);
    run('UPDATE order_items SET position=? WHERE id=?', [idx+1, siblings[idx+1].id]);
  }
  saveDb(); res.json({ success: true });
});

// Beträge eines Auftrags wie auf der Rechnung: Positionen mit Rabatten,
// Arbeitszeit (geschätzt und verrechenbar erfasst), MwSt. — total = Gesamtbetrag,
// net = ohne MwSt. (Umsatz). Die einzige Stelle, die das rechnet: Liste, Detail,
// Kunde, Projekt, Dashboard, Kennzahlen, Zahlungen und Belege lesen hier.
// withTime: erfasste Zeit mitrechnen — sonst erst ab Bestätigung (im Angebot nicht).
const CUSTOMER_COLS = `COALESCE(c.name, o.customer_name_free) AS customer_name, c.email AS customer_email,
  c.street AS customer_street, c.postal_code AS customer_postal_code, c.city AS customer_city,
  c.country AS customer_country, c.number AS customer_number`;
function orderInvoiceAmounts(orderId, { withTime } = {}) {
  const o = get(`SELECT o.*, ${CUSTOMER_COLS} FROM orders o LEFT JOIN customers c ON c.id=o.customer_id WHERE o.id=?`, [orderId]);
  if (!o) return null;
  o.positions = all(`SELECT oi.*, i.item_number, i.item_type FROM order_items oi LEFT JOIN items i ON i.id=oi.item_id
    WHERE oi.order_id=? AND ${ON_DOCS} ORDER BY COALESCE(oi.position,oi.id), oi.id`, [o.id]);
  computeTotals(o);
  const rate = stdHourlyRate() || 0;
  const work = [];
  if (rate > 0 && o.include_hours && o.estimated_hours > 0)
    work.push({ kind: 'estimated', label: docText('Arbeitszeit'), hours: +o.estimated_hours, rate, total: o.estimated_hours * rate });
  // Erfasste Zeit zum Standard-Stundensatz (siehe billableTimeOfOrder)
  if (withTime ?? o.status !== 'QUOTE') {
    for (const t of billableTimeOfOrder(o.id)) if (t.rate > 0)
      work.push({ kind: 'time', label: t.description || docText('Arbeitszeit'), date: t.date || null,
        hours: +t.hours || 0, rate: t.rate, total: (+t.hours || 0) * t.rate });
  }
  // Der Rabatt des Auftrags gilt für alles, auch für die Arbeitszeit
  const workTotal = work.reduce((s, w) => s + w.total, 0);
  const workDiscount = workTotal * (o.discount_pct || 0) / 100;
  const workNet = workTotal - workDiscount;
  const workTax = o.include_tax ? workNet * (o.tax_rate || 0) / 100 : 0;
  return { o, work, workTotal, workDiscount, workTax, net: o.net + workNet, total: o.total + workNet + workTax };
}
// Für Ansicht und Beleg: dieselben Beträge, zusammengefasst (Rabatt und MwSt. über alles)
function amountsView(a) {
  const { o } = a;
  return {
    positions: o.subtotal, work: a.work, work_total: a.workTotal, subtotal: o.subtotal + a.workTotal,
    discount_pct: o.discount_pct || 0, discount: o.discount_amount + a.workDiscount, net: a.net,
    include_tax: !!o.include_tax, tax_rate: o.tax_rate || 0, tax: o.tax_amount + a.workTax, total: a.total,
  };
}
function orderAmounts(orderId) {
  const a = orderInvoiceAmounts(orderId);
  return a && amountsView(a);
}

// -- NACHKALKULATION -------------------------------------------
// Was der Auftrag gebracht hat: Erlös netto (ohne MwSt., nach Rabatten) gegen
// die Kosten — geplant (Kalkulation der Positionen) und effektiv (Produktion,
// Konstruktionszeit, am Auftrag gebuchte Zeit). Wo noch nichts effektiv erfasst
// ist, zählt der Plan; source sagt, woher eine Zahl stammt.
const _r2 = v => v == null ? null : Math.round(v * 100) / 100;
function orderPostCalc(orderId) {
  const amounts = orderInvoiceAmounts(orderId);
  if (!amounts) return null;
  const { o } = amounts;
  const stdRate = stdHourlyRate() || 0;
  const orderDisc = 1 - (o.discount_pct || 0) / 100;
  const lineNet = oi => oi.quantity * oi.unit_price * (1 - (oi.discount_pct || 0) / 100) * orderDisc;
  const items = all(`SELECT oi.*, i.item_number FROM order_items oi LEFT JOIN items i ON i.id=oi.item_id
    WHERE oi.order_id=? ORDER BY COALESCE(oi.position,oi.id), oi.id`, [o.id]);

  const lines = [], design = [];
  let workInProduction = 0;
  // Direkt in der Produktion erfasste Positionen, die zu einer Auftragsposition passen
  const orphanOf = new Map();
  for (const [diId, oiId] of matchOrphanProduction(o.id)) orphanOf.set(oiId, [...(orphanOf.get(oiId) || []), diId]);
  const matched = new Set([...orphanOf.values()].flat());
  for (const oi of items) {
    if (oi.kind === 'design') {
      // Konstruktion: Soll = offerierte Stunden, Ist = am verknüpften Item/Projekt gebucht
      const planH = oi.planned_hours ?? oi.quantity ?? 0;
      let actualH = null, actualCost = null, unpriced = 0;
      if (oi.design_item_id) {
        actualH = calcDevHours(oi.design_item_id);
        const c = calcDevCost(oi.design_item_id);
        actualCost = c.cost ?? 0; unpriced = c.unpriced_hours;
      } else if (oi.design_project_id) {
        const rows = projectTimeByUser(oi.design_project_id);
        actualH = rows.reduce((s, r) => s + (r.hours || 0), 0);
        actualCost = rows.reduce((s, r) => s + (r.cost || 0), 0);
        unpriced = rows.reduce((s, r) => s + (r.unpriced_hours || 0), 0);
      }
      // Ohne verknüpfte Zeit zählt wie überall der Plan (Soll × Satz des Benutzers)
      const plan = designCost(oi, o);
      design.push({ id: oi.id, description: oi.description, billable: !!oi.billable,
        revenue: _r2(oi.billable ? lineNet(oi) : 0),
        plan_h: _r2(planH), plan: _r2(plan),
        actual_h: _r2(actualH), actual: _r2(actualH != null ? actualCost : plan), unpriced_h: _r2(unpriced),
        source: actualH != null ? 'actual' : plan != null ? 'plan' : 'none' });
      continue;
    }
    // Plan: die festgehaltene Kalkulation, sonst live (gleicher Rechenweg)
    const mc = orderItemCost(oi, o);
    const plan = mc.total > 0 ? mc.total : null;
    const extraIds = orphanOf.get(oi.id) || [];
    const prod = all(`SELECT di.*, d.number AS delivery_number, d.status AS delivery_status
      FROM delivery_items di JOIN deliveries d ON d.id=di.delivery_id
      WHERE di.order_item_id=? OR di.id IN (${extraIds.map(Number).join(',') || 'NULL'}) ORDER BY di.id`, [oi.id]);
    let actual = null, source = plan != null ? 'plan' : 'none', produced = 0;
    if (prod.length) {
      const costs = prod.map(di => ({ di, c: positionCost(di) }));
      actual = costs.reduce((s, x) => s + x.c.total, 0);
      produced = costs.reduce((s, x) => s + x.c.qty, 0);
      workInProduction += costs.reduce((s, x) => s + (x.di.actual_work_h || 0), 0);
      const nActual = costs.filter(x => x.c.actual).length;
      source = nActual === costs.length ? 'actual' : nActual ? 'partial' : 'production';
      // Weder Plan noch Produktion kennen Kosten: nichts zu zeigen
      if (!(actual > 0) && plan == null) { actual = null; source = 'none'; }
    }
    lines.push({ id: oi.id, description: oi.description, item_number: oi.item_number || null,
      quantity: oi.quantity, unit: oi.unit, produced: _r2(produced),
      revenue: _r2(lineNet(oi)), plan: _r2(plan), actual: _r2(actual ?? plan), source,
      deliveries: [...new Set(prod.map(di => di.delivery_number))] });
  }

  // Produktionspositionen des Auftrags ohne eigene Auftragsposition (z. B. eine
  // zusätzliche Farbe): kosten, bringen aber keinen eigenen Erlös
  for (const di of all(`SELECT di.*, d.number AS delivery_number FROM delivery_items di JOIN deliveries d ON d.id=di.delivery_id
      WHERE d.order_id=? AND (di.order_item_id IS NULL OR di.order_item_id NOT IN (SELECT id FROM order_items WHERE order_id=?))
      ORDER BY di.id`, [o.id, o.id])) {
    if (matched.has(di.id)) continue;
    const c = positionCost(di);
    if (!(c.total > 0)) continue;
    workInProduction += di.actual_work_h || 0;
    lines.push({ id: null, extra: true, description: di.description, item_number: null, quantity: di.quantity, unit: di.unit,
      produced: _r2(c.qty), revenue: 0, plan: null, actual: _r2(c.total), source: c.actual ? 'actual' : 'production',
      deliveries: [di.delivery_number] });
  }

  // Zeit direkt am Auftrag (alle Einträge, verrechenbar oder nicht) zum Satz der Person
  const rate = teRateSql();
  const t = get(`SELECT COALESCE(SUM(te.hours),0) AS hours,
      SUM(CASE WHEN ${rate} IS NOT NULL THEN te.hours * ${rate} END) AS cost,
      COALESCE(SUM(CASE WHEN ${rate} IS NULL THEN te.hours ELSE 0 END),0) AS unpriced
    FROM time_entries te LEFT JOIN users u ON u.id=te.user_id
    WHERE te.order_id=? AND te.deleted_at IS NULL`, [o.id]);
  const estH = +o.estimated_hours || 0;
  const labor = laborRate(o.contact_user_id).value;
  const time = { plan_h: _r2(estH), plan: estH > 0 && labor > 0 ? _r2(estH * labor) : null,
    actual_h: _r2(t.hours), actual: _r2(t.cost || 0), unpriced_h: _r2(t.unpriced) };

  const sum = (arr, k) => arr.reduce((s, x) => s + (x[k] || 0), 0);
  const revenue = (o.net || 0) + (amounts.workTotal - amounts.workDiscount);
  const planCost = sum(lines, 'plan') + sum(design, 'plan') + (time.plan || 0);
  const actualCost = sum(lines, 'actual') + sum(design, 'actual') + (time.actual || 0);
  const pct = (m, rev) => rev > 0 ? _r2(m / rev * 100) : null;
  return {
    status: o.status,
    final: o.status === 'DELIVERED' || o.status === 'INVOICED',
    revenue: _r2(revenue), revenue_work: _r2(amounts.workTotal - amounts.workDiscount),
    lines, design, time,
    plan_cost: _r2(planCost), actual_cost: _r2(actualCost),
    plan_margin: _r2(revenue - planCost), plan_margin_pct: pct(revenue - planCost, revenue),
    margin: _r2(revenue - actualCost), margin_pct: pct(revenue - actualCost, revenue),
    // Arbeit in der Produktion erfasst UND Zeit am Auftrag gebucht: Hinweis, nicht doppelt zu erfassen
    double_work: workInProduction > 0 && t.hours > 0,
    no_rate: !(stdRate > 0),
  };
}
router.get('/api/orders/:id/post-calc', (req, res) => {
  const r = orderPostCalc(+req.params.id);
  if (!r) return res.status(404).json({ error: 'Nicht gefunden' });
  res.json(r);
});

// -- SHARED HELPERS --------------------------------------------
function attachSubItems(positions) {
  positions.forEach(p => {
    if (p.item_id && p.item_type === 'asm') {
      const rev = getActiveRevision(p.item_id);
      // Virtuelle Baugruppen aufgelöst: auf dem Beleg stehen die echten Teile
      if (rev) p.sub_items = flatBom(rev.id).map(({ quantity, unit, item_number, name, item_type }) => ({ quantity, unit, item_number, name, item_type }));
    }
  });
}

function computeTotals(doc) {
  for (const p of doc.positions) p.line_total = p.quantity * p.unit_price * (1 - (p.discount_pct||0)/100);
  doc.subtotal = doc.positions.reduce((s, p) => s + p.line_total, 0);
  doc.discount_amount = doc.subtotal * (doc.discount_pct||0) / 100;
  doc.net = doc.subtotal - doc.discount_amount;
  doc.tax_amount = doc.include_tax ? doc.net * (doc.tax_rate||0) / 100 : 0;
  doc.total = doc.net + doc.tax_amount;
}

// -- ORDER → DELIVERY ------------------------------------------
router.post('/api/orders/:id/to-delivery', (req, res) => {
  const o = get('SELECT * FROM orders WHERE id=?', [req.params.id]);
  if (!o) return res.status(404).json({ error: 'Nicht gefunden' });
  // order_item_ids: nur diese Positionen (z. B. die in der Produktion fehlenden)
  const only = Array.isArray(req.body?.order_item_ids) ? new Set(req.body.order_item_ids.map(Number)) : null;
  // Was schon aus dem Lager kam, wird nicht produziert
  const fromStock = new Set(all(`SELECT di.order_item_id AS id FROM delivery_items di JOIN deliveries d ON d.id=di.delivery_id
    WHERE d.order_id=? AND COALESCE(d.from_stock,0)=1 AND di.order_item_id IS NOT NULL`, [o.id]).map(r => r.id));
  // Konstruktionspositionen bleiben im Büro, in die Werkstatt geht nur, was gefertigt wird
  const oItems = all("SELECT * FROM order_items WHERE order_id=? AND COALESCE(kind,'')<>'design' ORDER BY COALESCE(position,id), id", [o.id])
    .filter(oi => (!only || only.has(oi.id)) && !fromStock.has(oi.id));
  if (!oItems.length && fromStock.size) return res.status(400).json({ error: 'Alle Positionen kommen aus dem Lager — es gibt nichts zu produzieren' });
  const delivId = tx(() => {
    const number = nextDeliveryNumber();
    const id = runGetId(
      `INSERT INTO deliveries (number,title,order_id,customer_id,customer_name_free,status,delivery_date,notes,discount_pct)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [number, o.title, o.id, o.customer_id||null, o.customer_name_free||null,
       'DRAFT', o.delivery_date||null, o.notes||'', o.discount_pct||0]
    );
    oItems.forEach((oi, idx) => {
      run(`INSERT INTO delivery_items (delivery_id,item_id,description,quantity,unit,unit_price,notes,position,order_item_id,discount_pct,raw_material_id)
           VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        [id, oi.item_id||null, oi.description, oi.quantity, normUnit(oi.unit),
         oi.unit_price||null, oi.notes||'', idx + 1, oi.id, oi.discount_pct||0, oi.raw_material_id||null]);
    });
    // Wer einen Produktionsauftrag erzeugt, hat den Auftrag faktisch bestaetigt.
    // Den Status dafuer von Hand nachzuziehen ist eine Fehlerquelle.
    log('order', o.id, 'Produktionsauftrag erzeugt', number);
    log('delivery', id, 'Erstellt', `${number} – ${o.title} · aus Auftrag ${o.number}`);
    if (o.status === 'DRAFT') {
      run("UPDATE orders SET status='CONFIRMED',updated_at=datetime('now') WHERE id=?", [o.id]);
      log('order', o.id, 'Bestätigt', 'automatisch beim Erzeugen von ' + number);
    }

    if (req.body.include_time) {
      const billable = billableTimeOfOrder(o.id);
      const basePos = oItems.length + 1;
      billable.forEach((te, idx) => {
        const desc = ['Arbeitszeit', te.date, te.description].filter(Boolean).join(' – ');
        run(`INSERT INTO delivery_items (delivery_id,description,quantity,unit,unit_price,notes,position)
             VALUES (?,?,?,?,?,?,?)`,
          [id, desc, te.hours, 'h', te.rate || null, '', basePos + idx]);
      });
    }
    return id;
  });
  res.json(get('SELECT * FROM deliveries WHERE id=?', [delivId]));
});

// Aus dem Lager statt produziert: Die Position kommt in einen Produktionsauftrag,
// der schon „hergestellt“ ist (einer pro Auftrag, weitere Positionen kommen dazu).
// Lieferschein, Liefern und Rückverfolgung laufen wie sonst; Material gilt als
// abgebucht — verbraucht wurde es, als die Teile ins Lager kamen.
router.post('/api/orders/:id/from-stock', (req, res) => {
  const o = get('SELECT * FROM orders WHERE id=?', [req.params.id]);
  if (!o) return res.status(404).json({ error: 'Nicht gefunden' });
  const oi = get("SELECT * FROM order_items WHERE id=? AND order_id=? AND COALESCE(kind,'')<>'design'", [+req.body?.order_item_id || 0, o.id]);
  if (!oi) return res.status(400).json({ error: 'Position nicht gefunden' });
  if (get(`SELECT 1 AS y FROM delivery_items di JOIN deliveries d ON d.id=di.delivery_id WHERE d.order_id=? AND di.order_item_id=?`, [o.id, oi.id]))
    return res.status(400).json({ error: 'Die Position steht schon in einem Produktionsauftrag' });
  const inv = req.body?.inventory_id ? get('SELECT * FROM inventory_items WHERE id=?', [+req.body.inventory_id]) : null;
  const delivId = tx(() => {
    let d = get("SELECT * FROM deliveries WHERE order_id=? AND COALESCE(from_stock,0)=1 AND status='READY' ORDER BY id LIMIT 1", [o.id]);
    if (!d) {
      const number = nextDeliveryNumber();
      const id = runGetId(
        `INSERT INTO deliveries (number,title,order_id,customer_id,customer_name_free,status,delivery_date,manufacture_date,notes,discount_pct,from_stock,material_consumed)
         VALUES (?,?,?,?,?,'READY',?,date('now','localtime'),?,?,1,1)`,
        [number, o.title, o.id, o.customer_id||null, o.customer_name_free||null, o.delivery_date||null, 'Aus Lager', o.discount_pct||0]);
      log('delivery', id, 'Erstellt', `${number} – ${o.title} · aus Lager, ohne Produktion (Auftrag ${o.number})`);
      d = get('SELECT * FROM deliveries WHERE id=?', [id]);
    }
    const pos = (get('SELECT MAX(position) AS m FROM delivery_items WHERE delivery_id=?', [d.id])?.m || 0) + 1;
    run(`INSERT INTO delivery_items (delivery_id,item_id,description,quantity,unit,unit_price,notes,position,order_item_id,discount_pct,raw_material_id,lot_number)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [d.id, oi.item_id||null, oi.description, oi.quantity, normUnit(oi.unit), oi.unit_price||null, oi.notes||'', pos, oi.id,
       oi.discount_pct||0, inv?.raw_material_id || oi.raw_material_id || null, inv?.lot_number || null]);
    log('order', o.id, 'Aus Lager, ohne Produktion', `${oi.description} → ${d.number}`);
    if (o.status === 'DRAFT') {
      run("UPDATE orders SET status='CONFIRMED',updated_at=datetime('now') WHERE id=?", [o.id]);
      log('order', o.id, 'Bestätigt', 'automatisch beim Abbuchen aus dem Lager');
    }
    return d.id;
  });
  res.json(get('SELECT * FROM deliveries WHERE id=?', [delivId]));
});

// -- BELEGDATEN ------------------------------------------------
// Angebot, Auftrag (zur Bestätigung) und Rechnung aus einer Quelle: Kopf mit
// Kunde, Positionen mit Unterteilen und die Beträge wie orderInvoiceAmounts —
// das PDF rechnet nichts selbst. Der Auftrag zur Bestätigung zeigt keine
// erfasste Zeit, die kommt erst auf die Rechnung.
function orderDocData(orderId, req, kind) {
  const a = orderInvoiceAmounts(orderId, kind === 'invoice' ? {} : { withTime: false });
  if (!a) return null;
  const d = a.o;
  attachSubItems(d.positions);
  d.amounts = amountsView(a);
  d.contact = orderContact(d, req);
  if (kind === 'quote') d.quote_date = d.order_date;
  return d;
}
// /invoice-data für Rechnung und (?doc=order) Auftrag, /order-quote-data fürs Angebot
router.get('/api/orders/:id/invoice-data', (req, res) => {
  const d = orderDocData(+req.params.id, req, req.query.doc === 'order' ? 'order' : 'invoice');
  if (!d) return res.status(404).json({ error: 'Nicht gefunden' });
  res.json(d);
});
router.get('/api/orders/:id/order-quote-data', (req, res) => {
  const d = orderDocData(+req.params.id, req, 'quote');
  if (!d) return res.status(404).json({ error: 'Nicht gefunden' });
  res.json(d);
});

// ==============================================================
// CLONE ORDER
// ==============================================================
router.post('/api/orders/:id/clone', (req, res) => {
  const o = get('SELECT * FROM orders WHERE id=?', [req.params.id]);
  if (!o) return res.status(404).json({ error: 'Nicht gefunden' });
  const number = nextOrderNumber();
  // Ansprechpartner der Kopie: wer sie anlegt, sonst der der Vorlage
  const newId = runGetId('INSERT INTO orders (number,customer_id,customer_name_free,title,notes,order_date,tax_rate,discount_pct,payment_terms,include_tax,project_id,contact_user_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    [number, o.customer_id||null, o.customer_name_free||null, o.title, o.notes||'',
     new Date().toISOString().slice(0,10), o.tax_rate??0, o.discount_pct||0, o.payment_terms||'', o.include_tax||0, o.project_id||null,
     req.plmUser?.id ?? o.contact_user_id ?? null]);
  all('SELECT * FROM order_items WHERE order_id=?', [o.id]).forEach((oi, idx) => {
    // Konstruktion: ohne Verknüpfung (neuer Auftrag, neue Zeit), Soll = Stunden der Vorlage
    run('INSERT INTO order_items (order_id,item_id,description,quantity,unit,unit_price,discount_pct,notes,position,kind,brief,billable,planned_hours) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [newId, oi.item_id||null, oi.description, oi.quantity, normUnit(oi.unit), oi.unit_price||0, oi.discount_pct||0, oi.notes||'', idx+1,
       oi.kind||null, oi.brief||null, oi.billable ?? 1, oi.kind === 'design' ? oi.quantity : null]);
  });
  log('order', newId, 'Erstellt', `${number} – ${o.title} · Kopie von ${o.number}`);
  saveDb();
  res.json(get('SELECT * FROM orders WHERE id=?', [newId]));
});
