const $ = (id) => document.getElementById(id);
const video = $('screen'), root = document.documentElement;
let relay = [], key, pc, dc, run = 0, lastPong = 0, clipFromPc = null, lastText = '', barTimer, toastTimer, wake;

// ---- Anzeige ----
function panel(title, text, { retry = false, guide = false } = {}) {
  root.classList.remove('live');
  $('toast').hidden = true;
  $('title').textContent = title;
  $('text').textContent = text;
  $('retry').hidden = !retry;
  $('help').hidden = !retry;
  $('guide').hidden = !guide;
}
function toast(text, stay) {
  clearTimeout(toastTimer);
  $('toast').textContent = text;
  $('toast').hidden = false;
  if (!stay) toastTimer = setTimeout(() => { $('toast').hidden = true; }, 2200);
}
function tools(show) {
  clearTimeout(barTimer);
  root.classList.toggle('tools', show);
  $('bar').inert = !show;
  if (show) barTimer = setTimeout(() => tools(false), 6000);
}

const showGuide = () => panel('Dein iPhone oder iPad als Bildschirm für den PC', 'In drei Schritten verbunden. Das machst du nur einmal.', { guide: true });

// ---- Verbindung ----
const within = (promise, ms, reason) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error(reason)), ms))]);

function hangUp() {
  if (dc) dc.onclose = null;
  pc?.close();
  pc = dc = null;
}

async function attempt(mine) {
  let gotAnswer, isOpen, link;
  const answer = new Promise((r) => { gotAnswer = r; });
  const open = new Promise((r) => { isOpen = r; });
  const id = newKey();
  hangUp();
  const p = pc = new RTCPeerConnection({ iceServers: [...ICE, ...relay] });
  try {
    link = await openLink(key, (m) => { if (m.t === 'answer' && m.id === id) gotAnswer(m); }, (on) => on && isOpen());
    const tr = p.addTransceiver('video', { direction: 'recvonly' });
    // H.264 zuerst: läuft auf PC und iPhone in Hardware. Wenige Formate halten die Nachricht klein.
    const all = RTCRtpReceiver.getCapabilities('video').codecs;
    const pick = (re) => all.filter((c) => re.test(c.mimeType));
    tr.setCodecPreferences?.([...pick(/h264/i), ...pick(/vp8|rtx/i)]);
    p.ontrack = (e) => {
      if ('jitterBufferTarget' in e.receiver) e.receiver.jitterBufferTarget = 0;
      video.srcObject = new MediaStream([e.track]);
      video.play().catch(() => {});
    };
    const c = dc = p.createDataChannel('zweitbild');
    c.onmessage = (e) => onMessage(JSON.parse(e.data));
    const ready = new Promise((r) => { c.onopen = r; });
    await p.setLocalDescription(await p.createOffer());
    await Promise.all([gathered(p), within(open, 8000, 'offline')]);
    await link.send({ t: 'offer', id, sdp: p.localDescription.sdp });
    const { sdp, relay: servers } = await within(answer, 9000, 'silent');
    relay = servers || []; // fehlt bei einer älteren PC-App
    await p.setRemoteDescription({ type: 'answer', sdp });
    await within(ready, 12000, 'blocked');
    if (mine !== run) return;
    c.onclose = () => connect();
    lastPong = Date.now();
    say({ t: 'hello', name: device(), w: screen.width, h: screen.height });
    root.classList.add('live');
    tools(true);
    stayAwake();
  } finally { link?.close(); }
}

const problems = {
  offline: ['Kein Internet', 'Die Vermittlung ist nicht erreichbar. Prüfe WLAN oder mobile Daten.'],
  silent: ['Dein PC antwortet nicht', 'Läuft Zweitbild auf dem PC, und ist er mit dem Internet verbunden? Nach „Neuer Code“ musst du neu scannen.'],
  blocked: ['Dieses Netz blockiert die Verbindung', 'Klick am PC in Zweitbild auf „Andere Netze“ und richte die Umleitung ein. Oder verbinde PC und Gerät mit demselben WLAN.'],
  stuck: ['Dieses Netz blockiert die Verbindung', 'Auch die Umleitung kommt hier nicht durch. Wechsle auf diesem Gerät zwischen WLAN und mobilen Daten.'],
};

