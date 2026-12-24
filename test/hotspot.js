// Der Weg „iPhone gibt dem PC das Internet“: Das Gerät nennt nur eine Adresse, die der PC nicht auflösen kann, der PC klopft selbst an.
// Zweitbild vorher mit --remote-debugging-port=9333 starten, dann: electron\electron.exe test\hotspot.js <Datenordner>
require('./still.js');
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'zb-hot-')));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const check = (name, ok, info = '') => { if (!ok) bad++; console.log(ok ? 'OK    ' : 'FEHLER', name, info); };
app.whenReady().then(async () => {
  const target = (await (await fetch('http://127.0.0.1:9333/json')).json()).find((t) => t.type === 'page'), ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  const host = (expression) => new Promise((r) => { ws.onmessage = (e) => r(JSON.parse(e.data).result.result.value); ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })); });
  const own = Object.values(os.networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).address;
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  const js = (c) => win.webContents.executeJavaScript(c, true);
  const key = fs.readFileSync(path.join(process.argv[2], 'schluessel.txt'), 'utf8');
  // Das Angebot verliert alle brauchbaren Adressen, und vom PC kommt keine einzige: nur sein eigenes Anklopfen kann verbinden.
  async function attempt(ip) {
    await host(`hotspot = async () => '${ip}'; relayServers = async () => []; 0`).catch(() => {});
    await win.loadFile(path.join(__dirname, '..', 'docs', 'index.html'));
    await js(`{ const open = openLink; openLink = async (...a) => { const l = await open(...a); return { ...l, close: l.close, send: (m) => l.send({ ...m, sdp: m.sdp?.replace(/^(a=candidate:\\S+ 1 udp \\d+ )\\S+( \\d+ typ host.*)$/gm, '$1gibtsnicht-1234.local$2').replace(/^a=candidate.*(srflx|tcp).*\\r\\n/gm, '') }) }; };
      const set = RTCPeerConnection.prototype.setRemoteDescription; RTCPeerConnection.prototype.setRemoteDescription = function (d) { return set.call(this, { ...d, sdp: d.sdp.replace(/^a=candidate.*\\r\\n/gm, '') }); };
      localStorage.clear(); location.hash = '${key}'; } 0`);
    for (let i = 0; i < 70; i++) { await sleep(200); if (await js("document.documentElement.classList.contains('live')")) return true; }
    return false;
  }
  check('Ohne Anklopfen keine Verbindung (Gegenprobe)', !await attempt(''));
  check('Mit Anklopfen verbunden', await attempt(own));
  console.log(bad ? `${bad} FEHLER` : 'ALLES OK');
  app.exit(bad ? 1 : 0);
}).catch((e) => { console.log('FEHLER', e.stack); app.exit(1); });
