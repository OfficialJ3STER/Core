// CoreX screens: log in, project page and the editor's side panels.
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const TEMPLATES = { baseplate: ['Baseplate', 'A flat grid to build on'], grass: ['Flat Grass', 'A green field'], empty: ['Empty Sky', 'Just a spawn point'] };
let tab = 'new', picked = 'baseplate';

async function api(url, method, body) {
  const r = await fetch(url, { method: method || 'GET', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && url !== '/api/login') screen('login');
  if (!r.ok) throw new Error(d.error || 'Something went wrong. Try again.');
  return d;
}
function screen(id) {
  if (id !== 'editor') Editor.close();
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
  $('heading').textContent = tab === 'new' ? 'Create a new project' : 'My Projects';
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
      const wrap = el('div', 'project'), del = el('button', 'del', 'Delete');
      del.onclick = async () => {
        if (del.textContent === 'Delete') { del.textContent = 'Click again to delete'; return; }
        try { await api('/api/projects/' + p.id, 'DELETE'); showHome(); } catch (e) { $('homeErr').textContent = e.message; }
      };
      wrap.append(tile(p.template, p.name, new Date(p.updated).toLocaleDateString(), () => openProject(p)), del);
      return wrap;
    }));
  } catch (e) { $('homeErr').textContent = e.message; }
}

let current = 0, saving = false, leaving = false;
async function openProject(p) {
  let project;
  try { project = await api('/api/projects/' + p.id); }
  catch (e) { tab = 'mine'; await showHome(); $('homeErr').textContent = e.message; return; }
  current = project.id; leaving = false; $('back').textContent = '◂ Projects';
  screen('editor'); $('title').textContent = project.name;
  try { Editor.open(project); } catch (e) { tab = 'mine'; await showHome(); $('homeErr').textContent = "This computer can't run the 3D editor."; return; }
  $('unpublish').hidden = !project.published;
  panels(); $('canvas').focus();
}
async function save() {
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
  // the game page reads this from us, so unsaved changes can be tested too
  window.testLevel = { name: $('title').textContent, parts: Editor.parts(), test: true };
  Editor.testing = true;
  $('testFrame').hidden = false; $('testFrame').src = '../?test=1'; $('testFrame').focus();
}
function endTest() {
  Editor.testing = false; $('testFrame').hidden = true; $('testFrame').src = 'about:blank'; $('canvas').focus();
}
addEventListener('message', e => { if (e.origin === location.origin && e.data === 'test-done') endTest(); });
$('publish').onclick = publish;
$('test').onclick = test;
$('unpublish').onclick = async () => {
  try { await api(`/api/projects/${current}/publish`, 'DELETE'); $('unpublish').hidden = true; $('state').textContent = 'Removed from Core.'; }
  catch (e) { $('state').textContent = e.message; }
};

function input(type, value, label, change) {
  const i = el('input'); i.type = type; i.value = value; i.setAttribute('aria-label', label);
  if (type === 'number') i.step = 'any';
  i.onchange = () => change(i.value);
  return i;
}
function panels() {
  $('tree').replaceChildren(el('button', 'root', '▾ Workspace'), ...Editor.list().map((p, i) => {
    const b = el('button', '', '▫ ' + p.name);
    b.setAttribute('aria-pressed', p.selected); b.onclick = () => Editor.select(i);
    return b;
  }));
  document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === Editor.mode()));
  $('state').textContent = Editor.dirty() ? '● Unsaved changes' : 'Saved';
  const d = Editor.selected();
  if (!d) return $('props').replaceChildren(el('span', '', 'Nothing'), el('span', '', 'Select a part'));
  const three = (key, label) => {
    const box = el('span', 'three'), values = [...d[key]];
    box.append(...values.map((v, i) => input('number', v, `${label} ${'XYZ'[i]}`, x => {
      if (x === '' || !Number.isFinite(Number(x))) return panels();
      values[i] = Number(x); Editor.change(key, values);
    })));
    return [el('span', '', label), box];
  };
  const cell = node => { const s = el('span'); s.append(node); return s; };
  $('props').replaceChildren(
    el('span', '', 'Name'), cell(input('text', d.name, 'Name', v => Editor.change('name', v))),
    el('span', '', 'Color'), cell(input('color', d.color, 'Color', v => Editor.change('color', v))),
    ...three('pos', 'Position'), ...three('size', 'Size'), ...three('rot', 'Rotation'),
    el('span', '', 'Shape'), el('span', '', d.shape));
}
Editor.onChange = panels;
Editor.onSave = save;
$('save').onclick = save;
$('snap').onchange = () => { Editor.setSnap($('snap').checked); $('snap').blur(); };
document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { b.blur(); Editor.setMode(b.dataset.mode); });
document.querySelectorAll('[data-add]').forEach(b => b.onclick = () => { b.blur(); Editor.add(b.dataset.add); });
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
$('logout').onclick = async () => { try { await api('/api/logout', 'POST'); screen('login'); } catch (e) { $('homeErr').textContent = e.message; } };
function signedIn(d) { $('who').textContent = d.username; tab = 'new'; showHome(); }
$('loginForm').onsubmit = async e => {
  e.preventDefault(); $('loginErr').textContent = '';
  try { const d = await api('/api/login', 'POST', { username: $('u').value.trim(), password: $('p').value }); $('loginForm').reset(); signedIn(d); }
  catch (x) { $('loginErr').textContent = x.message; }
};

if (window.CoreXApp !== true) screen('need');
else api('/api/me').then(d => d.username ? signedIn(d) : screen('login')).catch(e => { screen('login'); $('loginErr').textContent = e.message; });
