// Tests für die Frontend-Bausteine, die reine Funktionen sind: QR-Encoder,
// URL-Absicherung, Datenblatt-Rendering, Mindmap-Layout und die
// Workflow-Umschaltung. Sie brauchen keinen Server und keinen Browser —
// die Dateien werden geladen und die Funktionen direkt aufgerufen.
//
// Ausführen:  npm test   (im backend/-Ordner)

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const FE = path.join(__dirname, '..', '..', 'frontend', 'public');
const read = f => fs.readFileSync(path.join(FE, f), 'utf8');

// Einen Ausschnitt einer Datei auswerten und benannte Werte zurückgeben.
function evalPart(file, from, to, exportExpr) {
  const src = read(file);
  const a = src.indexOf(from);
  assert.ok(a >= 0, `${from} nicht in ${file} gefunden`);
  const b = to ? src.indexOf(to) : src.length;
  assert.ok(b > a, `${to} nicht nach ${from} in ${file}`);
  return (0, eval)(src.slice(a, b) + '; ' + exportExpr);
}

// Helfer, die die Renderfunktionen aus dem globalen Scope erwarten.
function installGlobals() {
  global.esc = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  global.fmtN = (v, d = 2) => (parseFloat(v) || 0).toFixed(d);
  global.fmtCHF = v => 'CHF ' + global.fmtN(v);
  global.fmtDate = d => (d ? '01.01.2026, 00:00' : '—');
  global.fmtD = d => d || '—';
  global.fmtDocD = global.fmtD;
  global.fmtSize = b => (!b ? '—' : b < 1024 ? b + 'B' : (b / 1024).toFixed(1) + 'KB');
  global._classChip = c => `<span class="chip">${global.esc(c)}</span>`;
  global.fileLabel = (n, t) => t;
  global.dtClass = (n, t) => 'dt-' + t;
  global.itemIsEditable = i => !(i.revisions || []).some(r => ['REL', 'OBS', 'ECO'].includes(r.status));
  global.state = { checkouts: [], item: null, settings: {} };
  global._previewV = 0;   // Version der Vorschau-Adressen (08-ui-api.js), steigt nach dem Einchecken
  global._classFields = {};   // Eigenschaften je Klassifizierung, pro Test gesetzt
  global.classFieldsOf = name => global._classFields[name] || [];
  global.TextEncoder = require('node:util').TextEncoder;
  // Übersetzung: ohne Browser immer Deutsch, _t() gibt den Schlüssel zurück
  Object.assign(global, (0, eval)(read('js/00-i18n.js') + '; ({ _t, _d, _k, _unit, _dunit, _docLocale, _docLang, LANG, LOCALE, LANGS })'));
}
installGlobals();
global.API = '';
// Aktionen der Historie werden bei der Anzeige übersetzt (03-dashboard.js)
global._histAction = evalPart('js/03-dashboard.js', 'const _HISTORY_ACTIONS', 'let _changelogRows', '_histAction');
evalPart('js/08-ui-api.js', 'function helpTip(', 'function setLeftHeader(', 'globalThis.helpTip = helpTip');
// Rechte und Kacheln — die Freigabe-Knöpfe fragen canRelease()
const WHO = evalPart('js/16-benutzer.js', 'const ROLE_LABEL', 'async function _saveUser(',
  '({ _whoTiles, _usersPanel, currentRole, canRelease, isAdmin })');

// ── QR-Encoder ────────────────────────────────────────────────
const QR = (0, eval)(read('js/14-qr.js')
  + '; ({ _qrEcc, _qrFormatBits, _qrVersionBits, _QR_VERSIONS, _QR_ALIGN, qrMatrix, qrSvg })');
global.qrSvg = QR.qrSvg;

test('QR: Reed-Solomon stimmt mit dem Referenzvektor aus ISO/IEC 18004', () => {
  const data = [16, 32, 12, 86, 97, 128, 236, 17, 236, 17, 236, 17, 236, 17, 236, 17];
  assert.deepStrictEqual(QR._qrEcc(data, 10), [165, 36, 212, 193, 237, 54, 199, 135, 44, 85]);
});

test('QR: Versionstabelle ist in sich schlüssig', () => {
  for (const [v, spec] of Object.entries(QR._QR_VERSIONS)) {
    const blocks = spec.blocks.reduce((s, [n]) => s + n, 0);
    const data = spec.blocks.reduce((s, [n, k]) => s + n * k, 0);
    assert.strictEqual(data + blocks * spec.ecPerBlock, spec.total, `Version ${v}`);
  }
});

test('QR: Formatbits entsprechen der Normtabelle (Level M)', () => {
  const ref = [0x5412, 0x5125, 0x5E7C, 0x5B4B, 0x45F9, 0x40CE, 0x4F97, 0x4AA0];
  for (let mask = 0; mask < 8; mask++) assert.strictEqual(QR._qrFormatBits(mask), ref[mask], `Maske ${mask}`);
});

test('QR: Versionsbits ab V7 entsprechen der Norm', () => {
  for (const [v, exp] of Object.entries({ 7: 0x07C94, 8: 0x085BC, 9: 0x09A99, 10: 0x0A4D3 })) {
    assert.strictEqual(QR._qrVersionBits(Number(v)), exp, `V${v}`);
  }
});

test('QR: Matrix hat Suchmuster, Taktmuster und Dunkelmodul', () => {
  const m = QR.qrMatrix('P1042-asm-001-prt-0012');
  const n = m.length;
  assert.ok([21, 25, 29, 33, 37, 41, 45, 49, 53, 57].includes(n), 'Größe 17+4v');
  for (const [br, bc] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) {
      const want = (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4)) ? 1 : 0;
      assert.strictEqual(m[br + r][bc + c], want, `Suchmuster ${br},${bc} bei ${r},${c}`);
    }
  }
  for (let i = 8; i < n - 8; i++) {
    assert.strictEqual(m[6][i], i % 2 === 0 ? 1 : 0, 'waagerechtes Taktmuster');
    assert.strictEqual(m[i][6], i % 2 === 0 ? 1 : 0, 'senkrechtes Taktmuster');
  }
  assert.strictEqual(m[n - 8][8], 1, 'Dunkelmodul');
});

test('QR: beide Formatkopien tragen denselben Wert', () => {
  const m = QR.qrMatrix('002-prt-001');
  const n = m.length;
  const P1 = [[8,0],[8,1],[8,2],[8,3],[8,4],[8,5],[8,7],[8,8],[7,8],[5,8],[4,8],[3,8],[2,8],[1,8],[0,8]];
  const P2 = [];
  for (let k = 0; k < 7; k++) P2.push([n - 1 - k, 8]);
  for (let k = 0; k < 8; k++) P2.push([8, n - 8 + k]);
  const readAt = POS => POS.reduce((fb, [r, c], i) => fb | (m[r][c] << (14 - i)), 0);
  assert.strictEqual(readAt(P1), readAt(P2));
});

test('QR: zu langer Text wird abgewiesen, SVG bleibt dann leer', () => {
  assert.throws(() => QR.qrMatrix('x'.repeat(500)));
  assert.strictEqual(QR.qrSvg('x'.repeat(500)), '');
  assert.match(QR.qrSvg('P1042-asm-001', 120), /^<svg[\s\S]*<path[\s\S]*<\/svg>$/);
});

// ── URL-Absicherung ───────────────────────────────────────────
const safeLinkHost = evalPart('js/01-core.js', 'function safeLinkHost', 'function fmtN', 'safeLinkHost');
global.safeLinkHost = safeLinkHost;

test('Quellen-Links: nur http und https werden verlinkt', () => {
  assert.strictEqual(safeLinkHost('https://www.igus.ch/p/1'), 'igus.ch');
  assert.strictEqual(safeLinkHost('http://intranet/teil?id=5'), 'intranet');
  for (const bad of ['javascript:alert(1)', 'JavaScript:alert(1)', '  javascript:alert(1)',
                     'data:text/html,<script>x</script>', 'vbscript:msgbox(1)', 'file:///etc/passwd',
                     'kein-link', '', null, undefined]) {
    assert.strictEqual(safeLinkHost(bad), null, `blockiert: ${bad}`);
  }
});

// ── Datenblatt ────────────────────────────────────────────────
evalPart('js/02-plm-browse.js', '// ── DATENBLATT-TAB', 'async function openLinkVariantModal(',
  'globalThis.renderItemSheet = renderItemSheet, globalThis._revBadge = _revBadge');
// Stückliste: dieselbe Liste wie im Tab Revisionen, im Datenblatt nur zum Lesen
global._unit ??= u => !u || u === 'pcs' ? 'Stk' : u;
global._thumbAttr ??= id => id ? ` data-thumb="${id}"` : '';
evalPart('js/02-plm-browse.js', '// Revisionsanzeige einer Stuecklistenposition', 'async function saveBomQty(',
  'globalThis.renderBomList = renderBomList');

function demoItem(extra = {}) {
  return Object.assign({
    id: 7, item_type: 'prt', item_number: 'P1042-asm-001-prt-0012', name: 'Klemmbacke links',
    description: 'Erste Zeile\nZweite Zeile', source_url: 'https://www.igus.ch/p/1',
    classification: 'Bauteil', default_price: 59.48, weight_g: 184, effective_weight_g: 184,
    created_at: '2026-10-09T14:22:00Z', project: { number: 'P1042', name: 'Spannvorrichtung' },
    variants: [], inventory: [], changelog: [],
    revisions: [{ id: 31, rev: '2', status: 'DFT', description: 'Passung korrigiert', datasets: [] }],
  }, extra);
}

test('Datenblatt: zeigt Beschreibung, Quelle und Kennzahlen', () => {
  const item = demoItem();
  global.state.item = item;
  const h = renderItemSheet(item, 31);
  assert.match(h, /Zweite Zeile/);
  assert.match(h, /\bpre-wrap\b/, 'Zeilenumbrüche bleiben erhalten');
  assert.match(h, /href="https:\/\/www\.igus\.ch\/p\/1"/);
  assert.match(h, /CHF 59\.48/);
  assert.match(h, /184\.0 g/);
  assert.ok(!h.includes('undefined') && !h.includes('NaN'));
});

test('Datenblatt: gefährliche Quelle wird nicht verlinkt', () => {
  const item = demoItem({ source_url: 'javascript:alert(1)', description: '<img src=x onerror=alert(1)>' });
  global.state.item = item;
  const h = renderItemSheet(item, 31);
  assert.ok(!h.includes('href="javascript:'), 'kein ausführbarer Link');
  assert.match(h, /kein Web-Link/);
  assert.ok(!h.includes('<img src=x'), 'Beschreibung wird escaped');
});

test('Datenblatt: QR-Code klein im Kopf, ein Klick zeigt ihn gross', () => {
  const item = demoItem();
  global.state.item = item;
  const h = renderItemSheet(item, 31);
  assert.match(h, /onclick="showItemQr\(\)" title="QR-Code vergrössern"[^>]*cursor:zoom-in[^>]*><svg[^>]*width="64"/);
  assert.ok(!h.includes('width="104"'), 'nicht mehr gross im Kopf');
  let modal = '';
  global._showDynModal = html => { modal = html; };
  try { showItemQr(); } finally { delete global._showDynModal; }
  assert.match(modal, /<svg[^>]*width="240"/, 'gross zum Scannen');
  assert.ok(modal.includes('>P1042-asm-001-prt-0012<'), 'Teilenummer darunter');
});

test('Datenblatt: leeres Teil zeigt Hinweise statt leerer Felder', () => {
  const item = { id: 1, item_type: 'asm', item_number: 'X', name: 'Y', revisions: [] };
  global.state.item = item;
  const h = renderItemSheet(item, null);
  for (const hint of ['Keine Beschreibung hinterlegt', 'Keine Quelle hinterlegt', 'Noch keine Dateien']) {
    assert.match(h, new RegExp(hint));
  }
  assert.match(_revBadge(undefined), /keine Revision/, 'neben dem Namen über den Tabs');
  assert.ok(!h.includes('undefined') && !h.includes('NaN'));
});

test('Datenblatt: Kurzcode rechts mit QR, Revision mit Status neben dem Namen, kein Abschnitt „Aktive Revision“', () => {
  const item = demoItem({ short_code: 'MM3' });
  global.state.item = item;
  const h = renderItemSheet(item, 31);
  assert.match(h, /<aside class="sheet-side">\s*<div class="code-card">[\s\S]*?MM3-2<\/span>/);
  assert.match(_revBadge(item.revisions.find(r => r.id === 31)), /<span class="status st-DFT"[^>]*>rev2 · Entwurf<\/span>/);
  assert.ok(!h.includes('Aktive Revision') && !h.includes('Passung korrigiert'), 'Revisionstext steht im Tab Revisionen');
});

test('Datenblatt: freigegebene Teile sind nicht bearbeitbar', () => {
  const item = demoItem({ revisions: [{ id: 31, rev: '2', status: 'REL', datasets: [] }] });
  global.state.item = item;
  assert.ok(!renderItemSheet(item, 31).includes('✏ Bearbeiten'));
});

test('Datenblatt: ohne Quelle — bei freigegebenen Teilen ausgeblendet, sonst „Jetzt ergänzen“', () => {
  const dft = demoItem({ source_url: null });
  global.state.item = dft;
  assert.match(renderItemSheet(dft, 31), />Quelle<\/div>\s*<div[^>]*>Keine Quelle hinterlegt\. <span[^>]*>Jetzt ergänzen/);
  const rel = demoItem({ source_url: null, revisions: [{ id: 31, rev: '2', status: 'REL', datasets: [] }] });
  global.state.item = rel;
  assert.ok(!renderItemSheet(rel, 31).includes('>Quelle<'), 'kein leerer Abschnitt');
  const relSrc = demoItem({ revisions: [{ id: 31, rev: '2', status: 'REL', datasets: [] }] });
  global.state.item = relSrc;
  assert.match(renderItemSheet(relSrc, 31), /href="https:\/\/www\.igus\.ch\/p\/1"/, 'vorhandene Quelle bleibt');
});

test('Hinweise: Banner nur mit Hinweisen, Text escaped, Link solange keiner da ist', () => {
  const { _itemHintsBanner } = evalPart('js/02-plm-browse.js', 'function _itemHintsBanner(',
    'function itemIsEditable(', '({ _itemHintsBanner })');
  assert.strictEqual(_itemHintsBanner(demoItem()), '');
  const b = _itemHintsBanner(demoItem({ hint_production: 'PETG <only>', hint_customer: 'Max. 60 °C' }));
  assert.match(b, /class="important-note"/);
  // Alle Arten gleich: Bezeichnung + Ort in derselben Auszeichnung
  assert.match(b, /<div class="important-note-title">Fertigungshinweis <span class="important-note-sub">· intern, im Produktionsauftrag<\/span><\/div>\s*<div class="important-note-text">PETG &lt;only&gt;/);
  assert.match(b, /<div class="important-note-title">Kundenhinweis <span class="important-note-sub">· im Produktionsauftrag und auf dem Lieferschein<\/span><\/div>/);
  assert.ok(!b.includes('Konstruktionshinweis'), 'leere Arten fallen weg');
  assert.match(b, /onclick="openItemHintsModal\(7\)"/);
  // „Hinweis hinzufügen“ steht im Menü ⋯ im Kopf, nicht mehr im Datenblatt
  const item = demoItem();
  global.state.item = item;
  assert.ok(!renderItemSheet(item, 31).includes('Hinweis hinzufügen'));
});

test('Hinweise: alle Arten stehen rot auf dem Datenblatt-PDF', () => {
  global.state.settings = {};
  assert.ok(!pdfOf(demoItem(), 31).includes('class="warn"'));
  const h = pdfOf(demoItem({ hint_design: 'Nicht tragend', hint_customer: 'Schutzbrille <tragen>' }), 31);
  assert.match(h, /<div class="warn"><b>⚠ Konstruktionshinweis<\/b><br>Nicht tragend<\/div><div class="warn"><b>⚠ Kundenhinweis<\/b><br>Schutzbrille &lt;tragen&gt;<\/div>/);
});

test('Datenblatt: Kurzcode kompakt, die Anleitung steht nur im ?', () => {
  const item = demoItem({ short_code: 'K7M' });
  global.state.item = item;
  const h = renderItemSheet(item, 31);
  assert.match(h, /class="print-code-val">K7M-2</);
  assert.match(h, /class="help-q"[^>]*>\?<span class="help-pop" role="tooltip">Im Slicer mit dem Textwerkzeug/);
  assert.ok(!h.includes('print-code-hint'), 'kein sichtbarer Absatz mehr');
});

test('Datenblatt: 3D-Vorschau und Slicer nur, wenn die Revision ein Modell hat', () => {
  const plain = demoItem();
  global.state.item = plain;
  const none = renderItemSheet(plain, 31);
  assert.ok(!none.includes('3D-Vorschau') && !none.includes('Slicer öffnen'));

  const stl = { id: 5, ds_type: 'STL', original_name: 'P1042_rev2.stl' };
  const item = demoItem({ revisions: [{ id: 31, rev: '2', status: 'DFT', datasets: [stl] }] });
  global.state.item = item;
  const h = renderItemSheet(item, 31);
  assert.match(h, /3D-Vorschau/);
  assert.match(h, /id="stl-c-sheet31" data-stl-url="\/api\/datasets\/5\/download"/);
  assert.match(h, /Slicer öffnen/);
});

