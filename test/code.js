// Koppeln per Code und Vollbild. Zweitbild vorher mit --remote-debugging-port=9333 starten, dann: electron\electron.exe test\code.js
require('./still.js');
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'zb-code-'))); // immer ein Gerät, das noch nichts weiß
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const check = (name, ok, info = '') => { if (!ok) bad++; console.log(ok ? 'OK    ' : 'FEHLER', name, info); };

app.whenReady().then(async () => {
  const target = (await (await fetch('http://127.0.0.1:9333/json')).json()).find((t) => t.type === 'page');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  const host = (expression) => new Promise((r) => { ws.onmessage = (e) => r(JSON.parse(e.data).result.result.value); ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })); });
  const win = new BrowserWindow({ width: 1000, height: 700, useContentSize: true, webPreferences: { backgroundThrottling: false } });
  win.webContents.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1');
  const js = (c) => win.webContents.executeJavaScript(c, true);
  const until = async (c, ms) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await js(c).catch(() => false)) return true; return false; };
  const live = "document.documentElement.classList.contains('live')", note = "document.getElementById('wrong').textContent";
  const type = (c) => js(`(() => { const e = document.getElementById('code'); e.value = '${c}'; e.dispatchEvent(new Event('input')); })()`);
  const pin = async () => (await host("document.getElementById('pin').textContent")).replace(' ', '');

  await win.loadFile(path.join(__dirname, '..', 'docs', 'index.html'));
  await sleep(2000);
  await host('window.fragen = 0; window.antwort = false; allowDevice = async () => { fragen++; return antwort; }; 1'); // statt des Windows-Fensters
  let code = await pin();
  check('PC zeigt einen 6-stelligen Code', /^\d{6}$/.test(code));
  await type(code === '111111' ? '222222' : '111111');
  await until(`/stimmt nicht/.test(${note})`, 15000);
  check('Falscher Code wird abgelehnt', /stimmt nicht/.test(await js(note)) && !await js(live), await js(note));
  check('Falscher Code fragt nicht am PC nach', await host('fragen') === 0);
  await type(code);
  await until(`/abgelehnt/.test(${note})`, 15000);
  check('Nein am PC: Gerät bleibt draußen', /abgelehnt/.test(await js(note)) && !await js(live), await js(note));
  await sleep(1500);
  check('Danach gilt ein neuer Code', /^\d{6}$/.test(await pin()) && await pin() !== code);
  code = await pin();
  await host('antwort = true');
  const t = Date.now();
  await type(code);
  check('Richtiger Code verbindet', await until(live, 30000), `${Date.now() - t} ms`);
  await sleep(500);
  check('Code verschwindet nach der Verbindung', await pin() === '');
  await js("document.getElementById('full').click()");
  check('Vollbild an', await until('!!document.fullscreenElement', 3000));
  await sleep(500);
  await js("document.getElementById('full').click()");
  check('Vollbild aus', await until('!document.fullscreenElement', 3000));
  const chosen = await host('quality');
  await host("document.querySelector('[data-quality=sharp]').click()");
  while (await host('busy')) await sleep(100); // beim Umschalten sind die Knöpfe gesperrt
  await js("say({ t: 'hello', name: 'iPad', w: 820, h: 1180, d: 2 }); document.querySelector('[data-mode=extend]').click()");
  const size = async (w, h) => { // auch warten, bis die Knöpfe am PC wieder frei sind
    const ok = await until(`video.videoWidth === ${w} && video.videoHeight === ${h}`, 20000);
    if (!ok) console.log('       statt dessen', await js("video.videoWidth + ' × ' + video.videoHeight"), await host("JSON.stringify({ extended, busy, error, spur: streams.extend?.getVideoTracks()[0].getSettings() })"));
    while (await host('busy')) await sleep(100);
    return ok;
  };
  check('Erweitern „Scharf“: 2360 × 1640', await size(2360, 1640));
  await host("document.querySelector('[data-quality=fast]').click()");
  check('Umschalten auf „Schnell“: 1768 × 1232', await size(1768, 1232));
  await host("document.querySelector('[data-quality=sharp]').click()");
  check('Zurück auf „Scharf“', await size(2360, 1640));
  await js("document.querySelector('[data-mode=mirror]').click()");
  check('Zurück zu Spiegeln', await size(1920, 1080));
  await host(`document.querySelector('[data-quality=${chosen}]').click()`);
  await win.reload(); await sleep(500);
  check('Beim nächsten Öffnen ohne Code verbunden', await until(live, 30000));
  await win.loadURL('about:blank');
  await until('true', 100);
  for (let i = 0; i < 100 && !await pin(); i++) await sleep(300);
  const next = await pin();
  check('Danach zeigt der PC einen neuen Code', /^\d{6}$/.test(next) && next !== code);
  console.log(bad ? `${bad} FEHLER` : 'ALLES OK');
  app.exit(bad ? 1 : 0);
});
