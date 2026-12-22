import { prefs } from './util.js';
import { unit, mapFont } from './globe.js';

const spot = { x: 0, y: 0, depth: 0 };
const dark = 'rgba(3,7,13,';

export const between = (a, b) => 2 * Math.asin(Math.min(1, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 2));

export function arc(a, b, lift = 0) {
  const om = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
  if (om < 1e-4) return [a, b];
  const n = Math.max(8, Math.min(140, Math.round(om / 0.025)));
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const k = (1 + lift * om * 4 * t * (1 - t)) / Math.sin(om);
    const p = Math.sin((1 - t) * om) * k, q = Math.sin(t * om) * k;
    out.push([p * a[0] + q * b[0], p * a[1] + q * b[1], p * a[2] + q * b[2]]);
  }
  return out;
}

const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const size = a => Math.hypot(a[0], a[1], a[2]);
const onto = a => { const l = size(a); return [a[0] / l, a[1] / l, a[2] / l]; };
const turnOf = (a, b) => Math.acos(Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (size(a) * size(b) || 1))));

function bend(o, a, b, c) {
  const d = minus(b, a), l = size(d);
  if (l < 1e-5) return [];
  const before = o && minus(a, o), after = c && minus(c, b);
  const lo = before ? size(before) : 0, lc = after ? size(after) : 0;
  const turn = Math.max(lo ? turnOf(before, d) : 0, lc ? turnOf(d, after) : 0);
  if (turn < 0.06) return [];
  const p = lo ? d.map((x, i) => (before[i] / lo - (b[i] - o[i]) / (lo + l) + x / l) * l) : d;
  const q = lc ? d.map((x, i) => (x / l - (c[i] - a[i]) / (l + lc) + after[i] / lc) * l) : d;
  const n = Math.min(6, Math.ceil(turn / 0.12));
  return Array.from({ length: n }, (_, k) => {
    const t = (k + 1) / (n + 1), tt = t * t, ttt = tt * t;
    return onto(a.map((x, i) => (2 * ttt - 3 * tt + 1) * x + (ttt - 2 * tt + t) * p[i] + (3 * tt - 2 * ttt) * b[i] + (ttt - tt) * q[i]));
  });
}

export function join(rows) {
  const path = { v: [], len: [], hue: [], gap: [] };
  const add = (v, r) => {
    const n = path.v.length;
    path.len.push(n ? path.len[n - 1] + between(path.v[n - 1], v) : 0);
    path.v.push(v);
    path.hue.push(r.hue || 0);
    path.gap.push(!!r.gap);
  };
  rows.forEach((r, i) => {
    const p = rows[i - 1];
    if (p && (r.gap || between(p.v, r.v) > 0.03)) for (const v of arc(p.v, r.v).slice(1, -1)) add(v, r);
    else if (p) for (const v of bend(p.gap ? null : rows[i - 2]?.v, p.v, r.v, rows[i + 1]?.gap ? null : rows[i + 1]?.v)) add(v, r);
    add(r.v, r);
  });
  return path;
}

export function along(path, d) {
  const { v, len } = path;
  let a = 0, b = len.length - 1;
  if (d <= len[0]) return v[0];
  if (d >= len[b]) return v[b];
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (len[m] <= d) a = m; else b = m;
  }
  const t = (d - len[a]) / (len[b] - len[a] || 1);
  return onto([0, 1, 2].map(i => v[a][i] + (v[b][i] - v[a][i]) * t));
}

function facing(p, deg) {
  const [x, y, z] = p;
  const c = Math.hypot(x, y) || 1e-9;
  const n = Math.cos((deg * Math.PI) / 180), e = Math.sin((deg * Math.PI) / 180);
  return [(-z * x * n) / c - (y * e) / c, (-z * y * n) / c + (x * e) / c, c * n];
}

const step = (p, dir, d) => onto(p.map((x, i) => x * Math.cos(d) + dir[i] * Math.sin(d)));

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dotOf = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const toward = (p, to) => { const d = dotOf(p, to); return onto(to.map((x, i) => x - p[i] * d)); };

