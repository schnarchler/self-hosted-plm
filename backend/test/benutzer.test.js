// Benutzer für die Nachvollziehbarkeit: allein ohne Auswahl, ab zwei Personen
// „Wer ist dran?", Rollen User / Superuser / Admin, PIN, Nachfragen nach
// einer Pause. Die Person steht in jedem Historien-Eintrag und bei der Freigabe.
//
// Ausführen:  npm test   (im backend/-Ordner)

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 3990;
const BASE = `http://127.0.0.1:${PORT}`;
let serverProc, tmp;

// Anfrage als bestimmte Person (Cookie) — liefert Status, Antwort und neues Cookie
async function req(url, { method = 'GET', body, cookie } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const r = await fetch(BASE + url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const set = (r.headers.getSetCookie?.() || []).find(c => c.startsWith('plm_user_'));
  return { status: r.status, body: await r.json().catch(() => null), cookie: set ? set.split(';')[0] : null };
}
async function ok(url, opts) {
  const r = await req(url, opts);
  assert.ok(r.status === 200, `${opts?.method || 'GET'} ${url} → ${r.status} ${JSON.stringify(r.body)}`);
  return r;
}
const log = async pred => (await ok('/api/changelog?limit=100')).body.find(pred);
async function upload(revId, cookie) {
  const form = new FormData();
  form.append('file', new Blob(['solid a\nendsolid a\n']), 'teil.stl');
  const r = await fetch(`${BASE}/api/revisions/${revId}/datasets`, { method: 'POST', body: form, headers: { Cookie: cookie } });
  assert.strictEqual(r.status, 200);
}

async function startServer() {
  serverProc = spawn('node', [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PLM_DATA_DIR: path.join(tmp, 'data'), PLM_PORT: String(PORT), PLM_CONFIG: path.join(tmp, 'plm.config') },
    stdio: 'ignore',
  });
  let up = false;
  for (let i = 0; i < 60 && !up; i++) {
    try { await fetch(BASE + '/api/stats'); up = true; }
    catch { await new Promise(r => setTimeout(r, 200)); }
  }
  if (!up) throw new Error('Server startet nicht');
}
// Beenden und warten, bis Port und Sperre frei sind
async function stopServer() {
  const done = new Promise(r => serverProc.once('exit', r));
  serverProc.kill();
  await done;
}

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plm-user-'));
  fs.mkdirSync(path.join(tmp, 'data'));
  fs.writeFileSync(path.join(tmp, 'plm.config'), 'data_dir=' + path.join(tmp, 'data') + '\n');
  await startServer();
  // Standard-Pflichtpunkte ausschalten: die Tests geben auch Teile ohne Datei und Gewicht frei
  await fetch(BASE + '/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ release_checks: '' }) });
});
after(async () => {
  // Erst warten, bis der Server beendet ist: beim Beenden schreibt er die
  // Datenbank noch weg und legte den Ordner sonst nach dem Löschen neu an
  if (serverProc && serverProc.exitCode === null && serverProc.signalCode === null) {
    const exited = new Promise(r => serverProc.once('exit', r));
    serverProc.kill();
    await exited;
  }
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
});

const ids = {};
let anna, ben, cleo;   // Cookies

test('Ohne Personen: alles wie bisher, Historie ohne Namen', async () => {
  const s = (await ok('/api/session')).body;
  assert.deepStrictEqual([s.mode, s.user], ['none', null]);
  const p = (await ok('/api/projects', { method: 'POST', body: { name: 'Vorher' } })).body;
  const entry = await log(e => e.entity_type === 'project' && e.entity_id === p.id);
  assert.ok(entry, 'Eintrag da');
  assert.strictEqual(entry.user_name, null);
});

test('Allein: keine Auswahl, die Person ist Admin und steht in Historie und Freigabe', async () => {
  const a = (await ok('/api/users', { method: 'POST', body: { name: '  Anna  Muster ', role: 'user' } })).body;
  assert.deepStrictEqual([a.name, a.role], ['Anna Muster', 'admin'], 'die erste Person ist Admin');
  ids.anna = a.id;
  const s = (await ok('/api/session')).body;
  assert.deepStrictEqual([s.mode, s.user.name, s.user.role], ['single', 'Anna Muster', 'admin']);

  const proj = (await ok('/api/projects', { method: 'POST', body: { name: 'Allein' } })).body;
  const teil = (await ok(`/api/projects/${proj.id}/items`, { method: 'POST', body: { name: 'Winkel', item_type: 'prt' } })).body;
  const rev = (await ok(`/api/items/${teil.id}`)).body.revisions[0];
  await ok(`/api/revisions/${rev.id}/status`, { method: 'PUT', body: { status: 'REV' } });
  await ok(`/api/revisions/${rev.id}/status`, { method: 'PUT', body: { status: 'REL', released_by: 'Gefälscht' } });
  assert.strictEqual((await ok(`/api/items/${teil.id}`)).body.revisions[0].released_by, 'Anna Muster',
    'Name aus der Sitzung, nicht vom Browser');
  const entry = await log(e => e.entity_type === 'revision' && e.entity_id === rev.id && e.action === 'Status → REL');
  assert.strictEqual(entry.user_name, 'Anna Muster');
});

test('Zweite Person: Team-Modus, die bisherige bleibt an diesem Gerät gewählt', async () => {
  const r = await ok('/api/users', { method: 'POST', body: { name: 'Ben', role: 'user' } });
  ids.ben = r.body.id;
  assert.match(r.cookie, new RegExp(`^plm_user_${PORT}=`), 'Cookie hängt am Port');
  anna = r.cookie;
  const s = (await ok('/api/session', { cookie: anna })).body;
  assert.deepStrictEqual([s.mode, s.user.name], ['team', 'Anna Muster']);
  assert.deepStrictEqual(s.users.map(u => u.name).sort(), ['Anna Muster', 'Ben']);
  assert.ok(!('pin_hash' in s.users[0]), 'kein PIN-Hash im Browser');

  // Ohne Auswahl: lesen ja, ändern nein
  assert.strictEqual((await req('/api/projects')).status, 200);
  const nobody = await req('/api/projects', { method: 'POST', body: { name: 'Niemand' } });
  assert.deepStrictEqual([nobody.status, nobody.body.need_user], [401, true]);
  assert.strictEqual((await req('/api/parse-3mf', { method: 'POST' })).status !== 401, true, 'Auswerten ändert nichts');

  ids.cleo = (await ok('/api/users', { method: 'POST', body: { name: 'Cleo', role: 'superuser' }, cookie: anna })).body.id;
  assert.strictEqual((await req('/api/users', { method: 'POST', body: { name: 'ben' }, cookie: anna })).status, 400,
    'Name doppelt (Gross/Klein egal)');
});

