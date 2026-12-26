// Tests für die Auftragssummen: Ein Auftrag hat überall denselben Betrag —
// Liste, Detail, Kunde, Projekt und Dashboard zeigen das Total wie auf der
// Rechnung (orderInvoiceAmounts); Umsatz ist überall netto ohne MwSt.
//
// Ausführen:  npm test   (im backend/-Ordner)

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 3987;
const BASE = `http://127.0.0.1:${PORT}`;
let serverProc, dataDir;

async function api(url, method = 'GET', body = null) {
  const opts = { method, headers: {} };
  if (body) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const r = await fetch(BASE + url, opts);
  if (!r.ok) throw new Error(`${method} ${url} → HTTP ${r.status}: ${await r.text()}`);
  return r.json();
}
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg || ''} erwartet ${b}, war ${a}`);

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plm-summen-'));
  serverProc = spawn('node', [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PLM_DATA_DIR: dataDir, PLM_PORT: String(PORT), PLM_CONFIG: path.join(dataDir, 'plm.config') }, stdio: 'ignore',
  });
  let up = false;
  for (let i = 0; i < 60 && !up; i++) {
    try { await fetch(BASE + '/api/stats'); up = true; }
    catch { await new Promise(r => setTimeout(r, 200)); }
  }
  if (!up) throw new Error('Server startet nicht');
});

after(async () => {
  if (serverProc && serverProc.exitCode === null && serverProc.signalCode === null) {
    const exited = new Promise(r => serverProc.once('exit', r));
    serverProc.kill();
    await exited;
  }
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch {}
});

// Positionen 2 × 50 mit 10 % Rabatt = 90 · geschätzte Arbeitszeit 1 h × 100 ·
// erfasste Zeit 0.5 h × 100 (erst ab Bestätigung) · Auftragsrabatt 10 % über alles · MwSt. 8 %
test('Ein Auftrag, überall derselbe Betrag', async () => {
  await api('/api/settings', 'PUT', { hourly_rate: '100' });
  await api('/api/users', 'POST', { name: 'Anna' });
  const cust = await api('/api/customers', 'POST', { name: 'Muster AG' });
  const proj = await api('/api/projects', 'POST', { name: 'Summen' });
  const o = await api('/api/orders', 'POST', { title: 'Summen', status: 'QUOTE', customer_id: cust.id, project_id: proj.id,
    discount_pct: 10, include_tax: 1, tax_rate: 8, estimated_hours: 1, include_hours: 1 });
  await api(`/api/orders/${o.id}/items`, 'POST', { description: 'Teil', quantity: 2, unit_price: 50, discount_pct: 10 });
  await api('/api/time-entries', 'POST', { order_id: o.id, hours: 0.5, billable: 1, description: 'Montage' });

  // Angebot: erfasste Zeit noch nicht verrechnet → (90 + 100) × 0.9 = 171, + 8 % = 184.68
  const quote = await api(`/api/orders/${o.id}`);
  near(quote.amounts.net, 171, 'Angebot netto');
  near(quote.invoice_total, 184.68, 'Angebot total');
  assert.deepStrictEqual(quote.amounts.work.map(w => w.kind), ['estimated']);
  near((await api(`/api/orders/${o.id}/order-quote-data`)).amounts.total, 184.68, 'Angebot PDF');

  // Bestätigt: + 0.5 h × 100 → (90 + 100 + 50) × 0.9 = 216, + 8 % = 233.28
  await api(`/api/orders/${o.id}`, 'PUT', { ...quote, status: 'CONFIRMED' });
  const d = await api(`/api/orders/${o.id}`);
  const a = d.amounts;
  assert.deepStrictEqual([a.positions, a.work_total, a.subtotal], [90, 150, 240]);
  near(a.discount, 24); near(a.net, 216); near(a.tax, 17.28); near(a.total, 233.28);
  near(d.invoice_total, a.total, 'Zahlung');

  // Belege: Rechnung mit erfasster Zeit, Auftrag zum Bestätigen ohne
  const inv = await api(`/api/orders/${o.id}/invoice-data`);
  assert.deepStrictEqual(inv.amounts, a, 'Rechnung PDF');
  assert.deepStrictEqual(inv.amounts.work.find(w => w.kind === 'time').label, 'Montage');
  const ord = await api(`/api/orders/${o.id}/invoice-data?doc=order`);
  assert.deepStrictEqual(ord.amounts.work.map(w => w.kind), ['estimated'], 'Auftrag PDF ohne erfasste Zeit');
  near(ord.amounts.total, 184.68, 'Auftrag PDF');

  const inList = (await api('/api/orders')).find(x => x.id === o.id);
  near(inList.computed_total, a.total, 'Auftragsliste');
  const c = await api(`/api/customers/${cust.id}`);
  near(c.orders.find(x => x.id === o.id).total, a.total, 'Kunde');
  const p = await api(`/api/projects/${proj.id}`);
  near(p.orders.find(x => x.id === o.id).total, a.total, 'Projekt');
  const dash = await api('/api/dashboard');
  near(dash.openOrders.find(x => x.id === o.id).total, a.total, 'Dashboard');

  // Umsatz ist netto, beim Kunden wie im Dashboard
  near((await api('/api/customers')).find(x => x.id === cust.id).revenue, 216, 'Umsatz Kunde');
  near(dash.revenueTotal, 216, 'Umsatz Dashboard');
});
