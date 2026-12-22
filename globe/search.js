import { icon } from './icons.js';
import { glyph } from './glyphs.js';
import { esc, json, post, proxy, wait } from './util.js';

const prompts = {
  find: 'Search places, flights, boats, satellites',
  home: 'Search for your home',
  add: 'Search for a place to add',
  windy: 'Paste your Windy API key, then press Enter',
  proxy: 'Paste a US proxy or relay address, then press Enter',
  arcgis: 'Paste your ArcGIS API key, then press Enter',
  spotifyid: 'Paste your Spotify app\'s Client ID, then press Enter',
};

const looked = new Map();
let lookedAt = 0;

function lookUp(q) {
  const key = q.toLowerCase();
  if (!looked.has(key)) {
    const gap = Math.max(0, lookedAt + 1100 - Date.now());
    lookedAt = Date.now() + gap;
    const job = wait(gap)
      .then(() => json(`${proxy}/nm/search?format=jsonv2&limit=5&q=${encodeURIComponent(q)}`))
      .then(list => list.map(p => ({ lat: +p.lat, lon: +p.lon, title: p.name || p.display_name.split(',')[0], sub: p.display_name, z: 6 })))
      .catch(() => {
        looked.delete(key);
        return [];
      });
    looked.set(key, job);
  }
  return looked.get(key);
}

async function findPlaces(q, deep) {
  try {
    const list = (await json('https://geocoding-api.open-meteo.com/v1/search?count=5&language=en&name=' + encodeURIComponent(q))).results;
    if (list?.length) return list.map(p => ({ lat: p.latitude, lon: p.longitude, tz: p.timezone, title: p.name, sub: [p.admin1, p.country].filter(Boolean).join(', '), z: p.feature_code?.startsWith('PCL') ? 3 : p.feature_code === 'ADM1' ? 3.5 : 5.5 }));
  } catch { }
  return deep ? lookUp(q) : [];
}

export function createSearch({ ui, layers, goTo, goPlace, savePlace, saveKey }) {
  const el = document.createElement('div');
  el.id = 'search';
  el.innerHTML = `<button class="ib open" data-act="search" aria-label="Search" title="Search">${icon('search')}</button><div class="box panel"><div class="query"></div><div class="results"></div></div>`;
  ui.append(el);
  const query = el.querySelector('.query');
  const list = el.querySelector('.results');

  let text = '';
  let mode = 'find';
  let found = [];
  let on = 0;
  let moved = false;
  let turn = 0;
  let typing = 0;
  let idle = 0;
  let busy = 0;
  let asked = '';
  let deeper = '';

  const isOpen = () => ui.classList.contains('searching');
  const keyed = () => mode === 'windy' || mode === 'proxy' || mode === 'arcgis' || mode === 'spotifyid';
  const room = () => (mode === 'proxy' ? 300 : 60);

  function open(v, next = 'find') {
    if (v) mode = next;
    ui.classList.toggle('searching', v);
    if (v) ui.classList.remove('open');
    post({ t: 'search', v });
    clearTimeout(idle);
    if (v) idle = setTimeout(() => open(false), 40000);
    else {
      clearTimeout(typing);
      text = '';
      found = [];
      asked = '';
      turn++;
    }
    draw();
  }

  function draw() {
    const shown = mode === 'windy' || mode === 'arcgis' ? '•'.repeat(Math.max(0, text.length - 4)) + text.slice(-4) : mode === 'proxy' ? text.replace(/(\/\/[^:@/]*:)([^@]*)@/, (_, a, b) => a + '•'.repeat(b.length) + '@').replace(/^(https:\/\/[^/@]+\/)(.+)/, (_, a, b) => a + '•'.repeat(b.length)) : text;
    query.classList.toggle('empty', !text);
    query.innerHTML = text ? `<span>${esc(shown)}</span><i class="caret"></i>` : `<i class="caret"></i><span>${prompts[mode]}</span>`;
    if (!text || keyed()) { list.innerHTML = ''; return; }
    if (!found.length) {
      const q = text.trim();
      const more = q.length > 2 && deeper !== q ? 'Press Enter to search more places.' : 'Try a place, callsign or boat name.';
      list.innerHTML = `<p class="none">${busy || asked !== q ? 'Searching' : `Nothing found for ${esc(q)}. ${more}`}</p>`;
      return;
    }
    const keep = list.scrollTop;
    list.innerHTML = found.map((r, i) => `<div class="hit${i === on ? ' on' : ''}" data-act="go:${i}"><i class="mark">${r.glyph ? glyph(r.glyph, r.tone) : icon('place')}</i><div class="what"><b>${esc(r.title)}</b><span>${esc(r.sub)}</span></div><em>${r.kind}</em></div>`).join('');
    list.scrollTop = keep;
    list.children[on]?.scrollIntoView({ block: 'nearest' });
  }

  async function run(deep = false) {
    const q = text.trim();
    if (deep) deeper = q;
    const mine = ++turn;
    asked = q;
    if (!q || keyed()) { found = []; draw(); return; }
    const parts = new Map();
    const show = () => {
      if (mine !== turn) return;
      const kept = moved && found[on];
      found = ['place', 'air', 'ship', 'cam', 'sat'].flatMap(k => parts.get(k) || []).slice(0, 30);
      on = Math.max(0, found.findIndex(r => kept && r.title === kept.title && r.kind === kept.kind));
      draw();
    };
    const ask = (key, job) => {
      busy++;
      Promise.resolve(job).then(r => parts.set(key, r)).catch(() => { }).finally(() => { busy--; show(); });
    };
    if (q.length > 1) ask('place', findPlaces(q, deep).then(r => r.slice(0, 4).map(p => ({ kind: 'Place', title: p.title, sub: p.sub, go: () => (mode === 'find' ? goPlace(p) : savePlace(mode, p)) }))));
    if (mode === 'find') for (const key of ['air', 'ship', 'cam', 'sat']) if (q.length > 1 || key === 'sat') ask(key, layers[key].search(q));
    draw();
  }

  function typed() {
    on = 0;
    moved = false;
    draw();
    clearTimeout(typing);
    typing = setTimeout(run, 280);
    clearTimeout(idle);
    idle = setTimeout(() => open(false), 40000);
  }

  function choose(i) {
    const r = found[i];
    if (!r) return;
    const at = r.go();
    if (Array.isArray(at)) goTo(...at);
    open(false);
  }

  return {
    open, isOpen, choose,
    key(k) {
      if (!isOpen()) return;
      if (k === 'Escape') open(false);
      else if (k === 'Enter') {
        if (!keyed() && !found.length && !busy && text.trim().length > 2 && deeper !== text.trim()) return run(true);
        if (!keyed()) return choose(on);
        if (text.trim()) saveKey(text.trim(), mode);
        open(false);
      } else if (k === 'Backspace') { text = text.slice(0, -1); typed(); }
      else if (k === 'ArrowDown') { on = Math.min(found.length - 1, on + 1); moved = true; draw(); }
      else if (k === 'ArrowUp') { on = Math.max(0, on - 1); moved = true; draw(); }
      else if (k.length === 1 && text.length < room()) { text += k; typed(); }
    },
    paste(t) {
      if (!isOpen()) return;
      text = (text + String(t).replace(/\s+/g, ' ').trim()).slice(0, room());
      typed();
    },
  };
}
