const $ = (id) => document.getElementById(id);
const video = $('screen'), root = document.documentElement;
let me = localStorage.getItem('geraet'); // Kennung, damit sich der PC die Aufgabe dieses Geräts merkt
if (!validKey(me)) localStorage.setItem('geraet', me = newKey());
let relay = [], key, pc, dc, run = 0, lastPong = 0, clipFromPc = null, toastTimer, wake;

// ---- Anzeige ----
function panel(title, text, { retry = false, guide = false } = {}) {
  tools(false);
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
  root.classList.toggle('tools', show);
  $('side').inert = !show;
  $('knob').setAttribute('aria-expanded', show);
  if (!show) $('shared').blur(); // Tastatur mit schließen
}

const onPc = /Windows/.test(navigator.userAgent);
const showGuide = () => {
  if (onPc) panel('Dein iPhone oder iPad als Bildschirm für den PC', 'In drei Schritten verbunden. Das machst du nur einmal.', { guide: true });
  else panel('Mit dem PC verbinden', 'Der Code steht am PC im Fenster von Zweitbild. Du brauchst ihn nur einmal.', { guide: true });
};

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
    items.length = 0; // der PC schickt den Verlauf bei jeder Verbindung neu
    c.onmessage = (e) => onMessage(JSON.parse(e.data));
    const ready = new Promise((r) => { c.onopen = r; });
    await p.setLocalDescription(await p.createOffer());
    await Promise.all([gathered(p), within(open, 8000, 'offline')]);
    if (mine !== run) return; // inzwischen läuft ein neuerer Versuch, dessen Verbindung darf dieser nicht ersetzen
    await link.send({ t: 'offer', id, device: me, at: Date.now(), sdp: p.localDescription.sdp });
    const { sdp, relay: servers } = await within(answer, 9000, 'silent');
    relay = servers || []; // fehlt bei einer älteren PC-App
    await p.setRemoteDescription({ type: 'answer', sdp });
    await within(ready, 12000, 'blocked');
    if (mine !== run) return;
    c.onclose = () => connect();
    lastPong = Date.now();
    sent = visible();
    say({ t: 'hello', name: device(), ...sent });
    root.classList.add('live');
    stayAwake();
  } finally { link?.close(); }
}

const device = () => (/iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1 ? 'iPad' : 'Browser');
const problems = {
  offline: ['Kein Internet', 'Die Vermittlung ist nicht erreichbar. Prüfe WLAN oder mobile Daten.'],
  silent: ['Dein PC antwortet nicht', 'Läuft Zweitbild auf dem PC, und ist er mit dem Internet verbunden? Hast du am PC alle Geräte abgemeldet, gib einen neuen Code ein.'],
  blocked: ['Dieses Netz blockiert die Verbindung', device() === 'iPhone' ? 'Gibt dieses iPhone dem PC das Internet? Dann lass es am Hotspot und verbinde es nicht mit dem WLAN des PCs. Klick am PC in Zweitbild auf „Andere Netze“ und richte die Umleitung ein.' : 'Klick am PC in Zweitbild auf „Andere Netze“ und richte die Umleitung ein. Oder verbinde PC und Gerät mit demselben WLAN.'],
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
  if (padMessage(m)) return;
  if (m.t === 'pong') lastPong = Date.now();
  if (m.t === 'state') {
    setPads(m.mode);
    showFull();
    document.querySelectorAll('[data-mode]').forEach((b) => {
      if (b.dataset.mode === 'deck' || b.dataset.mode === 'sound') b.hidden = !m.pads; // PC-Apps vor 1.6 kennen das nicht
      b.setAttribute('aria-pressed', b.dataset.mode === m.mode);
      b.disabled = m.busy;
    });
    if (m.error) toast(m.error);
    instant = !!m.live;
    drawClips();
  }
  if (m.t === 'draft' && $('shared').value !== m.text) $('shared').value = m.text;
  if (m.t === 'clear') { items.length = 0; drawClips(); }
  if (m.t === 'clip') {
    addItem(items, { text: m.text, from: m.mine ? 'Dieses Gerät' : m.from || 'PC', at: m.at || Date.now() });
    drawClips();
    if (m.mine || m.old) return;
    clipFromPc = m.text;
    if (root.classList.contains('tools') && !$('clip').hidden) return; // steht schon sichtbar im Verlauf
    // iOS erlaubt das Schreiben nur bei einer Berührung. Klappt es sofort nicht, übernimmt es der nächste Tipp.
    takeClip().catch(() => toast('Text vom PC: tippen zum Übernehmen', true));
  }
}

