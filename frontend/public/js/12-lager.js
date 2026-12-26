// 12-lager.js — Lager/Bestand, Rohmaterial, Artikelnummern-Vergabe
// Teil der aufgeteilten app.js; klassische Scripts mit gemeinsamem globalem Scope,
// Ladereihenfolge siehe index.html.
// ── LAGER / BESTAND ───────────────────────────────────────────
// Kategorie als Code in der Datenbank, angezeigt in der Sprache der Oberfläche.
// 'std_parts' vergibt der Server beim ersten Wareneingang eines Normteils — muss
// hier stehen, sonst setzt das Bearbeiten-Formular stillschweigend die erste Kategorie.
const INV_CAT_LABEL = { '3d_print': _t('3D Druck'), filament: _t('Filament'), hardware: _t('Hardware'),
  electronics: _t('Elektronik'), components: _t('Komponenten'), std_parts: _t('Normteile'), tools: _t('Werkzeug'),
  consumables: _t('Verbrauchsmaterial'), other: _t('Sonstiges') };
const INV_CATS = Object.keys(INV_CAT_LABEL);
const _invCat = c => INV_CAT_LABEL[c] || c || '';

let _invSort = { col: 'name', dir: 1 };

function _invStockState(i) {
  if (!i.min_qty || i.min_qty <= 0) return 'ok';
  if (i.stock_qty < i.min_qty) return 'critical';
  if (i.stock_qty === i.min_qty) return 'warn';
  return 'ok';
}

async function renderInventory() {
  setLeftHeader(_t('Lager'), `<button class="btn btn-primary btn-sm" onclick="openInventoryModal()">${_t('+ Artikel')}</button>`);
  setLeftTabs('inventory', 'inventory');
  const items = await api('/api/inventory');
  const badgeInv = document.getElementById('badge-inventory');
  if (badgeInv) badgeInv.textContent = items.length || '—';
  if (state.view !== 'inventory') return;   // inzwischen woanders hin geklickt
  // Keine Artikel: gleich zum Rohmaterial — ausser man kommt von dort, hat
  // also den Tab „Artikel“ bewusst gewählt (z. B. um den ersten anzulegen)
  if (!items.length && state.prevView !== 'rawmaterials') {
    state.view = 'rawmaterials';
    if (!_historyBlocked) history.replaceState({ view: 'rawmaterials' }, '');
    return renderRawMaterials();
  }
  if (!items.length) {
    setLeftBody(`<div class="empty"><div class="empty-icon">📦</div><div class="empty-text">${_t('Noch keine Lagerartikel')}</div><div class="mt-10"><button class="btn btn-primary" onclick="openInventoryModal()">${_t('Ersten Artikel anlegen')}</button></div></div>`);
    return;
  }
  _invRenderTable(items);
}

function _invRenderTable(items) {
  const { col, dir } = _invSort;
  // Always sort by name first so variants stay together, then by selected col within same name
  const cmp = (a, b) => String(a||'').localeCompare(String(b||''), undefined, {sensitivity:'base'});
  const sorted = [...items].sort((a, b) => {
    const nameCmp = cmp(a.name, b.name);
    if (nameCmp !== 0) return col === 'name' ? nameCmp * dir : nameCmp;
    const colorCmp = cmp(a.color, b.color);
    if (colorCmp !== 0) return col === 'color' ? colorCmp * dir : colorCmp;
    const matCmp = cmp(a.material, b.material);
    if (matCmp !== 0) return col === 'material' ? matCmp * dir : matCmp;
    if (col === 'stock_qty' || col === 'min_qty' || col === 'planned_qty')
      return ((parseFloat(a[col])||0) - (parseFloat(b[col])||0)) * dir;
    return cmp(a[col], b[col]) * dir;
  });
  const byCategory = {};
  sorted.forEach(i => { (byCategory[i.category] = byCategory[i.category]||[]).push(i); });

  const critical = items.filter(i => _invStockState(i) === 'critical').length;
  const warn = items.filter(i => _invStockState(i) === 'warn').length;
  const banner = (critical || warn) ? `<div class="fs-md r-md flex gap-12 mb-12" style="background:var(--red-soft);border:1px solid var(--red-line);padding:8px 12px">
    ${critical?`<span class="c-red">● ${_t('{n} unter Mindestbestand', { n: critical })}</span>`:''}
    ${warn?`<span class="c-amber">● ${_t('{n} auf Mindestbestand', { n: warn })}</span>`:''}
  </div>` : '';

  const th = (c, label) => {
    const active = col === c;
    return `<th class="pointer" style="user-select:none;white-space:nowrap${active?';color:var(--blue)':''}" onclick="_invSetSort('${c}')">${label}${active?(dir===1?' ▲':' ▼'):''}</th>`;
  };

  const rows = Object.entries(byCategory).map(([cat, catItems]) => {
    // Group by name within category
    const nameGroups = [];
    catItems.forEach(i => {
      const last = nameGroups[nameGroups.length - 1];
      if (last && last.name === i.name) last.items.push(i);
      else nameGroups.push({ name: i.name, items: [i] });
    });

    const itemRows = nameGroups.map(group => {
      const isMulti = group.items.length > 1;
      return group.items.map((i, idx) => {
        const isFirst = idx === 0;
        const isLast = idx === group.items.length - 1;
        const state = _invStockState(i);
        const stockColor = state==='critical'?'var(--red)':state==='warn'?'var(--amber)':'var(--green)';
        const stockIcon = state==='critical'?' ⚠':'';
        const borderBottom = isMulti && !isLast ? 'border-bottom:1px solid var(--bg3)' : '';
        const nameTd = isFirst
          ? `<td class="fw-medium" style="vertical-align:top;padding-top:8px" rowspan="${group.items.length}">${esc(i.name)}${isMulti?` <span class="fs-xs fw-normal c-t3">${group.items.length}×</span>`:''}</td>`
          : '';
        const colorTd = isMulti
          ? `<td class="c-t2 fs-md" style="${borderBottom}">${esc(i.color||'—')}</td>
             <td class="c-t2 fs-md" style="${borderBottom}">${esc(i.material||'—')}</td>`
          : `<td class="fs-md c-t2">${esc(i.color||'—')}</td>
             <td class="fs-md c-t2">${esc(i.material||'—')}</td>`;
        const planned = i.planned_qty || 0;
        const plannedTd = planned > 0
          ? `<td class="fs-md c-amber" style="${isMulti&&!isLast?borderBottom:''}">${fmtN(planned,0)} ${_unit(i.unit)}</td>`
          : `<td class="fs-md c-t4" style="${isMulti&&!isLast?borderBottom:''}">—</td>`;
        return `<tr data-id="${i.id}" onclick="openInventoryDetail(${i.id})" class="pointer">
          ${nameTd}
          ${colorTd}
          <td class="fs-md" style="color:${stockColor};font-weight:${state!=='ok'?600:400};${isMulti&&!isLast?borderBottom:''}">${fmtN(i.stock_qty,0)} ${_unit(i.unit)}${stockIcon}</td>
          ${plannedTd}
          <td class="fs-md c-t3" style="${isMulti&&!isLast?borderBottom:''}">${i.min_qty>0?fmtN(i.min_qty,0)+' '+_unit(i.unit):'—'}</td>
          <td style="${isMulti&&!isLast?borderBottom:''}"><div class="flex gap-4">
            <button class="btn btn-ghost btn-sm" onclick="event.stopPropagation();openMovementModal(${i.id},'in')" title="${_t('Zugang buchen')}">＋</button>
            <button class="btn btn-ghost btn-sm" onclick="event.stopPropagation();openMovementModal(${i.id},'out')" title="${_t('Abgang buchen')}">－</button>
          </div></td>
          ${_cmpCell(esc(i.name), `<span class="fs-sm shrink-0" style="color:${stockColor}">${fmtN(i.stock_qty,0)} ${_unit(i.unit)}${stockIcon}</span>`,
            [esc(i.color || ''), esc(i.material || ''), i.min_qty > 0 ? `${_t('Minimum')} ${fmtN(i.min_qty,0)} ${_unit(i.unit)}` : ''].filter(Boolean).join(' · '))}
        </tr>`;
      }).join('');
    }).join('');

    return `<tr class="bg-0 cmp-group"><td colspan="8" class="caps cell">${esc(_invCat(cat))}</td></tr>
    ${itemRows}`;
  }).join('');

  setLeftBody(banner + `<div class="tbl-wrap"><table class="cmp-tbl">
    <thead><tr>${th('name',_t('Artikel'))}${th('color',_t('Farbe'))}${th('material',_t('Material'))}${th('stock_qty',_t('Bestand'))}${th('planned_qty',_t('Geplant'))}${th('min_qty',_t('Minimum'))}<th></th><th class="cmp"></th></tr></thead>
    <tbody>${rows}</tbody>
  </table></div>`);
}

