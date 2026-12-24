// Tasten des Stream Decks. Das Gerät schickt nur den Namen einer Taste; was sie tut, legt allein dieser PC fest.
const READY = { // Tastencodes von Windows
  play: { name: 'Play / Pause', keys: [0xB3] },
  prev: { name: 'Voriger Titel', keys: [0xB1] },
  next: { name: 'Nächster Titel', keys: [0xB0] },
  down: { name: 'Leiser', keys: [0xAE], twice: true },
  up: { name: 'Lauter', keys: [0xAF], twice: true },
  silent: { name: 'PC stumm', keys: [0xAD] },
  mic: { name: 'Mikro stumm' },
  hush: { name: 'Sounds stoppen' },
  shot: { name: 'Screenshot' },
  desktop: { name: 'Desktop zeigen', keys: [0x5B, 0x44] },
  swap: { name: 'Fenster wechseln', keys: [0x12, 0x09] },
  tasks: { name: 'Task-Manager', keys: [0x11, 0x10, 0x1B] },
  lock: { name: 'PC sperren' },
};
const MAX = 60;

// Lässt nur Tasten durch, die vollständig und ungefährlich sind. Adressen: nur http und https.
function clean(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  return list.filter((b) => {
    if (!b || typeof b.id !== 'string' || !/^[\w-]{1,40}$/.test(b.id) || seen.has(b.id) || typeof b.name !== 'string') return false;
    const fits = { ready: () => Object.hasOwn(READY, b.what), open: () => typeof b.what === 'string' && /^[a-z]:\\/i.test(b.what),
      web: () => /^https?:$/.test(URL.parse(b.what)?.protocol), keys: () => Array.isArray(b.what) && b.what.length > 0 && b.what.length <= 5 && b.what.every((c) => Number.isInteger(c) && c > 0 && c < 255) };
    if (!Object.hasOwn(fits, b.type) || !fits[b.type]()) return false;
    seen.add(b.id);
    return true;
  }).slice(0, MAX).map(({ id, name, type, what }) => ({ id, name: name.trim().slice(0, 40) || 'Taste', type, what }));
}

// „spotify.com“ wird zu https://spotify.com/. Leer heißt ungültig.
function address(text) {
  const s = text.trim(), url = URL.parse(/^[a-z][\w+.-]*:\/\//i.test(s) ? s : 'https://' + s);
  return url && /^https?:$/.test(url.protocol) && /\.|^localhost$/.test(url.hostname) ? url.href : '';
}
const starter = () => Object.keys(READY).map((k) => ({ id: k, name: READY[k].name, type: 'ready', what: k }));

if (typeof module === 'object') module.exports = { READY, clean, address, starter };
