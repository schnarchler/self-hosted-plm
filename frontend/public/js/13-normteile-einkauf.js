// 13-normteile-einkauf.js — Normteile, Bestell-PDF, Einkauf/Bestellwesen
// Teil der aufgeteilten app.js; klassische Scripts mit gemeinsamem globalem Scope,
// Ladereihenfolge siehe index.html.
// Norm als Code: DIN, ISO … sind Eigennamen, nur „Sonstiges“ steht als other
const _stdName = s => s === 'other' ? _t('Sonstiges') : (s || '');
// ── NORMTEILE ─────────────────────────────────────────────────
async function renderNormteile() {
  setLeftHeader(_t('Normteile'), `
    <button class="btn btn-ghost btn-sm" onclick="checkoutNormteile()" title="${_t('Alle Normteil-Dateien in Checkout-Ordner kopieren')}">${_t('⬇ Auschecken')}</button>
    <button class="btn btn-ghost btn-sm" onclick="exportNormteile()" title="${_t('Alle Normteile als normteile.json exportieren')}">${_t('↓ Export')}</button>
    <label class="btn btn-ghost btn-sm" title="${_t('normteile.json importieren')}" style="cursor:pointer">${_t('↑ Import')}<input type="file" accept=".json" style="display:none" onchange="importNormteileFile(this)"></label>
    <button class="btn btn-primary btn-sm" onclick="openNormteilModal()">${_t('+ Normteil')}</button>`);
  closeDetail();
  setLeftBody(`<div class="empty"><div class="empty-icon" style="font-size:20px;opacity:.4">⏳</div><div class="empty-text" style="font-size:13px">${_t('Lade…')}</div></div>`);
  const parts = await api('/api/standard-parts');
  state._ntParts = parts;   // Hersteller als Vorschläge im Formular
  const badge = document.getElementById('badge-normteile');
  if (badge) badge.textContent = parts.length || '—';
  if (!parts.length) {
    setLeftBody(`<div class="empty"><div class="empty-icon">⚙</div><div class="empty-text">${_t('Noch keine Normteile erfasst')}</div><div style="margin-top:10px"><button class="btn btn-primary" onclick="openNormteilModal()">${_t('Erstes Normteil anlegen')}</button></div></div>`);
    return;
  }
  // Group by standard + std_number
  const groups = {};
  for (const p of parts) {
    const key = [_stdName(p.standard), p.std_number].filter(Boolean).join(' ') || _t('Sonstige');
    if (!groups[key]) groups[key] = [];
    groups[key].push(p);
  }
  const html = Object.entries(groups).map(([grp, items]) => `
    <div class="sep-label" style="margin-top:12px">${esc(grp)}</div>
    ${items.map(p => `
      <div onclick="openNormteilDetail(${p.id})" style="display:flex;align-items:center;gap:8px;padding:6px 10px;border-radius:var(--r-sm);cursor:pointer;transition:background .12s" onmouseover="this.style.background='var(--bg2)'" onmouseout="this.style.background=''">
        <span style="display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:3px;font-size:10px;font-weight:700;background:rgba(157,180,255,.15);color:var(--blue);flex-shrink:0">N</span>
        <span style="flex:1;font-size:13px">${esc(p.designation)}</span>
        ${p.manufacturer ? `<span style="font-size:11px;color:var(--t4)">${esc(p.manufacturer)}</span>` : ''}
        ${p.material ? `<span style="font-size:11px;color:var(--t4);font-family:var(--mono)">${esc(p.material)}</span>` : ''}
        ${p.unit_price ? `<span style="font-size:11px;color:var(--t3);font-family:var(--mono)">${fmtChf(p.unit_price)}</span>` : ''}
      </div>`).join('')}`).join('');
  setLeftBody(html);
}

async function openNormteilDetail(id) {
  const [parts, files, poLines] = await Promise.all([
    api('/api/standard-parts'),
    api(`/api/standard-parts/${id}/files`),
    api(`/api/purchase-order-lines?std_part_id=${id}`).catch(() => []),
  ]);
  state._ntParts = parts;
  const p = parts.find(x => x.id === id);
  if (!p) return;

  const fmtSize = b => b < 1024 ? b+'B' : b < 1048576 ? (b/1024).toFixed(0)+'KB' : (b/1048576).toFixed(1)+'MB';
  const dsIcon = t => ({CAD:'📐',GCODE:'⚙',PDF:'📕',IMG:'🖼',DOC:'📄'}[t]||'📎');

  document.getElementById('dp-title').innerHTML =
    `<span style="font-size:11px;color:var(--t4);font-family:var(--mono);display:block">${esc([_stdName(p.standard),p.std_number].filter(Boolean).join(' '))}</span>${esc(p.designation)}`;
  // 3D-Vorschau wie im Datenblatt: STL zuerst, sonst die STEP (vernetzt der Server)
  const models = [...files.filter(f => _extOf(f) === 'stl'), ...files.filter(_isStep)];
  const preview = _stlPreview('nt' + id, models, '0', f => `${API}/api/standard-part-files/${f.id}/mesh`);
  document.getElementById('dp-tabs').innerHTML =
    `<button class="tab active" onclick="switchTab(this,'nt-info');_initVisibleStl()">${_t('Details')}</button>
     <button class="tab" onclick="switchTab(this,'nt-files')">${_t('Dateien')} <span style="font-size:11px">${files.length||''}</span></button>
     <button class="tab" onclick="switchTab(this,'nt-pos')">${_t('Bestellungen')}</button>`;
  document.getElementById('dp-body').innerHTML = `
    <div id="nt-pos" style="display:none">${_poLinesHtml(poLines, _t('Dieses Normteil wurde noch nicht bestellt.'))}</div>
    <div id="nt-info">
      <div style="display:flex;gap:6px;margin-bottom:14px">
        <button class="btn btn-ghost btn-sm" onclick="openNormteilModal(${id})">${_t('✎ Bearbeiten')}</button>
        <button class="btn btn-ghost btn-sm" onclick="cloneNormteil(${id})">${_t('⧉ Duplizieren')}</button>
        <button class="btn btn-ghost btn-sm" onclick="reorderArticles([{kind:'std',id:${id}}])" title="${_t('Bestellung im Entwurf anlegen — Lieferant und Preis der letzten Bestellung')}">${_t('🛒 Nachbestellen')}</button>
        ${isAdmin() ? `<button class="btn btn-red btn-sm" onclick="delNormteil(${id})" title="${_t('Normteil löschen (nur Admins)')}">🗑</button>` : ''}
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px">
        ${p.size     ? `<div style="background:var(--bg2);border:1px solid var(--line);border-radius:var(--r-sm);padding:5px 10px;font-size:13px"><div style="color:var(--t4);font-size:11px">${_t('Grösse')}</div><span style="font-family:var(--mono)">${esc(p.size)}</span></div>` : ''}
        ${p.material ? `<div style="background:var(--bg2);border:1px solid var(--line);border-radius:var(--r-sm);padding:5px 10px;font-size:13px"><div style="color:var(--t4);font-size:11px">${_t('Material')}</div>${esc(p.material)}</div>` : ''}
        ${p.manufacturer ? `<div style="background:var(--bg2);border:1px solid var(--line);border-radius:var(--r-sm);padding:5px 10px;font-size:13px"><div style="color:var(--t4);font-size:11px">${_t('Hersteller')}</div>${esc(p.manufacturer)}</div>` : ''}
        ${p.unit_price!=null ? `<div style="background:var(--bg2);border:1px solid var(--line);border-radius:var(--r-sm);padding:5px 10px;font-size:13px"><div style="color:var(--t4);font-size:11px">${_t('Stückpreis')}</div><span style="font-family:var(--mono)">${fmtChf(p.unit_price)}</span></div>` : ''}
        ${p.weight_g!=null ? `<div style="background:var(--bg2);border:1px solid var(--line);border-radius:var(--r-sm);padding:5px 10px;font-size:13px"><div style="color:var(--t4);font-size:11px">${_t('Gewicht')}</div><span style="font-family:var(--mono)">${fmtN(p.weight_g, 2)} g</span></div>` : ''}
      </div>
      ${p.name  ? `<div style="font-size:13px;color:var(--t3);margin-bottom:6px">${esc(p.name)}</div>` : ''}
      ${p.notes ? `<div style="font-size:13px;color:var(--t3)">${esc(p.notes)}</div>` : ''}
      ${preview ? `<div style="margin-top:14px">${preview}</div>` : ''}
    </div>
    <div id="nt-files" style="display:none">
      <div style="margin-bottom:12px">
        <label class="btn btn-ghost btn-sm" style="cursor:pointer">
          ${_t('📎 Datei hochladen')}
          <input type="file" style="display:none" multiple onchange="uploadNtFiles(${id}, this)">
        </label>
      </div>
      ${files.length ? `<div style="display:flex;flex-direction:column;gap:4px">
        ${files.map(f => `
          <div style="display:flex;align-items:center;gap:8px;padding:7px 10px;background:var(--bg2);border:1px solid var(--line);border-radius:var(--r-sm)">
            <span style="font-size:15px">${dsIcon(f.ds_type)}</span>
            <span style="flex:1;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(f.original_name)}</span>
            <span style="font-size:11px;color:var(--t4);font-family:var(--mono)">${fmtSize(f.file_size||0)}</span>
            <a class="btn btn-ghost btn-sm btn-icon" href="/api/standard-part-files/${f.id}/download" title="${_t('Herunterladen')}">⬇</a>
            <button class="btn btn-red btn-sm btn-icon" onclick="delNtFile(${f.id},${id})">✕</button>
          </div>`).join('')}
      </div>` : `<div style="color:var(--t3);font-size:13px">${_t('Noch keine Dateien')}</div>`}
    </div>`;
  showDetail();
  setTimeout(_initVisibleStl, 0);   // wie im Datenblatt: erst wenn das Panel Breite hat
}

async function uploadNtFiles(stdPartId, input) {
  const files = await prepareImageUploads(input.files);
  input.value = '';
  if (!files?.length) return;
  try {
    for (const file of files) {
      const fd = new FormData(); fd.append('file', file);
      await apiForm(`/api/standard-parts/${stdPartId}/files`, fd);
    }
  } catch { return; }   // apiForm meldet den Fehler
  toast(_t(files.length === 1 ? '1 Datei hochgeladen' : '{n} Dateien hochgeladen', { n: files.length }), 'ok');
  openNormteilDetail(stdPartId);
}

async function delNtFile(fileId, stdPartId) {
  await api(`/api/standard-part-files/${fileId}`, 'DELETE');
  toast(_t('Datei gelöscht'), 'ok');
  openNormteilDetail(stdPartId);
}

function openNormteilModal(id) {
  _showDynModal(`<div class="modal" style="max-width:560px">
    <div class="modal-head"><div class="modal-title">${id ? _t('Normteil bearbeiten') : _t('Neues Normteil')}</div><button class="btn btn-icon btn-ghost" onclick="_hideDynModal()">✕</button></div>
    <div class="modal-body" id="nt-modal-body"><div style="color:var(--t3);font-size:13px">${_t('Lädt…')}</div></div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Abbrechen')}</button>
      <button class="btn btn-primary" onclick="saveNormteil(${id||''})">${_t('Speichern')}</button>
    </div>
  </div>`);
  _loadNormteilForm(id);
}

