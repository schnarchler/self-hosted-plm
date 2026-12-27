// Programme auf dem PC: Slicer und CAD finden und starten.

const express = require('express');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn, execFile } = require('child_process');
const router = express.Router();

module.exports = { router, launchProgram, openFolder, migrateCadPath };

const konfig = require('./konfig');
const { loadConfig, saveConfig } = require('./konfig');
const { get, all, getSetting } = require('./datenbank');
const { _isLocalRequest } = require('./zugriff');
const { printCode } = require('./kurzcode');
const { slicerDir } = require('./checkout');

// ── SLICER ────────────────────────────────────────────────────
// „Im Slicer öffnen": Die Modelldatei wird als Arbeitskopie nach
// <Checkout>/Slicer gelegt und der gewählte Slicer damit gestartet. Der
// Dateiname beginnt mit dem Kurzcode, so trägt ihn auch der G-Code.
// In den Einstellungen wird nur gewählt, welcher Slicer — das Programm wird
// an den üblichen Orten gesucht. Ein eigener Pfad geht nur über plm.config:
// Die API ist ohne Anmeldung im Netz erreichbar, ein dort einstellbarer
// Programmpfad liesse jeden im Netz Programme auf diesem PC starten.
const SLICERS = [
  { id: 'prusa', name: 'PrusaSlicer', configKey: 'prusaslicer',
    commands: ['prusa-slicer', 'PrusaSlicer', 'prusaslicer'], flatpak: 'com.prusa3d.PrusaSlicer',
    appImage: /prusa-?slicer/i, win: ['Prusa3D\\PrusaSlicer\\prusa-slicer.exe'],
    mac: 'PrusaSlicer.app/Contents/MacOS/PrusaSlicer' },
  { id: 'bambu', name: 'Bambu Studio', configKey: 'bambustudio',
    commands: ['bambu-studio', 'BambuStudio', 'bambustudio'], flatpak: 'com.bambulab.BambuStudio',
    appImage: /bambu-?studio/i, win: ['Bambu Studio\\bambu-studio.exe'],
    mac: 'BambuStudio.app/Contents/MacOS/BambuStudio' },
  // Creality legt die Version in den Ordnernamen (Creality\Creality Print 6.0\…),
  // die Flatpak-ID ist nicht fest — daher Platzhalter bzw. Muster
  { id: 'creality', name: 'Creality Print', configKey: 'crealityprint',
    commands: ['CrealityPrint', 'crealityprint', 'creality-print'], flatpak: /creality.*print/i,
    appImage: /creality-?print/i,
    win: ['Creality*\\Creality*Print*\\Creality*Print.exe', 'Creality*Print*\\Creality*Print.exe'],
    mac: 'CrealityPrint.app/Contents/MacOS/CrealityPrint' },
];
const SLICER_EXTS = ['.stl', '.3mf', '.obj', '.step', '.stp', '.amf'];

