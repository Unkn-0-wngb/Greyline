import { button, icon, logo } from './icons.js';
import { esc, post, recall, remember, setText } from './util.js';

const most = 12;
const kept = 30;
const brief = 3;
const room = 1000;
const faces = 10;
const main = new URLSearchParams(location.search).has('main');
const still = matchMedia('(prefers-reduced-motion: reduce)');
const names = { discord: 'Discord', telegram: 'Telegram', steam: 'Steam' };
const apps = m => (m.app === 'telegram' || m.app === 'steam' ? m.app : 'discord');

const links = t => t.replace(/https?:\/\/(?:www\.)?([^\s/]+)\S*/g, '$1');

function tidy(text, app) {
  if (app === 'telegram') return links(esc(text));
  if (app === 'steam') return links(esc(text)).replace(/:([a-z][\w]{1,39}):/gi, (all, name) => `<img class="emoji" alt=":${name}:" src="https://community.akamai.steamstatic.com/economy/emoticon/${name}">`);
  return links(esc(text).replace(/\|\|(.+?)\|\|/g, '(spoiler)'))
    .replace(/```\w*\n?|`|\*\*|__|~~/g, '')
    .replace(/&#60;(a?):(\w+):(\d+)&#62;/g, (_, a, name, id) => `<img class="emoji" alt=":${name}:" src="https://cdn.discordapp.com/emojis/${id}.${a ? 'gif' : 'webp'}?size=32">`)
    .replace(/&#60;@(?:&#38;|!)?\d+&#62;/g, '@someone')
    .replace(/&#60;#\d+&#62;/g, '#channel')
    .replace(/&#60;t:(\d+)(?::\w)?&#62;/g, (_, t) => new Date(t * 1000).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' }));
}

function later(a, b) {
  try {
    return BigInt(a) > BigInt(b);
  } catch {
    return false;
  }
}

const plain = t => (t || '').replace(/ - /g, ', ');

const boxes = { sticker: [112, 112], round: [112, 112] };

function fit(m) {
  const [bw, bh] = boxes[m.mtype] || [240, 136];
  const w = +m.mw || bw;
  const h = +m.mh || bh;
  const k = Math.min(1, bw / w, bh / h);
  return [Math.max(24, Math.round(w * k)), Math.max(24, Math.round(h * k))];
}

let reader;
const lottie = () => reader ??= new Promise((done, fail) => {
  const s = document.createElement('script');
  s.src = 'lottie_light.min.js';
  s.onload = () => done(window.lottie);
  s.onerror = fail;
  document.head.append(s);
});

const shapesOnly = d => !d.fonts?.list?.length && !d.chars?.length && [d, ...(d.assets || [])].every(a => !a.p && (a.layers || []).every(l => l.ty !== 2 && l.ty !== 5));

function picture(m) {
  const [w, h] = fit(m);
  const path = m.media.split(/[?#]/)[0];
  const moving = /^(gif|sticker)$/.test(m.mtype) && /\.(mp4|webm)$/i.test(path);
  const media = m.mtype === 'sticker' && /\.json$/i.test(path) ? `<i class="anim" data-src="${esc(m.media)}" role="img" aria-label="${esc(m.alt)}"></i>`
    : moving ? `<video src="${esc(m.media)}" autoplay loop muted playsinline></video>`
    : `<img src="${esc(m.media)}" alt="${esc(m.alt)}">`;
  const play = m.mtype === 'video' || m.mtype === 'round' ? `<i class="play">${icon('play')}</i>` : '';
  return `<span class="pic ${esc(m.mtype)}" style="--w: ${w}; --h: ${h}">${media}${play}</span>`;
}

function age(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return 'now';
  if (m < 60) return `${m} min`;
  return m < 1440 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 1440)} d`;
}

function where(m) {
  if (!m.sub || m.sub === 'Direct message') return ['', ''];
  if (m.app === 'telegram' || m.dm) return [m.sub, ''];
  const [channel, ...server] = m.sub.split(' - ');
  return [channel, server.join(' - ')];
}

const words = m => ({ body: m.body || '', alt: m.alt || '', media: m.media || '', mtype: m.mtype || '', mw: m.mw || 0, mh: m.mh || 0, join: m.join || '' });
const lingers = 60 * 60000;

export function createNotes({ dock, settings, counted }) {
  const el = document.createElement('section');
  el.id = 'notes';
  el.className = 'empty';
  el.setAttribute('aria-label', 'Messages');
  el.innerHTML = `<div class="inner"><header><button class="bar" data-act="notes:toggle" aria-expanded="true"><h2>Messages</h2><em></em>${icon('chevron')}</button><button class="clear" data-act="notes:clear">Clear all</button></header><div class="fold"><div class="rows"></div></div></div>`;
  dock.append(el);
  const box = el.querySelector('.rows');
  const badge = el.querySelector('em');
  const chats = new Map();
  const dismissed = recall('dismissed', {});
  let seq = Date.now();
  let typing = null;
  let idle = 0;

  const live = (s = '') => [...box.querySelectorAll(`.note${s}:not(.out)`)];
  const byCall = (kind, id) => live('.' + kind).find(n => n.dataset.call === String(id));
  const byId = id => [...chats.values()].find(c => c.id === +id);
  const seen = c => (settings[c.app] === false ? [] : c.lines.filter(l => settings.bots || !l.bot));

  function fold(min) {
    el.classList.toggle('min', min);
    el.querySelector('.bar').setAttribute('aria-expanded', !min);
  }

  function save() {
    if (!main) return;
    remember('chats', { at: Date.now(), list: [...chats.values()].map(({ key, app, dm, name, place, lines, draft }) => ({ key, app, dm, name, place, lines, draft })) });
  }

  const anims = new Set();

  async function animate(a) {
    const [lib, data] = await Promise.all([lottie(), fetch(a.dataset.src).then(r => (r.ok ? r.json() : Promise.reject(new Error(r.status))))]);
    if (!a.isConnected || a.firstChild) return;
    if (!shapesOnly(data)) throw new Error('sticker uses images or text');
    anims.add(lib.loadAnimation({ container: a, renderer: 'svg', loop: true, autoplay: false, animationData: data }));
    sweep();
  }

  function sweep() {
    for (const a of anims) {
      const w = a.wrapper;
      if (!w.isConnected) {
        a.destroy();
        anims.delete(a);
      } else if (w.closest('p').nextElementSibling || !w.offsetParent || w.closest('.min, .away')) a.pause();
      else a.play();
    }
  }

  function edges() {
    box.classList.toggle('above', box.scrollTop > 3);
    box.classList.toggle('below', box.scrollTop + box.clientHeight < box.scrollHeight - 3);
  }

  function count() {
    const by = { discord: 0, telegram: 0, steam: 0 };
    for (const c of chats.values()) if (!c.el.hidden) by[c.app] += seen(c).length;
    for (const n of live('.missed')) by[n.dataset.app]++;
    const all = by.discord + by.telegram + by.steam;
    setText(badge, all ? String(all) : '');
    el.querySelector('.clear').hidden = live(':not([hidden])').filter(n => n.matches('.msg, .missed, .act')).length < 2;
    el.classList.toggle('empty', !live(':not([hidden])').length);
    counted(by, live('.call:not([hidden])').length);
    sweep();
    edges();
  }

  const moves = new WeakMap();

  function ease(n, change) {
    const fresh = !n.isConnected;
    const from = fresh ? 0 : n.offsetHeight;
    change();
    moves.get(n)?.cancel();
    const to = n.offsetHeight;
    if (from === to || still.matches || el.classList.contains('empty')) return;
    const start = fresh ? { height: 0, paddingTop: 0, paddingBottom: 0 } : { height: from + 'px' };
    moves.set(n, n.animate([start, { height: to + 'px' }], { duration: 300, easing: 'cubic-bezier(0.3, 0.7, 0.2, 1)' }));
  }

  function leave(n) {
    if (!n || n.classList.contains('out')) return;
    n.style.height = n.offsetHeight + 'px';
    moves.get(n)?.cancel();
    n.classList.add('out');
    n.offsetHeight;
    n.style.height = 0;
    setTimeout(() => {
      n.remove();
      edges();
    }, 320);
    count();
  }

  function drop(c) {
    if (chats.get(c.key) !== c) return;
    if (c.mode === 'typing' || c.mode === 'sending') {
      c.gone = true;
      return;
    }
    chats.delete(c.key);
    leave(c.el);
    save();
  }

  function dismiss(c) {
    const last = c.lines.at(-1)?.mid;
    if (last) {
      const was = dismissed[c.key];
      delete dismissed[c.key];
      dismissed[c.key] = was && later(was, last) ? was : last;
      const keys = Object.keys(dismissed);
      if (keys.length > 200) delete dismissed[keys[0]];
      remember('dismissed', dismissed);
    }
    if (typing === c) stop();
    c.mode = '';
    drop(c);
  }

  function portrait(n, letter, src) {
    const face = n.querySelector('.avatar');
    if (face.dataset.src === letter + src) return;
    face.dataset.src = letter + src;
    setText(face, letter);
    if (!src) return;
    const img = new Image();
    img.alt = '';
    img.onload = () => { if (face.dataset.src === letter + src) face.replaceChildren(img); };
    img.src = src;
  }

  const who = app => `<div class="who"><div class="avatar"></div><i class="app ${app}" title="${names[app]}">${logo(app)}</i></div>`;

  function card(c) {
    const n = document.createElement('article');
    n.className = 'note msg';
    n.dataset.act = `note:open:${c.id}`;
    n.innerHTML = `${who(c.app)}<div class="head"><b></b><span></span><time></time></div><div class="acts">${button(`note:reply:${c.id}`, 'reply', 'Reply', 'small')}${button(`note:read:${c.id}`, 'check', 'Mark as read', 'small')}${button(`note:x:${c.id}`, 'close', 'Dismiss', 'small')}</div>
      <div class="body"><button class="more" data-act="note:more:${c.id}" hidden></button><div class="lines"></div><button class="more" data-act="note:more:${c.id}" hidden></button></div>`;
    return n;
  }

  function fill(say, l, app, id) {
    const sig = JSON.stringify([l.body, l.media, l.join]);
    if (say.dataset.sig === sig) return;
    say.dataset.sig = sig;
    const text = l.body ? tidy(l.body, app) : '';
    const join = l.join ? `<button class="btn go join" data-act="note:join:${id}:${esc(l.mid)}">Join</button>` : '';
    const instead = (text || tidy(l.alt, app)) + join;
    say.innerHTML = l.media ? picture(l) + (text ? `<span class="cap">${text}</span>` : '') + join : instead;
    const pic = say.querySelector('.pic img, .pic video');
    if (pic) pic.onerror = () => { say.innerHTML = instead; };
    for (const e of say.querySelectorAll('.emoji')) e.onerror = () => e.replaceWith(e.alt);
    const anim = say.querySelector('.anim');
    if (anim) animate(anim).catch(() => { if (anim.isConnected) say.innerHTML = instead; });
  }

  function draw(c) {
    const lines = seen(c);
    c.el.hidden = !lines.length;
    if (!lines.length) return;
    const last = lines.at(-1);
    setText(c.el.querySelector('.head b'), c.name || last.from || 'Someone');
    setText(c.el.querySelector('.head span'), c.place);
    portrait(c.el, (last.from || '?')[0].toUpperCase(), last.face);

    const earlier = c.all ? 0 : Math.max(0, lines.length - brief);
    const list = c.el.querySelector('.lines');
    const have = new Map([...list.children].map(p => [p.dataset.mid, p]));
    lines.slice(earlier).forEach((l, i, shown) => {
      let p = have.get(l.mid);
      have.delete(l.mid);
      if (!p) {
        p = document.createElement('p');
        p.dataset.mid = l.mid;
        p.innerHTML = '<b></b><span></span>';
      }
      if (list.children[i] !== p) list.insertBefore(p, list.children[i] || null);
      setText(p.firstChild, c.name && shown[i - 1]?.from !== l.from ? l.from + ' ' : '');
      fill(p.lastChild, l, c.app, c.id);
    });
    for (const p of have.values()) p.remove();

    const [before, after] = c.el.querySelectorAll('.more');
    c.el.classList.toggle('all', !!c.all);
    before.hidden = !earlier;
    setText(before, `${earlier} earlier`);
    after.hidden = !c.all && (!!earlier || [...list.querySelectorAll('p, .cap')].every(p => p.scrollHeight - p.clientHeight < 4));
    setText(after, c.all ? 'Show less' : 'Show all');
  }

  function place(c) {
    const next = live('.msg').find(n => n !== c.el && byId(n.dataset.act.split(':')[2]).at <= c.at) ?? live('.act')[0] ?? null;
    if (!c.el.isConnected || c.el.nextElementSibling !== next) box.insertBefore(c.el, next);
  }

  function message(m) {
    const key = m.channel || '';
    if (m.mid && dismissed[key] && !later(m.mid, dismissed[key])) return;
    let c = chats.get(key);
    if (m.mid && c?.lines.some(l => l.mid === m.mid)) return;
    if (!c) {
      c = { key, id: ++seq, app: apps(m), dm: !!m.dm, lines: [], draft: '', mode: '' };
      c.el = card(c);
      chats.set(key, c);
    }
    [c.name, c.place] = where(m);
    c.gone = false;
    c.lines.push({ mid: m.mid || '', from: m.title || '', face: m.avatar || '', at: m.at || Date.now(), bot: !!m.bot, link: m.link || '', ...words(m) });
    c.lines.sort((a, b) => later(a.mid, b.mid) - later(b.mid, a.mid));
    c.lines = c.lines.slice(-kept);
    c.at = c.lines.at(-1).at;
    ease(c.el, () => {
      place(c);
      draw(c);
    });
    const same = [...chats.values()].filter(x => x.el.hidden === c.el.hidden);
    if (same.length > most) drop(same.reduce((a, b) => (a.at < b.at ? a : b)));
    if (box.scrollTop < 60) box.scrollTop = 0;
    save();
  }

  function edit(m) {
    const c = chats.get(m.channel);
    const l = c?.lines.find(x => x.mid === m.mid);
    if (!l || !m.body && !m.media) return;
    Object.assign(l, words(m));
    ease(c.el, () => draw(c));
    save();
  }

  function cut(c, keep) {
    if (chats.get(c.key) !== c) return;
    const left = c.lines.filter(keep);
    if (!left.length) return drop(c);
    c.lines = left;
    c.at = left.at(-1).at;
    ease(c.el, () => {
      place(c);
      draw(c);
    });
    stamp();
    count();
    save();
  }

  function remove(m) {
    if (!m.channel) {
      for (const c of [...chats.values()]) if (c.app === (m.app || 'discord')) cut(c, () => false);
      return;
    }
    const c = chats.get(m.channel);
    if (c) cut(c, l => l.mid !== m.mid);
  }

  function clear(m) {
    const c = chats.get(m.channel);
    if (!c || !/^\d+$/.test(m.mid)) return;
    const read = c.lines.filter(l => !later(l.mid, m.mid));
    if (!read.length) return;
    setTimeout(() => cut(c, l => !read.includes(l)), Math.max(0, 10000 - (Date.now() - read.at(-1).at)));
  }

  function unread(m) {
    const keep = new Set(m.ids || []);
    for (const c of [...chats.values()]) if (c.dm && c.app === (m.app || 'discord') && !keep.has(c.key)) drop(c);
  }

  function voice(m) {
    let n = live('.voice')[0];
    const fresh = !n;
    if (fresh) {
      n = document.createElement('div');
      n.className = 'note voice';
      n.dataset.act = 'note:open:voice';
      n.innerHTML = `<div class="what"><b></b><span></span></div><div class="tools">${button('voice:mute', 'mic', 'Mute')}${button('voice:deafen', 'headphones', 'Deafen')}${button('voice:leave', 'leave', 'Leave call', 'end')}</div><div class="faces"></div>`;
    }
    n.dataset.link = m.link || '';
    setText(n.querySelector('b'), m.title || 'Voice');
    setText(n.querySelector('span'), plain(m.sub));
    const toggles = [['voice:mute', m.mm, 'micOff', 'mic', 'Unmute', 'Mute'], ['voice:deafen', m.md, 'deafened', 'headphones', 'Undeafen', 'Deafen']];
    for (const [act, off, a, b, undo, go] of toggles) {
      const t = n.querySelector(`[data-act="${act}"]`);
      const state = off ? a : b;
      if (t.dataset.state !== state) {
        t.dataset.state = state;
        t.innerHTML = icon(state);
        t.title = off ? undo : go;
        t.setAttribute('aria-label', t.title);
        t.classList.toggle('off', !!off);
      }
    }
    const users = m.users || [];
    const shown = users.length > faces ? users.slice(0, faces - 1) : users;
    const row = n.querySelector('.faces');
    while (row.children.length > shown.length) row.lastChild.remove();
    shown.forEach((u, i) => {
      let f = row.children[i];
      if (!f || f.className === 'over') {
        f?.remove();
        f = document.createElement('div');
        f.className = 'face';
        f.innerHTML = `<img alt=""><i class="muted">${icon('micOff')}</i><i class="deaf">${icon('deafened')}</i><i class="share">${icon('screen')}</i>`;
        row.append(f);
      }
      const img = f.firstElementChild;
      if (u.a && img.getAttribute('src') !== u.a) img.src = u.a;
      img.alt = f.title = u.n || '';
      f.classList.toggle('talking', !!u.s);
      f.classList.toggle('m', !!u.m && !u.d);
      f.classList.toggle('d', !!u.d);
      f.classList.toggle('v', !!u.v);
    });
    const extra = users.length - shown.length + (m.more || 0);
    if (extra > 0) row.insertAdjacentHTML('beforeend', `<div class="over" title="${extra} more">+${extra}</div>`);
    if (fresh) ease(n, () => box.prepend(n));
  }

  function call(m, kind) {
    if (kind === 'call' && byCall('call', m.id)) return;
    if (kind === 'missed') leave(byCall('missed', m.id));
    const n = document.createElement('article');
    const id = ++seq;
    n.className = `note ${kind}`;
    n.dataset.act = `note:open:${id}`;
    n.dataset.at = m.at || Date.now();
    n.dataset.app = apps(m);
    n.dataset.call = m.id;
    n.dataset.link = m.link || '';
    const choices = kind === 'call' ? [['answer', 'Answer', 'go'], ['decline', 'Decline', 'stop']] : [['callback', 'Call back', 'go'], ['message', 'Message', '']];
    n.innerHTML = `${who(n.dataset.app)}<div class="head"><b></b><time></time></div>${kind === 'missed' ? `<div class="acts">${button(`note:x:${id}`, 'close', 'Dismiss', 'small')}</div>` : ''}
      <div class="body"><span class="state"></span><div class="choices">${choices.map(([how, label, look]) => `<button class="btn ${look}" data-act="call:${how}:${esc(m.id)}">${label}</button>`).join('')}</div></div>`;
    portrait(n, (m.title || '?')[0].toUpperCase(), m.avatar || '');
    setText(n.querySelector('b'), m.title || '');
    setText(n.querySelector('.state'), plain(m.sub));
    n.hidden = settings[n.dataset.app] === false;
    const after = kind === 'call' ? ':not(.voice)' : ':not(.voice):not(.call)';
    ease(n, () => box.insertBefore(n, box.querySelector('.note' + after)));
    if (n.hidden) return;
    fold(false);
    if (kind === 'call') box.scrollTop = 0;
  }

  function activity(m) {
    leave(byCall('act', m.id));
    if (settings.steamActivity === false) return;
    const n = document.createElement('article');
    const id = ++seq;
    n.className = 'note act';
    n.dataset.act = `note:open:${id}`;
    n.dataset.at = m.at || Date.now();
    n.dataset.app = apps(m);
    n.dataset.call = m.id;
    n.dataset.link = m.link || '';
    n.dataset.state = m.state || '';
    n.innerHTML = `${who(n.dataset.app)}<div class="head"><b></b><time></time></div><div class="acts">${button(`note:x:${id}`, 'close', 'Dismiss', 'small')}</div><div class="body"><span class="state"></span></div>`;
    portrait(n, (m.title || '?')[0].toUpperCase(), m.avatar || '');
    setText(n.querySelector('b'), m.title || 'Steam friend');
    setText(n.querySelector('.state'), m.sub || '');
    n.hidden = settings[n.dataset.app] === false;
    ease(n, () => box.insertBefore(n, live('.act').find(a => a !== n) ?? null));
    const old = live('.act');
    if (old.length > 4) leave(old.at(-1));
  }

  function stamp() {
    for (const c of chats.values()) setText(c.el.querySelector('time'), age(Date.now() - c.at));
    for (const n of live('.missed, .act')) setText(n.querySelector('time'), age(Date.now() - n.dataset.at));
    for (const n of live('.act')) if (Date.now() - n.dataset.at > lingers) leave(n);
  }

  function field(c) {
    ease(c.el, () => answerBox(c));
    edges();
  }

  function answerBox(c) {
    let f = c.el.querySelector('.reply');
    const on = c.mode || c.draft;
    if (!on) return f?.remove();
    if (!f) {
      f = document.createElement('div');
      f.className = 'reply';
      f.dataset.act = `note:reply:${c.id}`;
      f.innerHTML = `<p><span></span><i class="caret"></i></p>${button(`note:send:${c.id}`, 'send', 'Send', 'small')}<small></small>`;
      c.el.append(f);
    }
    const to = seen(c).at(-1)?.from || c.name;
    f.dataset.mode = c.mode;
    f.classList.toggle('blank', !c.draft);
    setText(f.querySelector('span'), c.draft || `Reply to ${to}`);
    const note = { typing: 'Enter sends it, Esc closes', sending: 'Sending', sent: 'Sent', failed: `${names[c.app]} didn’t send it. Press the arrow to try again.` }[c.mode] || 'Not sent yet';
    setText(f.querySelector('small'), note);
    f.querySelector('p').scrollTop = 1e6;
  }

  function listen(on) {
    clearTimeout(idle);
    if (on) idle = setTimeout(stop, 60000);
  }

  function reply(c) {
    if (c.mode === 'sending' || c.mode === 'sent' || typing === c) return;
    if (typing) stop();
    typing = c;
    c.mode = 'typing';
    field(c);
    post({ t: 'search', v: true });
    listen(true);
    c.el.scrollIntoView({ block: 'nearest' });
  }

  function stop() {
    const c = typing;
    if (!c) return;
    typing = null;
    listen(false);
    if (c.mode === 'typing') c.mode = '';
    post({ t: 'search', v: false });
    field(c);
    save();
    if (c.gone && !c.draft) drop(c);
  }

  function send(c) {
    const text = c.draft.trim();
    if (!text || c.mode === 'sending') return;
    c.mode = 'sending';
    if (typing === c) stop();
    c.wait = setTimeout(() => answer({ id: c.key, kind: 'failed' }), 15000);
    post({ t: 'chat', v: 'reply', channel: c.key, mid: (seen(c).at(-1) || c.lines.at(-1)).mid, text });
    field(c);
  }

  function answer(m) {
    const c = chats.get(m.id);
    if (c?.mode !== 'sending' && !(c?.mode === 'failed' && m.kind === 'sent')) return;
    clearTimeout(c.wait);
    c.mode = m.kind;
    field(c);
    if (m.kind !== 'sent') return;
    const read = [...c.lines];
    setTimeout(() => {
      c.mode = c.draft = '';
      field(c);
      cut(c, l => !read.includes(l));
    }, 2500);
  }

  function key(k) {
    const c = typing;
    if (!c) return;
    if (k === 'Escape') return stop();
    if (k === 'Enter') return send(c);
    if (k === 'Backspace') c.draft = [...c.draft].slice(0, -1).join('');
    else if (k.length === 1 && c.draft.length < room) c.draft += k;
    field(c);
    listen(true);
  }

  function paste(t) {
    if (!typing) return;
    typing.draft = (typing.draft + String(t).replace(/\s*\n\s*/g, ' ')).slice(0, room);
    field(typing);
    listen(true);
  }

  const kinds = { clear, edit, activity, drop: remove, unread, voice, sent: answer, failed: answer, voiceend: () => leave(live('.voice')[0]), callend: m => leave(byCall('call', m.id)), call: m => call(m, 'call'), missed: m => call(m, 'missed') };

  function show(m) {
    (kinds[m.kind] || message)(m);
    stamp();
    count();
  }

  function open(link, c) {
    post({ t: 'chat', v: 'open', channel: c?.key || '', mid: c?.lines.at(-1).mid || '', text: link || '' });
  }

  function onNote(how, id) {
    if (how === 'join') {
      const [cid, ...rest] = id.split(':');
      const mid = rest.join(':');
      const c = byId(cid);
      const l = c?.lines.find(x => x.mid === mid);
      if (!l?.join) return;
      post({ t: 'steam', v: 'join', id: c.key.slice(3), text: l.join });
      post({ t: 'chat', v: 'read', channel: c.key, mid: c.lines.at(-1).mid, text: '' });
      return dismiss(c);
    }
    const c = byId(id);
    if (!c) {
      const n = box.querySelector(`[data-act="note:open:${id}"]`);
      if (how === 'open') open(n?.dataset.link);
      if (id !== 'voice') leave(n);
      return;
    }
    if (how === 'reply') return reply(c);
    if (how === 'send') return send(c);
    if (how === 'more') {
      c.all = !c.all;
      ease(c.el, () => draw(c));
      return count();
    }
    if (how === 'open') open(c.lines.at(-1).link, c);
    if (how === 'read') post({ t: 'chat', v: 'read', channel: c.key, mid: c.lines.at(-1).mid, text: '' });
    dismiss(c);
  }

  function run(act) {
    const [what, how, ...rest] = act.split(':');
    const id = rest.join(':');
    if (what === 'voice') post({ t: 'callact', v: how, id: 'voice' });
    else if (act === 'notes:toggle') {
      fold(!el.classList.contains('min'));
      localStorage.setItem('notesMin', el.classList.contains('min') ? '1' : '0');
      sweep();
    } else if (act === 'notes:clear') {
      for (const c of [...chats.values()]) if (!c.el.hidden) dismiss(c);
      for (const n of live('.missed, .act')) leave(n);
    } else if (what === 'note') onNote(how, id);
    else if (what === 'call') {
      const n = byCall(how === 'callback' || how === 'message' ? 'missed' : 'call', id);
      if (how === 'message') open(n?.dataset.link);
      else post({ t: 'callact', v: how, id });
      leave(n);
    }
  }

  function refresh() {
    for (const c of chats.values()) draw(c);
    for (const n of live('.call, .note.missed')) n.hidden = settings[n.dataset.app] === false;
    for (const n of live('.act')) if (settings.steamActivity === false) leave(n); else n.hidden = settings[n.dataset.app] === false;
    count();
  }

  localStorage.removeItem('notes');
  const last = main && recall('chats', null);
  if (last && Date.now() - last.at < 60 * 60000) {
    for (const saved of last.list) {
      const c = { ...saved, id: ++seq, mode: '', at: saved.lines.at(-1).at };
      c.el = card(c);
      chats.set(c.key, c);
      place(c);
      draw(c);
      field(c);
    }
  }
  fold(localStorage.getItem('notesMin') === '1');
  box.addEventListener('scroll', edges, { passive: true });
  new ResizeObserver(edges).observe(box);
  stamp();
  count();
  setInterval(sweep, 1500);
  setInterval(() => {
    stamp();
    if (chats.size) save();
  }, 20000);

  return { show, run, refresh, key, paste, stop, typing: () => !!typing, holds: el => !!typing && typing.el.contains(el) };
}
