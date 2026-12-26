// Teile (Items): anlegen, ändern, kopieren, Varianten, Verwendung, löschen.

const express = require('express');
const router = express.Router();

module.exports = { router };

const { saveDb, run, tx, get, all, runGetId, getSetting } = require('./datenbank');
const { HINT_LABEL } = require('./schema');
const { trashFile } = require('./dateien');
const {
  calcDevHours, keepTimeOfItem, calcDevCost, calcItemCost, getEffectiveWeight, revEffectiveWeight,
  bomWeight
} = require('./kosten');
const { itemSep, segAsm, segPrt, segDoc, firstRevLabel, nextItemSeq, nextPrtNumber } = require('./nummern');
const { canonicalClass, classFields, parseAttrs, cleanAttrs } = require('./klassifizierung');
const {
  getLatestRevision, getActiveRevision, syncItemFromActiveRev, deliveriesOfRevision,
  rejectIfLocked, copyRevisionContent, deleteRevisionContent
} = require('./revisionsstand');
const { log, histDiff, logChanges, ITEM_HIST } = require('./historie');
const { workflowMode, reviewSubmitter, releaseMissing } = require('./revisionen');
const { assignShortCode } = require('./kurzcode');
const { _datasetDims, thumbIdSql } = require('./vorschau');

// Alle Teile über alle Projekte (Ansicht „Teile“): mit Projekt, Kurzcode und
// der neusten Revision samt Status. Angelegt wird weiterhin im Projekt —
// die Nummer hängt an ihm.
router.get('/api/items', (req, res) => {
  res.json(all(`SELECT i.id, i.item_type, i.item_number, i.name, i.short_code, i.phantom, i.classification, i.created_at,
      p.id AS project_id, p.number AS project_number, p.name AS project_name,
      r.id AS rev_id, r.rev, r.status, ${thumbIdSql('i.id')} AS thumb_id
    FROM items i JOIN projects p ON p.id=i.project_id
    LEFT JOIN revisions r ON r.id=(SELECT id FROM revisions WHERE item_id=i.id ORDER BY rowid DESC LIMIT 1)
    ORDER BY i.item_number COLLATE NOCASE`));
});

router.get('/api/items/:id', (req, res) => {
  const item = get('SELECT * FROM items WHERE id=?', [req.params.id]);
  if (!item) return res.status(404).json({ error: 'Nicht gefunden' });
  item.project = get('SELECT * FROM projects WHERE id=?', [item.project_id]);
  item.revisions = all('SELECT * FROM revisions WHERE item_id=? ORDER BY rowid DESC', [item.id]);
  item.revisions.forEach(rev => {
    rev.datasets = all('SELECT * FROM datasets WHERE revision_id=? ORDER BY ds_type, uploaded_at', [rev.id]);
    rev.datasets.forEach(d => { d.dims = _datasetDims(d); });
    // Rohmaterial mit Namen — das PDF-Datenblatt zeigt sonst nur die ID
    rev.print_settings = get(`SELECT ps.*, rm.name AS raw_material_name FROM print_settings ps
      LEFT JOIN raw_materials rm ON rm.id=ps.raw_material_id WHERE ps.revision_id=?`, [rev.id]) || null;
    // Letzte Kalkulation des Verkaufspreises (Preisdialog) — fürs Datenblatt
    rev.price_calc = get(`SELECT c.created_at, c.per_piece, c.suggested_price, c.price, c.quantity, u.name AS user_name
      FROM revision_price_calcs c LEFT JOIN users u ON u.id=c.user_id WHERE c.revision_id=? ORDER BY c.id DESC LIMIT 1`, [rev.id]) || null;
    // Gelieferte Revisionen sind fixiert (siehe revisionsstand.js)
    rev.delivered = deliveriesOfRevision(rev.id);
    if (item.item_type === 'asm') {
      rev.bom = all(`SELECT b.*, i.item_number, i.name, i.item_type, i.phantom, i.default_price, ${thumbIdSql('i.id')} AS thumb_id
        FROM bom b JOIN items i ON b.child_item_id=i.id WHERE b.parent_rev_id=? ORDER BY b.position`, [rev.id]);
      rev.bom.forEach(b => {
        b.child_active_rev = getActiveRevision(b.child_item_id);
        // child_rev_id ist normalerweise NULL: dann folgt die Position automatisch
        // der aktiven Revision. Ist sie gesetzt, bleibt die Position auf diesem Stand.
        b.child_pinned_rev = b.child_rev_id
          ? get('SELECT * FROM revisions WHERE id=?', [b.child_rev_id]) : null;
        b.child_effective_rev = b.child_pinned_rev || b.child_active_rev;
        b.rev_outdated = !!(b.child_pinned_rev && b.child_active_rev
          && b.child_pinned_rev.id !== b.child_active_rev.id);
        b.dev_hours = calcDevHours(b.child_item_id);
        b.dev_cost = calcDevCost(b.child_item_id).cost;
        // Gewicht und Preis der Revision, die in der Position steckt
        b.weight_g = b.child_pinned_rev
          ? revEffectiveWeight(b.child_pinned_rev, new Set([item.id]))
          : getEffectiveWeight(b.child_item_id, new Set([item.id]));
        if (b.child_effective_rev) b.default_price = b.child_effective_rev.default_price ?? null;
      });
      rev.bom_std = all('SELECT bs.*, sp.designation, sp.name as sp_name, sp.material, sp.size, sp.unit_price, sp.weight_g, sp.standard, sp.std_number FROM bom_std_parts bs JOIN standard_parts sp ON bs.std_part_id=sp.id WHERE bs.parent_rev_id=? ORDER BY bs.position', [rev.id]);
      rev.bom_weight = bomWeight(rev.id, new Set([item.id]));
    }
    rev.effective_weight_g = revEffectiveWeight(rev);
  });
  // Auch was an den Revisionen geschah: Statuswechsel mit Kommentar, Dateien, Stückliste
  item.changelog = all(`SELECT c.*, r.rev FROM changelog c
    LEFT JOIN revisions r ON c.entity_type='revision' AND r.id=c.entity_id
    WHERE (c.entity_type='item' AND c.entity_id=?) OR (c.entity_type='revision' AND r.item_id=?)
    ORDER BY c.created_at DESC, c.id DESC`, [item.id, item.id]);
  // Was für die Freigabe noch fehlt — als Hinweis, bevor jemand freigeben will
  if (workflowMode() === 'full') item.revisions.forEach(rev => {
    if (['DFT', 'REV'].includes(rev.status)) rev.release_missing = releaseMissing(item, rev);
    if (rev.status === 'REV') {
      const by = reviewSubmitter(rev.id);
      rev.submitted_by = by ? { id: by.user_id, name: by.user_name } : null;
    }
  });
  item.attributes = parseAttrs(item.attributes);
  item.thumb_id = get(`SELECT ${thumbIdSql('?')} AS t`, [item.id])?.t ?? null;
  item.children = all('SELECT * FROM items WHERE parent_id=?', [item.id]);
  item.effective_weight_g = getEffectiveWeight(item.id);
  item.variants = item.variant_group_id
    ? all('SELECT id,item_number,name,item_type FROM items WHERE variant_group_id=? AND id!=? ORDER BY item_number', [item.variant_group_id, item.id])
    : [];
  item.delivered = item.revisions.some(r => r.delivered.length);
  // Fuer das Datenblatt: Entwicklungszeit (BOM-Rollup) und verknuepfter Lagerbestand
  item.dev_hours = calcDevHours(item.id);
  { const dc = calcDevCost(item.id); item.dev_cost = dc.cost; item.dev_hours_unpriced = dc.unpriced_hours; }
  item.inventory = all(`SELECT id, name, sku, unit, stock_qty, min_qty, price_per_unit, notes
    FROM inventory_items WHERE item_id=? ORDER BY name`, [item.id]);
  // Offene Änderungsanträge, die dieses Teil betreffen
  item.ecrs = all(`SELECT e.id, e.number, e.title, e.status FROM ecr_items ei JOIN ecrs e ON e.id=ei.ecr_id
    WHERE ei.item_id=? AND e.status IN ('OPEN','APPROVED','IN_WORK') ORDER BY e.id DESC`, [item.id]);
  res.json(item);
});

