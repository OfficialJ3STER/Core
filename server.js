const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const multiplayer = require('./mp');
let mp;

if (!process.env.DATABASE_URL) { console.error('Set DATABASE_URL to your Neon connection string.'); process.exit(1); }
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
pool.on('error', e => console.error(e.message));

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.get('/vendor/three.min.js', (req, res) => res.sendFile(require.resolve('three/build/three.min.js')));

const sha = t => crypto.createHash('sha256').update(t).digest('hex');
const wrap = fn => (req, res, next) => fn(req, res, next).catch(next);
const token = req => (/(?:^|; )core_session=([a-f0-9]{64})/.exec(req.headers.cookie || '') || [])[1];
const cookie = (req, value, age) =>
  `core_session=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${age}${req.secure ? '; Secure' : ''}`;

const profile = u => ({ username: u.username, look: u.look, allowRequests: u.allow_requests, admin: !!u.is_admin, corium: u.corium, hat: u.hat,
  nextDaily: u.last_daily ? +new Date(u.last_daily) + 86400000 : 0 });
const goodName = n => typeof n === 'string' && /^[A-Za-z0-9_]{3,20}$/.test(n);
const goodPassword = p => typeof p === 'string' && p.length >= 8 && Buffer.byteLength(p) <= 72;

async function startSession(req, res, user) {
  const t = crypto.randomBytes(32).toString('hex');
  await pool.query(`INSERT INTO sessions VALUES ($1,$2,now()+interval '30 days')`, [sha(t), user.id]);
  res.setHeader('Set-Cookie', cookie(req, t, 30 * 86400));
  res.json(profile(user));
}
// Who is on the site right now. Kept in memory: everyone checks in again after a restart.
const seen = new Map();
// Browsers slow down timers in background tabs to about once a minute, so allow a bit more
const status = id => mp.playing(id) ? 'game' : Date.now() - (seen.get(id) || 0) < 90000 ? 'online' : 'offline';

async function currentUser(req) {
  const t = token(req);
  if (!t) return null;
  const r = await pool.query(
    'SELECT u.id,u.username,u.look,u.allow_requests,u.password_hash,u.is_admin,u.corium,u.hat,u.last_daily FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND NOT u.banned', [sha(t)]);
  const user = r.rows[0] || null;
  if (user) seen.set(user.id, Date.now());
  return user;
}

// Simple limit on sign up and log in attempts per address
const hits = new Map();
setInterval(() => hits.clear(), 15 * 60 * 1000).unref();
function limit(req, res, next) {
  const n = (hits.get(req.ip) || 0) + 1;
  hits.set(req.ip, n);
  if (n > 30) return res.status(429).json({ error: 'Too many tries. Wait a few minutes.' });
  next();
}

app.post('/api/signup', limit, wrap(async (req, res) => {
  const { username, password } = req.body || {};
  if (!goodName(username))
    return res.status(400).json({ error: 'Usernames are 3 to 20 letters, numbers or _.' });
  if (!goodPassword(password))
    return res.status(400).json({ error: 'Passwords need 8 to 72 characters.' });
  const hash = await bcrypt.hash(password, 12);
  try {
    const r = await pool.query('INSERT INTO users (username,password_hash) VALUES ($1,$2) RETURNING id,username,look,allow_requests,is_admin,corium,hat,last_daily', [username, hash]);
    await startSession(req, res, r.rows[0]);
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'That username is taken.' });
    throw e;
  }
}));

app.post('/api/login', limit, wrap(async (req, res) => {
  const { username, password } = req.body || {};
  const r = await pool.query('SELECT * FROM users WHERE lower(username)=lower($1)', [String(username || '')]);
  const user = r.rows[0];
  if (!user || !(await bcrypt.compare(String(password || ''), user.password_hash)))
    return res.status(401).json({ error: 'Wrong username or password.' });
  if (user.banned) return res.status(403).json({ error: 'This account is banned.' });
  await startSession(req, res, user);
}));

app.post('/api/logout', wrap(async (req, res) => {
  const t = token(req);
  const u = await currentUser(req);
  if (u) { mp.kick(u.id); seen.delete(u.id); }
  if (t) await pool.query('DELETE FROM sessions WHERE token_hash=$1', [sha(t)]);
  res.setHeader('Set-Cookie', cookie(req, '', 0));
  res.json({});
}));

