// Kleinster TURN-Server (RFC 8656, nur UDP und IPv4) zum Testen. Nicht für den echten Betrieb.
const dgram = require('node:dgram'), crypto = require('node:crypto');
const MAGIC = 0x2112a442, REALM = 'test', NONCE = 'nonce';
module.exports = function turn(ip, user, pass) {
  const key = crypto.createHash('md5').update(`${user}:${REALM}:${pass}`).digest();
  const clients = new Map(), stats = { bytes: 0, denied: 0 };
  const main = dgram.createSocket('udp4');
  const attr = (t, v) => { const b = Buffer.alloc(4 + Math.ceil(v.length / 4) * 4); b.writeUInt16BE(t, 0); b.writeUInt16BE(v.length, 2); v.copy(b, 4); return b; };
  const xor = (a, p) => { const b = Buffer.alloc(8); b[1] = 1; b.writeUInt16BE(p ^ (MAGIC >>> 16), 2); b.writeUInt32BE((a.split('.').reduce((n, x) => n * 256 + +x, 0) ^ MAGIC) >>> 0, 4); return b; };
  const unxor = (v) => { const n = (v.readUInt32BE(4) ^ MAGIC) >>> 0; return { a: [n >>> 24, n >>> 16 & 255, n >>> 8 & 255, n & 255].join('.'), p: v.readUInt16BE(2) ^ (MAGIC >>> 16) }; };
  const msg = (type, tid, attrs, sign) => {
    let body = Buffer.concat(attrs);
    const head = Buffer.alloc(20); head.writeUInt16BE(type, 0); head.writeUInt32BE(MAGIC, 4); tid.copy(head, 8);
    head.writeUInt16BE(body.length + (sign ? 24 : 0), 2);
    if (sign) body = Buffer.concat([body, attr(8, crypto.createHmac('sha1', key).update(Buffer.concat([head, body])).digest())]);
    return Buffer.concat([head, body]);
  };
  main.on('message', (m, from) => {
    const id = `${from.address}:${from.port}`, c = clients.get(id), send = (b) => main.send(b, from.port, from.address);
    if (m[0] >> 6 === 1) { // Kanaldaten
      const to = c?.channels.get(m.readUInt16BE(0)), data = m.subarray(4, 4 + m.readUInt16BE(2));
      if (to) { stats.bytes += data.length; c.sock.send(data, to.p, to.a); }
      return;
    }
    const type = m.readUInt16BE(0), tid = m.subarray(8, 20), at = {}, peers = [];
    let signed = false;
    for (let i = 20; i + 4 <= m.length;) {
      const t = m.readUInt16BE(i), l = m.readUInt16BE(i + 2), v = m.subarray(i + 4, i + 4 + l);
      if (t === 8) { const h = Buffer.from(m.subarray(0, i)); h.writeUInt16BE(i + 4, 2); signed = crypto.createHmac('sha1', key).update(h).digest().equals(v); break; }
      if (t === 0x12) peers.push(unxor(v)); else at[t] = v;
      i += 4 + Math.ceil(l / 4) * 4;
    }
    if (type === 1) return send(msg(0x101, tid, [attr(0x20, xor(from.address, from.port))]));
    if (type === 0x16) { if (c?.allowed.has(peers[0].a)) { stats.bytes += at[0x13].length; c.sock.send(at[0x13], peers[0].p, peers[0].a); } return; }
    if (!signed) { stats.denied++; return send(msg(type | 0x110, tid, [attr(9, Buffer.from([0, 0, 4, 1])), attr(0x14, Buffer.from(REALM)), attr(0x15, Buffer.from(NONCE))])); }
    const life = attr(0x0d, Buffer.from([0, 0, 2, 88]));
    if (type === 3) {
      const sock = dgram.createSocket('udp4'), n = { sock, channels: new Map(), allowed: new Set() };
      clients.set(id, n);
      sock.on('message', (d, p) => {
        if (!n.allowed.has(p.address)) return;
        stats.bytes += d.length;
        const ch = [...n.channels].find(([, x]) => x.a === p.address && x.p === p.port);
        if (ch) { const h = Buffer.alloc(4); h.writeUInt16BE(ch[0], 0); h.writeUInt16BE(d.length, 2); send(Buffer.concat([h, d])); }
        else send(msg(0x17, crypto.randomBytes(12), [attr(0x12, xor(p.address, p.port)), attr(0x13, d)]));
      });
      return sock.bind(0, ip, () => send(msg(0x103, tid, [attr(0x16, xor(ip, sock.address().port)), attr(0x20, xor(from.address, from.port)), life], true)));
    }
    if (!c) return;
    peers.forEach((p) => c.allowed.add(p.a));
    if (type === 9) c.channels.set(at[0x0c].readUInt16BE(0), peers[0]);
    send(msg(type | 0x100, tid, type === 4 ? [life] : [], true));
  });
  return new Promise((ok) => main.bind(0, ip, () => ok({ port: main.address().port, stats })));
};
