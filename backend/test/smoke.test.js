// Smoke-Tests für die kritischen API-Abläufe.
// Startet den Server mit einer leeren Wegwerf-Datenbank (PLM_DATA_DIR in tmp)
// und spielt die wichtigsten Workflows end-to-end durch.
//
// Ausführen:  npm test   (im backend/-Ordner)

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 3998;
const BASE = `http://127.0.0.1:${PORT}`;
let serverProc;
let dataDir;

async function api(url, method = 'GET', body = null) {
  const opts = { method, headers: {} };
  if (body) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const r = await fetch(BASE + url, opts);
  if (!r.ok) throw new Error(`${method} ${url} → HTTP ${r.status}: ${await r.text()}`);
  return r.json();
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plm-test-'));
  serverProc = spawn('node', [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PLM_DATA_DIR: dataDir, PLM_PORT: String(PORT), PLM_CONFIG: path.join(dataDir, 'plm.config') },
    stdio: 'ignore',
  });
  // Warten bis der Server antwortet
  for (let i = 0; i < 50; i++) {
    try { await fetch(BASE + '/api/stats'); }
    catch { await new Promise(r => setTimeout(r, 200)); continue; }
    // Standard-Pflichtpunkte aus: die Tests geben auch Teile ohne Datei und Gewicht frei
    await fetch(BASE + '/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ release_checks: '' }) });
    return;
  }
  throw new Error('Server nicht erreichbar auf Port ' + PORT);
});

after(async () => {
  // Erst warten, bis der Server beendet ist: beim Beenden schreibt er die
  // Datenbank noch weg und legte den Ordner sonst nach dem Löschen neu an
  if (serverProc && serverProc.exitCode === null && serverProc.signalCode === null) {
    const exited = new Promise(r => serverProc.once('exit', r));
    serverProc.kill();
    await exited;
  }
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch {}
});

test('Kunde und Auftrag anlegen', async () => {
  const c = await api('/api/customers', 'POST', { name: 'Testkunde GmbH' });
  assert.ok(c.id, 'Kunde bekommt eine ID');
  const o = await api('/api/orders', 'POST', { title: 'Gehäuse Serie B', customer_id: c.id });
  assert.match(o.number, /^AUF-\d{4}-\d+$/, 'Auftragsnummer im Format AUF-JJJJ-nnn');
  await api(`/api/orders/${o.id}/items`, 'POST', { description: 'Deckel PA12', quantity: 10, unit: 'Stk', unit_price: 12.5 });
  await api(`/api/orders/${o.id}/items`, 'POST', { description: 'Grundplatte', quantity: 5, unit: 'Stk', unit_price: 30 });
  const loaded = await api(`/api/orders/${o.id}`);
  assert.equal(loaded.items.length, 2);
});

