// Playing in a VR headset (Meta Quest, or a PC headset through SteamVR) with WebXR.
// First version: look around, walk, turn, jump, and hold and use tools.
// Menus, chat and game GUIs are flat page overlays, so they don't show inside the headset yet.
const VR = (() => {
  let rig = null, session = null, turned = false, held = [], tool = null, toolKey = '', hooks = null;
  // phones can say they do VR, but they have no controllers to play with
  const phone = /Android|iPhone|iPad/.test(navigator.userAgent) && !/OculusBrowser|Quest/.test(navigator.userAgent);
  const ready = navigator.xr && !phone ? navigator.xr.isSessionSupported('immersive-vr').catch(() => false) : Promise.resolve(false);
  let supported = false;
  ready.then(yes => { supported = yes; });

  const paint = colour => new THREE.MeshLambertMaterial({ color: colour });
  function makeHand(colour) {
    const g = new THREE.Group();
    const palm = new THREE.Mesh(new THREE.BoxGeometry(.075, .05, .1), paint(colour));
    const cuff = new THREE.Mesh(new THREE.BoxGeometry(.085, .065, .11), paint('#2a2d35'));
    cuff.position.z = .1; g.add(palm, cuff);
    return g;
  }

  // h: what the game gives us (see obby.js)
  async function enter(h) {
    if (session) return;
    hooks = h;
    const { renderer, scene, cam } = h;
    const next = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor'] });
    session = next;
    renderer.xr.enabled = true;
    // 'local' starts at your head, so it works sitting or standing and at any height
    renderer.xr.setReferenceSpaceType('local');
    renderer.xr.setFramebufferScaleFactor(h.sharpness());
    rig = new THREE.Group(); rig.add(cam); scene.add(rig);
    rig.rotation.y = h.heading();
    held = [0, 1].map(i => {
      const grip = renderer.xr.getControllerGrip(i), line = renderer.xr.getController(i);
      const hand = makeHand(h.skin);
      grip.add(hand); rig.add(grip, line);
      const spot = { grip, hand, side: '' };
      spot.joined = e => { spot.side = e.data.handedness; };
      line.addEventListener('connected', spot.joined);
      spot.line = line;
      return spot;
    });
    h.entered();
    await renderer.xr.setSession(next);
    // added after the 3D engine's own listener, so it has finished tidying up first
    next.addEventListener('end', () => left(next));
  }
  function left(which) {
    if (session !== which) return;
    const { renderer, scene, cam } = hooks;
    dropTool();
    held.forEach(s => { s.line.removeEventListener('connected', s.joined); s.grip.remove(s.hand); rig.remove(s.grip, s.line); s.hand.children.forEach(m => { m.geometry.dispose(); m.material.dispose(); }); });
    held = []; rig.remove(cam); scene.remove(rig); rig = null; session = null;
    renderer.xr.enabled = false; cam.scale.set(1, 1, 1);
    hooks.exited();
  }
  const exit = () => { if (session) session.end().catch(() => {}); };

  function dropTool() { if (tool) tool.parent && tool.parent.remove(tool); tool = null; toolKey = ''; }

  // which buttons were down last frame, so a press only counts once
  const before = {};
  function pressed(name, down) { const fresh = down && !before[name]; before[name] = down; return fresh; }

  // Before the game moves: read the controllers
  function read(stick) {
    if (!session) return;
    let x = 0, y = 0;
    for (const source of session.inputSources) {
      const pad = source.gamepad;
      if (!pad) continue;
      const ax = pad.axes[2] || 0, ay = pad.axes[3] || 0, down = i => !!(pad.buttons[i] && pad.buttons[i].pressed);
      if (source.handedness === 'left') {
        if (Math.hypot(ax, ay) > .15) { x = ax; y = ay; }
      } else if (source.handedness === 'right') {
        // snap turns: turning smoothly makes many people dizzy
        if (!turned && Math.abs(ax) > .7) { rig.rotation.y -= Math.sign(ax) * Math.PI / 6; turned = true; }
        if (Math.abs(ax) < .3) turned = false;
        if (pressed('jump', down(4))) hooks.jump();
        if (pressed('leave', down(5))) exit();
        if (pressed('use', down(0))) hooks.use();
        if (pressed('next', down(1))) hooks.nextTool();
      }
    }
    stick.x = x; stick.y = y;
  }

  const ahead = new THREE.Vector3(), turn = new THREE.Quaternion();
  // Each frame: stand the headset where the character is. Returns the way the head faces.
  function place(feet, eye, size, slot, build, toolScale) {
    rig.position.set(feet.x, feet.y + eye, feet.z);
    rig.scale.setScalar(size);
    rig.updateMatrixWorld(true);
    const right = held.find(s => s.side === 'right');
    const key = right && slot ? String(slot) : '';
    if (key !== toolKey) {
      dropTool();
      if (key) {
        tool = build(); toolKey = key;
        tool.rotation.set(0, Math.PI, 0);
        right.grip.add(tool);
      }
    }
    if (tool) tool.scale.setScalar(toolScale / size);
    hooks.cam.getWorldQuaternion(turn);
    ahead.set(0, 0, -1).applyQuaternion(turn);
    return Math.atan2(-ahead.x, -ahead.z);
  }

  return { ready, supported: () => supported, on: () => !!session, enter, exit, read, place };
})();
