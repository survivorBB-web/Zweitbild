const PAGE = 'https://survivorbb-web.github.io/Zweitbild/';
const $ = (id) => document.getElementById(id);
const peers = new Set(); // { pc, dc, name, size, seen }
let key, link, offer = null, online = false, stream = null, mode = 'mirror', busy = false, error = '', graceTimer;
let quality = localStorage.getItem('quality') === 'fast' ? 'fast' : 'sharp';

// Aufnahme und Umschalten nacheinander, damit sie sich nicht gegenseitig die Spur wegnehmen.
let chain = Promise.resolve();
const inOrder = (fn) => (chain = chain.then(fn).catch((e) => { error = e.message; console.error(e); render(); }));

const live = () => [...peers].filter((p) => p.dc?.readyState === 'open');
const tell = (obj) => live().forEach((p) => p.dc.send(JSON.stringify(obj)));

function render() {
  const names = live().map((p) => p.name || 'Gerät');
  $('status').className = error ? 'bad' : names.length ? 'live' : '';
  $('status').textContent = error || (busy ? 'Bildschirm wird umgeschaltet …'
    : names.length ? `Verbunden: ${names.join(', ')}${live().some((p) => p.relayed) ? ' (über Cloudflare)' : ''}`
    : online ? 'Bereit. So verbindest du dein iPhone oder iPad:' : 'Keine Verbindung ins Internet.');
  document.querySelectorAll('[data-mode]').forEach((b) => {
    b.setAttribute('aria-pressed', b.dataset.mode === mode);
    b.disabled = busy;
  });
  document.querySelectorAll('[data-quality]').forEach((b) => {
    b.setAttribute('aria-pressed', b.dataset.quality === quality);
    b.disabled = busy;
  });
  document.body.classList.toggle('extended', mode === 'extend');
  document.body.classList.toggle('connected', names.length > 0);
  if (names.length !== shown) { shown = names.length; showGuide(false); if (!shown) showClip(false); }
  drawMap();
  pc.viewers(names.length);
  showCode();
}

