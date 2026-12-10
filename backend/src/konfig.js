// Konfiguration dieses PCs (plm.config) und die Pfade, mit denen der Server
// arbeitet: Datenordner (zur Laufzeit umschaltbar, siehe setDataDir),
// Oberfläche und Port.

const path = require('path');
const fs = require('fs');

module.exports = {
  loadConfig, saveConfig, removeConfigKey, setDataDir,
  get BACKEND_DIR() { return BACKEND_DIR; },
  get PLM_CONFIG_PATH() { return PLM_CONFIG_PATH; },
  get DATA_DIR() { return DATA_DIR; },
  get DB_PATH() { return DB_PATH; },
  get FILES_DIR() { return FILES_DIR; },
  get TRASH_DIR() { return TRASH_DIR; },
  get BACKUP_DIR() { return BACKUP_DIR; },
  get DEFAULT_DATA_DIR() { return DEFAULT_DATA_DIR; },
  get FRONTEND_DIR() { return FRONTEND_DIR; },
  get PORT_FIXED() { return PORT_FIXED; },
  get PREFERRED_PORT() { return PREFERRED_PORT; },
  get PORT() { return PORT; }, set PORT(v) { PORT = v; },
};

// Ordner backend/: Von hier aus findet der Server plm.config, die Oberfläche,
// package.json und print_receipt.py
const BACKEND_DIR = path.join(__dirname, '..');

// plm.config liegt an der PLM-Wurzel (eine Ebene über backend/); Tests
// setzen PLM_CONFIG auf eine eigene Datei.
// Format: Schlüssel=Wert, Zeilen mit # werden ignoriert
const PLM_CONFIG_PATH = process.env.PLM_CONFIG || path.join(BACKEND_DIR, '..', 'plm.config');

function loadConfig() {
  try {
    if (!fs.existsSync(PLM_CONFIG_PATH)) return {};
    const result = {};
    for (const line of fs.readFileSync(PLM_CONFIG_PATH, 'utf8').split('\n')) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const eq = t.indexOf('=');
      if (eq > 0) result[t.slice(0, eq).trim()] = t.slice(eq + 1).trim();
    }
    return result;
  } catch { return {}; }
}
function saveConfig(obj) {
  let lines = [];
  try {
    if (fs.existsSync(PLM_CONFIG_PATH)) lines = fs.readFileSync(PLM_CONFIG_PATH, 'utf8').split('\n');
  } catch {}
  for (const [key, raw] of Object.entries(obj)) {
    // Kein Zeilenumbruch im Wert — sonst liesse sich über das Datenpfad-Feld
    // eine weitere Zeile, etwa ein Slicer-Pfad, in die Datei schreiben.
    const value = String(raw ?? '').replace(/[\r\n]+/g, '');
    const idx = lines.findIndex(l => l.trim().startsWith(key + '='));
    if (idx >= 0) lines[idx] = `${key}=${value}`;
    else lines.push(`${key}=${value}`);
  }
  fs.writeFileSync(PLM_CONFIG_PATH, lines.join('\n'));
}
// Eine Zeile ganz aus plm.config entfernen (einmalige Befehle wie reset_admin_pin)
function removeConfigKey(key) {
  const lines = fs.readFileSync(PLM_CONFIG_PATH, 'utf8').split('\n');
  fs.writeFileSync(PLM_CONFIG_PATH, lines.filter(l => !l.trim().startsWith(key + '=')).join('\n'));
}

// Vorlage für den CAD-Pfad (Button 🖥 CAD) — auskommentiert, zum Anpassen
const CAD_PATH_TEMPLATE =
  '# CAD-Programm fuer den Button "CAD" (vollstaendiger Pfad zur Programmdatei)\n' +
  '# Zum Aktivieren das # am Zeilenanfang entfernen und den Pfad anpassen:\n' +
  '#   Windows: cad_path=C:\\Program Files\\Siemens\\Solid Edge 2025\\Program\\Edge.exe\n' +
  '#   Linux:   cad_path=/usr/bin/freecad\n' +
  '#   macOS:   cad_path=/Applications/FreeCAD.app/Contents/MacOS/FreeCAD\n';
if (!fs.existsSync(PLM_CONFIG_PATH)) {
  fs.writeFileSync(PLM_CONFIG_PATH,
    '# PLM Konfiguration - Datenpfad fuer diesen PC anpassen\n' +
    '# Leerzeilen und Zeilen mit # werden ignoriert\n' +
    '# Beispiele:\n' +
    '#   Windows: data_dir=D:\\Proton Drive\\My files\\plm-data\n' +
    '#   Linux:   data_dir=/home/user/plm-data\n' +
    'data_dir=\n' +
    '\n' +
    CAD_PATH_TEMPLATE);
  console.log('plm.config erstellt: ' + PLM_CONFIG_PATH);
}
const _config = loadConfig();
// Die Datenpfade sind veränderbar: /api/data-path/move schaltet den laufenden
// Server nach dem Verschieben ohne Neustart auf das neue Verzeichnis um.
let DATA_DIR, DB_PATH, FILES_DIR, TRASH_DIR, BACKUP_DIR;
function setDataDir(dir, create = true) {
  DATA_DIR   = path.resolve(dir);
  DB_PATH    = path.join(DATA_DIR, 'plm.db');
  FILES_DIR  = path.join(DATA_DIR, 'files');
  TRASH_DIR  = path.join(DATA_DIR, 'papierkorb');
  BACKUP_DIR = path.join(DATA_DIR, 'backups');
  if (!create) return;
  fs.mkdirSync(DATA_DIR,  { recursive: true });
  fs.mkdirSync(FILES_DIR, { recursive: true });
}
// Angelegt wird erst beim Start (openData) — ein eingetragener Ordner, den
// es nicht gibt, ist meist ein nicht verbundenes Netzlaufwerk
const DEFAULT_DATA_DIR = path.join(BACKEND_DIR, 'data');
setDataDir(process.env.PLM_DATA_DIR || _config.data_dir || DEFAULT_DATA_DIR, false);
const FRONTEND_DIR = path.join(BACKEND_DIR, '..', 'frontend', 'public');

// Port: PLM_PORT (Tests) heisst genau dieser, sonst der aus plm.config oder
// 3000. Ist er belegt, wählt server.js beim Start den nächsten freien.
const PORT_FIXED = parseInt(process.env.PLM_PORT, 10) || null;
const PREFERRED_PORT = PORT_FIXED || (parseInt(_config.port, 10) > 0 ? parseInt(_config.port, 10) : 3000);
let PORT = PREFERRED_PORT;
