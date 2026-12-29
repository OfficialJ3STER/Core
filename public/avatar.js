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
    } else {
      eye(80, shut); eye(176, shut || style === 'wink');
      if (style === 'lashes') { x.lineWidth = 9; [[62, -1], [194, 1]].forEach(([a, s]) => { line([[a, 98], [a + s * 26, 82]]); line([[a + s * 2, 120], [a + s * 32, 112]]); }); x.lineWidth = 12; }
    }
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
    if (name === 'pombeanie') {
      add(cyl(.4, .55, .36), '#9a978f', 0, 4.14, 0);
      add(cyl(.55, .55, .09), '#3a302c', 0, 4.02, 0);
      [-1, 1].forEach(s => add(new THREE.SphereGeometry(.22, 14, 10), '#2b2b30', s * .46, 4.3, 0));
    } else if (name === 'beanie') {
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
      // turn the shape itself: poses reset a part's rotation
      add(new THREE.TorusGeometry(.44, .07, 12, 40).rotateX(Math.PI / 2), '#ffe566', 0, 4.5, 0);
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

  // Clothes are flat 2D prints. Each draws on a 256x256 square; "part" is torso, arm or leg.
  const fill = (x, col, a, b, w, h) => { x.fillStyle = col; x.fillRect(a, b, w, h); };
  const shape = (x, col, pts) => { x.fillStyle = col; x.beginPath(); pts.forEach(([a, b], n) => n ? x.lineTo(a, b) : x.moveTo(a, b)); x.fill(); };
  const SHIRTS = {
    stripes: { color: '#f4f5f5', draw: x => [40, 120, 200].forEach(y => fill(x, '#d94b3d', 0, y, 256, 32)) },
    coretee: { color: '#0b6e6e', draw: (x, part, back) => {
      if (part !== 'torso' || back) return;
      shape(x, '#fff', [[128, 50], [186, 84], [186, 150], [128, 184], [70, 150], [70, 84]]);
      shape(x, '#ffb020', [[128, 86], [156, 102], [156, 134], [128, 150], [100, 134], [100, 102]]);
    } },
    hoodie: { color: '#4a4f63', draw: (x, part, back) => {
      if (part === 'arm') return fill(x, '#353949', 0, 226, 256, 30);
      fill(x, '#353949', 0, 236, 256, 20);
      if (back) return shape(x, '#353949', [[60, 0], [196, 0], [168, 80], [88, 80]]);
      shape(x, '#353949', [[64, 160], [192, 160], [214, 228], [42, 228]]);
      shape(x, '#353949', [[70, 0], [186, 0], [128, 50]]);
      [106, 144].forEach(a => fill(x, '#f4f5f5', a, 30, 7, 80));
    } },
    suit: { color: '#22252c', draw: (x, part, back) => {
      if (part === 'arm') return fill(x, '#f4f5f5', 0, 236, 256, 20);
      if (back) return;
      shape(x, '#f4f5f5', [[82, 0], [174, 0], [128, 168]]);
      shape(x, '#c0392b', [[116, 14], [140, 14], [146, 120], [128, 146], [110, 120]]);
      [190, 222].forEach(y => fill(x, '#777d88', 122, y, 12, 12));
    } },
    knit: { color: '#a8a49a', draw: x => {
      for (let y = 6; y < 256; y += 12) fill(x, '#00000012', 0, y, 256, 4);
      fill(x, '#3a302c', 0, 70, 256, 34); [64, 108].forEach(y => fill(x, '#c2a878', 0, y, 256, 4));
      fill(x, '#8b877e', 0, 232, 256, 24);
    } }
  };
  const PANTS = {
    jeans: { color: '#3b6aa0', draw: x => {
      fill(x, '#27496f', 0, 0, 256, 22); fill(x, '#27496f', 0, 228, 256, 28);
      x.strokeStyle = '#c99a4a'; x.lineWidth = 6; x.strokeRect(46, 40, 164, 62);
    } },
    camo: { color: '#6b7a3f', draw: x => [[60, 50, '#3f4a22'], [190, 90, '#a59a6a'], [90, 150, '#a59a6a'], [200, 200, '#3f4a22'], [50, 225, '#3f4a22'], [170, 30, '#3f4a22']]
      .forEach(([a, b, col]) => { x.fillStyle = col; x.beginPath(); x.ellipse(a, b, 58, 26, a, 0, 7); x.fill(); }) },
    shorts: { color: null, draw: x => { fill(x, '#d9822b', 0, 0, 256, 120); fill(x, '#a85f18', 0, 104, 256, 16); } },
    socks: { color: null, draw: x => {
      fill(x, '#4b4652', 0, 0, 256, 66); [40, 120, 200].forEach(a => fill(x, '#ffffff22', a, 0, 12, 66));
      fill(x, '#17171b', 0, 128, 256, 128); fill(x, '#ff9ec4', 0, 136, 256, 8);
    } },
    tuxpants: { color: '#1b1d22', draw: x => { fill(x, '#555b66', 118, 0, 20, 256); fill(x, '#000', 0, 0, 256, 24); } }
  };
  // Stick a drawing on the front and back of a body block
  function print(mesh, w, h, item, part) {
    [false, true].forEach(back => {
      const c = document.createElement('canvas'); c.width = c.height = 256;
      item.draw(c.getContext('2d'), part, back);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
        new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(c), transparent: true, roughness: .65 }));
      m.position.z = back ? -.398 : .398; if (back) m.rotation.y = Math.PI;
      mesh.add(m);
    });
  }

  // One wing built from real feathers, layered and curved. The root is at x = 0.
  function wingGeometry() {
    let seed = 7;
    const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    // the outline is measured on a 512 square, root at the right edge
    const at = (px, py) => [(px / 512 - .5) * 3 - 1.44, (.5 - py / 512) * 3 - .09];
    const unit = 3 / 512;
    const curve = (p0, p1, p2, t) => (1 - t) * (1 - t) * p0 + 2 * (1 - t) * t * p1 + t * t * p2;
    const edge = t => t < .45
      ? [curve(500, 440, 340, t / .45), curve(225, 60, 55, t / .45)]
      : [curve(340, 180, 105, (t - .45) / .55), curve(55, 48, 250, (t - .45) / .55)];
    const positions = [], colors = [];
    function put(geo, color) {
      const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position, c = new THREE.Color(color);
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i);
        positions.push(x, p.getY(i), p.getZ(i) - .075 * x * x); // the tips sweep back
        colors.push(c.r, c.g, c.b);
      }
      g.dispose();
    }
    function feather(px, py, angle, len, wide, depth, color) {
      const L = len * unit, W = wide * unit, s = new THREE.Shape();
      s.moveTo(0, -W * .5);
      s.bezierCurveTo(L * .35, -W, L * .85, -W * .7, L, 0);
      s.bezierCurveTo(L * .8, W * .9, L * .3, W, 0, W * .5);
      const g = new THREE.ExtrudeGeometry(s, { depth: .025, bevelEnabled: true, bevelThickness: .018, bevelSize: .012, bevelSegments: 1, curveSegments: 6 });
      g.rotateY(.09); // overlap like shingles
      g.rotateZ(-angle);
      const [x, y] = at(px, py);
      g.translate(x, y, depth + rand() * .012);
      put(g, color);
    }
    // long flight feathers in front of the body, then shorter fluffy rows stacked behind them
    [[18, 150, 130, 19, '#c9ced9', 6, 0], [20, 100, 60, 19, '#dde0e8', 0, -.065], [24, 60, 30, 17, '#eceef4', -4, -.125], [26, 34, 14, 14, '#fbfcff', -8, -.175]]
      .forEach(([count, base, extra, wide, color, drop, depth]) => {
        for (let i = count; i >= 0; i--) {
          const t = i / count, [a, b] = edge(t * .97);
          const angle = 1.45 + t * .75 + (rand() - .5) * .14;
          feather(a, b + drop + 8, angle, base + extra * Math.sin(Math.min(1, t * 1.25) * Math.PI / 2) + rand() * 18, wide, depth, color);
        }
      });
    // a rounded bone along the top
    const spine = new THREE.CatmullRomCurve3([0, .12, .28, .45, .62, .8, .95].map(t => { const [a, b] = edge(t), [x, y] = at(a, b + 14); return new THREE.Vector3(x, y, -.1); }));
    put(new THREE.TubeGeometry(spine, 30, .085, 8), '#ffffff');
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    return g;
  }

  function backItem(name, add) {
    const box = (w, h, d, col, x, y, z) => add(new THREE.BoxGeometry(w, h, d), col, x, y, z);
    if (name === 'backpack') {
      box(1.05, 1.1, .45, '#d9822b', 0, 2.45, -.62); box(.75, .45, .12, '#a85f18', 0, 2.2, -.9);
    } else if (name === 'cape') {
      box(1.5, 2.3, .08, '#c0263b', 0, 1.98, -.55).geometry.rotateX(.12);
    } else if (name === 'sword') {
      const tilt = m => { m.rotation.z = -.7; };
      tilt(box(.2, 1.9, .1, '#cfd8dc', 0, 2.3, -.52)); tilt(box(.62, .14, .16, '#ffb020', .65, 3.07, -.52)); tilt(box(.15, .45, .14, '#5b3a22', .84, 3.29, -.52));
    } else if (name === 'wings') {
      const wing = wingGeometry();
      [1, -1].forEach(side => {
        // shape the geometry itself, because poses reset a part's rotation
        const geo = wing.clone().scale(side, 1, 1).rotateY(-side * .38);
        geo.computeVertexNormals();
        const m = add(geo, '#ffffff', side * -.06, 3.05, -.6);
        m.material.dispose();
        m.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .75, side: THREE.DoubleSide, emissive: '#3a3d46' });
      });
      wing.dispose();
    }
  }

  const HAIR = { bluehair: '#2f7fe0', pinkhair: '#f178b0' };
  // long hair: a cap, a sheet down the back, two locks in front and a fringe
  function hair(name, add) {
    const col = HAIR[name];
    if (!col) return;
    add(new THREE.SphereGeometry(.52, 28, 14, 0, Math.PI * 2, 0, Math.PI * .4), col, 0, 3.77, -.02);
    add(block(1.04, 1.45, .2, .12), col, 0, 3.35, -.43);
    [-1, 1].forEach(s => {
      add(block(.2, 1.3, .5, .09), col, s * .52, 3.45, -.12);
      add(block(.17, .8, .14, .07), col, s * .47, 3.1, .34).rotation.z = s * .07;
      add(block(.36, .15, .12, .05), col, s * .2, 4.01, .43).rotation.z = -s * .35;
    });
  }
  // a small detail stuck on a body block, so it moves with it
  function deco(on, geo, col, x, y, z) {
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: col, roughness: .55, flatShading: true }));
    m.position.set(x, y, z); on.add(m); return m;
  }
  const cube = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  // a flaming jack-o'-lantern, carried in the left hand
  function lantern(hand) {
    const g = new THREE.Group();
    [0, 1, 2, 3].forEach(i => {
      const lobe = deco(g, new THREE.SphereGeometry(.4, 18, 14), i % 2 ? '#e8761c' : '#f28a24', 0, 0, 0);
      lobe.scale.set(.72, 1, 1.12); lobe.rotation.y = i * Math.PI / 4; lobe.material.flatShading = false;
    });
    deco(g, new THREE.CylinderGeometry(.05, .08, .16, 8), '#4d6b2a', 0, .45, 0);
    const glow = pts => {
      const s = new THREE.Shape(); pts.forEach(([x, y], n) => n ? s.lineTo(x, y) : s.moveTo(x, y));
      const m = new THREE.Mesh(new THREE.ShapeGeometry(s), new THREE.MeshBasicMaterial({ color: '#ffe95c', side: THREE.DoubleSide }));
      m.position.z = .455; g.add(m);
    };
    glow([[-.25, .06], [-.07, .06], [-.15, .21]]); glow([[.07, .06], [.25, .06], [.15, .21]]);
    glow([[-.27, -.07], [-.13, -.13], [-.06, -.07], [.02, -.14], [.1, -.07], [.27, -.08], [.14, -.24], [-.12, -.24]]);
    const flames = [['#ff5a14', .24, .7, 0], ['#ffa51f', .17, .55, .04], ['#ffe95c', .09, .35, .08]].map(([col, r, h, z]) => {
      const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 9), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: .85, depthWrite: false }));
      m.position.set(0, .4 + h / 2, z); g.add(m); return m;
    });
    g.position.set(0, -.62, .55); hand.add(g);
    return { g, flicker: t => flames.forEach((f, i) => { f.scale.set(1, 1 + Math.sin(t * 11 + i * 2) * .16, 1); f.rotation.z = Math.sin(t * 7 + i) * .12; }) };
  }

  // Rounded body parts: stacked oval rings, each [height, half width, half depth, forward].
  // Passing from/span keeps only the front or back half, with flat UVs for clothes to print on.
  function loft(rings, from = -Math.PI, span = Math.PI * 2, swell = 0) {
    const around = 28, pos = [], uv = [], index = [];
    const wide = Math.max(...rings.map(r => r[1])) + swell, low = rings[0][0], tall = rings[rings.length - 1][0] - low;
    rings.forEach(([y, rx, rz, f = 0]) => {
      for (let i = 0; i <= around; i++) {
        const a = from + span * i / around, x = Math.sin(a) * (rx && rx + swell), z = f + Math.cos(a) * (rz && rz + swell);
        const u = .5 + x / (wide * 2);
        pos.push(x, y, z); uv.push(Math.cos(from + span / 2) < -.5 ? 1 - u : u, (y - low) / tall);
      }
    });
    for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < around; i++) {
      const p = j * (around + 1) + i, q = p + around + 1;
      index.push(p, p + 1, q, p + 1, q + 1, q);
    }
    const geo = new THREE.BufferGeometry();
    geo.setIndex(index);
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    return geo;
  }
  // Body types. half: how wide the part is at the joint. A part with no rings is the classic block.
  const BODIES = {
    torso: {
      block: { half: .79, front: .395 },
      slim: { half: .6, front: .34, rings: [[-.8, 0, 0], [-.79, .5, .28], [-.6, .6, .35], [-.4, .55, .33], [-.1, .42, .27], [.2, .47, .31], [.45, .56, .34], [.65, .59, .3], [.77, .42, .23], [.8, 0, 0]] },
      rider: { half: .78, front: .42, rings: [[-.8, 0, 0], [-.79, .54, .3], [-.5, .56, .34], [-.15, .55, .34], [.2, .68, .41], [.5, .8, .42], [.68, .77, .36], [.78, .52, .26], [.8, 0, 0]] }
    },
    arm: {
      block: { half: .385 },
      slim: { half: .2, rings: [[-.8, 0, 0], [-.77, .12, .12], [-.66, .17, .15], [-.52, .11, .11], [-.2, .15, .15], [0, .14, .14], [.3, .17, .17], [.6, .21, .22], [.74, .18, .19], [.8, 0, 0]] },
      rider: { half: .3, rings: [[-.8, 0, 0], [-.76, .17, .18], [-.6, .23, .24], [-.45, .18, .19], [-.15, .26, .27], [0, .21, .22], [.3, .27, .28], [.55, .31, .32], [.72, .28, .29], [.8, 0, 0]] }
    },
    leg: {
      block: { x: .395 },
      slim: { x: .29, rings: [[-.82, 0, 0], [-.81, .17, .27, .08], [-.68, .14, .2, .04], [-.55, .12, .12], [-.3, .19, .2], [-.05, .15, .16], [.1, .17, .18], [.45, .24, .26], [.68, .28, .3], [.82, .2, .24]] },
      rider: { x: .37, rings: [[-.82, 0, 0], [-.81, .26, .39, .09], [-.6, .24, .34, .06], [-.45, .23, .24], [-.2, .3, .31], [0, .23, .25], [.1, .25, .27], [.45, .32, .34], [.7, .34, .36], [.82, .27, .3]] }
    }
  };
  // the oval of a part at a height, for things worn around it
  function at(rings, y) {
    const i = Math.max(1, rings.findIndex(r => r[0] >= y)), a = rings[i - 1], b = rings[i], t = (y - a[0]) / (b[0] - a[0]);
    return [1, 2, 3].map(n => (a[n] || 0) + ((b[n] || 0) - (a[n] || 0)) * t);
  }
  // a sleeve, cuff or belt: the same shape as the part between two heights, a little bigger
  const band = (rings, low, high, swell) => loft([low, ...rings.map(r => r[0]).filter(y => y > low && y < high), high].map(y => [y, ...at(rings, y)]), -Math.PI, Math.PI * 2, swell);

  // white star sparkles that float up between the angel wings, with two glints on the wings
  function sparkles(g) {
    const star = (core, edge) => {
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const x = c.getContext('2d');
      // a solid eight-point star: white in the middle, tinted at the tips so it shows on white pages too
      const fill = x.createRadialGradient(32, 32, 2, 32, 32, 30);
      fill.addColorStop(0, core); fill.addColorStop(.15, core); fill.addColorStop(.7, edge);
      x.fillStyle = fill; x.beginPath();
      for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8, r = i % 2 ? 12 : 31; x.lineTo(32 + Math.sin(a) * r, 32 - Math.cos(a) * r); }
      x.fill();
      return new THREE.CanvasTexture(c);
    };
    const white = star('#ffffff', '#bcc3e6'), blue = star('#ffffff', '#8f9cff');
    const make = (map, data) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false }));
      s.userData = data; g.add(s); return s;
    };
    const bits = Array.from({ length: 26 }, (_, i) => {
      const u = (i * .618) % 1, v = (i * .7548) % 1;
      return make(i % 4 === 3 ? blue : white, { x: (u - .5) * 2.3, y: 2.9 + ((i * .377) % 1) * .7, z: -.8 - v * .3, at: v, size: .26 + ((i * .43) % 1) * .36 });
    });
    const glints = [-1, 1].map(side => make(blue, { x: side * 2.05, y: 3.75, z: -.55, at: side > 0 ? .5 : 0, size: .42, still: true }));
    const move = t => [...bits, ...glints].forEach(s => {
      const u = s.userData, life = (t * (u.still ? .6 : .22) + u.at) % 1, shine = Math.sin(life * Math.PI);
      // they rise and spread out as they go, twinkling
      if (u.still) s.position.set(u.x, u.y, u.z);
      else s.position.set(u.x * (.6 + life * .6) + Math.sin(t * 1.3 + u.at * 9) * .07, u.y + life * 1.5, u.z);
      s.material.opacity = Math.min(1, shine * 1.5);
      s.material.rotation = u.at * 3 + t * .4;
      s.scale.setScalar(u.size * (.55 + shine * .6));
    });
    move(0);
    return move;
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
    const headless = c.headpart === 'headless';
    if (headless) head.forEach(m => { m.visible = false; });
    // hats and hair still sit where the head would be, so they float above a headless neck
    hair(c.hair, add); hat(c.hat, add);
    // face accessories are normally painted on the head, so give them a shape of their own
    if (headless && c.face === 'shades') {
      [-1, 1].forEach(x => { add(block(.34, .17, .07, .04), '#15171c', x * .21, 3.73, .45); add(block(.05, .05, .5, .02), '#15171c', x * .41, 3.77, .23); });
      add(block(.14, .045, .05, .015), '#15171c', 0, 3.77, .45);
    }
    if (headless && c.face === 'mustache') [-1, 1].forEach(x => { add(block(.27, .09, .08, .04), '#4a2c17', x * .12, 3.48, .45).rotation.z = -x * .3; });
    head.push(...g.children.slice(before));
    // body: square torso, with arms and legs half its width
    const start = g.children.length;
    const top = SHIRTS[c.shirt], bottom = PANTS[c.pants];
    if (top) c.torso = c.arms = top.color;
    const rider = key => c[key] === 'rider' + key.replace('part', '');
    const slim = key => c[key] === 'slim' + key.replace('part', '');
    if (rider('torsopart')) c.torso = '#23252e';
    if (rider('armpart')) c.arms = '#2d303a';
    if (rider('legpart')) c.legs = '#1c1e25';
    // shorts and socks leave skin showing, in the leg colour
    if (bottom && bottom.color) c.legs = bottom.color;
    backItem(c.back, add);
    extras.push(...g.children.slice(start));
    const type = key => rider(key) ? 'rider' : slim(key) ? 'slim' : 'block';
    const T = BODIES.torso[type('torsopart')], A = BODIES.arm[type('armpart')], L = BODIES.leg[type('legpart')];
    const smooth = m => { m.material.flatShading = false; m.material.side = THREE.DoubleSide; return m; };
    const part = (shape, tall, col, x, y) => shape.rings ? smooth(add(loft(shape.rings), col, x, y, 0))
      : add(block(shape.half ? shape.half * 2 - .001 : .775, tall, .79, .02), col, x, y, 0);
    // clothes go on the front and back: flat on a block, wrapped round a shaped part
    const wear = (m, shape, w, h, item, name) => {
      if (!shape.rings) return print(m, w, h, item, name);
      [false, true].forEach(back => {
        const cv = document.createElement('canvas'); cv.width = cv.height = 256;
        item.draw(cv.getContext('2d'), name, back);
        m.add(new THREE.Mesh(loft(shape.rings, back ? Math.PI / 2 : -Math.PI / 2, Math.PI, .006),
          new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, roughness: .65 })));
      });
    };
    const shoulder = T.half + .05;
    const torso = part(T, 1.59, c.torso, 0, 2.405);
    [-1, 1].forEach((s, side) => {
      arms[side] = [part(A, 1.59, c.arms, s * (T.half + A.half + (A.rings ? -.035 : .05)), 2.405)];
      // legs run slightly up into the torso so breathing never opens a gap
      legs[side] = part(L, 1.635, c.legs, s * L.x, .8175);
    });
    if (top) { wear(torso, T, 1.56, 1.57, top, 'torso'); arms.forEach(([m]) => wear(m, A, .75, 1.57, top, 'arm')); }
    if (bottom) legs.forEach(m => wear(m, L, .755, 1.615, bottom, 'leg'));
    if (rider('torsopart')) {
      const R = T.rings;
      smooth(deco(torso, band(R, -.66, -.46, .025), '#4a2c17', 0, 0, 0));
      deco(torso, cube(.24, .22, .06), '#c9ccd3', 0, -.56, at(R, -.56)[1] + .05);
      const sash = new THREE.CatmullRomCurve3([[-.45, .66], [-.15, .25], [.12, -.1], [.36, -.46]].map(([px, py]) => {
        const [rx, rz] = at(R, py); return new THREE.Vector3(px, py, rz * Math.sqrt(Math.max(.1, 1 - (px / rx) ** 2)) + .02);
      }));
      deco(torso, new THREE.TubeGeometry(sash, 24, .06, 8), '#8f1d2c', 0, 0, 0);
      // a tall flared collar around the empty neck
      smooth(deco(torso, new THREE.CylinderGeometry(.48, .32, .34, 24, 1, true, Math.PI * .3, Math.PI * 1.4), '#8f1d2c', 0, .9, -.02));
      deco(torso, new THREE.CylinderGeometry(.24, .28, .12, 20), '#0d0e12', 0, .82, 0);
    }
    if (rider('armpart')) arms.forEach(([m]) => {
      const dome = smooth(deco(m, new THREE.SphereGeometry(.4, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), '#555a66', 0, .48, 0));
      dome.scale.set(1, .85, 1);
      smooth(deco(m, band(A.rings, -.74, -.36, .045), '#14151a', 0, 0, 0));
      smooth(deco(m, band(A.rings, -.38, -.31, .065), '#c9ccd3', 0, 0, 0));
    });
    if (rider('legpart')) legs.forEach(m => {
      smooth(deco(m, band(L.rings, -.81, -.2, .03), '#101116', 0, 0, 0));
      smooth(deco(m, band(L.rings, -.22, -.12, .06), '#555a66', 0, 0, 0));
    });
    if (c.neck === 'earbuds') {
      const back = T.front - .395; // sit on the chest of any body type
      const curve = pts => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), 24, .022, 6);
      [-1, 1].forEach(s => deco(torso, curve([[s * .24, .82, .36], [s * .13, .45, .44], [0, .05, .45]]), '#ff9ec4', 0, 0, back));
      deco(torso, curve([[0, .05, .45], [.08, -.4, .46], [.34, -.42, .47]]), '#ff9ec4', 0, 0, back);
      deco(torso, block(.3, .44, .08, .04), '#ff9ec4', .42, -.3, .46 + back); deco(torso, cube(.2, .15, .02), '#1d2222', .42, -.21, .51 + back);
    }
    const held = c.gear === 'pumpkin' ? lantern(arms[1][0]) : null;
    if (held) held.g.rotation.x = 1.35; // stays upright while the arm is held out
    const shine = c.back === 'wings' ? sparkles(g) : null;
    const chest = [torso, ...extras];
    const moving = [...head, ...chest, ...arms.flat(), ...legs];
    moving.forEach(m => { m.userData.rest = { p: m.position.clone(), z: m.rotation.z }; });
    const swing = (m, pivot, a) => {
      const dy = m.userData.rest.p.y - pivot;
      m.position.y = pivot + dy * Math.cos(a);
      m.position.z = dy * Math.sin(a);
      m.rotation.x = a;
    };
    const carry = () => arms[1].forEach(m => swing(m, 3, -1.35));
    if (held) { carry(); held.flicker(0); }
    // Idle pose at t seconds: breathe, sway the arms, blink. Legs stay planted.
    g.userData.idle = t => {
      const breath = Math.sin(t * 2.2);
      chest.forEach(m => { m.position.y = m.userData.rest.p.y + breath * .025; });
      head.forEach(m => { m.position.y = m.userData.rest.p.y + breath * .045; });
      arms.forEach((parts, side) => {
        if (held && side) { held.flicker(t); return carry(); }
        const s = side ? 1 : -1, sway = (breath + 1) * .025;
        // turn each arm around its shoulder, where it meets the torso
        parts.forEach(m => {
          const { p, z } = m.userData.rest, dx = p.x - s * shoulder, dy = p.y - 3, a = s * sway;
          m.position.x = s * shoulder + dx * Math.cos(a) - dy * Math.sin(a);
          m.position.y = 3 + dx * Math.sin(a) + dy * Math.cos(a) + breath * .025;
          m.rotation.z = z + a;
        });
      });
      g.userData.blink(t % 3.6 > 3.45);
      if (shine) shine(t);
    };
    // Running pose for games: swing limbs at the hips and shoulders, or lift the arms mid-jump
    g.userData.walk = (phase, amount, air) => {
      moving.forEach(m => { const { p, z } = m.userData.rest; m.position.copy(p); m.rotation.set(0, 0, z); });
      const up = Number(air) || 0; // 0 on the ground to 1 in the air, so jumping eases in and out
      [-1, 1].forEach((s, side) => {
        const run = Math.sin(phase) * .7 * amount * s;
        swing(legs[side], 1.6, run + (s * .45 - run) * up);
        if (!(held && side)) arms[side].forEach(m => swing(m, 3, -run + (run - 2.6) * up));
      });
      if (held) { carry(); held.flicker(phase / 11); }
      if (shine) shine(phase / 11);
    };
    // Sword fighting: the right hand, and a swing around its shoulder
    g.userData.hand = arms[0][0];
    g.userData.swing = angle => {
      const m = arms[0][0], { p } = m.userData.rest, dy = p.y - 3;
      m.position.y = 3 + dy * Math.cos(angle); m.position.z = dy * Math.sin(angle); m.rotation.set(angle, 0, 0);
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
  const dispose = m => m.userData.shut.dispose() || m.traverse(o => { if (o.isSprite) { o.material.map.dispose(); o.material.dispose(); } if (o.isMesh) { o.geometry.dispose(); if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });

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
    cam.position.set(0, 2.75, 10.8); cam.lookAt(0, 2.2, 0); // room for tall hats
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
