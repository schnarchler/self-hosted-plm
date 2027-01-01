// 04-settings.js — Einstellungen, Drucker/Düsen/Material, Datei-Index
// Teil der aufgeteilten app.js; klassische Scripts mit gemeinsamem globalem Scope,
// Ladereihenfolge siehe index.html.
// ── SETTINGS ──────────────────────────────────────────────────
// Links eine Navigation nach Themen, rechts je Thema eine Seite aus Karten.
// Alle Seiten stehen gleichzeitig im DOM (nur versteckt) — die Speichern-
// Funktionen lesen ihre Felder per ID, auch die von anderen Seiten.
const ST_PAGE_KEY = 'plm.settingsPage';
const ST_NAV = () => [
  [_t('Allgemein'), [['darstellung', _t('Darstellung')], ['zeiterfassung', _t('Zeiterfassung')], ['benutzer', _t('Benutzer')], ['version', _t('Version')]]],
  [_t('Daten'), [['datenbestand', _t('Datenbestand')], ['sicherung', _t('Sicherung & Export')], ['speicherort', _t('Speicherort')]]],
  [_t('Firma & Belege'), [['firma', _t('Firma')], ['belege', _t('Belege & Preise')], ['bon', _t('Bon & Etiketten')], ['nummern', _t('Nummerierung')]]],
  ['PLM', [['klass', _t('Klassifizierungen')], ['freigabe', _t('Freigabe')], ['pruef', _t('Prüfprotokoll')]]],
  [_t('Werkstatt'), [['druck3d', _t('3D-Druck')], ['pc', _t('CAD & Checkout')]]],
  ['Admin', [['loeschen', _t('Datensätze löschen')]]],
];
// Beim Anzeigen neu laden: Listen, die sich anderswo ändern
const ST_ON_SHOW = {
  benutzer: () => _renderUsersSettings(),
  version: () => _renderVersionPage(),
  sicherung: () => { loadBackupList(); loadExternalCopy(); },
  datenbestand: () => _renderDbStats(),
  loeschen: () => _loadDelTab(),
};

// Kennzahlen der Datenbank (früher am Ende des Dashboards)
async function _renderDbStats() {
  const el = document.getElementById('st-dbstats');
  if (!el) return;
  const d = await api('/api/dashboard').catch(() => null);
  el.innerHTML = _dashStats(d?.stats) || '—';
}

function _stTab(name) {
  if (!document.querySelector(`.st-page[data-page="${name}"]`)) name = 'darstellung';
  document.querySelectorAll('.st-nav-btn').forEach(b => b.classList.toggle('active', b.dataset.page === name));
  document.querySelectorAll('.st-page').forEach(p => { p.hidden = p.dataset.page !== name; });
  try { localStorage.setItem(ST_PAGE_KEY, name); } catch {}
  ST_ON_SHOW[name]?.();
  document.getElementById('left-body')?.scrollTo?.(0, 0);
}

// Bausteine der Seiten
const _stPage = (id, title, sub, body) => `<section class="st-page" data-page="${id}" hidden>
    <div class="st-page-head"><h2>${title}</h2>${sub ? `<p>${sub}</p>` : ''}</div>${body}</section>`;
const _stCard = (title, hint, body, cls = '') => `<div class="st-card${cls ? ' ' + cls : ''}">
    ${title ? `<div class="st-card-title">${title}</div>` : ''}${hint ? `<div class="st-card-hint">${hint}</div>` : ''}${body}</div>`;
// Zeile: Bezeichnung links, Bedienelement rechts
const _stRow = (label, control, hint = '') => `<div class="st-row">
    <div class="st-row-label">${label}${hint ? `<span>${hint}</span>` : ''}</div><div class="st-row-ctl">${control}</div></div>`;
const _stSave = (onclick, msgId = '', label = _t('Speichern')) => `<div class="st-save">
    <button class="btn btn-primary" onclick="${onclick}">${label}</button>${msgId ? `<span id="${msgId}" class="st-msg"></span>` : ''}</div>`;
const _stCode = t => `<code class="st-code">${esc(t)}</code>`;

// Sprache, Schriftgrösse und Design — darf jede Person ändern
function _appearanceHtml(s) {
  const pick = (cls, items, cur, fn, attr) => `<div class="st-btns">${items.map(([v, l]) =>
    `<button class="btn btn-sm ${cls} ${cur === v ? 'btn-primary' : 'btn-ghost'}" ${attr}="${v}" onclick="${fn}('${v}')">${l}</button>`).join('')}</div>`;
  return _stRow(_t('Sprache'), pick('', Object.entries(LANGS), LANG, 'setLang', 'data-lang'))
    + _stRow(_t('Schriftgrösse'), pick('fs-preset-btn', [['0.8',_t('Klein')],['0.9',_t('Mittel-klein')],['1',_t('Normal')],['1.1',_t('Mittel-gross')],['1.2',_t('Gross')],['1.35',_t('Sehr gross')]],
      s.font_scale || '1', 'setFontScale', 'data-scale'))
    + _stRow(_t('Farbdesign'), pick('theme-preset-btn', [['',_t('Standard')],['angepasst',_t('Helleres Design')],['hell',_t('Helles Design')]], s.theme || '', 'setTheme', 'data-theme'));
}

// Fragen zur Zeiterfassung — gespeichert in diesem Browser, wirken sofort
function _timePromptsHtml() {
  return `<label class="st-check"><input type="checkbox" ${_checkoutTimerOn() ? 'checked' : ''} onchange="_setCheckoutTimer(this.checked)">${_t('Beim Auschecken die Stoppuhr starten')}</label>
    <label class="st-check"><input type="checkbox" ${_checkinAsk() ? 'checked' : ''} onchange="_setCheckinAsk(this.checked)">${_t('Nach dem Einchecken nach der Arbeitszeit fragen')}</label>
    <label class="st-check"><input type="checkbox" ${_remindOn() ? 'checked' : ''} onchange="_setRemindOn(this.checked)">${_t('An Tage ohne erfasste Zeit erinnern')}</label>`;
}
const _timePromptsCard = () => _stCard(_t('Nachfragen'), _t('Gilt in diesem Browser und wirkt sofort.'), _timePromptsHtml());

// User und Superuser im Team: nur, was sie selbst ändern können. Firma,
// Kalkulation, Drucker, PLM-Vorgaben, Daten und Sicherungen verwaltet ein Admin.
function _renderPersonalSettings() {
  const u = state.session.user;
  setLeftHeader(_t('Einstellungen'), '');
  setLeftBody(`
    <div class="st-single">
      <div class="st-notice">${_t('Gewählt ist {name} ({role}).', { name: esc(u?.name || _t('niemand')), role: esc(ROLE_LABEL[u?.role] || '—') })}
        ${_t('Firmen-, Druck-, PLM- und Dateneinstellungen verwaltet ein Admin.')}</div>
      ${_stCard(_t('Darstellung'), '', _appearanceHtml(state.settings))}
      ${_stCard(_t('Zeiterfassung'), _t('Gilt in diesem Browser und wirkt sofort.'), _timePromptsHtml())}
      ${_stCard(_t('Person'), _t('Arbeitet jemand anderes an diesem Gerät, hier oder oben über den Namen wechseln.'),
        `<button class="btn btn-ghost btn-sm" onclick="askWhoIsThere('switch')">${_t('Person wechseln')}</button>`)}
      ${_stCard(_t('PIN'), u?.has_pin
          ? _t('Deine Kachel ist mit einer PIN geschützt. Wer zu dir wechseln will, muss sie eingeben.')
          : _t('Ohne PIN kann jede Person deine Kachel wählen und unter deinem Namen arbeiten. Mit einer PIN geht das nur, wenn man sie kennt.'),
        `<div class="st-btns">
          <button class="btn btn-ghost btn-sm" onclick="openOwnPinModal()">${u?.has_pin ? _t('PIN ändern') : _t('PIN setzen')}</button>
          ${u?.has_pin ? '<button class="btn btn-ghost btn-sm" onclick="openOwnPinModal(true)">' + _t('PIN entfernen') + '</button>' : ''}
        </div>`)}
      ${_versionCards()}
    </div>`);
  _renderVersionPage();
}

// Papierkorb im Dateimanager — nur auf dem PC, auf dem PLM läuft; sonst den Pfad kopieren
async function openTrashFolder() {
  try { await api('/api/data-path/open-trash', 'POST'); toast(_t('Papierkorb wird geöffnet…'), 'ok'); }
  catch {
    const dir = document.querySelector('#st-trash-dir code')?.textContent;
    if (dir) copyText(dir, _t('Pfad zum Papierkorb kopiert'));
  }
}