test('Datenblatt: Slicer-Knopf ist ausgegraut, solange keiner nutzbar ist', () => {
  const stl = { id: 5, ds_type: 'STL', original_name: 'P1042_rev2.stl' };
  const tmf = { id: 6, ds_type: 'CAD', original_name: 'P1042_rev2.3mf' };
  const item = demoItem({ revisions: [{ id: 31, rev: '2', status: 'DFT', datasets: [stl, tmf] }] });
  global.state.item = item;
  const prusa = found => ({ id: 'prusa', name: 'PrusaSlicer', found });
  const cases = [
    [{ local: true, active: '', slicers: [prusa(false)] }, /Kein Slicer installiert/],
    [{ local: true, active: 'prusa', slicers: [prusa(false)] }, /PrusaSlicer ist nicht installiert/],
    [{ local: false, active: 'prusa', slicers: [prusa(true)] }, /Nur auf dem PC möglich/],
  ];
  try {
    for (const [st, why] of cases) {
      global.state.slicer = st;
      const h = renderItemSheet(item, 31);
      assert.match(h, new RegExp(`<span title="${why.source}[^"]*" class="inline-flex"><button class="btn btn-ghost btn-sm" disabled>🖨 Im Slicer öffnen`));
      assert.ok(!h.includes('openInSlicer('));
    }
    global.state.slicer = { local: true, active: 'prusa', slicers: [prusa(true)] };
    const h = renderItemSheet(item, 31);
    assert.match(h, /onclick="openInSlicer\(6\)"[^>]*>🖨 In PrusaSlicer öffnen/, 'das 3MF-Projekt vor dem STL');
    assert.match(h, /data-stl-url="\/api\/datasets\/5\/download"/, 'Vorschau bleibt beim STL');
  } finally { global.state.slicer = null; }
});

// ── 3D-Vorschau: isometrische Startansicht ────────────────────
const STLV = evalPart('js/02-plm-browse.js', '// Isometrische Ansicht wie im CAD', 'function initSTLViewer(', '({ STL_ISO, _stlRotation })');
const applyRot = (m, [x, y, z]) => [0, 1, 2].map(i => m[i] * x + m[4 + i] * y + m[8 + i] * z);

test('3D-Vorschau: startet isometrisch, Z zeigt nach oben', () => {
  const m = STLV._stlRotation(STLV.STL_ISO.elev, STLV.STL_ISO.azim);
  const s = 1 / Math.sqrt(3);
  const blick = applyRot(m, [s, -s, s]);
  assert.ok(Math.abs(blick[0]) < 1e-6 && Math.abs(blick[1]) < 1e-6 && Math.abs(blick[2] - 1) < 1e-6, 'Blick von vorne rechts oben (1,-1,1)');
  const oben = applyRot(m, [0, 0, 1]);
  assert.ok(Math.abs(oben[0]) < 1e-6 && oben[1] > 0.8, 'Z zeigt auf dem Bildschirm nach oben');
  // Sichtbar sind genau Oberseite, Vorderseite und rechte Seite
  for (const [n, sichtbar] of [[[0, 0, 1], true], [[0, -1, 0], true], [[1, 0, 0], true],
                               [[0, 0, -1], false], [[0, 1, 0], false], [[-1, 0, 0], false]]) {
    assert.strictEqual(applyRot(m, n)[2] > 0, sichtbar, `Fläche ${n}`);
  }
});

test('3D-Vorschau: Drehen um die Hochachse lässt Z oben', () => {
  for (const azim of [0, 1, 2.5, -3]) {
    const oben = applyRot(STLV._stlRotation(STLV.STL_ISO.elev, azim), [0, 0, 1]);
    assert.ok(Math.abs(oben[0]) < 1e-6 && oben[1] > 0.8, `gedreht um ${azim}`);
  }
});

// ── Stücklistenposition: Revisionsanzeige ─────────────────────
const _bomRevBadge = evalPart('js/02-plm-browse.js', 'function _bomRevBadge(', 'function renderBomList(', '_bomRevBadge');