function _isFile(p) { try { return fs.statSync(p).isFile(); } catch { return false; } }
function _onPath(cmd) {
  const exts = process.platform === 'win32' ? ['.exe', ''] : [''];
  for (const dir of (process.env.PATH || '').split(path.delimiter).filter(Boolean))
    for (const e of exts) { const p = path.join(dir, cmd + e); if (_isFile(p)) return p; }
  return null;
}
// Pfadteile mit * werden im Ordner gesucht, bei mehreren Treffern zuerst die höchste Version
const _byVersion = (a, b) => b.localeCompare(a, undefined, { numeric: true });
function _globFile(dir, parts) {
  if (!parts.length) return _isFile(dir) ? dir : null;
  const [part, ...rest] = parts;
  if (!part.includes('*')) return _globFile(path.join(dir, part), rest);
  const re = new RegExp('^' + part.split('*').map(p => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$', 'i');
  let names; try { names = fs.readdirSync(dir); } catch { return null; }
  for (const n of names.filter(n => re.test(n)).sort(_byVersion)) {
    const hit = _globFile(path.join(dir, n), rest);
    if (hit) return hit;
  }
  return null;
}

// Wo ist der Slicer installiert? → { cmd, args, where }, { error } oder null
function findSlicer(s) {
  const custom = (loadConfig()[s.configKey] || '').trim();
  if (custom) return _isFile(custom) ? { cmd: custom, args: [], where: custom }
    : { error: `Pfad aus plm.config nicht gefunden: ${custom}` };
  for (const c of s.commands) { const p = _onPath(c); if (p) return { cmd: p, args: [], where: p }; }
  const home = os.homedir();
  const at = p => (_isFile(p) ? { cmd: p, args: [], where: p } : null);
  if (process.platform === 'win32') {
    const roots = [process.env.ProgramW6432, process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean);
    for (const r of roots) for (const rel of s.win) { const hit = at(_globFile(r, rel.split('\\')) || ''); if (hit) return hit; }
    return null;
  }
  if (process.platform === 'darwin') {
    for (const r of ['/Applications', path.join(home, 'Applications')]) { const hit = at(path.join(r, s.mac)); if (hit) return hit; }
    return null;
  }
  const flatpak = _onPath('flatpak');
  const appId = flatpak && ['/var/lib/flatpak', path.join(home, '.local/share/flatpak')]
    .flatMap(r => { try { return fs.readdirSync(path.join(r, 'app')); } catch { return []; } })
    .find(n => (s.flatpak instanceof RegExp ? s.flatpak.test(n) : n === s.flatpak));
  if (appId) return { cmd: flatpak, args: ['run', appId], where: 'Flatpak ' + appId };
  const dirs = ['Applications', 'AppImages', '.local/bin', 'Downloads', 'Desktop', 'Schreibtisch']
    .map(d => path.join(home, d)).concat('/opt');
  for (const dir of dirs) {
    let names; try { names = fs.readdirSync(dir); } catch { continue; }
    // Bei mehreren Versionen die mit dem höchsten Namen
    const hit = names.filter(n => /\.appimage$/i.test(n) && s.appImage.test(n)).sort(_byVersion)[0];
    if (hit) return at(path.join(dir, hit));
  }
  return null;
}

function slicerStatus() {
  const chosen = getSetting('slicer', '');
  const slicers = SLICERS.map(s => {
    const f = findSlicer(s);
    return { id: s.id, name: s.name, config_key: s.configKey, found: !!(f && !f.error), where: f?.where || null, error: f?.error || null };
  });
  // Nichts gewählt: der erste installierte
  const active = SLICERS.some(s => s.id === chosen) ? chosen : (slicers.find(s => s.found)?.id || '');
  return { chosen, active, slicers };
}

// K7M-3_Halter.stl — mehrere Modelle gleichen Typs in einer Revision mit _2, _3
function slicerFileName(ds, ext) {
  const code = ds.short_code ? printCode(ds.short_code, ds.rev) : `${ds.item_number}_rev${ds.rev}`;
  const name = (ds.item_name || '').replace(/[^a-zA-Z0-9äöüÄÖÜß _-]/g, '_').replace(/\s+/g, '_')
    .replace(/_+/g, '_').replace(/^_|_$/g, '');
  const same = all('SELECT id, original_name FROM datasets WHERE revision_id=? ORDER BY id', [ds.revision_id])
    .filter(d => path.extname(d.original_name || '').toLowerCase() === ext);
  const n = same.findIndex(d => d.id === ds.id);
  return (code + (name ? '_' + name : '') + (n > 0 ? '_' + (n + 1) : '')).replace(/[^a-zA-Z0-9äöüÄÖÜß_-]/g, '_') + ext;
}

function _sameContent(a, b) {
  try { return fs.statSync(a).size === fs.statSync(b).size && fs.readFileSync(a).equals(fs.readFileSync(b)); }
  catch { return false; }
}

// Ohne Shell starten — Pfade mit Leerzeichen oder Sonderzeichen bleiben ein Argument
function launchProgram(found, file = null) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    if (process.platform === 'linux' && !env.DISPLAY && !env.WAYLAND_DISPLAY) env.DISPLAY = ':0';
    const args = file ? [...found.args, file] : found.args;
    const child = spawn(found.cmd, args, { detached: true, stdio: 'ignore', env });
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}

// Ordner im Dateimanager öffnen — und zwar sichtbar im Vordergrund. Ein vom
// Server (Hintergrundprozess) gestartetes Fenster lassen Windows und Linux sonst
// hinter dem Browser aufgehen.
// Windows: PowerShell öffnet den Ordner über die Shell, sucht sein Fenster (ein
// schon offenes Fenster mit demselben Ordner wird nur nach vorne geholt) und
// holt es nach vorne. Der kurze Alt-Tastendruck hebt die Sperre auf, mit der
// Windows Hintergrundprozessen das Nach-vorne-Holen verbietet.
const _WIN_OPEN_FOLDER = `
$p = $env:PLM_OPEN_FOLDER.TrimEnd('\\')
$sh = New-Object -ComObject Shell.Application
function Find-Win { $sh.Windows() | Where-Object { try { $_.Document.Folder.Self.Path.TrimEnd('\\') -eq $p } catch { $false } } | Select-Object -First 1 }
$w = Find-Win
if (-not $w) { $sh.Open($p) }
Add-Type -Namespace PLM -Name Win -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
[DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
'@
for ($i = 0; $i -lt 40 -and -not $w; $i++) { Start-Sleep -Milliseconds 100; $w = Find-Win }
if ($w) {
  $h = [IntPtr]$w.HWND
  if ([PLM.Win]::IsIconic($h)) { [PLM.Win]::ShowWindow($h, 9) | Out-Null }
  [PLM.Win]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
  [PLM.Win]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
  [PLM.Win]::SetForegroundWindow($h) | Out-Null
}`;

function _spawnQuiet(cmd, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true, env });
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}

