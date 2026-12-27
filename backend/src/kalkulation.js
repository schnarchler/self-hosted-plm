// Kalkulation: der eine Rechenweg für Herstellkosten und Preisvorschlag.
// Angebot, Auftrag, Produktion, Nachkalkulation und Gewinnübersicht rechnen
// alle mit calculate(); verschieden sind nur die Eingaben (Plan aus Teil und
// Position, eingefroren aus der Kalkulation, effektiv aus der Produktion).
//
// Schema (pro Position, Stückwerte × Menge):
//   Material   Filament g × Preis/g (letzter Einkauf)
//   Maschine   Druck-h × Satz des Druckers
//   Ausschuss  % auf Material und Maschine, soweit sie geplant sind
//   Arbeit     h × Satz des Benutzers (Ansprechpartner), Rüsten einmal pro Position
//   Normteile  aus der Stückliste, Fremdleistungen von Hand
// Preis = Herstellkosten/Stk × (1 + Aufschlag), vorwärts durch die Rabatte,
// aufgerundet. Konstruktion steht als eigene Position, nicht im Stückpreis.

const express = require('express');
const router = express.Router();

module.exports = {
  router, calculate, suggestPrice, marginOf, calcParams, laborRate, itemInputs, pricePerGram, findPrinter,
  orderItemInputs, orderItemCost, designCost, currentCalc, recordCalc, calcLocked, deleteCalcs, roundMoney,
  recordPriceCalc, priceCalcs, lastRawPurchase,
};

const { run, get, all, getSetting, runGetId, saveDb } = require('./datenbank');
const { getActiveRevision } = require('./revisionsstand');
const { stdHourlyRate, getEffectiveWeight } = require('./kosten');
const { isAdminReq } = require('./historie');

const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const given = v => v != null && v !== '' && Number.isFinite(parseFloat(v));
function roundMoney(v) { return v == null ? null : Math.round(v * 100) / 100; }

// ── Rechenkern (rein, ohne Datenbank) ─────────────────────────
// i: qty; Stückwerte grams, print_h, work_h, std_parts, external; setup_h pro
// Position; design_h: Konstruktion, einmal für das ganze Los (nur im Rechner
// beim Teil — im Auftrag ist sie eine eigene Position); Sätze price_per_g,
// machine_rate, labor_rate; scrap_pct.
// i.actual: effektive Totale der Position (grams, print_h, work_h) — sie
// ersetzen den Plan; auf effektive Werte kommt kein Ausschuss (er steckt drin).
function calculate(i) {
  const qty = num(i.qty);
  const act = i.actual || {};
  const aG = given(act.grams), aP = given(act.print_h), aW = given(act.work_h);
  const grams = aG ? num(act.grams) : num(i.grams) * qty;
  const printH = aP ? num(act.print_h) : num(i.print_h) * qty;
  const workH = aW ? num(act.work_h) : num(i.work_h) * qty;
  const setupH = aW || !(qty > 0) ? 0 : num(i.setup_h);
  const material = grams * num(i.price_per_g);
  const machine = printH * num(i.machine_rate);
  const scrap = ((aG ? 0 : material) + (aP ? 0 : machine)) * num(i.scrap_pct) / 100;
  const rate = num(i.labor_rate);
  const designH = qty > 0 ? num(i.design_h) : 0;
  const work = workH * rate, setup = setupH * rate, design = designH * rate;
  const std_parts = num(i.std_parts) * qty, external = num(i.external) * qty;
  const total = material + machine + scrap + work + setup + design + std_parts + external;
  return {
    qty, grams, print_h: printH, work_h: workH + setupH, setup_h: setupH, design_h: designH,
    material, machine, scrap, work, setup, design, std_parts, external, total,
    per_piece: qty > 0 ? total / qty : null,
    actual: aG || aP || aW,
  };
}

// Preisvorschlag pro Stück: Kosten + Aufschlag, durch die Rabatte (Position,
// Auftrag) hochgerechnet, damit nach Rabatt der Zielpreis bleibt; aufgerundet.
function suggestPrice(unitCost, p = {}) {
  if (!(unitCost > 0)) return null;
  let price = unitCost * (1 + num(p.markup_pct) / 100);
  for (const d of p.discounts || []) { const f = 1 - num(d) / 100; if (f > 0) price /= f; }
  const step = num(p.round_to);
  if (step > 0) price = Math.ceil(price / step - 1e-9) * step;
  return roundMoney(price);
}

