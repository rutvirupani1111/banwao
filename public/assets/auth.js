// Sign up, sign in and password reset. After sign-up or reset the recovery code is shown once.
import { startPage, langPicker, h, mount, icon, t, api, errorText, busy, setFieldError, clearErrors, copyText, getLang, $ } from './core.js?v=1';

await startPage();
$('#lang-slot').append(langPicker(() => render()));
const main = $('#main');
const mode = location.pathname.replace(/\/$/, '').split('/').pop(); // signup | login | reset
const HOST = location.host;

function field(id, label, input, hint) {
  return h('div', { class: 'field' }, h('label', { for: id }, label), input, hint ? h('p', { class: 'hint', id: `${id}-hint` }, hint) : null);
}
function pwInput(id, auto) {
  const input = h('input', { class: 'input', id, name: id, type: 'password', autocomplete: auto, required: true, minlength: 8, 'aria-describedby': `${id}-hint` });
  const toggle = h('button', { class: 'btn btn-ghost', type: 'button', 'aria-pressed': 'false' }, t('Show'));
  toggle.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    toggle.textContent = show ? t('Hide') : t('Show');
    toggle.setAttribute('aria-pressed', String(show));
  });
  return h('div', { class: 'pw-wrap' }, input, toggle);
}

function showError(form, err) {
  const msg = errorText(err);
  if (err.code === 'invalid' && err.field) {
    const map = { shopName: 'shop', slug: 'slug', email: 'email', password: 'password', code: 'code' };
    const input = form.querySelector(`#${map[err.field] || err.field}`);
    if (input) { setFieldError(input, msg); input.focus(); return; }
  }
  if (err.code === 'slug_taken') { const i = form.querySelector('#slug'); setFieldError(i, msg); i.focus(); return; }
  if (err.code === 'email_taken') { const i = form.querySelector('#email'); setFieldError(i, msg); i.focus(); return; }
  const box = form.querySelector('.form-error');
  mount(box, h('p', { class: 'note note-bad', role: 'alert' }, icon('alert'), h('span', null, msg)));
}

function slugify(s) {
  return s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/-{2,}/g, '-').slice(0, 40).replace(/-+$/, '');
}

function signupView() {
  const shop = h('input', { class: 'input', id: 'shop', autocomplete: 'organization', required: true, maxlength: 60 });
  const slug = h('input', { class: 'input', id: 'slug', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', required: true, maxlength: 40, inputmode: 'url', 'aria-describedby': 'slug-hint' });
  const slugState = h('p', { class: 'hint', id: 'slug-state', 'aria-live': 'polite' });
  let edited = false;
  shop.addEventListener('input', () => { if (!edited) slug.value = slugify(shop.value); });
  slug.addEventListener('input', () => { edited = true; slug.value = slug.value.toLowerCase().replace(/[^a-z0-9-]/g, ''); });
  let checkTimer;
  const check = () => {
    clearTimeout(checkTimer);
    checkTimer = setTimeout(async () => {
      const v = slug.value.trim();
      if (v.length < 3) { slugState.textContent = ''; return; }
      try {
        const r = await api('GET', `/auth/slug?slug=${encodeURIComponent(v)}`);
        slugState.textContent = r.available ? t('{link} is free.', { link: `${HOST}/${r.slug}` }) : r.reason === 'taken' ? t('This link is taken. Try another.') : t('This link is not allowed. Try another.');
        slugState.className = r.available ? 'hint' : 'err';
      } catch { slugState.textContent = ''; }
    }, 450);
  };
  slug.addEventListener('input', check);
  shop.addEventListener('input', check);
  const email = h('input', { class: 'input', id: 'email', type: 'email', autocomplete: 'email', required: true, maxlength: 254, inputmode: 'email' });
  const pw = pwInput('password', 'new-password');
  const btn = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, t('Create my shop'));
  const form = h('form', { novalidate: true },
    field('shop', t('Shop name'), shop),
    h('div', { class: 'field' }, h('label', { for: 'slug' }, t('Your shop link')), h('div', { class: 'prefix' }, h('span', null, `${HOST}/`), slug),
      h('p', { class: 'hint', id: 'slug-hint' }, t('Small letters, numbers and hyphens. You can change it later.')), slugState),
    field('email', t('Email'), email, t('You sign in with this. We do not send emails.')),
    field('password', t('Password'), pw, t('At least 8 characters.')),
    h('div', { class: 'form-error' }),
    btn);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(form);
    if (!shop.value.trim()) { setFieldError(shop, t('Please enter your shop name.')); shop.focus(); return; }
    busy(btn, true, t('Creating your shop'));
    try {
      const r = await api('POST', '/auth/signup', { shopName: shop.value, slug: slug.value, email: email.value, password: pw.querySelector('input').value, lang: getLang() });
      recoveryView(r.recoveryCode, true);
    } catch (err) {
      busy(btn, false);
      showError(form, err);
    }
  });
  return [
    h('h1', null, t('Create your free shop')),
    h('p', { class: 'sub' }, t('Your customers will order from your own page. Setting it up takes about 10 minutes.')),
    form,
    h('p', { class: 'alt' }, t('Already have a shop?'), ' ', h('a', { href: '/login' }, t('Sign in'))),
    h('p', { class: 'alt' }, h('a', { href: '/demo' }, t('Try the demo first'))),
  ];
}

