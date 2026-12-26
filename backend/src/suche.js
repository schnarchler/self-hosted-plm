// Suche.

const express = require('express');
const router = express.Router();

module.exports = { router };

const { get, all, count } = require('./datenbank');
const { getLatestRevision } = require('./revisionsstand');
const { findByPrintCode } = require('./kurzcode');
const { thumbIdSql } = require('./vorschau');

// Mehrere Wörter müssen alle vorkommen, egal in welchem Feld: „Halter PETG"
// findet ein Item mit „Halter" im Namen und „PETG" in der Beschreibung.
// class= filtert Items exakt nach Klassifizierung (__none__ = ohne) und lässt
// die übrigen Bereiche weg, weil nur Items eine Klassifizierung haben.
// class_counts zählt die Item-Treffer je Klassifizierung für die Wortsuche
// ohne Klassenfilter — daraus zeigen die Chips ihre Zahlen.
// Angebote sind Aufträge in der Phase QUOTE und erscheinen unter orders.
function searchTokens(q) {
  return String(q || '').trim().split(/\s+/).filter(Boolean).slice(0, 8);
}
// SQLite-LIKE ignoriert Gross-/Kleinschreibung nur bei ASCII: „öse" fände
// „Öse M5" nicht. Wörter mit Umlaut werden darum zusätzlich in Klein- und
// Grossschreibung der Umlaute gesucht.
function tokenVariants(t) {
  if (!/[äöüÄÖÜ]/.test(t)) return [t];
  const lower = t.replace(/[ÄÖÜ]/g, c => c.toLowerCase());
  const upper = t.replace(/[äöü]/g, c => c.toUpperCase());
  return [...new Set([t, lower, upper])];
}
function likeAll(tokens, columns) {
  if (!tokens.length) return { sql: '1=1', params: [] };
  const params = [];
  const sql = tokens.map(t => {
    const parts = [];
    for (const c of columns) {
      for (const v of tokenVariants(t)) { parts.push(`COALESCE(${c},'') LIKE ?`); params.push('%' + v + '%'); }
    }
    return '(' + parts.join(' OR ') + ')';
  }).join(' AND ');
  return { sql, params };
}
// Relevanz: exakte oder beginnende Nummer zuerst, dann Name, dann der Rest
function itemScore(i, tokens, raw) {
  const q = String(raw || '').trim().toLowerCase();
  const num = (i.item_number || '').toLowerCase(), name = (i.name || '').toLowerCase();
  let score = 0;
  if (q) {
    if (num === q) score += 100; else if (num.startsWith(q)) score += 60;
    if (name === q) score += 50; else if (name.startsWith(q)) score += 30;
  }
  for (const t of tokens.map(x => x.toLowerCase())) {
    if (num.includes(t)) score += 12;
    if (name.includes(t)) score += 10;
    if ((i.classification || '').toLowerCase() === t) score += 8;
    if ((i.description || '').toLowerCase().includes(t)) score += 3;
    if ((i.notes || '').toLowerCase().includes(t)) score += 2;
  }
  return score;
}

