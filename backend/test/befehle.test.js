// Befehlszeile im Suchfeld (frontend/public/js/24-befehle.js) und das
// Auflösen von Belegnummern dafür (GET /api/lookup in src/suche.js).
// Dazu die Suche, die nach dem Öffnen eines Treffers stumm blieb.
//
// Ausführen:  npm test   (im backend/-Ordner)

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

// matchNumber aus dem Quelltext: src/suche.js lässt sich ohne Server nicht laden
const SUCHE = fs.readFileSync(path.join(__dirname, '..', 'src', 'suche.js'), 'utf8');
const matchNumber = (0, eval)('(' + SUCHE.slice(SUCHE.indexOf('function matchNumber'), SUCHE.indexOf('const LOOKUP_TABLES')) + ')');

const PORT = 3988;
const BASE = `http://127.0.0.1:${PORT}`;
const FE = path.join(__dirname, '..', '..', 'frontend', 'public');
const read = f => fs.readFileSync(path.join(FE, f), 'utf8');
let serverProc, dataDir;

async function api(url, method = 'GET', body = null) {
  const opts = { method, headers: {} };
  if (body) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const r = await fetch(BASE + url, opts);
  if (!r.ok) throw new Error(`${method} ${url} → HTTP ${r.status}: ${await r.text()}`);
  return r.json();
}
const lookup = async (type, q) => (await api('/api/lookup?' + new URLSearchParams({ type, q }))).match;

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plm-test-'));
  serverProc = spawn('node', [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PLM_DATA_DIR: dataDir, PLM_PORT: String(PORT), PLM_CONFIG: path.join(dataDir, 'plm.config') },
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) {
    try { await fetch(BASE + '/api/stats'); return; }
    catch { await new Promise(r => setTimeout(r, 200)); }
  }
  throw new Error('Server nicht erreichbar auf Port ' + PORT);
});

after(async () => {
  if (serverProc && serverProc.exitCode === null && serverProc.signalCode === null) {
    const exited = new Promise(r => serverProc.once('exit', r));
    serverProc.kill();
    await exited;
  }
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch {}
});

// ── Nummern auflösen ──
test('Belegnummer: genau, verkürzt, ohne führende Nullen, neuster bei mehreren', () => {
  const rows = [
    { id: 1, number: 'AUF-2025-015' }, { id: 2, number: 'AUF-2025-016' },
    { id: 7, number: 'AUF-2026-015' }, { id: 8, number: 'AUF-2026-115' },
  ];
  assert.strictEqual(matchNumber(rows, 'auf-2025-015').id, 1, 'genaue Nummer, Gross/Klein egal');
  assert.strictEqual(matchNumber(rows, '15').id, 7, '„15“ in zwei Jahren: der neuste');
  assert.strictEqual(matchNumber(rows, '015').id, 7, 'führende Nullen egal');
  assert.strictEqual(matchNumber(rows, '2025-15').id, 1, 'mit Jahr');
  assert.strictEqual(matchNumber(rows, '115').id, 8, '115 ist nicht 15');
  assert.strictEqual(matchNumber(rows, '16').id, 2);
  assert.strictEqual(matchNumber(rows, 'AUF15').id, 7, 'Präfix ohne Bindestrich');
  assert.strictEqual(matchNumber(rows, 'KD-15'), null, 'fremdes Präfix');
  assert.strictEqual(matchNumber(rows, '99'), null);
  assert.strictEqual(matchNumber(rows, 'abc'), null, 'ohne Ziffer nur genaue Nummer');
  assert.strictEqual(matchNumber(rows, ''), null);
});