function _invSetSort(col) {
  if (_invSort.col === col) _invSort.dir *= -1;
  else { _invSort.col = col; _invSort.dir = 1; }
  renderInventory();
}

async function openInventoryDetail(id) {
  const item = await api(`/api/inventory/${id}`);
  const state = _invStockState(item);
  const stockColor = state==='critical'?'var(--red)':state==='warn'?'var(--amber)':'var(--green)';
  const stockIcon = state==='critical'?' ⚠':'';
  _detailHead({
    meta: `<span class="fs-md fw-normal c-t3 ellipsis">${esc(_invCat(item.category))}</span>`,
    title: item.name,
    actions: `<button class="btn btn-ghost btn-sm" onclick="openMovementModal(${id},'out')">${_t('− Abgang')}</button>
      <button class="btn btn-primary btn-sm" onclick="openMovementModal(${id},'in')">${_t('+ Zugang')}</button>`,
    menu: [
      [_t('🛒 Nachbestellen'), `reorderArticles([{kind:'inv',id:${id}}])`, { title: _t('Bestellung im Entwurf anlegen — Lieferant und Preis der letzten Bestellung') }],
      [_t('✏️ Bearbeiten'), `openInventoryModal(${id})`],
      '-',
      [_t('🗑 Löschen'), `delInventoryItem(${id})`, { danger: true }],
    ],
  });
  document.getElementById('dp-tabs').innerHTML = `<button class="tab active" onclick="switchTab(this,'inv-info')">${_t('Details')}</button>`;
  document.getElementById('dp-body').innerHTML = `
    <div id="inv-info">
      <div class="fs-md grid gap-8 mb-12" style="grid-template-columns:1fr 1fr">
        <div><div class="ps-label">${_t('Kategorie')}</div>${esc(_invCat(item.category))}</div>
        ${item.color?`<div><div class="ps-label">${_t('Farbe')}</div>${esc(item.color)}</div>`:''}
        ${item.material?`<div><div class="ps-label">${_t('Material')}</div>${esc(item.material)}</div>`:''}
        ${item.rm_name?`<div><div class="ps-label">${_t('Rohmaterial')}</div><span class="c-blue pointer" onclick="gotoView('rawmaterials').then(()=>openRawMatDetail(${item.raw_material_id}))" title="${_t('Rohmaterial öffnen')}">🧵 ${esc(item.rm_name)}</span>${item.lot_number ? ` <span class="fs-sm code c-t3">· ${_t('Lot')} ${esc(item.lot_number)}</span>` : ''}</div>`:''}
        <div><div class="ps-label">${_t('Bestand')}</div><span class="fw-semi" style="color:${stockColor}">${fmtN(item.stock_qty,0)} ${_unit(item.unit)}${stockIcon}</span></div>
        <div><div class="ps-label">${_t('Mindestbestand')}</div>${item.min_qty>0?fmtN(item.min_qty,0)+' '+_unit(item.unit):'—'}</div>
        ${item.unit_cost!=null?`<div><div class="ps-label">${_t('Wert / Einheit')}</div><span>${fmtCHF(item.unit_cost)}</span>
          <span class="fs-sm c-t3">${item.cost_source === 'calc' ? _t('Herstellkosten') : _t('Einstandspreis')}</span></div>`:''}
        ${item.linked_item_number?`<div class="span-2"><div class="ps-label">${_t('PLM-Teil')}</div>
          <span class="fs-md code c-blue pointer" onclick="gotoPlmItem(${item.item_id})">${esc(item.linked_item_number)} – ${esc(item.linked_item_name||'')}</span>
        </div>`:''}
        ${item.notes?`<div class="span-2"><div class="ps-label">${_t('Notizen')}</div><span class="c-t2">${esc(item.notes)}</span></div>`:''}
      </div>
      <div class="sep-label">${_t('Letzte Bewegungen')}</div>
      ${item.movements?.length ? `<div class="tbl-wrap"><table>
        <thead><tr><th>${_t('Datum')}</th><th>${_t('Typ')}</th><th>${_t('Menge')}</th><th>${_t('Referenz')}</th><th>${_t('Notiz')}</th></tr></thead>
        <tbody>${item.movements.map(m => `<tr>
          <td class="fs-md c-t3">${fmtDT(m.created_at,'')}</td>
          <td><span class="tag pill fs-md" style="background:${m.qty>0?'var(--green-soft)':'var(--red-soft)'};color:${m.qty>0?'var(--green)':'var(--red)'}">${m.type==='adjust'?_t('Korrektur'):m.qty>0?_t('Zugang'):_t('Abgang')}</span></td>
          <td class="fs-md fw-semi" style="color:${m.qty>0?'var(--green)':'var(--red)'}">${m.qty>0?'+':''}${fmtN(m.qty,0)} ${_unit(item.unit)}</td>
          <td class="fs-md c-t3">${esc(m.reference||'—')}</td>
          <td class="fs-md c-t3">${esc(m.notes||'')}</td>
        </tr>`).join('')}</tbody>
      </table></div>` : '<div class="fs-md c-t3">' + _t('Noch keine Bewegungen') + '</div>'}
    </div>`;
  _markActiveRow(id);
  showDetail();
}

async function openInventoryModal(id) {
  const item = id ? await api(`/api/inventory/${id}`) : null;
  const rawMats = state.rawMaterials = await api('/api/raw-materials').catch(() => state.rawMaterials || []);
  _showDynModal(`<div class="modal modal-md">
    <div class="modal-head"><div class="modal-title">${item ? _t('Artikel bearbeiten') : _t('Neuer Lagerartikel')}</div>
      <button class="btn btn-icon btn-ghost" onclick="_hideDynModal()">✕</button></div>
    <div class="modal-body flex col gap-10">
      <div class="fg"><label class="fl">${_t('Verknüpftes PLM-Teil')}</label>
        <div class="rel">
          <input id="inv-plm-search" class="fi" placeholder="${_t('Teil suchen…')}" autocomplete="off"
            oninput="searchInvPlmItem(this.value)"
            value="${item?.linked_item_number ? item.linked_item_number+' – '+esc(item.linked_item_name||'') : ''}">
          <input type="hidden" id="inv-item-id" value="${item?.item_id||''}">
          <div id="inv-plm-results" class="bg-1 bd r-md abs scroll-y" style="display:none;top:100%;left:0;right:0;z-index:200;max-height:160px"></div>
        </div>
      </div>
      <div class="fg"><label class="fl">${_t('Name *')}</label><input id="inv-name" class="fi" value="${esc(item?.name||'')}"></div>
      <div class="cols2">
        <div class="fg"><label class="fl">${_t('Kategorie')}</label>
          <select id="inv-cat" class="fi">${INV_CATS.map(c=>`<option value="${c}"${(item?.category||'other')===c?' selected':''}>${_invCat(c)}</option>`).join('')}</select></div>
        <div class="fg"><label class="fl">${_t('SKU / Artikelnr.')}</label><input id="inv-sku" class="fi" value="${esc(item?.sku||'')}"></div>
      </div>
      <div class="cols2">
        <div class="fg"><label class="fl">${_t('Farbe')}</label><input id="inv-color" class="fi" placeholder="${_t('z.B. Schwarz')}" value="${esc(item?.color||'')}"></div>
        <div class="fg"><label class="fl">${_t('Material')}</label><input id="inv-material" class="fi" placeholder="${_t('z.B. PLA')}" value="${esc(item?.material||'')}"></div>
      </div>
      <div class="cols2">
        <div class="fg"><label class="fl">${_t('Rohmaterial')}</label>
          <select id="inv-rawmat" class="fs" onchange="_invRawMatChanged(this.value)" title="${_t('Woraus das Teil gefertigt ist — für die Rückverfolgung')}">
            <option value="">${_t('— kein Rohmaterial —')}</option>
            ${rawMats.map(m => `<option value="${m.id}"${item?.raw_material_id === m.id ? ' selected' : ''}>${esc(m.name)}${[m.material_type, m.color].filter(Boolean).length ? ' (' + esc([m.material_type, m.color].filter(Boolean).join(' · ')) + ')' : ''}</option>`).join('')}
          </select></div>
        <div class="fg"><label class="fl">${_t('Lot-Nr.')}</label>
          <select id="inv-lot" class="fs">${_invLotOptions(rawMats, item?.raw_material_id, item?.lot_number)}</select></div>
      </div>
      <div class="cols2">
        <div class="fg"><label class="fl">${_t('Einheit')}</label><input id="inv-unit" class="fi" value="${esc(_unit(item?.unit))}"></div>
        <div class="fg"><label class="fl">${_t('Mindestbestand')}</label><input id="inv-min" type="number" min="0" step="1" class="fi" value="${item?.min_qty||0}"></div>
      </div>
      <div class="fg"><label class="fl" title="${_t('Lagerwert zu Kosten: eigene Teile mit Kalkulation zu den Herstellkosten, sonst zu diesem Preis')}">${_t('Einstandspreis / Einheit')}</label><input id="inv-price" type="number" min="0" step="0.01" class="fi" placeholder="—" value="${item?.price_per_unit!=null?item.price_per_unit:''}"></div>
      ${!id ? `<div class="fg"><label class="fl">${_t('Anfangsbestand')}</label><input id="inv-stock" type="number" min="0" step="1" class="fi" value="0"></div>` : ''}
      <div class="fg"><label class="fl">${_t('Notizen')}</label><textarea id="inv-notes" class="fs" rows="2" style="resize:vertical">${esc(item?.notes||'')}</textarea></div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Abbrechen')}</button>
      <button class="btn btn-primary" onclick="saveInventoryItem(${id||'null'})">${_t('Speichern')}</button>
    </div>
  </div>`);
}

