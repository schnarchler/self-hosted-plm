// 01-core.js — Grundzustand, Status-Helfer, Navigation, Init, Shortcuts, Browser-History
// Teil der aufgeteilten app.js; klassische Scripts mit gemeinsamem globalem Scope,
// Ladereihenfolge siehe index.html.
const API = '';
// Das Angebot ist die erste Phase eines Auftrags, kein eigener Datensatz mehr.
// DRAFT bleibt der Einstieg fuer Auftraege ohne vorheriges Angebot.
const ORDER_ST_MAP   = {QUOTE:'st-DFT',DRAFT:'st-DFT',CONFIRMED:'st-REV',DELIVERED:'st-REL',INVOICED:'st-ECO',DECLINED:'st-OBS',CANCELLED:'st-OBS'};
const ORDER_ST_LABEL = {QUOTE:_t('Angebot'),DRAFT:_t('Entwurf'),CONFIRMED:_t('Bestätigt'),DELIVERED:_t('Geliefert'),INVOICED:_t('Fakturiert'),DECLINED:_t('Abgelehnt'),CANCELLED:_t('Storniert')};
// Produktionsauftrag: geplant → in Produktion → hergestellt → geliefert (Codes wie bisher)
const DELIVERY_ST_MAP   = {DRAFT:'st-DFT',PRODUCTION:'st-REV',READY:'st-ECO',DELIVERED:'st-REL'};
const DELIVERY_ST_LABEL = {DRAFT:_t('Geplant'),PRODUCTION:_t('In Produktion'),READY:_t('Hergestellt'),DELIVERED:_t('Geliefert')};
// PLM-Status: das Kürzel steht im Badge, die Bezeichnung im Tooltip und im Detail
const PLM_ST_LABEL = {DFT:_t('Entwurf'),REV:_t('In Review'),REL:_t('Freigegeben'),ECO:_t('Änderung (ECO)'),OBS:_t('Veraltet')};
// Hinweise am Teil: [Feld, Bezeichnung, wo er erscheint, Platzhalter].
// Konstruktion und Fertigung sind intern — nur der Kundenhinweis steht auf
// dem Lieferschein. Darstellung überall gleich: _hintHtml unten.
const HINT_KINDS = [
  ['hint_design',     _t('Konstruktionshinweis'), _t('intern, nicht im Produktionsauftrag'),
    _t('z.B. Nicht für tragende Anwendungen')],
  ['hint_production', _t('Fertigungshinweis'),    _t('intern, im Produktionsauftrag'),
    _t('z.B. Nur mit PETG drucken, Stützstrukturen innen entfernen')],
  ['hint_customer',   _t('Kundenhinweis'),        _t('im Produktionsauftrag und auf dem Lieferschein'),
    _t('z.B. Max. 60 °C — nicht in der Spülmaschine reinigen')],
];
const itemHints = item => HINT_KINDS.filter(([k]) => item?.[k])
  .map(([k, label, where]) => ({ key: k, label, where, text: item[k] }));
// Ein Hinweis als Bezeichnung (rot) + Ort (grau) + Text — im Kasten am Teil
// und im Produktionsauftrag identisch
const _hintHtml = h => `<div>
    <div class="important-note-title">${h.label} <span class="important-note-sub">· ${h.where}</span></div>
    <div class="important-note-text">${esc(h.text)}</div>
  </div>`;
