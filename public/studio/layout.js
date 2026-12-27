// Studio panels: drag a panel by its title to the left or right side, or leave it floating.
(() => {
  const KEY = 'corex-panels';
  const START = { left: ['toolbox', 'output'], right: ['explorer', 'properties'], float: {}, width: { left: 230, right: 280 } };
  const editor = document.getElementById('editor');
  const docks = { left: document.getElementById('dockLeft'), right: document.getElementById('dockRight') };
  const panels = Object.fromEntries([...document.querySelectorAll('.panel')].map(p => [p.dataset.panel, p]));
  let layout = JSON.parse(JSON.stringify(START));
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved && Object.keys(panels).every(id => saved.left.includes(id) || saved.right.includes(id) || saved.float[id])) layout = saved;
  } catch (e) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(layout)); } catch (e) {} };
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

  function place(p, box) {
    Object.assign(p.style, { left: clamp(box.x, 0, Math.max(0, innerWidth - 80)) + 'px', top: clamp(box.y, 0, Math.max(0, innerHeight - 40)) + 'px', width: box.w + 'px', height: box.h + 'px' });
  }
  function apply() {
    for (const side of ['left', 'right']) {
      docks[side].style.width = layout.width[side] + 'px';
      layout[side].forEach(id => { const p = panels[id]; p.classList.remove('float'); p.removeAttribute('style'); docks[side].append(p); });
    }
    for (const [id, box] of Object.entries(layout.float)) { const p = panels[id]; p.classList.add('float'); editor.append(p); place(p, box); }
  }
  function take(id) {
    for (const side of ['left', 'right']) layout[side] = layout[side].filter(x => x !== id);
    delete layout.float[id];
  }

  for (const [id, p] of Object.entries(panels)) {
    const title = p.querySelector('h3');
    title.onpointerdown = e => {
      if (e.button !== 0) return;
      e.preventDefault(); title.setPointerCapture(e.pointerId);
      const r = p.getBoundingClientRect(), from = { x: e.clientX, y: e.clientY };
      const grab = { x: Math.min(e.clientX - r.left, 180), y: e.clientY - r.top };
      let box = null, hints = [];
      const target = e => e.clientX < 110 || (docks.left.children.length && e.clientX < docks.left.getBoundingClientRect().right) ? 'left'
        : e.clientX > innerWidth - 110 || (docks.right.children.length && e.clientX > docks.right.getBoundingClientRect().left) ? 'right' : null;
      title.onpointermove = e => {
        if (!box && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 5) return;
        if (!box) {
          box = { w: layout.float[id] ? r.width : 260, h: layout.float[id] ? r.height : 280 };
          p.classList.add('float', 'dragging'); editor.append(p); title.setPointerCapture(e.pointerId);
          hints = ['left', 'right'].map(side => { const h = document.createElement('div'); h.className = 'edgeHint'; h.style[side] = 0; editor.append(h); return h; });
        }
        box.x = e.clientX - grab.x; box.y = e.clientY - grab.y; place(p, box);
        const side = target(e);
        hints.forEach((h, i) => { h.style.background = side === ['left', 'right'][i] ? '#ff8a3d66' : ''; });
      };
      title.onpointerup = title.onpointercancel = e => {
        title.onpointermove = title.onpointerup = title.onpointercancel = null;
        hints.forEach(h => h.remove()); p.classList.remove('dragging');
        if (!box) return;
        const side = target(e);
        take(id);
        if (side) {
          const at = layout[side].findIndex(other => { const o = panels[other].getBoundingClientRect(); return e.clientY < o.top + o.height / 2; });
          layout[side].splice(at < 0 ? layout[side].length : at, 0, id);
        } else layout.float[id] = box;
        apply(); save();
      };
    };
    // remember the size of a floating panel after you stretch it
    p.addEventListener('pointerup', () => {
      const box = layout.float[id];
      if (box && p.offsetWidth) { box.w = p.offsetWidth; box.h = p.offsetHeight; save(); }
    });
  }
  document.querySelectorAll('.sizer').forEach(bar => bar.onpointerdown = e => {
    const side = bar.dataset.side;
    e.preventDefault(); bar.setPointerCapture(e.pointerId);
    bar.onpointermove = m => { layout.width[side] = clamp(side === 'left' ? m.clientX : innerWidth - m.clientX, 160, innerWidth * .4); docks[side].style.width = layout.width[side] + 'px'; };
    bar.onpointerup = bar.onpointercancel = () => { bar.onpointermove = null; save(); };
  });
  document.getElementById('resetLayout').onclick = () => { layout = JSON.parse(JSON.stringify(START)); apply(); save(); };
  apply();
})();