async function _loadNormteilForm(id) {
  let p = {};
  if (id) { const all = await api('/api/standard-parts'); p = all.find(x => x.id === id) || {}; }
  const stdOpts = ['DIN','ISO','EN','ASME','ÖNORM','SN','other'].map(s =>
    `<option value="${s}"${(p.standard||'')=== s?' selected':''}>${esc(_stdName(s))}</option>`).join('');
  document.getElementById('nt-modal-body').innerHTML = `
    <div style="font-size:13px;color:var(--t3);margin-bottom:12px">
      ${_t('Felder ausfüllen → Bezeichnung wird automatisch generiert (oder manuell überschreiben).')}
    </div>
    <div class="form-row cols3">
      <div class="fg"><label class="fl">${_t('Norm')}</label>
        <select class="fs" id="nt-std" onchange="_ntAutoDesig()">${stdOpts}</select>
      </div>
      <div class="fg"><label class="fl">${_t('Norm-Nr.')}</label>
        <input class="fi" id="nt-num" value="${esc(p.std_number||'')}" placeholder="z.B. 912" oninput="_ntAutoDesig()">
      </div>
      <div class="fg"><label class="fl">${_t('Grösse / Mass')}</label>
        <input class="fi" id="nt-size" value="${esc(p.size||'')}" placeholder="z.B. M4x12" oninput="_ntAutoDesig()">
      </div>
    </div>
    <div class="form-row cols2">
      <div class="fg"><label class="fl">${_t('Kurzbezeichnung')}</label>
        <input class="fi" id="nt-name" value="${esc(p.name||'')}" placeholder="${_t('z.B. Zylinderschraube')}" oninput="_ntAutoDesig()">
      </div>
      <div class="fg"><label class="fl">${_t('Material / Güte')}</label>
        <input class="fi" id="nt-mat" value="${esc(p.material||'')}" placeholder="z.B. A2-70, 8.8" oninput="_ntAutoDesig()">
      </div>
    </div>
    <div class="form-row">
      <div class="fg"><label class="fl">${_t('Bezeichnung (auto-generiert, editierbar)')}</label>
        <input class="fi" id="nt-desig" value="${esc(p.designation||'')}" placeholder="${_t('z.B. DIN 912 Zylinderschraube M4x12 A2-70')}">
      </div>
    </div>
    <div class="form-row cols3">
      <div class="fg"><label class="fl">${_t('Hersteller')}</label>
        <input class="fi" id="nt-maker" value="${esc(p.manufacturer||'')}" placeholder="${_t('z.B. Bossard, Würth')}" list="nt-maker-list">
        <datalist id="nt-maker-list">${[...new Set((state._ntParts || []).map(x => x.manufacturer).filter(Boolean))].sort().map(m => `<option value="${esc(m)}">`).join('')}</datalist>
      </div>
      <div class="fg"><label class="fl">${_t('Stückpreis (CHF)')}</label>
        <input class="fi" type="number" id="nt-price" value="${p.unit_price??''}" placeholder="0.00" min="0" step="any">
      </div>
      <div class="fg"><label class="fl">${_t('Gewicht pro Stück (g)')}</label>
        <input class="fi" type="number" id="nt-weight" value="${p.weight_g??''}" placeholder="—" min="0" step="0.01"
          title="${_t('Zählt in das Gewicht jeder Baugruppe, die dieses Normteil verwendet')}">
      </div>
    </div>
    <div class="form-row">
      <div class="fg"><label class="fl">${_t('Notizen')}</label>
        <input class="fi" id="nt-notes" value="${esc(p.notes||'')}">
      </div>
    </div>`;
  if (!id) _ntAutoDesig();
}

function _ntAutoDesig() {
  const std  = (document.getElementById('nt-std')?.value || '').replace(/^other$/, '');
  const num  = document.getElementById('nt-num')?.value  || '';
  const name = document.getElementById('nt-name')?.value || '';
  const size = document.getElementById('nt-size')?.value || '';
  const mat  = document.getElementById('nt-mat')?.value  || '';
  const parts = [std, num, name, size, mat].filter(Boolean);
  const desig = document.getElementById('nt-desig');
  if (desig) desig.value = parts.join(' ');
}

async function saveNormteil(id) {
  const designation = document.getElementById('nt-desig')?.value.trim();
  if (!designation) { toast(_t('Bezeichnung erforderlich'), 'err'); return; }
  const body = {
    designation,
    standard:   document.getElementById('nt-std')?.value.trim(),
    std_number: document.getElementById('nt-num')?.value.trim(),
    name:       document.getElementById('nt-name')?.value.trim(),
    size:       document.getElementById('nt-size')?.value.trim(),
    material:   document.getElementById('nt-mat')?.value.trim(),
    manufacturer: document.getElementById('nt-maker')?.value.trim(),
    unit_price: parseFloat(document.getElementById('nt-price')?.value) || null,
    weight_g:   parseFloat(document.getElementById('nt-weight')?.value) || null,
    notes:      document.getElementById('nt-notes')?.value.trim(),
  };
  if (id) await api(`/api/standard-parts/${id}`, 'PUT', body);
  else await api('/api/standard-parts', 'POST', body);
  _hideDynModal();
  toast(_t('Gespeichert'), 'ok');
  await renderNormteile();
}

function exportNormteile() {
  window.open(API + '/api/standard-parts/export', '_blank');
}

async function importNormteileFile(input) {
  const file = input.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    const parts = data.parts || (Array.isArray(data) ? data : null);
    if (!parts) { toast('Ungültiges Format — erwartet { parts: [...] }', 'err'); return; }
    const r = await api('/api/standard-parts/import', 'POST', { parts });
    toast(_t('{n} importiert, {skipped} bereits vorhanden', { n: r.added, skipped: r.skipped }), 'ok');
    await renderNormteile();
  } catch (e) {
    toast(_t('Import fehlgeschlagen:') + ' ' + (e.message||''), 'err');
  }
  input.value = '';
}

async function checkoutNormteile() {
  const r = await api('/api/checkout/normteile', 'POST', {});
  if (!r.copied.length && !r.message) {
    toast(_t('Keine Dateien bei Normteilen hinterlegt'), 'err'); return;
  }
  // Group by designation for display
  const byDesig = {};
  for (const f of r.copied) {
    if (!byDesig[f.designation]) byDesig[f.designation] = [];
    byDesig[f.designation].push(f.name);
  }
  _showDynModal(`<div class="modal" style="max-width:560px">
    <div class="modal-head">
      <div class="modal-title">${_t('✓ Normteile ausgecheckt')}</div>
      <button class="btn btn-icon btn-ghost" onclick="_hideDynModal()">✕</button>
    </div>
    <div class="modal-body">
      <div style="font-size:13px;color:var(--t3);margin-bottom:12px">
        ${_t(r.copied.length === 1 ? '1 Datei nach {dir} kopiert.' : '{n} Dateien nach {dir} kopiert.', { n: r.copied.length, dir: `<span style="font-family:var(--mono);color:var(--t2)">${esc(r.dir)}/</span>` })}
        ${_t('Der Ordner heisst immer {name} — Solid Edge findet die Dateien über den konfigurierten Suchpfad.', { name: '<span style="font-family:var(--mono);color:var(--blue)">normteile</span>' })}
      </div>
      <div style="display:flex;flex-direction:column;gap:4px;max-height:320px;overflow-y:auto">
        ${Object.entries(byDesig).map(([desig, names]) => `
          <div style="padding:7px 10px;background:var(--bg2);border:1px solid var(--line);border-radius:var(--r-sm)">
            <div style="font-size:13px;font-weight:500;margin-bottom:3px">${esc(desig)}</div>
            <div style="font-family:var(--mono);font-size:11px;color:var(--t4)">${names.map(n=>esc(n)).join(' · ')}</div>
          </div>`).join('')}
        ${r.errors.length ? `<div style="font-size:13px;color:var(--red);padding:7px 10px;background:var(--red-soft);border:1px solid var(--red-line);border-radius:var(--r-sm)">
          ⚠ ${_t('Fehler bei:')} ${r.errors.map(e=>esc(e)).join(', ')}</div>` : ''}
      </div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-primary" onclick="_hideDynModal()">${_t('OK')}</button>
    </div>
  </div>`);
}

async function cloneNormteil(id) {
  const p = await api(`/api/standard-parts/${id}/clone`, 'POST');
  await renderNormteile();
  openNormteilDetail(p.id);
  openNormteilModal(p.id);
}

async function delNormteil(id) {
  if (!confirm(_t('Normteil löschen? Es wird auch aus allen BOMs entfernt.'))) return;
  await api(`/api/standard-parts/${id}`, 'DELETE');
  closeDetail();
  renderNormteile();
}

async function delRawMat(id) {
  if (!confirm(_t('Material und alle Buchungen löschen?'))) return;
  await api(`/api/raw-materials/${id}`, 'DELETE');
  state._psConfigLoaded = false;   // Druckparameter-Dialog lädt Rohmaterial und Lots neu
  closeDetail();
  renderRawMaterials();
}

// ── BESTELLUNGS-PDF ───────────────────────────────────────────
async function generatePoDoc(id) {
  const po = await api('/api/purchase-orders/' + id);
  const s = state.settings || {};
  const today = new Date().toLocaleDateString(_docLocale());
  const total = (po.items||[]).reduce((sum, i) => sum + (i.unit_price != null ? i.quantity * i.unit_price : 0), 0);

  const companyLines = [s.company_street, [s.company_postal_code, s.company_city].filter(Boolean).join(' ')].filter(Boolean);

  const supAddrLines = po.supplier_address ? po.supplier_address.split(/\r?\n/).filter(Boolean) : [];

  const itemRows = (po.items||[]).map((i, idx) => `
    <tr style="${idx % 2 === 0 ? 'background:#fafafa' : ''}">
      <td style="padding:6px 10px;border-bottom:1px solid #e5e7eb;font-size:13px">${escHtml(i.description)}${i.notes?`<div style="font-size:11px;color:#9ca3af;margin-top:1px">${escHtml(i.notes)}</div>`:''}</td>
      <td style="padding:6px 10px;border-bottom:1px solid #e5e7eb;font-size:13px;font-family:monospace;text-align:right;white-space:nowrap">${fmtN(i.quantity, 2)} ${escHtml(_dunit(i.unit))}</td>
      <td style="padding:6px 10px;border-bottom:1px solid #e5e7eb;font-size:13px;font-family:monospace;text-align:right">${i.unit_price != null ? fmtN(i.unit_price, 2) : '—'}</td>
      <td style="padding:6px 10px;border-bottom:1px solid #e5e7eb;font-size:13px;font-family:monospace;text-align:right;font-weight:${i.unit_price != null ? '600' : '400'}">${i.unit_price != null ? fmtN(i.quantity * i.unit_price, 2) : '—'}</td>
    </tr>`).join('');

  const html = `<!DOCTYPE html><html lang="${_docLang()}"><head><meta charset="UTF-8">
  <title>${_d('Bestellung')} ${escHtml(po.number)}</title>
  <style>
    body{font-family:'Helvetica Neue',Arial,sans-serif;font-size:13px;color:#1f2937;margin:0;padding:32px}
    .header{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:32px;padding-bottom:16px;border-bottom:2px solid #1d4ed8}
    .company-name{font-size:20px;font-weight:700;color:#1d4ed8}
    .doc-label{font-size:26px;font-weight:700;color:#111827;margin-bottom:4px}
    .meta{color:#6b7280;font-size:13px;line-height:1.7}
    .addr-label{font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#9ca3af;margin-bottom:3px}
    table{width:100%;border-collapse:collapse}
    th{background:#f3f4f6;padding:7px 10px;font-size:11px;text-transform:uppercase;letter-spacing:.5px;color:#6b7280;text-align:left;border-bottom:2px solid #e5e7eb}
    th.r{text-align:right}
    @media print{body{padding:16px}}
  </style></head><body>

  <div class="header">
    <div>
      ${_docLogo(s, `<div class="company-name">${escHtml(s.company_name||'')}</div>`)}
      <div style="font-size:13px;color:#6b7280;margin-top:2px;line-height:1.6">
        ${companyLines.map(l=>escHtml(l)).join('<br>')}
        ${s.company_phone?'<br>'+escHtml(s.company_phone):''}
        ${s.company_email?'<br>'+escHtml(s.company_email):''}
      </div>
    </div>
    <div style="text-align:right">
      <div class="doc-label">${_d('Bestellung')}</div>
      <div style="font-family:monospace;font-size:14px;color:#1d4ed8;margin-bottom:4px">${escHtml(po.number)}</div>
      <div class="meta">
        ${_d('Datum:')} ${today}<br>
        ${po.expected_date ? _d('Lieferdatum bis:') + ' <strong>' + fmtDocD(po.expected_date) + '</strong><br>' : ''}
      </div>
    </div>
  </div>

  <div style="display:flex;gap:48px;margin-bottom:28px">
    <div>
      <div class="addr-label">${_d('Lieferant')}</div>
      <div style="font-weight:600;font-size:13px">${escHtml(po.supplier_name||'—')}</div>
      ${po.supplier_address ? `<div style="margin-top:3px;line-height:1.7;color:#374151">${supAddrLines.map(l=>escHtml(l)).join('<br>')}</div>` : ''}
      ${po.supplier_email ? `<div style="margin-top:3px;color:#6b7280">${escHtml(po.supplier_email)}</div>` : ''}
      ${po.supplier_phone ? `<div style="color:#6b7280">${escHtml(po.supplier_phone)}</div>` : ''}
    </div>
    <div>
      <div class="addr-label">${_d('Von')}</div>
      <div style="font-weight:600;font-size:13px">${escHtml(s.company_name||'')}</div>
      ${companyLines.length ? `<div style="margin-top:3px;line-height:1.7;color:#374151">${companyLines.map(l=>escHtml(l)).join('<br>')}</div>` : ''}
    </div>
  </div>

  ${po.notes ? `<div style="margin-bottom:16px;padding:10px 14px;background:#eff6ff;border-radius:6px;font-size:13px;color:#374151">${escHtml(po.notes)}</div>` : ''}

  <table>
    <thead><tr>
      <th>${_d('Bezeichnung')}</th>
      <th class="r" style="width:100px">${_d('Menge')}</th>
      <th class="r" style="width:90px">${_d('EP (CHF)')}</th>
      <th class="r" style="width:90px">${_d('Total (CHF)')}</th>
    </tr></thead>
    <tbody>${itemRows}</tbody>
    ${total > 0 ? `<tfoot><tr>
      <td colspan="3" style="padding:8px 10px;text-align:right;font-size:13px;font-weight:700;color:#6b7280;border-top:2px solid #e5e7eb">${_d('Total CHF')}</td>
      <td style="padding:8px 10px;text-align:right;font-family:monospace;font-size:15px;font-weight:700;border-top:2px solid #e5e7eb">${fmtN(total,2)}</td>
    </tr></tfoot>` : ''}
  </table>

  <div style="margin-top:32px;padding-top:16px;border-top:1px solid #e5e7eb;font-size:13px;color:#6b7280">
    ${_d('Bitte bestätigen Sie diese Bestellung und teilen Sie uns die voraussichtliche Lieferzeit mit.')}
    ${s.company_email ? '<br>' + _d('Rückfragen an:') + ' ' + escHtml(s.company_email) : ''}
  </div>

  <div style="margin-top:16px;font-size:12px;color:#d1d5db;text-align:right">${escHtml(po.number)} · ${today}</div>
  <script>window.onload=()=>window.print();<\/script>
  </body></html>`;

  const w = window.open('', '_blank', 'width=950,height=750');
  w.document.write(html);
  w.document.close();
}

