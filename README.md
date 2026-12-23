# Zweitbild

iPhone oder iPad als Bildschirm für den Windows-PC, direkt im Browser. Beide Geräte brauchen nur Internet, sie müssen nicht im gleichen Netz sein.

- **Spiegeln:** zeigt den Hauptbildschirm.
- **Erweitern:** das Gerät wird ein zusätzlicher Windows-Bildschirm in passender Größe. „Scharf“ nutzt jeden Bildpunkt des Geräts (höchstens 2560 breit), „Schnell“ gut halb so viele und hat dafür deutlich weniger Verzögerung.
- **Anordnen:** Im PC-Fenster zeigt eine Karte PC und Gerät. Der blaue Kasten lässt sich auf die Seite ziehen, auf der das Gerät steht.
- **Leiste auf dem Gerät:** Der kleine Knopf am rechten Rand öffnet sie. Darin sind Spiegeln/Erweitern, Vollbild und die geteilte Zwischenablage.
- **Zwischenablage:** Text schreiben oder einfügen und mit „Senden“ zum anderen Gerät schicken. Ein Verlauf auf beiden Seiten zeigt die letzten 30 Texte, Antippen kopiert. Mit „Live“ geht am PC kopierter Text sofort los, und das Feld schreibt auf der anderen Seite mit.

## Benutzen

1. [Zweitbild für Windows laden](https://github.com/survivorBB-web/Zweitbild/releases/latest/download/Zweitbild-PC.zip), entpacken und „Zweitbild“ starten. Beim ersten Start legt es ein Symbol auf den Desktop. Windows warnt, weil die App nicht signiert ist: „Weitere Informationen“, dann „Trotzdem ausführen“.
2. Beim ersten Mal den QR-Code am PC mit iPhone oder iPad scannen. Er öffnet die Seite in Safari. Dort „Teilen“, dann „Zum Home-Bildschirm“.
3. Zweitbild vom Home-Bildschirm öffnen und den 6-stelligen Code vom PC eintippen. Das Gerät merkt ihn sich, danach verbindet es sich von selbst.

Auf dem iPhone erlaubt Safari Vollbild nur für das Bild selbst, die Leiste ist dann nicht erreichbar. Text vom PC steht sofort im Verlauf. In die Zwischenablage des Geräts kommt er erst mit einem Tipp aufs Bild oder auf den Eintrag. Beim „Einfügen“ fragt iOS nach. Beides verlangt Safari so. Der Verlauf steht in keiner Datei und ist weg, sobald Zweitbild am PC beendet wird.

## Wie die Verbindung läuft

PC und Browser finden sich über zwei öffentliche MQTT-Server (EMQX und HiveMQ). Darüber laufen pro Verbindung nur zwei Nachrichten, verschlüsselt mit AES-GCM. Den langen Schlüssel dafür bekommt das Gerät beim Koppeln vom PC. Die Betreiber sehen IP-Adresse und Zeitpunkt, den Inhalt nicht.

**Koppeln per Code:** Der 6-stellige Code gilt nur, solange er im Fenster steht. Beide Seiten weisen mit SPEKE (ISO/IEC 11770-4, Gruppe 14 aus RFC 3526) nach, dass sie ihn kennen, ohne ihn zu senden. Wer den Austausch mitliest, kann den Code nicht ausrechnen. Wer rät, hat höchstens zehn falsche Versuche pro Minute bei einer Million Möglichkeiten. Auch mit dem richtigen Code kommt ein neues Gerät erst nach einem Klick auf „Verbinden“ am PC hinein. Der Code wechselt nach jeder Ablehnung und alle 10 Minuten.

Bild und Zwischenablage gehen danach direkt von Gerät zu Gerät (WebRTC, verschlüsselt). STUN-Server von Cloudflare und Nextcloud helfen, den Weg durch den Router zu finden.

**Umleitung:** Manche Netze lassen keinen direkten Weg zu, zum Beispiel Handy-Hotspots. Die App zeigt dann „Dieses Netz blockiert die Verbindung“. Dagegen hilft ein Umleitungsserver (TURN) von Cloudflare mit eigenem Konto: am PC auf „Andere Netze“ klicken und dort Key ID und Secret eintragen. Beides bleibt auf dem PC, von Windows verschlüsselt. Geräte bekommen nur Zugangsdaten, die nach 24 Stunden verfallen. Cloudflare sieht das Bild nicht, es bleibt von Gerät zu Gerät verschlüsselt. [1.000 GB im Monat sind frei, danach 0,05 $ je GB](https://developers.cloudflare.com/realtime/sfu/platform/pricing/) (Stand Dezember 2026). Die App zählt mit, was über die Umleitung läuft. Sind es in den letzten 31 Tagen 999 GB, warnt sie und pausiert die Umleitung. Gezählt wird nur dieser PC.

**Wer einmal gekoppelt ist, sieht den Bildschirm, solange Zweitbild läuft.** „Alle Geräte abmelden“ am PC macht alle Kopplungen ungültig.

## Voraussetzungen

- Windows 11
- Für „Erweitern“: der [Virtual Display Driver](https://github.com/VirtualDrivers/Virtual-Display-Driver) mit den zwei Windows-Aufgaben `\MacShare\Extend on` und `Extend off`, die TwinDesk beim Einrichten anlegt

## Entwickeln

[Electron](https://github.com/electron/electron/releases) 41.3.0 nach `electron\` entpacken und mit `electron\electron.exe .` starten. `build.ps1` packt die ZIP-Datei. Ein Tag wie `v1.1.0` auf GitHub baut und veröffentlicht sie automatisch.

Prüfen: Zweitbild starten, dann `electron\electron.exe test\e2e.js`. Der Durchlauf verbindet sich wie ein echtes Gerät und testet Schlüssel, Spiegeln, Erweitern und Zwischenablage. Koppeln per Code und Vollbild prüfen `node test\pair.test.js` und `test\code.js`, Anordnung und Bildform `node test\arrange.test.js` und `test\anordnen.js`, die geteilte Zwischenablage `node test\clips.test.js` und `test\ablage.js`, den Verbrauchszähler `node test\usage.test.js`. Die Umleitung prüfen `node test\relay.test.js` und, mit einem eigenen kleinen TURN-Server, `test\umleitung.js` (Zweitbild für `code.js`, `anordnen.js`, `ablage.js` und `umleitung.js` mit `--remote-debugging-port=9333` starten).
