// Ein Fehler im Test soll in der Ausgabe stehen und kein Fenster auf dem Bildschirm öffnen. Und kein Test bleibt hängen.
const { app } = require('electron');
const stop = (e) => { console.log('FEHLER', e?.stack || e); app.exit(1); };
process.on('uncaughtException', stop);
process.on('unhandledRejection', stop);
setTimeout(() => stop('Zeit abgelaufen'), (Number(process.env.TEST_MINUTEN) || 5) * 60000).unref();