router.post('/api/projects/:projectId/items', (req, res) => {
  const { name, description, item_type, parent_id, source_url, default_price } = req.body;
  if (!name || !item_type) return res.status(400).json({ error: 'Name und Typ fehlen' });
  const project = get('SELECT * FROM projects WHERE id=?', [req.params.projectId]);
  if (!project) return res.status(404).json({ error: 'Projekt nicht gefunden' });

  let item_number;
  if (item_type === 'asm') {
    item_number = project.number + itemSep() + segAsm() + itemSep() + nextItemSeq(project.id, 'asm');
  } else if (item_type === 'doc') {
    item_number = project.number + itemSep() + segDoc() + itemSep() + nextItemSeq(project.id, 'doc');
  } else {
    if (parent_id) {
      const parent = get('SELECT * FROM items WHERE id=?', [parent_id]);
      const asmMatch = parent ? parent.item_number.match(/-asm-(\d+)/) : null;
      const asmNum = asmMatch ? asmMatch[1] : null;
      item_number = asmNum
        ? project.number + itemSep() + segAsm() + itemSep() + asmNum + itemSep() + segPrt() + itemSep() + nextPrtNumber(project.id, asmNum)
        : project.number + itemSep() + segPrt() + itemSep() + nextPrtNumber(project.id, null);
    } else {
      item_number = project.number + itemSep() + segPrt() + itemSep() + nextPrtNumber(project.id, null);
    }
  }

  // Klassifizierung ableiten statt abfragen: mit Quelle/Link ist es in aller
  // Regel ein Kaufteil, ohne ein Eigenteil. Leere Einstellung = keine Zuordnung.
  const derivedClass = canonicalClass(req.body.classification
    || getSetting(source_url ? 'default_class_bought' : 'default_class_own', ''));

  const phantom = item_type === 'asm' && !!req.body.phantom ? 1 : 0;
  const itemId = runGetId('INSERT INTO items (project_id,parent_id,item_type,item_number,name,description,source_url,default_price,classification,attributes,phantom) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    [project.id, parent_id || null, item_type, item_number, name, description || '', source_url || null, default_price != null ? parseFloat(default_price) : null, derivedClass,
     cleanAttrs(req.body.attributes, classFields(derivedClass)), phantom]);
  assignShortCode(itemId);
  run('INSERT INTO revisions (item_id,rev,status,description,default_price,item_description) VALUES (?,?,?,?,?,?)',
    [itemId, firstRevLabel(), 'DFT', 'Erste Revision', default_price != null ? parseFloat(default_price) : null, description || '']);
  log('item', itemId, 'Erstellt', item_type + ' ' + item_number + ' rev' + firstRevLabel() + (phantom ? ' · virtuell' : ''));
  res.json(get('SELECT * FROM items WHERE id=?', [itemId]));
});

