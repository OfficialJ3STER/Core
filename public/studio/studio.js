// CoreX screens: log in, project page and the editor's side panels.
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const TEMPLATES = { baseplate: ['Baseplate', 'A flat grid to build on'], grass: ['Flat Grass', 'A green field'], empty: ['Empty Sky', 'Just a spawn point'] };
let tab = 'new', picked = 'baseplate';

async function api(url, method, body) {
  const r = await fetch(url, { method: method || 'GET', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && url !== '/api/login' && url !== '/api/quick-login') screen('login');
  if (!r.ok) throw new Error(d.error || 'Something went wrong. Try again.');
  return d;
}
function screen(id) {
  if (id !== 'editor') { Team.stop(); Editor.close(); }
  if (id !== 'home') $('create').close();
  for (const s of ['need', 'login', 'home', 'editor']) $(s).hidden = s !== id;
}

function tile(template, title, small, open) {
  const b = el('button', 'tile ' + template);
  b.append(el('i'), el('b', '', title), el('small', '', small)); b.onclick = open;
  return b;
}
async function showHome() {
  screen('home'); $('homeErr').textContent = '';
  document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tab === tab));
  $('heading').textContent = { new: 'Create a new project', mine: 'My Projects', docs: 'Documentation' }[tab];
  $('docs').hidden = tab !== 'docs'; $('tiles').hidden = tab === 'docs';
  if (tab === 'docs') { if (!$('docs').src) $('docs').src = 'docs.html'; return; }
  if (tab === 'new') {
    $('tiles').replaceChildren(...Object.entries(TEMPLATES).map(([id, [title, about]]) => tile(id, title, about, () => {
      picked = id; $('name').value = `My ${title}`; $('createErr').textContent = ''; $('create').showModal(); $('name').select();
    })));
    return;
  }
  $('tiles').replaceChildren();
  try {
    const { projects } = await api('/api/projects');
    if (tab !== 'mine') return;
    if (!projects.length) $('tiles').replaceChildren(el('p', '', 'No projects yet. Choose New to make one.'));
    else $('tiles').replaceChildren(...projects.map(p => {
      const word = p.shared ? 'Leave' : 'Delete';
      const wrap = el('div', 'project'), del = el('button', 'del', word);
      del.onclick = async () => {
        if (del.textContent === word) { del.textContent = 'Click again to ' + word.toLowerCase(); return; }
        try { await api('/api/projects/' + p.id + (p.shared ? '/team/' + encodeURIComponent($('who').textContent) : ''), 'DELETE'); showHome(); } catch (e) { $('homeErr').textContent = e.message; }
      };
      wrap.append(tile(p.template, p.name, p.shared ? 'Team Create · ' + p.by : new Date(p.updated).toLocaleDateString(), () => openProject(p)), del);
      return wrap;
    }));
  } catch (e) { $('homeErr').textContent = e.message; }
}

let current = 0, saving = false, leaving = false;
let projectName = '', owns = true;
let gamePage = {}, newThumb; // what the game's page on Core shows
function showThumb(src) { $('thumbView').hidden = $('thumbRemove').hidden = !src; if (src) $('thumbView').src = src; }
async function openProject(p) {
  projectName = p.name;
  toolbox();
  let project;
  try { project = await api('/api/projects/' + p.id); }
  catch (e) { tab = 'mine'; await showHome(); $('homeErr').textContent = e.message; return; }
  current = project.id; leaving = false; gamePage = { description: project.description || '', genre: project.genre || 'All genres', thumbnail: project.thumbnail || null }; $('back').textContent = '◂ Projects';
  $('code').hidden = true; editing = null; $('output').replaceChildren();
  screen('editor'); $('title').textContent = project.name;
  try { Editor.open(project); } catch (e) { tab = 'mine'; await showHome(); $('homeErr').textContent = "This computer can't run the 3D editor."; return; }
  owns = project.owner;
  $('publish').hidden = !owns; $('unpublish').hidden = !owns || !project.published;
  if (project.team) Team.start(current);
  panels(); $('canvas').focus();
}
async function save() {
  if (Team.on()) return Team.now();
  if (saving) return;
  saving = true; $('state').textContent = 'Saving…';
  const parts = Editor.parts();
  try { await api('/api/projects/' + current, 'PUT', { parts }); Editor.markSaved(parts); }
  catch (e) { $('state').textContent = e.message; saving = false; return; }
  saving = false; panels();
  return true;
}
async function publish() {
  $('publish').disabled = true;
  try {
    if (!await save()) return;
    await api(`/api/projects/${current}/publish`, 'POST');
    $('unpublish').hidden = false; $('state').textContent = 'Published! It is on Core now.';
  } catch (e) { $('state').textContent = e.message; }
  finally { $('publish').disabled = false; }
}
function test() {
  closeCode(); $('output').replaceChildren();
  // the game page reads this from us, so unsaved changes can be tested too
  window.testLevel = { name: $('title').textContent, parts: Editor.parts(), test: true };
  Editor.testing = true;
  $('testFrame').hidden = false; $('testFrame').src = '../?test=1'; $('testFrame').focus();
}
function endTest() {
  Editor.testing = false; $('testFrame').hidden = true; $('testFrame').src = 'about:blank'; $('canvas').focus();
}
addEventListener('message', e => {
  if (e.origin !== location.origin) return;
  if (e.data === 'test-done') endTest();
  else if (e.data && e.data.output) print(e.data.output, e.data.text);
});
function print(kind, text) {
  const out = $('output'); out.append(el('div', kind, text));
  while (out.children.length > 200) out.firstChild.remove();
  out.scrollTop = out.scrollHeight;
}
$('publish').onclick = publish;
$('docsOpen').onclick = () => { const frame = $('docsDlg').querySelector('iframe'); if (!frame.src) frame.src = 'docs.html'; $('docsDlg').showModal(); };
$('test').onclick = test;
$('unpublish').onclick = async () => {
  try { await api(`/api/projects/${current}/publish`, 'DELETE'); $('unpublish').hidden = true; $('state').textContent = 'Removed from Core.'; }
  catch (e) { $('state').textContent = e.message; }
};