async function openFolder(folder) {
  if (process.platform === 'win32') {
    const env = { ...process.env, PLM_OPEN_FOLDER: folder };
    const script = Buffer.from(_WIN_OPEN_FOLDER, 'utf16le').toString('base64');
    try { return await _spawnQuiet('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', script], env); }
    catch { return launchProgram({ cmd: 'explorer', args: [] }, folder); }   // ohne PowerShell wie früher
  }
  if (process.platform === 'darwin') return launchProgram({ cmd: 'open', args: [] }, folder);   // macOS holt den Finder selbst nach vorne
  await launchProgram({ cmd: 'xdg-open', args: [] }, folder);
  // Linux mit X11: das Fenster des Dateimanagers nach vorne holen, sobald es da ist.
  // Unter Wayland erlaubt das der Desktop fremden Programmen nicht; ohne wmctrl bleibt es beim Öffnen.
  const env = { ...process.env };
  if (!env.DISPLAY && !env.WAYLAND_DISPLAY) env.DISPLAY = ':0';
  if (!env.DISPLAY || env.WAYLAND_DISPLAY || env.XDG_SESSION_TYPE === 'wayland') return;
  const name = path.basename(folder);
  let done = false;
  for (const ms of [400, 900, 1800]) setTimeout(() => {
    if (done) return;
    execFile('wmctrl', ['-l'], { env, timeout: 2000 }, (err, out) => {
      if (err || done) return;
      const id = _fileManagerWindow(String(out), name);
      if (id) { done = true; _spawnQuiet('wmctrl', ['-i', '-a', id], env).catch(() => {}); }
    });
  }, ms);
}
// Fenster aus `wmctrl -l`, dessen Titel der Ordner ist („name“, „name — Dolphin“,
// „name - Thunar“) — nicht etwa das CAD mit „name_rev1.step“ im Titel. Das jüngste zuerst.
function _fileManagerWindow(list, name) {
  const rows = list.split('\n').map(l => l.match(/^(0x[0-9a-f]+)\s+\S+\s+\S+\s+(.*)$/i)).filter(Boolean);
  const hit = rows.reverse().find(([, , title]) => title === name || title.startsWith(name + ' — ') || title.startsWith(name + ' - '));
  return hit ? hit[1] : null;
}

router.get('/api/slicers', (req, res) => {
  res.json({ ...slicerStatus(), local: _isLocalRequest(req) });
});

