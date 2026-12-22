import { button, icon } from './icons.js';
import { glyph } from './glyphs.js';
import { recall, remember, setText } from './util.js';

const missing = { air: ['airliner', 'Out of range right now'], ship: ['boat', 'Out of range right now'], sat: ['satellite', 'No orbit data yet'], cam: ['camera', 'Camera list is loading'] };

export function createPins({ ui, sources }) {
  const el = document.createElement('section');
  el.id = 'pins';
  el.className = 'panel widget';
  el.innerHTML = `<button class="bar" data-act="pins:toggle" aria-expanded="true">${icon('pin')}<h2>Pinned</h2>${icon('chevron')}</button><div class="fold"><div class="rows"></div></div>`;
  el.classList.toggle('min', localStorage.getItem('pinsMin') === '1');
  ui.append(el);
  const box = el.querySelector('.rows');

  let list = recall('pins', []);
  let drawn = '';
  let checked = 0;
  let drag = null;

  const save = () => remember('pins', list);
  const has = (kind, id) => list.some(p => p.kind === kind && p.id === id);

  function toggle({ kind, id }) {
    const i = list.findIndex(p => p.kind === kind && p.id === id);
    if (i >= 0) list.splice(i, 1);
    else list.push({ kind, id });
    save();
    checked = 0;
  }

  function matchPlaces(names) {
    list = list.filter(p => p.kind !== 'place' || names.includes(p.id));
    list.unshift(...names.filter(n => !has('place', n)).map(id => ({ kind: 'place', id })));
    save();
    checked = 0;
  }

  function layout() {
    drawn = list.map(p => p.kind + p.id).join('|');
    box.innerHTML = list.map((p, i) => p.kind === 'place'
      ? `<div class="pin spot" data-act="pin:go:${i}"><div class="what"><b></b><span></span></div><time></time><div class="sky"><i></i></div></div>`
      : `<div class="pin" data-act="pin:go:${i}"><i class="mark"></i><div class="what"><b></b><span></span></div>${button(`pin:x:${i}`, 'close', 'Unpin', 'small')}</div>`).join('');
  }

  function update(now) {
    if (drag || now - checked < 500) return;
    checked = now;
    if (drawn !== list.map(p => p.kind + p.id).join('|')) layout();
    el.classList.toggle('empty', !list.length);
    let named = false;
    list.forEach((p, i) => {
      const row = box.children[i];
      const info = sources[p.kind]?.get(p.id);
      if (info && info.title !== p.name) { p.name = info.title; named = true; }
      setText(row.querySelector('b'), info?.title || p.name || String(p.id));
      setText(row.querySelector('span'), info ? info.sub || '' : missing[p.kind]?.[1] || '');
      row.classList.toggle('lost', !info);
      if (p.kind === 'place') {
        if (!info) return;
        setText(row.querySelector('time'), info.time);
        const sky = row.querySelector('.sky');
        if (sky.dataset.css !== info.strip.css) sky.style.background = sky.dataset.css = info.strip.css;
        sky.firstChild.style.left = info.strip.at + '%';
        return;
      }
      const mark = row.querySelector('.mark');
      const look = glyph(info?.glyph || missing[p.kind]?.[0] || 'dot', info?.tone || '#8fa3b8');
      if (mark.dataset.look !== look) mark.innerHTML = mark.dataset.look = look;
      mark.style.transform = info?.heading ? `rotate(${Math.round(info.heading)}deg)` : '';
    });
    if (named) save();
  }

  function number() {
    [...box.children].forEach((row, i) => {
      row.dataset.act = `pin:go:${i}`;
      const x = row.querySelector('.ib');
      if (x) x.dataset.act = `pin:x:${i}`;
    });
    drawn = list.map(p => p.kind + p.id).join('|');
  }

  function dragTo(y) {
    const rows = box.children;
    const row = rows[drag.i];
    const top = box.getBoundingClientRect().top;
    const slide = () => { row.style.transform = `translateY(${y - top - drag.grab - row.offsetTop}px)`; };
    slide();
    const middle = y - drag.grab + row.offsetHeight / 2 - top;
    const past = r => r.offsetTop + r.offsetHeight / 2;
    let j = drag.i;
    if (j > 0 && middle < past(rows[j - 1])) j--;
    else if (j < rows.length - 1 && middle > past(rows[j + 1])) j++;
    if (j === drag.i) return;
    list.splice(j, 0, ...list.splice(drag.i, 1));
    box.insertBefore(row, j > drag.i ? rows[j].nextSibling : rows[j]);
    drag.i = j;
    number();
    slide();
  }

  return {
    has, toggle, matchPlaces, update,
    redraw() { checked = 0; },
    at: i => list[i],
    remove(i) { if (list[i] && list[i].kind !== 'place') toggle(list[i]); },
    flip() {
      const min = el.classList.toggle('min');
      el.querySelector('.bar').setAttribute('aria-expanded', !min);
      localStorage.setItem('pinsMin', min ? '1' : '0');
    },
    grab(i, row, y) { drag = { i, from: y, grab: y - row.getBoundingClientRect().top, moved: false }; },
    drag(y) {
      if (!drag) return false;
      if (!drag.moved && Math.abs(y - drag.from) > 6) {
        drag.moved = true;
        box.children[drag.i].classList.add('drag');
      }
      if (drag.moved) dragTo(y);
      return true;
    },
    drop() {
      const d = drag;
      drag = null;
      if (!d?.moved) return false;
      const row = box.children[d.i];
      row.classList.remove('drag');
      row.style.transform = '';
      save();
      return true;
    },
  };
}
