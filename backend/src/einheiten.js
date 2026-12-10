// Einheiten, Lagerkategorien und Normen vereinheitlichen; Texte für Belege
// auf Deutsch und Englisch.

module.exports = {
  normUnit,
  get normInvCategory() { return normInvCategory; },
  get normStandard() { return normStandard; },
  get unitLabel() { return unitLabel; },
  get docText() { return docText; },
  get docUnit() { return docUnit; },
};

const { get } = require('./datenbank');

// Einheiten stehen sprachneutral in der Datenbank: pcs, set, flat. Die Anzeige
// übersetzt sie (Frontend: _unit). Physikalische Einheiten (g, kg, m, h …) und
// eigener Freitext („Rolle“) bleiben, wie sie eingegeben wurden.
const UNIT_ALIASES = {
  pcs: ['pcs', 'pc', 'piece', 'pieces', 'stk', 'stk.', 'stck', 'stück', 'st.'],
  set: ['set', 'sets', 'satz'],
  flat: ['flat', 'flat rate', 'pauschal', 'pauschale'],
};
function normUnit(u) {
  const s = String(u ?? '').trim();
  if (!s) return 'pcs';
  const l = s.toLowerCase();
  return Object.keys(UNIT_ALIASES).find(code => UNIT_ALIASES[code].includes(l)) || s;
}
// Lagerkategorien und Normen ebenso als Code. Alte deutsche Werte und die
// englischen Bezeichnungen werden umgesetzt; eigene Werte bleiben.
const INV_CATEGORY_ALIASES = {
  '3d_print': ['3d druck', '3d-druck', '3d printing'], filament: ['filament'], hardware: ['hardware'],
  electronics: ['elektronik', 'electronics'], components: ['komponenten', 'components'],
  std_parts: ['normteile', 'normteil', 'standard parts', 'standard part'], tools: ['werkzeug', 'tools'],
  consumables: ['verbrauchsmaterial', 'consumables'], other: ['sonstiges', 'sonstige', 'other'],
};
function _byAlias(aliases, v, empty) {
  const s = String(v ?? '').trim();
  if (!s) return empty;
  const l = s.toLowerCase();
  return Object.keys(aliases).find(code => code === l || aliases[code].includes(l)) || s;
}
const normInvCategory = c => _byAlias(INV_CATEGORY_ALIASES, c, 'other');
const normStandard = s => _byAlias({ other: ['sonstiges', 'sonstige', 'other'] }, s, '');

// Für Texte, die der Server selbst schreibt (Historie)
const UNIT_LABEL_DE = { pcs: 'Stk', set: 'Set', flat: 'Pauschal' };
const unitLabel = u => UNIT_LABEL_DE[u] || u || '';

// Belege (Thermodrucker) in der Sprache der Belege: Einstellungen → Firma
// (doc_lang). Ohne Einstellung Deutsch. Ohne Umlaute — der Drucker kann sie nicht.
const DOC_TEXT_EN = {
  Profil: 'Profile', Drucker: 'Printer', Filament: 'Filament', Material: 'Material', 'Schicht mm': 'Layer mm',
  Perimeter: 'Perimeters', Infill: 'Infill', Muster: 'Pattern', Support: 'Support', 'Duese °C': 'Nozzle °C',
  'Bett °C': 'Bed °C', 'Luefter %': 'Fan %', Druckzeit: 'Print time', 'Duese mm': 'Nozzle mm', Ja: 'Yes', Nein: 'No',
  DRUCKPARAMETER: 'PRINT PARAMETERS',
  Rohmaterial: 'Raw material', Auftrag: 'Order', Zwischentotal: 'Subtotal', Rabatt: 'Discount', 'MwSt.': 'VAT', Arbeitszeit: 'Labour',
};
const UNIT_LABEL_EN = { pcs: 'pcs', set: 'Set', flat: 'Flat rate' };
const docLang = () => get("SELECT value FROM settings WHERE key='doc_lang'")?.value === 'en' ? 'en' : 'de';
const docText = s => (docLang() === 'en' && DOC_TEXT_EN[s]) || s;
const docUnit = u => docLang() === 'en' ? (UNIT_LABEL_EN[u] || u || '') : unitLabel(u);
