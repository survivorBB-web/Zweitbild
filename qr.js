// QR-Code Version 4-L, Maske 0, Byte-Modus: genau groß genug für den Kopplungslink (höchstens 78 Zeichen).
function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(text)], N = 33, DATA = 80, EC = 20;
  if (bytes.length > 78) throw new Error('Link zu lang für den QR-Code');
  const bits = [];
  const put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >> i) & 1); };
  put(4, 4); put(bytes.length, 8); bytes.forEach((b) => put(b, 8)); put(0, 4);
  const cw = [];
  for (let i = 0; i < bits.length; i += 8) cw.push(parseInt(bits.slice(i, i + 8).join('').padEnd(8, '0'), 2));
  cw.length = Math.min(cw.length, DATA);
  for (let p = 0xec; cw.length < DATA; p ^= 0xec ^ 0x11) cw.push(p);

  // Reed-Solomon über GF(256)
  const mul = (a, b) => { let r = 0; for (; b; b >>= 1, a = (a << 1) ^ (a & 128 ? 0x11d : 0)) if (b & 1) r ^= a; return r; };
  let gen = [1];
  for (let i = 0, root = 1; i < EC; i++, root = mul(root, 2)) {
    gen = [...gen, 0].map((c, j) => c ^ (j ? mul(gen[j - 1], root) : 0));
  }
  const rem = [...cw, ...Array(EC).fill(0)];
  for (let i = 0; i < DATA; i++) { const f = rem[i]; gen.forEach((g, j) => { rem[i + j] ^= mul(g, f); }); }
  const stream = [...cw, ...rem.slice(DATA)].flatMap((c) => [7, 6, 5, 4, 3, 2, 1, 0].map((i) => (c >> i) & 1));

  const m = Array.from({ length: N }, () => Array(N).fill(null));
  const square = (cx, cy, r, dark) => {
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
      if (m[cy + y] && m[cy + y][cx + x] !== undefined) m[cy + y][cx + x] = dark(Math.max(Math.abs(x), Math.abs(y)));
    }
  };
  for (const [x, y] of [[3, 3], [N - 4, 3], [3, N - 4]]) square(x, y, 4, (d) => +(d !== 2 && d !== 4));
  square(26, 26, 2, (d) => +(d !== 1));
  for (let i = 8; i < N - 8; i++) m[6][i] = m[i][6] = +(i % 2 === 0);
  // Formatangabe für Stufe L, Maske 0
  const fmt = 0b111011111000100;
  for (let i = 0; i < 15; i++) {
    const b = (fmt >> i) & 1;
    m[i < 6 ? i : i < 8 ? i + 1 : N - 15 + i][8] = b;
    m[8][i < 8 ? N - 1 - i : i === 8 ? 7 : 14 - i] = b;
  }
  m[N - 8][8] = 1;
  let k = 0;
  for (let right = N - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right = 5;
    for (let i = 0; i < N; i++) for (const x of [right, right - 1]) {
      const y = up ? N - 1 - i : i;
      if (m[y][x] === null) m[y][x] = (stream[k++] || 0) ^ +((x + y) % 2 === 0);
    }
  }
  return m;
}
if (typeof module !== 'undefined') module.exports = qrMatrix;
