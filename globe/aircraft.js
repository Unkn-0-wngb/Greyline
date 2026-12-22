import { prefs } from './util.js';
import { glyphs, tint } from './marks.js';
import { tones } from './glyphs.js';
import { at, move, face, toLatLon, turnLeft } from './motion.js';
import { along, between, clock, course, createTimes, drawAhead, drawEnd, drawWake, hold, join, onward } from './routes.js';
import { createTags } from './tags.js';
import { unit } from './globe.js';
import { angle, away, clamp, compass, degrees, json, km, num, proxy, rad, recall, remember, since, span, wait } from './util.js';

const knots = 0.514444 / 6371000;
const fresh = 420000;
const wide = 20 * 60000;
const skyGap = 15 * 60000;

const types = s => new Set(s.split(' '));
const helis = types('EC35 EC45 EC30 EC55 EC20 EC25 EC75 AS50 AS55 AS65 AS32 AS3B ALO2 ALO3 B06 B06T B407 B412 B429 B505 H60 H47 H64 H53 H53S R22 R44 R66 S76 S92 S61 S64 A109 A119 A129 A139 A149 A169 AW09 A189 MD52 MD60 H500 NH90 EH10 LYNX PUMA SCOU WASP GAZL KA32 KA27 MI8 MI24 MI26 H145 H135 H160 H175 B212 B222 B230 B430 UH1 AH64 CH47 UH60 EXPL H269 H369 G2CA CABR B47G EN28 EN48');
const heavies = types('A306 A30B A310 A332 A333 A337 A338 A339 A342 A343 A345 A346 A359 A35K A388 A3ST B741 B742 B743 B744 B748 B74S B762 B763 B764 B772 B773 B77L B77W B778 B779 B788 B789 B78X C17 C5M IL76 IL96 MD11 DC10 A124 A225 K35R KC46 B52 A400');
const jets = types('C25A C25B C25C C25M C500 C501 C510 C525 C526 C550 C551 C55B C560 C56X C650 C680 C68A C700 C750 CL30 CL35 CL60 GL5T GL6T GL7T GLEX GLF2 GLF3 GLF4 GLF5 GLF6 GA5C GA6C GA7C GA8C G150 G280 GALX ASTR LJ23 LJ24 LJ25 LJ31 LJ35 LJ40 LJ45 LJ55 LJ60 LJ70 LJ75 E50P E55P E545 E550 E35L FA10 FA20 FA50 FA6X FA7X FA8X F900 F2TH H25A H25B H25C HA4T HDJT PC24 BE40 PRM1 SF50 EA50 MU30 SBR1');
const props = types('C120 C140 C150 C152 C162 C170 C172 C72R C175 C177 C180 C182 C185 C188 C195 C206 C207 C208 C210 C303 C310 C337 C340 C402 C414 C421 C425 C441 P28A P28B P28R P28T P32R P32T P46T PA11 PA12 PA18 PA22 PA23 PA24 PA25 PA27 PA30 PA31 PA32 PA34 PA38 PA44 PA46 SR20 SR22 S22T DA20 DA40 DA42 DA62 DR40 BE20 BE23 BE24 BE33 BE35 BE36 BE55 BE58 BE60 BE76 BE9L B190 B350 TBM7 TBM8 TBM9 PC6 PC7 PC12 AA1 AA5 M20P M20T RV4 RV6 RV7 RV8 RV9 RV10 RV12 RV14 ULAC SIRA DV20 G115 TOBA TRIN GLST DHC2 DHC3 DHC6 AT3T AT5T AT6T AT8T E300 EXTR ACRO CH7A BL8 RALL VENT AC11');
const fighters = types('F16 F15 F14 F18 F18H F18S F22 F35 F5 F4 F104 EUFI TOR RFAL GRIF A10 T38 HAWK MIR2 M2KC A4 AJET MB33 L39 L159 M346 T45 AV8B SU27 SU30 SU35 MG29 MG31 JF17 K8 HUNT VAMP MT55');
const gliders = types('GLID DG1T DG80 AS20 AS21 AS22 AS24 AS25 AS26 AS28 AS29 AS30 AS31 AS33 ASK2 LS8 LS4 DUOD ARCU VENT DISC NIMB JANU PK20 G103 G109 SZ50 TWST');

