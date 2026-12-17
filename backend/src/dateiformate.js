// Dateien auslesen: Druckeinstellungen aus 3MF, INI und JSON der Slicer,
// Stückliste aus STEP.

const express = require('express');
const AdmZip = require('adm-zip');
const multer = require('multer');
const path = require('path');
const router = express.Router();

module.exports = { router, printSettingsFrom3mf, parse3mfSettings, parse3mfSlice, parseDuration };

const { _keepUser } = require('./benutzer');

function parseIni(content) {
  const s = {};
  for (let line of content.split(/\r?\n/)) {
    let t = line.trim();
    if (!t || t.startsWith('<') || t.startsWith('[')) continue;
    // PrusaSlicer 2.9+ stores config as commented lines: '; key = value'
    if (t.startsWith('; ')) t = t.slice(2).trim();
    else if (t.startsWith(';')) t = t.slice(1).trim();
    else if (t.startsWith('#')) t = t.slice(1).trim();
    if (!t) continue;
    const eq = t.indexOf('=');
    if (eq < 0) continue;
    const k = t.slice(0, eq).trim();
    const v = t.slice(eq + 1).trim();
    // Skip keys with spaces or XML chars (not valid INI keys)
    if (k && !k.includes(' ') && !k.includes('<') && !k.includes('>')) s[k] = v;
  }
  return Object.keys(s).length ? s : null;
}

function parseJson(content) {
  try {
    const j = JSON.parse(content.trim());
    if (j && typeof j === 'object' && !Array.isArray(j)) {
      const s = {};
      for (const [k, v] of Object.entries(j)) {
        if (v !== null && v !== undefined && typeof v !== 'object') s[k] = String(v);
        else if (Array.isArray(v) && v.length && typeof v[0] !== 'object') s[k] = v.join(';');
      }
      return Object.keys(s).length ? s : null;
    }
  } catch {}
  return null;
}

function parseConfig(content) {
  const t = content.trim();
  if (t.startsWith('{')) return parseJson(t);
  return parseIni(t);
}

// Map OrcaSlicer / BambuStudio key names → PrusaSlicer equivalents
const ORCA_KEY_MAP = {
  nozzle_temperature:               'temperature',
  nozzle_temperature_initial_layer: 'first_layer_temperature',
  hot_plate_temp:                   'bed_temperature',
  cool_plate_temp:                  'bed_temperature',
  textured_plate_temp:              'bed_temperature',
  hot_plate_temp_initial_layer:     'first_layer_bed_temperature',
  initial_layer_print_height:       'first_layer_height',
  sparse_infill_density:            'fill_density',
  sparse_infill_pattern:            'fill_pattern',
  wall_loops:                       'perimeters',
  top_shell_layers:                 'top_solid_layers',
  bottom_shell_layers:              'bottom_solid_layers',
  enable_support:                   'support_material',
  support_type:                     'support_material_style',
  support_threshold_angle:          'support_material_threshold',
  initial_layer_speed:              'first_layer_speed',
  outer_wall_speed:                 'perimeter_speed',
  internal_solid_infill_speed:      'solid_infill_speed',
  process_name:                     'print_settings_id',
  printer_model:                    'printer_settings_id',
  filament_id:                      'filament_settings_id',
};

function normalizeSettings(s) {
  const out = Object.assign({}, s);
  for (const [from, to] of Object.entries(ORCA_KEY_MAP)) {
    if (s[from] !== undefined && out[to] === undefined) out[to] = s[from];
  }
  return out;
}

function readZipEntry(entry) {
  // adm-zip: getData() can return null for some entries; use getDataAsync fallback
  try {
    const buf = entry.getData();
    if (buf && buf.length > 0) return buf.toString('utf8');
  } catch {}
  return null;
}