function input(type, value, label, change) {
  const i = el('input'); i.type = type; i.value = value; i.setAttribute('aria-label', label);
  if (type === 'number') i.step = 'any';
  if (type !== 'checkbox') i.dataset.was = i.value;
  i.onchange = () => { if (i.dataset.was !== undefined) i.dataset.was = i.value; change(i.value); };
  return i;
}
const svg = (body, color) => `<svg viewBox="0 0 16 16" width="14" height="14" fill="${color}" aria-hidden="true" style="vertical-align:-2px;margin-right:4px">${body}</svg>`;
const page = color => svg('<path d="M3 1h7l3 3v11H3z"/><path d="M5 7h6M5 10h6" stroke="#17181b" stroke-width="1.4"/>', color);
const ICONS = {
  frame: svg('<path d="M2 3h12v10H2z" opacity=".7"/>', '#8fb8ff'), textlabel: svg('<path d="M3 3h10v3H9v7H7V6H3z"/>', '#e6e7ea'), textbutton: svg('<rect x="1" y="5" width="14" height="7" rx="3"/>', '#4da3ff'),
  terrain: svg('<path d="M0 14l5-9 3 5 2-3 6 7z"/>', '#6cc24a'),
  folder: svg('<path d="M1 3h5l2 2h7v9H1z"/>', '#e0b45c'),
  workspace: svg('<circle cx="8" cy="8" r="7"/><path d="M1 8h14M8 1c-5 4-5 10 0 14M8 1c5 4 5 10 0 14" fill="none" stroke="#17181b" stroke-width="1.2"/>', '#5cc8ff'),
  replicated: svg('<path d="M5 1h10v10h-3V4H5z" opacity=".55"/><rect x="1" y="5" width="10" height="10" rx="1.5"/><path d="M3.5 10h5M6 7.5v5" stroke="#17181b" stroke-width="1.4"/>', '#ff9d6b'),
  server: svg('<rect x="1" y="2" width="14" height="5" rx="1.2"/><rect x="1" y="9" width="14" height="5" rx="1.2"/><path d="M3.5 4.500h2M3.5 11.500h2" stroke="#17181b" stroke-width="1.6"/>', '#8fd27a'),
  startergui: svg('<rect x="1" y="2" width="14" height="12" rx="1.5"/><path d="M1 5.500h14" stroke="#17181b" stroke-width="1.2"/><path d="M4 8h8v3H4z" fill="#17181b"/>', '#c59cff'),
  starterpack: svg('<path d="M5 4V3c0-2.500 6-2.500 6 0v1h-1.500V3c0-.8-3-.8-3 0v1z"/><rect x="3" y="4" width="10" height="11" rx="3"/><path d="M5 9h6v3H5z" fill="#17181b"/>', '#ff7f9f'),
  camera: svg('<rect x="1" y="4" width="10" height="8" rx="1.5"/><path d="M11 8l4-3v6z"/>', '#9fb4ff'),
  tool: svg('<path d="M11 1h4v4l-7 7-4-4z"/><path d="M3 9l4 4-2 2-4-4z" opacity=".6"/>', '#ffb020'),
  root: svg('<path d="M1 3h5l2 2h7v9H1z"/>', '#e0b45c'),
  block: svg('<path d="M8 1l6 3-6 3-6-3z"/><path d="M2 5l5.5 3v7L2 12zM14 5L8.500 8v7l5.500-3z" opacity=".65"/>', '#8fb8ff'),
  ball: svg('<circle cx="8" cy="8" r="7"/><circle cx="5.5" cy="5.5" r="2" fill="#fff" opacity=".6"/>', '#ff8a8a'),
  cylinder: svg('<path d="M3 4v8c0 4 10 4 10 0V4z" opacity=".7"/><ellipse cx="8" cy="4" rx="5" ry="2.5"/>', '#7fd6a0'),
  wedge: svg('<path d="M2 14h12V3z"/>', '#c9a2ff'),
  spawn: svg('<path d="M8 1l6 3.500v7L8 15l-6-3.500v-7z"/><circle cx="8" cy="8" r="2.500" fill="#17181b"/>', '#d7d9de'),
  pointlight: svg('<circle cx="8" cy="6" r="5"/><path d="M5.500 12h5v3h-5z"/>', '#ffd75e'),
  spotlight: svg('<path d="M6 1h4v4H6z"/><path d="M6 5h4l4 10H2z" opacity=".6"/>', '#ffd75e'),
  script: page('#e6e7ea'), localscript: page('#6fb6ff'), modulescript: page('#c59cff'),
  lighting: svg('<circle cx="8" cy="8" r="3.500"/><path d="M8 0v3M8 13v3M0 8h3M13 8h3M2.500 2.500l2 2M11.500 11.500l2 2M13.500 2.500l-2 2M4.500 11.500l-2 2" stroke="#ffc14d" stroke-width="1.5"/>', '#ffc14d')
};
// an icon followed by a name, which is added as text so a part's name is never read as HTML
const iconed = (node, kind, text) => { node.innerHTML = ICONS[kind]; node.append(text); return node; };
const cell = node => { const s = el('span'); s.append(node); return s; };
function choose(value, options, label, change) {
  const s = el('select'); s.setAttribute('aria-label', label);
  s.append(...options.map(o => { const e = el('option', '', o[0].toUpperCase() + o.slice(1)); e.value = o; return e; }));
  s.value = value; s.onchange = () => change(s.value);
  return s;
}
async function shrink(file, width, height, most) {
  if (!file || !file.type.startsWith('image/')) return null;
  let img;
  try { img = await createImageBitmap(file); } catch (e) { return null; }
  for (let scale = 1; scale > .2; scale *= .75) {
    const c = document.createElement('canvas'), fit = Math.min(1, width / img.width, height / img.height) * scale;
    c.width = Math.max(1, Math.round(img.width * fit)); c.height = Math.max(1, Math.round(img.height * fit));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const data = c.toDataURL('image/webp', .82);
    if (data.length <= most) return data;
  }
  return null;
}
function number(d, key, label) {
  return [el('span', '', label), cell(input('number', d[key], label, x => Number.isFinite(Number(x)) && x !== '' ? Editor.change(key, Number(x)) : panels()))];
}
let shown = '';
const folded = new Set(); // closed rows in the Explorer
function panels() {
  const rows = Editor.tree(), sig = JSON.stringify([rows, [...folded]]);
  // only rebuild the Explorer when it changed, so double-clicking a row works
  if (sig !== shown) {
    shown = sig;
    closeMenu();
    let hide = Infinity; // rows deeper than a closed one aren't shown
    $('tree').replaceChildren(...rows.map((r, i) => {
      if (r.depth > hide) return '';
      hide = folded.has(r.fold) ? r.depth : Infinity;
      const line = el('div', 'row'), name = iconed(el('button', 'name'), r.kind, r.name);
      line.dataset.row = i; line.draggable = !!r.drag; line.setAttribute('aria-selected', !!r.selected);
      name.setAttribute('aria-pressed', !!r.selected);
      // things with something inside get an arrow that opens and closes them
      const inside = rows[i + 1] && rows[i + 1].depth > r.depth;
      const arrow = el(inside ? 'button' : 'span', 'fold', inside ? (folded.has(r.fold) ? '▸' : '▾') : '');
      arrow.style.marginLeft = 4 + r.depth * 16 + 'px';
      if (inside) { arrow.title = (folded.has(r.fold) ? 'Open ' : 'Close ') + r.name; arrow.setAttribute('aria-label', arrow.title); arrow.setAttribute('aria-expanded', !folded.has(r.fold)); }
      line.append(arrow, name);
      if (r.add) { const plus = el('button', 'plus', '+'); plus.title = 'Insert into ' + r.name; plus.setAttribute('aria-label', plus.title); line.append(plus); }
      return line;
    }).filter(Boolean));
  }
  document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === Editor.mode()));
  $('state').textContent = Team.on() ? (Editor.dirty() ? 'Sharing changes…' : 'Saved for the team') : Editor.dirty() ? '● Unsaved changes' : 'Saved';
  // don't wipe a box you're halfway through typing in, say because a teammate changed something
  const box = document.activeElement;
  if (box && $('props').contains(box) && box.dataset.was !== undefined && box.value !== box.dataset.was) return;
  const d = Editor.selected();
  if (!d) return $('props').replaceChildren(el('span', '', 'Nothing'), el('span', '', 'Select something'));
  if (d.kind === 'many') return $('props').replaceChildren(el('span', '', 'Selected'), el('span', '', `${d.count} parts`),
    el('span', '', 'Color'), cell(input('color', d.color, 'Color', v => Editor.change('color', v))),
    ...(d.lights ? [...number(d, 'brightness', 'Brightness'), ...number(d, 'range', 'Range')]
      : [el('span', '', 'Material'), cell(choose(d.mat, Parts.MATERIALS, 'Material', v => Editor.change('mat', v)))]));
  if (d.kind === 'camera') return $('props').replaceChildren(el('span', '', 'CameraMode'), cell(choose(d.mode, ['classic', 'first'], 'CameraMode', v => Editor.change('mode', v))),
    ...number(d, 'fov', 'FieldOfView'), ...number(d, 'minZoom', 'MinZoom'), ...number(d, 'maxZoom', 'MaxZoom'),
    el('span', '', 'Tip'), el('span', '', 'first locks first person. MinZoom above 0 turns first person off.'));
  if (d.kind === 'lighting') return $('props').replaceChildren(el('span', '', 'Time of day'), cell(choose(d.time, ['day', 'night'], 'Time of day', v => Editor.change('time', v))));
  if (d.kind === 'gui') return $('props').replaceChildren(...[['name', 'Name', 'text'], ['text', 'Text', 'text'], ['color', 'Color', 'color']].flatMap(([k, label, type]) =>
    [el('span', '', label), cell(input(type, d[k], label, v => Editor.change(k, v)))]), ...number(d, 'x', 'X'), ...number(d, 'y', 'Y'), ...number(d, 'w', 'Width'), ...number(d, 'h', 'Height'));
  if (d.kind === 'folder') return $('props').replaceChildren(el('span', '', 'Name'), cell(input('text', d.name, 'Name', v => Editor.change('name', v))));
  const name = [el('span', '', 'Name'), cell(input('text', d.name, 'Name', v => Editor.change('name', v)))];
  if (d.kind === 'script') {
    const edit = el('button', 'primary', 'Edit code'); edit.onclick = () => openCode(d.script);
    return $('props').replaceChildren(...name, el('span', '', 'Type'), el('span', '', d.type), el('span', '', 'Inside'), el('span', '', d.where), el('span', '', 'Code'), cell(edit));
  }
  const three = (key, label) => {
    const box = el('span', 'three'), values = [...d[key]];
    box.append(...values.map((v, i) => input('number', v, `${label} ${'XYZ'[i]}`, x => {
      if (x === '' || !Number.isFinite(Number(x))) return panels();
      values[i] = Number(x); Editor.change(key, values);
    })));
    return [el('span', '', label), box];
  };
  const light = Parts.isLight(d.shape);
  // pictures on the faces of the part
  const face = choose('front', ['front', 'back', 'left', 'right', 'top', 'bottom'], 'Decal face', () => {});
  const file = el('input'); file.type = 'file'; file.accept = 'image/png,image/jpeg,image/webp'; file.setAttribute('aria-label', 'Decal picture');
  file.onchange = async () => {
    const side = face.value, image = await shrink(file.files[0], 256, 256, 90000);
    if (image) Editor.change('addDecal', { face: side, image }); else $('state').textContent = "That picture couldn't be used.";
  };
  const decalRows = light ? [] : [el('span', '', 'Decal face'), cell(face), el('span', '', 'Add decal'), cell(file),
    ...(d.decals || []).flatMap(side => { const x = el('button', '', 'Remove'); x.onclick = () => Editor.change('removeDecal', side); return [el('span', '', 'Decal: ' + side), cell(x)]; })];
  $('props').replaceChildren(...name,
    el('span', '', 'Color'), cell(input('color', d.color, 'Color', v => Editor.change('color', v))),
    ...(light ? [...number(d, 'brightness', 'Brightness'), ...number(d, 'range', 'Range'), ...(d.shape === 'spotlight' ? number(d, 'angle', 'Angle') : [])]
      : [el('span', '', 'Material'), cell(choose(d.mat, Parts.MATERIALS, 'Material', v => Editor.change('mat', v)))]),
    ...(light ? [] : [...number(d, 'transparency', 'Transparency'), ...number(d, 'reflectance', 'Reflectance')]),
    ...(light ? [] : [['collide', 'CanCollide'], ['anchored', 'Anchored'], ['canTouch', 'CanTouch'], ['castShadow', 'CastShadow']].flatMap(([key, label]) => {
      const box = input('checkbox', '', label, () => Editor.change(key, box.checked)); box.checked = d[key];
      return [el('span', '', label), cell(box)];
    })),
    ...three('pos', 'Position'), ...three('size', 'Size'), ...three('rot', 'Rotation'),
    el('span', '', 'Shape'), el('span', '', d.shape), ...decalRows);
}
// The Explorer: click selects, Ctrl or Shift click selects more, double-click opens a script, + inserts
const TYPES = { frame: 'Frame', textlabel: 'TextLabel', textbutton: 'TextButton', terrain: 'Terrain', folder: 'Folder', tool: 'Tool', block: 'Block', ball: 'Ball', cylinder: 'Cylinder', wedge: 'Wedge', spawn: 'SpawnPoint', pointlight: 'PointLight', spotlight: 'SpotLight', script: 'Script', localscript: 'LocalScript', modulescript: 'ModuleScript' };
let lastClick = { row: -1, at: 0 };
$('tree').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  const i = Number(b.parentNode.dataset.row), row = Editor.tree()[i];
  if (b.className === 'plus') return openMenu(row, b);
  if (b.className === 'fold') { folded.has(row.fold) ? folded.delete(row.fold) : folded.add(row.fold); return panels(); }
  if (e.ctrlKey || e.metaKey || e.shiftKey) { if (row.toggle) row.toggle(); return; }
  const twice = lastClick.row === i && Date.now() - lastClick.at < 500;
  lastClick = { row: i, at: Date.now() };
  if (twice && row.open) row.open(); else if (row.pick) row.pick();
};
function closeMenu() { $('insert').hidden = true; }
function openMenu(row, near) {
  const menu = $('insert'), search = el('input'), list = el('div');
  search.placeholder = 'Search'; search.setAttribute('aria-label', 'Search things to insert');
  const fill = () => list.replaceChildren(...row.add.filter(t => TYPES[t].toLowerCase().includes(search.value.trim().toLowerCase())).map(t => {
    const b = iconed(el('button'), t, TYPES[t]);
    b.onclick = () => { closeMenu(); closeCode(); folded.delete(row.fold); row.insert(t); };
    return b;
  }));
  search.oninput = fill;
  search.onkeydown = e => { if (e.key === 'Enter' && list.firstChild) list.firstChild.click(); if (e.key === 'Escape') closeMenu(); };
  menu.replaceChildren(el('strong', '', 'Insert into ' + row.name), search, list); fill(); menu.hidden = false;
  const r = near.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(innerWidth - menu.offsetWidth - 8, r.right + 6)) + 'px';
  menu.style.top = Math.max(8, Math.min(innerHeight - menu.offsetHeight - 8, r.top - 8)) + 'px';
  search.focus();
}
addEventListener('pointerdown', e => { if (!e.target.closest('#insert, .plus')) closeMenu(); });

