const rad = Math.PI / 180;
const deg = 111.195;

const narrows = {
  suez: [[32.55, 29.8], [32.57, 29.97], [32.35, 30.25], [32.31, 30.6], [32.32, 31.1], [32.37, 31.4]],
  panama: [[-79.5, 8.75], [-79.58, 8.98], [-79.7, 9.12], [-79.85, 9.2], [-79.92, 9.28], [-79.92, 9.5]],
  kiel: [[9.05, 53.86], [9.3, 54.08], [9.65, 54.3], [9.9, 54.36], [10.15, 54.37], [10.25, 54.48]],
  bosporus: [[28.95, 40.95], [29.04, 41.07], [29.06, 41.12], [29.14, 41.26]],
  dardanelles: [[26.1, 40], [26.37, 40.12], [26.4, 40.2], [26.75, 40.42], [27.05, 40.52]],
  kerch: [[36.45, 45], [36.55, 45.3], [36.75, 45.5]],
  sound: [[12.55, 56.2], [12.66, 56.03], [12.72, 55.85], [12.75, 55.6], [12.8, 55.35]],
  messina: [[15.65, 38.35], [15.62, 38.22], [15.6, 38.1], [15.55, 37.9]],
  gibraltar: [[-6, 35.93], [-5.6, 35.96], [-5.2, 36]],
  kanmon: [[130.6, 34.05], [130.93, 33.93], [131.2, 33.95]],
  akashi: [[134.8, 34.63], [135, 34.62], [135.2, 34.58]],
  singapore: [[103.4, 1.15], [103.75, 1.18], [104, 1.25], [104.5, 1.35]],
  scheldt: [[3.3, 51.43], [3.8, 51.37], [4.1, 51.4], [4.25, 51.35], [4.33, 51.27]],
  elbe: [[8.6, 53.96], [9.1, 53.88], [9.45, 53.75], [9.65, 53.58], [9.95, 53.54]],
  weser: [[8.25, 53.75], [8.52, 53.55], [8.5, 53.3], [8.72, 53.13]],
  thames: [[0.95, 51.52], [0.5, 51.48], [0.35, 51.45], [0.05, 51.5]],
  seine: [[0, 49.45], [0.5, 49.47], [0.8, 49.45], [1.05, 49.43]],
  gironde: [[-1.2, 45.62], [-0.75, 45.2], [-0.55, 44.9]],
  oslo: [[10.6, 59.1], [10.6, 59.5], [10.63, 59.7], [10.7, 59.88]],
  stockholm: [[19.1, 59.25], [18.7, 59.37], [18.35, 59.4], [18.15, 59.34]],
  neva: [[29.4, 59.97], [29.8, 60], [30.15, 59.92]],
  mississippi: [[-89.4, 28.9], [-89.35, 29.2], [-89.6, 29.4], [-89.9, 29.65], [-90.06, 29.93], [-90.4, 30], [-91.2, 30.45]],
  houston: [[-94.6, 29.28], [-94.75, 29.36], [-94.87, 29.52], [-94.98, 29.7]],
  columbia: [[-124.2, 46.24], [-123.4, 46.2], [-122.9, 46.1], [-122.8, 45.8], [-122.7, 45.62]],
  puget: [[-122.8, 48.25], [-122.6, 48], [-122.45, 47.8], [-122.42, 47.55], [-122.5, 47.35], [-122.43, 47.28]],
  goldengate: [[-122.7, 37.78], [-122.47, 37.82], [-122.35, 37.81]],
  delaware: [[-75.3, 39.2], [-75.55, 39.6], [-75.35, 39.83], [-75.13, 39.92]],
  lawrence: [[-67, 49.2], [-68.5, 48.6], [-69.7, 48.1], [-70.4, 47.4], [-71.2, 46.83], [-72, 46.6], [-72.6, 46.3], [-73.1, 46.05], [-73.5, 45.6], [-74.3, 45.1], [-75.3, 44.8], [-76.3, 44.2], [-76.9, 43.8]],
  welland: [[-79.2, 43.4], [-79.25, 42.75]],
  detroit: [[-83.1, 41.9], [-83.1, 42.3], [-82.5, 42.6], [-82.42, 43.2]],
  soo: [[-83.7, 45.95], [-84.2, 46.35], [-84.4, 46.5], [-85, 46.6]],
  mackinac: [[-85.3, 45.85], [-84.2, 45.8]],
  parana: [[-58.2, -34.5], [-58.6, -34.1], [-59.1, -33.7], [-60, -33.2], [-60.65, -32.95]],
  amazon: [[-49.5, 0.8], [-51.2, -0.2], [-52.2, -1.5], [-54.7, -2.4], [-58.5, -3.2], [-60, -3.1]],
  maracaibo: [[-71.6, 11.2], [-71.55, 10.6]],
  yangtze: [[122.1, 31.1], [121.6, 31.4], [121.1, 31.75], [120.6, 32], [119.9, 32.1], [119.4, 32.23], [118.75, 32.12]],
  pearl: [[113.8, 22.1], [113.7, 22.7], [113.5, 23.05]],
  saigon: [[107.05, 10.2], [106.8, 10.6], [106.73, 10.76]],
  bangkok: [[100.6, 13.3], [100.57, 13.68]],
  hooghly: [[88.1, 21.4], [88.1, 22], [88.2, 22.4], [88.3, 22.55]],
  basra: [[48.8, 29.5], [48.2, 29.9], [47.95, 30.03]],
};

