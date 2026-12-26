// Tests für den Offertenrechner (src/kalkulation.js): ein Rechenweg für
// Angebot, Auftrag, Produktion und Nachkalkulation; Preisvorschlag mit
// Aufschlag, Rabatt und Rundung; die Kalkulation steht nach der Bestätigung fest.
//
// Ausführen:  npm test   (im backend/-Ordner)

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 3989;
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
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plm-calc-'));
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

// Gemeinsame Ausgangslage: Teil mit Druckparametern, Baugruppe mit Normteilen,
// Drucker, Rohmaterial, eine Person mit eigenem Satz (allein = Ansprechpartner)
const S = {};
test('Ausgangslage', async () => {
  await api('/api/settings', 'PUT', { hourly_rate: '100', calc_markup_pct: '50', calc_scrap_pct: '10',
    calc_round_to: '0.5', calc_min_margin_pct: '20' });
  S.anna = await api('/api/users', 'POST', { name: 'Anna' });
  await api(`/api/users/${S.anna.id}`, 'PUT', { hourly_rate: 40 });
  S.printer = await api('/api/printers', 'POST', { name: 'P1S', cost_per_hour: 1.5 });
  S.rm = await api('/api/raw-materials', 'POST', { name: 'PLA Kalk', unit: 'pcs', weight_g: 1000 });
  await api(`/api/raw-materials/${S.rm.id}/adjust`, 'POST', { qty: 2, type: 'in', unit_price: 25 });   // 0.025 / g
  const p = await api('/api/projects', 'POST', { name: 'Kalkulation' });
  S.part = await api(`/api/projects/${p.id}/items`, 'POST', { name: 'Halter', item_type: 'prt', default_price: 18 });
  const partRev = (await api(`/api/items/${S.part.id}`)).revisions[0];
  await api(`/api/revisions/${partRev.id}/print-settings`, 'PUT', { filament_weight_total: 50, part_weight: 40, print_duration: 2,
    printer: 'Bambu Lab P1S 0.4 nozzle', filament_price_kg: 20 });
  S.asm = await api(`/api/projects/${p.id}/items`, 'POST', { name: 'Set', item_type: 'asm' });
  const asmRev = (await api(`/api/items/${S.asm.id}`)).revisions[0];
  await api(`/api/revisions/${asmRev.id}/bom`, 'POST', { child_item_id: S.part.id, quantity: 2 });
  const sp = await api('/api/standard-parts', 'POST', { designation: 'DIN 912 M4x10', unit_price: 0.5 });
  await api(`/api/revisions/${asmRev.id}/bom-std`, 'POST', { std_part_id: sp.id, quantity: 4 });
});

// 50 g × 0.025 = 1.25 · 2 h × 1.5 = 3 · Ausschuss 10 % von 4.25 = 0.425 ·
// Arbeit 0.1 h × 40 = 4 · Rüsten 1 h × 40 ÷ 10 = 4 · Fremdleistung 0.2 → 12.875
const POS = () => ({ item_id: S.part.id, quantity: 10, raw_material_id: S.rm.id, estimated_hours: 0.1, setup_hours: 1,
  calc: { external: 0.2 } });

