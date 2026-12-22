import { clamp, recall, remember } from './util.js';

const tokens = ['--panel', '--line', '--lift', '--lift2', '--text', '--soft', '--lamp', '--good', '--bad', '--head', '--body'];
const colour = /^(#[0-9a-f]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\))$/i;

export function createPlugins({ ui, layout, settings }) {
  const frames = new Map();
  let painted = [];
  let pressed = null;
  let over = null;

  const theme = () => {
    const css = getComputedStyle(document.documentElement);
    return Object.fromEntries(tokens.map(t => [t, css.getPropertyValue(t).trim()]));
  };

  function paint(list) {
    for (const t of painted) document.documentElement.style.removeProperty(t);
    painted = [];
    for (const p of list) {
      for (const [t, v] of Object.entries(p.theme || {})) {
        if (!tokens.includes(t) || !colour.test(v)) continue;
        document.documentElement.style.setProperty(t, v);
        painted.push(t);
      }
    }
    for (const w of frames.values()) w.frame.contentWindow?.postMessage({ type: 'theme', theme: theme() }, '*');
  }

  function sync(list, safe) {
    const on = safe ? [] : list.filter(p => p.on && !p.problem);
    for (const [id, w] of frames) {
      if (on.some(p => p.id === id && p.hash === w.p.hash && p.entry)) continue;
      w.el.remove();
      frames.delete(id);
      layout.forget('plug-' + id);
    }
    on.filter(p => p.entry).forEach((p, i) => {
      if (frames.has(p.id)) return;
      const el = document.createElement('section');
      el.id = 'plug-' + p.id;
      el.className = 'panel plugin';
      el.style.width = p.w + 'px';
      el.style.height = p.h + 'px';
      el.setAttribute('aria-label', p.name);
      const frame = document.createElement('iframe');
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.setAttribute('referrerpolicy', 'no-referrer');
      frame.title = p.name;
      frame.src = `https://plugins.local/${p.id}/${p.entry}`;
      el.append(frame);
      ui.append(el);
      frames.set(p.id, { el, frame, p });
      layout.add('plug-' + p.id, p.name, { ax: 'r', ay: 'm', x: 18, y: i * (p.h + 14) });
    });
    paint(on);
  }

  const owner = source => [...frames.values()].find(w => w.frame.contentWindow === source);

  addEventListener('message', e => {
    const w = owner(e.source);
    const m = e.data;
    if (!w || !m || typeof m !== 'object') return;
    if (m.type === 'ready') {
      w.frame.contentWindow.postMessage({ type: 'hello', theme: theme(), data: recall('plugin:' + w.p.id, null) }, '*');
    } else if (m.type === 'size' && Number.isFinite(m.height)) {
      w.el.style.height = clamp(Math.round(m.height), 40, 640) + 'px';
    } else if (m.type === 'save') {
      const text = JSON.stringify(m.data ?? null);
      if (text.length <= 65536) remember('plugin:' + w.p.id, m.data ?? null);
    }
  });

  const at = (x, y) => {
    const el = document.elementFromPoint(x, y)?.closest('.plugin');
    return el ? [...frames.values()].find(w => w.el === el) : null;
  };

  function tell(w, kind, x, y, extra) {
    const r = w.frame.getBoundingClientRect();
    w.frame.contentWindow?.postMessage({ type: 'pointer', kind, x: x - r.left, y: y - r.top, ...extra }, '*');
  }

  function hover(x, y) {
    const w = x == null ? null : at(x, y);
    if (over && over !== w) tell(over, 'leave', 0, 0);
    over = w;
    if (w) tell(w, 'move', x, y);
    return !!w;
  }

  function down(x, y) {
    pressed = at(x, y);
    if (pressed) tell(pressed, 'down', x, y);
    return !!pressed;
  }

  function move(x, y) {
    if (!pressed) return false;
    tell(pressed, 'move', x, y);
    return true;
  }

  function up(x, y) {
    if (!pressed) return false;
    tell(pressed, 'up', x, y);
    pressed = null;
    return true;
  }

  function wheel(x, y, d) {
    const w = at(x, y);
    if (w) tell(w, 'wheel', x, y, { d });
    return !!w;
  }

  function note(m) {
    if (m.kind || !m.app) return;
    if (settings[m.app] === false || m.bot && !settings.bots) return;
    const said = { type: 'message', app: m.app, from: m.title || '', where: m.sub === 'Direct message' ? '' : m.sub || '', text: settings.msgText === false ? '' : m.body || '', at: m.at || Date.now() };
    for (const w of frames.values()) if (w.p.messages) w.frame.contentWindow?.postMessage(said, '*');
  }

  return { sync, hover, down, move, up, wheel, note, busy: () => !!pressed };
}
