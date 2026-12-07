// 03-dashboard.js — Dashboard und Historie
// Teil der aufgeteilten app.js; klassische Scripts mit gemeinsamem globalem Scope,
// Ladereihenfolge siehe index.html.
// ── DASHBOARD ─────────────────────────────────────────────────
// Kopf mit Lage und Schnellaktionen, vier Kennzahlen, „Zu erledigen“ (das
// Dringende aus allen Bereichen), darunter Werkstatt und Aufträge links,
// Geld, Lager und PLM rechts, die Datenbank am Ende. Leere Bereiche entfallen.

// Frist als kurzer Hinweis: rot überfällig, gelb in den nächsten drei Tagen
function _dashDue(date, kind) {
  if (!date) return '';
  const days = Math.round((new Date(date) - new Date(new Date().toLocaleDateString('sv-SE'))) / 86400000);
  const quote = kind === 'quote';
  const txt = days < 0 ? (quote ? _t('abgelaufen') : _t('{n} T. überfällig', { n: -days }))
    : days === 0 ? (quote ? _t('läuft heute ab') : _t('heute fällig'))
    : days <= 14 ? (quote ? _t('läuft in {n} T. ab', { n: days }) : _t('fällig in {n} T.', { n: days }))
    : (quote ? _t('gültig bis {date}', { date: fmtD(date) }) : _t('fällig {date}', { date: fmtD(date) }));
  const col = days < 0 ? 'var(--red)' : days <= 3 ? 'var(--amber)' : 'var(--t3)';
  return `<span style="font-size:13px;color:${col};white-space:nowrap">${txt}</span>`;
}

// ── Bausteine ──────────────────────────────────────────────────
const _dbMono = v => `<span class="db-mono">${v}</span>`;
const _daysFrom = iso => Math.round((new Date(iso) - new Date(new Date().toLocaleDateString('sv-SE'))) / 86400000);
// Karte mit Titel, Zusatz und Link rechts
function _dbCard(title, body, { sub = '', link = '', linkLabel = '', cls = '' } = {}) {
  return `<section class="db-card ${cls}">
    <div class="db-card-head"><h2>${title}</h2>${sub ? `<span class="db-sub">${sub}</span>` : ''}
      ${link ? `<a href="#" class="db-link" onclick="event.preventDefault();${link}">${linkLabel || _t('Liste →')}</a>` : ''}</div>
    ${body}</section>`;
}