// Lot-Nr. eines Lagerartikels: Lots des Rohmaterials (auch verbrauchte — das
// Teil kann aus einer längst leeren Spule stammen), neuste zuerst
function _invLotOptions(rawMats, rmId, current) {
  const rm = (rawMats || []).find(m => m.id === Number(rmId));
  const lots = [...new Set((rm?.lots || []).map(l => l.lot_number).filter(Boolean))];
  if (current && !lots.includes(current)) lots.unshift(current);
  return `<option value="">${rmId ? _t('— ohne Lot-Nr. —') : _t('— zuerst Rohmaterial wählen —')}</option>`
    + lots.map(l => `<option value="${esc(l)}"${l === current ? ' selected' : ''}>${esc(l)}</option>`).join('');
}
function _invRawMatChanged(rmId) {
  const sel = document.getElementById('inv-lot');
  if (sel) sel.innerHTML = _invLotOptions(state.rawMaterials, rmId, '');
  // Material und Farbe vom Rohmaterial, wenn noch leer
  const rm = (state.rawMaterials || []).find(m => m.id === Number(rmId));
  if (rm) {
    const mat = document.getElementById('inv-material'), col = document.getElementById('inv-color');
    if (mat && !mat.value && rm.material_type) mat.value = rm.material_type;
    if (col && !col.value && rm.color) col.value = rm.color;
  }
}

function searchInvPlmItem(q) {
  itemSearch(q, 'inv-plm-results', i => selectInvPlmItem(i.id), { excludePhantom: true, cost: true });
}

async function selectInvPlmItem(itemId) {
  document.getElementById('inv-plm-results').style.display = 'none';
  const item = await api('/api/items/' + itemId).catch(() => null);
  if (!item) return;
  document.getElementById('inv-item-id').value = item.id;
  document.getElementById('inv-plm-search').value = item.item_number + ' – ' + item.name;
  const nameEl = document.getElementById('inv-name');
  if (nameEl && !nameEl.value.trim()) nameEl.value = item.item_number + ' – ' + item.name;
}

async function saveInventoryItem(id) {
  const body = {
    name: document.getElementById('inv-name').value.trim(),
    category: document.getElementById('inv-cat').value,
    sku: document.getElementById('inv-sku').value.trim(),
    color: document.getElementById('inv-color').value.trim() || null,
    material: document.getElementById('inv-material').value.trim() || null,
    unit: document.getElementById('inv-unit').value.trim() || 'pcs',
    min_qty: document.getElementById('inv-min').value,
    price_per_unit: document.getElementById('inv-price').value || null,
    item_id: document.getElementById('inv-item-id').value || null,
    raw_material_id: document.getElementById('inv-rawmat')?.value || null,
    lot_number: document.getElementById('inv-lot')?.value || null,
    notes: document.getElementById('inv-notes').value.trim()
  };
  if (!body.name) { toast(_t('Name erforderlich'), 'err'); return; }
  // Im Lager liegen nur ganze Teile
  const stockVal = document.getElementById('inv-stock')?.value;
  if ([body.min_qty, stockVal].some(v => v !== undefined && v !== '' && !Number.isInteger(Number(v)))) {
    toast(_t('Im Lager nur ganze Stück'), 'err'); return;
  }
  if (id) {
    await api(`/api/inventory/${id}`, 'PUT', body);
  } else {
    const stockEl = document.getElementById('inv-stock');
    body.stock_qty = stockEl ? parseFloat(stockEl.value)||0 : 0;
    const item = await api('/api/inventory', 'POST', body);
    if (body.stock_qty > 0) {
      await api(`/api/inventory/${item.id}/movement`, 'POST', { type: 'in', qty: body.stock_qty, notes: _t('Anfangsbestand') });
    }
    _hideDynModal();
    await renderInventory();
    openInventoryDetail(item.id);
    return;
  }
  _hideDynModal();
  await renderInventory();
  openInventoryDetail(id);
}

async function _orderRefDatalist(listId) {
  const orders = await api('/api/orders').catch(() => []);
  return `<datalist id="${listId}">${orders.map(o =>
    `<option value="${esc(o.number)}">${esc(o.title)}${o.customer_name ? ' · ' + esc(o.customer_name) : ''}</option>`).join('')}</datalist>`;
}

async function openMovementModal(itemId, defaultType) {
  const refList = await _orderRefDatalist('mov-ref-orders');
  _showDynModal(`<div class="modal modal-xs">
    <div class="modal-head"><div class="modal-title">${_t('Lagerbewegung')}</div>
      <button class="btn btn-icon btn-ghost" onclick="_hideDynModal()">✕</button></div>
    <div class="modal-body flex col gap-10">
      <div class="fg"><label class="fl">${_t('Typ')}</label>
        <select id="mov-type" class="fi" onchange="document.getElementById('mov-qty-label').textContent=this.value==='adjust'?'Neuer Bestand':'Menge'">
          <option value="in"${defaultType==='in'?' selected':''}>${_t('Zugang (+)')}</option>
          <option value="out"${defaultType==='out'?' selected':''}>${_t('Abgang (−)')}</option>
          <option value="adjust">${_t('Korrektur (=)')}</option>
        </select></div>
      <div class="fg"><label class="fl" id="mov-qty-label">${_t('Menge')}</label><input id="mov-qty" type="number" min="0" step="1" class="fi" placeholder="1"></div>
      <div class="fg"><label class="fl">${_t('Referenz')}</label>
        <input id="mov-ref" class="fi" list="mov-ref-orders" placeholder="${_t('Freitext oder Auftrag wählen')}">${refList}</div>
      <div class="fg"><label class="fl">${_t('Notiz')}</label><input id="mov-notes" class="fi" placeholder="${_t('optional')}"></div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Abbrechen')}</button>
      <button class="btn btn-primary" onclick="saveMovement(${itemId})">${_t('Buchen')}</button>
    </div>
  </div>`);
}

async function saveMovement(itemId) {
  const type = document.getElementById('mov-type').value;
  const qty = parseFloat(document.getElementById('mov-qty').value);
  const reference = document.getElementById('mov-ref').value.trim();
  const notes = document.getElementById('mov-notes').value.trim();
  // Korrektur darf auf 0 setzen, Zugang und Abgang brauchen eine Menge
  if (isNaN(qty) || qty < 0 || (qty === 0 && type !== 'adjust')) { toast(_t('Menge erforderlich'), 'err'); return; }
  if (!Number.isInteger(qty)) { toast(_t('Im Lager nur ganze Stück'), 'err'); return; }
  try {
    await api(`/api/inventory/${itemId}/movement`, 'POST', { type, qty, reference, notes });
  } catch { return; }   // Meldung kommt schon von api()
  _hideDynModal();
  toast(_t('Buchung gespeichert'), 'ok');
  await renderInventory();
  openInventoryDetail(itemId);
}

async function delInventoryItem(id) {
  if (!confirm(_t('Artikel und alle Bewegungen löschen?'))) return;
  await api(`/api/inventory/${id}`, 'DELETE');
  closeDetail();
  renderInventory();
}