test('Vorschau: Kosten aus .3mf, Einkauf, Drucker und Satz des Benutzers; Vorschlag mit Aufschlag und Rundung', async () => {
  const o = await api('/api/orders', 'POST', { title: 'Offerte Halter', status: 'QUOTE' });
  S.quote = o;
  assert.strictEqual(o.contact_user_id, S.anna.id, 'wer anlegt, ist Ansprechpartner');
  const r = (await api('/api/calc/preview', 'POST', { order_id: o.id, positions: [{ ...POS(), unit_price: 19.5 }] })).positions[0];
  const L = r.result.lines;
  assert.deepStrictEqual([L.material, L.machine, L.work, L.setup, L.external], [1.25, 3, 4, 4, 0.2]);
  near(r.result.per_piece, 12.875, 'Herstellkosten / Stk');
  assert.strictEqual(r.suggested_price, 19.5, '12.875 × 1.5 = 19.31 → auf 0.50 aufgerundet');
  assert.deepStrictEqual([r.sources.grams, r.sources.price_per_g.source, r.sources.machine_rate.label, r.sources.labor_rate.source],
    ['print', 'purchase', 'P1S', 'user'], 'Filament aus der .3mf (nicht das Teilgewicht), Drucker aus dem Profilnamen');
  assert.strictEqual(r.inputs.labor_rate, 40, 'allein ist man Admin und sieht den Satz');
  assert.strictEqual(r.item_price, 18, 'Artikelpreis zum Vergleich');
  near(r.margin.pct, 34, 'Marge in % vom Preis: (19.5 − 12.875) / 19.5');

  // Rabatt wird vorwärts eingerechnet: nach 10 % Rabatt bleibt der Zielpreis
  const d = (await api('/api/calc/preview', 'POST', { order_id: o.id, positions: [{ ...POS(), discount_pct: 10 }] })).positions[0];
  assert.strictEqual(d.suggested_price, 21.5, '19.31 ÷ 0.9 = 21.46 → 21.50');
  // Werte von Hand: Gramm und Aufschlag
  const m = (await api('/api/calc/preview', 'POST', { order_id: o.id, positions: [{ ...POS(), calc: { grams: 100, markup_pct: 0 } }] })).positions[0];
  assert.deepStrictEqual([m.result.lines.material, m.sources.grams, m.sources.markup_pct], [2.5, 'manual', 'manual']);
});

test('Baugruppe: Teile der Stückliste, Normteile mit Preis, Drucker und Filamentpreis der Teile', async () => {
  const r = (await api('/api/calc/preview', 'POST', { order_id: S.quote.id, positions: [{ item_id: S.asm.id, quantity: 1 }] })).positions[0];
  // 2 × 50 g × 0.02 (Filamentpreis der .3mf) = 2 · 2 × 2 h × 1.5 = 6 · Ausschuss 0.8 · Normteile 4 × 0.5 = 2
  assert.deepStrictEqual([r.sources.grams, r.sources.print_h, r.sources.price_per_g.source], ['bom', 'bom', 'print']);
  assert.deepStrictEqual([r.result.lines.material, r.result.lines.machine, r.result.lines.scrap, r.result.lines.std_parts], [2, 6, 0.8, 2]);
  near(r.result.per_piece, 10.8);
  assert.strictEqual(r.suggested_price, 16.5);
});

test('Position speichern hält die Kalkulation fest; nach der Bestätigung steht sie', async () => {
  const o = S.quote;
  const li = await api(`/api/orders/${o.id}/items`, 'POST', { ...POS(), description: 'Halter', unit_price: 19.5 });
  let got = (await api(`/api/orders/${o.id}`)).items.find(i => i.id === li.id);
  near(got.manufacturing_cost.total, 12.875);
  assert.deepStrictEqual([got.manufacturing_cost.source, got.calc_info.suggested_price, got.calc_info.locked, got.calc_info.over.external],
    ['calc', 19.5, false, 0.2]);
  let sum = (await api(`/api/orders/${o.id}`)).calc_summary;
  near(sum.cost, 128.75); near(sum.revenue, 195);
  assert.deepStrictEqual([sum.margin_pct, sum.below_min, sum.missing], [34, 0, 0]);

  // Ohne calc im Request bleiben die Werte von Hand (Fremdleistung)
  await api(`/api/order-items/${li.id}`, 'PUT', { ...POS(), calc: undefined, description: 'Halter', unit_price: 19.5, notes: 'x' });
  got = (await api(`/api/orders/${o.id}`)).items.find(i => i.id === li.id);
  near(got.manufacturing_cost.total, 12.875, 'Fremdleistung bleibt');

  // Angebot angenommen, danach wird das Filament teurer: der Plan bleibt
  await api(`/api/orders/${o.id}/status`, 'PUT', { status: 'CONFIRMED' });
  await api(`/api/raw-materials/${S.rm.id}/adjust`, 'POST', { qty: 1, type: 'in', unit_price: 50 });   // 0.05 / g
  await api(`/api/order-items/${li.id}`, 'PUT', { ...POS(), description: 'Halter', unit_price: 19.5, notes: 'geändert' });
  got = (await api(`/api/orders/${o.id}`)).items.find(i => i.id === li.id);
  near(got.manufacturing_cost.total, 12.875, 'festgehalten');
  assert.strictEqual(got.calc_info.locked, true);
  const pc = await api(`/api/orders/${o.id}/post-calc`);
  near(pc.lines[0].plan, 128.75, 'Plan der Nachkalkulation = Kalkulation der Offerte');
  // Die Vorschau zeigt die festgehaltene Kalkulation
  const pv = (await api('/api/calc/preview', 'POST', { positions: [{ ...POS(), order_item_id: li.id }] })).positions[0];
  assert.deepStrictEqual([pv.locked, pv.result.lines.material], [true, 1.25]);

  // Ein neues Angebot rechnet mit dem neuen Preis: 50 g × 0.05
  const o2 = await api('/api/orders', 'POST', { title: 'Offerte neu', status: 'QUOTE' });
  const li2 = await api(`/api/orders/${o2.id}/items`, 'POST', { ...POS(), description: 'Halter' });
  const got2 = (await api(`/api/orders/${o2.id}`)).items.find(i => i.id === li2.id);
  assert.strictEqual(+got2.manufacturing_cost.material.toFixed(4), 2.5);
  assert.strictEqual((await api(`/api/orders/${o2.id}`)).calc_summary.below_min, 1, 'Preis 0: unter der Mindestmarge');
  await api(`/api/orders/${o2.id}`, 'DELETE');
});

