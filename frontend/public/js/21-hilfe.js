// Hilfe: Handbuch und Schnellstart im Programm lesen, mit Inhaltsverzeichnis
// und Suche. Das ? oben rechts und F1 öffnen das Kapitel zur aktuellen Ansicht.
// Die Texte kommen aus HANDBUCH.md & Co. im PLM-Ordner (backend/src/hilfe.js)
// und sind damit nach einem Update immer aktuell.
// Läuft auch allein in hilfe.html (eigenes Fenster) — dafür braucht dieser Teil
// nur _t() aus 00-i18n.js, keine anderen Scripts.

// Dokumente je Sprache der Oberfläche; das Handbuch gibt es nur auf Deutsch
function _helpDocs() {
  return LANG === 'en'
    ? [['QUICKSTART.md', 'Quick start'], ['HANDBUCH.md', 'Manual (German)']]
    : [['HANDBUCH.md', _t('Handbuch')], ['SCHNELLSTART.md', _t('Schnellstart')]];
}

// Kapitel des Handbuchs zu jeder Ansicht (Anker wie auf GitHub)
const HELP_ANCHOR_OF_VIEW = {
  dashboard: '5-dashboard', kpi: '51-kennzahlen', projects: '6-plm--projekte--items', parts: '6-plm--projekte--items',
  normteile: '7-normteile', ecr: 'änderungsanträge-ecr', orders: '11-aufträge', designplan: '11-aufträge',
  deliveries: '12-produktion', rawmaterials: '13-rohmaterial', customers: '14-kunden', inventory: '15-lager',
  purchasing: '16-einkauf--bestellwesen', profit: '17-kalkulation', search: '18-suche',
  changelog: '19-historie--verlauf', erplog: '19-historie--verlauf', settings: '20-einstellungen', fileindex: '20-einstellungen',
};

const _help = { doc: null, cache: {}, pending: null, query: '' };

// ── Markdown → HTML ───────────────────────────────────────────
// Genug für die eigenen Handbücher: Überschriften, Absätze, Listen (auch
// verschachtelt), Tabellen, Zitate, Code, Trennlinien, fett/kursiv, Links.
// HTML im Text wird nicht ausgeführt, sondern angezeigt.
const _hEsc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Anker wie GitHub: klein, ohne Satzzeichen, Leerzeichen → '-', Doppelte mit -1, -2 …
function _helpSlug(text, seen) {
  let s = text.toLowerCase().replace(/<[^>]*>/g, '').replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');
  if (seen) {
    const n = seen.get(s) || 0;
    seen.set(s, n + 1);
    if (n) s += '-' + n;
  }
  return s;
}

