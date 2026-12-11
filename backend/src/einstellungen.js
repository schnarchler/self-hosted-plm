// Einstellungen, Firmenlogo, Drucker, Düsen und Materialvorlagen.

const express = require('express');
const multer = require('multer');
const router = express.Router();

module.exports = { router };

const datenbank = require('./datenbank');
const { saveDb, run, get, all, runGetId, getSetting } = require('./datenbank');
const { classFields, cleanAttrs } = require('./klassifizierung');
const { _keepUser } = require('./benutzer');

// Firmenlogo für Angebote, Rechnungen usw. — als Data-URL in den Einstellungen,
// damit es in jeder Sicherung steckt. /api/settings lädt bei jedem Seitenstart,
// dort steht deshalb nur company_logo_at (Zeitpunkt = Version des Logos).
const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];
const LOGO_KEYS = ['company_logo', 'company_logo_at'];
const uploadLogo = _keepUser(multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024 } }));
function _publicSettings() {
  const s = Object.fromEntries(all('SELECT key, value FROM settings').map(r => [r.key, r.value]));
  delete s.company_logo;
  return s;
}

router.get('/api/settings', (req, res) => {
  res.json(_publicSettings());
});

router.get('/api/settings/logo', (req, res) => {
  const m = /^data:([\w/+.-]+);base64,(.+)$/.exec(getSetting('company_logo', ''));
  if (!m) return res.status(404).json({ error: 'Kein Logo hinterlegt' });
  res.setHeader('Content-Type', m[1]);
  // Ein SVG kann Skripte enthalten — direkt im Browser geöffnet laufen sie so nicht
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-cache');
  res.send(Buffer.from(m[2], 'base64'));
});

