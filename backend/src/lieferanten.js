// Lieferanten.

const express = require('express');
const router = express.Router();

module.exports = { router, splitAddress };

const { run, tx, get, all, runGetId } = require('./datenbank');
const { nextSupplierNumber } = require('./nummern');
const { log, logChanges, _histDoc, SUPPLIER_HIST, erpLog } = require('./historie');

// "Musterstrasse 1\n8000 Zürich\nSchweiz" oder "Musterstrasse 1, CH-8000 Zürich"
// → { street, postal_code, city, country }; ohne erkennbare PLZ-Zeile null
function splitAddress(text) {
  const parts = String(text || '').split(/\r?\n|,/).map(p => p.trim()).filter(Boolean);
  const re = /^(?:[A-Z]{1,2}[- ]?)?(\d{4,5})\s+(.+)$/;
  const i = parts.findIndex(p => re.test(p));
  if (i < 0) return null;
  const m = parts[i].match(re);
  return { street: parts.slice(0, i).join(', '), postal_code: m[1], city: m[2], country: parts.slice(i + 1).join(', ') };
}
// Freitext-Adresse für Belege (Bestell-PDF) aus den Einzelfeldern
function supplierAddressFields(body, current) {
  const street = body.street || '', postal_code = body.postal_code || '', city = body.city || '', country = body.country || '';
  const structured = street || postal_code || city;
  const address = structured
    ? [street, [postal_code, city].filter(Boolean).join(' '), country].filter(Boolean).join('\n')
    : (body.address ?? current?.address ?? '');
  return { street, postal_code, city, country, address };
}

// Offen = noch nicht erhalten; Volumen = tatsächlich bestellt
const PO_OPEN_STATUSES = ['DRAFT', 'ORDERED'];
const PO_VOLUME_STATUSES = ['ORDERED', 'RECEIVED'];

router.get('/api/suppliers', (req, res) => {
  const suppliers = all('SELECT * FROM suppliers ORDER BY name COLLATE NOCASE');
  const pos = all(`
    SELECT po.supplier_id, po.status, COALESCE(po.order_date, substr(po.created_at,1,10)) as activity_date,
      COALESCE(SUM(poi.quantity * poi.unit_price), 0) as total
    FROM purchase_orders po LEFT JOIN purchase_order_items poi ON poi.po_id = po.id
    WHERE po.supplier_id IS NOT NULL GROUP BY po.id`);
  const bySupplier = {};
  pos.forEach(p => (bySupplier[p.supplier_id] ??= []).push(p));
  const invCount = Object.fromEntries(all(
    'SELECT supplier_id, COUNT(*) as n FROM inventory_items WHERE supplier_id IS NOT NULL GROUP BY supplier_id'
  ).map(r => [r.supplier_id, r.n]));
  suppliers.forEach(s => {
    const list = bySupplier[s.id] || [];
    s.po_count = list.length;
    s.open_po_count = list.filter(p => PO_OPEN_STATUSES.includes(p.status)).length;
    s.volume = list.filter(p => PO_VOLUME_STATUSES.includes(p.status)).reduce((a, p) => a + p.total, 0);
    s.last_activity = list.reduce((m, p) => (p.activity_date > m ? p.activity_date : m), '') || null;
    s.inventory_count = invCount[s.id] || 0;
  });
  res.json(suppliers);
});

// Website eines Lieferanten: eine Zeile ohne Leerzeichen, so wie eingetippt
// (www.firma.ch oder https://…) — den Link baut die Oberfläche
const _website = v => String(v ?? '').replace(/\s+/g, '');
router.post('/api/suppliers', (req, res) => {
  const { name, contact_person, email, phone, notes } = req.body;
  if (!name) return res.status(400).json({ error: 'Name fehlt' });
  const a = supplierAddressFields(req.body);
  const number = nextSupplierNumber();
  const id = runGetId(`INSERT INTO suppliers (number,name,contact_person,email,phone,website,address,street,postal_code,city,country,notes)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [number, name, contact_person||'', email||'', phone||'', _website(req.body.website), a.address, a.street, a.postal_code, a.city, a.country, notes||'']);
  log('supplier', id, 'Erstellt', `${number} – ${name}`);
  res.json(get('SELECT * FROM suppliers WHERE id=?', [id]));
});

router.get('/api/suppliers/:id', (req, res) => {
  const s = get('SELECT * FROM suppliers WHERE id=?', [req.params.id]);
  if (!s) return res.status(404).json({ error: 'Nicht gefunden' });
  s.inventory_items = all('SELECT * FROM inventory_items WHERE supplier_id=? ORDER BY name', [s.id]);
  s.purchase_orders = all(`
    SELECT po.*, COUNT(poi.id) as item_count, COALESCE(SUM(poi.quantity * poi.unit_price), 0) as total
    FROM purchase_orders po LEFT JOIN purchase_order_items poi ON poi.po_id = po.id
    WHERE po.supplier_id=? GROUP BY po.id ORDER BY COALESCE(po.order_date, po.created_at) DESC, po.id DESC`, [s.id]);
  s.volume = s.purchase_orders.filter(p => PO_VOLUME_STATUSES.includes(p.status)).reduce((a, p) => a + p.total, 0);
  s.changelog = erpLog(req, 'supplier', s.id);
  res.json(s);
});

router.put('/api/suppliers/:id', (req, res) => {
  const cur = get('SELECT * FROM suppliers WHERE id=?', [req.params.id]);
  if (!cur) return res.status(404).json({ error: 'Nicht gefunden' });
  const { name, contact_person, email, phone, notes } = req.body;
  if (!name) return res.status(400).json({ error: 'Name fehlt' });
  const a = supplierAddressFields(req.body, cur);
  // Ohne Feld website (ältere Oberfläche) bleibt die gespeicherte
  const website = _website('website' in req.body ? req.body.website : cur.website);
  run(`UPDATE suppliers SET name=?,contact_person=?,email=?,phone=?,website=?,address=?,street=?,postal_code=?,city=?,country=?,notes=? WHERE id=?`,
    [name, contact_person||'', email||'', phone||'', website, a.address, a.street, a.postal_code, a.city, a.country, notes||'', cur.id]);
  const after = get('SELECT * FROM suppliers WHERE id=?', [cur.id]);
  logChanges('supplier', cur.id, cur, after, SUPPLIER_HIST);
  res.json(after);
});

router.delete('/api/suppliers/:id', (req, res) => {
  const s = get('SELECT * FROM suppliers WHERE id=?', [req.params.id]);
  if (!s) return res.status(404).json({ error: 'Nicht gefunden' });
  // Wie bei Kunden: Bestellungen behalten den Namen, sonst ist der Beleg leer
  tx(() => {
    run(`UPDATE purchase_orders SET supplier_name_free=COALESCE(NULLIF(supplier_name_free,''), ?), supplier_id=NULL WHERE supplier_id=?`,
      [s.name, s.id]);
    run('UPDATE inventory_items SET supplier_id=NULL WHERE supplier_id=?', [s.id]);
    run('DELETE FROM suppliers WHERE id=?', [s.id]);
  });
  log('supplier', s.id, 'Gelöscht', _histDoc(s));
  res.json({ success: true });
});
