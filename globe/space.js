import { prefs } from './util.js';
import { glyphs, tint } from './marks.js';
import { between, clock, createTimes, drawAhead, drawThin, drawWake, label, ringAround } from './routes.js';
import { mapFont, sunVector } from './globe.js';
import { onPicture, shot, spaceCams } from './spacecams.js';
import { tones } from './glyphs.js';
import { clamp, degrees, json, num, proxy, rad, recall, remember, span, wait } from './util.js';

const MU = 398600.4418;
const RE = 6378.137;
const J2 = 1.08263e-3;
const day = 86400000;
const fresh = 8 * 3600000;

const groups = [['stations'], ['visual', 'bright'], ['gps-ops', 'gps'], ['weather', 'weather'], ['geo', 'geo']];
const kinds = {
  station: { name: 'Space station', tone: '#efe6ff' },
  bright: { name: 'Visible to the eye', tone: '#b9a2ff' },
  gps: { name: 'Navigation', tone: '#a596ff' },
  weather: { name: 'Weather', tone: '#c3b5ff' },
  geo: { name: 'Geostationary', tone: '#9d86f0' },
  other: { name: 'Satellite', tone: '#ab93f7' },
};
for (const k of Object.values(kinds)) k.ink = tint(k.tone);
const camInk = tint(tones.cam);

function prepare(o, kind) {
  const n = (o.MEAN_MOTION * 2 * Math.PI) / 86400;
  if (!(n > 0)) return null;
  const a = Math.cbrt(MU / (n * n));
  const e = o.ECCENTRICITY;
  const i = o.INCLINATION * rad;
  const p = a * (1 - e * e);
  const k = 1.5 * J2 * (RE / p) ** 2 * n;
  return {
    name: o.OBJECT_NAME,
    id: o.NORAD_CAT_ID,
    cam: spaceCams.get(o.NORAD_CAT_ID),
    kind,
    epoch: Date.parse(/Z$/.test(o.EPOCH) ? o.EPOCH : o.EPOCH + 'Z'),
    n, a, e, i,
    raan: o.RA_OF_ASC_NODE * rad,
    w: o.ARG_OF_PERICENTER * rad,
    m: o.MEAN_ANOMALY * rad,
    dRaan: -k * Math.cos(i),
    dW: k * (2 - 2.5 * Math.sin(i) ** 2),
    dM: k * Math.sqrt(1 - e * e) * (1 - 1.5 * Math.sin(i) ** 2),
    limit: 60000,
  };
}

function fromTle(t) {
  const a = t.tle1, b = t.tle2;
  const yy = +a.slice(18, 20);
  const epoch = Date.UTC(yy < 57 ? 2000 + yy : 1900 + yy, 0, 1) + (parseFloat(a.slice(20, 32)) - 1) * day;
  return {
    OBJECT_NAME: t.tle0.replace(/^0 /, '').trim(),
    NORAD_CAT_ID: t.norad_cat_id,
    EPOCH: new Date(epoch).toISOString(),
    INCLINATION: parseFloat(b.slice(8, 16)),
    RA_OF_ASC_NODE: parseFloat(b.slice(17, 25)),
    ECCENTRICITY: parseFloat('0.' + b.slice(26, 33)),
    ARG_OF_PERICENTER: parseFloat(b.slice(34, 42)),
    MEAN_ANOMALY: parseFloat(b.slice(43, 51)),
    MEAN_MOTION: parseFloat(b.slice(52, 63)),
  };
}

const keep = ['OBJECT_NAME', 'NORAD_CAT_ID', 'EPOCH', 'MEAN_MOTION', 'ECCENTRICITY', 'INCLINATION', 'RA_OF_ASC_NODE', 'ARG_OF_PERICENTER', 'MEAN_ANOMALY'];
const slim = o => Object.fromEntries(keep.map(k => [k, o[k]]));

