// Multiplayer: shows everyone in a game to each other. Players do not collide.
const { WebSocketServer } = require('ws');
const clean = require('./chat');

const GAMES = ['sky-obby', 'sword-arena'];
const MAX_PLAYERS = 20;

module.exports = (server, currentUser, isPublished, teamUpgrade) => {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16384 });
  const rooms = new Map(GAMES.map(g => [g, new Map()]));
  const send = (ws, data) => { if (ws.readyState === 1) ws.send(JSON.stringify(data)); };
  const tell = (room, data, except) => room.forEach(p => { if (p.ws !== except) send(p.ws, data); });
  const info = p => ({ id: p.id, name: p.name, look: p.look, verified: p.verified, voice: p.voice });

  server.on('upgrade', async (req, socket, head) => {
    socket.on('error', () => {});
    try {
      const url = new URL(req.url, 'http://x');
      // Only our own pages may connect, otherwise another site could use a player's cookie
      const same = req.headers.origin && new URL(req.headers.origin).host === req.headers.host;
      const game = url.searchParams.get('game');
      // CoreX's live line for Team Create
      if (url.pathname === '/team' && same) {
        const user = await currentUser(req);
        return user ? teamUpgrade(req, socket, head, url, user) : socket.destroy();
      }
      // app=1 is sent by the Windows app
      if (url.pathname !== '/ws' || !same || !(GAMES.includes(game) || await isPublished(game)) || url.searchParams.get('app') !== '1') return socket.destroy();
      const user = await currentUser(req);
      if (!user) return socket.destroy();
      wss.handleUpgrade(req, socket, head, ws => join(ws, game, user));
    } catch (e) { console.error(e.message); socket.destroy(); }
  });

  function join(ws, game, user) {
    if (!rooms.has(game)) rooms.set(game, new Map());
    const room = rooms.get(game);
    kick(user.id); // one place at a time per account
    if (room.size >= MAX_PLAYERS) return ws.close(4002, 'full');
    const me = { ws, id: user.id, name: user.username, hp: 100, kills: 0, safeUntil: Date.now() + 2000, swungAt: 0, look: { ...user.look, ...user.wear, hat: user.hat }, verified: !!user.verified, state: null, voice: false, said: [], signals: 0, signalsFrom: 0 };
    send(ws, { t: 'welcome', you: me.id, now: Date.now(), players: [...room.values()].map(info) });
    room.set(me.id, me);
    tell(room, { t: 'join', player: info(me) }, ws);
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => {});
    ws.on('message', raw => {
      // [x, y, z, facing, moving, in the air, stage, held tool], or chat and voice messages
      let s;
      try { s = JSON.parse(raw); } catch (e) { return; }
      if (s && typeof s === 'object' && !Array.isArray(s)) return social(room, me, s);
      if (s === 'swing') { if (game === 'sword-arena') swing(room, me); return; }
      if (Array.isArray(s) && s.length === 8 && s.every(n => Number.isFinite(n) && Math.abs(n) < 3000)) {
        // falling off or resetting in the arena
        if (game === 'sword-arena' && s[5] === 2 && me.state && me.state[5] !== 2 && me.hp > 0) knockOut(room, me, null);
        me.state = s;
      }
    });
    ws.on('close', () => {
      if (room.get(me.id) !== me) return;
      room.delete(me.id);
      tell(room, { t: 'leave', id: me.id });
      if (!room.size && !GAMES.includes(game)) rooms.delete(game);
    });
  }

  function social(room, me, d) {
    const now = Date.now();
    if (d.t === 'chat') {
      me.said = me.said.filter(at => now - at < 10000);
      if (me.said.length >= 6) return send(me.ws, { t: 'slow' });
      const text = clean(d.text);
      if (!text) return;
      me.said.push(now);
      tell(room, { t: 'chat', id: me.id, name: me.name, text });
    } else if (d.t === 'voice') {
      me.voice = d.on === true;
      tell(room, { t: 'voice', id: me.id, on: me.voice }, me.ws);
      // whoever just joined voice calls the people already in it
      if (me.voice) send(me.ws, { t: 'peers', ids: [...room.values()].filter(p => p !== me && p.voice).map(p => p.id) });
    } else if (d.t === 'talk') {
      if (me.voice) tell(room, { t: 'talk', id: me.id, on: d.on === true }, me.ws);
    } else if (d.t === 'rtc') {
      // set-up messages go only between two players who are both in voice chat
      if (now - me.signalsFrom > 10000) { me.signalsFrom = now; me.signals = 0; }
      const other = room.get(d.to);
      if (me.voice && other && other.voice && ++me.signals <= 1000) send(other.ws, { t: 'rtc', from: me.id, data: d.data });
    }
  }

  // The server decides who gets hit, so health can't be edited in the browser
  function swing(room, me) {
    const now = Date.now();
    if (me.hp <= 0 || !me.state || me.state[7] !== 1 || now - me.swungAt < 450) return;
    me.swungAt = now; me.safeUntil = 0;
    tell(room, { t: 'swing', id: me.id }, me.ws);
    const [x, y, z, facing] = me.state;
    room.forEach(other => {
      if (other === me || other.hp <= 0 || !other.state || now < other.safeUntil) return;
      const dx = other.state[0] - x, dz = other.state[2] - z, far = Math.hypot(dx, dz);
      if (far > 3.4 || Math.abs(other.state[1] - y) > 2) return;
      if (far > 1.2 && (dx * Math.sin(facing) + dz * Math.cos(facing)) / far < .3) return; // behind you
      if (other.hp <= 25) return knockOut(room, other, me);
      other.hp -= 25;
      tell(room, { t: 'hp', id: other.id, hp: other.hp });
    });
  }
  function knockOut(room, who, by) {
    who.hp = 0;
    if (by) by.kills++;
    tell(room, { t: 'hp', id: who.id, hp: 0 });
    tell(room, { t: 'ko', id: who.id, by: by && by.id, kills: by && by.kills });
    setTimeout(() => {
      if (room.get(who.id) !== who) return;
      who.hp = 100; who.safeUntil = Date.now() + 2000;
      tell(room, { t: 'hp', id: who.id, hp: 100 });
    }, 3000);
  }

  function kick(userId) {
    rooms.forEach(room => {
      const p = room.get(userId);
      if (!p) return;
      room.delete(userId);
      tell(room, { t: 'leave', id: userId });
      p.ws.close(4001, 'signed out');
    });
  }

  setInterval(() => rooms.forEach(room => {
    if (room.size < 2) return;
    tell(room, { t: 'state', players: [...room.values()].filter(p => p.state).map(p => [p.id, ...p.state]) });
  }), 66).unref();
  setInterval(() => wss.clients.forEach(ws => {
    if (!ws.alive) return ws.terminate();
    ws.alive = false; ws.ping();
  }), 30000).unref();

  const playing = userId => [...rooms.values()].some(room => room.has(userId));

  const gameOf = userId => { const found = [...rooms].find(([, room]) => room.has(userId)); return found ? found[0] : null; };

  // end a game that was unpublished
  const close = game => { const room = rooms.get(game); if (room) room.forEach(p => p.ws.close(4003, 'closed')); };

  return { close, kick, playing, gameOf, online: () => Object.fromEntries([...rooms].map(([g, r]) => [g, r.size])) };
};
