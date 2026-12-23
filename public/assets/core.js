// Shared helpers for every Banwao page: DOM building, language, API calls, dialogs, toasts, formats.

// ---------- DOM ----------
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'required' || k === 'multiple') el[k] = Boolean(v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  add(el, kids);
  return el;
}
function add(el, kids) {
  for (const k of kids) {
    if (k === null || k === undefined || k === false) continue;
    if (Array.isArray(k)) add(el, k);
    else el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}
export function mount(el, ...kids) { el.replaceChildren(); add(el, kids); return el; }

const SVGNS = 'http://www.w3.org/2000/svg';
export function icon(name, cls = '') {
  const s = document.createElementNS(SVGNS, 'svg');
  s.setAttribute('class', `i ${cls}`.trim());
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('focusable', 'false');
  const u = document.createElementNS(SVGNS, 'use');
  u.setAttribute('href', `#i-${name}`);
  s.append(u);
  return s;
}

const ICONS = {
  orders: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6h.01M4 12h.01M4 18h.01" stroke-width="3"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  box: '<path d="M21 8 12 3 3 8l9 5 9-5Z"/><path d="M3 8v8l9 5 9-5V8M12 13v8"/>',
  shop: '<path d="M4 10v10h16V10"/><path d="M2.5 10 5 4h14l2.5 6c0 1.4-1.2 2.5-2.6 2.5S16.3 11.4 16.3 10c0 1.4-1.2 2.5-2.6 2.5S11.1 11.4 11.1 10c0 1.4-1.2 2.5-2.6 2.5S5.9 11.4 5.9 10c0 1.4-1.2 2.5-2.6 2.5"/><path d="M10 20v-5h4v5"/>',
  sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  back: '<path d="M15 18 9 12l6-6"/>',
  next: '<path d="m9 18 6-6-6-6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  up: '<path d="m18 15-6-6-6 6"/>',
  chat: '<path d="M21 12a8.5 8.5 0 0 1-12.4 7.6L3 21l1.5-5.2A8.5 8.5 0 1 1 21 12Z"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  share: '<path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13.5" r="3.5"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alert: '<path d="M12 3 2 20h20L12 3Z"/><path d="M12 10v4M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  out: '<path d="M14 4h5a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-5"/><path d="M10 16l-4-4 4-4M6 12h10"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  ext: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13 7 4 4"/>',
  truck: '<path d="M3 6h11v10H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  clipboard: '<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4h6v3H9z"/><path d="M9 12h6M9 16h4"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  pin: '<path d="M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12Z"/><circle cx="12" cy="9" r="2.5"/>',
  bag: '<path d="M5 8h14l-1 13H6L5 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.7-4.3L3 9M4 13a8 8 0 0 0 14.7 4.3L21 15"/><path d="M3 4v5h5M21 20v-5h-5"/>',
  wifi: '<path d="M2 8.5a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0M12 19h.01"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
};
export function injectIcons() {
  if (document.getElementById('bw-icons')) return;
  const sprite = `<svg xmlns="${SVGNS}" id="bw-icons" style="display:none">${Object.entries(ICONS).map(([k, v]) => `<symbol id="i-${k}" viewBox="0 0 24 24">${v}</symbol>`).join('')}</svg>`;
  document.body.insertAdjacentHTML('afterbegin', sprite);
}

export const LOGO = '<svg viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="11" fill="#b5402a"/><path d="M11 13.5c0-1.4 1.1-2.5 2.5-2.5h9.2c.7 0 1.3.3 1.8.7l5.3 5.3c1 1 1 2.6 0 3.5l-9.6 9.6c-1 1-2.6 1-3.5 0l-5-5c-.5-.5-.7-1.1-.7-1.8V13.5Z" fill="#fff8f0"/><circle cx="16.5" cy="16.5" r="2.2" fill="#b5402a"/><path d="m18.5 22.5 2.5 2.5 5-5" fill="none" stroke="#2e6b3f" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// ---------- Language ----------
export const LANGS = [['en', 'English'], ['hi', 'हिंदी'], ['gu', 'ગુજરાતી']];
const CODES = LANGS.map((x) => x[0]);
// English needs no dictionary. Hindi and Gujarati load only for people who use them.
const DICTS = {};
async function loadLang(l) {
  if (l === 'en' || DICTS[l]) return true;
  try { DICTS[l] = (await import(`./i18n-${l}.js?v=1`)).default; return true; } catch { return false; }
}
const saved = (() => { try { return localStorage.getItem('bw_lang'); } catch { return null; } })();
const nav = (navigator.language || 'en').slice(0, 2);
let lang = CODES.includes(saved) ? saved : CODES.includes(nav) ? nav : 'en';
export const ready = loadLang(lang).then((ok) => { if (!ok) lang = 'en'; });
export const getLang = () => lang;
export const locale = () => ({ en: 'en-IN', hi: 'hi-IN', gu: 'gu-IN' }[lang] || 'en-IN');

export function t(key, vars) {
  let s = (DICTS[lang] && DICTS[lang][key]) || key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m));
  return s;
}

