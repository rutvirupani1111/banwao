// The order board, one order with its next step, and adding an order by hand.
import {
  h, mount, icon, t, api, errorText, busy, money, fmtDate, fmtTime, relDay, daysFrom, phoneShow, copyText, toast,
  dialog, confirmBox, viewImage, setFieldError, clearErrors, letters, $,
} from './core.js?v=1';
import { photoPicker } from './photos.js?v=1';
import { app, isDemo, shop, shopUrl, go, refreshCounts, pageHead, backLink, waButton, callButton, errorBlock, loading, flag, setFlag } from './app-core.js?v=1';

const STAGES = () => [
  ['open', t('All open')], ['new', t('New')], ['advance', t('Waiting for advance')], ['preview', t('Design')], ['approved', t('Approved')],
  ['making', t('Making')], ['dispatched', t('Dispatched')], ['delivered', t('Delivered')], ['cancelled', t('Cancelled')],
];
const STATUS_LABEL = () => ({
  new: t('New'), awaiting_advance: t('Waiting for advance'), confirmed: t('Design to send'), preview_sent: t('Design sent'),
  changes_requested: t('Change asked'), approved: t('Approved'), making: t('Making'), dispatched: t('Dispatched'), delivered: t('Delivered'), cancelled: t('Cancelled'),
});
const OPEN = ['new', 'awaiting_advance', 'confirmed', 'preview_sent', 'changes_requested', 'approved', 'making', 'dispatched'];
export const badge = (o) => h('span', { class: `badge b-${o.stage}` }, o.status === 'dispatched' && o.fulfilment === 'pickup' ? t('Ready for pickup') : STATUS_LABEL()[o.status]);
const advanceFor = (total) => Math.ceil(((total || 0) * shop().advancePercent) / 100);

// ---------- Board ----------
function payHint(o) {
  if (o.claims > 0) return h('span', { class: 'badge b-warn' }, t('Payment to check'));
  if (o.total !== null && o.total !== undefined) {
    if (o.total > 0 && o.paid >= o.total) return h('span', { class: 'badge b-ok plain' }, t('Paid'));
    if (o.advanceDue > 0 && o.paid >= o.advanceDue) return h('span', { class: 'badge b-ok plain' }, t('Advance paid'));
    if (o.status === 'awaiting_advance') return h('span', { class: 'badge b-warn plain' }, t('Advance due'));
  }
  return null;
}

function slip(o, today, currentId) {
  const late = OPEN.includes(o.status) && daysFrom(today, o.dueDate) < 0;
  const amount = o.total ?? o.quotedTotal;
  return h('a', { class: `slip st-${o.stage}`, href: `/app/orders/${o.id}`, 'data-nav': '', 'data-id': o.id, 'aria-current': o.id === currentId ? 'page' : null },
    h('div', { class: 'top' }, h('span', { class: 'ono' }, `#${o.number}`), badge(o)),
    h('p', { class: 'title' }, o.kind === 'custom' ? `${t('Custom')}: ${o.title}` : o.title, o.quantity > 1 ? ` × ${o.quantity}` : ''),
    h('p', { class: 'who' }, o.customerName),
    h('div', { class: 'bottom' },
      h('span', { class: `due ${late ? 'late' : ''}` }, icon('clock'), `${fmtDate(o.dueDate)} · ${relDay(today, o.dueDate)}`),
      h('span', { style: 'display:inline-flex;gap:8px;align-items:center' }, payHint(o), amount !== null && amount !== undefined ? h('span', { class: 'amt' }, money(amount)) : null)));
}

function setupCard() {
  if (isDemo()) {
    return h('section', { class: 'card setup' },
      h('h2', null, t('Try the demo')),
      h('p', { class: 'muted' }, t('This sample shop has orders in every stage. Try these:')),
      h('ol', null,
        h('li', null, h('a', { href: '#', onclick: (e) => { e.preventDefault(); openByNumber(1002); } }, h('span', { class: 'tick' }, '1'), t('Check the payment on order #1002'))),
        h('li', null, h('a', { href: '#', onclick: (e) => { e.preventDefault(); openByNumber(1004); } }, h('span', { class: 'tick' }, '2'), t('Send a new design for order #1004'))),
        h('li', null, h('a', { href: `${shopUrl()}?fresh=1`, target: '_blank', rel: 'noopener' }, h('span', { class: 'tick' }, '3'), t('Open your shop page and place an order as a customer'))),
        h('li', null, h('a', { href: '/app/calendar', 'data-nav': '' }, h('span', { class: 'tick' }, '4'), t('See which days are full in the calendar')))));
  }
  const c = app.me.counts;
  const steps = [
    [t('Add your first product'), c.products > 0, '/app/products/new'],
    [t('Add your UPI ID'), Boolean(shop().upiId), '/app/settings#payments'],
    [t('Set your daily limit and days off'), flag('dates'), '/app/settings#dates'],
    [t('Share your shop link'), flag('shared'), '/app/share'],
  ];
  const done = steps.filter((s) => s[1]).length;
  if (done === steps.length) return null;
  return h('section', { class: 'card setup' },
    h('h2', null, t('Finish setting up your shop')),
    h('p', { class: 'muted small' }, t('{n} of {m} done', { n: done, m: steps.length })),
    h('div', { class: 'progress', 'aria-hidden': 'true' }, h('span', { style: `width:${(done / steps.length) * 100}%` })),
    h('ol', null, steps.map(([label, ok, href]) => h('li', null, ok
      ? h('span', { class: 'done' }, h('span', { class: 'tick' }, icon('check')), label, h('span', { class: 'sr-only' }, t('Done')))
      : h('a', { href, 'data-nav': '' }, h('span', { class: 'tick' }), label, icon('next'))))));
}

async function openByNumber(n) {
  try {
    const r = await api('GET', `/orders?stage=all&q=${n}`);
    const o = r.orders.find((x) => x.number === n);
    if (o) go(`/app/orders/${o.id}`); else toast(t('This order was not found.'), 'bad');
  } catch (err) { toast(errorText(err), 'bad'); }
}

async function fetchList(append) {
  const L = app.list;
  const q = new URLSearchParams({ stage: L.stage });
  if (L.q) q.set('q', L.q);
  if (append && L.next) q.set('cursor', L.next);
  const r = await api('GET', `/orders?${q}`);
  L.items = append ? L.items.concat(r.orders) : r.orders;
  L.next = r.next;
  L.today = r.today;
  L.key = `${L.stage}|${L.q}`;
}

