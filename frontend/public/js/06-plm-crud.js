// 06-plm-crud.js — Projekt/Item CRUD, Revisionen, Dateien, Stückliste, Druckeinstellungen
// Teil der aufgeteilten app.js; klassische Scripts mit gemeinsamem globalem Scope,
// Ladereihenfolge siehe index.html.
// ── PROJECT CRUD ──────────────────────────────────────────────
let editingProjectId = null;
function openModal(id) { document.getElementById(id).classList.add('open'); }
function closeModal(id) { document.getElementById(id).classList.remove('open'); }

// Farben zum schnellen Wiederfinden in der Projektliste — bewusst wenige,
// damit sie unterscheidbar bleiben, und aus der Palette der App.
const PROJECT_COLORS = [
  { v: '',        name: _t('ohne') },
  { v: '#9db4ff', name: _t('Blau') },
  { v: '#79dde3', name: _t('Türkis') },
  { v: '#6ede9c', name: _t('Grün') },
  { v: '#f5c061', name: _t('Amber') },
  { v: '#ff8e8e', name: _t('Rot') },
  { v: '#c4a2ff', name: _t('Violett') },
  { v: '#9aa3b2', name: _t('Grau') },
];

function _renderProjectColors(sel) {
  const row = document.getElementById('pm-color-row');
  if (!row) return;
  row.innerHTML = PROJECT_COLORS.map(c => {
    const on = (c.v || '') === (sel || '');
    return `<button type="button" title="${esc(c.name)}" onclick="_pickProjectColor('${c.v}')"
      style="width:26px;height:26px;border-radius:50%;cursor:pointer;flex-shrink:0;
        background:${c.v || 'transparent'};
        border:${c.v ? '2px solid ' + (on ? 'var(--t1)' : 'transparent') : '2px dashed var(--line3)'};
        box-shadow:${on && c.v ? '0 0 0 2px var(--bg2), 0 0 0 3px ' + c.v : 'none'};
        display:grid;place-items:center;color:var(--t4);font-size:13px">${c.v ? '' : (on ? '●' : '')}</button>`;
  }).join('');
  set('pm-color', sel || '');
}
function _pickProjectColor(v) { _renderProjectColors(v); }

// Titel und Knopf je nachdem, ob ein Projekt angelegt oder bearbeitet wird
function _projectModalMode(isNew) {
  document.getElementById('pm-title').textContent = isNew ? _t('Neues Projekt') : _t('Projekt bearbeiten');
  document.getElementById('pm-save').textContent = isNew ? _t('Anlegen') : _t('Speichern');
}

// preset: { name, description, customerId, customerFree, orderId } — z.B. aus
// dem Kunden oder aus einem Auftrag; orderId: der Auftrag bekommt das neue Projekt
let _newProjectOrderId = null;
async function openNewProjectModal(preset = {}) {
  editingProjectId = null;
  _newProjectOrderId = preset.orderId || null;
  state.customers = await api('/api/customers');
  set('pm-name', preset.name || ''); set('pm-desc', preset.description || '');
  setCustomerFor('pm', preset.customerId, preset.customerFree);
  _renderProjectColors('');
  _projectModalMode(true);
  openModal('projectModal');
}

async function saveProject() {
  const name = V('pm-name'); if (!name) return toast(_t('Name fehlt'),'err');
  const c = _pickedCustomer('pm');
  const body = { name, description: V('pm-desc'), customer_id: c.id, customer: c.free || '', color: V('pm-color') || null };
  if (editingProjectId) {
    const id = editingProjectId;
    await api(`/api/projects/${id}`, 'PUT', body);
    toast(_t('Projekt aktualisiert'),'ok');
    closeModal('projectModal'); editingProjectId = null;
    // Im offenen Projekt bleiben, Kunde und Beschreibung sind gleich aktuell
    if (state.project?.id === id) { await openProject(id); loadStats(); return; }
  } else {
    const p = await api('/api/projects','POST',body);
    const orderId = _newProjectOrderId; _newProjectOrderId = null;
    closeModal('projectModal');
    if (orderId) {
      // Aus dem Auftrag angelegt: verknüpfen und im Auftrag bleiben
      const o = await api(`/api/orders/${orderId}`);
      await api(`/api/orders/${orderId}`, 'PUT', { ...o, project_id: p.id });
      toast(_t('Projekt {number} angelegt und mit dem Auftrag verknüpft', { number: p.number }), 'ok');
      loadStats();
      return openOrderDetail(orderId);
    }
    toast(_t('Projekt angelegt'),'ok');
  }
  closeModal('projectModal'); editingProjectId=null;
  gotoView('projects'); loadStats();
}

async function editProject(id) {
  const [p, customers] = await Promise.all([api(`/api/projects/${id}`), api('/api/customers')]);
  state.customers = customers;
  editingProjectId = id;
  _newProjectOrderId = null;
  set('pm-name',p.name); set('pm-desc',p.description);
  setCustomerFor('pm', p.customer_id, p.customer);
  _renderProjectColors(p.color || '');
  _projectModalMode(false);
  openModal('projectModal');
}

async function deleteProject(id) {
  const p = await api(`/api/projects/${id}`);
  if (!confirm(_t('Projekt "{name}" löschen?', { name: p.name }))) return;
  await api(`/api/projects/${id}`,'DELETE');
  toast(_t('Projekt gelöscht'),'ok'); closeDetail(); gotoView('projects'); loadStats();
}

async function _forceDeleteProject(id, name) {
  if (!confirm(_t('Projekt "{name}" und ALLE Inhalte unwiderruflich löschen?', { name }))) return;
  await api(`/api/projects/${id}`,'DELETE');
  toast(_t('Projekt gelöscht'),'ok'); closeDetail(); gotoView('projects'); loadStats();
  _loadDelTab();
}

function _admDelTab(name) {
  document.querySelectorAll('.adm-del-tab').forEach(b => b.classList.toggle('active', b.dataset.deltab === name));
  ['teile','projekte','auftraege','produktion'].forEach(t => {
    const el = document.getElementById('adm-del-' + t);
    if (el) el.hidden = t !== name;
  });
}

function _admPreview() {
  const g = id => document.getElementById(id)?.value || '';
  const pre  = g('adm-prefix-order') || 'AUF';
  const padO = parseInt(g('adm-pad-order'))   || 4;
  const padP = parseInt(g('adm-pad-project')) || 4;
  const padA = parseInt(g('adm-pad-asm'))     || 3;
  const padT = parseInt(g('adm-pad-prt'))     || 3;
  const padD = parseInt(g('adm-pad-doc'))     || 3;
  const yr   = document.getElementById('adm-num-yearly')?.checked ? new Date().getFullYear()+'-' : '';
  const sep  = g('adm-num-sep') || '-';
  const sa   = g('adm-seg-asm') || 'asm';
  const sp   = g('adm-seg-prt') || 'prt';
  const sd   = g('adm-seg-doc') || 'doc';
  const revFmt = g('adm-rev-format') || 'num';
  const rev1 = revFmt === 'letter' ? 'A' : '1';
  const rev2 = revFmt === 'letter' ? 'B' : '2';
  const proj = '1'.padStart(padP, '0');
  const el = document.getElementById('adm-preview');
  if (!el) return;
  el.innerHTML =
    `<span style="color:var(--t4)">${_t('Auftrag:')} </span>${pre}-${yr}${'1'.padStart(padO,'0')}\n` +
    `<span style="color:var(--t4)">${_t('Projekt:')} </span>${proj}\n` +
    `<span style="color:var(--t4)">${_t('Baugruppe:')} </span>${proj}${sep}${sa}${sep}${'1'.padStart(padA,'0')}\n` +
    `<span style="color:var(--t4)">${_t('Part in BG:')} </span>${proj}${sep}${sa}${sep}${'1'.padStart(padA,'0')}${sep}${sp}${sep}${'1'.padStart(padT,'0')}\n` +
    `<span style="color:var(--t4)">${_t('Dokument:')} </span>${proj}${sep}${sd}${sep}${'1'.padStart(padD,'0')}\n` +
    `<span style="color:var(--t4)">${_t('Revision:')} </span>rev${rev1} → rev${rev2}`;
}

async function saveAdminSettings() {
  _showDynModal(`<div class="modal" style="max-width:420px">
    <div class="modal-head"><div class="modal-title">${_t('Nummerierung speichern')}</div></div>
    <div class="modal-body" style="padding:14px 16px;font-size:13px;color:var(--t2)">
      ${_t('Änderungen an Präfixen und Nummernformat gelten nur für <b>neu angelegte</b> Datensätze.')}<br><br>
      ${_t('Geänderte Zählerstände können bei falscher Eingabe zu <b>doppelten Nummern</b> führen.')}<br><br>
      ${_t('Wirklich speichern?')}
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Abbrechen')}</button>
      <button class="btn btn-primary" onclick="_doSaveAdminSettings()">${_t('Ja, speichern')}</button>
    </div>
  </div>`);
}

async function _doSaveAdminSettings() {
  _hideDynModal();
  const gv = id => document.getElementById(id)?.value?.trim() || '';
  const gi = (id, def) => String(parseInt(document.getElementById(id)?.value)||def);
  const settings = {
    prefix_order:    gv('adm-prefix-order')    || 'AUF',
    prefix_delivery: gv('adm-prefix-delivery') || 'LS',
    prefix_customer: gv('adm-prefix-customer') || 'KD',
    pad_order:       gi('adm-pad-order',    3),
    pad_delivery:    gi('adm-pad-delivery', 3),
    pad_customer:    gi('adm-pad-customer', 3),
    pad_project:     gi('adm-pad-project',  3),
    num_yearly:      document.getElementById('adm-num-yearly')?.checked ? '1' : '0',
    num_sep:         gv('adm-num-sep')  || '-',
    seg_asm:         gv('adm-seg-asm')  || 'asm',
    seg_prt:         gv('adm-seg-prt')  || 'prt',
    seg_doc:         gv('adm-seg-doc')  || 'doc',
    pad_asm:         gi('adm-pad-asm',  3),
    pad_prt:         gi('adm-pad-prt',  3),
    pad_doc:         gi('adm-pad-doc',  3),
    rev_format:      gv('adm-rev-format') || 'num',
  };
  await api('/api/settings', 'PUT', settings);
  state.settings = await api('/api/settings');
  toast(_t('Nummerierung gespeichert'), 'ok');
}

const DEFAULT_CLASSIFICATIONS = [
  {name:'Eigenteil',  color:'#9db4ff'},
  {name:'Kaufteil',   color:'#79dde3'},
  {name:'Normteil',   color:'#f5c061'},
  {name:'Halbzeug',   color:'#c4a2ff'},
  {name:'Rohmaterial',color:'#9aa3b2'},
];

// Eigenschaften einer Klassifizierung: [{ id, label, required }]
function classFieldsOf(name) {
  const n = String(name || '').trim().toLowerCase();
  if (!n) return [];
  return getClassifications().find(c => c.name.toLowerCase() === n)?.fields || [];
}

function getClassifications() {
  try {
    const raw = state.settings?.item_classifications;
    if (raw) {
      const parsed = JSON.parse(raw);
      // Backwards compat: old format was array of strings
      if (parsed.length && typeof parsed[0] === 'string')
        return parsed.map((name, i) => ({ name, color: DEFAULT_CLASSIFICATIONS[i]?.color || '#9aa3b2' }));
      return parsed;
    }
  } catch {}
  return DEFAULT_CLASSIFICATIONS.map(c => ({...c}));
}

// Verwendung je Klassifizierung (Anzahl Items) und Werte, die an Items
// stehen, aber nicht in der Liste — beides vom Server
let _classUsage = { usage: [], without: 0 };
let _classRemovals = [];   // beim Speichern: [{ name, clear }]

async function _loadPlmTab() {
  _classRemovals = [];
  _classUsage = await api('/api/classifications/usage').catch(() => ({ usage: [], without: 0 }));
  _renderClassList(getClassifications().map(c => ({ ...c, orig: c.name })));
  _loadPlmPrefs();
}
function _classCount(name) {
  const n = String(name || '').trim().toLowerCase();
  return (_classUsage.usage || []).find(u => u.name.toLowerCase() === n)?.count || 0;
}
function _renderClassOrphans() {
  const el = document.getElementById('st-class-orphans');
  if (!el) return;
  const inList = new Set(_getCurrentClassList().map(c => (c.orig || c.name).toLowerCase()));
  const orphans = (_classUsage.usage || []).filter(u => !inList.has(u.name.toLowerCase())
    && !_classRemovals.some(r => r.name.toLowerCase() === u.name.toLowerCase()));
  el.innerHTML = orphans.length ? `
    <div style="font-size:13px;color:var(--amber);margin-bottom:6px">${_t('An Items gesetzt, aber nicht in der Liste:')}</div>
    <div style="display:flex;flex-wrap:wrap;gap:6px">${orphans.map(o => `
      <span style="display:inline-flex;align-items:center;gap:6px;padding:3px 4px 3px 9px;border:1px dashed var(--line3);border-radius:12px;font-size:12px;color:var(--t2)">
        <span style="font-family:var(--mono)">${esc(o.name)}</span><span style="color:var(--t4)">${o.count}</span>
        <button class="btn btn-ghost btn-sm" style="padding:1px 7px" data-cls="${esc(o.name)}" onclick="_adoptClass(this.dataset.cls)">${_t('＋ übernehmen')}</button>
      </span>`).join('')}</div>` : '';
}
function _adoptClass(name) {
  const list = _getCurrentClassList();
  if (list.some(c => c.name.toLowerCase() === name.toLowerCase())) return;
  list.push({ name, color: _NEUTRAL_CLASS_COLOR, orig: name });   // Items tragen den Namen schon
  _renderClassList(list);
}

// ── PLM-VOREINSTELLUNGEN: Workflow und Standard-Klassifizierung ──
const WORKFLOW_MODES = [
  { id: 'full', title: _t('Mit Freigabe'),
    desc: _t('DFT → REL → ECO. Revisionen werden freigegeben, freigegebene Stände sind gesperrt. Neue Revisionen entstehen über einen ECO. Mit Vier-Augen-Prinzip (unten) zusätzlich über In Review (REV).') },
  { id: 'simple', title: _t('Ohne Freigabe'),
    desc: _t('Alle Revisionen bleiben Entwurf (DFT) und bearbeitbar. Eine neue Revision legst du direkt an — Dateien, Druckparameter und Stückliste werden übernommen. Für die Arbeit allein, ohne Prüfschritt.') },
];

