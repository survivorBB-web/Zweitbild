// Geteilte Zwischenablage: Senden, Verlauf, Live. Zweitbild vorher mit --remote-debugging-port=9333 starten, dann: electron\electron.exe test\ablage.js <Datenordner>
require('./still.js');
const { app, BrowserWindow, clipboard } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'zb-clip-')));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0, n = 0;
const check = (name, ok, info = '') => { if (!ok) bad++; console.log(ok ? 'OK    ' : 'FEHLER', name, info); };

app.whenReady().then(async () => {
  const restore = await require('./clip.js').save();
  const target = (await (await fetch('http://127.0.0.1:9333/json')).json()).find((t) => t.type === 'page');
  const ws = new WebSocket(target.webSocketDebuggerUrl), waiting = new Map();
  await new Promise((r) => { ws.onopen = r; });
  ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m.result); };
  const cdp = (method, params) => new Promise((r) => { waiting.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  const host = async (expression) => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
  const win = new BrowserWindow({ width: 1180, height: 796, useContentSize: true, webPreferences: { backgroundThrottling: false } });
  const js = (c) => win.webContents.executeJavaScript(c, true);
  const until = async (test, ms = 3000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await test().catch(() => false)) return true; return false; };
  const live = () => js("document.documentElement.classList.contains('live')");
  const fake = `window.fake = ''; Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.fake = t; }, readText: async () => window.fake } })`;
  const key = fs.readFileSync(path.join(process.argv[2], 'schluessel.txt'), 'utf8');
  const type = (t) => `$('shared').value = '${t}'; $('shared').dispatchEvent(new Event('input'))`;
  const list = "[...document.querySelectorAll('#items li')].map((e) => e.querySelector('span').textContent + '|' + e.querySelector('small').textContent.split(',')[0]).join(' / ')";

  await win.loadFile(path.join(__dirname, '..', 'docs', 'index.html'));
  await js(fake + `; location.hash = '${key}'`);
  check('Verbunden', await until(live, 30000));
  const was = await host('instant');
  await host("clearClips(); setLive(false); $('clips').click()");
  await js("$('knob').click(); $('clips').click()");
  await until(() => js('!instant'));

  await clipboard.writeText('Kopiert am PC');
  check('Live aus: am PC Kopiertes liegt im Feld bereit', await until(() => host("$('shared').value === 'Kopiert am PC'")));
  await host(type('Getippt am PC ä'));
  await sleep(900);
  check('  und kommt ohne „Senden“ nicht an', await js(`${list} === '' && $('shared').value === '' && window.fake === ''`));
  await host("$('send').click()");
  check('PC „Senden“: steht im Verlauf des Geräts', await until(() => js(`${list} === 'Getippt am PC ä|PC'`)), await js(list));
  check('  und in dem des PCs, Feld ist leer', await host(`${list} === 'Getippt am PC ä|PC' && $('shared').value === ''`));
  await js("document.querySelector('#items button').click()");
  check('  Antippen kopiert auf dem Gerät', await until(() => js("window.fake === 'Getippt am PC ä'")));

  await js("window.fake = 'Vom iPad ß'; $('paste').click()");
  await sleep(700);
  check('Gerät „Einfügen“: nur im Feld, noch nicht gesendet', await js("$('shared').value === 'Vom iPad ß'") && await clipboard.readText() === 'Kopiert am PC');
  await js("$('send').click()");
  check('Gerät „Senden“: liegt am PC in der Zwischenablage', await until(async () => await clipboard.readText() === 'Vom iPad ß'));
  check('  Verlauf am PC, neueste zuerst', await host(list) === 'Vom iPad ß|Browser / Getippt am PC ä|PC', await host(list));
  check('  Verlauf am Gerät', await until(() => js(`${list} === 'Vom iPad ß|Dieses Gerät / Getippt am PC ä|PC'`)), await js(list));
  await host("document.querySelectorAll('#items button')[1].click()");
  check('  Anklicken am PC kopiert', await until(async () => await clipboard.readText() === 'Getippt am PC ä'));
  await sleep(800);
  check('  und schickt nichts von selbst', await js('items.length') === 2);

  await js("$('live').click()");
  check('Live am Gerät eingeschaltet, gilt auf beiden Seiten', await until(async () => await js("$('live').getAttribute('aria-checked') === 'true'") && await host('instant')));
  await host(type('tippe'));
  check('  Gerät schreibt beim Tippen mit', await until(() => js("$('shared').value === 'tippe'")));
  await js(type('tippe weiter'));
  check('  und umgekehrt, ohne Eintrag im Verlauf', await until(() => host("$('shared').value === 'tippe weiter'")) && await host('items.length') === 2);
  await clipboard.writeText('Sofort <b>da</b>');
  check('  am PC Kopiertes kommt sofort an', await until(() => js("items[0].text === 'Sofort <b>da</b>' && !document.querySelector('#items b')")));
  const shots = async () => { fs.writeFileSync(path.join(os.tmpdir(), 'zb-ablage-pc.png'), Buffer.from((await cdp('Page.captureScreenshot', {})).data, 'base64')); fs.writeFileSync(path.join(os.tmpdir(), 'zb-ablage-ipad.png'), (await win.webContents.capturePage()).toPNG()); };
  await sleep(2500); await shots().catch((e) => console.log('Bildschirmfoto nicht möglich:', e.message));
  await js("$('live').click()");
  check('Live wieder aus', await until(async () => !await host('instant')));

  await win.loadURL('about:blank'); await win.loadFile(path.join(__dirname, '..', 'docs', 'index.html')); await js(fake);
  check('Neu geöffnet: Verlauf ist wieder da', await until(live, 30000) && await until(() => js('items.length === 3')), await js(list));
  check('  ohne die Zwischenablage anzufassen', await js("window.fake === '' && clipFromPc === null"));
  await js("window.fake = 'Zeile 1\\nZeile 2'; $('paste').click()");
  await sleep(300);
  await js("$('send').click()");
  await sleep(1800);
  check('Mehrzeiliges vom Gerät kommt an und nicht als neu kopiert zurück', (await clipboard.readText()).replace(/\r/g, '') === 'Zeile 1\nZeile 2' && await js('items.length') === 4 && !(await host("$('shared').value")).includes('Zeile'));
  await js("$('clear').click()");
  check('Verlauf leeren wirkt auf beiden Seiten', await until(async () => await js('items.length') === 0 && await host('items.length') === 0));
  await host(`setLive(${was}); $('back').click()`);
  await restore();
  console.log(bad ? `${bad} FEHLER` : 'ALLES OK');
  app.exit(bad ? 1 : 0);
}).catch((e) => { console.log('FEHLER', e.stack); app.exit(1); });
