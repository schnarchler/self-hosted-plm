// Revisionen: Freigabe-Workflow, Status, Vergleich zweier Revisionen,
// Druckparameter.

const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const router = express.Router();

module.exports = {
  router, workflowMode, _contentInPlm, startEco, releaseMissing,
  get reviewSubmitter() { return reviewSubmitter; },
  get COMPARE_HASH_LIMIT() { return COMPARE_HASH_LIMIT; },
};

const konfig = require('./konfig');
const { saveDb, run, get, all, runGetId, getSetting } = require('./datenbank');
const { trashFile } = require('./dateien');
const { calcDevHours, calcDevCost } = require('./kosten');
const { nextRev } = require('./nummern');
const { classFields, parseAttrs } = require('./klassifizierung');
const {
  getLatestRevision, syncItemFromActiveRev, deliveriesOfRevision, rejectIfDelivered,
  rejectIfLocked, copyRevisionContent, getActiveRevision
} = require('./revisionsstand');
const { log, logChanges, PRINT_HIST } = require('./historie');
const { userContext, activeUsers, userMode } = require('./benutzer');

// 'full'   = DFT → REV → REL → ECO → OBS (Standard)
// 'simple' = ohne Freigabe: Revisionen bleiben DFT, neue Revision direkt anlegbar
function workflowMode()     { return getSetting('workflow_mode','full') === 'simple' ? 'simple' : 'full'; }
// Vier-Augen-Prinzip: nur mit Freigabe-Workflow und ab zwei Personen. Dann
// geht eine Revision erst in Review (REV), und freigeben muss eine andere
// Person als die, die eingereicht hat — ausser Admins. Sonst gibt man direkt
// aus DFT frei.
function reviewRequired() {
  return workflowMode() === 'full' && getSetting('release_four_eyes', '0') === '1' && userMode(activeUsers()) === 'team';
}
// Wer die Revision zuletzt zur Prüfung eingereicht hat — steht in der Historie
const reviewSubmitter = revId => get(`SELECT user_id, user_name FROM changelog
  WHERE entity_type='revision' AND entity_id=? AND action='Status → REV' ORDER BY id DESC LIMIT 1`, [revId]);

// ==============================================================
// REVISIONS
// ==============================================================
router.get('/api/revisions/:id', (req, res) => {
  const rev = get('SELECT * FROM revisions WHERE id=?', [req.params.id]);
  if (!rev) return res.status(404).json({ error: 'Nicht gefunden' });
  rev.datasets = all('SELECT * FROM datasets WHERE revision_id=? ORDER BY ds_type, uploaded_at', [rev.id]);
  rev.print_settings = get('SELECT * FROM print_settings WHERE revision_id=?', [rev.id]) || null;
  rev.item = get('SELECT * FROM items WHERE id=?', [rev.item_id]);
  if (rev.item && rev.item.item_type === 'asm') {
    rev.bom = all('SELECT b.*, i.item_number, i.name, i.item_type, i.default_price FROM bom b JOIN items i ON b.child_item_id=i.id WHERE b.parent_rev_id=? ORDER BY b.position', [rev.id]);
    rev.bom.forEach(b => { b.dev_hours = calcDevHours(b.child_item_id); b.dev_cost = calcDevCost(b.child_item_id).cost; });
  }
  res.json(rev);
});

// ── REVISIONEN VERGLEICHEN ────────────────────────────────────
// Zwei Revisionen desselben Items gegenüberstellen: Kopfdaten, Druckparameter,
// Stückliste, Normteile und Dateien. Dateien werden über den Namen ohne _revN
// zugeordnet; bei gleicher Grösse entscheidet eine Prüfsumme. Eine beim ECO
// oder bei „Neue Revision" kopierte Datei gilt so als unverändert.
// Liefert Rohwerte — Bezeichnungen und Einheiten setzt das Frontend, damit
// Vergleich und Datenblatt dieselben Begriffe verwenden.
const COMPARE_PS_FIELDS = ['material', 'layer_height', 'infill', 'infill_pattern', 'supports', 'nozzle',
  'print_temp', 'bed_temp', 'printer', 'print_duration', 'filament_weight_total', 'part_weight',
  'filament_price_kg', 'printer_cost_hr', 'raw_material_id', 'notes'];
