import { button, icon, logo } from './icons.js';
import { clamp, esc, post, setText } from './util.js';

const minute = 60000;
const loops = [['repeat', 'Repeat', 2], ['repeatOne', 'Stop repeating', 0], ['repeat', 'Repeat one song', 1]];

function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const two = n => String(n).padStart(2, '0');
  return s < 3600 ? `${Math.floor(s / 60)}:${two(s % 60)}` : `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}

function tint(img) {
  const c = new OffscreenCanvas(12, 12).getContext('2d');
  c.drawImage(img, 0, 0, 12, 12);
  const { data } = c.getImageData(0, 0, 12, 12);
  const sum = [0, 0, 0];
  let all = 0;
  for (let i = 0; i < data.length; i += 4) {
    const px = [data[i], data[i + 1], data[i + 2]];
    const weight = 8 + Math.max(...px) - Math.min(...px);
    px.forEach((v, n) => { sum[n] += v * weight; });
    all += weight;
  }
  const mean = sum.map(v => v / all);
  const k = 82 / Math.max(40, ...mean);
  return `rgb(${mean.map(v => Math.round(v * k)).join(' ')})`;
}

export function createPlayer({ dock, settings }) {
  const el = document.createElement('section');
  el.id = 'player';
  el.className = 'shut';
  el.setAttribute('aria-label', 'Music');
  el.innerHTML = `<div class="deck">
    <div class="song" data-act="music:app"><div class="art"></div><div class="what"><b></b><span></span><time></time></div>${button('music:close', 'close', 'Close the player', 'small')}<button class="more" data-act="music:browse" aria-expanded="false">Browse${icon('chevron')}</button></div>
    <div class="seek" data-act="slider:seek" role="slider" aria-label="Position in the song" aria-valuemin="0"><i></i></div>
    <div class="keys">${button('music:shuffle', 'shuffle', 'Shuffle')}${button('music:prev', 'prev', 'Previous')}${button('music:toggle', 'play', 'Play', 'play')}${button('music:next', 'next', 'Next')}${button('music:repeat', 'repeat', 'Repeat')}${button('music:mute', 'volume', 'Mute', 'mute')}<div class="vol" data-act="slider:volume" role="slider" aria-label="Volume" aria-valuemin="0" aria-valuemax="100"><i></i></div></div>
    <div class="browse"><div class="tray"><div class="look" data-act="music:type">${icon('search')}<p><span></span><i class="caret"></i></p>${logo('spotify')}</div><div class="found"></div><small class="said"></small></div></div>
  </div>`;
  dock.append(el);
  const key = dock.querySelector('[data-act="quick:spotify"]');
  const find = s => el.querySelector(s);
  const art = find('.art');
  const seek = find('.seek');
  const vol = find('.vol');

  let m = {};
  let cover = {};
  let drawn = null;
  let open = localStorage.getItem('playerOpen') === '1';
  let closed = 0;
  let source = '';
  let stopped = 0;
  let mine = {};
  let until = 0;
  let blank = 0;
  let starting = 0;
  let pulled = null;
  let told = 0;
  let browsing = false;
  let typing = false;
  let query = '';
  let waitFor = 0;
  let picks = [];
  let lists = null;
  let found = null;
  let note = '';
  let listsAt = 0;
  let who = '';

  const visible = () => open || settings.autoPlayer && !closed && !!m.title && (m.playing || Date.now() - stopped < 10 * minute);
  const elsewhere = () => !!m.title && !m.spotify;
  const at = () => (m.length ? clamp(m.position + (m.playing ? (Date.now() - m.from) * m.rate : 0), 0, m.length) : 0);

  function show(v) {
    clearTimeout(blank);
    if (!v.title && !v.failed && m.title) blank = setTimeout(() => take(v), 1200);
    else take(v);
  }

  function take(v) {
    const now = Date.now();
    if (now < until) Object.assign(v, mine);
    if (v.playing) {
      if (now - closed > 3000 && (v.app !== source || !m.playing && now - stopped > 5 * minute)) closed = 0;
      source = v.app;
    } else if (m.playing) stopped = now;
    if (!v.from) v.from = now - v.at < 24 * 60 * minute ? v.at : now;
    if (v.playing || v.failed) stopStarting();
    m = v;
    draw();
  }

  function guess(change) {
    mine = Date.now() < until ? { ...mine, ...change } : change;
    until = Date.now() + 500;
    Object.assign(m, change);
    draw();
  }

  function stopStarting() {
    clearTimeout(starting);
    starting = 0;
  }

  function face(act, name, label, state) {
    const b = find(`[data-act="music:${act}"]`);
    if (b.dataset.look !== name) b.innerHTML = icon(b.dataset.look = name);
    b.title = label;
    b.setAttribute('aria-label', label);
    b.classList.toggle('on', state === true);
    b.classList.toggle('no', state === null);
    b.setAttribute('aria-disabled', state === null);
  }

  function paint() {
    const id = m.title ? m.cover || 'none' : 'idle';
    if (id === drawn || id === m.cover && id !== cover.id) return;
    drawn = id;
    el.style.removeProperty('--tint');
    if (id !== cover.id) {
      art.innerHTML = id === 'idle' || m.spotify ? logo('spotify') : icon('music');
      return;
    }
    const img = new Image();
    img.alt = '';
    img.onload = () => {
      if (drawn !== id) return;
      art.replaceChildren(img);
      el.style.setProperty('--tint', tint(img));
    };
    img.src = cover.url;
  }

  function draw() {
    const on = !!m.title;
    const shown = visible();
    el.classList.toggle('shut', !shown);
    el.classList.toggle('idle', !on);
    el.classList.toggle('starting', !!starting);
    el.classList.toggle('spotify', !elsewhere());
    key.classList.toggle('on', shown && !elsewhere());
    key.classList.toggle('playing', !!(m.spotify && m.playing));
    key.setAttribute('aria-pressed', shown && !elsewhere());
    setText(find('b'), on ? m.title : starting ? 'Starting Spotify' : m.failed ? 'Spotify didn’t start playing' : 'Nothing playing');
    setText(find('.what span'), on ? m.artist : starting ? 'This takes a few seconds' : m.failed ? 'Click to open it and pick a song' : 'Press play to start Spotify');
    face('toggle', m.playing ? 'pause' : 'play', m.playing ? 'Pause' : 'Play');
    face('prev', 'prev', 'Previous', on && m.prev ? false : null);
    face('next', 'next', 'Next', on && m.next ? false : null);
    face('shuffle', 'shuffle', m.shuffle ? 'Turn shuffle off' : 'Shuffle', m.shuffle ?? null);
    const [name, label] = loops[m.repeat || 0];
    face('repeat', name, label, m.repeat == null ? null : m.repeat > 0);
    face('mute', m.muted ? 'silent' : 'volume', m.muted ? 'Unmute' : 'Mute', m.volume == null ? null : false);
    vol.classList.toggle('no', m.volume == null);
    vol.style.setProperty('--at', (m.muted ? 0 : m.volume || 0) + '%');
    vol.setAttribute('aria-valuenow', m.volume || 0);
    vol.setAttribute('aria-valuetext', m.volume == null ? 'No volume yet' : m.muted ? 'Muted' : `Volume ${m.volume}%`);
    paint();
    tick();
    shelf();
  }

  function shelf() {
    el.classList.toggle('linked', !!who);
    if (!who && browsing) {
      browsing = false;
      if (typing) {
        typing = false;
        post({ t: 'search', v: false });
      }
    }
    el.classList.toggle('browsing', browsing);
    const more = find('.more');
    more.setAttribute('aria-expanded', browsing);
    if (!browsing) return;
    const look = find('.look');
    look.classList.toggle('typing', typing);
    look.classList.toggle('blank', !query);
    setText(find('.look span'), query || (typing ? '' : 'Search songs and playlists'));
    const rows = [];
    picks = [];
    const row = (x, sub) => {
      picks.push(x.uri);
      const pic = x.image ? `<img src="${esc(x.image)}" alt="">` : x.liked ? `<i class="liked">${icon('heart')}</i>` : `<i>${icon('music')}</i>`;
      return `<div class="pick" data-act="music:play:${picks.length - 1}">${pic}<p><b>${esc(x.name)}</b><span>${esc(sub)}</span></p></div>`;
    };
    const songs = n => (n < 0 ? '' : `${n} ${n === 1 ? 'song' : 'songs'}`);
    const about = (...bits) => bits.filter(Boolean).join(', ') || 'Playlist';
    if (query && found?.q === query) {
      for (const t of found.tracks) rows.push(row(t, t.by));
      if (found.lists.length) rows.push('<h3>Playlists</h3>');
      for (const l of found.lists) rows.push(row(l, about(l.by, songs(l.count))));
      if (!found.tracks.length && !found.lists.length) rows.push(`<p class="empty">Nothing on Spotify called “${esc(query)}”.</p>`);
    } else if (!query && lists) {
      for (const l of lists) rows.push(row(l, l.liked || l.by === who ? about(songs(l.count)) : about(l.by, songs(l.count))));
      if (!lists.length) rows.push('<p class="empty">You have no playlists yet. Search for something to play.</p>');
    } else if (!note) rows.push(`<p class="empty">${query ? 'Searching' : 'Loading your playlists'}</p>`);
    const html = rows.join('');
    const box = find('.found');
    if (box.dataset.html !== html) {
      box.innerHTML = html;
      box.dataset.html = html;
      box.scrollTop = 0;
    }
    edges();
    setText(find('.said'), note);
  }

  function edges() {
    const box = find('.found');
    box.classList.toggle('above', box.scrollTop > 3);
    box.classList.toggle('below', box.scrollTop + box.clientHeight < box.scrollHeight - 3);
  }

  function browse(on) {
    browsing = on;
    note = '';
    if (on && (!lists || Date.now() - listsAt > 10 * minute)) {
      listsAt = Date.now();
      post({ t: 'spotify', v: 'lists' });
    }
    if (!on) stop();
    draw();
  }

  function heard(v) {
    if (v.kind === 'lists') {
      lists = v.lists;
      note = '';
    } else if (v.kind === 'found') {
      found = v;
      note = '';
    } else if (v.kind === 'error' && !lists) {
      listsAt = 0;
      note = v.text;
    }
    else if (v.kind === 'error' || v.kind === 'opened') note = v.text;
    else if (v.kind === 'played') {
      note = '';
      browsing = false;
      stop();
    }
    draw();
  }

  function look() {
    clearTimeout(waitFor);
    if (!query.trim()) return draw();
    waitFor = setTimeout(() => post({ t: 'spotify', v: 'search', q: query.trim() }), 450);
    draw();
  }

  function begin() {
    if (typing) return;
    typing = true;
    post({ t: 'search', v: true });
    draw();
  }

  function stop() {
    if (!typing) return;
    typing = false;
    post({ t: 'search', v: false });
    draw();
  }

  function typed(k) {
    if (!typing) return;
    if (k === 'Escape') {
      if (query) {
        query = '';
        return look();
      }
      return stop();
    }
    if (k === 'Enter') {
      clearTimeout(waitFor);
      if (query.trim()) post({ t: 'spotify', v: 'search', q: query.trim() });
      return;
    }
    if (k === 'Backspace') query = [...query].slice(0, -1).join('');
    else if (k.length === 1 && query.length < 100) query += k;
    else return;
    look();
  }

  function paste(t) {
    if (!typing) return;
    query = (query + String(t).replace(/\s+/g, ' ')).slice(0, 100);
    look();
  }

  function tick() {
    if (el.classList.contains('shut') === visible()) return draw();
    const now = pulled ?? at();
    const part = m.length ? (now / m.length) * 100 + '%' : '0%';
    seek.style.setProperty('--at', part);
    key.style.setProperty('--at', part);
    if (el.classList.contains('shut')) return;
    seek.classList.toggle('no', !m.length || !m.seek);
    seek.setAttribute('aria-valuemax', Math.round((m.length || 0) / 1000));
    seek.setAttribute('aria-valuenow', Math.round(now / 1000));
    seek.setAttribute('aria-valuetext', clock(now));
    const time = m.length ? `${clock(now)} of ${clock(m.length)}` : m.playing ? 'Playing' : 'Paused';
    setText(find('time'), !m.title ? '' : m.spotify || !m.app ? time : `${time} in ${m.app}`);
  }

  function set(on) {
    if (on && elsewhere()) m = {};
    open = on;
    closed = on ? 0 : Date.now();
    localStorage.setItem('playerOpen', on ? '1' : '0');
    post({ t: 'music', v: 'only', n: on ? 1 : 0 });
    draw();
  }

  function run(how) {
    if (how === 'flip') return set(!visible() || elsewhere());
    if (how === 'close') return set(false);
    if (how === 'browse') return browse(!browsing);
    if (how === 'type') return begin();
    if (how.startsWith('play:')) {
      const uri = picks[+how.slice(5)];
      if (uri) post({ t: 'spotify', v: 'play', q: uri });
      note = uri ? 'Starting it' : '';
      return draw();
    }
    if (how === 'toggle' && starting) return;
    if (how !== 'app' && find(`[data-act="music:${how}"]`).classList.contains('no')) return;
    const next = { shuffle: m.shuffle ? 0 : 1, repeat: loops[m.repeat || 0][2], mute: m.muted ? 0 : 1 }[how];
    if (how === 'shuffle') guess({ shuffle: !m.shuffle });
    else if (how === 'repeat') guess({ repeat: next });
    else if (how === 'mute') guess({ muted: !m.muted });
    else if (how === 'toggle' && m.title) {
      if (m.playing) stopped = Date.now();
      guess({ playing: !m.playing, position: at(), from: Date.now() });
    } else if (how === 'toggle') {
      m = {};
      starting = setTimeout(() => take({ failed: true }), 30000);
      draw();
    }
    post({ t: 'music', v: how, n: next || 0 });
  }

  function slide(what, part, done) {
    if (what === 'seek') {
      if (!m.length || !m.seek) return;
      pulled = done ? null : part * m.length;
      if (done) {
        guess({ position: part * m.length, from: Date.now() });
        post({ t: 'music', v: 'seek', n: Math.round(m.position) });
      } else tick();
    } else if (m.volume != null) {
      guess({ volume: Math.round(part * 100), muted: part < 0.005 });
      if (!done && Date.now() - told < 70) return;
      told = Date.now();
      post({ t: 'music', v: 'volume', n: m.volume });
    }
  }

  function turn(step) {
    if (m.volume != null) slide('volume', clamp((m.muted ? 0 : m.volume) + step, 0, 100) / 100, true);
  }

  find('.found').addEventListener('scroll', edges);
  draw();

  return {
    show, run, slide, turn, tick, heard, paste, stop,
    signed(name) {
      if (name === who) return;
      who = name;
      lists = found = null;
      draw();
    },
    key: typed,
    typing: () => typing,
    holds: el => !!el?.closest?.('#player .browse'),
    cover(c) { cover = { id: c.id, url: c.v }; paint(); },
  };
}
