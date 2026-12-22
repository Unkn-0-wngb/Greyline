import { icon } from './icons.js';
import { esc } from './util.js';

const kinds = { Web: 'Web page', Video: 'Video', Image: 'Picture' };
const host = window.chrome?.webview;
const $ = id => document.getElementById(id);
const find = $('find');
const list = $('list');
const none = $('none');
let data = { target: '', screens: [], items: [], engine: [], scenes: 0, hasEngine: false };
let view = 'mine';
let shownKey = '';

document.querySelector('label').insertAdjacentHTML('afterbegin', icon('search'));

const items = () => (view === 'mine' ? data.items : data.engine);
const number = id => data.screens.findIndex(s => s.id === id) + 1;

function spot(x) {
  if (view === 'engine') return x.busy ? 'Copying' : x.copied ? 'In your wallpapers' : `${kinds[x.kind]}, pick to copy`;
  if (!x.on.length) return kinds[x.kind];
  if (data.screens.length < 2) return 'On your desktop';
  if (x.on.length === data.screens.length) return 'On every screen';
  return x.on.length === 1 ? `On screen ${x.on[0]}` : `On screens ${x.on.slice(0, -1).join(', ')} and ${x.on.at(-1)}`;
}

const lit = x => view === 'mine' && (data.target ? x.on.includes(number(data.target)) : x.on.length > 0);

function picture(x) {
  if (x.image) return `<img src="${esc(x.image)}" alt="" loading="lazy">`;
  if (x.video) return `<video src="${esc(x.video)}#t=1" preload="metadata" muted></video>`;
  return icon('screen');
}

function draw() {
  const q = find.value.trim().toLowerCase();
  const all = items();
  const shown = all.map((x, i) => [x, i]).filter(([x]) => x.title.toLowerCase().includes(q));
  const key = view + q + shown.map(([x]) => x.title + x.image).join('|');
  if (key !== shownKey) {
    shownKey = key;
    list.innerHTML = shown.map(([x, i]) => `<button class="item" data-i="${i}"><span class="shot">${picture(x)}</span><b title="${esc(x.title)}">${esc(x.title)}</b><span class="kind"></span></button>`).join('');
  }
  none.hidden = shown.length > 0 && (view === 'engine' || all.length > 1);
  none.textContent = view === 'engine'
    ? (shown.length || !all.length ? 'No video or web wallpapers found in Wallpaper Engine.' : `Nothing called “${find.value.trim()}”.`)
    : shown.length ? 'Add a folder of videos, pictures or web pages to see them here.' : `Nothing called “${find.value.trim()}”.`;
  mark();
}

function mark() {
  const all = items();
  for (const el of list.children) {
    const x = all[el.dataset.i];
    if (!x) continue;
    el.classList.toggle('on', lit(x));
    el.classList.toggle('copied', view === 'engine' && x.copied);
    el.classList.toggle('busy', view === 'engine' && x.busy);
    el.setAttribute('aria-pressed', lit(x));
    el.lastElementChild.textContent = spot(x);
  }
}

function screens() {
  const box = $('screens');
  box.hidden = view !== 'mine' || data.screens.length < 2;
  if (box.hidden) return;
  const left = Math.min(...data.screens.map(s => s.x));
  const top = Math.min(...data.screens.map(s => s.y));
  const right = Math.max(...data.screens.map(s => s.x + s.w));
  const bottom = Math.max(...data.screens.map(s => s.y + s.h));
  const k = Math.min(64 / (bottom - top), 300 / (right - left));
  const map = $('map');
  map.style.width = Math.round((right - left) * k) + 'px';
  map.style.height = Math.round((bottom - top) * k) + 'px';
  map.innerHTML = data.screens.map((s, i) => `<button class="mon${s.id === data.target ? ' on' : ''}" data-screen="${esc(s.id)}" title="${esc(`${s.name}, ${s.size}${s.main ? ', main' : ''}`)}" style="left:${Math.round((s.x - left) * k) + 1}px;top:${Math.round((s.y - top) * k) + 1}px;width:${Math.round(s.w * k) - 3}px;height:${Math.round(s.h * k) - 3}px;${s.image ? `background-image:url('${esc(s.image)}')` : ''}"><b>${i + 1}</b></button>`).join('');
  $('all').classList.toggle('on', !data.target);
  const s = data.screens.find(x => x.id === data.target);
  $('which').textContent = s ? `${s.name}, ${s.size}${s.main ? ', main' : ''}` : 'Pick a screen to give it its own wallpaper';
}

