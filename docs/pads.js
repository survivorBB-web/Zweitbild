// Stream Deck und Soundboard auf dem Gerät. Was eine Taste tut, weiß nur der PC; von hier geht nur ihre Kennung los.
const LINES = { // 24er Raster, nur Striche
  play: 'M5 5v14l9-7zM18 5v14M21.5 5v14', prev: 'M18 5v14l-10-7zM5 5v14', next: 'M6 5v14l10-7zM19 5v14',
  down: 'M4 9.5v5h3.5L12 18V6L7.5 9.5zM16 12h5', up: 'M4 9.5v5h3.5L12 18V6L7.5 9.5zM15.5 12h6M18.5 9v6', silent: 'M4 9.5v5h3.5L12 18V6L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5',
  mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21', hush: 'M6.5 6.5h11v11h-11z',
  shot: 'M4 8h3.5L9 5.5h6L16.5 8H20v11H4zM12 10.2a3 3 0 1 0 .01 0', desktop: 'M3.5 5h17v11.5h-17zM8.5 20h7M12 16.5V20', swap: 'M4 8h13M13.5 4.5L17 8l-3.5 3.5M20 16H7M10.5 12.5L7 16l3.5 3.5',
  tasks: 'M4 19V11M9.3 19V5M14.6 19v-6M20 19V8.5', lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  open: 'M4 5h16v14H4zM4 9.5h16', web: 'M12 3.5a8.5 8.5 0 1 0 .01 0M3.5 12h17M12 3.5c-5 5-5 12 0 17M12 3.5c5 5 5 12 0 17', keys: 'M3 7h18v10.5H3zM7 11h.01M11 11h.01M15 11h.01M8 14.5h8',
};
const drawing = (name) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); path.setAttribute('d', LINES[name]);
  svg.append(path);
  return svg;
};
let padItems = [], padIcons = {}, tone = { on: false, muted: false, playing: [] }, padRole = '';

function drawPads() {
  const grid = document.getElementById('grid'), sound = padRole === 'sound';
  grid.className = padRole;
  grid.replaceChildren(...padItems.map((b) => {
    const e = document.createElement('button'), name = document.createElement('span');
    e.dataset.id = b.id; name.textContent = b.name;
    if (!sound) {
      const image = /^data:image\/png;base64,[\w+/=]+$/.test(padIcons[b.id] || '') && new Image();
      if (image) { image.src = padIcons[b.id]; image.alt = ''; }
      e.append(image || drawing(Object.hasOwn(LINES, b.what) ? b.what : Object.hasOwn(LINES, b.type) ? b.type : 'keys'));
      e.dataset.what = b.what;
    }
    e.append(name);
    e.onclick = () => {
      say({ t: sound ? 'sound' : 'press', id: b.id });
      e.classList.remove('hit'); void e.offsetWidth; e.classList.add('hit'); // kurzes Aufleuchten als Antwort auf den Tipp
    };
    return e;
  }));
  document.getElementById('none').textContent = padItems.length ? '' : sound ? 'Noch keine Sounds. Klick am PC in Zweitbild auf „Soundboard“, dann „Sounds hinzufügen“.' : 'Noch keine Tasten. Klick am PC in Zweitbild auf „Stream Deck“.';
  drawTone();
}
function drawTone() {
  document.getElementById('mute').textContent = tone.muted ? 'Mikro stumm' : 'Mikro an';
  document.getElementById('mute').setAttribute('aria-pressed', tone.muted);
  document.getElementById('mute').hidden = !tone.on;
  document.getElementById('hush').disabled = !tone.playing.length;
  for (const e of document.getElementById('grid').children) {
    e.classList.toggle('on', padRole === 'sound' ? tone.playing.includes(e.dataset.id) : e.dataset.what === 'mic' && tone.muted);
  }
}
// true = die Nachricht war für die Tasten
function padMessage(m) {
  if (m.t === 'deck' || m.t === 'sounds') { if ((m.t === 'deck') !== (padRole === 'deck')) return true; padItems = m.items; drawPads(); }
  else if (m.t === 'icon') { padIcons[m.id] = m.image; if (padRole === 'deck') drawPads(); }
  else if (m.t === 'audio') { tone = m; drawTone(); }
  else if (m.t === 'note') toast(m.text);
  else return false;
  return true;
}
function setPads(role) {
  if (role !== 'deck' && role !== 'sound') role = '';
  if (role === padRole) return;
  padRole = role; padItems = [];
  document.getElementById('pads').hidden = !role;
  document.getElementById('none').textContent = '';
  document.getElementById('grid').replaceChildren();
  document.documentElement.classList.toggle('padding', !!role);
}
document.getElementById('hush').onclick = () => say({ t: 'hush' });
document.getElementById('mute').onclick = () => say({ t: 'mute', on: !tone.muted });
