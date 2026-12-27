// Sky, sunlight and shadows shared by the games and the studio.
const Light = (() => {
  function apply(renderer, scene) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const c = document.createElement('canvas'); c.width = 4; c.height = 256;
    const x = c.getContext('2d'), sky = x.createLinearGradient(0, 0, 0, 256);
    sky.addColorStop(0, '#4f93d9'); sky.addColorStop(.6, '#a9d6f5'); sky.addColorStop(1, '#dcebf5');
    x.fillStyle = sky; x.fillRect(0, 0, 4, 256);
    scene.background = new THREE.CanvasTexture(c);
    scene.fog = new THREE.Fog('#b9dcf3', 90, 380);
    scene.add(new THREE.HemisphereLight('#cfe4ff', '#6b6257', .62));
    const sun = new THREE.DirectionalLight('#ffefd2', .8);
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0004; sun.shadow.normalBias = .03;
    Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 220 });
    scene.add(sun, sun.target);
    return {
      // keeps the shadows sharp around whatever you're looking at
      follow(at) { sun.target.position.copy(at); sun.position.set(at.x + 35, at.y + 70, at.z + 25); },
      dispose() { if (sun.shadow.map) sun.shadow.map.dispose(); scene.background.dispose(); }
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