async function renderSettings(page) {
  closeDetail();
  if (!state.session) await loadSession();
  if (state.session?.mode === 'team' && !isAdmin()) return _renderPersonalSettings();
  setLeftHeader(_t('Einstellungen'), '');
  const s = state.settings;
  const fi = (id, label, val, ph='', type='text') =>
    `<div class="fg"><label class="fl">${label}</label><input class="fi" id="st-${id}" type="${type}" value="${esc(val||'')}" placeholder="${ph}"></div>`;
  const ft = (id, label, val, ph='') =>
    `<div class="fg"><label class="fl">${label}</label><textarea class="ft" id="st-${id}" rows="2" placeholder="${ph}">${esc(val||'')}</textarea></div>`;
  const fck = (id, label, val) =>
    `<label class="st-check"><input type="checkbox" id="st-${id}" ${val !== '0' ? 'checked' : ''}>${label}</label>`;
  const inp = (id, ph, attrs = '') => `<input class="fi" id="${id}" placeholder="${ph}" ${attrs}>`;

  const stor = await api('/api/storage').catch(() => null);
  const storHtml = stor ? `<div class="st-stats">
      <div><span>${_t('Datenbank')}</span><b>${fmtSize(stor.db_bytes)}</b></div>
      <div><span>${_t('Dateien')}</span><b>${fmtSize(stor.files_bytes)}</b></div>
      ${stor.trash_bytes ? `<div title="${_t('Gelöschte Dateien, die eine wiederhergestellte Sicherung noch braucht')}"><span>${_t('Papierkorb')}</span><b>${fmtSize(stor.trash_bytes)}</b></div>` : ''}
      <div><span>${_t('Gesamt')}</span><b class="c-blue">${fmtSize(stor.total_bytes)}</b></div>
    </div>` : '';

  const nav = ST_NAV().map(([group, items]) => `<div class="st-nav-group">${group}</div>`
    + items.map(([id, label]) => `<button class="st-nav-btn${id === 'loeschen' ? ' danger' : ''}" data-page="${id}" onclick="_stTab('${id}')">${label}</button>`).join('')).join('');

  const pages = [
    // ── Allgemein
    _stPage('darstellung', _t('Darstellung'), _t('Gilt für alle, die mit diesem PLM arbeiten.'),
      _stCard('', '', _appearanceHtml(s))),

    _stPage('zeiterfassung', _t('Zeiterfassung'), _t('Wann PLM die Arbeitszeit mitlaufen lässt oder danach fragt.'), _timePromptsCard()),

    _stPage('benutzer', _t('Benutzer'), _t('Wer mit PLM arbeitet und was die Person darf.'),
      _stCard('', '', `<div id="st-users-box" class="st-muted">${_t('Lädt…')}</div>`)),

    _stPage('version', _t('Version'), _t('Welche Version läuft und was sich geändert hat.'), _versionCards()),

    // ── Daten
    _stPage('sicherung', _t('Sicherung & Export'), '',
      _stCard(_t('Kopie auf externe Festplatte'),
        _t('Festplatte anschliessen und kopieren. PLM kopiert Datenbank, Dateien, Sicherungen und Papierkorb in den Ordner PLM-Kopie — nur, was neu oder geändert ist. Auf der Festplatte wird nie etwas gelöscht.')
          + ' ' + _t('Einen Ordner, den es noch nicht gibt, legt PLM an.'),
        `<div id="st-ext-status" class="fs-md">${_t('Lädt…')}</div>
        <div class="fg mt-10" style="max-width:520px"><label class="fl">${_t('Ordner auf der Festplatte')}</label>
          <input class="fi" id="st-ext-dir" placeholder="${_t('z. B. E:\\ oder /run/media/name/Backup')}"></div>
        <div id="st-ext-drives" class="flex wrap items-c gap-6 mt-6"></div>
        <div class="st-btns mt-10">
          <button class="btn btn-primary" id="st-ext-btn" onclick="startExternalCopy()">${_t('💽 Jetzt kopieren')}</button>
        </div>
        <div id="st-ext-progress" class="mt-10" style="display:none;max-width:420px">
          <div class="bg-2 bd clip" style="height:6px;border-radius:4px">
            <div id="st-ext-bar" class="h-full" style="width:0;background:var(--blue);transition:width .3s"></div>
          </div>
          <div id="st-ext-detail" class="fs-sm c-t4 mt-6"></div>
        </div>
        <div id="st-ext-result" class="fs-md mt-8"></div>`)
      + _stCard(_t('Sicherungen'),
        _t('PLM sichert täglich automatisch: 7 Tage lang jede Sicherung, danach eine pro Monat (6 Monate) und eine pro Jahr (bis du sie löschst).'),
        `<div class="st-btns">
          <button class="btn btn-ghost" onclick="createBackupNow()">${_t('💾 Jetzt sichern')}</button>
          <label class="btn btn-ghost pointer" title="${_t('Eine Sicherung (.db) oder einen Gesamtexport (.zip) wiederherstellen')}">
            ${_t('⬆ Aus Datei wiederherstellen…')}
            <input type="file" accept=".db,.zip" style="display:none" onchange="restoreBackupFromFile(this)">
          </label>
          <span id="st-backup-msg" class="st-msg"></span>
        </div>
        <div id="st-backup-list" class="st-muted mt-12">${_t('Lädt Sicherungen…')}</div>
        <div id="st-backup-dir" class="st-note"></div>
        <div class="st-note">${_t('Vor jedem Wiederherstellen sichert PLM den jetzigen Stand. Gelöschte Dateien bleiben im Papierkorb, solange eine Sicherung sie braucht, damit sie beim Wiederherstellen nicht fehlen.')}</div>`)
      + _stCard(_t('Papierkorb'), _t('Ersetzte und gelöschte Dateien bleiben hier mindestens 30 Tage, und solange eine Sicherung sie noch braucht — z. B. ein Stand, den ein Check-in ersetzt hat. Dazu Dateien aus dem Checkout-Ordner, die PLM nicht hat; deren Name beginnt mit Datum und Uhrzeit. Nach Änderungsdatum sortiert stehen alle in der Reihenfolge, in der sie hier landeten.'),
        `<div class="st-btns">
          <button class="btn btn-ghost" onclick="openTrashFolder()">${_t('📂 Papierkorb öffnen')}</button>
          ${stor?.trash_bytes ? `<span class="st-msg">${fmtSize(stor.trash_bytes)}</span>` : ''}
        </div>
        <div id="st-trash-dir" class="st-note"></div>`)
      + _stCard(_t('Export'), _t('Alle Daten als ZIP. Ein Gesamtexport lässt sich oben über „Aus Datei wiederherstellen“ komplett zurückspielen.'),
        `<div class="st-btns">
          <a class="btn btn-ghost" href="/api/export" download>${_t('&#x1F4E6; Gesamtexport (Rohdaten)')}</a>
          <a class="btn btn-ghost" href="/api/export-named" download title="${_t('Dateien werden wie beim Checkout mit korrekten Namen und Ordnerstruktur exportiert')}">${_t('&#x1F4C1; Export mit Klarnamen')}</a>
        </div>`)
      + _stCard(_t('Datei-Index'), _t('Alle Dateien mit ihrem Namen auf der Festplatte — für den Notfall.'),
        `<button class="btn btn-ghost" onclick="gotoView('fileindex')">${_t('&#x1F4C2; Datei-Index öffnen')}</button>`)),

    _stPage('datenbestand', _t('Datenbestand'), _t('Was in dieser Datenbank steckt und wann sie zuletzt gesichert wurde.'),
      `<div id="st-dbstats" class="fs-md c-t3">${_t('Lädt…')}</div>`),

    _stPage('speicherort', _t('Speicherort'), '',
      _stCard(_t('Aktueller Ort'), '', `${storHtml}<div id="st-datapath-info" class="st-kv">${_t('Lädt aktuelle Pfade…')}</div>`)
      + _stCard(_t('Anderen Ordner verwenden'), _t('Ändert nur, wo PLM beim nächsten Start sucht. Die vorhandenen Daten bleiben am alten Ort.'),
        `<div class="st-inline">
          ${inp('st-data-dir', _t('/absoluter/pfad/zum/datenverzeichnis'))}
          <button class="btn btn-ghost" onclick="saveDataPath()">${_t('Pfad speichern')}</button>
        </div>
        <span id="st-datapath-msg" class="st-msg"></span>`)
      + _stCard(_t('Daten verschieben'), _t('Kopiert alles (Datenbank, Dateien, Sicherungen) in einen leeren Ordner, prüft die Kopie und schaltet sofort um. Der alte Ordner wird erst danach gelöscht.'),
        `<div class="st-inline">
          ${inp('st-move-dir', _t('/absoluter/pfad/zum/neuen/ordner'))}
          <button class="btn btn-ghost" id="st-move-btn" onclick="moveDataDir()">${_t('&#x1F4E6; Daten verschieben')}</button>
        </div>
        <label class="st-check mt-8"><input type="checkbox" id="st-move-keep">${_t('Daten am alten Ort behalten (kopieren statt verschieben)')}</label>
        <span id="st-move-msg" class="st-msg"></span>
        <div id="st-move-progress" class="mt-10" style="display:none;max-width:420px">
          <div class="bg-2 bd clip" style="height:6px;border-radius:4px">
            <div id="st-move-bar" class="h-full" style="width:0;background:var(--blue);transition:width .3s"></div>
          </div>
          <div id="st-move-detail" class="fs-sm c-t4 mt-6"></div>
        </div>`)),

    // ── Firma & Belege
    _stPage('firma', _t('Firma'), _t('Steht im Briefkopf von Angeboten, Rechnungen und Lieferscheinen.'),
      _stCard(_t('Briefkopf'), '', `
        <div class="form-row cols2">
          ${fi('company_name',_t('Firmenname *'),s.company_name,_t('Muster GmbH'))}
          ${fi('company_uid',_t('UID / MwSt-Nr.'),s.company_uid,'CHE-123.456.789 MWST')}
        </div>
        <div class="form-row">${fi('company_street',_t('Strasse + Hausnummer'),s.company_street,_t('Industriestrasse 42'))}</div>
        <div class="form-row cols3">
          ${fi('company_postal_code',_t('PLZ'),s.company_postal_code,'8000')}
          ${fi('company_city',_t('Ort'),s.company_city,_t('Zürich'))}
          ${fi('company_country',_t('Land'),s.company_country,_t('Schweiz'))}
        </div>
        <div class="form-row cols3">
          ${fi('company_phone',_t('Telefon'),s.company_phone,'+41 44 000 00 00')}
          ${fi('company_email','E-Mail',s.company_email,'info@firma.ch','email')}
          ${fi('company_website',_t('Website'),s.company_website,'www.firma.ch')}
        </div>
        <div class="form-row mb-0">${_logoBlock(s)}</div>`)
      + _stCard(_t('Bankangaben'), '', `<div class="form-row cols3 mb-0">
          ${fi('bank_name',_t('Bank'),s.bank_name,_t('Zürcher Kantonalbank'))}
          ${fi('bank_iban','IBAN',s.bank_iban,'CH00 0000 0000 0000 0000 0')}
          ${fi('bank_bic',_t('BIC / SWIFT'),s.bank_bic,'ZKBKCHZZ80A')}
        </div>`)
      + _stSave('saveSettings()')),

    _stPage('belege', _t('Belege & Preise'), _t('Vorgaben für neue Angebote und Rechnungen.'),
      _stCard(_t('Standardwerte'), '', `<div class="form-row cols2 mb-0">
          ${fi('default_tax_rate',_t('Standard MwSt. (%)'),s.default_tax_rate,'','number')}
          ${fi('quote_validity_days',_t('Angebot gültig (Tage)'),s.quote_validity_days,'','number')}
          ${fi('default_payment_terms',_t('Zahlungsbedingungen'),s.default_payment_terms,_t('30 Tage netto'))}
          ${fi('hourly_rate',_t('Standard-Stundensatz (CHF/h)'),s.hourly_rate,'z.B. 120','number')}
        </div>`)
      + _stCard(_t('Kalkulation'), _t('Für den Preisvorschlag im Angebot: Herstellkosten + Aufschlag, aufgerundet. Die Arbeit kostet den Stundensatz des Ansprechpartners (unter Benutzer), sonst den Standard-Stundensatz. Der Aufschlag deckt Gemeinkosten und Gewinn.'),
        `<div class="form-row cols2 mb-0">
          ${fi('calc_markup_pct',_t('Aufschlag (%)'),s.calc_markup_pct,'z.B. 50','number')}
          ${fi('calc_scrap_pct',_t('Ausschuss / Fehldrucke (%)'),s.calc_scrap_pct,'z.B. 5','number')}
          ${fi('calc_round_to',_t('Aufrunden auf (CHF)'),s.calc_round_to,'0.05','number')}
          ${fi('calc_min_margin_pct',_t('Mindestmarge (%) — darunter gelb'),s.calc_min_margin_pct,'15','number')}
        </div>`)
      + _stCard(_t('Sprache der Belege'), _t('Für alle Belege und Etiketten, unabhängig von der Sprache der Oberfläche.'),
        `<select class="fs" id="st-doc_lang" style="max-width:240px">${Object.entries(LANGS).map(([code, name]) =>
          `<option value="${code}"${_docLang() === code ? ' selected' : ''}>${name}</option>`).join('')}</select>`)
      + _stCard(_t('Fusszeilen'), _t('Stehen so auf den Belegen, wie sie hier eingetragen sind.'), `
        <div class="form-row">${ft('invoice_footer',_t('Fusszeile Rechnung'),s.invoice_footer,_t('Zahlungshinweis, Bankverbindung …'))}</div>
        <div class="form-row">${ft('quote_footer',_t('Fusszeile Angebot'),s.quote_footer,_t('Hinweis Gültigkeit, Lieferbedingungen …'))}</div>
        <div class="form-row mb-0">${ft('order_footer',_t('Fusszeile Auftrag'),s.order_footer,_t('Bitte um Bestätigung, Lieferbedingungen …'))}</div>`)
      + _stSave('saveSettings()')),

    _stPage('bon', _t('Bon & Etiketten'), _t('Ausdrucke auf dem Thermodrucker.'),
      _stCard(_t('Kassabon'), '', `
        <div class="form-row">${ft('receipt_footer',_t('Fusszeile Kassabon'),s.receipt_footer,_t('z.B. Vielen Dank für Ihren Auftrag!'))}</div>
        <div class="form-row cols3">${fi('receipt_line_width',_t('Zeilenbreite (Zeichen)'),s.receipt_line_width,'32','number')}</div>
        <div class="st-checks">
          ${fck('receipt_show_datetime',_t('Datum &amp; Uhrzeit anzeigen'),s.receipt_show_datetime)}
          ${fck('receipt_show_customer',_t('Kundenname anzeigen'),s.receipt_show_customer)}
          ${fck('receipt_show_item_number',_t('Item-Nummer anzeigen'),s.receipt_show_item_number)}
          ${fck('receipt_show_notes',_t('Notizen anzeigen'),s.receipt_show_notes)}
        </div>`)
      + _stCard(_t('Bons im Produktionsauftrag'), _t('Mit Preisen als Quittung für den Kunden, ohne Preise als Laufzettel zum Teil. Der Bon im Auftrag zeigt die Preise immer.'),
        fck('receipt_production_prices', _t('Preise drucken'), s.receipt_production_prices ?? '1'))
      + _stCard(_t('Rohmaterial-Etikett'), '', fck('label_show_qr',_t('QR-Code auf Etikett drucken'),s.label_show_qr ?? '1'))
      + _stSave('saveSettings()')),

    _stPage('nummern', _t('Nummerierung'), _t('Gilt nur für neu angelegte Datensätze — bestehende Nummern bleiben, wie sie sind.'),
      _stCard(_t('Geschäftsnummern'), '', `
        <div class="st-grid3">
          <span></span><span class="fl">${_t('Präfix')}</span><span class="fl">${_t('Stellen')}</span>
          <span>${_t('Aufträge')}</span>${inp('adm-prefix-order', 'AUF')}${inp('adm-pad-order', '3', 'type="number" min="1" max="8"')}
          <span>${_t('Produktion')}</span>${inp('adm-prefix-delivery', 'LS')}${inp('adm-pad-delivery', '3', 'type="number" min="1" max="8"')}
          <span>${_t('Kunden')}</span>${inp('adm-prefix-customer', 'KD')}${inp('adm-pad-customer', '3', 'type="number" min="1" max="8"')}
          <span>${_t('Projekte')}</span><span class="st-muted">—</span>${inp('adm-pad-project', '3', 'type="number" min="1" max="8"')}
        </div>
        <label class="st-check mt-12"><input type="checkbox" id="adm-num-yearly">${_t('Jahreszahl in Nummer')}</label>`)
      + _stCard(_t('Item-Nummern'), '', `
        <div class="st-grid3">
          <span></span><span class="fl">${_t('Kürzel')}</span><span class="fl">${_t('Stellen')}</span>
          <span>${_t('Baugruppe')}</span>${inp('adm-seg-asm', 'asm', 'maxlength="10"')}${inp('adm-pad-asm', '3', 'type="number" min="1" max="6"')}
          <span>Part</span>${inp('adm-seg-prt', 'prt', 'maxlength="10"')}${inp('adm-pad-prt', '3', 'type="number" min="1" max="6"')}
          <span>${_t('Dokument')}</span>${inp('adm-seg-doc', 'doc', 'maxlength="10"')}${inp('adm-pad-doc', '3', 'type="number" min="1" max="6"')}
          <span>${_t('Trennzeichen')}</span>${inp('adm-num-sep', '-', 'maxlength="3"')}<span></span>
        </div>`)
      + _stCard(_t('Revisionen'), '', `<select class="fs" id="adm-rev-format" style="max-width:240px">
          <option value="num">${_t('Numerisch (1, 2, 3 …)')}</option>
          <option value="letter">${_t('Buchstaben (A, B, C …)')}</option>
        </select>`)
      + _stCard(_t('Vorschau'), '', '<div class="st-preview" id="adm-preview"></div>')
      + _stSave('saveAdminSettings()')),

    // ── PLM
    _stPage('klass', _t('Klassifizierungen'), _t('Einteilung der Bauteile, Baugruppen und Dokumente — in der Suche als Filter.'),
      _stCard(_t('Liste'), _t('Reihenfolge per Drag &amp; Drop. Umbenennen ändert den Eintrag beim Speichern an allen Items.'), `
        <div id="st-class-list" class="flex col gap-6 mb-12"></div>
        <div id="st-class-orphans" class="mb-12"></div>
        <div class="st-inline">
          <input class="fi" id="st-class-new" placeholder="${_t('Neue Klassifizierung…')}" style="max-width:240px" onkeydown="if(event.key==='Enter')_addClass()">
          <button class="btn btn-ghost btn-sm" onclick="_addClass()">${_t('+ Hinzufügen')}</button>
          <button class="btn btn-ghost btn-sm ml-auto" onclick="resetDesignColors()" title="${_t('Setzt die Farben auf die aktuelle Palette — für Datenbanken mit den Farben der alten Palette.')}">${_t('Standardfarben')}</button>
          <span id="st-design-msg" class="st-msg"></span>
        </div>`)
      + _stCard(_t('Standard für neue Teile'), _t('„—“ lässt das Feld leer.'), `<div class="form-row cols2 mb-0">
          <div class="fg"><label class="fl">${_t('Ohne Quelle (Eigenteil)')}</label><select class="fs" id="st-class-own"></select></div>
          <div class="fg"><label class="fl">${_t('Mit Quelle (Kaufteil)')}</label><select class="fs" id="st-class-bought"></select></div>
        </div>`)
      + _stSave('_saveClassPage()', 'st-class-msg')),

    _stPage('freigabe', _t('Freigabe'), _t('Welche Schritte eine Revision durchläuft.'),
      _stCard(_t('Ablauf'), '', `
        <div id="st-wf-options" class="flex col gap-6"></div>
        <label class="st-check items-b mt-12">
          <input type="checkbox" id="st-four-eyes" class="rel" style="top:2px">
          <span>${_t('Vier-Augen-Prinzip: Freigabe durch eine zweite Person')}</span></label>
        <div id="st-four-eyes-hint" class="st-note" style="margin-left:22px"></div>`)
      + _stCard(_t('Prüfung vor der Freigabe'), _t('Was eine Revision mitbringen muss, bevor sie freigegeben werden kann. Dazu kommen die Pflicht-Eigenschaften der Klassifizierung.'),
        '<div id="st-release-checks" class="flex col gap-8"></div>')
      + _stSave('_savePlmPrefs()', 'st-plmprefs-msg')),

    _stPage('pruef', _t('Prüfprotokoll'), _t('Vorlage für „Dokument erstellen → Prüfprotokoll“.'),
      _stCard('', '', '<div id="st-pruef-box"></div>')),

    // ── Werkstatt
    _stPage('druck3d', _t('3D-Druck'), '',
      _stCard(_t('Slicer'), _t('Für „Im Slicer öffnen“ im Datenblatt und bei den Dateien einer Revision.'),
        `<div id="st-slicer-box" class="st-muted">${_t('Sucht installierte Slicer…')}</div>`)
      + _stCard(_t('@heading:Drucker'), '', `
        <div id="st-printers-list" class="mb-8"></div>
        <div class="st-inline">
          <input class="fi" id="st-pr-name" style="width:200px" placeholder="${_t('Druckername')}">
          <input class="fi" id="st-pr-cost" type="number" step="0.01" style="width:140px" placeholder="${_t('CHF/h (z.B. 1.50)')}">
          <button class="btn btn-ghost btn-sm" onclick="addPrinter()">${_t('+ Drucker hinzufügen')}</button>
        </div>`)
      + _stCard(_t('Düsen'), '', `
        <div id="st-nozzles-list" class="mb-8"></div>
        <div class="st-inline">
          <input class="fi" id="st-nz-size" style="width:140px" placeholder="${_t('Grösse (z.B. 0.4)')}">
          <button class="btn btn-ghost btn-sm" onclick="addNozzle()">${_t('+ Düse hinzufügen')}</button>
        </div>`)
      + _stCard(_t('Material-Vorlagen'), '', `
        <div id="st-mats-list" class="mb-10"></div>
        <div class="st-sub">
          <div class="form-row cols3">
            <div class="fg"><label class="fl">${_t('Name *')}</label><input class="fi" id="st-mat-name" placeholder="${_t('z.B. PLA')}"></div>
            <div class="fg"><label class="fl">${_t('Düse')}</label><select class="fs" id="st-mat-nozzle"><option value="">—</option></select></div>
            <div class="fg"><label class="fl">${_t('Filamentpreis (CHF/kg)')}</label><input class="fi" id="st-mat-price" type="number" step="0.01" placeholder="22.00"></div>
          </div>
          <div class="form-row cols3">
            <div class="fg"><label class="fl">${_t('Düsentemperatur (°C)')}</label><input class="fi" id="st-mat-temp" placeholder="210"></div>
            <div class="fg"><label class="fl">${_t('Betttemperatur (°C)')}</label><input class="fi" id="st-mat-bed" placeholder="60"></div>
            <div class="fg"><label class="fl">${_t('Notizen')}</label><input class="fi" id="st-mat-notes" placeholder="${_t('optional')}"></div>
          </div>
          <input type="hidden" id="st-mat-id" value="">
          <button class="btn btn-ghost btn-sm" id="st-mat-add-btn" onclick="addMaterialPreset()">${_t('+ Vorlage hinzufügen')}</button>
        </div>`)),

    _stPage('pc', _t('CAD & Checkout'), _t('Gilt nur für diesen PC — steht in {file}.', { file: _stCode('plm.config') }),
      _stCard(_t('CAD-Programm'), _t('Startet über den CAD-Knopf oben.'),
        `<div id="st-cad-box" class="st-muted">${_t('Prüft das CAD-Programm…')}</div>`)
      + _stCard(_t('Checkout-Verzeichnis'), _t('Hierhin kopiert PLM ausgecheckte CAD-Dateien. Leer lassen für {default}.', { default: _stCode(_t('[Datenverzeichnis]/checkout')) }), `
        <div class="st-inline">
          <input class="fi" id="st-checkout-dir" placeholder="${_t('wird geladen…')}" disabled aria-label="${_t('Checkout-Pfad')}">
          <button class="btn btn-ghost" id="st-checkout-save" onclick="saveCheckoutDir()" disabled>${_t('Pfad speichern')}</button>
        </div>
        <span id="st-checkout-msg" class="st-msg"></span>
        <div id="st-checkout-note" class="st-note"></div>`)),

    // ── Admin
    _stPage('loeschen', _t('Datensätze löschen'), '',
      `<div class="st-danger">${_t('⚠ Löschen ist endgültig. Vorher unter „Sicherung & Export“ sichern.')}</div>`
      + _stCard('', _t('Hier lässt sich löschen, was sonst gesperrt ist: freigegebene oder gelieferte Items, Projekte mit Inhalt und abgeschlossene Aufträge.'), `
        <div class="st-subtabs">
          <button class="adm-del-tab active" data-deltab="teile" onclick="_admDelTab('teile')">Items</button>
          <button class="adm-del-tab" data-deltab="projekte" onclick="_admDelTab('projekte')">${_t('Projekte')}</button>
          <button class="adm-del-tab" data-deltab="auftraege" onclick="_admDelTab('auftraege')">${_t('Aufträge')}</button>
          <button class="adm-del-tab" data-deltab="produktion" onclick="_admDelTab('produktion')">${_t('Produktion')}</button>
        </div>
        <div id="adm-del-teile">
          <div class="st-card-hint">${_t('Freigegebene (REL/OBS/ECO) oder gelieferte Items — Bauteile, Baugruppen und Dokumente')}</div>
          <div id="st-del-items" class="flex col gap-4"></div>
        </div>
        <div id="adm-del-projekte" hidden>
          <div class="st-card-hint">${_t('Projekte mit Inhalten (Items, Dateien)')}</div>
          <div id="st-del-projects" class="flex col gap-4"></div>
        </div>
        <div id="adm-del-auftraege" hidden>
          <div class="st-card-hint">${_t('Aufträge (nicht Entwurf)')}</div>
          <div id="st-del-orders" class="flex col gap-4"></div>
        </div>
        <div id="adm-del-produktion" hidden>
          <div class="st-card-hint">${_t('Produktionsaufträge (nicht Entwurf)')}</div>
          <div id="st-del-deliveries" class="flex col gap-4"></div>
        </div>`)),
  ];

  setLeftBody(`<div class="st-layout"><nav class="st-nav">${nav}</nav><div class="st-main">${pages.join('')}</div></div>`);

  // Einmal laden; Seiten mit Listen von anderswo laden beim Anzeigen neu
  loadAndRenderPrinterConfig();
  _renderSlicerSettings();
  _renderCadSettings();
  _loadPlmTab();
  _renderPruefSettings();
  _loadNumberSettings();
  api('/api/data-path').then(d => {
    const row = (label, val, cls = '') => `<span${cls}>${label}</span><code>${esc(val)}</code>`;
    document.getElementById('st-datapath-info').innerHTML = row(_t('Datenbank'), d.db_path) + row(_t('Dateien'), d.files_dir)
      + (d.config_file ? row(_t('Konfigdatei'), d.config_file) : '');
    document.getElementById('st-data-dir').value = d.data_dir;
    const trash = document.getElementById('st-trash-dir');
    if (trash && d.trash_dir) trash.innerHTML = _t('Ordner: {dir}', { dir: `<code class="st-code select-all">${esc(d.trash_dir)}</code>` });
    if (!d.configured) _showFirstRunModal(d.data_dir, d.config_file);
  });
  _loadCheckoutDir();
  let last = page;
  if (!last) try { last = localStorage.getItem(ST_PAGE_KEY); } catch {}
  _stTab(last || 'darstellung');
}