const load = async (name, least = 0) => {
  const d = await fetch(`./data/${name}.json`).then(r => r.json());
  const list = [];
  for (const rings of d.p) {
    let west = 1e9, east = -1e9, south = 1e9, north = -1e9;
    for (let i = 0; i < rings[0].length; i += 2) {
      const lon = rings[0][i] / d.s, lat = rings[0][i + 1] / d.s;
      if (lon < west) west = lon;
      if (lon > east) east = lon;
      if (lat < south) south = lat;
      if (lat > north) north = lat;
    }
    for (const r of rings) if (r[0] / d.s > east) for (let i = 0; i < r.length; i += 2) r[i] -= 360 * d.s;
    if (Math.max(east - west, north - south) >= least) list.push({ rings, s: d.s, west, east, south, north });
  }
  return list;
};

const shapes = Promise.all([load('land10'), load('lakes', 0.5)]);

function apart(a, b) {
  const p = a[1] * rad, q = b[1] * rad;
  const s = Math.sin((q - p) / 2) ** 2 + Math.cos(p) * Math.cos(q) * Math.sin(((b[0] - a[0]) * rad) / 2) ** 2;
  return (2 * Math.asin(Math.min(1, Math.sqrt(s)))) / rad;
}

function bearing(a, b) {
  const p = a[1] * rad, q = b[1] * rad, d = (b[0] - a[0]) * rad;
  return Math.atan2(Math.sin(d) * Math.cos(q), Math.cos(p) * Math.sin(q) - Math.sin(p) * Math.cos(q) * Math.cos(d)) / rad;
}

const vector = ([lon, lat]) => [Math.cos(lat * rad) * Math.cos(lon * rad), Math.cos(lat * rad) * Math.sin(lon * rad), Math.sin(lat * rad)];
const spotOf = v => [Math.atan2(v[1], v[0]) / rad, Math.asin(Math.max(-1, Math.min(1, v[2] / Math.hypot(...v)))) / rad];

function heap() {
  const keys = [], items = [];
  return {
    get size() { return keys.length; },
    push(k, v) {
      let i = keys.length;
      while (i) {
        const up = (i - 1) >> 1;
        if (keys[up] <= k) break;
        keys[i] = keys[up];
        items[i] = items[up];
        i = up;
      }
      keys[i] = k;
      items[i] = v;
    },
    pop(out) {
      out.k = keys[0];
      out.v = items[0];
      const k = keys.pop(), v = items.pop();
      const n = keys.length;
      if (!n) return out;
      let i = 0;
      for (;;) {
        let c = i * 2 + 1;
        if (c >= n) break;
        if (c + 1 < n && keys[c + 1] < keys[c]) c++;
        if (keys[c] >= k) break;
        keys[i] = keys[c];
        items[i] = items[c];
        i = c;
      }
      keys[i] = k;
      items[i] = v;
      return out;
    },
  };
}