function _helpInline(text) {
  const keep = [];
  const stash = html => `\u0000${keep.push(html) - 1}\u0000`;
  let s = String(text)
    .replace(/`([^`]+)`/g, (m, c) => stash(`<code>${_hEsc(c)}</code>`))
    // Links: [Text](Ziel) — Ziel als data-Attribute, der Klick wird in der Hilfe behandelt
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, href) => stash(_helpLink(label, href)));
  s = _hEsc(s)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^\w*])\*([^*\s][^*]*?)\*(?!\w)/g, '$1<em>$2</em>');
  return s.replace(/\u0000(\d+)\u0000/g, (m, i) => keep[i]);
}

function _helpLink(label, href) {
  const inner = _helpInline(label);
  if (/^https?:\/\//i.test(href)) return `<a href="${_hEsc(href)}" target="_blank" rel="noopener">${inner}</a>`;
  const [file, anchor] = href.split('#');
  const known = !file || _helpDocs().some(([f]) => f === file) || ['HANDBUCH.md', 'SCHNELLSTART.md', 'QUICKSTART.md'].includes(file);
  if (!known) return inner;   // z. B. README.md: liegt nicht in der Hilfe
  let a = anchor || '';
  try { a = decodeURIComponent(a); } catch {}
  return `<a href="#${_hEsc(a)}" data-help-doc="${_hEsc(file || '')}" data-help-anchor="${_hEsc(a)}">${inner}</a>`;
}

const _H_LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const _hIndent = l => l.match(/^\s*/)[0].replace(/\t/g, '    ').length;

// Blöcke einer Liste von Zeilen; headings sammelt die Überschriften
function _helpBlocks(lines, headings, seen) {
  const out = [];
  let i = 0;
  const isTableSep = l => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l || '');
  const startsBlock = (l, next) => /^\s*```/.test(l) || /^#{1,6}\s/.test(l) || /^\s*>/.test(l)
    || /^\s*(-{3,}|\*{3,})\s*$/.test(l) || _H_LIST.test(l) || (/^\s*\|/.test(l) && isTableSep(next));
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    // Code
    if (/^\s*```/.test(line)) {
      const code = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i]);
      i++;
      out.push(`<pre><code>${_hEsc(code.join('\n'))}</code></pre>`);
      continue;
    }
    // Überschrift
    const h = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (h) {
      const level = h[1].length, text = h[2], id = _helpSlug(text, seen);
      headings.push({ level, text, id });
      out.push(`<h${level} id="${_hEsc(id)}">${_helpInline(text)}</h${level}>`);
      i++;
      continue;
    }
    // Trennlinie
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { out.push('<hr>'); i++; continue; }
    // Tabelle
    if (/^\s*\|/.test(line) && isTableSep(lines[i + 1])) {
      const cells = l => l.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map(c => _helpInline(c.trim().replace(/\\\|/g, '|')));
      const head = cells(line);
      const rows = [];
      for (i += 2; i < lines.length && /^\s*\|/.test(lines[i]); i++) rows.push(cells(lines[i]));
      out.push(`<div class="help-table"><table><thead><tr>${head.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${
        rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    // Zitat
    if (/^\s*>/.test(line)) {
      const q = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) q.push(lines[i].replace(/^\s*>\s?/, ''));
      out.push(`<blockquote>${_helpBlocks(q, headings, seen)}</blockquote>`);
      continue;
    }
    // Liste: Einträge auf gleicher Einrückung, Eingerücktes gehört zum Eintrag davor
    if (_H_LIST.test(line)) {
      const base = _hIndent(line);
      const ordered = /\d/.test(line.match(_H_LIST)[2]);
      const items = [];
      while (i < lines.length) {
        const l = lines[i];
        const m = l.match(_H_LIST);
        if (m && _hIndent(l) === base && /\d/.test(m[2]) === ordered) { items.push([m[3]]); i++; continue; }
        if (!l.trim()) {
          // Leerzeile: die Liste geht weiter, wenn danach Eingerücktes oder ein weiterer Eintrag kommt
          let j = i + 1;
          while (j < lines.length && !lines[j].trim()) j++;
          const n = lines[j];
          const nm = n !== undefined && n.match(_H_LIST);
          if (n !== undefined && (_hIndent(n) > base || (nm && _hIndent(n) === base && /\d/.test(nm[2]) === ordered))) { items[items.length - 1].push(''); i++; continue; }
          break;
        }
        if (_hIndent(l) > base) { items[items.length - 1].push(l); i++; continue; }
        // Fortsetzungszeile ohne Einrückung (umbrochener Text), solange kein neuer Block beginnt
        if (!startsBlock(l, lines[i + 1])) { items[items.length - 1].push('  '.repeat(base / 2 + 1) + l.trim()); i++; continue; }
        break;
      }
      const start = ordered ? parseInt(line.match(_H_LIST)[2]) : 1;
      const tag = ordered ? 'ol' : 'ul';
      out.push(`<${tag}${ordered && start !== 1 ? ` start="${start}"` : ''}>${items.map(it => {
        const [first, ...rest] = it;
        const minInd = Math.min(...rest.filter(r => r.trim()).map(_hIndent), Infinity);
        const body = [first, ...rest.map(r => r.slice(Number.isFinite(minInd) ? Math.min(minInd, _hIndent(r)) : 0))];
        let html = _helpBlocks(body, headings, seen);
        // Einfacher Eintrag (keine Leerzeile zwischen Inhalten): ohne <p>, sonst
        // stehen die Punkte zu weit auseinander
        if (!/\S\n\s*\n\s*\S/.test(it.join('\n'))) html = html.replace(/^<p>([\s\S]*?)<\/p>/, '$1');
        return `<li>${html}</li>`;
      }).join('')}</${tag}>`);
      continue;
    }
    // Absatz: bis zur Leerzeile oder bis ein anderer Block beginnt; zwei Leerzeichen am Ende = Zeilenumbruch
    const para = [];
    for (; i < lines.length && lines[i].trim() && (!para.length || !startsBlock(lines[i], lines[i + 1])); i++) para.push(lines[i]);
    // Erst zusammensetzen, dann formatieren: **fett** geht oft über einen Zeilenumbruch
    const joined = para.map((l, k) => l.trim() + (k < para.length - 1 ? (/ {2,}$/.test(l) ? '\n' : ' ') : '')).join('');
    out.push(`<p>${_helpInline(joined).replace(/\n/g, '<br>')}</p>`);
  }
  return out.join('\n');
}

function helpMarkdown(md) {
  const headings = [];
  const html = _helpBlocks(String(md).replace(/\r\n?/g, '\n').split('\n'), headings, new Map());
  return { html, headings };
}