// Aus dem Auftrag: Liegen die Teile fertig im Lager, kann die Position die
// Produktion überspringen — sie steht dann gleich auf „hergestellt“ (volle Menge)
let _dedCtx = null;
async function openInventoryDeductModal(orderItemId, plmItemId, qty, orderId) {
  const invItems = await api(`/api/inventory?item_id=${plmItemId}`);
  if (!invItems.length) { toast(_t('Kein Lagerartikel für dieses Teil verknüpft'), 'err'); return; }
  const order = await api('/api/orders/' + orderId).catch(() => null);
  // Schon in einem Produktionsauftrag: dort läuft sie weiter
  const inProd = !!order?.deliveries?.length && !(order.missing_in_production || []).some(m => m.id === orderItemId);
  const canSkip = !!order && !inProd && ['DRAFT', 'CONFIRMED'].includes(order.status);
  _dedCtx = { orderId: order ? order.id : null, orderItemId, qty, canSkip };
  const refDefault = order?.number || ('AUF-' + orderId);
  const refList = await _orderRefDatalist('ded-ref-orders');

  const first = invItems[0];
  const options = invItems.map(i => {
    const variantLabel = [i.color, i.material].filter(Boolean).join(' / ');
    return `<option value="${i.id}" data-stock="${i.stock_qty}" data-planned="${i.planned_qty||0}" data-unit="${esc(i.unit || 'pcs')}">${esc(i.name)}${variantLabel ? ` (${esc(variantLabel)})` : ''} — ${fmtN(i.stock_qty,0)} ${esc(_unit(i.unit))}</option>`;
  }).join('');

  _showDynModal(`<div class="modal modal-sm">
    <div class="modal-head"><div class="modal-title">${_t('Lager abbuchen')}</div>
      <button class="btn btn-icon btn-ghost" onclick="_hideDynModal()">✕</button></div>
    <div class="modal-body flex col gap-10">
      ${invItems.length > 1 ? `<div class="fg"><label class="fl">${_t('Lagerartikel')}</label>
        <select id="ded-inv-id" class="fi" onchange="_dedUpdateStock(this,${qty})">${options}</select></div>`
        : `<input type="hidden" id="ded-inv-id" value="${first.id}">`}
      <div id="ded-stock-info">${_dedStockHtmlInline(first, qty)}</div>
      <div class="fg"><label class="fl">${_t('Menge abbuchen')}</label>
        <input id="ded-qty" type="number" min="0.01" step="0.01" class="fi" value="${qty}" oninput="_dedCheckQty(this)"></div>
      <div class="fg"><label class="fl">${_t('Referenz')}</label>
        <input id="ded-ref" class="fi" list="ded-ref-orders" value="${esc(refDefault)}" placeholder="${_t('Freitext oder Auftrag wählen')}">${refList}</div>
      ${canSkip ? `<label id="ded-skip-row" class="flex items-s pointer gap-10 box">
        <input type="checkbox" id="ded-skip-prod" checked class="check mt-2">
        <div><div class="fs-md fw-medium c-t1">${_t('Produktion überspringen')}</div>
          <div id="ded-skip-hint" class="fs-sm c-t3 mt-2">${_t('Die Teile liegen fertig im Lager: Die Position steht gleich auf „Hergestellt“ und kann geliefert werden.')}</div></div>
      </label>` : ''}
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Abbrechen')}</button>
      <button class="btn btn-amber" id="ded-save" onclick="deductFromInventory()">${_t('Abbuchen')}</button>
    </div>
  </div>`);

  _dedUpdateSaveBtn(first, qty);
}

function _dedUpdateSaveBtn(inv, qty) {
  const btn = document.getElementById('ded-save');
  if (!btn) return;
  const enough = (inv.stock_qty || 0) >= qty;
  btn.disabled = !enough;
  btn.title = enough ? '' : _t('Nicht genug Bestand ({stock} vorhanden)', { stock: `${fmtN(inv.stock_qty,0)} ${_unit(inv.unit)}` });
}

function _dedCheckQty(input) {
  const qty = parseFloat(input.value) || 0;
  const sel = document.getElementById('ded-inv-id');
  const stock = parseFloat(sel?.dataset?.stock ?? sel?.options?.[sel.selectedIndex]?.dataset?.stock ?? 0);
  const planned = parseFloat(sel?.dataset?.planned ?? sel?.options?.[sel.selectedIndex]?.dataset?.planned ?? 0);
  const unit = sel?.options?.[sel.selectedIndex]?.dataset?.unit || '';
  const inv = { stock_qty: stock, planned_qty: planned, unit };
  document.getElementById('ded-stock-info').innerHTML = _dedStockHtmlInline(inv, qty);
  _dedUpdateSaveBtn(inv, qty);
  _dedSyncSkip(qty);
}
// Überspringen nur mit der vollen Menge — sonst fehlt der Rest in der Produktion
function _dedSyncSkip(qty) {
  const cb = document.getElementById('ded-skip-prod');
  if (!cb || !_dedCtx) return;
  const full = qty >= _dedCtx.qty;
  cb.disabled = !full;
  if (!full) cb.checked = false;
  document.getElementById('ded-skip-hint').textContent = full
    ? _t('Die Teile liegen fertig im Lager: Die Position steht gleich auf „Hergestellt“ und kann geliefert werden.')
    : _t('Nur mit der vollen Menge ({qty}) — der Rest muss sonst produziert werden.', { qty: fmtN(_dedCtx.qty,0) });
}

function _dedStockHtmlInline(inv, reqQty) {
  const planned = inv.planned_qty || 0;
  const avail = inv.stock_qty - planned;
  const enough = inv.stock_qty >= reqQty;
  const color = inv.stock_qty <= 0 ? 'var(--red)' : !enough ? 'var(--red)' : avail < reqQty ? 'var(--amber)' : 'var(--green)';
  const bg = inv.stock_qty <= 0 || !enough ? 'var(--red-soft)' : avail < reqQty ? 'var(--amber-soft)' : 'var(--green-soft)';
  const border = inv.stock_qty <= 0 || !enough ? 'var(--red-line)' : avail < reqQty ? 'var(--amber-line)' : 'var(--green-line)';
  return `<div class="fs-md r-sm" style="padding:7px 10px;background:${bg};border:1px solid ${border};color:${color}">
    <b>${_t('Bestand:')} ${fmtN(inv.stock_qty,0)} ${_unit(inv.unit)}</b>`
    + (planned > 0 ? ` · ${_t('{n} geplant', { n: fmtN(planned,0) })} · <b>${_t('Verfügbar:')} ${fmtN(avail,0)} ${_unit(inv.unit)}</b>` : '')
    + (!enough ? ` — <b>${_t('Zu wenig Bestand!')}</b>` : '')
    + `</div>`;
}

function _dedUpdateStock(sel, qty) {
  const opt = sel.options[sel.selectedIndex];
  const inv = { stock_qty: parseFloat(opt.dataset.stock)||0, planned_qty: parseFloat(opt.dataset.planned)||0, unit: opt.dataset.unit||'' };
  const qtyVal = parseFloat(document.getElementById('ded-qty')?.value) || qty;
  document.getElementById('ded-stock-info').innerHTML = _dedStockHtmlInline(inv, qtyVal);
  _dedUpdateSaveBtn(inv, qtyVal);
}

async function deductFromInventory() {
  const invIdEl = document.getElementById('ded-inv-id');
  const invId = invIdEl.value;
  const qty = parseFloat(document.getElementById('ded-qty').value);
  const reference = document.getElementById('ded-ref').value.trim();
  if (!qty || qty <= 0) { toast(_t('Menge erforderlich'), 'err'); return; }
  // Final server-side check
  const fresh = await api(`/api/inventory/${invId}`).catch(() => null);
  if (fresh && fresh.stock_qty < qty) {
    toast(_t('Nicht genug Bestand — verfügbar: {stock}', { stock: `${fmtN(fresh.stock_qty,0)} ${_unit(fresh.unit)}` }), 'err');
    return;
  }
  const skip = !!document.getElementById('ded-skip-prod')?.checked && qty >= (_dedCtx?.qty || Infinity);
  const ctx = _dedCtx;
  await api(`/api/inventory/${invId}/movement`, 'POST', { type: 'out', qty, reference, notes: _t('Auftragsabgang') });
  _hideDynModal();
  let d = null;
  if (skip) d = await api(`/api/orders/${ctx.orderId}/from-stock`, 'POST', { order_item_id: ctx.orderItemId, inventory_id: +invId }).catch(() => null);
  toast(d ? _t('Abgebucht — {number} steht auf „Hergestellt“', { number: d.number }) : _t('Abgebucht'), 'ok');
  if (state.view === 'inventory') renderInventory();
  else if (ctx?.orderId && typeof openOrderDetail === 'function') openOrderDetail(ctx.orderId);
}

// ── RAW MATERIALS ─────────────────────────────────────────────
let _rmSort = 'material';
function _rmSetSort(s) {
  _rmSort = s;
  if (window._rmAllItems) {
    const getPrice = i => (i.lots||[]).filter(l=>l.lot_number).map(l=>l.unit_price??Infinity).sort((a,b)=>a-b)[0] ?? Infinity;
    if (s === 'color') window._rmAllItems.sort((a,b) => (a.color||'').localeCompare(b.color||'') || (a.material_type||'').localeCompare(b.material_type||''));
    else if (s === 'price') window._rmAllItems.sort((a,b) => getPrice(a) - getPrice(b));
    else window._rmAllItems.sort((a,b) => (a.material_type||'').localeCompare(b.material_type||'') || (a.color||'').localeCompare(b.color||''));
    _renderRawMaterialsTable();
  } else {
    renderRawMaterials();
  }
}

