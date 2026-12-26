// Kennzahlen: wie das Geschäft läuft — Ergebnis, Geld, Vertrieb, Kunden,
// Arbeitszeit und Lager. Zeitraumzahlen gelten für from..to (YYYY-MM-DD,
// beide optional), Bestände (offen, Lager) für heute. Nur für Admins; wer
// allein arbeitet, ist Admin.
//
// Umsatz = fakturierte Aufträge am Rechnungsdatum, netto (ohne MwSt.), mit
// verrechneter Arbeitszeit — wie auf der Rechnung. Einkauf = die Ausgaben aus
// dem Einkauf (siehe purchaseCostLines). Arbeitszeit = erfasste Stunden zum
// Satz der Person, sonst zum Standard-Stundensatz (kalkulatorisch).

const express = require('express');
const router = express.Router();

module.exports = { router, kpiReport };

const { get, all } = require('./datenbank');
const { orderInvoiceAmounts } = require('./auftraege');
const { teRateSql } = require('./kosten');
const { withUnitCost } = require('./lager');
const { lastRawPurchase } = require('./kalkulation');
const { openPayments, _today, _addDays } = require('./zahlungen');
const { isAdminReq } = require('./historie');
const { purchaseCostLines } = require('./einkauf');

const _day = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null;
const _inRange = (d, from, to) => !!d && (!from || d >= from) && (!to || d <= to);
// Derselbe Tag ein Jahr früher (für den Vorjahresvergleich)
const _yearBack = d => d && (+d.slice(0, 4) - 1) + d.slice(4);
const _sum = (rows, k) => rows.reduce((s, r) => s + (r[k] || 0), 0);
const MAX_MONTHS = 60;

// Netto eines Auftrags wie auf der Rechnung: Positionen nach Rabatten plus
// verrechnete Arbeitszeit, ohne MwSt.
function orderNet(id, cache) {
  if (cache?.has(id)) return cache.get(id);
  const a = orderInvoiceAmounts(id);
  const net = a?.net || 0;
  cache?.set(id, net);
  return net;
}

// Fakturierte Aufträge mit Rechnungsdatum (ältere ohne: Tag der letzten Änderung)
function invoicedOrders(from, to, cache) {
  return all(`SELECT o.id, o.number, o.customer_id, COALESCE(c.name, o.customer_name_free) AS customer_name, COALESCE(c.internal, 0) AS internal,
      COALESCE(o.invoice_date, substr(o.updated_at,1,10)) AS date
    FROM orders o LEFT JOIN customers c ON c.id=o.customer_id WHERE o.status='INVOICED'`)
    .filter(o => _inRange(o.date, from, to))
    .map(o => ({ ...o, net: orderNet(o.id, cache) }));
}

// Erfasste Zeit im Zeitraum, mit Satz (null = kein Satz bekannt)
function timeRows(from, to) {
  return all(`SELECT te.hours, te.billable, u.name AS user_name, te.user_id,
      COALESCE(te.date, substr(te.created_at,1,10)) AS date, ${teRateSql()} AS rate
    FROM time_entries te LEFT JOIN users u ON u.id=te.user_id`)
    .filter(t => _inRange(t.date, from, to));
}

// Auftragseingang: Aufträge, die im Zeitraum zum ersten Mal bestätigt wurden
// (laut ERP-Verlauf), zum heutigen Auftragswert. Stornierte zählen nicht.
function orderIntake(from, to, cache) {
  const firsts = all(`SELECT entity_id AS id, MIN(created_at) AS at FROM erp_log
    WHERE entity_type='order' AND action='Status → Bestätigt' GROUP BY entity_id`)
    .filter(r => _inRange(String(r.at).slice(0, 10), from, to));
  const alive = new Set(all("SELECT id FROM orders WHERE status NOT IN ('CANCELLED','DECLINED')").map(r => r.id));
  const rows = firsts.filter(r => alive.has(r.id));
  return { count: rows.length, value: rows.reduce((s, r) => s + orderNet(r.id, cache), 0) };
}

// Angebote, über die im Zeitraum entschieden wurde: angenommen (weiter aus der
// Phase Angebot) oder abgelehnt
function quoteOutcomes(from, to) {
  const rows = all(`SELECT entity_id AS id, action, created_at FROM erp_log
    WHERE entity_type='order' AND action LIKE 'Status → %' AND details LIKE 'von Angebot%' ORDER BY created_at`)
    .filter(r => _inRange(String(r.created_at).slice(0, 10), from, to));
  const won = new Set(), lost = new Set();
  for (const r of rows) {
    if (r.action === 'Status → Abgelehnt') lost.add(r.id);
    else if (r.action !== 'Status → Storniert') won.add(r.id);
  }
  for (const id of won) lost.delete(id);   // erst abgelehnt, dann doch angenommen
  return { won: won.size, lost: lost.size };
}

