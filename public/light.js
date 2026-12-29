// Sky, sunlight and shadows shared by the games and the studio.
const Light = (() => {
  function apply(renderer, scene, night) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const c = document.createElement('canvas'); c.width = 4; c.height = 256;
    const x = c.getContext('2d'), sky = x.createLinearGradient(0, 0, 0, 256);
    const colors = night ? ['#03040b', '#0c1022', '#1a2036'] : ['#4f93d9', '#a9d6f5', '#dcebf5'];
    [0, .6, 1].forEach((at, i) => sky.addColorStop(at, colors[i]));
    x.fillStyle = sky; x.fillRect(0, 0, 4, 256);
    scene.background = new THREE.CanvasTexture(c);
    scene.fog = new THREE.Fog(night ? '#121729' : '#b9dcf3', 90, 380);
    const fill = new THREE.HemisphereLight(night ? '#5a6aa8' : '#cfe4ff', night ? '#14121c' : '#6b6257', night ? .22 : .62);
    scene.add(fill);
    const sun = new THREE.DirectionalLight(night ? '#8fa6ff' : '#ffefd2', night ? .16 : .8);
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0004; sun.shadow.normalBias = .03;
    Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 220 });
    scene.add(sun, sun.target);
    return {
      // keeps the shadows sharp around whatever you're looking at
      // graphics setting: shadow detail, or 0 for none
      shadows(size) {
        sun.castShadow = size > 0;
        if (size && sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
      },
      follow(at) { sun.target.position.copy(at); sun.position.set(at.x + 35, at.y + 70, at.z + 25); },
      dispose() { scene.remove(fill, sun, sun.target); if (sun.shadow.map) sun.shadow.map.dispose(); scene.background.dispose(); }
    };
  }
  // flat printed things (faces, clothes, wings) don't cast shadows
  function mark(root) {
    root.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = !/Plane|Circle/.test(o.geometry.type) && !o.userData.noShadow;
      o.receiveShadow = !o.material.transparent;
    });
  }
  return { apply, mark };
})();