test('Stückliste: automatische Position zeigt kein Schloss', () => {
  const b = { id: 1, child_item_id: 9, child_active_rev: { id: 5, rev: '2', status: 'DFT' },
              child_effective_rev: { id: 5, rev: '2', status: 'DFT' }, child_pinned_rev: null, rev_outdated: false };
  const h = _bomRevBadge(b, false, 3, 4);
  assert.ok(!h.includes('🔒'));
  assert.match(h, /rev2/);
  assert.match(h, /openBomRevPicker\(/);
});

test('Stückliste: fixierte und veraltete Position wird markiert', () => {
  const b = { id: 1, child_item_id: 9, child_active_rev: { id: 6, rev: '2', status: 'DFT' },
              child_effective_rev: { id: 5, rev: '1', status: 'ECO' },
              child_pinned_rev: { id: 5, rev: '1', status: 'ECO' }, rev_outdated: true };
  const h = _bomRevBadge(b, false, 3, 4);
  assert.match(h, /🔒/);
  assert.match(h, /rev1/);
  assert.match(h, /↑rev2/, 'Hinweis auf die neuere Revision');
  assert.match(h, /c-amber/, 'veraltet: gelb');
  assert.ok(!_bomRevBadge(b, true, 3, 4).includes('openBomRevPicker('), 'gesperrt nicht klickbar');
});

// ── Zeiterfassung: Von / Bis / Dauer in Stunden und Minuten ───
const TE = evalPart('js/11-time-checkout.js', 'function _teMinutes(', 'function openTimeModal(',
  '({ _teMinutes, _teHM, _teParseDuration, _teTimeFields, _teFromRange, _teClearRange, _teTimeValues, _teRangeLine })');

test('Zeiterfassung: Dauer aus Von–Bis in Minuten, auch über Mitternacht', () => {
  assert.strictEqual(TE._teMinutes('08:00', '11:30'), 210);
  assert.strictEqual(TE._teMinutes('08:00', '08:10'), 10, 'minutengenau, nicht gerundet');
  assert.strictEqual(TE._teMinutes('22:00', '01:30'), 210, 'über Mitternacht');
  assert.strictEqual(TE._teMinutes('08:00', ''), null, 'erst wenn beide Zeiten stehen');
  assert.deepStrictEqual([TE._teHM(210), TE._teHM(10), TE._teHM(60)], ['3:30', '0:10', '1:00']);
});

test('Zeiterfassung: Dauer eintippen als 1:30, 1h30, 90 min oder 1.5', () => {
  for (const [ein, min] of [['1:30', 90], ['0:05', 5], ['1h30', 90], ['1 h 30 min', 90], ['90 min', 90], ['45m', 45],
                            ['1.5', 90], ['1,25', 75], ['2h', 120], ['2', 120]]) {
    assert.strictEqual(TE._teParseDuration(ein), min, ein);
  }
  for (const falsch of ['', '1:75', 'abc', '1:30:00']) assert.strictEqual(TE._teParseDuration(falsch), null, falsch);
});

test('Zeiterfassung: entweder Dauer oder Von–Bis', () => {
  const f = { 'te-start': { value: '' }, 'te-end': { value: '' }, 'te-hours': { value: '' } };
  const prev = global.document;
  global.document = { getElementById: id => f[id] };
  try {
    f['te-start'].value = '08:00'; TE._teFromRange('te');
    assert.strictEqual(f['te-hours'].value, '', 'nur Von: Dauer bleibt leer');
    f['te-end'].value = '11:30'; TE._teFromRange('te');
    assert.strictEqual(f['te-hours'].value, '3:30');
    assert.deepStrictEqual(TE._teTimeValues('te'), { hours: 3.5, start_time: '08:00', end_time: '11:30' });
    f['te-hours'].value = '1:15'; TE._teClearRange('te');
    assert.deepStrictEqual(TE._teTimeValues('te'), { hours: 1.25, start_time: null, end_time: null }, 'Dauer getippt: Von/Bis weg');
    f['te-start'].value = '09:00';
    assert.deepStrictEqual(TE._teTimeValues('te'), { hours: 1.25, start_time: null, end_time: null }, 'Von allein zählt nicht');
    f['te-hours'].value = 'quatsch';
    assert.ok(Number.isNaN(TE._teTimeValues('te').hours), 'unlesbar: wird nicht gespeichert');
  } finally { global.document = prev; }
});

test('Zeiterfassung: Dialog zeigt Stunden:Minuten, Liste die Uhrzeiten', () => {
  const h = TE._teTimeFields('ite', { start_time: '08:00', end_time: '11:30', hours: 3.5 });
  assert.match(h, /id="ite-start" type="time"[^>]*value="08:00"/);
  assert.match(h, /id="ite-end" type="time"[^>]*value="11:30"/);
  assert.match(h, /id="ite-hours"[^>]*value="3:30"/);
  assert.match(TE._teTimeFields('te', { hours: 0.17 }), /value="0:10"/, 'alte Einträge mit 0.17 h');
  assert.ok(!TE._teTimeFields('te', {}).includes('undefined'), 'neuer Eintrag: leere Felder');
  assert.match(TE._teRangeLine({ start_time: '08:00', end_time: '11:30' }), />08:00–11:30</);
  assert.strictEqual(TE._teRangeLine({ hours: 2 }), '', 'nur Dauer: keine Zeile');
});

test('Zeiterfassung: Listen zeigen Stunden und Minuten statt 1.5 h', () => {
  assert.deepStrictEqual([_fmtDur(1.5), _fmtDur(0.25), _fmtDur(2), _fmtDur(0), _fmtDur(1.999)],
    ['1 h 30 min', '15 min', '2 h', '0 min', '2 h'], 'auf Minuten gerundet, nie „1 h 60 min“');
});

// ── Dashboard: Fristen ────────────────────────────────────────
const _dashDue = evalPart('js/03-dashboard.js', 'function _dashDue(', 'async function renderDashboard(', '_dashDue');

test('Dashboard: Fristen rot überfällig, gelb bald, sonst grau', () => {
  const tag = n => { const t = new Date(); t.setDate(t.getDate() + n); return t.toLocaleDateString('sv-SE'); };
  assert.match(_dashDue(tag(-2), 'delivery'), /var\(--red\)[^>]*>2 T\. überfällig/);
  assert.match(_dashDue(tag(0), 'delivery'), /var\(--amber\)[^>]*>heute fällig/);
  assert.match(_dashDue(tag(2), 'delivery'), /var\(--amber\)[^>]*>fällig in 2 T\./);
  assert.match(_dashDue(tag(10), 'order'), /var\(--t3\)[^>]*>fällig in 10 T\./);
  assert.match(_dashDue(tag(30), 'delivery'), new RegExp(`fällig ${tag(30)}`));
  assert.match(_dashDue(tag(-1), 'quote'), /var\(--red\)[^>]*>abgelaufen/);
  assert.match(_dashDue(tag(3), 'quote'), /läuft in 3 T\. ab/);
  assert.match(_dashDue(tag(40), 'quote'), /gültig bis /);
  assert.strictEqual(_dashDue(null, 'quote'), '', 'ohne Datum kein Hinweis');
});

const _dashStats = evalPart('js/03-dashboard.js', 'function _dashStats(', 'async function renderDashboard(', '_dashStats');

test('Dashboard: Kennzahlen zur Datenbank, Fehlendes als Strich', () => {
  const h = _dashStats({ projects: 12, assemblies: 4, parts: 1234, documents: 0, released: 7, revisions: 40, standard_parts: 3,
    customers: 9, orders: 21, delivered: 15, hours: 12.5, files: 88, files_bytes: 2048, db_bytes: 4096,
    last_backup: null, since: '2026-05-11', version: { version: '2.0.<b>', dirty: true } });
  for (const t of ['>Datenbank<', '>PLM<', '>ERP<', '>Daten<', '>Teile<', '1234<', '12 h 30 min', '88 · 2.0KB', '4.0KB', '2026-05-11'])
    assert.ok(h.includes(t), t);
  assert.match(h, /Letzte Sicherung<\/span><span[^>]*>—</, 'ohne Sicherung ein Strich');
  assert.match(h, /v2\.0\.&lt;b&gt; · geändert/, 'Version escaped');
  assert.strictEqual(_dashStats(undefined), '', 'ältere Antwort ohne Kennzahlen');
});

// ── Änderungsanträge und Rückverfolgung: Darstellung ──────────
global.stBadge = global.stBadge || ((t, s) => `<span class="status">${s}</span>`);
evalPart('js/17-aenderungen.js', 'const ECR_ST', '// ── Anlegen und bearbeiten', '0');
evalPart('js/18-rueckverfolgung.js', 'const INSPECTION_LABEL', 'async function loadDeliveryTrace(', '0');
evalPart('js/18-rueckverfolgung.js', 'function _rawMaterialTraceHtml(', 'async function loadRawMaterialTrace(', '0');

test('Änderungsantrag: Knöpfe je Status, Genehmigen nur mit Recht, Auswirkung sichtbar', () => {
  const e = { id: 4, number: 'ECR-2026-001', title: 'Wand', status: 'OPEN', reason: 'Bruch <innen>', description: '',
    created_by: 'Anna', created_at: '2026-10-20 10:00:00',
    items: [{ item_id: 7, item_number: 'P1-prt-001', name: 'Halter', item_type: 'prt', note: '2.4 mm',
      before: { rev: '1', status: 'REL' }, after: null,
      impact: { parents: [{ id: 9, item_number: 'P1-asm-001' }], orders: [{ id: 3, number: 'AUF-2026-001' }], production: [], stock: 12 } }] };
  const h = _ecrDetailHtml(e, true);
  assert.match(h, /_ecrDecide\(4,true\)/);
  for (const t of ['P1-asm-001', 'AUF-2026-001', 'Lagerbestand:</span> 12', 'Bruch &lt;innen&gt;']) assert.ok(h.includes(t), t);
  const ohne = _ecrDetailHtml(e, false);
  assert.ok(!ohne.includes('_ecrDecide('), 'ohne Recht nicht klickbar');
  assert.match(ohne, /Genehmigen und Ablehnen dürfen Superuser und Admins/);
  assert.match(_ecrDetailHtml({ ...e, status: 'APPROVED' }, true), /_ecrImplement\(4\)/);
  const inArbeit = { ...e, status: 'IN_WORK', items: [{ ...e.items[0], after: { rev: '2', status: 'DFT' } }] };
  assert.match(_ecrDetailHtml(inArbeit, true), /1 von 1 neuen Revisionen noch nicht freigegeben/);
  assert.match(_ecrDetailHtml(inArbeit, true), /rev1<\/span> → <span[^>]*>rev2/);
});

test('Rückverfolgung: Position mit Charge und Prüfung, rückwärts nach Charge gruppiert', () => {
  const t = { id: 5, material_consumed: true, unassigned_lots: [], positions: [
    { id: 11, description: 'Clip', item_id: 7, item_number: 'P1-prt-001', item_type: 'prt', quantity: 50, unit: 'Stk',
      revision: { rev: '2', status: 'REL', fixed: true }, lots: [{ material: 'PETG', lot_number: 'L-7', qty: 0.4, unit: 'kg' }],
      inspection: { result: 'NOK', note: 'Grat <innen>', by: 'Anna', at: '2026-10-20 10:00:00' } },
    { id: 12, description: 'Ohne', item_id: null, quantity: 1, unit: 'Stk', revision: null, lots: [], inspection: null }] };
  const h = _deliveryTraceHtml(t);
  for (const s of ['🔒 rev2', '>L-7</strong>', 'nicht in Ordnung', 'Grat &lt;innen&gt;', 'keine Charge erfasst', "_saveInspection(12,'OK',5)"])
    assert.ok(h.includes(s), s);
  const r = _rawMaterialTraceHtml([
    { lot_number: 'L-7', qty: 0.4, delivery_id: 5, delivery_number: 'LS-2026-001', customer_name: 'Muster AG', description: 'Clip',
      item_number: 'P1-prt-001', revision: { rev: '2' }, delivery_status: 'DELIVERED' },
    { lot_number: 'L-7', qty: 0.2, delivery_id: 6, delivery_number: 'LS-2026-002', customer_name: 'Beta GmbH', description: 'Clip',
      item_number: 'P1-prt-001', revision: { rev: '2' }, delivery_status: 'DRAFT' }]);
  assert.match(r, /2 Verwendungen · 2 Kunden/);
  assert.ok(r.includes('LS-2026-002') && r.includes('P1-prt-001 rev2'));
  assert.match(_rawMaterialTraceHtml([]), /noch nichts für einen Produktionsauftrag/);
});

// ── Mindmap-Layout ────────────────────────────────────────────
const MM = (0, eval)(read('js/15-mindmap.js') + '; ({ _MM, _mmLayout, _mmNodeSvg, _mmEdgeSvg, _mmNodeClick })');

function demoGraph() {
  return {
    root: 'i1',
    nodes: [
      { key: 'i1', kind: 'item', id: 1, level: 0, item_number: '001-asm-001', name: 'Baugruppe', item_type: 'asm', is_root: true, status: 'DFT', rev: '1' },
      { key: 'i2', kind: 'item', id: 2, level: 1, item_number: '001-prt-001', name: 'Teil A', item_type: 'prt', is_root: false, status: 'DFT', rev: '1' },
      { key: 'i3', kind: 'item', id: 3, level: 1, item_number: '001-prt-002', name: 'Teil B', item_type: 'prt', is_root: false, status: 'DFT', rev: '1' },
      { key: 's9@1', kind: 'std', id: 9, level: 1, item_number: 'DIN 912', name: 'Schraube', item_type: 'std', is_root: false },
    ],
    edges: [
      { from: 'i1', to: 'i2', quantity: 2, unit: 'Stk', pinned_rev: null },
      { from: 'i1', to: 'i3', quantity: 1, unit: 'Stk', pinned_rev: '1' },
      { from: 'i1', to: 's9@1', quantity: 8, unit: 'Stk', pinned_rev: null },
    ],
  };
}

test('Mindmap: jeder Knoten bekommt endliche Koordinaten ohne Überlappung', () => {
  const g = demoGraph();
  const L = MM._mmLayout(g);
  assert.ok(g.nodes.every(n => Number.isFinite(n._x) && Number.isFinite(n._y)));
  assert.ok(g.nodes.every(n => n._x === n.level * (MM._MM.NODE_W + MM._MM.GAP_X)), 'Ebene bestimmt x');
  const byLevel = {};
  g.nodes.forEach(n => (byLevel[n.level] = byLevel[n.level] || []).push(n._y));
  for (const ys of Object.values(byLevel)) {
    ys.sort((a, b) => a - b);
    for (let i = 1; i < ys.length; i++) assert.ok(ys[i] - ys[i - 1] >= MM._MM.NODE_H, 'keine Überlappung');
  }
  assert.ok(['x0', 'x1', 'y0', 'y1'].every(k => Number.isFinite(L.bounds[k])));
});

test('Mindmap: SVG nutzt CSS-Variablen nur in style-Attributen', () => {
  const g = demoGraph();
  const L = MM._mmLayout(g);
  const svg = g.nodes.map(n => MM._mmNodeSvg(n)).join('') + g.edges.map(e => MM._mmEdgeSvg(e, L)).join('');
  assert.ok(!/(fill|stroke|font-family)="var\(/.test(svg), 'var() gehört in style, nicht in Attribute');
  assert.match(svg, />NORM</, 'Normteil markiert');
  assert.match(svg, /8 Stk/, 'Mengen beschriftet');
  assert.match(svg, /<tspan[^>]*>rev1<\/tspan>/, 'fixierte Revision hervorgehoben');
  assert.ok(!/[\u{1F300}-\u{1FAFF}]/u.test(svg), 'kein Emoji im SVG');
  assert.ok(!svg.includes('undefined') && !svg.includes('NaN'));
});

test('Mindmap: Klick stellt auf das Teil um, Doppelklick öffnet es', async () => {
  const calls = [];
  global._mmRefocus = id => calls.push('umstellen ' + id);
  global._mmOpen = id => calls.push('öffnen ' + id);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  try {
    MM._mmNodeClick({ detail: 1 }, 7);
    assert.deepStrictEqual(calls, [], 'wartet erst, ob ein zweiter Klick folgt');
    await wait(350);
    assert.deepStrictEqual(calls, ['umstellen 7']);

    calls.length = 0;
    MM._mmNodeClick({ detail: 1 }, 8);
    MM._mmNodeClick({ detail: 2 }, 8);
    await wait(350);
    assert.deepStrictEqual(calls, ['öffnen 8'], 'Doppelklick öffnet, ohne vorher umzustellen');

    // Zweiter Klick erst nach dem Umstellen — unter der Maus liegt jetzt ein anderer Knoten
    calls.length = 0;
    MM._mmNodeClick({ detail: 1 }, 9);
    await wait(350);
    MM._mmNodeClick({ detail: 2 }, 42);
    assert.deepStrictEqual(calls, ['umstellen 9', 'öffnen 9'], 'gemeint ist das Teil vom ersten Klick');
  } finally {
    delete global._mmRefocus;
    delete global._mmOpen;
  }
});

// ── Hinweis „Geliefert“ an der Revision ──
test('Revision geliefert: Entwurf warnt „ohne Freigabe“, freigegeben nur die Lieferscheine', () => {
  const src = read('js/02-plm-browse.js');
  const seg = src.slice(src.indexOf('function renderRevDetail(rev, item) {') + 'function renderRevDetail(rev, item) {'.length,
                        src.indexOf('  // Im einfachen Workflow (Einstellungen'));
  const box = (status, delivered) => (0, eval)('(function(rev, item){' + seg + 'return deliveredBox;})')(
    { status, rev: '2', delivered }, { item_type: 'prt' });
  const ls = [{ id: 4, number: 'LS-2026-014', customer_name: 'Muster AG', delivery_date: '2026-12-27' }];
  for (const st of ['DFT', 'REV']) {
    const h = box(st, ls);
    assert.match(h, /Geliefert ohne Freigabe/, st);
    assert.match(h, /LS-2026-014/, `${st}: Lieferschein`);
    assert.match(h, /nicht festgehalten[^<]*Erst die Freigabe hält ihn fest/, `${st}: nicht gesperrt — das wird gesagt`);
    assert.ok(!/fixiert|neue Revision/.test(h), `${st}: keine Sperre durch die Lieferung`);
  }
  for (const st of ['REL', 'OBS', 'ECO']) {
    const h = box(st, ls);
    assert.match(h, />Geliefert</, st);
    assert.match(h, /LS-2026-014/, `${st}: Lieferschein bleibt`);
    assert.ok(!/ohne Freigabe|festgehalten/.test(h), `${st}: durch die Freigabe festgehalten, keine Erklärung`);
  }
  assert.strictEqual(box('REL', []), '', 'ohne Lieferung kein Hinweis');
});

// ── Workflow-Umschaltung ──────────────────────────────────────
test('Workflow: einfacher Modus bietet "Neue Revision", Prüfung nur mit Vier-Augen-Prinzip', t => {
  const src = read('js/02-plm-browse.js');
  const seg = src.slice(src.indexOf('  const simple = typeof simpleWorkflow'),
                        src.indexOf('  return `\n    <!-- Rev info -->'));
  const savedState = global.state;
  t.after(() => { global.state = savedState; });
  const buttonsFor = (mode, status, delivered = [], { fourEyes = false, submittedBy, me, admin = false } = {}) => {
    global.simpleWorkflow = () => mode === 'simple';
    global.isAdmin = () => admin;
    global.reviewRequired = () => mode !== 'simple' && fourEyes;
    global.canRelease = () => true;
    global.state = { ...savedState, session: { user: me ? { id: me } : null } };
    const rev = { status, id: 7, delivered, submitted_by: submittedBy ? { id: submittedBy, name: 'X' } : null };
    return (0, eval)('(function(rev, item){' + seg + 'return wfBtns;})')(rev, { id: 3, revisions: [rev] });
  };
  // Ohne Vier-Augen-Prinzip direkt freigeben, mit erst zur Prüfung
  assert.match(buttonsFor('full', 'DFT'), /openStatusModal\(7,'REL'\)/);
  assert.ok(!buttonsFor('full', 'DFT').includes("'REV'"));
  assert.match(buttonsFor('full', 'DFT', [], { fourEyes: true }), /openStatusModal\(7,'REV'\)/);
  assert.ok(!buttonsFor('full', 'DFT', [], { fourEyes: true }).includes("'REL'"));
  assert.match(buttonsFor('full', 'REV'), /Freigeben/);
  assert.match(buttonsFor('full', 'REV', [], { fourEyes: true, submittedBy: 2, me: 1 }), /openStatusModal\(7,'REL'\)/);
  assert.match(buttonsFor('full', 'REV', [], { fourEyes: true, submittedBy: 1, me: 1 }), /zweite Person[^]*disabled>✓ Freigeben/,
    'wer eingereicht hat, gibt nicht selbst frei');
  // Admins geben auch selbst frei — direkt oder nach eigenem Review
  const adminDft = buttonsFor('full', 'DFT', [], { fourEyes: true, admin: true });
  assert.ok(adminDft.includes("'REV'") && adminDft.includes("'REL'"));
  assert.match(buttonsFor('full', 'REV', [], { fourEyes: true, submittedBy: 1, me: 1, admin: true }), /openStatusModal\(7,'REL'\)/);
  assert.match(buttonsFor('simple', 'DFT'), /Neue Revision/);
  assert.match(buttonsFor('simple', 'DFT'), /createNextRevision\(3\)/);
  assert.ok(!buttonsFor('simple', 'DFT').includes('Prüfung'));
  assert.ok(!buttonsFor('full', 'DFT').includes('Neue Revision'), 'ohne Lieferung führt der Weg über die Freigabe');
  // Eine Lieferung sperrt den Entwurf nicht: weiter geht es wie ohne Lieferung — über die Freigabe
  assert.ok(!buttonsFor('full', 'DFT', [{ id: 1, number: 'LS-2026-0001' }]).includes('Neue Revision'),
    'gelieferter Entwurf bleibt änderbar, keine erzwungene neue Revision');
  assert.match(buttonsFor('full', 'DFT', [{ id: 1, number: 'LS-2026-0001' }]), /openStatusModal\(7,'REL'\)/);
  assert.strictEqual((buttonsFor('simple', 'DFT', [{ id: 1 }]).match(/Neue Revision/g) || []).length, 1, 'nicht doppelt');
  assert.match(buttonsFor('simple', 'REL'), /ECO starten/, 'freigegebene Stände behalten den ECO-Weg');
  for (const mode of ['full', 'simple']) {
    for (const st of ['DFT', 'REV', 'REL', 'ECO', 'OBS']) {
      assert.ok(!buttonsFor(mode, st).includes('undefined'), `${mode}/${st}`);
    }
  }
});

// ── Gelieferter Stand und Revisionsvergleich ──────────────────
evalPart('js/01-core.js', 'const PLM_ST_LABEL', '// Statusbadge',
  'globalThis.PLM_ST_LABEL = PLM_ST_LABEL; globalThis.HINT_KINDS = HINT_KINDS; globalThis.itemHints = itemHints; globalThis._hintHtml = _hintHtml; globalThis._dSt = _dSt');
evalPart('js/01-core.js', '// Druckparameter einer Revision', '// ── ITEM TYPE ICONS', 'globalThis.PRINT_PARAMS = PRINT_PARAMS');
evalPart('js/01-core.js', '// ── ITEM TYPE ICONS', 'function _classColor', '0');
evalPart('js/02-plm-browse.js', 'function _cleanDsName', 'function renderDatasets', '0');
const _deliveryRevBadge = evalPart('js/09-production.js', 'const REV_FIXED_LABEL',
  '// Gelieferte Struktur einer Baugruppe', '_deliveryRevBadge');
const _renderRevisionCompare = evalPart('js/10-documents.js', 'const COMPARE_META_LABEL',
  '// -- DOKUMENTVORLAGEN', '_renderRevisionCompare');

test('Produktion: Position zeigt automatische, feste und gelieferte Revision', () => {
  const auto = _deliveryRevBadge({ id: 1, item_id: 5, revision_id: null,
    effective_rev: { rev: '2', status: 'DFT' }, active_rev: { id: 9, rev: '2' } }, 4, false);
  assert.match(auto, /rev2/);
  assert.ok(!auto.includes('🔒'), 'automatisch ohne Schloss');
  assert.match(auto, /Folgt automatisch/);
  assert.match(auto, /openDeliveryRevPicker\(1,4\)/);

  const shipped = _deliveryRevBadge({ id: 2, item_id: 5, revision_id: 8, rev_fixed: 'delivery',
    effective_rev: { rev: '1', status: 'REL' }, active_rev: { id: 9, rev: '2' }, rev_outdated: true,
    structure: [{ item_id: 6 }, { item_id: 7 }] }, 4, true);
  assert.match(shipped, /🔒 rev1/);
  assert.match(shipped, /↑rev2/, 'neuere Revision wird angezeigt');
  assert.match(shipped, /Geliefert als rev1 \(beim Liefern fixiert\)/);
  assert.match(shipped, /2 Teile/, 'gelieferte Struktur der Baugruppe');

  assert.strictEqual(_deliveryRevBadge({ id: 3, item_id: null }, 4, false), '', 'ohne Item kein Kennzeichen');
  assert.match(_deliveryRevBadge({ id: 4, item_id: 5, revision_id: 8, rev_fixed: 'migration',
    effective_rev: { rev: '1', status: 'DFT' } }, 4, true), /ermittelt/);
});

test('Revisionsvergleich: Änderungen werden markiert, Gleiches lässt sich ausblenden', () => {
  const c = {
    item: { item_type: 'asm' },
    a: { rev: '1', status: 'REL', created_at: '2026-10-01', delivered: ['LS-2026-0001'] },
    b: { rev: '2', status: 'DFT', created_at: '2026-10-10', delivered: [] },
    meta: [{ field: 'status', a: 'REL', b: 'DFT', changed: true }],
    print_settings: [
      { field: 'layer_height', a: 0.2, b: '0.2', changed: false },
      { field: 'material', a: 'PLA', b: 'PETG', changed: true },
    ],
    bom: [
      { child_item_id: 3, item_number: 'X-prt-001', name: 'Halter', item_type: 'prt',
        a: { quantity: 2, unit: 'Stk' }, b: { quantity: 3, unit: 'Stk' }, change: 'changed', qty_changed: true },
      { child_item_id: 4, item_number: 'X-prt-002', name: 'Clip', item_type: 'prt',
        a: null, b: { quantity: 1, unit: 'Stk', pinned_rev: '3' }, change: 'added' },
    ],
    bom_std: [],
    datasets: [{ ds_type: 'CAD', name: 'x_rev2.stl', change: 'same', content: 'identical',
      a: { original_name: 'x_rev1.stl', file_size: 10, version: '1' }, b: { original_name: 'x_rev2.stl', file_size: 10, version: '1' } }],
    summary: { meta: 1, print_settings: 1, bom: 2, bom_std: 0, datasets: 0 },
  };
  const only = _renderRevisionCompare(c, true);
  assert.match(only, /4 Unterschiede von rev1 nach rev2/);
  assert.match(only, /Material/);
  assert.match(only, /PETG/);
  assert.ok(!only.includes('Schichthöhe'), 'unveränderte Parameter ausgeblendet');
  assert.match(only, />neu</);
  assert.match(only, />geändert</);
  assert.match(only, /Menge/, 'Art der Änderung steht dabei');
  assert.match(only, /🔒rev3/, 'fixierte Revision in der Stückliste');
  assert.match(only, /🚚/, 'gelieferte Revision gekennzeichnet');

  const full = _renderRevisionCompare(c, false);
  assert.match(full, /Schichthöhe/, 'Bezeichnung wie im Datenblatt');
  assert.match(full, /Inhalt gleich/);
  for (const h of [only, full]) assert.ok(!h.includes('undefined') && !h.includes('NaN'));
});

// Kunden und Lieferanten teilen sich die Darstellung (GESCHÄFTSPARTNER).
// Die Helfer sind im Browser globale Konstanten; hier aus dem Ausschnitt holen.
Object.assign(global, evalPart('js/01-core.js', 'const _pref =', 'function _setPref', '({ _pref })'));
const PARTNER = evalPart('js/05-erp-views.js', '// ── GESCHÄFTSPARTNER', '// Auftragsphasen',
  '({ _visiblePartners, _partnerCard, _partnerTable, _partner, _mailLink, _telLink, _webLink, _webHref, _pill })');
Object.assign(global, { _mailLink: PARTNER._mailLink, _telLink: PARTNER._telLink, _webLink: PARTNER._webLink, _pill: PARTNER._pill });
evalPart('js/13-normteile-einkauf.js', '// ── LIEFERANTEN', 'function _renderSupplierTab', '0');
const ids = kind => PARTNER._visiblePartners(kind).map(p => p.id);

test('Kunden: alphabetisch als Standard, Suche mit mehreren Wörtern, Filter und Sortierung', () => {
  global.state.customers = [
    { id: 1, number: 'KD001', name: 'Muster AG', city: 'Zürich', email: 'info@muster.ch', order_count: 3,
      open_order_count: 1, open_quote_count: 0, revenue: 500, last_activity: '2026-09-01' },
    { id: 2, number: 'KD002', name: 'muster GmbH', city: 'Bern', order_count: 0,
      open_order_count: 0, open_quote_count: 0, revenue: 0, last_activity: null, created_at: '2026-10-01 08:00:00' },
    { id: 3, number: 'KD010', name: 'Alpha SA', city: 'Genf', order_count: 1,
      open_order_count: 0, open_quote_count: 1, revenue: 900, last_activity: '2026-07-15' },
  ];
  const { filter } = PARTNER._partner.customer;
  // Die Wahl kommt aus den Einstellungen, wie sie _partnerSetSort speichert
  const sortBy = sort => { global.state.settings.customer_view = JSON.stringify({ view: 'cards', sort, sortChosen: true }); };
  assert.strictEqual(PARTNER._partner.customer.prefs.sort, 'name', 'ohne eigene Wahl nach Name');
  assert.deepStrictEqual(ids('customer'), [3, 1, 2], 'Gross-/Kleinschreibung spielt keine Rolle');
  Object.assign(filter, { text: 'muster zürich', show: '' });
  assert.deepStrictEqual(ids('customer'), [1], 'alle Wörter müssen passen');
  Object.assign(filter, { text: '', show: 'open' });
  assert.deepStrictEqual(ids('customer'), [3, 1], 'offene Aufträge oder Angebote');
  Object.assign(filter, { text: '', show: 'none' });
  assert.deepStrictEqual(ids('customer'), [2]);
  Object.assign(filter, { text: '', show: '' });
  sortBy('recent');
  assert.deepStrictEqual(ids('customer'), [2, 1, 3], 'neuer Kunde ohne Auftrag zählt mit Anlagedatum');
  sortBy('value');
  assert.deepStrictEqual(ids('customer'), [3, 1, 2]);
  sortBy('number');
  assert.deepStrictEqual(ids('customer'), [3, 2, 1], 'KD010 vor KD002');
  delete global.state.settings.customer_view;
});

test('Kunden: Karte zeigt Kontakt, offene Vorgänge und Umsatz, Namen werden escaped', () => {
  const card = PARTNER._partnerCard('customer', { id: 7, number: 'KD007', name: 'Böse <b>AG</b>', postal_code: '8000', city: 'Zürich',
    email: 'a@b.ch', phone: '044 123 45 67', order_count: 2, open_order_count: 2, open_quote_count: 1,
    revenue: 1200, last_activity: '2026-10-01' });
  assert.ok(!card.includes('<b>AG</b>'), 'kein HTML aus dem Namen');
  assert.match(card, /title="Böse &lt;b&gt;AG&lt;\/b&gt;"/);
  assert.match(card, /href="mailto:a@b\.ch"/);
  assert.match(card, /href="tel:0441234567"/);
  assert.match(card, /2 offene Aufträge/);
  assert.match(card, /1 Angebot offen/);
  assert.match(card, /CHF 1200\.00/);
  assert.match(card, /8000 Zürich/);
  assert.match(card, /openOrderModal\(null,\{customerId:7\}\)/, 'Schnellaktion legt Auftrag für den Kunden an');

  const leer = PARTNER._partnerCard('customer', { id: 8, number: 'KD008', name: 'Neu', order_count: 0, open_order_count: 0, open_quote_count: 0, revenue: 0 });
  assert.match(leer, /Keine Kontaktdaten/);
  assert.match(leer, /Noch keine Aufträge/);
  assert.ok(!leer.includes('partner-value'), 'kein Umsatz ohne Aufträge');
  assert.match(PARTNER._partnerTable('customer', [{ id: 9, number: 'KD009', name: 'X', order_count: 0, revenue: 0 }]), /data-id="9"/);
});

test('Lieferanten: gleiche Karten wie Kunden, mit Kontaktperson, offenen Bestellungen und Volumen', () => {
  global.state.suppliers = [
    { id: 5, number: 'LF-0002', name: 'Zeta Filament', contact_person: 'Anna Keller', email: 'a@zeta.ch', city: 'Basel', postal_code: '4051',
      po_count: 4, open_po_count: 1, volume: 820, inventory_count: 3, last_activity: '2026-10-02' },
    { id: 6, number: 'LF-0001', name: 'Alu Profil AG', address: 'Werkstr. 9\nirgendwo', po_count: 0, open_po_count: 0, volume: 0 },
  ];
  assert.deepStrictEqual(ids('supplier'), [6, 5], 'alphabetisch');
  PARTNER._partner.supplier.filter.show = 'open';
  assert.deepStrictEqual(ids('supplier'), [5]);
  PARTNER._partner.supplier.filter.show = '';
  PARTNER._partner.supplier.filter.text = 'anna';
  assert.deepStrictEqual(ids('supplier'), [5], 'Suche über die Kontaktperson');
  PARTNER._partner.supplier.filter.text = '';

  const card = PARTNER._partnerCard('supplier', global.state.suppliers[0]);
  assert.match(card, /partner-card/, 'dieselbe Karte wie bei Kunden');
  assert.match(card, /👤 Anna Keller/);
  assert.match(card, /1 offene Bestellung</);
  assert.match(card, /3 Lagerartikel/);
  assert.match(card, /CHF 820\.00/);
  assert.match(card, /4051 Basel/);
  assert.match(card, /openPoModal\(null,\{supplierId:5\}\)/);
  assert.match(PARTNER._partnerCard('supplier', global.state.suppliers[1]), /Noch keine Bestellungen/);
});

test('Lieferanten: Website als Link, nur http(s)', () => {
  assert.strictEqual(PARTNER._webHref('www.zeta.ch'), 'https://www.zeta.ch');
  assert.strictEqual(PARTNER._webHref('http://zeta.ch/shop'), 'http://zeta.ch/shop');
  assert.strictEqual(PARTNER._webHref('localhost:8080/x'), 'https://localhost:8080/x');
  assert.strictEqual(PARTNER._webHref('javascript:alert(1)'), null, 'kein Skript-Link');
  assert.strictEqual(PARTNER._webHref(''), null);
  assert.match(PARTNER._webLink('https://www.zeta.ch/'), /href="https:\/\/www\.zeta\.ch\/" target="_blank" rel="noopener noreferrer"/);
  assert.match(PARTNER._webLink('https://www.zeta.ch/'), />🌐 www\.zeta\.ch<\/a>/, 'ohne https:// angezeigt');
  assert.ok(!PARTNER._webLink('javascript:alert(1)').includes('<a'), 'nur Text');

  global.state.suppliers = [{ id: 7, number: 'LF-0003', name: 'Web AG', website: 'www.web.ch', po_count: 0, open_po_count: 0, volume: 0 }];
  assert.match(PARTNER._partnerCard('supplier', global.state.suppliers[0]), /🌐 www\.web\.ch/, 'auf der Karte');
  PARTNER._partner.supplier.filter.text = 'web.ch';
  assert.deepStrictEqual(ids('supplier'), [7], 'Suche über die Website');
  PARTNER._partner.supplier.filter.text = '';
});

// ── Benutzer ──────────────────────────────────────────────────

test('Benutzer: Kacheln escapen Namen, stehen immer alphabetisch, die bisherige Person ist markiert, ohne Rolle', () => {
  const users = [{ id: 3, name: 'Cleo', role: 'superuser' }, { id: 1, name: 'Anna', role: 'admin', has_pin: true },
    { id: 2, name: 'Ben <b>x</b>', role: 'user' }, { id: 4, name: 'bea', role: 'user' }];
  const h = WHO._whoTiles(users, 3);
  assert.ok(!h.includes('<b>x'), 'Name escaped');
  const order = [...h.matchAll(/data-id="(\d+)"/g)].map(m => +m[1]);
  assert.deepStrictEqual(order, [1, 4, 2, 3], 'alphabetisch, Gross/Klein egal — auch die bisherige Person bleibt an ihrem Platz');
  assert.match(h, /who-tile current" data-id="3"/);
  // Beim Anmelden steht nicht, wer welche Rolle hat — nur, ob eine PIN abgefragt wird
  assert.ok(!/Admin|Superuser|who-role/.test(h.replace(/who-badge[\s\S]*$/, '')), 'keine Rollen');
  assert.strictEqual((h.match(/class="who-pin-tag">PIN</g) || []).length, 1, 'PIN nur bei Anna');
  // .who-pin ist das PIN-Formular im Dialog (querySelector('.who-pin')) — eine
  // Kachel mit dieser Klasse stünde davor, und die PIN-Abfrage bräche ab
  assert.ok(!/class="[^"]*\bwho-pin\b(?!-)/.test(h), 'keine Kachel mit der Klasse des PIN-Formulars');
  assert.ok(!h.includes('who-badge'), 'ohne offene Rückmeldungen keine Markierung');
  const withFb = WHO._whoTiles(users, null, 2);
  assert.strictEqual((withFb.match(/who-badge/g) || []).length, 1, 'nur beim Admin');
  assert.match(withFb, /data-id="1"[\s\S]*who-badge[^>]*>✉ 2</);
});

test('Benutzer: allein darf man alles, im Team gilt die Rolle', () => {
  const was = global.state.session;
  const as = (mode, role) => { global.state.session = { mode, user: role ? { name: 'X', role } : null }; };
  try {
    global.state.session = null;
    assert.deepStrictEqual([WHO.canRelease(), WHO.isAdmin()], [true, true], 'ohne Personen wie bisher');
    as('single', 'admin');
    assert.deepStrictEqual([WHO.canRelease(), WHO.isAdmin()], [true, true]);
    as('team', 'user');
    assert.deepStrictEqual([WHO.canRelease(), WHO.isAdmin()], [false, false]);
    as('team', 'superuser');
    assert.deepStrictEqual([WHO.canRelease(), WHO.isAdmin()], [true, false]);
    as('team', 'admin');
    assert.deepStrictEqual([WHO.canRelease(), WHO.isAdmin()], [true, true]);
    as('team', null);
    assert.deepStrictEqual([WHO.canRelease(), WHO.isAdmin()], [false, false], 'niemand gewählt');
  } finally { global.state.session = was; }
});

test('Historie: Name der Person steht dabei, escaped', () => {
  assert.strictEqual(_clUser({}), '', 'ältere Einträge ohne Namen');
  assert.match(_clUser({ user_name: '<i>x</i>' }), /&lt;i&gt;x&lt;\/i&gt;/);
  const item = demoItem({ changelog: [{ action: 'Erstellt', details: '', user_name: 'Anna', created_at: '2026-10-16 10:00:00' }] });
  global.state.item = item;
  assert.match(_clTime({ user_name: '<i>x</i>', created_at: '2026-10-16 10:00:00' }), /&lt;i&gt;x&lt;\/i&gt;/);
  // Rechts unter Datum und Uhrzeit, nicht hinter der Aktion
  assert.match(renderItemSheet(item, 31), /class="cl-time">[^<]*<div><span class="cl-user">Anna<\/span><\/div><\/div>/, 'auch unter „Letzte Änderung“');
  assert.match(renderChangelogList(item.changelog), /Erstellt<\/div>.*class="cl-time">[^<]*<div><span class="cl-user">Anna/s);
});

test('Benutzer verwalten: nur Admins, der einzige Admin bleibt Admin', () => {
  const users = [{ id: 1, name: 'Anna', role: 'admin', active: 1, has_pin: false },
    { id: 2, name: '<b>Ben</b>', role: 'user', active: 1 }, { id: 3, name: 'Cleo', role: 'superuser', active: 0 }];
  const team = { mode: 'team', idle_minutes: 30 };

  const asAdmin = WHO._usersPanel(users, team, true);
  assert.ok(!asAdmin.includes('<b>Ben'), 'Namen escaped');
  assert.match(asAdmin, /einziger Admin/);
  assert.ok(!asAdmin.includes('_saveUser(1, { active: false })'), 'einziger Admin nicht deaktivierbar');
  assert.ok(!/_saveUser\(1, \{ role:/.test(asAdmin), 'einziger Admin nicht herabstufbar');
  assert.match(asAdmin, /_saveUser\(2, \{ active: false \}\)/, 'andere schon');
  assert.match(asAdmin, /Ohne PIN kann jede Person die Admin-Kachel wählen/);
  assert.match(asAdmin, /_saveUser\(3, \{ active: true \}\)/, 'Deaktivierte lassen sich aktivieren');

  const zweiAdmins = WHO._usersPanel([...users, { id: 4, name: 'Dora', role: 'admin', active: 1, has_pin: true }], team, true);
  assert.match(zweiAdmins, /_saveUser\(1, \{ active: false \}\)/, 'mit zweitem Admin wieder möglich');

  const asUser = WHO._usersPanel(users, team, false);
  assert.match(asUser, /Personen verwalten dürfen nur Admins/);
  for (const action of ['_saveUser(', '_addUser(', '_setUserPin(', '_saveIdleMinutes(']) {
    assert.ok(!asUser.includes(action), `kein ${action} für Nicht-Admins`);
  }
  assert.match(asUser, /Nach 30 Minuten ohne Aktivität fragt PLM/);
});

// ── Druckparameter im Datenblatt und als PDF ──────────────────
const PS_DEMO = { revision_id: 31, material: 'PETG', color: 'Schwarz', layer_height: '0.2', infill: '20', infill_pattern: 'gyroid',
  supports: 0, nozzle: '0.4', print_temp: '240', bed_temp: '85', printer: 'Original Prusa MK4S',
  part_weight: 41.5, filament_weight_total: 45.2, print_duration: 2.5, filament_price_kg: 24,
  printer_cost_hr: 1.2, raw_material_id: 3, raw_material_name: 'Prusament PETG Jet Black', notes: 'Naht hinten' };

test('Datenblatt: Druckparameter kompakt, eine Zeile je Wert', () => {
  const item = demoItem({ revisions: [{ id: 31, rev: '2', status: 'DFT', datasets: [], print_settings: PS_DEMO }] });
  global.state.item = item;
  const h = renderItemSheet(item, 31);
  const ps = h.slice(h.indexOf('Druckparameter'));
  assert.match(ps, /class="ps-kv"/);
  assert.match(ps, /<span class="ps-kv-label">Düse<\/span><span class="ps-kv-val">0.4 mm<\/span>/);
  assert.match(ps, /Druckdauer[\s\S]*2 h 30 min/);
  // In Blöcken nach Thema, ohne Revision im Titel (die steht oben)
  assert.match(h, /class="sep-label">Druckparameter<\/div>/);
  assert.match(ps, /ps-group-title">Druck<\/div>[\s\S]*?Düse<\/span>/);
  assert.match(ps, /ps-group-title">Temperatur<\/div>[\s\S]*?Düsentemperatur/);
  assert.match(ps, /ps-group-title">Material &amp; Gewicht<\/div>/);
  assert.match(ps, /<span class="ps-kv-label">Füllmuster<\/span><span class="ps-kv-val">Gyroid<\/span>/, 'Füllmuster statt Farbe');
  assert.ok(!ps.includes('Farbe') && !ps.includes('Schwarz'));
  assert.ok(!ps.slice(0, ps.indexOf('Naht hinten')).includes('ps-cell'), 'keine Kacheln mehr');
  assert.ok(!h.includes('undefined') && !h.includes('NaN'));
});

test('Füllmuster: Slicer-Schlüssel werden zu lesbaren Namen', () => {
  assert.strictEqual(fmtPrintParam('infill_pattern', 'gyroid'), 'Gyroid');
  assert.strictEqual(fmtPrintParam('infill_pattern', 'zig-zag'), 'Geradlinig', 'so heisst es in Orca und Bambu');
  assert.strictEqual(fmtPrintParam('infill_pattern', 'AdaptiveCubic'), 'Adaptiv kubisch');
  assert.strictEqual(fmtPrintParam('infill_pattern', 'lateral-lattice'), 'Lateral-lattice', 'unbekannt: wie im Slicer');
  assert.strictEqual(printParamLabel('infill_pattern'), 'Füllmuster');
  assert.ok(!PRINT_PARAMS.slice(0, 12).some(([k]) => k === 'color'), 'Farbe nicht mehr im Datenblatt');
});

evalPart('js/10-documents.js', 'function escHtml(', '// type:', 'globalThis.escHtml = escHtml');
const { generateItemTemplate, getPruefTemplate } = evalPart('js/10-documents.js', '// -- DOKUMENTVORLAGEN',
  '// -- PDF GENERATION', '({ generateItemTemplate, getPruefTemplate })');

function pdfOf(item, activeRevId, type = 'datenblatt', opts) {
  let html = '';
  global.closeModal = () => {};
  global.window = { _docTemplateItem: item, open: () => ({ document: { write: h => { html += h; }, close() {} } }) };
  global.state.activeRevId = activeRevId;
  try { generateItemTemplate(type, opts); } finally { delete global.window; global.state.activeRevId = null; }
  return html;
}

test('PDF-Datenblatt: enthält Druckparameter, Notizen, Lager und echte Dateinamen', () => {
  const item = demoItem({
    short_code: 'K7M', notes: 'Nur in Schwarz liefern', dev_hours: 3.25, weight_g: 184,
    inventory: [{ name: 'Klemmbacke links', sku: 'KB-L', unit: 'Stk', stock_qty: 12, min_qty: 5, price_per_unit: 9.9 }],
    revisions: [
      { id: 32, rev: '3', status: 'DFT', description: 'Neu', datasets: [] },
      { id: 31, rev: '2', status: 'REL', description: 'Passung korrigiert', eco_reason: 'Zu eng',
        released_at: '2026-10-10 08:00:00', released_by: 'Anna', print_settings: PS_DEMO,
        datasets: [{ ds_type: 'CAD', filename: '1779473701990-1e39bb2a.3mf', original_name: 'P1042_rev2.3mf', file_size: 204800, uploaded_at: '2026-10-09' }] },
    ],
  });
  const h = pdfOf(item, 31);
  assert.match(h, /Revision rev2/, 'gewählte Revision, nicht die neuste');
  assert.match(h, /Kurzcode <b[^>]*>K7M-2</);
  assert.match(h, /<svg/, 'QR-Code im Kopf');
  for (const v of ['PETG', 'Gyroid', '0.4 mm', '240 °C', '85 °C', 'Original Prusa MK4S', '45.2 g', '2 h 30 min',
                   '24.00 CHF/kg', '1.20 CHF/h', 'Prusament PETG Jet Black', 'Naht hinten']) {
    assert.ok(h.includes(v), `Druckparameter: ${v}`);
  }
  assert.match(h, /Nur in Schwarz liefern/);
  assert.match(h, /Zu eng/);
  assert.match(h, /3 h 15 min/, 'Entwicklungszeit');
  assert.match(h, /KB-L/);
  assert.match(h, /P1042_rev2\.3mf/);
  assert.ok(!h.includes('1779473701990'), 'nicht der interne Speichername');
  assert.ok(!h.includes('undefined') && !h.includes('NaN'));
});

test('Briefkopf: mit Logo das Logo und der Firmenname, ohne Logo wie bisher', () => {
  const item = demoItem({ revisions: [{ id: 31, rev: '2', status: 'DFT', datasets: [] }] });
  global.location = { origin: 'http://plm' };
  try {
    global.state.settings = { company_name: 'Muster AG' };
    const ohne = pdfOf(item, 31);
    assert.ok(!ohne.includes('/api/settings/logo'), 'ohne Logo kein Bild');
    assert.match(ohne, /font-size:18px;font-weight:700;color:#1d4ed8">Muster AG</, 'bisheriger Kopf');
    global.state.settings = { company_name: 'Muster <AG>', company_logo_at: '1792491433174' };
    const mit = pdfOf(item, 31);
    assert.match(mit, /<img src="http:\/\/plm\/api\/settings\/logo\?v=1792491433174" alt="Muster &lt;AG&gt;"/);
    assert.match(mit, />Muster &lt;AG&gt;</, 'Firmenname bleibt, escaped');
    assert.ok(!mit.includes('font-size:18px;font-weight:700;color:#1d4ed8">'), 'Logo ersetzt den grossen Namen');
  } finally { global.state.settings = {}; delete global.location; }
});

test('Briefkopf: jedes Dokument mit Firmennamen zeigt auch das Logo', () => {
  // Jede Funktion, die ein eigenes Dokument (<!DOCTYPE html>) mit dem Firmennamen
  // baut, nimmt den Briefkopf aus _docLogo (direkt oder über _docHeaderHtml) — sonst fehlt dort das Logo
  const missing = [];
  for (const f of fs.readdirSync(path.join(FE, 'js')).filter(f => f.endsWith('.js'))) {
    const src = read('js/' + f);
    for (const m of src.matchAll(/^(?:async )?function (\w+)\([^)]*\) \{\n([\s\S]*?)^\}$/gm)) {
      const [, name, body] = m;
      if (body.includes('<!DOCTYPE html>') && body.includes('company_name') && !/_docLogo\(|_docHeaderHtml\(/.test(body)) missing.push(`${f}: ${name}`);
    }
  }
  assert.deepStrictEqual(missing, []);
});

test('PDF-Datenblatt: Teil ohne Angaben zeigt keine leeren Abschnitte', () => {
  const h = pdfOf({ id: 1, item_type: 'prt', item_number: 'X', name: 'Y', revisions: [] }, null);
  for (const sec of ['Druckparameter', 'Notizen', 'Lagerbestand', 'Dateien']) {
    assert.ok(!h.includes(`class="sec">${sec}`), `kein Abschnitt ${sec}`);
  }
  assert.ok(!h.includes('undefined') && !h.includes('NaN'));
});

// ── Prüfprotokoll-Vorlage aus den Einstellungen ───────────────
test('Prüfprotokoll-Vorlage: ohne Einstellung gilt der bisherige Standard', () => {
  for (const raw of [undefined, '', '{kaputt']) {
    const t = getPruefTemplate(raw);
    assert.deepStrictEqual(t.points.map(p => p.label), ['Masshaltigkeit / Abmessungen', 'Oberflächenqualität',
      'Materialprüfung', 'Funktionsprüfung', 'Kennzeichnung / Beschriftung', 'Verpackung / Versand'], `raw=${raw}`);
    assert.strictEqual(t.empty_rows, 3);
    assert.deepStrictEqual(t.decisions, ['Freigegeben', 'Nacharbeit', 'Ausschuss']);
    assert.deepStrictEqual(t.signatures, ['Geprüft durch', 'Freigegeben durch', 'Datum']);
  }
});

test('Prüfprotokoll-Vorlage: eigene Werte, fehlende Felder vom Standard, leere Listen bleiben leer', () => {
  const t = getPruefTemplate(JSON.stringify({
    points: [{ label: ' Gewinde M5 ', soll: 'Lehre gut' }, { label: '', soll: 'ohne Prüfpunkt' }, null],
    empty_rows: 99, decisions: [],
  }));
  assert.deepStrictEqual(t.points, [{ label: 'Gewinde M5', soll: 'Lehre gut' }], 'Zeilen ohne Prüfpunkt fallen weg');
  assert.strictEqual(t.empty_rows, 20, 'höchstens 20 Leerzeilen');
  assert.deepStrictEqual(t.decisions, [], 'Prüfentscheid bewusst weggelassen');
  assert.deepStrictEqual(t.signatures, ['Geprüft durch', 'Freigegeben durch', 'Datum']);
  assert.strictEqual(getPruefTemplate('{"empty_rows":-4}').empty_rows, 0);
});

test('Prüfprotokoll: Standard sieht aus wie bisher und öffnet den Druckdialog', () => {
  global.state.settings = {};
  const h = pdfOf(demoItem(), 31, 'pruefprotokoll');
  assert.match(h, /<td style="color:#9ca3af;font-size:12px">6<\/td>\s*<td>Verpackung \/ Versand<\/td>/);
  assert.strictEqual((h.match(/<tr style="height:28px">/g) || []).length, 9, '6 Prüfpunkte + 3 Leerzeilen');
  for (const v of ['Prüfentscheid', 'Nacharbeit', 'Ausschuss', 'Geprüft durch', 'Freigegeben durch']) assert.ok(h.includes(v), v);
  assert.match(h, /window\.print\(\)/);
  assert.ok(!h.includes('undefined') && !h.includes('NaN'));
});

test('Prüfprotokoll: folgt der gespeicherten Vorlage', () => {
  global.state.settings = { pruef_template: JSON.stringify({
    points: [{ label: 'Gewinde <M5>', soll: 'Lehre gut' }, { label: 'Gewicht', soll: '12 ± 0.5 g' }],
    empty_rows: 1, decisions: [], signatures: ['Prüfer'], note: 'Prüfmittel: Messschieber\nbei Tageslicht' }) };
  try {
    const h = pdfOf(demoItem(), 31, 'pruefprotokoll');
    assert.match(h, /<td>Gewinde &lt;M5&gt;<\/td><td>Lehre gut<\/td>/, 'Soll vorgedruckt, Text escaped');
    assert.match(h, /<td>Gewicht<\/td><td>12 ± 0.5 g<\/td>/);
    assert.strictEqual((h.match(/<tr style="height:28px">/g) || []).length, 3, '2 Prüfpunkte + 1 Leerzeile');
    assert.ok(!h.includes('Prüfentscheid'), 'ohne Entscheid kein Abschnitt');
    assert.match(h, />Prüfer<\/div>/);
    assert.ok(!h.includes('Freigegeben durch'));
    assert.match(h, /Prüfmittel: Messschieber<br>bei Tageslicht/);
    assert.ok(!h.includes('Masshaltigkeit'));
  } finally { global.state.settings = {}; }
});

test('Prüfprotokoll: Vorschau aus den Einstellungen ohne Druckdialog', () => {
  const item = { id: 0, item_type: 'prt', item_number: 'P000-prt-001', name: 'Beispielteil', revisions: [{ id: 0, rev: '1', status: 'DFT' }] };
  const h = pdfOf(null, null, 'pruefprotokoll', { item, pruef: getPruefTemplate('{"points":[{"label":"Probe"}]}'), preview: true });
  assert.match(h, /P000-prt-001/);
  assert.match(h, /<td>Probe<\/td>/);
  assert.ok(!h.includes('window.print'), 'kein Druckdialog in der Vorschau');
});

test('Datenblatt: Einordnung, Gewicht und Kaufmännisches im selben kompakten Stil wie die Druckparameter', () => {
  const item = demoItem({ default_price: null, dev_hours: 1.5 });
  global.state.item = item;
  const h = renderItemSheet(item, 31);
  const start = h.indexOf('class="ps-groups"');
  const allg = h.slice(start, Math.min(...['>Eigenschaften<', '>Druckparameter<', '>Stückliste', '>Dateien<'].map(t => h.indexOf(t, start)).filter(i => i > 0)));
  assert.match(allg, /class="ps-kv"/);
  assert.deepStrictEqual([...allg.matchAll(/ps-group-title">([^<]*)</g)].map(m => m[1]),
    ['Einordnung', 'Gewicht &amp; Masse', 'Kaufmännisch']);
  assert.ok(!allg.includes('ps-cell'), 'keine Kacheln mehr');
  assert.match(allg, /<span class="ps-kv-label">Gewicht<\/span><span class="ps-kv-val">184\.0 g <button[^>]*onclick="openWeightModal\(7\)"/, 'Gewicht im Datenblatt eintragen');
  assert.match(allg, /<span class="ps-kv-label">Klassifizierung<\/span><span class="ps-kv-val"><span class="chip">Bauteil<\/span><\/span>/, 'Chip als HTML');
  assert.match(allg, /<span class="ps-kv-label">Verkaufspreis<\/span><span class="ps-kv-val" style="color:var\(--t3\)">— <button/, 'fehlender Wert gedimmt');
  assert.match(allg, /Entwicklungszeit<\/span><span class="ps-kv-val">1 h 30 min</);
});

test('Datenblatt: Verkaufspreis bleibt bei freigegebener Revision änderbar', () => {
  const item = demoItem({ revisions: [{ id: 31, rev: '2', status: 'REL', description: 'Freigabe', datasets: [] }] });
  global.state.item = item;
  const h = renderItemSheet(item, 31);
  assert.ok(!h.includes('Jetzt ergänzen') && !h.includes('openEditItemModal'), 'übrige Felder gesperrt');
  assert.match(h, /CHF 59\.48 <button[^>]*onclick="openPriceModal\(7\)"/, '✏ direkt hinter dem Preis');
});

test('Datenblatt: Gewicht nur in der offenen Revision, Varianten nur hier, Teilpreise führen zum Preisdialog', () => {
  const rel = demoItem({ revisions: [{ id: 31, rev: '2', status: 'REL', datasets: [] }] });
  global.state.item = rel;
  const h = renderItemSheet(rel, 31);
  assert.ok(!h.includes('openWeightModal'), 'freigegeben: kein ✏ beim Gewicht');
  assert.match(h, /Gewicht<\/span><span class="ps-kv-val">184\.0 g <span title="[^"]*gesperrt/);
  assert.match(h, />Varianten</, 'Varianten am Ende des Datenblatts');
  const asm = demoItem({ item_type: 'asm', default_price: 10, revisions: [{ id: 31, rev: '1', status: 'DFT', datasets: [],
    bom: [{ default_price: 4, quantity: 3 }, { default_price: null, quantity: 1 }] }] });
  global.state.item = asm;
  // Ein Weg zum Preis: der Hinweis öffnet den Preisdialog (Kalkulation und Summe der Teilpreise)
  assert.match(renderItemSheet(asm, 31), /openPriceModal\(7\)"[^>]*>Teile CHF 12\.00</);
});

test('Datenblatt: Baugruppe zeigt die Teile der Stückliste, bearbeiten nur im Entwurf', () => {
  const bom = [
    { id: 2, child_item_id: 22, item_type: 'prt', item_number: 'P1-prt-0002', name: 'Boden', quantity: 1, unit: 'pcs', position: 2, default_price: 5, weight_g: 20 },
    { id: 1, child_item_id: 21, item_type: 'prt', item_number: 'P1-prt-0001', name: 'Deckel', quantity: 2, unit: 'pcs', position: 1, default_price: 3, weight_g: 10 },
  ];
  const bom_std = [{ id: 5, designation: 'ISO 4762 M3x10', material: 'A2', quantity: 4, unit: 'pcs' }];
  const asm = rev => demoItem({ item_type: 'asm', revisions: [{ id: 31, rev: '1', datasets: [], bom, bom_std, ...rev }] });
  const sheet = item => { global.state.item = item; const h = renderItemSheet(item, 31); return h.slice(h.indexOf('>Stückliste'), h.indexOf('>Dateien<')); };

  const sec = sheet(asm({ status: 'DFT' }));
  assert.match(sec, /3 Positionen/);
  assert.match(sec, /onclick="gotoPlmItem\(21\)"[^>]*>[\s\S]*?P1-prt-0001[\s\S]*?Deckel/, 'ein Klick öffnet das Teil');
  assert.ok(sec.indexOf('Deckel') < sec.indexOf('Boden'), 'in der Reihenfolge der Positionen');
  assert.match(sec, /ISO 4762 M3x10/, 'Normteile auch');
  assert.ok(!/draggable|delBom|<input/.test(sec), 'nur lesen — bearbeiten im Tab Revisionen');
  assert.match(sec, /data-pane=it-revs[^>]*>✏ Bearbeiten/, 'Entwurf: ✏ führt zum Tab Revisionen');
  assert.match(sec, /Gesamt/, 'Summen unter der Liste');
  for (const rev of [{ status: 'REL' }, { status: 'REV' }]) {
    assert.ok(!sheet(asm(rev)).includes('✏ Bearbeiten'), `gesperrt (${rev.status}): kein ✏`);
  }
  assert.match(sheet(asm({ status: 'DFT', bom: [], bom_std: [] })), /Noch keine Positionen in rev1/);
});

test('Datenblatt: Gewicht und Preis der gewählten Revision', () => {
  const item = demoItem({ revisions: [
    { id: 32, rev: '2', status: 'DFT', datasets: [], weight_g: 150, effective_weight_g: 150, default_price: 61 },
    { id: 31, rev: '1', status: 'OBS', datasets: [], weight_g: 184, effective_weight_g: 184, default_price: 59.48 },
  ] });
  global.state.item = item;
  const neu = renderItemSheet(item, 32), alt = renderItemSheet(item, 31);
  assert.match(neu, /150\.0 g/);
  assert.match(neu, /CHF 61\.00/);
  assert.match(alt, /184\.0 g/);
  assert.match(alt, /CHF 59\.48/);
});

test('Gewicht: nur in der offenen Revision änderbar', () => {
  const item = { revisions: [{ id: 2, rev: '2', status: 'DFT' }, { id: 1, rev: '1', status: 'OBS' }] };
  assert.strictEqual(revWeightLock(item, item.revisions[0]), null);
  assert.match(revWeightLock(item, item.revisions[1]), /aktuellen Revision rev2/);
  assert.match(revWeightLock(item, { id: 2, rev: '2', status: 'REL' }), /gesperrt/);
  assert.match(revWeightLock({ revisions: [{ id: 2 }] }, { id: 2, status: 'DFT', delivered: [{ number: 'L1' }] }), /geliefert/);
});

test('Baum: Revisionszeile öffnet das Item mit dieser Revision', () => {
  const _renderTreeRev = evalPart('js/02-plm-browse.js', '// Eine Revision im Baum', 'function togN(', '_renderTreeRev');
  global.state.item = null;
  const h = _renderTreeRev({ id: 7 }, { id: 31, rev: '1', status: 'OBS', weight_g: 184, default_price: 59.48 });
  assert.match(h, /openItemDetail\(7, 31\)/);
  assert.match(h, /rev1/);
  assert.match(h, /184\.0 g · CHF 59\.48/);
  assert.match(h, /st-OBS/);
});

test('Version: Klick sucht jedes Mal frisch nach Updates — Dialog oder Meldung', async () => {
  const F = evalPart('js/01-core.js', 'const UPDATE_CHECK_MS', 'function showUpdateDialog(',
    '({ checkUpdateNow })');
  const cls = new Set();
  const el = { classList: { add: c => cls.add(c), remove: c => cls.delete(c) } };
  const calls = [], toasts = [];
  let dialog = 0, answer;
  global.document = { getElementById: () => el };
  global.api = async url => { calls.push(url); assert.ok(cls.has('update-checking'), 'Punkt pulsiert während der Prüfung'); return answer(); };
  global.toast = (msg, type) => toasts.push([type, msg]);
  global._markUpdate = () => {};
  global.showUpdateDialog = () => { dialog++; };
  global.state.version = { version: '2.0.321' };
  try {
    answer = () => ({ available: true, fetched: true });
    await F.checkUpdateNow();
    assert.deepStrictEqual(calls, ['/api/update?fresh=1'], 'am Server vorbei am gemerkten Ergebnis');
    assert.strictEqual(dialog, 1, 'Update → Dialog');
    assert.ok(!cls.has('update-checking'));
    answer = () => ({ available: false, fetched: true });
    await F.checkUpdateNow();
    assert.deepStrictEqual(toasts.pop(), ['ok', 'Aktuell — v2.0.321 ist die neuste Version']);
    answer = () => ({ available: false, fetched: false, error: 'Remote nicht erreichbar: offline' });
    await F.checkUpdateNow();
    assert.deepStrictEqual(toasts.pop(), ['warn', 'Update-Prüfung nicht möglich: Remote nicht erreichbar: offline']);
    answer = () => { throw new Error('weg'); };
    await F.checkUpdateNow();
    assert.strictEqual(toasts.pop()[0], 'err');
    assert.strictEqual(calls.length, 4, 'jeder Klick fragt neu');
  } finally {
    for (const k of ['document', 'api', 'toast', '_markUpdate', 'showUpdateDialog']) delete global[k];
    delete global.state.update; delete global.state.version;
  }
});

test('Version: Punkt blau bei Update, grün wenn aktuell, grau wenn der Stand unbekannt ist', () => {
  const { _markUpdate } = evalPart('js/01-core.js', 'function _markUpdate(', 'const UPDATE_CHECK_MS', '({ _markUpdate })');
  const cls = new Set();
  const el = { dataset: { title: 'Stand 25.10.2026 · 077524c' }, title: '',
    classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) } };
  global.document = { getElementById: () => el };
  const dot = update => { global.state.update = update; _markUpdate(); return [...cls].join(' '); };
  try {
    assert.strictEqual(dot(undefined), '', 'vor der ersten Prüfung kein Punkt');
    assert.strictEqual(dot({ available: true, fetched: true, version: '2.0.315', behind: 1 }), 'has-update');
    assert.strictEqual(dot({ available: false, fetched: true, upstream: 'origin/main' }), 'up-to-date');
    assert.strictEqual(dot({ available: false, fetched: false, error: 'Remote nicht erreichbar: offline' }), 'update-unknown');
    assert.match(el.title, /Update-Prüfung nicht möglich: Remote nicht erreichbar/);
    assert.match(el.title, /077524c/, 'Stand bleibt im Tooltip');
    // Offline, aber vom letzten Abruf ist ein Update bekannt: weiter blau
    assert.strictEqual(dot({ available: true, fetched: false, version: '2.0.315', behind: 1 }), 'has-update');
  } finally {
    delete global.document;
    delete global.state.update;
  }
});

test('Datenblatt: Eigenschaften der Klassifizierung, fehlende Pflicht und Hinweis zur Freigabe', () => {
  global._classFields = { Bauteil: [{ id: 'a_w', label: 'Werkstoff', required: true }, { id: 'a_o', label: 'Oberfläche' }] };
  const item = demoItem({ attributes: { a_o: '<eloxiert>' }, thumb_id: 77,
    revisions: [{ id: 31, rev: '1', status: 'DFT', datasets: [], release_missing: ['CAD-Datei', 'Werkstoff'] }] });
  global.state.item = item;
  const h = renderItemSheet(item, 31);
  const eig = h.slice(h.indexOf('>Eigenschaften'), h.indexOf('>Notizen<'));
  assert.match(eig, /Werkstoff<\/span><span class="ps-kv-val"><span style="color:var\(--amber\)"[^>]*>fehlt \(Pflicht\)/);
  assert.match(eig, /Oberfläche<\/span><span class="ps-kv-val">&lt;eloxiert&gt;</, 'escaped');
  assert.match(eig, /class="ps-group"><div class="ps-group-title">Bauteil<\/div>/, 'Block mit dem Namen der Klassifizierung');
  assert.match(h, /Für die Freigabe von rev1 fehlt noch: <b class="fw-semi">CAD-Datei, Werkstoff<\/b>/);
  assert.match(h, /data-pane=it-revs[^"]*"\>Datei hochladen</, 'Datei: zum Tab Revisionen');
  assert.match(h, /onclick="openEditItemModal\(7\)">Bearbeiten</, 'Pflichtfeld der Klassifizierung: Bearbeiten');
  assert.ok(!h.includes('/thumb'), 'Vorschaubild nur beim Überfahren der Listen, nicht im Datenblatt');
  global._classFields = {};
  assert.ok(!renderItemSheet(demoItem(), 31).includes('>Eigenschaften'), 'ohne Felder kein Abschnitt');
});

test('Teile: alle Projekte in einer Liste, Filter nach Text und Typ', () => {
  const P = evalPart('js/02-plm-browse.js', '// ── TEILE: alle Items', 'async function renderProjectsList(',
    '({ _renderPartsRows, set: (a, q, t) => { _partsAll = a; _partsQ = q; _partsType = t; _renderPartsRows(); } })');
  const el = { innerHTML: '' }, types = { innerHTML: '' };
  const prev = global.document;
  global.document = { getElementById: id => ({ 'parts-rows': el, 'parts-types': types })[id] };
  global.state.checkouts = [{ item_id: 2 }];
  global.state.item = null;
  global._thumbAttr ??= id => id ? ` data-thumb="${id}"` : '';
  Object.assign(global, evalPart('js/02-plm-browse.js', 'const _sortOf =', 'function setPlmSort', '({ _sortOf })'),
    evalPart('js/02-plm-browse.js', 'const _byName =', '// Der Server liefert Items', '({ _byName })'));
  const items = [
    { id: 1, item_type: 'prt', item_number: '0001-prt-001', name: 'Winkel <links>', short_code: 'MM3', rev_id: 5, rev: '2', status: 'REL', project_number: '0001', project_name: 'Alpha' },
    { id: 2, item_type: 'asm', item_number: '0002-asm-001', name: 'Gehäuse', short_code: 'K7M', rev_id: 6, rev: '1', status: 'DFT', project_number: '0002', project_name: 'Beta' },
  ];
  try {
    P.set(items, '', '');
    assert.match(el.innerHTML, /2 Teile/);
    assert.match(el.innerHTML, /onclick="openItemDetail\(1\)"[\s\S]*Winkel &lt;links&gt;[\s\S]*st-REL[\s\S]*0001-prt-001[\s\S]*MM3-2[\s\S]*Alpha/);
    assert.match(el.innerHTML, /tree-co/, 'ausgecheckt markiert');
    P.set(items, 'beta', '');
    assert.match(el.innerHTML, /1 von 2 Teilen/);
    assert.ok(el.innerHTML.includes('Gehäuse') && !el.innerHTML.includes('Winkel'), 'Filter auf Projektname');
    P.set(items, '', 'prt');
    assert.ok(el.innerHTML.includes('Winkel') && !el.innerHTML.includes('Gehäuse'), 'nur Parts');
    assert.match(types.innerHTML, /btn-primary" onclick="_partsSetType\('prt'\)">Parts/);
    P.set(items, 'xyz', '');
    assert.match(el.innerHTML, /Kein Teil passt/);
    // Nach Name sortiert: Gehäuse vor Winkel, obwohl die Nummer später kommt
    global.state.settings = { ...global.state.settings, sort_parts: 'name' };
    P.set(items, '', '');
    assert.ok(el.innerHTML.indexOf('Gehäuse') < el.innerHTML.indexOf('Winkel'), 'A–Z');
    global.state.settings = { ...global.state.settings, sort_parts: 'number' };
    P.set(items, '', '');
    assert.ok(el.innerHTML.indexOf('Winkel') < el.innerHTML.indexOf('Gehäuse'), 'Nr.');
  } finally { global.document = prev; global.state.checkouts = []; }
});

test('Menü: Tabs unter einem Menüpunkt, ERP-Verlauf und Kennzahlen nur für Admins', () => {
  const T = evalPart('js/08-ui-api.js', 'const LEFT_TAB_GROUPS', '// Neuer Inhalt links:', '({ setLeftTabs, NAV_OF_VIEW })');
  const el = { innerHTML: '', hidden: true };
  const prev = global.document, prevAdmin = global.isAdmin;
  global.document = { getElementById: id => id === 'left-tabs' ? el : null };
  try {
    global.isAdmin = () => true;
    T.setLeftTabs('changelog', 'erplog');
    assert.strictEqual(el.hidden, false);
    assert.match(el.innerHTML, /class="tab" onclick="gotoView\('changelog'\)">PLM<[\s\S]*class="tab active" onclick="gotoView\('erplog'\)">ERP</);
    global.isAdmin = () => false;
    T.setLeftTabs('changelog', 'changelog');
    assert.strictEqual(el.hidden, true, 'ohne Admin nur PLM — kein einzelner Tab');
    T.setLeftTabs('inventory', 'rawmaterials');
    assert.match(el.innerHTML, /Artikel[\s\S]*class="tab active"[^>]*>Rohmaterial/);
    T.setLeftTabs('dashboard', 'dashboard');
    assert.strictEqual(el.hidden, true, 'ohne Admin keine Kennzahlen — kein einzelner Tab');
    global.isAdmin = () => true;
    T.setLeftTabs('dashboard', 'kpi');
    assert.match(el.innerHTML, /Übersicht[\s\S]*class="tab active" onclick="gotoView\('kpi'\)">Kennzahlen</);
    global.isAdmin = () => false;
    assert.deepStrictEqual(T.NAV_OF_VIEW, { kpi: 'dashboard', erplog: 'changelog', rawmaterials: 'inventory', profit: 'orders', designplan: 'orders' });
    T.setLeftTabs('orders', 'designplan');
    assert.match(el.innerHTML, /Aufträge[\s\S]*class="tab active" onclick="gotoView\('designplan'\)">Konstruktion<[\s\S]*Kalkulation/);
  } finally { global.document = prev; global.isAdmin = prevAdmin; }
});

test('Konstruktionsplanung: Termine Mo–Fr, zuerst Aufträge, dann gültige Angebote', () => {
  const prev = global._todayIso;
  global._todayIso = () => '2026-12-09';
  try {
    const P = evalPart('js/05-erp-views.js', 'const _dpIso', 'async function renderDesignPlan', '({ _dpFinish, _dpFreeFrom, _dpSchedule })');
    const wed = new Date(2026, 11, 9), sat = new Date(2026, 11, 12);
    // 20 h pro Woche = 4 h pro Tag, heute zählt als erster Tag
    assert.strictEqual(P._dpFinish(4, 20, wed), '2026-12-09');
    assert.strictEqual(P._dpFinish(4.5, 20, wed), '2026-12-10');
    assert.strictEqual(P._dpFinish(20, 20, wed), '2026-12-15', 'über das Wochenende');
    assert.strictEqual(P._dpFinish(1, 20, sat), '2026-12-14', 'am Wochenende: ab Montag');
    assert.strictEqual(P._dpFreeFrom(20, 20, wed), '2026-12-16', 'am Tag danach frei');
    assert.strictEqual(P._dpFreeFrom(0, 20, sat), '2026-12-14');
    const s = P._dpSchedule([
      { id: 1, status: 'CONFIRMED', remaining: 8 }, { id: 2, status: 'QUOTE', remaining: 4, valid_until: '2026-12-31' },
      { id: 3, status: 'QUOTE', remaining: 9, valid_until: '2026-12-01' }, { id: 4, status: 'DRAFT', remaining: 0 },
    ], 20);
    assert.deepStrictEqual([s.ordersH, s.quotesH, s.expired.map(i => i.id)], [8, 4, [3]], 'abgelaufenes Angebot nicht eingeplant');
    assert.deepStrictEqual([s.orders.map(i => i.id), s.quotes.map(i => i.id)], [[1, 4], [2]]);
    assert.strictEqual(s.orders[1].finish, null, 'ohne Rest kein Termin');
  } finally { global._todayIso = prev; }
});

// Ein Baustein für den Tab „Positionen“: Öffnen, Aktualisieren und Verschieben
// zeigen dasselbe — früher fielen Arbeitszeit und Zeiten nach ▲/▼ weg.
test('Auftrag: Positionen mit Arbeitszeit, Zeiten und „Aus BOM kalkulieren“', () => {
  installGlobals();
  const prev = { r: global.renderLineItems };
  // Arbeitszeit und erfasste Zeit kommen als Zeilen in die Positionstabelle (extra)
  global.renderLineItems = (items, id, d, extra) => `<pos n="${items.length}" auftrag="${id}">`
    + extra.map(x => `<zeile>${x.label}|${x.sub}|${x.qty}|${x.total}|${x.muted ? 'grau' : ''}|${x.onclick || ''}</zeile>`).join('');
  global.state.settings = { hourly_rate: '80' };
  try {
    const { _orderPosHtml, _orderTotalsHtml } = evalPart('js/05-erp-views.js', 'function _orderTotalsHtml', 'async function refreshOrderPositionen', '({ _orderPosHtml, _orderTotalsHtml })');
    global._orderWorkRows = evalPart('js/05-erp-views.js', 'function _orderWorkRows', '// Ein Total für den ganzen Auftrag', '_orderWorkRows');
    global._fmtDur = h => h + ' h';
    const o = { id: 7, status: 'QUOTE', items: [{ quantity: 2, unit_price: 10 }], estimated_hours: 1.5, include_hours: 1 };
    const html = _orderPosHtml(o, [{ billable: 1, hours: 2, bill_rate: 80, description: 'Montage', date: '2026-12-20' }, { billable: 0, hours: 5 }]);
    assert.doesNotMatch(html, /order-totals/, 'ohne Beträge vom Server kein Total');
    // Ein Total über alles, Beträge vom Server (orderAmounts)
    global.fmtPay = v => 'CHF ' + (Math.round(v * 20) / 20).toFixed(2);
    global._fmtDur = h => h + ' h';
    const t = _orderTotalsHtml({ positions: 20, work: [{ kind: 'estimated', hours: 1.5, rate: 80, total: 120 }, { kind: 'time', hours: 2, rate: 80, total: 160 }],
      work_total: 280, subtotal: 300, discount_pct: 10, discount: 30, net: 270, include_tax: true, tax_rate: 8.1, tax: 21.87, total: 291.87 });
    assert.match(t, /Positionen[\s\S]*CHF 20\.00[\s\S]*Arbeitszeit 1\.50 h × CHF 80\.00\/h[\s\S]*CHF 120\.00[\s\S]*Erfasste Zeit 2 h[\s\S]*CHF 160\.00/);
    assert.match(t, /Zwischentotal[\s\S]*CHF 300\.00[\s\S]*Rabatt 10 %[\s\S]*−CHF 30\.00[\s\S]*Netto[\s\S]*CHF 270\.00[\s\S]*MwSt\. 8\.1 %[\s\S]*CHF 21\.87[\s\S]*Total[\s\S]*CHF 291\.85/);
    assert.strictEqual((t.match(/>Total</g) || []).length, 1, 'genau ein Total');
    const plain = _orderTotalsHtml({ positions: 20, work: [], work_total: 0, subtotal: 20, discount_pct: 0, discount: 0, net: 20, include_tax: false, tax_rate: 0, tax: 0, total: 20 });
    assert.doesNotMatch(plain, /Positionen|Rabatt|MwSt/, 'nur Positionen: Netto und Total');
    assert.match(html, /<pos n="1" auftrag="7">/);
    assert.match(html, /<zeile>Arbeitszeit\|eingerechnet\|1\.50 h\|CHF 120\.00\|\|openOrderModal\(7\)<\/zeile>/, 'geschätzte Stunden, ändern im Auftrag');
    assert.match(html, /<zeile>Montage\|(20\.12\.2026|2026-12-20) · <span class="c-amber">im Angebot noch nicht verrechnet<\/span>\|2 h\|CHF 160\.00\|grau\|<\/zeile>/, 'erfasste Zeit im Angebot: grau');
    assert.strictEqual((html.match(/<zeile>/g) || []).length, 2, 'nicht verrechenbare Zeit fehlt');
    assert.match(html, /onclick="openLineItemModal\(7\)">\+ Position/);
    assert.match(html, /onclick="openBomImport\(7\)"[^>]*>📦 Aus BOM kalkulieren/);
    assert.doesNotMatch(_orderPosHtml({ id: 8, items: [] }, []), /Arbeitszeit/, 'ohne Stunden keine Zeile');
  } finally { global.renderLineItems = prev.r; }
});

// ── Ausgaben im Einkauf ───────────────────────────────────────
test('Ausgaben: Monate lückenlos, Zeiträume wie angeboten', () => {
  const C = evalPart('js/13-normteile-einkauf.js', '// ── AUSGABEN', 'async function _renderCostsTab', '({ _costMonths, _costRange })');
  const m = C._costMonths({ from: '2025-11-15', to: '2026-02-10', months: [{ month: '2025-11', amount: 40 }, { month: '2026-02', amount: 5 }] });
  assert.deepStrictEqual(m.map(x => [x.month, x.amount]), [['2025-11', 40], ['2025-12', 0], ['2026-01', 0], ['2026-02', 5]], 'auch über den Jahreswechsel');
  assert.deepStrictEqual(C._costMonths({ from: null, to: null, months: [{ month: '2024-01', amount: 1 }, { month: '2024-03', amount: 2 }] }).length, 3, 'ohne Zeitraum: erster bis letzter Monat');
  assert.deepStrictEqual(C._costMonths({ from: null, to: null, months: [] }), []);
  const y = new Date().getFullYear();
  assert.deepStrictEqual(C._costRange('lastyear'), [`${y - 1}-01-01`, `${y - 1}-12-31`]);
  assert.strictEqual(C._costRange('year')[0], `${y}-01-01`);
  assert.deepStrictEqual(C._costRange('all'), ['', '']);
});

test('Zahlung: Badge bezahlt, überfällig oder fällig — ohne Fälligkeit nichts', () => {
  const Z = evalPart('js/05-erp-views.js', '// ── ZAHLUNG', 'function _payBox', '({ _payBadge, _todayIso })');
  const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv-SE'); };
  assert.match(Z._payBadge({ paid_at: day(-1), due_date: day(-5) }), /✓ bezahlt/, 'bezahlt geht vor überfällig');
  assert.match(Z._payBadge({ due_date: day(-1) }), /überfällig/);
  assert.match(Z._payBadge({ due_date: day(3) }), /fällig/);
  assert.ok(!/überfällig/.test(Z._payBadge({ due_date: Z._todayIso() })), 'heute fällig ist noch nicht überfällig');
  assert.strictEqual(Z._payBadge({}), '');
});

test('Zahlenfelder: Pfeiltasten zählen in ganzen Schritten (kein min="0.001" mit step="any")', () => {
  // Mit step="any" zählen die Pfeile ab dem Mindestwert — min="0.001" ergäbe 1.001, 2.001 …
  const bad = [];
  for (const f of ['index.html', ...fs.readdirSync(path.join(FE, 'js')).filter(f => f.endsWith('.js')).map(f => 'js/' + f)]) {
    for (const m of read(f).matchAll(/<input[^>]*>/g)) {
      const tag = m[0], min = tag.match(/\bmin="([^"]+)"/)?.[1];
      if (/step="any"/.test(tag) && min != null && !Number.isInteger(Number(min))) bad.push(`${f}: ${tag.match(/id="([^"]+)"/)?.[1] || tag}`);
    }
  }
  assert.deepStrictEqual(bad, []);
});

test('Filter Zahlung: offen umfasst überfällig, nicht Fälliges zählt nicht', () => {
  const Z = evalPart('js/05-erp-views.js', '// ── ZAHLUNG', '// Kurz für Listen', '({ _payState, _payMatches })');
  const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv-SE'); };
  const auftraege = [
    { id: 1, status: 'INVOICED', due_date: day(5) },                    // offen
    { id: 2, status: 'INVOICED', due_date: day(-2) },                   // überfällig
    { id: 3, status: 'INVOICED', due_date: day(-9), paid_at: day(-1) }, // bezahlt
    { id: 4, status: 'CONFIRMED' },                                     // noch nicht fakturiert
  ];
  const f = want => auftraege.filter(o => Z._payMatches(want, Z._payState(o, o.status === 'INVOICED'))).map(o => o.id);
  assert.deepStrictEqual(f(''), [1, 2, 3, 4], 'ohne Filter alle');
  assert.deepStrictEqual(f('open'), [1, 2], 'offen samt überfällig');
  assert.deepStrictEqual(f('overdue'), [2]);
  assert.deepStrictEqual(f('paid'), [3]);
});

test('Beträge: Preise genau (auch unter 5 Rappen), nur der Rechnungsbetrag auf 5 Rappen', () => {
  const F = evalPart('js/01-core.js', 'function fmtN(', '// Druckparameter einer Revision', '({ fmtCHF, fmtPay })');
  const n = s => s.replace(/ /g, ' ');
  assert.strictEqual(n(F.fmtCHF(0.03)), 'CHF 0.03', 'Normteil zu 3 Rappen');
  assert.strictEqual(n(F.fmtCHF(0.07)), 'CHF 0.07');
  assert.strictEqual(n(F.fmtCHF(0.035)), 'CHF 0.035', 'Kleinteile mit Bruchteil eines Rappens');
  assert.strictEqual(n(F.fmtCHF(0.1 + 0.2)), 'CHF 0.30', 'ohne Rechenrauschen');
  assert.strictEqual(n(F.fmtCHF(97.29)), 'CHF 97.29');
  assert.strictEqual(n(F.fmtCHF(1234.5)), "CHF 1'234.50");
  assert.strictEqual(n(F.fmtPay(97.29)), 'CHF 97.25', 'Rechnungsbetrag auf 5 Rappen');
});

test('Ablauf im Auftrag: der nächste Schritt passt zum Stand', () => {
  global._todayIso = () => '2026-12-07';
  const F = evalPart('js/05-erp-views.js', '// ── ABLAUF DES AUFTRAGS', 'function _orderFlowHtml', '({ _orderFlow })');
  const next = o => F._orderFlow({ id: 1, deliveries: [], ...o }).next?.[1] || null;
  assert.match(next({ status: 'QUOTE' }), /acceptQuotePhase/);
  assert.match(next({ status: 'DRAFT' }), /'CONFIRMED'/);
  assert.match(next({ status: 'CONFIRMED' }), /orderToDelivery/, 'ohne Produktion: anlegen');
  assert.match(next({ status: 'CONFIRMED', deliveries: [{ status: 'DRAFT' }] }), /'PRODUCTION'/, 'geplant: starten');
  const halb = F._orderFlow({ id: 1, status: 'CONFIRMED', deliveries: [{ status: 'READY' }, { status: 'PRODUCTION' }] });
  assert.match(halb.next[1], /'READY'/);
  assert.strictEqual(halb.note, '1 von 2 hergestellt');
  assert.match(next({ status: 'CONFIRMED', deliveries: [{ status: 'READY' }, { status: 'DELIVERED' }] }), /'DELIVERED'/, 'alles hergestellt: liefern');
  assert.match(next({ status: 'DELIVERED' }), /invoice/);
  assert.match(next({ status: 'INVOICED' }), /paid_at/);
  const fertig = F._orderFlow({ id: 1, status: 'INVOICED', paid_at: '2026-12-01', deliveries: [] });
  assert.deepStrictEqual([fertig.next, fertig.done, [...fertig.skip].sort()], [null, 6, [0, 2, 3]], 'ohne Angebot und Produktion: übersprungen');
});

test('Auftragsliste „Als Nächstes“: was ansteht, mit Hinweisen', () => {
  global._todayIso = () => '2026-12-07';
  const F = evalPart('js/05-erp-views.js', '// ── ABLAUF DES AUFTRAGS', 'function _orderFlowHtml', '({ _orderFlow, _orderNext })');
  const nx = o => { const r = F._orderNext({ id: 1, deliveries: [], item_count: 2, prod_items: 2, ...o }, '2026-12-07'); return r && [r.label, r.note, r.tone, ...r.extra]; };
  assert.deepStrictEqual(nx({ status: 'QUOTE', valid_until: '2026-12-20' }), ['Zusage abwarten', '', 'wait']);
  assert.deepStrictEqual(nx({ status: 'QUOTE', valid_until: '2026-12-01' }), ['Nachfassen', 'Angebot abgelaufen', 'warn']);
  assert.deepStrictEqual(nx({ status: 'DRAFT', item_count: 0, prod_items: 0 }), ['Positionen erfassen', '', 'warn']);
  assert.deepStrictEqual(nx({ status: 'DRAFT', design_open: 1 }), ['✓ Auftrag bestätigen', '', '', '📐 1 Konstruktion offen']);
  assert.deepStrictEqual(nx({ status: 'CONFIRMED', design_open: 2 }), ['📐 Konstruieren', '2 Positionen offen', ''], 'zuerst konstruieren');
  assert.deepStrictEqual(nx({ status: 'CONFIRMED' }), ['🔧 Produktion anlegen', '', '']);
  assert.deepStrictEqual(nx({ status: 'CONFIRMED', item_count: 1, prod_items: 0 }), ['🚚 Liefern', 'nichts zu produzieren', '']);
  assert.deepStrictEqual(nx({ status: 'CONFIRMED', deliveries: [{ status: 'DRAFT' }], missing_prod: 1 }),
    ['▶ Produktion starten', 'geplant', '', '⚠ 1 Position fehlt in der Produktion']);
  assert.deepStrictEqual(nx({ status: 'CONFIRMED', deliveries: [{ status: 'READY' }, { status: 'PRODUCTION' }], design_open: 1 }),
    ['⚙ In Produktion', '1 von 2 hergestellt', 'wait', '📐 1 Konstruktion offen']);
  assert.deepStrictEqual(nx({ status: 'CONFIRMED', deliveries: [{ status: 'READY', from_stock: 1 }] }), ['🚚 Liefern', 'aus dem Lager', '']);
  assert.deepStrictEqual(nx({ status: 'DELIVERED' }), ['📄 Rechnung stellen', '', '']);
  assert.deepStrictEqual(nx({ status: 'INVOICED', due_date: '2026-12-31' }), ['Zahlung abwarten', '', 'wait']);
  assert.deepStrictEqual(nx({ status: 'INVOICED', due_date: '2026-12-01' }), ['Zahlung mahnen', '', 'late']);
  assert.deepStrictEqual(nx({ status: 'INVOICED', paid_at: '2026-12-02' }), ['✓ Erledigt', '', 'wait']);
  assert.strictEqual(nx({ status: 'CANCELLED' }), null);

  // Im Auftrag: nichts zu fertigen (nur Konstruktion) → gleich liefern, kein leerer Produktionsauftrag
  const nurKonstr = F._orderFlow({ id: 1, status: 'CONFIRMED', deliveries: [], items: [{ kind: 'design', done_at: '2026-12-01' }] });
  assert.match(nurKonstr.next[1], /'DELIVERED'/);
  assert.deepStrictEqual([nurKonstr.cur, [...nurKonstr.skip].sort()], [4, [0, 2, 3]]);
  // leerer Auftrag: wie bisher
  assert.match(F._orderFlow({ id: 1, status: 'CONFIRMED', deliveries: [], items: [] }).next[1], /orderToDelivery/);
});

test('Dashboard „Zu erledigen“: das Dringende aus allen Bereichen, rot vor gelb vor blau vor grau', () => {
  global.fmtPay = v => 'CHF ' + (+v).toFixed(2);
  global.DELIVERY_ST_LABEL = { DRAFT: 'Geplant', PRODUCTION: 'In Produktion', READY: 'Hergestellt', DELIVERED: 'Geliefert' };
  global._feedbackTitle = t => t;
  const D = evalPart('js/03-dashboard.js', '// ── Bausteine', '// Datenbank: Kennzahlen', '({ _dashTodo })');
  const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv-SE'); };
  const todo = D._dashTodo({
    payments: { receivable: [{ id: 1, number: 'AUF-9', customer_name: 'Muster AG', total: 310, due_date: day(-6) }, { id: 2, number: 'AUF-8', total: 50, due_date: day(10) }],
      payable: [{ id: 3, number: 'EK-1', supplier_name: 'Filament GmbH', total: 99, due_date: day(-1) }] },
    openDeliveries: [{ id: 4, number: 'PRD-14', title: 'Spritzenhalter', status: 'PRODUCTION', delivery_date: day(1) },
      { id: 5, number: 'PRD-15', title: 'Später', status: 'DRAFT', delivery_date: day(9) }],
    lowStock: [{ kind: 'rm', id: 6, name: 'PLA Schwarz', stock_qty: 0.4, min_qty: 2, unit: 'pcs', open_po: null },
      { kind: 'inv', id: 7, name: 'Magnet', stock_qty: 1, min_qty: 5, unit: 'pcs', open_po: { id: 1, number: 'EK-2' } }],
    openQuotes: [{ id: 8, number: 'AUF-10', title: 'Angebot', valid_until: day(2) }],
    openOrders: [{ id: 9, number: 'AUF-11', title: 'Geliefert', status: 'DELIVERED' }],
    inReview: [{ id: 10, name: 'Gehäuse', rev: '3', item_number: '002-prt-001' }],
    checkouts: [{ item_id: 11, item_number: '002-asm-001', name: 'Halterset', since: day(-20) + 'T08:00:00Z', this_pc: true },
      { item_id: 12, item_number: 'X', name: 'Frisch', since: day(-2) + 'T08:00:00Z', this_pc: true }],
  }, [{ kind: 'root', name: 'neu.stl' }]);
  assert.deepStrictEqual(todo.map(t => t.tag), ['ÜBERFÄLLIG', 'ZAHLEN', 'MORGEN', 'ANGEBOT', 'KNAPP', 'RECHNUNG', 'FREIGABE', 'CHECKOUT', 'NEU']);
  assert.ok(!todo.some(t => /Magnet|Später|Frisch|AUF-8/.test(t.title)), 'nachbestellt, nicht bald fällig oder frisch: nicht dabei');
  assert.match(todo[0].sub, /seit 6 Tagen fällig/);
  assert.match(todo.find(t => t.tag === 'KNAPP').onclick, /reorderArticles\(\[\{kind:'rm',id:6\}\]\)/);
});

test('Projekte: Freigabetext, «Geändert vor …», Suche und Filter', () => {
  global._pref = (k, d) => d;
  global._byName = (a, b) => a.name.localeCompare(b.name, 'de');
  global.parseDbDate = d => new Date(String(d).replace(' ', 'T') + 'Z');
  const P = evalPart('js/02-plm-browse.js', '// Suche und Filter über den Projekten', 'async function renderProjectsList()',
    '({ _pjRel, _pjAgo, _pjVisible, _pjSetFilterRaw: f => { _pjFilter = f; }, _pjSetQ: q => { _pjQ = q; } })');
  assert.strictEqual(P._pjRel({ item_count: 0 }).txt, 'Noch keine Artikel');
  assert.deepStrictEqual(P._pjRel({ item_count: 4, released_count: 4 }), { txt: 'Alles freigegeben', pct: 100, all: true });
  assert.strictEqual(P._pjRel({ item_count: 4, released_count: 0 }).txt, 'Noch nichts freigegeben');
  assert.deepStrictEqual(P._pjRel({ item_count: 15, released_count: 9 }), { txt: '9 von 15 freigegeben', pct: 60, all: false });
  const db = ms => new Date(Date.now() - ms).toISOString().slice(0, 19).replace('T', ' ');
  assert.strictEqual(P._pjAgo(null), '—');
  assert.strictEqual(P._pjAgo(db(5000)), 'gerade eben');
  const d = new Date(); d.setDate(d.getDate() - 5); d.setHours(12, 0, 0, 0);
  assert.strictEqual(P._pjAgo(d.toISOString().slice(0, 19).replace('T', ' ')), 'vor 5 Tagen');
  assert.match(P._pjAgo(db(90 * 86400000)), /^am /);
  global.state.projects = [
    { id: 1, number: '001', name: 'Alt', customer_name: 'Kunz AG', item_count: 2, released_count: 2, checkout_count: 0, changed_at: '2026-01-01 08:00:00' },
    { id: 2, number: '002', name: 'Neu', customer_name: null, item_count: 3, released_count: 1, checkout_count: 1, changed_at: '2026-06-01 08:00:00' },
  ];
  assert.deepStrictEqual(P._pjVisible().map(p => p.id), [2, 1], 'zuletzt geänderte zuerst');
  P._pjSetQ('kunz');
  assert.deepStrictEqual(P._pjVisible().map(p => p.id), [1], 'Kunde ist durchsuchbar');
  P._pjSetQ('');
  P._pjSetFilterRaw('checkout');
  assert.deepStrictEqual(P._pjVisible().map(p => p.id), [2]);
  P._pjSetFilterRaw('open');
  assert.deepStrictEqual(P._pjVisible().map(p => p.id), [2], 'nicht alles freigegeben');
});

// Alle Skripte teilen einen globalen Bereich: Ein zweites `const x` in einer anderen
// Datei ist ein SyntaxError und legt die ganze zweite Datei lahm (z. B. Benutzer oben weg)
test('Frontend: kein globaler Name (const/let/class) in zwei Skripten', () => {
  const files = [...read('index.html').matchAll(/<script src="([^"]+)"/g)].map(m => m[1]).filter(f => !/^https?:/.test(f));
  const seen = {};
  for (const f of files) {
    for (const m of read(f).matchAll(/^(?:const|let|class)\s+([A-Za-z_$][\w$]*)/gm)) (seen[m[1]] ??= []).push(f);
  }
  assert.deepStrictEqual(Object.entries(seen).filter(([, v]) => v.length > 1).map(([k, v]) => `${k}: ${v.join(', ')}`), []);
});

// Alle Skripte so laden, wie der Browser sie lädt: der Reihe nach in einem
// gemeinsamen globalen Bereich. Fällt eine Datei beim Laden um (Syntaxfehler,
// doppelter Name, fehlende Funktion beim Start), fehlt im Browser alles aus ihr —
// z. B. „Wer ist dran?“, der Name oben und die Einstellungen.
function loadFrontend(override = {}) {
  const vm = require('node:vm');
  const el = () => ({ style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    setAttribute() {}, getAttribute: () => null, addEventListener() {}, appendChild() {}, querySelector: () => null, querySelectorAll: () => [] });
  const store = {};
  const ctx = {
    console: { ...console, log() {}, info() {} },   // Ausgaben beim Laden stören den Testbericht nicht
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: () => 0,
    URL, URLSearchParams, TextEncoder, TextDecoder, Blob, FormData,
    document: { ...el(), getElementById: () => null, createElement: el, body: el(), head: el(), documentElement: el(), readyState: 'loading' },
    navigator: { language: 'de-CH', userAgent: 'node' }, location: { hash: '', search: '', pathname: '/', href: 'http://localhost/' },
    history: { pushState() {}, replaceState() {} },
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    fetch: () => new Promise(() => {}), matchMedia: () => ({ matches: false, addEventListener() {} }),
    MutationObserver: class { observe() {} disconnect() {} }, ResizeObserver: class { observe() {} disconnect() {} },
    IntersectionObserver: class { observe() {} disconnect() {} },
    addEventListener() {}, removeEventListener() {}, getComputedStyle: () => ({ getPropertyValue: () => '' }),
  };
  ctx.window = ctx.self = ctx.globalThis = ctx;
  vm.createContext(ctx);
  const files = [...read('index.html').matchAll(/<script src="([^"]+)"/g)].map(m => m[1]).filter(f => !/^https?:/.test(f));
  const errors = [];
  for (const f of files) {
    try { vm.runInContext(override[f] ?? read(f), ctx, { filename: f }); }
    catch (e) { errors.push(`${f}: ${e.message}`); }
  }
  return { ctx, files, errors };
}

test('Frontend: alle Skripte laden zusammen ohne Fehler', () => {
  const { files, errors } = loadFrontend();
  assert.ok(files.length > 15, 'Skripte aus index.html gefunden');
  assert.deepStrictEqual(errors, []);
});

test('Frontend-Ladetest erkennt eine Datei, die beim Laden umfällt', () => {
  // Gegenprobe mit dem Fehler, der „Wer ist dran?“ lahmgelegt hat: ein globaler Name doppelt
  const f = 'js/16-benutzer.js';
  const { errors } = loadFrontend({ [f]: 'const _byName = 1;\n' + read(f) });
  assert.strictEqual(errors.length, 1);
  assert.match(errors[0], /16-benutzer\.js: .*_byName/);
});

test('Frontend: jede Funktion, die index.html per onclick/onchange aufruft, gibt es', () => {
  const { ctx } = loadFrontend();
  const html = read('index.html').replace(/<script[\s\S]*?<\/script>/g, '');
  const called = new Set();
  for (const m of html.matchAll(/\son[a-z]+="([^"]*)"/g)) {
    for (const c of m[1].matchAll(/(?:^|[^.\w$])([A-Za-z_$][\w$]*)\s*\(/g)) called.add(c[1]);
  }
  const builtin = new Set(['if', 'return', 'event', 'confirm', 'alert', 'parseInt', 'parseFloat', 'Number', 'String', 'setTimeout', 'function']);
  // typeof im Kontext: sieht wie der Browser auch globale const/let
  const isFn = n => require('node:vm').runInContext(`typeof ${n}`, ctx) === 'function';
  const missing = [...called].filter(n => !builtin.has(n) && !isFn(n));
  assert.ok(called.size > 20, 'Aufrufe in index.html gefunden');
  assert.deepStrictEqual(missing, []);
});

test('Erinnerung: Zeilen mit Tag, Änderungen und Vorschlägen, Namen escaped', () => {
  const { ctx } = loadFrontend();
  const vm = require('node:vm');
  ctx._days = [{ date: '2026-12-07', changes: 3, targets: [
    { kind: 'item', id: 5, number: 'P-1', name: '<b>Halter</b>', item_type: 'prt', changes: 2 },
    { kind: 'project', id: 2, number: 'PRJ-2', name: 'Anlage', changes: 1 }] },
    { date: '2026-12-08', changes: 1, targets: [] }];
  const h = vm.runInContext('_trmRows(_days)', ctx);
  assert.strictEqual((h.match(/class="trm-row"/g) || []).length, 2);
  assert.match(h, /07\.12\./);
  assert.match(h, /3 Änderungen/);
  assert.match(h, /1 Änderung</);
  assert.ok(!h.includes('<b>Halter'), 'Name escaped');
  assert.match(h, /P-1 &lt;b&gt;Halter/);
  assert.match(h, /📁 PRJ-2 Anlage/);
  assert.match(h, /_trmFill\(1\)/);
  assert.match(h, /_trmSkip\(0\)/);
});

test('Datenblatt: PDF-Vorschau nur bei Dokumenten, mehrere zur Auswahl', () => {
  const { ctx } = loadFrontend();
  const vm = require('node:vm');
  ctx._pdfs = [{ id: 7, original_name: 'a.pdf' }, { id: 8, original_name: 'b "x".PDF' }];
  const h = vm.runInContext("_pdfPreview('sheet1', _pdfs)", ctx);
  assert.match(h, /<iframe id="pdf-sheet1" class="pdf-preview" src="\/api\/datasets\/7\/view"/);
  assert.match(h, /<option value="\/api\/datasets\/8\/view">b &quot;x&quot;\.PDF<\/option>/);
  assert.strictEqual(vm.runInContext("_pdfPreview('sheet1', [_pdfs[0]])", ctx).includes('<select'), false, 'eine Datei: keine Auswahl');
  assert.strictEqual(vm.runInContext("_pdfPreview('s', [])", ctx), '');
  assert.strictEqual(vm.runInContext("['x.pdf','x.PDF','x.step','pdf'].map(n => _isPdf({ original_name: n })).join()", ctx), 'true,true,false,false');
  // Nur Dokumente: Teile behalten die 3D-Vorschau
  const src = read('js/02-plm-browse.js');
  assert.match(src, /item\.item_type === 'doc'\s*\n?\s*\? _pdfPreview\(/);
});

// ── Hilfe im Programm (21-hilfe.js) ───────────────────────────
const HELP = evalPart('js/21-hilfe.js', 'function _helpDocs(', '// ── Anzeige', '({ helpMarkdown, _helpSlug, HELP_ANCHOR_OF_VIEW })');
const ROOT = path.join(__dirname, '..', '..');

test('Hilfe: Markdown — Überschriften mit Anker wie GitHub, Listen, Tabellen, Code', () => {
  const { html, headings } = HELP.helpMarkdown([
    '# Titel', '## 6. PLM — Projekte & Items', '## Doppelt', '## Doppelt',
    'Ein **fett über', 'zwei Zeilen** und `<code>` und <b>kein HTML</b>.', '',
    '- eins', '  weiter', '  - verschachtelt', '- zwei', '',
    '3. drei', '', '| A | B |', '|---|---|', '| `x` | [Link](#titel) |', '',
    '> Zitat', '', '```', '<pre> bleibt', '```', '[Extern](https://example.com) [Readme](README.md#x)',
  ].join('\n'));
  assert.deepStrictEqual(headings.map(h => h.id), ['titel', '6-plm--projekte--items', 'doppelt', 'doppelt-1']);
  assert.match(html, /<strong>fett über zwei Zeilen<\/strong>/);
  assert.match(html, /<code>&lt;code&gt;<\/code>/);
  assert.match(html, /&lt;b&gt;kein HTML&lt;\/b&gt;/, 'HTML wird angezeigt, nicht ausgeführt');
  assert.match(html, /<ul><li>eins weiter\s*<ul><li>verschachtelt<\/li><\/ul><\/li><li>zwei<\/li><\/ul>/);
  assert.match(html, /<ol start="3"><li>drei<\/li><\/ol>/);
  assert.match(html, /<th>A<\/th><th>B<\/th>.*<td><code>x<\/code><\/td><td><a href="#titel" data-help-doc="" data-help-anchor="titel">Link<\/a><\/td>/s);
  assert.match(html, /<blockquote><p>Zitat<\/p><\/blockquote>/);
  assert.match(html, /<pre><code>&lt;pre&gt; bleibt<\/code><\/pre>/);
  assert.match(html, /<a href="https:\/\/example\.com" target="_blank" rel="noopener">Extern<\/a>/);
  assert.ok(!/README/.test(html.replace(/>Readme</, '')), 'Links auf Dateien ausserhalb der Hilfe bleiben Text');
});

test('Hilfe: alle Links und Kapitel zu den Ansichten zeigen auf eine Überschrift', () => {
  const docs = {};
  for (const f of ['HANDBUCH.md', 'SCHNELLSTART.md', 'QUICKSTART.md']) docs[f] = HELP.helpMarkdown(fs.readFileSync(path.join(ROOT, f), 'utf8'));
  const ids = f => new Set(docs[f].headings.map(h => h.id));
  const bad = [];
  for (const [f, d] of Object.entries(docs)) {
    for (const [, doc, a] of d.html.matchAll(/data-help-doc="([^"]*)" data-help-anchor="([^"]*)"/g))
      if (a && !ids(doc || f).has(a)) bad.push(`${f} → ${doc || f}#${a}`);
    const text = d.html.replace(/<pre>[\s\S]*?<\/pre>|<code>[\s\S]*?<\/code>/g, '');
    if (/\*\*|`/.test(text)) bad.push(`${f}: Markdown-Reste`);
  }
  for (const [view, a] of Object.entries(HELP.HELP_ANCHOR_OF_VIEW)) if (!ids('HANDBUCH.md').has(a)) bad.push(`Ansicht ${view} → #${a}`);
  assert.deepStrictEqual(bad, []);
});

test('Auftragsposition: Marge folgt Preis und Rabatt im Dialog', () => {
  const { _liMargin } = evalPart('js/07-erp-crud.js', 'function _liMargin(', 'async function _doCalcLiCost(', '({ _liMargin })');
  // Marge in % vom Preis (nach Rabatten), wie Rechner und Nachkalkulation
  assert.deepStrictEqual(_liMargin('20', '0', 10), { margin: 10, pct: 50 });
  assert.deepStrictEqual(_liMargin('20', '10', 10), { margin: 8, pct: 8 / 18 * 100 }, 'nach Positionsrabatt, wie in der Liste');
  assert.deepStrictEqual(_liMargin('20', '0', 10, 50), { margin: 0, pct: 0 }, 'auch nach dem Rabatt des Auftrags');
  assert.ok(_liMargin('8', '', 10).margin < 0);
  assert.strictEqual(_liMargin('20', '0', 0), null, 'ohne Herstellkosten keine Marge');
  assert.strictEqual(_liMargin('', '0', 10), null, 'ohne Preis keine Marge');
  // Preis und Rabatt rechnen beim Tippen neu
  const html = read('index.html');
  for (const id of ['li-price', 'li-disc', 'li-qty', 'li-grams', 'li-external', 'li-markup']) assert.match(html, new RegExp(`id="${id}"[^>]*oninput="_calcLiCost\\(\\)"`), id);
});

test('Offertenrechner im Positionsdialog: Herkunft, Vorschlag, Marge, Artikelpreis', () => {
  installGlobals();
  global.state.settings = { calc_min_margin_pct: '20' };
  const { _liCalcHtml } = evalPart('js/07-erp-crud.js', 'function _liMargin(', 'function clearLinkedItem(', '({ _liCalcHtml })');
  const c = {
    inputs: { grams: 50, price_per_g: 0.025, print_h: 2, machine_rate: 1.5, scrap_pct: 10, work_h: 0.1, setup_h: 1, labor_rate: 40, markup_pct: 50 },
    sources: { grams: 'print', print_h: 'print', price_per_g: { source: 'purchase', date: '2026-12-01' }, machine_rate: { label: 'P1S' },
      labor_rate: { source: 'user', label: 'Anna' }, std_parts: { count: 0, unpriced: 0 }, missing_parts: 0 },
    result: { qty: 10, total: 128.75, per_piece: 12.875,
      lines: { material: 1.25, machine: 3, scrap: 0.43, work: 4, setup: 4, std_parts: 0, external: 0.2 } },
    suggested_price: 19.5, item_price: 18, locked: false,
  };
  const pos = { item_id: 5, unit_price: '19.5', discount_pct: 0 };
  const html = _liCalcHtml(c, {}, pos);
  assert.match(html, /50\.0 g aus \.3mf × CHF 25\.00\/kg · Einkauf 2026-12-01/, 'Gramm aus der .3mf, Preis aus dem Einkauf');
  assert.match(html, /\(P1S\)/);
  assert.match(html, /0\.10 h × CHF 40\.00\/h \(Anna\)/, 'Satz des Benutzers');
  assert.match(html, /1\.00 h × CHF 40\.00\/h ÷ 10 Stk/, 'Rüsten auf die Menge verteilt');
  assert.match(html, /Vorschlag \/ Stk[\s\S]*CHF 19\.50[\s\S]*✓/, 'Preis = Vorschlag: kein Knopf');
  assert.match(html, /Marge \/ Stk[\s\S]*color:var\(--t2\)">CHF 6\.63 \(34 %\)/);
  assert.match(html, /Artikelpreis: <span[^>]*>CHF 18\.00[\s\S]*li-save-item-price/, 'anderer Preis: als Artikelpreis speichern');
  // Anderer Preis: Knopf zum Übernehmen, Marge unter dem Minimum gelb
  const low = _liCalcHtml(c, {}, { ...pos, unit_price: '15' });
  assert.match(low, /set\('li-price','19\.50'\)/);
  assert.match(low, /color:var\(--amber\)">CHF 2\.13 \(14 %\)/);
  // Ohne Satz für die Person (nicht Admin): nur die Stunden
  const hidden = _liCalcHtml({ ...c, inputs: { ...c.inputs, labor_rate: null }, sources: { ...c.sources, labor_rate: { source: 'user', hidden: true } } }, {}, pos);
  assert.match(hidden, /0\.10 h<\/span>|\(0\.10 h\)/);
  assert.doesNotMatch(hidden, /CHF 40\.00\/h/);
  // Festgehalten
  assert.match(_liCalcHtml({ ...c, locked: true, calc: { created_at: '2026-12-20 10:00:00' } }, {}, pos), /🔒 Kalkulation vom 2026-12-20 steht fest/);
  // Nichts zu rechnen
  assert.strictEqual(_liCalcHtml({ ...c, result: { qty: 1, total: 0, per_piece: null, lines: {} }, inputs: { grams: 0, print_h: 0 },
    sources: { std_parts: null, missing_parts: 0 } }, {}, pos), '');
});

test('Aufträge nach Stand: Gruppen und das Dringendste oben', () => {
  const A = evalPart('js/05-erp-views.js', 'const _ORDER_GROUPS', 'const _ORDER_SORT_COLS',
    '({ _ORDER_GROUPS, _orderGroupOf, _orderDeadline, _orderGroupSort })');
  const today = '2026-06-15';
  assert.deepStrictEqual(['QUOTE', 'DRAFT', 'CONFIRMED', 'DELIVERED', 'DECLINED', 'CANCELLED'].map(status => A._orderGroupOf({ status })),
    ['quote', 'work', 'work', 'bill', 'closed', 'closed']);
  assert.strictEqual(A._orderGroupOf({ status: 'INVOICED' }), 'pay');
  assert.strictEqual(A._orderGroupOf({ status: 'INVOICED', paid_at: '2026-06-01' }), 'done');
  assert.deepStrictEqual(A._orderGroupOf && A._ORDER_GROUPS.map(g => g.key), ['work', 'bill', 'pay', 'quote', 'done', 'closed'], 'was zu tun ist zuerst');
  // Termin je Stand
  assert.deepStrictEqual(A._orderDeadline({ status: 'CONFIRMED', delivery_date: '2026-07-01' }), { date: '2026-07-01', kind: 'delivery' });
  assert.deepStrictEqual(A._orderDeadline({ status: 'QUOTE', valid_until: '2026-06-30' }), { date: '2026-06-30', kind: 'valid' });
  assert.deepStrictEqual(A._orderDeadline({ status: 'INVOICED', due_date: '2026-06-20' }), { date: '2026-06-20', kind: 'due' });
  assert.strictEqual(A._orderDeadline({ status: 'CANCELLED' }), null);
  const order = (g, list) => list.slice().sort(A._orderGroupSort(g, today)).map(o => o.number);
  // In Arbeit: nach Liefertermin, ohne Termin zuletzt, sonst neuste Nummer zuerst
  assert.deepStrictEqual(order('work', [
    { number: 'A-1' }, { number: 'A-2', delivery_date: '2026-08-01' }, { number: 'A-3', delivery_date: '2026-06-01' }, { number: 'A-4' }]),
    ['A-3', 'A-2', 'A-4', 'A-1']);
  // Angebote: gültige nach Ablauf, abgelaufene zuletzt (zuletzt abgelaufene zuerst)
  assert.deepStrictEqual(order('quote', [
    { number: 'Q-1', valid_until: '2026-05-01' }, { number: 'Q-2', valid_until: '2026-07-01' },
    { number: 'Q-3', valid_until: '2026-06-20' }, { number: 'Q-4', valid_until: '2026-06-10' }]),
    ['Q-3', 'Q-2', 'Q-4', 'Q-1']);
  // Zahlung offen: nach Fälligkeit (überfällige stehen so automatisch oben)
  assert.deepStrictEqual(order('pay', [{ number: 'R-1', due_date: '2026-07-01' }, { number: 'R-2', due_date: '2026-06-01' }]), ['R-2', 'R-1']);
  assert.deepStrictEqual(order('done', [{ number: 'D-1', paid_at: '2026-01-01' }, { number: 'D-2', paid_at: '2026-03-01' }]), ['D-2', 'D-1']);
});

test('Produktion: geslicte 3MF auf die Stückzahl umrechnen', () => {
  const P = evalPart('js/09-production.js', 'let _dimAct =', '// Gramm pro Filament', '({ _dimSliceScale })');
  const slice = { print_h: 6.5, filament_g: 184, objects: 8, filaments: [{ type: 'PLA', color: 'Weiss', grams: 150 }, { type: 'PLA', color: 'Rot', grams: 34 }] };
  assert.deepStrictEqual(P._dimSliceScale(slice, 40), { print_h: 32.5, filament_g: 920, filaments: [{ type: 'PLA', color: 'Weiss', grams: 750 }, { type: 'PLA', color: 'Rot', grams: 170 }] });
  assert.deepStrictEqual(P._dimSliceScale(slice, 4).print_h, 3.25, 'halbe Platte');
  assert.deepStrictEqual(P._dimSliceScale({ print_h: 2, filament_g: 30, objects: null }, 3), { print_h: 6, filament_g: 90, filaments: [] }, 'ohne Teilezahl: Datei = 1 Stück');
  // Felder im Dialog, Menge rechnet mit
  const html = read('index.html');
  for (const id of ['dim-act-print', 'dim-act-fil', 'dim-act-work']) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.match(html, /id="dim-qty"[^>]*oninput="_dimQtyChanged\(\)"/);
});

test('Bilder beim Hochladen: Zielgrösse, neuer Name, Original behalten, überall gefragt', () => {
  const B = evalPart('js/23-bilder.js', 'const _IMG_MAX_EDGE', 'async function _imgCompress(',
    '({ _imgCompressible, _imgTargetSize, _imgNewName, _imgKeepCompressed })');
  assert.deepStrictEqual(B._imgTargetSize(4000, 3000), { w: 2500, h: 1875 }, 'längste Kante 2500');
  assert.deepStrictEqual(B._imgTargetSize(3000, 6000), { w: 1250, h: 2500 }, 'hochkant');
  assert.deepStrictEqual(B._imgTargetSize(800, 600), { w: 800, h: 600 }, 'nie vergrössern');
  assert.strictEqual(B._imgNewName('Foto.HEIC.png', 'image/jpeg'), 'Foto.HEIC.jpg');
  assert.strictEqual(B._imgNewName('logo.webp', 'image/png'), 'logo.png');
  assert.strictEqual(B._imgNewName('ohne', 'image/jpeg'), 'ohne.jpg');
  assert.ok(B._imgCompressible({ name: 'a.JPG', type: '' }) && B._imgCompressible({ name: 'x', type: 'image/webp' }));
  assert.ok(!B._imgCompressible({ name: 'a.gif', type: 'image/gif' }) && !B._imgCompressible({ name: 'a.svg', type: 'image/svg+xml' })
    && !B._imgCompressible({ name: 'a.pdf', type: 'application/pdf' }), 'GIF, SVG, PDF bleiben, wie sie sind');
  assert.ok(!B._imgKeepCompressed(100, 95, false), 'kaum kleiner: Original');
  assert.ok(B._imgKeepCompressed(100, 50, false));
  assert.ok(B._imgKeepCompressed(100, 99, true), 'verkleinert und kleiner: komprimiert');
  // Geladen und an allen Upload-Stellen gefragt
  assert.match(read('index.html'), /<script src="js\/23-bilder\.js"><\/script>/);
  const asks = (file, fn) => {
    const src = read(file);
    const a = src.indexOf(fn);
    assert.ok(a >= 0, fn);
    assert.match(src.slice(a, a + 400), /prepareImageUploads\(/, `${fn} fragt nach`);
  };
  asks('js/06-plm-crud.js', 'async function doUpload(');
  asks('js/02-plm-browse.js', 'async function uploadDocs(');
  asks('js/13-normteile-einkauf.js', 'async function uploadNtFiles(');
  asks('js/13-normteile-einkauf.js', 'async function uploadPoFiles(');
  assert.match(read('js/13-normteile-einkauf.js'), /prepareImageUploads\(document\.getElementById\('rcv-files'\)/, 'Wareneingang');
});

test('Kennzahlen „Auf einen Blick“: rot vor gelb vor blau vor grün, nur was auffällt', () => {
  const K = evalPart('js/22-kennzahlen.js', 'const _kpiChf', 'async function renderKpi(', '({ _kpiSignals })');
  const base = () => ({
    result: { revenue: 10000, purchases: 2000, gross: 8000, gross_pct: 80, labor: 3000, operating: 5000 },
    previous: { revenue: 8000 },
    money: { receivable_overdue: 0, receivable_overdue_count: 0, payable_overdue: 0 },
    sales: { to_invoice: { count: 0, value: 0 }, backlog: 0, backlog_months: null, open_quotes: { expired: 0 } },
    customers: { active: 4, top_share: 30 },
    time: { hours: 100, billable_pct: 70 },
  });
  // Läuft gut: Umsatz über Vorjahr, guter Rohertrag
  assert.deepStrictEqual(K._kpiSignals(base()).map(s => s.sev), ['good', 'good']);

  const d = base();
  d.result.operating = -500;
  d.previous.revenue = 20000;
  d.money = { receivable_overdue: 1200, receivable_overdue_count: 3, payable_overdue: 90 };
  d.customers.top_share = 62;
  d.sales = { to_invoice: { count: 2, value: 800 }, backlog: 500, backlog_months: 0.6, open_quotes: { expired: 1 } };
  d.time.billable_pct = 35;
  const sig = K._kpiSignals(d);
  assert.deepStrictEqual(sig.map(s => s.sev), ['bad', 'bad', 'warn', 'warn', 'warn', 'warn', 'warn', 'info', 'info']);
  assert.match(sig[0].text, /Ergebnis nach Arbeitszeit negativ/);
  assert.match(sig[1].text, /Kundenrechnungen überfällig \(3\)/);
  assert.ok(sig.some(s => /Klumpenrisiko/.test(s.text) && /62/.test(s.text)));
  assert.ok(sig.some(s => /-50 % unter Vorjahr/.test(s.text)));
  assert.ok(!sig.some(s => /Rohertrag/.test(s.text)), 'kein Lob bei negativem Ergebnis');

  // Ein einziger Kunde; ohne Vorjahr kein Vergleich; wenig Stunden: keine Quote
  const one = base();
  one.customers = { active: 1, top_share: 100 };
  one.previous = null;
  one.time = { hours: 3, billable_pct: 0 };
  assert.deepStrictEqual(K._kpiSignals(one).map(s => s.text), ['Der ganze Umsatz kommt von einem Kunden', 'Rohertrag 80 % vom Umsatz']);
});

test('Kennzahlen: Reiter neben dem Dashboard nur für Admins, mit Hilfe-Anker', () => {
  const ui = read('js/08-ui-api.js');
  assert.match(ui, /dashboard: \[\['dashboard', _t\('Übersicht'\)\], \['kpi', _t\('Kennzahlen'\)\]\]/);
  assert.match(ui, /ADMIN_ONLY_VIEWS = new Set\(\['erplog', 'kpi'\]\)/);
  assert.match(read('js/01-core.js'), /v === 'kpi'\) await renderKpi\(\)/);
  assert.match(read('index.html'), /<script src="js\/22-kennzahlen.js"><\/script>/);
});

test('Auftrag: Hinweis „nicht freigegeben“ mit Link zu jedem Teil, ohne Teile nichts', () => {
  global.PLM_ST_LABEL = { DFT: 'Entwurf', REV: 'In Review' };
  const { _orderUnreleasedHint } = evalPart('js/05-erp-views.js', 'function _orderUnreleasedHint', '// Fehlende Positionen nachtragen', '({ _orderUnreleasedHint })');
  assert.strictEqual(_orderUnreleasedHint({ unreleased: [] }), '');
  assert.strictEqual(_orderUnreleasedHint({}), '');
  const h = _orderUnreleasedHint({ unreleased: [
    { item_id: 5, item_number: '001-prt-001', name: 'Lasche', rev: '1', status: 'DFT' },
    { item_id: 6, item_number: '001-asm-001', name: 'Halterung', rev: '2', status: 'REV' }] });
  assert.match(h, /2 Teile sind nicht freigegeben/);
  assert.match(h, /onclick="gotoPlmItem\(5\)"[^>]*>001-prt-001</, 'Klick öffnet das Teil zum Freigeben');
  assert.match(h, /rev2 In Review/);
  assert.match(_orderUnreleasedHint({ unreleased: [{ item_id: 5, item_number: 'X', rev: '1', status: 'DFT' }] }), /1 Teil ist nicht freigegeben/);
});
