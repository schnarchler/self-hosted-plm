// Zeiterfassung.

const express = require('express');
const router = express.Router();

module.exports = { router };

const { run, get, all, runGetId } = require('./datenbank');
const { rateForUser, teRateSql, devTimeByUser, projectTimeByUser, stdHourlyRate } = require('./kosten');
const { publicUser } = require('./benutzer');

// Stundensätze und Kosten sehen nur Admins (allein ist man Admin)
const seesRates = req => req.plmMode !== 'team' || req.plmUser?.role === 'admin';
function hideRates(req, rows) {
  if (!seesRates(req)) rows.forEach(r => { delete r.hourly_rate; delete r.rate; delete r.cost; });
  return rows;
}
// Zeiten direkt an einem Teil, Auftrag oder Projekt (beim Projekt ohne die seiner Teile)
router.get('/api/time-entries', (req, res) => {
  const { order_id, item_id, project_id } = req.query;
  const col = item_id ? 'item_id' : order_id ? 'order_id' : project_id ? 'project_id' : null;
  if (!col) return res.status(400).json({ error: 'Auftrag, Projekt oder Item fehlt' });
  const sql = `SELECT te.*, ${teRateSql()} AS rate, u.name AS user_name, u.color AS user_color, u.job_title AS user_job_title
    FROM time_entries te LEFT JOIN users u ON u.id = te.user_id WHERE te.${col}=? AND te.deleted_at IS NULL ORDER BY te.date DESC, te.id DESC`;
  const rows = all(sql, [item_id || order_id || project_id]);
  // Verrechenbare Zeit im Auftrag: zum Standard-Stundensatz, wie auf der Rechnung
  // (sehen alle); der interne Satz der Person weiterhin nur Admins
  if (col === 'order_id') { const br = stdHourlyRate(); rows.forEach(r => { if (r.billable) r.bill_rate = br; }); }
  res.json(hideRates(req, rows));
});
// Zeiten einer Person (oder „none“: ohne Person) nach Projekt und Teil bzw.
// Auftrag, optional im Zeitraum from..to (YYYY-MM-DD). Nur für Admins (ADMIN_READ).
router.get('/api/users/:id/time-report', (req, res) => {
  const none = req.params.id === 'none';
  const user = none ? null : get('SELECT id, name, color, job_title, hourly_rate FROM users WHERE id=?', [req.params.id]);
  if (!none && !user) return res.status(404).json({ error: 'Nicht gefunden' });
  const day = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null;
  const from = day(req.query.from), to = day(req.query.to);
  const where = [none ? 'te.user_id IS NULL' : 'te.user_id = ?'], params = none ? [] : [user.id];
  if (from) { where.push('te.date >= ?'); params.push(from); }
  if (to) { where.push('te.date <= ?'); params.push(to); }
  const rows = all(`SELECT te.id, te.date, te.hours, te.billable, te.description, ${teRateSql()} AS rate,
      COALESCE(te.item_id, te.deleted_item_id) AS item_id, i.item_number, i.name AS item_name, i.item_type,
      te.project_id AS te_project_id,
      p.id AS project_id, p.number AS project_number, p.name AS project_name, p.color AS project_color,
      COALESCE(te.order_id, te.deleted_order_id) AS order_id, o.number AS order_number, o.title AS order_title,
      te.deleted_at, te.deleted_label, te.deleted_project_id, te.deleted_project_label
    FROM time_entries te
    LEFT JOIN users u ON u.id = te.user_id
    LEFT JOIN items i ON i.id = te.item_id AND te.deleted_at IS NULL
    LEFT JOIN orders o ON o.id = te.order_id AND te.deleted_at IS NULL
    -- Gelöschtes Teil in einem Projekt, das es noch gibt: dort einordnen
    -- Zeit direkt am Projekt: dort, solange es das Projekt gibt
    LEFT JOIN projects p ON p.id = COALESCE(i.project_id, te.project_id, te.deleted_project_id)
    WHERE ${where.join(' AND ')}
    ORDER BY te.date DESC, te.id DESC`, params);

  // Summen: Stunden, Kosten (nur Stunden mit Satz), Stunden ohne Satz
  const acc = (o, r) => {
    o.hours += r.hours || 0;
    if (r.rate != null) o.cost = (o.cost || 0) + (r.hours || 0) * r.rate; else o.unpriced_hours += r.hours || 0;
    o.entries = (o.entries || 0) + 1;
    if (!o.last || r.date > o.last) o.last = r.date;
    return o;
  };
  const blank = extra => ({ hours: 0, cost: null, unpriced_hours: 0, ...extra });
  const projects = new Map(), orders = new Map(), total = blank({ billable_hours: 0 });
  for (const r of rows) {
    acc(total, r);
    if (r.billable) total.billable_hours += r.hours || 0;
    const gone = !!r.deleted_at;
    if (r.item_id || r.te_project_id) {
      // Projekt gibt es noch (auch bei gelöschtem Teil) oder es ist mitgelöscht
      const pk = r.project_id != null ? 'p' + r.project_id : 'dp' + (r.deleted_project_id ?? '') + ':' + (r.deleted_project_label ?? '');
      if (!projects.has(pk)) projects.set(pk, blank(r.project_id != null
        ? { id: r.project_id, number: r.project_number, name: r.project_name, color: r.project_color, items: new Map() }
        : { id: null, number: null, name: r.deleted_project_label, deleted: true, items: new Map() }));
      const p = acc(projects.get(pk), r);
      // Zeit direkt am Projekt: eine eigene Zeile neben den Teilen
      const ik = !r.item_id ? 'project' : (gone ? 'd' : '') + r.item_id;
      if (!p.items.has(ik)) p.items.set(ik, blank(!r.item_id ? { id: null, project_level: true }
        : gone ? { id: null, item_number: null, name: r.deleted_label, deleted: true }
        : { id: r.item_id, item_number: r.item_number, name: r.item_name, item_type: r.item_type }));
      acc(p.items.get(ik), r);
    } else if (r.order_id) {
      const ok = (gone ? 'd' : '') + r.order_id;
      if (!orders.has(ok)) orders.set(ok, blank(gone
        ? { id: null, number: null, title: r.deleted_label, deleted: true, billable_hours: 0 }
        : { id: r.order_id, number: r.order_number, title: r.order_title, billable_hours: 0 }));
      const o = acc(orders.get(ok), r);
      if (r.billable) o.billable_hours += r.hours || 0;
    }
  }
  const byHours = (a, b) => b.hours - a.hours;
  res.json({
    user: user ? publicUser(user) : null, hourly_rate: user?.hourly_rate ?? null, from, to, total,
    projects: [...projects.values()].map(p => ({ ...p, items: [...p.items.values()].sort(byHours) })).sort(byHours),
    orders: [...orders.values()].sort(byHours),
    // Monate für die Verlaufsleiste (YYYY-MM → Stunden)
    months: Object.entries(rows.reduce((m, r) => { const k = String(r.date || '').slice(0, 7); if (k) m[k] = (m[k] || 0) + (r.hours || 0); return m; }, {}))
      .sort(([a], [b]) => a.localeCompare(b)).map(([month, hours]) => ({ month, hours })),
  });
});
router.get('/api/projects/:id/time-summary', (req, res) => {
  if (!get('SELECT id FROM projects WHERE id=?', [req.params.id])) return res.status(404).json({ error: 'Nicht gefunden' });
  res.json(hideRates(req, projectTimeByUser(Number(req.params.id))));
});
router.get('/api/items/:id/time-summary', (req, res) => {
  if (!get('SELECT id FROM items WHERE id=?', [req.params.id])) return res.status(404).json({ error: 'Nicht gefunden' });
  res.json(hideRates(req, devTimeByUser(Number(req.params.id))));
});

