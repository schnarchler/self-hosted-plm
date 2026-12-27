// Checkout: Dateien zum Bearbeiten in einen Ordner auf dem PC holen und
// wieder einchecken.

const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const router = express.Router();

module.exports = { router, getCheckoutDir, slicerDir, migrateCheckoutDir, _draftRevision };

const konfig = require('./konfig');
const { PLM_CONFIG_PATH, loadConfig, saveConfig } = require('./konfig');
const { run, get, all, runGetId, getSetting, flushDb } = require('./datenbank');
const { trashFile, trashExternal, guessType } = require('./dateien');
const {
  nextRev, firstRevLabel, nextItemNumber
} = require('./nummern');
const {
  getLatestRevision, getActiveRevision, syncItemFromActiveRev, deliveriesOfRevision,
  copyRevisionContent
} = require('./revisionsstand');
const { _isLocalRequest } = require('./zugriff');
const { log } = require('./historie');
const { _contentInPlm, startEco } = require('./revisionen');
const { assignShortCode } = require('./kurzcode');
const { _thisPc, _isThisPc, _isDir } = require('./sperre');
const { openFolder } = require('./programme');
const { apply3mfPrintSettings } = require('./datensaetze');
const { thumbPath, meshPath } = require('./vorschau');

// Der Checkout-Ordner gehört zum PC, nicht zu den Daten: Teilen sich
// mehrere PCs ein Datenverzeichnis (Netzlaufwerk), hat jeder seinen eigenen.
// Er steht deshalb in plm.config (checkout_dir=…); leer heisst
// [Datenverzeichnis]/checkout.
function getCheckoutDir() {
  const dir = (loadConfig().checkout_dir || '').trim();
  return path.resolve(dir || path.join(konfig.DATA_DIR, 'checkout'));
}
// Früher stand der Ordner in der Datenbank, bei geteilten Daten also einer
// für alle PCs. Steht in plm.config schon etwas (auch leer), gilt das.
function _legacyCheckoutDir() {
  if ('checkout_dir' in loadConfig()) return null;
  return (getSetting('checkout_dir', '') || '').trim() || null;
}
// Gibt es den früheren Ordner (oder den darüber) auf diesem PC, wandert er
// einmalig nach plm.config — der Pfad eines anderen PCs bleibt draussen.
function migrateCheckoutDir() {
  const old = _legacyCheckoutDir();
  if (!old || !path.isAbsolute(old) || !(_isDir(old) || _isDir(path.dirname(old)))) return;
  saveConfig({ checkout_dir: old });
  console.log('  Checkout-Verzeichnis nach plm.config uebernommen: ' + old);
}
function checkoutDirInfo(req) {
  return { dir: (loadConfig().checkout_dir || '').trim(), effective: getCheckoutDir(),
    default: path.join(konfig.DATA_DIR, 'checkout'), legacy_path: _legacyCheckoutDir(),
    config_file: PLM_CONFIG_PATH, local: _isLocalRequest(req) };
}
router.get('/api/checkout-dir', (req, res) => res.json(checkoutDirInfo(req)));
// Nur vom PC aus: Der Ordner bestimmt, wo der Check-in löscht
router.put('/api/checkout-dir', (req, res) => {
  if (!_isLocalRequest(req)) return res.status(403).json({ error: 'Das Checkout-Verzeichnis lässt sich nur auf dem PC ändern, auf dem das PLM läuft.' });
  const dir = String(req.body?.dir ?? '').trim();
  if (dir && !path.isAbsolute(dir)) {
    return res.status(400).json({ error: 'Bitte den vollständigen Pfad angeben, z.B. C:\\CAD\\Checkout oder /home/user/CAD-Checkout' });
  }
  saveConfig({ checkout_dir: dir });
  res.json(checkoutDirInfo(req));
});

// Dateien eines Items in der gewählten Revision: 'released' = die freigegebene
// (sonst die neueste), 'latest' = die neueste. types filtert nach Dateityp.
const CAD_SUBTYPES = { STL:['stl'], OBJ:['obj'], '3MF':['3mf'],
  STEP:['step','stp'], IGES:['iges','igs'], OTHER_CAD:['f3d','blend','fcstd','ipt','iam','sldprt','sldasm','par','asm','prt','catpart','catproduct','jt','x_t','x_b'] };
function _checkoutRevision(itemId, mode) {
  return (mode === 'released'
    && get("SELECT * FROM revisions WHERE item_id=? AND status='REL' ORDER BY CAST(rev AS INTEGER) DESC LIMIT 1", [itemId]))
    || get('SELECT * FROM revisions WHERE item_id=? ORDER BY CAST(rev AS INTEGER) DESC LIMIT 1', [itemId]);
}
function _filterByTypes(datasets, types) {
  if (!types || !types.length) return datasets;
  // CAD sub-types (STL, STEP, OBJ, 3MF …) are stored as ds_type='CAD' — match by extension
  const cadExtKeys = new Set(types.filter(t => CAD_SUBTYPES[t]));
  const allowedExts = new Set([].concat(...[...cadExtKeys].map(k => CAD_SUBTYPES[k])));
  const wantCad = types.includes('CAD');
  return datasets.filter(d => {
    if (d.ds_type !== 'CAD') return types.includes(d.ds_type);
    if (wantCad) return true;                                // 'CAD' gewählt → alle CAD-Dateien
    return allowedExts.has(path.extname(d.original_name).slice(1).toLowerCase());   // nur Untertypen → nach Endung
  });
}
// Das Item und — bei einer Baugruppe — rekursiv alles aus ihrer Stückliste:
// je Item ein Knoten mit Revision und Dateien, das Item selbst zuerst. Jedes
// Item kommt einmal vor, auch wenn es mehrfach verbaut ist.
function collectCheckoutTree(itemId, types, mode = 'latest', visited = new Set(), out = []) {
  if (visited.has(itemId)) return out;
  visited.add(itemId);
  const item = get('SELECT * FROM items WHERE id=?', [itemId]);
  const rev = item && _checkoutRevision(itemId, mode);
  if (!rev) return out;
  out.push({ item, rev, datasets: _filterByTypes(all('SELECT * FROM datasets WHERE revision_id=? ORDER BY id', [rev.id]), types) });
  if (item.item_type === 'asm') {
    for (const b of all('SELECT child_item_id FROM bom WHERE parent_rev_id=? ORDER BY position, id', [rev.id])) {
      collectCheckoutTree(b.child_item_id, types, mode, visited, out);
    }
  }
  return out;
}