// ── VERSION ───────────────────────────────────────────────────
// Laufende Version mit Update-Status (wie der Punkt an der Version unten
// links) und die Änderungen bis zum laufenden Stand, nach Tagen gruppiert.
const HISTORY_STEP = 40, HISTORY_MAX = 200;
let _historyLimit = HISTORY_STEP;

function _versionCards() {
  return _stCard(_t('Installiert'), '', `<div id="st-ver-box" class="st-muted">${_t('Lädt…')}</div>`)
    + _stCard(_t('Änderungen'), _t('Was in den bisherigen Versionen geändert wurde — das Neuste zuoberst.'),
      `<div id="st-hist-box" class="st-muted">${_t('Lädt…')}</div>`);
}

async function _renderVersionPage() {
  if (!state.version) await loadVersion();
  _renderVersionBox();
  _renderHistory();
}

function _renderVersionBox() {
  const box = document.getElementById('st-ver-box');
  if (!box) return;
  const v = state.version, u = state.update;
  if (!v) { box.textContent = _t('Version unbekannt'); return; }
  const facts = [
    v.commit ? `<code class="st-code">${esc(v.commit)}</code>` : '',
    v.date ? _t('Stand {date}', { date: new Date(v.date).toLocaleDateString(LOCALE) }) : '',
    v.source === 'zip' ? _t('ZIP-Download ohne Git') : v.source === 'git' ? 'Git' : '',
  ].filter(Boolean).join(' · ');
  const status = !u ? `<span class="st-muted">${_t('Noch nicht nach Updates gesucht')}</span>`
    : u.available ? `<span class="fw-semi c-blue">${_t(u.behind === 1 ? 'Version {v} verfügbar (1 neuer Commit)' : 'Version {v} verfügbar ({n} neue Commits)', { v: esc(u.version), n: u.behind })}</span>
        <button class="btn btn-primary btn-sm" onclick="showUpdateDialog()">${_t('Details und installieren')}</button>`
    : u.fetched ? `<span class="c-green">✓ ${_t('Aktuell — das ist die neuste Version')}</span>`
    : `<span class="c-amber">${_t('Update-Prüfung nicht möglich')}${u.error ? ': ' + esc(u.error) : ''}</span>`;
  box.innerHTML = `<div class="st-ver">
      <div class="st-ver-num">v${esc(v.version)}</div>
      <div class="st-ver-facts">${facts}</div>
    </div>
    ${v.dirty ? `<div class="st-note">${_t('mit Änderungen, die noch nicht committet sind')}</div>` : ''}
    <div class="st-ver-status">${status}
      <button class="btn btn-ghost btn-sm" id="st-ver-check" onclick="_checkUpdateFromSettings()">${_t('↻ Nach Updates suchen')}</button>
    </div>`;
}

