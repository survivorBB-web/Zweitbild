const PAGE = 'https://survivorbb-web.github.io/Zweitbild/';
const $ = (id) => document.getElementById(id);
const peers = new Set(); // { pc, dc, name, size, seen }
let key, link, online = false, stream = null, mode = 'mirror', busy = false, error = '', lastText = '', graceTimer;

// Aufnahme und Umschalten nacheinander, damit sie sich nicht gegenseitig die Spur wegnehmen.
let chain = Promise.resolve();
const inOrder = (fn) => (chain = chain.then(fn).catch((e) => { error = e.message; console.error(e); render(); }));

const live = () => [...peers].filter((p) => p.dc?.readyState === 'open');
const tell = (obj) => live().forEach((p) => p.dc.send(JSON.stringify(obj)));

function render() {
  const names = live().map((p) => p.name || 'Gerät');
  $('status').className = error ? 'bad' : names.length ? 'live' : '';
  $('status').textContent = error || (busy ? 'Bildschirm wird umgeschaltet …'
    : names.length ? `Verbunden: ${names.join(', ')}`
    : online ? 'Bereit. So verbindest du dein iPhone oder iPad:' : 'Keine Verbindung ins Internet.');
  document.querySelectorAll('[data-mode]').forEach((b) => {
    b.setAttribute('aria-pressed', b.dataset.mode === mode);
    b.disabled = busy;
  });
  document.body.classList.toggle('connected', names.length > 0);
  if (names.length !== shown) { shown = names.length; showGuide(false); }
  $('explain').textContent = mode === 'extend'
    ? 'Dein Gerät ist ein zusätzlicher Bildschirm. Schieb Fenster mit der Maus über den rechten Rand hinüber.'
    : 'Dein Gerät zeigt dasselbe wie dieser Bildschirm.';
  pc.viewers(names.length);
}

let shown = 0;
function showGuide(on) {
  document.body.classList.toggle('adding', on);
  $('more').textContent = on ? 'Zurück' : 'Weiteres Gerät verbinden';
}

// ---- Bild ----
async function capture() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  if (!peers.size) return;
  stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 60 }, audio: false });
  const [track] = stream.getVideoTracks();
  track.contentHint = 'motion'; // gemessen: 53 ms statt 133 ms Verzögerung, Schrift bleibt auch bei 2,5 Mbit/s scharf
  track.onended = () => inOrder(capture); // Windows hat die Bildschirme umgebaut
  for (const p of peers) await p.sender?.replaceTrack(track);
}

// Größe des zweiten Bildschirms im Seitenverhältnis des Geräts, groß genug für Windows.
function screenSize({ w, h } = {}) {
  const long = Math.max(w, h), short = Math.min(w, h);
  if (!(short >= 200 && long <= 10000)) return { w: 1920, h: 1080 };
  const height = Math.min(1440, Math.max(720, short * 1.5));
  return { w: Math.min(2560, Math.round(height * long / short / 8) * 8), h: Math.round(height / 8) * 8 };
}

function switchMode(next, size) {
  return inOrder(async () => {
    if (next === mode) return;
    busy = true; error = ''; render(); tell(state());
    if (stream) stream.getVideoTracks()[0].onended = null;
    const r = await pc.mode(next, screenSize(size));
    mode = r.mode; error = r.error || '';
    try { await capture(); } finally { busy = false; render(); tell(state()); }
  });
}
const state = () => ({ t: 'state', mode, busy, error });

// ---- Geräte ----
function drop(p) {
  if (!peers.delete(p)) return;
  p.pc.close();
  render();
  if (peers.size) return;
  inOrder(() => peers.size || capture());
  // Kommt eine Minute lang niemand zurück, verschwindet der zweite Bildschirm, damit dort keine Fenster hängen bleiben.
  clearTimeout(graceTimer);
  graceTimer = setTimeout(() => { if (!peers.size && mode === 'extend') switchMode('mirror'); }, 60000);
}

function onPeerMessage(p, m) {
  p.seen = Date.now();
  if (m.t === 'ping') p.dc.send('{"t":"pong"}');
  if (m.t === 'hello') { p.name = String(m.name).slice(0, 20); p.size = m; render(); }
  if (m.t === 'mode' && (m.mode === 'mirror' || m.mode === 'extend')) switchMode(m.mode, p.size);
  if (m.t === 'clip' && typeof m.text === 'string' && m.text && m.text.length <= MAX_CLIP) {
    lastText = m.text;
    pc.setClip(m.text);
    live().forEach((o) => o !== p && o.dc.send(JSON.stringify(m)));
  }
}