router.post('/api/datasets/:id/open-in-slicer', async (req, res) => {
  if (!_isLocalRequest(req)) return res.status(403).json({ error: 'Der Slicer lässt sich nur auf dem PC öffnen, auf dem das PLM läuft.' });
  const ds = get(`SELECT d.*, r.rev, i.item_number, i.name AS item_name, i.short_code
    FROM datasets d JOIN revisions r ON d.revision_id=r.id JOIN items i ON r.item_id=i.id WHERE d.id=?`, [req.params.id]);
  if (!ds) return res.status(400).json({ error: 'Datei nicht mehr vorhanden' });
  const ext = path.extname(ds.original_name || '').toLowerCase();
  if (!SLICER_EXTS.includes(ext)) return res.status(400).json({ error: `${ext || 'Diese Datei'} lässt sich im Slicer nicht öffnen` });
  const src = path.join(konfig.FILES_DIR, ds.filename);
  if (!_isFile(src)) return res.status(400).json({ error: 'Datei fehlt im Datenverzeichnis' });

  const sl = SLICERS.find(s => s.id === slicerStatus().active);
  if (!sl) return res.status(400).json({ error: 'Kein Slicer installiert — siehe Einstellungen → 3D-Druck' });
  const found = findSlicer(sl);
  if (!found || found.error) return res.status(400).json({ error: (found?.error ? `${sl.name} nicht gefunden (${found.error}) — siehe Einstellungen → 3D-Druck` : `${sl.name} nicht gefunden — siehe Einstellungen → 3D-Druck`) });

  // Eine vorhandene, abweichende Arbeitskopie bleibt stehen: Ein im Slicer
  // gespeichertes Projekt (Kurzcode gesetzt, Teile angeordnet) ginge sonst verloren.
  const dir = slicerDir();
  const dest = path.join(dir, slicerFileName(ds, ext));
  let kept = false;
  try {
    fs.mkdirSync(dir, { recursive: true });
    if (!_isFile(dest)) fs.copyFileSync(src, dest);
    else kept = !_sameContent(src, dest);
  } catch (e) { return res.status(500).json({ error: 'Arbeitskopie fehlgeschlagen: ' + e.message }); }

  try { await launchProgram(found, dest); }
  catch (e) { return res.status(500).json({ error: `${sl.name} liess sich nicht starten: ${e.message}` }); }
  res.json({ ok: true, slicer: sl.name, file: dest, kept });
});

// CAD-Programm: Pfad in plm.config (cad_path=…), aus demselben Grund wie
// beim Slicer. Programmpfade gehören ohnehin zum PC, nicht zu den Daten —
// das Datenverzeichnis kann zwischen PCs geteilt sein.
function cadStatus() {
  const where = (loadConfig().cad_path || '').trim();
  const legacy = (getSetting('cad_path', '') || '').trim();
  return { configured: !!where, found: !!where && _isFile(where), where: where || null,
    legacy_path: !where && legacy ? legacy : null };
}
// Früher stand der Pfad in der Datenbank. Gilt er auf diesem PC, wandert er
// einmalig nach plm.config.
function migrateCadPath() {
  const old = (getSetting('cad_path', '') || '').trim();
  if (!old || loadConfig().cad_path || !_isFile(old)) return;
  saveConfig({ cad_path: old });
  console.log('CAD-Pfad nach plm.config übernommen: ' + old);
}

router.get('/api/cad', (req, res) => res.json({ ...cadStatus(), local: _isLocalRequest(req) }));

router.post('/api/launch-cad', async (req, res) => {
  if (!_isLocalRequest(req)) return res.status(403).json({ error: 'Das CAD-Programm lässt sich nur auf dem PC starten, auf dem das PLM läuft.' });
  const cad = cadStatus();
  if (!cad.configured) return res.status(400).json({ error: 'Kein CAD-Programm eingetragen — in plm.config cad_path=… setzen' });
  if (!cad.found) return res.status(400).json({ error: 'CAD-Programm nicht gefunden: ' + cad.where });
  try { await launchProgram({ cmd: cad.where, args: [] }); }
  catch (e) { return res.status(500).json({ error: 'CAD-Programm liess sich nicht starten: ' + e.message }); }
  res.json({ success: true });
});
