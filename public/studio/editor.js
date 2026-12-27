// CoreX viewport: a scene, a free-flying camera and click-to-select.
const Editor = (() => {
  const $ = id => document.getElementById(id);
  let renderer, scene, cam, gizmo, outline, parts = [], selected = null, frame = 0, last = 0;
  let mode = 'select', history = [], saved = '';
  let yaw = 0, pitch = 0, keys = {}, drag = null;

  function grid(a, b) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d');
    x.fillStyle = a; x.fillRect(0, 0, 128, 128);
    x.fillStyle = b; x.fillRect(0, 0, 64, 64); x.fillRect(64, 64, 64, 64);
    x.strokeStyle = '#0003'; x.lineWidth = 2;
    for (let i = 0; i <= 128; i += 32) { x.strokeRect(i, -2, 0, 132); x.strokeRect(-2, i, 132, 0); }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(16, 16); t.anisotropy = 8;
    return t;
  }
  // Every part is a 1x1x1 shape stretched to its size
  function geometry(shape) {
    if (shape === 'ball') return new THREE.SphereGeometry(.5, 32, 20);
    if (shape === 'cylinder') return new THREE.CylinderGeometry(.5, .5, 1, 32);
    if (shape === 'wedge') {
      const side = new THREE.Shape([[-.5, -.5], [.5, -.5], [.5, .5]].map(p => new THREE.Vector2(...p)));
      const g = new THREE.ExtrudeGeometry(side, { depth: 1, bevelEnabled: false });
      g.translate(0, 0, -.5); g.rotateY(-Math.PI / 2);
      return g;
    }
    return new THREE.BoxGeometry(1, 1, 1);
  }
  function make(d) {
    const material = new THREE.MeshStandardMaterial({ color: d.color, roughness: .8, flatShading: d.shape === 'wedge' });
    if (d.grid) material.map = grid('#ffffff', '#e8e8e8');
    const m = new THREE.Mesh(geometry(d.shape), material);
    m.name = d.name; m.userData = { shape: d.shape, grid: !!d.grid };
    m.position.set(...d.pos); m.scale.set(...d.size); m.rotation.set(...d.rot.map(THREE.MathUtils.degToRad));
    if (d.shape === 'spawn') {
      const mark = new THREE.Mesh(new THREE.CircleGeometry(.32, 6), new THREE.MeshBasicMaterial({ color: '#ff8a3d' }));
      mark.rotation.x = -Math.PI / 2; mark.position.y = .51; m.add(mark);
    }
    scene.add(m); parts.push(m);
    return m;
  }
  function free(m) {
    scene.remove(m);
    m.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
  }
  const round = v => v.map(n => +n.toFixed(2));
  const data = m => ({ name: m.name, shape: m.userData.shape, color: '#' + m.material.color.getHexString(),
    pos: round(m.position.toArray()), size: round(m.scale.toArray()),
    rot: round([m.rotation.x, m.rotation.y, m.rotation.z].map(THREE.MathUtils.radToDeg)), grid: m.userData.grid });
  const snapshot = () => JSON.stringify(parts.map(data));

  function starter(template) {
    const d = (name, shape, color, pos, size, grid) => ({ name, shape, color, pos, size, rot: [0, 0, 0], grid });
    const list = [];
    if (template === 'baseplate') list.push(d('Baseplate', 'block', '#6d7077', [0, -1, 0], [256, 2, 256], true));
    if (template === 'grass') list.push(d('Ground', 'block', '#5f9e47', [0, -1, 0], [256, 2, 256]));
    list.push(d('SpawnPoint', 'spawn', '#d7d9de', [0, .5, 0], [8, 1, 8]));
    return list;
  }
  function load(list) {
    parts.forEach(free); parts = [];
    list.forEach(make);
  }
  function build(project) {
    scene = new THREE.Scene(); parts = []; selected = null;
    scene.background = new THREE.Color('#8ec5ee');
    scene.fog = new THREE.Fog('#8ec5ee', 150, 450);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x555566, .85));
    const sun = new THREE.DirectionalLight(0xffffff, .55); sun.position.set(30, 60, 40); scene.add(sun);
    load(project.parts || starter(project.template));
    outline = new THREE.BoxHelper(parts[0] || sun, 0x4da3ff); outline.visible = false; scene.add(outline, gizmo);
    history = [snapshot()]; saved = history[0];
  }

  // Selection, editing and undo
  function select(m) {
    selected = m || null;
    outline.visible = !!selected;
    if (selected) outline.setFromObject(selected);
    attach(); api.onChange();
  }
  function attach() {
    if (selected && mode !== 'select') { gizmo.setMode(mode); gizmo.attach(selected); } else gizmo.detach();
  }
  // call after any change, so it can be undone
  function commit() {
    parts.forEach(m => {
      m.scale.fromArray(m.scale.toArray().map(n => Math.min(1024, Math.max(.2, Math.abs(n)))));
      m.position.clampScalar(-2000, 2000);
    });
    if (selected) outline.setFromObject(selected);
    const now = snapshot();
    if (now !== history[history.length - 1]) { history.push(now); if (history.length > 100) history.shift(); }
    api.onChange();
  }
  function undo() {
    if (history.length < 2) return;
    const at = parts.indexOf(selected);
    history.pop(); load(JSON.parse(history[history.length - 1]));
    select(parts[at]);
  }
  function add(shape) {
    if (parts.length >= 1000) return;
    // drop it in front of the camera, resting on whatever is there
    const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(0, 0), cam);
    const hit = ray.intersectObjects(parts)[0];
    const at = hit && hit.distance < 90 ? hit.point : cam.position.clone().addScaledVector(ray.ray.direction, 24);
    const name = shape[0].toUpperCase() + shape.slice(1);
    const m = make({ name, shape, color: '#a3a7b0', pos: [Math.round(at.x), Math.round(at.y) + 2, Math.round(at.z)], size: [4, 4, 4], rot: [0, 0, 0] });
    select(m); commit();
  }
  function duplicate() {
    if (!selected || selected.userData.shape === 'spawn' || parts.length >= 1000) return;
    const d = data(selected); d.pos[0] += d.size[0];
    select(make(d)); commit();
  }
  function remove() {
    if (!selected || selected.userData.shape === 'spawn') return;
    parts.splice(parts.indexOf(selected), 1); gizmo.detach(); free(selected);
    select(null); commit();
  }
  function change(key, value) {
    if (!selected) return;
    if (key === 'name') selected.name = value.trim().slice(0, 40) || selected.name;
    if (key === 'color') selected.material.color.set(value);
    if (key === 'pos') selected.position.fromArray(value);
    if (key === 'size') selected.scale.fromArray(value);
    if (key === 'rot') selected.rotation.set(...value.map(n => THREE.MathUtils.degToRad(n % 360)));
    commit();
  }
  function setMode(m) { mode = m; attach(); api.onChange(); }
  function setSnap(on) {
    gizmo.setTranslationSnap(on ? 1 : null); gizmo.setRotationSnap(on ? Math.PI / 12 : null); gizmo.setScaleSnap(on ? 1 : null);
  }

  function home() { cam.position.set(18, 14, 24); yaw = .65; pitch = -.42; }
  function focus() {
    if (!selected) return;
    const size = selected.scale.length();
    const back = new THREE.Vector3(0, 0, 1).applyQuaternion(cam.quaternion);
    cam.position.copy(selected.position).addScaledVector(back, Math.min(120, size * 1.3 + 4));
  }

  function tick(ms) {
    frame = requestAnimationFrame(tick);
    const dt = Math.min(.1, (ms - (last || ms)) / 1000); last = ms;
    cam.rotation.set(pitch, yaw, 0, 'YXZ');
    const axis = (a, b) => (keys[a] ? 1 : 0) - (keys[b] ? 1 : 0);
    const move = new THREE.Vector3(axis('KeyD', 'KeyA'), 0, axis('KeyS', 'KeyW')).applyQuaternion(cam.quaternion);
    move.y += axis('KeyE', 'KeyQ');
    if (move.lengthSq()) cam.position.addScaledVector(move.normalize(), (keys.ShiftLeft || keys.ShiftRight ? 70 : 24) * dt);
    const c = $('canvas'), w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    const size = renderer.getSize(new THREE.Vector2());
    if (size.x !== w || size.y !== h) { renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
    renderer.render(scene, cam);
  }

  function controls() {
    const c = $('canvas');
    c.oncontextmenu = e => e.preventDefault();
    c.onpointerdown = e => { c.focus(); if (document.activeElement !== c) c.focus(); if (e.button === 0 && gizmo.object && gizmo.axis) return; c.setPointerCapture(e.pointerId); drag = { button: e.button, x: e.clientX, y: e.clientY, moved: 0 }; e.preventDefault(); };
    c.onpointermove = e => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
      if (drag.button === 1) cam.position.add(new THREE.Vector3(-dx * .06, dy * .06, 0).applyQuaternion(cam.quaternion));
      else if (drag.button === 2 || e.pointerType === 'touch') { yaw -= dx * .005; pitch = Math.max(-1.55, Math.min(1.55, pitch - dy * .005)); }
    };
    c.onpointerup = e => {
      if (drag && drag.button === 0 && drag.moved < 6) {
        const r = c.getBoundingClientRect(), ray = new THREE.Raycaster();
        ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), cam);
        const hit = ray.intersectObjects(parts)[0];
        select(hit && hit.object);
      }
      drag = null;
    };
    c.onpointercancel = () => { drag = null; };
    c.addEventListener('wheel', e => {
      e.preventDefault();
      const step = -Math.sign(e.deltaY) * 3;
      cam.position.add(new THREE.Vector3(0, 0, -step).applyQuaternion(cam.quaternion));
    }, { passive: false });
    addEventListener('keydown', e => {
      if (!frame || (e.target.tagName === 'INPUT' && e.target.type !== 'checkbox')) return;
      if (e.ctrlKey || e.metaKey) {
        const run = { KeyD: duplicate, KeyZ: undo, KeyS: () => api.onSave() }[e.code];
        if (run) { e.preventDefault(); run(); }
        return;
      }
      keys[e.code] = true;
      if (e.code === 'KeyF') focus();
      if (e.code === 'Delete' || e.code === 'Backspace') remove();
      const m = { Digit1: 'select', Digit2: 'translate', Digit3: 'scale', Digit4: 'rotate' }[e.code];
      if (m) setMode(m);
    });
    addEventListener('keyup', e => { keys[e.code] = false; });
    addEventListener('blur', () => { keys = {}; drag = null; });
  }

  const api = {
    onChange() {}, onSave() {},
    add, duplicate, remove, undo, change, setMode, setSnap, focus, home,
    select: i => select(parts[i]),
    mode: () => mode,
    list: () => parts.map(m => ({ name: m.name, selected: m === selected })),
    selected: () => selected && data(selected),
    parts: () => parts.map(data),
    dirty: () => !!frame && snapshot() !== saved,
    markSaved(list) { saved = JSON.stringify(list); api.onChange(); },
    open(project) {
      if (!renderer) {
        renderer = new THREE.WebGLRenderer({ canvas: $('canvas'), antialias: true });
        renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
        cam = new THREE.PerspectiveCamera(65, 1, .1, 1000);
        controls();
        gizmo = new THREE.TransformControls(cam, $('canvas'));
        gizmo.addEventListener('objectChange', () => outline.setFromObject(selected));
        gizmo.addEventListener('mouseUp', commit);
      }
      setSnap($('snap').checked); mode = 'select';
      cam.position.set(0, 0, 0); home(); cam.rotation.set(pitch, yaw, 0, 'YXZ'); cam.updateMatrixWorld();
      build(project); keys = {}; last = 0;
      frame = requestAnimationFrame(tick);
    },
    close() {
      if (!frame) return;
      cancelAnimationFrame(frame); frame = 0; keys = {};
      gizmo.detach(); scene.remove(gizmo);
      scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
    }
  };
  return api;
})();
