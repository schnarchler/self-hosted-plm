// Welche Revision gilt (aktiv, an einem Datum), der gelieferte Stand,
// gesperrte Revisionen und das Kopieren des Inhalts in eine neue Revision.

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

module.exports = {
  getLatestRevision, getActiveRevision, syncItemFromActiveRev, revisionAt, snapshotStructure,
  freezeDeliveryItem, onDeliveryStatusChange, deliveriesOfRevision, rejectIfDelivered,
  rejectIfLocked, copyRevisionContent, deleteRevisionContent,
};

const konfig = require('./konfig');
const { run, get, all, runGetId } = require('./datenbank');
const { log } = require('./historie');

function getLatestRevision(itemId) {
  return get('SELECT * FROM revisions WHERE item_id=? ORDER BY rowid DESC LIMIT 1', [itemId]);
}
function getActiveRevision(itemId) {
  return get("SELECT * FROM revisions WHERE item_id=? AND status='REL' ORDER BY rowid DESC LIMIT 1", [itemId])
    || getLatestRevision(itemId);
}
// Gewicht und Verkaufspreis des Items = die der aktiven Revision. Angebote,
// Aufträge, Listen und Kalkulation lesen weiter am Item. Nach jeder Änderung
// an Revisionen (neu, Status, gelöscht, Werte) aufrufen.
function syncItemFromActiveRev(itemId) {
  const rev = getActiveRevision(itemId);
  if (!rev) return;
  run('UPDATE items SET weight_g=?, default_price=?, description=COALESCE(?, description) WHERE id=?',
    [rev.weight_g ?? null, rev.default_price ?? null, rev.item_description ?? null, itemId]);
}
// Welche Revision war an einem Datum aktiv? Nur für Lieferungen aus der Zeit
// vor dem automatischen Fixieren — beste Näherung aus Freigabe- und Erstelldatum,
// nach denselben Regeln wie getActiveRevision.
function revisionAt(itemId, date) {
  if (!date) return getActiveRevision(itemId);
  const end = String(date).slice(0, 10) + ' 23:59:59';
  return get(`SELECT * FROM revisions WHERE item_id=? AND released_at IS NOT NULL AND released_at<=?
              ORDER BY released_at DESC, rowid DESC LIMIT 1`, [itemId, end])
    || get('SELECT * FROM revisions WHERE item_id=? AND created_at<=? ORDER BY rowid DESC LIMIT 1', [itemId, end])
    || get('SELECT * FROM revisions WHERE item_id=? ORDER BY rowid ASC LIMIT 1', [itemId]);
}

// ── GELIEFERTER STAND ─────────────────────────────────────────
// Eine Produktionsposition verweist bis zur Lieferung auf das Item und folgt
// dessen aktiver Revision. Beim Status „Geliefert" wird die Revision fixiert
// (delivery_items.revision_id); bei Baugruppen wird zusätzlich die komplette
// Struktur mit den Revisionen aller Unterteile festgehalten. Gelieferte
// Revisionen sind danach gesperrt — Änderungen gehen in eine neue Revision.

