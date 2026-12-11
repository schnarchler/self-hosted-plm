// 10-documents.js — Itemvergleich, Revisionsvergleich, Dokumentvorlagen, PDF (Rechnung/Angebot/Lieferschein), Drucken
// Teil der aufgeteilten app.js; klassische Scripts mit gemeinsamem globalem Scope,
// Ladereihenfolge siehe index.html.
// -- ITEMVERGLEICH ---------------------------------------------
let _compareSearchTimer;
function openItemCompareSearch(itemId) {
  window._compareBaseId = itemId;
  document.getElementById('cmp-search').value = '';
  document.getElementById('cmp-results').innerHTML = '';
  openModal('itemCompareModal');
  document.getElementById('cmp-search').focus();
}

function _compareSearch(q) {
  clearTimeout(_compareSearchTimer);
  const el = document.getElementById('cmp-results');
  if (!q) { el.innerHTML = ''; return; }
  _compareSearchTimer = setTimeout(async () => {
    const items = await api('/api/items-for-bom?q=' + encodeURIComponent(q)).catch(() => []);
    const base = window._compareBaseId;
    const filtered = items.filter(i => i.id !== base);
    if (!filtered.length) { el.innerHTML = '<div style="padding:10px;font-size:13px;color:var(--t3)">' + _t('Keine Treffer') + '</div>'; return; }
    el.innerHTML = filtered.map(i => `
      <div onclick="runItemCompare(${base},${i.id})"
        style="padding:8px 12px;cursor:pointer;display:flex;align-items:center;gap:8px;border-bottom:1px solid var(--line)"
        onmouseover="this.style.background='var(--bg3)'" onmouseout="this.style.background=''">
        ${_itemChip(i.item_type,16)}
        <span style="font-family:var(--mono);font-size:13px;color:var(--blue)">${esc(i.item_number)}</span>
        <span style="flex:1;font-size:13px">${esc(i.name)}</span>
        <span style="font-size:12px;color:var(--t4);font-family:var(--mono)">${esc(i.project_number)}</span>
      </div>`).join('');
  }, 200);
}

async function runItemCompare(idA, idB) {
  closeModal('itemCompareModal');
  const [a, b] = await Promise.all([api('/api/items/' + idA), api('/api/items/' + idB)]);
  _renderCompare(a, b);
}

function _renderCompare(a, b) {
  const revA = a.revisions?.[0], revB = b.revisions?.[0];

  const metaRow = (label, vA, vB) => {
    const diff = String(vA||'') !== String(vB||'');
    const hi = diff ? 'background:#fef3c7' : '';
    return `<tr>
      <td style="color:#6b7280;font-weight:600;width:110px;padding:5px 8px;border:1px solid #e5e7eb;font-size:13px">${label}</td>
      <td style="padding:5px 8px;border:1px solid #e5e7eb;font-size:13px;${hi}">${vA||'—'}</td>
      <td style="padding:5px 8px;border:1px solid #e5e7eb;font-size:13px;${hi}">${vB||'—'}</td>
    </tr>`;
  };

  const metaHtml = `<table style="width:100%;border-collapse:collapse;margin-bottom:16px">
    <thead><tr>
      <th style="padding:6px 8px;background:#f3f4f6;border:1px solid #e5e7eb;font-size:11px;text-transform:uppercase;letter-spacing:.5px;color:#6b7280;width:110px">${_t('Eigenschaft')}</th>
      <th style="padding:6px 8px;background:#eff6ff;border:1px solid #e5e7eb;font-size:13px;color:#1d4ed8;font-weight:700">${escHtml(a.item_number)}</th>
      <th style="padding:6px 8px;background:#f0fdf4;border:1px solid #e5e7eb;font-size:13px;color:#16a34a;font-weight:700">${escHtml(b.item_number)}</th>
    </tr></thead>
    <tbody>
      ${metaRow('Name', escHtml(a.name), escHtml(b.name))}
      ${metaRow(_t('Typ'), a.item_type.toUpperCase(), b.item_type.toUpperCase())}
      ${metaRow(_t('Projekt'), a.project?.number, b.project?.number)}
      ${metaRow(_t('Klassifizierung'), a.classification, b.classification)}
      ${metaRow(_t('Gewicht (g)'), a.effective_weight_g != null ? fmtN(a.effective_weight_g,1) : null, b.effective_weight_g != null ? fmtN(b.effective_weight_g,1) : null)}
      ${metaRow(_t('Preis (CHF)'), a.default_price != null ? fmtN(a.default_price,2) : null, b.default_price != null ? fmtN(b.default_price,2) : null)}
      ${metaRow(_t('Akt. Revision'), revA ? 'rev'+revA.rev+' ('+revA.status+')' : null, revB ? 'rev'+revB.rev+' ('+revB.status+')' : null)}
    </tbody></table>`;

  // BOM diff (only if both are ASM)
  let bomHtml = '';
  if (a.item_type === 'asm' && b.item_type === 'asm') {
    const bomA = revA?.bom || [], bomB = revB?.bom || [];
    const mapA = new Map(bomA.map(r => [r.child_item_id, r]));
    const mapB = new Map(bomB.map(r => [r.child_item_id, r]));
    const allIds = new Set([...mapA.keys(), ...mapB.keys()]);

    const rows = [...allIds].map(id => {
      const ra = mapA.get(id), rb = mapB.get(id);
      const item = ra || rb;
      const onlyA = ra && !rb, onlyB = !ra && rb;
      const qtyDiff = ra && rb && ra.quantity !== rb.quantity;
      const bg = onlyA ? '#fef2f2' : onlyB ? '#f0fdf4' : qtyDiff ? '#fef3c7' : '';
      return `<tr style="background:${bg}">
        <td style="font-family:monospace;font-size:12px;padding:4px 8px;border:1px solid #e5e7eb;color:#1d4ed8">${escHtml(item.item_number)}</td>
        <td style="font-size:13px;padding:4px 8px;border:1px solid #e5e7eb">${escHtml(item.name)}</td>
        <td style="text-align:center;padding:4px 8px;border:1px solid #e5e7eb;font-family:monospace">${ra ? fmtN(ra.quantity,0)+' '+_unit(ra.unit) : '<span style="color:#d1d5db">—</span>'}</td>
        <td style="text-align:center;padding:4px 8px;border:1px solid #e5e7eb;font-family:monospace">${rb ? fmtN(rb.quantity,0)+' '+_unit(rb.unit) : '<span style="color:#d1d5db">—</span>'}</td>
        <td style="padding:4px 8px;border:1px solid #e5e7eb;font-size:12px;color:${onlyA?'#dc2626':onlyB?'#16a34a':qtyDiff?'#d97706':'#9ca3af'}">${onlyA?_t('nur A'):onlyB?_t('nur B'):qtyDiff?_t('Mengenabw.'):'='}</td>
      </tr>`;
    }).join('');

    bomHtml = `<div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#9ca3af;margin:16px 0 6px">${_t('Stückliste')}</div>
    <table style="width:100%;border-collapse:collapse;margin-bottom:8px">
      <thead><tr>
        <th style="padding:5px 8px;background:#f3f4f6;border:1px solid #e5e7eb;font-size:11px;text-align:left;color:#6b7280">${_t('Item-Nummer')}</th>
        <th style="padding:5px 8px;background:#f3f4f6;border:1px solid #e5e7eb;font-size:11px;text-align:left;color:#6b7280">${_t('Name')}</th>
        <th style="padding:5px 8px;background:#eff6ff;border:1px solid #e5e7eb;font-size:11px;color:#1d4ed8">${_t('Menge A')}</th>
        <th style="padding:5px 8px;background:#f0fdf4;border:1px solid #e5e7eb;font-size:11px;color:#16a34a">${_t('Menge B')}</th>
        <th style="padding:5px 8px;background:#f3f4f6;border:1px solid #e5e7eb;font-size:11px;color:#6b7280">${_t('Diff')}</th>
      </tr></thead>
      <tbody>${rows || '<tr><td colspan="5" style="padding:8px;color:#9ca3af;text-align:center;border:1px solid #e5e7eb">' + _t('Beide BOMs leer') + '</td></tr>'}</tbody>
    </table>
    <div style="display:flex;gap:16px;font-size:12px;color:#6b7280">
      <span style="background:#fef2f2;padding:2px 8px;border-radius:4px">${_t('Rot = nur in A')}</span>
      <span style="background:#f0fdf4;padding:2px 8px;border-radius:4px">${_t('Grün = nur in B')}</span>
      <span style="background:#fef3c7;padding:2px 8px;border-radius:4px">${_t('Gelb = Mengenabweichung')}</span>
    </div>`;
  }

  // Datasets diff
  const dsA = (revA?.datasets || []).map(d => d.ds_type + ':' + (d.original_filename || d.filename));
  const dsB = (revB?.datasets || []).map(d => d.ds_type + ':' + (d.original_filename || d.filename));
  const allDs = [...new Set([...dsA, ...dsB])].sort();
  const dsHtml = allDs.length ? `
    <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#9ca3af;margin:16px 0 6px">${_t('Dateien (aktive Revision)')}</div>
    <table style="width:100%;border-collapse:collapse">
      <thead><tr>
        <th style="padding:5px 8px;background:#f3f4f6;border:1px solid #e5e7eb;font-size:11px;text-align:left;color:#6b7280">${_t('Datei')}</th>
        <th style="padding:5px 8px;background:#eff6ff;border:1px solid #e5e7eb;font-size:11px;color:#1d4ed8;width:60px">A</th>
        <th style="padding:5px 8px;background:#f0fdf4;border:1px solid #e5e7eb;font-size:11px;color:#16a34a;width:60px">B</th>
      </tr></thead>
      <tbody>${allDs.map(f => {
        const inA = dsA.includes(f), inB = dsB.includes(f);
        const bg = !inA ? '#f0fdf4' : !inB ? '#fef2f2' : '';
        const [typ, name] = f.split(':');
        return `<tr style="background:${bg}">
          <td style="padding:4px 8px;border:1px solid #e5e7eb;font-size:12px;font-family:monospace">${escHtml(typ)} · ${escHtml(name)}</td>
          <td style="text-align:center;padding:4px 8px;border:1px solid #e5e7eb">${inA?'✓':''}</td>
          <td style="text-align:center;padding:4px 8px;border:1px solid #e5e7eb">${inB?'✓':''}</td>
        </tr>`;
      }).join('')}</tbody>
    </table>` : '';

  const html = `<!DOCTYPE html><html lang="${LANG}"><head><meta charset="UTF-8">
    <title>${_t('Vergleich')} ${escHtml(a.item_number)} ↔ ${escHtml(b.item_number)}</title>
    <style>body{font-family:'Helvetica Neue',Arial,sans-serif;font-size:13px;color:#1f2937;margin:0;padding:24px}
    h1{font-size:16px;font-weight:700;margin:0;color:#111827}
    @media print{body{padding:12px}}</style>
    </head><body>
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;margin-bottom:16px">
      <h1>${_t('Vergleich ↔')}</h1>
      <div style="display:flex;flex-direction:column;align-items:flex-end">${_docLogo(state.settings || {}, '')}</div>
    </div>
    ${metaHtml}${bomHtml}${dsHtml}
    <div style="margin-top:20px;font-size:12px;color:#d1d5db;text-align:right">${new Date().toLocaleDateString(LOCALE)}</div>
    </body></html>`;
  const w = window.open('', '_blank', 'width=1000,height=750');
  w.document.write(html);
  w.document.close();
}

// -- REVISIONSVERGLEICH ----------------------------------------
// Zwei Revisionen desselben Items gegenüberstellen: Kopfdaten,
// Druckparameter, Stückliste, Normteile und Dateien. Die Unterschiede rechnet
// der Server aus (/api/items/:id/compare), hier stehen sie mit denselben
// Bezeichnungen wie im Datenblatt (PRINT_PARAMS, PLM_ST_LABEL).
const COMPARE_META_LABEL = {
  status: 'Status', description: _t('Beschreibung'), item_description: _t('Teilebeschreibung'), eco_reason: _t('ECO-Grund'),
  released_at: _t('Freigegeben am'), released_by: _t('Freigegeben von'),
  weight_g: _t('Gewicht'), default_price: _t('Verkaufspreis'),
};
const COMPARE_CHANGE = {
  added:   { label: _t('neu'),      color: 'var(--green)', bg: 'var(--green-soft)' },
  removed: { label: 'entfernt', color: 'var(--red)',   bg: 'var(--red-soft)' },
  changed: { label: _t('geändert'), color: 'var(--amber)', bg: 'var(--amber-soft)' },
  same:    { label: 'gleich',   color: 'var(--t4)',    bg: 'transparent' },
};
let _cmpState = { itemId: null, onlyChanges: true, cache: {} };