// Nachbestellen: Bestellung(en) im Entwurf, pro Lieferant eine — Lieferant,
// Menge und Preis der letzten Bestellung. Eine Bestellung: gleich öffnen.
// items: [{ kind: 'inv' | 'rm' | 'std', id }]
async function reorderArticles(items, force = false) {
  let r;
  try { r = await api('/api/purchase-orders/reorder', 'POST', { items, force }); } catch { return; }
  if (!r.purchase_orders.length && r.skipped.length) {
    const s = r.skipped[0];
    if (confirm(_t('{name} ist schon bestellt ({number}). Trotzdem nochmals bestellen?', { name: s.name, number: s.po.number }))) return reorderArticles(items, true);
    return;
  }
  const n = r.purchase_orders.reduce((a, p) => a + p.lines, 0);
  toast(_t(n === 1 ? '1 Position nachbestellt — Bestellung im Entwurf' : '{n} Positionen nachbestellt — Bestellung im Entwurf', { n })
    + (r.skipped.length ? ' · ' + _t('{n} schon bestellt', { n: r.skipped.length }) : ''), 'ok');
  if (r.purchase_orders.length === 1) _gotoPo(r.purchase_orders[0].id);
  else { _setPurchasingTab('orders', false); gotoView('purchasing'); }
}

// Bestellungen, in denen ein Normteil oder Rohmaterial verknüpft ist — ein
// Klick öffnet die Bestellung im Einkauf
function _gotoPo(id) {
  _setPurchasingTab('orders', false);
  gotoView('purchasing').then(() => openPoDetail(id));
}
function _poLinesHtml(lines, empty) {
  if (!lines.length) return `<div style="color:var(--t3);font-size:13px">${empty}</div>`;
  const sum = lines.filter(l => l.unit_price != null && l.status !== 'CANCELLED' && l.status !== 'DRAFT')
    .reduce((s, l) => s + l.quantity * l.unit_price, 0);
  return `<div style="display:flex;flex-direction:column;gap:4px">
    ${lines.map(l => `<div class="partner-row" onclick="_gotoPo(${l.po_id})" title="${_t('Bestellung öffnen')}">
      <span class="status ${PO_ST_CLS[l.status] || 'st-DFT'}" style="font-size:11px">${PO_ST[l.status] || l.status}</span>
      <div style="min-width:0">
        <div class="partner-row-title"><span style="font-family:var(--mono);color:var(--blue)">${esc(l.number)}</span> · ${esc(l.supplier_name || _t('Ohne Lieferant'))}</div>
        <div class="partner-row-meta">${fmtD(l.date)} · ${esc(l.description || '')}</div>
      </div>
      <div style="text-align:right;display:flex;flex-direction:column;align-items:flex-end;gap:2px">
        <div style="font-family:var(--mono);font-size:13px">${fmtN(l.quantity, 2).replace(/\.00$/, '')} ${esc(_unit(l.unit))}${l.unit_price != null ? ` × ${fmtCHF(l.unit_price)}` : ''}</div>
        ${l.status === 'ORDERED' || l.status === 'RECEIVED' ? _payBadge(l) : ''}
      </div>
    </div>`).join('')}
    </div>
    ${sum > 0 ? `<div style="font-size:12px;color:var(--t3);margin-top:8px">${_t('Bestellt und erhalten: {amount}', { amount: fmtCHF(sum) })}</div>` : ''}`;
}

// ── EINKAUF / BESTELLWESEN ────────────────────────────────────
const PO_ST = { DRAFT:_t('Entwurf'), ORDERED:_t('Bestellt'), RECEIVED:_t('Erhalten'), CANCELLED:_t('Storniert') };
const PO_ST_CLS = { DRAFT:'st-DFT', ORDERED:'st-REV', RECEIVED:'st-REL', CANCELLED:'st-OBS' };

// Einkauf hat drei Reiter: Bestellungen, Lieferanten und Ausgaben. Der letzte bleibt gewählt.
const _purchasingTab = () => _pref('purchasing_tab', 'orders');
function _setPurchasingTab(tab, render = true) {
  _setPref('purchasing_tab', tab);
  if (render) { closeDetail(); renderPurchasing(); }
}
function _purchasingTitle() {
  const seg = (key, label) =>
    `<button class="${_purchasingTab() === key ? 'active' : ''}" onclick="_setPurchasingTab('${key}')">${label}</button>`;
  return `<strong>${_t('Einkauf')}</strong><div class="partner-seg" style="margin-left:6px">${seg('orders', _t('Bestellungen'))}${seg('suppliers', _t('Lieferanten'))}${seg('costs', _t('Ausgaben'))}</div>`;
}
function _purchasingActions() {
  if (_purchasingTab() === 'costs')
    return `<button class="btn btn-ghost btn-sm" onclick="_exportCostsCsv()" title="${_t('Alle Ausgaben im Zeitraum als Tabelle, z. B. für die Buchhaltung')}">${_t('⬇ CSV')}</button>`;
  return _purchasingTab() === 'suppliers'
    ? `<div style="display:flex;gap:8px;align-items:center">${_partnerViewToggle('supplier')}
        <button class="btn btn-primary btn-sm" onclick="openSupplierModal()">${_t('+ Lieferant')}</button></div>`
    : `<button class="btn btn-primary btn-sm" onclick="openPoModal()">${_t('+ Bestellung')}</button>`;
}

async function renderPurchasing() {
  setLeftHeader(_purchasingTitle(), _purchasingActions());
  const [pos, suppliers] = await Promise.all([api('/api/purchase-orders'), api('/api/suppliers')]);
  state._poSuppliers = suppliers;
  state.suppliers = suppliers;
  if (_purchasingTab() === 'suppliers') return _renderSupplierTab();
  if (_purchasingTab() === 'costs') return _renderCostsTab();

  state._pos = pos;
  setLeftBody(`
    <div style="display:flex;gap:6px;margin-bottom:10px;flex-wrap:wrap;align-items:center;max-width:860px">
      <input class="fi" style="flex:1;min-width:150px" placeholder="${_t('Suchen…')}" value="${esc(_poFilter.text)}" oninput="_poFilter.text=this.value;_renderPoRows()">
      <select class="fs" style="width:130px" onchange="_poFilter.status=this.value;_renderPoRows()">
        <option value="">${_t('Alle Status')}</option>${_selOpts(Object.entries(PO_ST), _poFilter.status)}</select>
      ${_paySelect('_poFilter.pay=this.value;_renderPoRows()', _poFilter.pay)}
      ${_poFilter.text || _poFilter.status || _poFilter.pay ? `<button class="btn btn-ghost btn-sm" onclick="_poFilter={text:'',status:'',pay:''};renderPurchasing()" title="${_t('Filter zurücksetzen')}">✕</button>` : ''}
    </div>
    <div id="po-rows" style="display:flex;flex-direction:column;gap:4px;max-width:860px"></div>`);
  _renderPoRows();
}

// Bestellliste gefiltert nach Text (Nummer, Lieferant, Rechnungs-Nr.), Status und Zahlung
let _poFilter = { text: '', status: '', pay: '' };
function _renderPoRows() {
  const el = document.getElementById('po-rows');
  if (!el) return;
  const t = _poFilter.text.trim().toLowerCase();
  const pos = (state._pos || []).filter(po =>
    (!t || [po.number, po.supplier_name, po.supplier_invoice_no].some(v => String(v || '').toLowerCase().includes(t))) &&
    (!_poFilter.status || po.status === _poFilter.status) &&
    _payMatches(_poFilter.pay, _payState(po, po.status === 'ORDERED' || po.status === 'RECEIVED')));
  const poRows = pos.map(po => {
    const total = po.total > 0 ? `<span style="font-family:var(--mono);font-size:13px;color:var(--t2)">${fmtCHF(po.total)}</span>` : '';
    return `<div style="display:flex;align-items:center;gap:10px;padding:9px 12px;background:var(--bg2);border:1px solid var(--line);border-radius:var(--r-sm);transition:background .12s" onmouseover="this.style.background='var(--bg3)'" onmouseout="this.style.background='var(--bg2)'">
      <div onclick="openPoDetail(${po.id})" style="display:flex;align-items:center;gap:10px;flex:1;cursor:pointer;min-width:0">
        <span class="status ${PO_ST_CLS[po.status]||'st-DFT'}" style="font-size:11px;flex-shrink:0">${PO_ST[po.status]||po.status}</span>
        <span style="font-family:var(--mono);font-size:13px;color:var(--blue);flex-shrink:0">${esc(po.number)}</span>
        <span style="flex:1;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(po.supplier_name||'—')}</span>
        <span style="font-size:12px;color:var(--t4)">${_t('{n} Pos.', { n: po.item_count })}</span>
        ${po.status === 'ORDERED' && po.received_qty > 0 ? `<span class="chip" style="color:var(--amber)" title="${_t('Ein Teil ist eingegangen, der Rest ist offen')}">${_t('teilweise erhalten')}</span>` : ''}
        ${po.status === 'ORDERED' || po.status === 'RECEIVED' ? _payBadge(po) : ''}
        ${po.file_count ? `<span style="font-size:12px;color:var(--t4)" title="${_t('Belege')}">📎${po.file_count}</span>` : ''}
        ${total}
        <span style="font-size:12px;color:var(--t4)">${fmtD(po.order_date,'')}</span>
      </div>
      <button class="btn btn-ghost btn-sm" onclick="event.stopPropagation();generatePoDoc(${po.id})" title="PDF" style="flex-shrink:0;padding:2px 6px">&#128196;</button>
    </div>`;
  }).join('');

  el.innerHTML = poRows || '<div style="color:var(--t3);font-size:13px">'
    + ((state._pos || []).length ? _t('Keine Treffer') : _t('Noch keine Bestellungen')) + '</div>';
}

