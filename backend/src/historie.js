// Protokoll: wer wann was geändert hat (Historie und ERP-Log), mit den
// Feldern, die eine Änderung beschreiben.

const express = require('express');
const router = express.Router();

module.exports = {
  router, log, histDiff, logChanges,
  get ORDER_ST_LABEL() { return ORDER_ST_LABEL; },
  get DELIVERY_ST_LABEL() { return DELIVERY_ST_LABEL; },
  get PO_ST_LABEL() { return PO_ST_LABEL; },
  get _histNum() { return _histNum; },
  get HIST_FMT() { return HIST_FMT; },
  get _histPos() { return _histPos; },
  get _histDoc() { return _histDoc; },
  get ORDER_HIST() { return ORDER_HIST; },
  get ORDER_ITEM_HIST() { return ORDER_ITEM_HIST; },
  get DELIVERY_HIST() { return DELIVERY_HIST; },
  get DELIVERY_ITEM_HIST() { return DELIVERY_ITEM_HIST; },
  get CUSTOMER_HIST() { return CUSTOMER_HIST; },
  get SUPPLIER_HIST() { return SUPPLIER_HIST; },
  get PO_HIST() { return PO_HIST; },
  get PAY_HIST() { return PAY_HIST; },
  get PO_ITEM_HIST() { return PO_ITEM_HIST; },
  get PROJECT_HIST() { return PROJECT_HIST; },
  get ITEM_HIST() { return ITEM_HIST; },
  get PRINT_HIST() { return PRINT_HIST; },
  get ECR_HIST() { return ECR_HIST; },
  get isAdminReq() { return isAdminReq; },
  get erpLog() { return erpLog; },
};

const datenbank = require('./datenbank');
const { saveDb, get, all } = require('./datenbank');
const { userContext } = require('./benutzer');

// ERP-Typen landen im ERP-Verlauf (erp_log), alles andere in der PLM-Historie
const ERP_LOG_TYPES = new Set(['order', 'delivery', 'customer', 'supplier', 'purchase_order', 'inventory', 'raw_material']);
function log(type, id, action, details) {
  const u = userContext.getStore();
  datenbank.db.run(`INSERT INTO ${ERP_LOG_TYPES.has(type) ? 'erp_log' : 'changelog'} (entity_type,entity_id,action,details,user_id,user_name) VALUES (?,?,?,?,?,?)`,
    [type, id, action, details || '', u?.id ?? null, u?.name ?? null]);
  saveDb();
}

// ── ERP-HISTORIE: WAS HAT SICH GEÄNDERT ───────────────────────
// Eine Zeile pro Speichern, nur mit den geänderten Feldern:
// „Lieferdatum: 12.11.2026 → 19.11.2026 · Rabatt: 0 % → 5 %". Lange Texte
// werden gekürzt, Druckparameter nur als „geändert" vermerkt — die Historie
// bleibt so klein. Felder: [Spalte, Bezeichnung, Art, Statusnamen].
const ORDER_ST_LABEL    = { QUOTE: 'Angebot', DRAFT: 'Entwurf', CONFIRMED: 'Bestätigt', DELIVERED: 'Geliefert',
  INVOICED: 'Fakturiert', DECLINED: 'Abgelehnt', CANCELLED: 'Storniert' };
