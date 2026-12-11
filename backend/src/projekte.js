// Projekte und ihre Dokumente.

const express = require('express');
const path = require('path');
const fs = require('fs');
const router = express.Router();

module.exports = { router };

const konfig = require('./konfig');
const { run, tx, get, all, runGetId } = require('./datenbank');
const { trashFile, mimeType, guessType, upload } = require('./dateien');
const { keepTimeOfItem, keepTimeOfProject, projectHours } = require('./kosten');
const { nextProjectNumber } = require('./nummern');
const { getLatestRevision } = require('./revisionsstand');
const { log, logChanges, PROJECT_HIST } = require('./historie');
const { thumbIdSql } = require('./vorschau');
const { orderTotal } = require('./auftraege');

// Kunde aus der Kundenliste (customer_id) oder als Freitext (customer), nie beides
function customerFields(body) {
  const id = +body.customer_id || null;
  if (id && !get('SELECT 1 AS y FROM customers WHERE id=?', [id])) return { error: 'Kunde nicht gefunden' };
  return { customer_id: id, customer: id ? '' : String(body.customer || '').trim() };
}

// Aufträge zum Projekt: direkt verknüpft (direct) oder über eine Position mit
// einem Teil aus dem Projekt (via_items: Nummern dieser Teile)
function projectOrders(projectId) {
  const orders = all(`SELECT o.*, COALESCE(c.name, o.customer_name_free) AS customer_name,
      COALESCE(SUM(oi.quantity * oi.unit_price * (1 - COALESCE(oi.discount_pct,0)/100.0)), 0) AS subtotal,
      COUNT(oi.id) AS item_count
    FROM orders o LEFT JOIN customers c ON c.id=o.customer_id LEFT JOIN order_items oi ON oi.order_id=o.id
    WHERE o.project_id=? OR o.id IN (SELECT x.order_id FROM order_items x JOIN items i ON i.id=x.item_id WHERE i.project_id=?)
    GROUP BY o.id ORDER BY COALESCE(o.order_date, substr(o.created_at,1,10)) DESC, o.id DESC`, [projectId, projectId]);
  const via = {};
  all(`SELECT DISTINCT oi.order_id, i.item_number FROM order_items oi JOIN items i ON i.id=oi.item_id
    WHERE i.project_id=? ORDER BY i.item_number`, [projectId]).forEach(r => (via[r.order_id] ??= []).push(r.item_number));
  orders.forEach(o => {
    o.total = orderTotal(o, o.subtotal);
    o.direct = o.project_id === projectId;
    o.via_items = via[o.id] || [];
  });
  return orders;
}

router.get('/api/projects', (req, res) => {
  const projects = all(`SELECT p.*, COALESCE(c.name, NULLIF(p.customer,'')) AS customer_name
    FROM projects p LEFT JOIN customers c ON c.id=p.customer_id ORDER BY p.pinned DESC, p.number DESC`);
  const itemCounts = {};
  all('SELECT project_id, item_type, COUNT(*) as c FROM items GROUP BY project_id, item_type').forEach(r => {
    const t = itemCounts[r.project_id] || (itemCounts[r.project_id] = { total: 0 });
    t.total += r.c;
    t[r.item_type] = (t[r.item_type] || 0) + r.c;
  });
  const fileCounts = {};
  all('SELECT i.project_id as pid, COUNT(*) as c FROM datasets d JOIN revisions r ON d.revision_id=r.id JOIN items i ON r.item_id=i.id GROUP BY i.project_id').forEach(r => {
    fileCounts[r.pid] = r.c;
  });
  // Freigegeben = das Item hat eine gültige REL-Revision (auch wenn schon an
  // der nächsten gearbeitet wird)
  const byPid = sql => Object.fromEntries(all(sql).map(r => [r.pid, r.v]));
  const relCounts = byPid(`SELECT i.project_id AS pid, COUNT(DISTINCT i.id) AS v FROM items i
    WHERE EXISTS (SELECT 1 FROM revisions r WHERE r.item_id=i.id AND r.status='REL') GROUP BY i.project_id`);
  const coCounts = byPid('SELECT i.project_id AS pid, COUNT(DISTINCT c.item_id) AS v FROM checkouts c JOIN items i ON i.id=c.item_id GROUP BY i.project_id');
  // Zuletzt geändert: Projekt selbst, neue Items, Revisionen (Status, Text) und hochgeladene Dateien
  const lastItem = byPid('SELECT project_id AS pid, MAX(created_at) AS v FROM items GROUP BY project_id');
  const lastRev = byPid('SELECT i.project_id AS pid, MAX(r.updated_at) AS v FROM revisions r JOIN items i ON i.id=r.item_id GROUP BY i.project_id');
  const lastFile = byPid('SELECT i.project_id AS pid, MAX(d.uploaded_at) AS v FROM datasets d JOIN revisions r ON d.revision_id=r.id JOIN items i ON r.item_id=i.id GROUP BY i.project_id');
  projects.forEach(p => {
    const t = itemCounts[p.id] || {};
    p.item_count = t.total || 0;
    p.asm_count  = t.asm   || 0;
    p.prt_count  = t.prt   || 0;
    p.doc_count  = t.doc   || 0;
    p.file_count = fileCounts[p.id] || 0;
    p.released_count = relCounts[p.id] || 0;
    p.checkout_count = coCounts[p.id] || 0;
    p.changed_at = [p.updated_at, p.created_at, lastItem[p.id], lastRev[p.id], lastFile[p.id]]
      .filter(Boolean).sort().pop() || null;
  });
  res.json(projects);
});