async function _checkUpdateFromSettings() {
  const btn = document.getElementById('st-ver-check');
  if (btn) { btn.disabled = true; btn.textContent = _t('Sucht…'); }
  const ok = await checkUpdate(true);
  _renderVersionBox();
  if (!ok) toast(_t('Update-Prüfung fehlgeschlagen — PLM nicht erreichbar'), 'err');
  else if (state.update?.available) showUpdateDialog();
}

async function _renderHistory() {
  const box = document.getElementById('st-hist-box');
  if (!box) return;
  let h;
  try { h = await api('/api/version/history?limit=' + _historyLimit); }
  catch { box.textContent = _t('Änderungen konnten nicht geladen werden.'); return; }
  if (!h.commits?.length) {
    box.textContent = h.error ? _t('Änderungen konnten nicht geladen werden.') + ' ' + h.error : _t('Keine Änderungen gefunden.');
    return;
  }
  const days = [];
  for (const c of h.commits) {
    const day = c.date ? new Date(c.date).toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '—';
    if (days[days.length - 1]?.day !== day) days.push({ day, rows: [] });
    days[days.length - 1].rows.push(c);
  }
  const first = h.commits[0];
  const more = h.commits.length >= _historyLimit && _historyLimit < HISTORY_MAX;
  box.innerHTML = days.map(d => `<div class="st-hist-day">${esc(d.day)}</div>
      ${d.rows.map(c => `<div class="st-hist-row">
        <span class="st-hist-ver">${c.version ? 'v' + esc(c.version) : ''}</span>
        <span class="st-hist-subj">${esc(c.subject)}${c === first ? ` <span class="chip c-green">${_t('installiert')}</span>` : ''}</span>
        <code class="st-hist-hash">${esc(c.commit)}</code>
      </div>`).join('')}`).join('')
    + (more ? `<button class="btn btn-ghost btn-sm mt-12" onclick="_moreHistory()">${_t('Ältere anzeigen')}</button>` : '')
    + (h.error ? `<div class="st-note">${esc(h.error)}</div>` : '');
}

function _moreHistory() {
  _historyLimit = Math.min(_historyLimit + HISTORY_STEP, HISTORY_MAX);
  _renderHistory();
}

// Checkout-Verzeichnis: steht in plm.config, gilt also nur für diesen PC.
// Feld und Knopf erst nach dem Laden freigeben: sonst speichert ein früher
// Klick (oder einer nach einem Ladefehler) einen leeren Pfad, und PLM sucht
// die Checkouts plötzlich im Standardordner. Ändern nur am PC selbst.
function _loadCheckoutDir() {
  return api('/api/checkout-dir').then(c => {
    const el = document.getElementById('st-checkout-dir');
    if (!el) return;
    el.value = c.dir;
    el.dataset.loaded = c.dir;
    el.placeholder = c.default;
    el.disabled = !c.local;
    const btn = document.getElementById('st-checkout-save');
    if (btn) btn.disabled = !c.local;
    const note = document.getElementById('st-checkout-note');
    if (note) note.innerHTML = [
      c.legacy_path ? `<span class="c-amber">${_t('Früher für alle PCs eingetragen: {path} — auf diesem PC nicht vorhanden.', { path: `<code class="code">${esc(c.legacy_path)}</code>` })}</span>` : '',
      c.local ? '' : _t('Ändern geht nur am PC, auf dem das PLM läuft.'),
    ].filter(Boolean).join('<br>');
  }).catch(() => {});
}

