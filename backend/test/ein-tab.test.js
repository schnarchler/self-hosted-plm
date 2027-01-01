// Nur ein PLM-Tab (frontend/public/js/25-ein-tab.js): Öffnet sich PLM in
// einem neuen Tab, tritt der bisherige zurück — er schliesst sich, oder er
// zeigt bei offenem Dialog einen Hinweis mit „Hier weiterarbeiten“.
//
// Ausführen:  npm test   (im backend/-Ordner)

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', 'frontend', 'public', 'js', '25-ein-tab.js'), 'utf8');

// Ein Browser: Tabs teilen sich die Kanäle gleichen Namens. Nachrichten
// kommen wie im Browser später an und nie beim Absender.
function browser() {
  const chans = [];
  let clock = 1000;
  class BroadcastChannel {
    constructor(name) { this.name = name; this.onmessage = null; chans.push(this); }
    postMessage(data) {
      const copy = JSON.parse(JSON.stringify(data));
      for (const c of chans) if (c !== this && c.name === this.name) setImmediate(() => c.onmessage?.({ data: copy }));
    }
  }
  function tab({ dialogOpen = false } = {}) {
    const nodes = {};
    const keyListeners = [];
    const t = { closed: false, title: 'PLM & ERP', nodes, keyListeners };
    const document = {
      get title() { return t.title; }, set title(v) { t.title = v; },
      getElementById: id => nodes[id] || null,
      querySelectorAll: sel => sel === '.overlay.open'
        ? [...(t.dialogOpen ? [{ id: 'itemModal' }] : []), ...Object.values(nodes)] : [],
      createElement: () => {
        const el = { id: '', className: '', style: {}, innerHTML: '',
          remove() { delete nodes[el.id]; }, querySelector: () => ({ focus() {} }) };
        return el;
      },
      body: { appendChild: el => { nodes[el.id] = el; } },
    };
    t.dialogOpen = dialogOpen;
    const ctx = {
      document, BroadcastChannel,
      Date: { now: () => clock },
      window: { close() { t.closed = true; }, addEventListener: (type, fn) => { if (type === 'keydown') keyListeners.push(fn); } },
      _t: s => s,
    };
    vm.createContext(ctx);
    vm.runInContext(SRC + '; this._tabResume = _tabResume; this.inactive = () => _tabInactive;', ctx);
    t.ctx = ctx;
    t.overlay = () => nodes.tabOverlay || null;
    t.key = target => {
      const e = { target, prevented: false, stopped: false,
        preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; } };
      for (const fn of keyListeners) fn(e);
      return e;
    };
    return t;
  }
  return { tab, tick: (ms = 10) => { clock += ms; }, settle: () => new Promise(r => setTimeout(r, 20)) };
}

test('Ein Tab: neuer PLM-Tab — der alte schliesst sich', async () => {
  const b = browser();
  const a = b.tab();
  await b.settle();
  assert.strictEqual(a.ctx.inactive(), false, 'allein bleibt er aktiv');
  b.tick();
  const n = b.tab();
  await b.settle();
  assert.strictEqual(a.closed, true, 'der alte Tab schliesst sich');
  assert.strictEqual(a.ctx.inactive(), true);
  assert.strictEqual(n.closed, false, 'der neue bleibt');
  assert.strictEqual(n.ctx.inactive(), false);
  assert.strictEqual(n.overlay(), null);
});

test('Ein Tab: alter Tab mit offenem Dialog bleibt offen, zeigt den Hinweis und sperrt Tasten', async () => {
  const b = browser();
  const a = b.tab({ dialogOpen: true });
  await b.settle();
  b.tick();
  const n = b.tab();
  await b.settle();
  assert.strictEqual(a.closed, false, 'Eingaben im Dialog gehen nicht verloren');
  assert.ok(a.overlay(), 'Hinweis „in einem anderen Tab offen“');
  assert.match(a.overlay().innerHTML, /PLM ist in einem anderen Tab offen/);
  assert.match(a.overlay().innerHTML, /_tabResume\(\)/);
  assert.match(a.title, /^⏸ PLM & ERP$/);
  const blocked = a.key({ closest: () => null });
  assert.ok(blocked.prevented && blocked.stopped, 'Kürzel unter dem Hinweis wirken nicht');
  const onOverlay = a.key({ closest: sel => (sel === '#tabOverlay' ? {} : null) });
  assert.ok(!onOverlay.prevented, 'der Knopf im Hinweis bleibt bedienbar');
  assert.ok(!n.key({ closest: () => null }).prevented, 'im aktiven Tab gehen Tasten normal');

  // „Hier weiterarbeiten“: der alte wird wieder aktiv, der neue tritt zurück
  b.tick();
  a.ctx._tabResume();
  await b.settle();
  assert.strictEqual(a.ctx.inactive(), false);
  assert.strictEqual(a.overlay(), null);
  assert.strictEqual(a.title, 'PLM & ERP');
  assert.strictEqual(n.closed, true);
  assert.strictEqual(n.ctx.inactive(), true);
});

test('Ein Tab: zwei Tabs im selben Augenblick geladen — genau einer bleibt aktiv', async () => {
  const b = browser();
  const x = b.tab(), y = b.tab();
  await b.settle();
  const active = [x, y].filter(t => !t.ctx.inactive());
  assert.strictEqual(active.length, 1, 'nicht beide zurückgetreten, nicht beide aktiv');
  assert.strictEqual([x, y].filter(t => t.closed).length, 1);
});