// Druckparameter aus einer 3MF-Datei in print_settings uebernehmen.
// Slicer liefern Mehrfachwerte als "0.4;0.4" — davon zaehlt der erste.
function _firstVal(v) {
  if (v === undefined || v === null) return null;
  const first = String(v).split(';')[0].trim();
  return first === '' ? null : first;
}
function _num(v) {
  const f = _firstVal(v);
  if (f === null) return null;
  const n = parseFloat(String(f).replace('%', '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

// Mapping Slicer-Schluessel -> print_settings-Spalten. Mehrere Kandidaten je
// Spalte, weil PrusaSlicer, Orca und Bambu unterschiedlich benennen.
function printSettingsFrom3mf(settings) {
  const pick = (...keys) => { for (const k of keys) { const v = _firstVal(settings[k]); if (v) return v; } return null; };
  const pickNum = (...keys) => { for (const k of keys) { const v = _num(settings[k]); if (v !== null) return v; } return null; };
  const supportRaw = pick('support_material', 'enable_support');
  return {
    material:     pick('filament_type', 'filament_settings_id'),
    color:        pick('filament_colour', 'filament_color'),
    layer_height: pickNum('layer_height'),
    infill:       pickNum('fill_density', 'sparse_infill_density'),
    infill_pattern: pick('fill_pattern', 'sparse_infill_pattern'),
    supports:     supportRaw === null ? null : (supportRaw === '1' || supportRaw.toLowerCase() === 'true' ? 1 : 0),
    nozzle:       pickNum('nozzle_diameter'),
    print_temp:   pickNum('temperature', 'nozzle_temperature'),
    bed_temp:     pickNum('bed_temperature', 'hot_plate_temp'),
    printer:      pick('printer_settings_id', 'printer_model'),
  };
}

function parse3mfSettings(buffer) {
  try {
    const zip = new AdmZip(buffer);
    const allEntries = zip.getEntries();
    const entryNames = allEntries.map(e => e.entryName);

    const CONFIG_PRIORITY = [
      'slic3r_pe.config', 'prusaslicer', 'superslicer', 'slic3r',
      'project_settings', 'orcaslicer', 'bambu'
    ];
    const configEntries = allEntries.filter(e => {
      const n = e.entryName.toLowerCase().replace(/\\/g, '/');
      if (e.isDirectory) return false;
      if (n === 'metadata/model.config') return false; // standard 3MF XML, not print config
      if (n.endsWith('.config')) return true;
      if (n.startsWith('metadata/') && n.endsWith('.json')) return true;
      return false;
    }).sort((a, b) => {
      const na = a.entryName.toLowerCase();
      const nb = b.entryName.toLowerCase();
      const pa = CONFIG_PRIORITY.findIndex(c => na.includes(c));
      const pb = CONFIG_PRIORITY.findIndex(c => nb.includes(c));
      return (pa === -1 ? 99 : pa) - (pb === -1 ? 99 : pb);
    });

    for (const entry of configEntries) {
      const content = readZipEntry(entry);
      if (!content) continue;
      console.log('3MF: trying', entry.entryName, '– first 80 chars:', content.trim().slice(0, 80).replace(/\n/g, '↵'));
      const parsed = parseConfig(content);
      if (parsed) {
        const normalized = normalizeSettings(parsed);
        console.log('3MF: parsed', Object.keys(normalized).length, 'keys from', entry.entryName);
        return { settings: normalized, source: entry.entryName };
      }
    }

    return { settings: null, entries: entryNames };
  } catch (e) {
    console.error('3MF parse error:', e);
    return { settings: null, error: String(e) };
  }
}

// ==============================================================
// GESLICTE 3MF: DRUCKZEIT, FILAMENT, TEILE AUF DER PLATTE
// ==============================================================
// Bambu Studio und OrcaSlicer schreiben beim Slicen Metadata/slice_info.config:
// pro Platte die geschätzte Zeit (prediction, Sekunden), das Gewicht (weight, g),
// die Objekte darauf und pro Filament used_g. Fehlt sie, stehen die Werte als
// Kommentar im G-Code in der Datei (Bambu: Kopf, PrusaSlicer: Ende).
// Ohne Slicing-Ergebnis: null.

// "1d 2h 3m 4s", "2h 05m", "45m 10s" → Stunden
function parseDuration(str) {
  const t = String(str || '').toLowerCase();
  let h = 0, any = false;
  for (const [, n, u] of t.matchAll(/(\d+(?:\.\d+)?)\s*([dhms])/g)) {
    any = true;
    h += parseFloat(n) * ({ d: 24, h: 1, m: 1 / 60, s: 1 / 3600 })[u];
  }
  return any ? h : null;
}
const _xmlAttrs = tag => Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)].map(m => [m[1], m[2]]));
const _round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;

