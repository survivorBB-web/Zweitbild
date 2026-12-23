// Verlauf der geteilten Zwischenablage, gleich am PC und auf dem Gerät. Neueste zuerst.
const KEEP = 30, KEEP_CHARS = 300000; // älteres fällt heraus
function addItem(items, item) {
  items.unshift(item);
  let sum = 0;
  const end = items.findIndex((i, n) => (sum += i.text.length) > KEEP_CHARS && n > 0);
  items.length = Math.min(items.length, KEEP, end < 0 ? KEEP : end);
}
function showItems(list, items, pick) {
  list.replaceChildren(...items.map((item) => {
    const li = document.createElement('li'), b = document.createElement('button'), text = document.createElement('span'), from = document.createElement('small');
    text.textContent = item.text.trim().slice(0, 300) || 'Nur Leerzeichen';
    from.textContent = `${item.from}, ${new Date(item.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr`;
    b.title = 'Kopieren: legt diesen Text in die Zwischenablage.';
    b.onclick = () => pick(item);
    b.append(text, from);
    li.append(b);
    return li;
  }));
}
if (typeof module === 'object') module.exports = { addItem, KEEP, KEEP_CHARS };
