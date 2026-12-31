const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const multiplayer = require('./mp');
const ITEMS = require('./items');
const OFFICIAL = require('./official');
const clean = require('./chat');
const teamCreate = require('./team');
const GENRES = ['All genres','Adventure','Obby','Fighting','Roleplay','Simulator','Tycoon','Racing','Shooter','Horror','Puzzle','Hangout','Building','Sports'];
// a small picture stored as text
const picture = (data, most) => typeof data === 'string' && data.length <= most && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(data);
let mp;

if (!process.env.DATABASE_URL) { console.error('Set DATABASE_URL to your Neon connection string.'); process.exit(1); }
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
pool.on('error', e => console.error(e.message));

const app = express();
app.set('trust proxy', 1);
// studio saves are bigger than everything else
app.use('/api/projects', express.json({ limit: '1600kb' }));
app.use('/api/toolbox', express.json({ limit: '400kb' }));
app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(__dirname, 'public')));
const gizmo = fs.readFileSync(path.join(path.dirname(require.resolve('three/build/three.min.js')), '../examples/js/controls/TransformControls.js'), 'utf8')
  .replace('AXIS_FLIP_TRESHOLD = 0.0', 'AXIS_FLIP_TRESHOLD = -Infinity');
app.get('/vendor/transform.js', (req, res) => res.type('js').send(gizmo));
app.get('/vendor/fengari.js', (req, res) => res.sendFile(require.resolve('fengari-web/dist/fengari-web.js')));
app.get('/vendor/three.min.js', (req, res) => res.sendFile(require.resolve('three/build/three.min.js')));

const sha = t => crypto.createHash('sha256').update(t).digest('hex');
const wrap = fn => (req, res, next) => fn(req, res, next).catch(next);
const token = req => (/(?:^|; )core_session=([a-f0-9]{64})/.exec(req.headers.cookie || '') || [])[1];
const cookie = (req, value, age) =>
  `core_session=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${age}${req.secure ? '; Secure' : ''}`;