// ---- Zwischenablage ----
const items = [];
let instant = false, typing;
function drawClips() {
  showItems($('items'), items, (item) => navigator.clipboard.writeText(item.text).then(() => { if (clipFromPc === item.text) clipFromPc = null; toast('Kopiert'); }, () => toast('Kopieren hat nicht geklappt')));
  $('empty').hidden = items.length > 0;
  $('clear').hidden = !items.length;
  $('live').setAttribute('aria-checked', instant);
  $('live').querySelector('small').textContent = instant ? 'Kopiertes kommt sofort an' : 'Erst „Senden“ schickt den Text';
}
async function takeClip() {
  const text = clipFromPc;
  if (text === null) return;
  await navigator.clipboard.writeText(text);
  if (clipFromPc === text) clipFromPc = null;
  toast('Text vom PC übernommen');
}
function sendClip(text) {
  if (!text) return toast('Im Feld steht noch nichts');
  if (text.length > MAX_CLIP) return toast('Text ist zu lang');
  clearTimeout(typing);
  if (!say({ t: 'clip', text })) return toast('Nicht verbunden');
  $('shared').value = '';
  if (instant) say({ t: 'draft', text: '' });
  toast('An den PC gesendet');
}
// Eingefügter Text landet im Feld. Nur mit „Live“ geht er sofort los.
function pasted(text) {
  if (!text) return toast('Hier ist kein Text kopiert');
  if (instant) return sendClip(text);
  $('shared').value = text.slice(0, MAX_CLIP);
  $('clip').hidden = false;
  $('clips').setAttribute('aria-expanded', true);
  tools(true);
}
$('shared').maxLength = MAX_CLIP;
$('shared').oninput = () => { clearTimeout(typing); if (instant) typing = setTimeout(() => say({ t: 'draft', text: $('shared').value }), 150); };
$('send').onclick = () => sendClip($('shared').value);
$('paste').onclick = () => navigator.clipboard.readText().then(pasted, () => toast('Einfügen wurde nicht erlaubt'));
$('live').onclick = () => say({ t: 'live', on: !instant });
$('clear').onclick = () => say({ t: 'clear' });
const tapClip = () => takeClip().catch(() => toast('Kopieren hat nicht geklappt'));

video.onclick = () => {
  if (video.paused) video.play().catch(() => {});
  if (root.classList.contains('tools')) tools(false);
  else if (clipFromPc !== null) tapClip();
};
$('toast').onclick = () => { if (clipFromPc !== null) tapClip(); else $('toast').hidden = true; };
document.addEventListener('paste', (e) => {
  if (!root.classList.contains('live') || e.target === $('shared')) return;
  e.preventDefault();
  pasted(e.clipboardData.getData('text/plain'));
});
document.querySelectorAll('[data-mode]').forEach((b) => { b.onclick = () => say({ t: 'mode', mode: b.dataset.mode }); });
$('knob').onclick = () => tools(!root.classList.contains('tools'));
$('clips').onclick = () => { $('clip').hidden = !$('clip').hidden; $('clips').setAttribute('aria-expanded', !$('clip').hidden); };