async function openRevisionCompare(itemId, revA, revB) {
  const item = state.item?.id === itemId ? state.item : await api(`/api/items/${itemId}`).catch(() => null);
  if (!item) return;
  const revs = item.revisions || [];   // neueste zuerst
  if (revs.length < 2) return toast(_t('Dieses Item hat nur eine Revision'), 'err');
  // Standard: gewählte Revision gegen die nächstältere
  const bId = revB || (revs.some(r => r.id === state.activeRevId) ? state.activeRevId : revs[0].id);
  const bIdx = revs.findIndex(r => r.id === bId);
  const aId = revA || (revs[bIdx + 1] || revs[bIdx - 1]).id;
  _cmpState = { itemId, onlyChanges: _cmpState.onlyChanges, cache: {} };
  const opts = sel => revs.map(r => `<option value="${r.id}"${r.id === sel ? ' selected' : ''}>rev${esc(r.rev)} · ${r.status}${r.delivered?.length ? ' · ' + _t('geliefert') : ''}</option>`).join('');

  _showDynModal(`<div class="modal" style="max-width:920px;width:96vw">
    <div class="modal-head">
      <div class="modal-title" style="display:flex;align-items:center;gap:8px;min-width:0">
        <span>${_t('Revisionen vergleichen')}</span>
        <span style="font-family:var(--mono);font-size:13px;color:var(--t3);font-weight:400;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(item.item_number)} · ${esc(item.name)}</span>
      </div>
    </div>
    <div class="modal-body" style="max-height:72vh;overflow-y:auto">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px">
        <select class="fs" id="cmp-rev-a" style="max-width:230px" onchange="_loadRevisionCompare()" aria-label="${_t('Revision A')}">${opts(aId)}</select>
        <button class="btn btn-ghost btn-sm" onclick="_swapRevisionCompare()" title="${_t('Seiten tauschen')}">⇄</button>
        <select class="fs" id="cmp-rev-b" style="max-width:230px" onchange="_loadRevisionCompare()" aria-label="${_t('Revision B')}">${opts(bId)}</select>
        <label style="margin-left:auto;display:flex;align-items:center;gap:6px;font-size:13px;color:var(--t2);cursor:pointer">
          <input type="checkbox" ${_cmpState.onlyChanges ? 'checked' : ''} style="accent-color:var(--blue)"
            onchange="_cmpState.onlyChanges=this.checked;_loadRevisionCompare()"> ${_t('Nur Änderungen')}
        </label>
      </div>
      <div id="cmp-body"><div style="color:var(--t3);font-size:13px">${_t('Wird verglichen…')}</div></div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Schliessen')}</button>
    </div>
  </div>`);
  _loadRevisionCompare();
}

function _swapRevisionCompare() {
  const a = document.getElementById('cmp-rev-a'), b = document.getElementById('cmp-rev-b');
  if (!a || !b) return;
  [a.value, b.value] = [b.value, a.value];
  _loadRevisionCompare();
}

async function _loadRevisionCompare() {
  const a = document.getElementById('cmp-rev-a')?.value, b = document.getElementById('cmp-rev-b')?.value;
  const host = document.getElementById('cmp-body');
  if (!a || !b || !host) return;
  if (a === b) { host.innerHTML = '<div style="color:var(--t3);font-size:13px">' + _t('Zweimal dieselbe Revision gewählt — bitte zwei verschiedene wählen.') + '</div>'; return; }
  const key = a + ':' + b;
  try {
    _cmpState.cache[key] = _cmpState.cache[key] || await api(`/api/items/${_cmpState.itemId}/compare?a=${a}&b=${b}`);
  } catch { host.innerHTML = '<div style="color:var(--red);font-size:13px">' + _t('Vergleich fehlgeschlagen.') + '</div>'; return; }
  host.innerHTML = _renderRevisionCompare(_cmpState.cache[key], _cmpState.onlyChanges);
}

function _renderRevisionCompare(c, only) {
  const A = 'rev' + esc(c.a.rev), B = 'rev' + esc(c.b.rev);
  const none = '<span style="color:var(--t4)">—</span>';
  const val = v => (v === null || v === undefined || v === '') ? none : esc(v);
  const chip = ch => {
    const k = COMPARE_CHANGE[ch] || COMPARE_CHANGE.same;
    return `<span class="chip" style="color:${k.color};border-color:${k.color}">${k.label}</span>`;
  };
  const tr = (change, cells) => `<tr style="background:${(COMPARE_CHANGE[change] || COMPARE_CHANGE.same).bg}">${cells.map(x => `<td style="vertical-align:top">${x}</td>`).join('')}</tr>`;
  const table = (head, rows) => rows.length
    ? `<div class="tbl-wrap"><table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>` : '';
  const section = (title, changes, total, body) => `
    <div class="sep-label" style="margin-top:16px">${title}
      <span style="margin-left:8px;font-family:var(--mono);font-size:11px;text-transform:none;letter-spacing:0;color:${changes ? 'var(--amber)' : 'var(--t4)'}">${changes ? _t(changes === 1 ? '1 Änderung' : '{n} Änderungen', { n: changes }) : _t('keine Änderung')}</span>
    </div>
    ${body || `<div style="font-size:13px;color:var(--t4);padding:2px 0 6px">${total ? _t('Keine Unterschiede.') : _t('In beiden Revisionen leer.')}</div>`}`;

  const head = r => `<div style="flex:1;min-width:210px;padding:9px 11px;background:var(--bg2);border:1px solid var(--line);border-radius:var(--r-sm)">
      <div style="display:flex;align-items:center;gap:6px">
        <span class="status st-${r.status}">rev${esc(r.rev)}</span>
        <span style="font-size:13px;color:var(--t3)">${esc(PLM_ST_LABEL[r.status] || r.status)}</span>
        ${r.delivered?.length ? `<span title="Geliefert: ${esc(r.delivered.join(', '))}">🚚</span>` : ''}
      </div>
      <div style="font-size:12px;color:var(--t3);margin-top:4px">${_t('angelegt {date}', { date: fmtDate(r.created_at) })}${r.released_at ? ' · ' + _t('freigegeben {date}', { date: fmtDate(r.released_at) }) : ''}</div>
      ${r.description ? `<div style="font-size:12.5px;color:var(--t2);margin-top:3px">${esc(r.description)}</div>` : ''}
    </div>`;

  const metaRows = c.meta.filter(m => !only || m.changed).map(m => {
    const show = v => m.field === 'weight_g' ? val(v != null ? fmtN(v, 1) + ' g' : null)
      : m.field === 'default_price' ? val(v != null ? fmtChf(v) : null)
      : m.field.endsWith('_at') ? val(v && fmtDate(v)) : m.field === 'status' && v ? `${esc(v)} <span style="color:var(--t3)">${esc(PLM_ST_LABEL[v] || '')}</span>` : val(v);
    return tr(m.changed ? 'changed' : 'same', [esc(COMPARE_META_LABEL[m.field] || m.field), show(m.a), show(m.b), chip(m.changed ? 'changed' : 'same')]);
  });
  const psRows = c.print_settings.filter(p => !only || p.changed).map(p =>
    tr(p.changed ? 'changed' : 'same', [esc(printParamLabel(p.field)), val(fmtPrintParam(p.field, p.a)), val(fmtPrintParam(p.field, p.b)), chip(p.changed ? 'changed' : 'same')]));

  const qty = s => !s ? none : `${fmtN(s.quantity, 0)} ${esc(_unit(s.unit))}`
    + (s.pinned_rev ? ` <span style="font-size:11px;color:var(--t3)" title="${_t('fest auf diese Revision')}">🔒rev${esc(s.pinned_rev)}</span>` : '');
  const note = r => r.change !== 'changed' ? '' : ' <span style="font-size:11px;color:var(--t3)">'
    + [r.qty_changed ? _t('Menge') : '', r.rev_changed ? 'Revision' : ''].filter(Boolean).join(', ') + '</span>';
  const bomRows = c.bom.filter(r => !only || r.change !== 'same').map(r => tr(r.change, [
    `${_itemChip(r.item_type, 14)} <span style="font-family:var(--mono);color:var(--blue);cursor:pointer" onclick="_hideDynModal();gotoPlmItem(${r.child_item_id})">${esc(r.item_number)}</span>`,
    esc(r.name), qty(r.a), qty(r.b), chip(r.change) + note(r)]));
  const stdRows = c.bom_std.filter(r => !only || r.change !== 'same').map(r => tr(r.change, [
    `<span style="font-family:var(--mono)">${esc(r.designation)}</span>`, esc(r.name || ''), qty(r.a), qty(r.b), chip(r.change)]));

  const file = s => !s ? none : `${esc(_cleanDsName(s.original_name))} <span style="color:var(--t4);font-size:11px;white-space:nowrap">${fmtSize(s.file_size)} · v${esc(s.version || '1')}</span>`;
  const content = r => r.content === 'identical' ? ' <span style="font-size:11px;color:var(--t4)">' + _t('Inhalt gleich') + '</span>'
    : r.content === 'different' ? ' <span style="font-size:11px;color:var(--t3)">' + _t('Inhalt geändert') + '</span>'
    : r.content === 'unknown' ? ' <span style="font-size:11px;color:var(--t4)">' + _t('Inhalt nicht geprüft') + '</span>' : '';
  const dsRows = c.datasets.filter(r => !only || r.change !== 'same').map(r => tr(r.change, [
    `<span class="ds-type ${dtClass(r.name, r.ds_type)}">${fileLabel(r.name, r.ds_type)}</span>`, file(r.a), file(r.b), chip(r.change) + content(r)]));

  const total = Object.values(c.summary).reduce((s, n) => s + n, 0);
  const isAsm = c.item.item_type === 'asm';
  return `
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:stretch">${head(c.a)}<div style="align-self:center;color:var(--t4)">→</div>${head(c.b)}</div>
    <div style="font-size:13px;margin-top:10px;color:${total ? 'var(--t2)' : 'var(--green)'}">
      ${total ? _t(total === 1 ? '1 Unterschied von {a} nach {b}' : '{n} Unterschiede von {a} nach {b}', { n: total, a: A, b: B }) : _t('{a} und {b} unterscheiden sich nicht.', { a: A, b: B })}
    </div>
    ${section(_t('Kopfdaten'), c.summary.meta, c.meta.length, table([_t('Feld'), A, B, ''], metaRows))}
    ${section(_t('Druckparameter'), c.summary.print_settings, c.print_settings.length, table([_t('Parameter'), A, B, ''], psRows))}
    ${isAsm || c.bom.length ? section(_t('Stückliste'), c.summary.bom, c.bom.length, table(['Item', 'Name', A, B, ''], bomRows)) : ''}
    ${isAsm || c.bom_std.length ? section(_t('Normteile'), c.summary.bom_std, c.bom_std.length, table([_t('Normteil'), 'Name', A, B, ''], stdRows)) : ''}
    ${section(_t('Dateien'), c.summary.datasets, c.datasets.length, table([_t('Typ'), A, B, ''], dsRows))}
    <div style="font-size:12px;color:var(--t4);margin-top:12px">
      ${_t('Dateien werden über den Namen ohne „_revN" zugeordnet; bei gleicher Grösse vergleicht PLM den Inhalt.')}
    </div>`;
}

// -- DOKUMENTVORLAGEN ------------------------------------------
// Briefkopf: mit Logo das Logo und der Firmenname klein darunter (Rechnungen
// brauchen den Namen, nicht jedes Logo enthält ihn) — ohne Logo wie bisher.
function _docLogo(s, nameHtml) {
  if (!s.company_logo_at) return nameHtml;
  return `<img src="${location.origin}/api/settings/logo?v=${escHtml(String(s.company_logo_at))}" alt="${escHtml(s.company_name || '')}" style="display:block;max-height:60px;max-width:220px;margin-bottom:6px">
    ${s.company_name ? `<div style="font-size:13px;font-weight:600;color:#1f2937">${escHtml(s.company_name)}</div>` : ''}`;
}

// Prüfprotokoll: Vorlage aus den Einstellungen (PLM-Tab), ohne Eintrag
// gilt der Standard. Gespeichert als JSON unter pruef_template. Der Standard
// steht in der Sprache der Belege — darum eine Funktion: die Einstellung ist
// beim Laden der Scripts noch nicht bekannt.
const _pruefDefault = () => ({
  points: [_d('Masshaltigkeit / Abmessungen'), _d('Oberflächenqualität'), _d('Materialprüfung'),
    _d('Funktionsprüfung'), _d('Kennzeichnung / Beschriftung'), _d('Verpackung / Versand')].map(label => ({ label, soll: '' })),
  empty_rows: 3,
  decisions: [_d('Freigegeben'), _d('Nacharbeit'), _d('Ausschuss')],
  signatures: [_d('Geprüft durch'), _d('Freigegeben durch'), _d('Datum')],
  note: '',
});