app.get('/api/me', wrap(async (req, res) => {
  const u = await currentUser(req);
  res.json(u ? profile(u) : { username: null });
}));

// Games: how many people are playing each one
app.get('/api/games', (req, res) => res.json({ online: mp.online() }));

// Friends
const signedIn = fn => wrap(async (req, res) => {
  const u = await currentUser(req);
  if (!u) return res.status(401).json({ error: 'Log in first.' });
  await fn(req, res, u);
});
const findUser = async name =>
  (await pool.query('SELECT id,username,allow_requests FROM users WHERE lower(username)=lower($1)', [String(name || '')])).rows[0];
const PAIR = '((requester_id=$1 AND addressee_id=$2) OR (requester_id=$2 AND addressee_id=$1))';

app.get('/api/friends', signedIn(async (req, res, me) => {
  const { rows } = await pool.query(
    `SELECT u.id, u.username, COALESCE(u.look,'{}'::jsonb) || jsonb_build_object('hat',u.hat) AS look, f.accepted, f.requester_id=$1 AS sent FROM friendships f
     JOIN users u ON u.id = CASE WHEN f.requester_id=$1 THEN f.addressee_id ELSE f.requester_id END
     WHERE $1 IN (f.requester_id, f.addressee_id) ORDER BY lower(u.username)`, [me.id]);
  res.json({
    friends: rows.filter(r => r.accepted).map(r => r.username),
    incoming: rows.filter(r => !r.accepted && !r.sent).map(r => r.username),
    outgoing: rows.filter(r => !r.accepted && r.sent).map(r => r.username),
    looks: Object.fromEntries(rows.map(r => [r.username, r.look])),
    // only accepted friends can see whether you're online
    status: Object.fromEntries(rows.filter(r => r.accepted).map(r => [r.username, status(r.id)]))
  });
}));

