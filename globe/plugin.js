(() => {
  const host = window.parent;
  const heard = {};
  let pressed = null;
  let hot = null;

  const send = (type, more) => host.postMessage({ type, ...more }, '*');
  document.documentElement.style.colorScheme = 'normal';

  function fire(el, Kind, type, m, extra) {
    return el.dispatchEvent(new Kind(type, {
      bubbles: true, cancelable: true, composed: true, view: window,
      clientX: m.x, clientY: m.y, button: 0, buttons: type.endsWith('down') ? 1 : 0,
      pointerId: 1, pointerType: 'mouse', isPrimary: true, ...extra,
    }));
  }

  function scroller(el) {
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const s = getComputedStyle(e).overflowY;
      if ((s === 'auto' || s === 'scroll') && e.scrollHeight > e.clientHeight) return e;
    }
    return document.scrollingElement;
  }

  function point(m) {
    if (m.kind === 'leave') {
      hot?.classList.remove('hot');
      hot = null;
      return;
    }
    const el = document.elementFromPoint(m.x, m.y) || document.documentElement;
    const target = el.closest('a, button, input, select, textarea, label, [data-hot]');
    if (target !== hot) {
      hot?.classList.remove('hot');
      hot = target;
      hot?.classList.add('hot');
    }
    if (m.kind === 'move') {
      fire(el, PointerEvent, 'pointermove', m);
      fire(el, MouseEvent, 'mousemove', m);
    } else if (m.kind === 'down') {
      pressed = el;
      fire(el, PointerEvent, 'pointerdown', m);
      fire(el, MouseEvent, 'mousedown', m);
    } else if (m.kind === 'up') {
      fire(el, PointerEvent, 'pointerup', m);
      fire(el, MouseEvent, 'mouseup', m);
      if (pressed && (pressed === el || pressed.contains(el) || el.contains(pressed))) {
        fire(el, MouseEvent, 'click', m, { detail: 1 });
        if (target?.matches('input, select, textarea')) target.focus();
      }
      pressed = null;
    } else if (m.kind === 'wheel' && fire(el, WheelEvent, 'wheel', m, { deltaY: -m.d, deltaMode: 0 })) {
      scroller(el).scrollTop -= m.d;
    }
  }

  function theme(t) {
    for (const [name, value] of Object.entries(t || {})) if (value) document.documentElement.style.setProperty(name, value);
  }

  addEventListener('message', e => {
    const m = e.data;
    if (e.source !== host || !m || typeof m !== 'object') return;
    if (m.type === 'pointer') return point(m);
    if (m.type === 'hello' || m.type === 'theme') theme(m.theme);
    for (const f of heard[m.type] || []) f(m.type === 'hello' ? m.data : m);
  });

  window.plugin = {
    on(type, f) {
      (heard[type] ??= []).push(f);
    },
    save(data) {
      send('save', { data });
    },
    size(height) {
      send('size', { height });
    },
  };

  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', () => send('ready'));
  else queueMicrotask(() => send('ready'));
})();