// ---- Anordnung ----
// Alles in Windows-Bildpunkten; k rechnet sie auf die Karte um.
let room = { monitors: [], virtual: null, place: null }, drag = null, view = null;
const wanted = () => { const { w, h } = screenSize(live()[0]?.size); return { w, h }; };
const deviceBox = () => (mode === 'extend' && room.virtual) || place(wanted(), room.place, room.monitors);
function put(el, box) {
  el.style.left = view.ox + box.x * view.k + 'px'; el.style.top = view.oy + box.y * view.k + 'px';
  el.style.width = box.w * view.k + 'px'; el.style.height = box.h * view.k + 'px';
}
function drawMap() {
  const real = room.monitors, names = live().map((p) => p.name || 'Gerät');
  if (!real.length || !names.length || drag) return;
  const box = deviceBox(), map = $('map');
  const x0 = Math.min(...real.map((m) => m.x)), x1 = Math.max(...real.map((m) => m.x + m.w)), y0 = Math.min(...real.map((m) => m.y)), y1 = Math.max(...real.map((m) => m.y + m.h));
  // Auf jeder Seite ist Platz für das Gerät, damit die Karte beim Schieben nicht springt.
  const W = map.clientWidth || 364, H = 236, k = Math.min((W - 16) / (x1 - x0 + 2 * box.w), (H - 16) / (y1 - y0 + 2 * box.h));
  view = { k, ox: W / 2 - (x0 + x1) / 2 * k, oy: H / 2 - (y0 + y1) / 2 * k };
  map.querySelectorAll('.screen').forEach((e) => e.remove());
  real.forEach((m, i) => {
    const e = document.createElement('div');
    e.className = 'screen'; e.textContent = mode === 'extend' ? (real.length > 1 ? `PC ${i + 1}` : 'PC') : '';
    put(e, m); map.prepend(e);
  });
  const main = real.find((m) => m.primary) || real[0], line = mode === 'extend' && real.map((m) => edge(box, m)).find(Boolean);
  // Gespiegelt liegt das Gerät auf dem Hauptbildschirm.
  put($('tile'), mode === 'extend' ? box : { x: main.x + main.w * .08, y: main.y + main.h * .08, w: main.w * .84, h: main.h * .84 });
  $('tile').textContent = names.join(', ');
  $('tile').disabled = busy;
  $('touch').hidden = !line;
  if (line) {
    put($('touch'), line);
    const thick = line.w ? 'height' : 'width', from = line.w ? 'top' : 'left';
    $('touch').style[thick] = '4px';
    $('touch').style[from] = parseFloat($('touch').style[from]) - 2 + 'px';
  }
  const side = { left: 'linken', right: 'rechten', top: 'oberen', bottom: 'unteren' }[line?.side] || 'rechten';
  $('explain').textContent = mode === 'extend'
    ? `Schieb Fenster mit der Maus über den ${side} Rand hinüber. Steht dein Gerät woanders, zieh den blauen Kasten dorthin.`
    : 'Dein Gerät zeigt dasselbe wie dieser Bildschirm. Zieh den blauen Kasten daneben, um zu erweitern.';
}
async function arrange(at) {
  room.place = at;
  if (mode === 'mirror') { await pc.arrange(at); return switchMode('extend', live()[0]?.size); }
  room.virtual &&= { ...room.virtual, ...place(room.virtual, at, room.monitors) };
  drawMap();
  return inOrder(async () => {
    error = await pc.arrange(at);
    room = await pc.screens();
    render();
    checkPicture().catch(console.error);
  });
}
$('tile').onpointerdown = (e) => {
  if (busy || e.button) return;
  $('tile').setPointerCapture(e.pointerId);
  const t = $('tile').getBoundingClientRect(), big = mode === 'extend' ? deviceBox() : wanted();
  // Gegriffen wird immer an derselben Stelle, auch wenn der Kasten beim Losziehen seine echte Größe bekommt.
  drag = { x: e.clientX, y: e.clientY, moved: false, w: big.w, h: big.h, gx: (e.clientX - t.left) / t.width - .5, gy: (e.clientY - t.top) / t.height - .5 };
};
$('tile').onpointermove = (e) => {
  if (!drag || (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4)) return;
  drag.moved = true;
  const m = $('map').getBoundingClientRect(), { w, h } = drag;
  drag.at = { cx: (e.clientX - m.left - view.ox) / view.k - drag.gx * w, cy: (e.clientY - m.top - view.oy) / view.k - drag.gy * h };
  $('map').classList.add('dragging');
  put($('tile'), { x: drag.at.cx - w / 2, y: drag.at.cy - h / 2, w, h });
  put($('target'), place(drag, drag.at, room.monitors));
  $('touch').hidden = true;
};
const endDrag = (keep) => () => {
  const d = drag;
  drag = null;
  $('map').classList.remove('dragging');
  if (keep && d?.moved) arrange(d.at); else drawMap();
};
$('tile').onpointerup = endDrag(true);
$('tile').onpointercancel = endDrag(false);
$('tile').onkeydown = (e) => {
  const { w, h } = wanted(), m = room.monitors.find((s) => s.primary), cx = m.x + m.w / 2, cy = m.y + m.h / 2;
  const at = { ArrowLeft: { cx: m.x - w / 2, cy }, ArrowRight: { cx: m.x + m.w + w / 2, cy }, ArrowUp: { cx, cy: m.y - h / 2 }, ArrowDown: { cx, cy: m.y + m.h + h / 2 } }[e.key];
  if (at && !busy) { e.preventDefault(); arrange(at); }
};
pc.onScreens((r) => { room = r; drawMap(); });

let shown = 0;
function showGuide(on) {
  document.body.classList.toggle('adding', on);
  showCode();
  $('more').textContent = on ? 'Zurück' : 'Weiteres Gerät';
}