// Fehlende oder kaputte Felder fallen einzeln auf den Standard zurück.
// Eine leere Liste bleibt leer — so lässt sich z.B. der Prüfentscheid weglassen.
function getPruefTemplate(raw = state.settings?.pruef_template) {
  let t = {};
  try { t = JSON.parse(raw || '{}') || {}; } catch {}
  const words = (v, def) => Array.isArray(v) ? v.map(x => String(x ?? '').trim()).filter(Boolean) : [...def];
  const n = parseInt(t.empty_rows, 10);
  const PRUEF_DEFAULT = _pruefDefault();
  return {
    points: Array.isArray(t.points)
      ? t.points.map(p => ({ label: String(p?.label ?? '').trim(), soll: String(p?.soll ?? '').trim() })).filter(p => p.label)
      : PRUEF_DEFAULT.points.map(p => ({ ...p })),
    empty_rows: Number.isFinite(n) ? Math.max(0, Math.min(20, n)) : PRUEF_DEFAULT.empty_rows,
    decisions: words(t.decisions, PRUEF_DEFAULT.decisions),
    signatures: words(t.signatures, PRUEF_DEFAULT.signatures),
    note: typeof t.note === 'string' ? t.note.trim() : '',
  };
}

function openDocTemplateModal(itemId) {
  window._docTemplateItem = state.item;
  const isASM = state.item?.item_type === 'asm';
  document.getElementById('dtpl-cards').innerHTML = [
    { type:'datenblatt', label:_t('Datenblatt'), desc:_t('Allgemeine Informationen, Druckparameter, Revisionen, Lager, Dateien und Varianten') },
    isASM ? { type:'stueckliste', label:_t('Stückliste'), desc:_t('Vollständige BOM-Tabelle mit Mengen, Preisen und Entwicklungszeit') } : null,
    { type:'pruefprotokoll', label:_t('Prüfprotokoll'), desc:_t('Prüfpunkte und Unterschriften nach der Vorlage in Einstellungen → Prüfprotokoll') },
  ].filter(Boolean).map(t => `
    <div onclick="generateItemTemplate('${t.type}')" style="padding:14px 16px;background:var(--bg2);border:1px solid var(--line);border-radius:var(--r);cursor:pointer;transition:background .12s" onmouseover="this.style.background='var(--bg3)'" onmouseout="this.style.background='var(--bg2)'">
      <div style="font-weight:600;font-size:14px;color:var(--t1);margin-bottom:3px">${t.label}</div>
      <div style="font-size:13px;color:var(--t3)">${t.desc}</div>
    </div>`).join('');
  openModal('docTemplateModal');
}

