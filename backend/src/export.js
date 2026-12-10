// Export: Dateiindex und ZIP-Export.

const express = require('express');
const path = require('path');
const fs = require('fs');
const router = express.Router();

module.exports = { router };

const konfig = require('./konfig');
const datenbank = require('./datenbank');
const { all } = require('./datenbank');

const CRC32_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) { let c = i; for (let j = 0; j < 8; j++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[i] = c; }
  return t;
})();
function crc32buf(buf) {
  let c = 0xFFFFFFFF;
  for (const b of buf) c = (c >>> 8) ^ CRC32_TABLE[(c ^ b) & 0xFF];
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function buildZip(entries) {
  const parts = []; const cds = []; let off = 0;
  for (const { name, data } of entries) {
    const nb = Buffer.from(name); const crc = crc32buf(data);
    const lh = Buffer.alloc(30 + nb.length);
    lh.writeUInt32LE(0x04034b50,0); lh.writeUInt16LE(20,4); lh.writeUInt16LE(0,6);
    lh.writeUInt16LE(0,8); lh.writeUInt32LE(0,10); lh.writeUInt32LE(crc,14);
    lh.writeUInt32LE(data.length,18); lh.writeUInt32LE(data.length,22);
    lh.writeUInt16LE(nb.length,26); lh.writeUInt16LE(0,28); nb.copy(lh,30);
    const cd = Buffer.alloc(46 + nb.length);
    cd.writeUInt32LE(0x02014b50,0); cd.writeUInt16LE(20,4); cd.writeUInt16LE(20,6);
    cd.writeUInt16LE(0,8); cd.writeUInt16LE(0,10); cd.writeUInt32LE(0,12); cd.writeUInt32LE(crc,16);
    cd.writeUInt32LE(data.length,20); cd.writeUInt32LE(data.length,24);
    cd.writeUInt16LE(nb.length,28); cd.writeUInt16LE(0,30); cd.writeUInt16LE(0,32);
    cd.writeUInt16LE(0,34); cd.writeUInt16LE(0,36); cd.writeUInt32LE(0,38); cd.writeUInt32LE(off,42);
    nb.copy(cd,46);
    parts.push(lh, data); cds.push(cd); off += lh.length + data.length;
  }
  const cdBuf = Buffer.concat(cds); const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50,0); eocd.writeUInt32LE(0,4);
  eocd.writeUInt16LE(entries.length,8); eocd.writeUInt16LE(entries.length,10);
  eocd.writeUInt32LE(cdBuf.length,12); eocd.writeUInt32LE(off,16); eocd.writeUInt16LE(0,20);
  return Buffer.concat([...parts, cdBuf, eocd]);
}

router.get('/api/file-index', (req, res) => {
  const datasets = all(`
    SELECT d.id, d.filename, d.original_name, d.ds_type, d.file_size, d.uploaded_at,
      r.rev,
      i.item_number, i.name as item_name,
      p.number as project_number, p.name as project_name
    FROM datasets d
    JOIN revisions r ON d.revision_id = r.id
    JOIN items i ON r.item_id = i.id
    JOIN projects p ON i.project_id = p.id
    ORDER BY p.number, i.item_number, r.rev, d.original_name`);

  const documents = all(`
    SELECT d.id, d.filename, d.original_name, d.doc_type as ds_type, d.file_size, d.uploaded_at,
      p.number as project_number, p.name as project_name
    FROM documents d
    JOIN projects p ON d.project_id = p.id
    ORDER BY p.number, d.name`);

  res.json({ datasets, documents });
});

function sanitizeName(s) {
  return (s||'').replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, '_').slice(0, 80);
}

