// Parts built in CoreX. The studio and the games both use this, so they look the same.
const Parts = (() => {
  function grid() {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d');
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, 128, 128);
    x.fillStyle = '#e8e8e8'; x.fillRect(0, 0, 64, 64); x.fillRect(64, 64, 64, 64);
    x.strokeStyle = '#0003'; x.lineWidth = 2;
    for (let i = 0; i <= 128; i += 32) { x.strokeRect(i, -2, 0, 132); x.strokeRect(-2, i, 132, 0); }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(16, 16); t.anisotropy = 8;
    return t;
  }
  // Every part is a 1x1x1 shape stretched to its size
  function geometry(shape) {
    if (shape === 'ball') return new THREE.SphereGeometry(.5, 24, 16);
    if (shape === 'cylinder') return new THREE.CylinderGeometry(.5, .5, 1, 24);
    if (shape === 'wedge') {
      const side = new THREE.Shape([[-.5, -.5], [.5, -.5], [.5, .5]].map(p => new THREE.Vector2(...p)));
      const g = new THREE.ExtrudeGeometry(side, { depth: 1, bevelEnabled: false });
      g.translate(0, 0, -.5); g.rotateY(-Math.PI / 2);
      return g;
    }
    return new THREE.BoxGeometry(1, 1, 1);
  }
  function make(d) {
    const material = new THREE.MeshStandardMaterial({ color: d.color, roughness: .8, flatShading: d.shape === 'wedge' });
    if (d.grid) material.map = grid();
    const m = new THREE.Mesh(geometry(d.shape), material);
    m.name = d.name; m.userData = { shape: d.shape, grid: !!d.grid };
    m.position.set(...d.pos); m.scale.set(...d.size); m.rotation.set(...d.rot.map(THREE.MathUtils.degToRad));
    if (d.shape === 'spawn') {
      const mark = new THREE.Mesh(new THREE.CircleGeometry(.32, 6), new THREE.MeshBasicMaterial({ color: '#ff8a3d' }));
      mark.rotation.x = -Math.PI / 2; mark.position.y = .51; m.add(mark);
    }
    return m;
  }
  return { make };
})();