router.post('/api/projects', (req, res) => {
  const { name, description, color } = req.body;
  if (!name) return res.status(400).json({ error: 'Name fehlt' });
  const cust = customerFields(req.body);
  if (cust.error) return res.status(400).json({ error: cust.error });
  const number = nextProjectNumber();
  const id = runGetId('INSERT INTO projects (number,name,description,customer,customer_id,color) VALUES (?,?,?,?,?,?)',
    [number, name, description||'', cust.customer, cust.customer_id, color||null]);
  log('project', id, 'Erstellt', number + ' – ' + name);
  res.json(get('SELECT * FROM projects WHERE id=?', [id]));
});

router.get('/api/projects/:id', (req, res) => {
  const p = get(`SELECT p.*, COALESCE(c.name, NULLIF(p.customer,'')) AS customer_name, c.number AS customer_number
    FROM projects p LEFT JOIN customers c ON c.id=p.customer_id WHERE p.id=?`, [req.params.id]);
  if (!p) return res.status(404).json({ error: 'Nicht gefunden' });
  p.items = all(`SELECT i.*, ${thumbIdSql('i.id')} AS thumb_id FROM items i WHERE i.project_id=? ORDER BY i.item_type, i.item_number DESC`, [p.id]);
  p.items.forEach(item => {
    item.latest_revision = getLatestRevision(item.id);
    // Für den Baum: Revisionen zum Aufklappen, neueste zuerst
    item.revisions = all('SELECT id, rev, status, weight_g, default_price FROM revisions WHERE item_id=? ORDER BY rowid DESC', [item.id]);
    if (item.latest_revision && item.item_type === 'asm') {
      item.latest_revision.bom = all(
        'SELECT b.child_item_id, b.quantity, b.unit, b.position FROM bom b WHERE b.parent_rev_id=? ORDER BY b.position',
        [item.latest_revision.id]
      );
    }
  });
  p.changelog = all("SELECT * FROM changelog WHERE entity_type='project' AND entity_id=? ORDER BY created_at DESC LIMIT 20", [p.id]);
  p.documents = all('SELECT * FROM documents WHERE project_id=? ORDER BY uploaded_at DESC', [p.id]);
  p.orders = projectOrders(p.id);
  // Arbeitszeit am Projekt samt seinen Teilen (für die Zahl am Tab Zeiten)
  p.time_hours = projectHours(p.id);
  res.json(p);
});

router.put('/api/projects/:id', (req, res) => {
  const { name, description, color } = req.body;
  const cust = customerFields(req.body);
  if (cust.error) return res.status(400).json({ error: cust.error });
  const before = get('SELECT * FROM projects WHERE id=?', [req.params.id]);
  run("UPDATE projects SET name=?,description=?,customer=?,customer_id=?,color=?,updated_at=datetime('now') WHERE id=?",
    [name, description, cust.customer, cust.customer_id, color||null, req.params.id]);
  const after = get('SELECT * FROM projects WHERE id=?', [req.params.id]);
  if (before) logChanges('project', before.id, before, after, PROJECT_HIST);
  res.json(after);
});

router.post('/api/projects/:id/pin', (req, res) => {
  const p = get('SELECT * FROM projects WHERE id=?', [req.params.id]);
  if (!p) return res.status(404).json({ error: 'Nicht gefunden' });
  const pinned = p.pinned ? 0 : 1;
  run('UPDATE projects SET pinned=? WHERE id=?', [pinned, req.params.id]);
  res.json({ pinned });
});