// Von und Bis gelten nur zusammen und nur als HH:MM — sonst bleibt es bei der Dauer
function _timeRange({ start_time, end_time }) {
  const ok = t => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
  return ok(start_time) && ok(end_time) ? [start_time, end_time] : [null, null];
}
// Im Team erfassen nur Admins Zeiten für andere — alle anderen nur für sich
// selbst, und sie bearbeiten oder löschen nur ihre eigenen Einträge
const ownTimeOnly = req => req.plmMode === 'team' && req.plmUser?.role !== 'admin';
function _ownTimeEntry(req, res) {
  const te = get('SELECT id, user_id FROM time_entries WHERE id=?', [req.params.id]);
  if (!te) { res.status(404).json({ error: 'Nicht gefunden' }); return null; }
  if (ownTimeOnly(req) && te.user_id !== req.plmUser.id) {
    res.status(403).json({ error: 'Nur eigene Zeiten — Zeiten anderer Personen erfasst der Admin.' });
    return null;
  }
  return te;
}
// Person des Eintrags: mitgeschickt (leer = niemand) oder wer gerade dran ist
function _timeUser(req) {
  if (ownTimeOnly(req)) return req.plmUser.id;
  if (!Object.prototype.hasOwnProperty.call(req.body, 'user_id')) return req.plmUser?.id ?? null;
  const id = parseInt(req.body.user_id);
  return id && get('SELECT id FROM users WHERE id=?', [id]) ? id : null;
}

