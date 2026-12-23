// 07-erp-crud.js — Kunden/Aufträge CRUD, Positionen, Stücklisten-Import
// Teil der aufgeteilten app.js; klassische Scripts mit gemeinsamem globalem Scope,
// Ladereihenfolge siehe index.html.
// ── CUSTOMERS CRUD ────────────────────────────────────────────
let editingCustomerId = null;
async function openCustomerModal(id) {
  editingCustomerId = id||null;
  if (id) {
    const c = state.customers.find(x=>x.id===id) || await api(`/api/customers/${id}`);
    set('cm-name',c.name); set('cm-email',c.email); set('cm-phone',c.phone);
    set('cm-street',c.street||''); set('cm-plz',c.postal_code||'');
    set('cm-city',c.city||''); set('cm-country',c.country||_t('Schweiz'));
    set('cm-notes',c.notes||'');
    document.getElementById('cm-title').textContent=_t('Kunde bearbeiten');
  } else {
    ['cm-name','cm-email','cm-phone','cm-street','cm-plz','cm-city','cm-notes'].forEach(f=>set(f,''));
    set('cm-country',_t('Schweiz'));
    document.getElementById('cm-title').textContent=_t('Neuer Kunde');
  }
  set('cm-id',id||''); openModal('customerModal');
}

async function saveCustomer() {
  const name=V('cm-name'); if(!name) return toast(_t('Name fehlt'),'err');
  const body={name,email:V('cm-email'),phone:V('cm-phone'),
    street:V('cm-street'),postal_code:V('cm-plz'),city:V('cm-city'),country:V('cm-country')||_t('Schweiz'),
    notes:V('cm-notes')};
  const c = editingCustomerId
    ? await api(`/api/customers/${editingCustomerId}`,'PUT',body)
    : await api('/api/customers','POST',body);
  toast(_t('Gespeichert'),'ok'); closeModal('customerModal');
  await renderCustomers(); openCustomerDetail(c.id); loadStats();
}

async function delCustomer(id) {
  const c = (state.customers||[]).find(x => x.id === id);
  if(!confirm(_t('Kunde {name} löschen?', { name: c ? c.number+' '+c.name : '' }) + '\n' + _t('Bestehende Aufträge behalten den Kundennamen.'))) return;
  await api(`/api/customers/${id}`,'DELETE'); toast(_t('Gelöscht'),'ok');
  if (state.customerDetailId === id) { closeDetail(); state.customerDetailId = null; }
  renderCustomers(); loadStats();
}

// ── ORDERS CRUD ───────────────────────────────────────────────
let editingOrderId = null;
function onCustChange(pfx) {
  const sel = document.getElementById(pfx+'-customer');
  const inp = document.getElementById(pfx+'-customer-free');
  if (inp) inp.style.display = sel.value === '__free__' ? '' : 'none';
}
function setCustFields(pfx, customer_id, customer_name_free) {
  const sel = document.getElementById(pfx+'-customer');
  const inp = document.getElementById(pfx+'-customer-free');
  if (customer_name_free && !customer_id) {
    sel.value = '__free__';
    if (inp) { inp.style.display = ''; inp.value = customer_name_free; }
  } else {
    sel.value = customer_id || '';
    if (inp) { inp.style.display = 'none'; inp.value = ''; }
  }
}
// Kunde suchen und wählen (Auftrag 'om', Projekt 'pm'): Treffer aus der
// Kundenliste oder der eingegebene Name als Freitext
const _pickEl = (pfx, kind, part = '') => document.getElementById(`${pfx}-${kind}${part ? '-' + part : ''}`);
const _pickRow = (onclick, html) => `<div class="pick-row" onclick="${onclick}">${html}</div>`;
function _pickShow(pfx, kind, label) {
  _pickEl(pfx, kind, 'search').value = '';
  _pickEl(pfx, kind, 'results').style.display = 'none';
  _pickEl(pfx, kind, 'name').textContent = label;
  _pickEl(pfx, kind, 'selected').style.display = label ? 'flex' : 'none';
}
let _custTimer = null;
function searchCustomerFor(pfx, q) {
  clearTimeout(_custTimer);
  const res = _pickEl(pfx, 'customer', 'results');
  _pickEl(pfx, 'customer', 'selected').style.display = 'none';
  if (!q) { res.style.display = 'none'; return; }
  _custTimer = setTimeout(() => {
    const ql = q.toLowerCase();
    const matches = (state.customers || []).filter(c => c.name.toLowerCase().includes(ql) || (c.number || '').toLowerCase().includes(ql));
    const qArg = esc(JSON.stringify(q));
    res.innerHTML = (matches.length
      ? matches.map(c => _pickRow(`selectCustomerFor('${pfx}',${c.id})`, `<span class="pick-num">${esc(c.number)}</span><span>${esc(c.name)}</span>`)).join('')
      : `<div class="pick-muted">${_t('Keine Treffer')}</div>`)
      + _pickRow(`selectCustomerFreeFor('${pfx}',${qArg})`, `<span style="color:var(--t3)">✏ ${_t('"{q}" als Freitext verwenden', { q: esc(q) })}</span>`);
    res.style.display = 'block';
  }, 150);
}
function selectCustomerFor(pfx, id) {
  const c = (state.customers || []).find(x => x.id === +id);
  if (!c) return;
  _pickEl(pfx, 'customer').value = c.id;
  _pickEl(pfx, 'customer', 'free').style.display = 'none';
  _pickShow(pfx, 'customer', c.number + ' ' + c.name);
}
function selectCustomerFreeFor(pfx, name) {
  _pickEl(pfx, 'customer').value = '__free__';
  const free = _pickEl(pfx, 'customer', 'free');
  free.value = name; free.style.display = '';
  _pickShow(pfx, 'customer', '✏ ' + name);
}
function clearCustomerFor(pfx) {
  _pickEl(pfx, 'customer').value = '';
  const free = _pickEl(pfx, 'customer', 'free');
  free.value = ''; free.style.display = 'none';
  _pickShow(pfx, 'customer', '');
}
// Kunde aus der Liste oder als Freitext setzen, wie er am Datensatz steht
function setCustomerFor(pfx, customerId, freeName) {
  clearCustomerFor(pfx);
  if (customerId) selectCustomerFor(pfx, customerId);
  else if (freeName) selectCustomerFreeFor(pfx, freeName);
}
// Gewählter Kunde: { id } aus der Liste oder { free } als Freitext
function _pickedCustomer(pfx) {
  const v = _pickEl(pfx, 'customer').value;
  if (v === '__free__') return { id: null, free: _pickEl(pfx, 'customer', 'free').value.trim() || null };
  return { id: v ? +v : null, free: null };
}

// Projekt zum Auftrag suchen und wählen. Ist noch kein Kunde gewählt, kommt
// der des Projekts mit.
let _projTimer = null;
const _projLabel = p => p.number + ' ' + p.name;
function searchProjectForOrder(q) {
  clearTimeout(_projTimer);
  const res = _pickEl('om', 'project', 'results');
  _pickEl('om', 'project', 'selected').style.display = 'none';
  if (!q) { res.style.display = 'none'; return; }
  _projTimer = setTimeout(() => {
    const ql = q.toLowerCase();
    const matches = (state.projects || []).filter(p => [p.number, p.name, p.customer_name].some(v => String(v || '').toLowerCase().includes(ql)));
    res.innerHTML = matches.length
      ? matches.slice(0, 30).map(p => _pickRow(`selectOrderProject(${p.id})`, `<span class="pick-num">${esc(p.number)}</span><span>${esc(p.name)}</span>${
          p.customer_name ? `<span class="pick-sub">${esc(p.customer_name)}</span>` : ''}`)).join('')
      : `<div class="pick-muted">${_t('Keine Treffer')}</div>`;
    res.style.display = 'block';
  }, 150);
}
function selectOrderProject(id, takeCustomer = true) {
  const p = (state.projects || []).find(x => x.id === +id);
  if (!p) return;
  _pickEl('om', 'project').value = p.id;
  _pickShow('om', 'project', _projLabel(p));
  if (takeCustomer && !_pickEl('om', 'customer').value) setCustomerFor('om', p.customer_id, p.customer_id ? null : p.customer_name);
}
function clearOrderProject() {
  _pickEl('om', 'project').value = '';
  _pickShow('om', 'project', '');
}
function getCustBody(pfx) {
  if (pfx === 'om') {
    const c = _pickedCustomer('om');
    return { customer_id: c.id, customer_name_free: c.free };
  }
  const sel = document.getElementById(pfx+'-customer');
  if (sel.value === '__free__') {
    return { customer_id: null, customer_name_free: document.getElementById(pfx+'-customer-free').value.trim() || null };
  }
  return { customer_id: sel.value || null, customer_name_free: null };
}