// ── AUSGABEN ──────────────────────────────────────────────────
// Was im Einkauf ausgegeben wurde: Bestellungen ab „Bestellt“ und Rohmaterial,
// das mit Preis direkt im Lager gebucht wurde. Zeitraum wie bei den Zeiten
// einer Person; „Dieses Jahr“ läuft bis heute, verglichen mit derselben Spanne im Vorjahr.
let _costs = { preset: 'year', from: '', to: '', data: null };
const _isoDay = d => d.toISOString().slice(0, 10);
function _costRange(preset) {
  const now = new Date(), y = now.getFullYear(), today = _isoDay(now);
  if (preset === 'year') return [`${y}-01-01`, today];
  if (preset === 'lastyear') return [`${y - 1}-01-01`, `${y - 1}-12-31`];
  if (preset === '12m') { const d = new Date(now); d.setFullYear(y - 1); d.setDate(d.getDate() + 1); return [_isoDay(d), today]; }
  return ['', ''];
}
function _costPreset(p) { _costs.preset = p; [_costs.from, _costs.to] = _costRange(p); _renderCostsTab(); }
function _costDates() {
  _costs.preset = '';
  _costs.from = document.getElementById('co-from').value;
  _costs.to = document.getElementById('co-to').value;
  _renderCostsTab();
}
const _costCat = c => c === 'raw' ? _t('Rohmaterial') : (INV_CAT_LABEL[c] || c || _t('Sonstiges'));
const _costSupplier = s => s.stock ? _t('Direkt im Lager gebucht') : (s.name || _t('Ohne Lieferant'));

// Monate des Zeitraums lückenlos (auch die ohne Ausgaben), für die Balken
function _costMonths(d) {
  const have = new Map(d.months.map(m => [m.month, m.amount]));
  const first = (d.from || d.months[0]?.month || '').slice(0, 7), last = (d.to || d.months.at(-1)?.month || '').slice(0, 7);
  if (!first || !last) return [];
  const out = [];
  for (let [y, m] = first.split('-').map(Number); `${y}-${String(m).padStart(2, '0')}` <= last; m === 12 ? (y++, m = 1) : m++) {
    const k = `${y}-${String(m).padStart(2, '0')}`;
    out.push({ month: k, amount: have.get(k) || 0 });
    if (out.length > 120) break;
  }
  return out;
}

// Tabelle mit Anteil: Name, Betrag, Balken — eine Farbe, der Anteil steht als Zahl daneben
function _costShare(title, rows, label, onclick) {
  if (!rows.length) return '';
  const total = rows.reduce((s, r) => s + r.amount, 0);
  return `<div style="flex:1;min-width:280px">
    <div class="sep-label" style="margin-top:0">${title}</div>
    <div class="tbl-wrap"><table>
      <thead><tr><th></th><th style="text-align:right">${_t('Betrag')}</th><th>${_t('Anteil')}</th></tr></thead>
      <tbody>${rows.map(r => {
        const pct = total > 0 ? Math.round(r.amount / total * 100) : 0;
        const click = onclick?.(r);
        return `<tr${click ? ` style="cursor:pointer" onclick="${click}"` : ''}>
          <td style="font-size:13px">${label(r)}</td>
          <td style="font-family:var(--mono);font-size:13px;text-align:right;white-space:nowrap">${fmtCHF(r.amount)}</td>
          <td><div style="display:flex;align-items:center;gap:8px;min-width:110px" title="${_t('{n} Positionen', { n: r.lines })}">
            <div style="flex:1;height:6px;border-radius:3px;background:var(--bg3);overflow:hidden"><div style="width:${pct}%;height:100%;background:var(--blue);border-radius:3px"></div></div>
            <span style="font-size:12px;color:var(--t3);width:34px;text-align:right">${pct}%</span></div></td>
        </tr>`;
      }).join('')}</tbody>
    </table></div></div>`;
}

async function _renderCostsTab() {
  if (!_costs.from && !_costs.to && _costs.preset) [_costs.from, _costs.to] = _costRange(_costs.preset);
  const q = new URLSearchParams(Object.entries({ from: _costs.from, to: _costs.to }).filter(([, v]) => v));
  const d = _costs.data = await api('/api/purchasing/costs?' + q);
  if (_purchasingTab() !== 'costs') return;
  const presets = [['year', _t('Dieses Jahr')], ['lastyear', _t('Letztes Jahr')], ['12m', _t('Letzte 12 Monate')], ['all', _t('Alles')]];
  const months = _costMonths(d);
  const nMonths = Math.max(months.length, 1);
  const maxM = Math.max(...months.map(m => m.amount), 0);
  const delta = d.previous > 0 ? Math.round((d.total - d.previous) / d.previous * 100) : null;
  // Noch nicht bezahlt (Bestellungen im Zeitraum), überfällig nach Fälligkeit
  const unpaid = d.lines.filter(l => l.po_id && !l.paid_at && l.amount != null);
  const unpaidSum = unpaid.reduce((s, l) => s + l.amount, 0);
  const lateSum = unpaid.filter(l => l.due_date && l.due_date < _todayIso()).reduce((s, l) => s + l.amount, 0);
  const unpaidPos = new Set(unpaid.map(l => l.po_id)).size;

  const bars = months.length > 1 ? `<div class="sep-label">${_t('Verlauf')}</div>
    <div style="display:flex;align-items:flex-end;gap:2px;height:96px;overflow-x:auto;padding-bottom:2px">
      ${months.map(m => `<div style="flex:1;min-width:26px;display:flex;flex-direction:column;align-items:center;gap:3px;height:100%;justify-content:flex-end;cursor:default"
          title="${esc(m.month.slice(5) + '.' + m.month.slice(0, 4))}: ${fmtCHF(m.amount)}">
        <div style="width:100%;max-width:28px;height:${maxM > 0 && m.amount > 0 ? Math.max(2, Math.round(m.amount / maxM * 70)) : 0}px;background:var(--blue);border-radius:4px 4px 0 0"></div>
        <div style="width:100%;max-width:28px;height:1px;background:var(--line)"></div>
        <span style="font-size:10px;color:var(--t4)">${esc(m.month.slice(5))}.${esc(m.month.slice(2, 4))}</span></div>`).join('')}
    </div>` : '';

  const num = 'font-family:var(--mono);font-size:13px;text-align:right;white-space:nowrap';
  const lineRows = d.lines.map(l => `<tr${l.po_id ? ` style="cursor:pointer" onclick="openPoDetail(${l.po_id})" title="${_t('Bestellung öffnen')}"` : ''}>
      <td style="font-family:var(--mono);font-size:13px;white-space:nowrap">${fmtD(l.date)}</td>
      <td style="white-space:nowrap">${l.po_number ? `<span style="font-family:var(--mono);font-size:13px;color:var(--blue)">${esc(l.po_number)}</span>${l.status === 'ORDERED' ? ` <span class="status st-REV" style="font-size:10px">${_t('offen')}</span>` : ''} ${_payBadge(l)}` : `<span style="font-size:12px;color:var(--t3)">${_t('Lager')}</span>`}</td>
      <td style="font-size:13px">${esc(l.supplier_name || (l.source === 'stock' ? '—' : _t('Ohne Lieferant')))}</td>
      <td style="font-size:13px">${esc(l.description || '')}${l.note ? `<div style="font-size:12px;color:var(--t4)">${esc(l.note)}</div>` : ''}</td>
      <td style="font-size:12px;color:var(--t3)">${esc(_costCat(l.category))}</td>
      <td style="${num}">${fmtN(l.qty, 2)} ${esc(_unit(l.unit))}</td>
      <td style="${num}">${l.unit_price != null ? fmtN(l.unit_price, 2) : '—'}</td>
      <td style="${num};font-weight:600">${l.amount != null ? fmtN(l.amount, 2) : '<span style="color:var(--amber)" title="' + _t('Ohne Preis — zählt nicht mit') + '">—</span>'}</td>
    </tr>`).join('');

  setLeftBody(`<div style="display:flex;flex-direction:column;gap:12px;max-width:1000px">
    <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
      ${presets.map(([k, l]) => `<button class="btn btn-sm ${_costs.preset === k ? 'btn-primary' : 'btn-ghost'}" onclick="_costPreset('${k}')">${l}</button>`).join('')}
      <span style="display:inline-flex;align-items:center;gap:4px;margin-left:auto">
        <input type="date" id="co-from" class="fi" style="width:auto" value="${esc(_costs.from)}" onchange="_costDates()" aria-label="${_t('Von')}">
        <span style="color:var(--t4)">–</span>
        <input type="date" id="co-to" class="fi" style="width:auto" value="${esc(_costs.to)}" onchange="_costDates()" aria-label="${_t('Bis')}">
      </span>
    </div>
    ${_partnerKpis([
      [_t('Ausgaben'), fmtCHF(d.total), _t(d.orders === 1 ? '1 Bestellung' : '{n} Bestellungen', { n: d.orders })
        + (d.stock > 0 ? ' · ' + _t('{amount} direkt im Lager', { amount: fmtCHF(d.stock) }) : ''), ''],
      [_t('Offen bestellt'), fmtCHF(d.open), _t('bestellt, noch nicht erhalten'), d.open > 0 ? 'var(--amber)' : ''],
      [_t('Ø pro Monat'), fmtCHF(d.total / nMonths), _t(nMonths === 1 ? 'über 1 Monat' : 'über {n} Monate', { n: nMonths }), ''],
      [_t('Vorjahr'), d.previous != null ? fmtCHF(d.previous) : '—',
        d.previous == null ? _t('nur mit Zeitraum') : delta == null ? _t('gleicher Zeitraum') : _t('{pct} % gegenüber Vorjahr', { pct: (delta > 0 ? '+' : '') + delta }), ''],
    ])}
    ${unpaidSum > 0 ? `<div style="font-size:13px;color:var(--t2)">💳 ${_t(unpaidPos === 1 ? 'Noch nicht bezahlt: {amount} (1 Bestellung)' : 'Noch nicht bezahlt: {amount} ({n} Bestellungen)', { amount: fmtCHF(unpaidSum), n: unpaidPos })}${
      lateSum > 0 ? ` · <span style="color:var(--red)">${_t('davon {amount} überfällig', { amount: fmtCHF(lateSum) })}</span>` : ''}</div>` : ''}
    ${d.unpriced || d.drafts.count ? `<div style="font-size:12.5px;color:var(--t3);line-height:1.6">
      ${d.unpriced ? `<span style="color:var(--amber)">⚠ ${_t(d.unpriced === 1 ? '1 Position ohne Preis zählt nicht mit.' : '{n} Positionen ohne Preis zählen nicht mit.', { n: d.unpriced })}</span> ` : ''}
      ${d.drafts.count ? _t(d.drafts.count === 1 ? '1 Bestellung im Entwurf ({amount}) ist noch nicht eingerechnet.' : '{n} Bestellungen im Entwurf ({amount}) sind noch nicht eingerechnet.', { n: d.drafts.count, amount: fmtCHF(d.drafts.amount) }) : ''}
    </div>` : ''}
    ${bars}
    ${d.lines.length ? `<div style="display:flex;flex-wrap:wrap;gap:16px">
      ${_costShare(_t('Nach Kategorie'), d.categories, r => esc(_costCat(r.category)))}
      ${_costShare(_t('Nach Lieferant'), d.suppliers, r => esc(_costSupplier(r)), r => r.id ? `_setPurchasingTab('suppliers',false);renderPurchasing().then(()=>openSupplierDetail(${r.id}))` : '')}
    </div>
    ${_costShare(_t('Grösste Posten'), d.top, r => `${esc(r.description || '—')} <span style="font-size:12px;color:var(--t4)">· ${esc(_costCat(r.category))}</span>`)}
    <div class="sep-label">${_t('Alle Ausgaben')} <span style="font-weight:400;color:var(--t4)">${d.lines.length}</span></div>
    <div class="tbl-wrap"><table>
      <thead><tr><th>${_t('Datum')}</th><th>${_t('Beleg')}</th><th>${_t('Lieferant')}</th><th>${_t('Beschreibung')}</th><th>${_t('Kategorie')}</th>
        <th style="text-align:right">${_t('Menge')}</th><th style="text-align:right">${_t('Preis')}</th><th style="text-align:right">${_t('Betrag')}</th></tr></thead>
      <tbody>${lineRows}</tbody>
    </table></div>` : `<div style="color:var(--t3);font-size:13px;padding:12px 0">${_t('Keine Ausgaben in diesem Zeitraum')}</div>`}
    <div style="font-size:12px;color:var(--t4);line-height:1.5">${_t('Gezählt werden Bestellungen ab „Bestellt“ am Bestelldatum (Entwürfe und stornierte nicht) und Rohmaterial, das mit Preis direkt im Lager gebucht wurde. Beträge wie in der Bestellung erfasst.')}</div>
  </div>`);
}