async function water(west, north, cols, rows, cell, canals) {
  const [land, lakes] = await shapes;
  const pen = new OffscreenCanvas(cols, rows).getContext('2d', { willReadFrequently: true });
  const east = west + cols * cell, south = north - rows * cell;
  const paint = list => {
    for (const a of list) {
      if (a.north < south || a.south > north) continue;
      for (const turn of [-360, 0, 360]) {
        if (a.east + turn < west || a.west + turn > east) continue;
        pen.beginPath();
        for (const r of a.rings) {
          pen.moveTo((r[0] / a.s + turn - west) / cell, (north - r[1] / a.s) / cell);
          for (let i = 2; i < r.length; i += 2) pen.lineTo((r[i] / a.s + turn - west) / cell, (north - r[i + 1] / a.s) / cell);
        }
        pen.fill('evenodd');
      }
    }
  };
  paint(land);
  pen.globalCompositeOperation = 'destination-out';
  paint(lakes);
  if (canals) {
    pen.lineWidth = 1.9;
    pen.lineJoin = 'round';
    for (const line of Object.values(narrows)) {
      for (const turn of [-360, 0, 360]) {
        pen.beginPath();
        for (const p of line) pen.lineTo((p[0] + turn - west) / cell, (north - p[1]) / cell);
        pen.stroke();
      }
    }
  }
  const px = pen.getImageData(0, 0, cols, rows).data;
  const sea = new Uint8Array(cols * rows);
  for (let i = 0; i < sea.length; i++) sea[i] = px[i * 4 + 3] < 135 ? 1 : 0;
  return sea;
}

async function chart(west, north, cols, rows, cell) {
  const g = { sea: await water(west, north, cols, rows, cell, true), west, north, cols, rows, cell, loop: cols * cell > 359.9 };
  g.toll = tolls(g);
  return g;
}

const pieces = new Map();

async function wet(lon, lat) {
  lon = ((((lon + 180) % 360) + 360) % 360) - 180;
  const west = Math.floor(lon / 2) * 2, north = Math.floor(lat / 2) * 2 + 2;
  const key = west * 1000 + north;
  if (!pieces.has(key)) {
    if (pieces.size > 300) pieces.clear();
    pieces.set(key, water(west, north, 200, 200, 0.01));
  }
  const sea = await pieces.get(key);
  const x = Math.min(199, Math.floor((lon - west) * 100)), y = Math.min(199, Math.floor((north - lat) * 100));
  return sea[y * 200 + x] === 1;
}

async function room([lon, lat, course, far]) {
  if (!(await wet(lon, lat))) return far;
  const n = Math.cos(course * rad) / deg;
  const e = Math.sin(course * rad) / deg / Math.max(0.05, Math.cos(lat * rad));
  for (let d = 0.25; d < far; d += 0.25) if (!(await wet(lon + e * d, lat + n * d))) return d - 0.25;
  return far;
}

function shut(g, names) {
  const sea = g.sea.slice();
  for (const n of names) {
    const line = narrows[n];
    const mid = line[line.length >> 1];
    const [col, row] = cellOf(g, mid);
    for (let y = row - 2; y <= row + 2; y++) for (let x = col - 4; x <= col + 4; x++) if (y >= 0 && y < g.rows && x >= 0 && x < g.cols) sea[y * g.cols + x] = 0;
  }
  return { ...g, sea };
}

function cellOf(g, [lon, lat]) {
  let x = Math.floor((lon - g.west) / g.cell);
  if (g.loop) x = ((x % g.cols) + g.cols) % g.cols;
  return [x, Math.floor((g.north - lat) / g.cell)];
}

const pointOf = (g, i) => [g.west + ((i % g.cols) + 0.5) * g.cell, g.north - (Math.floor(i / g.cols) + 0.5) * g.cell];

function nearest(g, p, ok, most) {
  const [cx, cy] = cellOf(g, p);
  let best = -1;
  let low = most;
  const wide = Math.ceil(most / g.cell / Math.max(0.2, Math.cos(p[1] * rad)));
  for (let r = 0; r <= wide; r++) {
    if (best >= 0 && r * g.cell * Math.cos(p[1] * rad) > low) break;
    for (let y = cy - r; y <= cy + r; y++) {
      if (y < 0 || y >= g.rows) continue;
      const edge = y === cy - r || y === cy + r;
      for (let x = cx - r; x <= cx + r; x += edge ? 1 : 2 * r || 1) {
        const at = g.loop ? ((x % g.cols) + g.cols) % g.cols : x;
        if (at < 0 || at >= g.cols) continue;
        const i = y * g.cols + at;
        if (!ok(i)) continue;
        const d = apart(p, pointOf(g, i));
        if (d < low) { low = d; best = i; }
      }
    }
  }
  return best;
}