// preset: { customerId, projectId, status } — z.B. "+ Angebot" direkt aus dem
// Kunden oder "+ Auftrag" aus dem Projekt
async function openOrderModal(id, preset = {}) {
  editingOrderId=id||null;
  let users;
  [state.customers, state.projects, users] = await Promise.all([api('/api/customers'), api('/api/projects'), api('/api/users').catch(() => [])]);
  clearCustomerFor('om'); clearOrderProject();
  const o = id ? await api(`/api/orders/${id}`) : null;
  // Neu: wer den Auftrag anlegt; ohne Personen kein Feld
  _fillOrderContact(users, o ? o.contact_user_id : state.session?.user?.id);
  if (id) {
    set('om-title-f',o.title);
    setCustomerFor('om', o.customer_id, o.customer_name_free);
    if (o.project_id) selectOrderProject(o.project_id, false);
    document.getElementById('om-status').value=o.status;
    set('om-date',o.order_date||''); set('om-delivery',o.delivery_date||''); set('om-notes',o.notes||'');
    set('om-valid',o.valid_until||'');
    set('om-tax',o.tax_rate??''); set('om-disc',o.discount_pct??0); set('om-terms',o.payment_terms||'');
    document.getElementById('om-include-tax').checked = !!o.include_tax;
    set('om-hours', o.estimated_hours||0);
    document.getElementById('om-include-hours').checked = !!o.include_hours;
    document.getElementById('om-title').textContent=_t('Auftrag bearbeiten');
  } else {
    ['om-title-f','om-date','om-delivery','om-valid','om-notes','om-terms'].forEach(f=>set(f,''));
    document.getElementById('om-status').value=preset.status||'DRAFT';
    if (preset.customerId) selectCustomerFor('om', preset.customerId);
    // Aus dem Projekt: Projekt, sein Kunde und sein Name als Vorschlag für die Bezeichnung
    const pp = preset.projectId && state.projects.find(x => x.id === preset.projectId);
    if (pp) { selectOrderProject(pp.id); set('om-title-f', pp.name); }
    set('om-tax', state.settings.default_tax_rate ?? '');
    set('om-disc',0);
    set('om-terms', state.settings.default_payment_terms || '');
    set('om-hours', 0);
    document.getElementById('om-include-tax').checked = false;
    document.getElementById('om-include-hours').checked = false;
    document.getElementById('om-title').textContent=_t('Neuer Auftrag');
  }
  set('om-id',id||'');
  _syncOrderQuoteFields();
  const st = document.getElementById('om-status');
  if (st) st.onchange = _syncOrderQuoteFields;
  openModal('orderModal');
}

// Ansprechpartner auf den Belegen: aktive Personen, dazu die bisherige, falls deaktiviert.
// Leer: es steht die Person auf dem Beleg, die ihn erstellt.
function _fillOrderContact(users, selectedId) {
  const wrap = document.getElementById('om-contact-wrap'), sel = document.getElementById('om-contact');
  if (!wrap || !sel) return;
  const list = (users || []).filter(u => u.active || u.id === selectedId);
  wrap.style.display = list.length ? '' : 'none';
  sel.innerHTML = `<option value="">${_t('— wer den Beleg erstellt —')}</option>`
    + list.map(u => `<option value="${u.id}">${esc(u.name)}${u.job_title ? ' · ' + esc(u.job_title) : ''}</option>`).join('');
  sel.value = selectedId && list.some(u => u.id === selectedId) ? String(selectedId) : '';
}

// "Gültig bis" gehoert nur zur Angebotsphase. Ein neues Angebot bekommt das
// Datum aus der Einstellung "Angebot gültig (Tage)" vorgeschlagen.
function _syncOrderQuoteFields() {
  const isQuote = document.getElementById('om-status')?.value === 'QUOTE';
  const wrap = document.getElementById('om-valid-wrap');
  if (wrap) wrap.style.display = isQuote ? '' : 'none';
  const days = parseInt(state.settings?.quote_validity_days);
  if (isQuote && !editingOrderId && !V('om-valid') && days > 0) {
    const d = new Date(); d.setDate(d.getDate() + days);
    set('om-valid', d.toISOString().slice(0, 10));
  }
}

async function saveOrder() {
  const title=V('om-title-f'); if(!title) return toast(_t('Bezeichnung fehlt'),'err');
  const body={title,...getCustBody('om'),project_id:V('om-project')||null,status:document.getElementById('om-status').value,
    notes:V('om-notes'),order_date:V('om-date')||null,delivery_date:V('om-delivery')||null,
    valid_until:V('om-valid')||null,
    tax_rate:parseFloat(V('om-tax'))||0, discount_pct:parseFloat(V('om-disc'))||0,
    payment_terms:V('om-terms'), include_tax:document.getElementById('om-include-tax').checked?1:0,
    estimated_hours:parseFloat(V('om-hours'))||0, include_hours:document.getElementById('om-include-hours').checked?1:0};
  if (document.getElementById('om-contact-wrap')?.style.display !== 'none') body.contact_user_id = V('om-contact') || null;
  if (editingOrderId) {
    const r = await api(`/api/orders/${editingOrderId}`,'PUT',body);
    toast(_t('Gespeichert'),'ok'); closeModal('orderModal');
    if (r?.deliveries_delivered?.length) _afterOrderDelivered(r.deliveries_delivered);
    openOrderDetail(editingOrderId);
  } else {
    const o = await api('/api/orders','POST',body);
    toast(_t('Auftrag angelegt'),'ok'); closeModal('orderModal');
    // Auch aus Kunde oder Projekt angelegt: in die Aufträge wechseln
    await gotoView('orders'); openOrderDetail(o.id);
  }
  loadStats();
}

async function delOrder(id) {
  const o = state.orders.find(x => x.id === id) || await api(`/api/orders/${id}`);
  if(!confirm(_t('Auftrag {number} löschen?', { number: o.number }))) return;
  const r = await api(`/api/orders/${id}`,'DELETE'); toast(_delOrderMsg(r),'ok'); closeDetail(); renderOrders(); loadStats();
}
// Gelöscht — und wie viele Produktionsaufträge ohne Auftrag weiterbestehen
function _delOrderMsg(r) {
  const n = r?.deliveries_kept || 0;
  return n ? _t(n === 1 ? 'Auftrag gelöscht — 1 Produktionsauftrag bleibt ohne Auftrag' : 'Auftrag gelöscht — {n} Produktionsaufträge bleiben ohne Auftrag', { n })
    : _t('Auftrag gelöscht');
}