const profile = u => ({ username: u.username, look: u.look, allowRequests: u.allow_requests, admin: !!u.is_admin, verified: !!u.verified, corium: u.corium, hat: u.hat, wear: u.wear || {},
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
    'SELECT u.id,u.username,u.look,u.allow_requests,u.password_hash,u.is_admin,u.corium,u.hat,u.wear,u.verified,u.last_daily FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND NOT u.banned', [sha(t)]);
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
    const r = await pool.query('INSERT INTO users (username,password_hash) VALUES ($1,$2) RETURNING id,username,look,allow_requests,is_admin,corium,hat,wear,verified,last_daily', [username, hash]);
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

// Quick sign in. A logged in device asks for a code, and typing it on another device logs
// that one in. Codes are random, last five minutes and work once.
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // nothing that looks like 0, O, 1 or I
app.post('/api/quick-code', wrap(async (req, res) => {
  const me = await currentUser(req);
  if (!me) return res.status(401).json({ error: 'Log in first.' });
  const code = Array.from({ length: 8 }, () => CODE_LETTERS[crypto.randomInt(CODE_LETTERS.length)]).join('');
  // one code per account: a new one replaces the old one
  await pool.query(
    `INSERT INTO quick_codes (user_id,code_hash,expires_at) VALUES ($1,$2,now()+interval '5 minutes')
     ON CONFLICT (user_id) DO UPDATE SET code_hash=$2, expires_at=now()+interval '5 minutes'`, [me.id, sha(code)]);
  res.json({ code, seconds: 300 });
}));
app.post('/api/quick-login', limit, wrap(async (req, res) => {
  const code = String((req.body || {}).code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const used = await pool.query('DELETE FROM quick_codes WHERE code_hash=$1 AND expires_at>now() RETURNING user_id', [sha(code)]);
  const user = used.rowCount && (await pool.query('SELECT * FROM users WHERE id=$1', [used.rows[0].user_id])).rows[0];
  if (!user) return res.status(401).json({ error: "That code is wrong or has run out." });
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

// Games: how many people are playing, and the games players have published
const published = async id => (await pool.query(
  `SELECT p.name, p.published AS parts, u.username AS by FROM projects p JOIN users u ON u.id=p.user_id
   WHERE p.id=$1 AND p.published IS NOT NULL AND p.official IS NULL AND NOT u.banned`, [id])).rows[0];
const publishedId = game => Number((/^p([1-9][0-9]{0,8})$/.exec(game) || [])[1]) || 0;
app.get('/api/games', wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT 'p'||p.id AS id, p.name, u.username AS by, p.description, p.genre, md5(p.thumbnail) AS thumb FROM projects p JOIN users u ON u.id=p.user_id
     WHERE p.published IS NOT NULL AND p.official IS NULL AND NOT u.banned ORDER BY p.published_at DESC LIMIT 60`);
  const made = await pool.query('SELECT p.official, u.username, p.description, p.genre, md5(p.thumbnail) AS thumb FROM projects p JOIN users u ON u.id=p.user_id WHERE p.official IS NOT NULL');
  res.json({ online: mp.online(), games: rows, official: Object.fromEntries(made.rows.map(r => [r.official, r.username])),
    pages: Object.fromEntries(made.rows.map(r => [r.official, { description: r.description, genre: r.genre, thumb: r.thumb }])) });
}));
app.get('/api/thumb/:game', wrap(async (req, res) => {
  const game = req.params.game, id = publishedId(game);
  const r = await pool.query(`SELECT p.thumbnail FROM projects p JOIN users u ON u.id=p.user_id WHERE NOT u.banned AND (p.official=$1 OR (p.id=$2 AND p.published IS NOT NULL AND p.official IS NULL))`, [game, id]);
  const match = r.rowCount && /^data:(image\/\w+);base64,(.+)$/.exec(r.rows[0].thumbnail || '');
  if (!match) return res.status(404).end();
  res.set('Cache-Control', 'public, max-age=86400').set('X-Content-Type-Options', 'nosniff').type(match[1]).send(Buffer.from(match[2], 'base64'));
}));
app.get('/api/games/:game', wrap(async (req, res) => {
  // a built-in game: parts is null until the official account publishes its own version
  if (Object.hasOwn(OFFICIAL, req.params.game)) {
    const own = (await pool.query('SELECT published AS parts FROM projects WHERE official=$1', [req.params.game])).rows[0];
    return res.json({ parts: own ? own.parts : null });
  }
  const g = publishedId(req.params.game) && await published(publishedId(req.params.game));
  if (!g) return res.status(404).json({ error: "That game isn't published." });
  res.json(g);
}));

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
    `SELECT u.id, u.username, u.verified, COALESCE(u.look,'{}'::jsonb) || u.wear || jsonb_build_object('hat',u.hat) AS look, f.accepted, f.requester_id=$1 AS sent FROM friendships f
     JOIN users u ON u.id = CASE WHEN f.requester_id=$1 THEN f.addressee_id ELSE f.requester_id END
     WHERE $1 IN (f.requester_id, f.addressee_id) ORDER BY lower(u.username)`, [me.id]);
  res.json({
    friends: rows.filter(r => r.accepted).map(r => r.username),
    incoming: rows.filter(r => !r.accepted && !r.sent).map(r => r.username),
    outgoing: rows.filter(r => !r.accepted && r.sent).map(r => r.username),
    verified: rows.filter(r => r.verified).map(r => r.username),
    looks: Object.fromEntries(rows.map(r => [r.username, r.look])),
    // the game each friend is in right now, so you can join them
    playing: Object.fromEntries(rows.filter(r => r.accepted && mp.gameOf(r.id)).map(r => [r.username, mp.gameOf(r.id)])),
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
  if (other) {
    await pool.query(`DELETE FROM friendships WHERE ${PAIR}`, [me.id, other.id]);
    // and they can no longer edit each other's projects
    await pool.query('DELETE FROM project_team t USING projects p WHERE p.id=t.project_id AND ((p.user_id=$1 AND t.user_id=$2) OR (p.user_id=$2 AND t.user_id=$1))', [me.id, other.id]);
    team.reconnect();
  }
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
       WHERE id=$1 RETURNING username,look,allow_requests,is_admin,corium,hat,wear,verified,last_daily`, [me.id, username, saved, allowRequests]);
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
  await pool.query('DELETE FROM quick_codes WHERE user_id=$1', [me.id]);
  res.json({});
}));

app.delete('/api/account', limit, signedIn(async (req, res, me) => {
  if (!(await passwordMatches(req, me))) return res.status(403).json({ error: 'Your password is wrong.' });
  mp.kick(me.id);
  await pool.query('DELETE FROM users WHERE id=$1', [me.id]);
  res.setHeader('Set-Cookie', cookie(req, '', 0));
  res.json({});
}));

// The friends and items behind the numbers on a profile
app.get('/api/users/:name/list', signedIn(async (req, res, me) => {
  const u = (await pool.query('SELECT id,banned FROM users WHERE lower(username)=lower($1)', [req.params.name])).rows[0];
  if (!u || (u.banned && !me.is_admin)) return res.status(404).json({ error: 'No player has that username.' });
  const friends = await pool.query(
    `SELECT u.username FROM friendships f JOIN users u ON u.id = CASE WHEN f.requester_id=$1 THEN f.addressee_id ELSE f.requester_id END
     WHERE f.accepted AND $1 IN (f.requester_id, f.addressee_id) AND NOT u.banned ORDER BY lower(u.username)`, [u.id]);
  const items = (await owned(u.id)).filter(r => Object.hasOwn(ITEMS, r.item)).map(r => ({ id: r.item, name: ITEMS[r.item].name, slot: ITEMS[r.item].slot, serial: r.serial }));
  res.json({ friends: friends.rows.map(r => r.username), items });
}));

// Profiles. Everyone signed in can see the avatar, items and games. The About text and
// online status are only for friends.
app.get('/api/users/:name', signedIn(async (req, res, me) => {
  const u = (await pool.query(
    'SELECT id,username,look,hat,wear,verified,bio,created_at,is_admin,banned,allow_requests FROM users WHERE lower(username)=lower($1)', [req.params.name])).rows[0];
  if (!u || (u.banned && !me.is_admin)) return res.status(404).json({ error: 'No player has that username.' });
  const link = (await pool.query(`SELECT accepted, requester_id=$1 AS sent FROM friendships WHERE ${PAIR}`, [me.id, u.id])).rows[0];
  const relation = u.id === me.id ? 'self' : !link ? 'none' : link.accepted ? 'friend' : link.sent ? 'outgoing' : 'incoming';
  const close = relation === 'self' || relation === 'friend';
  const n = await pool.query('SELECT count(*)::int AS n FROM friendships WHERE accepted AND $1 IN (requester_id,addressee_id)', [u.id]);
  const games = await pool.query("SELECT COALESCE(official,'p'||id) AS id, name FROM projects WHERE user_id=$1 AND (published IS NOT NULL OR official IS NOT NULL) ORDER BY official, published_at DESC LIMIT 12", [u.id]);
  const lim = await limiteds(), mine = await owned(u.id);
  const wearing = [u.hat, ...Object.values(u.wear || {})].filter(id => Object.hasOwn(ITEMS, id || '')).map(id => ({
    id, name: ITEMS[id].name, slot: ITEMS[id].slot, price: lim[id] ? lim[id].price : ITEMS[id].price,
    limited: !!lim[id], serial: (mine.find(r => r.item === id) || {}).serial || null }));
  res.json({ username: u.username, look: { ...u.look, ...u.wear, hat: u.hat }, verified: u.verified, admin: u.is_admin,
    joined: u.created_at, friends: n.rows[0].n, items: mine.length, wearing, games: games.rows, relation,
    canAdd: u.allow_requests, bio: close || me.is_admin ? u.bio : null, status: close ? status(u.id) : null, playing: relation === 'friend' ? mp.gameOf(u.id) : null });
}));

app.put('/api/bio', signedIn(async (req, res, me) => {
  const { bio } = req.body || {};
  if (typeof bio !== 'string' || bio.length > 200) return res.status(400).json({ error: 'Keep it to 200 characters.' });
  await pool.query('UPDATE users SET bio=$2 WHERE id=$1', [me.id, bio.trim()]);
  res.json({});
}));

// Corium and the shop. Corium is in-game only and can't be bought.
const DAILY = 50;
const fresh = async id => profile((await pool.query('SELECT * FROM users WHERE id=$1', [id])).rows[0]);

app.post('/api/daily', signedIn(async (req, res, me) => {
  const r = await pool.query(
    `UPDATE users SET corium=corium+$2, last_daily=now()
     WHERE id=$1 AND (last_daily IS NULL OR last_daily <= now()-interval '24 hours') RETURNING id`, [me.id, DAILY]);
  if (!r.rowCount) return res.status(409).json({ error: 'You already claimed today. Come back later.' });
  res.json(await fresh(me.id));
}));

const owned = async id => (await pool.query('SELECT item,serial FROM owned_items WHERE user_id=$1', [id])).rows;
const limiteds = async () => Object.fromEntries((await pool.query('SELECT * FROM limited_items')).rows.map(r => [r.item, r]));

const offsale = async () => new Set((await pool.query('SELECT item FROM offsale_items')).rows.map(r => r.item));
app.get('/api/shop', signedIn(async (req, res, me) => {
  const lim = await limiteds(), mine = await owned(me.id), off = await offsale();
  const items = Object.fromEntries(Object.entries(ITEMS).map(([id, it]) => [id, lim[id]
    ? { ...it, price: lim[id].price, limited: true, stock: lim[id].stock, left: Math.max(0, lim[id].stock - lim[id].sold) }
    : it]).map(([id, it]) => [id, off.has(id) ? { ...it, offsale: true } : it]));
  res.json({ items, bundles: ITEMS.BUNDLES, owned: mine.map(r => r.item), serials: Object.fromEntries(mine.filter(r => r.serial).map(r => [r.item, r.serial])), daily: DAILY });
}));

// Put an item on, or take a slot off (item = null)
const equip = (db, id, slot, item) => slot === 'hat'
  ? db.query('UPDATE users SET hat=$2 WHERE id=$1', [id, item])
  : db.query('UPDATE users SET wear = CASE WHEN $3::text IS NULL THEN wear - $2::text ELSE wear || jsonb_build_object($2::text,$3::text) END WHERE id=$1', [id, slot, item]);

// A bundle gives every piece you don't have yet, and you only pay for those
app.post('/api/bundle/:id', signedIn(async (req, res, me) => {
  if (!Object.hasOwn(ITEMS.BUNDLES, req.params.id)) return res.status(404).json({ error: 'Unknown bundle.' });
  const bundle = ITEMS.BUNDLES[req.params.id];
  const db = await pool.connect();
  const fail = async error => { await db.query('ROLLBACK'); res.status(409).json({ error }); };
  try {
    await db.query('BEGIN');
    const missing = [];
    for (const item of bundle.items) {
      const added = await db.query('INSERT INTO owned_items (user_id,item) VALUES ($1,$2) ON CONFLICT DO NOTHING', [me.id, item]);
      if (added.rowCount) missing.push(item);
    }
    if (!missing.length) return await fail('You already own all of it.');
    const blocked = await db.query('SELECT 1 FROM offsale_items WHERE item = ANY($1) UNION ALL SELECT 1 FROM limited_items WHERE item = ANY($1)', [missing]);
    if (blocked.rowCount) return await fail('Part of this bundle is off sale or limited.');
    const sum = list => list.reduce((n, id) => n + ITEMS[id].price, 0);
    const price = Math.round(bundle.price * sum(missing) / sum(bundle.items));
    if (price !== (req.body || {}).price) return await fail('The price changed. Check it and try again.');
    const paid = await db.query('UPDATE users SET corium=corium-$2 WHERE id=$1 AND corium>=$2', [me.id, price]);
    if (!paid.rowCount) return await fail("You don't have enough Corium.");
    await db.query('COMMIT');
    res.json(await fresh(me.id));
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  } finally {
    db.release();
  }
}));

app.post('/api/shop/:item', signedIn(async (req, res, me) => {
  const { item } = req.params;
  if (!Object.hasOwn(ITEMS, item)) return res.status(404).json({ error: 'Unknown item.' });
  if (Object.values(ITEMS.BUNDLES).some(b => b.items.includes(item))) return res.status(409).json({ error: 'That only comes in a bundle.' });
  const db = await pool.connect();
  const fail = async error => { await db.query('ROLLBACK'); res.status(409).json({ error }); };
  try {
    await db.query('BEGIN');
    const added = await db.query('INSERT INTO owned_items (user_id,item) VALUES ($1,$2) ON CONFLICT DO NOTHING', [me.id, item]);
    if (!added.rowCount) return await fail('You already own that.');
    if ((await db.query('SELECT 1 FROM offsale_items WHERE item=$1', [item])).rowCount) return await fail("That item is off sale.");
    let price = ITEMS[item].price;
    // locks the row, so two people can't both buy the last copy
    const lim = (await db.query('SELECT * FROM limited_items WHERE item=$1 FOR UPDATE', [item])).rows[0];
    if (lim) {
      if (lim.sold >= lim.stock) return await fail('Sold out.');
      price = lim.price;
    }
    // don't charge more than the price the player saw
    const seen = (req.body || {}).price;
    if (price !== seen) return await fail('The price changed. Check it and try again.');
    const paid = await db.query('UPDATE users SET corium=corium-$2 WHERE id=$1 AND corium>=$2', [me.id, price]);
    if (!paid.rowCount) return await fail("You don't have enough Corium.");
    if (lim) {
      await db.query('UPDATE limited_items SET sold=sold+1 WHERE item=$1', [item]);
      await db.query('UPDATE owned_items SET serial=$3 WHERE user_id=$1 AND item=$2', [me.id, item, lim.sold + 1]);
    }
    await equip(db, me.id, ITEMS[item].slot, item);
    await db.query('COMMIT');
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { db.release(); }
  res.json(await fresh(me.id));
}));

app.put('/api/wear', signedIn(async (req, res, me) => {
  const { slot, item = null } = req.body || {};
  if (!['hat', 'face', 'shirt', 'pants', 'back', 'headpart', 'torsopart', 'armpart', 'legpart', 'gear', 'hair', 'neck'].includes(slot)) return res.status(400).json({ error: 'Unknown slot.' });
  if (item !== null && !(Object.hasOwn(ITEMS, item) && ITEMS[item].slot === slot && (await owned(me.id)).some(r => r.item === item)))
    return res.status(403).json({ error: "You don't own that." });
  await equip(pool, me.id, slot, item);
  res.json(await fresh(me.id));
}));

// CoreX studio projects. Each player only ever sees their own.
const TEMPLATES = ['baseplate', 'grass', 'empty'];
app.get('/api/projects', signedIn(async (req, res, me) => {
  const { rows } = await pool.query(`SELECT p.id,p.name,p.template,p.updated_at AS updated,p.published IS NOT NULL AS published,p.user_id<>$1 AS shared,u.username AS by
    FROM projects p JOIN users u ON u.id=p.user_id
    WHERE p.user_id=$1 OR EXISTS(SELECT 1 FROM project_team t WHERE t.project_id=p.id AND t.user_id=$1) ORDER BY p.updated_at DESC`, [me.id]);
  res.json({ projects: rows });
}));
app.post('/api/projects', signedIn(async (req, res, me) => {
  const { name, template } = req.body || {};
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 40) return res.status(400).json({ error: 'Give it a name of up to 40 characters.' });
  if (!TEMPLATES.includes(template)) return res.status(400).json({ error: 'Unknown template.' });
  const r = await pool.query(
    `INSERT INTO projects (user_id,name,template) SELECT $1,$2,$3 WHERE (SELECT count(*) FROM projects WHERE user_id=$1) < 50
     RETURNING id,name,template,updated_at AS updated`, [me.id, name.trim(), template]);
  if (!r.rowCount) return res.status(409).json({ error: 'You can have up to 50 projects. Delete one first.' });
  res.json(r.rows[0]);
}));
const SHAPES = ['terrain', 'block', 'ball', 'cylinder', 'wedge', 'spawn', 'pointlight', 'spotlight', 'lighting'];
const SCRIPTS = ['script', 'localscript', 'modulescript'];
const projectId = req => { const id = Number(req.params.id); return Number.isInteger(id) && id > 0 && id < 2147483647 ? id : 0; };
// Keep only the fields we know, with sensible values
const MATERIALS = ['plastic', 'smooth', 'wood', 'planks', 'brick', 'concrete', 'metal', 'grass', 'sand', 'fabric', 'ice', 'glass', 'neon'];
const isLight = p => p.shape === 'pointlight' || p.shape === 'spotlight';
function cleanParts(list) {
  if (!Array.isArray(list) || list.length > 1100) return null;
  const num = (n, min, top) => Number.isFinite(n) && n >= min && n <= top;
  const vec = (v, min, top) => Array.isArray(v) && v.length === 3 && v.every(n => num(n, min, top));
  const named = p => p && typeof p.name === 'string' && p.name.length >= 1 && p.name.length <= 40;
  let scripts = 0, lights = 0, parts = 0, pictures = 0;
  const FACES = ['front', 'back', 'left', 'right', 'top', 'bottom'];
  const decal = d => d && FACES.includes(d.face) && picture(d.image, 90000) && (pictures += d.image.length) <= 1000000;
  const script = s => named(s) && SCRIPTS.includes(s.type) && typeof s.source === 'string' && s.source.length <= 20000 && ++scripts <= 60;
  const out = [];
  for (const p of list) {
    if (!named(p)) return null;
    const place = typeof p.in === 'string' && /^(workspace|replicated|server|startergui|starterpack|[fp][a-z0-9]{1,10})$/.test(p.in);
    if (['frame', 'textlabel', 'textbutton'].includes(p.shape)) {
      if (out.filter(o => 'w' in o).length >= 100 || !/^#[0-9a-f]{6}$/i.test(p.color) || !num(p.x, -2000, 2000) || !num(p.y, -2000, 2000) || !num(p.w, 1, 2000) || !num(p.h, 1, 2000)) return null;
      out.push({ name: p.name, shape: p.shape, color: p.color, x: p.x, y: p.y, w: p.w, h: p.h, text: String(p.text || '').slice(0, 200) });
      continue;
    }
    if (p.shape === 'folder' || p.shape === 'tool') {
      if (!/^f[a-z0-9]{1,10}$/.test(p.id) || out.filter(o => o.shape === 'folder' || o.shape === 'tool').length >= 100) return null;
      out.push({ name: p.name, shape: p.shape, id: p.id, ...(place && { in: p.in }) });
      continue;
    }
    if (SCRIPTS.includes(p.shape)) { // a script that isn't inside a part
      if (!script({ ...p, type: p.shape })) return null;
      out.push({ name: p.name, shape: p.shape, source: p.source, ...(place && p.in !== 'server' && { in: p.in }) });
      continue;
    }
    if (p.shape === 'camera') { // how the camera works in this game
      if (!num(p.fov, 30, 110) || !num(p.minZoom, 0, 200) || !num(p.maxZoom, 0, 200) || !['classic', 'first'].includes(p.mode)) return null;
      out.push({ name: 'Camera', shape: 'camera', fov: p.fov, minZoom: p.minZoom, maxZoom: p.maxZoom, mode: p.mode });
      continue;
    }
    if (p.decals !== undefined && !(Array.isArray(p.decals) && p.decals.length <= 6 && p.decals.every(decal))) return null;
    if (!SHAPES.includes(p.shape) || !/^#[0-9a-f]{6}$/i.test(p.color) || !vec(p.pos, -2000, 2000) || !vec(p.size, .1, 1024) || !vec(p.rot, -360, 360)) return null;
    if (p.mat !== undefined && !(p.shape === 'lighting' ? ['day', 'night'] : MATERIALS).includes(p.mat)) return null;
    const light = isLight(p);
    if (light && !(num(p.brightness, 0, 10) && num(p.range, 1, 120) && num(p.angle, 10, 160) && ++lights <= 16)) return null;
    if (p.scripts !== undefined && !(Array.isArray(p.scripts) && p.scripts.every(script))) return null;
    if (p.shape !== 'lighting' && ++parts > 1000) return null;
    if (['transparency', 'reflectance'].some(k => p[k] !== undefined && !num(p[k], 0, 1))) return null;
    out.push({ name: p.name, shape: p.shape, color: p.color, pos: p.pos, size: p.size, rot: p.rot, grid: p.grid === true, ...(/^p[a-z0-9]{1,10}$/.test(p.id) && { id: p.id }), ...(place && p.in !== 'workspace' && { in: p.in }), ...(p.collide === false && { collide: false }), ...(p.transparency && { transparency: p.transparency }), ...(p.reflectance && { reflectance: p.reflectance }),
      ...(p.castShadow === false && { castShadow: false }), ...(p.canTouch === false && { canTouch: false }), ...(p.anchored === false && { anchored: false }),
      ...(p.mat && { mat: p.mat }), ...(light && { brightness: p.brightness, range: p.range, angle: p.angle }),
      ...(p.decals && p.decals.length && { decals: p.decals.map(d => ({ face: d.face, image: d.image })) }),
      ...(p.scripts && p.scripts.length && { scripts: p.scripts.map(s => ({ name: s.name, type: s.type, source: s.source })) }) });
  }
  out.forEach((o, i) => { if (/^[a-z0-9]{1,16}$/.test(list[i].key)) o.key = list[i].key; });
  return out;
}
const team = teamCreate({ app, pool, signedIn, cleanParts, projectId, findUser });
app.get('/api/projects/:id', signedIn(async (req, res, me) => {
  const id = projectId(req), can = await team.access(id, me.id);
  if (!can) return res.status(404).json({ error: 'Project not found.' });
  await team.load(id);
  const r = await pool.query('SELECT id,name,template,parts,description,genre,thumbnail,published IS NOT NULL AS published FROM projects WHERE id=$1', [id]);
  res.json({ ...r.rows[0], owner: can.owner, team: can.team });
}));
app.put('/api/projects/:id/name', signedIn(async (req, res, me) => {
  const name = String((req.body || {}).name || '').trim();
  if (!name || name.length > 40) return res.status(400).json({ error: 'Give it a name of up to 40 characters.' });
  await pool.query('UPDATE projects SET name=$3 WHERE id=$1 AND user_id=$2', [projectId(req), me.id, name]);
  res.json({});
}));
app.put('/api/projects/:id', signedIn(async (req, res, me) => {
  const parts = cleanParts((req.body || {}).parts);
  if (!parts) return res.status(400).json({ error: "Couldn't save. A project can hold up to 1,000 parts, 16 lights and 60 scripts." });
  // saving the whole project at once would undo what teammates just did
  const can = await team.access(projectId(req), me.id);
  if (can && can.team) return res.status(409).json({ error: 'This is a team project now. Open it again to keep building.' });
  team.forget(projectId(req));
  const r = await pool.query('UPDATE projects SET parts=$3, updated_at=now() WHERE id=$1 AND user_id=$2', [projectId(req), me.id, JSON.stringify(parts)]);
  if (!r.rowCount) return res.status(404).json({ error: 'Project not found.' });
  res.json({});
}));
// The game's page on Core: description, genre and picture
app.put('/api/projects/:id/page', signedIn(async (req, res, me) => {
  const { description, genre, thumbnail } = req.body || {};
  if (typeof description !== 'string' || description.length > 200) return res.status(400).json({ error: 'Keep the description to 200 characters.' });
  if (!GENRES.includes(genre)) return res.status(400).json({ error: 'Pick a genre.' });
  if (thumbnail !== undefined && thumbnail !== null && !picture(thumbnail, 300000)) return res.status(400).json({ error: "That picture couldn't be used." });
  const r = await pool.query('UPDATE projects SET description=$3, genre=$4, thumbnail=CASE WHEN $5 THEN $6 ELSE thumbnail END WHERE id=$1 AND user_id=$2',
    [projectId(req), me.id, clean(description), genre, thumbnail !== undefined, thumbnail || null]);
  if (!r.rowCount) return res.status(404).json({ error: 'Project not found.' });
  res.json({ description: clean(description) });
}));
// Publishing puts a copy on Core. Saving later doesn't change it until you publish again.
app.post('/api/projects/:id/publish', signedIn(async (req, res, me) => {
  const r = await pool.query('UPDATE projects SET published=parts, published_at=now() WHERE id=$1 AND user_id=$2 AND parts IS NOT NULL RETURNING official', [projectId(req), me.id]);
  if (!r.rowCount) return res.status(404).json({ error: 'Save the project first.' });
  res.json({ game: r.rows[0].official || 'p' + projectId(req) });
}));
app.delete('/api/projects/:id/publish', signedIn(async (req, res, me) => {
  const r = await pool.query('UPDATE projects SET published=NULL WHERE id=$1 AND (user_id=$2 OR $3) RETURNING official', [projectId(req), me.id, !!me.is_admin]);
  if (r.rowCount) mp.close(r.rows[0].official || 'p' + projectId(req));
  res.json({});
}));
app.delete('/api/projects/:id', signedIn(async (req, res, me) => {
  const kept = await pool.query('SELECT 1 FROM projects WHERE id=$1 AND user_id=$2 AND official IS NOT NULL', [projectId(req), me.id]);
  if (kept.rowCount) return res.status(409).json({ error: "This is one of Core's own games, so it can't be deleted." });
  const id = Number(req.params.id);
  if (Number.isInteger(id) && id > 0 && id < 2147483647) await pool.query('DELETE FROM projects WHERE id=$1 AND user_id=$2', [id, me.id]);
  res.json({});
}));

// The Toolbox: models and scripts shared between players
app.get('/api/toolbox', signedIn(async (req, res, me) => {
  const q = String(req.query.q || '').slice(0, 40).toLowerCase();
  const { rows } = await pool.query(
    `SELECT t.id,t.name,t.kind,u.username AS author,(t.user_id=$2 OR $3) AS removable FROM toolbox_items t JOIN users u ON u.id=t.user_id
     WHERE NOT coalesce(u.banned,false) AND (strpos(lower(t.name),$1)>0 OR $1='') ORDER BY t.id DESC LIMIT 60`, [q, me.id, !!me.is_admin]);
  res.json({ items: rows });
}));
app.get('/api/toolbox/:id', signedIn(async (req, res) => {
  const r = await pool.query('SELECT t.parts FROM toolbox_items t JOIN users u ON u.id=t.user_id WHERE t.id=$1 AND NOT coalesce(u.banned,false)', [projectId(req)]);
  if (!r.rowCount) return res.status(404).json({ error: 'That item was removed.' });
  res.json(r.rows[0]);
}));
app.post('/api/toolbox', signedIn(async (req, res, me) => {
  const { name, parts: list } = req.body || {};
  const parts = cleanParts(list);
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 40 || !parts || !parts.length)
    return res.status(400).json({ error: "Couldn't upload that." });
  const kind = parts.every(p => SCRIPTS.includes(p.shape)) ? 'script' : 'model';
  const r = await pool.query(
    `INSERT INTO toolbox_items (user_id,name,kind,parts) SELECT $1,$2,$3,$4 WHERE (SELECT count(*) FROM toolbox_items WHERE user_id=$1) < 50`,
    [me.id, name.trim(), kind, JSON.stringify(parts)]);
  if (!r.rowCount) return res.status(409).json({ error: 'You can upload up to 50 items. Remove one first.' });
  res.json({});
}));
app.delete('/api/toolbox/:id', signedIn(async (req, res, me) => {
  await pool.query('DELETE FROM toolbox_items WHERE id=$1 AND (user_id=$2 OR $3)', [projectId(req), me.id, !!me.is_admin]);
  res.json({});
}));

// Reports from players, read on the Admin page
app.post('/api/reports', signedIn(async (req, res, me) => {
  const { target, reason, note, game } = req.body || {};
  const text = (v, n) => String(v || '').slice(0, n);
  if (!text(reason, 60)) return res.status(400).json({ error: 'Pick a reason.' });
  let who = null;
  if (target) {
    who = (await pool.query('SELECT id FROM users WHERE lower(username)=lower($1)', [text(target, 20)])).rows[0];
    if (!who || who.id === me.id) return res.status(400).json({ error: "Couldn't find that player." });
  }
  const r = await pool.query(
    `INSERT INTO reports (reporter_id,target_id,reason,note,game) SELECT $1,$2,$3,$4,$5
     WHERE (SELECT count(*) FROM reports WHERE reporter_id=$1 AND created_at > now() - interval '1 day') < 20`,
    [me.id, who && who.id, text(reason, 60), text(note, 300), text(game, 40)]);
  if (!r.rowCount) return res.status(429).json({ error: "You've sent a lot of reports today. Try again tomorrow." });
  res.json({});
}));
app.get('/api/admin/reports', signedIn(async (req, res, me) => {
  if (!me.is_admin) return res.status(403).json({ error: 'Admins only.' });
  const { rows } = await pool.query(
    `SELECT r.id,a.username AS reporter,coalesce(b.username,'the game') AS target,r.reason,r.note,r.game,r.created_at AS at
     FROM reports r JOIN users a ON a.id=r.reporter_id LEFT JOIN users b ON b.id=r.target_id ORDER BY r.id DESC LIMIT 100`);
  res.json({ reports: rows });
}));
app.delete('/api/admin/reports/:id', signedIn(async (req, res, me) => {
  if (!me.is_admin) return res.status(403).json({ error: 'Admins only.' });
  await pool.query('DELETE FROM reports WHERE id=$1', [projectId(req)]);
  res.json({});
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
    `SELECT username,bio,banned,verified,is_admin AS admin FROM users WHERE strpos(lower(username),$1)>0 OR $1=''
     ORDER BY created_at DESC LIMIT 50`, [q]);
  res.json({ users: rows });
}));

// Make an item limited (only so many copies), or make it normal again
app.put('/api/admin/limited/:item', adminOnly(async (req, res) => {
  const { item } = req.params, { stock, price } = req.body || {};
  if (!Object.hasOwn(ITEMS, item)) return res.status(404).json({ error: 'Unknown item.' });
  const ok = n => Number.isInteger(n) && n >= 1 && n <= 1000000000;
  if (!ok(stock) || !ok(price)) return res.status(400).json({ error: 'Enter whole numbers for copies and price.' });
  await pool.query('INSERT INTO limited_items (item,stock,price) VALUES ($1,$2,$3) ON CONFLICT (item) DO UPDATE SET stock=$2, price=$3', [item, stock, price]);
  res.json({});
}));
app.delete('/api/admin/limited/:item', adminOnly(async (req, res) => {
  await pool.query('DELETE FROM limited_items WHERE item=$1', [req.params.item]);
  res.json({});
}));

// Take an item off sale (nobody new can get it), or put it back
app.put('/api/admin/offsale/:item', adminOnly(async (req, res) => {
  if (!Object.hasOwn(ITEMS, req.params.item)) return res.status(404).json({ error: 'Unknown item.' });
  await pool.query('INSERT INTO offsale_items (item) VALUES ($1) ON CONFLICT DO NOTHING', [req.params.item]);
  res.json({});
}));
app.delete('/api/admin/offsale/:item', adminOnly(async (req, res) => {
  await pool.query('DELETE FROM offsale_items WHERE item=$1', [req.params.item]);
  res.json({});
}));

// See what a player owns, and take items away
app.get('/api/admin/users/:name/items', adminOnly(async (req, res) => {
  const u = await findUser(req.params.name);
  if (!u) return res.status(404).json({ error: 'No player has that username.' });
  res.json({ items: (await owned(u.id)).filter(r => Object.hasOwn(ITEMS, r.item)).map(r => ({ id: r.item, name: ITEMS[r.item].name, slot: ITEMS[r.item].slot, serial: r.serial })) });
}));
app.delete('/api/admin/users/:name/items/:item', adminOnly(async (req, res) => {
  const u = await findUser(req.params.name), { item } = req.params;
  if (!u || !Object.hasOwn(ITEMS, item)) return res.status(404).json({ error: 'Unknown player or item.' });
  const r = await pool.query('DELETE FROM owned_items WHERE user_id=$1 AND item=$2', [u.id, item]);
  if (!r.rowCount) return res.status(404).json({ error: "They don't own that." });
  const { slot } = ITEMS[item];
  if (slot === 'hat') await pool.query('UPDATE users SET hat=NULL WHERE id=$1 AND hat=$2', [u.id, item]);
  else await pool.query('UPDATE users SET wear=wear - $2::text WHERE id=$1 AND wear->>$2=$3', [u.id, slot, item]);
  res.json({});
}));

app.post('/api/admin/users/:name/verify', adminOnly(async (req, res) => {
  const r = await pool.query('UPDATE users SET verified=$2 WHERE lower(username)=lower($1)', [req.params.name, (req.body || {}).verified === true]);
  if (!r.rowCount) return res.status(404).json({ error: 'No player has that username.' });
  res.json({});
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

// Gives the official account the built-in games as projects, once. They stay with that
// account even if it is renamed.
async function syncOfficial() {
  const owner = process.env.OFFICIAL_USERNAME || 'Core';
  for (const [id, game] of Object.entries(OFFICIAL)) {
    await pool.query(
      `INSERT INTO projects (user_id,name,template,parts,official) SELECT id,$2,'baseplate',$3,$1 FROM users WHERE lower(username)=lower($4)
       ON CONFLICT (official) DO NOTHING`, [id, game.name, JSON.stringify(game.parts()), owner]);
  }
  // add the game scripts once, keeping whatever has been edited
  const { rows } = await pool.query('SELECT id,official,parts FROM projects WHERE official IS NOT NULL AND NOT scripted');
  for (const r of rows) {
    const has = (r.parts || []).some(p => p.scripts || /script$/.test(p.shape));
    const parts = has ? r.parts : OFFICIAL.addScripts(r.parts || [], r.official);
    await pool.query('UPDATE projects SET parts=$2, scripted=true WHERE id=$1', [r.id, JSON.stringify(parts)]);
  }
}

const port = process.env.PORT || 3000;
pool.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'))
  .then(syncAdmins)
  .then(syncOfficial)
  .then(() => { mp = multiplayer(app.listen(port, () => console.log('Core running on port ' + port)), currentUser, async game => !!(publishedId(game) && await published(publishedId(game))), team.upgrade); })
  .catch(e => { console.error(e.message); process.exit(1); });