// Gewicht und Verkaufspreis gehören zur Revision (ein optimiertes Teil wiegt
// in der neuen Revision weniger). Ohne Revision oder ohne das Feld an der
// Revision gilt der Wert am Item — der spiegelt die aktive Revision.
const _revHas = (rev, k) => !!rev && Object.prototype.hasOwnProperty.call(rev, k);
function revPrice(item, rev) { return (_revHas(rev, 'default_price') ? rev.default_price : item.default_price) ?? null; }
// Summe der Verkaufspreise der Teile in der Stückliste (Teile ohne Preis zählen 0) —
// für Datenblatt, PDF und den Vergleich im Preisdialog
function bomPriceSum(bom) { return (bom || []).reduce((s, b) => s + (b.default_price != null ? b.default_price * b.quantity : 0), 0); }
// Beschreibung ebenso: jede Revision hat ihre eigene
function revDesc(item, rev) { return (_revHas(rev, 'item_description') && rev.item_description != null ? rev.item_description : item.description) || ''; }
function revWeight(item, rev) { return (_revHas(rev, 'weight_g') ? rev.weight_g : item.weight_g) ?? null; }
function revEffWeight(item, rev) { return (_revHas(rev, 'effective_weight_g') ? rev.effective_weight_g : item.effective_weight_g) ?? null; }
function revWeightTxt(item, rev) {
  const eff = revEffWeight(item, rev);
  if (eff === 0 && item.item_type === 'prt') return '0 g ' + _t('(Gewicht ignoriert, steht in der Baugruppe)');
  return eff != null
    ? fmtN(eff, 1) + ' g' + (revWeight(item, rev) == null && item.item_type === 'asm' ? ' ' + _t('(aus BOM)') : '')
    : null;
}
// Das Gewicht ändert sich nur in der offenen Revision: der neusten, solange sie
// nicht in Review, freigegeben, veraltet oder geliefert ist. Gibt null zurück,
// wenn änderbar, sonst den Grund (für den Tooltip).
function revWeightLock(item, rev) {
  if (!rev) return null;
  const latest = (item.revisions || [])[0];
  if (latest && latest.id !== rev.id) return _t('Gewicht nur in der aktuellen Revision rev{rev} änderbar', { rev: latest.rev });
  if (['REV', 'REL', 'ECO', 'OBS'].includes(rev.status)) return _t('Revision {status} — Gewicht gesperrt, Änderung in einer neuen Revision', { status: PLM_ST_LABEL[rev.status] || rev.status });
  if ((rev.delivered || []).length) return _t('Revision geliefert — Gewicht gesperrt, Änderung in einer neuen Revision');
  return null;
}
// Inhalt einer Revision (Dateien, Stückliste) ändern geht nur im Entwurf.
// Geliefert heisst fixiert: wie eine Freigabe gesperrt, auch im Entwurf.
// In Review ist ebenfalls gesperrt — geprüft wird, was eingereicht wurde.
function revLocked(rev) {
  return ['REV', 'REL', 'ECO', 'OBS'].includes(rev.status) || (rev.delivered || []).length > 0;
}
// Status in der Sprache der Belege (die Tabellen oben sind beim Laden schon in
// die Sprache der Oberfläche übersetzt)
const _ST_KEYS = {
  plm: { DFT: _k('Entwurf'), REV: _k('In Review'), REL: _k('Freigegeben'), ECO: _k('Änderung (ECO)'), OBS: _k('Veraltet') },
  delivery: { DRAFT: _k('Geplant'), PRODUCTION: _k('In Produktion'), READY: _k('Hergestellt'), DELIVERED: _k('Geliefert') },
  order: { QUOTE: _k('Angebot'), DRAFT: _k('Entwurf'), CONFIRMED: _k('Bestätigt'), DELIVERED: _k('Geliefert'),
    INVOICED: _k('Fakturiert'), DECLINED: _k('Abgelehnt'), CANCELLED: _k('Storniert') },
};
const _dSt = (type, s) => _ST_KEYS[type]?.[s] ? _d(_ST_KEYS[type][s]) : s;
// Statusbadge aus den zentralen Tabellen oben — damit überall dieselben Wörter stehen
function stBadge(type, status, style = '') {
  const m = type === 'order' ? ORDER_ST_MAP : DELIVERY_ST_MAP;
  const l = type === 'order' ? ORDER_ST_LABEL : DELIVERY_ST_LABEL;
  return `<span class="status ${m[status] || 'st-DFT'}"${style ? ` style="${style}"` : ''}>${l[status] || status}</span>`;
}

function _stSel(type, id, current) {
  const maps   = {order:ORDER_ST_MAP,   delivery:DELIVERY_ST_MAP  };
  const labels = {order:ORDER_ST_LABEL, delivery:DELIVERY_ST_LABEL};
  const m = maps[type]||{}; const l = labels[type]||{};
  const opts = Object.keys(m).map(s=>`<option value="${s}"${s===current?' selected':''}>${l[s]||s}</option>`).join('');
  return `<select class="status-sel ${m[current]||''}" title="${_t('Status ändern')}"
    onclick="event.stopPropagation()"
    onchange="setDocStatus('${type}',${id},this.value,this)">${opts}</select>`;
}
// Mit dem Auftrag geliefert: melden und den Materialabzug für jeden
// Produktionsauftrag der Reihe nach anbieten
function _afterOrderDelivered(list) {
  toast(list.length === 1 ? _t('Produktionsauftrag {number} ist mitgeliefert', { number: list[0].number })
    : _t('{n} Produktionsaufträge sind mitgeliefert', { n: list.length }), 'ok');
  if (typeof offerMaterialConsumptionQueue === 'function') offerMaterialConsumptionQueue(list.map(d => d.id));
}
async function setDocStatus(type, id, status, el) {
  const prevValue = el.value;
  const prevClass = el.className;
  try {
    const endpoint = type === 'delivery' ? 'deliveries' : type + 's';
    const r = await api(`/api/${endpoint}/${id}/status`, 'PUT', { status });
    const m = type==='order' ? ORDER_ST_MAP : DELIVERY_ST_MAP;
    el.className = 'status-sel ' + (m[status]||'');

    const arr = type==='order' ? state.orders : state.deliveries;
    const rec = arr.find(x => x.id === id);
    if (rec) rec.status = status;

    // Offenen Auftrag neu zeichnen: Ablauf oben, beim Fakturieren Rechnungsdatum und Fälligkeit
    if (type === 'order' && +document.getElementById('od-pay')?.dataset.order === id) {
      openOrderDetail(id);
      if (status === 'INVOICED' && state.view === 'orders') renderOrders();
    }
    // Auftrag geliefert: seine Produktionsaufträge sind mitgeliefert
    if (type === 'order' && r.deliveries_delivered?.length) _afterOrderDelivered(r.deliveries_delivered);
    if (type === 'order' && r.delivery_date) {
      if (rec) rec.delivery_date = r.delivery_date;
      const ddEl = document.getElementById('od-delivery-date');
      if (ddEl) ddEl.textContent = fmtD(r.delivery_date);
    }
    if (type === 'delivery') {
      if (r.delivery_date && rec) rec.delivery_date = r.delivery_date;
      // Detail neu laden (Lieferdatum, fixierte Revisionen) — im Auftrag
      // bleibt man im Tab „Produktion", statt in die Produktionsliste zu springen
      if (!refreshOrderProductionIfOpen()) openDeliveryDetail(id);
      // If all deliveries for an order are now delivered, reload orders list
      if (status === 'DELIVERED') { await renderOrders(); }
    }
    toast(_t('Status gespeichert'), 'ok');
    // Beim Abschliessen das verbrauchte Rohmaterial anbieten — mit Dialog,
    // damit Mengen und Lot vorher geprueft werden koennen.
    if (type === 'delivery' && status === 'DELIVERED') offerMaterialConsumption(id);
    loadStats();
  } catch {
    // Revert dropdown on failure
    el.value = prevValue;
    el.className = prevClass;
    toast(_t('Status konnte nicht gespeichert werden'), 'err');
  }
}
let state = { view: 'projects', projects: [], project: null, item: null, activeRevId: null, customers: [], orders: [], deliveries: [], searchResults: null, settings: {}, printers: [], nozzles: [], materialPresets: [], _psConfigLoaded: false, checkouts: [], slicer: null, cad: null };

