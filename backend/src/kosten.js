// Kosten: Entwicklungszeit, Fertigungskosten, Gewicht und die Übersicht
// Gewinn.

const express = require('express');
const router = express.Router();

module.exports = {
  router, calcDevHours, keepTimeOfItem, keepTimeOfOrder, keepTimeOfProject, rejectPhantom, flatBom, rateForUser,
  teRateSql, billableTimeOfOrder, billableOrderRate, projectHours, calcDevCost, devTimeByUser, projectTimeByUser, calcItemCost, getEffectiveWeight, revEffectiveWeight,
  bomWeight, calcLineItemCost,
};

const { run, get, all, getSetting } = require('./datenbank');
const { getLatestRevision, getActiveRevision } = require('./revisionsstand');

// Recursively sum dev hours (time_entries) for an item and all its BOM children via CTE.
// UNION (nicht UNION ALL): dedupliziert die Baumzeilen und beendet die Rekursion
// auch bei einem Stuecklisten-Zyklus. Am Ergebnis aendert das nichts, weil das
// abschliessende IN ohnehin nur die Menge der item_id auswertet.
// Das Item und alle Teile seiner Stückliste (jeweils die neueste Revision)
const DEV_TREE_SQL = `WITH RECURSIVE tree(item_id) AS (
    SELECT ?
    UNION
    SELECT b.child_item_id
    FROM bom b
    JOIN tree t ON b.parent_rev_id = (
      SELECT id FROM revisions WHERE item_id = t.item_id ORDER BY rowid DESC LIMIT 1
    )
  )`;
