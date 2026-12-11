// Tests für die Übersetzung der Oberfläche (frontend/public/js/00-i18n.js und
// lang/en.js): Jeder Text, der im Code mit _t('…') steht, hat eine englische
// Übersetzung; jede Übersetzung wird noch gebraucht; Platzhalter stimmen.
//
// Ausführen:  npm test   (im backend/-Ordner)

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const FE = path.join(__dirname, '..', '..', 'frontend', 'public');
const read = f => fs.readFileSync(path.join(FE, f), 'utf8');
const JS = fs.readdirSync(path.join(FE, 'js')).filter(f => f.endsWith('.js')).map(f => 'js/' + f);
const EN_SRC = read('lang/en.js');
const EN = (0, eval)(EN_SRC + '; I18N_EN');

// Ein String-Literal aus dem Quelltext auswerten ('…' oder "…", ohne ${})
const unquote = lit => (0, eval)(lit);
const placeholders = s => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();

// Schlüssel im Abschnitt „// ── Server: …“ von lang/en.js (bis zur nächsten Überschrift)
function serverSectionKeys() {
  const start = EN_SRC.indexOf('// ── Server:');
  const next = EN_SRC.indexOf('// ──', start + 5);
  const sec = EN_SRC.slice(start, next < 0 ? undefined : next);
  return [...sec.matchAll(/^\s*('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*")\s*:/gm)].map(m => (0, eval)(m[1]));
}
// Alle _t('…')-Aufrufe mit festem Text, auch _t(a ? '…' : '…')
function tKeys(src) {
  src = src.replace(/^\s*\/\/.*$/gm, '');   // Kommentare
  const keys = [];
  const LIT = String.raw`'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"`;
  const re = new RegExp(String.raw`(?<![\w$.])_[tdk]\(\s*(?:(?:[^'"()?,]|${LIT})*?\?\s*)?(${LIT})(?:\s*:\s*(${LIT}))?`, 'g');
  for (const m of src.matchAll(re)) for (const lit of [m[1], m[2]]) if (lit) keys.push(unquote(lit));
  return keys;
}

test('i18n: en.js ohne doppelte Schlüssel', () => {
  const keys = [...EN_SRC.matchAll(/^\s*('(?:\\.|[^'\\])*')\s*:/gm)].map(m => unquote(m[1]));
  const dup = keys.filter((k, i) => keys.indexOf(k) !== i);
  assert.deepStrictEqual(dup, []);
  assert.strictEqual(keys.length, Object.keys(EN).length, 'jeder Schlüssel auf eigener Zeile');
});

test('i18n: Übersetzungen nicht leer, Platzhalter wie im Deutschen', () => {
  const bad = Object.entries(EN).filter(([de, en]) => typeof en !== 'string' || !en.trim()
    || placeholders(de).join() !== placeholders(en).join());
  assert.deepStrictEqual(bad, []);
});

test('i18n: jeder Text mit _t() hat eine englische Übersetzung', () => {
  const missing = [];
  for (const f of JS) for (const k of tKeys(read(f))) if (!(k in EN)) missing.push(`${f}: ${k}`);
  for (const k of tKeys(read('launcher.html'))) if (!(k in EN)) missing.push(`launcher.html: ${k}`);
  assert.deepStrictEqual([...new Set(missing)], [], 'in lang/en.js ergänzen');
});

test('i18n: jede Übersetzung wird noch gebraucht', () => {
  const used = new Set(JS.flatMap(f => tKeys(read(f))));
  // index.html: übersetzt werden Textknoten und title/placeholder (translateDom)
  const html = ['index.html', 'launcher.html'].map(read).join('\n').replace(/<script[\s\S]*?<\/script>/g, '');
  for (const k of tKeys(read('launcher.html'))) used.add(k);
  // Wie im Browser: Entitäten aufgelöst (translateDom sieht „&“, nicht „&amp;“)
  const decode = t => t.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n));
  for (const m of html.matchAll(/>([^<>]+)</g)) used.add(decode(m[1].trim()));
  for (const m of html.matchAll(/\s(?:title|placeholder)="([^"]+)"/g)) used.add(m[1]);
  // Der Server-Abschnitt wird gegen den Server-Code geprüft (eigener Test unten)
  const serverKeys = new Set(serverSectionKeys());
  const unused = Object.keys(EN).filter(k => !used.has(k) && !serverKeys.has(k));
  assert.deepStrictEqual(unused, [], 'nicht mehr gebraucht — aus lang/en.js entfernen');
});

// ── Servermeldungen (der Server übersetzt error/message/warning mit trMsg) ──
// server.js und alle Module in src/
const SERVER_DIR = path.join(__dirname, '..');
const SERVER_SRC = ['server.js', ...fs.readdirSync(path.join(SERVER_DIR, 'src')).filter(f => f.endsWith('.js')).map(f => path.join('src', f))]
  .map(f => fs.readFileSync(path.join(SERVER_DIR, f), 'utf8')).join('\n');
function serverMessages() {
  const LIT = /(?:\b(?:error|message|warning):\s*|new Error\(\s*)'((?:\\.|[^'\\\n])*)'/g;
  return [...new Set([...SERVER_SRC.matchAll(LIT)].map(m => (0, eval)(`'${m[1]}'`).trim()).filter(x => /[A-Za-zÄÖÜäöü]{3}/.test(x)))];
}
test('i18n: jede feste Servermeldung hat eine englische Übersetzung', () => {
  const missing = serverMessages().filter(m => !(m in EN));
  assert.deepStrictEqual(missing, [], 'in lang/en.js im Abschnitt „Server:“ ergänzen');
});
test('i18n: Einträge im Server-Abschnitt kommen im Server-Code vor', () => {
  const keys = serverSectionKeys();
  const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const unused = keys.filter(k => {
    const re = new RegExp(k.split(/\{\w+\}/).map(esc).join('[\\s\\S]{1,80}?'));
    return !re.test(SERVER_SRC) && !SERVER_SRC.includes(k.replace(/\\/g, '\\\\'));
  });
  assert.deepStrictEqual(unused, []);
});

