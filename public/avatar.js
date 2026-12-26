// Core's 3D character. Needs three.min.js loaded first.
const Avatar = (() => {
  const DEFAULT = { head: '#f2c14e', torso: '#0b8f8f', arms: '#f2c14e', legs: '#34435e' };
  const full = look => Object.assign({}, DEFAULT, look || {});

  function faceTexture(shut, style) {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const x = c.getContext('2d');
    x.fillStyle = x.strokeStyle = '#1d2222'; x.lineCap = x.lineJoin = 'round'; x.lineWidth = 12;
    const eye = (at, closed) => {
      x.beginPath();
      if (closed) { x.moveTo(at - 16, 122); x.lineTo(at + 16, 122); x.stroke(); return; }
      x.ellipse(at, 122, 16, 40, 0, 0, 7); x.fill();
    };
    const line = pts => { x.beginPath(); pts.forEach(([a, b], n) => n ? x.lineTo(a, b) : x.moveTo(a, b)); x.stroke(); };
    if (style === 'shades') {
      x.fillRect(38, 92, 80, 54); x.fillRect(138, 92, 80, 54); line([[10, 100], [246, 100]]);
      x.save(); x.strokeStyle = '#fff'; x.lineWidth = 8; line([[52, 132], [72, 108]]); line([[152, 132], [172, 108]]); x.restore();
    } else { eye(80, shut); eye(176, shut || style === 'wink'); }
    if (style === 'surprised') { x.beginPath(); x.ellipse(128, 200, 22, 30, 0, 0, 7); x.fill(); }
    else if (style === 'cat') {
      line([[92, 190], [110, 208], [128, 190], [146, 208], [164, 190]]);
      x.lineWidth = 7; [[20, 160, 62, 172], [18, 196, 62, 190], [236, 160, 194, 172], [238, 196, 194, 190]].forEach(([a, b, c, d]) => line([[a, b], [c, d]]));
    } else {
      // wide, flat-bottomed smile
      x.beginPath(); x.moveTo(23, 164);
      x.quadraticCurveTo(38, 208, 90, 208); x.lineTo(166, 208);
      x.quadraticCurveTo(218, 208, 233, 164); x.stroke();
    }
    if (style === 'mustache') {
      x.lineWidth = 22; x.strokeStyle = '#4a2c17';
      x.beginPath(); x.moveTo(62, 186); x.quadraticCurveTo(92, 150, 128, 176); x.quadraticCurveTo(164, 150, 194, 186); x.stroke();
    }
    return new THREE.CanvasTexture(c);
  }

  // A box with softly rounded edges, w x h x d overall
  function block(w, h, d, r = .06) {
    const b = .03, a = w / 2 - b, t = h / 2 - b, s = new THREE.Shape();
    s.moveTo(-a + r, -t);
    s.lineTo(a - r, -t); s.quadraticCurveTo(a, -t, a, -t + r);
    s.lineTo(a, t - r); s.quadraticCurveTo(a, t, a - r, t);
    s.lineTo(-a + r, t); s.quadraticCurveTo(-a, t, -a, t - r);
    s.lineTo(-a, -t + r); s.quadraticCurveTo(-a, -t, -a + r, -t);
    const geo = new THREE.ExtrudeGeometry(s, { depth: d - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 2, curveSegments: 4 });
    geo.center();
    return geo;
  }

  // Head: an upright cylinder with rounded top and bottom edges
  function headShape(radius, h, r) {
    const p = [new THREE.Vector2(0, -h / 2)];
    [[-1, -Math.PI / 2], [1, 0]].forEach(([end, from]) => {
      for (let i = 0; i <= 16; i++) {
        const a = from + i * Math.PI / 32;
        p.push(new THREE.Vector2(radius - r + r * Math.cos(a), end * (h / 2 - r) + r * Math.sin(a)));
      }
    });
    p.push(new THREE.Vector2(0, h / 2));
    return new THREE.LatheGeometry(p, 64);
  }

  // Hats sit on top of the head (its top is at y = 4.12)
  function hat(name, add) {
    const cyl = (a, b, h, n = 24) => new THREE.CylinderGeometry(a, b, h, n);
    if (name === 'beanie') {
      add(cyl(.33, .48, .38), '#2f7d4f', 0, 4.12, 0);
      add(new THREE.SphereGeometry(.14, 12, 8), '#f4f5f5', 0, 4.42, 0);
    } else if (name === 'partyhat') {
      add(new THREE.ConeGeometry(.34, .75, 20), '#ff5fa2', 0, 4.46, 0);
      add(new THREE.SphereGeometry(.11, 12, 8), '#ffd84d', 0, 4.86, 0);
    } else if (name === 'tophat') {
      add(cyl(.68, .68, .07), '#1b1d22', 0, 4.08, 0);
      add(cyl(.4, .4, .62), '#1b1d22', 0, 4.4, 0);
      add(cyl(.41, .41, .12), '#c0392b', 0, 4.18, 0);
    } else if (name === 'horns') {
      [-1, 1].forEach(s => { add(new THREE.ConeGeometry(.13, .5, 10), '#c0392b', s * .34, 4.26, 0).rotation.z = -s * .45; });
    } else if (name === 'wizard') {
      add(cyl(.74, .74, .06), '#3b3fa8', 0, 4.08, 0);
      add(new THREE.ConeGeometry(.46, 1, 20), '#3b3fa8', 0, 4.6, 0);
      add(new THREE.OctahedronGeometry(.12), '#ffd84d', 0, 4.5, .34);
    } else if (name === 'halo') {
      add(new THREE.TorusGeometry(.44, .06, 8, 32), '#ffe566', 0, 4.48, 0).rotation.x = Math.PI / 2;
    } else if (name === 'cap') {
      add(cyl(.38, .48, .3), '#d94b3d', 0, 4.1, 0);
      add(new THREE.BoxGeometry(.64, .07, .4), '#d94b3d', 0, 3.98, .58);
    } else if (name === 'headphones') {
      add(new THREE.BoxGeometry(1.08, .12, .2), '#262b33', 0, 4.17, 0);
      [-.5, .5].forEach(x => {
        add(new THREE.BoxGeometry(.08, .28, .2), '#262b33', x, 4.03, 0);
        add(new THREE.BoxGeometry(.18, .48, .42), '#7b5cd6', x, 3.69, 0);
      });
    } else if (name === 'antenna') {
      add(cyl(.04, .04, .4), '#8a949c', 0, 4.3, 0);
      add(new THREE.OctahedronGeometry(.17), '#38d6c4', 0, 4.58, 0);
    } else if (name === 'crown') {
      add(cyl(.45, .43, .22, 6), '#ffb020', 0, 4.14, 0);
      for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3;
        add(new THREE.ConeGeometry(.11, .28, 4), '#ffb020', Math.sin(a) * .37, 4.38, Math.cos(a) * .37);
      }
    }
  }

  // Shirts set the body colours and add details on the front
  function shirt(name, c, add) {
    const box = (w, h, d, col, x, y, z) => add(new THREE.BoxGeometry(w, h, d), col, x, y, z);
    if (name === 'stripes') {
      c.torso = c.arms = '#f4f5f5';
      [1.95, 2.45, 2.95].forEach(y => box(1.6, .2, .81, '#d94b3d', 0, y, 0));
    } else if (name === 'coretee') {
      c.torso = '#0b6e6e';
      box(.62, .62, .04, '#fff', 0, 2.55, .41).rotation.z = Math.PI / 4;
      box(.27, .27, .04, '#ffb020', 0, 2.55, .44).rotation.z = Math.PI / 4;
    } else if (name === 'hoodie') {
      c.torso = c.arms = '#4a4f63';
      box(.9, .42, .05, '#3a3e50', 0, 1.95, .41);
      [-.16, .16].forEach(x => box(.06, .55, .05, '#f4f5f5', x, 2.85, .42));
      box(1.1, .45, .25, '#3a3e50', 0, 3, -.48);
    } else if (name === 'suit') {
      c.torso = c.arms = '#22252c';
      box(.5, 1.1, .04, '#f4f5f5', 0, 2.65, .41);
      box(.18, .85, .05, '#c0392b', 0, 2.65, .43);
    }
  }

  function backItem(name, add) {
    const box = (w, h, d, col, x, y, z) => add(new THREE.BoxGeometry(w, h, d), col, x, y, z);
    if (name === 'backpack') {
      box(1.05, 1.1, .45, '#d9822b', 0, 2.45, -.62); box(.75, .45, .12, '#a85f18', 0, 2.2, -.9);
    } else if (name === 'cape') {
      box(1.5, 2.3, .08, '#c0263b', 0, 1.98, -.55).rotation.x = .12;
    } else if (name === 'sword') {
      const tilt = m => { m.rotation.z = -.7; };
      tilt(box(.2, 1.9, .1, '#cfd8dc', 0, 2.3, -.52)); tilt(box(.62, .14, .16, '#ffb020', .65, 3.07, -.52)); tilt(box(.15, .45, .14, '#5b3a22', .84, 3.29, -.52));
    } else if (name === 'wings') {
      [-1, 1].forEach(s => [[.75, 3, 1.3, .42], [.95, 2.6, 1.6, .36], [.8, 2.2, 1.2, .32]].forEach(([x, y, w, h]) => {
        const m = box(w, h, .08, '#f4f7ff', s * (x + .25), y, -.55); m.rotation.z = s * .3; m.rotation.y = s * .25;
      }));
    }
  }

  function build(look) {
    const c = full(look), g = new THREE.Group(), extras = [];
    const mat = col => new THREE.MeshStandardMaterial({ color: col, roughness: .65, flatShading: true });
    const add = (geo, col, x, y, z) => {
      const m = new THREE.Mesh(geo, mat(col));
      m.position.set(x, y, z); g.add(m); return m;
    };
    // head
    // smooth shading on the head only, so the blocks keep their crisp edges
    add(headShape(.45, .94, .22), c.head, 0, 3.65, 0).material.flatShading = false;
    // face: a 2D drawing wrapped around the front of the head
    const curve = .64 / .45;
    const face = new THREE.Mesh(new THREE.CylinderGeometry(.458, .458, .64, 48, 1, true, -curve / 2, curve),
      new THREE.MeshBasicMaterial({ map: faceTexture(false, c.face), transparent: true }));
    const open = face.material.map, shut = faceTexture(true, c.face);
    g.userData.blink = on => { face.material.map = on ? shut : open; };
    g.userData.shut = shut;
    face.position.set(0, 3.65, 0); g.add(face);
    const head = [g.children[0], face], arms = [[], []], legs = [];
    const before = g.children.length;
    hat(c.hat, add);
    head.push(...g.children.slice(before));
    // body: square torso, with arms and legs half its width
    const start = g.children.length;
    shirt(c.shirt, c, add);
    backItem(c.back, add);
    extras.push(...g.children.slice(start));
    const torso = add(block(1.58, 1.59, .79, .02), c.torso, 0, 2.405, 0);
    [-1, 1].forEach((s, side) => {
      arms[side] = [add(block(.77, 1.59, .79, .02), c.arms, s * 1.225, 2.405, 0)];
      // legs run slightly up into the torso so breathing never opens a gap
      legs[side] = add(block(.775, 1.635, .79, .02), c.legs, s * .395, .8175, 0);
    });
    const chest = [torso, ...extras];
    const moving = [...head, ...chest, ...arms.flat(), ...legs];
    moving.forEach(m => { m.userData.rest = { p: m.position.clone(), z: m.rotation.z }; });
    // Idle pose at t seconds: breathe, sway the arms, blink. Legs stay planted.
    g.userData.idle = t => {
      const breath = Math.sin(t * 2.2);
      chest.forEach(m => { m.position.y = m.userData.rest.p.y + breath * .025; });
      head.forEach(m => { m.position.y = m.userData.rest.p.y + breath * .045; });
      arms.forEach((parts, side) => {
        const s = side ? 1 : -1, swing = (breath + 1) * .025;
        // turn each arm around its shoulder, where it meets the torso
        parts.forEach(m => {
          const { p, z } = m.userData.rest, dx = p.x - s * .84, dy = p.y - 3, a = s * swing;
          m.position.x = s * .84 + dx * Math.cos(a) - dy * Math.sin(a);
          m.position.y = 3 + dx * Math.sin(a) + dy * Math.cos(a) + breath * .025;
          m.rotation.z = z + a;
        });
      });
      g.userData.blink(t % 3.6 > 3.45);
    };
    // Running pose for games: swing limbs at the hips and shoulders, or lift the arms mid-jump
    g.userData.walk = (phase, amount, air) => {
      moving.forEach(m => { const { p, z } = m.userData.rest; m.position.copy(p); m.rotation.set(0, 0, z); });
      const swing = (m, pivot, a) => {
        const dy = m.userData.rest.p.y - pivot;
        m.position.y = pivot + dy * Math.cos(a);
        m.position.z = dy * Math.sin(a);
        m.rotation.x = a;
      };
      [-1, 1].forEach((s, side) => {
        const a = air ? s * .45 : Math.sin(phase) * .7 * amount * s;
        swing(legs[side], 1.6, a);
        arms[side].forEach(m => swing(m, 3, air ? -2.6 : -a));
      });
    };
    return g;
  }

  function scene(look) {
    const s = new THREE.Scene();
    s.add(new THREE.HemisphereLight(0xffffff, 0x555566, .85));
    const sun = new THREE.DirectionalLight(0xffffff, .55); sun.position.set(3, 6, 5); s.add(sun);
    const model = build(look); s.add(model);
    return { s, model };
  }
  function camera(aspect) {
    const cam = new THREE.PerspectiveCamera(30, aspect, .1, 100);
    cam.position.set(0, 2.6, 9.8); cam.lookAt(0, 2.05, 0); return cam;
  }
  const dispose = m => m.userData.shut.dispose() || m.traverse(o => { if (o.isMesh) { o.geometry.dispose(); if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });

  // Small still headshot, used in friend lists. One shared renderer.
  let shot; const cache = new Map();
  function picture(look, whole) {
    const key = JSON.stringify([full(look), whole]);
    if (!cache.has(key)) {
      try {
        if (!shot) { shot = new THREE.WebGLRenderer({ antialias: true, alpha: true }); shot.setSize(192, 192); }
        const { s, model } = scene(look); model.rotation.y = .35;
        const close = camera(1); close.position.set(0, 3.75, 4.3); close.lookAt(0, 3.65, 0);
        if (whole) { if (whole === 'back') model.rotation.y = Math.PI - .5; close.position.set(0, 3, 11.5); close.lookAt(0, 2.45, 0); }
        shot.render(s, close); cache.set(key, shot.domElement.toDataURL()); dispose(model);
      } catch (e) { return ''; }
    }
    return cache.get(key);
  }

  // Large viewer that you can drag to turn
  function viewer(canvas) {
    let r, view, angle = .4, from = null;
    try { r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); }
    catch (e) { return { set() {} }; }
    r.setSize(300, 380, false);
    const cam = camera(300 / 380);
    const draw = () => { if (view) { view.model.rotation.y = angle; r.render(view.s, cam); } };
    canvas.onpointerdown = e => { from = e.clientX; canvas.setPointerCapture(e.pointerId); };
    canvas.onpointermove = e => { if (from !== null) { angle += (e.clientX - from) * .012; from = e.clientX; draw(); } };
    canvas.onpointerup = canvas.onpointercancel = () => { from = null; };
    canvas.onkeydown = e => { const d = { ArrowLeft: -.25, ArrowRight: .25 }[e.key]; if (d) { e.preventDefault(); angle += d; draw(); } };
    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    const tick = ms => {
      requestAnimationFrame(tick);
      if (!view || !canvas.offsetParent || still.matches) return;
      view.model.userData.idle(ms / 1000); draw();
    };
    requestAnimationFrame(tick);
    return { set(look) { if (view) dispose(view.model); view = scene(look); draw(); } };
  }
  return { DEFAULT, full, build, picture, viewer };
})();
