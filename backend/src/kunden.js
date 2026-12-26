// Kunden.

const express = require('express');
const router = express.Router();

module.exports = { router };

const { saveDb, run, get, all, runGetId } = require('./datenbank');
const { nextCustomerNumber } = require('./nummern');
const { log, logChanges, CUSTOMER_HIST, erpLog } = require('./historie');
const { orderInvoiceAmounts, REVENUE_STATUSES, OPEN_ORDER_STATUSES } = require('./auftraege');

router.get('/api/customers', (req, res) => {
  const customers = all('SELECT * FROM customers ORDER BY name COLLATE NOCASE');
  const orders = all(`
    SELECT o.id, o.customer_id, o.status,
      COALESCE(o.order_date, substr(o.created_at,1,10)) as activity_date
    FROM orders o WHERE o.customer_id IS NOT NULL`);
  const byCustomer = {};
  orders.forEach(o => (byCustomer[o.customer_id] ??= []).push(o));
  customers.forEach(c => {
    const list = byCustomer[c.id] || [];
    c.order_count = list.length;
    c.open_order_count = list.filter(o => OPEN_ORDER_STATUSES.includes(o.status)).length;
    c.open_quote_count = list.filter(o => o.status === 'QUOTE').length;
    c.revenue = list.filter(o => REVENUE_STATUSES.includes(o.status))
      .reduce((s, o) => s + (orderInvoiceAmounts(o.id)?.net || 0), 0);   // Umsatz netto, wie die Kennzahlen
    c.last_activity = list.reduce((m, o) => (o.activity_date > m ? o.activity_date : m), '') || null;
  });
  res.json(customers);
});

router.post('/api/customers', (req, res) => {
  const { name, email, phone, street, postal_code, city, country, notes } = req.body;
  if (!name) return res.status(400).json({ error: 'Name fehlt' });
  const number = nextCustomerNumber();
  const id = runGetId('INSERT INTO customers (number,name,email,phone,street,postal_code,city,country,notes,internal) VALUES (?,?,?,?,?,?,?,?,?,?)',
    [number, name, email||'', phone||'', street||'', postal_code||'', city||'', country||'', notes||'', req.body.internal ? 1 : 0]);
  log('customer', id, 'Erstellt', `${number} – ${name}`);
  res.json(get('SELECT * FROM customers WHERE id=?', [id]));
});

router.get('/api/customers/:id', (req, res) => {
  const c = get('SELECT * FROM customers WHERE id=?', [req.params.id]);
  if (!c) return res.status(404).json({ error: 'Nicht gefunden' });

  // Angebote sind Auftraege in der Phase QUOTE, darum keine eigene Liste mehr
  c.orders = all(`
    SELECT o.*, COUNT(oi.id) as item_count
    FROM orders o LEFT JOIN order_items oi ON oi.order_id = o.id
    WHERE o.customer_id=? GROUP BY o.id ORDER BY COALESCE(o.order_date, o.created_at) DESC, o.id DESC`, [c.id]);
  c.orders.forEach(o => {
    const a = orderInvoiceAmounts(o.id);
    o.total = a?.total ?? 0;   // wie auf der Rechnung
    o.net = a?.net ?? 0;
  });
  // Umsatz netto (ohne MwSt.), wie in der Kundenliste und den Kennzahlen
  c.revenue = c.orders.filter(o => REVENUE_STATUSES.includes(o.status)).reduce((s, o) => s + o.net, 0);

  c.deliveries = all(`
    SELECT d.*, COUNT(di.id) as item_count,
      SUM(di.quantity * COALESCE(di.unit_price,0) * (1 - COALESCE(di.discount_pct,0)/100.0)) * (1 - COALESCE(d.discount_pct,0)/100.0) as total,
      o.number as order_number
    FROM deliveries d
    LEFT JOIN delivery_items di ON di.delivery_id = d.id
    LEFT JOIN orders o ON d.order_id = o.id
    WHERE d.customer_id=? GROUP BY d.id ORDER BY d.id DESC`, [c.id]);
  // Projekte des Kunden, zuletzt geänderte zuerst
  c.projects = all(`SELECT id, number, name, color, created_at, updated_at,
      (SELECT COUNT(*) FROM items i WHERE i.project_id=p.id) AS item_count
    FROM projects p WHERE customer_id=? ORDER BY updated_at DESC, id DESC`, [c.id]);
  c.changelog = erpLog(req, 'customer', c.id);

  res.json(c);
});

router.put('/api/customers/:id', (req, res) => {
  const { name, email, phone, street, postal_code, city, country, notes } = req.body;
  const before = get('SELECT * FROM customers WHERE id=?', [req.params.id]);
  // Ohne Angabe bleibt „intern“, wie es war
  const internal = req.body.internal === undefined ? (before?.internal ? 1 : 0) : (req.body.internal ? 1 : 0);
  run('UPDATE customers SET name=?,email=?,phone=?,street=?,postal_code=?,city=?,country=?,notes=?,internal=? WHERE id=?',
    [name, email, phone, street, postal_code, city, country||'', notes, internal, req.params.id]);
  const after = get('SELECT * FROM customers WHERE id=?', [req.params.id]);
  if (before) logChanges('customer', before.id, before, after, CUSTOMER_HIST);
  res.json(after);
});

router.delete('/api/customers/:id', (req, res) => {
  const c = get('SELECT * FROM customers WHERE id=?', [req.params.id]);
  if (!c) return res.status(404).json({ error: 'Nicht gefunden' });

  // Belege duerfen ihren Kunden nicht verlieren: ohne Namen bleibt der
  // Adressblock auf einer nachgedruckten Rechnung leer. Der Name wandert
  // darum in das Freitextfeld, das es dafuer schon gibt.
  const touched = {};
  for (const t of ['orders', 'quotes', 'deliveries']) {
    const rows = all(`SELECT id FROM ${t} WHERE customer_id=?`, [c.id]);
    if (!rows.length) continue;
    run(`UPDATE ${t} SET customer_name_free=COALESCE(NULLIF(customer_name_free,''), ?), customer_id=NULL WHERE customer_id=?`,
      [c.name, c.id]);
    touched[t] = rows.length;
  }
  // Projekte ebenso: der Name bleibt als Freitext-Kunde
  const projects = all('SELECT id FROM projects WHERE customer_id=?', [c.id]);
  if (projects.length) {
    run("UPDATE projects SET customer=COALESCE(NULLIF(customer,''), ?), customer_id=NULL WHERE customer_id=?", [c.name, c.id]);
    touched.projects = projects.length;
  }
  run('DELETE FROM customers WHERE id=?', [c.id]);
  const summary = Object.entries(touched).map(([t, n]) => `${n}× ${t}`).join(', ');
  log('customer', c.id, 'Gelöscht', summary ? `Name übernommen in ${summary}` : 'ohne Belege');
  saveDb();
  res.json({ success: true, kept_name_in: touched });
});
