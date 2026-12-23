// Zählt, was über die Umleitung läuft, als Summe der letzten 31 Tage (der Abrechnungstag bei Cloudflare ist nicht bekannt).
// Bei 999 GB pausiert die Umleitung, 1.000 GB im Monat sind frei.
const fs = require('node:fs');
const LIMIT = 999e9, DAYS = 31;

const recent = (days, now) => Object.fromEntries(Object.entries(days).filter(([d]) => now - Date.parse(d) < DAYS * 864e5));
const total = (days) => Object.values(days).reduce((a, b) => a + b, 0);

function open(file) {
  let days = {};
  if (fs.existsSync(file)) days = JSON.parse(fs.readFileSync(file, 'utf8'));
  return function add(bytes = 0, now = Date.now()) {
    days = recent(days, now);
    if (bytes > 0) {
      const today = new Date(now).toISOString().slice(0, 10);
      days[today] = (days[today] || 0) + Math.round(bytes);
      fs.writeFileSync(file + '.neu', JSON.stringify(days));
      fs.renameSync(file + '.neu', file); // nie halb geschrieben
    }
    const sum = total(days);
    return { bytes: sum, limit: LIMIT, paused: sum >= LIMIT };
  };
}
module.exports = { open, LIMIT };
