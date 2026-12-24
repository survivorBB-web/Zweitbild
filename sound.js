// Soundboard und virtuelles Mikrofon.
// Die Stimme läuft unverändert ins virtuelle Kabel, die Sounds werden mit eigener, begrenzter Lautstärke dazugezählt.
// So kann ein lauter Sound die Stimme weder leiser machen noch verzerren. Die Stimme geht nur ins Kabel, die Sounds zusätzlich auf den Kopfhörer.
const VOICE_LIKE = .12, PEAK = .4; // Zielwerte: so laut wie normale Sprache, Spitzen höchstens 40 %, damit Platz für die Stimme bleibt

// Faktor, der leise und übersteuerte Dateien gleich laut macht. Zählt die lauteste Stelle (0,4 s), nicht den Durchschnitt.
function level(channels, rate) {
  const step = Math.round(rate * .4), n = channels[0].length;
  let peak = 0, loud = 0;
  for (let from = 0; from < n; from += step) {
    let sum = 0;
    const to = Math.min(n, from + step);
    for (const c of channels) for (let i = from; i < to; i++) { const v = c[i]; sum += v * v; if (v > peak) peak = v; else if (-v > peak) peak = -v; }
    loud = Math.max(loud, Math.sqrt(sum / step / channels.length));
  }
  return peak ? Math.min(VOICE_LIKE / loud, PEAK / peak, 8) : 0;
}

