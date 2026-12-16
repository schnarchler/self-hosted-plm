// 22-kennzahlen.js — Kennzahlen: wie das Geschäft läuft
// Teil der aufgeteilten app.js; klassische Scripts mit gemeinsamem globalem Scope,
// Ladereihenfolge siehe index.html.
// Reiter neben dem Dashboard, nur für Admins. Oben „Auf einen Blick“ (was
// auffällt, das Wichtigste zuerst), vier Kennzahlen, der Verlauf pro Monat,
// darunter Vertrieb, Geld, Kunden, Arbeitszeit und Lager. Der Zeitraum gilt
// für Umsatz, Einkauf, Zeit und Eingang; Offenes und Lager stehen für heute.

const _kpi = { preset: 'year', from: '', to: '' };

// Grosse Beträge auf den Franken gerundet — Kennzahlen, keine Belege
const _kpiChf = v => v == null ? '—' : 'CHF ' + fmtN(Math.round(v), 0);
const _kpiPct = v => v == null ? '—' : fmtN(v, 0) + ' %';
const _kpiDelta = (cur, prev) => prev > 0 ? Math.round((cur - prev) / prev * 100) : null;
const _kpiSigned = n => (n > 0 ? '+' : '') + n;

// Was auffällt, als Liste von { sev, text }: bad (rot), warn (gelb), info (blau),
// good (grün) — in dieser Reihenfolge. Jede Zeile trägt ein Zeichen, nicht nur die Farbe.
function _kpiSignals(d) {
  const r = d.result, m = d.money, s = d.sales, c = d.customers, t = d.time, out = [];
  const add = (sev, text) => out.push({ sev, text });
  if (r.revenue > 0 && r.operating < 0) add('bad', _t('Ergebnis nach Arbeitszeit negativ: {amount}', { amount: _kpiChf(r.operating) }));
  else if (!r.revenue && r.purchases > 0) add('info', _t('Im Zeitraum noch nichts fakturiert'));
  if (m.receivable_overdue > 0) add('bad', _t(m.receivable_overdue_count === 1 ? '{amount} Kundenrechnung überfällig' : '{amount} Kundenrechnungen überfällig ({n})',
    { amount: _kpiChf(m.receivable_overdue), n: m.receivable_overdue_count }));
  if (m.payable_overdue > 0) add('warn', _t('{amount} Lieferantenrechnungen überfällig', { amount: _kpiChf(m.payable_overdue) }));
  const delta = d.previous ? _kpiDelta(r.revenue, d.previous.revenue) : null;
  if (delta != null) {
    if (delta >= 5) add('good', _t('Umsatz {pct} % über Vorjahr', { pct: _kpiSigned(delta) }));
    else if (delta <= -10) add('warn', _t('Umsatz {pct} % unter Vorjahr', { pct: delta }));
    else add('info', _t('Umsatz etwa auf Vorjahresniveau ({pct} %)', { pct: _kpiSigned(delta) }));
  }
  if (c.active === 1 && r.revenue > 0) add('warn', _t('Der ganze Umsatz kommt von einem Kunden'));
  else if (c.top_share >= 50) add('warn', _t('Grösster Kunde bringt {pct} % des Umsatzes — Klumpenrisiko', { pct: Math.round(c.top_share) }));
  if (s.to_invoice.count) add('info', _t(s.to_invoice.count === 1 ? '{amount} geliefert, aber noch nicht fakturiert' : '{amount} geliefert, aber noch nicht fakturiert ({n} Aufträge)',
    { amount: _kpiChf(s.to_invoice.value), n: s.to_invoice.count }));
  if (s.backlog_months != null && s.backlog > 0) {
    // Gleich gerundet wie in der Karte (eine Stelle), damit „1.0 Monate“ nicht „weniger als einen Monat“ heisst
    if (Math.round(s.backlog_months * 10) < 10) add('warn', _t('Auftragsbestand reicht für weniger als einen Monat'));
    else add('info', _t('Auftragsbestand reicht für etwa {n} Monate', { n: fmtN(s.backlog_months, 1) }));
  }
  if (t.hours >= 10 && t.billable_pct != null && t.billable_pct < 50) add('warn', _t('Nur {pct} % der Arbeitszeit verrechenbar', { pct: Math.round(t.billable_pct) }));
  if (s.open_quotes.expired) add('info', _t(s.open_quotes.expired === 1 ? '1 Angebot abgelaufen — nachfassen oder ablehnen' : '{n} Angebote abgelaufen — nachfassen oder ablehnen', { n: s.open_quotes.expired }));
  if (r.gross_pct != null && r.gross_pct >= 50 && r.operating >= 0) add('good', _t('Rohertrag {pct} % vom Umsatz', { pct: Math.round(r.gross_pct) }));
  const order = { bad: 0, warn: 1, info: 2, good: 3 };
  return out.sort((a, b) => order[a.sev] - order[b.sev]);
}
const _KPI_SEV = { bad: ['var(--red)', '!'], warn: ['var(--amber)', '▲'], info: ['var(--blue)', 'i'], good: ['var(--green)', '✓'] };

