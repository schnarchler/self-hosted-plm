// Datenbankschema: Tabellen, Spalten, Migrationen und Indizes (idempotent),
// dazu einmalige Korrekturen beim Start.

const path = require('path');
const fs = require('fs');

module.exports = {
  applySchema,
  get HINT_LABEL() { return HINT_LABEL; },
};

const konfig = require('./konfig');
const { loadConfig, removeConfigKey } = require('./konfig');
const datenbank = require('./datenbank');
const { saveDb, run, get, all, runGetId } = require('./datenbank');
const { rateForUser } = require('./kosten');
const { normUnit, normInvCategory, normStandard } = require('./einheiten');
const { normalizeAllClassifications } = require('./klassifizierung');
const { printSettingsFrom3mf, parse3mfSettings } = require('./dateiformate');
const { revisionAt, freezeDeliveryItem } = require('./revisionsstand');
const { log } = require('./historie');
const { assignShortCode } = require('./kurzcode');
const { USER_COLORS, _pinFails } = require('./benutzer');
const { splitAddress } = require('./lieferanten');

// Hinweise am Teil: Spalte → Bezeichnung (fürs Protokoll). Konstruktion und
// Fertigung sind intern, nur der Kundenhinweis steht auf dem Lieferschein.
const HINT_LABEL = { hint_design: 'Konstruktionshinweis', hint_production: 'Fertigungshinweis', hint_customer: 'Kundenhinweis' };