async function connect() {
  const mine = ++run;
  if (!key) return showGuide();
  panel('Verbinde mit deinem PC', 'Einen Moment.');
  let reason;
  for (let i = 0; i < 2; i++) {
    try { return await attempt(mine); } catch (e) { reason = e.message; console.warn(e); }
    if (mine !== run) return;
  }
  hangUp();
  if (reason === 'blocked' && relay.length) reason = 'stuck';
  panel(...(problems[reason] || ['Verbindung fehlgeschlagen', reason]), { retry: true });
}

const say = (obj) => { if (dc?.readyState === 'open') { dc.send(JSON.stringify(obj)); return true; } return false; };
const device = () => (/iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1 ? 'iPad' : 'Browser');

setInterval(() => {
  if (document.hidden || !root.classList.contains('live')) return;
  if (Date.now() - lastPong > 9000) connect();
  else say({ t: 'ping' });
}, 3000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (root.classList.contains('live')) { lastPong = Date.now() - 5000; say({ t: 'ping' }); video.play().catch(() => {}); stayAwake(); }
  else if (!$('retry').hidden) connect();
});
addEventListener('pagehide', hangUp);
async function stayAwake() { try { wake = await navigator.wakeLock?.request('screen'); } catch { /* Gerät erlaubt es gerade nicht */ } }

// ---- Nachrichten vom PC ----
function onMessage(m) {
  if (m.t === 'pong') lastPong = Date.now();
  if (m.t === 'state') {
    document.querySelectorAll('[data-mode]').forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.mode === m.mode);
      b.disabled = m.busy;
    });
    if (m.error) toast(m.error);
  }
  if (m.t === 'clip' && m.text !== lastText) {
    clipFromPc = m.text;
    // iOS erlaubt das Schreiben nur bei einer Berührung. Klappt es sofort nicht, übernimmt es der nächste Tipp.
    takeClip().catch(() => toast('Text vom PC: tippen zum Übernehmen', true));
  }
}

// ---- Zwischenablage ----
async function takeClip() {
  const text = clipFromPc;
  if (text === null) return;
  await navigator.clipboard.writeText(text);
  lastText = text;
  if (clipFromPc === text) clipFromPc = null;
  toast('Text vom PC übernommen');
}
function sendClip(text) {
  if (!text) return toast('Hier ist kein Text kopiert');
  if (text.length > MAX_CLIP) return toast('Text ist zu lang');
  lastText = text;
  clipFromPc = null;
  toast(say({ t: 'clip', text }) ? 'An den PC gesendet' : 'Nicht verbunden');
}
const tapClip = () => takeClip().catch(() => toast('Kopieren hat nicht geklappt'));

video.onclick = () => {
  if (video.paused) video.play().catch(() => {});
  if (clipFromPc !== null) tapClip();
  else tools(!root.classList.contains('tools'));
};
$('toast').onclick = () => { if (clipFromPc !== null) tapClip(); else $('toast').hidden = true; };
$('send').onclick = () => navigator.clipboard.readText().then(sendClip, () => toast('Einfügen wurde nicht erlaubt'));
document.addEventListener('paste', (e) => {
  if (!root.classList.contains('live')) return;
  e.preventDefault();
  sendClip(e.clipboardData.getData('text/plain'));
});
document.querySelectorAll('[data-mode]').forEach((b) => { b.onclick = () => { tools(true); say({ t: 'mode', mode: b.dataset.mode }); }; });

// ---- Start ----
const keyFrom = (s) => { const k = s.trim().split('#').pop(); return validKey(k) ? k : ''; };
document.documentElement.classList.toggle('on-pc', /Windows/.test(navigator.userAgent));
$('help').onclick = showGuide;
$('retry').onclick = () => connect();
$('pair').onsubmit = (e) => {
  e.preventDefault();
  const k = keyFrom($('code').value);
  if (!k) return void ($('wrong').textContent = 'Das ist kein Kopplungslink. Kopiere ihn auf dem PC mit „Link kopieren“.');
  location.hash = k; // bleibt in der Adresse, damit das Symbol auf dem Home-Bildschirm ihn mitnimmt
};
function start() {
  key = keyFrom(location.hash) || localStorage.getItem('key') || '';
  if (key) localStorage.setItem('key', key);
  connect();
}
addEventListener('hashchange', start);
start();