router.put('/api/items/:id', (req, res) => {
  const { name, description, source_url, classification, notes } = req.body;
  const has = k => Object.prototype.hasOwnProperty.call(req.body, k);
  // notes nur schreiben, wenn das Feld im Request vorkommt — sonst wuerden
  // Aufrufe ohne notes (z.B. Preis-Inline-Edit) die Notizen leeren.
  const keepNotes = !has('notes');
  const before = get('SELECT * FROM items WHERE id=?', [req.params.id]);
  if (!before) return res.status(404).json({ error: 'Nicht gefunden' });
  // Gewicht und Verkaufspreis gehören zur Revision: revision_id oder die aktive.
  // Nur mitgeschickte Felder werden geschrieben.
  const rev = req.body.revision_id
    ? get('SELECT * FROM revisions WHERE id=? AND item_id=?', [req.body.revision_id, before.id])
    : getActiveRevision(before.id);
  if (req.body.revision_id && !rev) return res.status(400).json({ error: 'Revision gehört nicht zu diesem Item' });
  const num = v => (v == null || v === '' || isNaN(parseFloat(v))) ? null : parseFloat(v);
  // Das Gewicht ändert sich nur in der offenen Revision: der neusten, solange
  // sie nicht gesperrt (Review, freigegeben, veraltet) oder geliefert ist.
  // Ältere Revisionen behalten ihr Gewicht.
  if (rev && has('weight_g') && num(req.body.weight_g) !== (rev.weight_g ?? null)) {
    const latest = getLatestRevision(before.id);
    if (latest && latest.id !== rev.id) {
      return res.status(409).json({ error: `Das Gewicht lässt sich nur in der aktuellen Revision rev${latest.rev} ändern.` });
    }
    if (rejectIfLocked(res, rev.id)) return;
  }
  const revBefore = rev ? { ...rev } : null;
  if (rev && has('weight_g')) run('UPDATE revisions SET weight_g=? WHERE id=?', [num(req.body.weight_g), rev.id]);
  if (rev && has('default_price')) run('UPDATE revisions SET default_price=? WHERE id=?', [num(req.body.default_price), rev.id]);
  // Beschreibung gehört zur Revision und ist in jeder änderbar — auch freigegeben,
  // sie ist ein Text, kein Teil der Konstruktion. rev_description schreibt die
  // gewählte Revision; ein geändertes description (ältere Aufrufer) ebenso.
  // Unverändert mitgeschickt (Notizen, Preis …) lässt sie alle Revisionen, wie sie sind.
  const revDesc = has('rev_description') ? String(req.body.rev_description ?? '')
    : has('description') && (description ?? '') !== (before.description ?? '') ? String(description ?? '') : null;
  if (rev && revDesc !== null) run('UPDATE revisions SET item_description=? WHERE id=?', [revDesc, rev.id]);
  const revAfter = rev ? get('SELECT * FROM revisions WHERE id=?', [rev.id]) : null;
  run(`UPDATE items SET name=?,description=?,source_url=?,classification=?,
       notes=CASE WHEN ? THEN notes ELSE ? END WHERE id=?`,
    // Mit Revision kommt die Beschreibung aus der aktiven (syncItemFromActiveRev)
    [name, rev ? before.description : description, source_url||null, canonicalClass(classification),
     keepNotes ? 1 : 0, notes || null, req.params.id]);
  syncItemFromActiveRev(before.id);
  const revAfterDesc = rev ? get('SELECT item_description FROM revisions WHERE id=?', [rev.id]).item_description : null;
  // Eigenschaften: mitgeschickt → übernehmen; sonst nur auf die Felder der
  // (evtl. neuen) Klassifizierung kürzen, damit keine verwaisten Werte bleiben
  const fields = classFields(classification);
  const attrs = cleanAttrs(Object.prototype.hasOwnProperty.call(req.body, 'attributes') ? req.body.attributes : parseAttrs(before?.attributes), fields);
  run('UPDATE items SET attributes=? WHERE id=?', [attrs, req.params.id]);
  // Hinweise genauso: nur die schreiben, die mitgeschickt werden
  for (const k of Object.keys(HINT_LABEL)) {
    if (Object.prototype.hasOwnProperty.call(req.body, k)) {
      run(`UPDATE items SET ${k}=? WHERE id=?`, [String(req.body[k] || '').trim() || null, req.params.id]);
    }
  }
  const after = get('SELECT * FROM items WHERE id=?', [req.params.id]);
  // Der Verkaufspreis ist kaufmännisch und braucht keine neue Revision —
  // nachvollziehbar bleibt er über einen eigenen Eintrag mit alt → neu und Grund.
  const priceChanged = !!rev && revBefore.default_price !== revAfter.default_price;
  if (priceChanged) {
    const chf = v => v == null ? '—' : v.toFixed(2);
    const reason = String(req.body.price_reason || '').trim();
    log('item', req.params.id, 'Preis geändert',
      `rev${rev.rev}: VP ${chf(revBefore.default_price)} → ${chf(revAfter.default_price)} CHF` + (reason ? ' · ' + reason : ''));
  }
  const weightChanged = !!rev && revBefore.weight_g !== revAfter.weight_g;
  if (weightChanged) {
    const g = v => v == null ? '—' : v + ' g';
    log('item', req.params.id, 'Gewicht geändert', `rev${rev.rev}: ${g(revBefore.weight_g)} → ${g(revAfter.weight_g)}`);
  }
  // Hinweise sind oft sicherheitsrelevant — darum mit vollem Wortlaut im Protokoll
  const hintsChanged = before ? Object.keys(HINT_LABEL).filter(k => before[k] !== after[k]) : [];
  for (const k of hintsChanged) {
    log('item', req.params.id, `${HINT_LABEL[k]} ${after[k] ? 'gesetzt' : 'entfernt'}`, after[k] || before[k]);
  }
  // Eigenschaften mit alt → neu, Namen der Felder aus beiden Klassifizierungen
  const oldA = parseAttrs(before?.attributes), newA = parseAttrs(after.attributes);
  const labels = Object.fromEntries([...classFields(before?.classification), ...fields].map(f => [f.id, f.label]));
  const attrDiff = [...new Set([...Object.keys(oldA), ...Object.keys(newA)])].filter(k => oldA[k] !== newA[k] && labels[k])
    .map(k => `${labels[k]}: ${oldA[k] || '—'} → ${newA[k] || '—'}`);
  if (attrDiff.length) log('item', req.params.id, 'Eigenschaften geändert', attrDiff.join(' · '));
  const descChanged = !!rev && revDesc !== null && (revBefore.item_description ?? before.description ?? '') !== (revAfterDesc ?? '');
  const descDiff = descChanged ? histDiff({ d: revBefore.item_description ?? before.description }, { d: revAfterDesc }, [['d', '']]) : '';
  if (descDiff) log('item', req.params.id, 'Beschreibung geändert', `rev${rev.rev}: ${descDiff.replace(/^: /, '')}`);
  // Übrige Felder: nur was sich geändert hat, mit alt → neu
  logChanges('item', before.id, before, after, rev ? ITEM_HIST : [...ITEM_HIST, ['description', 'Beschreibung']]);
  res.json(after);
});

