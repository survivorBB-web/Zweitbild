// node test/pair.test.js [netz]   Mit „netz“ laufen die Nachrichten über die echten Vermittler.
const assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const src = ['link.js', 'pair.js'].map((f) => fs.readFileSync(path.join(__dirname, '../docs', f), 'utf8')).join('\n');
const { offerCode, enterCode, newKey, newCode, element, P, openLink } = new Function(src + '\nreturn { offerCode, enterCode, newKey, newCode, element, P, openLink };')();
const ears = new Set(), log = [];
const bus = async (_key, onMessage, onState = () => {}) => {
  ears.add(onMessage); setTimeout(() => onState(true), 5);
  return { send: async (m) => { log.push(m); const s = JSON.stringify(m); ears.forEach((f) => setTimeout(() => f(JSON.parse(s)), 2)); }, close: () => ears.delete(onMessage) };
};
const open = process.argv[2] === 'netz' ? openLink : bus;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  assert.match(newCode(), /^\d{6}$/);
  // P ist wirklich eine sichere Primzahl (Fermat-Probe für P und (P-1)/2)
  const pow = (b, e, m) => { let r = 1n; for (b %= m; e; e >>= 1n, b = b * b % m) if (e & 1n) r = r * b % m; return r; };
  assert.equal(P.toString(2).length, 2048);
  for (const q of [P, (P - 1n) / 2n]) assert.equal(pow(3n, q - 1n, q), 1n);
  for (const bad of ['0', '1', (P - 1n).toString(16), P.toString(16), 'x', '', null]) assert.throws(() => element(bad));

  const key = newKey();
  let done = 0, ja = true, gemeldet = 0, bedenkzeit = 0;
  const host = await offerCode('123456', key, async () => { done++; await wait(bedenkzeit); return ja; }, open);
  if (open !== bus) await wait(3000);
  const t = Date.now();
  assert.equal(await enterCode('123456', open, 8000, () => gemeldet++), key);
  assert.equal(gemeldet, 1);
  console.log('richtiger Code:', Date.now() - t, 'ms');
  assert.equal(done, 1);
  assert(!JSON.stringify(log).includes(key) && !JSON.stringify(log).includes('123456'), 'Schlüssel oder Code lief offen über den Kanal');
  await assert.rejects(enterCode('123457', open), /wrong/);
  assert.equal(done, 1);
  ja = false; // am PC abgelehnt: der Schlüssel geht nie auf den Weg
  const before = log.length;
  await assert.rejects(enterCode('123456', open), /denied/);
  assert.equal(done, 2);
  assert(!log.slice(before).some((m) => m.t === 'pair-key'));
  ja = true;
  if (open === bus) {
    const other = await offerCode('999999', newKey(), async () => true, open); // zweiter PC wartet auf demselben Kanal
    assert.equal(await enterCode('123456', open), key);
    bedenkzeit = 2500; // der Klick am PC dauert, der andere PC meldet derweil „falsch“, mal vor und mal nach dem richtigen
    const spaeter = async (m) => { if (m.t === 'pair-wait') for (const f of ears) f({ t: 'pair-no', id: m.id }); if (m.t === 'pair-y') setTimeout(() => ears.forEach((f) => f({ t: 'pair-no', id: m.id })), 0); };
    ears.add(spaeter);
    assert.equal(await enterCode('123456', open), key);
    ja = false;
    await assert.rejects(enterCode('123456', open), /denied/);
    ja = true; bedenkzeit = 0; ears.delete(spaeter);
    other.close();
    for (let i = 0; i < 9; i++) await assert.rejects(enterCode('00000' + i, open, 500), /wrong/);
    await assert.rejects(enterCode('123456', open, 500), /silent/); // nach 10 falschen in einer Minute schweigt der PC
    host.close();
    await assert.rejects(enterCode('123456', open, 500), /silent/); // Code nicht mehr angezeigt
  } else host.close();
  console.log('OK');
  process.exit();
})().catch((e) => { console.error(e); process.exit(1); });