function sort(o) {
  const n = o.OBJECT_NAME;
  if (/^(ISS|CSS) [([]/.test(n)) return 'station';
  if (o.MEAN_MOTION > 0.95 && o.MEAN_MOTION < 1.05) return 'geo';
  if (/NOAA|METEOR|METOP|FENGYUN|GOES|SUOMI|JPSS/.test(n)) return 'weather';
  if (/NAVSTAR|GPS|GALILEO|GLONASS|BEIDOU/.test(n)) return 'gps';
  return 'other';
}

function turn(ms) {
  const d = ms / day + 2440587.5 - 2451545;
  return ((280.46061837 + 360.98564736629 * d) % 360) * rad;
}

function propagate(s, ms, out, th = turn(ms)) {
  const dt = (ms - s.epoch) / 1000;
  const M = (s.m + (s.n + s.dM) * dt) % (2 * Math.PI);
  const raan = s.raan + s.dRaan * dt;
  const w = s.w + s.dW * dt;
  let E = M;
  for (let k = 0; k < 6; k++) E -= (E - s.e * Math.sin(E) - M) / (1 - s.e * Math.cos(E));
  const xo = s.a * (Math.cos(E) - s.e);
  const yo = s.a * Math.sqrt(1 - s.e * s.e) * Math.sin(E);
  const cw = Math.cos(w), sw = Math.sin(w);
  const x1 = xo * cw - yo * sw, y1 = xo * sw + yo * cw;
  const ci = Math.cos(s.i), cr = Math.cos(raan), sr = Math.sin(raan);
  const x = x1 * cr - y1 * ci * sr, y = x1 * sr + y1 * ci * cr, z = y1 * Math.sin(s.i);
  const c = Math.cos(th), n = Math.sin(th);
  const r = Math.sqrt(x * x + y * y + z * z);
  out.x = (x * c + y * n) / r;
  out.y = (y * c - x * n) / r;
  out.z = z / r;
  out.alt = r - RE;
  out.r = r;
  return out;
}

function sunAt(ms) {
  const d = ms / day - 10957.5;
  const g = (357.529 + 0.98560028 * d) * rad;
  const l = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const e = (23.439 - 0.00000036 * d) * rad;
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l));
  const dec = Math.asin(Math.sin(e) * Math.sin(l));
  const lon = ra - turn(ms);
  return [Math.cos(dec) * Math.cos(lon), Math.cos(dec) * Math.sin(lon), Math.sin(dec)];
}

const points = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const compass = az => points[Math.round(((az % 360) + 360) % 360 / 45) % 8];

