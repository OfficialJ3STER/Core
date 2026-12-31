// Team Create: the owner of a project invites friends, and everyone builds in it at the same time.
// Each thing in a project has its own key. CoreX sends only what it changed, so people
// working on different things never overwrite each other.
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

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

  // A live line to everyone who has a project open, so changes and movement show up at once
  const wss = new WebSocketServer({ noServer: true, maxPayload: 32768 });
  const lines = new Map(); // project id -> open sockets
  let joined = 0;
  const send = (ws, data) => { if (ws.readyState === 1) ws.send(JSON.stringify(data)); };
  const others = (id, ws) => [...(lines.get(id) || [])].filter(x => x !== ws);
  const triple = v => Array.isArray(v) && v.length === 3 && v.every(n => Number.isFinite(n) && Math.abs(n) <= 3000);
  const see = ws => ({ t: 'peer', id: ws.number, name: ws.name, color: ws.color, cam: ws.cam, sel: ws.sel });

  async function upgrade(req, socket, head, url, user) {
    const id = Number(url.searchParams.get('project')), client = url.searchParams.get('client');
    if (!Number.isInteger(id) || id <= 0 || id >= 2147483647 || !KEY.test(client) || !await access(id, user.id)) return socket.destroy();
    wss.handleUpgrade(req, socket, head, ws => {
      if (!lines.has(id)) lines.set(id, new Set());
      const room = lines.get(id);
      if (room.size >= 24) return ws.close(4002, 'full');
      // a random colour that nobody else here has
      let color;
      for (let tries = 0; tries < 20; tries++) {
        color = Math.floor(Math.random() * 360);
        if ([...room].every(x => Math.min(Math.abs(x.color - color), 360 - Math.abs(x.color - color)) > 35)) break;
      }
      Object.assign(ws, { number: ++joined, client, userId: user.id, name: user.username, color, cam: null, sel: [], heard: 0, alive: true });
      room.forEach(x => { send(ws, see(x)); send(x, see(ws)); });
      room.add(ws);
      ws.on('pong', () => { ws.alive = true; });
      ws.on('error', () => {});
      ws.on('message', raw => {
        let d;
        try { d = JSON.parse(raw); } catch (e) { return; }
        if (!d || typeof d !== 'object') return;
        const now = Date.now();
        if (now - ws.heard > 1000) { ws.heard = now; ws.count = 0; }
        if (++ws.count > 60) return;
        if (d.t === 'look') {
          ws.cam = Array.isArray(d.cam) && d.cam.length === 5 && d.cam.every(n => Number.isFinite(n) && Math.abs(n) < 100000) ? d.cam : null;
          ws.sel = Array.isArray(d.sel) ? d.sel.filter(k => KEY.test(k)).slice(0, 100) : [];
          others(id, ws).forEach(x => send(x, see(ws)));
        } else if (d.t === 'move' && Array.isArray(d.list) && d.list.length <= 100 &&
            d.list.every(p => p && KEY.test(p.key) && triple(p.pos) && triple(p.size) && triple(p.rot))) {
          // parts being dragged right now; the finished move is saved through sync
          const list = d.list.map(p => ({ key: p.key, pos: p.pos, size: p.size, rot: p.rot }));
          others(id, ws).forEach(x => send(x, { t: 'move', list }));
        }
      });
      ws.on('close', () => {
        room.delete(ws);
        room.forEach(x => send(x, { t: 'gone', id: ws.number }));
        if (!room.size && lines.get(id) === room) lines.delete(id);
      });
    });
  }
  setInterval(() => wss.clients.forEach(ws => {
    if (!ws.alive) return ws.terminate();
    ws.alive = false; ws.ping();
  }), 15000).unref();

  const forget = id => rooms.delete(id);
  // the team changed: everyone reconnects, and only people still on it get back in
  const reconnect = () => lines.forEach(room => room.forEach(ws => ws.close(4004, 'team changed')));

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
    reconnect();
    res.json({});
  }));

  // the owner removes someone, or someone leaves
  app.delete('/api/projects/:id/team/:name', signedIn(async (req, res, me) => {
    const id = projectId(req), can = await access(id, me.id);
    const other = await findUser(req.params.name);
    if (!can || !other || !(can.owner || other.id === me.id)) return res.status(404).json({ error: 'Project not found.' });
    await pool.query('DELETE FROM project_team WHERE project_id=$1 AND user_id=$2', [id, other.id]);
    reconnect();
    res.json({});
  }));

  // Send what you changed and what you have selected; get back what everyone else changed
  app.post('/api/projects/:id/sync', signedIn(async (req, res, me) => {
    const id = projectId(req), can = await access(id, me.id);
    if (!can) return res.status(404).json({ error: "You're no longer on this project." });
    const { epoch, rev, client, ops } = req.body || {};
    if (!KEY.test(client) || !Array.isArray(ops) || ops.length > 1100 || !ops.every(o => o && KEY.test(o.key))) return res.status(400).json({ error: 'Bad request.' });
    if (!rooms.has(id)) {
      const list = await load(id);
      if (!list) return res.status(409).json({ error: 'Save the project first.' });
      if (!rooms.has(id)) rooms.set(id, { epoch: newKey(), rev: 0, doc: new Map(list.map(p => [p.key, p])), log: [] });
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
    // hand the change straight to everyone else, so they don't have to ask for it
    if (ops.length && !answer.rejected) {
      const changes = ops.map(o => ({ key: o.key, item: room.doc.get(o.key) || null }));
      others(id).forEach(x => { if (x.client !== client) send(x, { t: 'changes', epoch: room.epoch, rev: answer.rev, changes }); });
    }
    res.json(answer);
  }));

  return { access, load, forget, upgrade, reconnect };
};
