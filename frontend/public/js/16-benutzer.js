// ── BENUTZER ──────────────────────────────────────────────────
// „Wer ist dran?" — für die Nachvollziehbarkeit, nicht als Schutz
// (HANDBUCH.md, „Benutzer“). Allein (0–1 Personen) gibt es keine
// Auswahl. Ab zwei Personen fragt PLM beim Öffnen und, nach einer Pause, bei
// der nächsten Änderung: api() bekommt dann 401 bzw. 428 und fragt hier nach.

const ROLE_LABEL = { user: 'User', superuser: 'Superuser', admin: 'Admin' };
const ROLE_HINT = {
  user: _t('ändert, gibt nicht frei'),
  superuser: _t('ändert und gibt frei'),
  admin: _t('darf alles: Einstellungen, Personen, Stammdaten löschen, Sicherungen zurückspielen'),
};

// Funktion der Person: Freitext, die Liste schlägt nur vor. Dazu die schon vergebenen.
const JOB_TITLES = [_t('Entwicklungsingenieur'), _t('Konstrukteur'), _t('Technischer Zeichner'), _t('Projektleiter'),
  _t('Produktmanager'), _t('Fertigung'), _t('Qualitätssicherung'), _t('Einkauf'), _t('Geschäftsführung')];
function _jobTitleList(users) {
  const all = [...new Set([...JOB_TITLES, ...(users || []).map(u => u.job_title).filter(Boolean)])];
  return `<datalist id="job-titles">${all.map(t => `<option value="${esc(t)}">`).join('')}</datalist>`;
}
// Funktion klein unter dem Namen
const _jobLine = u => u?.job_title ? `<span class="user-job">${esc(u.job_title)}</span>` : '';

async function loadSession() {
  try { state.session = await api('/api/session'); } catch { state.session = null; }
  _renderUserChip();
  return state.session;
}

// Allein oder ohne Personen darf man alles — wie vor der Benutzerverwaltung
function currentRole() {
  const s = state.session;
  return !s || s.mode !== 'team' ? 'admin' : (s.user?.role || null);
}
function canRelease() { return ['superuser', 'admin'].includes(currentRole()); }
function isAdmin() { return currentRole() === 'admin'; }

function _renderUserChip() {
  _renderFeedbackButton();
  const el = document.getElementById('tb-user');
  if (!el) return;
  const s = state.session;
  if (!s || s.mode === 'none') { el.style.display = 'none'; return; }
  const u = s.user;
  el.style.display = '';
  el.style.borderColor = u?.color || '';
  el.innerHTML = u
    ? `${_avatar(u.name, 22, u.color)}<span class="tb-user-name">${esc(u.name)}</span>`
    : '<span class="tb-user-name">' + _t('Wer ist dran?') + '</span>';
  el.title = (u?.job_title ? u.job_title + ' — ' : '') + (s.mode === 'team' ? _t('Person wechseln') : _t('Personen verwalten'));
}

async function onUserChip() {
  if (state.session?.mode === 'team') return askWhoIsThere('switch');
  await gotoView('settings');
  _stTab('benutzer');
}

// Nach einem Wechsel ändern sich die Rechte — was davon abhängt, neu zeichnen
function _afterUserChange() {
  loadTimer();   // jede Person hat ihre eigene Stoppuhr
  checkTimeReminder();   // vergessene Zeit der neuen Person
  // Kein Admin mehr: ERP-Tab der Historie schliessen (Ansicht und Tab im Detail)
  if (!isAdmin() && state.view === 'erplog') return gotoView('changelog');
  if (!isAdmin() && document.querySelector('#od-log, #dd-log, #cd-log, #sd-log, #po-log')) closeDetail();
  if (state.view === 'erplog') renderChangelog('erp');
  else if (state.view === 'changelog') renderChangelog('plm');   // ERP-Tab ein- oder ausblenden
  else if (state.view === 'settings') renderSettings();
  else if (state.view === 'dashboard') renderDashboard();   // Rückmeldungen nur für Admins
  else if (state.item && document.getElementById('it-sheet')) renderItemDetail(state.item, state.activeRevId);
  // Zeiten im offenen Auftrag: Bearbeiten nur bei eigenen Einträgen (ausser Admin)
  if (_teOrderId && document.getElementById('time-entries-list')) loadTimeEntries(_teOrderId);
}

