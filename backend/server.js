// PLM & ERP — der Server. Start: node server.js
//
// Der Code liegt in src/, ein Modul je Bereich. Hier steht, in welcher
// Reihenfolge eine Anfrage durch die Module geht, und der Start.
//
// Regeln für die Module in src/:
// - module.exports steht gleich am Anfang, vor den require() der anderen
//   Module. So dürfen sich Module gegenseitig brauchen: Funktionen gibt es
//   von Anfang an, Konstanten erst, wenn ihr Modul fertig geladen ist.
// - Meldet der Start „Cannot access … before initialization“, holt ein Modul
//   eine Konstante aus einem, das noch lädt. Dann über das Modul lesen, erst
//   wenn sie gebraucht wird — wie sperre._lockFile() in datenpfad.js.
// - Was sich zur Laufzeit ändert — Datenordner, Datenbank, Port —, liest und
//   setzt man über das Modul: konfig.DATA_DIR, datenbank.db, konfig.PORT.

const express = require('express');
const path = require('path');

const konfig = require('./src/konfig');
const { saveConfig, FRONTEND_DIR, PORT_FIXED, PREFERRED_PORT } = require('./src/konfig');
const { startAutoBackupTimer } = require('./src/sicherungen');
const { _samePath } = require('./src/dateien');
const { lockState, openData, startLockBeat } = require('./src/sperre');
const { launchProgram } = require('./src/programme');
const { updateStatus } = require('./src/system');
const { APP_VERSION } = require('./src/version');

const app = express();

// ── ANFRAGEN ──────────────────────────────────────────────────
// Die Reihenfolge zählt: erst übersetzen und fremde Webseiten abweisen,
// dann die Sperre (die Daten hat ein anderes PLM), dann Person und Rechte.
app.use(require('./src/meldungen').router);        // Meldungen übersetzen
app.use(require('./src/zugriff').router);          // fremde Webseiten abweisen
app.use(express.json());
app.use(require('./src/sperre').router);           // Daten bei einem anderen PLM: nur das Nötigste
app.use(require('./src/benutzer').router);         // Person und Rechte
app.use(require('./src/datenpfad').router);        // beim Verschieben der Daten nichts ändern
// no-cache: Der Browser fragt bei jedem Laden nach, ob sich die Datei geändert
// hat — nach einem Update gibt es also nie ein veraltetes Skript. Unverändert
// antwortet der Server nur mit 304, und der Browser nutzt seine Kopie samt
// bereits übersetztem JavaScript, statt alles neu zu laden.
app.use(express.static(FRONTEND_DIR, { setHeaders: (res, filePath) => {
  if (filePath.endsWith('.js') || filePath.endsWith('.css') || filePath.endsWith('.html')) {
    res.setHeader('Cache-Control', 'no-cache');
  }
}}));

// Die Bereiche. Routen, die auf dieselbe Anfrage passen könnten, bleiben in
// derselben Reihenfolge wie im früheren server.js.
app.use(require('./src/projekte').router);
app.use(require('./src/teile').router);
app.use(require('./src/revisionen').router);
app.use(require('./src/stueckliste').router);
app.use(require('./src/datensaetze').router);
app.use(require('./src/checkout').router);
app.use(require('./src/programme').router);
app.use(require('./src/vorschau').router);
app.use(require('./src/kunden').router);
app.use(require('./src/auftraege').router);
app.use(require('./src/produktion').router);
app.use(require('./src/zahlungen').router);
app.use(require('./src/rueckverfolgung').router);
app.use(require('./src/aenderungen').router);
app.use(require('./src/rueckmeldung').router);
app.use(require('./src/dashboard').router);
app.use(require('./src/kennzahlen').router);       // Kennzahlen (nur Admins)
app.use(require('./src/suche').router);
app.use(require('./src/klassifizierung').router);
app.use(require('./src/historie').router);
app.use(require('./src/kosten').router);
app.use(require('./src/kalkulation').router);    // Offertenrechner: Vorschau der Kalkulation
app.use(require('./src/einstellungen').router);
app.use(require('./src/system').router);
app.use(require('./src/dateiformate').router);
app.use(require('./src/bon').router);
app.use(require('./src/export').router);
app.use(require('./src/sicherungen').router);
app.use(require('./src/externkopie').router);     // Kopie auf eine externe Festplatte
app.use(require('./src/lieferanten').router);
app.use(require('./src/einkauf').router);
app.use(require('./src/lager').router);
app.use(require('./src/normteile').router);
app.use(require('./src/rohmaterial').router);
app.use(require('./src/zeiten').router);
app.use(require('./src/hilfe').router);

