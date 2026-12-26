// Nummern: Projekte, Teile, Kunden, Aufträge, Produktionsaufträge,
// Lieferanten, Bestellungen und Revisionen.

module.exports = {
  nextRev, nextCounter, padN, nextProjectNumber, nextCustomerNumber, nextOrderNumber,
  nextDeliveryNumber, nextSupplierNumber, nextPoNumber, itemSep, segAsm, segPrt, segDoc,
  firstRevLabel, nextItemSeq, nextPrtNumber, nextItemNumber,
};

const datenbank = require('./datenbank');
const { saveDb, get, all, getSetting } = require('./datenbank');

function nextRev(current) { return nextRevLabel(current); }

function nextCounter(key) {
  datenbank.db.run('UPDATE counters SET value=value+1 WHERE key=?', [key]);
  saveDb();
  const row = get('SELECT value FROM counters WHERE key=?', [key]);
  if (!row) throw new Error('Counter not found: ' + key);
  return row.value;
}

function padN(n, key, def) { return String(n).padStart(parseInt(getSetting(key, String(def)))||def, '0'); }
function nextProjectNumber() { return padN(nextCounter('project'), 'pad_project', 3); }

function nextCustomerNumber() {
  const pre = getSetting('prefix_customer','KD');
  return pre + '-' + padN(nextCounter('customer'), 'pad_customer', 3);
}
function nextOrderNumber() {
  const pre = getSetting('prefix_order','AUF');
  const yr = getSetting('num_yearly','1') !== '0' ? new Date().getFullYear()+'-' : '';
  return pre + '-' + yr + padN(nextCounter('order'), 'pad_order', 3);
}
function nextDeliveryNumber() {
  const pre = getSetting('prefix_delivery','LS');
  const yr = getSetting('num_yearly','1') !== '0' ? new Date().getFullYear()+'-' : '';
  return pre + '-' + yr + padN(nextCounter('delivery'), 'pad_delivery', 3);
}
function nextSupplierNumber() { return getSetting('prefix_supplier', 'LF') + '-' + String(nextCounter('supplier')).padStart(4, '0'); }
function nextPoNumber() {
  const pre = getSetting('prefix_po','EK');
  const yr = getSetting('num_yearly','1') !== '0' ? new Date().getFullYear()+'-' : '';
  return pre + '-' + yr + padN(nextCounter('purchase_order'), 'pad_po', 3);
}

function itemSep()          { return getSetting('num_sep','-'); }
function segAsm()           { return getSetting('seg_asm','asm'); }
function segPrt()           { return getSetting('seg_prt','prt'); }
function segDoc()           { return getSetting('seg_doc','doc'); }
function itemPad(type)      {
  if (type==='asm') return parseInt(getSetting('pad_asm','3'))||3;
  if (type==='doc') return parseInt(getSetting('pad_doc','3'))||3;
  return parseInt(getSetting('pad_prt','3'))||3;
}
function nextRevLabel(current) {
  const fmt = getSetting('rev_format','num');
  if (fmt === 'letter') {
    if (!current) return 'A';
    const code = current.charCodeAt(0);
    return code >= 65 && code < 90 ? String.fromCharCode(code+1) : current; // A-Y → next letter
  }
  const n = parseInt(current);
  return String(isNaN(n) ? 1 : n + 1);
}
function firstRevLabel() {
  return getSetting('rev_format','num') === 'letter' ? 'A' : '1';
}

function nextItemSeq(projectId, type) {
  const seg = type === 'asm' ? segAsm() : type === 'doc' ? segDoc() : segPrt();
  const sep = itemSep(); const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const rows = all('SELECT item_number FROM items WHERE project_id=? AND item_type=?', [projectId, type]);
  const re = new RegExp(esc(sep) + esc(seg) + esc(sep) + '(\\d+)$');
  const nums = rows.map(r => { const m = r.item_number.match(re); return m ? parseInt(m[1]) : 0; });
  return String((nums.length ? Math.max(...nums) : 0) + 1).padStart(itemPad(type), '0');
}
function nextPrtNumber(projectId, asmNum) {
  const sep = itemSep(); const sa = segAsm(); const sp = segPrt();
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  let rows;
  if (asmNum) {
    rows = all("SELECT item_number FROM items WHERE project_id=? AND item_type='prt' AND item_number LIKE ?", [projectId, `%${sep}${sa}${sep}${asmNum}${sep}${sp}${sep}%`]);
  } else {
    rows = all("SELECT item_number FROM items WHERE project_id=? AND item_type='prt' AND item_number NOT LIKE ?", [projectId, `%${sep}${sa}${sep}%${sep}${sp}${sep}%`]);
  }
  const re = new RegExp(esc(sep) + esc(sp) + esc(sep) + '(\\d+)$');
  const nums = rows.map(r => { const m = r.item_number.match(re); return m ? parseInt(m[1]) : 0; });
  return String((nums.length ? Math.max(...nums) : 0) + 1).padStart(itemPad('prt'), '0');
}
// Nächste Teilenummer im Projekt: Baugruppe und Dokument fortlaufend, ein Teil
// unter einer Baugruppe in deren Nummernkreis (z.B. P001-asm-002-prt-001), sonst frei.
// Für Anlegen, Kopieren, Verschieben und den Checkout-Import.
function nextItemNumber(project, type, parentId) {
  const sep = itemSep(), pre = project.number + sep;
  if (type === 'asm') return pre + segAsm() + sep + nextItemSeq(project.id, 'asm');
  if (type === 'doc') return pre + segDoc() + sep + nextItemSeq(project.id, 'doc');
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const parent = parentId ? get('SELECT item_number FROM items WHERE id=?', [parentId]) : null;
  const asmNum = parent?.item_number.match(new RegExp(esc(sep) + esc(segAsm()) + esc(sep) + '(\\d+)'))?.[1] || null;
  return pre + (asmNum ? segAsm() + sep + asmNum + sep : '') + segPrt() + sep + nextPrtNumber(project.id, asmNum);
}