const COMPARE_HASH_LIMIT = 256 * 1024 * 1024;

function _blank(v) { return v === null || v === undefined || String(v).trim() === ''; }
function _sameValue(a, b) {
  if (_blank(a) && _blank(b)) return true;
  if (_blank(a) || _blank(b)) return false;
  const na = Number(a), nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na === nb;
  return String(a).trim() === String(b).trim();
}
function _hashOf(p) {
  try {
    if (fs.statSync(p).size > COMPARE_HASH_LIMIT) return null;
    return crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex');
  } catch { return null; }
}
// Prüfsumme einer gespeicherten Datei: einmal berechnet, dann in der DB.
// Gespeicherte Dateien ändern sich nie — neuer Inhalt ist immer eine neue Datei.
function _fileHash(ds) {
  if (ds.sha1) return ds.sha1;
  if (!ds.filename) return null;
  const h = _hashOf(path.join(konfig.FILES_DIR, ds.filename));
  if (h && ds.id) run('UPDATE datasets SET sha1=? WHERE id=?', [h, ds.id]);
  return h;
}
// Dateien im Checkout-Ordner: Prüfsumme merken, solange Grösse und
// Änderungsdatum gleich bleiben. Der Scan läuft bei jedem Seitenaufruf.
const _hashCache = new Map();
function _cachedHash(p, st) {
  const c = _hashCache.get(p);
  if (c && c.size === st.size && c.mtimeMs === st.mtimeMs) return c.hash;
  const hash = _hashOf(p);
  _hashCache.set(p, { size: st.size, mtimeMs: st.mtimeMs, hash });
  return hash;
}
// Liegt genau dieser Inhalt schon im PLM? Verglichen wird nur mit Dateien
// gleicher Grösse, damit der Scan schnell bleibt.
function _contentInPlm(p, st) {
  if (!get('SELECT 1 AS y FROM datasets WHERE file_size=? LIMIT 1', [st.size])) return false;
  const h = _cachedHash(p, st);
  if (!h) return false;
  if (get('SELECT 1 AS y FROM datasets WHERE file_size=? AND sha1=? LIMIT 1', [st.size, h])) return true;
  // Ältere Dateien ohne gespeicherte Prüfsumme: jetzt einmal berechnen
  return all('SELECT id, filename, sha1 FROM datasets WHERE file_size=? AND sha1 IS NULL', [st.size])
    .some(ds => _fileHash(ds) === h);
}
// Dateiname ohne Revisionskennung: 0028-prt-001_rev2.stl → 0028-prt-001.stl
function _datasetKey(ds) {
  return ds.ds_type + ':' + String(ds.original_name || '').replace(/_rev[A-Za-z0-9]+(?=[._]|$)/g, '').toLowerCase();
}