function flood(g, from) {
  const { sea, cols, rows, loop } = g;
  const wet = new Uint8Array(sea.length);
  const queue = [from];
  wet[from] = 1;
  let n = 0;
  while (queue.length) {
    const i = queue.pop();
    n++;
    const x = i % cols;
    const y = (i - x) / cols;
    const l = x ? i - 1 : loop ? i + cols - 1 : -1;
    const r = x < cols - 1 ? i + 1 : loop ? i - cols + 1 : -1;
    for (const k of [l, r, y ? i - cols : -1, y < rows - 1 ? i + cols : -1]) if (k >= 0 && sea[k] && !wet[k]) { wet[k] = 1; queue.push(k); }
  }
  return { wet, n };
}

const ways = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];

const frozen = (lon, lat) => lat > 80 || lat < -62 || (lat > 66 && lon < -60) || (lat > 71 && lon < -15) || (lat > 69.3 && lon > 62);

function tolls(g) {
  const { sea, cols, rows, cell, west, north, loop } = g;
  const most = 22;
  const far = new Float32Array(sea.length);
  for (let i = 0; i < sea.length; i++) far[i] = sea[i] ? most : 0;
  const tall = cell * deg;
  const sweep = (y, back) => {
    const wide = tall * Math.max(0.05, Math.cos((north - (y + 0.5) * cell) * rad));
    const slant = Math.hypot(wide, tall);
    const row = y * cols;
    const over = back ? row + cols : row - cols;
    const near = back ? y < rows - 1 : y > 0;
    for (let k = 0; k < cols; k++) {
      const x = back ? cols - 1 - k : k;
      const i = row + x;
      let d = far[i];
      if (!d) continue;
      if (k) d = Math.min(d, far[back ? i + 1 : i - 1] + wide);
      if (near) {
        d = Math.min(d, far[over + x] + tall);
        if (x) d = Math.min(d, far[over + x - 1] + slant);
        if (x < cols - 1) d = Math.min(d, far[over + x + 1] + slant);
      }
      far[i] = d;
    }
  };
  for (let y = 0; y < rows; y++) sweep(y, false);
  for (let y = rows - 1; y >= 0; y--) sweep(y, true);
  const toll = new Uint8Array(sea.length);
  for (let y = 0; y < rows; y++) {
    const lat = north - (y + 0.5) * cell;
    const cold = loop && (lat > 66 || lat < -62);
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      toll[i] = cold && frozen(west + (x + 0.5) * cell, lat) ? 255 : 12 + 24 * (1 - far[i] / most) ** 2;
    }
  }
  return toll;
}

function costs(g) {
  const tall = g.cell * deg;
  return Array.from({ length: g.rows }, (_, y) => {
    const wide = tall * Math.cos((g.north - (y + 0.5) * g.cell) * rad);
    return [wide, tall, Math.hypot(wide, tall)];
  });
}

function field(g, wet, goal) {
  const k = 5;
  const cols = g.cols / k, rows = g.rows / k;
  const open = new Uint8Array(cols * rows);
  for (let i = 0; i < wet.length; i++) {
    if (!wet[i]) continue;
    const n = Math.floor(Math.floor(i / g.cols) / k) * cols + Math.floor((i % g.cols) / k);
    if (g.toll[i] !== 255) open[n] = 1;
    else if (!open[n]) open[n] = 2;
  }
  const c = { west: g.west, north: g.north, cols, rows, cell: g.cell * k, loop: g.loop };
  const cost = costs(c);
  const far = new Float32Array(cols * rows).fill(Infinity);
  const start = Math.floor(Math.floor(goal / g.cols) / k) * cols + Math.floor((goal % g.cols) / k);
  far[start] = 0;
  const q = heap();
  q.push(0, start);
  const at = { k: 0, v: 0 };
  while (q.size) {
    q.pop(at);
    const i = at.v;
    if (at.k > far[i] + 0.01) continue;
    const x = i % cols, y = (i - x) / cols;
    for (const [dx, dy] of ways) {
      const ny = y + dy;
      if (ny < 0 || ny >= rows) continue;
      const nx = (x + dx + cols) % cols;
      const n = ny * cols + nx;
      if (!open[n]) continue;
      const d = far[i] + cost[y][dx && dy ? 2 : dx ? 0 : 1] * (open[n] === 2 ? 20 : 1);
      if (d < far[n]) { far[n] = d; q.push(d, n); }
    }
  }
  return i => Math.max(0, far[Math.floor(Math.floor(i / g.cols) / k) * cols + Math.floor((i % g.cols) / k)] - 1.3 * c.cell * deg);
}