function openBoard({ read, changed }) {
  const store = (k, v) => (v === undefined ? localStorage.getItem('ton-' + k) : localStorage.setItem('ton-' + k, v));
  const playing = new Map(), cache = new Map(); // id -> Quellen, id -> { buffer, gain }
  const out = { ears: null, cable: null }; // { ctx, bus }
  let on = store('an') === '1', muted = false, voice = null, stream = null, note = '', idle, job = Promise.resolve(), using = '';
  const share = (which) => (Number(store(which) ?? 70) / 100) ** 2;

  const devices = async (kind) => (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === kind);
  const isCable = (d) => /^CABLE /i.test(d.label) || /VB-Audio/i.test(d.label);
  const real = (list) => list.filter((d) => !['default', 'communications'].includes(d.deviceId) && !isCable(d));
  const cable = async () => (await devices('audiooutput')).find((d) => /^CABLE Input/i.test(d.label));
  // Gewähltes Gerät, sonst das von Windows, nie das virtuelle Kabel selbst.
  async function pick(kind) {
    const all = await devices(kind), want = store(kind), list = real(all);
    const usual = all.find((d) => d.deviceId === 'default');
    return list.find((d) => d.label === want) || (usual && list.find((d) => d.groupId === usual.groupId)) || list[0];
  }

  // Ruhend kostet der Ton nichts.
  function rest() {
    if (playing.size) return;
    out.ears?.ctx.suspend();
    if (!voice) out.cable?.ctx.suspend();
  }

  // ---- Stimme ----
  function endVoice() {
    stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    voice?.disconnect();
    stream = voice = null; using = '';
  }
  const refresh = () => (job = job.then(async () => {
    note = '';
    try {
      const to = await cable(), ears = await pick('audiooutput');
      if (out.ears && ears) await out.ears.ctx.setSinkId(ears.deviceId);
      if (!on) { endVoice(); return rest(); }
      if (!to) { endVoice(); note = 'Das virtuelle Mikrofon fehlt. Installiere „VB-CABLE“ von vb-audio.com und starte den PC neu.'; return; }
      const from = await pick('audioinput');
      if (!from) { endVoice(); note = 'Kein Mikrofon gefunden. Sounds sind trotzdem zu hören.'; return; }
      const plan = [from.deviceId, to.deviceId, store('sauber')].join();
      if (plan === using && stream?.getAudioTracks()[0].readyState === 'live') return;
      endVoice();
      const calm = store('sauber') === '1';
      stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: from.deviceId }, echoCancellation: false, autoGainControl: false, noiseSuppression: calm } });
      const [track] = stream.getAudioTracks();
      track.enabled = !muted;
      track.onended = () => setTimeout(refresh, 500);
      const { ctx } = await bus('cable');
      await ctx.setSinkId(to.deviceId);
      voice = ctx.createMediaStreamSource(stream);
      voice.connect(ctx.destination);
      using = plan;
    } catch (e) { console.error(e); endVoice(); note = 'Das Mikrofon lässt sich nicht öffnen: ' + e.message; }
  }).finally(changed));

  // ---- Sounds ----
  async function bus(which) {
    if (!out[which]) {
      // 0 = so kurz wie möglich. Gemessen bis zum Hörer: 85 statt 150 ms.
      const ctx = new AudioContext({ sampleRate: 48000, latencyHint: which === 'cable' ? 0 : 'interactive' }), g = ctx.createGain();
      g.connect(ctx.destination);
      out[which] = { ctx, bus: g };
      const to = which === 'cable' ? await cable() : await pick('audiooutput');
      if (to) await ctx.setSinkId(to.deviceId);
    }
    if (out[which].ctx.state !== 'running') await out[which].ctx.resume();
    return out[which];
  }
  // Viele Sounds zugleich werden zusammen nicht lauter als nötig.
  function balance(now) {
    for (const which of ['ears', 'cable']) {
      const o = out[which];
      if (!o) continue;
      const v = share(which) / Math.sqrt(Math.max(1, playing.size));
      if (now) o.bus.gain.value = v; else o.bus.gain.setTargetAtTime(v, o.ctx.currentTime, .02);
    }
  }
  async function load(id) {
    const known = cache.get(id);
    if (known) { cache.delete(id); cache.set(id, known); return known; }
    const buffer = await new OfflineAudioContext(2, 1, 48000).decodeAudioData((await read(id)).buffer);
    const item = { buffer, gain: level(Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i)), buffer.sampleRate) };
    cache.set(id, item);
    let frames = 0; // höchstens fünf Minuten Ton im Speicher, rund 110 MB; die ältesten fallen heraus
    for (const [k, v] of [...cache].reverse()) if ((frames += v.buffer.length) > 48000 * 300 && k !== id) cache.delete(k);
    return item;
  }
  function finish(id, run) {
    if (playing.get(id) !== run) return;
    playing.delete(id);
    if (playing.size) balance();
    clearTimeout(idle);
    if (!playing.size) idle = setTimeout(rest, 5000);
    changed();
  }
  function stop(id) {
    const run = playing.get(id);
    if (!run) return;
    for (const { ctx, src, gain } of run.parts) { gain.gain.setTargetAtTime(0, ctx.currentTime, .008); src.onended = null; src.stop(ctx.currentTime + .05); } // kurz ausblenden, sonst knackt es
    finish(id, run);
  }
  async function toggle(id) {
    if (playing.has(id)) return stop(id);
    if (playing.size >= 12) return;
    const run = { parts: [] };
    playing.set(id, run);
    try {
      const item = await load(id), to = [await bus('ears')];
      if (on && await cable()) to.push(await bus('cable'));
      if (playing.get(id) !== run) return; // inzwischen wieder gestoppt
      clearTimeout(idle);
      balance(playing.size === 1);
      for (const { ctx, bus: b } of to) {
        const src = ctx.createBufferSource(), gain = ctx.createGain();
        src.buffer = item.buffer; gain.gain.value = item.gain;
        src.connect(gain).connect(b); src.start();
        run.parts.push({ ctx, src, gain });
      }
      run.parts[0].src.onended = () => finish(id, run);
      changed();
    } catch (e) { finish(id, run); throw new Error('Dieser Sound lässt sich nicht abspielen.', { cause: e }); }
  }

  let soon;
  navigator.mediaDevices.addEventListener('devicechange', () => { clearTimeout(soon); soon = setTimeout(refresh, 800); }); // Headset an- oder abgesteckt
  refresh();
  return {
    toggle, refresh,
    hush() { [...playing.keys()].forEach(stop); },
    mute(m = !muted) { muted = m; if (stream) stream.getAudioTracks()[0].enabled = !m; changed(); },
    mix(yes) { on = yes; store('an', yes ? '1' : '0'); return refresh(); },
    forget(id) { stop(id); cache.delete(id); },
    volume(which, v) { store(which, v); balance(); },
    choose(kind, label) { store(kind, label); return refresh(); },
    calm(yes) { store('sauber', yes ? '1' : '0'); return refresh(); },
    async options() { return { mics: real(await devices('audioinput')).map((d) => d.label), ears: real(await devices('audiooutput')).map((d) => d.label), mic: (await pick('audioinput'))?.label, ear: (await pick('audiooutput'))?.label }; },
    get state() { return { on, ready: !!voice, muted, note, playing: [...playing.keys()], calm: store('sauber') === '1', ears: Number(store('ears') ?? 70), cable: Number(store('cable') ?? 70), mic: stream?.getAudioTracks()[0].label || '' }; },
  };
}
if (typeof module === 'object') module.exports = { level, PEAK, VOICE_LIKE };
