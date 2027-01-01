// Tests für Sicherungen: von Hand anlegen, auflisten, wiederherstellen (aus
// der Liste, als hochgeladene .db und als Gesamtexport-ZIP) und das
// Zurückholen gelöschter Dateien aus dem Papierkorb.
// Eigener Server, weil das Wiederherstellen die ganze Datenbank tauscht.
//
// Ausführen:  npm test   (im backend/-Ordner)

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 3996;
const BASE = `http://127.0.0.1:${PORT}`;
let serverProc, dataDir;

async function api(url, method = 'GET', body = null) {
  const opts = { method, headers: {} };
  if (body) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const r = await fetch(BASE + url, opts);
  if (!r.ok) throw new Error(`${method} ${url} → HTTP ${r.status}: ${await r.text()}`);
  return r.json();
}
async function uploadRestore(name, data) {
  const form = new FormData();
  form.append('file', new Blob([data]), name);
  const r = await fetch(`${BASE}/api/backups/restore-upload`, { method: 'POST', body: form });
  return { status: r.status, body: await r.json() };
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plm-bak-'));
  serverProc = spawn('node', [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PLM_DATA_DIR: dataDir, PLM_PORT: String(PORT), PLM_CONFIG: path.join(dataDir, 'plm.config') }, stdio: 'ignore',
  });
  for (let i = 0; i < 60; i++) {
    try { await fetch(BASE + '/api/stats'); return; }
    catch { await new Promise(r => setTimeout(r, 200)); }
  }
  throw new Error('Server startet nicht');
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

test('Liste nennt den Ordner und die Aufbewahrung', async () => {
  const list = await api('/api/backups');
  assert.strictEqual(list.dir, path.join(fs.realpathSync(dataDir), 'backups'));
  assert.strictEqual(list.keep_days, 7);
  assert.strictEqual(list.keep_months, 6);
});

const projectNames = async () => (await api('/api/projects')).map(p => p.name);

test('Sicherung anlegen, wiederherstellen und gelöschte Datei zurückholen', async () => {
  const proj = await api('/api/projects', 'POST', { name: 'Vorher' });
  const it = await api(`/api/projects/${proj.id}/items`, 'POST', { name: 'Teil', item_type: 'prt' });
  const rev = (await api(`/api/items/${it.id}`)).revisions[0];
  const form = new FormData();
  form.append('file', new Blob(['solid wichtig']), 'teil.stl');
  const ds = await (await fetch(`${BASE}/api/revisions/${rev.id}/datasets`, { method: 'POST', body: form })).json();

  const { name } = await api('/api/backups', 'POST');
  const list = await api('/api/backups');
  const entry = list.backups.find(b => b.name === name);
  assert.ok(entry, 'Sicherung erscheint in der Liste');
  assert.strictEqual(entry.kind, 'manuell');
  assert.strictEqual(entry.stats.ok, true);
  assert.strictEqual(entry.stats.projects, 1);

  // Danach: neues Projekt, Datei gelöscht (wandert in den Papierkorb)
  await api('/api/projects', 'POST', { name: 'Nachher' });
  await api(`/api/datasets/${ds.id}`, 'DELETE');
  assert.ok(fs.existsSync(path.join(dataDir, 'papierkorb', ds.filename)), 'gelöschte Datei liegt im Papierkorb');

  const res = await api(`/api/backups/${encodeURIComponent(name)}/restore`, 'POST');
  assert.strictEqual(res.ok, true);
  assert.deepStrictEqual(await projectNames(), ['Vorher'], 'Stand der Sicherung ist zurück');
  assert.strictEqual(res.files.restored_from_trash, 1, 'Datei aus dem Papierkorb zurückgeholt');
  assert.strictEqual(res.files.missing, 0);
  const dl = await fetch(`${BASE}/api/datasets/${ds.id}/download`);
  assert.strictEqual(await dl.text(), 'solid wichtig');

  const after = await api('/api/backups');
  const safety = after.backups.find(b => b.name === res.safety_backup);
  assert.ok(safety && safety.kind === 'vor-wiederherstellung', 'vorheriger Stand wurde gesichert');
  assert.strictEqual(safety.stats.projects, 2);

  const history = await api('/api/changelog');
  assert.ok(history.some(h => h.action === 'Sicherung wiederhergestellt'), 'Wiederherstellen steht in der Historie');
});

