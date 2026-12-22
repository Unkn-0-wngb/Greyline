import { post, setText } from './util.js';

const short = n => (n > 99 ? '99+' : n ? String(n) : '');

export function createQuick({ side }) {
  const timers = {};
  const find = name => side.querySelector(`[data-act="quick:${name}"]`);
  let tucked = localStorage.getItem('dockTucked') === '1';
  let ringing = 0;
  let peek = false;

  const settle = () => side.classList.toggle('away', tucked && !peek);

  function tuck(on) {
    tucked = on;
    peek = false;
    localStorage.setItem('dockTucked', on ? '1' : '0');
    settle();
  }

  function launch(name) {
    const key = find(name);
    const label = key.querySelector('span');
    label.dataset.name ??= label.textContent;
    setText(label, 'Opening');
    key.classList.add('busy');
    clearTimeout(timers[name]);
    timers[name] = setTimeout(() => {
      setText(label, label.dataset.name);
      key.classList.remove('busy');
    }, 2500);
    post({ t: 'launch', v: name });
  }

  function count(by, calls) {
    for (const app in by) setText(find(app).querySelector('em'), short(by[app]));
    setText(side.querySelector('#pull em'), short(by.discord + by.telegram + by.steam));
    if (calls !== ringing) peek = calls > 0;
    ringing = calls;
    settle();
  }

  settle();

  return { launch, tuck, count };
}