// opts (Vorschau aus den Einstellungen): item, pruef = ungespeicherte
// Vorlage, preview = ohne Druckdialog
function generateItemTemplate(type, opts = {}) {
  closeModal('docTemplateModal');
  const item = opts.item || window._docTemplateItem;
  if (!item) return;
  const s = state.settings || {};
  const today = new Date().toLocaleDateString(_docLocale());
  // Dieselbe Revision wie am Bildschirm (Auswahl im Revisionen-Tab)
  const rev = (item.revisions || []).find(r => r.id === state.activeRevId) || item.revisions?.[0];
  const pcode = item.short_code && item.item_type !== 'doc' ? item.short_code + (rev ? '-' + rev.rev : '') : '';
  const qr = type === 'datenblatt' && typeof qrSvg === 'function'
    ? qrSvg(item.item_number, 76, { dark: '#111827', light: '#ffffff' }) : '';

  const companyLines = [s.company_street, [s.company_postal_code, s.company_city].filter(Boolean).join(' ')].filter(Boolean);
  const hdr = `
    <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:28px;padding-bottom:14px;border-bottom:2px solid #1d4ed8">
      <div>
        ${_docLogo(s, `<div style="font-size:18px;font-weight:700;color:#1d4ed8">${escHtml(s.company_name||'')}</div>`)}
        <div style="font-size:12px;color:#6b7280;margin-top:2px;line-height:1.6">${companyLines.map(l=>escHtml(l)).join(' · ')}${s.company_phone?' · '+escHtml(s.company_phone):''}${s.company_email?' · '+escHtml(s.company_email):''}</div>
      </div>
      <div style="display:flex;gap:12px;align-items:flex-start">
        <div style="text-align:right">
          <div style="font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#9ca3af;margin-bottom:2px">${escHtml(item.item_type.toUpperCase())}</div>
          <div style="font-family:monospace;font-size:15px;font-weight:700;color:#1d4ed8">${escHtml(item.item_number)}</div>
          ${pcode ? `<div style="font-size:12px;color:#6b7280">${_d('Kurzcode')} <b style="font-family:monospace;color:#111827">${escHtml(pcode)}</b></div>` : ''}
          <div style="font-size:12px;color:#6b7280">${today}</div>
        </div>
        ${qr ? `<div style="line-height:0">${qr}</div>` : ''}
      </div>
    </div>
    <div style="margin-bottom:22px">
      <div style="font-size:20px;font-weight:700;color:#111827">${escHtml(item.name)}</div>
      ${revDesc(item, rev) ? `<div style="font-size:13px;color:#6b7280;margin-top:4px">${escHtml(revDesc(item, rev))}</div>` : ''}
    </div>
    ${itemHints(item).map(h => `<div class="warn"><b>⚠ ${h.label}</b><br>${escHtml(h.text)}</div>`).join('')}`;

  const css = `body{font-family:'Helvetica Neue',Arial,sans-serif;font-size:13px;color:#1f2937;margin:0;padding:28px}
    table{width:100%;border-collapse:collapse;margin-bottom:16px}
    th{background:#f3f4f6;font-size:11px;text-transform:uppercase;letter-spacing:.5px;padding:6px 10px;text-align:left;border:1px solid #e5e7eb;color:#6b7280}
    td{padding:6px 10px;border:1px solid #e5e7eb;font-size:13px;vertical-align:top;overflow-wrap:anywhere}
    .kv td{width:32%}.kv td.k{width:18%;color:#6b7280;font-weight:600;overflow-wrap:normal}
    .txt{font-size:13px;line-height:1.6;color:#374151;margin-bottom:16px}
    .sec{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#9ca3af;margin:18px 0 6px}
    .badge{display:inline-block;padding:1px 7px;border-radius:20px;font-size:11px;font-weight:600}
    .warn{margin:-8px 0 16px;padding:9px 12px;border:2px solid #dc2626;border-radius:6px;background:#fef2f2;color:#7f1d1d;font-size:13px;line-height:1.5;white-space:pre-wrap;break-inside:avoid}
    @media print{body{padding:14px}.sec{break-after:avoid}tr{break-inside:avoid}}`;

  // Bezeichnung/Wert-Paare, zwei je Zeile. Leere Werte fallen weg; ein
  // dritter Eintrag true gibt dem Wert die ganze Breite (lange Texte).
  const kvTable = rows => {
    const keep = rows.filter(([, v]) => v !== null && v !== undefined && v !== '');
    if (!keep.length) return '';
    const td = ([k, v]) => `<td class="k">${escHtml(k)}</td><td>${escHtml(v)}</td>`;
    const pad = '<td class="k"></td><td></td>';
    const trs = [];
    let half = null;
    for (const r of keep) {
      if (r[2]) {
        if (half) { trs.push(`<tr>${td(half)}${pad}</tr>`); half = null; }
        trs.push(`<tr><td class="k">${escHtml(r[0])}</td><td colspan="3">${escHtml(r[1])}</td></tr>`);
      } else if (half) { trs.push(`<tr>${td(half)}${td(r)}</tr>`); half = null; }
      else half = r;
    }
    if (half) trs.push(`<tr>${td(half)}${pad}</tr>`);
    return `<table class="kv"><tbody>${trs.join('')}</tbody></table>`;
  };

  let body = '';

  // Gleiche Abschnitte wie das Datenblatt am Bildschirm (renderItemSheet)
  if (type === 'datenblatt') {
    // Aussenmasse der Revision; bei mehreren STL mit verschiedenen Massen alle mit Dateinamen
    const dims = revDims(rev);
    const dimsOne = new Set(dims.map(d => d.txt)).size === 1;
    body += `<div class="sec">${_d('Allgemein')}</div>` + kvTable([
      [_d('Typ'), item.item_type.toUpperCase()],
      [_d('Projekt'), item.project ? item.project.number + ' · ' + item.project.name : null],
      [_d('Klassifizierung'), item.classification],
      [_d('Gewicht'), revWeightTxt(item, rev)],
      [_d('Aussenmasse'), !dims.length ? null : dimsOne ? dims[0].txt : dims.map(d => d.name + ': ' + d.txt).join(' · '), !dimsOne],
      [_d('Verkaufspreis'), revPrice(item, rev) != null ? fmtChf(revPrice(item, rev)) : null],
      [_d('Entwicklungszeit'), _fmtHours(item.dev_hours)],
      ...(item.dev_cost != null ? [[_d('Entwicklungskosten'), fmtChf(item.dev_cost)]] : []),
      [_d('Erstellt'), fmtDocD(item.created_at, null)],
      [_d('Quelle'), item.source_url, true],
    ]);

    // Eigenschaften der Klassifizierung (Werkstoff, Hersteller …)
    const attrs = item.attributes || {};
    const attrTable = kvTable(classFieldsOf(item.classification).map(f => [f.label, attrs[f.id] || null]));
    if (attrTable) body += `<div class="sec">${_d('Eigenschaften')}</div>` + attrTable;

    if (item.notes) body += `<div class="sec">${_d('Notizen')}</div><div class="txt">${escHtml(item.notes)}</div>`;

    if (rev) {
      body += `<div class="sec">${_d('Revision rev{rev}', { rev: escHtml(rev.rev) })}</div>` + kvTable([
        ['Status', rev.status + (_dSt('plm', rev.status) !== rev.status ? ' · ' + _dSt('plm', rev.status) : '')],
        [_d('Angelegt'), fmtDocD(rev.created_at, null)],
        [_d('Freigegeben'), rev.released_at ? fmtDocD(rev.released_at) + (rev.released_by ? ' · ' + rev.released_by : '') : null],
        [_d('Beschreibung'), rev.description, true],
        [_d('ECO-Grund'), rev.eco_reason, true],
      ]);
    }

    // Alle Druckparameter, nicht nur die zwölf vom Bildschirm
    const ps = rev?.print_settings;
    if (ps) {
      const psRows = PRINT_PARAMS.filter(([k]) => k !== 'notes').map(([k, label]) =>
        [_d(label), k === 'raw_material_id' ? ps.raw_material_name || null : fmtPrintParam(k, ps[k], _d)]);
      psRows.push([_d('Notizen'), ps.notes, true]);
      const t = kvTable(psRows);
      if (t) body += `<div class="sec">${_d('Druckparameter rev{rev}', { rev: escHtml(rev.rev) })}</div>` + t;
    }

    if (item.item_type === 'asm' && rev) {
      const bom = rev.bom || [];
      const std = rev.bom_std || [];
      if (bom.length || std.length) {
        const bomTotal = bom.reduce((s, b) => s + (b.default_price != null ? b.default_price * b.quantity : 0), 0);
        const stdTotal = std.reduce((s, b) => s + (b.unit_price || 0) * b.quantity, 0);
        const unpriced = bom.filter(b => b.default_price == null).length;
        // Welche Teile verbaut sind — wie im Datenblatt am Bildschirm; Preise
        // und Entwicklungszeit je Position stehen in der PDF „Stückliste“
        const rows = [...bom.slice().sort((a, b) => (a.position || 999) - (b.position || 999)),
          ...std.slice().sort((a, b) => (a.position || 999) - (b.position || 999))];
        body += `<div class="sec">${_d('Stückliste rev{rev}', { rev: escHtml(rev.rev) })}</div><table>
          <thead><tr><th style="width:30px">${_d('Pos')}</th><th>${_d('Item-Nummer')}</th><th>Name</th><th>Revision</th><th style="text-align:right">${_d('Menge')}</th><th>${_d('Einh.')}</th></tr></thead>
          <tbody>${rows.map((b, i) => {
            const r = b.child_effective_rev || b.child_active_rev;
            return `<tr>
            <td style="color:#9ca3af">${i + 1}</td>
            <td style="font-family:monospace;color:#1d4ed8">${escHtml(b.item_number || b.designation || '')}</td>
            <td>${escHtml(b.item_number ? b.name : [_d('Normteil'), b.material].filter(Boolean).join(' · '))}</td>
            <td style="font-family:monospace;font-size:12px">${r ? 'rev' + escHtml(r.rev) : '—'}</td>
            <td style="text-align:right;font-family:monospace">${fmtN(b.quantity, 0)}</td>
            <td>${escHtml(_dunit(b.unit))}</td>
          </tr>`;
          }).join('')}</tbody></table>` + kvTable([
          [_d('Teilesumme'), bomTotal ? fmtChf(bomTotal) : null],
          [_d('Normteilsumme'), stdTotal ? fmtChf(stdTotal) : null],
          [_d('Gesamt'), (bomTotal + stdTotal) ? fmtChf(bomTotal + stdTotal) : null],
          [_d('Hinweis'), unpriced ? _d('{n} von {total} eigenen Teilen ohne Preis — Summe unvollständig', { n: unpriced, total: bom.length }) : null, true],
        ]);
      }
    }

    const inv = item.inventory || [];
    if (inv.length) {
      body += `<div class="sec">${_d('Lagerbestand')}</div><table>
        <thead><tr><th>${_d('Lagerartikel')}</th><th>${_d('SKU')}</th><th style="text-align:right">${_d('Bestand')}</th><th style="text-align:right">${_d('Minimum')}</th><th style="text-align:right">${_d('Preis')}</th></tr></thead>
        <tbody>${inv.map(l => `<tr>
          <td>${escHtml(l.name)}</td>
          <td style="font-family:monospace;font-size:12px">${escHtml(l.sku||'')}</td>
          <td style="text-align:right;font-family:monospace">${fmtN(l.stock_qty||0, 1)} ${escHtml(_dunit(l.unit))}</td>
          <td style="text-align:right;font-family:monospace">${l.min_qty != null ? fmtN(l.min_qty, 1) : '—'}</td>
          <td style="text-align:right;font-family:monospace">${l.price_per_unit != null ? fmtChf(l.price_per_unit) + '/' + escHtml(_dunit(l.unit)) : '—'}</td>
        </tr>`).join('')}</tbody></table>`;
    }

    if ((item.revisions||[]).length) {
      body += `<div class="sec">${_d('Revisionen')}</div><table>
        <thead><tr><th>Revision</th><th>Status</th><th>${_d('Beschreibung')}</th><th>${_d('Angelegt')}</th><th>${_d('Freigegeben')}</th></tr></thead>
        <tbody>${item.revisions.map(r=>`<tr>
          <td style="font-family:monospace;font-weight:700">rev${escHtml(r.rev)}</td>
          <td><span class="badge" style="background:#dbeafe;color:#1d4ed8">${escHtml(r.status)}</span></td>
          <td>${escHtml(r.description||'')}</td>
          <td style="color:#6b7280;font-size:12px">${fmtDocD(r.created_at,'')}</td>
          <td style="color:#6b7280;font-size:12px">${fmtDocD(r.released_at,'')}${r.released_by ? ' · ' + escHtml(r.released_by) : ''}</td>
        </tr>`).join('')}</tbody></table>`;
    }

    // original_name ist der Name, den der Benutzer sieht; filename nur der Speichername
    const allDatasets = (item.revisions||[]).flatMap(r=>(r.datasets||[]).map(d=>({...d, rev:r.rev, revStatus:r.status})));
    if (allDatasets.length) {
      body += `<div class="sec">${_d('Dateien')}</div><table>
        <thead><tr><th>Revision</th><th>${_d('Typ')}</th><th>${_d('Dateiname')}</th><th>${_d('Grösse')}</th><th>${_d('Datum')}</th></tr></thead>
        <tbody>${allDatasets.map(d=>`<tr>
          <td style="font-family:monospace">rev${escHtml(d.rev)}</td>
          <td style="color:#6b7280">${escHtml(fileLabel(d.original_name, d.ds_type))}</td>
          <td style="font-family:monospace;font-size:12px">${escHtml(d.original_name||d.filename)}</td>
          <td style="color:#6b7280;white-space:nowrap">${fmtSize(d.file_size)}</td>
          <td style="color:#6b7280;font-size:12px">${fmtDocD(d.uploaded_at,'')}</td>
        </tr>`).join('')}</tbody></table>`;
    }

    if ((item.variants||[]).length) {
      body += `<div class="sec">${_d('Varianten')}</div><table>
        <thead><tr><th>${_d('Item-Nummer')}</th><th>Name</th><th>${_d('Typ')}</th></tr></thead>
        <tbody>${item.variants.map(v=>`<tr>
          <td style="font-family:monospace;color:#1d4ed8">${escHtml(v.item_number)}</td>
          <td>${escHtml(v.name)}</td>
          <td>${escHtml(v.item_type.toUpperCase())}</td>
        </tr>`).join('')}</tbody></table>`;
    }

  } else if (type === 'stueckliste') {
    const bom = rev?.bom || [];
    const bomStd = rev?.bom_std || [];
    const totalPrice = bom.reduce((s,b) => s + (b.default_price != null ? b.default_price * b.quantity : 0), 0);
    const totalDev = bom.reduce((s,b) => s + (b.dev_hours||0), 0);

    body += `<div style="display:flex;gap:20px;margin-bottom:16px;font-size:13px;color:#6b7280">
      <span>${_d('Revision:')} <strong style="font-family:monospace;color:#1d4ed8">rev${rev?.rev||'—'}</strong></span>
      <span class="badge" style="background:#dbeafe;color:#1d4ed8">${rev?.status||''}</span>
    </div>`;

    if (bom.length) {
      body += `<div class="sec">${_d('Stückliste – Parts')}</div><table>
        <thead><tr><th style="width:30px">${_d('Pos')}</th><th>${_d('Item-Nummer')}</th><th>Name</th><th>Revision</th><th style="text-align:right">${_d('Menge')}</th><th>${_d('Einh.')}</th><th style="text-align:right">${_d('VP (CHF)')}</th><th style="text-align:right">${_d('⏱ Entw.h')}</th></tr></thead>
        <tbody>${bom.map((b,i)=>`<tr>
          <td style="color:#9ca3af">${b.position||i+1}</td>
          <td style="font-family:monospace;color:#1d4ed8">${escHtml(b.item_number)}</td>
          <td>${escHtml(b.name)}</td>
          <td style="font-family:monospace;font-size:12px">${(b.child_effective_rev || b.child_active_rev) ? 'rev' + escHtml((b.child_effective_rev || b.child_active_rev).rev) : '—'}</td>
          <td style="text-align:right;font-family:monospace">${fmtN(b.quantity,0)}</td>
          <td>${escHtml(_dunit(b.unit))}</td>
          <td style="text-align:right;font-family:monospace">${b.default_price != null ? fmtN(b.default_price * b.quantity, 2) : '—'}</td>
          <td style="text-align:right;font-family:monospace;color:#d97706">${(b.dev_hours||0) > 0 ? fmtN(b.dev_hours,2) : '—'}</td>
        </tr>`).join('')}
        <tr style="background:#f9fafb;font-weight:700">
          <td colspan="6" style="text-align:right;color:#6b7280">${_d('Total')}</td>
          <td style="text-align:right;font-family:monospace">${totalPrice > 0 ? fmtN(totalPrice,2) : '—'}</td>
          <td style="text-align:right;font-family:monospace;color:#d97706">${totalDev > 0 ? fmtN(totalDev,2) : '—'}</td>
        </tr></tbody></table>`;
    }

    if (bomStd.length) {
      body += `<div class="sec">${_d('Normteile')}</div><table>
        <thead><tr><th>${_d('Bezeichnung')}</th><th>${_d('Norm')}</th><th>Material</th><th style="text-align:right">${_d('Menge')}</th><th>${_d('Einh.')}</th></tr></thead>
        <tbody>${bomStd.map(b=>`<tr>
          <td>${escHtml(b.designation)}</td>
          <td style="font-family:monospace;font-size:12px">${escHtml(b.standard === 'other' ? '' : b.standard||'')} ${escHtml(b.std_number||'')}</td>
          <td>${escHtml(b.material||'')}</td>
          <td style="text-align:right;font-family:monospace">${fmtN(b.quantity,0)}</td>
          <td>${escHtml(_dunit(b.unit))}</td>
        </tr>`).join('')}</tbody></table>`;
    }

    if (!bom.length && !bomStd.length) body += '<div style="color:#9ca3af;font-size:13px">' + _d('Keine Positionen.') + '</div>';

  } else if (type === 'pruefprotokoll') {
    const tpl = opts.pruef || getPruefTemplate();
    // Leerzeilen ohne Nummer — zum Ergänzen von Hand
    const checkRows = [...tpl.points, ...Array.from({ length: tpl.empty_rows }, () => ({ label: '', soll: '' }))];
    body += `<div style="display:flex;gap:20px;margin-bottom:16px;font-size:13px;color:#6b7280">
      <span>${_d('Revision:')} <strong style="font-family:monospace;color:#1d4ed8">rev${rev?.rev||'—'}</strong></span>
      <span class="badge" style="background:#dbeafe;color:#1d4ed8">${rev?.status||''}</span>
      ${revEffWeight(item, rev) != null ? `<span>${_d('Gewicht:')} <strong>${fmtN(revEffWeight(item, rev),1)} g</strong></span>` : ''}
      ${item.classification ? `<span>${_d('Klassifizierung:')} <strong>${escHtml(item.classification)}</strong></span>` : ''}
    </div>
    ${tpl.note ? `<div class="txt">${escHtml(tpl.note)}</div>` : ''}
    <div class="sec">${_d('Prüfpunkte')}</div>
    <table>
      <thead><tr><th style="width:28px">${_d('Nr')}</th><th>${_d('Prüfpunkt')}</th><th style="width:120px">${_d('Soll')}</th><th style="width:120px">${_d('Ist')}</th><th style="width:36px">OK</th><th style="width:120px">${_d('Bemerkung')}</th></tr></thead>
      <tbody>${checkRows.map((c,i)=>`<tr style="height:28px">
        <td style="color:#9ca3af;font-size:12px">${c.label ? i+1 : ''}</td>
        <td>${escHtml(c.label)}</td><td>${escHtml(c.soll)}</td><td></td>
        <td style="text-align:center;font-size:16px"></td>
        <td></td>
      </tr>`).join('')}</tbody>
    </table>
    ${tpl.decisions.length ? `<div class="sec" style="margin-top:24px">${_d('Prüfentscheid')}</div>
    <div style="display:flex;gap:24px;flex-wrap:wrap;margin-bottom:28px">
      ${tpl.decisions.map(d => `<label style="display:flex;align-items:center;gap:6px;font-size:13px"><span style="width:16px;height:16px;border:1px solid #9ca3af;display:inline-block;border-radius:3px"></span> ${escHtml(d)}</label>`).join('')}
    </div>` : ''}
    ${tpl.signatures.length ? `<div style="display:flex;gap:32px;margin-top:16px">
      ${tpl.signatures.map(sg => `<div style="flex:1"><div style="font-size:12px;color:#6b7280;margin-bottom:4px">${escHtml(sg)}</div><div style="border-bottom:1px solid #9ca3af;height:36px"></div></div>`).join('')}
    </div>` : ''}`;
  }

  const templateLabels = { datenblatt:_d('Datenblatt'), stueckliste:_d('Stückliste'), pruefprotokoll:_d('Prüfprotokoll') };
  const html = `<!DOCTYPE html><html lang="${_docLang()}"><head><meta charset="UTF-8">
    <title>${templateLabels[type]||type} – ${escHtml(item.item_number)}</title>
    <style>${css}</style></head><body>
    ${hdr}${body}
    <div style="margin-top:28px;padding-top:10px;border-top:1px solid #e5e7eb;font-size:12px;color:#d1d5db;text-align:right">${escHtml(item.item_number)} · ${templateLabels[type]||type} · ${today}</div>
    ${opts.preview ? '' : '<script>window.onload=()=>window.print();<\/script>'}
    </body></html>`;
  const w = window.open('', '_blank', 'width=950,height=750');
  w.document.write(html);
  w.document.close();
}

