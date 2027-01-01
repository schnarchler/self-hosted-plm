// ═══════════════════════════════════════════════════════════════
// Nur ein PLM-Tab: Öffnet sich PLM in einem neuen Tab — zweiter Start,
// Strg+Klick, Adresse eingetippt —, schliesst sich der bisherige.
//
// Ein Skript kann nicht zu einem anderen Tab wechseln. Deshalb bleibt der
// neue, der ohnehin vorne ist, und der alte geht. Schliessen darf ein Skript
// nur einen Tab, den ein Skript geöffnet hat (wie der Startbildschirm es
// tut); ein anderer zeigt stattdessen, dass PLM jetzt im anderen Tab läuft.
// Ebenso ein Tab mit offenem Dialog — darin stehen vielleicht Eingaben.
//
// BroadcastChannel erreicht nur Tabs desselben Browsers mit derselben Adresse
// (z.B. localhost:3000). Andere PCs im Netz bleiben unberührt.
// ═══════════════════════════════════════════════════════════════
const _TAB_ID = Math.random().toString(36).slice(2);
let _tabChan = null;
let _tabClaimAt = 0;        // seit wann dieser Tab der aktive ist
let _tabInactive = false;

// Dieser Tab wird der aktive — die anderen treten zurück
function _tabClaim() {
  _tabInactive = false;
  _tabClaimAt = Date.now();
  document.getElementById('tabOverlay')?.remove();
  _tabChan?.postMessage({ type: 'claim', id: _TAB_ID, at: _tabClaimAt });
}

// Von zwei Ansprüchen gewinnt der jüngere, bei Gleichstand die grössere Kennung
const _tabNewer = m => m.at > _tabClaimAt || (m.at === _tabClaimAt && m.id > _TAB_ID);

function _tabMessage(m) {
  if (m?.type !== 'claim' || m.id === _TAB_ID || _tabInactive) return;
  if (_tabNewer(m)) return _tabYield();
  // Der andere ist älter (gleichzeitig geladen): ihm sagen, dass es hier einen neueren gibt
  _tabChan?.postMessage({ type: 'claim', id: _TAB_ID, at: _tabClaimAt });
}

// Offene Dialoge — ausser den Hinweisen zu Daten und Tabs
const _tabBusy = () => [...document.querySelectorAll('.overlay.open')]
  .some(o => o.id !== 'lockModal' && o.id !== 'tabOverlay');

function _tabYield() {
  _tabInactive = true;
  if (!_tabBusy()) window.close();
  // Bleibt der Tab offen (nicht per Skript geöffnet, oder Dialog offen): Hinweis
  if (document.getElementById('tabOverlay')) return;
  const ov = document.createElement('div');
  ov.className = 'overlay open'; ov.id = 'tabOverlay'; ov.style.zIndex = '1100';
  ov.innerHTML = _tabOverlayHtml();
  document.body.appendChild(ov);
  document.title = '⏸ ' + document.title.replace(/^⏸ /, '');
  ov.querySelector('button')?.focus();
}

function _tabOverlayHtml() {
  return `<div class="modal modal-sm">
    <div class="modal-head"><div class="modal-title c-amber">${_t('PLM ist in einem anderen Tab offen')}</div></div>
    <div class="modal-body fs-md c-t2 lh-relaxed" style="padding:14px 16px">
      ${_t('Damit nicht zwei Tabs Verschiedenes zeigen, ist PLM nur in einem Tab aktiv. Diesen Tab schliessen oder hier weiterarbeiten — dann tritt der andere zurück.')}
    </div>
    <div class="modal-foot"><button class="btn btn-primary" onclick="_tabResume()">${_t('Hier weiterarbeiten')}</button></div>
  </div>`;
}

function _tabResume() {
  document.title = document.title.replace(/^⏸ /, '');
  _tabClaim();
}

// Tasten gehen im zurückgetretenen Tab nur an den Hinweis — sonst lösten
// Kürzel unter ihm noch Aktionen aus
function _tabKeyGuard(e) {
  if (_tabInactive && !e.target?.closest?.('#tabOverlay')) { e.preventDefault(); e.stopImmediatePropagation(); }
}

function _tabInit() {
  if (typeof BroadcastChannel === 'undefined') return;
  _tabChan = new BroadcastChannel('plm-tab');
  _tabChan.onmessage = e => _tabMessage(e.data);
  window.addEventListener('keydown', _tabKeyGuard, true);
  _tabClaim();
}
_tabInit();