export function course(from, heading, to) {
  const om = between(from, to);
  const rows = [from];
  let p = from;
  if (heading !== null && heading !== undefined && om > 1e-4) {
    let dir = facing(from, heading);
    const off = turnOf(dir, toward(from, to)) || 1e-6;
    const r = Math.max(4e-4, Math.min(0.08, 0.028 / off, (om * 0.25) / off));
    const d = r * Math.min(0.12, off / 8);
    for (let k = 0; k < 90; k++) {
      const want = toward(p, to);
      const left = turnOf(dir, want);
      if (left < 0.02) break;
      const turn = Math.min(left, d / r) * (dotOf(cross(dir, want), p) < 0 ? -1 : 1);
      const over = cross(p, dir);
      dir = dir.map((x, i) => x * Math.cos(turn) + over[i] * Math.sin(turn));
      const next = step(p, dir, d);
      dir = onto(dir.map((x, i) => x * Math.cos(d) - p[i] * Math.sin(d)));
      rows.push(p = next);
    }
  }
  return join([...rows, ...arc(p, to).slice(1)].map(v => ({ v })));
}

export const onward = (from, heading, far) => {
  const dir = facing(from, heading);
  return join(Array.from({ length: 9 }, (_, k) => ({ v: step(from, dir, (far * k) / 8) })));
};

export function ringAround(p, far, n = 72) {
  const side = facing(p, 90), up = facing(p, 0);
  return Array.from({ length: n + 1 }, (_, k) => {
    const t = (k / n) * 2 * Math.PI;
    return step(p, side.map((x, i) => x * Math.cos(t) + up[i] * Math.sin(t)), far);
  });
}

let xs = new Float32Array(4096), ys = new Float32Array(4096), run = new Float32Array(4096);
let item = new Int32Array(4096), side = new Uint8Array(4096);
let count = 0;

function push(x, y, i, s, l) {
  if (count === xs.length) {
    const grow = (a, T) => { const b = new T(a.length * 2); b.set(a); return b; };
    xs = grow(xs, Float32Array);
    ys = grow(ys, Float32Array);
    run = grow(run, Float32Array);
    item = grow(item, Int32Array);
    side = grow(side, Uint8Array);
  }
  xs[count] = x;
  ys[count] = y;
  item[count] = i;
  side[count] = s;
  run[count++] = l;
}

function lay(globe, v, { head, tip, start = 0, raised = false }) {
  const { mx: { cx, cy, R }, width, height } = globe;
  const first = head ? start - 1 : start;
  const last = v.length - (tip ? 0 : 1);
  const behind = (x, y, d) => d < 0 && (!raised || Math.hypot(x - cx, y - cy) < R);
  const edge = (x, y, d, hx, hy, hd) => {
    let a = 0, b = 1;
    for (let k = 0; k < 9; k++) {
      const t = (a + b) / 2;
      if (behind(x + (hx - x) * t, y + (hy - y) * t, d + (hd - d) * t)) b = t; else a = t;
    }
    return a;
  };
  let px = 0, py = 0, pd = 0, gone = true, joined = false, l = 0;
  count = 0;
  for (let i = first; i <= last; i++) {
    const p = i < start ? head : i < v.length ? v[i] : tip;
    globe.project(p[0], p[1], p[2], spot);
    const { x, y, depth: d } = spot;
    const hid = behind(x, y, d);
    if (i > first) {
      const far = Math.hypot(x - px, y - py);
      if (far < 1.2 && i < last && hid === gone) continue;
      const out = (x < -60 && px < -60) || (y < -60 && py < -60) || (x > width + 60 && px > width + 60) || (y > height + 60 && py > height + 60);
      if (out || (hid && gone)) joined = false;
      else {
        const a = gone ? 1 - edge(x, y, d, px, py, pd) : 0;
        const b = hid ? edge(px, py, pd, x, y, d) : 1;
        if (!joined) push(px + (x - px) * a, py + (y - py) * a, i, 0, l + far * a);
        push(px + (x - px) * b, py + (y - py) * b, i, d + pd < 0 ? 2 : 1, l + far * b);
        joined = !hid;
      }
      l += far;
    }
    px = x;
    py = y;
    pd = d;
    gone = hid;
  }
}

function pieces(ctx, key, set) {
  let now = -1;
  for (let k = 1; k < count; k++) {
    const q = side[k] ? key(item[k], side[k]) : -1;
    if (q !== now) {
      if (now >= 0) ctx.stroke();
      now = q;
      if (q < 0) continue;
      const dx = xs[k] - xs[k - 1], dy = ys[k] - ys[k - 1];
      const back = side[k - 1] ? 0.25 / (Math.hypot(dx, dy) || 1) : 0;
      ctx.beginPath();
      ctx.moveTo(xs[k - 1] - dx * back, ys[k - 1] - dy * back);
      ctx.lineDashOffset = run[k - 1];
      set(q);
    }
    if (q >= 0) ctx.lineTo(xs[k], ys[k]);
  }
  if (now >= 0) ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
  ctx.globalAlpha = 1;
}

