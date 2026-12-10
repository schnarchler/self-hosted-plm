// Klassifizierung der Teile: Klassen, ihre Merkmale, Verwendung und Umbenennen.

const express = require('express');
const router = express.Router();

module.exports = {
  router, canonicalClass, classFields, parseAttrs, cleanAttrs, normalizeAllClassifications,
};

const datenbank = require('./datenbank');
const { tx, all, count, getSetting } = require('./datenbank');
const { log } = require('./historie');

// Die Liste liegt als JSON in settings.item_classifications (Name + Farbe), am
// Item steht nur der Name als Text. Darum ziehen diese Helfer abweichende
// Schreibweisen auf den Listeneintrag — sonst findet die Suche nach
// „Kaufteil" kein Item mit „kaufteil ". Standardliste wie im Frontend.
const DEFAULT_CLASS_NAMES = ['Eigenteil', 'Kaufteil', 'Normteil', 'Halbzeug', 'Rohmaterial'];
function classificationList() {
  try {
    const raw = getSetting('item_classifications', '');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map(c => typeof c === 'string' ? c : c?.name).filter(Boolean);
    }
  } catch {}
  return DEFAULT_CLASS_NAMES.slice();
}
// Freitext → Name aus der Liste in deren Schreibweise, sonst getrimmt; leer → null.
function canonicalClass(value) {
  const v = String(value ?? '').trim();
  if (!v) return null;
  return classificationList().find(n => n.trim().toLowerCase() === v.toLowerCase()) || v;
}
// Eigenschaften der Klassifizierung: [{ id, label, required }]. Die ID bleibt
// beim Umbenennen des Feldes gleich, die Werte am Item hängen an ihr.
function classFields(name) {
  const c = canonicalClass(name);
  if (!c) return [];
  try {
    const list = JSON.parse(getSetting('item_classifications', '') || '[]');
    const entry = Array.isArray(list) && list.find(x => x && typeof x === 'object' && x.name === c);
    return Array.isArray(entry?.fields) ? entry.fields.filter(f => f?.id && f?.label) : [];
  } catch { return []; }
}
function parseAttrs(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  try { const o = JSON.parse(raw || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; }
}
// Nur Felder der Klassifizierung behalten, leere Werte weglassen
function cleanAttrs(values, fields) {
  values = parseAttrs(values);
  const out = {};
  for (const f of fields) {
    const v = String(values?.[f.id] ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (v) out[f.id] = v;
  }
  return Object.keys(out).length ? JSON.stringify(out) : null;
}
function normalizeAllClassifications() {
  let n = 0;
  for (const r of all('SELECT id, classification FROM items WHERE classification IS NOT NULL')) {
    const c = canonicalClass(r.classification);
    if (c !== r.classification) { datenbank.db.run('UPDATE items SET classification=? WHERE id=?', [c, r.id]); n++; }
  }
  return n;
}

// ── KLASSIFIZIERUNG: VERWENDUNG UND UMBENENNEN ────────────────
// Verwendung je Wert, auch für Werte, die nicht (mehr) in der Liste stehen
router.get('/api/classifications/usage', (req, res) => {
  const list = classificationList().map(n => n.toLowerCase());
  const usage = all(`SELECT TRIM(classification) as name, COUNT(*) as count FROM items
    WHERE classification IS NOT NULL AND TRIM(classification)!=''
    GROUP BY LOWER(TRIM(classification)) ORDER BY name`);
  usage.forEach(u => { u.in_list = list.includes(u.name.toLowerCase()); });
  res.json({ usage, without: count("SELECT COUNT(*) as c FROM items WHERE classification IS NULL OR TRIM(classification)=''") });
});

// Neuen Namen auf alle Items übertragen; to = '' entfernt die Klassifizierung.
// Mehrere Umbenennungen (auch A↔B) laufen über Platzhalter, damit keine die
// andere überschreibt.
router.post('/api/classifications/rename', (req, res) => {
  const renames = (Array.isArray(req.body?.renames) ? req.body.renames : [])
    .map(r => ({ from: String(r?.from ?? '').trim(), to: String(r?.to ?? '').trim() }))
    .filter(r => r.from && r.from !== r.to);
  const result = [];
  // Voreinstellungen vorher lesen, damit auch ein Tausch A↔B richtig ankommt
  const defaults = ['default_class_own', 'default_class_bought']
    .map(key => [key, getSetting(key, '').trim().toLowerCase()]);
  tx(() => {
    const tag = '__umbenennen_' + Date.now() + '_';
    renames.forEach((r, i) => datenbank.db.run('UPDATE items SET classification=? WHERE LOWER(TRIM(classification))=LOWER(?)', [tag + i, r.from]));
    renames.forEach((r, i) => {
      const n = count('SELECT COUNT(*) as c FROM items WHERE classification=?', [tag + i]);
      datenbank.db.run('UPDATE items SET classification=? WHERE classification=?', [r.to || null, tag + i]);
      result.push({ ...r, items: n });
      // Voreinstellungen für neue Teile ziehen mit
      for (const [key, value] of defaults) {
        if (value === r.from.toLowerCase()) datenbank.db.run('UPDATE settings SET value=? WHERE key=?', [r.to, key]);
      }
      if (n) log('settings', 0, r.to ? 'Klassifizierung umbenannt' : 'Klassifizierung entfernt',
        r.to ? `${r.from} → ${r.to} (${n} Item${n === 1 ? '' : 's'})` : `${r.from} (${n} Item${n === 1 ? '' : 's'})`);
    });
  });
  res.json({ renamed: result.reduce((s, r) => s + r.items, 0), renames: result });
});