test('Rollen: User ändert, Superuser gibt frei, Admin verwaltet', async () => {
  ben = (await ok('/api/session', { method: 'POST', body: { user_id: ids.ben } })).cookie;
  cleo = (await ok('/api/session', { method: 'POST', body: { user_id: ids.cleo } })).cookie;

  const proj = (await ok('/api/projects', { method: 'POST', body: { name: 'Team' }, cookie: ben })).body;
  const teil = (await ok(`/api/projects/${proj.id}/items`, { method: 'POST', body: { name: 'Lasche', item_type: 'prt' }, cookie: ben })).body;
  assert.strictEqual((await log(e => e.entity_type === 'item' && e.entity_id === teil.id)).user_name, 'Ben');
  const rev = (await ok(`/api/items/${teil.id}`)).body.revisions[0];

  await upload(rev.id, ben);
  assert.strictEqual((await log(e => e.entity_type === 'revision' && e.entity_id === rev.id && e.action === 'Datei hinzugefügt')).user_name,
    'Ben', 'auch beim Datei-Upload');

  await ok(`/api/revisions/${rev.id}/status`, { method: 'PUT', body: { status: 'REV' }, cookie: ben });
  const rel = await req(`/api/revisions/${rev.id}/status`, { method: 'PUT', body: { status: 'REL' }, cookie: ben });
  assert.strictEqual(rel.status, 403);
  assert.match(rel.body.error, /Freigeben dürfen nur Superuser und Admins/);
  await ok(`/api/revisions/${rev.id}/status`, { method: 'PUT', body: { status: 'REL' }, cookie: cleo });
  assert.strictEqual((await ok(`/api/items/${teil.id}`)).body.revisions[0].released_by, 'Cleo');

  // Änderungsantrag: anlegen darf jeder, genehmigen nur wer freigeben darf
  const ecr = (await ok('/api/ecrs', { method: 'POST', body: { title: 'Lasche kürzen', items: [{ item_id: teil.id }] }, cookie: ben })).body;
  assert.strictEqual(ecr.created_by, 'Ben');
  assert.strictEqual((await req(`/api/ecrs/${ecr.id}/decision`, { method: 'PUT', body: { approve: true }, cookie: ben })).status, 403);
  assert.strictEqual((await ok(`/api/ecrs/${ecr.id}/decision`, { method: 'PUT', body: { approve: true }, cookie: cleo })).body.decided_by, 'Cleo');

  assert.strictEqual((await req('/api/settings', { method: 'PUT', body: { company_name: 'X' }, cookie: cleo })).status, 403);
  await ok('/api/settings', { method: 'PUT', body: { font_scale: '1.1' }, cookie: ben });
  await ok('/api/settings', { method: 'PUT', body: { theme: 'angepasst', sort_projects: 'name', sort_items: 'name', project_view: 'tiles', purchasing_tab: 'suppliers' }, cookie: ben });
  assert.strictEqual((await req(`/api/projects/${proj.id}`, { method: 'DELETE', cookie: cleo })).status, 403, 'Stammdaten löscht der Admin');
  const order = (await ok('/api/orders', { method: 'POST', body: { title: 'Weg damit' }, cookie: ben })).body;
  // ERP-Verlauf: nur Admins sehen ihn, getrennt von der PLM-Historie
  assert.strictEqual((await ok(`/api/orders/${order.id}`, { cookie: ben })).body.changelog, undefined);
  assert.strictEqual((await ok(`/api/orders/${order.id}`, { cookie: cleo })).body.changelog, undefined);
  assert.strictEqual((await req('/api/erp-log', { cookie: ben })).status, 403);
  // Ganze Datenbank, Sicherungen und Dateiablage nur für Admins
  for (const url of ['/api/export', '/api/export-named', '/api/backups', '/api/file-index', '/api/kpi']) {
    assert.strictEqual((await req(url, { cookie: cleo })).status, 403, url);
    assert.strictEqual((await req(url, { cookie: anna })).status, 200, url);
  }
  const bak = (await ok('/api/backups', { method: 'POST', cookie: anna })).body.name;
  const dl = `/api/backups/${encodeURIComponent(bak)}/download`;
  assert.strictEqual((await req(dl, { cookie: cleo })).status, 403, 'Sicherung herunterladen nur Admins');
  assert.strictEqual((await req(dl, { cookie: anna })).status, 200);
  assert.strictEqual((await req('/api/erp-log')).status, 403, 'ohne Auswahl auch nicht');
  assert.strictEqual((await ok(`/api/orders/${order.id}`, { cookie: anna })).body.changelog[0].user_name, 'Ben');
  assert.ok((await ok('/api/erp-log', { cookie: anna })).body.some(e => e.entity_id === order.id && e.action === 'Erstellt'));
  assert.ok(!(await log(e => e.entity_type === 'order')), 'nicht in der PLM-Historie');
  await ok(`/api/orders/${order.id}`, { method: 'DELETE', cookie: ben });
  assert.strictEqual((await req('/api/users', { method: 'POST', body: { name: 'Dora' }, cookie: cleo })).status, 403);
  for (const body of [{ active: false }, { name: 'Umbenannt' }, { role: 'admin' }]) {
    assert.strictEqual((await req(`/api/users/${ids.ben}`, { method: 'PUT', body, cookie: cleo })).status, 403,
      'nur Admins verwalten Personen: ' + JSON.stringify(body));
  }
  assert.strictEqual((await req(`/api/users/${ids.cleo}`, { method: 'PUT', body: { role: 'admin' }, cookie: cleo })).status, 403,
    'auch sich selbst nicht zum Admin machen');
});

