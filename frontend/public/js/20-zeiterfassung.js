// 20-zeiterfassung.js — Zeit leichter erfassen: Stoppuhr, Schnellerfassung (⏱ oben)
// und die Frage nach dem Check-in. Klassisches Script mit gemeinsamem globalem
// Scope, Ladereihenfolge siehe index.html. Die Einträge selbst legt
// POST /api/time-entries an, wie in den Tabs „Zeiten“.

// ── ZIELE ─────────────────────────────────────────────────────
// Ein Ziel ist { kind: 'item' | 'project' | 'order', id, number, name, itemType }
const _ztIcon = t => t.kind === 'order' ? '📋' : t.kind === 'project' ? '📁' : _itemSvg(t.itemType || 'prt');
const _ztLabel = t => `${t.number ? t.number + ' ' : ''}${t.name || ''}`.trim();
const _ztBody = t => ({ [`${t.kind}_id`]: t.id });

// Was rechts gerade offen ist: dorthin geht die Zeit am ehesten
function _ztOpenTarget() {
  if (document.getElementById('detail-panel')?.classList.contains('hidden')) return null;
  const i = state.item;
  if (i && document.getElementById('it-sheet')) return { kind: 'item', id: i.id, number: i.item_number, name: i.name, itemType: i.item_type };
  if (state.orderDetailId && document.getElementById('od-pos')) {
    const o = (state.orders || []).find(x => x.id === state.orderDetailId);
    return { kind: 'order', id: state.orderDetailId, number: o?.number, name: o?.title };
  }
  const p = state.project;
  if (p && document.getElementById('pt-files')) return { kind: 'project', id: p.id, number: p.number, name: p.name };
  return null;
}
// Zuletzt geöffnet (Menü links), nur was Zeit aufnehmen kann
function _ztRecentTargets() {
  return (_recentItems || []).filter(r => ['item', 'project', 'order'].includes(r.type) && r.itemType !== 'doc')
    .map(r => ({ kind: r.type, id: r.id, number: r.sub || '', name: r.label, itemType: r.itemType }));
}

// Nach dem Speichern: offene Ansichten mit Zeiten neu laden
async function _ztAfterSaved(t) {
  if (t.kind === 'order') {
    if (_teOrderId === t.id && document.getElementById('time-entries-list')) loadTimeEntries(t.id);
    if (state.orderDetailId === t.id) refreshOrderPositionen(t.id);
    return;
  }
  _teTarget = { kind: t.kind, id: t.id };
  await _refreshItemDevTime();
}

// ── STOPPUHR ──────────────────────────────────────────────────
async function loadTimer() {
  try { state.timer = await api('/api/timer'); } catch { state.timer = null; }
  _renderTimeButton();
}
const _ztElapsedMin = t => Math.max(0, Math.floor((Date.now() - Date.parse(t.started_at)) / 60000));

