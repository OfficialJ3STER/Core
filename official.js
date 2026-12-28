// The two built-in games, as CoreX projects owned by the official account.
// Positions and sizes below are in game units; CoreX works 2.3 times bigger (see public/obby.js).
const S = 2.3;
const round = n => Math.round(n * S * 1000) / 1000;
const part = (name, x, y, z, w, h, d, color) =>
  ({ name, shape: 'block', color, pos: [round(x), round(y), round(z)], size: [round(w), round(h), round(d)], rot: [0, 0, 0], grid: false, mat: 'plastic' });
// y is the height of the top surface
const floor = (x, y, z, w, d, color = '#f4f5f5', name = 'Platform') => part(name, x, y - .5, z, w, 1, d, color);
const check = (x, y, z, w, d) => floor(x, y, z, w, d, '#8a949c', 'Checkpoint');
const lava = (x, y, z, w, h, d) => part('Lava', x, y, z, w, h, d, '#e5352b');

function obby() {
  const out = [check(0, 0, 0, 8, 8)];
  [[0, -7.5], [2, -12.5], [-1, -17.5], [1, -22.5]].forEach(([x, z]) => out.push(floor(x, 0, z, 3, 3, '#38d6c4')));
  out.push(check(0, 0, -29, 6, 5));
  for (let i = 1; i <= 5; i++) out.push(floor(i % 2 ? 1.5 : -1.5, i, -29 - i * 4.6, 3, 2.6, '#ffb020'));
  out.push(check(0, 5, -58, 6, 5), floor(0, 5, -72, 5, 23, '#7b5cd6'));
  [-65, -70, -75, -80].forEach(z => out.push(lava(0, 5.3, z, 5, .6, .7)));
  out.push(check(0, 5, -86, 6, 5));
  [-93, -100, -107].forEach(z => out.push(floor(0, 5, z, 3.5, 3.5, '#2bb24c', 'Mover')));
  out.push(check(0, 5, -114, 6, 5));
  [-124, -136].forEach((z, i) => {
    out.push(floor(0, 5, z, 10, 10, '#34a0e8'), part('Decoration', 0, 5.6, z, .8, 1.2, .8, '#262b33'), part('Spinner', 0, 5.45, z, 9, .5, .5, '#e5352b'));
    if (!i) out.push(floor(0, 5, -130, 3, 2.2));
  });
  out.push(floor(0, 5, -148, 1.2, 12), floor(0, 5, -158, 8, 8, '#ffd84d', 'Finish'),
    part('Decoration', -3.5, 7, -161, .3, 4, .3, '#262b33'), part('Decoration', -2.4, 8.3, -161, 2, 1.2, .15, '#e8761c'));
  return out;
}
const arena = () => [check(0, 0, 0, 36, 36),
  ...[[-9, -9], [9, 9], [-9, 9], [9, -9]].map(([x, z]) => floor(x, 1.5, z, 4, 4, '#8a6a4a')),
  floor(0, .8, 0, 6, 6, '#8a949c')];

module.exports = { 'sky-obby': { name: 'Sky Obby', parts: obby }, 'sword-arena': { name: 'Sword Arena', parts: arena } };
