import { clamp, recall, remember } from './util.js';

const widgets = {
  side: 'Side panel',
  search: 'Search',
  corner: 'Settings button',
  pins: 'Pinned',
  card: 'Details',
  credit: 'Map credit',
};

const edge = 18;
const sides = ['left', 'top', 'right', 'bottom'];

export const hideable = ['search', 'quick', 'notes', 'player', 'steam', 'pins', 'tally', 'card'];

export function createLayout({ ui, screen, main }) {
  const key = 'layout:' + screen;
  let saved = recall(key, {});
  saved.hide ??= {};
  saved.at ??= {};
  let grabbed = null;
  let over = null;
  const names = { ...widgets };
  const optional = [...hideable];
  const spots = {};

  const lines = ['down', 'across'].map(way => {
    const line = document.createElement('i');
    line.className = 'guide ' + way;
    ui.append(line);
    return line;
  });

  const tags = {};
  const tag = id => {
    const t = tags[id] = document.createElement('span');
    t.className = 'tagname';
    t.textContent = names[id];
    t.hidden = true;
    ui.append(t);
  };
  for (const id of Object.keys(names)) tag(id);

  const bar = document.createElement('div');
  bar.id = 'arrange';
  bar.className = 'panel';
  bar.innerHTML = '<p><b>Move things</b><span>Drag anything to where you want it. It snaps to the edges and the middle of the screen.</span></p><div class="pair"><button class="btn" data-act="arrange:reset">Reset</button><button class="btn go" data-act="arrange:done">Done</button></div>';
  ui.append(bar);

  const node = id => document.getElementById(id);
  const present = () => Object.keys(names).filter(id => node(id) && (id !== 'side' || main));
  const arranging = () => ui.classList.contains('arranging');
  const save = () => remember(key, saved);
  const box = id => (id === 'side' ? node('dock') : node(id)).getBoundingClientRect();

  function label() {
    for (const id of Object.keys(names)) {
      const on = arranging() && present().includes(id) && !saved.hide[id];
      tags[id].hidden = !on;
      if (!on) continue;
      const r = box(id);
      tags[id].style.left = Math.round(clamp(r.left, 8, innerWidth - tags[id].offsetWidth - 8)) + 'px';
      tags[id].style.top = Math.round(r.top < 34 ? r.bottom + 8 : r.top - 30) + 'px';
    }
  }
  const watcher = new ResizeObserver(() => {
    if (grabbed) return;
    for (const id of present()) if (saved.at[id]) place(id);
    settle();
    label();
  });

  function put(el, left, top) {
    el.style.left = Math.round(left) + 'px';
    el.style.top = Math.round(top) + 'px';
    el.style.right = el.style.bottom = 'auto';
    const east = left + el.offsetWidth / 2 > innerWidth / 2;
    el.classList.toggle('east', east);
    el.classList.toggle('south', top + el.offsetHeight / 2 > innerHeight / 2);
    if (el.id !== 'side') return;
    el.style.setProperty('--tuck', east ? `${innerWidth - left + 40}px` : `${-(left + el.offsetWidth + 40)}px`);
    el.style.setProperty('--pully', `${top + el.offsetHeight / 2 - 35}px`);
  }

  function place(id) {
    const el = node(id);
    if (!el) return;
    const p = saved.at[id] || spots[id];
    el.dataset.widget = id;
    el.dataset.name = names[id];
    ui.classList.toggle('moved-' + id, !!saved.at[id]);
    el.classList.toggle('placed', !!p);
    if (!p) {
      for (const s of sides) el.style[s] = '';
      el.classList.remove('east', 'south');
      return;
    }
    const w = el.offsetWidth, h = el.offsetHeight;
    const left = p.ax === 'l' ? p.x : p.ax === 'r' ? innerWidth - p.x - w : innerWidth / 2 + p.x - w / 2;
    const top = p.ay === 't' ? p.y : p.ay === 'b' ? innerHeight - p.y - h : innerHeight / 2 + p.y - h / 2;
    put(el, clamp(left, 0, Math.max(0, innerWidth - w)), clamp(top, 0, Math.max(0, innerHeight - h)));
  }

  function settle() {
    const box = node('settings');
    const corner = node('corner');
    if (!box || !corner) return;
    if (!saved.at.corner) {
      for (const s of sides) box.style[s] = '';
      box.classList.remove('south');
      return;
    }
    const r = corner.getBoundingClientRect();
    const south = r.top + r.height / 2 > innerHeight / 2;
    const east = r.left + r.width / 2 > innerWidth / 2;
    const room = innerWidth - box.offsetWidth - 8;
    box.style.left = east ? 'auto' : clamp(r.left, 8, room) + 'px';
    box.style.right = east ? clamp(innerWidth - r.right, 8, room) + 'px' : 'auto';
    box.style.top = south ? 'auto' : r.bottom + 10 + 'px';
    box.style.bottom = south ? innerHeight - r.top + 10 + 'px' : 'auto';
    box.classList.toggle('south', south);
  }

  function apply() {
    for (const id of hideable) ui.classList.toggle('hide-' + id, !!saved.hide[id]);
    for (const id of optional) if (!hideable.includes(id)) node(id)?.classList.toggle('off', !!saved.hide[id]);
    ui.classList.toggle('hide-dock', ['quick', 'notes', 'player', 'steam'].every(id => saved.hide[id]));
    watcher.disconnect();
    for (const id of present()) {
      place(id);
      watcher.observe(node(id));
    }
    settle();
    label();
  }

  function hover(x, y) {
    const el = x == null ? null : document.elementFromPoint(x, y)?.closest('[data-widget]');
    if (over === el) return;
    over?.classList.remove('over');
    over = el;
    over?.classList.add('over');
  }

  function grab(x, y) {
    if (!arranging()) return false;
    const el = document.elementFromPoint(x, y)?.closest('[data-widget]');
    if (!el) return false;
    const id = el.dataset.widget;
    const r = box(id);
    ui.classList.add('moved-' + id);
    el.classList.add('placed', 'lifted');
    put(el, r.left, r.top);
    grabbed = { el, id, dx: x - r.left, dy: y - r.top };
    return true;
  }

  function drag(x, y) {
    if (!grabbed) return false;
    const { el, dx, dy } = grabbed;
    const w = el.offsetWidth, h = el.offsetHeight;
    const xs = [edge, innerWidth / 2 - w / 2, innerWidth - w - edge];
    const ys = [edge, innerHeight / 2 - h / 2, innerHeight - h - edge];
    let left = clamp(x - dx, 0, Math.max(0, innerWidth - w));
    let top = clamp(y - dy, 0, Math.max(0, innerHeight - h));
    const sx = xs.find(v => Math.abs(v - left) < 14);
    const sy = ys.find(v => Math.abs(v - top) < 14);
    if (sx !== undefined) left = sx;
    if (sy !== undefined) top = sy;
    lines[0].classList.toggle('show', sx === xs[1]);
    lines[1].classList.toggle('show', sy === ys[1]);
    put(el, left, top);
    if (grabbed.id === 'corner') settle();
    label();
    return true;
  }

  function drop() {
    if (!grabbed) return false;
    const { el, id } = grabbed;
    grabbed = null;
    el.classList.remove('lifted');
    for (const line of lines) line.classList.remove('show');
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const ax = cx < innerWidth / 3 ? 'l' : cx > innerWidth * 2 / 3 ? 'r' : 'c';
    const ay = cy < innerHeight / 3 ? 't' : cy > innerHeight * 2 / 3 ? 'b' : 'm';
    saved.at[id] = {
      ax,
      ay,
      x: Math.round(ax === 'l' ? r.left : ax === 'r' ? innerWidth - r.right : cx - innerWidth / 2),
      y: Math.round(ay === 't' ? r.top : ay === 'b' ? innerHeight - r.bottom : cy - innerHeight / 2),
    };
    save();
    place(id);
    settle();
    label();
    return true;
  }

  function start() {
    ui.classList.add('arranging');
    apply();
  }

  function stop() {
    if (grabbed) drop();
    ui.classList.remove('arranging');
    hover();
    label();
  }

  function reset() {
    saved = { hide: {}, at: {} };
    save();
    apply();
  }

  function add(id, name, spot) {
    names[id] = name;
    spots[id] = spot;
    if (!optional.includes(id)) optional.push(id);
    if (!tags[id]) tag(id);
    apply();
  }

  function forget(id) {
    delete names[id];
    delete spots[id];
    tags[id]?.remove();
    delete tags[id];
    if (optional.includes(id)) optional.splice(optional.indexOf(id), 1);
  }

  function flip(id) {
    if (!optional.includes(id)) return;
    saved.hide[id] = !saved.hide[id];
    save();
    apply();
  }

  addEventListener('resize', apply);

  return { apply, start, stop, reset, flip, add, forget, grab, drag, drop, hover, arranging, shown: id => !saved.hide[id], busy: () => !!grabbed };
}