function calcDevHours(itemId) {
  const row = get(`${DEV_TREE_SQL}
    SELECT COALESCE(SUM(te.hours), 0) as total
    FROM time_entries te
    WHERE te.item_id IN (SELECT item_id FROM tree)
  `, [itemId]);
  return row?.total || 0;
}
// Arbeitszeit am Projekt samt allen seinen Teilen
function projectHours(projectId) {
  return get(`SELECT COALESCE(SUM(hours),0) AS h FROM time_entries WHERE deleted_at IS NULL
    AND (project_id=? OR item_id IN (SELECT id FROM items WHERE project_id=?))`, [projectId, projectId]).h;
}
// Vor dem Löschen: Zeiten behalten, mit Nummer und Name von Teil/Projekt bzw. Auftrag
function keepTimeOfItem(itemId) {
  const i = get(`SELECT i.item_number, i.name, i.project_id, p.number AS pn, p.name AS pname
    FROM items i LEFT JOIN projects p ON p.id = i.project_id WHERE i.id=?`, [itemId]);
  if (!i) return;
  run(`UPDATE time_entries SET deleted_at=datetime('now'), deleted_label=?, deleted_project_id=?, deleted_project_label=?,
      deleted_item_id=item_id, item_id=NULL
    WHERE item_id=? AND deleted_at IS NULL`,
    [`${i.item_number} – ${i.name}`, i.project_id, i.pn ? `${i.pn} · ${i.pname}` : null, itemId]);
}
function keepTimeOfOrder(orderId) {
  const o = get('SELECT number, title FROM orders WHERE id=?', [orderId]);
  if (!o) return;
  run(`UPDATE time_entries SET deleted_at=datetime('now'), deleted_label=?, deleted_order_id=order_id, order_id=NULL
    WHERE order_id=? AND deleted_at IS NULL`,
    [`${o.number} – ${o.title}`, orderId]);
}
function keepTimeOfProject(projectId) {
  const p = get('SELECT number, name FROM projects WHERE id=?', [projectId]);
  if (!p) return;
  const label = `${p.number} · ${p.name}`;
  run(`UPDATE time_entries SET deleted_at=datetime('now'), deleted_label=?, deleted_project_id=?, deleted_project_label=?
    WHERE project_id=? AND deleted_at IS NULL`, [label, projectId, label, projectId]);
}
// Virtuelle Baugruppen gibt es nicht als Auftrags-, Produktions- oder Lagerposition.
// Liefert true, wenn die Anfrage deshalb abgewiesen wurde.
function rejectPhantom(res, itemId) {
  if (!itemId || !get('SELECT 1 as y FROM items WHERE id=? AND phantom=1', [itemId])) return false;
  res.status(400).json({ error: 'Virtuelle Baugruppen werden nicht gefertigt oder geliefert — bitte die Teile darin wählen.' });
  return true;
}
// Stückliste einer Revision, virtuelle Baugruppen aufgelöst: an ihrer Stelle
// stehen ihre Teile, die Mengen multipliziert. Gleiche Teile werden zusammengezählt.
function flatBom(revId, cols = 'i.item_number, i.name, i.item_type', mult = 1, trail = [], out = new Map()) {
  if (trail.length > 30) return [...out.values()];
  for (const b of all(`SELECT b.child_item_id, b.child_rev_id, b.quantity, b.unit, b.position, i.phantom, ${cols}
      FROM bom b JOIN items i ON i.id=b.child_item_id WHERE b.parent_rev_id=? ORDER BY b.position, b.id`, [revId])) {
    const qty = (parseFloat(b.quantity) || 1) * mult;
    if (b.phantom) {
      if (trail.includes(b.child_item_id)) continue;   // Zyklus
      const rev = (b.child_rev_id && get('SELECT id FROM revisions WHERE id=?', [b.child_rev_id])) || getActiveRevision(b.child_item_id);
      if (rev) flatBom(rev.id, cols, qty, trail.concat(b.child_item_id), out);
      continue;
    }
    const key = b.child_item_id + '|' + (b.unit || '');
    if (out.has(key)) out.get(key).quantity += qty;
    else { const { phantom, child_rev_id, ...row } = b; out.set(key, { ...row, quantity: qty }); }
  }
  return [...out.values()];
}
// Satz, der für eine neue Zeit dieser Person gilt: ihr eigener, sonst der Standard
function rateForUser(userId) {
  const own = userId ? get('SELECT hourly_rate FROM users WHERE id=?', [userId])?.hourly_rate : null;
  if (own > 0) return own;
  const std = parseFloat(getSetting('hourly_rate', '0')) || 0;
  return std > 0 ? std : null;
}
// Satz eines Zeiteintrags (te, u = users): der beim Erfassen festgehaltene.
// Gab es damals keinen, gilt der heutige der Person bzw. der Standard.
function teRateSql() {
  const std = parseFloat(getSetting('hourly_rate', '0')) || 0;
  return `COALESCE(NULLIF(te.hourly_rate, 0), NULLIF(u.hourly_rate, 0), NULLIF(${Number(std) || 0}, 0))`;
}
// Verrechenbare Zeit eines Auftrags, zum Standard-Stundensatz (Kundensatz).
// Der Satz der Person ist intern (Kosten) und kommt nicht auf die Belege.
// rate null = kein Standard-Stundensatz, der Eintrag kommt nicht auf die Belege.
function billableOrderRate() {
  const std = parseFloat(getSetting('hourly_rate', '0')) || 0;
  return std > 0 ? std : null;
}
function billableTimeOfOrder(orderId) {
  const rate = billableOrderRate();
  return all(`SELECT * FROM time_entries WHERE order_id=? AND billable=1 AND deleted_at IS NULL ORDER BY date, id`, [orderId])
    .map(t => ({ ...t, rate }));
}
// Entwicklungskosten des Items samt Stückliste. cost null = keine Stunde hat einen Satz.
// unpriced_hours: Stunden ganz ohne Satz.
function calcDevCost(itemId) {
  const rate = teRateSql();
  const row = get(`${DEV_TREE_SQL}
    SELECT SUM(CASE WHEN ${rate} IS NOT NULL THEN te.hours * ${rate} END) AS cost,
      COALESCE(SUM(CASE WHEN ${rate} IS NULL THEN te.hours ELSE 0 END), 0) AS unpriced
    FROM time_entries te
    LEFT JOIN users u ON u.id = te.user_id
    WHERE te.item_id IN (SELECT item_id FROM tree)
  `, [itemId]);
  return { cost: row?.cost ?? null, unpriced_hours: row?.unpriced || 0 };
}
// Wer wie lange am Item (samt Stückliste) gearbeitet hat — für die Übersicht unter Zeiten
function devTimeByUser(itemId) {
  const rate = teRateSql();
  return all(`${DEV_TREE_SQL}
    SELECT te.user_id, u.name AS user_name, u.color AS user_color, u.job_title AS user_job_title,
      SUM(te.hours) AS hours,
      SUM(CASE WHEN te.item_id = ? THEN te.hours ELSE 0 END) AS own_hours,
      SUM(CASE WHEN ${rate} IS NOT NULL THEN te.hours * ${rate} END) AS cost,
      COALESCE(SUM(CASE WHEN ${rate} IS NULL THEN te.hours ELSE 0 END), 0) AS unpriced_hours
    FROM time_entries te
    LEFT JOIN users u ON u.id = te.user_id
    WHERE te.item_id IN (SELECT item_id FROM tree)
    GROUP BY te.user_id
    ORDER BY hours DESC`, [itemId, itemId]);
}
// Zeit am Projekt nach Person: direkt am Projekt (own_hours) und an allen
// seinen Teilen — wie bei der Baugruppe samt Stückliste
function projectTimeByUser(projectId) {
  const rate = teRateSql();
  return all(`SELECT te.user_id, u.name AS user_name, u.color AS user_color, u.job_title AS user_job_title,
      SUM(te.hours) AS hours,
      SUM(CASE WHEN te.project_id = ? THEN te.hours ELSE 0 END) AS own_hours,
      SUM(CASE WHEN ${rate} IS NOT NULL THEN te.hours * ${rate} END) AS cost,
      COALESCE(SUM(CASE WHEN ${rate} IS NULL THEN te.hours ELSE 0 END), 0) AS unpriced_hours
    FROM time_entries te
    LEFT JOIN users u ON u.id = te.user_id
    WHERE te.deleted_at IS NULL AND (te.project_id = ? OR te.item_id IN (SELECT id FROM items WHERE project_id = ?))
    GROUP BY te.user_id
    ORDER BY hours DESC`, [projectId, projectId, projectId]);
}
function calcManufacturingCost(revisionId) {
  if (!revisionId) return null;
  const ps = get('SELECT * FROM print_settings WHERE revision_id=?', [revisionId]);
  if (!ps) return null;
  const filament = (ps.filament_weight_total > 0 && ps.filament_price_kg > 0)
    ? (ps.filament_weight_total / 1000) * ps.filament_price_kg : 0;
  const machine = (ps.print_duration > 0 && ps.printer_cost_hr > 0)
    ? ps.print_duration * ps.printer_cost_hr : 0;
  if (filament === 0 && machine === 0) return null;
  return { filament, machine, total: filament + machine };
}