function drawList(pane, openId) {
  const L = app.list;
  const listBox = h('div', { class: 'list', 'aria-live': 'polite' });
  const fill = () => {
    if (!L.items.length) {
      const allEmpty = L.stage === 'open' && !L.q && app.counts && Object.values(app.counts.stages).every((n) => n === 0);
      mount(listBox, allEmpty
        ? h('div', { class: 'empty' }, icon('orders'), h('h2', null, t('No orders yet')), h('p', null, t('Share your shop link. When customers order, their orders show up here.')),
          h('div', { class: 'row-btns' }, h('button', { class: 'btn btn-primary', type: 'button', onclick: () => { copyText(shopUrl()); setFlag('shared'); } }, icon('copy'), t('Copy shop link')),
            h('a', { class: 'btn btn-secondary', href: '/app/share', 'data-nav': '' }, icon('share'), t('More ways to share'))))
        : h('div', { class: 'empty' }, icon('search'), h('h2', null, L.q ? t('No orders match your search') : t('Nothing here right now')), L.q ? h('p', null, t('Try a name, the last digits of a phone number, or an order number.')) : null));
      return;
    }
    mount(listBox, L.items.map((o) => slip(o, L.today, openId)));
    if (L.next) {
      const more = h('button', { class: 'btn btn-secondary btn-block more', type: 'button' }, t('Show more orders'));
      more.addEventListener('click', async () => {
        busy(more, true);
        try { await fetchList(true); fill(); } catch (err) { busy(more, false); toast(errorText(err), 'bad'); }
      });
      listBox.append(more);
    }
  };
  const load = async () => {
    mount(listBox, loading(3));
    try { await fetchList(false); fill(); } catch (err) { mount(listBox, errorBlock(err, load)); }
  };

  const counts = app.counts ? app.counts.stages : {};
  const tabs = h('div', { class: 'tabs', role: 'toolbar', 'aria-label': t('Order stages') }, STAGES().map(([k, label]) => {
    const b = h('button', { type: 'button', 'aria-pressed': String(L.stage === k) }, label, counts[k] !== undefined && k !== 'delivered' && k !== 'cancelled' ? h('span', { class: 'n' }, String(counts[k])) : null);
    b.addEventListener('click', () => {
      if (L.stage === k) return;
      L.stage = k;
      for (const x of tabs.children) x.setAttribute('aria-pressed', String(x === b));
      load();
    });
    return b;
  }));
  const search = h('input', { class: 'input', type: 'search', value: L.q, 'aria-label': t('Search orders'), placeholder: t('Search name, phone or order number'), enterkeyhint: 'search' });
  let timer;
  search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { L.q = search.value.trim(); load(); }, 350); });

  const alerts = [];
  if (app.counts && app.counts.claims > 0) {
    alerts.push(h('a', { href: '#', class: 'note note-warn', onclick: (e) => { e.preventDefault(); L.stage = 'advance'; drawOrders(openId, true); } }, icon('alert'),
      h('span', null, app.counts.claims === 1 ? t('1 payment to check') : t('{n} payments to check', { n: app.counts.claims }))));
  }
  if (app.counts && app.counts.late > 0) {
    alerts.push(h('p', { class: 'note note-bad' }, icon('clock'), h('span', null, app.counts.late === 1 ? t('1 order is past its date') : t('{n} orders are past their date', { n: app.counts.late }))));
  }
  mount(pane,
    pageHead(t('Orders'), null, h('a', { class: 'btn btn-primary', href: '/app/new', 'data-nav': '' }, icon('plus'), t('Add order'))),
    setupCard(),
    alerts.length ? h('div', { class: 'alerts' }, alerts) : null,
    h('div', { class: 'search' }, icon('search'), search),
    tabs,
    listBox);
  if (L.key === `${L.stage}|${L.q}` && L.items.length) fill(); else load();
  const cur = tabs.querySelector('[aria-pressed="true"]');
  if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest', inline: 'center' });
}

export function ordersView(openId) {
  drawOrders(openId, false);
}

function drawOrders(openId, forceList) {
  const view = $('#view');
  let split = view.querySelector('.split');
  if (!split || forceList) {
    split = h('div', { class: 'split' }, h('div', { class: 'list-pane' }), h('div', { class: 'detail-pane', 'aria-live': 'polite' }));
    mount(view, split);
    drawList(split.firstChild, openId);
  } else {
    for (const a of split.querySelectorAll('.slip')) a.setAttribute('aria-current', Number(a.dataset.id) === openId ? 'page' : 'false');
  }
  split.classList.toggle('has-detail', Boolean(openId));
  const pane = split.lastChild;
  if (openId) loadOrder(openId, pane); else mount(pane);
  document.title = `${t('Orders')} | Banwao`;
}

// ---------- One order ----------
async function loadOrder(id, pane) {
  mount(pane, h('div', { 'aria-busy': 'true' }, h('div', { class: 'sk sk-line', style: 'width:50%;height:30px' }), h('div', { class: 'sk', style: 'height:150px;margin:14px 0' }), h('div', { class: 'sk', style: 'height:260px' })));
  try {
    const r = await api('GET', `/orders/${id}`);
    renderOrder(r.order, pane);
  } catch (err) {
    mount(pane, backLink('/app', t('Orders')), err.code === 'not_found'
      ? h('div', { class: 'empty' }, h('h2', null, t('This order was not found')), h('a', { class: 'btn btn-secondary', href: '/app', 'data-nav': '' }, t('Back to orders')))
      : errorBlock(err, () => loadOrder(id, pane)));
  }
}

function updateListItem(o) {
  const L = app.list;
  const i = L.items.findIndex((x) => x.id === o.id);
  if (i >= 0) L.items[i] = { ...L.items[i], ...o };
  const el = document.querySelector(`.slip[data-id="${o.id}"]`);
  if (el && L.today) el.replaceWith(slip(L.items[i] || o, L.today, o.id));
}

const msg = (key, o, extra = {}) => t(key, { name: o.customerName.split(' ')[0], n: o.number, shop: shop().name, url: o.statusUrl, ...extra });

const EV = {
  placed: 'The customer placed the order', created: 'You added this order', accepted: 'You accepted it. Price {total}, advance {advance}', declined: 'You declined it',
  payment_claimed: 'The customer sent payment details: {amount}, UTR ending {utr}', payment_confirmed: 'You confirmed a payment of {amount}',
  payment_rejected: 'You marked a payment as not received', payment_recorded: 'You recorded a payment of {amount}',
  preview_sent: 'You sent design {version}', preview_approved: 'The customer approved design {version}', change_requested: 'The customer asked for a change to design {version}',
  making: 'You started making it', dispatched: 'You marked it as dispatched or ready', delivered: 'You marked it as delivered', cancelled: 'You cancelled it',
  date_changed: 'Date changed from {from} to {to}', price_changed: 'Price changed to {total}, advance {advance}', details_changed: 'You changed the customer details', pii_deleted: 'Phone number and address deleted',
};

function deviceOf(ua) {
  if (!ua) return '';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  const br = /EdgA?\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  return br && os ? t('{browser} on {os}', { browser: br, os }) : br || os;
}

function eventText(e) {
  const d = e.data || {};
  const vars = { ...d, amount: d.amount !== undefined ? money(d.amount) : '', total: d.total !== undefined ? money(d.total) : '', advance: d.advance !== undefined ? money(d.advance) : '', from: d.from ? fmtDate(d.from) : '', to: d.to ? fmtDate(d.to) : '' };
  let s = t(EV[e.type] || e.type, vars);
  if (d.reason) s += `: ${d.reason}`;
  if (d.note && (e.type === 'change_requested' || e.type === 'dispatched')) s += `: "${d.note}"`;
  return s;
}

function exactBox(label, value) {
  return h('div', { class: 'exact', style: 'margin-bottom:12px' },
    h('span', { class: 'small muted' }, label),
    h('span', { class: 'words', dir: 'auto' }, value),
    h('div', { class: 'meta' }, h('span', null, t('{n} letters, exactly as the customer typed', { n: letters(value) })),
      h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => copyText(value) }, icon('copy'), t('Copy'))));
}

