// The customer's order page: pick a product (or ask for something custom), choose a date the
// shop can make, check everything, send. Works on slow phones: drafts are kept on the phone.
import {
  startPage, langPicker, h, mount, icon, t, api, errorText, busy, setFieldError, clearErrors, money, fmtDate,
  letters, newKey, copyText, waLink, toast, $,
} from './core.js?v=1';
import { photoPicker } from './photos.js?v=1';

await startPage();
const slug = location.pathname.split('/').filter(Boolean)[0] || '';
const fresh = new URLSearchParams(location.search).get('fresh') === '1';
const main = $('#main');
let S = null; // { shop, products, earliest, today }
let view = null;
let current = null; // the open form's state

$('#lang-slot').append(langPicker(() => route(true)));
$('#home-link').addEventListener('click', (e) => { e.preventDefault(); go({}); });
window.addEventListener('popstate', () => route());

function go(params) {
  const q = new URLSearchParams();
  if (fresh) q.set('fresh', '1');
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) q.set(k, v);
  history.pushState(null, '', `${location.pathname}${q.toString() ? `?${q}` : ''}`);
  route();
  main.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function route(keep) {
  if (!S) return;
  const q = new URLSearchParams(location.search);
  const pid = Number(q.get('p'));
  if (q.get('custom') === '1' && S.shop.customRequests) return formView(null, keep);
  if (pid) {
    const p = S.products.find((x) => x.id === pid);
    if (p) return formView(p, keep);
  }
  listView();
}

