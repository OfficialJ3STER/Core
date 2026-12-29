// Parts built in CoreX. The studio and the games both use this, so they look the same.
const Parts = (() => {
  const MATERIALS = ['plastic', 'smooth', 'wood', 'planks', 'brick', 'concrete', 'metal', 'grass', 'sand', 'fabric', 'ice', 'glass', 'neon'];
  const LIGHTS = ['pointlight', 'spotlight'];
  const isLight = shape => LIGHTS.includes(shape);
  const textures = {};

  function canvas(size, draw) {
    const c = document.createElement('canvas'); c.width = c.height = size;
    draw(c.getContext('2d'), size);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    return t;
  }
  function grid() {
    const t = canvas(128, x => {
      x.fillStyle = '#ffffff'; x.fillRect(0, 0, 128, 128);
      x.fillStyle = '#e8e8e8'; x.fillRect(0, 0, 64, 64); x.fillRect(64, 64, 64, 64);
      x.strokeStyle = '#0003'; x.lineWidth = 2;
      for (let i = 0; i <= 128; i += 32) { x.strokeRect(i, -2, 0, 132); x.strokeRect(-2, i, 132, 0); }
    });
    t.repeat.set(16, 16);
    return t;
  }
  // Light greyscale patterns: the part's own color tints them
  function pattern(name) {
    let seed = 7;
    const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    return canvas(128, (x, S) => {
      const grey = v => `rgb(${v},${v},${v})`;
      const fill = (v, a = 0, b = 0, w = S, h = S) => { x.fillStyle = grey(v); x.fillRect(a, b, w, h); };
      const speckle = (count, lo, hi, w, h) => { for (let i = 0; i < count; i++) fill(lo + rand() * (hi - lo) | 0, rand() * S, rand() * S, w, h); };
      fill(245);
      if (name === 'wood') for (let i = 0; i < 46; i++) fill(175 + rand() * 75 | 0, 0, rand() * S, S, 1 + rand() * 3);
      if (name === 'planks') {
        for (let r = 0; r < 4; r++) {
          fill(205 + rand() * 45 | 0, 0, r * 32, S, 32);
          for (let i = 0; i < 6; i++) fill(180 + rand() * 30 | 0, 0, r * 32 + rand() * 30, S, 1);
          fill(120, 0, r * 32, S, 2); fill(120, rand() * S, r * 32, 2, 32);
        }
      }
      if (name === 'brick') {
        fill(255);
        for (let r = 0; r < 4; r++) for (let i = -1; i < 2; i++) fill(150 + rand() * 40 | 0, i * 64 + (r % 2) * 32 + 2, r * 32 + 2, 60, 28);
        for (let r = 0; r < 4; r++) fill(150 + rand() * 40 | 0, 98 + (r % 2) * 32, r * 32 + 2, 60, 28);
      }
      if (name === 'concrete') { fill(225); speckle(1600, 185, 255, 2, 2); }
      if (name === 'metal') { fill(230); for (let i = 0; i < 90; i++) fill(205 + rand() * 50 | 0, 0, rand() * S, S, 1); fill(150, 0, 0, S, 2); fill(150, 0, 0, 2, S); }
      if (name === 'grass') { fill(205); speckle(1400, 130, 255, 2, 5); }
      if (name === 'sand') { fill(235); speckle(2200, 190, 255, 1, 1); }
      if (name === 'fabric') { fill(230); for (let i = 0; i < S; i += 6) { fill(195, i, 0, 2, S); fill(205, 0, i, S, 2); } }
      if (name === 'ice') { x.strokeStyle = '#fff'; x.lineWidth = 3; fill(228); for (let i = 0; i < 12; i++) { const a = rand() * S, b = rand() * S; x.beginPath(); x.moveTo(a, b); x.lineTo(a + 26, b - 18); x.stroke(); } }
      if (name === 'plastic') speckle(500, 232, 255, 2, 2);
    });
  }

  function surface(shape, color, mat, gridded) {
    if (isLight(shape) || mat === 'neon') return new THREE.MeshBasicMaterial({ color });
    const m = new THREE.MeshStandardMaterial({ color, roughness: .8, flatShading: shape === 'wedge' });
    if (gridded) { m.map = grid(); return m; }
    if (mat === 'metal') { m.metalness = .45; m.roughness = .35; }
    if (mat === 'ice') m.roughness = .15;
    if (mat === 'glass') { m.transparent = true; m.opacity = .38; m.roughness = .1; m.depthWrite = false; }
    if (mat !== 'smooth' && mat !== 'glass') m.map = textures[mat] || (textures[mat] = pattern(mat));
    return m;
  }

  // Every part is a 1x1x1 shape stretched to its size
  function geometry(shape) {
    if (shape === 'ball') return new THREE.SphereGeometry(.5, 24, 16);
    if (shape === 'pointlight') return new THREE.SphereGeometry(.5, 12, 8);
    if (shape === 'spotlight') return new THREE.CylinderGeometry(.22, .5, 1, 16);
    if (shape === 'cylinder') return new THREE.CylinderGeometry(.5, .5, 1, 24);
    if (shape === 'wedge') {
      const side = new THREE.Shape([[-.5, -.5], [.5, -.5], [.5, .5]].map(p => new THREE.Vector2(...p)));
      const g = new THREE.ExtrudeGeometry(side, { depth: 1, bevelEnabled: false });
      g.translate(0, 0, -.5); g.rotateY(-Math.PI / 2);
      return g;
    }
    if (shape === 'terrain') { // rolling hills, flat in the middle where players start
      const g = new THREE.PlaneGeometry(1, 1, 40, 40); g.rotateX(-Math.PI / 2);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), z = p.getZ(i), edge = Math.min(1, Math.max(0, (Math.hypot(x, z) - .12) * 4));
        const h = .5 + .28 * Math.sin(x * 13 + 1) * Math.cos(z * 11) + .17 * Math.sin((x + z) * 27);
        p.setY(i, .5 + edge * Math.max(0, h));
      }
      g.computeVertexNormals();
      return g;
    }
    return new THREE.BoxGeometry(1, 1, 1);
  }

  // Keeps textures the same size on big and small parts. Call after resizing.
  function retile(m) {
    const { shape, grid: gridded } = m.userData, g = m.geometry;
    if (gridded || isLight(shape)) return;
    const uv = g.attributes.uv, pos = g.attributes.position, normal = g.attributes.normal, s = m.scale;
    const original = g.userData.uv || (g.userData.uv = uv.array.slice());
    const round = shape === 'ball' || shape === 'cylinder';
    for (let i = 0; i < uv.count; i++) {
      if (round) {
        const tall = shape === 'ball' ? s.y * 1.57 : s.y;
        uv.setXY(i, original[i * 2] * Math.max(1, Math.round((s.x + s.z) * 1.57 / 6)), original[i * 2 + 1] * tall / 6);
        continue;
      }
      const x = pos.getX(i) * s.x, y = pos.getY(i) * s.y, z = pos.getZ(i) * s.z;
      const nx = Math.abs(normal.getX(i) / s.x), ny = Math.abs(normal.getY(i) / s.y), nz = Math.abs(normal.getZ(i) / s.z);
      const [u, v] = ny >= nx && ny >= nz ? [x, z] : nx >= nz ? [z, y] : [x, y];
      uv.setXY(i, u / 6, v / 6);
    }
    uv.needsUpdate = true;
  }

  function setMaterial(m, mat) {
    const old = m.material, color = '#' + old.color.getHexString();
    m.userData.mat = mat;
    m.material = surface(m.userData.shape, color, mat, m.userData.grid);
    old.dispose();
    finish(m);
  }

  // Decals: pictures stuck on the faces of a part
  const FACES = { front: [[0, 0, .502], [0, 0, 0]], back: [[0, 0, -.502], [0, Math.PI, 0]], right: [[.502, 0, 0], [0, Math.PI / 2, 0]],
    left: [[-.502, 0, 0], [0, -Math.PI / 2, 0]], top: [[0, .502, 0], [-Math.PI / 2, 0, 0]], bottom: [[0, -.502, 0], [Math.PI / 2, 0, 0]] };
  function decals(m, list) {
    for (const old of [...m.children].filter(c => c.userData.decal)) { m.remove(old); old.geometry.dispose(); if (old.material.map) old.material.map.dispose(); old.material.dispose(); }
    m.userData.decals = list || [];
    for (const d of m.userData.decals) {
      if (!FACES[d.face] || !/^data:image\//.test(d.image)) continue;
      const [at, turn] = FACES[d.face];
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ map: new THREE.TextureLoader().load(d.image), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      plane.position.set(...at); plane.rotation.set(...turn); plane.userData.decal = true;
      m.add(plane);
    }
  }

  // Transparency, Reflectance and CastShadow
  function finish(m) {
    const u = m.userData, s = m.material;
    if (isLight(u.shape)) return;
    const see = u.transparency || 0, shine = u.reflectance || 0;
    s.opacity = (u.mat === 'glass' ? .38 : 1) * (1 - see);
    s.transparent = s.opacity < 1; s.depthWrite = !s.transparent; s.visible = see < 1;
    if (shine && s.isMeshStandardMaterial) { s.metalness = Math.max(s.metalness, shine * .5); s.roughness *= 1 - shine * .85; }
    s.needsUpdate = true;
    u.noShadow = u.mat === 'neon' || u.mat === 'glass' || u.castShadow === false || see >= .5;
    m.castShadow = !u.noShadow;
    m.receiveShadow = !s.transparent;
  }

  // Applies a light part's color, brightness, range and cone angle
  function glow(m) {
    const u = m.userData, l = u.light;
    if (!l) return;
    l.color.copy(m.material.color);
    l.intensity = u.brightness * .7; l.distance = u.range;
    if (l.isSpotLight) l.angle = THREE.MathUtils.degToRad(u.angle / 2);
  }

  function gui(d) {
    const e = document.createElement(d.shape === 'textbutton' ? 'button' : 'div');
    e.textContent = d.shape === 'frame' ? '' : d.text;
    e.style.cssText = `position:absolute;left:${d.x}px;top:${d.y}px;width:${d.w}px;height:${d.h}px;background:${d.color};color:#fff;border:0;border-radius:6px;display:flex;align-items:center;justify-content:center;overflow:hidden;font:bold 16px sans-serif;text-shadow:0 1px 2px #000;pointer-events:auto`;
    return e;
  }

  function make(d) {
    const mat = MATERIALS.includes(d.mat) ? d.mat : d.shape === 'terrain' ? 'grass' : 'plastic';
    const m = new THREE.Mesh(geometry(d.shape), surface(d.shape, d.color, mat, d.grid));
    m.name = d.name;
    m.userData = { shape: d.shape, grid: !!d.grid, mat, noShadow: isLight(d.shape) || mat === 'neon' || mat === 'glass' };
    m.position.set(...d.pos); m.scale.set(...d.size); m.rotation.set(...d.rot.map(THREE.MathUtils.degToRad));
    if (isLight(d.shape)) {
      Object.assign(m.userData, { brightness: d.brightness ?? 2, range: d.range ?? 30, angle: d.angle ?? 70 });
      const spot = d.shape === 'spotlight';
      const l = spot ? new THREE.SpotLight(d.color, 1, 30, .6, .4, 1) : new THREE.PointLight(d.color, 1, 30, 1.3);
      m.add(l); m.userData.light = l;
      if (spot) { l.position.set(0, -.5, 0); l.target.position.set(0, -2, 0); m.add(l.target); } // shines out of the wide end
      glow(m);
    }
    if (d.shape === 'spawn') {
      const mark = new THREE.Mesh(new THREE.CircleGeometry(.32, 6), new THREE.MeshBasicMaterial({ color: '#ff8a3d' }));
      mark.rotation.x = -Math.PI / 2; mark.position.y = .51; m.add(mark);
    }
    Object.assign(m.userData, { transparency: d.transparency || 0, reflectance: d.reflectance || 0, castShadow: d.castShadow !== false });
    if (d.transparency || d.reflectance || d.castShadow === false) finish(m);
    if (d.decals && d.decals.length && !isLight(d.shape)) decals(m, d.decals);
    retile(m);
    return m;
  }
  return { gui, make, retile, setMaterial, finish, decals, glow, isLight, MATERIALS };
})();