function _renderWorkflowOptions(current) {
  const el = document.getElementById('st-wf-options');
  if (!el) return;
  el.innerHTML = WORKFLOW_MODES.map(m => {
    const sel = m.id === current;
    return `<div onclick="_pickWorkflow('${m.id}')" style="display:flex;gap:10px;padding:10px 12px;cursor:pointer;
      border:1px solid ${sel ? 'var(--blue)' : 'var(--line)'};border-radius:var(--r-sm);
      background:${sel ? 'var(--blue-glow)' : 'var(--bg2)'}">
      <span style="color:var(--blue);flex-shrink:0">${sel ? '●' : '○'}</span>
      <div style="min-width:0">
        <div style="font-size:13px;font-weight:600;color:var(--t1)">${esc(m.title)}${m.id === 'full' ? ' <span class="chip" style="font-weight:400">' + _t('Standard') + '</span>' : ''}</div>
        <div style="font-size:12.5px;color:var(--t3);margin-top:2px;line-height:1.5">${esc(m.desc)}</div>
      </div>
    </div>`;
  }).join('');
}

function _pickWorkflow(id) {
  window._wfPick = id;
  _renderWorkflowOptions(id);
}

function _loadPlmPrefs() {
  const s = state.settings || {};
  const list = getClassifications();
  const opts = sel => '<option value="">—</option>'
    + list.map(c => `<option value="${esc(c.name)}"${c.name === sel ? ' selected' : ''}>${esc(c.name)}</option>`).join('');
  const own = document.getElementById('st-class-own');
  const bought = document.getElementById('st-class-bought');
  if (own)    own.innerHTML    = opts(s.default_class_own || '');
  if (bought) bought.innerHTML = opts(s.default_class_bought || '');
  window._wfPick = s.workflow_mode === 'simple' ? 'simple' : 'full';
  _renderWorkflowOptions(window._wfPick);
  const four = document.getElementById('st-four-eyes');
  if (four) { four.checked = s.release_four_eyes === '1'; _fourEyesHint(); }
  const on = String(s.release_checks || '').split(',');
  const box = document.getElementById('st-release-checks');
  if (box) box.innerHTML = RELEASE_CHECKS.map(([k, label, hint]) => `<label style="display:flex;align-items:baseline;gap:7px;cursor:pointer;font-size:13px;color:var(--t2)">
      <input type="checkbox" data-check="${k}" ${on.includes(k) ? 'checked' : ''} style="width:15px;height:15px;cursor:pointer;accent-color:var(--blue);position:relative;top:2px">
      <span>${esc(label)}${hint ? ` <span style="color:var(--t4)">· ${esc(hint)}</span>` : ''}</span></label>`).join('');
}

// Hinweis zum Vier-Augen-Prinzip: wirkt nur im Team. Hängen bleibt nichts —
// es gibt immer einen Admin, und Admins dürfen auch selbst freigeben.
function _fourEyesHint() {
  const el = document.getElementById('st-four-eyes-hint');
  if (!el) return;
  el.textContent = (state.session?.users || []).length < 2
    ? _t('Wirkt erst ab zwei Personen — allein gibst du direkt frei.')
    : _t('Revisionen gehen erst in Review (REV) und sind dort gesperrt; freigeben darf eine andere Person als die, die sie in Review gesetzt hat. Admins dürfen auch selbst freigeben.');
}

// Prüfung vor der Freigabe: [Schlüssel wie im Server, Bezeichnung, für wen]
const RELEASE_CHECKS = [
  ['file', _t('Mindestens eine Datei hochgeladen'), ''],
  ['cad', _t('CAD-Datei vorhanden'), _t('Parts und Baugruppen')],
  ['drawing', _t('Zeichnung als PDF vorhanden'), ''],
  ['description', _t('Beschreibung ausgefüllt'), ''],
  ['classification', _t('Klassifizierung gesetzt'), ''],
  ['weight', _t('Gewicht eingetragen'), 'Parts'],
];

async function _savePlmPrefs() {
  await api('/api/settings', 'PUT', {
    workflow_mode:        window._wfPick || 'full',
    release_four_eyes:    document.getElementById('st-four-eyes')?.checked ? '1' : '0',
    release_checks: [...document.querySelectorAll('#st-release-checks [data-check]:checked')].map(c => c.dataset.check).join(','),
  });
  state.settings = await api('/api/settings');
  const msg = document.getElementById('st-plmprefs-msg');
  if (msg) { msg.textContent = _t('Gespeichert'); msg.style.color = 'var(--green)'; setTimeout(() => msg.textContent = '', 2000); }
  toast(_t('Einstellungen gespeichert'), 'ok');
  if (state.item) renderItemDetail(state.item, state.activeRevId);
}

// Im einfachen Workflow gibt es kein REL — das PLM verhält sich an mehreren
// Stellen anders. Eine Stelle für die Abfrage, damit es nicht auseinanderläuft.
function simpleWorkflow() { return (state.settings?.workflow_mode || 'full') === 'simple'; }
// Vier-Augen-Prinzip — wie reviewRequired() im Server: eingeschaltet, mit
// Freigabe-Workflow und ab zwei Personen
function reviewRequired() {
  return !simpleWorkflow() && state.settings?.release_four_eyes === '1' && state.session?.mode === 'team';
}


let _classDragIdx = null;

function _renderClassList(list) {
  const el = document.getElementById('st-class-list');
  if (!el) return;
  el.innerHTML = list.map((c, i) => {
    const col = c.color || '#9aa3b2';
    const bg = col + '20'; // hex with 12% alpha approximation
    const used = c.orig ? _classCount(c.orig) : 0;
    const renamed = c.orig && c.orig !== c.name;
    const nFields = (c.fields || []).length;
    return `<div class="cls-row" data-idx="${i}" data-orig="${esc(c.orig || '')}" data-fields="${esc(JSON.stringify(c.fields || []))}" draggable="true"
      style="display:flex;align-items:center;gap:8px;padding:7px 10px;background:var(--bg2);border:1px solid var(--line);border-radius:var(--r-sm);transition:opacity .15s">
      <span class="cls-handle" style="cursor:grab;color:var(--t4);font-size:16px;line-height:1;flex-shrink:0">⠿</span>
      <input type="color" class="cls-color" value="${col}" title="${_t('Farbe wählen')}"
        style="width:28px;height:28px;padding:2px;border:1px solid var(--line);border-radius:4px;background:var(--bg3);cursor:pointer;flex-shrink:0"
        oninput="_onClassColorChange()">
      <span class="cls-preview" style="font-family:var(--mono);font-size:13px;padding:2px 8px;border-radius:3px;background:${bg};color:${col};flex-shrink:0">${esc(c.name)}</span>
      <input class="fi cls-name" value="${esc(c.name)}" style="flex:1;font-size:13px;padding:3px 7px;height:28px" oninput="_onClassNameInput(this)">
      <span class="cls-used" style="font-size:12px;color:var(--t4);white-space:nowrap;flex-shrink:0" title="${_t('Items mit dieser Klassifizierung')}">${used ? _t(used === 1 ? '1 Item' : '{n} Items', { n: used }) : _t('unbenutzt')}</span>
      <span class="cls-renamed" style="font-size:12px;color:var(--amber);white-space:nowrap;flex-shrink:0;${renamed ? '' : 'display:none'}">${_t('war „{name}"', { name: esc(c.orig || '') })}</span>
      <button class="btn btn-ghost btn-sm" onclick="_editClassFields(this.closest('.cls-row'))" title="${_t('Felder wie Werkstoff, Oberfläche, Hersteller')}">${_t('Eigenschaften')}${nFields ? ` (${nFields})` : ''}</button>
      <button class="btn btn-red btn-icon btn-sm" onclick="_removeClass(${i})" title="${_t('Aus der Liste entfernen')}">✕</button>
    </div>`;
  }).join('');
  _renderClassOrphans();

  el.querySelectorAll('.cls-row').forEach(row => {
    row.addEventListener('dragstart', e => {
      _classDragIdx = parseInt(row.dataset.idx);
      row.style.opacity = '0.4';
      e.dataTransfer.effectAllowed = 'move';
    });
    row.addEventListener('dragend', () => { row.style.opacity = '1'; });
    row.addEventListener('dragover', e => { e.preventDefault(); row.style.borderColor = 'var(--blue)'; });
    row.addEventListener('dragleave', () => { row.style.borderColor = 'var(--line)'; });
    row.addEventListener('drop', e => {
      e.preventDefault();
      row.style.borderColor = 'var(--line)';
      const toIdx = parseInt(row.dataset.idx);
      if (_classDragIdx === null || _classDragIdx === toIdx) return;
      const cur = _getCurrentClassList();
      const [moved] = cur.splice(_classDragIdx, 1);
      cur.splice(toIdx, 0, moved);
      _renderClassList(cur);
    });
  });
}

// Live preview: update chip when name or color changes
function _onClassNameInput(inp) {
  const row = inp.closest('.cls-row');
  const preview = row?.querySelector('.cls-preview');
  if (preview) preview.textContent = inp.value || '…';
  // Hinweis, dass beim Speichern umbenannt wird
  const hint = row?.querySelector('.cls-renamed');
  if (hint) hint.style.display = row.dataset.orig && row.dataset.orig !== inp.value.trim() ? '' : 'none';
}
function _onClassColorChange() {
  const el = document.getElementById('st-class-list');
  if (!el) return;
  el.querySelectorAll('.cls-row').forEach(row => {
    const col = row.querySelector('.cls-color')?.value || '#9aa3b2';
    const bg = col + '20';
    const preview = row.querySelector('.cls-preview');
    if (preview) { preview.style.color = col; preview.style.background = bg; }
  });
}

function _getCurrentClassList() {
  const el = document.getElementById('st-class-list');
  if (!el) return [];
  return [...el.querySelectorAll('.cls-row')].map(row => ({
    name:  row.querySelector('.cls-name')?.value.trim() || '',
    color: row.querySelector('.cls-color')?.value || '#9aa3b2',
    orig:  row.dataset.orig || '',
    fields: (() => { try { return JSON.parse(row.dataset.fields || '[]'); } catch { return []; } })(),
  })).filter(c => c.name);
}

// ── EIGENSCHAFTEN EINER KLASSIFIZIERUNG ───────────────────────
// Felder bearbeiten; übernommen wird in die Zeile, gespeichert mit „Speichern"
// unter den Klassifizierungen. Die ID bleibt beim Umbenennen gleich.
let _cfDraft = null;
function _editClassFields(row) {
  if (!row) return;
  let fields = [];
  try { fields = JSON.parse(row.dataset.fields || '[]'); } catch {}
  _cfDraft = { row, fields: fields.map(f => ({ ...f })) };
  const name = row.querySelector('.cls-name')?.value.trim() || '';
  _showDynModal(`<div class="modal" style="max-width:520px;width:95vw">
    <div class="modal-head"><div class="modal-title">${_t('Eigenschaften: {name}', { name: esc(name) })}</div>
      <button class="btn btn-icon btn-ghost" onclick="_hideDynModal()">✕</button></div>
    <div class="modal-body">
      <div style="font-size:13px;color:var(--t3);margin-bottom:10px;line-height:1.55">${_t('Felder, die Items mit dieser Klassifizierung bekommen — z. B. Werkstoff, Oberfläche oder Hersteller. Sie stehen im Datenblatt, auf der PDF und sind durchsuchbar.')}
        ${_t('<b>Pflicht</b> heisst: Ohne Wert lässt sich keine Revision freigeben.')}</div>
      <div id="cf-list" style="display:flex;flex-direction:column;gap:6px"></div>
      <div style="display:flex;gap:8px;margin-top:10px">
        <input class="fi" id="cf-new" placeholder="${_t('Neues Feld, z. B. Werkstoff')}" onkeydown="if(event.key==='Enter')_cfAdd()">
        <button class="btn btn-ghost btn-sm" onclick="_cfAdd()">${_t('+ Feld')}</button>
      </div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Abbrechen')}</button>
      <button class="btn btn-primary" onclick="_cfApply()">${_t('Übernehmen')}</button>
    </div>
  </div>`);
  _cfRender();
  document.getElementById('cf-new')?.focus();
}
function _cfRender() {
  const el = document.getElementById('cf-list');
  if (!el) return;
  const f = _cfDraft.fields;
  el.innerHTML = f.map((x, i) => `<div style="display:flex;align-items:center;gap:8px">
      <button class="btn btn-icon btn-ghost btn-sm" onclick="_cfMove(${i},-1)" ${i ? '' : 'disabled'} title="${_t('Nach oben')}">↑</button>
      <input class="fi" style="flex:1" value="${esc(x.label)}" maxlength="40" oninput="_cfDraft.fields[${i}].label=this.value">
      <label style="display:flex;align-items:center;gap:5px;font-size:13px;color:var(--t2);white-space:nowrap;cursor:pointer">
        <input type="checkbox" ${x.required ? 'checked' : ''} onchange="_cfDraft.fields[${i}].required=this.checked"
          style="width:15px;height:15px;accent-color:var(--blue)"> ${_t('Pflicht')}</label>
      <button class="btn btn-icon btn-ghost btn-sm" onclick="_cfDraft.fields.splice(${i},1);_cfRender()" title="${_t('Entfernen — die Werte an den Items werden beim Speichern gelöscht')}">✕</button>
    </div>`).join('') || '<div style="font-size:13px;color:var(--t3)">' + _t('Noch keine Felder') + '</div>';
}
function _cfMove(i, d) {
  const f = _cfDraft.fields;
  [f[i], f[i + d]] = [f[i + d], f[i]];
  _cfRender();
}
function _cfAdd() {
  const label = V('cf-new').trim();
  if (!label) return;
  if (_cfDraft.fields.some(f => f.label.trim().toLowerCase() === label.toLowerCase())) return toast(_t('Feld gibt es schon'), 'err');
  _cfDraft.fields.push({ id: 'a_' + Math.random().toString(36).slice(2, 10), label, required: false });
  set('cf-new', '');
  _cfRender();
  document.getElementById('cf-new')?.focus();
}
function _cfApply() {
  const fields = _cfDraft.fields.map(f => ({ id: f.id, label: f.label.trim(), required: !!f.required })).filter(f => f.label);
  _cfDraft.row.dataset.fields = JSON.stringify(fields);
  _hideDynModal();
  _renderClassList(_getCurrentClassList());
  toast(_t('Übernommen — mit „Speichern" unter den Klassifizierungen sichern'), 'ok');
}

function _addClass() {
  const inp = document.getElementById('st-class-new');
  const val = inp?.value.trim();
  if (!val) return;
  const list = _getCurrentClassList();
  if (list.some(c => c.name.toLowerCase() === val.toLowerCase())) { toast(_t('Bereits vorhanden'), 'err'); return; }
  // Steht der Name schon an Items, gilt er als übernommen statt neu
  const known = (_classUsage.usage || []).find(u => u.name.toLowerCase() === val.toLowerCase());
  list.push({ name: known ? known.name : val, color: '#9db4ff', orig: known ? known.name : '' });
  _renderClassList(list);
  inp.value = '';
  inp.focus();
}