function _renderTimeButton() {
  const el = document.getElementById('tb-time');
  if (!el) return;
  const t = state.timer;
  el.classList.toggle('running', !!t);
  if (!t) {
    el.innerHTML = '⏱';
    el.title = _t('Zeit erfassen oder Stoppuhr starten');
    return;
  }
  const label = t.kind === 'none' ? _t('ohne Zuordnung') : t.target ? (t.target.number || t.target.name || '') : _t('gelöscht');
  el.innerHTML = `<span class="tb-time-dot"></span>⏱ <span>${_teHM(_ztElapsedMin(t))}</span>
    <span class="tb-time-label">${esc(label)}</span> ■`;
  el.title = _t('Stoppuhr läuft seit {time} — klicken zum Stoppen', { time: new Date(t.started_at).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' }) });
}
setInterval(() => { if (state.timer) _renderTimeButton(); }, 30000);

function onTimeButton() { return state.timer ? openTimerStop() : openQuickTime(); }

// Start aus einem Tab „Zeiten“ oder aus der Schnellerfassung
// kind 'none': ohne Zuordnung starten — das Ziel wird beim Stoppen gewählt
async function startTimer(kind, id, description = '') {
  if (state.timer) {
    const same = state.timer.kind === kind && state.timer.target_id === id;
    if (same) return openTimerStop();
    // Läuft ohne Zuordnung: jetzt diesem Ziel zuordnen, die Uhr läuft weiter
    if (state.timer.kind === 'none' && kind !== 'none') {
      if (!confirm(_t('Die Stoppuhr läuft ohne Zuordnung seit {time}. Jetzt hier zuordnen? Sie läuft weiter.',
        { time: _ztHHMM(new Date(state.timer.started_at)) }))) return;
      state.timer = await api('/api/timer', 'PUT', { [`${kind}_id`]: id });
      _renderTimeButton();
      _ztRefreshTabs();
      toast(_t('Stoppuhr zugeordnet: {name}', { name: _ztLabel(state.timer.target || {}) }), 'ok');
      return;
    }
    if (!confirm(_t('Die Stoppuhr läuft schon für {name}. Zuerst stoppen und speichern?', { name: _ztLabel(state.timer.target || {}) || '—' }))) return;
    return openTimerStop();
  }
  state.timer = await api('/api/timer', 'POST', kind === 'none' ? { unassigned: true, description } : { [`${kind}_id`]: id, description });
  _renderTimeButton();
  _ztRefreshTabs();
  toast(_t('Stoppuhr läuft — oben auf ⏱ klicken zum Stoppen'), 'ok');
}
// Knopf in den Tabs „Zeiten“: ▶ Stoppuhr bzw. ■ Stoppen, wenn sie für dieses Ziel läuft
function _timerButton(kind, id) {
  const t = state.timer;
  if (t && t.kind === kind && t.target_id === id)
    return `<button class="btn btn-amber btn-sm" onclick="openTimerStop()" title="${_t('Läuft seit {time}', { time: new Date(t.started_at).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' }) })}">■ ${_t('Stoppen')} · ${_teHM(_ztElapsedMin(t))}</button>`;
  return `<button class="btn btn-ghost btn-sm" onclick="startTimer('${kind}',${id})" title="${_t('Zeit mitlaufen lassen — beim Stoppen entsteht der Eintrag')}">▶ ${_t('Stoppuhr')}</button>`;
}
function _ztRefreshTabs() {
  if (_teOrderId && document.getElementById('time-entries-list')) loadTimeEntries(_teOrderId);
  if (_teTarget && document.getElementById(`${_teTarget.kind}-time-list`)) _loadTimeTab(_teTarget);
}

const _ztHHMM = d => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
// preselect: Ziel, das bei einer Uhr ohne Zuordnung vorgewählt ist (z. B. das eben eingecheckte Teil)
// checkin: nach dem Einchecken — { changed }: wurde etwas hochgeladen? Wer nicht
// daran gearbeitet hat, verwirft die Zeit mit einem Klick, ohne Rückfrage.
function openTimerStop(preselect = null, checkin = null) {
  const t = state.timer;
  if (!t) return;
  // Ohne Zuordnung gestartet oder Ziel inzwischen gelöscht: jetzt zuordnen, wie in der Schnellerfassung
  const assign = t.kind === 'none' || t.missing;
  if (assign) {
    const same = (a, b) => a && b && a.kind === b.kind && a.id === b.id;
    const open = _ztOpenTarget();
    const list = [preselect, open, ..._ztRecentTargets()].filter(Boolean);
    _qtChoices = list.filter((c, i) => list.findIndex(x => same(x, c)) === i).slice(0, 8);
    _qtTarget = _qtChoices[0] || null;
    _qtWithLater = false;
  }
  const start = new Date(t.started_at), now = new Date();
  const min = _ztElapsedMin(t);
  // Unter 20 Stunden: Von–Bis vorschlagen (auch über Mitternacht); länger lief sie wohl vergessen
  const entry = min < 20 * 60
    ? { date: start.toLocaleDateString('sv-SE'), start_time: _ztHHMM(start), end_time: _ztHHMM(now), hours: (min || 1) / 60 }
    : { date: start.toLocaleDateString('sv-SE') };
  const isOrder = assign ? _qtTarget?.kind === 'order' : t.kind === 'order';
  _showDynModal(`<div class="modal modal-sm">
    <div class="modal-head"><div class="modal-title">⏱ ${_t('Stoppuhr stoppen')}</div>
      <button class="btn btn-icon btn-ghost" onclick="_hideDynModal()">✕</button></div>
    <div class="modal-body flex col gap-10">
      ${assign
          ? `${t.missing ? `<div class="fs-md c-amber">${_t('Das Ziel der Stoppuhr wurde inzwischen gelöscht — bitte neu zuordnen.')}</div>` : ''}
            <div class="fg"><label class="fl">${_t('Zuordnen')}</label>
              <div id="qt-choices" class="qt-choices">${_qtChoicesHtml(_qtChoices)}</div>
              <div class="rel mt-6">
                <input class="fi" id="qt-search" placeholder="${_t('Anderes suchen: Teil, Projekt, Auftrag…')}" oninput="_qtSearch(this.value)" autocomplete="off">
                <div id="qt-results" class="pick-results" style="display:none"></div>
              </div></div>`
          : `<div class="fs-md flex items-c gap-6">${_ztIcon({ kind: t.kind, itemType: t.target.item_type })}
            <strong>${esc(_ztLabel(t.target))}</strong></div>`}
          <div class="fs-sm c-t3">${_t('Läuft seit {date} {time} · {dur}', { date: fmtD(entry.date), time: _ztHHMM(start), dur: _teHM(min) })}
            ${min >= 20 * 60 ? '<br><span class="c-amber">' + _t('Sehr lange — wohl vergessen zu stoppen. Bitte die Dauer eintragen.') + '</span>' : ''}</div>
          <div class="fg"><label class="fl">${_t('Datum')}</label><input id="ts-date" type="date" class="fi" value="${entry.date}"></div>
          ${_teTimeFields('ts', entry)}
          <div class="fg"><label class="fl">${_t('Beschreibung')}</label>
            <input id="ts-desc" type="text" class="fi" value="${esc(t.description || '')}" placeholder="${_t('Was hast du gemacht?')}"></div>
          <label id="qt-billable-row" class="fs-md items-c pointer gap-8" style="display:${isOrder ? 'flex' : 'none'}">
            <input type="checkbox" id="ts-billable" class="check"> ${_t('Zeit verrechnen')}</label>
          ${checkin ? `<div class="fs-sm c-t3">${checkin.changed === false ? _t('Nichts geändert.') + ' ' : ''}${_t('Nicht daran gearbeitet? Verwerfen — die Zeit wird nirgends vermerkt.')}</div>` : ''}
    </div>
    <div class="modal-foot">
      <button class="btn btn-red" id="ts-discard" onclick="_discardTimer(${checkin ? 'true' : 'false'})">${_t('Verwerfen')}</button>
      <div class="grow"></div>
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Weiterlaufen lassen')}</button>
      <button class="btn btn-primary" onclick="_saveTimer()">${_t('Speichern')}</button>
    </div>
  </div>`);
  // Nach dem Einchecken ohne Änderung ist Verwerfen das Wahrscheinliche: Enter verwirft
  document.getElementById(checkin?.changed === false ? 'ts-discard' : assign && !_qtTarget ? 'qt-search' : 'ts-desc')?.focus();
}
async function _saveTimer() {
  const t = state.timer;
  const target = t.kind === 'none' || t.missing ? _qtTarget : { kind: t.kind, id: t.target_id };
  if (!target || target.kind === 'none') return toast(_t('Bitte ein Teil, Projekt oder Auftrag wählen'), 'err');
  const time = _teTimeValues('ts');
  if (!time.hours || time.hours <= 0) return toast(_t('Dauer (z.B. 1:30) oder Von und Bis eingeben'), 'err');
  const billable = target.kind === 'order' && document.getElementById('ts-billable')?.checked ? 1 : 0;
  await api('/api/time-entries', 'POST', { ..._ztBody(target), date: V('ts-date'), ...time,
    description: V('ts-desc'), billable });
  await api('/api/timer', 'DELETE');
  state.timer = null;
  _hideDynModal();
  _renderTimeButton();
  toast(_t('Zeit erfasst: {time}', { time: _fmtDur(time.hours) }), 'ok');
  await _ztAfterSaved(target);
  _ztRefreshTabs();
}
async function _discardTimer(sure = false) {
  if (!sure && !confirm(_t('Stoppuhr verwerfen? Die Zeit wird nicht gespeichert.'))) return;
  await api('/api/timer', 'DELETE');
  state.timer = null;
  _hideDynModal();
  _renderTimeButton();
  _ztRefreshTabs();
}

// ── SCHNELLERFASSUNG (⏱ oben) ─────────────────────────────────
// preset (Erinnerung): { date, choices, intro, after } — Datum und Vorschläge
// des vergessenen Tages, after() läuft nach dem Speichern
let _qtTarget = null, _qtTimer = null, _qtFound = [], _qtChoices = [], _qtAfter = null;
// „Später zuordnen“: nur für die Stoppuhr — das Ziel wird beim Stoppen gewählt
const _QT_LATER = { kind: 'none' };
let _qtWithLater = false;
async function openQuickTime(preset = {}) {
  const open = _ztOpenTarget();
  const recent = _ztRecentTargets().filter(r => !(open && r.kind === open.kind && r.id === open.id));
  const choices = preset.choices?.length ? preset.choices.slice(0, 8) : [...(open ? [open] : []), ...recent].slice(0, 8);
  _qtWithLater = !preset.choices?.length;   // nicht beim Nachtragen eines vergessenen Tages
  _qtTarget = choices[0] || (_qtWithLater ? _QT_LATER : null);
  _qtChoices = choices;
  _qtAfter = preset.after || null;
  _showDynModal(`<div class="modal modal-md">
    <div class="modal-head"><div class="modal-title">⏱ ${_t('Zeit erfassen')}</div>
      <button class="btn btn-icon btn-ghost" onclick="_hideDynModal()">✕</button></div>
    <div class="modal-body flex col gap-10">
      ${preset.intro || ''}
      <div class="fg"><label class="fl">${_t('Zeiterfassung')}</label>
        <div id="qt-choices" class="qt-choices">${_qtChoicesHtml(choices)}</div>
        <div class="rel mt-6">
          <input class="fi" id="qt-search" placeholder="${_t('Anderes suchen: Teil, Projekt, Auftrag…')}" oninput="_qtSearch(this.value)" autocomplete="off">
          <div id="qt-results" class="pick-results" style="display:none"></div>
        </div></div>
      <div class="fg"><label class="fl">${_t('Datum')}</label>
        <input id="qt-date" type="date" class="fi" value="${preset.date || new Date().toLocaleDateString('sv-SE')}"></div>
      ${_teTimeFields('qt', {})}
      <div class="fg"><label class="fl">${_t('Beschreibung')}</label>
        <input id="qt-desc" type="text" class="fi" placeholder="${_t('Was hast du gemacht?')}"></div>
      ${_teUserField('qt', {})}
      <label id="qt-billable-row" class="items-c gap-8 fs-md pointer" style="display:${_qtTarget?.kind === 'order' ? 'flex' : 'none'}">
        <input type="checkbox" id="qt-billable" class="check"> ${_t('Zeit verrechnen')}</label>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Abbrechen')}</button>
      <div class="grow"></div>
      <button class="btn btn-ghost" onclick="_qtStartTimer()" title="${_t('Ohne Dauer: die Uhr läuft, beim Stoppen entsteht der Eintrag')}">▶ ${_t('Stoppuhr starten')}</button>
      <button class="btn btn-primary" onclick="_qtSave()">${_t('Speichern')}</button>
    </div>
  </div>`);
  document.getElementById(choices.length ? 'qt-hours' : 'qt-search')?.focus();
}
function _qtChoicesHtml(choices) {
  const later = _qtWithLater ? `<button type="button" class="qt-choice${_qtTarget === _QT_LATER ? ' picked' : ''}" onclick="_qtPick(-1)"
    title="${_t('Die Stoppuhr läuft ohne Teil oder Projekt — beim Stoppen zuordnen, z. B. wenn die Nummer erst entsteht')}">
    ⏳ <span class="qt-choice-label">${_t('Später zuordnen')}</span></button>` : '';
  if (!choices.length) return `<div class="pick-muted" style="padding:4px 0">${_t('Noch nichts geöffnet — unten suchen.')}</div>${later}`;
  return choices.map((c, i) => `<button type="button" class="qt-choice${_qtTarget === c ? ' picked' : ''}" onclick="_qtPick(${i})">
    ${_ztIcon(c)} <span class="qt-choice-label">${esc(_ztLabel(c))}</span></button>`).join('') + later;
}
function _qtPick(i) {
  _qtTarget = i === -1 ? _QT_LATER : _qtChoices[i];
  document.getElementById('qt-choices').innerHTML = _qtChoicesHtml(_qtChoices);
  const row = document.getElementById('qt-billable-row');
  if (row) row.style.display = _qtTarget?.kind === 'order' ? 'flex' : 'none';
}
function _qtSearch(q) {
  clearTimeout(_qtTimer);
  const res = document.getElementById('qt-results');
  if (!q) { res.style.display = 'none'; return; }
  _qtTimer = setTimeout(async () => {
    const ql = q.toLowerCase();
    const has = (...v) => v.some(x => String(x || '').toLowerCase().includes(ql));
    if (!state.projects) state.projects = await api('/api/projects').catch(() => []);
    if (!state.orders) state.orders = await api('/api/orders').catch(() => []);
    const items = (await api('/api/items-all?q=' + encodeURIComponent(q)).catch(() => [])).filter(i => i.item_type !== 'doc').slice(0, 8)
      .map(i => ({ kind: 'item', id: i.id, number: i.item_number, name: i.name, itemType: i.item_type }));
    const projects = state.projects.filter(p => has(p.number, p.name)).slice(0, 4).map(p => ({ kind: 'project', id: p.id, number: p.number, name: p.name }));
    const orders = state.orders.filter(o => !['CANCELLED'].includes(o.status) && has(o.number, o.title, o.customer_name)).slice(0, 4)
      .map(o => ({ kind: 'order', id: o.id, number: o.number, name: o.title }));
    _qtFound = [...items, ...projects, ...orders];
    res.innerHTML = _qtFound.length
      ? _qtFound.map((t, i) => _pickRow(`_qtTakeFound(${i})`, `${_ztIcon(t)}<span class="pick-num">${esc(t.number || '')}</span><span>${esc(t.name || '')}</span>`)).join('')
      : `<div class="pick-muted">${_t('Keine Treffer')}</div>`;
    res.style.display = 'block';
  }, 150);
}
function _qtTakeFound(i) {
  const t = _qtFound[i];
  _qtChoices = [t, ..._qtChoices.filter(c => !(c.kind === t.kind && c.id === t.id))].slice(0, 8);
  _qtPick(0);
  const s = document.getElementById('qt-search');
  s.value = '';
  document.getElementById('qt-results').style.display = 'none';
}
async function _qtSave() {
  const t = _qtTarget;
  if (!t) return toast(_t('Bitte ein Teil, Projekt oder Auftrag wählen'), 'err');
  if (t.kind === 'none') return toast(_t('„Später zuordnen“ geht nur mit der Stoppuhr — zum Speichern ein Teil, Projekt oder Auftrag wählen'), 'err');
  const time = _teTimeValues('qt');
  if (!time.hours || time.hours <= 0) return toast(_t('Dauer (z.B. 1:30) oder Von und Bis eingeben'), 'err');
  await api('/api/time-entries', 'POST', { ..._ztBody(t), date: V('qt-date'), ...time, description: V('qt-desc'),
    billable: t.kind === 'order' && document.getElementById('qt-billable').checked ? 1 : 0, ..._teUserValue('qt') });
  _hideDynModal();
  toast(_t('Zeit erfasst: {time} auf {name}', { time: _fmtDur(time.hours), name: _ztLabel(t) }), 'ok');
  const after = _qtAfter; _qtAfter = null;
  await _ztAfterSaved(t);
  after?.();
}
async function _qtStartTimer() {
  const t = _qtTarget;
  if (!t) return toast(_t('Bitte ein Teil, Projekt oder Auftrag wählen'), 'err');
  const desc = V('qt-desc');
  _hideDynModal();
  await startTimer(t.kind, t.kind === 'none' ? null : t.id, desc);
}

// ── BEIM AUSCHECKEN ───────────────────────────────────────────
// Die Stoppuhr startet für das ausgecheckte Teil, wenn noch keine läuft. Beim
// Einchecken kommt der Dialog zum Stoppen: speichern oder verwerfen (ohne Spur).
// Pro Browser abschaltbar unter Einstellungen → Zeiterfassung.
const _checkoutTimerOn = () => { try { return localStorage.getItem('plm.checkoutTimer') !== '0'; } catch { return true; } };
const _setCheckoutTimer = on => { try { localStorage.setItem('plm.checkoutTimer', on ? '1' : '0'); } catch {} };
// Liefert 'started', 'running' (läuft schon für dieses Teil) oder null
async function startTimerOnCheckout(itemId) {
  if (!itemId || !_checkoutTimerOn()) return null;
  await loadTimer();
  if (state.timer) return state.timer.kind === 'item' && state.timer.target_id === itemId ? 'running' : null;
  try { state.timer = await api('/api/timer', 'POST', { item_id: itemId }); } catch { return null; }
  _renderTimeButton();
  _ztRefreshTabs();
  return 'started';
}

// ── NACH DEM CHECK-IN ─────────────────────────────────────────
// Items eines Checkout-Ordners (Baugruppe samt Teilen) — vor dem Einchecken
// merken, danach ist der Ordner weg
function _checkoutItems(folder) {
  const list = state.checkouts || [];
  const c = list.find(x => x.folder === folder);
  return c ? [c, ...(c.parts || []).map(p => list.find(x => x.folder_name === p)).filter(Boolean)] : [];
}
// Läuft die Stoppuhr für eines dieser Teile, kommt der Dialog zum Stoppen — auch
// wenn das Einchecken scheiterte, der Ordner noch offen ist oder alle auf einmal
// eingecheckt wurden. Wer weiterarbeitet, lässt sie weiterlaufen.
// changed: true/false, wenn bekannt. Liefert true, wenn der Dialog kam.
async function stopTimerAfterCheckin(items, changed) {
  await loadTimer();
  const t = state.timer;
  if (t?.kind !== 'item' || !items.some(c => c.item_id === t.target_id)) return false;
  openTimerStop(null, { changed });
  return true;
}

// Wer im CAD arbeitet, checkt aus und wieder ein: Beim Einchecken fragt PLM nach
// der Zeit, vorgeschlagen ist Auschecken bis jetzt (wenn heute ausgecheckt).
// Abschalten pro Browser — wieder einschalten unter Einstellungen → Zeiterfassung.
const _checkinAsk = () => { try { return localStorage.getItem('plm.checkinTime') !== '0'; } catch { return true; } };
const _setCheckinAsk = on => { try { localStorage.setItem('plm.checkinTime', on ? '1' : '0'); } catch {} };
// Von wann bis wann das Teil ausgecheckt war, und wann zuletzt gespeichert —
// damit sich die Arbeitszeit auch ohne Blick auf die Uhr abschätzen lässt
const _coWhen = d => `${d.toLocaleDateString(LOCALE, { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })} ${_ztHHMM(d)}`;
function _coSpan(ms) {
  const min = Math.max(1, Math.round(ms / 60000));
  if (min < 24 * 60) return _fmtDur(min / 60);
  const d = Math.floor(min / 1440), h = Math.round((min % 1440) / 60);
  return _t('{d} T {h} h', { d, h });
}
function _checkoutSpanHtml(since, now, last) {
  const row = (label, val, sub = '') => `<span class="c-t3">${label}</span><span class="c-t1">${val}${sub ? `<div class="fs-sm c-t3">${sub}</div>` : ''}</span>`;
  const lastOk = last && last >= since && last <= now;
  return `<div class="box fs-md grid gap-4 mt-6 mb-6" style="grid-template-columns:auto 1fr;column-gap:14px">
    ${row(_t('Ausgecheckt'), _coWhen(since))}
    ${row(_t('Eingecheckt'), _coWhen(now))}
    ${row(_t('Zeitspanne'), _coSpan(now - since))}
    ${lastOk ? row(_t('Zuletzt gespeichert'), _coWhen(last), _t('({span} nach dem Auschecken)', { span: _coSpan(last - since) })) : ''}
  </div>`;
}

// changed: wurde beim Einchecken etwas hochgeladen?
function askTimeAfterCheckin(co, changed = true) {
  if (!co?.item_id) return;
  // Läuft die Stoppuhr für dieses Teil (z. B. beim Auschecken gestartet), ist sie die
  // genauere Quelle — stoppen, speichern oder verwerfen, auch wenn sonst nicht gefragt wird
  if (state.timer?.kind === 'item' && state.timer.target_id === co.item_id) return openTimerStop(null, { changed });
  if (!_checkinAsk()) return;
  // Läuft die Stoppuhr ohne Zuordnung, gehört die Zeit wohl zu diesem Teil: dort vorgewählt
  if (state.timer?.kind === 'none') return openTimerStop({ kind: 'item', id: co.item_id, number: co.item_number, name: co.item_name });
  const since = co.since ? new Date(co.since) : null;
  const now = new Date();
  const today = since && since.toLocaleDateString('sv-SE') === now.toLocaleDateString('sv-SE');
  const entry = { date: now.toLocaleDateString('sv-SE') };
  if (today) {
    const min = Math.max(1, Math.round((now - since) / 60000));
    Object.assign(entry, { start_time: _ztHHMM(since), end_time: _ztHHMM(now), hours: min / 60 });
  }
  _teTarget = { kind: 'item', id: co.item_id };
  openItemTimeModal(entry, {
    title: _t('Arbeitszeit erfassen?'),
    intro: `<div class="fs-md"><strong>${esc(co.item_number)}</strong> ${esc(co.item_name || '')}</div>
      ${since ? _checkoutSpanHtml(since, now, co.last_change ? new Date(co.last_change) : null) : ''}
      <div class="fs-sm c-t3">${since && today
        ? _t('Vorschlag: vom Auschecken bis jetzt — bitte anpassen.')
        : _t('Bitte die Dauer eintragen.')}</div>`,
    cancel: _t('Überspringen'),
    foot: `<label class="fs-sm c-t3 flex items-c pointer gap-6" style="margin-right:auto">
      <input type="checkbox" onchange="_setCheckinAsk(!this.checked)" class="check"> ${_t('Nicht mehr fragen')}</label>`,
  });
}

// ── ERINNERUNG: GEARBEITET, KEINE ZEIT ERFASST ────────────────
// Nach der Auswahl der Person (und beim Öffnen): Tage der letzten Woche, an
// denen sie in PLM etwas geändert, aber keine Zeit erfasst hat. „Nachtragen“
// öffnet die Schnellerfassung mit Datum und den bearbeiteten Teilen, „Ignorieren“
// blendet den Tag in diesem Browser aus. Abschalten wie die Frage beim Check-in.
const _remindOn = () => { try { return localStorage.getItem('plm.timeRemind') !== '0'; } catch { return true; } };
const _setRemindOn = on => { try { localStorage.setItem('plm.timeRemind', on ? '1' : '0'); } catch {} };
const _remindSkipped = () => { try { return JSON.parse(localStorage.getItem('plm.timeRemindSkip') || '[]'); } catch { return []; } };
const _remindUid = () => state.session?.user?.id ?? 0;
let _trmDays = [];
const _trmAsked = new Set();   // pro Person einmal je Seitenaufruf
async function checkTimeReminder() {
  const uid = _remindUid();
  if (!_remindOn() || _trmAsked.has(uid)) return;
  if (state.session?.mode === 'team' && !state.session.user) return;
  _trmAsked.add(uid);
  const days = await api('/api/time-reminder?today=' + new Date().toLocaleDateString('sv-SE')).catch(() => []);
  const skip = new Set(_remindSkipped());
  _trmDays = (days || []).filter(d => !skip.has(uid + ':' + d.date));
  // Kein anderer Dialog offen (Update, Check-in …): nicht dazwischenfunken
  if (_trmDays.length && !document.getElementById('dynModal')) _showTimeReminder();
}
const _trmDayLabel = iso => new Date(iso + 'T12:00:00').toLocaleDateString(LOCALE, { weekday: 'short', day: '2-digit', month: '2-digit' });
const _trmTarget = t => ({ kind: t.kind, id: t.id, number: t.number, name: t.name, itemType: t.item_type });
function _trmRows(days) {
  return days.map((d, i) => `<div class="trm-row">
      <div class="grow min-w-0">
        <div><strong>${esc(_trmDayLabel(d.date))}</strong> · <span class="c-t3">${esc(_t(d.changes === 1 ? '1 Änderung' : '{n} Änderungen', { n: d.changes }))}</span></div>
        ${d.targets.length ? `<div class="trm-targets">${d.targets.slice(0, 3).map(t => `${_ztIcon(_trmTarget(t))} ${esc(_ztLabel(t))}`).join(' · ')}${d.targets.length > 3 ? ' …' : ''}</div>` : ''}
      </div>
      <button class="btn btn-primary btn-sm" onclick="_trmFill(${i})">${_t('Nachtragen')}</button>
      <button class="btn btn-ghost btn-sm" onclick="_trmSkip(${i})" title="${_t('An diesen Tag nicht mehr erinnern')}">${_t('Ignorieren')}</button>
    </div>`).join('');
}
function _showTimeReminder() {
  _showDynModal(`<div class="modal modal-md">
    <div class="modal-head"><div class="modal-title">⏱ ${_t('Zeit nachtragen?')}</div>
      <button class="btn btn-icon btn-ghost" onclick="_hideDynModal()">✕</button></div>
    <div class="modal-body flex col gap-8">
      <div class="fs-md c-t2">${_t('An diesen Tagen hast du in PLM gearbeitet, aber keine Zeit erfasst:')}</div>
      <div id="trm-list" class="flex col gap-6">${_trmRows(_trmDays)}</div>
    </div>
    <div class="modal-foot">
      <label class="fs-sm c-t3 flex items-c pointer gap-6" style="margin-right:auto">
        <input type="checkbox" onchange="_setRemindOn(!this.checked)" class="check"> ${_t('Nicht mehr erinnern')}</label>
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Später')}</button>
    </div>
  </div>`);
}
function _trmDone(i) {
  _trmDays.splice(i, 1);
  if (!_trmDays.length) return _hideDynModal();
  _showTimeReminder();
}
function _trmFill(i) {
  const d = _trmDays[i];
  if (!d) return;
  openQuickTime({
    date: d.date, choices: d.targets.map(_trmTarget),
    intro: `<div class="fs-sm c-t3">${esc(_t('Nachtragen für {day} — vorgeschlagen ist, was du an dem Tag bearbeitet hast.', { day: _trmDayLabel(d.date) }))}</div>`,
    // Danach die übrigen Tage wieder zeigen
    after: () => { const k = _trmDays.indexOf(d); if (k >= 0) _trmDays.splice(k, 1); if (_trmDays.length) _showTimeReminder(); },
  });
}
function _trmSkip(i) {
  const d = _trmDays[i];
  if (!d) return;
  try {
    const list = [..._remindSkipped(), _remindUid() + ':' + d.date].slice(-60);
    localStorage.setItem('plm.timeRemindSkip', JSON.stringify(list));
  } catch {}
  _trmDone(i);
}