// Alle Ausgaben des Zeitraums als CSV (Semikolon, Dezimalkomma — öffnet sich so in Excel)
function _exportCostsCsv() {
  const d = _costs.data;
  if (!d?.lines.length) return toast(_t('Keine Ausgaben in diesem Zeitraum'), 'err');
  const num = v => v == null ? '' : (Math.round(v * 100) / 100).toFixed(2).replace('.', ',');
  const str = s => '"' + String(s ?? '').replace(/"/g, '""') + '"';
  const lines = [
    [_t('Datum'), _t('Beleg'), 'Status', _t('Lieferant'), _t('Beschreibung'), _t('Kategorie'), _t('Menge'), _t('Einheit'), _t('Einzelpreis (CHF)'), _t('Betrag (CHF)'), _t('Fällig am'), _t('Bezahlt am')].join(';'),
    ...d.lines.map(l => [l.date, str(l.po_number || _t('Lager')), str(l.status === 'ORDERED' ? _t('Bestellt') : _t('Erhalten')),
      str(l.supplier_name || ''), str([l.description, l.note].filter(Boolean).join(' – ')), str(_costCat(l.category)),
      num(l.qty), str(_unit(l.unit)), num(l.unit_price), num(l.amount), l.due_date || '', l.paid_at || ''].join(';')),
  ];
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${_t('Ausgaben')}_${d.from || 'alle'}_${d.to || _isoDay(new Date())}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function openPoDetail(id) {
  const po = await api('/api/purchase-orders/' + id);
  // Bis zum Wareneingang alles; erhalten nur Bezeichnung, Preis, Notizen (Menge
  // ist im Lager gebucht); storniert nur die Kopfdaten
  const editable = po.status === 'DRAFT' || po.status === 'ORDERED';
  const rowEdit = editable || po.status === 'RECEIVED';
  const canOrder = po.status === 'DRAFT';
  const canReceive = po.status === 'ORDERED';
  const total = (po.items||[]).reduce((s,i) => s + (i.unit_price != null ? i.quantity * i.unit_price : 0), 0);

  const itemRows = (po.items||[]).map(i => `
    <tr>
      <td style="padding:5px 8px;border:1px solid var(--line);font-size:13px">${esc(i.description)}</td>
      <td style="padding:5px 8px;border:1px solid var(--line);font-size:13px;font-family:var(--mono);text-align:right">${fmtN(i.quantity,2).replace(/\.00$/, '')} ${esc(_unit(i.unit))}${
        po.status === 'ORDERED' && i.received_qty > 0 ? `<div style="font-size:11px;color:${i.received_qty >= i.quantity ? 'var(--green)' : 'var(--amber)'}">${_t('erhalten {qty}', { qty: fmtN(i.received_qty,2).replace(/\.00$/, '') })}</div>` : ''}</td>
      <td style="padding:5px 8px;border:1px solid var(--line);font-size:13px;font-family:var(--mono);text-align:right">${i.unit_price != null ? fmtCHF(i.unit_price) : '—'}</td>
      <td style="padding:5px 8px;border:1px solid var(--line);font-size:13px;font-family:var(--mono);text-align:right">${i.unit_price != null ? fmtCHF(i.quantity * i.unit_price) : '—'}</td>
      <td style="padding:5px 8px;border:1px solid var(--line);font-size:12px;color:var(--t3)">${_poLink(i)}</td>
      ${rowEdit ? `<td style="padding:4px 6px;border:1px solid var(--line);white-space:nowrap">
        <button class="btn btn-ghost btn-sm" style="padding:1px 5px" onclick="openPoItemEditModal(${po.id},${i.id})" title="${_t('Bearbeiten')}">✏</button>
        ${editable ? `<button class="btn btn-ghost btn-sm" style="color:var(--red);padding:1px 5px" onclick="deletePoItem(${po.id},${i.id})">✕</button>` : ''}
      </td>` : '<td style="border:1px solid var(--line)"></td>'}
    </tr>`).join('');

  document.getElementById('dp-title').innerHTML =
    `<span class="status ${PO_ST_CLS[po.status]||'st-DFT'}" style="font-size:11px">${PO_ST[po.status]||po.status}</span>`
    + `<span style="font-family:var(--mono);font-size:13px;color:var(--blue)">${esc(po.number)}</span>`
    + `<strong>${esc(po.supplier_name||_t('Kein Lieferant'))}</strong>`;

  document.getElementById('dp-tabs').innerHTML = `
    <button class="tab active" onclick="switchTab(this,'po-main')">${_t('Bestellung')}</button>
    ${po.changelog ? `<button class="tab" onclick="switchTab(this,'po-log')">${_t('Verlauf')}</button>` : ''}`;
  document.getElementById('dp-body').innerHTML = `
    <div id="po-log" style="display:none">${renderChangelogList(po.changelog)}</div>
    <div id="po-main">
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">
      <button class="btn btn-ghost btn-sm" onclick="openPoModal(${po.id})">${_t('✏ Bearbeiten')}</button>
      ${canOrder ? `<button class="btn btn-primary btn-sm" onclick="setPoStatus(${po.id},'ORDERED')">${_t('Bestellen →')}</button>` : ''}
      ${canReceive ? `<button class="btn btn-green btn-sm" onclick="openPoReceive(${po.id})" title="${_t('Lieferschein kontrollieren: Mengen, Lager, Lot-Nr.')}">${_t('📦 Wareneingang')}</button>` : ''}
      ${po.status !== 'CANCELLED' && po.status !== 'RECEIVED' ? `<button class="btn btn-ghost btn-sm" style="color:var(--red)" onclick="setPoStatus(${po.id},'CANCELLED')">${_t('Stornieren')}</button>` : ''}
      <button class="btn btn-ghost btn-sm" onclick="generatePoDoc(${po.id})" title="PDF">&#128196; PDF</button>
      <button class="btn btn-ghost btn-sm" style="color:var(--red);margin-left:auto" onclick="deletePo(${po.id})">${_t('Löschen')}</button>
    </div>
    <div style="display:flex;gap:20px;flex-wrap:wrap;font-size:13px;color:var(--t3);margin-bottom:14px">
      ${po.order_date ? `<span>${_t('Bestellt:')} <strong style="color:var(--t1)">${fmtD(po.order_date)}</strong></span>` : ''}
      ${po.expected_date ? `<span>${_t('Erwartet:')} <strong style="color:var(--t1)">${po.expected_date}</strong></span>` : ''}
      ${po.supplier_email ? `<span>${esc(po.supplier_email)}</span>` : ''}
      ${po.supplier_phone ? `<span>${esc(po.supplier_phone)}</span>` : ''}
    </div>
    ${po.notes ? `<div style="font-size:13px;color:var(--t3);margin-bottom:14px;padding:8px 10px;background:var(--bg2);border-radius:var(--r-sm)">${esc(po.notes)}</div>` : ''}
    ${po.status === 'ORDERED' || po.status === 'RECEIVED' || po.paid_at ? _payBox('po', po, total) : ''}
    <table style="width:100%;border-collapse:collapse;margin-bottom:8px">
      <thead><tr>
        <th style="padding:5px 8px;background:var(--bg2);border:1px solid var(--line);font-size:11px;text-align:left;color:var(--t3)">${_t('Bezeichnung')}</th>
        <th style="padding:5px 8px;background:var(--bg2);border:1px solid var(--line);font-size:11px;text-align:right;color:var(--t3)">${_t('Menge')}</th>
        <th style="padding:5px 8px;background:var(--bg2);border:1px solid var(--line);font-size:11px;text-align:right;color:var(--t3)">${_t('EP')}</th>
        <th style="padding:5px 8px;background:var(--bg2);border:1px solid var(--line);font-size:11px;text-align:right;color:var(--t3)">${_t('Total')}</th>
        <th style="padding:5px 8px;background:var(--bg2);border:1px solid var(--line);font-size:11px;text-align:left;color:var(--t3)">${_t('Verknüpfung')}</th>
        <th style="padding:5px 8px;background:var(--bg2);border:1px solid var(--line);font-size:11px"></th>
      </tr></thead>
      <tbody>${itemRows}</tbody>
      ${total > 0 ? `<tfoot><tr>
        <td colspan="3" style="padding:5px 8px;border:1px solid var(--line);text-align:right;font-size:13px;font-weight:600;color:var(--t3)">${_t('Total')}</td>
        <td style="padding:5px 8px;border:1px solid var(--line);font-family:var(--mono);font-weight:700;text-align:right">${fmtCHF(total)}</td>
        <td colspan="2" style="border:1px solid var(--line)"></td>
      </tr></tfoot>` : ''}
    </table>
    ${editable ? `<button class="btn btn-ghost btn-sm" onclick="openPoItemModal(${po.id})">${_t('+ Position')}</button>` : ''}
    ${_poFilesHtml(po)}
    </div>`;

  showDetail();
}

// Belege zur Bestellung: Rechnung (PDF oder Foto), Lieferschein, Auftragsbestätigung …
// Ein Klick zeigt PDF und Bild im Browser, ⬇ lädt herunter.
function _poFilesHtml(po) {
  const files = po.files || [];
  const size = b => b < 1024 ? b + ' B' : b < 1048576 ? Math.round(b / 1024) + ' KB' : (b / 1048576).toFixed(1) + ' MB';
  const icon = n => /\.pdf$/i.test(n) ? '📕' : /\.(png|jpe?g|gif|webp|heic)$/i.test(n) ? '🖼' : '📎';
  return `<div class="sep-label" style="margin-top:18px">${_t('Belege')} <span style="font-weight:400;color:var(--t4)">${files.length || ''}</span></div>
    <div style="display:flex;flex-direction:column;gap:4px;margin-bottom:8px">
      ${files.map(f => `<div style="display:flex;align-items:center;gap:8px;padding:6px 10px;background:var(--bg2);border:1px solid var(--line);border-radius:var(--r-sm)">
        <span style="font-size:15px">${icon(f.original_name)}</span>
        <a href="${API}/api/purchase-order-files/${f.id}/view" target="_blank" rel="noopener" style="flex:1;min-width:0;font-size:13px;color:var(--t1);overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${_t('Im Browser ansehen')}">${esc(f.original_name)}</a>
        <span style="font-size:11px;color:var(--t4);font-family:var(--mono)">${size(f.file_size || 0)} · ${fmtD(f.uploaded_at)}</span>
        <a class="btn btn-ghost btn-sm btn-icon" href="${API}/api/purchase-order-files/${f.id}/download" title="${_t('Herunterladen')}">⬇</a>
        <button class="btn btn-red btn-sm btn-icon" onclick="delPoFile(${f.id},${po.id})" title="${_t('Löschen')}">✕</button>
      </div>`).join('') || `<div style="font-size:13px;color:var(--t3)">${_t('Noch keine Belege — z. B. die Rechnung des Lieferanten als PDF oder Foto.')}</div>`}
    </div>
    <label class="btn btn-ghost btn-sm" style="cursor:pointer">${_t('📎 Beleg anhängen')}
      <input type="file" style="display:none" multiple accept=".pdf,image/*,.doc,.docx,.xls,.xlsx,.txt,.eml,.msg" onchange="uploadPoFiles(${po.id}, this)"></label>`;
}
async function uploadPoFiles(poId, input) {
  const files = await prepareImageUploads(input.files);
  input.value = '';
  if (!files?.length) return;
  try {
    for (const file of files) {
      const fd = new FormData(); fd.append('file', file);
      await apiForm(`/api/purchase-orders/${poId}/files`, fd);
    }
  } catch { return; }   // apiForm meldet den Fehler
  toast(_t(files.length === 1 ? '1 Beleg angehängt' : '{n} Belege angehängt', { n: files.length }), 'ok');
  openPoDetail(poId);
}
async function delPoFile(fileId, poId) {
  if (!confirm(_t('Beleg löschen?') + '\n\n' + _t('Er kommt in den Papierkorb und lässt sich von dort noch zurückholen.'))) return;
  await api(`/api/purchase-order-files/${fileId}`, 'DELETE');
  toast(_t('Beleg gelöscht'), 'ok');
  openPoDetail(poId);
}

// Verknüpfung einer Position als Link: Normteil, Rohmaterial oder Lagerartikel
function _poLink(i) {
  const a = (go, icon, name) => `<a href="#" style="color:var(--blue)" onclick="event.preventDefault();${go}" title="${_t('Öffnen')}">${icon} ${esc(name)}</a>`;
  if (i.std_part_id && i.sp_name) return a(`gotoView('normteile').then(()=>openNormteilDetail(${i.std_part_id}))`, '⚙', i.sp_name);
  if (i.raw_material_id && i.rm_name) return a(`gotoView('rawmaterials').then(()=>openRawMatDetail(${i.raw_material_id}))`, '🧵', i.rm_name);
  if (i.inventory_item_id && i.inv_name) return a(`gotoView('inventory').then(()=>openInventoryDetail(${i.inventory_item_id}))`, '📦', i.inv_name);
  return '';
}

// preset: { supplierId } — "+ Bestellung" direkt beim Lieferanten
async function openPoModal(id, preset = {}) {
  const suppliers = state._poSuppliers || await api('/api/suppliers');
  document.getElementById('po-supplier-id').innerHTML = '<option value="">' + _t('— Freie Eingabe —') + '</option>' +
    suppliers.map(s => `<option value="${s.id}">${esc(s.number)} ${esc(s.name)}</option>`).join('');

  if (id) {
    const po = await api('/api/purchase-orders/' + id);
    document.getElementById('po-modal-title').textContent = _t('Bestellung bearbeiten');
    document.getElementById('po-edit-id').value = id;
    document.getElementById('po-supplier-id').value = po.supplier_id || '';
    document.getElementById('po-supplier-name').value = po.supplier_name_free || '';
    document.getElementById('po-order-date').value = po.order_date || '';
    document.getElementById('po-expected-date').value = po.expected_date || '';
    document.getElementById('po-notes').value = po.notes || '';
    document.getElementById('po-supplier-free').style.display = po.supplier_id ? 'none' : 'block';
  } else {
    document.getElementById('po-modal-title').textContent = _t('Bestellung erstellen');
    document.getElementById('po-edit-id').value = '';
    document.getElementById('po-supplier-id').value = preset.supplierId || '';
    document.getElementById('po-supplier-name').value = '';
    document.getElementById('po-order-date').value = new Date().toISOString().slice(0,10);
    document.getElementById('po-expected-date').value = '';
    document.getElementById('po-notes').value = '';
    document.getElementById('po-supplier-free').style.display = preset.supplierId ? 'none' : 'block';
  }
  openModal('poModal');
}

async function savePo() {
  const id = document.getElementById('po-edit-id').value;
  const body = {
    supplier_id: document.getElementById('po-supplier-id').value || null,
    supplier_name_free: document.getElementById('po-supplier-name').value,
    order_date: document.getElementById('po-order-date').value,
    expected_date: document.getElementById('po-expected-date').value,
    notes: document.getElementById('po-notes').value,
  };
  const po = id ? await api(`/api/purchase-orders/${id}`, 'PUT', body) : await api('/api/purchase-orders', 'POST', body);
  toast(id ? _t('Gespeichert') : _t('Bestellung angelegt'), 'ok');
  closeModal('poModal');
  _setPurchasingTab('orders', false);
  await renderPurchasing();
  openPoDetail(po.id);
  loadStats();
}

async function openPoItemModal(poId) {
  document.getElementById('poi-po-id').value = poId;
  document.getElementById('poi-desc').value = '';
  document.getElementById('poi-qty').value = '1';
  document.getElementById('poi-unit').value = _unit('pcs');
  document.getElementById('poi-price').value = '';
  document.getElementById('poi-notes').value = '';
  const [invItems, rawMats, stdParts] = await Promise.all([
    api('/api/inventory').catch(() => []),
    api('/api/raw-materials').catch(() => []),
    api('/api/standard-parts').catch(() => []),
  ]);
  document.getElementById('poi-link-id').innerHTML = '<option value="">' + _t('— kein —') + '</option>' + _poLinkOptions(invItems, rawMats, stdParts);
  openModal('poItemModal');
}

// Bei Auswahl eines Normteils Bezeichnung und Preis vorbelegen, damit die
// Position nicht noch einmal abgetippt werden muss.
function onPoLinkChange(sel) {
  const opt = sel.options[sel.selectedIndex];
  if (!opt || !sel.value.startsWith('std:')) return;
  const desc = document.getElementById('poi-desc');
  const price = document.getElementById('poi-price');
  if (desc && !desc.value.trim()) desc.value = opt.dataset.desig || opt.textContent.trim();
  if (price && !price.value && opt.dataset.price) price.value = opt.dataset.price;
}

async function savePoItem() {
  const poId = document.getElementById('poi-po-id').value;
  const desc = document.getElementById('poi-desc').value.trim();
  if (!desc) return toast(_t('Bezeichnung eingeben'), 'err');
  const link = document.getElementById('poi-link-id').value;
  const invId = link.startsWith('inv:') ? link.slice(4) : null;
  const rmId  = link.startsWith('rm:')  ? link.slice(3) : null;
  const stdId = link.startsWith('std:') ? link.slice(4) : null;
  await api(`/api/purchase-orders/${poId}/items`, 'POST', {
    description: desc,
    quantity: document.getElementById('poi-qty').value,
    unit: document.getElementById('poi-unit').value,
    unit_price: document.getElementById('poi-price').value || null,
    inventory_item_id: invId,
    raw_material_id: rmId,
    std_part_id: stdId,
    notes: document.getElementById('poi-notes').value,
  });
  toast(_t('Position hinzugefügt'), 'ok');
  closeModal('poItemModal');
  openPoDetail(parseInt(poId));
}

async function deletePoItem(poId, itemId) {
  await api(`/api/purchase-orders/${poId}/items/${itemId}`, 'DELETE');
  openPoDetail(poId);
}

async function openPoItemEditModal(poId, itemId) {
  const po = await api('/api/purchase-orders/' + poId);
  const item = (po.items||[]).find(i => i.id === itemId);
  if (!item) return;
  document.getElementById('poie-po-id').value = poId;
  document.getElementById('poie-item-id').value = itemId;
  document.getElementById('poie-desc').value = item.description;
  document.getElementById('poie-qty').value = item.quantity;
  document.getElementById('poie-unit').value = _unit(item.unit);
  document.getElementById('poie-price').value = item.unit_price ?? '';
  document.getElementById('poie-notes').value = item.notes || '';
  // Erhalten: Menge und Einheit sind im Lager gebucht
  const locked = po.status === 'RECEIVED';
  for (const k of ['poie-qty', 'poie-unit']) {
    const el = document.getElementById(k);
    el.disabled = locked || (k === 'poie-unit' && item.received_qty > 0);   // Teillieferung: Einheit bleibt
    el.title = el.disabled ? _t('Schon im Lager eingebucht — Korrekturen im Lager buchen') : '';
  }
  // Verknüpfung: änderbar, solange von der Position nichts eingegangen ist
  const linkSel = document.getElementById('poie-link-id');
  const linkOpen = (po.status === 'DRAFT' || po.status === 'ORDERED') && !(item.received_qty > 0);
  const [invItems, rawMats, stdParts] = await Promise.all([
    api('/api/inventory').catch(() => []), api('/api/raw-materials').catch(() => []), api('/api/standard-parts').catch(() => []),
  ]);
  const cur = _poItemLink(item);
  linkSel.innerHTML = `<option value="none"${cur === 'none' ? ' selected' : ''}>${_t('— kein —')}</option>` + _poLinkOptions(invItems, rawMats, stdParts, cur);
  linkSel.disabled = !linkOpen;
  linkSel.dataset.orig = cur;
  linkSel.title = linkOpen ? '' : _t('Schon eingegangen — die Verknüpfung bleibt');
  openModal('poItemEditModal');
  document.getElementById('poie-desc').focus();
}

async function savePoItemEdit() {
  const poId = document.getElementById('poie-po-id').value;
  const itemId = document.getElementById('poie-item-id').value;
  const desc = document.getElementById('poie-desc').value.trim();
  if (!desc) return toast(_t('Bezeichnung eingeben'), 'err');
  const linkSel = document.getElementById('poie-link-id');
  const body = {
    description: desc,
    quantity: document.getElementById('poie-qty').value,
    unit: document.getElementById('poie-unit').value,
    unit_price: document.getElementById('poie-price').value || null,
    notes: document.getElementById('poie-notes').value,
  };
  if (!linkSel.disabled && linkSel.value !== linkSel.dataset.orig) body.link = linkSel.value === 'none' ? '' : linkSel.value;
  await api(`/api/purchase-orders/${poId}/items/${itemId}`, 'PUT', body);
  toast(_t('Gespeichert'), 'ok');
  closeModal('poItemEditModal');
  openPoDetail(parseInt(poId));
}

async function setPoStatus(poId, status) {
  // Erhalten geht über die Wareneingangskontrolle (Mengen, Lager, Lot-Nr.)
  if (status === 'RECEIVED') return openPoReceive(poId);
  await api(`/api/purchase-orders/${poId}/status`, 'PUT', { status });
  toast(PO_ST[status] || status, 'ok');
  await renderPurchasing();
  openPoDetail(poId);
  loadStats();
}

// Auswahl „Ins Lager als“: bestehende Artikel nach Art gruppiert.
// Normteile mit eigenem Lagerartikel laufen über diesen (siehe Wareneingang).
function _poLinkOptions(invItems, rawMats, stdParts, current = '') {
  const linkedStd = new Set(invItems.map(i => i.std_part_id).filter(Boolean));
  const o = (v, label, extra = '') => `<option value="${v}"${v === current ? ' selected' : ''}${extra}>${label}</option>`;
  return (rawMats.length ? `<optgroup label="${_t('Rohmaterial')}">${rawMats.map(r => o('rm:' + r.id,
      esc(r.name) + (r.material_type ? ' · ' + esc(r.material_type) : '') + (r.color ? ' · ' + esc(r.color) : ''))).join('')}</optgroup>` : '')
    + (invItems.length ? `<optgroup label="${_t('Lagerartikel')}">${invItems.map(i => o('inv:' + i.id, esc(i.name) + (i.sku ? ' (' + esc(i.sku) + ')' : ''))).join('')}</optgroup>` : '')
    + (stdParts.some(sp => !linkedStd.has(sp.id) || current === 'std:' + sp.id) ? `<optgroup label="${_t('Normteile')}">${stdParts.filter(sp => !linkedStd.has(sp.id) || current === 'std:' + sp.id)
        .map(sp => o('std:' + sp.id, esc(sp.designation || sp.name), ` data-desig="${esc(sp.designation || '')}" data-price="${sp.unit_price ?? ''}"`)).join('')}</optgroup>` : '');
}
const _poItemLink = i => i.raw_material_id ? 'rm:' + i.raw_material_id : i.std_part_id ? 'std:' + i.std_part_id : i.inventory_item_id ? 'inv:' + i.inventory_item_id : 'none';
const _isRmLink = v => v.startsWith('rm:') || v === 'new_rm';

// ── WARENEINGANG ──────────────────────────────────────────────
// Kontrolle beim Auspacken, mit dem Lieferschein in der Hand: pro Position die
// erhaltene Menge, wohin ins Lager (bestehend, neu angelegt, gar nicht) und bei
// Rohmaterial die Lot-Nr. — erst hier bekannt. Weniger als offen = Teillieferung.
let _rcv = null;
async function openPoReceive(poId) {
  const [po, invItems, rawMats, stdParts] = await Promise.all([
    api('/api/purchase-orders/' + poId), api('/api/inventory').catch(() => []),
    api('/api/raw-materials').catch(() => []), api('/api/standard-parts').catch(() => []),
  ]);
  _rcv = { po, invItems, rawMats, stdParts, ls: '', complete: false,
    lines: (po.items || []).map(i => {
      const open = Math.max(0, i.quantity - (i.received_qty || 0));
      const link = _poItemLink(i);
      return { id: i.id, item: i, open, qty: open, link, locked: (i.received_qty || 0) > 0,
        name: i.description, material_type: '', color: '', category: 'other', lots: [{ qty: open, lot: '' }] };
    }).filter(l => l.open > 0) };
  if (!_rcv.lines.length) return toast(_t('Alles ist schon eingegangen'), 'ok');
  _showDynModal(`<div class="modal" style="max-width:760px;width:96vw">
    <div class="modal-head"><div class="modal-title">${_t('Wareneingang — {number}', { number: esc(po.number) })}
      <span style="font-weight:400;color:var(--t3);font-size:13px;margin-left:6px">${esc(po.supplier_name || '')}</span></div>
      <button class="btn btn-icon btn-ghost" onclick="_hideDynModal()">✕</button></div>
    <div class="modal-body" id="rcv-body" style="max-height:70vh;overflow-y:auto"></div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Abbrechen')}</button>
      <button class="btn btn-green" onclick="confirmPoReceive()">${_t('✓ Wareneingang buchen')}</button>
    </div></div>`);
  _rcvRender();
}
function _rcvRender() {
  const r = _rcv, el = document.getElementById('rcv-body');
  if (!r || !el) return;
  const partial = r.lines.some(l => l.qty < l.open - 1e-9);
  const catOpts = Object.entries(INV_CAT_LABEL).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
  el.innerHTML = `
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin-bottom:12px">
      <label style="display:flex;flex-direction:column;gap:3px;font-size:12px;color:var(--t3)">${_t('Lieferschein-Nr.')}
        <input class="fi" id="rcv-ls" style="width:180px;font-family:var(--mono)" value="${esc(r.ls)}" oninput="_rcv.ls=this.value" placeholder="${_t('optional')}"></label>
      <label class="btn btn-ghost btn-sm" style="cursor:pointer">${_t('📎 Lieferschein anhängen')}
        <input type="file" id="rcv-files" multiple accept=".pdf,image/*" style="display:none" onchange="document.getElementById('rcv-files-n').textContent=this.files.length?'${_t('{n} Datei(en)')}'.replace('{n}',this.files.length):''"></label>
      <span id="rcv-files-n" style="font-size:12px;color:var(--t3)"></span>
    </div>
    ${r.lines.map((l, i) => {
      const it = l.item;
      const unit = esc(_unit(it.unit));
      const rmLot = _isRmLink(l.link);
      const lotRows = rmLot ? `<div style="display:flex;flex-direction:column;gap:4px;margin-top:8px">
          ${l.lots.map((x, k) => `<div style="display:flex;gap:6px;align-items:center">
            <span style="font-size:12px;color:var(--t3);width:52px">${_t('Lot-Nr.')}</span>
            <input class="fi" style="flex:1;font-family:var(--mono)" value="${esc(x.lot)}" placeholder="${_t('vom Etikett der Spule / Packung')}" oninput="_rcv.lines[${i}].lots[${k}].lot=this.value">
            ${l.lots.length > 1 ? `<input class="fi" type="number" min="0" step="any" style="width:90px" value="${x.qty}" oninput="_rcv.lines[${i}].lots[${k}].qty=parseFloat(this.value)||0" title="${_t('Menge mit dieser Lot-Nr.')}">
              <span style="font-size:12px;color:var(--t3)">${unit}</span>
              <button class="btn btn-ghost btn-sm btn-icon" onclick="_rcvLot(${i},${k})" title="${_t('Entfernen')}">✕</button>` : ''}
          </div>`).join('')}
          <button class="btn btn-ghost btn-sm" style="align-self:flex-start" onclick="_rcvLot(${i})">${_t('+ weitere Lot-Nr.')}</button>
        </div>` : '';
      const newFields = l.link === 'new_rm' ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
          <input class="fi" style="flex:2;min-width:160px" value="${esc(l.name)}" placeholder="${_t('Name')}" oninput="_rcv.lines[${i}].name=this.value">
          <input class="fi" style="flex:1;min-width:90px" value="${esc(l.material_type)}" placeholder="${_t('Material, z.B. PLA')}" oninput="_rcv.lines[${i}].material_type=this.value">
          <input class="fi" style="flex:1;min-width:90px" value="${esc(l.color)}" placeholder="${_t('Farbe')}" oninput="_rcv.lines[${i}].color=this.value">
        </div>` : l.link === 'new_inv' ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
          <input class="fi" style="flex:2;min-width:160px" value="${esc(l.name)}" placeholder="${_t('Name')}" oninput="_rcv.lines[${i}].name=this.value">
          <select class="fs" style="flex:1;min-width:130px" onchange="_rcv.lines[${i}].category=this.value">${catOpts.replace(`value="${l.category}"`, `value="${l.category}" selected`)}</select>
        </div>` : '';
      return `<div style="padding:10px 12px;background:var(--bg2);border:1px solid ${l.link === 'none' && !l.locked ? 'var(--amber-line)' : 'var(--line)'};border-radius:var(--r-sm);margin-bottom:8px">
        <div style="display:flex;gap:10px;align-items:baseline;flex-wrap:wrap">
          <span style="font-size:13px;font-weight:600;flex:1;min-width:160px">${esc(it.description)}</span>
          <span style="font-size:12px;color:var(--t3)">${_t('bestellt {qty}', { qty: `${fmtN(it.quantity, 2).replace(/\.00$/, '')} ${unit}` })}${it.received_qty > 0 ? ' · ' + _t('schon erhalten {qty}', { qty: fmtN(it.received_qty, 2).replace(/\.00$/, '') }) : ''}</span>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px">
          <span style="font-size:12px;color:var(--t3)">${_t('Erhalten')}</span>
          <input class="fi" type="number" min="0" step="any" style="width:100px" value="${l.qty}" oninput="_rcvQty(${i},this.value)">
          <span style="font-size:12px;color:var(--t3)">${unit}</span>
          <span style="font-size:12px;color:var(--t3);margin-left:10px">${_t('Ins Lager als')}</span>
          <select class="fs" style="flex:1;min-width:220px" ${l.locked ? 'disabled' : ''} onchange="_rcvLink(${i},this.value)">
            <option value="none"${l.link === 'none' ? ' selected' : ''}>${_t('— nicht ins Lager (z. B. Versand) —')}</option>
            <option value="new_rm"${l.link === 'new_rm' ? ' selected' : ''}>${_t('+ Neues Rohmaterial anlegen')}</option>
            <option value="new_inv"${l.link === 'new_inv' ? ' selected' : ''}>${_t('+ Neuen Lagerartikel anlegen')}</option>
            ${_poLinkOptions(r.invItems, r.rawMats, r.stdParts, l.link)}
          </select>
        </div>
        ${l.link === 'none' && !l.locked ? `<div style="font-size:12px;color:var(--amber);margin-top:4px">${_t('Nicht verknüpft — wird nicht ins Lager gebucht.')}</div>` : ''}
        ${(() => { const p = _rcvPriceChange(l); return p ? `<label style="display:flex;gap:6px;align-items:center;font-size:12px;color:var(--t2);margin-top:6px;cursor:pointer">
          <input type="checkbox" ${l.update_price !== false ? 'checked' : ''} onchange="_rcv.lines[${i}].update_price=this.checked">
          ${_t('Stückpreis im {what} von {old} auf {new} aktualisieren', { what: p.what, old: fmtCHF(p.old), new: fmtCHF(p.price) })}</label>` : ''; })()}
        ${newFields}${lotRows}
      </div>`;
    }).join('')}
    ${partial ? `<div style="padding:10px 12px;border:1px solid var(--line);border-radius:var(--r-sm);font-size:13px;display:flex;flex-direction:column;gap:6px">
      <strong>${_t('Weniger erhalten als bestellt')}</strong>
      <label style="display:flex;gap:8px;align-items:center;cursor:pointer"><input type="radio" name="rcv-rest" ${!r.complete ? 'checked' : ''} onchange="_rcv.complete=false">
        ${_t('Teillieferung — der Rest bleibt offen und kommt später')}</label>
      <label style="display:flex;gap:8px;align-items:center;cursor:pointer"><input type="radio" name="rcv-rest" ${r.complete ? 'checked' : ''} onchange="_rcv.complete=true">
        ${_t('Bestellung abschliessen — der Rest kommt nicht mehr')}</label>
    </div>` : ''}`;
}
// Bezahlter Preis weicht vom Stückpreis im Normteil / Lagerartikel ab? Dann
// anbieten, ihn zu übernehmen — die Kalkulation rechnet mit dem Stückpreis
function _rcvPriceChange(l) {
  const price = l.item.unit_price;
  if (price == null) return null;
  const [t, id] = l.locked ? _poItemLink(l.item).split(':') : l.link.split(':');
  if (t === 'std') {
    const sp = _rcv.stdParts.find(x => x.id === Number(id));
    return sp && sp.unit_price !== price ? { what: _t('Normteil'), old: sp.unit_price ?? 0, price } : null;
  }
  if (t === 'inv') {
    const inv = _rcv.invItems.find(x => x.id === Number(id));
    return inv && inv.price_per_unit !== price ? { what: _t('Lagerartikel'), old: inv.price_per_unit ?? 0, price } : null;
  }
  return null;
}

function _rcvQty(i, v) {
  const l = _rcv.lines[i];
  l.qty = Math.max(0, parseFloat(v) || 0);
  if (l.lots.length === 1) l.lots[0].qty = l.qty;   // eine Lot-Nr.: die ganze Menge
  const partial = _rcv.lines.some(x => x.qty < x.open - 1e-9);
  if (partial !== !!document.querySelector('input[name="rcv-rest"]')) _rcvRender();   // Hinweis Teillieferung ein/aus
}
function _rcvLink(i, v) {
  const l = _rcv.lines[i];
  l.link = v;
  if (_isRmLink(v) && !l.lots.length) l.lots = [{ qty: l.qty, lot: '' }];
  _rcvRender();
}
// Weitere Lot-Nr. (k fehlt) oder eine entfernen; die Mengen teilt man selbst auf
function _rcvLot(i, k) {
  const l = _rcv.lines[i];
  if (k == null) l.lots.push({ qty: 0, lot: '' });
  else { l.lots.splice(k, 1); if (l.lots.length === 1) l.lots[0].qty = l.qty; }
  _rcvRender();
}
async function confirmPoReceive() {
  const r = _rcv;
  if (!r) return;
  for (const l of r.lines) {
    if ((l.link === 'new_rm' || l.link === 'new_inv') && !l.name.trim()) return toast(_t('Name für den neuen Artikel fehlt: {desc}', { desc: l.item.description }), 'err');
    if (_isRmLink(l.link) && l.lots.length > 1 && Math.abs(l.lots.reduce((s, x) => s + (x.qty || 0), 0) - l.qty) > 1e-9)
      return toast(_t('Die Mengen der Lots ergeben nicht die erhaltene Menge: {desc}', { desc: l.item.description }), 'err');
  }
  const lines = r.lines.map(l => {
    const [t, id] = l.link.split(':');
    const link = l.locked ? { type: 'keep' }
      : l.link === 'new_rm' ? { type: 'new_rm', name: l.name.trim(), material_type: l.material_type.trim(), color: l.color.trim() }
      : l.link === 'new_inv' ? { type: 'new_inv', name: l.name.trim(), category: l.category }
      : l.link === 'none' ? { type: 'none' } : { type: t, id: Number(id) };
    return { id: l.id, qty: l.qty, link, lots: _isRmLink(l.link) ? l.lots : [],
      update_price: !!_rcvPriceChange(l) && l.update_price !== false && l.qty > 0 };
  });
  // Bilder: Original oder komprimiert — abgebrochen bleibt der Dialog offen
  const files = await prepareImageUploads(document.getElementById('rcv-files')?.files);
  if (!files) return;
  let po;
  try { po = await api(`/api/purchase-orders/${r.po.id}/receive`, 'POST', { delivery_note: r.ls, complete: r.complete, lines }); }
  catch { return; }   // api() meldet den Fehler, der Dialog bleibt offen
  // Lieferschein als Beleg zur Bestellung
  for (const f of files) {
    const fd = new FormData(); fd.append('file', f);
    try { await apiForm(`/api/purchase-orders/${r.po.id}/files`, fd); } catch {}
  }
  _hideDynModal();
  _rcv = null;
  toast(po.status === 'RECEIVED' ? _t('Wareneingang gebucht — Bestellung erhalten') : _t('Teillieferung gebucht — der Rest bleibt offen'), 'ok');
  await renderPurchasing();
  openPoDetail(po.id);
  loadStats();
}

async function deletePo(id) {
  if (!confirm(_t('Bestellung löschen?'))) return;
  await api(`/api/purchase-orders/${id}`, 'DELETE');
  toast(_t('Gelöscht'), 'ok');
  closeDetail();
  renderPurchasing();
  loadStats();
}

// ── LIEFERANTEN ───────────────────────────────────────────────
// Gleiche Darstellung wie Kunden (siehe GESCHÄFTSPARTNER in 05-erp-views.js)
const _PO_GROUPS = [
  [_t('Entwurf'), ['DRAFT']],
  [_t('Bestellt'), ['ORDERED']],
  [_t('Erhalten'), ['RECEIVED']],
  [_t('Storniert'), ['CANCELLED']],
];
const _PO_OPEN_STATUSES = ['DRAFT', 'ORDERED'];

_registerPartnerKind('supplier', {
  prefsKey: 'supplier_view',
  noun: [_t('Lieferant'), _t('Lieferanten')],
  rows: () => state.suppliers || [],
  detailId: () => state.supplierDetailId,
  openFn: 'openSupplierDetail',
  render: () => renderPurchasing(),
  header: () => setLeftHeader(_purchasingTitle(), _purchasingActions()),
  searchHint: _t('Suchen nach Name, Kontaktperson, Ort, E-Mail…'),
  searchFields: s => [s.name, s.number, s.contact_person, s.email, s.phone, s.website, s.street, s.postal_code, s.city, s.country, s.address, s.notes],
  filters: [['', _t('Alle Lieferanten')], ['open', _t('Mit offenen Bestellungen')], ['none', _t('Ohne Bestellungen')]],
  show: { open: s => s.open_po_count > 0, none: s => !s.po_count },
  sorts: [['name', _t('Name A–Z')], ['recent', _t('Zuletzt aktiv')], ['value', _t('Bestellvolumen')], ['number', _t('Nummer')]],
  value: s => s.volume,
  valueLabel: _t('Volumen'),
  valueTitle: _t('Bestellvolumen aus bestellten und erhaltenen Bestellungen'),
  card: (s, short) => {
    const open = s.open_po_count || 0, inv = s.inventory_count || 0;
    return {
      contact: [s.contact_person && `<span title="${_t('Kontaktperson')}">👤 ${esc(s.contact_person)}</span>`,
        s.email && _mailLink(s.email), s.phone && _telLink(s.phone), s.website && _webLink(s.website)].filter(Boolean),
      pills: (open ? _pill('amber', short ? open : _t(open === 1 ? '1 offene Bestellung' : '{n} offene Bestellungen', { n: open }),
                _t('Entwurf oder bestellt, noch nicht erhalten')) : '')
           + (inv && !short ? _pill('', _t('{n} Lagerartikel', { n: inv }), _t('Lagerartikel mit diesem Lieferanten')) : ''),
      meta: s.po_count
        ? _t(s.po_count === 1 ? '1 Bestellung' : '{n} Bestellungen', { n: s.po_count }) + (s.last_activity ? ' · ' + _t('zuletzt {date}', { date: fmtD(s.last_activity) }) : '')
        : _t('Noch keine Bestellungen'),
      value: s.volume,
      quick: { label: _t('+ Bestellung'), title: _t('Neue Bestellung bei diesem Lieferanten'), onclick: `openPoModal(null,{supplierId:${s.id}})` },
    };
  },
});

function _renderSupplierTab() {
  if (!(state.suppliers || []).length) {
    setLeftBody(`<div class="empty"><div class="empty-icon">🏭</div><div class="empty-text">${_t('Noch keine Lieferanten')}</div>
      <button class="btn btn-primary btn-sm" style="margin-top:12px" onclick="openSupplierModal()">${_t('+ Ersten Lieferanten anlegen')}</button></div>`);
    return;
  }
  setLeftBody(_partnerBody('supplier'));
  _renderPartnerRows('supplier');
}

// Aus dem Lieferanten direkt in die Bestellung springen
async function _openPoFromSupplier(id) {
  _setPurchasingTab('orders', false);
  await renderPurchasing();
  openPoDetail(id);
}

function _poRowForSupplier(po) {
  const meta = [po.order_date ? fmtD(po.order_date) : '', po.expected_date ? 'erwartet ' + fmtD(po.expected_date) : '',
    po.notes ? esc(po.notes.split('\n')[0]) : ''].filter(Boolean).join(' · ');
  return _partnerDocRow(`_openPoFromSupplier(${po.id})`,
    `<span class="status ${PO_ST_CLS[po.status] || 'st-DFT'}">${PO_ST[po.status] || po.status}</span>`,
    po.number, meta || '—', po.total > 0 ? fmtCHF(po.total) : '—', po.item_count);
}

function _invRowForSupplier(i) {
  const low = i.min_qty != null && i.stock_qty <= i.min_qty;
  return `<div class="partner-row" onclick="gotoView('inventory').then(()=>openInventoryDetail(${i.id}))">
    <span class="status ${low ? 'st-OBS' : 'st-REL'}">${low ? _t('KNAPP') : _t('LAGER')}</span>
    <div style="min-width:0">
      <div class="partner-row-title">${esc(i.name)}</div>
      <div class="partner-row-meta">${[i.sku ? esc(i.sku) : '', i.category ? esc(_invCat(i.category)) : ''].filter(Boolean).join(' · ') || '—'}</div>
    </div>
    <div style="text-align:right">
      <div style="font-family:var(--mono);font-size:13px">${fmtN(i.stock_qty || 0, 1)} ${esc(_unit(i.unit))}</div>
      <div class="partner-row-meta">${i.price_per_unit != null ? fmtCHF(i.price_per_unit) + '/' + esc(_unit(i.unit)) : ''}</div>
    </div>
  </div>`;
}

async function _copySupplierAddress(id) {
  const s = (state.suppliers || []).find(x => x.id === id) || await api('/api/suppliers/' + id);
  copyText(_partnerAddressText(s), _t('Adresse kopiert'));
}

async function openSupplierDetail(id) {
  const s = await api('/api/suppliers/' + id);
  state.supplierDetailId = s.id;
  const pos = s.purchase_orders || [], inv = s.inventory_items || [];
  const open = pos.filter(p => _PO_OPEN_STATUSES.includes(p.status));
  const lastDate = pos.map(p => p.order_date || (p.created_at || '').slice(0, 10)).sort().pop();

  document.getElementById('dp-title').innerHTML = _partnerTitle(s);
  document.getElementById('dp-tabs').innerHTML = `
    <button class="tab active" onclick="switchTab(this,'sd-overview')">${_t('Übersicht')}</button>
    <button class="tab" onclick="switchTab(this,'sd-orders')">${_t('Bestellungen')}${_partnerTabCount(pos.length)}</button>
    <button class="tab" onclick="switchTab(this,'sd-inventory')">${_t('@tab:Lagerartikel')}${_partnerTabCount(inv.length)}</button>
    ${s.changelog ? `<button class="tab" onclick="switchTab(this,'sd-log')">${_t('Verlauf')}</button>` : ''}`;

  document.getElementById('dp-body').innerHTML = `
    <div id="sd-log" style="display:none">${renderChangelogList(s.changelog)}</div>
    <div id="sd-overview">
      <div class="partner-actions">
        <button class="btn btn-primary btn-sm" onclick="openPoModal(null,{supplierId:${s.id}})">${_t('+ Bestellung')}</button>
        <span style="flex:1"></span>
        <button class="btn btn-ghost btn-sm" onclick="openSupplierModal(${s.id})">${_t('✏️ Bearbeiten')}</button>
        <button class="btn btn-red btn-sm" onclick="deleteSupplier(${s.id})">${_t('🗑 Löschen')}</button>
      </div>
      ${_partnerKpis([
        [_t('Bestellvolumen'), s.volume > 0 ? fmtCHF(s.volume) : '—', _t('bestellt und erhalten'), s.volume > 0 ? 'var(--green)' : ''],
        [_t('Offene Bestellungen'), open.length, '', open.length ? 'var(--amber)' : ''],
        [_t('Lagerartikel'), inv.length, '', ''],
        [_t('Letzte Bestellung'), lastDate ? fmtD(lastDate) : '—', s.created_at ? _t('Lieferant seit {date}', { date: fmtD(s.created_at) }) : ''],
      ])}
      ${_partnerInfo(s, `_copySupplierAddress(${s.id})`,
        [[_t('Kontaktperson'), s.contact_person ? esc(s.contact_person) : '<span class="partner-muted">—</span>']],
        [[_t('Website'), s.website ? `<span style="color:var(--blue)">${_webLink(s.website, false)}</span>` : '<span class="partner-muted">—</span>']])}
      <div class="sep-label">${_t('Offene Bestellungen')}</div>
      ${open.length ? _partnerList(open.map(_poRowForSupplier))
        : _partnerEmpty(pos.length ? _t('Nichts offen — alle Bestellungen sind erhalten oder storniert.') : _t('Noch keine Bestellungen bei diesem Lieferanten.'))}
    </div>
    <div id="sd-orders" style="display:none">
      ${pos.length ? `<div class="partner-sum"><span>${_t(pos.length === 1 ? '1 Bestellung' : '{n} Bestellungen', { n: pos.length })}</span>
        <span>${_t('Volumen')} <b style="font-family:var(--mono);color:var(--t1)">${fmtCHF(s.volume || 0)}</b></span></div>
        ${_partnerGroups(_PO_GROUPS, pos, _poRowForSupplier)}`
        : _partnerEmpty(_t('Noch keine Bestellungen bei diesem Lieferanten.'))}
    </div>
    <div id="sd-inventory" style="display:none">
      ${inv.length ? _partnerList(inv.map(_invRowForSupplier)) : _partnerEmpty(_t('Keine Lagerartikel mit diesem Lieferanten.'))}
    </div>`;

  _markActiveRow(s.id);
  showDetail();
}

async function openSupplierModal(id) {
  const f = k => document.getElementById('sup-' + k);
  f('edit-id').value = id || '';
  const s = id ? await api('/api/suppliers/' + id) : {};
  f('modal-title').textContent = id ? _t('Lieferant bearbeiten') : _t('Neuer Lieferant');
  for (const [k, v] of [['name', s.name], ['contact', s.contact_person], ['phone', s.phone], ['email', s.email], ['website', s.website],
    ['street', s.street], ['plz', s.postal_code], ['city', s.city], ['notes', s.notes]]) f(k).value = v || '';
  // Land nur bei neuen Lieferanten vorbelegen — bei bestehenden gilt, was gespeichert ist
  f('country').value = id ? (s.country || '') : _t('Schweiz');
  // Frühere Freitext-Adresse anzeigen, solange sie nicht übernommen ist
  const legacy = id && s.address && !(s.street || s.postal_code || s.city);
  f('legacy').style.display = legacy ? '' : 'none';
  f('legacy-text').textContent = legacy ? s.address : '';
  openModal('supplierModal');
}

async function saveSupplier() {
  const v = k => document.getElementById('sup-' + k).value.trim();
  const id = v('edit-id');
  const body = {
    name: v('name'), contact_person: v('contact'), phone: v('phone'), email: v('email'), website: v('website'),
    street: v('street'), postal_code: v('plz'), city: v('city'), country: v('country'), notes: v('notes'),
  };
  if (!body.name) return toast(_t('Name eingeben'), 'err');
  const s = id
    ? await api('/api/suppliers/' + id, 'PUT', body)
    : await api('/api/suppliers', 'POST', body);
  toast(id ? _t('Gespeichert') : _t('Lieferant angelegt'), 'ok');
  closeModal('supplierModal');
  _setPurchasingTab('suppliers', false);
  await renderPurchasing();
  openSupplierDetail(s.id);
}

async function deleteSupplier(id) {
  const s = (state.suppliers || []).find(x => x.id === id);
  if (!confirm(_t('Lieferant {name} löschen?', { name: s ? s.number + ' ' + s.name : '' }) + '\n' + _t('Bestehende Bestellungen behalten den Namen.'))) return;
  await api('/api/suppliers/' + id, 'DELETE');
  toast(_t('Gelöscht'), 'ok');
  closeDetail();
  state.supplierDetailId = null;
  renderPurchasing();
}