// -- PRUEFPROTOKOLL-VORLAGE (Einstellungen → Klassifizierungen) --------------
function _renderPruefSettings(tpl = getPruefTemplate()) {
  const el = document.getElementById('st-pruef-box');
  if (!el) return;
  const n = tpl.points.length;
  el.innerHTML = `
    <div id="st-pruef-points" style="display:flex;flex-direction:column;gap:6px;margin-bottom:8px">
      ${tpl.points.map((p, i) => `<div class="pruef-row" style="display:flex;align-items:center;gap:6px">
        <span style="font-family:var(--mono);font-size:12px;color:var(--t4);width:18px;text-align:right;flex-shrink:0">${i + 1}</span>
        <input class="fi pruef-label" value="${esc(p.label)}" placeholder="${_t('Prüfpunkt')}" style="flex:1;font-size:13px;padding:3px 7px;height:28px">
        <input class="fi pruef-soll" value="${esc(p.soll)}" placeholder="${_t('Soll (optional)')}" style="width:160px;font-size:13px;padding:3px 7px;height:28px">
        <button class="btn btn-ghost btn-icon btn-sm" onclick="_movePruefPoint(${i},-1)" title="${_t('Nach oben')}"${i === 0 ? ' disabled' : ''}>↑</button>
        <button class="btn btn-ghost btn-icon btn-sm" onclick="_movePruefPoint(${i},1)" title="${_t('Nach unten')}"${i === n - 1 ? ' disabled' : ''}>↓</button>
        <button class="btn btn-red btn-icon btn-sm" onclick="_removePruefPoint(${i})" title="${_t('Entfernen')}">✕</button>
      </div>`).join('') || '<div style="font-size:13px;color:var(--t3)">' + _t('Keine Prüfpunkte — das Protokoll hat dann nur Leerzeilen.') + '</div>'}
    </div>
    <div style="display:flex;gap:8px;align-items:center;margin-bottom:14px">
      <input class="fi" id="st-pruef-new" placeholder="${_t('Neuer Prüfpunkt…')}" style="max-width:280px" onkeydown="if(event.key==='Enter')_addPruefPoint()">
      <button class="btn btn-ghost btn-sm" onclick="_addPruefPoint()">${_t('+ Hinzufügen')}</button>
    </div>
    <div class="form-row cols3">
      <div class="fg"><label class="fl">${_t('Leerzeilen zum Ausfüllen')}</label>
        <input class="fi" id="st-pruef-empty" type="number" min="0" max="20" value="${tpl.empty_rows}"></div>
    </div>
    <div class="form-row cols2">
      <div class="fg"><label class="fl">${_t('Prüfentscheid (mit Komma getrennt)')}</label>
        <input class="fi" id="st-pruef-dec" value="${esc(tpl.decisions.join(', '))}" placeholder="${_t('leer = kein Prüfentscheid')}"></div>
      <div class="fg"><label class="fl">${_t('Unterschriften (mit Komma getrennt)')}</label>
        <input class="fi" id="st-pruef-sig" value="${esc(tpl.signatures.join(', '))}" placeholder="${_t('leer = keine Unterschriftszeilen')}"></div>
    </div>
    <div class="form-row">
      <div class="fg"><label class="fl">${_t('Hinweis über den Prüfpunkten (optional)')}</label>
        <textarea class="ft" id="st-pruef-note" rows="2" placeholder="${_t('z.B. Prüfmittel: Messschieber · Sichtprüfung bei Tageslicht')}">${esc(tpl.note)}</textarea></div>
    </div>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:6px">
      <button class="btn btn-primary btn-sm" onclick="_savePruefSettings()">${_t('Speichern')}</button>
      <button class="btn btn-ghost btn-sm" onclick="_previewPruef()">${_t('Vorschau')}</button>
      <button class="btn btn-ghost btn-sm" onclick="_resetPruefSettings()">${_t('Standard einsetzen')}</button>
      <span id="st-pruef-msg" style="font-size:13px;color:var(--t3)"></span>
    </div>`;
}

// Formular → Vorlage, geprüft wie beim Laden. keepEmpty: beim Verschieben
// und Entfernen müssen die Indizes zu den Zeilen im Formular passen, auch
// wenn ein Prüfpunkt gerade leer ist — sonst verschöbe sich alles danach.
function _readPruefForm(keepEmpty = false) {
  const val = id => document.getElementById(id)?.value || '';
  const split = id => val(id).split(',').map(x => x.trim()).filter(Boolean);
  const points = [...document.querySelectorAll('#st-pruef-points .pruef-row')].map(r => ({
    label: r.querySelector('.pruef-label').value.trim(),
    soll:  r.querySelector('.pruef-soll').value.trim(),
  }));
  const t = getPruefTemplate(JSON.stringify({
    points, empty_rows: val('st-pruef-empty'),
    decisions: split('st-pruef-dec'), signatures: split('st-pruef-sig'), note: val('st-pruef-note'),
  }));
  if (keepEmpty) t.points = points;
  return t;
}

function _movePruefPoint(i, dir) {
  const t = _readPruefForm(true);
  const j = i + dir;
  if (j < 0 || j >= t.points.length) return;
  [t.points[i], t.points[j]] = [t.points[j], t.points[i]];
  _renderPruefSettings(t);
}
function _removePruefPoint(i) {
  const t = _readPruefForm(true);
  t.points.splice(i, 1);
  _renderPruefSettings(t);
}
function _addPruefPoint() {
  const inp = document.getElementById('st-pruef-new');
  const label = inp?.value.trim();
  if (!label) return;
  const t = _readPruefForm(true);
  t.points.push({ label, soll: '' });
  _renderPruefSettings(t);
  document.getElementById('st-pruef-new')?.focus();
}
function _resetPruefSettings() {
  _renderPruefSettings(getPruefTemplate(''));
  const msg = document.getElementById('st-pruef-msg');
  if (msg) { msg.textContent = _t('Standard eingesetzt — mit Speichern übernehmen'); msg.style.color = 'var(--amber)'; }
}

// Vorschau mit einem Beispielteil und der Vorlage, wie sie gerade im Formular steht
function _previewPruef() {
  generateItemTemplate('pruefprotokoll', {
    item: { id: 0, item_type: 'prt', item_number: 'P000-prt-001', name: _t('Beispielteil'), description: _t('Vorschau der Prüfprotokoll-Vorlage'),
      classification: getClassifications()[0]?.name || null, effective_weight_g: 12.5, revisions: [{ id: 0, rev: '1', status: 'DFT' }] },
    pruef: _readPruefForm(),
    preview: true,
  });
}

async function _savePruefSettings() {
  await api('/api/settings', 'PUT', { pruef_template: JSON.stringify(_readPruefForm()) });
  state.settings = await api('/api/settings');
  _renderPruefSettings();
  const msg = document.getElementById('st-pruef-msg');
  if (msg) { msg.textContent = _t('Gespeichert'); msg.style.color = 'var(--green)'; setTimeout(() => { msg.textContent = ''; }, 2000); }
  toast(_t('Prüfprotokoll-Vorlage gespeichert'), 'ok');
}

// -- PDF GENERATION (Rechnung + Angebot) -----------------------
function escHtml(s) {
  return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;').replace(/\n/g,'<br>');
}