const dots = [0.5, 6];
const dashes = [5, 7];

export function drawWake(globe, path, tip, colours, raised) {
  const { v, len, hue, gap } = path;
  if (!v.length) return;
  lay(globe, v, { tip, raised });
  if (count < 2) return;
  const { ctx } = globe;
  const total = len.at(-1) + between(v.at(-1), tip) || 1;
  const done = (i, n) => Math.min(n - 1, Math.floor(((i < len.length ? len[i] : total) / total) * n));
  const shade = s => (s === 2 ? 0.45 : 1);
  ctx.lineJoin = 'round';
  pieces(ctx, (i, s) => done(i, 5) * 4 + (s === 2 ? 2 : 0) + (gap[i] ? 1 : 0), q => {
    const f = (q >> 2) / 4;
    ctx.globalAlpha = (0.3 + 0.28 * f) * shade(q & 2 || 1);
    ctx.strokeStyle = '#03070d';
    ctx.lineCap = q & 1 ? 'round' : 'butt';
    ctx.lineWidth = 3.4 + 1.4 * f;
    ctx.setLineDash(q & 1 ? dots : []);
  });
  pieces(ctx, (i, s) => (((hue[i] ?? hue.at(-1) ?? 0) * 32 + done(i, 28)) << 2) + (s === 2 ? 2 : 0) + (gap[i] ? 1 : 0), q => {
    const f = ((q >> 2) % 32) / 27;
    ctx.globalAlpha = (q & 1 ? 0.6 : 0.42 + 0.58 * f) * shade(q & 2 || 1);
    ctx.strokeStyle = colours[q >> 7] ?? colours[0];
    ctx.lineCap = q & 1 ? 'round' : 'butt';
    ctx.lineWidth = q & 1 ? 1.7 : 1.5 + 1.1 * f * f;
    ctx.setLineDash(q & 1 ? dots : []);
  });
}

export function drawAhead(globe, path, colour, { head, start = 1, raised, dotted, fades, strength = 1 } = {}) {
  lay(globe, path.v, { head, start: head ? start : 0, raised });
  if (count < 2) return;
  const { ctx } = globe;
  const tail = i => (fades ? Math.max(0, Math.min(7, Math.floor(((i / path.v.length) * 2 - 1) * 8))) : 0);
  ctx.lineJoin = ctx.lineCap = 'round';
  for (const [ink, width, alpha] of [['#03070d', 3.6, 0.5], [colour, 1.6, 0.9]]) {
    pieces(ctx, (i, s) => tail(i) * 4 + s, q => {
      ctx.setLineDash(dotted ? dots : dashes);
      ctx.strokeStyle = ink;
      ctx.lineWidth = width;
      ctx.globalAlpha = alpha * strength * (q % 4 === 2 ? 0.4 : 1) * (1 - (q >> 2) / 8);
    });
  }
}

export function drawThin(globe, v, colour, alpha, raised) {
  lay(globe, v, { raised });
  const { ctx } = globe;
  ctx.lineJoin = 'round';
  pieces(ctx, (i, s) => s, q => {
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1;
    ctx.globalAlpha = alpha * (q === 2 ? 0.4 : 1);
  });
}

export function label(ctx, text, x, y, fill, font) {
  ctx.font = font;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(3,7,13,0.72)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

export function hold(globe, p) {
  if (!p) return;
  const v = unit(p.lon, p.lat);
  globe.project(v[0], v[1], v[2], spot);
  if (spot.depth < 0.03) return;
  const { pen } = globe;
  pen.font = `600 semi-condensed 14px ${mapFont}`;
  let w = p.code ? pen.measureText(p.code).width : 0;
  pen.font = `400 semi-condensed 12px ${mapFont}`;
  w = Math.max(w, pen.measureText(p.name || '').width);
  globe.hold(spot.x - 8, spot.y - (p.code ? 16 : 9), spot.x + 16 + w, spot.y + (p.code ? 16 : 9));
}

export function drawEnd(globe, p, colour) {
  if (!p) return;
  const { ctx, pen } = globe;
  const v = unit(p.lon, p.lat);
  globe.project(v[0], v[1], v[2], spot);
  if (spot.depth < 0.03) return;
  ctx.fillStyle = dark + '0.75)';
  ctx.beginPath();
  ctx.arc(spot.x, spot.y, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = colour;
  ctx.lineWidth = 2;
  ctx.stroke();
  if (p.code) label(pen, p.code, spot.x + 12, spot.y - 7, '#fff', `600 semi-condensed 14px ${mapFont}`);
  label(pen, p.name || '', spot.x + 12, spot.y + (p.code ? 8 : 0), 'rgba(214,226,240,0.95)', `400 semi-condensed 12px ${mapFont}`);
}

const minute = 60000;
const every = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440, 2880, 7200].map(m => m * minute);
const hours = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
const hours12 = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true });
const days = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric' });
export const clock = t => (prefs.h12 ? hours12 : hours).format(t);
const dates = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short' });

