// Sky Obby. Needs three.min.js and avatar.js loaded first.
const Obby = (() => {
  const $ = id => document.getElementById(id);
  const HALF = .45, TALL = 1.7, SPEED = 7, JUMP = 11, GRAVITY = 30, STEP = 1 / 120;
  let renderer, scene, cam, model, solids, hazards, movers, spinners, checks, goal;
  let p, v, ground, coyote, buffer, stage, falls, time, won, running = false, frame, last, acc, clock;
  let pitch = .4, dist = 11; // camera angle up/down and zoom
  let yaw = 0, keys = {}, stick = { x: 0, y: 0 }, bestKey, onExit;
  let socket = null, others = new Map(), skew = null, sent = 0, retry, online = '';

  const mat = color => new THREE.MeshStandardMaterial({ color, roughness: .8 });
  function box(x, y, z, w, h, d, color) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
    m.position.set(x, y, z); scene.add(m);
    const b = { m, w: w / 2, h: h / 2, d: d / 2 };
    return b;
  }
  // y is the height of the top surface
  const floor = (x, y, z, w, d, color = '#f4f5f5') => { const b = box(x, y - .5, z, w, 1, d, color); solids.push(b); return b; };
  const lava = (x, y, z, w, h, d) => hazards.push(box(x, y, z, w, h, d, '#e5352b'));
  function check(x, y, z, w, d) {
    const b = floor(x, y, z, w, d, '#8a949c');
    checks.push({ b, spawn: new THREE.Vector3(x, y, z) });
  }

  function level() {
    solids = []; hazards = []; movers = []; spinners = []; checks = [];
    check(0, 0, 0, 8, 8);
    // 1: stepping stones
    [[0, -7.5], [2, -12.5], [-1, -17.5], [1, -22.5]].forEach(([x, z]) => floor(x, 0, z, 3, 3, '#38d6c4'));
    check(0, 0, -29, 6, 5);
    // 2: stairs
    for (let i = 1; i <= 5; i++) floor(i % 2 ? 1.5 : -1.5, i, -29 - i * 4.6, 3, 2.6, '#ffb020');
    check(0, 5, -58, 6, 5);
    // 3: hop the red bars
    floor(0, 5, -72, 5, 23, '#7b5cd6');
    [-65, -70, -75, -80].forEach(z => lava(0, 5.3, z, 5, .6, .7));
    check(0, 5, -86, 6, 5);
    // 4: moving platforms
    [[-93, 1.4, 0], [-100, 1.9, 2], [-107, 2.3, 4]].forEach(([z, speed, offset]) => {
      const b = floor(0, 5, z, 3.5, 3.5, '#2bb24c');
      movers.push({ b, speed, offset });
    });
    check(0, 5, -114, 6, 5);
    // 5: jump the spinners, then cross the beam
    [-124, -136].forEach((z, i) => {
      floor(0, 5, z, 10, 10, '#34a0e8');
      box(0, 5.6, z, .8, 1.2, .8, '#262b33');
      const bar = box(0, 5.45, z, 9, .5, .5, '#e5352b');
      spinners.push({ bar, speed: i ? -1.9 : 1.4 });
      if (!i) floor(0, 5, -130, 3, 2.2);
    });
    floor(0, 5, -148, 1.2, 12);
    goal = floor(0, 5, -158, 8, 8, '#ffd84d');
    box(-3.5, 7, -161, .3, 4, .3, '#262b33'); box(-2.4, 8.3, -161, 2, 1.2, .15, '#e8761c');
  }

  const overlaps = b => Math.abs(p.x - b.m.position.x) < HALF + b.w &&
    Math.abs(p.z - b.m.position.z) < HALF + b.d &&
    p.y < b.m.position.y + b.h && p.y + TALL > b.m.position.y - b.h;

  function move(axis, amount) {
    p[axis] += amount;
    for (const b of solids) {
      if (!overlaps(b)) continue;
      if (axis === 'y') {
        if (amount <= 0) { p.y = b.m.position.y + b.h; ground = b; } else p.y = b.m.position.y - b.h - TALL;
        v.y = 0;
      } else {
        const half = HALF + (axis === 'x' ? b.w : b.d);
        p[axis] = b.m.position[axis] - Math.sign(amount) * half;
      }
    }
  }

  function respawn() {
    p.copy(checks[stage].spawn); v.set(0, 0, 0); ground = null; coyote = buffer = 0; yaw = 0;
  }
  function restart() {
    stage = 0; falls = 0; time = 0; won = false;
    checks.forEach((c, i) => c.b.m.material.color.set(i ? '#8a949c' : '#2bb24c'));
    $('obbyWin').hidden = true; respawn(); hud();
  }
  const show = s => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
  const best = () => { try { return Number(localStorage.getItem(bestKey)) || 0; } catch (e) { return 0; } };
  function hud() {
    $('obbyInfo').textContent = `Stage ${Math.min(stage + 1, 5)}/5 · ${show(time)} · Falls ${falls}` + (best() ? ` · Best ${show(best())}` : '') + ` · ${online}`;
  }
  function win() {
    won = true;
    const old = best(), record = !old || time < old;
    if (record) try { localStorage.setItem(bestKey, time); } catch (e) {}
    $('obbyResult').textContent = `${show(time)} with ${falls} falls.` + (record ? ' New best time!' : '');
    $('obbyWin').hidden = false; hud();
  }

  function step() {
    clock += STEP;
    for (const m of movers) {
      const x = Math.sin(clock * m.speed + m.offset) * 3.5, dx = x - m.b.m.position.x;
      m.b.m.position.x = x;
      if (ground === m.b) p.x += dx;
    }
    for (const s of spinners) s.bar.m.rotation.y = clock * s.speed;
    if (won) return;
    time += STEP;

    // direction, relative to the camera
    let side = stick.x + (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
    let fwd = -stick.y + (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
    const len = Math.max(1, Math.hypot(side, fwd)); side /= len; fwd /= len;
    v.x = (side * Math.cos(yaw) - fwd * Math.sin(yaw)) * SPEED;
    v.z = (-side * Math.sin(yaw) - fwd * Math.cos(yaw)) * SPEED;

    coyote = ground ? .1 : coyote - STEP; buffer -= STEP;
    if (buffer > 0 && coyote > 0) { v.y = JUMP; buffer = coyote = 0; }
    v.y -= GRAVITY * STEP;
    move('x', v.x * STEP); move('z', v.z * STEP);
    ground = null; move('y', v.y * STEP);

    checks.forEach((c, i) => {
      if (ground === c.b && i > stage) { stage = i; c.b.m.material.color.set('#2bb24c'); }
    });
    const hit = hazards.some(overlaps) || spinners.some(({ bar }) => {
      if (p.y > bar.m.position.y + bar.h) return false;
      const a = bar.m.rotation.y, dx = p.x - bar.m.position.x, dz = p.z - bar.m.position.z;
      const along = dx * Math.cos(a) - dz * Math.sin(a), across = dx * Math.sin(a) + dz * Math.cos(a);
      return Math.abs(along) < bar.w + HALF * .7 && Math.abs(across) < bar.d + HALF * .7;
    });
    if (hit || p.y < checks[stage].spawn.y - 12) { falls++; respawn(); }
    else if (ground === goal) win();
  }

  // Other players
  function freeModel(m) {
    m.userData.shut.dispose();
    m.traverse(o => { if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } if (o.isMesh) o.geometry.dispose(); });
  }
  function nameTag(name) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 96;
    const x = c.getContext('2d');
    x.font = 'bold 56px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.lineWidth = 10; x.strokeStyle = '#000'; x.strokeText(name, 256, 48);
    x.fillStyle = '#fff'; x.fillText(name, 256, 48);
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c) }));
    tag.scale.set(8, 1.5, 1); tag.position.y = 5.8; // in avatar units
    return tag;
  }
  function addOther({ id, name, look }) {
    removeOther(id);
    const m = Avatar.build(look); m.scale.setScalar(.42); m.add(nameTag(name)); m.visible = false; scene.add(m);
    others.set(id, { m, to: null });
  }
  function removeOther(id) {
    const o = others.get(id);
    if (!o) return;
    scene.remove(o.m); freeModel(o.m); others.delete(id);
  }
  function count() { online = `${others.size + 1} playing`; }
  function connect() {
    online = 'Connecting…';
    const ws = socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?game=sky-obby&app=1`);
    ws.onmessage = e => {
      if (ws !== socket) return;
      const d = JSON.parse(e.data);
      // the server's clock keeps moving platforms in the same place for everyone
      if (d.t === 'welcome') { skew = d.now - Date.now(); d.players.forEach(addOther); }
      else if (d.t === 'join') addOther(d.player);
      else if (d.t === 'leave') removeOther(d.id);
      else if (d.t === 'state') d.players.forEach(([id, ...s]) => { const o = others.get(id); if (o) o.to = s; });
      count();
    };
    ws.onclose = e => {
      if (ws !== socket) return;
      [...others.keys()].forEach(removeOther);
      if (e.code === 4001) online = 'Signed in somewhere else';
      else if (e.code === 4002) online = 'Server full, playing solo';
      else { online = 'Reconnecting…'; retry = setTimeout(connect, 3000); }
    };
  }
  function disconnect() {
    clearTimeout(retry);
    const ws = socket; socket = null;
    if (ws) ws.close();
    [...others.keys()].forEach(removeOther);
    skew = null;
  }
  function share(ms) {
    if (ms - sent < 66 || !socket || socket.readyState !== 1) return;
    sent = ms;
    const moving = !won && Math.hypot(v.x, v.z) > .1;
    socket.send(JSON.stringify([+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2), +model.rotation.y.toFixed(2), moving ? 1 : 0, !ground && !won ? 1 : 0, stage]));
  }
  function drawOthers(dt) {
    const k = Math.min(1, dt * 14);
    others.forEach(o => {
      if (!o.to) return;
      const [x, y, z, r, moving, air] = o.to, at = o.m.position;
      if (!o.m.visible || Math.hypot(x - at.x, y - at.y, z - at.z) > 8) at.set(x, y, z);
      else { at.x += (x - at.x) * k; at.y += (y - at.y) * k; at.z += (z - at.z) * k; }
      o.m.visible = true; o.m.rotation.y = r;
      o.m.userData.walk(clock * 11, moving ? 1 : 0, !!air);
    });
  }

  function draw() {
    const moving = !won && Math.hypot(v.x, v.z) > .1;
    model.position.copy(p);
    if (moving) model.rotation.y = Math.atan2(v.x, v.z);
    model.userData.walk(clock * 11, moving ? 1 : 0, !ground && !won);
    const flat = Math.cos(pitch) * dist, eye = p.y + 1.4;
    const head = new THREE.Vector3(p.x, eye, p.z);
    cam.position.set(p.x + Math.sin(yaw) * flat, eye + Math.sin(pitch) * dist, p.z + Math.cos(yaw) * flat);
    // if a platform is in the way, move the camera in front of it
    const away = cam.position.clone().sub(head).normalize();
    const block = new THREE.Raycaster(head, away, 0, dist).intersectObjects(solids.map(s => s.m))[0];
    if (block) cam.position.copy(head).addScaledVector(away, Math.max(.3, block.distance - .3));
    cam.lookAt(head);
    // don't let a very close camera fill the screen with your own head
    model.visible = cam.position.distanceTo(head) > 1.8;
    renderer.render(scene, cam);
  }
  function tick(ms) {
    if (!running) return;
    frame = requestAnimationFrame(tick);
    const dt = Math.min(.1, (ms - (last || ms)) / 1000);
    acc += dt; last = ms;
    if (skew !== null) clock = (Date.now() + skew) / 1000 % 100000 - acc;
    while (acc >= STEP) { step(); acc -= STEP; }
    drawOthers(dt); draw(); share(ms); hud();
  }

  function resize() {
    if (!running) return;
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h); cam.aspect = w / h;
    cam.fov = w < h ? 75 : 60; cam.updateProjectionMatrix();
  }
  const release = () => { keys = {}; stick.x = stick.y = 0; $('obbyKnob').style.transform = ''; };

  function controls() {
    addEventListener('resize', resize);
    addEventListener('blur', release);
    addEventListener('keydown', e => {
      if (!running) return;
      if (e.code === 'Escape') return close();
      if (e.target.tagName === 'BUTTON' && (e.code === 'Space' || e.code === 'Enter')) e.target.blur();
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      if (e.code === 'Space' && !e.repeat) buffer = .12;
      keys[e.code] = true;
    });
    addEventListener('keyup', e => { keys[e.code] = false; });

    // drag anywhere on the world to turn the camera
    let look = null;
    const c = $('obbyCanvas');
    c.onpointerdown = e => { look = { id: e.pointerId, x: e.clientX, y: e.clientY }; c.setPointerCapture(e.pointerId); };
    c.onpointermove = e => {
      if (!look || look.id !== e.pointerId) return;
      yaw -= (e.clientX - look.x) * .008;
      pitch = Math.max(-.6, Math.min(1.45, pitch + (e.clientY - look.y) * .008));
      look.x = e.clientX; look.y = e.clientY;
    };
    c.oncontextmenu = e => e.preventDefault(); // so right-drag works too
    c.addEventListener('wheel', e => {
      e.preventDefault();
      const pixels = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      dist = Math.max(4, Math.min(30, dist * Math.exp(pixels * .0012)));
    }, { passive: false });
    c.onpointerup = c.onpointercancel = () => { look = null; };

    const pad = $('obbyStick'); let finger = null;
    const push = e => {
      const r = pad.getBoundingClientRect(), max = r.width / 2;
      let x = (e.clientX - r.left - max) / max, y = (e.clientY - r.top - max) / max;
      const n = Math.max(1, Math.hypot(x, y)); stick.x = x / n; stick.y = y / n;
      $('obbyKnob').style.transform = `translate(${stick.x * 34}px,${stick.y * 34}px)`;
    };
    pad.onpointerdown = e => { finger = e.pointerId; pad.setPointerCapture(finger); push(e); };
    pad.onpointermove = e => { if (e.pointerId === finger) push(e); };
    pad.onpointerup = pad.onpointercancel = () => { finger = null; release(); };
    $('obbyJump').onpointerdown = e => { e.preventDefault(); buffer = .12; };
    $('obbyExit').onclick = close;
    $('obbyDone').onclick = close;
    $('obbyAgain').onclick = restart;
  }

  function open(look, user, done) {
    onExit = done; bestKey = 'core-obby-best:' + user;
    if (!renderer) {
      try { renderer = new THREE.WebGLRenderer({ canvas: $('obbyCanvas'), antialias: true }); }
      catch (e) { return false; }
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      cam = new THREE.PerspectiveCamera(60, 1, .1, 200);
      controls();
    }
    scene = new THREE.Scene();
    scene.background = new THREE.Color('#8fd0f5');
    scene.fog = new THREE.Fog('#8fd0f5', 45, 110);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x555566, .85));
    const sun = new THREE.DirectionalLight(0xffffff, .55); sun.position.set(3, 6, 5); scene.add(sun);
    level();
    model = Avatar.build(look); model.scale.setScalar(.42); model.rotation.y = Math.PI; scene.add(model);
    p = new THREE.Vector3(); v = new THREE.Vector3();
    $('obby').hidden = false; running = true; release(); restart();
    model.rotation.y = Math.PI;
    pitch = .4; dist = 11; last = 0; acc = 0; clock = 0; sent = 0; connect(); resize(); frame = requestAnimationFrame(tick);
    return true;
  }
  function close() {
    if (!running) return;
    running = false; cancelAnimationFrame(frame); release(); disconnect(); $('obby').hidden = true;
    model.userData.shut.dispose();
    scene.traverse(o => { if (o.isMesh) { o.geometry.dispose(); if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
    onExit();
  }
  return { open, close };
})();
