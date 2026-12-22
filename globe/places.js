import { distance, heat, prefs, speed } from './util.js';
import { sunVector, unit, mapFont } from './globe.js';
import { arc, label } from './routes.js';
import { icon } from './icons.js';
import { tones } from './glyphs.js';
import { clamp, esc, json, km, num, rad, recall, remember, setText, span } from './util.js';

const hour = 3600000;
const day = 24 * hour;
const maxPlaces = 6;

const formats = new Map();
function format(tz) {
  const key = prefs.h12 ? tz + ' 12' : tz;
  if (!formats.has(key)) {
    const f = o => new Intl.DateTimeFormat('en-GB', { timeZone: tz, ...o });
    formats.set(key, {
      time: f(prefs.h12 ? { hour: 'numeric', minute: '2-digit', hour12: true } : { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
      date: f({ weekday: 'long', day: 'numeric', month: 'long' }),
      parts: f({ year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' }),
    });
  }
  return formats.get(key);
}

function offset(tz, t) {
  const p = Object.fromEntries(format(tz).parts.formatToParts(t).map(x => [x.type, +x.value]));
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - t) / 60000) * 60000;
}

function height(v, t) {
  const s = sunVector(t);
  return Math.asin(clamp(v[0] * s[0] + v[1] * s[1] + v[2] * s[2], -1, 1)) / rad;
}

function crossing(v, from, to, level) {
  const up = height(v, to) > level;
  for (let i = 0; i < 12; i++) {
    const mid = (from + to) / 2;
    if (height(v, mid) > level === up) to = mid;
    else from = mid;
  }
  return to;
}

function nextSun(v, t) {
  const up = height(v, t) > -0.83;
  for (let a = t; a < t + day; a += hour / 2) {
    if (height(v, a + hour / 2) > -0.83 !== up) return { rise: !up, at: crossing(v, a, a + hour / 2, -0.83) };
  }
  return { up };
}

const shades = [[-12, [17, 28, 54]], [-5, [52, 62, 112]], [-0.5, [235, 142, 84]], [5, [255, 206, 136]], [14, [126, 196, 255]], [40, [176, 222, 255]]];
function shade(el) {
  let k = 0;
  while (k < shades.length - 2 && el > shades[k + 1][0]) k++;
  const [a, p] = shades[k], [b, q] = shades[k + 1];
  const t = clamp((el - a) / (b - a), 0, 1);
  return `rgb(${p.map((c, i) => Math.round(c + (q[i] - c) * t)).join(',')})`;
}

function strip(p, t) {
  const start = Math.floor((t + p.shift) / day) * day - p.shift;
  const stops = [];
  for (let i = 0; i <= 48; i++) stops.push(`${shade(height(p.v, start + (i * day) / 48))} ${((i / 48) * 100).toFixed(1)}%`);
  return { css: `linear-gradient(90deg,${stops.join(',')})`, at: ((t - start) / day) * 100 };
}

const still = matchMedia('(prefers-reduced-motion: reduce)');
const codes = [[0, 'Clear'], [1, 'Mostly clear'], [2, 'Partly cloudy'], [3, 'Overcast'], [48, 'Fog'], [57, 'Drizzle'], [67, 'Rain'], [77, 'Snow'], [82, 'Showers'], [86, 'Snow showers'], [99, 'Thunderstorm']];
const weatherText = c => (codes.find(k => c <= k[0]) || [0, 'Unsettled'])[1];
function weatherIcon(c, light) {
  if (c <= 1) return light ? 'sun' : 'moon';
  if (c === 2) return light ? 'partly' : 'cloud';
  if (c === 3) return 'cloud';
  if (c <= 48) return 'fog';
  if (c >= 95) return 'storm';
  return (c >= 71 && c <= 77) || c === 85 || c === 86 ? 'snow' : 'rain';
}

export function createPlaces({ ui, globe, settings, card }) {
  const el = document.createElement('section');
  el.id = 'place';
  el.className = 'panel';
  el.innerHTML = '<h2></h2><time></time><p class="date"></p><div class="sky"><i></i></div><div class="line sun"></div><div class="line wx"></div><p class="gap"></p>';
  const dots = document.createElement('div');
  dots.id = 'places';
  ui.prepend(dots);
  ui.append(el);
  const find = s => el.querySelector(s);
  const title = find('h2'), time = find('time'), date = find('.date'), sky = find('.sky'), sun = find('.sun'), wx = find('.wx'), gap = find('.gap');

  const spot = { x: 0, y: 0, depth: 0 };
  let list = [];
  let arcs = [];
  let focused = null;
  let filled = '';
  let onChange = () => { };

  const home = () => list.find(p => p.name === 'Home') || list[0];

  globe.fit(0, () => {
    for (const p of list) if (p.x != null) globe.hold(p.x - 12, p.y - 12, p.x - 12 + p.w, p.y + 12);
  });

  function compare(p, q) {
    const d = (p.shift - q.shift) / hour;
    if (!d) return 'same time';
    const h = Math.abs(d);
    const text = h === 1 ? '1 hour' : `${+h.toFixed(1)} hours`;
    return `${text} ${d > 0 ? 'ahead' : 'behind'}`;
  }

  function tick() {
    const t = Date.now();
    for (const p of list) {
      const f = format(p.tz);
      p.clock = f.time.format(t);
      setText(p.dot.lastChild, p.clock);
      p.w = p.dot.offsetWidth;
      p.sec = String(new Date(t).getUTCSeconds()).padStart(2, '0');
      if (p.checked && t - p.checked < 60000) continue;
      p.checked = t;
      p.shift = offset(p.tz, t);
      p.date = f.date.format(t);
      p.el = height(p.v, t);
      p.sun = nextSun(p.v, t);
      p.strip = strip(p, t);
    }
    if (focused) fill();
  }

  function sunText(p) {
    if (!p.sun.at) return p.sun.up ? 'Sun stays up today' : 'Sun stays down today';
    return `${p.sun.rise ? 'Sunrise' : 'Sunset'} ${format(p.tz).time.format(p.sun.at)}`;
  }

  function fill() {
    const p = focused;
    setText(title, p.name);
    const now = `${p.clock}<small>${p.sec}</small>`;
    if (time.innerHTML !== now) time.innerHTML = now;
    setText(date, p.date);
    const key = `${p.name}|${p.checked}|${p.weather?.code}|${p.weather?.temp}|${settings.weather}`;
    if (key === filled) return;
    filled = key;
    sky.style.background = p.strip.css;
    sky.firstChild.style.left = p.strip.at + '%';
    sun.innerHTML = `${icon(p.el > -0.83 ? 'sun' : 'moon')}<span>${sunText(p)}</span><em>${p.sun.at ? `in ${span((p.sun.at - Date.now()) / 60000)}` : ''}</em>`;
    const w = p.weather;
    wx.hidden = !settings.weather;
    wx.innerHTML = w ? `${icon(weatherIcon(w.code, w.light))}<span>${heat(w.temp)}°, ${weatherText(w.code).toLowerCase()}</span><em>wind ${speed(w.wind)}</em>` : `${icon('cloud')}<span>Getting the weather</span>`;
    const h = home();
    setText(gap, p === h ? '' : `${cap(compare(p, h))} ${compare(p, h) === 'same time' ? 'as' : compare(p, h).endsWith('ahead') ? 'of' : ''} ${h.name}, ${num(km(p.lat, p.lon, h.lat, h.lon))} km away`.replace(/ +/g, ' '));
  }
  const cap = t => t[0].toUpperCase() + t.slice(1);

  function link() {
    const h = home();
    arcs = list.filter(p => p !== h).map(p => {
      const line = arc(h.v, p.v, 0.07);
      return { p, line, text: distance(km(h.lat, h.lon, p.lat, p.lon)) };
    });
  }

  function marker(p) {
    const dot = document.createElement('div');
    dot.className = 'place';
    dot.innerHTML = '<i></i><b></b><span></span>';
    setText(dot.children[1], p.name);
    dots.append(dot);
    return dot;
  }

  function set(next) {
    blur();
    dots.replaceChildren();
    list = next.slice().sort((a, b) => (b.name === 'Home') - (a.name === 'Home')).map(p => ({ ...p, v: unit(p.lon, p.lat), checked: 0, dot: marker(p) }));
    tick();
    link();
    onChange();
    refresh();
  }

  const store = () => remember('points', list.map(({ name, lat, lon, tz }) => ({ name, lat, lon, tz })));

  async function refresh() {
    if (!list.length) return;
    try {
      const q = k => list.map(p => p[k]).join(',');
      const got = await json(`https://api.open-meteo.com/v1/forecast?latitude=${q('lat')}&longitude=${q('lon')}&current=temperature_2m,weather_code,wind_speed_10m,is_day&wind_speed_unit=kmh`);
      [got].flat().forEach((r, i) => {
        const c = r.current;
        if (list[i]) list[i].weather = { temp: Math.round(c.temperature_2m), code: c.weather_code, wind: Math.round(c.wind_speed_10m), light: c.is_day === 1 };
      });
    } catch { }
  }

  async function zoneFor(lat, lon) {
    try {
      return (await json(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m&timezone=auto`)).timezone;
    } catch {
      return Intl.DateTimeFormat().resolvedOptions().timeZone;
    }
  }

  async function add(mode, name, lat, lon, tz) {
    const entry = { name: mode === 'home' ? 'Home' : name, lat, lon, tz: tz || await zoneFor(lat, lon) };
    const next = list.slice();
    const i = next.findIndex(p => p.name === entry.name);
    if (i >= 0) next[i] = entry;
    else if (mode === 'home') next.unshift(entry);
    else if (next.length < maxPlaces) next.push(entry);
    set(next);
    store();
  }

  function remove(i) {
    if (!list[i] || list.length < 2) return;
    set(list.filter((_, k) => k !== i));
    store();
  }

  function project(v) {
    globe.project(v[0], v[1], v[2], spot);
    return spot.depth > 0 || Math.hypot(spot.x - globe.mx.cx, spot.y - globe.mx.cy) > globe.mx.R;
  }

  function drawArcs(now) {
    if (!settings.points) return;
    const fade = clamp(3.4 - globe.view.z, 0, 1);
    if (!fade || !arcs.length) return;
    const { pen } = globe;
    pen.lineCap = 'round';
    pen.lineJoin = 'round';
    for (const { line, text, p } of arcs) {
      const n = line.length - 1;
      const at = line.map(v => (project(v) ? [spot.x, spot.y] : null));
      const draw = (from, to) => {
        pen.beginPath();
        let down = false;
        for (let i = from; i <= to; i++) {
          const q = at[i];
          if (q && down) pen.lineTo(q[0], q[1]);
          else if (q) pen.moveTo(q[0], q[1]);
          down = !!q;
        }
      };
      draw(0, n);
      pen.strokeStyle = `rgba(3,7,13,${0.35 * fade})`;
      pen.lineWidth = 3.5;
      pen.stroke();
      pen.strokeStyle = `rgba(255,255,255,${0.5 * fade})`;
      pen.lineWidth = 1.3;
      pen.stroke();
      const turn = (now % 14000) / 7000;
      const back = turn > 1;
      const s = back ? 2 - turn : turn;
      const head = (s * s * (3 - 2 * s)) * n;
      for (let i = 0; i < 12 && !still.matches; i++) {
        const k = back ? head + i * 0.9 : head - i * 0.9;
        const a = at[clamp(Math.floor(k), 0, n)], b = at[clamp(Math.floor(k) + 1, 0, n)];
        if (!a || !b || k < 0 || k > n) continue;
        const t = k - Math.floor(k);
        pen.fillStyle = `rgba(255,255,255,${(1 - i / 12) ** 2 * fade})`;
        pen.beginPath();
        pen.arc(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 2.3 - i * 0.13, 0, Math.PI * 2);
        pen.fill();
      }
      const m = Math.round(n / 2);
      const a = at[m - 2], b = at[m + 2], c = at[m];
      if (focused || !a || !b || !c || c[0] < 120 || c[0] > globe.width - 120 || c[1] < 60 || c[1] > globe.height - 60 || Math.hypot(at[4]?.[0] - at[n - 4]?.[0], at[4]?.[1] - at[n - 4]?.[1]) < 170) continue;
      let tilt = Math.atan2(b[1] - a[1], b[0] - a[0]);
      if (Math.abs(tilt) > Math.PI / 2) tilt += Math.PI;
      const steep = Math.abs(Math.sin(tilt)) > 0.75;
      const side = c[0] > globe.width / 2 ? -1 : 1;
      pen.save();
      pen.translate(c[0], c[1]);
      if (!steep) pen.rotate(tilt);
      pen.globalAlpha = fade * 0.95;
      pen.textAlign = steep ? (side > 0 ? 'left' : 'right') : 'center';
      label(pen, `${text}, ${compare(p, home())}`, steep ? side * 12 : 0, steep ? 4 : -11, '#e8f0f8', `400 semi-condensed 12.5px ${mapFont}`);
      pen.restore();
    }
  }

  function drawDots(now) {
    const beat = (now % 2600) / 2600;
    if (!settings.points && focused) blur();
    for (const p of list) {
      globe.project(p.v[0], p.v[1], p.v[2], spot);
      const { x, y, depth } = spot;
      const fade = settings.points && x > -200 && x < globe.width + 200 && y > -40 && y < globe.height + 40 ? clamp((depth - 0.04) * 4, 0, 1) : 0;
      p.x = fade > 0.4 ? x : null;
      p.y = y;
      if (fade !== p.fade) p.dot.style.opacity = p.fade = fade;
      if (p === focused) follow(x, y, fade);
      if (!fade) continue;
      p.dot.style.transform = `translate(${x.toFixed(2)}px,${y.toFixed(2)}px)`;
      if (!still.matches) {
        const { pen } = globe;
        pen.strokeStyle = `rgba(255,255,255,${0.6 * (1 - beat) * fade})`;
        pen.lineWidth = 1.5;
        pen.beginPath();
        pen.arc(x, y, 5 + beat * 17, 0, Math.PI * 2);
        pen.stroke();
      }
    }
  }

  function follow(x, y, fade) {
    el.style.opacity = fade;
    if (!fade) return;
    const { pen, width, height: tall } = globe;
    const w = el.offsetWidth, h = el.offsetHeight;
    const left = x + 34 + w > width - 330;
    const bx = left ? x - 34 - w : x + 34;
    const by = clamp(y - h / 2, 12, tall - h - 12);
    pen.strokeStyle = 'rgba(255,255,255,0.5)';
    pen.lineWidth = 1;
    pen.beginPath();
    pen.moveTo(x + (left ? -8 : 8), y);
    pen.lineTo(left ? bx + w : bx, clamp(y, by + 14, by + h - 14));
    pen.stroke();
    el.style.transform = `translate(${bx.toFixed(1)}px,${by.toFixed(1)}px)`;
  }

  function focus(name) {
    const p = list.find(q => q.name === name);
    if (!p) return;
    blur();
    card.close();
    focused = p;
    filled = '';
    fill();
    p.dot.classList.add('on');
    el.classList.add('show');
  }

  function blur() {
    focused?.dot.classList.remove('on');
    focused = null;
    el.classList.remove('show');
  }

  function hit(x, y, reach) {
    if (!settings.points) return null;
    for (const p of list) {
      if (p.x === null) continue;
      const d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d < Math.max(reach, 16) ** 2) return { d: -1, pick: () => (focused === p ? blur() : focus(p.name)), tip: null };
    }
    return null;
  }

  function get(name) {
    const p = list.find(q => q.name === name);
    if (!p) return null;
    const w = p.weather;
    return {
      title: p.name,
      sub: [settings.weather && w && `${w.temp}°, ${weatherText(w.code).toLowerCase()}`, sunText(p).toLowerCase()].filter(Boolean).join(', '),
      tone: tones.place,
      time: p.clock,
      strip: p.strip,
      go: () => { focus(p.name); return [p.lat, p.lon, Math.max(globe.view.z, 2.4)]; },
    };
  }

  setInterval(tick, 1000);
  setInterval(refresh, 10 * 60000);

  return {
    async load() {
      const saved = recall('points', null);
      set(saved?.length ? saved : await json('./points.json').catch(() => []));
    },
    add, remove, focus, blur, hit, get, drawArcs, drawDots, refresh,
    focused: () => focused,
    list: () => list,
    full: () => list.length >= maxPlaces,
    html: () => list.map((p, i) => {
      const w = settings.weather && p.weather;
      const sub = [p.clock, w && `${w.temp}°, ${weatherText(w.code).toLowerCase()}`].filter(Boolean).join(', ');
      const home = p.name === 'Home';
      return `<div class="loc${home ? ' home' : ''}" data-act="loc:go:${i}">${icon(home ? 'home' : 'place')}<div class="what"><b>${esc(p.name)}</b><span>${esc(sub)}</span></div>${list.length > 1 ? `<button class="ib small" data-act="loc:x:${i}" aria-label="Remove ${esc(p.name)}" title="Remove">${icon('close')}</button>` : ''}</div>`;
    }).join(''),
    onChange(f) { onChange = f; },
  };
}