test('Produktion und Nachkalkulation: gleicher Rechenweg, Arbeit zum Satz des Benutzers', async () => {
  const o = await api('/api/orders', 'POST', { title: 'Serie' });
  await api(`/api/orders/${o.id}/items`, 'POST', { description: 'Lohnarbeit', quantity: 4, unit_price: 30, estimated_hours: 0.5, setup_hours: 2 });
  // 0.5 h × 40 = 20 pro Stück, Rüsten 2 h × 40 ÷ 4 = 20
  const mc = (await api(`/api/orders/${o.id}`)).items[0].manufacturing_cost;
  assert.deepStrictEqual([mc.work, mc.setup, mc.total], [20, 20, 40]);
  const d = await api(`/api/orders/${o.id}/to-delivery`, 'POST', {});
  const item = (await api(`/api/deliveries/${d.id}`)).items[0];
  assert.strictEqual(item.cost.total, 160, 'Produktion plant gleich: (0.5 × 4 + 2) h × 40');
  // Konstruktion: Soll × Satz des Benutzers
  await api(`/api/orders/${o.id}/items`, 'POST', { kind: 'design', description: 'Anpassen', quantity: 3, unit: 'h', unit_price: 100 });
  const pc = await api(`/api/orders/${o.id}/post-calc`);
  assert.deepStrictEqual([pc.lines[0].plan, pc.design[0].plan], [160, 120]);
  await api(`/api/deliveries/${d.id}`, 'DELETE');
  await api(`/api/orders/${o.id}`, 'DELETE');
});

test('Teil ohne Auftrag (Stückliste, Teilesuche): gleicher Rechenweg', async () => {
  const found = (await api('/api/items-all?q=Halter')).find(i => i.id === S.part.id);
  // Ohne Rohmaterial: Filamentpreis der .3mf — 50 g × 0.02 + 2 h × 1.5, Ausschuss 10 %
  near(found.manufacturing_cost.total, 4.4);
});

// Zuletzt: mit einer zweiten Person gilt der Team-Modus
test('Den Satz einer Person sieht nur, wer Admin ist', async () => {
  await api('/api/users', 'POST', { name: 'Ben' });
  const r = (await api('/api/calc/preview', 'POST', { order_id: S.quote.id, positions: [POS()] })).positions[0];
  assert.deepStrictEqual([r.inputs.labor_rate, r.sources.labor_rate.hidden], [null, true]);
  assert.strictEqual(r.result.lines.work, 4, 'die Kosten bleiben');
});