// Der Code gilt nur, solange er im Fenster steht, höchstens 10 Minuten. Jedes Mal gibt es einen neuen.
const CODE_MS = 600000;
let codeTimer, asking = false;
function allowDevice() { return pc.allow(); } // eigene Funktion, damit test/code.js sie ersetzen kann
// Ein erratener Code reicht nicht: Jedes neue Gerät braucht ein Ja am PC. Nach einem Nein gilt der alte Code nicht mehr.
async function allow() {
  if (asking) return false;
  asking = true;
  try {
    const yes = await allowDevice();
    if (!yes) setTimeout(renewCode, 1000); // erst die Absage verschicken
    return yes;
  } finally { asking = false; }
}
function renewCode() {
  if (!offer) return;
  if (asking) { codeTimer = setTimeout(renewCode, 5000); return; }
  offer.then((o) => o.close()); offer = null;
  showCode();
}
function showCode() {
  const want = !!key && (!live().length || document.body.classList.contains('adding'));
  if (want === !!offer) return;
  clearTimeout(codeTimer);
  if (!want) { offer.then((o) => o.close()); offer = null; $('pin').textContent = ''; return; }
  const code = newCode();
  offer = offerCode(code, key, allow);
  codeTimer = setTimeout(renewCode, CODE_MS);
  $('pin').textContent = code.slice(0, 3) + ' ' + code.slice(3);
}

// ---- Bild ----
async function capture() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  if (!peers.size) return;
  stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 60 }, audio: false });
  const [track] = stream.getVideoTracks();
  track.contentHint = 'motion'; // gemessen: 53 ms statt 133 ms Verzögerung, Schrift bleibt auch bei 2,5 Mbit/s scharf
  track.onended = () => inOrder(recapture); // Windows hat die Bildschirme umgebaut oder fragt gerade nach Adminrechten
  for (const p of peers) await p.sender?.replaceTrack(track);
}

// Prüft nach dem Umschalten, ob wirklich ein Bild fließt. In einem von etwa 25 Versuchen blieb es aus.
async function checkPicture(tries = 3) {
  const track = stream?.getVideoTracks()[0], p = live()[0];
  if (!p || !track) return;
  const frames = async () => [...(await p.pc.getStats()).values()].find((r) => r.type === 'media-source')?.frames || 0;
  const before = await frames();
  pc.nudge();
  await new Promise((r) => setTimeout(r, 1500));
  if (!peers.has(p) || track !== stream?.getVideoTracks()[0]) return; // inzwischen getrennt oder schon neu aufgenommen
  if (await frames() !== before || !tries) return;
  console.warn('Kein Bild, neue Aufnahme');
  await inOrder(capture);
  return checkPicture(tries - 1);
}

