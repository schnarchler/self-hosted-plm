// Änderungsanträge (ECR).

const express = require('express');
const router = express.Router();

module.exports = { router };

const datenbank = require('./datenbank');
const { run, tx, get, all, runGetId } = require('./datenbank');
const { getLatestRevision } = require('./revisionsstand');
const { log, histDiff, ECR_HIST } = require('./historie');
const { _draftRevision } = require('./checkout');
const { _userName } = require('./rueckverfolgung');

function nextEcrNumber() {
  const y = new Date().getFullYear(), key = 'ecr-' + y;
  datenbank.db.run('INSERT OR IGNORE INTO counters (key,value) VALUES (?,0)', [key]);
  datenbank.db.run('UPDATE counters SET value=value+1 WHERE key=?', [key]);
  return `ECR-${y}-${String(get('SELECT value FROM counters WHERE key=?', [key]).value).padStart(3, '0')}`;
}

// Auswirkung einer Änderung: übergeordnete Baugruppen über alle Ebenen (jeweils
// der aktuelle Stand), offene Angebote, Aufträge und Produktionsaufträge mit
// dem Teil oder einer dieser Baugruppen, dazu der Lagerbestand.
function _ecrImpact(itemId) {
  const parents = [], seen = new Set([itemId]);
  for (let level = [itemId]; level.length;) {
    const next = [];
    for (const id of level) {
      for (const p of all(`SELECT DISTINCT i.id, i.item_number, i.name, i.item_type FROM bom b
          JOIN revisions r ON r.id=b.parent_rev_id JOIN items i ON i.id=r.item_id
          WHERE b.child_item_id=? AND r.id=(SELECT MAX(id) FROM revisions WHERE item_id=i.id)`, [id])) {
        if (seen.has(p.id)) continue;
        seen.add(p.id); parents.push(p); next.push(p.id);
      }
    }
    level = next;
  }
  const ids = [...seen], ph = ids.map(() => '?').join(',');
  return {
    parents,
    orders: all(`SELECT DISTINCT o.id, o.number, o.title, o.status FROM order_items oi JOIN orders o ON o.id=oi.order_id
      WHERE oi.item_id IN (${ph}) AND o.status IN ('QUOTE','DRAFT','CONFIRMED') ORDER BY o.number`, ids),
    production: all(`SELECT DISTINCT d.id, d.number, d.title, d.status FROM delivery_items di JOIN deliveries d ON d.id=di.delivery_id
      WHERE di.item_id IN (${ph}) AND d.status!='DELIVERED' ORDER BY d.number`, ids),
    stock: get('SELECT COALESCE(SUM(stock_qty),0) AS n FROM inventory_items WHERE item_id=?', [itemId]).n,
  };
}

function _ecrFull(id) {
  const e = get('SELECT * FROM ecrs WHERE id=?', [id]);
  if (!e) return null;
  const rev = rid => (rid && get('SELECT id, rev, status FROM revisions WHERE id=?', [rid])) || null;
  e.items = all(`SELECT ei.*, i.item_number, i.name, i.item_type FROM ecr_items ei JOIN items i ON i.id=ei.item_id
    WHERE ei.ecr_id=? ORDER BY i.item_number`, [e.id]).map(x => {
    const l = getLatestRevision(x.item_id);
    return { ...x, before: rev(x.rev_before), after: rev(x.rev_after),
      latest: l ? { id: l.id, rev: l.rev, status: l.status } : null, impact: _ecrImpact(x.item_id) };
  });
  return e;
}

