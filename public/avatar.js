// Core's 3D character. Needs three.min.js loaded first.
const Avatar = (() => {
  const DEFAULT = { head: '#f2c14e', torso: '#0b8f8f', arms: '#f2c14e', legs: '#34435e' };
  const full = look => Object.assign({}, DEFAULT, look || {});

  function faceTexture(shut) {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const x = c.getContext('2d');
    x.fillStyle = x.strokeStyle = '#1d2222'; x.lineCap = 'round'; x.lineWidth = 13;
    [80, 176].forEach(a => {
      if (shut) { x.beginPath(); x.moveTo(a - 17, 94); x.lineTo(a + 17, 94); x.stroke(); return; }
      x.beginPath(); x.ellipse(a, 92, 17, 27, 0, 0, 7); x.fill();
      x.fillStyle = '#fff'; x.beginPath(); x.arc(a + 6, 81, 7, 0, 7); x.fill(); x.fillStyle = '#1d2222';
    });
    x.beginPath(); x.arc(128, 138, 56, .2 * Math.PI, .8 * Math.PI); x.stroke();
    return new THREE.CanvasTexture(c);
  }

  function build(look) {
    const c = full(look), g = new THREE.Group();
    const mat = col => new THREE.MeshStandardMaterial({ color: col, roughness: .65, flatShading: true });
    const add = (geo, col, x, y, z, ry = 0, sz = 1) => {
      const m = new THREE.Mesh(geo, mat(col));
      m.position.set(x, y, z); m.rotation.y = ry; m.scale.z = sz; g.add(m); return m;
    };
    const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
    // head: six-sided, like the Core logo
    add(new THREE.CylinderGeometry(.66, .66, 1, 6), c.head, 0, 3.62, 0, Math.PI / 6);
    // face: a flat 2D drawing on the front of the head
    const face = new THREE.Mesh(new THREE.PlaneGeometry(.64, .64),
      new THREE.MeshBasicMaterial({ map: faceTexture(), transparent: true }));
    const open = face.material.map, shut = faceTexture(true);
    g.userData.blink = on => { face.material.map = on ? shut : open; };
    g.userData.shut = shut;
    face.position.set(0, 3.6, .66 * Math.cos(Math.PI / 6) + .004); g.add(face);
    const head = [g.children[0], face], arms = [[], []];
    // body: tapered, wide at the shoulders
    const torso = new THREE.CylinderGeometry(1.1, .9, 1.45, 4); torso.rotateY(Math.PI / 4);
    add(torso, c.torso, 0, 2.38, 0, 0, .65);
    add(new THREE.CylinderGeometry(.17, .17, .08, 6).rotateX(Math.PI / 2), '#ffb020', 0, 2.55, .45);
    [-1, 1].forEach((s, side) => {
      const arm = add(box(.46, 1.15, .52), c.arms, s * 1.04, 2.43, 0);
      arm.rotation.z = s * .08;
      const hand = add(box(.54, .4, .6), c.arms, s * 1.1, 1.69, 0);
      arms[side] = [arm, hand];
      add(box(.6, 1.25, .66), c.legs, s * .34, .97, 0);
      add(box(.66, .4, .9), '#262b33', s * .35, .18, .1);
    });
    const chest = g.children.filter(m => m.position.y > 2.3 && m.position.x === 0 && !head.includes(m));
    const moving = [...head, ...chest, ...arms.flat()];
    moving.forEach(m => { m.userData.rest = { p: m.position.clone(), z: m.rotation.z }; });
    // Idle pose at t seconds: breathe, sway the arms, blink. Legs stay planted.
    g.userData.idle = t => {
      const breath = Math.sin(t * 2.2);
      chest.forEach(m => { m.position.y = m.userData.rest.p.y + breath * .025; });
      head.forEach(m => { m.position.y = m.userData.rest.p.y + breath * .045; });
      arms.forEach((parts, side) => {
        const s = side ? 1 : -1, swing = (breath + 1) * .025;
        // turn arm and hand together around the shoulder
        parts.forEach(m => {
          const { p, z } = m.userData.rest, dx = p.x - s * .98, dy = p.y - 3, a = s * swing;
          m.position.x = s * .98 + dx * Math.cos(a) - dy * Math.sin(a);
          m.position.y = 3 + dx * Math.sin(a) + dy * Math.cos(a) + breath * .025;
          m.rotation.z = z + a;
        });
      });
      g.userData.blink(t % 3.6 > 3.45);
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
        const close = camera(1); close.position.set(0, 3.55, 3.7); close.lookAt(0, 3.45, 0);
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
  return { DEFAULT, full, picture, viewer };
})();