router.delete('/api/projects/:id', (req, res) => {
  const p = get('SELECT * FROM projects WHERE id=?', [req.params.id]);
  if (!p) return res.status(404).json({ error: 'Nicht gefunden' });
  const revIds = all('SELECT r.id FROM revisions r JOIN items i ON r.item_id=i.id WHERE i.project_id=?', [p.id]);
  // Aufträge bleiben, sie verlieren nur die Verknüpfung zum Projekt
  const orders = all('SELECT id FROM orders WHERE project_id=?', [p.id]);
  // Dateien erst nach erfolgreichem Commit löschen (nicht zurückrollbar)
  const filesToDelete = [];
  tx(() => {
    revIds.forEach(r => {
      all('SELECT filename FROM datasets WHERE revision_id=?', [r.id]).forEach(f => filesToDelete.push(f.filename));
      run('DELETE FROM datasets WHERE revision_id=?', [r.id]);
      run('DELETE FROM bom WHERE parent_rev_id=?', [r.id]);
      run('DELETE FROM print_settings WHERE revision_id=?', [r.id]);
    });
    const itemIds = all('SELECT id FROM items WHERE project_id=?', [p.id]);
    itemIds.forEach(i => {
      keepTimeOfItem(i.id);
      run('UPDATE order_items SET design_item_id=NULL WHERE design_item_id=?', [i.id]);
      run('DELETE FROM revisions WHERE item_id=?', [i.id]);
      run('DELETE FROM changelog WHERE entity_type=? AND entity_id=?', ['item', i.id]);
    });
    run('DELETE FROM items WHERE project_id=?', [p.id]);
    run('DELETE FROM changelog WHERE entity_type=? AND entity_id=?', ['project', p.id]);
    keepTimeOfProject(p.id);
    run('UPDATE order_items SET design_project_id=NULL WHERE design_project_id=?', [p.id]);
    run('UPDATE orders SET project_id=NULL WHERE project_id=?', [p.id]);
    run('DELETE FROM projects WHERE id=?', [p.id]);
  });
  for (const o of orders) log('order', o.id, 'Geändert', `Projekt ${p.number} – ${p.name} gelöscht — bleibt ohne Projekt`);
  filesToDelete.forEach(fn => trashFile(fn));
  res.json({ success: true });
});

// ==============================================================
// DOCUMENTS (project-level)
// ==============================================================
router.post('/api/projects/:id/documents', upload.single('file'), (req, res) => {
  const p = get('SELECT * FROM projects WHERE id=?', [req.params.id]);
  if (!p) return res.status(404).json({ error: 'Nicht gefunden' });
  if (!req.file) return res.status(400).json({ error: 'Keine Datei' });
  const { name, notes } = req.body;
  const docType = guessType(req.file.originalname);
  const displayName = name || req.file.originalname;
  const id = runGetId('INSERT INTO documents (project_id,name,filename,original_name,file_size,doc_type,notes) VALUES (?,?,?,?,?,?,?)',
    [p.id, displayName, req.file.filename, req.file.originalname, req.file.size, docType, notes || req.file.originalname]);
  log('project', p.id, 'Dokument hochgeladen', displayName + ' (' + docType + ')');
  res.json(get('SELECT * FROM documents WHERE id=?', [id]));
});

router.get('/api/documents/:id/download', (req, res) => {
  const doc = get('SELECT * FROM documents WHERE id=?', [req.params.id]);
  if (!doc) return res.status(404).json({ error: 'Nicht gefunden' });
  const fp = path.join(konfig.FILES_DIR, doc.filename);
  if (!fs.existsSync(fp)) return res.status(404).json({ error: 'Datei fehlt' });
  res.download(fp, doc.original_name);
});

router.get('/api/documents/:id/view', (req, res) => {
  const doc = get('SELECT * FROM documents WHERE id=?', [req.params.id]);
  if (!doc) return res.status(404).json({ error: 'Nicht gefunden' });
  const fp = path.join(konfig.FILES_DIR, doc.filename);
  if (!fs.existsSync(fp)) return res.status(404).json({ error: 'Datei fehlt' });
  res.setHeader('Content-Type', mimeType(doc.original_name));
  res.setHeader('Content-Disposition', 'inline; filename="' + doc.original_name.replace(/"/g, '') + '"');
  res.sendFile(fp);
});

router.put('/api/documents/:id', (req, res) => {
  const { name, notes } = req.body;
  const doc = get('SELECT * FROM documents WHERE id=?', [req.params.id]);
  if (!doc) return res.status(404).json({ error: 'Nicht gefunden' });
  run('UPDATE documents SET name=?,notes=? WHERE id=?', [name||doc.name, notes??doc.notes, req.params.id]);
  res.json(get('SELECT * FROM documents WHERE id=?', [req.params.id]));
});

router.delete('/api/documents/:id', (req, res) => {
  const doc = get('SELECT * FROM documents WHERE id=?', [req.params.id]);
  if (!doc) return res.status(404).json({ error: 'Nicht gefunden' });
  trashFile(doc.filename);
  run('DELETE FROM documents WHERE id=?', [req.params.id]);
  log('project', doc.project_id, 'Dokument gelöscht', doc.name);
  res.json({ success: true });
});