// Laufende Version unten in der Navigation. Den Zustand zeigt allein der Punkt
// (_markUpdate); nicht committete Änderungen stehen nur im Tooltip.
// ZIP-Download: die Nummer kennt erst GitHub — bis dahin zeigt der Commit den Stand
async function loadVersion() {
  const el = document.getElementById('nav-ver');
  try {
    const v = state.version = await api('/api/version');
    const ohneNummer = v.source === 'zip' && v.version.split('.').length < 3;
    el.textContent = 'v' + v.version + (ohneNummer ? ' · ' + v.commit : '');
    el.dataset.title = [v.date ? _t('Stand {date}', { date: new Date(v.date).toLocaleDateString(LOCALE) }) : '', v.commit,
      v.source === 'zip' ? _t('ZIP-Download ohne Git') : '',
      v.dirty ? _t('mit Änderungen, die noch nicht committet sind') : ''].filter(Boolean).join(' · ');
    _markUpdate();
  } catch {}
}

// Punkt an der Version: blau = Update verfügbar (Klick öffnet den Dialog),
// grün = aktuell, grau = Stand unbekannt (offline, Remote nicht erreichbar,
// Prüfung nicht möglich — der Grund steht im Tooltip). Grün nur, wenn das
// Remote wirklich erreicht wurde. Vor der ersten Prüfung kein Punkt.
function _markUpdate() {
  const el = document.getElementById('nav-ver'), u = state.update;
  if (!el) return;
  const on = !!u?.available, current = !on && !!u?.fetched, unknown = !!u && !on && !current;
  el.classList.toggle('has-update', on);
  el.classList.toggle('up-to-date', current);
  el.classList.toggle('update-unknown', unknown);
  el.title = [on ? _t(u.behind === 1 ? 'Update: Version {v} verfügbar (1 neuer Commit)' : 'Update: Version {v} verfügbar ({n} neue Commits)', { v: u.version, n: u.behind })
    : current ? _t('Aktuelle Version — nichts Neueres auf {upstream}', { upstream: u.upstream })
    : u?.error ? _t('Update-Prüfung nicht möglich: {error}', { error: u.error }) : '',
    el.dataset.title || '', _t('Klicken: jetzt nach Updates suchen')].filter(Boolean).join('\n');
}

// Neuere Commits auf dem Git-Remote: kein Dialog beim Öffnen, nur der Punkt
// an der Version (und die Zeile im Launcher). Im Betrieb wird regelmässig
// nachgeprüft. Weiterarbeiten mit der laufenden Version geht immer.
const UPDATE_CHECK_MS = 30 * 60 * 1000;
async function checkUpdate(fresh = false) {
  try { state.update = await api('/api/update' + (fresh ? '?fresh=1' : '')); } catch { return false; }
  // ZIP-Download: erst die Prüfung bei GitHub kennt die Versionsnummer
  if (state.update.download) await loadVersion();
  else _markUpdate();
  return true;
}

// Klick auf die Version: jedes Mal frisch beim Remote nachfragen. Mit Update
// öffnet sich der Dialog, sonst sagt eine Meldung, wie es steht.
let _updateChecking = false;
async function checkUpdateNow() {
  const el = document.getElementById('nav-ver');
  if (_updateChecking) return;
  _updateChecking = true;
  el?.classList.add('update-checking');
  let ok;
  try { ok = await checkUpdate(true); }
  finally { _updateChecking = false; el?.classList.remove('update-checking'); }
  const u = state.update;
  if (!ok || !u) return toast(_t('Update-Prüfung fehlgeschlagen — PLM nicht erreichbar'), 'err');
  if (u.available) return showUpdateDialog();
  if (u.fetched) return toast(_t('Aktuell — v{v} ist die neuste Version', { v: state.version?.version || '' }), 'ok');
  toast(_t('Update-Prüfung nicht möglich') + (u.error ? ': ' + u.error : ''), 'warn');
}

