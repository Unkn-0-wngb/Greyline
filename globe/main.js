import { createGlobe, unit, wrap } from './globe.js';
import { createEarth } from './earth.js';
import { createMarks } from './marks.js';
import { createCard } from './card.js';
import { createAircraft } from './aircraft.js';
import { createShips } from './ships.js';
import { createSatellites } from './space.js';
import { createCameras } from './cameras.js';
import { createLayout } from './layout.js';
import { createPlugins } from './plugins.js';
import { createPlaces } from './places.js';
import { createPins } from './pins.js';
import { createSearch } from './search.js';
import { createNotes } from './notes.js';
import { createPlayer } from './player.js';
import { createQuick } from './quick.js';
import { createSteam } from './steam.js';
import { glyph, tones } from './glyphs.js';
import { icon, logo } from './icons.js';
import { clamp, distance, esc, num, post, prefs, rad, recall, remember, rest, setText } from './util.js';
import { createIntro } from './intro.js';

const $ = id => document.getElementById(id);
const query = new URLSearchParams(location.search);
const inset = (query.get('inset') || '0,0,0,0').split(',').map(Number);
const ui = $('ui');
const canvases = [$('earth'), $('map'), $('marks'), $('names')];
const holdTime = 3000;

function setInset(edges) {
  const [left, , right, bottom] = edges.map(v => v / (devicePixelRatio || 1) + 'px');
  ui.style.setProperty('--l', left);
  ui.style.setProperty('--r', right);
  ui.style.setProperty('--b', bottom);
}
setInset(inset);

let style = query.get('style') || 'auto';
const settings = {
  spin: 1, points: true, sun: true, aircraft: true, helicopters: true, military: true, ground: false, trails: true,
  weather: true, lights: true, shooting: true, autoZoom: true, satellites: true, satGeo: false, satCams: false, ships: true, cameras: true, liveOnly: false,
  clouds: true, callsigns: true, boatNames: true, discord: true, telegram: true, steam: true, steamActivity: true, bots: false, msgText: true, autoPlayer: true,
  quality: 'full', accent: 'amber', panel: 'solid',
  ...recall('globeSettings', {}),
};

const globe = createGlobe($('map'), $('names'));
const { view } = globe;
const earth = createEarth($('earth'), globe, settings);
const marks = createMarks($('marks'), globe);

const layers = {};
const pins = createPins({ ui, sources: layers });
const card = createCard({ ui, pins });
const parts = { ui, globe, marks, settings, card, changed: () => render() };
layers.cam = parts.cams = createCameras(parts);
layers.ship = createShips(parts);
layers.air = createAircraft(parts);
layers.sat = createSatellites(parts);
const places = layers.place = createPlaces(parts);
const dock = $('dock');
$('side').hidden = !query.has('main');
const quick = createQuick({ side: $('side') });
const notes = createNotes({ dock, settings, counted: quick.count });
const player = createPlayer({ dock, settings });
const steam = createSteam({ dock });
const drawn = [layers.cam, layers.ship, layers.air, layers.sat];
Object.assign(window, { globe, settings, layers });

const panels = '#settings, #search .open, #search .box, #pins, #card, #dock, #pull, #corner, #credit, #place, .camwin';
globe.fit(0, () => {
  for (const el of document.querySelectorAll(panels)) {
    const s = getComputedStyle(el);
    if (s.visibility === 'hidden' || +s.opacity < 0.2) continue;
    const r = el.getBoundingClientRect();
    if (r.width && r.height) globe.hold(r.left - 6, r.top - 6, r.right + 6, r.bottom + 6);
  }
});

let host = null;
let askedAt = -1e9;
let tab = localStorage.getItem('settingsTab') || 'map';
let shownLocs = '';
let shownSpace = '';
let shownPals = '';
let everyone = null;
let palsAsked = -1e9;

function ask() {
  askedAt = performance.now();
  post({ t: 'hostinfo' });
}

function showTab(name) {
  if (!$('tab-' + name)) name = 'map';
  tab = name;
  localStorage.setItem('settingsTab', name);
  for (const el of ui.querySelectorAll('.tab')) {
    const on = el.dataset.act === 'tab:' + name;
    el.classList.toggle('on', on);
    el.setAttribute('aria-selected', on);
    if (on) setText($('tabname'), el.textContent);
  }
  for (const el of ui.querySelectorAll('.page')) el.hidden = el.id !== 'tab-' + name;
  if (name === 'msgs') {
    palsAsked = performance.now();
    post({ t: 'steam', v: 'everyone' });
  }
}

let vencordAt = 0;
let vencordSteps = false;
const vencordNotes = {
  linked: ['good', 'Connected'],
  running: ['wait', 'Setup is running in its own window'],
  ready: ['wait', 'Restart Discord to link it'],
  unbuilt: ['', 'Plugin added, not built yet'],
  old: ['', 'The plugin needs an update'],
  missing: ['', 'Vencord found, plugin not added yet'],
  official: ['', "This Vencord can't load extra plugins"],
  novencord: ['', 'Needs Vencord, a Discord mod'],
  nodiscord: ['', "Discord isn't installed"],
};
const vencordButtons = {
  running: ['Check again', 'do:vencordcheck'],
  ready: ['Check again', 'do:vencordcheck'],
  unbuilt: ['Finish setup', 'do:vencordsetup'],
  old: ['Update plugin', 'do:vencordsetup'],
  missing: ['Add plugin', 'do:vencordsetup'],
  official: ['Set up for me', 'do:vencordsetup'],
  novencord: ['Set up for me', 'do:vencordsetup'],
  nodiscord: ['Get Discord', 'link:getdiscord'],
};

function state(id, tone, text) {
  const html = tone ? `<i class="dot ${tone}"></i>${esc(text)}` : esc(text);
  for (const el of each(id)) el.innerHTML = html;
}

function each(id) {
  return ui.querySelectorAll(`#${id}, [data-state="${id}"]`);
}

