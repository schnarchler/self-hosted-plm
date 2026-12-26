// ── BEFEHLSZEILE ──────────────────────────────────────────────
// Kürzel im Suchfeld, wie die Transaktionscodes in SAP:
//   AU        öffnet die Aufträge
//   AU 15     öffnet den Auftrag …-015 (auch „AU 2026-15“ oder die volle Nummer)
//   AU+       legt einen neuen Auftrag an
//   /         listet alle Befehle, „/au“ filtert sie; „/AU 15“ geht auch
// Solange ein Befehl erkannt ist, zeigt eine Liste unter dem Feld, was Enter
// tut, und die Suche während des Tippens pausiert. Der letzte Eintrag sucht
// stattdessen normal nach dem Text — falls „KU 12“ doch ein Suchwort war.
// Alles andere (Suchwörter, Kurzcodes, Scanner) läuft wie bisher.
//
// Kürzel aus genau zwei Buchstaben, damit sie keine Kurzcodes (3–6 Zeichen)
// verdecken. „PA“, „PC“, „PE“ … bleiben frei: das sind Werkstoffe.

// Eine Funktion statt einer Konstante: _t() übersetzt beim Aufruf
function _cmdList() {
  return [
    { code: 'DB', label: _t('Dashboard'), view: 'dashboard' },
    { code: 'KZ', label: _t('Kennzahlen'), view: 'kpi', admin: true },
    { code: 'PR', label: _t('Projekte'), view: 'projects', find: 'project', one: _t('Projekt'),
      create: [_t('Neues Projekt'), () => openNewProjectModal()] },
    { code: 'TE', label: _t('Teile'), view: 'parts', find: 'item', one: _t('Teil'),
      create: [_t('Neues Teil'), () => openItemModal(null, null, 'prt')] },
    { code: 'NT', label: _t('Normteile'), view: 'normteile',
      create: [_t('Neues Normteil'), () => openNormteilModal()] },
    { code: 'AE', alias: ['ÄN'], label: _t('Änderungen'), view: 'ecr', find: 'ecr', one: _t('Änderungsantrag'),
      create: [_t('Neuer Änderungsantrag'), () => openEcrModal()] },
    { code: 'KU', label: _t('Kunden'), view: 'customers', find: 'customer', one: _t('Kunde'),
      create: [_t('Neuer Kunde'), () => openCustomerModal()] },
    { code: 'LA', label: _t('Lager'), view: 'inventory',
      create: [_t('Neuer Lagerartikel'), () => openInventoryModal()] },
    { code: 'RM', label: _t('Rohmaterial'), view: 'rawmaterials',
      create: [_t('Neues Rohmaterial'), () => openRawMatModal()] },
    { code: 'AU', label: _t('Aufträge'), view: 'orders', find: 'order', one: _t('Auftrag'),
      create: [_t('Neuer Auftrag'), () => openOrderModal()] },
    { code: 'AN', label: _t('Angebote'), view: 'orders', find: 'order', one: _t('Angebot'),
      create: [_t('Neues Angebot'), () => openOrderModal(null, { status: 'QUOTE' })] },
    { code: 'KO', label: _t('Konstruktion'), view: 'designplan' },
    { code: 'KA', label: _t('Kalkulation'), view: 'profit' },
    { code: 'PD', label: _t('Produktion'), view: 'deliveries', find: 'delivery', one: _t('Produktionsauftrag'),
      create: [_t('Neuer Produktionsauftrag'), () => openDeliveryModal()] },
    { code: 'EK', label: _t('Einkauf'), view: 'purchasing', tab: 'orders', find: 'po', one: _t('Bestellung'),
      create: [_t('Neue Bestellung'), () => openPoModal()] },
    { code: 'LF', label: _t('Lieferanten'), view: 'purchasing', tab: 'suppliers', find: 'supplier', one: _t('Lieferant'),
      create: [_t('Neuer Lieferant'), () => openSupplierModal()] },
    { code: 'HI', label: _t('Historie'), view: 'changelog' },
    { code: 'ES', label: _t('Einstellungen'), view: 'settings' },
    { code: 'SU', label: _t('Suche'), view: 'search' },
    { code: 'HB', label: _t('Handbuch'), run: () => openHelp() },
  ].filter(c => !c.admin || isAdmin());
}