test('Farben: jede Person bekommt eine eigene, der Admin kann sie ändern', async () => {
  const users = (await ok('/api/users', { cookie: anna })).body.filter(u => u.active);
  const colors = users.map(u => u.color);
  assert.ok(colors.every(c => /^#[0-9a-f]{6}$/.test(c)), 'alle haben eine Farbe');
  assert.strictEqual(new Set(colors).size, colors.length, 'keine doppelt');
  assert.ok((await ok('/api/session', { cookie: anna })).body.users.every(u => u.color), 'auf den Kacheln');

  const ben0 = users.find(u => u.id === ids.ben).color;
  assert.strictEqual((await req(`/api/users/${ids.ben}`, { method: 'PUT', body: { color: 'rot' }, cookie: anna })).status, 400);
  assert.strictEqual((await req(`/api/users/${ids.ben}`, { method: 'PUT', body: { color: '#123456' }, cookie: cleo })).status, 403,
    'nur Admins');
  const b = (await ok(`/api/users/${ids.ben}`, { method: 'PUT', body: { color: '#ABCDEF' }, cookie: anna })).body;
  assert.strictEqual(b.color, '#abcdef');
  assert.strictEqual((await ok(`/api/users/${ids.ben}`, { method: 'PUT', body: { name: 'Ben' }, cookie: anna })).body.color, '#abcdef',
    'andere Änderungen lassen die Farbe');
  await ok(`/api/users/${ids.ben}`, { method: 'PUT', body: { color: ben0 }, cookie: anna });
});

test('Funktion: frei wählbar, auf den Kacheln und bei den Zeiten', async () => {
  assert.strictEqual((await req(`/api/users/${ids.ben}`, { method: 'PUT', body: { job_title: 'Chef' }, cookie: cleo })).status, 403,
    'nur Admins');
  const b = (await ok(`/api/users/${ids.ben}`, { method: 'PUT', body: { job_title: '  Konstrukteur  ' }, cookie: anna })).body;
  assert.strictEqual(b.job_title, 'Konstrukteur');
  assert.strictEqual((await ok('/api/session', { cookie: ben })).body.users.find(u => u.id === ids.ben).job_title, 'Konstrukteur',
    'auf der Kachel bei „Wer ist dran?“');
  assert.strictEqual((await ok('/api/users', { cookie: ben })).body.find(u => u.id === ids.ben).job_title, 'Konstrukteur',
    'für alle sichtbar');
  assert.ok((await log(e => e.entity_type === 'user' && e.entity_id === ids.ben && /Funktion Konstrukteur/.test(e.details || ''))),
    'in der Historie');

  const o = (await ok('/api/orders', { method: 'POST', body: { title: 'Funktion' }, cookie: ben })).body;
  await ok('/api/time-entries', { method: 'POST', body: { order_id: o.id, hours: 1 }, cookie: ben });
  assert.strictEqual((await ok(`/api/time-entries?order_id=${o.id}`, { cookie: ben })).body[0].user_job_title, 'Konstrukteur');
  await ok(`/api/orders/${o.id}`, { method: 'DELETE', cookie: anna });

  await ok(`/api/users/${ids.ben}`, { method: 'PUT', body: { job_title: '' }, cookie: anna });
  assert.strictEqual((await ok('/api/users', { cookie: anna })).body.find(u => u.id === ids.ben).job_title, null, 'leer entfernt sie');
});

test('Kontakt: E-Mail und Telefon der Person, Ansprechpartner auf Angebot, Auftrag und Rechnung', async () => {
  assert.strictEqual((await req(`/api/users/${ids.ben}`, { method: 'PUT', body: { email: 'b@firma.ch' }, cookie: cleo })).status, 403, 'nur Admins');
  assert.strictEqual((await req(`/api/users/${ids.ben}`, { method: 'PUT', body: { email: 'kein-mail' }, cookie: anna })).status, 400);
  const b = (await ok(`/api/users/${ids.ben}`, { method: 'PUT', body: { email: ' ben@firma.ch ', phone: ' 044  123 45 67 ', job_title: 'Konstrukteur' }, cookie: anna })).body;
  const u = (await ok('/api/users', { cookie: anna })).body.find(x => x.id === b.id);
  assert.deepStrictEqual([u.email, u.phone], ['ben@firma.ch', '044 123 45 67']);
  assert.ok(await log(e => e.entity_type === 'user' && /Telefon 044 123 45 67/.test(e.details || '')), 'in der Historie');

  // Neu angelegt: die angemeldete Person ist Ansprechpartner
  const o = (await ok('/api/orders', { method: 'POST', body: { title: 'Kontakt', status: 'QUOTE' }, cookie: ben })).body;
  assert.strictEqual(o.contact_user_id, ids.ben);
  assert.strictEqual((await ok(`/api/orders/${o.id}`, { cookie: anna })).body.contact_name, 'Ben');
  const q = (await ok(`/api/orders/${o.id}/order-quote-data`, { cookie: anna })).body;
  assert.deepStrictEqual(q.contact, { name: 'Ben', job_title: 'Konstrukteur', email: 'ben@firma.ch', phone: '044 123 45 67' },
    'auf dem Angebot steht der Ansprechpartner, nicht wer druckt');
  // Leere Angaben fehlen einfach; ohne Ansprechpartner steht da, wer den Beleg erstellt
  await ok(`/api/orders/${o.id}`, { method: 'PUT', body: { ...o, contact_user_id: null }, cookie: anna });
  const inv = (await ok(`/api/orders/${o.id}/invoice-data`, { cookie: anna })).body;
  assert.strictEqual(inv.contact.name, 'Anna Muster');
  assert.strictEqual(inv.contact.phone, null);
  const ch = (await ok(`/api/orders/${o.id}`, { cookie: anna })).body.changelog;
  assert.ok(ch.some(e => /Ansprechpartner/.test(e.details || '')), 'Wechsel in der Historie: ' + JSON.stringify(ch.map(e => e.details)));
  // Bearbeiten ohne das Feld lässt ihn stehen
  await ok(`/api/orders/${o.id}`, { method: 'PUT', body: { ...o, contact_user_id: ids.ben }, cookie: anna });
  const { contact_user_id, ...rest } = o;
  await ok(`/api/orders/${o.id}`, { method: 'PUT', body: { ...rest, title: 'Kontakt 2' }, cookie: anna });
  assert.strictEqual((await ok(`/api/orders/${o.id}`, { cookie: anna })).body.contact_user_id, ids.ben);
  assert.strictEqual((await req(`/api/orders/${o.id}`, { method: 'PUT', body: { ...o, contact_user_id: 9999 }, cookie: anna })).status, 400);

  await ok(`/api/orders/${o.id}`, { method: 'DELETE', cookie: anna });
  await ok(`/api/users/${ids.ben}`, { method: 'PUT', body: { email: '', phone: '', job_title: '' }, cookie: anna });
});

test('Wer ist dran?: Personen alphabetisch, egal wer zuletzt dran war', async () => {
  const names = (await ok('/api/session', { cookie: ben })).body.users.map(u => u.name);
  assert.deepStrictEqual(names, [...names].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })));
});