const search = createSearch({
  ui,
  layers,
  goTo: flyTo,
  goPlace(p) {
    card.close();
    flyTo(p.lat, p.lon, p.z);
  },
  async savePlace(mode, p) {
    await places.add(mode, p.title, p.lat, p.lon, p.tz);
    card.close();
    flyTo(p.lat, p.lon, 4.5);
  },
  saveKey(k, mode) {
    if (mode === 'proxy') layers.cam.setProxy(k);
    else if (mode === 'windy') layers.cam.setKey(k);
    else post({ t: 'key', name: mode, v: k });
    render();
  },
});

function resize() {
  const dpr = devicePixelRatio || 1;
  for (const c of canvases) {
    const k = c.id === 'earth' && prefs.light ? 0.75 : 1;
    c.width = Math.round(innerWidth * dpr * k);
    c.height = Math.round(innerHeight * dpr * k);
  }
  globe.resize(innerWidth, innerHeight, dpr);
}
addEventListener('resize', resize);
resize();
const accents = { amber: '#ffc46b', coral: '#ff9575', rose: '#f59ac0', sky: '#7cc4ff', mint: '#74deb2', lilac: '#b9a5ff' };
const shades = { solid: 0.96, soft: 0.86, clear: 0.74 };
const notes4quality = { full: 'Sharpest map and every plane', balanced: 'Uses less memory for map pictures', light: 'Fewer planes, a lower frame rate and less memory' };
const kept = ['globeSettings', 'points', 'pins', 'camwins', 'dockTucked', 'pinsMin', 'notesMin', 'playerOpen', 'steamOpen', 'settingsTab', 'welcomed'];

function paintLook() {
  const root = document.documentElement.style;
  root.setProperty('--lamp', accents[settings.accent] || accents.amber);
  root.setProperty('--panel', `rgba(9, 13, 20, ${shades[settings.panel] || shades.solid})`);
}
paintLook();

const layout = createLayout({ ui, screen: query.get('screen') || 'screen', main: query.has('main') });
layout.apply();
const plugins = createPlugins({ ui, layout, settings });
const intro = createIntro({ ui, changed: () => render(), arrange: () => run('arrange:start') });
let asking = '';

let dragging = null;
let vx = 0;
let vy = 0;
let lastTouch = -1e9;
let lastHover = -1e9;
let wheelLeft = 0;
let wheelX = 0;
let wheelY = 0;
let fly = null;
let spin = 1;

function flyTo(lat, lon, z) {
  const from = unit(view.lon, view.lat);
  const to = unit(lon, clamp(lat, -84, 84));
  const turn = Math.acos(clamp(from[0] * to[0] + from[1] * to[1] + from[2] * to[2], -1, 1));
  const z1 = z ?? Math.max(1.6, view.z);
  const fits = Math.log2((globe.width * 0.45) / (Math.max(turn, 0.001) * globe.height * 0.46));
  const dip = Math.max(0, Math.min(view.z, z1) - Math.max(0.2, fits));
  fly = { from, to, turn, z0: view.z, z1, dip, at: performance.now(), time: clamp(900 + turn * 900 + dip * 260 + Math.abs(z1 - view.z) * 160, 900, 4200) };
  vx = vy = wheelLeft = 0;
}

function flyStep(now) {
  const t = clamp((now - fly.at) / fly.time, 0, 1);
  const s = t < 0.5 ? 4 * t * t * t : 1 - (2 - 2 * t) ** 3 / 2;
  const n = Math.sin(fly.turn);
  const a = n > 1e-5 ? Math.sin((1 - s) * fly.turn) / n : 1 - s;
  const b = n > 1e-5 ? Math.sin(s * fly.turn) / n : s;
  const p = fly.from.map((v, i) => v * a + fly.to[i] * b);
  view.lon = Math.atan2(p[1], p[0]) / rad;
  view.lat = Math.asin(clamp(p[2], -1, 1)) / rad;
  view.z = fly.z0 + (fly.z1 - fly.z0) * s - fly.dip * Math.sin(Math.PI * s) ** 1.5;
  globe.clamp();
  lastTouch = now;
  if (t === 1) fly = null;
}

function closest(x, y, reach) {
  let best = places.hit(x, y, reach);
  for (const l of drawn) {
    const h = l.hit(x, y, reach);
    if (h && (!best || h.d < best.d)) best = h;
  }
  return best;
}

function press(x, y) {
  fly = null;
  if (!globe.fromScreen(x, y)) {
    places.blur();
    dragging = { away: true, x, y, from: [x, y], at: performance.now() };
    return;
  }
  const now = performance.now();
  dragging = { x, y, from: [x, y], at: now, moved: now };
  vx = vy = 0;
  lastTouch = now;
}

function pull(x, y) {
  const d = dragging;
  if (d.away) return;
  const now = performance.now();
  if (Math.hypot(x - d.from[0], y - d.from[1]) > 6) card.stopFollow();
  const dt = Math.max(1, now - d.moved) / 1000;
  const dx = x - d.x, dy = y - d.y;
  globe.rotateBy(dx, dy);
  vx = clamp(vx * 0.6 + (dx / dt) * 0.4, -2500, 2500);
  vy = clamp(vy * 0.6 + (dy / dt) * 0.4, -2500, 2500);
  d.x = x;
  d.y = y;
  d.moved = lastTouch = now;
}

function release() {
  const d = dragging;
  dragging = null;
  const now = performance.now();
  if (Math.hypot(d.x - d.from[0], d.y - d.from[1]) < 6 && now - d.at < 600) {
    vx = vy = 0;
    const h = tip || closest(d.x, d.y, d.away ? 10 : 13);
    if (!h) {
      places.blur();
      card.close();
    } else {
      if (h.d >= 0) places.blur();
      if (h.same) card.close();
      else h.pick();
    }
    hideTip();
  }
  if (!d.away) {
    if (now - d.moved > 80) vx = vy = 0;
    lastTouch = now;
  }
}

let tip = null;
const tipEl = $('tip');
function hideTip() {
  tip = null;
  tipEl.classList.remove('show');
}

let looked = 0;
let looking = false;
function look(now) {
  looked = now;
  looking = false;
  const h = closest(...pointer, 9);
  if (!h?.tip || h.same) return hideTip();
  tip = h;
  setText(tipEl.firstElementChild, h.tip[0]);
  setText(tipEl.lastElementChild, h.tip[1] || '');
  tipEl.classList.add('show');
}

