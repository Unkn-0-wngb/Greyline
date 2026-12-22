const rad = Math.PI / 180;
const maxZoom = 10;
export const mapFont = 'Bahnschrift, "Segoe UI Variable Text", "Segoe UI", sans-serif';

export function unit(lon, lat) {
  const la = Math.max(-90, Math.min(90, lat)) * rad;
  const lo = lon * rad;
  const c = Math.cos(la);
  return [c * Math.cos(lo), c * Math.sin(lo), Math.sin(la)];
}

function thin(v, minSq) {
  const n = v.length / 3;
  if (n < 12) return v;
  const keep = [0];
  let l = 0;
  for (let i = 1; i < n; i++) {
    const dx = v[i * 3] - v[l * 3], dy = v[i * 3 + 1] - v[l * 3 + 1], dz = v[i * 3 + 2] - v[l * 3 + 2];
    if (dx * dx + dy * dy + dz * dz >= minSq) { keep.push(i); l = i; }
  }
  if (keep.length < 4) return v;
  const out = new Float32Array(keep.length * 3);
  keep.forEach((k, i) => { out[i * 3] = v[k * 3]; out[i * 3 + 1] = v[k * 3 + 1]; out[i * 3 + 2] = v[k * 3 + 2]; });
  return out;
}

function bounds(v) {
  let x = 0, y = 0, z = 0;
  for (let j = 0; j < v.length; j += 3) { x += v[j]; y += v[j + 1]; z += v[j + 2]; }
  const len = Math.hypot(x, y, z);
  if (len < 1e-6) return cap([1, 0, 0], Math.PI);
  x /= len; y /= len; z /= len;
  let low = 1;
  for (let j = 0; j < v.length; j += 3) low = Math.min(low, x * v[j] + y * v[j + 1] + z * v[j + 2]);
  return cap([x, y, z], Math.acos(Math.max(-1, low)));
}

const cap = (c, r) => ({ c, r, cos: Math.cos(r), sin: Math.sin(r) });

function toVectors(flat, scale, delta) {
  const v = new Float32Array((flat.length / 2) * 3);
  let x = 0, y = 0;
  for (let i = 0, j = 0; i < flat.length; i += 2, j += 3) {
    x = delta ? x + flat[i] : flat[i];
    y = delta ? y + flat[i + 1] : flat[i + 1];
    const p = unit(x / scale, y / scale);
    v[j] = p[0]; v[j + 1] = p[1]; v[j + 2] = p[2];
  }
  return v;
}

function ring(v) {
  if (v.length < 400) return { v, parts: null };
  const parts = [];
  for (let i = 0; i < v.length; i += 192) parts.push(bounds(v.subarray(i, i + 195)));
  return { v, parts };
}

const buildPolys = (list, scale, low) => list.map(rings => {
  const vs = rings.map(flat => toVectors(flat, scale));
  return { ...bounds(vs[0]), rings: vs.map(ring), low: low ? vs.map(v => ring(thin(v, low))) : null };
});

function cell(v) {
  const row = Math.floor((Math.asin(v[2]) / rad + 90) / 4);
  const col = Math.floor((Math.atan2(v[1], v[0]) / rad + 180) / 4);
  return row * 100 + (row % 2 ? 99 - col : col);
}

function buildLines(list, scale, delta) {
  const pieces = [];
  for (const flat of list) {
    const v = toVectors(flat, scale, delta);
    for (let i = 0; i < v.length - 3; i += 120) {
      const part = v.subarray(i, i + 123);
      pieces.push([cell(part), part]);
    }
  }
  pieces.sort((a, b) => a[0] - b[0]);
  const out = [];
  for (let i = 0; i < pieces.length;) {
    const from = i;
    let size = 0;
    while (i < pieces.length && size < 900) size += pieces[i++][1].length;
    const v = new Float32Array(size);
    const ends = [];
    size = 0;
    for (const [, part] of pieces.slice(from, i)) {
      v.set(part, size);
      ends.push(size += part.length);
    }
    out.push({ ...bounds(v), v, ends });
  }
  return out;
}

export function sunVector(date) {
  const days = date / 86400000 + 2440587.5 - 2451545;
  const g = ((357.529 + 0.98560028 * days) % 360) * rad;
  const q = (280.459 + 0.98564736 * days) % 360;
  const l = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const e = 23.439 * rad;
  const dec = Math.asin(Math.sin(e) * Math.sin(l));
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l));
  const gmst = (280.46061837 + 360.98564736629 * days) % 360;
  const lon = ((((ra / rad - gmst) % 360) + 540) % 360) - 180;
  return unit(lon, dec / rad);
}