// ── AUFTRAGSPOSITIONEN ────────────────────────────────────────
function renderLineItems(items, orderId, taxRate, discountPct, includeTax) {
  const subtotal = items.reduce((s,i)=>s+(i.quantity*i.unit_price*(1-(i.discount_pct||0)/100)),0);
  const discAmt = subtotal * discountPct / 100;
  const net = subtotal - discAmt;
  const tax = includeTax ? net * taxRate / 100 : 0;
  const total = net + tax;
  const hasLineDiscount = items.some(i=>(i.discount_pct||0)>0);
  const showDiscount = hasLineDiscount || discountPct > 0;
  if (!items.length) return `<div style="color:var(--t3);font-size:13px;padding:8px 0">${_t('Noch keine Positionen')}</div>`;
  return `<div style="background:var(--bg0);border:1px solid var(--line);border-radius:var(--r);margin-bottom:10px">
    <table style="width:100%">
      <thead><tr>
        <th style="text-align:left;padding:7px 8px;font-family:var(--mono);font-size:11px;color:var(--t3);border-bottom:1px solid var(--line)">${_t('Beschreibung')}</th>
        <th style="text-align:right;padding:7px 8px;font-family:var(--mono);font-size:11px;color:var(--t3);border-bottom:1px solid var(--line);white-space:nowrap">${_t('Menge')}</th>
        <th style="text-align:right;padding:7px 8px;font-family:var(--mono);font-size:11px;color:var(--t3);border-bottom:1px solid var(--line);white-space:nowrap">${_t('Preis')}</th>
        ${showDiscount?`<th style="text-align:right;padding:7px 8px;font-family:var(--mono);font-size:11px;color:var(--t3);border-bottom:1px solid var(--line);white-space:nowrap">${_t('Rab.')}</th>`:''}
        <th style="text-align:right;padding:7px 8px;font-family:var(--mono);font-size:11px;color:var(--t3);border-bottom:1px solid var(--line);white-space:nowrap">Total</th>
        <th style="border-bottom:1px solid var(--line)"></th>
      </tr></thead>
      <tbody>
        ${items.map((i,idx)=>{
          const lineTotal = i.quantity*i.unit_price*(1-(i.discount_pct||0)/100);
          const isFirst = idx===0, isLast = idx===items.length-1;
          if (i.kind === 'design') return _designRow(i, orderId, isFirst, isLast, showDiscount, lineTotal);
          const mc = i.manufacturing_cost;
          const costTotal = mc ? mc.total * i.quantity : null;
          const margin = (costTotal != null) ? lineTotal - costTotal : null;
          const marginPct = (margin != null && costTotal > 0) ? (margin / costTotal * 100) : null;
          const marginColor = margin == null ? '' : margin < 0 ? 'color:var(--red)' : marginPct != null && marginPct < 15 ? 'color:var(--amber)' : 'color:var(--green)';
          const breakdown = mc ? [
            mc.material > 0 ? _t('Mat. {price}', { price: fmtChf(mc.material) }) : '',
            mc.machine  > 0 ? _t('Druck {price}', { price: fmtChf(mc.machine) }) : '',
            mc.work     > 0 ? _t('Arbeit {price}', { price: fmtChf(mc.work) }) : '',
            mc.setup    > 0 ? _t('Rüsten {price}', { price: fmtChf(mc.setup) }) : '',
          ].filter(Boolean).join(' + ') : '';
          const costHint = mc ? `<div style="font-size:11px;margin-top:3px;color:var(--t3)">
            ${_t('Herst./Stk.:')} <span style="font-family:var(--mono)">${fmtChf(mc.total)}</span>${breakdown ? ` <span style="color:var(--t4)">(${breakdown})</span>` : ''}
            ${i.quantity>1 ? ` · ${_t('Total:')} <span style="font-family:var(--mono)">${fmtChf(costTotal)}</span>` : ''}
            · ${_t('Marge:')} <span style="font-family:var(--mono);font-weight:600;${marginColor}">${fmtChf(margin)}${marginPct != null ? ` (${marginPct.toFixed(0)}%)` : ''}</span>
          </div>` : '';
          return `<tr style="border-bottom:1px solid var(--line)" onclick="openLineItemModal(${orderId},${i.id})">
            <td style="padding:3px 4px;width:28px" onclick="event.stopPropagation()">
              <div style="display:flex;flex-direction:column;gap:1px">
                <button class="btn btn-icon btn-ghost btn-sm" style="padding:0;height:14px;font-size:11px;opacity:${isFirst?0.2:1}" ${isFirst?'disabled':''} onclick="moveLineItem(${i.id},${orderId},'up')">▲</button>
                <button class="btn btn-icon btn-ghost btn-sm" style="padding:0;height:14px;font-size:11px;opacity:${isLast?0.2:1}" ${isLast?'disabled':''} onclick="moveLineItem(${i.id},${orderId},'down')">▼</button>
              </div>
            </td>
            <td style="padding:7px 8px;font-size:13px;cursor:pointer">
              ${esc(i.description)}
              ${i.notes?`<div style="font-size:13px;color:var(--t3)">${esc(i.notes)}</div>`:''}
              ${costHint}
            </td>
            <td style="padding:7px 8px;text-align:right;font-family:var(--mono);font-size:13px;white-space:nowrap">${i.quantity} ${_unit(i.unit)}</td>
            <td style="padding:7px 8px;text-align:right;font-family:var(--mono);font-size:13px;white-space:nowrap">${fmtChf(i.unit_price)}</td>
            ${showDiscount?`<td style="padding:7px 8px;text-align:right;font-family:var(--mono);font-size:13px;color:var(--amber)">${i.discount_pct||0}%</td>`:''}
            <td style="padding:7px 8px;text-align:right;font-family:var(--mono);font-size:13px">${fmtChf(lineTotal)}</td>
            <td style="padding:7px 8px;white-space:nowrap">
              ${i.item_id?`<button class="btn btn-ghost btn-sm" style="font-size:13px;padding:2px 6px;margin-right:2px" onclick="event.stopPropagation();openInventoryDeductModal(${i.id},${i.item_id},${i.quantity},'${orderId}')">📦</button>`:''}
              <button class="btn btn-icon btn-ghost btn-sm" onclick="event.stopPropagation();delLineItem(${i.id},${orderId})">✕</button>
            </td>
          </tr>`;
        }).join('')}
      </tbody>
    </table>
    <div style="padding:10px 12px;border-top:1px solid var(--line);font-size:13px">
      <div style="display:flex;justify-content:flex-end;gap:24px">
        <div style="text-align:right">
          ${discountPct>0?`<div style="color:var(--t3)">${_t('Zwischentotal:')} <span style="font-family:var(--mono)">${fmtChf(subtotal)}</span></div>
          <div style="color:var(--amber)">${_t('Rabatt {pct}%:', { pct: discountPct })} <span style="font-family:var(--mono)">-${fmtChf(discAmt)}</span></div>`:''}
          <div style="color:var(--t2)">${_t('Netto:')} <span style="font-family:var(--mono)">${fmtChf(net)}</span></div>
          ${includeTax?`<div style="color:var(--t3)">${_t('MwSt. {rate}%:', { rate: taxRate })} <span style="font-family:var(--mono)">${fmtChf(tax)}</span></div>`:''}
          <div style="font-size:13px;font-weight:600;margin-top:4px;color:var(--green)">${_t('Total:')} <span style="font-family:var(--mono)">${fmtPay(total)}</span></div>
        </div>
      </div>
    </div>
  </div>`;
}

// ── KONSTRUKTIONSPOSITION ─────────────────────────────────────
// Was zu konstruieren ist, direkt im Auftrag — wenn es kein eigenes Projekt
// gibt. Die Beschreibung bleibt intern, verrechnet wird nach Wahl (Stunden ×
// Satz), in die Produktion geht sie nie. Abgehakt verschwindet sie aus dem Dashboard.
function _designRow(i, orderId, isFirst, isLast, showDiscount, lineTotal) {
  const done = !!i.done_at;
  const cell = 'padding:7px 8px;text-align:right;font-family:var(--mono);font-size:13px;white-space:nowrap';
  const muted = v => i.billable ? v : `<span style="color:var(--t4)">—</span>`;
  return `<tr style="border-bottom:1px solid var(--line)" onclick="openDesignModal(${orderId},${i.id})">
    <td style="padding:3px 4px;width:28px" onclick="event.stopPropagation()">
      <div style="display:flex;flex-direction:column;gap:1px">
        <button class="btn btn-icon btn-ghost btn-sm" style="padding:0;height:14px;font-size:11px;opacity:${isFirst?0.2:1}" ${isFirst?'disabled':''} onclick="moveLineItem(${i.id},${orderId},'up')">▲</button>
        <button class="btn btn-icon btn-ghost btn-sm" style="padding:0;height:14px;font-size:11px;opacity:${isLast?0.2:1}" ${isLast?'disabled':''} onclick="moveLineItem(${i.id},${orderId},'down')">▼</button>
      </div>
    </td>
    <td class="design-pos${done ? ' done' : ''}" style="padding:7px 8px;font-size:13px;cursor:pointer">
      <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap">
        <input type="checkbox" ${done ? 'checked' : ''} title="${done ? _t('Erledigt — klicken, um wieder zu öffnen') : _t('Als erledigt abhaken')}"
          onclick="event.stopPropagation();_toggleDesignDone(${i.id},${orderId},this.checked)" style="width:15px;height:15px;cursor:pointer;accent-color:var(--green)">
        <span class="chip" style="color:var(--purple);border-color:var(--purple)">📐 ${_t('Konstruktion')}</span>
        <span class="design-title">${esc(i.description)}</span>
        ${i.billable ? '' : `<span class="chip" style="color:var(--t3)" title="${_t('Nicht auf Angebot und Rechnung')}">${_t('nur intern')}</span>`}
      </div>
      ${i.brief ? `<div class="design-brief">${esc(i.brief)}</div>` : ''}
      ${_designSollIst(i, orderId)}
    </td>
    <td style="${cell}">${i.quantity} ${_unit(i.unit)}</td>
    <td style="${cell}">${muted(fmtChf(i.unit_price))}</td>
    ${showDiscount ? `<td style="${cell};color:var(--amber)">${muted((i.discount_pct||0) + '%')}</td>` : ''}
    <td style="${cell}">${muted(fmtChf(lineTotal))}</td>
    <td style="padding:7px 8px;white-space:nowrap">
      <button class="btn btn-icon btn-ghost btn-sm" onclick="event.stopPropagation();delLineItem(${i.id},${orderId})">✕</button>
    </td>
  </tr>`;
}