router.get('/api/items/:id/compare', (req, res) => {
  const item = get('SELECT id, item_number, name, item_type FROM items WHERE id=?', [req.params.id]);
  if (!item) return res.status(404).json({ error: 'Item nicht gefunden' });
  const ra = get('SELECT * FROM revisions WHERE id=? AND item_id=?', [req.query.a, item.id]);
  const rb = get('SELECT * FROM revisions WHERE id=? AND item_id=?', [req.query.b, item.id]);
  if (!ra || !rb) return res.status(400).json({ error: 'Beide Revisionen müssen zu diesem Item gehören.' });

  const head = r => ({ id: r.id, rev: r.rev, status: r.status, created_at: r.created_at,
    released_at: r.released_at, released_by: r.released_by, description: r.description,
    eco_reason: r.eco_reason, delivered: deliveriesOfRevision(r.id).map(d => d.number) });

  const meta = ['status', 'description', 'item_description', 'eco_reason', 'released_at', 'released_by', 'weight_g', 'default_price']
    .map(f => ({ field: f, a: ra[f] ?? null, b: rb[f] ?? null, changed: !_sameValue(ra[f], rb[f]) }))
    .filter(r => !_blank(r.a) || !_blank(r.b));

  const psA = get('SELECT * FROM print_settings WHERE revision_id=?', [ra.id]) || {};
  const psB = get('SELECT * FROM print_settings WHERE revision_id=?', [rb.id]) || {};
  const rmName = id => _blank(id) ? null : (get('SELECT name FROM raw_materials WHERE id=?', [id])?.name || `#${id}`);
  const print_settings = COMPARE_PS_FIELDS.map(f => {
    let a = psA[f] ?? null, b = psB[f] ?? null;
    if (f === 'raw_material_id') { a = rmName(a); b = rmName(b); }
    return { field: f, a, b, changed: !_sameValue(a, b) };
  }).filter(r => !_blank(r.a) || !_blank(r.b));

  // Stückliste: Zuordnung über das Kind-Item, Reihenfolge wie in Revision A,
  // neue Positionen aus B dahinter
  const bomOf = revId => all(`SELECT b.*, i.item_number, i.name, i.item_type, r.rev as pinned_rev
    FROM bom b JOIN items i ON i.id=b.child_item_id LEFT JOIN revisions r ON r.id=b.child_rev_id
    WHERE b.parent_rev_id=? ORDER BY b.position, b.id`, [revId]);
  const stdOf = revId => all(`SELECT bs.*, sp.designation, sp.name as sp_name
    FROM bom_std_parts bs JOIN standard_parts sp ON sp.id=bs.std_part_id
    WHERE bs.parent_rev_id=? ORDER BY bs.position, bs.id`, [revId]);
  function diffRows(A, B, keyOf, describe, side, extraChange) {
    const mapA = new Map(A.map(x => [keyOf(x), x])), mapB = new Map(B.map(x => [keyOf(x), x]));
    const keys = [...mapA.keys(), ...[...mapB.keys()].filter(k => !mapA.has(k))];
    return keys.map(k => {
      const x = mapA.get(k), y = mapB.get(k);
      const qtyChanged = !!(x && y && (!_sameValue(x.quantity, y.quantity) || (x.unit || '') !== (y.unit || '')));
      const otherChanged = !!(x && y && extraChange && extraChange(x, y));
      const change = !x ? 'added' : !y ? 'removed' : (qtyChanged || otherChanged) ? 'changed' : 'same';
      return { ...describe(y || x), a: x ? side(x) : null, b: y ? side(y) : null, change,
        qty_changed: qtyChanged, rev_changed: otherChanged };
    });
  }
  const bom = diffRows(bomOf(ra.id), bomOf(rb.id), x => x.child_item_id,
    x => ({ child_item_id: x.child_item_id, item_number: x.item_number, name: x.name, item_type: x.item_type }),
    x => ({ quantity: x.quantity, unit: x.unit, pinned_rev: x.pinned_rev || null }),
    (x, y) => (x.child_rev_id || null) !== (y.child_rev_id || null));
  const bom_std = diffRows(stdOf(ra.id), stdOf(rb.id), x => x.std_part_id,
    x => ({ std_part_id: x.std_part_id, designation: x.designation, name: x.sp_name }),
    x => ({ quantity: x.quantity, unit: x.unit }));

  // Dateien: gleicher Schlüssel mehrfach in einer Revision → durchnummerieren
  const dsOf = revId => {
    const seen = {};
    return all('SELECT * FROM datasets WHERE revision_id=? ORDER BY ds_type, original_name, id', [revId])
      .map(d => { const k = _datasetKey(d); seen[k] = (seen[k] || 0) + 1; return { ...d, _key: k + '#' + seen[k] }; });
  };
  const datasets = diffRows(dsOf(ra.id), dsOf(rb.id), d => d._key,
    d => ({ ds_type: d.ds_type, name: d.original_name }),
    d => ({ id: d.id, original_name: d.original_name, file_size: d.file_size, version: d.version, uploaded_at: d.uploaded_at }))
    .map(row => {
      if (row.change !== 'same') return row;
      // gleich benannt: Inhalt prüfen
      if (row.a.file_size !== row.b.file_size) return { ...row, change: 'changed', content: 'different' };
      const ha = _fileHash(get('SELECT id, filename, sha1 FROM datasets WHERE id=?', [row.a.id]) || {});
      const hb = _fileHash(get('SELECT id, filename, sha1 FROM datasets WHERE id=?', [row.b.id]) || {});
      if (ha && hb) return ha === hb ? { ...row, content: 'identical' } : { ...row, change: 'changed', content: 'different' };
      return { ...row, content: 'unknown' };
    });

  const changed = list => list.filter(r => r.change ? r.change !== 'same' : r.changed).length;
  res.json({
    item, a: head(ra), b: head(rb), meta, print_settings, bom, bom_std, datasets,
    summary: { meta: changed(meta), print_settings: changed(print_settings), bom: changed(bom),
      bom_std: changed(bom_std), datasets: changed(datasets) },
  });
});

