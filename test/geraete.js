// Mehrere Geräte zugleich mit eigener Aufgabe, Stream Deck, Soundboard. Zweitbild vorher mit --remote-debugging-port=9333 starten, dann:
// electron\electron.exe test\geraete.js <Datenordner> [erweitern]   Mit „erweitern“ schaltet der Test den zweiten Bildschirm ein.
require('./still.js');
const { app, BrowserWindow, session } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'zb-ger-')));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0, n = 0;
const check = (name, ok, info = '') => { if (!ok) bad++; console.log(ok ? 'OK    ' : 'FEHLER', name, info); };
const [data, extend] = process.argv.slice(2);

app.whenReady().then(async () => {
  const target = (await (await fetch('http://127.0.0.1:9333/json')).json()).find((t) => t.type === 'page');
  const ws = new WebSocket(target.webSocketDebuggerUrl), waiting = new Map();
  await new Promise((r) => { ws.onopen = r; });
  ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m.result); };
  const cdp = (method, params) => new Promise((r) => { waiting.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  const host = async (expression) => { const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(expression + ' ' + r.exceptionDetails.exception?.description); return r.result.value; };
  const shotHost = async (name) => fs.writeFileSync(path.join(os.tmpdir(), `zb-${name}.png`), Buffer.from((await cdp('Page.captureScreenshot', {})).data, 'base64'));
  const until = async (test, ms = 5000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(80)) if (await test().catch(() => false)) return true; return false; };
  const key = fs.readFileSync(path.join(data, 'schluessel.txt'), 'utf8'), page = path.join(__dirname, '..', 'docs', 'index.html');
  const UA = { iPhone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1', iPad: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1' };
  async function device(name, w, h) {
    const win = new BrowserWindow({ title: 'TEST ' + name, width: w, height: h, x: 40, y: 40, show: false, focusable: false, frame: false, useContentSize: true, webPreferences: { backgroundThrottling: false, partition: 'p' + ++n } });
    win.webContents.setUserAgent(UA[name]);
    win.showInactive();
    const js = (c) => win.webContents.executeJavaScript(c, true);
    const open = async () => { await win.loadFile(page); await js(`Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 }); location.hash = '${key}'; 0`); return until(() => js("document.documentElement.classList.contains('live')"), 30000); };
    const fps = () => js(`(async () => { const f = async () => [...(await pc.getStats()).values()].find((r) => r.type === 'inbound-rtp')?.framesDecoded || 0; const a = await f(); await new Promise((r) => setTimeout(r, 1500)); return (await f() - a) / 1.5; })()`);
    return { win, js, open, fps, shot: async (file) => { win.moveTop(); await sleep(300); try { fs.writeFileSync(path.join(os.tmpdir(), `zb-${file}.png`), (await win.webContents.capturePage()).toPNG()); } catch (e) { console.log('Bildschirmfoto nicht möglich:', e.message); } } };
  }
  const roles = () => host("live().map((p) => p.name + ':' + p.role).sort().join(' ')");
  const moving = new BrowserWindow({ title: 'TEST', width: 160, height: 90, x: 10, y: 900, focusable: false, frame: false, alwaysOnTop: true, show: false, webPreferences: { backgroundThrottling: false } });
  await moving.loadURL('data:text/html,<style>@keyframes a{to{transform:translateX(90px)}}div{width:50px;height:50px;background:red;animation:a .5s infinite alternate linear}</style><div></div>');
  moving.showInactive();

  await host("localStorage.removeItem('geraete'); Object.keys(known).forEach((k) => delete known[k]); 0");
  const pad = await device('iPad', 1180, 796), phone = await device('iPhone', 390, 760);
  check('iPad verbunden', await pad.open());
  check('  startet mit Spiegeln und bekommt ein Bild', await until(async () => await roles() === 'iPad:mirror') && await until(async () => await pad.fps() > 10, 8000));
  await host("$('more').click()");
  check('PC zeigt den Code für ein weiteres Gerät', await until(async () => /^\d{3} \d{3}$/.test(await host("$('pin').textContent"))));
  await pad.open();
  await sleep(800);
  check('  iPad verbindet sich neu: Code bleibt stehen, iPad steht nur einmal da', await host("document.body.classList.contains('adding') && live().length === 1 && peers.size === 1"));
  check('iPhone kommt dazu, iPad bleibt', await phone.open() && await until(async () => await roles() === 'iPad:mirror iPhone:mirror'), await roles());
  check('  der Code schließt sich', await until(() => host("!document.body.classList.contains('adding') && $('pin').textContent === ''")));
  const rates = [await pad.fps(), await phone.fps()];
  check('  beide bekommen ein Bild', rates.every((r) => r > 10), rates.map(Math.round).join(' und ') + ' Bilder/s');
  await sleep(300); await shotHost('pc-zwei');

  // Aufgabe am PC: Kasten anklicken, dann wählen
  await host("live().find((p) => p.name === 'iPhone').tile.click(); document.querySelector('[data-role=deck]').click(); 0");
  check('PC: iPhone anklicken und „Stream Deck“ wählen', await until(async () => await roles() === 'iPad:mirror iPhone:deck' && await phone.js("document.querySelectorAll('#grid button').length > 12")), await host("$('who').textContent"));
  check('  iPhone bekommt kein Bild mehr, iPad schon', await until(async () => await phone.fps() === 0, 6000) && await pad.fps() > 10);
  check('  iPhone zeigt Tasten statt Bild', await phone.js("getComputedStyle($('screen')).visibility === 'hidden' && getComputedStyle($('pads')).display === 'flex'"));
  await sleep(1200); await phone.shot('iphone-deck'); await shotHost('pc-deck-rolle');

  await host("window.gedrueckt = []; window.pressAlt = press; press = async (p, id) => { const b = deck.find((x) => x.id === id); if (['mic', 'hush'].includes(b?.what)) return pressAlt(p, id); gedrueckt.push(id); }; 0");
  await phone.js("document.querySelector('[data-id=play]').click()");
  check('Taste antippen kommt am PC an', await until(() => host("gedrueckt.join() === 'play'")));
  await phone.js("document.querySelector('[data-id=mic]').click()");
  check('„Mikro stumm“ schaltet stumm und leuchtet', await until(() => phone.js("document.querySelector('[data-id=mic]').classList.contains('on')")) && await host('board.state.muted'));
  await phone.js("document.querySelector('[data-id=mic]').click()");
  check('  und wieder an', await until(async () => !await host('board.state.muted') && await phone.js("!document.querySelector('[data-id=mic]').classList.contains('on')")));
  await phone.js("say({ t: 'press', id: 'gibtsnicht' }); say({ t: 'press', id: 5 }); say({ t: 'sound', id: '..\\\\schluessel.txt' }); say({ t: 'mode', mode: 'constructor' }); 0");
  await sleep(400);
  check('Unbekanntes vom Gerät bewirkt nichts', await host("board.state.playing.length === 0") && await roles() === 'iPad:mirror iPhone:deck');

  // Soundboard, am PC-Lautsprecher stumm gestellt
  await host("window.lautVorher = board.state.ears; board.volume('ears', 0); 0");
  await pad.js("document.querySelector('[data-mode=sound]').click()");
  const count = await host('sounds.length');
  check('Am iPad selbst „Soundboard“ gewählt, Sounds sind da', count >= 2 && await until(async () => await pad.js("document.querySelectorAll('#grid button').length") === count), count);
  check('  beide Aufnahmen sind aus', await until(() => host("!streams.mirror && !streams.extend")));
  await pad.js("document.querySelectorAll('#grid button')[0].click(); document.querySelectorAll('#grid button')[1].click(); 0");
  check('Zwei Sounds laufen gleichzeitig und leuchten', await until(() => pad.js("document.querySelectorAll('#grid .on').length === 2")), await host('JSON.stringify(board.state)'));
  await pad.shot('ipad-sound');
  await pad.js("document.querySelectorAll('#grid button')[0].click()");
  check('  nochmal antippen stoppt genau diesen', await until(() => pad.js("document.querySelectorAll('#grid .on').length === 1 && document.querySelectorAll('#grid button')[1].classList.contains('on')")));
  await pad.js("$('hush').click()");
  check('„Alle stoppen“', await until(() => host('board.state.playing.length === 0')));
  await host("board.volume('ears', lautVorher); press = pressAlt; 0");
  for (const v of ['sound', 'deck']) { await host(`show('${v}')`); await sleep(400); await shotHost('pc-' + v); }
  check('Ansichten am PC laufen nicht über', await host("document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth"));
  await host("show('')");
  check('PC merkt sich die Aufgabe je Gerät', await phone.open() && await until(async () => await roles() === 'iPad:sound iPhone:deck'), await roles());

  if (extend) {
    await host("localStorage.setItem('quality', quality = 'sharp'); 0");
    await pad.js("document.querySelector('[data-mode=extend]').click()");
    check('iPad erweitert, iPhone bleibt Stream Deck', await until(async () => await pad.js('video.videoWidth') === 1184 && await roles() === 'iPad:extend iPhone:deck' && !await host('busy'), 30000), await pad.js("video.videoWidth + ' × ' + video.videoHeight"));
    if (process.argv[4]) { console.log('       warte auf anderen Test'); await sleep(Number(process.argv[4])); }
    await phone.js("document.querySelector('[data-mode=mirror]').click()");
    check('iPad erweitert und iPhone spiegelt zur selben Zeit', await until(async () => await phone.js('video.videoWidth') === 1920 && await phone.fps() > 5, 10000) && await host('extended && !!streams.mirror && !!streams.extend'), await phone.js("video.videoWidth + ' × ' + video.videoHeight"));
    await sleep(500); await shotHost('pc-gemischt');
    await pad.js("document.querySelector('[data-mode=deck]').click()");
    check('iPad wird Stream Deck: zweiter Bildschirm geht aus, iPhone spiegelt weiter', await until(() => host("!extended && !busy && !room.virtual"), 20000) && await until(async () => await phone.fps() > 5, 8000));
  }
  await host("live().forEach((p) => setRole(p, 'mirror')); 0");
  await sleep(300);
  console.log(bad ? `${bad} FEHLER` : 'ALLES OK');
  app.exit(bad ? 1 : 0);
}).catch((e) => { console.log('FEHLER', e.stack); app.exit(1); });