// Die Summen eines Zeitraums — für den Zeitraum selbst und das Vorjahr
function periodFigures(from, to, cache) {
  const invoices = invoicedOrders(from, to, cache);
  const purchases = purchaseCostLines(from, to);
  const time = timeRows(from, to);
  const revenue = _sum(invoices, 'net');
  const purchaseTotal = purchases.reduce((s, l) => s + (l.amount ?? 0), 0);
  const labor = time.reduce((s, t) => s + (t.rate != null ? (t.hours || 0) * t.rate : 0), 0);
  return { invoices, purchases, time, revenue, purchaseTotal, labor, intake: orderIntake(from, to, cache) };
}

// Monate from..to lückenlos, höchstens die letzten MAX_MONTHS
function monthList(from, to, dates) {
  const first = (from || dates.filter(Boolean).sort()[0] || to).slice(0, 7);
  const last = to.slice(0, 7);
  const out = [];
  for (let [y, m] = first.split('-').map(Number); `${y}-${String(m).padStart(2, '0')}` <= last; m === 12 ? (y++, m = 1) : m++)
    out.push(`${y}-${String(m).padStart(2, '0')}`);
  return out.slice(-MAX_MONTHS);
}

// Lagerwert heute, zu Kosten: Lagerartikel wie im Lager (withUnitCost), Rohmaterial
// zum Preis des letzten Wareneingangs. Bestand ohne Wert zählt nicht mit.
function stockValue() {
  let inventory = 0, raw = 0, unpriced = 0;
  for (const i of all('SELECT stock_qty, price_per_unit, item_id FROM inventory_items WHERE stock_qty > 0').map(withUnitCost)) {
    if (i.unit_cost > 0) inventory += i.stock_qty * i.unit_cost; else unpriced++;
  }
  for (const r of all('SELECT id, stock_qty FROM raw_materials WHERE stock_qty > 0')) {
    const price = lastRawPurchase(r.id)?.unit_price;
    if (price > 0) raw += r.stock_qty * price; else unpriced++;
  }
  return { value: inventory + raw, inventory, raw, unpriced };
}

