// 11-time-checkout.js — Zeiterfassung (Auftrag + Item) und Checkout
// Teil der aufgeteilten app.js; klassische Scripts mit gemeinsamem globalem Scope,
// Ladereihenfolge siehe index.html.
// ── ZEITERFASSUNG ─────────────────────────────────────────────
let _teOrderId = null;

async function loadTimeEntries(orderId) {
  _teOrderId = orderId;
  const entries = await api(`/api/time-entries?order_id=${orderId}`);
  const totalH = entries.reduce((s, e) => s + (e.hours||0), 0);
  // Verrechnet wird zum Standard-Stundensatz (bill_rate vom Server)
  const billable = entries.filter(e => e.billable);
  const billableH = billable.reduce((s,e)=>s+(e.hours||0),0);
  const billableAmt = billable.reduce((s,e)=>s+(e.hours||0)*(e.bill_rate||0),0);
  const noRateH = billable.filter(e => !(e.bill_rate > 0)).reduce((s,e)=>s+(e.hours||0),0);
  const el = document.getElementById('time-entries-list');
  if (!el) return;
  el.innerHTML = `
    <div class="flex items-c gap-8 mb-10">
      <div class="sep-label grow" style="margin:0">${_t('Zeiterfassung')}</div>
      <span class="fs-md c-t3">${_t('Total:')} <strong class="c-t1">${_fmtDur(totalH)}</strong></span>
      ${billableAmt>0?`<span class="fs-md c-green">${_t('verrechenbar:')} <strong>${_fmtDur(billableH - noRateH)} = ${fmtCHF(billableAmt)}</strong></span>`:''}
      ${_timerButton('order', orderId)}
      <button class="btn btn-primary btn-sm" onclick="openTimeModal()">${_t('+ Eintrag')}</button>
    </div>
    ${noRateH > 0 ? `<div class="fs-md c-amber mb-8">⚠ ${_t('{time} verrechenbar, aber kein Standard-Stundensatz — sie kommen nicht auf die Rechnung. Unter Einstellungen → Belege & Preise hinterlegen.', { time: _fmtDur(noRateH) })}</div>` : ''}
    ${entries.length ? `<div class="tbl-wrap"><table>
      <thead><tr><th>${_t('Datum')}</th><th>${_t('Stunden')}</th><th>${_t('Beschreibung')}</th><th>${_t('Verrechnen')}</th><th></th></tr></thead>
      <tbody>${entries.map(e => `<tr>
        <td class="fs-md c-t3">${fmtD(e.date)}${_teRangeLine(e)}</td>
        <td class="fs-md fw-semi">${_fmtDur(e.hours)}</td>
        <td class="c-t2">${esc(e.description||'')}${_teUserLine(e)}</td>
        <td class="ta-c"><span class="tag pill fs-md" style="background:${e.billable?'var(--green-soft)':'var(--bg2)'};color:${e.billable?'var(--green)':'var(--t3)'}">${e.billable?_t('Ja'):'—'}</span>${
          e.billable ? `<div class="fs-sm mt-2 nowrap" style="color:${e.bill_rate > 0 ? 'var(--t3)' : 'var(--amber)'}">${
            e.bill_rate > 0 ? `${fmtCHF(e.bill_rate)}/h · ${fmtCHF(e.hours * e.bill_rate)}` : _t('ohne Satz')}</div>` : ''}</td>
        <td class="flex gap-4">${_teActions(e, 'openTimeModal', 'delTimeEntry')}</td>
      </tr>`).join('')}</tbody>
    </table></div>`
    : '<div class="fs-md c-t3" style="padding:12px 0">' + _t('Noch keine Zeiteinträge') + '</div>'}`;
}

function _showDynModal(html) {
  document.getElementById('dynModal')?.remove();
  const ov = document.createElement('div');
  ov.className = 'overlay open'; ov.id = 'dynModal';
  ov.innerHTML = html;
  ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });
  document.body.appendChild(ov);
}
function _hideDynModal() { document.getElementById('dynModal')?.remove(); }

// Von / Bis / Dauer: entweder die Dauer direkt eintippen oder Start und Ende —
// sobald beide Uhrzeiten stehen, rechnet PLM die Dauer aus. Bis vor Von
// zählt über Mitternacht. Im Feld steht die Dauer als Stunden:Minuten (1:30),
// gespeichert wird sie in Stunden. p = Präfix der Feld-IDs im Dialog.
function _teMinutes(start, end) {
  if (!start || !end) return null;
  const min = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  return (min(end) - min(start) + 1440) % 1440;
}