export function when(t) {
  const off = (new Date(t).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000;
  if (off < 0.5) return `at ${clock(t)}`;
  return off < 6.5 ? `${weekday.format(t)} at ${clock(t)}` : dates.format(t);
}

const timeFont = `400 semi-condensed 11.5px ${mapFont}`;
const stamps = new Map();
const stamp = t => {
  if (stamps.size > 400) stamps.clear();
  if (!stamps.has(t)) stamps.set(t, new Date(t).getHours() || new Date(t).getMinutes() ? clock(t) : days.format(t));
  return stamps.get(t);
};

export function createTimes(globe, fill, room) {
  const live = new Map();
  const next = { x: 0, y: 0, depth: 0 };
  let job = null;

  function place(t, m) {
    const p = job.at(t), q = job.at(t + m.gap * 0.02);
    globe.project(p[0], p[1], p[2], spot);
    globe.project(q[0], q[1], q[2], next);
    const l = Math.hypot(next.x - spot.x, next.y - spot.y) || 1;
    let nx = (spot.y - next.y) / l, ny = (next.x - spot.x) / l;
    if (nx < -0.2 || (nx < 0.2 && ny > 0)) { nx = -nx; ny = -ny; }
    const off = 8 + Math.abs(nx) * m.w * 0.5 + Math.abs(ny) * 6;
    m.x = spot.x;
    m.y = spot.y;
    m.tx = spot.x + nx * off;
    m.ty = spot.y + ny * off;
    m.near = spot.depth;
  }

  globe.fit(0.5, () => {
    for (const m of live.values()) m.on = false;
    if (!job) return;
    const { pen, mx, width, height } = globe;
    const gap = every.find(g => g * job.pace * mx.R > room) ?? every.at(-1);
    const midnight = new Date().setHours(0, 0, 0, 0);
    pen.font = timeFont;
    let t = midnight + Math.ceil((Date.now() + gap * 0.25 - midnight) / gap) * gap;
    for (let k = 0; k < 1500 && t < job.end - gap * 0.2; k++, t += gap) {
      const text = stamp(t);
      const m = live.get(t) || { a: 0 };
      m.gap = gap;
      m.text = text;
      m.w = pen.measureText(text).width;
      place(t, m);
      if (m.near < 0.08 || m.x < 0 || m.y < 0 || m.x > width || m.y > height) continue;
      if (!globe.claim(m.tx - m.w / 2 - 3, m.ty - 8, m.tx + m.w / 2 + 3, m.ty + 8)) continue;
      m.on = true;
      live.set(t, m);
    }
  });

  return {
    lay(next) { job = next; },
    draw(dt) {
      if (!live.size) return;
      const { ctx, pen } = globe;
      const now = Date.now();
      const ease = Math.min(1, dt * 7);
      for (const [t, m] of live) {
        m.a += ((m.on ? 1 : 0) - m.a) * ease;
        if (!job || t < now || (m.a < 0.02 && !m.on)) { live.delete(t); continue; }
        place(t, m);
        if (m.near < 0.04) continue;
        ctx.globalAlpha = pen.globalAlpha = m.a;
        ctx.beginPath();
        ctx.arc(m.x, m.y, 2.7, 0, Math.PI * 2);
        ctx.fillStyle = fill;
        ctx.strokeStyle = dark + '0.8)';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.fill();
        pen.textAlign = 'center';
        label(pen, m.text, m.tx, m.ty, fill, timeFont);
        pen.textAlign = 'start';
      }
      ctx.globalAlpha = pen.globalAlpha = 1;
    },
  };
}
