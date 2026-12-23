// node test/relay.test.js
const assert = require('node:assert');
const { check, fetchServers } = require('../relay.js');
const good = { id: 'a'.repeat(32), secret: 'k1' + 'b'.repeat(60) };
const reply = (status, body) => async () => ({ status, ok: status < 300, json: async () => body });
const answer = { iceServers: [{ urls: ['stun:stun.cloudflare.com:3478'] }, { username: 'u', credential: 'c', urls: [
  'turn:turn.cloudflare.com:3478?transport=udp', 'turn:turn.cloudflare.com:3478?transport=tcp', 'turns:turn.cloudflare.com:5349?transport=tcp',
  'turn:turn.cloudflare.com:443?transport=udp', 'turn:turn.cloudflare.com:80?transport=tcp', 'turns:turn.cloudflare.com:443?transport=tcp'] }] };
(async () => {
  assert.equal(check(good), '');
  assert.match(check({ ...good, id: 'x' }), /Key ID/);
  assert.match(check({ ...good, secret: '' }), /Secret/);
  assert.match(check(), /Key ID/);
  assert.deepEqual(await fetchServers(reply(201, answer), good), [{ username: 'u', credential: 'c',
    urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp'] }]);
  await assert.rejects(fetchServers(reply(401, {}), good), /kennt diese Werte nicht/);
  await assert.rejects(fetchServers(reply(500, {}), good), /500/);
  await assert.rejects(fetchServers(reply(201, {}), good), /keinen Umleitungsserver/);
  await assert.rejects(fetchServers(async () => { throw new Error('x'); }, good), /nicht erreichbar/);
  await assert.rejects(fetchServers(fetch, good), /kennt diese Werte nicht/); // echtes Cloudflare, erfundener Schlüssel
  console.log('OK');
})();