// Soll/Ist unter der Konstruktionsposition: wo die Zeit gebucht wird, offerierte
// und gebuchte Stunden, Ist übernehmen bzw. zurück auf Soll
function _designSollIst(i, orderId) {
  const l = i.design_link;
  if (!l) return `<div class="design-si" style="color:var(--t4)">⏱ ${_t('Keine Zeit verknüpft — ✏ Bauteil oder Projekt wählen, um Soll und Ist zu vergleichen')}</div>`;
  const soll = i.planned_hours ?? i.quantity, ist = l.hours || 0;
  const over = soll > 0 && ist > soll + 0.001;
  const pct = soll > 0 ? Math.min(100, Math.round(ist / soll * 100)) : 0;
  const open = l.type === 'item' ? `gotoPlmItem(${l.id})` : `_gotoRecord('projects',${l.id})`;
  const diff = Math.abs(ist - i.quantity) > 0.001;
  const stop = 'event.stopPropagation();';
  return `<div class="design-si">
    <span>⏱ ${_t('Zeit an')}</span>
    <span class="design-si-link" onclick="${stop}${open}" title="${l.type === 'item' ? _t('Item öffnen') : _t('Projekt öffnen')}">${
      l.type === 'item' ? _itemChip(l.item_type, 14) : '📁'} <span style="font-family:var(--mono)">${esc(l.number)}</span> ${esc(l.name)}</span>
    <span>· ${_t('Soll')} <strong style="font-family:var(--mono)">${_fmtDur(soll)}</strong></span>
    <span>· ${_t('Ist')} <strong style="font-family:var(--mono);color:${over ? 'var(--amber)' : 'var(--green)'}">${_fmtDur(ist)}</strong></span>
    <span class="design-si-bar" title="${soll > 0 ? Math.round(ist / soll * 100) + '%' : ''}"><span style="width:${pct}%;background:${over ? 'var(--amber)' : 'var(--green)'}"></span></span>
    ${ist > 0 && diff ? `<button class="btn btn-ghost btn-sm" onclick="${stop}_designUseHours(${i.id},${orderId},'actual')" title="${_t('Stunden der Position auf das gebuchte Ist setzen — so kommt es auf die Rechnung')}">${_t('Ist übernehmen')}</button>` : ''}
    ${i.actual_taken_at && i.planned_hours != null ? `<button class="btn btn-ghost btn-sm" onclick="${stop}_designUseHours(${i.id},${orderId},'planned')" title="${_t('Wieder die offerierten Stunden verrechnen')}">${_t('Zurück auf Soll')}</button>` : ''}
  </div>`;
}
async function _designUseHours(itemId, orderId, use) {
  const r = await api(`/api/order-items/${itemId}/hours`, 'PUT', { use });
  toast(use === 'actual' ? _t('Ist übernommen: {time}', { time: _fmtDur(r.quantity) }) : _t('Zurück auf Soll: {time}', { time: _fmtDur(r.quantity) }), 'ok');
  refreshOrderPositionen(orderId);
}

// Wo die Konstruktionszeit gebucht wird: ein Item (Baugruppe samt Stückliste) oder ein Projekt
let _dzTimer = null;
function _dzLinkSearch(q) {
  clearTimeout(_dzTimer);
  const res = _pickEl('dz', 'link', 'results');
  if (!q) { res.style.display = 'none'; return; }
  _dzTimer = setTimeout(async () => {
    const ql = q.toLowerCase();
    const projects = (state.projects || []).filter(p => [p.number, p.name].some(v => String(v || '').toLowerCase().includes(ql))).slice(0, 5);
    const items = (await api('/api/items-all?q=' + encodeURIComponent(q)).catch(() => [])).filter(i => i.item_type !== 'doc').slice(0, 10);
    window._dzItems = items;
    res.innerHTML = projects.length || items.length
      ? projects.map(p => _pickRow(`_dzLinkSet('project',${p.id})`, `📁 <span class="pick-num">${esc(p.number)}</span><span>${esc(p.name)}</span><span class="pick-sub">${_t('Projekt, samt allen Teilen')}</span>`)).join('')
        + items.map(i => _pickRow(`_dzLinkSet('item',${i.id})`, `${_itemChip(i.item_type, 16)}<span class="pick-num">${esc(i.item_number)}</span><span>${esc(i.name)}</span>${
            i.item_type === 'asm' ? `<span class="pick-sub">${_t('samt Stückliste')}</span>` : ''}`)).join('')
      : `<div class="pick-muted">${_t('Keine Treffer')}</div>`;
    res.style.display = 'block';
  }, 150);
}
function _dzLinkSet(type, id, label) {
  if (!label) {
    const x = type === 'project' ? (state.projects || []).find(p => p.id === id) : (window._dzItems || []).find(i => i.id === id);
    label = x ? (type === 'project' ? '📁 ' + _projLabel(x) : x.item_number + ' ' + x.name) : '';
  }
  _pickEl('dz', 'link').value = type && id ? `${type}:${id}` : '';
  _pickShow('dz', 'link', label);
}

