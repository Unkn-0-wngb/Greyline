import { icon, button } from './icons.js';
import { glyph } from './glyphs.js';
import { embed } from './spacecams.js';
import { esc, setText } from './util.js';

export function createCard({ ui, pins }) {
  const el = document.createElement('section');
  el.id = 'card';
  el.className = 'panel';
  el.innerHTML = `
    <div class="media"><img alt=""><video muted loop autoplay playsinline></video><span class="credit"></span></div>
    <div class="views seg wide"></div>
    <header><i class="mark"></i><div><h2></h2><p></p></div>${button('card:close', 'close', 'Close')}</header>
    <div class="tags"></div>
    <div class="offer"></div>
    <div class="trip"></div>
    <dl></dl>
    <footer><div class="tools">${button('card:follow', 'follow', 'Follow')}${button('card:pin', 'pin', 'Pin')}${button('card:pop', 'popout', 'Open in its own window')}</div><span class="fresh"></span></footer>`;
  ui.append(el);

  const find = s => el.querySelector(s);
  const media = find('.media'), img = find('img'), video = find('video'), credit = find('.credit');
  const mark = find('.mark'), title = find('h2'), sub = find('header p');
  const views = find('.views'), tags = find('.tags'), offer = find('.offer'), trip = find('.trip'), rows = find('dl'), fresh = find('.fresh');
  const follow = find('[data-act="card:follow"]'), pin = find('[data-act="card:pin"]'), pop = find('[data-act="card:pop"]');

  let source = null;
  let following = false;
  let checked = 0;

  function dropVideo() {
    if (video._hls) video._hls.destroy();
    video._hls = null;
    video.dataset.hls = '';
    video.onerror = null;
    video.removeAttribute('poster');
    if (video.hasAttribute('src')) {
      video.removeAttribute('src');
      video.load();
    }
  }

  function picture(src) {
    video.hidden = true;
    img.hidden = !src;
    if (src && img.getAttribute('src') !== src) img.src = src;
  }

  function play(m) {
    media.classList.toggle('on', !!m);
    media.classList.toggle('whole', !!m?.whole);
    media.classList.toggle('night', !!m?.night);
    if (m?.kind !== 'frame') media.querySelector('iframe')?.remove();
    if (!m) {
      dropVideo();
      img.removeAttribute('src');
      return;
    }
    setText(credit, m.kind === 'frame' ? '' : m.credit || '');
    if (m.link) credit.dataset.act = 'link:' + m.link;
    else delete credit.dataset.act;
    if (m.kind === 'frame') {
      dropVideo();
      picture('');
      embed(media, m.src);
      return;
    }
    if (m.kind === 'image' || !m.kind) {
      if (video.hasAttribute('src') || video.dataset.hls) dropVideo();
      picture(m.src);
      return;
    }
    const failed = () => { dropVideo(); video.dataset.hls = m.src; picture(m.fallback); };
    if (m.kind === 'hls') {
      if (video.dataset.hls === m.src) return;
      dropVideo();
      video.hidden = false;
      img.hidden = true;
      if (m.fallback) video.poster = m.fallback;
      m.attach(video, failed);
      video.dataset.hls = m.src;
      return;
    }
    if (video.dataset.hls === m.src) return;
    dropVideo();
    video.hidden = false;
    img.hidden = true;
    if (m.fallback) video.poster = m.fallback;
    video.onerror = failed;
    video.dataset.hls = m.src;
    video.src = m.src;
  }

  img.addEventListener('error', () => { if (!source?.data()?.popout) media.classList.remove('on'); });

  const same = (node, html) => {
    if (node._html === html) return;
    node._html = html;
    node.innerHTML = html;
  };

  function leg(t) {
    if (!t) return '';
    const p = Math.round(Math.max(0, Math.min(1, t.progress ?? 0)) * 1000) / 10;
    return `<div class="end"><b>${esc(t.from.code)}</b><span>${esc(t.from.name)}</span></div>
      <div class="way"><u style="width:${p}%"></u><i style="left:${p}%">${glyph('airliner')}</i></div>
      <div class="end to"><b>${esc(t.to.code)}</b><span>${esc(t.to.name)}</span></div>`;
  }

  function fill() {
    const d = source?.data();
    if (!d) return;
    same(mark, glyph(d.glyph, d.tone));
    mark.style.transform = d.heading === undefined || d.heading === null ? '' : `rotate(${Math.round(d.heading)}deg)`;
    setText(title, d.title);
    setText(sub, d.sub || '');
    play(d.media);
    same(views, (d.views || []).map((v, i) => `<button data-act="card:view:${i}"${i === d.view ? ' class="on"' : ''} aria-pressed="${i === d.view}">${esc(v)}</button>`).join(''));
    same(tags, (d.tags || []).map(t => `<span class="tag ${t.kind || ''}">${esc(t.text)}</span>`).join(''));
    same(offer, d.offer ? `<span>${esc(d.offer.text)}</span>${d.offer.label ? `<button class="btn" data-act="${d.offer.act}">${esc(d.offer.label)}</button>` : ''}` : '');
    same(trip, leg(d.trip));
    same(rows, d.rows.filter(r => r[1]).map(r => `<dt>${esc(r[0])}</dt><dd>${esc(r[1])}</dd>`).join(''));
    setText(fresh, d.fresh || '');
    pop.hidden = !d.popout;
    follow.hidden = !source.at;
    follow.classList.toggle('on', following);
    follow.setAttribute('aria-pressed', following);
    const held = pins.has(source.kind, source.id());
    pin.classList.toggle('on', held);
    pin.setAttribute('aria-pressed', held);
    pin.setAttribute('aria-label', held ? 'Unpin' : 'Pin');
    pin.title = held ? 'Unpin' : 'Pin';
  }

  function close() {
    if (!source) return;
    const s = source;
    source = null;
    following = false;
    el.classList.remove('show');
    play(null);
    s.close();
  }

  return {
    el,
    show(next) {
      if (source && source !== next) {
        const s = source;
        source = null;
        s.close();
      }
      source = next;
      following = !!next.at;
      views._html = tags._html = offer._html = trip._html = rows._html = null;
      play(null);
      fill();
      el.classList.add('show');
    },
    hide(which) { if (source === which) close(); },
    close,
    fill(which) { if (!which || which === source) fill(); },
    tick(now) {
      if (!source || now - checked < 400) return;
      checked = now;
      fill();
    },
    current: () => (source ? { kind: source.kind, id: source.id() } : null),
    view(n) {
      source?.look?.(n);
      fill();
    },
    toggleFollow() { following = !following; fill(); },
    stopFollow() { if (following) { following = false; fill(); } },
    target: now => (source && following && source.at ? source.at(now) : null),
    near: () => source?.near ?? 0,
  };
}
