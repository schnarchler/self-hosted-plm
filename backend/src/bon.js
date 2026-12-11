// Bons und Etiketten auf dem Thermodrucker (print_receipt.py).

const express = require('express');
const path = require('path');
const { execFile } = require('child_process');
const router = express.Router();

module.exports = { router };

const { BACKEND_DIR } = require('./konfig');
const { get, all, getSetting } = require('./datenbank');
const { docText, docUnit } = require('./einheiten');
const { printCode } = require('./kurzcode');
const { orderInvoiceAmounts } = require('./auftraege');
const { attachDeliveredRevision } = require('./produktion');

// Versuche py (Windows Launcher), dann python, dann python3
const PYTHON_CMD = process.platform === 'win32' ? 'py' : 'python3';

// Beleg an print_receipt.py. preview: nur als Text zurück, nichts gedruckt
// (zum Prüfen ohne Drucker, auch in den Tests).
function runReceipt(res, mode, printData, preview) {
  const args = [path.join(BACKEND_DIR, 'print_receipt.py'), '--mode', mode, '--data', JSON.stringify(printData)];
  if (preview) args.push('--preview');
  execFile(PYTHON_CMD, args, { timeout: 20000, encoding: 'utf8', windowsHide: true }, (error, stdout, stderr) => {
    if (error) {
      const detail = [stderr, stdout, error.message].filter(Boolean).join(' | ').trim();
      console.error('Pipsta error:', detail);
      return res.status(500).json({ error: detail || 'Unbekannter Fehler' });
    }
    if (preview) return res.json({ ok: true, preview: stdout.replace(/\n$/, '') });
    console.log('Pipsta:', stdout.trim());
    res.json({ ok: true });
  });
}
// Bons im Produktionsauftrag mit Preisen (Quittung) oder ohne (Laufzettel) —
// Einstellungen → Bon & Etiketten
const productionPrices = () => getSetting('receipt_production_prices', '1') !== '0';
// Preis einer Produktionsposition auf dem Bon, sonst der des Items — null: ohne Preise
const productionPrice = item => productionPrices() ? item.unit_price ?? item.default_price ?? null : null;
// Name auf dem Bon ohne die Nummer davor — die steht schon in eigener Zeile.
// Eine Auftragsposition heisst beim Auswählen eines Items „004-prt-002 – Name“.
function receiptName(name, number) {
  const n = String(name || '');
  if (!number || !n.startsWith(number)) return n;
  return n.slice(number.length).replace(/^[\s–—:·-]+/, '') || n;
}
const receiptLabels = () => ({ subtotal: docText('Zwischentotal'), discount: docText('Rabatt'), vat: docText('MwSt.'), total: 'Total' });
const RECEIPT_KEYS = "('company_name','receipt_footer','receipt_line_width','receipt_show_datetime','receipt_show_customer','receipt_show_item_number','receipt_show_notes')";
// Kopf, Fusszeile, Zeilenbreite und was auf jedem Bon steht — Einstellungen → Bon & Etiketten
function receiptSettings() {
  const s = Object.fromEntries(all(`SELECT key,value FROM settings WHERE key IN ${RECEIPT_KEYS}`).map(r => [r.key, r.value]));
  return {
    header:           s.company_name || 'PLM & ERP',
    footer:           s.receipt_footer || '',
    line_width:       parseInt(s.receipt_line_width) || 32,
    show_datetime:    s.receipt_show_datetime !== '0',
    show_customer:    s.receipt_show_customer !== '0',
    show_item_number: s.receipt_show_item_number !== '0',
    show_notes:       s.receipt_show_notes !== '0',
  };
}
// Druckparameter einer Produktionsposition: zuerst das Rohmaterial mit Lot-Nr.
// (Rückverfolgung des Teils), dann die wichtigsten Werte aus den 3MF-Einstellungen
function receiptParams(item) {
  const params = {};
  if (item.rm_name) params[docText('Rohmaterial')] = item.rm_name;
  if (item.rm_name && item.lot_number) params['Lot'] = item.lot_number;
  if (!item.print_settings_json) return params;
  try {
    const s = JSON.parse(item.print_settings_json);
    const g1 = k => s[k] ? String(s[k]).split(';')[0].trim() : null;
    const add = (label, k) => {
      const v = g1(k);
      if (v !== null && v !== '') params[docText(label)] = v;
    };
    add('Profil',      'print_settings_id');
    add('Drucker',     'printer_settings_id');
    add('Filament',    'filament_settings_id');
    add('Material',    'filament_type');
    add('Schicht mm',  'layer_height');
    add('Perimeter',   'perimeters');
    add('Infill',      'fill_density');
    add('Muster',      'fill_pattern');
    const sup = g1('support_material');
    if (sup !== null) params[docText('Support')] = sup === '1' ? docText('Ja') : docText('Nein');
    add('Duese °C',    'temperature');
    add('Bett °C',     'bed_temperature');
    add('Luefter %',   'max_fan_speed');
    add('Druckzeit',   'estimated_printing_time_normal_mode');
    add('Duese mm',    'nozzle_diameter');
  } catch {}
  return params;
}

