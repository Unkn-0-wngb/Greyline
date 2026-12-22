import { esc } from './util.js';

const host = window.chrome?.webview;
const view = document.getElementById('view');
let step = '';

const pages = {
  api: () => `
    <h1>Connect Telegram</h1>
    <p class="lead">New messages from people will show on your wallpaper, next to Discord. Bots stay hidden unless you switch them on in Messages settings.</p>
    <label>API ID<input name="id" inputmode="numeric" spellcheck="false"></label>
    <label>API hash<input name="hash" spellcheck="false"></label>
    <p class="help">Get these at <button type="button" class="link" data-do="site">my.telegram.org</button>: sign in, open API development tools and create an app with any name.</p>
    <p class="error" role="alert"></p>
    <div class="actions"><button class="btn main">Continue</button></div>
    <p class="footnote">Your API details and login stay on this PC, encrypted to your Windows account.</p>`,
  phone: () => `
    <h1>Your phone number</h1>
    <p class="lead">Telegram will send a login code to the Telegram app on your phone.</p>
    <label>Phone number<input name="value" type="tel" placeholder="+44 7700 900123" spellcheck="false"></label>
    <p class="error" role="alert"></p>
    <div class="actions"><button class="btn main">Send code</button></div>`,
  code: () => `
    <h1>Enter the code</h1>
    <p class="lead">Telegram sent it to your Telegram app. If it doesn't show up there, it may come by text message instead.</p>
    <label>Code<input name="value" class="code" inputmode="numeric" maxlength="6" spellcheck="false"></label>
    <p class="error" role="alert"></p>
    <div class="actions"><button class="btn main">Sign in</button><button type="button" class="btn quiet" data-do="back">Use a different number</button></div>`,
  password: () => `
    <h1>Your password</h1>
    <p class="lead">Your account has two-step verification turned on. Enter its password to finish signing in.</p>
    <label>Password<input name="value" type="password"></label>
    <p class="error" role="alert"></p>
    <div class="actions"><button class="btn main">Sign in</button></div>`,
  wait: () => `
    <h1>Connecting to Telegram</h1>
    <p class="lead">You're signed in, but Telegram can't be reached right now. The wallpaper keeps trying in the background.</p>
    <p class="help">If you've ended this session from another device, disconnect and connect again.</p>
    <div class="actions"><button type="button" class="btn main" data-do="close">Done</button><button type="button" class="btn leave" data-do="signout">Disconnect</button></div>`,
  done: name => `
    <h1>Telegram is connected</h1>
    <p class="lead">Signed in as <b>${esc(name)}</b>. New messages from people and groups you haven't muted will show on your wallpaper. Bots stay hidden unless you switch them on in Messages settings.</p>
    <p class="help">To stop, disconnect here. You can also end the Greyline session in Telegram, under Settings, then Devices.</p>
    <div class="actions"><button type="button" class="btn main" data-do="close">Done</button><button type="button" class="btn leave" data-do="signout">Disconnect</button></div>`,
};

const checks = {
  api: f => /^\d{3,10}$/.test(f.id) && /^[0-9a-f]{32}$/i.test(f.hash) ? '' : 'The API ID is a number and the API hash is 32 letters and numbers. Copy them again from my.telegram.org.',
  phone: f => /^\+\d{7,15}$/.test(f.value) ? '' : 'Include the country code, like +44 7700 900123.',
  code: f => /^\d{5,6}$/.test(f.value) ? '' : 'The code is 5 or 6 digits.',
  password: f => f.value ? '' : 'Enter your password.',
};

function say(text) {
  const line = view.querySelector('.error');
  if (!line) return;
  line.textContent = text;
  if (text) view.querySelector('input')?.select();
}

function busy(on, button = view.querySelector('.btn.main')) {
  for (const b of view.querySelectorAll('button')) b.disabled = on;
  if (on && button) {
    button.dataset.text = button.textContent;
    button.textContent = 'Working...';
  }
  if (!on) for (const b of view.querySelectorAll('[data-text]')) b.textContent = b.dataset.text;
}

function show(m) {
  if (m.step !== step) {
    step = m.step;
    view.innerHTML = pages[step](m.name);
    view.querySelector('input')?.focus();
  }
  busy(false);
  say(m.error || '');
}

view.addEventListener('submit', e => {
  e.preventDefault();
  if (!checks[step] || view.querySelector('button:disabled')) return;
  const fields = Object.fromEntries([...view.querySelectorAll('input')].map(i => [i.name, i.value.trim()]));
  if (step === 'phone') fields.value = fields.value.replace(/[\s().-]/g, '');
  const problem = checks[step](fields);
  if (problem) return say(problem);
  busy(true);
  host?.postMessage({ do: 'submit', ...fields });
});

view.addEventListener('click', e => {
  const button = e.target.closest('[data-do]');
  if (!button) return;
  if (button.dataset.do !== 'site') busy(true, button);
  host?.postMessage({ do: button.dataset.do });
});

host?.addEventListener('message', e => show(e.data));
if (!host) show({ step: 'api' });