// Send a request. If they already asked you, this accepts it.
app.post('/api/friends/:name', signedIn(async (req, res, me) => {
  const other = await findUser(req.params.name);
  if (!other) return res.status(404).json({ error: 'No player has that username.' });
  if (other.id === me.id) return res.status(400).json({ error: "You can't add yourself." });
  const accepted = await pool.query(
    'UPDATE friendships SET accepted=true WHERE requester_id=$1 AND addressee_id=$2 AND NOT accepted', [other.id, me.id]);
  if (accepted.rowCount) return res.json({ message: `You and ${other.username} are now friends.` });
  const linked = await pool.query(`SELECT 1 FROM friendships WHERE ${PAIR}`, [me.id, other.id]);
  if (!linked.rowCount && !other.allow_requests)
    return res.status(403).json({ error: `${other.username} isn't taking friend requests.` });
  const added = await pool.query(
    'INSERT INTO friendships (requester_id,addressee_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [me.id, other.id]);
  if (added.rowCount) return res.json({ message: `Request sent to ${other.username}.` });
  res.status(409).json({ error: `You already added ${other.username}.` });
}));

// Remove a friend, decline a request or cancel one you sent
app.delete('/api/friends/:name', signedIn(async (req, res, me) => {
  const other = await findUser(req.params.name);
  if (other) await pool.query(`DELETE FROM friendships WHERE ${PAIR}`, [me.id, other.id]);
  res.json({});
}));

// Settings
const passwordMatches = (req, me) => bcrypt.compare(String((req.body || {}).password || ''), me.password_hash);

app.patch('/api/settings', signedIn(async (req, res, me) => {
  const { username, look, allowRequests } = req.body || {};
  if (username !== undefined && !goodName(username))
    return res.status(400).json({ error: 'Usernames are 3 to 20 letters, numbers or _.' });
  const parts = ['head', 'torso', 'arms', 'legs'];
  if (look !== undefined && !(look && parts.every(p => /^#[0-9a-f]{6}$/i.test(look[p]))))
    return res.status(400).json({ error: 'Unknown color.' });
  const saved = look === undefined ? null : JSON.stringify(Object.fromEntries(parts.map(p => [p, look[p]])));
  if (allowRequests !== undefined && typeof allowRequests !== 'boolean')
    return res.status(400).json({ error: 'Unknown setting.' });
  try {
    const r = await pool.query(
      `UPDATE users SET username=COALESCE($2,username), look=COALESCE($3::jsonb,look), allow_requests=COALESCE($4,allow_requests)
       WHERE id=$1 RETURNING username,look,allow_requests,is_admin,corium,hat,last_daily`, [me.id, username, saved, allowRequests]);
    res.json(profile(r.rows[0]));
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'That username is taken.' });
    throw e;
  }
}));

app.post('/api/password', limit, signedIn(async (req, res, me) => {
  const { newPassword } = req.body || {};
  if (!(await passwordMatches(req, me))) return res.status(403).json({ error: 'Your current password is wrong.' });
  if (!goodPassword(newPassword)) return res.status(400).json({ error: 'Passwords need 8 to 72 characters.' });
  await pool.query('UPDATE users SET password_hash=$2 WHERE id=$1', [me.id, await bcrypt.hash(newPassword, 12)]);
  // Sign out every other device
  mp.kick(me.id);
  await pool.query('DELETE FROM sessions WHERE user_id=$1 AND token_hash<>$2', [me.id, sha(token(req))]);
  res.json({});
}));

app.delete('/api/account', limit, signedIn(async (req, res, me) => {
  if (!(await passwordMatches(req, me))) return res.status(403).json({ error: 'Your password is wrong.' });
  mp.kick(me.id);
  await pool.query('DELETE FROM users WHERE id=$1', [me.id]);
  res.setHeader('Set-Cookie', cookie(req, '', 0));
  res.json({});
}));

// Profiles: visible to the player and their friends
app.get('/api/users/:name', signedIn(async (req, res, me) => {
  const u = (await pool.query(
    'SELECT id,username,look,hat,bio,created_at,is_admin FROM users WHERE lower(username)=lower($1)', [req.params.name])).rows[0];
  const allowed = u && (me.is_admin || u.id === me.id ||
    (await pool.query(`SELECT 1 FROM friendships WHERE accepted AND ${PAIR}`, [me.id, u.id])).rowCount);
  if (!allowed) return res.status(404).json({ error: 'You can only view your own and your friends\' profiles.' });
  const n = await pool.query('SELECT count(*)::int AS n FROM friendships WHERE accepted AND $1 IN (requester_id,addressee_id)', [u.id]);
  res.json({ username: u.username, look: { ...u.look, hat: u.hat }, bio: u.bio, joined: u.created_at, friends: n.rows[0].n, mine: u.id === me.id, admin: u.is_admin,
    status: u.id === me.id || (await pool.query(`SELECT 1 FROM friendships WHERE accepted AND ${PAIR}`, [me.id, u.id])).rowCount ? status(u.id) : null });
}));

app.put('/api/bio', signedIn(async (req, res, me) => {
  const { bio } = req.body || {};
  if (typeof bio !== 'string' || bio.length > 200) return res.status(400).json({ error: 'Keep it to 200 characters.' });
  await pool.query('UPDATE users SET bio=$2 WHERE id=$1', [me.id, bio.trim()]);
  res.json({});
}));

// Corium and the shop. Corium is in-game only and can't be bought.
const DAILY = 50;
const ITEMS = { cap: 50, headphones: 120, antenna: 200, crown: 500 };
const fresh = async id => profile((await pool.query('SELECT * FROM users WHERE id=$1', [id])).rows[0]);

app.post('/api/daily', signedIn(async (req, res, me) => {
  const r = await pool.query(
    `UPDATE users SET corium=corium+$2, last_daily=now()
     WHERE id=$1 AND (last_daily IS NULL OR last_daily <= now()-interval '24 hours') RETURNING id`, [me.id, DAILY]);
  if (!r.rowCount) return res.status(409).json({ error: 'You already claimed today. Come back later.' });
  res.json(await fresh(me.id));
}));

const owned = async id => (await pool.query('SELECT item FROM owned_items WHERE user_id=$1', [id])).rows.map(r => r.item);
app.get('/api/shop', signedIn(async (req, res, me) => res.json({ items: ITEMS, owned: await owned(me.id), daily: DAILY })));

app.post('/api/shop/:item', signedIn(async (req, res, me) => {
  const { item } = req.params;
  if (!Object.hasOwn(ITEMS, item)) return res.status(404).json({ error: 'Unknown item.' });
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const added = await db.query('INSERT INTO owned_items VALUES ($1,$2) ON CONFLICT DO NOTHING', [me.id, item]);
    const paid = added.rowCount && (await db.query(
      'UPDATE users SET corium=corium-$2, hat=$3 WHERE id=$1 AND corium>=$2', [me.id, ITEMS[item], item])).rowCount;
    await db.query(paid ? 'COMMIT' : 'ROLLBACK');
    if (!paid) return res.status(409).json({ error: added.rowCount ? "You don't have enough Corium." : 'You already own that.' });
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { db.release(); }
  res.json(await fresh(me.id));
}));

// Wear an owned hat, or take it off
app.put('/api/hat', signedIn(async (req, res, me) => {
  const item = (req.body || {}).item || null;
  if (item && !(await owned(me.id)).includes(item)) return res.status(403).json({ error: "You don't own that." });
  await pool.query('UPDATE users SET hat=$2 WHERE id=$1', [me.id, item]);
  res.json(await fresh(me.id));
}));

// Admin tools. Make someone an admin in the Neon SQL editor:
//   UPDATE users SET is_admin = true WHERE lower(username) = lower('theirname');
const adminOnly = fn => signedIn(async (req, res, me) => {
  if (!me.is_admin) return res.status(403).json({ error: 'Admins only.' });
  await fn(req, res, me);
});

app.post('/api/admin/users/:name/corium', adminOnly(async (req, res) => {
  const amount = (req.body || {}).amount;
  if (!Number.isInteger(amount) || amount < 1 || amount > 1000000000)
    return res.status(400).json({ error: 'Enter a whole number from 1 to 1,000,000,000.' });
  const r = await pool.query(
    'UPDATE users SET corium=LEAST(corium::bigint+$2, 1000000000) WHERE lower(username)=lower($1)', [req.params.name, amount]);
  if (!r.rowCount) return res.status(404).json({ error: 'No player has that username.' });
  res.json({});
}));

app.get('/api/admin/users', adminOnly(async (req, res) => {
  const q = String(req.query.q || '').slice(0, 20).toLowerCase();
  const { rows } = await pool.query(
    `SELECT username,bio,banned,is_admin AS admin FROM users WHERE strpos(lower(username),$1)>0 OR $1=''
     ORDER BY created_at DESC LIMIT 50`, [q]);
  res.json({ users: rows });
}));

app.post('/api/admin/users/:name/:action', adminOnly(async (req, res) => {
  const { name, action } = req.params;
  const sql = {
    ban: 'UPDATE users SET banned=true',
    unban: 'UPDATE users SET banned=false',
    clearbio: "UPDATE users SET bio=''"
  }[action];
  if (!Object.hasOwn({ ban: 1, unban: 1, clearbio: 1 }, action)) return res.status(404).json({ error: 'Unknown action.' });
  const r = await pool.query(`${sql} WHERE lower(username)=lower($1) AND NOT is_admin RETURNING id`, [name]);
  if (!r.rowCount) return res.status(400).json({ error: "That account can't be changed." });
  if (action === 'ban') {
    await pool.query('DELETE FROM sessions WHERE user_id=$1', [r.rows[0].id]);
    mp.kick(r.rows[0].id);
    seen.delete(r.rows[0].id);
  }
  res.json({});
}));

app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: 'Something went wrong. Try again.' });
});

// If ADMIN_USERNAMES is set (comma separated), those existing accounts are the admins.
// It is applied when the server starts, so a new account can't claim a listed name later.
async function syncAdmins() {
  if (process.env.ADMIN_USERNAMES === undefined) return;
  const names = process.env.ADMIN_USERNAMES.split(',').map(n => n.trim().toLowerCase()).filter(Boolean);
  const r = await pool.query('UPDATE users SET is_admin = (lower(username) = ANY($1)) RETURNING username, is_admin', [names]);
  console.log('Admins: ' + (r.rows.filter(u => u.is_admin).map(u => u.username).join(', ') || 'none'));
}

const port = process.env.PORT || 3000;
pool.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'))
  .then(syncAdmins)
  .then(() => { mp = multiplayer(app.listen(port, () => console.log('Core running on port ' + port)), currentUser); })
  .catch(e => { console.error(e.message); process.exit(1); });