// The script editor
let editing = null;
function check() {
  const { lua, lauxlib, to_luastring, to_jsstring } = fengari, L = lauxlib.luaL_newstate();
  const ok = lauxlib.luaL_loadbuffer(L, to_luastring(Scripts.prepare($('source').value)), null, to_luastring('=line')) === lua.LUA_OK;
  $('codeError').textContent = ok ? '' : to_jsstring(lua.lua_tostring(L, -1));
  lua.lua_close(L);
}
const KEYWORDS = 'and break do else elseif end false for function if in local nil not or repeat return then true until while'.split(' ');
const NAMES_KNOWN = 'game workspace script require print task Instance Enum CFrame BrickColor TweenService TweenInfo UserInputService InputBegan InputEnded KeyCode Debris Random Lighting Gravity Equipped Unequipped Activated CastShadow Reflectance CanTouch SetAttribute GetAttribute tick wait Vector3 Color3 Players LocalPlayer Character Humanoid FindFirstChild Touched Connect Position Size Rotation Color Material Transparency CanCollide Destroy Brightness Range Enabled WalkSpeed JumpPower Health TakeDamage Heartbeat RunService'.split(' ');
function paint() {
  const text = $('source').value + '\n', out = [];
  const find = /(--\[\[[\s\S]*?(?:\]\]|$)|--.*)|("(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_]\w*)/g;
  let at = 0, m;
  while ((m = find.exec(text))) {
    const kind = m[1] ? 'c' : m[2] ? 's' : m[3] ? 'n' : KEYWORDS.includes(m[4]) ? 'k' : NAMES_KNOWN.includes(m[4]) ? 'g' : '';
    if (!kind) continue;
    out.push(text.slice(at, m.index), el('span', kind, m[0])); at = find.lastIndex;
  }
  out.push(text.slice(at));
  $('paint').replaceChildren(...out);
  scrollPaint();
}
const scrollPaint = () => { $('paint').scrollTop = $('source').scrollTop; $('paint').scrollLeft = $('source').scrollLeft; };
$('source').onscroll = scrollPaint;
// suggestions at the cursor
const AFTER = {
  Vector3: 'new zero one', CFrame: 'new', BrickColor: 'new Random', TweenInfo: 'new', Random: 'new', Enum: 'KeyCode', Color3: 'new fromRGB', Instance: 'new', UDim2: 'new fromScale fromOffset', task: 'wait spawn delay', math: 'random floor ceil abs sin cos pi max min sqrt clamp', string: 'format sub len upper lower find', table: 'insert remove concat unpack sort find',
  game: 'GetService Players Workspace ReplicatedStorage RunService TweenService UserInputService Debris', workspace: 'Gravity FindFirstChild WaitForChild GetChildren', Players: 'LocalPlayer GetPlayers GetPlayerFromCharacter', RunService: 'Heartbeat'
};
const MEMBERS = 'Name Parent Position Size Rotation Color Material Transparency CanCollide Anchored Touched Connect Destroy Clone FindFirstChild WaitForChild GetChildren Health WalkSpeed JumpPower TakeDamage Character Humanoid LocalPlayer Transparency Reflectance CastShadow CanTouch CFrame BrickColor SetAttribute GetAttribute IsA Equipped Unequipped Activated Lerp Dot Cross Magnitude Unit';
let choice = 0;
function hint() {
  const s = $('source'), before = s.value.slice(0, s.selectionStart);
  const [, owner, dot, word] = before.match(/(?:([A-Za-z_]\w*)([.:]))?([A-Za-z_]\w*)?$/).concat('').map(x => x || '');
  const pool = dot ? (AFTER[owner] || MEMBERS).split(' ') : [...new Set([...KEYWORDS, ...NAMES_KNOWN, 'Instance', 'UDim2', 'TextLabel', 'TextButton', 'Frame', 'Text', 'BackgroundColor3', 'TextColor3', 'Activated', 'math', 'string', 'table', 'pairs', 'ipairs', 'tostring', ...(s.value.match(/[A-Za-z_]\w{2,}/g) || [])])];
  const found = word || dot ? pool.filter(w => w !== word && w.toLowerCase().startsWith(word.toLowerCase())).slice(0, 8) : [];
  choice = 0;
  $('hints').replaceChildren(...found.map((w, i) => {
    const b = el('button', i ? '' : 'on', w);
    b.onmousedown = e => e.preventDefault();
    b.onclick = () => { s.setSelectionRange(s.selectionStart - word.length, s.selectionStart); document.execCommand('insertText', false, w); $('hints').hidden = true; };
    return b;
  }));
  $('hints').hidden = !found.length;
  if (!found.length) return;
  const lines = before.split('\n'), pen = document.createElement('canvas').getContext('2d');
  pen.font = getComputedStyle(s).font;
  $('hints').style.left = Math.max(0, Math.min(s.clientWidth - 190, 14 + pen.measureText(lines[lines.length - 1].replace(/\t/g, '  ')).width - s.scrollLeft)) + 'px';
  const top = 10 + lines.length * 21 - s.scrollTop;
  $('hints').style.top = (top + 180 > s.clientHeight ? Math.max(0, top - 24 - $('hints').offsetHeight) : top) + 'px';
}
function step(by) {
  const all = $('hints').children;
  all[choice].className = ''; choice = (choice + by + all.length) % all.length; all[choice].className = 'on';
  all[choice].scrollIntoView({ block: 'nearest' });
}
function openCode(script) {
  editing = script; $('codeName').textContent = script.name; $('source').value = script.source; $('code').hidden = false; $('hints').hidden = true; paint(); check(); $('source').focus();
}
function closeCode() {
  if (!editing) return;
  editing = null; $('code').hidden = true; Editor.commit(); $('canvas').focus();
}
$('source').oninput = () => { editing.source = $('source').value; paint(); hint(); check(); $('state').textContent = Team.on() ? 'Sharing changes…' : '● Unsaved changes'; Team.poke(150); };
$('source').onkeydown = e => {
  const s = e.target;
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') { e.preventDefault(); Editor.commit(); save(); }
  else if (!$('hints').hidden && ['ArrowDown', 'ArrowUp', 'Escape', 'Enter', 'Tab'].includes(e.code)) {
    e.preventDefault();
    if (e.code === 'ArrowDown') step(1); else if (e.code === 'ArrowUp') step(-1); else if (e.code === 'Escape') $('hints').hidden = true; else $('hints').children[choice].click();
  }
  else if (e.code === 'Escape') closeCode();
  else if (e.code === 'Tab' && !e.shiftKey) { e.preventDefault(); document.execCommand('insertText', false, '  '); }
  else if (e.code === 'Enter') { // keep the indent
    const line = s.value.slice(s.value.lastIndexOf('\n', s.selectionStart - 1) + 1, s.selectionStart);
    e.preventDefault(); document.execCommand('insertText', false, '\n' + line.match(/^\s*/)[0] + (/(\bthen|\bdo|\)|\{)\s*$/.test(line) && !/\bend\b/.test(line) && /(then|do|function.*\)|\{)\s*$/.test(line) ? '  ' : ''));
  }
};
$('codeClose').onclick = closeCode;
Editor.onOpen = openCode;
Editor.onReload = () => { editing = null; $('code').hidden = true; };
Editor.onNotice = text => print('warn', text);
Editor.onChange = () => { panels(); if (Team.on() && Editor.dirty()) Team.poke(); };
Editor.onLive = list => Team.live(list);
Editor.onSave = save;
// a teammate changed things, so keep the open script up to date
Editor.onApplied = moved => {
  if (!editing) return;
  if (moved.has(editing)) { editing = moved.get(editing); if (!editing) { $('code').hidden = true; return; } }
  const s = $('source');
  $('codeName').textContent = editing.name;
  if (s.value === editing.source) return;
  const at = s.selectionStart, end = s.selectionEnd;
  s.value = editing.source; s.setSelectionRange(at, end); paint(); check();
};
$('save').onclick = save;
$('snap').onchange = () => { Editor.setSnap($('snap').checked); $('snap').blur(); };
document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { b.blur(); Editor.setMode(b.dataset.mode); });
$('dup').onclick = () => Editor.duplicate();
$('remove').onclick = () => Editor.remove();
$('undo').onclick = () => Editor.undo();
addEventListener('beforeunload', e => { if (Editor.dirty()) e.preventDefault(); });

