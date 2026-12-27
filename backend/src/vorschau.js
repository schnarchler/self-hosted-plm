// Vorschau: Aussenmasse aus STL, Vorschaubilder und 3D-Ansicht (STL, STEP).

const express = require('express');
const AdmZip = require('adm-zip');
const zlib = require('zlib');
const path = require('path');
const fs = require('fs');
const router = express.Router();

module.exports = {
  router, _datasetDims,
  get thumbIdSql() { return thumbIdSql; },
  get thumbPath() { return thumbPath; },
  get meshPath() { return meshPath; },
};

const konfig = require('./konfig');
const { run, get } = require('./datenbank');
const { COMPARE_HASH_LIMIT } = require('./revisionen');

// Achsparallele Hülle über alle Eckpunkte, so wie das Teil in der Datei
// liegt. STL kennt keine Einheit — Slicer und CAD rechnen in mm.
function stlDimensions(buf) {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  const add = (x, y, z) => {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (z < z0) z0 = z; if (z > z1) z1 = z;
  };
  // Binär erkennen wie der Viewer (parseSTL): Grösse passt genau zur Dreieckzahl.
  // Viele binäre Dateien beginnen trotzdem mit „solid" im Kopf.
  const cnt = buf.length >= 84 ? buf.readUInt32LE(80) : -1;
  if (cnt >= 0 && buf.length === 84 + cnt * 50) {
    for (let i = 0; i < cnt; i++) {
      for (let v = 0, o = 84 + i * 50 + 12; v < 3; v++, o += 12) {
        add(buf.readFloatLE(o), buf.readFloatLE(o + 4), buf.readFloatLE(o + 8));
      }
    }
  } else {
    const re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/g;
    const txt = buf.toString('latin1');
    let m;
    while ((m = re.exec(txt)) !== null) add(+m[1], +m[2], +m[3]);
  }
  if (x1 < x0) return null;
  const r = v => Math.round(v * 100) / 100;
  return [r(x1 - x0), r(y1 - y0), r(z1 - z0)];
}
// Wie _fileHash: einmal gerechnet, dann aus der DB. Nur für STL-Dateien.
function _datasetDims(ds) {
  const ext = path.extname(ds.original_name || ds.filename || '').toLowerCase();
  // STEP: Masse trägt /mesh nach, sobald die Datei einmal vernetzt ist
  if (STEP_EXT.includes(ext)) { try { return ds.dims ? JSON.parse(ds.dims) : null; } catch { return null; } }
  if (ext !== '.stl') return null;
  if (ds.dims === null || ds.dims === undefined) {
    let d = null;
    const p = path.join(konfig.FILES_DIR, ds.filename);
    // Sehr grosse Dateien nicht lesen — gleiche Grenze wie die Prüfsumme
    try { if (fs.statSync(p).size <= COMPARE_HASH_LIMIT) d = stlDimensions(fs.readFileSync(p)); }
    catch (e) { console.error('STL-Masse nicht lesbar:', ds.filename, e.message); }
    ds.dims = d ? JSON.stringify(d) : '';
    if (ds.id) run('UPDATE datasets SET dims=? WHERE id=?', [ds.dims, ds.id]);
  }
  try { return ds.dims ? JSON.parse(ds.dims) : null; } catch { return null; }
}

// ── VORSCHAUBILDER ────────────────────────────────────────────
// Eine STL wird beim ersten Abruf isometrisch gezeichnet (wie die 3D-Vorschau),
// aus einer 3MF das Bild des Slicers geholt; beides liegt danach unter
// DATA_DIR/thumbs — benannt nach der Datei, die sich nie ändert. Hochgeladene
// Bilder zeigen sich selbst. Eine STEP wird zuerst vernetzt (siehe stepMesh).
// Pro Item gilt die neuste Revision, dort STL vor STEP vor 3MF vor Bild — bei
// Baugruppen STEP vor STL: die STEP zeigt sie zusammengebaut, die 3MF meist
// die Teile verteilt auf dem Druckbett. datasets.thumb = 0: kein Bild
// möglich, wird nicht mehr angeboten.
const THUMB_IMAGE_EXT = ['.png', '.jpg', '.jpeg', '.webp', '.gif'];
const THUMB_STL_LIMIT = 64 * 1024 * 1024;
const STEP_EXT = ['.step', '.stp'];
const _likeExt = (exts, col = 'd.filename') => '(' + exts.map(e => `LOWER(${col}) LIKE '%${e}'`).join(' OR ') + ')';
const thumbIdSql = itemCol => `(SELECT d.id FROM datasets d JOIN revisions r ON r.id=d.revision_id
  WHERE r.item_id=${itemCol} AND ((${_likeExt(['.stl', '.3mf', ...STEP_EXT])} AND COALESCE(d.thumb,1)=1)
    OR ${_likeExt(THUMB_IMAGE_EXT)})
  ORDER BY r.id DESC, CASE WHEN ${_likeExt(['.stl'])} THEN 1 + ((SELECT item_type FROM items WHERE id=r.item_id)='asm')
    WHEN ${_likeExt(STEP_EXT)} THEN 2 - ((SELECT item_type FROM items WHERE id=r.item_id)='asm')
    WHEN LOWER(d.filename) LIKE '%.3mf' THEN 3 ELSE 4 END, d.id DESC LIMIT 1)`;