function placeTip() {
  if (!tip) return;
  const p = tip.at();
  if (Math.hypot(p.x - pointer[0], p.y - pointer[1]) > 26) {
    looking = true;
    return hideTip();
  }
  const left = p.x + 20 + tipEl.offsetWidth > globe.width - 12;
  tipEl.style.transform = `translate(${(left ? p.x - 16 - tipEl.offsetWidth : p.x + 16).toFixed(1)}px,${(p.y - tipEl.offsetHeight / 2).toFixed(1)}px)`;
}

let held = null;
let hot = null;
let hinting = 0;
let pointer = [0, 0];
const hint = $('hint');

function control(x, y) {
  const el = document.elementFromPoint(x, y);
  if (!el || !ui.contains(el) || el === ui) return null;
  return el.closest('[data-act]') || ui;
}

function setHot(el) {
  if (hot === el) return;
  hot?.classList.remove('hot');
  hot = el === ui ? null : el;
  hot?.classList.add('hot');
  clearTimeout(hinting);
  hint.classList.remove('show');
  if (hot?.matches('.ib, .vol, .cover, .swatches button')) hinting = setTimeout(() => explain(hot), 450);
}

function explain(el) {
  const r = el.getBoundingClientRect();
  setText(hint, el.getAttribute('aria-valuetext') || el.getAttribute('aria-label'));
  const above = r.top - hint.offsetHeight - 6;
  const below = r.bottom + 6;
  let x = clamp(r.left + (r.width - hint.offsetWidth) / 2, 8, innerWidth - hint.offsetWidth - 8);
  let y = above < 8 || el.closest('#player') && below + hint.offsetHeight < innerHeight - 8 ? below : above;
  if (el.id === 'pull') {
    x = r.right + 10;
    y = r.top + (r.height - hint.offsetHeight) / 2;
  }
  hint.style.left = x + 'px';
  hint.style.top = y + 'px';
  hint.classList.add('show');
}

function slide(el, x, done) {
  const r = el.getBoundingClientRect();
  const part = clamp((x - r.left) / r.width, 0, 1);
  const what = el.dataset.act.slice(7);
  if (what !== 'spin') {
    player.slide(what, part, done);
    if (what === 'volume') explain(el);
    return;
  }
  settings.spin = Math.round(part * 30) / 10;
  remember('globeSettings', settings);
  render();
}

function down(x, y) {
  pointer = [x, y];
  lastHover = performance.now();
  if (layout.arranging() && !document.elementFromPoint(x, y)?.closest('#arrange')) {
    layout.grab(x, y);
    return;
  }
  if (plugins.down(x, y)) return;
  held = control(x, y);
  if (notes.typing() && !notes.holds(held)) notes.stop();
  if (steam.typing() && !steam.holds(held)) steam.stop();
  if (player.typing() && !player.holds(held)) player.stop();
  if (!held) return press(x, y);
  const act = held.dataset.act || '';
  if (act.startsWith('slider:')) slide(held, x);
  else if (act.startsWith('camdrag:')) layers.cam.dragStart(act.slice(8), x, y);
  else if (act.startsWith('pin:go:')) pins.grab(+act.slice(7), held, y);
}

function move(x, y) {
  pointer = [x, y];
  if (layout.drag(x, y)) return;
  if (plugins.move(x, y)) return;
  if (dragging) return pull(x, y);
  const act = held?.dataset.act || '';
  if (act.startsWith('slider:')) slide(held, x);
  else if (act.startsWith('camdrag:')) layers.cam.dragMove(x, y);
  else if (act.startsWith('pin:go:')) pins.drag(y);
}

function up() {
  if (layout.drop()) return;
  if (plugins.up(...pointer)) return;
  if (dragging) return release();
  if (!held) return;
  const el = held;
  held = null;
  const act = el.dataset.act;
  if (act?.startsWith('camdrag:')) return layers.cam.dragEnd();
  if (pins.drop()) return;
  if (act?.startsWith('slider:')) slide(el, pointer[0], true);
  else if (act && control(...pointer) === el) run(act);
}

function hover(x, y) {
  lastHover = performance.now();
  pointer = [x, y];
  if (layout.arranging()) {
    layout.hover(x, y);
    const key = control(x, y);
    return setHot(key?.closest?.('#arrange') ? key : null);
  }
  if (plugins.hover(x, y)) {
    looking = false;
    return setHot(null);
  }
  const el = control(x, y);
  setHot(el);
  looking = !el;
  if (el) hideTip();
}

function wheel(x, y, d) {
  if (layout.arranging() || plugins.wheel(x, y, d)) return;
  const el = control(x, y);
  if (el) {
    if (el.matches('.vol, .mute')) {
      player.turn(Math.sign(d) * 5);
      return explain(el);
    }
    const box = document.elementFromPoint(x, y)?.closest('#settings .page, #intro .pages, #notes .rows, #steam .pals, #pins .rows, #player .found, .results, #card');
    if (box) box.scrollTop -= d;
    return;
  }
  if (!globe.fromScreen(x, y)) return;
  fly = null;
  hideTip();
  const step = Math.log2(1.18) * 1.6 * clamp(Math.abs(d) / 120, 0.25, 3);
  wheelLeft = clamp(wheelLeft + Math.sign(d) * step, -3, 3);
  wheelX = x;
  wheelY = y;
  lastTouch = performance.now();
}

