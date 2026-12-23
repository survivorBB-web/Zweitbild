const { app, BrowserWindow, clipboard, desktopCapturer, dialog, ipcMain, net, powerSaveBlocker, safeStorage, screen, session, shell } = require('electron');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const fs = require('node:fs');
const path = require('node:path');
const relay = require('./relay.js');
const usage = require('./usage.js');
const { place } = require('./arrange.js');

const run = promisify(execFile);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DATA = app.isPackaged ? app.getPath('userData') : path.join(__dirname, 'data'); // bleibt beim Update erhalten
const KEY = path.join(DATA, 'schluessel.txt');
const RELAY = path.join(DATA, 'umleitung'); // von Windows für dieses Benutzerkonto verschlüsselt
const PLACE = path.join(DATA, 'anordnung.json'); // Mittelpunkt des zweiten Bildschirms, von Hand geschoben
const ON_FLAG = path.join(DATA, 'erweitern-an');
const VDD_XML = 'C:\\VirtualDisplayDriver\\vdd_settings.xml';
const SYS = path.join(process.env.SystemRoot, 'System32');

fs.mkdirSync(DATA, { recursive: true });
if (!app.isPackaged) app.setPath('userData', path.join(DATA, 'electron'));
// WebRtcHide…: sonst findet Safari den PC im eigenen WLAN schlechter.
// …Wgc…: Die ältere Aufnahme von Windows ist schneller. Je drei Läufe, zusammen mit der gelösten Bremse: Scrollen 143 auf 105 ms, 38 auf 57 Bilder/s.
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns,AllowWgcScreenCapturer,WebRtcAllowWgcScreenCapturer');
app.commandLine.appendSwitch('webrtc-max-cpu-consumption-percentage', '100'); // Aufnahme nicht auf halbe Zeit bremsen
// Ohne diese Vorgabe puffert der Browser gemessen bis zu 0,7 s, die Maus schwimmt dann.
app.commandLine.appendSwitch('force-fieldtrials', 'WebRTC-ForceSendPlayoutDelay/min_ms:0,max_ms:0/');

let win, mode = 'mirror';

// ---- Zweiter Bildschirm ----
// Nutzt den Virtual Display Driver und die zwei Windows-Aufgaben, die TwinDesk beim Einrichten angelegt hat.
const virtual = () => screen.getAllDisplays().find((d) => /VDD/i.test(d.label));
const task = (name) => run(path.join(SYS, 'schtasks.exe'), ['/run', '/tn', `\\MacShare\\${name}`]);
async function until(test, ms) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(250)) if (test()) return true;
  return false;
}

// Trägt die Größe in die Treibereinstellungen ein, falls sie dort fehlt. true = Treiber muss neu starten.
function addMode(w, h) {
  const xml = fs.readFileSync(VDD_XML, 'utf8');
  if (new RegExp(`<width>\\s*${w}\\s*</width>\\s*<height>\\s*${h}\\s*</height>`).test(xml)) return false;
  const backup = path.join(DATA, 'vdd_settings.original.xml');
  if (!fs.existsSync(backup)) fs.writeFileSync(backup, xml);
  fs.writeFileSync(VDD_XML, xml.replace('</resolutions>', `<resolution><width>${w}</width><height>${h}</height><refresh_rate>60</refresh_rate></resolution></resolutions>`));
  return true;
}

// ---- Anordnung ----
const saved = () => { try { return JSON.parse(fs.readFileSync(PLACE, 'utf8')); } catch { return null; } };
function screens() {
  const all = screen.getAllDisplays().map((d) => {
    const r = screen.dipToScreenRect(null, d.bounds), virtual = /VDD/i.test(d.label);
    const size = (n) => (virtual ? Math.round(n / 8) * 8 : n); // Electron rundet bei 150 % auf 2361 statt 2360
    return { x: r.x, y: r.y, w: size(r.width), h: size(r.height), primary: d.id === screen.getPrimaryDisplay().id, virtual };
  });
  return { monitors: all.filter((d) => !d.virtual), virtual: all.find((d) => d.virtual) || null, place: saved() };
}
const display = (...args) => run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'display.ps1'), ...args], { windowsHide: true });
function where(size) { // ohne eigene Wahl entscheidet Windows
  if (!saved()) return [];
  const { x, y } = place(size, saved(), screens().monitors);
  return ['-At', `${x},${y}`];
}

async function extendOff() {
  if (virtual() || fs.existsSync(ON_FLAG)) await task('Extend off');
  const gone = await until(() => !virtual(), 10000);
  if (gone) fs.rmSync(ON_FLAG, { force: true });
  return gone;
}