// Zu erledigen: das Dringende aus allen Bereichen in einer Liste — rot
// überfällig, gelb bald oder knapp, blau wartet auf dich, grau zum Aufräumen
function _dashTodo(d, newInCheckout) {
  const list = [];
  const add = (sev, tag, title, sub, action, onclick, sort = '') => list.push({ sev, tag, title, sub, action, onclick, sort });
  const today = new Date().toLocaleDateString('sv-SE');
  const pay = d.payments || {};
  for (const r of pay.receivable || []) if (r.due_date && r.due_date < today)
    add(0, _t('ÜBERFÄLLIG'), `${_t('Rechnung')} ${esc(r.number)} · ${esc(r.customer_name || '—')}`,
      `${fmtPay(r.total)} · ${_t('seit {n} Tagen fällig', { n: -_daysFrom(r.due_date) })}`, _t('Öffnen'), `gotoView('orders');openOrderDetail(${r.id})`, r.due_date);
  for (const p of pay.payable || []) if (p.due_date && p.due_date < today)
    add(0, _t('ZAHLEN'), `${esc(p.supplier_name || '—')}${p.supplier_invoice_no ? ' · ' + esc(p.supplier_invoice_no) : ''}`,
      `${esc(p.number)} · ${fmtCHF(p.total)} · ${_t('seit {n} Tagen fällig', { n: -_daysFrom(p.due_date) })}`, _t('Öffnen'), `_gotoPo(${p.id})`, p.due_date);
  for (const x of d.openDeliveries || []) {
    if (!x.delivery_date) continue;
    const n = _daysFrom(x.delivery_date);
    if (n > 1) continue;
    const st = DELIVERY_ST_LABEL[x.status] || x.status;
    const go = `gotoView('deliveries').then(()=>openDeliveryDetail(${x.id}))`;
    if (x.status === 'READY') add(n < 0 ? 0 : 1, _t('LIEFERN'), `${esc(x.number)} · ${esc(x.title)}`,
      _t('hergestellt — Liefertermin {when}', { when: n < 0 ? _t('überschritten') : n === 0 ? _t('heute') : _t('morgen') }), _t('Öffnen'), go, x.delivery_date);
    else add(n < 0 ? 0 : 1, n < 0 ? _t('ÜBERFÄLLIG') : n === 0 ? _t('HEUTE') : _t('MORGEN'), `${esc(x.number)} · ${esc(x.title)}`,
      _t('Liefertermin {date} — noch {status}', { date: fmtD(x.delivery_date), status: st }), _t('Zur Werkstatt'), go, x.delivery_date);
  }
  for (const i of d.lowStock || []) if (!i.open_po)
    add(i.stock_qty <= 0 ? 0 : 1, i.stock_qty <= 0 ? _t('LEER') : _t('KNAPP'), (i.kind === 'rm' ? '🧵 ' : '') + esc(i.name),
      _t('{stock} {unit} · Mindestbestand {min}', { stock: fmtN(i.stock_qty, 1).replace(/\.0$/, ''), unit: esc(_unit(i.unit)), min: fmtN(i.min_qty, 1).replace(/\.0$/, '') }),
      _t('Nachbestellen'), `reorderArticles([{kind:'${i.kind}',id:${i.id}}])`, 'z');
  for (const q of d.openQuotes || []) if (q.valid_until && _daysFrom(q.valid_until) <= 3)
    add(1, _t('ANGEBOT'), `${esc(q.number)} · ${esc(q.title)}`, `${esc(q.customer_name || '—')} · ` + (_daysFrom(q.valid_until) < 0 ? _t('abgelaufen') : _t('läuft in {n} T. ab', { n: _daysFrom(q.valid_until) })),
      _t('Öffnen'), `gotoView('orders');openOrderDetail(${q.id})`, q.valid_until);
  for (const o of d.openOrders || []) if (o.status === 'DELIVERED')
    add(2, _t('RECHNUNG'), `${esc(o.number)} · ${esc(o.title)}`, _t('geliefert — Rechnung stellen'), _t('Öffnen'), `gotoView('orders');openOrderDetail(${o.id})`);
  for (const r of d.inReview || [])
    add(2, _t('FREIGABE'), `${esc(r.name)} · rev${esc(r.rev)}`, _t('{number} wartet auf Prüfung', { number: esc(r.item_number) }), _t('Prüfen'), `gotoPlmItem(${r.id})`);
  if ((d.openFeedback || []).length)
    add(2, _t('RÜCKMELDUNG'), _t(d.openFeedback.length === 1 ? '1 offene Rückmeldung' : '{n} offene Rückmeldungen', { n: d.openFeedback.length }),
      esc(_feedbackTitle(d.openFeedback[0].text)), _t('Ansehen'), 'showFeedbackList()');
  for (const c of d.checkouts || []) {
    const days = -_daysFrom(String(c.since).slice(0, 10));
    if (days > 14) add(3, _t('CHECKOUT'), `${esc(c.item_number)} · ${esc(c.name)}`,
      _t('seit {n} Tagen ausgecheckt', { n: days }) + ' ' + (c.this_pc ? _t('auf diesem PC') : _t('auf {host}', { host: esc(c.host) })), _t('Einchecken'), `gotoPlmItem(${c.item_id})`, c.since);
  }
  const newFiles = newInCheckout.reduce((s, n) => s + (n.kind === 'item' ? n.new_files.length : 1), 0);
  if (newFiles) add(3, _t('NEU'), _t(newFiles === 1 ? '1 neue Datei im Checkout-Ordner' : '{n} neue Dateien im Checkout-Ordner', { n: newFiles }),
    _t('einem Item hinzufügen oder als Item anlegen'), _t('Ansehen'), 'showCheckoutList()', 'z');
  return list.sort((a, b) => a.sev - b.sev || String(a.sort).localeCompare(String(b.sort)));
}
const _SEV = ['var(--red)', 'var(--amber)', 'var(--blue)', 'var(--t4)'];