let _rmShowAll = false;
let _rmQ = '';
function _rmSetSearch(v) { _rmQ = v; _renderRawMaterialsTable(); }
async function renderRawMaterials() {
  setLeftHeader(_t('Lager'), `
    <div class="flex wrap items-c gap-4">
      <input class="fi fi-sm" id="rm-search-input" placeholder="${_t('Suchen…')}" value="${esc(_rmQ)}"
        oninput="_rmSetSearch(this.value)" autocomplete="off"
        style="width:140px;height:28px">
      <span class="fs-xs c-t4">${_t('Sortierung:')}</span>
      ${['material','color','price'].map(s => `<button class="btn btn-sm ${_rmSort===s?'btn-primary':'btn-ghost'}" onclick="_rmSetSort('${s}')">${s==='material'?_t('Material'):s==='color'?_t('Farbe'):_t('Preis')}</button>`).join('')}
      <button class="btn btn-sm ${_rmShowAll?'btn-primary':'btn-ghost'} ml-4" onclick="_rmShowAll=!_rmShowAll;renderRawMaterials()" title="${_t('Leere anzeigen/ausblenden')}">${_rmShowAll?_t('Alle'):_t('Aktive')}</button>
      <button class="btn btn-primary btn-sm" onclick="openRawMatModal()">${_t('+ Material')}</button>
    </div>`);
  setLeftTabs('inventory', 'rawmaterials');
  closeDetail();
  setLeftBody(`<div class="empty"><div class="empty-icon fs-2xl" style="opacity:.4">⏳</div><div class="empty-text fs-md">${_t('Lade…')}</div></div>`);
  const items = await api('/api/raw-materials');
  state.rawMaterials = items;

  // Sort
  const getPrice = i => (i.lots||[]).filter(l=>l.lot_number).map(l=>l.unit_price??Infinity).sort((a,b)=>a-b)[0] ?? Infinity;
  if (_rmSort === 'color')    items.sort((a,b) => (a.color||'').localeCompare(b.color||'') || (a.material_type||'').localeCompare(b.material_type||''));
  else if (_rmSort === 'price') items.sort((a,b) => getPrice(a) - getPrice(b));
  else items.sort((a,b) => (a.material_type||'').localeCompare(b.material_type||'') || (a.color||'').localeCompare(b.color||''));

  if (!items.length) {
    setLeftBody(`<div class="empty"><div class="empty-icon">🧵</div><div class="empty-text">${_t('Noch kein Rohmaterial erfasst')}</div><div class="mt-10"><button class="btn btn-primary" onclick="openRawMatModal()">${_t('Erstes Material anlegen')}</button></div></div>`);
    return;
  }

  window._rmAllItems = items;
  _renderRawMaterialsTable();
}

function _renderRawMaterialsTable() {
  const items = window._rmAllItems || [];
  if (!items.length) return;

  const q = _rmQ.toLowerCase();
  const filtered = q
    ? items.filter(i => {
        const basic = [i.material_type, i.color, i.brand, i.name, i.dimensions].some(f => (f||'').toLowerCase().includes(q));
        if (basic) return true;
        return (i.lots||[]).some(l => (l.article_number||'').toLowerCase().includes(q) || (l.lot_number||'').toLowerCase().includes(q));
      })
    : items;

  const displayed = _rmShowAll ? filtered : filtered.filter(i => i.stock_qty > 0);
  const hiddenCount = filtered.length - displayed.length;

  const rows = displayed.map(i => {
    const empty    = i.stock_qty <= 0;
    const low      = !empty && i.min_qty > 0 && i.stock_qty <= i.min_qty;
    const dotCol   = empty ? 'var(--red)' : low ? 'var(--amber)' : 'var(--green)';
    const stockCol = empty ? 'var(--red)' : low ? 'var(--amber)' : 'var(--green)';
    const opacity  = empty ? 'opacity:.5' : '';
    const activeLots   = (i.lots||[]).filter(l => (l.remaining_qty ?? l.qty ?? 0) > 0);
    const activeLotCount = activeLots.length;
    const artNrs = activeLots.map(l => l.article_number).filter(Boolean);
    const artNrHtml = artNrs.length
      ? artNrs.map(a => `<span class="fs-2xs c-blue tag" style="background:var(--blue-glow)">${esc(a)}</span>`).join(' ')
      : '';
    return `<tr data-id="${i.id}" onclick="openRawMatDetail(${i.id})" class="pointer" style="${opacity}">
      <td><span class="fs-xs" style="color:${dotCol}">●</span></td>
      <td class="fs-md c-blue">${esc(i.material_type||'—')}</td>
      <td class="fs-md">${esc(i.color||'—')}</td>
      <td class="fs-md c-t3">${esc(i.brand||'—')}</td>
      <td class="ellipsis fs-md" style="max-width:160px">${esc(i.name)}</td>
      <td class="fs-md ta-r fw-semi" style="color:${stockCol}">${fmtN(i.stock_qty,0)}</td>
      <td class="fs-xs c-t4">${esc(_unit(i.unit))}</td>
      <td class="fs-xs c-t4">${artNrHtml || (activeLotCount > 0 ? activeLotCount+' Lot'+(activeLotCount!==1?'s':'') : '')}</td>
    </tr>`;
  }).join('');

  const noMatch = filtered.length === 0 && q;

  setLeftBody(`<div class="tbl-wrap"><table>
    <thead><tr>
      <th></th>
      <th onclick="_rmSetSort('material')" class="pointer">${_t('Material')} ${_rmSort==='material'?'↑':''}</th>
      <th onclick="_rmSetSort('color')" class="pointer">${_t('Farbe')} ${_rmSort==='color'?'↑':''}</th>
      <th>${_t('Marke')}</th>
      <th>Name</th>
      <th onclick="_rmSetSort('price')" class="ta-r pointer">${_t('Bestand')} ${_rmSort==='price'?'↑':''}</th>
      <th></th>
      <th>${_t('Lots')}</th>
    </tr></thead>
    <tbody>${noMatch ? `<tr><td colspan="8" class="ta-c c-t4" style="padding:20px">${_t('Keine Treffer')} ${_t('für „{q}"', { q: esc(q) })}</td></tr>` : rows}</tbody>
  </table></div>
  ${hiddenCount > 0 ? `<div class="fs-sm ta-c c-t4" style="padding:8px 4px">${_t('{n} leere ausgeblendet', { n: hiddenCount })} — <button class="btn btn-ghost btn-sm fs-sm" onclick="_rmShowAll=true;renderRawMaterials()">${_t('alle anzeigen')}</button></div>` : ''}`);
  // restore focus to search input if it was active
  const si = document.getElementById('rm-search-input');
  if (si && document.activeElement === si) { const v = si.value; si.value = ''; si.value = v; }
}