// Dreiecke einer STL als [x,y,z, x,y,z, x,y,z, …]. Binär erkennen wie stlDimensions.
function stlPositions(buf) {
  const cnt = buf.length >= 84 ? buf.readUInt32LE(80) : -1;
  if (cnt >= 0 && buf.length === 84 + cnt * 50) {
    const pos = new Float32Array(cnt * 9);
    for (let i = 0; i < cnt; i++) {
      for (let k = 0, o = 84 + i * 50 + 12; k < 9; k++, o += 4) pos[i * 9 + k] = buf.readFloatLE(o);
    }
    return pos;
  }
  const re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/g, txt = buf.toString('latin1'), out = [];
  let m;
  while ((m = re.exec(txt)) !== null) out.push(+m[1], +m[2], +m[3]);
  out.length -= out.length % 9;   // nur ganze Dreiecke
  return new Float32Array(out);
}

// Zeichnet die STL wie die 3D-Vorschau im Datenblatt: Z nach oben, isometrisch,
// Licht von rechts oben vorne, blaue Flächen. Doppelt so gross gerechnet und
// verkleinert, damit die Kanten weich werden. Hintergrund durchsichtig.
function renderStlPng(buf, size = 240) {
  const pos = stlPositions(buf);
  const n = pos.length / 9;
  if (!n) return null;
  const S = size * 2;
  const ce = Math.cos(Math.atan(Math.SQRT1_2)), se = Math.sin(Math.atan(Math.SQRT1_2));
  const ca = Math.cos(-Math.PI / 4), sa = Math.sin(-Math.PI / 4);
  // Z hoch (−90° um X), um die Hochachse drehen, dann neigen — wie _stlRotation
  const view = new Float32Array(pos.length);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 2], z = -pos[i + 1];
    const x2 = ca * x + sa * z, z2 = -sa * x + ca * z;
    const y3 = ce * y - se * z2, z3 = se * y + ce * z2;
    if (!Number.isFinite(x2 + y3 + z3)) continue;
    view[i] = x2; view[i + 1] = y3; view[i + 2] = z3;
    if (x2 < x0) x0 = x2; if (x2 > x1) x1 = x2;
    if (y3 < y0) y0 = y3; if (y3 > y1) y1 = y3;
  }
  if (!(x1 > x0 || y1 > y0)) return null;
  const k = S * 0.9 / Math.max(x1 - x0, y1 - y0);
  const ox = (S - (x1 - x0) * k) / 2, oy = (S - (y1 - y0) * k) / 2;
  const zbuf = new Float32Array(S * S).fill(-Infinity), col = new Uint8Array(S * S * 3), hit = new Uint8Array(S * S);
  const L = [0.2, 0.6, 1], ll = Math.hypot(...L);
  for (let t = 0; t < n; t++) {
    const o = t * 9;
    const ax = view[o], ay = view[o + 1], az = view[o + 2], bx = view[o + 3], by = view[o + 4], bz = view[o + 5];
    const cx = view[o + 6], cy = view[o + 7], cz = view[o + 8];
    // Flächennormale im Blickraum, Licht wie im Viewer: 30 % Grundhelligkeit
    let nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay), ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az), nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    const nl = Math.hypot(nx, ny, nz) || 1;
    if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }   // Rückseite wie Vorderseite beleuchten
    const d = Math.max(0, (nx * L[0] + ny * L[1] + nz * L[2]) / nl / ll) * 0.7 + 0.3;
    const r = Math.round(255 * 0.3 * d), g = Math.round(255 * 0.55 * d), b = Math.round(255 * 0.9 * d);
    const px = [(ax - x0) * k + ox, (bx - x0) * k + ox, (cx - x0) * k + ox];
    const py = [S - ((ay - y0) * k + oy), S - ((by - y0) * k + oy), S - ((cy - y0) * k + oy)];
    const area = (px[1] - px[0]) * (py[2] - py[0]) - (px[2] - px[0]) * (py[1] - py[0]);
    if (!area) continue;
    const minX = Math.max(0, Math.floor(Math.min(...px))), maxX = Math.min(S - 1, Math.ceil(Math.max(...px)));
    const minY = Math.max(0, Math.floor(Math.min(...py))), maxY = Math.min(S - 1, Math.ceil(Math.max(...py)));
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const sx = x + 0.5, sy = y + 0.5;
        const w0 = ((px[1] - sx) * (py[2] - sy) - (px[2] - sx) * (py[1] - sy)) / area;
        const w1 = ((px[2] - sx) * (py[0] - sy) - (px[0] - sx) * (py[2] - sy)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = w0 * az + w1 * bz + w2 * cz, p = y * S + x;
        if (z <= zbuf[p]) continue;
        zbuf[p] = z; hit[p] = 1; col[p * 3] = r; col[p * 3 + 1] = g; col[p * 3 + 2] = b;
      }
    }
  }
  // 2×2 zusammenfassen: Farbe nach Deckung gewichtet, Deckung als Transparenz
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const p = (y * 2 + dy) * S + x * 2 + dx;
      if (hit[p]) { r += col[p * 3]; g += col[p * 3 + 1]; b += col[p * 3 + 2]; a++; }
    }
    const q = (y * size + x) * 4;
    if (a) { rgba[q] = r / a; rgba[q + 1] = g / a; rgba[q + 2] = b / a; rgba[q + 3] = a * 255 / 4; }
  }
  return encodePng(size, size, rgba);
}