// Entfernen eines benutzten Eintrags: fragen, ob die Items ihn behalten
function _removeClass(idx) {
  const list = _getCurrentClassList();
  const c = list[idx];
  if (!c) return;
  const used = c.orig ? _classCount(c.orig) : 0;
  if (!used) { list.splice(idx, 1); _renderClassList(list); return; }
  _showDynModal(`<div class="modal" style="max-width:440px">
    <div class="modal-head"><div class="modal-title">${_t('Klassifizierung entfernen')}</div></div>
    <div class="modal-body" style="font-size:13px;color:var(--t2);line-height:1.55">
      ${_t(used === 1 ? '„{name}" ist an <strong>1 Item</strong> gesetzt. Was soll beim Speichern mit diesem Item passieren?' : '„{name}" ist an <strong>{n} Items</strong> gesetzt. Was soll beim Speichern mit diesen Items passieren?', { name: esc(c.orig), n: used })}
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Abbrechen')}</button>
      <button class="btn btn-ghost" onclick="_confirmRemoveClass(${idx},false)">${_t('An den Items lassen')}</button>
      <button class="btn btn-red" onclick="_confirmRemoveClass(${idx},true)">${_t('An den Items entfernen')}</button>
    </div>
  </div>`);
}
function _confirmRemoveClass(idx, clear) {
  _hideDynModal();
  const list = _getCurrentClassList();
  const [c] = list.splice(idx, 1);
  if (c?.orig) _classRemovals.push({ name: c.orig, clear });
  _renderClassList(list);
}

async function _saveClassifications() {
  const list = _getCurrentClassList();
  const lower = list.map(c => c.name.toLowerCase());
  if (lower.some((n, i) => lower.indexOf(n) !== i)) { toast(_t('Ein Name kommt doppelt vor'), 'err'); return false; }
  // Umbenannte Einträge und „an den Items entfernen" gehen an die Items
  const renames = [
    ...list.filter(c => c.orig && c.orig !== c.name).map(c => ({ from: c.orig, to: c.name })),
    ..._classRemovals.filter(r => r.clear).map(r => ({ from: r.name, to: '' })),
  ];
  let moved = 0;
  if (renames.length) {
    try { moved = (await api('/api/classifications/rename', 'POST', { renames })).renamed || 0; }
    catch { return false; }
  }
  await api('/api/settings', 'PUT', { item_classifications: JSON.stringify(list.map(({ name, color, fields }) => ({ name, color, fields }))) });
  state.settings = await api('/api/settings');
  const msg = document.getElementById('st-class-msg');
  const text = moved ? _t('Gespeichert') + ' · ' + _t(moved === 1 ? '1 Item angepasst' : '{n} Items angepasst', { n: moved }) : _t('Gespeichert');
  if (msg) { msg.textContent = text; msg.style.color = 'var(--green)'; setTimeout(() => msg.textContent = '', 3000); }
  toast(_t('Klassifizierungen gespeichert') + (moved ? ' · ' + _t(moved === 1 ? '1 Item angepasst' : '{n} Items angepasst', { n: moved }) : ''), 'ok');
  await _loadPlmTab();
  return true;
}

// Seite „Klassifizierungen“: Liste und Standard für neue Teile zusammen.
// Die Auswahl vorher lesen — das Speichern der Liste zeichnet sie neu.
async function _saveClassPage() {
  // Die Auswahl nennt die Namen wie beim Laden: umbenannte nachführen,
  // entfernte leeren
  const renamed = new Map(_getCurrentClassList().map(c => [c.orig || c.name, c.name]));
  const keep = id => renamed.get(document.getElementById(id)?.value || '') || '';
  const own = keep('st-class-own'), bought = keep('st-class-bought');
  if (!await _saveClassifications()) return;
  await api('/api/settings', 'PUT', { default_class_own: own, default_class_bought: bought });
  state.settings = await api('/api/settings');
  _loadPlmPrefs();
}

// ── DESIGN ZURUECKSETZEN ──────────────────────────────────────
// Bestehende Datenbanken haben die Klassifizierungsfarben gespeichert und
// ignorieren damit DEFAULT_CLASSIFICATIONS. Dieser Reset zieht die Farben auf
// die aktuelle Palette nach, behaelt aber Namen und Reihenfolge des Nutzers.
const _NEUTRAL_CLASS_COLOR = '#9aa3b2';

function _defaultColorFor(name, idx) {
  const byName = DEFAULT_CLASSIFICATIONS.find(d => d.name.toLowerCase() === String(name).toLowerCase());
  if (byName) return byName.color;
  return DEFAULT_CLASSIFICATIONS[idx]?.color || _NEUTRAL_CLASS_COLOR;
}

// Liste, auf die sich der Reset bezieht: ungespeicherte Aenderungen im
// PLM-Tab haben Vorrang, sonst die gespeicherte Einstellung.
function _classListForReset() {
  const current = _getCurrentClassList();
  return current.length ? current : getClassifications();
}

function resetDesignColors() {
  const list = _classListForReset();
  if (!list.length) { toast(_t('Keine Klassifizierungen vorhanden'), 'err'); return; }

  const preview = list.map((c, i) => {
    const to = _defaultColorFor(c.name, i);
    const from = c.color || _NEUTRAL_CLASS_COLOR;
    return { name: c.name, from, to, changed: from.toLowerCase() !== to.toLowerCase() };
  });
  const changedCount = preview.filter(p => p.changed).length;
  if (!changedCount) { toast(_t('Farben sind bereits aktuell'), 'ok'); return; }

  _showDynModal(`<div class="modal" style="max-width:470px">
    <div class="modal-head"><div class="modal-title">${_t('Design zurücksetzen')}</div></div>
    <div class="modal-body" style="font-size:13px;color:var(--t2)">
      <div style="margin-bottom:12px">
        ${_t('{n} von {total} Klassifizierungen bekommen die Standardfarbe der aktuellen Palette. Namen und Reihenfolge bleiben unverändert.', { n: changedCount, total: list.length })}
      </div>
      <div style="display:flex;flex-direction:column;gap:5px">
        ${preview.map(p => `
          <div style="display:flex;align-items:center;gap:8px;padding:5px 9px;background:var(--bg2);border:1px solid var(--line);border-radius:var(--r-sm)${p.changed ? '' : ';opacity:.45'}">
            <span style="font-family:var(--mono);font-size:13px;padding:1px 7px;border-radius:3px;background:${p.from}20;color:${p.from}">${esc(p.name)}</span>
            <span style="color:var(--t4)">→</span>
            <span style="font-family:var(--mono);font-size:13px;padding:1px 7px;border-radius:3px;background:${p.to}20;color:${p.to}">${esc(p.name)}</span>
            ${p.changed ? '' : '<span style="font-size:11px;color:var(--t4);margin-left:auto">' + _t('unverändert') + '</span>'}
          </div>`).join('')}
      </div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Abbrechen')}</button>
      <button class="btn btn-primary" onclick="_doResetDesignColors()">${_t('Farben übernehmen')}</button>
    </div>
  </div>`);
}

async function _doResetDesignColors() {
  _hideDynModal();
  const list = _classListForReset().map((c, i) => ({ name: c.name, color: _defaultColorFor(c.name, i), orig: c.orig || c.name, fields: c.fields }));

  await api('/api/settings', 'PUT', { item_classifications: JSON.stringify(list.map(({ name, color, fields }) => ({ name, color, fields }))) });
  state.settings = await api('/api/settings');
  _renderClassList(list);

  const msg = document.getElementById('st-design-msg');
  if (msg) { msg.textContent = _t('Zurückgesetzt'); msg.style.color = 'var(--green)'; setTimeout(() => msg.textContent = '', 2500); }
  toast(_t('Design-Farben zurückgesetzt'), 'ok');
}

// Einstellungen → Nummern: Felder füllen, Vorschau verbinden
async function _loadNumberSettings() {
  const settings = await api('/api/settings').catch(() => ({}));
  const fv = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
  fv('adm-prefix-order',    settings.prefix_order    || 'AUF');
  fv('adm-prefix-delivery', settings.prefix_delivery || 'LS');
  fv('adm-prefix-customer', settings.prefix_customer || 'KD');
  fv('adm-pad-order',       settings.pad_order       || '3');
  fv('adm-pad-delivery',    settings.pad_delivery    || '3');
  fv('adm-pad-customer',    settings.pad_customer    || '3');
  fv('adm-pad-project',     settings.pad_project     || '3');
  fv('adm-seg-asm',         settings.seg_asm         || 'asm');
  fv('adm-seg-prt',         settings.seg_prt         || 'prt');
  fv('adm-seg-doc',         settings.seg_doc         || 'doc');
  fv('adm-num-sep',         settings.num_sep         || '-');
  fv('adm-pad-asm',         settings.pad_asm         || '3');
  fv('adm-pad-prt',         settings.pad_prt         || '3');
  fv('adm-pad-doc',         settings.pad_doc         || '3');
  const yrEl = document.getElementById('adm-num-yearly');
  if (yrEl) yrEl.checked = (settings.num_yearly ?? '1') !== '0';
  const revFmtEl = document.getElementById('adm-rev-format');
  if (revFmtEl) revFmtEl.value = settings.rev_format || 'num';

  const previewIds = ['adm-prefix-order','adm-pad-order','adm-pad-project','adm-num-yearly',
    'adm-seg-asm','adm-seg-prt','adm-seg-doc','adm-num-sep',
    'adm-pad-asm','adm-pad-prt','adm-pad-doc','adm-rev-format'];
  previewIds.forEach(id => {
    const el = document.getElementById(id);
    if (el && !el.dataset.admListener) {
      el.dataset.admListener = '1';
      el.addEventListener('input', _admPreview);
      el.addEventListener('change', _admPreview);
    }
  });
  _admPreview();
}

async function _loadDelTab() {
  const [projects, orders, deliveries] = await Promise.all([
    api('/api/projects').catch(()=>[]),
    api('/api/orders').catch(()=>[]),
    api('/api/deliveries').catch(()=>[]),
  ]);
  _admDelTab(document.querySelector('.adm-del-tab.active')?.dataset.deltab || 'teile');

  // Released items
  const itemsEl = document.getElementById('st-del-items');
  if (itemsEl) {
    itemsEl.innerHTML = '<div style="font-size:13px;color:var(--t3)">' + _t('Lädt…') + '</div>';
    let relItems = [], loadErr = false;
    try { relItems = await api('/api/items-released'); }
    catch { loadErr = true; }
    if (loadErr) {
      itemsEl.innerHTML = '<div style="font-size:13px;color:var(--amber)">' + _t('⚠ Endpunkt nicht verfügbar — Server neu starten') + '</div>';
    } else {
      itemsEl.innerHTML = relItems.length
        ? relItems.map(i => `<div style="display:flex;align-items:center;gap:8px;padding:7px 10px;background:var(--bg2);border:1px solid var(--line);border-radius:var(--r-sm)">
            ${_itemChip(i.item_type,15)}
            <span style="font-family:var(--mono);font-size:13px;color:var(--blue)">${esc(i.item_number)}</span>
            <span style="flex:1;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(i.name)}</span>
            ${i.delivered ? '<span class="chip" title="' + _t('Wurde geliefert — der Nachweis in den Produktionsaufträgen verliert den Verweis') + '">' + _t('geliefert') + '</span>' : ''}
            <span style="font-size:13px;color:var(--t3)">${esc(i.project_number||'')}</span>
            <button class="btn btn-red btn-sm" onclick="_forceDelItem(${i.id},'${esc(i.item_number)}')">${_t('Löschen')}</button>
          </div>`).join('')
        : '<div style="font-size:13px;color:var(--t3)">' + _t('Keine freigegebenen oder gelieferten Items') + '</div>';
    }
  }

  const pelEl = document.getElementById('st-del-projects');
  if (pelEl) {
    const withContent = projects.filter(p => p.item_count > 0);
    pelEl.innerHTML = withContent.length
      ? withContent.map(p => `<div style="display:flex;align-items:center;gap:10px;padding:8px 10px;background:var(--bg2);border:1px solid var(--line);border-radius:var(--r-sm)">
          <span style="font-family:var(--mono);font-size:13px;color:var(--blue)">${esc(p.number)}</span>
          <span style="flex:1;font-size:13px">${esc(p.name)}</span>
          <span style="font-size:13px;color:var(--t3)">${_t('{n} Items', { n: p.item_count })}</span>
          <button class="btn btn-red btn-sm" onclick="_forceDeleteProject(${p.id},'${esc(p.name)}')">${_t('Löschen')}</button>
        </div>`).join('')
      : '<div style="font-size:13px;color:var(--t3)">' + _t('Keine Projekte mit Inhalten') + '</div>';
  }

  const ordEl = document.getElementById('st-del-orders');
  if (ordEl) {
    const locked = orders.filter(o => o.status !== 'DRAFT');
    ordEl.innerHTML = locked.length
      ? locked.map(o => `<div style="display:flex;align-items:center;gap:10px;padding:8px 10px;background:var(--bg2);border:1px solid var(--line);border-radius:var(--r-sm)">
          <span class="status st-${ORDER_ST_MAP[o.status]?.replace('st-','')}" style="font-size:13px">${ORDER_ST_LABEL[o.status]||o.status}</span>
          <span style="font-family:var(--mono);font-size:13px;color:var(--blue)">${esc(o.number)}</span>
          <span style="flex:1;font-size:13px">${esc(o.title)}</span>
          <button class="btn btn-red btn-sm" onclick="_forceDelOrder(${o.id},'${esc(o.number)}')">${_t('Löschen')}</button>
        </div>`).join('')
      : '<div style="font-size:13px;color:var(--t3)">' + _t('Keine gesperrten Aufträge') + '</div>';
  }


  const delEl = document.getElementById('st-del-deliveries');
  if (delEl) {
    const DST = DELIVERY_ST_LABEL, DST_CLS = DELIVERY_ST_MAP;
    const locked = deliveries.filter(d => d.status !== 'DRAFT');
    delEl.innerHTML = locked.length
      ? locked.map(d => `<div style="display:flex;align-items:center;gap:10px;padding:8px 10px;background:var(--bg2);border:1px solid var(--line);border-radius:var(--r-sm)">
          <span class="status ${DST_CLS[d.status]||'st-DFT'}" style="font-size:13px">${DST[d.status]||d.status}</span>
          <span style="font-family:var(--mono);font-size:13px;color:var(--blue)">${esc(d.number)}</span>
          <span style="flex:1;font-size:13px">${esc(d.title)}</span>
          <button class="btn btn-red btn-sm" onclick="_forceDelDelivery(${d.id},'${esc(d.number)}')">${_t('Löschen')}</button>
        </div>`).join('')
      : '<div style="font-size:13px;color:var(--t3)">' + _t('Keine gesperrten Produktionsaufträge') + '</div>';
  }
}