router.post('/api/print-receipt', (req, res) => {
  const { delivery_item_id, mode } = req.body;
  if (!delivery_item_id) return res.status(400).json({ error: 'Position fehlt' });
  const short = mode === 'short';

  const item = get(`SELECT di.*, i.item_number, i.item_type, i.name as item_name, i.default_price, i.short_code,
    d.status as delivery_status, d.discount_pct as delivery_discount_pct, COALESCE(c.name, d.customer_name_free) as customer_name,
    (SELECT name FROM raw_materials WHERE id=di.raw_material_id) as rm_name
    FROM delivery_items di
    LEFT JOIN items i ON di.item_id=i.id
    LEFT JOIN deliveries d ON di.delivery_id=d.id
    LEFT JOIN customers c ON d.customer_id=c.id
    WHERE di.id=?`, [delivery_item_id]);
  if (!item) return res.status(404).json({ error: 'Item nicht gefunden' });
  attachDeliveredRevision(item, item.delivery_status === 'DELIVERED');
  const rev = item.effective_rev?.rev;

  // Rabatte aus dem Auftrag stehen unter dem Preis: Position, dann ganzer Auftrag
  const price = productionPrice(item);
  const printData = {
    ...receiptSettings(),
    name:            receiptName(item.item_name || item.description, item.item_number),
    item_discount_pct:  price != null ? item.discount_pct || 0 : 0,
    order_discount_pct: price != null ? item.delivery_discount_pct || 0 : 0,
    labels:          receiptLabels(),
    number:          item.item_number || '',   // Revision steht im Kurzcode (K7M-2)
    code:            printCode(item.short_code, rev),
    desc:            item.item_name ? '' : (item.description || ''),
    qty:             item.quantity,
    unit:            docUnit(item.unit),
    params_title:    docText('DRUCKPARAMETER'),
    price:           price,
    customer:        item.customer_name || '',
    notes:           item.notes || '',
    params:          short ? {} : receiptParams(item),
  };
  runReceipt(res, 'single', printData, !!req.body.preview);
});

// Rohmaterial-Etikett — identischer Mechanismus wie /api/print-receipt
router.post('/api/print-label', (req, res) => {
  const d      = req.body;
  const artNr  = (d.article_number || '').trim();
  const lot    = (d.lot_number || '').trim();
  const w      = parseInt(d.line_width) || 32;

  const rcptSettings = Object.fromEntries(
    all("SELECT key,value FROM settings WHERE key IN ('company_name','receipt_line_width','label_show_qr')")
    .map(r => [r.key, r.value])
  );

  // Gleiche Struktur wie build_receipt — nur Text, keine Sonderzeichen
  const printData = {
    header:           artNr || 'Rohmaterial',
    name:             d.name || '',
    number:           artNr,
    desc:             lot ? `LOT: ${lot}` : '',
    qty:              null,
    unit:             '',
    price:            null,
    customer:         '',
    notes:            '',
    footer:           '',
    params:           {},
    line_width:       parseInt(rcptSettings.receipt_line_width) || w,
    show_datetime:    false,
    show_customer:    false,
    show_item_number: !!artNr,
    show_notes:       false,
    show_qr:          rcptSettings.label_show_qr !== '0',
  };

  const scriptPath = path.join(BACKEND_DIR, 'print_receipt.py');
  execFile(PYTHON_CMD, [scriptPath, '--mode', 'label', '--data', JSON.stringify(printData)],
    { timeout: 20000, encoding: 'utf8', windowsHide: true },
    (error, stdout, stderr) => {
      if (error) {
        const detail = [stderr, stdout, error.message].filter(Boolean).join(' | ').trim();
        console.error('Pipsta label error:', detail);
        return res.status(500).json({ error: detail || 'Unbekannter Fehler' });
      }
      console.log('Pipsta label:', stdout.trim());
      res.json({ ok: true });
    }
  );
});

