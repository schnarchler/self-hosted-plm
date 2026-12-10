// Kurzcodes zum Aufdrucken auf 3D-Druckteile (K7M-3) und das Teil zu einem
// Code finden (Suche).

const crypto = require('crypto');

module.exports = {
  assignShortCode, findByPrintCode,
  get printCode() { return printCode; },
};

const datenbank = require('./datenbank');
const { saveDb, get } = require('./datenbank');
const { getLatestRevision } = require('./revisionsstand');

// Kurzer Code zum Aufdrucken auf 3D-Druckteile: "K7M" steht für das Teil,
// auf dem Teil steht "K7M-3" für Revision 3. Ohne Zeichen, die klein
// gedruckt leicht verwechselt werden (0 O Q 1 I L 2 Z 5 S 8 B G V).
// Zufällig statt fortlaufend: ein Tippfehler trifft so meist keinen
// gültigen Code statt eines anderen Teils.
const SHORT_CODE_ALPHABET = '34679ACDEFHJKMNPRTUWXY';
function newShortCode() {
  // 3 Zeichen reichen für rund 10'000 Teile; wird es eng, kommt eines dazu
  for (let len = 3; len <= 6; len++) {
    for (let i = 0; i < 50; i++) {
      let code = '';
      for (let k = 0; k < len; k++) code += SHORT_CODE_ALPHABET[crypto.randomInt(SHORT_CODE_ALPHABET.length)];
      if (!get('SELECT 1 as y FROM short_codes WHERE code=?', [code])) return code;
    }
  }
  throw new Error('Kein freier Kurzcode gefunden');
}
function assignShortCode(itemId) {
  const it = get('SELECT short_code, phantom FROM items WHERE id=?', [itemId]);
  if (!it || it.phantom) return null;   // virtuelle Baugruppe: nichts zum Aufdrucken
  if (it.short_code) return it.short_code;
  const code = newShortCode();
  datenbank.db.run('INSERT INTO short_codes (code,item_id) VALUES (?,?)', [code, itemId]);
  datenbank.db.run('UPDATE items SET short_code=? WHERE id=?', [code, itemId]);
  saveDb();
  return code;
}
// Text, der auf das Teil gedruckt wird: Kurzcode und Revision
const printCode = (shortCode, rev) => shortCode ? shortCode + (rev ? '-' + rev : '') : '';

// Findet ein Teil über das, was auf dem Teil oder dem Etikett steht:
// "K7M-3", "k7m 3", "K7M rev3", nur "K7M" — oder die volle Nummer mit
// Revision aus dem QR-Code des Etiketts ("P1042-prt-0012 rev3").
function findByPrintCode(q) {
  const s = String(q || '').trim();
  if (!s || s.length > 80) return null;
  let item = null, rev = null;
  const byCode = s.match(/^([A-Za-z0-9]{3,6})(?:(?:\s*[-./]\s*|\s+)(?:rev\s*)?([A-Za-z0-9]{1,3}))?$/i);
  if (byCode) {
    item = get('SELECT * FROM items WHERE short_code=?', [byCode[1].toUpperCase()]);
    rev = byCode[2] || null;
  }
  if (!item) {
    const byNumber = s.match(/^(\S+?)[\s_-]*rev\s*([A-Za-z0-9]{1,3})$/i);
    if (byNumber) {
      item = get('SELECT * FROM items WHERE LOWER(item_number)=LOWER(?)', [byNumber[1]]);
      rev = byNumber[2];
    }
  }
  if (!item) return null;
  const project = get('SELECT number, name FROM projects WHERE id=?', [item.project_id]) || {};
  const revision = rev
    ? get('SELECT id, rev, status FROM revisions WHERE item_id=? AND UPPER(rev)=UPPER(?)', [item.id, rev]) || null
    : null;
  return {
    item: { id: item.id, project_id: item.project_id, item_number: item.item_number, name: item.name,
      item_type: item.item_type, short_code: item.short_code,
      project_number: project.number, project_name: project.name },
    revision, rev_requested: rev, latest_revision: getLatestRevision(item.id) || null,
  };
}