test('Stundensatz pro Person: Zeiten tragen die Person, das Datenblatt rechnet die Entwicklungskosten', async () => {
  const proj = (await ok('/api/projects', { method: 'POST', body: { name: 'Kosten' }, cookie: anna })).body;
  const teil = (await ok(`/api/projects/${proj.id}/items`, { method: 'POST', body: { name: 'Halter', item_type: 'prt' }, cookie: anna })).body;
  const item = () => ok(`/api/items/${teil.id}`, { cookie: anna }).then(r => r.body);

  await ok('/api/time-entries', { method: 'POST', body: { item_id: teil.id, hours: 2 }, cookie: ben });
  let it = await item();
  assert.deepStrictEqual([it.dev_hours, it.dev_cost], [2, null], 'ohne Satz keine Kosten');

  // Satz nur durch Admins, sehen nur Admins
  assert.strictEqual((await req(`/api/users/${ids.ben}`, { method: 'PUT', body: { hourly_rate: 80 }, cookie: cleo })).status, 403);
  assert.strictEqual((await req(`/api/users/${ids.ben}`, { method: 'PUT', body: { hourly_rate: 'viel' }, cookie: anna })).status, 400);
  await ok(`/api/users/${ids.ben}`, { method: 'PUT', body: { hourly_rate: 80 }, cookie: anna });
  assert.strictEqual((await ok('/api/users', { cookie: anna })).body.find(u => u.id === ids.ben).hourly_rate, 80);
  assert.ok(!('hourly_rate' in (await ok('/api/users', { cookie: ben })).body[0]), 'nicht für User');

  it = await item();
  assert.deepStrictEqual([it.dev_cost, it.dev_hours_unpriced], [160, 0], 'Ben: 2 h × 80');
  const entries = (await ok(`/api/time-entries?item_id=${teil.id}`, { cookie: anna })).body;
  assert.strictEqual(entries[0].user_name, 'Ben', 'Person aus der Sitzung');

  // Cleo ohne eigenen Satz: Standard-Stundensatz, sonst „ohne Satz“
  const te = (await ok('/api/time-entries', { method: 'POST', body: { item_id: teil.id, hours: 1, user_id: ids.cleo }, cookie: anna })).body;
  assert.strictEqual(te.user_id, ids.cleo, 'Person wählbar');
  it = await item();
  assert.deepStrictEqual([it.dev_hours, it.dev_cost, it.dev_hours_unpriced], [3, 160, 1]);
  await ok('/api/settings', { method: 'PUT', body: { hourly_rate: '100' }, cookie: anna });
  it = await item();
  assert.deepStrictEqual([it.dev_cost, it.dev_hours_unpriced], [260, 0], '+ 1 h × Standard 100');

  // Person ändern; ohne user_id bleibt sie beim Bearbeiten
  await ok(`/api/time-entries/${te.id}`, { method: 'PUT', body: { date: '2026-11-01', hours: 1, user_id: ids.ben }, cookie: anna });
  await ok(`/api/time-entries/${te.id}`, { method: 'PUT', body: { date: '2026-11-01', hours: 1 }, cookie: anna });
  assert.strictEqual((await item()).dev_cost, 240, 'jetzt 3 h × 80');

  // Baugruppe: Kosten der Teile in der Stückliste zählen mit
  const bg = (await ok(`/api/projects/${proj.id}/items`, { method: 'POST', body: { name: 'Gestell', item_type: 'asm' }, cookie: anna })).body;
  const bgRev = (await ok(`/api/items/${bg.id}`, { cookie: anna })).body.revisions[0];
  await ok(`/api/revisions/${bgRev.id}/bom`, { method: 'POST', body: { child_item_id: teil.id, quantity: 1 }, cookie: anna });
  const bgItem = (await ok(`/api/items/${bg.id}`, { cookie: anna })).body;
  assert.strictEqual(bgItem.dev_cost, 240);
  assert.strictEqual(bgItem.revisions[0].bom[0].dev_cost, 240);

  // Der Satz wird beim Erfassen festgehalten: eine Erhöhung gilt nur für neue Zeiten
  const neu = (await ok('/api/time-entries', { method: 'POST', body: { item_id: teil.id, hours: 1 }, cookie: ben })).body;
  assert.ok(!('hourly_rate' in neu), 'User sieht keinen Satz');
  assert.strictEqual((await ok(`/api/time-entries?item_id=${teil.id}`, { cookie: anna })).body.find(e => e.id === neu.id).hourly_rate, 80,
    'Satz der Person beim Erfassen');
  await ok(`/api/users/${ids.ben}`, { method: 'PUT', body: { hourly_rate: 120 }, cookie: anna });
  // 2 h ohne Satz beim Erfassen → heutiger Satz 120; 2 h mit festgehaltenen 80
  assert.strictEqual((await item()).dev_cost, 400, '2 × 120 + 2 × 80 — die Erhöhung wirkt nicht auf festgehaltene Sätze');
  await ok('/api/time-entries', { method: 'POST', body: { item_id: teil.id, hours: 1 }, cookie: ben });
  assert.strictEqual((await item()).dev_cost, 520, '+ 1 h × 120');
  await ok(`/api/time-entries/${neu.id}`, { method: 'PUT', body: { date: '2026-11-02', hours: 1, user_id: ids.ben }, cookie: anna });
  assert.strictEqual((await item()).dev_cost, 520, 'gleiche Person: Satz bleibt beim Bearbeiten');

  // Übersicht nach Person — Stunden für alle, Kosten nur für Admins
  await ok('/api/time-entries', { method: 'POST', body: { item_id: teil.id, hours: 0.5, user_id: ids.cleo }, cookie: anna });
  const sum = (await ok(`/api/items/${teil.id}/time-summary`, { cookie: anna })).body;
  assert.deepStrictEqual(sum.map(r => [r.user_name, r.hours, r.cost]), [['Ben', 5, 520], ['Cleo', 0.5, 50]]);
  const sumBen = (await ok(`/api/items/${teil.id}/time-summary`, { cookie: ben })).body;
  assert.deepStrictEqual(sumBen.map(r => [r.user_name, r.hours, 'cost' in r]), [['Ben', 5, false], ['Cleo', 0.5, false]]);
  assert.ok(!('rate' in (await ok(`/api/time-entries?item_id=${teil.id}`, { cookie: ben })).body[0]), 'kein Satz für User');
  const bgSum = (await ok(`/api/items/${bg.id}/time-summary`, { cookie: anna })).body;
  assert.deepStrictEqual(bgSum.map(r => [r.hours, r.own_hours]), [[5, 0], [0.5, 0]], 'Baugruppe samt Stückliste');

  // Zeiten einer Person nach Projekt und Auftrag — nur für Admins
  const auftrag = (await ok('/api/orders', { method: 'POST', body: { title: 'Montage' }, cookie: anna })).body;
  await ok('/api/time-entries', { method: 'POST', body: { order_id: auftrag.id, hours: 2, billable: 1, date: '2020-03-05' }, cookie: ben });
  assert.strictEqual((await req(`/api/users/${ids.ben}/time-report`, { cookie: ben })).status, 403, 'nicht für User');
  const rep = (await ok(`/api/users/${ids.ben}/time-report`, { cookie: anna })).body;
  assert.strictEqual(rep.user.name, 'Ben');
  assert.deepStrictEqual([rep.total.hours, rep.total.billable_hours], [8, 2]);
  assert.deepStrictEqual(rep.projects.map(p => [p.name, p.hours, p.cost, p.items.map(i => i.name)]), [['Kosten', 5, 520, ['Halter']]]);
  // Der Auftrag aus dem Funktions-Test ist gelöscht: die Stunde bleibt, mit Nummer und Titel von damals
  assert.deepStrictEqual(rep.orders.map(o => [o.hours, o.billable_hours, !!o.deleted, o.id]), [[2, 2, false, auftrag.id], [1, 0, true, null]]);
  assert.match(rep.orders[1].title, / – Funktion$/);
  const r2020 = (await ok(`/api/users/${ids.ben}/time-report?from=2020-01-01&to=2020-12-31`, { cookie: anna })).body;
  assert.deepStrictEqual([r2020.total.hours, r2020.projects.length, r2020.orders.length], [2, 0, 1], 'Zeitraum');
  assert.strictEqual((await ok('/api/users/none/time-report', { cookie: anna })).body.user, null, 'ohne Person');

  // Verrechnet wird zum Standard-Stundensatz 100, nicht zum internen Satz der Person (Ben 120)
  await ok('/api/time-entries', { method: 'POST', body: { order_id: auftrag.id, hours: 1, billable: 1, user_id: ids.cleo, date: '2020-03-06' }, cookie: anna });
  await ok('/api/time-entries', { method: 'POST', body: { order_id: auftrag.id, hours: 3, billable: 0, date: '2020-03-07' }, cookie: ben });
  const inv = (await ok(`/api/orders/${auftrag.id}/invoice-data`, { cookie: anna })).body;
  assert.deepStrictEqual(inv.amounts.work.filter(w => w.kind === 'time').map(w => [w.hours, w.rate]), [[2, 100], [1, 100]]);
  const od = (await ok(`/api/orders/${auftrag.id}`, { cookie: anna })).body;
  assert.ok(Math.abs(od.invoice_total - 300 * (1 + (od.include_tax ? od.tax_rate / 100 : 0))) < 0.001, 'Total wie auf der Rechnung');
  // Den Verrechnungssatz sehen alle — er steht ohnehin auf der Rechnung —, den Satz der Person nur Admins
  const asBen = (await ok(`/api/time-entries?order_id=${auftrag.id}`, { cookie: ben })).body;
  assert.deepStrictEqual(asBen.map(e => [e.hours, e.bill_rate, 'rate' in e]), [[3, undefined, false], [1, 100, false], [2, 100, false]]);
  const dl = (await ok(`/api/orders/${auftrag.id}/to-delivery`, { method: 'POST', body: { include_time: true }, cookie: anna })).body;
  const dItems = (await ok(`/api/deliveries/${dl.id}`, { cookie: anna })).body.items.filter(i => i.unit === 'h');
  assert.deepStrictEqual(dItems.map(i => [i.quantity, i.unit_price]), [[2, 100], [1, 100]], 'Produktionsauftrag übernimmt den Satz');
  await ok(`/api/orders/${auftrag.id}`, { method: 'DELETE', cookie: anna });

  // Teil gelöscht: Zeiten bleiben im Projekt, als gelöscht; nicht mehr in der Liste des Teils
  const weg = (await ok(`/api/projects/${proj.id}/items`, { method: 'POST', body: { name: 'Probe', item_type: 'prt' }, cookie: anna })).body;
  await ok('/api/time-entries', { method: 'POST', body: { item_id: weg.id, hours: 1.5 }, cookie: ben });
  await ok(`/api/items/${weg.id}`, { method: 'DELETE', cookie: anna });
  let kosten = (await ok(`/api/users/${ids.ben}/time-report`, { cookie: anna })).body.projects.find(p => p.name === 'Kosten');
  assert.strictEqual(kosten.hours, 6.5);
  const probe = kosten.items.find(i => i.deleted);
  assert.deepStrictEqual([probe.name, probe.hours, probe.id], [`${weg.item_number} – Probe`, 1.5, null]);
  assert.strictEqual((await ok(`/api/time-entries?item_id=${weg.id}`, { cookie: anna })).body.length, 0);

  // Projekt gelöscht: Zeiten bleiben unter dem Projektnamen von damals
  const p2 = (await ok('/api/projects', { method: 'POST', body: { name: 'Kurzlebig' }, cookie: anna })).body;
  const t2 = (await ok(`/api/projects/${p2.id}/items`, { method: 'POST', body: { name: 'Muster', item_type: 'prt' }, cookie: anna })).body;
  await ok('/api/time-entries', { method: 'POST', body: { item_id: t2.id, hours: 0.25 }, cookie: ben });
  await ok(`/api/projects/${p2.id}`, { method: 'DELETE', cookie: anna });
  const dp = (await ok(`/api/users/${ids.ben}/time-report`, { cookie: anna })).body.projects.find(p => p.deleted);
  assert.deepStrictEqual([dp.name, dp.hours, dp.items[0].name, dp.items[0].deleted], [`${p2.number} · Kurzlebig`, 0.25, `${t2.item_number} – Muster`, true]);

  await ok('/api/settings', { method: 'PUT', body: { hourly_rate: '' }, cookie: anna });
  await ok(`/api/users/${ids.ben}`, { method: 'PUT', body: { hourly_rate: '' }, cookie: anna });
  assert.strictEqual((await ok('/api/users', { cookie: anna })).body.find(u => u.id === ids.ben).hourly_rate, null, 'leer entfernt den Satz');
});