function run(act) {
  const [what, how, ...rest] = act.split(':');
  const n = +rest[0];
  clearTimeout(hinting);
  hint.classList.remove('show');
  if (['voice', 'call', 'note', 'notes'].includes(what)) {
    if (how === 'reply' && search.isOpen()) search.open(false);
    notes.run(act);
  } else if (what === 'quick' && how === 'spotify') player.run('flip');
  else if (what === 'quick' && how === 'steam') steam.run('flip');
  else if (what === 'steam' && how === 'pick') {
    if (search.isOpen()) search.open(false);
    ui.classList.add('open');
    showTab('msgs');
    ask();
  } else if (what === 'steam' && how === 'pal') post({ t: 'steam', v: 'pal', id: rest[0] });
  else if (what === 'steam') {
    if (search.isOpen()) search.open(false);
    steam.run(how, rest[0]);
  }
  else if (what === 'quick') quick.launch(how);
  else if (what === 'dock') quick.tuck(how === 'tuck');
  else if (what === 'music') player.run(how);
  else if (what === 'pins') pins.flip();
  else if (what === 'search') search.open(!search.isOpen());
  else if (what === 'go') search.choose(+how);
  else if (what === 'key') search.open(true, how);
  else if (what === 'nokey') post({ t: 'key', name: how, v: '' });
  else if (what === 'proxy') layers.cam.setProxy('');
  else if (what === 'us') {
    if (search.isOpen()) search.open(false);
    ui.classList.add('open');
    showTab('cams');
    ask();
  }
  else if (what === 'space') flyTo(...layers.sat.get(+how).go());
  else if (what === 'loc') {
    if (how === 'x') places.remove(n);
    else if (how === 'go') {
      const at = places.get(places.list()[n]?.name)?.go();
      if (at) flyTo(...at);
    } else search.open(true, how);
  } else if (what === 'gear') {
    if (search.isOpen()) search.open(false);
    if (ui.classList.toggle('open')) ask();
  } else if (what === 'arrange') {
    if (how === 'start') {
      ui.classList.remove('open');
      if (search.isOpen()) search.open(false);
      layout.start();
    } else if (how === 'done') layout.stop();
    else if (how === 'reset') layout.reset();
  } else if (what === 'shown') layout.flip(how);
  else if (what === 'tab') showTab(how);
  else if (what === 'link') post({ t: 'launch', v: [how, ...rest].join(':') });
  else if (what === 'intro') {
    if (how === 'open') {
      ui.classList.remove('open');
      if (search.isOpen()) search.open(false);
    }
    intro.run(how, n);
  } else if (what === 'quality' || what === 'accent' || what === 'panel') {
    settings[what] = how;
    remember('globeSettings', settings);
    paintLook();
    render();
  } else if (what === 'backup' && host) {
    if (how === 'load') post({ t: 'do', v: 'restore' });
    else {
      const page = {};
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (kept.includes(k) || k.startsWith('layout:')) page[k] = localStorage.getItem(k);
      }
      post({ t: 'backup', v: page });
    }
  }
  else if (what === 'spotify' && host) post({ t: 'spotify', v: how });
  else if (what === 'plugin' && host) {
    const id = rest.join(':');
    const p = host.plugins?.find(x => x.id === id);
    if (how === 'flip' && p?.on) post({ t: 'plugin', v: 'off', id });
    else if (how === 'flip' && p && !p.problem) asking = asking === id ? '' : id;
    else if (how === 'allow') {
      asking = '';
      post({ t: 'plugin', v: 'allow', id });
    } else if (how === 'cancel') asking = '';
    else post({ t: 'plugin', v: how, id: '' });
    render();
  } else if (what === 'hour' && host) {
    host[how] = (host[how] + n + 24) % 24;
    post({ t: 'set', k: how, v: host[how] });
    render();
  } else if (what === 'set' && host) {
    const v = rest.length ? n : !host[how];
    host[how] = v;
    post({ t: 'set', k: how, v });
  } else if (what === 'vencord') {
    vencordSteps = !vencordSteps;
    render();
  } else if (what === 'do' && host) {
    post({ t: 'do', v: how });
    if (how === 'vencordsetup' || how === 'vencordcheck') {
      vencordAt = how === 'vencordsetup' ? Date.now() : 0;
      render();
    }
    if (how === 'copyredirect') {
      setText($('copyredirect'), 'Copied');
      setTimeout(() => setText($('copyredirect'), 'Copy redirect URI'), 2000);
    }
  }
  else if (what === 'card') {
    if (how === 'close') card.close();
    else if (how === 'follow') card.toggleFollow();
    else if (how === 'pop') layers[card.current().kind].popout();
    else if (how === 'view') card.view(n);
    else if (how === 'pin' && card.current()) {
      pins.toggle(card.current());
      card.fill();
    }
  } else if (what === 'cam') layers.cam.act(act);
  else if (what === 'pin') {
    const p = pins.at(n);
    if (how === 'x') pins.remove(n);
    else if (p) {
      const at = layers[p.kind].get(p.id)?.go();
      if (at) flyTo(...at);
      if (p.kind !== 'place') places.blur();
    }
  } else if (what === 'style') {
    style = how;
    post({ t: 'style', v: style });
  } else if (what === 'toggle') {
    settings[how] = ['imperial', 'h12'].includes(how) ? !prefs[how] : !settings[how];
    remember('globeSettings', settings);
    for (const l of drawn) l.refresh();
    if (how === 'weather') places.refresh();
    if (['discord', 'telegram', 'steam', 'steamActivity', 'bots', 'msgText'].includes(how)) {
      render();
      notes.refresh();
    }
    pins.redraw();
  }
  render();
}

function units() {
  const windows = host && 'metric' in host;
  prefs.imperial = settings.imperial ?? (windows ? !host.metric : navigator.language === 'en-US');
  prefs.h12 = settings.h12 ?? (windows ? !!host.clock12 : /^en-(US|CA|AU|NZ|IN|PH)$/.test(navigator.language));
}