// Datenbank: dieselben Zahlen wie bisher, in drei Gruppen — ruhig am Ende
function _dashStats(st) {
  if (!st) return '';
  const num = v => fmtN(v || 0, 0);
  // Sicherung kurz: „heute 15:58“, „gestern 15:58“ oder das Datum
  const when = iso => {
    if (!iso) return null;
    const d = new Date(iso), day = d.toLocaleDateString('sv-SE');
    const hm = d.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
    if (day === new Date().toLocaleDateString('sv-SE')) return _t('heute {time}', { time: hm });
    if (day === new Date(Date.now() - 86400000).toLocaleDateString('sv-SE')) return _t('gestern {time}', { time: hm });
    return d.toLocaleDateString(LOCALE);
  };
  const fresh = st.last_backup && Date.now() - new Date(st.last_backup) < 36 * 3600000;
  const v = st.version || {};
  const cell = (val, label, color) => `<div class="db-stat"><span class="db-mono"${color ? ` style="color:${color}"` : ''}>${val}</span><span>${label}</span></div>`;
  const line = (k, val, color) => `<div class="db-line"><span>${k}</span><span class="db-mono"${color ? ` style="color:${color}"` : ''}>${val ?? '—'}</span></div>`;
  return _dbCard(_t('Datenbank'), `<div class="db-grid3">
      <div class="db-inset"><div class="db-label">PLM</div><div class="db-stats3">
        ${cell(num(st.projects), _t('Projekte'))}${cell(num(st.assemblies), _t('Baugruppen'))}${cell(num(st.parts), _t('Teile'))}
        ${cell(num(st.documents), _t('Dokumente'))}${cell(num(st.released), _t('Freigegeben'), 'var(--green)')}${cell(num(st.standard_parts), _t('Normteile'))}
        ${cell(num(st.revisions), _t('Revisionen'))}</div></div>
      <div class="db-inset"><div class="db-label">ERP</div><div class="db-stats3 db-stats2">
        ${cell(num(st.customers), _t('Kunden'))}${cell(num(st.orders), _t('Aufträge'))}${cell(num(st.delivered), _t('Geliefert'))}${cell(_fmtDur(st.hours), _t('Erfasste Zeit'))}</div></div>
      <div class="db-inset"><div class="db-label">${_t('Daten')}</div>
        ${line(_t('Dateien'), st.files ? `${num(st.files)} · ${fmtSize(st.files_bytes)}` : '0')}
        ${line(_t('Datenbank'), fmtSize(st.db_bytes))}
        ${line(_t('Letzte Sicherung'), when(st.last_backup), fresh ? 'var(--green)' : st.last_backup ? 'var(--amber)' : '')}
        ${line(_t('PLM-Version'), v.version ? 'v' + esc(v.version) + (v.dirty ? _t(' · geändert') : '') : null)}</div>
    </div>`, { sub: st.since ? _t('im Einsatz seit {date}', { date: fmtD(st.since) }) : '' });
}

// Ein Produktionsauftrag aus dem Dashboard liefern — wie im Board
async function _dashDeliver(id) {
  try { await api(`/api/deliveries/${id}/status`, 'PUT', { status: 'DELIVERED' }); } catch { return; }
  toast(_t('Geliefert'), 'ok');
  await renderDashboard();
  offerMaterialConsumption(id);
}

