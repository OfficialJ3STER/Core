const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

if (!process.env.DATABASE_URL) { console.error('Set DATABASE_URL to your Neon connection string.'); process.exit(1); }
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
pool.on('error', e => console.error(e.message));

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(__dirname, 'public')));

const sha = t => crypto.createHash('sha256').update(t).digest('hex');
const wrap = fn => (req, res, next) => fn(req, res, next).catch(next);
const token = req => (/(?:^|; )core_session=([a-f0-9]{64})/.exec(req.headers.cookie || '') || [])[1];
const cookie = (req, value, age) =>
  `core_session=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${age}${req.secure ? '; Secure' : ''}`;

async function startSession(req, res, user) {
  const t = crypto.randomBytes(32).toString('hex');
  await pool.query(`INSERT INTO sessions VALUES ($1,$2,now()+interval '30 days')`, [sha(t), user.id]);
  res.setHeader('Set-Cookie', cookie(req, t, 30 * 86400));
  res.json({ username: user.username, favorites: await favorites(user.id) });
}
const favorites = async id =>
  (await pool.query('SELECT game_id FROM favorites WHERE user_id=$1', [id])).rows.map(r => r.game_id);
async function currentUser(req) {
  const t = token(req);
  if (!t) return null;
  const r = await pool.query(
    'SELECT u.id,u.username FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now()', [sha(t)]);
  return r.rows[0] || null;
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
  if (typeof username !== 'string' || !/^[A-Za-z0-9_]{3,20}$/.test(username))
    return res.status(400).json({ error: 'Usernames are 3 to 20 letters, numbers or _.' });
  if (typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password) > 72)
    return res.status(400).json({ error: 'Passwords need 8 to 72 characters.' });
  const hash = await bcrypt.hash(password, 12);
  try {
    const r = await pool.query('INSERT INTO users (username,password_hash) VALUES ($1,$2) RETURNING id,username', [username, hash]);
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
  await startSession(req, res, user);
}));

app.post('/api/logout', wrap(async (req, res) => {
  const t = token(req);
  if (t) await pool.query('DELETE FROM sessions WHERE token_hash=$1', [sha(t)]);
  res.setHeader('Set-Cookie', cookie(req, '', 0));
  res.json({});
}));

app.get('/api/me', wrap(async (req, res) => {
  const u = await currentUser(req);
  res.json(u ? { username: u.username, favorites: await favorites(u.id) } : { username: null, favorites: [] });
}));

app.put('/api/favorites/:id', wrap(async (req, res) => {
  const u = await currentUser(req);
  if (!u) return res.status(401).json({ error: 'Log in to save favorites.' });
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 0 || id > 14) return res.status(400).json({ error: 'Unknown game.' });
  await pool.query(req.body && req.body.on
    ? 'INSERT INTO favorites VALUES ($1,$2) ON CONFLICT DO NOTHING'
    : 'DELETE FROM favorites WHERE user_id=$1 AND game_id=$2', [u.id, id]);
  res.json({ favorites: await favorites(u.id) });
}));

app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: 'Something went wrong. Try again.' });
});

const port = process.env.PORT || 3000;
pool.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'))
  .then(() => app.listen(port, () => console.log('Core running on port ' + port)))
  .catch(e => { console.error(e.message); process.exit(1); });
