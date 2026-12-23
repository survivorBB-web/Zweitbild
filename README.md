# Zweitbild

iPhone oder iPad als Bildschirm für den Windows-PC, direkt im Browser. Beide Geräte brauchen nur Internet, sie müssen nicht im gleichen Netz sein.

- **Spiegeln:** zeigt den Hauptbildschirm.
- **Erweitern:** das Gerät wird ein zusätzlicher Windows-Bildschirm in passender Größe.
- **Zwischenablage:** kopierter Text wandert in beide Richtungen.

## Benutzen

1. [Zweitbild für Windows laden](https://github.com/survivorBB-web/Zweitbild/releases/latest/download/Zweitbild-PC.zip), entpacken und „Zweitbild“ starten. Beim ersten Start legt es ein Symbol auf den Desktop. Windows warnt, weil die App nicht signiert ist: „Weitere Informationen“, dann „Trotzdem ausführen“.
2. QR-Code mit iPhone oder iPad scannen, die Seite öffnet sich und verbindet sich.
3. In Safari „Teilen“, dann „Zum Home-Bildschirm“. Danach startet Zweitbild wie eine App.

Ein Tipp aufs Bild blendet die Leiste ein. Text vom PC übernimmt iOS erst beim nächsten Tipp aufs Bild, Text zum PC geht über „Text an PC“ und die Bestätigung „Einfügen“. Beides verlangt Safari so.

## Wie die Verbindung läuft

PC und Browser finden sich über zwei öffentliche MQTT-Server (EMQX und HiveMQ). Darüber laufen pro Verbindung nur zwei Nachrichten, verschlüsselt mit AES-GCM. Der Schlüssel steht im Link hinter `#`, diesen Teil schickt ein Browser nie an einen Server. Die Betreiber sehen IP-Adresse und Zeitpunkt, den Inhalt nicht.

Bild und Zwischenablage gehen danach direkt von Gerät zu Gerät (WebRTC, verschlüsselt). STUN-Server von Cloudflare und Nextcloud helfen, den Weg durch den Router zu finden.

**Umleitung:** Manche Netze lassen keinen direkten Weg zu, zum Beispiel Handy-Hotspots. Die App zeigt dann „Dieses Netz blockiert die Verbindung“. Dagegen hilft ein Umleitungsserver (TURN) von Cloudflare mit eigenem Konto: am PC auf „Andere Netze“ klicken und dort Key ID und Secret eintragen. Beides bleibt auf dem PC, von Windows verschlüsselt. Geräte bekommen nur Zugangsdaten, die nach 24 Stunden verfallen. Cloudflare sieht das Bild nicht, es bleibt von Gerät zu Gerät verschlüsselt. [1.000 GB im Monat sind frei, danach 0,05 $ je GB](https://developers.cloudflare.com/realtime/sfu/platform/pricing/) (Stand Dezember 2026).

**Wer den Link hat, sieht den Bildschirm.** „Neuer Code“ am PC trennt alle Geräte und macht den alten Link ungültig.

## Voraussetzungen

- Windows 11
- Für „Erweitern“: der [Virtual Display Driver](https://github.com/VirtualDrivers/Virtual-Display-Driver) mit den zwei Windows-Aufgaben `\MacShare\Extend on` und `Extend off`, die TwinDesk beim Einrichten anlegt

## Entwickeln

[Electron](https://github.com/electron/electron/releases) 41.3.0 nach `electron\` entpacken und mit `electron\electron.exe .` starten. `build.ps1` packt die ZIP-Datei. Ein Tag wie `v1.1.0` auf GitHub baut und veröffentlicht sie automatisch.

Prüfen: Zweitbild starten, dann `electron\electron.exe test\e2e.js`. Der Durchlauf verbindet sich wie ein echtes Gerät und testet Schlüssel, Spiegeln, Erweitern und Zwischenablage. Die Umleitung prüfen `node test\relay.test.js` und, mit einem eigenen kleinen TURN-Server, `test\umleitung.js` (Zweitbild dafür mit `--remote-debugging-port=9333` starten).