async function extendOn({ w, h, scale }) {
  try {
    if (addMode(w, h) && virtual()) await extendOff();
    fs.writeFileSync(ON_FLAG, '');
    if (!virtual()) await task('Extend on');
  } catch {
    throw new Error('Erweitern braucht den Bildschirmtreiber, den TwinDesk eingerichtet hat. Er wurde nicht gefunden.');
  }
  if (!await until(virtual, 5000)) {
    await run(path.join(SYS, 'DisplaySwitch.exe'), ['/extend']).catch(() => {});
    if (!await until(virtual, 10000)) { await extendOff(); throw new Error('Windows hat den zweiten Bildschirm nicht eingeschaltet.'); }
  }
  // Klappt die Wunschgröße nicht, bleibt die Größe von Windows; das Bild hat dann nur Ränder.
  await display('-W', w, '-H', h, '-Scale', scale, ...where({ w, h }))
    .catch((e) => console.error('Auflösung nicht gesetzt, Code', e.code));
  await sleep(500);
}

// Umschalten läuft immer nacheinander, auch wenn zwei Geräte gleichzeitig tippen.
let queue = Promise.resolve();
function setMode(next, size) {
  return (queue = queue.catch(() => {}).then(async () => {
    if (next === 'extend') await extendOn(size);
    else await extendOff();
    mode = next;
  }));
}

ipcMain.handle('mode', async (_e, next, size) => {
  try { await setMode(next, size); return { mode }; } catch (e) { return { mode, error: e.message }; }
});

ipcMain.handle('screens', () => screens());
ipcMain.handle('arrange', (_e, { cx, cy }) => {
  if (![cx, cy].every(Number.isFinite)) return;
  fs.writeFileSync(PLACE, JSON.stringify({ cx, cy }));
  return (queue = queue.catch(() => {}).then(async () => {
    const { virtual: v } = screens();
    if (v) await display(...where(v));
  })).then(() => '', () => 'Windows hat die Anordnung nicht übernommen.');
});

// Die Aufnahme liefert nur Bilder, wenn sich etwas ändert. Auf einem ruhigen Bildschirm hilft ein kurz blinkender Punkt in der Ecke.
ipcMain.on('nudge', async () => {
  const { x, y } = ((mode === 'extend' && virtual()) || screen.getPrimaryDisplay()).bounds;
  const dot = new BrowserWindow({ x, y, width: 2, height: 2, frame: false, focusable: false, skipTaskbar: true, alwaysOnTop: true, resizable: false, show: false });
  dot.showInactive();
  for (const color of ['#000000', '#808080', '#000000', '#808080']) { dot.setBackgroundColor(color); await sleep(100); }
  dot.destroy();
});

// ---- Schlüssel ----
ipcMain.handle('key', (_e, fresh) => {
  if (fresh) {
    if (app.isPackaged && !fs.existsSync(KEY)) { // erster Start: Symbol auf den Desktop
      shell.writeShortcutLink(path.join(app.getPath('desktop'), 'Zweitbild.lnk'), { target: process.execPath, description: 'iPhone oder iPad als Bildschirm', icon: path.join(__dirname, 'docs', 'icon.ico'), iconIndex: 0 });
    }
    fs.writeFileSync(KEY, fresh);
  }
  return fs.existsSync(KEY) ? fs.readFileSync(KEY, 'utf8') : '';
});

// ---- Neues Gerät ----
ipcMain.handle('allow', async () => {
  if (win.isMinimized()) win.restore();
  win.flashFrame(true);
  const { response } = await dialog.showMessageBox(win, { type: 'question', title: 'Zweitbild', message: 'Neues Gerät verbinden?',
    detail: 'Jemand hat den richtigen Code eingegeben. Klick nur auf „Verbinden“, wenn du das gerade selbst warst.\n\nDas Gerät sieht danach deinen Bildschirm und die geteilte Zwischenablage, bis du „Alle Geräte abmelden“ wählst.',
    buttons: ['Verbinden', 'Ablehnen'], defaultId: 1, cancelId: 1, noLink: true, signal: AbortSignal.timeout(60000) });
  return response === 0;
});

