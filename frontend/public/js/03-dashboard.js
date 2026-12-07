// 03-dashboard.js — Dashboard und Historie
// Teil der aufgeteilten app.js; klassische Scripts mit gemeinsamem globalem Scope,
// Ladereihenfolge siehe index.html.
// ── DASHBOARD ─────────────────────────────────────────────────
// Nur was offen ist: Produktion, Aufträge, Angebote, Freigabe, Lager. Leere
// Bereiche erscheinen nicht, Fristen stehen direkt in der Zeile.
const DASH_MAX = 8;   // mehr pro Bereich → Link auf die ganze Liste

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

// Offene Beträge neben dem Umsatz — überfällig in Rot
function _dashPayments(p) {
  if (!p || (!p.receivable_total && !p.payable_total)) return '';
  const part = (label, total, overdue) => total ? `<span>${label} <span style="font-family:var(--mono);color:var(--t2);margin-left:4px">${fmtCHF(total)}</span>${
    overdue ? ` <span style="color:var(--red)">${_t('davon {amount} überfällig', { amount: fmtCHF(overdue) })}</span>` : ''}</span>` : '';
  return part(_t('Kunden schulden'), p.receivable_total, p.receivable_overdue) + part(_t('Zu bezahlen'), p.payable_total, p.payable_overdue);
}

// Kennzahlen zur Datenbank — ruhig am Ende, die offenen Dinge stehen oben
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
  const v = st.version || {};
  const group = (title, rows) => `<div>
      <div style="font-family:var(--mono);font-size:11px;letter-spacing:1px;text-transform:uppercase;color:var(--t4);margin-bottom:4px">${title}</div>
      ${rows.map(([k, val]) => `<div style="display:flex;justify-content:space-between;gap:12px;padding:3px 0;font-size:13px">
        <span style="color:var(--t3);white-space:nowrap">${k}</span><span style="font-family:var(--mono);color:var(--t2);text-align:right;white-space:nowrap">${val ?? '—'}</span></div>`).join('')}
    </div>`;
  return `<div style="background:var(--bg1);border:1px solid var(--line);border-radius:var(--r);padding:12px 16px;margin-top:4px">
    <div style="font-size:13px;font-weight:600;margin-bottom:10px">${_t('Datenbank')}</div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px 28px">
      ${group('PLM', [[_t('Projekte'), num(st.projects)], [_t('Baugruppen'), num(st.assemblies)], [_t('Teile'), num(st.parts)],
        [_t('Dokumente'), num(st.documents)], [_t('Freigegeben'), num(st.released)], [_t('Revisionen'), num(st.revisions)],
        [_t('Normteile'), num(st.standard_parts)]])}
      ${group('ERP', [[_t('Kunden'), num(st.customers)], [_t('Aufträge'), num(st.orders)], [_t('Geliefert'), num(st.delivered)],
        [_t('Erfasste Zeit'), _fmtDur(st.hours)]])}
      ${group(_t('Daten'), [[_t('Dateien'), st.files ? `${num(st.files)} · ${fmtSize(st.files_bytes)}` : '0'],
        [_t('Datenbank'), fmtSize(st.db_bytes)], [_t('Letzte Sicherung'), when(st.last_backup)],
        [_t('Im Einsatz seit'), st.since ? fmtD(st.since) : null],
        [_t('PLM-Version'), v.version ? 'v' + esc(v.version) + (v.dirty ? _t(' · geändert') : '') : null]])}
    </div>
  </div>`;
}

