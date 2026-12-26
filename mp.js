// Multiplayer: shows everyone in a game to each other. Players do not collide.
const { WebSocketServer } = require('ws');

const GAMES = ['sky-obby'];
const MAX_PLAYERS = 20;

module.exports = (server, currentUser) => {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 });
  const rooms = new Map(GAMES.map(g => [g, new Map()]));
  const send = (ws, data) => { if (ws.readyState === 1) ws.send(JSON.stringify(data)); };
  const tell = (room, data, except) => room.forEach(p => { if (p.ws !== except) send(p.ws, data); });
  const info = p => ({ id: p.id, name: p.name, look: p.look, verified: p.verified });

  server.on('upgrade', async (req, socket, head) => {
    socket.on('error', () => {});
    try {
      const url = new URL(req.url, 'http://x');
      // Only our own pages may connect, otherwise another site could use a player's cookie
      const same = req.headers.origin && new URL(req.headers.origin).host === req.headers.host;
      const game = url.searchParams.get('game');
      // app=1 is sent by the Windows app
      if (url.pathname !== '/ws' || !same || !rooms.has(game) || url.searchParams.get('app') !== '1') return socket.destroy();
      const user = await currentUser(req);
      if (!user) return socket.destroy();
      wss.handleUpgrade(req, socket, head, ws => join(ws, game, user));
    } catch (e) { console.error(e.message); socket.destroy(); }
  });

  function join(ws, game, user) {
    const room = rooms.get(game);
    kick(user.id); // one place at a time per account
    if (room.size >= MAX_PLAYERS) return ws.close(4002, 'full');
    const me = { ws, id: user.id, name: user.username, look: { ...user.look, ...user.wear, hat: user.hat }, verified: !!user.verified, state: null };
    send(ws, { t: 'welcome', now: Date.now(), players: [...room.values()].map(info) });
    room.set(me.id, me);
    tell(room, { t: 'join', player: info(me) }, ws);
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => {});
    ws.on('message', raw => {
      // [x, y, z, facing, moving, in the air, stage]
      let s;
      try { s = JSON.parse(raw); } catch (e) { return; }
      if (Array.isArray(s) && s.length === 7 && s.every(n => Number.isFinite(n) && Math.abs(n) < 1000)) me.state = s;
    });
    ws.on('close', () => {
      if (room.get(me.id) !== me) return;
      room.delete(me.id);
      tell(room, { t: 'leave', id: me.id });
    });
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

  return { kick, playing, online: () => Object.fromEntries([...rooms].map(([g, r]) => [g, r.size])) };
};