// ECO: freigegebene Revision sperren und eine neue DFT-Revision mit ihrem
// Inhalt anlegen. Statuswechsel und Check-in eines geänderten freigegebenen
// Teils gehen denselben Weg.
function startEco(rev, reason) {
  run("UPDATE revisions SET status='ECO',eco_reason=?,updated_at=datetime('now') WHERE id=?", [reason || '', rev.id]);
  const lastRev = get('SELECT rev FROM revisions WHERE item_id=? ORDER BY rowid DESC LIMIT 1', [rev.item_id]);
  const newRev = nextRev(lastRev ? lastRev.rev : '0');
  const newRevId = runGetId('INSERT INTO revisions (item_id,rev,status,description) VALUES (?,?,?,?)',
    [rev.item_id, newRev, 'DFT', 'ECO: ' + (reason || '')]);
  // Wie „Neue Revision": Dateien, Druckparameter und Stückliste übernehmen
  const copied = copyRevisionContent(rev, newRevId, newRev);
  log('revision', rev.id, 'ECO', `Neue Revision rev${newRev} erstellt, ${copied.files} Datei(en), Druckparameter und BOM übernommen`);
  syncItemFromActiveRev(rev.item_id);
  return get('SELECT * FROM revisions WHERE id=?', [newRevId]);
}

// ── PRÜFUNG VOR DER FREIGABE ──────────────────────────────────
// Welche Punkte Pflicht sind, steht in settings.release_checks (kommagetrennt).
// Dazu kommen die als Pflicht markierten Eigenschaften der Klassifizierung.
// Dokumente brauchen keine CAD-Datei und kein Gewicht.
const RELEASE_CHECKS = {
  // Baugruppe: Positionen in der Stückliste zählen gleich wie eine Datei
  file:           { label: 'Datei',          ok: (item, rev) => !!get('SELECT 1 as y FROM datasets WHERE revision_id=? LIMIT 1', [rev.id])
    || (item.item_type === 'asm' && !!(get('SELECT 1 as y FROM bom WHERE parent_rev_id=? LIMIT 1', [rev.id])
      || get('SELECT 1 as y FROM bom_std_parts WHERE parent_rev_id=? LIMIT 1', [rev.id]))) },
  cad:            { label: 'CAD-Datei',      ok: (item, rev) => item.item_type === 'doc' || !!get("SELECT 1 as y FROM datasets WHERE revision_id=? AND ds_type='CAD' LIMIT 1", [rev.id]) },
  drawing:        { label: 'Zeichnung (PDF)', ok: (item, rev) => !!get("SELECT 1 as y FROM datasets WHERE revision_id=? AND ds_type='PDF' LIMIT 1", [rev.id]) },
  description:    { label: 'Beschreibung',   ok: (item, rev) => !!String(rev.item_description ?? item.description ?? '').trim() },
  classification: { label: 'Klassifizierung', ok: item => !!String(item.classification || '').trim() },
  // 0 g ist erlaubt: ein Teil, das nur in einer Baugruppe vorkommt — das
  // Gewicht steht dann bei der Baugruppe. Leer (null) heisst: fehlt noch.
  weight:         { label: 'Gewicht',        ok: (item, rev) => item.item_type !== 'prt' || rev.weight_g >= 0 && rev.weight_g != null },
};
// Virtuelle Baugruppe: es gibt nichts zu fertigen — keine Datei, Zeichnung, kein Gewicht
const PHANTOM_SKIPS = new Set(['file', 'cad', 'drawing', 'weight']);
function releaseMissing(item, rev) {
  const on = getSetting('release_checks', '').split(',').map(x => x.trim())
    .filter(k => RELEASE_CHECKS[k] && !(item.phantom && PHANTOM_SKIPS.has(k)));
  const attrs = parseAttrs(item.attributes);
  return [
    ...on.filter(k => !RELEASE_CHECKS[k].ok(item, rev))
      .map(k => k === 'file' && item.item_type === 'asm' ? 'Datei oder Stückliste' : RELEASE_CHECKS[k].label),
    ...classFields(item.classification).filter(f => f.required && !attrs[f.id]).map(f => f.label),
  ];
}