// Teile aus der Anfrage: nur vorhandene, jedes einmal
function _ecrItemList(items) {
  const out = [], seen = new Set();
  for (const x of Array.isArray(items) ? items : []) {
    const id = parseInt(x?.item_id, 10);
    if (!id || seen.has(id) || !get('SELECT id FROM items WHERE id=?', [id])) continue;
    seen.add(id);
    out.push({ item_id: id, note: String(x.note ?? '').trim().slice(0, 1000) });
  }
  return out;
}
function _ecrOr404(req, res) {
  const e = get('SELECT * FROM ecrs WHERE id=?', [req.params.id]);
  if (!e) res.status(404).json({ error: 'Nicht gefunden' });
  return e;
}
function _ecrFields(req, res) {
  const title = String(req.body?.title ?? '').trim();
  if (!title) { res.status(400).json({ error: 'Titel fehlt' }); return null; }
  const items = _ecrItemList(req.body?.items);
  if (!items.length) { res.status(400).json({ error: 'Mindestens ein Teil wählen' }); return null; }
  return { title, reason: String(req.body?.reason ?? ''), description: String(req.body?.description ?? ''), items };
}

router.get('/api/ecrs', (req, res) => {
  res.json(all(`SELECT e.*, (SELECT COUNT(*) FROM ecr_items WHERE ecr_id=e.id) AS item_count FROM ecrs e
    ORDER BY CASE e.status WHEN 'OPEN' THEN 0 WHEN 'APPROVED' THEN 1 WHEN 'IN_WORK' THEN 2 ELSE 3 END, e.id DESC`));
});

router.get('/api/ecrs/:id', (req, res) => {
  const e = _ecrFull(req.params.id);
  if (!e) return res.status(404).json({ error: 'Nicht gefunden' });
  res.json(e);
});

router.post('/api/ecrs', (req, res) => {
  const f = _ecrFields(req, res);
  if (!f) return;
  const id = tx(() => {
    const number = nextEcrNumber();
    const id = runGetId('INSERT INTO ecrs (number,title,reason,description,created_by) VALUES (?,?,?,?,?)',
      [number, f.title, f.reason, f.description, _userName()]);
    for (const x of f.items) {
      run('INSERT INTO ecr_items (ecr_id,item_id,note,rev_before) VALUES (?,?,?,?)',
        [id, x.item_id, x.note, getLatestRevision(x.item_id)?.id ?? null]);
      log('item', x.item_id, 'Änderungsantrag', `${number} – ${f.title}`);
    }
    log('ecr', id, 'Angelegt', `${number} – ${f.title} (${f.items.length} ${f.items.length === 1 ? 'Teil' : 'Teile'})`);
    return id;
  });
  res.json(_ecrFull(id));
});

router.put('/api/ecrs/:id', (req, res) => {
  const e = _ecrOr404(req, res);
  if (!e) return;
  if (e.status !== 'OPEN') return res.status(400).json({ error: 'Nur offene Änderungsanträge lassen sich bearbeiten' });
  const f = _ecrFields(req, res);
  if (!f) return;
  const itemNo = id => get('SELECT item_number FROM items WHERE id=?', [id])?.item_number || '#' + id;
  const oldItems = all('SELECT item_id, note FROM ecr_items WHERE ecr_id=?', [e.id]);
  tx(() => {
    run('UPDATE ecrs SET title=?, reason=?, description=? WHERE id=?', [f.title, f.reason, f.description, e.id]);
    // Der Stand beim Anlegen bleibt für Teile, die schon dabei waren
    const before = new Map(all('SELECT item_id, rev_before FROM ecr_items WHERE ecr_id=?', [e.id]).map(x => [x.item_id, x.rev_before]));
    run('DELETE FROM ecr_items WHERE ecr_id=?', [e.id]);
    for (const x of f.items) {
      run('INSERT INTO ecr_items (ecr_id,item_id,note,rev_before) VALUES (?,?,?,?)', [e.id, x.item_id, x.note,
        before.has(x.item_id) ? before.get(x.item_id) : (getLatestRevision(x.item_id)?.id ?? null)]);
    }
    // Was sich geändert hat: Felder mit alt → neu, Teile dazu/weg, Notizen je Teil
    const oldBy = new Map(oldItems.map(x => [x.item_id, x.note || '']));
    const newIds = new Set(f.items.map(x => x.item_id));
    const added = f.items.filter(x => !oldBy.has(x.item_id)).map(x => itemNo(x.item_id));
    const removed = oldItems.filter(x => !newIds.has(x.item_id)).map(x => itemNo(x.item_id));
    const notes = f.items.filter(x => oldBy.has(x.item_id) && (oldBy.get(x.item_id) || '') !== (x.note || ''))
      .map(x => `Notiz ${itemNo(x.item_id)}: ${histDiff({ n: oldBy.get(x.item_id) }, { n: x.note }, [['n', '']]).replace(/^: /, '')}`);
    const parts = [histDiff(e, { ...e, ...f }, ECR_HIST),
      added.length ? 'Teile dazu: ' + added.join(', ') : '', removed.length ? 'Teile entfernt: ' + removed.join(', ') : '', ...notes]
      .filter(Boolean);
    if (parts.length) log('ecr', e.id, 'Geändert', `${e.number}: ${parts.join(' · ')}`);
  });
  res.json(_ecrFull(e.id));
});