const lift = alt => 1 + (Math.min(alt, 36000) / RE) * 0.35;
const tidy = n => (/^CSS [([]/.test(n) ? 'Tiangong' : n.replace(/ \(.*\)/, '').replace(/\[.*\]/, '').trim());
const title = s => s.cam?.name ?? tidy(s.name);
const toneOf = s => (s.cam ? tones.cam : kinds[s.kind].tone);
const about = s => (s.cam?.over ? `Watches ${s.cam.over}` : s.cam && !s.cam.live ? 'Photographs all of Earth each day' : kinds[s.kind].name);
const module = /^(ISS|CSS) \((?!ZARYA|TIANHE)/;

export function createSatellites({ globe, marks, settings, card, cams }) {
  const layer = marks.layer();
  const spot = { x: 0, y: 0, depth: 0 };
  const a = { x: 0, y: 0, z: 0 }, b = { x: 0, y: 0, z: 0 };
  let sats = [];
  let picked = null;
  let builtAt = -1e9;
  let shown = 0;
  let orbit = null;
  let sunlit = null;
  const views = {};
  const times = createTimes(globe, '#e6deff', 210);

  function use(rows, kind) {
    const all = new Map(sats.map(s => [s.id, s]));
    const off = s => Math.abs(Date.now() - s?.epoch);
    for (const o of rows) {
      if (module.test(o.OBJECT_NAME)) continue;
      const s = prepare(o, kind || sort(o));
      if (s && !(off(all.get(s.id)) < off(s))) all.set(s.id, s);
    }
    sats = [...all.values()];
    if (picked) picked = all.get(picked.id) || picked;
    builtAt = -1e9;
  }

  async function fillGaps() {
    const kept = recall('sat_spare', {});
    const now = Date.now();
    for (const id of spaceCams.keys()) {
      if (Math.abs(now - sats.find(s => s.id === id)?.epoch) < 4 * day || now - kept[id]?.t < day) continue;
      try {
        const t = await json(`https://tle.ivanstanojevic.me/api/tle/${id}`);
        kept[id] = { t: now, row: slim(fromTle({ tle0: t.name, tle1: t.line1, tle2: t.line2, norad_cat_id: t.satelliteId })) };
      } catch { }
    }
    use(Object.values(kept).map(k => k.row));
    remember('sat_spare', kept);
  }

  async function load() {
    const kept = recall('sat_backup', null);
    if (kept) use(kept.rows);
    let lost = false;
    for (const [group, kind] of groups) {
      const key = 'sat_' + group;
      const c = recall(key, null);
      const age = c ? Date.now() - c.t : Infinity;
      if (c?.rows?.length && age < 21 * day) use(c.rows, kind);
      if (age < fresh || lost) continue;
      try {
        const rows = await json(`https://celestrak.org/NORAD/elements/gp.php?GROUP=${group}&FORMAT=json`, { signal: AbortSignal.timeout(6000) });
        use(rows, kind);
        remember(key, { t: Date.now(), rows: rows.map(slim) });
      } catch {
        lost = true;
      }
    }
    if (!lost || (kept && Date.now() - kept.t < fresh)) return;
    try {
      const rows = (await json(`${proxy}/sn/api/tle/?format=json`)).map(fromTle).filter(o => o.MEAN_MOTION > 0 && Date.now() - Date.parse(o.EPOCH) < 21 * day);
      use(rows);
      remember('sat_backup', { t: Date.now(), rows: rows.map(slim) });
    } catch { }
  }

  async function keepLoaded() {
    for (;;) {
      await load();
      await fillGaps();
      cams.fill();
      await wait(2 * 3600000);
    }
  }

  const visible = s => s === picked || (settings.satCams ? s.cam : s.cam || s.kind !== 'geo' || settings.satGeo);
  const speedOf = s => Math.sqrt(MU * (2 / a.r - 1 / s.a));

  function where(s) {
    propagate(s, Date.now(), a);
    return [Math.asin(a.z) / rad, Math.atan2(a.y, a.x) / rad];
  }

  function build(now) {
    builtAt = now;
    shown = 0;
    const ms = Date.now();
    const th = turn(ms), later = turn(ms + 1000);
    layer.begin(now);
    for (const s of sats) {
      if (!visible(s)) continue;
      shown++;
      propagate(s, ms, a, th);
      propagate(s, ms + 1000, b, later);
      s.x = a.x;
      s.y = a.y;
      s.z = a.z;
      s.vx = b.x - a.x;
      s.vy = b.y - a.y;
      s.vz = b.z - a.z;
      s.t = now;
      s.up = lift(a.alt);
      const station = s.kind === 'station';
      layer.add(s, station ? 1.5 : s.cam ? 1.25 : 0.9, station ? glyphs.station : glyphs.satellite, s.cam ? camInk : kinds[s.kind].ink, 0, -1, s === picked ? 1 : 0, s.up);
    }
    layer.end();
  }

  function raised(s, t) {
    propagate(s, t, b);
    const f = lift(b.alt);
    return [b.x * f, b.y * f, b.z * f];
  }

  function plot(s, at) {
    const period = ((2 * Math.PI) / s.n) * 1000;
    const still = Math.abs(period - 86164000) < 3600000;
    const back = still ? 0 : Math.min(period * 0.45, 2.5 * 3600000);
    const on = still ? 86164000 : Math.min(period, 6 * 3600000);
    const gap = clamp(period / 130, 30000, still ? 1200000 : 480000);
    const line = (from, n) => {
      const v = Array.from({ length: n + 1 }, (_, i) => raised(s, from + i * gap));
      return { v, len: v.map((_, i) => i), hue: [], gap: [] };
    };
    const past = Math.ceil(back / gap), next = Math.ceil(on / gap);
    orbit = { s, at, still, past: past && line(at - past * gap, past), next: line(at, next), end: at + on * 0.8, pace: (2 * Math.PI) / period };
  }

  function lit(s, t) {
    const [x, y, z] = sunVector(new Date(t));
    propagate(s, t, b);
    return b.x * x + b.y * y + b.z * z > -0.1;
  }

  function daylight(s) {
    const ms = Date.now();
    if (sunlit?.s !== s || ms - sunlit.at > 20000) {
      const now = lit(s, ms);
      const end = ms + ((2 * Math.PI) / s.n) * 1000;
      let t = ms;
      while (t < end && lit(s, t) === now) t += 20000;
      sunlit = { s, at: ms, text: `${now ? 'Daylight' : 'Dark'}${t < end ? ` until ${clock(t)}` : ''}` };
    }
    return sunlit.text;
  }

  const look = (s, view) => shot(s.id, view, ...where(s));

  const source = {
    kind: 'sat',
    near: 0,
    id: () => picked?.id,
    at: () => picked && where(picked),
    close() { picked = null; builtAt = -1e9; },
    data() {
      const s = picked;
      if (!s) return null;
      const m = s.cam && look(s, views[s.id] ?? 0);
      const [lat, lon] = where(s);
      const { alt } = a;
      const speed = speedOf(s);
      const age = Math.round((Date.now() - s.epoch) / day);
      return {
        title: title(s),
        sub: about(s),
        glyph: s.kind === 'station' ? 'station' : 'satellite',
        tone: toneOf(s),
        media: m && { ...m, credit: [m.line, m.by].filter(Boolean).join(', ') },
        views: s.cam?.views,
        view: views[s.id] ?? 0,
        popout: !!s.cam,
        tags: [{ text: alt > 30000 ? 'High orbit' : alt > 2000 ? 'Medium orbit' : 'Low orbit' }, ...(s.cam?.live ? ['Live video', daylight(s)].map(text => ({ text })) : [])],
        rows: [
          ['Altitude', prefs.imperial ? `${num(alt * 0.621371)} mi` : `${num(alt)} km`],
          ['Speed', prefs.imperial ? `${(speed * 0.621371).toFixed(2)} mi/s, ${num(speed * 2236.94)} mph` : `${speed.toFixed(2)} km/s, ${num(speed * 3600)} km/h`],
          ['One orbit', span((2 * Math.PI) / s.n / 60)],
          ['Inclination', `${(s.i / rad).toFixed(1)}°`],
          ['Over', degrees(lat, lon)],
          ['Catalogue no.', String(s.id)],
        ],
        fresh: s.cam?.live ? m.line : age < 1 ? 'Orbit data from today' : `Orbit data ${age} ${age === 1 ? 'day' : 'days'} old`,
      };
    },
    look(n) { views[picked.id] = n; },
  };

  function popout() {
    const s = picked;
    if (!s?.cam) return;
    const view = views[s.id] ?? 0;
    const [lat, lon] = where(s);
    cams.open({ id: `sat:${s.id}:${view}`, sat: s.id, view, name: title(s), lat, lon });
  }

  function select(s) {
    picked = s;
    orbit = null;
    builtAt = -1e9;
    card.show(source);
  }

  function update(now, dt, quiet) {
    layer.show = settings.satellites;
    if (!settings.satellites) return;
    if (now - builtAt > (quiet ? 3000 : 1000)) build(now);
    const z = globe.view.z;
    layer.size = 11 + Math.min(1, z / 3) * 6;
    layer.glyph = Math.max(0, Math.min(1, (z - 1.2) * 1.5));
    layer.dot = 1.15;
  }

  function project(p, f) {
    globe.project(p.x * f, p.y * f, p.z * f, spot);
    spot.hidden = spot.depth < 0 && Math.hypot(spot.x - globe.mx.cx, spot.y - globe.mx.cy) < globe.mx.R;
    return spot;
  }

  function drawOrbit(s) {
    const ms = Date.now();
    if (orbit?.s !== s || ms - orbit.at > 10000) plot(s, ms);
    const tone = toneOf(s);
    const { ctx } = globe;
    const { past, next, still, pace, end } = orbit;
    const tip = raised(s, ms);
    const ground = [b.x, b.y, b.z];
    const { alt } = b;
    if (!orbit.ring || between(orbit.under, ground) * globe.mx.R > 0.6) {
      orbit.ring = ringAround(ground, Math.acos(RE / (RE + alt)));
      orbit.under = ground;
    }
    drawThin(globe, orbit.ring, tone, 0.4);
    drawAhead(globe, next, tone, { head: tip, raised: true, fades: !still, strength: still ? 0.7 : 1 });
    if (past) drawWake(globe, past, tip, [tone], true);
    drawThin(globe, [ground, tip], tone, 0.75, true);
    globe.project(b.x, b.y, b.z, spot);
    if (spot.depth > 0) {
      ctx.fillStyle = tone;
      ctx.beginPath();
      ctx.arc(spot.x, spot.y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    return still ? null : { pace: pace * lift(alt), end, at: t => raised(s, t) };
  }

  function draw(now, dt) {
    if (!settings.satellites) return times.lay(null);
    times.lay(picked ? drawOrbit(picked) : null);
    times.draw(dt);
    if (globe.view.z > 7) return;
    for (const s of sats) {
      if (!(s.kind === 'station' || s.cam) || s === picked || s.t === undefined || !visible(s)) continue;
      const dt = (now - s.t) / 1000;
      a.x = s.x + s.vx * dt;
      a.y = s.y + s.vy * dt;
      a.z = s.z + s.vz * dt;
      if (project(a, s.up).hidden || spot.x < -80 || spot.x > globe.width || spot.y < -20 || spot.y > globe.height + 20) continue;
      const { pen } = globe;
      if (s.cam && layer.glyph < 0.5) {
        pen.fillStyle = tones.cam;
        pen.beginPath();
        pen.arc(spot.x, spot.y, 3, 0, Math.PI * 2);
        pen.fill();
      }
      label(pen, title(s), spot.x + 13, spot.y, s.cam ? '#ffc7da' : '#efe6ff', `400 semi-condensed 12px ${mapFont}`);
    }
  }

  function hit(x, y, reach) {
    if (!settings.satellites) return null;
    const ms = Date.now();
    const th = turn(ms);
    let best = null;
    let low = reach * reach;
    for (const s of sats) {
      if (!visible(s)) continue;
      propagate(s, ms, b, th);
      if (project(b, lift(b.alt)).hidden) continue;
      const d = (spot.x - x) ** 2 + (spot.y - y) ** 2;
      if (d < low) { low = d; best = s; }
    }
    if (!best) return null;
    propagate(best, ms, b, th);
    return {
      d: low,
      same: best === picked,
      pick: () => select(best),
      tip: [title(best), `${best.cam ? (best.cam.live ? 'Live camera' : 'Camera') : kinds[best.kind].name}, ${num(b.alt)} km up`],
      at: () => { propagate(best, Date.now(), b); return project(b, lift(b.alt)); },
    };
  }

  const entry = s => ({
    glyph: s.kind === 'station' ? 'station' : 'satellite',
    tone: toneOf(s),
    title: title(s),
    go: () => {
      settings.satellites = true;
      select(s);
      return [...where(s), clamp(globe.view.z, 0.6, 1.6)];
    },
  });

  function search(q) {
    const t = q.toLowerCase();
    const rank = s => {
      const names = [title(s), s.name].map(n => n.toLowerCase());
      if (String(s.id) === t || names.includes(t)) return 0;
      const first = names.some(n => n.startsWith(t));
      if (!first && !names.some(n => n.includes(t)) && !(t.length > 2 && s.cam?.over?.toLowerCase().includes(t))) return -1;
      return (first ? 1 : 3) + (s.cam ? 0 : 1);
    };
    return sats.map(s => [rank(s), s]).filter(r => r[0] >= 0).sort((x, y) => x[0] - y[0]).slice(0, 5)
      .map(([, s]) => ({ ...entry(s), kind: 'Satellite', sub: about(s) }));
  }

  function get(id) {
    const s = sats.find(q => q.id === id);
    if (!s) return null;
    where(s);
    return { ...entry(s), sub: `${num(a.alt)} km up, ${speedOf(s).toFixed(1)} km/s` };
  }

  const withCams = () => [...spaceCams.keys()].map(id => sats.find(s => s.id === id)).filter(Boolean)
    .map(s => ({ id: s.id, name: s.cam.over?.replace('the ', '') ?? s.cam.name, on: s === picked }));

  cams.lend(c => {
    const s = sats.find(q => q.id === c.sat);
    if (!s?.cam) return null;
    const m = look(s, c.view);
    const view = s.cam.views?.[c.view];
    return view ? { ...m, line: `${view}, ${m.line[0].toLowerCase()}${m.line.slice(1)}` } : m;
  });
  onPicture(cams.fill);
  keepLoaded();

  function passes(lat, lon) {
    const s = sats.find(q => q.id === 25544);
    if (!s) return null;
    const p = {};
    const la = lat * rad, lo = lon * rad;
    const up = [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
    const east = [-Math.sin(lo), Math.cos(lo), 0];
    const north = [-Math.sin(la) * Math.cos(lo), -Math.sin(la) * Math.sin(lo), Math.cos(la)];
    const look = ms => {
      propagate(s, ms, p);
      const d = [p.x * p.r - up[0] * RE, p.y * p.r - up[1] * RE, p.z * p.r - up[2] * RE];
      const el = Math.asin((d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) / Math.hypot(...d)) / rad;
      const az = Math.atan2(d[0] * east[0] + d[1] * east[1], d[0] * north[0] + d[1] * north[1] + d[2] * north[2]) / rad;
      const sun = sunAt(ms);
      const dark = sun[0] * up[0] + sun[1] * up[1] + sun[2] * up[2] < -0.105;
      const along = p.x * sun[0] + p.y * sun[1] + p.z * sun[2];
      return { el, az, seen: el > 10 && dark && (along > 0 || p.r * Math.sqrt(1 - along * along) > RE) };
    };
    const found = [];
    const start = Date.now();
    let now = null;
    for (let t = start; t < start + day; t += 20000) {
      const v = look(t);
      if (v.seen) {
        now ??= { at: t, high: 0, from: v.az, rise: v.el };
        now.high = Math.max(now.high, v.el);
        now.to = v.az;
      } else if (now) {
        found.push(now);
        now = null;
      }
    }
    return found.map(f => ({ at: f.at, high: Math.round(f.high), rise: Math.round(f.rise), from: compass(f.from), to: compass(f.to) }));
  }

  return { update, draw, hit, search, get, popout, withCams, passes, count: () => shown, refresh: () => { builtAt = -1e9; } };
}
