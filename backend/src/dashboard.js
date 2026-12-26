// Dashboard, Statistik und Speicherplatz.

const express = require('express');
const path = require('path');
const fs = require('fs');
const router = express.Router();

module.exports = { router };

const konfig = require('./konfig');
const { get, all, count } = require('./datenbank');
const { BACKUP_NAME_RE } = require('./sicherungen');
const { getLatestRevision } = require('./revisionsstand');
const { isAdminReq } = require('./historie');
const { _isThisPc } = require('./sperre');
const { openPayments } = require('./zahlungen');
const { APP_VERSION } = require('./version');
const { openPoForArticle } = require('./einkauf');
// Ganzes Modul: REVENUE_STATUSES ist ein Getter und erst nach dem Laden lesbar
const auftraege = require('./auftraege');

// Nur was offen ist und Aufmerksamkeit braucht — leere Bereiche blendet die
// Oberfläche aus. Fristen sind schon sortiert: die dringendsten zuerst.
router.get('/api/dashboard', (req, res) => {
  const thisMonth = new Date().toISOString().slice(0, 7);
  const orders = (statuses, orderBy) => all(`
    SELECT o.id, o.number, o.title, o.status, o.delivery_date, o.valid_until, o.origin_quote_number, o.paid_at,
      COALESCE(c.name, o.customer_name_free) as customer_name
    FROM orders o
    LEFT JOIN customers c ON o.customer_id = c.id
    WHERE o.status IN (${statuses.map(() => '?').join(',')})
    ORDER BY ${orderBy}`, statuses)
    .map(o => ({ ...o, total: auftraege.orderInvoiceAmounts(o.id)?.total ?? 0 }));   // wie auf der Rechnung
  // Offen: Entwurf, bestätigt und geliefert (noch zu fakturieren) — mit dem Stand
  // ihrer Produktionsaufträge für die Fortschrittsleiste
  const openOrders = orders(['DRAFT', 'CONFIRMED', 'DELIVERED'], 'o.id DESC');
  const prodOf = {};
  for (const d of all('SELECT order_id, status FROM deliveries WHERE order_id IS NOT NULL')) (prodOf[d.order_id] ??= []).push({ status: d.status });
  openOrders.forEach(o => { o.deliveries = prodOf[o.id] || []; });
  // Angebote sind Aufträge in der Phase QUOTE — die bald ablaufenden zuerst
  const openQuotes = orders(['QUOTE'], 'o.valid_until IS NULL, o.valid_until, o.id DESC');

  // Produktion: noch nicht geliefert, die fälligsten zuerst
  const openDeliveries = all(`
    SELECT d.id, d.number, d.title, d.status, d.delivery_date, d.order_id, o.number AS order_number,
      COALESCE(c.name, d.customer_name_free) as customer_name,
      (SELECT COUNT(*) FROM delivery_items di WHERE di.delivery_id = d.id) AS item_count
    FROM deliveries d
    LEFT JOIN customers c ON d.customer_id = c.id
    LEFT JOIN orders o ON o.id = d.order_id
    WHERE d.status != 'DELIVERED'
    ORDER BY d.delivery_date IS NULL, d.delivery_date, d.id DESC`);

  // Offene Konstruktionspositionen in laufenden Aufträgen (nicht in Angeboten:
  // dort ist noch nichts beauftragt), die mit dem frühesten Liefertermin zuerst
  const openDesign = all(`
    SELECT oi.id, oi.description, oi.order_id, o.number AS order_number, o.title AS order_title, o.delivery_date,
      COALESCE(c.name, o.customer_name_free) AS customer_name
    FROM order_items oi JOIN orders o ON o.id=oi.order_id LEFT JOIN customers c ON c.id=o.customer_id
    WHERE oi.kind='design' AND oi.done_at IS NULL AND o.status IN ('DRAFT','CONFIRMED','DELIVERED','INVOICED')
    ORDER BY o.delivery_date IS NULL, o.delivery_date, o.number, COALESCE(oi.position,oi.id)`);

  // PLM items currently in REV (awaiting approval)
  const inReview = all(`
    SELECT i.id, i.item_number, i.item_type, i.name, i.project_id,
      r.id as rev_id, r.rev, r.status, r.updated_at,
      p.number as project_number, p.name as project_name
    FROM revisions r
    JOIN items i ON r.item_id = i.id
    JOIN projects p ON i.project_id = p.id
    WHERE r.status = 'REV'
    ORDER BY r.updated_at DESC`);

  // Lager auf oder unter dem Mindestbestand, die knappsten zuerst
  // Lagerartikel und Rohmaterial auf oder unter dem Mindestbestand, die
  // knappsten zuerst — mit der offenen Bestellung, falls schon nachbestellt
  const lowStock = [
    ...all(`SELECT id, name, color, material, unit, stock_qty, min_qty, 'inv' AS kind FROM inventory_items
      WHERE min_qty > 0 AND stock_qty <= min_qty`),
    ...all(`SELECT id, name, color, material_type AS material, unit, stock_qty, min_qty, 'rm' AS kind FROM raw_materials
      WHERE min_qty > 0 AND stock_qty <= min_qty`),
  ].sort((a, b) => (b.stock_qty < b.min_qty) - (a.stock_qty < a.min_qty) || a.name.localeCompare(b.name))
   .map(x => ({ ...x, open_po: openPoForArticle(x.kind, x.id) }));

  // Umsatz der letzten sechs Monate (wie revenueMonth: nach Anlagedatum), ältester zuerst
  // Umsatz netto (ohne MwSt., nach allen Rabatten, mit verrechneter Arbeitszeit) —
  // derselbe Betrag wie in den Kennzahlen und beim Kunden; hier nach Anlagemonat
  const netById = new Map(all(`SELECT id, substr(created_at,1,7) AS m FROM orders
    WHERE status IN (${auftraege.REVENUE_STATUSES.map(() => '?').join(',')})`, auftraege.REVENUE_STATUSES)
    .map(o => [o.id, { m: o.m, net: auftraege.orderInvoiceAmounts(o.id)?.net || 0 }]));
  const revenueOf = month => [...netById.values()].filter(o => !month || o.m === month).reduce((s, o) => s + o.net, 0);
  const revenueMonths = () => Array.from({ length: 6 }, (_, i) => {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - (5 - i));
    const m = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    return { month: m, total: revenueOf(m) };
  });
  const revenue = monthOnly => revenueOf(monthOnly ? thisMonth : null);

  // Kennzahlen zur Datenbank — Zählungen und Summen aus der DB (die
  // Dateigrössen stehen in datasets), ohne jede Datei auf der Platte anzufassen
  const n = sql => get(sql)?.n || 0;
  let dbBytes = 0, lastBackup = null;
  try { dbBytes = fs.statSync(konfig.DB_PATH).size; } catch {}
  try {
    for (const f of fs.readdirSync(konfig.BACKUP_DIR)) {
      if (!BACKUP_NAME_RE.test(f)) continue;
      const t = fs.statSync(path.join(konfig.BACKUP_DIR, f)).mtime.toISOString();
      if (!lastBackup || t > lastBackup) lastBackup = t;
    }
  } catch {}
  const stats = {
    projects:   n('SELECT COUNT(*) n FROM projects'),
    assemblies: n("SELECT COUNT(*) n FROM items WHERE item_type='asm'"),
    parts:      n("SELECT COUNT(*) n FROM items WHERE item_type='prt'"),
    documents:  n("SELECT COUNT(*) n FROM items WHERE item_type='doc'"),
    released:   n("SELECT COUNT(DISTINCT item_id) n FROM revisions WHERE status='REL'"),
    revisions:  n('SELECT COUNT(*) n FROM revisions'),
    standard_parts: n('SELECT COUNT(*) n FROM standard_parts'),
    customers:  n('SELECT COUNT(*) n FROM customers'),
    orders:     n("SELECT COUNT(*) n FROM orders WHERE status IN ('DRAFT','CONFIRMED','DELIVERED','INVOICED')"),
    delivered:  n("SELECT COUNT(*) n FROM deliveries WHERE status='DELIVERED'"),
    hours:      n('SELECT COALESCE(SUM(hours),0) n FROM time_entries'),
    files:      n('SELECT COUNT(*) n FROM datasets'),
    files_bytes: n('SELECT COALESCE(SUM(file_size),0) n FROM datasets'),
    db_bytes:   dbBytes,
    last_backup: lastBackup,
    since:      get('SELECT MIN(n) n FROM (SELECT MIN(created_at) n FROM changelog UNION ALL SELECT MIN(created_at) FROM erp_log)')?.n || null,   // erster Eintrag der Historie
    version:    APP_VERSION,
  };

  // Alle Checkouts — auf diesem oder einem anderen PC, die ältesten zuerst.
  // Ein vergessener Checkout veraltet still, während im PLM weitergearbeitet wird.
  const checkouts = all(`SELECT c.host, c.folder, c.root_item_id AS item_id, MIN(c.created_at) AS since,
      i.item_number, i.name, i.item_type, i.project_id
    FROM checkouts c JOIN items i ON i.id=c.root_item_id
    GROUP BY c.host, c.folder ORDER BY since`).map(c => ({ ...c, this_pc: _isThisPc(c.host) }));

  const openEcrs = all(`SELECT e.id, e.number, e.title, e.status,
      (SELECT COUNT(*) FROM ecr_items WHERE ecr_id=e.id) AS item_count
    FROM ecrs e WHERE e.status IN ('OPEN','APPROVED','IN_WORK') ORDER BY e.id DESC`);

  // Rückmeldungen sieht nur, wer sie bearbeitet
  const openFeedback = isAdminReq(req) ? all(`SELECT id, kind, text, user_name, created_at FROM feedback
    WHERE status='OPEN' ORDER BY id DESC`) : [];
  // Erledigte zählen nur, damit die Liste auch ohne offene erreichbar bleibt
  const doneFeedback = isAdminReq(req) ? n("SELECT COUNT(*) n FROM feedback WHERE status='DONE'") : 0;

  res.json({ openDeliveries, openOrders, openQuotes, inReview, openDesign, lowStock, openEcrs, openFeedback, doneFeedback, payments: openPayments(), checkouts,
    revenueMonth: revenue(true), revenueTotal: revenue(false), revenueMonths: revenueMonths(), stats });
});