function renderOrder(o, pane) {
  const today = app.list.today || app.me.today;
  const late = OPEN.includes(o.status) && daysFrom(today, o.dueDate) < 0;
  const S = shop();

  async function act(action, body, btn, okMsg) {
    if (btn) busy(btn, true);
    try {
      const r = await api('POST', `/orders/${o.id}/action`, { action, ...body });
      if (okMsg) toast(okMsg, 'ok');
      updateListItem({ ...r.order, claims: r.order.payments.filter((p) => p.state === 'claimed').length });
      renderOrder(r.order, pane);
      refreshCounts();
      return r.order;
    } catch (err) {
      if (btn) busy(btn, false);
      toast(errorText(err), 'bad');
      if (err.code === 'stale_state') loadOrder(o.id, pane);
      throw err;
    }
  }

  // --- dialogs ---
  const moneyInput = (id, value) => h('input', { class: 'input num', id, inputmode: 'numeric', value: value ?? '', autocomplete: 'off' });
  const numOf = (el) => (el.value.trim() === '' ? NaN : Number(el.value.replace(/[^\d]/g, '')));

  function priceDialog(mode) {
    const total = moneyInput('d-total', mode === 'accept' ? o.quotedTotal ?? '' : o.total);
    const adv = moneyInput('d-adv', mode === 'accept' ? (o.quotedTotal ? advanceFor(o.quotedTotal) : '') : o.advanceDue);
    let advEdited = mode !== 'accept';
    total.addEventListener('input', () => { total.value = total.value.replace(/\D/g, '').slice(0, 8); if (!advEdited) adv.value = total.value ? String(advanceFor(Number(total.value))) : ''; });
    adv.addEventListener('input', () => { adv.value = adv.value.replace(/\D/g, '').slice(0, 8); advEdited = true; });
    const btn = h('button', { class: 'btn btn-primary', type: 'submit', form: 'pf' }, mode === 'accept' ? t('Accept order') : t('Save price'));
    const form = h('form', { id: 'pf', novalidate: true },
      o.kind === 'custom' && mode === 'accept' ? h('div', { class: 'note', style: 'margin-bottom:14px' }, h('span', { class: 'wrap-any' }, o.request)) : null,
      h('div', { class: 'field' }, h('label', { for: 'd-total' }, t('Final price')), h('div', { class: 'prefix' }, h('span', null, '₹'), total),
        h('p', { class: 'hint' }, mode === 'accept' && o.quotedTotal ? t('The customer saw {price} for their choices. Add delivery or other charges if needed.', { price: money(o.quotedTotal) }) : t('Include delivery and any other charges.'))),
      h('div', { class: 'field' }, h('label', { for: 'd-adv' }, t('Advance to ask for')), h('div', { class: 'prefix' }, h('span', null, '₹'), adv),
        h('p', { class: 'hint' }, t('Your usual advance is {pct}%. Use 0 for no advance.', { pct: S.advancePercent }))));
    const d = dialog({ title: mode === 'accept' ? t('Accept order #{n}', { n: o.number }) : t('Change the price'), body: form, actions: [h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => d.close() }, t('Cancel')), btn] });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearErrors(form);
      const tv = numOf(total);
      const av = adv.value.trim() === '' ? advanceFor(tv) : numOf(adv);
      if (!Number.isFinite(tv)) { setFieldError(total, t('Enter the price in rupees.')); total.focus(); return; }
      if (av > tv) { setFieldError(adv, t('The advance cannot be more than the price.')); adv.focus(); return; }
      try { await act(mode === 'accept' ? 'accept' : 'set_price', { total: tv, advance: av }, btn, mode === 'accept' ? t('Order accepted') : t('Price saved')); d.close(); } catch { /* shown */ }
    });
    total.focus();
  }

  function reasonDialog(action) {
    const reason = h('input', { class: 'input', id: 'd-reason', maxlength: 300 });
    const btn = h('button', { class: 'btn btn-danger-solid', type: 'button' }, action === 'decline' ? t('Decline order') : t('Cancel order'));
    const d = dialog({
      title: action === 'decline' ? t('Decline order #{n}?', { n: o.number }) : t('Cancel order #{n}?', { n: o.number }),
      body: h('div', null, h('div', { class: 'field' }, h('label', { for: 'd-reason' }, t('Reason'), h('span', { class: 'opt' }, ` (${t('optional')})`)), reason, h('p', { class: 'hint' }, t('The customer sees this on their order page.'))),
        o.paid > 0 ? h('p', { class: 'note note-warn' }, icon('alert'), h('span', null, t('{amount} was paid. Return it to the customer yourself if needed.', { amount: money(o.paid) }))) : null),
      actions: [h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => d.close() }, t('Keep the order')), btn],
    });
    btn.addEventListener('click', async () => { try { await act(action, { reason: reason.value }, btn, action === 'decline' ? t('Order declined') : t('Order cancelled')); d.close(); } catch { /* shown */ } });
    reason.focus();
  }

  function paymentDialog() {
    const due = o.total === null ? 0 : Math.max(0, (o.advanceDue || 0) - o.paid) || Math.max(0, o.total - o.paid);
    const amount = moneyInput('d-amt', due || '');
    amount.addEventListener('input', () => { amount.value = amount.value.replace(/\D/g, '').slice(0, 8); });
    const method = h('select', { class: 'select', id: 'd-method' }, [['upi', 'UPI'], ['cash', t('Cash')], ['bank', t('Bank transfer')], ['other', t('Other')]].map(([v, l]) => h('option', { value: v }, l)));
    const utr = h('input', { class: 'input', id: 'd-utr', inputmode: 'numeric', maxlength: 26, autocomplete: 'off' });
    const btn = h('button', { class: 'btn btn-primary', type: 'submit', form: 'payf' }, t('Save payment'));
    const form = h('form', { id: 'payf', novalidate: true },
      h('div', { class: 'field' }, h('label', { for: 'd-amt' }, t('Amount received')), h('div', { class: 'prefix' }, h('span', null, '₹'), amount)),
      h('div', { class: 'field' }, h('label', { for: 'd-method' }, t('How it was paid')), method),
      h('div', { class: 'field' }, h('label', { for: 'd-utr' }, t('UTR'), h('span', { class: 'opt' }, ` (${t('optional')})`)), utr, h('p', { class: 'hint' }, t('Saving the UTR stops the same payment being used twice.'))));
    const d = dialog({ title: t('Record a payment'), body: form, actions: [h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => d.close() }, t('Cancel')), btn] });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearErrors(form);
      const a = numOf(amount);
      if (!(a > 0)) { setFieldError(amount, t('Enter the amount in rupees.')); amount.focus(); return; }
      const u = utr.value.replace(/[\s-]/g, '');
      if (u && !/^(\d{12}|[A-Za-z0-9]{16,22})$/.test(u)) { setFieldError(utr, t('Enter the 12-digit UPI reference number (UTR).')); utr.focus(); return; }
      try { await act('record_payment', { amount: a, method: method.value, utr: u || undefined }, btn, t('Payment saved')); d.close(); } catch (err) { if (err.code === 'utr_used') setFieldError(utr, errorText(err)); }
    });
    amount.focus();
  }

  function previewDialog() {
    let ids = [];
    const send = h('button', { class: 'btn btn-primary', type: 'submit', form: 'pvf', disabled: true }, t('Send design'));
    const picker = photoPicker({
      max: 4, label: t('Design pictures'),
      upload: (payload) => api('POST', '/uploads', { ...payload, purpose: 'preview' }).then((r) => r.file),
      onChange: (list) => { ids = list; send.disabled = !ids.length || picker.pending(); },
    });
    const note = h('textarea', { class: 'textarea', id: 'd-note', maxlength: 500, style: 'min-height:80px' });
    const form = h('form', { id: 'pvf', novalidate: true },
      h('fieldset', null, h('legend', { class: 'label' }, t('Pictures of the design')), h('p', { class: 'hint', style: 'margin-bottom:8px' }, t('Up to 4 pictures. Photos are made smaller before upload.')), picker.el),
      h('div', { class: 'field' }, h('label', { for: 'd-note' }, t('Note for the customer'), h('span', { class: 'opt' }, ` (${t('optional')})`)), note),
      o.revisionsMax > 0 ? h('p', { class: 'hint' }, t('The customer can ask for {n} changes in total. {used} used so far.', { n: o.revisionsMax, used: o.revisionsUsed })) : null);
    const d = dialog({ title: t('Send a design to approve'), body: form, actions: [h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => d.close() }, t('Cancel')), send] });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (picker.pending()) { toast(t('Please wait for the photo to finish uploading.'), 'bad'); return; }
      if (!ids.length) return;
      try { await act('send_preview', { files: ids, note: note.value }, send, t('Design sent. Now tell the customer.')); d.close(); } catch { /* shown */ }
    });
  }

  function noteDialog(action, title, label, okText, okMsg) {
    const input = h('input', { class: 'input', id: 'd-n', maxlength: 300 });
    const btn = h('button', { class: 'btn btn-primary', type: 'button' }, okText);
    const d = dialog({ title, body: h('div', { class: 'field' }, h('label', { for: 'd-n' }, label, h('span', { class: 'opt' }, ` (${t('optional')})`)), input, h('p', { class: 'hint' }, t('The customer sees this on their order page.'))), actions: [h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => d.close() }, t('Cancel')), btn] });
    btn.addEventListener('click', async () => { try { await act(action, { note: input.value }, btn, okMsg); d.close(); } catch { /* shown */ } });
    input.focus();
  }

  function dateDialog() {
    const input = h('input', { class: 'input', type: 'date', id: 'd-date', value: o.dueDate, min: today, style: 'max-width:240px' });
    const force = h('input', { type: 'checkbox', id: 'd-force' });
    const forceRow = h('label', { class: 'check', for: 'd-force', hidden: true }, force, h('span', null, t('Use this date anyway')));
    const btn = h('button', { class: 'btn btn-primary', type: 'button' }, t('Save date'));
    const d = dialog({ title: t('Change the date'), body: h('div', null, h('div', { class: 'field' }, h('label', { for: 'd-date' }, t('Needed by')), input), forceRow), actions: [h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => d.close() }, t('Cancel')), btn] });
    btn.addEventListener('click', async () => {
      setFieldError(input, null);
      if (!input.value) { setFieldError(input, t('Please choose a date.')); return; }
      busy(btn, true);
      try {
        const r = await api('POST', `/orders/${o.id}/action`, { action: 'change_date', date: input.value, force: force.checked });
        toast(t('Date saved'), 'ok'); d.close(); updateListItem(r.order); renderOrder(r.order, pane);
      } catch (err) {
        busy(btn, false);
        if (err.code === 'date_full' || err.code === 'date_closed') {
          setFieldError(input, err.code === 'date_full' ? t('That day already has {n} orders, your daily limit.', { n: err.booked ?? S.ordersPerDay }) : t('You are closed that day.'));
          forceRow.hidden = false;
        } else setFieldError(input, errorText(err));
      }
    });
  }

  function detailsDialog() {
    const name = h('input', { class: 'input', id: 'e-name', value: o.customerName, maxlength: 80 });
    const phone = h('input', { class: 'input', id: 'e-phone', type: 'tel', value: o.phone ? phoneShow(o.phone) : '', maxlength: 20 });
    const ful = h('select', { class: 'select', id: 'e-ful' }, h('option', { value: 'delivery', selected: o.fulfilment === 'delivery' }, t('Delivery')), h('option', { value: 'pickup', selected: o.fulfilment === 'pickup' }, t('Pickup')));
    const addr = h('textarea', { class: 'textarea', id: 'e-addr', maxlength: 400, style: 'min-height:80px' }); addr.value = o.address;
    const note = h('textarea', { class: 'textarea', id: 'e-note', maxlength: 1000, style: 'min-height:70px' }); note.value = o.note;
    const addrField = h('div', { class: 'field', hidden: o.fulfilment !== 'delivery' }, h('label', { for: 'e-addr' }, t('Delivery address')), addr);
    ful.addEventListener('change', () => { addrField.hidden = ful.value !== 'delivery'; });
    const btn = h('button', { class: 'btn btn-primary', type: 'submit', form: 'ef' }, t('Save'));
    const form = h('form', { id: 'ef', novalidate: true },
      h('div', { class: 'field' }, h('label', { for: 'e-name' }, t('Name')), name),
      h('div', { class: 'field' }, h('label', { for: 'e-phone' }, t('Mobile number')), phone),
      h('div', { class: 'field' }, h('label', { for: 'e-ful' }, t('Delivery or pickup')), ful), addrField,
      h('div', { class: 'field' }, h('label', { for: 'e-note' }, t('Note from the customer')), note));
    const d = dialog({ title: t('Edit customer details'), body: form, actions: [h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => d.close() }, t('Cancel')), btn] });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearErrors(form);
      if (!name.value.trim()) { setFieldError(name, t('Please enter a name.')); name.focus(); return; }
      try { await act('edit_details', { name: name.value, phone: phone.value, fulfilment: ful.value, address: addr.value, note: note.value }, btn, t('Saved')); d.close(); }
      catch (err) { if (err.code === 'invalid' && err.field === 'phone') setFieldError(phone, errorText(err)); }
    });
  }

  // --- the next step for this order ---
  const claims = o.payments.filter((p) => p.state === 'claimed');
  const latest = o.previews[o.previews.length - 1];
  const amountLeft = o.total === null ? 0 : Math.max(0, (o.advanceDue || 0) - o.paid) || Math.max(0, o.total - o.paid);
  const pickup = o.fulfilment === 'pickup';
  let next;
  const B = (label, cls, fn, ic) => { const b = h('button', { class: `btn ${cls}`, type: 'button' }, ic ? icon(ic) : null, label); b.addEventListener('click', () => fn(b)); return b; };
  switch (o.status) {
    case 'new':
      next = { title: t('New order. Accept it or decline it.'), text: o.kind === 'custom' ? t('Read the request, then set a price.') : o.quotedTotal !== null ? t('The customer saw {price} for their choices.', { price: money(o.quotedTotal) }) : '',
        actions: [B(t('Accept order'), 'btn-primary', () => priceDialog('accept'), 'check'), B(t('Decline'), 'btn-danger', () => reasonDialog('decline'))] };
      break;
    case 'awaiting_advance':
      next = claims.length
        ? { title: t('Check the payment'), text: t('Open your bank or UPI app and look for this payment. A screenshot is not proof.'), claims: true }
        : { title: t('Waiting for the advance: {amount}', { amount: money(amountLeft) }), text: t('The customer can pay on their order page and send you the UTR.'),
          actions: [waButton(o.phone, msg('Hi {name}, your order #{n} with {shop} is accepted. Please pay the advance of {amount} and track your order here: {url}', o, { amount: money(amountLeft) }), t('Send payment request')),
            B(t('Record a payment'), 'btn-secondary', paymentDialog), B(t('Send a design'), 'btn-ghost', previewDialog)] };
      break;
    case 'confirmed':
      next = { title: t('Send a design, or start making'), text: t('Send a picture of the design for the customer to approve. If this order needs no design, start making it.'),
        actions: [B(t('Send a design'), 'btn-primary', previewDialog, 'image'), B(t('Start making'), 'btn-secondary', (b) => act('start_making', {}, b, t('Marked as making')))] };
      break;
    case 'preview_sent':
      next = { title: t('Waiting for the customer to approve design {v}', { v: latest ? latest.version : 1 }), text: t('They see it on their order page.'),
        actions: [waButton(o.phone, msg('Hi {name}, the design for your order #{n} is ready. Please check it and tap Approve or Ask for a change: {url}', o), t('Send the design link')),
          B(t('Send a new design'), 'btn-secondary', previewDialog),
          B(t('Start making anyway'), 'btn-ghost', async (b) => { if (await confirmBox({ title: t('Start without approval?'), text: t('The customer has not approved the latest design here. There will be no approval record.'), ok: t('Start making') })) act('start_making', {}, b, t('Marked as making')).catch(() => {}); })] };
      break;
    case 'changes_requested':
      next = { title: t('The customer asked for a change'), text: `"${latest ? latest.responseNote : ''}" · ${t('{used} of {n} changes used', { used: o.revisionsUsed, n: o.revisionsMax })}`,
        actions: [B(t('Send a new design'), 'btn-primary', previewDialog, 'image')] };
      break;
    case 'approved':
      next = { title: t('Design approved. Start making it.'), text: latest && latest.respondedAt ? t('Approved on {time}.', { time: fmtTime(latest.respondedAt) }) : '',
        actions: [B(t('Start making'), 'btn-primary', (b) => act('start_making', {}, b, t('Marked as making')))] };
      break;
    case 'making':
      next = { title: pickup ? t('Making. When it is ready, tell the customer.') : t('Making. When you send it, mark it as dispatched.'), text: t('Needed by {date}.', { date: fmtDate(o.dueDate) }),
        actions: [B(pickup ? t('Ready for pickup') : t('Mark as dispatched'), 'btn-primary', () => noteDialog('dispatch', pickup ? t('Ready for pickup') : t('Mark as dispatched'), pickup ? t('Pickup time or place') : t('Courier and tracking number'), t('Save'), t('Saved. The customer can see it.')), 'truck'),
          B(t('Mark as delivered'), 'btn-ghost', async (b) => { if (await confirmBox({ title: t('Mark as delivered?'), text: t('The customer will see that the order is complete.'), ok: t('Mark as delivered') })) act('deliver', {}, b, t('Marked as delivered')).catch(() => {}); })] };
      break;
    case 'dispatched':
      next = { title: pickup ? t('Ready for pickup') : t('Dispatched'), text: o.dispatchNote || '',
        actions: [B(pickup ? t('Mark as picked up') : t('Mark as delivered'), 'btn-primary', async (b) => { if (await confirmBox({ title: pickup ? t('Mark as picked up?') : t('Mark as delivered?'), text: t('The customer will see that the order is complete.'), ok: t('Yes') })) act('deliver', {}, b, t('Marked as delivered')).catch(() => {}); }, 'check'),
          waButton(o.phone, pickup ? msg('Hi {name}, your order #{n} is ready for pickup. {note}', o, { note: o.dispatchNote }) : msg('Hi {name}, your order #{n} is on its way. {note} Track it here: {url}', o, { note: o.dispatchNote }), t('Tell the customer'))] };
      break;
    case 'delivered':
      next = { title: t('Delivered'), text: o.balance > 0 ? t('{amount} is still to be paid.', { amount: money(o.balance) }) : o.total !== null ? t('Paid in full.') : '',
        actions: [o.balance > 0 ? B(t('Record a payment'), 'btn-secondary', paymentDialog) : null] };
      break;
    default:
      next = { title: t('Cancelled'), text: o.cancelReason ? t('Reason: {reason}', { reason: o.cancelReason }) : '' };
  }
  if (claims.length && o.status !== 'awaiting_advance' && o.status !== 'cancelled') next.claims = true;
  const claimBlocks = (next.claims ? claims : []).map((p) => h('div', { class: 'claim' },
    h('p', null, t('The customer says they paid {amount}. UTR:', { amount: money(p.amount) })),
    h('p', { class: 'utr' }, p.utr),
    h('p', { class: 'small' }, t('Sent {time}', { time: fmtTime(p.at) })),
    h('div', { class: 'row-btns', style: 'margin-top:10px' },
      B(t('It reached me'), 'btn-leaf', async (b) => { if (await confirmBox({ title: t('Did {amount} reach you?', { amount: money(p.amount) }), text: t('Only confirm after you see this payment in your bank or UPI app, with UTR {utr}.', { utr: p.utr }), ok: t('Yes, it reached me') })) act('confirm_payment', { paymentId: p.id }, b, t('Payment confirmed')).catch(() => {}); }, 'check'),
      B(t('Not received'), 'btn-danger', async (b) => { if (await confirmBox({ title: t('Mark as not received?'), text: t('The customer will be asked to check the UTR and send it again.'), ok: t('Not received'), danger: true })) act('reject_payment', { paymentId: p.id }, b, t('Marked as not received')).catch(() => {}); }))));

  const nextCard = h('section', { class: `next next-${o.stage}` },
    h('h2', null, next.title), next.text ? h('p', { class: 'wrap-any' }, next.text) : null,
    claimBlocks,
    next.actions && next.actions.filter(Boolean).length ? h('div', { class: 'row-btns' }, next.actions.filter(Boolean)) : null);

  // --- sections ---
  const itemRows = [];
  const texts = [];
  const photos = [];
  for (const c of o.choices) {
    if (c.type === 'text') texts.push(exactBox(c.label, c.value));
    else if (c.type === 'photo') photos.push(...c.files);
    else itemRows.push([c.label, c.type === 'choice' && c.extra ? `${c.value} (+${money(c.extra)})` : c.value]);
  }
  const orderCard = h('section', { class: 'card' },
    h('h2', null, o.kind === 'custom' ? t('Custom order') : o.title, o.quantity > 1 ? ` × ${o.quantity}` : ''),
    o.kind === 'custom' ? h('div', { class: 'note', style: 'margin-bottom:12px' }, h('span', { class: 'wrap-any', style: 'white-space:pre-line' }, o.request)) : null,
    texts,
    itemRows.length || o.budget || o.note ? h('dl', { class: 'rows', style: 'margin:0 0 8px' },
      itemRows.map(([k, v]) => h('div', null, h('dt', null, k), h('dd', { dir: 'auto' }, v))),
      o.budget ? h('div', null, h('dt', null, t('Customer budget')), h('dd', null, money(o.budget))) : null) : null,
    photos.length ? h('div', null, h('p', { class: 'small muted', style: 'margin:8px 0 6px' }, t('Photos from the customer')),
      h('div', { class: 'thumbs' }, photos.map((src, i) => h('button', { class: 'thumb', type: 'button', 'aria-label': t('Open photo {n}', { n: i + 1 }), onclick: () => viewImage(src, t('Photo from the customer')) }, h('img', { src, alt: '', loading: 'lazy' }))))) : null,
    o.note ? h('div', { class: 'kvs', style: 'margin-top:12px' }, h('div', null, h('p', { class: 'k' }, t('Note from the customer')), h('p', { class: 'v', dir: 'auto' }, o.note))) : null);

  const custCard = h('section', { class: 'card' },
    h('div', { class: 'section-title' }, h('h2', null, t('Customer')), !o.piiDeletedAt && OPEN.includes(o.status) ? h('button', { class: 'btn btn-ghost', type: 'button', onclick: detailsDialog }, icon('edit'), t('Edit')) : null),
    h('div', { class: 'kvs' },
      h('div', null, h('p', { class: 'k' }, t('Name')), h('p', { class: 'v', dir: 'auto' }, o.customerName)),
      o.piiDeletedAt ? h('p', { class: 'note' }, icon('lock'), h('span', null, t('Phone number and address were deleted on {date}.', { date: fmtTime(o.piiDeletedAt) })))
        : [
          h('div', null, h('p', { class: 'k' }, t('Mobile number')), o.phone ? h('p', { class: 'v num' }, o.phoneShow) : h('p', { class: 'v muted' }, t('Not given'))),
          o.phone ? h('div', { class: 'row-btns' }, callButton(o.phone), waButton(o.phone, msg('Hi {name}, here is your order #{n} with {shop}: {url}', o), t('WhatsApp'))) : null,
          h('div', null, h('p', { class: 'k' }, pickup ? t('Pickup') : t('Delivery address')), pickup ? h('p', { class: 'v' }, t('The customer will pick it up.'))
            : h('p', { class: 'v', dir: 'auto' }, o.address || t('Not given'))),
          !pickup && o.address ? h('button', { class: 'btn btn-ghost', type: 'button', style: 'justify-self:start', onclick: () => copyText(o.address) }, icon('copy'), t('Copy address')) : null,
        ]));

  const payRows = [];
  if (o.total !== null) {
    payRows.push([t('Price'), money(o.total)], [t('Advance'), money(o.advanceDue || 0)], [t('Paid'), money(o.paid)], [t('Left to pay'), money(o.balance)]);
  } else if (o.quotedTotal !== null) payRows.push([t('Price shown to the customer'), money(o.quotedTotal)]);
  const payState = { claimed: t('To check'), confirmed: t('Received'), rejected: t('Not received') };
  const moneyCard = h('section', { class: 'card' },
    h('h2', null, t('Date and payment')),
    h('div', { class: 'kvs', style: 'margin-bottom:12px' }, h('div', null, h('p', { class: 'k' }, t('Needed by')),
      h('p', { class: 'v', style: late ? 'color:var(--danger)' : '' }, `${fmtDate(o.dueDate, { year: true })} · ${relDay(today, o.dueDate)}`))),
    OPEN.includes(o.status) ? h('button', { class: 'btn btn-ghost', type: 'button', style: 'margin:-6px 0 8px -8px', onclick: dateDialog }, icon('calendar'), t('Change date')) : null,
    payRows.length ? h('dl', { class: 'rows', style: 'margin:0' }, payRows.map(([k, v]) => h('div', null, h('dt', null, k), h('dd', { class: 'num' }, v)))) : null,
    o.payments.length ? h('ul', { class: 'hist', style: 'margin-top:10px' }, o.payments.map((p) => h('li', null,
      h('span', null, `${money(p.amount)} · ${p.method === 'upi' ? 'UPI' : p.method === 'cash' ? t('Cash') : p.method === 'bank' ? t('Bank transfer') : t('Other')}${p.utr ? ` · UTR ${p.utr}` : ''}`),
      h('span', { class: `badge ${p.state === 'confirmed' ? 'b-ok' : p.state === 'claimed' ? 'b-warn' : 'b-bad'}` }, payState[p.state])))) : null,
    o.status !== 'new' && o.status !== 'cancelled' ? h('div', { class: 'row-btns', style: 'margin-top:12px' },
      h('button', { class: 'btn btn-secondary', type: 'button', onclick: paymentDialog }, t('Record a payment')),
      o.status !== 'delivered' ? h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => priceDialog('price') }, t('Change price')) : null) : null);

  const designCard = o.previews.length ? h('section', { class: 'card' },
    h('h2', null, t('Designs')),
    o.previews.slice().reverse().map((p) => h('div', { class: 'pv' },
      h('div', { class: 'pv-head' }, h('b', null, t('Design {v}', { v: p.version })), h('span', { class: 'small muted' }, fmtTime(p.createdAt))),
      h('div', { class: 'thumbs' }, p.images.map((src, i) => h('button', { class: 'thumb', type: 'button', 'aria-label': t('Open design {v}, picture {n}', { v: p.version, n: i + 1 }), onclick: () => viewImage(src, t('Design {v}', { v: p.version })) }, h('img', { src, alt: '', loading: 'lazy' })))),
      p.note ? h('p', { class: 'small', style: 'margin-top:8px' }, h('b', null, `${t('Your note')}: `), h('span', { class: 'wrap-any' }, p.note)) : null,
      p.response === 'approved' ? h('div', { class: 'stamp', style: 'margin-top:10px' }, h('b', null, t('Approved')), h('span', null, fmtTime(p.respondedAt, { seconds: true })))
        : p.response === 'changes' ? h('div', { style: 'margin-top:10px' }, h('div', { class: 'stamp stamp-change' }, h('b', null, t('Change asked')), h('span', null, fmtTime(p.respondedAt, { seconds: true }))),
          h('p', { class: 'small', style: 'margin-top:8px' }, h('b', null, `${t('Customer')}: `), h('span', { class: 'wrap-any' }, p.responseNote)))
          : h('p', { class: 'small muted', style: 'margin-top:8px' }, p.version === latest.version && o.status === 'preview_sent' ? t('Waiting for the customer.') : t('Replaced by a newer design.'))))) : null;

  const linkCard = h('section', { class: 'card' },
    h('h2', null, t('Customer order page')),
    h('p', { class: 'small muted', style: 'margin-bottom:10px' }, t('The customer sees progress, pays and approves designs here.')),
    h('div', { class: 'link-box', style: 'display:flex;gap:8px;align-items:center;padding:10px 12px;border-radius:10px;background:var(--paper-2);font-size:var(--t-sm)' }, h('code', { style: 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, o.statusUrl)),
    h('div', { class: 'row-btns', style: 'margin-top:10px' },
      h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => copyText(o.statusUrl) }, icon('copy'), t('Copy link')),
      o.piiDeletedAt ? null : waButton(o.phone, msg('Hi {name}, here is your order #{n} with {shop}: {url}', o), t('Send on WhatsApp')),
      h('a', { class: 'btn btn-ghost', href: o.statusUrl, target: '_blank', rel: 'noopener' }, icon('ext'), t('Open'))));

  const evs = o.events.slice().reverse();
  const histCard = h('section', { class: 'card' },
    h('div', { class: 'section-title' }, h('h2', null, t('History')), h('button', { class: 'btn btn-ghost no-print', type: 'button', onclick: () => window.print() }, t('Print'))),
    h('p', { class: 'small muted', style: 'margin-bottom:6px' }, t('Every step is saved with the date and time and cannot be changed.')),
    h('ul', { class: 'hist' }, evs.map((e) => h('li', null,
      h('span', null, eventText(e), e.type === 'preview_approved' && e.data.device ? h('span', { class: 'who' }, ` · ${deviceOf(e.data.device)}`) : null),
      h('span', { class: 'when' }, fmtTime(e.at, { seconds: true }))))));

  const endTools = [];
  if (OPEN.includes(o.status) && o.status !== 'new') endTools.push(h('button', { class: 'btn btn-danger', type: 'button', onclick: () => reasonDialog('cancel') }, icon('x'), t('Cancel order')));
  if ((o.status === 'delivered' || o.status === 'cancelled') && !o.piiDeletedAt) {
    endTools.push(B(t('Delete phone and address'), 'btn-danger', async (b) => {
      if (await confirmBox({ title: t('Delete phone and address?'), text: t('This removes the customer phone number and address from this order. It cannot be undone.'), ok: t('Delete'), danger: true })) act('delete_pii', {}, b, t('Deleted')).catch(() => {});
    }, 'lock'));
  }

  mount(pane,
    backLink('/app', t('Orders')),
    h('div', { class: 'o-head' }, h('h1', null, t('Order #{n}', { n: o.number })), badge(o), late ? h('span', { class: 'badge b-bad' }, t('Past its date')) : null),
    h('p', { class: 'o-sub' }, `${o.source === 'manual' ? t('Added by you') : t('Placed through your link')} · ${fmtTime(o.createdAt)}`),
    nextCard,
    h('div', { class: 'grid2' }, orderCard, custCard, moneyCard, designCard, linkCard, histCard),
    endTools.length ? h('div', { class: 'row-btns', style: 'margin-top:16px' }, endTools) : null);
  document.title = `${t('Order #{n}', { n: o.number })} | Banwao`;
}