function showUpdateDialog() {
  const u = state.update;
  if (!u?.available) return;
  const more = u.behind - u.commits.length;
  _showDynModal(`<div class="modal" style="max-width:580px;width:95vw">
    <div class="modal-head"><div class="modal-title" style="color:var(--blue)">${_t('Neue Version verfügbar: v{v}', { v: esc(u.version) })}</div></div>
    <div class="modal-body" style="display:flex;flex-direction:column;gap:12px;font-size:13px;color:var(--t2)">
      <div>${_t(u.behind === 1 ? 'Auf {upstream} gibt es einen neuen Commit seit dem laufenden Stand:' : 'Auf {upstream} gibt es {n} neue Commits seit dem laufenden Stand:',
        { upstream: `<span style="font-family:var(--mono)">${esc(u.upstream)}</span>`, n: u.behind })}</div>
      <div style="display:flex;flex-direction:column;gap:5px;max-height:240px;overflow-y:auto">
        ${u.commits.map(c => `<div style="display:flex;gap:10px;align-items:baseline">
          <span style="font-family:var(--mono);font-size:12px;color:var(--blue);flex-shrink:0">${esc(c.commit)}</span>
          <span style="flex:1;min-width:0">${esc(c.subject)}</span>
          <span style="font-family:var(--mono);font-size:11px;color:var(--t4);flex-shrink:0">${c.date ? new Date(c.date).toLocaleDateString(LOCALE) : ''}</span>
        </div>`).join('')}
        ${more > 0 ? `<div style="color:var(--t4)">${_t('… und {n} weitere', { n: more })}</div>` : ''}
      </div>
      <div style="color:var(--t3);line-height:1.6">${u.installable
        ? _t('„Jetzt installieren" lädt den neuen Stand herunter und startet PLM neu — das dauert meist nur ein paar Sekunden.')
          + ' ' + _t('Daten und {file} bleiben dabei erhalten.', { file: '<code style="font-family:var(--mono)">plm.config</code>' })
        : u.download
        ? _t('Zum Aktualisieren PLM beenden, die {link} herunterladen, den Inhalt des entpackten Ordners über den bisherigen PLM-Ordner kopieren (Dateien ersetzen) und neu starten.',
            { link: `<a href="${esc(u.download)}" target="_blank" rel="noopener noreferrer">${_t('neue Version als ZIP')}</a>` })
          + ' ' + _t('Daten und {file} bleiben dabei erhalten.', { file: '<code style="font-family:var(--mono)">plm.config</code>' })
        : _t('Zum Aktualisieren PLM beenden, im PLM-Ordner {cmd} ausführen und neu starten.', { cmd: '<code style="font-family:var(--mono)">git pull</code>' })}
        ${_t('Bis dahin läuft die bisherige Version ganz normal weiter.')}</div>
      ${!u.installable && !u.local ? `<div style="color:var(--t4)">${_t('Installieren geht nur auf dem PC, auf dem das PLM läuft.')}</div>` : ''}
      ${u.fetched ? '' : `<div style="color:var(--t4)">${_t('Das Remote war gerade nicht erreichbar — Stand vom letzten Abruf.')}</div>`}
      <div id="upd-msg" style="display:none;line-height:1.6"></div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal();shutdownServer()">${_t('PLM beenden')}</button>
      <button class="btn ${u.installable ? 'btn-ghost' : 'btn-primary'}" onclick="_hideDynModal()">${_t('Mit dieser Version weiterfahren')}</button>
      ${u.installable ? `<button class="btn btn-primary" id="upd-install" onclick="installUpdate()">${_t('Jetzt installieren')}</button>` : ''}
    </div>
  </div>`);
}

// Update installieren: Der Server holt den neuen Stand und startet neu. Die
// Seite wartet, bis der neue Stand antwortet, und lädt sich dann neu.
async function installUpdate() {
  const msg = document.getElementById('upd-msg');
  const show = (text, color) => { msg.style.display = ''; msg.style.color = color; msg.textContent = text; };
  document.querySelectorAll('.modal-foot .btn').forEach(b => { b.disabled = true; });
  show(_t('Update wird heruntergeladen und installiert …'), 'var(--blue)');
  const old = state.version?.commit;
  try {
    await api('/api/update/install', 'POST', {});
  } catch (e) {
    show(_t('Update fehlgeschlagen: {error} — die bisherige Version läuft weiter.', { error: e.message }), 'var(--red)');
    document.querySelectorAll('.modal-foot .btn').forEach(b => { b.disabled = false; });
    return;
  }
  show(_t('Installiert — PLM startet neu …'), 'var(--blue)');
  for (let i = 0; i < 90; i++) {
    await new Promise(r => setTimeout(r, 1000));
    try {
      const v = await (await fetch(API + '/api/version', { cache: 'no-store' })).json();
      if (v.commit && v.commit !== old) return location.reload();
    } catch {}   // während des Neustarts antwortet niemand
  }
  show(_t('PLM hat nicht neu gestartet. Bitte beenden und von Hand starten — der neue Stand ist bereits installiert.'), 'var(--amber)');
  document.querySelectorAll('.modal-foot .btn').forEach(b => { b.disabled = false; });
}

// CAD-Knopf oben: sichtbar, sobald in plm.config ein Programm eingetragen ist
async function loadCadStatus() {
  try { state.cad = await api('/api/cad'); } catch { state.cad = null; }
  const btn = document.getElementById('tb-cad-btn');
  if (!btn) return;
  const c = state.cad;
  const why = !c?.configured ? '' : !c.local ? _t('Nur auf dem PC möglich, auf dem das PLM läuft')
    : !c.found ? _t('CAD-Programm nicht gefunden: {where}', { where: c.where }) : '';
  btn.style.display = c?.configured ? '' : 'none';
  btn.disabled = !!why;
  btn.title = why || _t('CAD-Programm starten');
}

