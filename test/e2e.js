// Durchlauf mit dem echten Programm: Zweitbild muss laufen. Start: electron\electron.exe test\e2e.js [Adresse der Seite]
// Die Zwischenablage der Testseite ist nachgebaut, weil sie sonst dieselbe wie die des PCs wäre.
const { app, BrowserWindow, clipboard, screen } = require('electron');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
app.setPath('userData', path.join(__dirname, '..', 'data', 'test'));
const root = path.join(__dirname, '..', 'docs');
let failed = 0;
const check = (name, ok, info = '') => { if (!ok) failed++; console.log(ok ? 'OK    ' : 'FEHLER', name, info); };

app.whenReady().then(async () => {
  const saved = clipboard.availableFormats().some((f) => f.startsWith('image/')) ? { image: clipboard.readImage() } : { text: clipboard.readText() };
  const srv = http.createServer((q, r) => {
    const f = path.join(root, path.basename(q.url.split('?')[0]) || 'index.html');
    r.setHeader('content-type', { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' }[path.extname(f)] || 'text/plain');
    r.end(fs.existsSync(f) ? fs.readFileSync(f) : '');
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const page = process.argv[2]?.startsWith('http') ? process.argv[2] : `http://127.0.0.1:${srv.address().port}/`;
  const key = process.env.ZB_KEY || fs.readFileSync(path.join(__dirname, '..', 'data', 'schluessel.txt'), 'utf8');
  const win = new BrowserWindow({ width: 1180, height: 820, show: true, useContentSize: true, webPreferences: { backgroundThrottling: false } });
  const js = (code) => win.webContents.executeJavaScript(code, true);
  const until = async (code, ms) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) if (await js(code).catch(() => false)) return true; return false; };
  const shot = async (name) => { try { fs.writeFileSync(path.join(__dirname, '..', 'data', name + '.png'), (await win.webContents.capturePage()).toPNG()); } catch (e) { console.log('Screenshot', name, 'nicht möglich:', e.message); } };
  const frames = async () => js(`(async()=>{const s=async()=>[...(await pc.getStats()).values()].find(r=>r.type==='inbound-rtp');const a=await s();await new Promise(r=>setTimeout(r,3000));const b=await s();const st=await pc.getStats();const c=[...st.values()].find(r=>r.type==='candidate-pair'&&r.nominated);
    return {w:video.videoWidth,h:video.videoHeight,fps:(b.framesDecoded-a.framesDecoded)/3,kbit:Math.round((b.bytesReceived-a.bytesReceived)*8/3000),codec:st.get(b.codecId)?.mimeType,weg:st.get(c?.localCandidateId)?.candidateType+'/'+st.get(c?.remoteCandidateId)?.candidateType}})()`);
  // Mittlere Helligkeit und Streuung: ein schwarzes Bild fällt auf
  const picture = () => js(`(()=>{const c=document.createElement('canvas');c.width=64;c.height=36;const g=c.getContext('2d');g.drawImage(video,0,0,64,36);const d=g.getImageData(0,0,64,36).data;let s=0,q=0,n=0;for(let i=0;i<d.length;i+=4){const v=(d[i]+d[i+1]+d[i+2])/3;s+=v;q+=v*v;n++}return {mittel:Math.round(s/n),streuung:Math.round(Math.sqrt(q/n-(s/n)**2))}})()`);

  try {
    const wrong = key.slice(0, -2) + (key.endsWith('AA') ? 'BB' : 'AA');
    await win.loadURL(page + '#' + wrong);
    await js('attempt(run).then(()=>"verbunden",e=>e.message)').then((r) => check('falscher Schlüssel wird ignoriert', r === 'silent', r));
    await js('localStorage.clear()');

    await win.loadURL('about:blank');
    await win.loadURL(page + '#' + key);
    await js(`window.fake='';Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>{window.fake=t},readText:async()=>window.fake}})`);
    const t0 = Date.now();
    check('verbindet sich über die Vermittlung', await until(`document.documentElement.classList.contains('live')`, 30000), `${Date.now() - t0} ms`);
    await sleep(3000);
    let f = await frames(), p = await picture();
    const d = screen.getPrimaryDisplay(), s = d.scaleFactor;
    check('Spiegeln: Bild in voller Auflösung', f.w === d.size.width * s && f.fps > 0 && p.streuung > 5, JSON.stringify({ ...f, ...p }));
    await shot('spiegeln');

    const wasLive = await js('instant');
    await js(`say({t:'live',on:true})`); // sonst geht Kopiertes erst mit „Senden“ los
    await until('instant', 2000);
    clipboard.writeText('Vom PC äöü 1');
    check('Zwischenablage PC → Browser', await until(`window.fake==='Vom PC äöü 1'`, 4000));
    await js(`window.fake='Vom iPad ß 2';document.getElementById('paste').click()`);
    await sleep(1500);
    await js(`say({t:'live',on:${wasLive}})`);
    check('Zwischenablage Browser → PC', clipboard.readText() === 'Vom iPad ß 2', clipboard.readText());

    await js(`say({t:'hello',name:'iPad',w:820,h:1180,d:2})`); // Maße eines iPads mit 11 Zoll
    const before = screen.getAllDisplays().length;
    let t1 = Date.now();
    await js(`document.querySelector('[data-mode=extend]').click()`);
    const on = await until(`document.querySelector('[data-mode=extend]').getAttribute('aria-pressed')==='true'&&!document.querySelector('[data-mode=extend]').disabled`, 45000);
    const v = screen.getAllDisplays().find((x) => /VDD/i.test(x.label));
    check('Erweitern: Windows hat einen Bildschirm mehr', on && screen.getAllDisplays().length === before + 1 && !!v, `${Date.now() - t1} ms ` + JSON.stringify(v && { ...v.bounds, scale: v.scaleFactor }));
    if (v) {
      const probe = new BrowserWindow({ x: v.bounds.x + 60, y: v.bounds.y + 60, width: 500, height: 300, frame: false, backgroundColor: '#ff0000' });
      await probe.loadURL('data:text/html,<body style="background:red"><style>@keyframes a{to{transform:translateX(300px)}}div{width:80px;height:80px;background:%23fff;animation:a 1s infinite alternate linear}</style><div></div>');
      await sleep(4000);
      f = await frames(); p = await picture();
      const red = await js(`(()=>{const c=document.createElement('canvas');c.width=video.videoWidth;c.height=video.videoHeight;const g=c.getContext('2d');g.drawImage(video,0,0);return [...g.getImageData(${Math.round(300 * v.scaleFactor)},${Math.round(300 * v.scaleFactor)},1,1).data]})()`);
      check('Erweitern: Bild kommt vom zweiten Bildschirm', red[0] > 200 && red[1] < 60 && f.w === 2360 && f.h === 1640 && v.scaleFactor === 1.5 && f.fps > 15, JSON.stringify({ ...f, red }));
      await shot('erweitern');
      probe.destroy();
    }
    t1 = Date.now();
    await js(`document.querySelector('[data-mode=mirror]').click()`);
    await until(`document.querySelector('[data-mode=mirror]').getAttribute('aria-pressed')==='true'&&!document.querySelector('[data-mode=mirror]').disabled`, 45000);
    await sleep(2500);
    f = await frames();
    check('Zurück zu Spiegeln, zweiter Bildschirm weg', screen.getAllDisplays().length === before && f.fps > 0 && f.w === d.size.width * s, JSON.stringify(f));
  } catch (e) { check('Durchlauf', false, e.stack); }
  saved.image ? clipboard.writeImage(saved.image) : clipboard.writeText(saved.text);
  console.log(failed ? `${failed} Fehler` : 'ALLES OK');
  app.exit(failed ? 1 : 0);
});