router.post('/api/time-entries', (req, res) => {
  const { order_id, item_id, date, hours, description, billable } = req.body;
  // Genau ein Ziel: Teil, Auftrag oder Projekt. Ein Projekt nur, wenn es das gibt.
  const project_id = !order_id && !item_id ? +req.body.project_id || null : null;
  if (!order_id && !item_id && !project_id) return res.status(400).json({ error: 'Auftrag, Projekt oder Item fehlt' });
  if (project_id && !get('SELECT 1 AS y FROM projects WHERE id=?', [project_id])) return res.status(400).json({ error: 'Projekt nicht gefunden' });
  if (hours == null) return res.status(400).json({ error: 'Stunden fehlen' });
  const userId = _timeUser(req);   // Satz dieser Person wird mit dem Eintrag festgehalten
  const id = runGetId(
    'INSERT INTO time_entries (order_id,item_id,project_id,date,hours,description,billable,start_time,end_time,user_id,hourly_rate) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    [order_id||null, item_id||null, project_id, date||new Date().toISOString().slice(0,10), parseFloat(hours), description||'', billable?1:0, ..._timeRange(req.body),
     userId, rateForUser(userId)]
  );
  res.json(hideRates(req, [get('SELECT * FROM time_entries WHERE id=?', [id])])[0]);
});

router.put('/api/time-entries/:id', (req, res) => {
  if (!_ownTimeEntry(req, res)) return;
  const { date, hours, description, billable } = req.body;
  run('UPDATE time_entries SET date=?,hours=?,description=?,billable=?,start_time=?,end_time=? WHERE id=?',
    [date, parseFloat(hours), description||'', billable?1:0, ..._timeRange(req.body), req.params.id]);
  // Person nur ändern, wenn sie mitgeschickt wird. Andere Person: deren heutiger
  // Satz. Gleiche Person: der festgehaltene Satz bleibt.
  if (Object.prototype.hasOwnProperty.call(req.body, 'user_id')) {
    const before = get('SELECT user_id FROM time_entries WHERE id=?', [req.params.id]);
    const userId = _timeUser(req);
    if (before && (before.user_id ?? null) !== userId)
      run('UPDATE time_entries SET user_id=?, hourly_rate=? WHERE id=?', [userId, rateForUser(userId), req.params.id]);
  }
  res.json(hideRates(req, [get('SELECT * FROM time_entries WHERE id=?', [req.params.id])])[0]);
});

