// Personen, Rollen, Sitzungen und PIN; die Rechte jeder Anfrage.

const express = require('express');
const crypto = require('crypto');
const { AsyncLocalStorage } = require('async_hooks');
const router = express.Router();

module.exports = {
  router, activeUsers, _keepUser,
  get userContext() { return userContext; },
  get USER_COLORS() { return USER_COLORS; },
  get publicUser() { return publicUser; },
  get userMode() { return userMode; },
  get _pinFails() { return _pinFails; },
};

const konfig = require('./konfig');
const datenbank = require('./datenbank');
const { saveDb, run, get, all, runGetId, getSetting } = require('./datenbank');
const { log } = require('./historie');

// Nachvollziehbarkeit, keine Sicherheit: Wer am PC sitzt, wählt sich aus —
// ohne Passwort, Admins auf Wunsch mit PIN. Allein (0–1 Personen) gibt es
// keine Auswahl; die eine Person darf alles und steht in jedem Eintrag. Ab
// zwei Personen fragt PLM beim Öffnen „Wer ist dran?" und nach einer Pause
// bei der nächsten Änderung noch einmal kurz nach. Die Sitzungen liegen nur
// im Speicher: Die Auswahl gilt, bis der Browser schliesst oder PLM endet.
// Rollen: user ändert, superuser gibt zusätzlich frei, admin darf alles.
const userContext = new AsyncLocalStorage();   // Person der laufenden Anfrage, für log()
const ROLES = ['user', 'superuser', 'admin'];
// Farben der Personen — auf den Kacheln bei „Wer ist dran?" findet man sich
// daran schneller. Neue Personen bekommen die erste, die noch niemand hat.
const USER_COLORS = ['#9db4ff', '#6ede9c', '#f5c061', '#c4a2ff', '#79dde3', '#ff8e8e', '#f49ac1', '#ffb074'];
const validColor = c => /^#[0-9a-f]{6}$/i.test(String(c || '')) ? String(c).toLowerCase() : null;
function nextUserColor() {
  const used = new Set(all('SELECT color FROM users WHERE active=1').map(u => u.color));
  return USER_COLORS.find(c => !used.has(c)) || USER_COLORS[used.size % USER_COLORS.length];
}
const ROLE_RANK = { user: 1, superuser: 2, admin: 3 };
const ROLE_LABEL = { user: 'User', superuser: 'Superuser', admin: 'Admin' };
const sessions = new Map();                    // Token → { userId, lastActivity }
const sessionCookie = () => 'plm_user_' + konfig.PORT; // Cookies kennen keinen Port

function activeUsers() {
  // Alphabetisch, damit die Kacheln bei „Wer ist dran?" immer am selben Platz stehen
  return all(`SELECT id, name, role, color, job_title, pin_hash, last_seen_at FROM users WHERE active=1
    ORDER BY name COLLATE NOCASE, id`);
}
const publicUser = u => u && ({ id: u.id, name: u.name, role: u.role, color: u.color || null, job_title: u.job_title || null, has_pin: !!u.pin_hash });
const userMode = users => users.length === 0 ? 'none' : users.length === 1 ? 'single' : 'team';
function idleMinutes() {
  const v = parseFloat(getSetting('user_idle_minutes', '30'));
  return Number.isFinite(v) && v > 0 ? v : 0;
}
function cookieOf(req, name) {
  for (const part of String(req.headers.cookie || '').split(/;\s*/)) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i) === name) return part.slice(i + 1);
  }
  return null;
}

// Wer ist bei dieser Anfrage dran? Allein ist die eine Person Admin.
function resolveUser(req, users = activeUsers()) {
  const mode = userMode(users);
  if (mode === 'none') return { mode, user: null, session: null };
  if (mode === 'single') return { mode, user: { ...publicUser(users[0]), role: 'admin' }, session: null };
  const token = cookieOf(req, sessionCookie());
  const session = token ? sessions.get(token) : null;
  const u = session && users.find(x => x.id === session.userId);
  return { mode, user: u ? publicUser(u) : null, session: u ? session : null };
}