router.put('/api/revisions/:id/status', (req, res) => {
  const { status, description, eco_reason } = req.body;
  const rev = get('SELECT * FROM revisions WHERE id=?', [req.params.id]);
  if (!rev) return res.status(404).json({ error: 'Nicht gefunden' });

  // Admins sind vom Vier-Augen-Prinzip ausgenommen: sie geben auch selbst frei
  const review = reviewRequired() && req.plmUser?.role !== 'admin';
  const validTransitions = { DFT: review ? ['REV'] : ['REV', 'REL'], REV:['DFT','REL'], REL:['ECO','OBS'], ECO:['OBS'], OBS:[] };
  if (!validTransitions[rev.status]?.includes(status)) {
    return res.status(400).json({ error: rev.status === 'DFT' && status === 'REL'
      ? 'Vier-Augen-Prinzip: zuerst in Review setzen, freigeben muss dann eine zweite Person'
      : `Statuswechsel von ${rev.status} nach ${status} ist nicht möglich` });
  }
  if (review && status === 'REL') {
    const by = reviewSubmitter(rev.id);
    if (by?.user_id && by.user_id === req.plmUser?.id) {
      return res.status(403).json({ error: 'Vier-Augen-Prinzip: Du hast die Revision eingereicht — freigeben muss eine zweite Person' });
    }
  }

  if (status === 'REL') {
    // For assemblies: all BOM children must have at least one REL revision.
    // Im einfachen Workflow erreicht nie ein Teil den Status REL — die Pruefung
    // waere dort nicht erfuellbar und wird uebersprungen.
    const item = get('SELECT * FROM items WHERE id=?', [rev.item_id]);
    if (item && item.item_type === 'asm' && workflowMode() === 'full') {
      const bomChildren = all('SELECT b.child_item_id FROM bom b WHERE b.parent_rev_id=?', [rev.id]);
      const unreleasedNames = [];
      for (const b of bomChildren) {
        const relRev = get("SELECT id FROM revisions WHERE item_id=? AND status='REL' LIMIT 1", [b.child_item_id]);
        if (!relRev) {
          const childItem = get('SELECT item_number, name FROM items WHERE id=?', [b.child_item_id]);
          if (childItem) unreleasedNames.push(childItem.item_number + ' ' + childItem.name);
        }
      }
      if (unreleasedNames.length) {
        return res.status(400).json({ error: 'Nicht alle Unterteile sind freigegeben: ' + unreleasedNames.join(', ') });
      }
    }
    const missing = item ? releaseMissing(item, rev) : [];
    if (missing.length) return res.status(400).json({ error: 'Für die Freigabe fehlt: ' + missing.join(', '), missing });
    run("UPDATE revisions SET status=?,released_at=datetime('now'),released_by=?,description=COALESCE(?,description),updated_at=datetime('now') WHERE id=?",
      [status, userContext.getStore()?.name || null, description || null, rev.id]);
    // Die bisher gültige Revision — freigegeben oder im ECO — ist damit veraltet
    run("UPDATE revisions SET status='OBS',updated_at=datetime('now') WHERE item_id=? AND status IN ('REL','ECO') AND id!=?",
      [rev.item_id, rev.id]);
    // Virtuelle Baugruppe (z. B. «wo ist was verbaut»): Freigeben hält den Stand
    // fest — jede Position, die noch automatisch folgt, wird auf die heute
    // gültige Revision des Teils fixiert. Spätere Revisionen ändern die
    // Dokumentation dann nicht mehr still mit.
    if (item?.phantom) {
      const pins = [];
      for (const b of all('SELECT b.id, b.child_item_id, i.item_number FROM bom b JOIN items i ON i.id=b.child_item_id WHERE b.parent_rev_id=? AND b.child_rev_id IS NULL', [rev.id])) {
        const cur = getActiveRevision(b.child_item_id);
        if (!cur) continue;
        run('UPDATE bom SET child_rev_id=? WHERE id=?', [cur.id, b.id]);
        pins.push(`${b.item_number} rev${cur.rev}`);
      }
      if (pins.length) log('revision', rev.id, 'BOM: Revision', 'Bei Freigabe fixiert: ' + pins.join(', '));
      res.locals.pinned = pins.length;
    }
  } else if (status === 'ECO') {
    startEco(rev, eco_reason);
  } else {
    run("UPDATE revisions SET status=?,updated_at=datetime('now') WHERE id=?", [status, rev.id]);
  }

  log('revision', rev.id, 'Status → ' + status, description || eco_reason || '');
  syncItemFromActiveRev(rev.item_id);
  res.json({ ...get('SELECT * FROM revisions WHERE id=?', [rev.id]), pinned: res.locals.pinned || 0 });
});