document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; showHome(); });
$('cancel').onclick = () => $('create').close();
$('createForm').onsubmit = async e => {
  e.preventDefault();
  try { const p = await api('/api/projects', 'POST', { name: $('name').value, template: picked }); $('create').close(); openProject(p); }
  catch (x) { $('createErr').textContent = x.message; }
};
$('back').onclick = () => {
  if (Editor.dirty() && !leaving) { leaving = true; $('back').textContent = 'Click again to leave without saving'; setTimeout(() => { leaving = false; $('back').textContent = '◂ Projects'; }, 3000); return; }
  tab = 'mine'; showHome();
};
$('focus').onclick = () => Editor.focus();
$('reset').onclick = () => Editor.home();
$('logout').onclick = async () => { try { await api('/api/logout', 'POST'); hideCode(); screen('login'); } catch (e) { $('homeErr').textContent = e.message; } };
function signedIn(d) { $('who').textContent = d.username; hideCode(); tab = 'new'; showHome(); }
let codeTimer;
function hideCode() { clearTimeout(codeTimer); $('codeOut').textContent = $('codeNote').textContent = ''; }
$('codeShow').onclick = async () => {
  try {
    const { code, seconds } = await api('/api/quick-code', 'POST', {});
    hideCode();
    $('codeOut').textContent = code.slice(0, 4) + ' ' + code.slice(4);
    $('codeNote').textContent = 'Works once, for 5 minutes. Never share it.';
    codeTimer = setTimeout(hideCode, seconds * 1000);
  } catch (e) { $('homeErr').textContent = e.message; }
};
$('quickGo').onclick = async () => {
  $('loginErr').textContent = '';
  try { const d = await api('/api/quick-login', 'POST', { code: $('quickCode').value }); $('loginForm').reset(); signedIn(d); }
  catch (x) { $('loginErr').textContent = x.message; }
};
$('quickCode').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('quickGo').click(); } };
$('loginForm').onsubmit = async e => {
  e.preventDefault(); $('loginErr').textContent = '';
  try { const d = await api('/api/login', 'POST', { username: $('u').value.trim(), password: $('p').value }); $('loginForm').reset(); signedIn(d); }
  catch (x) { $('loginErr').textContent = x.message; }
};