// ── SICHERUNGEN ───────────────────────────────────────────────
// Liste aus backups/ im Datenverzeichnis. Wiederherstellen tauscht die
// Datenbank im laufenden Betrieb; danach lädt die Oberfläche neu, damit nichts
// Veraltetes stehen bleibt.
const BACKUP_KIND_LABEL = { auto: _t('täglich'), monatlich: _t('monatlich'), jaehrlich: _t('jährlich'), manuell: _t('von Hand'), 'vor-wiederherstellung': _t('vor Wiederherstellung'),
  'nicht-gespeichert': _t('nicht gespeichert'), sonstige: _t('Datei') };
const BACKUP_STAT_LABEL = [['projects', _t('Projekte')], ['items', 'Items'], ['revisions', _t('Revisionen')], ['datasets', _t('Dateien')],
  ['orders', _t('Aufträge')], ['deliveries', _t('Produktionsaufträge')], ['customers', _t('Kunden')]];
let _backupData = null;

async function loadBackupList() {
  const el = document.getElementById('st-backup-list');
  if (!el) return;
  try { _backupData = await api('/api/backups'); }
  catch { el.innerHTML = '<span class="c-red">' + _t('Sicherungen konnten nicht geladen werden.') + '</span>'; return; }
  const dirEl = document.getElementById('st-backup-dir');
  if (dirEl && _backupData.dir) dirEl.innerHTML = _t('Ordner: {dir}', { dir: `<code class="st-code select-all">${esc(_backupData.dir)}</code>` });
  const list = _backupData.backups || [];
  if (!list.length) { el.innerHTML = _t('Noch keine Sicherungen vorhanden.'); return; }
  el.innerHTML = `<div class="flex col gap-5">${list.map((b, i) => {
    const ok = b.stats?.ok;
    const facts = ok ? [['projects', _t('Projekt'), _t('Projekte')], ['items', 'Item', 'Items'], ['orders', _t('Auftrag'), _t('Aufträge')]]
      .filter(([k]) => b.stats[k] != null).map(([k, one, many]) => `${b.stats[k]} ${b.stats[k] === 1 ? one : many}`).join(' · ') : '';
    return `<div class="flex wrap items-c gap-10 box">
      <span class="chip shrink-0">${esc(BACKUP_KIND_LABEL[b.kind] || b.kind)}</span>
      <div class="grow" style="min-width:200px">
        <div class="code c-t1 fs-md">${esc(b.name)}</div>
        <div class="fs-sm c-t3 mt-2">${fmtDate(b.modified_at)} · ${fmtSize(b.size)}${facts ? ' · ' + facts : ''}${ok ? '' : ' · <span class="c-red">' + _t('beschädigt') + '</span>'}</div>
      </div>
      <a class="btn btn-ghost btn-sm" href="/api/backups/${encodeURIComponent(b.name)}/download" download="${esc(b.name)}" title="${_t('Sicherung als Datei herunterladen')}">${_t('⬇ Herunterladen')}</a>
      ${ok ? `<button class="btn btn-ghost btn-sm" onclick="confirmRestoreBackup(${i})">${_t('Wiederherstellen')}</button>` : ''}
      <button class="btn btn-ghost btn-icon btn-sm" title="${_t('Sicherung löschen')}" onclick="deleteBackup(${i})">✕</button>
    </div>`;
  }).join('')}</div>`;
}

// ── KOPIE AUF EXTERNE FESTPLATTE ──────────────────────────────
// Von Hand: Festplatte anschliessen → „Jetzt kopieren“. Beim Beenden erinnert
// PLM, wenn die letzte Kopie länger her ist (siehe shutdownServer).
let _extPollTimer = null, _extWatching = false;
const _extAgo = days => days === 0 ? _t('heute') : days === 1 ? _t('gestern') : _t('vor {n} Tagen', { n: days });
function _extStatusHtml(d) {
  if (!d.last) return `<span class="c-amber">${_t('Noch keine Kopie auf eine externe Festplatte.')}</span>`;
  return `<span class="${d.remind ? 'c-amber' : 'c-green'}">${_t('Letzte Kopie: {when} ({ago})', { when: fmtDate(d.last), ago: _extAgo(d.days_since) })}</span>`
    + (d.target ? `<div class="fs-sm c-t3 mt-2">${_t('Ordner: {dir}', { dir: `<code class="st-code select-all">${esc(d.target)}</code>` })}</div>` : '');
}
async function loadExternalCopy() {
  const el = document.getElementById('st-ext-status');
  if (!el) return;
  let d;
  try { d = await api('/api/external-copy'); } catch { el.textContent = '—'; return; }
  el.innerHTML = _extStatusHtml(d);
  const inp = document.getElementById('st-ext-dir');
  if (inp && !inp.value) inp.value = d.dir || '';
  // Angeschlossene Laufwerke: ein Klick setzt den Ordner
  const drives = document.getElementById('st-ext-drives');
  if (drives) drives.innerHTML = d.drives.length
    ? `<span class="fs-sm c-t3">${_t('Angeschlossen:')}</span>` + d.drives.map(p =>
      `<button class="btn btn-ghost btn-sm" data-dir="${esc(p)}" onclick="document.getElementById('st-ext-dir').value=this.dataset.dir">💽 ${esc(p)}</button>`).join('')
    : '';
  _extShow(d);
}
function _extShow(d) {
  const s = d.state, prog = document.getElementById('st-ext-progress'), res = document.getElementById('st-ext-result');
  const btn = document.getElementById('st-ext-btn');
  if (!prog || !res) return;
  if (btn) btn.disabled = !!s.running;
  prog.style.display = s.running ? '' : 'none';
  if (s.running) {
    const pct = s.total_bytes ? Math.min(100, Math.round(s.done_bytes / s.total_bytes * 100)) : 0;
    document.getElementById('st-ext-bar').style.width = pct + '%';
    document.getElementById('st-ext-detail').textContent = _t('{done} von {total} Dateien · {size} neu kopiert',
      { done: s.done_files, total: s.total_files, size: fmtSize(s.copied_bytes) });
    res.innerHTML = '';
    clearTimeout(_extPollTimer);
    _extPollTimer = setTimeout(_extPoll, 600);
    return;
  }
  if (s.phase === 'error') res.innerHTML = `<span class="c-red">⚠ ${esc(d.message || s.error || '')}</span>`;
  else if (s.phase === 'done' && s.result) res.innerHTML = `<span class="c-green">✓ ${_t(s.result.copied_files === 1
    ? 'Fertig — 1 Datei neu kopiert ({size}), {files} Dateien auf der Festplatte. Die Festplatte kann jetzt ab.'
    : 'Fertig — {n} Dateien neu kopiert ({size}), {files} Dateien auf der Festplatte. Die Festplatte kann jetzt ab.',
    { n: s.result.copied_files, size: fmtSize(s.result.copied_bytes), files: s.result.files })}</span>`;
  else res.innerHTML = '';
  if (_extWatching) {
    _extWatching = false;
    if (s.phase === 'done') toast(_t('Kopie auf die externe Festplatte fertig'), 'ok');
    else if (s.phase === 'error') toast(d.message || s.error || _t('Fehler'), 'err');
  }
}
async function _extPoll() {
  if (!document.getElementById('st-ext-progress')) return;
  let d;
  try { d = await api('/api/external-copy'); } catch { return; }
  const el = document.getElementById('st-ext-status');
  if (el) el.innerHTML = _extStatusHtml(d);
  _extShow(d);
}
async function startExternalCopy() {
  const dir = V('st-ext-dir').trim();
  if (!dir) { toast(_t('Bitte einen Ordner auf der externen Festplatte angeben.'), 'err'); document.getElementById('st-ext-dir')?.focus(); return; }
  let r;
  try { r = await api('/api/external-copy', 'POST', { dir }); } catch { return; }
  if (r.created) toast(_t('Ordner angelegt: {dir}', { dir: r.created }), 'ok');
  _extWatching = true;
  document.getElementById('st-ext-result').innerHTML = '';
  _extPoll();
}
// Aus dem Beenden-Dialog: zur Seite Sicherung & Export und gleich kopieren
async function _extCopyNow() {
  _hideDynModal();
  try { localStorage.setItem(ST_PAGE_KEY, 'sicherung'); } catch {}
  await gotoView('settings');
  try { await api('/api/external-copy', 'POST', {}); } catch { return; }   // gemerkter Ordner
  _extWatching = true;
  _extPoll();
}

async function createBackupNow() {
  const msg = document.getElementById('st-backup-msg');
  try {
    const r = await api('/api/backups', 'POST');
    if (msg) { msg.textContent = _t('Gesichert als {name}', { name: r.name }); msg.style.color = 'var(--green)'; }
    toast(_t('Sicherung erstellt'), 'ok');
    loadBackupList();
  } catch {}
}

async function deleteBackup(i) {
  const b = _backupData?.backups?.[i];
  if (!b || !confirm(_t('Sicherung {name} löschen?', { name: b.name }))) return;
  try { await api(`/api/backups/${encodeURIComponent(b.name)}`, 'DELETE'); toast(_t('Sicherung gelöscht'), 'ok'); }
  catch {}
  loadBackupList();
}

