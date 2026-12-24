# Zweitbild

iPhone oder iPad als Bildschirm, Stream Deck und Soundboard für den Windows-PC, direkt im Browser. Beide Geräte brauchen nur Internet, sie müssen nicht im gleichen Netz sein.

- **Spiegeln:** zeigt den Hauptbildschirm.
- **Erweitern:** das Gerät wird ein zusätzlicher Windows-Bildschirm in passender Größe. „Scharf“ nutzt jeden Bildpunkt des Geräts (höchstens 2560 breit), „Schnell“ gut halb so viele und hat dafür deutlich weniger Verzögerung. „Sparsam“ schickt 30 statt 60 Bilder je Sekunde und senkt damit die Last am PC um ein Drittel bis die Hälfte.
- **Stream Deck:** Tasten für Musik, Lautstärke, Programme, Webseiten, Tastenkürzel und Windows-Aktionen. Belegt werden sie am PC, Programme öffnen sich auf dem Hauptbildschirm.
- **Soundboard:** spielt MP3, WAV und andere Tondateien ab, mehrere übereinander. Nochmal tippen stoppt.
- **Mehrere Geräte zugleich:** Jedes hat seine eigene Aufgabe. Im PC-Fenster zeigt eine Karte alle Geräte. Ein Klick auf einen Kasten legt fest, ob es spiegelt, erweitert, Stream Deck oder Soundboard ist. Stellen mehrere Geräte auf „Erweitern“, zeigen sie denselben zweiten Bildschirm.
- **Anordnen:** Der Kasten lässt sich auf der Karte auf die Seite ziehen, auf der das Gerät steht.
- **Leiste auf dem Gerät:** Der kleine Knopf am rechten Rand öffnet sie. Darin sind die vier Aufgaben, Vollbild und die geteilte Zwischenablage.
- **Zwischenablage:** Text schreiben oder einfügen und mit „Senden“ zum anderen Gerät schicken. Ein Verlauf auf beiden Seiten zeigt die letzten 30 Texte, Antippen kopiert. Mit „Live“ geht am PC kopierter Text sofort los, und das Feld schreibt auf der anderen Seite mit.

## Benutzen

