const total = [0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346];
const blocks = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
const ecc = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
const centers = [[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const masks = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x, y) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
  (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
  (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0,
  (x, y) => ((x + y) % 2 + (x * y) % 3) % 2 === 0,
];

const exp = [];
const log = [];
for (let i = 0, x = 1; i < 255; i++) {
  exp[i] = exp[i + 255] = x;
  log[x] = i;
  x = (x << 1) ^ (x & 0x80 ? 0x11d : 0);
}
const times = (a, b) => (a && b ? exp[log[a] + log[b]] : 0);
const room = v => total[v] - blocks[v] * ecc[v];

function check(data, n) {
  let gen = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array(gen.length + 1).fill(0);
    gen.forEach((c, j) => {
      next[j] ^= c;
      next[j + 1] ^= times(c, exp[i]);
    });
    gen = next;
  }
  const rest = [...data, ...new Array(n).fill(0)];
  data.forEach((_, i) => {
    const c = rest[i];
    if (c) for (let j = 1; j <= n; j++) rest[i + j] ^= times(gen[j], c);
  });
  return rest.slice(data.length);
}

function codewords(bytes, v) {
  const bits = [];
  const put = (value, length) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >> i) & 1);
  };
  put(4, 4);
  put(bytes.length, v < 10 ? 8 : 16);
  bytes.forEach(b => put(b, 8));
  put(0, Math.min(4, room(v) * 8 - bits.length));
  put(0, -bits.length & 7);
  for (let i = 0; bits.length < room(v) * 8; i++) put(i % 2 ? 0x11 : 0xec, 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  return data;
}

function arrange(data, v) {
  const count = blocks[v];
  const short = Math.floor(total[v] / count) - ecc[v];
  const longFrom = count - (total[v] % count);
  const parts = [];
  for (let b = 0, at = 0; b < count; b++) {
    const part = data.slice(at, at + short + (b >= longFrom ? 1 : 0));
    at += part.length;
    parts.push({ part, fix: check(part, ecc[v]) });
  }
  const out = [];
  for (let i = 0; i <= short; i++) for (const p of parts) if (i < p.part.length) out.push(p.part[i]);
  for (let i = 0; i < ecc[v]; i++) for (const p of parts) out.push(p.fix[i]);
  return out;
}

function penalty(dark) {
  const size = dark.length;
  let score = 0;
  for (let i = 0; i < size; i++) {
    for (const line of [dark[i], dark.map(row => row[i])]) {
      let run = 1;
      for (let j = 1; j <= size; j++) {
        if (j < size && line[j] === line[j - 1]) run++;
        else {
          if (run >= 5) score += run - 2;
          run = 1;
        }
      }
      const text = line.map(on => (on ? 1 : 0)).join('');
      for (let j = text.indexOf('1011101'); j >= 0; j = text.indexOf('1011101', j + 1)) {
        if (text.slice(j + 7, j + 11) === '0000' || (j >= 4 && text.slice(j - 4, j) === '0000')) score += 40;
      }
    }
  }
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const c = dark[y][x];
      if (c === dark[y][x + 1] && c === dark[y + 1][x] && c === dark[y + 1][x + 1]) score += 3;
    }
  }
  const lit = dark.flat().filter(Boolean).length;
  return score + Math.floor(Math.abs(lit * 20 - size * size * 10) / (size * size)) * 10;
}

function grid(text) {
  const bytes = [...new TextEncoder().encode(text)];
  let v = 1;
  while (v <= 10 && 4 + (v < 10 ? 8 : 16) + bytes.length * 8 > room(v) * 8) v++;
  if (v > 10) return null;
  const size = v * 4 + 17;
  const dark = [];
  const fixed = [];
  for (let y = 0; y < size; y++) {
    dark.push(new Array(size).fill(false));
    fixed.push(new Array(size).fill(false));
  }
  const set = (x, y, on) => {
    dark[y][x] = on;
    fixed[y][x] = true;
  };

  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        const ring = Math.max(Math.abs(dx), Math.abs(dy));
        if (x >= 0 && y >= 0 && x < size && y < size) set(x, y, ring !== 2 && ring !== 4);
      }
    }
  }
  const spots = centers[v];
  const last = spots.length - 1;
  spots.forEach((cy, i) => spots.forEach((cx, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }));

  const format = mask => {
    let rem = mask;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >> 9) * 0x537);
    const bits = ((mask << 10) | rem) ^ 0x5412;
    const bit = i => ((bits >> i) & 1) === 1;
    for (let i = 0; i < 6; i++) set(8, i, bit(i));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  format(0);
  if (v >= 7) {
    let rem = v;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >> 11) * 0x1f25);
    const bits = (v << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const on = ((bits >> i) & 1) === 1;
      set(size - 11 + (i % 3), Math.floor(i / 3), on);
      set(Math.floor(i / 3), size - 11 + (i % 3), on);
    }
  }

  const bits = arrange(codewords(bytes, v), v).flatMap(b => [7, 6, 5, 4, 3, 2, 1, 0].map(i => (b >> i) & 1));
  let n = 0;
  let up = true;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right = 5;
    for (let k = 0; k < size; k++) {
      const y = up ? size - 1 - k : k;
      for (const x of [right, right - 1]) {
        if (!fixed[y][x]) dark[y][x] = bits[n++] === 1;
      }
    }
    up = !up;
  }

  const flip = mask => {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) if (!fixed[y][x] && masks[mask](x, y)) dark[y][x] = !dark[y][x];
    }
  };
  let best = 0;
  let lowest = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    flip(mask);
    format(mask);
    const score = penalty(dark);
    if (score < lowest) {
      lowest = score;
      best = mask;
    }
    flip(mask);
  }
  flip(best);
  format(best);
  return dark;
}

export function qrSvg(text, label) {
  const dark = grid(text);
  if (!dark) return '';
  const full = dark.length + 8;
  let path = '';
  dark.forEach((row, y) => row.forEach((on, x) => {
    if (on) path += `M${x + 4} ${y + 4}h1v1h-1z`;
  }));
  return `<svg viewBox="0 0 ${full} ${full}" shape-rendering="crispEdges" role="img" aria-label="${label}"><rect width="${full}" height="${full}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}