// Neue Revision direkt anlegen — der Weg im einfachen Workflow, in dem es
// kein REL und damit auch kein ECO gibt, und nach einer Lieferung, die die
// Revision fixiert hat. Dateien, Druckparameter und Stückliste der bisherigen
// Revision werden übernommen, genau wie beim ECO.
router.post('/api/items/:id/revisions', (req, res) => {
  const item = get('SELECT * FROM items WHERE id=?', [req.params.id]);
  if (!item) return res.status(404).json({ error: 'Item nicht gefunden' });

  const last = getLatestRevision(item.id);
  if (last && (last.status === 'REL' || last.status === 'ECO')) {
    return res.status(400).json({
      error: 'Die aktuelle Revision ist freigegeben — bitte den ECO-Weg verwenden.' });
  }

  const newRev = nextRev(last ? last.rev : '0');
  const newRevId = runGetId('INSERT INTO revisions (item_id,rev,status,description) VALUES (?,?,?,?)',
    [item.id, newRev, 'DFT', req.body?.description || '']);

  if (last) copyRevisionContent(last, newRevId, newRev);
  syncItemFromActiveRev(item.id);

  log('item', item.id, 'Neue Revision', `rev${newRev} angelegt`);
  saveDb();
  res.json(get('SELECT * FROM revisions WHERE id=?', [newRevId]));
});

