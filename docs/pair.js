// Koppeln mit 6-stelligem Code. PC und Gerät treffen sich auf einem gemeinsamen, öffentlichen Kanal und einigen sich
// mit SPEKE (ISO/IEC 11770-4) auf einen Sitzungsschlüssel, in den der Code eingeht. Wer mitliest, kann den Code daraus
// nicht durchprobieren; wer rät, hat pro Anfrage einen Versuch. Erst danach schickt der PC den langen Schlüssel.
const LOBBY = 'koppeln-1';
// 2048-Bit-Gruppe 14 aus RFC 3526
const P = BigInt('0xFFFFFFFFFFFFFFFFC90FDAA22168C234C4C6628B80DC1CD129024E088A67CC74020BBEA63B139B22514A08798E3404DDEF9519B3CD3A431B302B0A6DF25F14374FE1356D6D51C245E485B576625E7EC6F44C42E9A637ED6B0BFF5CB6F406B7EDEE386BFB5A899FA5AE9F24117C4B1FE649286651ECE45B3DC2007CB8A163BF0598DA48361C55D39A69163FA8FD24CF5F83655D23DCA3AD961C62F356208552BB9ED529077096966D670C354E4ABC9804F1746C08CA18217C32905E462E36CE3BE39E772C180E86039B2783A2EC07A28FB5C55DF06F4C52C9DE2BCBF6955817183995497CEA956AE515D2261898FA051015728E5A8AACAA68FFFFFFFFFFFFFFFF');

const toHex = (u8) => Array.from(u8, (b) => b.toString(16).padStart(2, '0')).join('');
function power(base, exp) {
  let r = 1n;
  for (base %= P; exp; exp >>= 1n, base = base * base % P) if (exp & 1n) r = r * base % P;
  return r;
}
async function base(code) {
  let hex = '';
  for (let i = 0; i < 9; i++) hex += toHex(await derive(code, 'code' + i));
  return power(BigInt('0x' + hex), 2n);
}
const secret = () => BigInt('0x' + toHex(crypto.getRandomValues(new Uint8Array(32))));
function element(hex) {
  if (typeof hex !== 'string' || !/^[0-9a-f]{1,512}$/.test(hex)) throw new Error('ungültig');
  const v = BigInt('0x' + hex);
  if (v <= 1n || v >= P - 1n) throw new Error('ungültig');
  return v;
}
// Sitzungsschlüssel aus gemeinsamem Wert und allem, was ausgetauscht wurde
const session = async (shared, id, x, y) => toHex(await derive([shared.toString(16), id, x, y].join('/'), 'sitzung'));
const proof = async (s) => toHex(await derive(s, 'beweis'));
const boxKey = async (s) => crypto.subtle.importKey('raw', await derive(s, 'paket'), 'AES-GCM', false, ['encrypt', 'decrypt']);

const newCode = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');

// PC-Seite: beantwortet Anfragen, solange der Code zu sehen ist. Den Schlüssel gibt es erst, wenn allow() am PC mit Ja beantwortet ist.
async function offerCode(code, key, allow, open = openLink) {
  const g = await base(code), waiting = new Map();
  let tries = [], link;
  const onMessage = async (m) => {
    if (typeof m?.id !== 'string' || m.id.length > 40) return;
    if (m.t === 'pair' && !waiting.has(m.id)) {
      if (waiting.size > 20) waiting.delete(waiting.keys().next().value);
      waiting.set(m.id, null);
      const mine = secret(), y = power(g, mine).toString(16);
      waiting.set(m.id, { y, s: await session(power(element(m.x), mine), m.id, m.x, y) });
      await link.send({ t: 'pair-y', id: m.id, y });
    }
    if (m.t === 'pair-ok') {
      const w = waiting.get(m.id);
      if (!w || w.y !== m.y) return;
      waiting.delete(m.id); // ein Versuch je Anfrage
      tries = tries.filter((t) => Date.now() - t < 60000);
      if (tries.length >= 10) return; // höchstens 10 falsche je Minute, darüber antwortet der PC nicht mehr
      tries.push(Date.now()); // vor dem Prüfen zählen, sonst rutschen gleichzeitige Versuche durch
      if (m.proof !== await proof(w.s)) return void await link.send({ t: 'pair-no', id: m.id });
      tries.pop();
      await link.send({ t: 'pair-wait', id: m.id });
      if (!await allow()) return void await link.send({ t: 'pair-no', id: m.id, denied: true });
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const box = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await boxKey(w.s), new TextEncoder().encode(key));
      await link.send({ t: 'pair-key', id: m.id, box: toB64(new Uint8Array([...iv, ...new Uint8Array(box)])) });
    }
  };
  return (link = await open(LOBBY, (m) => onMessage(m).catch(() => {})));
}

// Geräte-Seite: liefert den langen Schlüssel oder wirft 'offline', 'silent' (kein PC), 'wrong' (Code falsch) oder 'denied' (am PC abgelehnt).
// onWait meldet, dass der Code stimmt und der PC auf das Ja wartet.
async function enterCode(code, open = openLink, ms = 8000, onWait = () => {}) {
  const g = await base(code), mine = secret(), id = newKey(), x = power(g, mine).toString(16), sessions = [];
  let link, no = '', waiting = false, end = Infinity, isOpen, done;
  const online = new Promise((r) => { isOpen = r; }), result = new Promise((r) => { done = r; });
  const wait = (t) => new Promise((r) => setTimeout(r, t));
  const onMessage = async (m) => {
    if (m?.id !== id) return;
    if (m.t === 'pair-y' && sessions.length < 20) { // mehrere PCs können gleichzeitig warten, nur einer kennt den Code
      const s = await session(power(element(m.y), mine), id, x, m.y);
      sessions.push(s);
      await link.send({ t: 'pair-ok', id, y: m.y, proof: await proof(s) });
    }
    // Andere PCs, die gerade auch einen Code zeigen, melden „falsch“. Sobald einer den Code bestätigt hat, zählt nur noch dessen Antwort.
    if (m.t === 'pair-wait' && !waiting && no !== 'denied') { waiting = true; no = ''; end = Date.now() + 65000; onWait(); }
    if (m.t === 'pair-no' && m.denied) { no = 'denied'; end = 0; }
    else if (m.t === 'pair-no' && !waiting && !no) { no = 'wrong'; end = Date.now() + 1500; }
    if (m.t === 'pair-key') for (const s of sessions) {
      try {
        const box = fromB64(m.box);
        const key = new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: box.slice(0, 12) }, await boxKey(s), box.slice(12)));
        if (validKey(key)) done(key);
      } catch { /* von einem anderen PC */ }
    }
  };
  try {
    link = await open(LOBBY, (m) => onMessage(m).catch(() => {}), (on) => on && isOpen(true));
    if (!await Promise.race([online, wait(8000)])) throw new Error('offline');
    await wait(300); // der zweite Vermittler darf kurz nachkommen
    end = Date.now() + ms;
    await link.send({ t: 'pair', id, x });
    const early = (async () => { while (Date.now() < end) await wait(100); })();
    const key = await Promise.race([result, early]);
    if (!key) throw new Error(no || 'silent');
    return key;
  } finally { link?.close(); }
}