test('Zeiterfassung: Nicht-Admins nur für sich selbst, Admins für alle', async () => {
  const proj = (await ok('/api/projects', { method: 'POST', body: { name: 'Eigene Zeiten' }, cookie: anna })).body;
  const teil = (await ok(`/api/projects/${proj.id}/items`, { method: 'POST', body: { name: 'Lager', item_type: 'prt' }, cookie: anna })).body;

  // Ben (User) und Cleo (Superuser) wählen eine andere Person — gebucht wird trotzdem auf sie selbst
  const b = (await ok('/api/time-entries', { method: 'POST', body: { item_id: teil.id, hours: 1, user_id: ids.cleo }, cookie: ben })).body;
  assert.strictEqual(b.user_id, ids.ben, 'User erfasst nur für sich');
  const c = (await ok('/api/time-entries', { method: 'POST', body: { item_id: teil.id, hours: 1, user_id: null }, cookie: cleo })).body;
  assert.strictEqual(c.user_id, ids.cleo, 'Superuser auch, auch nicht „ohne Person“');

  // Fremde Einträge weder bearbeiten noch löschen; eigene schon, ohne die Person zu wechseln
  assert.strictEqual((await req(`/api/time-entries/${c.id}`, { method: 'PUT', body: { date: '2026-11-03', hours: 2 }, cookie: ben })).status, 403);
  assert.strictEqual((await req(`/api/time-entries/${c.id}`, { method: 'DELETE', cookie: ben })).status, 403);
  await ok(`/api/time-entries/${b.id}`, { method: 'PUT', body: { date: '2026-11-03', hours: 2, user_id: ids.cleo }, cookie: ben });
  let entries = (await ok(`/api/time-entries?item_id=${teil.id}`, { cookie: anna })).body;
  assert.deepStrictEqual(entries.find(e => e.id === b.id).user_id, ids.ben, 'Person bleibt Ben');
  assert.strictEqual(entries.find(e => e.id === b.id).hours, 2);

  // Admin erfasst und ändert für andere
  const a = (await ok('/api/time-entries', { method: 'POST', body: { item_id: teil.id, hours: 1, user_id: ids.ben }, cookie: anna })).body;
  assert.strictEqual(a.user_id, ids.ben);
  await ok(`/api/time-entries/${c.id}`, { method: 'PUT', body: { date: '2026-11-03', hours: 1, user_id: ids.ben }, cookie: anna });
  await ok(`/api/time-entries/${b.id}`, { method: 'DELETE', cookie: ben });
  assert.strictEqual((await req('/api/time-entries/999999', { method: 'DELETE', cookie: ben })).status, 404);
  await ok(`/api/projects/${proj.id}`, { method: 'DELETE', cookie: anna });
});

test('Stoppuhr: jede Person hat ihre eigene', async () => {
  const proj = (await ok('/api/projects', { method: 'POST', body: { name: 'Uhren' }, cookie: anna })).body;
  await ok('/api/timer', { method: 'POST', body: { project_id: proj.id }, cookie: ben });
  assert.strictEqual((await ok('/api/timer', { cookie: anna })).body, null, 'Annas Uhr läuft nicht');
  await ok('/api/timer', { method: 'POST', body: { project_id: proj.id, description: 'Anna' }, cookie: anna });
  assert.deepStrictEqual([(await ok('/api/timer', { cookie: ben })).body.description, (await ok('/api/timer', { cookie: anna })).body.description], ['', 'Anna']);
  await ok('/api/timer', { method: 'DELETE', cookie: ben });
  assert.strictEqual((await ok('/api/timer', { cookie: ben })).body, null);
  assert.ok((await ok('/api/timer', { cookie: anna })).body, 'Bens Stopp lässt Annas Uhr laufen');
  await ok('/api/timer', { method: 'DELETE', cookie: anna });
});