async function recapture() {
  for (let i = 0; ; i++) {
    try { return await capture(); } catch (e) { if (i > 30) throw e; }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

// Größe des zweiten Bildschirms: jeder Bildpunkt des Geräts, höchstens 2560 breit. Windows vergrößert Schrift dabei auf 150 %.
// „Schnell“ nimmt drei Viertel davon: gemessen beim Scrollen 57 statt 128 ms, das Codieren dauert 9 statt 16 ms.
function screenSize({ w, h, d } = {}) {
  const long = Math.max(w, h), short = Math.min(w, h); // immer quer, auch wenn das Gerät gerade hochkant steht
  if (!(short >= 200 && long <= 10000)) return { w: 1920, h: 1080, scale: 100 };
  const fast = quality === 'fast', f = Math.min(d >= 1 && d <= 4 ? d : 2, 2560 / long) * (fast ? .75 : 1), to8 = (n) => Math.round(n * f / 8) * 8;
  return { w: to8(long), h: to8(short), scale: short * f < 1000 ? 100 : fast ? 125 : 150 };
}

function switchMode(next, size, again) {
  return inOrder(async () => {
    if (next === mode && !again) return;
    busy = true; error = ''; render(); tell(state());
    if (stream) stream.getVideoTracks()[0].onended = null;
    const want = screenSize(size), r = await pc.mode(next, want);
    mode = r.mode; error = r.error || '';
    fitted = JSON.stringify(want);
    room = await pc.screens();
    try { await capture(); } finally { busy = false; render(); tell(state()); }
    checkPicture().catch(console.error);
  });
}
// Vollbild an oder aus ändert die sichtbare Fläche. Der zweite Bildschirm bekommt dann genau diese Form, sonst bleiben Ränder.
let fitted = '';
function refit(p) {
  if (mode === 'extend' && live()[0] === p && JSON.stringify(screenSize(p.size)) !== fitted) switchMode('extend', p.size, true);
}
const state = () => ({ t: 'state', mode, busy, error, live: instant });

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
  if (m.t === 'view') { p.size = m; refit(p); }
  if (m.t === 'mode' && (m.mode === 'mirror' || m.mode === 'extend')) switchMode(m.mode, p.size);
  if (m.t === 'live') setLive(!!m.on);
  if (m.t === 'clear') clearClips();
  if (m.t === 'draft' && instant && typeof m.text === 'string' && m.text.length <= MAX_CLIP) setDraft(m.text, p);
  if (m.t === 'clip' && typeof m.text === 'string' && m.text && m.text.length <= MAX_CLIP) {
    pc.setClip(m.text);
    share(m.text, p);
  }
}

// Direkt darf das Bild mehr Daten brauchen als über Cloudflare.
async function limit(p) {
  const params = p.sender.getParameters();
  params.degradationPreference = 'maintain-resolution';
  params.encodings[0].maxBitrate = p.relayed ? 12e6 : 25e6;
  await p.sender.setParameters(params);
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
      [...items].reverse().forEach((item) => p.dc.send(post(item, { old: true })));
      render();
    };
  };
  p.pc.onconnectionstatechange = () => { if (p.pc.connectionState === 'failed') drop(p); };
  try {
    await inOrder(async () => { if (!stream) await capture(); });
    // Gleich mit 6 Mbit/s beginnen statt mit 0,3; Chrome passt sich danach der Leitung an.
    await p.pc.setRemoteDescription({ type: 'offer', sdp: m.sdp.replace(/(a=fmtp:\d+ [^\r\n]*packetization-mode[^\r\n]*)/g, '$1;x-google-start-bitrate=6000') });
    const tr = p.pc.getTransceivers()[0];
    tr.direction = 'sendonly';
    p.sender = tr.sender;
    await p.sender.replaceTrack(stream?.getVideoTracks()[0] || null);
    await p.pc.setLocalDescription(await p.pc.createAnswer());
    await gathered(p.pc);
    // Das Gerät nutzt die Umleitung beim zweiten Versuch auch selbst, falls die vom PC allein nicht reicht.
    await via.send({ t: 'answer', id: m.id, sdp: p.pc.localDescription.sdp, relay });
    await limit(p);
  } catch (e) { console.error(e); drop(p); }
}

setInterval(() => { for (const p of peers) if (Date.now() - p.seen > 25000) drop(p); }, 3000);

// ---- Verbrauch der Umleitung ----
// Zählt beide Richtungen und 10 % für die Verpackung, also eher zu viel als zu wenig.
async function countRelay() {
  let bytes = 0;
  for (const p of peers) {
    const stats = await p.pc.getStats(), was = p.relayed;
    const active = stats.get([...stats.values()].find((r) => r.type === 'transport')?.selectedCandidatePairId);
    const viaRelay = (r) => [r.localCandidateId, r.remoteCandidateId].some((id) => stats.get(id)?.candidateType === 'relay');
    p.counted ??= new Map();
    for (const r of stats.values()) {
      if (r.type !== 'candidate-pair' || !viaRelay(r)) continue;
      const sum = r.bytesSent + r.bytesReceived;
      bytes += Math.max(0, sum - (p.counted.get(r.id) || 0)) * 1.1;
      p.counted.set(r.id, sum);
    }
    p.relayed = !!active && viaRelay(active);
    if (p.relayed !== !!was) { render(); await limit(p); }
  }
  const now = await pc.usage(bytes);
  const gb = (n) => (n / 1e9).toLocaleString('de-DE', { maximumFractionDigits: n < 1e10 ? 1 : 0 });
  $('usage').textContent = (now.paused ? 'Pausiert. ' : '') + `Verbraucht in den letzten 31 Tagen: ${gb(now.bytes)} von ${gb(now.limit)} GB.`;
  if (now.paused) for (const p of peers) if (p.relayed) drop(p);
}
setInterval(() => countRelay().catch(console.error), 10000);

addEventListener('pagehide', () => peers.forEach((p) => p.pc.close())); // Geräte merken das Beenden sofort