// Marge pro Stück: Preis nach den Rabatten minus Kosten; pct in % vom Preis
// (wie in der Nachkalkulation). Ohne Preis oder Kosten keine.
function marginOf(unitPrice, unitCost, discounts = []) {
  if (!given(unitPrice) || !(unitCost > 0)) return null;
  const net = discounts.reduce((p, d) => p * (1 - num(d) / 100), num(unitPrice));
  const margin = net - unitCost;
  return { net: roundMoney(net), margin: roundMoney(margin), pct: net > 0 ? Math.round(margin / net * 1000) / 10 : null };
}

// Vorgaben aus den Einstellungen (Belege & Preise → Kalkulation)
function calcParams() {
  const s = (k, d) => { const v = getSetting(k, ''); return given(v) ? parseFloat(v) : d; };
  return {
    markup_pct: s('calc_markup_pct', 0),
    scrap_pct: s('calc_scrap_pct', 0),
    round_to: s('calc_round_to', 0.05),
    min_margin_pct: s('calc_min_margin_pct', 15),
  };
}

// Stundensatz für Kalkulationen: der des Benutzers (Ansprechpartner des
// Auftrags), sonst der Standard-Stundensatz
function laborRate(userId) {
  const u = userId ? get('SELECT name, hourly_rate FROM users WHERE id=?', [userId]) : null;
  if (u?.hourly_rate > 0) return { value: u.hourly_rate, source: 'user', label: u.name };
  const std = stdHourlyRate();
  return std ? { value: std, source: 'std' } : { value: 0, source: null };
}

// ── Eingaben aus der Datenbank ────────────────────────────────
// Ein Teil pro Stück: Filament und Druckzeit aus den Druckparametern (.3mf) der
// aktiven Revision; eine Baugruppe ohne eigene summiert ihre Stückliste.
// Normteile der Stückliste mit ihrem Preis, virtuelle Baugruppen aufgelöst.
// ps: die Druckparameter (Drucker, Rohmaterial, Filamentpreis als Rückfall).
function itemInputs(itemId, revId = null, trail = []) {
  const out = { grams: null, grams_source: null, print_h: null, print_h_source: null,
    std_parts: 0, std_count: 0, std_unpriced: 0, missing: 0, ps: null };
  const item = get('SELECT id, item_type FROM items WHERE id=?', [itemId]);
  if (!item || trail.includes(itemId) || trail.length > 30) return out;
  const rev = (revId && get('SELECT * FROM revisions WHERE id=?', [revId])) || getActiveRevision(itemId);
  if (!rev) return out;
  const ps = get('SELECT * FROM print_settings WHERE revision_id=?', [rev.id]);
  out.ps = ps || null;
  const g = num(ps?.filament_weight_total) || num(ps?.part_weight);
  if (g > 0) { out.grams = g; out.grams_source = 'print'; }
  if (num(ps?.print_duration) > 0) { out.print_h = num(ps.print_duration); out.print_h_source = 'print'; }
  addStdParts(out, rev.id, 1);
  if (item.item_type === 'asm') {
    const sum = { grams: 0, print_h: 0, hasG: false, hasP: false };
    addBomChildren(out, sum, rev.id, 1, trail.concat(itemId));
    if (out.grams == null && sum.hasG) { out.grams = sum.grams; out.grams_source = 'bom'; }
    if (out.print_h == null && sum.hasP) { out.print_h = sum.print_h; out.print_h_source = 'bom'; }
  }
  if (out.grams == null) {
    const w = getEffectiveWeight(itemId);
    if (w > 0) { out.grams = w; out.grams_source = 'weight'; }
  }
  return out;
}
function addStdParts(out, revId, mult) {
  for (const s of all(`SELECT bs.quantity, sp.unit_price FROM bom_std_parts bs JOIN standard_parts sp ON sp.id=bs.std_part_id
      WHERE bs.parent_rev_id=?`, [revId])) {
    const q = (num(s.quantity) || 1) * mult;
    out.std_count += q;
    if (s.unit_price > 0) out.std_parts += s.unit_price * q; else out.std_unpriced += q;
  }
}
function addBomChildren(out, sum, revId, mult, trail) {
  for (const b of all(`SELECT b.child_item_id, b.child_rev_id, b.quantity, i.phantom FROM bom b JOIN items i ON i.id=b.child_item_id
      WHERE b.parent_rev_id=?`, [revId])) {
    const q = (num(b.quantity) || 1) * mult;
    if (trail.includes(b.child_item_id)) continue;   // Zyklus
    if (b.phantom) {
      // Virtuelle Baugruppe: ihre Teile und Normteile zählen direkt
      const rev = (b.child_rev_id && get('SELECT id FROM revisions WHERE id=?', [b.child_rev_id])) || getActiveRevision(b.child_item_id);
      if (!rev) continue;
      addStdParts(out, rev.id, q);
      addBomChildren(out, sum, rev.id, q, trail.concat(b.child_item_id));
      continue;
    }
    const c = itemInputs(b.child_item_id, b.child_rev_id, trail);
    // Drucker und Filamentpreis: eine Baugruppe ohne eigene Druckparameter nimmt die eines Teils
    if (!out.ps && c.ps) out.ps = c.ps;
    if (c.grams != null) { sum.grams += c.grams * q; sum.hasG = true; } else out.missing += 1;
    if (c.print_h != null) { sum.print_h += c.print_h * q; sum.hasP = true; }
    out.std_parts += c.std_parts * q; out.std_count += c.std_count * q; out.std_unpriced += c.std_unpriced * q;
    out.missing += c.missing;
  }
}