// ---- Umleitungsserver ----
let servers = [], serversUntil = 0, warned = false;
const addUsage = usage.open(path.join(DATA, 'verbrauch.json'));
async function relayServers() {
  if (addUsage().paused) return [];
  if (Date.now() < serversUntil || !fs.existsSync(RELAY)) return servers;
  try {
    servers = await relay.fetchServers(net.fetch, JSON.parse(safeStorage.decryptString(fs.readFileSync(RELAY))));
    serversUntil = Date.now() + relay.TTL * 500; // nach der halben Laufzeit neue holen
  } catch (e) { console.error('Umleitung:', e.message); servers = []; } // dann eben nur der direkte Weg
  return servers;
}
ipcMain.handle('relay', () => relayServers());
ipcMain.handle('relay-on', () => fs.existsSync(RELAY));
ipcMain.handle('relay-set', async (_e, values) => {
  if (!values) { fs.rmSync(RELAY, { force: true }); servers = []; serversUntil = 0; return ''; }
  const wrong = relay.check(values);
  if (wrong) return wrong;
  try {
    const fresh = await relay.fetchServers(net.fetch, values);
    fs.writeFileSync(RELAY, safeStorage.encryptString(JSON.stringify({ id: values.id, secret: values.secret })));
    servers = fresh; serversUntil = Date.now() + relay.TTL * 500;
    return '';
  } catch (e) { return e.message; }
});
ipcMain.handle('usage', (_e, bytes) => {
  const now = addUsage(bytes);
  if (now.paused && !warned) {
    warned = true;
    if (win.isMinimized()) win.restore();
    dialog.showMessageBox(win, { type: 'warning', title: 'Zweitbild', message: '999 GB über Cloudflare verbraucht',
      detail: 'Die Umleitung ist jetzt pausiert, damit dir keine Kosten entstehen. Ab 1.000 GB im Monat verlangt Cloudflare Geld.\n\nIm gleichen WLAN funktioniert Zweitbild weiter. Die Umleitung geht von selbst wieder an, sobald die letzten 31 Tage unter 999 GB liegen.' });
  }
  return now;
});
ipcMain.on('relay-open', () => shell.openExternal('https://dash.cloudflare.com/?to=/:account/realtime/turn'));

// ---- Zwischenablage ----
// Lesen und Schreiben laufen nacheinander, sonst käme gerade Empfangenes als neu Kopiertes zurück.
let lastClip = '', clipQueue = Promise.resolve();
const clip = (job) => (clipQueue = clipQueue.then(job).catch(() => {}));
ipcMain.on('clip', (_e, text) => clip(async () => { await clipboard.writeText(text); lastClip = text; lastClip = await clipboard.readText(); }));
function watchClipboard() {
  // ponytail: Abfrage alle 500 ms, nur Text. Bilder erst, wenn sie gebraucht werden.
  const look = () => clip(async () => {
    const text = await clipboard.readText();
    if (text && text !== lastClip) { lastClip = text; win?.webContents.send('clip', text); }
  }).then(() => setTimeout(look, 500));
  clip(async () => { lastClip = await clipboard.readText(); }).then(look);
}

let awake = null;
ipcMain.on('viewers', (_e, n) => {
  if (n && awake === null) awake = powerSaveBlocker.start('prevent-display-sleep');
  if (!n && awake !== null) { powerSaveBlocker.stop(awake); awake = null; }
});

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { win.restore(); win.focus(); });
  app.whenReady().then(async () => {
    if (fs.existsSync(ON_FLAG)) await extendOff().catch(() => {}); // Rest nach einem Absturz
    session.defaultSession.setDisplayMediaRequestHandler(async (_req, done) => {
      let video;
      for (const end = Date.now() + 5000; !video && Date.now() < end; video || await sleep(200)) { // kurz nach dem Umschalten fehlt der Bildschirm manchmal noch in der Liste
        const want = String(((mode === 'extend' && virtual()) || screen.getPrimaryDisplay()).id);
        const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } }).catch(() => []);
        video = sources.find((s) => s.display_id === want);
      }
      done(video ? { video } : {});
    });
    win = new BrowserWindow({
      width: 420, height: 720, useContentSize: true, resizable: false, maximizable: false, autoHideMenuBar: true,
      backgroundColor: '#F3F5FA', title: 'Zweitbild', icon: path.join(__dirname, 'docs', 'icon.ico'),
      webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false },
    });
    win.setMenu(null);
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.on('closed', () => { win = null; });
    await win.loadFile('host.html');
    watchClipboard();
    let soon;
    for (const e of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(e, () => { clearTimeout(soon); soon = setTimeout(() => win?.webContents.send('screens', screens()), 150); });
  });
  let done = false;
  app.on('before-quit', (e) => {
    if (done || !(virtual() && fs.existsSync(ON_FLAG))) return;
    e.preventDefault();
    extendOff().catch(() => {}).finally(() => { done = true; app.quit(); });
  });
  app.on('window-all-closed', () => app.quit());
}
