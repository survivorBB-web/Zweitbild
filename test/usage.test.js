// node test/usage.test.js
const assert = require('node:assert'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { open, LIMIT } = require('../usage.js');
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'zb-')), 'verbrauch.json');
const day = 864e5, t = Date.parse('2026-12-23T12:00:00Z');
let add = open(file);
assert.deepEqual(add(0, t), { bytes: 0, limit: LIMIT, paused: false });
assert.equal(add(500e9, t).bytes, 500e9);
assert.equal(add(498.9e9, t + 10 * day).paused, false);
assert.equal(add(0.1e9, t + 10 * day).paused, true); // genau 999 GB
add = open(file); // Neustart
assert.equal(add(0, t + 10 * day).paused, true);
assert.equal(add(0, t + 30 * day).paused, true);
assert.deepEqual(add(0, t + 32 * day), { bytes: 499e9, limit: LIMIT, paused: false }); // alte Tage fallen heraus
console.log('OK');