// Teil oder Baugruppe kopieren: neues Item mit neuer Nummer (gleiche Art,
// Projekt wählbar), rev1 im Entwurf mit dem Inhalt der gewählten Revision —
// Gewicht, Preis, Beschreibung, Druckparameter, Stückliste, auf Wunsch die
// Dateien. Dazu Klassifizierung, Eigenschaften, Hinweise und Notizen. Mit
// as_variant gleich als Variante verknüpft. Kurzcode: ein neuer.
//   body: { name, project_id?, rev_id?, with_files?, as_variant? }
function _linkVariant(aId, bId) {
  const a = get('SELECT id,variant_group_id FROM items WHERE id=?', [aId]);
  const b = get('SELECT id,variant_group_id FROM items WHERE id=?', [bId]);
  const groupId = a.variant_group_id || b.variant_group_id || get('SELECT COALESCE(MAX(variant_group_id),0)+1 as next FROM items').next;
  if (a.variant_group_id && b.variant_group_id && a.variant_group_id !== b.variant_group_id)
    run('UPDATE items SET variant_group_id=? WHERE variant_group_id=?', [groupId, b.variant_group_id]);
  run('UPDATE items SET variant_group_id=? WHERE id IN (?,?)', [groupId, a.id, b.id]);
}
router.post('/api/items/:id/copy', (req, res) => {
  const src = get('SELECT * FROM items WHERE id=?', [req.params.id]);
  if (!src) return res.status(404).json({ error: 'Nicht gefunden' });
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Name fehlt' });
  const project = get('SELECT * FROM projects WHERE id=?', [req.body?.project_id || src.project_id]);
  if (!project) return res.status(404).json({ error: 'Projekt nicht gefunden' });
  const rev = (req.body?.rev_id && get('SELECT * FROM revisions WHERE id=? AND item_id=?', [req.body.rev_id, src.id]))
    || getActiveRevision(src.id) || getLatestRevision(src.id);
  if (!rev) return res.status(400).json({ error: 'Keine Revision zum Kopieren' });
  // Nummer wie beim Anlegen; ein Teil einer Baugruppe bleibt im selben Projekt unter ihr
  const sameProject = project.id === src.project_id;
  const parentId = sameProject ? src.parent_id : null;
  let item_number;
  if (src.item_type === 'asm') item_number = project.number + itemSep() + segAsm() + itemSep() + nextItemSeq(project.id, 'asm');
  else if (src.item_type === 'doc') item_number = project.number + itemSep() + segDoc() + itemSep() + nextItemSeq(project.id, 'doc');
  else {
    const parent = parentId ? get('SELECT item_number FROM items WHERE id=?', [parentId]) : null;
    const asmNum = parent?.item_number.match(/-asm-(\d+)/)?.[1] || null;
    item_number = asmNum
      ? project.number + itemSep() + segAsm() + itemSep() + asmNum + itemSep() + segPrt() + itemSep() + nextPrtNumber(project.id, asmNum)
      : project.number + itemSep() + segPrt() + itemSep() + nextPrtNumber(project.id, null);
  }
  let newId, files = 0;
  tx(() => {
    newId = runGetId(`INSERT INTO items (project_id,parent_id,item_type,item_number,name,description,source_url,default_price,classification,attributes,phantom,weight_g,notes,${Object.keys(HINT_LABEL).join(',')})
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,${Object.keys(HINT_LABEL).map(() => '?').join(',')})`,
      [project.id, parentId, src.item_type, item_number, name, src.description || '', src.source_url || null, src.default_price ?? null,
       src.classification || null, src.attributes || null, src.phantom || 0, src.weight_g ?? null, src.notes || null,
       ...Object.keys(HINT_LABEL).map(k => src[k] || null)]);
    assignShortCode(newId);
    const label = firstRevLabel();
    const revId = runGetId('INSERT INTO revisions (item_id,rev,status,description) VALUES (?,?,?,?)',
      [newId, label, 'DFT', `Kopie von ${src.item_number} rev${rev.rev}`]);
    files = copyRevisionContent(rev, revId, label, { files: !!req.body?.with_files, rename: [src.item_number, item_number] }).files;
    if (req.body?.as_variant) _linkVariant(src.id, newId);
    syncItemFromActiveRev(newId);
    log('item', newId, 'Erstellt', `${src.item_type} ${item_number} rev${label} · Kopie von ${src.item_number} rev${rev.rev}`
      + (req.body?.as_variant ? ' · als Variante' : '') + (files ? ` · ${files} Datei(en)` : ''));
    if (req.body?.as_variant) log('item', src.id, 'Variante verknüpft', item_number);
  });
  res.json({ ...get('SELECT * FROM items WHERE id=?', [newId]), files });
});