// ── Anzeige ───────────────────────────────────────────────────
async function _helpLoad(file) {
  if (!_help.cache[file]) {
    const r = await fetch('/hilfe/doc/' + encodeURIComponent(file));
    if (!r.ok) throw new Error(r.status);
    _help.cache[file] = helpMarkdown(await r.text());
  }
  return _help.cache[file];
}

// Inhaltsverzeichnis: Kapitel (##) und Unterkapitel (###)
function _helpToc(headings) {
  return headings.filter(h => h.level === 2 || h.level === 3)
    .filter(h => !/^(inhaltsverzeichnis|contents)$/i.test(h.text))
    .map(h => `<a href="#${_hEsc(h.id)}" class="help-toc-l${h.level}" data-help-anchor="${_hEsc(h.id)}">${_helpInline(h.text)}</a>`).join('');
}

// Das Gerüst der Hilfe in el; tabsEl: wo die Dokument-Tabs hinkommen
function _helpRenderInto(el, tabsEl) {
  const docs = _helpDocs();
  if (!docs.some(([f]) => f === _help.doc)) _help.doc = docs[0][0];
  if (tabsEl) {
    tabsEl.innerHTML = docs.map(([f, label]) =>
      `<button class="tab${f === _help.doc ? ' active' : ''}" onclick="helpShow('${f}')">${_hEsc(label)}</button>`).join('');
    tabsEl.hidden = false;
  }
  el.innerHTML = `<div class="help-wrap">
    <aside class="help-side">
      <input class="fi help-search" type="search" placeholder="${_hEsc(_t('Im Handbuch suchen…'))}" value="${_hEsc(_help.query)}">
      <nav class="help-toc"></nav>
    </aside>
    <article class="help-doc"><div class="empty"><div class="empty-text">${_hEsc(_t('Wird geladen…'))}</div></div></article>
  </div>`;
  const search = el.querySelector('.help-search');
  let timer;
  search.oninput = () => { clearTimeout(timer); timer = setTimeout(() => _helpSearch(el, search.value), 150); };
  search.onkeydown = e => {
    if (e.key === 'Enter') { const first = el.querySelector('.help-hit-row'); if (first) first.click(); }
    if (e.key === 'Escape' && search.value) { e.stopPropagation(); search.value = ''; _helpSearch(el, ''); }
  };
  el.querySelector('.help-wrap').onclick = e => {
    const a = e.target.closest('a[data-help-anchor]');
    if (!a) return;
    e.preventDefault();
    const doc = a.dataset.helpDoc;
    if (doc && doc !== _help.doc) {
      if (_helpDocs().some(([f]) => f === doc)) return helpShow(doc, a.dataset.helpAnchor);
      return;   // Dokument der anderen Sprache: hier nicht angeboten
    }
    _helpJump(el, a.dataset.helpAnchor, a.classList.contains('help-hit-row'));
  };
  return _helpFill(el);
}

async function _helpFill(el) {
  const art = el.querySelector('.help-doc');
  let doc;
  try { doc = await _helpLoad(_help.doc); }
  catch { art.innerHTML = `<div class="empty"><div class="empty-text">${_hEsc(_t('Die Hilfe konnte nicht geladen werden.'))}</div></div>`; return; }
  art.innerHTML = doc.html;
  el.querySelector('.help-toc').innerHTML = _helpToc(doc.headings);
  if (_help.query) _helpSearch(el, _help.query);
  const anchor = _help.pending;
  _help.pending = null;
  if (anchor) _helpJump(el, anchor);
  else el.scrollTop = 0;   // el scrollt: links die Liste, im eigenen Fenster #help-body
}

// toHit: zum ersten Suchtreffer im Abschnitt statt zur Überschrift
function _helpJump(el, anchor, toHit) {
  const h = anchor && el.querySelector(`.help-doc [id="${CSS.escape(anchor)}"]`);
  if (!h) return;
  const hit = toHit && [...el.querySelectorAll('.help-doc mark.help-hit')]
    .find(m => h.compareDocumentPosition(m) & Node.DOCUMENT_POSITION_FOLLOWING);
  const t = hit || h;
  t.scrollIntoView({ block: hit ? 'center' : 'start' });
  t.classList.remove('help-flash');
  void t.offsetWidth;   // Animation neu starten
  t.classList.add('help-flash');
  if (document.body.classList.contains('help-standalone')) history.replaceState(null, '', '#' + encodeURIComponent(anchor));
}

