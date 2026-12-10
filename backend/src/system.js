// Beenden, Version und Update (prüfen, Versionsverlauf, installieren),
// Startseite.

const express = require('express');
const AdmZip = require('adm-zip');
const path = require('path');
const fs = require('fs');
const { spawn, exec, execFile } = require('child_process');
const router = express.Router();

module.exports = { router, updateStatus };

const konfig = require('./konfig');
const { BACKEND_DIR, FRONTEND_DIR } = require('./konfig');
const { flushDb } = require('./datenbank');
const { _isLocalRequest } = require('./zugriff');
const { REPO_DIR, _versionOf, APP_VERSION } = require('./version');

router.post('/api/shutdown', (req, res) => {
  res.json({ ok: true, message: 'Server wird beendet...' });
  setTimeout(() => {
    console.log('Server wird per Browser-Befehl beendet.');
    process.exit(0);
  }, 500);
});

router.get('/api/version', (req, res) => res.json({ ...APP_VERSION, data_dir: konfig.DATA_DIR }));

// ── UPDATE-PRÜFUNG ────────────────────────────────────────────
// Gibt es auf dem Git-Remote neuere Commits als den laufenden Stand? git fetch
// holt sie im Hintergrund, die Oberfläche meldet sie beim Öffnen — mit der
// laufenden Version weiterarbeiten geht immer. Die Prüfung fragt nie nach:
// kein Passwort, keine Passphrase, kein Anmeldefenster. Ist das Remote nicht
// erreichbar, zählt der Stand vom letzten Abruf (fetched: false); ohne Git
// oder Upstream bleibt sie still (available: false).
const UPDATE_MAX_AGE = 30 * 60 * 1000;   // länger offenes PLM prüft beim nächsten Öffnen neu
let _update = null;

function _gitBg(args, env = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile('git', args, {
      cwd: REPO_DIR, timeout: 20000, windowsHide: true,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', ...env },
    }, (err, out, errOut) => err
      ? reject(new Error(err.killed ? 'Zeitüberschreitung' : String(errOut).trim().split('\n')[0] || err.message))
      : resolve(String(out).trim()));
    child.stdin?.end();
  });
}

// SSH im Batch-Modus, damit nichts nachfragt — ausser es ist schon ein
// eigener SSH-Befehl eingestellt (Umgebung oder Git-Konfiguration)
async function _gitFetch() {
  const ownSsh = process.env.GIT_SSH_COMMAND || process.env.GIT_SSH
    || await _gitBg(['config', '--get', 'core.sshCommand']).catch(() => '');
  await _gitBg(['fetch', '--quiet'], ownSsh ? {} : { GIT_SSH_COMMAND: 'ssh -o BatchMode=yes -o ConnectTimeout=10' });
}

async function checkForUpdate() {
  const res = { available: false, behind: 0, version: null, upstream: null, commits: [], fetched: false,
    checked_at: new Date().toISOString(), error: null };
  if (APP_VERSION.source === 'zip') return checkGithubUpdate(res);
  if (!APP_VERSION.commit) return { ...res, error: 'Kein Git-Stand' };
  try {
    res.upstream = await _gitBg(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
    try {
      await _gitFetch();
      res.fetched = true;
    } catch (e) { res.error = 'Remote nicht erreichbar: ' + e.message; }
    // Ab dem laufenden Commit, nicht ab HEAD: nach einem Pull ohne Neustart
    // läuft noch der alte Stand
    const range = APP_VERSION.commit + '..@{u}';
    res.behind = parseInt(await _gitBg(['rev-list', '--count', range]), 10) || 0;
    if (!res.behind) return res;
    const log = await _gitBg(['log', '-n', '20', '--format=%h%x1f%cI%x1f%s', range]);
    res.commits = log.split('\n').filter(Boolean).map(l => {
      const [commit, date, subject] = l.split('\x1f');
      return { commit, date, subject };
    });
    // Versionsnummer wie in version.js, mit Major.Minor aus der neuen package.json
    let pkg = require('../package.json').version || '0.0.0';
    const pkgPath = path.relative(REPO_DIR, path.join(BACKEND_DIR, 'package.json')).split(path.sep).join('/');
    try { pkg = JSON.parse(await _gitBg(['show', '@{u}:' + pkgPath])).version || pkg; } catch {}
    res.version = _versionOf(pkg, await _gitBg(['rev-list', '--count', '@{u}']));
    res.available = true;
  } catch (e) { res.error = e.message; }
  return res;
}

// ZIP-Download ohne Git: GitHub über HTTPS fragen — ohne Anmeldung, das
// Repository ist öffentlich. HEAD ist dort der Standard-Branch. Die Antwort hat
// dieselbe Form wie bei Git, dazu der Link auf die neue ZIP.
const GITHUB_API = process.env.PLM_GITHUB_API || 'https://api.github.com';   // Tests: Schein-GitHub
async function _github(url, timeout = 10000) {
  const r = await fetch(GITHUB_API + url, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'PLM-ERP' }, signal: AbortSignal.timeout(timeout),
  }).catch(e => { throw new Error('GitHub nicht erreichbar: ' + (e.cause?.code || e.message)); });
  if (r.ok) return r;
  throw new Error(r.status === 404 ? 'Stand auf GitHub nicht gefunden'
    : r.status === 403 || r.status === 429 ? 'GitHub-Abfragelimit erreicht, später erneut' : 'GitHub antwortet mit ' + r.status);
}