test('Hilfe: Handbuch und Schnellstart abrufbar, andere Dateien nicht', async () => {
  const r = await fetch(BASE + '/hilfe/doc/HANDBUCH.md');
  assert.strictEqual(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/markdown/);
  assert.match(await r.text(), /^# PLM & ERP — Handbuch/);
  for (const f of ['SCHNELLSTART.md', 'QUICKSTART.md']) assert.strictEqual((await fetch(BASE + '/hilfe/doc/' + f)).status, 200, f);
  for (const f of ['README.md', 'package.json', '..%2Fbackend%2Fpackage.json', '..%2F..%2Fplm.config'])
    assert.strictEqual((await fetch(BASE + '/hilfe/doc/' + f)).status, 404, f);
  assert.strictEqual((await fetch(BASE + '/hilfe.html')).status, 200, 'eigenes Fenster');
});

test('Positions-Bearbeitung behält die PLM-Verknüpfung (item_id)', async () => {
  const p = await api('/api/projects', 'POST', { name: 'Testprojekt' });
  const item = await api(`/api/projects/${p.id}/items`, 'POST', { name: 'Testteil', item_type: 'part' });
  const o = await api('/api/orders', 'POST', { title: 'Verknüpfungstest' });
  const oi = await api(`/api/orders/${o.id}/items`, 'POST', { description: 'Teil X', quantity: 1, unit: 'Stk', unit_price: 5 });
  const updated = await api(`/api/order-items/${oi.id}`, 'PUT',
    { item_id: item.id, description: 'Teil X', quantity: 1, unit: 'Stk', unit_price: 5 });
  assert.equal(updated.item_id, item.id, 'item_id wird beim PUT gespeichert');
});

test('Produktionsauftrag: Positionen werden verknüpft übernommen', async () => {
  const orders = await api('/api/orders');
  const order = orders.find(o => o.title === 'Gehäuse Serie B');
  const d = await api(`/api/orders/${order.id}/to-delivery`, 'POST', {});
  assert.equal(d.order_id, order.id);
  const loaded = await api(`/api/deliveries/${d.id}`);
  assert.equal(loaded.items.length, 2);
  for (const di of loaded.items) assert.ok(di.order_item_id, 'Produktionsposition kennt ihre Auftragsposition');
});

test('Preis-Sync: Auftrag → Produktion', async () => {
  const orders = await api('/api/orders');
  const order = await api(`/api/orders/${orders.find(o => o.title === 'Gehäuse Serie B').id}`);
  const oi = order.items.find(i => i.description === 'Deckel PA12');
  const r = await api(`/api/order-items/${oi.id}`, 'PUT',
    { description: oi.description, quantity: oi.quantity, unit: oi.unit, unit_price: 14.9 });
  assert.equal(r.price_synced, 1, 'eine Produktionsposition synchronisiert');
  const deliveries = await api('/api/deliveries');
  const d = await api(`/api/deliveries/${deliveries[0].id}`);
  assert.equal(d.items.find(i => i.description === 'Deckel PA12').unit_price, 14.9);
});

test('Rabatt: Auftrag → Produktion, beim Erzeugen und bei späteren Änderungen', async () => {
  const k = await api('/api/customers', 'POST', { name: 'Rabatt AG' });
  const o = await api('/api/orders', 'POST', { title: 'Rabatt', customer_id: k.id, discount_pct: 5 });
  const oi = await api(`/api/orders/${o.id}/items`, 'POST', { description: 'Halter', quantity: 2, unit: 'Stk', unit_price: 100, discount_pct: 10 });
  const d = await api(`/api/orders/${o.id}/to-delivery`, 'POST', {});
  let dd = await api(`/api/deliveries/${d.id}`);
  assert.strictEqual(dd.discount_pct, 5, 'Auftragsrabatt übernommen');
  assert.deepStrictEqual([dd.items[0].discount_pct, dd.items[0].net_price], [10, 85.5], 'Positionsrabatt: 100 × 0.9 × 0.95');

  // Nachträglich angepasst: Auftrag und Position
  const full = await api(`/api/orders/${o.id}`);
  await api(`/api/orders/${o.id}`, 'PUT', { ...full, discount_pct: 20 });
  await api(`/api/order-items/${oi.id}`, 'PUT', { description: 'Halter', quantity: 2, unit: 'Stk', unit_price: 100, discount_pct: 0 });
  dd = await api(`/api/deliveries/${d.id}`);
  assert.deepStrictEqual([dd.discount_pct, dd.items[0].discount_pct, dd.items[0].net_price], [20, 0, 80]);
  assert.ok(dd.changelog === undefined || dd.changelog.some(e => /Rabatt/.test(e.details || '')), 'im Verlauf');

  // Bearbeiten in der Produktion lässt den Rabatt stehen; Summe beim Kunden mit Rabatt
  await api(`/api/order-items/${oi.id}`, 'PUT', { description: 'Halter', quantity: 2, unit: 'Stk', unit_price: 100, discount_pct: 10 });
  await api(`/api/delivery-items/${dd.items[0].id}`, 'PUT', { description: 'Halter', quantity: 2, unit: 'Stk', unit_price: 100, notes: 'x' });
  dd = await api(`/api/deliveries/${d.id}`);
  assert.strictEqual(dd.items[0].discount_pct, 10);
  const kunde = await api(`/api/customers/${k.id}`);
  assert.strictEqual(+kunde.deliveries[0].total.toFixed(2), 144, '2 × 100 × 0.9 × 0.8');

  // Auftrag löschen: der Produktionsauftrag bleibt, ohne Auftrag, mit seinem Rabatt
  const del = await api(`/api/orders/${o.id}`, 'DELETE');
  assert.strictEqual(del.deliveries_kept, 1);
  dd = await api(`/api/deliveries/${d.id}`);
  assert.deepStrictEqual([dd.order_id, dd.items[0].order_item_id, dd.items[0].net_price], [null, null, 72]);
  await api(`/api/deliveries/${d.id}`, 'DELETE');
});

test('Bon: Quittung im Auftrag mit Rabatten und MwSt., Produktions-Bons mit oder ohne Preise', async () => {
  await api('/api/settings', 'PUT', { company_name: 'Werkstatt', hourly_rate: '' });
  const o = await api('/api/orders', 'POST', { title: 'Bon', customer_name_free: 'Laufkundschaft', discount_pct: 10, include_tax: 1, tax_rate: 8.1 });
  const proj = await api('/api/projects', 'POST', { name: 'Bon' });
  const teil = await api(`/api/projects/${proj.id}/items`, 'POST', { name: 'Spritzenhalter', item_type: 'prt' });
  // So belegt die Oberfläche die Beschreibung vor, wenn ein Item gewählt wird
  await api(`/api/orders/${o.id}/items`, 'POST', { item_id: teil.id, description: `${teil.item_number} – Halter`, quantity: 2, unit: 'pcs', unit_price: 50, discount_pct: 20 });
  await api(`/api/orders/${o.id}/items`, 'POST', { description: 'Deckel', quantity: 1, unit: 'pcs', unit_price: 20 });
  const bon = (await api('/api/print-receipt-order', 'POST', { order_id: o.id, preview: true })).preview;
  // 2 × 50 = 100, −20 % = 80; + 20 = 100; −10 % = 90; MwSt. 8.1 % = 7.29; Total 97.29 → 97.25
  for (const line of [/Werkstatt/, /Laufkundschaft/, new RegExp(`Auftrag ${o.number}`), /2 Stk x 50\.00 +100\.00/,
    /Rabatt 20% +-20\.00/, /Zwischentotal +100\.00/, /Rabatt 10% +-10\.00/, /MwSt\. 8\.1% +7\.29/, /Total CHF 97\.25/])
    assert.match(bon, line);
  assert.strictEqual(bon.split(teil.item_number).length - 1, 1, 'Nummer nur einmal');
  assert.match(bon, new RegExp(`${teil.item_number}\\nHalter\\n`));
  await assert.rejects(api('/api/print-receipt-order', 'POST', { order_id: 999999, preview: true }), /HTTP 404/);

  const d = await api(`/api/orders/${o.id}/to-delivery`, 'POST', {});
  const zettel = () => api('/api/print-receipt-delivery', 'POST', { delivery_id: d.id, preview: true }).then(r => r.preview);
  const mitPreis = await zettel();
  // Wie der Bon im Auftrag: Positionsrabatt unter der Zeile, Auftragsrabatt unten (ohne MwSt.)
  assert.match(mitPreis, /2 Stk +CHF 100\.00\n +Rabatt 20% +-20\.00\n[\s\S]*1 Stk +CHF 20\.00\n[\s\S]*Zwischentotal +CHF 100\.00\nRabatt 10% +-10\.00\n +Total CHF 90\.00/);
  assert.match(mitPreis, /Spritzenhalter/, 'Name des Items, Nummer in eigener Zeile');
  const kurz = (await api('/api/print-receipt', 'POST', { delivery_item_id: (await api(`/api/deliveries/${d.id}`)).items[0].id, mode: 'short', preview: true })).preview;
  assert.match(kurz, /2 Stk +CHF 100\.00\n +Rabatt 20% +-20\.00\nRabatt 10% +-8\.00\n[\s\S]*Total CHF 72\.00/, 'Kurzbeleg: beide Rabatte, Total');
  // „Alle mit Parametern“: Druckparameter unter jeder Position, „Alle kurz“ ohne
  const p0 = (await api(`/api/deliveries/${d.id}`)).items[0];
  await api(`/api/delivery-items/${p0.id}`, 'PUT', { item_id: p0.item_id, description: p0.description, quantity: p0.quantity, unit: p0.unit,
    unit_price: p0.unit_price, position: p0.position, print_settings_json: JSON.stringify({ layer_height: '0.2', fill_density: '15%' }) });
  const alle = mode => api('/api/print-receipt-delivery', 'POST', { delivery_id: d.id, mode, preview: true }).then(r => r.preview);
  assert.match(await alle('full'), /2 Stk +CHF 100\.00\n +Rabatt 20% +-20\.00\nSchicht mm +0\.2\nInfill +15%\n-+\n/);
  assert.ok(!/Schicht mm/.test(await alle('short')), 'kurz ohne Parameter');
  await api('/api/settings', 'PUT', { receipt_production_prices: '0' });
  const lauf = await zettel();
  assert.ok(!/CHF/.test(lauf), 'Laufzettel ohne Preise');
  assert.match(lauf, /Spritzenhalter \(\w+-\d+\)\n2 Stk\n/);
  const pos = (await api(`/api/deliveries/${d.id}`)).items[0];
  assert.ok(!/CHF/.test((await api('/api/print-receipt', 'POST', { delivery_item_id: pos.id, mode: 'short', preview: true })).preview));
  assert.match((await api('/api/print-receipt-order', 'POST', { order_id: o.id, preview: true })).preview, /Total CHF 97\.25/,
    'im Auftrag immer mit Preisen');
  await api('/api/settings', 'PUT', { receipt_production_prices: '1' });
  await api(`/api/orders/${o.id}`, 'DELETE');
  await api(`/api/deliveries/${d.id}`, 'DELETE');
  await api(`/api/projects/${proj.id}`, 'DELETE');
});

test('Ausgaben: Bestellungen ab „Bestellt“, Lager direkt mit Preis, nichts doppelt', async () => {
  const lf = await api('/api/suppliers', 'POST', { name: 'Filament GmbH' });
  const pla = await api('/api/raw-materials', 'POST', { name: 'PLA Schwarz', unit: 'pcs' });
  const inv = await api('/api/inventory', 'POST', { name: 'Kugellager 608', category: 'hardware' });
  const po = async (status, date, items) => {
    const p = await api('/api/purchase-orders', 'POST', { supplier_id: lf.id, order_date: date });
    for (const it of items) await api(`/api/purchase-orders/${p.id}/items`, 'POST', it);
    if (status !== 'DRAFT') await api(`/api/purchase-orders/${p.id}/status`, 'PUT', { status: status === 'RECEIVED' ? 'ORDERED' : status });
    if (status === 'RECEIVED') await api(`/api/purchase-orders/${p.id}/status`, 'PUT', { status: 'RECEIVED' });
    return p;
  };
  const erhalten = await po('RECEIVED', '2019-03-10', [
    { description: 'PLA Schwarz 1 kg', quantity: 4, unit: 'pcs', unit_price: 25, raw_material_id: pla.id },
    { description: 'Kugellager 608', quantity: 10, unit: 'pcs', unit_price: 1.5, inventory_item_id: inv.id },
  ]);
  await po('ORDERED', '2019-05-02', [{ description: 'Versand', quantity: 1, unit_price: 9 }, { description: 'Muster', quantity: 2 }]);
  await po('DRAFT', '2019-05-03', [{ description: 'Geplant', quantity: 1, unit_price: 50 }]);
  await po('CANCELLED', '2019-05-04', [{ description: 'Storniert', quantity: 1, unit_price: 70 }]);
  await po('ORDERED', '2018-03-01', [{ description: 'Vorjahr', quantity: 1, unit_price: 80 }]);

  const c = await api('/api/purchasing/costs?from=2019-01-01&to=2019-12-31');
  // 4 × 25 + 10 × 1.5 + 9 — der Wareneingang des Filaments zählt nicht ein zweites Mal
  assert.deepStrictEqual([c.total, c.open, c.orders, c.unpriced, c.previous], [124, 9, 2, 1, 80]);
  assert.deepStrictEqual(c.categories.map(k => [k.category, k.amount]), [['raw', 100], ['hardware', 15], ['other', 9]]);
  assert.deepStrictEqual(c.suppliers.map(x => [x.name, x.amount]), [['Filament GmbH', 124]]);
  assert.deepStrictEqual(c.months.map(m => [m.month, m.amount]), [['2019-03', 115], ['2019-05', 9]]);
  assert.ok(c.drafts.count >= 1 && c.drafts.amount >= 50, 'Entwürfe separat');
  assert.strictEqual(c.lines.find(l => l.po_id === erhalten.id && l.category === 'raw').status, 'RECEIVED');
  assert.ok(!c.lines.some(l => /Storniert|Geplant/.test(l.description)));

  // Direkt im Lager mit Preis gebucht: zählt, als eigene Quelle
  await api(`/api/raw-materials/${pla.id}/adjust`, 'POST', { qty: 2, type: 'in', unit_price: 22, notes: 'Messe-Kauf' });
  await api(`/api/raw-materials/${pla.id}/adjust`, 'POST', { qty: 1, type: 'in', notes: 'ohne Preis' });
  const today = new Date().toISOString().slice(0, 10);
  const h = await api(`/api/purchasing/costs?from=${today}&to=${today}`);
  const direkt = h.lines.filter(l => l.source === 'stock' && l.description === 'PLA Schwarz');
  assert.deepStrictEqual(direkt.map(l => [l.amount, l.note]), [[44, 'Messe-Kauf']]);
  assert.ok(h.suppliers.some(x => x.stock && x.amount >= 44));
  assert.ok((await api('/api/purchasing/costs')).total >= 124 + 80 + 44, 'ohne Zeitraum: alles');
});

test('Rohmaterial: Lots zuerst die aktiven, dann die leeren — je chronologisch nach dem Eingang', async () => {
  const rm = await api('/api/raw-materials', 'POST', { name: 'PETG Lot-Reihenfolge', unit: 'pcs' });
  for (const lot of ['L-1', 'L-2', 'L-3']) await api(`/api/raw-materials/${rm.id}/adjust`, 'POST', { qty: 2, type: 'in', lot_number: lot });
  await api(`/api/raw-materials/${rm.id}/adjust`, 'POST', { qty: 2, type: 'out', lot_number: 'L-1' });   // leer
  await api(`/api/raw-materials/${rm.id}/adjust`, 'POST', { qty: 1, type: 'out', lot_number: 'L-3' });   // zuletzt bewegt
  const m = (await api('/api/raw-materials')).find(x => x.id === rm.id);
  assert.deepStrictEqual(m.lots.map(l => [l.lot_number, l.remaining_qty]), [['L-2', 2], ['L-3', 1], ['L-1', 0]],
    'eine Abbuchung schiebt ein Lot nicht nach vorn');
});

test('Zahlung: Kundenrechnung mit Fälligkeit aus den Zahlungsbedingungen, bezahlt oder offen', async () => {
  const day = (n = 0) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv-SE'); };
  const o = await api('/api/orders', 'POST', { title: 'Zahlung', customer_name_free: 'Kunde', payment_terms: '10 Tage netto', include_tax: 1, tax_rate: 10 });
  await api(`/api/orders/${o.id}/items`, 'POST', { description: 'Teil', quantity: 2, unit_price: 50 });
  await api(`/api/orders/${o.id}/status`, 'PUT', { status: 'INVOICED' });
  let a = await api(`/api/orders/${o.id}`);
  assert.deepStrictEqual([a.invoice_date, a.due_date, a.paid_at, a.invoice_total], [day(), day(10), null, 110], 'heute fakturiert, in 10 Tagen fällig, mit MwSt.');
  let p = await api('/api/payments');
  assert.ok(p.receivable.some(r => r.id === o.id && r.total === 110));

  // Überfällig, dann bezahlt — ein zweites Fakturieren ändert die Daten nicht
  await api(`/api/orders/${o.id}/payment`, 'PUT', { due_date: day(-3) });
  p = await api('/api/payments');
  assert.ok(p.receivable_overdue >= 110);
  await assert.rejects(api(`/api/orders/${o.id}/payment`, 'PUT', { paid_at: 'gestern' }), /HTTP 400/);
  await api(`/api/orders/${o.id}/payment`, 'PUT', { paid_at: day() });
  await api(`/api/orders/${o.id}/status`, 'PUT', { status: 'INVOICED' });
  a = await api(`/api/orders/${o.id}`);
  assert.deepStrictEqual([a.due_date, a.paid_at], [day(-3), day()]);
  assert.ok(!(await api('/api/payments')).receivable.some(r => r.id === o.id), 'bezahlt: nicht mehr offen');
  assert.ok((await api('/api/dashboard')).payments, 'auf dem Dashboard');
  assert.ok(a.changelog === undefined || a.changelog.some(e => e.action === 'Zahlung'), 'im Verlauf');

  // Frist: „sofort“ → heute, nichts Erkennbares → 30 Tage
  for (const [terms, n] of [['sofort zahlbar', 0], ['', 30], ['Zahlbar innert 45 Tagen', 45]]) {
    const x = await api('/api/orders', 'POST', { title: 'Frist', payment_terms: terms });
    await api(`/api/orders/${x.id}/status`, 'PUT', { status: 'INVOICED' });
    assert.strictEqual((await api(`/api/orders/${x.id}`)).due_date, day(n), terms || '(leer)');
    await api(`/api/orders/${x.id}`, 'DELETE');
  }
  await api(`/api/orders/${o.id}`, 'DELETE');
});

test('Kennzahlen: Umsatz netto, Einkauf, Arbeitszeit, Kunden, Zahlungsdauer, Angebote', async () => {
  // Alles im Jahr 2015, damit andere Tests die Zahlen nicht verschieben
  const today = new Date().toLocaleDateString('sv-SE');
  const prevRate = (await api('/api/settings')).hourly_rate ?? '';
  await api('/api/settings', 'PUT', { hourly_rate: '25' });
  const a = await api('/api/customers', 'POST', { name: 'Kennzahl A' });
  const o1 = await api('/api/orders', 'POST', { title: 'KZ 1', customer_id: a.id, include_tax: 1, tax_rate: 10, discount_pct: 10 });
  await api(`/api/orders/${o1.id}/items`, 'POST', { description: 'Teil', quantity: 2, unit_price: 125 });   // 250 − 10 % = 225 netto
  await api(`/api/orders/${o1.id}/status`, 'PUT', { status: 'CONFIRMED' });
  await api(`/api/orders/${o1.id}/status`, 'PUT', { status: 'INVOICED' });
  await api(`/api/orders/${o1.id}/payment`, 'PUT', { invoice_date: '2015-03-10', due_date: '2015-04-09', paid_at: '2015-03-20' });
  const o2 = await api('/api/orders', 'POST', { title: 'KZ 2', customer_name_free: 'Laufkunde' });
  await api(`/api/orders/${o2.id}/items`, 'POST', { description: 'Teil', quantity: 1, unit_price: 75 });
  await api(`/api/orders/${o2.id}/status`, 'PUT', { status: 'INVOICED' });
  await api(`/api/orders/${o2.id}/payment`, 'PUT', { invoice_date: '2015-05-05', due_date: '2015-06-04' });
  const po = await api('/api/purchase-orders', 'POST', { supplier_name_free: 'KZ Lieferant', order_date: '2015-03-01' });
  await api(`/api/purchase-orders/${po.id}/items`, 'POST', { description: 'Filament', quantity: 2, unit_price: 30 });
  await api(`/api/purchase-orders/${po.id}/status`, 'PUT', { status: 'ORDERED' });
  const te = await api('/api/time-entries', 'POST', { order_id: o2.id, date: '2015-03-02', hours: 4, billable: 0 });
  // Angebote: eins angenommen, eins abgelehnt (heute entschieden)
  const q1 = await api('/api/orders', 'POST', { title: 'KZ Angebot 1', status: 'QUOTE' });
  const q2 = await api('/api/orders', 'POST', { title: 'KZ Angebot 2', status: 'QUOTE' });
  await api(`/api/orders/${q1.id}/status`, 'PUT', { status: 'CONFIRMED' });
  await api(`/api/orders/${q2.id}/status`, 'PUT', { status: 'DECLINED' });

  const k = await api('/api/kpi?from=2015-01-01&to=2015-12-31');
  assert.deepStrictEqual([k.result.revenue, k.result.invoices, k.result.purchases, k.result.gross, k.result.labor, k.result.operating],
    [300, 2, 60, 240, 100, 140], 'netto ohne MwSt., nach Rabatt; Einkauf wie Ausgaben; 4 h × 25');
  assert.strictEqual(k.months.length, 12);
  assert.deepStrictEqual(k.months[2], { month: '2015-03', revenue: 225, purchases: 60 });
  assert.deepStrictEqual(k.customers.top.map(c => [c.name, c.revenue]), [['Kennzahl A', 225], ['Laufkunde', 75]]);
  assert.strictEqual(k.customers.top_share, 75);
  assert.deepStrictEqual([k.money.pay_days, k.money.paid_count, k.money.paid_late], [10, 1, 0]);
  assert.ok(k.money.receivable_overdue >= 75, 'KZ 2 ist überfällig');
  assert.deepStrictEqual([k.time.hours, k.time.billable_pct, k.time.revenue_per_hour], [4, 0, 75]);
  assert.deepStrictEqual(k.previous, { revenue: 0, purchases: 0, labor: 0, gross: 0, intake: 0 }, 'Vorjahr 2014');
  assert.strictEqual(k.result.gross_pct, 80);

  // Eingang und Angebote zählen am Tag der Bestätigung bzw. Entscheidung
  const t = await api(`/api/kpi?from=${today}&to=${today}`);
  assert.ok(t.sales.intake >= 225 && t.sales.intake_count >= 2, 'KZ 1 und das angenommene Angebot');
  assert.ok(t.sales.quotes_won >= 1 && t.sales.quotes_lost >= 1);
  assert.ok(t.sales.in_work.count >= 1, 'angenommenes Angebot ist in Arbeit');
  // Ohne Zeitraum: kein Vorjahr, ungültige Daten werden ignoriert
  const all = await api('/api/kpi?from=gestern');
  assert.strictEqual(all.previous, null);
  assert.ok(all.result.revenue >= 300);

  await api(`/api/time-entries/${te.id}`, 'DELETE');
  for (const o of [o1, o2, q1, q2]) await api(`/api/orders/${o.id}`, 'DELETE');
  await api(`/api/purchase-orders/${po.id}`, 'DELETE');
  await api('/api/settings', 'PUT', { hourly_rate: prevRate });
});

test('Kunden: interne Stellen bleiben intern und zählen in den Kennzahlen nicht als Kunden', async () => {
  const today = new Date().toLocaleDateString('sv-SE');
  const newBefore = (await api(`/api/kpi?from=${today}&to=${today}`)).customers.new_count;
  const ext = await api('/api/customers', 'POST', { name: 'Extern KZ AG' });
  const int = await api('/api/customers', 'POST', { name: 'Werkstatt intern', internal: true });
  assert.deepStrictEqual([ext.internal, int.internal], [0, 1]);
  // Bearbeiten ohne das Feld lässt es stehen; ausdrücklich false setzt es zurück
  const body = { name: 'Werkstatt', email: '', phone: '', street: '', postal_code: '', city: 'Bern', country: '', notes: '' };
  await api(`/api/customers/${int.id}`, 'PUT', body);
  assert.strictEqual((await api('/api/customers')).find(c => c.id === int.id).internal, 1);
  assert.strictEqual((await api(`/api/customers/${int.id}`, 'PUT', { ...body, internal: false })).internal, 0);
  await api(`/api/customers/${int.id}`, 'PUT', { ...body, internal: true });
  assert.strictEqual((await api(`/api/kpi?from=${today}&to=${today}`)).customers.new_count, newBefore + 1, 'nur der externe ist neu');

  // Ein Jahr für sich, damit andere Tests nicht mitzählen
  const orders = [];
  for (const [cust, price, date] of [[ext, 100, '2013-02-01'], [int, 300, '2013-03-01']]) {
    const o = await api('/api/orders', 'POST', { title: 'Intern-Test', customer_id: cust.id });
    await api(`/api/orders/${o.id}/items`, 'POST', { description: 'Teil', quantity: 1, unit_price: price });
    await api(`/api/orders/${o.id}/status`, 'PUT', { status: 'INVOICED' });
    await api(`/api/orders/${o.id}/payment`, 'PUT', { invoice_date: date, due_date: date });
    orders.push(o);
  }
  const k = await api('/api/kpi?from=2013-01-01&to=2013-12-31');
  assert.strictEqual(k.result.revenue, 400, 'der Umsatz bleibt vollständig');
  assert.deepStrictEqual(k.customers.top.map(c => [c.name, c.revenue]), [['Extern KZ AG', 100]]);
  assert.deepStrictEqual([k.customers.active, k.customers.top_share], [1, 100]);

  for (const o of orders) await api(`/api/orders/${o.id}`, 'DELETE');
  for (const c of [ext, int]) await api(`/api/customers/${c.id}`, 'DELETE');
});

test('Kalkulation: Entwicklung pro Stück, Kosten pro Stück, Absatz und wann der Preis aufgeht', async () => {
  const prevRate = (await api('/api/settings')).hourly_rate ?? '';
  await api('/api/settings', 'PUT', { hourly_rate: '30' });
  const p = await api('/api/projects', 'POST', { name: 'Absatzprojekt' });
  const it = await api(`/api/projects/${p.id}/items`, 'POST', { name: 'Absatzteil', item_type: 'prt', default_price: 50 });
  const row = async () => (await api('/api/profit-overview')).find(i => i.id === it.id);

  // Ohne Zeit und Aufträge: Preis aus dem Artikel, nichts zu verteilen
  let r = await row();
  assert.deepStrictEqual([r.unit_price, r.unit_price_source, r.dev_hours, r.dev_cost, r.break_even_qty], [50, 'item', 0, null, null]);

  const te = await api('/api/time-entries', 'POST', { item_id: it.id, date: '2016-01-04', hours: 10 });
  const o = await api('/api/orders', 'POST', { title: 'Absatz' });
  await api(`/api/orders/${o.id}/items`, 'POST', { item_id: it.id, description: 'Absatzteil', quantity: 4, unit_price: 50, estimated_hours: 0.5 });
  r = await row();
  // 10 h × 30 = 300 Entwicklung auf 4 verkaufte Stück; Herstellkosten 0.5 h × 30 = 15
  assert.deepStrictEqual([r.dev_hours, r.dev_cost, r.sales_qty, r.dev_per_unit, r.unit_cost, r.full_unit_cost],
    [10, 300, 4, 75, 15, 90]);
  assert.strictEqual(r.break_even_qty, 9, '300 / (50 − 15) = 8.6 → 9 Stück');

  // Geplanter Absatz ersetzt die verkauften Stück
  await api(`/api/items/${it.id}/planned-qty`, 'PUT', { planned_qty: 20 });
  r = await row();
  assert.deepStrictEqual([r.planned_qty, r.sales_qty, r.dev_per_unit, r.full_unit_cost], [20, 20, 15, 30]);
  await assert.rejects(api(`/api/items/${it.id}/planned-qty`, 'PUT', { planned_qty: -3 }), /HTTP 400/);
  await api(`/api/items/${it.id}/planned-qty`, 'PUT', { planned_qty: '' });
  assert.strictEqual((await row()).sales_qty, 4, 'leer: wieder die verkauften');

  // Preis unter den Herstellkosten: geht nie auf
  await api(`/api/orders/${o.id}`, 'DELETE');
  const o2 = await api('/api/orders', 'POST', { title: 'Absatz billig' });
  await api(`/api/orders/${o2.id}/items`, 'POST', { item_id: it.id, description: 'Absatzteil', quantity: 1, unit_price: 10, estimated_hours: 0.5 });
  assert.strictEqual((await row()).break_even_qty, -1);

  await api(`/api/orders/${o2.id}`, 'DELETE');
  await api(`/api/time-entries/${te.id}`, 'DELETE');
  await api('/api/settings', 'PUT', { hourly_rate: prevRate });
});

test('Geslicte 3MF: Druckzeit, Filament, Teile pro Platte; effektive Herstellung in Produktion und Kalkulation', async () => {
  const AdmZip = require('adm-zip');
  const zipOf = files => { const z = new AdmZip(); for (const [n, c] of Object.entries(files)) z.addFile(n, Buffer.from(c)); return z.toBuffer(); };
  const objs = Array.from({ length: 8 }, (_, i) => `<object identify_id="${i + 1}" name="Halter" skipped="false" />`).join('\n');
  const sliced = zipOf({
    '3D/3dmodel.model': '<model/>',
    'Metadata/slice_info.config': `<?xml version="1.0" encoding="UTF-8"?><config><plate>
      <metadata key="index" value="1"/><metadata key="prediction" value="23400"/><metadata key="weight" value="184.00"/>
      ${objs}
      <filament id="1" type="PLA" color="#FFFFFF" used_m="50" used_g="150.00" />
      <filament id="2" type="PLA" color="#FF0000" used_m="11" used_g="34.00" />
    </plate><plate><metadata key="index" value="2"/><metadata key="prediction" value="0"/></plate></config>`,
  });
  const parse = async buf => {
    const f = new FormData(); f.append('file', new Blob([buf]), 'teil.3mf');
    const r = await fetch(`${BASE}/api/parse-3mf`, { method: 'POST', body: f });
    return { status: r.status, body: await r.json() };
  };
  let r = await parse(sliced);
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual([r.body.slice.print_h, r.body.slice.filament_g, r.body.slice.plates, r.body.slice.objects], [6.5, 184, 1, 8], 'leere Platte zählt nicht');
  assert.deepStrictEqual(r.body.slice.filaments.map(f => [f.color, f.grams]), [['#FFFFFF', 150], ['#FF0000', 34]]);
  // Ohne slice_info: Werte aus dem G-Code (PrusaSlicer-Schreibweise am Ende)
  r = await parse(zipOf({ 'Metadata/plate_1.gcode': 'G1 X0\n'.repeat(50) + '; filament used [g] = 20.5, 4.5\n; estimated printing time (normal mode) = 1h 30m 0s\n' }));
  assert.deepStrictEqual([r.body.slice.print_h, r.body.slice.filament_g, r.body.slice.objects, r.body.slice.filaments.length], [1.5, 25, null, 2]);
  assert.strictEqual((await parse(zipOf({ '3D/3dmodel.model': '<model/>' }))).status, 422, 'nicht geslict, keine Konfiguration');

  // An der Revision: pro Stück (Platte ÷ 8 Teile)
  const prevRate = (await api('/api/settings')).hourly_rate ?? '';
  await api('/api/settings', 'PUT', { hourly_rate: '60' });
  const p = await api('/api/projects', 'POST', { name: 'Slice-Projekt' });
  const it = await api(`/api/projects/${p.id}/items`, 'POST', { name: 'Slice-Halter', item_type: 'prt' });
  const rev = (await api(`/api/items/${it.id}`)).revisions[0];
  const up = new FormData(); up.append('file', new Blob([sliced]), 'halter.3mf');
  assert.ok((await fetch(`${BASE}/api/revisions/${rev.id}/datasets`, { method: 'POST', body: up })).ok);
  const ps = (await api(`/api/items/${it.id}`)).revisions[0].print_settings;
  assert.deepStrictEqual([ps.print_duration, ps.filament_weight_total], [0.813, 23]);

  // Produktion: effektive Werte für 40 Stück
  const pr = await api('/api/printers', 'POST', { name: 'Slice-P1S', cost_per_hour: 2 });
  const rm = await api('/api/raw-materials', 'POST', { name: 'PLA Slice', unit: 'pcs', weight_g: 1000 });
  await api(`/api/raw-materials/${rm.id}/adjust`, 'POST', { qty: 3, type: 'in', unit_price: 22, lot_number: 'S1' });
  const d = await api('/api/deliveries', 'POST', { title: 'Slice-Produktion' });
  const body = { item_id: it.id, description: 'Slice-Halter', quantity: 40, unit: 'pcs', raw_material_id: rm.id,
    print_settings_json: JSON.stringify({ print_settings_id: 'Slice-P1S' }) };
  const pos = await api(`/api/deliveries/${d.id}/items`, 'POST', { ...body, actual_print_h: '32.5', actual_filament_g: 920, actual_work_h: 2,
    actual_filaments: [{ type: 'PLA', color: '#FFFFFF', grams: 750 }, { type: 'PLA', color: '#FF0000', grams: 170 }] });
  let item = (await api(`/api/deliveries/${d.id}`)).items[0];
  // 920 g × 22/1000 + 32.5 h × 2 + 2 h × 60
  assert.deepStrictEqual([item.cost.actual, +item.cost.total.toFixed(2), item.actual_filaments.length], [true, 205.24, 2]);
  const usage = (await api(`/api/deliveries/${d.id}/material-usage`)).rows[0];
  assert.deepStrictEqual([usage.source, usage.grams_per_piece, usage.total_grams], ['Effektiv', 23, 920]);
  const k = (await api('/api/profit-overview')).find(i => i.id === it.id);
  assert.deepStrictEqual([k.cost_source, +k.avg_calc_cost.toFixed(4), k.actual_qty], ['actual', 5.131, 40]);

  // Ohne die Felder bleibt alles; leer löscht einen Wert
  await api(`/api/delivery-items/${pos.id}`, 'PUT', { ...body, notes: 'nur Notiz' });
  item = (await api(`/api/deliveries/${d.id}`)).items[0];
  assert.deepStrictEqual([item.actual_print_h, item.actual_filament_g, item.actual_work_h], [32.5, 920, 2]);
  await api(`/api/delivery-items/${pos.id}`, 'PUT', { ...body, actual_work_h: '' });
  item = (await api(`/api/deliveries/${d.id}`)).items[0];
  assert.strictEqual(item.actual_work_h, null);
  assert.ok(item.cost.actual, 'Druck und Filament bleiben effektiv');
  const hist = (await api(`/api/deliveries/${d.id}`)).changelog.map(c => c.action);
  assert.ok(hist.includes('Effektive Herstellung'), 'in der Historie');

  await api(`/api/deliveries/${d.id}`, 'DELETE');
  await api(`/api/printers/${pr.id}`, 'DELETE');
  await api('/api/settings', 'PUT', { hourly_rate: prevRate });
});

test('Menge im Auftrag geändert: die Produktion zieht nach, Reserve bleibt, geliefert bleibt', async () => {
  const o = await api('/api/orders', 'POST', { title: 'Mengen' });
  const li = await api(`/api/orders/${o.id}/items`, 'POST', { description: 'Mengenteil', quantity: 10, unit: 'pcs', unit_price: 5 });
  const d = await api(`/api/orders/${o.id}/to-delivery`, 'POST', {});
  const pos = async () => (await api(`/api/deliveries/${d.id}`)).items[0];
  const put = qty => api(`/api/order-items/${li.id}`, 'PUT', { description: 'Mengenteil', quantity: qty, unit: 'pcs', unit_price: 5 });
  assert.strictEqual((await pos()).quantity, 10);

  let r = await put(15);
  assert.deepStrictEqual(r.qty_synced.map(q => [q.number, q.from, q.to]), [[d.number, 10, 15]]);
  assert.strictEqual((await pos()).quantity, 15);
  assert.ok((await api(`/api/deliveries/${d.id}`)).changelog.some(c => /Menge 15|Menge 10 → 15/.test(c.details)), 'im Verlauf');

  // Reserve in der Produktion (17 statt 15): die Differenz kommt dazu, die Reserve bleibt
  const p = await pos();
  await api(`/api/delivery-items/${p.id}`, 'PUT', { description: p.description, quantity: 17, unit: 'pcs', unit_price: 5 });
  await put(20);
  assert.strictEqual((await pos()).quantity, 22);
  let ord = await api(`/api/orders/${o.id}`);
  assert.deepStrictEqual(ord.quantity_mismatch.map(m => [m.quantity, m.in_production, m.can_sync, m.target]), [[20, 22, true, d.number]]);
  // „Menge übernehmen“ gleicht an
  r = await api(`/api/orders/${o.id}/sync-quantities`, 'POST', { order_item_ids: [li.id] });
  assert.deepStrictEqual(r.synced.map(q => q.to), [20]);
  assert.deepStrictEqual((await api(`/api/orders/${o.id}`)).quantity_mismatch, []);

  // Geliefert: die Menge bleibt, der Auftrag meldet es
  await api(`/api/deliveries/${d.id}/status`, 'PUT', { status: 'DELIVERED' });
  r = await put(25);
  assert.deepStrictEqual([r.qty_synced, r.qty_blocked.map(b => b.reason)], [[], ['delivered']]);
  assert.strictEqual((await pos()).quantity, 20);
  ord = await api(`/api/orders/${o.id}`);
  assert.deepStrictEqual(ord.quantity_mismatch.map(m => [m.in_production, m.can_sync, m.blocked]), [[20, false, 'delivered']]);
  assert.deepStrictEqual((await api(`/api/orders/${o.id}/sync-quantities`, 'POST', {})).synced, []);

  await api(`/api/orders/${o.id}`, 'DELETE');
  await api(`/api/deliveries/${d.id}`, 'DELETE');   // bleibt sonst als neuster Produktionsauftrag stehen
});

test('Virtuelle Baugruppe: Freigeben fixiert die Positionen auf die aktuelle Revision', async () => {
  const prevChecks = (await api('/api/settings')).release_checks ?? '';
  await api('/api/settings', 'PUT', { release_checks: '' });
  const p = await api('/api/projects', 'POST', { name: 'Fahrzeuge' });
  const part = await api(`/api/projects/${p.id}/items`, 'POST', { name: 'Halter', item_type: 'prt' });
  const rev1 = (await api(`/api/items/${part.id}`)).revisions[0];
  await api(`/api/revisions/${rev1.id}/status`, 'PUT', { status: 'REL' });
  const mk = async (name, phantom) => {
    const a = await api(`/api/projects/${p.id}/items`, 'POST', { name, item_type: 'asm', phantom });
    const revId = (await api(`/api/items/${a.id}`)).revisions[0].id;
    await api(`/api/revisions/${revId}/bom`, 'POST', { child_item_id: part.id, quantity: 2 });
    return { a, revId };
  };
  const bomOf = async a => (await api(`/api/items/${a.id}`)).revisions[0].bom[0];
  const veh = await mk('Fahrzeug A', true);
  const normal = await mk('Gerät', false);

  const r = await api(`/api/revisions/${veh.revId}/status`, 'PUT', { status: 'REL' });
  assert.strictEqual(r.pinned, 1);
  assert.strictEqual((await bomOf(veh.a)).child_rev_id, rev1.id, 'auf rev1 fixiert');
  assert.ok((await api(`/api/items/${veh.a.id}`)).changelog.some(c => /Bei Freigabe fixiert: .* rev/.test(c.details || '')), 'im Verlauf');
  // Eine normale Baugruppe folgt weiter automatisch
  assert.strictEqual((await api(`/api/revisions/${normal.revId}/status`, 'PUT', { status: 'REL' })).pinned, 0);
  assert.strictEqual((await bomOf(normal.a)).child_rev_id, null);

  // Neue Revision des Teils: das Fahrzeug bleibt dokumentiert auf rev1
  await api(`/api/revisions/${rev1.id}/status`, 'PUT', { status: 'ECO', eco_reason: 'Verstärkt' });
  const rev2 = (await api(`/api/items/${part.id}`)).revisions.find(x => x.status === 'DFT');
  await api(`/api/revisions/${rev2.id}/status`, 'PUT', { status: 'REL' });
  const b = await bomOf(veh.a);
  assert.deepStrictEqual([b.child_rev_id, b.rev_outdated], [rev1.id, true]);
  await api('/api/settings', 'PUT', { release_checks: prevChecks });
});

test('Auftragsliste: Stand der Produktion, offene Konstruktion, was in der Produktion fehlt', async () => {
  const o = await api('/api/orders', 'POST', { title: 'Als Nächstes' });
  await api(`/api/orders/${o.id}/items`, 'POST', { description: 'Teil', quantity: 3, unit: 'pcs', unit_price: 10 });
  const row = async () => { const x = (await api('/api/orders')).find(r => r.id === o.id); return [x.deliveries, x.design_open, x.prod_items, x.missing_prod]; };
  assert.deepStrictEqual(await row(), [[], 0, 1, 0]);
  const d = await api(`/api/orders/${o.id}/to-delivery`, 'POST', {});
  await api(`/api/orders/${o.id}/items`, 'POST', { description: 'Nachgereicht', quantity: 1, unit: 'pcs', unit_price: 5 });
  await api(`/api/orders/${o.id}/items`, 'POST', { kind: 'design', description: 'Halter anpassen', quantity: 2, unit: 'h', unit_price: 0 });
  assert.deepStrictEqual(await row(), [[{ status: 'DRAFT', from_stock: 0 }], 1, 2, 1], 'nachgereichte Position fehlt in der Produktion');
  // dasselbe wie im Auftrag selbst
  assert.strictEqual((await api(`/api/orders/${o.id}`)).missing_in_production.length, 1);
  await api(`/api/deliveries/${d.id}`, 'DELETE');
  await api(`/api/orders/${o.id}/status`, 'PUT', { status: 'DRAFT' });
  await api(`/api/orders/${o.id}`, 'DELETE');
});

test('Rüstzeit einmal pro Position, Nachkalkulation: Plan, Produktion, effektiv', async () => {
  const prevRate = (await api('/api/settings')).hourly_rate ?? '';
  await api('/api/settings', 'PUT', { hourly_rate: '50' });
  const o = await api('/api/orders', 'POST', { title: 'Nachkalkulation' });
  await api(`/api/orders/${o.id}/items`, 'POST', { description: 'Serienteil', quantity: 10, unit: 'pcs', unit_price: 20,
    estimated_hours: 0.1, setup_hours: 2 });
  // 0.1 h × 50 = 5 pro Stück, Rüsten 2 h × 50 ÷ 10 Stück = 10 pro Stück
  const mc = (await api(`/api/orders/${o.id}`)).items[0].manufacturing_cost;
  assert.deepStrictEqual([mc.work, mc.setup, mc.total], [5, 10, 15]);

  let pc = await api(`/api/orders/${o.id}/post-calc`);
  assert.deepStrictEqual([pc.revenue, pc.lines[0].plan, pc.lines[0].actual, pc.lines[0].source, pc.final], [200, 150, 150, 'plan', false]);
  assert.deepStrictEqual([pc.plan_margin, pc.plan_margin_pct], [50, 25]);
  // Die Auftragsliste liefert nur Anzahl und Summe der Positionen
  const inList = (await api('/api/orders')).find(x => x.id === o.id);
  assert.deepStrictEqual([inList.item_count, inList.computed_total, inList.items], [1, 200, undefined]);
  // … und für „Als Nächstes“: Produktion, offene Konstruktion, was zu fertigen ist
  assert.deepStrictEqual([inList.deliveries, inList.design_open, inList.prod_items, inList.missing_prod], [[], 0, 1, 0]);

  // In der Produktion: Plan dort = 0.1 h × 10 + 2 h Rüsten = 3 h
  const d = await api(`/api/orders/${o.id}/to-delivery`, 'POST', {});
  pc = await api(`/api/orders/${o.id}/post-calc`);
  assert.deepStrictEqual([pc.lines[0].actual, pc.lines[0].source, pc.lines[0].deliveries], [150, 'production', [d.number]]);

  // Effektiv nur 1 h gebraucht, dazu 1 h am Auftrag gebucht
  const pos = (await api(`/api/deliveries/${d.id}`)).items[0];
  await api(`/api/delivery-items/${pos.id}`, 'PUT', { description: pos.description, quantity: 10, unit: 'pcs', unit_price: 20, actual_work_h: 1 });
  await api('/api/time-entries', 'POST', { order_id: o.id, date: '2026-01-05', hours: 1, billable: 0 });
  pc = await api(`/api/orders/${o.id}/post-calc`);
  assert.deepStrictEqual([pc.lines[0].actual, pc.lines[0].source, pc.time.actual_h, pc.time.actual], [50, 'actual', 1, 50]);
  assert.deepStrictEqual([pc.actual_cost, pc.margin, pc.margin_pct, pc.double_work], [100, 100, 50, true]);

  // Konstruktion ohne verknüpfte Zeit: Plan zählt auch bei den Ist-Kosten
  await api(`/api/orders/${o.id}/items`, 'POST', { kind: 'design', description: 'Halter anpassen', quantity: 2, unit: 'h', unit_price: 80 });
  pc = await api(`/api/orders/${o.id}/post-calc`);
  const dz = pc.design[0];
  assert.deepStrictEqual([dz.revenue, dz.plan, dz.actual, dz.source], [160, 100, 100, 'plan']);
  assert.deepStrictEqual([pc.revenue, pc.actual_cost], [360, 200]);

  await api(`/api/orders/${o.id}`, 'DELETE');
  await api(`/api/deliveries/${d.id}`, 'DELETE');
  await api('/api/settings', 'PUT', { hourly_rate: prevRate });
});

test('Bestellung: Lieferantenrechnung bezahlen, Belege anhängen, ansehen und löschen', async () => {
  const lf = await api('/api/suppliers', 'POST', { name: 'Beleg AG' });
  const po = await api('/api/purchase-orders', 'POST', { supplier_id: lf.id, order_date: '2019-06-01' });
  await api(`/api/purchase-orders/${po.id}/items`, 'POST', { description: 'Schrauben', quantity: 100, unit_price: 0.2 });
  await api(`/api/purchase-orders/${po.id}/status`, 'PUT', { status: 'ORDERED' });
  await api(`/api/purchase-orders/${po.id}/payment`, 'PUT', { supplier_invoice_no: ' RE-4711 ', due_date: '2019-07-01' });
  let p = await api('/api/payments');
  const offen = p.payable.find(x => x.id === po.id);
  assert.deepStrictEqual([offen.total, offen.supplier_invoice_no, offen.due_date], [20, 'RE-4711', '2019-07-01']);
  assert.ok(p.payable_overdue >= 20, 'Fälligkeit vorbei');
  const cost = (await api('/api/purchasing/costs?from=2019-06-01&to=2019-06-30')).lines.find(l => l.po_id === po.id);
  assert.deepStrictEqual([cost.paid_at, cost.due_date], [null, '2019-07-01'], 'in den Ausgaben');

  // Beleg anhängen, ansehen, herunterladen
  const form = new FormData();
  form.append('file', new Blob(['%PDF-1.4 Rechnung']), 'Rechnung RE-4711.pdf');
  const up = await fetch(`${BASE}/api/purchase-orders/${po.id}/files`, { method: 'POST', body: form });
  const f = await up.json();
  assert.strictEqual(f.original_name, 'Rechnung RE-4711.pdf');
  let det = await api(`/api/purchase-orders/${po.id}`);
  assert.deepStrictEqual(det.files.map(x => x.id), [f.id]);
  assert.strictEqual((await api('/api/purchase-orders')).find(x => x.id === po.id).file_count, 1);
  const view = await fetch(`${BASE}/api/purchase-order-files/${f.id}/view`);
  assert.deepStrictEqual([view.headers.get('content-type'), await view.text()], ['application/pdf', '%PDF-1.4 Rechnung']);
  assert.match((await fetch(`${BASE}/api/purchase-order-files/${f.id}/download`)).headers.get('content-disposition'), /attachment/);
  const form2 = new FormData();
  form2.append('file', new Blob(['x']), 'x.txt');
  assert.strictEqual((await fetch(`${BASE}/api/purchase-orders/999999/files`, { method: 'POST', body: form2 })).status, 404);

  // Bezahlt: nicht mehr offen
  await api(`/api/purchase-orders/${po.id}/payment`, 'PUT', { paid_at: '2019-06-20' });
  assert.ok(!(await api('/api/payments')).payable.some(x => x.id === po.id));

  // Beleg löschen: in den Papierkorb; Bestellung löschen nimmt die übrigen mit
  await api(`/api/purchase-order-files/${f.id}`, 'DELETE');
  assert.strictEqual((await fetch(`${BASE}/api/purchase-order-files/${f.id}/view`)).status, 404);
  assert.ok(fs.readdirSync(path.join(dataDir, 'papierkorb')).some(n => n === f.filename), 'im Papierkorb');
  const form3 = new FormData();
  form3.append('file', new Blob(['%PDF zwei']), 'Lieferschein.pdf');
  const f2 = await (await fetch(`${BASE}/api/purchase-orders/${po.id}/files`, { method: 'POST', body: form3 })).json();
  await api(`/api/purchase-orders/${po.id}`, 'DELETE');
  assert.ok(fs.readdirSync(path.join(dataDir, 'papierkorb')).includes(f2.filename), 'mit der Bestellung in den Papierkorb');
});

test('Bestellung bearbeiten: bis zum Wareneingang alles, danach Preis und Text, storniert nur Kopfdaten', async () => {
  const pla = await api('/api/raw-materials', 'POST', { name: 'PETG Blau', unit: 'pcs' });
  const po = await api('/api/purchase-orders', 'POST', { supplier_name_free: 'Händler', order_date: '2019-08-01' });
  const it = await api(`/api/purchase-orders/${po.id}/items`, 'POST', { description: 'PETG Blau', quantity: 2, unit: 'pcs', unit_price: 20, raw_material_id: pla.id });
  await api(`/api/purchase-orders/${po.id}/status`, 'PUT', { status: 'ORDERED' });

  // Bestellt: Positionen ändern, hinzufügen, entfernen
  await api(`/api/purchase-orders/${po.id}/items/${it.id}`, 'PUT', { description: 'PETG Blau 1 kg', quantity: 3, unit: 'Stk', unit_price: 20 });
  const extra = await api(`/api/purchase-orders/${po.id}/items`, 'POST', { description: 'Versand', quantity: 1, unit_price: 7 });
  await api(`/api/purchase-orders/${po.id}/items/${extra.id}`, 'DELETE');
  await api(`/api/purchase-orders/${po.id}/status`, 'PUT', { status: 'RECEIVED' });
  assert.strictEqual((await api('/api/raw-materials')).find(m => m.id === pla.id).stock_qty, 3, 'die geänderte Menge eingebucht');

  // Erhalten: Menge gesperrt, Preis und Text gehen — der Preis auch beim eingebuchten Material
  const url = `/api/purchase-orders/${po.id}/items/${it.id}`;
  await assert.rejects(api(url, 'PUT', { description: 'PETG Blau 1 kg', quantity: 5, unit: 'pcs', unit_price: 20 }), /HTTP 409/);
  await assert.rejects(api(`/api/purchase-orders/${po.id}/items`, 'POST', { description: 'Nachtrag', quantity: 1 }), /HTTP 409/);
  await assert.rejects(api(url, 'DELETE'), /HTTP 409/);
  const r = await api(url, 'PUT', { description: 'PETG Blau 1 kg (Rechnung)', quantity: 3, unit: 'Stk', unit_price: 18.5, notes: 'laut Rechnung' });
  assert.deepStrictEqual([r.description, r.unit_price, r.quantity], ['PETG Blau 1 kg (Rechnung)', 18.5, 3]);
  const prices = await api(`/api/raw-materials/${pla.id}/prices`);
  assert.deepStrictEqual(prices.map(p => p.unit_price), [18.5], 'Lot-Preis nachgeführt');
  const kopf = await api(`/api/purchase-orders/${po.id}`, 'PUT', { supplier_name_free: 'Händler GmbH', order_date: '2019-08-02', notes: 'korrigiert' });
  assert.deepStrictEqual([kopf.supplier_name, kopf.order_date], ['Händler GmbH', '2019-08-02'], 'Kopfdaten auch nach dem Wareneingang');
  const c = await api('/api/purchasing/costs?from=2019-08-01&to=2019-08-31');
  assert.strictEqual(c.total, 55.5, 'Ausgaben mit dem korrigierten Preis, ohne die entfernte Position');

  // Storniert: Positionen gesperrt
  const st = await api('/api/purchase-orders', 'POST', { supplier_name_free: 'X' });
  const sti = await api(`/api/purchase-orders/${st.id}/items`, 'POST', { description: 'Y', quantity: 1 });
  await api(`/api/purchase-orders/${st.id}/status`, 'PUT', { status: 'CANCELLED' });
  await assert.rejects(api(`/api/purchase-orders/${st.id}/items/${sti.id}`, 'PUT', { description: 'Z', quantity: 1 }), /HTTP 409/);
  await api(`/api/purchase-orders/${st.id}`, 'DELETE');
  await api(`/api/purchase-orders/${po.id}`, 'DELETE');
});

test('Normteil mit Hersteller; Normteil und Rohmaterial kennen ihre Bestellungen', async () => {
  const np = await api('/api/standard-parts', 'POST', { designation: 'ISO 7380 M4x8', manufacturer: ' Bossard ' });
  assert.strictEqual(np.manufacturer, 'Bossard');
  await api(`/api/standard-parts/${np.id}`, 'PUT', { designation: 'ISO 7380 M4x8 A2' });
  assert.strictEqual((await api('/api/standard-parts')).find(p => p.id === np.id).manufacturer, 'Bossard', 'ohne Feld bleibt er');
  const kopie = await api(`/api/standard-parts/${np.id}/clone`, 'POST', {});
  assert.strictEqual(kopie.manufacturer, 'Bossard', 'beim Duplizieren mit');
  assert.ok((await api('/api/standard-parts/export')).parts.some(p => p.manufacturer === 'Bossard'), 'im Export');

  const rm = await api('/api/raw-materials', 'POST', { name: 'ASA Weiss', unit: 'pcs' });
  const po = await api('/api/purchase-orders', 'POST', { supplier_name_free: 'Händler', order_date: '2019-09-01' });
  await api(`/api/purchase-orders/${po.id}/items`, 'POST', { description: 'Schraube', quantity: 200, unit_price: 0.03, std_part_id: np.id });
  await api(`/api/purchase-orders/${po.id}/items`, 'POST', { description: 'ASA 1 kg', quantity: 2, unit_price: 30, raw_material_id: rm.id });
  await api(`/api/purchase-orders/${po.id}/status`, 'PUT', { status: 'ORDERED' });
  await api(`/api/purchase-orders/${po.id}/status`, 'PUT', { status: 'RECEIVED' });

  const nl = await api(`/api/purchase-order-lines?std_part_id=${np.id}`);
  assert.deepStrictEqual(nl.map(l => [l.po_id, l.number, l.quantity, l.unit_price, l.supplier_name, l.status]), [[po.id, po.number, 200, 0.03, 'Händler', 'RECEIVED']]);
  assert.deepStrictEqual((await api(`/api/purchase-order-lines?raw_material_id=${rm.id}`)).map(l => l.po_id), [po.id]);
  await assert.rejects(api('/api/purchase-order-lines'), /HTTP 400/);
  // Buchung des Wareneingangs verlinkt die Bestellung; die Position kennt ihr Normteil
  const mov = await api(`/api/raw-materials/${rm.id}/movements`);
  assert.deepStrictEqual(mov.map(m => m.po_id), [po.id]);
  const det = await api(`/api/purchase-orders/${po.id}`);
  assert.strictEqual(det.items.find(i => i.std_part_id === np.id).sp_name, 'ISO 7380 M4x8 A2');
  await api(`/api/purchase-orders/${po.id}`, 'DELETE');
  await api(`/api/standard-parts/${kopie.id}`, 'DELETE');
});

test('Wareneingang: Lieferscheinkontrolle mit neuem Rohmaterial, Lots, Teillieferung', async () => {
  const altes = await api('/api/raw-materials', 'POST', { name: 'PETG Grau', unit: 'pcs' });
  const po = await api('/api/purchase-orders', 'POST', { supplier_name_free: 'Filamentladen', order_date: '2019-10-01' });
  const add = it => api(`/api/purchase-orders/${po.id}/items`, 'POST', it);
  const pla = await add({ description: 'PLA Schwarz 1 kg', quantity: 3, unit: 'pcs', unit_price: 25 });          // noch kein Rohmaterial
  const versand = await add({ description: 'Versand', quantity: 1, unit_price: 9 });
  const petg = await add({ description: 'PETG Grau 1 kg', quantity: 2, unit: 'pcs', unit_price: 28, raw_material_id: altes.id });
  await api(`/api/purchase-orders/${po.id}/status`, 'PUT', { status: 'ORDERED' });
  const url = `/api/purchase-orders/${po.id}/receive`;

  // Prüfungen vor dem Buchen: nichts halb
  await assert.rejects(api(url, 'POST', { lines: [{ id: pla.id, qty: 2, link: { type: 'new_rm', name: 'X' }, lots: [{ qty: 1, lot: 'A' }, { qty: 2, lot: 'B' }] }] }), /HTTP 400/);
  await assert.rejects(api(url, 'POST', { lines: [{ id: pla.id, qty: 2, link: { type: 'new_rm', name: ' ' } }] }), /HTTP 400/);
  assert.strictEqual((await api('/api/raw-materials')).some(m => m.name === 'X'), false);

  // Erste Lieferung: 2 von 3 PLA (neu angelegt, zwei Lots), Versand nicht ins Lager, PETG ganz
  let r = await api(url, 'POST', { delivery_note: 'LS-881', lines: [
    { id: pla.id, qty: 2, link: { type: 'new_rm', name: 'PLA Schwarz', material_type: 'PLA', color: 'Schwarz' }, lots: [{ qty: 1, lot: 'A1' }, { qty: 1, lot: 'A2' }] },
    { id: versand.id, qty: 1, link: { type: 'none' } },
    { id: petg.id, qty: 2, link: { type: 'rm', id: altes.id }, lots: [{ qty: 2, lot: 'B7' }] },
  ] });
  assert.strictEqual(r.status, 'ORDERED', 'Teillieferung: Rest bleibt offen');
  const plaItem = r.items.find(i => i.id === pla.id);
  assert.deepStrictEqual([plaItem.received_qty, !!plaItem.raw_material_id, plaItem.rm_name], [2, true, 'PLA Schwarz']);
  const neu = (await api('/api/raw-materials')).find(m => m.id === plaItem.raw_material_id);
  assert.deepStrictEqual([neu.stock_qty, neu.material_type, neu.color, neu.lot_number], [2, 'PLA', 'Schwarz', 'A2']);
  const mov = await api(`/api/raw-materials/${neu.id}/movements`);
  assert.deepStrictEqual(mov.map(m => [m.qty, m.lot_number, m.unit_price, m.po_id]).sort(), [[1, 'A1', 25, po.id], [1, 'A2', 25, po.id]]);
  assert.match(mov[0].notes, new RegExp(`Wareneingang ${po.number} · LS LS-881`));
  assert.strictEqual((await api('/api/raw-materials')).find(m => m.id === altes.id).stock_qty, 2);
  assert.ok(!r.items.find(i => i.id === versand.id).raw_material_id, 'Versand bleibt ohne Lager');
  assert.deepStrictEqual((await api(`/api/purchase-order-lines?raw_material_id=${neu.id}`)).map(l => l.po_id), [po.id], 'das neue Rohmaterial kennt die Bestellung');
  assert.strictEqual((await api('/api/purchasing/costs?from=2019-10-01&to=2019-10-31')).total, 75 + 9 + 56, 'Ausgaben ohne Doppelzählung');
  assert.strictEqual((await api('/api/purchase-orders')).find(x => x.id === po.id).received_qty, 5);

  // Sperren nach der Teillieferung
  const item = id => `/api/purchase-orders/${po.id}/items/${id}`;
  await assert.rejects(api(item(pla.id), 'PUT', { description: 'PLA', quantity: 1, unit: 'pcs', unit_price: 25 }), /HTTP 409/, 'nicht unter das Eingegangene');
  await assert.rejects(api(item(pla.id), 'DELETE'), /HTTP 409/);
  await assert.rejects(api(item(pla.id), 'PUT', { description: 'PLA', quantity: 3, unit: 'pcs', unit_price: 25, link: '' }), /HTTP 409/, 'Verknüpfung bleibt');
  await api(item(pla.id), 'PUT', { description: 'PLA Schwarz 1 kg', quantity: 3, unit: 'Stk', unit_price: 24 });
  assert.ok((await api(`/api/raw-materials/${neu.id}/movements`)).every(m => m.unit_price === 24), 'Preiskorrektur auch beim Eingegangenen');

  // Zweite Lieferung: das letzte PLA → erhalten
  r = await api(url, 'POST', { delivery_note: 'LS-902', lines: [{ id: pla.id, qty: 1, link: { type: 'keep' }, lots: [{ qty: 1, lot: 'A3' }] }] });
  assert.strictEqual(r.status, 'RECEIVED');
  assert.strictEqual((await api('/api/raw-materials')).find(m => m.id === neu.id).stock_qty, 3);
  await assert.rejects(api(url, 'POST', { lines: [] }), /HTTP 409/, 'nur bei bestellten');
  const log = (await api(`/api/purchase-orders/${po.id}`)).changelog;
  if (log) assert.ok(log.some(e => e.action === 'Teillieferung erhalten' && /LS LS-881/.test(e.details)), 'im Verlauf');
  await api(`/api/purchase-orders/${po.id}`, 'DELETE');
});

test('Wareneingang: abschliessen trotz Rest; Verknüpfung vorher änderbar', async () => {
  const rm = await api('/api/raw-materials', 'POST', { name: 'TPU Rot', unit: 'pcs' });
  const po = await api('/api/purchase-orders', 'POST', { supplier_name_free: 'X', order_date: '2019-11-01' });
  const it = await api(`/api/purchase-orders/${po.id}/items`, 'POST', { description: 'TPU', quantity: 4, unit: 'pcs', unit_price: 30 });
  await api(`/api/purchase-orders/${po.id}/status`, 'PUT', { status: 'ORDERED' });
  // Verknüpfung nachträglich setzen, solange nichts eingegangen ist
  await api(`/api/purchase-orders/${po.id}/items/${it.id}`, 'PUT', { description: 'TPU', quantity: 4, unit: 'pcs', unit_price: 30, link: 'rm:' + rm.id });
  assert.strictEqual((await api(`/api/purchase-orders/${po.id}`)).items[0].raw_material_id, rm.id);
  await assert.rejects(api(`/api/purchase-orders/${po.id}/items/${it.id}`, 'PUT', { description: 'TPU', quantity: 4, link: 'rm:999999' }), /HTTP 400/);
  const r = await api(`/api/purchase-orders/${po.id}/receive`, 'POST', { complete: true, lines: [{ id: it.id, qty: 3, link: { type: 'keep' } }] });
  assert.strictEqual(r.status, 'RECEIVED', 'abgeschlossen, das vierte kommt nicht');
  assert.strictEqual((await api('/api/raw-materials')).find(m => m.id === rm.id).stock_qty, 3);
  // Der alte Weg (Status direkt auf Erhalten) bucht nur noch Offenes
  const p2 = await api('/api/purchase-orders', 'POST', { supplier_name_free: 'Y' });
  await api(`/api/purchase-orders/${p2.id}/items`, 'POST', { description: 'TPU', quantity: 2, unit: 'pcs', raw_material_id: rm.id });
  await api(`/api/purchase-orders/${p2.id}/status`, 'PUT', { status: 'ORDERED' });
  await api(`/api/purchase-orders/${p2.id}/status`, 'PUT', { status: 'RECEIVED', lot_numbers: {} });
  assert.strictEqual((await api('/api/raw-materials')).find(m => m.id === rm.id).stock_qty, 5);
  assert.strictEqual((await api(`/api/purchase-orders/${p2.id}`)).items[0].received_qty, 2);
  await api(`/api/purchase-orders/${po.id}`, 'DELETE');
  await api(`/api/purchase-orders/${p2.id}`, 'DELETE');
});

test('Material: Auftrag → Produktion, Lot in der Position, Abzug mit dieser Lot, Lagerartikel aus Rohmaterial', async () => {
  const rm = await api('/api/raw-materials', 'POST', { name: 'PLA Blau', unit: 'pcs', weight_g: 1000 });
  await api(`/api/raw-materials/${rm.id}/adjust`, 'POST', { qty: 1, type: 'in', lot_number: 'L-OLD' });
  await api(`/api/raw-materials/${rm.id}/adjust`, 'POST', { qty: 2, type: 'in', lot_number: 'L-NEW' });
  const o = await api('/api/orders', 'POST', { title: 'Material' });
  await api(`/api/orders/${o.id}/items`, 'POST', { description: 'Halter', quantity: 4, unit: 'pcs', unit_price: 5, raw_material_id: rm.id });
  const d = await api(`/api/orders/${o.id}/to-delivery`, 'POST', {});
  let pos = (await api(`/api/deliveries/${d.id}`)).items[0];
  assert.strictEqual(pos.raw_material_id, rm.id, 'Rohmaterial aus dem Auftrag übernommen');

  // Lot in der Position wählen; ohne Feld bleibt sie beim Bearbeiten stehen
  const body = { description: 'Halter', quantity: 4, unit: 'pcs', unit_price: 5, raw_material_id: rm.id,
    print_settings_json: JSON.stringify({ _filament_weight: '50 g' }) };
  await api(`/api/delivery-items/${pos.id}`, 'PUT', { ...body, lot_number: 'L-NEW' });
  await api(`/api/delivery-items/${pos.id}`, 'PUT', { ...body, notes: 'blau' });
  pos = (await api(`/api/deliveries/${d.id}`)).items[0];
  assert.deepStrictEqual([pos.lot_number, pos.rm_name], ['L-NEW', 'PLA Blau']);
  const full = (await api('/api/print-receipt', 'POST', { delivery_item_id: pos.id, mode: 'full', preview: true })).preview;
  assert.match(full, /Rohmaterial +PLA Blau[\s\S]*Lot +L-NEW/, 'auf dem Vollbeleg');

  // Materialabzug: die Lot der Position ist vorbelegt; danach stehen Material und Lot fest
  const usage = await api(`/api/deliveries/${d.id}/material-usage`);
  assert.deepStrictEqual([usage.rows[0].lot_number, usage.rows[0].qty_to_deduct], ['L-NEW', 0.2], '4 × 50 g von 1000 g');
  await api(`/api/deliveries/${d.id}/consume-material`, 'POST', { consumptions: [{ raw_material_id: rm.id, qty: 0.2, lot_number: 'L-NEW', delivery_item_id: pos.id }] });
  await assert.rejects(api(`/api/delivery-items/${pos.id}`, 'PUT', { ...body, lot_number: 'L-OLD' }), /HTTP 409/);
  await assert.rejects(api(`/api/delivery-items/${pos.id}`, 'PUT', { ...body, raw_material_id: null }), /HTTP 409/);
  await api(`/api/delivery-items/${pos.id}`, 'PUT', { ...body, notes: 'nur Notiz', lot_number: 'L-NEW' });
  const trace = await api(`/api/raw-materials/${rm.id}/trace`);
  assert.deepStrictEqual(trace.map(t => [t.lot_number, t.delivery_id, t.delivery_item_id]), [['L-NEW', d.id, pos.id]], 'Verwendet in');

  // Lagerartikel aus diesem Rohmaterial, mit Lot
  const inv = await api('/api/inventory', 'POST', { name: 'Halter (Vorrat)', category: '3d_print', raw_material_id: rm.id, lot_number: 'L-OLD' });
  let det = await api(`/api/inventory/${inv.id}`);
  assert.deepStrictEqual([det.raw_material_id, det.lot_number, det.rm_name], [rm.id, 'L-OLD', 'PLA Blau']);
  await api(`/api/inventory/${inv.id}`, 'PUT', { name: 'Halter (Vorrat)', category: '3d_print', unit: 'pcs' });
  assert.strictEqual((await api(`/api/inventory/${inv.id}`)).lot_number, 'L-OLD', 'ohne Feld bleibt es');
  assert.deepStrictEqual((await api(`/api/raw-materials/${rm.id}/stock-items`)).map(x => [x.id, x.lot_number]), [[inv.id, 'L-OLD']]);
  await api(`/api/inventory/${inv.id}`, 'PUT', { name: 'Halter (Vorrat)', category: '3d_print', unit: 'pcs', raw_material_id: null, lot_number: 'X' });
  det = await api(`/api/inventory/${inv.id}`);
  assert.deepStrictEqual([det.raw_material_id, det.lot_number], [null, null], 'ohne Rohmaterial keine Lot-Nr.');
  await api(`/api/inventory/${inv.id}`, 'DELETE');
  await api(`/api/orders/${o.id}`, 'DELETE');
  await api(`/api/deliveries/${d.id}`, 'DELETE');
});

test('Produktionsauftrag: Geplant → In Produktion → Hergestellt; Geliefert kommt mit dem Auftrag', async () => {
  const o = await api('/api/orders', 'POST', { title: 'Status' });
  await api(`/api/orders/${o.id}/items`, 'POST', { description: 'Teil', quantity: 1, unit_price: 1 });
  const d1 = await api(`/api/orders/${o.id}/to-delivery`, 'POST', {});
  const d2 = await api(`/api/orders/${o.id}/to-delivery`, 'POST', {});   // Teillieferung
  assert.strictEqual(d1.status, 'DRAFT', 'neu: geplant');
  await api(`/api/deliveries/${d1.id}/status`, 'PUT', { status: 'PRODUCTION' });
  await api(`/api/deliveries/${d1.id}/status`, 'PUT', { status: 'READY' });
  assert.strictEqual((await api(`/api/deliveries/${d1.id}`)).status, 'READY');
  await assert.rejects(api(`/api/deliveries/${d1.id}/status`, 'PUT', { status: 'FERTIG' }), /HTTP 400/);

  // Auftrag geliefert: beide Produktionsaufträge mit, mit Lieferdatum
  const r = await api(`/api/orders/${o.id}/status`, 'PUT', { status: 'DELIVERED' });
  assert.deepStrictEqual(r.deliveries_delivered.map(x => x.id).sort(), [d1.id, d2.id].sort());
  for (const id of [d1.id, d2.id]) {
    const d = await api(`/api/deliveries/${id}`);
    assert.deepStrictEqual([d.status, !!d.delivery_date], ['DELIVERED', true]);
  }
  assert.deepStrictEqual((await api(`/api/orders/${o.id}/status`, 'PUT', { status: 'DELIVERED' })).deliveries_delivered, [], 'nur einmal');

  // Über „Bearbeiten“ ebenso
  const o2 = await api('/api/orders', 'POST', { title: 'Status 2' });
  const d3 = await api(`/api/orders/${o2.id}/to-delivery`, 'POST', {});
  const full = await api(`/api/orders/${o2.id}`);
  const e = await api(`/api/orders/${o2.id}`, 'PUT', { ...full, status: 'DELIVERED' });
  assert.deepStrictEqual(e.deliveries_delivered.map(x => x.id), [d3.id]);
  assert.strictEqual((await api(`/api/deliveries/${d3.id}`)).status, 'DELIVERED');
  for (const id of [d1.id, d2.id, d3.id]) await api(`/api/deliveries/${id}`, 'DELETE');
  await api(`/api/orders/${o.id}`, 'DELETE');
  await api(`/api/orders/${o2.id}`, 'DELETE');
});

test('Ablauf: fehlende Positionen, Liefertermin nachführen, Produktion des Auftrags weiterschalten', async () => {
  const o = await api('/api/orders', 'POST', { title: 'Ablauf', delivery_date: '2030-01-10' });
  const add = d => api(`/api/orders/${o.id}/items`, 'POST', { description: d, quantity: 1, unit_price: 1 });
  await add('Gehäuse'); await add('Deckel');
  const d1 = await api(`/api/orders/${o.id}/to-delivery`, 'POST', {});
  let ord = await api(`/api/orders/${o.id}`);
  assert.deepStrictEqual(ord.missing_in_production, [], 'alles in der Produktion');

  // Nach dem Anlegen hinzugefügt: fehlt — übernehmen, abhaken, oder eigener Produktionsauftrag
  const halter = await add('Halter');
  ord = await api(`/api/orders/${o.id}`);
  assert.deepStrictEqual(ord.missing_in_production.map(m => m.id), [halter.id]);
  await api(`/api/deliveries/${d1.id}/take-order-items`, 'POST', { order_item_ids: [halter.id] });
  assert.deepStrictEqual((await api(`/api/deliveries/${d1.id}`)).items.map(i => i.description), ['Gehäuse', 'Deckel', 'Halter']);
  const versand = await add('Versand');
  const montage = await add('Montage');
  await api(`/api/orders/${o.id}/skip-production`, 'POST', { order_item_ids: [versand.id] });
  ord = await api(`/api/orders/${o.id}`);
  assert.deepStrictEqual(ord.missing_in_production.map(m => m.id), [montage.id], 'Versand gehört nicht in die Produktion');
  const d2 = await api(`/api/orders/${o.id}/to-delivery`, 'POST', { order_item_ids: [montage.id] });
  assert.deepStrictEqual((await api(`/api/deliveries/${d2.id}`)).items.map(i => i.description), ['Montage'], 'nur die fehlende');
  assert.deepStrictEqual((await api(`/api/orders/${o.id}`)).missing_in_production, []);

  // Liefertermin: folgt, wo er noch der alte ist; ein eigener bleibt
  const dd2 = await api(`/api/deliveries/${d2.id}`);
  await api(`/api/deliveries/${d2.id}`, 'PUT', { ...dd2, delivery_date: '2030-02-01' });
  ord = await api(`/api/orders/${o.id}`);
  await api(`/api/orders/${o.id}`, 'PUT', { ...ord, delivery_date: '2030-01-20' });
  assert.strictEqual((await api(`/api/deliveries/${d1.id}`)).delivery_date, '2030-01-20');
  assert.strictEqual((await api(`/api/deliveries/${d2.id}`)).delivery_date, '2030-02-01');

  // Produktion des Auftrags weiterschalten: alle, die noch nicht so weit sind
  let r = await api(`/api/orders/${o.id}/production-status`, 'POST', { status: 'PRODUCTION' });
  assert.deepStrictEqual(r.changed.map(x => x.id).sort(), [d1.id, d2.id].sort());
  await api(`/api/deliveries/${d2.id}/status`, 'PUT', { status: 'READY' });
  r = await api(`/api/orders/${o.id}/production-status`, 'POST', { status: 'READY' });
  assert.deepStrictEqual(r.changed.map(x => x.id), [d1.id], 'der schon hergestellte bleibt');
  await assert.rejects(api(`/api/orders/${o.id}/production-status`, 'POST', { status: 'DELIVERED' }), /HTTP 400/);
  await api(`/api/deliveries/${d1.id}/status`, 'PUT', { status: 'DELIVERED' });
  await assert.rejects(api(`/api/deliveries/${d1.id}/take-order-items`, 'POST', {}), /HTTP 409/, 'geliefert: nichts mehr hinein');
  for (const id of [d1.id, d2.id]) await api(`/api/deliveries/${id}`, 'DELETE');
  await api(`/api/orders/${o.id}`, 'DELETE');
});

test('Nachbestellen: Rohmaterial auf dem Dashboard, Lieferant und Preis der letzten Bestellung, Preis aus dem Wareneingang', async () => {
  const lf = await api('/api/suppliers', 'POST', { name: 'Nachschub AG' });
  const lf2 = await api('/api/suppliers', 'POST', { name: 'Schraubenhandel' });
  const rm = await api('/api/raw-materials', 'POST', { name: 'PETG Orange', unit: 'pcs', min_qty: 2 });
  const sp = await api('/api/standard-parts', 'POST', { designation: 'DIN 912 M3x8', unit_price: 0.05 });
  const inv = await api('/api/inventory', 'POST', { name: 'Magnet 6x3', category: 'hardware', min_qty: 50, supplier_id: lf2.id, price_per_unit: 0.2 });

  // Erste Bestellung bei Nachschub AG: PETG und Schrauben, Preis der Schraube weicht ab
  const po = await api('/api/purchase-orders', 'POST', { supplier_id: lf.id, order_date: '2019-12-01' });
  const l1 = await api(`/api/purchase-orders/${po.id}/items`, 'POST', { description: 'PETG Orange 1 kg', quantity: 3, unit: 'pcs', unit_price: 27, raw_material_id: rm.id });
  const l2 = await api(`/api/purchase-orders/${po.id}/items`, 'POST', { description: 'Zylinderschraube M3x8', quantity: 500, unit: 'pcs', unit_price: 0.035, std_part_id: sp.id });
  await api(`/api/purchase-orders/${po.id}/status`, 'PUT', { status: 'ORDERED' });
  // Wareneingang: Preis ins Normteil übernehmen
  await api(`/api/purchase-orders/${po.id}/receive`, 'POST', { lines: [
    { id: l1.id, qty: 1, link: { type: 'keep' } },
    { id: l2.id, qty: 500, link: { type: 'keep' }, update_price: true } ], complete: true });
  assert.strictEqual((await api('/api/standard-parts')).find(x => x.id === sp.id).unit_price, 0.035, 'Stückpreis aus dem Einkauf');
  const invStd = (await api('/api/inventory')).find(x => x.std_part_id === sp.id);
  assert.strictEqual(invStd.price_per_unit, 0.035, 'auch der Lagerartikel des Normteils');

  // PETG unter Mindestbestand: auf dem Dashboard, noch nicht nachbestellt
  let low = (await api('/api/dashboard')).lowStock;
  assert.deepStrictEqual(low.filter(x => x.kind === 'rm' && x.id === rm.id).map(x => [x.stock_qty, x.min_qty, x.open_po]), [[1, 2, null]]);
  assert.ok(low.some(x => x.kind === 'inv' && x.id === inv.id), 'Lagerartikel weiterhin');

  // Nachbestellen: PETG und Schrauben → eine Bestellung bei Nachschub AG; Magnet → Schraubenhandel
  const r = await api('/api/purchase-orders/reorder', 'POST', { items: [{ kind: 'rm', id: rm.id }, { kind: 'std', id: sp.id }, { kind: 'inv', id: inv.id }] });
  assert.strictEqual(r.purchase_orders.length, 2);
  const neu = await api(`/api/purchase-orders/${r.purchase_orders.find(p => p.lines === 2).id}`);
  assert.deepStrictEqual([neu.status, neu.supplier_id], ['DRAFT', lf.id]);
  assert.deepStrictEqual(neu.items.map(i => [i.description, i.quantity, i.unit_price, i.raw_material_id, i.std_part_id]),
    [['PETG Orange 1 kg', 3, 27, rm.id, null], ['Zylinderschraube M3x8', 500, 0.035, null, sp.id]], 'wie die letzte Bestellung');
  const mag = await api(`/api/purchase-orders/${r.purchase_orders.find(p => p.lines === 1).id}`);
  assert.deepStrictEqual([mag.supplier_id, mag.items[0].quantity, mag.items[0].unit_price, mag.items[0].inventory_item_id], [lf2.id, 50, 0.2, inv.id],
    'ohne frühere Bestellung: Lieferant des Artikels, bis zum Mindestbestand');
  // Schon offen bestellt: übersprungen, auf dem Dashboard mit Bestellnummer — force bestellt trotzdem (in denselben Entwurf)
  const again = await api('/api/purchase-orders/reorder', 'POST', { items: [{ kind: 'rm', id: rm.id }] });
  assert.deepStrictEqual([again.purchase_orders.length, again.skipped[0].po.id], [0, neu.id]);
  low = (await api('/api/dashboard')).lowStock;
  assert.strictEqual(low.find(x => x.kind === 'rm' && x.id === rm.id).open_po.number, neu.number);
  const forced = await api('/api/purchase-orders/reorder', 'POST', { items: [{ kind: 'rm', id: rm.id, qty: 1 }], force: true });
  assert.deepStrictEqual(forced.purchase_orders.map(p => p.id), [neu.id], 'in den offenen Entwurf desselben Lieferanten');
  assert.strictEqual((await api(`/api/purchase-orders/${neu.id}`)).items.length, 3);
  for (const id of [po.id, neu.id, mag.id]) await api(`/api/purchase-orders/${id}`, 'DELETE');
});

test('Dashboard: Umsatz der letzten sechs Monate, Aufträge mit Stand der Produktion', async () => {
  const o = await api('/api/orders', 'POST', { title: 'Dash-Fortschritt' });
  await api(`/api/orders/${o.id}/items`, 'POST', { description: 'Teil', quantity: 2, unit_price: 10 });
  const d = await api(`/api/orders/${o.id}/to-delivery`, 'POST', {});
  await api(`/api/deliveries/${d.id}/status`, 'PUT', { status: 'PRODUCTION' });
  const dash = await api('/api/dashboard');
  assert.strictEqual(dash.revenueMonths.length, 6);
  const now = new Date(), m = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  assert.strictEqual(dash.revenueMonths.at(-1).month, m, 'der laufende Monat zuletzt');
  assert.ok(dash.revenueMonths.at(-1).total >= 20);
  const row = dash.openOrders.find(x => x.id === o.id);
  assert.deepStrictEqual(row.deliveries, [{ status: 'PRODUCTION' }]);
  const pd = dash.openDeliveries.find(x => x.id === d.id);
  assert.deepStrictEqual([pd.item_count, pd.order_number], [1, o.number]);
  await api(`/api/deliveries/${d.id}`, 'DELETE');
  await api(`/api/orders/${o.id}`, 'DELETE');
});

test('Preis-Sync: Produktion → Auftrag', async () => {
  const deliveries = await api('/api/deliveries');
  const d = await api(`/api/deliveries/${deliveries[0].id}`);
  const di = d.items.find(i => i.description === 'Grundplatte');
  const r = await api(`/api/delivery-items/${di.id}`, 'PUT',
    { description: di.description, quantity: di.quantity, unit: di.unit, unit_price: 27.5 });
  assert.equal(r.price_synced, 1, 'Auftragsposition synchronisiert');
  const order = await api(`/api/orders/${d.order_id}`);
  assert.equal(order.items.find(i => i.description === 'Grundplatte').unit_price, 27.5);
});

test('Lager: Zugang, Abgang mit Referenz, Bestand korrekt', async () => {
  const inv = await api('/api/inventory', 'POST', { name: 'Schraube M4', category: 'Normteil', unit: 'Stk', min_qty: 0 });
  await api(`/api/inventory/${inv.id}/movement`, 'POST', { type: 'in', qty: 50, notes: 'Anfangsbestand' });
  await api(`/api/inventory/${inv.id}/movement`, 'POST', { type: 'out', qty: 5, reference: 'AUF-2026-001' });
  await api(`/api/inventory/${inv.id}/movement`, 'POST', { type: 'out', qty: 2, reference: 'Ausschuss Montage' });
  const item = await api(`/api/inventory/${inv.id}`);
  assert.equal(item.stock_qty, 43);
  const refs = item.movements.map(m => m.reference);
  assert.ok(refs.includes('AUF-2026-001') && refs.includes('Ausschuss Montage'));
});

test('Lager: Korrektur setzt den Bestand und bucht die Differenz', async () => {
  const inv = await api('/api/inventory', 'POST', { name: 'Mutter M4', unit: 'Stk', min_qty: 0 });
  await api(`/api/inventory/${inv.id}/movement`, 'POST', { type: 'in', qty: 50 });
  await api(`/api/inventory/${inv.id}/movement`, 'POST', { type: 'adjust', qty: 42, notes: 'Inventur' });
  let item = await api(`/api/inventory/${inv.id}`);
  assert.equal(item.stock_qty, 42);
  assert.equal(item.movements.find(m => m.type === 'adjust').qty, -8);
  await api(`/api/inventory/${inv.id}/movement`, 'POST', { type: 'adjust', qty: 0 });
  item = await api(`/api/inventory/${inv.id}`);
  assert.equal(item.stock_qty, 0, 'Korrektur auf 0 ist erlaubt');
  await assert.rejects(api(`/api/inventory/${inv.id}/movement`, 'POST', { type: 'adjust', qty: 0 }), 'gleicher Bestand wird abgelehnt');
  await assert.rejects(api(`/api/inventory/${inv.id}/movement`, 'POST', { type: 'in', qty: -3 }), 'negative Menge wird abgelehnt');
});

// „Aus BOM kalkulieren“ im Auftrag: die Teile der Baugruppe kommen mit Menge
// und Kalkulationsdaten, jedes wird eine eigene Position — auch im Angebot.
test('Aus BOM kalkulieren: Teile einer Baugruppe werden Auftragspositionen', async () => {
  const p = await api('/api/projects', 'POST', { name: 'BOM-Kalkulation' });
  const teil = await api(`/api/projects/${p.id}/items`, 'POST', { name: 'Halter', item_type: 'prt' });
  const bg = await api(`/api/projects/${p.id}/items`, 'POST', { name: 'Gerät', item_type: 'asm' });
  const rev = (await api(`/api/items/${bg.id}`)).revisions.at(-1);
  await api(`/api/revisions/${rev.id}/bom`, 'POST', { child_item_id: teil.id, quantity: 3, unit: 'Stk' });

  const bom = await api(`/api/items/${bg.id}/bom-for-quote`);
  assert.deepStrictEqual(bom.map(b => [b.id, b.quantity]), [[teil.id, 3]]);
  assert.ok('manufacturing_cost' in bom[0], 'Kalkulationsdaten sind dabei');

  const o = await api('/api/orders', 'POST', { title: 'Angebot Gerät', status: 'QUOTE' });
  for (const b of bom) {
    await api(`/api/orders/${o.id}/items`, 'POST', { item_id: b.id, description: `${b.item_number} – ${b.name}`,
      quantity: b.quantity, unit: b.unit, unit_price: 4 });
  }
  const loaded = await api(`/api/orders/${o.id}`);
  assert.strictEqual(loaded.status, 'QUOTE');
  assert.deepStrictEqual(loaded.items.map(i => [i.item_id, i.quantity, i.unit_price]), [[teil.id, 3, 4]]);
  // Das frühere, eigene Angebotsmodul gibt es nicht mehr
  await assert.rejects(api('/api/quotes', 'POST', { title: 'alt' }), /HTTP 404/);
});

test('Auftrag löschen entfernt auch die Positionen', async () => {
  const o = await api('/api/orders', 'POST', { title: 'Löschtest' });
  await api(`/api/orders/${o.id}/items`, 'POST', { description: 'Wegwerf', quantity: 1, unit: 'Stk', unit_price: 1 });
  await api(`/api/orders/${o.id}`, 'DELETE');
  const r = await fetch(`${BASE}/api/orders/${o.id}`);
  assert.equal(r.status, 404);
});

test('Zeiterfassung: Von–Bis wird gespeichert, nur Dauer löscht die Uhrzeiten', async () => {
  const o = await api('/api/orders', 'POST', { title: 'Zeittest' });
  const te = await api('/api/time-entries', 'POST',
    { order_id: o.id, date: '2026-10-20', hours: 3.5, start_time: '08:00', end_time: '11:30', description: 'Montage' });
  assert.deepStrictEqual([te.hours, te.start_time, te.end_time], [3.5, '08:00', '11:30']);
  const upd = await api(`/api/time-entries/${te.id}`, 'PUT', { date: '2026-10-20', hours: 3, description: 'Montage' });
  assert.deepStrictEqual([upd.hours, upd.start_time, upd.end_time], [3, null, null], 'nur Dauer: keine Uhrzeiten mehr');
  const bad = await api('/api/time-entries', 'POST', { order_id: o.id, hours: 1, start_time: '8 Uhr', end_time: '09:00' });
  assert.deepStrictEqual([bad.start_time, bad.end_time], [null, null], 'ungültige Uhrzeit wird nicht gespeichert');
  assert.strictEqual((await api(`/api/time-entries?order_id=${o.id}`)).length, 2);
});

test('Drucker: Kosten und Name lassen sich nachträglich ändern', async () => {
  const pr = await api('/api/printers', 'POST', { name: 'MK4', cost_per_hour: 1.2 });
  const o = await api('/api/orders', 'POST', { title: 'Druckertest' });
  const pos = await api(`/api/orders/${o.id}/items`, 'POST', { description: 'Druck', quantity: 1, printer_name: 'MK4', estimated_print_hours: 2 });
  const upd = await api(`/api/printers/${pr.id}`, 'PUT', { name: 'MK4S', cost_per_hour: 2.5 });
  assert.deepStrictEqual([upd.name, upd.cost_per_hour], ['MK4S', 2.5]);
  const items = (await api(`/api/orders/${o.id}`)).items;
  assert.strictEqual(items.find(i => i.id === pos.id).printer_name, 'MK4S', 'Position folgt der Umbenennung');
  await assert.rejects(api(`/api/printers/${pr.id}`, 'PUT', { name: ' ', cost_per_hour: 1 }), /HTTP 400/);
  await api(`/api/orders/${o.id}`, 'DELETE');
  await api(`/api/printers/${pr.id}`, 'DELETE');
});

test('Lieferant: Website wird beim Anlegen gespeichert', async () => {
  const s = await api('/api/suppliers', 'POST', { name: 'Web GmbH', website: ' https://web.ch/ ' });
  assert.strictEqual(s.website, 'https://web.ch/');
  await api(`/api/suppliers/${s.id}`, 'DELETE');
});

test('plm.config: neue Datei enthält die Vorlage für den CAD-Pfad', () => {
  const cfg = fs.readFileSync(path.join(dataDir, 'plm.config'), 'utf8');
  assert.match(cfg, /^#\s+Windows: cad_path=C:\\Program Files\\/m);
  assert.ok(!/^cad_path=/m.test(cfg), 'nur als Kommentar');
});

test('Programmdateien: Browser fragt immer nach, lädt Unverändertes aber nicht neu', async () => {
  for (const f of ['/js/01-core.js', '/styles.css', '/']) {
    const r = await fetch(BASE + f);
    assert.strictEqual(r.headers.get('cache-control'), 'no-cache', `${f}: nach einem Update nie veraltet`);
    const etag = r.headers.get('etag');
    assert.ok(etag, `${f}: mit ETag`);
    // Wie der Browser beim Neuladen (fetch würde sonst selbst no-cache anhängen)
    const again = await fetch(BASE + f, { headers: { 'If-None-Match': etag, 'Cache-Control': 'max-age=0' } });
    assert.strictEqual(again.status, 304, `${f}: unverändert → 304 ohne Inhalt`);
  }
});

test('Firmenlogo: hochladen, abrufen, nicht in den Einstellungen, entfernen', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const form = new FormData();
  form.append('file', new Blob([png], { type: 'image/png' }), 'logo.png');
  const r = await fetch(`${BASE}/api/settings/logo`, { method: 'POST', body: form });
  assert.strictEqual(r.status, 200);
  const s = await r.json();
  assert.ok(s.company_logo_at, 'Version gesetzt');
  assert.ok(!('company_logo' in s) && !('company_logo' in await api('/api/settings')), 'Bilddaten nicht bei jedem Seitenstart');
  const logo = await fetch(`${BASE}/api/settings/logo`);
  assert.strictEqual(logo.headers.get('content-type'), 'image/png');
  assert.match(logo.headers.get('content-security-policy'), /sandbox/);
  assert.ok(Buffer.from(await logo.arrayBuffer()).equals(png));
  // Über die normalen Einstellungen lässt sich das Logo nicht setzen
  await api('/api/settings', 'PUT', { company_logo: 'data:text/html;base64,PHNjcmlwdD4=', company_logo_at: '1' });
  assert.ok(Buffer.from(await (await fetch(`${BASE}/api/settings/logo`)).arrayBuffer()).equals(png));
  assert.strictEqual((await api('/api/settings')).company_logo_at, s.company_logo_at);
  const txt = new FormData();
  txt.append('file', new Blob(['hallo'], { type: 'text/plain' }), 'x.txt');
  assert.strictEqual((await fetch(`${BASE}/api/settings/logo`, { method: 'POST', body: txt })).status, 400);
  assert.ok(!(await api('/api/settings/logo', 'DELETE')).company_logo_at);
  assert.strictEqual((await fetch(`${BASE}/api/settings/logo`)).status, 404, 'ohne Logo: Belege wie bisher');
});

test('Datei-Upload hinterlegt den Original-Dateinamen als Notiz', async () => {
  const p = await api('/api/projects', 'POST', { name: 'Uploadprojekt' });
  const item = await api(`/api/projects/${p.id}/items`, 'POST', { name: 'Uploadteil', item_type: 'part' });
  const detail = await api(`/api/items/${item.id}`);
  const revId = detail.revisions[0].id;
  const fd = new FormData();
  fd.append('file', new Blob(['solid test'], { type: 'application/octet-stream' }), 'Gehäuse-Deckel_v3.stl');
  const r = await fetch(`${BASE}/api/revisions/${revId}/datasets`, { method: 'POST', body: fd });
  assert.ok(r.ok, 'Upload erfolgreich');
  const ds = await r.json();
  assert.equal(ds.notes, 'Gehäuse-Deckel_v3.stl', 'Originalname (inkl. Umlaut) als Notiz');
  assert.notEqual(ds.original_name, 'Gehäuse-Deckel_v3.stl', 'Datei wurde auf Artikelnr_revX umbenannt');
});

test('Verkaufspreis: nach Freigabe änderbar, Protokoll mit alt → neu und Grund', async () => {
  const p = await api('/api/projects', 'POST', { name: 'Preisprojekt' });
  const item = await api(`/api/projects/${p.id}/items`, 'POST', { name: 'Zukaufteil', item_type: 'part', default_price: 12.5 });
  const revId = (await api(`/api/items/${item.id}`)).revisions[0].id;
  await api(`/api/revisions/${revId}/status`, 'PUT', { status: 'REV' });
  await api(`/api/revisions/${revId}/status`, 'PUT', { status: 'REL' });
  const base = { name: item.name, description: '', source_url: null, classification: item.classification, weight_g: null };
  await api(`/api/items/${item.id}`, 'PUT', { ...base, default_price: 14.8, price_reason: 'Zulieferer teurer' });
  const d = await api(`/api/items/${item.id}`);
  assert.strictEqual(d.default_price, 14.8);
  assert.strictEqual(d.revisions.length, 1, 'keine neue Revision');
  assert.strictEqual(d.revisions[0].status, 'REL');
  const pr = d.changelog.filter(c => c.action === 'Preis geändert');
  assert.deepStrictEqual(pr.map(c => c.details), ['rev1: VP 12.50 → 14.80 CHF · Zulieferer teurer']);
  assert.ok(!d.changelog.some(c => c.action === 'Geändert'), 'nur der Preis geändert → kein zusätzliches „Geändert“');
});

test('Hinweise: je Art speichern, bleiben bei anderen Änderungen, Lieferschein nur mit Kundenhinweis', async () => {
  const p = await api('/api/projects', 'POST', { name: 'Hinweisprojekt' });
  const item = await api(`/api/projects/${p.id}/items`, 'POST', { name: 'Halter', item_type: 'part' });
  const base = { name: 'Halter', description: '', source_url: null, classification: item.classification, weight_g: null, default_price: null };
  await api(`/api/items/${item.id}`, 'PUT', { ...base, hint_design: '  Nicht tragend  ', hint_production: 'Nur PETG', hint_customer: 'Max. 60 °C' });
  await api(`/api/items/${item.id}`, 'PUT', { ...base, notes: 'egal' });
  let d = await api(`/api/items/${item.id}`);
  assert.deepStrictEqual([d.hint_design, d.hint_production, d.hint_customer], ['Nicht tragend', 'Nur PETG', 'Max. 60 °C'],
    'getrimmt und ohne Feld im Request unverändert');

  const del = await api('/api/deliveries', 'POST', { title: 'Hinweis-Lieferung' });
  await api(`/api/deliveries/${del.id}/items`, 'POST', { item_id: item.id, description: 'Halter', quantity: 1, unit: 'Stk' });
  const pa = (await api(`/api/deliveries/${del.id}`)).items[0];
  assert.deepStrictEqual([pa.hint_production, pa.hint_customer], ['Nur PETG', 'Max. 60 °C']);
  assert.ok(!('hint_design' in pa), 'Konstruktionshinweis nicht im Produktionsauftrag');
  const ls = (await api(`/api/deliveries/${del.id}/delivery-data`)).items[0];
  assert.strictEqual(ls.hint_customer, 'Max. 60 °C');
  assert.ok(!('hint_design' in ls) && !('hint_production' in ls), 'interne Hinweise gehen nicht auf den Lieferschein');

  await api(`/api/items/${item.id}`, 'PUT', { ...base, hint_production: '' });
  d = await api(`/api/items/${item.id}`);
  assert.strictEqual(d.hint_production, null);
  const log = d.changelog.filter(c => /hinweis/.test(c.action)).map(c => [c.action, c.details]).sort();
  assert.deepStrictEqual(log, [
    ['Fertigungshinweis entfernt', 'Nur PETG'], ['Fertigungshinweis gesetzt', 'Nur PETG'],
    ['Konstruktionshinweis gesetzt', 'Nicht tragend'], ['Kundenhinweis gesetzt', 'Max. 60 °C']]);
});

// Eigener Port 3989 — die übrigen 399x gehören anderen Testdateien
test('Datenbank: nicht mehr verwendete Spalte important_note wird beim Start entfernt', async () => {
  const initSqlJs = require('sql.js');
  const SQL = await initSqlJs();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plm-test-'));
  // Bestehende Datenbank kopieren und die alte Spalte samt Wert hineinsetzen
  for (let i = 0; i < 30 && !fs.existsSync(path.join(dataDir, 'plm.db')); i++) await new Promise(r => setTimeout(r, 100));
  const old = new SQL.Database(fs.readFileSync(path.join(dataDir, 'plm.db')));
  old.run('ALTER TABLE items ADD COLUMN important_note TEXT');
  old.run("UPDATE items SET important_note='alt'");
  fs.writeFileSync(path.join(dir, 'plm.db'), Buffer.from(old.export()));
  const proc = spawn('node', [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PLM_DATA_DIR: dir, PLM_PORT: '3989', PLM_CONFIG: path.join(dir, 'plm.config') }, stdio: 'ignore' });
  try {
    for (let i = 0; i < 50; i++) {
      try { await fetch('http://127.0.0.1:3989/api/stats'); break; }
      catch { await new Promise(r => setTimeout(r, 200)); }
    }
    // Der Server speichert verzögert — beim Beenden schreibt er alles weg
    const exited = new Promise(r => proc.once('exit', r));
    proc.kill();
    await exited;
    const cols = new SQL.Database(fs.readFileSync(path.join(dir, 'plm.db')))
      .exec('PRAGMA table_info(items)')[0].values.map(r => r[1]);
    assert.ok(!cols.includes('important_note'), 'Spalte entfernt');
    assert.ok(cols.includes('hint_customer'), 'neue Spalten da');
  } finally {
    if (proc.exitCode === null && proc.signalCode === null) {
      const exited = new Promise(r => proc.once('exit', r));
      proc.kill();
      await exited;
    }
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
});

test('Automatisches Backup wurde beim Start angelegt', async () => {
  // Der Testserver startet mit leerer DB — Backup entsteht erst, wenn eine
  // plm.db existiert. Neustart-Szenario: Der erste Server endet (schreibt
  // dabei die DB und gibt die Sperre frei), ein zweiter startet im selben
  // DATA_DIR. Liefe der erste noch, wartete der zweite aufs Übernehmen.
  const exited = new Promise(r => serverProc.once('exit', r));
  serverProc.kill();
  await exited;
  assert.ok(fs.existsSync(path.join(dataDir, 'plm.db')), 'DB beim Beenden geschrieben');
  // Eigener Port: 3997 gehört workflow.test.js, das parallel laufen kann
  const proc = spawn('node', [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PLM_DATA_DIR: dataDir, PLM_PORT: '3994', PLM_CONFIG: path.join(dataDir, 'plm.config') },
    stdio: 'ignore',
  });
  try {
    for (let i = 0; i < 50; i++) {
      try { await fetch('http://127.0.0.1:3994/api/stats'); break; }
      catch { await new Promise(r => setTimeout(r, 200)); }
    }
    const backupDir = path.join(dataDir, 'backups');
    const today = new Date().toISOString().slice(0, 10);
    assert.ok(fs.existsSync(path.join(backupDir, `plm-${today}.db`)), 'Tagesbackup existiert');
  } finally {
    proc.kill();
  }
});