// Verlauf: Umsatz (blau) und Einkauf (grau) je Monat auf einer Achse.
// Darüberfahren zeigt beide Beträge; die Tabelle darunter hat alle Zahlen.
function _kpiChart(months) {
  if (months.length < 2 || !months.some(m => m.revenue || m.purchases)) return '';
  const max = Math.max(...months.map(m => Math.max(m.revenue, m.purchases)), 0);
  const h = v => max > 0 && v > 0 ? Math.max(2, Math.round(v / max * 110)) : 0;
  const label = m => `${m.month.slice(5)}.${m.month.slice(2, 4)}`;
  const bar = (v, color) => `<div style="flex:1;max-width:14px;height:${h(v)}px;background:${color};border-radius:4px 4px 0 0"></div>`;
  const legend = (color, text) => `<span style="display:inline-flex;align-items:center;gap:6px"><span style="width:10px;height:10px;border-radius:3px;background:${color}"></span>${text}</span>`;
  return `<div style="display:flex;gap:16px;font-size:12.5px;color:var(--t3);margin-bottom:8px">
      ${legend('var(--blue)', _t('Umsatz'))}${legend('var(--kpi-buy)', _t('Einkauf'))}<span style="margin-left:auto">${_t('max. {amount}', { amount: _kpiChf(max) })}</span></div>
    <div class="kpi-chart" role="img" aria-label="${_t('Umsatz und Einkauf pro Monat')}">
      ${months.map(m => `<div class="kpi-month" title="${esc(label(m))} · ${_t('Umsatz')} ${_kpiChf(m.revenue)} · ${_t('Einkauf')} ${_kpiChf(m.purchases)}">
        <div class="kpi-bars">${bar(m.revenue, 'var(--blue)')}${bar(m.purchases, 'var(--kpi-buy)')}</div>
        <span>${esc(label(m))}</span></div>`).join('')}
    </div>
    <details class="kpi-table"><summary>${_t('Als Tabelle')}</summary>
      <div class="tbl-wrap"><table><thead><tr><th>${_t('Monat')}</th><th style="text-align:right">${_t('Umsatz')}</th><th style="text-align:right">${_t('Einkauf')}</th><th style="text-align:right">${_t('Differenz')}</th></tr></thead>
      <tbody>${months.slice().reverse().map(m => `<tr><td class="db-mono">${esc(m.month)}</td>
        <td class="db-mono" style="text-align:right">${_kpiChf(m.revenue)}</td><td class="db-mono" style="text-align:right">${_kpiChf(m.purchases)}</td>
        <td class="db-mono" style="text-align:right;color:${m.revenue - m.purchases < 0 ? 'var(--red)' : 'var(--t1)'}">${_kpiChf(m.revenue - m.purchases)}</td></tr>`).join('')}</tbody></table></div>
    </details>`;
}

// Zeile in einer Karte: Bezeichnung links, Wert rechts, Zusatz klein darunter
function _kpiLine(label, value, { sub = '', color = '', onclick = '' } = {}) {
  return `<div class="db-line${onclick ? ' db-click' : ''}"${onclick ? ` onclick="${onclick}"` : ''}><span>${label}${sub ? `<span class="db-sub" style="display:block;white-space:normal">${sub}</span>` : ''}</span>
    <span class="db-mono" style="white-space:nowrap${color ? ';color:' + color : ''}">${value}</span></div>`;
}
// Anteil als schmaler Balken mit Zahl daneben
const _kpiShare = pct => `<span style="display:inline-flex;align-items:center;gap:6px;min-width:90px">
  <span style="flex:1;height:6px;border-radius:3px;background:var(--bg3);overflow:hidden"><span style="display:block;width:${Math.max(0, Math.min(100, pct))}%;height:100%;background:var(--blue)"></span></span>
  <span style="font-size:12px;color:var(--t3);width:34px;text-align:right">${Math.round(pct)}%</span></span>`;

