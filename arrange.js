// Wo der zweite Bildschirm neben den echten liegt. Rechnet in Windows-Bildpunkten, genutzt vom Fenster und von main.js.
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

// Nächste erlaubte Stelle für einen w × h großen Bildschirm um den Mittelpunkt { cx, cy }.
// Windows verlangt, dass sich Bildschirme berühren. Oben, Mitte und unten rasten ein.
function place({ w, h }, at, monitors) {
  const main = monitors.find((m) => m.primary) || monitors[0];
  if (!at) at = { cx: main.x + main.w + w / 2, cy: main.y + h / 2 }; // wie Windows von sich aus: rechts, oben bündig
  const x0 = at.cx - w / 2, y0 = at.cy - h / 2;
  const along = (want, size, start, length) => {
    const touch = Math.min(size, length) / 4; // so viel gemeinsame Kante bleibt mindestens
    const v = Math.max(start - size + touch, Math.min(start + length - touch, want));
    const magnet = [start, start + (length - size) / 2, start + length - size].find((s) => Math.abs(s - v) < length / 14);
    return Math.round(magnet ?? v);
  };
  let best = null;
  for (const m of monitors) {
    const y = along(y0, h, m.y, m.h), x = along(x0, w, m.x, m.w);
    for (const [px, py] of [[m.x + m.w, y], [m.x - w, y], [x, m.y - h], [x, m.y + m.h]]) {
      const box = { x: px, y: py, w, h }, far = Math.hypot(px - x0, py - y0);
      if (!monitors.some((o) => overlap(box, o)) && (!best || far < best.far)) best = { box, far };
    }
  }
  return best.box;
}

// Gemeinsame Kante von a und b: { side: Seite von b, x, y, w, h } oder null. 2 Punkte Spiel für das Runden bei Skalierung.
function edge(a, b) {
  const near = (p, q) => Math.abs(p - q) <= 2;
  const y = Math.max(a.y, b.y), h = Math.min(a.y + a.h, b.y + b.h) - y, x = Math.max(a.x, b.x), w = Math.min(a.x + a.w, b.x + b.w) - x;
  if (h > 2 && near(a.x, b.x + b.w)) return { side: 'right', x: a.x, y, w: 0, h };
  if (h > 2 && near(a.x + a.w, b.x)) return { side: 'left', x: b.x, y, w: 0, h };
  if (w > 2 && near(a.y + a.h, b.y)) return { side: 'top', x, y: b.y, w, h: 0 };
  if (w > 2 && near(a.y, b.y + b.h)) return { side: 'bottom', x, y: a.y, w, h: 0 };
  return null;
}
if (typeof module === 'object') module.exports = { place, edge };