test('Lookup: Auftrag, Kunde, Projekt und Teil über Nummer oder Kurzcode', async () => {
  const c = await api('/api/customers', 'POST', { name: 'Befehl AG' });
  const o1 = await api('/api/orders', 'POST', { title: 'Erster', customer_id: c.id });
  const o2 = await api('/api/orders', 'POST', { title: 'Zweiter', customer_id: c.id });
  const n2 = Number(o2.number.match(/(\d+)$/)[1]);
  assert.strictEqual((await lookup('order', o1.number)).id, o1.id, 'volle Nummer');
  assert.strictEqual((await lookup('order', String(n2))).id, o2.id, 'nur die laufende Nummer');
  assert.strictEqual((await lookup('customer', c.number.toLowerCase())).id, c.id);
  assert.strictEqual(await lookup('order', '999'), null, 'nicht gefunden → null, kein Fehler');

  const p = await api('/api/projects', 'POST', { name: 'Befehle' });
  assert.strictEqual((await lookup('project', String(Number(p.number)))).id, p.id, 'Projekt 1 statt 001');
  const it = await api(`/api/projects/${p.id}/items`, 'POST', { name: 'Halter', item_type: 'prt' });
  const byCode = await lookup('item', it.short_code.toLowerCase());
  assert.strictEqual(byCode.id, it.id, 'Kurzcode');
  assert.strictEqual(byCode.project_id, p.id, 'mit Projekt zum Öffnen');
  const withRev = await lookup('item', it.short_code + '-1');
  assert.strictEqual(withRev.id, it.id, 'Kurzcode mit Revision');
  assert.ok(withRev.revision_id, 'Revision dabei');
  assert.strictEqual((await lookup('item', it.item_number)).id, it.id, 'volle Teilenummer');
  assert.strictEqual(await lookup('unbekannt', '1'), null, 'unbekannter Typ');
});

// ── Befehlszeile im Frontend ──
// Nur die Befehlsdatei laden, mit den Helfern, die sie aus anderen Dateien braucht
function loadCmd({ admin = false } = {}) {
  const calls = [];
  const ctx = {
    calls, URLSearchParams,
    _t: (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => (v && k in v ? v[k] : m)),
    esc: s => String(s),
    isAdmin: () => admin,
    document: { getElementById: () => null, querySelector: () => null },
  };
  for (const f of ['gotoView', 'openOrderModal', 'openProjectAndItem', 'onSearch', 'onSearchEnter', 'openHelp'])
    ctx[f] = (...a) => { calls.push([f, ...a]); return Promise.resolve(); };
  vm.createContext(ctx);
  vm.runInContext(read('js/24-befehle.js') + '; this._cmdParse = _cmdParse; this._cmdEntries = _cmdEntries; this._cmdAll = _cmdAll; this._cmdCheatsheetHtml = _cmdCheatsheetHtml;', ctx);
  return ctx;
}

test('Befehl: Kürzel, Nummer, „+“ und „/“ werden erkannt', () => {
  const C = loadCmd();
  const p = s => { const r = C._cmdParse(s); return r && [r.cmd.code, r.create, r.arg]; };
  assert.deepStrictEqual(p('AU'), ['AU', false, '']);
  assert.deepStrictEqual(p(' au '), ['AU', false, ''], 'klein und mit Leerzeichen');
  assert.deepStrictEqual(p('AU 15'), ['AU', false, '15']);
  assert.deepStrictEqual(p('AU 2026-015'), ['AU', false, '2026-015']);
  assert.deepStrictEqual(p('AU+'), ['AU', true, '']);
  assert.deepStrictEqual(p('AU +'), ['AU', true, ''], '„+“ mit Leerzeichen');
  assert.deepStrictEqual(p('/AU 15'), ['AU', false, '15'], 'SAP-Schreibweise mit /');
  assert.deepStrictEqual(p('än 3'), ['AE', false, '3'], 'Umlaut-Kürzel');
  assert.deepStrictEqual(p('TE K7M-2'), ['TE', false, 'K7M-2'], 'Teil über Kurzcode');
  assert.deepStrictEqual(p('SU Halter PETG'), ['SU', false, 'Halter PETG'], 'Suche nimmt jedes Wort');
});

