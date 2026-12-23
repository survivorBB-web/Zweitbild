// Merkt sich vor einem Test, was in der Zwischenablage liegt (Text oder Bild), und legt es danach zurück.
const { clipboard, ClipboardItem } = require('electron');
exports.save = async () => {
  if (clipboard.readImage) { // bis Electron 43
    const image = clipboard.availableFormats().some((f) => f.startsWith('image/')) && clipboard.readImage(), text = clipboard.readText();
    return () => (image ? clipboard.writeImage(image) : clipboard.writeText(text));
  }
  const kept = {};
  for (const item of await clipboard.read()) for (const t of item.types) if (['text/plain', 'text/html', 'image/png'].includes(t)) kept[t] = await item.getType(t);
  return () => (Object.keys(kept).length ? clipboard.write([new ClipboardItem(kept)]) : clipboard.writeText(''));
};