// 90 → "1:30"
function _teHM(min) { return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`; }

// Eingetippte Dauer in Minuten: 1:30, 1h30, 1 h 30 min, 90 min oder 1.5 (Stunden)
function _teParseDuration(s) {
  const t = String(s || '').trim().toLowerCase().replace(',', '.');
  let m;
  if ((m = /^(\d+):([0-5]?\d)$/.exec(t))) return +m[1] * 60 + +m[2];
  if ((m = /^(\d+)\s*h\s*(\d+)\s*(?:min|m)?$/.exec(t))) return +m[1] * 60 + +m[2];
  if ((m = /^(\d+)\s*(?:min|m)$/.exec(t))) return +m[1];
  if ((m = /^(\d+(?:\.\d+)?)\s*h?$/.exec(t))) return Math.round(+m[1] * 60);
  return null;
}

function _teTimeFields(p, e) {
  const min = e.hours ? Math.round(e.hours * 60) : 0;
  return `<div class="form-row cols3" style="margin:0">
        <div class="fg"><label class="fl">${_t('Von')}</label>
          <input id="${p}-start" type="time" class="fi" value="${esc(e.start_time||'')}" oninput="_teFromRange('${p}')"></div>
        <div class="fg"><label class="fl">${_t('Bis')}</label>
          <input id="${p}-end" type="time" class="fi" value="${esc(e.end_time||'')}" oninput="_teFromRange('${p}')"></div>
        <div class="fg"><label class="fl">${_t('Dauer (h:min)')}</label>
          <input id="${p}-hours" type="text" class="fi" placeholder="1:30" value="${min ? _teHM(min) : ''}" oninput="_teClearRange('${p}')"></div>
      </div>`;
}

function _teFromRange(p) {
  const min = _teMinutes(document.getElementById(`${p}-start`).value, document.getElementById(`${p}-end`).value);
  if (min != null) document.getElementById(`${p}-hours`).value = _teHM(min);
}

// Wer die Dauer selbst eintippt, gibt sie direkt an — Von/Bis passen dann nicht mehr
function _teClearRange(p) {
  document.getElementById(`${p}-start`).value = '';
  document.getElementById(`${p}-end`).value = '';
}

function _teTimeValues(p) {
  const start = document.getElementById(`${p}-start`).value;
  const end = document.getElementById(`${p}-end`).value;
  const both = !!(start && end);
  const min = _teParseDuration(document.getElementById(`${p}-hours`).value);
  return { hours: min ? min / 60 : NaN,
           start_time: both ? start : null, end_time: both ? end : null };
}

// Im Team erfassen nur Admins für andere; alle anderen nur für sich selbst
// und bearbeiten nur ihre eigenen Einträge (der Server prüft dasselbe)
function _teOwnOnly() { return state.session?.mode === 'team' && !isAdmin(); }
function _teCanEdit(e) { return !_teOwnOnly() || (e.user_id != null && e.user_id === state.session?.user?.id); }
function _teActions(e, editFn, delFn) {
  return _teCanEdit(e) ? `
    <button class="btn btn-ghost btn-sm btn-icon" onclick="${editFn}(${JSON.stringify(e).replace(/"/g,'&quot;')})">✏</button>
    <button class="btn btn-red btn-sm btn-icon" onclick="${delFn}(${e.id})">✕</button>` : '';
}

// Person des Eintrags: Auswahl erst, wenn es Personen gibt. Neu: wer gerade dran ist.
function _teUserField(p, e) {
  const users = state.session?.users || [];
  if (!users.length) return '';
  if (_teOwnOnly()) {
    const me = state.session.user;
    return `<div class="fg"><label class="fl">${_t('Person')}</label>
      <div class="fi flex items-c gap-6" style="opacity:.8">${_avatar(me?.name || '?', 18, me?.color)}${esc(me?.name || '—')}</div></div>`;
  }
  const sel = e.id ? e.user_id : state.session?.user?.id;
  // Deaktivierte Person eines alten Eintrags bleibt wählbar
  const extra = e.user_id && !users.some(u => u.id === e.user_id) ? [{ id: e.user_id, name: e.user_name || '?' }] : [];
  return `<div class="fg"><label class="fl">${_t('Person')}</label>
    <select id="${p}-user" class="fs">
      <option value="">—</option>
      ${[...users, ...extra].map(u => `<option value="${u.id}"${u.id === sel ? ' selected' : ''}>${esc(u.name)}${u.job_title ? ' · ' + esc(u.job_title) : ''}</option>`).join('')}
    </select></div>`;
}
function _teUserValue(p) {
  const el = document.getElementById(`${p}-user`);
  return el ? { user_id: el.value ? parseInt(el.value) : null } : {};
}
// Person in der Liste: Avatar mit Namen, sonst nichts
function _teUserLine(e) {
  return e.user_name
    ? `<div class="fs-sm c-t3 flex items-c gap-5 mt-2">${_avatar(e.user_name, 16, e.user_color)}${esc(e.user_name)}${
        e.user_job_title ? `<span class="c-t4">· ${esc(e.user_job_title)}</span>` : ''}</div>` : '';
}

// Uhrzeiten unter dem Datum in der Liste, leer wenn nur die Dauer erfasst ist
function _teRangeLine(e) {
  return e.start_time && e.end_time
    ? `<div class="fs-sm c-t4">${esc(e.start_time)}–${esc(e.end_time)}</div>` : '';
}

function openTimeModal(entry) {
  const e = entry || {};
  const hourlyRate = parseFloat(state.settings?.hourly_rate) || 0;
  _showDynModal(`<div class="modal modal-xs">
    <div class="modal-head"><div class="modal-title">${e.id ? _t('Zeiteintrag bearbeiten') : _t('Zeiteintrag erfassen')}</div>
      <button class="btn btn-icon btn-ghost" onclick="_hideDynModal()">✕</button></div>
    <div class="modal-body flex col gap-10">
      <div class="fg"><label class="fl">${_t('Datum')}</label>
        <input id="te-date" type="date" class="fi" value="${e.date||new Date().toISOString().slice(0,10)}"></div>
      ${_teTimeFields('te', e)}
      <div class="fg"><label class="fl">${_t('Beschreibung')}</label>
        <input id="te-desc" type="text" class="fi" placeholder="${_t('Konstruktion, Montage …')}" value="${esc(e.description||'')}"></div>
      ${_teUserField('te', e)}
      <label class="fs-md bd-t flex items-c pointer gap-8" style="padding:6px 0">
        <input type="checkbox" id="te-billable" ${e.billable?'checked':''} class="check">
        <span class="c-t2">${_t('Zeit verrechnen')}</span>
        ${hourlyRate>0?`<span class="c-t3 ml-4">(${fmtCHF(hourlyRate)}/h)</span>`:''}
      </label>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Abbrechen')}</button>
      <button class="btn btn-primary" onclick="saveTimeEntry(${e.id||'null'})">${_t('Speichern')}</button>
    </div>
  </div>`);
}

async function saveTimeEntry(id) {
  const date = document.getElementById('te-date').value;
  const time = _teTimeValues('te');
  const description = document.getElementById('te-desc').value.trim();
  const billable = document.getElementById('te-billable').checked ? 1 : 0;
  if (!time.hours || time.hours <= 0) { toast(_t('Dauer (z.B. 1:30) oder Von und Bis eingeben'), 'err'); return; }
  try {
    if (id) {
      await api(`/api/time-entries/${id}`, 'PUT', { date, ...time, description, billable, ..._teUserValue('te') });
    } else {
      await api('/api/time-entries', 'POST', { order_id: _teOrderId, date, ...time, description, billable, ..._teUserValue('te') });
    }
    _hideDynModal();
    loadTimeEntries(_teOrderId);
    refreshOrderPositionen(_teOrderId);
  } catch {
    _hideDynModal();
    toast(_t('Fehler beim Speichern'), 'err');
  }
}

async function delTimeEntry(id) {
  if (!confirm(_t('Eintrag löschen?'))) return;
  await api(`/api/time-entries/${id}`, 'DELETE');
  loadTimeEntries(_teOrderId);
  refreshOrderPositionen(_teOrderId);
}

// ── ZEITERFASSUNG AM ITEM UND AM PROJEKT ──────────────────────
// Was gerade offen ist: { kind: 'item' | 'project', id }
let _teTarget = null;

async function loadWhereUsed(itemId) {
  const el = document.getElementById('it-whereused-list');
  if (!el) return;
  const rows = await api(`/api/items/${itemId}/where-used`).catch(() => []);
  if (!rows.length) {
    el.innerHTML = '<div class="note">' + _t('Dieses Item wird in keiner Baugruppe verwendet.') + '</div>';
    return;
  }

  // Group rows by parent item id
  const grouped = [];
  const seen = new Map();
  for (const r of rows) {
    if (!seen.has(r.id)) {
      const entry = { ...r, revs: [] };
      seen.set(r.id, entry);
      grouped.push(entry);
    }
    seen.get(r.id).revs.push({ rev_id: r.rev_id, rev: r.rev, status: r.status,
      quantity: r.quantity, unit: r.unit, pinned_rev: r.pinned_rev, rev_outdated: r.rev_outdated });
  }

  el.innerHTML = `<div class="flex col gap-6">
    ${grouped.map(g => `
      <div class="bg-2 bd r-sm clip">
        <div onclick="openProjectAndItem(${g.project_id},${g.id})" class="flex items-c pointer gap-8" style="padding:7px 10px;transition:background .12s" onmouseover="this.style.background='var(--bg3)'" onmouseout="this.style.background=''">
          ${_itemChip(g.item_type, 16)}
          <span class="fs-md code c-t2">${esc(g.item_number)}</span>
          <span class="ellipsis fs-md grow">${esc(g.name)}</span>
          ${_classChip(g.classification, 10)}
          <span class="fs-md code c-t4">${esc(g.project_number)}</span>
        </div>
        <div class="bd-t flex wrap gap-4" style="padding:5px 10px 8px">
          ${g.revs.map(rv => {
            // Welcher Stand dieses Teils steckt in dieser Verwendung?
            const pin = rv.pinned_rev;
            const title = `${fmtN(rv.quantity,0)} ${esc(_unit(rv.unit))}`
              + (pin ? ' · ' + _t('fest auf rev{rev}', { rev: pin.rev }) + (rv.rev_outdated ? ' ' + _t('(nicht mehr aktuell)') : '')
                     : ' ' + _t('· folgt automatisch der aktuellen Revision'));
            return `<span class="inline-flex items-c gap-4">
              <span class="status st-${rv.status} fs-xs pointer" title="${title}"
                onclick="openProjectAndItem(${g.project_id},${g.id},${rv.rev_id})">
                rev${rv.rev}
              </span>
              ${pin ? `<span class="fs-2xs code" style="color:${rv.rev_outdated ? 'var(--amber)' : 'var(--t4)'}" title="${title}">🔒rev${esc(pin.rev)}</span>` : ''}
            </span>`;
          }).join('')}
          <span class="fs-sm c-t4" style="align-self:center;margin-left:2px">${_t(g.revs.length === 1 ? '1 Revision' : '{n} Revisionen', { n: g.revs.length })}</span>
        </div>
      </div>`).join('')}
  </div>`;
}

async function loadErpUsage(itemId) {
  const el = document.getElementById('it-erp-list');
  if (!el) return;
  const { orders, deliveries, via_assembly } = await api(`/api/items/${itemId}/erp-usage`)
    .catch(() => ({ orders: [], deliveries: [], via_assembly: [] }));

  // Angebote sind Aufträge in der Phase „Angebot" — Status und Wörter kommen
  // aus den zentralen Tabellen in 01-core.js
  const row = (label, num, title, badge, date, qty, unit, price, cb, extra = '') =>
    `<div onclick="${cb}" class="flex items-c pointer gap-8 box" style="transition:background .12s" onmouseover="this.style.background='var(--bg3)'" onmouseout="this.style.background='var(--bg2)'">
      <span class="fs-2xs c-t4" style="min-width:44px">${label}</span>
      <span class="fs-md c-blue shrink-0">${esc(num)}</span>
      <span class="ellipsis fs-md grow">${esc(title||'—')}</span>
      ${extra}
      <span class="fs-sm c-t3 shrink-0">${fmtN(qty,0)} ${esc(_unit(unit))}</span>
      ${price != null ? `<span class="fs-sm c-t2 shrink-0">${fmtCHF(price)}</span>` : ''}
      ${badge}
      ${date ? `<span class="fs-xs c-t4 shrink-0">${fmtD(date)}</span>` : ''}
    </div>`;

  // Welcher Stand steckt in diesem Produktionsauftrag? Fixiert = Schloss,
  // vor der Lieferung automatisch (blass), ↑ = es gibt inzwischen eine neuere
  const revTag = d => !d.rev ? '' : `<span class="inline-flex items-c shrink-0 gap-3"
      title="${d.rev_auto ? _t('folgt automatisch der aktiven Revision') : d.status === 'DELIVERED' ? _t('gelieferter Stand') : _t('fest gewählt')}">
      <span class="status st-${d.rev_status || 'DFT'}" style="font-size:var(--fs-xs)${d.rev_auto ? ';opacity:.7' : ''}">${d.rev_auto ? '' : '🔒 '}rev${esc(d.rev)}</span>
      ${d.rev_outdated ? '<span class="fs-2xs c-amber">↑</span>' : ''}
    </span>`;

  const section = (title, items, renderFn, hint = '') => items.length ? `
    <div class="caps" style="margin:12px 0 5px">${title}</div>
    ${hint ? `<div class="fs-sm c-t4" style="margin:-2px 0 6px">${hint}</div>` : ''}
    <div class="flex col gap-4">${items.map(renderFn).join('')}</div>` : '';

  const activeOrders = orders.filter(o => ['CONFIRMED','DELIVERED','INVOICED'].includes(o.status));
  const totalQty = activeOrders.reduce((s, o) => s + (parseFloat(o.quantity) || 0), 0);
  const totalRev = activeOrders.reduce((s, o) => s + ((parseFloat(o.quantity)||0) * (parseFloat(o.unit_price)||0)), 0);

  const summaryHtml = (orders.length > 0) ? `
    <div class="flex wrap items-c gap-12 mb-4 box">
      <span class="caps">${_t('Total Aufträge')}</span>
      <span class="fs-lg fw-semi">${fmtCHF(totalRev)}</span>
      <span class="fs-sm c-t3">${fmtN(totalQty,0)} ${_unit('pcs')} · ${_t(activeOrders.length === 1 ? '1 Auftrag' : '{n} Aufträge', { n: activeOrders.length })}</span>
      ${orders.length !== activeOrders.length ? `<span class="fs-xs c-t4">${_t('(nur bestätigte, gelieferte und fakturierte)')}</span>` : ''}
    </div>` : '';

  // Ein Produktionsauftrag kann direkt und als Teil einer Baugruppe auftauchen — einmal zählen
  const outdated = new Set([...deliveries, ...via_assembly].filter(d => d.status === 'DELIVERED' && d.rev_outdated).map(d => d.id)).size;
  const html = summaryHtml + [
    section(_t('Aufträge und Angebote'), orders, o => row(o.status === 'QUOTE' ? _t('ANGEBOT') : _t('AUFTRAG'), o.number, o.title,
      stBadge('order', o.status, 'font-size:var(--fs-xs);flex-shrink:0'), o.order_date, o.quantity, o.unit, o.unit_price,
      `gotoView('orders');openOrderDetail(${o.id})`)),
    section(_t('Produktionsaufträge'), deliveries, d => row(_t('PROD.'), d.number, d.customer_name || d.title,
      stBadge('delivery', d.status, 'font-size:var(--fs-xs);flex-shrink:0'), d.delivery_date, d.quantity, d.unit, null,
      `gotoView('deliveries');openDeliveryDetail(${d.id})`, revTag(d)),
      outdated ? `<span class="c-amber">↑</span> ${_t(outdated === 1 ? '1 gelieferter Produktionsauftrag hat einen älteren Stand als die aktuelle Revision' : '{n} gelieferte Produktionsaufträge haben einen älteren Stand als die aktuelle Revision', { n: outdated })}` : ''),
    section(_t('Geliefert als Teil einer Baugruppe'), via_assembly, d => row(_t('IN BG'), d.number, `${d.via_item_number || ''} · ${d.customer_name || d.title}`,
      stBadge('delivery', d.status, 'font-size:var(--fs-xs);flex-shrink:0'), d.delivery_date, d.quantity, d.unit, null,
      `gotoView('deliveries');openDeliveryDetail(${d.id})`, revTag(d))),
  ].join('');

  el.innerHTML = html || '<div class="note">' + _t('Dieses Item wurde noch in keinem Auftrag, Angebot oder Produktionsauftrag verwendet.') + '</div>';
}

function loadItemTimeEntries(itemId) { return _loadTimeTab({ kind: 'item', id: itemId }); }
function loadProjectTimeEntries(projectId) { return _loadTimeTab({ kind: 'project', id: projectId }); }
async function _loadTimeTab(target) {
  _teTarget = target;
  const { kind, id } = target;
  const el = document.getElementById(`${kind}-time-list`);
  if (!el) return;
  const [entries, byUser] = await Promise.all([
    api(`/api/time-entries?${kind}_id=${id}`),
    api(`/api/${kind}s/${id}/time-summary`).catch(() => []),
  ]);
  if (_teTarget !== target) return;   // inzwischen etwas anderes offen
  const totalH = entries.reduce((s, e) => s + (parseFloat(e.hours)||0), 0);
  // Kosten nur für Admins — der Server schickt sie sonst gar nicht
  const showCost = isAdmin() && entries.some(e => e.rate != null);
  el.innerHTML = `
    ${_itemTimeOverview(byUser, kind)}
    <div class="flex items-c jc-between mb-10">
      <span class="fs-md c-t3">${entries.length ? _t('{n} Einträge · {time} gesamt', { n: entries.length, time: _fmtDur(totalH) }) : _t('Noch keine Einträge')}</span>
      <div class="flex gap-6">${_timerButton(kind, id)}
        <button class="btn btn-primary btn-sm" onclick="openItemTimeModal()">${_t('+ Eintrag')}</button></div>
    </div>
    ${entries.length ? `<div class="tbl-wrap"><table>
      <thead><tr>
        <th>${_t('Datum')}</th><th>${_t('Stunden')}</th><th>${_t('Beschreibung')}</th>${showCost ? `<th class="ta-r">${_t('Kosten')}</th>` : ''}<th></th>
      </tr></thead>
      <tbody>
        ${entries.map(e => `<tr>
          <td class="fs-md">${fmtD(e.date)}${_teRangeLine(e)}</td>
          <td class="fs-md nowrap">${_fmtDur(e.hours)}</td>
          <td class="fs-md c-t2">${esc(e.description||'—')}${_teUserLine(e)}</td>
          ${showCost ? `<td class="fs-md ta-r nowrap">${e.rate != null
            ? `${fmtCHF(e.hours * e.rate)}<div class="fs-sm c-t4">${fmtCHF(e.rate)}/h</div>`
            : '<span class="c-t4">—</span>'}</td>` : ''}
          <td class="nowrap">${_teActions(e, 'openItemTimeModal', 'delItemTimeEntry')}</td>
        </tr>`).join('')}
      </tbody>
    </table></div>` : ''}`;
}

// Wer wie lange daran gearbeitet hat — nur hier, nicht im Datenblatt.
// Bei Baugruppen samt den Teilen der Stückliste, wie die Entwicklungszeit;
// beim Projekt samt allen seinen Teilen.
function _itemTimeOverview(rows, kind = 'item') {
  if (!rows.length) return '';
  const isProject = kind === 'project';
  const total = rows.reduce((s, r) => s + (r.hours || 0), 0);
  const withTree = rows.some(r => r.hours - r.own_hours > 0.001);
  const showCost = isAdmin() && rows.some(r => r.cost != null);
  const totalCost = rows.reduce((s, r) => s + (r.cost || 0), 0);
  const unpriced = rows.reduce((s, r) => s + (r.unpriced_hours || 0), 0);
  const num = 'font-size:var(--fs-md);text-align:right;white-space:nowrap';
  const person = r => r.user_name
    ? `<div class="flex items-c gap-8">${_avatar(r.user_name, 22, r.user_color)}<div class="min-w-0">
        <div class="fs-md">${esc(r.user_name)}</div>${r.user_job_title ? `<div class="fs-sm c-t3">${esc(r.user_job_title)}</div>` : ''}</div></div>`
    : `<span class="fs-md c-t3">${_t('Ohne Person')}</span>`;
  const share = r => {
    const pct = total > 0 ? Math.round(r.hours / total * 100) : 0;
    return `<div class="flex items-c gap-8" style="min-width:110px">
      <div class="bg-3 grow r-xs clip" style="height:6px">
        <div class="h-full" style="width:${pct}%;background:${/^#[0-9a-f]{6}$/i.test(r.user_color || '') ? r.user_color : 'var(--blue)'}"></div></div>
      <span class="fs-sm ta-r c-t3" style="width:34px">${pct}%</span></div>`;
  };
  return `<div class="sep-label mt-0">${_t('Übersicht nach Person')}</div>
    <div class="tbl-wrap mb-6"><table>
      <thead><tr><th>${_t('Person')}</th><th class="ta-r">${_t('Stunden')}</th>
        ${withTree ? `<th class="ta-r" title="${isProject ? _t('Direkt am Projekt erfasst, ohne seine Teile')
          : _t('Direkt an diesem Item erfasst, ohne die Teile der Stückliste')}">${_t('davon hier')}</th>` : ''}
        <th>${_t('Anteil')}</th>${showCost ? `<th class="ta-r">${_t('Kosten')}</th>` : ''}</tr></thead>
      <tbody>
        ${rows.map(r => `<tr>
          <td>${person(r)}</td>
          <td style="${num}">${_fmtDur(r.hours)}</td>
          ${withTree ? `<td class="c-t3" style="${num}">${_fmtDur(r.own_hours)}</td>` : ''}
          <td>${share(r)}</td>
          ${showCost ? `<td style="${num}">${r.cost != null ? fmtCHF(r.cost) : '—'}${r.cost != null && r.hours > 0
            ? `<div class="fs-sm c-t4" title="${_t('Durchschnitt der beim Erfassen festgehaltenen Sätze')}">Ø ${fmtCHF(r.cost / (r.hours - r.unpriced_hours))}/h</div>` : ''}</td>` : ''}
        </tr>`).join('')}
        ${rows.length > 1 ? `<tr class="fw-semi">
          <td class="fs-md">${_t('Total')}</td>
          <td style="${num}">${_fmtDur(total)}</td>
          ${withTree ? `<td class="c-t3" style="${num}">${_fmtDur(rows.reduce((s, r) => s + (r.own_hours || 0), 0))}</td>` : ''}
          <td></td>${showCost ? `<td style="${num}">${fmtCHF(totalCost)}</td>` : ''}
        </tr>` : ''}
      </tbody>
    </table></div>
    <div class="fs-sm c-t4 mb-16 lh-relaxed">
      ${withTree ? (isProject ? _t('Samt allen Teilen des Projekts. Die Einträge unten stehen direkt am Projekt.')
        : _t('Samt den Teilen der Stückliste, wie die Entwicklungszeit im Datenblatt. Die Einträge unten gehören nur zu diesem Item.')) + ' ' : ''}
      ${showCost && unpriced > 0 ? _t('{time} ohne Stundensatz sind nicht in den Kosten enthalten.', { time: _fmtHours(unpriced) }) + ' ' : ''}
      ${isProject ? '' : _t('Diese Übersicht steht nur hier, nicht im Datenblatt.')}
    </div>`;
}

// opts (nach dem Check-in): title, intro (HTML oben), cancel (Text), foot (HTML links unten)
function openItemTimeModal(entry, opts = {}) {
  const e = entry || {};
  _showDynModal(`<div class="modal modal-xs">
    <div class="modal-head">
      <div class="modal-title">${opts.title || (e.id ? _t('Zeit bearbeiten') : _t('Zeit erfassen'))}</div>
      <button class="btn btn-icon btn-ghost" onclick="_hideDynModal()">✕</button>
    </div>
    <div class="modal-body flex col gap-10">
      ${opts.intro || ''}
      <div class="fg"><label class="fl">${_t('Datum')}</label>
        <input id="ite-date" type="date" class="fi" value="${e.date||new Date().toISOString().slice(0,10)}"></div>
      ${_teTimeFields('ite', e)}
      <div class="fg"><label class="fl">${_t('Beschreibung')}</label>
        <input id="ite-desc" type="text" class="fi" placeholder="${_teTarget?.kind === 'project'
          ? _t('Besprechung, Konzept, Recherche …') : _t('Konstruktion, Recherche, CAD …')}" value="${esc(e.description||'')}"></div>
      ${_teUserField('ite', e)}
    </div>
    <div class="modal-foot">
      ${opts.foot || ''}
      <button class="btn btn-ghost" onclick="_hideDynModal()">${opts.cancel || _t('Abbrechen')}</button>
      <button class="btn btn-primary" onclick="saveItemTimeEntry(${e.id||'null'})">${_t('Speichern')}</button>
    </div>
  </div>`);
}

async function saveItemTimeEntry(id) {
  const date  = document.getElementById('ite-date').value;
  const time  = _teTimeValues('ite');
  const description = document.getElementById('ite-desc').value.trim();
  if (!time.hours || time.hours <= 0) { toast(_t('Dauer (z.B. 1:30) oder Von und Bis eingeben'), 'err'); return; }
  if (id) {
    await api(`/api/time-entries/${id}`, 'PUT', { date, ...time, description, billable: 0, ..._teUserValue('ite') });
  } else {
    await api('/api/time-entries', 'POST', { [`${_teTarget.kind}_id`]: _teTarget.id, date, ...time, description, billable: 0, ..._teUserValue('ite') });
  }
  _hideDynModal();
  await _refreshItemDevTime();
}

// Die Entwicklungszeit im Datenblatt kommt mit dem Item vom Server — nach einer
// Änderung an den Zeiten das offene Item neu laden, damit sie nicht veraltet.
// Beim Projekt ebenso, wegen der Stunden am Tab.
async function _refreshItemDevTime() {
  const { kind, id } = _teTarget;
  if (kind === 'project') {
    if (state.project?.id === id && document.getElementById('pt-time')) {
      state.project = await api('/api/projects/' + id);
      _rerenderProjectDetail();   // bleibt im Tab Zeiten, lädt die Liste neu
    } else loadProjectTimeEntries(id);
    return;
  }
  const itemId = id;
  if (state.item?.id === itemId) {
    state.item = await api('/api/items/' + itemId);
    renderItemDetail(state.item, state.activeRevId);   // bleibt im Tab Zeiten, lädt die Liste neu
  } else {
    loadItemTimeEntries(itemId);
  }
}

async function delItemTimeEntry(id) {
  if (!confirm(_t('Eintrag löschen?'))) return;
  await api(`/api/time-entries/${id}`, 'DELETE');
  await _refreshItemDevTime();
}

// ── CHECKOUT ──────────────────────────────────────────────────
const CHECKOUT_TYPES = [
  { key: 'CAD',         label: _t('CAD-Dateien'),     hint: '.step, .stp, .par, .asm, .3mf …' },
  { key: 'STL',         label: 'STL',              hint: '.stl' },
  { key: 'GCODE',       label: 'G-Code',           hint: '.gcode, .nc …' },
  { key: 'PDF',         label: 'PDF',              hint: '.pdf' },
  { key: 'IMAGE',       label: _t('Bilder'),           hint: '.png, .jpg …' },
  { key: 'DOC',         label: _t('Dokumente'),        hint: '.docx, .txt …' },
  { key: 'SPREADSHEET', label: _t('Tabellen'),         hint: '.xlsx, .csv …' },
  { key: 'OTHER',       label: _t('Sonstige'),         hint: '' },
];

function openCheckoutModal(itemId, itemNumber, itemType, hasRel) {
  const isAsm = itemType === 'asm';
  _showDynModal(`<div class="modal modal-sm">
    <div class="modal-head">
      <div class="modal-title">${_t('Auschecken — {number}', { number: esc(itemNumber) })}</div>
      <button class="btn btn-icon btn-ghost" onclick="_hideDynModal()">✕</button>
    </div>
    <div class="modal-body">
      ${isAsm ? `<div class="fs-md c-t2 r-sm mb-14" style="background:var(--blue-tint);border:1px solid var(--blue-line);padding:9px 12px">
        ${_t('Baugruppe: jedes Teil aus der Stückliste kommt in seinen eigenen Ordner daneben — wie beim einzelnen Auschecken, mit festen Dateinamen ohne Revision. So findet das CAD die Teile immer am selben Ort, und ein Teil lässt sich zwischendurch einzeln hochladen.')}
      </div>` : ''}
      <div class="caps mb-8">${_t('Revision')}</div>
      <div class="flex gap-8 mb-14">
        <label class="flex items-c grow pointer box gap-8">
          <input type="radio" name="co-revmode" value="latest" checked class="shrink-0 pointer accent" style="width:14px;height:14px">
          <div><div class="fs-md fw-medium">${_t('Neueste Revision')}</div></div>
        </label>
        <label class="flex items-c gap-8 bg-2 bd-2 r-sm pointer" style="padding:7px 12px;flex:1${hasRel ? '' : ';opacity:.4;pointer-events:none'}">
          <input type="radio" name="co-revmode" value="released" ${hasRel ? '' : 'disabled'} class="shrink-0 pointer" style="accent-color:var(--green);width:14px;height:14px">
          <div><div class="fs-md fw-medium">${_t('Freigegeben (REL)')}</div></div>
        </label>
      </div>
      <div class="caps mb-8">${_t('Dateitypen auswählen')}</div>
      <div class="grid gap-6 mb-4" style="grid-template-columns:1fr 1fr">
        ${CHECKOUT_TYPES.map(t => `
          <label class="flex items-c pointer gap-8 box" style="transition:border-color .15s" onmouseover="this.style.borderColor='var(--line3)'" onmouseout="this.style.borderColor='var(--line2)'">
            <input type="checkbox" class="co-type check" value="${t.key}" checked>
            <div>
              <div class="fs-md fw-medium">${t.label}</div>
              ${t.hint?`<div class="fs-md c-t4">${t.hint}</div>`:''}
            </div>
          </label>`).join('')}
      </div>
      <label class="flex items-c pointer gap-8 mt-6">
        <input type="checkbox" id="co-all" checked class="check" onchange="document.querySelectorAll('.co-type').forEach(c=>c.checked=this.checked)">
        <span class="fs-md c-t3">${_t('Alle Typen auswählen')}</span>
      </label>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Abbrechen')}</button>
      <button class="btn btn-teal" onclick="doCheckout(${itemId})">${_t('⬇ Auschecken')}</button>
    </div>
  </div>`);
}

async function doCheckout(itemId) {
  const types = [...document.querySelectorAll('.co-type:checked')].map(c => c.value);
  if (!types.length) { toast(_t('Mindestens einen Dateityp wählen'), 'err'); return; }
  const modeEl = document.querySelector('input[name="co-revmode"]:checked');
  const mode = modeEl ? modeEl.value : 'latest';

  const btn = document.querySelector('.modal-foot .btn-teal');
  const orig = btn?.textContent;
  if (btn) { btn.textContent = _t('⏳ Wird kopiert…'); btn.disabled = true; }

  try {
    let r = await api(`/api/items/${itemId}/checkout`, 'POST', { types, mode });
    // Schon auf einem anderen PC ausgecheckt: dort Bearbeitetes wäre hier nicht dabei
    if (r.ask === 'elsewhere') {
      const lines = r.elsewhere.map(c => `• ${c.item_number} ${c.item_name} — ` + _t('auf {host} seit {date}', { host: c.host, date: fmtDate(c.checked_out || c.created_at) }));
      if (!confirm(_t('Schon ausgecheckt auf einem anderen PC:') + `\n\n${lines.join('\n')}\n\n`
        + _t('Was dort bearbeitet wird, ist hier nicht dabei — am besten dort zuerst einchecken. Trotzdem auschecken?'))) {
        if (btn) { btn.textContent = orig; btn.disabled = false; }
        return;
      }
      r = await api(`/api/items/${itemId}/checkout`, 'POST', { types, mode, force: true });
    }
    _hideDynModal();
    if (r.warning) { toast(r.warning, 'err'); return; }
    // Freigegebenen Stand nur ansehen: keine Arbeitszeit
    r.timer = mode === 'released' ? null : await startTimerOnCheckout(itemId);
    await loadCheckouts();
    if (document.getElementById('project-tree')) renderProjectTree(state.project);
    if (state.item) renderItemDetail(state.item, state.activeRevId);
    _showCheckoutResult(r);
  } catch {
    if (btn) { btn.textContent = orig; btn.disabled = false; }
    toast(_t('Fehler beim Auschecken'), 'err');
  }
}

// Registry: folder paths stored here, referenced by index in onclick (avoids path-escaping in HTML)
let _coFolders = [];

function _coOpen(i)      { openCheckoutFolder(_coFolders[i]); }
function _coIn(i, btn)   { doCheckin(_coFolders[i], btn); }

// Teile einer ausgecheckten Baugruppe, je in ihrem eigenen Ordner daneben
function _coPartsHtml(c) {
  const parts = (c.parts || []).map(p => state.checkouts.find(x => x.folder_name === p)).filter(Boolean);
  if (!parts.length) return '';
  return `<div class="c-t3 mb-6 fs-md">${_t(parts.length === 1 ? '+ 1 Teil in eigenem Ordner:' : '+ {n} Teile in eigenen Ordnern:', { n: parts.length })}
    <span class="code">${parts.map(p => esc(p.item_number) + (p.own ? ' (' + _t('auch einzeln') + ')' : '')).join(', ')}</span></div>`;
}

function _showCheckoutResult(r) {
  _coFolders = [r.folder];
  _showDynModal(`<div class="modal modal-md">
    <div class="modal-head">
      <div class="modal-title"><span class="c-green">✓</span> ${_t('Ausgecheckt — {n} Dateien', { n: r.files.length })}</div>
      <button class="btn btn-icon btn-ghost" onclick="_hideDynModal()">✕</button>
    </div>
    <div class="modal-body">
      <div class="mb-12 box">
        <div class="caps mb-4">${_t('Ordner')}</div>
        <div class="fs-md break-all select-all c-t1">${esc(r.folder)}</div>
      </div>
      ${r.timer && state.timer ? `<div class="fs-md c-t2 mb-10">⏱ ${_t(r.timer === 'started' ? 'Stoppuhr gestartet um {time}.' : 'Stoppuhr läuft seit {time}.', { time: _ztHHMM(new Date(state.timer.started_at)) })}
        <span class="c-t3">${_t('Beim Einchecken speichern oder verwerfen.')}</span></div>` : ''}
      ${r.parts ? `<div class="fs-md c-t2 mb-10">${_t(r.parts === 1 ? '1 Teil liegt in seinem eigenen Ordner daneben.' : '{n} Teile liegen in ihren eigenen Ordnern daneben.', { n: r.parts })}</div>` : ''}
      ${(r.folders || []).some(f => f.reused) ? `<div class="fs-md c-t3 mb-10">${_t('Schon ausgecheckt, unverändert gelassen:')}
        <span class="code">${r.folders.filter(f => f.reused && f.folder !== r.folder).map(f => esc(f.item_number)).join(', ') || esc(r.folders[0].item_number)}</span></div>` : ''}
      ${r.files.some(f=>f.readonly) ? `<div class="fs-md c-amber r-sm mb-10" style="background:var(--amber-tint);border:1px solid var(--amber-line);padding:7px 10px">
        ${_t('🔒 Freigegebene Dateien (REL) sind schreibgeschützt kopiert worden.')}
      </div>` : ''}
      <div class="flex col scroll-y gap-2" style="max-height:220px">
        ${r.files.map(f => `
          <div class="bg-2 flex items-c gap-8 r-xs" style="padding:5px 8px">
            <span class="ds-type dt-${f.ds_type} fs-xs shrink-0">${f.ds_type}</span>
            <span class="ellipsis fs-md c-t2 grow">${esc(f.name)}</span>
            <span class="fs-md code c-t4 shrink-0">${esc(f.item_number)}</span>
            ${f.readonly ? `<span title="${_t('Schreibgeschützt (REL)')}" class="fs-md c-amber">🔒</span>` : ''}
          </div>`).join('')}
      </div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-red btn-sm" onclick="_coIn(0,this)">${_t('⬆ Einchecken')}</button>
      <div class="grow"></div>
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Schliessen')}</button>
      <button class="btn btn-teal" id="co-open-btn" onclick="_coOpen(0);_hideDynModal()">${_t('📂 Ordner öffnen')}</button>
    </div>
  </div>`);
  // Enter öffnet den Ordner, Esc schliesst (wie jedes Fenster)
  document.getElementById('co-open-btn')?.focus();
}

// Einchecken: übernommen wird nur, was geändert wurde. Betrifft eine Änderung
// ein Teil, das nicht im Entwurf ist (freigegeben, in Review, veraltet,
// geliefert), fragt PLM nach: als neue Revision hochladen, verwerfen oder
// abbrechen. null = abgebrochen, der Checkout-Ordner bleibt.
async function _checkin(folder) {
  let r = await api('/api/checkout/checkin', 'POST', { folder });
  if (r.ask === 'rel_changed') {
    const choice = await _askRelChanged(r);
    r = choice ? await api('/api/checkout/checkin', 'POST', { folder, rel_changes: choice }) : null;
  }
  // Neue Dateien unter alten Adressen: Vorschauen neu laden (08-ui-api.js)
  if (r?.uploaded?.length) _previewV++;
  return r;
}

// Was mit einer Änderung passiert, je nach heutigem Stand des Teils
const CHECKIN_LOCKED = {
  REL: [_t('freigegeben'), _t('die Freigabe bleibt, die Änderung kommt per ECO in eine neue Revision')],
  REV: [_t('in Review'), _t('die Revision geht zurück auf Entwurf und bekommt die Änderung')],
  OBS: [_t('veraltet'), _t('eine neue Revision bekommt den bisherigen Inhalt und die Änderung')],
  ECO: [_t('im ECO'), _t('eine neue Revision bekommt den bisherigen Inhalt und die Änderung')],
  DELIVERED: [_t('geliefert'), _t('eine neue Revision bekommt den bisherigen Inhalt und die Änderung')],
};

function _askRelChanged(r) {
  return new Promise(resolve => {
    window._relChoice = v => { _hideDynModal(); resolve(v); };
    const n = r.files.length;
    const byItem = new Map();
    for (const f of r.files) byItem.set(f.item_number, [...(byItem.get(f.item_number) || []), f]);
    const groups = [...byItem].map(([number, files]) => {
      const [label, what] = CHECKIN_LOCKED[files[0].status] || [_t('gesperrt'), _t('eine neue Revision bekommt die Änderung')];
      return `<div class="box">
        <div class="fs-md"><span class="c-blue">${esc(number)}</span>
          <span class="c-t3">${_t('rev{rev} ist', { rev: esc(files[0].rev) })}</span> <strong class="c-amber">${label}</strong></div>
        ${files.map(f => `<div class="c-t2 fs-md mt-4">✎ ${esc(f.name)}</div>`).join('')}
        <div class="c-t3 mt-4 fs-md">${_t('Hochladen: {what}.', { what })}</div>
      </div>`;
    }).join('');
    _showDynModal(`<div class="modal">
      <div class="modal-head">
        <div class="modal-title c-amber">${_t(n === 1 ? '1 geänderte Datei — neu hochladen?' : '{n} geänderte Dateien — neu hochladen?', { n })}</div>
        <button class="btn btn-icon btn-ghost" onclick="_relChoice(null)">✕</button>
      </div>
      <div class="modal-body flex col gap-8">
        <div class="fs-md c-t2">${_t(n === 1 ? 'Im Checkout wurde eine Datei geändert, deren Stand in PLM gesperrt ist.' : 'Im Checkout wurden Dateien geändert, deren Stand in PLM gesperrt ist.')}
          ${_t('Die Dateien in PLM bleiben unangetastet, bis du entscheidest.')}</div>
        <div class="flex col scroll-y gap-6" style="max-height:260px">${groups}</div>
        <div class="c-t3 fs-md">${_t('<strong class="c-t2">Verwerfen</strong> legt die geänderten Dateien in den Papierkorb, in PLM bleibt der bisherige Stand.')}
          ${_t('<strong class="c-t2">Abbrechen</strong> lässt den Ordner stehen.')}</div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" onclick="_relChoice(null)">${_t('Abbrechen')}</button>
        <button class="btn btn-red" onclick="_relChoice('discard')">${_t('Änderungen verwerfen')}</button>
        <button class="btn btn-primary" onclick="_relChoice('new_revision')">${_t('Als neue Revision hochladen')}</button>
      </div>
    </div>`);
    document.getElementById('dynModal').addEventListener('click', e => { if (e.target.id === 'dynModal') resolve(null); });
  });
}

function _checkinMessage(r) {
  const trashed = r.trashed?.length || 0;
  return _checkinBaseMessage(r) + (trashed ? ' · ' + _t(trashed === 1 ? '1 Datei, die nicht in PLM ist, liegt jetzt im Papierkorb'
    : '{n} Dateien, die nicht in PLM sind, liegen jetzt im Papierkorb', { n: trashed }) : '');
}
function _checkinBaseMessage(r) {
  const count = r.uploaded?.length || 0;
  // Teil einer noch ausgecheckten Baugruppe: hochgeladen, der Ordner bleibt
  if (r.kept_for?.length) return (r.discarded ? _t('Änderungen verworfen, Stand aus PLM zurückgeholt') : count
    ? _t(count === 1 ? '1 geänderte Datei hochgeladen' : '{n} geänderte Dateien hochgeladen', { n: count })
    : _t('Nichts geändert')) + ' — ' + _t('der Ordner bleibt, {list} ist ausgecheckt', { list: r.kept_for.join(', ') });
  // Noch geöffnet (meist im CAD): Hochgeladenes ist in PLM, der Ordner bleibt als Checkout
  if (r.folder_left) return _t('Eingecheckt, aber der Ordner bleibt — noch geöffnet: {files}. Programm schliessen und nochmals einchecken.',
    { files: r.folder_left.join(', ') });
  const locked = (r.revisions || []).filter(x => x.was && x.was !== 'DFT');
  if (locked.length) return _t('Eingecheckt — Änderungen in {list}', { list: locked.map(x => `${x.item_number} rev${x.rev}`).join(', ') })
    + (r.discarded ? ', ' + _t('{n} verworfen', { n: r.discarded }) : '') + ', ' + _t('Ordner gelöscht');
  if (r.discarded) return _t('Eingecheckt — Änderungen verworfen') + (count ? ', ' + _t('{n} in den Entwurf übernommen', { n: count }) : '') + ', ' + _t('Ordner gelöscht');
  return (count > 0
    ? _t(count === 1 ? 'Eingecheckt — 1 geänderte Datei übernommen, Ordner gelöscht' : 'Eingecheckt — {n} geänderte Dateien übernommen, Ordner gelöscht', { n: count })
    : _t('Eingecheckt — nichts geändert, Ordner gelöscht'))
    + (r.parts_checked_in ? ' · ' + _t(r.parts_checked_in === 1 ? 'mit 1 Teile-Ordner' : 'mit {n} Teile-Ordnern', { n: r.parts_checked_in }) : '')
    + (r.parts_kept?.length ? ' · ' + _t('bleiben ausgecheckt: {list}', { list: r.parts_kept.join(', ') }) : '');
}
// Checkouts, die oben stehen: eine Baugruppe samt ihren Teilen zählt einmal
function _checkoutRoots() { return (state.checkouts || []).filter(c => c.is_root !== false); }
// Rückfrage vor dem Einchecken — ein Teil einer offenen Baugruppe wird nur hochgeladen
function _checkinConfirmText(folder) {
  const c = (state.checkouts || []).find(x => x.folder === folder);
  if (c?.with_active?.length) {
    const asm = c.with_active.map(f => state.checkouts.find(x => x.folder_name === f)?.item_number || f).join(', ');
    return _t('Geänderte Dateien in PLM hochladen?') + '\n\n' + _t('Der Ordner bleibt, weil {list} ausgecheckt ist und im CAD darauf verweist.', { list: asm });
  }
  const parts = (c?.parts || []).filter(p => state.checkouts.some(x => x.folder_name === p)).length;
  return _t('Geänderte Dateien in PLM übernehmen und Checkout-Ordner löschen?\n\nUnveränderte Dateien bleiben in PLM, wie sie sind.')
    + (parts ? '\n\n' + _t(parts === 1 ? 'Der Ordner des Teils wird mit eingecheckt, ausser es ist auch einzeln oder mit einer anderen Baugruppe ausgecheckt.' : 'Die {n} Teile-Ordner werden mit eingecheckt, ausser ein Teil ist auch einzeln oder mit einer anderen Baugruppe ausgecheckt.', { n: parts }) : '');
}

async function doCheckin(folder, btn) {
  if (!confirm(_checkinConfirmText(folder))) return;
  const orig = btn?.innerHTML;
  if (btn) { btn.innerHTML = '⏳…'; btn.disabled = true; }
  const items = _checkoutItems(folder);   // für die Stoppuhr, falls etwas schiefgeht
  try {
    const r = await _checkin(folder);
    await loadCheckouts();
    _hideDynModal();
    if (!r) {
      if (btn) { btn.innerHTML = orig; btn.disabled = false; }
      toast(_t('Nicht eingecheckt — der Checkout-Ordner bleibt'), 'ok');
      return;
    }
    toast(_checkinMessage(r), r.folder_left ? 'err' : 'ok');
    await _refreshOpenViews(null, r.revisions?.length ? null : state.activeRevId);
    const changed = (r.uploaded?.length || 0) > 0;
    // Läuft die Stoppuhr für das Teil (oder eines der Baugruppe): stoppen — sonst fragen.
    // Noch geöffnet oder nur hochgeladen: nicht fragen, es wird wohl weitergearbeitet.
    if (await stopTimerAfterCheckin(items, changed)) return;
    if (!r.folder_left && !r.kept_for) askTimeAfterCheckin(r.checked_out, changed);
  } catch (e) {
    if (btn) { btn.innerHTML = orig; btn.disabled = false; }
    toast(_t('Fehler beim Einchecken:') + ' ' + (e.message||''), 'err');
    await stopTimerAfterCheckin(items);
  }
}

async function doCheckinAll() {
  const roots = _checkoutRoots();
  if (!roots.length) return;
  if (!confirm(_t('Alle {n} Checkouts einchecken und Ordner löschen?', { n: roots.length }))) return;
  let kept = 0;
  const items = roots.flatMap(c => _checkoutItems(c.folder));
  for (const c of roots) {   // eine Baugruppe nimmt ihre Teile mit
    try { const r = await _checkin(c.folder); if (!r || r.folder_left) kept++; } catch {}
  }
  await loadCheckouts();
  _hideDynModal();
  toast(kept ? _t(kept === 1 ? 'Eingecheckt — 1 Checkout bleibt bestehen' : 'Eingecheckt — {n} Checkouts bleiben bestehen', { n: kept }) : _t('Alle Checkouts eingecheckt'), 'ok');
  await _refreshOpenViews(null, state.activeRevId);
  await stopTimerAfterCheckin(items);
}

// Nach Einchecken oder Import: Projektbaum und offenes Item frisch vom Server.
// itemId: nur dieses Item neu laden; ohne Angabe das offene.
async function _refreshOpenViews(itemId, revId) {
  await refreshOpenProject();
  if (!state.item || (itemId != null && state.item.id !== itemId)) return;
  state.item = await api('/api/items/' + state.item.id);
  renderItemDetail(state.item, revId);
}

async function openCheckoutFolder(folder) {
  try {
    await api('/api/checkout/open', 'POST', { folder });
    toast(_t('Ordner wird geöffnet…'), 'ok');
  } catch {
    toast(_t('Ordner öffnen fehlgeschlagen — Pfad kopiert'), 'err');
    try { navigator.clipboard.writeText(folder); } catch {}
  }
}

// Dateien und liegen gebliebene Ordner früherer Check-ins löschen, die PLM
// schon hat, dazu unveränderte Arbeitskopien im Slicer-Ordner — der Server
// prüft den Inhalt noch einmal
const _prodSafe = () => (_scanResult.production || []).filter(p => !p.own.length);
const _prodOwn = () => (_scanResult.production || []).filter(p => p.own.length);
async function cleanupCheckoutDir(btn) {
  const n = (_scanResult.in_plm?.length || 0) + (_scanResult.slicer?.in_plm?.length || 0);
  const f = (_scanResult.leftovers?.length || 0) + _prodSafe().length;
  const what = [n && _t(n === 1 ? '1 Datei' : '{n} Dateien', { n }), f && _t(f === 1 ? '1 Ordner' : '{n} Ordner', { n: f })].filter(Boolean).join(' + ');
  if (!confirm(_t('{what} aus dem Checkout-Verzeichnis löschen?', { what }) + '\n\n' + _t('Gelöscht wird nur, was inhaltlich gleich schon in PLM liegt.'))) return;
  if (btn) btn.disabled = true;
  const r = await api('/api/checkout/cleanup', 'POST', {});
  const nDel = r.deleted.length + (r.slicer?.length || 0), nDir = (r.folders?.length || 0) + (r.production?.length || 0);
  const done = [nDel && _t(nDel === 1 ? '1 Datei' : '{n} Dateien', { n: nDel }),
    nDir && _t(nDir === 1 ? '1 Ordner' : '{n} Ordner', { n: nDir })].filter(Boolean).join(' + ');
  if (r.failed?.length) toast(_t('Nicht gelöscht (noch geöffnet?): {list}', { list: r.failed.join(', ') }), 'err');
  else toast(done ? _t('Aufgeräumt: {what}', { what: done }) : _t('Nichts aufzuräumen'), 'ok');
  showCheckoutList();
}

// Slicer-Ordner ganz leeren: auch G-Code und im Slicer gespeicherte Projekte,
// die PLM nicht hat — darum mit Liste und ausdrücklicher Rückfrage
async function emptySlicerDir(btn) {
  const files = [...(_scanResult.slicer?.in_plm || []), ...(_scanResult.slicer?.other || [])].map(f => f.name);
  if (!files.length) return;
  if (!confirm(_t('Alle {n} Dateien im Slicer-Ordner löschen?', { n: files.length }) + '\n\n' + files.join('\n') + '\n\n'
    + _t('Auch G-Code und im Slicer gespeicherte Projekte, die nicht in PLM liegen — die kommen in den Papierkorb.'))) return;
  if (btn) btn.disabled = true;
  let r;
  try { r = await api('/api/checkout/cleanup', 'POST', { slicer_all: true }); }
  catch { if (btn) btn.disabled = false; return; }
  if (r.failed?.length) toast(_t('Nicht gelöscht (noch geöffnet?): {list}', { list: r.failed.join(', ') }), 'err');
  else toast(_t('Slicer-Ordner geleert: {what}', { what: _t(r.slicer.length === 1 ? '1 Datei' : '{n} Dateien', { n: r.slicer.length }) }), 'ok');
  showCheckoutList();
}

// Produktionsordner ganz leeren: auch die mit eigenen Dateien (im Slicer
// gespeicherte Projekte, G-Code) — mit Liste und ausdrücklicher Rückfrage
async function emptyProductionDirs(btn) {
  const own = _prodOwn();
  if (!own.length) return;
  const list = own.map(p => `Produktion/${p.name}: ${p.own.join(', ')}`);
  if (!confirm(_t('Alle {n} Produktionsordner löschen?', { n: (_scanResult.production || []).length }) + '\n\n'
    + _t('Darin auch Dateien, die nicht in PLM liegen:') + '\n' + list.join('\n') + '\n\n'
    + _t('Was nicht in PLM liegt, kommt in den Papierkorb.'))) return;
  if (btn) btn.disabled = true;
  let r;
  try { r = await api('/api/checkout/cleanup', 'POST', { production_all: true }); }
  catch { if (btn) btn.disabled = false; return; }
  if (r.failed?.length) toast(_t('Nicht gelöscht (noch geöffnet?): {list}', { list: r.failed.join(', ') }), 'err');
  else toast(_t('Produktionsordner gelöscht: {n}', { n: r.production.length }), 'ok');
  showCheckoutList();
}

// Vermerk eines anderen PCs entfernen (der Ordner dort bleibt, wie er ist)
async function _coForget(i, btn) {
  const c = state.checkoutsElsewhere[i];
  if (!c || !confirm(_t('Vermerk „{number} auf {host}“ entfernen?', { number: c.item_number, host: c.host }) + '\n\n'
    + _t('Nur sinnvoll, wenn es den Checkout dort nicht mehr gibt (PC ausgemustert, Ordner gelöscht). Die Dateien auf dem anderen PC bleiben unberührt.'))) return;
  btn.disabled = true;
  try { await api('/api/checkout/forget', 'POST', { host: c.host, folder: c.folder }); }
  catch { btn.disabled = false; return; }
  showCheckoutList();
  if (state.item) renderItemDetail(state.item, state.activeRevId);
}

// Was sich aufräumen lässt: Dateien und Ordner, die PLM schon hat (🧹), und
// eigene Dateien im Slicer-Ordner, die nur auf Wunsch gelöscht werden
function _cleanupBoxHtml() {
  const s = _scanResult, inPlm = s.in_plm || [], left = s.leftovers || [];
  const slPlm = s.slicer?.in_plm || [], slOther = s.slicer?.other || [];
  const prSafe = _prodSafe(), prOwn = _prodOwn();
  if (!inPlm.length && !left.length && !slPlm.length && !slOther.length && !prSafe.length && !prOwn.length) return '';
  const names = list => `<div class="c-t3 mt-6 fs-md lh-relaxed">${list.join(' · ')}</div>`;
  const safe = inPlm.length || left.length || slPlm.length || prSafe.length;
  return `<div class="flex col gap-10 box">
    ${safe ? `<div>
      <div class="flex wrap items-c gap-8">
        <span class="fs-md c-t2 grow" style="min-width:200px">
          ${inPlm.length ? _t(inPlm.length === 1 ? '<strong>1 Datei</strong> im Checkout-Verzeichnis ist schon in PLM (als Item angelegt oder angehängt).' : '<strong>{n} Dateien</strong> im Checkout-Verzeichnis sind schon in PLM (als Item angelegt oder angehängt).', { n: inPlm.length }) : ''}
          ${left.length ? _t(left.length === 1 ? '<strong>1 Ordner</strong> eines früheren Check-ins ist liegen geblieben (alles darin ist in PLM).' : '<strong>{n} Ordner</strong> früherer Check-ins sind liegen geblieben (alles darin ist in PLM).', { n: left.length }) : ''}
          ${slPlm.length ? _t(slPlm.length === 1 ? '<strong>1 Arbeitskopie</strong> im Slicer-Ordner ist unverändert in PLM.' : '<strong>{n} Arbeitskopien</strong> im Slicer-Ordner sind unverändert in PLM.', { n: slPlm.length }) : ''}
          ${prSafe.length ? _t(prSafe.length === 1 ? '<strong>1 Produktionsordner</strong> enthält nur unveränderte Druckdateien (lassen sich neu ausgeben).' : '<strong>{n} Produktionsordner</strong> enthalten nur unveränderte Druckdateien (lassen sich neu ausgeben).', { n: prSafe.length }) : ''}
        </span>
        <button class="btn btn-ghost btn-sm" onclick="cleanupCheckoutDir(this)">${_t('🧹 Aufräumen')}</button>
      </div>
      ${names([...inPlm.map(f => esc(f.name)), ...left.map(l => '📁 ' + esc(l.name)), ...slPlm.map(f => 'Slicer/' + esc(f.name)), ...prSafe.map(p => '📂 Produktion/' + esc(p.name))])}
    </div>` : ''}
    ${slOther.length ? `<div${safe ? ' style="border-top:1px solid var(--line);padding-top:10px"' : ''}>
      <div class="flex wrap items-c gap-8">
        <span class="fs-md c-t2 grow" style="min-width:200px">${_t(slOther.length === 1
          ? '<strong>1 Datei</strong> im Slicer-Ordner ist nicht in PLM (G-Code oder im Slicer gespeichertes Projekt).'
          : '<strong>{n} Dateien</strong> im Slicer-Ordner sind nicht in PLM (G-Code oder im Slicer gespeicherte Projekte).', { n: slOther.length })}</span>
        <button class="btn btn-ghost btn-sm" onclick="emptySlicerDir(this)" title="${_t('Alle Dateien im Slicer-Ordner löschen, mit Rückfrage')}">${_t('Slicer-Ordner leeren…')}</button>
      </div>
      ${names(slOther.map(f => 'Slicer/' + esc(f.name)))}
    </div>` : ''}
    ${prOwn.length ? `<div${safe || slOther.length ? ' style="border-top:1px solid var(--line);padding-top:10px"' : ''}>
      <div class="flex wrap items-c gap-8">
        <span class="fs-md c-t2 grow" style="min-width:200px">${_t(prOwn.length === 1
          ? '<strong>1 Produktionsordner</strong> enthält eigene Dateien (im Slicer gespeichertes Projekt, G-Code).'
          : '<strong>{n} Produktionsordner</strong> enthalten eigene Dateien (im Slicer gespeicherte Projekte, G-Code).', { n: prOwn.length })}</span>
        <button class="btn btn-ghost btn-sm" onclick="emptyProductionDirs(this)" title="${_t('Alle Produktionsordner löschen, mit Rückfrage')}">${_t('Produktionsordner leeren…')}</button>
      </div>
      ${names(prOwn.map(p => '📂 Produktion/' + esc(p.name) + ' <span class="c-t4">(' + p.own.map(esc).join(', ') + ')</span>'))}
    </div>` : ''}
  </div>`;
}

async function showCheckoutList() {
  await loadCheckouts();
  const list = _checkoutRoots();
  const elsewhere = state.checkoutsElsewhere || [];
  _coFolders = list.map(c => c.folder);
  const totalFiles = state.checkouts.reduce((s, c) => s + (c.files?.length || 0), 0);   // auch die der Teile-Ordner
  const newCount = _scanNewCount();

  _showDynModal(`<div class="modal modal-lg">
    <div class="modal-head">
      <div class="modal-title">Checkouts${list.length ? ` <span class="fs-md fw-normal c-teal">${_t('{n} aktiv · {files} Dateien', { n: list.length, files: totalFiles })}</span>` : ''}${newCount ? ` <span class="fs-md fw-normal c-amber">${_t('+{n} neu erkannt', { n: newCount })}</span>` : ''}</div>
      <button class="btn btn-icon btn-ghost" onclick="_hideDynModal()">✕</button>
    </div>
    <div class="modal-body flex col scroll-y gap-12" style="padding:12px 16px;max-height:70vh">

      ${newCount ? `<div>
        <div class="caps c-amber mb-6">${_t('Neue Dateien erkannt')}</div>
        <div class="flex col gap-6">
          ${_scanResult.item_files.map((g, gi) => `
            <div class="r-sm" style="background:var(--amber-soft);border:1px solid var(--amber-line);padding:10px 12px">
              <div class="fs-md fw-medium mb-4">
                In <span class="code c-t2">${esc(g.item_number)}</span> – ${esc(g.item_name)}
              </div>
              <div class="fs-md c-t3 mb-6">${g.new_files.map(f=>`${esc(f.name)} <span class="c-t4">[${f.ds_type}]</span>`).join(' · ')}</div>
              <div class="flex wrap gap-6">
                <button class="btn btn-sm c-amber" style="background:var(--amber-soft);border:1px solid var(--amber-line)"
                  onclick="importCheckoutFiles(_scanResult.item_files[${gi}])">${_t('⬇ Zum Item hinzufügen')}</button>
                <button class="btn btn-sm btn-ghost" title="${_t('Nicht benötigt: die Dateien aus dem Checkout-Ordner löschen')}"
                  onclick="discardCheckoutFiles(_scanResult.item_files[${gi}].folder, _scanResult.item_files[${gi}].new_files.map(f => f.name))">${_t('🗑 Löschen')}</button>
              </div>
            </div>`).join('')}
          ${_scanResult.root_files.map((f, fi) => `
            <div class="r-sm" style="background:var(--amber-soft);border:1px solid var(--amber-line);padding:10px 12px">
              <div class="fs-md fw-medium mb-4">
                ${_t('Neue Datei auf oberster Ebene:')} <span class="c-t2">${esc(f.name)}</span>
                <span class="fs-md c-t4 ml-6">[${f.ds_type}]</span>
              </div>
              <div class="flex wrap gap-6">
                <button class="btn btn-sm c-amber" style="background:var(--amber-soft);border:1px solid var(--amber-line)"
                  onclick="importNewItem(_scanResult.root_files[${fi}])">${_t('+ Als neues Item anlegen (mit Datei)')}</button>
                <button class="btn btn-sm btn-ghost"
                  onclick="attachCheckoutFileToItem(_scanResult.root_files[${fi}])">${_t('+ An Item anhängen')}</button>
                <button class="btn btn-sm btn-ghost" title="${_t('Nicht benötigt: die Datei aus dem Checkout-Verzeichnis löschen')}"
                  onclick="discardCheckoutFiles(null, [_scanResult.root_files[${fi}].name])">${_t('🗑 Löschen')}</button>
              </div>
            </div>`).join('')}
        </div>
      </div>` : ''}

      ${_cleanupBoxHtml()}

      ${list.length ? `<div>
        <div class="caps mb-6">${_t('Aktive Checkouts')}</div>
        <div class="flex col gap-6">
          ${list.map((c, i) => {
            const dt = parseDbDate(c.checked_out).toLocaleDateString(LOCALE,{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
            return `<div class="box">
              <div class="flex items-c gap-8 mb-6">
                ${_itemChip(c.item_type,18)}
                <span class="fs-md code c-t2">${esc(c.item_number)}</span>
                <span class="ellipsis fs-md fw-medium grow">${esc(c.item_name)}</span>
                <span class="fs-md c-t4 shrink-0">${dt}</span>
              </div>
              <div class="fs-md break-all select-all c-t3 mb-6">${esc(c.folder)}</div>
              <div class="fs-md c-t4 mb-6">${_t('{n} Dateien', { n: c.files?.length||0 })}${c.files?.some(f=>f.readonly)?' · <span class="c-amber">' + _t('🔒 schreibgeschützte') + '</span>':''}</div>
              ${_coPartsHtml(c)}
              <div class="flex gap-6">
                <button class="btn btn-ghost btn-sm" onclick="_coOpen(${i})">${_t('📂 Öffnen')}</button>
                <button class="btn btn-red btn-sm" onclick="_coIn(${i},this)">${_t('⬆ Einchecken')}</button>
              </div>
            </div>`;
          }).join('')}
        </div>
      </div>` : (!newCount && !elsewhere.length ? `<div class="fs-md ta-c c-t3" style="padding:16px 0">${_t('Keine aktiven Checkouts')}</div>` : '')}

      ${elsewhere.length ? `<div>
        <div class="caps mb-6">${_t('Auf anderen PCs ausgecheckt')}</div>
        <div class="flex col gap-6">
          ${elsewhere.map((c, i) => `<div class="box">
              <div class="flex wrap items-c gap-8">
                ${_itemChip(c.item_type,18)}
                <span class="fs-md code c-t2">${esc(c.item_number)}</span>
                <span class="ellipsis fs-md fw-medium grow" style="min-width:120px">${esc(c.item_name)}</span>
                <span class="fs-md c-amber shrink-0">auf ${esc(c.host)}</span>
                <span class="fs-md c-t4 shrink-0">${fmtDate(c.checked_out)}</span>
                <button class="btn btn-ghost btn-sm" title="${_t('Nur den Vermerk entfernen — z.B. wenn es den PC nicht mehr gibt')}" onclick="_coForget(${i},this)">${_t('Vermerk entfernen')}</button>
              </div>
            </div>`).join('')}
        </div>
        <div class="fs-sm c-t4 mt-6">${_t('Eingecheckt wird an dem PC, auf dem ausgecheckt wurde.')}</div>
      </div>` : ''}

    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Schliessen')}</button>
      ${list.length ? `<button class="btn btn-red" onclick="doCheckinAll()">${_t('⬆ Alle einchecken ({n})', { n: list.length })}</button>` : ''}
    </div>
  </div>`);
}

// Neu erkannte Dateien, die nicht gebraucht werden, löschen — mit Rückfrage.
// folder null = oberste Ebene des Checkout-Verzeichnisses
async function discardCheckoutFiles(folder, names) {
  if (!names.length) return;
  if (!confirm(_t(names.length === 1 ? 'Datei löschen?' : '{n} Dateien löschen?', { n: names.length }) + '\n\n' + names.join('\n') + '\n\n'
    + _t('Sie sind nicht in PLM und kommen in den Papierkorb.'))) return;
  let r;
  try { r = await api('/api/checkout/discard', 'POST', { folder, files: names }); }
  catch (e) { toast(_t('Löschen fehlgeschlagen:') + ' ' + (e.message || ''), 'err'); return; }
  if (r.failed?.length) toast(_t('Nicht gelöscht (noch geöffnet?): {list}', { list: r.failed.join(', ') }), 'err');
  else toast(_t(r.deleted.length === 1 ? '1 Datei in den Papierkorb gelegt' : '{n} Dateien in den Papierkorb gelegt', { n: r.deleted.length }), 'ok');
  showCheckoutList();
}

async function importCheckoutFiles(g) {
  const files = g.new_files;
  if (!confirm(_t('{n} Datei(en) zu "{item}" hinzufügen?', { n: files.length, item: `${g.item_number} – ${g.item_name}` }))) return;
  try {
    const r = await api('/api/checkout/import', 'POST', { mode: 'item', item_id: g.item_id, folder: g.folder, files });
    await loadCheckouts();
    _showDynModal(null);
    toast(_t('{n} Datei(en) zu rev{rev} hinzugefügt', { n: r.count, rev: r.rev }), 'ok');
    await _refreshOpenViews(g.item_id, state.activeRevId);
    showCheckoutList();
  } catch (e) { toast(_t('Import fehlgeschlagen:') + ' ' + (e.message||''), 'err'); }
}

let _importProjects = [];
// Letzte Wahl merken: neu angelegtes Item direkt öffnen oder in der Checkout-Liste bleiben
function _impOpenPref() { try { return localStorage.getItem('plm.importOpen') !== '0'; } catch { return true; } }
async function importNewItem(f) {
  window._importFile = f;
  _importProjects = await api('/api/projects').catch(() => []);
  const extMap = { par:'prt', psm:'prt', asm:'asm', dft:'doc', pdf:'doc' };
  const ext = f.name.split('.').pop().toLowerCase();
  const suggestedType = extMap[ext] || 'prt';
  const suggestedName = f.name.replace(/\.[^.]+$/, '');

  _showDynModal(`<div class="modal modal-sm">
    <div class="modal-head">
      <div class="modal-title">${_t('Neues Item anlegen')}</div>
      <button class="btn btn-icon btn-ghost" onclick="showCheckoutList()">✕</button>
    </div>
    <div class="modal-body flex col gap-12" style="padding:16px">
      <div class="fs-md c-t3">${_t('Datei:')} <span class="c-t2">${esc(f.name)}</span></div>
      <div>
        <label class="fs-md c-t3 block mb-4">${_t('Projekt')}</label>
        <select id="imp-project" class="input w-full">
          ${_importProjects.map(p => `<option value="${p.id}">${esc(p.number)} – ${esc(p.name)}</option>`).join('')}
        </select>
      </div>
      <div>
        <label class="fs-md c-t3 block mb-4">${_t('Typ')}</label>
        <select id="imp-type" class="input w-full">
          <option value="prt"${suggestedType==='prt'?' selected':''}>${_t('🔩 Part (prt)')}</option>
          <option value="asm"${suggestedType==='asm'?' selected':''}>${_t('📦 Baugruppe (asm)')}</option>
          <option value="doc"${suggestedType==='doc'?' selected':''}>${_t('📄 Dokument (doc)')}</option>
        </select>
      </div>
      <div>
        <label class="fs-md c-t3 block mb-4">Name</label>
        <input id="imp-name" class="input w-full" value="${esc(suggestedName)}" placeholder="Name">
      </div>
      <label class="fs-md bd-t flex items-c pointer gap-8" style="padding:6px 0">
        <input type="checkbox" id="imp-open" ${_impOpenPref() ? 'checked' : ''} class="check">
        <span class="c-t2">${_t('Nach dem Anlegen im PLM öffnen')}</span>
      </label>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="showCheckoutList()">${_t('Zurück')}</button>
      <button class="btn btn-primary" onclick="_doImportNewItem()">${_t('Item anlegen')}</button>
    </div>
  </div>`);
}

async function _doImportNewItem() {
  const f = window._importFile;
  if (!f) { toast(_t('Datei nicht mehr verfügbar'), 'err'); return; }
  const project_id = document.getElementById('imp-project')?.value;
  const item_type  = document.getElementById('imp-type')?.value;
  const name       = document.getElementById('imp-name')?.value?.trim();
  if (!project_id || !item_type || !name) { toast(_t('Alle Felder ausfüllen'), 'err'); return; }
  const openAfter = !!document.getElementById('imp-open')?.checked;
  try { localStorage.setItem('plm.importOpen', openAfter ? '1' : '0'); } catch {}
  try {
    const r = await api('/api/checkout/import', 'POST', {
      mode: 'new',
      new_item: { project_id, item_type, name, file_path: f.path, file_name: f.name, ds_type: f.ds_type }
    });
    await loadCheckouts();
    toast(_t('Item {number} angelegt', { number: r.item_number }), 'ok');
    if (openAfter && r.item_id) {
      _hideDynModal();
      await openProjectAndItem(r.project_id || project_id, r.item_id);
    } else {
      showCheckoutList();
      await refreshOpenProject(project_id);
    }
  } catch (e) { toast(_t('Fehler:') + ' ' + (e.message||''), 'err'); }
}

async function attachCheckoutFileToItem(f) {
  window._atfFile = f;
  _showDynModal(`<div class="modal modal-md">
    <div class="modal-head">
      <div class="modal-title">${_t('An Item anhängen')}</div>
      <button class="btn btn-icon btn-ghost" onclick="showCheckoutList()">✕</button>
    </div>
    <div class="modal-body flex col gap-12">
      <div class="fs-md c-t3">
        ${_t('Datei:')} <span class="c-t2">${esc(f.name)}</span>
      </div>
      <div class="fg"><label class="fl">${_t('Item suchen *')}</label>
        <div class="rel">
          <input class="fi" id="atf-search" placeholder="${_t('Item-Nummer oder Name…')}"
            oninput="_atfSearch(this.value)" autocomplete="off">
          <div id="atf-results" class="pick-results" style="display:none"></div>
        </div>
      </div>
      <div id="atf-selected" class="fs-md bg-3 r-md items-c gap-8" style="display:none;border:1px solid var(--blue);padding:7px 12px">
        <span id="atf-badge" class="c-blue"></span>
        <span id="atf-name" class="grow"></span>
        <button class="btn btn-icon btn-ghost btn-sm" onclick="document.getElementById('atf-selected').style.display='none';document.getElementById('atf-item-id').value=''">✕</button>
      </div>
      <input type="hidden" id="atf-item-id">
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="showCheckoutList()">${_t('Zurück')}</button>
      <button class="btn btn-primary" onclick="_doAttachCheckoutFile()">${_t('Anhängen')}</button>
    </div>
  </div>`);
}

function _atfSearch(q) {
  itemSearch(q, 'atf-results', i => _atfSelect(i.id, i.item_number, i.name));
}

function _atfSelect(id, number, name) {
  document.getElementById('atf-item-id').value = id;
  document.getElementById('atf-badge').textContent = number;
  document.getElementById('atf-name').textContent = name;
  document.getElementById('atf-selected').style.display = 'flex';
  document.getElementById('atf-results').style.display = 'none';
  document.getElementById('atf-search').value = '';
}

async function _doAttachCheckoutFile() {
  const f = window._atfFile;
  if (!f) { toast(_t('Datei nicht mehr verfügbar'), 'err'); return; }
  const itemId = document.getElementById('atf-item-id')?.value;
  if (!itemId) { toast(_t('Item auswählen'), 'err'); return; }
  const lastSep = Math.max(f.path?.lastIndexOf('/') ?? -1, f.path?.lastIndexOf('\\') ?? -1);
  const folder = (f.path && lastSep >= 0) ? f.path.substring(0, lastSep) : '.';
  try {
    const r = await api('/api/checkout/import', 'POST', {
      mode: 'item',
      item_id: parseInt(itemId),
      folder,
      files: [{ name: f.name, ds_type: f.ds_type }]
    });
    if (!r.count) {
      toast(_t('Datei nicht gefunden – Pfad prüfen'), 'err');
      return;
    }
    toast(_t('{name} angehängt (rev{rev})', { name: esc(f.name), rev: r.rev }), 'ok');
    await loadCheckouts();
    showCheckoutList();
    await _refreshOpenViews(parseInt(itemId), state.activeRevId);
  } catch {
    toast(_t('Fehler beim Anhängen'), 'err');
  }
}
