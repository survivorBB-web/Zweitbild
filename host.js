const PAGE = 'https://survivorbb-web.github.io/Zweitbild/';
const $ = (id) => document.getElementById(id);
const peers = new Set(); // { pc, dc, id, name, role, size, seen, tile }
const ROLES = { mirror: 'Spiegeln', extend: 'Erweitern', deck: 'Stream Deck', sound: 'Soundboard' };
const streams = { mirror: null, extend: null }; // Hauptbildschirm und zweiter Bildschirm, beide nur, solange ein Gerät sie zeigt
let key, link, offer = null, online = false, extended = false, busy = false, error = '', chosen = null;
let quality = localStorage.getItem('quality');
if (!['sharp', 'fast', 'save'].includes(quality)) quality = 'sharp';
// Bekannte Geräte und ihre Aufgabe: Kennung -> { name, role }
const known = JSON.parse(localStorage.getItem('geraete') || '{}');
const remember = (p) => { if (!p.id) return; known[p.id] = { name: p.name || known[p.id]?.name || 'Gerät', role: p.role }; localStorage.setItem('geraete', JSON.stringify(known)); };

// Aufnahme und Umschalten nacheinander, damit sie sich nicht gegenseitig die Spur wegnehmen.
let chain = Promise.resolve();
const inOrder = (fn) => (chain = chain.then(fn).catch((e) => { error = e.message; console.error(e); render(); }));

const live = () => [...peers].filter((p) => p.dc?.readyState === 'open');
const send = (p, obj) => { if (p.dc?.readyState === 'open') p.dc.send(JSON.stringify(obj)); };
const tell = (obj) => live().forEach((p) => send(p, obj));
const showing = (role) => live().filter((p) => p.role === role);
// Zwei iPads heißen „iPad“ und „iPad 2“.
function title(p) {
  const same = live().filter((q) => (q.name || 'Gerät') === (p.name || 'Gerät')), n = same.indexOf(p);
  return (p.name || 'Gerät') + (n > 0 ? ` ${n + 1}` : '');
}

function render() {
  const all = live(), names = all.map(title), waiting = Object.values(known).map((d) => d.name);
  $('status').className = error ? 'bad' : names.length ? 'live' : '';
  $('status').textContent = error || (busy ? 'Bildschirm wird umgeschaltet …'
    : names.length ? `Verbunden: ${names.join(', ')}${all.some((p) => p.relayed) ? ' (über Cloudflare)' : ''}`
    : !online ? 'Keine Verbindung ins Internet.'
    : waiting.length ? `Wartet auf ${[...new Set(waiting)].join(' oder ')}. Öffne dort Zweitbild, der Code ist nur für neue Geräte.` : 'Bereit. So verbindest du dein iPhone oder iPad:');
  if (!all.includes(chosen)) chosen = all[0] || null;
  $('who').textContent = chosen ? title(chosen) : '';
  document.querySelectorAll('[data-role]').forEach((b) => {
    b.setAttribute('aria-pressed', b.dataset.role === chosen?.role);
    b.disabled = busy;
  });
  document.querySelectorAll('[data-quality]').forEach((b) => {
    b.setAttribute('aria-pressed', b.dataset.quality === (quality === 'fast' && !showing('extend').length ? 'sharp' : quality)); // „Schnell“ gibt es nur beim Erweitern
    b.disabled = busy;
  });
  document.body.classList.toggle('picture', all.some((p) => p.role === 'mirror' || p.role === 'extend'));
  document.body.classList.toggle('extended', all.some((p) => p.role === 'extend'));
  document.body.classList.toggle('connected', names.length > 0);
  if (names.length !== shown) { shown = names.length; if (!shown) show(''); }
  drawMap();
  pc.viewers(showing('mirror').length + showing('extend').length);
  showCode();
}