async function renderKpi() {
  setLeftHeader(_t('Kennzahlen'), `<button class="btn btn-ghost btn-sm" onclick="renderKpi()" title="${_t('Aktualisieren')}">↺</button>`);
  setLeftTabs('dashboard', 'kpi');
  closeDetail();
  if (!_kpi.from && !_kpi.to && _kpi.preset) [_kpi.from, _kpi.to] = _costRange(_kpi.preset);
  const q = new URLSearchParams(Object.entries({ from: _kpi.from, to: _kpi.to }).filter(([, v]) => v));
  let d;
  try { d = await api('/api/kpi?' + q); }
  catch (e) { setLeftBody(`<div class="empty"><div class="empty-text">${esc(e.message || _t('Die Kennzahlen sehen nur Admins.'))}</div></div>`); return; }
  if (state.view !== 'kpi') return;
  const r = d.result, p = d.previous, s = d.sales, m = d.money, c = d.customers, t = d.time, st = d.stock;
  const presets = [['year', _t('Dieses Jahr')], ['lastyear', _t('Letztes Jahr')], ['12m', _t('Letzte 12 Monate')], ['all', _t('Alles')]];
  const vsPrev = (cur, prev) => {
    const dl = p ? _kpiDelta(cur, prev) : null;
    return dl == null ? '' : _t('{pct} % gegenüber Vorjahr', { pct: _kpiSigned(dl) });
  };
  const neg = v => v < 0 ? 'var(--red)' : '';

  const signals = _kpiSignals(d);
  const glance = `<section class="db-card"><div class="db-card-head"><h2>${_t('Auf einen Blick')}</h2></div>
    ${signals.length ? signals.map(x => `<div class="kpi-signal"><span class="kpi-sig-icon" style="color:${_KPI_SEV[x.sev][0]};border-color:${_KPI_SEV[x.sev][0]}" aria-hidden="true">${_KPI_SEV[x.sev][1]}</span><span>${esc(x.text)}</span></div>`).join('')
      : `<div class="db-sub">${_t('Noch zu wenig Daten im Zeitraum')}</div>`}
  </section>`;

  const tiles = _partnerKpis([
    [_t('Umsatz'), _kpiChf(r.revenue), [_t(r.invoices === 1 ? '1 Rechnung, netto' : '{n} Rechnungen, netto', { n: r.invoices }), vsPrev(r.revenue, p?.revenue)].filter(Boolean).join(' · '), ''],
    [_t('Rohertrag'), _kpiChf(r.gross), _t('Umsatz − Einkauf {amount}', { amount: _kpiChf(r.purchases) }) + (r.gross_pct != null ? ' · ' + _kpiPct(r.gross_pct) : ''), neg(r.gross)],
    [_t('Ergebnis'), _kpiChf(r.operating), _t('nach Arbeitszeit {amount}', { amount: _kpiChf(r.labor) }), neg(r.operating)],
    [_t('Offene Posten'), _kpiChf(m.receivable - m.payable), _t('Kunden schulden {a} · zu bezahlen {b}', { a: _kpiChf(m.receivable), b: _kpiChf(m.payable) }), neg(m.receivable - m.payable)],
  ]);

  const chart = _kpiChart(d.months);
  const verlauf = chart ? _dbCard(_t('Umsatz und Einkauf pro Monat'), chart, { sub: p && (p.revenue || p.purchases) ? _t('Vorjahr: Umsatz {a}, Einkauf {b}', { a: _kpiChf(p.revenue), b: _kpiChf(p.purchases) }) : '' }) : '';

  const ordersWith = st => `_orderFilter={text:'',status:'${st}',dateFrom:'',dateTo:'',pay:''};gotoView('orders')`;
  const vertrieb = _dbCard(_t('Vertrieb'), [
    _kpiLine(_t('Auftragseingang'), _kpiChf(s.intake), { sub: [_t(s.intake_count === 1 ? '1 Auftrag bestätigt' : '{n} Aufträge bestätigt', { n: s.intake_count }), vsPrev(s.intake, p?.intake)].filter(Boolean).join(' · ') }),
    _kpiLine(_t('Angebote gewonnen'), s.hit_rate != null ? _kpiPct(s.hit_rate) : '—', { sub: _t('{won} angenommen, {lost} abgelehnt', { won: s.quotes_won, lost: s.quotes_lost }) }),
    _kpiLine(_t('Offene Angebote'), _kpiChf(s.open_quotes.value), { onclick: ordersWith('QUOTE'),
      sub: [_t(s.open_quotes.count === 1 ? '1 Angebot' : '{n} Angebote', { n: s.open_quotes.count }),
        s.open_quotes.expiring ? _t('{n} laufen bald ab', { n: s.open_quotes.expiring }) : '',
        s.open_quotes.expired ? _t('{n} abgelaufen', { n: s.open_quotes.expired }) : ''].filter(Boolean).join(' · ') }),
    _kpiLine(_t('In Arbeit'), _kpiChf(s.in_work.value), { sub: _t(s.in_work.count === 1 ? '1 bestätigter Auftrag' : '{n} bestätigte Aufträge', { n: s.in_work.count }), onclick: ordersWith('CONFIRMED') }),
    _kpiLine(_t('Geliefert, noch nicht fakturiert'), _kpiChf(s.to_invoice.value), { sub: _t(s.to_invoice.count === 1 ? '1 Auftrag' : '{n} Aufträge', { n: s.to_invoice.count }), color: s.to_invoice.count ? 'var(--amber)' : '', onclick: ordersWith('DELIVERED') }),
    s.backlog_months != null ? _kpiLine(_t('Auftragsbestand reicht für'), _t('{n} Monate', { n: fmtN(s.backlog_months, 1) }), { sub: _t('Bestand ÷ Ø Monatsumsatz im Zeitraum') }) : '',
  ].join(''));

  const geld = _dbCard(_t('Geld'), [
    _kpiLine(_t('Kunden schulden'), _kpiChf(m.receivable), { onclick: `_orderFilter={text:'',status:'',dateFrom:'',dateTo:'',pay:'open'};gotoView('orders')`,
      sub: _t(m.receivable_count === 1 ? '1 offene Rechnung' : '{n} offene Rechnungen', { n: m.receivable_count }) }),
    m.receivable_overdue > 0 ? _kpiLine(_t('davon überfällig'), _kpiChf(m.receivable_overdue), { color: 'var(--red)' }) : '',
    _kpiLine(_t('Zu bezahlen'), _kpiChf(m.payable), { onclick: `_poFilter={text:'',status:'',pay:'open'};_setPurchasingTab('orders',false);gotoView('purchasing')`,
      sub: _t(m.payable_count === 1 ? '1 offene Lieferantenrechnung' : '{n} offene Lieferantenrechnungen', { n: m.payable_count }) }),
    m.payable_overdue > 0 ? _kpiLine(_t('davon überfällig'), _kpiChf(m.payable_overdue), { color: 'var(--red)' }) : '',
    _kpiLine(_t('Ø Zahlungsdauer'), m.pay_days != null ? _t('{n} Tage', { n: fmtN(m.pay_days, 0) }) : '—',
      { sub: m.paid_count ? _t('{n} bezahlte Rechnungen, {late} zu spät', { n: m.paid_count, late: m.paid_late }) : _t('keine bezahlte Rechnung im Zeitraum') }),
  ].join(''));

  const kunden = _dbCard(_t('Kunden'), `
    <div class="db-sub" style="margin-bottom:6px">${_t('{n} mit Umsatz im Zeitraum · {neu} neu erfasst', { n: c.active, neu: c.new_count })}</div>
    ${c.top.length ? c.top.map(k => `<div class="db-line${k.id ? ' db-click' : ''}"${k.id ? ` onclick="_gotoRecord('customers',${k.id})"` : ''}>
        <span>${esc(k.name || _t('Ohne Kunde'))}</span>
        <span style="display:flex;align-items:center;gap:10px"><span class="db-mono">${_kpiChf(k.revenue)}</span>${r.revenue > 0 ? _kpiShare(k.revenue / r.revenue * 100) : ''}</span></div>`).join('')
      : `<div class="db-sub">${_t('Kein Umsatz im Zeitraum')}</div>`}`, { sub: _t('nach Umsatz') });

  const zeit = _dbCard(_t('Arbeitszeit'), [
    _kpiLine(_t('Erfasst'), _t('{n} h', { n: fmtN(t.hours, 1) }), { sub: t.billable_pct != null ? _t('{pct} verrechenbar', { pct: _kpiPct(t.billable_pct) }) : '' }),
    _kpiLine(_t('Umsatz pro Stunde'), t.revenue_per_hour != null ? _kpiChf(t.revenue_per_hour) : '—', { sub: _t('Umsatz ÷ alle erfassten Stunden') }),
    _kpiLine(_t('Kosten (kalkulatorisch)'), _kpiChf(r.labor), { sub: t.unpriced_hours > 0 ? _t('{n} h ohne Stundensatz zählen nicht mit', { n: fmtN(t.unpriced_hours, 1) }) : _t('Stunden × Satz der Person') }),
    t.by_user.length > 1 ? `<div class="db-label" style="margin-top:10px">${_t('Nach Person')}</div>` + t.by_user.slice(0, 6).map(u =>
      _kpiLine(esc(u.name || _t('Ohne Person')), _t('{n} h', { n: fmtN(u.hours, 1) }), { sub: u.hours > 0 ? _t('{pct} verrechenbar', { pct: _kpiPct(u.billable / u.hours * 100) }) : '' })).join('') : '',
  ].join(''));

  const lager = _dbCard(_t('Lager & Einkauf'), [
    _kpiLine(_t('Lagerwert heute'), _kpiChf(st.value), { sub: _t('Artikel {a} · Rohmaterial {b}', { a: _kpiChf(st.inventory), b: _kpiChf(st.raw) }), onclick: `gotoView('inventory')` }),
    st.unpriced ? _kpiLine(_t('Ohne Preis'), String(st.unpriced), { sub: _t('Bestand ohne Preis zählt nicht mit'), color: 'var(--amber)' }) : '',
    _kpiLine(_t('Einkauf im Zeitraum'), _kpiChf(r.purchases), { sub: [vsPrev(r.purchases, p?.purchases), r.unpriced_purchases ? _t('{n} Positionen ohne Preis', { n: r.unpriced_purchases }) : ''].filter(Boolean).join(' · '),
      onclick: `_setPurchasingTab('costs',false);gotoView('purchasing')` }),
  ].join(''));

  setLeftBody(`<div class="db-wrap kpi">
    <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
      ${presets.map(([k, l]) => `<button class="btn btn-sm ${_kpi.preset === k ? 'btn-primary' : 'btn-ghost'}" onclick="_kpiPreset('${k}')">${l}</button>`).join('')}
      <span style="display:inline-flex;align-items:center;gap:4px;margin-left:auto">
        <input type="date" id="kpi-from" class="fi" style="width:auto" value="${esc(_kpi.from)}" onchange="_kpiDates()" aria-label="${_t('Von')}">
        <span style="color:var(--t4)">–</span>
        <input type="date" id="kpi-to" class="fi" style="width:auto" value="${esc(_kpi.to)}" onchange="_kpiDates()" aria-label="${_t('Bis')}">
      </span>
    </div>
    ${glance}
    ${tiles}
    ${verlauf}
    <div class="db-row3">${vertrieb}${geld}${kunden}</div>
    <div class="db-row3">${zeit}${lager}</div>
    <div class="db-sub" style="line-height:1.6">${_t('Umsatz: fakturierte Aufträge am Rechnungsdatum, netto ohne MwSt., mit verrechneter Arbeitszeit. Einkauf: wie unter Einkauf → Ausgaben. Arbeitszeit: erfasste Stunden zum Satz der Person, sonst zum Standard-Stundensatz. Offene Posten, Angebote, Auftragsbestand und Lager gelten für heute. Eine vereinfachte Sicht — keine Buchhaltung.')}</div>
  </div>`);
}
function _kpiPreset(k) { _kpi.preset = k; [_kpi.from, _kpi.to] = _costRange(k); renderKpi(); }
function _kpiDates() {
  _kpi.preset = '';
  _kpi.from = document.getElementById('kpi-from').value;
  _kpi.to = document.getElementById('kpi-to').value;
  renderKpi();
}