function render() {
  units();
  const light = settings.quality === 'light' || !!(host?.battery && host?.onbattery === 1);
  if (light !== prefs.light) {
    prefs.light = light;
    resize();
  }
  for (const el of ui.querySelectorAll('[data-act^="style:"], [data-act^="toggle:"]')) {
    const [kind, name] = el.dataset.act.split(':');
    const on = kind === 'style' ? style === name : ['imperial', 'h12'].includes(name) ? prefs[name] : !!settings[name];
    el.classList.toggle('on', on);
    if (kind === 'toggle') {
      el.setAttribute('role', 'switch');
      el.setAttribute('aria-checked', on);
    } else el.setAttribute('aria-pressed', on);
  }
  for (const el of ui.querySelectorAll('[data-act^="set:"]')) {
    const [, name, value] = el.dataset.act.split(':');
    const on = value === undefined ? !!host?.[name] : host?.[name] === +value;
    el.classList.toggle('on', on);
    if (value !== undefined) el.setAttribute('aria-pressed', on);
    else {
      el.setAttribute('role', 'switch');
      el.setAttribute('aria-checked', on);
    }
  }
  for (const el of ui.querySelectorAll('[data-act^="quality:"], [data-act^="accent:"], [data-act^="panel:"]')) {
    const [kind, name] = el.dataset.act.split(':');
    el.classList.toggle('on', settings[kind] === name);
    el.setAttribute('aria-pressed', settings[kind] === name);
  }
  state('qualitynote', '', notes4quality[settings.quality] || '');
  state('quakenote', '', `Anywhere in the world, plus anything over 4.5 within ${distance(500)} of home`);
  state('squawknote', '', `Planes within ${distance(185)} of home that signal an emergency twice in a row`);
  const home = places.list().find(p => p.name === 'Home');
  state('homestate', '', home ? home.title || 'Set' : 'Not set yet');
  for (const el of ui.querySelectorAll('[data-act="intro:open"]')) el.hidden = !query.has('main');
  for (const el of ui.querySelectorAll('[data-act^="shown:"]')) {
    const on = layout.shown(el.dataset.act.slice(6));
    el.classList.toggle('on', on);
    el.setAttribute('role', 'switch');
    el.setAttribute('aria-checked', on);
  }
  for (const el of ui.querySelectorAll('[data-main]')) el.hidden = !query.has('main');
  for (const el of ui.querySelectorAll('[data-owner]')) el.classList.toggle('idle', !settings[el.dataset.owner]);
  for (const el of ui.querySelectorAll('[data-host]')) el.hidden = !host;
  for (const el of ui.querySelectorAll('[data-battery]')) el.hidden = !host?.hasBattery;
  $('nohost').hidden = !!host || !['wall', 'msgs', 'music', 'pops', 'plugins'].includes(tab);
  ui.classList.toggle('plain', !settings.msgText);
  if (host) {
    const v = host.discord ? 'linked' : Date.now() - vencordAt < 600000 && host.vencord !== 'ready' ? 'running' : host.vencord;
    const [tone, note] = vencordNotes[v] || ['', 'Waiting for Discord'];
    state('discordstate', tone, note);
    let [label, act] = vencordButtons[v] || ['How to', 'link:discordhelp'];
    if (act === 'do:vencordsetup' && !host.vencordSetup) [label, act] = ['How to', 'link:discordhelp'];
    for (const el of each('vencordbtn')) {
      el.hidden = v === 'linked';
      el.dataset.act = act;
      setText(el, label);
    }
    for (const el of ui.querySelectorAll('[data-vencord]')) {
      const kind = el.dataset.vencord;
      el.hidden = v === 'linked' || (kind && ['ready', 'running'].includes(v)) || (kind === 'steps' && !vencordSteps);
    }
    $('vencordfolder').hidden = !host.vencordSetup;
    setText($('vencordhow'), vencordSteps ? 'Hide the steps' : 'Set it up myself');
    if (host.telegram) state('tgstate', 'good', 'Signed in as ' + host.telegram);
    else state('tgstate', host.telegramSaved ? 'wait' : '', host.telegramSaved ? 'Connecting' : 'Not connected');
  }
  for (const el of ui.querySelectorAll('[data-act="do:telegram"]')) setText(el, host?.telegramSaved ? 'Manage' : 'Connect');
  if (host) {
    if (host.steam) state('steamstate', 'good', 'Signed in as ' + host.steam);
    else state('steamstate', host.steamSaved ? 'wait' : '', host.steamSaved ? 'Connecting' : 'Not connected');
  }
  for (const el of ui.querySelectorAll('[data-act="do:steam"]')) setText(el, host?.steamSaved ? 'Manage' : 'Connect');
  showPals();
  setText($('wallname'), host?.wallpaper || '');
  state('windystate', '', layers.cam.hasKey() ? 'Key saved on this PC' : 'Needs a free key from api.windy.com');
  const esri = imagery() === 'esri';
  state('esristate', '', esri ? 'Esri World Imagery with your ArcGIS key' : 'Add an ArcGIS key for Esri World Imagery');
  for (const el of each('esri')) {
    setText(el, esri ? 'Remove key' : 'Add key');
    el.dataset.act = esri ? 'nokey:arcgis' : 'key:arcgis';
  }
  const bar = ui.querySelector('.slide');
  bar.style.setProperty('--at', (settings.spin / 3) * 100 + '%');
  bar.setAttribute('aria-valuenow', settings.spin);
  setText($('spin'), settings.spin ? `${settings.spin.toFixed(1)}×` : 'Still');
  for (const el of ui.querySelectorAll('[data-act="key:windy"]')) setText(el, layers.cam.hasKey() ? 'Change key' : 'Add key');
  showUs();
  $('addplace').hidden = places.full();
  for (const el of ui.querySelectorAll('[data-act="loc:home"]')) setText(el, places.list().some(p => p.name === 'Home') ? 'Move home' : 'Set home');
  setText($('version'), host?.version || '');
  setText($('updatestate'), host?.update ? `Version ${host.update} is ready` : host?.released ? 'Updates install by themselves' : 'Built from source, so it doesn\'t update itself');
  $('updatebtn').hidden = !host?.update;
  showLocs();
  showSpace();
  showPops();
  showPlugins();
  showSpotify();
}

function showSpotify() {
  const id = !!host?.keys?.includes('spotifyid');
  state('spotifystate', host?.spotify ? 'on' : '', host?.spotify ? `Signed in as ${host.spotify}${host.premium ? '' : ', free account'}` : host?.spotifyWaiting ? 'Finish signing in in your browser' : id ? 'Not signed in' : 'Add your Client ID first');
  const b = $('spotifybtn');
  setText(b, host?.spotify ? 'Sign out' : 'Sign in');
  b.dataset.act = host?.spotify ? 'spotify:signout' : 'spotify:signin';
  b.hidden = !id;
  setText($('spotifyid'), id ? 'Change' : 'Add');
  for (const el of each('spotifygo')) {
    setText(el, host?.spotify ? 'Sign out' : id ? 'Sign in' : 'Add Client ID');
    el.dataset.act = host?.spotify ? 'spotify:signout' : id ? 'spotify:signin' : 'key:spotifyid';
  }
}