router.delete('/api/time-entries/:id', (req, res) => {
  if (!_ownTimeEntry(req, res)) return;
  run('DELETE FROM time_entries WHERE id=?', [req.params.id]);
  res.json({ success: true });
});

// ── STOPPUHR ──────────────────────────────────────────────────
// Eine laufende Uhr pro Person. Gestoppt wird im Browser: Der Dialog schlägt
// Von–Bis vor, legt den Eintrag über POST /api/time-entries an und löscht dann
// die Uhr — so lässt sich eine vergessene Uhr vor dem Speichern korrigieren.
const _timerKey = req => req.plmUser?.id ?? 0;
function _timerOf(req) {
  const t = get('SELECT * FROM time_timers WHERE user_key=?', [_timerKey(req)]);
  if (!t) return null;
  // Ohne Zuordnung gestartet: das Ziel wird erst beim Stoppen gewählt
  if (!t.item_id && !t.project_id && !t.order_id)
    return { id: t.id, kind: 'none', target_id: null, started_at: t.started_at, description: t.description || '', target: null, missing: false };
  const target = t.item_id
    ? get('SELECT id, item_number AS number, name, item_type, project_id FROM items WHERE id=?', [t.item_id])
    : t.project_id ? get('SELECT id, number, name FROM projects WHERE id=?', [t.project_id])
    : get('SELECT id, number, title AS name FROM orders WHERE id=?', [t.order_id]);
  const kind = t.item_id ? 'item' : t.project_id ? 'project' : 'order';
  return { id: t.id, kind, target_id: t.item_id || t.project_id || t.order_id, started_at: t.started_at,
    description: t.description || '', target: target || null, missing: !target };
}
router.get('/api/timer', (req, res) => res.json(_timerOf(req)));
// Ziel aus dem Body prüfen: { item_id | project_id | order_id }; unassigned: true = ohne Ziel
function _timerTarget(body, res) {
  const item_id = +body.item_id || null;
  const project_id = item_id ? null : +body.project_id || null;
  const order_id = item_id || project_id ? null : +body.order_id || null;
  if (!item_id && !project_id && !order_id) {
    if (body.unassigned) return { item_id: null, project_id: null, order_id: null };
    res.status(400).json({ error: 'Auftrag, Projekt oder Item fehlt' }); return null;
  }
  if (item_id && !get('SELECT 1 AS y FROM items WHERE id=?', [item_id])) { res.status(400).json({ error: 'Item nicht gefunden' }); return null; }
  if (project_id && !get('SELECT 1 AS y FROM projects WHERE id=?', [project_id])) { res.status(400).json({ error: 'Projekt nicht gefunden' }); return null; }
  if (order_id && !get('SELECT 1 AS y FROM orders WHERE id=?', [order_id])) { res.status(400).json({ error: 'Auftrag nicht gefunden' }); return null; }
  return { item_id, project_id, order_id };
}
router.post('/api/timer', (req, res) => {
  if (_timerOf(req)) return res.status(409).json({ error: 'Es läuft schon eine Stoppuhr — erst stoppen', timer: _timerOf(req) });
  const t = _timerTarget(req.body, res);
  if (!t) return;
  run('INSERT INTO time_timers (user_key, item_id, project_id, order_id, started_at, description) VALUES (?,?,?,?,?,?)',
    [_timerKey(req), t.item_id, t.project_id, t.order_id, new Date().toISOString(), String(req.body.description || '').slice(0, 500)]);
  res.json(_timerOf(req));
});
// Laufende Uhr nachträglich zuordnen (z. B. sobald das Teil angelegt ist) — sie läuft weiter
router.put('/api/timer', (req, res) => {
  if (!_timerOf(req)) return res.status(404).json({ error: 'Keine Stoppuhr läuft' });
  const t = _timerTarget({ ...req.body, unassigned: false }, res);
  if (!t) return;
  run('UPDATE time_timers SET item_id=?, project_id=?, order_id=? WHERE user_key=?', [t.item_id, t.project_id, t.order_id, _timerKey(req)]);
  res.json(_timerOf(req));
});
router.delete('/api/timer', (req, res) => {
  run('DELETE FROM time_timers WHERE user_key=?', [_timerKey(req)]);
  res.json({ success: true });
});