const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export const wrap = d => ((((d + 180) % 360) + 360) % 360) - 180;

export function createGlobe(canvas, top = canvas) {
  const ctx = canvas.getContext('2d');
  const pen = top.getContext('2d');
  const view = { lon: -12, lat: 20, z: 0 };
  const mx = { c: 1, s: 0, cp: 1, sp: 0, R: 1, cx: 0, cy: 0 };
  const used = { map: true, names: true };
  const globe = {
    view, mx, width: 0, height: 0, dpr: 1, satWeight: 0,
    get ctx() { used.map = true; return ctx; },
    get pen() { used.names = true; return pen; },
  };

  let land = [];
  let borders = [];
  const layers = {};
  const get = name => fetch(`./data/${name}.json`).then(r => r.json());
  get('land').then(d => { land = buildPolys(d, 10, 2.5e-5); }).catch(() => {});
  get('borders').then(d => { borders = buildLines(d.l, d.s); }).catch(() => {});

  function want(name, build) {
    if (!layers[name]) {
      layers[name] = { data: null };
      get(name).then(d => { layers[name].data = build(d); }).catch(() => { layers[name] = null; });
    }
    return layers[name].data;
  }

  const places = { countries: [], cities: [], regions: null };
  globe.cities = places.cities;
  get('countries').then(d => {
    places.countries = d.map(([name, lon, lat, area]) => ({ name, v: unit(lon, lat), need: area > 250 ? 1 : area > 40 ? 1.7 : area > 8 ? 2.5 : 3.3, kind: 0, a: 0, on: false }));
  }).catch(() => {});
  get('cities').then(d => {
    places.cities = globe.cities = d.map(([name, lon, lat, pop]) => ({ name, v: unit(lon, lat), pop, need: pop > 5e6 ? 1.7 : pop > 1.5e6 ? 2.4 : pop > 5e5 ? 3.1 : pop > 2e5 ? 3.9 : 4.7, kind: 2, a: 0, on: false }));
  }).catch(() => {});

  globe.radius = () => Math.min(globe.width, globe.height) * 0.46 * 2 ** view.z;

  globe.sync = () => {
    const l = view.lon * rad;
    const p = view.lat * rad;
    mx.c = Math.cos(l);
    mx.s = Math.sin(l);
    mx.cp = Math.cos(p);
    mx.sp = Math.sin(p);
    mx.R = globe.radius();
    mx.cx = globe.width / 2;
    mx.cy = globe.height / 2;
  };

  globe.project = (x, y, z, out) => {
    const a = x * mx.c + y * mx.s;
    out.depth = mx.cp * a + mx.sp * z;
    out.x = mx.cx + mx.R * (y * mx.c - x * mx.s);
    out.y = mx.cy - mx.R * (mx.cp * z - mx.sp * a);
    return out;
  };

  globe.toScreen = (lon, lat) => {
    const p = unit(lon, lat);
    return globe.project(p[0], p[1], p[2], { x: 0, y: 0, depth: 0 });
  };

  globe.fromScreen = (px, py) => {
    const y = (px - mx.cx) / mx.R;
    const z = (mx.cy - py) / mx.R;
    const rest = 1 - y * y - z * z;
    if (rest < 0) return null;
    const x = Math.sqrt(rest);
    const a = x * mx.cp - z * mx.sp;
    return {
      lon: Math.atan2(a * mx.s + y * mx.c, a * mx.c - y * mx.s) / rad,
      lat: Math.asin(Math.max(-1, Math.min(1, x * mx.sp + z * mx.cp))) / rad,
    };
  };

  globe.resize = (w, h, dpr) => {
    globe.width = w;
    globe.height = h;
    globe.dpr = dpr;
    for (const c of [ctx, pen]) c.setTransform(dpr, 0, 0, dpr, 0, 0);
    globe.sync();
  };

  globe.clamp = () => {
    view.z = Math.max(0, Math.min(maxZoom, view.z));
    view.lat = Math.max(-85, Math.min(85, view.lat));
    view.lon = wrap(view.lon);
    globe.sync();
  };

  globe.rotateBy = (dx, dy) => {
    view.lon -= dx / mx.R / rad / Math.max(0.25, Math.cos(view.lat * rad));
    view.lat += dy / mx.R / rad;
    globe.clamp();
  };

  globe.zoomAt = (px, py, dz) => {
    const before = globe.fromScreen(px, py);
    view.z += dz;
    globe.clamp();
    const after = before && globe.fromScreen(px, py);
    if (!after) return;
    view.lon += wrap(before.lon - after.lon);
    view.lat += before.lat - after.lat;
    globe.clamp();
  };

  globe.reach = () => {
    const d = Math.hypot(globe.width, globe.height) / 2;
    return d >= mx.R ? Math.PI / 2 : Math.asin(d / mx.R);
  };

  let sunAt = 0;
  let sunNow = null;
  globe.sunVector = date => {
    if (date) return sunVector(date);
    const t = Date.now();
    if (!sunNow || t - sunAt > 1000) { sunNow = sunVector(t); sunAt = t; }
    return sunNow;
  };

  globe.distance = (a, b) => {
    const p = unit(a[0], a[1]);
    const q = unit(b[0], b[1]);
    return Math.acos(Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2]))) * 6371;
  };

  const claims = [];
  const fits = [];
  globe.hold = (x0, y0, x1, y1) => { claims.push([x0, y0, x1, y1]); };
  globe.claim = (x0, y0, x1, y1) => {
    for (const t of claims) if (x0 < t[2] && x1 > t[0] && y0 < t[3] && y1 > t[1]) return false;
    claims.push([x0, y0, x1, y1]);
    return true;
  };
  globe.fit = (rank, f) => {
    fits.push([rank, f]);
    fits.sort((a, b) => a[0] - b[0]);
  };
  globe.mark = () => ({ z: view.z, lon: view.lon, lat: view.lat });
  globe.moved = m => Math.abs(view.z - m.z) > 0.2 || Math.hypot(wrap(view.lon - m.lon) * Math.cos(view.lat * rad), view.lat - m.lat) * rad * mx.R > 100;

  let room = 0;
  let X, Y, Z;
  function ringPath({ v, parts }) {
    const { R, cx, cy } = mx;
    const total = v.length / 3;
    if (total > room) {
      room = total * 2;
      X = new Float32Array(room);
      Y = new Float32Array(room);
      Z = new Float32Array(room);
    }
    let n = 0;
    let start = -1;
    let hidden = false;
    const step = parts ? 64 : total;
    for (let from = 0, k = 0; from < total; from += step, k++) {
      const to = !parts || near(parts[k]) ? Math.min(total, from + step) : from + 1;
      for (let i = from; i < to; i++) {
        const j = i * 3;
        const a = v[j] * mx.c + v[j + 1] * mx.s;
        X[n] = mx.cp * a + mx.sp * v[j + 2];
        Y[n] = v[j + 1] * mx.c - v[j] * mx.s;
        Z[n] = mx.cp * v[j + 2] - mx.sp * a;
        if (X[n] >= 0) { if (start < 0) start = n; } else hidden = true;
        n++;
      }
    }
    if (start < 0) return;

    let lx = cx + R * Y[start], ly = cy - R * Z[start];
    ctx.moveTo(lx, ly);
    const go = i => {
      const x = cx + R * Y[i], y = cy - R * Z[i];
      if ((x - lx) ** 2 + (y - ly) ** 2 < 0.5) return;
      ctx.lineTo(x, y);
      lx = x;
      ly = y;
    };
    if (!hidden) {
      for (let i = 1; i < n; i++) go(i);
      ctx.closePath();
      return;
    }

    let exit = null;
    for (let k = 0; k < n; k++) {
      const i = (start + k) % n;
      const j = (start + k + 1) % n;
      const vi = X[i] >= 0;
      const vj = X[j] >= 0;
      if (vi && vj) go(j);
      if (vi === vj) continue;
      const t = X[i] / (X[i] - X[j]);
      const at = Math.atan2(Z[i] + t * (Z[j] - Z[i]), Y[i] + t * (Y[j] - Y[i]));
      if (vi) {
        ctx.lineTo(cx + R * Math.cos(at), cy - R * Math.sin(at));
        exit = at;
        continue;
      }
      if (exit !== null) {
        let da = at - exit;
        if (da > Math.PI) da -= 2 * Math.PI; else if (da < -Math.PI) da += 2 * Math.PI;
        const steps = Math.max(1, Math.ceil(Math.abs(da) / 0.08));
        for (let s = 1; s <= steps; s++) {
          const a = exit + (da * s) / steps;
          ctx.lineTo(cx + R * Math.cos(a), cy - R * Math.sin(a));
        }
      }
      lx = cx + R * Y[j];
      ly = cy - R * Z[j];
      ctx.lineTo(lx, ly);
    }
    ctx.closePath();
  }

  let centre = [1, 0, 0];
  let reach = 1;
  let reachCos = 0;
  let reachSin = 1;
  const near = ({ c, r, cos, sin }) => r + reach >= Math.PI || centre[0] * c[0] + centre[1] * c[1] + centre[2] * c[2] >= cos * reachCos - sin * reachSin;

  function fillLand(list) {
    ctx.beginPath();
    for (const poly of list) {
      if (poly.r * mx.R < 0.8 || !near(poly)) continue;
      for (const ring of mx.R < 700 && poly.low ? poly.low : poly.rings) ringPath(ring);
    }
    ctx.fill('evenodd');
    ctx.stroke();
  }

  function strokeLines(list) {
    const { R, cx, cy } = mx;
    ctx.beginPath();
    for (const area of list) {
      if (!near(area)) continue;
      const { v, ends } = area;
      let j = 0;
      for (const end of ends) {
        let pen = false;
        let lx = 0, ly = 0;
        for (; j < end; j += 3) {
          const a = v[j] * mx.c + v[j + 1] * mx.s;
          if (mx.cp * a + mx.sp * v[j + 2] < 0) { pen = false; continue; }
          const x = cx + R * (v[j + 1] * mx.c - v[j] * mx.s);
          const y = cy - R * (mx.cp * v[j + 2] - mx.sp * a);
          if (!pen) ctx.moveTo(x, y);
          else if (j + 3 < end && (x - lx) ** 2 + (y - ly) ** 2 < 2) continue;
          else ctx.lineTo(x, y);
          lx = x;
          ly = y;
          pen = true;
        }
      }
    }
    ctx.stroke();
  }

  const graticules = {};
  function graticule(step) {
    if (graticules[step]) return graticules[step];
    const list = [];
    const s = step >= 15 ? 4 : 2;
    for (let lon = -180; lon < 180; lon += step) {
      const flat = [];
      for (let lat = -88; lat <= 88; lat += s) flat.push(lon, lat);
      list.push(flat);
    }
    for (let lat = -90 + step; lat < 90; lat += step) {
      for (let from = -180; from < 180; from += 60) {
        const flat = [];
        for (let lon = from; lon <= from + 60; lon += s) flat.push(lon, lat);
        list.push(flat);
      }
    }
    return graticules[step] = buildLines(list, 1);
  }

  function drawNight() {
    const { R, cx, cy } = mx;
    const s = globe.sunVector();
    const f = s[0] * mx.c + s[1] * mx.s;
    const sx = mx.cp * f + mx.sp * s[2];
    const sy = s[1] * mx.c - s[0] * mx.s;
    const sz = mx.cp * s[2] - mx.sp * f;
    const total = 0.46 - 0.24 * smooth(0.8, 3.2, view.z);
    if (R > 2600) {
      ctx.fillStyle = `rgba(2,5,12,${smooth(0.12, -0.14, sx) * total})`;
      ctx.fillRect(0, 0, globe.width, globe.height);
      return;
    }
    const h = Math.hypot(sy, sz) || 1e-6;
    ctx.fillStyle = `rgba(2,5,12,${1 - (1 - total) ** (1 / 12)})`;
    for (let i = 0; i < 12; i++) {
      const d = 0.12 - i * 0.022;
      const r = Math.sqrt(1 - d * d);
      const k = (-d * sx) / (r * h);
      ctx.beginPath();
      if (Math.abs(k) >= 1) {
        if (sx > d) continue;
        ctx.arc(cx, cy, R, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      const from = Math.asin(k);
      const to = Math.PI - from;
      let y = 0, z = 0, first = 0;
      for (let j = 0; j <= 40; j++) {
        const t = from + ((to - from) * j) / 40;
        const a = r * Math.cos(t), b = r * Math.sin(t);
        y = d * sy - (a * sz) / h - (b * sx * sy) / h;
        z = d * sz + (a * sy) / h - (b * sx * sz) / h;
        if (j) ctx.lineTo(cx + R * y, cy - R * z);
        else { ctx.moveTo(cx + R * y, cy - R * z); first = Math.atan2(z, y); }
      }
      const end = Math.atan2(z, y);
      let da = first - end;
      if (da < 0) da += 2 * Math.PI;
      if (Math.cos(end + da / 2) * sy + Math.sin(end + da / 2) * sz > 0) da -= 2 * Math.PI;
      const steps = Math.ceil(Math.abs(da) / 0.06);
      for (let j = 1; j <= steps; j++) ctx.lineTo(cx + R * Math.cos(end + (da * j) / steps), cy - R * Math.sin(end + (da * j) / steps));
      ctx.closePath();
      ctx.fill();
    }
  }

  const tiers = d => d.t.map(t => buildLines(t, d.s, true));

  function drawDetail(z) {
    const urban = z > 4.2 ? want('urban', d => buildPolys(d.p, d.s)) : null;
    if (urban && z > 4.4) {
      ctx.fillStyle = 'rgba(150,172,204,0.17)';
      ctx.strokeStyle = 'transparent';
      fillLand(urban);
    }
    const lakes = z > 2 ? want('lakes', d => buildPolys(d.p, d.s)) : null;
    if (lakes) {
      ctx.fillStyle = '#101a28';
      ctx.strokeStyle = 'rgba(110,145,190,0.4)';
      ctx.lineWidth = 0.7;
      fillLand(lakes);
    }
    const rivers = z > 2.6 ? want('rivers', tiers) : null;
    if (rivers) {
      ctx.strokeStyle = 'rgba(84,124,178,0.55)';
      ctx.lineWidth = z > 5 ? 1.2 : 0.8;
      strokeLines(rivers[0]);
      if (z > 4.2) {
        ctx.strokeStyle = 'rgba(84,124,178,0.36)';
        ctx.lineWidth = 0.7;
        strokeLines(rivers[1]);
      }
    }
    const rails = z > 3.8 ? want('rails', tiers) : null;
    if (rails) {
      ctx.strokeStyle = 'rgba(150,176,206,0.5)';
      ctx.lineWidth = z > 5.5 ? 1.3 : 0.9;
      ctx.setLineDash([5, 3]);
      strokeLines(rails[0]);
      if (z > 5) {
        ctx.lineWidth = 0.8;
        ctx.strokeStyle = 'rgba(150,176,206,0.32)';
        strokeLines(rails[1]);
      }
      ctx.setLineDash([]);
    }
    const roads = z > 3.4 ? want('roads', tiers) : null;
    if (!roads) return;
    if (z > 6) {
      ctx.strokeStyle = 'rgba(176,190,208,0.28)';
      ctx.lineWidth = 0.7;
      strokeLines(roads[2]);
    }
    if (z > 4.6) {
      ctx.strokeStyle = 'rgba(196,206,220,0.4)';
      ctx.lineWidth = z > 6 ? 1 : 0.8;
      strokeLines(roads[1]);
    }
    ctx.strokeStyle = z > 5 ? 'rgba(255,200,122,0.72)' : 'rgba(255,200,122,0.45)';
    ctx.lineWidth = z > 5.5 ? 1.6 : z > 4.4 ? 1.2 : 0.9;
    strokeLines(roads[0]);
  }

  const styles = [
    { font: `350 13px ${mapFont}`, stretch: 'semi-condensed', space: '0.6px', fill: '236,243,251', h: 15 },
    { font: `350 11.5px ${mapFont}`, stretch: 'semi-condensed', space: '0.5px', fill: '196,210,226', h: 13 },
    { font: `400 12px ${mapFont}`, stretch: 'semi-condensed', space: '0px', fill: '228,236,245', h: 13 },
  ];
  const use = s => {
    pen.font = s.font;
    pen.fontStretch = s.stretch;
    pen.letterSpacing = s.space;
  };

  const live = new Set();
  const spot = { x: 0, y: 0, depth: 0 };
  let laidAt = 0;

  globe.fit(1, (now, z) => {
    for (const l of live) l.on = false;
    let n = 0;
    const run = (list, style, test, limit, max) => {
      use(style);
      for (const l of list) {
        if (!test(l)) continue;
        globe.project(l.v[0], l.v[1], l.v[2], spot);
        if (spot.depth < limit || spot.x < -30 || spot.x > globe.width + 30 || spot.y < -10 || spot.y > globe.height + 10) continue;
        if (!l.w) l.w = pen.measureText(l.name).width;
        const x = spot.x + (l.kind === 2 ? 2 : -l.w / 2 - 4);
        if (!globe.claim(x, spot.y - style.h / 2 - 2, x + l.w + 9, spot.y + style.h / 2 + 2)) continue;
        l.on = true;
        live.add(l);
        if (++n > max) break;
      }
    };
    if (z > 1 && z < 4.6) run(places.countries, styles[0], l => z >= l.need, 0.25, 60);
    if (z > 3) {
      if (!places.regions) places.regions = want('regions', d => d.map(([name, lon, lat, min]) => ({ name, v: unit(lon, lat), need: Math.max(3.2, min - 2.8), kind: 1, a: 0, on: false })));
      if (places.regions) run(places.regions, styles[1], l => z >= l.need, 0.2, 90);
    }
    if (z > 1.6) run(places.cities, styles[2], l => z >= l.need, 0.1, 150);
    pen.letterSpacing = '0px';
    pen.fontStretch = 'normal';
  });

  function layLabels(now, z) {
    if (now - laidAt < 160) return;
    laidAt = now;
    claims.length = 0;
    for (const [, f] of fits) f(now, z);
  }

  globe.drawLabels = (now, dt) => {
    const z = view.z;
    layLabels(now, z);
    if (!live.size) return;
    used.names = true;
    const ease = Math.min(1, dt * 7);
    pen.textBaseline = 'middle';
    pen.lineJoin = 'round';
    pen.lineWidth = 3;
    for (let k = 0; k < 3; k++) {
      use(styles[k]);
      for (const l of live) {
        if (l.kind !== k) continue;
        l.a += ((l.on && z >= 0.9 ? 1 : 0) - l.a) * ease;
        if (l.a < 0.02) { if (!l.on || z < 0.9) { l.a = 0; live.delete(l); } continue; }
        globe.project(l.v[0], l.v[1], l.v[2], spot);
        if (spot.depth < 0.05) continue;
        const a = l.a * Math.min(1, (spot.depth - 0.05) * 5);
        const x = k === 2 ? spot.x + 6 : spot.x - l.w / 2;
        pen.strokeStyle = `rgba(3,7,13,${0.72 * a})`;
        pen.strokeText(l.name, x, spot.y);
        pen.fillStyle = `rgba(${styles[k].fill},${(k === 1 ? 0.8 : 0.94) * a})`;
        pen.fillText(l.name, x, spot.y);
        if (k === 2) {
          pen.beginPath();
          pen.arc(spot.x, spot.y, 1.7, 0, Math.PI * 2);
          pen.fill();
        }
      }
    }
    pen.letterSpacing = '0px';
    pen.fontStretch = 'normal';
  };

  globe.draw = () => {
    const { width: w, height: h, satWeight: sat } = globe;
    const z = view.z;
    if (used.map) ctx.clearRect(0, 0, w, h);
    if (used.names) pen.clearRect(0, 0, w, h);
    used.map = sat < 1 || z > 1.1;
    used.names = false;
    centre = unit(view.lon, view.lat);
    reach = globe.reach() + 0.02;
    reachCos = Math.cos(reach);
    reachSin = Math.sin(reach);
    if (z > 3 && sat < 1) want('land10', d => buildPolys(d.p, d.s));

    if (sat < 1) {
      ctx.save();
      ctx.globalAlpha = 1 - sat;
      ctx.beginPath();
      ctx.arc(mx.cx, mx.cy, mx.R, 0, Math.PI * 2);
      if (mx.R < 4000) ctx.clip();
      if (z < 5) {
        ctx.lineWidth = 0.6;
        ctx.strokeStyle = 'rgba(160,190,225,0.075)';
        strokeLines(graticule(z < 1.2 ? 30 : z < 2.4 ? 15 : z < 3.6 ? 5 : 1));
      }
      ctx.fillStyle = '#25344a';
      ctx.strokeStyle = '#627d9f';
      ctx.lineWidth = 0.8;
      fillLand((z > 3 && layers.land10?.data) || land);
      drawDetail(z);
      ctx.restore();
    }

    if (z > 1.1 && borders.length) {
      const a = Math.min(1, (z - 1.1) * 2);
      ctx.strokeStyle = `rgba(214,228,245,${(z > 3 ? 0.42 : 0.3) * a})`;
      ctx.lineWidth = z > 3 ? 1 : 0.8;
      strokeLines(borders);
    }
    const states = z > 2.6 ? want('states', d => buildLines(d.l, d.s, true)) : null;
    if (states) {
      ctx.strokeStyle = `rgba(200,216,236,${(sat < 0.5 ? 0.26 : 0.17) * Math.min(1, (z - 2.6) * 2)})`;
      ctx.lineWidth = 0.7;
      strokeLines(states);
    }

    if (sat < 1) {
      ctx.save();
      ctx.globalAlpha = 1 - sat;
      drawNight();
      ctx.restore();
    }
  };

  return globe;
}