// Tabellen, Spalten, Migrationen und Indizes — alles idempotent. Läuft beim
// Start und nach dem Wiederherstellen einer Sicherung, damit auch ein älterer
// Stand das aktuelle Schema bekommt.
function applySchema() {
  datenbank.db.run('PRAGMA foreign_keys = ON');

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    customer TEXT,
    pinned INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  )`);

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    parent_id INTEGER,
    item_type TEXT NOT NULL,
    item_number TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    source_url TEXT,
    default_price REAL,
    classification TEXT DEFAULT NULL,
    weight_g REAL,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(item_number)
  )`);

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS revisions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER NOT NULL,
    rev TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'DFT',
    description TEXT,
    eco_reason TEXT,
    released_at TEXT,
    released_by TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    UNIQUE(item_id, rev)
  )`);

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS datasets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    revision_id INTEGER NOT NULL,
    ds_type TEXT NOT NULL,
    filename TEXT NOT NULL,
    original_name TEXT NOT NULL,
    file_size INTEGER,
    version TEXT DEFAULT '1',
    notes TEXT,
    uploaded_at TEXT DEFAULT (datetime('now'))
  )`);

  // Wo ist was ausgecheckt? Eine Zeile je Item und Checkout-Ordner — bei
  // einer Baugruppe auch für die Unterteile im selben Ordner. Den Ordner
  // sieht nur der PC, auf dem er liegt; dieser Vermerk sehen alle.
  datenbank.db.run(`CREATE TABLE IF NOT EXISTS checkouts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER NOT NULL,
    root_item_id INTEGER NOT NULL,
    host TEXT NOT NULL,
    folder TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`);

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS bom (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    parent_rev_id INTEGER NOT NULL,
    child_item_id INTEGER NOT NULL,
    quantity REAL NOT NULL DEFAULT 1,
    unit TEXT DEFAULT 'pcs',
    position INTEGER,
    notes TEXT,
    UNIQUE(parent_rev_id, child_item_id)
  )`);

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS print_settings (
    revision_id INTEGER PRIMARY KEY,
    material TEXT, color TEXT, layer_height TEXT,
    infill TEXT, supports TEXT, nozzle TEXT,
    print_temp TEXT, bed_temp TEXT, printer TEXT, notes TEXT,
    printer_cost_hr REAL,
    filament_price_kg REAL,
    filament_weight_total REAL,
    part_weight REAL,
    print_duration REAL,
    raw_material_id INTEGER REFERENCES raw_materials(id)
  )`);

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS changelog (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_type TEXT NOT NULL,
    entity_id INTEGER NOT NULL,
    action TEXT NOT NULL,
    details TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  )`);
  // Wer hat's getan — der Name als Kopie, damit die Historie lesbar bleibt
  try { datenbank.db.run('ALTER TABLE changelog ADD COLUMN user_id INTEGER'); } catch {}
  try { datenbank.db.run('ALTER TABLE changelog ADD COLUMN user_name TEXT'); } catch {}
  // ERP-Verlauf getrennt von der PLM-Historie: Aufträge, Produktion, Kunden,
  // Lieferanten, Einkauf, Lager. Sehen dürfen ihn nur Admins.
  datenbank.db.run(`CREATE TABLE IF NOT EXISTS erp_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_type TEXT NOT NULL,
    entity_id INTEGER NOT NULL,
    action TEXT NOT NULL,
    details TEXT,
    user_id INTEGER,
    user_name TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  )`);

  // Personen für die Nachvollziehbarkeit (siehe benutzer.js). Nie gelöscht, nur deaktiviert.
  datenbank.db.run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','superuser','admin')),
    pin_hash TEXT,
    active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now')),
    last_seen_at TEXT
  )`);

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    email TEXT, phone TEXT, address TEXT, notes TEXT,
    street TEXT, postal_code TEXT, city TEXT, country TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now'))
  )`);

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT UNIQUE NOT NULL,
    customer_id INTEGER,
    customer_name_free TEXT,
    status TEXT DEFAULT 'DRAFT',
    title TEXT NOT NULL,
    notes TEXT,
    order_date TEXT,
    delivery_date TEXT,
    tax_rate REAL DEFAULT 19,
    discount_pct REAL DEFAULT 0,
    payment_terms TEXT,
    include_tax INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  )`);

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL,
    item_id INTEGER,
    description TEXT NOT NULL,
    quantity REAL NOT NULL DEFAULT 1,
    unit TEXT DEFAULT 'pcs',
    unit_price REAL DEFAULT 0,
    discount_pct REAL DEFAULT 0,
    notes TEXT,
    position INTEGER DEFAULT 999,
    raw_material_id INTEGER REFERENCES raw_materials(id),
    estimated_hours REAL,
    printer_name TEXT DEFAULT '',
    estimated_print_hours REAL
  )`);

  // quotes/quote_items: früheres, eigenes Angebotsmodul. Heute ist das Angebot
  // die Phase QUOTE eines Auftrags; die Tabellen bleiben nur für die Migration
  // 'quotes-as-order-phase-v1' älterer Datenbanken.
  datenbank.db.run(`CREATE TABLE IF NOT EXISTS quotes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT UNIQUE NOT NULL,
    customer_id INTEGER,
    customer_name_free TEXT,
    status TEXT DEFAULT 'DRAFT',
    title TEXT NOT NULL,
    notes TEXT,
    quote_date TEXT,
    valid_until TEXT,
    tax_rate REAL DEFAULT 19,
    discount_pct REAL DEFAULT 0,
    payment_terms TEXT,
    include_tax INTEGER DEFAULT 0,
    estimated_hours REAL DEFAULT 0,
    include_hours INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  )`);

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS quote_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    quote_id INTEGER NOT NULL,
    item_id INTEGER,
    description TEXT NOT NULL,
    quantity REAL NOT NULL DEFAULT 1,
    unit TEXT DEFAULT 'pcs',
    unit_price REAL DEFAULT 0,
    discount_pct REAL DEFAULT 0,
    notes TEXT,
    position INTEGER DEFAULT 999,
    raw_material_id INTEGER REFERENCES raw_materials(id),
    estimated_hours REAL,
    printer_name TEXT DEFAULT '',
    estimated_print_hours REAL
  )`);

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    filename TEXT NOT NULL,
    original_name TEXT NOT NULL,
    file_size INTEGER,
    doc_type TEXT DEFAULT 'OTHER',
    notes TEXT,
    uploaded_at TEXT DEFAULT (datetime('now'))
  )`);

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS deliveries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    order_id INTEGER,
    customer_id INTEGER,
    customer_name_free TEXT,
    status TEXT DEFAULT 'DRAFT',
    delivery_date TEXT,
    manufacture_date TEXT,
    notes TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  )`);

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS delivery_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    delivery_id INTEGER NOT NULL,
    item_id INTEGER,
    description TEXT NOT NULL,
    quantity REAL DEFAULT 1,
    unit TEXT DEFAULT 'pcs',
    unit_price REAL,
    print_settings_json TEXT,
    notes TEXT,
    position INTEGER DEFAULT 999,
    raw_material_id INTEGER REFERENCES raw_materials(id)
  )`)

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS counters (
    key TEXT PRIMARY KEY,
    value INTEGER DEFAULT 0
  )`);
  datenbank.db.run(`INSERT OR IGNORE INTO counters VALUES ('project',0),('customer',0),('order',0),('delivery',0),('supplier',0),('purchase_order',0)`);

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS purchase_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT UNIQUE,
    supplier_id INTEGER REFERENCES suppliers(id),
    supplier_name_free TEXT,
    status TEXT DEFAULT 'DRAFT',
    order_date TEXT,
    expected_date TEXT,
    notes TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  )`);

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS purchase_order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    po_id INTEGER NOT NULL REFERENCES purchase_orders(id),
    description TEXT NOT NULL,
    quantity REAL DEFAULT 1,
    unit TEXT DEFAULT 'pcs',
    unit_price REAL,
    inventory_item_id INTEGER REFERENCES inventory_items(id),
    received_qty REAL DEFAULT 0,
    notes TEXT,
    position INTEGER DEFAULT 0
  )`);

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  )`);
  // Seed default settings if not yet present
  const defaults = {
    company_name: '', company_street: '', company_postal_code: '', company_city: '',
    company_country: 'Schweiz', company_phone: '', company_email: '', company_website: '',
    company_uid: '', bank_name: '', bank_iban: '', bank_bic: '',
    default_tax_rate: '', default_payment_terms: '30 Tage netto',
    default_currency: 'CHF', quote_validity_days: '',
    default_filament_price_kg: '', default_machine_cost_hr: '',
    invoice_footer: 'Bitte begleichen Sie den Betrag gemäss Zahlungsbedingungen. Vielen Dank!',
    quote_footer: 'Dieses Angebot ist freibleibend. Preise exkl. MwSt., sofern nicht anders angegeben.',
    order_footer: 'Bitte prüfen Sie den Auftrag und senden Sie ihn bestätigt oder abgelehnt an uns zurück. Vielen Dank!',
    receipt_footer: '',
    receipt_line_width: '32',
    receipt_show_datetime: '1',
    receipt_show_customer: '1',
    receipt_show_item_number: '1',
    receipt_show_notes: '1',
    receipt_production_prices: '1',
    label_show_qr: '1'
  };
  Object.entries(defaults).forEach(([k, v]) => {
    datenbank.db.run('INSERT OR IGNORE INTO settings (key,value) VALUES (?,?)', [k, v]);
  });

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS printers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    cost_per_hour REAL DEFAULT 0
  )`);

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS nozzles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    size TEXT NOT NULL
  )`);
  const _nz = get('SELECT COUNT(*) as n FROM nozzles');
  if (!_nz || _nz.n === 0) {
    ['0.2','0.4','0.6','0.8','1.0'].forEach(s => datenbank.db.run('INSERT INTO nozzles (size) VALUES (?)', [s]));
  }

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS material_presets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    print_temp TEXT,
    bed_temp TEXT,
    nozzle TEXT,
    filament_price_kg REAL,
    notes TEXT
  )`);
  const _mp = get('SELECT COUNT(*) as n FROM material_presets');
  if (!_mp || _mp.n === 0) {
    [['PLA','210','60','0.4',22],['PETG','235','85','0.4',24],
     ['ASA','250','100','0.4',32],['ABS','240','110','0.4',20],['TPU','225','50','0.4',30]]
    .forEach(([n,pt,bt,nz,fp]) => datenbank.db.run(
      'INSERT INTO material_presets (name,print_temp,bed_temp,nozzle,filament_price_kg) VALUES (?,?,?,?,?)',
      [n,pt,bt,nz,fp]));
  }

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS suppliers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT UNIQUE,
    name TEXT NOT NULL,
    contact_person TEXT,
    email TEXT,
    phone TEXT,
    address TEXT,
    notes TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  )`);
  // Adresse wie bei Kunden; das Freitextfeld address bleibt für ältere Einträge
  for (const col of ['street', 'postal_code', 'city', 'country', 'website'])
    try { datenbank.db.run(`ALTER TABLE suppliers ADD COLUMN ${col} TEXT DEFAULT ''`); } catch {}

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS inventory_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT DEFAULT 'other',
    sku TEXT,
    unit TEXT DEFAULT 'pcs',
    stock_qty REAL DEFAULT 0,
    min_qty REAL DEFAULT 0,
    price_per_unit REAL,
    supplier_id INTEGER REFERENCES suppliers(id),
    notes TEXT,
    item_id INTEGER REFERENCES items(id),
    color TEXT,
    material TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  )`)

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS inventory_movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER NOT NULL REFERENCES inventory_items(id),
    type TEXT NOT NULL,
    qty REAL NOT NULL,
    reference TEXT,
    notes TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  )`);

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS raw_materials (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    material_type TEXT DEFAULT '',
    color TEXT DEFAULT '',
    brand TEXT DEFAULT '',
    stock_qty REAL DEFAULT 0,
    min_qty REAL DEFAULT 0,
    unit TEXT DEFAULT 'g',
    notes TEXT DEFAULT '',
    lot_number TEXT DEFAULT '',
    dimensions TEXT DEFAULT '',
    weight_g REAL,
    print_temp REAL,
    bed_temp REAL,
    nozzle TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  )`);

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS raw_material_movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    raw_material_id INTEGER NOT NULL REFERENCES raw_materials(id) ON DELETE CASCADE,
    qty REAL NOT NULL,
    type TEXT NOT NULL,
    notes TEXT DEFAULT '',
    unit_price REAL,
    lot_number TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now'))
  )`);

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS standard_part_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    std_part_id INTEGER NOT NULL REFERENCES standard_parts(id) ON DELETE CASCADE,
    filename TEXT NOT NULL,
    original_name TEXT NOT NULL,
    file_size INTEGER,
    ds_type TEXT DEFAULT 'DOC',
    notes TEXT DEFAULT '',
    uploaded_at TEXT DEFAULT (datetime('now'))
  )`);

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS standard_parts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    designation TEXT NOT NULL,
    standard TEXT DEFAULT '',
    std_number TEXT DEFAULT '',
    name TEXT DEFAULT '',
    size TEXT DEFAULT '',
    material TEXT DEFAULT '',
    unit_price REAL,
    notes TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now'))
  )`);
  datenbank.db.run(`CREATE TABLE IF NOT EXISTS bom_std_parts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    parent_rev_id INTEGER NOT NULL REFERENCES revisions(id),
    std_part_id INTEGER NOT NULL REFERENCES standard_parts(id),
    quantity REAL DEFAULT 1,
    unit TEXT DEFAULT 'pcs',
    position INTEGER DEFAULT 999,
    notes TEXT DEFAULT '',
    UNIQUE(parent_rev_id, std_part_id)
  )`);

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS time_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER REFERENCES orders(id),
    item_id INTEGER REFERENCES items(id),
    date TEXT,
    hours REAL NOT NULL,
    description TEXT,
    billable INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  )`);

  // Laufende Stoppuhr: eine pro Person (user_key 0 = ohne Person). Liegt in der
  // Datenbank, damit sie ein Neuladen und den Wechsel an einen anderen PC übersteht.
  datenbank.db.run(`CREATE TABLE IF NOT EXISTS time_timers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_key INTEGER NOT NULL UNIQUE,
    item_id INTEGER, project_id INTEGER, order_id INTEGER,
    started_at TEXT NOT NULL,
    description TEXT DEFAULT ''
  )`);

  datenbank.db.run(`CREATE TABLE IF NOT EXISTS applied_migrations (key TEXT PRIMARY KEY)`);

  // One-time data migration: lowercase item types/numbers, revisions letters→numbers
  migrateOnce('lowercase-numbering-v1', () => {
    datenbank.db.run("UPDATE items SET item_type=LOWER(item_type)");
    datenbank.db.run("UPDATE items SET item_number=REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(item_number,'-ASM-','-asm-'),'-PRT-','-prt-'),'-DOC-','-doc-'),'-Asm-','-asm-'),'-Prt-','-prt-'),'-Doc-','-doc-')");
    function letterToNum(s) {
      if (!s || /^\d+$/.test(s)) return s;
      let n = 0;
      for (const c of s.toUpperCase()) n = n * 26 + (c.charCodeAt(0) - 64);
      return String(n);
    }
    const revs = all('SELECT id, rev FROM revisions');
    for (const r of revs) {
      const newRev = letterToNum(r.rev);
      if (newRev !== r.rev) datenbank.db.run('UPDATE revisions SET rev=? WHERE id=?', [newRev, r.id]);
    }
    console.log('Migration lowercase-numbering-v1 angewendet');
  });

  // Add new columns to existing databases (safe try/catch)
  try { datenbank.db.run('ALTER TABLE users ADD COLUMN color TEXT DEFAULT NULL'); } catch {}
  // Interne Stellen der eigenen Firma (Abteilung, Werkstatt …): getrennt von den echten Kunden
  try { datenbank.db.run('ALTER TABLE customers ADD COLUMN internal INTEGER DEFAULT 0'); } catch {}
  // Stundensatz pro Person — leer: es gilt der Standard aus den Einstellungen
  try { datenbank.db.run('ALTER TABLE users ADD COLUMN hourly_rate REAL DEFAULT NULL'); } catch {}
  // Funktion der Person (Konstrukteur, Entwicklungsingenieur …) — Freitext
  try { datenbank.db.run('ALTER TABLE users ADD COLUMN job_title TEXT DEFAULT NULL'); } catch {}
  // Kontakt der Person — steht als Ansprechpartner auf Angebot, Auftrag und Rechnung
  try { datenbank.db.run('ALTER TABLE users ADD COLUMN email TEXT DEFAULT NULL'); } catch {}
  try { datenbank.db.run('ALTER TABLE users ADD COLUMN phone TEXT DEFAULT NULL'); } catch {}
  // Jede Person hat eine Farbe — bestehende bekommen der Reihe nach eine
  migrateOnce('user-colors-v1', () => {
    all('SELECT id FROM users WHERE color IS NULL ORDER BY id').forEach((u, i) =>
      datenbank.db.run('UPDATE users SET color=? WHERE id=?', [USER_COLORS[i % USER_COLORS.length], u.id]));
  });
  try { datenbank.db.run('ALTER TABLE projects ADD COLUMN pinned INTEGER DEFAULT 0'); } catch {}
  try { datenbank.db.run('ALTER TABLE orders ADD COLUMN estimated_hours REAL DEFAULT 0'); } catch {}
  try { datenbank.db.run('ALTER TABLE orders ADD COLUMN include_hours INTEGER DEFAULT 0'); } catch {}
  try { datenbank.db.run('ALTER TABLE items ADD COLUMN classification TEXT DEFAULT NULL'); } catch {}
  try { datenbank.db.run('ALTER TABLE items ADD COLUMN weight_g REAL'); } catch {}
  // Gewicht und Verkaufspreis gehören zur Revision: ein optimiertes Teil wiegt
  // in der neuen Revision weniger, die alte behält ihren Wert. items.weight_g
  // und items.default_price spiegeln die aktive Revision (syncItemFromActiveRev).
  try { datenbank.db.run('ALTER TABLE revisions ADD COLUMN weight_g REAL'); } catch {}
  try { datenbank.db.run('ALTER TABLE revisions ADD COLUMN default_price REAL'); } catch {}
  // Beschreibung des Teils je Revision: eine Änderung in rev2 lässt rev1, wie
  // sie war. items.description spiegelt die aktive Revision. NULL = die am Item.
  try { datenbank.db.run('ALTER TABLE revisions ADD COLUMN item_description TEXT DEFAULT NULL'); } catch {}
  try { datenbank.db.run('ALTER TABLE items ADD COLUMN variant_group_id INTEGER DEFAULT NULL'); } catch {}
  try { datenbank.db.run('ALTER TABLE items ADD COLUMN notes TEXT DEFAULT NULL'); } catch {}
  // Hinweise am Teil, je Art ein Feld. Nur der Kundenhinweis kommt auf den Lieferschein.
  for (const k of Object.keys(HINT_LABEL)) {
    try { datenbank.db.run(`ALTER TABLE items ADD COLUMN ${k} TEXT DEFAULT NULL`); } catch {}
  }
  // Nicht mehr verwendete Spalten entfernen statt als Datenmüll mitzuschleppen —
  // auch nach dem Wiederherstellen einer älteren Sicherung.
  // important_note: Vorläufer der drei Hinweisfelder, nie ausgeliefert.
  const itemCols = all('PRAGMA table_info(items)').map(c => c.name);
  for (const col of ['important_note']) {
    if (itemCols.includes(col)) datenbank.db.run(`ALTER TABLE items DROP COLUMN ${col}`);
  }
  try { datenbank.db.run('ALTER TABLE items ADD COLUMN short_code TEXT DEFAULT NULL'); } catch {}
  // Virtuelle Baugruppe (Phantom): ordnet nur die Stückliste, wird nie gefertigt,
  // gelagert oder geliefert — kein Kurzcode, nicht in Aufträgen. Nur beim Anlegen wählbar.
  try { datenbank.db.run('ALTER TABLE items ADD COLUMN phantom INTEGER DEFAULT 0'); } catch {}
  // Eigenschaften je Klassifizierung (Werkstoff, Hersteller …) als JSON { Feld-ID: Wert }
  try { datenbank.db.run('ALTER TABLE items ADD COLUMN attributes TEXT DEFAULT NULL'); } catch {}
  // Geplanter Absatz (Stück) — Kalkulation: Entwicklungszeit pro Stück, sonst gilt der verkaufte
  try { datenbank.db.run('ALTER TABLE items ADD COLUMN planned_qty REAL DEFAULT NULL'); } catch {}
  // Jeder je vergebene Kurzcode bleibt hier reserviert — auch nach dem
  // Löschen des Teils, damit ein alter Aufdruck nie auf ein neues Teil zeigt.
  datenbank.db.run(`CREATE TABLE IF NOT EXISTS short_codes (
    code TEXT PRIMARY KEY,
    item_id INTEGER,
    created_at TEXT DEFAULT (datetime('now'))
  )`);
  datenbank.db.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_items_short_code ON items(short_code)');
  datenbank.db.run('INSERT OR IGNORE INTO short_codes (code,item_id) SELECT short_code,id FROM items WHERE short_code IS NOT NULL');
  {
    // Für alte Daten und ältere Sicherungen; virtuelle Baugruppen bekommen keinen
    const missing = all('SELECT id FROM items WHERE short_code IS NULL AND COALESCE(phantom,0)=0 ORDER BY id');
    missing.forEach(r => assignShortCode(r.id));
    if (missing.length) console.log(`Kurzcode: ${missing.length} Teil(e) nachgetragen`);
  }
  try { datenbank.db.run('ALTER TABLE bom ADD COLUMN child_rev_id INTEGER DEFAULT NULL'); } catch {}
  try { datenbank.db.run('ALTER TABLE purchase_order_items ADD COLUMN std_part_id INTEGER REFERENCES standard_parts(id)'); } catch {}
  try { datenbank.db.run('ALTER TABLE inventory_items ADD COLUMN std_part_id INTEGER REFERENCES standard_parts(id)'); } catch {}
  // Material eines Teils: Produktionsposition und Lagerartikel (z. B. gedruckte
  // Teile auf Vorrat) mit Rohmaterial und Lot-Nr. — für die Rückverfolgung
  try { datenbank.db.run('ALTER TABLE inventory_items ADD COLUMN raw_material_id INTEGER REFERENCES raw_materials(id)'); } catch {}
  try { datenbank.db.run('ALTER TABLE inventory_items ADD COLUMN lot_number TEXT DEFAULT NULL'); } catch {}
  try { datenbank.db.run('ALTER TABLE delivery_items ADD COLUMN lot_number TEXT DEFAULT NULL'); } catch {}
  // Auftragsposition gehört bewusst nicht in die Produktion (Versand, Montage …)
  try { datenbank.db.run('ALTER TABLE order_items ADD COLUMN skip_production INTEGER DEFAULT 0'); } catch {}
  // Konstruktionsposition (kind 'design'): brief = was zu konstruieren ist, nur
  // intern; billable 0 = nicht verrechnet (Preis 0, nicht auf den Belegen);
  // done_at = erledigt. Geht nie in die Produktion.
  try { datenbank.db.run('ALTER TABLE order_items ADD COLUMN kind TEXT DEFAULT NULL'); } catch {}
  try { datenbank.db.run('ALTER TABLE order_items ADD COLUMN brief TEXT DEFAULT NULL'); } catch {}
  try { datenbank.db.run('ALTER TABLE order_items ADD COLUMN billable INTEGER DEFAULT 1'); } catch {}
  try { datenbank.db.run('ALTER TABLE order_items ADD COLUMN done_at TEXT DEFAULT NULL'); } catch {}
  // Soll/Ist der Konstruktion: verknüpftes Item oder Projekt (dort wird die Zeit
  // gebucht), offerierte Stunden (Soll) und wann das Ist übernommen wurde
  try { datenbank.db.run('ALTER TABLE order_items ADD COLUMN design_item_id INTEGER DEFAULT NULL'); } catch {}
  try { datenbank.db.run('ALTER TABLE order_items ADD COLUMN design_project_id INTEGER DEFAULT NULL'); } catch {}
  try { datenbank.db.run('ALTER TABLE order_items ADD COLUMN planned_hours REAL DEFAULT NULL'); } catch {}
  // Rüstzeit einer Auftragsposition (Drucker vorbereiten, Platten, Einrichten):
  // zählt einmal für die ganze Position, nicht pro Stück
  try { datenbank.db.run('ALTER TABLE order_items ADD COLUMN setup_hours REAL DEFAULT NULL'); } catch {}
  try { datenbank.db.run('ALTER TABLE order_items ADD COLUMN actual_taken_at TEXT DEFAULT NULL'); } catch {}
  migrateOnce('design-planned-hours-v1', () => {
    datenbank.db.run(`UPDATE order_items SET planned_hours=quantity WHERE kind='design' AND planned_hours IS NULL`);
  });
  // Stückgewicht eines Normteils — zählt in das Gewicht der Baugruppe
  try { datenbank.db.run('ALTER TABLE standard_parts ADD COLUMN weight_g REAL DEFAULT NULL'); } catch {}
  try { datenbank.db.run("ALTER TABLE standard_parts ADD COLUMN manufacturer TEXT DEFAULT ''"); } catch {}
  try { datenbank.db.run('ALTER TABLE deliveries ADD COLUMN material_consumed INTEGER DEFAULT 0'); } catch {}
  // Aus dem Lager statt produziert: Produktionsauftrag direkt „hergestellt“
  try { datenbank.db.run('ALTER TABLE deliveries ADD COLUMN from_stock INTEGER DEFAULT 0'); } catch {}
  try { datenbank.db.run('ALTER TABLE projects ADD COLUMN color TEXT DEFAULT NULL'); } catch {}
  // Kunde des Projekts aus der Kundenliste. projects.customer bleibt als
  // Freitext für Kunden, die (noch) nicht in der Liste stehen — wie bei Aufträgen.
  try { datenbank.db.run('ALTER TABLE projects ADD COLUMN customer_id INTEGER DEFAULT NULL'); } catch {}
  // Projekt zum Auftrag, z. B. ein Konstruktionsauftrag, bevor es Teile gibt
  try { datenbank.db.run('ALTER TABLE orders ADD COLUMN project_id INTEGER DEFAULT NULL'); } catch {}
  // Bisherige Freitext-Kunden verknüpfen, wenn genau ein Kunde so heisst
  migrateOnce('project-customer-link-v1', () => {
    for (const p of all("SELECT id, customer FROM projects WHERE customer_id IS NULL AND TRIM(COALESCE(customer,''))<>''")) {
      const hits = all('SELECT id FROM customers WHERE LOWER(TRIM(name))=LOWER(TRIM(?))', [p.customer]);
      if (hits.length === 1) datenbank.db.run("UPDATE projects SET customer_id=?, customer='' WHERE id=?", [hits[0].id, p.id]);
    }
  });
  try { datenbank.db.run('ALTER TABLE orders ADD COLUMN valid_until TEXT DEFAULT NULL'); } catch {}
  try { datenbank.db.run('ALTER TABLE orders ADD COLUMN origin_quote_number TEXT DEFAULT NULL'); } catch {}
  // Ansprechpartner des Auftrags (Person aus Einstellungen → Benutzer)
  try { datenbank.db.run('ALTER TABLE orders ADD COLUMN contact_user_id INTEGER DEFAULT NULL'); } catch {}
  // Zahlung: Kundenrechnung (Auftrag) und Lieferantenrechnung (Bestellung).
  // Rechnungsdatum und Fälligkeit setzt PLM beim Fakturieren, bezahlt von Hand.
  for (const col of ['invoice_date', 'due_date', 'paid_at'])
    try { datenbank.db.run(`ALTER TABLE orders ADD COLUMN ${col} TEXT DEFAULT NULL`); } catch {}
  for (const col of ['supplier_invoice_no', 'due_date', 'paid_at'])
    try { datenbank.db.run(`ALTER TABLE purchase_orders ADD COLUMN ${col} TEXT DEFAULT NULL`); } catch {}
  // Belege zu einer Bestellung: Rechnung, Lieferschein, Auftragsbestätigung …
  datenbank.db.run(`CREATE TABLE IF NOT EXISTS purchase_order_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    po_id INTEGER NOT NULL REFERENCES purchase_orders(id),
    filename TEXT NOT NULL,
    original_name TEXT NOT NULL,
    file_size INTEGER,
    uploaded_at TEXT DEFAULT (datetime('now'))
  )`);
  try { datenbank.db.run('ALTER TABLE quotes ADD COLUMN migrated_to_order_id INTEGER DEFAULT NULL'); } catch {}
  try { datenbank.db.run('ALTER TABLE purchase_order_items ADD COLUMN raw_material_id INTEGER REFERENCES raw_materials(id)'); } catch {}
  try { datenbank.db.run('ALTER TABLE raw_material_movements ADD COLUMN article_number TEXT DEFAULT NULL'); } catch {}
  // Wareneingang aus einer Bestellung (früher nur am Text „Wareneingang EK-…“ erkennbar)
  try { datenbank.db.run('ALTER TABLE raw_material_movements ADD COLUMN po_id INTEGER DEFAULT NULL'); } catch {}
  try { datenbank.db.run('ALTER TABLE delivery_items ADD COLUMN order_item_id INTEGER REFERENCES order_items(id)'); } catch {}
  // Rabatt aus dem Auftrag: pro Position und für den ganzen Produktionsauftrag.
  // Folgt dem Auftrag — beim Erzeugen übernommen, bei Änderungen nachgeführt.
  try { datenbank.db.run('ALTER TABLE delivery_items ADD COLUMN discount_pct REAL DEFAULT 0'); } catch {}
  try { datenbank.db.run('ALTER TABLE deliveries ADD COLUMN discount_pct REAL DEFAULT 0'); } catch {}
  migrateOnce('delivery-discount-v1', () => {
    datenbank.db.run(`UPDATE deliveries SET discount_pct=COALESCE((SELECT o.discount_pct FROM orders o WHERE o.id=deliveries.order_id),0)
      WHERE order_id IS NOT NULL`);
    datenbank.db.run(`UPDATE delivery_items SET discount_pct=COALESCE((SELECT oi.discount_pct FROM order_items oi WHERE oi.id=delivery_items.order_item_id),0)
      WHERE order_item_id IS NOT NULL`);
  });
  // Gelieferter Stand: welche Revision des Items in dieser Position steckt.
  // NULL = folgt automatisch der aktiven Revision (bis zur Lieferung).
  // rev_fixed: 'manual' = von Hand gewählt, 'delivery' = beim Status
  // „Geliefert" fixiert, 'migration' = nachträglich aus dem Lieferdatum ermittelt.
  try { datenbank.db.run('ALTER TABLE delivery_items ADD COLUMN revision_id INTEGER DEFAULT NULL'); } catch {}
  try { datenbank.db.run('ALTER TABLE delivery_items ADD COLUMN rev_fixed TEXT DEFAULT NULL'); } catch {}
  // Effektive Herstellung der Position (Total für alle Stück): Druckzeit, Filament,
  // Arbeitszeit (Rüsten, Nacharbeit); filaments_json = Gramm pro Filament (Mehrfarbendruck)
  try { datenbank.db.run('ALTER TABLE delivery_items ADD COLUMN actual_print_h REAL DEFAULT NULL'); } catch {}
  try { datenbank.db.run('ALTER TABLE delivery_items ADD COLUMN actual_filament_g REAL DEFAULT NULL'); } catch {}
  try { datenbank.db.run('ALTER TABLE delivery_items ADD COLUMN actual_work_h REAL DEFAULT NULL'); } catch {}
  try { datenbank.db.run('ALTER TABLE delivery_items ADD COLUMN actual_filaments_json TEXT DEFAULT NULL'); } catch {}
  // Zeiterfassung: Von/Bis-Uhrzeit (HH:MM), wenn die Stunden daraus berechnet
  // wurden. NULL = nur die Dauer wurde eingegeben.
  try { datenbank.db.run('ALTER TABLE time_entries ADD COLUMN start_time TEXT DEFAULT NULL'); } catch {}
  try { datenbank.db.run('ALTER TABLE time_entries ADD COLUMN end_time TEXT DEFAULT NULL'); } catch {}
  // Wer die Zeit gearbeitet hat — für den Stundensatz der Person
  try { datenbank.db.run('ALTER TABLE time_entries ADD COLUMN user_id INTEGER DEFAULT NULL'); } catch {}
  // Stundensatz beim Erfassen festgehalten — spätere Änderungen am Satz der
  // Person gelten nur für neue Zeiten. NULL = beim Erfassen gab es keinen Satz.
  try { datenbank.db.run('ALTER TABLE time_entries ADD COLUMN hourly_rate REAL DEFAULT NULL'); } catch {}
  // Gelöschtes Teil, Projekt oder Auftrag: die Zeiten bleiben (geleistete Arbeit),
  // mit Nummer und Name von damals. deleted_at gesetzt = gehört zu Gelöschtem.
  try { datenbank.db.run('ALTER TABLE time_entries ADD COLUMN deleted_at TEXT DEFAULT NULL'); } catch {}
  try { datenbank.db.run('ALTER TABLE time_entries ADD COLUMN deleted_label TEXT DEFAULT NULL'); } catch {}
  try { datenbank.db.run('ALTER TABLE time_entries ADD COLUMN deleted_project_id INTEGER DEFAULT NULL'); } catch {}
  try { datenbank.db.run('ALTER TABLE time_entries ADD COLUMN deleted_project_label TEXT DEFAULT NULL'); } catch {}
  // Zeit direkt am Projekt (Besprechung, Konzept, Recherche — noch kein Teil)
  try { datenbank.db.run('ALTER TABLE time_entries ADD COLUMN project_id INTEGER DEFAULT NULL'); } catch {}
  // Schon früher verwaiste Zeiten: als gelöscht markieren, die Namen sind nicht mehr bekannt
  migrateOnce('time-entries-orphans-v1', () => {
    datenbank.db.run(`UPDATE time_entries SET deleted_at=datetime('now') WHERE deleted_at IS NULL AND (
      (item_id IS NOT NULL AND item_id NOT IN (SELECT id FROM items)) OR
      (item_id IS NULL AND order_id IS NOT NULL AND order_id NOT IN (SELECT id FROM orders)))`);
  });
  // Gelöschtes Teil / gelöschter Auftrag: die alte ID steht in einer eigenen
  // Spalte, item_id/order_id werden leer. Sonst verweisen sie ins Leere, und
  // der Fremdschlüssel lässt das Teil bzw. den Auftrag nicht löschen.
  try { datenbank.db.run('ALTER TABLE time_entries ADD COLUMN deleted_item_id INTEGER DEFAULT NULL'); } catch {}
  try { datenbank.db.run('ALTER TABLE time_entries ADD COLUMN deleted_order_id INTEGER DEFAULT NULL'); } catch {}
  migrateOnce('time-entries-deleted-ids-v1', () => {
    datenbank.db.run(`UPDATE time_entries SET deleted_item_id=item_id, item_id=NULL
      WHERE deleted_at IS NOT NULL AND item_id IS NOT NULL`);
    datenbank.db.run(`UPDATE time_entries SET deleted_order_id=order_id, order_id=NULL
      WHERE deleted_at IS NOT NULL AND order_id IS NOT NULL`);
  });
  // Bestehende Zeiten: einmalig der heutige Satz ihrer Person bzw. der Standard
  migrateOnce('time-entry-rates-v1', () => {
    all('SELECT id, user_id FROM time_entries WHERE hourly_rate IS NULL').forEach(te =>
      datenbank.db.run('UPDATE time_entries SET hourly_rate=? WHERE id=?', [rateForUser(te.user_id), te.id]));
  });
  // Füllmuster aus dem Slicer (gyroid, grid …). Für schon hochgeladene 3MF
  // einmalig nachtragen, damit es nicht erst nach einem neuen Upload erscheint.
  try { datenbank.db.run('ALTER TABLE print_settings ADD COLUMN infill_pattern TEXT DEFAULT NULL'); } catch {}
  // Prüfsumme der gespeicherten Datei — wird beim ersten Vergleich berechnet
  // und dann nicht mehr neu gelesen (Checkout-Scan, Check-in, Revisionsvergleich)
  try { datenbank.db.run('ALTER TABLE datasets ADD COLUMN sha1 TEXT DEFAULT NULL'); } catch {}
  // Vorschaubild in der 3MF: NULL = noch nicht geprüft, 1 = vorhanden, 0 = keins
  try { datenbank.db.run('ALTER TABLE datasets ADD COLUMN thumb INTEGER DEFAULT NULL'); } catch {}
  // Aussenmasse einer STL als JSON [x,y,z] in mm — ebenfalls beim ersten
  // Abruf berechnet. NULL = noch nicht gerechnet, '' = nicht lesbar.
  try { datenbank.db.run('ALTER TABLE datasets ADD COLUMN dims TEXT DEFAULT NULL'); } catch {}

  // Rückverfolgung: welche Material-Charge in welcher Produktionsposition
  // steckt, und die Prüfung je Position (wer, wann, Ergebnis)
  try { datenbank.db.run('ALTER TABLE raw_material_movements ADD COLUMN delivery_id INTEGER DEFAULT NULL'); } catch {}
  try { datenbank.db.run('ALTER TABLE raw_material_movements ADD COLUMN delivery_item_id INTEGER DEFAULT NULL'); } catch {}
  for (const col of ['inspection_result', 'inspection_note', 'inspected_by', 'inspected_at']) {
    try { datenbank.db.run(`ALTER TABLE delivery_items ADD COLUMN ${col} TEXT DEFAULT NULL`); } catch {}
  }
  // Ältere Abbuchungen kennen den Produktionsauftrag nur aus der Notiz
  // („Verbrauch LS-2026-001") — einmalig verknüpfen, die Position nur wenn eindeutig
  // Bisherige Revisionen bekommen den heutigen Text als ihren eigenen
  migrateOnce('rev-item-description-v1', () => {
    datenbank.db.run(`UPDATE revisions SET item_description=(SELECT COALESCE(description,'') FROM items WHERE items.id=revisions.item_id)
            WHERE item_description IS NULL`);
  });
  migrateOnce('trace-consumption-links-v1', () => {
    for (const m of all("SELECT id, raw_material_id, notes FROM raw_material_movements WHERE type='out' AND delivery_id IS NULL AND notes LIKE 'Verbrauch %'")) {
      const d = get('SELECT id FROM deliveries WHERE number=?', [m.notes.slice('Verbrauch '.length).trim()]);
      if (!d) continue;
      const pos = all('SELECT id FROM delivery_items WHERE delivery_id=? AND raw_material_id=?', [d.id, m.raw_material_id]);
      datenbank.db.run('UPDATE raw_material_movements SET delivery_id=?, delivery_item_id=? WHERE id=?', [d.id, pos.length === 1 ? pos[0].id : null, m.id]);
    }
  });

  // Änderungsanträge (ECR): eine Änderung mit Begründung für ein oder mehrere
  // Teile. OPEN → APPROVED → IN_WORK → DONE, oder REJECTED.
  datenbank.db.run(`CREATE TABLE IF NOT EXISTS ecrs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT UNIQUE,
    title TEXT NOT NULL,
    reason TEXT DEFAULT '',
    description TEXT DEFAULT '',
    status TEXT DEFAULT 'OPEN',
    created_by TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    decided_by TEXT,
    decided_at TEXT,
    decision_note TEXT,
    done_at TEXT
  )`);
  // rev_before: Stand beim Anlegen, rev_after: Revision, in der geändert wird
  datenbank.db.run(`CREATE TABLE IF NOT EXISTS ecr_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ecr_id INTEGER NOT NULL,
    item_id INTEGER NOT NULL,
    note TEXT DEFAULT '',
    rev_before INTEGER,
    rev_after INTEGER,
    UNIQUE(ecr_id, item_id)
  )`);
  // Rückmeldungen ans Admin: Fehler oder Idee, mit dem Kontext, in dem sie
  // entstanden ist (Ansicht, Item, Browser, letzte Skriptfehler). OPEN → DONE.
  datenbank.db.run(`CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK (kind IN ('BUG','IDEA')),
    text TEXT NOT NULL,
    context TEXT,
    user_id INTEGER,
    user_name TEXT,
    status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','DONE')),
    created_at TEXT DEFAULT (datetime('now')),
    done_by TEXT,
    done_at TEXT
  )`);
  migrateOnce('infill-pattern-from-3mf-v1', () => {
    let n = 0;
    for (const ps of all("SELECT revision_id FROM print_settings WHERE infill_pattern IS NULL OR infill_pattern=''")) {
      const files = all("SELECT filename FROM datasets WHERE revision_id=? AND LOWER(original_name) LIKE '%.3mf' ORDER BY id DESC", [ps.revision_id]);
      for (const f of files) {
        let parsed;
        try { parsed = parse3mfSettings(fs.readFileSync(path.join(konfig.FILES_DIR, f.filename))); } catch { continue; }
        const pattern = parsed.settings && printSettingsFrom3mf(parsed.settings).infill_pattern;
        if (pattern) { run('UPDATE print_settings SET infill_pattern=? WHERE revision_id=?', [pattern, ps.revision_id]); n++; break; }
      }
    }
    if (n) console.log(`Füllmuster aus 3MF nachgetragen: ${n} Revision(en)`);
  });
  // Bei Baugruppen zusätzlich die komplette Struktur zum Lieferzeitpunkt:
  // jedes Unterteil mit der Revision, die damals verbaut war. Nummer und Name
  // sind kopiert, damit der Stand lesbar bleibt, auch wenn ein Item später
  // umbenannt oder gelöscht wird. unit_qty = Menge pro gelieferter Einheit.
  datenbank.db.run(`CREATE TABLE IF NOT EXISTS delivery_structure (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    delivery_item_id INTEGER NOT NULL,
    parent_item_id INTEGER,
    item_id INTEGER NOT NULL,
    revision_id INTEGER,
    rev TEXT,
    item_number TEXT,
    name TEXT,
    item_type TEXT,
    quantity REAL DEFAULT 1,
    unit_qty REAL DEFAULT 1,
    depth INTEGER DEFAULT 1,
    position INTEGER DEFAULT 0
  )`);
  // Kalkulation einer Auftragsposition (kalkulation.js): Eingaben und Sätze,
  // wie sie beim Speichern galten. Die neuste ohne superseded_at gilt; ältere
  // bleiben als Verlauf. Nach der Bestätigung des Auftrags ist sie der Plan.
  datenbank.db.run(`CREATE TABLE IF NOT EXISTS order_item_calcs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_item_id INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    user_id INTEGER,
    quantity REAL,
    inputs_json TEXT NOT NULL,
    suggested_price REAL,
    superseded_at TEXT
  )`);
  datenbank.db.run('CREATE INDEX IF NOT EXISTS idx_order_item_calcs_item ON order_item_calcs(order_item_id)');
  // Kalkulation des Verkaufspreises einer Revision (Preisdialog beim Teil):
  // jede gespeicherte Rechnung bleibt als Verlauf. form_json: was eingetragen
  // war, calc_json: Eingaben mit Herkunft und Ergebnis, price: der gespeicherte Preis.
  datenbank.db.run(`CREATE TABLE IF NOT EXISTS revision_price_calcs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    revision_id INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    user_id INTEGER,
    quantity REAL,
    form_json TEXT NOT NULL,
    calc_json TEXT NOT NULL,
    per_piece REAL,
    suggested_price REAL,
    price REAL
  )`);
  datenbank.db.run('CREATE INDEX IF NOT EXISTS idx_revision_price_calcs_rev ON revision_price_calcs(revision_id)');
  datenbank.db.run(`INSERT OR IGNORE INTO counters VALUES ('rm_lot',0)`);

  // Angebote sind keine eigene Sache mehr, sondern die erste Phase eines
  // Auftrags. Bestehende Angebote wandern einmalig herueber und behalten ihre
  // ANG-Nummer, damit gedruckte Belege zuordenbar bleiben. Bereits umgewandelte
  // Angebote (ACCEPTED) haben schon einen Auftrag und werden uebersprungen.
  migrateOnce('quotes-as-order-phase-v1', () => {
    let moved = 0, skipped = 0;
    // ACCEPTED heisst: das Angebot wurde schon in einen Auftrag umgewandelt,
    // der Auftrag existiert also bereits. Kein zweiter Datensatz dafuer.
    // ('SKIP' statt null, weil `null ?? 'QUOTE'` zu 'QUOTE' aufloesen wuerde.)
    const STATUS = { DRAFT: 'QUOTE', SENT: 'QUOTE', ACCEPTED: 'SKIP', DECLINED: 'DECLINED' };
    for (const q of all('SELECT * FROM quotes ORDER BY id')) {
      const target = STATUS[q.status] || 'QUOTE';
      if (target === 'SKIP') { skipped++; continue; }
      if (get('SELECT 1 as y FROM orders WHERE number=?', [q.number])) { skipped++; continue; }
      const oid = runGetId(`INSERT INTO orders
        (number,customer_id,customer_name_free,title,status,notes,order_date,valid_until,
         tax_rate,discount_pct,payment_terms,include_tax,estimated_hours,include_hours,origin_quote_number)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [q.number, q.customer_id, q.customer_name_free || null, q.title, target, q.notes || '',
         q.quote_date || null, q.valid_until || null, q.tax_rate, q.discount_pct,
         q.payment_terms || '', q.include_tax || 0, q.estimated_hours || 0, q.include_hours || 0, q.number]);
      for (const qi of all('SELECT * FROM quote_items WHERE quote_id=? ORDER BY COALESCE(position,id),id', [q.id])) {
        run(`INSERT INTO order_items
          (order_id,item_id,description,quantity,unit,unit_price,discount_pct,notes,position,
           raw_material_id,estimated_hours,printer_name,estimated_print_hours)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [oid, qi.item_id, qi.description, qi.quantity, normUnit(qi.unit), qi.unit_price, qi.discount_pct,
           qi.notes || '', qi.position || null, qi.raw_material_id || null, qi.estimated_hours || null,
           qi.printer_name || '', qi.estimated_print_hours || null]);
      }
      run('UPDATE quotes SET migrated_to_order_id=? WHERE id=?', [oid, q.id]);
      moved++;
    }
    if (moved || skipped) console.log(`Migration Angebote -> Auftragsphase: ${moved} übernommen, ${skipped} übersprungen`);
  });

  // Indizes auf Fremdschlüssel- und Filterspalten (idempotent)
  [
    'CREATE INDEX IF NOT EXISTS idx_items_project        ON items(project_id)',
    'CREATE INDEX IF NOT EXISTS idx_items_parent         ON items(parent_id)',
    'CREATE INDEX IF NOT EXISTS idx_items_variant        ON items(variant_group_id)',
    'CREATE INDEX IF NOT EXISTS idx_revisions_item       ON revisions(item_id)',
    'CREATE INDEX IF NOT EXISTS idx_datasets_revision    ON datasets(revision_id)',
    'CREATE INDEX IF NOT EXISTS idx_datasets_size        ON datasets(file_size)',
    'CREATE INDEX IF NOT EXISTS idx_bom_parent           ON bom(parent_rev_id)',
    'CREATE INDEX IF NOT EXISTS idx_bom_child            ON bom(child_item_id)',
    'CREATE INDEX IF NOT EXISTS idx_bom_std_part         ON bom_std_parts(std_part_id)',
    'CREATE INDEX IF NOT EXISTS idx_changelog_entity     ON changelog(entity_type, entity_id)',
    'CREATE INDEX IF NOT EXISTS idx_changelog_created    ON changelog(created_at)',
    'CREATE INDEX IF NOT EXISTS idx_erp_log_entity       ON erp_log(entity_type, entity_id)',
    'CREATE INDEX IF NOT EXISTS idx_erp_log_created      ON erp_log(created_at)',
    'CREATE INDEX IF NOT EXISTS idx_order_items_order    ON order_items(order_id)',
    'CREATE INDEX IF NOT EXISTS idx_order_items_item     ON order_items(item_id)',
    'CREATE INDEX IF NOT EXISTS idx_quote_items_quote    ON quote_items(quote_id)',
    'CREATE INDEX IF NOT EXISTS idx_delivery_items_del   ON delivery_items(delivery_id)',
    'CREATE INDEX IF NOT EXISTS idx_deliveries_order     ON deliveries(order_id)',
    'CREATE INDEX IF NOT EXISTS idx_po_items_po          ON purchase_order_items(po_id)',
    'CREATE INDEX IF NOT EXISTS idx_documents_project    ON documents(project_id)',
    'CREATE INDEX IF NOT EXISTS idx_inv_movements_item   ON inventory_movements(item_id)',
    'CREATE INDEX IF NOT EXISTS idx_rm_movements_mat     ON raw_material_movements(raw_material_id)',
    'CREATE INDEX IF NOT EXISTS idx_rm_movements_del     ON raw_material_movements(delivery_id)',
    'CREATE INDEX IF NOT EXISTS idx_rm_movements_di      ON raw_material_movements(delivery_item_id)',
    'CREATE INDEX IF NOT EXISTS idx_ecr_items_ecr        ON ecr_items(ecr_id)',
    'CREATE INDEX IF NOT EXISTS idx_ecr_items_item       ON ecr_items(item_id)',
    'CREATE INDEX IF NOT EXISTS idx_std_part_files_part  ON standard_part_files(std_part_id)',
    'CREATE INDEX IF NOT EXISTS idx_time_entries_order   ON time_entries(order_id)',
    'CREATE INDEX IF NOT EXISTS idx_time_entries_item    ON time_entries(item_id)',
    'CREATE INDEX IF NOT EXISTS idx_delivery_items_rev   ON delivery_items(revision_id)',
    'CREATE INDEX IF NOT EXISTS idx_delivery_items_item  ON delivery_items(item_id)',
    'CREATE INDEX IF NOT EXISTS idx_dstruct_di           ON delivery_structure(delivery_item_id)',
    'CREATE INDEX IF NOT EXISTS idx_dstruct_item         ON delivery_structure(item_id)',
    'CREATE INDEX IF NOT EXISTS idx_dstruct_rev          ON delivery_structure(revision_id)',
    'CREATE INDEX IF NOT EXISTS idx_items_class          ON items(classification)',
  ].forEach(sql => datenbank.db.run(sql));

  // Lieferungen von vor dieser Funktion bekommen ihren Stand nachträglich:
  // die Revision, die am Lieferdatum aktiv war. Als 'migration' markiert,
  // damit die Oberfläche sie als ermittelt statt erfasst kennzeichnen kann.
  migrateOnce('delivered-revisions-v1', () => {
    let fixed = 0;
    for (const d of all("SELECT id, delivery_date, updated_at FROM deliveries WHERE status='DELIVERED'")) {
      const date = d.delivery_date || (d.updated_at || '').slice(0, 10) || null;
      for (const di of all('SELECT * FROM delivery_items WHERE delivery_id=? AND item_id IS NOT NULL AND revision_id IS NULL', [d.id])) {
        if (freezeDeliveryItem(di, 'migration', itemId => revisionAt(itemId, date))) fixed++;
      }
    }
    if (fixed) console.log(`Migration gelieferter Stand: ${fixed} Position(en) nachträglich fixiert`);
  });

  // Klassifizierungen vereinheitlichen: Leerzeichen und Gross-/Kleinschreibung
  // auf den Namen in der Liste ziehen, sonst zerfällt die Suche nach Klasse.
  migrateOnce('classification-normalize-v1', () => {
    const n = normalizeAllClassifications();
    if (n) console.log(`Migration Klassifizierung: ${n} Item(s) vereinheitlicht`);
  });

  // Gleiche Begriffe auch in der bestehenden Historie: frühere englische
  // Einträge auf die heutigen deutschen Bezeichnungen ziehen.
  migrateOnce('changelog-german-v1', () => {
    const map = {
      'Created': 'Erstellt', 'Updated': 'Geändert',
      'Dataset Added': 'Datei hinzugefügt', 'Dataset Deleted': 'Datei gelöscht',
      'BOM Add': 'BOM: Position hinzugefügt', 'BOM Entfernt': 'BOM: Position entfernt',
      'BOM Import': 'BOM importiert', 'BOM Revision': 'BOM: Revision',
      'REL': 'Status → REL', 'artikel_nr': 'Artikel-Nr. vergeben',
    };
    for (const [from, to] of Object.entries(map)) datenbank.db.run('UPDATE changelog SET action=? WHERE action=?', [to, from]);
    datenbank.db.run("UPDATE changelog SET action=REPLACE(action,'Status -> ','Status → ') WHERE action LIKE 'Status -> %'");
    datenbank.db.run("UPDATE revisions SET description='Erste Revision' WHERE description='Initial revision'");
  });
  // Der Begriff BOM bleibt. Wo changelog-german-v1 schon mit „Stückliste: …"
  // gelaufen ist, die Einträge auf die BOM-Bezeichnungen zurückziehen.
  migrateOnce('changelog-bom-v1', () => {
    const map = {
      'Stückliste: Position hinzugefügt': 'BOM: Position hinzugefügt',
      'Stückliste: Position entfernt': 'BOM: Position entfernt',
      'Stückliste importiert': 'BOM importiert',
      'Stückliste: Revision': 'BOM: Revision',
    };
    for (const [from, to] of Object.entries(map)) datenbank.db.run('UPDATE changelog SET action=? WHERE action=?', [to, from]);
  });

  // Bisherige Werte vom Item in alle seine Revisionen übernehmen
  migrateOnce('revision-weight-price-v1', () => {
    datenbank.db.run(`UPDATE revisions SET
      weight_g=(SELECT weight_g FROM items WHERE items.id=revisions.item_id),
      default_price=(SELECT default_price FROM items WHERE items.id=revisions.item_id)`);
  });

  // ECO-Revisionen, deren Nachfolger schon freigegeben ist, sind veraltet —
  // früher blieben sie beim Freigeben der neuen Revision auf ECO stehen
  migrateOnce('eco-to-obs-v1', () => {
    datenbank.db.run(`UPDATE revisions SET status='OBS', updated_at=datetime('now') WHERE status='ECO'
      AND EXISTS (SELECT 1 FROM revisions n WHERE n.item_id=revisions.item_id AND n.status='REL' AND n.id>revisions.id)`);
  });

  // Lieferanten-Adressen aus dem Freitext in Strasse/PLZ/Ort/Land übernehmen.
  // Was sich nicht eindeutig zerlegen lässt, bleibt als Freitext stehen.
  migrateOnce('supplier-address-split-v1', () => {
    let n = 0;
    for (const s of all("SELECT id, address FROM suppliers WHERE COALESCE(address,'')!='' AND COALESCE(city,'')=''")) {
      const a = splitAddress(s.address);
      if (!a) continue;
      datenbank.db.run('UPDATE suppliers SET street=?,postal_code=?,city=?,country=? WHERE id=?', [a.street, a.postal_code, a.city, a.country, s.id]);
      n++;
    }
    if (n) console.log(`Migration Lieferanten-Adresse: ${n} übernommen`);
  });
  // Pflicht für die Freigabe, solange nichts eingestellt ist: eine Datei und
  // das Gewicht. Wer die Liste schon gespeichert hat, behält seine Auswahl.
  migrateOnce('release-checks-default-v1', () => {
    datenbank.db.run("INSERT OR IGNORE INTO settings (key,value) VALUES ('release_checks','file,weight')");
  });
  // Einheiten als Code statt deutschem Wort („Stk“ → pcs, „Pauschal“ → flat)
  migrateOnce('unit-codes-v1', () => {
    for (const t of ['bom', 'bom_std_parts', 'order_items', 'quote_items', 'delivery_items',
      'purchase_order_items', 'inventory_items', 'raw_materials']) {
      for (const r of all(`SELECT DISTINCT unit FROM ${t} WHERE unit IS NOT NULL`)) {
        const code = normUnit(r.unit);
        if (code !== r.unit) datenbank.db.run(`UPDATE ${t} SET unit=? WHERE unit=?`, [code, r.unit]);
      }
    }
  });
  migrateOnce('category-codes-v1', () => {
    for (const r of all('SELECT DISTINCT category FROM inventory_items WHERE category IS NOT NULL')) {
      const code = normInvCategory(r.category);
      if (code !== r.category) datenbank.db.run('UPDATE inventory_items SET category=? WHERE category=?', [code, r.category]);
    }
    for (const r of all("SELECT DISTINCT standard FROM standard_parts WHERE COALESCE(standard,'')!=''")) {
      const code = normStandard(r.standard);
      if (code !== r.standard) datenbank.db.run('UPDATE standard_parts SET standard=? WHERE standard=?', [code, r.standard]);
    }
  });
  // Sprache der Belege: Wer schon Belege erstellt hat, behält Deutsch
  migrateOnce('doc-lang-existing-v1', () => {
    if (['projects', 'items', 'customers', 'orders'].some(t => get(`SELECT 1 AS y FROM ${t} LIMIT 1`)))
      datenbank.db.run("INSERT OR IGNORE INTO settings (key,value) VALUES ('doc_lang','de')");
  });
  // Sprache der Oberfläche: Ohne Einstellung richtet sie sich nach dem Browser.
  // Wer schon mit PLM arbeitet, behält Deutsch — auch mit englischem Browser.
  migrateOnce('ui-lang-existing-v1', () => {
    if (['projects', 'items', 'customers', 'orders'].some(t => get(`SELECT 1 AS y FROM ${t} LIMIT 1`)))
      datenbank.db.run("INSERT OR IGNORE INTO settings (key,value) VALUES ('ui_lang','de')");
  });

  // Item und Projekt löschen liessen die Normteile der Stückliste stehen
  // (jetzt deleteRevisionContent in revisionsstand.js): einmal aufräumen
  migrateOnce('orphan-bom-std-v1', () => {
    datenbank.db.run('DELETE FROM bom_std_parts WHERE parent_rev_id NOT IN (SELECT id FROM revisions)');
  });

  applyAdminPinReset();
  saveDb();
  console.log('Datenbank bereit: ' + konfig.DB_PATH);
  recalcOnStart();
}

