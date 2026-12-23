// Calendar, products, shop settings and sharing.
import {
  h, mount, icon, t, api, errorText, busy, money, fmtDate, fmtTime, toast, dialog, confirmBox, setFieldError, clearErrors,
  copyText, langPicker, setLang, getLang, $, waLink, daysFrom,
} from './core.js?v=1';
import { photoPicker } from './photos.js?v=1';
import { app, isDemo, shop, shopUrl, go, refreshCounts, pageHead, backLink, errorBlock, loading, setFlag } from './app-core.js?v=1';

const DOW = () => [t('Sun'), t('Mon'), t('Tue'), t('Wed'), t('Thu'), t('Fri'), t('Sat')];
const addDays = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const dow = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();

// ---------- Calendar ----------
export async function calendarView() {
  const view = $('#view');
  document.title = `${t('Calendar')} | Banwao`;
  const today = app.me.today;
  const monday = addDays(today, -((dow(today) + 6) % 7));
  const S = shop();
  const offNames = DOW().filter((_, i) => !(S.workDays & (1 << i)));
  mount(view, pageHead(t('Calendar'), t('See how full each day is. Close a day for a holiday or a festival rush.'),
    h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => blockRange() }, icon('lock'), t('Close several days'))), loading(2));
  let data;
  const load = async () => {
    try { data = await api('GET', `/calendar?from=${monday}&days=42`); draw(); } catch (err) { mount(view, pageHead(t('Calendar')), errorBlock(err, load)); }
  };
  function draw() {
    const grid = h('div', { class: 'cal', role: 'grid', 'aria-label': t('Next 6 weeks') });
    const order = [1, 2, 3, 4, 5, 6, 0];
    for (const i of order) grid.append(h('div', { class: 'dow', role: 'columnheader' }, DOW()[i]));
    for (const d of data.days) {
      const past = d.d < today;
      const label = d.state === 'blocked' ? t('Closed') : d.state === 'off' ? t('Day off') : d.state === 'full' ? t('Full') : `${d.booked}/${data.ordersPerDay}`;
      const b = h('button', { type: 'button', class: `${d.state} ${past ? 'past' : ''} ${d.d === today ? 'today' : ''}`, role: 'gridcell',
        'aria-label': `${fmtDate(d.d)}: ${d.state === 'open' ? t('{n} of {m} booked', { n: d.booked, m: data.ordersPerDay }) : label}` },
        h('span', { class: 'd' }, String(Number(d.d.slice(8)))), h('span', { class: 's' }, label));
      b.addEventListener('click', () => dayDialog(d));
      grid.append(b);
    }
    const first = data.days[0].d;
    const last = data.days[data.days.length - 1].d;
    mount(view,
      pageHead(t('Calendar'), t('See how full each day is. Close a day for a holiday or a festival rush.'),
        h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => blockRange() }, icon('lock'), t('Close several days'))),
      h('p', { class: 'note note-info', style: 'margin-bottom:12px' }, icon('info'), h('span', null,
        t('Daily limit: {n} orders.', { n: S.ordersPerDay }), ' ', offNames.length ? t('Days off: {days}.', { days: offNames.join(', ') }) : t('No weekly day off.'), ' ',
        h('a', { href: '/app/settings#dates', 'data-nav': '' }, t('Change')))),
      h('p', { class: 'month' }, t('{from} to {to}', { from: fmtDate(first, { weekday: false }), to: fmtDate(last, { weekday: false, year: true }) })),
      grid,
      h('div', { class: 'legend' },
        h('span', null, h('i', { style: 'background:#fff' }), t('Has space')),
        h('span', null, h('i', { style: 'background:var(--brand-soft);border-color:#efc1b4' }), t('Full')),
        h('span', null, h('i', { style: 'background:#efe6db' }), t('Day off')),
        h('span', null, h('i', { style: 'background:#2c2420;border-color:#2c2420' }), t('Closed by you'))),
      h('p', { class: 'hint' }, t('Customers can only pick days that have space. You can still add orders on any day yourself.')));
  }
  function dayDialog(d) {
    const past = d.d < today;
    const toggle = h('button', { class: `btn ${d.state === 'blocked' ? 'btn-primary' : 'btn-secondary'}`, type: 'button' }, d.state === 'blocked' ? t('Open this day again') : t('Close this day'));
    toggle.addEventListener('click', async () => {
      busy(toggle, true);
      try {
        await api('POST', d.state === 'blocked' ? '/calendar/open' : '/calendar/block', { from: d.d });
        toast(d.state === 'blocked' ? t('Day opened') : t('Day closed'), 'ok');
        dlg.close();
        load();
      } catch (err) { busy(toggle, false); toast(errorText(err), 'bad'); }
    });
    const dlg = dialog({
      title: fmtDate(d.d, { year: true }),
      body: h('div', null,
        h('p', { style: 'margin-bottom:12px' }, d.state === 'off' ? t('This is your weekly day off.') : d.state === 'blocked' ? t('You closed this day. Customers cannot pick it.') : t('{n} of {m} orders booked.', { n: d.booked, m: data.ordersPerDay })),
        d.orders.length ? h('div', { class: 'list' }, d.orders.map((o) => h('a', { class: 'slip', href: `/app/orders/${o.id}`, 'data-nav': '', onclick: () => dlg.close() },
          h('div', { class: 'top' }, h('span', { class: 'ono' }, `#${o.number}`)), h('p', { class: 'title', style: 'font-size:var(--t-md)' }, o.title || t('Custom order')), h('p', { class: 'who' }, o.name)))) : h('p', { class: 'muted' }, t('No orders on this day.'))),
      actions: past || d.state === 'off' ? [h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => dlg.close() }, t('Close'))] : [toggle],
    });
  }
  function blockRange() {
    const from = h('input', { class: 'input', type: 'date', id: 'b-from', min: today, value: today, style: 'max-width:220px' });
    const to = h('input', { class: 'input', type: 'date', id: 'b-to', min: today, value: today, style: 'max-width:220px' });
    const btn = h('button', { class: 'btn btn-primary', type: 'button' }, t('Close these days'));
    const dlg = dialog({ title: t('Close several days'), body: h('div', null,
      h('div', { class: 'field' }, h('label', { for: 'b-from' }, t('From')), from), h('div', { class: 'field' }, h('label', { for: 'b-to' }, t('To')), to),
      h('p', { class: 'hint' }, t('Orders you already have on these days stay. Customers cannot pick these days.'))),
    actions: [h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => dlg.close() }, t('Cancel')), btn] });
    btn.addEventListener('click', async () => {
      clearErrors(dlg.el);
      if (!from.value || !to.value) { setFieldError(from.value ? to : from, t('Please choose a date.')); return; }
      if (to.value < from.value) { setFieldError(to, t('The end date must be on or after the start date.')); return; }
      if (daysFrom(from.value, to.value) > 92) { setFieldError(to, t('Close at most 93 days at a time.')); return; }
      busy(btn, true);
      try { await api('POST', '/calendar/block', { from: from.value, to: to.value }); toast(t('Days closed'), 'ok'); dlg.close(); load(); }
      catch (err) { busy(btn, false); toast(errorText(err), 'bad'); }
    });
  }
  load();
}