async function openDesignModal(orderId, itemId) {
  const o = await api(`/api/orders/${orderId}`);
  const i = itemId ? o.items.find(x => x.id === itemId) || null : null;
  if (!state.projects) state.projects = await api('/api/projects').catch(() => []);
  // Neue Konstruktion: vorgeschlagen ist das Projekt des Auftrags
  const l = i ? i.design_link : o.project_id ? { type: 'project', id: o.project_id, number: o.project_number, name: o.project_name } : null;
  const rate = parseFloat(state.settings?.hourly_rate) || 0;
  const billable = i ? !!i.billable : true;
  _showDynModal(`<div class="modal" style="max-width:560px">
    <div class="modal-head"><div class="modal-title">${i ? _t('Konstruktion bearbeiten') : _t('📐 Konstruktion hinzufügen')}</div>
      <button class="btn btn-icon btn-ghost" onclick="_hideDynModal()">✕</button></div>
    <div class="modal-body">
      <div class="form-row"><div class="fg"><label class="fl">${_t('Titel *')}</label>
        <input class="fi" id="dz-title" value="${esc(i?.description || '')}" placeholder="${_t('z.B. Konstruktion Bohrvorrichtung')}"></div></div>
      <div class="form-row"><div class="fg"><label class="fl">${_t('Was ist zu konstruieren?')}</label>
        <textarea class="ft" id="dz-brief" rows="7" placeholder="${_t('Anforderungen, Masse, Vorgaben des Kunden, offene Fragen …')}">${esc(i?.brief || '')}</textarea>
        <div style="font-size:12px;color:var(--t3);margin-top:4px">${_t('Nur intern — erscheint nicht auf Angebot, Rechnung oder in der Produktion.')}</div></div></div>
      <div class="form-row cols2">
        <div class="fg"><label class="fl">${i?.actual_taken_at ? _t('Stunden (verrechnet)') : _t('Stunden (geschätzt)')}</label>
          <input class="fi" id="dz-hours" type="number" step="0.25" min="0" value="${i ? i.quantity : ''}" placeholder="0">
          ${i?.actual_taken_at && i.planned_hours != null ? `<div style="font-size:12px;color:var(--t3);margin-top:4px">${_t('Ist übernommen · offeriert (Soll): {time}', { time: _fmtDur(i.planned_hours) })}</div>` : ''}</div>
        <div class="fg" style="display:flex;align-items:center;gap:8px;padding-top:20px">
          <input type="checkbox" id="dz-billable" ${billable ? 'checked' : ''} onchange="document.getElementById('dz-rate-wrap').style.display=this.checked?'':'none'" style="width:16px;height:16px;cursor:pointer">
          <label for="dz-billable" class="fl" style="cursor:pointer;margin:0">${_t('Verrechnen (auf Angebot und Rechnung)')}</label>
        </div>
      </div>
      <div class="form-row cols2" id="dz-rate-wrap" style="${billable ? '' : 'display:none'}">
        <div class="fg"><label class="fl">${_t('Stundensatz (CHF/h)')}</label>
          <input class="fi" id="dz-rate" type="number" step="0.05" min="0" value="${i && i.billable ? i.unit_price : rate || ''}"></div>
      </div>
      <div class="form-row"><div class="fg"><label class="fl">${_t('Zeit gebucht an (für Soll/Ist)')}</label>
        <div style="position:relative">
          <input class="fi" id="dz-link-search" placeholder="${_t('Bauteil, Baugruppe oder Projekt suchen…')}" oninput="_dzLinkSearch(this.value)" autocomplete="off">
          <div id="dz-link-results" class="pick-results" style="display:none"></div>
        </div>
        <input type="hidden" id="dz-link">
        <div id="dz-link-selected" class="pick-selected" style="display:none">
          <span id="dz-link-name"></span>
          <button type="button" class="btn btn-ghost btn-sm" onclick="_dzLinkSet(null,null,'')">✕</button>
        </div>
        <div style="font-size:12px;color:var(--t3);margin-top:4px">${_t('Dort erfasst du deine Konstruktionszeit. Die Position zeigt sie als Ist neben den offerierten Stunden (Soll).')}</div>
      </div></div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Abbrechen')}</button>
      <button class="btn btn-primary" onclick="_saveDesign(${orderId},${i ? i.id : 'null'})">${_t('Speichern')}</button>
    </div>
  </div>`);
  if (l) _dzLinkSet(l.type, l.id, (l.type === 'project' ? '📁 ' : '') + l.number + ' ' + l.name);
  document.getElementById('dz-title').focus();
}

async function _saveDesign(orderId, itemId) {
  const description = V('dz-title');
  if (!description) return toast(_t('Titel fehlt'), 'err');
  const billable = document.getElementById('dz-billable').checked;
  const [linkType, linkId] = (document.getElementById('dz-link').value || ':').split(':');
  const body = { kind: 'design', description, brief: document.getElementById('dz-brief').value,
    quantity: parseFloat(V('dz-hours')) || 1, unit: 'h', billable, unit_price: billable ? parseFloat(V('dz-rate')) || 0 : 0,
    design_item_id: linkType === 'item' ? +linkId : null, design_project_id: linkType === 'project' ? +linkId : null };
  if (itemId) {
    const o = await api(`/api/orders/${orderId}`);
    const before = o.items.find(x => x.id === itemId);
    await api(`/api/order-items/${itemId}`, 'PUT', { ...before, ...body });
  } else {
    await api(`/api/orders/${orderId}/items`, 'POST', body);
  }
  _hideDynModal();
  toast(_t('Gespeichert'), 'ok');
  await renderOrders(); openOrderDetail(orderId);
}

async function _toggleDesignDone(itemId, orderId, done) {
  await api(`/api/order-items/${itemId}/done`, 'PUT', { done });
  toast(done ? _t('Konstruktion erledigt') : _t('Konstruktion wieder offen'), 'ok');
  refreshOrderPositionen(orderId);
}

let _liSearchTimer;
async function searchItemsForLine(q) {
  clearTimeout(_liSearchTimer);
  const res = document.getElementById('li-plm-results');
  if (!q || q.length < 1) { res.style.display='none'; return; }
  _liSearchTimer = setTimeout(async () => {
    const items = await api('/api/items-all?exclude_phantom=1&q='+encodeURIComponent(q));
    if (!items.length) { res.innerHTML='<div style="padding:10px;font-size:13px;color:var(--t3)">' + _t('Keine Treffer') + '</div>'; res.style.display='block'; return; }
    res.innerHTML = items.map(i => {
      const rev = i.latest_revision;
      const icon = _itemChip(i.item_type, 18);
      return `<div onclick="selectLinkedItem(${i.id})"
        style="padding:9px 12px;cursor:pointer;display:flex;align-items:center;gap:8px;border-bottom:1px solid var(--line)"
        onmouseover="this.style.background='var(--bg3)'" onmouseout="this.style.background=''">
        <span>${icon}</span>
        <span style="font-family:var(--mono);font-size:13px;color:var(--blue)">${esc(i.item_number)}</span>
        <span style="flex:1;font-size:13px">${esc(i.name)}</span>
        <span style="font-size:13px;color:var(--t3)">${esc(i.project_name)}</span>
        ${rev?`<span class="status st-${rev.status}" style="margin-left:4px">rev${rev.rev}</span>`:''}
      </div>`;
    }).join('');
    res.style.display = 'block';
  }, 200);
}

async function selectLinkedItem(itemId) {
  document.getElementById('li-plm-search').value = '';
  document.getElementById('li-plm-results').style.display = 'none';
  const item = await api('/api/items/' + itemId).catch(() => null);
  if (!item) return;
  set('li-linked-plm-id', item.id);
  const sel = document.getElementById('li-plm-selected');
  document.getElementById('li-plm-badge').innerHTML = _itemChip(item.item_type, 15) + ' <span style="font-family:var(--mono)">' + esc(item.item_number) + '</span>';
  const dispWeight = item.effective_weight_g ?? item.weight_g;
  const extras = [];
  if (dispWeight != null) extras.push(`⚖ ${fmtN(dispWeight, 1)} g${item.effective_weight_g != null && item.weight_g == null ? ' ' + _t('(BOM)') : ''}`);
  if (item.default_price != null) extras.push(`VP: ${fmtCHF(item.default_price)}`);
  document.getElementById('li-plm-name').textContent = item.name + (item.project?.name ? ' · ' + item.project.name : '') + (extras.length ? ' · ' + extras.join(' · ') : '');
  sel.style.display = 'flex';
  if (!V('li-desc')) set('li-desc', item.item_number + ' – ' + item.name);
  if (item.default_price != null && !(parseFloat(V('li-price')) > 0)) set('li-price', item.default_price);
  window._liItem = item;
  _calcLiCost();
}

let _calcLiCostTimer;
function _calcLiCost() {
  clearTimeout(_calcLiCostTimer);
  _calcLiCostTimer = setTimeout(_doCalcLiCost, 150);
}

// ── AUS BOM KALKULIEREN ───────────────────────────────────────
// Alle Teile einer Baugruppe einzeln kalkulieren und als Positionen
// in den Auftrag übernehmen — auch in der Angebotsphase (QUOTE).
let _bomQItems = [];