// Für „Im Slicer öffnen": gewählter Slicer, ob installiert, ob dieser PC
async function loadSlicerStatus() {
  try { state.slicer = await api('/api/slicers'); } catch { state.slicer = null; }
}

async function loadCheckouts() {
  try {
    state.checkouts = await api('/api/checkout/list');
    // Auf anderen PCs ausgecheckt (Vermerk in der Datenbank)
    state.checkoutsElsewhere = await api('/api/checkout/elsewhere').catch(() => []);
    await _scanCheckoutFolder();
    _updateCheckoutBadge();
  } catch {}
}

let _scanResult = { item_files: [], root_files: [] };

async function _scanCheckoutFolder() {
  try {
    _scanResult = await api('/api/checkout/scan');
  } catch { _scanResult = { item_files: [], root_files: [] }; }
}

function _scanNewCount() {
  return _scanResult.item_files.reduce((s, g) => s + g.new_files.length, 0) + _scanResult.root_files.length;
}

function _updateCheckoutBadge() {
  const total = state.checkouts.reduce((s, c) => s + (c.files?.length || 0), 0);
  const newCount = _scanNewCount();
  const btn = document.getElementById('tb-checkout-btn');
  if (!btn) return;
  let badges = '';
  if (total > 0) badges += `<span style="background:var(--teal);color:var(--bg0);border-radius:8px;font-family:var(--mono);font-size:11px;padding:1px 6px;margin-left:3px">${total}</span>`;
  if (newCount > 0) badges += `<span style="background:var(--amber);color:var(--bg0);border-radius:8px;font-family:var(--mono);font-size:11px;padding:1px 6px;margin-left:3px">+${newCount} ${_t('neu')}</span>`;
  btn.innerHTML = `⬆ Checkouts${badges}`;
  btn.style.color = newCount > 0 ? 'var(--amber)' : total > 0 ? 'var(--teal)' : '';
  btn.style.borderColor = newCount > 0 ? 'var(--amber-line)' : total > 0 ? 'var(--teal-line)' : '';
}

// Nur http/https sind als Link sicher. Gespeicherte Werte wie
// "javascript:…" oder "data:…" wuerden sonst beim Klick ausgefuehrt.
// Gibt bei sicheren URLs den Hostnamen zurueck, sonst null.
function safeLinkHost(url) {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.hostname.replace(/^www\./, '');
  } catch { return null; }
}

function fmtN(v, dec = 2) {
  const n = parseFloat(v) || 0;
  const [intPart, decPart] = n.toFixed(dec).split('.');
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, "'") + (decPart !== undefined ? '.' + decPart : '');
}
function rnd5(v) { return Math.floor((parseFloat(v) || 0) * 20) / 20; }
// Beträge auf den Rappen genau — Preise, Kosten, Summen. Unter 1 Franken bei
// Bedarf bis 4 Stellen (Kleinteile: 0.035), sonst 2.
function fmtCHF(v) {
  const n = parseFloat(v) || 0;
  if (Math.abs(n) < 1 && Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) return 'CHF ' + n.toFixed(4).replace(/0{1,2}$/, '');
  return 'CHF ' + fmtN(n);
}
// Zu bezahlender Rechnungsbetrag (Gesamttotal von Rechnung und Auftrag): auf 5 Rappen
function fmtPay(v) { return 'CHF ' + fmtN(rnd5(v)); }

// Druckparameter einer Revision: eine Tabelle für Datenblatt und
// Revisionsvergleich, damit beide dieselben Wörter und Einheiten zeigen.
// Die ersten zwölf erscheinen im Datenblatt.
const PRINT_PARAMS = [
  ['nozzle',                _k('Düse'),            v => v + ' mm'],
  ['layer_height',          _k('Schichthöhe'),     v => fmtN(v, 2) + ' mm'],
  ['material',              _k('Material')],
  ['infill',                _k('Füllung'),         v => v + ' %'],
  ['infill_pattern',        _k('Füllmuster'),      (v, tr) => fmtInfillPattern(v, tr)],
  ['supports',              _k('Stützen'),         (v, tr) => Number(v) ? tr(_k('ja')) : tr(_k('nein'))],
  ['print_temp',            _k('Düsentemperatur'), v => v + ' °C'],
  ['bed_temp',              _k('Betttemperatur'),  v => v + ' °C'],
  ['printer',               _k('Drucker')],
  ['part_weight',           _k('Teilgewicht'),     v => fmtN(v, 1) + ' g'],
  ['filament_weight_total', _k('Filamentgewicht'), v => fmtN(v, 1) + ' g'],
  ['print_duration',        _k('Druckdauer'),      v => _fmtHours(v)],
  ['filament_price_kg',     _k('Filamentpreis'),   v => fmtN(v, 2) + ' CHF/kg'],
  ['printer_cost_hr',       _k('Druckerkosten'),   v => fmtN(v, 2) + ' CHF/h'],
  ['raw_material_id',       _k('Rohmaterial')],
  ['notes',                 _k('Notizen')],
];
// tr: _t für die Oberfläche, _d für Belege
function printParamLabel(key, tr = _t) { const l = PRINT_PARAMS.find(p => p[0] === key)?.[1]; return l ? tr(l) : key; }
// Aussenmasse einer STL, vom Server als [x, y, z] in mm → "42.0 × 42.0 × 6.5 mm"
function fmtDims(d) { return Array.isArray(d) ? d.map(v => fmtN(v, 1)).join(' × ') + ' mm' : null; }
// STL-Dateien einer Revision mit Aussenmassen, Reihenfolge wie die 3D-Vorschau
function revDims(rev) {
  return (rev?.datasets || []).filter(d => Array.isArray(d.dims))
    .map(d => ({ name: d.original_name, txt: fmtDims(d.dims) }));
}
function fmtPrintParam(key, v, tr = _t) {
  if (v === null || v === undefined || v === '') return null;
  const f = PRINT_PARAMS.find(p => p[0] === key)?.[2];
  return f ? f(v, tr) : String(v);
}