// Beleg öffnen, den /api/lookup gefunden hat
const CMD_OPEN = {
  project:  m => gotoView('projects').then(() => openProject(m.id)),
  item:     m => openProjectAndItem(m.project_id, m.id, m.revision_id || undefined),
  ecr:      m => gotoView('ecr').then(() => openEcrDetail(m.id)),
  customer: m => gotoView('customers').then(() => openCustomerDetail(m.id)),
  order:    m => gotoView('orders').then(() => openOrderDetail(m.id)),
  delivery: m => gotoView('deliveries').then(() => openDeliveryDetail(m.id)),
  po:       m => gotoView('purchasing').then(() => openPoDetail(m.id)),
  supplier: m => gotoView('purchasing').then(() => openSupplierDetail(m.id)),
};

// „AU“, „au 15“, „/AU+“, „AU +“ → { cmd, create, arg } — sonst null
function _cmdParse(raw) {
  const m = String(raw || '').trim().match(/^\/?(\p{L}{2})(?:\s*(\+)|\s+(.+))?$/u);
  if (!m) return null;
  const code = m[1].toUpperCase();
  const cmd = _cmdList().find(c => c.code === code || (c.alias || []).includes(code));
  if (!cmd) return null;
  const arg = (m[3] || '').trim();
  if (m[2] && !cmd.create) return null;
  // Eine Nummer gibt es nur, wo man Belege über sie findet; die Suche nimmt jedes Wort
  if (arg && !cmd.find && cmd.view !== 'search') return null;
  return { cmd, create: !!m[2], arg };
}

// Einträge der Liste unter dem Suchfeld; leer = kein Befehl, normale Suche
function _cmdEntries(raw) {
  const s = String(raw || '').trim();
  const p = _cmdParse(s);
  if (!p && s.startsWith('/')) {
    const f = s.slice(1).trim().toLowerCase();
    return _cmdList()
      // Kürzel oder ein Wort im Namen beginnt so: „/a“ → AE, AU, AN; „/lief“ → LF
      .filter(c => !f || c.code.toLowerCase().startsWith(f) || c.label.toLowerCase().split(/\s+/).some(w => w.startsWith(f)))
      .map(c => ({ code: c.code, text: c.label, extra: c.create ? c.code + '+' : '', run: () => _cmdGo(c) }));
  }
  if (!p) return [];
  const { cmd, create, arg } = p;
  const out = [];
  if (create) out.push({ code: cmd.code + '+', text: cmd.create[0], run: () => _cmdCreate(cmd) });
  else if (arg && cmd.view === 'search') return [{ code: cmd.code, text: _t('Suchen nach „{q}“', { q: arg }), search: arg }];
  else if (arg) out.push({ code: cmd.code, text: _t('{what} {q} öffnen', { what: cmd.one, q: arg }), run: () => _cmdOpen(cmd, arg) });
  else {
    out.push({ code: cmd.code, text: _t('{name} öffnen', { name: cmd.label }), run: () => _cmdGo(cmd) });
    if (cmd.create) out.push({ code: cmd.code + '+', text: cmd.create[0], run: () => _cmdCreate(cmd) });
  }
  out.push({ code: '', text: _t('Stattdessen suchen nach „{q}“', { q: s }), search: s });
  return out;
}