router.post('/api/items/:id/link-variant', (req, res) => {
  const { other_item_id } = req.body;
  const a = get('SELECT id,variant_group_id FROM items WHERE id=?', [req.params.id]);
  const b = get('SELECT id,variant_group_id FROM items WHERE id=?', [other_item_id]);
  if (!a || !b || a.id === b.id) return res.status(400).json({ error: 'Ungültige Items' });

  let groupId;
  if (a.variant_group_id && b.variant_group_id) {
    // merge: move all of b's group into a's group
    groupId = a.variant_group_id;
    run('UPDATE items SET variant_group_id=? WHERE variant_group_id=?', [groupId, b.variant_group_id]);
  } else if (a.variant_group_id) {
    groupId = a.variant_group_id;
    run('UPDATE items SET variant_group_id=? WHERE id=?', [groupId, b.id]);
  } else if (b.variant_group_id) {
    groupId = b.variant_group_id;
    run('UPDATE items SET variant_group_id=? WHERE id=?', [groupId, a.id]);
  } else {
    const maxRow = get('SELECT COALESCE(MAX(variant_group_id),0)+1 as next FROM items');
    groupId = maxRow.next;
    run('UPDATE items SET variant_group_id=? WHERE id IN (?,?)', [groupId, a.id, b.id]);
  }
  const bNum = get('SELECT item_number FROM items WHERE id=?', [b.id])?.item_number || '#' + b.id;
  log('item', a.id, 'Variante verknüpft', 'mit ' + bNum);
  log('item', b.id, 'Variante verknüpft', 'mit ' + (get('SELECT item_number FROM items WHERE id=?', [a.id])?.item_number || '#' + a.id));
  res.json({ ok: true, group_id: groupId });
});

router.delete('/api/items/:id/variant-group', (req, res) => {
  const item = get('SELECT id,variant_group_id FROM items WHERE id=?', [req.params.id]);
  if (!item || !item.variant_group_id) return res.status(400).json({ error: 'Item ist in keiner Variantengruppe' });
  run('UPDATE items SET variant_group_id=NULL WHERE id=?', [item.id]);
  const rest = all('SELECT item_number FROM items WHERE variant_group_id=? ORDER BY item_number', [item.variant_group_id]).map(r => r.item_number);
  log('item', item.id, 'Variante entfernt', rest.length ? 'nicht mehr verknüpft mit ' + rest.join(', ') : 'aus der Variantengruppe');
  res.json({ ok: true });
});

router.get('/api/items/:id/where-used', (req, res) => {
  const rows = all(`
    SELECT i.id, i.item_number, i.name, i.item_type, i.classification,
      r.id as rev_id, r.rev, r.status,
      p.id as project_id, p.number as project_number, p.name as project_name,
      b.quantity, b.unit, b.child_rev_id
    FROM bom b
    JOIN revisions r ON b.parent_rev_id = r.id
    JOIN items i ON r.item_id = i.id
    JOIN projects p ON i.project_id = p.id
    WHERE b.child_item_id = ?
    ORDER BY p.number, i.item_number, CAST(r.rev AS INTEGER)`, [req.params.id]);
  // Auf welchen Stand ist diese Verwendung fixiert? NULL = folgt automatisch.
  const active = getActiveRevision(req.params.id);
  rows.forEach(r => {
    r.pinned_rev = r.child_rev_id ? get('SELECT id, rev, status FROM revisions WHERE id=?', [r.child_rev_id]) : null;
    r.rev_outdated = !!(r.pinned_rev && active && r.pinned_rev.id !== active.id);
  });
  res.json(rows);
});