function calcItemCost(itemId, _visited) {
  const visited = _visited || new Set();
  if (visited.has(itemId)) return null;
  visited.add(itemId);
  const rev = getLatestRevision(itemId);
  if (!rev) return null;
  // Direct print_settings take priority (parts)
  const direct = calcManufacturingCost(rev.id);
  if (direct) return { ...direct, from_bom: false };
  // For assemblies: sum BOM children recursively
  const bom = all('SELECT child_item_id, quantity FROM bom WHERE parent_rev_id=?', [rev.id]);
  if (!bom.length) return null;
  let filament = 0, machine = 0, hasAny = false;
  for (const b of bom) {
    const c = calcItemCost(b.child_item_id, new Set(visited));
    if (!c) continue;
    filament += c.filament * b.quantity;
    machine  += c.machine  * b.quantity;
    hasAny = true;
  }
  if (!hasAny) return null;
  return { filament, machine, total: filament + machine, from_bom: true };
}

// Returns effective weight for an item: direct weight_g if set, else sum of BOM children (recursive)
function getEffectiveWeight(itemId, _visited) {
  const visited = _visited || new Set();
  if (visited.has(itemId)) return null;
  visited.add(itemId);
  const item = get('SELECT weight_g, item_type FROM items WHERE id=?', [itemId]);
  if (!item) return null;
  if (item.weight_g > 0) return item.weight_g;
  // Teil mit 0 g (Gewicht in der Baugruppe): zählt als bekannt, nicht als fehlend
  if (item.item_type !== 'asm') return item.weight_g === 0 ? 0 : null;
  const rev = getLatestRevision(itemId);
  return rev ? bomWeight(rev.id, visited).total_g : null;
}