router.post('/api/print-receipt-delivery', (req, res) => {
  const { delivery_id, mode } = req.body;
  if (!delivery_id) return res.status(400).json({ error: 'Produktionsauftrag fehlt' });
  const short = mode === 'short';

  const delivery = get(`SELECT d.*, COALESCE(c.name, d.customer_name_free) as customer_name
    FROM deliveries d LEFT JOIN customers c ON d.customer_id=c.id WHERE d.id=?`, [delivery_id]);
  if (!delivery) return res.status(404).json({ error: 'Produktionsauftrag nicht gefunden' });

  const rows = all(`SELECT di.*, i.item_number, i.item_type, i.name as item_name, i.default_price, i.short_code,
    (SELECT name FROM raw_materials WHERE id=di.raw_material_id) as rm_name
    FROM delivery_items di LEFT JOIN items i ON di.item_id=i.id
    WHERE di.delivery_id=? ORDER BY di.position, di.id`, [delivery_id]);

  // Wie der Bon im Auftrag: Positionsrabatt unter der Zeile, der Rabatt des
  // ganzen Auftrags unten nach dem Zwischentotal
  let subtotal = null;
  const items = rows.map(item => {
    const unitPrice = productionPrice(item);
    const gross = unitPrice != null ? unitPrice * item.quantity : null;
    const discount = gross != null ? gross * (item.discount_pct || 0) / 100 : 0;
    if (gross != null) subtotal = (subtotal || 0) + gross - discount;
    attachDeliveredRevision(item, delivery.status === 'DELIVERED');
    const rev = item.effective_rev?.rev;
    return {
      name:   receiptName(item.item_name || item.description, item.item_number),
      number: item.item_number || '',   // Revision steht im Kurzcode
      code:   printCode(item.short_code, rev),
      qty:    item.quantity,
      unit:   docUnit(item.unit),
      price:  gross,
      discount_pct: gross != null ? item.discount_pct || 0 : 0,
      discount,
      notes:  item.notes || '',
      params: short ? {} : receiptParams(item),
    };
  });
  const orderPct = subtotal != null ? delivery.discount_pct || 0 : 0;
  const discountAmount = subtotal != null ? subtotal * orderPct / 100 : 0;
  const total = subtotal != null ? subtotal - discountAmount : null;

  const printData = {
    ...receiptSettings(),
    customer:         delivery.customer_name || '',
    items, total, subtotal, discount_pct: orderPct, discount_amount: discountAmount,
    labels:           receiptLabels(),
  };
  runReceipt(res, 'multi', printData, !!req.body.preview);
});

// Quittung zu einem Auftrag: alle Positionen mit Preis und Rabatt, Summen wie
// auf der Rechnung — Positionsrabatt, Auftragsrabatt, Arbeitszeit, MwSt.
function orderReceiptData(orderId) {
  const a = orderInvoiceAmounts(orderId);
  if (!a) return null;
  const { o, work, workTotal, workDiscount, workTax } = a;
  return {
    ...receiptSettings(),
    customer: o.customer_name || '',
    doc: `${docText('Auftrag')} ${o.number}`,
    items: o.positions.map(p => {
      const gross = (p.quantity || 0) * (p.unit_price || 0);
      return { name: receiptName(p.description, p.item_number), number: p.item_number || '', notes: p.notes || '', qty: p.quantity, unit: docUnit(p.unit),
        price: p.unit_price || 0, gross, discount_pct: p.discount_pct || 0, discount: gross * (p.discount_pct || 0) / 100 };
    }),
    work,
    // Zwischentotal und Rabatt samt Arbeitszeit — der Auftragsrabatt gilt für alles
    subtotal: o.subtotal + workTotal, discount_pct: o.discount_pct || 0, discount_amount: o.discount_amount + workDiscount,
    tax_rate: o.tax_rate || 0, tax_amount: o.include_tax ? o.tax_amount + workTax : null,
    total: a.total,
    labels: receiptLabels(),
  };
}
router.post('/api/print-receipt-order', (req, res) => {
  const data = orderReceiptData(req.body.order_id);
  if (!data) return res.status(404).json({ error: 'Auftrag nicht gefunden' });
  if (!data.items.length && !data.work.length) return res.status(400).json({ error: 'Keine Positionen' });
  runReceipt(res, 'order', data, !!req.body.preview);
});
