// Vermittlung zwischen PC und Browser. Beide kennen denselben Schlüssel (steht im Link hinter #).
// Über die Vermittler laufen nur zwei verschlüsselte Nachrichten pro Verbindung; Bild und Zwischenablage gehen direkt (WebRTC).
// Öffentliche MQTT-Server zweier Anbieter gleichzeitig: Fällt einer aus, reicht der andere.
const RELAYS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
const ICE = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.nextcloud.com:3478'] }];

const toB64 = (u8) => btoa(Array.from(u8, (c) => String.fromCharCode(c)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const through = async (u8, stream) => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(stream)).arrayBuffer());
const validKey = (s) => /^[\w-]{22}$/.test(s || '');
const newKey = () => toB64(crypto.getRandomValues(new Uint8Array(16)));

async function derive(key, use) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`zweitbild/${use}/${key}`)));
}

// Das Nötigste aus MQTT 3.1.1: anmelden, ein Thema abonnieren, senden, Lebenszeichen.
function mqtt(url, topic, onData, onState) {
  const str = (t) => { const b = new TextEncoder().encode(t); return [b.length >> 8, b.length & 255, ...b]; };
  const packet = (type, body) => {
    const len = [];
    let n = body.length;
    do { len.push((n % 128) | (n > 127 ? 128 : 0)); n = Math.floor(n / 128); } while (n);
    return new Uint8Array([type, ...len, ...body]);
  };
  let ws, ping, timer, ready = false, closed = false;
  const connect = () => {
    let buf = new Uint8Array(0), heard = Date.now();
    ws = new WebSocket(url, 'mqtt');
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => ws.send(packet(0x10, [...str('MQTT'), 4, 2, 0, 60, ...str('zb' + newKey().replace(/\W/g, ''))]));
    ws.onmessage = (e) => {
      heard = Date.now();
      buf = new Uint8Array([...buf, ...new Uint8Array(e.data)]);
      for (;;) {
        let len = 0, i = 1, shift = 0;
        do { if (i >= buf.length) return; len |= (buf[i] & 127) << shift; shift += 7; } while (buf[i++] & 128);
        if (len > 100000) return ws.close();
        if (buf.length < i + len) return;
        const type = buf[0] >> 4, body = buf.slice(i, i + len);
        buf = buf.slice(i + len);
        if (type === 2) body[1] ? ws.close() : ws.send(packet(0x82, [0, 1, ...str(topic), 0]));
        if (type === 9) { ready = true; onState(); }
        if (type === 3) onData(body.slice(2 + (body[0] << 8 | body[1])));
      }
    };
    clearInterval(ping);
    ping = setInterval(() => {
      if (Date.now() - heard > 70000) ws.close();
      else if (ready) ws.send(new Uint8Array([0xc0, 0]));
    }, 30000);
    ws.onclose = () => { ready = false; if (closed) return; onState(); timer = setTimeout(connect, 5000); };
  };
  connect();
  return {
    get ready() { return ready; },
    send: (data) => ws.send(packet(0x30, [...str(topic), ...data])),
    close() { closed = true; clearInterval(ping); clearTimeout(timer); ws.close(); },
  };
}

// onMessage(obj) bekommt nur Nachrichten, die sich mit dem Schlüssel öffnen lassen.
async function openLink(key, onMessage, onState = () => {}) {
  const topic = 'zweitbild/' + Array.from((await derive(key, 'topic')).slice(0, 20), (b) => b.toString(16).padStart(2, '0')).join('');
  const aes = await crypto.subtle.importKey('raw', await derive(key, 'aes'), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const seen = new Set(); // jede Nachricht kommt über beide Vermittler

  const receive = async (box) => {
    const mark = toB64(box.slice(0, 12));
    if (box.length < 28 || seen.has(mark)) return;
    try {
      const zip = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: box.slice(0, 12) }, aes, box.slice(12));
      if (seen.has(mark)) return;
      seen.add(mark);
      onMessage(JSON.parse(new TextDecoder().decode(await through(new Uint8Array(zip), new DecompressionStream('deflate-raw')))));
    } catch { /* fremde oder kaputte Nachricht */ }
  };
  const relays = RELAYS.map((url) => mqtt(url, topic, receive, () => onState(relays.some((r) => r.ready))));

  return {
    async send(obj) {
      const zip = await through(new TextEncoder().encode(JSON.stringify(obj)), new CompressionStream('deflate-raw'));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const box = new Uint8Array([...iv, ...new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, zip))]);
      const up = relays.filter((r) => r.ready);
      if (!up.length) throw new Error('offline');
      up.forEach((r) => r.send(box));
    },
    close() { relays.forEach((r) => r.close()); },
  };
}

// Wartet, bis alle Verbindungswege gesammelt sind, höchstens 2,5 s.
const gathered = (pc) => new Promise((ok) => {
  if (pc.iceGatheringState === 'complete') return ok();
  const t = setTimeout(ok, 2500);
  pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); ok(); } });
});

const MAX_CLIP = 60000; // Zeichen; darüber passt der Text nicht sicher in eine Nachricht
