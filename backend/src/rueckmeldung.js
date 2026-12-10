// Rückmeldungen (Fehler und Ideen) an die Admins.

const express = require('express');
const router = express.Router();

module.exports = { router };

const { run, get, all, runGetId } = require('./datenbank');
const { _userName } = require('./rueckverfolgung');
const { APP_VERSION } = require('./version');

// Einreichen darf jede Person, lesen und erledigen nur Admins. Den Kontext
// schickt der Browser mit; Version und Browser ergänzt der Server.
const FEEDBACK_KINDS = ['BUG', 'IDEA'];

router.post('/api/feedback', (req, res) => {
  const kind = req.body?.kind;
  const text = String(req.body?.text ?? '').trim().slice(0, 5000);
  if (!FEEDBACK_KINDS.includes(kind)) return res.status(400).json({ error: 'Fehler oder Idee?' });
  if (!text) return res.status(400).json({ error: 'Bitte kurz beschreiben' });
  const c = req.body?.context && typeof req.body.context === 'object' ? req.body.context : {};
  const short = (v, n = 300) => v == null ? undefined : String(v).slice(0, n);
  const context = {
    view: short(c.view, 60), item: short(c.item, 200),
    screen: short(c.screen, 40), errors: Array.isArray(c.errors) ? c.errors.slice(-5).map(e => short(e, 500)) : undefined,
    version: [APP_VERSION.version, APP_VERSION.commit].filter(Boolean).join(' '), browser: short(req.headers['user-agent']),
  };
  const id = runGetId('INSERT INTO feedback (kind,text,context,user_id,user_name) VALUES (?,?,?,?,?)',
    [kind, text, JSON.stringify(context), req.plmUser?.id ?? null, _userName()]);
  res.json({ id });
});

const _feedbackRow = f => f && { ...f, context: (() => { try { return JSON.parse(f.context || '{}'); } catch { return {}; } })() };
router.get('/api/feedback', (req, res) => {
  res.json(all("SELECT * FROM feedback ORDER BY status='DONE', id DESC").map(_feedbackRow));
});

// Erledigt oder wieder offen
router.put('/api/feedback/:id', (req, res) => {
  const f = get('SELECT * FROM feedback WHERE id=?', [req.params.id]);
  if (!f) return res.status(404).json({ error: 'Nicht gefunden' });
  const done = !!req.body?.done;
  run(`UPDATE feedback SET status=?, done_by=?, done_at=${done ? "datetime('now')" : 'NULL'} WHERE id=?`,
    [done ? 'DONE' : 'OPEN', done ? _userName() : null, f.id]);
  res.json(_feedbackRow(get('SELECT * FROM feedback WHERE id=?', [f.id])));
});

router.delete('/api/feedback/:id', (req, res) => {
  run('DELETE FROM feedback WHERE id=?', [req.params.id]);
  res.json({ ok: true });
});