// ---------- Add an order by hand ----------
export async function newOrderView() {
  const view = $('#view');
  mount(view, backLink('/app', t('Orders')), pageHead(t('Add an order'), t('For orders that came by WhatsApp, Instagram or a call.')), loading(2));
  let products;
  try { products = (await api('GET', '/products')).products; } catch (err) { mount(view, backLink('/app', t('Orders')), errorBlock(err, newOrderView)); return; }
  const S = shop();
  const f = { productId: products.find((p) => p.active) ? String(products.find((p) => p.active).id) : 'custom', choices: {}, photos: {}, qty: 1, date: '', fulfilment: S.offersPickup && !S.offersDelivery ? 'pickup' : 'delivery', name: '', phone: '', address: '', note: '', request: '', total: '', advance: '', paid: '' };
  const body = h('div');
  const sumBox = h('div');
  let totalTouched = false;

  const product = () => products.find((p) => String(p.id) === f.productId) || null;
  const quote = () => {
    const p = product();
    if (!p) return null;
    let unit = p.price;
    for (const o of p.options) if (o.type === 'choice' && f.choices[o.id] !== undefined && f.choices[o.id] !== '') unit += o.choices[Number(f.choices[o.id])].extra;
    return unit * f.qty;
  };

  function draw() {
    const p = product();
    const prodSel = h('select', { class: 'select', id: 'n-prod' },
      products.map((x) => h('option', { value: String(x.id), selected: f.productId === String(x.id) }, `${x.name}${x.active ? '' : ` (${t('hidden')})`}`)),
      h('option', { value: 'custom', selected: f.productId === 'custom' }, t('Something else (custom order)')));
    prodSel.addEventListener('change', () => { f.productId = prodSel.value; f.choices = {}; f.photos = {}; if (!totalTouched) f.total = ''; draw(); });
    const opts = [];
    if (p) {
      for (const o of p.options) {
        const id = `n-${o.id}`;
        if (o.type === 'choice') {
          const sel = h('select', { class: 'select', id }, h('option', { value: '' }, t('Choose')), o.choices.map((c, i) => h('option', { value: String(i), selected: String(f.choices[o.id]) === String(i) }, `${c.label}${c.extra ? ` (+${money(c.extra)})` : ''}`)));
          sel.addEventListener('change', () => { f.choices[o.id] = sel.value; updateSum(); });
          opts.push(h('div', { class: 'field' }, h('label', { for: id }, o.label), sel));
        } else if (o.type === 'text' || o.type === 'note') {
          const input = o.type === 'text' ? h('input', { class: 'input', id, value: f.choices[o.id] || '', dir: 'auto' }) : h('textarea', { class: 'textarea', id, dir: 'auto' });
          if (o.type === 'note') input.value = f.choices[o.id] || '';
          input.addEventListener('input', () => { f.choices[o.id] = input.value; });
          opts.push(h('div', { class: 'field' }, h('label', { for: id }, o.label), input, o.type === 'text' ? h('p', { class: 'hint' }, t('Type it exactly as the customer wants it printed. Up to {max} letters.', { max: o.max })) : null));
        } else if (o.type === 'photo') {
          const picker = photoPicker({ max: o.max, label: o.label, initial: f.photos[o.id] || [], upload: (payload) => api('POST', '/uploads', { ...payload, purpose: 'reference' }).then((r) => r.file), onChange: () => { f.photos[o.id] = picker.saved(); } });
          opts.push(h('fieldset', null, h('legend', { class: 'label' }, o.label, h('span', { class: 'opt' }, ` (${t('optional')})`)), picker.el));
        }
      }
    }
    const qty = h('input', { class: 'input num', id: 'n-qty', inputmode: 'numeric', value: String(f.qty), style: 'max-width:120px' });
    qty.addEventListener('input', () => { qty.value = qty.value.replace(/\D/g, '').slice(0, 3); f.qty = Math.max(1, Number(qty.value) || 1); updateSum(); });
    const req = h('textarea', { class: 'textarea', id: 'n-req', maxlength: 2000, dir: 'auto' }); req.value = f.request;
    req.addEventListener('input', () => { f.request = req.value; });
    const date = h('input', { class: 'input', type: 'date', id: 'n-date', value: f.date, min: app.me.today, style: 'max-width:240px' });
    const dateState = h('p', { class: 'hint', 'aria-live': 'polite' });
    const force = h('input', { type: 'checkbox', id: 'n-force' });
    const forceRow = h('label', { class: 'check', for: 'n-force', hidden: true }, force, h('span', null, t('Use this date anyway')));
    date.addEventListener('change', async () => {
      f.date = date.value; forceRow.hidden = true; force.checked = false; dateState.textContent = '';
      if (!f.date) return;
      try {
        const r = await api('GET', `/calendar?from=${f.date}&days=1`);
        const d = r.days[0];
        dateState.textContent = d.state === 'open' ? t('{n} of {m} orders booked that day.', { n: d.booked, m: r.ordersPerDay }) : d.state === 'full' ? t('That day is full: {n} of {m} orders.', { n: d.booked, m: r.ordersPerDay }) : t('You are closed that day.');
        if (d.state !== 'open') forceRow.hidden = false;
      } catch { /* the save will check again */ }
    });
    const name = h('input', { class: 'input', id: 'n-name', value: f.name, maxlength: 80, dir: 'auto' });
    name.addEventListener('input', () => { f.name = name.value; });
    const phone = h('input', { class: 'input', id: 'n-phone', type: 'tel', value: f.phone, maxlength: 20 });
    phone.addEventListener('input', () => { f.phone = phone.value; });
    const ful = h('select', { class: 'select', id: 'n-ful' }, h('option', { value: 'delivery', selected: f.fulfilment === 'delivery' }, t('Delivery')), h('option', { value: 'pickup', selected: f.fulfilment === 'pickup' }, t('Pickup')));
    const addr = h('textarea', { class: 'textarea', id: 'n-addr', maxlength: 400, style: 'min-height:80px', dir: 'auto' }); addr.value = f.address;
    const addrField = h('div', { class: 'field', hidden: f.fulfilment !== 'delivery' }, h('label', { for: 'n-addr' }, t('Delivery address'), h('span', { class: 'opt' }, ` (${t('optional')})`)), addr);
    ful.addEventListener('change', () => { f.fulfilment = ful.value; addrField.hidden = ful.value !== 'delivery'; });
    addr.addEventListener('input', () => { f.address = addr.value; });
    const note = h('textarea', { class: 'textarea', id: 'n-note', maxlength: 1000, style: 'min-height:70px', dir: 'auto' }); note.value = f.note;
    note.addEventListener('input', () => { f.note = note.value; });
    const save = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, t('Save order'));
    const form = h('form', { novalidate: true },
      h('section', { class: 'card' }, h('h2', null, t('What they ordered')),
        h('div', { class: 'field' }, h('label', { for: 'n-prod' }, t('Product')), prodSel),
        p ? [opts, h('div', { class: 'field' }, h('label', { for: 'n-qty' }, t('How many?')), qty)] : h('div', { class: 'field' }, h('label', { for: 'n-req' }, t('What do they want?')), req)),
      h('section', { class: 'card' }, h('h2', null, t('Date')), h('div', { class: 'field', style: 'margin-bottom:6px' }, h('label', { for: 'n-date' }, t('Needed by')), date, dateState), forceRow),
      h('section', { class: 'card' }, h('h2', null, t('Customer')),
        h('div', { class: 'field' }, h('label', { for: 'n-name' }, t('Name')), name),
        h('div', { class: 'field' }, h('label', { for: 'n-phone' }, t('Mobile number'), h('span', { class: 'opt' }, ` (${t('optional')})`)), phone, h('p', { class: 'hint' }, t('Needed to send WhatsApp updates.'))),
        h('div', { class: 'field' }, h('label', { for: 'n-ful' }, t('Delivery or pickup')), ful), addrField,
        h('div', { class: 'field' }, h('label', { for: 'n-note' }, t('Note'), h('span', { class: 'opt' }, ` (${t('optional')})`)), note)),
      sumBox,
      h('div', { class: 'form-error' }),
      save);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearErrors(form);
      const errs = [];
      if (!f.name.trim()) { setFieldError(name, t('Please enter a name.')); errs.push(name); }
      if (!f.date) { setFieldError(date, t('Please choose a date.')); errs.push(date); }
      if (!p && f.request.trim().length < 3) { setFieldError(req, t('Please describe what they want.')); errs.push(req); }
      if (p) for (const o of p.options) {
        if (o.type === 'choice' && o.required && (f.choices[o.id] === undefined || f.choices[o.id] === '')) { const el = form.querySelector(`#n-${o.id}`); setFieldError(el, t('Please choose one.')); errs.push(el); }
        if (o.type === 'text' && o.required && !String(f.choices[o.id] || '').trim()) { const el = form.querySelector(`#n-${o.id}`); setFieldError(el, t('Please type the text to print.')); errs.push(el); }
      }
      if (errs.length) { errs[0].focus(); return; }
      busy(save, true, t('Saving'));
      const payload = { kind: p ? 'product' : 'custom', productId: p ? p.id : undefined, quantity: f.qty, date: f.date, force: force.checked, fulfilment: f.fulfilment, name: f.name, phone: f.phone, address: f.address, note: f.note, request: f.request, total: f.total === '' ? undefined : Number(f.total), advance: f.advance === '' ? undefined : Number(f.advance), paid: f.paid === '' ? 0 : Number(f.paid) };
      if (p) {
        payload.choices = {};
        for (const o of p.options) {
          if (o.type === 'photo') payload.choices[o.id] = (f.photos[o.id] || []).map((x) => x.id);
          else if (f.choices[o.id] !== undefined && f.choices[o.id] !== '') payload.choices[o.id] = f.choices[o.id];
        }
      }
      try {
        const r = await api('POST', '/orders', payload);
        toast(t('Order #{n} saved', { n: r.order.number }), 'ok');
        app.list.key = '';
        refreshCounts();
        go(`/app/orders/${r.order.id}`);
      } catch (err) {
        busy(save, false);
        if (err.code === 'date_full' || err.code === 'date_closed') { setFieldError(date, err.code === 'date_full' ? t('That day is full. Tick the box below to add it anyway.') : t('You are closed that day. Tick the box below to add it anyway.')); forceRow.hidden = false; date.focus(); return; }
        if (err.code === 'invalid' && err.field) {
          const map = { name: 'n-name', phone: 'n-phone', date: 'n-date', request: 'n-req', address: 'n-addr', total: 'n-total', advance: 'n-adv', paid: 'n-paid', quantity: 'n-qty' };
          const el = form.querySelector(`#${map[err.field] || `n-${String(err.field).replace('choice.', '')}`}`);
          if (el) { setFieldError(el, errorText(err)); el.focus(); return; }
        }
        mount(form.querySelector('.form-error'), h('p', { class: 'note note-bad', role: 'alert', style: 'margin-bottom:12px' }, icon('alert'), h('span', null, errorText(err))));
      }
    });
    mount(body, form);
    updateSum();
  }

  function updateSum() {
    const q = quote();
    if (!totalTouched) f.total = q === null ? '' : String(q);
    const total = h('input', { class: 'input num', id: 'n-total', inputmode: 'numeric', value: f.total });
    const adv = h('input', { class: 'input num', id: 'n-adv', inputmode: 'numeric', value: f.advance !== '' ? f.advance : f.total !== '' ? String(Math.ceil((Number(f.total) * S.advancePercent) / 100)) : '' });
    const paid = h('input', { class: 'input num', id: 'n-paid', inputmode: 'numeric', value: f.paid });
    total.addEventListener('input', () => { total.value = total.value.replace(/\D/g, '').slice(0, 8); f.total = total.value; totalTouched = true; if (f.advance === '') adv.value = f.total ? String(Math.ceil((Number(f.total) * S.advancePercent) / 100)) : ''; });
    adv.addEventListener('input', () => { adv.value = adv.value.replace(/\D/g, '').slice(0, 8); f.advance = adv.value; });
    paid.addEventListener('input', () => { paid.value = paid.value.replace(/\D/g, '').slice(0, 8); f.paid = paid.value; });
    mount(sumBox, h('section', { class: 'card', style: 'margin-bottom:14px' }, h('h2', null, t('Price and advance')),
      h('div', { class: 'field' }, h('label', { for: 'n-total' }, t('Price')), h('div', { class: 'prefix' }, h('span', null, '₹'), total), h('p', { class: 'hint' }, t('Leave empty if you have not agreed a price yet.'))),
      h('div', { class: 'field' }, h('label', { for: 'n-adv' }, t('Advance to ask for')), h('div', { class: 'prefix' }, h('span', null, '₹'), adv)),
      h('div', { class: 'field', style: 'margin-bottom:0' }, h('label', { for: 'n-paid' }, t('Already received'), h('span', { class: 'opt' }, ` (${t('optional')})`)), h('div', { class: 'prefix' }, h('span', null, '₹'), paid))));
  }

  const aiCard = app.me.ai ? (() => {
    const chat = h('textarea', { class: 'textarea', id: 'n-chat', maxlength: 4000, placeholder: t('Paste the customer message here'), dir: 'auto' });
    const btn = h('button', { class: 'btn btn-secondary', type: 'button' }, icon('clipboard'), t('Fill the form from this chat'));
    const out = h('div', { 'aria-live': 'polite' });
    btn.addEventListener('click', async () => {
      mount(out);
      if (chat.value.trim().length < 10) { setFieldError(chat, t('Paste the customer message first.')); chat.focus(); return; }
      setFieldError(chat, null);
      busy(btn, true, t('Reading the chat'));
      try {
        const { draft } = await api('POST', '/ai/parse', { chat: chat.value });
        f.productId = draft.productId ? String(draft.productId) : 'custom';
        f.choices = draft.choices || {};
        f.qty = draft.quantity || 1;
        f.name = draft.name || f.name;
        f.phone = draft.phone ? `+${draft.phone}` : f.phone;
        f.date = draft.date || f.date;
        if (draft.fulfilment) f.fulfilment = draft.fulfilment;
        f.address = draft.address || f.address;
        f.note = draft.note || f.note;
        f.request = draft.request || f.request;
        totalTouched = false;
        draw();
        mount(out, h('p', { class: 'note note-ok', style: 'margin-top:12px' }, icon('check'), h('span', null, t('Filled in. Check every field before you save. Nothing is saved yet.'))));
        busy(btn, false);
        const dt = document.querySelector('#n-date');
        if (dt && dt.value) dt.dispatchEvent(new Event('change'));
      } catch (err) {
        busy(btn, false);
        mount(out, h('p', { class: 'note note-warn', style: 'margin-top:12px' }, icon('info'), h('span', null, errorText(err))));
      }
    });
    return h('section', { class: 'card ai-box', style: 'margin-bottom:14px' },
      h('h2', null, t('Paste a chat')),
      h('p', { class: 'small muted', style: 'margin-bottom:10px' }, t('Paste the WhatsApp or Instagram message and the form below fills itself. You check it before saving.')),
      h('div', { class: 'field' }, h('label', { class: 'sr-only', for: 'n-chat' }, t('Customer message')), chat), btn, out);
  })() : null;

  mount(view, backLink('/app', t('Orders')), pageHead(t('Add an order'), t('For orders that came by WhatsApp, Instagram or a call.')), h('div', { class: 'narrow-form', style: 'max-width:720px' }, aiCard, body));
  draw();
  document.title = `${t('Add an order')} | Banwao`;
}