async function renderDashboard() {
  const today = new Date().toLocaleDateString(LOCALE, { weekday:'long', day:'numeric', month:'long', year:'numeric' });
  setLeftHeader('Dashboard', `<button class="btn btn-ghost btn-sm" onclick="renderDashboard()" title="${_t('Aktualisieren')}">↺</button>`);
  closeDetail();
  setLeftBody(`<div class="empty"><div class="empty-icon" style="font-size:20px;opacity:.4">⏳</div><div class="empty-text" style="font-size:13px">${_t('Lade…')}</div></div>`);
  const d = await api('/api/dashboard');
  // Checkout-Ordner dieses PCs frisch einlesen (wie die Anzeige „+n neu“ oben)
  if (typeof loadCheckouts === 'function') await loadCheckouts();
  const scan = typeof _scanResult !== 'undefined' ? _scanResult : { item_files: [], root_files: [] };
  const newInCheckout = [...(scan.item_files || []).map(g => ({ kind: 'item', ...g })), ...(scan.root_files || []).map(f => ({ kind: 'root', ...f }))];
  const pay = d.payments || {};
  const todo = _dashTodo(d, newInCheckout);

  // ── Kopf
  const h = new Date().getHours();
  const hello = h < 11 ? _t('Guten Morgen') : h < 17 ? _t('Guten Tag') : _t('Guten Abend');
  const who = state.session?.user?.name;
  const head = `<div class="db-head">
    <div><h1>${hello}${who ? ', ' + esc(who) : ''}</h1>
      <p>${esc(today)} · ${todo.length ? `<strong style="color:var(--amber)">${_t(todo.length === 1 ? '1 Sache' : '{n} Dinge', { n: todo.length })}</strong> ${_t('zu erledigen')}` : `<strong style="color:var(--green)">${_t('nichts zu erledigen')}</strong>`}</p></div>
    <div class="db-actions">
      <button class="btn btn-primary" onclick="gotoView('orders').then(()=>openOrderModal())">${_t('+ Auftrag')}</button>
      <button class="btn btn-ghost" onclick="gotoView('deliveries').then(()=>openDeliveryModal())">${_t('+ Produktion')}</button>
      <button class="btn btn-ghost" onclick="_setPurchasingTab('orders',false);gotoView('purchasing').then(()=>openPoModal())">${_t('+ Bestellung')}</button>
    </div></div>`;

  // ── Kennzahlen
  const months = d.revenueMonths || [];
  const maxM = Math.max(...months.map(m => m.total), 0);
  const cur = months.at(-1)?.total || 0, prev = months.at(-2)?.total || 0;
  const delta = prev > 0 ? Math.round((cur - prev) / prev * 100) : null;
  const monthName = new Date().toLocaleDateString(LOCALE, { month: 'long' });
  const prevName = new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1).toLocaleDateString(LOCALE, { month: 'long' });
  const spark = months.length ? `<div class="db-spark" aria-hidden="true">${months.map((m, i) =>
    `<span title="${esc(m.month)}: ${fmtCHF(m.total)}" style="height:${maxM > 0 ? Math.max(3, Math.round(m.total / maxM * 34)) : 3}px${i === months.length - 1 ? ';background:var(--blue)' : ''}"></span>`).join('')}</div>` : '';
  const prodCount = st => (d.openDeliveries || []).filter(x => x.status === st).length;
  const nextDue = (pay.payable || []).find(p => p.due_date && p.due_date >= new Date().toLocaleDateString('sv-SE'));
  const kpi = (label, value, sub, extra = '', onclick = '') => `<${onclick ? `button type="button" onclick="${onclick}"` : 'div'} class="db-kpi">
      <span class="db-label">${label}</span><div class="db-kpi-row"><span class="db-big">${value}</span>${extra}</div><span class="db-kpi-sub">${sub}</span></${onclick ? 'button' : 'div'}>`;
  const kpis = `<div class="db-kpis">
    ${kpi(_t('Umsatz {month}', { month: monthName }), fmtCHF(cur).replace(/\.00$/, ''),
      delta == null ? `<span style="color:var(--t3)">${_t('gesamt {amount}', { amount: fmtCHF(d.revenueTotal || 0) })}</span>`
        : `<span style="color:${delta >= 0 ? 'var(--green)' : 'var(--red)'}">${delta >= 0 ? '▲' : '▼'} ${_t('{pct} % gegenüber {month}', { pct: Math.abs(delta), month: prevName })}</span>`, spark)}
    ${kpi(_t('Kunden schulden'), fmtPay(pay.receivable_total || 0).replace(/\.00$/, ''),
      pay.receivable_overdue ? `<span style="color:var(--red)">● ${_t('{amount} überfällig', { amount: fmtPay(pay.receivable_overdue) })}</span>`
        : `<span style="color:var(--t3)">${_t(pay.receivable?.length === 1 ? '1 offene Rechnung' : '{n} offene Rechnungen', { n: pay.receivable?.length || 0 })}</span>`,
      '', `_orderFilter={text:'',status:'',dateFrom:'',dateTo:'',pay:'open'};gotoView('orders')`)}
    ${kpi(_t('Zu bezahlen'), fmtCHF(pay.payable_total || 0).replace(/\.00$/, ''),
      pay.payable_overdue ? `<span style="color:var(--red)">● ${_t('{amount} überfällig', { amount: fmtCHF(pay.payable_overdue) })}</span>`
        : `<span style="color:${nextDue ? 'var(--amber)' : 'var(--t3)'}">${_t(pay.payable?.length === 1 ? '1 Rechnung' : '{n} Rechnungen', { n: pay.payable?.length || 0 })}${
          nextDue ? ' · ' + _t('nächste in {n} T.', { n: _daysFrom(nextDue.due_date) }) : ''}</span>`,
      '', `_poFilter={text:'',status:'',pay:'open'};_setPurchasingTab('orders',false);gotoView('purchasing')`)}
    ${kpi(_t('Werkstatt'), `${prodCount('PRODUCTION')} <span class="db-kpi-unit">${_t('in Produktion')}</span>`,
      `<span style="color:var(--t3)">${_t('{a} geplant · {b} hergestellt', { a: prodCount('DRAFT'), b: prodCount('READY') })}</span>`,
      '', `_setPref('production_view','board');gotoView('deliveries')`)}
  </div>`;

  // ── Zu erledigen
  const TODO_MAX = 8;
  const todoHtml = `<section class="db-card db-todo">
    <div class="db-card-head"><h2>${_t('Zu erledigen')}</h2>${todo.length ? `<span class="db-count">${todo.length}</span>` : ''}
      <span class="db-sub">${_t('das Dringendste zuerst — aus Aufträgen, Werkstatt, Lager und PLM')}</span></div>
    ${todo.length ? todo.slice(0, TODO_MAX).map(t => `<div class="db-todo-row">
        <span class="db-dot" style="background:${_SEV[t.sev]}" aria-hidden="true"></span>
        <span class="db-tag" style="color:${_SEV[t.sev]}">${t.tag}</span>
        <div class="db-todo-text"><div>${t.title}</div><div class="db-sub">${t.sub}</div></div>
        <button class="btn btn-sm ${t.sev === 1 && t.action === _t('Nachbestellen') ? 'btn-primary' : 'btn-ghost'}" onclick="${t.onclick}">${t.action}</button>
      </div>`).join('') + (todo.length > TODO_MAX ? `<div class="db-more">${_t('+ {n} weitere', { n: todo.length - TODO_MAX })}</div>` : '')
      : `<div class="db-empty">✓ ${_t('Nichts offen — alles erledigt.')}</div>`}
    ${!d.openFeedback?.length && d.doneFeedback ? `<div class="db-more">${_t('Rückmeldungen: alle {n} erledigt', { n: d.doneFeedback })} · <a href="#" onclick="event.preventDefault();showFeedbackList()">${_t('Liste →')}</a></div>` : ''}
  </section>`;

  // ── Werkstatt: drei Spalten, fälligste oben
  const wsCol = st => {
    const list = (d.openDeliveries || []).filter(x => x.status === st);
    return `<div class="db-ws-col"><div class="db-ws-head"><span class="status ${DELIVERY_ST_MAP[st]}">${esc(DELIVERY_ST_LABEL[st])}</span><span class="db-mono db-sub">${list.length}</span></div>
      ${list.slice(0, 3).map(x => `<button type="button" class="db-ws-card" onclick="gotoView('deliveries').then(()=>openDeliveryDetail(${x.id}))">
          <span class="db-ws-top"><span class="db-mono" style="color:var(--blue)">${esc(x.number)}</span>${x.delivery_date ? _dashDue(x.delivery_date, 'delivery') : ''}</span>
          <span class="db-ws-title">${esc(x.title)}</span>
          <span class="db-sub">${[x.customer_name ? esc(x.customer_name) : (x.order_id ? '' : _t('eigenständig')), _t(x.item_count === 1 ? '1 Pos.' : '{n} Pos.', { n: x.item_count || 0 })].filter(Boolean).join(' · ')}</span>
        </button>`).join('') || `<div class="db-ws-empty">${_t('leer')}</div>`}
      ${list.length > 3 ? `<div class="db-more">${_t('+ {n} weitere', { n: list.length - 3 })}</div>` : ''}
      ${st === 'READY' && list.length === 1 ? `<button class="btn btn-ghost btn-sm" onclick="_dashDeliver(${list[0].id})">${_t('🚚 Liefern')}</button>` : ''}
    </div>`;
  };
  const werkstatt = (d.openDeliveries || []).length ? _dbCard(_t('Werkstatt'), `<div class="db-ws">${wsCol('DRAFT')}${wsCol('PRODUCTION')}${wsCol('READY')}</div>`,
    { sub: _t('fälligste zuerst'), link: `_setPref('production_view','board');gotoView('deliveries')`, linkLabel: _t('Board öffnen →') }) : '';

  // ── Aufträge & Angebote mit Fortschritt
  const ords = [...(d.openQuotes || []), ...(d.openOrders || [])];
  const progress = o => {
    if (typeof _orderFlow !== 'function') return '';
    const f = _orderFlow({ ...o, deliveries: o.deliveries || [] });
    return `<span class="db-prog" title="${esc(_FLOW_STEPS[Math.min(f.cur, _FLOW_STEPS.length - 1)] || '')}">${_FLOW_STEPS.map((_, i) =>
      `<span style="background:${f.skip.has(i) ? 'var(--bg3)' : i <= f.done ? 'var(--green)' : i === f.cur ? 'var(--blue)' : 'var(--bg4)'}"></span>`).join('')}</span>`;
  };
  const stepLabel = o => typeof _orderFlow === 'function' ? (_FLOW_STEPS[Math.min(_orderFlow({ ...o, deliveries: o.deliveries || [] }).cur, _FLOW_STEPS.length - 1)] || '') : ORDER_ST_LABEL[o.status];
  const auftraege = ords.length ? _dbCard(_t('Aufträge & Angebote'), ords.slice(0, 6).map(o => `<div class="db-row" onclick="gotoView('orders');openOrderDetail(${o.id})">
      <span class="db-mono" style="color:var(--blue)">${esc(o.number)}</span>
      <div class="db-row-text"><div>${esc(o.title)}</div><div class="db-sub">${esc(o.customer_name || '—')}${o.status === 'QUOTE' && o.valid_until ? ' · ' + _dashDue(o.valid_until, 'quote') : o.delivery_date ? ' · ' + _dashDue(o.delivery_date, 'order') : ''}</div></div>
      ${progress(o)}<span class="db-step">${esc(stepLabel(o))}</span>
      <span class="db-mono db-amount">${fmtCHF(o.total || 0)}</span>
    </div>`).join('') + (ords.length > 6 ? `<div class="db-more">${_t('+ {n} weitere', { n: ords.length - 6 })}</div>` : ''),
    { sub: _t('offen'), link: `gotoView('orders')`, linkLabel: _t('Alle →') }) : '';

  // ── Geld
  const moneyRow = (label, amount, due, onclick, fmt = fmtCHF) => {
    const n = due ? _daysFrom(due) : null;
    return `<div class="db-line db-click" onclick="${onclick}"><span>${label}</span><span class="db-mono" style="color:${n == null ? 'var(--t1)' : n < 0 ? 'var(--red)' : n <= 7 ? 'var(--amber)' : 'var(--t1)'}">${fmt(amount)}</span></div>`;
  };
  const rec = pay.receivable || [], pyb = pay.payable || [];
  const geld = rec.length || pyb.length ? _dbCard(_t('Geld'), `
    ${rec.length ? `<div class="db-label">${_t('Offene Rechnungen')}</div>${rec.slice(0, 3).map(r => moneyRow(`${esc(r.number)} · ${esc(r.customer_name || '—')}`, r.total, r.due_date, `gotoView('orders');openOrderDetail(${r.id})`, fmtPay)).join('')}` : ''}
    ${pyb.length ? `<div class="db-label" style="margin-top:10px">${_t('Zu bezahlen')}</div>${pyb.slice(0, 3).map(p => moneyRow(`${esc(p.number)} · ${esc(p.supplier_name || '—')}`, p.total, p.due_date, `_gotoPo(${p.id})`)).join('')}` : ''}`) : '';

  // ── Lager
  const low = d.lowStock || [];
  const todoLow = low.filter(i => !i.open_po);
  const lager = low.length ? _dbCard(_t('Lager'), low.slice(0, 4).map(i => {
    const pct = i.min_qty > 0 ? Math.max(3, Math.min(100, Math.round(i.stock_qty / i.min_qty * 100))) : 0;
    const col = i.stock_qty < i.min_qty ? 'var(--red)' : 'var(--amber)';
    const open = i.kind === 'rm' ? `gotoView('rawmaterials').then(()=>openRawMatDetail(${i.id}))` : `gotoView('inventory');openInventoryDetail(${i.id})`;
    return `<div class="db-stock db-click" onclick="${open}">
      <div class="db-line"><span>${i.kind === 'rm' ? '🧵 ' : ''}${esc(i.name)}</span><span class="db-mono" style="color:${col}">${fmtN(i.stock_qty, 1).replace(/\.0$/, '')} / ${fmtN(i.min_qty, 1).replace(/\.0$/, '')}</span></div>
      <div class="db-bar" aria-hidden="true"><span style="width:${pct}%;background:${col}"></span></div>
      ${i.open_po ? `<span class="db-sub">🛒 ${_t('bestellt')} · ${esc(i.open_po.number)}</span>` : ''}
    </div>`;
  }).join('') + (todoLow.length ? `<button class="btn btn-ghost btn-sm" style="margin-top:4px" onclick='reorderArticles(${JSON.stringify(todoLow.map(i => ({ kind: i.kind, id: i.id })))})'>${
      todoLow.length === 1 ? _t('🛒 Nachbestellen') : _t('🛒 Alle {n} nachbestellen', { n: todoLow.length })}</button>` : ''),
    { sub: _t('unter Mindestbestand'), link: `gotoView('inventory')` }) : '';

  // ── PLM
  const newFiles = newInCheckout.reduce((s, n) => s + (n.kind === 'item' ? n.new_files.length : 1), 0);
  const tile = (n, label, onclick, color) => `<button type="button" class="db-tile" onclick="${onclick}"><span class="db-mono"${n && color ? ` style="color:${color}"` : ''}>${n}</span><span>${label}</span></button>`;
  const plm = _dbCard('PLM', `<div class="db-tiles">
    ${tile((d.inReview || []).length, _t('zur Freigabe'), (d.inReview || []).length ? `gotoPlmItem(${d.inReview[0].id})` : `gotoView('projects')`, 'var(--amber)')}
    ${tile((d.openEcrs || []).length, _t('Änderungen offen'), `gotoView('ecr')`)}
    ${tile((d.checkouts || []).length, _t('ausgecheckt'), 'showCheckoutList()')}
    ${tile(newFiles, _t('neu im Checkout'), 'showCheckoutList()', 'var(--amber)')}
  </div>`);

  setLeftBody(`<div class="db-wrap">
    ${head}${kpis}${todoHtml}
    <div class="db-cols">
      <div class="db-col-main">${werkstatt}${auftraege}</div>
      <div class="db-col-side">${geld}${lager}${plm}</div>
    </div>
    ${_dashStats(d.stats)}
  </div>`);
}