function relayServers() { return pc.relay(); } // eigene Funktion, damit test/umleitung.js sie ersetzen kann

async function onOffer(m, via) {
  if (m.t !== 'offer') return;
  const relay = await relayServers();
  const p = { pc: new RTCPeerConnection({ iceServers: [...ICE, ...relay] }), seen: Date.now() };
  peers.add(p);
  p.pc.ondatachannel = (e) => {
    p.dc = e.channel;
    p.dc.onmessage = (ev) => onPeerMessage(p, JSON.parse(ev.data));
    p.dc.onclose = () => drop(p);
    p.dc.onopen = () => {
      clearTimeout(graceTimer);
      p.dc.send(JSON.stringify(state()));
      if (lastText) p.dc.send(JSON.stringify({ t: 'clip', text: lastText }));
      render();
    };
  };
  p.pc.onconnectionstatechange = () => { if (p.pc.connectionState === 'failed') drop(p); };
  try {
    await inOrder(async () => { if (!stream) await capture(); });
    await p.pc.setRemoteDescription({ type: 'offer', sdp: m.sdp });
    const tr = p.pc.getTransceivers()[0];
    tr.direction = 'sendonly';
    p.sender = tr.sender;
    await p.sender.replaceTrack(stream?.getVideoTracks()[0] || null);
    await p.pc.setLocalDescription(await p.pc.createAnswer());
    await gathered(p.pc);
    // Das Gerät nutzt die Umleitung beim zweiten Versuch auch selbst, falls die vom PC allein nicht reicht.
    await via.send({ t: 'answer', id: m.id, sdp: p.pc.localDescription.sdp, relay });
    const params = p.sender.getParameters();
    params.degradationPreference = 'maintain-resolution';
    params.encodings[0].maxBitrate = 12e6;
    await p.sender.setParameters(params);
  } catch (e) { console.error(e); drop(p); }
}

setInterval(() => { for (const p of peers) if (Date.now() - p.seen > 25000) drop(p); }, 3000);

addEventListener('pagehide', () => peers.forEach((p) => p.pc.close())); // Geräte merken das Beenden sofort

// ---- Kopplung ----
async function pair(k) {
  link?.close();
  [...peers].forEach(drop);
  key = k;
  const own = await openLink(key, (m) => onOffer(m, own), (on) => { online = on; render(); });
  link = own;
  const m = qrMatrix(PAGE + '#' + key), g = $('qr').getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 41, 41);
  g.fillStyle = '#141E36';
  m.forEach((row, y) => row.forEach((on, x) => on && g.fillRect(x + 4, y + 4, 1, 1)));
}
async function freshKey() { const k = newKey(); await pc.key(k); return pair(k); }

document.querySelectorAll('[data-mode]').forEach((b) => { b.onclick = () => switchMode(b.dataset.mode, live()[0]?.size); });
$('more').onclick = () => showGuide(!document.body.classList.contains('adding'));
$('copy').onclick = () => {
  pc.copyLink(PAGE + '#' + key);
  $('copy').textContent = 'Kopiert';
  setTimeout(() => { $('copy').textContent = 'Link kopieren'; }, 1500);
};
$('fresh').onclick = () => { if (confirm('Alle Geräte trennen und einen neuen Code erzeugen? Der alte Link funktioniert dann nicht mehr.')) freshKey(); };
pc.onClip((text) => { if (text.length <= MAX_CLIP) { lastText = text; tell({ t: 'clip', text }); } });

// ---- Umleitung einrichten ----
async function showRelay(on) {
  document.body.classList.toggle('relaying', on);
  document.body.classList.toggle('relay-on', await pc.relayOn());
  $('net').textContent = on ? 'Zurück' : 'Andere Netze';
  $('relay-note').textContent = '';
}
$('net').onclick = () => showRelay(!document.body.classList.contains('relaying'));
$('cloudflare').onclick = () => pc.openCloudflare();
$('relay-off').onclick = async () => { await pc.setRelay(null); showRelay(true); };
$('relay-form').onsubmit = async (e) => {
  e.preventDefault();
  $('relay-save').disabled = true;
  $('relay-note').textContent = 'Wird geprüft …';
  const wrong = await pc.setRelay({ id: $('relay-id').value.trim(), secret: $('relay-secret').value.trim() });
  $('relay-save').disabled = false;
  if (wrong) return void ($('relay-note').textContent = wrong);
  e.target.reset();
  showRelay(true);
};

render();
pc.relay(); // Zugangsdaten schon holen, damit das erste Gerät nicht darauf wartet
pc.key().then((k) => (validKey(k) ? pair(k) : freshKey()));