function _cmdGo(cmd) {
  if (cmd.run) return cmd.run();
  if (cmd.tab) _setPurchasingTab(cmd.tab, false);
  return gotoView(cmd.view);
}
async function _cmdCreate(cmd) {
  await _cmdGo(cmd);   // erst in die Liste: nach dem Speichern frischt sie sich auf
  return cmd.create[1]();
}
async function _cmdOpen(cmd, arg) {
  let r = null;
  try { r = await api('/api/lookup?' + new URLSearchParams({ type: cmd.find, q: arg })); } catch { return; }
  if (cmd.tab) _setPurchasingTab(cmd.tab, false);
  if (r.match) return CMD_OPEN[cmd.find](r.match);
  // Nicht gefunden: normal nach der Nummer suchen, das zeigt Ähnliches
  toast(_t('{what} „{q}“ nicht gefunden', { what: cmd.one, q: arg }), 'err');
  const inp = document.getElementById('globalSearch');
  if (inp) inp.value = arg;
  _showSearch(arg);
}

// ── Liste unter dem Suchfeld ──
const _cmd = { items: [], sel: 0 };

function _cmdPal() {
  let el = document.getElementById('cmd-pal');
  if (!el) {
    el = document.createElement('div');
    el.id = 'cmd-pal';
    el.className = 'cmd-pal';
    // mousedown statt click: das Suchfeld behält den Fokus und schliesst die Liste nicht vorher
    el.addEventListener('mousedown', e => {
      e.preventDefault();
      const row = e.target.closest('[data-i]');
      if (row) _cmdRun(_cmd.items[+row.dataset.i]);
    });
    document.querySelector('.tb-search')?.appendChild(el);
  }
  return el;
}

function _cmdRender() {
  const el = _cmdPal();
  if (!_cmd.items.length) { el.style.display = 'none'; return; }
  el.innerHTML = _cmd.items.map((x, i) => `<div class="cmd-row${i === _cmd.sel ? ' active' : ''}" data-i="${i}">
      <span class="cmd-code">${x.search ? '🔍' : esc(x.code)}</span><span class="cmd-text">${esc(x.text)}</span>
      ${x.extra ? `<span class="cmd-extra">${esc(x.extra)}</span>` : ''}</div>`).join('')
    + `<div class="cmd-foot">${_t('↑↓ wählen · Enter ausführen · Esc schliessen · / zeigt alle Befehle')}</div>`;
  el.style.display = 'block';
  el.querySelector('.cmd-row.active')?.scrollIntoView({ block: 'nearest' });
}

function _cmdClose() {
  _cmd.items = [];
  const el = document.getElementById('cmd-pal');
  if (el) el.style.display = 'none';
}

// oninput des Suchfelds: Befehl erkannt → Liste, sonst Suche wie bisher
function _cmdInput(v) {
  _cmd.items = _cmdEntries(v);
  _cmd.sel = 0;
  if (_cmd.items.length) { clearTimeout(searchTimer); _cmdRender(); return; }
  _cmdClose();
  onSearch(v);
}

// onkeydown des Suchfelds
function _cmdKeydown(e) {
  const n = _cmd.items.length;
  if (n && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    e.preventDefault();
    _cmd.sel = (_cmd.sel + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
    _cmdRender();
    return;
  }
  if (n && e.key === 'Escape') {
    // nur die Liste schliessen, nicht auch Dialog oder Detailansicht dahinter
    e.preventDefault(); e.stopPropagation();
    e.target.value = '';
    _cmdClose();
    return;
  }
  if (e.key !== 'Enter') return;
  e.preventDefault();
  if (n) _cmdRun(_cmd.items[_cmd.sel]);
  else onSearchEnter(e.target.value);
}

async function _cmdRun(x) {
  if (!x) return;
  const inp = document.getElementById('globalSearch');
  _cmdClose();
  if (x.search != null) {
    clearTimeout(searchTimer);
    if (inp) inp.value = x.search;
    return _showSearch(x.search);
  }
  if (inp) { inp.value = ''; inp.blur(); }
  try { await x.run(); } catch {}   // api() meldet Fehler schon selbst
}

// onfocus: z. B. nach Ctrl+K mit noch stehendem Befehl die Liste wieder zeigen
// (ohne zu suchen — dafür ist oninput da)
function _cmdFocus(v) {
  _cmd.items = _cmdEntries(v);
  _cmd.sel = 0;
  _cmdRender();
}