// Abhaengigkeitsgraph fuer die Mindmap-Ansicht.
// Nach oben: wer verwendet dieses Item (Where-Used, rekursiv).
// Nach unten: was verwendet dieses Item (BOM, rekursiv), inklusive Normteile.
// Beruecksichtigt nur die jeweils neueste Revision — Verwendungen, die nur in
// aelteren Revisionen stehen, werden gezaehlt und als historic_up gemeldet.
router.get('/api/items/:id/graph', (req, res) => {
  const rootId = parseInt(req.params.id);
  const root = get('SELECT * FROM items WHERE id=?', [rootId]);
  if (!root) return res.status(404).json({ error: 'Nicht gefunden' });

  const MAX_DEPTH = 6;
  const MAX_NODES = 400;
  const up   = Math.min(parseInt(req.query.up)   || 3, MAX_DEPTH);
  const down = Math.min(parseInt(req.query.down) || 3, MAX_DEPTH);

  const latestRevId = id => get('SELECT id FROM revisions WHERE item_id=? ORDER BY rowid DESC LIMIT 1', [id])?.id || null;

  const nodes = new Map();   // key -> node
  const edges = [];          // { from, to, quantity, unit }
  const edgeSeen = new Set();
  let truncatedUp = false, truncatedDown = false;

  function addItemNode(row, level) {
    const key = 'i' + row.id;
    const existing = nodes.get(key);
    if (existing) {
      // Naeher am Zentrum gewinnt, damit die Ebene stabil bleibt
      if (Math.abs(level) < Math.abs(existing.level)) existing.level = level;
      return existing;
    }
    const rev = get('SELECT rev, status FROM revisions WHERE item_id=? ORDER BY rowid DESC LIMIT 1', [row.id]);
    const proj = row.project_id ? get('SELECT number FROM projects WHERE id=?', [row.project_id]) : null;
    const node = {
      key, kind: 'item', id: row.id, level,
      item_number: row.item_number, name: row.name, item_type: row.item_type,
      classification: row.classification || null,
      rev: rev?.rev || null, status: rev?.status || null,
      project_number: proj?.number || null,
      is_root: row.id === rootId,
    };
    nodes.set(key, node);
    return node;
  }

  function addEdge(fromKey, toKey, quantity, unit, pinnedRev) {
    const sig = fromKey + '>' + toKey;
    if (edgeSeen.has(sig)) return;
    edgeSeen.add(sig);
    edges.push({ from: fromKey, to: toKey, quantity: quantity ?? null,
      unit: unit || null, pinned_rev: pinnedRev || null });
  }

  addItemNode(root, 0);

  // ── nach unten: BOM ──
  // useRevId: ist die Position auf eine Revision fixiert, wird deren
  // Unterstueckliste aufgeklappt statt der aktuellsten.
  (function walkDown(itemId, fromKey, depth, path, useRevId) {
    if (depth > down) { truncatedDown = true; return; }
    if (nodes.size >= MAX_NODES) { truncatedDown = true; return; }
    const revId = useRevId || latestRevId(itemId);
    if (!revId) return;

    const kids = all(`SELECT b.quantity, b.unit, b.child_rev_id, i.*
      FROM bom b JOIN items i ON i.id=b.child_item_id
      WHERE b.parent_rev_id=? ORDER BY b.position`, [revId]);
    for (const k of kids) {
      if (path.includes(k.id)) continue;            // Zyklus
      const node = addItemNode(k, depth);
      const pin = k.child_rev_id
        ? get('SELECT rev FROM revisions WHERE id=?', [k.child_rev_id]) : null;
      addEdge(fromKey, node.key, k.quantity, k.unit, pin?.rev || null);
      walkDown(k.id, node.key, depth + 1, path.concat(k.id), k.child_rev_id || null);
    }

    // Normteile sind Blaetter, keine Items
    const std = all(`SELECT bs.quantity, bs.unit, sp.id, sp.designation, sp.name as sp_name, sp.std_number
      FROM bom_std_parts bs JOIN standard_parts sp ON bs.std_part_id=sp.id
      WHERE bs.parent_rev_id=? ORDER BY bs.position`, [revId]);
    for (const sp of std) {
      const key = 's' + sp.id + '@' + itemId;
      if (!nodes.has(key)) {
        nodes.set(key, {
          key, kind: 'std', id: sp.id, level: depth,
          item_number: sp.std_number || sp.designation || '—',
          name: sp.sp_name || sp.designation || 'Normteil',
          item_type: 'std', classification: 'Normteil',
          rev: null, status: null, project_number: null, is_root: false,
        });
      }
      addEdge(fromKey, key, sp.quantity, sp.unit, null);
    }
  })(rootId, 'i' + rootId, 1, [rootId], null);

  // ── nach oben: Where-Used ──
  let historicUp = 0;
  (function walkUp(itemId, toKey, depth, path) {
    if (depth > up) { truncatedUp = true; return; }
    if (nodes.size >= MAX_NODES) { truncatedUp = true; return; }

    const parents = all(`SELECT r.id as rev_id, r.item_id, b.quantity, b.unit, b.child_rev_id
      FROM bom b JOIN revisions r ON b.parent_rev_id=r.id
      WHERE b.child_item_id=?`, [itemId]);

    for (const pr of parents) {
      if (pr.rev_id !== latestRevId(pr.item_id)) { historicUp++; continue; }
      if (path.includes(pr.item_id)) continue;      // Zyklus
      const prow = get('SELECT * FROM items WHERE id=?', [pr.item_id]);
      if (!prow) continue;
      const node = addItemNode(prow, -depth);
      const pin = pr.child_rev_id
        ? get('SELECT rev FROM revisions WHERE id=?', [pr.child_rev_id]) : null;
      addEdge(node.key, toKey, pr.quantity, pr.unit, pin?.rev || null);
      walkUp(pr.item_id, node.key, depth + 1, path.concat(pr.item_id));
    }
  })(rootId, 'i' + rootId, 1, [rootId]);

  // ── daneben: Varianten (verknüpfte Ausführungen) des Items in der Mitte.
  // Schon im Graph (z. B. in der Stückliste) bleibt ein Teil, wo es ist, und
  // bekommt nur die Variantenkante.
  let variants = 0;
  if (root.variant_group_id) {
    for (const v of all('SELECT * FROM items WHERE variant_group_id=? AND id<>? ORDER BY item_number', [root.variant_group_id, rootId])) {
      if (!nodes.has('i' + v.id) && nodes.size >= MAX_NODES) break;
      const node = nodes.get('i' + v.id) || addItemNode(v, 0);
      node.variant = true;
      edges.push({ from: 'i' + rootId, to: node.key, kind: 'variant' });
      variants++;
    }
  }

  res.json({
    root: 'i' + rootId,
    nodes: [...nodes.values()],
    edges,
    variants,
    historic_up: historicUp,
    truncated: { up: truncatedUp, down: truncatedDown },
    limits: { up, down, max_nodes: MAX_NODES },
  });
});