function _sliceFromInfo(xml) {
  const plates = [...xml.matchAll(/<plate>([\s\S]*?)<\/plate>/g)].map(m => m[1]);
  if (!plates.length) return null;
  let seconds = 0, grams = 0, objects = 0, used = 0;
  const fil = new Map();
  for (const p of plates) {
    const meta = {};
    for (const [tag] of p.matchAll(/<metadata\b[^>]*>/g)) { const a = _xmlAttrs(tag); if (a.key) meta[a.key] = a.value; }
    const fils = [...p.matchAll(/<filament\b[^>]*>/g)].map(m => _xmlAttrs(m[0]));
    const objs = [...p.matchAll(/<object\b[^>]*>/g)].map(m => _xmlAttrs(m[0])).filter(o => o.skipped !== 'true');
    const sec = parseFloat(meta.prediction), g = parseFloat(meta.weight);
    if (!(sec > 0) && !(g > 0) && !fils.length) continue;   // Platte nicht geslict
    used++;
    if (sec > 0) seconds += sec;
    const fg = fils.reduce((s, f) => s + (parseFloat(f.used_g) || 0), 0);
    grams += g > 0 ? g : fg;
    objects += objs.length;
    for (const f of fils) {
      const key = [f.id, f.type, f.color].join('|');
      const cur = fil.get(key) || { type: f.type || null, color: f.color || null, grams: 0 };
      cur.grams += parseFloat(f.used_g) || 0;
      fil.set(key, cur);
    }
  }
  if (!used || (!(seconds > 0) && !(grams > 0))) return null;
  return {
    print_h: seconds > 0 ? _round(seconds / 3600, 3) : null,
    filament_g: grams > 0 ? _round(grams, 2) : null,
    plates: used, objects: objects || null,
    filaments: [...fil.values()].filter(f => f.grams > 0).map(f => ({ ...f, grams: _round(f.grams, 2) })),
    source: 'slice_info',
  };
}

function _sliceFromGcode(text) {
  const num = re => { const m = text.match(re); return m ? m[1] : null; };
  const time = num(/;\s*total estimated time\s*[:=]\s*([^\n;]+)/i)
    || num(/;\s*estimated printing time \(normal mode\)\s*=\s*([^\n]+)/i)
    || num(/;\s*model printing time\s*[:=]\s*([^\n;]+)/i);
  const gramsRaw = num(/;\s*total filament weight \[g\]\s*[:=]\s*([^\n]+)/i)
    || num(/;\s*filament used \[g\]\s*=\s*([^\n]+)/i);
  const parts = gramsRaw ? gramsRaw.split(/[,;]/).map(v => parseFloat(v)).filter(v => v > 0) : [];
  const print_h = parseDuration(time);
  const grams = parts.reduce((s, v) => s + v, 0);
  if (!(print_h > 0) && !(grams > 0)) return null;
  return {
    print_h: print_h > 0 ? _round(print_h, 3) : null,
    filament_g: grams > 0 ? _round(grams, 2) : null,
    plates: 1, objects: null,
    filaments: parts.length > 1 ? parts.map(g => ({ type: null, color: null, grams: _round(g, 2) })) : [],
    source: 'gcode',
  };
}

function parse3mfSlice(buffer) {
  try {
    const zip = new AdmZip(buffer);
    const entries = zip.getEntries().filter(e => !e.isDirectory);
    const info = entries.find(e => /(^|\/)slice_info\.config$/i.test(e.entryName.replace(/\\/g, '/')));
    const fromInfo = info && _sliceFromInfo(readZipEntry(info) || '');
    if (fromInfo) return fromInfo;
    // G-Code: nur Anfang und Ende lesen — die Werte stehen dort, die Datei kann gross sein
    for (const e of entries.filter(e => /\.gcode$/i.test(e.entryName))) {
      const buf = e.getData();
      if (!buf?.length) continue;
      const text = buf.subarray(0, 64 * 1024).toString('utf8') + '\n' + buf.subarray(Math.max(0, buf.length - 256 * 1024)).toString('utf8');
      const r = _sliceFromGcode(text);
      if (r) return r;
    }
  } catch {}
  return null;
}

// ==============================================================
// 3MF PARSE
// ==============================================================
const uploadMem = _keepUser(multer({ storage: multer.memoryStorage(), limits: { fileSize: 200 * 1024 * 1024 }, defParamCharset: 'utf8' }));

