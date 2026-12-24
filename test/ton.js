// Misst, was andere über das virtuelle Mikrofon hören. Braucht VB-CABLE. Zweitbild vorher mit --remote-debugging-port=9333 starten, dann:
// electron\electron.exe test\ton.js <Datenordner>
// Statt deiner Stimme spricht ein Prüfton (1000 Hz), der Sound ist ein zweiter (3000 Hz, voll ausgesteuert). Aus dem Lautsprecher kommt nichts.
require('./still.js');
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'zb-ton-')));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), SECONDS = Number(process.argv[3]) || 20; // länger zeigt, ob die Uhren von Mikrofon und Kabel auseinanderlaufen
let bad = 0;
const check = (name, ok, info = '') => { if (!ok) bad++; console.log(ok ? 'OK    ' : 'FEHLER', name, info); };
const file = path.join(process.argv[2], 'sounds', 'zz pruefton.wav');

app.whenReady().then(async () => {
  const R = 48000, n = R * 4, wav = Buffer.alloc(44 + n * 2);
  wav.write('RIFF'); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(R, 24); wav.writeUInt32LE(R * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) wav.writeInt16LE(Math.round(32700 * Math.sin(2 * Math.PI * 3000 * i / R)), 44 + i * 2);
  fs.writeFileSync(file, wav);
  const target = (await (await fetch('http://127.0.0.1:9333/json')).json()).find((t) => t.type === 'page'), ws = new WebSocket(target.webSocketDebuggerUrl), waiting = new Map();
  let id = 0;
  await new Promise((r) => { ws.onopen = r; });
  ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m.result); };
  const host = (expression) => new Promise((r) => { waiting.set(++id, (x) => { if (x.exceptionDetails) console.log(x.exceptionDetails.exception?.description); r(x.result.value); }); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })); });
  await sleep(1000);
  await host(`(async () => {
    window.tonVorher = board.state; board.volume('ears', 0); board.volume('cable', 100);
    const c = window.pruefCtx = new AudioContext({ sampleRate: 48000 }), o = c.createOscillator(), g = c.createGain(), d = c.createMediaStreamDestination();
    o.frequency.value = 1000; g.gain.value = .4; o.connect(g).connect(d); o.start();
    window.echt = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async () => d.stream.clone();
    await board.mix(false); await board.mix(true);
  })()`);
  await sleep(500);
  check('Virtuelles Mikrofon läuft', await host('board.state.ready'), await host('board.state.note'));

  // Aufnahme auf der Seite der anderen, roh und ohne jede Bearbeitung
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  await win.loadFile(path.join(__dirname, '..', 'docs', 'style.css'));
  const js = (c) => win.webContents.executeJavaScript(c, true);
  const label = await js(`(async () => {
    const d = (await navigator.mediaDevices.enumerateDevices()).find((x) => x.kind === 'audioinput' && /^CABLE Output/i.test(x.label));
    const s = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: d.deviceId }, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const r = new MediaStreamTrackProcessor({ track: s.getAudioTracks()[0] }).readable.getReader();
    window.parts = []; window.gaps = 0; let next = null;
    (async () => { for (;;) { const { value: a, done } = await r.read(); if (done) return; const f = new Float32Array(a.numberOfFrames); a.copyTo(f, { planeIndex: 0, format: 'f32-planar' });
      if (next !== null && Math.abs(a.timestamp - next) > 15000) gaps++; next = a.timestamp + a.duration; window.rate = a.sampleRate; parts.push(f); a.close(); } })();
    return d.label;
  })()`);
  await sleep(1000);
  await js('parts.length = 0; gaps = 0; 0');
  const at = {}, now = async (k) => { at[k] = await js('parts.reduce((n, p) => n + p.length, 0)'); };
  await sleep((SECONDS - 10) * 1000);
  await now('an'); await host("play(null, 'zz pruefton.wav'); 0"); await sleep(3000); await now('aus');
  await sleep(2500);
  await host('board.mute(true)'); await now('stumm'); await host("play(null, 'zz pruefton.wav'); 0"); await sleep(3000); await now('ende');
  await host('board.mute(false); board.hush()');
  const r = await js(`(() => {
    const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
    const N = rate / 100, out = [];
    for (let s = 0; s + N <= all.length; s += N) {
      const fit = (f) => { let a = 0, b = 0; for (let i = 0; i < N; i++) { const w = 2 * Math.PI * f * i / rate; a += all[s + i] * Math.sin(w); b += all[s + i] * Math.cos(w); } return [a * 2 / N, b * 2 / N]; };
      const v = fit(1000), t = fit(3000); let rest = 0, top = 0;
      for (let i = 0; i < N; i++) { const w = 2 * Math.PI * i / rate, x = all[s + i]; top = Math.max(top, Math.abs(x)); rest += (x - v[0] * Math.sin(1000 * w) - v[1] * Math.cos(1000 * w) - t[0] * Math.sin(3000 * w) - t[1] * Math.cos(3000 * w)) ** 2; }
      out.push([Math.hypot(...v), Math.hypot(...t), Math.sqrt(rest / N), top]);
    }
    return { out, gaps, rate };
  })()`);
  const block = (from, to) => r.out.slice(Math.ceil(from / r.rate * 100), Math.floor(to / r.rate * 100)), mid = (list, i) => list.map((x) => x[i]).sort((a, b) => a - b)[list.length >> 1];
  const voice = block(0, at.an), both = block(at.an + r.rate, at.aus - r.rate * .3), only = block(at.stumm + r.rate, at.ende - r.rate * .3);
  const v0 = mid(voice, 0), dB = (x) => Math.round(20 * Math.log10(x) * 10) / 10;
  const hurt = (list) => list.filter((x) => x[2] > v0 * .03).length;
  check('Stimme kommt bei den anderen an', v0 > .2, `${label}, ${r.rate} Hz, Pegel ${v0.toFixed(3)} von 0,4`);
  check('  sauber: keine Aussetzer, kein Knacken', hurt(voice) === 0 && r.gaps === 0, `${voice.length} Blöcke zu 10 ms, gestört ${hurt(voice)}, Lücken ${r.gaps}, Störabstand ${dB(v0 / Math.SQRT2 / mid(voice, 2))} dB`);
  check('Sound dazu: beide sind da', mid(both, 1) > .08, `Sound ${mid(both, 1).toFixed(3)}`);
  check('  Stimme bleibt gleich laut', Math.abs(dB(mid(both, 0) / v0)) < .3, `${dB(mid(both, 0) / v0)} dB`);
  check('  nichts verzerrt', hurt(both) === 0 && Math.max(...both.map((x) => x[3])) < .99, `gestört ${hurt(both)} von ${both.length}, Spitze ${Math.max(...both.map((x) => x[3])).toFixed(2)}`);
  check('Mikro stumm: Stimme weg, Sound bleibt', mid(only, 0) < .001 && mid(only, 1) > .08, `Stimme ${mid(only, 0).toFixed(4)}, Sound ${mid(only, 1).toFixed(3)}`);
  await host("navigator.mediaDevices.getUserMedia = echt; pruefCtx.close(); board.volume('ears', tonVorher.ears); board.volume('cable', tonVorher.cable); board.mix(false).then(() => tonVorher.on && board.mix(true))");
  fs.rmSync(file);
  console.log(bad ? `${bad} FEHLER` : 'ALLES OK');
  app.exit(bad ? 1 : 0);
}).catch((e) => { fs.rmSync(file, { force: true }); console.log('FEHLER', e.stack); app.exit(1); });