// Alles andere ist die Oberfläche
app.get('*', (req, res) => res.sendFile(path.join(FRONTEND_DIR, 'index.html')));

// -- START ------------------------------------------------------
// Erst den Port wählen, dann die Datenbank öffnen: Zwei Server auf derselben
// Datei überschreiben sich gegenseitig.
// - Läuft PLM mit denselben Daten schon (irgendwo im Portbereich), wird derselbe
//   Stand weiterbenutzt, ein älterer über „Beenden“ abgelöst.
// - Ein PLM mit anderen Daten oder ein fremdes Programm bleibt in Ruhe; PLM
//   nimmt den nächsten freien Port und merkt ihn sich in plm.config. Der
//   Browser speichert Ansichten pro Port — ein wechselnder Port verlöre sie.
// - PLM_PORT (Tests) heisst: genau dieser Port oder ein Fehler.
// Ausgaben ohne Umlaute — die Windows-Konsole zeigt sie nicht überall richtig.
const PORT_RANGE = 20;

function portFree(port) {
  return new Promise(resolve => {
    const probe = require('net').createServer();
    probe.once('error', () => resolve(false));
    probe.once('listening', () => probe.close(() => resolve(true)));
    probe.listen(port, '0.0.0.0');
  });
}

// Welches PLM antwortet auf dem Port? null = keines (anderes Programm)
async function runningPlm(port) {
  const ask = async p => {
    const r = await fetch(`http://127.0.0.1:${port}${p}`, { signal: AbortSignal.timeout(1500) });
    return r.ok ? await r.json() : null;
  };
  try { const v = await ask('/api/version'); if (v?.version) return v; } catch {}
  // Ältere Stände kennen /api/version noch nicht, wohl aber /api/data-path
  try { const d = await ask('/api/data-path'); if (d?.data_dir) return { version: null, data_dir: d.data_dir }; } catch {}
  return null;
}

const _cmpVersion = (a, b) => {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
};

const _startFail = msg => { console.error('\n  FEHLER: ' + msg + '\n'); process.exit(1); };

// Die Startskripte setzen PLM_OPEN_BROWSER=1 — nur der Server weiss, welchen
// Port er bekommen hat.
function openBrowser(port) {
  if (process.env.PLM_OPEN_BROWSER !== '1') return Promise.resolve();
  const url = `http://localhost:${port}/launcher`;
  const cmd = process.platform === 'win32' ? 'explorer' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  return launchProgram({ cmd, args: [] }, url).catch(e => console.log(`  Browser bitte selbst oeffnen: ${url} (${e.message})`));
}