const categories = { A1: 'Light', B1: 'Glider', B2: 'Balloon', B4: 'Ultralight', B6: 'Drone', B7: 'Space vehicle', C1: 'Emergency vehicle', C2: 'Service vehicle' };
const skyCategory = { 2: 'A1', 3: 'A2', 4: 'A3', 5: 'A4', 6: 'A5', 7: 'A6', 8: 'A7', 9: 'B1', 10: 'B2', 12: 'B4', 14: 'B6', 15: 'B7', 16: 'C1', 17: 'C2' };
const callsign = t => { const f = (t || '').trim(); return f.length < 3 || /^0+$/.test(f) ? '' : f; };
const alarms = { 7500: 'Hijack code 7500', 7600: 'Radio failure 7600', 7700: 'Emergency 7700' };
const statuses = { general: 'Emergency', nordo: 'Radio failure', unlawful: 'Hijack', downed: 'Downed aircraft' };
const notices = { lifeguard: 'Medical flight', minfuel: 'Low on fuel' };

const steps = [[0, 0x4f, 0xb4, 0xf7], [12000, 0x7d, 0xcc, 0xff], [26000, 0xbc, 0xe4, 0xff], [40000, 0xf2, 0xfa, 0xff]];
const byAltitude = Array.from({ length: 46 }, (_, i) => {
  const ft = i * 1000;
  let k = 0;
  while (k < steps.length - 2 && ft > steps[k + 1][0]) k++;
  const a = steps[k], b = steps[k + 1];
  const t = clamp((ft - a[0]) / (b[0] - a[0]), 0, 1);
  const c = [1, 2, 3].map(j => Math.round(a[j] + (b[j] - a[j]) * t));
  return '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
});
const byAltitudeInk = byAltitude.map(c => tint(c));
const groundTone = '#8fa3b8';
const flown = [...byAltitude, groundTone];
const heightStep = ft => clamp(Math.round(ft / 1000), 0, 45);
const groundInk = tint(groundTone), heliInk = tint(tones.heli), milInk = tint(tones.mil);

const model = a => (a.desc ? a.desc.replace(/\b[A-Z]{4,}\b/g, w => w[0] + w.slice(1).toLowerCase()).replace(/\bA-(?=\d)/, 'A') : a.type);

const hubs = [
  [51.5, -0.5], [48.9, 2.4], [50, 8.5], [52.3, 4.8], [40.7, -74], [33.9, -118.4], [41.9, -87.9], [33.6, -84.4],
  [32.9, -97], [25.8, -80.3], [39.9, 116.4], [31.2, 121.8], [22.3, 113.9], [35.6, 139.8], [1.36, 103.99],
  [25.2, 55.4], [28.6, 77.1], [-33.9, 151.2], [-23.5, -46.6], [55.7, 37.6], [41, 28.9], [19.4, -99.1],
  [45.5, -73.6], [43.7, -79.6], [37.6, 127], [13.7, 100.7], [-26.1, 28.2], [30.1, 31.4], [47.5, 19.1], [60.2, 24.9],
];

function ahead(lat, lon, bearing, deg) {
  const d = deg * rad, b = bearing * rad, la = lat * rad;
  const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
  const lo2 = lon * rad + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
  return [la2 / rad, ((((lo2 / rad) + 540) % 360) - 180)];
}