async function openBomImport(orderId) {
  _bomQItems = [];
  if (!state.rawMaterials?.length) {
    state.rawMaterials = await api('/api/raw-materials').catch(() => []);
  }
  _showDynModal(`<div class="modal" style="max-width:780px;width:96vw">
    <div class="modal-head">
      <div class="modal-title">${_t('📦 Aus BOM kalkulieren')}</div>
      <button class="btn btn-icon btn-ghost" onclick="_hideDynModal()">✕</button>
    </div>
    <div class="modal-body">
      <div style="font-size:13px;color:var(--t3);margin-bottom:12px">
        ${_t('Baugruppe wählen → alle BOM-Teile werden einzeln kalkuliert und als Positionen übernommen.')}
      </div>
      <div style="position:relative;margin-bottom:14px">
        <input class="fi" id="bqm-search" placeholder="${_t('Baugruppe suchen (ASM)…')}" oninput="_bqmSearch(this.value)" autocomplete="off">
        <div id="bqm-results" style="display:none;position:absolute;z-index:300;left:0;right:0;top:100%;background:var(--bg2);border:1px solid var(--line2);border-radius:var(--r);box-shadow:0 8px 24px rgba(0,0,0,.5);max-height:200px;overflow-y:auto"></div>
      </div>
      <div id="bqm-asm-badge" style="display:none;background:var(--bg3);border:1px solid var(--blue);border-radius:var(--r);padding:7px 12px;margin-bottom:14px;font-size:13px;align-items:center;gap:8px">
        <span id="bqm-asm-label" style="font-family:var(--mono);color:var(--blue)"></span>
        <span id="bqm-asm-name" style="flex:1"></span>
      </div>
      <div class="form-row cols2" style="margin-bottom:12px">
        <div class="fg"><label class="fl">${_t('Rohmaterial (für alle Teile, optional)')}</label>
          <select class="fs" id="bqm-rawmat" onchange="_bqmCalcAll()">
            <option value="">${_t('— kein Rohmaterial —')}</option>
            ${(state.rawMaterials||[]).map(m => `<option value="${m.id}" data-unit="${esc(m.unit || 'pcs')}">${esc(m.name)} — ${fmtN(m.stock_qty,0)} ${_unit(m.unit)}</option>`).join('')}
          </select>
        </div>
        <div class="fg"><label class="fl">${_t('Stundenansatz (CHF/h)')}</label>
          <input class="fi" type="number" id="bqm-rate" value="${parseFloat(state.settings?.hourly_rate)||0}" min="0" step="1" oninput="_bqmCalcAll()">
        </div>
      </div>
      <div id="bqm-parts" style="display:none">
        <div class="sep-label" style="margin-top:0">${_t('BOM-Teile')}</div>
        <div id="bqm-parts-list" style="display:flex;flex-direction:column;gap:4px;max-height:340px;overflow-y:auto"></div>
        <div id="bqm-total" style="margin-top:10px;padding:10px 12px;background:var(--bg2);border:1px solid var(--line);border-radius:var(--r);font-size:13px"></div>
      </div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Abbrechen')}</button>
      <button class="btn btn-primary" id="bqm-add-btn" style="display:none" onclick="doBomImport(${orderId})">${_t('✓ Alle als Positionen übernehmen')}</button>
    </div>
  </div>`);
}

let _bqmSearchTimer;
function _bqmSearch(q) {
  clearTimeout(_bqmSearchTimer);
  const res = document.getElementById('bqm-results');
  if (!q || q.length < 1) { res.style.display = 'none'; return; }
  _bqmSearchTimer = setTimeout(async () => {
    const items = await api('/api/items-all?q=' + encodeURIComponent(q));
    const asms = items.filter(i => i.item_type === 'asm');
    if (!asms.length) { res.innerHTML = '<div style="padding:10px;font-size:13px;color:var(--t3)">' + _t('Keine Baugruppen gefunden') + '</div>'; res.style.display = 'block'; return; }
    res.innerHTML = asms.map(i => `
      <div onclick="_bqmSelectAsm(${i.id})"
        style="padding:9px 12px;cursor:pointer;display:flex;align-items:center;gap:8px;border-bottom:1px solid var(--line)"
        onmouseover="this.style.background='var(--bg3)'" onmouseout="this.style.background=''">
        <span>${_itemChip('asm', 16)}</span>
        <span style="font-family:var(--mono);font-size:13px;color:var(--blue)">${esc(i.item_number)}</span>
        <span style="flex:1;font-size:13px">${esc(i.name)}</span>
        <span style="font-size:13px;color:var(--t3)">${esc(i.project_name)}</span>
      </div>`).join('');
    res.style.display = 'block';
  }, 200);
}

async function _bqmSelectAsm(itemId) {
  document.getElementById('bqm-results').style.display = 'none';
  document.getElementById('bqm-search').value = '';
  document.getElementById('bqm-parts').style.display = 'block';
  document.getElementById('bqm-parts-list').innerHTML = '<div style="color:var(--t3);font-size:13px">' + _t('Lade BOM…') + '</div>';
  const item = await api('/api/items/' + itemId).catch(() => null);
  if (!item) { document.getElementById('bqm-parts-list').innerHTML = '<div style="color:var(--red);font-size:13px">' + _t('Fehler beim Laden') + '</div>'; return; }
  const badge = document.getElementById('bqm-asm-badge');
  document.getElementById('bqm-asm-label').textContent = item.item_number;
  document.getElementById('bqm-asm-name').textContent = item.name;
  badge.style.display = 'flex';

  const bom = await api(`/api/items/${item.id}/bom-for-quote`);
  if (!bom.length) {
    document.getElementById('bqm-parts-list').innerHTML = '<div style="color:var(--amber);font-size:13px">' + _t('⚠ Keine BOM-Teile gefunden') + '</div>';
    return;
  }
  _bomQItems = bom;
  _bqmRenderParts();
  await _bqmCalcAll();
  document.getElementById('bqm-add-btn').style.display = '';
}

function _bqmRenderParts() {
  const list = document.getElementById('bqm-parts-list');
  list.innerHTML = _bomQItems.map((b, i) => `
    <div style="background:var(--bg2);border:1px solid var(--line);border-radius:var(--r-sm);padding:8px 10px">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
        <span>${_itemChip(b.item_type, 15)}</span>
        <span style="font-family:var(--mono);font-size:13px;color:var(--blue)">${esc(b.item_number)}</span>
        <span style="flex:1;font-size:13px">${esc(b.name)}</span>
        <span style="font-size:11px;color:var(--t4);font-family:var(--mono)">${fmtN(b.quantity,0)} ${_unit(b.unit)}</span>
        ${b.weight_g!=null ? `<span style="font-size:11px;color:var(--t4)">⚖ ${fmtN(b.weight_g,1)}g</span>` : ''}
      </div>
      <div style="display:flex;align-items:center;gap:8px">
        <label style="font-size:11px;color:var(--t4);flex-shrink:0">${_t('Arbeitszeit/Stk (h):')}</label>
        <input type="number" id="bqm-h-${i}" value="" min="0" step="0.25" placeholder="0"
          style="width:70px;font-size:13px;background:var(--bg3);border:1px solid var(--line);border-radius:var(--r-xs);padding:2px 6px"
          oninput="_bqmCalcAll()">
        <span id="bqm-cost-${i}" style="font-size:13px;font-family:var(--mono);color:var(--t3);margin-left:auto"></span>
      </div>
    </div>`).join('');
}

