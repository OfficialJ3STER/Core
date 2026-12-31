// Team Create: keeps this copy of the project in step with everyone else's.
const Team = (() => {
  const client = Math.random().toString(36).slice(2, 12);
  let id = 0, synced = null, epoch = '', rev = 0, timer = 0, running = null, failed = false;
  let line = null, retry = 0, looker = 0, looked = '', soon = 0, flight = null, moved = 0;
  const peers = new Map(); // who else is here
  const byKey = list => new Map(list.map(d => [d.key, JSON.stringify(d)]));

  function start(project) {
    stop(); id = project; epoch = ''; rev = -1;
    synced = byKey(Editor.parts());
    $('save').textContent = 'Sync';
    now(); connect();
    // tell the others where I am, but only when I've moved
    looker = setInterval(() => {
      const text = JSON.stringify({ t: 'look', cam: Editor.camera(), sel: Editor.selectedKeys() });
      if (text !== looked && say(text)) looked = text;
    }, 50);
  }
  function say(text) {
    if (!line || line.readyState !== 1) return false;
    line.send(text); return true;
  }
  function showPeers() {
    const list = [...peers.values()];
    Editor.others(list);
    $('here').textContent = list.length ? 'Also here: ' + list.map(p => p.name).join(', ') : '';
  }
  function connect() {
    const ws = line = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/team?project=${id}&client=${client}`);
    ws.onopen = () => { looked = ''; now(); };
    ws.onmessage = e => {
      if (ws !== line) return;
      const d = JSON.parse(e.data);
      if (d.t === 'changes') {
        // the next change in order can go straight in; otherwise ask for what I'm missing
        if (!running && !Editor.busy() && d.epoch === epoch && d.rev === rev + 1) {
          const now = byKey(Editor.parts());
          // something I've changed and not sent yet wins
          take(d.changes.filter(c => now.get(c.key) === synced.get(c.key)));
          rev = d.rev;
        } else poke(0);
      }
      else if (d.t === 'peer') { peers.set(d.id, d); showPeers(); }
      else if (d.t === 'gone') { peers.delete(d.id); showPeers(); }
      else if (d.t === 'move') {
        // what they're dragging, as it moves. It isn't my change, so it mustn't be sent back
        Editor.preview(d.list).forEach((value, key) => { synced.set(key, value); if (flight) flight.set(key, value); });
      }
    };
    ws.onclose = () => {
      if (ws !== line) return;
      line = null; peers.clear(); showPeers();
      poke(0); // finds out if I've been removed
      retry = setTimeout(() => { if (id && !line) connect(); }, 700);
    };
  }
  // sync right away (or in a moment) instead of waiting for the next check
  function poke(wait = 10) {
    if (!id || soon) return;
    soon = setTimeout(() => { soon = 0; now(); }, wait);
  }
  // while I drag something, show the others where it is
  function live(list) {
    if (Date.now() - moved < 45) return;
    if (say(JSON.stringify({ t: 'move', list }))) moved = Date.now();
  }
  function stop() {
    clearTimeout(timer); clearTimeout(retry); clearTimeout(soon); clearInterval(looker); soon = 0; id = 0; running = null; flight = null;
    if (line) { const ws = line; line = null; ws.close(); }
    peers.clear();
    Editor.others([]); $('here').textContent = ''; $('save').textContent = 'Save';
  }
  // send what changed here, take what changed elsewhere
  function now() {
    if (!id) return Promise.resolve(false);
    if (running) return running.then(now);
    clearTimeout(timer);
    const job = running = step(id).finally(() => {
      if (running !== job) return;
      running = null;
      // the live line says when to look; this is the fallback
      if (id) timer = setTimeout(now, 1500);
    });
    return job;
  }
  async function step(project) {
    // mid-drag, several parts are measured from the drag handle, so wait to send them
    if (Editor.busy()) return false;
    const list = Editor.parts(), mine = byKey(list);
    flight = mine;
    const ops = [];
    list.forEach(d => { if (synced.get(d.key) !== mine.get(d.key)) ops.push({ key: d.key, item: d }); });
    synced.forEach((_, key) => { if (!mine.has(key)) ops.push({ key, item: null }); });
    let got;
    try {
      const r = await fetch(`/api/projects/${project}/sync`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ epoch, rev, client, ops }) });
      got = await r.json().catch(() => ({}));
      if (project !== id) return false;
      if (r.status === 404 || r.status === 401) {
        stop(); Editor.close(); tab = 'mine';
        await showHome(); $('homeErr').textContent = got.error || 'Log in again.';
        return false;
      }
      if (!r.ok) throw new Error(got.error || 'Something went wrong.');
    } catch (e) { if (project === id) { failed = true; $('state').textContent = 'Not shared yet. Trying again…'; } return false; }
    // wait until a drag is over before moving things around
    if (Editor.busy()) { synced = mine; return true; }
    const latest = byKey(Editor.parts());
    let changes = got.changes || [];
    if (got.full) {
      const there = new Set(got.full.map(d => d.key));
      changes = [...got.full.map(d => ({ key: d.key, item: d })), ...[...mine.keys()].filter(k => !there.has(k)).map(key => ({ key, item: null }))];
      changes = changes.filter(c => JSON.stringify(c.item) !== mine.get(c.key));
    }
    // something I changed while this was on its way wins, and goes out next time
    if (!got.rejected) changes = changes.filter(c => latest.get(c.key) === mine.get(c.key));
    synced = mine;
    epoch = got.epoch; rev = got.rev;
    take(changes);
    settle();
    failed = false;
    if (got.rejected) print('warn', 'That would go over the part, light, script or picture limit, so it was undone.');
    return true;
  }
  // put a teammate's changes in, and remember they aren't mine
  function take(changes) {
    Editor.apply(changes);
    const after = byKey(Editor.parts());
    changes.forEach(c => { if (after.has(c.key)) synced.set(c.key, after.get(c.key)); else synced.delete(c.key); });
    settle();
  }
  // anything not sent yet still counts as unsaved. Only say so when it changes,
  // so messages like "Published!" stay up
  function settle() {
    const now = byKey(Editor.parts());
    const same = synced.size === now.size && [...now].every(([key, value]) => synced.get(key) === value);
    if (failed || same === Editor.dirty()) Editor.markSaved(same ? Editor.parts() : []);
  }

  // the Team Create window
  async function show() {
    $('teamErr').textContent = '';
    try {
      const t = await api(`/api/projects/${current}/team`);
      const me = $('who').textContent;
      $('teamNote').textContent = t.mine ? 'Invite friends to build this game with you. Only you can publish it or change its page.' : `${t.owner} invited you. Only ${t.owner} can publish this game.`;
      $('teamList').replaceChildren(...[t.owner, ...t.members].map((name, i) => {
        const line = el('li'); line.style.cssText = 'display:flex;justify-content:space-between;padding:4px 0';
        line.append(el('span', '', i ? name : name + ' (owner)'));
        if (i && (t.mine || name === me)) {
          const out = el('button', '', name === me ? 'Leave' : 'Remove');
          out.onclick = async () => {
            try {
              if (name === me && !await now()) return;
              await api(`/api/projects/${current}/team/${encodeURIComponent(name)}`, 'DELETE');
              if (name === me) { stop(); $('teamDlg').close(); tab = 'mine'; showHome(); } else show();
            } catch (e) { $('teamErr').textContent = e.message; }
          };
          line.append(out);
        }
        return line;
      }));
      $('teamAdd').hidden = !t.mine;
      $('teamFriend').replaceChildren(...t.friends.map(f => new Option(f, f)));
      if (!t.friends.length) $('teamFriend').append(new Option(t.members.length ? 'No more friends to invite' : 'Add friends on Core first', ''));
      $('teamInvite').disabled = !t.friends.length;
      if (!$('teamDlg').open) $('teamDlg').showModal();
    } catch (e) { $('state').textContent = e.message; }
  }
  document.getElementById('teamOpen').onclick = () => { closeCode(); show(); };
  document.getElementById('teamInvite').onclick = async () => {
    const name = $('teamFriend').value, project = current;
    if (!name) return;
    $('teamInvite').disabled = true; $('teamErr').textContent = '';
    try {
      // everything has to be saved before someone else can join in
      if (!id && !await save()) throw new Error($('state').textContent);
      await api(`/api/projects/${project}/team/${encodeURIComponent(name)}`, 'POST');
      if (!id) start(project);
      await show();
    } catch (e) { $('teamErr').textContent = e.message; $('teamInvite').disabled = false; }
  };

  return { start, stop, now, poke, live, on: () => !!id };
})();