// „besitzer/name“ aus package.json, sonst null
function _githubRepo() {
  const m = String(require('../package.json').repository?.url || '').match(/github\.com[/:]([^/]+)\/(.+?)(?:\.git)?\/?$/);
  return m ? m[1] + '/' + m[2] : null;
}

async function checkGithubUpdate(res) {
  const repo = _githubRepo();
  if (!repo) return { ...res, error: 'Kein GitHub-Repository in package.json' };
  Object.assign(res, { upstream: 'github.com/' + repo, download: `https://github.com/${repo}/archive/HEAD.zip`, repo });
  try {
    const cmp = await (await _github(`/repos/${repo}/compare/${APP_VERSION.sha}...HEAD`)).json();
    // Anzahl Commits des neusten Stands = letzte Seite bei einem Commit pro Seite
    const link = (await _github(`/repos/${repo}/commits?sha=HEAD&per_page=1`)).headers.get('link') || '';
    const total = parseInt((link.match(/[?&]page=(\d+)>; rel="last"/) || [])[1], 10) || 1;
    res.fetched = true;
    res.behind = cmp.ahead_by || 0;   // HEAD ist „ahead“ = so viele neue Commits für diese Kopie
    // Die eigene Nummer: neuster Stand minus die neuen Commits
    const pkg = require('../package.json').version || '0.0.0';
    if (cmp.status === 'identical' || cmp.status === 'ahead') APP_VERSION.version = _versionOf(pkg, total - res.behind);
    if (!res.behind) return res;
    res.commits = (cmp.commits || []).slice(-20).reverse().map(c => ({
      commit: c.sha.slice(0, 7), date: c.commit?.committer?.date || null, subject: String(c.commit?.message || '').split('\n')[0],
    }));
    // Versionsnummer wie in version.js, mit Major.Minor aus der neuen package.json
    let next = pkg;
    try {
      const f = await (await _github(`/repos/${repo}/contents/backend/package.json?ref=HEAD`)).json();
      next = JSON.parse(Buffer.from(f.content, 'base64').toString()).version || pkg;
    } catch {}
    res.version = _versionOf(next, total);
    res.available = true;
  } catch (e) { res.error = e.message; }
  return res;
}

// ── VERSIONSVERLAUF ───────────────────────────────────────────
// Einstellungen → Version: Was hat sich bis zum laufenden Stand geändert?
// Die Commits ab dem laufenden Commit rückwärts, im Git-Checkout mit der
// Versionsnummer jedes Commits (Major.Minor aus package.json + Anzahl
// Commits bis dorthin). Eine ZIP-Kopie fragt GitHub; dort kennt nur der
// laufende Stand seine Nummer. Der Stand ändert sich erst mit einem
// Neustart, darum wird das Ergebnis je Anzahl gemerkt.
const _historyCache = new Map();
async function versionHistory(limit) {
  if (!APP_VERSION.commit) return { commits: [], source: null, error: 'Kein Git-Stand' };
  const pkg = require('../package.json').version || '0.0.0';
  if (APP_VERSION.source === 'git') {
    const log = await _gitBg(['log', '-n', String(limit), '--format=%h%x1f%cI%x1f%s', APP_VERSION.commit]);
    const commits = await Promise.all(log.split('\n').filter(Boolean).map(async line => {
      const [commit, date, subject] = line.split('\x1f');
      const count = await _gitBg(['rev-list', '--count', commit]).catch(() => null);
      return { commit, date, subject, version: count ? _versionOf(pkg, count) : null };
    }));
    return { commits, source: 'git' };
  }
  const repo = _githubRepo();
  if (!repo) return { commits: [], source: 'zip', error: 'Kein GitHub-Repository in package.json' };
  const list = await (await _github(`/repos/${repo}/commits?sha=${APP_VERSION.sha}&per_page=${limit}`)).json();
  return { source: 'zip', commits: (Array.isArray(list) ? list : []).map(c => ({
    commit: String(c.sha || '').slice(0, 7), date: c.commit?.committer?.date || null,
    subject: String(c.commit?.message || '').split('\n')[0], version: null,
  })) };
}