// Struktur einer Baugruppenrevision festhalten. resolve bestimmt die Revision
// automatisch folgender Positionen (Standard: aktive Revision).
function snapshotStructure(deliveryItemId, rootItemId, rootRevId, resolve = getActiveRevision) {
  run('DELETE FROM delivery_structure WHERE delivery_item_id=?', [deliveryItemId]);
  let pos = 0;
  (function walk(parentItemId, revId, depth, unitQty, trail) {
    if (depth > 30) return;
    const kids = all(`SELECT b.child_item_id, b.child_rev_id, b.quantity, i.item_number, i.name, i.item_type
      FROM bom b JOIN items i ON i.id=b.child_item_id
      WHERE b.parent_rev_id=? ORDER BY b.position, b.id`, [revId]);
    for (const k of kids) {
      if (trail.includes(k.child_item_id)) continue;   // Zyklus in der Stückliste
      const rev = (k.child_rev_id && get('SELECT * FROM revisions WHERE id=?', [k.child_rev_id]))
        || resolve(k.child_item_id);
      const qty = parseFloat(k.quantity) || 1;
      run(`INSERT INTO delivery_structure
        (delivery_item_id,parent_item_id,item_id,revision_id,rev,item_number,name,item_type,quantity,unit_qty,depth,position)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        [deliveryItemId, parentItemId, k.child_item_id, rev?.id || null, rev?.rev || null,
         k.item_number, k.name, k.item_type, qty, unitQty * qty, depth, ++pos]);
      if (rev) walk(k.child_item_id, rev.id, depth + 1, unitQty * qty, trail.concat(k.child_item_id));
    }
  })(rootItemId, rootRevId, 1, 1, [rootItemId]);
  return pos;
}

// Revision einer Position fixieren. Eine von Hand gewählte Revision bleibt,
// sonst gilt die aktive. Gibt die fixierte Revision zurück (oder null).
function freezeDeliveryItem(di, how, resolve = getActiveRevision) {
  if (!di?.item_id) return null;
  const item = get('SELECT id, item_type FROM items WHERE id=?', [di.item_id]);
  if (!item) return null;
  const chosen = di.revision_id
    ? get('SELECT * FROM revisions WHERE id=? AND item_id=?', [di.revision_id, di.item_id]) : null;
  const rev = chosen || resolve(di.item_id);
  if (!rev) return null;
  if (!chosen) run('UPDATE delivery_items SET revision_id=?, rev_fixed=? WHERE id=?', [rev.id, how, di.id]);
  if (item.item_type === 'asm') snapshotStructure(di.id, item.id, rev.id, resolve);
  return rev;
}

function freezeDelivery(deliveryId) {
  const fixed = [];
  for (const di of all('SELECT * FROM delivery_items WHERE delivery_id=? AND item_id IS NOT NULL', [deliveryId])) {
    const rev = freezeDeliveryItem(di, 'delivery');
    if (rev) fixed.push(rev.rev);
  }
  if (fixed.length) log('delivery', deliveryId, 'Stand fixiert', `${fixed.length} Position(en) auf ihre Revision fixiert`);
  return fixed.length;
}

// Zurück aus „Geliefert": automatisch fixierte Revisionen folgen wieder der
// aktiven, von Hand gewählte bleiben. Die Strukturkopie entfällt.
function unfreezeDelivery(deliveryId) {
  run(`UPDATE delivery_items SET revision_id=NULL, rev_fixed=NULL
       WHERE delivery_id=? AND rev_fixed IN ('delivery','migration')`, [deliveryId]);
  run(`DELETE FROM delivery_structure
       WHERE delivery_item_id IN (SELECT id FROM delivery_items WHERE delivery_id=?)`, [deliveryId]);
  log('delivery', deliveryId, 'Stand gelöst', 'Status nicht mehr „Geliefert"');
}

// Statuswechsel eines Produktionsauftrags: fixieren beim Wechsel nach
// „Geliefert", lösen beim Wechsel zurück.
function onDeliveryStatusChange(deliveryId, prevStatus, newStatus) {
  if (newStatus === 'DELIVERED' && prevStatus !== 'DELIVERED') freezeDelivery(deliveryId);
  else if (prevStatus === 'DELIVERED' && newStatus !== 'DELIVERED') unfreezeDelivery(deliveryId);
}

// Gelieferte Produktionsaufträge, in denen diese Revision steckt — direkt
// als Position oder als Unterteil einer gelieferten Baugruppe.
function deliveriesOfRevision(revId) {
  return all(`SELECT d.id, d.number, d.title, d.delivery_date,
      COALESCE(c.name, d.customer_name_free) as customer_name
    FROM deliveries d LEFT JOIN customers c ON d.customer_id=c.id
    WHERE d.status='DELIVERED' AND d.id IN (
      SELECT di.delivery_id FROM delivery_items di WHERE di.revision_id=?
      UNION
      SELECT di.delivery_id FROM delivery_structure ds
        JOIN delivery_items di ON di.id=ds.delivery_item_id WHERE ds.revision_id=?)
    ORDER BY d.number`, [revId, revId]);
}

function deliveredLockMessage(list) {
  const nums = list.slice(0, 3).map(d => d.number).join(', ') + (list.length > 3 ? ` … (+${list.length - 3})` : '');
  return `Diese Revision wurde geliefert (${nums}) und ist fixiert. Änderungen bitte in einer neuen Revision.`;
}

// Schreibzugriff auf eine gelieferte Revision abweisen. true = abgewiesen.
function rejectIfDelivered(res, revId) {
  if (!revId) return false;
  const list = deliveriesOfRevision(revId);
  if (!list.length) return false;
  res.status(409).json({ error: deliveredLockMessage(list), delivered: list });
  return true;
}

// Inhalt einer Revision (Dateien, Stückliste, Druckparameter) ändern geht nur
// im Entwurf: In Review wird geprüft, REL/ECO/OBS sind festgeschrieben.
// Eine Lieferung sperrt einen Entwurf nicht — festgehalten wird ein Stand nur
// durch die Freigabe. Die Fertigung warnt vor nicht freigegebenen Teilen
// (unreleasedParts in produktion.js); wer trotzdem druckt, übersteuert das.
// true = abgewiesen.
const LOCKED_STATUS = { REV: 'in Review', REL: 'freigegeben', ECO: 'im ECO', OBS: 'veraltet' };
function rejectIfLocked(res, revId) {
  if (!revId) return false;
  const st = get('SELECT status FROM revisions WHERE id=?', [revId])?.status;
  if (LOCKED_STATUS[st]) {
    res.status(409).json({ error: st === 'REV'
      ? `Diese Revision ist ${LOCKED_STATUS[st]} und gesperrt. Für Änderungen zuerst zurück auf Entwurf.`
      : `Diese Revision ist ${LOCKED_STATUS[st]} und gesperrt. Änderungen bitte in einer neuen Revision.` });
    return true;
  }
  return false;
}

// Dateien, Druckparameter und Stückliste einer Revision in eine neue
// übernehmen. „Neue Revision", ECO und Check-in nutzen denselben Weg, damit
// eine neue Revision immer gleich aussieht.
// opts.files: false = ohne Dateien; opts.rename: [alteNummer, neueNummer] für
// die Dateinamen (Kopie in ein neues Item)
function copyRevisionContent(from, toRevId, toRevLabel, opts = {}) {
  // Gewicht, Preis und Beschreibung übernehmen — in der neuen Revision dann änderbar
  const src = get(`SELECT r.weight_g, r.default_price, COALESCE(r.item_description, i.description) AS item_description
                   FROM revisions r JOIN items i ON i.id=r.item_id WHERE r.id=?`, [from.id]);
  if (src) run('UPDATE revisions SET weight_g=?, default_price=?, item_description=? WHERE id=?',
    [src.weight_g ?? null, src.default_price ?? null, src.item_description ?? null, toRevId]);
  let files = 0;
  for (const ds of opts.files === false ? [] : all('SELECT * FROM datasets WHERE revision_id=?', [from.id])) {
    try {
      const ext = path.extname(ds.filename);
      const newFile = Date.now() + '-' + crypto.randomBytes(4).toString('hex') + ext;
      fs.copyFileSync(path.join(konfig.FILES_DIR, ds.filename), path.join(konfig.FILES_DIR, newFile));
      let newName = (ds.original_name || '').replace(`_rev${from.rev}`, `_rev${toRevLabel}`);
      if (opts.rename && newName.startsWith(opts.rename[0])) newName = opts.rename[1] + newName.slice(opts.rename[0].length);
      runGetId('INSERT INTO datasets (revision_id,ds_type,filename,original_name,file_size,version,notes,sha1,dims) VALUES (?,?,?,?,?,?,?,?,?)',
        [toRevId, ds.ds_type, newFile, newName || ds.original_name, ds.file_size, ds.version, ds.notes, ds.sha1 ?? null, ds.dims ?? null]);
      files++;
    } catch (e) { console.error('Datei-Kopie fehlgeschlagen:', e.message); }
  }
  const ps = get('SELECT * FROM print_settings WHERE revision_id=?', [from.id]);
  if (ps) {
    run(`INSERT INTO print_settings (revision_id,material,color,layer_height,infill,infill_pattern,supports,nozzle,print_temp,bed_temp,printer,notes,printer_cost_hr,filament_price_kg,filament_weight_total,part_weight,print_duration,raw_material_id)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [toRevId, ps.material, ps.color, ps.layer_height, ps.infill, ps.infill_pattern, ps.supports, ps.nozzle,
       ps.print_temp, ps.bed_temp, ps.printer, ps.notes, ps.printer_cost_hr, ps.filament_price_kg,
       ps.filament_weight_total, ps.part_weight, ps.print_duration, ps.raw_material_id]);
  }
  // Stückliste inklusive fixierter Revisionen
  for (const b of all('SELECT * FROM bom WHERE parent_rev_id=?', [from.id])) {
    run('INSERT INTO bom (parent_rev_id,child_item_id,quantity,unit,position,notes,child_rev_id) VALUES (?,?,?,?,?,?,?)',
      [toRevId, b.child_item_id, b.quantity, b.unit, b.position, b.notes, b.child_rev_id]);
  }
  for (const b of all('SELECT * FROM bom_std_parts WHERE parent_rev_id=?', [from.id])) {
    run('INSERT INTO bom_std_parts (parent_rev_id,std_part_id,quantity,unit,position,notes) VALUES (?,?,?,?,?,?)',
      [toRevId, b.std_part_id, b.quantity, b.unit, b.position, b.notes]);
  }
  return { files };
}

// Inhalt einer Revision löschen, bevor sie selbst (oder ihr Item/Projekt)
// gelöscht wird. Die einzige Stelle dafür — neue Tabellen hier ergänzen.
// Gibt die Dateinamen zurück: erst nach dem Commit in den Papierkorb.
function deleteRevisionContent(revId) {
  const files = all('SELECT filename FROM datasets WHERE revision_id=?', [revId]).map(d => d.filename);
  run('DELETE FROM datasets WHERE revision_id=?', [revId]);
  run('DELETE FROM print_settings WHERE revision_id=?', [revId]);
  run('DELETE FROM bom WHERE parent_rev_id=?', [revId]);
  run('DELETE FROM bom_std_parts WHERE parent_rev_id=?', [revId]);
  run('DELETE FROM revision_price_calcs WHERE revision_id=?', [revId]);
  return files;
}
