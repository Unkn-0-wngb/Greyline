import { prefs } from './util.js';
import { glyphs, tint } from './marks.js';
import { at, move, face, halt, toLatLon } from './motion.js';
import { along, between, createTimes, drawAhead, drawEnd, drawWake, hold, join, onward, when } from './routes.js';
import { createTags } from './tags.js';
import { unit } from './globe.js';
import { about, away, clamp, compass, degrees, json, km, num, proxy, rad, recall, remember, since, wait } from './util.js';

const api = `${proxy}/ow/vessels`;
const knots = 1852 / 3600 / 6371000;
const expiry = 40 * 60000;
const drift = 10 * 60000;

const kinds = [
  ['Tanker', '#2fcfae', t => t >= 80 && t < 90],
  ['Cargo ship', '#5fe3c0', t => t >= 70 && t < 80],
  ['Passenger ship', '#c6fff1', t => t >= 60 && t < 70],
  ['Fishing boat', '#a5f2b4', t => t === 30],
  ['Sailing boat', '#e2fff8', t => t === 36],
  ['Pleasure craft', '#e2fff8', t => t === 37],
  ['Military', '#ff7468', t => t === 35],
  ['Tug', '#7cc9ba', t => t === 31 || t === 32 || t === 52],
  ['Lifeboat or rescue', '#ff7468', t => t === 51],
  ['Service boat', '#7cc9ba', t => t >= 40 && t < 60],
].map(([name, tone, test]) => ({ name, tone, test, ink: tint(tone), still: tint(tone, 0.62) }));
const other = { name: 'Boat', tone: '#8be8d2', ink: tint('#8be8d2'), still: tint('#8be8d2', 0.62) };
const kindOf = t => kinds.find(k => k.test(t)) || other;

function reader(buf) {
  const b = new Uint8Array(buf.buffer || buf, buf.byteOffset || 0, buf.byteLength);
  let i = 0;
  const varint = () => {
    let r = 0, m = 1, c;
    do { c = b[i++]; r += (c & 127) * m; m *= 128; } while (c & 128);
    return r;
  };
  return {
    more: () => i < b.length,
    varint,
    skip(w) { if (w === 0) varint(); else if (w === 2) i += varint(); else if (w === 1) i += 8; else if (w === 5) i += 4; },
    bytes() { const n = varint(); const r = b.subarray(i, i + n); i += n; return r; },
    double() { const v = new DataView(b.buffer, b.byteOffset + i, 8).getFloat64(0, true); i += 8; return v; },
    float() { const v = new DataView(b.buffer, b.byteOffset + i, 4).getFloat32(0, true); i += 4; return v; },
  };
}

const zig = n => (n % 2 ? -(n + 1) / 2 : n / 2);
const text = new TextDecoder();

function readValue(bytes) {
  const v = reader(bytes);
  let val = null;
  while (v.more()) {
    const tag = v.varint();
    const f = tag >> 3;
    if (f === 1) val = text.decode(v.bytes());
    else if (f === 2) val = v.float();
    else if (f === 3) val = v.double();
    else if (f === 4 || f === 5) val = v.varint();
    else if (f === 6) val = zig(v.varint());
    else if (f === 7) val = !!v.varint();
    else v.skip(tag & 7);
  }
  return val;
}