router.get('/api/version/history', async (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 40, 1), 200);
  let h = _historyCache.get(limit);
  if (!h) {
    h = versionHistory(limit);
    _historyCache.set(limit, h);
    // Fehler (z. B. GitHub nicht erreichbar) nicht merken — nächstes Mal neu versuchen
    h.catch(() => _historyCache.delete(limit));
  }
  try {
    const out = await h;
    // ZIP: Die Nummer des laufenden Stands kennt PLM erst nach der Update-Prüfung
    const known = out.source === 'zip' && APP_VERSION.version.split('.').length === 3 ? APP_VERSION.version : null;
    res.json(known && out.commits[0] ? { ...out, commits: [{ ...out.commits[0], version: known }, ...out.commits.slice(1)] } : out);
  } catch (e) { res.json({ commits: [], source: APP_VERSION.source, error: e.message }); }
});

// fresh: Klick auf die Version — sofort neu prüfen statt des gemerkten
// Ergebnisses. Läuft gerade eine Prüfung, wird auf diese gewartet.
function updateStatus(fresh = false) {
  const stale = !_update || Date.now() - _update.at > UPDATE_MAX_AGE;
  if (stale || (fresh && _update.done)) {
    // Ein Fehler in der Prüfung darf PLM nie mitreissen — dann eben keine Meldung
    const u = _update = { at: Date.now(), done: false, promise: checkForUpdate()
      .catch(e => ({ available: false, behind: 0, version: null, commits: [], fetched: false, error: e.message })) };
    u.promise.then(() => { u.done = true; });
  }
  return _update.promise;
}

router.get('/api/update', async (req, res) => {
  const u = await updateStatus(req.query.fresh === '1');
  // Installieren nur vom PC aus, und im Git-Checkout nur ohne eigene Änderungen
  const local = _isLocalRequest(req);
  res.json({ ...u, local, installable: !!u.available && local && (!!u.download || !APP_VERSION.dirty) });
});

// ── UPDATE INSTALLIEREN ───────────────────────────────────────
// „Jetzt installieren" im Update-Dialog: neuen Stand holen (git merge
// --ff-only bzw. ZIP von GitHub entpacken), bei geänderten Paketen
// npm install, dann Neustart. Geht vorher etwas schief, läuft die bisherige
// Version weiter. Daten und plm.config liegen nicht im Repository und
// bleiben unberührt.
const RESTART_EXIT_CODE = 75;   // START-PLM.bat und start-plm.sh starten dann neu
let _installing = false;

function _npmInstall() {
  return new Promise((resolve, reject) => {
    // npm ist unter Windows npm.cmd — das startet nur über die Shell
    exec('npm install --omit=dev --no-audit --no-fund', {
      cwd: path.join(REPO_DIR, 'backend'), timeout: 5 * 60 * 1000, windowsHide: true,
    }, (err, out, errOut) => err
      ? reject(new Error(String(errOut).trim().split('\n').pop() || err.message)) : resolve());
  });
}

// Wurde auf dem Remote ein schon verteilter Commit nachträglich geändert (amend
// + force-push), lässt sich hier nicht mehr vorspulen, obwohl dieser PC nichts
// Eigenes hat. Erkennbar daran, dass der lokale Stand früher schon einmal im
// Remote-Zweig enthalten war (Reflog des Upstreams). Dann geht nichts verloren.
async function _onlyRewrittenUpstream() {
  try {
    const head = await _gitBg(['rev-parse', 'HEAD']);
    const up = await _gitBg(['rev-parse', '--symbolic-full-name', '@{u}']);
    // Jede Zeile im Reflog: „<alter Stand> <neuer Stand> …" — beide zählen
    // (nach einem Klon steht der erste Stand nur als „alter" der nächsten Zeile)
    const log = path.resolve(REPO_DIR, await _gitBg(['rev-parse', '--git-path', 'logs/' + up]));
    const past = fs.readFileSync(log, 'utf8').split('\n').slice(-100)
      .flatMap(l => l.split(' ').slice(0, 2)).filter(c => /^[0-9a-f]{40,64}$/.test(c) && !/^0+$/.test(c));
    for (const c of new Set(past.reverse())) {
      if (c === head) return true;
      if (await _gitBg(['merge-base', '--is-ancestor', head, c]).then(() => true, () => false)) return true;
    }
  } catch {}
  return false;
}

