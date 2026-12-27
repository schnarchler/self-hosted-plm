// Vorschauen nach dem Einchecken: Ein eingecheckter Datensatz behält seine ID
// und bekommt eine neue Datei. Vorschaubild, 3D-Netz und Download müssen dann
// die neue Datei zeigen — nicht die alte aus dem Browser-Cache, und eine vorher
// unlesbare STEP muss wieder eine Vorschau bekommen.
//
// Ausführen:  npm test   (im backend/-Ordner)

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const PORT = 3986;
const BASE = `http://127.0.0.1:${PORT}`;
let serverProc, dataDir;

// Minimale STEP (Quader) aus dem Workflow-Test übernehmen
const WF = fs.readFileSync(path.join(__dirname, 'workflow.test.js'), 'utf8');
const stepBox = (0, eval)('(' + WF.slice(WF.indexOf('function stepBox'), WF.indexOf('\n}\n', WF.indexOf('function stepBox')) + 2) + ')');

async function api(url, method = 'GET', body = null) {
  const opts = { method, headers: {} };
  if (body) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const r = await fetch(BASE + url, opts);
  if (!r.ok) throw new Error(`${method} ${url} → HTTP ${r.status}: ${await r.text()}`);
  return r.json();
}
async function upload(revId, name, content) {
  const form = new FormData();
  form.append('file', new Blob([content]), name);
  const r = await fetch(`${BASE}/api/revisions/${revId}/datasets`, { method: 'POST', body: form });
  assert.ok(r.ok, `Hochladen ${name}`);
  return r.json();
}
// Bedingte Anfrage wie der Browser. Nicht mit fetch: das hängt bei eigenem
// If-None-Match selbst „Cache-Control: no-cache“ an, der Server antwortet dann immer 200.
const statusIfNoneMatch = (url, etag) => new Promise((resolve, reject) =>
  http.get(BASE + url, { headers: { 'If-None-Match': etag } }, r => { r.resume(); resolve(r.statusCode); }).on('error', reject));
// Tetraeder x × y × z — andere Proportionen ergeben ein anderes Vorschaubild
const stl = (x, y = x, z = x) => 'solid t\n' + [[[0,0,0],[x,0,0],[0,y,0]], [[0,0,0],[0,y,0],[0,0,z]], [[0,0,0],[0,0,z],[x,0,0]], [[x,0,0],[0,0,z],[0,y,0]]]
  .map(t => 'facet normal 0 0 0\nouter loop\n' + t.map(v => `vertex ${v.join(' ')}\n`).join('') + 'endloop\nendfacet\n').join('') + 'endsolid t\n';

// Teil mit einer Datei anlegen, auschecken, die Datei ersetzen, einchecken
async function checkinWith(name, before, after) {
  const p = await api('/api/projects', 'POST', { name });
  const it = await api(`/api/projects/${p.id}/items`, 'POST', { name, item_type: 'prt' });
  const rev = (await api(`/api/items/${it.id}`)).revisions[0];
  const ds = await upload(rev.id, name, before);
  return { it, ds, checkin: async () => {
    const co = await api(`/api/items/${it.id}/checkout`, 'POST', {});
    const f = co.files.find(x => x.name.toLowerCase().endsWith(path.extname(name)));
    fs.writeFileSync(path.join(co.folder, f.name), after);
    const r = await api('/api/checkout/checkin', 'POST', { folder: co.folder });
    assert.strictEqual(r.uploaded.length, 1, 'geänderte Datei hochgeladen');
  } };
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plm-vorschau-'));
  serverProc = spawn('node', [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PLM_DATA_DIR: dataDir, PLM_PORT: String(PORT), PLM_CONFIG: path.join(dataDir, 'plm.config') }, stdio: 'ignore',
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

test('Check-in: STL — Vorschau, Netz und Download zeigen die neue Datei, Browser fragt nach', async () => {
  const { ds, checkin } = await checkinWith('Halter.stl', stl(10), stl(40, 10, 5));
  const get = async kind => {
    const r = await fetch(`${BASE}/api/datasets/${ds.id}/${kind}`);
    assert.strictEqual(r.status, 200, kind);
    assert.match(r.headers.get('cache-control') || '', /no-cache/, `${kind}: Browser fragt jedes Mal nach`);
    return { etag: r.headers.get('etag'), body: Buffer.from(await r.arrayBuffer()) };
  };
  const thumb1 = await get('thumb'), file1 = await get('download');
  assert.ok(thumb1.etag, 'mit ETag: unverändert kommt nur ein 304');
  assert.strictEqual(await statusIfNoneMatch(`/api/datasets/${ds.id}/thumb`, thumb1.etag), 304, 'unverändert: nicht neu übertragen');

  await checkin();
  const thumb2 = await get('thumb'), file2 = await get('download');
  assert.strictEqual(file2.body.toString(), stl(40, 10, 5), 'Download: neue Datei');
  assert.notStrictEqual(thumb2.etag, thumb1.etag, 'neue Vorschau hat ein anderes ETag');
  assert.ok(!thumb2.body.equals(thumb1.body), 'Vorschaubild neu gezeichnet');
  assert.strictEqual(await statusIfNoneMatch(`/api/datasets/${ds.id}/thumb`, thumb1.etag), 200, 'mit dem alten ETag kommt das neue Bild');
});

test('Check-in: vorher unlesbare STEP bekommt Vorschaubild und 3D-Netz', async () => {
  const { it, ds, checkin } = await checkinWith('Gehaeuse.step', 'ISO-10303-21;\nkaputt\n', stepBox(20, 10, 5));
  const thumb0 = await fetch(`${BASE}/api/datasets/${ds.id}/thumb`);
  if (thumb0.status === 404 && /nicht installiert/.test((await thumb0.json()).error)) return;   // ohne OpenCascade nichts zu prüfen
  assert.strictEqual(thumb0.status, 404, 'kaputte STEP: kein Bild');
  assert.strictEqual((await api(`/api/items/${it.id}`)).thumb_id, null, 'und nicht mehr angeboten');
  assert.strictEqual((await fetch(`${BASE}/api/datasets/${ds.id}/mesh`)).status, 404);

  await checkin();
  assert.strictEqual((await api(`/api/items/${it.id}`)).thumb_id, ds.id, 'neue Datei wird wieder angeboten');
  const thumb = await fetch(`${BASE}/api/datasets/${ds.id}/thumb`);
  assert.strictEqual(thumb.status, 200, 'Vorschaubild aus der neuen STEP');
  assert.strictEqual(Buffer.from(await thumb.arrayBuffer()).subarray(1, 4).toString(), 'PNG');
  const mesh = await fetch(`${BASE}/api/datasets/${ds.id}/mesh`);
  assert.strictEqual(mesh.status, 200, '3D-Netz aus der neuen STEP');
  assert.match(mesh.headers.get('cache-control') || '', /no-cache/);
  const buf = Buffer.from(await mesh.arrayBuffer());
  assert.strictEqual(buf.readUInt32LE(80), 12, 'Quader: 12 Dreiecke');
});