router.post('/api/settings/logo', (req, res) => uploadLogo.single('file')(req, res, err => {
  if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Das Logo ist zu gross (höchstens 2 MB)' : err.message });
  const f = req.file;
  if (!f || !LOGO_TYPES.includes(f.mimetype)) return res.status(400).json({ error: 'Bitte ein Bild wählen: PNG, JPG, WebP oder SVG' });
  const vals = [`data:${f.mimetype};base64,${f.buffer.toString('base64')}`, String(Date.now())];
  LOGO_KEYS.forEach((k, i) => datenbank.db.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', [k, vals[i]]));
  saveDb();
  res.json(_publicSettings());
}));

router.delete('/api/settings/logo', (req, res) => {
  datenbank.db.run(`DELETE FROM settings WHERE key IN (${LOGO_KEYS.map(() => '?').join(',')})`, LOGO_KEYS);
  saveDb();
  res.json(_publicSettings());
});

// Nicht hierüber: das Logo (/api/settings/logo), das Checkout-Verzeichnis
// (/api/checkout-dir — es steht in plm.config, pro PC) und der Datenstand
const SETTINGS_ELSEWHERE = [...LOGO_KEYS, 'checkout_dir', 'data_stand'];

// Neue, noch leere Installation: Die Vorgaben (Fusszeilen, Zahlungsbedingungen,
// Klassifizierungen, Nummernpräfixe) folgen der Sprache, solange es keine Daten
// gibt — auch beim Zurückwechseln. Ein Wert wird nur ersetzt, wenn er noch der
// Vorgabe einer Sprache entspricht; eigene Texte bleiben. Mit Daten ändert eine
// Sprachwahl nichts mehr an den Vorgaben.
const FRESH_DEFAULTS = {
  de: {
    default_payment_terms: '30 Tage netto',
    invoice_footer: 'Bitte begleichen Sie den Betrag gemäss Zahlungsbedingungen. Vielen Dank!',
    quote_footer: 'Dieses Angebot ist freibleibend. Preise exkl. MwSt., sofern nicht anders angegeben.',
    order_footer: 'Bitte prüfen Sie den Auftrag und senden Sie ihn bestätigt oder abgelehnt an uns zurück. Vielen Dank!',
    prefix_order: '', prefix_delivery: '', prefix_customer: '', prefix_po: '', prefix_supplier: '',   // leer = AUF, LS, KD, EK, LF
    item_classifications: '',                                                                         // leer = Standardliste im Code
  },
  en: {
    default_payment_terms: '30 days net',
    invoice_footer: 'Please pay the amount in accordance with the payment terms. Thank you!',
    quote_footer: 'This quote is non-binding. Prices excl. VAT unless stated otherwise.',
    order_footer: 'Please check the order and return it to us confirmed or declined. Thank you!',
    prefix_order: 'ORD', prefix_delivery: 'PRD', prefix_customer: 'CUS', prefix_po: 'PO', prefix_supplier: 'SUP',
    item_classifications: JSON.stringify([['In-house part', '#9db4ff'], ['Purchased part', '#79dde3'], ['Standard part', '#f5c061'],
      ['Semi-finished product', '#c4a2ff'], ['Raw material', '#9aa3b2']].map(([name, color]) => ({ name, color }))),
  },
};
function isFreshInstall() {
  return !['projects', 'items', 'customers', 'orders', 'deliveries', 'suppliers', 'purchase_orders', 'inventory_items',
    'raw_materials', 'standard_parts'].some(t => get(`SELECT 1 AS y FROM ${t} LIMIT 1`));
}
function applyFreshDefaults(lang) {
  const target = FRESH_DEFAULTS[lang];
  if (!target || !isFreshInstall()) return;
  for (const [k, v] of Object.entries(target)) {
    const cur = getSetting(k, '');
    if (!Object.values(FRESH_DEFAULTS).some(d => d[k] === cur)) continue;   // eigener Text
    if (v) datenbank.db.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', [k, v]);
    else datenbank.db.run('DELETE FROM settings WHERE key=?', [k]);
  }
}

router.put('/api/settings', (req, res) => {
  if (req.body?.ui_lang) applyFreshDefaults(req.body.ui_lang);
  Object.entries(req.body).filter(([k]) => !SETTINGS_ELSEWHERE.includes(k)).forEach(([k, v]) => {
    datenbank.db.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', [k, String(v??'')]);
  });
  // Entfernte Eigenschaften: ihre Werte an den Items gleich mit löschen
  if ('item_classifications' in req.body) {
    for (const it of all('SELECT id, classification, attributes FROM items WHERE attributes IS NOT NULL')) {
      const kept = cleanAttrs(it.attributes, classFields(it.classification));
      if (kept !== it.attributes) datenbank.db.run('UPDATE items SET attributes=? WHERE id=?', [kept, it.id]);
    }
  }
  saveDb();
  res.json(_publicSettings());
});

// -- PRINTERS --------------------------------------------------
router.get('/api/printers', (req, res) => res.json(all('SELECT * FROM printers ORDER BY name')));
router.post('/api/printers', (req, res) => {
  const { name, cost_per_hour } = req.body;
  if (!name) return res.status(400).json({ error: 'Name fehlt' });
  const id = runGetId('INSERT INTO printers (name,cost_per_hour) VALUES (?,?)', [name, cost_per_hour||0]);
  res.json(get('SELECT * FROM printers WHERE id=?', [id]));
});
router.put('/api/printers/:id', (req, res) => {
  const name = String(req.body.name ?? '').trim();
  if (!name) return res.status(400).json({ error: 'Name fehlt' });
  const before = get('SELECT * FROM printers WHERE id=?', [req.params.id]);
  if (!before) return res.status(404).json({ error: 'Nicht gefunden' });
  const cost = parseFloat(req.body.cost_per_hour);
  run('UPDATE printers SET name=?,cost_per_hour=? WHERE id=?', [name, Number.isFinite(cost) && cost > 0 ? cost : 0, before.id]);
  // Auftragspositionen verweisen über den Namen auf den Drucker — umbenennen
  // soll ihnen die Druckkosten nicht wegnehmen
  if (before.name !== name) run('UPDATE order_items SET printer_name=? WHERE printer_name=?', [name, before.name]);
  res.json(get('SELECT * FROM printers WHERE id=?', [before.id]));
});
router.delete('/api/printers/:id', (req, res) => {
  run('DELETE FROM printers WHERE id=?', [req.params.id]);
  res.json({ success: true });
});

// -- NOZZLES ---------------------------------------------------
router.get('/api/nozzles', (req, res) => res.json(all('SELECT * FROM nozzles ORDER BY CAST(size AS REAL)')));
router.post('/api/nozzles', (req, res) => {
  const { size } = req.body;
  if (!size) return res.status(400).json({ error: 'Grösse fehlt' });
  const id = runGetId('INSERT INTO nozzles (size) VALUES (?)', [size]);
  res.json(get('SELECT * FROM nozzles WHERE id=?', [id]));
});
router.delete('/api/nozzles/:id', (req, res) => {
  run('DELETE FROM nozzles WHERE id=?', [req.params.id]);
  res.json({ success: true });
});

// -- MATERIAL PRESETS ------------------------------------------
router.get('/api/material-presets', (req, res) => res.json(all('SELECT * FROM material_presets ORDER BY name')));
router.post('/api/material-presets', (req, res) => {
  const { name, print_temp, bed_temp, nozzle, filament_price_kg, notes } = req.body;
  if (!name) return res.status(400).json({ error: 'Name fehlt' });
  const id = runGetId('INSERT INTO material_presets (name,print_temp,bed_temp,nozzle,filament_price_kg,notes) VALUES (?,?,?,?,?,?)',
    [name, print_temp||'', bed_temp||'', nozzle||'', filament_price_kg||null, notes||'']);
  res.json(get('SELECT * FROM material_presets WHERE id=?', [id]));
});
router.put('/api/material-presets/:id', (req, res) => {
  const { name, print_temp, bed_temp, nozzle, filament_price_kg, notes } = req.body;
  run('UPDATE material_presets SET name=?,print_temp=?,bed_temp=?,nozzle=?,filament_price_kg=?,notes=? WHERE id=?',
    [name, print_temp||'', bed_temp||'', nozzle||'', filament_price_kg||null, notes||'', req.params.id]);
  res.json(get('SELECT * FROM material_presets WHERE id=?', [req.params.id]));
});
router.delete('/api/material-presets/:id', (req, res) => {
  run('DELETE FROM material_presets WHERE id=?', [req.params.id]);
  res.json({ success: true });
});