function loginView() {
  const email = h('input', { class: 'input', id: 'email', type: 'email', autocomplete: 'email', required: true, inputmode: 'email' });
  const pw = pwInput('password', 'current-password');
  const btn = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, t('Sign in'));
  const form = h('form', { novalidate: true }, field('email', t('Email'), email), field('password', t('Password'), pw), h('div', { class: 'form-error' }), btn);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(form);
    busy(btn, true, t('Signing in'));
    try {
      await api('POST', '/auth/login', { email: email.value, password: pw.querySelector('input').value });
      location.href = '/app';
    } catch (err) {
      busy(btn, false);
      showError(form, err);
    }
  });
  return [
    h('h1', null, t('Sign in to your shop')),
    h('p', { class: 'sub' }, t('See your orders, products and dates.')),
    form,
    h('p', { class: 'alt' }, h('a', { href: '/reset' }, t('Forgot your password?'))),
    h('p', { class: 'alt' }, t('New here?'), ' ', h('a', { href: '/signup' }, t('Create your free shop'))),
  ];
}

function resetView() {
  const email = h('input', { class: 'input', id: 'email', type: 'email', autocomplete: 'email', required: true, inputmode: 'email' });
  const code = h('input', { class: 'input', id: 'code', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', required: true, placeholder: 'XXXX-XXXX-XXXX-XXXX' });
  const pw = pwInput('password', 'new-password');
  const btn = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, t('Set new password'));
  const form = h('form', { novalidate: true },
    field('email', t('Email'), email),
    field('code', t('Recovery code'), code, t('You saved this code when you created your shop.')),
    field('password', t('New password'), pw, t('At least 8 characters.')),
    h('div', { class: 'form-error' }), btn);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(form);
    busy(btn, true);
    try {
      const r = await api('POST', '/auth/reset', { email: email.value, code: code.value, password: pw.querySelector('input').value });
      recoveryView(r.recoveryCode, false);
    } catch (err) {
      busy(btn, false);
      showError(form, err);
    }
  });
  return [
    h('h1', null, t('Reset your password')),
    h('p', { class: 'sub' }, t('Use the recovery code you saved. We cannot email you a reset link.')),
    form,
    h('p', { class: 'alt' }, h('a', { href: '/login' }, t('Back to sign in'))),
  ];
}

let shownCode = null;
function recoveryView(code, isNew) {
  shownCode = { code, isNew };
  const ok = h('input', { type: 'checkbox', id: 'saved' });
  const go = h('a', { class: 'btn btn-primary btn-block', href: '/app', 'aria-disabled': 'true', tabindex: '-1' }, isNew ? t('Go to my shop') : t('Go to my orders'));
  go.addEventListener('click', (e) => { if (!ok.checked) e.preventDefault(); });
  ok.addEventListener('change', () => {
    go.setAttribute('aria-disabled', String(!ok.checked));
    if (ok.checked) go.removeAttribute('tabindex'); else go.setAttribute('tabindex', '-1');
  });
  const download = () => {
    const blob = new Blob([`Banwao recovery code\n${code}\n\nKeep this safe. You need it to reset your password.\n`], { type: 'text/plain' });
    const a = h('a', { href: URL.createObjectURL(blob), download: 'banwao-recovery-code.txt' });
    document.body.append(a); a.click(); a.remove();
  };
  mount(main.firstElementChild,
    h('h1', null, t('Save your recovery code')),
    h('p', { class: 'sub' }, t('If you forget your password, this code is the only way back into your shop. We cannot send it to you again.')),
    h('code', { class: 'code-box', 'aria-label': t('Recovery code') }, code),
    h('div', { class: 'row-btns', style: 'margin:14px 0 8px' },
      h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => copyText(code) }, icon('copy'), t('Copy')),
      h('button', { class: 'btn btn-secondary', type: 'button', onclick: download }, icon('download'), t('Download'))),
    h('p', { class: 'note note-warn' }, icon('alert'), h('span', null, isNew ? t('Write it down or keep the file somewhere safe. Anyone with this code and your email can reset your password.') : t('Your old recovery code no longer works. Keep this new one safe.'))),
    h('label', { class: 'check', for: 'saved' }, ok, h('span', null, t('I have saved my recovery code'))),
    go);
  ok.focus();
}

function render() {
  if (shownCode) { recoveryView(shownCode.code, shownCode.isNew); return; }
  document.title = `${({ signup: t('Create your free shop'), login: t('Sign in'), reset: t('Reset your password') })[mode] || 'Banwao'} | Banwao`;
  const view = mode === 'signup' ? signupView() : mode === 'reset' ? resetView() : loginView();
  mount(main.firstElementChild, view);
}

// Someone already signed in goes straight to the app (except on reset).
if (mode !== 'reset') api('GET', '/me?soft=1').then((r) => { if (r.signedIn) location.replace('/app'); else render(); }).catch(() => render());
else render();