// Preis pro Gramm: Rohmaterial (letzter Wareneingang ÷ Spulengewicht), sonst das
// Rohmaterial der Druckparameter, sonst der Filamentpreis aus der .3mf
// Letzter Wareneingang mit Preis (Preis pro Lagereinheit, meist pro Spule) —
// die einzige Stelle dafür: Kalkulation, Produktion und Lagerwert lesen hier
function lastRawPurchase(rawMaterialId) {
  return get(`SELECT unit_price, created_at FROM raw_material_movements WHERE raw_material_id=? AND type='in' AND unit_price IS NOT NULL
    ORDER BY created_at DESC, id DESC LIMIT 1`, [rawMaterialId]) || null;
}
function pricePerGram(rawMaterialId, ps) {
  for (const id of [rawMaterialId, ps?.raw_material_id]) {
    if (!id) continue;
    const rm = get('SELECT id, name, weight_g FROM raw_materials WHERE id=?', [id]);
    const mov = rm && lastRawPurchase(id);
    if (rm?.weight_g > 0 && mov?.unit_price != null) {
      return { value: mov.unit_price / rm.weight_g, source: 'purchase', label: rm.name, date: String(mov.created_at || '').slice(0, 10), raw_material_id: rm.id };
    }
    if (id === rawMaterialId) return { value: 0, source: null, raw_material_id: id, missing: rm ? (rm.weight_g > 0 ? 'price' : 'weight') : 'material' };
  }
  if (num(ps?.filament_price_kg) > 0) return { value: ps.filament_price_kg / 1000, source: 'print' };
  return { value: 0, source: null };
}

// Drucker: gleicher Name oder der Name steckt im Profil der .3mf („P1S“ in
// „Bambu Lab P1S 0.4 nozzle“); sonst der einzige angelegte Drucker
function findPrinter(names) {
  const printers = all('SELECT name, cost_per_hour FROM printers');
  const byName = n => n && (printers.find(p => p.name === n)
    || printers.filter(p => p.name && String(n).toLowerCase().includes(p.name.toLowerCase()))
      .sort((a, b) => b.name.length - a.name.length)[0]);
  for (const n of names) { const p = byName(n); if (p) return p; }
  return printers.length === 1 ? printers[0] : null;
}

