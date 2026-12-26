// Core's 3D character. Needs three.min.js loaded first.
const Avatar = (() => {
  const DEFAULT = { head: '#f2c14e', torso: '#0b8f8f', arms: '#f2c14e', legs: '#34435e' };
  const full = look => Object.assign({}, DEFAULT, look || {});

  function faceTexture(shut) {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const x = c.getContext('2d');
    x.fillStyle = x.strokeStyle = '#1d2222'; x.lineCap = x.lineJoin = 'round'; x.lineWidth = 12;
    // tall solid eyes
    [80, 176].forEach(a => {
      x.beginPath();
      if (shut) { x.moveTo(a - 16, 122); x.lineTo(a + 16, 122); x.stroke(); return; }
      x.ellipse(a, 122, 16, 40, 0, 0, 7); x.fill();
    });
    // wide, flat-bottomed smile
    x.beginPath(); x.moveTo(23, 164);
    x.quadraticCurveTo(38, 208, 90, 208); x.lineTo(166, 208);
    x.quadraticCurveTo(218, 208, 233, 164); x.stroke();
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
    if (name === 'cap') {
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

  function build(look) {
    const c = full(look), g = new THREE.Group();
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
      new THREE.MeshBasicMaterial({ map: faceTexture(), transparent: true }));
    const open = face.material.map, shut = faceTexture(true);
    g.userData.blink = on => { face.material.map = on ? shut : open; };
    g.userData.shut = shut;
    face.position.set(0, 3.65, 0); g.add(face);
    const head = [g.children[0], face], arms = [[], []], legs = [];
    const before = g.children.length;
    hat(c.hat, add);
    head.push(...g.children.slice(before));
    // body: square torso, with arms and legs half its width
    const torso = add(block(1.58, 1.59, .79, .02), c.torso, 0, 2.405, 0);
    [-1, 1].forEach((s, side) => {
      arms[side] = [add(block(.77, 1.59, .79, .02), c.arms, s * 1.225, 2.405, 0)];
      // legs run slightly up into the torso so breathing never opens a gap
      legs[side] = add(block(.775, 1.635, .79, .02), c.legs, s * .395, .8175, 0);
    });
    const chest = [torso];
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
  function picture(look) {
    const key = JSON.stringify(full(look));
    if (!cache.has(key)) {
      try {
        if (!shot) { shot = new THREE.WebGLRenderer({ antialias: true, alpha: true }); shot.setSize(192, 192); }
        const { s, model } = scene(look); model.rotation.y = .35;
        const close = camera(1); close.position.set(0, 3.75, 4.3); close.lookAt(0, 3.65, 0);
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
