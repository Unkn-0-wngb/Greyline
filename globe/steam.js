import { button, icon } from './icons.js';
import { esc, post, setText, since, span } from './util.js';

const room = 1000;
const most = 8;
const order = { game: 0, online: 1, busy: 2, away: 3, offline: 4, '': 5 };
const cdn = id => `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/library_600x900.jpg`;

function status(f) {
  if (f.state === 'game') return f.game ? `Playing ${f.game}` : 'Playing a game';
  if (f.state === 'online') return f.phone ? 'Online on phone' : 'Online';
  if (f.state === 'busy') return 'Busy';
  if (f.state === 'away') return 'Away';
  if (f.state === 'offline') return f.since ? `Last online ${since(Date.now() - f.since)}` : 'Offline';
  return '';
}

const size = b => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`);
const part = d => (d.total ? Math.min(100, Math.floor((d.done / d.total) * 100)) : 0);
const playedFor = g => (g.started && Date.now() - g.started >= 60000 ? span((Date.now() - g.started) / 60000) : '');

function loading(d) {
  if (d.state === 'installing') return `Installing, ${part(d)}%`;
  if (d.state === 'queued') return d.total ? `Queued, ${size(d.total)}` : 'Queued';
  if (d.state === 'paused') return `Paused at ${part(d)}%`;
  return d.total ? `${part(d)}% of ${size(d.total)}` : 'Starting';
}

function played(g, recent) {
  if (g.playing) return playedFor(g) ? `${g.name}, playing for ${playedFor(g)}` : `${g.name}, playing now`;
  if (!recent) return `${g.name}, ${g.hours < 1 ? 'under an hour' : `${Math.round(g.hours)} h`} in the last 3 months`;
  return `${g.name}, played ${since(Date.now() - g.last)}`;
}

export function createSteam({ dock }) {
  const el = document.createElement('section');
  el.id = 'steam';
  el.className = 'shut';
  el.setAttribute('aria-label', 'Steam');
  el.innerHTML = `<div class="hub">
    <header><h2>Steam</h2><button class="clear" data-act="steam:open">Open Steam</button>${button('steam:close', 'close', 'Close Steam', 'small')}</header>
    <div class="pals"></div>
    <div class="shelf loads"><h3>Downloads</h3><div class="list"></div></div>
    <div class="shelf recent"><h3>Recently played</h3><div class="covers"></div></div>
    <div class="shelf most"><h3>Most played</h3><div class="covers"></div></div>
  </div>`;
  dock.append(el);
  const toggle = dock.querySelector('[data-act="quick:steam"]');
  const pals = el.querySelector('.pals');
  let open = localStorage.getItem('steamOpen') === '1';
  let data = { friends: [], live: false, saved: false };
  let games = { recent: [], most: [], downloads: [] };
  let typing = null;
  let draft = '';
  let mode = '';
  let wait = 0;
  let idle = 0;
  let ticking = 0;

  const friend = id => data.friends.find(f => f.id === id);

  function place() {
    el.classList.toggle('shut', !open);
    toggle?.classList.toggle('on', open);
    clearInterval(ticking);
    if (open) {
      post({ t: 'steam', v: 'look' });
      ticking = setInterval(() => post({ t: 'steam', v: 'look' }), 60000);
    }
  }

  function flip(on = !open) {
    open = on;
    localStorage.setItem('steamOpen', open ? '1' : '0');
    if (!open) stop();
    place();
  }

  function drawPals() {
    const list = data.friends.filter(f => f.name).slice(0, most).sort((a, b) => order[a.state] - order[b.state]);
    let html = list.map(f => `<div class="pal ${f.state || 'offline'}" data-act="steam:talk:${esc(f.id)}">
      <div class="face"><img src="${esc(f.avatar)}" alt=""></div>
      <div class="about"><b>${esc(f.name)}</b><span>${esc(status(f))}</span></div>
      ${button(`steam:chat:${esc(f.id)}`, 'chat', `Message ${esc(f.name)}`, 'small')}
    </div>${typing === f.id ? composer(f) : ''}`).join('');
    if (!data.friends.length) html = '<p class="nudge">Pick the friends to show here in Messages settings.<button class="btn" data-act="steam:pick">Choose friends</button></p>';
    else if (!list.length) html = '<p class="nudge">Looking up your friends</p>';
    if (!data.saved) html += '<p class="nudge">Connect Steam to message them from here and see their messages next to Discord and Telegram.<button class="btn" data-act="steam:signin">Connect Steam</button></p>';
    if (pals.dataset.html !== html) {
      pals.dataset.html = html;
      pals.innerHTML = html;
      for (const img of pals.querySelectorAll('.face img')) img.onerror = () => img.remove();
    }
    if (typing) fillComposer();
  }

  function composer(f) {
    return `<div class="reply" data-act="steam:talk:${esc(f.id)}" data-mode="${mode}"><p><span></span><i class="caret"></i></p>${button(`steam:send:${esc(f.id)}`, 'send', 'Send', 'small')}<small></small></div>`;
  }

  function fillComposer() {
    const box = pals.querySelector('.reply');
    const f = friend(typing);
    if (!box || !f) return;
    box.dataset.mode = mode;
    box.classList.toggle('blank', !draft);
    setText(box.querySelector('span'), draft || `Message ${f.name}`);
    setText(box.querySelector('small'), { typing: 'Enter sends it, Esc closes', sending: 'Sending', sent: 'Sent', failed: 'Steam didn’t send it. Press the arrow to try again.' }[mode] || 'Not sent yet');
    box.querySelector('p').scrollTop = 1e6;
  }

  function drawLoads(all) {
    const list = all.filter(d => d.state !== 'paused');
    const shelf = el.querySelector('.shelf.loads');
    shelf.hidden = !list.length;
    const html = list.slice(0, 3).map(d => `<button class="load ${esc(d.state)}" data-act="steam:downloads" aria-label="${esc(d.name)}, ${esc(loading(d))}">
      <img src="${esc(d.cover || cdn(d.id))}" alt="" data-id="${esc(d.id)}"><span class="what"><b>${esc(d.name || 'Steam game')}</b><span>${esc(loading(d))}</span></span><i class="meter"><i style="width: ${part(d)}%"></i></i></button>`).join('');
    const row = shelf.querySelector('.list');
    if (row.dataset.html === html) return;
    row.dataset.html = html;
    row.innerHTML = html;
    for (const img of row.querySelectorAll('img')) img.onerror = () => { if (img.src !== cdn(img.dataset.id)) img.src = cdn(img.dataset.id); else img.style.visibility = 'hidden'; };
  }

  function drawShelf(name, list, recent) {
    const shelf = el.querySelector('.shelf.' + name);
    shelf.hidden = !list.length;
    const loads = new Map((games.downloads || []).map(d => [d.id, d]));
    const html = list.map(g => `<button class="cover${g.playing ? ' playing' : ''}" data-act="steam:play:${esc(g.id)}" aria-label="${esc(played(g, recent))}">
      <img src="${esc(g.cover || cdn(g.id))}" alt="" data-id="${esc(g.id)}"><span>${esc(g.name)}</span>${g.playing ? `<i class="tag">${esc(playedFor(g) || 'Playing')}</i>` : loads.has(g.id) ? `<i class="meter"><i style="width: ${part(loads.get(g.id))}%"></i></i>` : ''}</button>`).join('');
    const row = shelf.querySelector('.covers');
    if (row.dataset.html === html) return;
    row.dataset.html = html;
    row.innerHTML = html;
    for (const img of row.querySelectorAll('img')) {
      img.onload = () => img.parentElement.classList.add('art');
      img.onerror = () => {
        if (img.src !== cdn(img.dataset.id)) img.src = cdn(img.dataset.id);
        else img.remove();
      };
    }
  }

  function draw() {
    drawPals();
    drawLoads(games.downloads || []);
    drawShelf('recent', games.recent || [], true);
    drawShelf('most', games.most || [], false);
    el.classList.toggle('bare', !(games.recent || []).length && !(games.most || []).length && !(games.downloads || []).some(d => d.state !== 'paused'));
  }

  function show(v, g) {
    data = v || data;
    games = g || games;
    if (typing && (!data.live || !friend(typing))) stop();
    draw();
  }

  function listen(on) {
    clearTimeout(idle);
    if (on) idle = setTimeout(stop, 60000);
  }

  function talk(id) {
    const f = friend(id);
    if (!f) return;
    if (!data.live) return post({ t: 'steam', v: 'chat', id, text: f.name });
    if (typing === id && mode === 'typing') return;
    if (mode === 'sending') return;
    if (typing !== id) draft = '';
    typing = id;
    mode = 'typing';
    post({ t: 'search', v: true });
    listen(true);
    drawPals();
  }

  function stop() {
    if (!typing) return;
    if (mode === 'sending') return;
    typing = null;
    mode = '';
    listen(false);
    post({ t: 'search', v: false });
    drawPals();
  }

  function send() {
    const text = draft.trim();
    if (!typing || !text || mode === 'sending') return;
    mode = 'sending';
    listen(false);
    post({ t: 'search', v: false });
    clearTimeout(wait);
    wait = setTimeout(() => note({ app: 'steam', kind: 'failed', id: 'st:' + typing }), 15000);
    post({ t: 'steam', v: 'send', id: typing, text });
    fillComposer();
  }

  function note(m) {
    if (m.app !== 'steam' || !typing || m.id !== 'st:' + typing || mode !== 'sending' && !(mode === 'failed' && m.kind === 'sent')) return;
    if (m.kind !== 'sent' && m.kind !== 'failed') return;
    clearTimeout(wait);
    mode = m.kind;
    fillComposer();
    if (m.kind !== 'sent') return;
    setTimeout(() => {
      if (mode !== 'sent') return;
      draft = '';
      mode = 'typing';
      stop();
    }, 2000);
  }

  function key(k) {
    if (!typing || mode === 'sending') return;
    if (k === 'Escape') return stop();
    if (k === 'Enter') return send();
    if (mode !== 'typing') {
      mode = 'typing';
      post({ t: 'search', v: true });
    }
    if (k === 'Backspace') draft = [...draft].slice(0, -1).join('');
    else if (k.length === 1 && draft.length < room) draft += k;
    fillComposer();
    listen(true);
  }

  function paste(t) {
    if (!typing || mode === 'sending') return;
    draft = (draft + String(t).replace(/\s*\n\s*/g, ' ')).slice(0, room);
    fillComposer();
    listen(true);
  }

  function launch(id) {
    const cover = el.querySelector(`[data-act="steam:play:${CSS.escape(id)}"]`);
    cover?.classList.add('busy');
    setTimeout(() => cover?.classList.remove('busy'), 2500);
    post({ t: 'steam', v: 'play', id });
  }

  function run(how, id) {
    if (how === 'flip') flip();
    else if (how === 'close') flip(false);
    else if (how === 'open') post({ t: 'steam', v: 'open' });
    else if (how === 'signin') post({ t: 'steam', v: 'signin' });
    else if (how === 'play') launch(id);
    else if (how === 'downloads') post({ t: 'steam', v: 'downloads' });
    else if (how === 'chat') {
      const f = friend(id);
      if (data.live) talk(id);
      else if (f) post({ t: 'steam', v: 'chat', id, text: f.name });
    } else if (how === 'talk') talk(id);
    else if (how === 'send') {
      if (mode === 'failed') mode = 'typing';
      send();
    }
  }

  place();
  draw();

  return { run, show, note, key, paste, stop, friends: () => data.friends, isOpen: () => open, typing: () => !!typing && mode !== 'sending', holds: t => !!t && el.contains(t) && !!t.closest('.reply, .pal') };
}
