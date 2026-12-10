// Zugriff: Anfragen fremder Webseiten abweisen; erkennen, ob eine Anfrage
// vom PC selbst kommt.

const express = require('express');
const os = require('os');
const router = express.Router();

module.exports = { router, _isLocalRequest };

// Fremde Webseiten abweisen. Ohne Anmeldung könnte sonst jede Seite, die im
// Browser auf diesem PC offen ist, per JavaScript Daten lesen, ändern oder
// löschen. Die eigene Oberfläche kommt vom selben Server: gleiche Herkunft
// (Origin), und der Host ist ein Name oder eine Adresse dieses PCs. Den Host
// prüfen hält DNS-Rebinding ab — eine fremde Domain, die auf 127.0.0.1 zeigt.
// Programme ohne Browser (Tests, curl) schicken keinen Origin.
router.use((req, res, next) => {
  if (!_isOwnHost(_hostOf(req))) return res.status(403).json({ error: 'Unbekannter Host: ' + (req.headers.host || '—') });
  const origin = req.headers.origin;
  if (origin !== undefined) {
    let same = false;
    try { same = new URL(origin).host === req.headers.host; } catch {}
    if (!same) return res.status(403).json({ error: 'Anfrage von fremder Webseite abgelehnt' });
  }
  next();
});

// Programme starten nur für Aufrufe von diesem PC — von einem anderen Gerät
// aus ginge das Fenster ohnehin hier auf. Der Host wird mitgeprüft: Eine
// fremde Webseite kann den Browser per DNS-Rebinding auf 127.0.0.1 lenken,
// schickt dann aber ihren eigenen Namen als Host mit.
function _isLocalRequest(req) {
  if (!_isOwnHost(_hostOf(req))) return false;
  const a = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '').toLowerCase();
  return a === '127.0.0.1' || a === '::1' || _ownAddresses().includes(a);
}
function _hostOf(req) {
  return String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '').replace(/^\[(.*)\]$/, '$1');
}
function _ownAddresses() {
  return Object.values(os.networkInterfaces()).flat().filter(Boolean).map(i => i.address.toLowerCase());
}
// Namen, unter denen dieser PC erreichbar ist — auch pc.local, pc.fritz.box …
function _isOwnHost(host) {
  const name = os.hostname().toLowerCase();
  return ['localhost', '127.0.0.1', '::1', name].includes(host) || host.startsWith(name + '.')
    || _ownAddresses().includes(host);
}