// ==============================================================
// STATS / SEARCH
// ==============================================================
router.get('/api/stats', (req, res) => {
  const recentItems = all('SELECT i.*,p.name as project_name FROM items i JOIN projects p ON i.project_id=p.id ORDER BY i.id DESC LIMIT 8');
  recentItems.forEach(i => { i.latest_revision = getLatestRevision(i.id); });
  res.json({
    projects:   count('SELECT COUNT(*) as c FROM projects'),
    items:      count('SELECT COUNT(*) as c FROM items'),
    assemblies: count("SELECT COUNT(*) as c FROM items WHERE item_type='asm'"),
    parts:      count("SELECT COUNT(*) as c FROM items WHERE item_type='prt'"),
    datasets:   count('SELECT COUNT(*) as c FROM datasets'),
    customers:  count('SELECT COUNT(*) as c FROM customers'),
    orders:     count('SELECT COUNT(*) as c FROM orders'),
    deliveries: count('SELECT COUNT(*) as c FROM deliveries'),
    inventory:     count('SELECT COUNT(*) as c FROM inventory_items'),
    raw_materials: count('SELECT COUNT(*) as c FROM raw_materials'),
    standard_parts:count('SELECT COUNT(*) as c FROM standard_parts'),
    open_pos:      count("SELECT COUNT(*) as c FROM purchase_orders WHERE status IN ('DRAFT','ORDERED')"),
    ecr_open:      count("SELECT COUNT(*) as c FROM ecrs WHERE status IN ('OPEN','APPROVED','IN_WORK')"),
    by_status:     all(`SELECT r.status, COUNT(*) as count FROM revisions r JOIN items i ON r.item_id=i.id WHERE r.id=(SELECT MAX(r2.id) FROM revisions r2 WHERE r2.item_id=r.item_id) GROUP BY r.status ORDER BY r.status`),
    recent_items:  recentItems,
    recent_projects: all('SELECT * FROM projects ORDER BY updated_at DESC LIMIT 5'),
  });
});

router.get('/api/storage', (req, res) => {
  let dbSize = 0, filesSize = 0;
  try { dbSize = fs.statSync(konfig.DB_PATH).size; } catch {}
  function dirSize(dir) {
    let total = 0;
    try {
      for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, f.name);
        if (f.isDirectory()) total += dirSize(p);
        else try { total += fs.statSync(p).size; } catch {}
      }
    } catch {}
    return total;
  }
  filesSize = dirSize(konfig.FILES_DIR);
  const trashSize = dirSize(konfig.TRASH_DIR);
  res.json({ db_bytes: dbSize, files_bytes: filesSize, trash_bytes: trashSize, total_bytes: dbSize + filesSize + trashSize });
});