// Angebote sind die Phase QUOTE eines Auftrags und stecken in orders. Die alte
// Angebotstabelle ist nur noch Archiv — ihre Einträge haben alle einen Auftrag.
router.get('/api/items/:id/erp-usage', (req, res) => {
  const id = req.params.id;
  const orders = all(`
    SELECT o.id, o.number, o.title, o.status, o.order_date,
      oi.quantity, oi.unit, oi.unit_price
    FROM order_items oi JOIN orders o ON oi.order_id = o.id
    WHERE oi.item_id = ? ORDER BY o.order_date DESC, o.id DESC`, [id]);
  const active = getActiveRevision(id);
  // Welcher Stand steckt in welchem Produktionsauftrag? Vor der Lieferung die
  // aktive (oder von Hand gewählte) Revision, danach die fixierte.
  const deliveries = all(`
    SELECT d.id, d.number, d.title, d.status, d.delivery_date,
      COALESCE(c.name, d.customer_name_free) as customer_name,
      di.quantity, di.unit, di.revision_id, di.rev_fixed, r.rev, r.status as rev_status
    FROM delivery_items di JOIN deliveries d ON di.delivery_id = d.id
    LEFT JOIN customers c ON d.customer_id = c.id
    LEFT JOIN revisions r ON r.id = di.revision_id
    WHERE di.item_id = ? ORDER BY d.delivery_date DESC, d.id DESC`, [id]);
  // Als Unterteil einer gelieferten Baugruppe
  const viaAssembly = all(`
    SELECT d.id, d.number, d.title, d.status, d.delivery_date,
      COALESCE(c.name, d.customer_name_free) as customer_name,
      di.quantity * ds.unit_qty as quantity, di.unit, ds.revision_id, ds.rev,
      r.status as rev_status, i.item_number as via_item_number, i.name as via_name
    FROM delivery_structure ds
    JOIN delivery_items di ON di.id = ds.delivery_item_id
    JOIN deliveries d ON d.id = di.delivery_id
    LEFT JOIN customers c ON d.customer_id = c.id
    LEFT JOIN revisions r ON r.id = ds.revision_id
    LEFT JOIN items i ON i.id = di.item_id
    WHERE ds.item_id = ? AND d.status = 'DELIVERED'
    ORDER BY d.delivery_date DESC, d.id DESC`, [id]);
  for (const d of [...deliveries, ...viaAssembly]) {
    if (!d.revision_id && active) { d.rev = active.rev; d.rev_status = active.status; d.rev_auto = true; }
    d.rev_outdated = !!(d.revision_id && active && d.revision_id !== active.id);
  }
  res.json({ orders, deliveries, via_assembly: viaAssembly, active_rev: active ? { id: active.id, rev: active.rev } : null });
});