router.delete('/api/revisions/:id', (req, res) => {
  const rev = get('SELECT * FROM revisions WHERE id=?', [req.params.id]);
  if (!rev) return res.status(404).json({ error: 'Nicht gefunden' });
  if (rev.status !== 'DFT')
    return res.status(400).json({ error: 'Nur DFT-Revisionen können gelöscht werden.' });
  if (rejectIfDelivered(res, rev.id)) return;
  const others = all('SELECT id FROM revisions WHERE item_id=? AND id!=?', [rev.item_id, rev.id]);
  if (!others.length)
    return res.status(400).json({ error: 'Letzte Revision kann nicht gelöscht werden — lösche das Item.' });
  const datasets = all('SELECT filename FROM datasets WHERE revision_id=?', [rev.id]);
  for (const ds of datasets) {
    trashFile(ds.filename);
  }
  run('DELETE FROM datasets WHERE revision_id=?', [rev.id]);
  run('DELETE FROM print_settings WHERE revision_id=?', [rev.id]);
  run('DELETE FROM bom WHERE parent_rev_id=?', [rev.id]);
  run('DELETE FROM bom_std_parts WHERE parent_rev_id=?', [rev.id]);
  // Positionen, die auf genau diese Revision fixiert waren, fallen auf
  // automatisch zurueck — sonst zeigte die Fixierung ins Leere. Gilt auch für
  // Produktionspositionen, die vor der Lieferung von Hand fixiert wurden.
  const pinned = all('SELECT id FROM bom WHERE child_rev_id=?', [rev.id]);
  if (pinned.length) {
    run('UPDATE bom SET child_rev_id=NULL WHERE child_rev_id=?', [rev.id]);
    log('revision', rev.id, 'BOM: Revision', `${pinned.length} fixierte Position(en) auf automatisch zurückgesetzt`);
  }
  run('UPDATE delivery_items SET revision_id=NULL, rev_fixed=NULL WHERE revision_id=?', [rev.id]);
  run('DELETE FROM revisions WHERE id=?', [rev.id]);
  log('revision', rev.id, 'Gelöscht', `Entwurf rev${rev.rev} von ${get('SELECT item_number FROM items WHERE id=?', [rev.item_id])?.item_number || 'Item #' + rev.item_id}`);
  // If the previous revision is ECO, revert it back to REL
  const ecoRev = get("SELECT id FROM revisions WHERE item_id=? AND status='ECO' ORDER BY CAST(rev AS INTEGER) DESC LIMIT 1", [rev.item_id]);
  if (ecoRev) {
    run("UPDATE revisions SET status='REL', updated_at=datetime('now') WHERE id=?", [ecoRev.id]);
    log('revision', ecoRev.id, 'Status → REL', 'ECO zurückgesetzt nach Löschen der DFT-Revision');
  }
  syncItemFromActiveRev(rev.item_id);
  res.json({ ok: true });
});

router.put('/api/revisions/:id/print-settings', (req, res) => {
  const { material, color, layer_height, infill, infill_pattern, supports, nozzle, print_temp, bed_temp, printer, notes,
    printer_cost_hr, filament_price_kg, filament_weight_total, part_weight, print_duration, raw_material_id } = req.body;
  const rev = get('SELECT * FROM revisions WHERE id=?', [req.params.id]);
  if (!rev) return res.status(404).json({ error: 'Nicht gefunden' });
  if (rejectIfLocked(res, rev.id)) return;
  const psBefore = get('SELECT * FROM print_settings WHERE revision_id=?', [rev.id]);
  run(`INSERT INTO print_settings (revision_id,material,color,layer_height,infill,infill_pattern,supports,nozzle,print_temp,bed_temp,printer,notes,printer_cost_hr,filament_price_kg,filament_weight_total,part_weight,print_duration,raw_material_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(revision_id) DO UPDATE SET
    material=excluded.material, color=excluded.color, layer_height=excluded.layer_height,
    infill=excluded.infill, infill_pattern=excluded.infill_pattern, supports=excluded.supports, nozzle=excluded.nozzle,
    print_temp=excluded.print_temp, bed_temp=excluded.bed_temp, printer=excluded.printer, notes=excluded.notes,
    printer_cost_hr=excluded.printer_cost_hr, filament_price_kg=excluded.filament_price_kg,
    filament_weight_total=excluded.filament_weight_total, part_weight=excluded.part_weight,
    print_duration=excluded.print_duration, raw_material_id=excluded.raw_material_id`,
    // Fehlende Felder als NULL binden — sql.js lehnt undefined ab, und ein
    // Teil-Payload soll die Position nicht in einen Fehler laufen lassen.
    [rev.id, material ?? null, color ?? null, layer_height ?? null, infill ?? null, infill_pattern ?? null, supports ?? null,
     nozzle ?? null, print_temp ?? null, bed_temp ?? null, printer ?? null, notes ?? null,
     printer_cost_hr||null, filament_price_kg||null, filament_weight_total||null, part_weight||null, print_duration||null,
     raw_material_id||null]);
  const psAfter = get('SELECT * FROM print_settings WHERE revision_id=?', [rev.id]);
  logChanges('revision', rev.id, psBefore || {}, psAfter, PRINT_HIST, 'Druckparameter geändert');   // rev steht als Chip davor
  res.json(psAfter);
});