async function load() {
  try {
    S = await api('GET', `/shops/${encodeURIComponent(slug)}${fresh ? '?fresh=1' : ''}`);
  } catch (err) {
    document.title = `${t('Shop not found')} | Banwao`;
    mount(main, h('div', { class: 'center-page' }, h('div', { class: 'card' },
      h('h1', null, err.code === 'not_found' ? t('This shop link does not work') : t('The shop could not load')),
      h('p', { class: 'muted', style: 'margin:8px 0 18px' }, err.code === 'not_found' ? t('Check the spelling of the link, or ask the shop to send it again.') : errorText(err)),
      err.code === 'not_found' ? h('a', { class: 'btn btn-secondary btn-block', href: '/' }, t('Go to the home page'))
        : h('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: () => location.reload() }, t('Try again')))));
    return;
  }
  document.title = `${S.shop.name} | Banwao`;
  $('#top-name').textContent = S.shop.name;
  if (S.shop.isDemo) {
    mount($('#top-banner'), h('div', { class: 'banner banner-demo' },
      h('span', null, t('This is a demo shop. Orders here are samples and are deleted within 24 hours.')),
      h('a', { href: '/app' }, t('Back to the shop owner view'))));
  }
  route();
}

// ---------- Product list ----------
function listView() {
  view = 'list';
  current = null;
  const s = S.shop;
  const products = S.products.map((p) => h('button', { class: 'product', type: 'button', onclick: () => go({ p: p.id }) },
    h('div', { class: 'ph' }, p.photo ? h('img', { src: p.photo, alt: '', loading: 'lazy', width: 400, height: 300 }) : icon('image', 'i-lg')),
    h('div', null,
      h('h2', null, p.name),
      p.description ? h('p', { class: 'desc' }, p.description) : null,
      h('p', { class: 'price num' }, p.priceFrom ? t('From {price}', { price: money(p.price) }) : money(p.price)),
      h('p', { class: 'lead' }, t('Needs {n} days', { n: p.leadDays ?? s.leadDays })),
      h('span', { class: 'btn btn-primary go' }, t('Order this')))));
  const contact = [];
  if (s.whatsapp) contact.push(h('a', { class: 'btn btn-secondary', href: waLink(s.whatsapp, t('Hi, I saw your Banwao order page.')), target: '_blank', rel: 'noopener' }, icon('chat'), t('WhatsApp')));
  if (s.instagram) contact.push(h('a', { class: 'btn btn-secondary', href: `https://instagram.com/${s.instagram}`, target: '_blank', rel: 'noopener' }, icon('ext'), `@${s.instagram}`));
  mount(main,
    h('section', { class: 'shop-head' },
      h('h1', null, s.name),
      s.about ? h('p', { class: 'about' }, s.about) : null,
      h('div', { class: 'shop-meta' },
        s.city ? h('span', null, icon('pin'), s.city) : null,
        h('span', null, icon('truck'), s.offersDelivery && s.offersPickup ? t('Delivery or pickup') : s.offersDelivery ? t('Delivery only') : t('Pickup only'))),
      contact.length ? h('div', { class: 'contact-row' }, contact) : null,
      S.earliest ? h('p', { class: 'earliest' }, icon('calendar'), t('Earliest date: {date}', { date: fmtDate(S.earliest) }))
        : h('p', { class: 'note note-warn', style: 'margin-top:14px' }, icon('info'), h('span', null, t('No dates are free right now. Message the shop to ask.')))),
    S.products.length ? h('div', { class: 'products' }, products)
      : h('div', { class: 'empty', style: 'margin-top:20px' }, icon('box'), h('h2', null, t('No products yet')), h('p', null, t('This shop has not added products yet.'))),
    s.customRequests ? h('div', { class: 'custom-card' },
      h('div', null, h('h2', null, t('Want something else?')), h('p', null, t('Describe it and the shop will reply with a price.'))),
      h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => go({ custom: 1 }) }, t('Ask for a custom order'))) : null,
    s.policies ? h('details', { class: 'policies' }, h('summary', null, t('Shop policies')), h('p', null, s.policies)) : null);
}

// ---------- Order form ----------
const draftKey = (p) => `bw_draft:${slug}:${p ? p.id : 'custom'}`;
function loadDraft(p) { try { return JSON.parse(localStorage.getItem(draftKey(p)) || 'null'); } catch { return null; } }
function saveDraft(p, d) { try { localStorage.setItem(draftKey(p), JSON.stringify({ ...d, savedAt: Date.now() })); } catch { /* storage full or blocked */ } }
function dropDraft(p) { try { localStorage.removeItem(draftKey(p)); } catch { /* ignore */ } }

function priceOf(p, f) {
  if (!p) return null;
  let unit = p.price;
  for (const o of p.options) if (o.type === 'choice' && f.choices[o.id] !== undefined && f.choices[o.id] !== '') unit += o.choices[Number(f.choices[o.id])].extra;
  return { unit, total: unit * f.qty };
}

function formView(p, keepState, dateMsg) {
  view = 'form';
  const s = S.shop;
  const old = keepState && current && current.product === p ? current.f : null;
  const draft = old || loadDraft(p);
  const f = {
    choices: {}, photos: {}, qty: 1, date: '', fulfilment: s.offersDelivery && s.offersPickup ? '' : s.offersDelivery ? 'delivery' : 'pickup',
    address: '', name: '', phone: '', note: '', request: '', budget: '', customPhotos: [], idem: null, ...(draft || {}),
  };
  current = { product: p, f, dates: current && current.product === p ? current.dates : null };
  if (!f.startedAt) f.startedAt = Date.now();
  const save = () => saveDraft(p, f);
  const refs = {};

  // Choices for a product, or the description for a custom order.
  const step1 = [];
  if (p) {
    for (const o of p.options) {
      const fid = `o-${o.id}`;
      if (o.type === 'choice') {
        const name = `c-${o.id}`;
        const group = h('div', { class: 'choices', role: 'radiogroup', 'aria-labelledby': `${fid}-l` },
          o.choices.map((c, i) => {
            const input = h('input', { type: 'radio', name, value: String(i), checked: String(f.choices[o.id]) === String(i) });
            const lab = h('label', { class: `choice ${String(f.choices[o.id]) === String(i) ? 'on' : ''}` },
              h('span', { class: 'lbl' }, h('span', { class: 'dot', 'aria-hidden': 'true' }), input, h('span', null, c.label)),
              c.extra ? h('span', { class: 'extra num' }, `+${money(c.extra)}`) : null);
            input.addEventListener('change', () => {
              f.choices[o.id] = i;
              for (const l of group.querySelectorAll('.choice')) l.classList.toggle('on', l.contains(input));
              setFieldError(group, null); save(); updateSum();
            });
            return lab;
          }));
        refs[o.id] = group;
        step1.push(h('fieldset', null, h('legend', { class: 'label', id: `${fid}-l` }, o.label, o.required ? null : h('span', { class: 'opt' }, ` (${t('optional')})`)), group));
      } else if (o.type === 'text') {
        const input = h('input', { class: 'input', id: fid, value: f.choices[o.id] || '', autocomplete: 'off', spellcheck: 'false', dir: 'auto', 'aria-describedby': `${fid}-c` });
        const count = h('span', { id: `${fid}-c` });
        const words = h('span', { class: 'words', dir: 'auto' });
        const box = h('div', { class: 'exact words-live', hidden: !f.choices[o.id] }, words, h('div', { class: 'meta' }, h('span', null, t('This is printed exactly as typed.')), count));
        const sync = () => {
          const v = input.value;
          f.choices[o.id] = v;
          words.textContent = v;
          box.hidden = !v.trim();
          const n = letters(v.trim());
          count.textContent = t('{n} of {max} letters', { n, max: o.max });
          count.style.color = n > o.max ? 'var(--danger)' : '';
          save();
        };
        input.addEventListener('input', () => { setFieldError(input, null); sync(); });
        sync();
        refs[o.id] = input;
        step1.push(h('div', { class: 'field' }, h('label', { for: fid }, o.label, o.required ? null : h('span', { class: 'opt' }, ` (${t('optional')})`)), input, box));
      } else if (o.type === 'note') {
        const input = h('textarea', { class: 'textarea', id: fid, maxlength: o.max, dir: 'auto' });
        input.value = f.choices[o.id] || '';
        input.addEventListener('input', () => { f.choices[o.id] = input.value; setFieldError(input, null); save(); });
        refs[o.id] = input;
        step1.push(h('div', { class: 'field' }, h('label', { for: fid }, o.label, o.required ? null : h('span', { class: 'opt' }, ` (${t('optional')})`)), input));
      } else if (o.type === 'photo') {
        const picker = photoPicker({
          max: o.max, id: fid, label: o.label, initial: f.photos[o.id] || [],
          upload: (payload) => api('POST', `/shops/${slug}/uploads`, payload).then((r) => r.file),
          onChange: () => { f.photos[o.id] = picker.saved(); setFieldError(refs[o.id].el.firstChild, null); save(); },
        });
        refs[o.id] = picker;
        step1.push(h('fieldset', null, h('legend', { class: 'label' }, o.label, o.required ? null : h('span', { class: 'opt' }, ` (${t('optional')})`)),
          h('p', { class: 'hint', style: 'margin-bottom:8px' }, o.max > 1 ? t('Up to {n} photos.', { n: o.max }) : t('One photo.')), picker.el));
      }
    }
  } else {
    const req = h('textarea', { class: 'textarea', id: 'request', maxlength: 2000, dir: 'auto', placeholder: t('For example: a cake for 20 people, blue and white, with "Happy 60th, Papa" on top.') });
    req.value = f.request;
    req.addEventListener('input', () => { f.request = req.value; setFieldError(req, null); save(); });
    const budget = h('input', { class: 'input', id: 'budget', inputmode: 'numeric', value: f.budget, autocomplete: 'off' });
    budget.addEventListener('input', () => { budget.value = budget.value.replace(/\D/g, '').slice(0, 7); f.budget = budget.value; save(); });
    const picker = photoPicker({
      max: 3, id: 'cphotos', label: t('Photos for reference'), initial: f.customPhotos,
      upload: (payload) => api('POST', `/shops/${slug}/uploads`, payload).then((r) => r.file),
      onChange: () => { f.customPhotos = picker.saved(); save(); },
    });
    refs.request = req; refs.budget = budget; refs.photos = picker;
    step1.push(
      h('div', { class: 'field' }, h('label', { for: 'request' }, t('What would you like?')), req),
      h('div', { class: 'field' }, h('label', { for: 'budget' }, t('Your budget'), h('span', { class: 'opt' }, ` (${t('optional')})`)), h('div', { class: 'prefix' }, h('span', null, '₹'), budget)),
      h('fieldset', null, h('legend', { class: 'label' }, t('Photos for reference'), h('span', { class: 'opt' }, ` (${t('optional')})`)), h('p', { class: 'hint', style: 'margin-bottom:8px' }, t('Up to {n} photos.', { n: 3 })), picker.el));
  }

  // Quantity
  let qtyBlock = null;
  if (p && p.maxQty > 1) {
    const out = h('output', { 'aria-live': 'polite', id: 'qty' }, String(f.qty));
    const minus = h('button', { type: 'button', 'aria-label': t('One less') }, '−');
    const plus = h('button', { type: 'button', 'aria-label': t('One more') }, '+');
    const sync = () => { out.textContent = String(f.qty); minus.disabled = f.qty <= 1; plus.disabled = f.qty >= p.maxQty; save(); updateSum(); };
    minus.addEventListener('click', () => { if (f.qty > 1) { f.qty--; sync(); } });
    plus.addEventListener('click', () => { if (f.qty < p.maxQty) { f.qty++; sync(); } });
    f.qty = Math.min(Math.max(1, f.qty), p.maxQty);
    minus.disabled = f.qty <= 1; plus.disabled = f.qty >= p.maxQty;
    qtyBlock = h('div', { class: 'field' }, h('span', { class: 'label', id: 'qty-l' }, t('How many?')),
      h('div', { class: 'stepper', role: 'group', 'aria-labelledby': 'qty-l' }, minus, out, plus),
      h('p', { class: 'hint' }, t('Up to {n} in one order.', { n: p.maxQty })));
  }

  // Date
  const dateBox = h('div', null, h('div', { class: 'sk sk-line', style: 'height:46px;width:70%' }));
  refs.date = dateBox;
  const loadDates = async () => {
    try {
      const d = current.dates || await api('GET', `/shops/${slug}/dates${p ? `?product=${p.id}` : ''}`);
      current.dates = d;
      drawDates(d);
    } catch (err) {
      mount(dateBox, h('div', { class: 'errbox' }, h('span', null, errorText(err)), h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => { current.dates = null; loadDates(); } }, t('Try again'))));
    }
  };
  function drawDates(d) {
    if (!d.earliest) {
      mount(dateBox, h('p', { class: 'note note-warn' }, icon('info'), h('span', null, t('No dates are free in the next 3 months. Please message the shop.'))));
      return;
    }
    const bad = new Map(d.unavailable.map((x) => [x.d, x.state]));
    const other = h('input', { class: 'input', type: 'date', id: 'date-other', min: d.earliest, max: d.last, 'aria-describedby': 'date-hint', style: 'max-width:240px' });
    const otherWrap = h('div', { class: 'field', style: 'margin-top:12px', hidden: true }, h('label', { for: 'date-other' }, t('Pick a date')), other,
      h('p', { class: 'hint', id: 'date-hint' }, t('Full days and days the shop is closed cannot be chosen.')));
    const picks = d.open.slice(0, 6);
    if (f.date && !picks.includes(f.date)) { other.value = f.date; otherWrap.hidden = false; }
    const group = h('div', { class: 'chips-pick', role: 'radiogroup', 'aria-label': t('When do you need it?') });
    const setOn = () => { for (const l of group.querySelectorAll('.choice')) l.classList.toggle('on', l.querySelector('input').checked); };
    for (const day of picks) {
      const input = h('input', { type: 'radio', name: 'date', value: day, checked: f.date === day });
      input.addEventListener('change', () => { f.date = day; otherWrap.hidden = true; setFieldError(group, null); setOn(); save(); });
      group.append(h('label', { class: 'choice' }, input, h('span', null, fmtDate(day)), day === d.earliest ? h('span', { class: 'badge b-ok plain' }, t('Earliest')) : null));
    }
    const otherRadio = h('input', { type: 'radio', name: 'date', value: 'other', checked: Boolean(f.date && !picks.includes(f.date)) });
    otherRadio.addEventListener('change', () => { otherWrap.hidden = false; f.date = other.value; setOn(); other.focus(); save(); });
    group.append(h('label', { class: 'choice' }, otherRadio, h('span', null, t('Another date'))));
    other.addEventListener('change', () => {
      const v = other.value;
      setFieldError(other, null);
      if (!v) { f.date = ''; return; }
      const state = bad.get(v);
      if (v < d.earliest || state) {
        const next = d.open.find((x) => x > v) || d.earliest;
        const msg = v < d.earliest ? t('That is too soon for this order. The earliest date is {date}.', { date: fmtDate(d.earliest) })
          : state === 'full' ? t('That day is fully booked. The next free date is {date}.', { date: fmtDate(next) })
            : t('The shop is closed that day. The next free date is {date}.', { date: fmtDate(next) });
        setFieldError(other, msg);
        f.date = '';
        return;
      }
      f.date = v;
      save();
    });
    setOn();
    mount(dateBox, group, otherWrap);
    if (dateMsg) {
      setFieldError(group, dateMsg);
      dateMsg = null;
      group.scrollIntoView({ block: 'center' });
      const first = group.querySelector('input');
      if (first) first.focus({ preventScroll: true });
    }
  }
  loadDates();

  // Delivery or pickup
  let fulBlock = null;
  const addr = h('textarea', { class: 'textarea', id: 'address', maxlength: 400, autocomplete: 'street-address', dir: 'auto', style: 'min-height:84px' });
  addr.value = f.address;
  addr.addEventListener('input', () => { f.address = addr.value; setFieldError(addr, null); save(); });
  const addrField = h('div', { class: 'field', hidden: f.fulfilment !== 'delivery' }, h('label', { for: 'address' }, t('Delivery address')), addr,
    h('p', { class: 'hint' }, t('House number, street, area, city and PIN code.')));
  refs.address = addr;
  if (s.offersDelivery && s.offersPickup) {
    const group = h('div', { class: 'choices', role: 'radiogroup', 'aria-label': t('Delivery or pickup') });
    for (const [val, label, ic] of [['delivery', t('Delivery'), 'truck'], ['pickup', t('I will pick it up'), 'bag']]) {
      const input = h('input', { type: 'radio', name: 'ful', value: val, checked: f.fulfilment === val });
      input.addEventListener('change', () => {
        f.fulfilment = val; addrField.hidden = val !== 'delivery'; setFieldError(group, null);
        for (const l of group.querySelectorAll('.choice')) l.classList.toggle('on', l.contains(input));
        save();
      });
      group.append(h('label', { class: `choice ${f.fulfilment === val ? 'on' : ''}` }, h('span', { class: 'lbl' }, h('span', { class: 'dot', 'aria-hidden': 'true' }), input, icon(ic), h('span', null, label))));
    }
    refs.fulfilment = group;
    fulBlock = h('fieldset', null, h('legend', { class: 'sr-only' }, t('Delivery or pickup')), group);
  } else {
    fulBlock = h('p', { class: 'note note-info', style: 'margin-bottom:16px' }, icon('info'), h('span', null, s.offersDelivery ? t('This shop only delivers.') : t('This shop only has pickup.')));
  }

  // Details
  const name = h('input', { class: 'input', id: 'name', autocomplete: 'name', maxlength: 80, value: f.name, dir: 'auto' });
  const phone = h('input', { class: 'input', id: 'phone', type: 'tel', autocomplete: 'tel', inputmode: 'tel', maxlength: 20, value: f.phone, 'aria-describedby': 'phone-hint' });
  const note = h('textarea', { class: 'textarea', id: 'note', maxlength: 1000, dir: 'auto', style: 'min-height:76px' });
  note.value = f.note;
  name.addEventListener('input', () => { f.name = name.value; setFieldError(name, null); save(); });
  phone.addEventListener('input', () => { f.phone = phone.value; setFieldError(phone, null); save(); });
  note.addEventListener('input', () => { f.note = note.value; save(); });
  refs.name = name; refs.phone = phone;

  const sumLine = h('div', { class: 'line' });
  const sumNote = h('p', { class: 'hint', style: 'margin:-6px 0 10px' });
  function updateSum() {
    const pr = priceOf(p, f);
    if (!pr) { mount(sumLine, h('span', null, t('Price')), h('b', null, t('The shop will tell you'))); sumNote.textContent = ''; return; }
    mount(sumLine, h('span', null, p.priceFrom ? t('Starting price') : t('Price')), h('b', { class: 'num' }, money(pr.total)));
    sumNote.textContent = s.advancePercent > 0 ? t('You pay {pct}% advance by UPI after the shop accepts.', { pct: s.advancePercent }) : t('You pay after the shop accepts.');
  }
  updateSum();
  const nextBtn = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, t('Check and send'));
  const restored = draft && !old && (draft.name || draft.request || Object.keys(draft.choices || {}).length);
  const form = h('form', { novalidate: true },
    restored ? h('p', { class: 'note note-info', style: 'margin-bottom:14px' }, icon('info'), h('span', null, t('We kept what you typed last time.')), ' ',
      h('button', { class: 'btn btn-ghost', type: 'button', style: 'min-height:32px;padding:2px 8px', onclick: () => { dropDraft(p); current = null; formView(p); } }, t('Start again'))) : null,
    h('section', { class: 'card form-step' }, h('h2', null, h('span', { class: 'n' }, '1'), p ? t('Your choices') : t('Describe your order')), step1, qtyBlock),
    h('section', { class: 'card form-step' }, h('h2', null, h('span', { class: 'n' }, '2'), t('When do you need it?')), dateBox),
    h('section', { class: 'card form-step' }, h('h2', null, h('span', { class: 'n' }, '3'), t('Delivery or pickup')), fulBlock, addrField,
      s.deliveryNote ? h('p', { class: 'hint' }, s.deliveryNote) : null),
    h('section', { class: 'card form-step' }, h('h2', null, h('span', { class: 'n' }, '4'), t('Your details')),
      h('div', { class: 'field' }, h('label', { for: 'name' }, t('Your name')), name),
      h('div', { class: 'field' }, h('label', { for: 'phone' }, t('Mobile number')), phone, h('p', { class: 'hint', id: 'phone-hint' }, t('The shop uses this to reach you. Only the shop sees it.'))),
      h('div', { class: 'field' }, h('label', { for: 'note' }, t('Anything else for the shop?'), h('span', { class: 'opt' }, ` (${t('optional')})`)), note)),
    h('div', { class: 'sum' }, sumLine, sumNote, nextBtn));

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    clearErrors(form);
    const errs = [];
    const need = (el, msg) => { setFieldError(el, msg); errs.push(el); };
    if (p) {
      for (const o of p.options) {
        const v = f.choices[o.id];
        if (o.type === 'choice' && o.required && (v === undefined || v === '')) need(refs[o.id], t('Please choose one.'));
        if (o.type === 'text') {
          const n = letters(String(v || '').trim());
          if (o.required && !n) need(refs[o.id], t('Please type the text to print.'));
          else if (n > o.max) need(refs[o.id], t('Too long. Use up to {max} letters.', { max: o.max }));
        }
        if (o.type === 'note' && o.required && !String(v || '').trim()) need(refs[o.id], t('This is required.'));
        if (o.type === 'photo') {
          const pk = refs[o.id];
          if (pk.pending()) need(pk.el.firstChild, t('Please wait for the photo to finish uploading.'));
          else if (pk.failed()) need(pk.el.firstChild, t('A photo did not upload. Tap it to try again, or remove it.'));
          else if (o.required && !pk.ids().length) need(pk.el.firstChild, t('Please add a photo.'));
        }
      }
    } else {
      if (letters(f.request.trim()) < 10) need(refs.request, t('Please describe what you want in a few words.'));
      if (refs.photos.pending()) need(refs.photos.el.firstChild, t('Please wait for the photo to finish uploading.'));
    }
    if (!f.date) {
      const otherOn = refs.date.querySelector('input[value="other"]:checked');
      need(otherOn ? refs.date.querySelector('#date-other') : refs.date.querySelector('.chips-pick') || refs.date, t('Please choose a date.'));
    }
    if (!f.fulfilment) need(refs.fulfilment, t('Please choose delivery or pickup.'));
    if (f.fulfilment === 'delivery' && !f.address.trim()) need(refs.address, t('Please enter the delivery address.'));
    if (!f.name.trim()) need(refs.name, t('Please enter your name.'));
    const digits = f.phone.replace(/[^\d+]/g, '');
    if (!digits) need(refs.phone, t('Please enter a mobile number.'));
    else if (!/^(\+\d{8,15}|0?[6-9]\d{9}|91[6-9]\d{9})$/.test(digits.replace(/^\+91(?=[6-9]\d{9}$)/, ''))) need(refs.phone, t('Enter a 10-digit mobile number, or a number with + and the country code.'));
    if (errs.length) {
      const first = errs[0];
      (first.querySelector ? first.querySelector('input,textarea,button') || first : first).focus();
      first.scrollIntoView({ block: 'center', behavior: 'smooth' });
      toast(t('Please check the marked fields.'), 'bad');
      return;
    }
    reviewView(p, f, refs);
  });

  const head = p
    ? h('div', { class: 'form-head' },
      h('div', { class: 'ph' }, p.photo ? h('img', { src: p.photo, alt: '' }) : null),
      h('div', null, h('h1', null, p.name), h('p', { class: 'muted num' }, p.priceFrom ? t('From {price}', { price: money(p.price) }) : money(p.price)),
        p.description ? h('p', { class: 'small muted wrap-any', style: 'margin-top:4px' }, p.description) : null))
    : h('div', { style: 'margin:10px 0 18px' }, h('h1', null, t('Ask for a custom order')), h('p', { class: 'muted' }, t('Tell the shop what you want. They will reply with a price before you pay anything.')));
  mount(main,
    h('button', { class: 'btn btn-ghost', type: 'button', style: 'margin-top:6px', onclick: () => go({}) }, icon('back'), t('All products')),
    head, form);
  document.title = `${p ? p.name : t('Custom order')} | ${s.name}`;
}