function decode(buf, z, tx, ty) {
  const n = 2 ** z;
  const out = [];
  const tile = reader(buf);
  while (tile.more()) {
    const tag = tile.varint();
    if (tag >> 3 !== 3) { tile.skip(tag & 7); continue; }
    const layer = reader(tile.bytes());
    const keys = [], vals = [], feats = [];
    let extent = 4096;
    while (layer.more()) {
      const t = layer.varint();
      const f = t >> 3;
      if (f === 2) feats.push(layer.bytes());
      else if (f === 3) keys.push(text.decode(layer.bytes()));
      else if (f === 4) vals.push(readValue(layer.bytes()));
      else if (f === 5) extent = layer.varint();
      else layer.skip(t & 7);
    }
    for (const bytes of feats) {
      const r = reader(bytes);
      const tags = [], geom = [];
      let type = 0;
      while (r.more()) {
        const t = r.varint();
        const f = t >> 3;
        if (f === 2) { const p = reader(r.bytes()); while (p.more()) tags.push(p.varint()); }
        else if (f === 3) type = r.varint();
        else if (f === 4) { const p = reader(r.bytes()); while (p.more()) geom.push(p.varint()); }
        else r.skip(t & 7);
      }
      if (type !== 1 || geom.length < 3) continue;
      const p = {};
      for (let k = 0; k + 1 < tags.length; k += 2) p[keys[tags[k]]] = vals[tags[k + 1]];
      p.lon = ((tx + zig(geom[1]) / extent) / n) * 360 - 180;
      p.lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + zig(geom[2]) / extent)) / n))) / rad;
      out.push(p);
    }
  }
  return out;
}

let ports = {};
fetch('./data/ports.json').then(r => r.json()).then(d => { ports = d; }).catch(() => { });