// ── HISTORIE ──────────────────────────────────────────────────
// Aktionen der Historie: Der Server schreibt sie deutsch in die Datenbank (auch
// alle alten Einträge). Angezeigt wird die Übersetzung, Unbekanntes bleibt wie
// es ist. Die Details sind aufgezeichnete Werte und bleiben unverändert.
const _HISTORY_ACTIONS = [
  _k('Abgelehnt'), _k('Angebot erstellt'), _k('Angelegt'), _k('Artikel-Nr. vergeben'), _k('Ausgecheckt'),
  _k('Beleg angehängt'), _k('Beleg gelöscht'), _k('Zahlung'), _k('Preis übernommen'), _k('Teillieferung erhalten'), _k('Wareneingang'),
  _k('BOM importiert'), _k('BOM: Position entfernt'), _k('BOM: Position hinzugefügt'), _k('BOM: Revision'),
  _k('Beschreibung geändert'), _k('Bestätigt'), _k('Datei gelöscht'), _k('Datei hinzugefügt'),
  _k('Dokument gelöscht'), _k('Dokument hochgeladen'), _k('Druckparameter'), _k('Druckparameter geändert'),
  _k('ECO'), _k('Eigenschaften geändert'), _k('Eingecheckt'), _k('Erledigt'), _k('Erstellt'),
  _k('Fertigungshinweis entfernt'), _k('Fertigungshinweis gesetzt'), _k('Gelöscht'), _k('Genehmigt'),
  _k('Gewicht geändert'), _k('Geändert'), _k('Importiert'), _k('In Umsetzung'), _k('Item erhalten'),
  _k('Item gelöscht'), _k('Klassifizierung entfernt'), _k('Klassifizierung umbenannt'),
  _k('Konstruktionshinweis entfernt'), _k('Konstruktionshinweis gesetzt'), _k('Kundenhinweis entfernt'),
  _k('Kundenhinweis gesetzt'), _k('Material abgebucht'), _k('Neue Revision'), _k('Person angelegt'),
  _k('Person geändert'), _k('Position entfernt'), _k('Position geändert'), _k('Position hinzugefügt'),
  _k('Preis geändert'), _k('Produktionsauftrag erzeugt'), _k('Prüfung'), _k('Revision'),
  _k('Sicherung erstellt'), _k('Sicherung wiederhergestellt'), _k('Stand fixiert'), _k('Stand gelöst'),
  _k('Stand korrigiert'), _k('Variante entfernt'), _k('Variante verknüpft'), _k('Verschoben'),
  _k('Änderungsantrag'), _k('Änderungsantrag umsetzen')
];
function _histAction(a) {
  const s = String(a || '');
  if (s.startsWith('Status → ')) return _t('Status') + ' → ' + s.slice('Status → '.length);
  return _t(s);
}
let _changelogRows = [], _changelogKind = 'plm';
const HISTORY_TYPE_LABEL = { item: 'Item', revision: 'Revision', project: _t('Projekt'), order: _t('Auftrag'),
  delivery: _t('Produktionsauftrag'), customer: _t('Kunde'), inventory: _t('Lagerartikel'), raw_material: _t('Rohmaterial'), settings: _t('Einstellungen'),
  user: 'Person', ecr: _t('Änderungsantrag'), supplier: _t('Lieferant'), purchase_order: _t('Bestellung') };