// Suche: Abschnitte mit dem Begriff statt des Inhaltsverzeichnisses, Treffer im Text markiert
function _helpSearch(el, q) {
  _help.query = q = q.trim();
  const art = el.querySelector('.help-doc'), toc = el.querySelector('.help-toc');
  art.querySelectorAll('mark.help-hit').forEach(m => m.replaceWith(m.textContent));
  art.normalize();
  const doc = _help.cache[_help.doc];
  if (!doc) return;
  if (q.length < 2) { toc.innerHTML = _helpToc(doc.headings); return; }
  const ql = q.toLowerCase();
  // Treffer im Text markieren
  const walker = document.createTreeWalker(art, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) if (walker.currentNode.nodeValue.toLowerCase().includes(ql)) nodes.push(walker.currentNode);
  for (const n of nodes) {
    const frag = document.createDocumentFragment();
    const v = n.nodeValue;
    let pos = 0, k;
    while ((k = v.toLowerCase().indexOf(ql, pos)) >= 0) {
      frag.append(v.slice(pos, k));
      const m = document.createElement('mark');
      m.className = 'help-hit';
      m.textContent = v.slice(k, k + q.length);
      frag.append(m);
      pos = k + q.length;
    }
    frag.append(v.slice(pos));
    n.replaceWith(frag);
  }
  // Abschnitte (Überschrift bis zur nächsten) mit Treffern
  const sections = [];
  let cur = null;
  for (const node of art.children) {
    if (/^H[1-4]$/.test(node.tagName)) { cur = { h: node, hits: 0, snippet: '' }; sections.push(cur); }
    const hits = node.querySelectorAll('mark.help-hit').length + (node.matches('mark.help-hit') ? 1 : 0);
    if (cur && hits) {
      cur.hits += hits;
      if (!cur.snippet) {
        const t = node.textContent, k = t.toLowerCase().indexOf(ql);
        cur.snippet = (k > 40 ? '…' : '') + t.slice(Math.max(0, k - 40), k + q.length + 60).trim() + '…';
      }
    }
  }
  const found = sections.filter(s => s.hits);
  const mark = s => _hEsc(s).replace(new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[&<>"]/g, c => _hEsc(c)), 'gi'), x => `<mark>${x}</mark>`);
  toc.innerHTML = found.length
    ? `<div class="help-hits-n">${_hEsc(_t(found.length === 1 ? '1 Abschnitt' : '{n} Abschnitte', { n: found.length }))}</div>` + found.map(s =>
      `<a href="#${_hEsc(s.h.id)}" class="help-hit-row" data-help-anchor="${_hEsc(s.h.id)}"><strong>${_hEsc(s.h.textContent)}</strong><span>${mark(s.snippet)}</span></a>`).join('')
    : `<div class="help-hits-n">${_hEsc(_t('Keine Treffer'))}</div>`;
}

// ── Im Programm ───────────────────────────────────────────────
// Hilfe öffnen: beim Kapitel zur aktuellen Ansicht (oder zum gegebenen Anker)
function openHelp(anchor) {
  const ctx = anchor || HELP_ANCHOR_OF_VIEW[state.view];
  if (state.view === 'help' && !anchor) return;
  if (ctx && _helpDocs().some(([f]) => f === 'HANDBUCH.md') && LANG !== 'en') { _help.doc = 'HANDBUCH.md'; _help.pending = ctx; }
  return gotoView('help');
}

function renderHelp() {
  setLeftHeader(_t('Hilfe'), `<button class="btn btn-ghost btn-sm" onclick="helpWindow()" title="${_t('Hilfe in einem eigenen Fenster — zum Nachlesen neben der Arbeit')}">${_t('↗ Eigenes Fenster')}</button>`);
  return _helpRenderInto(document.getElementById('left-body'), document.getElementById('left-tabs'));
}

function helpShow(doc, anchor) {
  _help.doc = doc;
  _help.pending = anchor || null;
  if (document.body.classList.contains('help-standalone')) return helpStandalone();
  return renderHelp();
}

// Eigenes Fenster: dasselbe Dokument, an derselben Stelle (Überschrift oben im Bild)
function helpWindow() {
  const art = document.querySelector('.help-doc');
  let at = '';
  if (art) {
    const view = document.getElementById('left-body').getBoundingClientRect().top + 80;
    for (const h of art.querySelectorAll('h2,h3,h4')) { if (h.getBoundingClientRect().top > view) break; at = h.id; }
  }
  window.open(`/hilfe.html?doc=${encodeURIComponent(_help.doc || '')}${at ? '#' + encodeURIComponent(at) : ''}`, 'plm-hilfe', 'width=1000,height=800');
}

// ── Eigenes Fenster (hilfe.html) ──────────────────────────────
function helpStandalone() {
  const p = new URLSearchParams(location.search);
  if (!_help.doc) _help.doc = p.get('doc');
  if (_help.pending == null && location.hash) { try { _help.pending = decodeURIComponent(location.hash.slice(1)); } catch {} }
  document.title = _t('Hilfe') + ' – PLM & ERP';
  return _helpRenderInto(document.getElementById('help-body'), document.getElementById('help-tabs'));
}