test('Erinnerung: Tage mit Änderungen, aber ohne erfasste Zeit — je Person', async () => {
  const iso = d => d.toLocaleDateString('sv-SE');
  const today = iso(new Date()), tomorrow = iso(new Date(Date.now() + 864e5));
  // Eigene Person: die anderen haben heute in früheren Tests schon Zeit erfasst
  const dora = (await ok('/api/users', { method: 'POST', body: { name: 'Dora' }, cookie: anna })).body;
  const doraCookie = (await ok('/api/session', { method: 'POST', body: { user_id: dora.id } })).cookie;
  const proj = (await ok('/api/projects', { method: 'POST', body: { name: 'Vergessen' }, cookie: doraCookie })).body;
  const dayOf = async (cookie, ref) => (await ok(`/api/time-reminder?today=${ref}`, { cookie })).body.find(d => d.date === today);

  assert.strictEqual(await dayOf(doraCookie, today), undefined, 'der laufende Tag zählt noch nicht');
  const d = await dayOf(doraCookie, tomorrow);
  assert.ok(d && d.changes >= 1, 'am nächsten Tag: heute gearbeitet, keine Zeit');
  assert.ok(d.targets.some(t => t.kind === 'project' && t.id === proj.id && t.name === 'Vergessen'), 'mit dem Projekt als Vorschlag');
  const a = await dayOf(anna, tomorrow);
  assert.ok(!a || !a.targets.some(t => t.kind === 'project' && t.id === proj.id), 'Doras Arbeit erinnert nur Dora');

  await ok('/api/time-entries', { method: 'POST', body: { project_id: proj.id, date: today, hours: 1 }, cookie: doraCookie });
  assert.strictEqual(await dayOf(doraCookie, tomorrow), undefined, 'mit erfasster Zeit ist der Tag erledigt');
  assert.ok((await ok(`/api/time-reminder?today=${iso(new Date(Date.now() + 9 * 864e5))}`, { cookie: doraCookie })).body.every(x => x.date !== today),
    'älter als eine Woche: keine Erinnerung');
  await ok(`/api/users/${dora.id}`, { method: 'PUT', body: { active: false }, cookie: anna });
});

test('Normteile: alle legen an und ändern, löschen nur Admins', async () => {
  const sp = (await ok('/api/standard-parts', { method: 'POST', body: { designation: 'DIN 934 M3' }, cookie: ben })).body;
  await ok(`/api/standard-parts/${sp.id}`, { method: 'PUT', body: { ...sp, unit_price: 0.02 }, cookie: ben });
  for (const cookie of [ben, cleo]) {
    const r = await req(`/api/standard-parts/${sp.id}`, { method: 'DELETE', cookie });
    assert.strictEqual(r.status, 403, 'User und Superuser dürfen nicht löschen');
    assert.strictEqual(r.body.error, 'Das dürfen nur Admins.');
  }
  await ok(`/api/standard-parts/${sp.id}`, { method: 'DELETE', cookie: anna });
});

test('Rückmeldungen: jeder reicht ein, nur Admins sehen und erledigen sie', async () => {
  const sent = { kind: 'BUG', text: 'Dropdown abgeschnitten\nim Dialog',
    context: { view: 'Projekte', item: '003-prt-003 – Abdeckung', errors: ['GET /api/x → 500 kaputt'], pin_hash: 'nicht übernehmen' } };
  const { id } = (await ok('/api/feedback', { method: 'POST', body: sent, cookie: ben })).body;
  await ok('/api/feedback', { method: 'POST', body: { kind: 'IDEA', text: 'Dunkles Logo' }, cookie: cleo });
  assert.strictEqual((await req('/api/feedback', { method: 'POST', body: { kind: 'IDEA', text: '  ' }, cookie: ben })).status, 400);
  assert.strictEqual((await req('/api/feedback', { method: 'POST', body: { kind: 'LOB', text: 'x' }, cookie: ben })).status, 400);

  // „Wer ist dran?“ zeigt allen nur die Zahl offener Rückmeldungen (Markierung beim Admin), ohne Inhalt
  const sess = (await ok('/api/session')).body;
  assert.strictEqual(sess.open_feedback, 2);
  assert.ok(!('feedback' in sess) && !JSON.stringify(sess).includes('Dropdown'), 'kein Inhalt');

  // Auf dem Dashboard nur für Admins
  assert.deepStrictEqual((await ok('/api/dashboard', { cookie: cleo })).body.openFeedback, []);
  const dash = (await ok('/api/dashboard', { cookie: anna })).body.openFeedback;
  assert.deepStrictEqual(dash.map(f => f.kind), ['IDEA', 'BUG'], 'neueste zuerst');

  assert.strictEqual((await req('/api/feedback', { cookie: cleo })).status, 403);
  const f = (await ok('/api/feedback', { cookie: anna })).body.find(x => x.id === id);
  assert.deepStrictEqual([f.user_name, f.status, f.context.view, f.context.item, f.context.errors],
    ['Ben', 'OPEN', 'Projekte', '003-prt-003 – Abdeckung', ['GET /api/x → 500 kaputt']]);
  assert.ok(f.context.version, 'Version vom Server');
  assert.ok(!('pin_hash' in f.context), 'nur bekannte Felder');

  assert.strictEqual((await req(`/api/feedback/${id}`, { method: 'PUT', body: { done: true }, cookie: ben })).status, 403);
  const done = (await ok(`/api/feedback/${id}`, { method: 'PUT', body: { done: true }, cookie: anna })).body;
  assert.deepStrictEqual([done.status, done.done_by], ['DONE', 'Anna Muster']);
  const after = (await ok('/api/dashboard', { cookie: anna })).body;
  assert.deepStrictEqual([after.openFeedback.length, after.doneFeedback], [1, 1], 'erledigte nur noch gezählt');
  assert.strictEqual((await ok('/api/session', { cookie: cleo })).body.open_feedback, 1, 'erledigte nicht markiert');
  assert.strictEqual((await ok('/api/dashboard', { cookie: cleo })).body.doneFeedback, 0);
  assert.strictEqual((await req(`/api/feedback/${id}`, { method: 'DELETE', cookie: cleo })).status, 403);
  await ok(`/api/feedback/${id}`, { method: 'DELETE', cookie: anna });
  assert.ok(!(await ok('/api/feedback', { cookie: anna })).body.some(x => x.id === id));
});

test('Freigabe: direkt aus dem Entwurf, mit Vier-Augen-Prinzip über eine zweite Person', async () => {
  const proj = (await ok('/api/projects', { method: 'POST', body: { name: 'Vier Augen' }, cookie: ben })).body;
  const neu = async (name, cookie) => {
    const t = (await ok(`/api/projects/${proj.id}/items`, { method: 'POST', body: { name, item_type: 'prt' }, cookie })).body;
    return { id: t.id, rev: (await ok(`/api/items/${t.id}`)).body.revisions[0].id };
  };
  const status = (rev, s, cookie) => req(`/api/revisions/${rev}/status`, { method: 'PUT', body: { status: s }, cookie });

  // Ohne Vier-Augen-Prinzip: direkt freigeben
  const direkt = await neu('Direkt', ben);
  assert.strictEqual((await status(direkt.rev, 'REL', cleo)).status, 200);

  await ok('/api/settings', { method: 'PUT', body: { release_four_eyes: '1' }, cookie: anna });
  try {
    const a = await neu('Geprüft', ben);
    const r = await status(a.rev, 'REL', cleo);
    assert.strictEqual(r.status, 400, 'nicht direkt aus dem Entwurf');
    assert.match(r.body.error, /in Review setzen/);
    assert.strictEqual((await status(a.rev, 'REV', ben)).status, 200);
    assert.strictEqual((await ok(`/api/items/${a.id}`)).body.revisions[0].submitted_by.name, 'Ben');
    assert.strictEqual((await status(a.rev, 'REL', cleo)).status, 200, 'eine andere Person gibt frei');

    const b = await neu('Selbst', cleo);
    await status(b.rev, 'REV', cleo);
    const self = await status(b.rev, 'REL', cleo);
    assert.strictEqual(self.status, 403, 'wer eingereicht hat, gibt nicht selbst frei');
    assert.match(self.body.error, /zweite Person/);
    assert.strictEqual((await status(b.rev, 'REL', anna)).status, 200);

    // Admins sind ausgenommen: direkt aus dem Entwurf und nach eigenem Review
    const c = await neu('Admin direkt', anna);
    assert.strictEqual((await status(c.rev, 'REL', anna)).status, 200);
    const d = await neu('Admin Review', anna);
    await status(d.rev, 'REV', anna);
    assert.strictEqual((await status(d.rev, 'REL', anna)).status, 200);
  } finally {
    await ok('/api/settings', { method: 'PUT', body: { release_four_eyes: '0' }, cookie: anna });
  }
});