function encodePng(w, h, rgba) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;   // 8 Bit RGBA
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// src: die STL selbst oder das Netz einer STEP
function stlThumb(ds, src = path.join(konfig.FILES_DIR, ds.filename)) {
  const out = thumbPath(ds);
  if (fs.existsSync(out)) return out;
  try {
    if (fs.statSync(src).size > THUMB_STL_LIMIT) return null;
    const png = renderStlPng(fs.readFileSync(src));
    if (!png) return null;
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, png);
    return out;
  } catch (e) { console.error('STL-Vorschau nicht möglich:', ds.filename, e.message); return null; }
}
const thumbPath = ds => path.join(konfig.DATA_DIR, 'thumbs', ds.filename + '.png');
const meshPath = ds => path.join(konfig.DATA_DIR, 'thumbs', ds.filename + '.stl');

// STEP beschreibt Flächen, keine Dreiecke. OpenCascade (occt-import-js,
// WebAssembly, offline) vernetzt die Datei einmal; das Netz liegt danach als
// binäre STL neben den Vorschaubildern und dient der 3D-Vorschau, dem
// Vorschaubild und den Aussenmassen. Fehlt das Paket (Installation ohne
// npm install seit dem Update), bleibt STEP ohne Vorschau — sonst geht alles.
let _occt;
function occt() {
  if (!_occt) _occt = Promise.resolve().then(() => require('occt-import-js')()).catch(e => {
    console.error('STEP-Vorschau nicht verfügbar — im Ordner backend „npm install“ ausführen:', e.message);
    return null;
  });
  return _occt;
}
// Alle Teile der STEP in eine binäre STL, Flächennormale je Dreieck
function meshesToStl(meshes) {
  const tris = meshes.reduce((n, m) => n + m.index.array.length / 3, 0);
  const buf = Buffer.alloc(84 + tris * 50);
  buf.writeUInt32LE(tris, 80);
  let o = 84;
  for (const m of meshes) {
    const p = m.attributes.position.array, idx = m.index.array;
    for (let t = 0; t < idx.length; t += 3) {
      const v = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3];
      const ux = p[v[1]] - p[v[0]], uy = p[v[1] + 1] - p[v[0] + 1], uz = p[v[1] + 2] - p[v[0] + 2];
      const wx = p[v[2]] - p[v[0]], wy = p[v[2] + 1] - p[v[0] + 1], wz = p[v[2] + 2] - p[v[0] + 2];
      let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      const nl = Math.hypot(nx, ny, nz) || 1;
      buf.writeFloatLE(nx / nl, o); buf.writeFloatLE(ny / nl, o + 4); buf.writeFloatLE(nz / nl, o + 8);
      for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) buf.writeFloatLE(p[v[k] + c], o + 12 + k * 12 + c * 4);
      o += 50;
    }
  }
  return buf;
}
// Pfad zum Netz der STEP; null = nicht lesbar, undefined = OpenCascade fehlt.
// Gleichzeitige Abrufe derselben Datei teilen sich eine Umwandlung.
const _stepJobs = new Map();
function stepMesh(ds) {
  const out = meshPath(ds);
  if (fs.existsSync(out)) return Promise.resolve(out);
  if (!_stepJobs.has(out)) _stepJobs.set(out, (async () => {
    const lib = await occt();
    if (!lib) return undefined;
    try {
      const src = path.join(konfig.FILES_DIR, ds.filename);
      if (fs.statSync(src).size > THUMB_STL_LIMIT) return null;
      const r = lib.ReadStepFile(new Uint8Array(fs.readFileSync(src)), {
        linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.001, angularDeflection: 0.5,
      });
      const meshes = (r?.success && r.meshes || []).filter(m => m.index?.array?.length);
      if (!meshes.length) return null;
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, meshesToStl(meshes));
      return out;
    } catch (e) { console.error('STEP nicht lesbar:', ds.filename, e.message); return null; }
  })().finally(() => _stepJobs.delete(out)));
  return _stepJobs.get(out);
}
// Bambu/Orca legen zusätzlich Masken (pick_*) und Draufsichten (top_*) ab
function extractThumb(ds) {
  const out = thumbPath(ds);
  if (fs.existsSync(out)) return out;
  try {
    const entries = new AdmZip(path.join(konfig.FILES_DIR, ds.filename)).getEntries()
      .filter(e => !e.isDirectory && /^Metadata\/[^/]+\.png$/i.test(e.entryName) && !/\/(pick|top)_/i.test(e.entryName));
    const pick = [/\/thumbnail\.png$/i, /\/plate_1\.png$/i, /./].map(re => entries.find(e => re.test(e.entryName))).find(Boolean);
    if (!pick) return null;
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, pick.getData());
    return out;
  } catch (e) { console.error('Vorschaubild nicht lesbar:', ds.filename, e.message); return null; }
}
router.get('/api/datasets/:id/thumb', async (req, res) => {
  const ds = get('SELECT * FROM datasets WHERE id=?', [req.params.id]);
  if (!ds) return res.status(404).json({ error: 'Nicht gefunden' });
  const ext = path.extname(ds.filename).toLowerCase();
  let fp = null;
  if (THUMB_IMAGE_EXT.includes(ext)) fp = path.join(konfig.FILES_DIR, ds.filename);
  else if (ext === '.3mf' || ext === '.stl' || STEP_EXT.includes(ext)) {
    if (STEP_EXT.includes(ext)) {
      const mesh = await stepMesh(ds);
      // Ohne OpenCascade nicht als „kein Bild möglich“ merken — nach npm install geht es
      if (mesh === undefined) return res.status(404).json({ error: 'STEP-Vorschau nicht installiert' });
      fp = mesh && stlThumb(ds, mesh);
    } else fp = ext === '.stl' ? stlThumb(ds) : extractThumb(ds);
    if (ds.thumb !== (fp ? 1 : 0)) run('UPDATE datasets SET thumb=? WHERE id=?', [fp ? 1 : 0, ds.id]);
  }
  if (!fp || !fs.existsSync(fp)) return res.status(404).json({ error: 'Kein Vorschaubild' });
  // no-cache: Der Browser fragt jedes Mal nach (ETag, sonst 304). Beim Einchecken
  // bekommt der Datensatz eine neue Datei unter derselben Adresse — mit max-age
  // zeigte der Browser bis zu einer Stunde lang noch die alte Vorschau.
  res.setHeader('Cache-Control', 'private, no-cache');
  res.sendFile(fp);
});