router.get('/api/export-named', (req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  const entries = [{ name: 'plm.db', data: Buffer.from(datenbank.db.export()) }];

  // Datasets: Projekte/{proj_nr} - {proj_name}/{item_nr}_rev{rev}_{original_name}
  const datasets = all(`
    SELECT d.filename, d.original_name, d.ds_type,
      r.rev, i.item_number, i.name as item_name,
      p.number as proj_nr, p.name as proj_name
    FROM datasets d
    JOIN revisions r ON d.revision_id = r.id
    JOIN items i ON r.item_id = i.id
    JOIN projects p ON i.project_id = p.id`);
  // Group datasets by (item_number, rev) to detect multiple files per revision
  const revGroups = {};
  for (const d of datasets) {
    const key = `${d.item_number}_rev${d.rev}`;
    if (!revGroups[key]) revGroups[key] = [];
    revGroups[key].push(d);
  }
  for (const d of datasets) {
    const src = path.join(konfig.FILES_DIR, d.filename);
    if (!fs.existsSync(src)) continue;
    const ext  = path.extname(d.original_name);
    const base = sanitizeName(`${d.item_number}_rev${d.rev}`);
    const key  = `${d.item_number}_rev${d.rev}`;
    const group = revGroups[key];
    const idx  = group.indexOf(d);
    // Single file → no suffix; multiple files → _1, _2, …
    const suffix = group.length > 1 ? `_${idx + 1}` : '';
    const fname  = `${base}${suffix}${ext}`;
    const projFolder = sanitizeName(`${d.proj_nr}_${d.proj_name}`);
    try { entries.push({ name: `Projekte/${projFolder}/Dateien/${fname}`, data: fs.readFileSync(src) }); } catch {}
  }

  // Project documents: Projekte/{proj_nr} - {proj_name}/Dokumente/{original_name}
  const docs = all(`
    SELECT d.filename, d.original_name,
      p.number as proj_nr, p.name as proj_name
    FROM documents d JOIN projects p ON d.project_id = p.id`);
  for (const d of docs) {
    const src = path.join(konfig.FILES_DIR, d.filename);
    if (!fs.existsSync(src)) continue;
    const projFolder = sanitizeName(`${d.proj_nr}_${d.proj_name}`);
    const fname = sanitizeName(d.original_name);
    try { entries.push({ name: `Projekte/${projFolder}/Dokumente/${fname}`, data: fs.readFileSync(src) }); } catch {}
  }

  // Standard part files: Normteile/{designation}/{original_name}
  const spFiles = all(`
    SELECT f.filename, f.original_name, sp.designation
    FROM standard_part_files f JOIN standard_parts sp ON f.std_part_id = sp.id`);
  for (const f of spFiles) {
    const src = path.join(konfig.FILES_DIR, f.filename);
    if (!fs.existsSync(src)) continue;
    const folder = sanitizeName(f.designation);
    const fname  = sanitizeName(f.original_name);
    try { entries.push({ name: `Normteile/${folder}/${fname}`, data: fs.readFileSync(src) }); } catch {}
  }

  // Belege zu Bestellungen: Einkauf/{Bestellnummer}/{original_name}
  for (const f of all(`SELECT f.filename, f.original_name, po.number FROM purchase_order_files f
      JOIN purchase_orders po ON po.id=f.po_id`)) {
    const src = path.join(konfig.FILES_DIR, f.filename);
    if (!fs.existsSync(src)) continue;
    try { entries.push({ name: `Einkauf/${sanitizeName(f.number)}/${sanitizeName(f.original_name)}`, data: fs.readFileSync(src) }); } catch {}
  }

  const zip = buildZip(entries);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="plm-export-benannt-${today}.zip"`);
  res.send(zip);
});

router.get('/api/export', (req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  const entries = [{ name: 'plm.db', data: Buffer.from(datenbank.db.export()) }];
  if (fs.existsSync(konfig.FILES_DIR)) {
    for (const f of fs.readdirSync(konfig.FILES_DIR)) {
      try { entries.push({ name: 'files/' + f, data: fs.readFileSync(path.join(konfig.FILES_DIR, f)) }); } catch {}
    }
  }
  const zip = buildZip(entries);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="plm-backup-${today}.zip"`);
  res.send(zip);
});