function showPlugins() {
  $('safenote').hidden = !host?.safe;
  const list = host?.plugins || [];
  const reach = p => {
    const can = [];
    if (p.sites.length) can.push(`It can reach ${p.sites.join(', ')}.`);
    else if (p.entry) can.push('It can\'t reach any sites.');
    if (p.messages) can.push('It can read new messages as they arrive.');
    if (Object.keys(p.theme || {}).length) can.push('It changes the colours.');
    return can.join(' ');
  };
  const html = list.map(p => {
    const by = [p.author, p.version && `version ${p.version}`].filter(Boolean).join(', ');
    if (p.problem) return `<div class="plug"><div class="row idle"><span>${esc(p.name)}<small>${esc(p.problem)}</small></span></div></div>`;
    const ask = asking === p.id ? `<div class="ask"><p>Turn on <b>${esc(p.name)}</b>? ${esc(reach(p))}</p><div class="pair"><button class="btn go" data-act="plugin:allow:${p.id}">Turn on</button><button class="btn" data-act="plugin:cancel">Not now</button></div></div>` : '';
    return `<div class="plug"><div class="row" data-act="plugin:flip:${p.id}"><span>${esc(p.name)}<small>${esc(by)}</small></span><b class="sw"></b></div>${p.about ? `<p class="aside">${esc(p.about)}</p>` : ''}<p class="aside">${esc(reach(p))}</p>${ask}</div>`;
  }).join('') || '<p class="aside empty">No plugins yet. Add a sample to see how one works, or drop a plugin folder into the plugins folder and press Check again.</p>';
  const box = $('pluginlist');
  if (box.dataset.html !== html) {
    box.innerHTML = html;
    box.dataset.html = html;
  }
  for (const p of list) {
    const row = box.querySelector(`[data-act="plugin:flip:${p.id}"]`);
    if (!row) continue;
    row.classList.toggle('on', !!p.on);
    row.setAttribute('role', 'switch');
    row.setAttribute('aria-checked', !!p.on);
  }
  const shown = ui.querySelector('#tab-layout .plugrows');
  const rows = list.filter(p => p.on && p.entry && !p.problem && !host.safe).map(p => `<div class="row${layout.shown('plug-' + p.id) ? ' on' : ''}" data-act="shown:plug-${p.id}" role="switch" aria-checked="${layout.shown('plug-' + p.id)}"><span>${esc(p.name)}<small>Plugin</small></span><b class="sw"></b></div>`).join('');
  if (shown.dataset.html !== rows) {
    shown.innerHTML = rows;
    shown.dataset.html = rows;
  }
}

const corners = ['Top left', 'Top right', 'Bottom left', 'Bottom right'];
const clockHour = h => (prefs.h12 ? `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}` : `${String(h).padStart(2, '0')}:00`);
let told = { apps: -1, miles: -1, home: null, iss: false, skyAt: 0 };

function showPops() {
  for (const el of each('cornername')) setText(el, corners[host?.popcorner ?? 1]);
  setText($('quietspan'), host?.quiethours ? `${clockHour(host.quietfrom)} to ${clockHour(host.quietto)}` : 'Off');
  setText($('quietfrom'), clockHour(host?.quietfrom ?? 22));
  setText($('quietto'), clockHour(host?.quietto ?? 7));
  for (const el of ui.querySelectorAll('.hours')) el.hidden = !host?.quiethours;
  const home = places.list().find(p => p.name === 'Home');
  const alerts = !!(host && (host.aurora || host.iss || host.squawks || host.quakes));
  $('homenote').hidden = !alerts || !!home || !host;
  if (!host || !query.has('main')) return;
  const apps = (settings.discord !== false) | (settings.telegram !== false) << 1 | (settings.steam !== false) << 2 | !!settings.bots << 3 | (settings.msgText !== false) << 4;
  if (apps !== told.apps) {
    told.apps = apps;
    post({ t: 'set', k: 'popapps', v: apps });
  }
  if (+prefs.imperial !== told.miles) {
    told.miles = +prefs.imperial;
    post({ t: 'set', k: 'miles', v: told.miles });
  }
  const where = alerts && home ? [home.lat, home.lon] : [];
  if (where.join() !== told.home) {
    told.home = where.join();
    post({ t: 'home', v: where });
    told.skyAt = 0;
  }
  if (!!host.iss !== told.iss) {
    told.iss = !!host.iss;
    told.skyAt = 0;
  }
  sky();
}

function sky() {
  const home = places.list().find(p => p.name === 'Home');
  if (!host?.iss || !home || !query.has('main') || Date.now() - told.skyAt < 2 * 3600000) return;
  const passes = layers.sat.passes(home.lat, home.lon);
  if (!passes) return;
  told.skyAt = Date.now();
  post({ t: 'passes', v: passes });
}
setInterval(sky, 10 * 60000);

const imagery = () => (host?.keys?.includes('arcgis') ? 'esri' : 'eox');
const credits = {
  eox: 'EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2024)',
  esri: 'Imagery: Esri, Vantor, Earthstar Geographics, and the GIS User Community',
};

const fences = {
  us: 'live video from Colorado and Indiana',
  nyc: 'New York City cameras',
  ts: 'Traffic Scotland cameras',
};

const usWords = {
  off: ['', 'Not connected'],
  asked: ['wait', 'Waiting for the file from Proton'],
  abroad: ['bad', 'That file is for another country'],
  blank: ['bad', 'That file has no key, so make a new one'],
  alien: ['bad', 'That is not a WireGuard file'],
  bad: ['bad', 'Address not valid'],
  wait: ['wait', 'Checking'],
  on: ['good', 'Working'],
  down: ['bad', 'Not working'],
};