test('In Review und freigegeben ist der Inhalt gesperrt — zurück auf Entwurf geht es wieder', async () => {
  const proj = (await ok('/api/projects', { method: 'POST', body: { name: 'Gesperrt' }, cookie: ben })).body;
  const teil = (await ok(`/api/projects/${proj.id}/items`, { method: 'POST', body: { name: 'Platte', item_type: 'prt' }, cookie: ben })).body;
  const kind = (await ok(`/api/projects/${proj.id}/items`, { method: 'POST', body: { name: 'Schraube', item_type: 'prt' }, cookie: ben })).body;
  const rev = (await ok(`/api/items/${teil.id}`)).body.revisions[0].id;
  const tryUpload = async () => {
    const form = new FormData();
    form.append('file', new Blob(['solid a\nendsolid a\n']), 'platte.stl');
    const r = await fetch(`${BASE}/api/revisions/${rev}/datasets`, { method: 'POST', body: form, headers: { Cookie: ben } });
    return { status: r.status, body: await r.json() };
  };
  await ok(`/api/revisions/${rev}/status`, { method: 'PUT', body: { status: 'REV' }, cookie: ben });
  const up = await tryUpload();
  assert.strictEqual(up.status, 409);
  assert.match(up.body.error, /in Review und gesperrt.*zurück auf Entwurf/);
  assert.strictEqual((await req(`/api/revisions/${rev}/bom`, { method: 'POST', body: { child_item_id: kind.id, quantity: 1 }, cookie: ben })).status, 409);
  assert.strictEqual((await req(`/api/revisions/${rev}/print-settings`, { method: 'PUT', body: { material: 'PLA' }, cookie: ben })).status, 409);

  await ok(`/api/revisions/${rev}/status`, { method: 'PUT', body: { status: 'DFT' }, cookie: ben });
  assert.strictEqual((await tryUpload()).status, 200, 'im Entwurf wieder änderbar');
  await ok(`/api/revisions/${rev}/status`, { method: 'PUT', body: { status: 'REL' }, cookie: cleo });
  assert.match((await tryUpload()).body.error, /freigegeben und gesperrt.*neuen Revision/);

  // Wird während des Reviews geändert (Check-in, Änderungsantrag), geht die Revision zurück auf Entwurf
  const kindRev = (await ok(`/api/items/${kind.id}`)).body.revisions[0].id;
  await ok(`/api/revisions/${kindRev}/status`, { method: 'PUT', body: { status: 'REV' }, cookie: ben });
  const ecr = (await ok('/api/ecrs', { method: 'POST', body: { title: 'Kürzer', items: [{ item_id: kind.id }] }, cookie: ben })).body;
  await ok(`/api/ecrs/${ecr.id}/decision`, { method: 'PUT', body: { approve: true }, cookie: cleo });
  await ok(`/api/ecrs/${ecr.id}/implement`, { method: 'POST', cookie: ben });
  const revs = (await ok(`/api/items/${kind.id}`)).body.revisions;
  assert.deepStrictEqual(revs.map(r => [r.id, r.status]), [[kindRev, 'DFT']], 'dieselbe Revision, wieder Entwurf');
});

test('PIN, mindestens ein Admin, Deaktivieren beendet die Auswahl', async () => {
  const a = (await ok(`/api/users/${ids.anna}`, { method: 'PUT', body: { pin: '2468' }, cookie: anna })).body;
  assert.strictEqual(a.has_pin, true);
  const ohne = await req('/api/session', { method: 'POST', body: { user_id: ids.anna } });
  assert.deepStrictEqual([ohne.status, ohne.body.pin_required], [403, true]);
  assert.strictEqual((await req('/api/session', { method: 'POST', body: { user_id: ids.anna, pin: '1111' } })).status, 403);
  anna = (await ok('/api/session', { method: 'POST', body: { user_id: ids.anna, pin: '2468' } })).cookie;

  const letzte = await req(`/api/users/${ids.anna}`, { method: 'PUT', body: { role: 'superuser' }, cookie: anna });
  assert.strictEqual(letzte.status, 400);
  assert.match(letzte.body.error, /mindestens einen aktiven Admin/);
  // Eine fremde PIN setzt auch der Admin nicht — niemand soll das Passwort eines anderen kennen.
  // Zurücksetzen (z. B. vergessen) geht.
  const fremd = await req(`/api/users/${ids.ben}`, { method: 'PUT', body: { pin: '1234' }, cookie: anna });
  assert.strictEqual(fremd.status, 403);
  assert.match(fremd.body.error, /nur zurücksetzen/);
  await ok('/api/session/pin', { method: 'PUT', body: { pin: '1234' }, cookie: ben });
  assert.strictEqual((await ok(`/api/users/${ids.ben}`, { method: 'PUT', body: { pin: null }, cookie: anna })).body.has_pin, false);
  assert.ok(await log(e => e.entity_type === 'user' && e.entity_id === ids.ben && /PIN zurückgesetzt/.test(e.details)));

  // Eigene PIN: auch als Superuser, ändern und entfernen nur mit der bisherigen
  assert.strictEqual((await ok('/api/session/pin', { method: 'PUT', body: { pin: '1357' }, cookie: cleo })).body.has_pin, true);
  assert.deepStrictEqual((await req('/api/session', { method: 'POST', body: { user_id: ids.cleo } })).body.pin_required, true,
    'wer zu Cleo wechselt, braucht die PIN');
  assert.strictEqual((await req('/api/session/pin', { method: 'PUT', body: { pin: '9999' }, cookie: cleo })).status, 403);
  assert.strictEqual((await req('/api/session/pin', { method: 'PUT', body: { pin: '12', current_pin: '1357' }, cookie: cleo })).status, 400);
  assert.strictEqual((await req('/api/session/pin', { method: 'PUT', body: { pin: '1357' } })).status, 401, 'ohne Auswahl nicht');
  cleo = (await ok('/api/session', { method: 'POST', body: { user_id: ids.cleo, pin: '1357' } })).cookie;
  assert.strictEqual((await ok('/api/session/pin', { method: 'PUT', body: { pin: null, current_pin: '1357' }, cookie: cleo })).body.has_pin, false);
  assert.match((await log(e => e.entity_type === 'user' && e.entity_id === ids.cleo && /PIN entfernt/.test(e.details))).user_name, /Cleo/);

  // Passwort statt PIN: Buchstaben, Sonderzeichen, bis 64 Zeichen — nie im Klartext gespeichert
  const pw = 'Grüner Hügel 7! Sonnenschein';
  await ok('/api/session/pin', { method: 'PUT', body: { pin: pw }, cookie: cleo });
  assert.strictEqual((await req('/api/session/pin', { method: 'PUT', body: { pin: 'x'.repeat(65), current_pin: pw }, cookie: cleo })).status, 400, 'höchstens 64');
  const backup = (await ok('/api/backups', { method: 'POST', cookie: anna })).body.name;
  const dbFile = fs.readFileSync(path.join(tmp, 'data', 'backups', backup));
  assert.ok(!dbFile.includes(Buffer.from(pw)) && !dbFile.includes(Buffer.from('Sonnenschein')), 'Passwort nicht im Klartext in der Datenbank');
  for (const url of ['/api/session', '/api/users', '/api/changelog?limit=200']) {
    assert.ok(!JSON.stringify((await ok(url, { cookie: anna })).body).includes('Sonnenschein'), url);
  }

  // Sperre: 5 Fehlversuche frei, danach warten — auch mit der richtigen PIN
  for (let i = 0; i < 5; i++) {
    assert.strictEqual((await req('/api/session', { method: 'POST', body: { user_id: ids.cleo, pin: 'falsch' + i } })).status, 403);
  }
  const gesperrt = await req('/api/session', { method: 'POST', body: { user_id: ids.cleo, pin: pw } });
  assert.deepStrictEqual([gesperrt.status, gesperrt.body.pin_required], [429, true]);
  assert.ok(gesperrt.body.retry_after > 0 && gesperrt.body.retry_after <= 30);
  assert.match(gesperrt.body.error, /Zu viele falsche Versuche — bitte in \d+ Sekunden/);
  assert.strictEqual((await req('/api/session/pin', { method: 'PUT', body: { pin: null, current_pin: pw }, cookie: cleo })).status, 429,
    'auch beim Ändern der eigenen PIN');
  // Zurücksetzen durch den Admin hebt die Sperre auf
  await ok(`/api/users/${ids.cleo}`, { method: 'PUT', body: { pin: null }, cookie: anna });
  cleo = (await ok('/api/session', { method: 'POST', body: { user_id: ids.cleo } })).cookie;

  await ok(`/api/users/${ids.ben}`, { method: 'PUT', body: { active: false }, cookie: anna });
  assert.strictEqual((await req('/api/projects', { method: 'POST', body: { name: 'Ben weg' }, cookie: ben })).status, 401);
  assert.ok(!(await ok('/api/session', { cookie: anna })).body.users.some(u => u.id === ids.ben), 'nicht mehr zur Auswahl');
  const geaendert = await log(e => e.entity_type === 'user' && e.entity_id === ids.ben && e.action === 'Person geändert');
  assert.match(geaendert.details, /deaktiviert/);
  assert.strictEqual(geaendert.user_name, 'Anna Muster');
});