if (window.CoreXApp !== true) screen('need');
else api('/api/me').then(d => d.username ? signedIn(d) : screen('login')).catch(e => { screen('login'); $('loginErr').textContent = e.message; });

// The Toolbox: models and scripts that players have uploaded
let tbTimer;
async function toolbox() {
  try {
    const { items } = await api('/api/toolbox?q=' + encodeURIComponent($('tbSearch').value));
    $('tbList').replaceChildren(...items.map(it => {
      const line = el('li'), add = el('button', '', `${it.name} · ${it.kind} by ${it.author}`);
      add.title = 'Add to your game';
      add.onclick = async () => {
        try { const got = await api('/api/toolbox/' + it.id); closeCode(); Editor.place(got.parts); }
        catch (e) { $('tbNote').textContent = e.message; }
      };
      line.append(add);
      if (it.removable) {
        const del = el('button', '', '✕'); del.title = 'Remove ' + it.name; del.setAttribute('aria-label', del.title);
        del.onclick = async () => {
          if (!confirm(`Remove "${it.name}" from the Toolbox?`)) return;
          try { await api('/api/toolbox/' + it.id, 'DELETE'); toolbox(); } catch (e) { $('tbNote').textContent = e.message; }
        };
        line.append(del);
      }
      return line;
    }));
  } catch (e) { $('tbNote').textContent = e.message; }
}
$('tbSearch').oninput = () => { clearTimeout(tbTimer); tbTimer = setTimeout(toolbox, 300); };
$('tbName').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('tbUpload').click(); } };
$('tbUpload').onclick = async () => {
  const name = $('tbName').value.trim(), parts = Editor.capture();
  if (!name || !parts.length) return $('tbNote').textContent = 'Select parts or a script, then type a name.';
  try { await api('/api/toolbox', 'POST', { name, parts }); $('tbName').value = ''; $('tbNote').textContent = 'Uploaded. Everyone can use it now.'; toolbox(); }
  catch (e) { $('tbNote').textContent = e.message; }
};