// type: 'order-quote' (Auftrag in der Angebotsphase) oder 'invoice'.
// Beide liefern dieselbe Datenform, deshalb reicht ein Renderer.
async function generateDoc(id, type) {
  const endpoint = type === 'order-quote' ? `/api/orders/${id}/order-quote-data`
    : `/api/orders/${id}/invoice-data`;
  const d = await api(endpoint);
  const s = state.settings;
  const today = new Date().toLocaleDateString(_docLocale());
  const isQuote = type === 'order-quote';
  // Auftrag zum Bestätigen: wie die Rechnung, aber ohne erfasste Zeiten, mit
  // Bestätigungsfeld für den Kunden (bestätigt / abgelehnt, Ort, Datum, Unterschrift)
  const isOrderDoc = type === 'order';
  const docLabel = isQuote ? _d('Angebot') : isOrderDoc ? _d('Auftrag') : _d('Rechnung');
  const recipient = isQuote ? _d('Angebotsempfänger') : isOrderDoc ? _d('Auftraggeber') : _d('Rechnungsempfänger');
  const color = '#1d4ed8';

  // Company address block from settings
  const companyLines = [
    s.company_street,
    [s.company_postal_code, s.company_city].filter(Boolean).join(' '),
    s.company_country && s.company_country !== 'Schweiz' ? s.company_country : ''
  ].filter(Boolean);

  const bankInfo = [
    s.bank_name,
    s.bank_iban ? 'IBAN: ' + s.bank_iban : '',
    s.bank_bic  ? 'BIC: '  + s.bank_bic  : ''
  ].filter(Boolean).join(' · ');

  const ct = d.contact;   // Ansprechpartner: leere Angaben fehlen einfach
  const footer = isQuote
    ? (s.quote_footer   || _d('Dieses Angebot ist freibleibend.'))
    : isOrderDoc ? (s.order_footer || _d('Bitte prüfen Sie den Auftrag und senden Sie ihn bestätigt oder abgelehnt an uns zurück.'))
    : (s.invoice_footer || _d('Bitte begleichen Sie den Betrag gemäss Zahlungsbedingungen.'));

  // Customer address
  const custAddrLines = [
    d.customer_street,
    d.customer_postal_code && d.customer_city ? d.customer_postal_code + ' ' + d.customer_city : (d.customer_city||''),
    d.customer_country && d.customer_country !== 'Schweiz' ? d.customer_country : ''
  ].filter(Boolean);

  // fmtP: Zeilen und Zwischensummen genau; fmtPay nur für den Gesamtbetrag (5 Rappen)
  const fmtP = v => fmtCHF(v);

  const hourlyRate = d.hourly_rate || 0;
  const hasDiscount = (d.discount_pct||0) > 0 || (d.positions||[]).some(p=>(p.discount_pct||0)>0);
  const cols = hasDiscount ? 5 : 4;
  const rows = (d.positions||[]).map(p => {
    const lineTotal = p.quantity * p.unit_price * (1 - (p.discount_pct||0)/100);
    let html = '<tr style="border-bottom:1px solid #e5e7eb">'
      +'<td style="padding:8px 6px">'+escHtml(p.description)+(p.item_number?' <span style="font-size:13px;color:#6b7280">['+p.item_number+']</span>':'')
      +(p.notes?'<br><span style="font-size:13px;color:#9ca3af">'+escHtml(p.notes)+'</span>':'')+'</td>'
      +'<td style="padding:8px 6px;text-align:right">'+p.quantity+' '+_dunit(p.unit)+'</td>'
      +'<td style="padding:8px 6px;text-align:right">'+fmtP(p.unit_price)+'</td>'
      +(hasDiscount?(p.discount_pct?'<td style="padding:8px 6px;text-align:right;color:#d97706">'+p.discount_pct+'%</td>':'<td style="padding:8px 6px;text-align:right;color:#9ca3af">—</td>'):'')
      +'<td style="padding:8px 6px;text-align:right;font-weight:600">'+fmtP(lineTotal)+'</td>'
      +'</tr>';
    if (p.sub_items && p.sub_items.length) {
      html += p.sub_items.map(s =>
        '<tr style="background:#f9fafb">'
        +'<td style="padding:4px 6px 4px 22px;color:#6b7280;font-size:13px">↳ '+(s.item_type==='asm'?'📦':s.item_type==='doc'?'📄':'🔩')+' '+escHtml(s.item_number)+' – '+escHtml(s.name)+'</td>'
        +'<td style="padding:4px 6px;text-align:right;font-size:13px;color:#6b7280">'+s.quantity+' '+_dunit(s.unit)+'</td>'
        +'<td style="padding:4px 6px"></td>'
        +(hasDiscount?'<td style="padding:4px 6px"></td>':'')
        +'<td style="padding:4px 6px"></td>'
        +'</tr>'
      ).join('');
    }
    return html;
  }).join('');

  // Document-level Arbeitszeit row (include_hours=true for both quotes and orders)
  const quoteWorkHours = d.include_hours && (d.estimated_hours||0) > 0 ? parseFloat(d.estimated_hours) : 0;
  const quoteWorkCost  = quoteWorkHours > 0 && hourlyRate > 0 ? quoteWorkHours * hourlyRate : 0;
  const quoteWorkRow   = quoteWorkCost > 0
    ? '<tr style="border-bottom:1px solid #e5e7eb">'
      +'<td style="padding:8px 6px">' + _d('Arbeitszeit') + '</td>'
      +'<td style="padding:8px 6px;text-align:right">'+fmtN(quoteWorkHours,2)+' h</td>'
      +'<td style="padding:8px 6px;text-align:right">'+fmtP(hourlyRate)+'/h</td>'
      +(hasDiscount?'<td style="padding:8px 6px;text-align:right;color:#9ca3af">—</td>':'')
      +'<td style="padding:8px 6px;text-align:right;font-weight:600">'+fmtP(quoteWorkCost)+'</td>'
      +'</tr>'
    : '';

  // Billable time entries (only for invoices/orders, not quotes)
  const billableTime = !isQuote && !isOrderDoc && d.billable_time?.length ? d.billable_time : [];
  // Satz pro Eintrag vom Server (Standard-Stundensatz)
  const timeRows = billableTime.map(t => {
    const hrs = parseFloat(t.hours) || 0;
    const cost = hrs * (t.rate || 0);
    return '<tr style="border-bottom:1px solid #e5e7eb">'
      +'<td style="padding:8px 6px">'+(t.description||_d('Arbeitszeit'))+(t.date?' <span style="font-size:13px;color:#9ca3af">['+t.date+']</span>':'')+'</td>'
      +'<td style="padding:8px 6px;text-align:right">'+fmtN(hrs,2)+' h</td>'
      +'<td style="padding:8px 6px;text-align:right">'+fmtP(t.rate || 0)+'/h</td>'
      +(hasDiscount?'<td style="padding:8px 6px"></td>':'')
      +'<td style="padding:8px 6px;text-align:right;font-weight:600">'+fmtP(cost)+'</td>'
      +'</tr>';
  }).join('');
  const timeTotal = billableTime.reduce((s, t) => s + (parseFloat(t.hours)||0) * (t.rate || 0), 0);
  // Gesamtbetrag: Positionen + Arbeitszeit (geschätzt und erfasst), der Rabatt des
  // Auftrags gilt für alles, darauf die MwSt. (wie orderInvoiceAmounts im Server)
  const allWorkTotal = quoteWorkCost + timeTotal;
  const orderPct = d.discount_pct || 0;
  const workDiscount = allWorkTotal * orderPct / 100;
  const workNet = allWorkTotal - workDiscount;
  const workTaxExtra = d.include_tax ? workNet * (d.tax_rate || 0) / 100 : 0;
  const grandTotal = (d.total || 0) + workNet + workTaxExtra;
  const workRows = (quoteWorkCost > 0 ? '<div class="total-row"><span>' + _d('Arbeitszeit') + '</span><span>'+fmtP(quoteWorkCost)+'</span></div>' : '')
    + (billableTime.length ? '<div class="total-row"><span>' + _d('Arbeitszeit (verrechenbar)') + '</span><span>'+fmtP(timeTotal)+'</span></div>' : '');

  const html = `<!DOCTYPE html>
<html lang="${_docLang()}">
<head><meta charset="UTF-8"><title>${docLabel} ${d.number}</title>
<style>
  body{font-family:'Helvetica Neue',Arial,sans-serif;font-size:13px;color:#1f2937;margin:0;padding:40px}
  .header{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:40px}
  .company-name{font-size:22px;font-weight:700;color:${color};letter-spacing:-0.5px}
  .company-detail{font-size:13px;color:#6b7280;margin-top:2px;line-height:1.6}
  .doc-label{font-size:28px;font-weight:700;color:#111827;margin-bottom:4px}
  .meta{color:#6b7280;font-size:13px;line-height:1.7}
  .addr-block{margin:30px 0;display:flex;gap:60px}
  .addr-label{font-size:13px;text-transform:uppercase;letter-spacing:1px;color:#9ca3af;margin-bottom:4px}
  table{width:100%;border-collapse:collapse;margin:20px 0}
  thead{background:#f9fafb}
  thead th{text-align:left;padding:10px 6px;font-size:13px;text-transform:uppercase;letter-spacing:0.5px;color:#6b7280;border-bottom:2px solid #e5e7eb}
  .totals{margin-left:auto;width:300px;margin-top:10px}
  .total-row{display:flex;justify-content:space-between;padding:5px 0;font-size:13px;border-bottom:1px solid #f3f4f6}
  .total-gross{display:flex;justify-content:space-between;padding:10px 0;font-size:16px;font-weight:700;border-top:2px solid ${color};margin-top:4px;color:${color}}
  .footer{margin-top:50px;padding-top:16px;border-top:1px solid #e5e7eb;font-size:13px;color:#9ca3af}
  .confirm{margin-top:36px;padding:16px 18px;border:1px solid #d1d5db;border-radius:8px;page-break-inside:avoid}
  .confirm-title{font-weight:700;font-size:14px;margin-bottom:12px}
  .confirm-boxes{display:flex;gap:40px;font-size:14px;margin-bottom:28px}
  .confirm-box{display:inline-block;width:14px;height:14px;border:1.5px solid #374151;border-radius:2px;vertical-align:-2px;margin-right:8px}
  .sign{display:flex;gap:40px}
  .sign > div{flex:1;font-size:12px;color:#6b7280}
  .sign-line{border-bottom:1px solid #374151;height:30px;margin-bottom:4px}
  .badge{display:inline-block;background:#dbeafe;color:${color};font-size:13px;padding:2px 8px;border-radius:20px;font-weight:600}
  @media print{body{padding:20px}}
</style>
</head>
<body>
<div class="header">
  <div>
    ${_docLogo(s, `<div class="company-name">${escHtml(s.company_name || '')}</div>`)}
    <div class="company-detail">
      ${companyLines.map(l => escHtml(l)).join('<br>')}
      ${s.company_phone ? '<br>'+escHtml(s.company_phone) : ''}
      ${s.company_email ? ' · '+escHtml(s.company_email) : ''}
      ${s.company_uid   ? '<br>'+escHtml(s.company_uid)  : ''}
    </div>
  </div>
  <div style="text-align:right">
    <div class="doc-label">${docLabel}</div>
    <div style="font-family:monospace;font-size:13px;color:${color}">${d.number}</div>
    <div class="meta">
      ${_d('Datum:')} ${today}<br>
      ${isQuote && d.valid_until ? _d('Gültig bis:') + ' ' +fmtDocD(d.valid_until)+'<br>' : ''}
      ${!isQuote && d.order_date ? _d('Auftragsdatum:') + ' ' +fmtDocD(d.order_date)+'<br>' : ''}
      ${!isQuote && d.delivery_date ? _d('Lieferdatum:') + ' ' +fmtDocD(d.delivery_date)+'<br>' : ''}
      ${d.payment_terms ? _d('Zahlung:') + ' ' +escHtml(d.payment_terms) : ''}
    </div>
  </div>
</div>

<div class="addr-block">
  ${d.customer_name ? `<div>
    <div class="addr-label">${recipient}</div>
    <div style="font-weight:600;font-size:13px">${escHtml(d.customer_name)}</div>
    ${d.customer_number ? '<div style="font-size:13px;color:#6b7280">'+d.customer_number+'</div>' : ''}
    <div style="margin-top:4px;line-height:1.7;color:#374151">${custAddrLines.map(l=>escHtml(l)).join('<br>')}</div>
    ${d.customer_email ? '<div style="margin-top:4px;color:#6b7280">'+escHtml(d.customer_email)+'</div>' : ''}
  </div>` : `<div><div class="addr-label">${recipient}</div><div style="color:#9ca3af">${_d('Kein Kunde zugewiesen')}</div></div>`}
  <div>
    <div class="addr-label">${isQuote ? _d('Betreff') : _d('Auftrag')}</div>
    <div style="font-weight:600">${escHtml(d.title)}</div>
    ${isOrderDoc ? '' : `<div style="margin-top:4px"><span class="badge">${esc(_dSt('order', d.status))}</span></div>`}
    ${d.notes ? '<div style="margin-top:6px;font-size:13px;color:#6b7280">'+escHtml(d.notes)+'</div>' : ''}
  </div>
  ${ct ? `<div>
    <div class="addr-label">${_d('Ihr Ansprechpartner')}</div>
    <div style="font-weight:600">${escHtml(ct.name)}</div>
    <div style="line-height:1.7;color:#374151">${[ct.job_title, ct.phone, ct.email].filter(Boolean).map(l => escHtml(l)).join('<br>')}</div>
  </div>` : ''}
</div>

<table>
  <thead><tr>
    <th>${_d('Beschreibung')}</th>
    <th style="text-align:right">${_d('Menge')}</th>
    <th style="text-align:right">${_d('Einzelpreis')}</th>
    ${hasDiscount ? '<th style="text-align:right">' + _d('Rabatt') + '</th>' : ''}
    <th style="text-align:right">${_d('Total')}</th>
  </tr></thead>
  <tbody>${rows || `<tr><td colspan="${cols}" style="padding:20px;text-align:center;color:#9ca3af">${_d('Keine Positionen')}</td></tr>`}${quoteWorkRow}${timeRows}</tbody>
</table>

<div class="totals">
  ${orderPct > 0
    ? (allWorkTotal > 0 ? '<div class="total-row"><span>' + _d('Positionen') + '</span><span>'+fmtP(d.subtotal)+'</span></div>' + workRows : '')
      + '<div class="total-row"><span>' + _d('Zwischentotal') + '</span><span>'+fmtP(d.subtotal + allWorkTotal)+'</span></div>'
      + '<div class="total-row" style="color:#d97706"><span>' + _d('Rabatt') + ' '+orderPct+'%</span><span>-'+fmtP(d.discount_amount + workDiscount)+'</span></div>'
      + '<div class="total-row"><span>' + _d('Netto') + '</span><span>'+fmtP(d.net + workNet)+'</span></div>'
    : '<div class="total-row"><span>' + _d('Positionen Netto') + '</span><span>'+fmtP(d.net)+'</span></div>' + workRows}
  ${d.include_tax ? '<div class="total-row"><span>MwSt. '+(d.tax_rate ?? 0)+'%</span><span>'+fmtP(d.tax_amount + workTaxExtra)+'</span></div>' : ''}
  <div class="total-gross"><span>${_d('Gesamtbetrag')}</span><span>${fmtPay(grandTotal)}</span></div>
</div>

${isOrderDoc ? `<div class="confirm">
  <div class="confirm-title">${_d('Bestätigung durch den Auftraggeber')}</div>
  <div class="confirm-boxes"><span><span class="confirm-box"></span>${_d('Auftrag bestätigt')}</span><span><span class="confirm-box"></span>${_d('Auftrag abgelehnt')}</span></div>
  <div class="sign"><div><div class="sign-line"></div>${_d('Ort, Datum')}</div><div><div class="sign-line"></div>${_d('Unterschrift')}</div></div>
</div>` : ''}

<div class="footer">
  <div style="margin-bottom:4px">${escHtml(footer)}</div>
  ${bankInfo ? '<div>'+escHtml(bankInfo)+'</div>' : ''}
  <div style="margin-top:6px;color:#d1d5db">${today}</div>
</div>
<script>window.onload = () => window.print();<\/script>
</body></html>`;

  const w = window.open('', '_blank', 'width=900,height=700');
  w.document.write(html);
  w.document.close();

  // Der Rechnungsdruck ist der Moment des Fakturierens — den Status danach
  // von Hand nachzuziehen wird regelmaessig vergessen.
  if (type === 'invoice') offerInvoicedStatus(id);
}

// Nach dem Rechnungsdruck anbieten, den Auftrag als fakturiert zu markieren.
async function offerInvoicedStatus(orderId) {
  const o = (state.orders || []).find(x => x.id === orderId)
    || await api(`/api/orders/${orderId}`).catch(() => null);
  if (!o || o.status === 'INVOICED' || o.status === 'CANCELLED') return;

  _showDynModal(`<div class="modal" style="max-width:420px">
    <div class="modal-head"><div class="modal-title">${_t('Rechnung erstellt')}</div></div>
    <div class="modal-body" style="font-size:13px;color:var(--t2)">
      ${_t('Auftrag {number} steht auf „{status}“.', { number: `<strong style="font-family:var(--mono);color:var(--t1)">${esc(o.number || '')}</strong>`, status: esc(ORDER_ST_LABEL[o.status] || o.status) })}<br><br>
      ${_t('Soll er als <strong>fakturiert</strong> markiert werden?')}
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Später')}</button>
      <button class="btn btn-primary" onclick="_markInvoiced(${orderId})">${_t('Als fakturiert markieren')}</button>
    </div>
  </div>`);
}

async function _markInvoiced(orderId) {
  _hideDynModal();
  try {
    await api(`/api/orders/${orderId}/status`, 'PUT', { status: 'INVOICED' });
    const rec = (state.orders || []).find(x => x.id === orderId);
    if (rec) rec.status = 'INVOICED';
    toast(_t('Auftrag als fakturiert markiert'), 'ok');
    if (state.view === 'orders') await renderOrders();
    else if (typeof openOrderDetail === 'function') openOrderDetail(orderId);
    loadStats();
  } catch {
    toast(_t('Status konnte nicht gesetzt werden'), 'err');
  }
}