// ---------- Products ----------
export async function productsView() {
  const view = $('#view');
  document.title = `${t('Products')} | Banwao`;
  const addBtn = () => h('a', { class: 'btn btn-primary', href: '/app/products/new', 'data-nav': '' }, icon('plus'), t('Add product'));
  mount(view, pageHead(t('Products'), t('What customers can order from your page.'), addBtn()), loading(3));
  let list;
  const load = async () => {
    try { list = (await api('GET', '/products')).products; draw(); } catch (err) { mount(view, pageHead(t('Products')), errorBlock(err, load)); }
  };
  function draw() {
    if (!list.length) {
      mount(view, pageHead(t('Products'), t('What customers can order from your page.'), addBtn()),
        h('div', { class: 'empty' }, icon('box'), h('h2', null, t('No products yet')), h('p', null, t('Add what you make, with sizes, colours, the text to print and photo uploads.')), addBtn()));
      return;
    }
    const move = async (i, dir) => {
      const j = i + dir;
      if (j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      draw();
      try { await api('POST', '/products/reorder', { ids: list.map((p) => p.id) }); } catch (err) { toast(errorText(err), 'bad'); load(); }
    };
    mount(view, pageHead(t('Products'), t('What customers can order from your page.'), addBtn()),
      h('div', { class: 'list' }, list.map((p, i) => h('div', { class: 'card prow' },
        h('div', { class: 'ph' }, p.photo ? h('img', { src: p.photo, alt: '', loading: 'lazy' }) : icon('image')),
        h('div', { style: 'min-width:0' },
          h('p', { class: 'nm' }, p.name),
          h('p', { class: 'meta num' }, `${p.priceFrom ? t('From {price}', { price: money(p.price) }) : money(p.price)} · ${t('Needs {n} days', { n: p.leadDays ?? shop().leadDays })}`),
          p.active ? null : h('span', { class: 'badge', style: 'margin-top:4px' }, t('Hidden'))),
        h('div', { class: 'tools' },
          h('button', { class: 'btn btn-ghost', type: 'button', 'aria-label': t('Move {name} up', { name: p.name }), disabled: i === 0, onclick: () => move(i, -1) }, icon('up')),
          h('button', { class: 'btn btn-ghost', type: 'button', 'aria-label': t('Move {name} down', { name: p.name }), disabled: i === list.length - 1, onclick: () => move(i, 1) }, icon('down')),
          h('a', { class: 'btn btn-secondary', href: `/app/products/${p.id}`, 'data-nav': '', 'aria-label': t('Edit {name}', { name: p.name }) }, icon('edit')))))),
      h('p', { class: 'hint', style: 'margin-top:12px' }, t('Use the arrows to change the order on your page.')));
  }
  load();
}

const OPTION_KINDS = () => ({ choice: t('Choice list'), text: t('Text to print'), photo: t('Photo from customer'), note: t('Note from customer') });

export async function productEdit(id) {
  const view = $('#view');
  document.title = `${id ? t('Edit product') : t('Add product')} | Banwao`;
  mount(view, backLink('/app/products', t('Products')), loading(2));
  let p = { name: '', description: '', price: '', priceFrom: false, leadDays: '', maxQty: 10, options: [], active: true, photoId: null, photo: null };
  if (id) {
    try {
      const all = (await api('GET', '/products')).products;
      const found = all.find((x) => x.id === id);
      if (!found) { mount(view, backLink('/app/products', t('Products')), h('div', { class: 'empty' }, h('h2', null, t('This product was not found')))); return; }
      p = { ...found, leadDays: found.leadDays ?? '', price: String(found.price) };
    } catch (err) { mount(view, backLink('/app/products', t('Products')), errorBlock(err, () => productEdit(id))); return; }
  }
  const opts = JSON.parse(JSON.stringify(p.options || []));
  const name = h('input', { class: 'input', id: 'p-name', value: p.name, maxlength: 80, dir: 'auto' });
  const desc = h('textarea', { class: 'textarea', id: 'p-desc', maxlength: 500, dir: 'auto', style: 'min-height:80px' }); desc.value = p.description;
  const price = h('input', { class: 'input num', id: 'p-price', inputmode: 'numeric', value: p.price });
  price.addEventListener('input', () => { price.value = price.value.replace(/\D/g, '').slice(0, 7); });
  const from = h('input', { type: 'checkbox', id: 'p-from', checked: p.priceFrom });
  const lead = h('input', { class: 'input num', id: 'p-lead', inputmode: 'numeric', value: String(p.leadDays), placeholder: String(shop().leadDays), style: 'max-width:140px' });
  lead.addEventListener('input', () => { lead.value = lead.value.replace(/\D/g, '').slice(0, 3); });
  const maxQty = h('input', { class: 'input num', id: 'p-max', inputmode: 'numeric', value: String(p.maxQty), style: 'max-width:140px' });
  maxQty.addEventListener('input', () => { maxQty.value = maxQty.value.replace(/\D/g, '').slice(0, 3); });
  const active = h('input', { type: 'checkbox', id: 'p-active', checked: p.active });
  let photoId = p.photoId;
  const picker = photoPicker({
    max: 1, label: t('Product photo'), initial: p.photo ? [{ id: p.photoId, url: p.photo }] : [],
    upload: (payload) => api('POST', '/uploads', { ...payload, purpose: 'product' }).then((r) => r.file),
    onChange: (ids) => { photoId = ids[0] || null; },
  });
  const optBox = h('div');

  function drawOpts() {
    mount(optBox, opts.map((o, i) => {
      const label = h('input', { class: 'input', value: o.label || '', maxlength: 40, 'aria-label': t('Option name'), dir: 'auto' });
      label.addEventListener('input', () => { o.label = label.value; });
      const req = h('input', { type: 'checkbox', checked: Boolean(o.required) });
      req.addEventListener('change', () => { o.required = req.checked; });
      let detail = null;
      if (o.type === 'choice') {
        o.choices = o.choices && o.choices.length ? o.choices : [{ label: '', extra: 0 }, { label: '', extra: 0 }];
        detail = h('div', null,
          h('div', { class: 'choice-row small muted', 'aria-hidden': 'true' }, h('span', null, t('Choice')), h('span', null, t('Extra price')), h('span')),
          o.choices.map((c, j) => {
            const cl = h('input', { class: 'input', value: c.label, maxlength: 50, 'aria-label': t('Choice {n}', { n: j + 1 }), dir: 'auto' });
            cl.addEventListener('input', () => { c.label = cl.value; });
            const ce = h('input', { class: 'input num', value: c.extra ? String(c.extra) : '', inputmode: 'numeric', placeholder: '0', 'aria-label': t('Extra price for choice {n}', { n: j + 1 }) });
            ce.addEventListener('input', () => { ce.value = ce.value.replace(/\D/g, '').slice(0, 7); c.extra = Number(ce.value || 0); });
            const rm = h('button', { class: 'btn btn-ghost btn-icon', type: 'button', 'aria-label': t('Remove choice {n}', { n: j + 1 }), disabled: o.choices.length <= 2 }, icon('x'));
            rm.addEventListener('click', () => { o.choices.splice(j, 1); drawOpts(); });
            return h('div', { class: 'choice-row' }, cl, h('div', { class: 'prefix' }, h('span', null, '+₹'), ce), rm);
          }),
          o.choices.length < 20 ? h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => { o.choices.push({ label: '', extra: 0 }); drawOpts(); } }, icon('plus'), t('Add a choice')) : null);
      } else {
        const max = h('input', { class: 'input num', value: String(o.max || (o.type === 'text' ? 40 : o.type === 'photo' ? 1 : 300)), inputmode: 'numeric', style: 'max-width:120px', 'aria-label': o.type === 'photo' ? t('Most photos') : t('Most letters') });
        max.addEventListener('input', () => { max.value = max.value.replace(/\D/g, '').slice(0, 4); o.max = Number(max.value || 0); });
        detail = h('div', { class: 'field', style: 'margin:0' }, h('span', { class: 'label', style: 'font-weight:600' }, o.type === 'photo' ? t('Most photos (1 to 3)') : t('Most letters')), max);
      }
      const up = h('button', { class: 'btn btn-ghost btn-icon', type: 'button', 'aria-label': t('Move up'), disabled: i === 0, onclick: () => { [opts[i - 1], opts[i]] = [opts[i], opts[i - 1]]; drawOpts(); } }, icon('up'));
      const down = h('button', { class: 'btn btn-ghost btn-icon', type: 'button', 'aria-label': t('Move down'), disabled: i === opts.length - 1, onclick: () => { [opts[i + 1], opts[i]] = [opts[i], opts[i + 1]]; drawOpts(); } }, icon('down'));
      const rm = h('button', { class: 'btn btn-danger', type: 'button', onclick: () => { opts.splice(i, 1); drawOpts(); } }, icon('trash'), t('Remove'));
      return h('div', { class: 'opt-card' },
        h('div', { class: 'opt-head' }, h('span', { class: 'badge plain' }, OPTION_KINDS()[o.type]), h('span', { style: 'display:flex;gap:4px' }, up, down)),
        h('div', { class: 'field' }, h('span', { class: 'label', style: 'font-weight:600' }, t('Question for the customer')), label),
        detail,
        h('label', { class: 'check' }, req, h('span', null, t('Customer must answer this'))),
        rm);
    }));
  }
  drawOpts();
  const addOpt = (type, labelText) => {
    if (opts.length >= 12) { toast(t('You can add up to {max}.', { max: 12 }), 'bad'); return; }
    opts.push(type === 'choice' ? { type, label: labelText, required: true, choices: [{ label: '', extra: 0 }, { label: '', extra: 0 }] } : { type, label: labelText, required: type !== 'note', max: type === 'text' ? 30 : type === 'photo' ? 1 : 300 });
    drawOpts();
    const cards = optBox.querySelectorAll('.opt-card');
    const lastCard = cards[cards.length - 1];
    if (lastCard) { lastCard.scrollIntoView({ block: 'center' }); const f = lastCard.querySelector('input'); if (f) f.focus(); }
  };

  const save = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, t('Save product'));
  const form = h('form', { novalidate: true },
    h('section', { class: 'card' },
      h('div', { class: 'field' }, h('label', { for: 'p-name' }, t('Name')), name),
      h('div', { class: 'field' }, h('label', { for: 'p-desc' }, t('Description'), h('span', { class: 'opt' }, ` (${t('optional')})`)), desc),
      h('fieldset', null, h('legend', { class: 'label' }, t('Photo'), h('span', { class: 'opt' }, ` (${t('optional')})`)), picker.el)),
    h('section', { class: 'card' },
      h('div', { class: 'field' }, h('label', { for: 'p-price' }, t('Price')), h('div', { class: 'prefix', style: 'max-width:260px' }, h('span', null, '₹'), price)),
      h('label', { class: 'check', for: 'p-from' }, from, h('span', null, t('This is a starting price. I confirm the final price for each order.'))),
      h('div', { class: 'field' }, h('label', { for: 'p-lead' }, t('Days needed to make it')), lead, h('p', { class: 'hint' }, t('Leave empty to use your usual {n} days.', { n: shop().leadDays }))),
      h('div', { class: 'field' }, h('label', { for: 'p-max' }, t('Most a customer can order at once')), maxQty)),
    h('section', { class: 'card' },
      h('h2', null, t('Questions for the customer')),
      h('p', { class: 'small muted', style: 'margin-bottom:12px' }, t('Ask for what you need to make it: a size, a colour, the name to print, a photo.')),
      optBox,
      h('div', { class: 'add-opts' },
        h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => addOpt('choice', t('Size')) }, icon('plus'), t('Choice list')),
        h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => addOpt('text', t('Name to print')) }, icon('plus'), t('Text to print')),
        h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => addOpt('photo', t('Your photo')) }, icon('plus'), t('Photo from customer')),
        h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => addOpt('note', t('Anything else?')) }, icon('plus'), t('Note from customer')))),
    h('section', { class: 'card' }, h('label', { class: 'check', for: 'p-active' }, active, h('span', null, t('Show this product on my page')))),
    h('div', { class: 'form-error', style: 'margin-top:12px' }),
    h('div', { style: 'margin-top:14px' }, save));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(form);
    mount(form.querySelector('.form-error'));
    if (!name.value.trim()) { setFieldError(name, t('Please enter a name.')); name.focus(); return; }
    if (price.value === '') { setFieldError(price, t('Enter the price in rupees.')); price.focus(); return; }
    if (picker.pending()) { toast(t('Please wait for the photo to finish uploading.'), 'bad'); return; }
    for (const [i, o] of opts.entries()) {
      const card = optBox.children[i];
      if (!String(o.label || '').trim()) { const el = card.querySelector('input'); setFieldError(el, t('Please write the question.')); el.focus(); return; }
      if (o.type === 'choice' && o.choices.some((c) => !c.label.trim())) { const el = [...card.querySelectorAll('.choice-row input')].find((x, k) => k % 2 === 0 && !x.value.trim()); if (el) { setFieldError(el, t('Please fill in every choice, or remove the empty ones.')); el.focus(); } return; }
    }
    busy(save, true, t('Saving'));
    const body = { name: name.value, description: desc.value, price: Number(price.value), priceFrom: from.checked, leadDays: lead.value === '' ? '' : Number(lead.value), maxQty: maxQty.value === '' ? 10 : Number(maxQty.value), options: opts, active: active.checked, photoId };
    try {
      if (id) await api('PUT', `/products/${id}`, body); else await api('POST', '/products', body);
      toast(t('Product saved'), 'ok');
      if (!id) app.me.counts.products += 1;
      go('/app/products');
    } catch (err) {
      busy(save, false);
      mount(form.querySelector('.form-error'), h('p', { class: 'note note-bad', role: 'alert' }, icon('alert'), h('span', null, errorText(err))));
    }
  });
  const del = id ? h('button', { class: 'btn btn-danger', type: 'button', style: 'margin-top:16px' }, icon('trash'), t('Delete product')) : null;
  if (del) {
    del.addEventListener('click', async () => {
      if (!(await confirmBox({ title: t('Delete this product?'), text: t('It is removed from your page. Orders you already have keep their details.'), ok: t('Delete'), danger: true }))) return;
      busy(del, true);
      try { await api('DELETE', `/products/${id}`); toast(t('Product deleted'), 'ok'); app.me.counts.products = Math.max(0, app.me.counts.products - 1); go('/app/products'); }
      catch (err) { busy(del, false); toast(errorText(err), 'bad'); }
    });
  }
  mount(view, backLink('/app/products', t('Products')), pageHead(id ? t('Edit product') : t('Add product')), h('div', { style: 'max-width:760px' }, form, del));
}

