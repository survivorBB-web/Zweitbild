// Drücken, Öffnen, Screenshot: prüft das Hilfsprogramm am echten Windows. Zweitbild vorher mit --remote-debugging-port=9333 starten, dann: electron\electron.exe test\tasten.js
// Mit „fenster <Datei>“ ist dieses Skript selbst das Programm, das geöffnet wird: Es stellt sich auf den zweiten Bildschirm und meldet, wo es landet.
require('./still.js');
const { app, BrowserWindow, globalShortcut, screen, shell } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zb-tast-'));
app.setPath('userData', dir);
if (process.argv[2] === 'fenster') app.whenReady().then(async () => {
  const far = screen.getAllDisplays().find((d) => /VDD/i.test(d.label)) || screen.getPrimaryDisplay();
  const win = new BrowserWindow({ title: 'TEST', x: far.bounds.x + 80, y: far.bounds.y + 80, width: 500, height: 300 });
  await sleep(2500);
  fs.writeFileSync(process.argv[3], JSON.stringify({ start: far.label, main: screen.getDisplayMatching(win.getBounds()).id === screen.getPrimaryDisplay().id, front: win.isFocused() }));
  app.exit();
});
else app.on('window-all-closed', () => {}), app.whenReady().then(async () => {
  let bad = 0;
  const check = (name, ok, info = '') => { if (!ok) bad++; console.log(ok ? 'OK    ' : 'FEHLER', name, info); };
  const target = (await (await fetch('http://127.0.0.1:9333/json')).json()).find((t) => t.type === 'page'), ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  const host = (expression) => new Promise((r) => { ws.onmessage = (e) => r(JSON.parse(e.data).result.result.value); ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })); });
  const restore = await require('./clip.js').save();
  const link = path.join(dir, 'Testfenster.lnk'), out = path.join(dir, 'wo.json');
  shell.writeShortcutLink(link, { target: process.execPath, args: `"${__filename}" fenster "${out}"` });
  const before = await host('pc.deck()');
  const extra = [{ id: 't-keys', name: 'T', type: 'keys', what: [17, 16, 134] }, { id: 't-open', name: 'T', type: 'open', what: link }, { id: 't-weg', name: 'Weg', type: 'open', what: 'C:\\gibtsnicht.exe' }];
  await host(`pc.deck(${JSON.stringify([...before, ...extra])})`);
  try {
    let hits = 0;
    globalShortcut.register('Control+Shift+F23', () => hits++);
    let t = Date.now();
    await host("pc.press('t-keys')"); t = Date.now() - t; await sleep(200);
    const again = Date.now();
    await host("pc.press('t-keys')");
    check('Tastenkürzel kommt an', hits > 0, `${t} ms, zweites Mal ${Date.now() - again} ms`);
    // Der Test fängt die Musiktasten ab, damit keine Musik losgeht.
    const caught = [], media = { play: 'MediaPlayPause', next: 'MediaNextTrack', prev: 'MediaPreviousTrack', up: 'VolumeUp', down: 'VolumeDown', silent: 'VolumeMute' };
    const free = Object.entries(media).filter(([id, key]) => globalShortcut.register(key, () => caught.push(id)));
    for (const [id] of free) { await host(`pc.press('${id}')`); await sleep(150); }
    globalShortcut.unregisterAll();
    check('Musik und Lautstärke', free.length > 0 && free.every(([id]) => caught.includes(id)), `${caught.join()} von ${free.map(([id]) => id).join()}`);
    const extended = screen.getAllDisplays().some((d) => /VDD/i.test(d.label));
    await host("pc.press('t-open')");
    for (let i = 0; i < 40 && !fs.existsSync(out); i++) await sleep(200);
    const where = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out)) : {};
    check(extended ? 'Programm startet auf dem zweiten Bildschirm und wird auf den Hauptbildschirm geholt' : 'Programm startet auf dem Hauptbildschirm', where.main, JSON.stringify(where));
    check('  und liegt vorn', where.front);
    check('Fehlendes Programm meldet sich', /nicht gefunden/.test(await host("pc.press('t-weg')")));
    const shots = path.join(app.getPath('pictures'), 'Screenshots'), list = () => (fs.existsSync(shots) ? fs.readdirSync(shots) : []), old = list();
    await host("pc.press('shot')");
    const fresh = list().filter((f) => !old.includes(f));
    check('Screenshot gespeichert', fresh.length === 1 && fs.statSync(path.join(shots, fresh[0])).size > 20000, fresh.join());
    for (const f of fresh) fs.rmSync(path.join(shots, f)); // nur der eben erzeugte
    const icons = await host("(async () => { const l = (await pc.deck()).filter((b) => b.type === 'open' && !b.id.startsWith('t-')); const r = []; for (const b of l) r.push(b.name + ' ' + (await pc.icon(b.id)).length); return r.join(', '); })()");
    check('Programme haben ein Symbol', !/ 0(,|$)/.test(icons), icons);
  } finally { await host(`pc.deck(${JSON.stringify(before)})`); await restore(); }
  console.log(bad ? `${bad} FEHLER` : 'ALLES OK');
  app.exit(bad ? 1 : 0);
}).catch((e) => { console.log('FEHLER', e.stack); app.exit(1); });