test('Nach einer Pause fragt PLM bei der nächsten Änderung nach — Lesen zählt als Aktivität', async () => {
  await ok('/api/settings', { method: 'PUT', body: { user_idle_minutes: '0.01' }, cookie: anna });   // 600 ms — Spielraum, falls der Rechner ausgelastet ist
  const wait = ms => new Promise(r => setTimeout(r, ms));
  try {
    await wait(900);
    const r = await req('/api/projects', { method: 'POST', body: { name: 'Nach Pause' }, cookie: anna });
    assert.deepStrictEqual([r.status, r.body.confirm_user, r.body.user.name], [428, true, 'Anna Muster']);
    // Dieselbe Person macht weiter: ohne PIN
    anna = (await ok('/api/session', { method: 'POST', body: { user_id: ids.anna }, cookie: anna })).cookie;
    await ok('/api/projects', { method: 'POST', body: { name: 'Nach Pause' }, cookie: anna });

    await wait(300); await ok('/api/projects', { cookie: anna });
    await wait(300); await ok('/api/projects', { cookie: anna });
    await ok('/api/projects', { method: 'POST', body: { name: 'Beim Lesen' }, cookie: anna });
  } finally {
    await req('/api/settings', { method: 'PUT', body: { user_idle_minutes: '30' }, cookie: anna });
  }
});

test('Zurück auf eine Person: wieder allein, ohne Auswahl — und wieder Team beim Aktivieren', async () => {
  // Stand: Anna (Admin, PIN) und Cleo aktiv, Ben deaktiviert
  await ok(`/api/users/${ids.cleo}`, { method: 'PUT', body: { active: false }, cookie: anna });
  const s = (await ok('/api/session')).body;
  assert.deepStrictEqual([s.mode, s.user.name, s.user.role], ['single', 'Anna Muster', 'admin'], 'ohne Cookie: allein');
  const p = (await ok('/api/projects', { method: 'POST', body: { name: 'Wieder allein' } })).body;
  assert.strictEqual((await log(e => e.entity_type === 'project' && e.entity_id === p.id)).user_name, 'Anna Muster');
  assert.strictEqual((await req('/api/settings', { method: 'PUT', body: { company_name: 'Allein GmbH' } })).status, 200,
    'allein darf man alles, auch ohne PIN');

  await ok(`/api/users/${ids.ben}`, { method: 'PUT', body: { active: true } });
  assert.strictEqual((await ok('/api/session')).body.mode, 'team');
  assert.strictEqual((await req('/api/projects', { method: 'POST', body: { name: 'Wer?' } })).status, 401, 'wieder fragen');
});

test('Admin-PIN vergessen: reset_admin_pin=1 in plm.config entfernt sie beim Start, einmalig', async () => {
  // Stand: Anna (Admin, PIN 2468) und Ben (User) aktiv — Ben bekommt auch eine PIN
  ben = (await ok('/api/session', { method: 'POST', body: { user_id: ids.ben } })).cookie;
  await ok('/api/session/pin', { method: 'PUT', body: { pin: 'ben-geheim' }, cookie: ben });
  const cfg = path.join(tmp, 'plm.config');
  fs.appendFileSync(cfg, 'reset_admin_pin=1\n');
  await stopServer();
  await startServer();

  const users = (await ok('/api/users')).body;
  assert.strictEqual(users.find(u => u.id === ids.anna).has_pin, 0, 'Admin ohne PIN');
  assert.strictEqual(users.find(u => u.id === ids.ben).has_pin, 1, 'andere behalten ihre');
  assert.ok(!fs.readFileSync(cfg, 'utf8').includes('reset_admin_pin'), 'Zeile wieder entfernt');
  assert.match(fs.readFileSync(cfg, 'utf8'), /data_dir=/, 'Rest bleibt');
  assert.ok(await log(e => e.entity_type === 'user' && e.entity_id === ids.anna && /PIN zurückgesetzt \(über plm.config\)/.test(e.details)));
  // Anna wählt sich ohne PIN und setzt eine neue
  anna = (await ok('/api/session', { method: 'POST', body: { user_id: ids.anna } })).cookie;
  await ok('/api/session/pin', { method: 'PUT', body: { pin: 'neu-1234' }, cookie: anna });

  // Nur einmal: Der nächste Start lässt die PIN
  await stopServer();
  await startServer();
  assert.strictEqual((await ok('/api/users')).body.find(u => u.id === ids.anna).has_pin, 1);
});