const loud = /^(cma|cgm|msc|hmm|bbc|lng|lpg|nyk|mol|gsl|cscl|dfds|hms|uss|usns|uscgc|rnli|mv|sv|rv|ii|iii|iv|vi|vii|viii|ix)$/i;
const titleCase = t => t.toLowerCase().replace(/[^\s.'-]+/g, w => (loud.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)));

function destination(s) {
  const d = s.dest.toUpperCase().replace(/[@_]+/g, ' ').split(/>|=|\sTO\s/).pop().trim();
  const code = /^[A-Z]{2} ?[A-Z]{3}$/.test(d) ? d.replace(' ', '') : '';
  if (ports[code]) return { name: ports[code][0], country: code.slice(0, 2), lat: ports[code][1], lon: ports[code][2] };
  const land = code && country(code.slice(0, 2));
  if (land && land !== code.slice(0, 2) && (d.includes(' ') || s.unknown)) return { name: `${land} (${code.slice(0, 2)} ${code.slice(2)})`, coded: true };
  return { name: titleCase(d.replace(/^[A-Z]{2}\s+(?=[A-Z]{3,})/, '').replace(/[^A-Z0-9 .'-]/g, ' ').trim()) };
}

const plain = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const like = (a, b) => a === b || a.startsWith(b + ' ') || b.startsWith(a + ' ');

const regions = new Intl.DisplayNames(['en'], { type: 'region' });
function country(code) {
  try { return regions.of(code); } catch { return code; }
}

let pilot = null;
let pilotRest = 0;
let trips = 0;
const waiting = new Map();

function askPilot(job) {
  if (!pilot) {
    pilot = new Worker('./seaway.js');
    pilot.onmessage = e => {
      waiting.get(e.data.id)?.(e.data);
      waiting.delete(e.data.id);
    };
  }
  clearTimeout(pilotRest);
  pilotRest = setTimeout(() => {
    pilot.terminate();
    pilot = null;
    for (const done of waiting.values()) done({});
    waiting.clear();
  }, 90000);
  const id = ++trips;
  return new Promise(done => {
    waiting.set(id, done);
    pilot.postMessage({ id, ...job });
  });
}

const findWay = trip => askPilot(trip).then(r => r.line || null);
const findRoom = ships => askPilot({ ships }).then(r => r.room || []);

const nameOf = s => (s.name ? titleCase(s.name) : `Boat ${s.id}`);
const under = (v, max) => (typeof v === 'number' && v < max ? v : null);

export function createShips({ globe, marks, settings, card }) {
  const ships = new Map();
  const tiles = new Map();
  const layer = marks.layer();
  const spot = { x: 0, y: 0, z: 0, depth: 0 };
  const here = { x: 0, y: 0, z: 0 };
  let picked = null;
  let calm = false;
  let dirty = true;
  let builtAt = -1e9;
  let builtView = null;
  const tags = createTags(globe, 3, '#d2fbf0');
  const times = createTimes(globe, '#d2fbf0', 120);
  globe.fit(0, now => {
    if (!settings.ships || !picked) return;
    at(picked, now, here);
    globe.project(here.x, here.y, here.z, spot);
    const r = size * 0.5 + 6;
    if (spot.depth > 0.05) globe.hold(spot.x - r, spot.y - r, spot.x + r, spot.y + r);
    if (picked.port) hold(globe, picked.port);
  });
  let density = 10;
  let size = 6;
  let shown = 0;
  let pause = 0;

  function put(id, p, now) {
    let s = ships.get(id);
    if (!s) {
      s = { id, name: '', dest: '', type: 0, hdg: null, limit: drift, flag: '', log: [], fix: 0 };
      ships.set(id, s);
    }
    for (const k of ['name', 'type', 'dest', 'flag', 'len', 'beam']) if (p[k]) s[k] = p[k];
    s.kind = kindOf(s.type);
    if (s.t !== undefined && p.t < s.t - 1000) return s;
    s.sog = p.sog;
    s.cog = p.cog;
    s.moving = p.sog > 0.4 && p.cog !== null;
    const fresh = s.t === undefined || Math.abs(p.t - s.t) > 5000;
    if (fresh) {
      s.fix++;
      s.room = undefined;
    }
    move(s, p.lat, p.lon, s.moving ? p.sog * knots : 0, p.cog, p.t, now, fresh ? drift : s.limit);
    if (s === picked) log(s, now);
    face(s, p.hdg ?? (s.moving ? p.cog : null), now);
    return s;
  }

  function log(s, now) {
    s.log.push({ v: [s.x, s.y, s.z], t: Date.now() - (now - s.t) });
    if (s.log.length > 300) s.log.shift();
  }

  function take(p, now, age) {
    const old = age > expiry;
    const s = put(p.mmsi, {
      lat: p.lat,
      lon: p.lon,
      t: now - clamp(age || 0, 0, expiry),
      name: (p.name || '').trim(),
      type: p.type,
      sog: old ? 0 : under(p.sog, 102) ?? 0,
      cog: under(p.cog, 360),
      hdg: under(p.hdg ?? p.heading, 360),
      len: p.length,
      beam: p.beam,
      flag: p.flag,
      dest: (p.destination || '').trim(),
    }, now);
    s.seen = Date.now() - (age || 0);
    return s;
  }

  const lifetime = () => (globe.view.z < 2 ? 300000 : globe.view.z < 4 ? 90000 : 30000) * (calm ? 1.6 : 1);

  function nextTile() {
    const z = clamp(Math.round(globe.view.z + 1.8), 2, 11);
    const n = 2 ** z;
    const now = performance.now();
    const { lat, lon } = globe.view;
    const centre = unit(lon, lat);
    const limit = Math.cos(Math.min(1.45, globe.reach()) + (Math.PI / n) * 0.7);
    const tall = Math.min(90, (globe.reach() / rad) * 1.15 + 180 / n);
    const across = Math.min(180, tall / Math.max(0.15, Math.cos(Math.min(85, Math.abs(lat) + tall * 0.5) * rad)));
    const row = la => clamp(Math.floor(((1 - Math.asinh(Math.tan(clamp(la, -85, 85) * rad)) / Math.PI) / 2) * n), 0, n - 1);
    const x0 = Math.floor(((lon - across + 180) / 360) * n);
    const x1 = across >= 180 ? x0 + n - 1 : Math.floor(((lon + across + 180) / 360) * n);
    let best = null;
    let low = Infinity;
    for (let y = row(lat + tall); y <= row(lat - tall); y++) {
      const la = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / n)));
      for (let i = x0; i <= x1; i++) {
        const x = ((i % n) + n) % n;
        const lo = ((x + 0.5) / n) * 2 * Math.PI - Math.PI;
        const dot = Math.cos(la) * Math.cos(lo) * centre[0] + Math.cos(la) * Math.sin(lo) * centre[1] + Math.sin(la) * centre[2];
        if (dot < limit) continue;
        const id = `${z}/${x}/${y}`;
        const t = tiles.get(id);
        if (t && (t.busy || now - t.at < lifetime() * (t.n ? 1 : 3))) continue;
        const score = (t ? t.at : -1e7) - dot * 1e5;
        if (score < low) { low = score; best = { id, z, x, y }; }
      }
    }
    return best;
  }

  async function loop(delay) {
    await wait(delay);
    for (;;) {
      await wait(550 + pause);
      pause = 0;
      if (!settings.ships || away()) { await wait(1000); continue; }
      const next = nextTile();
      if (!next) { await wait(700); continue; }
      const t = tiles.get(next.id) || { at: -1e9, n: 0 };
      tiles.set(next.id, t);
      t.busy = true;
      try {
        const r = await fetch(`${api}/tiles/${next.id}?kind=vessel`, { signal: AbortSignal.timeout(20000) });
        if (r.status === 429) pause = Math.max(8000, (+r.headers.get('Retry-After') || 8) * 1000);
        else if (!r.ok) throw new Error(String(r.status));
        else {
          const list = decode(await r.arrayBuffer(), next.z, next.x, next.y).filter(p => p.kind === 'vessel' && p.mmsi);
          const now = performance.now();
          for (const p of list) take(p, now, p.age_s * 1000);
          t.n = list.length;
          t.at = now;
          dirty = true;
        }
      } catch {
        t.at = performance.now() - lifetime() + 20000;
        pause = 3000;
      }
      t.busy = false;
      if (tiles.size > 900) for (const k of [...tiles.keys()].slice(0, 300)) tiles.delete(k);
    }
  }

  async function refresh(id) {
    const f = (await json(`${api}?mmsi=${id}`)).features?.[0];
    if (!f) return;
    const [lon, lat] = f.geometry.coordinates;
    const s = take({ ...f.properties, lat, lon }, performance.now(), Date.now() - Date.parse(f.properties.seen));
    s.near = f.properties.near;
    dirty = true;
  }

  async function follow() {
    for (;;) {
      await wait(12000);
      const s = picked;
      if (!s || away()) continue;
      const was = s.dest;
      await refresh(s.id).catch(() => { });
      if (s.dest !== was) s.port = await findPort(s);
      if (s.way || s.dest !== was) await sail(s);
    }
  }

  const where = s => toLatLon(at(s, performance.now(), here));

  const found = new Map();
  async function findPort(s) {
    const { name, country: land, coded, lat: known, lon: there } = destination(s);
    if (known !== undefined) return { lat: known, lon: there, name };
    if (coded || name.length < 3) return null;
    if (!found.has(name)) {
      try {
        const [lat, lon] = where(s);
        const want = plain(name);
        const list = (await json('https://geocoding-api.open-meteo.com/v1/search?count=10&language=en&name=' + encodeURIComponent(name))).results || [];
        const best = list.filter(p => (!land || p.country_code === land) && like(plain(p.name), want) && !/^(AIR|DAM)/.test(p.feature_code || '')).map(p => [km(lat, lon, p.latitude, p.longitude), p]).sort((a, b) => a[0] - b[0])[0]?.[1];
        found.set(name, best ? { lat: best.latitude, lon: best.longitude, name: best.name } : null);
      } catch { }
    }
    const port = found.get(name);
    if (port === null) s.unknown = true;
    return port;
  }

  async function findTrack(s) {
    if (s.track) return;
    try {
      const { geometry, properties: p } = await json(`${api}/${s.id}/track`);
      const gaps = new Set(p.breaks);
      s.track = (geometry?.coordinates || []).map((q, i) => ({ v: unit(q[0], q[1]), t: Date.parse(p.times[i]), gap: gaps.has(i) }));
    } catch { }
  }

  async function sail(s) {
    const { port } = s;
    const [lat, lon] = where(s);
    if (!port || km(lat, lon, port.lat, port.lon) < 4) { s.way = null; return; }
    if (s.way?.port === port && between(s.way.from, unit(lon, lat)) < 0.004) return;
    const line = await findWay({ from: [lon, lat], to: [port.lon, port.lat], course: s.moving && s.sog > 4 ? s.cog : null, big: s.len > 366 || s.beam > 51.5 });
    if (line) s.way = { port, from: unit(lon, lat), line: join(line.map(q => ({ v: unit(q[0], q[1]) }))), next: 1 };
  }

  function left(s, tip) {
    const { line: { v, len }, next } = s.way;
    let k = next;
    while (k + 1 < v.length && between(tip, v[k + 1]) < len[k + 1] - len[k]) k++;
    s.way.next = k;
    return len.at(-1) - len[k] + between(tip, v[k]);
  }

  async function enrich(s) {
    const again = () => { if (picked === s) card.fill(source); };
    findTrack(s);
    await refresh(s.id).catch(() => { });
    if (s.dest) s.port = await findPort(s);
    again();
    await sail(s);
    again();
  }

  function wake(s) {
    const track = s.track || [];
    const last = s.log.at(-1);
    if (s.wake?.end === last && s.wake.from === track) return s.wake;
    const since = track.at(-1)?.t ?? -Infinity;
    const rows = [...track, ...s.log.filter(r => r.t > since + 5000)];
    s.wake = join(rows.filter((r, i) => !i || between(rows[i - 1].v, r.v) > 1e-6));
    s.wake.end = last;
    s.wake.from = track;
    return s.wake;
  }

  const source = {
    kind: 'ship',
    near: 4.5,
    id: () => picked?.id,
    at: () => picked && where(picked),
    close() { picked = null; dirty = true; },
    data() {
      const s = picked;
      if (!s) return null;
      const [lat, lon] = where(s);
      const far = s.way ? left(s, unit(lon, lat)) * 6371 : s.port && km(lat, lon, s.port.lat, s.port.lon);
      const mins = s.port && s.sog > 2 && far > 4 && (far / (s.sog * 1.852)) * 60;
      return {
        title: nameOf(s),
        sub: s.flag ? `${s.kind.name}, ${country(s.flag)}` : s.kind.name,
        glyph: 'boat',
        tone: s.kind.tone,
        heading: s.hdg,
        tags: Date.now() - s.seen > expiry ? [{ text: 'Last known position' }] : s.moving ? [] : [{ text: 'Not moving' }],
        rows: [
          ['Heading to', s.port ? `${s.port.name}, ${num(far)} km ${s.way ? 'by sea' : 'away'}` : destination(s).name],
          ['Arrives', mins ? `in ${about(mins)}, ${when(Date.now() + mins * 60000)}` : ''],
          ['Speed', s.moving ? `${s.sog.toFixed(1)} kn, ${prefs.imperial ? `${num(s.sog * 1.15078)} mph` : `${num(s.sog * 1.852)} km/h`}` : ''],
          ['Course', s.cog === null ? '' : `${Math.round(s.cog)}°, ${compass(s.cog)}`],
          ['Near', s.near],
          ['Size', s.len ? `${s.len} m long${s.beam ? `, ${s.beam} m wide` : ''}` : ''],
          ['MMSI', String(s.id)],
          ['Position', degrees(lat, lon)],
        ],
        fresh: `Seen ${since(Date.now() - s.seen)}`,
      };
    },
  };

  function select(s) {
    picked = s;
    dirty = true;
    log(s, performance.now());
    card.show(source);
    enrich(s);
  }

  const reach = s => Math.min(120, s.sog * 3.704);

  function checkCoast(list) {
    const fixes = list.map(s => s.fix);
    findRoom(list.map(s => {
      const [lat, lon] = toLatLon(s);
      return [lon, lat, s.cog, reach(s)];
    })).then(room => {
      const now = performance.now();
      list.forEach((s, i) => {
        if (room[i] === undefined || room[i] >= reach(s) || s.fix !== fixes[i] || ships.get(s.id) !== s) return;
        s.room = Math.max(0, room[i] - 1);
        halt(s, Math.min(drift, (s.room / (s.sog * 1.852)) * 3600000), now);
        dirty = true;
      });
    });
  }

  function build(now) {
    builtAt = now;
    builtView = globe.mark();
    dirty = false;
    shown = 0;
    layer.begin(now);
    const { width: w, height: h, view, mx } = globe;
    const near = [];
    const unsure = [];
    let seen = 0;
    for (const [id, s] of ships) {
      if (now - s.t > expiry && s !== picked) { ships.delete(id); continue; }
      shown++;
      const still = s.hdg === null;
      const length = s.len > 180 ? 1.15 : s.len > 60 ? 1 : 0.84;
      layer.add(s, still ? 0.62 : length, still ? glyphs.moored : glyphs.boat, s.moving ? s.kind.ink : s.kind.still, 0, -1, s === picked ? 1 : 0);
      globe.project(s.x, s.y, s.z, spot);
      if (spot.depth < 0.05 || spot.x < 0 || spot.x > w || spot.y < 0 || spot.y > h) continue;
      seen++;
      if (s.moving && view.z >= 4 && s.checked !== s.fix) {
        s.checked = s.fix;
        unsure.push(s);
      }
      if (view.z > 5.6 && s.name && s !== picked) near.push({ item: s, text: nameOf(s), bias: s.moving ? 0 : 4e5 });
    }
    layer.end();
    if (unsure.length) checkCoast(unsure);
    tags.lay(!settings.boatNames ? [] : near.length > 200 ? near.filter(p => p.item.moving) : near, size * 0.5 + 4, 45);
    const area = mx.R > w / 2 ? w * h : Math.PI * mx.R * mx.R;
    density = clamp(Math.sqrt(area / Math.max(1, seen)) * 0.4, 4, 18);
  }

  let savedAt = 0;
  function update(now, dt, quiet) {
    calm = quiet;
    layer.show = settings.ships;
    if (!settings.ships) {
      tags.lay([]);
      return;
    }
    const moved = !builtView || globe.moved(builtView);
    if (now - builtAt > (quiet && !moved ? 4000 : 700) && (dirty || moved || now - builtAt > 10000)) build(now);
    size += (density - size) * Math.min(1, dt * 3);
    size = Math.min(size, 4.5 + globe.view.z * 2.6);
    layer.size = size;
    layer.glyph = clamp((size - 7) / 4, 0, 1);
    layer.dot = clamp(0.7 + size * 0.04, 0.85, 1.4);
    if (now - savedAt > 60000) {
      savedAt = now;
      if (now > 30000) requestIdleCallback(() => save(now), { timeout: 5000 });
    }
  }

  function draw(now, dt) {
    if (!settings.ships) return times.lay(null);
    let job = null;
    if (picked) {
      const s = picked;
      at(s, now, here);
      const tip = [here.x, here.y, here.z];
      const speed = (s.sog * 1.852) / 6371 / 3600000;
      if (s.way) {
        const { line } = s.way;
        const rest = left(s, tip);
        drawAhead(globe, line, '#8cf0d6', { head: tip, start: s.way.next });
        if (s.sog > 2) {
          const done = line.len.at(-1) - rest;
          const start = Date.now();
          job = { pace: speed, end: start + rest / speed, at: t => along(line, done + (t - Date.now()) * speed) };
        }
      } else if (!s.port && s.moving && s.sog > 2) {
        const gone = (s.sog * 1.852 * Math.min(s.limit, Math.max(0, now - s.t))) / 3600000;
        const far = Math.min(speed * 2 * 3600000, ((s.room ?? Infinity) - gone) / 6371);
        if (far > speed * 60000) {
          const line = onward(tip, s.cog, far);
          drawAhead(globe, line, '#8cf0d6', { strength: 0.7 });
          job = { pace: speed, end: Date.now() + far / speed, at: t => along(line, (t - Date.now()) * speed) };
        }
      }
      if (settings.trails) drawWake(globe, wake(s), tip, ['#96f4dc']);
      drawEnd(globe, s.port, '#8cf0d6');
    }
    times.lay(job);
    times.draw(dt);
    tags.draw(now, dt, size * 0.5 + 4);
  }

  function hit(x, y, reach) {
    if (!settings.ships) return null;
    const p = globe.fromScreen(x, y);
    if (!p) return null;
    const now = performance.now();
    const v = unit(p.lon, p.lat);
    const loose = Math.cos(Math.min(1.5, (reach * 2) / globe.mx.R + 0.02));
    const r = Math.max(reach, layer.glyph * size * 0.6);
    let best = null;
    let low = r * r;
    for (const s of ships.values()) {
      if (s.x * v[0] + s.y * v[1] + s.z * v[2] < loose) continue;
      at(s, now, here);
      globe.project(here.x, here.y, here.z, spot);
      if (spot.depth < 0.03) continue;
      const d = (spot.x - x) ** 2 + (spot.y - y) ** 2;
      if (d < low) { low = d; best = s; }
    }
    if (!best) return null;
    return {
      d: low,
      same: best === picked,
      pick: () => select(best),
      tip: [nameOf(best), `${best.kind.name}, ${best.moving ? `${best.sog.toFixed(1)} kn` : 'not moving'}`],
      at: () => { at(best, performance.now(), here); return globe.project(here.x, here.y, here.z, spot); },
    };
  }

  async function search(q) {
    const t = q.toLowerCase();
    const inside = s => !s.name.toLowerCase().startsWith(t);
    const out = [...ships.values()].filter(s => s.name.toLowerCase().includes(t) || String(s.id).includes(t))
      .sort((a, b) => inside(a) - inside(b)).slice(0, 5);
    if (out.length < 3 && t.length > 2) {
      try {
        const list = (await json(`${api}?q=${encodeURIComponent(q.trim())}`)).features || [];
        for (const f of list) {
          const p = f.properties;
          if (p.kind !== 'vessel' || ships.has(p.mmsi) || out.length >= 6) continue;
          const [lon, lat] = f.geometry.coordinates;
          out.push(take({ ...p, lat, lon }, performance.now(), Date.now() - Date.parse(p.seen)));
        }
        dirty = true;
      } catch { }
    }
    return out.map(s => ({
      kind: 'Boat',
      glyph: 'boat',
      tone: s.kind.tone,
      title: nameOf(s),
      sub: s.dest ? `${s.kind.name}, heading to ${destination(s).name}` : s.kind.name,
      go: () => { select(s); return [...where(s), Math.max(globe.view.z, source.near)]; },
    }));
  }

  const asked = new Map();
  function get(id) {
    const s = ships.get(id);
    const now = performance.now();
    if (!s) {
      if (now - (asked.get(id) ?? -1e9) > 60000) {
        asked.set(id, now);
        refresh(id).catch(() => { });
      }
      return null;
    }
    const speed = s.moving ? `${s.sog.toFixed(1)} kn` : 'Not moving';
    return {
      title: nameOf(s),
      sub: s.dest ? `${speed}, to ${destination(s).name}` : speed,
      glyph: 'boat',
      tone: s.kind.tone,
      heading: s.hdg,
      go: () => { select(s); return [...where(s), Math.max(globe.view.z, source.near)]; },
    };
  }

  function save(now) {
    const wall = Date.now();
    const rows = [];
    for (const s of ships.values()) {
      if (rows.length >= 12000) break;
      const [lat, lon] = toLatLon(s);
      rows.push([s.id, +lat.toFixed(4), +lon.toFixed(4), s.name, s.type, s.dest, s.sog, s.cog, s.hdg, Math.round(wall - (now - s.t))]);
    }
    remember('shipCache', rows);
  }

  function restore() {
    const wall = Date.now();
    const now = performance.now();
    for (const r of recall('shipCache', [])) {
      const age = wall - r[9];
      if (age < 0 || age > expiry) continue;
      put(r[0], { lat: r[1], lon: r[2], name: r[3], type: r[4], dest: r[5], sog: r[6] || 0, cog: r[7], hdg: r[8], t: now - age }, now);
    }
  }

  restore();
  loop(200);
  loop(500);
  loop(800);
  follow();

  return { update, draw, hit, search, get, count: () => shown, refresh: () => { dirty = true; builtAt = -1e9; } };
}