async function renderDashboard() {
  const today = new Date().toLocaleDateString(LOCALE, { weekday:'long', day:'numeric', month:'long', year:'numeric' });
  setLeftHeader('Dashboard', `<span style="font-size:13px;color:var(--t3);font-family:var(--mono)">${today}</span><button class="btn btn-ghost btn-sm" style="margin-left:8px" onclick="renderDashboard()">↺</button>`);
  closeDetail();
  setLeftBody(`<div class="empty"><div class="empty-icon" style="font-size:20px;opacity:.4">⏳</div><div class="empty-text" style="font-size:13px">${_t('Lade…')}</div></div>`);
  const d = await api('/api/dashboard');

  const row = (onclick, left, title, sub, right) => `
    <div onclick="${onclick}" style="display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:var(--r-sm);cursor:pointer;transition:background .12s" onmouseover="this.style.background='var(--bg3)'" onmouseout="this.style.background=''">
      <div style="flex-shrink:0">${left}</div>
      <div style="flex:1;min-width:0">
        <div style="font-size:13px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${title}</div>
        ${sub ? `<div style="font-size:13px;color:var(--t3);margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${sub}</div>` : ''}
      </div>
      <div style="flex-shrink:0;display:flex;flex-direction:column;align-items:flex-end;gap:2px">${right}</div>
    </div>`;
  // link: Ziel für „Liste →" — ein Ansichtsname oder ein eigener Aufruf
  const section = (title, list, view, render, link = `gotoView('${view}')`, extra = '') => !list.length ? '' : `
    <div style="background:var(--bg1);border:1px solid var(--line);border-radius:var(--r);padding:10px 6px 6px;margin-bottom:12px">
      <div style="display:flex;align-items:baseline;gap:8px;padding:0 10px 6px">
        <span style="font-size:13px;font-weight:600">${title}</span>
        <span style="font-family:var(--mono);font-size:13px;color:var(--t3)">${list.length}</span>${extra}
        ${view ? `<span onclick="${link}" style="margin-left:auto;font-size:13px;color:var(--blue);cursor:pointer">${list.length > DASH_MAX ? _t('alle {n} →', { n: list.length }) : _t('Liste →')}</span>` : ''}
      </div>
      ${list.slice(0, DASH_MAX).map(render).join('')}
    </div>`;
  const money = v => `<span style="font-family:var(--mono);font-size:13px;color:var(--t1)">${fmtCHF(v || 0)}</span>`;
  const who = x => `${esc(x.number)} · ${esc(x.customer_name || '—')}`;

  const sections = [
    section(_t('Rückmeldungen'), d.openFeedback || [], 'feedback', f => row(`openFeedbackDetail(${f.id})`,
      `<span title="${FEEDBACK_KIND[f.kind].label}">${FEEDBACK_KIND[f.kind].icon}</span>`, esc(_feedbackTitle(f.text)),
      `${esc(f.user_name || '—')} · ${fmtDate(f.created_at)}`,
      `<span style="font-size:13px;color:${FEEDBACK_KIND[f.kind].color}">${FEEDBACK_KIND[f.kind].label}</span>`),
      'showFeedbackList()'),
    section(_t('Produktion'), d.openDeliveries, 'deliveries', x => row(`gotoView('deliveries');openDeliveryDetail(${x.id})`,
      stBadge('delivery', x.status), esc(x.title), who(x), _dashDue(x.delivery_date, 'delivery'))),
    // Zahlungen: offene Kundenrechnungen und zu bezahlende Lieferantenrechnungen
    section(_t('Offene Rechnungen'), d.payments?.receivable || [], 'orders', o => row(`gotoView('orders');openOrderDetail(${o.id})`,
      '<span style="font-size:15px" title="' + _t('Rechnung an Kunde') + '">🧾</span>', esc(o.title), who(o),
      `<span style="font-family:var(--mono);font-size:13px;color:var(--t1)">${fmtPay(o.total)}</span>` + (o.due_date ? _dashDue(o.due_date, 'invoice') : '')),
      `_orderFilter={text:'',status:'',dateFrom:'',dateTo:'',pay:'open'};gotoView('orders')`),
    section(_t('Zu bezahlen'), d.payments?.payable || [], 'purchasing', p => row(`gotoView('purchasing').then(()=>openPoDetail(${p.id}))`,
      '<span style="font-size:15px" title="' + _t('Rechnung vom Lieferanten') + '">💳</span>', esc(p.supplier_name || '—'),
      [p.number, p.supplier_invoice_no ? _t('Rechnung {nr}', { nr: p.supplier_invoice_no }) : ''].filter(Boolean).map(esc).join(' · '),
      money(p.total) + (p.due_date ? _dashDue(p.due_date, 'invoice') : `<span style="font-size:13px;color:var(--t4)">${_t('ohne Fälligkeit')}</span>`)),
      `_poFilter={text:'',status:'',pay:'open'};_setPurchasingTab('orders',false);gotoView('purchasing')`),
    section(_t('Aufträge'), d.openOrders, 'orders', o => row(`gotoView('orders');openOrderDetail(${o.id})`,
      stBadge('order', o.status), esc(o.title), who(o), money(o.total) + _dashDue(o.delivery_date, 'order'))),
    section(_t('Angebote'), d.openQuotes, 'orders', q => row(`gotoView('orders');openOrderDetail(${q.id})`,
      stBadge('order', q.status), esc(q.title), who(q), money(q.total) + _dashDue(q.valid_until, 'quote'))),
    section(_t('Zur Freigabe'), d.inReview, '', r => row(`gotoPlmItem(${r.id})`,
      _itemChip(r.item_type, 18), esc(r.name), `${esc(r.item_number)} · ${esc(r.project_number)}`,
      `<span class="status st-REV">rev${esc(r.rev)}</span>`)),
    // Alle Checkouts; ab 14 Tagen gelb, ab 30 rot — damit keiner vergessen geht
    section(_t('Ausgecheckt'), d.checkouts || [], '', c => {
      const days = Math.floor((Date.now() - new Date(c.since)) / 86400000);
      const col = days > 30 ? 'var(--red)' : days > 14 ? 'var(--amber)' : 'var(--t3)';
      return row(`gotoPlmItem(${c.item_id})`, _itemChip(c.item_type, 18), esc(c.name),
        `${esc(c.item_number)} · ${c.this_pc ? _t('auf diesem PC') : _t('auf {host}', { host: esc(c.host) })}`,
        `<span style="font-size:13px;color:${col};white-space:nowrap" title="${_t('Ausgecheckt am {date}', { date: fmtD(c.since) })}">${
          days < 1 ? _t('seit heute') : days === 1 ? _t('seit gestern') : _t('seit {n} Tagen', { n: days })}</span>`);
    }),
    section(_t('Änderungen'), d.openEcrs || [], 'ecr', e => row(`gotoView('ecr').then(() => openEcrDetail(${e.id}))`,
      ecrBadge(e.status), esc(e.title), `${esc(e.number)} · ${e.item_count} ${e.item_count === 1 ? _t('Teil') : _t('Teile')}`, '')),
    section(_t('Lager nachbestellen'), d.lowStock, 'inventory', i => {
      const col = i.stock_qty < i.min_qty ? 'var(--red)' : 'var(--amber)';
      const open = i.kind === 'rm' ? `gotoView('rawmaterials').then(()=>openRawMatDetail(${i.id}))` : `gotoView('inventory');openInventoryDetail(${i.id})`;
      return row(open,
        `<span style="display:block;width:7px;height:7px;border-radius:50%;background:${col}"></span>`,
        (i.kind === 'rm' ? '🧵 ' : '') + esc(i.name), [i.color, i.material].filter(Boolean).map(esc).join(' · '),
        `<span style="font-family:var(--mono);font-size:13px;color:${col}">${fmtN(i.stock_qty, 1)} / min ${fmtN(i.min_qty, 1)} ${esc(_unit(i.unit))}</span>`
        + (i.open_po
          ? `<span class="chip" style="font-size:11px" onclick="event.stopPropagation();_gotoPo(${i.open_po.id})" title="${_t('Schon nachbestellt — Bestellung öffnen')}">🛒 ${esc(i.open_po.number)}</span>`
          : `<button class="btn btn-ghost btn-sm" style="font-size:12px;padding:1px 7px" onclick="event.stopPropagation();reorderArticles([{kind:'${i.kind}',id:${i.id}}])" title="${_t('Bestellung im Entwurf anlegen — Lieferant und Preis der letzten Bestellung')}">${_t('🛒 Nachbestellen')}</button>`));
    }, `gotoView('inventory')`, (() => {
      const todo = (d.lowStock || []).filter(i => !i.open_po);
      return todo.length > 1 ? `<button class="btn btn-ghost btn-sm" style="font-size:12px;padding:1px 8px" onclick='reorderArticles(${JSON.stringify(todo.map(i => ({ kind: i.kind, id: i.id })))})'>${_t('🛒 Alle {n} nachbestellen', { n: todo.length })}</button>` : '';
    })()),
  ].join('');

  const month = new Date().toLocaleDateString(LOCALE, { month: 'long' });
  setLeftBody(`<div style="max-width:760px;padding-bottom:24px">
    <div style="display:flex;gap:18px;align-items:baseline;flex-wrap:wrap;margin-bottom:14px;font-size:13px;color:var(--t3)">
      <span>${_t('Umsatz {month}', { month })} <strong style="font-family:var(--mono);color:var(--t1);font-size:15px;margin-left:4px">${fmtCHF(d.revenueMonth || 0)}</strong></span>
      <span>${_t('gesamt')} <span style="font-family:var(--mono);color:var(--t2);margin-left:4px">${fmtCHF(d.revenueTotal || 0)}</span></span>
      ${_dashPayments(d.payments)}
    </div>
    ${sections || `<div class="empty"><div class="empty-icon" style="color:var(--green)">✓</div><div class="empty-text">${_t('Nichts offen — alles erledigt.')}</div></div>`}
    ${!d.openFeedback?.length && d.doneFeedback ? `<div style="font-size:13px;color:var(--t3);margin:0 0 12px 2px">
      ${_t('Rückmeldungen: alle {n} erledigt', { n: d.doneFeedback })} · <span onclick="showFeedbackList()" style="color:var(--blue);cursor:pointer">${_t('Liste →')}</span></div>` : ''}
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