// ---- Kopplung ----
async function pair(k) {
  link?.close();
  [...peers].forEach(drop);
  key = k;
  if (offer) { offer.then((o) => o.close()); offer = null; }
  showCode();
  const own = await openLink(key, (m) => onOffer(m, own), (on) => { online = on; render(); });
  link = own;
  const m = qrMatrix(PAGE), g = $('qr').getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 41, 41);
  g.fillStyle = '#141E36';
  m.forEach((row, y) => row.forEach((on, x) => on && g.fillRect(x + 4, y + 4, 1, 1)));
}
async function freshKey() { clearClips(); const k = newKey(); await pc.key(k); return pair(k); }

document.querySelectorAll('[data-mode]').forEach((b) => { b.onclick = () => switchMode(b.dataset.mode, live()[0]?.size); });
document.querySelectorAll('[data-quality]').forEach((b) => {
  b.onclick = () => {
    if (quality === b.dataset.quality) return;
    localStorage.setItem('quality', quality = b.dataset.quality);
    render();
    if (mode === 'extend') switchMode('extend', live()[0]?.size, true);
  };
});
$('more').onclick = () => showGuide(!document.body.classList.contains('adding'));
$('fresh').onclick = () => { if (confirm('Alle Geräte abmelden? Jedes Gerät braucht danach wieder einen Code.')) freshKey(); };

// ---- Geteilte Zwischenablage ----
// Der Verlauf lebt nur, solange Zweitbild läuft. Er steht in keiner Datei, weil auch Passwörter darin landen können.
const items = [];
let instant = localStorage.getItem('live') === 'an', typed = false, typing;
const post = (item, extra) => JSON.stringify({ t: 'clip', ...item, ...extra });
function drawClips() {
  showItems($('items'), items, (item) => { pc.setClip(item.text); $('clip-note').textContent = 'Kopiert. Einfügen mit Strg+V.'; });
  document.body.classList.toggle('items', items.length > 0);
  $('live').setAttribute('aria-checked', instant);
  $('live').querySelector('small').textContent = instant ? 'Kopierter Text wird sofort gesendet' : 'Gesendet wird erst mit „Senden“';
  $('clip-note').textContent = items.length ? 'Verlauf: Anklicken kopiert den Text.' : 'Gesendete Texte erscheinen hier.';
}
function share(text, from) {
  const item = { text, from: from ? from.name || 'Gerät' : 'PC', at: Date.now() };
  addItem(items, item);
  live().forEach((p) => p.dc.send(post(item, p === from && { mine: true })));
  drawClips();
}
function setLive(on) {
  localStorage.setItem('live', (instant = on) ? 'an' : 'aus');
  drawClips();
  tell(state());
}
function setDraft(text, from) {
  if ($('shared').value !== text) $('shared').value = text;
  live().forEach((p) => p !== from && p.dc.send(JSON.stringify({ t: 'draft', text })));
}
function clearClips() { items.length = 0; drawClips(); tell({ t: 'clear' }); }
pc.onClip((text) => {
  if (text.length > MAX_CLIP) return;
  if (instant) share(text);
  else if (!typed) $('shared').value = text; // liegt bereit, geschickt wird es erst mit „Senden“
});
$('shared').maxLength = MAX_CLIP;
$('shared').oninput = () => {
  typed = !!$('shared').value;
  clearTimeout(typing);
  if (instant) typing = setTimeout(() => setDraft($('shared').value), 150);
};
function send() {
  const text = $('shared').value;
  if (!text) return void ($('clip-note').textContent = 'Im Feld steht noch nichts.');
  clearTimeout(typing);
  typed = false;
  $('shared').value = '';
  share(text);
  if (instant) setDraft('');
}
$('send').onclick = send;
$('shared').onkeydown = (e) => { if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); send(); } };
$('live').onclick = () => setLive(!instant);
$('clip-clear').onclick = clearClips;
function showClip(on) {
  document.body.classList.toggle('clipping', on);
  if (on) { drawClips(); $('shared').focus(); }
}
$('clips').onclick = () => showClip(true);
$('clip-back').onclick = () => showClip(false);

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
pc.screens().then((r) => { room = r; drawMap(); });
countRelay().catch(console.error);
pc.relay(); // Zugangsdaten schon holen, damit das erste Gerät nicht darauf wartet
pc.key().then((k) => (validKey(k) ? pair(k) : freshKey()));