// Vorher zeigen, was sich ändert: Kennzahlen jetzt gegen Sicherung
function confirmRestoreBackup(i) {
  const b = _backupData?.backups?.[i];
  if (!b) return;
  const cur = _backupData.current || {};
  const rows = BACKUP_STAT_LABEL.filter(([k]) => b.stats[k] != null || cur[k] != null).map(([k, l]) => {
    const diff = (b.stats[k] ?? 0) - (cur[k] ?? 0);
    return `<tr><td>${l}</td><td class="ta-r">${cur[k] ?? '—'}</td>
      <td class="ta-r">${b.stats[k] ?? '—'}</td>
      <td class="ta-r" style="color:${diff < 0 ? 'var(--red)' : diff > 0 ? 'var(--green)' : 'var(--t4)'}">${diff > 0 ? '+' : ''}${diff || '±0'}</td></tr>`;
  }).join('');
  _showDynModal(`<div class="modal modal-md">
    <div class="modal-head"><div class="modal-title">${_t('Sicherung wiederherstellen')}</div></div>
    <div class="modal-body fs-md c-t2">
      <div class="code c-t1">${esc(b.name)}</div>
      <div class="c-t3" style="margin:2px 0 12px">${_t('gesichert {date}', { date: fmtDate(b.modified_at) })}${b.stats.last_change ? ' · ' + _t('letzte Änderung darin {date}', { date: fmtDate(b.stats.last_change) }) : ''}</div>
      <div class="tbl-wrap"><table>
        <thead><tr><th></th><th class="ta-r">${_t('Jetzt')}</th><th class="ta-r">${_t('Sicherung')}</th><th class="ta-r">${_t('Differenz')}</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
      <div class="c-t3 mt-12 lh-relaxed">
        ${_t('Alles, was seit dieser Sicherung erfasst wurde, ist danach nicht mehr in PLM. Der jetzige Stand wird vorher als „vor Wiederherstellung" gesichert — du kannst also zurück. Gelöschte Dateien holt PLM aus dem Papierkorb zurück, neuere Dateien bleiben im Dateiordner liegen.')}
      </div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Abbrechen')}</button>
      <button class="btn btn-amber" onclick="_doRestoreBackup(${i})">${_t('Wiederherstellen')}</button>
    </div>
  </div>`);
}

async function _doRestoreBackup(i) {
  const b = _backupData?.backups?.[i];
  _hideDynModal();
  if (!b) return;
  try { _showRestoreResult(await api(`/api/backups/${encodeURIComponent(b.name)}/restore`, 'POST')); }
  catch {}
}

async function restoreBackupFromFile(input) {
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  if (!confirm(_t('„{name}" wiederherstellen?', { name: file.name }) + '\n\n' + _t('Alles, was danach erfasst wurde, ist anschliessend nicht mehr in PLM. Der jetzige Stand wird vorher gesichert.'))) return;
  const msg = document.getElementById('st-backup-msg');
  if (msg) { msg.textContent = _t('Wird wiederhergestellt…'); msg.style.color = 'var(--t3)'; }
  const fd = new FormData();
  fd.append('file', file);
  let body;
  try { body = await apiForm('/api/backups/restore-upload', fd); }
  catch { if (msg) msg.textContent = ''; return; }   // apiForm meldet den Fehler
  _showRestoreResult(body);
}

function _showRestoreResult(r) {
  const f = r.files || {};
  _showDynModal(`<div class="modal modal-md">
    <div class="modal-head"><div class="modal-title c-green">${_t('✓ Sicherung wiederhergestellt')}</div></div>
    <div class="modal-body fs-md c-t2 lh-relaxed">
      <div>${_t('{name} ist jetzt der aktuelle Stand.', { name: `<span class="code">${esc(r.source)}</span>` })}</div>
      <div class="c-t3">${_t('Der vorherige Stand liegt als {name} in der Liste.', { name: `<span class="code">${esc(r.safety_backup)}</span>` })}</div>
      ${f.extracted ? `<div class="mt-8">${_t('{n} Datei(en) aus dem ZIP ergänzt.', { n: f.extracted })}</div>` : ''}
      ${f.restored_from_trash ? `<div class="mt-8">${_t('{n} gelöschte Datei(en) aus dem Papierkorb zurückgeholt.', { n: f.restored_from_trash })}</div>` : ''}
      ${f.missing ? `<div class="c-amber mt-8">⚠ ${_t('{n} Datei(en) fehlen im Dateiordner und im Papierkorb:', { n: f.missing })}
          <div class="fs-sm c-t3 mt-4">${(f.missing_names || []).map(esc).join('<br>')}${f.missing > (f.missing_names || []).length ? '<br>…' : ''}</div></div>` : ''}
    </div>
    <div class="modal-foot">
      <button class="btn btn-primary" onclick="location.reload()">${_t('Neu laden')}</button>
    </div>
  </div>`);
}

// ── SLICER ────────────────────────────────────────────────────
// Gewählt wird nur der Slicer, nicht der Pfad: Die Einstellungen sind ohne
// Anmeldung im Netz erreichbar — ein Programmpfad gehört in plm.config.
async function _renderSlicerSettings() {
  const box = document.getElementById('st-slicer-box');
  if (!box) return;
  await loadSlicerStatus();
  const st = state.slicer;
  if (!st) { box.textContent = _t('Slicer-Status konnte nicht geladen werden.'); return; }
  box.innerHTML = `<div class="flex col gap-6">
      ${st.slicers.map(s => `<label class="c-t2 flex items-c pointer gap-8">
        <input type="radio" name="st-slicer" value="${s.id}" ${st.active === s.id ? 'checked' : ''}
          onchange="saveSlicerChoice(this.value)" class="pointer accent" style="width:15px;height:15px">
        <span style="min-width:110px">${esc(s.name)}</span>
        ${s.found
          ? `<span class="chip c-green">installiert</span>
             <span class="ellipsis fs-sm code c-t4 min-w-0" title="${esc(s.where)}">${esc(s.where)}</span>`
          : `<span class="chip">${_t('nicht gefunden')}</span>${s.error ? `<span class="fs-sm c-amber">${esc(s.error)}</span>` : ''}`}
      </label>`).join('')}
    </div>
    <div class="flex items-c gap-8 mt-8">
      <button class="btn btn-ghost btn-sm" onclick="_renderSlicerSettings()">${_t('↻ Neu suchen')}</button>
      <span id="st-slicer-msg" class="fs-md"></span>
    </div>
    <div class="fs-xs c-t4 mt-6 lh-relaxed">
      ${_t('Woanders installiert? In der Konfigdatei {file} {a}, {b} bzw. {c} eintragen und neu suchen. Arbeitskopien landen im Unterordner {dir} des Checkout-Verzeichnisses.', {
        file: '<code class="code">plm.config</code>', a: `<code class="code">prusaslicer=${_t('/pfad/zum/programm')}</code>`,
        b: '<code class="code">bambustudio=…</code>', c: '<code class="code">crealityprint=…</code>',
        dir: '<code class="code">Slicer</code>' })}
    </div>`;
}

async function saveSlicerChoice(id) {
  await api('/api/settings', 'PUT', { slicer: id });
  state.settings = await api('/api/settings');
  await _renderSlicerSettings();
  const msg = document.getElementById('st-slicer-msg');
  if (msg) { msg.textContent = _t('Gespeichert'); msg.style.color = 'var(--green)'; setTimeout(() => { msg.textContent = ''; }, 2000); }
}

// CAD-Programm: wie beim Slicer nur der Status — der Pfad steht in plm.config
async function _renderCadSettings() {
  const box = document.getElementById('st-cad-box');
  if (!box) return;
  await loadCadStatus();
  const c = state.cad;
  if (!c) { box.textContent = _t('Status konnte nicht geladen werden.'); return; }
  const code = t => `<code class="code">${esc(t)}</code>`;
  const chip = !c.configured ? '<span class="chip">' + _t('nicht eingetragen') + '</span>'
    : c.found ? '<span class="chip c-green">gefunden</span>'
    : '<span class="chip c-amber">' + _t('nicht gefunden') + '</span>';
  box.innerHTML = `<div class="flex items-c min-w-0 gap-8">
      ${chip}
      ${c.where ? `<span class="ellipsis fs-sm code c-t4 min-w-0" title="${esc(c.where)}">${esc(c.where)}</span>` : ''}
      <button class="btn btn-ghost btn-sm shrink-0 ml-auto" onclick="_renderCadSettings()">${_t('↻ Neu prüfen')}</button>
    </div>
    ${c.legacy_path ? `<div class="fs-sm c-amber mt-6">${_t('Früher eingetragen: {path} — auf diesem PC nicht vorhanden.', { path: code(c.legacy_path) })}</div>` : ''}
    <div class="fs-xs c-t4 mt-6 lh-relaxed">
      ${_t('In der Konfigdatei {file} als {key} eintragen, dann neu prüfen.', { file: code('plm.config'), key: code('cad_path=' + _t('/pfad/zum/programm')) })}
      ${_t('Nicht hier in der Oberfläche, weil die Einstellungen ohne Anmeldung im ganzen Netz erreichbar sind.')}
    </div>`;
}

async function launchCad() {
  try {
    await api('/api/launch-cad', 'POST');
    toast(_t('CAD wird gestartet…'), 'ok');
  } catch { /* api() meldet den Fehler */ }
}

async function saveCheckoutDir() {
  const el = document.getElementById('st-checkout-dir');
  if (!el || el.dataset.loaded === undefined) return;   // noch nicht geladen
  const val = el.value.trim();
  // Laufende Checkouts bleiben im alten Ordner liegen — PLM sähe sie nicht mehr
  const changed = val !== (el.dataset.loaded || '').trim();
  if (changed) await loadCheckouts();
  if (changed && state.checkouts.length && !confirm(_t('{n} Checkout(s) liegen im bisherigen Verzeichnis.', { n: state.checkouts.length }) + '\n\n'
    + _t('Nach dem Wechsel zeigt PLM sie nicht mehr an, bis der alte Pfad wieder eingestellt ist. Trotzdem wechseln?'))) return;
  await api('/api/checkout-dir', 'PUT', { dir: val });
  _loadCheckoutDir();
  loadCheckouts();
  const msg = document.getElementById('st-checkout-msg');
  if (msg) { msg.textContent = _t('Gespeichert'); msg.style.color = 'var(--green)'; setTimeout(() => { msg.textContent = ''; }, 2000); }
}

// Firmenlogo für Angebote, Rechnungen und Lieferscheine. Wird sofort
// gespeichert; neu gezeichnet wird nur dieser Block, damit noch nicht
// gespeicherte Eingaben in den übrigen Feldern bleiben.
function _logoBlock(s) {
  const has = !!s.company_logo_at;
  return `<div class="fg" id="st-logo"><label class="fl">${_t('Logo auf Angeboten, Rechnungen und Lieferscheinen')}</label>
    <div class="flex wrap items-c gap-10">
      ${has ? `<img src="/api/settings/logo?v=${esc(s.company_logo_at)}" alt="Logo" class="r-sm" style="max-height:48px;max-width:200px;background:#fff;padding:4px">`
            : `<span class="fs-md c-t3">${_t('Kein Logo — die Belege zeigen den Firmennamen wie bisher')}</span>`}
      <label class="btn btn-ghost btn-sm pointer">${has ? _t('Anderes Logo…') : _t('Logo hochladen…')}
        <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" style="display:none" onchange="uploadCompanyLogo(this.files[0])"></label>
      ${has ? `<button class="btn btn-ghost btn-sm" onclick="removeCompanyLogo()">${_t('Entfernen')}</button>` : ''}
    </div>
  </div>`;
}
function _refreshLogoBlock() {
  const el = document.getElementById('st-logo');
  if (el) el.outerHTML = _logoBlock(state.settings);
}
async function uploadCompanyLogo(file) {
  if (!file) return;
  const fd = new FormData();
  fd.append('file', file);
  try { state.settings = await apiForm('/api/settings/logo', fd); } catch { return; }
  _refreshLogoBlock();
  toast(_t('Logo gespeichert'), 'ok');
}
async function removeCompanyLogo() {
  if (!confirm(_t('Logo entfernen? Die Belege zeigen dann wieder den Firmennamen.'))) return;
  state.settings = await api('/api/settings/logo', 'DELETE');
  _refreshLogoBlock();
  toast(_t('Logo entfernt'), 'ok');
}