// Checkout-Ordner nach dem Einchecken löschen. Unter Windows hält ein noch
// geöffnetes Programm (CAD, Explorer-Vorschau, Virenscanner) Dateien fest —
// dann zuerst kurz warten und nochmals versuchen. .checkout.json geht zuletzt:
// Bleibt etwas hängen, steht der Ordner weiter als Checkout in der Liste und
// lässt sich nach dem Schliessen des Programms einfach nochmals einchecken.
// Liefert die Namen, die sich nicht löschen liessen (leer = alles weg).
const RM_RETRY = { recursive: true, force: true, maxRetries: 3, retryDelay: 100 };
function _removeCheckoutFolder(dir, keepLast = '.checkout.json') {
  const left = [];
  let entries = [];
  try { entries = fs.readdirSync(dir); } catch (e) { return e.code === 'ENOENT' ? [] : [path.basename(dir)]; }
  const rm = p => {
    _makeWritable(p);   // schreibgeschützt (freigegebene Revision)
    try { fs.rmSync(p, RM_RETRY); return true; } catch { return false; }
  };
  for (const e of entries.sort((a, b) => (a === keepLast) - (b === keepLast))) {
    const p = path.join(dir, e);
    if (e === keepLast && left.length) break;    // Merker bleibt, solange etwas hängt
    if (!rm(p)) left.push(e);
  }
  if (!left.length) { try { fs.rmSync(dir, RM_RETRY); } catch { left.push(path.basename(dir)); } }
  return left;
}
function _makeWritable(p) {
  try {
    if (fs.lstatSync(p).isDirectory()) fs.readdirSync(p).forEach(e => _makeWritable(path.join(p, e)));
    else fs.chmodSync(p, 0o666);
  } catch {}
}

// Reste früherer Check-ins: Ordner eines Items ohne .checkout.json (das
// Löschen blieb früher mittendrin hängen). Aufgeräumt wird nur, was sicher
// nichts verliert — leer oder jede Datei liegt inhaltlich schon im PLM.
// Ordner, die keinem Item gehören (Slicer, eigene), bleiben unberührt.
const _IGNORED_LEFTOVER = new Set(['thumbs.db', 'desktop.ini', '.ds_store']);
// Vom System oder einem Programm angelegt, ohne eigenen Inhalt (Sperrdateien)
const _isJunk = name => _IGNORED_LEFTOVER.has(name.toLowerCase()) || name.startsWith('~$') || /^\.~lock\..*#$/.test(name);
function _leftoverFiles(dir, out = []) {
  for (const e of fs.readdirSync(dir)) {
    const p = path.join(dir, e);
    const st = fs.lstatSync(p);
    if (st.isDirectory()) _leftoverFiles(p, out);
    else if (st.isFile() && !_IGNORED_LEFTOVER.has(e.toLowerCase())) out.push({ p, st });
    else if (!st.isFile()) out.push({ p, st, other: true });   // Symlink o. ä.: nicht anfassen
  }
  return out;
}
function _checkinLeftovers() {
  const root = getCheckoutDir();
  if (!fs.existsSync(root)) return [];
  const itemFolders = new Set(all('SELECT item_number FROM items').map(i => i.item_number.replace(/[^a-zA-Z0-9_-]/g, '_')));
  const result = [];
  for (const name of fs.readdirSync(root)) {
    if (!itemFolders.has(name)) continue;
    const dir = path.join(root, name);
    try {
      if (!fs.lstatSync(dir).isDirectory() || fs.existsSync(path.join(dir, '.checkout.json'))) continue;
      const files = _leftoverFiles(dir);
      if (files.every(f => !f.other && _contentInPlm(f.p, f.st))) result.push({ name, folder: dir, files: files.length });
    } catch {}
  }
  return result;
}