// ---- Anordnung ----
// Alles in Windows-Bildpunkten; k rechnet sie auf die Karte um.
let shown = 0;
let room = { monitors: [], virtual: null, place: null }, drag = null, view = null;
const wanted = (p = showing('extend')[0]) => { const { w, h } = screenSize(p?.size); return { w, h }; };
const deviceBox = () => (extended && room.virtual) || place(wanted(), room.place, room.monitors);
function put(el, box) {
  el.style.left = view.ox + box.x * view.k + 'px'; el.style.top = view.oy + box.y * view.k + 'px';
  el.style.width = box.w * view.k + 'px'; el.style.height = box.h * view.k + 'px';
}
// Jedes Gerät hat einen Kasten: auf dem PC (spiegelt), daneben (erweitert) oder unten in der Reihe (Stream Deck, Soundboard).
function tileOf(p) {
  if (!p.tile) {
    p.tile = document.createElement('button');
    p.tile.className = 'tile';
    p.tile.title = 'Anklicken: Aufgabe wählen. Ziehen: legt fest, auf welcher Seite des PCs das Gerät steht. Tastatur: Pfeiltasten.';
    makeDraggable(p);
  }
  return p.tile;
}
function drawMap() {
  const real = room.monitors, all = live();
  if (!real.length || !all.length || drag) return;
  const map = $('map'), box = deviceBox();
  const x0 = Math.min(...real.map((m) => m.x)), x1 = Math.max(...real.map((m) => m.x + m.w)), y0 = Math.min(...real.map((m) => m.y)), y1 = Math.max(...real.map((m) => m.y + m.h));
  // Auf jeder Seite ist Platz für das Gerät, damit die Karte beim Schieben nicht springt.
  const W = map.clientWidth || 364, H = map.clientHeight || 200, k = Math.min((W - 16) / (x1 - x0 + 2 * box.w), (H - 16) / (y1 - y0 + 2 * box.h));
  view = { k, ox: W / 2 - (x0 + x1) / 2 * k, oy: H / 2 - (y0 + y1) / 2 * k };
  map.querySelectorAll('.screen').forEach((e) => e.remove());
  document.querySelectorAll('.tile').forEach((e) => { if (!all.some((p) => p.tile === e)) e.remove(); });
  const mirrors = showing('mirror'), extras = showing('extend'), main = real.find((m) => m.primary) || real[0];
  real.forEach((m, i) => {
    const e = document.createElement('div');
    e.className = 'screen'; e.textContent = m === main && mirrors.length ? '' : real.length > 1 ? `PC ${i + 1}` : 'PC';
    put(e, m); map.prepend(e);
  });
  // Mehrere Geräte mit derselben Aufgabe teilen sich den Platz.
  const row = (list, b) => list.forEach((p, i) => { const t = tileOf(p); if (t.parentNode !== map) map.append(t); put(t, { x: b.x + b.w / list.length * i, y: b.y, w: b.w / list.length, h: b.h }); });
  row(mirrors, { x: main.x + main.w * .08, y: main.y + main.h * .08, w: main.w * .84, h: main.h * .84 });
  row(extras, box);
  all.forEach((p) => {
    const t = tileOf(p), role = p.role === 'deck' || p.role === 'sound';
    if (role && t.parentNode !== $('helpers')) { t.style = ''; $('helpers').append(t); }
    t.textContent = title(p) + (role ? `: ${ROLES[p.role]}` : '');
    t.disabled = busy;
    t.setAttribute('aria-pressed', p === chosen);
  });
  $('helpers').hidden = !$('helpers').childElementCount;
  const line = extras.length && real.map((m) => edge(box, m)).find(Boolean);
  $('touch').hidden = !line;
  if (line) {
    put($('touch'), line);
    const thick = line.w ? 'height' : 'width', from = line.w ? 'top' : 'left';
    $('touch').style[thick] = '4px';
    $('touch').style[from] = parseFloat($('touch').style[from]) - 2 + 'px';
  }
  const side = { left: 'linken', right: 'rechten', top: 'oberen', bottom: 'unteren' }[line?.side] || 'rechten';
  $('explain').textContent = {
    mirror: 'Zeigt dasselbe wie dein Hauptbildschirm. Zieh den Kasten daneben, um zu erweitern.',
    extend: `Schieb Fenster mit der Maus über den ${side} Rand hinüber. Steht das Gerät woanders, zieh den Kasten dorthin.`,
    deck: 'Zeigt deine Tasten. Was du antippst, passiert auf dem Hauptbildschirm.',
    sound: 'Zeigt deine Sounds. Du hörst sie im Kopfhörer, die anderen über das virtuelle Mikrofon.',
  }[chosen?.role] || '';
}
async function arrange(at, p) {
  room.place = at;
  if (p.role !== 'extend') { await pc.arrange(at); return setRole(p, 'extend'); }
  room.virtual &&= { ...room.virtual, ...place(room.virtual, at, room.monitors) };
  drawMap();
  return inOrder(async () => {
    error = await pc.arrange(at);
    room = await pc.screens();
    render();
    checkPicture('extend').catch(console.error);
  });
}
function choose(p) { chosen = p; render(); }
function makeDraggable(p) {
  const t = p.tile;
  t.onpointerdown = (e) => {
    if (busy || e.button) return;
    choose(p);
    if (t.parentNode !== $('map')) return;
    t.setPointerCapture(e.pointerId);
    const at = t.getBoundingClientRect(), big = p.role === 'extend' ? deviceBox() : wanted(p);
    // Gegriffen wird immer an derselben Stelle, auch wenn der Kasten beim Losziehen seine echte Größe bekommt.
    drag = { x: e.clientX, y: e.clientY, moved: false, w: big.w, h: big.h, gx: (e.clientX - at.left) / at.width - .5, gy: (e.clientY - at.top) / at.height - .5 };
  };
  t.onpointermove = (e) => {
    if (!drag || (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4)) return;
    drag.moved = true;
    const m = $('map').getBoundingClientRect(), { w, h } = drag;
    drag.at = { cx: (e.clientX - m.left - view.ox) / view.k - drag.gx * w, cy: (e.clientY - m.top - view.oy) / view.k - drag.gy * h };
    $('map').classList.add('dragging');
    t.classList.add('held');
    put(t, { x: drag.at.cx - w / 2, y: drag.at.cy - h / 2, w, h });
    put($('target'), place(drag, drag.at, room.monitors));
    $('touch').hidden = true;
  };
  const endDrag = (keep) => () => {
    const d = drag;
    drag = null;
    $('map').classList.remove('dragging');
    t.classList.remove('held');
    if (keep && d?.moved) arrange(d.at, p); else drawMap();
  };
  t.onpointerup = endDrag(true);
  t.onpointercancel = endDrag(false);
  t.onclick = () => choose(p); // Tastatur
  t.onkeydown = (e) => {
    const { w, h } = wanted(p), m = room.monitors.find((s) => s.primary), cx = m.x + m.w / 2, cy = m.y + m.h / 2;
    const at = { ArrowLeft: { cx: m.x - w / 2, cy }, ArrowRight: { cx: m.x + m.w + w / 2, cy }, ArrowUp: { cx, cy: m.y - h / 2 }, ArrowDown: { cx, cy: m.y + m.h + h / 2 } }[e.key];
    if (at && !busy) { e.preventDefault(); arrange(at, p); }
  };
}
pc.onScreens((r) => { room = r; drawMap(); });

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
const fps = () => (quality === 'save' ? 30 : 60);
function release(kind) {
  streams[kind]?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
  streams[kind] = null;
}
async function capture(kind) {
  release(kind);
  await pc.source(kind);
  const stream = streams[kind] = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: fps() }, audio: false });
  const [track] = stream.getVideoTracks();
  track.contentHint = 'motion'; // gemessen: 53 ms statt 133 ms Verzögerung, Schrift bleibt auch bei 2,5 Mbit/s scharf
  track.onended = () => inOrder(() => recapture(kind)); // Windows hat die Bildschirme umgebaut oder fragt gerade nach Adminrechten
  await feed();
}
// Jedes Gerät bekommt genau das Bild, das zu seiner Aufgabe gehört. Stream Deck und Soundboard bekommen keins und kosten fast nichts.
async function feed() {
  for (const p of peers) {
    const track = streams[p.role]?.getVideoTracks()[0] || null;
    if (p.sender && p.sender.track !== track) await p.sender.replaceTrack(track);
  }
}