async function _forceDelItem(id, number) {
  if (!confirm(_t('Item {number} unwiderruflich löschen? Alle Revisionen und Dateien werden entfernt — auch wenn es schon geliefert wurde.', { number }))) return;
  await api(`/api/items/${id}?force=1`,'DELETE');
  toast(`${number} gelöscht`,'ok'); _loadDelTab();
}

async function _forceDelOrder(id, number) {
  if (!confirm(_t('Auftrag {number} unwiderruflich löschen?', { number }) + '\n\n' + _t('Produktionsaufträge dazu bleiben erhalten, ohne Auftrag.'))) return;
  const r = await api(`/api/orders/${id}`,'DELETE');
  toast(_delOrderMsg(r), 'ok'); _loadDelTab(); loadStats();
}

async function _forceDelDelivery(id, number) {
  if (!confirm(_t('Produktionsauftrag {number} unwiderruflich löschen?', { number }))) return;
  await api(`/api/deliveries/${id}`,'DELETE');
  toast(_t('Produktionsauftrag gelöscht'),'ok'); _loadDelTab(); loadStats();
}

// ── ITEM MOVE ─────────────────────────────────────────────────
async function openMoveItemModal(itemId) {
  let item, projects;
  try {
    [item, projects] = await Promise.all([api('/api/items/' + itemId), api('/api/projects')]);
  } catch (e) { return toast(_t('Fehler:') + ' ' + e, 'err'); }
  const others = projects.filter(p => p.id !== item.project_id);
  if (!others.length) return toast(_t('Keine anderen Projekte vorhanden'), 'err');

  const opts = others.map(p => `<option value="${p.id}">${p.number} – ${esc(p.name)}</option>`).join('');
  const overlay = document.createElement('div');
  overlay.className = 'overlay open';
  overlay.id = 'moveItemOverlay';
  overlay.innerHTML = `<div class="modal" style="max-width:400px">
    <div class="modal-header">
      <div class="modal-title">↪ ${_t('Verschieben: {number}', { number: esc(item.item_number) })}</div>
      <button class="btn btn-icon btn-ghost" onclick="document.getElementById('moveItemOverlay').remove()">✕</button>
    </div>
    <div class="modal-body">
      <div style="font-size:13px;color:var(--t2);margin-bottom:14px">
        ${_t('{name} in ein anderes Projekt verschieben.', { name: `<strong style="color:var(--t1)">${esc(item.name)}</strong>` })}<br>
        <span style="font-size:13px;color:var(--t3);margin-top:4px;display:block">${_t('Die Item-Nummer wird automatisch neu vergeben. Untergeordnete Items (Kinder) werden mitgenommen.')}</span>
      </div>
      <div class="fg">
        <label class="fl">${_t('Zielprojekt')}</label>
        <select class="fi" id="move-target-project">${opts}</select>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn btn-ghost" onclick="document.getElementById('moveItemOverlay').remove()">${_t('Abbrechen')}</button>
      <button class="btn btn-primary" onclick="confirmMoveItem(${itemId})">${_t('Verschieben')}</button>
    </div>
  </div>`;
  document.body.appendChild(overlay);
}

async function confirmMoveItem(itemId) {
  const targetId = document.getElementById('move-target-project')?.value;
  if (!targetId) return;
  const overlay = document.getElementById('moveItemOverlay');
  const btn = overlay?.querySelector('.btn-primary');
  if (btn) { btn.disabled = true; btn.textContent = '…'; }
  try {
    await api('/api/items/' + itemId + '/move', 'PUT', { target_project_id: parseInt(targetId) });
    overlay?.remove();
    toast(_t('Item verschoben'), 'ok');
    closeDetail();
    if (state.project) openProject(state.project.id);
    else if (state.view === 'parts') renderPartsList();
  } catch (e) {
    if (btn) { btn.disabled = false; btn.textContent = _t('Verschieben'); }
    toast(_t('Fehler:') + ' ' + e, 'err');
  }
}

// Einzelne Felder speichern: die übrigen Werte frisch vom Server übernehmen.
// Gewicht und Verkaufspreis gehören zur Revision — nur mitschicken, wenn sie
// geändert werden, dann mit revision_id (sonst gilt die aktive Revision).
async function _putItemPatch(itemId, patch) {
  const item = await api('/api/items/' + itemId);
  return api('/api/items/' + itemId, 'PUT', {
    name: item.name, description: item.description,
    source_url: item.source_url || null,
    classification: item.classification || null,
    ...patch
  });
}

// Revision, die in der Detailansicht gewählt ist
function _selRev(itemId) {
  const it = state.item?.id === itemId ? state.item : null;
  return it ? (it.revisions || []).find(r => r.id === state.activeRevId) || (it.revisions || [])[0] || null : null;
}

// Gewicht der gewählten Revision — im Datenblatt unter „Allgemein“ (✏).
// Nur in der offenen Revision; der Server prüft das ebenfalls.
function openWeightModal(itemId) {
  const item = state.item;
  if (!item || item.id !== itemId) return;
  const rev = _selRev(itemId);
  if (!rev) return;
  const lock = revWeightLock(item, rev);
  if (lock) return toast(lock, 'err');
  const isASM = item.item_type === 'asm';
  const w = revWeight(item, rev), effW = revEffWeight(item, rev);
  // Teil, das nur in einer Baugruppe vorkommt: „Gewicht ignorieren" speichert
  // 0 g — das gilt als hinterlegt (Freigabe), das Gewicht steht in der Baugruppe
  const isPRT = item.item_type === 'prt', ign = isPRT && w === 0;
  _showDynModal(`<div class="modal" style="max-width:400px">
    <div class="modal-head"><div class="modal-title">${_t('Gewicht: {number}', { number: esc(item.item_number) })}</div><button class="btn btn-icon btn-ghost" onclick="_hideDynModal()">&#x2715;</button></div>
    <div class="modal-body">
      <div class="form-row">
        <div class="fg"><label class="fl">${_t('Gewicht (g)')}</label><input class="fi" id="wm-weight" type="number" step="0.1" min="0"
          placeholder="${isASM && effW != null ? fmtN(effW, 1) + ' ' + _t('(aus Stückliste)') : _t('z.B. 45.5')}"
          value="${w != null && !ign ? w : ''}" ${ign ? 'disabled' : ''} onkeydown="if(event.key==='Enter')saveWeightModal(${item.id})"></div>
      </div>
      ${isPRT ? `<label style="display:flex;align-items:flex-start;gap:8px;margin:2px 0 10px;font-size:13px;color:var(--t2);cursor:pointer">
        <input type="checkbox" id="wm-ignore" ${ign ? 'checked' : ''} style="margin-top:2px" onchange="const i=document.getElementById('wm-weight');i.disabled=this.checked;if(this.checked)i.value='';else i.focus()">
        <span>${_t('Gewicht ignorieren')}<br><span style="color:var(--t3)">${_t('Das Teil kommt nur in einer Baugruppe vor, das Gewicht steht dort. Zählt für die Freigabe als hinterlegt (0 g).')}</span></span>
      </label>` : ''}
      <div style="font-size:13px;color:var(--t3)">${_t('Gilt für die geöffnete Revision.')}${isASM ? ' ' + _t('Leer lassen: Summe aus der Stückliste.') : ''}</div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Abbrechen')}</button>
      <button class="btn btn-primary" onclick="saveWeightModal(${item.id})">${_t('Speichern')}</button>
    </div>
  </div>`);
  if (!ign) document.getElementById('wm-weight')?.select();
}

async function saveWeightModal(itemId) {
  const val = V('wm-weight').trim();
  const weight = document.getElementById('wm-ignore')?.checked ? 0 : val === '' ? null : parseFloat(val);
  if (weight != null && (isNaN(weight) || weight < 0)) return toast(_t('Ungültiges Gewicht'), 'err');
  const rev = _selRev(itemId);
  if (!rev) return;
  try {
    await _putItemPatch(itemId, { weight_g: weight, revision_id: rev.id });
    _hideDynModal();
    toast(_t('Gewicht gespeichert'), 'ok');
    // Neu zeichnen: Freigabe-Hinweis („fehlt noch: Gewicht“) und Datenblatt
    state.item = await api('/api/items/' + itemId);
    renderItemDetail(state.item, state.activeRevId);
    if (state.project) refreshProjectTree();   // Baum zeigt Gewicht je Revision
    else if (state.view === 'parts') renderPartsList();
  } catch (e) { toast(_t('Fehler:') + ' ' + e, 'err'); }
}

// Einzige Stelle, an der der Verkaufspreis eines bestehenden Items geändert
// wird — auch bei freigegebener Revision. Der Preis ist kaufmännisch: keine
// neue Revision, dafür ein Protokolleintrag mit alt → neu und Grund.
// Bei Baugruppen steht die Summe der Teilpreise in der Kalkulation zum Vergleich (_pmBomHtml).
function openPriceModal(itemId) {
  const item = state.item;
  if (!item || item.id !== itemId) return;
  const rev = _selRev(itemId);
  const price = revPrice(item, rev);
  // Kalkulation wie im Auftrag: Herstellkosten aus .3mf/Stückliste, Vorschlag mit Aufschlag
  const calc = item.item_type !== 'doc';
  const num = (id, label, opts = {}) => `<div class="fg"><label class="fl"${opts.title ? ` title="${esc(opts.title)}"` : ''}>${label}</label>
      <input class="fi" type="number" id="${id}" min="${opts.min ?? 0}" step="${opts.step || 0.25}" placeholder="${opts.ph || '0'}"${opts.value != null ? ` value="${opts.value}"` : ''} oninput="_calcPmCost()"></div>`;
  const calcBlock = !calc ? '' : `<details class="li-calc" id="pm-calc" open>
      <summary><span class="li-calc-title">${_t('Kalkulation')}</span><span id="pm-calc-sum" class="li-calc-sum"></span></summary>
      <div class="li-calc-grid">
        <div class="li-calc-in">
          <div class="form-row cols2">
            ${num('pm-qty', _t('Losgrösse (Stk)'), { min: 1, step: 1, value: 1, ph: '1', title: _t('Für wie viele Stück gerechnet wird — das Rüsten verteilt sich darauf') })}
            <div class="fg"></div>
          </div>
          <div class="li-grp">${_t('Druck')}</div>
          <div class="form-row cols2">
            <div class="fg"><label class="fl">${_t('Rohmaterial')}</label>
              <div style="position:relative">
                <input class="fi" id="pm-rawmat-search" placeholder="${_t('automatisch')}" autocomplete="off"
                  oninput="_rmSearch(this.value,'pm-rawmat-results','pm-rawmat')" onfocus="_rmSearch(this.value,'pm-rawmat-results','pm-rawmat')"
                  onblur="setTimeout(()=>{const r=document.getElementById('pm-rawmat-results');if(r)r.style.display='none'},200)">
                <div id="pm-rawmat-results" style="display:none;position:absolute;z-index:400;left:0;right:0;top:100%;background:var(--bg2);border:1px solid var(--line2);border-radius:var(--r);box-shadow:0 8px 24px rgba(0,0,0,.5);max-height:220px;overflow-y:auto"></div>
              </div>
              <input type="hidden" id="pm-rawmat">
            </div>
            <div class="fg"><label class="fl">${_t('Drucker')}</label>
              <select class="fs" id="pm-printer" onchange="_calcPmCost()"><option value="">${_t('automatisch')}</option></select></div>
          </div>
          <div class="form-row cols2">
            ${num('pm-grams', _t('Filament (g/Stk)'), { step: 1, ph: 'auto', title: _t('Leer: aus den Druckparametern (.3mf), inkl. Stützen') })}
            ${num('pm-print-hours', _t('Druckzeit (h/Stk)'), { title: _t('Leer: aus den Druckparametern (.3mf)') })}
          </div>
          <div class="li-grp">${_t('Arbeit')}</div>
          <div class="form-row cols2">
            ${num('pm-hours', _t('Arbeit (h/Stk)'), { title: _t('Nachbearbeiten, Montieren, Verpacken … pro Stück') })}
            ${num('pm-setup-hours', _t('Rüsten (h, einmal)'), { title: _t('Drucker vorbereiten, Platten einrichten, Slicen — zählt einmal für die ganze Position, nicht pro Stück') })}
          </div>
          <div class="li-grp">${_t('Zuschläge')}</div>
          <div class="form-row cols2" style="margin-bottom:0">
            ${num('pm-external', _t('Fremdleistung (CHF/Stk)'), { step: 0.05, title: _t('Lackieren, Gewindeeinsätze, Zukauf … pro Stück') })}
            ${num('pm-markup', _t('Aufschlag (%)'), { step: 1, ph: 'auto', title: _t('Leer: Vorgabe aus den Einstellungen') })}
          </div>
        </div>
        <div id="pm-cost-hint" class="li-calc-out"></div>
      </div>
      <div id="pm-calc-hist"></div>
    </details>`;
  _showDynModal(`<div class="modal${calc ? ' li-modal' : ''}" style="max-width:${calc ? 880 : 400}px">
    <div class="modal-head"><div class="modal-title">${_t('Verkaufspreis: {number}', { number: esc(item.item_number) })}${rev ? ' · rev' + esc(rev.rev) : ''}</div><button class="btn btn-icon btn-ghost" onclick="_hideDynModal()">&#x2715;</button></div>
    <div class="modal-body">
      <div class="form-row${calc ? ' cols2' : ''}">
        <div class="fg"><label class="fl">${_t('Verkaufspreis (CHF)')}</label><input class="fi" id="pm-price" type="number" step="0.01" min="0" placeholder="0.00"
          value="${price != null ? price : ''}" oninput="_calcPmCost()" onkeydown="if(event.key==='Enter')savePriceModal(${item.id})"></div>
        <div class="fg"><label class="fl">${_t('Grund (optional)')}</label><input class="fi" id="pm-reason" placeholder="${_t('z.B. Zulieferer teurer')}"
          onkeydown="if(event.key==='Enter')savePriceModal(${item.id})"></div>
      </div>
      ${calcBlock}
      <div style="font-size:13px;color:var(--t3);margin-top:${calc ? 12 : 0}px">${_t('Gilt für {rev} und braucht keine neue Revision. Die Änderung steht im Protokoll; bestehende Angebote und Aufträge behalten ihren Preis.', { rev: rev ? 'rev' + esc(rev.rev) : _t('die aktive Revision') })}</div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Abbrechen')}</button>
      <button class="btn btn-primary" onclick="savePriceModal(${item.id})">${_t('Speichern')}</button>
    </div>
  </div>`);
  window._pmCalc = null;
  window._pmCalcs = [];
  window._pmLoaded = null;
  document.getElementById('pm-price')?.select();
  if (!calc) return;
  // Rohmaterial und Drucker laden, dann rechnen
  Promise.all([
    state.rawMaterials?.length ? null : api('/api/raw-materials').then(m => { state.rawMaterials = m; }).catch(() => {}),
    state.printers?.length ? null : api('/api/printers').then(p => { state.printers = p; }).catch(() => {}),
  ]).then(() => {
    const sel = document.getElementById('pm-printer');
    if (sel) sel.innerHTML = `<option value="">${_t('automatisch')}</option>` + (state.printers || [])
      .map(p => `<option value="${esc(p.name)}">${esc(p.name)} (${fmtCHF(p.cost_per_hour)}/h)</option>`).join('');
    return rev ? api(`/api/revisions/${rev.id}/price-calcs`).catch(() => []) : [];
  }).then(calcs => {
    // Die zuletzt gespeicherte Rechnung wieder eintragen — so sieht man, was gerechnet wurde
    window._pmCalcs = calcs || [];
    if (window._pmCalcs[0]) _pmLoadCalc(window._pmCalcs[0].id, true);
    else _calcPmCost();
    _pmRenderHist();
  });
}