// ── THERMAL PRINT ─────────────────────────────────────────────
function showPrinterError(msg) {
  const existing = document.getElementById('printer-err-banner');
  if (existing) existing.remove();
  const banner = document.createElement('div');
  banner.id = 'printer-err-banner';
  banner.style.cssText = 'position:fixed;bottom:70px;left:50%;transform:translateX(-50%);z-index:500;background:var(--bg2);border:1px solid var(--red);border-radius:var(--r);padding:12px 16px;max-width:520px;width:calc(100vw - 32px);box-shadow:var(--sh-2)';
  banner.innerHTML = `<div style="display:flex;align-items:flex-start;gap:10px">
    <span style="color:var(--red);font-size:16px;flex-shrink:0">🖶</span>
    <div style="flex:1;min-width:0">
      <div style="font-weight:600;color:var(--red);margin-bottom:4px;font-size:13px">${_t('Drucker nicht erreichbar')}</div>
      <div style="font-size:13px;color:var(--t2);font-family:var(--mono);white-space:pre-wrap;word-break:break-word">${esc(String(msg))}</div>
    </div>
    <button onclick="document.getElementById('printer-err-banner').remove()" style="background:none;border:none;color:var(--t3);cursor:pointer;font-size:16px;padding:0;flex-shrink:0;line-height:1">✕</button>
  </div>`;
  document.body.appendChild(banner);
  setTimeout(() => banner?.remove(), 12000);
}

async function printReceiptAll(deliveryId, mode) {
  const btn = event.target;
  const orig = btn.textContent;
  btn.textContent = '⏳';
  btn.disabled = true;
  try {
    await api('/api/print-receipt-delivery', 'POST', { delivery_id: deliveryId, mode });
    toast(_t('Gesamtbeleg gedruckt ✓'), 'ok');
  } catch (e) {
    showPrinterError(e);
  } finally {
    btn.textContent = orig;
    btn.disabled = false;
  }
}

// Quittung zum Auftrag: Positionen mit Preis und Rabatt, Summen wie auf der Rechnung
async function printOrderReceipt(orderId) {
  const btn = event.target;
  const orig = btn.textContent;
  btn.textContent = '⏳';
  btn.disabled = true;
  try {
    await api('/api/print-receipt-order', 'POST', { order_id: orderId });
    toast(_t('Bon gedruckt ✓'), 'ok');
  } catch (e) {
    showPrinterError(e);
  } finally {
    btn.textContent = orig;
    btn.disabled = false;
  }
}

async function printReceipt(deliveryItemId, mode) {
  const btn = event.target;
  const orig = btn.textContent;
  btn.textContent = '⏳';
  btn.disabled = true;
  try {
    await api('/api/print-receipt', 'POST', { delivery_item_id: deliveryItemId, mode });
    toast(_t('Beleg gedruckt ✓'), 'ok');
  } catch (e) {
    showPrinterError(e);
  } finally {
    btn.textContent = orig;
    btn.disabled = false;
  }
}

// ── DELIVERY DOC (Lieferschein eines Produktionsauftrags) ──────
const SETTINGS_GROUPS_PDF = [
  { label: _d('Profil'), keys: [
    ['print_settings_id',_d('Druckprofil')], ['printer_settings_id',_d('Drucker')], ['filament_settings_id',_d('Filamentprofil')]
  ]},
  { label: _d('Schichten & Wände'), keys: [
    ['layer_height',_d('Schichthöhe (mm)')], ['first_layer_height',_d('1. Schicht (mm)')],
    ['perimeters','Perimeter'], ['top_solid_layers',_d('Oben')], ['bottom_solid_layers',_d('Unten')],
    ['spiral_vase',_d('Vase-Modus')]
  ]},
  { label: _d('Füllung'), keys: [
    ['fill_density',_d('Füllung (%)')], ['fill_pattern',_d('Muster')],
    ['top_fill_pattern',_d('Oben')], ['bottom_fill_pattern',_d('Unten')]
  ]},
  { label: _d('Stützen'), keys: [
    ['support_material',_d('Aktiv')], ['support_material_auto',_d('Auto')],
    ['support_material_threshold',_d('Überhang (°)')], ['support_material_pattern',_d('Muster')],
    ['support_material_style',_d('Stil')], ['raft_layers','Raft']
  ]},
  { label: _d('Temperatur'), keys: [
    ['temperature',_d('Düsentemperatur (°C)')], ['first_layer_temperature',_d('Düse 1. Schicht')],
    ['bed_temperature',_d('Betttemperatur (°C)')], ['first_layer_bed_temperature',_d('Bett 1. Schicht')]
  ]},
  { label: _d('Geschwindigkeit (mm/s)'), keys: [
    ['perimeter_speed','Perimeter'], ['infill_speed',_d('Füllung')],
    ['travel_speed',_d('Travel')], ['first_layer_speed',_d('1. Schicht')], ['bridge_speed',_d('Brücken')]
  ]},
  { label: _d('Kühlung'), keys: [
    ['fan_always_on',_d('Immer an')], ['min_fan_speed',_d('Min (%)')], ['max_fan_speed',_d('Max (%)')],
    ['bridge_fan_speed',_d('Brücken (%)')], ['disable_fan_first_layers',_d('Aus (erste Lagen)')]
  ]},
  { label: 'Filament', keys: [
    ['filament_type',_d('Typ')], ['filament_diameter',_d('Ø (mm)')],
    ['filament_density',_d('Dichte (g/cm³)')], ['nozzle_diameter',_d('Düse (mm)')]
  ]},
  { label: _d('Diverses'), keys: [
    ['seam_position',_d('Naht')], ['brim_width','Brim (mm)'],
    ['skirts',_d('Skirt-Linien')], ['wipe_tower',_d('Wipe-Tower')],
    ['ironing',_d('Bügeln')], ['avoid_crossing_perimeters',_d('Kreuzungen vermeiden')],
    ['estimated_printing_time_normal_mode',_d('Druckzeit (geschätzt)')]
  ]}
];

function renderSettingsTablePdf(s) {
  if (!s) return '<p style="color:#9ca3af;font-size:13px">' + _d('Keine Druckeinstellungen hinterlegt.') + '</p>';
  return SETTINGS_GROUPS_PDF.map(g => {
    const rows = g.keys.map(([k, label]) => {
      const raw = s[k];
      if (!raw) return '';
      const v = raw.split(';')[0].trim();
      if (!v) return '';
      const disp = v === '0' ? _d('Nein') : v === '1' ? _d('Ja') : v;
      return `<tr><td style="padding:4px 8px;color:#6b7280;width:48%;border-bottom:1px solid #f3f4f6">${label}</td>
              <td style="padding:4px 8px;font-weight:600;border-bottom:1px solid #f3f4f6">${escHtml(disp)}</td></tr>`;
    }).filter(Boolean).join('');
    if (!rows) return '';
    return `<div style="margin-bottom:12px">
      <div style="font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#1d4ed8;margin-bottom:4px">${g.label}</div>
      <table style="width:100%;border-collapse:collapse;background:#f9fafb;border-radius:4px">${rows}</table>
    </div>`;
  }).filter(Boolean).join('');
}

async function generateDeliveryDoc(id) {
  const d = await api(`/api/deliveries/${id}/delivery-data`);
  const s = state.settings;
  const today = new Date().toLocaleDateString(_docLocale());

  const companyLines = [
    s.company_street,
    [s.company_postal_code, s.company_city].filter(Boolean).join(' ')
  ].filter(Boolean);

  const custAddrLines = [
    d.customer_street,
    d.customer_postal_code && d.customer_city ? d.customer_postal_code + ' ' + d.customer_city : (d.customer_city||'')
  ].filter(Boolean);

  const itemsHtml = (d.items||[]).map((item, idx) => {
    const hasSettings = !!item.print_settings;
    return `<div style="page-break-inside:avoid;margin-bottom:24px;border:1px solid #e5e7eb;border-radius:6px;overflow:hidden">
      <div style="background:#1e40af;color:#fff;padding:10px 14px;display:flex;align-items:center;gap:10px">
        <span style="background:rgba(255,255,255,.2);width:24px;height:24px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:13px;font-weight:700">${idx+1}</span>
        ${item.item_number?`<span style="font-family:monospace;font-size:13px;opacity:.8">${escHtml(item.item_number)}${item.effective_rev ? ' · rev' + escHtml(item.effective_rev.rev) : ''}</span>`:''}
        <span style="font-weight:600;font-size:13px;flex:1">${escHtml(item.description)}</span>
        <span style="background:rgba(255,255,255,.15);padding:3px 10px;border-radius:20px;font-size:13px">${item.quantity} ${_dunit(item.unit)}</span>
      </div>
      ${item.rm_name?`<div style="padding:6px 14px;background:#f0f9ff;font-size:13px;color:#0369a1;border-bottom:1px solid #bae6fd">${_d('🧵 Rohmaterial:')} <strong>${escHtml(item.rm_name)}</strong>${item.rm_type?' · '+escHtml(item.rm_type):''}${item.rm_color?' · '+escHtml(item.rm_color):''}${item.lot_number?' · '+_d('Lot')+' <strong>'+escHtml(item.lot_number)+'</strong>':''}</div>`:''}
      ${item.hint_customer?`<div style="padding:8px 14px;background:#fef2f2;font-size:13px;color:#7f1d1d;border-bottom:2px solid #dc2626;white-space:pre-wrap"><b>${_d('⚠ Hinweis:')}</b> ${escHtml(item.hint_customer)}</div>`:''}
      ${item.notes?`<div style="padding:8px 14px;background:#eff6ff;font-size:13px;color:#374151;border-bottom:1px solid #dbeafe">${_d('Notiz:')} ${escHtml(item.notes)}</div>`:''}
      <div style="padding:12px 14px">
        ${hasSettings ? renderSettingsTablePdf(item.print_settings) : '<p style="color:#9ca3af;font-size:13px;margin:0">' + _d('Keine 3MF-Druckeinstellungen hinterlegt.') + '</p>'}
      </div>
    </div>`;
  }).join('');

  const html = `<!DOCTYPE html>
<html lang="${_docLang()}">
<head><meta charset="UTF-8"><title>${_d('Lieferschein')} ${escHtml(d.number)}</title>
<style>
  body{font-family:'Helvetica Neue',Arial,sans-serif;font-size:13px;color:#1f2937;margin:0;padding:32px}
  .header{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:32px;padding-bottom:16px;border-bottom:2px solid #1d4ed8}
  .company-name{font-size:20px;font-weight:700;color:#1d4ed8}
  .doc-label{font-size:26px;font-weight:700;color:#111827;margin-bottom:4px}
  .meta{color:#6b7280;font-size:13px;line-height:1.7}
  .addr-block{display:flex;gap:48px;margin:20px 0 24px}
  .addr-label{font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#9ca3af;margin-bottom:3px}
  .badge{display:inline-block;padding:2px 8px;border-radius:20px;font-size:13px;font-weight:600}
  .sign-row{display:flex;gap:40px;margin-top:32px;padding-top:16px;border-top:1px solid #e5e7eb}
  .sign-box{flex:1;border-bottom:1px solid #9ca3af;padding-bottom:2px;font-size:13px;color:#6b7280;height:40px;display:flex;align-items:flex-end}
  @media print{body{padding:16px}.header{margin-bottom:20px}}
</style>
</head>
<body>
<div class="header">
  <div>
    ${_docLogo(s, `<div class="company-name">${escHtml(s.company_name||'')}</div>`)}
    <div style="font-size:13px;color:#6b7280;margin-top:2px;line-height:1.6">
      ${companyLines.map(l=>escHtml(l)).join('<br>')}
      ${s.company_phone?' · '+escHtml(s.company_phone):''}
      ${s.company_email?' · '+escHtml(s.company_email):''}
    </div>
  </div>
  <div style="text-align:right">
    <div class="doc-label">${_d('Lieferschein')}</div>
    <div style="font-family:monospace;font-size:13px;color:#1d4ed8;margin-bottom:4px">${escHtml(d.number)}</div>
    <div class="meta">
      ${_d('Erstellt:')} ${today}<br>
      ${d.delivery_date?_d('Lieferdatum:') + ' ' +fmtDocD(d.delivery_date)+'<br>':''}
      ${d.manufacture_date?_d('Herstellungsdatum:') + ' ' +fmtDocD(d.manufacture_date)+'<br>':''}
      ${d.order_number?_d('Auftrag:') + ' ' +escHtml(d.order_number):''}
    </div>
    <span class="badge" style="background:#dbeafe;color:#1d4ed8;margin-top:4px">${_dSt('delivery', d.status)}</span>
  </div>
</div>

<div class="addr-block">
  ${d.customer_name?`<div>
    <div class="addr-label">${_d('Empfänger')}</div>
    <div style="font-weight:600;font-size:13px">${escHtml(d.customer_name)}</div>
    ${d.customer_number?'<div style="font-size:13px;color:#6b7280">'+escHtml(d.customer_number)+'</div>':''}
    <div style="margin-top:3px;line-height:1.7;color:#374151">${custAddrLines.map(l=>escHtml(l)).join('<br>')}</div>
    ${d.customer_email?'<div style="margin-top:3px;color:#6b7280">'+escHtml(d.customer_email)+'</div>':''}
  </div>`:`<div><div class="addr-label">${_d('Empfänger')}</div><div style="color:#9ca3af">—</div></div>`}
  <div>
    <div class="addr-label">${_d('Auftrag / Betreff')}</div>
    <div style="font-weight:600">${escHtml(d.title)}</div>
    ${d.notes?`<div style="margin-top:4px;font-size:13px;color:#6b7280">${escHtml(d.notes)}</div>`:''}
  </div>
</div>

<div style="font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#6b7280;margin-bottom:12px">${_d('{n} Position(en)', { n: (d.items||[]).length })}</div>

${itemsHtml || '<p style="color:#9ca3af">' + _d('Keine Positionen') + '</p>'}

<div class="sign-row">
  <div style="flex:1"><div style="font-size:13px;color:#6b7280;margin-bottom:6px">${_d('Übergabe durch')}</div><div class="sign-box"></div></div>
  <div style="flex:1"><div style="font-size:13px;color:#6b7280;margin-bottom:6px">${_d('Empfang bestätigt')}</div><div class="sign-box"></div></div>
  <div style="flex:1"><div style="font-size:13px;color:#6b7280;margin-bottom:6px">${_d('Datum')}</div><div class="sign-box"></div></div>
</div>

<div style="margin-top:20px;padding-top:12px;border-top:1px solid #e5e7eb;font-size:13px;color:#d1d5db;text-align:right">${today}</div>
<script>window.onload = () => window.print();<\/script>
</body></html>`;

  const w = window.open('', '_blank', 'width=950,height=750');
  w.document.write(html);
  w.document.close();
}