// Prüft nach dem Umschalten, ob wirklich ein Bild fließt. In einem von etwa 25 Versuchen blieb es aus.
async function checkPicture(kind, tries = 3) {
  const track = streams[kind]?.getVideoTracks()[0], p = showing(kind)[0];
  if (!p || !track) return;
  const frames = async () => [...(await p.pc.getStats()).values()].find((r) => r.type === 'media-source')?.frames || 0;
  const before = await frames();
  pc.nudge(kind);
  await new Promise((r) => setTimeout(r, 1500));
  if (!peers.has(p) || p.role !== kind || track !== streams[kind]?.getVideoTracks()[0]) return; // inzwischen getrennt oder schon neu aufgenommen
  if (await frames() !== before || !tries) return;
  console.warn('Kein Bild, neue Aufnahme');
  await inOrder(() => capture(kind));
  return checkPicture(kind, tries - 1);
}

async function recapture(kind) {
  for (let i = 0; ; i++) {
    if (!wants(kind)) return release(kind);
    try { return await capture(kind); } catch (e) { if (i > 30) throw e; }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

// Größe des zweiten Bildschirms: jeder Bildpunkt des Geräts, höchstens 2560 breit. Windows vergrößert Schrift dabei auf 150 %.
// „Schnell“ nimmt drei Viertel davon: gemessen beim Scrollen 57 statt 128 ms, das Codieren dauert 9 statt 16 ms.
function screenSize({ w, h, d } = {}) {
  const long = Math.max(w, h), short = Math.min(w, h); // immer quer, auch wenn das Gerät gerade hochkant steht
  if (!(short >= 200 && long <= 10000)) return { w: 1920, h: 1080, scale: 100 };
  const fast = quality !== 'sharp', f = Math.min(d >= 1 && d <= 4 ? d : 2, 2560 / long) * (fast ? .75 : 1), to8 = (n) => Math.round(n * f / 8) * 8;
  return { w: to8(long), h: to8(short), scale: short * f < 1000 ? 100 : fast ? 125 : 150 };
}

// Bringt den zweiten Bildschirm und die Aufnahmen auf den Stand, den die Aufgaben der Geräte verlangen.
let fitted = '', holding = false;
const wants = (kind) => [...peers].some((p) => p.role === kind) && (kind === 'mirror' || extended);
function sync(renew = false) {
  return inOrder(async () => {
    const first = showing('extend')[0], on = !!first || holding, want = screenSize(first?.size), size = JSON.stringify(want);
    // Vollbild an oder aus ändert die sichtbare Fläche. Der zweite Bildschirm bekommt genau diese Form, sonst bleiben Ränder.
    if (on !== extended || (first && size !== fitted)) {
      busy = renew = true; error = ''; changed();
      for (const s of Object.values(streams)) if (s) s.getVideoTracks()[0].onended = null; // Windows beendet sie womöglich gleich selbst
      const r = await pc.mode(on ? 'extend' : 'mirror', want);
      extended = r.mode === 'extend'; error = r.error || '';
      fitted = extended ? size : '';
      if (on && !extended) { holding = false; showing('extend').forEach((p) => { p.role = 'mirror'; }); }
      room = await pc.screens();
    }
    try {
      for (const kind of ['mirror', 'extend']) {
        if (!wants(kind)) release(kind);
        else if (renew || !streams[kind]) { await capture(kind); checkPicture(kind).catch(console.error); }
      }
      await feed();
    } finally { busy = false; changed(); }
  });
}
function setRole(p, role) {
  if (!Object.hasOwn(ROLES, role) || p.role === role) return;
  p.role = role;
  remember(p);
  equip(p);
  return sync();
}
const state = (p) => ({ t: 'state', mode: p.role, busy, error, live: instant, pads: true });
function changed() { render(); live().forEach((p) => send(p, state(p))); }

// ---- Stream Deck und Soundboard ----
let deck = [], sounds = []; // sounds: Dateinamen
const audio = () => { const { on, ready, muted, playing } = board.state; return { t: 'audio', on: on && ready, muted, playing }; };
const board = openBoard({ read: (id) => pc.sound(id), changed: () => queueMicrotask(() => { tell(audio()); drawSounds(); }) });
const soundName = (file) => file.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
const icons = new Map(); // Kennung und Pfad -> Bild
async function equip(p) {
  send(p, state(p)); // zuerst die Aufgabe, dann der Inhalt dazu
  if (p.role === 'sound') send(p, { t: 'sounds', items: sounds.map((id) => ({ id, name: soundName(id) })) });
  if (p.role === 'deck') {
    send(p, { t: 'deck', items: deck.map(({ id, name, type, what }) => ({ id, name, type, what: type === 'ready' ? what : '' })) });
    for (const b of deck.filter((x) => x.type === 'open')) {
      const mark = b.id + b.what;
      if (!icons.has(mark)) icons.set(mark, await pc.icon(b.id));
      if (icons.get(mark)) send(p, { t: 'icon', id: b.id, image: icons.get(mark) });
    }
  }
  if (p.role === 'deck' || p.role === 'sound') send(p, audio());
}
async function press(p, id) {
  const b = deck.find((x) => x.id === id);
  if (b?.what === 'mic') return board.mute();
  if (b?.what === 'hush') return board.hush();
  const text = await pc.press(id);
  if (text) send(p, { t: 'note', text });
}
const play = (p, id) => { if (sounds.includes(id)) board.toggle(id).catch((e) => { if (p) send(p, { t: 'note', text: e.message }); else $('sound-note').textContent = e.message; }); };
async function loadSounds() {
  const next = await pc.sounds();
  sounds.filter((id) => !next.includes(id)).forEach(board.forget);
  sounds = next;
  showing('sound').forEach(equip);
  drawSounds();
}
async function saveDeck(list) {
  deck = await pc.deck(list);
  showing('deck').forEach(equip);
  drawDeck();
}

// ---- Geräte ----
let graceTimer;
function drop(p) {
  if (!peers.delete(p)) return;
  p.pc.close();
  // Kommt eine Minute lang niemand zurück, verschwindet der zweite Bildschirm, damit dort keine Fenster hängen bleiben.
  if (extended && p.role === 'extend' && !showing('extend').length) {
    holding = true;
    clearTimeout(graceTimer);
    graceTimer = setTimeout(() => { holding = false; sync(); }, 60000);
  }
  render();
  sync();
}
// Meldet sich ein Gerät neu, ist seine alte Verbindung tot, auch wenn das hier noch niemand gemerkt hat.
function identify(p, id) {
  if (typeof id !== 'string' || !/^[\w-]{22}$/.test(id) || p.id === id) return;
  p.id = id;
  p.role = Object.hasOwn(ROLES, known[id]?.role) ? known[id].role : 'mirror';
  for (const q of peers) if (q !== p && q.id === id) { peers.delete(q); q.pc.close(); }
}

function onPeerMessage(p, m) {
  p.seen = Date.now();
  if (m.t === 'ping') p.dc.send('{"t":"pong"}');
  if (m.t === 'hello') {
    const fresh = !known[p.id];
    p.name = String(m.name).slice(0, 20); p.size = m;
    remember(p);
    if (fresh) showGuide(false);
    if (p.role === 'extend') { holding = false; clearTimeout(graceTimer); }
    equip(p);
    sync();
  }
  if (m.t === 'view') { p.size = m; if (p.role === 'extend') sync(); }
  if (m.t === 'mode') setRole(p, m.mode);
  if (m.t === 'press' && typeof m.id === 'string') press(p, m.id);
  if (m.t === 'sound' && typeof m.id === 'string') play(p, m.id);
  if (m.t === 'hush') board.hush();
  if (m.t === 'mute') board.mute(!!m.on);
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

// Gibt das iPhone dem PC das Internet, liegt es am selben Kabel. Safari nennt dem PC aber nur seine Mobilfunk-Adresse, und der Weg liefe außen herum.
// Die Adresse am Kabel steht fest, der Port steht im Angebot: Damit klopft der PC dort selbst an.
function hotspot() { return pc.hotspot(); } // eigene Funktion, damit test/hotspot.js sie ersetzen kann
async function viaHotspot(p, sdp) {
  const ip = await hotspot();
  if (!ip) return;
  const ports = new Set([...sdp.matchAll(/^a=candidate:\S+ 1 udp \d+ \S+ (\d+) typ host/gim)].map((c) => c[1]).filter((n) => n > 1023));
  for (const port of ports) await p.pc.addIceCandidate({ candidate: `candidate:hotspot 1 udp 2113937151 ${ip} ${port} typ host`, sdpMLineIndex: 0 }).catch(console.error);
}

function relayServers() { return pc.relay(); } // eigene Funktion, damit test/umleitung.js sie ersetzen kann

async function onOffer(m, via) {
  if (m.t !== 'offer') return;
  const relay = await relayServers();
  const at = Number(m.at) || 0;
  // Zwei Anfragen eines Geräts können sich unterwegs überholen. Dann zählt die neuere.
  if ([...peers].some((q) => q.id === m.device && q.at > at && q.at - at < 30000)) return;
  const p = { at, pc: new RTCPeerConnection({ iceServers: [...ICE, ...relay] }), seen: Date.now(), role: 'mirror' };
  identify(p, m.device);
  peers.add(p);
  p.pc.ondatachannel = (e) => {
    p.dc = e.channel;
    p.dc.onmessage = (ev) => onPeerMessage(p, JSON.parse(ev.data));
    p.dc.onclose = () => drop(p);
    p.dc.onopen = () => {
      send(p, state(p));
      [...items].reverse().forEach((item) => p.dc.send(post(item, { old: true })));
      render();
    };
  };
  p.pc.onconnectionstatechange = () => { if (p.pc.connectionState === 'failed') drop(p); };
  try {
    await inOrder(async () => { if (wants(p.role) && !streams[p.role]) await capture(p.role); });
    // Gleich mit 6 Mbit/s beginnen statt mit 0,3; Chrome passt sich danach der Leitung an.
    await p.pc.setRemoteDescription({ type: 'offer', sdp: m.sdp.replace(/(a=fmtp:\d+ [^\r\n]*packetization-mode[^\r\n]*)/g, '$1;x-google-start-bitrate=6000') });
    const tr = p.pc.getTransceivers()[0];
    tr.direction = 'sendonly';
    p.sender = tr.sender;
    await p.sender.replaceTrack(streams[p.role]?.getVideoTracks()[0] || null);
    await viaHotspot(p, m.sdp);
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

document.querySelectorAll('[data-role]').forEach((b) => { b.onclick = () => chosen && setRole(chosen, b.dataset.role); });
document.querySelectorAll('[data-quality]').forEach((b) => {
  b.onclick = () => {
    if (quality === b.dataset.quality) return;
    localStorage.setItem('quality', quality = b.dataset.quality);
    render();
    sync(true);
  };
});
$('more').onclick = () => showGuide(!document.body.classList.contains('adding'));
$('fresh').onclick = () => { if (!confirm('Alle Geräte abmelden? Jedes Gerät braucht danach wieder einen Code.')) return;
  for (const id of Object.keys(known)) delete known[id];
  localStorage.removeItem('geraete');
  freshKey(); };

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
  changed();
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
function sendText() {
  const text = $('shared').value;
  if (!text) return void ($('clip-note').textContent = 'Im Feld steht noch nichts.');
  clearTimeout(typing);
  typed = false;
  $('shared').value = '';
  share(text);
  if (instant) setDraft('');
}
$('send').onclick = sendText;
$('shared').onkeydown = (e) => { if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); sendText(); } };
$('live').onclick = () => setLive(!instant);
$('clip-clear').onclick = clearClips;
// Ansichten: Zwischenablage, Stream Deck, Soundboard oder keine davon
function show(view) {
  document.body.dataset.view = view;
  if (view === 'clip') { drawClips(); $('shared').focus(); }
  if (view === 'deck') drawDeck();
  if (view === 'sound') { drawSounds(); drawDevices(); }
}
document.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => show(b.dataset.open); });

// ---- Ansicht Soundboard ----
function drawSounds() {
  if (document.body.dataset.view !== 'sound') return;
  const s = board.state;
  $('mix').setAttribute('aria-checked', s.on);
  $('mix').querySelector('small').textContent = !s.on ? 'Aus. Sounds hörst nur du.' : s.muted ? 'Mikro ist stumm, Sounds gehen durch' : 'Stimme und Sounds gehen zusammen raus';
  $('calm').setAttribute('aria-checked', s.calm);
  $('muted').setAttribute('aria-checked', s.muted);
  $('vol-ears').value = s.ears; $('vol-cable').value = s.cable;
  $('sound-note').textContent = s.note || (sounds.length ? '' : 'Noch keine Sounds. Öffne den Ordner und leg Dateien hinein, zum Beispiel MP3 oder WAV.');
  const rows = [...$('sound-list').children];
  if (rows.length !== sounds.length || rows.some((li, i) => li.firstChild.dataset.id !== sounds[i])) $('sound-list').replaceChildren(...sounds.map((id) => {
    const li = document.createElement('li'), b = document.createElement('button');
    b.dataset.id = id; b.textContent = soundName(id); b.title = 'Abspielen. Noch einmal klicken stoppt.';
    b.onclick = () => play(null, id);
    li.append(b);
    return li;
  }));
  for (const li of $('sound-list').children) li.firstChild.setAttribute('aria-pressed', s.playing.includes(li.firstChild.dataset.id));
}
async function drawDevices() {
  const o = await board.options(), fill = (el, list, now) => {
    el.replaceChildren(...list.map((name) => new Option(name.replace(/ \([0-9a-f]{4}:[0-9a-f]{4}\)$/, ''), name, false, name === now)));
    el.disabled = !list.length;
  };
  fill($('mic'), o.mics, o.mic); fill($('ear'), o.ears, o.ear);
}
$('mix').onclick = () => board.mix(!board.state.on);
$('calm').onclick = () => board.calm(!board.state.calm);
$('muted').onclick = () => board.mute();
$('mic').onchange = () => board.choose('audioinput', $('mic').value);
$('ear').onchange = () => board.choose('audiooutput', $('ear').value);
$('vol-ears').oninput = () => board.volume('ears', $('vol-ears').value);
$('vol-cable').oninput = () => board.volume('cable', $('vol-cable').value);
$('sound-folder').onclick = () => pc.openSounds();
$('sound-stop').onclick = () => board.hush();
navigator.mediaDevices.addEventListener('devicechange', () => document.body.dataset.view === 'sound' && drawDevices());
pc.onSounds(loadSounds);

// ---- Ansicht Stream Deck ----
const icon = (path) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
const KEY_NAMES = { 8: 'Rücktaste', 9: 'Tab', 13: 'Enter', 16: 'Umschalt', 17: 'Strg', 18: 'Alt', 19: 'Pause', 27: 'Esc', 32: 'Leertaste', 33: 'Bild auf', 34: 'Bild ab', 35: 'Ende', 36: 'Pos1', 37: 'Links', 38: 'Hoch', 39: 'Rechts', 40: 'Runter', 44: 'Druck', 45: 'Einfg', 46: 'Entf', 91: 'Windows',
  106: 'Num *', 107: 'Num +', 109: 'Num -', 110: 'Num ,', 111: 'Num /', 186: 'Ü', 187: '+', 188: ',', 189: '-', 190: '.', 191: '#', 192: 'Ö', 219: 'ß', 220: '^', 221: '´', 222: 'Ä', 226: '<' };
const keyName = (c) => KEY_NAMES[c] || (c >= 112 && c <= 135 ? 'F' + (c - 111) : c >= 96 && c <= 105 ? 'Num ' + (c - 96) : String.fromCharCode(c));
const about = (b) => ({ ready: () => 'Fertige Taste', open: () => b.what.split('\\').pop().replace(/\.lnk$/i, ''), web: () => b.what.replace(/^https?:\/\/(www\.)?|\/$/g, ''), keys: () => b.what.map(keyName).join(' + ') })[b.type]();
let shortcut = [];
function drawDeck() {
  if (document.body.dataset.view !== 'deck') return;
  $('deck-list').replaceChildren(...deck.map((b, i) => {
    const li = document.createElement('li'), name = document.createElement('input'), what = document.createElement('small'), up = document.createElement('button'), off = document.createElement('button');
    name.value = b.name; name.maxLength = 40; name.setAttribute('aria-label', 'Name der Taste'); name.spellcheck = false;
    name.onchange = () => saveDeck(deck.map((x) => (x === b ? { ...b, name: name.value } : x)));
    what.textContent = about(b);
    up.innerHTML = icon('M6 15l6-6 6 6'); up.title = 'Nach vorn: eine Stelle früher anzeigen.'; up.setAttribute('aria-label', `${b.name} nach vorn`); up.disabled = !i;
    up.onclick = () => saveDeck(deck.toSpliced(i, 1).toSpliced(i - 1, 0, b));
    off.innerHTML = icon('M6 6l12 12M18 6L6 18'); off.title = 'Entfernen: nimmt die Taste vom Stream Deck.'; off.setAttribute('aria-label', `${b.name} entfernen`);
    off.onclick = () => saveDeck(deck.filter((x) => x !== b));
    const text = document.createElement('div');
    text.append(name, what);
    li.append(text, up, off);
    return li;
  }));
  const free = Object.keys(READY).filter((k) => !deck.some((b) => b.what === k));
  $('add-ready').replaceChildren(new Option('Fertige Taste', ''), ...free.map((k) => new Option(READY[k].name, k)));
  $('add-ready').disabled = !free.length;
}
const addButton = async (b) => {
  if (deck.length >= MAX) return void ($('deck-note').textContent = `Mehr als ${MAX} Tasten gehen nicht.`);
  $('deck-note').textContent = ''; ask('');
  await saveDeck([...deck, { id: newKey(), ...b }]);
  $('deck-list').lastElementChild?.scrollIntoView({ block: 'nearest' });
};
// Feld für Adresse oder Tastenkürzel
function ask(kind) {
  $('new').hidden = !kind; $('new').dataset.kind = kind; $('new-what').value = ''; shortcut = [];
  $('new-what').placeholder = kind === 'web' ? 'zum Beispiel twitch.tv' : 'Tasten jetzt drücken';
  $('new-what').setAttribute('aria-label', kind === 'web' ? 'Adresse der Webseite' : 'Tastenkürzel');
  $('deck-note').textContent = '';
  if (kind) $('new-what').focus();
}
$('add-open').onclick = async () => { const p = await pc.chooseProgram(); if (p) addButton({ name: p.name, type: 'open', what: p.what }); };
$('add-web').onclick = () => ask($('new').dataset.kind === 'web' ? '' : 'web');
$('add-keys').onclick = () => ask($('new').dataset.kind === 'keys' ? '' : 'keys');
$('add-ready').onchange = () => { const what = $('add-ready').value; if (what) addButton({ name: READY[what].name, type: 'ready', what }); };
$('new-what').onkeydown = (e) => {
  if ($('new').dataset.kind !== 'keys') return;
  e.preventDefault();
  if (e.repeat) return;
  const held = [[e.ctrlKey, 17], [e.altKey, 18], [e.shiftKey, 16], [e.metaKey, 91]].filter(([on]) => on).map(([, c]) => c);
  shortcut = [...new Set([...held, e.keyCode === 92 ? 91 : e.keyCode])];
  $('new-what').value = shortcut.map(keyName).join(' + ');
};
$('new').onsubmit = (e) => {
  e.preventDefault();
  if ($('new').dataset.kind === 'keys') return shortcut.length ? addButton({ name: shortcut.map(keyName).join('+'), type: 'keys', what: shortcut }) : void ($('deck-note').textContent = 'Drück zuerst die Tasten.');
  const what = address($('new-what').value);
  if (!what) return void ($('deck-note').textContent = 'Das ist keine Adresse. Beispiel: twitch.tv');
  addButton({ name: new URL(what).hostname.replace(/^www\./, ''), type: 'web', what });
};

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

show('');
render();
loadSounds();
saveDeck();
pc.screens().then((r) => { room = r; drawMap(); });
countRelay().catch(console.error);
pc.relay(); // Zugangsdaten schon holen, damit das erste Gerät nicht darauf wartet
pc.key().then((k) => (validKey(k) ? pair(k) : freshKey()));