async function openRawMatDetail(id) {
  const [item, movements, poLines] = await Promise.all([
    api(`/api/raw-materials`).then(all => all.find(x => x.id === id)),
    api(`/api/raw-materials/${id}/movements`),
    api(`/api/purchase-order-lines?raw_material_id=${id}`).catch(() => []),
  ]);
  if (!item) return;

  const isLow = item.min_qty > 0 && item.stock_qty <= item.min_qty;
  const isEmpty = item.stock_qty <= 0;
  const statusColor = isEmpty ? 'var(--red)' : isLow ? 'var(--amber)' : 'var(--green)';
  const statusLabel = isEmpty ? _t('Leer') : isLow ? _t('Niedrig') : _t('OK');

  document.getElementById('dp-title').innerHTML =
    `<span class="fs-xs c-t4 block">${esc(item.material_type||'')}</span>${esc(item.name)}`;
  document.getElementById('dp-tabs').innerHTML =
    `<button class="tab active" onclick="switchTab(this,'rm-info')">${_t('Details')}</button>
     <button class="tab" onclick="switchTab(this,'rm-moves')">${_t('Buchungen')}</button>
     <button class="tab" onclick="switchTab(this,'rm-pos')">${_t('Bestellungen')}</button>
     <button class="tab" onclick="switchTab(this,'rm-trace');loadRawMaterialTrace(${id})">${_t('Verwendet in')}</button>`;
  document.getElementById('dp-body').innerHTML = `
    <div id="rm-trace" style="display:none"></div>
    <div id="rm-pos" style="display:none">${_poLinesHtml(poLines, _t('Dieses Rohmaterial wurde noch nicht über den Einkauf bestellt.'))}</div>
    <div id="rm-info">
      <div class="flex gap-6 mb-14">
        <button class="btn btn-ghost btn-sm" onclick="openRawMatModal(${id})">${_t('✎ Bearbeiten')}</button>
        <button class="btn btn-ghost btn-sm" onclick="reorderArticles([{kind:'rm',id:${id}}])" title="${_t('Bestellung im Entwurf anlegen — Lieferant und Preis der letzten Bestellung')}">${_t('🛒 Nachbestellen')}</button>
        <button class="btn btn-red btn-sm" onclick="delRawMat(${id})">🗑</button>
      </div>
      <div class="flex items-c gap-16 mb-14 box">
        <div class="ta-c">
          <div class="fs-2xl fw-bold" style="color:${statusColor}">${fmtN(item.stock_qty,0)}</div>
          <div class="fs-md c-t3">${_unit(item.unit)}</div>
        </div>
        <div class="flex col grow gap-3">
          ${item.color      ? `<div class="fs-md"><span class="c-t4">${_t('Farbe:')}</span> ${esc(item.color)}</div>` : ''}
          ${item.dimensions ? `<div class="fs-md"><span class="c-t4">${_t('Abmessungen:')}</span> <span>${esc(item.dimensions)}</span></div>` : ''}
          ${item.weight_g != null ? `<div class="fs-md"><span class="c-t4">${_t('Gewicht:')}</span> <span>${fmtN(item.weight_g,1)} g</span></div>` : ''}
          ${item.print_temp ? `<div class="fs-md"><span class="c-t4">${_t('Düsentemperatur:')}</span> <span>${item.print_temp}°C</span></div>` : ''}
          ${item.bed_temp   ? `<div class="fs-md"><span class="c-t4">${_t('Betttemperatur:')}</span> <span>${item.bed_temp}°C</span></div>` : ''}
          ${item.min_qty > 0 ? `<div class="fs-md"><span class="c-t4">${_t('Mindestbestand:')}</span> ${fmtN(item.min_qty,0)} ${_unit(item.unit)}</div>` : ''}
          <div class="fs-md" style="color:${statusColor}">● ${statusLabel}</div>
        </div>
        <div class="flex col gap-6">
          <button class="btn btn-primary btn-sm" onclick="openRawMatAdjust(${id},'in')">${_t('+ Einbuchen')}</button>
          <button class="btn btn-ghost btn-sm" onclick="openRawMatAdjust(${id},'out')">${_t('− Ausbuchen')}</button>
        </div>
      </div>
      ${item.notes ? `<div class="fs-md c-t3 mb-10">${esc(item.notes)}</div>` : ''}
      ${(() => {
        const lots = item.lots || [];
        if (!lots.length) return '';
        // Aktive zuerst, leere danach; innerhalb chronologisch (kommt so vom Server)
        const sorted = [...lots].sort((a, b) => {
          const aEmpty = (a.remaining_qty ?? a.qty ?? 0) <= 0;
          const bEmpty = (b.remaining_qty ?? b.qty ?? 0) <= 0;
          return aEmpty - bEmpty;
        });
        const activeCount   = sorted.filter(l => (l.remaining_qty ?? l.qty ?? 0) > 0).length;
        const depletedCount = sorted.length - activeCount;
        return `<div class="sep-label mt-4">${_t('Lots')}
          <span class="fs-xs fw-normal c-t4 ml-6">${_t('{n} aktiv', { n: activeCount })}${depletedCount ? ' · ' + _t('{n} leer', { n: depletedCount }) : ''} · ${_t('{stock} gesamt', { stock: `${fmtN(item.stock_qty,0)} ${_unit(item.unit)}` })}</span>
        </div>
        <div class="flex col gap-2">
          ${sorted.map((l, lotIdx) => {
            const rem      = l.remaining_qty ?? l.qty ?? 0;
            const depleted = rem <= 0;
            const label    = l.lot_number || (l.last_date ? fmtD(l.last_date) : '—');
            const bg = depleted ? 'background:var(--grey-soft)' : 'background:var(--bg2)';
            const artNr = l.article_number || '';
            // Daten sicher in globalem Objekt speichern — kein Encoding in onclick-Attributen
            const lotKey = `${item.id}_${lotIdx}`;
            window._rmLotMap = window._rmLotMap || {};
            window._rmLotMap[lotKey] = { rmId: item.id, lotNumber: l.lot_number || '', artNr };
            return `<div class="grid items-c gap-6 bd r-sm" style="grid-template-columns:1fr auto auto auto auto auto;padding:7px 10px;${bg}">
              <span>
                <span class="code fs-md" style="${depleted?'color:var(--t4)':!l.lot_number?'color:var(--t4)':''}">
                  ${depleted?'<span class="fs-xs c-red" style="margin-right:4px">●</span>':'<span class="fs-xs c-green" style="margin-right:4px">●</span>'}${esc(label)}
                </span>
                ${artNr
                  ? `<span id="artnr-${lotKey}" class="fs-xs code c-t2" style="margin-left:8px">${esc(artNr)}</span>`
                  : `<button id="artnr-${lotKey}" class="btn btn-ghost fs-2xs c-t4 btn-xs ml-6" onclick="assignRmArticleNr('${lotKey}')">${_t('+ Nr.')}</button>`}
              </span>
              <span class="fs-md ta-r" style="${depleted?'color:var(--t4)':'color:var(--t3)'}">${fmtN(rem,0)} ${_unit(item.unit)}</span>
              <span class="fs-md ta-r" style="${depleted?'color:var(--t4)':'color:var(--teal)'}">${l.unit_price!=null?fmtCHF(l.unit_price)+'/'+item.unit:'—'}</span>
              <button class="btn btn-ghost fs-xs btn-xs" onclick="openRmPrintModal('${lotKey}')" title="${_t('Etikett drucken')}">🖶</button>
              ${l.id ? `<button class="btn btn-ghost btn-sm btn-icon" onclick="editLotRow(${l.id},'${esc(l.lot_number||'')}',${l.qty},${l.unit_price??'null'},'${esc(_unit(item.unit))}',${item.id})" title="${_t('Bearbeiten')}">✎</button>` : '<span></span>'}
            </div>`;
          }).join('')}
        </div>`;
      })()}
    </div>
    <div id="rm-moves" style="display:none">
      ${movements.length ? `<div class="tbl-wrap"><table>
        <thead><tr><th>${_t('Datum')}</th><th>${_t('Typ')}</th><th class="ta-r">${_t('Menge')}</th><th class="ta-r">${_t('Saldo')}</th><th class="ta-r">${_t('Preis/Stk')}</th><th>${_t('Lot')}</th><th>${_t('Notiz')}</th></tr></thead>
        <tbody>${movements.map(m => `<tr>
          <td class="fs-xs nowrap c-t4">${fmtDT(m.created_at)}</td>
          <td><span class="fs-md nowrap" style="color:${m.type==='in'?'var(--green)':'var(--amber)'}">${m.type==='in'?_t('↑ Eingang'):_t('↓ Ausgang')}</span></td>
          <td class="fs-md ta-r nowrap" style="color:${m.type==='in'?'var(--green)':'var(--amber)'}">${m.type==='in'?'+':'−'}${fmtN(m.qty,0)} ${_unit(item.unit)}</td>
          <td class="fs-md ta-r nowrap c-t3">${fmtN(m.balance??0,0)} ${_unit(item.unit)}</td>
          <td class="fs-md ta-r c-t3">${m.unit_price!=null?fmtCHF(m.unit_price):'—'}</td>
          <td class="fs-xs code c-t4">${esc(m.lot_number||'—')}</td>
          <td class="fs-md c-t3">${m.po_id
            ? `<a href="#" class="c-blue" onclick="event.preventDefault();_gotoPo(${m.po_id})" title="${_t('Bestellung öffnen')}">${esc(m.notes)}</a>`
            : esc(m.notes||'')}</td>
        </tr>`).join('')}</tbody>
      </table></div>
      <div class="fs-xs c-t4 mt-6">${_t(movements.length === 1 ? '1 Buchung total' : '{n} Buchungen total', { n: movements.length })}</div>`
      : `<div class="fs-md c-t3">${_t('Noch keine Buchungen')}</div>`}
    </div>`;
  _markActiveRow(id);   // Zeile in der Liste markieren, wie bei den Teilen
  showDetail();
}

function openRawMatModal(id) {
  _showDynModal(`<div class="modal">
    <div class="modal-head"><div class="modal-title">${id ? _t('Material bearbeiten') : _t('Neues Material')}</div><button class="btn btn-icon btn-ghost" onclick="_hideDynModal()">✕</button></div>
    <div class="modal-body" id="rawmat-modal-body"><div class="fs-md c-t3">${_t('Lädt…')}</div></div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Abbrechen')}</button>
      <button class="btn btn-primary" onclick="saveRawMat(${id||''})">${_t('Speichern')}</button>
    </div>
  </div>`);
  _loadRawMatForm(id);
}