// ---------- Settings ----------
export async function settingsView() {
  const view = $('#view');
  document.title = `${t('Settings')} | Banwao`;
  mount(view, pageHead(t('Settings')), loading(2));
  let data;
  try { data = await api('GET', '/shop'); } catch (err) { mount(view, pageHead(t('Settings')), errorBlock(err, settingsView)); return; }
  const S = data.shop;
  const host = location.host;

  function section(id, title, sub, fields, collect, after) {
    const btn = h('button', { class: 'btn btn-primary', type: 'submit' }, t('Save'));
    const form = h('form', { class: 'card', id, novalidate: true }, h('h2', null, title), sub ? h('p', { class: 'small muted', style: 'margin:-6px 0 14px' }, sub) : null, fields, h('div', { class: 'form-error' }), btn);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearErrors(form);
      mount(form.querySelector('.form-error'));
      const body = collect();
      if (!body) return;
      busy(btn, true, t('Saving'));
      try {
        const r = await api('PUT', '/shop', body);
        Object.assign(S, r.shop);
        app.me.shop = { ...app.me.shop, ...r.shop };
        busy(btn, false);
        toast(t('Saved'), 'ok');
        if (after) after(r.shop);
        window.dispatchEvent(new CustomEvent('shopchange'));
      } catch (err) {
        busy(btn, false);
        const el = err.code === 'invalid' && err.field ? form.querySelector(`[data-key="${err.field}"]`) : err.code === 'slug_taken' ? form.querySelector('[data-key="slug"]') : null;
        if (el) { setFieldError(el, errorText(err)); el.focus(); } else mount(form.querySelector('.form-error'), h('p', { class: 'note note-bad', role: 'alert', style: 'margin-bottom:12px' }, icon('alert'), h('span', null, errorText(err))));
      }
    });
    return form;
  }
  const input = (key, value, attrs = {}) => h('input', { class: 'input', id: `s-${key}`, 'data-key': key, value: value ?? '', ...attrs });
  const field = (key, label, el, hint) => h('div', { class: 'field' }, h('label', { for: `s-${key}` }, label), el, hint ? h('p', { class: 'hint' }, hint) : null);
  const numOnly = (el, max = 3) => { el.addEventListener('input', () => { el.value = el.value.replace(/\D/g, '').slice(0, max); }); return el; };

  // Shop page
  const sName = input('name', S.name, { maxlength: 60, dir: 'auto' });
  const sSlug = input('slug', S.slug, { maxlength: 40, autocapitalize: 'off', spellcheck: 'false', disabled: S.isDemo });
  sSlug.addEventListener('input', () => { sSlug.value = sSlug.value.toLowerCase().replace(/[^a-z0-9-]/g, ''); });
  const sAbout = h('textarea', { class: 'textarea', id: 's-about', 'data-key': 'about', maxlength: 300, dir: 'auto' }); sAbout.value = S.about;
  const sCity = input('city', S.city, { maxlength: 60 });
  const sWa = input('whatsapp', S.whatsapp ? `+${S.whatsapp}` : '', { type: 'tel', maxlength: 20, disabled: S.isDemo });
  const sIg = input('instagram', S.instagram, { maxlength: 40, autocapitalize: 'off' });
  const sCustom = h('input', { type: 'checkbox', id: 's-custom', checked: S.customRequests });
  const shopForm = section('page', t('Shop page'), null, [
    field('name', t('Shop name'), sName),
    field('slug', t('Shop link'), h('div', { class: 'prefix' }, h('span', null, `${host}/`), sSlug), S.isDemo ? t('The link cannot be changed in the demo.') : t('If you change it, the old link stops working. Update it in your Instagram bio too.')),
    h('div', { class: 'field' }, h('label', { for: 's-about' }, t('About your shop'), h('span', { class: 'opt' }, ` (${t('optional')})`)), sAbout),
    field('city', t('City or area'), sCity),
    field('whatsapp', t('WhatsApp number for customers'), sWa, S.isDemo ? t('Turned off in the demo.') : t('Shown on your page so customers can message you.')),
    field('instagram', t('Instagram username'), sIg),
    h('label', { class: 'check', for: 's-custom' }, sCustom, h('span', null, t('Let customers ask for custom orders'))),
  ], () => {
    const b = { name: sName.value, about: sAbout.value, city: sCity.value, instagram: sIg.value, customRequests: sCustom.checked };
    if (!S.isDemo) { b.slug = sSlug.value; b.whatsapp = sWa.value; }
    return b;
  });

  // Orders and dates
  const sOpd = numOnly(input('ordersPerDay', String(S.ordersPerDay), { inputmode: 'numeric', style: 'max-width:140px' }));
  const sLead = numOnly(input('leadDays', String(S.leadDays), { inputmode: 'numeric', style: 'max-width:140px' }));
  const sRev = numOnly(input('revisions', String(S.revisions), { inputmode: 'numeric', style: 'max-width:140px' }), 2);
  const dayBoxes = [1, 2, 3, 4, 5, 6, 0].map((i) => {
    const cb = h('input', { type: 'checkbox', checked: Boolean(S.workDays & (1 << i)), 'data-day': String(i) });
    const lab = h('label', { class: S.workDays & (1 << i) ? 'on' : '' }, cb, DOW()[i]);
    cb.addEventListener('change', () => lab.classList.toggle('on', cb.checked));
    return lab;
  });
  const datesForm = section('dates', t('Orders and dates'), null, [
    field('ordersPerDay', t('Most orders you can finish in a day'), sOpd, t('When a day has this many orders, customers cannot pick it.')),
    field('leadDays', t('Usual days needed to make an order'), sLead, t('Each product can have its own number of days.')),
    h('fieldset', null, h('legend', { class: 'label' }, t('Days you work')), h('div', { class: 'toggle-days', 'data-key': 'workDays' }, dayBoxes)),
    field('revisions', t('Design changes included'), sRev, t('How many times a customer can ask for a change to a design.')),
  ], () => {
    let mask = 0;
    for (const lab of dayBoxes) { const cb = lab.querySelector('input'); if (cb.checked) mask |= 1 << Number(cb.dataset.day); }
    if (!mask) { setFieldError(datesForm.querySelector('.toggle-days'), t('Choose at least one working day.')); return null; }
    return { ordersPerDay: Number(sOpd.value), leadDays: Number(sLead.value), revisions: Number(sRev.value), workDays: mask };
  }, () => setFlag('dates'));

  // Delivery
  const sDel = h('input', { type: 'checkbox', id: 's-del', checked: S.offersDelivery });
  const sPick = h('input', { type: 'checkbox', id: 's-pick', checked: S.offersPickup, 'data-key': 'offersPickup' });
  const sNote = input('deliveryNote', S.deliveryNote, { maxlength: 200 });
  const delForm = section('delivery', t('Delivery and pickup'), null, [
    h('label', { class: 'check', for: 's-del' }, sDel, h('span', null, t('I deliver'))),
    h('label', { class: 'check', for: 's-pick' }, sPick, h('span', null, t('Customers can pick up'))),
    field('deliveryNote', t('Delivery note for customers'), sNote, t('For example: delivery in Pune only, courier to other cities.')),
  ], () => {
    if (!sDel.checked && !sPick.checked) { setFieldError(sPick, t('Turn on delivery, pickup or both.')); return null; }
    return { offersDelivery: sDel.checked, offersPickup: sPick.checked, deliveryNote: sNote.value };
  });

  // Payments
  const sUpi = input('upiId', S.upiId, { maxlength: 100, autocapitalize: 'off', spellcheck: 'false', disabled: S.isDemo, placeholder: 'yourname@okaxis' });
  sUpi.dataset.key = 'upi_id';
  const sUpiName = input('upiName', S.upiName, { maxlength: 60 });
  const sAdv = numOnly(input('advancePercent', String(S.advancePercent), { inputmode: 'numeric', style: 'max-width:140px' }));
  const payForm = section('payments', t('Payments'), t('Customers pay you directly by UPI. Banwao never holds money.'), [
    field('upiId', t('Your UPI ID'), sUpi, S.isDemo ? t('Turned off in the demo, so nobody pays by mistake.') : t('Find it in your UPI app under your profile. It looks like name@bank.')),
    field('upiName', t('Name shown when paying'), sUpiName),
    field('advancePercent', t('Usual advance (percent of the price)'), sAdv, t('You can change it for each order when you accept it. Use 0 for no advance.')),
  ], () => {
    const b = { upiName: sUpiName.value, advancePercent: Number(sAdv.value || 0) };
    if (!S.isDemo) b.upiId = sUpi.value;
    return b;
  });

  // Policies
  const sPol = h('textarea', { class: 'textarea', id: 's-policies', 'data-key': 'policies', maxlength: 2000, style: 'min-height:140px', dir: 'auto' }); sPol.value = S.policies;
  const polForm = section('policies', t('Your policies'), t('Customers read and accept these before ordering.'), [
    h('div', { class: 'field' }, h('label', { for: 's-policies', class: 'sr-only' }, t('Your policies')), sPol, h('p', { class: 'hint' }, t('For example: cancellations, delivery, damage in transit, how many changes are included.'))),
  ], () => ({ policies: sPol.value }));

  // Privacy
  const sAuto = h('select', { class: 'select', id: 's-auto', 'data-key': 'autoDeleteDays' },
    [['', t('Never, I delete them myself')], ['7', t('7 days after delivery')], ['30', t('30 days after delivery')], ['90', t('90 days after delivery')]].map(([v, l]) => h('option', { value: v, selected: String(S.autoDeleteDays ?? '') === v }, l)));
  const privForm = section('privacy', t('Customer privacy'), t('Only you can see customer phone numbers and addresses.'), [
    field('auto', t('Delete phone numbers and addresses on their own'), sAuto),
  ], () => ({ autoDeleteDays: sAuto.value === '' ? '' : Number(sAuto.value) }));

  // Language and account
  const langCard = h('section', { class: 'card', id: 'language' }, h('h2', null, t('Language')),
    h('p', { class: 'small muted', style: 'margin-bottom:10px' }, t('Banwao shows in this language on this phone.')),
    langPicker((l) => { api('POST', '/account/lang', { lang: l }).catch(() => {}); }));
  let account;
  if (data.isDemo) {
    account = h('section', { class: 'card', id: 'account' }, h('h2', null, t('This is a demo shop')),
      h('p', { class: 'muted', style: 'margin-bottom:12px' }, t('It is deleted 24 hours after you opened it. Make your own shop to keep your orders.')),
      h('a', { class: 'btn btn-primary', href: '/signup' }, t('Create your free shop')));
  } else {
    const changePw = h('button', { class: 'btn btn-secondary', type: 'button' }, t('Change password'));
    changePw.addEventListener('click', () => {
      const cur = h('input', { class: 'input', type: 'password', id: 'a-cur', autocomplete: 'current-password' });
      const nw = h('input', { class: 'input', type: 'password', id: 'a-new', autocomplete: 'new-password' });
      const b = h('button', { class: 'btn btn-primary', type: 'button' }, t('Save'));
      const d = dialog({ title: t('Change password'), body: h('div', null, h('div', { class: 'field' }, h('label', { for: 'a-cur' }, t('Current password')), cur), h('div', { class: 'field' }, h('label', { for: 'a-new' }, t('New password')), nw, h('p', { class: 'hint' }, t('At least 8 characters.')))),
        actions: [h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => d.close() }, t('Cancel')), b] });
      b.addEventListener('click', async () => {
        clearErrors(d.el);
        if (nw.value.length < 8) { setFieldError(nw, t('Use at least 8 characters.')); return; }
        busy(b, true);
        try { await api('POST', '/account/password', { current: cur.value, password: nw.value }); toast(t('Password changed'), 'ok'); d.close(); }
        catch (err) { busy(b, false); setFieldError(err.code === 'wrong_password' ? cur : nw, errorText(err)); }
      });
      cur.focus();
    });
    const newCode = h('button', { class: 'btn btn-secondary', type: 'button' }, t('Get a new recovery code'));
    newCode.addEventListener('click', () => {
      const pw = h('input', { class: 'input', type: 'password', id: 'a-pw', autocomplete: 'current-password' });
      const b = h('button', { class: 'btn btn-primary', type: 'button' }, t('Show new code'));
      const d = dialog({ title: t('New recovery code'), body: h('div', null, h('p', { class: 'muted', style: 'margin-bottom:12px' }, t('Your old code will stop working.')), h('div', { class: 'field' }, h('label', { for: 'a-pw' }, t('Password')), pw)),
        actions: [h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => d.close() }, t('Cancel')), b] });
      b.addEventListener('click', async () => {
        clearErrors(d.el);
        busy(b, true);
        try {
          const r = await api('POST', '/account/recovery', { password: pw.value });
          mount(d.el.querySelector('.dlg-body'), h('p', { class: 'muted', style: 'margin-bottom:10px' }, t('Save this code somewhere safe. It is shown only once.')),
            h('code', { style: 'display:block;padding:14px;border-radius:10px;background:var(--paper-2);font:700 1.3rem ui-monospace,Consolas,monospace;text-align:center;letter-spacing:.06em;overflow-wrap:anywhere' }, r.recoveryCode),
            h('button', { class: 'btn btn-secondary', type: 'button', style: 'margin-top:10px', onclick: () => copyText(r.recoveryCode) }, icon('copy'), t('Copy')));
          mount(d.foot, h('button', { class: 'btn btn-primary', type: 'button', onclick: () => d.close() }, t('I have saved it')));
        } catch (err) { busy(b, false); setFieldError(pw, errorText(err)); }
      });
      pw.focus();
    });
    const del = h('button', { class: 'btn btn-danger', type: 'button' }, icon('trash'), t('Delete my shop'));
    del.addEventListener('click', () => {
      const pw = h('input', { class: 'input', type: 'password', id: 'x-pw', autocomplete: 'current-password' });
      const cf = h('input', { class: 'input', id: 'x-cf', autocapitalize: 'off', spellcheck: 'false' });
      const b = h('button', { class: 'btn btn-danger-solid', type: 'button' }, t('Delete everything'));
      const d = dialog({ title: t('Delete your shop?'), body: h('div', null,
        h('p', { class: 'note note-bad', style: 'margin-bottom:14px' }, icon('alert'), h('span', null, t('This deletes your shop page, products, orders and photos. It cannot be undone.'))),
        h('div', { class: 'field' }, h('label', { for: 'x-cf' }, t('Type your shop link to confirm: {slug}', { slug: S.slug })), cf),
        h('div', { class: 'field' }, h('label', { for: 'x-pw' }, t('Password')), pw)),
      actions: [h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => d.close() }, t('Keep my shop')), b] });
      b.addEventListener('click', async () => {
        clearErrors(d.el);
        busy(b, true);
        try { await api('POST', '/account/delete', { password: pw.value, confirm: cf.value }); location.replace('/'); }
        catch (err) { busy(b, false); setFieldError(err.code === 'wrong_password' ? pw : cf, errorText(err)); }
      });
      cf.focus();
    });
    account = h('section', { class: 'card', id: 'account' }, h('h2', null, t('Account')),
      h('p', { class: 'muted', style: 'margin-bottom:12px' }, t('Signed in as {email}', { email: data.email })),
      h('div', { class: 'row-btns' }, changePw, newCode),
      h('button', { class: 'btn btn-ghost', type: 'button', style: 'margin-top:10px', onclick: signOut }, icon('out'), t('Sign out')),
      h('div', { style: 'border-top:1px dashed var(--line);margin-top:16px;padding-top:16px' }, del));
  }
  const jump = [['page', t('Shop page')], ['dates', t('Orders and dates')], ['delivery', t('Delivery')], ['payments', t('Payments')], ['policies', t('Policies')], ['privacy', t('Privacy')], ['language', t('Language')], ['account', t('Account')]];
  mount(view, pageHead(t('Settings'), null, h('a', { class: 'btn btn-secondary', href: '/app/share', 'data-nav': '' }, icon('share'), t('Share your link'))),
    h('nav', { class: 'set-nav', 'aria-label': t('Settings sections') }, jump.map(([id, l]) => h('a', { href: `#${id}` }, l))),
    h('div', { class: 'settings-grid' }, shopForm, datesForm, delForm, payForm, polForm, privForm, langCard, account));
  if (location.hash) { const el = document.querySelector(location.hash); if (el) setTimeout(() => el.scrollIntoView({ block: 'start' }), 50); }
}