// Eingaben einer Auftragsposition, wie sie heute gelten. o: der Auftrag;
// over: Werte aus dem Rechner (grams, external, markup_pct; leer = automatisch).
// sources sagt pro Wert, woher er kommt — für die Anzeige.
function orderItemInputs(oi, o, over = {}) {
  const params = calcParams();
  // revision_id nur aus dem Rechner beim Teil (Preis einer bestimmten Revision)
  const it = oi.item_id ? itemInputs(oi.item_id, oi.revision_id || null) : null;
  const ps = it?.ps || null;
  const ppg = pricePerGram(oi.raw_material_id, ps);
  const printer = findPrinter([oi.printer_name, ps?.printer]);
  const machine = printer?.cost_per_hour > 0 ? { value: printer.cost_per_hour, source: 'printer', label: printer.name }
    : num(ps?.printer_cost_hr) > 0 ? { value: num(ps.printer_cost_hr), source: 'print' } : { value: 0, source: null };
  const labor = laborRate(o?.contact_user_id);
  const pick = (manual, auto, autoSrc) => given(manual) ? [num(manual), 'manual'] : [auto ?? null, auto != null ? autoSrc : null];
  const [grams, gramsSrc] = pick(over.grams, it?.grams, it?.grams_source);
  const [printH, printSrc] = pick(num(oi.estimated_print_hours) > 0 ? oi.estimated_print_hours : null, it?.print_h, it?.print_h_source);
  const [markup, markupSrc] = given(over.markup_pct) ? [num(over.markup_pct), 'manual'] : [params.markup_pct, 'settings'];
  const inputs = {
    grams: grams ?? 0, print_h: printH ?? 0,
    work_h: num(oi.estimated_hours), setup_h: num(oi.setup_hours),
    // Nur wenn angegeben: festgehaltene Kalkulationen ohne Konstruktion bleiben gleich
    ...(num(oi.design_hours) > 0 ? { design_h: num(oi.design_hours) } : {}),
    std_parts: it?.std_parts || 0, external: num(over.external),
    price_per_g: ppg.value, machine_rate: machine.value, labor_rate: labor.value,
    scrap_pct: params.scrap_pct, markup_pct: markup,
  };
  const sources = {
    grams: gramsSrc, print_h: printSrc, price_per_g: ppg, machine_rate: machine, labor_rate: labor,
    std_parts: it ? { count: it.std_count, unpriced: it.std_unpriced } : null, markup_pct: markupSrc,
    missing_parts: it?.missing || 0,
  };
  return { inputs, sources, over: { grams: given(over.grams) ? num(over.grams) : null,
    external: given(over.external) ? num(over.external) : null, markup_pct: given(over.markup_pct) ? num(over.markup_pct) : null } };
}

// ── Kalkulation einer Position festhalten ─────────────────────
// Solange der Auftrag ein Angebot oder Entwurf ist, gilt beim Speichern der
// Position, was heute gilt. Danach steht die Kalkulation fest: sie ist der Plan
// für die Nachkalkulation, auch wenn sich Preise oder Werte ändern.
const OPEN_FOR_CALC = ['QUOTE', 'DRAFT'];
function calcLocked(o) { return !!o && !OPEN_FOR_CALC.includes(o.status || 'DRAFT'); }

function currentCalc(orderItemId) {
  const c = get('SELECT * FROM order_item_calcs WHERE order_item_id=? AND superseded_at IS NULL ORDER BY id DESC LIMIT 1', [orderItemId]);
  if (!c) return null;
  let data = {};
  try { data = JSON.parse(c.inputs_json) || {}; } catch {}
  return { id: c.id, created_at: c.created_at, user_id: c.user_id, suggested_price: c.suggested_price,
    inputs: data.inputs || {}, sources: data.sources || {}, over: data.over || {} };
}

// Nach dem Speichern einer Position. over: Werte aus dem Rechner; undefined =
// nicht mitgeschickt, die bisherigen bleiben.
function recordCalc(orderItemId, over, userId) {
  if (over != null && typeof over !== 'object') over = undefined;
  const oi = get('SELECT * FROM order_items WHERE id=?', [orderItemId]);
  if (!oi || oi.kind === 'design') return null;
  const o = get('SELECT * FROM orders WHERE id=?', [oi.order_id]);
  const cur = currentCalc(oi.id);
  if (cur && calcLocked(o)) return cur;
  const { inputs, sources, over: kept } = orderItemInputs(oi, o, over === undefined ? (cur?.over || {}) : over || {});
  const r = calculate({ ...inputs, qty: oi.quantity });
  if (!(r.total > 0)) {
    if (cur) run("UPDATE order_item_calcs SET superseded_at=datetime('now') WHERE id=?", [cur.id]);
    return null;
  }
  const json = JSON.stringify({ inputs, sources, over: kept });
  if (cur && JSON.stringify({ inputs: cur.inputs, sources: cur.sources, over: cur.over }) === json) return cur;
  const params = calcParams();
  const suggested = suggestPrice(r.per_piece, { markup_pct: inputs.markup_pct, round_to: params.round_to,
    discounts: [oi.discount_pct, o?.discount_pct] });
  if (cur) run("UPDATE order_item_calcs SET superseded_at=datetime('now') WHERE id=?", [cur.id]);
  run('INSERT INTO order_item_calcs (order_item_id, user_id, quantity, inputs_json, suggested_price) VALUES (?,?,?,?,?)',
    [oi.id, userId || null, oi.quantity, json, suggested]);
  return currentCalc(oi.id);
}
function deleteCalcs(where, params) {
  run(`DELETE FROM order_item_calcs WHERE order_item_id IN (SELECT id FROM order_items WHERE ${where})`, params);
}