async function saveSettings() {
  const keys = ['company_name','company_uid','company_street','company_postal_code','company_city',
    'company_country','company_phone','company_email','company_website',
    'bank_name','bank_iban','bank_bic',
    'default_tax_rate','quote_validity_days','default_payment_terms',
    'hourly_rate', 'calc_markup_pct', 'calc_scrap_pct', 'calc_round_to', 'calc_min_margin_pct',
    'invoice_footer','quote_footer','order_footer','receipt_footer','receipt_line_width','doc_lang'];   // Checkout-Pfad: eigener Knopf
  const checkboxKeys = ['receipt_show_datetime','receipt_show_customer','receipt_show_item_number','receipt_show_notes','receipt_production_prices','label_show_qr'];
  const body = {};
  keys.forEach(k => {
    const el = document.getElementById('st-' + k);
    if (el) body[k] = el.value;
  });
  checkboxKeys.forEach(k => {
    const el = document.getElementById('st-' + k);
    if (el) body[k] = el.checked ? '1' : '0';
  });
  state.settings = await api('/api/settings','PUT',body);
  toast(_t('Einstellungen gespeichert'),'ok');
}

function _showFirstRunModal(suggestedPath, configFile) {
  const id = 'first-run-modal';
  if (document.getElementById(id)) return;
  // Normale Dialog-Bausteine; z-index über allem, auch über der Benutzerwahl
  const overlay = document.createElement('div');
  overlay.id = id;
  overlay.className = 'overlay open';
  overlay.style.zIndex = 9999;
  overlay.innerHTML = `
    <div class="modal modal-md">
      <div class="modal-head"><span class="modal-title">${_t('Willkommen bei PLM')}</span></div>
      <div class="modal-body">
        <p class="fs-lg c-t2 mb-16">
          ${_t('Bitte wähle, wo die Daten (Datenbank und Dateien) gespeichert werden sollen. Der Pfad wird dauerhaft in {file} gespeichert und kann später unter Einstellungen → Speicherort geändert werden.', { file: `<code class="fs-sm code">${esc(configFile || 'plm.config')}</code>` })}
        </p>
        <div class="form-row">
          <label class="fl">${_t('Datenverzeichnis')}</label>
          <input id="fr-data-dir" class="fi" value="${esc(suggestedPath)}" placeholder="${_t('/absoluter/pfad/zum/datenverzeichnis')}">
        </div>
        <div id="fr-msg" class="fs-md" style="min-height:18px"></div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" onclick="document.getElementById('first-run-modal').remove()">${_t('Später')}</button>
        <button class="btn btn-primary" onclick="_saveFirstRunPath()">${_t('Speichern &amp; Server neu starten')}</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
}

async function _saveFirstRunPath() {
  const input = document.getElementById('fr-data-dir');
  const msg   = document.getElementById('fr-msg');
  if (!input?.value.trim()) return;
  try {
    const r = await api('/api/data-path', 'PUT', { data_dir: input.value.trim() });
    msg.textContent = r.message || _t('Gespeichert');
    msg.style.color = 'var(--green)';
    setTimeout(() => document.getElementById('first-run-modal')?.remove(), 2500);
  } catch {
    msg.textContent = _t('Fehler beim Speichern');
    msg.style.color = 'var(--red)';
  }
}

async function saveDataPath() {
  const input = document.getElementById('st-data-dir');
  const msg   = document.getElementById('st-datapath-msg');
  if (!input || !input.value.trim()) return;
  try {
    const r = await api('/api/data-path', 'PUT', { data_dir: input.value.trim() });
    msg.textContent = r.message;
    msg.style.color = 'var(--green)';
  } catch {
    msg.textContent = _t('Fehler beim Speichern');
    msg.style.color = 'var(--red)';
  }
}

// ── DATEN VERSCHIEBEN ─────────────────────────────────────────
const _MOVE_PHASES = {
  prepare: _t('Vorbereiten…'),
  copy:    _t('Kopieren…'),
  verify:  _t('Kopie wird geprüft…'),
  switch:  _t('Umschalten auf neuen Pfad…'),
  cleanup: _t('Alten Ordner löschen…'),
  done:    _t('Fertig'),
};

async function moveDataDir() {
  const input  = document.getElementById('st-move-dir');
  const target = input?.value.trim();
  const keep   = !!document.getElementById('st-move-keep')?.checked;
  const msg    = document.getElementById('st-move-msg');
  const btn    = document.getElementById('st-move-btn');
  if (!target) { toast(_t('Bitte Zielpfad angeben'), 'err'); return; }

  const warn = keep
    ? _t('Alle PLM-Daten werden dorthin kopiert. Der neue Ordner wird danach verwendet, die alten Daten bleiben erhalten.')
    : _t('Alle PLM-Daten werden dorthin verschoben. Der alte Ordner wird erst gelöscht, nachdem die Kopie geprüft wurde.');
  if (!confirm(_t('Datenverzeichnis umziehen nach:') + `\n${target}\n\n${warn}\n\n` + _t('Während des Vorgangs nicht weiterarbeiten. Fortfahren?'))) return;

  btn.disabled = true;
  msg.textContent = '';
  const prog = document.getElementById('st-move-progress');
  const bar  = document.getElementById('st-move-bar');
  const det  = document.getElementById('st-move-detail');
  bar.style.width = '0';
  det.textContent = _t('Wird gestartet…');
  prog.style.display = '';

  try {
    await api('/api/data-path/move', 'POST', { target_dir: target, keep_source: keep });
  } catch (e) {
    btn.disabled = false;
    prog.style.display = 'none';
    msg.textContent = e.message || _t('Fehler');
    msg.style.color = 'var(--red)';
    return;
  }
  _pollDataMove();
}

function _pollDataMove() {
  const btn = document.getElementById('st-move-btn');
  const msg = document.getElementById('st-move-msg');
  const bar = document.getElementById('st-move-bar');
  const det = document.getElementById('st-move-detail');
  const timer = setInterval(async () => {
    let s;
    try { s = await api('/api/data-path/move-status'); } catch { return; }
    if (!det) { clearInterval(timer); return; }

    const pct = s.total_bytes ? Math.min(100, Math.round(s.copied_bytes / s.total_bytes * 100)) : (s.running ? 0 : 100);
    bar.style.width = pct + '%';
    det.textContent = `${_MOVE_PHASES[s.phase] || s.phase} ${fmtSize(s.copied_bytes)} / ${fmtSize(s.total_bytes)} (${_t('{n} Dateien', { n: s.total_files })})`;

    if (s.running) return;
    clearInterval(timer);
    if (btn) btn.disabled = false;

    if (s.error) {
      bar.style.background = 'var(--red)';
      det.textContent = _t('Abgebrochen — die Daten am alten Ort sind unverändert.');
      msg.textContent = s.error;
      msg.style.color = 'var(--red)';
      toast(_t('Verschieben fehlgeschlagen'), 'err');
      return;
    }

    bar.style.width = '100%';
    det.textContent = s.message || _t('Fertig');
    msg.textContent = _t('Neuer Pfad aktiv');
    msg.style.color = 'var(--green)';
    toast(_t('Daten erfolgreich verschoben'), 'ok');
    document.getElementById('st-move-dir').value = '';
    _refreshDataPathInfo();
  }, 700);
}

async function _refreshDataPathInfo() {
  const d = await api('/api/data-path').catch(() => null);
  if (!d) return;
  const info = document.getElementById('st-datapath-info');
  if (info) info.innerHTML =
    `DB: <code class="select-all">${esc(d.db_path)}</code><br>${_t('Dateien:')} <code class="select-all">${esc(d.files_dir)}</code>`
    + (d.config_file ? `<br><span class="fs-sm c-t4">${_t('Konfigdatei:')} <code class="select-all">${esc(d.config_file)}</code></span>` : '');
  const inp = document.getElementById('st-data-dir');
  if (inp) inp.value = d.data_dir;
}

// ── PRINTER / NOZZLE / MATERIAL SETTINGS ──────────────────────
async function loadAndRenderPrinterConfig() {
  [state.printers, state.nozzles, state.materialPresets] = await Promise.all([
    api('/api/printers'), api('/api/nozzles'), api('/api/material-presets')
  ]);
  state._psConfigLoaded = true;
  _renderPrinterList(); _renderNozzleList(); _renderMatList();
  // populate nozzle select in material form
  const nzSel = document.getElementById('st-mat-nozzle');
  if (nzSel) nzSel.innerHTML = '<option value="">—</option>' +
    state.nozzles.map(n=>`<option value="${n.size}">${n.size} mm</option>`).join('');
}
// Drucker, der gerade in seiner Zeile bearbeitet wird (Name und Kosten)
let _editPrinterId = null;
function _renderPrinterList() {
  const el = document.getElementById('st-printers-list'); if (!el) return;
  const row = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:7px 10px;background:var(--bg2);border:1px solid var(--line);border-radius:var(--r);margin-bottom:4px';
  el.innerHTML = state.printers.length ? state.printers.map(p => p.id === _editPrinterId ? `
    <div style="${row}" onkeydown="if(event.key==='Enter')savePrinter(${p.id});else if(event.key==='Escape')editPrinter(null)">
      <input class="fi grow" id="st-pr-edit-name" style="min-width:140px" value="${esc(p.name)}" placeholder="${_t('Druckername')}">
      <input class="fi" id="st-pr-edit-cost" type="number" step="0.01" min="0" style="width:110px" value="${p.cost_per_hour ?? ''}">
      <span class="fs-md c-t3">CHF/h</span>
      <button class="btn btn-primary btn-sm" onclick="savePrinter(${p.id})">${_t('✓ Speichern')}</button>
      <button class="btn btn-ghost btn-sm" onclick="editPrinter(null)">${_t('Abbrechen')}</button>
    </div>` : `
    <div style="${row}">
      <span class="fw-medium grow">${esc(p.name)}</span>
      <span class="fs-md c-t3">${p.cost_per_hour} CHF/h</span>
      <button class="btn btn-icon btn-ghost btn-sm" onclick="editPrinter(${p.id})">✏️</button>
      <button class="btn btn-icon btn-red btn-sm" onclick="delPrinter(${p.id})">✕</button>
    </div>`).join('') : '<div class="note">' + _t('Noch keine Drucker hinterlegt.') + '</div>';
}
function _renderNozzleList() {
  const el = document.getElementById('st-nozzles-list'); if (!el) return;
  el.innerHTML = state.nozzles.length ? `<div class="flex wrap gap-6 mb-4">` +
    state.nozzles.map(n => `<div class="fs-md bg-2 bd inline-flex items-c gap-5" style="border-radius:20px;padding:3px 10px">
      <span>${n.size} mm</span>
      <button class="btn btn-icon btn-ghost btn-sm fs-md p-0" style="width:14px;height:14px" onclick="delNozzle(${n.id})">✕</button>
    </div>`).join('') + '</div>' : '<div class="note">' + _t('Noch keine Düsen hinterlegt.') + '</div>';
}
function _renderMatList() {
  const el = document.getElementById('st-mats-list'); if (!el) return;
  el.innerHTML = state.materialPresets.length ? state.materialPresets.map(m => `
    <div class="flex items-c gap-8 mb-4 box">
      <span class="fw-medium" style="min-width:60px">${esc(m.name)}</span>
      <span class="fs-md c-t3">${[m.print_temp&&m.print_temp+'°C',m.bed_temp&&_t('Bett')+' '+m.bed_temp+'°C',m.nozzle&&m.nozzle+' mm',m.filament_price_kg&&m.filament_price_kg+' CHF/kg'].filter(Boolean).join(' · ')}</span>
      <button class="btn btn-icon btn-ghost btn-sm ml-auto" onclick="editMaterialPreset(${m.id})">✏️</button>
      <button class="btn btn-icon btn-red btn-sm" onclick="delMaterialPreset(${m.id})">✕</button>
    </div>`).join('') : '<div class="note">' + _t('Noch keine Vorlagen hinterlegt.') + '</div>';
}
async function addPrinter() {
  const name = document.getElementById('st-pr-name').value.trim();
  const cost = parseFloat(document.getElementById('st-pr-cost').value)||0;
  if (!name) return toast(_t('Name fehlt'),'err');
  await api('/api/printers','POST',{name,cost_per_hour:cost});
  document.getElementById('st-pr-name').value = '';
  document.getElementById('st-pr-cost').value = '';
  await loadAndRenderPrinterConfig(); toast(_t('Drucker gespeichert'),'ok');
}
// ✏️ öffnet die Zeile zum Bearbeiten, null schliesst sie wieder
function editPrinter(id) {
  _editPrinterId = id;
  _renderPrinterList();
  if (id) document.getElementById('st-pr-edit-cost')?.select();
}
async function savePrinter(id) {
  const name = document.getElementById('st-pr-edit-name').value.trim();
  if (!name) return toast(_t('Name fehlt'),'err');
  const cost = parseFloat(document.getElementById('st-pr-edit-cost').value) || 0;
  await api(`/api/printers/${id}`,'PUT',{name, cost_per_hour:cost});
  _editPrinterId = null;
  await loadAndRenderPrinterConfig(); state._psConfigLoaded = false; toast(_t('Gespeichert'),'ok');
}
async function delPrinter(id) {
  await api(`/api/printers/${id}`,'DELETE');
  await loadAndRenderPrinterConfig(); state._psConfigLoaded = false; toast(_t('Drucker gelöscht'),'ok');
}
async function addNozzle() {
  const size = document.getElementById('st-nz-size').value.trim();
  if (!size) return toast(_t('Grösse fehlt'),'err');
  await api('/api/nozzles','POST',{size});
  document.getElementById('st-nz-size').value = '';
  await loadAndRenderPrinterConfig(); toast(_t('Düse hinzugefügt'),'ok');
}
async function delNozzle(id) {
  await api(`/api/nozzles/${id}`,'DELETE');
  await loadAndRenderPrinterConfig(); state._psConfigLoaded = false; toast(_t('Düse gelöscht'),'ok');
}
function editMaterialPreset(id) {
  const m = state.materialPresets.find(x => x.id === id); if (!m) return;
  document.getElementById('st-mat-id').value = id;
  set('st-mat-name', m.name); set('st-mat-temp', m.print_temp||'');
  set('st-mat-bed', m.bed_temp||''); set('st-mat-price', m.filament_price_kg||'');
  set('st-mat-notes', m.notes||'');
  document.getElementById('st-mat-nozzle').value = m.nozzle||'';
  document.getElementById('st-mat-add-btn').textContent = _t('✓ Speichern');
}
async function addMaterialPreset() {
  const name = document.getElementById('st-mat-name').value.trim();
  if (!name) return toast(_t('Name fehlt'),'err');
  const body = {
    name, print_temp: document.getElementById('st-mat-temp').value,
    bed_temp: document.getElementById('st-mat-bed').value,
    nozzle: document.getElementById('st-mat-nozzle').value,
    filament_price_kg: parseFloat(document.getElementById('st-mat-price').value)||null,
    notes: document.getElementById('st-mat-notes').value
  };
  const editId = document.getElementById('st-mat-id').value;
  if (editId) {
    await api(`/api/material-presets/${editId}`,'PUT',body);
    document.getElementById('st-mat-id').value = '';
    document.getElementById('st-mat-add-btn').textContent = _t('+ Vorlage hinzufügen');
  } else {
    await api('/api/material-presets','POST',body);
  }
  ['st-mat-name','st-mat-temp','st-mat-bed','st-mat-price','st-mat-notes'].forEach(f=>set(f,''));
  document.getElementById('st-mat-nozzle').value = '';
  await loadAndRenderPrinterConfig(); state._psConfigLoaded = false; toast(_t('Vorlage gespeichert'),'ok');
}
async function delMaterialPreset(id) {
  await api(`/api/material-presets/${id}`,'DELETE');
  await loadAndRenderPrinterConfig(); state._psConfigLoaded = false; toast(_t('Vorlage gelöscht'),'ok');
}

// ── FILE INDEX ────────────────────────────────────────────────
async function renderFileIndex() {
  setLeftHeader(_t('Datei-Index'), `<button class="btn btn-ghost btn-sm" onclick="exportFileIndex()">${_t('&#x1F4CB; Als CSV')}</button>`);
  closeDetail();
  const { datasets, documents } = await api('/api/file-index');

  const dsRows = datasets.map(f => `
    <tr>
      <td class="fs-md code c-t2">${esc(f.project_number)}</td>
      <td class="fs-md">${esc(f.item_number||'—')}</td>
      <td class="fs-md c-t2">${esc(f.revision||'')}</td>
      <td class="fs-md fw-medium">${esc(f.original_name)}</td>
      <td class="fs-md code c-t3">${esc(f.filename)}</td>
      <td class="fs-md ta-r c-t3">${fmtSize(f.file_size)}</td>
      <td class="fs-md c-t3">${fmtD(f.uploaded_at,'')}</td>
    </tr>`).join('');

  const docRows = documents.map(f => `
    <tr>
      <td class="fs-md code c-t2">${esc(f.project_number)}</td>
      <td class="fs-md c-t3" colspan="2">${_t('Projektdokument')}</td>
      <td class="fs-md fw-medium">${esc(f.original_name)}</td>
      <td class="fs-md code c-t3">${esc(f.filename)}</td>
      <td class="fs-md ta-r c-t3">${fmtSize(f.file_size)}</td>
      <td class="fs-md c-t3">${fmtD(f.uploaded_at,'')}</td>
    </tr>`).join('');

  const total = datasets.length + documents.length;
  const totalBytes = [...datasets,...documents].reduce((s,f) => s + (f.file_size||0), 0);

  setLeftBody(`<div style="padding:4px 0;max-width:1200px">
    <div class="fs-md c-t3 mb-16 lh-relaxed">
      ${_t('Alle gespeicherten Dateien mit ihrem <strong>angezeigten Namen</strong> und dem <strong>tatsächlichen Dateinamen</strong> auf der Festplatte.')}<br>
      ${_t('Speicherort:')} <code class="code bg-2 tag">data/files/</code>
      &nbsp;·&nbsp; ${_t('{n} Dateien', { n: total })} &nbsp;·&nbsp; ${_t('{size} gesamt', { size: fmtSize(totalBytes) })}
    </div>

    <table class="fs-md w-full" style="border-collapse:collapse">
      <thead>
        <tr style="border-bottom:2px solid var(--line)">
          <th class="fw-semi ta-l nowrap c-t3 cell">${_t('Projekt')}</th>
          <th class="fw-semi ta-l nowrap c-t3 cell">${_t('Artikel-Nr.')}</th>
          <th class="fw-semi ta-l c-t3 cell">${_t('Rev.')}</th>
          <th class="fw-semi ta-l c-t3 cell">${_t('Angezeigter Name')}</th>
          <th class="fw-semi ta-l c-t3 cell">${_t('Dateiname auf Festplatte')}</th>
          <th class="fw-semi ta-r c-t3 cell">${_t('Grösse')}</th>
          <th class="fw-semi ta-l c-t3 cell">${_t('Datum')}</th>
        </tr>
      </thead>
      <tbody>
        ${dsRows}${docRows}
        ${!total ? '<tr><td colspan="7" class="ta-c c-t3" style="padding:20px">' + _t('Keine Dateien vorhanden') + '</td></tr>' : ''}
      </tbody>
    </table>
  </div>`);

  // Store for CSV export
  window._fileIndexData = { datasets, documents };
}

function exportFileIndex() {
  const { datasets, documents } = window._fileIndexData || { datasets:[], documents:[] };
  const rows = [
    [_t('Projekt'),_t('Artikel-Nr.'),_t('Revision'),_t('Angezeigter Name'),_t('Dateiname auf Festplatte'),_t('Typ'),_t('Grösse (Bytes)'),_t('Datum')],
    ...datasets.map(f => [f.project_number, f.item_number||'', f.revision||'', f.original_name, f.filename, f.ds_type||'', f.file_size||'', fmtD(f.uploaded_at,'')]),
    ...documents.map(f => [f.project_number, '', '', f.original_name, f.filename, f.ds_type||'', f.file_size||'', fmtD(f.uploaded_at,'')])
  ];
  const csv = rows.map(r => r.map(c => '"'+String(c).replace(/"/g,'""')+'"').join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = 'data:text/csv;charset=utf-8,﻿' + encodeURIComponent(csv);
  a.download = 'datei-index.csv';
  a.click();
}