async function installGitUpdate() {
  if (await _gitBg(['status', '--porcelain', '--untracked-files=no']))
    throw new Error('Im PLM-Ordner gibt es eigene Änderungen — bitte selbst mit git pull aktualisieren');
  await _gitFetch().catch(e => { throw new Error('Remote nicht erreichbar: ' + e.message); });
  const before = await _gitBg(['rev-parse', 'HEAD']);
  await _gitBg(['merge', '--ff-only', '--quiet', '@{u}']).catch(async e => {
    if (!(await _onlyRewrittenUpstream())) throw new Error('Nachziehen nicht möglich (eigene Commits?): ' + e.message);
    // Alles Lokale lag schon auf dem Remote — nur dort umgeschrieben: übernehmen
    await _gitBg(['reset', '--keep', '--quiet', '@{u}']);
  });
  const pkgChanged = await _gitBg(['diff', '--name-only', before, 'HEAD', '--', 'backend/package.json', 'backend/package-lock.json']);
  if (pkgChanged) await _npmInstall().catch(async e => {
    // Ohne passende Pakete startet der neue Stand nicht — zurück auf den alten
    await _gitBg(['reset', '--keep', '--quiet', before]).catch(() => {});
    throw new Error('Pakete liessen sich nicht installieren: ' + e.message);
  });
}

// Neuster Stand als ZIP über die GitHub-API — wie der Download im Browser,
// mit ausgefüllter version.json. Alles liegt in einem Ordner <repo>-<commit>/.
async function installZipUpdate(u) {
  const zip = new AdmZip(Buffer.from(await (await _github(`/repos/${u.repo}/zipball/HEAD`, 120000)).arrayBuffer()));
  const root = path.resolve(REPO_DIR);
  const files = zip.getEntries().filter(e => !e.isDirectory)
    .map(e => ({ e, dest: path.resolve(root, e.entryName.split('/').slice(1).join('/')) }));
  if (!files.some(f => f.dest === path.join(root, 'backend', 'server.js'))) throw new Error('Die ZIP enthält kein PLM');
  if (files.some(f => !f.dest.startsWith(root + path.sep))) throw new Error('Die ZIP enthält ungültige Pfade');
  const pkgFiles = ['package.json', 'package-lock.json'].map(n => path.join(root, 'backend', n));
  const read = p => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } };
  const pkgBefore = pkgFiles.map(read).join('\0');
  // Nur Geändertes schreiben — START-PLM.bat läuft gerade
  for (const f of files) {
    const data = f.e.getData();
    try { if (fs.readFileSync(f.dest).equals(data)) continue; } catch {}
    fs.mkdirSync(path.dirname(f.dest), { recursive: true });
    fs.writeFileSync(f.dest, data);
  }
  if (pkgFiles.map(read).join('\0') !== pkgBefore) await _npmInstall()
    .catch(e => { throw new Error('Neue Version entpackt, aber die Pakete liessen sich nicht installieren: ' + e.message); });
}

// Aus einem Startskript: beenden, das Skript startet neu. Sonst startet der
// neue Stand selbst — und löst diesen Prozess ab wie beim Start einer neueren
// Version (choosePort). Klappt sein Start nicht, läuft dieser einfach weiter.
function restartServer() {
  setTimeout(() => {
    if (process.env.PLM_START_SCRIPT === '1') return process.exit(RESTART_EXIT_CODE);
    try { flushDb(); } catch {}
    spawn(process.execPath, [path.join(BACKEND_DIR, 'server.js')], {
      cwd: BACKEND_DIR, detached: true, stdio: 'ignore', windowsHide: true,
      env: { ...process.env, PLM_OPEN_BROWSER: '', PLM_TAKEOVER: '1' },
    }).unref();
  }, 300);
}

router.post('/api/update/install', async (req, res) => {
  if (!_isLocalRequest(req)) return res.status(403).json({ error: 'Updates lassen sich nur auf dem PC installieren, auf dem das PLM läuft.' });
  if (_installing) return res.status(409).json({ error: 'Das Update wird bereits installiert' });
  _installing = true;
  try {
    const u = await updateStatus();
    if (!u.available) throw new Error('Kein Update verfügbar');
    if (u.download) await installZipUpdate(u); else await installGitUpdate();
    console.log(`  Update auf ${u.version} installiert - PLM startet neu`);
    res.json({ ok: true, version: u.version });
    restartServer();
  } catch (e) {
    _installing = false;
    res.status(500).json({ error: e.message });
  }
});

// Startbildschirm: öffnet PLM per window.open(), damit sich der Tab am Ende
// über "Beenden" wieder schliessen lässt — window.close() wirkt nur bei
// Browsing-Kontexten, die ein Skript geöffnet hat.
router.get('/launcher', (req, res) => res.sendFile(path.join(FRONTEND_DIR, 'launcher.html')));