function startSession(req, res, userId) {
  const old = cookieOf(req, sessionCookie());
  if (old) sessions.delete(old);
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, { userId, lastActivity: Date.now() });
  res.setHeader('Set-Cookie', `${sessionCookie()}=${token}; HttpOnly; SameSite=Strict; Path=/`);
}
function endSessionsOf(userId) {
  for (const [token, s] of sessions) if (s.userId === userId) sessions.delete(token);
}

function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + '$' + crypto.scryptSync(pin, salt, 32).toString('hex');
}
function checkPin(pin, stored) {
  const [salt, hash] = String(stored).split('$');
  const got = crypto.scryptSync(pin, salt, 32);
  const want = Buffer.from(hash || '', 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
// PIN oder Passwort: 4 bis 64 beliebige Zeichen. Gespeichert wird nur der
// scrypt-Hash mit eigenem Salt (hashPin) — nie der Text selbst.
const validPin = pin => /^.{4,64}$/s.test(String(pin));

// Falsche PIN: nach 5 Fehlversuchen für diese Person warten — 30 s, jeder
// weitere verdoppelt bis höchstens 15 min. Eine richtige Eingabe setzt zurück.
// Nur im Speicher: Ein Neustart beginnt von vorn.
const PIN_FREE_TRIES = 5, PIN_WAIT_MS = 30 * 1000, PIN_WAIT_MAX_MS = 15 * 60 * 1000;
const _pinFails = new Map();   // user_id → { fails, until }
function pinWaitSeconds(userId) {
  const f = _pinFails.get(userId);
  return f && f.until > Date.now() ? Math.ceil((f.until - Date.now()) / 1000) : 0;
}
// Prüft die PIN mit Sperre. Liefert null (stimmt) oder die Fehlerantwort
function checkPinLimited(userId, pin, stored, wrongMsg) {
  const wait = pinWaitSeconds(userId);
  if (wait) return { status: 429, body: { error: `Zu viele falsche Versuche — bitte in ${wait} Sekunden erneut versuchen`, retry_after: wait } };
  if (checkPin(String(pin ?? ''), stored)) { _pinFails.delete(userId); return null; }
  const f = _pinFails.get(userId) || { fails: 0, until: 0 };
  f.fails++;
  if (f.fails >= PIN_FREE_TRIES) f.until = Date.now() + Math.min(PIN_WAIT_MS * 2 ** (f.fails - PIN_FREE_TRIES), PIN_WAIT_MAX_MS);
  _pinFails.set(userId, f);
  return { status: 403, body: { error: wrongMsg } };
}

// Was braucht eine Anfrage? null = niemand muss gewählt sein
// Diese Anfragen ändern nichts an den Daten
const NO_CHANGE = [/^(POST|DELETE) \/api\/session$/, /^POST \/api\/shutdown$/, /^POST \/api\/parse-(3mf|step-bom)$/,
  /^POST \/api\/print-(receipt|receipt-delivery|receipt-order|label)$/, /^POST \/api\/launch-cad$/, /^POST \/api\/checkout\/open$/,
  /^POST \/api\/datasets\/\d+\/open-in-slicer$/, /^POST \/api\/calc\/preview$/];
// Einstellungen, die jede Person für sich ändern darf
const PERSONAL_SETTINGS = ['font_scale', 'theme', 'ui_lang', 'sort_projects', 'sort_items', 'sort_parts', 'project_view',
  'customer_view', 'supplier_view', 'purchasing_tab', 'production_view', 'orders_view', 'orders_sort', 'orders_collapsed'];
const ADMIN_ONLY = [
  /^PUT \/api\/settings$/,
  /^(PUT|DELETE) \/api\/feedback\/\d+$/,
  /^(POST|PUT) \/api\/users(\/\d+)?$/,
  /^(PUT|POST) \/api\/data-path(\/move|\/open-trash)?$/, /^PUT \/api\/checkout-dir$/,
  /^(PUT|POST) \/api\/external-copy$/,
  /^POST \/api\/backups\/(restore-upload|[^/]+\/restore)$/, /^DELETE \/api\/backups\/[^/]+$/,
  /^POST \/api\/classifications\/rename$/,
  /^(POST|PUT|DELETE) \/api\/(printers|nozzles|material-presets)(\/\d+)?$/,
  /^DELETE \/api\/(projects|items|customers|suppliers|standard-parts)\/\d+$/,
];
// Lesen nur für Admins: ganze Datenbank, Sicherungen, Dateiablage auf der Platte
const ADMIN_READ = [/^GET \/api\/(export|export-named|backups|file-index|feedback|external-copy)$/, /^GET \/api\/backups\/[^/]+\/download$/,
  /^GET \/api\/users\/(\d+|none)\/time-report$/];
function requiredRole(req) {
  const key = req.method + ' ' + req.path;
  if (ADMIN_READ.some(r => r.test(key))) return 'admin';
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || NO_CHANGE.some(r => r.test(key))) return null;
  if (key === 'PUT /api/settings' && Object.keys(req.body || {}).every(k => PERSONAL_SETTINGS.includes(k))) return 'user';
  if (ADMIN_ONLY.some(r => r.test(key))) return 'admin';
  if (/^PUT \/api\/revisions\/\d+\/status$/.test(key) && ['REL', 'OBS'].includes(req.body?.status)) return 'superuser';
  // Einen Änderungsantrag genehmigen oder ablehnen ist wie Freigeben
  if (/^PUT \/api\/ecrs\/\d+\/decision$/.test(key)) return 'superuser';
  return 'user';
}
const ROLE_ERROR = { superuser: 'Freigeben dürfen nur Superuser und Admins.', admin: 'Das dürfen nur Admins.' };

router.use((req, res, next) => {
  // Ohne geladene Datenbank (Sperre, siehe sperre.js) kommen nur Anfragen ohne Benutzer an
  if (!req.path.startsWith('/api/') || !datenbank.db) return next();
  const { mode, user, session } = resolveUser(req);
  req.plmUser = user;
  req.plmMode = mode;
  const need = requiredRole(req);
  if (need && mode === 'team') {
    if (!user) return res.status(401).json({ error: 'Bitte zuerst wählen, wer dran ist', need_user: true });
    const idle = idleMinutes();
    if (idle && Date.now() - session.lastActivity > idle * 60000) {
      return res.status(428).json({ error: `Weiter als ${user.name}?`, confirm_user: true, user });
    }
    if (ROLE_RANK[user.role] < ROLE_RANK[need]) return res.status(403).json({ error: ROLE_ERROR[need] });
  }
  if (session) session.lastActivity = Date.now();
  userContext.run(user, next);
});

// open_feedback: nur die Zahl offener Rückmeldungen, für die Markierung bei den
// Admins in „Wer ist dran?“ — wer im Alltag nicht als Admin arbeitet, sieht so,
// dass etwas wartet. Den Inhalt sehen weiterhin nur Admins.
function sessionInfo(user, users = activeUsers()) {
  const mode = userMode(users);
  const open_feedback = mode === 'team' ? get("SELECT COUNT(*) AS n FROM feedback WHERE status='OPEN'")?.n || 0 : 0;
  return { mode, user, users: users.map(publicUser), idle_minutes: idleMinutes(), roles: ROLE_LABEL, open_feedback };
}
router.get('/api/session', (req, res) => {
  const users = activeUsers();
  res.json(sessionInfo(resolveUser(req, users).user, users));
});
router.post('/api/session', (req, res) => {
  const users = activeUsers();
  if (userMode(users) !== 'team') return res.json(sessionInfo(resolveUser(req, users).user, users));
  const u = users.find(x => x.id === Number(req.body?.user_id));
  if (!u) return res.status(400).json({ error: 'Diese Person gibt es nicht mehr' });
  // Die PIN schützt den Wechsel zu dieser Person — wer nach einer Pause nur weitermacht, braucht sie nicht
  const continues = resolveUser(req, users).user?.id === u.id;
  if (u.pin_hash && !continues) {
    const bad = checkPinLimited(u.id, req.body?.pin, u.pin_hash, 'PIN stimmt nicht');
    if (bad) return res.status(bad.status).json({ ...bad.body, pin_required: true });
  }
  startSession(req, res, u.id);
  run("UPDATE users SET last_seen_at=datetime('now') WHERE id=?", [u.id]);
  saveDb();
  res.json(sessionInfo(publicUser(u)));
});
router.delete('/api/session', (req, res) => {
  const token = cookieOf(req, sessionCookie());
  if (token) sessions.delete(token);
  res.setHeader('Set-Cookie', `${sessionCookie()}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
  res.json({ ok: true });
});
// Eigene PIN setzen, ändern oder entfernen — mit der bisherigen, falls es eine gibt
router.put('/api/session/pin', (req, res) => {
  const me = req.plmUser && get('SELECT * FROM users WHERE id=?', [req.plmUser.id]);
  if (!me) return res.status(400).json({ error: 'Zuerst wählen, wer dran ist' });
  const { pin, current_pin } = req.body || {};
  if (me.pin_hash) {
    const bad = checkPinLimited(me.id, current_pin, me.pin_hash, 'Die bisherige PIN stimmt nicht');
    if (bad) return res.status(bad.status).json(bad.body);
  }
  if (pin && !validPin(pin)) return res.status(400).json({ error: 'Die PIN braucht 4 bis 64 Zeichen' });
  const pinHash = pin ? hashPin(String(pin)) : null;
  run('UPDATE users SET pin_hash=? WHERE id=?', [pinHash, me.id]);
  log('user', me.id, 'Person geändert', `${me.name}: ${!pinHash ? 'PIN entfernt' : me.pin_hash ? 'PIN geändert' : 'PIN gesetzt'}`);
  res.json(publicUser(get('SELECT * FROM users WHERE id=?', [me.id])));
});

router.get('/api/users', (req, res) => {
  const users = all(`SELECT id, name, role, color, job_title, email, phone, active, created_at, last_seen_at, pin_hash IS NOT NULL AS has_pin, hourly_rate
    FROM users ORDER BY active DESC, name COLLATE NOCASE`);
  // Stundensätze sehen nur Admins (allein ist man Admin)
  const admin = req.plmMode !== 'team' || req.plmUser?.role === 'admin';
  if (!admin) users.forEach(u => delete u.hourly_rate);
  res.json(users);
});
const cleanName = n => String(n ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
const cleanJobTitle = t => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
const cleanEmail = t => String(t ?? '').replace(/\s+/g, '').slice(0, 120);
const cleanPhone = t => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
const emailError = e => e && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) ? 'E-Mail-Adresse ungültig' : null;
const nameTaken = (name, exceptId) => all('SELECT id, name FROM users WHERE active=1')
  .some(u => u.id !== exceptId && u.name.toLowerCase() === name.toLowerCase());

router.post('/api/users', (req, res) => {
  const name = cleanName(req.body?.name);
  if (!name) return res.status(400).json({ error: 'Name fehlt' });
  if (nameTaken(name)) return res.status(400).json({ error: `„${name}" gibt es schon` });
  const before = activeUsers();
  // Die erste Person ist allein und darf alles
  const role = before.length === 0 ? 'admin' : (ROLES.includes(req.body?.role) ? req.body.role : 'user');
  // Keine PIN beim Anlegen: Jede Person setzt ihre eigene (Einstellungen → Benutzer)
  const email = cleanEmail(req.body?.email), phone = cleanPhone(req.body?.phone);
  if (emailError(email)) return res.status(400).json({ error: emailError(email) });
  const id = runGetId('INSERT INTO users (name, role, color, pin_hash, job_title, email, phone) VALUES (?,?,?,?,?,?,?)',
    [name, role, validColor(req.body?.color) || nextUserColor(), null, cleanJobTitle(req.body?.job_title) || null, email || null, phone || null]);
  log('user', id, 'Person angelegt', `${name} (${ROLE_LABEL[role]})`);
  // Aus „allein" wird „Team": Die bisherige Person bleibt an diesem Gerät gewählt
  if (before.length === 1 && !resolveUser(req).session) startSession(req, res, before[0].id);
  res.json(publicUser(get('SELECT * FROM users WHERE id=?', [id])));
});

router.put('/api/users/:id', (req, res) => {
  const u = get('SELECT * FROM users WHERE id=?', [req.params.id]);
  if (!u) return res.status(404).json({ error: 'Nicht gefunden' });
  const b = req.body || {};
  const name = b.name !== undefined ? cleanName(b.name) : u.name;
  const role = b.role !== undefined ? b.role : u.role;
  const active = b.active !== undefined ? (b.active ? 1 : 0) : u.active;
  const color = b.color !== undefined ? validColor(b.color) : u.color;
  if (b.color !== undefined && !color) return res.status(400).json({ error: 'Farbe als #rrggbb' });
  const rateIn = b.hourly_rate === '' || b.hourly_rate == null ? null : parseFloat(b.hourly_rate);
  if (b.hourly_rate !== undefined && rateIn !== null && !(rateIn >= 0)) return res.status(400).json({ error: 'Stundensatz als Zahl' });
  const rate = b.hourly_rate !== undefined ? (rateIn || null) : u.hourly_rate;
  const job = b.job_title !== undefined ? (cleanJobTitle(b.job_title) || null) : u.job_title;
  const email = b.email !== undefined ? (cleanEmail(b.email) || null) : u.email;
  const phone = b.phone !== undefined ? (cleanPhone(b.phone) || null) : u.phone;
  if (emailError(email) && email !== u.email) return res.status(400).json({ error: emailError(email) });
  if (!name) return res.status(400).json({ error: 'Name fehlt' });
  if (!ROLES.includes(role)) return res.status(400).json({ error: 'Unbekannte Rolle' });
  if (active && nameTaken(name, u.id)) return res.status(400).json({ error: `„${name}" gibt es schon` });
  const otherAdmins = all("SELECT id FROM users WHERE active=1 AND role='admin' AND id!=?", [u.id]);
  if (!otherAdmins.length && (role !== 'admin' || !active)) {
    return res.status(400).json({ error: 'Es braucht mindestens einen aktiven Admin' });
  }
  let pinHash = u.pin_hash;
  if ('pin' in b) {
    // Eine fremde PIN nur entfernen (z. B. vergessen) — setzen tut jede Person ihre eigene,
    // damit niemand das Passwort eines anderen kennt
    if (b.pin && u.id !== req.plmUser?.id) return res.status(403).json({ error: 'Die PIN einer anderen Person lässt sich nur zurücksetzen — setzen tut sie jede Person selbst.' });
    if (b.pin && !validPin(b.pin)) return res.status(400).json({ error: 'Die PIN braucht 4 bis 64 Zeichen' });
    pinHash = b.pin ? hashPin(String(b.pin)) : null;
    if (!pinHash) _pinFails.delete(u.id);
  }
  run('UPDATE users SET name=?, role=?, active=?, color=?, pin_hash=?, hourly_rate=?, job_title=?, email=?, phone=? WHERE id=?', [name, role, active, color, pinHash, rate, job, email, phone, u.id]);
  if (!active) endSessionsOf(u.id);
  const changes = [name !== u.name && `Name ${u.name} → ${name}`, role !== u.role && `Rolle ${ROLE_LABEL[role]}`,
    active !== u.active && (active ? 'aktiviert' : 'deaktiviert'), color !== u.color && 'Farbe',
    rate !== u.hourly_rate && (rate ? `Stundensatz ${rate}/h` : 'Stundensatz entfernt'),
    job !== u.job_title && (job ? `Funktion ${job}` : 'Funktion entfernt'),
    email !== u.email && (email ? `E-Mail ${email}` : 'E-Mail entfernt'),
    phone !== u.phone && (phone ? `Telefon ${phone}` : 'Telefon entfernt'),
    pinHash !== u.pin_hash && (pinHash ? 'PIN gesetzt' : u.id === req.plmUser?.id ? 'PIN entfernt' : 'PIN zurückgesetzt')]
    .filter(Boolean);
  if (changes.length) log('user', u.id, 'Person geändert', `${name}: ${changes.join(', ')}`);
  res.json(publicUser(get('SELECT * FROM users WHERE id=?', [u.id])));
});

// multer ruft next() aus dem Datenstrom des Uploads auf, dort ist die Person
// der Anfrage nicht mehr bekannt — für die Route wieder herstellen
function _keepUser(m) {
  for (const k of ['single', 'array', 'fields', 'none', 'any']) {
    const orig = m[k].bind(m);
    m[k] = (...args) => {
      const mw = orig(...args);
      return (req, res, next) => mw(req, res, err => userContext.run(req.plmUser ?? null, () => next(err)));
    };
  }
  return m;
}