// ---- Vollbild ----
// iPad: die ganze Seite. Geht das nicht (iPhone, vielleicht auch das Symbol auf dem Home-Bildschirm), füllt das Bild allein den Bildschirm.
const enter = root.requestFullscreen || root.webkitRequestFullscreen;
const pageFull = () => document.fullscreenElement || document.webkitFullscreenElement;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
$('full').onclick = async () => {
  try {
    if (pageFull()) return await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    if (enter) {
      try { await enter.call(root); } catch (e) { console.warn(e); }
      for (let i = 0; i < 8 && !pageFull(); i++) await pause(60); // ältere Safari-Fassung meldet nur per Ereignis
      if (pageFull()) return;
    }
    video.webkitEnterFullscreen();
  } catch { toast('Vollbild geht hier nicht'); }
};
const showFull = () => {
  $('full').hidden = !enter && (!video.webkitEnterFullscreen || !!padRole); // auf dem iPhone kann nur das Bild selbst Vollbild
  $('full').setAttribute('aria-checked', !!pageFull() || !!video.webkitDisplayingFullscreen); resized();
};
for (const name of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(name, showFull);
video.addEventListener('webkitbeginfullscreen', showFull);
video.addEventListener('webkitendfullscreen', () => { showFull(); video.play().catch(() => {}); });

// ---- Bildform ----
// Der PC gibt dem zweiten Bildschirm genau die Form der sichtbaren Fläche, dann bleiben keine Ränder.
let sent, sizeTimer;
const upright = () => root.clientWidth <= root.clientHeight;
function visible() {
  const whole = device() === 'Browser' || upright() || video.webkitDisplayingFullscreen;
  return { w: whole ? screen.width : root.clientWidth, h: whole ? screen.height : root.clientHeight, d: devicePixelRatio };
}
function resized() {
  fit();
  clearTimeout(sizeTimer);
  sizeTimer = setTimeout(() => {
    const now = visible();
    // Hochkant und mit offener Tastatur bleibt der zweite Bildschirm, wie er ist.
    if (!sent || upright() || document.activeElement === $('shared') || (now.w === sent.w && now.h === sent.h)) return;
    if (say({ t: 'view', name: device(), ...now })) sent = now;
  }, 700);
}
// Weicht die Form nur durch Runden ab, füllt das Bild die Fläche ganz.
function fit() {
  const ratio = video.videoWidth / video.videoHeight / (root.clientWidth / root.clientHeight);
  video.classList.toggle('fill', Math.abs(ratio - 1) < .015);
}
addEventListener('resize', resized);
video.addEventListener('resize', fit);
$('shared').addEventListener('blur', resized);

// ---- Start ----
root.classList.toggle('on-pc', onPc);
$('install').open = onPc;
$('home').hidden = device() === 'Browser' || navigator.standalone === true;
$('help').onclick = showGuide;
$('retry').onclick = () => connect();
const wrongCode = {
  denied: 'Am PC wurde abgelehnt. Dort steht jetzt ein neuer Code.',
  wrong: 'Der Code stimmt nicht. Vergleiche ihn mit dem Fenster am PC.',
  silent: 'Kein PC antwortet. Ist Zweitbild am PC offen und der Code dort zu sehen?',
  offline: 'Kein Internet. Prüfe WLAN oder mobile Daten.',
};
let checking = false;
$('code').oninput = () => {
  const d = $('code').value.replace(/\D/g, '').slice(0, 6);
  $('code').value = d.length > 3 ? d.slice(0, 3) + ' ' + d.slice(3) : d;
  if (d.length === 6) $('pair').requestSubmit();
};
$('pair').onsubmit = async (e) => {
  e.preventDefault();
  const code = $('code').value.replace(/\D/g, '');
  if (code.length !== 6 || checking) return;
  checking = $('code').readOnly = true;
  $('wrong').textContent = 'Wird geprüft …';
  try {
    const k = await enterCode(code, undefined, undefined, () => { $('wrong').textContent = 'Der Code stimmt. Klick jetzt am PC auf „Verbinden“.'; });
    $('wrong').textContent = '';
    localStorage.setItem('key', k);
    remember(k);
    history.replaceState(null, '', '#' + k);
    start();
  } catch (e) { $('wrong').textContent = wrongCode[e.message] || 'Das hat nicht geklappt. Versuch es noch einmal.'; }
  checking = $('code').readOnly = false;
  $('code').value = '';
};
// Links mit Schlüssel (bis Version 1.2) gelten weiter, aber nur beim ersten Öffnen.
// Sonst würde ein altes Symbol auf dem Home-Bildschirm einen später eingegebenen Code überstimmen.
const used = () => JSON.parse(localStorage.getItem('used') || '[]');
const remember = (k) => localStorage.setItem('used', JSON.stringify([...used().filter((u) => u !== k), k].slice(-20)));
function start() {
  const fromLink = location.hash.slice(1);
  if (validKey(fromLink) && !used().includes(fromLink)) { localStorage.setItem('key', fromLink); remember(fromLink); }
  key = localStorage.getItem('key') || '';
  connect();
}
addEventListener('hashchange', start);
start();