// Dreiecksnetz für die 3D-Vorschau im Browser: STL wie sie ist, STEP vernetzt
// 3D-Netz einer Datei (Item oder Normteil) für die Vorschau: eine STL direkt,
// eine STEP einmal vernetzt (stepMesh). onStep: wenn das Netz einer STEP da ist.
async function sendMesh(res, file, onStep) {
  const ext = path.extname(file.filename).toLowerCase();
  let fp = ext === '.stl' ? path.join(konfig.FILES_DIR, file.filename) : null;
  if (STEP_EXT.includes(ext)) {
    fp = await stepMesh(file);
    if (fp === undefined) return res.status(501).json({ error: 'STEP-Vorschau nicht installiert — im Ordner backend „npm install“ ausführen' });
    if (fp && onStep) onStep(fp);
  }
  if (!fp || !fs.existsSync(fp)) return res.status(404).json({ error: 'Kein 3D-Modell lesbar' });
  res.setHeader('Cache-Control', 'private, no-cache');   // wie beim Vorschaubild: nach dem Einchecken neu
  res.type('model/stl').sendFile(fp);
}
router.get('/api/datasets/:id/mesh', async (req, res) => {
  const ds = get('SELECT * FROM datasets WHERE id=?', [req.params.id]);
  if (!ds) return res.status(404).json({ error: 'Nicht gefunden' });
  // Masse fürs Datenblatt nachtragen, sobald das Netz da ist
  await sendMesh(res, ds, fp => {
    if (!ds.dims) { try { run('UPDATE datasets SET dims=? WHERE id=?', [JSON.stringify(stlDimensions(fs.readFileSync(fp))), ds.id]); } catch {} }
  });
});
router.get('/api/standard-part-files/:id/mesh', async (req, res) => {
  const f = get('SELECT * FROM standard_part_files WHERE id=?', [req.params.id]);
  if (!f) return res.status(404).json({ error: 'Nicht gefunden' });
  await sendMesh(res, f);
});