function exportChangelog() {
  if (!_changelogRows.length) { toast(_t('Keine Daten zum Exportieren'),'warn'); return; }
  const header = [_t('Datum'),_t('Zeit'),'Person',_t('Typ'),_t('Referenz'),_t('Bezeichnung'),_t('Aktion'),'Details'];
  const csvRows = _changelogRows.map(r => {
    const local = r.created_at ? parseDbDate(r.created_at) : null;
    const date = local ? local.toLocaleDateString(LOCALE, { day:'2-digit', month:'2-digit', year:'numeric' }) : '';
    const time = local ? local.toLocaleTimeString(LOCALE, { hour:'2-digit', minute:'2-digit' }) : '';
    return [date, time, r.user_name || '', HISTORY_TYPE_LABEL[r.entity_type] || r.entity_type || '', r.ref||'', r.label||'', _histAction(r.action), r.details||''];
  });
  const csv = [header, ...csvRows].map(row => row.map(c => '"'+String(c).replace(/"/g,'""')+'"').join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = 'data:text/csv;charset=utf-8,﻿' + encodeURIComponent(csv);
  a.download = (_changelogKind === 'erp' ? 'erp-verlauf-' : 'historie-') + new Date().toISOString().slice(0,10) + '.csv';
  a.click();
}
// Klick auf die Referenz öffnet den Datensatz, um den es geht
function _historyOpen(r) {
  if (r.item_id) return `gotoPlmItem(${r.item_id})`;
  if (r.entity_type === 'project' && r.project_id) return `openProject(${r.project_id})`;
  if (r.entity_type === 'order') return `gotoView('orders').then(()=>openOrderDetail(${r.entity_id}))`;
  if (r.entity_type === 'delivery') return `gotoView('deliveries').then(()=>openDeliveryDetail(${r.entity_id}))`;
  if (r.entity_type === 'customer') return `gotoView('customers').then(()=>openCustomerDetail(${r.entity_id}))`;
  if (r.entity_type === 'ecr') return `gotoView('ecr').then(()=>openEcrDetail(${r.entity_id}))`;
  if (r.entity_type === 'supplier') return `gotoView('purchasing').then(()=>openSupplierDetail(${r.entity_id}))`;
  if (r.entity_type === 'purchase_order') return `gotoView('purchasing').then(()=>openPoDetail(${r.entity_id}))`;
  return '';
}
// kind 'plm': Historie (Projekte, Items, Revisionen …); 'erp': ERP-Verlauf, nur für Admins
async function renderChangelog(kind = 'plm') {
  const erp = kind === 'erp';
  setLeftHeader(_t('Historie'), `
    <button class="btn btn-ghost btn-sm" onclick="renderChangelog('${kind}')">${_t('↺ Aktualisieren')}</button>
    <button class="btn btn-ghost btn-sm" onclick="exportChangelog()">&#x2B07; CSV</button>`);
  // Zwei Tabs: PLM für alle, ERP (Belege, Kunden, Einkauf) nur für Admins
  setLeftTabs('changelog', erp ? 'erplog' : 'changelog');
  setLeftBody(`<div class="empty"><div class="empty-icon" style="font-size:20px">⏳</div><div class="empty-text">${_t('Lade…')}</div></div>`);
  const rows = await api((erp ? '/api/erp-log' : '/api/changelog') + '?limit=2000');
  _changelogRows = rows;
  _changelogKind = kind;
  if (!rows.length) {
    setLeftBody(`<div class="empty"><div class="empty-icon">📋</div><div class="empty-text">${_t('Noch keine Einträge')}</div></div>`);
    return;
  }
  const actionIcon = a => {
    if (/hinzugefügt|angelegt|Erstellt|hochgeladen|Neue Revision/.test(a)) return '✚';
    if (/gelöscht|entfernt/i.test(a)) return '✕';
    if (a.includes('Status')) return '⇄';
    if (a.includes('hinweis')) return '⚠';
    if (a.includes('ECO')) return '⚡';
    if (/Stand|fixiert/.test(a)) return '🔒';
    if (/BOM|Stückliste/.test(a)) return '📋';
    if (a.includes('Druckparameter')) return '🖨';
    if (a.includes('Sicherung')) return '💾';
    if (/Geändert|geändert|gespeichert|umbenannt|korrigiert/.test(a)) return '✏';
    return '·';
  };
  const typeColor = t => ({item:'var(--blue)',revision:'var(--teal)',project:'var(--amber)'}[t]||'var(--t3)');
  const itemTypeIcon = t => _itemChip(t, 16);

  // Group by date
  const byDate = {};
  rows.forEach(r => {
    const d = r.created_at ? parseDbDate(r.created_at).toLocaleDateString('sv-SE') : '?';   // JJJJ-MM-TT in Ortszeit
    (byDate[d] = byDate[d]||[]).push(r);
  });

  const html = Object.entries(byDate).map(([date, entries]) => `
    <div style="margin-bottom:18px">
      <div style="font-family:var(--mono);font-size:13px;color:var(--t3);letter-spacing:1px;text-transform:uppercase;padding:4px 0;border-bottom:1px solid var(--line);margin-bottom:6px">${date}</div>
      ${entries.map(r => `
        <div style="display:flex;gap:10px;padding:7px 6px;border-radius:var(--r);transition:background .1s" onmouseover="this.style.background='var(--bg3)'" onmouseout="this.style.background=''">
          <div style="width:18px;text-align:center;flex-shrink:0;font-size:13px;margin-top:1px">${actionIcon(r.action)}</div>
          <div style="flex:1;min-width:0">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
              <span style="font-size:13px;font-weight:500">${esc(_histAction(r.action))}</span>${_clUser(r)}
              ${r.ref ? `<span style="font-family:var(--mono);font-size:13px;color:var(--blue);cursor:pointer" onclick="${_historyOpen(r)}">${r.item_type ? itemTypeIcon(r.item_type) : ({ project: '📁', order: '📋', delivery: '🚚', customer: '👤', ecr: '🛠', supplier: '🏭', purchase_order: '🛒' }[r.entity_type] || '')} ${esc(r.ref)}</span>` : ''}
            </div>
            ${r.details ? `<div style="font-size:13px;color:var(--t3);margin-top:2px;${erp ? 'line-height:1.5' : 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:380px'}">${esc(r.details)}</div>` : ''}
            ${r.label ? `<div style="font-size:13px;color:var(--t2);margin-top:1px">${esc(r.label)}</div>` : ''}
          </div>
          <div style="font-family:var(--mono);font-size:11px;color:var(--t3);flex-shrink:0;white-space:nowrap;margin-top:2px">${r.created_at ? parseDbDate(r.created_at).toLocaleTimeString(LOCALE,{hour:'2-digit',minute:'2-digit'}) : ''}</div>
        </div>`).join('')}
    </div>`).join('');

  setLeftBody(`<div style="padding-bottom:20px">${html}</div>`);
}