// Bevor ein Checkout-Ordner gelöscht wird: Was PLM nicht hat, in den
// Papierkorb — Dateien in Unterordnern, versteckte, verworfene Änderungen,
// Dateien eines inzwischen gelöschten Items, Neues, das sich keinem Teil
// zuordnen liess. Unverändert Ausgechecktes, eben Hochgeladenes (done) und
// Inhalte, die schon im PLM liegen, nicht. failed: liess sich nicht sichern
// — dann darf der Ordner nicht weg.
function _rescueUnsaved(dir, meta, done = new Set()) {
  const known = new Map((meta?.files || []).map(f => [f.name, f]));
  const own = path.basename(dir), trashed = [], failed = [];
  const walk = (d, rel) => {
    let entries = [];
    try { entries = fs.readdirSync(d); } catch { return; }
    for (const e of entries) {
      const p = path.join(d, e), r = rel ? rel + '/' + e : e;
      let st;
      try { st = fs.lstatSync(p); } catch { continue; }
      if (st.isDirectory()) { walk(p, r); continue; }
      if (!st.isFile() || _isJunk(e) || done.has(p) || (!rel && e === '.checkout.json')) continue;
      const k = !rel && known.get(e);
      if (k && k.mtime === st.mtimeMs && k.size === st.size) continue;
      if (_contentInPlm(p, st)) continue;
      const label = (r.startsWith(own) ? r : own + '_' + r).replace(/\//g, '_');
      (trashExternal(p, label) ? trashed : failed).push(r);
    }
  };
  walk(dir, '');
  return { trashed, failed };
}

// Slicer-Ordner: „Im Slicer öffnen“ legt dort Arbeitskopien ab (programme.js),
// der Slicer speichert dazu Projekte und G-Code. in_plm: unveränderte Kopien
// und alles, was inhaltlich schon im PLM liegt — das räumt „Aufräumen“ weg.
// other: der Rest, gelöscht nur auf ausdrücklichen Wunsch (slicer_all).
// Unterordner und Links bleiben unberührt.
function slicerDir() { return path.join(getCheckoutDir(), 'Slicer'); }
function _slicerFiles() {
  const dir = slicerDir(), r = { in_plm: [], other: [] };
  if (!_isDir(dir)) return r;
  for (const e of fs.readdirSync(dir).sort()) {
    if (e.startsWith('.') || _IGNORED_LEFTOVER.has(e.toLowerCase())) continue;
    const p = path.join(dir, e);
    let st; try { st = fs.lstatSync(p); } catch { continue; }
    if (st.isFile()) (_contentInPlm(p, st) ? r.in_plm : r.other).push({ name: e, size: st.size, p });
  }
  return r;
}
// Produktionsordner: „📂 Druckdateien“ legt je Produktionsauftrag einen Ordner
// <Checkout>/Produktion/<Nummer>/ an (produktion.js). own: Dateien, die PLM
// nicht hat (im Slicer gespeicherte Projekte, G-Code) — nur auf Wunsch löschen.
function productionDir() { return path.join(getCheckoutDir(), 'Produktion'); }
function _productionFolders() {
  const root = productionDir(), r = [];
  if (!_isDir(root)) return r;
  for (const name of fs.readdirSync(root).sort()) {
    if (name.startsWith('.')) continue;
    const p = path.join(root, name);
    try {
      if (!fs.lstatSync(p).isDirectory()) continue;
      const files = _leftoverFiles(p).filter(f => path.basename(f.p).toLowerCase() !== '_inhalt.txt');
      const own = files.filter(f => f.other || !_contentInPlm(f.p, f.st)).map(f => path.relative(p, f.p));
      r.push({ name, p, files: files.length, own });
    } catch {}
  }
  return r;
}
const _productionScan = () => _productionFolders().map(({ name, files, own }) => ({ name, files, own }));

const _slicerScan = () => {
  const s = _slicerFiles();
  return { in_plm: s.in_plm.map(({ name, size }) => ({ name, size })), other: s.other.map(({ name, size }) => ({ name, size })) };
};

// Ordner und Dateien aus einer Anfrage: nur direkt im Checkout-Verzeichnis.
// Sonst liesse sich über den Check-in jeder Ordner auf dem PC löschen und
// über den Import jede Datei einlesen. Symlinks zählen nicht.
function checkoutFolderFrom(folder, { allowRoot = false } = {}) {
  if (!folder || typeof folder !== 'string') return null;
  const root = getCheckoutDir();
  const abs = path.resolve(folder);
  if (!(path.dirname(abs) === root || (allowRoot && abs === root))) return null;
  try { return fs.lstatSync(abs).isDirectory() ? abs : null; } catch { return null; }
}
function checkoutFileIn(dir, name) {
  if (!name || typeof name !== 'string' || name !== path.basename(name) || name.startsWith('.')) return null;
  const abs = path.join(dir, name);
  try { return fs.lstatSync(abs).isFile() ? abs : null; } catch { return null; }
}

// ── ORDNER JE ITEM ───────────────────────────────────────────
// Jedes Item hat seinen festen Ordner <Checkout>/<Nummer>/ und darin feste
// Dateinamen <Nummer>_<Name>.<Endung> — ohne Revision. Eine Baugruppe holt
// ihre Teile deshalb nicht in ihren eigenen Ordner, sondern checkt jedes Teil
// in dessen Ordner aus, wie beim einzelnen Auschecken. Das CAD findet die
// Teile so immer am selben Ort, auch nach einer neuen Revision, und ein Teil
// lässt sich zwischendurch einzeln hochladen.
// .checkout.json: own = selbst ausgecheckt; with = Ordner der Baugruppen, mit
// denen es kam; parts = Teile-Ordner einer Baugruppe.
const _safeFolder = number => String(number).replace(/[^a-zA-Z0-9_-]/g, '_');
function _readMeta(dir) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, '.checkout.json'), 'utf8')); } catch { return null; }
}
function _writeMeta(dir, meta) { fs.writeFileSync(path.join(dir, '.checkout.json'), JSON.stringify(meta, null, 2)); }
// Baugruppen-Checkouts dieses PCs, die den Ordner noch brauchen
function _activeWith(meta) {
  const root = getCheckoutDir();
  return (meta?.with || []).filter(f => fs.existsSync(path.join(root, f, '.checkout.json')));
}
function _checkoutFileName(item, ext, used) {
  const num = _safeFolder(item.item_number);
  const nm = (item.name || '').replace(/[^a-zA-Z0-9äöüÄÖÜß _-]/g, '_').replace(/\s+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
  const base = nm ? `${num}_${nm}` : num;
  let name = base + ext, n = 1;
  while (used.has(name.toLowerCase())) name = `${base}_${++n}${ext}`;
  used.add(name.toLowerCase());
  return name;
}
// Dateien eines Knotens in seinen Ordner kopieren. Freigegebenes schreibgeschützt.
// Änderungsdatum (volle Genauigkeit) und Grösse merken: zeigt beim
// Einchecken, ob die Datei bearbeitet wurde.
function _copyNodeFiles(node, dir) {
  const used = new Set(), copied = [];
  const readonly = node.rev.status === 'REL';
  for (const ds of node.datasets) {
    const src = path.join(konfig.FILES_DIR, ds.filename);
    if (!fs.existsSync(src)) continue;
    const name = _checkoutFileName(node.item, path.extname(ds.original_name), used);
    const dest = path.join(dir, name);
    // Liegt dort schon eine Datei (Ordner ohne .checkout.json: Rest eines
    // früheren Checkouts oder von Hand angelegt), nicht einfach überschreiben:
    // Hat PLM ihren Inhalt nicht, kommt sie zuerst in den Papierkorb
    let old = null;
    try { old = fs.lstatSync(dest); } catch {}
    if (old && !(old.isFile() && _contentInPlm(dest, old)) && !(old.isFile() && trashExternal(dest, `${path.basename(dir)}_${name}`))) {
      throw new Error(`${name} liegt schon in ${dir} und liess sich nicht in den Papierkorb legen.`);
    }
    _makeWritable(dest);   // Rest eines früheren Checkouts, schreibgeschützt
    fs.copyFileSync(src, dest);
    if (readonly) { try { fs.chmodSync(dest, 0o444); } catch {} }
    const st = fs.statSync(dest);
    copied.push({ name, ds_type: ds.ds_type, ds_id: ds.id, item_number: node.item.item_number, item_name: node.item.name,
      rev: node.rev.rev, readonly, mtime: st.mtimeMs, size: st.size });
  }
  return copied;
}

router.post('/api/items/:id/checkout', (req, res) => {
  try {
    const { types, mode } = req.body;
    const item = get('SELECT * FROM items WHERE id=?', [req.params.id]);
    if (!item) return res.status(404).json({ error: 'Nicht gefunden' });

    const checkoutDir = getCheckoutDir();
    fs.mkdirSync(checkoutDir, { recursive: true });

    const tree = collectCheckoutTree(item.id, types && types.length ? types : null, mode === 'released' ? 'released' : 'latest');
    if (!tree.some(n => n.datasets.length)) return res.json({ folder: null, files: [], warning: 'Keine Dateien gefunden — sind Dateien in den Revisionen hochgeladen?' });

    // Hat ein anderer PC das Teil (oder ein Unterteil) ausgecheckt? Erst fragen
    const covered = tree.map(n => n.item.id);
    const elsewhere = _checkoutsElsewhere(covered);
    if (elsewhere.length && !req.body.force) return res.json({ ask: 'elsewhere', elsewhere });

    const rootName = _safeFolder(item.item_number);
    const rootDir = path.join(checkoutDir, rootName);
    const at = new Date().toISOString();
    const files = [], folders = [], parts = [];
    let rootFresh = false;
    for (const node of tree) {
      const isRoot = node.item.id === item.id;
      const name = _safeFolder(node.item.item_number), dir = path.join(checkoutDir, name);
      const info = { item_number: node.item.item_number, item_name: node.item.name, folder: dir };
      const existing = _readMeta(dir);
      if (existing) {
        // Schon ausgecheckt: der Ordner bleibt, wie er ist — darin kann bearbeitet worden sein
        if (isRoot) existing.own = true;
        else { existing.with = [...new Set([...(existing.with || []), rootName])]; parts.push(name); }
        _writeMeta(dir, existing);
        folders.push({ ...info, files: (existing.files || []).length, reused: true });
        continue;
      }
      if (!isRoot && !node.datasets.length) continue;   // Unterbaugruppe ohne eigene Dateien: nur ihre Teile
      const fresh = !fs.existsSync(dir);   // nur selbst angelegte Ordner wieder entfernen
      if (isRoot) rootFresh = fresh;
      fs.mkdirSync(dir, { recursive: true });
      const copied = _copyNodeFiles(node, dir);
      if (!copied.length && !isRoot) { if (fresh) _removeCheckoutFolder(dir, null); continue; }
      _writeMeta(dir, { item_id: node.item.id, item_number: node.item.item_number, item_name: node.item.name,
        item_type: node.item.item_type, rev: node.rev.rev, checked_out: at, files: copied,
        rev_status: getActiveRevision(node.item.id)?.status || null, ...(isRoot ? { own: true } : { with: [rootName] }) });
      if (!isRoot) parts.push(name);
      files.push(...copied.map(f => ({ ...f, folder: dir })));
      folders.push({ ...info, files: copied.length, reused: false });
    }

    if (!files.length && !folders.some(f => f.reused)) {
      if (rootFresh) _removeCheckoutFolder(rootDir, null);
      else try { fs.unlinkSync(path.join(rootDir, '.checkout.json')); } catch {}
      return res.json({ folder: null, files: [], warning: 'Keine Dateien vorhanden (Quelldateien fehlen im Datenverzeichnis)' });
    }
    const rootMeta = _readMeta(rootDir);
    rootMeta.parts = [...new Set([...(rootMeta.parts || []), ...parts])];
    _writeMeta(rootDir, rootMeta);
    _recordCheckout(rootName, item.id, covered);

    const nonRel = files.filter(f => !f.readonly);
    if (nonRel.length) {
      const typeLabels = types && types.length ? types.join(', ') : 'alle';
      log('item', item.id, 'Ausgecheckt', `${nonRel.length} Dateien (${typeLabels}) → ${rootDir}`
        + (parts.length ? ` · Teile in ${parts.length} eigenen Ordnern daneben` : ''));
    }
    res.json({ folder: rootDir, files, folders, parts: parts.length });
  } catch (err) {
    console.error('Checkout error:', err);
    res.status(500).json({ error: 'Checkout fehlgeschlagen: ' + err.message });
  }
});

router.get('/api/checkout/scan', (req, res) => {
  try {
    const checkoutDir = getCheckoutDir();
    if (!fs.existsSync(checkoutDir)) return res.json({ item_files: [], root_files: [], in_plm: [], leftovers: [], slicer: { in_plm: [], other: [] }, production: [] });

    const result = { item_files: [], root_files: [], in_plm: [], leftovers: _checkinLeftovers().map(({ name, files }) => ({ name, files })),
      slicer: _slicerScan(), production: _productionScan() };
    const entries = fs.readdirSync(checkoutDir);

    // Root-level files (not directories, not hidden). Was schon im PLM ist —
    // als neues Item angelegt oder an ein Item angehängt — gilt nicht mehr als
    // neu, obwohl die Datei hier liegen bleibt. Ändert sie sich, ist sie wieder neu.
    for (const e of entries) {
      if (e.startsWith('.')) continue;
      const p = path.join(checkoutDir, e);
      const st = fs.statSync(p);
      if (!st.isFile()) continue;
      if (_contentInPlm(p, st)) result.in_plm.push({ name: e, size: st.size });   // lässt sich aufräumen
      else result.root_files.push({ name: e, path: p, ds_type: guessType(e) });
    }

    // Subdirectory: detect new files not in .checkout.json
    for (const e of entries) {
      const dir = path.join(checkoutDir, e);
      if (!fs.statSync(dir).isDirectory()) continue;
      const metaPath = path.join(dir, '.checkout.json');
      if (!fs.existsSync(metaPath)) continue;
      let meta;
      try { meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')); } catch { continue; }
      const tracked = new Set((meta.files || []).map(f => f.name));
      const newFiles = fs.readdirSync(dir)
        .filter(f => !f.startsWith('.') && !tracked.has(f))
        .filter(f => fs.statSync(path.join(dir, f)).isFile())
        .map(f => ({ name: f, ds_type: guessType(f) }));
      if (newFiles.length) {
        result.item_files.push({
          item_id: meta.item_id,
          item_number: meta.item_number,
          item_name: meta.item_name,
          folder: dir,
          new_files: newFiles
        });
      }
    }

    res.json(result);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Import new files from checkout folder into PLM
router.post('/api/checkout/import', (req, res) => {
  try {
    const { mode, item_id, files, new_item } = req.body;

    if (mode === 'item') {
      // Auch von der obersten Ebene: Dateien, die nicht im Ordner eines Items liegen
      const folder = checkoutFolderFrom(req.body.folder, { allowRoot: true });
      if (!folder) return res.status(400).json({ error: 'Kein Ordner im Checkout-Verzeichnis' });
      // In den Entwurf — wie beim Check-in: In Review zurück auf Entwurf,
      // freigegeben über einen ECO, sonst eine neue Revision
      const item = get('SELECT * FROM items WHERE id=?', [item_id]);
      if (!item) return res.status(404).json({ error: 'Item nicht gefunden' });
      const rev = _draftRevision(item_id, 'Dateien aus Checkout angehängt');
      const imported = [];
      for (const f of files || []) {
        const src = checkoutFileIn(folder, f.name);
        if (!src) continue;
        const ext = path.extname(f.name);
        const storedName = Date.now() + '-' + crypto.randomBytes(4).toString('hex') + ext;
        fs.copyFileSync(src, path.join(konfig.FILES_DIR, storedName));
        const stat = fs.statSync(src);
        const chkItem = get('SELECT item_number FROM items WHERE id=?', [item_id]);
        const chkExt  = path.extname(f.name).toLowerCase();
        const chkBase = chkItem ? `${chkItem.item_number}_rev${rev.rev}` : path.basename(f.name, chkExt);
        const chkExisting = all('SELECT original_name FROM datasets WHERE revision_id=?', [rev.id]);
        let chkDisplay = chkBase + chkExt;
        if (chkExisting.some(d => d.original_name === chkDisplay)) {
          let n = 2; while (chkExisting.some(d => d.original_name === `${chkBase}_${n}${chkExt}`)) n++;
          chkDisplay = `${chkBase}_${n}${chkExt}`;
        }
        const dsId = runGetId('INSERT INTO datasets (revision_id,ds_type,filename,original_name,file_size,version,notes) VALUES (?,?,?,?,?,?,?)',
          [rev.id, f.ds_type || guessType(f.name), storedName, chkDisplay, stat.size, '1', 'Importiert aus Checkout']);
        // In .checkout.json merken: gilt nicht mehr als neu, und ein späterer
        // Check-in ersetzt genau diesen Datensatz (auch wenn es ein anderes Teil ist)
        const metaPath = path.join(folder, '.checkout.json');
        try {
          const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
          meta.files = [...(meta.files || []).filter(x => x.name !== f.name),
            { name: f.name, ds_type: f.ds_type, ds_id: dsId, item_number: item.item_number, rev: rev.rev }];
          fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));
        } catch {}
        imported.push(f.name);
      }
      log('item', item_id, 'Importiert', `${imported.length} Dateien aus Checkout → rev${rev.rev}`);
      res.json({ success: true, count: imported.length, rev: rev.rev });

    } else if (mode === 'new') {
      // Create new item in given project
      const { project_id, item_type, name, file_path, file_name, ds_type } = new_item;
      const project = get('SELECT * FROM projects WHERE id=?', [project_id]);
      if (!project) return res.status(404).json({ error: 'Projekt nicht gefunden' });
      const filePath = file_path ? checkoutFileIn(getCheckoutDir(), path.basename(String(file_path))) : null;
      if (file_path && (!filePath || path.resolve(String(file_path)) !== filePath)) {
        return res.status(400).json({ error: 'Keine Datei im Checkout-Verzeichnis' });
      }

      const item_number = nextItemNumber(project, item_type, null);

      const itemId = runGetId('INSERT INTO items (project_id,parent_id,item_type,item_number,name,description) VALUES (?,?,?,?,?,?)',
        [project.id, null, item_type, item_number, name, '']);
      assignShortCode(itemId);
      const revId = runGetId('INSERT INTO revisions (item_id,rev,status,description) VALUES (?,?,?,?)', [itemId, firstRevLabel(), 'DFT', 'Erstellt durch Checkout-Import']);

      if (filePath) {
        const ext = path.extname(file_name);
        const storedName = Date.now() + '-' + crypto.randomBytes(4).toString('hex') + ext;
        fs.copyFileSync(filePath, path.join(konfig.FILES_DIR, storedName));
        const stat = fs.statSync(filePath);
        const newExt  = path.extname(file_name).toLowerCase();
        const newItem = get('SELECT item_number FROM items WHERE id=?', [itemId]);
        const newDisplay = newItem ? `${newItem.item_number}_rev${firstRevLabel()}${newExt}` : file_name;
        runGetId('INSERT INTO datasets (revision_id,ds_type,filename,original_name,file_size,version,notes) VALUES (?,?,?,?,?,?,?)',
          [revId, ds_type || guessType(file_name), storedName, newDisplay, stat.size, '1', 'Importiert aus Checkout']);
      }

      log('item', itemId, 'Erstellt', `${item_type} ${item_number} via Checkout-Import`);
      res.json({ success: true, item_number, item_id: itemId, project_id: project.id });
    } else {
      res.status(400).json({ error: 'Ungültiger Modus' });
    }
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Aufräumen: Dateien auf oberster Ebene des Checkout-Verzeichnisses löschen,
// deren Inhalt schon im PLM liegt (als neues Item angelegt oder angehängt),
// und liegen gebliebene Ordner früherer Check-ins (siehe _checkinLeftovers).
// Was PLM nicht hat, bleibt — ebenso die Ordner aktiver Checkouts. Im
// Slicer-Ordner ebenso; slicer_all: true löscht dort auch den Rest (G-Code,
// gespeicherte Slicer-Projekte) — nur auf diesem PC, der Ordner gehört zu ihm.
// Produktionsordner: nur mit unveränderten Druckdateien weg, production_all: true
// auch die mit eigenen Dateien (nur auf diesem PC).
router.post('/api/checkout/cleanup', (req, res) => {
  const all_ = !!req.body?.slicer_all, prodAll = !!req.body?.production_all;
  if (all_ && !_isLocalRequest(req)) return res.status(403).json({ error: 'Der Slicer-Ordner lässt sich nur auf dem PC leeren, auf dem das PLM läuft.' });
  if (prodAll && !_isLocalRequest(req)) return res.status(403).json({ error: 'Die Produktionsordner lassen sich nur auf dem PC leeren, auf dem das PLM läuft.' });
  const checkoutDir = getCheckoutDir();
  const deleted = [], folders = [], failed = [], slicer = [], production = [];
  for (const f of _productionFolders()) {
    if (f.own.length && !prodAll) continue;
    // Eigene Dateien (G-Code, Slicer-Projekte) in den Papierkorb, der Rest liegt im PLM
    const lost = f.own.filter(rel => !trashExternal(path.join(f.p, rel), `Produktion_${f.name}_${rel.replace(/[\\/]/g, '_')}`));
    if (lost.length) { failed.push('Produktion/' + f.name); continue; }
    try { fs.rmSync(f.p, { recursive: true }); production.push(f.name); } catch { failed.push('Produktion/' + f.name); }
  }
  try { if (_isDir(productionDir()) && !fs.readdirSync(productionDir()).length) fs.rmdirSync(productionDir()); } catch {}
  const sl = _slicerFiles();
  for (const f of sl.in_plm) {
    try { fs.unlinkSync(f.p); slicer.push(f.name); } catch { failed.push('Slicer/' + f.name); }
  }
  // Was PLM nicht hat, kommt in den Papierkorb
  if (all_) for (const f of sl.other) (trashExternal(f.p, 'Slicer_' + f.name) ? slicer : failed).push(f.name);
  for (const l of _checkinLeftovers()) {
    if (_removeCheckoutFolder(l.folder, null).length) failed.push(l.name); else folders.push(l.name);
  }
  if (fs.existsSync(checkoutDir)) {
    for (const e of fs.readdirSync(checkoutDir)) {
      if (e.startsWith('.')) continue;
      const p = path.join(checkoutDir, e);
      try {
        const st = fs.statSync(p);
        if (st.isFile() && _contentInPlm(p, st)) { fs.unlinkSync(p); deleted.push(e); }
      } catch {}
    }
  }
  res.json({ deleted, folders, failed, slicer, production });
});

// Neu erkannte Dateien löschen, die nicht gebraucht werden (Zwischenstände, Exporte
// aus dem CAD …): auf oberster Ebene oder neu im Ordner eines Items. Sie kommen in
// den Papierkorb. Ausgecheckte Dateien (in .checkout.json) bleiben in jedem Fall —
// die gehören zum Check-in.
router.post('/api/checkout/discard', (req, res) => {
  if (!_isLocalRequest(req)) return res.status(403).json({ error: 'Dateien im Checkout-Verzeichnis lassen sich nur auf dem PC löschen, auf dem das PLM läuft.' });
  // Ohne Ordner: oberste Ebene des Checkout-Verzeichnisses
  const folder = req.body?.folder ? checkoutFolderFrom(req.body.folder, { allowRoot: true }) : checkoutFolderFrom(getCheckoutDir(), { allowRoot: true });
  if (!folder) return res.status(400).json({ error: 'Kein Ordner im Checkout-Verzeichnis' });
  const meta = folder === getCheckoutDir() ? null : _readMeta(folder);
  const tracked = new Set((meta?.files || []).map(f => f.name));
  const deleted = [], failed = [], kept = [];
  for (const name of Array.isArray(req.body?.files) ? req.body.files : []) {
    const p = checkoutFileIn(folder, name);
    if (!p) continue;
    if (tracked.has(name)) { kept.push(name); continue; }
    if (trashExternal(p, folder === getCheckoutDir() ? name : `${path.basename(folder)}_${name}`)) deleted.push(name);
    else failed.push(name);
  }
  if (meta?.item_id && deleted.length && get('SELECT id FROM items WHERE id=?', [meta.item_id])) {
    log('item', meta.item_id, 'Checkout-Dateien in den Papierkorb', deleted.join(', '));
  }
  res.json({ deleted, failed, kept });
});

router.get('/api/checkout/list', (req, res) => {
  const checkoutDir = getCheckoutDir();
  if (!fs.existsSync(checkoutDir)) return res.json([]);
  const entries = fs.readdirSync(checkoutDir).map(name => {
    const meta = path.join(checkoutDir, name, '.checkout.json');
    if (!fs.existsSync(meta)) return null;
    try {
      const m = JSON.parse(fs.readFileSync(meta, 'utf8'));
      return { ...m, folder: path.join(checkoutDir, name), folder_name: name };
    } catch { return null; }
  }).filter(Boolean);
  // Teil einer noch ausgecheckten Baugruppe: steht unter ihr, nicht als eigener Checkout
  const names = new Set(entries.map(e => e.folder_name));
  for (const e of entries) {
    e.with_active = (e.with || []).filter(f => names.has(f));
    e.is_root = !!e.own || !e.with_active.length;
  }
  _syncCheckouts(entries);
  res.json(entries.sort((a, b) => b.checked_out.localeCompare(a.checked_out)));
});

// ── CHECKOUT-VERMERKE ─────────────────────────────────────────
// Den Checkout-Ordner sieht nur der PC, auf dem er liegt. Damit die anderen
// wissen, was dort in Arbeit ist, steht jeder Checkout zusätzlich in der
// Datenbank (Tabelle checkouts): Item, PC, Ordner, Zeitpunkt.
function _coveredItemIds(rootId, itemNumbers) {
  const ids = new Set([rootId]);
  for (const n of new Set(itemNumbers)) {
    const id = get('SELECT id FROM items WHERE item_number=?', [n])?.id;
    if (id) ids.add(id);
  }
  return [...ids];
}
function _recordCheckout(folder, rootId, itemIds, at = new Date().toISOString()) {
  run('DELETE FROM checkouts WHERE host=? AND folder=?', [_thisPc(), folder]);
  for (const id of itemIds) {
    run('INSERT INTO checkouts (item_id, root_item_id, host, folder, created_at) VALUES (?,?,?,?,?)', [id, rootId, _thisPc(), folder, at]);
  }
}
function _checkoutsElsewhere(itemIds) {
  if (!itemIds.length) return [];
  return all(`SELECT c.host, c.created_at, i.item_number, i.name AS item_name FROM checkouts c
    JOIN items i ON i.id=c.item_id
    WHERE LOWER(c.host)<>LOWER(?) AND c.item_id IN (${itemIds.map(() => '?').join(',')})
    ORDER BY c.created_at`, [_thisPc(), ...itemIds]);
}
// Die Vermerke dieses PCs an seinen Checkout-Ordner angleichen: Ordner von
// vor den Vermerken eintragen, von Hand gelöschte oder nach einem Wechsel
// des Checkout-Verzeichnisses nicht mehr sichtbare austragen
// Vermerkt wird je Checkout der oberste Ordner: eine Baugruppe samt allen Teilen
// darin, auch denen in eigenen Ordnern daneben.
function _syncCheckouts(entries) {
  const host = _thisPc();
  const roots = entries.filter(e => e.is_root !== false);
  const byFolder = new Map(entries.map(e => [e.folder_name, e]));
  const known = new Set(all('SELECT DISTINCT folder FROM checkouts WHERE host=?', [host]).map(r => r.folder));
  const onDisk = new Set(roots.map(e => e.folder_name));
  for (const f of known) if (!onDisk.has(f)) run('DELETE FROM checkouts WHERE host=? AND folder=?', [host, f]);
  for (const e of roots) {
    if (known.has(e.folder_name) || !get('SELECT id FROM items WHERE id=?', [e.item_id])) continue;
    const numbers = [...(e.files || []).map(f => f.item_number), ...(e.parts || []).map(p => byFolder.get(p)?.item_number)];
    _recordCheckout(e.folder_name, e.item_id, _coveredItemIds(e.item_id, numbers.filter(Boolean)),
      e.checked_out || new Date().toISOString());
  }
}
// Auf anderen PCs ausgecheckt — je Ordner eine Zeile mit allen Items darin
router.get('/api/checkout/elsewhere', (req, res) => {
  const rows = all(`SELECT c.host, c.folder, c.item_id, c.root_item_id, c.created_at, r.item_number, r.name AS item_name, r.item_type
    FROM checkouts c JOIN items r ON r.id=c.root_item_id WHERE LOWER(c.host)<>LOWER(?) ORDER BY c.created_at DESC`, [_thisPc()]);
  const groups = new Map();
  for (const r of rows) {
    const key = r.host + '/' + r.folder;
    if (!groups.has(key)) groups.set(key, { host: r.host, folder: r.folder, item_id: r.root_item_id, item_number: r.item_number,
      item_name: r.item_name, item_type: r.item_type, checked_out: r.created_at, item_ids: [] });
    groups.get(key).item_ids.push(r.item_id);
  }
  res.json([...groups.values()]);
});
// Vermerk eines anderen PCs entfernen — der PC ist ausgemustert oder der
// Ordner dort längst gelöscht. Checkt er später ein, schadet das nicht.
router.post('/api/checkout/forget', (req, res) => {
  const { host, folder } = req.body || {};
  if (!host || !folder) return res.status(400).json({ error: 'PC und Ordner fehlen' });
  if (_isThisPc(host)) return res.status(400).json({ error: 'Checkouts dieses PCs: einchecken statt entfernen' });
  run('DELETE FROM checkouts WHERE host=? AND folder=?', [String(host), String(folder)]);
  res.json({ success: true });
});

// Im Checkout bearbeitet? Gleiches Änderungsdatum und gleiche Grösse wie beim
// Auschecken: nein. Sonst entscheidet der Inhalt — liegt er schon im PLM, wurde
// die Datei nur angefasst (Checkouts von früher kennen das Datum noch nicht).
function _changedInCheckout(folder, meta) {
  const known = new Map((meta.files || []).map(f => [f.name, f]));
  return fs.readdirSync(folder).filter(name => {
    if (name.startsWith('.')) return false;
    const p = path.join(folder, name);
    let st;
    try { st = fs.statSync(p); } catch { return false; }
    if (!st.isFile()) return false;
    const k = known.get(name);
    if (k && k.mtime === st.mtimeMs && k.size === st.size) return false;
    return !_contentInPlm(p, st);
  });
}

// In welcher Revision wird geändert? Ein offener Entwurf nimmt die Änderung
// direkt; ist das Item freigegeben, per ECO in eine neue Revision; sonst
// (veraltet, geliefert) in eine neue Revision mit dem bisherigen Inhalt.
// Für den Check-in geänderter Dateien und fürs Umsetzen eines Änderungsantrags.
function _draftRevision(itemId, reason) {
  const last = getLatestRevision(itemId);
  if (!last) return null;
  const delivered = deliveriesOfRevision(last.id).length;
  if (last.status === 'DFT' && !delivered) return last;
  // Geändert, während sie geprüft wird: die Prüfung gilt nicht mehr
  if (last.status === 'REV' && !delivered) {
    run("UPDATE revisions SET status='DFT', updated_at=datetime('now') WHERE id=?", [last.id]);
    log('revision', last.id, 'Status → DFT', `Zurück aus Review: ${reason}`);
    return get('SELECT * FROM revisions WHERE id=?', [last.id]);
  }
  if (last.status === 'REL') {
    const rev = startEco(last, reason);
    log('revision', last.id, 'Status → ECO', reason);
    return rev;
  }
  const label = nextRev(last.rev);
  const id = runGetId('INSERT INTO revisions (item_id,rev,status,description) VALUES (?,?,?,?)', [itemId, label, 'DFT', reason]);
  copyRevisionContent(last, id, label);
  syncItemFromActiveRev(itemId);
  log('item', itemId, 'Neue Revision', `rev${label}: ${reason}`);
  return get('SELECT * FROM revisions WHERE id=?', [id]);
}

// Datei aus dem Checkout in eine Revision übernehmen. Kam sie aus PLM, ersetzt sie
// genau den Datensatz, aus dem sie stammt (in einer neuen Revision dessen Kopie) —
// an Ort und Stelle: Name, Reihenfolge und Verweise bleiben, auch wenn ein Teil
// mehrere Dateien gleicher Endung hat (…_rev1.par, …_rev1_2.par). Beim nächsten
// Auschecken heisst so jede Datei wieder gleich, das CAD findet seine Teile.
// Eine neue Datei im Ordner kommt mit freiem Namen dazu und ersetzt nie etwas.
// from = Eintrag der Datei in .checkout.json (fehlt bei neuen Dateien)
function _checkinFile(rev, item, src, from) {
  const ext = path.extname(src).toLowerCase();
  const stored = Date.now() + '-' + crypto.randomBytes(4).toString('hex') + ext;
  fs.copyFileSync(src, path.join(konfig.FILES_DIR, stored));
  const stat = fs.statSync(src);
  const target = _checkinTarget(rev, from, ext);
  let displayName;
  if (target) {
    trashFile(target.filename);
    try { fs.unlinkSync(thumbPath(target)); } catch {}
    try { fs.unlinkSync(meshPath(target)); } catch {}
    // thumb=NULL: ob es ein Vorschaubild gibt, gilt für die alte Datei — eine
    // vorher unlesbare STEP bekäme sonst nie wieder eine Vorschau
    run('UPDATE datasets SET filename=?, file_size=?, sha1=NULL, dims=NULL, thumb=NULL, notes=?, version=? WHERE id=?',
      [stored, stat.size, 'Check-in', String((parseInt(target.version, 10) || 1) + 1), target.id]);
    displayName = target.original_name;
  } else {
    const base = item ? `${item.item_number}_rev${rev.rev}` : path.basename(src, ext);
    const taken = new Set(all('SELECT original_name FROM datasets WHERE revision_id=?', [rev.id]).map(d => String(d.original_name).toLowerCase()));
    let n = 1;
    displayName = base + ext;
    while (taken.has(displayName.toLowerCase())) displayName = `${base}_${++n}${ext}`;
    runGetId('INSERT INTO datasets (revision_id,ds_type,filename,original_name,file_size,version,notes) VALUES (?,?,?,?,?,?,?)',
      [rev.id, guessType(src), stored, displayName, stat.size, '1', 'Check-in']);
  }
  // Geänderte 3MF: Druckparameter wie beim Hochladen auslesen — die neue Datei
  // gilt, also auch schon gefüllte Werte aktualisieren
  if (ext === '.3mf') apply3mfPrintSettings(rev.id, path.join(konfig.FILES_DIR, stored), displayName, { overwrite: true });
  return displayName;
}
// Welcher Datensatz der Revision zur ausgecheckten Datei gehört: der, aus dem sie
// kam, oder in einer neuen Revision seine Kopie (gleicher Name, andere Revision).
// Ältere Checkouts ohne Herkunft: nur eindeutig, wenn die Revision genau eine Datei
// dieser Endung hat. Sonst keiner — dann kommt die Datei neu dazu statt zu ersetzen.
function _checkinTarget(rev, from, ext) {
  if (!from) return null;
  const ds = from.ds_id && get('SELECT d.*, r.rev AS rev_label FROM datasets d JOIN revisions r ON r.id=d.revision_id WHERE d.id=?', [from.ds_id]);
  if (ds) {
    if (ds.revision_id === rev.id) return ds;
    const name = String(ds.original_name).replace(`_rev${ds.rev_label}`, `_rev${rev.rev}`);
    const copy = get('SELECT * FROM datasets WHERE revision_id=? AND original_name=?', [rev.id, name]);
    if (copy) return copy;
  }
  if (from.ds_id) return null;   // Herkunft bekannt, aber in dieser Revision nicht (mehr) da
  const same = all('SELECT * FROM datasets WHERE revision_id=?', [rev.id]).filter(d => path.extname(String(d.original_name)).toLowerCase() === ext);
  return same.length === 1 ? same[0] : null;
}

// Was beim Einchecken eines Ordners hochzuladen ist: die geänderten Dateien,
// je Item. Ob eine Änderung direkt übernommen wird, hängt vom heutigen Stand
// ab, nicht vom Stand beim Auschecken: ein offener Entwurf nimmt sie auf; ist
// das Teil freigegeben, in Review, veraltet oder geliefert, fragt PLM zuerst —
// neue Revision (bei REL per ECO, in Review zurück auf Entwurf) oder verwerfen.
function _checkinPlan(folder, meta) {
  const changed = _changedInCheckout(folder, meta);
  // Checkouts von früher: Dateien eines Unterteils im Ordner der Baugruppe
  const ownerOf = name => (meta.files || []).find(f => f.name === name)?.item_number || meta.item_number;
  const byItem = new Map();
  for (const name of changed) byItem.set(ownerOf(name), [...(byItem.get(ownerOf(name)) || []), name]);
  return [...byItem].map(([number, names]) => {
    const item = get('SELECT * FROM items WHERE item_number=?', [number]) || get('SELECT * FROM items WHERE id=?', [meta.item_id]);
    const last = item && getLatestRevision(item.id);
    const delivered = !!last && deliveriesOfRevision(last.id).length > 0;
    const status = !last ? null : delivered ? 'DELIVERED' : last.status;
    return { folder, meta, item, names, rev: last?.rev, status, open: status === 'DFT' };
  }).filter(p => p.item);
}
// Verworfene Änderung in einem Ordner, der bleibt: wieder den Stand aus PLM hinlegen
function _restoreFromPlm(folder, meta, name) {
  const f = (meta.files || []).find(x => x.name === name);
  const ds = f?.ds_id && get('SELECT filename FROM datasets WHERE id=?', [f.ds_id]);
  if (!ds) return;
  const dest = path.join(folder, name);
  // Die verworfene Fassung nicht überschreiben, sondern in den Papierkorb
  if (fs.existsSync(dest) && !trashExternal(dest, `${path.basename(folder)}_${name}`)) return;
  try { fs.copyFileSync(path.join(konfig.FILES_DIR, ds.filename), dest); if (f.readonly) fs.chmodSync(dest, 0o444); } catch {}
}

router.post('/api/checkout/checkin', (req, res) => {
  try {
    // Gelöscht wird nur ein Ordner, den ein Checkout angelegt hat
    const folder = checkoutFolderFrom(req.body.folder);
    if (!folder || !fs.existsSync(path.join(folder, '.checkout.json'))) {
      return res.status(400).json({ error: 'Kein Checkout-Ordner: ' + String(req.body.folder || '') });
    }
    const meta = _readMeta(folder);
    const name = path.basename(folder), root = getCheckoutDir();

    // Teil einer Baugruppe, die noch ausgecheckt ist: nur hochladen, der Ordner
    // bleibt — die Baugruppe verweist im CAD darauf
    const keptFor = _activeWith(meta);
    // Baugruppe: ihre Teile-Ordner kommen mit — ausser ein Teil wurde auch
    // einzeln ausgecheckt oder eine andere ausgecheckte Baugruppe braucht es
    const withParts = [], staying = [];
    if (meta && !keptFor.length) {
      for (const p of meta.parts || []) {
        const dir = path.join(root, p), pm = _readMeta(dir);
        if (!pm) continue;
        if (pm.own || _activeWith(pm).some(f => f !== name)) staying.push({ dir, meta: pm });
        else withParts.push({ dir, meta: pm });
      }
    }
    const targets = [{ dir: folder, meta }, ...withParts];

    // Hochgeladen wird nur, was sich geändert hat — Unverändertes bleibt in PLM,
    // wie es ist, damit nichts versehentlich überschrieben wird.
    const plan = targets.flatMap(t => t.meta?.item_id ? _checkinPlan(t.dir, t.meta) : []);
    // Wann zuletzt an den Dateien gespeichert wurde — hilft beim Schätzen der Arbeitszeit
    const lastChange = plan.flatMap(p => p.names.map(n => {
      try { return fs.statSync(path.join(p.folder, n)).mtimeMs; } catch { return 0; }
    })).reduce((a, b) => Math.max(a, b), 0);
    const locked = plan.filter(p => !p.open);
    const choice = req.body.rel_changes;
    if (locked.length && choice !== 'new_revision' && choice !== 'discard') {
      return res.json({ ask: 'rel_changed', item_number: meta?.item_number, item_name: meta?.item_name,
        files: locked.flatMap(p => p.names.map(n => ({ name: n, item_number: p.item.item_number, rev: p.rev, status: p.status }))) });
    }
    const uploaded = [], revisions = [], nowInPlm = new Map();   // Dateiname im Ordner → Datensatz in PLM
    const done = new Set();   // hochgeladene Dateien (Pfad im Ordner)
    let discarded = 0;
    for (const p of plan) {
      if (!p.open && choice === 'discard') {
        discarded += p.names.length;
        if (keptFor.length) p.names.forEach(n => _restoreFromPlm(p.folder, meta, n));
        continue;
      }
      const rev = _draftRevision(p.item.id, 'Beim Einchecken geändert');
      if (!rev) continue;
      for (const n of p.names) {
        const shown = _checkinFile(rev, p.item, path.join(p.folder, n), (p.meta?.files || []).find(f => f.name === n));
        uploaded.push(shown);
        done.add(path.join(p.folder, n));
        nowInPlm.set(n, { ds_id: get('SELECT id FROM datasets WHERE revision_id=? AND original_name=?', [rev.id, shown])?.id, rev: rev.rev });
      }
      revisions.push({ item_number: p.item.item_number, rev: rev.rev, was: p.status });
    }

    if (keptFor.length) {
      // Ordner bleibt: den hochgeladenen Stand als unverändert merken — und wo er
      // in PLM liegt, damit ein späteres Verwerfen ihn zurückholt
      meta.files = (meta.files || []).map(f => {
        const up = nowInPlm.get(f.name);
        const g = up ? { ...f, ds_id: up.ds_id ?? f.ds_id, rev: up.rev, readonly: false } : f;
        try { const st = fs.statSync(path.join(folder, f.name)); return { ...g, mtime: st.mtimeMs, size: st.size }; } catch { return g; }
      });
      const latest = [...nowInPlm.values()].at(-1);
      if (latest) meta.rev = latest.rev;
      _writeMeta(folder, meta);
      const kept_for = keptFor.map(f => _readMeta(path.join(root, f))?.item_number || f);
      if (uploaded.length || discarded) log('item', meta.item_id, 'Hochgeladen', `${uploaded.length} Datei(en) hochgeladen, `
        + (discarded ? `${discarded} geänderte verworfen, ` : '') + `Ordner bleibt (${kept_for.join(', ')} ausgecheckt)`);
      return res.json({ success: true, uploaded, revisions, discarded, kept_for });
    }

    // Ordner löschen. Hängt eine Datei (noch geöffnet), bleibt der Ordner als
    // Checkout bestehen — das Hochgeladene ist dann schon in PLM, ein zweiter
    // Check-in nach dem Schliessen übernimmt nichts doppelt und räumt auf.
    // Seit wann ausgecheckt — für den Vorschlag „Arbeitszeit erfassen?“ nach dem Check-in
    const since = get('SELECT MIN(created_at) AS t FROM checkouts WHERE host=? AND folder=?', [_thisPc(), name])?.t || null;
    // Erst die Datenbank schreiben: Stürzt PLM danach ab, ist das Hochgeladene
    // trotzdem in plm.db — der Ordner ist dann ja weg
    flushDb();
    const left = [], trashed = [];
    for (const t of targets) {
      const where = x => t.dir === folder ? x : `${path.basename(t.dir)}/${x}`;
      const r = _rescueUnsaved(t.dir, t.meta, done);
      trashed.push(...r.trashed.map(where));
      if (r.failed.length) { left.push(...r.failed.map(where)); continue; }   // bleibt als Checkout
      const l = _removeCheckoutFolder(t.dir);
      if (l.length) left.push(...l.map(where));
      else run('DELETE FROM checkouts WHERE host=? AND folder=?', [_thisPc(), path.basename(t.dir)]);
    }
    // Teile, die bleiben, gehören nicht mehr zu dieser Baugruppe
    for (const st of staying) { st.meta.with = (st.meta.with || []).filter(f => f !== name); _writeMeta(st.dir, st.meta); }
    if (meta) log('item', meta.item_id, 'Eingecheckt', `${uploaded.length} Datei(en) hochgeladen, `
      + (discarded ? `${discarded} geänderte verworfen, ` : '')
      + (withParts.length ? `mit ${withParts.length} Teile-Ordnern, ` : '')
      + (trashed.length ? `${trashed.length} nicht in PLM in den Papierkorb (${trashed.join(', ')}), ` : '')
      + (left.length ? `Ordner nicht gelöscht (noch geöffnet: ${left.join(', ')})` : 'Ordner gelöscht'));
    for (const t of withParts) log('item', t.meta.item_id, 'Eingecheckt', `mit Baugruppe ${meta.item_number}`);
    const checked_out = meta?.item_id && get('SELECT id FROM items WHERE id=?', [meta.item_id])
      ? { item_id: meta.item_id, item_number: meta.item_number, item_name: meta.item_name, since,
          last_change: lastChange ? new Date(lastChange).toISOString() : null } : null;
    res.json({ success: true, uploaded, revisions, discarded, trashed, folder_left: left.length ? left : undefined, checked_out,
      parts_checked_in: withParts.length, parts_kept: staying.map(st => st.meta.item_number) });
  } catch (err) {
    res.status(500).json({ error: 'Einchecken fehlgeschlagen: ' + err.message });
  }
});

router.post('/api/checkout/open', (req, res) => {
  if (!_isLocalRequest(req)) return res.status(403).json({ error: 'Ordner lassen sich nur auf dem PC öffnen, auf dem das PLM läuft.' });
  const folder = checkoutFolderFrom(req.body.folder, { allowRoot: true });
  if (!folder) return res.status(400).json({ error: 'Kein Ordner im Checkout-Verzeichnis' });
  openFolder(folder).catch(e => console.error('Ordner öffnen:', e.message));
  res.json({ success: true });
});

router.post('/api/checkout/normteile', (req, res) => {
  const normteileDir = path.join(getCheckoutDir(), 'normteile');
  try {
    if (!fs.existsSync(normteileDir)) fs.mkdirSync(normteileDir, { recursive: true });
  } catch (e) { return res.status(500).json({ error: 'Ordner konnte nicht erstellt werden: ' + e.message }); }

  const files = all(`SELECT spf.*, sp.designation
    FROM standard_part_files spf JOIN standard_parts sp ON spf.std_part_id=sp.id
    ORDER BY sp.standard, sp.std_number, spf.original_name`);

  if (!files.length) return res.json({ copied: [], dir: normteileDir, message: 'Keine Dateien vorhanden' });

  const copied = [], errors = [];
  for (const f of files) {
    const src = path.join(konfig.FILES_DIR, f.filename);
    // sanitize filename: keep original name as-is (user controls it)
    const dst = path.join(normteileDir, f.original_name);
    try { fs.copyFileSync(src, dst); copied.push({ name: f.original_name, designation: f.designation }); }
    catch { errors.push(f.original_name); }
  }
  res.json({ copied, errors, dir: normteileDir });
});