// ---------- Review and send ----------
function reviewView(p, f, refs) {
  view = 'review';
  const s = S.shop;
  if (!f.idem) { f.idem = newKey(); saveDraft(p, f); }
  const pr = priceOf(p, f);
  const rows = [];
  const exactBoxes = [];
  if (p) {
    for (const o of p.options) {
      const v = f.choices[o.id];
      if (o.type === 'choice' && v !== undefined && v !== '') {
        const c = o.choices[Number(v)];
        rows.push([o.label, `${c.label}${c.extra ? ` (+${money(c.extra)})` : ''}`]);
      }
      if (o.type === 'text' && String(v || '').trim()) exactBoxes.push(h('div', { class: 'exact', style: 'margin-bottom:10px' },
        h('span', { class: 'small muted' }, o.label), h('span', { class: 'words', dir: 'auto' }, String(v).trim())));
      if (o.type === 'note' && String(v || '').trim()) rows.push([o.label, String(v).trim()]);
      if (o.type === 'photo' && (f.photos[o.id] || []).length) rows.push([o.label, t('Photos added: {n}', { n: f.photos[o.id].length })]);
    }
    if (p.maxQty > 1) rows.push([t('How many?'), String(f.qty)]);
  } else {
    rows.push([t('What would you like?'), f.request.trim()]);
    if (f.budget) rows.push([t('Your budget'), money(f.budget)]);
    if (f.customPhotos.length) rows.push([t('Photos for reference'), t('Photos added: {n}', { n: f.customPhotos.length })]);
  }
  rows.push([t('Needed by'), fmtDate(f.date, { year: true })]);
  rows.push([t('Delivery or pickup'), f.fulfilment === 'delivery' ? t('Delivery') : t('I will pick it up')]);
  if (f.fulfilment === 'delivery') rows.push([t('Delivery address'), f.address.trim()]);
  rows.push([t('Your name'), f.name.trim()]);
  rows.push([t('Mobile number'), f.phone.trim()]);
  if (f.note.trim()) rows.push([t('Note'), f.note.trim()]);

  const spell = exactBoxes.length ? h('input', { type: 'checkbox', id: 'spell' }) : null;
  const agree = s.policies ? h('input', { type: 'checkbox', id: 'agree' }) : null;
  const sendBtn = h('button', { class: 'btn btn-primary btn-block', type: 'button' }, t('Send order'));
  const errBox = h('div', { 'aria-live': 'assertive' });

  async function send() {
    mount(errBox);
    if (spell && !spell.checked) { mount(errBox, h('p', { class: 'note note-bad', role: 'alert' }, icon('alert'), h('span', null, t('Please check the spelling and tick the box.')))); spell.focus(); return; }
    if (agree && !agree.checked) { mount(errBox, h('p', { class: 'note note-bad', role: 'alert' }, icon('alert'), h('span', null, t('Please read the shop policies and tick the box.')))); agree.focus(); return; }
    busy(sendBtn, true, t('Sending'));
    const body = {
      kind: p ? 'product' : 'custom', productId: p ? p.id : undefined, quantity: f.qty, date: f.date, fulfilment: f.fulfilment,
      address: f.address, name: f.name, phone: f.phone, note: f.note, idem: f.idem, startedAt: f.startedAt, website: '',
      request: f.request, budget: f.budget, photos: f.customPhotos.map((x) => x.id),
    };
    if (p) {
      body.choices = {};
      for (const o of p.options) {
        if (o.type === 'photo') body.choices[o.id] = (f.photos[o.id] || []).map((x) => x.id);
        else if (f.choices[o.id] !== undefined && f.choices[o.id] !== '') body.choices[o.id] = f.choices[o.id];
      }
    }
    try {
      const r = await api('POST', `/shops/${slug}/orders`, body);
      dropDraft(p);
      doneView(r.order);
    } catch (err) {
      busy(sendBtn, false);
      if (['date_full', 'date_closed', 'date_too_soon'].includes(err.code)) {
        current.dates = null;
        f.date = '';
        saveDraft(p, f);
        formView(p, true, errorText(err));
        toast(errorText(err), 'bad');
        return;
      }
      if (err.code === 'invalid' || err.code === 'product_gone') {
        mount(errBox, h('p', { class: 'note note-bad', role: 'alert' }, icon('alert'), h('span', null, errorText(err)), ' ',
          h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => formView(p, true) }, t('Change my order'))));
        return;
      }
      const offline = err.code === 'offline' || err.code === 'network' || err.code === 'timeout';
      mount(errBox, h('p', { class: `note ${offline ? 'note-warn' : 'note-bad'}`, role: 'alert' }, icon(offline ? 'wifi' : 'alert'),
        h('span', null, offline ? t('Your order is not sent yet. It is saved on this phone. Press Send order again when you are online.') : errorText(err))));
      if (offline) window.addEventListener('online', () => { if (view === 'review') send(); }, { once: true });
    }
  }
  sendBtn.addEventListener('click', send);

  mount(main,
    h('button', { class: 'btn btn-ghost', type: 'button', style: 'margin-top:6px', onclick: () => formView(p, true) }, icon('back'), t('Change something')),
    h('h1', { style: 'margin:8px 0 14px' }, t('Check your order')),
    h('section', { class: 'card' },
      h('h2', null, p ? p.name : t('Custom order')),
      exactBoxes.length ? [h('p', { class: 'small muted', style: 'margin-bottom:8px' }, t('This text is printed exactly as shown. Please check every letter.')), exactBoxes,
        h('label', { class: 'check', for: 'spell' }, spell, h('span', null, t('The spelling is correct')))] : null,
      h('dl', { class: 'rows', style: 'margin:0' }, rows.map(([k, v]) => h('div', null, h('dt', null, k), h('dd', { dir: 'auto' }, v))))),
    h('section', { class: 'card' },
      h('h2', null, t('Price')),
      pr ? h('dl', { class: 'rows', style: 'margin:0' },
        p.maxQty > 1 && f.qty > 1 ? h('div', null, h('dt', null, t('{price} each', { price: money(pr.unit) })), h('dd', { class: 'num' }, `× ${f.qty}`)) : null,
        h('div', null, h('dt', null, p.priceFrom ? t('Starting price') : t('Total')), h('dd', { class: 'num total' }, money(pr.total))),
        s.advancePercent > 0 ? h('div', null, h('dt', null, t('Advance after the shop accepts ({pct}%)', { pct: s.advancePercent })), h('dd', { class: 'num' }, money(Math.ceil((pr.total * s.advancePercent) / 100)))) : null)
        : h('p', { class: 'muted' }, t('The shop will look at your request and tell you the price. You pay nothing now.')),
      pr ? h('p', { class: 'hint', style: 'margin-top:8px' }, t('The shop confirms the final price when they accept your order. You pay nothing now.')) : null),
    s.policies ? h('section', { class: 'card' }, h('h2', null, t('Shop policies')), h('p', { class: 'muted wrap-any', style: 'white-space:pre-line' }, s.policies),
      h('label', { class: 'check', for: 'agree', style: 'margin-top:8px' }, agree, h('span', null, t('I have read the shop policies')))) : null,
    h('div', { style: 'margin:16px 0' }, errBox, sendBtn));
  main.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function doneView(order) {
  view = 'done';
  const url = `${location.origin}/o/${order.token}`;
  try { const list = JSON.parse(localStorage.getItem('bw_orders') || '[]'); list.unshift({ url, shop: S.shop.name, number: order.number, at: Date.now() }); localStorage.setItem('bw_orders', JSON.stringify(list.slice(0, 20))); } catch { /* ignore */ }
  mount(main, h('div', { class: 'narrow', style: 'margin:20px auto 0' }, h('section', { class: 'card' },
    h('div', { class: 'done-mark' }, icon('check')),
    h('h1', null, t('Order #{n} is sent', { n: order.number })),
    h('p', { class: 'muted', style: 'margin-top:6px' }, t('{shop} has your order.', { shop: S.shop.name })),
    h('h2', { style: 'margin-top:20px;font-size:var(--t-lg)' }, t('What happens next')),
    h('ol', { class: 'next-steps' },
      h('li', null, t('The shop checks your order and confirms the price.')),
      S.shop.advancePercent > 0 ? h('li', null, t('You pay the advance by UPI on your order page.')) : null,
      h('li', null, t('If there is a design, you approve it on your order page.')),
      h('li', null, t('You can see every step on your order page.'))),
    h('p', { class: 'label', style: 'font-weight:700;margin:16px 0 6px' }, t('Your order page')),
    h('div', { class: 'link-box' }, h('code', null, url)),
    h('p', { class: 'hint', style: 'margin:6px 0 14px' }, t('Save this link. Anyone with it can see this order.')),
    h('div', { class: 'row-btns' },
      h('a', { class: 'btn btn-primary', href: url }, icon('eye'), t('Open my order page')),
      h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => copyText(url) }, icon('copy'), t('Copy link')),
      h('a', { class: 'btn wa', href: waLink('', `${t('My order #{n} with {shop}', { n: order.number, shop: S.shop.name })}: ${url}`), target: '_blank', rel: 'noopener' }, icon('chat'), t('Send to myself on WhatsApp'))),
    h('button', { class: 'btn btn-ghost', type: 'button', style: 'margin-top:12px', onclick: () => go({}) }, icon('back'), t('Back to the shop')))));
  main.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

load();
