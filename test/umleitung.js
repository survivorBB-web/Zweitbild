// Prüft den Umweg über einen Umleitungsserver. Zweitbild vorher mit --remote-debugging-port=9333 starten,
// dann: electron\electron.exe test\umleitung.js
require('./still.js');
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const turn = require('./turn.js');
const ROOT = path.join(__dirname, '..');
app.setPath('userData', path.join(ROOT, 'data', 'test-umleitung'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const only = (on) => `(() => { const Real = window.Real ??= RTCPeerConnection; RTCPeerConnection = ${on} ? function (c) { return window.last = new Real({ ...c, iceTransportPolicy: 'relay' }); } : function (c) { return window.last = new Real(c); }; })()`;
let bad = 0;
const check = (name, ok, info = '') => { if (!ok) bad++; console.log(ok ? 'OK    ' : 'FEHLER', name, info); };

app.whenReady().then(async () => {
  const ip = Object.values(os.networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal).address;
  const server = await turn(ip, 'u', 'p');
  const list = JSON.stringify([{ urls: `turn:${ip}:${server.port}?transport=udp`, username: 'u', credential: 'p' }]);
  const target = (await (await fetch('http://127.0.0.1:9333/json')).json()).find((t) => t.type === 'page');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  const host = (expression) => new Promise((r) => { ws.onmessage = (e) => r(JSON.parse(e.data).result); ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })); });
  const key = fs.readFileSync(path.join(ROOT, 'data', 'schluessel.txt'), 'utf8');
  const win = new BrowserWindow({ width: 900, height: 600, webPreferences: { backgroundThrottling: false } });
  const js = (c) => win.webContents.executeJavaScript(c, true);

  async function trial(name, pcRelay, pcOnly, deviceOnly, want) {
    await host(`relayServers = async () => ${pcRelay ? list : '[]'}; ${only(pcOnly)}`);
    await win.loadFile(path.join(ROOT, 'docs', 'index.html'));
    await js(only(deviceOnly));
    const before = server.stats.bytes, t = Date.now();
    await js(`location.hash = '${key}'`);
    let live = false, failed = false;
    while (!live && !failed && Date.now() - t < 32000) { await sleep(200); live = await js("document.documentElement.classList.contains('live')"); failed = await js("!document.getElementById('retry').hidden"); }
    const ms = Date.now() - t;
    await sleep(live ? 4000 : 0);
    const info = await js(`(async () => { const v = document.querySelector('video'); const s = [...(await last.getStats()).values()]; const x = s.find((r) => r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded'); const typ = (id) => s.find((r) => r.id === id)?.candidateType; return { bild: v.videoWidth + 'x' + v.videoHeight, fps: s.find((r) => r.type === 'inbound-rtp')?.framesPerSecond, weg: x && typ(x.localCandidateId) + '/' + typ(x.remoteCandidateId), text: document.getElementById('text').textContent }; })()`).catch(() => ({}));
    const kb = Math.round((server.stats.bytes - before) / 1024);
    check(name, want({ live, kb, ...info }), JSON.stringify({ ms, live, kb, ...(live ? { ...info, text: undefined } : { text: info.text }) }));
  }
  // Bewegung auf dem Hauptbildschirm, sonst kommen bei ruhigem Bild kaum neue Bilder.
  const mover = new BrowserWindow({ x: 40, y: 40, width: 420, height: 320, focusable: false, alwaysOnTop: true, webPreferences: { backgroundThrottling: false } });
  await mover.loadURL('data:text/html,<pre id=a></pre><script>let i=0;setInterval(()=>{a.textContent=Array.from({length:15},(_,k)=>"Zeile "+(i+k)).join("\\n");i++},16)</script>');
  await trial('PC nutzt die Umleitung', true, true, false, (r) => r.live && r.kb > 200 && r.bild !== '0x0');
  const counted = async () => (await host('countRelay().then(() => pc.usage(0)).then((u) => u.bytes)')).result.value;
  const c0 = await counted(), s0 = server.stats.bytes;
  await sleep(3000);
  const c = await counted() - c0, s = server.stats.bytes - s0;
  check('Verbrauch wird gezählt, nie zu wenig', c >= s && c < s * 1.5 + 20000, JSON.stringify({ gezählt: c, server: s }));
  await trial('Gerät nutzt sie beim zweiten Versuch selbst', true, false, true, (r) => r.live && r.kb > 200 && /^relay/.test(r.weg));
  await trial('Direkter Weg hat Vorrang', true, false, false, (r) => r.live && !/relay/.test(r.weg));
  await trial('Ohne Umleitung: Hinweis auf „Andere Netze“', false, true, false, (r) => !r.live && /Andere Netze/.test(r.text));
  await host('location.reload()'); // Eingriffe in die laufende App zurücknehmen
  console.log(bad ? `${bad} FEHLER` : 'ALLES OK');
  app.exit(bad ? 1 : 0);
});