1. [Zweitbild für Windows laden](https://github.com/survivorBB-web/Zweitbild/releases/latest/download/Zweitbild-PC.zip), entpacken und „Zweitbild“ starten. Beim ersten Start legt es ein Symbol auf den Desktop. Windows warnt, weil die App nicht signiert ist: „Weitere Informationen“, dann „Trotzdem ausführen“.
2. Beim ersten Mal den QR-Code am PC mit iPhone oder iPad scannen. Er öffnet die Seite in Safari. Dort „Teilen“, dann „Zum Home-Bildschirm“.
3. Zweitbild vom Home-Bildschirm öffnen und den 6-stelligen Code vom PC eintippen. Das Gerät merkt ihn sich, danach verbindet es sich von selbst.

Auf dem iPhone erlaubt Safari Vollbild nur für das Bild selbst, die Leiste ist dann nicht erreichbar. Text vom PC steht sofort im Verlauf. In die Zwischenablage des Geräts kommt er erst mit einem Tipp aufs Bild oder auf den Eintrag. Beim „Einfügen“ fragt iOS nach. Beides verlangt Safari so. Der Verlauf steht in keiner Datei und ist weg, sobald Zweitbild am PC beendet wird.

## Soundboard und Mikrofon

Damit andere die Sounds hören, braucht der PC das kostenlose virtuelle Kabel [VB-CABLE](https://vb-audio.com/Cable/).

1. In Zweitbild auf „Soundboard“ klicken, Mikrofon und Kopfhörer wählen, „Virtuelles Mikrofon“ einschalten.
2. In Discord oder im Spiel als Mikrofon „CABLE Output“ wählen. Rauschunterdrückung und Echounterdrückung dort ausschalten, sonst filtern sie die Sounds weg.

Die Stimme läuft unverändert durch. Sounds werden auf Sprachlautstärke gebracht und dazugemischt. Man selbst hört nur die Sounds. Zweitbild muss dafür offen bleiben. Gemessen braucht sie rund 0,1 Sekunden bis zu Discord oder zum Spiel.

## Das iPhone gibt dem PC das Internet

Das iPhone bleibt am Hotspot (USB-Kabel) und geht nicht ins WLAN des PCs, sonst verliert der PC sein Internet. Zweitbild sucht das iPhone direkt am Kabel. Klappt das nicht, läuft das Bild über die Umleitung, falls eine eingerichtet ist.

## Wie die Verbindung läuft

PC und Browser finden sich über zwei öffentliche MQTT-Server (EMQX und HiveMQ). Darüber laufen pro Verbindung nur zwei Nachrichten, verschlüsselt mit AES-GCM. Den langen Schlüssel dafür bekommt das Gerät beim Koppeln vom PC. Die Betreiber sehen IP-Adresse und Zeitpunkt, den Inhalt nicht.

**Koppeln per Code:** Der 6-stellige Code gilt nur, solange er im Fenster steht. Beide Seiten weisen mit SPEKE (ISO/IEC 11770-4, Gruppe 14 aus RFC 3526) nach, dass sie ihn kennen, ohne ihn zu senden. Wer den Austausch mitliest, kann den Code nicht ausrechnen. Wer rät, hat höchstens zehn falsche Versuche pro Minute bei einer Million Möglichkeiten. Auch mit dem richtigen Code kommt ein neues Gerät erst nach einem Klick auf „Verbinden“ am PC hinein. Der Code wechselt nach jeder Ablehnung und alle 10 Minuten.

Bild und Zwischenablage gehen danach direkt von Gerät zu Gerät (WebRTC, verschlüsselt). STUN-Server von Cloudflare und Nextcloud helfen, den Weg durch den Router zu finden.

**Umleitung:** Manche Netze lassen keinen direkten Weg zu, zum Beispiel Handy-Hotspots. Die App zeigt dann „Dieses Netz blockiert die Verbindung“. Dagegen hilft ein Umleitungsserver (TURN) von Cloudflare mit eigenem Konto: am PC auf „Andere Netze“ klicken und dort Key ID und Secret eintragen. Beides bleibt auf dem PC, von Windows verschlüsselt. Geräte bekommen nur Zugangsdaten, die nach 24 Stunden verfallen. Cloudflare sieht das Bild nicht, es bleibt von Gerät zu Gerät verschlüsselt. [1.000 GB im Monat sind frei, danach 0,05 $ je GB](https://developers.cloudflare.com/realtime/sfu/platform/pricing/) (Stand Dezember 2026). Die App zählt mit, was über die Umleitung läuft. Sind es in den letzten 31 Tagen 999 GB, warnt sie und pausiert die Umleitung. Gezählt wird nur dieser PC.

**Wer einmal gekoppelt ist, sieht den Bildschirm, solange Zweitbild läuft.** „Alle Geräte abmelden“ am PC macht alle Kopplungen ungültig.

## Voraussetzungen

- Windows 11
- Damit andere die Sounds hören: VB-CABLE
- Für „Erweitern“: der [Virtual Display Driver](https://github.com/VirtualDrivers/Virtual-Display-Driver) mit den zwei Windows-Aufgaben `\MacShare\Extend on` und `Extend off`, die TwinDesk beim Einrichten anlegt

## Entwickeln

[Electron](https://github.com/electron/electron/releases) 41.3.0 nach `electron\` entpacken und mit `electron\electron.exe .` starten. `build.ps1` packt die ZIP-Datei. Ein Tag wie `v1.1.0` auf GitHub baut und veröffentlicht sie automatisch.

Prüfen: Zweitbild starten, dann `electron\electron.exe test\e2e.js`. Der Durchlauf verbindet sich wie ein echtes Gerät und testet Schlüssel, Spiegeln, Erweitern und Zwischenablage. Koppeln per Code und Vollbild prüfen `node test\pair.test.js` und `test\code.js`, Anordnung und Bildform `node test\arrange.test.js` und `test\anordnen.js`, die geteilte Zwischenablage `node test\clips.test.js` und `test\ablage.js`, den Verbrauchszähler `node test\usage.test.js`. Mehrere Geräte und ihre Aufgaben prüft `test\geraete.js`, das Stream Deck `node test\deck.test.js` und `test\tasten.js`, den Klang am virtuellen Mikrofon `test\ton.js`, den Weg zum iPhone als Hotspot `test\hotspot.js`. Die Umleitung prüfen `node test\relay.test.js` und, mit einem eigenen kleinen TURN-Server, `test\umleitung.js` (Zweitbild für alle außer `e2e.js` mit `--remote-debugging-port=9333` starten).