// Produktionsauftrag wie in der Werkstatt: geplant → in Produktion → hergestellt
// → geliefert. Die Codes bleiben (DRAFT, READY), nur die Namen sind neu.
const DELIVERY_ST_LABEL = { DRAFT: 'Geplant', PRODUCTION: 'In Produktion', READY: 'Hergestellt', DELIVERED: 'Geliefert' };
const PO_ST_LABEL       = { DRAFT: 'Entwurf', ORDERED: 'Bestellt', RECEIVED: 'Erhalten', CANCELLED: 'Storniert' };
const _histNum = v => String(+(+v).toFixed(4));
const _histRef = (sql, prefix = '#') => id => get(sql, [id])?.n || prefix + id;
const HIST_FMT = {
  text:     v => { const t = String(v).replace(/\s+/g, ' ').trim(); return t.length > 60 ? t.slice(0, 59) + '…' : t; },
  date:     v => { const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}.${m[2]}.${m[1]}` : String(v); },
  num:      _histNum,
  pct:      v => _histNum(v) + ' %',
  money:    v => (+v).toFixed(2),
  bool:     v => v ? 'ja' : 'nein',
  customer: _histRef('SELECT name as n FROM customers WHERE id=?'),
  user:     _histRef('SELECT name as n FROM users WHERE id=?'),
  supplier: _histRef('SELECT name as n FROM suppliers WHERE id=?'),
  order:    _histRef('SELECT number as n FROM orders WHERE id=?'),
  project:  _histRef("SELECT number || ' ' || name as n FROM projects WHERE id=?"),
  item:     _histRef('SELECT item_number as n FROM items WHERE id=?'),
  material: _histRef('SELECT name as n FROM raw_materials WHERE id=?'),
};
const HIST_NUMERIC = new Set(['num', 'pct', 'money', 'customer', 'supplier', 'order', 'project', 'item', 'material']);
function histDiff(before, after, fields) {
  const parts = [];
  for (const [key, label, kind = 'text', names] of fields) {
    const norm = v => kind === 'bool' ? !!+v
      : v == null || v === '' ? null
      : HIST_NUMERIC.has(kind) && Number.isFinite(+v) ? +v : String(v).trim() || null;
    const a = norm(before?.[key]), b = norm(after?.[key]);
    if (a === b) continue;
    if (kind === 'blob') { parts.push(label + ' geändert'); continue; }
    const show = v => v == null ? '—' : names ? names[v] || v : HIST_FMT[kind](v);
    parts.push(`${label}: ${show(a)} → ${show(b)}`);
  }
  return parts.join(' · ');
}
// Nur protokollieren, wenn sich wirklich etwas geändert hat
function logChanges(type, id, before, after, fields, action = 'Geändert', prefix = '') {
  const d = histDiff(before, after, fields);
  if (d) log(type, id, action, prefix + d);
}
const _histPos = r => `„${HIST_FMT.text(r?.description || '')}"`;
const _histDoc = r => [r.number, r.title || r.name].filter(Boolean).join(' – ');
const ORDER_HIST = [
  ['title', 'Bezeichnung'], ['status', 'Status', 'text', ORDER_ST_LABEL],
  ['customer_id', 'Kunde', 'customer'], ['customer_name_free', 'Kunde (Freitext)'], ['project_id', 'Projekt', 'project'],
  ['order_date', 'Datum', 'date'], ['delivery_date', 'Lieferdatum', 'date'], ['valid_until', 'Gültig bis', 'date'],
  ['tax_rate', 'MwSt.', 'pct'], ['include_tax', 'MwSt. ausweisen', 'bool'], ['discount_pct', 'Rabatt', 'pct'],
  ['payment_terms', 'Zahlungsbedingungen'], ['estimated_hours', 'Arbeitszeit (h)', 'num'],
  ['include_hours', 'Arbeitszeit eingerechnet', 'bool'], ['notes', 'Notizen'],
  ['contact_user_id', 'Ansprechpartner', 'user'],
];
const ORDER_ITEM_HIST = [
  ['description', 'Beschreibung'], ['item_id', 'Item', 'item'], ['quantity', 'Menge', 'num'], ['unit', 'Einheit'],
  ['unit_price', 'Preis', 'money'], ['discount_pct', 'Rabatt', 'pct'], ['raw_material_id', 'Material', 'material'],
  ['estimated_hours', 'Arbeitszeit (h)', 'num'], ['setup_hours', 'Rüstzeit (h)', 'num'], ['printer_name', 'Drucker'],
  ['estimated_print_hours', 'Druckzeit (h)', 'num'], ['notes', 'Notizen'],
  ['brief', 'Beschreibung (intern)'], ['billable', 'Verrechnet', 'bool'],
  ['design_item_id', 'Zeit gebucht an Item', 'item'], ['design_project_id', 'Zeit gebucht an Projekt', 'project'],
];
const DELIVERY_HIST = [
  ['title', 'Bezeichnung'], ['status', 'Status', 'text', DELIVERY_ST_LABEL], ['order_id', 'Auftrag', 'order'],
  ['customer_id', 'Kunde', 'customer'], ['customer_name_free', 'Kunde (Freitext)'],
  ['manufacture_date', 'Fertigungsdatum', 'date'], ['delivery_date', 'Lieferdatum', 'date'], ['notes', 'Notizen'],
  ['discount_pct', 'Rabatt', 'pct'],
];
const DELIVERY_ITEM_HIST = [
  ['description', 'Beschreibung'], ['item_id', 'Item', 'item'], ['quantity', 'Menge', 'num'], ['unit', 'Einheit'],
  ['unit_price', 'Preis', 'money'], ['discount_pct', 'Rabatt', 'pct'], ['raw_material_id', 'Material', 'material'], ['lot_number', 'Lot-Nr.'],
  ['print_settings_json', 'Druckparameter', 'blob'], ['notes', 'Notizen'],
];
const ADDRESS_HIST = [
  ['email', 'E-Mail'], ['phone', 'Telefon'], ['street', 'Strasse'], ['postal_code', 'PLZ'],
  ['city', 'Ort'], ['country', 'Land'], ['notes', 'Notizen'],
];
const CUSTOMER_HIST = [['name', 'Name'], ...ADDRESS_HIST, ['internal', 'Intern', 'bool']];
const SUPPLIER_HIST = [['name', 'Name'], ['contact_person', 'Kontaktperson'], ['website', 'Website'], ...ADDRESS_HIST];
const PO_HIST = [
  ['status', 'Status', 'text', PO_ST_LABEL], ['supplier_id', 'Lieferant', 'supplier'],
  ['supplier_name_free', 'Lieferant (Freitext)'], ['order_date', 'Bestelldatum', 'date'],
  ['expected_date', 'Erwartet', 'date'], ['notes', 'Notizen'],
];
const PAY_HIST = [['invoice_date', 'Rechnungsdatum', 'date'], ['supplier_invoice_no', 'Rechnungs-Nr.'],
  ['due_date', 'Fällig', 'date'], ['paid_at', 'Bezahlt', 'date']];
const PO_ITEM_HIST = [
  ['description', 'Beschreibung'], ['quantity', 'Menge', 'num'], ['unit', 'Einheit'],
  ['unit_price', 'Preis', 'money'], ['notes', 'Notizen'],
];
// PLM: Projekt, Item, Druckparameter einer Revision, Änderungsantrag
const PROJECT_HIST = [['name', 'Name'], ['description', 'Beschreibung'], ['customer_id', 'Kunde', 'customer'],
  ['customer', 'Kunde (Freitext)'], ['color', 'Farbe']];
const ITEM_HIST = [
  ['name', 'Name'], ['source_url', 'Quelle'], ['classification', 'Klassifizierung'], ['notes', 'Notizen'],
];
const PRINT_HIST = [
  ['material', 'Material'], ['color', 'Farbe'], ['nozzle', 'Düse (mm)', 'num'], ['layer_height', 'Schichthöhe (mm)', 'num'],
  ['infill', 'Füllung (%)', 'num'], ['infill_pattern', 'Füllmuster'], ['supports', 'Stützen', 'bool'],
  ['print_temp', 'Düsentemperatur (°C)', 'num'], ['bed_temp', 'Betttemperatur (°C)', 'num'], ['printer', 'Drucker'],
  ['part_weight', 'Teilgewicht (g)', 'num'], ['filament_weight_total', 'Filamentgewicht (g)', 'num'],
  ['print_duration', 'Druckdauer (h)', 'num'], ['filament_price_kg', 'Filamentpreis (CHF/kg)', 'money'],
  ['printer_cost_hr', 'Druckerkosten (CHF/h)', 'money'], ['raw_material_id', 'Rohmaterial', 'material'], ['notes', 'Notizen'],
];
const ECR_HIST = [['title', 'Titel'], ['reason', 'Grund'], ['description', 'Beschreibung']];
// Admin bei dieser Anfrage? Allein oder ohne Personen: ja. Nötig etwa für den
// Verlauf-Tab eines Belegs und die Rückmeldungen auf dem Dashboard.
const isAdminReq = req => req.plmMode !== 'team' || req.plmUser?.role === 'admin';
const erpLog = (req, type, id) => isAdminReq(req)
  ? all('SELECT * FROM erp_log WHERE entity_type=? AND entity_id=? ORDER BY created_at DESC, id DESC LIMIT 200', [type, id])
  : undefined;

// Nummer und Bezeichnung zum Eintrag, damit die Historie verlinken kann
function withLogRefs(rows) {
  rows.forEach(r => {
    if (r.entity_type === 'item') {
      const item = get('SELECT item_number, name, project_id, item_type FROM items WHERE id=?', [r.entity_id]);
      if (item) { r.ref = item.item_number; r.label = item.name; r.project_id = item.project_id; r.item_id = r.entity_id; r.item_type = item.item_type; }
    } else if (r.entity_type === 'revision') {
      const rev = get('SELECT item_id FROM revisions WHERE id=?', [r.entity_id]);
      if (rev) {
        const item = get('SELECT item_number, name, project_id, item_type FROM items WHERE id=?', [rev.item_id]);
        if (item) { r.ref = item.item_number; r.label = item.name; r.project_id = item.project_id; r.item_id = rev.item_id; r.item_type = item.item_type; }
      }
    } else if (r.entity_type === 'project') {
      const proj = get('SELECT number, name FROM projects WHERE id=?', [r.entity_id]);
      if (proj) { r.ref = proj.number; r.label = proj.name; r.project_id = r.entity_id; }
    } else if (r.entity_type === 'order' || r.entity_type === 'delivery') {
      const row = get(`SELECT number, title FROM ${r.entity_type === 'order' ? 'orders' : 'deliveries'} WHERE id=?`, [r.entity_id]);
      if (row) { r.ref = row.number; r.label = row.title; }
    } else if (r.entity_type === 'customer' || r.entity_type === 'supplier') {
      const c = get(`SELECT number, name FROM ${r.entity_type === 'customer' ? 'customers' : 'suppliers'} WHERE id=?`, [r.entity_id]);
      if (c) { r.ref = c.number; r.label = c.name; }
    } else if (r.entity_type === 'purchase_order') {
      const po = get('SELECT po.number, COALESCE(s.name, po.supplier_name_free) as name FROM purchase_orders po LEFT JOIN suppliers s ON s.id=po.supplier_id WHERE po.id=?', [r.entity_id]);
      if (po) { r.ref = po.number; r.label = po.name; }
    } else if (r.entity_type === 'inventory' || r.entity_type === 'raw_material') {
      const m = get(`SELECT name FROM ${r.entity_type === 'inventory' ? 'inventory_items' : 'raw_materials'} WHERE id=?`, [r.entity_id]);
      if (m) r.label = m.name;
    } else if (r.entity_type === 'ecr') {
      const e = get('SELECT number, title FROM ecrs WHERE id=?', [r.entity_id]);
      if (e) { r.ref = e.number; r.label = e.title; }
    }
  });
  return rows;
}
router.get('/api/changelog', (req, res) => {
  const limit = parseInt(req.query.limit) || 150;
  res.json(withLogRefs(all('SELECT * FROM changelog ORDER BY created_at DESC, id DESC LIMIT ?', [limit])));
});
router.get('/api/erp-log', (req, res) => {
  if (!isAdminReq(req)) return res.status(403).json({ error: 'Den ERP-Verlauf sehen nur Admins.' });
  const limit = parseInt(req.query.limit) || 150;
  res.json(withLogRefs(all('SELECT * FROM erp_log ORDER BY created_at DESC, id DESC LIMIT ?', [limit])));
});