export async function setLang(l) {
  if (!CODES.includes(l) || !(await loadLang(l))) return;
  lang = l;
  try { localStorage.setItem('bw_lang', l); } catch { /* private mode */ }
  document.documentElement.lang = l;
  translateStatic();
  window.dispatchEvent(new CustomEvent('langchange', { detail: l }));
}

// Static HTML marks text with data-t="English text" (and data-t-aria-label, data-t-placeholder, data-t-title).
export function translateStatic(root = document) {
  for (const el of root.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
  for (const attr of ['aria-label', 'placeholder', 'title', 'content']) {
    for (const el of root.querySelectorAll(`[data-t-${attr}]`)) el.setAttribute(attr, t(el.getAttribute(`data-t-${attr}`)));
  }
}

export function langPicker(onChange) {
  const sel = h('select', { class: 'lang', 'aria-label': t('Language') },
    LANGS.map(([code, name]) => h('option', { value: code, selected: code === lang }, name)));
  sel.addEventListener('change', async () => { await setLang(sel.value); if (onChange) onChange(sel.value); });
  window.addEventListener('langchange', () => { sel.value = lang; sel.setAttribute('aria-label', t('Language')); });
  return sel;
}

// ---------- Formats ----------
export const money = (n) => `₹${new Intl.NumberFormat('en-IN').format(Math.round(Number(n) || 0))}`;

export function fmtDate(d, { weekday = true, year = false } = {}) {
  if (!d) return '';
  const opts = { day: 'numeric', month: 'short', timeZone: 'UTC' };
  if (weekday) opts.weekday = 'short';
  if (year) opts.year = 'numeric';
  return new Intl.DateTimeFormat(locale(), opts).format(new Date(`${d}T00:00:00Z`));
}

export function fmtTime(iso, { date = true, seconds = false } = {}) {
  if (!iso) return '';
  const opts = { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' };
  if (seconds) opts.second = '2-digit';
  if (date) { opts.day = 'numeric'; opts.month = 'short'; }
  return new Intl.DateTimeFormat(locale(), opts).format(new Date(iso));
}

export function daysFrom(today, d) {
  return Math.round((new Date(`${d}T00:00:00Z`) - new Date(`${today}T00:00:00Z`)) / 86400000);
}

export function relDay(today, d) {
  const n = daysFrom(today, d);
  if (n === 0) return t('Today');
  if (n === 1) return t('Tomorrow');
  if (n > 1) return t('In {n} days', { n });
  if (n === -1) return t('1 day late');
  return t('{n} days late', { n: -n });
}

export function phoneShow(p) {
  if (!p) return '';
  if (p.length === 12 && p.startsWith('91')) return `+91 ${p.slice(2, 7)} ${p.slice(7)}`;
  return `+${p}`;
}

export const waLink = (phone, text) => `https://wa.me/${phone || ''}?text=${encodeURIComponent(text)}`;
const SEG = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('en', { granularity: 'grapheme' }) : null;
export const letters = (s) => (SEG ? [...SEG.segment(s || '')].length : [...(s || '')].length);
export const newKey = () => (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '') : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`);

// ---------- API ----------
export class ApiError extends Error {
  constructor(status, body) {
    super((body && body.code) || 'error');
    this.status = status;
    Object.assign(this, body || {});
  }
}

export async function api(method, path, body, { timeout = 25000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
      signal: ctrl.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    throw new ApiError(0, { code: err.name === 'AbortError' ? 'timeout' : navigator.onLine === false ? 'offline' : 'network' });
  }
  clearTimeout(timer);
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) throw new ApiError(res.status, (data && data.error) || { code: res.status >= 500 ? 'server_error' : 'bad_request' });
  return data;
}

const FIELD_MSG = {
  name: { required: 'Please enter a name.' },
  shopName: { required: 'Please enter your shop name.' },
  phone: { required: 'Please enter a mobile number.', format: 'Enter a 10-digit mobile number, or a number with + and the country code.' },
  whatsapp: { format: 'Enter a 10-digit mobile number, or a number with + and the country code.' },
  email: { required: 'Please enter your email.', format: 'Enter a valid email address.' },
  password: { required: 'Please enter a password.', too_short: 'Use at least 8 characters.' },
  slug: { required: 'Please choose a link.', too_short: 'Use at least 3 letters or numbers.', format: 'Use only small letters, numbers and single hyphens.', reserved: 'This link is not allowed. Try another.' },
  date: { required: 'Please choose a date.', format: 'Please choose a date.', range: 'Choose a date from today onwards.' },
  address: { required: 'Please enter the delivery address.' },
  utr: { required: 'Enter the UTR from your UPI app.', format: 'Enter the 12-digit UPI reference number (UTR).' },
  request: { required: 'Please describe what you want.', too_short: 'Please add a few more words.' },
  upi_id: { format: 'Enter a UPI ID like yourname@okaxis.' },
  instagram: { format: 'Enter your Instagram username, like gulmohar.resin.' },
  code: { format: 'The recovery code has 16 letters and numbers.' },
  files: { required: 'Add at least one picture.', expired: 'A picture expired. Please add it again.' },
  photos: { expired: 'A photo expired. Please add it again.' },
  confirm: { format: 'Type your shop link exactly to confirm.' },
  offersPickup: { required: 'Turn on delivery, pickup or both.' },
};
const REASON_MSG = {
  required: 'This is required.',
  too_long: 'Too long. Use up to {max} letters.',
  too_short: 'Too short. Use at least {min} letters.',
  range: 'Enter a number from {min} to {max}.',
  format: 'Please check this.',
  too_many: 'You can add up to {max}.',
  too_few: 'Add at least {min} choices.',
  expired: 'Please add this again.',
  reserved: 'This is not allowed.',
};
const CODE_MSG = {
  offline: 'You are offline. Check your internet and try again.',
  network: 'Could not connect. Check your internet and try again.',
  timeout: 'This is taking too long. Check your internet and try again.',
  stale_state: 'This order changed. Showing the latest.',
  revisions_used_up: 'All included changes are used. Message the shop to ask for more.',
  utr_used: 'This UTR was already used for a payment. Please check the number.',
  claims_pending: 'You already sent payment details. Please wait for the shop to confirm.',
  nothing_due: 'Nothing is left to pay.',
  email_taken: 'An account with this email already exists. Please sign in.',
  slug_taken: 'This link is taken. Try another.',
  wrong_login: 'Email or password is wrong.',
  wrong_code: 'Email or recovery code is wrong.',
  wrong_password: 'Password is wrong.',
  photo_too_big: 'This photo is too big. Please choose a smaller one.',
  payload_too_large: 'This photo is too big. Please choose a smaller one.',
  unsupported_image: 'This file type is not supported. Please choose a JPG or PNG photo.',
  storage_full: 'Photo space for this shop is full.',
  demo_limit: 'This demo shop is full. Start a new demo to keep trying.',
  demo_only: 'This is not available in the demo.',
  demo_busy: 'The demo is busy right now. Please try again in a few minutes.',
  ai_off: 'Auto-fill is not available right now. Please fill the form yourself.',
  ai_quota: 'Auto-fill has reached its free limit for today. Please fill the form yourself.',
  ai_failed: 'Auto-fill could not read this chat. Please fill the form yourself.',
  product_gone: 'This product is no longer available.',
  not_found: 'This page was not found.',
  unauthorized: 'Please sign in again.',
  forbidden: 'Please reload the page and try again.',
  too_fast: 'Please check your details and press Send again.',
  too_many_products: 'You have reached the most products a shop can have.',
  db_unavailable: 'Something went wrong on our side. Please try again in a minute.',
  server_error: 'Something went wrong on our side. Please try again in a minute.',
  bad_request: 'Something went wrong. Please reload the page and try again.',
  method_not_allowed: 'Something went wrong. Please reload the page and try again.',
};

export function errorText(err) {
  if (!err) return t('Something went wrong. Please try again.');
  const code = err.code || 'server_error';
  if (code === 'too_many') return t('Too many tries. Please wait {n} minutes and try again.', { n: Math.max(1, Math.ceil((err.retryAfter || 60) / 60)) });
  if (code === 'date_full') return err.next ? t('That day is fully booked. The next free date is {date}.', { date: fmtDate(err.next) }) : t('That day is fully booked.');
  if (code === 'date_closed') return err.next ? t('The shop is closed that day. The next free date is {date}.', { date: fmtDate(err.next) }) : t('The shop is closed that day.');
  if (code === 'date_too_soon') return err.next ? t('That is too soon for this order. The earliest date is {date}.', { date: fmtDate(err.next) }) : t('That is too soon for this order.');
  if (code === 'invalid') {
    const f = String(err.field || '');
    const base = f.startsWith('choice.') ? 'choice' : f.replace(/\.\d+.*$/, '');
    const msg = (FIELD_MSG[base] && FIELD_MSG[base][err.reason]) || REASON_MSG[err.reason] || 'Please check this.';
    return t(msg, err);
  }
  return t(CODE_MSG[code] || 'Something went wrong. Please try again.');
}

// ---------- Feedback ----------
let toastBox = null;
export function toast(msg, kind = '') {
  if (!toastBox) {
    toastBox = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
    document.body.append(toastBox);
  }
  const el = h('div', { class: `toast ${kind}` }, icon(kind === 'bad' ? 'alert' : 'check'), h('span', null, msg));
  toastBox.append(el);
  setTimeout(() => el.remove(), kind === 'bad' ? 6500 : 3800);
}

export function busy(btn, on, label) {
  if (!btn) return;
  if (on) {
    btn.dataset.label = btn.dataset.label || btn.innerHTML;
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    btn.replaceChildren(h('span', { class: 'spin', 'aria-hidden': 'true' }), h('span', null, label || t('Please wait')));
  } else {
    btn.disabled = false;
    btn.removeAttribute('aria-busy');
    if (btn.dataset.label) { btn.innerHTML = btn.dataset.label; delete btn.dataset.label; }
  }
}

export function setFieldError(input, msg) {
  if (!input) return;
  const wrap = input.closest('.field, fieldset') || input.parentElement;
  let el = wrap.querySelector(':scope > .err');
  if (!msg) {
    input.removeAttribute('aria-invalid');
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = h('p', { class: 'err', id: `${input.id || input.name || 'f'}-err-${Math.random().toString(36).slice(2, 7)}` });
    wrap.append(el);
  }
  mount(el, icon('alert'), h('span', null, msg));
  input.setAttribute('aria-invalid', 'true');
  const ids = new Set(String(input.getAttribute('aria-describedby') || '').split(' ').filter(Boolean));
  ids.add(el.id);
  input.setAttribute('aria-describedby', [...ids].join(' '));
}
export function clearErrors(root) {
  for (const e of root.querySelectorAll('.err')) e.remove();
  for (const i of root.querySelectorAll('[aria-invalid]')) i.removeAttribute('aria-invalid');
}

// ---------- Dialogs ----------
export function dialog({ title, body, actions, onClose, wide }) {
  const head = h('div', { class: 'dlg-head' },
    h('h2', { id: `dlg-${Date.now()}` }, title),
    h('button', { class: 'btn btn-ghost btn-icon', type: 'button', 'aria-label': t('Close'), onclick: () => close() }, icon('x')));
  const foot = h('div', { class: 'dlg-foot' });
  const d = h('dialog', { class: 'dlg', 'aria-labelledby': head.firstChild.id }, head, h('div', { class: 'dlg-body' }, body), foot);
  if (wide) d.style.width = 'min(900px, calc(100vw - 24px))';
  if (actions) add(foot, actions); else foot.remove();
  let closed = false;
  function close(v) {
    if (closed) return;
    closed = true;
    d.close();
    d.remove();
    if (onClose) onClose(v);
  }
  d.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  d.addEventListener('click', (e) => { if (e.target === d) close(); });
  document.body.append(d);
  d.showModal();
  return { el: d, close, foot };
}

export function confirmBox({ title, text, ok, danger = false, cancel }) {
  return new Promise((resolve) => {
    const okBtn = h('button', { class: `btn ${danger ? 'btn-danger-solid' : 'btn-primary'}`, type: 'button', onclick: () => { resolve(true); dlg.close(true); } }, ok || t('Yes'));
    const dlg = dialog({
      title,
      body: typeof text === 'string' ? h('p', null, text) : text,
      actions: [h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => dlg.close() }, cancel || t('Cancel')), okBtn],
      onClose: (v) => { if (v !== true) resolve(false); },
    });
    okBtn.focus();
  });
}

export function viewImage(src, alt) {
  dialog({ title: alt || t('Picture'), body: h('img', { src, alt: alt || '', class: 'dlg-img' }), wide: true });
}

// ---------- Clipboard and sharing ----------
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = h('textarea', { class: 'sr-only' });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    try { document.execCommand('copy'); } catch { /* nothing more to try */ }
    ta.remove();
  }
  toast(t('Copied'), 'ok');
}

// ---------- Photos: shrink on the phone before upload ----------
export async function shrinkImage(file, { max = 1600, target = 450 * 1024 } = {}) {
  if (!file || !/^image\//.test(file.type || 'image/')) throw new ApiError(0, { code: 'unsupported_image' });
  if (file.size > 25 * 1024 * 1024) throw new ApiError(0, { code: 'photo_too_big' });
  let bmp;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    bmp = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new ApiError(0, { code: 'unsupported_image' }));
      img.src = URL.createObjectURL(file);
    });
  }
  let size = max;
  let quality = 0.82;
  for (let i = 0; i < 6; i++) {
    const scale = Math.min(1, size / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const hgt = Math.max(1, Math.round(bmp.height * scale));
    const c = document.createElement('canvas');
    c.width = w; c.height = hgt;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, hgt);
    ctx.drawImage(bmp, 0, 0, w, hgt);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', quality));
    if (blob && (blob.size <= target || i === 5)) {
      const data = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(',')[1]); fr.readAsDataURL(blob); });
      return { data, width: w, height: hgt, preview: c.toDataURL('image/jpeg', 0.6), bytes: blob.size };
    }
    quality = Math.max(0.5, quality - 0.1);
    size = Math.round(size * 0.82);
  }
  throw new ApiError(0, { code: 'photo_too_big' });
}

// ---------- Online / offline ----------
export function watchOnline() {
  const bar = h('div', { class: 'banner banner-offline', role: 'status', hidden: navigator.onLine !== false },
    icon('wifi'), h('span', { 'data-t': 'You are offline. What you type is kept, and you can send it when you are back online.' }, t('You are offline. What you type is kept, and you can send it when you are back online.')));
  document.body.prepend(bar);
  window.addEventListener('offline', () => { bar.hidden = false; });
  window.addEventListener('online', () => { bar.hidden = true; });
}

export async function startPage() {
  document.documentElement.lang = lang;
  injectIcons();
  await ready;
  document.documentElement.lang = lang;
  translateStatic();
  watchOnline();
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
}