function layout() {
  const we = $('we');
  we.hidden = !data.hasEngine;
  we.textContent = view === 'engine' ? 'My wallpapers' : 'Wallpaper Engine';
  we.classList.toggle('on', view === 'engine');
  $('add').hidden = view === 'engine';
  find.placeholder = view === 'engine' ? 'Find in Wallpaper Engine' : 'Find a wallpaper';
  const about = $('about');
  about.hidden = view !== 'engine';
  const skipped = data.scenes ? ` ${data.scenes} scene ${data.scenes === 1 ? 'wallpaper is' : 'wallpapers are'} left out because only Wallpaper Engine can play scenes.` : '';
  about.textContent = `These stay in Wallpaper Engine and aren't added on their own. Pick one to copy it into your Wallpapers folder, then it shows up with the rest.${skipped}`;
  screens();
  draw();
}

function play(el) {
  const now = list.querySelector('.clip');
  const shot = el?.querySelector('.shot');
  if (now?.parentNode === shot) return;
  now?.remove();
  const x = view === 'mine' ? data.items[el?.dataset.i] : null;
  if (!x?.video) return;
  const v = document.createElement('video');
  v.className = 'clip';
  v.muted = v.loop = v.autoplay = true;
  v.src = x.video;
  shot.append(v);
}

function step(key) {
  const all = [...list.children];
  const at = all.indexOf(document.activeElement);
  if (at < 0) return key === 'ArrowDown' && all[0];
  const wide = all.filter(x => x.offsetTop === all[0].offsetTop).length;
  const to = at + { ArrowRight: 1, ArrowLeft: -1, ArrowDown: wide, ArrowUp: -wide }[key];
  return to < 0 ? find : all[Math.min(to, all.length - 1)];
}

find.addEventListener('input', draw);
list.addEventListener('pointerover', e => play(e.target.closest('.item')));
list.addEventListener('pointerleave', () => play(null));
list.addEventListener('focusin', e => play(e.target.closest('.item')));
list.addEventListener('click', e => {
  const el = e.target.closest('.item');
  if (!el) return;
  if (view === 'mine') host?.postMessage({ pick: +el.dataset.i });
  else if (!data.engine[el.dataset.i]?.busy) host?.postMessage({ copy: +el.dataset.i });
});
list.addEventListener('error', e => {
  if (e.target.tagName === 'IMG') e.target.outerHTML = icon('screen');
}, true);
$('add').addEventListener('click', () => host?.postMessage({ add: true }));
$('all').addEventListener('click', () => host?.postMessage({ screen: '' }));
$('map').addEventListener('click', e => {
  const el = e.target.closest('.mon');
  if (el) host?.postMessage({ screen: el.dataset.screen === data.target ? '' : el.dataset.screen });
});
$('we').addEventListener('click', () => {
  view = view === 'mine' ? 'engine' : 'mine';
  find.value = '';
  if (view === 'engine') host?.postMessage({ engine: true });
  layout();
});

addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (find.value) {
      find.value = '';
      return draw();
    }
    if (view === 'engine') {
      view = 'mine';
      return layout();
    }
    host?.postMessage({ close: true });
  } else if (e.key.startsWith('Arrow') && (e.target !== find || e.key === 'ArrowDown')) {
    const el = step(e.key);
    if (!el) return;
    e.preventDefault();
    el.focus();
  } else if (e.target !== find && e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.altKey) find.focus();
});

host?.addEventListener('message', e => {
  data = e.data;
  layout();
});
