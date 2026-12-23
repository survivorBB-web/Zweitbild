const { app, BrowserWindow, clipboard, desktopCapturer, ipcMain, net, powerSaveBlocker, safeStorage, screen, session, shell } = require('electron');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const fs = require('node:fs');
const path = require('node:path');
const relay = require('./relay.js');

const run = promisify(execFile);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DATA = app.isPackaged ? app.getPath('userData') : path.join(__dirname, 'data'); // bleibt beim Update erhalten
const KEY = path.join(DATA, 'schluessel.txt');
const RELAY = path.join(DATA, 'umleitung'); // von Windows für dieses Benutzerkonto verschlüsselt
const ON_FLAG = path.join(DATA, 'erweitern-an');
const VDD_XML = 'C:\\VirtualDisplayDriver\\vdd_settings.xml';
const SYS = path.join(process.env.SystemRoot, 'System32');

fs.mkdirSync(DATA, { recursive: true });
if (!app.isPackaged) app.setPath('userData', path.join(DATA, 'electron'));
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns'); // sonst findet Safari den PC im eigenen WLAN schlechter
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

async function extendOff() {
  if (virtual() || fs.existsSync(ON_FLAG)) await task('Extend off');
  const gone = await until(() => !virtual(), 10000);
  if (gone) fs.rmSync(ON_FLAG, { force: true });
  return gone;
}

async function extendOn({ w, h }) {
  try {
    if (addMode(w, h) && virtual()) await extendOff();
    fs.writeFileSync(ON_FLAG, '');
    await task('Extend on');
  } catch {
    throw new Error('Erweitern braucht den Bildschirmtreiber, den TwinDesk eingerichtet hat. Er wurde nicht gefunden.');
  }
  if (!await until(virtual, 5000)) {
    await run(path.join(SYS, 'DisplaySwitch.exe'), ['/extend']).catch(() => {});
    if (!await until(virtual, 10000)) { await extendOff(); throw new Error('Windows hat den zweiten Bildschirm nicht eingeschaltet.'); }
  }
  // Klappt die Wunschgröße nicht, bleibt die Größe von Windows; das Bild hat dann nur Ränder.
  await run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'display.ps1'), '-W', w, '-H', h], { windowsHide: true })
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

// ---- Umleitungsserver ----
let servers = [], serversUntil = 0;
async function relayServers() {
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
ipcMain.on('relay-open', () => shell.openExternal('https://dash.cloudflare.com/?to=/:account/realtime/turn'));

// ---- Zwischenablage ----
let lastClip = '';
ipcMain.on('clip', (_e, text) => { lastClip = text; clipboard.writeText(text); });
ipcMain.on('copy-link', (_e, text) => { lastClip = text; clipboard.writeText(text); }); // der Link selbst wird nicht verteilt
function watchClipboard() {
  lastClip = clipboard.readText();
  // ponytail: Abfrage alle 500 ms, nur Text. Bilder erst, wenn sie gebraucht werden.
  setInterval(() => {
    const text = clipboard.readText();
    if (text && text !== lastClip) { lastClip = text; win?.webContents.send('clip', text); }
  }, 500);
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
      const want = String(((mode === 'extend' && virtual()) || screen.getPrimaryDisplay()).id);
      const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
      const video = sources.find((s) => s.display_id === want);
      done(video ? { video } : {});
    });
    win = new BrowserWindow({
      width: 420, height: 690, useContentSize: true, resizable: false, maximizable: false, autoHideMenuBar: true,
      backgroundColor: '#F3F5FA', title: 'Zweitbild', icon: path.join(__dirname, 'docs', 'icon.ico'),
      webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false },
    });
    win.setMenu(null);
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.on('closed', () => { win = null; });
    await win.loadFile('host.html');
    watchClipboard();
  });
  let done = false;
  app.on('before-quit', (e) => {
    if (done || !(virtual() && fs.existsSync(ON_FLAG))) return;
    e.preventDefault();
    extendOff().catch(() => {}).finally(() => { done = true; app.quit(); });
  });
  app.on('window-all-closed', () => app.quit());
}