// Füllmuster: Schlüssel aus PrusaSlicer, Orca und Bambu → Name wie im Slicer.
// Bambu und Orca nennen „Geradlinig“ intern zig-zag. Unbekannte bleiben, wie sie sind.
const INFILL_PATTERNS = {
  rectilinear: _k('Geradlinig'), 'zig-zag': _k('Geradlinig'), alignedrectilinear: _k('Geradlinig ausgerichtet'),
  grid: _k('Gitter'), triangles: _k('Dreiecke'), stars: _k('Sterne'), 'tri-hexagon': 'Tri-Hexagon',
  cubic: _k('Kubisch'), adaptivecubic: _k('Adaptiv kubisch'), supportcubic: _k('Stützkubisch'), quartercubic: _k('Viertelkubisch'),
  line: _k('Linie'), concentric: _k('Konzentrisch'), honeycomb: _k('Bienenwabe'), '3dhoneycomb': _k('3D-Bienenwabe'),
  gyroid: 'Gyroid', hilbertcurve: _k('Hilbertkurve'), archimedeanchords: _k('Archimedische Akkorde'),
  octagramspiral: _k('Oktagramm-Spirale'), lightning: _k('Blitz'), crosshatch: _k('Kreuzschraffur'),
};
function fmtInfillPattern(v, tr = _t) {
  const s = String(v).trim();
  const known = INFILL_PATTERNS[s.toLowerCase()];
  return known ? tr(known) : s.charAt(0).toUpperCase() + s.slice(1);
}

// ── ITEM TYPE ICONS ───────────────────────────────────────────
const _SVG_ASM = '📦';
const _SVG_PRT = '🔩';
const _SVG_DOC = '📄';
function _itemSvg(t)   { return t==="asm" ? _SVG_ASM : t==="doc" ? _SVG_DOC : _SVG_PRT; }
// Zeilen mit Vorschaubild beim Überfahren (siehe 08-ui-api.js): thumb_id vom
// Server — gezeichnete STL, Bild aus der 3MF oder hochgeladenes Bild
const _thumbAttr = thumbId => thumbId ? ` data-thumb="${Number(thumbId)}"` : '';
// Virtuelle Baugruppe (Phantom): kleiner Vermerk neben Nummer oder Name
function _phantomTag(x) {
  return x?.phantom ? `<span class="phantom-tag" title="${_t('Virtuelle Baugruppe — ordnet nur die Stückliste, wird nicht gefertigt oder geliefert, kein Kurzcode')}">${_t('virtuell')}</span>` : '';
}
function _itemChip(t, sz=20) { return `<span style="font-size:${Math.round(sz*0.75)}px;line-height:1;flex-shrink:0">${_itemSvg(t)}</span>`; }

function _classColor(cls) {
  const list = getClassifications();
  const entry = list.find(c => c.name === cls);
  const hex = entry?.color || '#9aa3b2';
  return [hex, hex + '20'];
}
// Frei gewählte Farben (Klassifizierung, Projekt) sind für dunkle Flächen gedacht.
// Als Schrift im hellen Design abdunkeln, sonst ist Pastell auf Weiss kaum lesbar.
function _ink(color) {
  return document.documentElement.dataset.theme === 'hell' ? `color-mix(in srgb, ${color} 55%, #000)` : color;
}
function _classChip(cls, size) {
  if (!cls) return '';
  const [color, bg] = _classColor(cls);
  const fs = size || 11;
  return `<span style="font-family:var(--mono);font-size:${fs}px;padding:1px 5px;border-radius:3px;background:${bg};color:${_ink(color)};flex-shrink:0">${esc(cls)}</span>`;
}

// ── INIT ──────────────────────────────────────────────────────
// ── RECENTLY VIEWED ───────────────────────────────────────────
const _MAX_RECENT = 8;
// Einträge vom Typ 'quote' stammen aus dem früheren, eigenen Angebotsmodul
let _recentItems = JSON.parse(localStorage.getItem('plm_recent') || '[]').filter(r => r.type !== 'quote');

function _trackRecent(type, id, label, sub, itemType) {
  _recentItems = _recentItems.filter(r => !(r.type === type && r.id === id));
  _recentItems.unshift({ type, id, label, sub, itemType, ts: Date.now() });
  if (_recentItems.length > _MAX_RECENT) _recentItems = _recentItems.slice(0, _MAX_RECENT);
  localStorage.setItem('plm_recent', JSON.stringify(_recentItems));
  _renderRecent();
}

