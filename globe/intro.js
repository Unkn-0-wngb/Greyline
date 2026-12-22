export function createIntro({ ui, changed, arrange }) {
  const el = ui.querySelector('#intro');
  const stages = [...el.querySelectorAll('.stage')];
  const marks = [...el.querySelectorAll('.path li')];
  const back = el.querySelector('[data-act="intro:back"]');
  const next = el.querySelector('[data-act="intro:next"]');
  const pages = el.querySelector('.pages');
  const last = stages.length - 1;
  let at = 0;
  let hiding = 0;

  function show(n) {
    at = Math.max(0, Math.min(last, n));
    stages.forEach((s, i) => {
      s.classList.toggle('on', i === at);
      s.classList.toggle('gone', i < at);
    });
    marks.forEach((m, i) => {
      m.classList.toggle('done', i < at);
      m.classList.toggle('on', i === at);
      if (i === at) m.setAttribute('aria-current', 'step');
      else m.removeAttribute('aria-current');
    });
    el.style.setProperty('--at', at / last);
    back.hidden = at === 0;
    next.textContent = at === last ? 'Finish' : 'Next';
    pages.scrollTop = 0;
  }

  function open() {
    clearTimeout(hiding);
    el.hidden = false;
    ui.classList.add('intro');
    show(0);
    changed();
    void el.offsetWidth;
    el.classList.add('in');
  }

  function close() {
    localStorage.setItem('welcomed', '1');
    el.classList.remove('in');
    ui.classList.remove('intro');
    hiding = setTimeout(() => { el.hidden = true; }, 320);
  }

  function run(how, n) {
    if (how === 'open') open();
    else if (how === 'skip' || how === 'next' && at === last) close();
    else if (how === 'next') show(at + 1);
    else if (how === 'back') show(at - 1);
    else if (how === 'go') show(n);
    else if (how === 'arrange') {
      close();
      arrange();
    }
  }

  return { open, close, run, isOpen: () => ui.classList.contains('intro') };
}
