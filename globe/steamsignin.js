import { qrSvg } from './qr.js';
import { esc } from './util.js';

const host = window.chrome?.webview;
const view = document.getElementById('view');
let step = '';

const codeField = '<label>Code<input name="value" class="code" maxlength="5" spellcheck="false" autocapitalize="characters"></label>';

const pages = {
  qr: () => `
    <h1>Connect Steam</h1>
    <p class="lead">Messages from your Steam friends will show on your wallpaper next to Discord and Telegram, and the friends you pick on the Steam panel will show what they're playing.</p>
    <div class="scan"><div class="tile"></div><p>Open the Steam app on your phone, go to <b>Steam Guard</b> and scan this code.<span>Approve the sign-in there and this page moves on by itself.</span></p></div>
    <p class="error" role="alert"></p>
    <div class="actions"><button type="button" class="btn main" data-do="qr" hidden>Try again</button><button type="button" class="btn quiet" data-do="password">Use password instead</button></div>
    <p class="footnote">The wallpaper stays invisible on Steam, so it never changes your status. Its login stays on this PC, encrypted to your Windows account.</p>`,
  account: () => `
    <h1>Sign in with your password</h1>
    <p class="lead">Use the name you sign in to Steam with, not your profile name or email.</p>
    <label>Account name<input name="name" spellcheck="false" autocomplete="off"></label>
    <label>Password<input name="password" type="password" autocomplete="off"></label>
    <p class="error" role="alert"></p>
    <div class="actions"><button class="btn main">Sign in</button><button type="button" class="btn quiet" data-do="qr">Use a QR code instead</button></div>
    <p class="footnote">Your password goes straight to Steam and isn't kept. The wallpaper stays invisible on Steam, so it never changes your status. Its login stays on this PC, encrypted to your Windows account.</p>`,
  phone: () => `
    <h1>Approve it on your phone</h1>
    <p class="lead">Open the Steam app on your phone and approve the sign-in. This page moves on by itself.</p>
    <p class="help gap">Or type the Steam Guard code from the app instead.</p>
    ${codeField}
    <p class="error" role="alert"></p>
    <div class="actions"><button class="btn main">Use code</button><button type="button" class="btn quiet" data-do="back">Start again</button></div>`,
  code: () => `
    <h1>Enter your Steam Guard code</h1>
    <p class="lead">It's in the Steam app on your phone, under Steam Guard.</p>
    ${codeField}
    <p class="error" role="alert"></p>
    <div class="actions"><button class="btn main">Sign in</button><button type="button" class="btn quiet" data-do="back">Start again</button></div>`,
  email: (name, mail) => `
    <h1>Check your email</h1>
    <p class="lead">Steam sent a code to <b>${esc(mail || 'your email')}</b>.</p>
    ${codeField}
    <p class="error" role="alert"></p>
    <div class="actions"><button class="btn main">Sign in</button><button type="button" class="btn quiet" data-do="back">Start again</button></div>`,
  wait: () => `
    <h1>Connecting to Steam</h1>
    <p class="lead">Your login is saved and the wallpaper is connecting. This page updates by itself.</p>
    <p class="help">If it stays like this, Steam may be down, or the Greyline device was removed from your account. Disconnect and sign in again to fix that.</p>
    <div class="actions"><button type="button" class="btn main" data-do="close">Done</button><button type="button" class="btn leave" data-do="signout">Disconnect</button></div>`,
  done: name => `
    <h1>Steam is connected</h1>
    <p class="lead">Signed in as <b>${esc(name)}</b>. Messages from your friends will show on your wallpaper, and you can reply from there.</p>
    <p class="help">To stop, disconnect here. You can also remove the Greyline device in Steam, under Settings, then Security.</p>
    <div class="actions"><button type="button" class="btn main" data-do="close">Done</button><button type="button" class="btn leave" data-do="signout">Disconnect</button></div>`,
};

const guard = f => /^[A-Za-z0-9]{5}$/.test(f.value) ? '' : 'The code is 5 letters and numbers.';

const checks = {
  account: f => !f.name ? 'Enter your account name.' : !f.password ? 'Enter your password.' : '',
  phone: guard,
  code: guard,
  email: guard,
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

function drawCode(url = '', error = '') {
  const tile = view.querySelector('.tile');
  if (url && tile.dataset.url === url) return;
  tile.dataset.url = url;
  tile.classList.toggle('ready', !!url);
  if (url) tile.innerHTML = qrSvg(url, 'QR code for signing in with the Steam app');
  else tile.textContent = error ? '' : 'Getting a code';
  view.querySelector('[data-do="qr"]').hidden = !error;
}

function show(m) {
  if (m.step !== step) {
    step = m.step;
    view.innerHTML = pages[step](m.name, m.mail);
    view.querySelector('input')?.focus();
  }
  busy(false);
  if (step === 'qr') drawCode(m.url, m.error);
  say(m.error || '');
}

view.addEventListener('submit', e => {
  e.preventDefault();
  if (!checks[step] || view.querySelector('button:disabled')) return;
  const fields = Object.fromEntries([...view.querySelectorAll('input')].map(i => [i.name, i.name === 'password' ? i.value : i.value.trim()]));
  const problem = checks[step](fields);
  if (problem) return say(problem);
  say('');
  busy(true);
  host?.postMessage({ do: 'submit', ...fields });
  const pass = view.querySelector('input[name="password"]');
  if (pass) pass.value = '';
});

view.addEventListener('click', e => {
  const button = e.target.closest('[data-do]');
  if (!button) return;
  busy(true, button);
  host?.postMessage({ do: button.dataset.do });
});

host?.addEventListener('message', e => show(e.data));
if (!host) show({ step: 'qr' });