function showUs() {
  const us = layers.cam.proxy();
  const [tone, words] = usWords[us];
  const on = us === 'on';
  const off = us === 'off' || us === 'bad';
  const shut = layers.cam.blocked();
  const names = shut.map(id => fences[id]).filter(Boolean);
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] || '';
  setText($('fenced'), list ? `Where you are, ${list} ${names.length > 1 ? 'are' : 'is'} blocked. A US connection unblocks ${names.length > 1 ? 'them' : 'it'}.` : 'Nothing is blocked where you are, so this is not needed.');
  for (const el of ui.querySelectorAll('.fence')) el.hidden = !shut.length && off;
  state('usstate', tone, (on || us === 'down') && host?.proton ? words + ' through Proton VPN' : words);
  $('usproxy').hidden = !on && (!off || !!host?.tunnel);
  setText($('usproxy'), on ? 'Remove' : 'Add proxy');
  $('usproxy').dataset.act = on ? 'proxy:off' : 'key:proxy';
  $('usways').hidden = !off || !host?.tunnel;
  $('usask').hidden = !['asked', 'abroad', 'blank', 'alien'].includes(us);
  $('usdown').hidden = us !== 'down';
}

function showLocs() {
  const html = places.html();
  if (html === shownLocs) return;
  shownLocs = html;
  $('locs').innerHTML = html;
}

function showPals() {
  const chosen = new Set(host?.steamFriends || []);
  const known = everyone?.length ? everyone : [];
  const named = new Map(steam.friends().map(f => [f.id, f]));
  const list = known.length ? known : [...chosen].map(id => ({ id, name: named.get(id)?.name || 'Steam friend', avatar: named.get(id)?.avatar || '' }));
  if (host?.steam && !known.length && tab === 'msgs' && ui.classList.contains('open') && performance.now() - palsAsked > 5000) {
    palsAsked = performance.now();
    post({ t: 'steam', v: 'everyone' });
  }
  const html = list.map(f => `<div class="row friend${chosen.has(f.id) ? ' on' : ''}" data-act="steam:pal:${esc(f.id)}" role="switch" aria-checked="${chosen.has(f.id)}">${f.avatar ? `<img src="${esc(f.avatar)}" alt="">` : '<i></i>'}<span>${esc(f.name)}${f.game ? `<small>Playing ${esc(f.game)}</small>` : ''}</span><b class="sw"></b></div>`).join('');
  setText($('palnote'), !host?.steamSaved ? 'Connect Steam to choose from your friends list' : known.length ? `${chosen.size} on the panel` : 'Loading your friends list');
  if (html === shownPals) return;
  shownPals = html;
  $('pals').innerHTML = html;
}

function showSpace() {
  const html = layers.sat.withCams().map(c => `<button class="btn${c.on ? ' on' : ''}" data-act="space:${c.id}">${esc(c.name)}</button>`).join('');
  if (html === shownSpace) return;
  shownSpace = html;
  $('spacecams').innerHTML = html;
  $('spacecams').parentElement.hidden = !html;
}

places.onChange(() => {
  pins.matchPlaces(places.list().map(p => p.name));
  render();
});
places.load();

$('gear').innerHTML = icon('gear');
for (const el of ui.querySelectorAll('[data-icon]')) el.outerHTML = icon(el.dataset.icon);
for (const el of ui.querySelectorAll('[data-logo]')) el.innerHTML = logo(el.dataset.logo);
for (const el of ui.querySelectorAll('.key[data-glyph]')) el.innerHTML = glyph(el.dataset.glyph, tones[el.dataset.tone]);
showTab(tab);
if (query.has('main') && !localStorage.getItem('globeSettings') && !localStorage.getItem('welcomed')) {
  intro.open();
  ask();
}
render();

addEventListener('pointerdown', e => { if (e.button === 0) down(e.clientX, e.clientY); });
addEventListener('pointermove', e => { if (dragging || held) move(e.clientX, e.clientY); else hover(e.clientX, e.clientY); });
addEventListener('pointerup', up);
addEventListener('pointercancel', up);
addEventListener('click', e => {
  const el = e.detail === 0 && e.target.closest?.('[data-act]');
  if (el) run(el.dataset.act);
});
addEventListener('wheel', e => {
  e.preventDefault();
  wheel(e.clientX, e.clientY, -e.deltaY);
}, { passive: false });
const typer = () => (notes.typing() ? notes : steam.typing() ? steam : player.typing() ? player : search);
const typed = k => typer().key(k);
const pasted = t => typer().paste(t);
addEventListener('keydown', e => {
  if (!search.isOpen() && !notes.typing() && !steam.typing() && !player.typing() || e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault();
  typed(e.key);
});
addEventListener('paste', e => pasted(e.clipboardData.getData('text')));

window.chrome?.webview?.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  const r = devicePixelRatio || 1;
  const x = m.x / r, y = m.y / r;
  if (m.t === 'down') down(x, y);
  else if (m.t === 'move') move(x, y);
  else if (m.t === 'up') up();
  else if (m.t === 'wheel') wheel(x, y, m.d);
  else if (m.t === 'hover') hover(x, y);
  else if (m.t === 'leave') { setHot(null); hideTip(); looking = false; plugins.hover(); }
  else if (m.t === 'key') typed(m.k);
  else if (m.t === 'paste') pasted(m.v);
  else if (m.t === 'searchclose') {
    notes.stop();
    steam.stop();
    player.stop();
    if (search.isOpen()) search.open(false);
  } else if (m.t === 'notify') {
    notes.show(m);
    steam.note(m);
  } else if (m.t === 'steam') {
    steam.show(m.v, m.games);
    if (!everyone) showPals();
  } else if (m.t === 'steamall') {
    everyone = m.v;
    showPals();
  } else if (m.t === 'music') player.show(m.v);
  else if (m.t === 'cover') player.cover(m);
  else if (m.t === 'style') { style = m.v; render(); }
  else if (m.t === 'inset') setInset(m.v);
  else if (m.t === 'rest') setRest(m.v);
  else if (m.t === 'proxy') { layers.cam.proxied(m.v); render(); }
  else if (m.t === 'spotify') player.heard(m.v);
  else if (m.t === 'restore') {
    const old = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
    for (const k of old) if (kept.includes(k) || k.startsWith('layout:')) localStorage.removeItem(k);
    for (const [k, v] of Object.entries(m.v || {})) {
      if ((kept.includes(k) || /^layout:[\w.-]{1,80}$/.test(k)) && typeof v === 'string' && v.length < 200000) localStorage.setItem(k, v);
    }
    localStorage.setItem('welcomed', '1');
    post({ t: 'do', v: 'reload' });
  }
  else if (m.t === 'host') {
    host = m.v;
    plugins.sync(host.plugins || [], host.safe);
    player.signed(host.spotify || '');
    layers.cam.keys(host.keys || []);
    earth?.imagery(imagery());
    render();
  }
});

