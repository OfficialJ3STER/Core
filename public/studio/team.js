// Team Create: keeps this copy of the project in step with everyone else's.
const Team = (() => {
  const client = Math.random().toString(36).slice(2, 12);
  let id = 0, synced = null, epoch = '', rev = 0, timer = 0, running = null, failed = false, company = false;
  const byKey = list => new Map(list.map(d => [d.key, JSON.stringify(d)]));

  function start(project) {
    stop(); id = project; epoch = ''; rev = -1;
    synced = byKey(Editor.parts());
    $('save').textContent = 'Sync';
    now();
  }
  function stop() {
    clearTimeout(timer); id = 0; running = null; company = false;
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
      // check more often with company, so they move smoothly
      if (id) timer = setTimeout(now, company ? 250 : 1200);
    });
    return job;
  }
  async function step(project) {
    // mid-drag, several parts are measured from the drag handle, so wait to send them
    if (Editor.busy()) return false;
    const list = Editor.parts(), mine = byKey(list);
    const ops = [];
    list.forEach(d => { if (synced.get(d.key) !== mine.get(d.key)) ops.push({ key: d.key, item: d }); });
    synced.forEach((_, key) => { if (!mine.has(key)) ops.push({ key, item: null }); });
    let got;
    try {
      const r = await fetch(`/api/projects/${project}/sync`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ epoch, rev, client, ops, sel: Editor.selectedKeys(), cam: Editor.camera() }) });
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
    Editor.apply(changes);
    const after = byKey(Editor.parts());
    changes.forEach(c => { if (after.has(c.key)) synced.set(c.key, after.get(c.key)); else synced.delete(c.key); });
    epoch = got.epoch; rev = got.rev;
    Editor.others(got.here);
    company = got.here.length > 0;
    $('here').textContent = got.here.length ? 'Also here: ' + got.here.map(p => p.name).join(', ') : '';
    // anything not sent yet still counts as unsaved
    const same = synced.size === after.size && [...after].every(([key, value]) => synced.get(key) === value);
    // only when it changes, so messages like "Published!" stay up
    if (failed || same === Editor.dirty()) Editor.markSaved(same ? Editor.parts() : []);
    failed = false;
    if (got.rejected) print('warn', 'That would go over the part, light, script or picture limit, so it was undone.');
    return true;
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

  return { start, stop, now, on: () => !!id };
})();