router.put('/api/ecrs/:id/decision', (req, res) => {
  const e = _ecrOr404(req, res);
  if (!e) return;
  if (e.status !== 'OPEN') return res.status(400).json({ error: 'Über diesen Änderungsantrag ist schon entschieden' });
  const approve = !!req.body?.approve;
  const note = String(req.body?.note ?? '').trim().slice(0, 1000);
  run("UPDATE ecrs SET status=?, decided_by=?, decided_at=datetime('now'), decision_note=? WHERE id=?",
    [approve ? 'APPROVED' : 'REJECTED', _userName(), note, e.id]);
  log('ecr', e.id, approve ? 'Genehmigt' : 'Abgelehnt', `${e.number}${note ? ' – ' + note : ''}`);
  res.json(_ecrFull(e.id));
});

// Umsetzen: je Teil die Revision, in der geändert wird — ein offener Entwurf
// oder eine neue Revision (freigegebene Teile per ECO)
router.post('/api/ecrs/:id/implement', (req, res) => {
  const e = _ecrOr404(req, res);
  if (!e) return;
  if (e.status !== 'APPROVED') return res.status(400).json({ error: 'Umsetzen geht erst nach der Genehmigung' });
  tx(() => {
    for (const x of all('SELECT * FROM ecr_items WHERE ecr_id=?', [e.id])) {
      const rev = _draftRevision(x.item_id, `${e.number}: ${e.title}`);
      if (!rev) continue;
      run('UPDATE ecr_items SET rev_after=? WHERE id=?', [rev.id, x.id]);
      log('item', x.item_id, 'Änderungsantrag umsetzen', `${e.number} → rev${rev.rev}`);
    }
    run("UPDATE ecrs SET status='IN_WORK' WHERE id=?", [e.id]);
    log('ecr', e.id, 'In Umsetzung', e.number);
  });
  res.json(_ecrFull(e.id));
});

router.post('/api/ecrs/:id/close', (req, res) => {
  const e = _ecrOr404(req, res);
  if (!e) return;
  if (e.status !== 'IN_WORK') return res.status(400).json({ error: 'Abschliessen geht erst nach dem Umsetzen' });
  run("UPDATE ecrs SET status='DONE', done_at=datetime('now') WHERE id=?", [e.id]);
  log('ecr', e.id, 'Erledigt', e.number);
  res.json(_ecrFull(e.id));
});

router.delete('/api/ecrs/:id', (req, res) => {
  const e = _ecrOr404(req, res);
  if (!e) return;
  if (!['OPEN', 'REJECTED'].includes(e.status)) {
    return res.status(400).json({ error: 'Genehmigte Änderungsanträge bleiben als Nachweis erhalten' });
  }
  tx(() => {
    run('DELETE FROM ecr_items WHERE ecr_id=?', [e.id]);
    run('DELETE FROM ecrs WHERE id=?', [e.id]);
    log('ecr', e.id, 'Gelöscht', `${e.number} – ${e.title}`);
  });
  res.json({ ok: true });
});
