// Hilfe: Handbuch und Schnellstart, so wie sie im PLM-Ordner liegen, für die
// Hilfe im Programm (frontend/public/js/21-hilfe.js). Nicht unter /api: die
// Hilfe geht auch, wenn die Daten gesperrt sind oder niemand angemeldet ist.

const express = require('express');
const path = require('path');
const router = express.Router();

module.exports = { router };

const ROOT = path.join(__dirname, '..', '..');
const HELP_DOCS = ['HANDBUCH.md', 'SCHNELLSTART.md', 'QUICKSTART.md'];

router.get('/hilfe/doc/:name', (req, res) => {
  if (!HELP_DOCS.includes(req.params.name)) return res.status(404).type('text/plain').send('Nicht gefunden');
  // Nach einem Update gilt sofort das neue Handbuch
  res.setHeader('Cache-Control', 'no-cache');
  res.type('text/markdown; charset=utf-8');
  res.sendFile(path.join(ROOT, req.params.name));
});
