// node test/arrange.test.js
const assert = require('node:assert');
const { place, edge } = require('../arrange.js');
const pc = { x: 0, y: 0, w: 1920, h: 1080, primary: true }, pad = { w: 2360, h: 1640 };
const at = (cx, cy, mon = [pc], box = pad) => place(box, { cx, cy }, mon);

assert.deepEqual(place(pad, null, [pc]), { x: 1920, y: 0, ...pad }); // ohne Vorgabe rechts daneben
assert.equal(at(-1500, 540).x, -2360);
assert.equal(at(960, -900).y, -1640);
assert.equal(at(960, 2000).y, 1080);
assert.equal(at(3300, 545).y, -280);  // Mitte rastet ein
assert.equal(at(-1200, 540, [pc], { w: 1768, h: 1232 }).x, -1768); // andere Größe, gleiche Seite
// Zwei Monitore: nie überlappend, immer mit gemeinsamer Kante
const two = [pc, { x: 1920, y: 0, w: 1920, h: 1080 }];
for (let cx = -4000; cx < 8000; cx += 333) for (let cy = -4000; cy < 5000; cy += 333) for (const mon of [[pc], two]) {
  const b = at(cx, cy, mon);
  assert(mon.some((m) => edge(b, m)), `keine Kante bei ${cx}/${cy}`);
  assert(!mon.some((m) => b.x < m.x + m.w && m.x < b.x + b.w && b.y < m.y + m.h && m.y < b.y + b.h), `überlappt bei ${cx}/${cy}`);
}
assert.equal(edge(at(-1500, 540), pc).side, 'left');
assert.equal(edge(at(960, -900), pc).side, 'top');
assert.equal(edge({ x: 5000, y: 0, w: 10, h: 10 }, pc), null);
console.log('OK');