test('Wiederherstellen aus Gesamtexport (ZIP) und Ablehnen ungültiger Dateien', async () => {
  const zip = Buffer.from(await (await fetch(`${BASE}/api/export`)).arrayBuffer());
  await api('/api/projects', 'POST', { name: 'Nach dem Export' });

  const bad = await uploadRestore('kaputt.db', 'keine Datenbank');
  assert.strictEqual(bad.status, 400);
  assert.ok((await projectNames()).includes('Nach dem Export'), 'ungültige Datei ändert nichts');
  assert.strictEqual((await uploadRestore('notiz.txt', 'x')).status, 400, 'falsches Format wird abgewiesen');

  const ok = await uploadRestore('plm-backup.zip', zip);
  assert.strictEqual(ok.status, 200, JSON.stringify(ok.body));
  assert.ok(!(await projectNames()).includes('Nach dem Export'), 'Stand des Exports ist zurück');
});

test('Ältere Sicherung bekommt beim Wiederherstellen das aktuelle Schema', async () => {
  // Gelieferten Produktionsauftrag anlegen, dann eine Sicherung so
  // zurückbauen, als stamme sie aus der Zeit vor dem Fixieren.
  const proj = await api('/api/projects', 'POST', { name: 'Altbestand' });
  const it = await api(`/api/projects/${proj.id}/items`, 'POST', { name: 'Altteil', item_type: 'prt' });
  const d = await api('/api/deliveries', 'POST', { title: 'Alte Lieferung' });
  await api(`/api/deliveries/${d.id}/items`, 'POST', { description: 'Altteil', item_id: it.id });
  await api(`/api/deliveries/${d.id}/status`, 'PUT', { status: 'DELIVERED' });
  const { name } = await api('/api/backups', 'POST');

  const SQL = await require('sql.js')();
  const old = new SQL.Database(fs.readFileSync(path.join(dataDir, 'backups', name)));
  old.run('UPDATE delivery_items SET revision_id=NULL, rev_fixed=NULL');
  old.run("DELETE FROM applied_migrations WHERE key IN ('delivered-revisions-v1','changelog-german-v1','changelog-bom-v1')");
  // Historie wie vor der Umstellung (englisch) und wie nach einem Zwischenstand
  old.run("INSERT INTO changelog (entity_type,entity_id,action,details) VALUES ('revision',1,'BOM Add','alt'),('revision',1,'Stückliste: Revision','zwischen')");
  const buf = Buffer.from(old.export());
  old.close();

  const res = await uploadRestore('alt.db', buf);
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  const pos = (await api(`/api/deliveries/${d.id}`)).items[0];
  assert.ok(pos.revision_id, 'Stand wird nachträglich ermittelt');
  assert.strictEqual(pos.rev_fixed, 'migration');
  const actions = (await api('/api/changelog?limit=500')).map(h => h.action);
  assert.ok(actions.includes('BOM: Position hinzugefügt'), 'englischer Eintrag übersetzt, BOM bleibt');
  assert.ok(actions.includes('BOM: Revision'), 'Zwischenstand „Stückliste: …“ zurück auf BOM');
  assert.ok(!actions.some(a => a.startsWith('Stückliste')));
});

test('Ältere Sicherung: Füllmuster wird aus schon hochgeladenen 3MF nachgetragen', async () => {
  const proj = await api('/api/projects', 'POST', { name: 'Füllmuster' });
  const it = await api(`/api/projects/${proj.id}/items`, 'POST', { name: 'Gitterteil', item_type: 'prt' });
  const rev = (await api(`/api/items/${it.id}`)).revisions[0];
  const zip = new (require('adm-zip'))();
  zip.addFile('Metadata/Slic3r_PE.config', Buffer.from('layer_height = 0.2\nfill_pattern = adaptivecubic\n'));
  const form = new FormData();
  form.append('file', new Blob([zip.toBuffer()]), 'teil.3mf');
  assert.ok((await fetch(`${BASE}/api/revisions/${rev.id}/datasets`, { method: 'POST', body: form })).ok);
  const { name } = await api('/api/backups', 'POST');

  // Stand vor dem Füllmuster: keine Spalte, Migration nie gelaufen
  const SQL = await require('sql.js')();
  const old = new SQL.Database(fs.readFileSync(path.join(dataDir, 'backups', name)));
  old.run('ALTER TABLE print_settings DROP COLUMN infill_pattern');
  old.run("DELETE FROM applied_migrations WHERE key='infill-pattern-from-3mf-v1'");
  const buf = Buffer.from(old.export());
  old.close();

  assert.strictEqual((await uploadRestore('vor-fuellmuster.db', buf)).status, 200);
  const ps = (await api(`/api/items/${it.id}`)).revisions[0].print_settings;
  assert.strictEqual(ps.infill_pattern, 'adaptivecubic');
  assert.strictEqual(parseFloat(ps.layer_height), 0.2, 'übrige Werte unverändert');
});