router.put('/api/items/:id/move', (req, res) => {
  const { target_project_id } = req.body;
  const item = get('SELECT * FROM items WHERE id=?', [req.params.id]);
  if (!item) return res.status(404).json({ error: 'Nicht gefunden' });
  const targetProject = get('SELECT * FROM projects WHERE id=?', [target_project_id]);
  if (!targetProject) return res.status(400).json({ error: 'Zielprojekt nicht gefunden' });
  if (item.project_id === parseInt(target_project_id))
    return res.status(400).json({ error: 'Item ist bereits in diesem Projekt' });
  const oldProject = get('SELECT * FROM projects WHERE id=?', [item.project_id]);

  function moveTree(itemId, newParentId) {
    const it = get('SELECT * FROM items WHERE id=?', [itemId]);
    if (!it) return;
    let newNum;
    if (it.item_type === 'asm') {
      newNum = targetProject.number + itemSep() + segAsm() + itemSep() + nextItemSeq(targetProject.id, 'asm');
    } else if (it.item_type === 'doc') {
      newNum = targetProject.number + itemSep() + segDoc() + itemSep() + nextItemSeq(targetProject.id, 'doc');
    } else {
      if (newParentId) {
        const np = get('SELECT * FROM items WHERE id=?', [newParentId]);
        const asmMatch = np ? np.item_number.match(/-asm-(\d+)/) : null;
        const asmNum = asmMatch ? asmMatch[1] : null;
        newNum = asmNum
          ? targetProject.number + itemSep() + segAsm() + itemSep() + asmNum + itemSep() + segPrt() + itemSep() + nextPrtNumber(targetProject.id, asmNum)
          : targetProject.number + itemSep() + segPrt() + itemSep() + nextPrtNumber(targetProject.id, null);
      } else {
        newNum = targetProject.number + itemSep() + segPrt() + itemSep() + nextPrtNumber(targetProject.id, null);
      }
    }
    run('UPDATE items SET project_id=?,parent_id=?,item_number=? WHERE id=?',
      [targetProject.id, newParentId, newNum, itemId]);
    all('SELECT id FROM items WHERE parent_id=?', [itemId]).forEach(c => moveTree(c.id, itemId));
  }

  moveTree(item.id, null);
  log('item', item.id, 'Verschoben', `→ Projekt ${targetProject.number} (${targetProject.name})`);
  log('project', targetProject.id, 'Item erhalten', `${item.item_type} von Projekt ${oldProject?.number||'?'}`);
  saveDb();
  res.json({ success: true, item: get('SELECT * FROM items WHERE id=?', [item.id]) });
});

router.delete('/api/items/:id', (req, res) => {
  const item = get('SELECT * FROM items WHERE id=?', [req.params.id]);
  if (!item) return res.status(404).json({ error: 'Nicht gefunden' });
  const revs = all('SELECT id FROM revisions WHERE item_id=?', [item.id]);
  // Gelieferte Items nur über Einstellungen → Datensätze löschen (force=1) — sonst
  // verschwindet der Nachweis, welcher Stand beim Kunden ist.
  if (req.query.force !== '1') {
    const delivered = revs.flatMap(r => deliveriesOfRevision(r.id));
    if (delivered.length) {
      const nums = [...new Set(delivered.map(d => d.number))].slice(0, 3).join(', ');
      return res.status(409).json({ error: `Item wurde geliefert (${nums}) — Löschen nur unter Einstellungen → Datensätze löschen.` });
    }
  }
  log('project', item.project_id, 'Item gelöscht', item.item_type + ' ' + item.item_number + ' – ' + item.name);
  // Dateien erst nach erfolgreichem Commit löschen (nicht zurückrollbar)
  const filesToDelete = [];
  tx(() => {
    revs.forEach(rev => {
      filesToDelete.push(...deleteRevisionContent(rev.id));
    });
    keepTimeOfItem(item.id);
    run('UPDATE order_items SET design_item_id=NULL WHERE design_item_id=?', [item.id]);
    run('DELETE FROM revisions WHERE item_id=?', [item.id]);
    run('DELETE FROM bom WHERE child_item_id=?', [item.id]);
    run('DELETE FROM changelog WHERE entity_type=? AND entity_id=?', ['item', item.id]);
    run('DELETE FROM items WHERE id=?', [item.id]);
  });
  filesToDelete.forEach(fn => trashFile(fn));
  res.json({ success: true });
});

router.get('/api/items-released', (req, res) => {
  try {
    // Normal nicht löschbar: freigegeben (auch im ECO) oder geliefert —
    // diese Liste bietet sie unter Einstellungen → Datensätze löschen an
    const delivered = `SELECT di.item_id FROM delivery_items di JOIN deliveries d ON d.id=di.delivery_id
        WHERE d.status='DELIVERED' AND di.item_id IS NOT NULL
      UNION SELECT ds.item_id FROM delivery_structure ds JOIN delivery_items di ON di.id=ds.delivery_item_id
        JOIN deliveries d ON d.id=di.delivery_id WHERE d.status='DELIVERED'`;
    const items = all(`
      SELECT i.id, i.item_number, i.name, i.item_type, p.number as project_number,
        CASE WHEN i.id IN (${delivered}) THEN 1 ELSE 0 END as delivered
      FROM items i
      JOIN projects p ON i.project_id = p.id
      WHERE i.id IN (SELECT item_id FROM revisions WHERE status IN ('REL','OBS','ECO'))
         OR i.id IN (${delivered})
      ORDER BY p.number, i.item_number`);
    res.json(items);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.get('/api/items-all', (req, res) => {
  const q = req.query.q ? '%' + req.query.q + '%' : '%';
  // exclude_phantom=1: Auswahl für Aufträge, Produktion, Lager — virtuelle Baugruppen gibt es dort nicht
  const noPhantom = req.query.exclude_phantom === '1' ? 'AND COALESCE(i.phantom,0)=0' : '';
  const items = all(`SELECT i.id, i.item_number, i.name, i.item_type, i.phantom, i.default_price, i.weight_g,
    p.name as project_name, p.number as project_number
    FROM items i JOIN projects p ON i.project_id=p.id
    WHERE (i.item_number LIKE ? OR i.name LIKE ?) ${noPhantom}
    ORDER BY i.item_number LIMIT 40`, [q, q]);
  items.forEach(i => {
    i.latest_revision = getLatestRevision(i.id);
    if (i.latest_revision) {
      i.latest_revision.print_settings = get('SELECT * FROM print_settings WHERE revision_id=?', [i.latest_revision.id]) || null;
      i.manufacturing_cost = calcItemCost(i.id);
    }
  });
  res.json(items);
});