test('Befehl: normale Suchwörter und Kurzcodes bleiben Suche', () => {
  const C = loadCmd();
  for (const s of ['K7M', 'K7M-2', 'AUF-2026-015', 'Halter', 'PA 12', 'PA12', 'PETG', 'A', '', 'DB 5', 'ES+', 'P1042-prt-0012 rev3'])
    assert.strictEqual(C._cmdParse(s), null, s);
  assert.strictEqual(C._cmdEntries('Halter').length, 0, 'keine Liste → Suche wie bisher');
});

test('Befehl: Liste zeigt Öffnen, Neu und die Suche als Ausweg', () => {
  const C = loadCmd();
  const t = s => JSON.parse(JSON.stringify(C._cmdEntries(s).map(x => x.text)));   // Arrays aus dem vm-Kontext
  assert.deepStrictEqual(t('AU'), ['Aufträge öffnen', 'Neuer Auftrag', 'Stattdessen suchen nach „AU“']);
  assert.deepStrictEqual(t('AU 15'), ['Auftrag 15 öffnen', 'Stattdessen suchen nach „AU 15“']);
  assert.deepStrictEqual(t('AN+'), ['Neues Angebot', 'Stattdessen suchen nach „AN+“']);
  assert.deepStrictEqual(t('DB'), ['Dashboard öffnen', 'Stattdessen suchen nach „DB“'], 'ohne Neu');
  assert.deepStrictEqual(t('SU Halter'), ['Suchen nach „Halter“']);
  assert.strictEqual(C._cmdEntries('AU 15').at(-1).search, 'AU 15', 'Ausweg sucht den ganzen Text');
});

test('Befehl: „/“ listet alle, „/a“ filtert; Kennzahlen nur für Admins', () => {
  const codes = (C, s) => JSON.parse(JSON.stringify(C._cmdEntries(s).map(x => x.code)));
  const user = loadCmd(), admin = loadCmd({ admin: true });
  const all = codes(user, '/');
  assert.ok(all.length >= 18, 'alle Befehle');
  assert.strictEqual(new Set(all).size, all.length, 'kein Kürzel doppelt');
  assert.ok(!all.includes('KZ') && codes(admin, '/').includes('KZ'), 'Kennzahlen nur für Admins');
  assert.deepStrictEqual(codes(user, '/a'), ['AE', 'AU', 'AN'], 'nach Kürzel');
  assert.ok(codes(user, '/lief').includes('LF'), 'nach Name');
  // Kein Kürzel darf ein Werkstoff sein, nach dem man sucht
  for (const w of ['PA', 'PC', 'PE', 'PP', 'PS', 'PU']) assert.ok(!all.includes(w), w);
});

test('Befehl: Neu öffnet erst die Liste, dann den Dialog', async () => {
  const C = loadCmd();
  await C._cmdEntries('AN+')[0].run();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(C.calls)), [['gotoView', 'orders'], ['openOrderModal', null, { status: 'QUOTE' }]]);
});

// ── Suche: blieb nach dem Öffnen eines Treffers stumm ──
test('Suche: nach einem geöffneten Projekt baut die nächste Suche die Liste neu auf', () => {
  // _showSearch darf sich nicht allein auf state.view verlassen
  const src = read('js/05-erp-views.js');
  const fn = src.slice(src.indexOf('function _showSearch'), src.indexOf('// Enter — auch vom Barcode-Scanner'));
  const calls = [];
  const ctx = { state: { view: 'search' }, document: { getElementById: () => null },
    gotoView: v => calls.push(['gotoView', v]), _runSearch: q => calls.push(['_runSearch', q]) };
  vm.createContext(ctx);
  vm.runInContext(fn + '; this._showSearch = _showSearch;', ctx);
  ctx._showSearch('Halter');
  assert.deepStrictEqual(calls, [['gotoView', 'search']], 'Ergebnisliste fehlt → Suche neu aufbauen');
  // Und openProject setzt die Ansicht, damit state.view stimmt
  const op = read('js/02-plm-browse.js');
  const body = op.slice(op.indexOf('async function openProject('), op.indexOf('async function openProjectAndItem'));
  assert.match(body, /state\.view = 'projects'/);
});