async function _loadRawMatForm(id) {
  const all = await api('/api/raw-materials').catch(() => state.rawMaterials || []);
  state.rawMaterials = all;
  const item = id ? (all.find(x => x.id === id) || {}) : {};
  document.getElementById('rawmat-modal-body').innerHTML = `
    <div class="fs-md c-t3 mb-12">
      ${_t('Felder ausfüllen → Name wird automatisch vorgeschlagen (oder manuell überschreiben).')}
    </div>
    <div class="form-row cols2">
      <div class="fg"><label class="fl">${_t('Materialtyp *')}</label>
        <input class="fi" id="rm-type" list="rm-type-list" value="${esc(item.material_type||'')}" placeholder="${_t('PLA, PETG, ABS, TPU …')}" oninput="_rmAutoName();_rmAutoFillTemps()">
        <datalist id="rm-type-list">
          <option>PLA</option><option>PETG</option><option>ABS</option><option>ASA</option>
          <option>TPU</option><option>Nylon</option><option>HIPS</option><option>PC</option>
          <option>${_t('Aluminium')}</option><option>${_t('Stahl')}</option><option>${_t('Holz')}</option><option>${_t('Sonstiges')}</option>
        </datalist>
      </div>
      <div class="fg"><label class="fl">${_t('Farbe')}</label><input class="fi" id="rm-col" value="${esc(item.color||'')}" placeholder="${_t('z.B. Schwarz, Galaxy Black')}" oninput="_rmAutoName()"></div>
    </div>
    <div class="form-row cols3">
      <div class="fg"><label class="fl">${_t('Marke / Hersteller')}</label>
        <input class="fi" id="rm-brand" value="${esc(item.brand||'')}" placeholder="${_t('z.B. Prusament')}" oninput="_rmAutoName()" list="rm-brand-list">
        <datalist id="rm-brand-list">
          ${[...new Set((state.rawMaterials||[]).map(m=>m.brand).filter(Boolean))].map(b=>`<option value="${esc(b)}">`).join('')}
        </datalist>
      </div>
      <div class="fg"><label class="fl">${_t('Lot-Nr.')}</label><input class="fi" id="rm-lot" value="${esc(item.lot_number||'')}" placeholder="${_t('z.B. LOT-2024-001')}"></div>
      <div class="fg"><label class="fl">${_t('Einheit')}</label>
        <select class="fs" id="rm-unit">
          ${['pcs','g','kg','m','cm','mm','ml','l'].map(u=>`<option value="${u}" ${(item.unit||'pcs')===u?'selected':''}>${_unit(u)}</option>`).join('')}
        </select>
      </div>
    </div>
    <div class="form-row">
      <div class="fg"><label class="fl">${_t('Abmessungen / Grösse')}</label>
        <div class="flex items-c gap-6">
          <input class="fi grow" id="rm-dim" value="${esc(item.dimensions||'')}" placeholder="${_t('z.B. 2x20x200mm, 1000g, Ø12mm, 1m')}" oninput="_rmAutoName()">
          <button type="button" class="btn btn-ghost btn-sm" style="flex-shrink:0;font-size:var(--fs-base)" title="${_t('Durchmesserzeichen einfügen')}" onclick="const el=document.getElementById('rm-dim');const s=el.selectionStart,e=el.selectionEnd;el.value=el.value.slice(0,s)+'Ø'+el.value.slice(e);el.selectionStart=el.selectionEnd=s+1;el.focus()">Ø</button>
        </div>
      </div>
    </div>
    <div class="form-row">
      <div class="fg"><label class="fl">${_t('Name (auto-generiert, editierbar) *')}</label><input class="fi" id="rm-name" value="${esc(item.name||'')}" placeholder="${_t('z.B. PETG Schwarz 1000g Prusament')}"></div>
    </div>
    <div class="form-row cols3">
      <div class="fg"><label class="fl">${_t('Mindestbestand (Warnung)')}</label>
        <input class="fi" type="number" id="rm-min" value="${item.min_qty||''}" placeholder="0" min="0" step="any">
      </div>
      <div class="fg"><label class="fl">${_t('Gewicht / Stück (g)')}</label>
        <input class="fi" type="number" id="rm-weight" value="${item.weight_g!=null?item.weight_g:''}" placeholder="z.B. 250" min="0" step="0.1">
      </div>
    </div>
    ${!id ? `<div class="sep-label mt-4">${_t('Anfangsbestand einbuchen')}</div>
    <div class="form-row cols2">
      <div class="fg"><label class="fl">${_t('Menge')}</label>
        <input class="fi" type="number" id="rm-stock" value="" placeholder="0" min="0" step="any">
      </div>
      <div class="fg"><label class="fl">${_t('Einkaufspreis / Einheit (optional)')}</label>
        <input class="fi" type="number" id="rm-init-price" placeholder="z.B. 24.90" min="0" step="0.01">
      </div>
    </div>` : ''}
    <div class="sep-label mt-4">${_t('Druckparameter (optional)')}</div>
    <div class="form-row cols2">
      <div class="fg"><label class="fl">${_t('Düsentemperatur (°C)')}</label>
        <input class="fi" type="number" id="rm-print-temp" value="${item.print_temp||''}" placeholder="z.B. 215" min="0" step="1"></div>
      <div class="fg"><label class="fl">${_t('Betttemperatur (°C)')}</label>
        <input class="fi" type="number" id="rm-bed-temp" value="${item.bed_temp||''}" placeholder="z.B. 60" min="0" step="1"></div>
    </div>
    <div class="form-row">
      <div class="fg"><label class="fl">${_t('Notizen')}</label><textarea class="ft" id="rm-notes" rows="2">${esc(item.notes||'')}</textarea></div>
    </div>`;
}

async function saveRawMat(id) {
  const name = document.getElementById('rm-name')?.value.trim();
  if (!name) { toast(_t('Name erforderlich'), 'err'); return; }
  const body = {
    name,
    material_type: document.getElementById('rm-type')?.value.trim(),
    color: document.getElementById('rm-col')?.value.trim(),
    brand: document.getElementById('rm-brand')?.value.trim(),
    lot_number: document.getElementById('rm-lot')?.value.trim(),
    dimensions: document.getElementById('rm-dim')?.value.trim(),
    weight_g:    document.getElementById('rm-weight')?.value ? parseFloat(document.getElementById('rm-weight').value) : null,
    print_temp:  document.getElementById('rm-print-temp')?.value ? parseFloat(document.getElementById('rm-print-temp').value) : null,
    bed_temp:    document.getElementById('rm-bed-temp')?.value  ? parseFloat(document.getElementById('rm-bed-temp').value)  : null,
    min_qty: parseFloat(document.getElementById('rm-min')?.value)||0,
    unit: document.getElementById('rm-unit')?.value,
    notes: document.getElementById('rm-notes')?.value.trim(),
  };
  if (!body.name) { toast(_t('Name erforderlich'), 'err'); return; }
  if (id) {
    await api(`/api/raw-materials/${id}`, 'PUT', body);
  } else {
    const initQty   = parseFloat(document.getElementById('rm-stock')?.value) || 0;
    const initPriceRaw = document.getElementById('rm-init-price')?.value.trim();
    const initPrice = initPriceRaw !== '' ? parseFloat(initPriceRaw) : null;
    const initLot   = body.lot_number || null;
    body.stock_qty = 0; // start at 0, then book via movement so price is tracked
    const created = await api('/api/raw-materials', 'POST', body);
    if (initQty > 0) {
      await api(`/api/raw-materials/${created.id}/adjust`, 'POST',
        { qty: initQty, type: 'in', notes: _t('Anfangsbestand'), unit_price: initPrice, lot_number: initLot });
    }
  }
  _hideDynModal();
  // Refresh state and all open raw material dropdowns
  state.rawMaterials = await api('/api/raw-materials').catch(() => state.rawMaterials);
  state._psConfigLoaded = false;
  const newOpts = _buildRmOptions(state.rawMaterials);
  // Refresh select-based dropdowns (dim-rawmat, bqm-rawmat)
  ['dim-rawmat','bqm-rawmat'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = newOpts;
  });
  // li-rawmat is search-based — no innerHTML needed
  toast(_t('Gespeichert'), 'ok');
  await renderRawMaterials();
}

function _rmAutoName() {
  const type  = document.getElementById('rm-type')?.value.trim()  || '';
  const col   = document.getElementById('rm-col')?.value.trim()   || '';
  const dim   = document.getElementById('rm-dim')?.value.trim()   || '';
  const brand = document.getElementById('rm-brand')?.value.trim() || '';
  const parts = [type, col, dim, brand].filter(Boolean);
  const el = document.getElementById('rm-name');
  if (el) el.value = parts.join(' ');
}