// Eine gespeicherte Kalkulation in die Felder laden (Verlauf: „Laden“)
function _pmLoadCalc(id, quiet) {
  const c = (window._pmCalcs || []).find(x => x.id === id);
  if (!c) return;
  const f = c.form || {}, o = f.calc || {};
  const val = v => v == null ? '' : v;
  set('pm-qty', f.quantity || 1);
  _rmSetValue('pm-rawmat', f.raw_material_id || '');
  const sel = document.getElementById('pm-printer');
  if (sel) sel.value = [...sel.options].some(op => op.value === f.printer_name) ? f.printer_name : '';
  set('pm-grams', val(o.grams)); set('pm-print-hours', val(f.estimated_print_hours));
  set('pm-hours', val(f.estimated_hours)); set('pm-setup-hours', val(f.setup_hours));
  set('pm-external', val(o.external)); set('pm-markup', val(o.markup_pct));
  window._pmLoaded = c;
  if (!quiet) toast(_t('Kalkulation vom {date} geladen', { date: fmtDate(c.created_at) }), 'ok');
  _pmRenderHist();
  _calcPmCost();
}

// Verlauf der gespeicherten Kalkulationen dieser Revision, neuste zuerst
function _pmHistHtml(calcs, loadedId) {
  if (!calcs?.length) return '';
  const cell = (v, strong) => `<span style="font-family:var(--mono)${strong ? ';color:var(--t1)' : ''}">${v}</span>`;
  return `<div class="pm-hist">
    <div class="li-grp">${_t('Gespeicherte Kalkulationen')}</div>
    ${calcs.map(c => `<div class="pm-hist-row${c.id === loadedId ? ' loaded' : ''}">
      <span>${fmtDate(c.created_at)}${c.user_name ? ' · ' + esc(c.user_name) : ''}</span>
      <span>${_t('{n} Stk', { n: fmtN(c.quantity || 1, 0) })}</span>
      <span>${_t('Herst.')} ${cell(fmtCHF(c.per_piece))}</span>
      <span>${_t('Vorschlag')} ${cell(c.suggested_price != null ? fmtCHF(c.suggested_price) : '—')}</span>
      <span>${_t('Preis')} ${cell(c.price != null ? fmtCHF(c.price) : '—', true)}</span>
      ${c.id === loadedId ? `<span class="pm-hist-tag">${_t('geladen')}</span>`
        : `<button class="btn btn-ghost btn-sm" onclick="_pmLoadCalc(${c.id})">${_t('Laden')}</button>`}
    </div>`).join('')}
  </div>`;
}
function _pmRenderHist() {
  const el = document.getElementById('pm-calc-hist');
  if (el) el.innerHTML = _pmHistHtml(window._pmCalcs, window._pmLoaded?.id);
}