// Drag things in the Explorer into folders and services
let dragging = null;
const target = e => { const line = e.target.closest('.row'), row = line && Editor.tree()[Number(line.dataset.row)]; return row && row.drop ? { line, key: row.drop } : null; };
$('tree').ondragstart = e => { const row = Editor.tree()[Number(e.target.dataset.row)]; dragging = row.drag; e.dataTransfer.setData('text/plain', row.name); };
$('tree').ondragover = e => { const t = target(e); if (dragging && t) { e.preventDefault(); t.line.classList.add('drop'); } };
$('tree').ondragleave = e => { const line = e.target.closest('.row'); if (line) line.classList.remove('drop'); };
$('tree').ondrop = e => { const t = target(e); e.preventDefault(); if (t) t.line.classList.remove('drop'); if (dragging && t) Editor.move(dragging, t.key); dragging = null; };

// Studio settings stay on this computer
let prefs = { speed: 24, move: 1, turn: 15 };
try { Object.assign(prefs, JSON.parse(localStorage.getItem('corex-settings'))); } catch (e) {}
Editor.settings(prefs);
$('studioSet').onclick = () => { $('setSpeed').value = prefs.speed; $('setMove').value = prefs.move; $('setTurn').value = prefs.turn; $('studioDlg').returnValue = ''; $('studioDlg').showModal(); };
$('studioDlg').onclose = () => {
  if ($('studioDlg').returnValue !== 'ok') return;
  const read = (id, min, max, old) => Math.min(max, Math.max(min, Number($(id).value) || old));
  prefs = { speed: read('setSpeed', 4, 200, 24), move: read('setMove', .1, 16, 1), turn: read('setTurn', 1, 90, 15) };
  try { localStorage.setItem('corex-settings', JSON.stringify(prefs)); } catch (e) {}
  Editor.settings(prefs);
};
$('projectSet').onclick = () => {
  $('setName').value = projectName;
  // only the owner changes the game's name and page
  for (const id of ['setName', 'setGenre', 'setAbout', 'setThumb', 'thumbRemove']) $(id).disabled = !owns;
  $('setTime').value = Editor.parts().some(p => p.shape === 'lighting' && p.mat === 'night') ? 'night' : 'day';
  if (!$('setGenre').options.length) $('setGenre').append(...['All genres','Adventure','Obby','Fighting','Roleplay','Simulator','Tycoon','Racing','Shooter','Horror','Puzzle','Hangout','Building','Sports'].map(g => new Option(g, g)));
  $('setGenre').value = gamePage.genre; $('setAbout').value = gamePage.description; $('setThumb').value = ''; newThumb = undefined; showThumb(gamePage.thumbnail);
  $('projectDlg').returnValue = ''; $('projectDlg').showModal();
};
$('projectDlg').onclose = async () => {
  if ($('projectDlg').returnValue !== 'ok') return;
  Editor.change('time', $('setTime').value);
  if (!owns) return;
  const page = { description: $('setAbout').value.trim(), genre: $('setGenre').value, ...(newThumb !== undefined && { thumbnail: newThumb }) };
  try {
    const saved = await api(`/api/projects/${current}/page`, 'PUT', page);
    gamePage = { ...gamePage, ...page, description: saved.description };
  } catch (e) { $('state').textContent = e.message; }
  const name = $('setName').value.trim();
  if (!name || name === projectName) return;
  try { await api(`/api/projects/${current}/name`, 'PUT', { name }); projectName = name; $('title').textContent = name; }
  catch (e) { $('state').textContent = e.message; }
};
$('setThumb').onchange = async () => {
  const data = await shrink($('setThumb').files[0], 640, 360, 300000);
  if (data) { newThumb = data; showThumb(data); } else $('state').textContent = "That picture couldn't be used.";
};
$('thumbRemove').onclick = () => { newThumb = null; $('setThumb').value = ''; showThumb(null); };
$('source').onclick = $('source').onblur = () => { $('hints').hidden = true; };