// Herstellkosten einer Auftragsposition für die aktuelle Menge: aus der
// festgehaltenen Kalkulation, sonst live. source: 'calc' oder 'live'.
function orderItemCost(oi, o) {
  o = o || get('SELECT * FROM orders WHERE id=?', [oi.order_id]);
  const cur = oi.id ? currentCalc(oi.id) : null;
  const inputs = cur ? cur.inputs : orderItemInputs(oi, o).inputs;
  const r = calculate({ ...inputs, qty: num(oi.quantity) || 1 });
  return { ...r, qty: num(oi.quantity), source: cur ? 'calc' : 'live', inputs };
}

// Kosten einer Konstruktionsposition: Soll-Stunden × Satz des Benutzers
function designCost(oi, o) {
  const rate = laborRate(o?.contact_user_id).value;
  const h = num(oi.planned_hours ?? oi.quantity);
  return rate > 0 ? h * rate : null;
}

// ── Vorschau für den Positionsdialog und „Aus BOM kalkulieren“ ─
// positions: [{ order_item_id?, item_id, quantity, raw_material_id, printer_name,
// estimated_print_hours, estimated_hours, setup_hours, discount_pct, unit_price,
// calc: { grams, external, markup_pct } }]
router.post('/api/calc/preview', (req, res) => {
  const o = req.body?.order_id ? get('SELECT * FROM orders WHERE id=?', [req.body.order_id]) : null;
  const params = calcParams();
  const list = Array.isArray(req.body?.positions) ? req.body.positions.slice(0, 500) : [];
  // Den Stundensatz einer Person sehen nur Admins (wie unter Benutzer)
  const showRate = isAdminReq(req);
  res.json({ params, positions: list.map(p => previewOne(p || {}, o, params, showRate, req.plmUser?.id)) });
});
// Ohne Auftrag (Rechner beim Teil): Stundensatz der angemeldeten Person, sonst Standard
function previewOne(p, o, params, showRate, userId) {
  const saved = p.order_item_id ? get('SELECT * FROM order_items WHERE id=?', [p.order_item_id]) : null;
  const order = o || (saved && get('SELECT * FROM orders WHERE id=?', [saved.order_id])) || null;
  const cur = saved ? currentCalc(saved.id) : null;
  const locked = !!cur && calcLocked(order);
  // Eine bestimmte Revision nur ohne Auftrag, und nur eine des Teils
  const revId = !order && +p.revision_id && +p.item_id
    && get('SELECT id FROM revisions WHERE id=? AND item_id=?', [+p.revision_id, +p.item_id]) ? +p.revision_id : null;
  const oi = { item_id: +p.item_id || null, revision_id: revId, raw_material_id: +p.raw_material_id || null, printer_name: p.printer_name || '',
    estimated_print_hours: p.estimated_print_hours, estimated_hours: p.estimated_hours, setup_hours: p.setup_hours,
    design_hours: order ? null : p.design_hours };   // Konstruktion im Auftrag: eigene Position
  const live = orderItemInputs(oi, order || (userId ? { contact_user_id: userId } : null), p.calc || {});
  const { inputs, sources } = locked ? cur : live;
  const qty = num(p.quantity) || 1;
  const r = calculate({ ...inputs, qty });
  const discounts = [p.discount_pct, order?.discount_pct];
  const per = k => roundMoney(r[k] / qty);
  const rev = revId ? get('SELECT * FROM revisions WHERE id=?', [revId])
    : oi.item_id ? getActiveRevision(oi.item_id) : null;
  const shown = showRate ? { inputs, sources }
    : { inputs: { ...inputs, labor_rate: null }, sources: { ...sources, labor_rate: { source: sources.labor_rate?.source, hidden: true } } };
  return {
    ...shown, locked, calc: cur && { created_at: cur.created_at, suggested_price: cur.suggested_price },
    result: { qty, grams: r.grams / qty, print_h: r.print_h / qty, total: roundMoney(r.total), per_piece: r.per_piece,
      lines: { material: per('material'), machine: per('machine'), scrap: per('scrap'), work: per('work'),
        setup: per('setup'), design: per('design'), std_parts: per('std_parts'), external: per('external') } },
    suggested_price: suggestPrice(r.per_piece, { markup_pct: inputs.markup_pct, round_to: params.round_to, discounts }),
    margin: marginOf(p.unit_price, r.per_piece, discounts),
    item_price: rev ? rev.default_price ?? null : null,
  };
}