// Rechner im Preisdialog: dieselbe Rechnung wie im Auftrag, ohne Auftrag.
// Stundensatz der angemeldeten Person, sonst der Standard; Eingaben werden nicht gespeichert.
let _pmCalcTimer = null, _pmCalcSeq = 0;
function _calcPmCost() {
  clearTimeout(_pmCalcTimer);
  _pmCalcTimer = setTimeout(_doCalcPmCost, 150);
}
function _pmPosition() {
  const item = state.item;
  return {
    item_id: item?.id, revision_id: _selRev(item?.id)?.id || null,
    quantity: parseFloat(V('pm-qty')) || 1, raw_material_id: +V('pm-rawmat') || null, printer_name: V('pm-printer') || '',
    estimated_print_hours: _numOrNull(V('pm-print-hours')), estimated_hours: _numOrNull(V('pm-hours')),
    setup_hours: _numOrNull(V('pm-setup-hours')), discount_pct: 0, unit_price: V('pm-price'),
    calc: { grams: _numOrNull(V('pm-grams')), external: _numOrNull(V('pm-external')), markup_pct: _numOrNull(V('pm-markup')) },
  };
}
// Gleiche Eingaben wie die geladene Kalkulation, aber andere Kosten: Einkaufspreis,
// Druckparameter oder Sätze haben sich seither geändert
function _pmChangedHtml(loaded, pos, c) {
  const per = c?.result?.per_piece;
  if (!loaded || !(per > 0) || loaded.per_piece == null || Math.abs(per - loaded.per_piece) < 0.005) return '';
  const f = loaded.form || {}, o = f.calc || {}, n = v => v == null ? null : +v;
  const same = (f.quantity || 1) === pos.quantity && (f.raw_material_id || null) === pos.raw_material_id
    && (f.printer_name || '') === pos.printer_name && n(f.estimated_print_hours) === pos.estimated_print_hours
    && n(f.estimated_hours) === pos.estimated_hours && n(f.setup_hours) === pos.setup_hours
    && n(o.grams) === pos.calc.grams && n(o.external) === pos.calc.external && n(o.markup_pct) === pos.calc.markup_pct;
  if (!same) return '';
  return `<div style="font-size:12px;color:var(--amber);margin-bottom:8px">⚠ ${_t('Seit {date} geändert: Herstellkosten {old} → {new} pro Stk (Einkaufspreis, Druckparameter oder Sätze)',
    { date: fmtD(String(loaded.created_at).slice(0, 10)), old: fmtCHF(loaded.per_piece), new: fmtCHF(per) })}</div>`;
}
// Baugruppe: Summe der Verkaufspreise der Teile als zweiter Anhaltspunkt — übernehmen
// setzt den Preis und den Grund wie früher der Knopf „BOM übernehmen“
function _pmBomHtml(price) {
  const item = state.item;
  const rev = item && _selRev(item.id);
  if (item?.item_type !== 'asm' || !rev?.bom?.length) return '';
  const sum = bomPriceSum(rev.bom);
  if (!(sum > 0)) return '';
  const unpriced = rev.bom.filter(b => b.default_price == null).length;
  const same = Math.abs((parseFloat(price) || 0) - sum) < 0.005;
  return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;border-top:1px solid var(--line2);padding-top:6px;margin-top:6px;font-size:13px">
    <span style="color:var(--t3)">${_t('Summe der Teilpreise')}${unpriced ? ` <span style="font-size:11px;color:var(--amber)">(${_t('{n} ohne Preis', { n: unpriced })})</span>` : ''}</span>
    <div style="display:flex;align-items:center;gap:8px"><span style="font-family:var(--mono)">${fmtCHF(sum)}</span>
      ${same ? '<span style="font-size:12px;color:var(--green)">✓</span>'
        : `<button class="btn btn-ghost btn-sm" onclick="set('pm-price','${sum.toFixed(2)}');set('pm-reason',_t('Aus BOM übernommen'));_calcPmCost()">${_t('Übernehmen')}</button>`}</div>
  </div>`;
}
async function _doCalcPmCost() {
  const hint = document.getElementById('pm-cost-hint');
  if (!hint || !state.item) return;
  const pos = _pmPosition();
  const seq = ++_pmCalcSeq;
  const r = await api('/api/calc/preview', 'POST', { positions: [pos] }).catch(() => null);
  if (seq !== _pmCalcSeq || !r || !document.getElementById('pm-cost-hint')) return;
  const c = r.positions[0];
  window._pmCalc = c;
  const ph = (id, v, src) => { const el = document.getElementById(id); if (el) el.placeholder = src !== 'manual' && v > 0 ? fmtN(v, v < 10 ? 2 : 0) : '0'; };
  ph('pm-grams', c.inputs.grams, c.sources.grams);
  ph('pm-print-hours', c.inputs.print_h, c.sources.print_h);
  const mk = document.getElementById('pm-markup'); if (mk) mk.placeholder = fmtN(r.params.markup_pct, 0);
  hint.innerHTML = _pmChangedHtml(window._pmLoaded, pos, c)
    + ((_liCalcHtml(c, r.params, pos, 0, { priceId: 'pm-price', recalc: '_calcPmCost()', itemRow: false }) + _pmBomHtml(pos.unit_price))
    || `<div class="li-calc-empty">${_t('Keine Druckparameter und keine Stückliste: links Werte eintragen — dann rechnet PLM die Herstellkosten und schlägt einen Preis vor.')}</div>`);
  const sum = document.getElementById('pm-calc-sum');
  if (sum) sum.textContent = _liCalcSummary(c, pos, 0);
}

// Hinweise: je Art ein Feld neben den Notizen, als Banner über dem Teil.
// Leer lassen entfernt einen Hinweis. Jede Änderung steht im Protokoll.
function openItemHintsModal(itemId) {
  const item = state.item;
  if (!item || item.id !== itemId) return;
  _showDynModal(`<div class="modal" style="max-width:480px">
    <div class="modal-head"><div class="modal-title">⚠ ${_t('Hinweise: {number}', { number: esc(item.item_number) })}</div><button class="btn btn-icon btn-ghost" onclick="_hideDynModal()">&#x2715;</button></div>
    <div class="modal-body">
      ${HINT_KINDS.map(([k, label, where, ph]) => `<div class="form-row">
        <div class="fg"><label class="fl" style="color:var(--red)">${label} <span class="important-note-sub">· ${where}</span></label>
          <textarea class="ft" id="ihm-${k}" rows="2" placeholder="${esc(ph)}">${esc(item[k] || '')}</textarea></div>
      </div>`).join('')}
      <div style="font-size:13px;color:var(--t3)">${_t('Alle Hinweise stehen über den Tabs des Teils, auf Datenblatt und Prüfprotokoll. Leer lassen entfernt einen Hinweis.')}</div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Abbrechen')}</button>
      <button class="btn btn-primary" onclick="saveItemHints(${item.id})">${_t('Speichern')}</button>
    </div>
  </div>`);
  document.getElementById('ihm-hint_design')?.focus();
}

async function saveItemHints(itemId) {
  const patch = Object.fromEntries(HINT_KINDS.map(([k]) => [k, V('ihm-' + k).trim()]));
  try {
    await _putItemPatch(itemId, patch);
    _hideDynModal();
    toast(_t('Hinweise gespeichert'), 'ok');
    const item = await api('/api/items/' + itemId);
    state.item = item;
    renderItemDetail(item, state.activeRevId);
  } catch (e) { toast(_t('Fehler:') + ' ' + e, 'err'); }
}

// Beschreibung der gewählten Revision — in jeder Revision änderbar, auch
// freigegeben; die übrigen Revisionen behalten ihren Text
function openDescModal(itemId) {
  const item = state.item;
  if (!item || item.id !== itemId) return;
  const rev = _selRev(itemId);
  if (!rev) return;
  _showDynModal(`<div class="modal" style="max-width:520px">
    <div class="modal-head"><div class="modal-title">${_t('Beschreibung: {number}', { number: esc(item.item_number) })}</div><button class="btn btn-icon btn-ghost" onclick="_hideDynModal()">&#x2715;</button></div>
    <div class="modal-body">
      <div class="form-row">
        <div class="fg"><textarea class="ft" id="dm-desc" rows="6">${esc(revDesc(item, rev))}</textarea></div>
      </div>
      <div style="font-size:13px;color:var(--t3)">${_t('Gilt nur für die geöffnete Revision und braucht keine neue. Die anderen Revisionen behalten ihren Text; die Änderung steht in der Historie.')}</div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Abbrechen')}</button>
      <button class="btn btn-primary" onclick="saveDescModal(${item.id})">${_t('Speichern')}</button>
    </div>
  </div>`);
  document.getElementById('dm-desc')?.focus();
}

async function saveDescModal(itemId) {
  const rev = _selRev(itemId);
  if (!rev) return;
  try {
    await _putItemPatch(itemId, { rev_description: V('dm-desc'), revision_id: rev.id });
    _hideDynModal();
    toast(_t('Beschreibung gespeichert'), 'ok');
    const item = await api('/api/items/' + itemId);
    state.item = item;
    renderItemDetail(item, state.activeRevId);
  } catch (e) { toast(_t('Fehler:') + ' ' + e, 'err'); }
}

async function savePriceModal(itemId) {
  const val = V('pm-price').trim();
  const price = val === '' ? null : parseFloat(val);
  if (price != null && (isNaN(price) || price < 0)) return toast(_t('Ungültiger Preis'), 'err');
  try {
    const rev = _selRev(itemId);
    // Vorschlag übernommen und kein Grund: das steht dann im Protokoll
    const sugg = window._pmCalc?.suggested_price;
    const reason = V('pm-reason').trim() || (price != null && sugg != null && Math.abs(price - sugg) < 0.005 ? _t('aus Kalkulation') : '');
    // Rechner offen: die Rechnung mit dem Preis festhalten (Verlauf der Revision)
    const withCalc = !!document.getElementById('pm-cost-hint') && rev;
    const form = withCalc ? _pmPosition() : null;
    await _putItemPatch(itemId, { default_price: price, price_reason: reason, ...(rev ? { revision_id: rev.id } : {}) });
    if (withCalc) await api(`/api/revisions/${rev.id}/price-calcs`, 'POST', { form, price })
      .catch(e => toast(_t('Kalkulation nicht gespeichert:') + ' ' + e, 'err'));
    _hideDynModal();
    toast(_t('Verkaufspreis gespeichert'), 'ok');
    const item = await api('/api/items/' + itemId);
    state.item = item;
    renderItemDetail(item, state.activeRevId);
    if (state.project) refreshProjectTree();
    else if (state.view === 'parts') renderPartsList();
  } catch (e) { toast(_t('Fehler:') + ' ' + e, 'err'); }
}

// ── ITEM CRUD ─────────────────────────────────────────────────
async function openEditItemModal(id) {
  const item = await api('/api/items/' + id);
  set('eim-id', id);
  set('eim-name', item.name);
  set('eim-url', item.source_url || '');
  // Beschreibung und Gewicht der gewählten Revision
  const selRev = (item.revisions || []).find(r => r.id === state.activeRevId) || (item.revisions || [])[0];
  set('eim-desc', revDesc(item, selRev));
  set('eim-weight', revWeight(item, selRev) ?? '');
  set('eim-rev-id', selRev?.id || '');
  const wl = document.getElementById('eim-weight-label');
  if (wl) wl.textContent = _t('Gewicht (g)') + (selRev ? ' · rev' + selRev.rev : '');
  // Nur in der offenen Revision änderbar — sonst nur anzeigen
  const wLock = revWeightLock(item, selRev);
  const wIn = document.getElementById('eim-weight');
  if (wIn) { wIn.disabled = !!wLock; wIn.title = wLock || ''; }
  if (wl && wLock) wl.textContent += ' 🔒';
  const clSel = document.getElementById('eim-classification');
  // Ein Wert, der nicht (mehr) in der Liste steht, bleibt wählbar — sonst ginge
  // er beim Speichern stillschweigend verloren
  const classNames = getClassifications().map(c => c.name);
  const orphan = item.classification && !classNames.some(n => n.toLowerCase() === item.classification.toLowerCase());
  clSel.innerHTML = '<option value="">' + _t('— keine —') + '</option>'
    + classNames.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('')
    + (orphan ? `<option value="${esc(item.classification)}">${esc(item.classification)} ${_t('(nicht in der Liste)')}</option>` : '');
  clSel.value = item.classification || '';
  _eimAttrs = { ...(item.attributes || {}) };
  document.getElementById('eim-attrs').innerHTML = '';
  _renderEditAttrs();
  document.getElementById('eim-title').textContent = _t('Bearbeiten: {number}', { number: item.item_number });
  openModal('editItemModal');
}

// Eigenschaften der gewählten Klassifizierung. Beim Wechsel bleiben getippte
// Werte erhalten, falls man zurückwechselt.
let _eimAttrs = {};
function _renderEditAttrs() {
  const box = document.getElementById('eim-attrs');
  if (!box) return;
  box.querySelectorAll('[data-attr]').forEach(i => { _eimAttrs[i.dataset.attr] = i.value; });
  const fields = classFieldsOf(document.getElementById('eim-classification').value);
  box.innerHTML = fields.length ? `<div class="form-row cols2">${fields.map(f => `<div class="fg">
      <label class="fl">${esc(f.label)}${f.required ? ` <span style="color:var(--amber)" title="${_t('Pflicht für die Freigabe')}">*</span>` : ''}</label>
      <input class="fi" data-attr="${esc(f.id)}" value="${esc(_eimAttrs[f.id] || '')}" maxlength="200"></div>`).join('')}</div>
    ${fields.some(f => f.required) ? `<div style="font-size:12px;color:var(--t4);margin-top:-4px">* ${_t('Pflicht für die Freigabe')}</div>` : ''}` : '';
}

async function saveEditItem() {
  const id = V('eim-id');
  const name = V('eim-name');
  if (!name) return toast(_t('Name fehlt'), 'err');
  const attributes = {};
  document.querySelectorAll('#eim-attrs [data-attr]').forEach(i => { attributes[i.dataset.attr] = i.value; });
  // Preis bleibt unberührt — der läuft über openPriceModal.
  // Beschreibung und Gewicht gelten für die Revision, die beim Öffnen gewählt war.
  const revId = V('eim-rev-id') ? parseInt(V('eim-rev-id')) : null;
  await _putItemPatch(id, {
    name, source_url: V('eim-url')||null,
    ...(revId ? { revision_id: revId, rev_description: V('eim-desc') } : { description: V('eim-desc') }),
    ...(document.getElementById('eim-weight')?.disabled ? {} : {
      weight_g: V('eim-weight') ? parseFloat(V('eim-weight')) : null,
    }),
    classification: document.getElementById('eim-classification').value || null,
    attributes
  });
  toast(_t('Name gespeichert'), 'ok');
  closeModal('editItemModal');
  const item = await api('/api/items/' + id);
  state.item = item;
  renderItemDetail(item, state.activeRevId);
  if (state.project) openProject(state.project.id);
  else if (state.view === 'parts') renderPartsList();
}

// Ohne projectId (Ansicht „Teile“) muss ein Projekt gewählt werden —
// die Nummer des Teils hängt an ihm.
async function openItemModal(projectId, parentId, type) {
  set('im-name',''); set('im-desc',''); set('im-url',''); set('im-price','');
  set('im-project-id', projectId || '');
  const row = document.getElementById('im-project-row');
  if (row) {
    row.style.display = projectId ? 'none' : '';
    if (!projectId) {
      const projects = await api('/api/projects').catch(() => []);
      const sel = document.getElementById('im-project-sel');
      sel.innerHTML = '<option value="">' + _t('— Projekt wählen —') + '</option>'
        + projects.map(p => `<option value="${p.id}">${esc(p.number)} · ${esc(p.name)}</option>`).join('');
      // Vorschlag: Projekt des offenen Teils, sonst das zuletzt gewählte
      const guess = String(state.item?.project_id || localStorage.getItem('plm_last_item_project') || '');
      sel.value = projects.some(p => String(p.id) === guess) ? guess : '';
    }
  }
  set('im-parent-id', parentId||'');
  document.getElementById('im-type').value = type||'prt';
  document.getElementById('im-phantom').checked = false;
  _imTypeChanged();
  openModal('itemModal');
}
// Titel nach Typ; die Wahl „virtuell“ gibt es nur bei Baugruppen
function _imTypeChanged() {
  const type = V('im-type');
  document.getElementById('im-title').textContent = type==='asm' ? _t('Neue Baugruppe') : type==='doc' ? _t('Neues Dokument') : _t('Neues Part');
  document.getElementById('im-phantom-row').style.display = type === 'asm' ? '' : 'none';
}

async function saveItem() {
  const name = V('im-name'); if (!name) return toast(_t('Name fehlt'),'err');
  const projectId = V('im-project-id') || V('im-project-sel');
  if (!projectId) return toast(_t('Bitte ein Projekt wählen — die Nummer hängt daran'), 'err');
  if (!V('im-project-id')) try { localStorage.setItem('plm_last_item_project', projectId); } catch {}
  const parentId = V('im-parent-id');
  const body = { name, description: V('im-desc'), item_type: V('im-type'), parent_id: parentId||null, source_url: V('im-url')||null, default_price: V('im-price') ? parseFloat(V('im-price')) : null,
    phantom: V('im-type') === 'asm' && document.getElementById('im-phantom').checked };
  const newItem = await api(`/api/projects/${projectId}/items`,'POST',body);
  toast(_t('Item angelegt'),'ok'); closeModal('itemModal');
  if (state.view === 'parts') await renderPartsList(); else await openProject(projectId);
  loadStats();
  if (newItem?.id) openItemDetail(newItem.id);
}

async function deleteItem(id) {
  if (!confirm(_t('Item und alle Revisionen / Dateien löschen?'))) return;
  await api(`/api/items/${id}`,'DELETE');
  toast(_t('Item gelöscht'),'ok'); closeDetail();
  if (state.project) openProject(state.project.id);
  else if (state.view === 'parts') renderPartsList();
}

async function deleteRevision(revId, itemId) {
  if (!confirm(_t('Diese Revision (DFT) und alle zugehörigen Dateien löschen?'))) return;
  try {
    await api(`/api/revisions/${revId}`, 'DELETE');
    toast(_t('Revision gelöscht'), 'ok');
    const fresh = await api(`/api/items/${itemId}`);
    openItemDetail(fresh.id);
  } catch (e) {
    toast(e.message || _t('Fehler beim Löschen'), 'err');
  }
}

// Neue Revision ohne Freigabelauf — der Weg im einfachen Workflow.
async function createNextRevision(itemId) {
  try {
    const rev = await api(`/api/items/${itemId}/revisions`, 'POST', {});
    toast(`rev${rev.rev} angelegt`, 'ok');
    const fresh = await api(`/api/items/${itemId}`);
    state.item = fresh;
    state.activeRevId = rev.id;
    renderItemDetail(fresh, rev.id);
  } catch (e) {
    toast(e.message || _t('Revision konnte nicht angelegt werden'), 'err');
  }
}

// ── REVISION / STATUS ─────────────────────────────────────────
const statusHints = {
  REV: _t('Revision geht in Review und ist bis zur Freigabe gesperrt. Freigeben muss danach eine zweite Person (oder ein Admin).'),
  DFT: _t('Revision zurück auf Entwurf setzen.'),
  REL: _t('Revision freigeben. Alle vorherigen REL-Revisionen werden auf OBS gesetzt.'),
  ECO: _t('Änderung (ECO) starten. Die aktuelle Revision wird gesperrt (ECO). Eine neue DFT-Revision wird automatisch angelegt und übernimmt Dateien, Stückliste und Druckparameter.'),
  OBS: _t('Revision als veraltet markieren.')
};

async function openStatusModal(revId, targetStatus) {
  // Was für die Freigabe Pflicht ist, prüft der Server (Einstellungen → Klassifizierungen);
  // fehlt etwas, ist „Freigeben“ schon gesperrt
  set('sm-rev-id', revId); set('sm-target-status', targetStatus);
  set('sm-desc',''); set('sm-eco','');
  document.getElementById('sm-title').textContent = `Status → ${targetStatus}`;
  document.getElementById('sm-hint').textContent = (statusHints[targetStatus]||'')
    + (targetStatus === 'REL' && state.item?.phantom
      ? ' ' + _t('Virtuelle Baugruppe: Positionen ohne feste Revision werden auf ihre aktuelle Revision fixiert.') : '');
  document.getElementById('sm-eco-row').style.display = targetStatus==='ECO' ? 'block':'none';
  openModal('statusModal');
}

async function doStatusChange() {
  const revId = V('sm-rev-id'); const status = V('sm-target-status');
  // Wer freigibt, setzt der Server aus der gewählten Person
  const body = { status, description: V('sm-desc'), eco_reason: V('sm-eco') };
  const res = await api(`/api/revisions/${revId}/status`,'PUT',body);
  toast(`Status → ${status}`,'ok'); closeModal('statusModal');
  // Virtuelle Baugruppe: der Server hat die Positionen auf ihre aktuelle Revision fixiert
  if (res?.pinned) toast(_t('{n} Positionen auf ihre aktuelle Revision fixiert', { n: res.pinned }), 'ok');
  if (state.item) {
    const item = await api(`/api/items/${state.item.id}`);
    state.item = item;
    // After ECO: navigate to the newly created DFT revision (newest), otherwise stay on current rev
    const newRev = status === 'ECO'
      ? (item.revisions?.find(r => r.status === 'DFT') || item.revisions?.[0])
      : (item.revisions?.find(r => r.id === parseInt(revId)) || item.revisions?.find(r => r.id === state.activeRevId) || item.revisions?.[0]);
    state.activeRevId = newRev?.id;
    renderItemDetail(item, newRev?.id);
  }
  refreshProjectTree();
}

// ── DATASETS ─────────────────────────────────────────────────
let upFiles = [];
function openUploadModal(revId, itemNumber, rev) {
  upFiles=[];
  state.uploadItemNumber = itemNumber || '';
  state.uploadRev = rev || '';
  set('up-rev-id',revId); set('up-ver','1'); set('up-notes','');
  document.getElementById('upPreview').innerHTML='';
  document.getElementById('upInput').value='';
  // Show auto-rename hint
  const hint = document.getElementById('up-rename-hint');
  if (hint) hint.textContent = itemNumber ? _t('Dateien werden umbenannt zu: {name}', { name: itemNumber + '_rev' + rev + '_NNN.ext' }) : '';
  openModal('uploadModal');
}

function setupUploadDrag() {
  const zone = document.getElementById('upZone');
  document.getElementById('upInput').addEventListener('change', e => handleFiles(e.target.files));
  zone.addEventListener('dragover', e=>{e.preventDefault();zone.classList.add('drag')});
  zone.addEventListener('dragleave', ()=>zone.classList.remove('drag'));
  zone.addEventListener('drop', e=>{e.preventDefault();zone.classList.remove('drag');handleFiles(e.dataTransfer.files)});
}

function handleFiles(files) {
  upFiles = [...upFiles, ...Array.from(files)];
  const itemNumber = state.uploadItemNumber || '';
  const rev = state.uploadRev || '';
  document.getElementById('upPreview').innerHTML = upFiles.map((f,i) => {
    const newName = itemNumber ? buildUploadName(f.name, itemNumber, rev, i) : f.name;
    const renamed = itemNumber && newName !== f.name;
    return `<div style="display:flex;align-items:center;gap:8px;padding:6px 8px;background:var(--bg0);border:1px solid var(--line);border-radius:var(--r);margin-top:5px;font-size:13px">
      &#x1F4C4; <div style="flex:1;min-width:0">
        ${renamed ? `<div style="color:var(--t3);text-decoration:line-through;font-size:13px">${esc(f.name)}</div>` : ''}
        <div style="color:${renamed?'var(--teal)':'var(--t1)'}">${esc(newName)}</div>
      </div>
      <span style="color:var(--t3);font-size:13px;flex-shrink:0">${fmtSize(f.size)}</span>
    </div>`;
  }).join('');
}

function buildUploadName(originalName, itemNumber, rev, index) {
  // Build: 0028-asm-001-prt-007_rev1_001.stl
  const ext = originalName.includes('.') ? originalName.slice(originalName.lastIndexOf('.')) : '';
  const base = itemNumber + '_rev' + rev + '_' + String(index+1).padStart(3,'0');
  return base + ext;
}

async function doUpload() {
  if (!upFiles.length) return toast(_t('Keine Datei ausgewählt'),'err');
  const files = await prepareImageUploads(upFiles);   // Bilder: Original oder komprimiert
  if (!files) return;
  const revId = V('up-rev-id');
  const itemNumber = state.uploadItemNumber || '';
  const rev = state.uploadRev || '';
  document.getElementById('upBtn').textContent = _t('Hochladen...');
  try {
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const newName = itemNumber ? buildUploadName(f.name, itemNumber, rev, i) : f.name;
      // Rename file by creating a new File object with the new name
      const renamedFile = itemNumber ? new File([f], newName, { type: f.type }) : f;
      const fd = new FormData();
      fd.append('file', renamedFile);
      fd.append('version', V('up-ver'));
      fd.append('notes', V('up-notes'));
      await apiForm('/api/revisions/'+revId+'/datasets', fd);
    }
  } catch {   // apiForm meldet den Fehler
    document.getElementById('upBtn').textContent = _t('Hochladen');
    return;
  }
  document.getElementById('upBtn').textContent = _t('Hochladen');
  toast(_t(files.length === 1 ? '1 Datei hochgeladen' : '{n} Dateien hochgeladen', { n: files.length }),'ok');
  closeModal('uploadModal');
  if (state.item) await switchRev(state.item.id, parseInt(revId));
}

function openEditDatasetModal(id, name, notes) {
  set('dsed-id', id); set('dsed-name', name); set('dsed-notes', notes);
  openModal('datasetEditModal');
}
async function saveDatasetEdit() {
  const id = V('dsed-id');
  await api(`/api/datasets/${id}`, 'PUT', { original_name: V('dsed-name'), notes: V('dsed-notes') });
  toast(_t('Gespeichert'), 'ok'); closeModal('datasetEditModal');
  if (state.item) { const item = await api(`/api/items/${state.item.id}`); state.item = item; renderItemDetail(item, state.activeRevId); }
}

async function delDataset(dsId, revId) {
  if (!confirm(_t('Datei löschen?'))) return;
  await api(`/api/datasets/${dsId}`,'DELETE');
  toast(_t('Datei gelöscht'),'ok');
  if (state.item) await switchRev(state.item.id, revId);
}

// ── BOM ───────────────────────────────────────────────────────
function setBomTab(tab) {
  document.getElementById('bom-pane-item').style.display = tab === 'item' ? '' : 'none';
  document.getElementById('bom-pane-std').style.display  = tab === 'std'  ? '' : 'none';
  document.getElementById('bom-tab-item').className = 'btn btn-sm ' + (tab === 'item' ? 'btn-primary' : 'btn-ghost');
  document.getElementById('bom-tab-std').className  = 'btn btn-sm ' + (tab === 'std'  ? 'btn-primary' : 'btn-ghost');
}

window._bomBasket = [];
window._bomSearchCache = {};

let _bomSearchTimer;
async function _bomItemSearch(q) {
  clearTimeout(_bomSearchTimer);
  const res = document.getElementById('bom-child-results');
  if (!q || q.length < 1) { res.style.display = 'none'; return; }
  _bomSearchTimer = setTimeout(async () => {
    const items = await api('/api/items-for-bom?q=' + encodeURIComponent(q)).catch(() => []);
    items.forEach(i => { window._bomSearchCache[i.id] = i; });
    if (!items.length) {
      res.innerHTML = '<div style="padding:10px;font-size:13px;color:var(--t3)">' + _t('Keine Treffer') + '</div>';
      res.style.display = 'block'; return;
    }
    res.innerHTML = items.map(i => {
      const rev = i.latest_revision;
      const sameProject = state.item && i.project_id === state.item.project_id;
      const inBasket = window._bomBasket.some(b => b.type === 'item' && b.id === i.id);
      return `<div onclick="_bomSelectItem(${i.id})"
        style="padding:8px 12px;cursor:pointer;display:flex;align-items:center;gap:8px;border-bottom:1px solid var(--line);${inBasket?'opacity:.4;pointer-events:none':''}"
        onmouseover="this.style.background='var(--bg3)'" onmouseout="this.style.background=''">
        ${_itemChip(i.item_type, 16)}
        <span style="font-family:var(--mono);font-size:13px;color:var(--blue)">${esc(i.item_number)}</span>
        <span style="flex:1;font-size:13px">${esc(i.name)}</span>
        <span style="font-size:12px;color:${sameProject?'var(--t4)':'var(--teal)'};font-family:var(--mono)">${esc(i.project_number)}</span>
        ${rev ? `<span class="status st-${rev.status}" style="font-size:11px">rev${rev.rev}</span>` : ''}
        ${inBasket ? '<span style="font-size:11px;color:var(--green)">✓</span>' : ''}
      </div>`;
    }).join('');
    res.style.display = 'block';
  }, 200);
}

function _bomSelectItem(itemId) {
  document.getElementById('bom-child-results').style.display = 'none';
  document.getElementById('bom-child-search').value = '';
  if (window._bomBasket.some(b => b.type === 'item' && b.id === itemId)) return;
  const i = window._bomSearchCache[itemId];
  if (!i) return;
  window._bomBasket.push({ type: 'item', id: itemId, item_number: i.item_number, name: i.name, item_type: i.item_type, quantity: 1, unit: 'pcs' });
  _renderBomBasket();
}

function _bomAddStdToBasket() {
  const sel = document.getElementById('bom-std-id');
  const id = parseInt(sel.value);
  if (!id) return toast(_t('Normteil wählen'), 'err');
  if (window._bomBasket.some(b => b.type === 'std' && b.id === id)) return toast(_t('Bereits in der Liste'), 'err');
  const text = sel.options[sel.selectedIndex]?.text || '';
  window._bomBasket.push({ type: 'std', id, name: text, quantity: 1, unit: 'pcs' });
  sel.value = '';
  _renderBomBasket();
}

function _bomRemove(i) { window._bomBasket.splice(i, 1); _renderBomBasket(); }
function _bomSetQty(i, v) { window._bomBasket[i].quantity = Math.max(1, Math.round(parseFloat(v) || 1)); }
function _bomSetUnit(i, v) { window._bomBasket[i].unit = v; }

function _renderBomBasket() {
  const el = document.getElementById('bom-basket-area');
  if (!el) return;
  const btn = document.getElementById('bom-save-btn');
  const n = window._bomBasket.length;
  if (btn) btn.textContent = n ? _t('Alle hinzufügen ({n})', { n }) : _t('Hinzufügen');
  if (!n) {
    el.innerHTML = '<div style="font-size:13px;color:var(--t4);text-align:center;padding:12px 0;border:1px dashed var(--line2);border-radius:var(--r)">' + _t('Noch keine Positionen — oben suchen und auswählen') + '</div>';
    return;
  }
  const units = ['pcs','set','m','mm','g','kg'];
  el.innerHTML = '<div style="border:1px solid var(--line);border-radius:var(--r);overflow:hidden">' +
    window._bomBasket.map((b, i) => `
      <div style="display:flex;align-items:center;gap:7px;padding:6px 10px;${i > 0 ? 'border-top:1px solid var(--line)' : ''}">
        <button class="btn btn-icon btn-ghost btn-sm" onclick="_bomRemove(${i})" style="color:var(--red);flex-shrink:0">✕</button>
        ${b.type === 'item'
          ? `${_itemChip(b.item_type, 14)}<span style="font-family:var(--mono);font-size:13px;color:var(--blue);flex-shrink:0">${esc(b.item_number)}</span>`
          : `<span style="font-size:10px;font-weight:700;background:rgba(157,180,255,.15);color:var(--blue);padding:1px 5px;border-radius:3px;flex-shrink:0">N</span>`}
        <span style="flex:1;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--t2)">${esc(b.name)}</span>
        <input type="number" value="${b.quantity}" min="1" step="1"
          style="width:52px;font-size:13px;font-family:var(--mono);text-align:right;background:var(--bg2);border:1px solid var(--line2);border-radius:var(--r-sm);padding:2px 5px;color:var(--t1);flex-shrink:0"
          onkeydown="if(event.key==='.'||event.key===',')event.preventDefault()"
          onchange="_bomSetQty(${i},this.value)" oninput="_bomSetQty(${i},this.value)">
        <select style="font-size:13px;background:var(--bg2);border:1px solid var(--line2);border-radius:var(--r-sm);padding:2px 4px;color:var(--t1);flex-shrink:0" onchange="_bomSetUnit(${i},this.value)">
          ${units.map(u => `<option value="${u}"${u === b.unit ? ' selected' : ''}>${_unit(u)}</option>`).join('')}
        </select>
      </div>`).join('') +
  '</div>';
}

async function openBomModal(revId, projectId) {
  set('bom-rev-id', revId);
  window._bomBasket = [];
  window._bomSearchCache = {};
  document.getElementById('bom-child-search').value = '';
  document.getElementById('bom-child-results').style.display = 'none';
  const stdParts = await api('/api/standard-parts');
  document.getElementById('bom-std-id').innerHTML = '<option value="">' + _t('— Normteil wählen —') + '</option>' +
    stdParts.map(s=>`<option value="${s.id}">${esc(s.designation)}${s.material?' · '+esc(s.material):''}</option>`).join('');
  setBomTab('item');
  _renderBomBasket();
  openModal('bomModal');
}

async function doBomAdd() {
  if (!window._bomBasket.length) return toast(_t('Keine Positionen ausgewählt'), 'err');
  const revId = V('bom-rev-id');
  let added = 0;
  for (const b of window._bomBasket) {
    try {
      if (b.type === 'std') {
        await api(`/api/revisions/${revId}/bom-std`, 'POST', { std_part_id: b.id, quantity: b.quantity, unit: b.unit, notes: '' });
      } else {
        await api(`/api/revisions/${revId}/bom`, 'POST', { child_item_id: b.id, quantity: b.quantity, unit: b.unit, notes: '' });
      }
      added++;
    } catch (e) {
      toast(_t('Fehler bei "{name}": {error}', { name: b.item_number || b.name, error: e.message || _t('unbekannt') }), 'err');
    }
  }
  if (added) toast(_t(added === 1 ? '1 Position hinzugefügt' : '{n} Positionen hinzugefügt', { n: added }), 'ok');
  closeModal('bomModal');
  if (state.item) await switchRev(state.item.id, parseInt(revId));
  refreshProjectTree();
}

async function delBom(bomId, itemId, revId) {
  await api(`/api/bom/${bomId}`,'DELETE');
  toast(_t('Position entfernt'),'ok');
  if (state.item) await switchRev(itemId, revId);
  refreshProjectTree();
}

async function delBomStd(bomStdId, itemId, revId) {
  await api(`/api/bom-std/${bomStdId}`,'DELETE');
  toast(_t('Position entfernt'),'ok');
  if (state.item) await switchRev(itemId, revId);
  refreshProjectTree();
}

function openStepBomImport(revId, projectId) {
  _showDynModal(`
    <div class="modal-head"><div class="modal-title">${_t('📐 BOM aus STEP-Datei importieren')}</div></div>
    <div class="modal-body">
      <div style="font-size:13px;color:var(--t3);margin-bottom:14px">
        ${_t('Baugruppe in Solid Edge als STEP exportieren ({menu}) und hier hochladen. PLM liest die Bauteilstruktur automatisch aus.', { menu: `<em>${_t('Datei → Exportieren → STEP AP214/AP242')}</em>` })}
      </div>
      <div style="display:flex;gap:8px;align-items:center">
        <input type="file" id="step-file-in" accept=".stp,.step"
          style="flex:1;font-size:13px;color:var(--t2);background:var(--bg2);border:1px solid var(--line);border-radius:var(--r-sm);padding:5px 8px">
        <button class="btn btn-primary btn-sm" onclick="doParseStep(${revId},${projectId})">${_t('📤 Analysieren')}</button>
      </div>
      <div id="step-result" style="margin-top:16px"></div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Abbrechen')}</button>
      <button class="btn btn-primary" id="step-import-btn" style="display:none"
        onclick="doStepBomImport(${revId})">${_t('✓ BOM übernehmen')}</button>
    </div>`);
}

async function doParseStep(revId, projectId) {
  const input = document.getElementById('step-file-in');
  if (!input?.files?.length) return toast(_t('Bitte STEP-Datei auswählen'), 'err');
  const el = document.getElementById('step-result');
  el.innerHTML = '<div style="color:var(--t3);font-size:13px">' + _t('Analysiere …') + '</div>';
  const fd = new FormData();
  fd.append('file', input.files[0]);
  let tree;
  try {
    const r = await fetch('/api/parse-step-bom', { method: 'POST', body: fd });
    if (!r.ok) { const e = await r.json(); throw new Error(e.error); }
    tree = await r.json();
  } catch (e) {
    el.innerHTML = `<div style="color:var(--red);font-size:13px">⚠ ${esc(e.message)}</div>`;
    return;
  }
  const children = tree.children || [];
  if (!children.length) {
    el.innerHTML = '<div style="color:var(--amber);font-size:13px">' + _t('⚠ Keine Unterbauteile gefunden — ist das eine Baugruppe?') + '</div>';
    return;
  }
  const items = await api(`/api/projects/${projectId}/items-for-bom`);
  window._stepChildren = children;
  const rows = children.map((c, i) => {
    const match = items.find(it => it.name.toLowerCase() === c.name.toLowerCase());
    return `<tr>
      <td style="font-size:13px">
        ${esc(c.name)}
        ${c.children?.length ? `<span style="font-size:11px;color:var(--teal);margin-left:4px">[ASM · ${c.children.length}]</span>` : ''}
      </td>
      <td><input type="number" id="sq-${i}" value="${c.qty||1}" min="1" step="1"
        style="width:58px;font-size:13px;background:var(--bg2);color:var(--t1);border:1px solid var(--line);border-radius:var(--r-sm);padding:2px 5px"></td>
      <td>
        <select id="sm-${i}" style="font-size:13px;background:var(--bg2);color:var(--t1);border:1px solid var(--line);border-radius:var(--r-sm);padding:3px 6px;width:100%">
          <option value="">${_t('— überspringen —')}</option>
          ${items.map(it => `<option value="${it.id}" ${it.id===match?.id?'selected':''}>${it.item_number} · ${esc(it.name)}</option>`).join('')}
        </select>
      </td>
      <td style="font-size:13px;width:20px">${match ? '<span style="color:var(--green)">✓</span>' : '<span style="color:var(--t4)">?</span>'}</td>
    </tr>`;
  }).join('');
  el.innerHTML = `
    <div class="sep-label" style="margin-top:0">${_t(children.length === 1 ? '1 Position in „{name}"' : '{n} Positionen in „{name}"', { n: children.length, name: esc(tree.name) })}</div>
    <div class="tbl-wrap"><table>
      <thead><tr><th>${_t('STEP-Name')}</th><th>${_t('Menge')}</th><th>${_t('PLM-Bauteil')}</th><th></th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    <div style="font-size:11px;color:var(--t4);margin-top:6px">
      ${_t('✓ automatisch erkannt · ? bitte manuell zuordnen · „überspringen" = nicht importieren')}
    </div>`;
  document.getElementById('step-import-btn').style.display = '';
}

async function doStepBomImport(revId) {
  const children = window._stepChildren || [];
  const entries = [];
  for (let i = 0; i < children.length; i++) {
    const id = document.getElementById(`sm-${i}`)?.value;
    const qty = parseFloat(document.getElementById(`sq-${i}`)?.value) || 1;
    if (id) entries.push({ child_item_id: parseInt(id), quantity: qty, unit: 'pcs' });
  }
  if (!entries.length) return toast(_t('Keine Zuordnungen ausgewählt'), 'err');
  const r = await api(`/api/revisions/${revId}/bom-bulk`, 'POST', { entries });
  toast(_t(r.count === 1 ? '1 Position in BOM übernommen' : '{n} Positionen in BOM übernommen', { n: r.count }), 'ok');
  _hideDynModal();
  if (state.item) await switchRev(state.item.id, revId);
  refreshProjectTree();
}

// ── PRINT SETTINGS ────────────────────────────────────────────
async function loadPsConfig() {
  if (state._psConfigLoaded) return;
  [state.printers, state.nozzles, state.materialPresets, state.rawMaterials] = await Promise.all([
    api('/api/printers'), api('/api/nozzles'), api('/api/material-presets'), api('/api/raw-materials')
  ]);
  state._psConfigLoaded = true;
}
// Rohmaterial gewählt: Lot-Auswahl neu, Werte für die manuellen Druckparameter
// vorbelegen (ohne den Reiter zu wechseln) und den Einkaufspreis anbieten
async function _dimRawMatChanged(val) {
  _dimLotOptions(val, '');
  if (val) await applyDimRawMat(val);
}
// Lots mit Restbestand — die älteste zuerst, wie beim Materialabzug
function _dimLotOptions(rmId, current) {
  const sel = document.getElementById('dim-lot');
  if (!sel) return;
  const rm = (state.rawMaterials || []).find(m => m.id === Number(rmId));
  const lots = (rm?.lots || []).filter(l => l.lot_number && (l.remaining_qty > 0 || l.lot_number === current))
    .sort((a, b) => String(a.last_date || '').localeCompare(String(b.last_date || '')));
  if (current && !lots.some(l => l.lot_number === current)) lots.push({ lot_number: current, remaining_qty: null });
  sel.innerHTML = `<option value="">${_t('— beim Liefern wählen —')}</option>` + lots.map(l =>
    `<option value="${esc(l.lot_number)}"${l.lot_number === current ? ' selected' : ''}>${esc(l.lot_number)}${l.remaining_qty != null ? ' · ' + _t('Rest') + ' ' + fmtN(l.remaining_qty, 2).replace(/\.00$/, '') + ' ' + esc(_unit(rm?.unit)) : ''}</option>`).join('');
  sel.disabled = !rmId || document.getElementById('dim-rawmat')?.disabled;
}
async function applyDimRawMat(val) {
  if (!val) return;
  const rm = (state.rawMaterials||[]).find(m => m.id === Number(val));
  if (rm) {
    if (rm.material_type) set('dim-man-mat',   rm.material_type);
    if (rm.color)         set('dim-man-color',  rm.color);
    if (rm.print_temp)    set('dim-man-temp',  rm.print_temp);
    if (rm.bed_temp)      set('dim-man-bed',   rm.bed_temp);
  }

  // Load prices from incoming movements
  const prices = await api(`/api/raw-materials/${val}/prices`).catch(() => []);
  if (!prices.length) return;

  const unit = _unit(rm?.unit);
  if (prices.length === 1) {
    set('dim-price', prices[0].unit_price);
    return;
  }
  // Multiple different prices → ask user
  _showDynModal(`<div class="modal" style="max-width:380px">
    <div class="modal-head"><div class="modal-title">${_t('Einkaufspreis wählen')}</div></div>
    <div class="modal-body">
      <div style="font-size:13px;color:var(--t3);margin-bottom:12px">
        ${_t('Mehrere Einkaufspreise für dieses Material vorhanden. Welchen möchtest du verwenden?')}
      </div>
      <div style="display:flex;flex-direction:column;gap:6px">
        ${prices.map(p => `
          <button class="btn btn-ghost" style="text-align:left;justify-content:space-between"
            onclick="set('dim-price','${p.unit_price}');_hideDynModal()">
            <span style="font-family:var(--mono)">${fmtCHF(p.unit_price)} / ${esc(unit)}</span>
            <span style="font-size:11px;color:var(--t4)">${fmtD(p.created_at,'')}${p.notes?' · '+esc(p.notes):''}</span>
          </button>`).join('')}
        <button class="btn btn-ghost" style="text-align:left;color:var(--t4)"
          onclick="_hideDynModal()">${_t('— Kein Preis übernehmen')}</button>
      </div>
    </div>
  </div>`);
}
function _buildRmOptions(mats) {
  // Legacy: used for dim-rawmat select (Produktion)
  let opts = '<option value="">' + _t('— kein Rohmaterial —') + '</option>';
  for (const m of mats) {
    const label = [m.color, m.material_type, m.brand].filter(Boolean).join(' · ') || m.name;
    opts += `<option value="${m.id}">${esc(label)}${m.weight_g?' ('+fmtN(m.weight_g,0)+'g)':''} — ${fmtN(m.stock_qty,0)} ${_unit(m.unit)}</option>`;
  }
  return opts;
}

// Searchable raw material picker (for li-rawmat in Auftragspositionen)
function _rmSearch(q, resultsId, hiddenId) {
  const res = document.getElementById(resultsId);
  if (!res) return;
  const mats = (state.rawMaterials||[]).filter(m => m.stock_qty > 0 || !q);
  const ql = (q||'').toLowerCase();
  const filtered = ql
    ? mats.filter(m => (m.color||'').toLowerCase().includes(ql)
        || (m.material_type||'').toLowerCase().includes(ql)
        || (m.name||'').toLowerCase().includes(ql)
        || (m.brand||'').toLowerCase().includes(ql))
    : mats;
  if (!filtered.length) {
    res.innerHTML = '<div style="padding:10px;font-size:13px;color:var(--t3)">' + _t('Keine Treffer') + '</div>';
    res.style.display = 'block';
    return;
  }
  res.innerHTML = [
    '<div onclick="_rmSelectItem(\'\',\'\',\''+resultsId+'\',\''+hiddenId+'\')" style="padding:8px 12px;cursor:pointer;font-size:13px;color:var(--t4)" onmouseover="this.style.background=\'var(--bg3)\'" onmouseout="this.style.background=\'\'">' + _t('— kein Rohmaterial —') + '</div>',
    ...filtered.map(m => {
      const label = [m.color, m.material_type, m.brand].filter(Boolean).join(' · ') || m.name;
      const stock = `${fmtN(m.stock_qty,0)} ${_unit(m.unit)}`;
      return `<div onclick="_rmSelectItem('${m.id}','${esc(label).replace(/'/g,"\\'")}','${resultsId}','${hiddenId}')"
        style="padding:8px 12px;cursor:pointer;display:flex;align-items:center;gap:8px;border-bottom:1px solid var(--line)"
        onmouseover="this.style.background='var(--bg3)'" onmouseout="this.style.background=''">
        <span style="flex:1;font-size:13px">${esc(label)}${m.weight_g?` <span style="color:var(--t4);font-size:12px">${fmtN(m.weight_g,0)}g</span>`:''}</span>
        <span style="font-family:var(--mono);font-size:12px;color:var(--t3)">${stock}</span>
      </div>`;
    })
  ].join('');
  res.style.display = 'block';
}

function _rmSelectItem(id, label, resultsId, hiddenId) {
  _rmSetValue(hiddenId, id, label);
  document.getElementById(resultsId).style.display = 'none';
  if (hiddenId === 'li-rawmat') _onRmSelect(id);
  else if (hiddenId === 'pm-rawmat') _calcPmCost();
}

function _rmSetValue(hiddenId, id, label) {
  const hidden = document.getElementById(hiddenId);
  if (hidden) hidden.value = id || '';
  const search = document.getElementById(hiddenId + '-search');
  if (!search) return;
  if (label) { search.value = label; return; }
  if (id) {
    const m = (state.rawMaterials||[]).find(m => m.id === Number(id));
    search.value = m ? ([m.color, m.material_type, m.brand].filter(Boolean).join(' · ') || m.name) : '';
  } else {
    search.value = '';
  }
}

// Called when a raw material is selected in the quote line item modal
async function _onRmSelect(val) {
  window._liSelectedLot = null;
  if (!val) { _calcLiCost(); return; }
  const mat = (state.rawMaterials||[]).find(m => m.id === Number(val));
  const activeLots = (mat?.lots||[]).filter(l => l.lot_number && (l.remaining_qty ?? l.qty ?? 0) > 0);
  if (activeLots.length === 0) {
    // No lots → use general price
    _calcLiCost();
  } else if (activeLots.length === 1) {
    // One lot → auto-select
    window._liSelectedLot = activeLots[0];
    _calcLiCost();
  } else {
    // Multiple lots → ask user
    _showLotPicker(mat, activeLots);
  }
}

function _showLotPicker(mat, lots) {
  _showDynModal(`<div class="modal" style="max-width:420px">
    <div class="modal-head"><div class="modal-title">${_t('Lot wählen')}</div></div>
    <div class="modal-body">
      <div style="font-size:13px;color:var(--t3);margin-bottom:12px">
        ${_t('Mehrere aktive Lots für {name}. Welches Lot verwenden?', { name: `<strong>${esc(mat.name)}</strong>` })}
      </div>
      <div style="display:flex;flex-direction:column;gap:6px">
        ${lots.map(l => {
          const rem = fmtN(l.remaining_qty ?? l.qty ?? 0, 0);
          const price = l.unit_price != null ? fmtCHF(l.unit_price)+'/'+mat.unit : '—';
          return `<button class="btn btn-ghost" style="text-align:left;justify-content:space-between;display:flex;gap:12px"
            onclick="_selectLot(${JSON.stringify(l).replace(/"/g,'&quot;')})">
            <span style="font-family:var(--mono)">${esc(l.lot_number)}</span>
            <span style="color:var(--t3);font-size:13px">${rem} ${_unit(mat.unit)}</span>
            <span style="color:var(--teal);font-family:var(--mono)">${price}</span>
          </button>`;
        }).join('')}
        <button class="btn btn-ghost" style="color:var(--t4)" onclick="_selectLot(null)">${_t('— ohne Lot-Zuordnung')}</button>
      </div>
    </div>
  </div>`);
}

function _selectLot(lot) {
  window._liSelectedLot = lot;
  _hideDynModal();
  _calcLiCost();
}

// Same helpers exposed for delivery item manual entry
function _populateDimSelects() {
  const rmSel = document.getElementById('dim-rawmat');
  if (rmSel) rmSel.innerHTML = '<option value="">' + _t('— kein Rohmaterial —') + '</option>' +
    (state.rawMaterials||[]).map(m => {
      const label = [m.material_type, m.color, m.dimensions].filter(Boolean).join(' · ');
      return `<option value="${m.id}" data-mat="${esc(m.material_type)}" data-col="${esc(m.color)}" data-unit="${esc(m.unit || 'pcs')}">${esc(m.name)}${label?' ('+esc(label)+')':''} — ${m.stock_qty} ${_unit(m.unit)}</option>`;
    }).join('');
  const nozSel = document.getElementById('dim-man-nozzle');
  if (nozSel) nozSel.innerHTML = '<option value="">—</option>' +
    state.nozzles.map(n=>`<option value="${n.size}">${n.size} mm</option>`).join('');
  const prSel = document.getElementById('dim-man-printer');
  if (prSel) prSel.innerHTML = '<option value="">' + _t('— kein —') + '</option>' +
    state.printers.map(p=>`<option value="${esc(p.name)}">${esc(p.name)}</option>`).join('');
}
function dimTab(tab) {
  ['3mf','manual'].forEach(t => {
    document.getElementById('dim-section-'+t).style.display = t===tab ? '' : 'none';
    document.getElementById('dim-tab-'+t).classList.toggle('active', t===tab);
    document.getElementById('dim-tab-'+t).classList.toggle('btn-ghost', t!==tab);
  });
}


// ── KOPIEREN / VARIANTE ───────────────────────────────────────
// Neues Item aus dem offenen: neue Nummer, rev1 im Entwurf mit dem Inhalt der
// angezeigten Revision (Gewicht, Preis, Druckparameter, Stückliste, auf Wunsch
// die Dateien), dazu Klassifizierung, Eigenschaften, Hinweise. Als Variante
// gleich in derselben Variantengruppe — z. B. derselbe Halter für ein anderes Rohr.
async function openItemCopyModal() {
  const item = state.item;
  if (!item) return;
  const rev = (item.revisions || []).find(r => r.id === state.activeRevId) || item.revisions?.[0];
  const projects = state.projects?.length ? state.projects : await api('/api/projects').catch(() => []);
  const files = (rev?.datasets || []).length;
  _showDynModal(`<div class="modal" style="max-width:480px">
    <div class="modal-head"><div class="modal-title">${_t('⧉ Kopieren — {number}', { number: esc(item.item_number) })}</div>
      <button class="btn btn-icon btn-ghost" onclick="_hideDynModal()">✕</button></div>
    <div class="modal-body" style="display:flex;flex-direction:column;gap:10px">
      <div class="fg"><label class="fl">${_t('Name des neuen Items')}</label>
        <input class="fi" id="cp-name" value="${esc(item.name)}"></div>
      <div class="fg"><label class="fl">${_t('Projekt')}</label>
        <select class="fs" id="cp-project">${projects.map(p => `<option value="${p.id}"${p.id === item.project_id ? ' selected' : ''}>${esc(p.number)} ${esc(p.name)}</option>`).join('')}</select></div>
      <label style="display:flex;gap:8px;align-items:flex-start;cursor:pointer;font-size:13px">
        <input type="checkbox" id="cp-variant" checked style="margin-top:2px">
        <span>${_t('Als Variante verknüpfen')}<div style="font-size:12px;color:var(--t3)">${_t('z. B. dasselbe Teil in einer anderen Grösse — beide erscheinen gegenseitig unter Varianten')}</div></span></label>
      <label style="display:flex;gap:8px;align-items:flex-start;cursor:pointer;font-size:13px${files ? '' : ';opacity:.5'}">
        <input type="checkbox" id="cp-files" ${files ? '' : 'disabled'} style="margin-top:2px">
        <span>${_t(files === 1 ? 'Datei mitkopieren (1)' : 'Dateien mitkopieren ({n})', { n: files })}<div style="font-size:12px;color:var(--t3)">${_t('Ohne: das neue Item startet ohne Dateien — meist sinnvoll, wenn die Geometrie anders wird')}</div></span></label>
      <div style="font-size:12px;color:var(--t3);line-height:1.5">${_t('Übernommen aus rev{rev}: Gewicht, Preis, Beschreibung, Druckparameter, Stückliste, Klassifizierung, Eigenschaften und Hinweise. Das neue Item bekommt eine neue Nummer und einen neuen Kurzcode und startet als rev{first} im Entwurf.', { rev: esc(rev?.rev || ''), first: state.settings?.rev_format === 'letter' ? 'A' : '1' })}</div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Abbrechen')}</button>
      <button class="btn btn-primary" onclick="_doItemCopy(${item.id},${rev?.id || 'null'})">${_t('⧉ Anlegen')}</button>
    </div>
  </div>`);
  const n = document.getElementById('cp-name'); n.focus(); n.select();
}
async function _doItemCopy(itemId, revId) {
  const name = document.getElementById('cp-name').value.trim();
  if (!name) return toast(_t('Name fehlt'), 'err');
  const body = { name, rev_id: revId, project_id: parseInt(document.getElementById('cp-project').value),
    as_variant: document.getElementById('cp-variant').checked, with_files: document.getElementById('cp-files').checked };
  let r;
  try { r = await api(`/api/items/${itemId}/copy`, 'POST', body); } catch { return; }
  _hideDynModal();
  toast(_t('{number} angelegt', { number: r.item_number }) + (body.as_variant ? ' · ' + _t('als Variante') : ''), 'ok');
  openProjectAndItem(r.project_id, r.id);
}
