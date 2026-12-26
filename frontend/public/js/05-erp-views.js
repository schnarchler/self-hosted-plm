// 05-erp-views.js — Gewinnübersicht, Kunden, Aufträge (Ansicht), Suche
// Teil der aufgeteilten app.js; klassische Scripts mit gemeinsamem globalem Scope,
// Ladereihenfolge siehe index.html.
// ── PROFIT OVERVIEW ───────────────────────────────────────────
let _profitData = [];
let _profitState = { sort: 'number', dir: 1, text: '', margin: '' };

function _exportProfitCsv() {
  const { sort, dir, text, margin, type, project, sold } = _profitState;
  const q = text.toLowerCase();
  let rows = _profitData.filter(i => {
    if (q && !i.item_number.toLowerCase().includes(q) && !i.name.toLowerCase().includes(q)
           && !i.project_number.toLowerCase().includes(q) && !(i.project_name||'').toLowerCase().includes(q)) return false;
    if (type    && i.item_type !== type) return false;
    if (project && i.project_number !== project) return false;
    if (sold    && !(i.order_qty > 0)) return false;
    if (margin === 'pos'     && !(i.margin != null && i.margin >= 0)) return false;
    if (margin === 'neg'     && !(i.margin != null && i.margin < 0))  return false;
    if (margin === 'missing' && i.margin != null) return false;
    return true;
  });
  const sortVal = i => ({
    project: i.project_number, number: i.item_number, name: i.name,
    cost: i.avg_calc_cost ?? -Infinity,
    price: i.default_price ?? -Infinity, margin_pct: i.margin_pct ?? -Infinity,
  })[sort] ?? '';
  rows.sort((a, b) => { const av = sortVal(a), bv = sortVal(b); return dir * (typeof av === 'string' ? av.localeCompare(bv) : av - bv); });

  const csvNum = v => v == null ? '' : String(v).replace('.', ',');
  const csvStr = s => '"' + String(s||'').replace(/"/g, '""') + '"';
  const lines = [
    [_t('Projekt'),_t('Nummer'),_t('Typ'),'Name',_t('Klassifizierung'),_t('Gewicht (g)'),_t('Ø Herst.-kosten (CHF)'),_t('Ø VP (CHF)'),_t('Marge (%)'),_t('Stk. verkauft'),_t('Umsatz (CHF)'),_t('Theor. Marge (CHF)'),
     _t('Entwicklung (h)'),_t('Entwicklung (CHF)'),_t('Absatz (Stk.)'),_t('Entwicklung/Stk. (CHF)'),_t('Kosten/Stk. (CHF)'),_t('Geht auf ab (Stk.)')].join(';'),
    ...rows.map(i => [
      csvStr(i.project_number), csvStr(i.item_number),
      csvStr(i.item_type === 'asm' ? _t('Baugruppe') : 'Part'),
      csvStr(i.name), csvStr(i.classification||''),
      csvNum(i.weight_g != null ? i.weight_g : null),
      csvNum(i.avg_calc_cost != null ? i.avg_calc_cost.toFixed(2) : null),
      csvNum(i.avg_unit_price != null ? i.avg_unit_price.toFixed(2) : null),
      csvNum(i.margin_pct != null ? i.margin_pct.toFixed(1) : null),
      csvNum(i.order_qty || 0),
      csvNum(i.order_revenue != null ? i.order_revenue.toFixed(2) : null),
      csvNum(i.theor_gain != null ? i.theor_gain.toFixed(2) : null),
      csvNum(i.dev_hours ? i.dev_hours.toFixed(2) : null),
      csvNum(i.dev_cost != null ? i.dev_cost.toFixed(2) : null),
      csvNum(i.sales_qty || null),
      csvNum(i.dev_per_unit != null ? i.dev_per_unit.toFixed(2) : null),
      csvNum(i.full_unit_cost != null ? i.full_unit_cost.toFixed(2) : null),
      i.break_even_qty === -1 ? csvStr(_t('nie')) : csvNum(i.break_even_qty),
    ].join(';'))
  ];
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `Kalkulation_${new Date().toISOString().slice(0,10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

// ── KONSTRUKTIONSPLANUNG ──────────────────────────────────────
// Was an Konstruktion noch ansteht (Rest = Soll − Ist der offenen Konstruktions-
// positionen) und bis wann das bei den Stunden pro Woche reicht: zuerst die
// Aufträge nach Liefertermin, danach die offenen Angebote.
let _dpData = null, _dpEstimate = '';
const _DP_DEFAULT_HPW = 20;
const _dpIso = d => d.toLocaleDateString('sv-SE');
const _dpWorkday = d => d.getDay() !== 0 && d.getDay() !== 6;
// Datum, an dem nach `hours` Stunden ab heute alles erledigt ist (Mo–Fr,
// Wochenstunden gleichmässig auf 5 Tage verteilt, heute zählt als erster Tag)
function _dpFinish(hours, hpw, from = new Date()) {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  while (!_dpWorkday(d)) d.setDate(d.getDate() + 1);
  let days = Math.max(1, Math.ceil(hours / (hpw / 5) - 1e-9));
  while (--days > 0) { d.setDate(d.getDate() + 1); while (!_dpWorkday(d)) d.setDate(d.getDate() + 1); }
  return _dpIso(d);
}
// Erster freier Arbeitstag nach `hours` Stunden (ohne Stunden: heute bzw. Montag)
function _dpFreeFrom(hours, hpw, from = new Date()) {
  const d = hours > 0 ? new Date(_dpFinish(hours, hpw, from) + 'T00:00') : new Date(from.getFullYear(), from.getMonth(), from.getDate());
  if (hours > 0) d.setDate(d.getDate() + 1);
  while (!_dpWorkday(d)) d.setDate(d.getDate() + 1);
  return _dpIso(d);
}
function _dpSchedule(items, hpw, today = _todayIso()) {
  const expiredQ = i => i.status === 'QUOTE' && i.valid_until && i.valid_until < today;
  let cum = 0;
  const plan = list => list.map(i => { cum += i.remaining; return { ...i, finish: i.remaining > 0 ? _dpFinish(cum, hpw) : null }; });
  const orders = plan(items.filter(i => i.status !== 'QUOTE'));
  const ordersH = cum;
  const quotes = plan(items.filter(i => i.status === 'QUOTE' && !expiredQ(i)));
  return { orders, quotes, expired: items.filter(expiredQ), ordersH, quotesH: cum - ordersH };
}

async function renderDesignPlan() {
  setLeftHeader(_t('Aufträge'), `<button class="btn btn-ghost btn-sm" onclick="renderDesignPlan()" title="${_t('Neu laden')}">↺</button>`);
  setLeftTabs('orders', 'designplan');
  _dpData = await api('/api/design-plan');
  _dpRender();
}
async function _dpSetHpw(v) {
  const hpw = parseFloat(v);
  if (!(hpw > 0)) return toast(_t('Stunden pro Woche eingeben'), 'err');
  state.settings = await api('/api/settings', 'PUT', { design_hours_per_week: hpw });
  _dpData.hours_per_week = hpw;
  _dpRender();
}
function _dpEstimateHtml(s, hpw) {
  const h = parseFloat(_dpEstimate);
  if (!(h > 0)) return `<span style="color:var(--t4)">${_t('Stunden eingeben')}</span>`;
  return `${_t('fertig ca.')} <strong style="color:var(--t1)">${fmtD(_dpFinish(s.ordersH + h, hpw))}</strong> ${_t('nach den laufenden Aufträgen')}${
    s.quotesH > 0 ? ` · <strong style="color:var(--t2)">${fmtD(_dpFinish(s.ordersH + s.quotesH + h, hpw))}</strong> ${_t('wenn auch alle offenen Angebote kommen')}` : ''}`;
}
function _dpEstimateInput(v) {
  _dpEstimate = v;
  const hpw = _dpData.hours_per_week || _DP_DEFAULT_HPW;
  document.getElementById('dp-est-out').innerHTML = _dpEstimateHtml(_dpSchedule(_dpData.items, hpw), hpw);
}
function _dpTable(rows, isQuote) {
  const num = 'font-family:var(--mono);font-size:13px;text-align:right;white-space:nowrap';
  return `<div class="tbl-wrap" style="margin-bottom:14px"><table>
    <thead><tr><th>${isQuote ? _t('Angebot') : _t('Auftrag')}</th><th>${_t('Konstruktion')}</th>
      <th style="text-align:right">${_t('Soll')}</th><th style="text-align:right">${_t('Ist')}</th><th style="text-align:right">${_t('Rest')}</th>
      <th>${isQuote ? _t('Gültig bis') : _t('Liefertermin')}</th><th>${_t('Fertig ca.')}</th></tr></thead>
    <tbody>${rows.map(i => {
      const over = i.design_link && i.actual > i.planned + 0.001;
      const late = !isQuote && i.finish && i.delivery_date && i.finish > i.delivery_date;
      const l = i.design_link;
      return `<tr style="cursor:pointer" onclick="openOrderDetail(${i.order_id})">
        <td><span style="font-family:var(--mono);font-size:13px;color:var(--blue)">${esc(i.order_number)}</span> ${esc(i.order_title || '')}
          <div style="font-size:12px;color:var(--t3)">${[i.customer_name && esc(i.customer_name), i.project_number && '📁 ' + esc(i.project_number + ' ' + i.project_name)].filter(Boolean).join(' · ') || '—'}</div></td>
        <td style="font-size:13px">📐 ${esc(i.description)}${i.billable ? '' : ` <span class="chip" style="color:var(--t3)">${_t('nur intern')}</span>`}
          <div style="font-size:12px;color:var(--t4)">${l ? `⏱ ${l.type === 'project' ? '📁 ' : ''}${esc(l.number)} ${esc(l.name)}` : _t('ohne Verknüpfung — Ist unbekannt')}</div></td>
        <td style="${num};color:var(--t3)">${_fmtDur(i.planned)}</td>
        <td style="${num};color:${over ? 'var(--amber)' : 'var(--t3)'}">${l ? _fmtDur(i.actual) : '—'}</td>
        <td style="${num};font-weight:600">${i.remaining > 0 ? _fmtDur(i.remaining) : `<span style="color:var(--amber);font-weight:400" title="${_t('Ist hat das Soll erreicht, die Position ist aber noch nicht abgehakt')}">${_t('über Soll')}</span>`}</td>
        <td style="font-family:var(--mono);font-size:13px;color:var(--t3)">${fmtD(isQuote ? i.valid_until : i.delivery_date) || '—'}</td>
        <td style="font-family:var(--mono);font-size:13px;white-space:nowrap;color:${late ? 'var(--red)' : 'var(--t2)'}"${late ? ` title="${_t('Nach dem Liefertermin')}"` : ''}>${i.finish ? (late ? '⚠ ' : '') + fmtD(i.finish) : '—'}</td>
      </tr>`; }).join('')}</tbody></table></div>`;
}
function _dpRender() {
  const hpw = _dpData.hours_per_week || _DP_DEFAULT_HPW;
  const s = _dpSchedule(_dpData.items, hpw);
  const late = s.orders.filter(i => i.finish && i.delivery_date && i.finish > i.delivery_date).length;
  const kpi = (label, val, sub, color = 'var(--t1)') =>
    `<div style="background:var(--bg2);border:1px solid var(--line2);border-radius:var(--r);padding:10px 16px;min-width:150px;flex:1">
      <div style="font-size:11px;color:var(--t3);text-transform:uppercase;letter-spacing:.05em;margin-bottom:4px">${label}</div>
      <div style="font-size:20px;font-weight:600;color:${color}">${val}</div>
      ${sub ? `<div style="font-size:12px;color:var(--t4);margin-top:3px">${sub}</div>` : ''}</div>`;
  const weeks = h => _t('{n} Wochen', { n: fmtN(h / hpw, 1) });
  setLeftBody(`<div style="padding:4px 0;max-width:1200px">
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:14px;font-size:13px;color:var(--t2)">
      ${_t('Zeit für Konstruktion pro Woche:')}
      <input class="fi" type="number" min="1" max="80" step="1" style="width:80px" value="${hpw}" ${isAdmin() ? '' : 'disabled'}
        onchange="_dpSetHpw(this.value)" aria-label="${_t('Stunden pro Woche')}"> h
      <span style="color:var(--t4)">${_dpData.hours_per_week ? '' : _t('(Vorschlag — anpassen, dann wird gerechnet)')}</span>
    </div>
    <div style="display:flex;gap:10px;margin-bottom:16px;flex-wrap:wrap">
      ${kpi(_t('Offen in Aufträgen'), _fmtDur(s.ordersH), `${_t('{n} Positionen', { n: s.orders.length })} · ${weeks(s.ordersH)}`)}
      ${kpi(_t('Ausgelastet bis'), s.ordersH > 0 ? fmtD(_dpFinish(s.ordersH, hpw)) : _t('frei'),
        late ? _t('{n} nach dem Liefertermin', { n: late }) : _t('alle Liefertermine haltbar'), late ? 'var(--red)' : 'var(--green)')}
      ${kpi(_t('In offenen Angeboten'), _fmtDur(s.quotesH), s.quotesH > 0
        ? _t('mit allen Angeboten ausgelastet bis {date}', { date: fmtD(_dpFinish(s.ordersH + s.quotesH, hpw)) }) : _t('abgelaufene nicht gezählt'), 'var(--t2)')}
      ${kpi(_t('Neues frühestens ab'), fmtD(_dpFreeFrom(s.ordersH, hpw)), _t('nach den laufenden Aufträgen'), 'var(--blue)')}
    </div>
    <div style="background:var(--bg2);border:1px solid var(--line2);border-radius:var(--r);padding:12px 16px;margin-bottom:18px;font-size:13px;display:flex;align-items:center;gap:10px;flex-wrap:wrap">
      <strong>${_t('Neue Offerte abschätzen:')}</strong>
      <input class="fi" type="number" min="0" step="0.5" style="width:90px" value="${esc(_dpEstimate)}" placeholder="h"
        oninput="_dpEstimateInput(this.value)" aria-label="${_t('Geschätzte Stunden')}"> h
      <span id="dp-est-out" style="color:var(--t3)">${_dpEstimateHtml(s, hpw)}</span>
    </div>
    ${s.orders.length ? `<div class="sep-label">${_t('Aufträge')} · ${_fmtDur(s.ordersH)} ${_t('offen')}</div>${_dpTable(s.orders, false)}` : ''}
    ${s.quotes.length ? `<div class="sep-label">${_t('Offene Angebote — falls sie kommen')} · ${_fmtDur(s.quotesH)}</div>${_dpTable(s.quotes, true)}` : ''}
    ${s.expired.length ? `<div class="sep-label">${_t('Abgelaufene Angebote — nicht eingeplant')}</div>${_dpTable(s.expired, true)}` : ''}
    ${_dpData.items.length ? '' : `<div class="empty"><div class="empty-icon">📐</div><div class="empty-text">${_t('Keine offenen Konstruktionspositionen. Im Auftrag: 📐 + Konstruktion.')}</div></div>`}
    <div style="font-size:12px;color:var(--t4);line-height:1.6;margin-top:6px">
      ${_t('Rest = Soll minus Ist der offenen Konstruktionspositionen (ohne verknüpftes Bauteil oder Projekt: das ganze Soll). Eingeplant werden zuerst die Aufträge nach Liefertermin, danach die offenen Angebote; Montag bis Freitag, die Wochenstunden gleichmässig verteilt. Abgehakte Positionen zählen nicht mehr.')}
    </div>
  </div>`);
}

async function renderProfitOverview() {
  setLeftHeader(_t('Aufträge'), `<div style="display:flex;gap:6px">
    <button class="btn btn-ghost btn-sm" onclick="_exportProfitCsv()">${_t('↓ CSV')}</button>
    <button class="btn btn-ghost btn-sm" onclick="renderProfitOverview()">↺</button>
  </div>`);
  setLeftTabs('orders', 'profit');
  closeDetail();
  _profitData = await api('/api/profit-overview');
  _profitState = { sort: 'number', dir: 1, text: '', margin: '', type: '', project: '', sold: false };

  const withPrice  = _profitData.filter(i => i.avg_unit_price != null);
  const withBoth   = _profitData.filter(i => i.avg_calc_cost != null && i.avg_unit_price != null);
  const withSales  = _profitData.filter(i => i.order_qty > 0);
  const avgMargPct = withBoth.length ? (withBoth.reduce((s,i) => s + (i.margin_pct||0), 0) / withBoth.length) : null;
  const totalRev   = _profitData.reduce((s,i) => s + (i.order_revenue||0), 0);
  const totalTheor = _profitData.filter(i => i.theor_gain != null).reduce((s,i) => s + i.theor_gain, 0);
  const mc = m => m == null ? 'var(--t3)' : m < 0 ? 'var(--red)' : m < 20 ? 'var(--amber)' : 'var(--green)';

  const projects = [...new Set(_profitData.map(i => i.project_number))].sort();

  const kpi = (label, val, sub, color='var(--t1)') =>
    `<div style="background:var(--bg2);border:1px solid var(--line2);border-radius:var(--r);padding:10px 16px;min-width:130px;flex:1">
      <div style="font-size:11px;color:var(--t3);text-transform:uppercase;letter-spacing:.05em;margin-bottom:4px">${label}</div>
      <div style="font-size:20px;font-weight:600;color:${color}">${val}</div>
      ${sub ? `<div style="font-size:11px;color:var(--t4);margin-top:3px">${sub}</div>` : ''}
    </div>`;

  setLeftBody(`<div style="padding:4px 0">
    <div style="display:flex;gap:10px;margin-bottom:16px;flex-wrap:wrap">
      ${kpi(_t('Teile gesamt'), _profitData.length, _t('{n} mit VP', { n: withPrice.length }))}
      ${kpi(_t('Kalkulierbar'), withBoth.length, _t('Ø Herst.-kosten + Ø VP vorhanden'))}
      ${kpi(_t('Ø Marge'), avgMargPct != null ? avgMargPct.toFixed(0)+'%' : '—', _t('VP vs. Ø Herst.-kosten'), mc(avgMargPct))}
      ${kpi(_t('Verkaufte Teile'), withSales.length, _t('{n} Stk. total', { n: withSales.reduce((s,i)=>s+(i.order_qty||0),0) }))}
      ${kpi(_t('Umsatz (Aufträge)'), totalRev > 0 ? fmtCHF(totalRev) : '—', _t('nicht stornierte Aufträge'))}
      ${kpi(_t('Theor. Marge'), withBoth.filter(i=>i.theor_gain!=null).length ? fmtCHF(totalTheor) : '—', _t('Marge × Stk. verk.'), mc(totalTheor > 0 ? 20 : totalTheor < 0 ? -1 : null))}
    </div>

    <div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap;align-items:center">
      <input class="fi" id="profit-search" placeholder="${_t('Nummer, Name, Projekt …')}"
        oninput="_profitState.text=this.value;_renderProfitRows()"
        style="max-width:240px;font-size:13px">
      <select class="fs" id="profit-project-filter" onchange="_profitState.project=this.value;_renderProfitRows()" style="font-size:13px;width:auto">
        <option value="">${_t('Alle Projekte')}</option>
        ${projects.map(p=>`<option value="${esc(p)}">${esc(p)}</option>`).join('')}
      </select>
      <select class="fs" id="profit-type-filter" onchange="_profitState.type=this.value;_renderProfitRows()" style="font-size:13px;width:auto">
        <option value="">${_t('Alle Typen')}</option>
        <option value="prt">Parts</option>
        <option value="asm">${_t('Baugruppen')}</option>
      </select>
      <select class="fs" id="profit-margin-filter" onchange="_profitState.margin=this.value;_renderProfitRows()" style="font-size:13px;width:auto">
        <option value="">${_t('Alle Marge')}</option>
        <option value="pos">${_t('Positiv (≥ 0)')}</option>
        <option value="neg">${_t('Negativ')}</option>
        <option value="missing">${_t('Unvollständig')}</option>
      </select>
      <label style="display:flex;align-items:center;gap:6px;font-size:13px;cursor:pointer;color:var(--t2)">
        <input type="checkbox" id="profit-sold-filter" onchange="_profitState.sold=this.checked;_renderProfitRows()" style="accent-color:var(--blue)">
        ${_t('Nur verkaufte')}
      </label>
    </div>

    <div class="tbl-wrap" style="overflow:auto;max-height:max(320px, calc(100vh - 330px))"><table style="width:100%;border-collapse:collapse;font-size:13px">
      <thead style="position:sticky;top:0;z-index:2;background:var(--bg1)"><tr style="border-bottom:2px solid var(--line)" id="profit-thead"></tr></thead>
      <tbody id="profit-tbody"></tbody>
      <tfoot id="profit-tfoot"></tfoot>
    </table></div>
    <div style="font-size:12px;color:var(--t4);line-height:1.6;margin-top:8px">
      ${_t('Entwicklung = erfasste Zeit am Teil zum Stundensatz der Person, bei Baugruppen samt allen Teilen der Stückliste. Sie wird auf den Absatz verteilt: den geplanten, sonst die verkauften Stück. Kosten/Stk. = Herstellkosten + Entwicklung pro Stück. „Geht auf ab“ = ab so vielen Stück deckt der Verkaufspreis auch die Entwicklung. Ohne Aufträge rechnen die Herstellkosten aus den Druckeinstellungen (ohne Arbeit) und der Verkaufspreis des Artikels.')}
    </div>
  </div>`);

  _renderProfitRows();
}

function _profitSortBy(col) {
  if (_profitState.sort === col) _profitState.dir *= -1;
  else { _profitState.sort = col; _profitState.dir = 1; }
  _renderProfitRows();
}

function _renderProfitRows() {
  const { sort, dir, text, margin, type, project, sold } = _profitState;
  const q = text.toLowerCase();
  const mc  = m => m == null ? 'var(--t3)' : m < 0 ? 'var(--red)' : m < 20 ? 'var(--amber)' : 'var(--green)';
  const mbg = m => m == null ? '' : m < 0 ? 'background:rgba(255,142,142,.06)' : m < 20 ? 'background:rgba(245,192,97,.06)' : '';

  let rows = _profitData.filter(i => {
    if (q && !i.item_number.toLowerCase().includes(q) && !i.name.toLowerCase().includes(q)
           && !i.project_number.toLowerCase().includes(q) && !(i.project_name||'').toLowerCase().includes(q)
           && !(i.classification||'').toLowerCase().includes(q)) return false;
    if (type    && i.item_type !== type) return false;
    if (project && i.project_number !== project) return false;
    if (sold    && !(i.order_qty > 0)) return false;
    if (margin === 'pos'     && !(i.margin != null && i.margin >= 0)) return false;
    if (margin === 'neg'     && !(i.margin != null && i.margin < 0))  return false;
    if (margin === 'missing' && i.margin != null) return false;
    return true;
  });

  const sortVal = i => ({
    project:       i.project_number,
    number:        i.item_number,
    name:          i.name,
    weight:        i.weight_g ?? -Infinity,
    avg_price:     i.avg_calc_cost ?? -Infinity,
    price:         i.avg_unit_price ?? -Infinity,
    margin_pct:    i.margin_pct ?? -Infinity,
    order_qty:     i.order_qty ?? -Infinity,
    order_revenue: i.order_revenue ?? -Infinity,
    theor_gain:    i.theor_gain ?? -Infinity,
    dev_cost:      i.dev_cost ?? (i.dev_hours ? 0 : -Infinity),
    sales_qty:     i.sales_qty || -Infinity,
    full_unit_cost: i.full_unit_cost ?? -Infinity,
    break_even_qty: i.break_even_qty === -1 ? Infinity : i.break_even_qty ?? -Infinity,
  })[sort] ?? '';

  rows.sort((a, b) => {
    const av = sortVal(a), bv = sortVal(b);
    return dir * (typeof av === 'string' ? av.localeCompare(bv) : av - bv);
  });

  const arrow = col => sort === col ? (dir === 1 ? ' ▲' : ' ▼') : '';
  const th = (label, col, align='left', title='') =>
    `<th style="text-align:${align};padding:6px 8px;color:${sort===col?'var(--t1)':'var(--t3)'};font-weight:600;cursor:pointer;user-select:none;white-space:nowrap"
      onclick="_profitSortBy('${col}')"${title?` title="${title}"`:''}>${label}${arrow(col)}</th>`;

  document.getElementById('profit-thead').innerHTML =
    th(_t('Projekt'),'project') + th(_t('Nummer'),'number') + th(_t('Name / Klassifizierung'),'name') +
    th(_t('Gew.'),'weight','right',_t('Gewicht (g)')) +
    th(_t('Ø Herst.-kosten'),'avg_price','right',_t('Effektiv aus der Produktion, sonst gewichteter Ø der kalkulierten Kosten aus Aufträgen (Material + Druck + Arbeit)')) +
    th(_t('Ø VP'),'price','right',_t('Gewichteter Ø Verkaufspreis aus nicht-stornierten Aufträgen')) +
    th(_t('Marge %'),'margin_pct','right',_t('(VP − Ø Herst.-kosten) / Ø Herst.-kosten')) +
    th(_t('Stk.'),'order_qty','right',_t('Stück verkauft')) +
    th(_t('Umsatz'),'order_revenue','right') +
    th(_t('Theor. Marge'),'theor_gain','right',_t('Marge × Stk. verkauft')) +
    th(_t('Entwicklung'),'dev_cost','right',_t('Erfasste Zeit am Teil (Baugruppe: samt Stückliste) zum Stundensatz der Person')) +
    th(_t('Absatz'),'sales_qty','right',_t('Geplanter Absatz in Stück — leer: die verkauften Stück zählen')) +
    th(_t('Kosten/Stk.'),'full_unit_cost','right',_t('Herstellkosten + Entwicklung pro Stück (Entwicklung ÷ Absatz)')) +
    th(_t('Geht auf ab'),'break_even_qty','right',_t('Ab so vielen Stück deckt der Verkaufspreis auch die Entwicklung'));

  // Summary footer
  const sumRev   = rows.reduce((s,i) => s + (i.order_revenue||0), 0);
  const sumTheor = rows.filter(i=>i.theor_gain!=null).reduce((s,i) => s + i.theor_gain, 0);
  const sumQty   = rows.reduce((s,i) => s + (i.order_qty||0), 0);
  const hasTheor = rows.some(i => i.theor_gain != null);

  document.getElementById('profit-tfoot').innerHTML = rows.length > 1 ? `
    <tr style="border-top:2px solid var(--line);background:var(--bg2);font-size:13px;font-weight:600">
      <td colspan="7" style="padding:6px 8px;color:var(--t3)">${_t('Total ({n} Einträge)', { n: rows.length })}</td>
      <td style="padding:6px 8px;text-align:right;font-family:var(--mono)">${sumQty > 0 ? fmtN(sumQty,0) : '—'}</td>
      <td style="padding:6px 8px;text-align:right;font-family:var(--mono)">${sumRev > 0 ? fmtCHF(sumRev) : '—'}</td>
      <td style="padding:6px 8px;text-align:right;font-family:var(--mono);color:${mc(sumTheor > 0 ? 20 : sumTheor < 0 ? -1 : null)}">${hasTheor ? fmtCHF(sumTheor) : '—'}</td>
      <td colspan="4"></td>
    </tr>` : '';

  document.getElementById('profit-tbody').innerHTML = rows.length ? rows.map(i => {
    const pct     = i.margin_pct;
    const pctBar  = pct != null ? `<div style="height:3px;border-radius:2px;margin-top:3px;width:${Math.min(Math.abs(pct),100)}%;background:${mc(pct)}"></div>` : '';
    const tgColor = i.theor_gain == null ? 'var(--t3)' : i.theor_gain < 0 ? 'var(--red)' : i.theor_gain > 0 ? 'var(--green)' : 'var(--t3)';
    const classChip = i.classification ? `<span style="font-size:10px;padding:1px 5px;border-radius:3px;background:var(--bg3);color:var(--t3);border:1px solid var(--line2);margin-left:4px">${esc(i.classification)}</span>` : '';
    const orderCount = i.order_qty > 0 ? `<span style="font-size:10px;color:var(--t4)" title="${i.order_qty} Stk. aus Aufträgen (gewichteter Ø)"> n=${fmtN(i.order_qty,0)}</span>` : '';
    return `<tr style="border-bottom:1px solid var(--line);cursor:pointer;${mbg(pct)}" onclick="openProjectAndItem(${i.project_db_id},${i.id})" title="${_t('Im PLM öffnen')}">
      <td style="padding:5px 8px;font-family:var(--mono);font-size:13px;color:var(--blue)">${esc(i.project_number)}</td>
      <td style="padding:5px 8px;font-size:13px;white-space:nowrap">${_itemChip(i.item_type,15)} <span style="font-family:var(--mono)">${esc(i.item_number)}</span></td>
      <td style="padding:5px 8px;max-width:200px"><div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(i.name)}${classChip}</div></td>
      <td style="padding:5px 8px;text-align:right;font-family:var(--mono);font-size:13px;color:var(--t3)">${i.weight_g != null ? fmtN(i.weight_g,1) : '—'}</td>
      <td style="padding:5px 8px;text-align:right;font-family:var(--mono);font-size:13px">${i.avg_calc_cost != null ? fmtCHF(i.avg_calc_cost)+(i.cost_source === 'actual'
        ? ` <span style="font-size:10px;color:var(--green)" title="${esc(_t('Effektiv aus {n} Stk. in der Produktion', { n: fmtN(i.actual_qty, 0) }) + (i.plan_calc_cost != null ? ' · ' + _t('Plan') + ' ' + fmtCHF(i.plan_calc_cost) : ''))}">${_t('Ist')}</span>`
        : orderCount) : '<span style="color:var(--t4)">—</span>'}</td>
      <td style="padding:5px 8px;text-align:right;font-family:var(--mono);font-size:13px">${i.avg_unit_price != null ? fmtCHF(i.avg_unit_price) : '<span style="color:var(--t4)">—</span>'}</td>
      <td style="padding:5px 8px;text-align:right;font-family:var(--mono);font-size:13px;font-weight:600;color:${mc(pct)};min-width:70px">${pct != null ? pct.toFixed(0)+'%' : '—'}${pctBar}</td>
      <td style="padding:5px 8px;text-align:right;font-family:var(--mono);font-size:13px;color:${i.order_qty ? 'var(--t2)' : 'var(--t4)'}">${i.order_qty || '—'}</td>
      <td style="padding:5px 8px;text-align:right;font-family:var(--mono);font-size:13px;color:${i.order_revenue ? 'var(--t2)' : 'var(--t4)'}">${i.order_revenue ? fmtCHF(i.order_revenue) : '—'}</td>
      <td style="padding:5px 8px;text-align:right;font-family:var(--mono);font-size:13px;font-weight:${i.theor_gain != null ? 600 : 400};color:${tgColor}">${i.theor_gain != null ? fmtCHF(i.theor_gain) : '—'}</td>
      ${_profitUnitCells(i)}
    </tr>`;
  }).join('') : `<tr><td colspan="14" style="padding:24px;text-align:center;color:var(--t3)">${_t('Keine Einträge')}</td></tr>`;
}

// Spalten „Was ein Stück kostet“: Entwicklung, Absatz (eingebbar), pro Stück,
// Kosten pro Stück und ab welcher Stückzahl der Verkaufspreis aufgeht
function _profitUnitCells(i) {
  const td = (html, extra = '', title = '') =>
    `<td style="padding:5px 8px;text-align:right;font-family:var(--mono);font-size:13px;white-space:nowrap;${extra}"${title ? ` title="${esc(title)}"` : ''}>${html}</td>`;
  const none = '<span style="color:var(--t4)">—</span>';
  const sub = t => `<div style="font-size:11px;color:var(--t4)">${t}</div>`;
  const dev = i.dev_cost != null ? fmtCHF(i.dev_cost) + sub(_fmtDur(i.dev_hours))
    : i.dev_hours > 0 ? `<span style="color:var(--amber)">${_fmtDur(i.dev_hours)}</span>` + sub(_t('ohne Stundensatz'))
    : none;
  const absatz = `<input class="fi" type="number" min="1" step="1" value="${i.planned_qty > 0 ? i.planned_qty : ''}"
    placeholder="${i.order_qty > 0 ? i.order_qty : ''}" style="width:64px;text-align:right;font-size:13px;padding:2px 6px"
    onclick="event.stopPropagation()" onchange="_profitSetPlanned(${i.id}, this.value)" aria-label="${_t('Geplanter Absatz')}"
    title="${i.planned_qty > 0 ? _t('Geplanter Absatz') : _t('Leer: die verkauften Stück zählen ({n})', { n: i.order_qty || 0 })}">`;
  const price = i.unit_price;
  const costTitle = [
    i.unit_cost != null ? `${_t('Herstellkosten')} ${fmtCHF(i.unit_cost)}${i.unit_cost_source === 'print' ? ' (' + _t('aus den Druckeinstellungen') + ')' : ''}` : _t('Herstellkosten unbekannt'),
    i.dev_per_unit != null ? `${_t('Entwicklung pro Stück')} ${fmtCHF(i.dev_per_unit)}` : '',
    price != null ? `${_t('Verkaufspreis')} ${fmtCHF(price)}${i.unit_price_source === 'item' ? ' (' + _t('aus dem Artikel') + ')' : ''}` : '',
  ].filter(Boolean).join(' · ');
  const over = price != null && i.full_unit_cost != null && i.full_unit_cost > price + 1e-9;
  const be = i.break_even_qty;
  const beCell = be == null ? td(none)
    : be === -1 ? td(_t('nie'), 'color:var(--red);font-weight:600', _t('Der Verkaufspreis deckt nicht einmal die Herstellkosten'))
    : td(`${fmtN(be, 0)} ${_t('Stk.')}`, `font-weight:600;color:${i.sales_qty >= be ? 'var(--green)' : 'var(--amber)'}`,
        i.sales_qty >= be ? _t('Geht auf: Absatz {n} Stk.', { n: fmtN(i.sales_qty, 0) })
          : _t('Noch {n} Stk. bis die Entwicklung gedeckt ist', { n: fmtN(be - i.sales_qty, 0) }));
  const full = i.full_unit_cost == null ? none
    : `<span style="${over ? 'color:var(--red);font-weight:600' : ''}">${fmtCHF(i.full_unit_cost)}</span>`
      + (i.dev_per_unit != null ? sub(_t('davon {x} Entw.', { x: fmtN(i.dev_per_unit) })) : '');
  return td(dev) + td(absatz, 'padding:3px 8px') + td(full, '', costTitle) + beCell;
}
async function _profitSetPlanned(itemId, value) {
  try {
    await api(`/api/items/${itemId}/planned-qty`, 'PUT', { planned_qty: value === '' ? null : value });
  } catch (e) { return; }
  _profitData = await api('/api/profit-overview');
  _renderProfitRows();
}

// ── GESCHÄFTSPARTNER ──────────────────────────────────────────
// Kunden und Lieferanten teilen sich die Darstellung: Karten oder Liste,
// Suche über mehrere Wörter, Filter, Sortierung und dasselbe Detail-Layout.
// Was je Art anders ist (Kennzahlen, Filter, Aktionen), steht in ihrer
// Konfiguration (_registerPartnerKind). Ansicht und eine selbst gewählte
// Sortierung merkt sich der Browser; ohne eigene Wahl wird nach Name sortiert.

// Initialen mit fester Farbe je Name, damit man Partner schneller wiedererkennt
const _PARTNER_HUES = ['blue', 'green', 'amber', 'purple', 'teal'];
// color: feste Farbe (Personen), sonst eine aus dem Namen abgeleitete
function _avatar(name, size = 38, color = null) {
  const words = String(name || '').trim().split(/\s+/).filter(w => /^[\p{L}\p{N}]/u.test(w));
  const first = w => [...(w || '')][0] || '';
  const ini = (words.length > 1 ? first(words[0]) + first(words[1]) : [...(words[0] || '?')].slice(0, 2).join('')).toUpperCase();
  let h = 0;
  for (const ch of String(name || '')) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  const hue = _PARTNER_HUES[h % _PARTNER_HUES.length];
  const ok = /^#[0-9a-f]{6}$/i.test(color || '');
  const bg = ok ? color : hue === 'blue' ? 'var(--blue-glow)' : `var(--${hue}-soft)`;
  const fg = ok ? 'var(--bg0)' : `var(--${hue})`;
  return `<span class="partner-avatar" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.37)}px;background:${bg};color:${fg}">${esc(ini)}</span>`;
}
const _cityLine = p => [p.postal_code, p.city].filter(Boolean).join(' ');
// Strukturierte Adresse, sonst das frühere Freitextfeld
const _addrLines = p => {
  const lines = [p.street, _cityLine(p), p.country].filter(Boolean);
  return lines.length ? lines : String(p.address || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
};
const _telHref = phone => String(phone || '').replace(/[^\d+]/g, '');
const _mailLink = email => `<a href="mailto:${esc(email)}" onclick="event.stopPropagation()" title="${_t('E-Mail schreiben')}">✉ ${esc(email)}</a>`;
// Website als Link: ohne Schema mit https://, nur http(s) — sonst kein Link
function _webHref(url) {
  const u = String(url || '').trim();
  if (!u) return null;
  if (/^https?:\/\//i.test(u)) return u;
  return /^[a-z][a-z0-9+.-]*:/i.test(u) && !/^[^:/]+:\d+(\/|$)/.test(u) ? null : 'https://' + u;
}
// Angezeigt ohne https:// und ohne Schrägstrich am Ende
const _webLabel = url => String(url || '').trim().replace(/^https?:\/\//i, '').replace(/\/$/, '');
const _webLink = (url, icon = true) => {
  const href = _webHref(url);
  return href
    ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()" title="${_t('Website öffnen')}">${icon ? '🌐 ' : ''}${esc(_webLabel(url))}</a>`
    : esc(url || '');
};
const _telLink = phone => `<a href="tel:${esc(_telHref(phone))}" onclick="event.stopPropagation()" title="${_t('Anrufen')}">☎ ${esc(phone)}</a>`;
const _pill = (cls, text, title) => `<span class="partner-pill ${cls}" title="${esc(title)}">${text}</span>`;

const _partner = {};   // je Art: { cfg, prefs, filter }
// Ansicht und Sortierung liegen als JSON in den Einstellungen (cfg.prefsKey)
function _partnerPrefs(cfg) {
  const prefs = { view: 'cards', sort: 'name' };
  try {
    const saved = JSON.parse(_pref(cfg.prefsKey, '{}'));
    if (saved.view) prefs.view = saved.view;
    if (saved.sortChosen && saved.sort) Object.assign(prefs, { sort: saved.sort, sortChosen: true });
  } catch {}
  return prefs;
}
function _registerPartnerKind(kind, cfg) {
  _partner[kind] = { cfg, get prefs() { return _partnerPrefs(cfg); }, filter: { text: '', show: '' } };
}
function _savePartnerPrefs(kind, change) {
  const p = _partner[kind];
  _setPref(p.cfg.prefsKey, JSON.stringify({ ...p.prefs, ...change }));
}
function _partnerSetView(kind, view) {
  _savePartnerPrefs(kind, { view });
  _partner[kind].cfg.header();
  _renderPartnerRows(kind);
}
function _partnerSetSort(kind, sort) {
  _savePartnerPrefs(kind, { sort, sortChosen: true });
  _renderPartnerRows(kind);
}
function _partnerSetFilter(kind, key, value) { _partner[kind].filter[key] = value; _renderPartnerRows(kind); }
function _partnerClearFilter(kind) { _partner[kind].filter = { text: '', show: '' }; _partner[kind].cfg.render(); }

function _partnerViewToggle(kind) {
  const v = _partner[kind].prefs.view;
  const seg = (key, label, title) =>
    `<button class="${v === key ? 'active' : ''}" onclick="_partnerSetView('${kind}','${key}')" title="${title}">${label}</button>`;
  return `<div class="partner-seg">${seg('cards', _t('▦ Karten'), _t('Kartenansicht'))}${seg('list', _t('☰ Liste'), _t('Listenansicht'))}</div>`;
}

// Suchfeld, Filter und Sortierung; die Treffer rendert _renderPartnerRows
function _partnerBody(kind) {
  const { cfg, filter, prefs } = _partner[kind];
  return `<div class="partner-toolbar">
      <input class="fi" style="flex:1;min-width:200px" placeholder="${esc(cfg.searchHint)}" value="${esc(filter.text)}"
        oninput="_partnerSetFilter('${kind}','text',this.value)">
      <select class="fs" style="width:auto" title="${_t('Filter')}" onchange="_partnerSetFilter('${kind}','show',this.value)">
        ${_selOpts(cfg.filters, filter.show)}</select>
      <select class="fs" style="width:auto" title="${_t('Sortierung')}" onchange="_partnerSetSort('${kind}',this.value)">
        ${_selOpts(cfg.sorts, prefs.sort)}</select>
    </div>
    <div class="partner-count" id="_${kind}-count"></div>
    <div id="_${kind}-rows"></div>`;
}

// Jeder Suchbegriff muss irgendwo vorkommen: "muster zürich" findet die Muster AG in Zürich
function _visiblePartners(kind) {
  const { cfg, filter, prefs } = _partner[kind];
  const terms = filter.text.toLowerCase().split(/\s+/).filter(Boolean);
  const byName = (a, b) => a.name.localeCompare(b.name, 'de-CH', { sensitivity: 'base' });
  const recent = p => p.last_activity || (p.created_at || '').slice(0, 10);
  const cmp = {
    name:   byName,
    recent: (a, b) => recent(b).localeCompare(recent(a)),
    value:  (a, b) => (cfg.value(b) || 0) - (cfg.value(a) || 0),
    number: (a, b) => String(b.number || '').localeCompare(String(a.number || ''), undefined, { numeric: true }),
  }[prefs.sort] || byName;
  return cfg.rows().filter(p => {
    const hay = cfg.searchFields(p).filter(Boolean).join(' ').toLowerCase();
    return terms.every(t => hay.includes(t)) && (!filter.show || cfg.show[filter.show](p));
  }).sort((a, b) => cmp(a, b) || byName(a, b));
}

function _renderPartnerRows(kind) {
  const { cfg, filter, prefs } = _partner[kind];
  const el = document.getElementById(`_${kind}-rows`);
  if (!el) return;
  const rows = _visiblePartners(kind);
  const total = cfg.rows().length;
  const [one, many] = cfg.noun;
  document.getElementById(`_${kind}-count`).innerHTML = (filter.text || filter.show)
    ? `${_t('{n} von {total}', { n: rows.length, total })} ${many} · <a href="#" onclick="event.preventDefault();_partnerClearFilter('${kind}')">${_t('Filter zurücksetzen')}</a>`
    : `${total} ${total === 1 ? one : many}`;
  el.innerHTML = !rows.length
    ? `<div class="empty" style="padding:40px 20px"><div class="empty-text">${_t('Keine Treffer')}</div></div>`
    : prefs.view === 'list'
      ? _partnerTable(kind, rows)
      : `<div class="partner-grid">${rows.map(p => _partnerCard(kind, p)).join('')}</div>`;
  if (!document.getElementById('detail-panel')?.classList.contains('hidden')) _markActiveRow(cfg.detailId());
}

const _partnerSub = p => `<span class="partner-num">${esc(p.number || '')}</span>${_cityLine(p) ? ' · ' + esc(_cityLine(p)) : ''}`;

function _partnerCard(kind, p) {
  const { cfg } = _partner[kind];
  const s = cfg.card(p, false);
  const open = cfg.openFn;
  return `<div class="card partner-card" data-id="${p.id}" tabindex="0" onclick="${open}(${p.id})"
      onkeydown="if(event.key==='Enter'&&event.target===this)${open}(${p.id})">
    ${s.quick ? `<button class="btn btn-ghost btn-sm partner-quick" title="${esc(s.quick.title)}"
      onclick="event.stopPropagation();${s.quick.onclick}">${s.quick.label}</button>` : ''}
    <div class="partner-head">
      ${_avatar(p.name)}
      <div style="min-width:0">
        <div class="partner-name" title="${esc(p.name)}">${esc(p.name)}</div>
        <div class="partner-sub">${_partnerSub(p)}</div>
      </div>
    </div>
    ${s.contact.length ? `<div class="partner-contact">${s.contact.join('')}</div>` : `<div class="partner-contact partner-muted">${_t('Keine Kontaktdaten')}</div>`}
    ${s.pills ? `<div class="partner-pills">${s.pills}</div>` : ''}
    <div class="partner-foot">
      <span class="partner-muted">${s.meta}</span>
      ${s.value > 0 ? `<span class="partner-value" title="${esc(cfg.valueTitle)}">${fmtCHF(s.value)}</span>` : ''}
    </div>
  </div>`;
}

function _partnerTable(kind, rows) {
  const { cfg } = _partner[kind];
  return `<div class="tbl-wrap"><table class="partner-table">
    <thead><tr><th>${cfg.noun[0]}</th><th>${_t('Kontakt')}</th><th>${_t('Offen')}</th><th style="text-align:right">${cfg.valueLabel}</th></tr></thead>
    <tbody>${rows.map(p => {
      const s = cfg.card(p, true);
      return `<tr data-id="${p.id}" onclick="${cfg.openFn}(${p.id})">
      <td><div class="partner-head" style="max-width:240px">${_avatar(p.name, 28)}
        <div style="min-width:0"><div class="partner-name" style="font-size:13px;font-weight:500" title="${esc(p.name)}">${esc(p.name)}</div>
        <div class="partner-sub">${_partnerSub(p)}</div></div></div></td>
      <td><div class="partner-contact" style="max-width:180px">${s.contact.join('') || '<span class="partner-muted">—</span>'}</div></td>
      <td><div class="partner-pills" style="flex-wrap:nowrap">${s.pills || '<span class="partner-muted">—</span>'}</div></td>
      <td style="text-align:right;white-space:nowrap;font-family:var(--mono)">
        <div style="color:${s.value > 0 ? 'var(--green)' : 'var(--t4)'}">${s.value > 0 ? fmtCHF(s.value) : '—'}</div>
        ${p.last_activity ? `<div style="font-size:12px;color:var(--t3);margin-top:2px">${fmtD(p.last_activity)}</div>` : ''}</td>
    </tr>`;
    }).join('')}</tbody>
  </table></div>`;
}

// ── Detail-Bausteine ──
const _partnerTitle = p => `${_avatar(p.name, 26)} <strong>${esc(p.name)}</strong>
  <span style="font-family:var(--mono);font-size:13px;color:var(--blue)">${esc(p.number || '')}</span>`;
const _partnerTabCount = n => ` <span class="chip" style="margin-left:5px">${n}</span>`;
const _partnerList = rows => `<div class="partner-list">${rows.join('')}</div>`;
const _partnerEmpty = msg => `<div class="partner-muted" style="font-size:13px;padding:10px 2px">${msg}</div>`;
const _partnerKpis = kpis => `<div class="partner-kpis">${kpis.map(([label, val, sub, color]) => `<div class="partner-kpi">
    <div class="ps-label">${label}</div>
    <div class="partner-kpi-val"${color ? ` style="color:${color}"` : ''}>${val}</div>
    ${sub ? `<div class="partner-kpi-sub">${sub}</div>` : ''}
  </div>`).join('')}</div>`;

function _partnerDocRow(onclick, badge, title, meta, total, count) {
  return `<div class="partner-row" onclick="${onclick}">
    ${badge}
    <div style="min-width:0">
      <div class="partner-row-title">${esc(title)}</div>
      <div class="partner-row-meta">${meta}</div>
    </div>
    <div style="text-align:right">
      <div style="font-family:var(--mono);font-size:13px">${total}</div>
      <div class="partner-row-meta">${_t('{n} Pos.', { n: count })}</div>
    </div>
  </div>`;
}

// Belege nach Phase gruppiert; was in keine Gruppe passt, landet unter "Sonstige"
function _partnerGroups(groups, docs, rowFn) {
  const others = docs.filter(d => !groups.some(([, s]) => s.includes(d.status)));
  return [...groups.map(([label, sts]) => [label, docs.filter(d => sts.includes(d.status))]), [_t('Sonstige'), others]]
    .filter(([, rows]) => rows.length)
    .map(([label, rows]) => `<div class="sep-label">${label} · ${rows.length}</div>${_partnerList(rows.map(rowFn))}`)
    .join('');
}

// Adresse (mit Kopieren), Kontakt und Notizen; extra = weitere Felder vor E-Mail
function _partnerInfo(p, copyCall, extra = [], after = []) {
  const addr = _addrLines(p);
  const field = (label, html, first) => `<div class="ps-label"${first ? '' : ' style="margin-top:10px"'}>${label}</div><div class="ps-val">${html}</div>`;
  const dash = '<span class="partner-muted">—</span>';
  const contact = [...extra,
    ['E-Mail', p.email ? `<a href="mailto:${esc(p.email)}" style="color:var(--blue)">${esc(p.email)}</a>` : dash],
    [_t('Telefon'), p.phone ? `<a href="tel:${esc(_telHref(p.phone))}" style="color:var(--blue)">${esc(p.phone)}</a>` : dash], ...after];
  return `<div class="partner-info">
    <div>
      <div class="ps-label">${_t('Adresse')}</div>
      ${addr.length
        ? `<div class="ps-val" style="line-height:1.5">${addr.map(esc).join('<br>')}</div>
           <button class="btn btn-ghost btn-sm" style="margin-top:8px" onclick="${copyCall}">${_t('⧉ Adresse kopieren')}</button>`
        : `<div class="partner-muted">—</div>`}
    </div>
    <div>${contact.map(([l, h], i) => field(l, h, i === 0)).join('')}</div>
    ${p.notes ? `<div style="grid-column:span 2"><div class="ps-label">${_t('Notizen')}</div>
      <div class="ps-val" style="white-space:pre-wrap;color:var(--t2);font-weight:400">${esc(p.notes)}</div></div>` : ''}
  </div>`;
}
const _partnerAddressText = p => [p.name, ..._addrLines(p)].join('\n');

// ── CUSTOMERS ─────────────────────────────────────────────────
_registerPartnerKind('customer', {
  prefsKey: 'customer_view',
  noun: [_t('Kunde'), _t('Kunden')],
  rows: () => state.customers || [],
  detailId: () => state.customerDetailId,
  openFn: 'openCustomerDetail',
  render: () => renderCustomers(),
  header: () => setLeftHeader(_t('Kunden'), _customerHeaderActions()),
  searchHint: _t('Suchen nach Name, Ort, E-Mail, Telefon…'),
  searchFields: c => [c.name, c.number, c.email, c.phone, c.street, c.postal_code, c.city, c.country, c.notes],
  filters: [['', _t('Alle Kunden')], ['open', _t('Mit offenen Vorgängen')], ['none', _t('Ohne Aufträge')]],
  show: { open: c => (c.open_order_count + c.open_quote_count) > 0, none: c => !c.order_count },
  sorts: [['name', _t('Name A–Z')], ['recent', _t('Zuletzt aktiv')], ['value', _t('Umsatz')], ['number', _t('Nummer')]],
  value: c => c.revenue,
  valueLabel: _t('Umsatz'),
  valueTitle: _t('Umsatz aus bestätigten, gelieferten und fakturierten Aufträgen'),
  card: (c, short) => {
    const open = c.open_order_count || 0, quotes = c.open_quote_count || 0;
    return {
      contact: [c.email && _mailLink(c.email), c.phone && _telLink(c.phone)].filter(Boolean),
      pills: (open ? _pill('amber', short ? open : _t(open === 1 ? '1 offener Auftrag' : '{n} offene Aufträge', { n: open }),
                _t('Offene Aufträge (Entwurf, bestätigt, geliefert)')) : '')
           + (quotes ? _pill('blue', short ? _t('{n} Ang.', { n: quotes }) : _t(quotes === 1 ? '1 Angebot offen' : '{n} Angebote offen', { n: quotes }),
                _t('Offene Angebote')) : ''),
      meta: c.order_count
        ? _t(c.order_count === 1 ? '1 Auftrag' : '{n} Aufträge', { n: c.order_count }) + (c.last_activity ? ' · ' + _t('zuletzt {date}', { date: fmtD(c.last_activity) }) : '')
        : _t('Noch keine Aufträge'),
      value: c.revenue,
      quick: { label: _t('+ Auftrag'), title: _t('Neuen Auftrag für diesen Kunden anlegen'), onclick: `openOrderModal(null,{customerId:${c.id}})` },
    };
  },
});

function _customerHeaderActions() {
  return `<div style="display:flex;gap:8px;align-items:center">
    ${_partnerViewToggle('customer')}
    <button class="btn btn-primary btn-sm" onclick="openCustomerModal()">${_t('+ Kunde')}</button>
  </div>`;
}

async function renderCustomers() {
  _partner.customer.cfg.header();
  state.customers = await api('/api/customers');
  if (!state.customers.length) {
    setLeftBody(`<div class="empty"><div class="empty-icon">👤</div><div class="empty-text">${_t('Noch keine Kunden')}</div>
      <button class="btn btn-primary btn-sm" style="margin-top:12px" onclick="openCustomerModal()">${_t('+ Ersten Kunden anlegen')}</button></div>`);
    return;
  }
  setLeftBody(_partnerBody('customer'));
  _renderPartnerRows('customer');
}

// Auftragsphasen in der Reihenfolge des Ablaufs; Angebote sind die erste Phase
const _CUST_ORDER_GROUPS = [
  [_t('Angebote'), ['QUOTE']],
  [_t('In Arbeit'), ['DRAFT', 'CONFIRMED']],
  [_t('Geliefert, noch nicht fakturiert'), ['DELIVERED']],
  [_t('Fakturiert'), ['INVOICED']],
  [_t('Abgelehnt / Storniert'), ['DECLINED', 'CANCELLED']],
];
const _CUST_OPEN_STATUSES = ['QUOTE', 'DRAFT', 'CONFIRMED', 'DELIVERED'];

// Aus Kunde oder Projekt direkt in den Datensatz springen, nicht nur in die Liste
async function _gotoRecord(view, id) {
  await gotoView(view);
  ({ orders: openOrderDetail, deliveries: openDeliveryDetail, projects: openProject, customers: openCustomerDetail })[view](id);
}

// Auftrag als Zeile in Kunde und Projekt; extra: weitere Angaben in der zweiten Zeile
const _custOrderRow = o => _orderDocRow(o);
function _orderDocRow(o, extra = []) {
  const today = new Date().toISOString().slice(0, 10);
  const validity = o.status === 'QUOTE' && o.valid_until
    ? (o.valid_until < today ? `<span style="color:var(--red)">${_t('abgelaufen {date}', { date: fmtD(o.valid_until) })}</span>` : _t('gültig bis {date}', { date: fmtD(o.valid_until) }))
    : '';
  const meta = [esc(o.number), o.order_date ? fmtD(o.order_date) : '', validity,
    o.status !== 'QUOTE' && o.delivery_date ? '📅 ' + fmtD(o.delivery_date) : '', ...extra].filter(Boolean).join(' · ');
  return _partnerDocRow(`_gotoRecord('orders',${o.id})`, stBadge('order', o.status), o.title, meta, fmtCHF(o.total || 0), o.item_count);
}
function _custDeliveryRow(d) {
  const meta = [esc(d.number), d.order_number ? _t('Auftrag {number}', { number: esc(d.order_number) }) : '',
    d.delivery_date ? fmtD(d.delivery_date) : ''].filter(Boolean).join(' · ');
  return _partnerDocRow(`_gotoRecord('deliveries',${d.id})`, stBadge('delivery', d.status), d.title, meta,
    d.total != null ? fmtCHF(d.total) : '—', d.item_count);
}

// Projekt des Kunden: Nummer in der Projektfarbe, Name, Umfang, zuletzt geändert
function _custProjectRow(p) {
  return `<div class="partner-row" onclick="_gotoRecord('projects',${p.id})">
    ${_pjNum(p)}
    <div style="min-width:0">
      <div class="partner-row-title">${esc(p.name)}</div>
      <div class="partner-row-meta">${_t(p.item_count === 1 ? '1 Item' : '{n} Items', { n: p.item_count })}</div>
    </div>
    <div class="partner-row-meta">${_pjAgo(p.updated_at || p.created_at)}</div>
  </div>`;
}

async function _copyCustomerAddress(id) {
  const c = (state.customers || []).find(x => x.id === id) || await api(`/api/customers/${id}`);
  copyText(_partnerAddressText(c), _t('Adresse kopiert'));
}

async function openCustomerDetail(id) {
  const c = await api(`/api/customers/${id}`);
  state.customerDetailId = c.id;
  _trackRecent('customer', c.id, c.name, c.number);
  _pushHistory({ view: 'customers', detailType: 'customer', detailId: c.id });

  const openOrders = c.orders.filter(o => _CUST_OPEN_STATUSES.includes(o.status));
  const nQuotes = openOrders.filter(o => o.status === 'QUOTE').length;
  const nOpen = openOrders.length - nQuotes;
  const lastDate = c.orders.map(o => o.order_date || (o.created_at || '').slice(0, 10)).sort().pop();

  document.getElementById('dp-title').innerHTML = _partnerTitle(c);
  document.getElementById('dp-tabs').innerHTML = `
    <button class="tab active" onclick="switchTab(this,'cd-overview')">${_t('Übersicht')}</button>
    <button class="tab" onclick="switchTab(this,'cd-orders')">${_t('Aufträge')}${_partnerTabCount(c.orders.length)}</button>
    <button class="tab" onclick="switchTab(this,'cd-projects')">${_t('Projekte')}${_partnerTabCount(c.projects.length)}</button>
    <button class="tab" onclick="switchTab(this,'cd-deliveries')">${_t('Produktion')}${_partnerTabCount(c.deliveries.length)}</button>
    ${c.changelog ? `<button class="tab" onclick="switchTab(this,'cd-log')">${_t('Verlauf')}</button>` : ''}`;

  document.getElementById('dp-body').innerHTML = `
    <div id="cd-log" style="display:none">${renderChangelogList(c.changelog)}</div>
    <div id="cd-overview">
      <div class="partner-actions">
        <button class="btn btn-primary btn-sm" onclick="openOrderModal(null,{customerId:${c.id}})">${_t('+ Auftrag')}</button>
        <button class="btn btn-ghost btn-sm" onclick="openOrderModal(null,{customerId:${c.id},status:'QUOTE'})">${_t('+ Angebot')}</button>
        <button class="btn btn-ghost btn-sm" onclick="openNewProjectModal({customerId:${c.id}})">${_t('+ Projekt')}</button>
        <span style="flex:1"></span>
        <button class="btn btn-ghost btn-sm" onclick="openCustomerModal(${c.id})">${_t('✏️ Bearbeiten')}</button>
        <button class="btn btn-red btn-sm" onclick="delCustomer(${c.id})">${_t('🗑 Löschen')}</button>
      </div>
      ${_partnerKpis([
        [_t('Umsatz'), c.revenue > 0 ? fmtCHF(c.revenue) : '—', _t('bestätigt bis fakturiert'), c.revenue > 0 ? 'var(--green)' : ''],
        [_t('Offene Aufträge'), nOpen, '', nOpen ? 'var(--amber)' : ''],
        [_t('Offene Angebote'), nQuotes, '', nQuotes ? 'var(--blue)' : ''],
        [_t('Letzter Auftrag'), lastDate ? fmtD(lastDate) : '—', c.created_at ? _t('Kunde seit {date}', { date: fmtD(c.created_at) }) : ''],
      ])}
      ${_partnerInfo(c, `_copyCustomerAddress(${c.id})`)}
      <div class="sep-label">${_t('Offene Vorgänge')}</div>
      ${openOrders.length ? _partnerList(openOrders.map(_custOrderRow))
        : _partnerEmpty(c.orders.length ? _t('Nichts offen — alle Aufträge sind abgeschlossen.') : _t('Noch keine Aufträge für diesen Kunden.'))}
    </div>
    <div id="cd-orders" style="display:none">
      ${c.orders.length ? `<div class="partner-sum"><span>${_t('{n} Aufträge und Angebote', { n: c.orders.length })}</span>
        <span>${_t('Umsatz')} <b style="font-family:var(--mono);color:var(--t1)">${fmtCHF(c.revenue || 0)}</b></span></div>
        ${_partnerGroups(_CUST_ORDER_GROUPS, c.orders, _custOrderRow)}`
        : _partnerEmpty(_t('Noch keine Aufträge für diesen Kunden.'))}
    </div>
    <div id="cd-projects" style="display:none">
      ${c.projects.length ? _partnerList(c.projects.map(_custProjectRow)) : _partnerEmpty(_t('Noch keine Projekte für diesen Kunden.'))}
    </div>
    <div id="cd-deliveries" style="display:none">
      ${c.deliveries.length ? _partnerList(c.deliveries.map(_custDeliveryRow)) : _partnerEmpty(_t('Keine Produktionsaufträge'))}
    </div>`;

  _markActiveRow(c.id);
  showDetail();
}

// ── ORDERS ────────────────────────────────────────────────────
function _selOpts(pairs, cur) {
  return pairs.map(([v,l])=>`<option value="${v}"${v===cur?' selected':''}>${l}</option>`).join('');
}
// withPay: zusätzlich die Auswahl Zahlung (offen / überfällig / bezahlt)
function _filterBar(filterObj, stOpts, clearFn, idPrefix, withPay = false) {
  const hasFilter = filterObj.text||filterObj.status||filterObj.dateFrom||filterObj.dateTo||filterObj.pay;
  return `<div style="display:flex;gap:6px;margin-bottom:10px;flex-wrap:wrap;align-items:center">
    <input class="fi" style="flex:1;min-width:150px" placeholder="${_t('Suchen…')}" value="${esc(filterObj.text||'')}"
      oninput="${idPrefix}Filter.text=this.value;_render${idPrefix}Rows()">
    <select class="fs" style="width:130px" onchange="${idPrefix}Filter.status=this.value;_render${idPrefix}Rows()">
      <option value="">${_t('Alle Status')}</option>${_selOpts(stOpts,filterObj.status||'')}
    </select>
    ${withPay ? _paySelect(`${idPrefix}Filter.pay=this.value;_render${idPrefix}Rows()`, filterObj.pay) : ''}
    <input class="fi" type="date" style="width:116px" title="${_t('Von Datum')}" value="${filterObj.dateFrom||''}"
      onchange="${idPrefix}Filter.dateFrom=this.value;_render${idPrefix}Rows()">
    <input class="fi" type="date" style="width:116px" title="${_t('Bis Datum')}" value="${filterObj.dateTo||''}"
      onchange="${idPrefix}Filter.dateTo=this.value;_render${idPrefix}Rows()">
    ${hasFilter?`<button class="btn btn-ghost btn-sm" onclick="${clearFn}()" title="${_t('Filter zurücksetzen')}">✕</button>`:''}
  </div>`;
}
let _orderFilter = { text:'', status:'', dateFrom:'', dateTo:'', pay:'' };
function _clearOrderFilter(){_orderFilter={text:'',status:'',dateFrom:'',dateTo:'',pay:''};renderOrders();}

// Ansicht der Aufträge (pro Person gemerkt):
// „Nach Stand“ gliedert nach dem, was als Nächstes zu tun ist, jede Gruppe nach
// Dringlichkeit sortiert; Erledigtes ist eingeklappt. „Liste“ zeigt alles in
// einer Tabelle, sortierbar über die Spaltenköpfe.
const _ORDER_GROUPS = [
  { key: 'work',    label: _k('In Arbeit'),                       hint: _k('Entwurf und bestätigt — nach Liefertermin') },
  { key: 'bill',    label: _k('Geliefert — zu fakturieren'),       hint: _k('älteste Lieferung zuerst') },
  { key: 'pay',     label: _k('Fakturiert — Zahlung offen'),       hint: _k('überfällige zuerst, dann nach Fälligkeit') },
  { key: 'quote',   label: _k('Offene Angebote'),                  hint: _k('nach Gültigkeit, abgelaufene zuletzt') },
  { key: 'done',    label: _k('Abgeschlossen'),                    hint: _k('fakturiert und bezahlt — neuste zuerst') },
  { key: 'closed',  label: _k('Abgelehnt / Storniert'),            hint: _k('neuste zuerst') },
];
const _ORDER_COLLAPSED_DEFAULT = 'done,closed';
function _orderGroupOf(o) {
  switch (o.status) {
    case 'QUOTE': return 'quote';
    case 'DRAFT': case 'CONFIRMED': return 'work';
    case 'DELIVERED': return 'bill';
    case 'INVOICED': return o.paid_at ? 'done' : 'pay';
    default: return 'closed';
  }
}
// Der Termin, der für den Stand zählt: Liefertermin, Gültigkeit oder Fälligkeit
function _orderDeadline(o) {
  const g = _orderGroupOf(o);
  if (g === 'work' || g === 'bill') return o.delivery_date ? { date: o.delivery_date, kind: 'delivery' } : null;
  if (g === 'quote') return o.valid_until ? { date: o.valid_until, kind: 'valid' } : null;
  if (g === 'pay') return o.due_date ? { date: o.due_date, kind: 'due' } : null;
  if (g === 'done') return o.paid_at ? { date: o.paid_at, kind: 'paid' } : null;
  return null;
}
// Sortierung innerhalb einer Gruppe — das Dringendste oben
function _orderGroupSort(group, today = _todayIso()) {
  const num = (a, b) => String(b.number || '').localeCompare(String(a.number || ''));   // neuste zuerst
  const asc = (x, y) => (x || '9999') < (y || '9999') ? -1 : (x || '9999') > (y || '9999') ? 1 : 0;
  return {
    work:  (a, b) => asc(a.delivery_date, b.delivery_date) || num(a, b),
    bill:  (a, b) => asc(a.delivery_date, b.delivery_date) || num(a, b),
    pay:   (a, b) => asc(a.due_date, b.due_date) || num(a, b),
    quote: (a, b) => {
      const ea = !!a.valid_until && a.valid_until < today, eb = !!b.valid_until && b.valid_until < today;
      return (ea - eb) || (ea ? -asc(a.valid_until, b.valid_until) : asc(a.valid_until, b.valid_until)) || num(a, b);
    },
    done:   (a, b) => -asc(a.paid_at, b.paid_at) || num(a, b),
    closed: num,
  }[group] || num;
}
// Spalten der Liste: Schlüssel → Wert zum Sortieren
const _ORDER_SORT_COLS = {
  number: o => o.number || '', title: o => (o.title || '').toLowerCase(), customer: o => (o.customer_name || '').toLowerCase(),
  status: o => _ORDER_GROUPS.findIndex(g => g.key === _orderGroupOf(o)), date: o => o.order_date || '',
  deadline: o => _orderDeadline(o)?.date || '', total: o => o.computed_total ?? -Infinity,
  next: o => ['DECLINED', 'CANCELLED'].includes(o.status) ? 99 : _orderFlow(o).cur,
};
function _orderSortState() {
  const [col, dir] = String(_pref('orders_sort', 'number:desc')).split(':');
  return { col: _ORDER_SORT_COLS[col] ? col : 'number', dir: dir === 'asc' ? 1 : -1 };
}
function _sortOrdersBy(col) {
  const s = _orderSortState();
  _setPref('orders_sort', `${col}:${s.col === col && s.dir === -1 ? 'asc' : s.col === col ? 'desc' : (col === 'number' || col === 'date' || col === 'total' ? 'desc' : 'asc')}`);
  _render_orderRows();
}
const _orderView = () => _pref('orders_view', 'groups');
function _setOrderView(v) { _setPref('orders_view', v); renderOrders(); }
const _orderCollapsed = () => new Set(String(_pref('orders_collapsed', _ORDER_COLLAPSED_DEFAULT)).split(',').filter(Boolean));
function _toggleOrderGroup(key) {
  const c = _orderCollapsed();
  c.has(key) ? c.delete(key) : c.add(key);
  _setPref('orders_collapsed', [...c].join(',') || '-');
  _render_orderRows();
}

async function renderOrders() {
  const seg = (v, label, title) => `<button class="${_orderView() === v ? 'active' : ''}" onclick="_setOrderView('${v}')" title="${title}">${label}</button>`;
  setLeftHeader(_t('Aufträge'), `<div style="display:flex;gap:8px;align-items:center">
    <div class="partner-seg">${seg('groups', _t('▤ Nach Stand'), _t('Gegliedert nach dem, was als Nächstes zu tun ist'))}${seg('list', _t('☰ Liste'), _t('Alle in einer Tabelle, sortierbar'))}</div>
    <button class="btn btn-primary btn-sm" onclick="openOrderModal()">${_t('+ Auftrag')}</button></div>`);
  setLeftTabs('orders', 'orders');
  const orders = await api('/api/orders');
  state.orders = orders;
  if (!orders.length) { setLeftBody(`<div class="empty"><div class="empty-icon">📋</div><div class="empty-text">${_t('Noch keine Aufträge')}</div></div>`); return; }
  setLeftBody(_filterBar(_orderFilter,[['QUOTE',_t('Angebot')],['DRAFT',_t('Entwurf')],['CONFIRMED',_t('Bestätigt')],['DELIVERED',_t('Geliefert')],['INVOICED',_t('Fakturiert')],['DECLINED',_t('Abgelehnt')],['CANCELLED',_t('Storniert')]],'_clearOrderFilter','_order',true)+
    `<div class="tbl-wrap"><table class="orders-tbl">
      <thead id="_order-thead"></thead>
      <tbody id="_order-tbody"></tbody>
    </table></div>`);
  _render_orderRows();
}
function _orderDeadlineHtml(o, today) {
  const d = _orderDeadline(o);
  if (!d) return '<span style="color:var(--t4)">—</span>';
  const late = d.kind !== 'paid' && d.date < today;
  const label = { delivery: _t('Liefertermin'), valid: _t('gültig bis'), due: _t('fällig'), paid: _t('bezahlt') }[d.kind];
  const color = late ? 'var(--red)' : d.kind === 'paid' ? 'var(--green)' : 'var(--t2)';
  return `<span style="color:${color}" title="${esc(label)}">${late ? '⚠ ' : ''}${fmtD(d.date)}</span><div style="font-size:11px;color:var(--t4)">${esc(late ? (d.kind === 'valid' ? _t('abgelaufen') : _t('überfällig')) : label)}</div>`;
}
function _orderRowHtml(o, today) {
  return `<tr data-id="${o.id}" onclick="openOrderDetail(${o.id})">
    <td style="font-family:var(--mono);font-size:13px;color:var(--blue)">${o.number}</td>
    <td style="font-weight:500">${esc(o.title)}${o.project_number ? `<div style="font-size:12px;font-weight:400;color:var(--t3);margin-top:2px">📁 ${esc(o.project_number)} ${esc(o.project_name)}</div>` : ''}</td>
    <td style="color:var(--t2)">${esc(o.customer_name)||'—'}</td>
    <td style="font-family:var(--mono);font-size:13px;color:var(--t3)">${o.items ? o.items.length : o.item_count || 0}</td>
    <td><div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap">${_stSel('order',o.id,o.status)}${o.status === 'INVOICED' ? _payBadge(o) : ''}</div></td>
    <td style="font-size:13px">${_orderNextHtml(o, today)}</td>
    <td style="font-family:var(--mono);font-size:13px;color:var(--t3)">${fmtD(o.order_date)}</td>
    <td style="font-family:var(--mono);font-size:13px;white-space:nowrap">${_orderDeadlineHtml(o, today)}</td>
    <td style="font-family:var(--mono);font-size:13px;text-align:right;color:var(--green)">${o.computed_total != null ? fmtPay(o.computed_total) : '—'}</td>
    <td style="display:flex;gap:4px">
      <button class="btn btn-ghost btn-sm" onclick="event.stopPropagation();generateDoc(${o.id},'invoice')" title="${_t('Rechnung PDF')}">&#128196;</button>
      ${o.status==='DRAFT' ? `<button class="btn btn-red btn-icon btn-sm" onclick="event.stopPropagation();delOrder(${o.id})">&#x2715;</button>` : ''}
    </td>
  </tr>`;
}
function _render_orderRows() {
  const t = _orderFilter.text.toLowerCase(); const s = _orderFilter.status;
  const df = _orderFilter.dateFrom; const dt = _orderFilter.dateTo;
  const rows = (state.orders||[]).filter(o =>
    (!t || [o.title, o.customer_name, o.number, o.project_number, o.project_name].some(v => String(v || '').toLowerCase().includes(t))) &&
    (!s || o.status === s) &&
    (!df || (o.order_date||'') >= df) &&
    (!dt || (o.order_date||'') <= dt) &&
    _payMatches(_orderFilter.pay, _payState(o, o.status === 'INVOICED'))
  );
  const el = document.getElementById('_order-tbody');
  if (!el) return;
  const today = _todayIso();
  const grouped = _orderView() !== 'list';
  const sort = _orderSortState();
  const th = (label, col, align = 'left') => grouped || !col ? `<th style="text-align:${align}">${label}</th>`
    : `<th style="text-align:${align};cursor:pointer;user-select:none;white-space:nowrap;${sort.col === col ? 'color:var(--t1)' : ''}" onclick="_sortOrdersBy('${col}')">${label}${sort.col === col ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}</th>`;
  document.getElementById('_order-thead').innerHTML = `<tr>${th(_t('Nummer'), 'number')}${th(_t('Bezeichnung'), 'title')}${th(_t('Kunde'), 'customer')}${th(_t('Pos.'))}${th('Status', 'status')}${th(_t('Als Nächstes'), 'next')}${th(_t('Datum'), 'date')}${th(_t('Termin'), 'deadline')}${th('Total', 'total', 'right')}<th></th></tr>`;
  if (!rows.length) { el.innerHTML = '<tr><td colspan="10" style="padding:20px;text-align:center;color:var(--t3)">' + _t('Keine Treffer') + '</td></tr>'; return; }

  if (!grouped) {
    const val = _ORDER_SORT_COLS[sort.col];
    el.innerHTML = rows.slice().sort((a, b) => {
      const x = val(a), y = val(b);
      // Leere Werte (kein Termin, kein Kunde …) immer zuletzt, in beiden Richtungen
      const ex = x === '' || x === -Infinity, ey = y === '' || y === -Infinity;
      if (ex !== ey) return ex ? 1 : -1;
      return sort.dir * (typeof x === 'string' ? x.localeCompare(y) : x - y) || String(b.number).localeCompare(String(a.number));
    }).map(o => _orderRowHtml(o, today)).join('');
    return;
  }
  // Nach Stand: Gruppen mit Anzahl und Summe; ein Filter klappt nichts zu
  const collapsed = _orderCollapsed();
  const filtering = !!(t || s || df || dt || _orderFilter.pay);
  el.innerHTML = _ORDER_GROUPS.map(g => {
    const list = rows.filter(o => _orderGroupOf(o) === g.key).sort(_orderGroupSort(g.key, today));
    if (!list.length) return '';
    const shut = collapsed.has(g.key) && !filtering;
    const sum = list.reduce((a, o) => a + (o.computed_total || 0), 0);
    const late = list.filter(o => { const d = _orderDeadline(o); return d && d.kind !== 'paid' && d.date < today; }).length;
    return `<tr class="ord-group" onclick="_toggleOrderGroup('${g.key}')" title="${_t(g.hint)}">
      <td colspan="8"><span class="ord-group-arrow">${shut ? '▸' : '▾'}</span> ${_t(g.label)} <span class="ord-group-n">${list.length}</span>
        ${late ? `<span class="ord-group-late">⚠ ${g.key === 'quote' ? _t('{n} abgelaufen', { n: late }) : _t('{n} überfällig', { n: late })}</span>` : ''}</td>
      <td class="ord-group-sum">${sum ? fmtPay(sum) : ''}</td><td></td>
    </tr>${shut ? '' : list.map(o => _orderRowHtml(o, today)).join('')}`;
  }).join('');
}

// ── ZAHLUNG ───────────────────────────────────────────────────
// Kundenrechnung (Auftrag, kind 'order') und Lieferantenrechnung (Bestellung,
// kind 'po'): Rechnungsdatum bzw. Rechnungs-Nr., fällig, bezahlt.
const _todayIso = () => new Date().toLocaleDateString('sv-SE');
// Zahlungsstand: 'paid', 'overdue', 'open' — null, solange nichts zu zahlen ist
// (Auftrag noch nicht fakturiert, Bestellung noch Entwurf oder storniert)
function _payState(x, due) {
  if (x.paid_at) return 'paid';
  if (!due) return null;
  return x.due_date && x.due_date < _todayIso() ? 'overdue' : 'open';
}
// Filter Zahlung: „offen“ zeigt auch die überfälligen
const _payMatches = (want, st) => !want || st === want || (want === 'open' && st === 'overdue');
function _paySelect(onchange, value) {
  const opts = [['open', _t('Offen (nicht bezahlt)')], ['overdue', _t('Überfällig')], ['paid', _t('Bezahlt')]];
  return `<select class="fs" style="width:170px" title="${_t('Nach Zahlung filtern')}" onchange="${onchange}">
    <option value="">${_t('Alle Zahlungen')}</option>${_selOpts(opts, value || '')}</select>`;
}

// Kurz für Listen: bezahlt / überfällig / fällig — leer, solange nichts zu zahlen ist
function _payBadge(x) {
  if (x.paid_at) return `<span class="chip" style="color:var(--green);border-color:var(--green-line)" title="${_t('Bezahlt am {date}', { date: fmtD(x.paid_at) })}">✓ ${_t('bezahlt')}</span>`;
  if (!x.due_date) return '';
  const late = x.due_date < _todayIso();
  return `<span class="chip" style="${late ? 'color:var(--red);border-color:var(--red)' : 'color:var(--t3)'}" title="${_t('Fällig am {date}', { date: fmtD(x.due_date) })}">${late ? _t('überfällig') : _t('fällig {date}', { date: fmtD(x.due_date) })}</span>`;
}
// Block im Detail: Datumsfelder zum Ändern, „Bezahlt“ mit einem Klick
function _payBox(kind, x, total) {
  const late = !x.paid_at && x.due_date && x.due_date < _todayIso();
  const f = (field, label, val, type = 'date') => `<label style="display:flex;flex-direction:column;gap:3px;font-size:12px;color:var(--t3)">${label}
    <input type="${type}" class="fi" style="width:auto;min-width:140px" value="${esc(val || '')}" onchange="_savePayment('${kind}',${x.id},'${field}',this.value)"></label>`;
  const state_ = x.paid_at
    ? `<span style="color:var(--green);font-weight:600">${_t('✓ Bezahlt am {date}', { date: fmtD(x.paid_at) })}</span>
       <button class="btn btn-ghost btn-sm" onclick="_savePayment('${kind}',${x.id},'paid_at','')">${_t('Doch nicht bezahlt')}</button>`
    : `<span style="color:${late ? 'var(--red)' : 'var(--amber)'};font-weight:600">${late ? _t('Überfällig') : _t('Offen')}${total != null ? ' · ' + (kind === 'order' ? fmtPay(total) : fmtCHF(total)) : ''}</span>
       <button class="btn btn-primary btn-sm" onclick="_savePayment('${kind}',${x.id},'paid_at','${_todayIso()}')">${_t('✓ Heute bezahlt')}</button>`;
  return `<div style="padding:10px 12px;background:var(--bg2);border:1px solid ${late ? 'var(--red)' : 'var(--line)'};border-radius:var(--r-sm);margin-bottom:12px">
    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px;font-size:13px">
      <span style="font-weight:600">${kind === 'order' ? _t('Rechnung an Kunde') : _t('Rechnung vom Lieferanten')}</span>${state_}
    </div>
    <div style="display:flex;gap:10px;flex-wrap:wrap">
      ${kind === 'order' ? f('invoice_date', _t('Rechnungsdatum'), x.invoice_date) : f('supplier_invoice_no', _t('Rechnungs-Nr.'), x.supplier_invoice_no, 'text')}
      ${f('due_date', _t('Fällig am'), x.due_date)}
      ${f('paid_at', _t('Bezahlt am'), x.paid_at)}
    </div>
  </div>`;
}
async function _savePayment(kind, id, field, value) {
  try { await api(`/api/${kind === 'order' ? 'orders' : 'purchase-orders'}/${id}/payment`, 'PUT', { [field]: value || null }); }
  catch { return; }
  toast(field === 'paid_at' ? (value ? _t('Als bezahlt markiert') : _t('Wieder offen')) : _t('Gespeichert'), 'ok');
  if (kind === 'order') { openOrderDetail(id); if (state.view === 'orders') renderOrders(); }
  else { openPoDetail(id); if (state.view === 'purchasing') renderPurchasing(); }
}

// Zum Standard-Stundensatz (bill_rate vom Server); ohne Satz nicht auf der Rechnung
function _renderBillableTimeSection(timeEntries, taxRate, discountPct, includeTax, itemsTotal) {
  const billable = timeEntries.filter(e => e.billable);
  if (!billable.length) return '';
  const billableH = billable.filter(e => e.bill_rate > 0).reduce((s,e)=>s+(e.hours||0),0);
  const timeCost = billable.reduce((s,e)=>s+(e.hours||0)*(e.bill_rate||0),0);
  const discAmt = itemsTotal * discountPct / 100;
  const netItems = itemsTotal - discAmt;
  // Der Auftragsrabatt gilt auch für die Arbeitszeit
  const timeDisc = timeCost * discountPct / 100;
  const grandNet = netItems + timeCost - timeDisc;
  const tax = includeTax ? grandNet * taxRate / 100 : 0;
  const grandTotal = grandNet + tax;
  return `<div style="background:var(--bg0);border:1px solid var(--line);border-radius:var(--r);margin-bottom:10px">
    <div style="padding:6px 8px;border-bottom:1px solid var(--line);font-family:var(--mono);font-size:11px;color:var(--t3);text-transform:uppercase;letter-spacing:.5px">${_t('Arbeitszeit (verrechenbar)')}</div>
    <table style="width:100%"><tbody>
      ${billable.map(e => {
        const rate = e.bill_rate > 0 ? e.bill_rate : 0;
        const cost = e.hours * rate;
        return `<tr style="border-bottom:1px solid var(--line)">
          <td style="padding:6px 8px;width:28px"></td>
          <td style="padding:6px 8px;font-size:13px">${esc(e.description||_t('Arbeitszeit'))}
            <div style="font-size:13px;color:var(--t3)">${fmtD(e.date,'')}</div></td>
          <td style="padding:6px 8px;text-align:right;font-family:var(--mono);font-size:13px;white-space:nowrap">${_fmtDur(e.hours)}</td>
          <td style="padding:6px 8px;text-align:right;font-family:var(--mono);font-size:13px;white-space:nowrap">${rate ? fmtCHF(rate) + '/h' : `<span style="color:var(--amber)">${_t('ohne Satz')}</span>`}</td>
          <td style="padding:6px 8px;text-align:right;font-family:var(--mono);font-size:13px">${rate ? fmtCHF(cost) : '—'}</td>
          <td style="padding:6px 8px"></td>
        </tr>`;
      }).join('')}
    </tbody></table>
    <div style="padding:10px 12px;border-top:1px solid var(--line);font-size:13px">
      <div style="display:flex;justify-content:flex-end;gap:24px">
        <div style="text-align:right">
          <div style="color:var(--t3)">${_t('Positionen:')} <span style="font-family:var(--mono)">${fmtCHF(netItems)}</span></div>
          <div style="color:var(--t2)">+ ${_t('Arbeitszeit {time}:', { time: _fmtDur(billableH) })} <span style="font-family:var(--mono)">${fmtCHF(timeCost)}</span></div>
          ${timeDisc > 0 ? `<div style="color:var(--amber)">− ${_t('Rabatt {pct}% auf Arbeitszeit:', { pct: discountPct })} <span style="font-family:var(--mono)">${fmtCHF(timeDisc)}</span></div>` : ''}
          ${includeTax?`<div style="color:var(--t3)">${_t('MwSt. {rate}%:', { rate: taxRate })} <span style="font-family:var(--mono)">${fmtCHF(tax)}</span></div>`:''}
          <div style="font-size:13px;font-weight:600;margin-top:4px;color:var(--green)">${_t('Gesamttotal:')} <span style="font-family:var(--mono)">${fmtPay(grandTotal)}</span></div>
        </div>
      </div>
    </div>
  </div>`;
}

// Inhalt des Tabs „Positionen": Positionen, Arbeitszeit, verrechenbare Zeiten
// und die Knöpfe. Öffnen, Aktualisieren und Verschieben zeigen damit dasselbe.
function _orderPosHtml(o, timeEntries) {
  const id = o.id;
  const items = o.items || [];
  const subtotal = items.reduce((s,i)=>s+(i.quantity*i.unit_price*(1-(i.discount_pct||0)/100)),0);
  const hourlyRate = parseFloat(state.settings?.hourly_rate) || 0;
  const estHours = o.estimated_hours || 0;
  const hoursCost = estHours * hourlyRate;
  const hoursNet = hoursCost * (1 - (o.discount_pct||0) / 100);
  const hoursSection = estHours > 0 ? (() => {
    const discAmt = subtotal * (o.discount_pct||0) / 100;
    const net = subtotal - discAmt;
    // Der Auftragsrabatt gilt auch für die Arbeitszeit
    const grandNet = o.include_hours ? net + hoursNet : net;
    const tax = o.include_tax ? grandNet * (o.tax_rate||0) / 100 : 0;
    const grandTotal = grandNet + tax;
    return `<div style="background:var(--bg0);border:1px solid var(--line);border-radius:var(--r);padding:10px 12px;margin-bottom:10px;font-size:13px">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
        <span style="font-weight:600;color:var(--t2)">${_t('Arbeitszeit')}</span>
        <button class="btn btn-ghost btn-sm" style="font-size:13px" onclick="openOrderModal(${id})">${_t('✏️ Ändern')}</button>
      </div>
      <div style="display:flex;gap:16px;align-items:baseline;flex-wrap:wrap">
        <span style="color:var(--t3)">${fmtN(estHours,2)} h × ${fmtCHF(hourlyRate)}/h</span>
        <span style="font-family:var(--mono);font-weight:600;color:${o.include_hours?'var(--green)':'var(--t3)'}">${fmtCHF(hoursCost)}</span>
        ${(o.discount_pct||0) > 0 ? `<span style="color:var(--amber)">− ${o.discount_pct}% ${_t('Rabatt')} = <span style="font-family:var(--mono)">${fmtCHF(hoursNet)}</span></span>` : ''}
        <span style="font-size:13px;padding:1px 7px;border-radius:10px;background:${o.include_hours?'rgba(110,222,156,.12)':'var(--bg2)'};color:${o.include_hours?'var(--green)':'var(--t3)'}">${o.include_hours?'eingerechnet':_t('nicht eingerechnet')}</span>
      </div>
      ${o.include_hours && items.length ? `<div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--line);display:flex;justify-content:flex-end">
        <div style="text-align:right;font-size:13px;color:var(--t2)">${_t('Gesamttotal inkl. Arbeitszeit:')}
          <span style="font-family:var(--mono);font-weight:700;font-size:13px;color:var(--green);margin-left:8px">${fmtCHF(grandTotal)}</span>
        </div>
      </div>` : ''}
    </div>`;
  })() : '';
  return `
    ${renderLineItems(items, id, o.tax_rate??0, o.discount_pct||0, !!o.include_tax)}
    ${_calcSummaryHtml(o.calc_summary)}
    ${hoursSection}
    ${_renderBillableTimeSection(timeEntries, o.tax_rate??0, o.discount_pct||0, !!o.include_tax, subtotal)}
    <div style="display:flex;gap:6px;margin-top:4px;flex-wrap:wrap">
      <button class="btn btn-ghost btn-sm" onclick="openLineItemModal(${id})">${_t('+ Position')}</button>
      <button class="btn btn-ghost btn-sm" onclick="openDesignModal(${id})" title="${_t('Was zu konstruieren ist, direkt im Auftrag — wenn es kein eigenes Projekt gibt')}">${_t('📐 + Konstruktion')}</button>
      <button class="btn btn-ghost btn-sm" onclick="openBomImport(${id})" title="${_t('Alle Teile einer Baugruppe einzeln kalkulieren und als Positionen übernehmen')}">${_t('📦 Aus BOM kalkulieren')}</button>
    </div>`;
}

// Kosten, Erlös und Marge aller Positionen — nur intern, nie auf einem Beleg.
// Gelb, wenn Positionen unter der Mindestmarge liegen oder keine Kosten kennen.
function _calcSummaryHtml(c) {
  if (!c || !(c.cost > 0)) return '';
  const color = c.margin < 0 ? 'var(--red)' : c.margin_pct == null || c.margin_pct < c.min_margin_pct ? 'var(--amber)' : 'var(--green)';
  const notes = [
    c.below_min > 0 && _t(c.below_min === 1 ? '1 Position unter {pct} % Marge' : '{n} Positionen unter {pct} % Marge', { n: c.below_min, pct: fmtN(c.min_margin_pct, 0) }),
    c.missing > 0 && _t(c.missing === 1 ? '1 Position ohne Kosten' : '{n} Positionen ohne Kosten', { n: c.missing }),
  ].filter(Boolean);
  return `<div style="display:flex;gap:16px;flex-wrap:wrap;align-items:baseline;padding:8px 12px;margin-bottom:10px;font-size:13px;background:var(--bg0);border:1px dashed var(--line2);border-radius:var(--r)"
      title="${_t('Nur intern — erscheint auf keinem Beleg')}">
    <span style="color:var(--t3)">${_t('Kalkulation (intern)')}</span>
    <span>${_t('Kosten')} <span style="font-family:var(--mono)">${fmtCHF(c.cost)}</span></span>
    <span>${_t('Erlös')} <span style="font-family:var(--mono)">${fmtCHF(c.revenue)}</span></span>
    <span>${_t('Marge')} <strong style="font-family:var(--mono);color:${color}">${fmtCHF(c.margin)}${c.margin_pct != null ? ` (${fmtN(c.margin_pct, 0)} %)` : ''}</strong></span>
    ${notes.length ? `<span style="color:var(--amber);font-size:12px">⚠ ${notes.join(' · ')}</span>` : ''}
    ${c.locked ? `<span style="color:var(--t4);font-size:12px">🔒 ${_t('Plan festgehalten')}</span>` : ''}
  </div>`;
}

async function refreshOrderPositionen(orderId) {
  const posDiv = document.getElementById('od-pos');
  if (!posDiv) return;
  const [o, timeEntries] = await Promise.all([
    api(`/api/orders/${orderId}`),
    api(`/api/time-entries?order_id=${orderId}`)
  ]);
  const rec = (state.orders||[]).find(x=>x.id===o.id); if (rec) Object.assign(rec, o);
  state.orderDetail = o;
  posDiv.innerHTML = _orderPosHtml(o, timeEntries);
}

async function openOrderDetail(id) {
  const [o, timeEntries] = await Promise.all([
    api(`/api/orders/${id}`),
    api(`/api/time-entries?order_id=${id}`)
  ]);
  const rec = (state.orders||[]).find(x=>x.id===id); if (rec) Object.assign(rec, o);
  state.orderDetailId = o.id;
  state.orderDetail = o;   // vollständig, mit Positionen — für den Positionsdialog
  _trackRecent('order', o.id, o.title, o.number);
  _pushHistory({ view: 'orders', detailType: 'order', detailId: o.id });
  document.getElementById('dp-title').innerHTML = `<strong>${o.number}</strong>&nbsp;${esc(o.title)}`
    + (o.status === 'QUOTE' ? ` <span class="chip" style="margin-left:6px">${_t('Angebot')}${
      o.valid_until ? ' · ' + _t('gültig bis {date}', { date: fmtD(o.valid_until) }) : ''}</span>` : '')
    + (o.project_id ? ` <span class="chip" style="margin-left:4px;cursor:pointer${o.project_color ? ';border-color:' + esc(o.project_color) + '66;color:' + esc(o.project_color) : ''}"
        title="${_t('Projekt öffnen')}" onclick="_gotoRecord('projects',${o.project_id})">📁 ${esc(o.project_number)}</span>` : '')
    + (o.origin_quote_number && o.origin_quote_number !== o.number
        ? ` <span class="chip" style="margin-left:4px" title="${_t('Ursprüngliche Angebotsnummer')}">${esc(o.origin_quote_number)}</span>` : '');
  document.getElementById('dp-tabs').innerHTML = `
    <button class="tab active" onclick="switchTab(this,'od-pos')">${_t('Positionen')}</button>
    <button class="tab" onclick="switchTab(this,'od-fert');loadOrderProduction(${id})">${_t('Produktion')}${
      (o.deliveries||[]).length ? ` <span class="chip" style="margin-left:5px">${o.deliveries.length}</span>` : ''}</button>
    <button class="tab" onclick="switchTab(this,'od-info')">Details</button>
    <button class="tab" onclick="switchTab(this,'od-time');loadTimeEntries(${id})">${_t('Zeiten')}</button>
    <button class="tab" onclick="switchTab(this,'od-calc');loadOrderPostCalc(${id})">${_t('Nachkalkulation')}</button>
    ${o.changelog ? `<button class="tab" onclick="switchTab(this,'od-log')">${_t('Verlauf')}</button>` : ''}`;
  const hourlyRate = parseFloat(state.settings?.hourly_rate) || 0;
  const estHours = o.estimated_hours || 0;
  const hoursCost = estHours * hourlyRate;
  document.getElementById('dp-body').innerHTML = `
    <div id="od-log" style="display:none">${renderChangelogList(o.changelog)}</div>
    <div id="od-flow" data-keep="1">${_orderFlowHtml(o)}</div>
    <div id="od-pos"><div id="od-pay" data-order="${id}">${o.status === 'INVOICED' || o.paid_at ? _payBox('order', o, o.invoice_total) : ''}</div>${_orderPosHtml(o, timeEntries)}</div>
    <div id="od-fert" style="display:none">
      <div id="od-fert-body"><div style="color:var(--t3);font-size:13px;padding:8px 0">${_t('Wird geladen…')}</div></div>
    </div>
    <div id="od-info" style="display:none">
      <div class="sep-label">${_t('Auftragsdaten')}</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:13px;margin-bottom:12px">
        <div><div class="ps-label">Status</div>${_stSel('order',id,o.status)}</div>
        <div><div class="ps-label">${_t('Kunde')}</div>${o.customer_id
          ? `<a href="#" style="color:var(--blue)" onclick="event.preventDefault();_gotoRecord('customers',${o.customer_id})">${esc(o.customer_name)}</a>`
          : esc(o.customer_name_free) || '—'}</div>
        <div style="grid-column:span 2"><div class="ps-label">${_t('Projekt')}</div>${o.project_id
          ? `<a href="#" style="color:var(--blue)" onclick="event.preventDefault();_gotoRecord('projects',${o.project_id})">${esc(o.project_number)} ${esc(o.project_name)}</a>`
          : `<span style="color:var(--t3)">${_t('keins')}</span>
             <button class="btn btn-ghost btn-sm" style="margin-left:8px" onclick="_projectFromOrder(${id})" title="${_t('Neues Projekt mit Bezeichnung, Kunde und Notizen dieses Auftrags')}">${_t('📁 Projekt anlegen')}</button>`}</div>
        ${o.contact_name ? `<div style="grid-column:span 2"><div class="ps-label">${_t('Ansprechpartner')}</div>${esc(o.contact_name)}</div>` : ''}
        <div><div class="ps-label">${_t('Datum')}</div>${fmtD(o.order_date)}</div>
        <div><div class="ps-label">${_t('Lieferdatum')}</div><span id="od-delivery-date">${fmtD(o.delivery_date)}</span></div>
        <div><div class="ps-label">${_t('MwSt.')}</div>${o.tax_rate??0} % ${o.include_tax?'<span style="color:var(--green);font-size:13px">' + _t('(ausgewiesen)') + '</span>':'<span style="color:var(--t3);font-size:13px">' + _t('(ohne)') + '</span>'}</div>
        ${estHours>0?`<div><div class="ps-label">${_t('Arbeitszeit')}</div>${fmtN(estHours,2)} h × ${fmtCHF(hourlyRate)}/h = <span style="font-family:var(--mono);color:${o.include_hours?'var(--green)':'var(--t3)'}">${fmtCHF(hoursCost)}</span>${o.include_hours?' <span style="color:var(--green);font-size:13px">' + _t('(eingerechnet)') + '</span>':' <span style="color:var(--t3);font-size:13px">' + _t('(nicht eingerechnet)') + '</span>'}</div>`:''}
        ${(o.discount_pct||0)>0?`<div><div class="ps-label">${_t('Gesamtrabatt')}</div>${o.discount_pct} %</div>`:''}
        ${o.payment_terms?`<div style="grid-column:span 2"><div class="ps-label">${_t('Zahlungsbedingungen')}</div>${esc(o.payment_terms)}</div>`:''}
        ${o.notes?`<div style="grid-column:span 2"><div class="ps-label">${_t('Notizen')}</div><span style="color:var(--t2)">${esc(o.notes)}</span></div>`:''}
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <button class="btn btn-ghost btn-sm" onclick="openOrderModal(${id})">${_t('✏️ Bearbeiten')}</button>
        ${o.status === 'QUOTE'
          ? `<button class="btn btn-ghost btn-sm" onclick="generateDoc(${id},'order-quote')">${_t('&#128196; Angebot PDF')}</button>`
          : `<button class="btn btn-ghost btn-sm" onclick="generateDoc(${id},'order')" title="${_t('Auftrag zum Bestätigen an den Kunden — mit Feld für Bestätigung oder Ablehnung')}">${_t('&#128196; Auftrag PDF')}</button>
             <button class="btn btn-ghost btn-sm" onclick="generateDoc(${id},'invoice')">${_t('&#128196; Rechnung PDF')}</button>
             <button class="btn btn-teal btn-sm" onclick="printOrderReceipt(${id})" title="${_t('Quittung mit Preisen und Rabatt auf dem Thermodrucker')}">${_t('🖶 Bon')}</button>`}
        <button class="btn btn-ghost btn-sm" onclick="cloneOrder(${id})">${_t('⧉ Duplizieren')}</button>
        ${o.status === 'QUOTE'
          ? `<button class="btn btn-primary btn-sm" onclick="acceptQuotePhase(${id})">${_t('✓ Angebot angenommen')}</button>
             <button class="btn btn-ghost btn-sm" onclick="declineQuotePhase(${id})">${_t('Abgelehnt')}</button>`
          : `<button class="btn btn-primary btn-sm" onclick="orderToDelivery(${id})">${_t('🔧 Produktionsauftrag anlegen')}</button>
             ${o.status === 'DRAFT' ? `<button class="btn btn-ghost btn-sm" onclick="declineQuotePhase(${id})" title="${_t('Der Kunde hat den Auftrag abgelehnt')}">${_t('Abgelehnt')}</button>` : ''}`}
        ${(o.status==='DRAFT'||o.status==='QUOTE'||o.status==='DECLINED') ? `<button class="btn btn-red btn-sm" onclick="delOrder(${id})">${_t('🗑 Löschen')}</button>` : ''}
      </div>
    </div>
    <div id="od-time" style="display:none">
      <div id="time-entries-list"><div style="color:var(--t3);font-size:13px">${_t('Wird geladen…')}</div></div>
    </div>
    <div id="od-calc" style="display:none">
      <div id="od-calc-body"><div style="color:var(--t3);font-size:13px">${_t('Wird geladen…')}</div></div>
    </div>`;
  _markActiveRow(o.id);
  showDetail();
}

// Auftrag erhalten, jetzt konstruieren: Projekt mit Bezeichnung, Kunde und
// Notizen des Auftrags anlegen, der Auftrag wird damit verknüpft
async function _projectFromOrder(id) {
  const o = await api(`/api/orders/${id}`);
  openNewProjectModal({ name: o.title, description: o.notes || '', customerId: o.customer_id,
    customerFree: o.customer_id ? null : o.customer_name_free, orderId: o.id });
}

async function orderToDelivery(orderId) {
  const [timeEntries, ord] = await Promise.all([api(`/api/time-entries?order_id=${orderId}`), api(`/api/orders/${orderId}`).catch(() => null)]);
  const stockLot = (ord?.deliveries || []).some(d => d.from_stock);
  const billable = timeEntries.filter(e => e.billable);
  const billableH = billable.reduce((s,e)=>s+(e.hours||0),0);
  const billableAmt = billable.reduce((s,e)=>s+(e.hours||0)*(e.bill_rate||0),0);
  _showDynModal(`<div class="modal" style="max-width:400px">
    <div class="modal-head"><div class="modal-title">${_t('Produktionsauftrag anlegen')}</div>
      <button class="btn btn-icon btn-ghost" onclick="_hideDynModal()">✕</button></div>
    <div class="modal-body" style="display:flex;flex-direction:column;gap:12px">
      <div style="font-size:13px;color:var(--t2)">${stockLot ? _t('Alle Positionen des Auftrags werden übernommen — ohne die aus dem Lager.') : _t('Alle Positionen des Auftrags werden übernommen.')}</div>
      ${billable.length ? `<label style="display:flex;align-items:flex-start;gap:10px;cursor:pointer;padding:10px 12px;background:var(--bg2);border:1px solid var(--line);border-radius:var(--r)">
        <input type="checkbox" id="dtd-include-time" checked style="width:15px;height:15px;margin-top:1px;cursor:pointer;accent-color:var(--blue);flex-shrink:0">
        <div>
          <div style="font-size:13px;font-weight:500;color:var(--t1)">${_t('Verrechenbare Zeiten übernehmen')}</div>
          <div style="font-size:13px;color:var(--t3);margin-top:2px">${_t('{n} Einträge', { n: billable.length })} · ${_fmtDur(billableH)}${billableAmt>0?' · '+fmtCHF(billableAmt):''}</div>
        </div>
      </label>` : `<div style="font-size:13px;color:var(--t3);padding:8px 0">${_t('Keine verrechenbaren Zeiteinträge vorhanden.')}</div>`}
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Abbrechen')}</button>
      <button class="btn btn-primary" onclick="_doCreateDelivery(${orderId})">${_t('🚚 Erstellen')}</button>
    </div>
  </div>`);
}

async function _doCreateDelivery(orderId) {
  const cb = document.getElementById('dtd-include-time');
  const include_time = cb ? cb.checked : false;
  _hideDynModal();
  const d = await api(`/api/orders/${orderId}/to-delivery`, 'POST', { include_time });
  toast(_t('Produktionsauftrag {number} angelegt', { number: d.number }), 'ok');
  // Wurde die Fertigung aus dem Auftrag heraus gestartet, dort bleiben —
  // der Wechsel in die Produktionsliste war genau der stoerende Schritt.
  _fertLos[orderId] = d.id;
  if (refreshOrderProductionIfOpen()) return;
  await renderDeliveries();
  openDeliveryDetail(d.id);
}


// ── ABLAUF DES AUFTRAGS ───────────────────────────────────────
// Oben im Auftrag: wo er steht (Angebot › Bestätigt › In Produktion ›
// Hergestellt › Geliefert › Fakturiert › Bezahlt) und ein Knopf für genau den
// nächsten Schritt. Die Produktion zählt über alle Produktionsaufträge: der
// langsamste bestimmt, wie weit der Auftrag ist.
const _FLOW_STEPS = [_t('Angebot'), _t('Bestätigt'), _t('In Produktion'), _t('Hergestellt'), _t('Geliefert'), _t('Fakturiert'), _t('Bezahlt')];
const _PROD_RANK_FE = { DRAFT: 0, PRODUCTION: 1, READY: 2, DELIVERED: 3 };
function _orderFlow(o) {
  const lose = o.deliveries || [];
  const ranks = lose.map(d => _PROD_RANK_FE[d.status] ?? 0);
  const minR = ranks.length ? Math.min(...ranks) : -1;
  const made = ranks.filter(r => r >= 2).length;
  const noProd = !lose.length;
  // done: letzter erledigter Schritt, cur: der laufende; skip: übersprungene
  const skip = new Set();
  if (!o.origin_quote_number && o.status !== 'QUOTE') skip.add(0);
  let done = -1, cur = 0, next = null, note = '';
  const id = o.id;
  if (o.status === 'QUOTE') { cur = 0; next = [_t('✓ Angebot angenommen'), `acceptQuotePhase(${id})`]; }
  else if (o.status === 'DRAFT') { done = 0; cur = 1; next = [_t('✓ Auftrag bestätigen'), `_orderSetStatus(${id},'CONFIRMED')`]; }
  else if (o.status === 'CONFIRMED') {
    done = 1; cur = 2;
    const cnt = _orderCounts(o);
    if (noProd && cnt.items && !cnt.prodItems) { cur = 4; skip.add(2); skip.add(3); next = [_t('🚚 Liefern'), `_orderSetStatus(${id},'DELIVERED')`]; }
    else if (noProd) next = [_t('🔧 Produktionsauftrag anlegen'), `orderToDelivery(${id})`];
    else if (minR === 0 && Math.max(...ranks) === 0) { next = [_t('▶ Produktion starten'), `_orderProdStatus(${id},'PRODUCTION')`]; note = _t('geplant'); }
    else if (minR < 2) { next = [_t('✓ Hergestellt'), `_orderProdStatus(${id},'READY')`]; note = lose.length > 1 ? _t('{n} von {total} hergestellt', { n: made, total: lose.length }) : _t('läuft'); }
    else { done = 3; cur = 4; next = [_t('🚚 Liefern'), `_orderSetStatus(${id},'DELIVERED')`]; }
  }
  else if (o.status === 'DELIVERED') { done = 4; cur = 5; next = [_t('📄 Rechnung erstellen'), `generateDoc(${id},'invoice')`]; }
  else if (o.status === 'INVOICED') {
    if (o.paid_at) { done = 6; cur = 7; }
    else { done = 5; cur = 6; next = [_t('✓ Bezahlt'), `_savePayment('order',${id},'paid_at','${_todayIso()}')`]; }
  }
  if (noProd && done >= 4) { skip.add(2); skip.add(3); }
  // Alles aus dem Lager: nie in Produktion gewesen, aber hergestellt
  if (lose.length && lose.every(d => d.from_stock) && done >= 3) skip.add(2);
  return { done, cur, next, note, skip };
}
// Was im Auftrag steht — aus den Positionen (Detail) oder den Zahlen der Liste.
// Ohne Angabe (z. B. im Dashboard) gilt: es gibt etwas zu fertigen.
function _orderCounts(o) {
  if (o.items) return {
    items: o.items.length,
    prodItems: o.items.filter(i => i.kind !== 'design' && !i.skip_production).length,
    designOpen: o.items.filter(i => i.kind === 'design' && !i.done_at).length,
    missing: (o.missing_in_production || []).length,
  };
  return { items: o.item_count ?? 1, prodItems: o.prod_items ?? 1, designOpen: o.design_open || 0, missing: o.missing_prod || 0 };
}
// Für die Auftragsliste: was als Nächstes ansteht, kurz. tone: '' = du bist dran,
// 'wait' = wartet auf andere, 'warn' = braucht Aufmerksamkeit, 'late' = überfällig.
// extra: Hinweise darunter (fehlt in der Produktion, Konstruktion offen).
function _orderNext(o, today = _todayIso()) {
  const c = _orderCounts(o), lose = o.deliveries || [], extra = [];
  const r = (label, note = '', tone = '') => ({ label, note, tone, extra });
  if (o.status === 'CONFIRMED' && lose.length && c.missing)
    extra.push(_t(c.missing === 1 ? '⚠ 1 Position fehlt in der Produktion' : '⚠ {n} Positionen fehlen in der Produktion', { n: c.missing }));
  // offene Konstruktion als Hinweis — ausser sie ist selbst der nächste Schritt
  if (['DRAFT', 'CONFIRMED'].includes(o.status) && c.designOpen && !(o.status === 'CONFIRMED' && !lose.length))
    extra.push(_t(c.designOpen === 1 ? '📐 1 Konstruktion offen' : '📐 {n} Konstruktionen offen', { n: c.designOpen }));
  switch (o.status) {
    case 'QUOTE':
      return o.valid_until && o.valid_until < today ? r(_t('Nachfassen'), _t('Angebot abgelaufen'), 'warn') : r(_t('Zusage abwarten'), '', 'wait');
    case 'DRAFT':
      return c.items ? r(_t('✓ Auftrag bestätigen')) : r(_t('Positionen erfassen'), '', 'warn');
    case 'CONFIRMED': {
      if (!c.items) return r(_t('Positionen erfassen'), '', 'warn');
      if (!lose.length && c.designOpen) return r(_t('📐 Konstruieren'), _t(c.designOpen === 1 ? '1 Position offen' : '{n} Positionen offen', { n: c.designOpen }));
      if (!lose.length) return c.prodItems ? r(_t('🔧 Produktion anlegen')) : r(_t('🚚 Liefern'), _t('nichts zu produzieren'));
      const ranks = lose.map(d => _PROD_RANK_FE[d.status] ?? 0), minR = Math.min(...ranks);
      if (Math.max(...ranks) === 0) return r(_t('▶ Produktion starten'), _t('geplant'));
      if (minR < 2) {
        const made = ranks.filter(x => x >= 2).length;
        return r(_t('⚙ In Produktion'), lose.length > 1 ? _t('{n} von {total} hergestellt', { n: made, total: lose.length }) : '', 'wait');
      }
      return r(_t('🚚 Liefern'), lose.every(d => d.from_stock) ? _t('aus dem Lager') : _t('hergestellt'));
    }
    case 'DELIVERED': return r(_t('📄 Rechnung stellen'));
    case 'INVOICED':
      if (o.paid_at) return r(_t('✓ Erledigt'), '', 'wait');
      return o.due_date && o.due_date < today ? r(_t('Zahlung mahnen'), '', 'late') : r(_t('Zahlung abwarten'), '', 'wait');
    default: return null;
  }
}
function _orderNextHtml(o, today) {
  const n = _orderNext(o, today);
  if (!n) return '<span style="color:var(--t4)">—</span>';
  const col = { '': 'var(--blue)', wait: 'var(--t3)', warn: 'var(--amber)', late: 'var(--red)' }[n.tone];
  return `<span style="color:${col};font-weight:${n.tone === 'wait' ? 400 : 500};white-space:nowrap">${esc(n.label)}</span>`
    + (n.note ? `<div style="font-size:11px;color:var(--t4)">${esc(n.note)}</div>` : '')
    + n.extra.map(x => `<div style="font-size:11px;color:var(--amber)">${esc(x)}</div>`).join('');
}
function _orderFlowHtml(o) {
  if (o.status === 'DECLINED' || o.status === 'CANCELLED') {
    return `<div style="font-size:13px;color:var(--t3);padding:8px 11px;background:var(--bg2);border:1px solid var(--line);border-radius:var(--r-sm);margin-bottom:12px">
      ${esc(ORDER_ST_LABEL[o.status])} — ${_t('dieser Auftrag läuft nicht weiter.')}</div>`;
  }
  const f = _orderFlow(o);
  const step = (label, i) => {
    const isSkip = f.skip.has(i), isDone = !isSkip && i <= f.done, isCur = i === f.cur;
    const col = isDone ? 'var(--green)' : isCur ? 'var(--blue)' : 'var(--t4)';
    return `<span style="display:inline-flex;align-items:center;gap:4px;font-size:12.5px;white-space:nowrap;color:${col};${isCur ? 'font-weight:600' : ''}${isSkip ? ';opacity:.5;text-decoration:line-through' : ''}"
        title="${isSkip ? _t('übersprungen') : isDone ? _t('erledigt') : isCur ? _t('jetzt') : ''}">
      <span style="display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:50%;font-size:10px;border:1.5px solid ${col};${isDone ? 'background:var(--green);color:var(--bg0)' : ''}">${isDone ? '✓' : i + 1}</span>
      ${esc(label)}${isCur && f.note ? ` <span style="font-weight:400;color:var(--t3)">(${esc(f.note)})</span>` : ''}</span>`;
  };
  const missing = o.missing_in_production || [];
  const qtyOff = o.quantity_mismatch || [];
  return `<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:9px 11px;background:var(--bg2);border:1px solid var(--line);border-radius:var(--r-sm);margin-bottom:12px">
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;flex:1;min-width:0">
        ${_FLOW_STEPS.map((l, i) => step(l, i)).join('<span style="color:var(--t4);font-size:11px">›</span>')}
      </div>
      ${f.next ? `<button class="btn btn-primary btn-sm" onclick="${f.next[1]}" title="${_t('Nächster Schritt')}">${f.next[0]}</button>`
        : f.done >= 6 ? `<span style="font-size:13px;color:var(--green);font-weight:600">${_t('✓ Abgeschlossen')}</span>` : ''}
    </div>
    ${missing.length ? `<div style="font-size:12.5px;color:var(--amber);margin:-6px 0 12px 2px">⚠ ${_t(missing.length === 1 ? '1 Position fehlt in der Produktion' : '{n} Positionen fehlen in der Produktion', { n: missing.length })} —
      <a href="#" style="color:var(--blue)" onclick="event.preventDefault();document.querySelector('#dp-tabs button[onclick*=&quot;od-fert&quot;]')?.click()">${_t('ansehen')}</a></div>` : ''}
    ${qtyOff.length ? `<div style="font-size:12.5px;color:var(--amber);margin:-6px 0 12px 2px">⚠ ${_t(qtyOff.length === 1 ? '1 Menge weicht von der Produktion ab' : '{n} Mengen weichen von der Produktion ab', { n: qtyOff.length })} —
      <a href="#" style="color:var(--blue)" onclick="event.preventDefault();document.querySelector('#dp-tabs button[onclick*=&quot;od-fert&quot;]')?.click()">${_t('ansehen')}</a></div>` : ''}`;
}
function _renderOrderFlow(o) {
  const el = document.getElementById('od-flow');
  if (el && state.orderDetailId === o.id) el.innerHTML = _orderFlowHtml(o);
}
// Status des Auftrags aus dem Ablauf heraus; Geliefert nimmt die Produktion mit
async function _orderSetStatus(id, status) {
  let r;
  try { r = await api(`/api/orders/${id}/status`, 'PUT', { status }); } catch { return; }
  const rec = (state.orders || []).find(x => x.id === id);
  if (rec) rec.status = status;
  toast(_t('Status: {status}', { status: ORDER_ST_LABEL[status] || status }), 'ok');
  if (r?.deliveries_delivered?.length) _afterOrderDelivered(r.deliveries_delivered);
  if (state.view === 'orders') renderOrders();
  openOrderDetail(id);
  loadStats();
}
// Produktion des Auftrags weiterschalten (alle seine Produktionsaufträge)
async function _orderProdStatus(id, status) {
  let r;
  try { r = await api(`/api/orders/${id}/production-status`, 'POST', { status }); } catch { return; }
  toast(r.changed.length === 1 ? _t('{number}: {status}', { number: r.changed[0].number, status: DELIVERY_ST_LABEL[status] })
    : _t('{n} Produktionsaufträge: {status}', { n: r.changed.length, status: DELIVERY_ST_LABEL[status] }), 'ok');
  if (!refreshOrderProductionIfOpen()) openOrderDetail(id);
}

// ── ANGEBOTSPHASE ─────────────────────────────────────────────
// Ein Angebot ist die erste Phase eines Auftrags. Angenommen heisst: weiter
// zu "Bestätigt" — ohne neuen Datensatz und ohne Nummernwechsel.
async function acceptQuotePhase(orderId) {
  try {
    await api(`/api/orders/${orderId}/status`, 'PUT', { status: 'CONFIRMED' });
    toast(_t('Angebot angenommen'), 'ok');
    const rec = (state.orders||[]).find(x => x.id === orderId);
    if (rec) rec.status = 'CONFIRMED';
    await renderOrders();
    openOrderDetail(orderId);
    loadStats();
  } catch { toast(_t('Status konnte nicht gesetzt werden'), 'err'); }
}

async function declineQuotePhase(orderId) {
  try {
    await api(`/api/orders/${orderId}/status`, 'PUT', { status: 'DECLINED' });
    toast(_t('Als abgelehnt markiert'), 'ok');
    const rec = (state.orders||[]).find(x => x.id === orderId);
    if (rec) rec.status = 'DECLINED';
    await renderOrders();
    openOrderDetail(orderId);
    loadStats();
  } catch { toast(_t('Status konnte nicht gesetzt werden'), 'err'); }
}

// ── PRODUKTION IM AUFTRAG ─────────────────────────────────────
// Der Produktionsauftrag bleibt ein eigener Datensatz (Belege und Historie
// laufen weiter), wird aber hier bearbeitet. Kein Wechsel in die
// Produktionsliste mehr. Mehrere Produktionsaufträge (Teillieferungen)
// erscheinen als Unterreiter.
let _fertLos = {};   // orderId -> gewähltes Los

// ── NACHKALKULATION ─────────────────────────────────────────
// Erlös netto gegen die Kosten, geplant und effektiv: Produktion (effektive
// Werte, sonst ihr Plan), Konstruktionszeit, am Auftrag gebuchte Zeit.
const _PC_SOURCE = {
  actual:     { label: _k('effektiv'),        cls: 'pc-src-act' },
  partial:    { label: _k('teils effektiv'),  cls: 'pc-src-part' },
  production: { label: _k('Plan Produktion'), cls: 'pc-src-plan' },
  plan:       { label: _k('Plan'),            cls: 'pc-src-plan' },
  none:       { label: _k('keine Kosten'),    cls: 'pc-src-none' },
};
const _pcMoney = v => v == null ? '<span style="color:var(--t4)">—</span>' : fmtCHF(v);
function _pcMarginHtml(rev, cost) {
  if (cost == null || !(rev > 0)) return '<span style="color:var(--t4)">—</span>';
  const m = rev - cost, pct = m / rev * 100;
  const cls = m < 0 ? 'pc-neg' : pct < 15 ? 'pc-low' : 'pc-ok';
  return `<span class="${cls}">${fmtCHF(m)}</span> <span class="pc-pct">${fmtN(pct, 0)}%</span>`;
}

async function loadOrderPostCalc(orderId) {
  const host = document.getElementById('od-calc-body');
  if (!host) return;
  let c;
  try { c = await api(`/api/orders/${orderId}/post-calc`); }
  catch { host.innerHTML = '<div style="color:var(--red);font-size:13px">' + _t('Konnte nicht geladen werden.') + '</div>'; return; }
  host.innerHTML = _postCalcHtml(c);
}

function _postCalcHtml(c) {
  const src = k => { const s = _PC_SOURCE[k] || _PC_SOURCE.none; return `<span class="pc-src ${s.cls}">${_t(s.label)}</span>`; };
  const rows = [];
  for (const l of c.lines) {
    const sub = [l.item_number && `<span style="font-family:var(--mono)">${esc(l.item_number)}</span>`,
      `${fmtN(l.quantity, 0)} ${_unit(l.unit)}`,
      l.deliveries.length && _t('Produktion {list}', { list: l.deliveries.map(esc).join(', ') }),
      l.extra && _t('nur in der Produktion')].filter(Boolean).join(' · ');
    rows.push(`<tr><td>${esc(l.description)}<div class="pc-sub">${sub}</div></td>
      <td>${l.extra ? '<span style="color:var(--t4)">—</span>' : fmtCHF(l.revenue)}</td><td>${_pcMoney(l.plan)}</td>
      <td>${_pcMoney(l.actual)}<div>${src(l.source)}</div></td><td>${l.extra ? '' : _pcMarginHtml(l.revenue, l.actual)}</td></tr>`);
  }
  for (const d of c.design) {
    const sub = [_t('Soll {h} h', { h: fmtN(d.plan_h, 2) }),
      d.actual_h != null ? _t('Ist {h} h', { h: fmtN(d.actual_h, 2) }) : _t('keine Zeit verknüpft'),
      !d.billable && _t('nicht verrechnet')].filter(Boolean).join(' · ');
    rows.push(`<tr><td>📐 ${esc(d.description)}<div class="pc-sub">${sub}</div></td>
      <td>${d.billable ? fmtCHF(d.revenue) : '<span style="color:var(--t4)">—</span>'}</td><td>${_pcMoney(d.plan)}</td>
      <td>${_pcMoney(d.actual)}<div>${src(d.source)}</div></td>
      <td>${d.billable ? _pcMarginHtml(d.revenue, d.actual) : ''}</td></tr>`);
  }
  const t = c.time;
  if (t.plan_h > 0 || t.actual_h > 0 || c.revenue_work > 0) {
    const sub = [t.plan_h > 0 && _t('geschätzt {h} h', { h: fmtN(t.plan_h, 2) }), _t('gebucht {h} h', { h: fmtN(t.actual_h, 2) })].filter(Boolean).join(' · ');
    rows.push(`<tr><td>⏱ ${_t('Arbeitszeit am Auftrag')}<div class="pc-sub">${sub}</div></td>
      <td>${c.revenue_work > 0 ? fmtCHF(c.revenue_work) : '<span style="color:var(--t4)">—</span>'}</td><td>${_pcMoney(t.plan)}</td>
      <td>${_pcMoney(t.actual)}<div>${src(t.actual_h > 0 ? 'actual' : 'none')}</div></td><td></td></tr>`);
  }
  const hints = [
    !c.final && _t('Vorläufig: Der Auftrag ist noch nicht geliefert. Wo noch nichts effektiv erfasst ist, zählt der Plan.'),
    c.no_rate && _t('Kein Standard-Stundensatz (Einstellungen) — Arbeitszeit ist ohne Kosten gerechnet.'),
    c.double_work && _t('Arbeitszeit ist in der Produktion und als Zeit am Auftrag erfasst. Beides zählt — dieselbe Arbeit nicht doppelt erfassen.'),
    c.lines.some(l => l.source === 'none') && _t('Positionen ohne Kosten: Material, Drucker oder Zeit in der Position bzw. in der Produktion eintragen.'),
    (t.unpriced_h > 0 || c.design.some(d => d.unpriced_h > 0)) && _t('Ein Teil der Zeit hat keinen Stundensatz und zählt ohne Kosten.'),
  ].filter(Boolean);
  const stat = (label, val, plan, extra = '') => `<div class="pc-stat"><div class="pc-stat-l">${label}</div>
    <div class="pc-stat-v">${val}</div><div class="pc-stat-p">${plan}${extra}</div></div>`;
  const mCls = c.margin < 0 ? 'pc-neg' : c.margin_pct != null && c.margin_pct < 15 ? 'pc-low' : 'pc-ok';
  return `<div class="pc-stats">
      ${stat(_t('Erlös netto'), fmtCHF(c.revenue), _t('ohne MwSt., nach Rabatt'))}
      ${stat(_t('Kosten'), fmtCHF(c.actual_cost), _t('Plan {price}', { price: fmtCHF(c.plan_cost) }))}
      ${stat(_t('Marge'), `<span class="${mCls}">${fmtCHF(c.margin)}</span>${c.margin_pct != null ? ` <span class="pc-pct">${fmtN(c.margin_pct, 0)}%</span>` : ''}`,
        _t('Plan {price}', { price: fmtCHF(c.plan_margin) }) + (c.plan_margin_pct != null ? ` · ${fmtN(c.plan_margin_pct, 0)}%` : ''))}
    </div>
    ${hints.map(h => `<div class="pc-hint">${h}</div>`).join('')}
    ${rows.length ? `<table class="pc-tbl">
      <thead><tr><th>${_t('Position')}</th><th>${_t('Erlös')}</th><th>${_t('Kosten Plan')}</th><th>${_t('Kosten Ist')}</th><th>${_t('Marge')}</th></tr></thead>
      <tbody>${rows.join('')}</tbody>
      <tfoot><tr><td>${_t('Total')}</td><td>${fmtCHF(c.revenue)}</td><td>${fmtCHF(c.plan_cost)}</td><td>${fmtCHF(c.actual_cost)}</td>
        <td>${_pcMarginHtml(c.revenue, c.actual_cost)}</td></tr></tfoot>
    </table>` : `<div style="color:var(--t3);font-size:13px">${_t('Noch keine Positionen')}</div>`}
    <div class="pc-foot">${_t('Marge in % vom Erlös. Material zum letzten Einkaufspreis, Zeit zum Satz der Person, sonst zum Standard-Stundensatz.')}</div>`;
}

async function loadOrderProduction(orderId, losId) {
  const host = document.getElementById('od-fert-body');
  if (!host) return;
  let o;
  try { o = await api(`/api/orders/${orderId}`); }
  catch { host.innerHTML = '<div style="color:var(--red);font-size:13px">' + _t('Konnte nicht geladen werden.') + '</div>'; return; }

  const lose = o.deliveries || [];
  _renderOrderFlow(o);   // Fortschritt oben nachführen (Status der Produktion)
  // Zaehler im Reiter nachfuehren — so bleibt der Tab aktiv und die Seite
  // muss nicht neu aufgebaut werden.
  const tabBtn = document.querySelector('#dp-tabs button[onclick*="od-fert"]');
  if (tabBtn) tabBtn.innerHTML = _t('Produktion')
    + (lose.length ? ` <span class="chip" style="margin-left:5px">${lose.length}</span>` : '');

  if (!lose.length) {
    host.innerHTML = `<div class="empty" style="padding:28px 16px">
      <div class="empty-text">${_t('Noch kein Produktionsauftrag')}</div>
      <div style="font-size:13px;color:var(--t3);margin:6px 0 14px">
        ${_t('Die Positionen des Auftrags werden übernommen. Der Auftrag wird dabei bestätigt.')}
      </div>
      <button class="btn btn-primary btn-sm" onclick="orderToDelivery(${orderId})">${_t('🔧 Produktion starten')}</button>
    </div>`;
    return;
  }

  const current = lose.find(l => l.id === (losId || _fertLos[orderId])) || lose[0];
  _fertLos[orderId] = current.id;
  const d = await api(`/api/deliveries/${current.id}`).catch(() => null);
  if (!d) { host.innerHTML = '<div style="color:var(--red);font-size:13px">' + _t('Produktionsauftrag konnte nicht geladen werden.') + '</div>'; return; }

  const losTabs = lose.length > 1 ? `
    <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:12px">
      ${lose.map(l => `<button class="btn btn-sm ${l.id === current.id ? 'btn-primary' : 'btn-ghost'}"
        onclick="loadOrderProduction(${orderId},${l.id})">${esc(l.number)}
        <span style="opacity:.7;margin-left:4px">${l.item_count || 0}</span></button>`).join('')}
      <button class="btn btn-ghost btn-sm" onclick="orderToDelivery(${orderId})" title="${_t('Weiterer Produktionsauftrag (Teillieferung)')}">＋</button>
    </div>` : '';

  host.innerHTML = `
    ${losTabs}
    ${_missingInProductionHtml(o, d)}
    ${_qtyMismatchHtml(o)}
    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:9px 11px;background:var(--bg2);border:1px solid var(--line);border-radius:var(--r-sm);margin-bottom:12px">
      <span style="font-family:var(--mono);font-size:13px;color:var(--blue)">${esc(d.number)}</span>
      ${_stSel('delivery', d.id, d.status)}
      ${d.delivery_date ? `<span style="font-size:13px;color:var(--t3)">${_t('Liefertermin {date}', { date: fmtD(d.delivery_date) })}</span>` : ''}
      ${d.from_stock ? '<span class="chip" title="' + _t('Aus dem Lager abgebucht, ohne Produktion') + '">' + _t('📦 Aus Lager') + '</span>'
        : d.material_consumed ? '<span class="chip" style="color:var(--green);border-color:var(--green-line)">' + _t('Material abgebucht') + '</span>' : ''}
      <div style="margin-left:auto;display:flex;gap:6px;flex-wrap:wrap">
        <button class="btn btn-ghost btn-sm" onclick="generateDeliveryDoc(${d.id})">${_t('&#128196; Lieferschein')}</button>
        <button class="btn btn-ghost btn-sm" onclick="openPrintFiles(${d.id})" title="${_t('Dateien aller Teile zum Drucken in einen Ordner kopieren')}">${_t('📂 Druckdateien')}</button>
        <button class="btn btn-ghost btn-sm" onclick="openDeliveryModal(${d.id})">${_t('✏️ Kopfdaten')}</button>
        ${lose.length === 1 ? `<button class="btn btn-ghost btn-sm" onclick="orderToDelivery(${orderId})" title="${_t('Weiterer Produktionsauftrag (Teillieferung)')}">${_t('＋ Produktionsauftrag')}</button>` : ''}
      </div>
    </div>
    <div id="dd-pos">
      ${renderDeliveryItems(d.items || [], d.id, d.status === 'DELIVERED')}
      <button class="btn btn-ghost btn-sm" style="margin-top:8px" onclick="openDeliveryItemModal(${d.id})">${_t('+ Position')}</button>
    </div>`;
}

// Nach Änderungen an einem Los den Tab neu zeichnen, falls er offen ist.
// Positionen des Auftrags, die in keinem Produktionsauftrag stehen (nach dem
// Anlegen hinzugefügt): übernehmen, als eigener Produktionsauftrag, oder als
// „nicht in die Produktion“ abhaken (Versand, Montage …) — dann ist Ruhe
function _missingInProductionHtml(o, d) {
  const m = o.missing_in_production || [];
  if (!m.length) return '';
  const ids = JSON.stringify(m.map(x => x.id));
  const open = d.status !== 'DELIVERED';
  return `<div style="padding:10px 12px;background:var(--amber-soft);border:1px solid var(--amber-line);border-radius:var(--r-sm);margin-bottom:12px;font-size:13px">
    <div style="font-weight:600;color:var(--amber);margin-bottom:4px">⚠ ${_t(m.length === 1 ? '1 Position des Auftrags fehlt in der Produktion' : '{n} Positionen des Auftrags fehlen in der Produktion', { n: m.length })}</div>
    <div style="color:var(--t2);margin-bottom:8px">${m.map(x => `${esc(x.description)} <span style="color:var(--t3)">· ${fmtN(x.quantity, 2).replace(/\.00$/, '')} ${esc(_unit(x.unit))}</span>`).join('<br>')}</div>
    <div style="display:flex;gap:6px;flex-wrap:wrap">
      ${open ? `<button class="btn btn-primary btn-sm" onclick='_takeMissing(${o.id},${d.id},${ids})'>${_t('⬇ In {number} übernehmen', { number: esc(d.number) })}</button>` : ''}
      <button class="btn btn-ghost btn-sm" onclick='_missingAsNewDelivery(${o.id},${ids})'>${_t('＋ Als eigener Produktionsauftrag')}</button>
      <button class="btn btn-ghost btn-sm" onclick='_skipMissing(${o.id},${ids})' title="${_t('Z. B. Versand oder Montage — der Hinweis erscheint für diese Positionen nicht mehr')}">${_t('Nicht in die Produktion')}</button>
    </div>
  </div>`;
}
// Menge im Auftrag ≠ Menge in der Produktion (z. B. vor dem automatischen
// Mitnehmen geändert, oder die Produktion war schon geliefert)
const _QTY_BLOCKED = {
  delivered: _k('der Produktionsauftrag ist schon geliefert'),
  consumed: _k('das Material ist schon abgebucht'),
  from_stock: _k('die Position kam aus dem Lager'),
  too_small: _k('die offene Produktionsposition ist dafür zu klein'),
  none: _k('keine verknüpfte Produktionsposition'),
};
function _qtyBlockedText(reason) { return _t(_QTY_BLOCKED[reason] || _QTY_BLOCKED.none); }
function _qtyMismatchHtml(o) {
  const m = o.quantity_mismatch || [];
  if (!m.length) return '';
  const ids = JSON.stringify(m.filter(x => x.can_sync).map(x => x.id));
  const num = v => fmtN(v, 2).replace(/\.00$/, '');
  return `<div style="padding:10px 12px;background:var(--amber-soft);border:1px solid var(--amber-line);border-radius:var(--r-sm);margin-bottom:12px;font-size:13px">
    <div style="font-weight:600;color:var(--amber);margin-bottom:4px">⚠ ${_t(m.length === 1 ? '1 Menge weicht von der Produktion ab' : '{n} Mengen weichen von der Produktion ab', { n: m.length })}</div>
    <div style="color:var(--t2);margin-bottom:8px;line-height:1.6">${m.map(x => `${esc(x.description)} <span style="color:var(--t3)">· ${_t('Auftrag')} ${num(x.quantity)} · ${_t('Produktion')} ${num(x.in_production)} ${esc(_unit(x.unit))}</span>${
      x.can_sync ? '' : ` <span style="color:var(--t4)">— ${esc(_qtyBlockedText(x.blocked))}</span>`}`).join('<br>')}</div>
    ${m.some(x => x.can_sync) ? `<button class="btn btn-primary btn-sm" onclick='_syncQuantities(${o.id},${ids})'>${_t('Menge übernehmen')}</button>` : ''}
  </div>`;
}
async function _syncQuantities(orderId, ids) {
  let r;
  try { r = await api(`/api/orders/${orderId}/sync-quantities`, 'POST', { order_item_ids: ids }); } catch { return; }
  for (const q of r.synced) toast(_t('Menge in {number}: {from} → {to}', { number: q.number, from: fmtN(q.from, 0), to: fmtN(q.to, 0) }), 'ok');
  for (const b of r.blocked) toast(_t('Menge nicht in {number} übernommen: {why}', { number: b.number, why: _qtyBlockedText(b.reason) }), 'err');
  loadOrderProduction(orderId);
}
async function _takeMissing(orderId, deliveryId, ids) {
  try { await api(`/api/deliveries/${deliveryId}/take-order-items`, 'POST', { order_item_ids: ids }); } catch { return; }
  toast(_t(ids.length === 1 ? '1 Position übernommen' : '{n} Positionen übernommen', { n: ids.length }), 'ok');
  loadOrderProduction(orderId, deliveryId);
}
async function _missingAsNewDelivery(orderId, ids) {
  let d;
  try { d = await api(`/api/orders/${orderId}/to-delivery`, 'POST', { order_item_ids: ids }); } catch { return; }
  toast(_t('Produktionsauftrag {number} angelegt', { number: d.number }), 'ok');
  _fertLos[orderId] = d.id;
  loadOrderProduction(orderId, d.id);
}
async function _skipMissing(orderId, ids) {
  try { await api(`/api/orders/${orderId}/skip-production`, 'POST', { order_item_ids: ids }); } catch { return; }
  toast(_t('Erledigt — diese Positionen gehören nicht in die Produktion'), 'ok');
  loadOrderProduction(orderId);
}

function refreshOrderProductionIfOpen() {
  const pane = document.getElementById('od-fert');
  if (!pane || pane.style.display === 'none') return false;
  const id = state.orderDetailId;
  if (!id) return false;
  loadOrderProduction(id);
  return true;
}

// ── SUCHE ─────────────────────────────────────────────────────
// Die Klassifizierung ist ein echter Filter: ein Klick auf einen Chip zeigt
// nur Items dieser Klassifizierung (auch ohne Suchwort), ein zweiter Klick hebt
// ihn auf. Die Zahl am Chip gilt für das aktuelle Suchwort. Mehrere Wörter
// müssen alle vorkommen („Halter PETG").
let _searchClass = '';
let searchTimer;
let _searchSeq = 0;

function renderSearchView() {
  setLeftHeader(_t('Suche'), '');
  setLeftBody(`
    <div id="search-chips" style="padding:12px 0 8px;display:flex;flex-wrap:wrap;gap:6px;align-items:center;border-bottom:1px solid var(--line);margin-bottom:12px"></div>
    <div id="search-results"><div style="padding:20px;text-align:center;color:var(--t3)">${_t('Suchbegriff oben eingeben oder eine Klassifizierung wählen …')}</div></div>`);
  _runSearch(document.getElementById('globalSearch')?.value || '');
}

function onSearch(q) {
  clearTimeout(searchTimer);
  if ((!q || q.length < 2) && !_searchClass) return;
  searchTimer = setTimeout(() => _showSearch(q), 300);
}
// Die Ergebnisliste muss wirklich angezeigt sein — nicht nur state.view auf
// „search“ stehen: Öffnet ein Treffer ein Projekt oder Teil, ist die Liste weg.
function _showSearch(q) {
  if (state.view !== 'search' || !document.getElementById('search-results')) return gotoView('search');
  _runSearch(q);
}

// Enter — auch vom Barcode-Scanner, der nach dem QR-Inhalt Enter schickt:
// ein Kurzcode-Treffer öffnet Teil und Revision direkt, sonst normale Suche.
async function onSearchEnter(q) {
  q = String(q || '').trim();
  clearTimeout(searchTimer);
  if (q.length < 2) return;
  let r;
  try { r = await api('/api/search?' + new URLSearchParams({ q })); } catch { return; }
  if (r.code_match) _openCodeMatch(r.code_match);
  else _showSearch(q);
}
let _lastCodeMatch = null;
async function _openCodeMatch(m) {
  if (!m) return;
  if (m.rev_requested && !m.revision) toast(_t('Revision {rev} gibt es bei {number} nicht', { rev: m.rev_requested, number: m.item.item_number }), 'err');
  await openProjectAndItem(m.item.project_id, m.item.id, m.revision?.id);
}

// Treffer über Kurzcode oder Etiketten-QR: oben als eigene Karte
function _renderCodeMatch(m) {
  if (!m) return '';
  _lastCodeMatch = m;
  const it = m.item, rev = m.revision, latest = m.latest_revision;
  const shown = it.short_code + (m.rev_requested ? '-' + (rev?.rev || m.rev_requested) : '');
  const note = m.rev_requested && !rev
    ? `<span style="color:var(--red)">${_t('Revision {rev} gibt es nicht', { rev: esc(m.rev_requested) })}${latest ? ' — ' + _t('neueste ist rev{rev}', { rev: esc(latest.rev) }) : ''}</span>`
    : rev && latest && latest.id !== rev.id
      ? `<span style="color:var(--amber)">${_t('Neuere Revision vorhanden: rev{rev}', { rev: esc(latest.rev) })}</span>`
      : rev ? '<span style="color:var(--green)">' + _t('Aktueller Stand') + '</span>' : '';
  const revBadge = r => r ? `<span class="status st-${r.status}" title="${esc(PLM_ST_LABEL[r.status] || '')}">rev${esc(r.rev)} · ${r.status}</span>` : '';
  return `<div class="sep-label" style="margin-top:4px">${_t('Kurzcode-Treffer')}</div>
    <div class="code-hit" onclick="_openCodeMatch(_lastCodeMatch)" title="${_t('Öffnen (Enter)')}">
      <div class="print-code-val">${esc(shown)}</div>
      <div style="min-width:0;flex:1">
        <div style="font-weight:600">${esc(it.name)}</div>
        <div style="font-size:12px;color:var(--t3);margin-top:2px">
          <span style="font-family:var(--mono);color:var(--blue)">${esc(it.item_number)}</span> · ${esc(it.project_name || '')}</div>
        <div style="font-size:12px;margin-top:4px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">${revBadge(rev || latest)} ${note}</div>
      </div>
      <span class="chip" style="flex-shrink:0" title="${_t('Klick oder Enter öffnet das Teil in dieser Revision')}">${_t('Teil öffnen ↵')}</span>
    </div>`;
}

function setSearchClass(name) {
  _searchClass = _searchClass.toLowerCase() === String(name).toLowerCase() ? '' : name;
  if (state.view !== 'search') { gotoView('search'); return; }
  _runSearch(document.getElementById('globalSearch')?.value || '');
}

function _renderSearchChips(counts) {
  const el = document.getElementById('search-chips');
  if (!el) return;
  const countOf = new Map((counts || []).map(c => [String(c.name || '').toLowerCase(), c.count]));
  const list = getClassifications();
  const known = new Set(list.map(c => c.name.toLowerCase()));
  const orphans = (counts || []).filter(c => c.name && !known.has(c.name.toLowerCase()));
  const chip = (value, label, color, count, title, dashed) => {
    const active = !!_searchClass && _searchClass.toLowerCase() === value.toLowerCase();
    return `<button type="button" data-cls="${esc(value)}" onclick="setSearchClass(this.dataset.cls)" title="${esc(title)}"
      style="font-family:var(--mono);font-size:11px;padding:3px 9px;border-radius:12px;cursor:pointer;transition:opacity .12s;
        background:${active ? color : color + '20'};color:${active ? (document.documentElement.dataset.theme === 'hell' ? 'var(--t1)' : 'var(--bg0)') : _ink(color)};
        border:1px ${dashed ? 'dashed' : 'solid'} ${color}66;opacity:${count || active ? 1 : .45}">
      ${esc(label)} <span style="opacity:.75">${count || 0}</span></button>`;
  };
  el.innerHTML = `<span style="font-size:13px;color:var(--t4);margin-right:4px">${_t('Klassifizierung:')}</span>`
    + list.map(c => chip(c.name, c.name, c.color || '#9aa3b2', countOf.get(c.name.toLowerCase()),
        _searchClass.toLowerCase() === c.name.toLowerCase() ? _t('Filter aufheben') : _t('Nur Items mit „{name}"', { name: c.name }))).join('')
    + orphans.map(c => chip(c.name, c.name, '#9aa3b2', c.count,
        _t('„{name}" steht nicht in der Liste (Einstellungen → Klassifizierungen)', { name: c.name }), true)).join('')
    + chip('__none__', _t('ohne'), '#939cab', countOf.get(''), _t('Items ohne Klassifizierung'), true)
    + (_searchClass ? `<button class="btn btn-ghost btn-sm" style="margin-left:4px" onclick="setSearchClass(_searchClass)">${_t('✕ Filter aufheben')}</button>` : '');
}

async function _runSearch(q) {
  q = String(q || '').trim();
  const seq = ++_searchSeq;
  const params = new URLSearchParams({ q });
  if (_searchClass) params.set('class', _searchClass);
  let r;
  try { r = await api('/api/search?' + params); } catch { return; }
  if (seq !== _searchSeq) return;   // eine neuere Suche läuft schon
  // Erst nach der Antwort holen: die Ansicht kann inzwischen neu aufgebaut sein
  const resEl = document.getElementById('search-results');
  _renderSearchChips(r.class_counts);
  if (!resEl) return;
  if (!_searchClass && q.length < 2) {
    resEl.innerHTML = '<div style="padding:20px;text-align:center;color:var(--t3)">' + _t('Suchbegriff oben eingeben oder eine Klassifizierung wählen …') + '</div>';
    return;
  }
  resEl.innerHTML = `<div style="padding-bottom:20px">${_renderSearchResults(r, q)}</div>`;
}

function _renderSearchResults(r, q) {
  const fmtSz = b => !b?'—':b<1024?b+'B':b<1048576?(b/1024).toFixed(0)+'KB':(b/1048576).toFixed(1)+'MB';
  const dsIcon = t => ({CAD:'📐',GCODE:'⚙',PDF:'📕',IMAGE:'🖼',DOC:'📄'}[t]||'📎');
  const section = (label, count, total) => `<div class="sep-label" style="margin-top:16px">${label}${count ? ` <span style="color:var(--t4);font-weight:400">(${total && total > count ? _t('{n} von {total}', { n: count, total }) : count})</span>` : ''}</div>`;
  // Welche Positionen eines Auftrags zur Suche passen — unter dem Titel
  const hits = x => x.hits?.length ? `<div style="font-size:12px;color:var(--t3);margin-top:2px">${_t('enthält')} ${x.hits.slice(0, 3).map(h =>
      `${h.item_number ? `<span style="font-family:var(--mono);color:var(--blue)">${esc(h.item_number)}</span> ` : ''}${esc(h.label || '')} × ${fmtN(h.quantity, 0)}`).join(' · ')}${
      x.hits.length > 3 ? ` · +${x.hits.length - 3}` : ''}</div>` : '';
  const filterLabel = _searchClass === '__none__' ? _t('ohne Klassifizierung') : _t('Klassifizierung „{name}"', { name: esc(_searchClass) });
  const noHits = `<div class="empty"><div class="empty-icon">🔍</div><div class="empty-text">${_t('Keine Treffer')}${q ? ' ' + _t('für „{q}"', { q: esc(q) }) : ''}${_searchClass ? ' ' + _t('mit {filter}', { filter: filterLabel }) : ''}</div></div>`;
  const total = ['projects','items','datasets','orders','customers','deliveries','rawMaterials'].reduce((n, k) => n + (r[k]?.length || 0), 0);
  const codeHit = _searchClass ? '' : _renderCodeMatch(r.code_match);
  if (!total) return codeHit || noHits;

  // Bauteile und Baugruppen vor Dokumenten, innerhalb davon nach Relevanz (Serverreihenfolge)
  const typeOrder = { prt: 0, asm: 0, doc: 1 };
  const items = (r.items || []).map((x, i) => ({ ...x, _i: i }))
    .sort((a, b) => (typeOrder[a.item_type] ?? 9) - (typeOrder[b.item_type] ?? 9) || a._i - b._i);

  return `${codeHit}
    ${_searchClass ? `<div style="font-size:13px;color:var(--t3);margin-bottom:4px">${_t('Gefiltert nach {filter}', { filter: filterLabel })}${q ? ' · ' + _t('Suchwort „{q}"', { q: esc(q) }) : ''}</div>` : ''}
    ${items.length ? section('Items', items.length, r.items_total) + `<div class="tbl-wrap"><table>
      <thead><tr><th>${_t('Nummer')}</th><th>Name</th><th>${_t('Typ')}</th><th>${_t('Klassifizierung')}</th><th>${_t('Projekt')}</th><th>Revision</th><th>Status</th></tr></thead>
      <tbody>${items.map(i=>`<tr style="cursor:pointer" onclick="openProjectAndItem(${i.project_id},${i.id})"${_thumbAttr(i.thumb_id)}>
        <td style="font-family:var(--mono);font-size:13px;color:var(--blue)">${esc(i.item_number)}${i.short_code && i.item_type !== 'doc' ? ` <span class="chip" title="${_t('Kurzcode')}">${esc(i.short_code)}</span>` : ''}</td>
        <td>${esc(i.name)}</td>
        <td style="font-family:var(--mono);font-size:11px;color:var(--t3)">${(i.item_type||'—').toUpperCase()}</td>
        <td>${i.classification ? _classChip(i.classification, 10) : '<span style="color:var(--t4)">—</span>'}</td>
        <td style="color:var(--t3)">${esc(i.project_name)}</td>
        <td style="font-family:var(--mono);font-size:13px">${i.latest_revision ? 'rev' + esc(i.latest_revision.rev) : '—'}</td>
        <td>${i.latest_revision?`<span class="status st-${i.latest_revision.status}" title="${esc(PLM_ST_LABEL[i.latest_revision.status]||'')}">${i.latest_revision.status}</span>`:''}</td>
      </tr>`).join('')}</tbody></table></div>` : ''}
    ${r.orders?.length ? section(_t('Aufträge und Angebote'), r.orders.length) + `<div class="tbl-wrap"><table>
      <thead><tr><th>${_t('Nr.')}</th><th>${_t('Bezeichnung')}</th><th>${_t('Kunde')}</th><th>Status</th><th>${_t('Datum')}</th></tr></thead>
      <tbody>${r.orders.map(o=>`<tr style="cursor:pointer" onclick="gotoView('orders');openOrderDetail(${o.id})">
        <td style="font-family:var(--mono);font-size:13px;color:var(--blue)">${esc(o.number)}</td>
        <td>${esc(o.title)}${hits(o)}</td><td style="color:var(--t3)">${esc(o.customer_name||'—')}</td>
        <td>${stBadge('order', o.status)}</td>
        <td style="font-family:var(--mono);font-size:13px;color:var(--t3)" title="${o.status === 'QUOTE' ? _t('gültig bis') : _t('Liefertermin')}">${fmtD(o.status === 'QUOTE' ? o.valid_until : o.delivery_date)}</td>
      </tr>`).join('')}</tbody></table></div>` : ''}
    ${r.deliveries?.length ? section(_t('Produktionsaufträge'), r.deliveries.length) + `<div class="tbl-wrap"><table>
      <thead><tr><th>${_t('Nr.')}</th><th>${_t('Bezeichnung')}</th><th>${_t('Kunde')}</th><th>Status</th><th>${_t('Lieferdatum')}</th></tr></thead>
      <tbody>${r.deliveries.map(d=>`<tr style="cursor:pointer" onclick="${d.order_id ? `openOrderFromProduction(${d.order_id})` : `gotoView('deliveries');openDeliveryDetail(${d.id})`}">
        <td style="font-family:var(--mono);font-size:13px;color:var(--blue)">${esc(d.number)}</td>
        <td>${esc(d.title)}${hits(d)}</td><td style="color:var(--t3)">${esc(d.customer_name||'—')}</td>
        <td>${stBadge('delivery', d.status)}</td>
        <td style="font-family:var(--mono);font-size:13px;color:var(--t3)">${fmtD(d.delivery_date)}</td>
      </tr>`).join('')}</tbody></table></div>` : ''}
    ${r.customers?.length ? section(_t('Kunden'), r.customers.length) + `<div class="tbl-wrap"><table>
      <thead><tr><th>${_t('Nr.')}</th><th>Name</th><th>E-Mail</th><th>${_t('Ort')}</th></tr></thead>
      <tbody>${r.customers.map(c=>`<tr style="cursor:pointer" onclick="gotoView('customers');openCustomerDetail(${c.id})">
        <td style="font-family:var(--mono);font-size:13px;color:var(--blue)">${esc(c.number)}</td>
        <td>${esc(c.name)}</td><td style="color:var(--t3)">${esc(c.email||'—')}</td>
        <td style="color:var(--t3)">${esc(c.city||'—')}</td>
      </tr>`).join('')}</tbody></table></div>` : ''}
    ${r.rawMaterials?.length ? section(_t('Rohmaterial'), r.rawMaterials.length) + `<div class="tbl-wrap"><table>
      <thead><tr><th>${_t('Artikel-Nr.')}</th><th>Name</th><th>Lot</th><th style="text-align:right">${_t('Bestand')}</th></tr></thead>
      <tbody>${r.rawMaterials.map(m=>`<tr style="cursor:pointer" onclick="gotoView('rawmaterials');openRawMatDetail(${m.id})">
        <td style="font-family:var(--mono);font-size:13px;color:var(--blue)">${esc(m.article_number||'—')}</td>
        <td>${esc(m.name)}</td>
        <td style="font-family:var(--mono);font-size:12px;color:var(--t3)">${esc(m.lot_number||'—')}</td>
        <td style="font-family:var(--mono);font-size:13px;text-align:right">${fmtN(m.stock_qty,0)} ${esc(_unit(m.unit))}</td>
      </tr>`).join('')}</tbody></table></div>` : ''}
    ${r.projects?.length ? section(_t('Projekte'), r.projects.length) + `<div class="card-grid">${r.projects.map(p=>`
      <div class="card" onclick="openProject(${p.id})"><div class="card-accent"></div>
      <div class="card-num">${esc(p.number)}</div><div class="card-name">${esc(p.name)}</div></div>`).join('')}</div>` : ''}
    ${r.datasets?.length ? section(_t('Dateien'), r.datasets.length) + `<div class="tbl-wrap"><table>
      <thead><tr><th>${_t('Datei')}</th><th>Item</th><th>${_t('Projekt')}</th><th>${_t('Revision')}</th><th>${_t('Grösse')}</th><th></th></tr></thead>
      <tbody>${r.datasets.map(d=>`<tr style="cursor:pointer" onclick="openProjectAndItem(${d.project_id},${d.item_id})">
        <td><span style="margin-right:5px">${dsIcon(d.ds_type)}</span>${esc(d.original_name)}</td>
        <td style="font-family:var(--mono);font-size:13px;color:var(--blue)">${esc(d.item_number)}</td>
        <td style="color:var(--t3)">${esc(d.project_name)}</td>
        <td style="font-family:var(--mono);font-size:13px">${d.rev ? 'rev' + esc(d.rev) : '—'}</td>
        <td style="font-family:var(--mono);font-size:13px;color:var(--t3)">${fmtSz(d.file_size)}</td>
        <td onclick="event.stopPropagation()"><a href="/api/datasets/${d.id}/download" class="btn btn-icon btn-ghost btn-sm" title="${_t('Herunterladen')}" download>&#x2B07;</a></td>
      </tr>`).join('')}</tbody></table></div>` : ''}`;
}
