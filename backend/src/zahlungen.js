// Zahlungen: Zahlungsfristen und offene Posten.

const express = require('express');
const router = express.Router();

module.exports = {
  router, paymentDays, _setPayment, openPayments,
  get _today() { return _today; },
  get _addDays() { return _addDays; },
};

const { run, get, all } = require('./datenbank');
const { logChanges, PAY_HIST } = require('./historie');
const { orderInvoiceAmounts } = require('./auftraege');

const _today = () => new Date().toLocaleDateString('sv-SE');
const _addDays = (day, n) => { const d = new Date(day + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv-SE'); };
const _payDay = v => v == null || v === '' ? null : /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : undefined;
// Zahlungsfrist aus den Zahlungsbedingungen: „30 Tage netto“ → 30, „sofort“ → 0, sonst 30
function paymentDays(terms) {
  const t = String(terms || '').toLowerCase();
  const m = t.match(/(\d+)\s*(tage|tagen|tag|days|day|t\b)/);
  if (m) return parseInt(m[1]);
  if (/sofort|bar|immediate|cash/.test(t)) return 0;
  return 30;
}
// Felder einer Zahlung übernehmen: nur mitgeschickte, Datum als YYYY-MM-DD oder leer
function _setPayment(res, table, type, id, body, keys) {
  const before = get(`SELECT * FROM ${table} WHERE id=?`, [id]);
  if (!before) { res.status(404).json({ error: 'Nicht gefunden' }); return null; }
  const set = {};
  for (const k of keys) {
    if (!(k in (body || {}))) continue;
    if (k === 'supplier_invoice_no') { set[k] = String(body[k] ?? '').trim() || null; continue; }
    const v = _payDay(body[k]);
    if (v === undefined) { res.status(400).json({ error: 'Datum ungültig' }); return null; }
    set[k] = v;
  }
  if (Object.keys(set).length) {
    run(`UPDATE ${table} SET ${Object.keys(set).map(k => k + '=?').join(',')}, updated_at=datetime('now') WHERE id=?`, [...Object.values(set), id]);
    const after = get(`SELECT * FROM ${table} WHERE id=?`, [id]);
    logChanges(type, id, before, after, PAY_HIST.filter(([k]) => keys.includes(k)), 'Zahlung');
    return after;
  }
  return before;
}
router.put('/api/orders/:id/payment', (req, res) => {
  const o = _setPayment(res, 'orders', 'order', req.params.id, req.body, ['invoice_date', 'due_date', 'paid_at']);
  if (o) res.json(o);
});

// Offene Rechnungen: Kundenrechnungen (fakturiert, nicht bezahlt) und
// Lieferantenrechnungen (bestellt oder erhalten, nicht bezahlt). Fälligste zuerst.
function openPayments() {
  const byDue = (a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999') || a.number.localeCompare(b.number);
  const receivable = all(`SELECT o.id, o.number, o.title, o.invoice_date, o.due_date, COALESCE(c.name, o.customer_name_free) AS customer_name
    FROM orders o LEFT JOIN customers c ON c.id=o.customer_id WHERE o.status='INVOICED' AND o.paid_at IS NULL`)
    .map(o => ({ ...o, total: orderInvoiceAmounts(o.id).total })).sort(byDue);
  const payable = all(`SELECT po.id, po.number, po.status, po.order_date, po.due_date, po.supplier_invoice_no,
      COALESCE(s.name, NULLIF(po.supplier_name_free,'')) AS supplier_name,
      COALESCE((SELECT SUM(quantity * unit_price) FROM purchase_order_items WHERE po_id=po.id), 0) AS total
    FROM purchase_orders po LEFT JOIN suppliers s ON s.id=po.supplier_id
    WHERE po.status IN ('ORDERED','RECEIVED') AND po.paid_at IS NULL`).sort(byDue);
  const today = _today();
  const sum = (rows, overdue) => rows.filter(r => !overdue || (r.due_date && r.due_date < today)).reduce((s, r) => s + (r.total || 0), 0);
  return { receivable, payable, today,
    receivable_total: sum(receivable), receivable_overdue: sum(receivable, true),
    payable_total: sum(payable), payable_overdue: sum(payable, true) };
}
router.get('/api/payments', (req, res) => res.json(openPayments()));
