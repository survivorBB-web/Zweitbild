// node test/deck.test.js
const assert = require('node:assert');
const { clean, address, starter, READY } = require('../deck.js');
const { level, PEAK, VOICE_LIKE } = require('../sound.js');
assert.equal(clean(starter()).length, Object.keys(READY).length);
const ok = { id: 'a', name: 'Spiel', type: 'open', what: 'C:\\Spiele\\x.exe' };
assert.deepEqual(clean([ok]), [ok]);
for (const bad of [null, { ...ok, id: '../x' }, { ...ok, what: '\\\\server\\x.exe' }, { ...ok, type: 'constructor' }, { ...ok, type: 'web', what: 'file:///c:/x' }, { ...ok, type: 'web', what: 'javascript:1' },
  { ...ok, type: 'keys', what: [] }, { ...ok, type: 'keys', what: ['1 2'] }, { ...ok, type: 'ready', what: 'toString' }]) assert.deepEqual(clean([bad]), [], JSON.stringify(bad));
assert.equal(clean([ok, ok]).length, 1);
assert.equal(address('spotify.com'), 'https://spotify.com/');
assert.equal(address('http://localhost:3000/a'), 'http://localhost:3000/a');
for (const bad of ['', 'nur Text', 'file:///c:/x', 'javascript://a.b/%0aalert(1)', 'C:\\x']) assert.equal(address(bad), '', bad);
// Lautstärke: leise wird lauter, übersteuert wird leiser, Stille bleibt still
const tone = (a) => Float32Array.from({ length: 48000 }, (_, i) => a * Math.sin(i / 10));
const after = (a) => level([tone(a)], 48000) * a;
assert.ok(Math.abs(after(.9) - after(.05)) < .01, 'laut und leise klingen danach gleich laut');
assert.ok(after(.9) <= PEAK && after(.9) / Math.SQRT2 <= VOICE_LIKE + .001);
const click = new Float32Array(48000); click[100] = 1;
assert.equal(level([click], 48000), PEAK);
assert.equal(level([new Float32Array(100)], 48000), 0);
console.log('OK deck, sound');