// Kacheln alphabetisch; beim Nachfragen ist die bisherige Person markiert
// openFeedback: offene Rückmeldungen — markiert bei den Admins, die sie bearbeiten
// Immer alphabetisch: Jede Kachel bleibt an ihrem Platz, die bisherige Person ist nur markiert
const _userByName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' }) || a.id - b.id;
function _whoTiles(users, currentId, openFeedback = 0) {
  const list = [...users].sort(_userByName);
  return list.map(u => `<button type="button" class="who-tile${u.id === currentId ? ' current' : ''}" data-id="${u.id}"${
      /^#[0-9a-f]{6}$/i.test(u.color || '') ? ` style="--uc:${u.color}"` : ''}>
      ${_avatar(u.name, 44, u.color)}
      <span class="who-name">${esc(u.name)}</span>
      ${u.job_title ? `<span class="who-job">${esc(u.job_title)}</span>` : ''}
      ${u.has_pin ? '<span class="who-pin-tag">PIN</span>' : ''}
      ${u.role === 'admin' && openFeedback > 0 ? `<span class="who-badge" title="${esc(_t(openFeedback === 1
        ? '1 offene Rückmeldung — als Admin anmelden, um sie zu bearbeiten'
        : '{n} offene Rückmeldungen — als Admin anmelden, um sie zu bearbeiten', { n: openFeedback }))}">✉ ${openFeedback}</span>` : ''}
    </button>`).join('');
}

// kind: 'select' beim Öffnen (ohne Abbrechen), 'confirm' nach einer Pause,
// 'switch' über den Namen oben. Liefert true, sobald jemand gewählt ist.
// Mehrere Anfragen, die gleichzeitig nachfragen, teilen sich ein Fenster.
let _whoPromise = null;
function askWhoIsThere(kind = 'select') {
  if (_whoPromise) return _whoPromise;
  _whoPromise = (async () => {
    const s = await loadSession();
    if (!s || s.mode !== 'team') return true;   // allein: nichts zu wählen
    return new Promise(resolve => _showWhoOverlay(kind, s, resolve));
  })().finally(() => { _whoPromise = null; });
  return _whoPromise;
}

function _showWhoOverlay(kind, s, done) {
  const cur = kind === 'select' ? null : (s.user?.id || null);
  const cancellable = kind !== 'select';
  const title = kind === 'confirm' && s.user ? _t('Weiter als {name}?', { name: esc(s.user.name) }) : _t('Wer ist dran?');
  const sub = kind === 'confirm'
    ? _t('Nach einer Pause kurz nachgefragt, damit die Änderung unter dem richtigen Namen steht.')
    : _t('Änderungen erscheinen in der Historie unter diesem Namen.');
  const ov = document.createElement('div');
  ov.className = 'who-overlay';
  ov.innerHTML = `<div class="who-card" role="dialog" aria-modal="true" aria-labelledby="who-title">
      <div class="who-title" id="who-title">${title}</div>
      <div class="who-sub">${sub}</div>
      <div class="who-grid">${_whoTiles(s.users, cur, s.open_feedback)}</div>
      <form class="who-pin" hidden>
        <label class="fl" for="who-pin-input"></label>
        <div class="flex gap-8">
          <input class="fi" id="who-pin-input" type="password" autocomplete="off" maxlength="64">
          <button class="btn btn-primary btn-sm" type="submit">OK</button>
        </div>
        <div class="who-err"></div>
      </form>
      ${cancellable ? '<div class="who-foot"><button type="button" class="btn btn-ghost btn-sm" data-cancel>' + _t('Abbrechen') + '</button></div>' : ''}
    </div>`;
  document.body.appendChild(ov);

  // Tastatur: Tab bleibt im Fenster, Pfeile und Anfangsbuchstabe wählen die Kachel,
  // Enter nimmt sie — mit PIN springt der Fokus ins PIN-Feld, dort wieder Enter
  const onKey = e => {
    if (e.key === 'Escape' && cancellable) { e.preventDefault(); finish(false); return; }
    if (e.key === 'Tab') {
      const f = [...ov.querySelectorAll('button, input')].filter(el => !el.disabled && !el.closest('[hidden]'));
      if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      const next = i < 0 ? (e.shiftKey ? f.length - 1 : 0) : (i + (e.shiftKey ? -1 : 1) + f.length) % f.length;
      e.preventDefault();
      f[next].focus();
      return;
    }
    const tiles = [...ov.querySelectorAll('.who-tile')];
    const at = tiles.indexOf(document.activeElement);
    if (at < 0 || e.ctrlKey || e.metaKey || e.altKey) return;
    let to = -1;
    const cols = Math.max(1, tiles.filter(t => t.offsetTop === tiles[0].offsetTop).length);
    if (e.key === 'ArrowRight') to = Math.min(at + 1, tiles.length - 1);
    else if (e.key === 'ArrowLeft') to = Math.max(at - 1, 0);
    else if (e.key === 'ArrowDown') to = Math.min(at + cols, tiles.length - 1);
    else if (e.key === 'ArrowUp') to = Math.max(at - cols, 0);
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = tiles.length - 1;
    else if (e.key.length === 1 && /\p{L}|\d/u.test(e.key)) {
      // Nächste Person mit diesem Anfangsbuchstaben, nach der aktuellen weiter
      const k = e.key.toLocaleLowerCase();
      for (let n = 1; n <= tiles.length && to < 0; n++) {
        const t = tiles[(at + n) % tiles.length];
        if (t.querySelector('.who-name').textContent.trim().toLocaleLowerCase().startsWith(k)) to = (at + n) % tiles.length;
      }
    }
    if (to >= 0) { e.preventDefault(); tiles[to].focus(); }
  };
  const finish = ok => { ov.remove(); document.removeEventListener('keydown', onKey, true); done(ok); };
  document.addEventListener('keydown', onKey, true);
  ov.querySelector('[data-cancel]')?.addEventListener('click', () => finish(false));

  const pinForm = ov.querySelector('.who-pin');
  let picked = null;
  const showPin = (user, err) => {
    picked = user;
    pinForm.hidden = false;
    pinForm.querySelector('label').textContent = _t('PIN für {name}', { name: user.name });
    pinForm.querySelector('.who-err').textContent = err || '';
    const inp = pinForm.querySelector('input');
    inp.value = '';
    inp.focus();
  };
  // Direkt mit fetch: Ein falscher PIN soll hier stehen, nicht als Meldung unten
  const choose = async (user, pin) => {
    const r = await fetch(API + '/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-PLM-Lang': LANG },
      body: JSON.stringify({ user_id: user.id, pin }) });
    const body = await r.json().catch(() => ({}));
    if (r.ok) { state.session = body; _renderUserChip(); finish(true); _afterUserChange(); return; }
    if (body.pin_required) return showPin(user, pin ? body.error : '');
    toast(body.error || _t('Auswahl fehlgeschlagen'), 'err');
  };
  ov.querySelectorAll('.who-tile').forEach(t => t.addEventListener('click', () => {
    const u = s.users.find(x => x.id === Number(t.dataset.id));
    ov.querySelectorAll('.who-tile').forEach(x => x.classList.toggle('picked', x === t));
    // Wer nach einer Pause nur weitermacht, braucht keine PIN — der Server entscheidet
    if (u.has_pin && u.id !== cur) showPin(u);
    else { pinForm.hidden = true; choose(u); }
  }));
  pinForm.addEventListener('submit', e => { e.preventDefault(); if (picked) choose(picked, pinForm.querySelector('input').value); });
  (ov.querySelector('.who-tile.current') || ov.querySelector('.who-tile'))?.focus();
}

// ── EINSTELLUNGEN → BENUTZER ──────────────────────────────────
let _usersCache = [];
async function _renderUsersSettings() {
  const box = document.getElementById('st-users-box');
  if (!box) return;
  const [users, s] = await Promise.all([api('/api/users').catch(() => []), loadSession()]);
  _usersCache = users;
  box.innerHTML = _usersPanel(users, s, isAdmin());
}

// Nur Admins verwalten Personen; alle anderen sehen die Liste ohne Knöpfe.
// Der letzte aktive Admin lässt sich weder deaktivieren noch herabstufen.
function _usersPanel(users, s, admin) {
  const mode = s?.mode || 'none';
  const active = users.filter(u => u.active);
  const inactive = users.filter(u => !u.active);
  const lastAdmin = u => u.role === 'admin' && active.filter(x => x.role === 'admin').length <= 1;
  const ONLY_ADMIN = _t('Es braucht immer mindestens einen aktiven Admin');
  const roleChip = u => `<span class="chip">${esc(ROLE_LABEL[u.role] || u.role)}</span>`;
  const roleSelect = u => lastAdmin(u)
    ? `<span title="${ONLY_ADMIN}" class="inline-flex"><select class="fs w-auto" disabled><option>Admin</option></select></span>`
    : `<select class="fs w-auto" onchange="_saveUser(${u.id}, { role: this.value })">
        ${['user', 'superuser', 'admin'].map(r => `<option value="${r}"${u.role === r ? ' selected' : ''}>${ROLE_LABEL[r]}</option>`).join('')}
      </select>`;
  const intro = {
    none: _t('Noch keine Personen. Trägst du deinen Namen ein, steht er in der Historie und bei Freigaben — sonst ändert sich nichts.'),
    single: _t('Allein: PLM fragt nicht, wer dran ist, alles läuft unter diesem Namen. Ab der zweiten Person fragt PLM beim Öffnen „Wer ist dran?“.'),
    team: _t('Team: PLM fragt beim Öffnen „Wer ist dran?“ und nach einer Pause bei der nächsten Änderung noch einmal kurz nach. Ein Klick auf den Namen oben wechselt die Person.'),
  }[mode];

  // Klick auf den Avatar wählt die Farbe — sie erscheint auf der Kachel bei „Wer ist dran?"
  const editRow = u => `<div class="user-row">
      <label class="user-color" title="${_t('Farbe ändern — erscheint auf der Kachel bei „Wer ist dran?“')}">${_avatar(u.name, 30, u.color)}
        <input type="color" value="${esc(u.color || '#9db4ff')}" onchange="_saveUser(${u.id}, { color: this.value })"></label>
      <input class="fi grow" style="min-width:120px" value="${esc(u.name)}" onchange="_saveUser(${u.id}, { name: this.value })" aria-label="${_t('Name')}">
      <input class="fi grow" style="min-width:140px;max-width:220px" list="job-titles" maxlength="60" value="${esc(u.job_title || '')}"
        placeholder="${_t('Funktion')}" onchange="_saveUser(${u.id}, { job_title: this.value })" aria-label="${_t('Funktion')}"
        title="${_t('Funktion der Person, z.B. Konstrukteur — aus der Liste oder frei')}">
      <input class="fi grow" type="email" style="min-width:170px;max-width:240px" maxlength="120" value="${esc(u.email || '')}"
        placeholder="${_t('E-Mail')}" onchange="_saveUser(${u.id}, { email: this.value })" aria-label="${_t('E-Mail')}"
        title="${_t('Steht als Ansprechpartner auf Angebot, Auftrag und Rechnung — leer: fehlt dort einfach')}">
      <input class="fi" type="tel" style="width:140px" maxlength="40" value="${esc(u.phone || '')}"
        placeholder="${_t('Telefon')}" onchange="_saveUser(${u.id}, { phone: this.value })" aria-label="${_t('Telefon')}"
        title="${_t('Steht als Ansprechpartner auf Angebot, Auftrag und Rechnung — leer: fehlt dort einfach')}">
      <span class="inline-flex items-c shrink-0 gap-4" title="${_t('Stundensatz dieser Person — leer: es gilt der Standard-Stundensatz')}">
        <input class="fi" type="number" min="0" step="1" style="width:90px" value="${u.hourly_rate ?? ''}"
          placeholder="${stdRate > 0 ? stdRate : _t('Satz')}" onchange="_saveUser(${u.id}, { hourly_rate: this.value })" aria-label="${_t('Stundensatz (CHF/h)')}">
        <span class="fs-sm c-t3">CHF/h</span></span>
      ${mode === 'team' ? roleSelect(u) : roleChip(u)}
      <button class="btn btn-ghost btn-sm" onclick="openUserTimeReport(${u.id})" title="${_t('Für welche Projekte und Aufträge diese Person wie viel gearbeitet hat')}">${_t('⏱ Zeiten')}</button>
      ${mode !== 'team' ? '' : u.id === s?.user?.id
        ? `<button class="btn btn-ghost btn-sm" onclick="openOwnPinModal()">${u.has_pin ? _t('PIN ändern') : _t('PIN setzen')}</button>`
        : u.has_pin
          ? `<button class="btn btn-ghost btn-sm" onclick="_resetUserPin(${u.id})" title="${_t('Entfernt die PIN, z. B. wenn sie vergessen ist. Eine neue setzt die Person danach selbst.')}">${_t('PIN zurücksetzen')}</button>`
          : `<span class="chip" title="${_t('Eine PIN setzt jede Person selbst unter Einstellungen → Benutzer')}">${_t('ohne PIN')}</span>`}
      ${mode !== 'team' ? '' : lastAdmin(u)
        ? `<span class="chip" title="${ONLY_ADMIN}">${_t('einziger Admin')}</span>`
        : `<button class="btn btn-ghost btn-sm" onclick="_saveUser(${u.id}, { active: false })" title="${_t('Bleibt in der Historie, steht aber nicht mehr zur Auswahl')}">${_t('Deaktivieren')}</button>`}
    </div>`;
  const stdRate = parseFloat(state.settings?.hourly_rate) || 0;
  const readRow = u => `<div class="user-row">${_avatar(u.name, 30, u.color)}<span class="flex col grow">${esc(u.name)}${_jobLine(u)}</span>
    ${[u.phone, u.email].filter(Boolean).map(x => `<span class="fs-sm c-t3">${esc(x)}</span>`).join('')}${roleChip(u)}</div>`;
  const rows = [...active].sort(_userByName).map(admin ? editRow : readRow).join('');
  const noPin = mode === 'team' && admin && active.some(u => u.role === 'admin' && !u.has_pin);

  return `
    <div class="fs-md c-t3 mb-12 lh-relaxed">${intro}</div>
    ${!admin ? '<div class="st-notice">' + _t('Personen verwalten dürfen nur Admins.') + '</div>' : ''}
    ${noPin ? `<div class="st-notice">${_t('Ohne PIN kann jede Person die Admin-Kachel wählen — und damit auch Personen verwalten. Wer das verhindern will, setzt beim Admin eine PIN.')}</div>` : ''}
    ${admin ? _jobTitleList(users) : ''}
    ${rows ? `<div class="flex col gap-6">${rows}</div>` : ''}
    ${rows && admin ? '<div class="fs-sm c-t4 mt-6">' + _t('Klick auf den farbigen Kreis ändert die Farbe der Person.') + ' '
      + _t('Der Stundensatz gilt für die Zeiten der Person und ergibt die Entwicklungskosten im Datenblatt; leer = Standard-Stundensatz ({rate}).',
        { rate: stdRate > 0 ? fmtCHF(stdRate) + '/h' : _t('nicht gesetzt') }) + '</div>' : ''}
    ${admin && rows ? `<div class="fs-sm mt-4"><a href="#" onclick="event.preventDefault();openUserTimeReport('none')" class="c-t3">${_t('Zeiten ohne Person anzeigen')}</a></div>` : ''}
    ${admin ? `<div class="user-row" style="margin-top:${rows ? '12px' : '0'}">
      <input class="fi grow" id="st-user-new" style="min-width:120px" placeholder="${mode === 'none' ? _t('Dein Name') : _t('Name der neuen Person')}"
        onkeydown="if(event.key==='Enter')_addUser()">
      <input class="fi grow" id="st-user-new-job" style="min-width:140px;max-width:220px" list="job-titles" maxlength="60"
        placeholder="${_t('Funktion (optional)')}" onkeydown="if(event.key==='Enter')_addUser()">
      ${mode !== 'none' ? `<select class="fs w-auto" id="st-user-new-role">
        ${['user', 'superuser', 'admin'].map(r => `<option value="${r}">${ROLE_LABEL[r]}</option>`).join('')}</select>` : ''}
      <button class="btn btn-primary btn-sm" onclick="_addUser()">${mode === 'none' ? _t('Speichern') : _t('+ Person')}</button>
    </div>` : ''}
    ${inactive.length ? `<div class="sep-label" style="margin-top:20px">${_t('Deaktiviert')}</div>
      <div class="flex col gap-6">${inactive.map(u => `<div class="user-row" style="opacity:.7">
        ${_avatar(u.name, 30, u.color)}<span class="grow">${esc(u.name)}</span>
        ${admin ? `<button class="btn btn-ghost btn-sm" onclick="_saveUser(${u.id}, { active: true })">${_t('Aktivieren')}</button>` : ''}</div>`).join('')}</div>` : ''}
    ${mode === 'team' ? `<div class="sep-label" style="margin-top:20px">${_t('Nachfragen nach einer Pause')}</div>
      <div class="fs-md c-t2 flex items-c gap-8">
        ${admin ? _t('Nach {input} Minuten ohne Aktivität bei der nächsten Änderung nachfragen (0 = nie)', { input: `<input class="fi" type="number" min="0" step="5" style="width:80px" value="${s.idle_minutes || 0}"
          onchange="_saveIdleMinutes(this.value)">` })
          : (s.idle_minutes ? _t('Nach {n} Minuten ohne Aktivität fragt PLM bei der nächsten Änderung nach.', { n: s.idle_minutes }) : _t('PLM fragt nach einer Pause nicht nach.'))}
      </div>` : ''}
    <div class="sep-label" style="margin-top:20px">${_t('Rollen')}</div>
    <div class="fs-md grid" style="grid-template-columns:auto 1fr;gap:4px 14px">
      ${['user', 'superuser', 'admin'].map(r => `<b class="c-t1">${ROLE_LABEL[r]}</b><span class="c-t3">${ROLE_HINT[r]}</span>`).join('')}
    </div>`;
}

async function _saveUser(id, patch) {
  try { await api(`/api/users/${id}`, 'PUT', patch); toast(_t('Gespeichert'), 'ok'); } catch {}
  await _renderUsersSettings();
}
// Fremde PIN nur entfernen — die neue setzt die Person selbst, niemand sonst kennt sie
async function _resetUserPin(id) {
  const name = _usersCache.find(u => u.id === id)?.name || '';
  if (!confirm(_t('PIN von {name} zurücksetzen? {name} kann danach ohne PIN gewählt werden und setzt selbst eine neue.', { name }))) return;
  await _saveUser(id, { pin: null });
}
// Eigene PIN: neue zweimal eintippen, die bisherige zur Bestätigung
function openOwnPinModal(remove = false) {
  const has = !!state.session?.user?.has_pin;
  const pw = (id, label) => `<div class="fg"><label class="fl" for="${id}">${label}</label>
    <input class="fi" id="${id}" type="password" autocomplete="new-password" maxlength="64"></div>`;
  _showDynModal(`<div class="modal modal-xs">
    <div class="modal-head"><div class="modal-title">${remove ? _t('PIN entfernen') : has ? _t('PIN ändern') : _t('PIN setzen')}</div></div>
    <form class="modal-body flex col gap-4" id="own-pin-form">
      <div class="fs-md c-t3 mb-8 lh-relaxed">${remove
        ? _t('Ohne PIN kann jede Person an diesem Gerät deine Kachel wählen.')
        : _t('Die PIN wird abgefragt, wenn jemand zu dir wechselt — nicht, wenn du nach einer Pause weitermachst. 4 bis 64 Zeichen: Ziffern, Buchstaben und Sonderzeichen, also auch ein normales Passwort. Gespeichert wird nur ein nicht umkehrbarer Hash — auch Admins sehen sie nie.')}</div>
      ${has ? pw('own-pin-cur', _t('Bisherige PIN')) : ''}
      ${remove ? '' : pw('own-pin-new', _t('Neue PIN')) + pw('own-pin-rep', _t('Neue PIN wiederholen'))}
      <div id="own-pin-err" class="fs-md c-red" style="min-height:18px"></div>
      <button type="submit" hidden></button>
    </form>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Abbrechen')}</button>
      <button class="btn ${remove ? 'btn-red' : 'btn-primary'}" onclick="_saveOwnPin(${remove})">${remove ? _t('Entfernen') : _t('Speichern')}</button>
    </div>
  </div>`);
  document.getElementById('own-pin-form').addEventListener('submit', e => { e.preventDefault(); _saveOwnPin(remove); });
  document.querySelector('#own-pin-form input')?.focus();
}
async function _saveOwnPin(remove) {
  const err = document.getElementById('own-pin-err');
  const pin = remove ? null : V('own-pin-new');
  if (!remove && pin !== V('own-pin-rep')) { err.textContent = _t('Die beiden PINs stimmen nicht überein'); return; }
  // Direkt mit fetch: Fehler gehören in den Dialog, nicht als Meldung unten
  const r = await fetch(API + '/api/session/pin', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-PLM-Lang': LANG },
    body: JSON.stringify({ pin, current_pin: document.getElementById('own-pin-cur')?.value }) });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) { err.textContent = body.error || _t('Speichern fehlgeschlagen'); return; }
  _hideDynModal();
  toast(remove ? _t('PIN entfernt') : _t('PIN gespeichert'), 'ok');
  await loadSession();
  if (state.view === 'settings') renderSettings();
}

async function _addUser() {
  const name = V('st-user-new').trim();
  if (!name) return;
  try {
    await api('/api/users', 'POST', { name, role: V('st-user-new-role') || 'user', job_title: V('st-user-new-job').trim() });
    toast(_t('{name} angelegt', { name }), 'ok');
  } catch { return; }
  await _renderUsersSettings();
}
async function _saveIdleMinutes(v) {
  try { await api('/api/settings', 'PUT', { user_idle_minutes: String(Math.max(0, parseFloat(v) || 0)) }); toast(_t('Gespeichert'), 'ok'); } catch {}
  await loadSession();
}


// ── ZEITEN EINER PERSON ───────────────────────────────────────
// Für welche Projekte (und Teile) und Aufträge jemand wie viel gearbeitet hat.
// Nur für Admins; Kosten zum beim Erfassen festgehaltenen Satz.
let _tr = { id: null, preset: 'year', from: '', to: '', open: new Set() };
const _ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function _trRange(preset) {
  const n = new Date(), y = n.getFullYear(), m = n.getMonth();
  return {
    month: [new Date(y, m, 1), new Date(y, m + 1, 0)],
    lastmonth: [new Date(y, m - 1, 1), new Date(y, m, 0)],
    year: [new Date(y, 0, 1), new Date(y, 11, 31)],
    lastyear: [new Date(y - 1, 0, 1), new Date(y - 1, 11, 31)],
    all: [null, null],
  }[preset]?.map(d => d ? _ymd(d) : '') || [_tr.from, _tr.to];
}
async function openUserTimeReport(id) {
  _tr = { id, preset: 'year', from: '', to: '', open: new Set() };
  [_tr.from, _tr.to] = _trRange('year');
  await _trLoad();
}
function _trPreset(p) { _tr.preset = p; [_tr.from, _tr.to] = _trRange(p); _tr.open.clear(); _trLoad(); }
function _trDates() { _tr.preset = 'custom'; _tr.from = V('tr-from'); _tr.to = V('tr-to'); _trLoad(); }
function _trToggle(key) { _tr.open.has(key) ? _tr.open.delete(key) : _tr.open.add(key); _trLoad(true); }
let _trData = null;
async function _trLoad(cached) {
  if (!cached || !_trData) {
    const q = new URLSearchParams({ ...(_tr.from && { from: _tr.from }), ...(_tr.to && { to: _tr.to }) });
    try { _trData = await api(`/api/users/${_tr.id}/time-report?${q}`); } catch { return; }
  }
  const scroll = document.querySelector('#dynModal .modal-body')?.scrollTop;
  _showDynModal(_trHtml(_trData));
  if (cached && scroll) document.querySelector('#dynModal .modal-body').scrollTop = scroll;
}

function _trHtml(d) {
  const u = d.user, t = d.total;
  const num = 'font-family:var(--mono);font-size:var(--fs-md);text-align:right;white-space:nowrap';
  const cost = o => o.cost != null ? fmtCHF(o.cost) : '<span class="c-t4">—</span>';
  const bar = (h, color) => {
    const pct = t.hours > 0 ? Math.round(h / t.hours * 100) : 0;
    return `<div class="flex items-c gap-8" style="min-width:100px">
      <div class="bg-3 grow r-xs clip" style="height:6px">
        <div class="h-full" style="width:${pct}%;background:${/^#[0-9a-f]{6}$/i.test(color || '') ? color : 'var(--blue)'}"></div></div>
      <span class="fs-sm ta-r c-t3" style="width:34px">${pct}%</span></div>`;
  };
  const presets = [['month', _t('Dieser Monat')], ['lastmonth', _t('Letzter Monat')], ['year', _t('Dieses Jahr')],
    ['lastyear', _t('Letztes Jahr')], ['all', _t('Alles')]];
  const tile = (label, val, sub = '') => `<div class="grow box" style="min-width:120px">
    <div class="caps">${label}</div>
    <div class="mono fw-semi mt-2 fs-xl">${val}</div>
    ${sub ? `<div class="fs-sm c-t4">${sub}</div>` : ''}</div>`;

  // Gelöschtes bleibt mit Nummer und Name von damals, ohne Link
  const gone = `<span class="chip c-red ml-6" style="border-color:var(--red-line)" title="${_t('Gelöscht — die Zeiten bleiben als geleistete Arbeit erhalten')}">${_t('gelöscht')}</span>`;
  const projRows = d.projects.map((p, idx) => {
    const key = 'p' + idx, open = _tr.open.has(key);
    return `<tr class="pointer" onclick="_trToggle('${key}')">
        <td><span class="c-t4" style="display:inline-block;width:12px">${open ? '▾' : '▸'}</span>
          ${p.color ? `<span style="width:9px;height:9px;border-radius:50%;background:${esc(p.color)};display:inline-block;margin-right:4px"></span>` : ''}
          <span class="fs-sm mono c-t3">${esc(p.number || '')}</span> ${esc(p.name || (p.deleted ? _t('Gelöschtes Projekt') : _t('Ohne Projekt')))}${p.deleted ? gone : ''}
          <span class="fs-sm c-t4">· ${_t('{n} Teile', { n: p.items.filter(i => !i.project_level).length })}</span></td>
        <td style="${num}">${_fmtDur(p.hours)}</td><td>${bar(p.hours, p.color)}</td><td style="${num}">${cost(p)}</td>
      </tr>${open ? p.items.map(i => `<tr class="bg-2">
        <td style="padding-left:34px">${i.project_level
          ? `<span class="fs-md c-t2">📁 ${_t('Direkt am Projekt')}</span>`
          : i.deleted
          ? `<span class="fs-md c-t3">${esc(i.name || _t('Gelöschtes Teil'))}</span>${gone}`
          : `<span class="inline-flex items-c pointer gap-6" onclick="_hideDynModal();gotoPlmItem(${i.id})" title="${_t('Item öffnen')}">
          ${_itemChip(i.item_type, 14)}<span class="fs-sm mono c-blue">${esc(i.item_number)}</span>
          <span class="fs-md">${esc(i.name)}</span></span>`}
          <span class="fs-sm c-t4">· ${_t('zuletzt {date}', { date: fmtD(i.last) })}</span></td>
        <td style="${num}">${_fmtDur(i.hours)}</td><td></td><td style="${num}">${cost(i)}</td></tr>`).join('') : ''}`;
  }).join('');

  const orderRows = d.orders.map(o => `<tr${o.deleted ? '' : ` style="cursor:pointer" onclick="_hideDynModal();gotoView('orders');openOrderDetail(${o.id})" title="${_t('Auftrag öffnen')}"`}>
      <td>${o.deleted
        ? `<span class="c-t3">${esc(o.title || _t('Gelöschter Auftrag'))}</span>${gone}`
        : `<span class="fs-sm mono c-blue">${esc(o.number)}</span> ${esc(o.title || '')}`}</td>
      <td style="${num}">${_fmtDur(o.hours)}${o.billable_hours > 0 ? `<div class="fs-sm c-green">${_t('{time} verrechenbar', { time: _fmtDur(o.billable_hours) })}</div>` : ''}</td>
      <td>${bar(o.hours)}</td><td style="${num}">${cost(o)}</td></tr>`).join('');

  const maxM = Math.max(...d.months.map(m => m.hours), 0);
  const months = d.months.length > 1 ? `<div class="sep-label">${_t('Verlauf')}</div>
    <div class="flex gap-4 items-e" style="height:80px;overflow-x:auto;padding-bottom:2px">
      ${d.months.map(m => `<div class="flex col items-c grow gap-3 h-full jc-end" style="min-width:26px" title="${esc(m.month)}: ${_fmtDur(m.hours)}">
        <div class="w-full" style="max-width:28px;height:${Math.max(2, Math.round(m.hours / maxM * 58))}px;background:${/^#[0-9a-f]{6}$/i.test(u?.color || '') ? u.color : 'var(--blue)'};border-radius:3px 3px 0 0"></div>
        <span class="fs-2xs c-t4">${esc(m.month.slice(5))}.${esc(m.month.slice(2, 4))}</span></div>`).join('')}
    </div>` : '';

  const head = tag => `<thead><tr><th>${tag}</th><th class="ta-r">${_t('Stunden')}</th><th>${_t('Anteil')}</th><th class="ta-r">${_t('Kosten')}</th></tr></thead>`;
  return `<div class="modal modal-lg">
    <div class="modal-head">
      <div class="modal-title flex items-c gap-10">
        ${u ? _avatar(u.name, 28, u.color) : ''}
        <span>${u ? _t('Zeiten von {name}', { name: esc(u.name) }) : _t('Zeiten ohne Person')}</span>
        ${u?.job_title ? `<span class="fs-md fw-normal c-t3">${esc(u.job_title)}</span>` : ''}
      </div>
      <button class="btn btn-icon btn-ghost" onclick="_hideDynModal()">✕</button>
    </div>
    <div class="modal-body flex col scroll-y gap-12" style="max-height:75vh">
      <div class="flex wrap items-c gap-6">
        ${presets.map(([k, l]) => `<button class="btn btn-sm ${_tr.preset === k ? 'btn-primary' : 'btn-ghost'}" onclick="_trPreset('${k}')">${l}</button>`).join('')}
        <span class="inline-flex items-c ml-auto gap-4">
          <input type="date" id="tr-from" class="fi w-auto" value="${esc(_tr.from)}" onchange="_trDates()" aria-label="${_t('Von')}">
          <span class="c-t4">–</span>
          <input type="date" id="tr-to" class="fi w-auto" value="${esc(_tr.to)}" onchange="_trDates()" aria-label="${_t('Bis')}">
        </span>
      </div>
      <div class="flex wrap gap-8">
        ${tile(_t('Stunden'), _fmtDur(t.hours), _t('{n} Einträge', { n: t.entries || 0 }))}
        ${tile(_t('Kosten'), t.cost != null ? fmtCHF(t.cost) : '—', t.unpriced_hours > 0 ? _t('{time} ohne Satz', { time: _fmtHours(t.unpriced_hours) }) : (d.hourly_rate ? _t('heute {rate}/h', { rate: fmtCHF(d.hourly_rate) }) : ''))}
        ${tile(_t('Projekte'), d.projects.length, _t('{n} Aufträge', { n: d.orders.length }))}
        ${t.billable_hours > 0 ? tile(_t('Verrechenbar'), _fmtDur(t.billable_hours)) : ''}
      </div>
      ${!t.hours ? `<div class="fs-md ta-c c-t3" style="padding:16px 0">${_t('Keine Zeiten in diesem Zeitraum')}</div>` : ''}
      ${months}
      ${d.projects.length ? `<div class="sep-label">${_t('Projekte (PLM)')}</div>
        <div class="tbl-wrap"><table>${head(_t('Projekt'))}<tbody>${projRows}</tbody></table></div>` : ''}
      ${d.orders.length ? `<div class="sep-label">${_t('Aufträge (ERP)')}</div>
        <div class="tbl-wrap"><table>${head(_t('Auftrag'))}<tbody>${orderRows}</tbody></table></div>` : ''}
    </div>
    <div class="modal-foot"><button class="btn btn-ghost" onclick="_hideDynModal()">${_t('Schliessen')}</button></div>
  </div>`;
}