test('Ältere Sicherung: Materialverbrauch wird dem Produktionsauftrag zugeordnet', async () => {
  const rm = await api('/api/raw-materials', 'POST', { name: 'PLA Weiss', unit: 'kg' });
  await api(`/api/raw-materials/${rm.id}/adjust`, 'POST', { type: 'in', qty: 1, lot_number: 'ALT-1' });
  const d = await api('/api/deliveries', 'POST', { title: 'Altbestand Haken' });
  const pos = await api(`/api/deliveries/${d.id}/items`, 'POST', { description: 'Haken', quantity: 3, raw_material_id: rm.id });
  await api(`/api/deliveries/${d.id}/consume-material`, 'POST', { consumptions: [{ raw_material_id: rm.id, qty: 0.1, lot_number: 'ALT-1' }] });
  const { name } = await api('/api/backups', 'POST');

  // Stand vor der Rückverfolgung: keine Spalten, der Auftrag steht nur in der Notiz
  const SQL = await require('sql.js')();
  const old = new SQL.Database(fs.readFileSync(path.join(dataDir, 'backups', name)));
  for (const sql of ['DROP INDEX IF EXISTS idx_rm_movements_del', 'DROP INDEX IF EXISTS idx_rm_movements_di',
    'ALTER TABLE raw_material_movements DROP COLUMN delivery_item_id', 'ALTER TABLE raw_material_movements DROP COLUMN delivery_id',
    "DELETE FROM applied_migrations WHERE key='trace-consumption-links-v1'"]) old.run(sql);
  const buf = Buffer.from(old.export());
  old.close();

  assert.strictEqual((await uploadRestore('vor-rueckverfolgung.db', buf)).status, 200);
  const t = await api(`/api/deliveries/${d.id}/trace`);
  assert.deepStrictEqual(t.positions.find(p => p.id === pos.id).lots.map(l => l.lot_number), ['ALT-1']);
});

test('Sicherung löschen', async () => {
  const { name } = await api('/api/backups', 'POST');
  await api(`/api/backups/${encodeURIComponent(name)}`, 'DELETE');
  assert.ok(!(await api('/api/backups')).backups.some(b => b.name === name));
  const r = await fetch(`${BASE}/api/backups/${encodeURIComponent('../plm.db')}`, { method: 'DELETE' });
  assert.notStrictEqual(r.status, 200, 'Pfade ausserhalb des Sicherungsordners sind tabu');
});

test('Sicherung herunterladen', async () => {
  const { name } = await api('/api/backups', 'POST');
  const r = await fetch(`${BASE}/api/backups/${encodeURIComponent(name)}/download`);
  assert.strictEqual(r.status, 200);
  assert.ok((r.headers.get('content-disposition') || '').includes(name), 'Dateiname bleibt');
  const buf = Buffer.from(await r.arrayBuffer());
  assert.ok(buf.equals(fs.readFileSync(path.join(dataDir, 'backups', name))), 'Inhalt wie im Ordner');
  assert.strictEqual((await fetch(`${BASE}/api/backups/nicht-da.db/download`)).status, 400);
  assert.strictEqual((await fetch(`${BASE}/api/backups/plm-fehlt.db/download`)).status, 404);
  assert.notStrictEqual((await fetch(`${BASE}/api/backups/${encodeURIComponent('../plm.db')}/download`)).status, 200);
});