function _renderRecent() {
  const el = document.getElementById('nav-recent');
  if (!el) return;
  if (!_recentItems.length) { el.style.display = 'none'; return; }
  el.style.display = '';
  // Eingeklappt: nur die Überschrift — spart Zeilen im Menü (pro Browser gemerkt)
  const closed = localStorage.getItem('plm_recent_closed') === '1';
  const list = document.getElementById('nav-recent-list');
  list.hidden = closed;
  const arrow = document.getElementById('nav-recent-arrow');
  if (arrow) arrow.textContent = closed ? '▸' : '▾';
  list.innerHTML = _recentItems.map(r => {
    const icon = r.type === 'order' ? '📋' : r.type === 'delivery' ? '🚚' : r.type === 'customer' ? '👤' : r.type === 'project' ? '📁' : r.itemType ? _itemSvg(r.itemType) : '🔩';
    return `<button class="nav-item" style="font-size:13px;padding:4px 12px 4px 16px;gap:6px" onclick="_openRecent(${JSON.stringify(r).replace(/"/g,'&quot;')})">
      <span style="font-size:13px;flex-shrink:0">${icon}</span>
      <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:left">${esc(r.label)}</span>
      ${r.sub ? `<span style="font-size:13px;color:var(--t4);flex-shrink:0;font-family:var(--mono)">${esc(r.sub)}</span>` : ''}
    </button>`;
  }).join('');
}

function _toggleRecent() {
  try { localStorage.setItem('plm_recent_closed', localStorage.getItem('plm_recent_closed') === '1' ? '0' : '1'); } catch {}
  _renderRecent();
}

function _openRecent(r) {
  if (r.type === 'order') { gotoView('orders'); openOrderDetail(r.id); }
  else if (r.type === 'delivery') { gotoView('deliveries'); openDeliveryDetail(r.id); }
  else if (r.type === 'customer') { gotoView('customers'); openCustomerDetail(r.id); }
  else if (r.type === 'project') { gotoView('projects'); openProject(r.id); }
  else if (r.type === 'item') { gotoPlmItem(r.id); }
}

// ── KEYBOARD SHORTCUTS ────────────────────────────────────────
document.addEventListener('keydown', e => {
  // Ctrl+K / Cmd+K → focus search
  if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
    e.preventDefault();
    const s = document.getElementById('globalSearch');
    if (s) { s.focus(); s.select(); }
    return;
  }
  // F1 → Hilfe zur aktuellen Ansicht
  if (e.key === 'F1') { e.preventDefault(); openHelp(); return; }
  // Escape → close modal or detail panel
  if (e.key === 'Escape') {
    const dyn = document.getElementById('dynModal');
    if (dyn) { _hideDynModal(); return; }
    const openModal = document.querySelector('.overlay.open');
    if (openModal) { openModal.classList.remove('open'); return; }
    const detail = document.getElementById('detail-panel');
    if (detail && !detail.classList.contains('hidden')) { closeDetail(); return; }
  }
});

// ── BROWSER HISTORY ───────────────────────────────────────────
let _historyBlocked = false;

function _pushHistory(state) {
  if (_historyBlocked) return;
  history.pushState(state, '');
}

window.addEventListener('popstate', e => {
  if (!e.state) { gotoView('dashboard'); return; }
  _historyBlocked = true;
  const s = e.state;
  if (s.view) gotoView(s.view).then(() => {
    if (s.detailType === 'order') openOrderDetail(s.detailId);
    else if (s.detailType === 'delivery') openDeliveryDetail(s.detailId);
    else if (s.detailType === 'customer') openCustomerDetail(s.detailId);
    else if (s.detailType === 'project') openProject(s.detailId);
    else if (s.detailType === 'item') gotoPlmItem(s.detailId);
  }).finally(() => { _historyBlocked = false; });
  else _historyBlocked = false;
});

function _applyFontScale(scale) {
  document.documentElement.style.zoom = scale || state.settings?.font_scale || '1';
}
async function setFontScale(scale) {
  _applyFontScale(scale);
  document.querySelectorAll('.fs-preset-btn').forEach(b => {
    b.classList.toggle('btn-primary', b.dataset.scale === String(scale));
    b.classList.toggle('btn-ghost',   b.dataset.scale !== String(scale));
  });
  await api('/api/settings', 'PUT', { font_scale: scale });
  state.settings = await api('/api/settings');
}

// Ansichts-Einstellungen (Liste/Kacheln, Sortierung, Reiter …) liegen auf dem Server
// wie die Schriftgrösse: Der Browser vergisst sie, sobald das PLM nach einem
// Neustart einen anderen Port bekommt.
const _pref = (key, def) => state.settings?.[key] || def;
function _setPref(key, v) {
  if (_pref(key) === v) return;
  state.settings = { ...state.settings, [key]: v };
  api('/api/settings', 'PUT', { [key]: v }).catch(() => {});
}

// Design: '' = Standard, sonst Name eines :root[data-theme=…]-Blocks in styles.css.
// Massgebend ist der Server; die Kopie im Browser liest index.html schon vor dem
// ersten Zeichnen, damit nicht kurz das Standard-Design aufblitzt.
function _applyTheme(theme) {
  const t = theme ?? state.settings?.theme ?? '';
  if (t) document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
  try { localStorage.setItem('plm.theme', t); } catch {}
}
async function setTheme(theme) {
  _applyTheme(theme);
  document.querySelectorAll('.theme-preset-btn').forEach(b => {
    b.classList.toggle('btn-primary', b.dataset.theme === theme);
    b.classList.toggle('btn-ghost',   b.dataset.theme !== theme);
  });
  await api('/api/settings', 'PUT', { theme });
  state.settings = await api('/api/settings');
}