// Notausgang, wenn die Admin-PIN vergessen ist: In plm.config die Zeile
// reset_admin_pin=1 eintragen und PLM neu starten. Die PINs aller aktiven
// Admins werden entfernt, die Zeile danach gelöscht. Das braucht Zugriff auf
// die Dateien dieses PCs bzw. Servers — über den Browser geht es nicht.
function applyAdminPinReset() {
  if (loadConfig().reset_admin_pin !== '1') return;
  const admins = all("SELECT id, name FROM users WHERE role='admin' AND active=1 AND pin_hash IS NOT NULL");
  for (const a of admins) {
    datenbank.db.run('UPDATE users SET pin_hash=NULL WHERE id=?', [a.id]);
    _pinFails.delete(a.id);
    log('user', a.id, 'Person geändert', `${a.name}: PIN zurückgesetzt (über plm.config)`);
  }
  try { removeConfigKey('reset_admin_pin'); }
  catch (err) { console.error('  reset_admin_pin konnte nicht aus plm.config entfernt werden: ' + err.message); }
  console.log(admins.length
    ? `Admin-PIN zurueckgesetzt: ${admins.map(a => a.name).join(', ')} - jetzt ohne PIN waehlen und eine neue setzen`
    : 'reset_admin_pin: kein Admin mit PIN gefunden');
}

