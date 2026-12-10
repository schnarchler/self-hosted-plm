// Projekte und ihre Dokumente.

const express = require('express');
const path = require('path');
const fs = require('fs');
const router = express.Router();

module.exports = { router };

const konfig = require('./konfig');
const { run, tx, get, all, runGetId } = require('./datenbank');
const { trashFile, mimeType, guessType, upload } = require('./dateien');
const { keepTimeOfItem } = require('./kosten');
const { nextProjectNumber } = require('./nummern');
const { getLatestRevision } = require('./revisionsstand');
const { log, logChanges, PROJECT_HIST } = require('./historie');
const { thumbIdSql } = require('./vorschau');

router.get('/api/projects', (req, res) => {
  const projects = all('SELECT * FROM projects ORDER BY pinned DESC, number DESC');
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
  const { name, description, customer, color } = req.body;
  if (!name) return res.status(400).json({ error: 'Name fehlt' });
  const number = nextProjectNumber();
  const id = runGetId('INSERT INTO projects (number,name,description,customer,color) VALUES (?,?,?,?,?)',
    [number, name, description||'', customer||'', color||null]);
  log('project', id, 'Erstellt', number + ' – ' + name);
  res.json(get('SELECT * FROM projects WHERE id=?', [id]));
});

router.get('/api/projects/:id', (req, res) => {
  const p = get('SELECT * FROM projects WHERE id=?', [req.params.id]);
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
  res.json(p);
});

router.put('/api/projects/:id', (req, res) => {
  const { name, description, customer, color } = req.body;
  const before = get('SELECT * FROM projects WHERE id=?', [req.params.id]);
  run("UPDATE projects SET name=?,description=?,customer=?,color=?,updated_at=datetime('now') WHERE id=?",
    [name, description, customer, color||null, req.params.id]);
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
      run('DELETE FROM revisions WHERE item_id=?', [i.id]);
      run('DELETE FROM changelog WHERE entity_type=? AND entity_id=?', ['item', i.id]);
    });
    run('DELETE FROM items WHERE project_id=?', [p.id]);
    run('DELETE FROM changelog WHERE entity_type=? AND entity_id=?', ['project', p.id]);
    run('DELETE FROM projects WHERE id=?', [p.id]);
  });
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