// Gewicht einer bestimmten Revision: ihr eigenes, sonst (Baugruppe) die
// Summe ihrer Stückliste.
function revEffectiveWeight(rev, visited) {
  if (!rev) return null;
  if (rev.weight_g > 0) return rev.weight_g;
  if (get('SELECT item_type FROM items WHERE id=?', [rev.item_id])?.item_type !== 'asm') return rev.weight_g === 0 ? 0 : null;
  return bomWeight(rev.id, new Set([...(visited || []), rev.item_id])).total_g;
}

// Gewicht einer Stückliste: Teile (eigenes Gewicht oder ihre BOM-Summe) und
// Normteile, jeweils mal Menge. Positionen ohne Gewicht zählen nicht mit —
// missing sagt, wie viele das sind. total_g ist null, wenn keine eins hat.
function bomWeight(revId, visited) {
  const childW = b => {
    if (!b.child_rev_id) return getEffectiveWeight(b.child_item_id, new Set(visited));
    // Fixierte Position: Gewicht genau dieser Revision
    if (visited?.has(b.child_item_id)) return null;
    return revEffectiveWeight(get('SELECT * FROM revisions WHERE id=?', [b.child_rev_id]), visited);
  };
  const rows = [
    ...all('SELECT child_item_id, child_rev_id, quantity FROM bom WHERE parent_rev_id=?', [revId])
      .map(b => ({ w: childW(b), qty: b.quantity })),
    ...all('SELECT sp.weight_g, bs.quantity FROM bom_std_parts bs JOIN standard_parts sp ON sp.id=bs.std_part_id WHERE bs.parent_rev_id=?', [revId])
      .map(b => ({ w: b.weight_g > 0 ? b.weight_g : null, qty: b.quantity })),
  ];
  const known = rows.filter(r => r.w != null);
  return {
    total_g: known.length ? known.reduce((s, r) => s + r.w * r.qty, 0) : null,
    missing: rows.length - known.length,
  };
}

// Herstellkosten pro Stück einer Auftragsposition. Die Rüstzeit zählt einmal für
// die ganze Position und wird auf die Stückzahl verteilt: je grösser die Serie,
// desto weniger Rüsten pro Stück.
function calcLineItemCost(oi) {
  let material = 0, machine = 0, work = 0, setup = 0;
  if (oi.raw_material_id && oi.item_id) {
    const rm      = get('SELECT weight_g FROM raw_materials WHERE id=?', [oi.raw_material_id]);
    const itemW   = getEffectiveWeight(oi.item_id);
    const mov     = get(`SELECT unit_price FROM raw_material_movements
      WHERE raw_material_id=? AND type='in' AND unit_price IS NOT NULL
      ORDER BY created_at DESC LIMIT 1`, [oi.raw_material_id]);
    if (rm?.weight_g > 0 && itemW > 0 && mov?.unit_price != null) {
      material = (mov.unit_price / rm.weight_g) * itemW;
    }
  }
  if (oi.printer_name && oi.estimated_print_hours > 0) {
    const printer = get('SELECT cost_per_hour FROM printers WHERE name=?', [oi.printer_name]);
    if (printer?.cost_per_hour > 0) machine = oi.estimated_print_hours * printer.cost_per_hour;
  }
  if (oi.estimated_hours > 0) {
    const rate = parseFloat(getSetting('hourly_rate', '0')) || 0;
    if (rate > 0) work = oi.estimated_hours * rate;
  }
  if (oi.setup_hours > 0) {
    const rate = parseFloat(getSetting('hourly_rate', '0')) || 0;
    const qty = parseFloat(oi.quantity) > 0 ? parseFloat(oi.quantity) : 1;
    if (rate > 0) setup = oi.setup_hours * rate / qty;
  }
  const total = material + machine + work + setup;
  return total > 0 ? { material, machine, work, setup, total } : null;
}