export function createAircraft({ globe, marks, settings, card }) {
  const craft = new Map();
  const flights = new Map();
  const known = new Map(Object.entries(recall('aircraftKinds', {})));
  const layer = marks.layer();
  layer.tails = true;
  const spot = { x: 0, y: 0, z: 0, depth: 0 };
  const here = { x: 0, y: 0, z: 0 };
  let picked = null;
  let way = null;
  let wayAt = 0;
  let calm = false;
  let dirty = true;
  let builtAt = -1e9;
  const cool = {};
  const rested = source => Math.max(0, (cool[source] || 0) - performance.now());

  async function from(source, path, options) {
    if (rested(source)) throw Object.assign(new Error('429'), { status: 429 });
    try {
      return await json(`${proxy}/${source}/${path}`, options);
    } catch (e) {
      if (e.status === 429) cool[source] = performance.now() + Math.max(30, e.retry) * 1000;
      throw e;
    }
  }
  let builtView = null;
  const tags = createTags(globe, 2, '#d5ecff');
  const times = createTimes(globe, '#d5ecff', 120);
  globe.fit(0, now => {
    if (!settings.aircraft || !picked) return;
    at(picked, now, here);
    globe.project(here.x, here.y, here.z, spot);
    const r = size * 0.62 + 6;
    if (spot.depth > 0.05) globe.hold(spot.x - r, spot.y - r, spot.x + r, spot.y + r);
    if (!picked.route) return;
    hold(globe, picked.route.from);
    hold(globe, picked.route.to);
  });
  let polls = 0;
  let density = 12;
  let shown = 0;

  const isHeli = a => a.cat === 'A7' || helis.has(a.type);
  const isMil = a => (a.flags & 1) === 1;
  const wanted = a => a === picked || ((!a.ground || settings.ground && !prefs.light) && (settings.helicopters || !isHeli(a)) && (settings.military || !isMil(a)));

  function dress(a) {
    const heli = isHeli(a);
    const t = a.type;
    let shape = 'airliner';
    if (heli) shape = 'heli';
    else if (fighters.has(t)) shape = 'fighter';
    else if (heavies.has(t) || a.cat === 'A5') shape = 'heavy';
    else if (jets.has(t)) shape = 'jet';
    else if (a.cat === 'B1' || gliders.has(t)) shape = 'glider';
    else if (a.cat[0] === 'C' || a.cat === 'B2') shape = 'dot';
    else if (props.has(t) || a.cat === 'A1' || (!t && a.gs < 170 && a.alt < 14000)) shape = 'light';
    a.look = shape;
    a.shape = glyphs[shape];
    a.size = { heavy: 1.2, airliner: 1, jet: 0.86, light: 0.78, heli: 0.92, fighter: 0.9, glider: 0.95, dot: 0.5 }[shape];
    const step = heightStep(a.alt);
    a.ink = isMil(a) ? milInk : heli ? heliInk : a.ground ? groundInk : byAltitudeInk[step];
    a.tone = isMil(a) ? tones.mil : heli ? tones.heli : a.ground ? groundTone : byAltitude[step];
    a.tail = a.ground || heli || a.gs < 90 ? 0 : a.alt > 24000 ? 2.6 : 1;
    a.alarm = (a.codes > 1 && alarms[a.code]) || statuses[a.emergency] || '';
    a.notice = notices[a.emergency] || '';
  }

  function ghostOf(a) {
    const b = craft.get(flights.get(a.flight));
    if (b && b !== a) {
      const bits = parseInt(a.hex, 16) ^ parseInt(b.hex, 16);
      if (!(bits & (bits - 1))) {
        if (a.sky && (!b.sky || a.t < b.t)) return a;
        if (b.sky) { flights.set(a.flight, a.hex); return b; }
      }
    }
    flights.set(a.flight, a.hex);
    return null;
  }

  function log(a, now) {
    const r = { v: [a.x, a.y, a.z], t: a.t, hue: a.ground ? 46 : heightStep(a.alt), track: a.track };
    const last = a.trail.at(-1), before = a.trail.at(-2);
    const straight = before && last.hue === r.hue && last.hue === before.hue && r.t - before.t < 240000
      && Math.abs(((r.track - before.track + 540) % 360) - 180) < 1.5 && Math.abs(((r.track - last.track + 540) % 360) - 180) < 1.5;
    if (straight) a.trail.pop();
    a.trail.push(r);
    if (a.trail.length > 400) a.trail.shift();
    a.trailAt = now;
  }

  function put(hex, p, now) {
    let a = craft.get(hex);
    if (!a) {
      a = { hex, born: now, trail: [], trailAt: 0, type: '', cat: '', flags: 0, reg: '', desc: '', op: '', flight: '', squawk: '', code: '', codes: 0, sureAt: -1e9, emergency: '', hdg: null };
      const k = known.get(hex);
      if (k) [a.type, a.cat, a.flags, a.reg] = [k[0], k[1], k[2], k[3]];
      craft.set(hex, a);
    }
    for (const k of ['type', 'cat', 'reg', 'desc', 'op', 'flight']) if (p[k]) a[k] = p[k];
    if (p.flags !== undefined) a.flags = p.flags;
    if (p.type) known.set(hex, [a.type, a.cat, a.flags, a.reg]);
    if (a.t !== undefined && p.t < a.t - 1500) return a;
    if (p.sure) {
      a.codes = p.squawk && p.squawk === a.code ? a.codes + 1 : 1;
      a.code = p.squawk;
      a.emergency = p.emergency;
      a.sureAt = now;
    }
    if (p.squawk !== undefined && (p.sure || now - a.sureAt > 600000)) a.squawk = p.squawk;
    if (p.rate !== undefined) a.rate = p.rate;
    a.mach = p.mach;
    a.ground = p.ground;
    a.alt = p.alt;
    a.gs = p.gs;
    a.track = p.track;
    a.sky = !!p.sky;
    a.limit = a.sky ? wide : 600000;
    move(a, p.lat, p.lon, p.ground && p.gs < 3 ? 0 : p.gs * knots, p.track, p.t, now);
    face(a, p.track, now);
    a.pace = a.pace ? a.pace + (a.gs - a.pace) * 0.2 : a.gs;
    if (now - a.trailAt > 3000 || !a.trail.length) log(a, now);
    dress(a);
    const ghost = a.flight && ghostOf(a);
    if (ghost && ghost !== picked) craft.delete(ghost.hex);
    return a;
  }

  function merge(list, cell) {
    const now = performance.now();
    for (const r of list) {
      if (!r.hex || typeof r.lat !== 'number' || typeof r.lon !== 'number') continue;
      const ground = r.alt_baro === 'ground';
      const a = put(r.hex, {
        lat: r.lat,
        lon: r.lon,
        t: now - (r.seen_pos || 0) * 1000,
        ground,
        alt: ground ? 0 : typeof r.alt_baro === 'number' ? r.alt_baro : typeof r.alt_geom === 'number' ? r.alt_geom : 0,
        gs: typeof r.gs === 'number' ? r.gs : 0,
        track: typeof r.track === 'number' ? r.track : typeof r.true_heading === 'number' ? r.true_heading : null,
        rate: typeof r.baro_rate === 'number' ? r.baro_rate : typeof r.geom_rate === 'number' ? r.geom_rate : null,
        mach: r.mach,
        flight: callsign(r.flight),
        reg: r.r,
        type: r.t,
        desc: r.desc,
        cat: r.category,
        flags: r.dbFlags || 0,
        squawk: r.squawk || '',
        emergency: r.emergency || '',
        op: r.ownOp,
        sure: true,
      }, now);
      if (cell !== undefined) a.cell = cell;
    }
    dirty = true;
  }

  async function snapshot() {
    const d = await from('os', 'states/all?extended=1');
    const now = performance.now();
    for (const s of d.states || []) {
      if (typeof s[5] !== 'number' || typeof s[6] !== 'number' || (s[8] && s[17] > 15)) continue;
      const up = typeof s[7] === 'number' ? s[7] : s[13];
      put(s[0], {
        lat: s[6],
        lon: s[5],
        t: now - Math.max(0, d.time - (s[3] || d.time)) * 1000,
        ground: s[8],
        alt: s[8] ? 0 : (up || 0) * 3.28084,
        gs: (s[9] || 0) * 1.94384,
        track: typeof s[10] === 'number' ? s[10] : null,
        rate: typeof s[11] === 'number' ? s[11] * 196.85 : null,
        flight: callsign(s[1]),
        cat: skyCategory[s[17]],
        squawk: s[14] || '',
        sky: true,
      }, now);
    }
    dirty = true;
  }

  async function worldwide() {
    const last = recall('skyAt', 0);
    await wait(clamp(last + 5 * 60000 - Date.now(), 0, 5 * 60000));
    for (;;) {
      if (!settings.aircraft || away()) { await wait(5000); continue; }
      try {
        await snapshot();
        remember('skyAt', Date.now());
        await wait(skyGap);
      } catch (e) {
        await wait(e.status === 429 ? 40 * 60000 : 120000);
      }
    }
  }

  async function military() {
    await wait(9000);
    for (;;) {
      let gap = 60000;
      if (settings.aircraft && settings.military && !away()) {
        try {
          merge((await from('fi', 'v2/mil')).ac || []);
          gap *= 8;
        } catch { }
      }
      await wait(Math.max(gap, rested('fi')));
    }
  }

  const grid = [];
  for (let row = 0, lat = -58; lat <= 72; lat += 6.2, row++) {
    const n = Math.max(1, Math.round((360 * Math.cos(lat * rad)) / 7));
    for (let i = 0; i < n; i++) {
      const lon = (((-180 + ((i + (row % 2 ? 0.5 : 0)) * 360) / n + 540) % 360) - 180);
      grid.push({ lat, lon, r: 250, last: 0, empty: 0, busy: false, hub: hubs.some(h => angle(h[0], h[1], lat, lon) < 6) });
    }
  }

  function nearby() {
    const { lat, lon } = globe.view;
    const reach = globe.reach() / rad;
    if (reach <= 4.2) return [{ lat, lon, r: clamp(Math.ceil(reach * 66), 25, 250) }];
    const out = [{ lat, lon, r: 250 }];
    for (let i = 0; i < 6; i++) {
      const [la, lo] = ahead(lat, lon, i * 60, 7.2);
      out.push({ lat: la, lon: lo, r: 250 });
    }
    return out;
  }

  const close = () => globe.reach() / rad <= 11;

  function nextCell() {
    if (close()) {
      const list = nearby();
      return list[polls++ % list.length];
    }
    const { lat, lon } = globe.view;
    const now = performance.now();
    let best = null;
    let low = Infinity;
    for (const c of grid) {
      if (c.busy || now - c.last < 60000 || (c.empty > 1 && now - c.last < 600000)) continue;
      const d = angle(lat, lon, c.lat, c.lon);
      if (d > 88) continue;
      const score = c.last + d * 400 - (c.hub && !c.last ? 1e7 : 0);
      if (score < low) { low = score; best = c; }
    }
    return best;
  }

  async function worker(gap, delay) {
    await wait(delay);
    for (;;) {
      await wait(close() ? (calm ? gap * 2.5 : gap) : calm ? gap * 12 : gap * 3);
      if (!settings.aircraft || away()) { await wait(1000); continue; }
      const c = nextCell();
      if (!c) continue;
      c.busy = true;
      let list = null;
      try {
        const la = c.lat.toFixed(3), lo = c.lon.toFixed(3);
        list = (await from('fi', `v3/lat/${la}/lon/${lo}/dist/${c.r}`)).ac || [];
      } catch {
        await wait(Math.max(8000, rested('fi')));
      }
      c.busy = false;
      c.last = performance.now();
      if (!list) continue;
      merge(list, c);
      c.empty = list.length ? 0 : c.empty + 1;
      const seen = new Set(list.map(r => r.hex));
      const centre = unit(c.lon, c.lat);
      const edge = Math.cos((c.r / 60) * 0.9 * rad);
      for (const [hex, a] of craft) {
        if (a.cell === c && !a.sky && !seen.has(hex) && a !== picked && a.x * centre[0] + a.y * centre[1] + a.z * centre[2] > edge) craft.delete(hex);
      }
    }
  }

  async function track() {
    for (;;) {
      await wait(2500);
      if (!picked || away()) continue;
      try { merge((await from('fi', `v2/hex/${picked.hex}`)).ac || []); } catch { await wait(Math.max(4000, rested('fi'))); }
    }
  }

  const end = p => ({ lat: p.latitude ?? p.lat, lon: p.longitude ?? p.lon, code: p.iata_code || p.iata || p.icao_code || p.icao, name: p.municipality || p.location || p.name || '' });

  const routeFinders = [
    async a => {
      const r = (await json('https://api.adsbdb.com/v0/callsign/' + encodeURIComponent(a.flight))).response.flightroute;
      return [r.origin, r.destination];
    },
    async (a, lat, lon) => {
      const body = JSON.stringify({ planes: [{ callsign: a.flight, lat, lng: lon }] });
      const stops = (await from('lol', 'api/0/routeset', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body }))[0]._airports;
      return [stops[0], stops.at(-1)];
    },
  ];

  async function findRoute(a) {
    if (!a.flight || a.route) return;
    for (const find of routeFinders) {
      try {
        const [lat, lon] = where(a);
        const [from, to] = (await find(a, lat, lon)).map(end);
        const detour = km(from.lat, from.lon, lat, lon) + km(lat, lon, to.lat, to.lon);
        if (!(detour < km(from.lat, from.lon, to.lat, to.lon) * 1.2 + 250)) continue;
        a.route = { from, to };
        return;
      } catch { }
    }
  }

  async function findDetails(a) {
    if (a.reg && a.desc && a.op) return;
    try {
      const r = (await json('https://api.adsbdb.com/v0/aircraft/' + a.hex)).response.aircraft;
      a.reg = a.reg || r.registration || '';
      a.type = a.type || r.icao_type || '';
      a.desc = a.desc || [r.manufacturer, r.type].filter(Boolean).join(' ');
      a.op = a.op || r.registered_owner || '';
      dress(a);
      dirty = true;
    } catch { }
  }

  async function findPhoto(a) {
    if (a.photo) return;
    try {
      const p = (await from('ps', `photos/hex/${a.hex}`)).photos[0];
      if (p) a.photo = { src: (p.thumbnail_large || p.thumbnail).src, credit: p.photographer ? `Photo by ${p.photographer}, Planespotters.net` : 'Planespotters.net' };
    } catch { }
  }

  async function findPath(a) {
    if (a.path || performance.now() - (a.pathAsked ?? -1e9) < 60000) return;
    a.pathAsked = performance.now();
    try {
      const d = await from('os', `tracks/all?icao24=${a.hex}&time=0`);
      const lag = Date.now() - performance.now();
      a.path = (d.path || []).filter(p => typeof p[1] === 'number' && typeof p[2] === 'number')
        .map(p => ({ v: unit(p[2], p[1]), t: p[0] * 1000 - lag, hue: p[5] ? 46 : heightStep((p[3] || 0) * 3.28084) }));
    } catch { }
  }

  function wake(a) {
    const last = a.trail.at(-1);
    if (a.wake?.end === last && a.wake.from === a.path) return a.wake;
    const known = a.path || [];
    const since = known.at(-1)?.t ?? -Infinity;
    const rows = [...known, ...a.trail.filter(r => r.t > since + 1000)].map(r => ({ ...r }));
    for (let i = 1; i < rows.length; i++) rows[i].gap = rows[i].t - rows[i - 1].t > 17 * 60000;
    a.wake = join(rows.filter((r, i) => !i || between(rows[i - 1].v, r.v) > 1e-6));
    a.wake.end = last;
    a.wake.from = a.path;
    return a.wake;
  }

  const climbs = new Set(['airliner', 'heavy', 'jet']);
  const paceOf = (a, left) => (climbs.has(a.look) && a.alt < 28000 && left > 400 && a.rate > -300 ? Math.max(a.pace, 430) : a.pace) * 1.852;

  function plan(a, now) {
    if (a.ground || a.pace < 60) return null;
    const p = [here.x, here.y, here.z];
    const nose = a.track === null ? null : a.hdg + turnLeft(a, now);
    const to = a.route?.to;
    if (to) {
      const line = course(p, nose, unit(to.lon, to.lat));
      const speed = paceOf(a, line.len.at(-1) * 6371) / 6371 / 3600000;
      return { line, speed, sure: true };
    }
    if (nose === null) return null;
    const speed = (a.pace * 1.852) / 6371 / 3600000;
    const mins = a.rate < -300 ? clamp(a.alt / -a.rate, 1, 10) : 10;
    return { line: onward(p, nose, speed * mins * 60000), speed };
  }

  function where(a) {
    return toLatLon(at(a, performance.now(), spot));
  }

  const source = {
    kind: 'air',
    near: 3.4,
    id: () => picked?.hex,
    at: () => picked && where(picked),
    close() { picked = way = null; dirty = true; },
    data() {
      const a = picked;
      if (!a) return null;
      const now = performance.now();
      const [lat, lon] = where(a);
      const r = a.route;
      const flown = r && km(r.from.lat, r.from.lon, lat, lon);
      const left = r && km(lat, lon, r.to.lat, r.to.lon);
      const mins = r && !a.ground && a.gs > 80 && (left / paceOf(a, left)) * 60;
      const tags = [];
      if (a.alarm) tags.push({ text: a.alarm, kind: 'bad' });
      if (a.notice) tags.push({ text: a.notice, kind: 'note' });
      if (isMil(a)) tags.push({ text: 'Military', kind: 'mil' });
      if (isHeli(a)) tags.push({ text: 'Helicopter', kind: 'heli' });
      else if (categories[a.cat]) tags.push({ text: categories[a.cat] });
      if (a.ground) tags.push({ text: 'On the ground' });
      const climb = a.rate === null || a.rate === undefined || Math.abs(a.rate) < 150 ? '' : `, ${a.rate > 0 ? 'climbing' : 'descending'} ${num(Math.abs(a.rate))} ft/min`;
      return {
        title: a.flight || a.reg || a.hex.toUpperCase(),
        sub: [model(a), a.reg].filter(Boolean).join(', ') || `Transponder ${a.hex.toUpperCase()}`,
        glyph: a.look,
        tone: a.tone,
        heading: a.track,
        tags,
        media: a.photo,
        trip: r && { from: r.from, to: r.to, progress: flown / (flown + left || 1) },
        rows: [
          ['Arrives', mins ? (mins < 1.5 ? 'any minute now' : `in about ${span(mins)}, at ${clock(Date.now() + mins * 60000)}`) : ''],
          ['Altitude', a.ground ? 'On the ground' : `${num(a.alt)} ft${climb}`],
          ['Speed', `${num(a.gs)} kt, ${prefs.imperial ? `${num(a.gs * 1.15078)} mph` : `${num(a.gs * 1.852)} km/h`}${a.mach ? `, Mach ${a.mach.toFixed(2)}` : ''}`],
          ['Heading', a.track === null ? '' : `${Math.round(a.track)}°, ${compass(a.track)}`],
          ['Operator', a.op],
          ['Squawk', a.squawk],
          ['Position', degrees(lat, lon)],
        ],
        fresh: `Seen ${since(now - a.t)}`,
      };
    },
  };

  function select(a) {
    picked = a;
    way = null;
    dirty = true;
    card.show(source);
    for (const find of [findRoute, findDetails, findPhoto, findPath]) find(a).then(() => { if (picked === a) card.fill(source); });
  }

  function build(now) {
    builtAt = now;
    builtView = globe.mark();
    dirty = false;
    shown = 0;
    layer.begin(now);
    const { width: w, height: h, view, mx } = globe;
    const near = [];
    let seen = 0;
    let put = 0;
    for (const [hex, a] of craft) {
      if (now - a.t > (a.sky ? wide : fresh) && a !== picked) { craft.delete(hex); continue; }
      if (!wanted(a)) continue;
      shown++;
      if (prefs.light && ++put > 2500 && a !== picked && !a.alarm) continue;
      layer.add(a, a.size, a.shape, a.ink, a.tail, -1, a === picked ? 1 : a.alarm ? 2 : 0);
      if (a.look === 'heli') layer.add(a, a.size, glyphs.rotor, a.ink, 0, 1.2, 3);
      globe.project(a.x, a.y, a.z, spot);
      if (spot.depth < 0.05 || spot.x < 0 || spot.x > w || spot.y < 0 || spot.y > h) continue;
      seen++;
      if (view.z > 4.6 && a !== picked && (a.flight || a.reg)) near.push({ item: a, text: a.flight || a.reg });
    }
    layer.end();
    tags.lay(settings.callsigns && near.length <= 500 ? near : [], size * 0.62 + 4, 80);
    const area = mx.R > w / 2 ? w * h : Math.PI * mx.R * mx.R;
    density = clamp(Math.sqrt(area / Math.max(1, seen)) * 0.46, 5, 25);
  }

  let size = 6;
  let lastSave = 0;
  function update(now, dt, quiet) {
    calm = quiet;
    layer.show = settings.aircraft;
    if (!settings.aircraft) {
      tags.lay([]);
      return;
    }
    const moved = !builtView || globe.moved(builtView);
    if (now - builtAt > (quiet && !moved ? 2500 : 500) && (dirty || moved || now - builtAt > 5000 || !quiet)) build(now);
    size += (density - size) * Math.min(1, dt * 3);
    size = Math.min(size, 6.5 + globe.view.z * 3.6);
    layer.size = size;
    layer.glyph = clamp((size - 8) / 4, 0, 1);
    layer.dot = clamp(0.9 + size * 0.035, 1, 1.5);
    if (now - lastSave > 60000) {
      lastSave = now;
      if (now > 30000) requestIdleCallback(() => save(now), { timeout: 5000 });
    }
  }

  function draw(now, dt) {
    if (!settings.aircraft) return times.lay(null);
    let job = null;
    if (picked) {
      at(picked, now, here);
      const tip = [here.x, here.y, here.z];
      const r = picked.route;
      if (!way || now - wayAt > 120) {
        way = plan(picked, now);
        wayAt = now;
      }
      if (way) {
        const { line, speed, sure } = way;
        drawAhead(globe, line, '#a9dcff', { head: tip, strength: sure ? 1 : 0.7 });
        const start = Date.now();
        job = { pace: speed, end: start + line.len.at(-1) / speed, at: t => along(line, (t - Date.now()) * speed) };
      }
      const path = wake(picked);
      if (r) {
        const from = unit(r.from.lon, r.from.lat);
        if (between(from, path.v[0] || tip) > 0.008) drawAhead(globe, course(from, null, path.v[0] || tip), '#a9dcff', { dotted: true, strength: 0.75 });
      }
      if (settings.trails) drawWake(globe, path, tip, flown);
      if (r) for (const p of [r.from, r.to]) drawEnd(globe, p, '#a9dcff');
    }
    times.lay(job);
    times.draw(dt);
    tags.draw(now, dt, size * 0.62 + 4);
  }

  function hit(x, y, reach) {
    if (!settings.aircraft) return null;
    const p = globe.fromScreen(x, y);
    if (!p) return null;
    const now = performance.now();
    const v = unit(p.lon, p.lat);
    const loose = Math.cos(Math.min(1.5, reach / globe.mx.R / 0.5 + 0.06));
    const r = Math.max(reach, layer.glyph * size * 0.6);
    let best = null;
    let low = r * r;
    for (const a of craft.values()) {
      if (a.x * v[0] + a.y * v[1] + a.z * v[2] < loose || !wanted(a)) continue;
      at(a, now, here);
      globe.project(here.x, here.y, here.z, spot);
      if (spot.depth < 0.03) continue;
      const d = (spot.x - x) ** 2 + (spot.y - y) ** 2;
      if (d < low) { low = d; best = a; }
    }
    if (!best) return null;
    return {
      d: low,
      same: best === picked,
      pick: () => select(best),
      tip: [best.flight || best.reg || best.hex.toUpperCase(), [model(best), best.ground ? 'on the ground' : `${num(best.alt)} ft`].filter(Boolean).join(', ')],
      at: () => { at(best, performance.now(), here); return globe.project(here.x, here.y, here.z, spot); },
    };
  }

  async function search(q) {
    const t = q.toLowerCase();
    const out = [];
    for (const a of craft.values()) {
      if (`${a.flight} ${a.reg} ${a.hex} ${a.type} ${a.desc}`.toLowerCase().includes(t)) out.push(a);
      if (out.length >= 5) break;
    }
    if (!out.length && /^[a-z0-9-]{3,10}$/.test(t)) {
      for (const by of ['callsign', 'registration', 'hex']) {
        try {
          const list = (await from('fi', `v2/${by}/${encodeURIComponent(q.trim())}`)).ac || [];
          if (!list.length) continue;
          merge(list);
          for (const r of list) if (craft.has(r.hex)) out.push(craft.get(r.hex));
          break;
        } catch { }
      }
    }
    return out.slice(0, 5).map(a => ({
      kind: 'Flight',
      glyph: a.look,
      tone: a.tone,
      title: a.flight || a.reg || a.hex.toUpperCase(),
      sub: [model(a), a.reg, a.op].filter(Boolean).join(', '),
      go: () => { select(a); return [...where(a), Math.max(globe.view.z, source.near)]; },
    }));
  }

  const asked = new Map();
  function get(hex) {
    const a = craft.get(hex);
    const now = performance.now();
    if (!a) {
      if (now - (asked.get(hex) ?? -1e9) > 15000) {
        asked.set(hex, now);
        from('fi', `v2/hex/${hex}`).then(d => merge(d.ac || [])).catch(() => { });
      }
      return null;
    }
    const trip = a.route ? `, ${a.route.from.code} to ${a.route.to.code}` : '';
    return {
      title: a.flight || a.reg || hex.toUpperCase(),
      sub: `${a.ground ? 'On the ground' : `${num(a.alt)} ft`}, ${num(a.gs)} kt${trip}`,
      glyph: a.look,
      tone: a.tone,
      heading: a.track,
      go: () => { select(a); return [...where(a), Math.max(globe.view.z, source.near)]; },
    };
  }

  function save(now) {
    const wall = Date.now();
    const rows = [];
    for (const a of craft.values()) {
      if (a.ground || rows.length >= 13000) continue;
      const [lat, lon] = toLatLon(a);
      rows.push([a.hex, +lat.toFixed(4), +lon.toFixed(4), Math.round(a.alt), Math.round(a.gs), a.track === null ? null : Math.round(a.track), a.flight, a.type, a.cat, a.flags, Math.round(wall - (now - a.t)), a.reg, a.sky ? 1 : 0]);
    }
    remember('aircraftCache', rows);
    remember('aircraftKinds', Object.fromEntries([...known].slice(-16000)));
  }

  function restore() {
    const wall = Date.now();
    const now = performance.now();
    for (const r of recall('aircraftCache', [])) {
      const age = wall - r[10];
      if (age < 0 || age > wide - 120000) continue;
      put(r[0], { lat: r[1], lon: r[2], t: now - age, ground: false, alt: r[3], gs: r[4], track: r[5], flight: callsign(r[6]), type: r[7], cat: r[8], flags: r[9], reg: r[11], sky: !!r[12] || age > 300000 }, now);
    }
  }

  restore();
  worldwide();
  military();
  track();
  worker(1100, 400);

  return { update, draw, hit, search, get, count: () => shown, refresh: () => { dirty = true; builtAt = -1e9; } };
}
