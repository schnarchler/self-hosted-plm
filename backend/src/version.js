// Version und Stand des laufenden PLM (Git oder ZIP-Download).

const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');

module.exports = {
  get REPO_DIR() { return REPO_DIR; },
  get _versionOf() { return _versionOf; },
  get APP_VERSION() { return APP_VERSION; },
};

const { BACKEND_DIR } = require('./konfig');

// Major.Minor aus package.json, dahinter die Anzahl Commits — zählt mit
// jedem Commit von selbst hoch. Dazu Commit, Datum und ob nicht committete
// Änderungen laufen. Ohne Git (ZIP-Download von GitHub, Git nicht installiert)
// kommen Commit und Datum aus version.json, die Anzahl Commits liefert dann
// erst die Update-Prüfung bei GitHub. Ohne beides bleibt die Nummer aus package.json.
const REPO_DIR = process.env.PLM_REPO_DIR || path.join(BACKEND_DIR, '..');   // Tests: eigenes Wegwerf-Repo
const _majorMinor = pkg => pkg.split('.').slice(0, 2).join('.');
const _versionOf = (pkg, count) => _majorMinor(pkg) + '.' + count;
// GitHub setzt beim Download als ZIP Commit und Datum in version.json ein
// (export-subst, siehe .gitattributes). Im Git-Checkout stehen dort nur die
// Platzhalter — dann gibt es keinen Archiv-Stand.
function _archiveStand() {
  try {
    const a = JSON.parse(fs.readFileSync(path.join(REPO_DIR, 'backend', 'version.json'), 'utf8'));
    return /^[0-9a-f]{40}$/.test(a.commit) ? a : null;
  } catch { return null; }
}
const APP_VERSION = (() => {
  const pkg = require('../package.json').version || '0.0.0';
  const info = { version: pkg, commit: null, date: null, dirty: false, source: null };
  const git = args => execFileSync('git', args, {
    cwd: REPO_DIR, timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true,
  }).toString().trim();
  try {
    // Nur der eigene Checkout zählt — sonst antwortet ein Repo weiter oben,
    // in das jemand die ZIP entpackt hat
    if (!fs.existsSync(path.join(REPO_DIR, '.git'))) throw new Error('kein Git-Checkout');
    const count = git(['rev-list', '--count', 'HEAD']);
    const [commit, date] = git(['log', '-1', '--format=%h %cI']).split(' ');
    Object.assign(info, { version: _versionOf(pkg, count), commit, date, source: 'git' });
    info.dirty = git(['status', '--porcelain', '--untracked-files=no']) !== '';
  } catch {
    const a = _archiveStand();
    if (a) Object.assign(info, { version: _majorMinor(pkg), commit: a.commit.slice(0, 7), sha: a.commit,
      date: a.date || null, source: 'zip' });
  }
  return info;
})();