function _rmAutoFillTemps() {
  const type = document.getElementById('rm-type')?.value.trim();
  if (!type) return;
  const tempEl = document.getElementById('rm-print-temp');
  const bedEl  = document.getElementById('rm-bed-temp');
  // Only fill if fields are still empty
  if ((tempEl?.value || bedEl?.value)) return;
  const match = (state.rawMaterials||[]).find(
    m => m.material_type?.toLowerCase() === type.toLowerCase() && (m.print_temp || m.bed_temp)
  );
  if (!match) return;
  if (match.print_temp && tempEl) tempEl.value = match.print_temp;
  if (match.bed_temp   && bedEl)  bedEl.value  = match.bed_temp;
}

// ── Artikel-Nr. vergeben (inline, kein Modal) ──────────────────
async function assignRmArticleNr(lotKey) {
  const entry = (window._rmLotMap || {})[lotKey];
  if (!entry) { toast(_t('Lot-Daten nicht gefunden'), 'err'); return; }
  const { rmId, lotNumber } = entry;
  const btn = document.getElementById('artnr-' + lotKey);
  if (btn) { btn.disabled = true; btn.textContent = '…'; }
  try {
    const r = await api(`/api/raw-materials/${rmId}/lots/assign-number`, 'POST', { lot_number: lotNumber });
    if (r.article_number) {
      entry.artNr = r.article_number;
      const el = document.getElementById('artnr-' + lotKey);
      if (el) {
        const span = document.createElement('span');
        span.id = 'artnr-' + lotKey;
        span.style.cssText = 'font-family:var(--mono);font-size:var(--fs-xs);color:var(--blue);margin-left:8px';
        span.textContent = r.article_number;
        el.replaceWith(span);
      }
      if (window._rmAllItems) {
        const updated = await api('/api/raw-materials');
        window._rmAllItems = updated;
        _renderRawMaterialsTable();
      }
    }
  } catch (e) {
    if (btn) { btn.disabled = false; btn.textContent = _t('+ Nr.'); }
    toast(_t('Fehler:') + ' ' + (e.message||'?'), 'err');
  }
}

async function openRmPrintModal(lotKey) {
  const entry = (window._rmLotMap || {})[lotKey];
  if (!entry) { toast(_t('Lot-Daten nicht gefunden'), 'err'); return; }
  const { rmId, lotNumber, artNr } = entry;

  // Direkt drucken — kein Modal, genau wie Produktion
  const btnEl = document.querySelector(`[onclick="openRmPrintModal('${lotKey}')"]`);
  const orig = btnEl ? btnEl.textContent : '';
  if (btnEl) { btnEl.textContent = '⏳'; btnEl.disabled = true; }

  try {
    const rm = await api(`/api/raw-materials/${rmId}/label?lot_number=${encodeURIComponent(lotNumber)}`);
    await api('/api/print-label', 'POST', {
      article_number: artNr || rm.article_number || '',
      name:           rm.name,
      lot_number:     lotNumber,
      brand:          rm.brand,
      color:          rm.color,
      material_type:  rm.material_type,
      print_temp:     rm.print_temp,
      bed_temp:       rm.bed_temp,
      unit:           rm.unit,
      line_width:     32,
    });
    toast(_t('Etikett gedruckt ✓'), 'ok');
  } catch (e) {
    showPrinterError(e);
  } finally {
    if (btnEl) { btnEl.textContent = orig; btnEl.disabled = false; }
  }
}

function editLotRow(movId, lotNr, qty, price, unit, matId) {
  _showDynModal(`<div class="modal modal-sm">
    <div class="modal-head"><div class="modal-title">${_t('Lot bearbeiten')}</div><button class="btn btn-icon btn-ghost" onclick="_hideDynModal()">✕</button></div>
    <div class="modal-body">
      <div class="form-row cols2">
        <div class="fg"><label class="fl">${_t('Lot-Nr.')}</label>
          <input class="fi" id="el-lot" value="${esc(lotNr)}" placeholder="—"></div>
        <div class="fg"><label class="fl">${_t('Menge ({unit})', { unit })}</label>
          <input class="fi" type="number" id="el-qty" value="${qty!=null?qty:''}" min="0" step="any"></div>
      </div>
      <div class="form-row">
        <div class="fg"><label class="fl">${_t('Einkaufspreis / {unit}', { unit })}</label>
          <input class="fi" type="number" id="el-price" value="${price!=null?price:''}" min="0" step="0.01" placeholder="—"></div>
      </div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Abbrechen')}</button>
      <button class="btn btn-primary" onclick="saveLotRow(${movId},${matId})">${_t('Speichern')}</button>
    </div>
  </div>`);
}

async function saveLotRow(movId, matId) {
  const lot_number  = document.getElementById('el-lot')?.value.trim();
  const qty         = parseFloat(document.getElementById('el-qty')?.value);
  const priceRaw    = document.getElementById('el-price')?.value.trim();
  const unit_price  = priceRaw !== '' ? parseFloat(priceRaw) : null;
  if (!qty || qty <= 0) { toast(_t('Menge erforderlich'), 'err'); return; }
  await api(`/api/raw-material-movements/${movId}`, 'PUT', { lot_number, qty, unit_price });
  _hideDynModal();
  toast(_t('Lot gespeichert'), 'ok');
  state._psConfigLoaded = false;   // Druckparameter-Dialog lädt Rohmaterial und Lots neu
  await renderRawMaterials();
  openRawMatDetail(matId);
}

async function openRawMatAdjust(id, type) {
  // Load lots for 'out' mode
  let lotsHtml = '';
  if (type === 'out') {
    const mats = await api('/api/raw-materials').catch(() => []);
    const mat  = mats.find(m => m.id === id);
    const lots = (mat?.lots || []).filter(l => l.lot_number);
    if (lots.length) {
      lotsHtml = `<div class="form-row">
        <div class="fg"><label class="fl">${_t('Von Lot abbuchen (optional)')}</label>
          <select class="fs" id="adj-lot-sel">
            <option value="">${_t('— ohne Lot-Zuordnung —')}</option>
            ${lots.map(l => {
              const rem = l.remaining_qty ?? l.qty ?? 0;
              const depleted = rem <= 0;
              return `<option value="${esc(l.lot_number)}" ${depleted?'disabled':''} style="${depleted?'text-decoration:line-through;color:var(--t4)':''}">
                ${esc(l.lot_number)} — ${_t('{n} verfügbar', { n: fmtN(rem,0) })}${l.unit_price!=null?' · '+fmtCHF(l.unit_price):''}
              </option>`;
            }).join('')}
          </select>
        </div>
      </div>`;
    }
  }
  _showDynModal(`<div class="modal modal-sm">
    <div class="modal-head"><div class="modal-title">${type==='in'?_t('+ Einbuchen'):_t('− Ausbuchen')}</div><button class="btn btn-icon btn-ghost" onclick="_hideDynModal()">✕</button></div>
    <div class="modal-body">
      ${lotsHtml}
      <div class="form-row cols2">
        <div class="fg"><label class="fl">${_t('Menge *')}</label><input class="fi" type="number" id="adj-qty" min="0" step="any" placeholder="0"></div>
        <div class="fg"><label class="fl">${_t('Notiz')}</label><input class="fi" id="adj-notes" placeholder="${_t('z.B. neue Spule, Produktion XY')}"></div>
      </div>
      ${type==='in' ? `<div class="form-row cols2">
        <div class="fg"><label class="fl">${_t('Lot-Nr. (optional)')}</label>
          <input class="fi" id="adj-lot" placeholder="${_t('z.B. LOT-2025-042')}"></div>
        <div class="fg"><label class="fl">${_t('Einkaufspreis / Einheit (optional)')}</label>
          <input class="fi" type="number" id="adj-price" min="0" step="0.01" placeholder="z.B. 24.90"></div>
      </div>` : ''}
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Abbrechen')}</button>
      <button class="btn btn-primary" onclick="saveRawMatAdjust(${id},'${type}')">${_t('Buchen')}</button>
    </div>
  </div>`);
}

async function saveRawMatAdjust(id, type) {
  const qty = parseFloat(document.getElementById('adj-qty')?.value);
  if (!qty || qty <= 0) { toast(_t('Menge erforderlich'), 'err'); return; }
  const notes = document.getElementById('adj-notes')?.value.trim();
  const unit_price = parseFloat(document.getElementById('adj-price')?.value) || null;
  // 'in': lot from text field; 'out': lot from dropdown selector
  const lot_number = type === 'out'
    ? (document.getElementById('adj-lot-sel')?.value || null)
    : (document.getElementById('adj-lot')?.value.trim() || null);
  const r = await api(`/api/raw-materials/${id}/adjust`, 'POST', { qty, type, notes, unit_price, lot_number });
  _hideDynModal();
  toast(_t('Gebucht — neuer Bestand: {n}', { n: fmtN(r.stock_qty,0) }), 'ok');
  await renderRawMaterials();
  openRawMatDetail(id);
}