// ── Kalkulation des Verkaufspreises einer Revision ────────────
// Der Preisdialog beim Teil rechnet wie eine Auftragsposition, nur ohne
// Auftrag. Beim Speichern des Preises bleibt die Rechnung als Verlauf: was
// eingetragen war, was es gekostet hat und welcher Preis gesetzt wurde.
// Der Server rechnet selbst — vom Browser kommen nur die Eingaben.
function priceCalcForm(f = {}) {
  const opt = v => given(v) ? num(v) : null;
  const c = f.calc && typeof f.calc === 'object' ? f.calc : {};
  return { quantity: num(f.quantity) > 0 ? num(f.quantity) : 1, raw_material_id: +f.raw_material_id || null,
    printer_name: String(f.printer_name || '').slice(0, 200), estimated_print_hours: opt(f.estimated_print_hours),
    estimated_hours: opt(f.estimated_hours), setup_hours: opt(f.setup_hours),
    ...(opt(f.design_hours) > 0 ? { design_hours: opt(f.design_hours) } : {}),
    calc: { grams: opt(c.grams), external: opt(c.external), markup_pct: opt(c.markup_pct) } };
}
function recordPriceCalc(revId, form, price, userId) {
  const rev = get('SELECT id, item_id FROM revisions WHERE id=?', [revId]);
  if (!rev) return null;
  const f = priceCalcForm(form);
  const p = given(price) ? roundMoney(num(price)) : null;
  const c = previewOne({ ...f, item_id: rev.item_id, revision_id: rev.id, unit_price: p }, null, calcParams(), true, userId);
  if (!(c.result.total > 0)) return null;
  const formJson = JSON.stringify(f);
  const calcJson = JSON.stringify({ inputs: c.inputs, sources: c.sources, result: c.result });
  // Nochmals gespeichert, ohne dass sich etwas geändert hat: kein neuer Eintrag
  const last = get('SELECT * FROM revision_price_calcs WHERE revision_id=? ORDER BY id DESC LIMIT 1', [rev.id]);
  if (last && last.form_json === formJson && last.calc_json === calcJson && last.price === p) return last.id;
  return runGetId(`INSERT INTO revision_price_calcs (revision_id, user_id, quantity, form_json, calc_json, per_piece, suggested_price, price)
    VALUES (?,?,?,?,?,?,?,?)`, [rev.id, userId || null, f.quantity, formJson, calcJson, c.result.per_piece, c.suggested_price, p]);
}
// Verlauf, neuste zuerst. Den Satz einer Person sehen nur Admins.
function priceCalcs(revId, showRate, limit = 20) {
  return all(`SELECT c.*, u.name AS user_name FROM revision_price_calcs c LEFT JOIN users u ON u.id=c.user_id
    WHERE c.revision_id=? ORDER BY c.id DESC LIMIT ?`, [revId, limit]).map(r => {
    let form = {}, calc = {};
    try { form = JSON.parse(r.form_json) || {}; } catch {}
    try { calc = JSON.parse(r.calc_json) || {}; } catch {}
    if (!showRate && calc.inputs) {
      calc.inputs.labor_rate = null;
      calc.sources = { ...calc.sources, labor_rate: { source: calc.sources?.labor_rate?.source, hidden: true } };
    }
    return { id: r.id, created_at: r.created_at, user_name: r.user_name || null, quantity: r.quantity, per_piece: r.per_piece,
      suggested_price: r.suggested_price, price: r.price, form, inputs: calc.inputs || {}, sources: calc.sources || {}, result: calc.result || null };
  });
}
router.get('/api/revisions/:id/price-calcs', (req, res) => {
  if (!get('SELECT id FROM revisions WHERE id=?', [req.params.id])) return res.status(404).json({ error: 'Nicht gefunden' });
  res.json(priceCalcs(+req.params.id, isAdminReq(req)));
});
router.post('/api/revisions/:id/price-calcs', (req, res) => {
  const rev = get('SELECT id, item_id FROM revisions WHERE id=?', [req.params.id]);
  if (!rev) return res.status(404).json({ error: 'Nicht gefunden' });
  const id = recordPriceCalc(rev.id, req.body?.form, req.body?.price, req.plmUser?.id);
  if (id) saveDb();
  res.json({ id: id || null, calcs: priceCalcs(rev.id, isAdminReq(req)) });
});