window.addEventListener('DOMContentLoaded', async () => {
  state.settings = await api('/api/settings').catch(() => ({}));
  _syncLang();
  _applyFontScale();
  _applyTheme();
  loadVersion();
  // Aus dem Launcher über „Update installieren“ geöffnet (/?update)
  const updateFromLauncher = new URLSearchParams(location.search).has('update');
  const updateChecked = checkUpdate();
  setInterval(checkUpdate, UPDATE_CHECK_MS);
  loadCadStatus();
  history.replaceState({ view: 'dashboard' }, '', location.pathname);
  gotoView('dashboard');
  loadStats();
  loadCheckouts();
  loadSlicerStatus();
  // Ab zwei Personen: beim Öffnen fragen, wer dran ist
  // Den Update-Dialog erst danach, sonst läge er unter der Auswahl
  loadSession().then(async s => {
    if (s?.mode === 'team' && !s.user) await askWhoIsThere('select');
    loadTimer();   // laufende Stoppuhr dieser Person
    if (updateFromLauncher && await updateChecked) showUpdateDialog();
    else checkTimeReminder();   // gearbeitet, aber keine Zeit erfasst?
  });
  _renderRecent();
  setupUploadDrag();
  api('/api/data-path').then(d => { if (!d.configured) _showFirstRunModal('', d.config_file); }).catch(() => {});
  document.addEventListener('click', e => {
    const res = document.getElementById('li-plm-results');
    if (res && !e.target.closest('#li-plm-results') && e.target.id !== 'li-plm-search') res.style.display = 'none';
    const res2 = document.getElementById('dim-plm-results');
    if (res2 && !e.target.closest('#dim-plm-results') && e.target.id !== 'dim-plm-search') res2.style.display = 'none';
  });
});

// ── VIEWS ─────────────────────────────────────────────────────
async function gotoView(v) {
  state.prevView = state.view;
  state.view = v;
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  // Manche Ansichten sind Tabs unter einem anderen Menüpunkt (NAV_OF_VIEW)
  const ni = document.getElementById('ni-' + (NAV_OF_VIEW[v] || v));
  if (ni) ni.classList.add('active');
  closeDetail();
  _pushHistory({ view: v });

  if (v === 'projects') await renderProjectsList();
  else if (v === 'parts') await renderPartsList();
  else if (v === 'dashboard') await renderDashboard();
  else if (v === 'customers') await renderCustomers();
  else if (v === 'orders') await renderOrders();
  else if (v === 'deliveries') await renderDeliveries();
  else if (v === 'changelog') await renderChangelog();
  else if (v === 'erplog') await renderChangelog('erp');
  else if (v === 'settings') await renderSettings();
  else if (v === 'fileindex') await renderFileIndex();
  else if (v === 'search') renderSearchView();
  else if (v === 'profit') await renderProfitOverview();
  else if (v === 'designplan') await renderDesignPlan();
  else if (v === 'inventory') await renderInventory();
  else if (v === 'rawmaterials') await renderRawMaterials();
  else if (v === 'normteile') await renderNormteile();
  else if (v === 'ecr') await renderEcrList();
  else if (v === 'purchasing') await renderPurchasing();
  else if (v === 'kpi') await renderKpi();
  else if (v === 'help') await renderHelp();
}

// Such-Dropdowns (id="…-results", position:absolute) in Dialogen: .modal
// scrollt (overflow-y:auto) und würde sie abschneiden. Beim Einblenden
// werden sie deshalb fixed über dem Eingabefeld platziert — bei wenig Platz
// unten öffnen sie nach oben.
(() => {
  const floated = new Set();
  // data-max-h markiert ein einmal umgesetztes Dropdown (auch nach Ausblenden)
  const place = el => {
    const anchor = el.parentElement.getBoundingClientRect();
    if (!el.dataset.maxH) el.dataset.maxH = parseInt(el.style.maxHeight) || 220;
    const want = +el.dataset.maxH;
    const below = window.innerHeight - anchor.bottom - 8;
    const above = anchor.top - 8;
    const up = below < Math.min(want, 150) && above > below;
    Object.assign(el.style, {
      position: 'fixed', zIndex: '1000',
      left: anchor.left + 'px', width: anchor.width + 'px', right: 'auto',
      top: up ? 'auto' : anchor.bottom + 2 + 'px',
      bottom: up ? window.innerHeight - anchor.top + 2 + 'px' : 'auto',
      maxHeight: Math.max(80, Math.min(want, up ? above : below)) + 'px',
    });
  };
  const check = el => {
    if (!el.id?.endsWith('-results') || !el.closest('.modal')) return;
    if (el.style.position !== 'absolute' && !el.dataset.maxH) return;
    if (el.style.display === 'none' || !el.isConnected) { floated.delete(el); return; }
    floated.add(el);
    place(el);
  };
  const obs = new MutationObserver(muts => {
    new Set(muts.map(m => m.target)).forEach(check);
    obs.takeRecords(); // eigene Stil-Änderungen aus place() verwerfen
  });
  obs.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['style'] });
  const follow = () => {
    floated.forEach(el => el.isConnected && el.style.display !== 'none' ? place(el) : floated.delete(el));
    obs.takeRecords();
  };
  window.addEventListener('resize', follow);
  document.addEventListener('scroll', follow, true);
})();