const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const coasting = () => Math.abs(vx) > 8 || Math.abs(vy) > 8;
const isCalm = now => !dragging && !coasting() && !wheelLeft && !fly && now - lastTouch > holdTime && !card.target(now);

function drift(now, dt) {
  const idle = now - lastTouch - holdTime;
  if (idle < 0 || card.current() || places.focused()) {
    spin = 0;
    return;
  }
  spin += (1 - spin) * Math.min(1, dt * 0.8);
  const { z } = view;
  view.lon += (9 * dt * spin * settings.spin) / 2 ** z;
  if (settings.autoZoom) {
    const ease = smoothstep(0, 2500, idle);
    view.z = Math.max(0, z - Math.min(0.5, 0.02 + z * 0.35) * dt * ease);
    view.lat += (20 - view.lat) * Math.min(1, (dt * 0.35 * ease) / 4 ** z);
  }
  globe.clamp();
}

function steer(now, dt) {
  if (dragging) { spin = 0; return; }
  if (fly) return flyStep(now);
  const target = card.target(now);
  if (target) {
    const k = 1 - Math.exp(-dt * 3);
    view.lon += wrap(target[1] - view.lon) * k;
    view.lat += (target[0] - view.lat) * k;
    const near = card.near();
    if (view.z < near && !wheelLeft && now - lastTouch < 60000) view.z += (near - view.z) * (1 - Math.exp(-dt * 1.2));
    globe.clamp();
    spin = 0;
  } else if (coasting()) {
    globe.rotateBy(vx * dt, vy * dt);
    const k = 0.06 ** dt;
    vx *= k;
    vy *= k;
    spin = 0;
    lastTouch = now;
  } else {
    vx = vy = 0;
    drift(now, dt);
  }
  if (Math.abs(wheelLeft) < 0.0005) { wheelLeft = 0; return; }
  const step = wheelLeft * (1 - Math.exp(-dt * 9));
  wheelLeft -= step;
  globe.zoomAt(wheelX, wheelY, step);
  lastTouch = now;
}

let counted = 0;
function count(now) {
  if (now - counted < 1000) return;
  counted = now;
  const air = settings.aircraft && layers.air.count();
  const sea = settings.ships && layers.ship.count();
  setText($('tally'), [air && `${num(air)} aircraft`, sea && `${num(sea)} ${sea === 1 ? 'boat' : 'boats'}`].filter(Boolean).join(', '));
  setText($('credit'), globe.satWeight > 0.3 || layout.arranging() ? credits[imagery()] : '');
  ui.classList.toggle('quiet', now - lastHover > 12000 && !ui.classList.contains('open') && !search.isOpen() && !layout.arranging());
  if (!ui.classList.contains('open')) return;
  for (const el of ui.querySelectorAll('#settings [data-count]')) setText(el, num(layers[el.dataset.count].count()));
  if (tab === 'places') showLocs();
  if (tab === 'cams') showSpace();
  if (now - askedAt > 5000) ask();
}

let prev = performance.now();
let smooth = 1 / 60;
let next = 0;
let ticked = 0;
let seen = false;
let tick = prev;
let hz = 60;
let skipped = 0;
let still = 0;
let was = { ...view };

function setRest(on) {
  rest(on);
  ui.classList.toggle('rest', on);
  layers.cam.rest(on);
  cancelAnimationFrame(next);
  if (!on) next = requestAnimationFrame(frame);
}

function frame(now) {
  next = requestAnimationFrame(frame);
  const gap = now - tick;
  tick = now;
  if (gap > 3 && gap < 50) hz += (1000 / gap - hz) * 0.05;
  const calm = isCalm(now);
  if (calm && !earth?.lively() && ++skipped < Math.ceil(hz / (still > 30 ? 10 : 30) - 0.15)) return;
  if (prefs.light && now - prev < 32) return;
  skipped = 0;
  smooth += (Math.min(0.1, (now - prev) / 1000) - smooth) * 0.2;
  prev = now;
  const dt = smooth;

  steer(now, dt);
  const moved = (Math.abs(wrap(view.lon - was.lon)) + Math.abs(view.lat - was.lat)) * 2 ** view.z + Math.abs(view.z - was.z) * 100;
  still = moved < 0.01 ? still + 1 : 0;
  Object.assign(was, view);
  const want = !earth || style === 'dark' ? 0 : style === 'satellite' ? 1 : smoothstep(1.2, 2.4, view.z);
  globe.satWeight += (want - globe.satWeight) * Math.min(1, dt * 3);
  if (Math.abs(want - globe.satWeight) < 0.003) globe.satWeight = want;

  globe.sync();
  for (const l of drawn) l.update(now, dt, calm);
  earth?.draw(now, globe.satWeight);
  if (!seen && (now > 6000 || !earth?.busy())) {
    seen = true;
    post({ t: 'ready' });
  }
  globe.draw();
  places.drawArcs(now);
  globe.drawLabels(now, dt);
  for (const l of drawn) l.draw(now, dt);
  places.drawDots(now);
  marks?.draw(now, settings.lights ? 1 - globe.satWeight : 0);
  if (looking && now - looked > 60) look(now);
  placeTip();
  card.tick(now);
  pins.update(now);
  count(now);
  if (now - ticked > 250) {
    ticked = now;
    player.tick();
  }
}
next = requestAnimationFrame(frame);