// ── TEILE-ETIKETTEN ───────────────────────────────────────────
// Ein Etikett pro Position für Beutel oder Kiste: Kurzcode wie auf dem Teil,
// volle Nummer mit Revision, Menge, Material und Produktionsauftrag. Der
// QR-Code enthält Nummer und Revision — in die Suche gescannt öffnet er
// genau diesen Stand. Format 70 × 37 mm, 3 × 8 Stück auf A4.
const LABELS_PER_SHEET = 24;
function partLabelHtml(d, it) {
  const rev = it.effective_rev?.rev;
  const code = it.short_code ? it.short_code + (rev ? '-' + rev : '') : '';
  const qr = it.item_number ? qrSvg(it.item_number + (rev ? ' rev' + rev : ''), 90, { quiet: 1 }) : '';
  const material = [it.rm_name, it.rm_color, it.lot_number ? _d('Lot') + ' ' + it.lot_number : ''].filter(Boolean).join(' · ');
  const date = d.manufacture_date || d.delivery_date;
  return `<div class="label">
    <div class="txt">
      ${code ? `<div class="code">${escHtml(code)}</div>` : ''}
      <div class="name">${escHtml(it.item_name || it.description || '')}</div>
      ${it.item_number ? `<div class="num">${escHtml(it.item_number)}${rev ? ' · rev' + escHtml(rev) : ''}</div>` : ''}
      <div class="meta">${escHtml(String(it.quantity ?? ''))} ${escHtml(_dunit(it.unit))}${material ? ' · ' + escHtml(material) : ''}</div>
      <div class="meta">${escHtml(d.number)}${date ? ' · ' + fmtDocD(date) : ''}</div>
    </div>
    ${qr ? `<div class="qr">${qr}</div>` : ''}
  </div>`;
}

async function printPartLabels(deliveryId) {
  const d = await api(`/api/deliveries/${deliveryId}/delivery-data`);
  const labels = (d.items || []).map(it => partLabelHtml(d, it));
  if (!labels.length) return toast(_d('Keine Positionen'), 'err');
  // "</" im Skriptblock entschärfen, damit der Browser ihn nicht vorzeitig schliesst
  const data = JSON.stringify(labels).replace(/<\//g, '<\\/');
  const html = `<!DOCTYPE html>
<html lang="${_docLang()}">
<head><meta charset="UTF-8"><title>${_d('Etiketten')} ${escHtml(d.number)}</title>
<style>
  @page { size: A4; margin: 0 }
  body { margin: 0; font-family: 'Helvetica Neue', Arial, sans-serif; color: #111 }
  .sheet { width: 210mm; height: 297mm; display: grid; grid-template-columns: repeat(3, 70mm);
    grid-template-rows: repeat(8, 37mm); align-content: start; padding-top: .5mm; box-sizing: border-box;
    overflow: hidden; break-after: page }
  .sheet:last-child { break-after: auto }
  .label { box-sizing: border-box; padding: 3mm 3.5mm; display: flex; gap: 2mm; align-items: center; overflow: hidden }
  .txt { flex: 1; min-width: 0 }
  .code { font-family: Consolas, 'DejaVu Sans Mono', monospace; font-size: 18pt; font-weight: 700; letter-spacing: .5pt; line-height: 1 }
  .name { font-size: 9pt; font-weight: 600; margin-top: 1.5mm }
  .num, .meta { font-size: 7pt; margin-top: .6mm }
  .num { font-family: Consolas, 'DejaVu Sans Mono', monospace }
  .meta { color: #444 }
  .name, .num, .meta { white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
  .qr svg { width: 21mm; height: 21mm; display: block }
  .bar { display: flex; gap: 14px; align-items: center; flex-wrap: wrap; padding: 10px 14px; margin-bottom: 10mm;
    background: #fff; border-radius: 6px; font-size: 13px; box-shadow: 0 1px 4px rgba(0,0,0,.12) }
  .bar input { width: 56px; padding: 3px 6px }
  .bar button { padding: 5px 14px; font-size: 13px; cursor: pointer }
  @media screen {
    body { background: #e5e7eb; padding: 10mm }
    .sheet { background: #fff; box-shadow: 0 2px 10px rgba(0,0,0,.15); margin-bottom: 10mm }
    .label { outline: 1px dashed #cbd5e1; outline-offset: -1px }
  }
  @media print { .bar { display: none } }
</style>
</head>
<body>
<div class="bar">
  <strong>${_d(labels.length === 1 ? '1 Etikett' : '{n} Etiketten', { n: labels.length })} · ${escHtml(d.number)}</strong>
  <label>${_d('Erstes freies Etikett auf dem Bogen:')}
    <input type="number" min="1" max="${LABELS_PER_SHEET}" value="1" oninput="render(this.value)"></label>
  <span style="color:#555">${_d('A4-Bogen 70 × 37 mm (3 × 8) — im Druckdialog Ränder «Keine», Skalierung 100 %')}</span>
  <button onclick="window.print()">${_d('Drucken')}</button>
</div>
<div id="pages"></div>
<script>
  const LABELS = ${data};
  function render(start) {
    const skip = Math.min(Math.max(parseInt(start) || 1, 1), ${LABELS_PER_SHEET}) - 1;
    const cells = Array(skip).fill('<div class="label"></div>').concat(LABELS);
    let html = '';
    for (let i = 0; i < cells.length; i += ${LABELS_PER_SHEET}) html += '<div class="sheet">' + cells.slice(i, i + ${LABELS_PER_SHEET}).join('') + '</div>';
    document.getElementById('pages').innerHTML = html;
  }
  render(1);
<\/script>
</body></html>`;
  const w = window.open('', '_blank', 'width=950,height=900');
  if (!w) return toast(_t('Popup blockiert — bitte Popups für PLM erlauben'), 'err');
  w.document.write(html);
  w.document.close();
}

// ── BOM PRINT ─────────────────────────────────────────────────
async function printBom(itemId, revId) {
  const item = await api('/api/items/' + itemId);
  const rev  = item.revisions?.find(r => r.id === revId) || item.revisions?.[0];
  if (!rev) return toast(_t('Revision nicht gefunden'), 'err');
  const s = state.settings || {};

  const plmRows = (rev.bom||[]).slice().sort((a,b) => (a.position||999)-(b.position||999));
  const stdRows = rev.bom_std||[];
  const allRows = [...plmRows.map(b=>({...b,_std:false})), ...stdRows.map(b=>({...b,_std:true}))];

  const escH = t => String(t||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

  const totalWeight = allRows.reduce((s,b) => {
    const w = b._std ? null : (b.weight_g ?? null);
    return w != null ? s + w * b.quantity : s;
  }, 0);

  const rows = allRows.map((b, idx) => `
    <tr>
      <td style="text-align:center;color:#6b7280">${idx+1}</td>
      <td style="font-family:monospace;font-size:12px;color:#1d4ed8">${b._std ? escH(b.designation) : escH(b.item_number)}</td>
      <td>${b._std
        ? `${escH(b.sp_name||b.designation)}${b.material?' <span style="color:#6b7280">'+escH(b.material)+'</span>':''}`
        : escH(b.name)}</td>
      <td style="text-align:center">${b._std
        ? '<span style="background:#dbeafe;color:#1d4ed8;padding:1px 6px;border-radius:10px;font-size:11px">N</span>'
        : escH(b.item_type?.toUpperCase())}</td>
      <td style="text-align:right;font-family:monospace"><strong>${b.quantity}</strong> ${escH(_dunit(b.unit))}</td>
      ${b._std ? '<td style="color:#9ca3af;font-size:12px">—</td>' : `<td style="font-family:monospace;font-size:12px;color:#6b7280">${b.child_active_rev?'rev'+b.child_active_rev.rev:'—'}</td>`}
    </tr>`).join('');

  const html = `<!DOCTYPE html><html lang="${_docLang()}"><head><meta charset="utf-8">
  <title>BOM ${escH(item.item_number)}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: Arial, sans-serif; font-size: 13px; color: #111; padding: 20mm 15mm; }
    h1 { font-size: 18px; font-weight: 700; margin-bottom: 2px; }
    .sub { font-size: 13px; color: #6b7280; margin-bottom: 16px; }
    .meta { display: flex; justify-content: space-between; margin-bottom: 20px; align-items: flex-start; }
    .company { font-size: 12px; color: #6b7280; }
    table { width: 100%; border-collapse: collapse; }
    th { background: #1e40af; color: #fff; text-align: left; padding: 7px 10px; font-size: 12px; }
    td { padding: 6px 10px; border-bottom: 1px solid #e5e7eb; vertical-align: middle; }
    tr:last-child td { border-bottom: none; }
    tr:nth-child(even) td { background: #f9fafb; }
    .footer { margin-top: 20px; display: flex; justify-content: space-between; font-size: 12px; color: #6b7280; border-top: 1px solid #e5e7eb; padding-top: 10px; }
    @media print { body { padding: 10mm 8mm; } }
  </style>
  </head><body>
  <div class="meta">
    <div>
      <h1>${escH(item.item_number)} — ${escH(item.name)}</h1>
      <div class="sub">${_d('Stückliste rev{rev}', { rev: rev.rev })} · Status: ${rev.status}${item.classification?' · '+escH(item.classification):''}</div>
      ${_docLogo(s, s.company_name ? `<div class="company">${escH(s.company_name)}</div>` : '')}
    </div>
    <div style="text-align:right;font-size:12px;color:#6b7280">
      ${new Date().toLocaleDateString(_docLocale())}<br>
      ${_d('{n} Position(en)', { n: allRows.length })}${totalWeight>0?' · ' + _d('Gewicht:') + ' ~'+totalWeight.toFixed(1)+' g':''}
    </div>
  </div>
  <table>
    <thead><tr>
      <th style="width:36px;text-align:center">${_d('@pos:Pos.')}</th>
      <th style="width:130px">${_d('Nummer')}</th>
      <th>${_d('Bezeichnung')}</th>
      <th style="width:50px;text-align:center">${_d('Typ')}</th>
      <th style="width:80px;text-align:right">${_d('Menge')}</th>
      <th style="width:60px">${_d('Rev.')}</th>
    </tr></thead>
    <tbody>${rows || '<tr><td colspan="6" style="text-align:center;color:#9ca3af;padding:20px">' + _d('Keine Positionen') + '</td></tr>'}</tbody>
  </table>
  <div class="footer">
    <span>${escH(item.item_number)} · BOM rev${rev.rev}</span>
    <span>${_d('Gedruckt:')} ${new Date().toLocaleDateString(_docLocale())}</span>
  </div>
  <script>window.onload=()=>{window.print();}<\/script>
  </body></html>`;

  const w = window.open('', '_blank', 'width=900,height=700');
  w.document.write(html);
  w.document.close();
}

// ── CLONE ORDER ───────────────────────────────────────────────
async function cloneOrder(id) {
  const o = await api(`/api/orders/${id}/clone`, 'POST');
  await renderOrders();
  await openOrderDetail(o.id);
  openOrderModal(o.id);
}