router.get('/api/search', (req, res) => {
  const tokens = searchTokens(req.query.q);
  const cls = String(req.query.class || '').trim();
  const empty = { items: [], items_total: 0, projects: [], datasets: [], orders: [], customers: [], deliveries: [], rawMaterials: [] };

  const wi = likeAll(tokens, ['i.item_number', 'i.short_code', 'i.name', 'i.description', 'i.classification', 'i.notes', 'i.attributes']);
  const class_counts = all(`SELECT TRIM(COALESCE(i.classification,'')) as name, COUNT(*) as count
    FROM items i WHERE ${wi.sql} GROUP BY LOWER(TRIM(COALESCE(i.classification,'')))`, wi.params);
  if (!tokens.length && !cls) return res.json({ ...empty, class_counts, class: '' });

  let clsSql = '', clsParams = [];
  if (cls === '__none__') clsSql = " AND (i.classification IS NULL OR TRIM(i.classification)='')";
  else if (cls) { clsSql = ' AND LOWER(TRIM(i.classification))=LOWER(?)'; clsParams = [cls]; }

  const keep = cls ? 300 : 40;
  const items = all(`SELECT i.*, p.name as project_name, p.number as project_number, p.color as project_color,
    ${thumbIdSql('i.id')} AS thumb_id
    FROM items i JOIN projects p ON i.project_id=p.id
    WHERE ${wi.sql}${clsSql} ORDER BY i.id DESC LIMIT 500`, [...wi.params, ...clsParams]);
  items.forEach(i => { i.score = itemScore(i, tokens, req.query.q); });
  items.sort((a, b) => b.score - a.score || a.item_number.localeCompare(b.item_number));
  const items_total = count(`SELECT COUNT(*) as c FROM items i WHERE ${wi.sql}${clsSql}`, [...wi.params, ...clsParams]);
  const shown = items.slice(0, keep);
  shown.forEach(i => { i.latest_revision = getLatestRevision(i.id); });

  if (cls) return res.json({ ...empty, items: shown, items_total, class_counts, class: cls });

  const wp = likeAll(tokens, ['p.number', 'p.name', 'p.description', 'p.customer', 'c.name']);
  const projects = all(`SELECT p.*, COALESCE(c.name, NULLIF(p.customer,'')) AS customer_name
    FROM projects p LEFT JOIN customers c ON c.id=p.customer_id WHERE ${wp.sql} LIMIT 10`, wp.params);

  const wd = likeAll(tokens, ['d.original_name', 'd.notes']);
  const datasets = all(`SELECT d.id, d.original_name, d.ds_type, d.file_size,
    r.rev, i.item_number, i.id as item_id, i.project_id,
    p.number as project_number, p.name as project_name
    FROM datasets d JOIN revisions r ON d.revision_id=r.id JOIN items i ON r.item_id=i.id JOIN projects p ON i.project_id=p.id
    WHERE ${wd.sql} ORDER BY d.id DESC LIMIT 20`, wd.params);

  // Kurzcode oder Etiketten-QR: direkter Treffer auf Teil und Revision
  const code_match = findByPrintCode(req.query.q);

  // Aufträge und Produktionsaufträge auch über ihre Positionen: Teilenummer,
  // Kurzcode, Teilename oder Positionstext. Bei einem Kurzcode-Treffer
  // kommen alle dazu, die dieses Teil enthalten. „hits" nennt die Positionen.
  const posCols = p => [`${p}.description`, 'pi.item_number', 'pi.short_code', 'pi.name'];
  const codeItem = code_match?.item?.id ?? null;
  const withPositions = (head, posTable, fk, headCols, select, from) => {
    const w = likeAll(tokens, [...headCols, ...posCols('x')]);
    const rows = all(`SELECT DISTINCT ${select} FROM ${from}
      LEFT JOIN ${posTable} x ON x.${fk}=${head}.id LEFT JOIN items pi ON pi.id=x.item_id
      WHERE (${w.sql})${codeItem ? ` OR x.item_id=${Number(codeItem)}` : ''}
      ORDER BY ${head}.id DESC LIMIT 15`, w.params);
    const low = tokens.map(t => t.toLowerCase());
    for (const r of rows) {
      r.hits = all(`SELECT x.description, x.quantity, x.unit, x.item_id, pi.item_number, pi.short_code, pi.name
        FROM ${posTable} x LEFT JOIN items pi ON pi.id=x.item_id WHERE x.${fk}=?`, [r.id])
        .filter(x => x.item_id === codeItem || (low.length && low.every(t =>
          [x.description, x.item_number, x.short_code, x.name].some(v => String(v || '').toLowerCase().includes(t)))))
        .map(x => ({ item_number: x.item_number, label: x.name || x.description, quantity: x.quantity, unit: x.unit }));
    }
    // Wer das gesuchte Teil enthält, steht vorne
    return rows.sort((a, b) => (b.hits.length > 0) - (a.hits.length > 0));
  };

  const orders = withPositions('o', 'order_items', 'order_id', ['o.number', 'o.title', 'c.name', 'o.customer_name_free'],
    `o.id, o.number, o.title, o.status, o.order_date, o.delivery_date, o.valid_until,
     COALESCE(c.name, o.customer_name_free) as customer_name`,
    'orders o LEFT JOIN customers c ON o.customer_id=c.id');

  const wc = likeAll(tokens, ['number', 'name', 'email', 'city']);
  const customers = all(`SELECT id, number, name, email, city, phone FROM customers
    WHERE ${wc.sql} ORDER BY id DESC LIMIT 10`, wc.params);

  const deliveries = withPositions('d', 'delivery_items', 'delivery_id', ['d.number', 'd.title', 'c.name', 'd.customer_name_free'],
    `d.id, d.number, d.title, d.status, d.delivery_date, d.order_id,
     COALESCE(c.name, d.customer_name_free) as customer_name`,
    'deliveries d LEFT JOIN customers c ON d.customer_id=c.id');

  // Rohmaterial: sucht auch in Lot- und Artikelnummern
  const wr = likeAll(tokens, ['rm.name', 'rm.material_type', 'rm.color', 'rm.brand', 'rmm.article_number', 'rmm.lot_number']);
  const rawMaterials = all(`
    SELECT DISTINCT rm.id, rm.name, rm.material_type, rm.color, rm.brand, rm.stock_qty, rm.unit,
      rmm.article_number, rmm.lot_number
    FROM raw_materials rm
    LEFT JOIN raw_material_movements rmm ON rmm.raw_material_id=rm.id AND rmm.article_number IS NOT NULL
    WHERE ${wr.sql}
    ORDER BY rm.name LIMIT 15`, wr.params);

  res.json({ code_match, items: shown, items_total, projects, datasets, orders, customers, deliveries, rawMaterials, class_counts, class: '' });
});

