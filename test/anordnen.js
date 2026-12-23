// Karte schieben, Bildform, geteilte Zwischenablage. Zweitbild vorher mit --remote-debugging-port=9333 starten, dann: electron\electron.exe test\anordnen.js <Datenordner>
const { app, BrowserWindow, clipboard, screen } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'zb-map-')));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0, n = 0;
const check = (name, ok, info = '') => { if (!ok) bad++; console.log(ok ? 'OK    ' : 'FEHLER', name, info); };

app.whenReady().then(async () => {
  const saved = clipboard.readText();
  const target = (await (await fetch('http://127.0.0.1:9333/json')).json()).find((t) => t.type === 'page');
  const ws = new WebSocket(target.webSocketDebuggerUrl), waiting = new Map();
  await new Promise((r) => { ws.onopen = r; });
  ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m.result); };
  const cdp = (method, params) => new Promise((r) => { waiting.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  const host = async (expression) => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
  const shot = async (name) => fs.writeFileSync(path.join(app.getPath('userData'), '..', `zb-${name}.png`), Buffer.from((await cdp('Page.captureScreenshot', {})).data, 'base64'));
  const win = new BrowserWindow({ width: 1180, height: 796, x: 0, y: 0, useContentSize: true, frame: false, webPreferences: { backgroundThrottling: false } });
  win.webContents.setUserAgent('Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1');
  const js = (c) => win.webContents.executeJavaScript(c, true);
  const until = async (test, ms) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await test().catch(() => false)) return true; return false; };
  const page = path.join(__dirname, '..', 'docs', 'index.html');
  await win.loadFile(page);
  await js(`Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 }); Object.defineProperty(window, 'devicePixelRatio', { value: 2 });
    window.fake = ''; Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.fake = t; }, readText: async () => window.fake } });
    location.hash = '${fs.readFileSync(path.join(process.argv[2], 'schluessel.txt'), 'utf8')}'`);
  check('Verbunden', await until(() => js("document.documentElement.classList.contains('live')"), 30000));
  await sleep(800);
  await shot('spiegeln');

  const idle = () => until(async () => !await host('busy') && !await js("document.querySelector('[data-mode=extend]').disabled"), 30000);
  const vdd = () => { const d = screen.getAllDisplays().find((x) => /VDD/i.test(x.label)); return d && { ...screen.dipToScreenRect(null, d.bounds), scale: d.scaleFactor }; };
  // Zieht den Kasten mit der Maus auf einen Punkt der Karte (0..1).
  const drag = async (fx, fy, name) => {
    const p = await host("(() => { const t = $('tile').getBoundingClientRect(), m = $('map').getBoundingClientRect(); return { x: t.x + t.width / 2, y: t.y + t.height / 2, mx: m.x, my: m.y, mw: m.width, mh: m.height }; })()");
    const to = { x: p.mx + p.mw * fx, y: p.my + p.mh * fy }, mouse = (type, x, y) => cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    await mouse('mousePressed', p.x, p.y);
    for (let i = 1; i <= 8; i++) { await mouse('mouseMoved', p.x + (to.x - p.x) * i / 8, p.y + (to.y - p.y) * i / 8); await sleep(20); }
    if (name) await shot(name);
    await mouse('mouseReleased', to.x, to.y);
    await sleep(300); await idle();
  };
  const picture = async () => { // fließen nach dem Umbau Bilder, und kommen sie vom zweiten Bildschirm?
    const v = screen.getAllDisplays().find((x) => /VDD/i.test(x.label)).bounds;
    const red = new BrowserWindow({ x: v.x + 50, y: v.y + 50, width: 400, height: 300, frame: false, focusable: false, backgroundColor: '#ff0000' });
    const ok = await until(() => js("(() => { const c = document.createElement('canvas'); c.width = video.videoWidth; c.height = video.videoHeight; const g = c.getContext('2d'); g.drawImage(video, 0, 0); const d = g.getImageData(250, 250, 1, 1).data; return d[0] > 200 && d[1] < 60; })()"), 8000);
    red.destroy();
    return ok;
  };
  const beside = { links: (v) => Math.abs(v.x + v.width) <= 2, oben: (v) => Math.abs(v.y + v.height) <= 2, unten: (v) => Math.abs(v.y - 1080) <= 2, rechts: (v) => Math.abs(v.x - 1920) <= 2 };
  await host("localStorage.setItem('quality', quality = 'sharp')");
  await drag(.15, .5, 'ziehen');
  for (const [side, x, y] of [['links'], ['oben', .5, .12], ['unten', .5, .88], ['rechts', .85, .5]]) {
    if (x) await drag(x, y);
    await until(async () => vdd() && beside[side](vdd()), 6000);
    const v = vdd();
    check(`Kasten nach ${side} gezogen: Windows legt den Bildschirm dorthin`, !!v && beside[side](v) && await host('mode') === 'extend', JSON.stringify(v));
    check('  Bild kommt danach vom zweiten Bildschirm', !!v && await picture());
    check('  Text nennt die Seite', (await host("$('explain').textContent")).includes({ links: 'linken', oben: 'oberen', unten: 'unteren', rechts: 'rechten' }[side]));
  }
  await shot('erweitern');
  const size = () => js("video.videoWidth + 'x' + video.videoHeight");
  check('Form passt zur sichtbaren Fläche, kein Rand', await size() === '2360x1592' && await js("video.classList.contains('fill')"), await size());
  await js("$('knob').click()");
  await js("$('clips').click()");
  await js("$('full').click()");
  check('Vollbild an, Schalter zeigt es', await until(() => js("!!document.fullscreenElement && $('full').getAttribute('aria-checked') === 'true'"), 4000));
  const full = await js("[Math.round(root.clientWidth / 4) * 8, Math.round(root.clientHeight / 4) * 8].map((x, i, a) => Math.round(x * Math.min(1, 2560 / a[0]) / 8) * 8).join('x')");
  check('Zweiter Bildschirm übernimmt die Vollbild-Form', await until(async () => await size() === full, 25000), `${await size()} erwartet ${full}`);
  await idle();
  await js("$('full').click()");
  check('Vollbild aus, alte Form zurück', await until(async () => await size() === '2360x1592', 25000), await size());
  await idle(); await sleep(400);

  await host("$('clips').click()");
  await host("$('shared').value = 'Getippt am PC ä'; $('shared').dispatchEvent(new Event('input'))");
  check('Am PC getippt, steht auf dem Gerät', await until(() => js("$('shared').value === 'Getippt am PC ä'"), 3000));
  check('  und liegt in der Windows-Zwischenablage', clipboard.readText() === 'Getippt am PC ä');
  await js("$('take').click()"); await sleep(200);
  check('  „Kopieren“ legt es in die des Geräts', await js("window.fake === 'Getippt am PC ä'"));
  await js("$('shared').value = 'Getippt am iPad ß'; $('shared').dispatchEvent(new Event('input'))");
  check('Am Gerät getippt, steht am PC', await until(() => host("$('shared').value === 'Getippt am iPad ß'"), 3000));
  await sleep(200);
  check('  und liegt in der Windows-Zwischenablage', clipboard.readText() === 'Getippt am iPad ß');
  await js("window.fake = 'Eingefügt'; $('send').click()");
  check('  „Einfügen“ teilt den Text des Geräts', await until(() => host("$('shared').value === 'Eingefügt'"), 3000));
  await shot('ablage');
  fs.writeFileSync(path.join(app.getPath('userData'), '..', 'zb-ipad.png'), (await win.webContents.capturePage()).toPNG());
  await host("$('clip-back').click()");
  await js("$('knob').click()"); await sleep(500);
  fs.writeFileSync(path.join(app.getPath('userData'), '..', 'zb-ipad-zu.png'), (await win.webContents.capturePage()).toPNG());
  await js("document.querySelector('[data-mode=mirror]').click()"); await sleep(500); await idle();
  check('Zurück zu Spiegeln', !vdd());
  await js("document.querySelector('[data-mode=extend]').click()"); await sleep(500); await idle();
  check('Beim nächsten Erweitern steht er wieder rechts', !!vdd() && beside.rechts(vdd()), JSON.stringify(vdd()));
  await js("document.querySelector('[data-mode=mirror]').click()"); await sleep(500); await idle();
  clipboard.writeText(saved);
  console.log(bad ? `${bad} FEHLER` : 'ALLES OK', 'Bilder in', path.join(app.getPath('userData'), '..'));
  app.exit(bad ? 1 : 0);
}).catch((e) => { console.log('FEHLER', e.stack); app.exit(1); });
