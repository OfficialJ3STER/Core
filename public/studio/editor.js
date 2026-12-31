// CoreX viewport: a scene, a free-flying camera and click-to-select.
const Editor = (() => {
  const $ = id => document.getElementById(id);
  let sun, renderer, scene, cam, gizmo, outlines, pivot, parts = [], sel = [], frame = 0, last = 0;
  let mode = 'select', history = [], saved = '';
  let guis = [], folders = [], speed = 24, steps = { move: 1, turn: 15 }, snapping = true, globals = [], night = false, picked = null; // picked: a script, the Lighting or the Camera settings
  const CAMERA = { fov: 60, minZoom: 0, maxZoom: 70, mode: 'classic' };
  let view = { ...CAMERA };
  let yaw = 0, pitch = 0, keys = {}, drag = null;
  let base = new Map(), holding = false, others = []; // for undo, and for Team Create
  const newKey = () => 'k' + Math.random().toString(36).slice(2, 12);

  const make = d => { const m = Parts.make(d); m.userData.scripts = copy(d.scripts || []); m.userData.in = d.in || 'workspace'; m.userData.id = d.id; m.userData.key = d.key || newKey(); m.userData.collide = d.collide !== false; m.userData.anchored = d.anchored !== false; m.userData.canTouch = d.canTouch !== false; Light.mark(m); scene.add(m); parts.push(m); return m; };
  function free(m) {
    scene.remove(m);
    m.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
  }
  const round = v => v.map(n => +n.toFixed(2));
  const copy = list => list.map(x => ({ name: x.name, type: x.type, source: x.source }));
  function data(m) {
    const u = m.userData;
    let { position, scale, rotation } = m;
    if (m.parent && m.parent !== scene) {
      const turn = new THREE.Quaternion();
      position = new THREE.Vector3(); scale = new THREE.Vector3();
      m.updateWorldMatrix(true, false); m.matrixWorld.decompose(position, turn, scale);
      rotation = new THREE.Euler().setFromQuaternion(turn);
    }
    return { key: u.key, name: m.name, shape: u.shape, color: '#' + m.material.color.getHexString(),
      pos: round(position.toArray()), size: round(scale.toArray()),
      rot: round([rotation.x, rotation.y, rotation.z].map(THREE.MathUtils.radToDeg)), grid: u.grid,
      ...(u.mat !== 'plastic' && { mat: u.mat }),
      ...(Parts.isLight(u.shape) && { brightness: u.brightness, range: u.range, angle: u.angle }),
      ...(u.id && { id: u.id }), ...(u.in !== 'workspace' && { in: u.in }), ...(u.collide === false && { collide: false }), ...(u.anchored === false && { anchored: false }),
      ...(u.transparency && { transparency: u.transparency }), ...(u.reflectance && { reflectance: u.reflectance }), ...(u.castShadow === false && { castShadow: false }), ...(u.canTouch === false && { canTouch: false }),
      ...(u.decals && u.decals.length && { decals: u.decals.map(d => ({ face: d.face, image: d.image })) }),
      ...(u.scripts.length && { scripts: copy(u.scripts) }) };
  }
  // everything in the project, the way it's saved
  const serialize = () => [...guis, ...folders.map(f => ({ key: f.key, name: f.name, shape: f.tool ? 'tool' : 'folder', id: f.id, in: f.in })), ...parts.map(data), ...globals.map(g => ({ key: g.key, name: g.name, shape: g.type, source: g.source, in: g.in })),
    ...(night ? [{ key: 'lighting', name: 'Lighting', shape: 'lighting', color: '#000000', pos: [0, 0, 0], size: [1, 1, 1], rot: [0, 0, 0], grid: false, mat: 'night' }] : []),
    ...(Object.keys(CAMERA).some(k => view[k] !== CAMERA[k]) ? [{ key: 'camera', name: 'Camera', shape: 'camera', ...view }] : [])];
  const snapshot = () => JSON.stringify(serialize());
  const scriptCount = () => parts.reduce((n, m) => n + m.userData.scripts.length, globals.length);

  function starter(template) {
    const d = (name, shape, color, pos, size, grid) => ({ name, shape, color, pos, size, rot: [0, 0, 0], grid });
    const list = [];
    if (template === 'baseplate') list.push(d('Baseplate', 'block', '#6d7077', [0, -1, 0], [256, 2, 256], true));
    if (template === 'grass') list.push(d('Terrain', 'terrain', '#5f9e47', [0, -8, 0], [256, 16, 256]));
    list.push(d('SpawnPoint', 'spawn', '#d7d9de', [0, .5, 0], [8, 1, 8]));
    return list;
  }
  function load(list) {
    parts.forEach(free); parts = []; globals = []; folders = []; guis = []; picked = null; view = { ...CAMERA };
    const dark = list.some(d => d.shape === 'lighting' && d.mat === 'night');
    if (dark !== night) { night = dark; relight(); }
    list.forEach(d => {
      // the old flat grass ground becomes terrain
      if (d.shape === 'block' && d.name === 'Ground' && d.color === '#5f9e47') d = { ...d, shape: 'terrain', mat: 'grass', pos: [d.pos[0], d.pos[1] + d.size[1] / 2 - 8, d.pos[2]], size: [d.size[0], 16, d.size[2]] };
      if (d.shape === 'lighting') return;
      if (d.shape === 'camera') { view = { fov: d.fov, minZoom: d.minZoom, maxZoom: d.maxZoom, mode: d.mode }; return; }
      if (/script$/.test(d.shape)) globals.push({ key: d.key || newKey(), name: d.name, type: d.shape, source: d.source, in: d.in || 'server' });
      else if (GUI_LIST.includes(d.shape)) guis.push({ ...d, key: d.key || newKey() });
      else if (d.shape === 'folder' || d.shape === 'tool') folders.push({ key: d.key || newKey(), name: d.name, id: d.id, in: d.in || 'workspace', ...(d.shape === 'tool' && { tool: true }) });
      else make(d);
    });
    show(); drawGui();
  }
  // the StarterGui preview over the viewport; drag a piece to move it
  function drawGui() {
    let layer = $('guiLayer');
    if (!layer) { layer = document.createElement('div'); layer.id = 'guiLayer'; layer.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden'; $('canvas').after(layer); }
    layer.replaceChildren(...guis.map(g => {
      const e = Parts.gui(g);
      if (picked && picked.gui === g) e.style.outline = '2px solid #4da3ff';
      e.onpointerdown = down => {
        const x = down.clientX - g.x, y = down.clientY - g.y;
        e.setPointerCapture(down.pointerId); holding = true;
        e.onpointermove = m => { g.x = Math.round(m.clientX - x); g.y = Math.round(m.clientY - y); e.style.left = g.x + 'px'; e.style.top = g.y + 'px'; };
        e.onpointerup = () => { holding = false; e.onpointermove = null; select([]); picked = { gui: g }; commit(); };
      };
      return e;
    }));
  }
  function addGui(shape) {
    if (guis.length >= 100) return api.onNotice('A project can hold up to 100 UI objects.');
    const g = { key: newKey(), name: unique(NAMES[shape]), shape, color: shape === 'textbutton' ? '#3a5f9e' : '#33353b', x: 40, y: 40, w: shape === 'frame' ? 240 : 160, h: shape === 'frame' ? 140 : 44, text: shape === 'textbutton' ? 'Button' : 'Label' };
    guis.push(g); select([]); picked = { gui: g }; commit();
  }
  // a folder or a part with something inside it, by id
  const holderOf = key => folders.find(x => x.id === key) || (parts.find(m => m.userData.id === key) || {}).userData;
  // which of Workspace, ReplicatedStorage or ServerScriptService something is in, through folders and parts
  function root(key) { const seen = new Set(); let f; while ((f = holderOf(key)) && !seen.has(key)) { seen.add(key); key = f.in; } return ['replicated', 'server', 'starterpack'].includes(key) ? key : 'workspace'; }
  // parts of a tool stay visible here so you can build it, though they aren't in the world in game
  const inTool = key => { const seen = new Set(); let f; while ((f = holderOf(key)) && !seen.has(key)) { if (f.tool) return true; seen.add(key); key = f.in; } return false; };
  const show = () => parts.forEach(m => { m.visible = root(m.userData.in) === 'workspace' || inTool(m.userData.in); });
  const seen = () => parts.filter(m => m.visible);
  // key: a service, a folder's id, or { part } to put it inside that part
  function move(item, key) {
    const onto = key.part;
    if (key === 'starterpack' && !(item.folder && item.folder.tool)) return api.onNotice('Only Tools go in StarterPack. Put parts and scripts inside a Tool.');
    if (onto) key = onto.userData.id || 'p' + Math.random().toString(36).slice(2, 10);
    const list = item.part ? (sel.includes(item.part) ? sel : [item.part]) : [];
    // nothing can go inside itself
    const visited = new Set();
    for (let k = onto ? onto.userData.in : key, f; k && !visited.has(k); k = f && f.in) {
      visited.add(k); f = holderOf(k);
      if (item.folder && f === item.folder || list.some(m => m.userData === f)) return;
    }
    if (onto && (list.includes(onto) || item.folder && onto.userData.in === item.folder.id)) return;
    if (item.part && root(onto ? onto.userData.in : key) !== 'workspace' && list.some(m => m.userData.shape === 'spawn')) return api.onNotice('The SpawnPoint has to stay in Workspace.');
    if (item.script) {
      const from = item.owner ? item.owner.userData.scripts : globals;
      from.splice(from.indexOf(item.script), 1);
      delete item.script.in;
      if (onto) onto.userData.scripts.push(item.script);
      else globals.push(Object.assign(item.script, { in: key }));
      picked = null;
    } else {
      if (onto) onto.userData.id = key;
      if (item.folder) item.folder.in = key;
      else list.forEach(m => { m.userData.in = key; });
    }
    show(); commit();
  }
  function addFolder(key) {
    if (folders.length >= 100) return api.onNotice('A project can hold up to 100 folders.');
    const folder = { key: newKey(), name: unique('Folder'), id: 'f' + Math.random().toString(36).slice(2, 10), in: key };
    folders.push(folder); select([]); picked = { folder }; commit();
  }
  // a new tool comes with a handle, a blade and a script, ready to change
  function addTool(into) {
    if (folders.length >= 100) return api.onNotice('A project can hold up to 100 folders and tools.');
    if (parts.length + 2 > 1000 || scriptCount() >= 60) return api.onNotice('There is no room for another tool.');
    const tool = { key: newKey(), name: unique('Tool'), id: 'f' + Math.random().toString(36).slice(2, 10), in: into, tool: true };
    folders.push(tool);
    const at = ahead(), x = Math.round(at.x), y = Math.round(at.y) + 3, z = Math.round(at.z);
    const piece = (name, color, dz, size) => make({ name, shape: 'block', color, pos: [x, y, z + dz], size, rot: [0, 0, 0], in: tool.id });
    const handle = piece('Handle', '#5b3a22', 0, [.5, .5, 1.6]);
    piece('Blade', '#dfe7ea', 3.3, [.7, .25, 5]);
    globals.push({ key: newKey(), name: unique('ToolScript'), type: 'localscript', in: tool.id, source: 'local tool = script.Parent\n\ntool.Equipped:Connect(function()\n  print("Took out " .. tool.Name)\nend)\n\ntool.Activated:Connect(function()\n  print("Used " .. tool.Name)\nend)\n' });
    show(); select(handle); commit();
  }
  function relight() { if (sun) sun.dispose(); sun = Light.apply(renderer, scene, night); }
  function build(project) {
    scene = new THREE.Scene(); parts = []; sel = [];
    night = false; relight();
    load(project.parts || starter(project.template));
    outlines = new THREE.Group(); pivot = new THREE.Object3D(); scene.add(outlines, pivot, gizmo);
    history = []; base = byKey(serialize()); saved = snapshot();
  }

  // Selection, editing and undo
  const the = () => sel.length === 1 ? sel[0] : null; // the one selected part, if it's just one
  function outline() {
    outlines.children.slice().forEach(o => { outlines.remove(o); o.geometry.dispose(); o.material.dispose(); });
    pivot.updateMatrixWorld(true);
    sel.forEach(m => outlines.add(new THREE.BoxHelper(m, 0x4da3ff)));
  }
  function select(list) {
    sel = (Array.isArray(list) ? list : [list]).filter(Boolean); picked = null;
    outline(); attach(); drawGui(); api.onChange();
  }
  const toggle = m => select(sel.includes(m) ? sel.filter(x => x !== m) : [...sel, m]);
  const bounds = list => list.reduce((box, m) => box.expandByObject(m), new THREE.Box3());
  // several parts move together around a point in their middle
  function attach() {
    gizmo.detach();
    if (!sel.length || mode === 'select') return;
    gizmo.setMode(mode); gizmo.setSpace(mode === 'translate' ? 'world' : 'local');
    if (the()) return gizmo.attach(sel[0]);
    bounds(sel).getCenter(pivot.position); pivot.rotation.set(0, 0, 0); pivot.scale.set(1, 1, 1); pivot.updateMatrixWorld(true);
    gizmo.attach(pivot);
  }
  let from = null;
  function grab() {
    holding = true;
    if (gizmo.object === pivot) sel.forEach(m => pivot.attach(m));
    from = { position: gizmo.object.position.clone(), scale: gizmo.object.scale.clone() };
  }
  function dragged() {
    // snapping steps from where the drag started, so parts that are off the grid don't jump
    const key = mode === 'translate' ? 'position' : mode === 'scale' && gizmo.object !== pivot ? 'scale' : '';
    if (snapping && from && key) {
      const v = gizmo.object[key];
      ['x', 'y', 'z'].forEach(a => { v[a] = from[key][a] + Math.round((v[a] - from[key][a]) / steps.move) * steps.move; });
    }
    if (gizmo.object === pivot && mode === 'scale') {
      // a group keeps its shape, so it only resizes evenly
      const s = pivot.scale.toArray().reduce((a, b) => Math.abs(b - 1) > Math.abs(a - 1) ? b : a, 1);
      pivot.scale.setScalar(Math.max(.05, Math.abs(s)));
    } else if (mode === 'scale' && the()) Parts.retile(sel[0]);
    pivot.updateMatrixWorld(true);
    outlines.children.forEach(o => o.update());
    if (sel.length <= 100) api.onLive(sel.map(m => { const d = data(m); return { key: d.key, pos: d.pos, size: d.size, rot: d.rot }; }));
  }
  // move, turn or resize a part without rebuilding it
  function reshape(m, d) {
    const grown = m.scale.toArray().some((n, i) => Math.abs(n - d.size[i]) > .001);
    m.position.fromArray(d.pos); m.scale.fromArray(d.size); m.rotation.set(...d.rot.map(THREE.MathUtils.degToRad));
    if (grown) Parts.retile(m);
    m.updateMatrixWorld(true);
  }
  // a teammate is dragging these; returns how they now read, so they aren't taken for my change
  function preview(list) {
    const now = new Map();
    list.forEach(d => {
      const m = parts.find(x => x.userData.key === d.key);
      if (!m || (holding && sel.includes(m))) return;
      reshape(m, d);
      const text = JSON.stringify(data(m));
      now.set(d.key, text); base.set(d.key, text);
    });
    if (now.size) outlines.children.forEach(o => o.update());
    return now;
  }
  function drop() {
    holding = false;
    const together = gizmo.object === pivot;
    if (together) sel.forEach(m => { scene.attach(m); Parts.retile(m); });
    commit();
    if (together) attach();
  }
  // call after any change, so it can be undone
  function commit() {
    parts.forEach(m => {
      const before = m.scale.toArray().join();
      m.scale.fromArray(m.scale.toArray().map(n => Math.min(1024, Math.max(.2, Math.abs(n)))));
      m.position.clampScalar(-2000, 2000);
      if (m.scale.toArray().join() !== before) Parts.retile(m);
    });
    outline(); drawGui();
    const now = byKey(serialize()), changed = [];
    new Set([...base.keys(), ...now.keys()]).forEach(key => { if (base.get(key) !== now.get(key)) changed.push({ key, before: base.get(key) }); });
    if (changed.length) { history.push(changed); if (history.length > 100) history.shift(); }
    base = now;
    api.onChange();
  }
  const byKey = list => new Map(list.map(d => [d.key, JSON.stringify(d)]));
  function undo() {
    const last = history.pop();
    if (last) apply(last.map(c => ({ key: c.key, item: c.before ? JSON.parse(c.before) : null })));
  }
  // change just these things, leaving everything else (and what's selected) alone
  function apply(changes) {
    if (!changes.length) return;
    gizmo.detach();
    const moved = new Map(); // open scripts that were replaced or removed
    changes.forEach(({ key, item }) => {
      if (key === 'lighting') { const dark = !!item && item.mat === 'night'; if (dark !== night) { night = dark; relight(); } return; }
      if (key === 'camera') { view = item ? { fov: item.fov, minZoom: item.minZoom, maxZoom: item.maxZoom, mode: item.mode } : { ...CAMERA }; return; }
      const mesh = parts.find(m => m.userData.key === key), folder = folders.find(f => f.key === key), global = globals.find(g => g.key === key), ui = guis.find(g => g.key === key);
      const rest = d => JSON.stringify({ ...d, pos: 0, size: 0, rot: 0 });
      if (mesh && item && item.pos && rest(item) === rest(data(mesh))) reshape(mesh, item);
      else if (mesh) {
        const m = item ? make(item) : null;
        if (m) parts.splice(parts.indexOf(m), 1);
        parts.splice(parts.indexOf(mesh), 1, ...(m ? [m] : []));
        sel = sel.map(x => x === mesh ? m : x).filter(Boolean);
        mesh.userData.scripts.forEach(x => moved.set(x, m && m.userData.scripts.find(y => y.name === x.name && y.type === x.type) || null));
        if (picked && picked.owner === mesh) picked = moved.get(picked.script) ? { owner: m, script: moved.get(picked.script) } : null;
        free(mesh);
      } else if (ui) {
        if (item) Object.assign(ui, item); else { guis.splice(guis.indexOf(ui), 1); if (picked && picked.gui === ui) picked = null; }
      } else if (folder) {
        if (item) Object.assign(folder, { name: item.name, id: item.id, in: item.in || 'workspace' }); else { folders.splice(folders.indexOf(folder), 1); if (picked && picked.folder === folder) picked = null; }
      } else if (global) {
        if (item) Object.assign(global, { name: item.name, source: item.source, in: item.in || 'server' });
        else { globals.splice(globals.indexOf(global), 1); moved.set(global, null); if (picked && picked.script === global) picked = null; }
      } else if (item) {
        if (/script$/.test(item.shape)) globals.push({ key, name: item.name, type: item.shape, source: item.source, in: item.in || 'server' });
        else if (GUI_LIST.includes(item.shape)) guis.push({ ...item });
        else if (item.shape === 'folder' || item.shape === 'tool') folders.push({ key, name: item.name, id: item.id, in: item.in || 'workspace', ...(item.shape === 'tool' && { tool: true }) });
        else make(item);
      }
    });
    const now = byKey(serialize());
    changes.forEach(c => { if (now.has(c.key)) base.set(c.key, now.get(c.key)); else base.delete(c.key); });
    show(); outline(); attach(); drawGui();
    api.onApplied(moved); api.onChange();
  }
  // teammates: a ball where each one is flying, an arrow where they're looking, their name on top
  const friends = new Map();
  function makeFriend(name, hue) {
    const colour = new THREE.Color().setHSL(hue / 360, .85, .62);
    const holder = new THREE.Group(), body = new THREE.Group();
    const paint = new THREE.MeshBasicMaterial({ color: colour }), dark = new THREE.MeshBasicMaterial({ color: 0x17181b });
    const ball = new THREE.Mesh(new THREE.SphereGeometry(.8, 24, 16), paint);
    // the arrow points forward, the way a camera looks (-Z)
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(.14, .14, 1.4, 10), paint);
    shaft.rotation.x = -Math.PI / 2; shaft.position.z = -1.4;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(.4, .8, 14), paint);
    tip.rotation.x = -Math.PI / 2; tip.position.z = -2.4;
    body.add(ball, shaft, tip);
    for (const side of [-.3, .3]) { const eye = new THREE.Mesh(new THREE.SphereGeometry(.13, 8, 8), dark); eye.position.set(side, .25, -.72); body.add(eye); }
    const pen = document.createElement('canvas'); pen.width = 512; pen.height = 96;
    const g = pen.getContext('2d');
    g.font = 'bold 48px Segoe UI, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const wide = Math.min(504, g.measureText(name).width + 40);
    g.fillStyle = 'rgba(0,0,0,.65)'; g.fillRect((512 - wide) / 2, 14, wide, 68);
    g.fillStyle = '#fff'; g.fillText(name, 256, 50, wide - 24);
    // the same size on screen however far away they are
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(pen), sizeAttenuation: false, depthTest: false }));
    label.scale.set(.24, .045, 1); label.center.set(.5, -.6); label.position.y = 1; label.renderOrder = 10;
    holder.add(body, label);
    return { holder, body, to: new THREE.Vector3(), turn: new THREE.Quaternion() };
  }
  function dropFriend(f, name) {
    scene.remove(f.holder);
    f.holder.traverse(o => { if (o.geometry && o.type !== 'Sprite') o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
    friends.delete(name);
  }
  function fly(dt) {
    const here = new Set();
    others.forEach(p => {
      if (!p.cam) return;
      here.add(p.id);
      let f = friends.get(p.id);
      const [x, y, z, turned, tilted] = p.cam;
      if (!f) { f = makeFriend(p.name, p.color); friends.set(p.id, f); scene.add(f.holder); f.holder.position.set(x, y, z); f.body.rotation.set(tilted, turned, 0, 'YXZ'); }
      f.to.set(x, y, z); f.turn.setFromEuler(new THREE.Euler(tilted, turned, 0, 'YXZ'));
      // glide between updates
      const step = 1 - Math.exp(-18 * dt);
      f.holder.position.lerp(f.to, step); f.body.quaternion.slerp(f.turn, step);
    });
    friends.forEach((f, id) => { if (!here.has(id)) dropFriend(f, id); });
  }
  // coloured boxes around what teammates have selected
  const marks = new Map();
  function mark() {
    if (!scene) return;
    const wanted = new Set(others.flatMap(p => p.sel)), live = new Set();
    parts.forEach(m => {
      if (!wanted.has(m.userData.key) || !m.visible) return;
      let box = marks.get(m);
      if (!box) { box = new THREE.BoxHelper(m, 0xffb020); marks.set(m, box); scene.add(box); }
      box.update(); live.add(m);
    });
    marks.forEach((box, m) => { if (!live.has(m)) { scene.remove(box); box.geometry.dispose(); box.material.dispose(); marks.delete(m); } });
  }
  // where new things go: in front of the camera, on whatever is there
  function ahead() {
    const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(0, 0), cam);
    const hit = ray.intersectObjects(seen())[0];
    return hit && hit.distance < 90 ? hit.point : cam.position.clone().addScaledVector(ray.ray.direction, 24);
  }
  const NAMES = { frame: 'Frame', textlabel: 'TextLabel', textbutton: 'TextButton', terrain: 'Terrain', block: 'Block', ball: 'Ball', cylinder: 'Cylinder', wedge: 'Wedge', spawn: 'SpawnPoint', pointlight: 'PointLight', spotlight: 'SpotLight',
    script: 'Script', localscript: 'LocalScript', modulescript: 'ModuleScript' };
  // names are how scripts find things, so keep new ones different
  function unique(base) {
    const used = new Set([...parts.map(m => m.name), ...globals.map(g => g.name), ...folders.map(f => f.name), ...guis.map(g => g.name), ...parts.flatMap(m => m.userData.scripts.map(s => s.name))]);
    let name = base;
    for (let i = 2; used.has(name); i++) name = base + i;
    return name;
  }
  const lights = () => parts.filter(m => Parts.isLight(m.userData.shape)).length;
  function add(shape, into = 'workspace') {
    const light = Parts.isLight(shape);
    if (parts.length >= 1000) return api.onNotice('A project can hold up to 1,000 parts.');
    if (light && lights() >= 16) return api.onNotice('A project can hold up to 16 lights.');
    const at = ahead();
    const size = shape === 'pointlight' ? [1.5, 1.5, 1.5] : shape === 'spotlight' ? [2, 2, 2] : shape === 'spawn' ? [8, 1, 8] : shape === 'terrain' ? [128, 16, 128] : [4, 4, 4];
    const m = make({ name: unique(NAMES[shape]), shape, color: light ? '#ffd79a' : shape === 'terrain' ? '#5f9e47' : shape === 'spawn' ? '#d7d9de' : '#a3a7b0',
      pos: [Math.round(at.x), Math.round(at.y) + (light ? 8 : shape === 'spawn' ? 1 : 2), Math.round(at.z)], size, rot: [0, 0, 0] });
    m.userData.in = into; show(); select(m); commit();
  }
  const STARTERS = {
    script: "-- A Script runs when the game starts.\n-- script.Parent is the part it is inside.\nlocal part = script.Parent\n\npart.Touched:Connect(function(hit)\n  local humanoid = hit.Parent:FindFirstChild(\"Humanoid\")\n  if humanoid then\n    print(\"Touched!\")\n    part.Color = Color3.fromRGB(0, 200, 90)\n  end\nend)\n",
    localscript: "-- A LocalScript can use the player who is playing.\nlocal player = game.Players.LocalPlayer\nlocal humanoid = player.Character.Humanoid\n\nhumanoid.WalkSpeed = 24\nprint(\"Hello, \" .. player.Name)\n",
    modulescript: "-- Share code between scripts with require().\nlocal module = {}\n\nfunction module.greet(name)\n  return \"Hello, \" .. name\nend\n\nreturn module\n"
  };
  // into: a part, or 'workspace', 'server' or 'replicated'. Without it, the selected part or the server.
  function addScript(type, into) {
    if (scriptCount() >= 60) return api.onNotice('A project can hold up to 60 scripts.');
    if (!into) into = (picked && picked.owner) || the() || 'server';
    const script = { key: newKey(), name: unique(NAMES[type]), type, source: STARTERS[type] };
    let owner = null;
    // the part example only makes sense inside a part
    if (type === 'script' && typeof into === 'string') script.source = '-- A Script runs when the game starts.\nprint("Hello world!")\n';
    if (typeof into === 'string') { script.in = into; globals.push(script); }
    else { owner = into; owner.userData.scripts.push(script); }
    pickScript(owner, script); commit(); api.onOpen(script);
  }
  function pickScript(owner, script) {
    select([]); picked = { owner, script }; api.onChange();
  }
  function duplicate() {
    if (picked && picked.script) {
      if (scriptCount() >= 60) return;
      const script = { ...picked.script, key: newKey(), name: unique(picked.script.name) }, owner = picked.owner;
      (owner ? owner.userData.scripts : globals).push(script); pickScript(owner, script); return commit();
    }
    const from = sel.filter(m => m.userData.shape !== 'spawn');
    if (!from.length) return;
    if (parts.length + from.length > 1000) return api.onNotice('A project can hold up to 1,000 parts.');
    if (lights() + from.filter(m => Parts.isLight(m.userData.shape)).length > 16) return api.onNotice('A project can hold up to 16 lights.');
    const box = bounds(from), wide = Math.max(1, Math.round(box.max.x - box.min.x));
    select(from.map(m => {
      const d = data(m); d.pos[0] += wide; delete d.id; delete d.key;
      if (scriptCount() + (d.scripts || []).length > 60) delete d.scripts;
      return make(d);
    }));
    commit();
  }
  function remove() {
    if (picked && picked.gui) { guis.splice(guis.indexOf(picked.gui), 1); picked = null; return commit(); }
    if (picked && picked.folder && picked.folder.tool) { // a tool goes with everything in it
      const f = picked.folder;
      parts.filter(m => m.userData.in === f.id).forEach(m => { parts.splice(parts.indexOf(m), 1); free(m); });
      globals = globals.filter(g => g.in !== f.id);
      folders.splice(folders.indexOf(f), 1); picked = null; api.onReload(); return commit();
    }
    if (picked && picked.folder) { // what was inside moves up a level
      const f = picked.folder;
      [...folders, ...globals].forEach(x => { if (x.in === f.id) x.in = f.in; });
      parts.forEach(m => { if (m.userData.in === f.id) m.userData.in = f.in; });
      folders.splice(folders.indexOf(f), 1); picked = null; show(); api.onReload(); return commit();
    }
    if (picked && picked.script) {
      const list = picked.owner ? picked.owner.userData.scripts : globals;
      list.splice(list.indexOf(picked.script), 1); picked = null; api.onReload(); return commit();
    }
    if (!sel.length) return;
    let spawns = parts.filter(m => m.userData.shape === 'spawn').length;
    const gone = sel.filter(m => m.userData.shape !== 'spawn' || spawns-- > 1);
    if (gone.length < sel.length) api.onNotice('A game needs one SpawnPoint.');
    if (!gone.length) return;
    gizmo.detach();
    // whatever was inside a deleted part moves up a level
    gone.forEach(({ userData: u }) => { if (u.id) [...folders, ...globals, ...parts.map(m => m.userData)].forEach(x => { if (x.in === u.id) x.in = u.in; }); });
    gone.forEach(m => { parts.splice(parts.indexOf(m), 1); free(m); });
    api.onReload(); select([]); commit();
  }
  function change(key, value) {
    if (picked && picked.camera) {
      if (key === 'mode') view.mode = value === 'first' ? 'first' : 'classic';
      else { const [low, high] = key === 'fov' ? [30, 110] : [0, 200]; view[key] = Math.round(Math.max(low, Math.min(high, value))); }
      return commit();
    }
    if (key === 'addDecal' || key === 'removeDecal') {
      const m = sel[0];
      if (!m || Parts.isLight(m.userData.shape)) return;
      const list = (m.userData.decals || []).filter(d => d.face !== (key === 'addDecal' ? value.face : value));
      if (key === 'addDecal') {
        if (parts.reduce((n, x) => n + (x.userData.decals || []).reduce((s, d) => s + d.image.length, 0), 0) + value.image.length > 1000000) return api.onNotice('This project has no room for more pictures. Remove a decal first.');
        list.push(value);
      }
      Parts.decals(m, list); return commit();
    }
    if (key === 'time') { night = value === 'night'; relight(); return commit(); }
    if (picked && picked.gui) {
      const g = picked.gui;
      if (key === 'name') g.name = value.trim().slice(0, 40) || g.name;
      else if (key === 'text') g.text = value.slice(0, 200);
      else if (key === 'color') g.color = value;
      else if (['x', 'y', 'w', 'h'].includes(key)) g[key] = Math.round(Math.max(key === 'w' || key === 'h' ? 1 : -2000, Math.min(2000, value)));
      return commit();
    }
    if (picked && picked.folder) { if (key === 'name') picked.folder.name = value.trim().slice(0, 40) || picked.folder.name; return commit(); }
    if (picked && picked.script) {
      if (key === 'name') picked.script.name = value.trim().slice(0, 40) || picked.script.name;
      return commit();
    }
    sel.forEach(m => {
      if (key === 'name') m.name = value.trim().slice(0, 40) || m.name;
      if (key === 'color') { m.material.color.set(value); Parts.retile(m); }
      if (key === 'pos') m.position.fromArray(value);
      if (key === 'size') { m.scale.fromArray(value.map(Math.abs)); Parts.retile(m); }
      if (key === 'rot') m.rotation.set(...value.map(n => THREE.MathUtils.degToRad(n % 360)));
      if (key === 'mat' && !Parts.isLight(m.userData.shape)) { m.userData.grid = false; Parts.setMaterial(m, value); Parts.retile(m); }
      if ((key === 'collide' || key === 'anchored') && !Parts.isLight(m.userData.shape)) m.userData[key] = !!value;
      const limits = { brightness: [0, 10], range: [1, 120], angle: [10, 160] }[key];
      if (limits) m.userData[key] = Math.max(limits[0], Math.min(limits[1], value));
      if (!Parts.isLight(m.userData.shape)) {
        if (key === 'canTouch') m.userData.canTouch = !!value;
        if (key === 'castShadow') { m.userData.castShadow = !!value; Parts.finish(m); }
        if (key === 'transparency' || key === 'reflectance') { m.userData[key] = Math.max(0, Math.min(1, value)); Parts.setMaterial(m, m.userData.mat); Parts.retile(m); }
      }
      Parts.glow(m);
    });
    if (sel.length) { commit(); attach(); }
  }
  function setMode(m) { mode = m; attach(); api.onChange(); }
  function setSnap(on) {
    snapping = on;
    gizmo.setTranslationSnap(null); gizmo.setRotationSnap(on ? THREE.MathUtils.degToRad(steps.turn) : null); gizmo.setScaleSnap(null);
  }
  function settings(o) { speed = o.speed; steps = { move: o.move, turn: o.turn }; if (gizmo) setSnap(snapping); }
  function home() { cam.position.set(18, 14, 24); yaw = .65; pitch = -.42; }
  function focus() {
    if (!sel.length) return;
    const box = bounds(sel), size = box.getSize(new THREE.Vector3()).length();
    const back = new THREE.Vector3(0, 0, 1).applyQuaternion(cam.quaternion);
    cam.position.copy(box.getCenter(new THREE.Vector3())).addScaledVector(back, Math.min(120, size * 1.3 + 4));
  }
  // ground-sized parts are left out of "select all" and box selecting
  const small = m => m.visible && Math.max(m.scale.x, m.scale.z) < 128;
  const selectAll = () => select(parts.filter(small));
  // everything whose middle is inside a rectangle drawn on the screen
  function inside(x1, y1, x2, y2) {
    const r = $('canvas').getBoundingClientRect(), at = new THREE.Vector3();
    cam.updateMatrixWorld();
    return parts.filter(m => {
      if (!small(m)) return false;
      at.copy(m.position).project(cam);
      const x = r.left + (at.x + 1) / 2 * r.width, y = r.top + (1 - at.y) / 2 * r.height;
      return at.z < 1 && x >= Math.min(x1, x2) && x <= Math.max(x1, x2) && y >= Math.min(y1, y2) && y <= Math.max(y1, y2);
    });
  }
  function tick(ms) {
    frame = requestAnimationFrame(tick);
    const dt = Math.min(.1, (ms - (last || ms)) / 1000); last = ms;
    cam.rotation.set(pitch, yaw, 0, 'YXZ');
    const axis = (a, b) => (keys[a] ? 1 : 0) - (keys[b] ? 1 : 0);
    const move = new THREE.Vector3(axis('KeyD', 'KeyA'), 0, axis('KeyS', 'KeyW')).applyQuaternion(cam.quaternion);
    move.y += axis('KeyE', 'KeyQ');
    if (move.lengthSq()) cam.position.addScaledVector(move.normalize(), (keys.ShiftLeft || keys.ShiftRight ? speed * 3 : speed) * dt);
    const c = $('canvas'), w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    const size = renderer.getSize(new THREE.Vector2());
    if (size.x !== w || size.y !== h) { renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
    mark(); fly(dt);
    sun.follow(new THREE.Vector3(0, 0, -20).applyQuaternion(cam.quaternion).add(cam.position));
    renderer.render(scene, cam);
  }

  function controls() {
    const c = $('canvas');
    c.oncontextmenu = e => e.preventDefault();
    c.onpointerdown = e => { c.focus(); if (document.activeElement !== c) c.focus(); if (e.button === 0 && gizmo.object && gizmo.axis) return; c.setPointerCapture(e.pointerId); drag = { button: e.button, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: 0 }; e.preventDefault(); };
    c.onpointermove = e => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
      if (drag.button === 1) cam.position.add(new THREE.Vector3(-dx * .06, dy * .06, 0).applyQuaternion(cam.quaternion));
      else if (drag.button === 2 || e.pointerType === 'touch') { yaw -= dx * .005; pitch = Math.max(-1.55, Math.min(1.55, pitch - dy * .005)); }
      else if (drag.moved >= 6) { // left-drag draws a selection box
        const r = c.getBoundingClientRect(), band = $('band');
        Object.assign(band.style, { left: Math.min(drag.sx, e.clientX) - r.left + 'px', top: Math.min(drag.sy, e.clientY) - r.top + 'px',
          width: Math.abs(e.clientX - drag.sx) + 'px', height: Math.abs(e.clientY - drag.sy) + 'px' });
        band.hidden = false;
      }
    };
    c.onpointerup = e => {
      if (drag && drag.button === 0 && drag.moved < 6) {
        const r = c.getBoundingClientRect(), ray = new THREE.Raycaster();
        ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), cam);
        const hit = ray.intersectObjects(seen())[0];
        if (e.ctrlKey || e.metaKey || e.shiftKey) { if (hit) toggle(hit.object); }
        else select(hit && hit.object);
      } else if (drag && drag.button === 0 && !$('band').hidden) {
        const found = inside(drag.sx, drag.sy, e.clientX, e.clientY);
        select(e.ctrlKey || e.metaKey || e.shiftKey ? [...new Set([...sel, ...found])] : found);
      }
      drag = null; $('band').hidden = true;
    };
    c.onpointercancel = () => { drag = null; $('band').hidden = true; };
    c.addEventListener('wheel', e => {
      e.preventDefault();
      const step = -Math.sign(e.deltaY) * 3;
      cam.position.add(new THREE.Vector3(0, 0, -step).applyQuaternion(cam.quaternion));
    }, { passive: false });
    addEventListener('keydown', e => {
      if (!frame || api.testing || ['TEXTAREA', 'SELECT'].includes(e.target.tagName) || (e.target.tagName === 'INPUT' && e.target.type !== 'checkbox')) return;
      if (e.ctrlKey || e.metaKey) {
        const run = { KeyA: selectAll, KeyD: duplicate, KeyZ: undo, KeyS: () => api.onSave() }[e.code];
        if (run) { e.preventDefault(); run(); }
        return;
      }
      keys[e.code] = true;
      if (e.code === 'KeyF') focus();
      if (e.code === 'Escape') select([]);
      if (e.code === 'Delete' || e.code === 'Backspace') remove();
      const m = { Digit1: 'select', Digit2: 'translate', Digit3: 'scale', Digit4: 'rotate' }[e.code];
      if (m) setMode(m);
    });
    addEventListener('keyup', e => { keys[e.code] = false; });
    addEventListener('blur', () => { keys = {}; drag = null; });
  }

  // What the Explorer's + button offers in each place
  const GUI_LIST = ['frame', 'textlabel', 'textbutton'];
  const SHAPE_LIST = ['terrain', 'block', 'ball', 'cylinder', 'wedge', 'spawn', 'pointlight', 'spotlight'];
  const SCRIPT_LIST = ['script', 'localscript', 'modulescript'];
  const ALL = ['folder', 'tool', ...SHAPE_LIST, ...SCRIPT_LIST];
  const TOOL_LIST = ['block', 'ball', 'cylinder', 'wedge', 'pointlight', 'localscript', 'script'];
  function insert(type, into) {
    if (GUI_LIST.includes(type)) addGui(type);
    else if (type === 'folder') addFolder(into);
    else if (type === 'tool') addTool(into);
    else if (SCRIPT_LIST.includes(type)) addScript(type, into);
    else if (type === 'spawn' && root(into) !== 'workspace') add(type);
    else add(type, into);
  }
  function tree() {
    const rows = [];
    const row = (name, kind, depth, extra) => rows.push({ name, kind, depth, ...extra });
    const script = (owner, x, depth) => row(x.name, x.type, depth, { drag: { script: x, owner }, selected: !!picked && picked.script === x, pick: () => pickScript(owner, x), toggle: () => pickScript(owner, x), open: () => api.onOpen(x) });
    const inside = (key, depth) => {
      folders.filter(f => f.in === key).forEach(f => {
        row(f.name, f.tool ? 'tool' : 'folder', depth, { fold: f.key, id: f.id, drag: { folder: f }, drop: f.id, selected: !!picked && picked.folder === f, pick: () => { select([]); picked = { folder: f }; api.onChange(); }, add: f.tool ? TOOL_LIST : ALL, insert: type => insert(type, f.id) });
        inside(f.id, depth + 1);
      });
      parts.filter(m => m.userData.in === key).forEach(m => {
        row(m.name, m.userData.shape, depth, { fold: m.userData.key, drop: { part: m }, drag: { part: m }, selected: sel.includes(m), pick: () => select(m), toggle: () => toggle(m), add: SCRIPT_LIST, insert: type => addScript(type, m) });
        m.userData.scripts.forEach(x => script(m, x, depth + 1));
        if (m.userData.id) inside(m.userData.id, depth + 1);
      });
      globals.filter(g => g.in === key).forEach(g => script(null, g, depth));
    };
    const holder = (name, key) => { row(name, key, 0, { fold: key, drop: key, add: ALL, insert: type => insert(type, key) }); inside(key, 1); };
    holder('Workspace', 'workspace');
    row('Lighting', 'lighting', 0, { selected: !!picked && !!picked.lighting, pick: () => { select([]); picked = { lighting: true }; api.onChange(); } });
    row('Camera', 'camera', 0, { selected: !!picked && !!picked.camera, pick: () => { select([]); picked = { camera: true }; api.onChange(); } });
    holder('ReplicatedStorage', 'replicated');
    holder('ServerScriptService', 'server');
    row('StarterGui', 'startergui', 0, { fold: 'startergui', add: [...GUI_LIST, 'localscript'], insert: type => insert(type, 'startergui') });
    guis.forEach(g => row(g.name, g.shape, 1, { selected: !!picked && picked.gui === g, pick: () => { select([]); picked = { gui: g }; drawGui(); api.onChange(); } }));
    globals.filter(g => g.in === 'startergui').forEach(g => script(null, g, 1));
    row('StarterPack', 'starterpack', 0, { fold: 'starterpack', drop: 'starterpack', add: ['tool'], insert: type => insert(type, 'starterpack') });
    inside('starterpack', 1);
    return rows;
  }
  const PLACES = { startergui: 'StarterGui', workspace: 'Workspace', server: 'ServerScriptService', replicated: 'ReplicatedStorage', starterpack: 'StarterPack' };
  function current() {
    if (picked && picked.gui) return { ...picked.gui, kind: 'gui' };
    if (picked && picked.folder) return { kind: 'folder', name: picked.folder.name };
    if (picked && picked.camera) return { kind: 'camera', ...view };
    if (picked && picked.lighting) return { kind: 'lighting', time: night ? 'night' : 'day' };
    if (picked) return { kind: 'script', name: picked.script.name, type: NAMES[picked.script.type], where: picked.owner ? picked.owner.name : PLACES[picked.script.in] || (folders.find(f => f.id === picked.script.in) || {}).name, script: picked.script };
    if (sel.length > 1) {
      const all = sel.map(m => ({ ...data(m), mat: m.userData.mat }));
      return { kind: 'many', count: sel.length, color: all[0].color, mat: all[0].mat, lights: all.every(d => Parts.isLight(d.shape)), brightness: all[0].brightness, range: all[0].range };
    }
    return the() && { kind: 'part', collide: sel[0].userData.collide, anchored: sel[0].userData.anchored, canTouch: sel[0].userData.canTouch, castShadow: sel[0].userData.castShadow !== false, transparency: sel[0].userData.transparency || 0, reflectance: sel[0].userData.reflectance || 0, ...data(sel[0]), mat: sel[0].userData.mat, castShadow: sel[0].userData.castShadow !== false, canTouch: sel[0].userData.canTouch, decals: (sel[0].userData.decals || []).map(d => d.face) };
  }
  // Toolbox: what's selected, as a list that can be uploaded
  function capture() {
    if (picked && picked.script) { const x = picked.script; return [{ name: x.name, shape: x.type, source: x.source }]; }
    return sel.filter(m => m.userData.shape !== 'spawn').map(m => ({ ...data(m), key: undefined, in: undefined, id: undefined }));
  }
  // puts an uploaded item in front of the camera, keeping its layout
  function place(list) {
    const solid = list.filter(d => d.pos && d.shape !== 'spawn' && d.shape !== 'lighting'), loose = list.filter(d => /script$/.test(d.shape));
    const added = solid.reduce((n, d) => n + (d.scripts || []).length, loose.length);
    if (parts.length + solid.length > 1000 || scriptCount() + added > 60 || lights() + solid.filter(d => Parts.isLight(d.shape)).length > 16)
      return api.onNotice('That would go over the part, light or script limit.');
    loose.forEach(d => globals.push({ key: newKey(), name: unique(d.name), type: d.shape, source: d.source, in: 'server' }));
    if (solid.length) {
      const at = ahead(), mid = i => solid.reduce((n, d) => n + d.pos[i], 0) / solid.length;
      const low = Math.min(...solid.map(d => d.pos[1] - d.size[1] / 2));
      const shift = [Math.round(at.x - mid(0)), Math.round(at.y - low), Math.round(at.z - mid(2))];
      select(solid.map(d => make({ ...d, key: undefined, id: undefined, in: undefined, name: unique(d.name), pos: d.pos.map((v, i) => v + shift[i]) })));
    }
    commit();
  }
  const api = {
    capture, place, move, settings,
    onChange() {}, onApplied() {}, onLive() {}, apply, preview,
    busy: () => holding,
    selectedKeys: () => sel.map(m => m.userData.key),
    others(list) { others = list; },
    camera: () => cam ? [...round(cam.position.toArray()), ...round([yaw, pitch])] : null,
    onSave() {}, onOpen() {}, onReload() {}, onNotice() {},
    add, addScript, duplicate, remove, undo, change, setMode, setSnap, focus, home, commit, tree, selectAll,
    mode: () => mode,
    selected: current,
    parts: serialize,
    dirty: () => !!frame && snapshot() !== saved,
    markSaved(list) { saved = JSON.stringify(list); api.onChange(); },
    open(project) {
      if (!renderer) {
        renderer = new THREE.WebGLRenderer({ canvas: $('canvas'), antialias: true });
        renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
        cam = new THREE.PerspectiveCamera(65, 1, .1, 1000);
        controls();
        gizmo = new THREE.TransformControls(cam, $('canvas'));
        gizmo.addEventListener('mouseDown', grab);
        gizmo.addEventListener('objectChange', dragged);
        gizmo.addEventListener('mouseUp', drop);
      }
      setSnap($('snap').checked); mode = 'select'; picked = null;
      cam.position.set(0, 0, 0); home(); cam.rotation.set(pitch, yaw, 0, 'YXZ'); cam.updateMatrixWorld();
      build(project); keys = {}; last = 0;
      frame = requestAnimationFrame(tick);
    },
    close() {
      if (!frame) return;
      cancelAnimationFrame(frame); frame = 0; keys = {}; holding = false; others = []; marks.clear();
      gizmo.detach(); scene.remove(gizmo);
      friends.forEach(dropFriend);
      scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
    }
  };
  return api;
})();