// ── ERINNERUNG: GEARBEITET, KEINE ZEIT ERFASST ────────────────
// Tage der letzten Woche (ohne heute), an denen die Person in PLM etwas geändert
// hat (Teile, Revisionen, Projekte), aber keine Zeit erfasst ist. Je Tag die
// meistbearbeiteten Teile und Projekte als Vorschlag zum Nachtragen.
// Allein oder ohne Personen zählen die Einträge ohne Person.
const REMIND_DAYS = 7;
const _isoDay = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? String(s) : null;
router.get('/api/time-reminder', (req, res) => {
  const uid = req.plmUser?.id ?? 0;
  // Bezugstag: der heutige Tag des Browsers (die Zeiten tragen dessen Datum)
  const today = _isoDay(req.query.today) || get("SELECT date('now','localtime') AS d").d;
  const from = get('SELECT date(?, ?) AS d', [today, `-${REMIND_DAYS} days`]).d;
  const rows = all(`SELECT date(created_at,'localtime') AS day, entity_type, entity_id FROM changelog
    WHERE COALESCE(user_id,0)=? AND entity_type IN ('item','revision','project')
      AND date(created_at,'localtime') >= ? AND date(created_at,'localtime') < ?`, [uid, from, today]);
  const booked = new Set(all(`SELECT DISTINCT date FROM time_entries WHERE COALESCE(user_id,0)=? AND deleted_at IS NULL
    AND date >= ? AND date < ?`, [uid, from, today]).map(r => r.date));

  const itemOf = new Map(), revItem = new Map(), projOf = new Map();
  const item = id => {
    if (!itemOf.has(id)) itemOf.set(id, get('SELECT id, item_number, name, item_type, project_id FROM items WHERE id=?', [id]) || null);
    return itemOf.get(id);
  };
  const project = id => {
    if (!projOf.has(id)) projOf.set(id, get('SELECT id, number, name FROM projects WHERE id=?', [id]) || null);
    return projOf.get(id);
  };
  // Dokumente nehmen keine Zeit auf: dafür ihr Projekt
  const targetOf = r => {
    let it = null;
    if (r.entity_type === 'project') {
      const p = project(r.entity_id);
      return p && { kind: 'project', id: p.id, number: p.number, name: p.name };
    }
    if (r.entity_type === 'revision') {
      if (!revItem.has(r.entity_id)) revItem.set(r.entity_id, get('SELECT item_id FROM revisions WHERE id=?', [r.entity_id])?.item_id ?? null);
      it = revItem.get(r.entity_id) && item(revItem.get(r.entity_id));
    } else it = item(r.entity_id);
    if (!it) return null;
    if (it.item_type === 'doc') {
      const p = it.project_id && project(it.project_id);
      return p && { kind: 'project', id: p.id, number: p.number, name: p.name };
    }
    return { kind: 'item', id: it.id, number: it.item_number, name: it.name, item_type: it.item_type };
  };

  const days = new Map();
  for (const r of rows) {
    if (booked.has(r.day)) continue;
    const d = days.get(r.day) || { date: r.day, changes: 0, targets: new Map() };
    d.changes++;
    const t = targetOf(r);
    if (t) {
      const key = t.kind + ':' + t.id;
      const had = d.targets.get(key);
      d.targets.set(key, had ? { ...had, changes: had.changes + 1 } : { ...t, changes: 1 });
    }
    days.set(r.day, d);
  }
  res.json([...days.values()].sort((a, b) => b.date.localeCompare(a.date)).map(d => ({
    date: d.date, changes: d.changes,
    targets: [...d.targets.values()].sort((a, b) => b.changes - a.changes).slice(0, 6),
  })));
});