router.get('/api/profit-overview', (req, res) => {
  const items = all(`SELECT i.id, i.project_id, i.item_number, i.name, i.item_type, i.default_price,
    i.weight_g, i.classification, i.planned_qty,
    p.id as project_db_id, p.name as project_name, p.number as project_number
    FROM items i JOIN projects p ON i.project_id=p.id
    WHERE i.item_type IN ('prt','asm')
    ORDER BY p.number, i.item_number`);

  // Revenue, qty and weighted-avg unit_price per item from non-cancelled orders
  const revenueStats = all(`
    SELECT oi.item_id,
      SUM(oi.quantity) as total_qty,
      SUM(oi.quantity * COALESCE(oi.unit_price, 0)) as total_revenue,
      SUM(oi.quantity * COALESCE(oi.unit_price, 0)) / NULLIF(SUM(oi.quantity), 0) as avg_unit_price
    FROM order_items oi
    JOIN orders o ON oi.order_id = o.id
    WHERE o.status NOT IN ('CANCELLED') AND oi.item_id IS NOT NULL AND oi.unit_price IS NOT NULL
    GROUP BY oi.item_id`);
  const revenueById = {};
  revenueStats.forEach(s => { revenueById[s.item_id] = s; });

  // Calculated cost per item: weighted average of calcLineItemCost across all non-cancelled order_items
  const allOrderItems = all(`
    SELECT oi.item_id, oi.quantity, oi.raw_material_id, oi.estimated_hours, oi.setup_hours,
           oi.printer_name, oi.estimated_print_hours
    FROM order_items oi
    JOIN orders o ON oi.order_id = o.id
    WHERE o.status NOT IN ('CANCELLED') AND oi.item_id IS NOT NULL`);

  const costSumById = {};  // { item_id: { weightedCostSum, totalQty } }
  allOrderItems.forEach(oi => {
    const c = calcLineItemCost(oi);
    if (!c) return;
    if (!costSumById[oi.item_id]) costSumById[oi.item_id] = { weightedSum: 0, qty: 0 };
    costSumById[oi.item_id].weightedSum += c.total * oi.quantity;
    costSumById[oi.item_id].qty         += oi.quantity;
  });

  // Effektive Herstellkosten aus der Produktion: Positionen mit mindestens einem
  // erfassten Ist-Wert, gewichtet nach Stück. Sie gehen den Schätzungen der
  // Aufträge vor.
  const { positionCost } = require('./produktion');
  const actualById = {};
  for (const di of all(`SELECT * FROM delivery_items WHERE item_id IS NOT NULL AND quantity > 0
      AND (actual_print_h IS NOT NULL OR actual_filament_g IS NOT NULL OR actual_work_h IS NOT NULL)`)) {
    const c = positionCost(di);
    const a = actualById[di.item_id] || (actualById[di.item_id] = { sum: 0, qty: 0 });
    a.sum += c.total; a.qty += c.qty;
  }

  items.forEach(i => {
    const rev  = revenueById[i.id];
    i.order_qty     = rev ? (rev.total_qty || 0) : 0;
    i.order_revenue = rev ? (rev.total_revenue || 0) : 0;
    const cs = costSumById[i.id];
    i.plan_calc_cost = (cs && cs.qty > 0) ? cs.weightedSum / cs.qty : null;
    const act = actualById[i.id];
    i.actual_qty     = act?.qty || 0;
    i.avg_calc_cost  = act?.qty > 0 ? act.sum / act.qty : i.plan_calc_cost;
    i.cost_source    = act?.qty > 0 ? 'actual' : i.plan_calc_cost != null ? 'orders' : null;
    i.avg_unit_price = rev?.avg_unit_price ?? null;
    const cost  = i.avg_calc_cost;
    const price = i.avg_unit_price;
    i.margin     = (cost != null && price != null) ? price - cost : null;
    i.margin_pct = (i.margin != null && cost > 0) ? (i.margin / cost * 100) : null;
    i.theor_gain = (i.margin != null && i.order_qty > 0) ? i.margin * i.order_qty : null;
    Object.assign(i, unitEconomics(i));
  });
  res.json(items);
});

