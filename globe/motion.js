const rad = Math.PI / 180;
const slide = 1400;
const swing = 900;

export function at(m, now, out) {
  const dt = Math.min(m.limit, Math.max(0, now - m.t)) / 1000;
  const k = m.ot ? Math.exp((m.ot - now) / slide) : 0;
  const x = m.x + m.vx * dt + m.ox * k;
  const y = m.y + m.vy * dt + m.oy * k;
  const z = m.z + m.vz * dt + m.oz * k;
  const l = Math.sqrt(x * x + y * y + z * z);
  out.x = x / l;
  out.y = y / l;
  out.z = z / l;
  return out;
}

const was = { x: 0, y: 0, z: 0 };
const is = { x: 0, y: 0, z: 0 };

export function move(m, lat, lon, rate, course, t, now, limit = m.limit) {
  const seen = m.t !== undefined;
  if (seen) at(m, now, was);
  const la = lat * rad;
  const lo = lon * rad;
  const cl = Math.cos(la), sl = Math.sin(la), co = Math.cos(lo), so = Math.sin(lo);
  m.x = cl * co;
  m.y = cl * so;
  m.z = sl;
  m.vx = m.vy = m.vz = 0;
  if (rate && course !== null) {
    const n = rate * Math.cos(course * rad);
    const e = rate * Math.sin(course * rad);
    m.vx = -n * sl * co - e * so;
    m.vy = e * co - n * sl * so;
    m.vz = n * cl;
  }
  m.t = t;
  m.limit = limit;
  m.ox = m.oy = m.oz = m.ot = 0;
  if (seen) ease(m, now);
}

export function halt(m, limit, now) {
  at(m, now, was);
  m.limit = limit;
  m.ox = m.oy = m.oz = m.ot = 0;
  ease(m, now);
}

function ease(m, now) {
  at(m, now, is);
  const dx = was.x - is.x, dy = was.y - is.y, dz = was.z - is.z;
  const d = dx * dx + dy * dy + dz * dz;
  if (d < 1e-12 || d > 5e-5) return;
  m.ox = dx;
  m.oy = dy;
  m.oz = dz;
  m.ot = now;
}

export function face(m, hdg, now) {
  if (hdg === null || hdg === undefined) return;
  if (m.hdg === undefined || m.hdg === null) { m.hdg = hdg; m.turn = 0; m.turnAt = now; return; }
  const shown = m.hdg + turnLeft(m, now);
  m.turn = ((((shown - hdg + 180) % 360) + 360) % 360) - 180;
  m.turnAt = now;
  m.hdg = hdg;
}

export const turnLeft = (m, now) => (m.turn ? m.turn * Math.exp((m.turnAt - now) / swing) : 0);

export const toLatLon = p => [Math.asin(Math.max(-1, Math.min(1, p.z))) / rad, Math.atan2(p.y, p.x) / rad];

export const decay = { slide, swing };