// ── BEFEHLSZEILE: Beleg über seine Nummer finden ──────────────
// „AU 15“ im Suchfeld fragt hier nach dem Auftrag 15. Die Nummer darf so
// kurz sein, wie man sie tippt: „AUF-2026-015“, „2026-15“ oder „15“.
// Zuerst zählt die genaue Nummer (Gross-/Kleinschreibung egal). Sonst müssen
// die letzten Zahlengruppen stimmen (führende Nullen egal), und Buchstaben im
// Suchwort müssen vorne in der Nummer stehen. Passen mehrere — „15“ aus
// verschiedenen Jahren —, gilt der neuste Beleg.
function matchNumber(rows, q) {
  const s = String(q || '').trim().toUpperCase();
  if (!s) return null;
  const exact = rows.find(r => String(r.number || '').toUpperCase() === s);
  if (exact) return exact;
  const groups = x => (String(x).match(/\d+/g) || []).map(Number);
  const want = groups(s);
  if (!want.length) return null;
  const letters = s.replace(/[^A-ZÄÖÜ]/g, '');
  const hits = rows.filter(r => {
    const n = String(r.number || '').toUpperCase();
    const have = groups(n);
    if (have.length < want.length) return false;
    if (!want.every((v, i) => have[have.length - want.length + i] === v)) return false;
    return !letters || n.replace(/[^A-ZÄÖÜ]/g, '').startsWith(letters);
  });
  return hits.sort((a, b) => b.id - a.id)[0] || null;
}

const LOOKUP_TABLES = {
  project: 'projects', customer: 'customers', order: 'orders', delivery: 'deliveries',
  po: 'purchase_orders', supplier: 'suppliers', ecr: 'ecrs',
};

// Antwortet immer mit { match }: null heisst „nicht gefunden“, die Oberfläche
// sucht dann normal weiter. Teile: Kurzcode (auch mit Revision, „K7M-2“) oder
// die volle Teilenummer — eine verkürzte Nummer wäre über Projekte hinweg
// mehrdeutig.
router.get('/api/lookup', (req, res) => {
  const type = String(req.query.type || '');
  const q = String(req.query.q || '').trim();
  if (!q || q.length > 80) return res.json({ match: null });
  if (type === 'item') {
    const m = findByPrintCode(q);
    if (m) return res.json({ match: { id: m.item.id, number: m.item.item_number, project_id: m.item.project_id, revision_id: m.revision?.id ?? null } });
    const it = get('SELECT id, item_number, project_id FROM items WHERE LOWER(item_number)=LOWER(?)', [q]);
    return res.json({ match: it ? { id: it.id, number: it.item_number, project_id: it.project_id, revision_id: null } : null });
  }
  const table = LOOKUP_TABLES[type];
  if (!table) return res.json({ match: null });
  const m = matchNumber(all(`SELECT id, number FROM ${table} WHERE number IS NOT NULL`), q);
  res.json({ match: m ? { id: m.id, number: m.number } : null });
});