router.post('/api/parse-3mf', uploadMem.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Keine Datei' });
  const result = parse3mfSettings(req.file.buffer);
  const slice = parse3mfSlice(req.file.buffer);
  if (!result.settings && slice) return res.json({ settings: {}, slice, source: null });
  if (!result.settings) {
    const msg = result.entries
      ? 'Keine Konfiguration gefunden. ZIP-Inhalt: ' + result.entries.join(', ')
      : (result.error || 'Parse-Fehler');
    return res.status(422).json({ error: msg });
  }
  console.log('3MF parsed from:', result.source, '–', Object.keys(result.settings).length, 'keys');
  res.json({ settings: result.settings, slice, source: result.source });
});

// STEP BOM parser
function parseStepBom(text) {
  const dataMatch = text.match(/DATA;\s*([\s\S]*?)\s*ENDSEC;/i);
  const dataSection = dataMatch ? dataMatch[1] : text;

  // Split into entity statements, respecting strings (avoid splitting on ; inside 'string')
  const statements = [];
  let buf = '', inStr = false;
  for (const ch of dataSection) {
    if (ch === "'") inStr = !inStr;
    buf += ch;
    if (ch === ';' && !inStr) { statements.push(buf.trim()); buf = ''; }
  }

  // Parse #id = TYPE(raw)
  const entities = {};
  for (const s of statements) {
    const m = s.match(/^#(\d+)\s*=\s*([A-Z_]+)\s*\(([\s\S]*)\)\s*;?$/);
    if (m) entities[m[1]] = { type: m[2], raw: m[3] };
  }

  const getRefs  = raw => [...raw.matchAll(/#(\d+)/g)].map(m => m[1]);
  const getFirst = raw => { const m = raw.match(/'([^']*)'/); return m ? m[1] : ''; };

  // PRODUCT id -> name
  const productName = {};
  for (const [id, e] of Object.entries(entities))
    if (e.type === 'PRODUCT') productName[id] = getFirst(e.raw) || `Part_${id}`;

  // PRODUCT_DEFINITION -> PRODUCT (follow formation chain)
  const pdToProduct = {};
  for (const [id, e] of Object.entries(entities)) {
    if (e.type !== 'PRODUCT_DEFINITION') continue;
    let cur = getRefs(e.raw)[0];
    for (let i = 0; i < 5 && cur; i++) {
      const en = entities[cur];
      if (!en) break;
      if (en.type === 'PRODUCT') { pdToProduct[id] = cur; break; }
      if (en.type.startsWith('PRODUCT_DEFINITION_FORMATION')) cur = getRefs(en.raw)[0];
      else break;
    }
  }

  // NEXT_ASSEMBLY_USAGE_OCCURENCE -> parent/child PD pairs
  const childMap = {}, childPDs = new Set();
  for (const e of Object.values(entities)) {
    if (e.type !== 'NEXT_ASSEMBLY_USAGE_OCCURENCE') continue;
    const refs = getRefs(e.raw);
    if (refs.length < 2) continue;
    const [par, ch] = refs;
    if (!childMap[par]) childMap[par] = new Map();
    childMap[par].set(ch, (childMap[par].get(ch) || 0) + 1);
    childPDs.add(ch);
  }

  const rootPDs = Object.keys(childMap).filter(pd => !childPDs.has(pd));
  if (!rootPDs.length) return null;

  function buildNode(pd, depth = 0) {
    if (depth > 30) return null;
    const name = pdToProduct[pd] ? (productName[pdToProduct[pd]] || `Part_${pdToProduct[pd]}`) : `PD_${pd}`;
    const node = { name, children: [] };
    if (childMap[pd]) {
      for (const [childPd, qty] of childMap[pd]) {
        const child = buildNode(childPd, depth + 1);
        if (child) { child.qty = qty; node.children.push(child); }
      }
    }
    return node;
  }

  const roots = rootPDs.map(pd => buildNode(pd)).filter(Boolean);
  return roots.length === 1 ? roots[0] : { name: 'Assembly', qty: 1, children: roots };
}

router.post('/api/parse-step-bom', uploadMem.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Keine Datei' });
  const ext = path.extname(req.file.originalname).toLowerCase();
  if (!['.stp', '.step'].includes(ext)) return res.status(400).json({ error: 'Nur .stp / .step Dateien erlaubt' });
  try {
    const tree = parseStepBom(req.file.buffer.toString('utf8'));
    if (!tree) return res.status(422).json({ error: 'Keine Baugruppenstruktur gefunden. Ist die Datei eine Baugruppe?' });
    res.json(tree);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