function find(g, wet, from, goal) {
  const { cols, rows, loop } = g;
  const cost = costs(g);
  const end = pointOf(g, goal);
  const left = cols * rows > 1e6 ? field(g, wet, goal) : i => apart(pointOf(g, i), end) * deg;
  const best = new Float32Array(cols * rows).fill(Infinity);
  const came = new Int8Array(cols * rows).fill(-1);
  best[from] = 0;
  const q = heap();
  q.push(left(from), from);
  const at = { k: 0, v: 0 };
  const done = new Uint8Array(cols * rows);
  while (q.size) {
    q.pop(at);
    const i = at.v;
    if (i === goal) break;
    if (done[i]) continue;
    done[i] = 1;
    const x = i % cols, y = (i - x) / cols;
    for (let w = 0; w < 8; w++) {
      const dx = ways[w][0], dy = ways[w][1];
      const ny = y + dy;
      let nx = x + dx;
      if (ny < 0 || ny >= rows) continue;
      if (nx < 0 || nx >= cols) { if (!loop) continue; nx = (nx + cols) % cols; }
      const n = ny * cols + nx;
      if (!wet[n] || done[n]) continue;
      if (dx && dy && !wet[y * cols + nx] && !wet[ny * cols + x]) continue;
      const d = best[i] + (cost[y][dx && dy ? 2 : dx ? 0 : 1] * g.toll[n]) / 12;
      if (d >= best[n]) continue;
      best[n] = d;
      came[n] = w;
      q.push(d + left(n), n);
    }
  }
  if (best[goal] === Infinity) return null;
  const cells = [goal];
  for (let i = goal; i !== from;) {
    const w = ways[came[i]];
    const x = i % cols, y = (i - x) / cols;
    i = (y - w[1]) * cols + ((x - w[0] + cols) % cols);
    cells.push(i);
  }
  return cells.reverse();
}

function fare(g, wet, a, b, most) {
  const p = vector(a), q = vector(b);
  const om = apart(a, b) * rad;
  const n = Math.max(1, Math.ceil(om / rad / g.cell / 0.5));
  const each = (om / rad / n) * deg / 12;
  let sum = 0;
  for (let k = 0; k < n; k++) {
    const t = (k + 0.5) / n;
    const u = Math.sin((1 - t) * om), v = Math.sin(t * om);
    const [x, y] = cellOf(g, spotOf([p[0] * u + q[0] * v, p[1] * u + q[1] * v, p[2] * u + q[2] * v]));
    const i = y * g.cols + x;
    if (!wet[i]) return Infinity;
    sum += each * g.toll[i];
    if (sum > most) return Infinity;
  }
  return sum;
}

function spread(line, gap) {
  const out = [line[0]];
  for (let i = 1; i < line.length; i++) {
    const p = vector(line[i - 1]), q = vector(line[i]);
    const om = apart(line[i - 1], line[i]) * rad;
    const n = Math.max(1, Math.ceil(om / rad / gap));
    for (let k = 1; k < n; k++) {
      const u = Math.sin((1 - k / n) * om), v = Math.sin((k / n) * om);
      out.push(spotOf([p[0] * u + q[0] * v, p[1] * u + q[1] * v, p[2] * u + q[2] * v]));
    }
    out.push(line[i]);
  }
  return out;
}

