// Team Create: the owner of a project invites friends, and everyone builds in it at the same time.
// Each thing in a project has its own key. CoreX sends only what it changed, so people
// working on different things never overwrite each other.
const crypto = require('crypto');

const KEY = /^[a-z0-9]{1,16}$/;
const TEAM_MAX = 8;
const newKey = () => 'k' + crypto.randomBytes(6).toString('hex');

module.exports = ({ app, pool, signedIn, cleanParts, projectId, findUser }) => {
  // open team projects, kept in memory so checking for changes doesn't reload the whole game
  const rooms = new Map();
  const queues = new Map();
  // one change at a time for each project
  const inTurn = (id, job) => {
    const next = (queues.get(id) || Promise.resolve()).then(job, job);
    const settled = next.catch(() => {}).then(() => { if (queues.get(id) === settled) queues.delete(id); });
    queues.set(id, settled);
    return next;
  };

  // the project, if this player owns it or is on its team
  const access = async (id, userId) => (await pool.query(
    `SELECT p.user_id=$2 AS owner, EXISTS(SELECT 1 FROM project_team t WHERE t.project_id=p.id) AS team FROM projects p
     WHERE p.id=$1 AND (p.user_id=$2 OR EXISTS(SELECT 1 FROM project_team t WHERE t.project_id=p.id AND t.user_id=$2))`, [id, userId])).rows[0];

  // give older projects their keys, once
  function withKeys(parts) {
    const used = new Set();
    let added = false;
    const list = parts.map(p => {
      const fixed = p.shape === 'lighting' || p.shape === 'camera' ? p.shape : null;
      let key = fixed || p.key;
      if (!key || used.has(key)) key = newKey();
      used.add(key);
      if (key !== p.key) added = true;
      return { ...p, key };
    });
    return { list, added };
  }
  const load = id => inTurn(id, async () => {
    const row = (await pool.query('SELECT parts FROM projects WHERE id=$1', [id])).rows[0];
    if (!row || !row.parts) return null;
    const { list, added } = withKeys(row.parts);
    if (added) await pool.query('UPDATE projects SET parts=$2 WHERE id=$1', [id, JSON.stringify(list)]);
    return list;
  });

  const forget = id => rooms.delete(id);

  const team = async id => (await pool.query(
    'SELECT u.username FROM project_team t JOIN users u ON u.id=t.user_id WHERE t.project_id=$1 ORDER BY lower(u.username)', [id])).rows.map(r => r.username);

  app.get('/api/projects/:id/team', signedIn(async (req, res, me) => {
    const id = projectId(req), can = await access(id, me.id);
    if (!can) return res.status(404).json({ error: 'Project not found.' });
    const owner = (await pool.query('SELECT u.username FROM projects p JOIN users u ON u.id=p.user_id WHERE p.id=$1', [id])).rows[0].username;
    const members = await team(id);
    const friends = !can.owner ? [] : (await pool.query(
      `SELECT u.username FROM friendships f JOIN users u ON u.id = CASE WHEN f.requester_id=$1 THEN f.addressee_id ELSE f.requester_id END
       WHERE f.accepted AND $1 IN (f.requester_id,f.addressee_id) AND NOT u.banned ORDER BY lower(u.username)`, [me.id])).rows.map(r => r.username);
    res.json({ owner, mine: can.owner, members, friends: friends.filter(f => !members.includes(f)) });
  }));

  app.post('/api/projects/:id/team/:name', signedIn(async (req, res, me) => {
    const id = projectId(req), can = await access(id, me.id);
    if (!can || !can.owner) return res.status(404).json({ error: 'Only the owner can invite people.' });
    const other = await findUser(req.params.name);
    const friends = other && (await pool.query(
      'SELECT 1 FROM friendships WHERE accepted AND ((requester_id=$1 AND addressee_id=$2) OR (requester_id=$2 AND addressee_id=$1))', [me.id, other.id])).rowCount;
    if (!friends) return res.status(403).json({ error: 'You can only invite your friends.' });
    if ((await team(id)).length >= TEAM_MAX) return res.status(409).json({ error: `A team can have up to ${TEAM_MAX} friends.` });
    if (!await load(id)) return res.status(409).json({ error: 'Save the project first.' });
    await pool.query('INSERT INTO project_team (project_id,user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [id, other.id]);
    forget(id);
    res.json({});
  }));

  // the owner removes someone, or someone leaves
  app.delete('/api/projects/:id/team/:name', signedIn(async (req, res, me) => {
    const id = projectId(req), can = await access(id, me.id);
    const other = await findUser(req.params.name);
    if (!can || !other || !(can.owner || other.id === me.id)) return res.status(404).json({ error: 'Project not found.' });
    await pool.query('DELETE FROM project_team WHERE project_id=$1 AND user_id=$2', [id, other.id]);
    const room = rooms.get(id);
    if (room) room.here.delete(other.id);
    res.json({});
  }));

  // Send what you changed and what you have selected; get back what everyone else changed
  app.post('/api/projects/:id/sync', signedIn(async (req, res, me) => {
    const id = projectId(req), can = await access(id, me.id);
    if (!can) return res.status(404).json({ error: "You're no longer on this project." });
    const { epoch, rev, client, ops, sel, cam } = req.body || {};
    if (!KEY.test(client) || !Array.isArray(ops) || ops.length > 1100 || !ops.every(o => o && KEY.test(o.key))) return res.status(400).json({ error: 'Bad request.' });
    if (!rooms.has(id)) {
      const list = await load(id);
      if (!list) return res.status(409).json({ error: 'Save the project first.' });
      if (!rooms.has(id)) rooms.set(id, { epoch: newKey(), rev: 0, doc: new Map(list.map(p => [p.key, p])), log: [], here: new Map() });
    }
    const room = rooms.get(id);
    const answer = await inTurn(id, async () => {
      let rejected = false;
      if (ops.length) {
        const doc = new Map(room.doc);
        ops.forEach(o => { if (o.item && typeof o.item === 'object') doc.set(o.key, { ...o.item, key: o.key }); else doc.delete(o.key); });
        const parts = cleanParts([...doc.values()]);
        if (parts) {
          await pool.query('UPDATE projects SET parts=$2, updated_at=now() WHERE id=$1', [id, JSON.stringify(parts)]);
          room.doc = new Map(parts.map(p => [p.key, p]));
          room.log.push({ rev: ++room.rev, client, keys: ops.map(o => o.key) });
          if (room.log.length > 500) room.log.shift();
        } else rejected = true;
      }
      const out = { epoch: room.epoch, rev: room.rev };
      const from = room.log.length ? room.log[0].rev - 1 : room.rev;
      if (rejected || epoch !== room.epoch || !Number.isInteger(rev) || rev < from) out.full = [...room.doc.values()];
      else {
        const keys = new Set(room.log.filter(l => l.rev > rev && l.client !== client).flatMap(l => l.keys));
        out.changes = [...keys].map(key => ({ key, item: room.doc.get(key) || null }));
      }
      if (rejected) out.rejected = true;
      return out;
    });
    const now = Date.now();
    room.here.set(me.id, { name: me.username, at: now, sel: Array.isArray(sel) ? sel.filter(k => KEY.test(k)).slice(0, 100) : [],
      // where their camera is and which way it looks, so teammates can see them
      cam: Array.isArray(cam) && cam.length === 5 && cam.every(n => Number.isFinite(n) && Math.abs(n) < 100000) ? cam : null });
    room.here.forEach((p, user) => { if (now - p.at > 8000) room.here.delete(user); });
    answer.here = [...room.here].filter(([user]) => user !== me.id).map(([, p]) => ({ name: p.name, sel: p.sel, cam: p.cam }));
    res.json(answer);
  }));

  return { access, load, forget };
};