test('i18n: _t() setzt Platzhalter ein und fällt auf Deutsch zurück', () => {
  const I = (0, eval)(read('js/00-i18n.js') + '; ({ _t, I18N, setLangForTest: l => { LANG = l; } })');
  assert.strictEqual(I._t('Speichern'), 'Speichern');
  assert.strictEqual(I._t('… und {n} weitere', { n: 3 }), '… und 3 weitere');
  I.I18N.en = EN;
  I.setLangForTest('en');
  assert.strictEqual(I._t('Speichern'), 'Save');
  assert.strictEqual(I._t('… und {n} weitere', { n: 3 }), '… and 3 more');
  assert.strictEqual(I._t('Noch nicht übersetzt'), 'Noch nicht übersetzt');
  assert.strictEqual(I._t('{x} bleibt', {}), '{x} bleibt', 'fehlender Wert lässt den Platzhalter stehen');
  assert.strictEqual(I._t('@lock:Übernehmen'), 'Take over', 'Kontext wählt die Übersetzung');
  I.setLangForTest('de');
  assert.strictEqual(I._t('@lock:Übernehmen'), 'Übernehmen', 'auf Deutsch ohne Kontext');
});

test('i18n: keine Variable heisst _t oder _d — sie würde die Übersetzung verdecken', () => {
  // Deklarationen: const/let/var/function _t, Parameter (… _t …) => oder function f(… _t …)
  const decl = /(?:\b(?:const|let|var|function)\s+_[td]\b(?!\(s, vars\))|\b_[td]\s*=>|\(([^()]*[(,]\s*)?_[td]\s*(=[^,()]*)?(,[^()]*)?\)\s*(=>|\{))/;
  const bad = JS.filter(f => decl.test(read(f).replace(/^function _[td]\(s, vars\)/gm, '')));
  assert.deepStrictEqual(bad, []);
});

test('i18n: Startseite lädt die Sprache vor ihrem eigenen Script', () => {
  const order = [...read('launcher.html').matchAll(/<script(?: src="([^"]+)")?>/g)].map(m => m[1] || 'inline');
  assert.deepStrictEqual(order, ['lang/en.js', 'js/00-i18n.js', 'inline']);
});

test('i18n: Sprachdatei lädt vor 00-i18n.js, das vor allen anderen Scripts', () => {
  const order = [...read('index.html').matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
  assert.deepStrictEqual(order.slice(0, 3), ['lang/en.js', 'js/00-i18n.js', 'js/01-core.js']);
});

// ── Server: Einstellung ui_lang ──────────────────────────────────
// Eigener Port 3979 — die übrigen 39xx gehören anderen Testdateien
const os = require('node:os');
const { spawn } = require('node:child_process');
const PORT = 3979;
async function startServer(dir) {
  const proc = spawn('node', [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PLM_DATA_DIR: dir, PLM_PORT: String(PORT), PLM_CONFIG: path.join(dir, 'plm.config') }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    try { await fetch(`http://127.0.0.1:${PORT}/api/stats`); return proc; }
    catch { await new Promise(r => setTimeout(r, 200)); }
  }
  proc.kill();
  throw new Error('Server nicht erreichbar auf Port ' + PORT);
}
async function stopServer(proc) {
  if (proc.exitCode !== null || proc.signalCode !== null) return;
  const exited = new Promise(r => proc.once('exit', r));
  proc.kill();
  await exited;   // beim Beenden schreibt der Server die Datenbank
}
const settings = () => fetch(`http://127.0.0.1:${PORT}/api/settings`).then(r => r.json());

test('i18n: Server übersetzt Fehlermeldungen in die Sprache des Browsers', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plm-test-'));
  const proc = await startServer(dir);
  const call = (url, method, body, lang) => fetch(`http://127.0.0.1:${PORT}${url}`, { method,
    headers: { 'Content-Type': 'application/json', ...(lang ? { 'X-PLM-Lang': lang } : {}) }, body: body && JSON.stringify(body) }).then(r => r.json());
  try {
    const p = await call('/api/projects', 'POST', { name: 'Sprache' });
    assert.strictEqual((await call(`/api/projects/${p.id}/items`, 'POST', {}, 'en')).error, 'Name and type missing');
    assert.strictEqual((await call(`/api/projects/${p.id}/items`, 'POST', {})).error, 'Name und Typ fehlen', 'ohne Header deutsch');
    const it = await call(`/api/projects/${p.id}/items`, 'POST', { name: 'Teil', item_type: 'prt' });
    const rev = (await call(`/api/items/${it.id}`, 'GET')).revisions[0];
    assert.strictEqual((await call(`/api/revisions/${rev.id}/status`, 'PUT', { status: 'OBS' }, 'en')).error,
      'Status change from DFT to OBS is not possible', 'Platzhalter');
  } finally {
    await stopServer(proc).catch(() => {});
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
});

test('i18n: neue Installation folgt dem Browser, bestehende Daten behalten Deutsch', async () => {
  const SQL = await require('sql.js')();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plm-test-'));
  let proc = await startServer(dir);
  try {
    // Leere Datenbank: keine Sprache eingetragen, jede Person darf sie wählen
    assert.strictEqual((await settings()).ui_lang, undefined);
    assert.strictEqual((await settings()).doc_lang, undefined, 'Belege ohne Vorgabe');
    const r = await fetch(`http://127.0.0.1:${PORT}/api/settings`, { method: 'PUT',
      headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${PORT}` }, body: JSON.stringify({ ui_lang: 'en' }) });
    assert.strictEqual(r.status, 200);
    assert.strictEqual((await settings()).ui_lang, 'en');
    // Leere Installation, erste Wahl Englisch: Vorgaben auf Englisch
    const st = await settings();
    assert.strictEqual(st.default_payment_terms, '30 days net');
    assert.match(st.invoice_footer, /^Please pay/);
    assert.deepStrictEqual([st.prefix_order, st.prefix_delivery, st.prefix_customer, st.prefix_po, st.prefix_supplier], ['ORD', 'PRD', 'CUS', 'PO', 'SUP']);
    assert.deepStrictEqual(JSON.parse(st.item_classifications).map(c => c.name)[0], 'In-house part');
    // Noch leer: zurück auf Deutsch stellt die deutschen Vorgaben wieder her, eigene Texte bleiben
    const put = body => fetch(`http://127.0.0.1:${PORT}/api/settings`, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body) }).then(r => r.json());
    await put({ quote_footer: 'Eigener Text' });
    const de = await put({ ui_lang: 'de' });
    assert.deepStrictEqual([de.default_payment_terms, de.prefix_order, de.item_classifications, de.quote_footer],
      ['30 Tage netto', undefined, undefined, 'Eigener Text']);
    assert.strictEqual((await put({ ui_lang: 'en' })).prefix_order, 'ORD', 'und wieder Englisch');
    const sup = await fetch(`http://127.0.0.1:${PORT}/api/suppliers`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Supplier Ltd' }) }).then(r => r.json());
    assert.match(sup.number, /^SUP-/);
    await stopServer(proc);

    // Datenbank aus der Zeit vor der Übersetzung: Daten da, keine Sprache, Migration nie gelaufen
    const db = new SQL.Database(fs.readFileSync(path.join(dir, 'plm.db')));
    db.run("DELETE FROM settings WHERE key='ui_lang'");
    db.run("DELETE FROM applied_migrations WHERE key='ui-lang-existing-v1'");
    db.run("DELETE FROM applied_migrations WHERE key='doc-lang-existing-v1'");
    db.run("INSERT INTO customers (number, name) VALUES ('KD-0001', 'Muster AG')");
    db.run("UPDATE settings SET value='30 Tage netto' WHERE key='default_payment_terms'");
    fs.writeFileSync(path.join(dir, 'plm.db'), Buffer.from(db.export()));
    proc = await startServer(dir);
    assert.strictEqual((await settings()).ui_lang, 'de');
    assert.strictEqual((await settings()).doc_lang, 'de', 'bestehende Belege bleiben deutsch');
    // Bestehende Daten: eine spätere Sprachwahl ändert keine Vorgaben
    const fresh = await fetch(`http://127.0.0.1:${PORT}/api/settings`, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ui_lang: 'en' }) }).then(r => r.json());
    assert.strictEqual(fresh.default_payment_terms, '30 Tage netto', 'mit Daten bleibt alles, wie es war');
  } finally {
    await stopServer(proc).catch(() => {});
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
});

test('Einheiten: Datenbank speichert Codes, Migration stellt alte Werte um', async () => {
  const SQL = await require('sql.js')();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plm-test-'));
  const post = (url, body) => fetch(`http://127.0.0.1:${PORT}${url}`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${PORT}` }, body: JSON.stringify(body) }).then(r => r.json());
  const get = url => fetch(`http://127.0.0.1:${PORT}${url}`).then(r => r.json());
  let proc = await startServer(dir);
  try {
    // Beim Speichern: Stk, Stück, Pauschal, Set → Code; Freitext und g bleiben
    const units = {};
    for (const u of ['Stk', 'Stück', 'pcs', '', 'Pauschal', 'Set', 'Rolle', 'g']) {
      const inv = await post('/api/inventory', { name: 'Test ' + u, unit: u });
      units[u] = (await get('/api/inventory')).find(i => i.id === inv.id).unit;
    }
    assert.deepStrictEqual(units, { Stk: 'pcs', 'Stück': 'pcs', pcs: 'pcs', '': 'pcs', Pauschal: 'flat', Set: 'set', Rolle: 'Rolle', g: 'g' });
    await stopServer(proc);

    // Alte Datenbank mit deutschen Einheiten: beim Start umgestellt
    const db = new SQL.Database(fs.readFileSync(path.join(dir, 'plm.db')));
    db.run("UPDATE inventory_items SET unit='Stk' WHERE unit='pcs'");
    db.run("UPDATE inventory_items SET unit='Pauschal' WHERE unit='flat'");
    db.run("DELETE FROM applied_migrations WHERE key='unit-codes-v1'");
    fs.writeFileSync(path.join(dir, 'plm.db'), Buffer.from(db.export()));
    proc = await startServer(dir);
    const after = [...new Set((await get('/api/inventory')).map(i => i.unit))].sort();
    assert.deepStrictEqual(after, ['Rolle', 'flat', 'g', 'pcs', 'set']);
  } finally {
    await stopServer(proc).catch(() => {});
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
});

test('Einheiten: _unit() zeigt Codes übersetzt, Freitext unverändert', () => {
  const I = (0, eval)(read('js/00-i18n.js') + '; ({ _unit, I18N, setLangForTest: l => { LANG = l; } })');
  assert.deepStrictEqual(['pcs', '', undefined, 'set', 'flat', 'g', 'Rolle'].map(I._unit), ['Stk', 'Stk', 'Stk', 'Set', 'Pauschal', 'g', 'Rolle']);
  I.I18N.en = EN;
  I.setLangForTest('en');
  assert.deepStrictEqual(['pcs', 'flat', 'kg'].map(I._unit), ['pcs', 'Flat rate', 'kg']);
});

test('Kategorien und Normen: Codes in der Datenbank, Migration stellt alte Werte um', async () => {
  const SQL = await require('sql.js')();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plm-test-'));
  const post = (url, body) => fetch(`http://127.0.0.1:${PORT}${url}`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${PORT}` }, body: JSON.stringify(body) }).then(r => r.json());
  const get = url => fetch(`http://127.0.0.1:${PORT}${url}`).then(r => r.json());
  let proc = await startServer(dir);
  try {
    for (const c of ['Verbrauchsmaterial', 'Normteil', '', 'Consumables', 'Eigene Kategorie'])
      await post('/api/inventory', { name: 'Kat ' + c, category: c });
    await post('/api/standard-parts', { designation: 'Clip', standard: 'Sonstiges' });
    await post('/api/standard-parts', { designation: 'Schraube', standard: 'DIN' });
    const cats = Object.fromEntries((await get('/api/inventory')).map(i => [i.name, i.category]));
    assert.deepStrictEqual(cats, { 'Kat Verbrauchsmaterial': 'consumables', 'Kat Normteil': 'std_parts', 'Kat ': 'other',
      'Kat Consumables': 'consumables', 'Kat Eigene Kategorie': 'Eigene Kategorie' });
    assert.deepStrictEqual((await get('/api/standard-parts')).map(p => p.standard).sort(), ['DIN', 'other']);
    await stopServer(proc);

    const db = new SQL.Database(fs.readFileSync(path.join(dir, 'plm.db')));
    db.run("UPDATE inventory_items SET category='3D Druck' WHERE category='other'");
    db.run("UPDATE standard_parts SET standard='Sonstiges' WHERE standard='other'");
    db.run("DELETE FROM applied_migrations WHERE key='category-codes-v1'");
    fs.writeFileSync(path.join(dir, 'plm.db'), Buffer.from(db.export()));
    proc = await startServer(dir);
    assert.deepStrictEqual([...new Set((await get('/api/inventory')).map(i => i.category))].sort(),
      ['3d_print', 'Eigene Kategorie', 'consumables', 'std_parts']);
    assert.deepStrictEqual((await get('/api/standard-parts')).map(p => p.standard).sort(), ['DIN', 'other']);
  } finally {
    await stopServer(proc).catch(() => {});
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
});

test('Projekte: Migration verknüpft den Freitext-Kunden, wenn genau ein Kunde so heisst', async () => {
  const SQL = await require('sql.js')();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plm-test-'));
  const post = (url, body) => fetch(`http://127.0.0.1:${PORT}${url}`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${PORT}` }, body: JSON.stringify(body) }).then(r => r.json());
  const get = url => fetch(`http://127.0.0.1:${PORT}${url}`).then(r => r.json());
  let proc = await startServer(dir);
  try {
    const kunz = await post('/api/customers', { name: 'Kunz AG' });
    await post('/api/customers', { name: 'Doppelt' });
    await post('/api/customers', { name: 'doppelt' });
    for (const c of ['Kunz AG', 'Doppelt', 'Unbekannt GmbH']) await post('/api/projects', { name: 'P ' + c, customer: c });
    await stopServer(proc);

    // Alte Datenbank: Kunde nur als Text, Gross-/Kleinschreibung und Leerzeichen wie von Hand getippt
    const db = new SQL.Database(fs.readFileSync(path.join(dir, 'plm.db')));
    db.run("UPDATE projects SET customer=' kunz ag ' WHERE name='P Kunz AG'");
    db.run("DELETE FROM applied_migrations WHERE key='project-customer-link-v1'");
    fs.writeFileSync(path.join(dir, 'plm.db'), Buffer.from(db.export()));
    proc = await startServer(dir);
    const byName = Object.fromEntries((await get('/api/projects')).map(p => [p.name, [p.customer_id, p.customer, p.customer_name]]));
    assert.deepStrictEqual(byName, {
      'P Kunz AG': [kunz.id, '', 'Kunz AG'],                   // eindeutig: verknüpft
      'P Doppelt': [null, 'Doppelt', 'Doppelt'],               // zwei Kunden heissen so: bleibt Freitext
      'P Unbekannt GmbH': [null, 'Unbekannt GmbH', 'Unbekannt GmbH'],
    });
  } finally {
    await stopServer(proc).catch(() => {});
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
});

test('Zeiten: Migration legt die ID gelöschter Teile und Aufträge in eigene Spalten', async () => {
  const SQL = await require('sql.js')();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plm-test-'));
  const req = (url, method = 'GET', body) => fetch(`http://127.0.0.1:${PORT}${url}`, { method,
    headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${PORT}` }, body: body && JSON.stringify(body) })
    .then(async r => ({ status: r.status, body: await r.json() }));
  let proc = await startServer(dir);
  try {
    const proj = (await req('/api/projects', 'POST', { name: 'Alt' })).body;
    const teil = (await req(`/api/projects/${proj.id}/items`, 'POST', { name: 'Weg', item_type: 'prt' })).body;
    const order = (await req('/api/orders', 'POST', { type: 'ORDER', title: 'Weg' })).body;
    await req('/api/time-entries', 'POST', { item_id: teil.id, hours: 1 });
    await req('/api/time-entries', 'POST', { order_id: order.id, hours: 2 });
    await stopServer(proc);

    // Alter Stand: gelöschte Zeiten behielten item_id/order_id, Teil und Auftrag sind weg
    const db = new SQL.Database(fs.readFileSync(path.join(dir, 'plm.db')));
    db.run(`UPDATE time_entries SET deleted_at=datetime('now'), deleted_label='${teil.item_number} – Weg',
      deleted_project_id=${proj.id}, deleted_project_label='x' WHERE item_id=${teil.id}`);
    db.run(`UPDATE time_entries SET deleted_at=datetime('now'), deleted_label='Auftrag weg' WHERE order_id=${order.id}`);
    db.run(`DELETE FROM revisions WHERE item_id=${teil.id}`);
    db.run(`DELETE FROM items WHERE id=${teil.id}`);
    db.run(`DELETE FROM orders WHERE id=${order.id}`);
    db.run("DELETE FROM applied_migrations WHERE key='time-entries-deleted-ids-v1'");
    fs.writeFileSync(path.join(dir, 'plm.db'), Buffer.from(db.export()));
    proc = await startServer(dir);

    const rep = (await req('/api/users/none/time-report')).body;
    const alt = rep.projects.find(p => p.id === proj.id);
    assert.deepStrictEqual(alt.items.map(i => [i.name, i.hours, !!i.deleted]), [[`${teil.item_number} – Weg`, 1, true]]);
    assert.deepStrictEqual(rep.orders.map(o => [o.title, o.hours, !!o.deleted]), [['Auftrag weg', 2, true]]);
    // Gleich nach dem Start greifen die Fremdschlüssel: Löschen mit Zeiten geht trotzdem
    const t2 = (await req(`/api/projects/${proj.id}/items`, 'POST', { name: 'Neu', item_type: 'prt' })).body;
    await req('/api/time-entries', 'POST', { item_id: t2.id, hours: 0.5 });
    assert.strictEqual((await req(`/api/projects/${proj.id}`, 'DELETE')).status, 200);
  } finally {
    await stopServer(proc).catch(() => {});
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
});

test('Belege: _d() folgt der Sprache der Belege, nicht der Oberfläche', () => {
  const I = (0, eval)(read('js/00-i18n.js') + `; ({ _t, _d, _dunit, _docLocale, I18N, setLangForTest: l => { LANG = l; },
    setDocLang: l => { globalThis.state = { settings: { doc_lang: l } }; } })`);
  I.I18N.en = EN;
  I.setDocLang('en');                       // Oberfläche Deutsch, Belege Englisch
  assert.strictEqual(I._t('Speichern'), 'Speichern');
  assert.strictEqual(I._d('Lieferschein'), 'Delivery note');
  assert.strictEqual(I._dunit('pcs'), 'pcs');
  assert.strictEqual(I._docLocale(), 'en-GB');
  I.setLangForTest('en'); I.setDocLang('de'); // Oberfläche Englisch, Belege Deutsch
  assert.strictEqual(I._t('Speichern'), 'Save');
  assert.strictEqual(I._d('Lieferschein'), 'Lieferschein');
  assert.strictEqual(I._dunit('pcs'), 'Stk');
  I.setDocLang(undefined);                  // ohne Einstellung: wie die Oberfläche
  assert.strictEqual(I._d('Lieferschein'), 'Delivery note');
  delete globalThis.state;
});