// Eigener Server für einen Neustart: Papierkorb leeren und Zurückholen laufen beim Start
async function startServer(dir, port) {
  const proc = spawn('node', [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PLM_DATA_DIR: dir, PLM_PORT: String(port), PLM_CONFIG: path.join(dir, 'plm.config') }, stdio: 'ignore',
  });
  for (let i = 0; i < 60; i++) {
    try { await fetch(`http://127.0.0.1:${port}/api/stats`); return proc; }
    catch { await new Promise(r => setTimeout(r, 200)); }
  }
  proc.kill();
  throw new Error('Server startet nicht');
}
async function stopServer(proc) {
  if (proc.exitCode !== null || proc.signalCode !== null) return;
  const exited = new Promise(r => proc.once('exit', r));
  proc.kill();
  await exited;
}

test('Papierkorb: was eine Sicherung braucht, bleibt; nach einem Absturz holt PLM Dateien zurück', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plm-trash-'));
  const port = PORT + 10, base = `http://127.0.0.1:${port}`;
  const call = async (url, method = 'GET', body = null) => {
    const r = await fetch(base + url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    if (!r.ok) throw new Error(`${method} ${url} → ${r.status}`);
    return r.json();
  };
  const upload = async (revId, name, text) => {
    const form = new FormData();
    form.append('file', new Blob([text]), name);
    return (await fetch(`${base}/api/revisions/${revId}/datasets`, { method: 'POST', body: form })).json();
  };
  let proc = await startServer(dir, port);
  try {
    const proj = await call('/api/projects', 'POST', { name: 'Papierkorb' });
    const it = await call(`/api/projects/${proj.id}/items`, 'POST', { name: 'Teil', item_type: 'prt' });
    const rev = (await call(`/api/items/${it.id}`)).revisions[0];
    const alt = await upload(rev.id, 'alt.stl', 'solid alt');      // steht in der Sicherung
    await call('/api/backups', 'POST');
    const nie = await upload(rev.id, 'nie.stl', 'solid nie');      // in keiner Sicherung
    const lebt = await upload(rev.id, 'lebt.stl', 'solid lebt');
    await call(`/api/datasets/${alt.id}`, 'DELETE');
    await call(`/api/datasets/${nie.id}`, 'DELETE');
    await stopServer(proc);

    const trash = path.join(dir, 'papierkorb'), files = path.join(dir, 'files');
    // Beide vor 40 Tagen gelöscht
    const old = new Date(Date.now() - 40 * 86400000);
    for (const f of [alt.filename, nie.filename]) fs.utimesSync(path.join(trash, f), old, old);
    // Absturz nach dem Verschieben in den Papierkorb, bevor plm.db gespeichert war
    fs.renameSync(path.join(files, lebt.filename), path.join(trash, lebt.filename));

    proc = await startServer(dir, port);
    assert.ok(fs.existsSync(path.join(trash, alt.filename)), 'die Sicherung braucht sie noch');
    assert.ok(!fs.existsSync(path.join(trash, nie.filename)), 'keine Sicherung braucht sie');
    assert.ok(fs.existsSync(path.join(files, lebt.filename)), 'zurückgeholt');
    assert.strictEqual(await (await fetch(`${base}/api/datasets/${lebt.id}/download`)).text(), 'solid lebt');
  } finally {
    await stopServer(proc);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Kopie auf externe Festplatte: vollständig, danach nur Neues, löscht nie etwas', async () => {
  const ext = fs.mkdtempSync(path.join(os.tmpdir(), 'plm-extern-'));
  try {
    let info = await api('/api/external-copy');
    assert.deepStrictEqual([info.dir, info.last, info.remind], ['', null, false], 'ohne Ordner keine Erinnerung');
    const post = async body => {
      const r = await fetch(BASE + '/api/external-copy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      return { status: r.status, body: await r.json() };
    };
    // Nicht angeschlossen: unter einem Einhängeort ohne Laufwerk wird nichts angelegt —
    // sonst landete die Kopie unbemerkt auf der internen Platte
    if (process.platform !== 'win32') {
      const weg = '/media/plm-test-nicht-angeschlossen/Backup';
      const r = await post({ dir: weg });
      assert.strictEqual(r.status, 400);
      assert.match(r.body.error, /angeschlossen/);
      assert.ok(!fs.existsSync(path.dirname(weg)), 'nichts angelegt');
    }
    assert.strictEqual((await post({ dir: path.join(dataDir, 'files') })).status, 400, 'nicht in den Datenordner');
    const done = async () => {
      for (let i = 0; i < 100; i++) {
        const d = await api('/api/external-copy');
        if (!d.state.running) return d;
        await new Promise(r => setTimeout(r, 100));
      }
      throw new Error('Kopie wird nicht fertig');
    };

    const proj = await api('/api/projects', 'POST', { name: 'Extern' });
    const it = await api(`/api/projects/${proj.id}/items`, 'POST', { name: 'Teil', item_type: 'prt' });
    const rev = (await api(`/api/items/${it.id}`)).revisions[0];
    const form = new FormData();
    form.append('file', new Blob(['solid extern']), 'extern.stl');
    const ds = await (await fetch(`${BASE}/api/revisions/${rev.id}/datasets`, { method: 'POST', body: form })).json();

    assert.strictEqual((await post({ dir: ext })).status, 200);
    info = await done();
    assert.strictEqual(info.state.phase, 'done', info.message);
    const dest = path.join(ext, 'PLM-Kopie');
    assert.strictEqual(info.target, dest);
    assert.strictEqual(fs.readFileSync(path.join(dest, 'files', ds.filename), 'utf8'), 'solid extern');
    assert.strictEqual(fs.readFileSync(path.join(dest, 'plm.db')).subarray(0, 15).toString(), 'SQLite format 3');
    assert.ok(fs.existsSync(path.join(dest, 'LIESMICH.txt')) && fs.existsSync(path.join(dest, 'kopie.json')));
    assert.ok(fs.readdirSync(path.join(dest, 'backups')).length > 0, 'Sicherungen kommen mit');
    assert.ok(info.state.result.copied_files > 0);
    assert.deepStrictEqual([info.dir, info.days_since, info.remind], [ext, 0, false], 'Ordner und Zeitpunkt gemerkt');

    // Nochmals, ohne Ordner (der gemerkte): nichts Neues; gelöscht wird auf der Festplatte nichts
    await api(`/api/datasets/${ds.id}`, 'DELETE');
    assert.strictEqual((await post({})).status, 200);
    info = await done();
    assert.strictEqual(info.state.phase, 'done', info.message);
    assert.strictEqual(info.state.result.copied_files, 1, 'nur die Datei im Papierkorb ist neu');
    assert.ok(fs.existsSync(path.join(dest, 'files', ds.filename)), 'bleibt auf der Festplatte');
    assert.strictEqual(fs.readFileSync(path.join(dest, 'papierkorb', ds.filename), 'utf8'), 'solid extern');
  } finally {
    fs.rmSync(ext, { recursive: true, force: true });
  }
});

test('Kopie auf externe Festplatte: fehlender Ordner wird angelegt, dann kopiert', async () => {
  const ext = fs.mkdtempSync(path.join(os.tmpdir(), 'plm-extern-neu-'));
  try {
    const ziel = path.join(ext, 'Sicherungen', 'PLM');   // zwei Ebenen, die es noch nicht gibt
    const r = await fetch(BASE + '/api/external-copy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dir: ziel }) });
    const body = await r.json();
    assert.strictEqual(r.status, 200, body.error);
    assert.strictEqual(body.created, ziel, 'meldet den angelegten Ordner');
    let info;
    for (let i = 0; i < 100; i++) {
      info = await api('/api/external-copy');
      if (!info.state.running) break;
      await new Promise(res => setTimeout(res, 100));
    }
    assert.strictEqual(info.state.phase, 'done', info.message);
    assert.strictEqual(info.dir, ziel, 'gemerkt');
    assert.strictEqual(fs.readFileSync(path.join(ziel, 'PLM-Kopie', 'plm.db')).subarray(0, 15).toString(), 'SQLite format 3');
    // Beim nächsten Mal gibt es ihn schon: nichts mehr anzulegen
    const again = await (await fetch(BASE + '/api/external-copy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dir: ziel }) })).json();
    assert.strictEqual(again.created, null);
    for (let i = 0; i < 100 && (await api('/api/external-copy')).state.running; i++) await new Promise(res => setTimeout(res, 100));
  } finally {
    fs.rmSync(ext, { recursive: true, force: true });
  }
});
