// Sky Obby. Needs three.min.js and avatar.js loaded first.
const Obby = (() => {
  const $ = id => document.getElementById(id);
  const STEP = 1 / 120;
  // CoreX games use a bigger character (about 5 studs tall) than the built-in ones
  const SIZES = { small: { HALF: .45, TALL: 1.7, SPEED: 7, JUMP: 11, GRAVITY: 30, SCALE: .42 }, big: { HALF: 1, TALL: 4.9, SPEED: 16, JUMP: 35, GRAVITY: 80, SCALE: 1.2 } };
  let HALF, TALL, SPEED, JUMP, GRAVITY, SCALE, BIG = 1;
  let built = [], touching = new Set(), scripts = null, health = 100;
  let source = [], unit = 1; // the parts scripts were built from, and CoreX units per game unit
  let renderer, sun, level3 = null, floorY = -20, scene, cam, model, solids, hazards, movers, spinners, checks, goal;
  let p, v, ground, coyote, buffer, stage, falls, time, won, running = false, last, acc, clock;
  let allowLock = true; // players can turn shift lock off in the menu
  try { allowLock = localStorage.getItem('core-shiftlock') !== '0'; } catch (e) {}
  function lockSetting(on) {
    allowLock = on;
    try { localStorage.setItem('core-shiftlock', on ? '1' : '0'); } catch (e) {}
    if (!on) shiftLock(false);
    $('obbyShiftSetting').textContent = `Shift lock: ${on ? 'On' : 'Off'}`;
  }
  let game = 'sky-obby', walking = false, hp = 100, kills = 0, deaths = 0, swungAt = -9, myId = 0, note = '';
  const arena = () => game === 'sword-arena';
  const custom = () => !!level3; // a game made in CoreX

  // Collisions for any shape at any angle: the player is three balls stacked up,
  // pushed out of the triangles of nearby parts.
  const ball = new THREE.Vector3(), near = new THREE.Vector3(), push = new THREE.Vector3();
  function customLevel() {
    solids = []; hazards = []; movers = []; spinners = []; checks = []; built = []; touching = new Set();
    let spawn = new THREE.Vector3(0, 2, 0), lowest = 0;
    const inWorkspace = key => { for (let i = 0, f; i < 101 && (f = level3.parts.find(x => x.id === key)); i++) key = f.in; return !key || key === 'workspace'; };
    for (const d of level3.parts) {
      if (d.size && !inWorkspace(d.in)) continue;
      if (!d.size || d.shape === 'lighting' || /script$/.test(d.shape)) continue;
      const m = Parts.make(d); scene.add(m); m.updateMatrixWorld(true);
      const light = Parts.isLight(d.shape);
      const part = { m, id: built.length + 1, scripts: d.scripts || [], collide: !light && d.collide !== false, solid: !light, falls: !light && d.anchored === false, vy: 0, canTouch: d.canTouch !== false };
      built.push(part);
      if (light) continue; // you can walk through lights
      shape(part); solids.push(part);
      lowest = Math.min(lowest, part.box.min.y);
      if (d.shape === 'spawn') spawn = new THREE.Vector3(m.position.x, part.box.max.y + .05, m.position.z);
    }
    floorY = lowest - 30;
    checks.push({ b: null, spawn });
    goal = {};
  }
  function shape(part) {
    const m = part.m; m.updateMatrixWorld(true);
    const box = part.box = new THREE.Box3().setFromObject(m), half = box.getSize(new THREE.Vector3()).multiplyScalar(.5);
    const g = m.geometry, pos = g.attributes.position, index = g.index, tris = part.tris = [];
    const vert = i => new THREE.Vector3().fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(m.matrixWorld);
    for (let i = 0; i < (index ? index.count : pos.count); i += 3) tris.push(new THREE.Triangle(vert(i), vert(i + 1), vert(i + 2)));
    part.w = half.x; part.h = half.y; part.d = half.z;
  }

  // Scripts see and change the game only through these two functions
  const hex = c => '#' + c.getHexString();
  let guiEls = [];
  const scriptHost = {
    get(id, key) {
      if (id < 0) {
        const e = guiEls[-id - 1];
        if (!e) return [];
        if (key === 'Text') return [e.textContent];
        if (key === 'Visible') return [e.style.display !== 'none'];
        return (e.style.backgroundColor.match(/[\d.]+/g) || [0, 0, 0]).slice(0, 3).map(n => n / 255);
      }
      if (id === 0) {
        if (key === 'Name') return [me];
        if (key === 'Position') return [p.x * unit, (p.y + TALL / 2) * unit, p.z * unit];
        if (key === 'Gravity') return [GRAVITY * unit];
        if (key === 'CameraFieldOfView') return [view.fov];
        if (key === 'CameraMinZoomDistance') return [view.minZoom * unit];
        if (key === 'CameraMaxZoomDistance') return [view.maxZoom * unit];
        if (key === 'CameraMode') return [view.mode];
        return [key === 'Health' ? (dead ? 0 : health) : (key === 'WalkSpeed' ? SPEED : JUMP) * unit];
      }
      const part = built[id - 1], m = part && part.m;
      if (!m) return [];
      if (key === 'Position') return m.position.toArray().map(n => n * unit);
      if (key === 'Size') return m.scale.toArray().map(n => n * unit);
      if (key === 'Rotation') return [m.rotation.x, m.rotation.y, m.rotation.z].map(THREE.MathUtils.radToDeg);
      if (key === 'Color') return [m.material.color.r, m.material.color.g, m.material.color.b];
      if (key === 'Transparency') return [m.userData.transparency || 0];
      if (key === 'Reflectance') return [m.userData.reflectance || 0];
      if (key === 'CastShadow') return [m.userData.castShadow !== false];
      if (key === 'CanTouch') return [part.canTouch !== false];
      if (key === 'CanCollide') return [part.collide];
      if (key === 'Anchored') return [!part.falls];
      if (key === 'Material') return [m.userData.mat];
      if (key === 'Brightness') return [m.userData.brightness ?? 0];
      if (key === 'Range') return [m.userData.range ?? 0];
      if (key === 'Enabled') return [!!(m.userData.light && m.userData.light.visible)];
      return [];
    },
    set(id, key, values) {
      if (key === 'Stat') { if (stats.size < 4 || stats.has(values[0])) stats.set(String(values[0]).slice(0, 16), String(values[1]).slice(0, 16)); return; }
      if (id < 0) {
        const e = guiEls[-id - 1];
        if (!e) return;
        if (key === 'Text') e.textContent = String(values[0]).slice(0, 200);
        else if (key === 'Visible') e.style.display = values[0] ? 'flex' : 'none';
        else e.style.backgroundColor = `rgb(${values.slice(0, 3).map(n => Math.round((Number(n) || 0) * 255)).join()})`;
        return;
      }
      const num = (v, lo, hi) => Math.max(lo, Math.min(hi, Number(v) || 0));
      const three = (lo, hi) => values.slice(0, 3).map(v => num(v, lo, hi));
      const v0 = values[0];
      if (id === 0) {
        if (key === 'Health') { health = num(v0, 0, 100); if (health <= 0) die(); }
        else if (key === 'WalkSpeed') SPEED = num(v0, 0, 100) / unit;
        else if (key === 'JumpPower') JUMP = num(v0, 0, 150) / unit;
        else if (key === 'Gravity') GRAVITY = num(v0, 0, 500) / unit;
        else if (key === 'Position' && !dead) { p.fromArray(three(-4000, 4000)).divideScalar(unit); p.y -= TALL / 2; v.set(0, 0, 0); ground = null; focus = null; }
        return;
      }
      if (key.startsWith('Gui')) return gui(id, key, values);
      if (key === 'Sound') return Sound.play(String(v0));
      if (key === 'CameraFieldOfView') { view.fov = num(v0, 30, 110); return applyView(); }
      if (key === 'CameraMinZoomDistance') { view.minZoom = num(v0, 0, 200) / unit; return applyView(); }
      if (key === 'CameraMaxZoomDistance') { view.maxZoom = num(v0, 0, 200) / unit; return applyView(); }
      if (key === 'CameraMode') { const was = view.mode; view.mode = v0 === 'first' || v0 === 'LockFirstPerson' ? 'first' : 'classic'; if (was === 'first' && view.mode !== 'first') wanted = 11 * BIG; return applyView(); }
      if (key === 'Explode') return explode(new THREE.Vector3(...three(-4000, 4000)).divideScalar(unit), num(values[3], 1, 60) / unit);
      if (key === 'New' || key === 'Clone') {
        const from = key === 'Clone' && built[values[0] - 1];
        const m = Parts.make(from ? { ...source.find(d => d.name === from.m.name), name: from.m.name, shape: from.m.userData.shape, color: '#' + from.m.material.color.getHexString(),
          pos: from.m.position.toArray(), size: from.m.scale.toArray(), rot: [from.m.rotation.x, from.m.rotation.y, from.m.rotation.z].map(THREE.MathUtils.radToDeg), mat: from.m.userData.mat }
          : { name: 'Part', shape: 'block', color: '#a3a7b0', pos: [0, 10, 0], size: [4, 1, 2], rot: [0, 0, 0] });
        if (!from) { m.position.divideScalar(unit); m.scale.divideScalar(unit); }
        scene.add(m);
        const light = Parts.isLight(m.userData.shape);
        const made = built[id - 1] = { m, id, scripts: [], collide: from ? from.collide : true, solid: !light, falls: from ? from.falls : false, vy: 0 };
        if (!light) { shape(made); solids.push(made); }
        return;
      }
      const part = built[id - 1], m = part && part.m;
      if (!m) return;
      let moved = false;
      const before = m.position.clone();
      if (key === 'Light') return lamp(part, values);
      if (key === 'Effect') return effect(part, String(v0), !!values[1]);
      if (key === 'Shape') {
        const kind = { ball: 'ball', cylinder: 'cylinder', wedge: 'wedge', block: 'block' }[String(v0).toLowerCase()];
        if (!kind || kind === m.userData.shape || Parts.isLight(m.userData.shape)) return;
        const other = Parts.make({ name: m.name, shape: kind, color: '#ffffff', pos: [0, 0, 0], size: m.scale.toArray(), rot: [0, 0, 0] });
        m.geometry.dispose(); m.geometry = other.geometry; other.material.dispose(); m.userData.shape = kind; Parts.retile(m);
        if (part.solid) shape(part);
        return;
      }
      if (key === 'Destroy') { scene.remove(m); part.gone = true; solids = solids.filter(s => s !== part); if (ground === part) ground = null; }
      else if (key === 'Anchored') { part.falls = !v0 && part.solid; part.vy = 0; }
      else if (key === 'Position') { m.position.fromArray(three(-4000, 4000)).divideScalar(unit); moved = true; }
      else if (key === 'Size') { m.scale.fromArray(three(.1, 1024)).divideScalar(unit); Parts.retile(m); moved = true; }
      else if (key === 'Rotation') { m.rotation.set(...three(-36000, 36000).map(THREE.MathUtils.degToRad)); moved = true; }
      else if (key === 'Color') { m.material.color.setRGB(...three(0, 1)); Parts.glow(m); }
      else if (key === 'Transparency') { m.userData.transparency = num(v0, 0, 1); Parts.finish(m); }
      else if (key === 'Reflectance') { m.userData.reflectance = num(v0, 0, 1); Parts.setMaterial(m, m.userData.mat); Parts.retile(m); }
      else if (key === 'CastShadow') { m.userData.castShadow = !!v0; Parts.finish(m); }
      else if (key === 'CanTouch') part.canTouch = !!v0;
      else if (key === 'CanCollide') part.collide = !!v0;
      else if (key === 'Material' && Parts.MATERIALS.includes(v0)) Parts.setMaterial(m, v0);
      else if (key === 'Brightness') { m.userData.brightness = num(v0, 0, 10); Parts.glow(m); }
      else if (key === 'Range') { m.userData.range = num(v0, 1, 120); Parts.glow(m); }
      else if (key === 'Enabled' && m.userData.light) m.userData.light.visible = !!v0;
      if (moved && part.solid) {
        shape(part);
        if (ground === part) p.add(m.position.clone().sub(before)); // ride moving parts
      }
    },
    log(kind, text) {
      if (!level3 || !level3.test) return; // only the person testing sees script output
      const line = document.createElement('div'); line.className = kind; line.textContent = text; $('obbyLog').append(line);
      while ($('obbyLog').children.length > 8) $('obbyLog').firstChild.remove();
      if (window.parent !== window) window.parent.postMessage({ output: kind, text }, location.origin);
    }
  };
  // lights, fire, sparkles, smoke and explosions made by scripts
  let effects = [], flashes = [];
  function lamp(part, values) {
    const [kind, on, brightness, range, r, g, b] = values, m = part.m;
    let light = (part.lamps || (part.lamps = {}))[kind];
    if (!light) {
      if (!on || scene.children.reduce((n, o) => n + o.children.filter(c => c.isLight).length, 0) >= 16) return;
      light = part.lamps[kind] = kind === 'spotlight' ? new THREE.SpotLight(0xffffff, 1, 30, .6, .4, 1) : new THREE.PointLight(0xffffff, 1, 30, 1.3);
      m.add(light);
      if (kind === 'spotlight') { light.target.position.set(0, -2, 0); m.add(light.target); }
    }
    light.visible = !!on;
    light.intensity = Math.max(0, Math.min(10, Number(brightness) || 0)) * .7;
    light.distance = Math.max(1, Math.min(120, Number(range) || 1)) / unit;
    light.color.setRGB(Number(r) || 0, Number(g) || 0, Number(b) || 0);
  }
  const EFFECTS = { fire: { color: '#ff8a1f', size: .55, rise: 2.4, life: .8 }, smoke: { color: '#8d9096', size: .8, rise: 1.6, life: 1.6 }, sparkles: { color: '#fff7b0', size: .22, rise: .8, life: 1.1 } };
  function effect(part, kind, on) {
    const look = EFFECTS[kind];
    if (!look) return;
    const i = effects.findIndex(e => e.part === part && e.kind === kind);
    if (i >= 0 && !on) { const e = effects.splice(i, 1)[0]; scene.remove(e.points); e.points.geometry.dispose(); e.points.material.dispose(); }
    if (i >= 0 || !on || effects.length >= 20) return;
    const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(72), 3));
    const points = new THREE.Points(geometry, new THREE.PointsMaterial({ color: look.color, size: look.size * BIG, transparent: true, opacity: .8, depthWrite: false }));
    points.frustumCulled = false; scene.add(points);
    effects.push({ part, kind, look, points });
  }
  function explode(where, radius) {
    if (flashes.length >= 10) return;
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: '#ffb12e', transparent: true, depthWrite: false }));
    m.position.copy(where); scene.add(m); flashes.push({ m, radius, age: 0 });
    Sound.play('die');
    if (!dead && !won && where.distanceTo(p) < radius) die();
  }
  function animate(dt) {
    const t = performance.now() / 1000;
    for (const { part, look, points } of effects) {
      points.visible = !part.gone;
      const at = points.geometry.attributes.position, s = part.m.scale;
      for (let i = 0; i < at.count; i++) {
        const age = (t / look.life + i * .618) % 1, side = Math.sin(i * 12.9) * .5, back = Math.cos(i * 7.3) * .5;
        at.setXYZ(i, part.m.position.x + side * s.x * (1 - age * .5), part.m.position.y + s.y / 2 + age * look.rise * BIG, part.m.position.z + back * s.z * (1 - age * .5));
      }
      at.needsUpdate = true;
    }
    flashes = flashes.filter(f => {
      f.age += dt / .4;
      f.m.scale.setScalar(f.radius * Math.min(1, f.age + .2)); f.m.material.opacity = Math.max(0, 1 - f.age);
      if (f.age < 1 && f.m.parent === scene) return true;
      scene.remove(f.m); f.m.geometry.dispose(); f.m.material.dispose(); return false;
    });
  }
  const guis = new Map();
  function gui(id, key, v) {
    if (key === 'Gui') {
      const e = document.createElement(v[0] === 'TextButton' ? 'button' : 'div');
      e.style.cssText = 'position:fixed;left:0;top:0;width:200px;height:50px;z-index:20;border:0;background:#fff;color:#111;font:16px sans-serif;display:grid;place-items:center;overflow:hidden';
      e.onclick = () => { if (scripts) scripts.click(id); e.blur(); };
      ($('obbyLog').parentNode || document.body).append(e); guis.set(id, e); return;
    }
    const e = guis.get(id); if (!e) return;
    const n = v.map(Number), rgb = () => `rgb(${n.map(c => Math.round(c * 255))})`;
    if (key === 'GuiGone') { e.remove(); guis.delete(id); }
    else if (key === 'GuiText') e.textContent = String(v[0]).slice(0, 200);
    else if (key === 'GuiVisible') e.style.display = v[0] ? 'grid' : 'none';
    else if (key === 'GuiTextSize') e.style.fontSize = Math.min(100, n[0]) + 'px';
    else if (key === 'GuiBackgroundTransparency') e.style.background = n[0] >= 1 ? 'transparent' : e.style.backgroundColor;
    else if (key === 'GuiBackgroundColor3') e.style.backgroundColor = rgb();
    else if (key === 'GuiTextColor3') e.style.color = rgb();
    else { const [a, b] = key === 'GuiPosition' ? ['left', 'top'] : ['width', 'height']; e.style[a] = `calc(${n[0] * 100}% + ${n[1]}px)`; e.style[b] = `calc(${n[2] * 100}% + ${n[3]}px)`; }
  }
  function startScripts() {
    guis.forEach(e => e.remove()); guis.clear();
    scripts = null; stats.clear(); $('obbyLog').replaceChildren();
    let layer = document.getElementById('startLayer');
    if (!layer) { layer = document.createElement('div'); layer.id = 'startLayer'; layer.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:2'; $('obbyLog').parentNode.append(layer); }
    const ui = source.filter(d => ['frame', 'textlabel', 'textbutton'].includes(d.shape));
    guiEls = ui.map((d, i) => { const e = Parts.gui(d); e.onclick = () => { e.blur(); if (scripts) scripts.click(i + 1); }; return e; });
    layer.replaceChildren(...guiEls);
    const loose = source.filter(d => /script$/.test(d.shape)).map(d => ({ type: d.shape, name: d.name, source: d.source, in: d.in }));
    if (!loose.length && !built.some(b => b.scripts.length)) return;
    const list = built.map(b => ({ id: b.id, name: b.m.name, scripts: b.scripts }));
    try { scripts = Scripts.start(scriptHost, list, loose, ui, made); } catch (e) { scriptHost.log('error', 'Scripts could not start.'); }
  }

  // Unanchored parts drop until they land on a part that can be collided with
  function fall() {
    for (const s of solids) {
      if (!s.falls || s.gone || s.m.position.y < -500) continue;
      s.vy = Math.max(s.vy - GRAVITY * STEP, -90);
      let dy = s.vy * STEP;
      const a = s.box;
      for (const o of solids) {
        const b = o.box;
        if (o === s || o.gone || !o.collide || !s.collide || a.max.x <= b.min.x || a.min.x >= b.max.x || a.max.z <= b.min.z || a.min.z >= b.max.z) continue;
        if (a.min.y >= b.max.y - .05 && a.min.y + dy < b.max.y) { dy = b.max.y - a.min.y; s.vy = 0; }
      }
      if (!dy) continue;
      s.m.position.y += dy; shape(s);
      if (ground === s) p.y += dy;
    }
  }
  function collide() {
    ground = null;
    const now_ = new Set();
    for (let pass = 0; pass < 2; pass++) for (const s of solids) {
      const b = s.box;
      if (p.x + HALF < b.min.x || p.x - HALF > b.max.x || p.z + HALF < b.min.z || p.z - HALF > b.max.z || p.y + TALL < b.min.y || p.y - .06 * BIG > b.max.y) continue;
      for (const offset of [HALF, TALL / 2, TALL - HALF]) {
        ball.set(p.x, p.y + offset, p.z);
        for (const t of s.tris) {
          t.closestPointToPoint(ball, near);
          push.subVectors(ball, near);
          const far = push.length();
          if (far < HALF + .1 * BIG && s.canTouch !== false) now_.add(s);
          if (!s.collide) continue;
          // a touch below the feet still counts as standing
          if (offset === HALF && s.collide && far < HALF + .05 * BIG && push.y > far * .65 && v.y <= 0) ground = s;
          if (far >= HALF || far < 1e-6) continue;
          push.multiplyScalar((HALF - far) / far);
          const up = push.y / (HALF - far);
          if (up > .65) { p.y += (HALF - far) / up; ball.y += (HALF - far) / up; if (v.y < 0) v.y = 0; }
          else { p.add(push); ball.add(push); if (up < -.65 && v.y > 0) v.y = 0; }
        }
      }
    }
    if (scripts) for (const s of now_) if (!touching.has(s)) scripts.touch(s.id);
    touching = now_;
  }
  const now = () => performance.now() / 1000;

  // Tools work like a hotbar: press the number to hold one, click to use it.
  // To add a tool, list it here and give it to a game in LOADOUTS.
  const TOOLS = {
    sword: {
      name: 'Sword', icon: '🗡️', cooldown: .5, message: 'swing',
      build() {
        const g = new THREE.Group(), part = (w, h, d, col, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(col)); b.position.z = z; g.add(b); };
        part(.16, .16, .5, '#5b3a22', .05); part(.75, .2, .14, '#ffb020', .36); part(.22, .08, 2.1, '#dfe7ea', 1.45);
        g.position.set(0, -.65, .15);
        return g;
      },
      // arm angle: held out in front, or swinging from overhead downwards
      pose(t) { return t >= 0 && t < .35 ? -2.9 + 2.6 * (t / .35) ** 2 : -1.45; }
    }
  };
  const LOADOUTS = { 'sword-arena': ['sword'] };
  // a game made in CoreX gives you the Tools in its StarterPack
  let made = [];
  function starterPack() {
    const list = custom() ? level3.parts : [];
    made = list.filter(d => d.shape === 'tool' && d.in === 'starterpack').slice(0, 9);
    made.forEach(tool => {
      TOOLS[tool.id] = {
        name: tool.name, word: true, cooldown: .25,
        build() {
          const mine = list.filter(d => d.in === tool.id && d.size && !Parts.isLight(d.shape));
          const g = new THREE.Group(), handle = mine.find(d => d.name === 'Handle') || mine[0];
          for (const d of mine) {
            const m = Parts.make(d);
            m.position.fromArray(d.pos.map((n, i) => (n - handle.pos[i]) / SCALE)); m.scale.fromArray(d.size.map(n => n / SCALE));
            g.add(m);
          }
          g.position.set(0, -.65, .15);
          return g;
        },
        pose(t) { return t >= 0 && t < .25 ? -2.3 + .85 * (t / .25) : -1.45; }
      };
    });
  }
  const loadout = () => custom() ? made.map(t => t.id) : LOADOUTS[game] || [];
  const toolEvent = (slot, event) => { if (scripts && custom() && slot) scripts.tool(slot, event); };
  let held = 0; // 0 is empty hands, 1 is the first hotbar slot

  // every character gets the game's tools in its hand, hidden until held
  function giveTools(m) {
    m.userData.tools = loadout().map(id => { const t = TOOLS[id].build(); t.visible = false; m.userData.hand.add(t); return t; });
  }
  function holdPose(m, slot, usedAt) {
    (m.userData.tools || []).forEach((t, i) => { t.visible = i + 1 === slot; });
    const tool = TOOLS[loadout()[slot - 1]];
    if (tool) m.userData.swing(tool.pose(now() - usedAt));
  }
  function equip(slot) {
    if (!running || dead || menu || !loadout()[slot - 1]) return;
    toolEvent(held, 'Unequipped');
    held = held === slot ? 0 : slot;
    toolEvent(held, 'Equipped');
    hotbar();
  }
  function hotbar() {
    $('obbyHotbar').replaceChildren(...loadout().map((id, i) => {
      const b = document.createElement('button'), n = document.createElement('small'), label = document.createElement('span');
      n.textContent = i + 1; label.textContent = TOOLS[id].word ? TOOLS[id].name : TOOLS[id].icon; if (TOOLS[id].word) label.className = 'word';
      b.title = TOOLS[id].name; b.setAttribute('aria-label', TOOLS[id].name); b.setAttribute('aria-pressed', held === i + 1);
      b.append(n, label); b.onclick = () => { b.blur(); equip(i + 1); };
      return b;
    }));
    $('obbyAttack').hidden = !held;
  }
  function attack() {
    const tool = TOOLS[loadout()[held - 1]];
    if (!running || !tool || dead || menu || now() - swungAt < tool.cooldown) return;
    swungAt = now();
    Sound.play('swing');
    toolEvent(held, 'Activated');
    if (tool.message && socket && socket.readyState === 1) socket.send(JSON.stringify(tool.message));
  }
  function healthBar(o) {
    const c = o.bar.material.map.image, x = c.getContext('2d');
    x.fillStyle = '#000a'; x.fillRect(0, 0, 128, 16);
    x.fillStyle = o.hp > 50 ? '#2bb24c' : '#e5352b'; x.fillRect(2, 2, 124 * o.hp / 100, 12);
    o.bar.material.map.needsUpdate = true;
  }

  function arenaLevel() {
    solids = []; hazards = []; movers = []; spinners = []; checks = [];
    check(0, 0, 0, 36, 36);
    [[-9, -9], [9, 9], [-9, 9], [9, -9]].forEach(([x, z]) => floor(x, 1.5, z, 4, 4, '#8a6a4a'));
    floor(0, .8, 0, 6, 6, '#8a949c');
    goal = {}; // there is no finish line here
  }
  let focus = null, wanted = 11; // smoothed camera
  let debris = [], dead = 0, lock = false, menu = false, unlockedAt = 0, me = '';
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

  // The official account's published version of a built-in game. Parts behave by their name.
  function remixLevel(list) {
    solids = []; hazards = []; movers = []; spinners = []; checks = []; goal = {}; built = []; touching = new Set();
    source = list; unit = 2.3;
    const speeds = [[1.4, 0], [1.9, 2], [2.3, 4]];
    let moving = 0, turning = 0;
    const inWorkspace = key => { for (let i = 0, f; i < 101 && (f = list.find(x => x.id === key)); i++) key = f.in; return !key || key === 'workspace'; };
    for (const d of list) {
      if (!d.size || d.shape === 'lighting' || /script$/.test(d.shape) || Parts.isLight(d.shape) || !inWorkspace(d.in)) continue;
      // CoreX works bigger than these two games
      const small = { ...d, pos: d.pos.map(n => n / unit), size: d.size.map(n => n / unit) };
      const m = Parts.make(small); scene.add(m); m.updateMatrixWorld(true);
      const b = { m, w: small.size[0] / 2, h: small.size[1] / 2, d: small.size[2] / 2 };
      const kind = d.name.toLowerCase().replace(/[\s\d]+$/, '');
      const scripted = !!(d.scripts && d.scripts.length);
      const part = b.part = { m, b, kind, id: built.length + 1, scripts: d.scripts || [], collide: d.collide !== false, solid: true, falls: false, vy: 0, canTouch: d.canTouch !== false };
      built.push(part); shape(part);
      // a part without a script does what its name says
      if (kind === 'lava') { if (!scripted) hazards.push(b); }
      else if (kind === 'spinner') spinners.push({ bar: b, scripted, speed: turning++ % 2 ? -1.9 : 1.4 });
      else if (kind !== 'decoration') {
        solids.push(b);
        if (kind === 'mover') { const [speed, offset] = speeds[moving++ % 3]; if (!scripted) movers.push({ b, speed, offset, x: m.position.x }); }
        if (kind === 'finish') goal = b;
        if (kind === 'checkpoint' || d.shape === 'spawn') checks.push({ b, spawn: new THREE.Vector3(m.position.x, m.position.y + b.h, m.position.z) });
      }
    }
    if (!checks.length) checks.push({ b: null, spawn: new THREE.Vector3(0, 2, 0) });
  }
  // Touched, for scripts in the built-in games
  function touches() {
    const now_ = new Set();
    for (const s of built) {
      if (s.gone || s.kind === 'spinner' || !s.scripts.length || s.canTouch === false) continue;
      const b = s.b, at = b.m.position;
      if (Math.abs(p.x - at.x) < HALF + b.w + .06 && Math.abs(p.z - at.z) < HALF + b.d + .06 && p.y < at.y + b.h + .06 && p.y + TALL > at.y - b.h - .06) now_.add(s);
    }
    for (const s of now_) if (!touching.has(s) && !dead) scripts.touch(s.id);
    touching = now_;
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
      if (b.part && (b.part.gone || !b.part.collide)) continue;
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

  // Characters break into pieces when they die
  function shatter(m) {
    m.updateMatrixWorld(true);
    const [head, face] = m.children;
    m.children.forEach(part => {
      if (!part.isMesh || !part.visible || part === face) return;
      const bit = part.clone(part !== head);
      if (part === head) { const f = face.clone(); f.position.sub(head.position); bit.add(f); }
      part.matrixWorld.decompose(bit.position, bit.quaternion, bit.scale);
      scene.add(bit);
      const r = n => (Math.random() - .5) * n;
      debris.push({ bit, owner: m, age: 0, v: new THREE.Vector3(r(7) * BIG, (3 + Math.random() * 6) * BIG, r(7) * BIG), spin: new THREE.Vector3(r(12), r(12), r(12)) });
    });
  }
  function fly(dt) {
    debris = debris.filter(d => {
      d.age += dt; d.v.y -= GRAVITY * dt;
      const at = d.bit.position, before = at.y;
      at.addScaledVector(d.v, dt);
      for (const s of solids) {
        const top = s.m.position.y + s.h + .12;
        if (before >= top && at.y < top && Math.abs(at.x - s.m.position.x) < s.w && Math.abs(at.z - s.m.position.z) < s.d) {
          at.y = top; d.v.y *= -.35; d.v.x *= .7; d.v.z *= .7; d.spin.multiplyScalar(.6);
        }
      }
      d.bit.rotation.x += d.spin.x * dt; d.bit.rotation.y += d.spin.y * dt; d.bit.rotation.z += d.spin.z * dt;
      if (d.age < 1.6) return true;
      scene.remove(d.bit); return false;
    });
  }
  const sweep = owner => { debris = debris.filter(d => { if (d.owner !== owner) return true; scene.remove(d.bit); return false; }); };
  function die() {
    if (dead || won) return;
    if (arena()) { deaths++; hp = 0; dead = 3; } else { falls++; dead = 1.6; }
    toolEvent(held, 'Unequipped'); held = 0; hotbar(); shatter(model); model.visible = false; Sound.play('die');
    if (scripts) scripts.died();
  }
  // Standing still breathes and blinks; otherwise run or jump
  function pose(m, moving, air, offset) {
    const t = performance.now() / 1000 + offset;
    const u = m.userData;
    u.amount = (u.amount || 0) + ((moving ? 1 : 0) - (u.amount || 0)) * (moving ? .25 : .5);
    // arms and legs move into the jump over a few frames instead of jumping there
    const ms = performance.now(), dt = Math.min(.1, (ms - (u.posedAt || ms)) / 1000); u.posedAt = ms;
    u.air = (u.air || 0) + ((air ? 1 : 0) - (u.air || 0)) * (1 - Math.exp(-dt * (air ? 9 : 12)));
    u.walk(clock * 11, u.amount, u.air);
    if (u.amount < .05 && u.air < .02 && !air) u.idle(t); else m.userData.blink(t % 3.6 > 3.45);
  }

  // Shift lock: the mouse turns the camera and your character faces the same way
  const unlock = () => { if (document.pointerLockElement) document.exitPointerLock(); };
  function grab() {
    const c = $('obbyCanvas');
    if (!(lock || first()) || menu || won || !c.requestPointerLock) return;
    try { const r = c.requestPointerLock(); if (r) r.catch(() => {}); } catch (e) {}
  }
  function shiftLock(on) {
    on = on && allowLock;
    lock = on; $('obbyAim').hidden = !on;    if (on) grab(); else unlock();
  }
  function turn(dx, dy) {
    yaw -= dx * .006;
    pitch = Math.max(first() ? -1.45 : -.6, Math.min(1.45, pitch + dy * .006));
  }

  // Esc menu. The game keeps running because other players are in it.
  function showMenu(on) {
    menu = on; $('obbyMenu').hidden = !on; release(); buffer = 0;
    if (on) { unlock(); list(); $('obbyResume').focus(); } else { document.activeElement.blur(); grab(); }
  }
  const stats = new Map(); // leaderstats made by this game's scripts, for you
  const asked = new Set();
  function players() {
    return [{ name: me, you: true, stage, kills }, ...[...others].map(([id, o]) => ({ id, name: o.name.replace(' ✔', ''), shown: o.name, stage: o.to ? o.to[6] : 0, kills: o.kills }))];
  }
  // the player list in the corner, with whatever stats this game has
  function board() {
    const columns = custom() ? [...stats.keys()] : [arena() ? 'KOs' : 'Stage'];
    const rows = players().map(x => [x.shown || x.name, ...columns.map(c => custom() ? (x.you ? stats.get(c) : '-') : arena() ? x.kills || 0 : Math.min(x.stage + 1, 5))]);
    const html = JSON.stringify([columns, rows]), box = $('obbyBoard');
    if (box.dataset.rows === html) return;
    box.dataset.rows = html;
    box.replaceChildren(...[['Players', ...columns], ...rows].map((cells, i) => {
      const tr = document.createElement('tr');
      tr.append(...cells.map(text => { const c = document.createElement(i ? 'td' : 'th'); c.textContent = text; return c; }));
      return tr;
    }));
  }
  function list() {
    const rows = players(), box = $('obbyPlayers'), key = JSON.stringify([rows.map(x => [x.name, Social.isMuted(x.id)]), [...asked]]);
    if (box.dataset.rows === key) return;
    box.dataset.rows = key;
    box.replaceChildren(...rows.map(x => {
      const li = document.createElement('li'), a = document.createElement('span');
      a.textContent = x.you ? x.name + ' (you)' : x.shown;
      const face = document.createElement('i'); face.textContent = x.name[0].toUpperCase(); li.append(face, a);
      if (!x.you) {
        const flag = document.createElement('button'); flag.textContent = '⚑'; flag.title = 'Report ' + x.name; flag.setAttribute('aria-label', flag.title);
        flag.onclick = () => { tab('report'); $('repWho').value = x.name; };
        li.append(flag);
        const add = document.createElement('button');
        add.textContent = asked.has(x.name) ? 'Sent' : 'Add friend'; add.disabled = asked.has(x.name);
        add.onclick = async () => {
          const r = await fetch('/api/friends/' + encodeURIComponent(x.name), { method: 'POST' }).catch(() => null);
          if (r && r.ok) { asked.add(x.name); list(); } else add.textContent = 'Could not add';
        };
        li.append(add);
        const mute = document.createElement('button'); mute.textContent = Social.isMuted(x.id) ? 'Unmute' : 'Mute';
        mute.title = 'Hide this player\'s chat and voice';
        mute.onclick = () => { Social.toggleMute(x.id); list(); };
        li.append(mute);
      }
      return li;
    }));
  }
  function tab(name) {
    for (const [key, id] of [['people', 'obbyPlayers'], ['settings', 'obbySettings'], ['report', 'obbyReport'], ['help', 'obbyHelp']]) $(id).hidden = name !== key;
    if (name === 'report') {
      $('repStatus').textContent = '';
      $('repWho').replaceChildren(...players().filter(x => !x.you).map(x => new Option(x.name, x.name)), new Option('This game', ''));
    }
    document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tab === name));
  }

  async function report() {
    $('repSend').disabled = true;
    try {
      await api('/api/reports', 'POST', { target: $('repWho').value, reason: $('repWhy').value, note: $('repNote').value, game: custom() ? level3.name : game });
      $('repNote').value = ''; $('repStatus').textContent = 'Report sent. An admin will look at it.';
    } catch (e) { $('repStatus').textContent = e.message; }
    $('repSend').disabled = false;
  }

  function respawn() {
    dead = 0; focus = null; sweep(model); model.visible = true;
    health = 100; if (custom()) ({ SPEED, JUMP } = SIZES.big);
    p.copy(checks[stage].spawn);
    if (arena()) { hp = 100; const a = Math.random() * Math.PI * 2; p.x += Math.sin(a) * 14; p.z += Math.cos(a) * 14; }
    v.set(0, 0, 0); ground = null; coyote = buffer = 0; yaw = arena() ? Math.atan2(p.x, p.z) : 0;
  }
  function restart() {
    stage = 0; falls = 0; time = 0; won = false;
    checks.forEach((c, i) => c.b && c.b.m.material.color.set(i ? '#8a949c' : arena() ? '#6fae5a' : '#2bb24c'));
    $('obbyWin').hidden = true; respawn(); hud();
  }
  const show = s => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
  const best = () => { try { return Number(localStorage.getItem(bestKey)) || 0; } catch (e) { return 0; } };
  function hud() {
    $('obbyInfo').textContent = arena() && !custom() ? `Health ${hp}` + (note ? ` · ${note}` : '') : '';
    board();
  }
  function win() {
    won = true; unlock();
    const old = best(), record = !old || time < old;
    if (record) try { localStorage.setItem(bestKey, time); } catch (e) {}
    $('obbyResult').textContent = `${show(time)} with ${falls} falls.` + (record ? ' New best time!' : '');
    $('obbyWin').hidden = false; hud(); Sound.play('win');
  }

  function step() {
    clock += STEP;
    for (const m of movers) {
      const x = (m.x || 0) + Math.sin(clock * m.speed + m.offset) * 3.5, dx = x - m.b.m.position.x;
      m.b.m.position.x = x;
      if (ground === m.b) p.x += dx;
    }
    for (const s of spinners) if (!s.scripted) s.bar.m.rotation.y = clock * s.speed;
    if (won) return;
    time += STEP;
    if (dead) { dead -= STEP; if (dead <= 0) respawn(); return; }

    // direction, relative to the camera
    let side = stick.x + (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
    let fwd = -stick.y + (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
    const len = Math.max(1, Math.hypot(side, fwd)); side /= len; fwd /= len;
    // speed up and slow down over a moment instead of instantly
    walking = !!(side || fwd);
    const ease = Math.min(1, STEP * (ground ? (walking ? 11 : 28) : 7));
    v.x += ((side * Math.cos(yaw) - fwd * Math.sin(yaw)) * SPEED - v.x) * ease;
    v.z += ((-side * Math.sin(yaw) - fwd * Math.cos(yaw)) * SPEED - v.z) * ease;

    coyote = ground ? .1 : coyote - STEP; buffer -= STEP;
    if (buffer > 0 && coyote > 0) { v.y = JUMP; buffer = coyote = 0; Sound.play('jump'); }
    v.y -= GRAVITY * STEP;
    if (custom()) {
      if (scripts) { scripts.frame(STEP); if (dead) return; }
      fall();
      v.y = Math.max(v.y, -90);
      p.addScaledVector(v, STEP); collide();
    } else {
      if (scripts) {
        // ride along on a platform a script is moving
        const on = ground && ground.m, was = on && on.position.clone();
        scripts.frame(STEP); if (dead) return;
        if (on) p.add(on.position.clone().sub(was));
      }
      move('x', v.x * STEP); move('z', v.z * STEP);
      ground = null; move('y', v.y * STEP);
      if (scripts) { touches(); if (dead) return; }
    }

    checks.forEach((c, i) => {
      if (ground === c.b && i > stage) { stage = i; c.b.m.material.color.set('#2bb24c'); Sound.play('checkpoint'); }
    });
    const hit = hazards.some(overlaps) || spinners.some(({ bar }) => {
      if (p.y > bar.m.position.y + bar.h) return false;
      const a = bar.m.rotation.y, dx = p.x - bar.m.position.x, dz = p.z - bar.m.position.z;
      const along = dx * Math.cos(a) - dz * Math.sin(a), across = dx * Math.sin(a) + dz * Math.cos(a);
      return !(bar.part && bar.part.gone) && Math.abs(along) < bar.w + HALF * .7 && Math.abs(across) < bar.d + HALF * .7;
    });
    if (hit || p.y < (custom() ? floorY : checks[stage].spawn.y - 8)) die();
    else if (ground === goal) win();
  }

  // Other players
  function freeModel(m) {
    m.userData.shut.dispose();
    m.traverse(o => { if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } if (o.isMesh) o.geometry.dispose(); });
  }
  function nameTag(name, verified) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 96;
    const x = c.getContext('2d');
    x.font = 'bold 56px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.lineWidth = 10; x.strokeStyle = '#000'; x.strokeText(name, 256, 48);
    x.fillStyle = '#fff'; x.fillText(name, 256, 48);
    if (verified) {
      const at = Math.min(478, 256 + x.measureText(name).width / 2 + 36);
      x.fillStyle = '#1d8cf8'; x.beginPath(); x.arc(at, 48, 26, 0, 7); x.fill();
      x.strokeStyle = '#fff'; x.lineWidth = 7; x.beginPath(); x.moveTo(at - 12, 49); x.lineTo(at - 3, 58); x.lineTo(at + 13, 38); x.stroke();
    }
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c) }));
    tag.scale.set(8, 1.5, 1); tag.position.y = 5.8; // in avatar units
    return tag;
  }
  function addOther({ id, name, look, verified }) {
    removeOther(id);
    const m = Avatar.build({ ...look, gear: null }); m.scale.setScalar(SCALE); m.add(nameTag(name, verified)); m.visible = false; scene.add(m);
    giveTools(m);
    Light.mark(m);
    const o = { kills: 0, hp: 100, swungAt: -9 };
    if (arena()) {
      const c = document.createElement('canvas'); c.width = 128; c.height = 16;
      o.bar = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c) }));
      o.bar.scale.set(3, .38, 1); o.bar.position.y = 4.8; m.add(o.bar);
    }
    others.set(id, { ...o, m, name: verified ? name + ' ✔' : name, to: null, dead: false, offset: id % 7 });
    if (arena()) healthBar(others.get(id));
  }
  function removeOther(id) {
    const o = others.get(id);
    if (!o) return;
    sweep(o.m); scene.remove(o.m); freeModel(o.m); others.delete(id);
  }
  function count() { online = `${others.size + 1} playing`; }
  function connect() {
    if (level3 && level3.test) { online = 'Test mode'; return; }
    online = 'Connecting…';
    const ws = socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?game=${game}&app=1`);
    ws.onmessage = e => {
      if (ws !== socket) return;
      const d = JSON.parse(e.data);
      Social.message(d);
      // the server's clock keeps moving platforms in the same place for everyone
      if (d.t === 'welcome') { skew = d.now - Date.now(); myId = d.you; d.players.forEach(addOther); }
      else if (d.t === 'swing') { const o = others.get(d.id); if (o) o.swungAt = now(); }
      else if (d.t === 'hp') {
        const o = others.get(d.id);
        if (d.id === myId) hp = d.hp; else if (o) { o.hp = d.hp; healthBar(o); }
      }
      else if (d.t === 'ko') {
        const name = id => id === myId ? 'You' : (others.get(id) || {}).name || 'Someone';
        if (d.by === myId) kills = d.kills; else if (others.has(d.by)) others.get(d.by).kills = d.kills;
        if (d.by) { note = `${name(d.by)} KO'd ${name(d.id).replace('You', 'you')}`; setTimeout(() => { note = ''; }, 3000); }
        if (d.id === myId) die();
      }
      else if (d.t === 'join') addOther(d.player);
      else if (d.t === 'leave') removeOther(d.id);
      else if (d.t === 'state') d.players.forEach(([id, ...s]) => { const o = others.get(id); if (o) o.to = s; });
      count();
    };
    ws.onclose = e => {
      if (ws !== socket) return;
      [...others.keys()].forEach(removeOther); Social.lost();
      if (e.code === 4001) online = 'Signed in somewhere else';
      else if (e.code === 4003) online = 'This game was unpublished';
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
    const moving = !won && !dead && walking;
    socket.send(JSON.stringify([+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2), +model.rotation.y.toFixed(2), moving ? 1 : 0, dead ? 2 : !ground && !won ? 1 : 0, stage, held]));
  }
  function drawOthers(dt) {
    const k = Math.min(1, dt * 14);
    others.forEach(o => {
      if (!o.to) return;
      const [x, y, z, r, moving, air] = o.to, at = o.m.position;
      if (air === 2) { // they died
        if (!o.dead) { o.dead = true; shatter(o.m); o.m.visible = false; }
        return;
      }
      o.dead = false;
      if (!o.m.visible || Math.hypot(x - at.x, y - at.y, z - at.z) > 8 * BIG) at.set(x, y, z);
      else { at.x += (x - at.x) * k; at.y += (y - at.y) * k; at.z += (z - at.z) * k; }
      o.m.visible = true; o.m.rotation.y = r;
      pose(o.m, !!moving, !!air, o.offset);
      holdPose(o.m, o.to[7], o.swungAt);
    });
  }

  const before = new THREE.Vector3(), at = new THREE.Vector3();
  // the game's camera settings, from CoreX; scripts can change them
  let view = { fov: 60, minZoom: 0, maxZoom: 70, mode: 'classic' };
  const closest = () => Math.max(4 * BIG, view.minZoom), farthest = () => Math.max(closest(), view.maxZoom);
  function applyView() {
    cam.fov = innerWidth < innerHeight ? Math.min(110, view.fov + 15) : view.fov; cam.updateProjectionMatrix();
    if (view.mode === 'first') wanted = dist = 0;
    else if (wanted || view.minZoom > 0) wanted = Math.max(closest(), Math.min(farthest(), wanted || closest()));
  }
  // Graphics: [sharpness, shadow detail]
  const GRAPHICS = { low: [.7, 0], medium: [1, 1024], high: [2, 2048] };
  // a standalone headset is much slower than a PC, so it starts on Low
  let graphics = /OculusBrowser|Quest/.test(navigator.userAgent) ? 'low' : 'high';
  try { graphics = GRAPHICS[localStorage.getItem('core-graphics')] ? localStorage.getItem('core-graphics') : graphics; } catch (e) {}
  function applyGraphics() {
    const [sharp, shadow] = GRAPHICS[graphics];
    if (VR.on()) return sun.shadows(shadow);
    renderer.setPixelRatio(graphics === 'low' ? sharp : Math.min(devicePixelRatio, sharp));
    renderer.setSize(innerWidth, innerHeight);
    sun.shadows(shadow);
  }
  $('graphics').value = graphics;
  $('graphics').onchange = () => { graphics = $('graphics').value; try { localStorage.setItem('core-graphics', graphics); } catch (e) {} if (running) applyGraphics(); };
  // zoomed all the way in: you see through your character's eyes
  const first = () => wanted === 0;
  let viewTool = null, viewSlot = 0;
  function holdInView() {
    const slot = first() && !dead ? held : 0;
    if (viewTool && (slot !== viewSlot || viewTool.parent !== scene)) { scene.remove(viewTool); viewTool = null; }
    viewSlot = slot;
    const tool = TOOLS[loadout()[slot - 1]];
    if (!tool) return;
    if (!viewTool) { viewTool = tool.build(); scene.add(viewTool); }
    cam.updateMatrixWorld();
    viewTool.scale.setScalar(SCALE * .6);
    viewTool.position.set(.8, -.7, -1.5).multiplyScalar(SCALE / .42).applyMatrix4(cam.matrixWorld);
    viewTool.quaternion.copy(cam.quaternion);
    viewTool.rotateY(Math.PI); viewTool.rotateX(tool.pose(now() - swungAt) + 1.1);
  }
  // in a headset the view follows your head, and the character faces where you look
  let skin = '#f2c14e';
  function enterVR() {
    VR.enter({ renderer, scene, cam, skin,
      sharpness: () => GRAPHICS[graphics][0] > 1 ? 1 : GRAPHICS[graphics][0],
      heading: () => yaw,
      entered() { showMenu(false); shiftLock(false); },
      exited() { pitch = .4; dist = wanted = closest(); if (running) { resize(); applyView(); applyGraphics(); } },
      jump() { if (won) { restart(); } else buffer = .12; },
      use: attack,
      nextTool() { const n = loadout().length; if (n) equip(held >= n ? held : held + 1); }
    }).catch(() => { $('obbyVR').textContent = "VR didn't start. Try again."; });
  }
  function drawVR(moving) {
    const slot = dead ? 0 : held, tool = TOOLS[loadout()[slot - 1]];
    yaw = VR.place(at, TALL * .88, TALL / 1.7, tool ? slot : 0, tool && tool.build, SCALE * .7);
    model.rotation.y = yaw + Math.PI;
    pose(model, moving, !ground && !won, 0);
    sun.follow(p);
    model.visible = false; $('obbyAim').hidden = true;
    renderer.render(scene, cam);
  }
  function draw() {
    const moving = !won && !dead && walking;
    at.copy(p);
    if (!dead && !won && before.distanceToSquared(p) < 4 * BIG * BIG) at.lerpVectors(before, p, Math.min(1, acc / STEP));
    model.position.copy(at);
    if (VR.on()) return drawVR(moving);
    // turn smoothly toward where you're heading
    const face = (lock || first()) && !won ? yaw + Math.PI : moving ? Math.atan2(v.x, v.z) : model.rotation.y;
    model.rotation.y += Math.atan2(Math.sin(face - model.rotation.y), Math.cos(face - model.rotation.y)) * .25;
    dist += (wanted - dist) * .2;
    pose(model, moving, !ground && !won, 0);
    holdPose(model, held, swungAt);
    const flat = Math.cos(pitch) * dist, eye = at.y + 1.4 * BIG * (BIG > 1 ? 1.2 : 1);
    // shift lock looks over the right shoulder
    const side = lock ? BIG : 0;
    const goalHead = new THREE.Vector3(at.x + Math.cos(yaw) * side, eye, at.z - Math.sin(yaw) * side);
    focus = focus ? focus.lerp(goalHead, .35) : goalHead;
    const head = focus.clone();
    cam.position.set(head.x + Math.sin(yaw) * flat, head.y + Math.sin(pitch) * dist, head.z + Math.cos(yaw) * flat);
    // if a platform is in the way, move the camera in front of it
    const away = cam.position.clone().sub(head).normalize();
    const block = new THREE.Raycaster(head, away, 0, dist).intersectObjects(solids.map(s => s.m))[0];
    if (block) cam.position.copy(head).addScaledVector(away, Math.max(.3, block.distance - .3));
    cam.lookAt(head);
    if (first() && !dead) {
      cam.position.set(at.x, at.y + TALL * .88, at.z);
      cam.lookAt(cam.position.x - Math.sin(yaw) * Math.cos(pitch), cam.position.y - Math.sin(pitch), cam.position.z - Math.cos(yaw) * Math.cos(pitch));
    }
    sun.follow(p);
    // don't let a very close camera fill the screen with your own head
    model.visible = !dead && !first() && cam.position.distanceTo(head) > 1.8 * BIG;
    $('obbyAim').hidden = !(lock || first());
    holdInView();
    renderer.render(scene, cam);
  }
  function tick(ms) {
    if (!running) return;
    VR.read(stick);
    const dt = Math.min(.1, (ms - (last || ms)) / 1000);
    acc += dt; last = ms;
    if (skew !== null) clock = (Date.now() + skew) / 1000 % 100000 - acc;
    while (acc >= STEP) { before.copy(p); step(); acc -= STEP; }
    drawOthers(dt); fly(dt); animate(dt); draw(); Social.frame(cam, model, others, 6 * BIG, 45 * BIG); share(ms); hud(); if (menu) list();
  }

  function resize() {
    if (!running || VR.on()) return;
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h); cam.aspect = w / h;
    cam.fov = w < h ? Math.min(110, view.fov + 15) : view.fov; cam.updateProjectionMatrix();
  }
  const release = () => { keys = {}; stick.x = stick.y = 0; $('obbyKnob').style.transform = ''; };

  // Roblox's names for keys, for UserInputService
  const keyName = code => code.replace(/^Key/, '').replace(/^Digit(\d)$/, (all, n) => ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'][n]).replace(/^Shift(Left|Right)$/, '$1Shift').replace(/^Arrow(\w+)$/, '$1');
  function controls() {
    addEventListener('resize', resize);
    addEventListener('blur', release);
    // typing in chat must not move your player
    $('chatForm').onsubmit = e => { e.preventDefault(); Social.submit(); $('chatText').blur(); grab(); };
    $('chatText').onfocus = () => { release(); unlock(); };
    $('obbyListButton').onclick = () => { $('obbyListButton').blur(); const b = $('obbyBoard'); b.hidden = !b.hidden; $('obbyListButton').setAttribute('aria-pressed', !b.hidden); };
    $('obbyCanvas').addEventListener('pointerdown', () => { if (document.activeElement === $('chatText')) $('chatText').blur(); });
    addEventListener('keydown', e => {
      if (!running) return;
      if (e.target.id === 'chatText') { if (e.code === 'Escape') { e.preventDefault(); e.target.blur(); } return; }
      if ((e.code === 'Slash' || e.key === '/') && !menu && !(level3 && level3.test)) { e.preventDefault(); return Social.open(); }
      if (e.code === 'Escape') {
        e.preventDefault();
        if (!e.repeat && performance.now() - unlockedAt > 300) showMenu(!menu);
        return;
      }
      if (menu) {
        if (['TEXTAREA', 'SELECT', 'INPUT'].includes(e.target.tagName)) return;
        const key = { KeyL: 'obbyLeave', KeyR: 'obbyReset' }[e.code];
        if (key && !e.repeat) $(key).click();
        return;
      }
      if (e.code === 'KeyF' && !e.repeat) return attack();
      const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
      if (digit && !e.repeat) return equip(Number(digit[1]));
      if (e.code.startsWith('Shift') && !e.repeat) return shiftLock(!lock);
      if (e.target.tagName === 'BUTTON' && (e.code === 'Space' || e.code === 'Enter')) e.target.blur();
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      if (e.code === 'Space' && !e.repeat) buffer = .12;
      keys[e.code] = true;
      if (scripts && !e.repeat) scripts.key(keyName(e.code), true);
    });
    addEventListener('keyup', e => { keys[e.code] = false; if (running && scripts) scripts.key(keyName(e.code), false); });

    document.addEventListener('pointerlockchange', () => {
      // Esc frees the mouse before the page sees the key, so open the menu here
      if (running && (lock || first()) && !menu && !won && !document.pointerLockElement && document.activeElement !== $('chatText')) { unlockedAt = performance.now(); showMenu(true); }
    });
    addEventListener('mousemove', e => { if (running && !menu && document.pointerLockElement) turn(e.movementX, e.movementY); });
    $('obbyMenuButton').onclick = () => showMenu(!menu);
    document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => tab(b.dataset.tab));
    $('repSend').onclick = report;
    $('obbyShiftSetting').onclick = () => lockSetting(!allowLock);
    $('obbyResume').onclick = () => showMenu(false);
    $('obbyReset').onclick = () => { showMenu(false); die(); };
    $('obbyLeave').onclick = close;
    $('obbyVR').onclick = () => { $('obbyVR').blur(); enterVR(); };
    // drag anywhere on the world to turn the camera
    let look = null;
    const c = $('obbyCanvas');
    c.onpointerdown = e => { if (document.pointerLockElement && e.button === 0) attack(); grab(); look = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, click: e.button === 0 && !document.pointerLockElement }; c.setPointerCapture(e.pointerId); };
    c.onpointermove = e => {
      if (!look || look.id !== e.pointerId || document.pointerLockElement) return;
      turn((e.clientX - look.x) * 1.3, (e.clientY - look.y) * 1.3);
      look.x = e.clientX; look.y = e.clientY;
    };
    c.oncontextmenu = e => e.preventDefault(); // so right-drag works too
    c.addEventListener('wheel', e => {
      e.preventDefault();
      const pixels = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      if (view.mode === 'first') return;
      if (first()) {
        if (pixels > 0) { wanted = closest(); pitch = Math.max(-.6, pitch); if (!lock) unlock(); }
        return;
      }
      const next = Math.min(farthest(), wanted * Math.exp(pixels * .0012));
      if (next >= closest()) wanted = next;
      else if (view.minZoom > 0) wanted = closest();
      else { wanted = dist = 0; grab(); } // the next click locks the mouse if the browser asks for one
    }, { passive: false });
    c.onpointerup = e => { if (look && look.click && Math.hypot(e.clientX - look.sx, e.clientY - look.sy) < 8) attack(); look = null; };
    c.onpointercancel = () => { look = null; };
    $('obbyAttack').onpointerdown = e => { e.preventDefault(); attack(); };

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
    $('obbyDone').onclick = close;
    $('obbyAgain').onclick = () => { restart(); grab(); };
  }

  function open(look, user, done, which, custom3, remix) {
    level3 = custom3 || null;
    game = which || 'sky-obby'; kills = deaths = 0; hp = 100; note = ''; swungAt = -9; walking = false;
    onExit = done; bestKey = 'core-obby-best:' + user; me = user; debris = [];
    if (!renderer) {
      try { renderer = new THREE.WebGLRenderer({ canvas: $('obbyCanvas'), antialias: true }); }
      catch (e) { return false; }
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      cam = new THREE.PerspectiveCamera(60, 1, .1, 200);
      controls();
    }
    scene = new THREE.Scene(); effects = []; flashes = []; viewTool = null;
    if (sun) sun.dispose();
    sun = Light.apply(renderer, scene, custom() && level3.parts.some(d => d.shape === 'lighting' && d.mat === 'night'));
    const size = SIZES[custom() ? 'big' : 'small'];
    ({ HALF, TALL, SPEED, JUMP, GRAVITY, SCALE } = size); BIG = custom() ? 2.3 : 1;
    cam.far = custom() ? 1200 : 200;
    held = 0;
    starterPack(); hotbar();
    source = level3 ? level3.parts : []; unit = 1; built = [];
    if (custom()) customLevel(); else if (remix) remixLevel(remix); else if (arena()) arenaLevel(); else level();
    model = Avatar.build({ ...look, gear: null }); model.scale.setScalar(SCALE); giveTools(model); model.rotation.y = Math.PI; scene.add(model);
    Light.mark(scene);
    p = new THREE.Vector3(); v = new THREE.Vector3();
    $('obby').hidden = false; running = true; shiftLock(false); lockSetting(allowLock); tab('people'); showMenu(false); restart();
    model.rotation.y = Math.PI;
    if (custom() || remix) startScripts(); else { scripts = null; $('obbyLog').replaceChildren(); }
    // no chat while testing your own game
    const solo = !!(level3 && level3.test);
    $('obbyPill').classList.toggle('solo', solo); $('obbyBoard').hidden = innerWidth <= 700; $('obbyListButton').setAttribute('aria-pressed', !$('obbyBoard').hidden);
    Social.start(data => { if (!socket || socket.readyState !== 1) return false; socket.send(JSON.stringify(data)); return true; });
    if (solo) $('chat').hidden = true;
    pitch = .4; dist = wanted = 11 * BIG; last = 0;
    const settings = custom() && level3.parts.find(d => d.shape === 'camera');
    view = { fov: 60, minZoom: 0, maxZoom: 30 * BIG, mode: 'classic', ...(settings && { fov: settings.fov, minZoom: settings.minZoom, maxZoom: settings.maxZoom, mode: settings.mode }) }; acc = 0; clock = 0; sent = 0; connect(); resize(); applyView(); applyGraphics();
    skin = { ...look }.arms || '#f2c14e';
    $('obbyVR').textContent = 'Enter VR'; $('obbyVR').hidden = true;
    VR.ready.then(yes => { $('obbyVR').hidden = !yes; });
    // the headset has its own frame timing, which this follows
    renderer.setAnimationLoop(tick);
    return true;
  }
  function close() {
    guis.forEach(e => e.remove()); guis.clear();
    if (!running) return;
    running = false; if (scripts) scripts.stop(); scripts = null; shiftLock(false); menu = false; debris.forEach(d => scene.remove(d.bit)); debris = []; VR.exit(); renderer.setAnimationLoop(null); release(); Social.stop(); disconnect(); $('obby').hidden = true;
    model.userData.shut.dispose();
    scene.traverse(o => { if (o.isMesh) { o.geometry.dispose(); if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
    onExit();
  }
  return { open, close };
})();