export async function signOut() {
  try { await api('POST', '/auth/logout', {}); } catch { /* signing out locally anyway */ }
  location.replace(isDemo() ? '/' : '/login');
}

// ---------- Share ----------
export async function shareView() {
  const view = $('#view');
  document.title = `${t('Share your link')} | Banwao`;
  mount(view, pageHead(t('Share your link')), loading(1));
  let r;
  try { r = await api('GET', '/share'); } catch (err) { mount(view, pageHead(t('Share your link')), errorBlock(err, shareView)); return; }
  const qrHolder = h('div', { class: 'qr-box' });
  const tpl = document.createElement('template');
  tpl.innerHTML = r.qr; // drawn by our own server: a path and a label only
  qrHolder.append(tpl.content.firstElementChild);
  const download = () => {
    const a = h('a', { href: URL.createObjectURL(new Blob([r.qr], { type: 'image/svg+xml' })), download: `${shop().slug}-qr.svg` });
    document.body.append(a); a.click(); a.remove(); setFlag('shared');
  };
  const nativeShare = navigator.share ? h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => { navigator.share({ title: shop().name, url: r.url }).then(() => setFlag('shared')).catch(() => {}); } }, icon('share'), t('Share')) : null;
  mount(view,
    pageHead(t('Share your link'), t('Customers order from this page. No app or account needed.')),
    h('section', { class: 'card', style: 'max-width:720px' },
      h('div', { class: 'link-box', style: 'display:flex;gap:8px;align-items:center;padding:12px;border-radius:10px;background:var(--paper-2);margin-bottom:12px' }, h('code', { style: 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:var(--t-md)' }, r.url)),
      h('div', { class: 'row-btns' },
        h('button', { class: 'btn btn-primary', type: 'button', onclick: () => { copyText(r.url); setFlag('shared'); } }, icon('copy'), t('Copy link')),
        h('a', { class: 'btn wa', href: waLink('', t('You can order from {shop} here: {url}', { shop: shop().name, url: r.url })), target: '_blank', rel: 'noopener', onclick: () => setFlag('shared') }, icon('chat'), t('Share on WhatsApp')),
        nativeShare,
        h('a', { class: 'btn btn-ghost', href: `${r.url}?fresh=1`, target: '_blank', rel: 'noopener' }, icon('eye'), t('See my page')))),
    h('section', { class: 'card', style: 'max-width:720px' },
      h('h2', null, t('QR code')),
      h('p', { class: 'small muted', style: 'margin-bottom:12px' }, t('Print it for your stall, packaging or visiting card. It opens your page.')),
      qrHolder,
      h('button', { class: 'btn btn-secondary', type: 'button', style: 'margin-top:12px', onclick: download }, icon('download'), t('Download QR code'))),
    h('section', { class: 'card', style: 'max-width:720px' },
      h('h2', null, t('Where to put it')),
      h('ul', { style: 'margin:0;padding-left:20px;color:var(--ink-2)' },
        h('li', { style: 'margin:6px 0' }, t('Instagram: Edit profile, then Links, then Add external link.')),
        h('li', { style: 'margin:6px 0' }, t('WhatsApp Business: Settings, then Business tools, then Business profile, then Website.')),
        h('li', { style: 'margin:6px 0' }, t('Reply to order messages with your link instead of asking for details one by one.')))));
}

