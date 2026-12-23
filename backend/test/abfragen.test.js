// Wiederverwendete Abfragen (src/datenbank.js, ABFRAGEN-CACHE): richtige
// Ergebnisse, auch nach export() — das in sql.js alle Statements freigibt —,
// nach einem Fehler, in Transaktionen, mit neuem Datenbankobjekt und wenn
// mehr verschiedene Abfragen kommen, als der Cache hält.
//
// Ausführen:  npm test   (im backend/-Ordner)

const { test, before } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const initSqlJs = require('sql.js');

const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'datenbank.js'), 'utf8');
const from = src.indexOf('// ── ABFRAGEN-CACHE');
const to = src.indexOf('// ── ENDE ABFRAGEN-CACHE');
assert.ok(from > 0 && to > from, 'Abschnitt ABFRAGEN-CACHE in src/datenbank.js');
const load = () => new Function(`let db; ${src.slice(from, to)}; return { get, all, STMT_CACHE_MAX, setDb: d => { db = d; } };`)();

let SQL;
before(async () => { SQL = await initSqlJs(); });
const fresh = () => {
  const d = new SQL.Database();
  d.run('CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT)');
  d.run("INSERT INTO t (name) VALUES ('a'), ('b'), ('c')");
  return d;
};

test('Abfragen-Cache: gleiche Abfrage mehrfach, mit anderen Werten', () => {
  const q = load(); q.setDb(fresh());
  assert.strictEqual(q.get('SELECT name FROM t WHERE id=?', [1]).name, 'a');
  assert.strictEqual(q.get('SELECT name FROM t WHERE id=?', [3]).name, 'c');
  assert.strictEqual(q.get('SELECT name FROM t WHERE id=?', [9]), undefined);
  assert.deepStrictEqual(q.all('SELECT name FROM t ORDER BY id').map(r => r.name), ['a', 'b', 'c']);
  assert.deepStrictEqual(q.all('SELECT name FROM t ORDER BY id').map(r => r.name), ['a', 'b', 'c'], 'zweites Mal von vorn');
});

test('Abfragen-Cache: nach export() (gibt alle Statements frei) geht es weiter', () => {
  const q = load(); const d = fresh(); q.setDb(d);
  assert.strictEqual(q.get('SELECT COUNT(*) AS n FROM t').n, 3);
  d.export();
  d.run("INSERT INTO t (name) VALUES ('d')");
  assert.strictEqual(q.get('SELECT COUNT(*) AS n FROM t').n, 4);
  d.export(); d.export();
  assert.deepStrictEqual(q.all('SELECT name FROM t WHERE id>?', [2]).map(r => r.name), ['c', 'd']);
});

test('Abfragen-Cache: nichts bleibt offen — Transaktion und Schemaänderung danach gehen', () => {
  const q = load(); const d = fresh(); q.setDb(d);
  q.get('SELECT name FROM t ORDER BY id');          // nur die erste von drei Zeilen gelesen
  d.run('BEGIN'); d.run("INSERT INTO t (name) VALUES ('x')"); d.run('COMMIT');
  d.run('ALTER TABLE t ADD COLUMN extra TEXT');
  assert.deepStrictEqual(Object.keys(q.get('SELECT * FROM t WHERE id=?', [1])), ['id', 'name', 'extra'], 'neue Spalte sichtbar');
});

test('Abfragen-Cache: ein Fehler lässt die Abfrage benutzbar', () => {
  const q = load(); q.setDb(fresh());
  assert.throws(() => q.get('SELECT name FROM t WHERE id=? AND name=?', [1, {}]));   // Wert lässt sich nicht binden
  assert.throws(() => q.get('SELECT nix FROM t'));
  assert.strictEqual(q.get('SELECT name FROM t WHERE id=? AND name=?', [1, 'a']).name, 'a');
});

test('Abfragen-Cache: neues Datenbankobjekt (Übernehmen, Zurückspielen) liest das neue', () => {
  const q = load(); const a = fresh(); q.setDb(a);
  assert.strictEqual(q.get('SELECT COUNT(*) AS n FROM t').n, 3);
  const b = new SQL.Database(); b.run('CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT)'); b.run("INSERT INTO t (name) VALUES ('z')");
  q.setDb(b);
  assert.strictEqual(q.get('SELECT COUNT(*) AS n FROM t').n, 1);
  a.close();
  assert.strictEqual(q.get('SELECT name FROM t').name, 'z');
});

test('Abfragen-Cache: mehr verschiedene Abfragen als Platz — die alten fallen raus, alles stimmt', () => {
  const q = load(); q.setDb(fresh());
  for (let i = 0; i < q.STMT_CACHE_MAX + 50; i++) assert.strictEqual(q.get(`SELECT ${i} AS v`).v, i);
  assert.strictEqual(q.get('SELECT 0 AS v').v, 0, 'verdrängte Abfrage wird neu vorbereitet');
});