function pull(g, wet, cells) {
  let line = cells.map(i => pointOf(g, i));
  const total = length(line);
  for (const part of [60, 60, 100, 100, 160, 160, 260, 260]) {
    const pts = line.length > part * 2 ? line : spread(line, Math.max(g.cell, total / part));
    const sum = [0];
    for (let i = 1; i < pts.length; i++) {
      const c = fare(g, wet, pts[i - 1], pts[i], Infinity);
      sum.push(sum[i - 1] + (c === Infinity ? apart(pts[i - 1], pts[i]) * deg * 3 : c));
    }
    const keep = [pts[0]];
    for (let i = 0; i < pts.length - 1;) {
      let j = pts.length - 1;
      while (j > i + 1 && fare(g, wet, pts[i], pts[j], (sum[j] - sum[i]) * 1.0005) === Infinity) j = i + Math.max(1, Math.floor((j - i) * 0.85));
      keep.push(pts[j]);
      i = j;
    }
    line = keep.reverse();
  }
  return line;
}

function round(pts, most) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = vector(pts[i - 1]), b = vector(pts[i]), c = vector(pts[i + 1]);
    const p = apart(pts[i - 1], pts[i]), q = apart(pts[i], pts[i + 1]);
    const cut = Math.min(most, p * 0.45, q * 0.45);
    const u = cut / p, v = cut / q;
    const from = a.map((x, k) => b[k] + (x - b[k]) * u), to = c.map((x, k) => b[k] + (x - b[k]) * v);
    for (let k = 0; k <= 6; k++) {
      const t = k / 6, s = 1 - t;
      out.push(spotOf(from.map((x, j) => s * s * x + 2 * s * t * b[j] + t * t * to[j])));
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function sail(g, from, to) {
  const tried = new Uint8Array(g.sea.length);
  for (let go = 0; go < 4; go++) {
    const start = nearest(g, from, i => g.sea[i] && !tried[i], 1.2);
    if (start < 0) return null;
    const { wet, n } = flood(g, start);
    if (n < 400) { for (let i = 0; i < wet.length; i++) if (wet[i]) tried[i] = 1; continue; }
    const goal = nearest(g, to, i => wet[i], 1.2);
    if (goal < 0) return null;
    if (goal === start) return [from, to];
    const cells = find(g, wet, start, goal);
    if (!cells) return null;
    const line = pull(g, wet, cells);
    line[0] = from;
    if (apart(line[line.length - 1], to) > g.cell * 0.4) line.push(to);
    return round(line, g.cell * 2.5);
  }
  return null;
}

const length = line => line.reduce((s, p, i) => (i ? s + apart(line[i - 1], p) : 0), 0);

let world = null;

async function route({ from, to, course, big }) {
  const d = apart(from, to);
  if (d < 9) {
    const mid = spotOf(vector(from).map((x, i) => x + vector(to)[i]));
    const tall = d + Math.max(2, d * 0.9);
    const cell = Math.max(0.01, tall / 520);
    const wide = Math.min(170, tall / Math.max(0.15, Math.cos(mid[1] * rad)));
    const g = await chart(mid[0] - wide / 2, Math.min(89, mid[1] + tall / 2), Math.ceil(wide / cell), Math.ceil(tall / cell), cell);
    const line = sail(g, from, to);
    if (line && length(line) < d * 3 + 1.5) return line;
  }
  world ??= chart(-180, 90, 3600, 1800, 0.1);
  const g = await world;
  const closed = big ? ['panama'] : [];
  const line = sail(closed.length ? shut(g, closed) : g, from, to);
  if (!line || course == null) return line;
  const off = l => {
    let run = 0, i = 1;
    for (; i < l.length - 1 && run < 1.5; i++) run += apart(l[i - 1], l[i]);
    return Math.abs(((bearing(from, l[Math.max(1, i - 1)]) - course + 540) % 360) - 180);
  };
  if (off(line) < 75) return line;
  const used = ['suez', 'panama'].filter(n => !closed.includes(n) && line.some(p => apart(p, narrows[n][2]) < 0.6));
  if (!used.length) return line;
  const other = sail(shut(g, [...closed, ...used]), from, to);
  return other && off(other) < 60 && length(other) < length(line) * 3 ? other : line;
}

onmessage = async e => {
  const { id, ships } = e.data;
  if (ships) {
    const out = [];
    try { for (const s of ships) out.push(await room(s)); } catch { }
    postMessage({ id, room: out });
    return;
  }
  let line = null;
  try { line = await route(e.data); } catch { }
  postMessage({ id, line });
};