async function _bqmCalcAll() {
  if (!_bomQItems.length) return;
  const rmId  = document.getElementById('bqm-rawmat')?.value;
  const rate  = parseFloat(document.getElementById('bqm-rate')?.value) || 0;
  const rm    = rmId ? (state.rawMaterials||[]).find(r => r.id === Number(rmId)) : null;
  let rmPrice = null;
  if (rmId) {
    const prices = await api(`/api/raw-materials/${rmId}/prices`).catch(() => []);
    rmPrice = prices[0]?.unit_price ?? null;
  }

  let grandTotal = 0;
  _bomQItems.forEach((b, i) => {
    const hours = parseFloat(document.getElementById(`bqm-h-${i}`)?.value) || 0;
    const qty   = b.quantity || 1;
    let costPerPiece = 0;

    const mc = b.manufacturing_cost;
    if (mc?.total > 0) costPerPiece += mc.total;

    if (rm && rmPrice != null && b.weight_g != null) {
      const rmWeight = parseFloat(rm.weight_g) || 0;
      if (rmWeight > 0) costPerPiece += (rmPrice / rmWeight) * b.weight_g;
    }
    if (hours > 0 && rate > 0) costPerPiece += hours * rate;

    const lineTotal = costPerPiece * qty;
    grandTotal += lineTotal;
    b._calcPrice = costPerPiece;
    b._calcHours = hours;
    const el = document.getElementById(`bqm-cost-${i}`);
    if (el) el.textContent = lineTotal > 0 ? `${fmtCHF(costPerPiece)}/Stk × ${qty} = ${fmtCHF(lineTotal)}` : '—';
  });

  const tot = document.getElementById('bqm-total');
  if (tot) tot.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center">
    <span style="color:var(--t3)">${_t('Gesamtkosten (alle Teile):')}</span>
    <strong style="font-family:var(--mono);font-size:15px;color:var(--blue)">${fmtCHF(grandTotal)}</strong>
  </div>`;
}

async function doBomImport(orderId) {
  if (!_bomQItems.length) return;
  const rmVal = document.getElementById('bqm-rawmat')?.value;
  for (const b of _bomQItems) {
    await api(`/api/orders/${orderId}/items`, 'POST', {
      item_id: b.id,
      description: b.item_number + ' – ' + b.name,
      quantity: b.quantity || 1,
      unit: b.unit || 'pcs',
      unit_price: b._calcPrice || 0,
      raw_material_id: rmVal ? parseInt(rmVal) : null,
      estimated_hours: b._calcHours || null,
      notes: ''
    });
  }
  _hideDynModal();
  toast(_t(_bomQItems.length === 1 ? '1 Position hinzugefügt' : '{n} Positionen hinzugefügt', { n: _bomQItems.length }), 'ok');
  await renderOrders();
  openOrderDetail(orderId);
}

// Marge pro Stück: Preis nach Positionsrabatt minus Herstellkosten; ohne
// Kosten oder Preis keine
function _liMargin(price, discPct, costPerPiece) {
  const p = parseFloat(price);
  if (!(costPerPiece > 0) || !Number.isFinite(p)) return null;
  const margin = p * (1 - (parseFloat(discPct) || 0) / 100) - costPerPiece;
  return { margin, pct: margin / costPerPiece * 100 };
}

async function _doCalcLiCost() {
  const hint = document.getElementById('li-cost-hint');
  if (!hint) return;
  const item = window._liItem;
  const rmId = document.getElementById('li-rawmat')?.value;
  const hours = parseFloat(document.getElementById('li-hours')?.value) || 0;
  const setupHours = parseFloat(document.getElementById('li-setup-hours')?.value) || 0;
  const qty   = parseFloat(V('li-qty')) || 1;
  const hourlyRate = parseFloat(state.settings?.hourly_rate) || 0;

  const rows = [];
  let total = 0;

  // Effective weight: direct weight_g, or BOM sum for assemblies
  const effectiveWeight = item ? (item.effective_weight_g ?? item.weight_g ?? null) : null;
  const weightLabel = item?.effective_weight_g != null && item?.weight_g == null ? ' ' + _t('(BOM-Summe)') : '';

  // Show item weight info when linked (even without raw material)
  if (effectiveWeight != null && !rmId) {
    rows.push({ label: _t('Bauteilgewicht'), val: null, info: `${fmtN(effectiveWeight, 1)} g${weightLabel} — ` + _t('Rohmaterial wählen für Materialkostenrechnung') });
  }

  // Material cost from selected lot
  if (rmId) {
    const rm  = (state.rawMaterials||[]).find(r => r.id === Number(rmId));
    const lot = window._liSelectedLot;
    let price = lot?.unit_price ?? null;
    if (price == null) {
      const prices = await api(`/api/raw-materials/${rmId}/prices`).catch(()=>[]);
      price = prices[0]?.unit_price ?? null;
    }
    if (price != null) {
      const rmWeight   = parseFloat(rm?.weight_g) || 0;
      const itemWeight = effectiveWeight;
      const lotLabel   = lot?.lot_number ? ` (${_t('Lot {lot}', { lot: lot.lot_number })})` : '';
      if (rmWeight > 0 && itemWeight != null) {
        const matCost = (price / rmWeight) * itemWeight;
        const detail  = `${fmtN(itemWeight,1)}g${weightLabel} × ${fmtCHF(price)}/${fmtN(rmWeight,0)}g${lotLabel}`;
        if (matCost > 0) { rows.push({ label: _t('Material'), val: matCost, detail }); total += matCost; }
      } else {
        const missing = [];
        if (itemWeight == null) missing.push(_t('Bauteilgewicht fehlt (direkt am Item oder über BOM-Teile)'));
        if (rmWeight <= 0)      missing.push(_t('Rohmaterialgewicht fehlt (Spool-Gewicht im Rohmaterial eintragen)'));
        rows.push({ label: _t('Material'), val: null, warn: `⚠ ${missing.join(' · ')}` });
      }
    }
  }

  // Work time
  if (hours > 0 && hourlyRate > 0) {
    const workCost = hours * hourlyRate;
    rows.push({ label: _t('Arbeitszeit'), val: workCost, detail: `${hours}h × ${fmtCHF(hourlyRate)}/h` });
    total += workCost;
  }
  // Rüstzeit: einmal für die Position, auf die Stückzahl verteilt
  if (setupHours > 0 && hourlyRate > 0) {
    const setupCost = setupHours * hourlyRate / qty;
    rows.push({ label: _t('Rüstzeit'), val: setupCost, detail: `${setupHours}h × ${fmtCHF(hourlyRate)}/h` + (qty > 1 ? ` ÷ ${fmtN(qty, 0)} ${_t('Stk')}` : '') });
    total += setupCost;
  }

  // Print cost (printer × estimated print hours)
  const printerName  = document.getElementById('li-printer')?.value;
  const printHours   = parseFloat(document.getElementById('li-print-hours')?.value) || 0;
  if (printerName && printHours > 0) {
    const printer = (state.printers||[]).find(p => p.name === printerName);
    const costHr  = parseFloat(printer?.cost_per_hour) || 0;
    if (costHr > 0) {
      const printCost = printHours * costHr;
      rows.push({ label: _t('Druckzeit'), val: printCost, detail: `${printHours}h × ${fmtCHF(costHr)}/h (${esc(printerName)})` });
      total += printCost;
    }
  }

  if (!rows.length) { hint.style.display = 'none'; return; }

  const totalPerPiece = total;
  const totalAll = total * qty;
  // Marge mit dem Preis, wie er gerade im Feld steht — gleich wie in der
  // Positionsliste: Preis nach Positionsrabatt minus Herstellkosten
  const m = _liMargin(V('li-price'), V('li-disc'), total);
  const marginColor = !m ? '' : m.margin < 0 ? 'var(--red)' : m.pct != null && m.pct < 15 ? 'var(--amber)' : 'var(--green)';
  hint.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:4px">
      ${rows.map(r => r.warn ? `
        <div style="font-size:11px;color:var(--amber);padding:3px 0">${r.warn}</div>` : r.info ? `
        <div style="font-size:11px;color:var(--t3);padding:3px 0">${r.info}</div>` : `
        <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px">
          <span style="color:var(--t4)">${r.label}${r.detail?` <span style="font-size:11px">(${r.detail})</span>`:''}</span>
          <span style="font-family:var(--mono)">${fmtCHF(r.val)}</span>
        </div>`).join('')}
      ${total > 0 ? `<div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid var(--line2);padding-top:6px;margin-top:2px;gap:8px">
        <span style="color:var(--t3)">${_t('Kalkuliert / Stk')}${qty>1?` (× ${qty} = ${_t('{price} total', { price: fmtCHF(totalAll) })})`:''}:</span>
        <div style="display:flex;align-items:center;gap:8px">
          <strong style="font-family:var(--mono);color:var(--blue)">${fmtCHF(totalPerPiece)}</strong>
          <button class="btn btn-primary btn-sm" onclick="set('li-price','${totalPerPiece.toFixed(2)}');_calcLiCost()">${_t('Als Preis übernehmen')}</button>
        </div>
      </div>` : ''}
      ${m ? `<div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px">
        <span style="color:var(--t3)">${_t('Marge / Stk')}${qty > 1 ? ` (× ${qty} = ${_t('{price} total', { price: fmtCHF(m.margin * qty) })})` : ''}:</span>
        <strong style="font-family:var(--mono);color:${marginColor}">${fmtCHF(m.margin)}${m.pct != null ? ` (${m.pct.toFixed(0)}%)` : ''}</strong>
      </div>` : ''}
    </div>`;
  hint.style.display = 'block';
}

function clearLinkedItem() {
  set('li-linked-plm-id', '');
  window._liItem = null;
  document.getElementById('li-plm-selected').style.display = 'none';
  document.getElementById('li-plm-search').value = '';
  document.getElementById('li-cost-hint').style.display = 'none';
}

