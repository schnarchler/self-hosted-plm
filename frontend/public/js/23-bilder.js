// 23-bilder.js — Bilder beim Hochladen wahlweise verkleinern
// Teil der aufgeteilten app.js; klassische Scripts mit gemeinsamem globalem Scope,
// Ladereihenfolge siehe index.html.
//
// Sind unter den gewählten Dateien Fotos (JPG, PNG, WebP), fragt ein kleiner
// Dialog: Originalgrösse oder komprimiert. Komprimiert wird im Browser —
// längste Kante höchstens 2500 px, JPG mit 85 % Qualität; PNG/WebP mit
// Transparenz bleiben PNG. Die Drehung aus dem Foto (EXIF) wird übernommen,
// die übrigen Metadaten (Kamera, GPS) fallen weg. Bringt das Komprimieren
// nichts (schon kleine Datei), bleibt das Original. Die letzte Wahl ist
// beim nächsten Mal vorgewählt.

const _IMG_MAX_EDGE = 2500;
const _IMG_QUALITY = 0.85;
const _IMG_PREF_KEY = 'plm.imgUpload';
const _IMG_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

function _imgCompressible(f) {
  return !!f && (_IMG_TYPES.includes(f.type) || /\.(jpe?g|png|webp)$/i.test(f.name || ''));
}
// Zielgrösse: längste Kante höchstens max, Seitenverhältnis bleibt, nie vergrössern
function _imgTargetSize(w, h, max = _IMG_MAX_EDGE) {
  const s = Math.min(1, max / Math.max(w, h, 1));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}
// Dateiname zum neuen Format: foto.png → foto.jpg (ohne Endung: angehängt)
function _imgNewName(name, type) {
  const ext = type === 'image/png' ? '.png' : '.jpg';
  const n = String(name || 'bild');
  const dot = n.lastIndexOf('.');
  return (dot > 0 ? n.slice(0, dot) : n) + ext;
}
// Lohnt sich das Ergebnis? Kleiner muss es sein — ausser es wurde verkleinert,
// dann zählt die Pixelgrenze (ein 8000-px-Bild soll nicht so bleiben).
function _imgKeepCompressed(origSize, newSize, resized) {
  return newSize < origSize * (resized ? 1 : 0.9);
}

async function _imgCompress(f) {
  let bmp;
  try { bmp = await createImageBitmap(f, { imageOrientation: 'from-image' }); }
  catch { return f; }   // Format, das der Browser nicht lesen kann (z. B. HEIC)
  try {
    const { w, h } = _imgTargetSize(bmp.width, bmp.height);
    const resized = w !== bmp.width || h !== bmp.height;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, w, h);
    // Transparenz nur bei PNG/WebP möglich — dann PNG, sonst JPG
    let alpha = false;
    if (f.type !== 'image/jpeg') {
      const d = ctx.getImageData(0, 0, w, h).data;
      for (let i = 3; i < d.length; i += 4) if (d[i] < 255) { alpha = true; break; }
    }
    const type = alpha ? 'image/png' : 'image/jpeg';
    if (!alpha) {   // JPG kennt keine Transparenz: auf Weiss statt Schwarz
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    }
    const blob = await new Promise(r => cv.toBlob(r, type, _IMG_QUALITY));
    if (!blob || !_imgKeepCompressed(f.size, blob.size, resized)) return f;
    return new File([blob], _imgNewName(f.name, type), { type, lastModified: f.lastModified || Date.now() });
  } catch { return f; }
  finally { bmp.close?.(); }
}

// Dateien vor dem Hochladen: ohne Bilder unverändert, sonst nach Wahl.
// Liefert die hochzuladenden Dateien oder null (abgebrochen).
async function prepareImageUploads(fileList) {
  const files = Array.from(fileList || []);
  const imgs = files.filter(_imgCompressible);
  if (!imgs.length) return files;
  const pref = localStorage.getItem(_IMG_PREF_KEY) === 'original' ? 'original' : 'compress';
  const origSize = imgs.reduce((s, f) => s + f.size, 0);

  document.getElementById('imgUpModal')?.remove();
  const ov = document.createElement('div');
  ov.className = 'overlay open'; ov.id = 'imgUpModal';
  const btn = (key, label) => `<button class="btn ${pref === key ? 'btn-primary' : 'btn-ghost'}" data-choice="${key}">${label}</button>`;
  ov.innerHTML = `<div class="modal" style="max-width:440px;width:95vw">
    <div class="modal-head"><div class="modal-title">${_t('Bilder hochladen')}</div></div>
    <div class="modal-body" style="font-size:13px;line-height:1.6;color:var(--t2)">
      <div>${_t(imgs.length === 1 ? '1 Bild' : '{n} Bilder', { n: imgs.length })} · <strong style="color:var(--t1)">${fmtSize(origSize)}</strong></div>
      <div id="img-up-est" style="color:var(--t3)">${_t('Komprimiert: wird berechnet …')}</div>
      <div style="font-size:12px;color:var(--t4);margin-top:8px">${_t('Komprimieren: längste Kante höchstens {px} px, als JPG (mit Transparenz PNG). Kamera- und Ortsangaben im Foto fallen dabei weg.', { px: _IMG_MAX_EDGE })}</div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-choice="cancel">${_t('Abbrechen')}</button>
      ${btn('original', _t('Originalgrösse'))}
      ${btn('compress', _t('Komprimieren'))}
    </div>
  </div>`;
  document.body.appendChild(ov);

  // Schon rechnen, während der Dialog offen ist — die Grösse danach steht drin
  const compressed = (async () => {
    const out = new Map();
    for (const f of imgs) out.set(f, await _imgCompress(f));
    return out;
  })();
  compressed.then(m => {
    const el = document.getElementById('img-up-est');
    if (!el) return;
    const size = [...m.values()].reduce((s, f) => s + f.size, 0);
    el.innerHTML = size < origSize
      ? _t('Komprimiert: {size} ({pct} % kleiner)', { size: `<strong style="color:var(--t1)">${fmtSize(size)}</strong>`, pct: Math.round((1 - size / origSize) * 100) })
      : _t('Komprimiert: kaum kleiner — die Bilder sind schon klein.');
  });

  const choice = await new Promise(resolve => {
    const done = c => { document.removeEventListener('keydown', onKey, true); ov.remove(); resolve(c); };
    const onKey = e => {
      if (e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); done('cancel'); }
      else if (e.key === 'Enter') { e.stopImmediatePropagation(); e.preventDefault(); done(pref); }
    };
    document.addEventListener('keydown', onKey, true);
    ov.addEventListener('click', e => {
      if (e.target === ov) return done('cancel');
      const c = e.target.closest('[data-choice]')?.dataset.choice;
      if (c) done(c);
    });
    ov.querySelector(`[data-choice="${pref}"]`)?.focus();
  });
  if (choice === 'cancel') return null;
  localStorage.setItem(_IMG_PREF_KEY, choice);
  if (choice === 'original') return files;
  const m = await compressed;
  return files.map(f => m.get(f) || f);
}