async function choosePort() {
  const range = PORT_FIXED ? [PORT_FIXED] : Array.from({ length: PORT_RANGE }, (_, i) => PREFERRED_PORT + i);
  const free = new Map();
  for (const p of range) free.set(p, await portFree(p));

  for (const p of range.filter(q => !free.get(q))) {
    const other = await runningPlm(p);
    if (!other?.data_dir || !_samePath(other.data_dir, konfig.DATA_DIR)) continue;
    const label = other.version ? 'Version ' + other.version : 'eine aeltere Version';
    const identical = other.version === APP_VERSION.version && other.commit === APP_VERSION.commit
      && !other.dirty && !APP_VERSION.dirty;
    const newer = other.version && _cmpVersion(other.version, APP_VERSION.version) > 0;
    // PLM_TAKEOVER: Neustart nach einem Update — der alte Prozess geht immer.
    // Eine ZIP-Kopie kennt ihre Nummer erst nach der Prüfung bei GitHub.
    if ((identical || newer) && process.env.PLM_TAKEOVER !== '1') {
      console.log(`\n  PLM laeuft bereits (${label}${newer ? ', neuer als dieser Start' : ''}) auf http://localhost:${p}\n`);
      await openBrowser(p);
      process.exit(0);
    }
    console.log(`\n  Auf Port ${p} laeuft noch PLM ${label} mit denselben Daten - wird beendet und abgeloest.`);
    try { await fetch(`http://127.0.0.1:${p}/api/shutdown`, { method: 'POST', signal: AbortSignal.timeout(3000) }); } catch {}
    for (let i = 0; i < 40 && !(await portFree(p)); i++) await new Promise(r => setTimeout(r, 250));
    if (!(await portFree(p))) _startFail(`Das laufende PLM auf Port ${p} hat sich nicht beendet. Fenster schliessen oder STOP-PLM ausfuehren.`);
    free.set(p, true);
  }

  const port = range.find(p => free.get(p));
  if (!port) {
    _startFail(PORT_FIXED ? `Port ${PORT_FIXED} ist belegt.`
      : `Kein freier Port zwischen ${range[0]} und ${range[range.length - 1]}.`);
  }
  if (port !== PREFERRED_PORT) {
    saveConfig({ port });
    console.log(`\n  Port ${PREFERRED_PORT} ist belegt - PLM nutzt Port ${port} (in plm.config gespeichert).`);
  }
  return port;
}

// Die Datenbank lädt erst, wenn der Datenordner da ist, die Sperre diesem
// PLM gehört und die Daten nicht von einem neueren PLM stammen. Sonst
// startet der Server trotzdem: Im Browser lässt sich entscheiden.
choosePort().then(p => { konfig.PORT = p; }).then(() => openData()).then(() => {
  startLockBeat();
  startAutoBackupTimer();
  const server = app.listen(konfig.PORT, '0.0.0.0', () => {
    console.log('');
    console.log('  PLM & ERP ' + APP_VERSION.version + (APP_VERSION.commit ? ' (' + APP_VERSION.commit
      + (APP_VERSION.dirty ? ', nicht committete Aenderungen' : '')
      + (APP_VERSION.source === 'zip' ? ', ZIP-Download' : '') + ')' : ''));
    console.log('  laeuft auf http://localhost:' + konfig.PORT);
    console.log('  Datenpfad: ' + konfig.DATA_DIR);
    const h = lockState.holder;
    if (lockState.mode === 'waiting') {
      console.log(`\n  Die Daten sind in Benutzung: PLM auf ${h.this_pc ? 'diesem PC' : h.host}`
        + ` (zuletzt aktiv ${new Date(h.beat).toLocaleString('de-CH')}).`);
      console.log('  Im Browser uebernehmen oder dieses Fenster schliessen.');
    }
    if (lockState.mode === 'missing') {
      console.log(`\n  ${lockState.reason === 'no-dir' ? 'Datenordner nicht gefunden' : 'Keine Datenbank im Datenordner'}`
        + ' - Netzlaufwerk verbunden? Im Browser erneut versuchen oder neu anlegen.');
    }
    if (lockState.mode === 'version') {
      console.log(`\n  Die Daten stammen von einem neueren PLM (${lockState.newer.version} vom `
        + `${new Date(lockState.newer.date).toLocaleDateString('de-CH')}) - zuerst aktualisieren.`);
    }
    console.log('');
    openBrowser(konfig.PORT);
    // Vom Startskript gestartet: gleich prüfen, damit die Antwort schon da
    // ist, wenn der Browser fragt — sonst erst beim ersten Öffnen
    if (process.env.PLM_OPEN_BROWSER === '1') updateStatus().then(u => {
      if (u.available) console.log(`  Neue Version ${u.version} auf ${u.upstream} (${u.behind} Commit${u.behind === 1 ? '' : 's'})`
        + ' - installieren in PLM: Klick auf die Version unten in der Navigation\n');
    });
  });
  server.on('error', err => {
    console.error('\n  FEHLER: ' + (err.code === 'EADDRINUSE'
      ? `Port ${konfig.PORT} wurde gerade von einem anderen Programm belegt.` : err.message) + '\n');
    process.exit(1);
  });
}).catch(err => {
  console.error('Fehler beim Starten:', err);
  process.exit(1);
});
