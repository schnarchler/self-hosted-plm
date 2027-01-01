// Nur ein PLM je Installation: Ein zweiter Start öffnet das laufende im
// Browser, statt ein zweites daneben zu starten (server.js, joinRunning).
//
// Der Port-Suchlauf in server.js findet ein laufendes PLM nur, wenn es schon
// lauscht und rechtzeitig antwortet. Diese Datei gilt schon ab dem ersten
// Augenblick des Starts — auch während die Datenbank lädt, beim Doppelklick
// auf das Startsymbol und wenn das PLM gerade beschäftigt ist (STEP-Vorschau).
//
// Sie liegt im Temp-Ordner, eine je plm.config — also je Installation; Tests
// mit eigener plm.config stören sich nicht. Bleibt sie nach einem Absturz
// liegen, zählt sie nicht: Der Prozess, der sie geschrieben hat, lebt nicht mehr.
// Kein require() anderer PLM-Module: Die Tests laden diese Datei direkt.

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

module.exports = { instanceFile, claimInstance, readInstance, updateInstance, removeInstance, pidAlive };

function instanceFile(configPath) {
  let key = path.resolve(configPath);
  if (process.platform === 'win32') key = key.toLowerCase();
  const hash = crypto.createHash('sha1').update(key).digest('hex').slice(0, 12);
  return path.join(os.tmpdir(), `plm-erp-${hash}.json`);
}

// Lebt der Prozess? EPERM: ja, gehört aber einem anderen Benutzer
function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (err) { return err.code === 'EPERM'; }
}

// null: keine Datei. unreadable: gerade halb geschrieben
function readInstance(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (err) { return err.code === 'ENOENT' ? null : { unreadable: true }; }
}

let _mine = null;   // die Datei dieses Prozesses

// Diesem Start gehört die Installation (null) — oder einem laufenden PLM,
// dann dessen Angaben { pid, port, listening, data_dir }. 'wx' legt die
// Datei nur an, wenn es sie nicht gibt: Von zwei gleichzeitigen Starts
// gewinnt genau einer.
async function claimInstance(file) {
  for (let i = 0; i < 40; i++) {
    try {
      fs.writeFileSync(file, JSON.stringify({ pid: process.pid, port: null, listening: false,
        since: new Date().toISOString() }), { flag: 'wx' });
      _mine = file;
      return null;
    } catch (err) { if (err.code !== 'EEXIST') return null; }   // Temp-Ordner nicht schreibbar: ohne Schutz starten
    const inst = readInstance(file);
    if (inst?.unreadable && i < 20) { await new Promise(r => setTimeout(r, 100)); continue; }
    if (inst && !inst.unreadable && inst.pid !== process.pid && pidAlive(inst.pid)) return inst;
    removeInstance(file, inst);   // verwaist
  }
  return null;
}

// Verwaiste Datei entfernen — nur, wenn noch dieselbe drinsteht
function removeInstance(file, seen) {
  try {
    const now = readInstance(file);
    if (!now || (seen && !seen.unreadable && now.pid !== seen.pid)) return;
    fs.unlinkSync(file);
  } catch {}
}

function updateInstance(fields) {
  if (!_mine) return;
  try {
    const cur = readInstance(_mine);
    if (cur?.pid !== process.pid) return;
    fs.writeFileSync(_mine, JSON.stringify({ ...cur, ...fields }));
  } catch {}
}

process.on('exit', () => {
  if (_mine && readInstance(_mine)?.pid === process.pid) try { fs.unlinkSync(_mine); } catch {}
});