// Was ein Stück kostet, wenn die Entwicklungszeit auf den Absatz verteilt wird,
// und ab wie vielen Stück der Verkaufspreis sie deckt. Entwicklung = erfasste
// Zeit am Teil samt Stückliste zum Satz der Person (interne Kosten). Absatz =
// der geplante, sonst der verkaufte. Ohne Aufträge rechnen Herstellkosten aus
// den Druckeinstellungen und der Verkaufspreis des Artikels.
function unitEconomics(i) {
  const dev = calcDevCost(i.id);
  const out = {
    dev_hours: calcDevHours(i.id),
    dev_cost: dev.cost,
    dev_unpriced_hours: dev.unpriced_hours,
    unit_cost: i.avg_calc_cost, unit_cost_source: i.cost_source,
    unit_price: i.avg_unit_price ?? i.default_price ?? null,
    unit_price_source: i.avg_unit_price != null ? 'orders' : i.default_price != null ? 'item' : null,
  };
  if (out.unit_cost == null) {
    const c = calcItemCost(i.id);
    if (c) { out.unit_cost = c.total; out.unit_cost_source = 'print'; }
  }
  out.sales_qty = i.planned_qty > 0 ? i.planned_qty : (i.order_qty || 0);
  out.dev_per_unit = out.dev_cost > 0 && out.sales_qty > 0 ? out.dev_cost / out.sales_qty : null;
  out.full_unit_cost = out.unit_cost != null || out.dev_per_unit != null
    ? (out.unit_cost || 0) + (out.dev_per_unit || 0) : null;
  // Deckungsbeitrag pro Stück; null = Preis oder Kosten fehlen
  const contrib = out.unit_price != null && out.unit_cost != null ? out.unit_price - out.unit_cost : null;
  out.break_even_qty = !(out.dev_cost > 0) || contrib == null ? null
    : contrib > 0 ? Math.ceil(out.dev_cost / contrib - 1e-9) : Infinity;
  if (out.break_even_qty === Infinity) out.break_even_qty = -1;   // JSON: -1 = deckt nie
  return out;
}

// Geplanter Absatz eines Teils (leer = verkaufte Stück zählen)
router.put('/api/items/:id/planned-qty', (req, res) => {
  const it = get('SELECT id, planned_qty FROM items WHERE id=?', [req.params.id]);
  if (!it) return res.status(404).json({ error: 'Nicht gefunden' });
  const v = req.body?.planned_qty;
  const qty = v == null || v === '' ? null : parseFloat(v);
  if (qty != null && !(qty > 0)) return res.status(400).json({ error: 'Absatz: eine Stückzahl grösser als 0 eingeben' });
  run('UPDATE items SET planned_qty=? WHERE id=?', [qty, it.id]);
  if ((it.planned_qty ?? null) !== qty) {
    require('./historie').log('item', it.id, 'Geändert', `Geplanter Absatz: ${it.planned_qty ?? '—'} → ${qty ?? '—'}`);
  }
  res.json({ planned_qty: qty });
});