// ── Cheatsheet (kuerzel.html) ──
test('Cheatsheet: jedes Kürzel steht drin, mit Nummer und Neu, wo es das gibt', () => {
  const C = loadCmd();   // auch als Nicht-Admin: das Cheatsheet zeigt alle, Kennzahlen markiert
  const html = C._cmdCheatsheetHtml();
  const all = JSON.parse(JSON.stringify(C._cmdAll().map(c => ({ code: c.code, find: !!c.find, create: !!c.create, alias: c.alias || [] }))));
  for (const c of all) {
    assert.ok(html.includes(`<kbd>${c.code}</kbd>`), `${c.code} fehlt`);
    assert.strictEqual(html.includes(`<kbd>${c.code} 15</kbd>`), c.find, `${c.code}: Nummer öffnen`);
    assert.strictEqual(html.includes(`<kbd>${c.code}+</kbd>`), c.create, `${c.code}: Neu`);
    for (const a of c.alias) assert.ok(html.includes(`<kbd>${a}</kbd>`), `Alias ${a}`);
  }
  // Jedes Kürzel genau einmal in der Tabelle — keins doppelt in zwei Gruppen
  const table = html.slice(html.indexOf('<tbody>'), html.indexOf('</tbody>'));
  const codes = [...table.matchAll(/<td class="ks-code"><kbd>(\w+)<\/kbd>/g)].map(m => m[1]);
  assert.deepStrictEqual([...codes].sort(), all.map(c => c.code).sort());
  assert.match(html, /Kennzahlen <span class="ks-note">nur Admin/);
});

test('Cheatsheet: neues Kürzel ohne Gruppe landet unter „Weitere“', () => {
  const C = loadCmd();
  vm.runInContext(`const _orig = _cmdAll; _cmdAll = () => [..._orig(), { code: 'ZZ', label: 'Test' }];`, C);
  assert.match(C._cmdCheatsheetHtml(), /Weitere<\/th><\/tr><tr>\s*<td class="ks-code"><kbd>ZZ<\/kbd>/);
});

test('Cheatsheet: kuerzel.html lädt Sprache, Befehle und alles, was sie brauchen', () => {
  const html = read('kuerzel.html');
  const order = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
  assert.deepStrictEqual(order, ['lang/en.js', 'js/00-i18n.js', 'js/24-befehle.js']);
  // Im Browser laden: Ohne esc und isAdmin aus der Oberfläche fiele die Seite um
  let body = '';
  const ctx = { console, localStorage: { getItem: () => null }, navigator: { language: 'de-CH' },
    document: { documentElement: {}, body: null, title: '', getElementById: () => ({ set innerHTML(v) { body = v; } }) } };
  vm.createContext(ctx);
  for (const m of html.matchAll(/<script(?: src="([^"]+)")?>([\s\S]*?)<\/script>/g)) {
    if (/localStorage\.getItem\('plm\.theme'\)/.test(m[2])) continue;   // Farbschema im <head>
    vm.runInContext(m[1] ? read(m[1]) : m[2], ctx, { filename: m[1] || 'kuerzel.html' });
  }
  assert.match(ctx.document.title, /Kürzel/);
  assert.match(body, /<kbd>AU 15<\/kbd>/);
  assert.match(body, /window\.print\(\)/);
});

test('Cheatsheet: Server liefert kuerzel.html aus', async () => {
  const r = await fetch(BASE + '/kuerzel.html');
  assert.strictEqual(r.status, 200);
  assert.match(await r.text(), /cheatsheetStandalone\(\)/);
});