function recalcOnStart() {
  // Rohmaterial: stock_qty aus Movements neu berechnen
  const rmIds = all('SELECT id FROM raw_materials').map(r => r.id);
  let rmFixed = 0;
  for (const id of rmIds) {
    const calc = get(`SELECT COALESCE(SUM(CASE WHEN type='in' THEN qty ELSE -qty END),0) as s FROM raw_material_movements WHERE raw_material_id=?`, [id])?.s || 0;
    const cur  = get('SELECT stock_qty FROM raw_materials WHERE id=?', [id])?.stock_qty ?? 0;
    if (Math.abs(calc - cur) > 0.0001) {
      run('UPDATE raw_materials SET stock_qty=MAX(0,?) WHERE id=?', [calc, id]);
      rmFixed++;
    }
  }

  // Lagerartikel: stock_qty aus inventory_transactions neu berechnen (falls Tabelle existiert)
  try {
    const invIds = all('SELECT id FROM inventory_items').map(r => r.id);
    let invFixed = 0;
    for (const id of invIds) {
      const calc = get(`SELECT COALESCE(SUM(CASE WHEN type='in' THEN qty ELSE -qty END),0) as s FROM inventory_transactions WHERE inventory_item_id=?`, [id])?.s;
      if (calc == null) break; // Tabelle ohne Einträge — kein Handlungsbedarf
      const cur = get('SELECT stock_qty FROM inventory_items WHERE id=?', [id])?.stock_qty ?? 0;
      if (Math.abs(calc - cur) > 0.0001) {
        run('UPDATE inventory_items SET stock_qty=MAX(0,?) WHERE id=?', [calc, id]);
        invFixed++;
      }
    }
    if (invFixed) console.log(`recalc: ${invFixed} Lagerartikel-Bestände korrigiert`);
  } catch {}

  if (rmFixed) console.log(`recalc: ${rmFixed} Rohmaterial-Bestände korrigiert`);

  // PLM Status-Übersicht loggen
  const byStatus = all(`
    SELECT r.status, COUNT(*) as count
    FROM revisions r JOIN items i ON r.item_id = i.id
    WHERE r.id = (SELECT MAX(r2.id) FROM revisions r2 WHERE r2.item_id = r.item_id)
    GROUP BY r.status ORDER BY r.status`);
  if (byStatus.length) {
    console.log('PLM Status: ' + byStatus.map(s => `${s.status}=${s.count}`).join(' · '));
  }

  if (rmFixed) saveDb();
}

function migrateOnce(key, fn) {
  const applied = get('SELECT 1 as y FROM applied_migrations WHERE key=?', [key]);
  if (applied) return;
  fn();
  datenbank.db.run('INSERT OR IGNORE INTO applied_migrations (key) VALUES (?)', [key]);
  saveDb();
}
