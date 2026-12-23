// node test/clips.test.js
const assert = require('node:assert');
const { addItem, KEEP, KEEP_CHARS } = require('../docs/clips.js');
const items = [];
for (let i = 0; i < KEEP + 5; i++) addItem(items, { text: 'Text ' + i });
assert.equal(items.length, KEEP);
assert.equal(items[0].text, 'Text ' + (KEEP + 4)); // neueste zuerst
for (let i = 0; i < 9; i++) addItem(items, { text: 'x'.repeat(60000) });
assert.equal(items.reduce((s, i) => s + i.text.length, 0), KEEP_CHARS); // fünf große passen, der Rest fällt heraus
const one = [];
addItem(one, { text: 'y'.repeat(KEEP_CHARS + 1) });
assert.equal(one.length, 1); // der neueste bleibt immer
console.log('OK');