function openLineItemModal(orderId, itemId) {
  set('li-parent-id', orderId);
  set('li-item-id', itemId||'');
  set('li-linked-plm-id', '');
  set('li-hours', '');
  set('li-setup-hours', '');
  set('li-print-hours', '');
  window._liItem = null;
  window._liSelectedLot = null;
  // Ensure raw materials + printers are loaded
  const _liLoadPromises = [];
  if (!state.rawMaterials?.length)
    _liLoadPromises.push(api('/api/raw-materials').then(mats => { state.rawMaterials = mats; }).catch(()=>{}));
  if (!state.printers?.length)
    _liLoadPromises.push(api('/api/printers').then(p => { state.printers = p; }).catch(()=>{}));
  Promise.all(_liLoadPromises).then(() => {
    // li-rawmat is now a hidden input + search field — no innerHTML needed
    const prSel = document.getElementById('li-printer');
    if (prSel) prSel.innerHTML = '<option value="">' + _t('— kein Drucker —') + '</option>' +
      (state.printers||[]).map(p => `<option value="${esc(p.name)}" data-cost="${p.cost_per_hour}">${esc(p.name)} (${fmtChf(p.cost_per_hour)}/h)</option>`).join('');
  });
  document.getElementById('li-title').textContent = itemId ? _t('Position bearbeiten') : _t('Position hinzufügen');
  document.getElementById('li-save').textContent = itemId ? _t('Speichern') : _t('Hinzufügen');
  document.getElementById('li-plm-results').style.display = 'none';
  document.getElementById('li-plm-search').value = '';
  document.getElementById('li-cost-hint').style.display = 'none';
  // Reset raw material search field
  const rmSearch = document.getElementById('li-rawmat-search');
  if (rmSearch) rmSearch.value = '';
  set('li-rawmat', '');

  if (itemId) {
    // Positionen aus dem geöffneten Auftrag: die Liste hat nur ihre Anzahl
    const parent = state.orderDetail?.id === orderId ? state.orderDetail : (state.orders||[]).find(x=>x.id===orderId);
    const li = (parent?.items||[]).find(x=>x.id===itemId);
    if (li) {
      set('li-desc',li.description); set('li-qty',li.quantity); set('li-price',li.unit_price);
      set('li-disc',li.discount_pct||0); set('li-notes',li.notes||'');
      set('li-hours', li.estimated_hours||'');
      set('li-setup-hours', li.setup_hours||'');
      set('li-print-hours', li.estimated_print_hours||'');
      document.getElementById('li-unit').value = li.unit||'pcs';
      if (li.item_id && li.item_number) {
        set('li-linked-plm-id', li.item_id);
        const icon = _itemChip(li.item_type, 18);
        document.getElementById('li-plm-badge').innerHTML = icon + ' <span style="font-family:var(--mono)">' + esc(li.item_number) + '</span>';
        document.getElementById('li-plm-name').textContent = li.description;
        document.getElementById('li-plm-selected').style.display = 'flex';
        // Load full item so weight + effective_weight_g are available for cost calc
        api('/api/items/' + li.item_id).then(fullItem => {
          if (!fullItem) return;
          window._liItem = fullItem;
          setTimeout(() => {
            if (li.raw_material_id) _rmSetValue('li-rawmat', li.raw_material_id);
            if (li.printer_name)    document.getElementById('li-printer').value = li.printer_name;
            _calcLiCost();
          }, 50);
        }).catch(() => {});
        // Show cost hint from already-loaded backend data while item loads
        const hint = document.getElementById('li-cost-hint');
        const mc = li.manufacturing_cost;
        if (mc) {
          const parts = [];
          if (mc.material > 0) parts.push(_t('Mat. {price}', { price: fmtCHF(mc.material) }));
          if (mc.machine  > 0) parts.push(_t('Druck {price}', { price: fmtCHF(mc.machine) }));
          if (mc.work     > 0) parts.push(_t('Arbeit {price}', { price: fmtCHF(mc.work) }));
          if (mc.setup    > 0) parts.push(_t('Rüsten {price}', { price: fmtCHF(mc.setup) }));
          const lm = li.unit_price != null ? _liMargin(li.unit_price, li.discount_pct, mc.total) : null;
          const margin = lm ? lm.margin : null, marginPct = lm ? lm.pct : null;
          const marginColor = margin == null ? 'var(--t3)' : margin < 0 ? 'var(--red)' : marginPct != null && marginPct < 15 ? 'var(--amber)' : 'var(--green)';
          hint.innerHTML = `<span style="color:var(--t3)">${_t('Herst./Stk.:')}</span> <strong>${fmtCHF(mc.total)}</strong>`
            + (parts.length ? ` <span style="color:var(--t4)">(${parts.join(' + ')})</span>` : '')
            + (margin != null ? ` &nbsp;·&nbsp; <span style="color:${marginColor};font-weight:600">${_t('Marge {price}', { price: fmtCHF(margin) })}${marginPct != null ? ` (${marginPct.toFixed(0)}%)` : ''}</span>` : '');
          hint.style.display = 'block';
        } else {
          hint.style.display = 'none';
        }
      } else {
        document.getElementById('li-plm-selected').style.display = 'none';
        setTimeout(() => {
          if (li.raw_material_id) _rmSetValue('li-rawmat', li.raw_material_id);
          if (li.printer_name)    document.getElementById('li-printer').value = li.printer_name;
          if (li.raw_material_id || li.printer_name || li.estimated_hours || li.setup_hours || li.estimated_print_hours)
            _calcLiCost();
        }, 300);
      }
    }
  } else {
    ['li-desc','li-notes'].forEach(f=>set(f,''));
    set('li-qty',1); set('li-price',0); set('li-disc',0);
    document.getElementById('li-unit').value = 'pcs';
    document.getElementById('li-plm-selected').style.display = 'none';
    _rmSetValue('li-rawmat', '', '');
  }
  openModal('lineItemModal');
}

async function saveLineItem() {
  const orderId = parseInt(V('li-parent-id'));
  const itemId = V('li-item-id');
  const desc = V('li-desc'); if(!desc) return toast(_t('Beschreibung fehlt'),'err');
  const linkedPlmId = V('li-linked-plm-id') ? parseInt(V('li-linked-plm-id')) : null;
  const rmVal = document.getElementById('li-rawmat')?.value;
  const body = { description:desc, quantity:parseFloat(V('li-qty'))||1,
    unit:document.getElementById('li-unit').value,
    unit_price:parseFloat(V('li-price'))||0,
    discount_pct:parseFloat(V('li-disc'))||0,
    notes:V('li-notes'),
    item_id: linkedPlmId,
    raw_material_id: rmVal ? parseInt(rmVal) : null,
    estimated_hours: parseFloat(V('li-hours'))||null,
    setup_hours: parseFloat(V('li-setup-hours'))||null,
    printer_name: document.getElementById('li-printer')?.value || null,
    estimated_print_hours: parseFloat(V('li-print-hours'))||null };
  if (itemId) {
    const r = await api(`/api/order-items/${itemId}`,'PUT',body);
    toast(r?.price_synced ? _t('Gespeichert') + ' · ' + _t(r.price_synced === 1 ? 'Preis in 1 Produktionsposition übernommen' : 'Preis in {n} Produktionspositionen übernommen', { n: r.price_synced }) : _t('Gespeichert'),'ok');
    for (const q of r?.qty_synced || []) toast(_t('Menge in {number}: {from} → {to}', { number: q.number, from: fmtN(q.from, 0), to: fmtN(q.to, 0) }), 'ok');
    for (const b of r?.qty_blocked || []) toast(_t('Menge nicht in {number} übernommen: {why}', { number: b.number, why: _qtyBlockedText(b.reason) }), 'err');
  } else {
    await api(`/api/orders/${orderId}/items`,'POST',body);
    toast(_t('Position hinzugefügt'),'ok');
  }
  closeModal('lineItemModal');
  await renderOrders(); openOrderDetail(orderId);
}

async function delLineItem(itemId, orderId) {
  await api(`/api/order-items/${itemId}`,'DELETE');
  toast(_t('Position entfernt'),'ok');
  await renderOrders(); openOrderDetail(orderId);
}
// Nur die Positionsliste neu — der Detailbereich bleibt, wie er ist
async function moveLineItem(itemId, orderId, direction) {
  await api(`/api/order-items/${itemId}/move`,'PUT',{direction});
  await refreshOrderPositionen(orderId);
}