function kpiReport(from, to) {
  const today = _today();
  const end = to && to < today ? to : today;
  const cache = new Map();
  const cur = periodFigures(from, to, cache);
  const prev = from && to ? periodFigures(_yearBack(from), _yearBack(to), cache) : null;

  // ── Ergebnis
  const gross = cur.revenue - cur.purchaseTotal;
  const result = {
    revenue: cur.revenue, invoices: cur.invoices.length,
    purchases: cur.purchaseTotal, unpriced_purchases: cur.purchases.filter(l => l.amount == null).length,
    gross, gross_pct: cur.revenue > 0 ? gross / cur.revenue * 100 : null,
    labor: cur.labor, operating: gross - cur.labor,
  };
  const previous = prev && { revenue: prev.revenue, purchases: prev.purchaseTotal, labor: prev.labor,
    gross: prev.revenue - prev.purchaseTotal, intake: prev.intake.value };

  // ── Verlauf pro Monat
  const keys = monthList(from, end, [...cur.invoices.map(o => o.date), ...cur.purchases.map(l => l.date)]);
  const byMonth = new Map(keys.map(k => [k, { month: k, revenue: 0, purchases: 0 }]));
  for (const o of cur.invoices) { const m = byMonth.get(o.date.slice(0, 7)); if (m) m.revenue += o.net; }
  for (const l of cur.purchases) { const m = byMonth.get(l.date.slice(0, 7)); if (m && l.amount != null) m.purchases += l.amount; }
  const months = [...byMonth.values()];

  // ── Vertrieb: Eingang, Angebote, Bestand
  const statusOrders = status => all('SELECT id, valid_until FROM orders WHERE status=?', [status]).map(o => ({ ...o, net: orderNet(o.id, cache) }));
  const quotes = statusOrders('QUOTE');
  const inWork = statusOrders('CONFIRMED'), toInvoice = statusOrders('DELIVERED');
  const soon = _addDays(today, 14);
  const outcomes = quoteOutcomes(from, to);
  // Wie viele Monate der Bestand bei dem Umsatz im Zeitraum trägt
  const avgMonthRevenue = months.length ? cur.revenue / months.length : 0;
  const backlog = _sum(inWork, 'net') + _sum(toInvoice, 'net');
  const sales = {
    intake: cur.intake.value, intake_count: cur.intake.count,
    quotes_won: outcomes.won, quotes_lost: outcomes.lost,
    hit_rate: outcomes.won + outcomes.lost ? outcomes.won / (outcomes.won + outcomes.lost) * 100 : null,
    open_quotes: { count: quotes.length, value: _sum(quotes, 'net'),
      expired: quotes.filter(q => q.valid_until && q.valid_until < today).length,
      expiring: quotes.filter(q => q.valid_until && q.valid_until >= today && q.valid_until <= soon).length },
    in_work: { count: inWork.length, value: _sum(inWork, 'net') },
    to_invoice: { count: toInvoice.length, value: _sum(toInvoice, 'net') },
    backlog, backlog_months: avgMonthRevenue > 0 ? backlog / avgMonthRevenue : null,
  };

  // ── Geld: offene Posten heute, Zahlungsdauer im Zeitraum
  const p = openPayments();
  const paid = all(`SELECT invoice_date, due_date, paid_at FROM orders
    WHERE status='INVOICED' AND paid_at IS NOT NULL AND invoice_date IS NOT NULL`)
    .filter(o => _inRange(o.paid_at, from, to));
  const days = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000);
  const money = {
    receivable: p.receivable_total, receivable_overdue: p.receivable_overdue, receivable_count: p.receivable.length,
    receivable_overdue_count: p.receivable.filter(r => r.due_date && r.due_date < today).length,
    payable: p.payable_total, payable_overdue: p.payable_overdue, payable_count: p.payable.length,
    pay_days: paid.length ? paid.reduce((s, o) => s + Math.max(0, days(o.invoice_date, o.paid_at)), 0) / paid.length : null,
    paid_count: paid.length, paid_late: paid.filter(o => o.due_date && o.paid_at > o.due_date).length,
  };

  // ── Kunden: wer den Umsatz bringt — interne Stellen der eigenen Firma zählen nicht als Kunden
  const byCustomer = new Map();
  for (const o of cur.invoices.filter(o => !o.internal)) {
    const k = o.customer_id ? 'c' + o.customer_id : 'n:' + (o.customer_name || '');
    if (!byCustomer.has(k)) byCustomer.set(k, { id: o.customer_id || null, name: o.customer_name || null, revenue: 0, invoices: 0 });
    const c = byCustomer.get(k); c.revenue += o.net; c.invoices++;
  }
  const ranked = [...byCustomer.values()].sort((a, b) => b.revenue - a.revenue);
  const customerRevenue = _sum(ranked, 'revenue');
  const customers = {
    top: ranked.slice(0, 5), active: ranked.length,
    top_share: customerRevenue > 0 ? ranked[0].revenue / customerRevenue * 100 : null,
    new_count: all('SELECT substr(created_at,1,10) AS d FROM customers WHERE COALESCE(internal,0)=0').filter(c => _inRange(c.d, from, to)).length,
  };

  // ── Arbeitszeit
  const hours = _sum(cur.time, 'hours');
  const billable = cur.time.filter(t => t.billable).reduce((s, t) => s + (t.hours || 0), 0);
  const byUser = new Map();
  for (const t of cur.time) {
    const k = t.user_id || 0;
    if (!byUser.has(k)) byUser.set(k, { name: t.user_name || null, hours: 0, billable: 0 });
    const u = byUser.get(k); u.hours += t.hours || 0; if (t.billable) u.billable += t.hours || 0;
  }
  const time = {
    hours, billable_hours: billable, billable_pct: hours > 0 ? billable / hours * 100 : null,
    revenue_per_hour: hours > 0 ? cur.revenue / hours : null,
    unpriced_hours: cur.time.filter(t => t.rate == null).reduce((s, t) => s + (t.hours || 0), 0),
    by_user: [...byUser.values()].sort((a, b) => b.hours - a.hours),
  };

  return { from, to, today, result, previous, months, sales, money, customers, time, stock: stockValue() };
}

router.get('/api/kpi', (req, res) => {
  if (!isAdminReq(req)) return res.status(403).json({ error: 'Die Kennzahlen sehen nur Admins.' });
  res.json(kpiReport(_day(req.query.from), _day(req.query.to)));
});
