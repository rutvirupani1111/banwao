// The customer's private order page: where the order is, paying the advance, approving the design.
import {
  startPage, langPicker, h, mount, icon, t, api, errorText, busy, setFieldError, clearErrors, money, fmtDate, fmtTime,
  copyText, waLink, toast, viewImage, confirmBox, $,
} from './core.js?v=1';

await startPage();
const token = location.pathname.split('/').filter(Boolean)[1] || '';
const main = $('#main');
let D = null;
let lastJson = '';
let dirty = false;

$('#lang-slot').append(langPicker(() => D && render()));

async function load({ quiet = false } = {}) {
  try {
    const data = await api('GET', `/status/${encodeURIComponent(token)}`);
    const json = JSON.stringify(data);
    if (quiet && (json === lastJson || dirty)) return;
    lastJson = json;
    D = data;
    render();
  } catch (err) {
    if (quiet) return;
    mount(main, h('div', { class: 'center-page' }, h('div', { class: 'card' },
      h('h1', null, err.code === 'not_found' ? t('This order link does not work') : t('Your order could not load')),
      h('p', { class: 'muted', style: 'margin:8px 0 18px' }, err.code === 'not_found' ? t('Check that you copied the whole link, or ask the shop to send it again.') : errorText(err)),
      err.code === 'not_found' ? null : h('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: () => load() }, t('Try again')))));
  }
}

const has = (type) => D.order.events.filter((e) => e.type === type);
const lastAt = (type) => { const l = has(type); return l.length ? l[l.length - 1].at : null; };

function headline(o) {
  const pending = o.payments.some((p) => p.state === 'claimed');
  const pickup = o.fulfilment === 'pickup';
  switch (o.status) {
    case 'new': return [t('The shop is checking your order'), t('They will confirm the price and the date. You pay nothing until then.')];
    case 'awaiting_advance': return pending ? [t('Payment sent. Waiting for the shop to confirm.'), t('The shop checks their bank and then confirms your payment.')]
      : [t('Pay the advance to confirm your order'), t('Pay {amount} by UPI, then send the UTR below.', { amount: money(Math.max(0, (o.advanceDue || 0) - o.paid)) })];
    case 'confirmed': return [t('Your order is confirmed'), t('The shop is getting your design ready.')];
    case 'preview_sent': return [t('Your design is ready to check'), t('Look at the design and approve it, or ask for a change.')];
    case 'changes_requested': return [t('The shop is making your change'), t('You will see the new design here.')];
    case 'approved': return [t('You approved the design'), t('The shop will start making your order.')];
    case 'making': return [t('Your order is being made'), t('Needed by {date}.', { date: fmtDate(o.dueDate) })];
    case 'dispatched': return pickup ? [t('Your order is ready for pickup'), o.dispatchNote || t('Message the shop to fix a time.')] : [t('Your order is on its way'), o.dispatchNote || t('The shop has sent your order.')];
    case 'delivered': return [t('Delivered'), t('Your order is complete.')];
    case 'cancelled': return [t('This order is cancelled'), o.cancelReason ? t('Reason from the shop: {reason}', { reason: o.cancelReason }) : t('The shop cancelled this order. Message them if you have questions.')];
    default: return [o.status, ''];
  }
}

function timeline(o) {
  const placed = lastAt('placed') || lastAt('created') || o.createdAt;
  const steps = [{ label: t('Order sent'), at: placed, done: true }];
  if (o.status === 'cancelled') {
    if (lastAt('accepted')) steps.push({ label: t('Accepted by the shop'), at: lastAt('accepted'), done: true });
    steps.push({ label: t('Cancelled'), at: lastAt('cancelled') || lastAt('declined'), done: true });
    return steps;
  }
  const accepted = o.status !== 'new';
  steps.push({ label: t('Accepted by the shop'), at: lastAt('accepted'), done: accepted });
  if ((o.advanceDue || 0) > 0 || o.status === 'new') {
    const paidOk = accepted && o.paid >= (o.advanceDue || 0) && (o.advanceDue || 0) > 0;
    steps.push({ label: t('Advance paid'), at: paidOk ? lastAt('payment_confirmed') || lastAt('payment_recorded') : null, done: paidOk });
  }
  const order = ['new', 'awaiting_advance', 'confirmed', 'preview_sent', 'changes_requested', 'approved', 'making', 'dispatched', 'delivered'];
  const idx = order.indexOf(o.status);
  if (o.previews.length || ['preview_sent', 'changes_requested'].includes(o.status)) {
    steps.push({ label: t('Design approved'), at: lastAt('preview_approved'), done: Boolean(lastAt('preview_approved')) || idx >= order.indexOf('making') });
  }
  steps.push({ label: t('Being made'), at: lastAt('making'), done: idx >= order.indexOf('making') });
  steps.push({ label: o.fulfilment === 'pickup' ? t('Ready for pickup') : t('On the way'), at: lastAt('dispatched'), done: idx >= order.indexOf('dispatched') });
  steps.push({ label: o.fulfilment === 'pickup' ? t('Picked up') : t('Delivered'), at: lastAt('delivered'), done: o.status === 'delivered' });
  return steps;
}

function payCard(o, pay) {
  if (!pay) return null;
  const advLeft = Math.max(0, (o.advanceDue || 0) - o.paid);
  const isAdvance = advLeft > 0;
  const utr = h('input', { class: 'input', id: 'utr', inputmode: 'numeric', autocomplete: 'off', spellcheck: 'false', maxlength: 26, 'aria-describedby': 'utr-hint' });
  utr.addEventListener('input', () => { dirty = Boolean(utr.value); setFieldError(utr, null); });
  let amountSel = null;
  if (isAdvance && o.balance > pay.amount) {
    amountSel = h('select', { class: 'select', id: 'amount' },
      h('option', { value: String(pay.amount) }, t('Advance: {amount}', { amount: money(pay.amount) })),
      h('option', { value: String(o.balance) }, t('Full amount: {amount}', { amount: money(o.balance) })));
  }
  const btn = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, t('Send payment details'));
  const form = h('form', { novalidate: true },
    amountSel ? h('div', { class: 'field' }, h('label', { for: 'amount' }, t('How much did you pay?')), amountSel) : null,
    h('div', { class: 'field' }, h('label', { for: 'utr' }, t('UTR or UPI reference number')), utr,
      h('p', { class: 'hint', id: 'utr-hint' }, t('Open your UPI app, tap this payment, and copy the 12-digit number shown as UTR or UPI Ref. No.'))),
    btn);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(form);
    const v = utr.value.replace(/[\s-]/g, '');
    if (!v) { setFieldError(utr, t('Enter the UTR from your UPI app.')); utr.focus(); return; }
    if (!/^(\d{12}|[A-Za-z0-9]{16,22})$/.test(v)) { setFieldError(utr, t('Enter the 12-digit UPI reference number (UTR).')); utr.focus(); return; }
    busy(btn, true, t('Sending'));
    try {
      await api('POST', `/status/${token}/payment`, { utr: v, amount: Number(amountSel ? amountSel.value : pay.amount) });
      dirty = false;
      toast(t('Sent. The shop will check and confirm.'), 'ok');
      await load();
    } catch (err) {
      busy(btn, false);
      if (err.code === 'invalid' && err.field === 'utr') setFieldError(utr, errorText(err));
      else setFieldError(utr, errorText(err));
      utr.focus();
    }
  });
  const pendingClaims = o.payments.filter((p) => p.state === 'claimed');
  const inner = [
    h('h2', null, isAdvance ? t('Pay the advance: {amount}', { amount: money(pay.amount) }) : t('Pay the rest: {amount}', { amount: money(pay.amount) })),
    pay.demo ? h('p', { class: 'note note-info', style: 'margin-bottom:14px' }, icon('info'), h('span', null, t('This is a demo shop, so there is nothing to pay. Type any 12 digits below to see what the shop sees.')))
      : pay.noUpi ? h('p', { class: 'note note-warn', style: 'margin-bottom:14px' }, icon('info'), h('span', null, t('The shop has not added a UPI ID yet. Ask the shop how to pay, then send the reference number here.')))
        : h('div', { style: 'margin-bottom:16px' },
          h('a', { class: 'btn btn-primary btn-block', href: pay.link }, t('Pay {amount} by UPI', { amount: money(pay.amount) })),
          h('div', { class: 'pay-qr' }, svgFrom(pay.qr), h('p', { class: 'small muted' }, t('On a computer? Scan this with any UPI app on your phone.'))),
          h('div', { class: 'link-box', style: 'margin-top:12px' }, h('span', { class: 'muted' }, t('UPI ID')), h('code', null, pay.upiId),
            h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => copyText(pay.upiId) }, t('Copy'))),
          h('p', { class: 'hint', style: 'margin-top:6px' }, t('Paying to: {name}', { name: pay.payee }))),
    pendingClaims.length ? h('p', { class: 'note note-info', style: 'margin-bottom:14px' }, icon('clock'),
      h('span', null, pendingClaims.map((p) => t('You sent UTR ending {end} for {amount}. Waiting for the shop to confirm.', { end: p.utrEnd, amount: money(p.amount) })).join(' '))) : null,
    pendingClaims.length >= 3 ? null : form,
    h('p', { class: 'note note-warn', style: 'margin-top:12px' }, icon('alert'), h('span', null, t('The shop confirms your payment after checking their bank. A screenshot alone does not confirm a payment.')))];
  // Once the advance is paid, paying the rest is optional until delivery: keep it folded away.
  if (!isAdvance && !pendingClaims.length) {
    return h('details', { class: 'card', id: 'pay' }, h('summary', { style: 'cursor:pointer;min-height:44px;display:flex;align-items:center;gap:12px;font-weight:700' }, t('Left to pay: {amount}', { amount: money(pay.amount) })), h('div', { style: 'margin-top:12px' }, inner.slice(1)));
  }
  return h('section', { class: 'card', id: 'pay' }, inner);
}

function svgFrom(markup) {
  const tpl = document.createElement('template');
  // The QR is drawn by our own server from a fixed template: only path data and an aria-label.
  tpl.innerHTML = String(markup || '').replace(/<script[\s\S]*?<\/script>/gi, '');
  return tpl.content.firstElementChild || h('span');
}

function previewCard(o) {
  if (!o.previews.length) return null;
  const latest = o.previews[o.previews.length - 1];
  const older = o.previews.slice(0, -1);
  const left = Math.max(0, o.revisionsMax - o.revisionsUsed);
  const imgs = (p) => h('div', { class: `preview-imgs ${p.images.length === 1 ? 'preview-one' : ''}` },
    p.images.map((src, i) => h('button', { type: 'button', 'aria-label': t('Open design {v}, picture {n}', { v: p.version, n: i + 1 }), onclick: () => viewImage(src, t('Design {v}', { v: p.version })) },
      h('img', { src, alt: t('Design {v}', { v: p.version }), loading: 'lazy' }))));
  let actions = null;
  if (o.status === 'preview_sent' && !latest.response) {
    const note = h('textarea', { class: 'textarea', id: 'change', maxlength: 1000, dir: 'auto' });
    note.addEventListener('input', () => { dirty = Boolean(note.value); setFieldError(note, null); });
    const sendChange = h('button', { class: 'btn btn-primary', type: 'submit' }, t('Send change request'));
    const changeForm = h('form', { hidden: true, novalidate: true, style: 'margin-top:14px' },
      h('div', { class: 'field' }, h('label', { for: 'change' }, t('What should change?')), note,
        h('p', { class: 'hint' }, left === 1 ? t('You can ask for 1 more change.') : t('You can ask for {n} more changes.', { n: left }))),
      sendChange);
    changeForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (note.value.trim().length < 3) { setFieldError(note, t('Please write what should change.')); note.focus(); return; }
      busy(sendChange, true, t('Sending'));
      try {
        await api('POST', `/status/${token}/change`, { previewId: latest.id, note: note.value });
        dirty = false;
        toast(t('Sent. The shop will send a new design.'), 'ok');
        await load();
      } catch (err) {
        busy(sendChange, false);
        setFieldError(note, errorText(err));
        if (err.code === 'stale_state') load();
      }
    });
    const approve = h('button', { class: 'btn btn-leaf', type: 'button' }, icon('check'), t('Approve design'));
    approve.addEventListener('click', async () => {
      const ok = await confirmBox({ title: t('Approve this design?'), text: t('The shop will make your order like this design. The date and time of your approval are saved.'), ok: t('Approve') });
      if (!ok) return;
      busy(approve, true);
      try {
        await api('POST', `/status/${token}/approve`, { previewId: latest.id });
        toast(t('Approved. The shop can now start making it.'), 'ok');
        await load();
      } catch (err) {
        busy(approve, false);
        toast(errorText(err), 'bad');
        if (err.code === 'stale_state') load();
      }
    });
    const ask = h('button', { class: 'btn btn-secondary', type: 'button', disabled: left === 0 }, t('Ask for a change'));
    ask.addEventListener('click', () => { changeForm.hidden = false; ask.hidden = true; note.focus(); });
    actions = h('div', null,
      h('div', { class: 'row-btns' }, approve, ask),
      left === 0 ? h('p', { class: 'hint', style: 'margin-top:8px' }, t('All {n} included changes are used. Message the shop if you need more.', { n: o.revisionsMax })) : null,
      changeForm);
  }
  const resp = (p) => (p.response === 'approved'
    ? h('div', { class: 'stamp', style: 'margin-top:6px' }, h('b', null, t('Approved')), h('span', null, fmtTime(p.respondedAt)))
    : p.response === 'changes' ? h('div', { style: 'margin-top:6px' }, h('div', { class: 'stamp stamp-change' }, h('b', null, t('Change asked')), h('span', null, fmtTime(p.respondedAt))),
      h('p', { class: 'small', style: 'margin-top:10px' }, h('b', null, `${t('You asked')}: `), h('span', { class: 'wrap-any' }, p.responseNote))) : null);
  return h('section', { class: 'card', id: 'design' },
    h('div', { class: 'section-title' }, h('h2', null, t('Design {v}', { v: latest.version })), h('span', { class: 'small muted' }, fmtTime(latest.createdAt))),
    imgs(latest),
    latest.note ? h('p', { class: 'wrap-any', style: 'margin-bottom:12px' }, h('b', null, `${t('From the shop')}: `), latest.note) : null,
    resp(latest),
    actions,
    older.length ? h('details', { style: 'margin-top:16px' }, h('summary', { style: 'cursor:pointer;min-height:44px;display:flex;align-items:center;font-weight:650' }, t('Earlier designs ({n})', { n: older.length })),
      older.slice().reverse().map((p) => h('div', { style: 'border-top:1px dashed var(--line);padding-top:12px;margin-top:12px' },
        h('p', { style: 'font-weight:700' }, t('Design {v}', { v: p.version })), imgs(p), resp(p)))) : null);
}

function detailsCard(o) {
  const rows = [];
  if (o.kind === 'custom') rows.push([t('What you asked for'), o.request]);
  for (const c of o.choices) {
    if (c.type === 'choice' || c.type === 'note') rows.push([c.label, c.value]);
  }
  if (o.quantity > 1) rows.push([t('How many?'), String(o.quantity)]);
  rows.push([t('Needed by'), fmtDate(o.dueDate, { year: true })]);
  rows.push([t('Delivery or pickup'), o.fulfilment === 'delivery' ? t('Delivery') : t('Pickup')]);
  if (o.phoneEnd) rows.push([t('Phone'), t('Ending in {end}', { end: o.phoneEnd })]);
  const texts = o.choices.filter((c) => c.type === 'text');
  const photos = o.choices.filter((c) => c.type === 'photo').flatMap((c) => c.files);
  const money_ = [];
  if (o.total !== null && o.total !== undefined) {
    money_.push([t('Total'), money(o.total)]);
    if (o.advanceDue) money_.push([t('Advance'), money(o.advanceDue)]);
    money_.push([t('Paid'), money(o.paid)]);
    money_.push([t('Left to pay'), money(o.balance)]);
  } else if (o.quotedTotal) money_.push([t('Price shown when you ordered'), money(o.quotedTotal)]);
  return h('section', { class: 'card' },
    h('h2', null, o.kind === 'custom' ? t('Custom order') : o.productName),
    texts.map((c) => h('div', { class: 'exact', style: 'margin-bottom:12px' }, h('span', { class: 'small muted' }, c.label), h('span', { class: 'words', dir: 'auto' }, c.value))),
    photos.length ? h('div', { class: 'thumbs', style: 'margin-bottom:12px' }, photos.map((src) => h('button', { class: 'thumb', type: 'button', 'aria-label': t('Open your photo'), onclick: () => viewImage(src, t('Your photo')) }, h('img', { src, alt: t('Your photo'), loading: 'lazy' })))) : null,
    h('dl', { class: 'rows', style: 'margin:0' }, rows.map(([k, v]) => h('div', null, h('dt', null, k), h('dd', { dir: 'auto' }, v)))),
    money_.length ? h('dl', { class: 'rows', style: 'margin:12px 0 0;padding-top:8px;border-top:2px solid var(--line)' }, money_.map(([k, v]) => h('div', null, h('dt', null, k), h('dd', { class: 'num' }, v)))) : null,
    o.payments.length ? h('div', { style: 'margin-top:12px' }, o.payments.map((p) => h('p', { class: 'small', style: 'margin:6px 0' },
      p.state === 'confirmed' ? h('span', { class: 'badge b-ok' }, t('Received')) : p.state === 'rejected' ? h('span', { class: 'badge b-bad' }, t('Not found')) : h('span', { class: 'badge b-warn' }, t('Checking')),
      ' ', `${money(p.amount)}${p.utrEnd ? ` · UTR …${p.utrEnd}` : ''} · ${fmtTime(p.at)}`,
      p.state === 'rejected' ? h('span', { class: 'muted' }, ` ${t('The shop could not find this payment. Check the UTR and send it again.')}`) : null))) : null);
}

const EVENT_TEXT = {
  placed: 'You sent the order', created: 'The shop added this order', accepted: 'The shop accepted the order', declined: 'The shop declined the order',
  payment_claimed: 'You sent payment details', payment_confirmed: 'The shop confirmed your payment', payment_recorded: 'The shop recorded a payment',
  payment_rejected: 'The shop could not find a payment', preview_sent: 'The shop sent a design', preview_approved: 'You approved the design',
  change_requested: 'You asked for a change', making: 'The shop started making it', dispatched: 'Dispatched or ready for pickup', delivered: 'Delivered',
  cancelled: 'The order was cancelled', date_changed: 'The date was changed', price_changed: 'The price was changed',
};

function render() {
  const o = D.order;
  const s = D.shop;
  document.title = `${t('Order #{n}', { n: o.number })} | ${s.name}`;
  $('#shop-name').textContent = s.name;
  $('#shop-link').href = `/${s.slug}`;
  if (s.isDemo) mount($('#top-banner'), h('div', { class: 'banner banner-demo' }, h('span', null, t('This is a demo order. Nothing here is real.')), h('a', { href: '/app' }, t('Back to the shop owner view'))));
  const [title, sub] = headline(o);
  const steps = timeline(o);
  const nowIdx = steps.findIndex((x) => !x.done);
  let cta = null;
  if (D.pay && o.status === 'awaiting_advance' && !o.payments.some((p) => p.state === 'claimed')) cta = h('a', { class: 'btn btn-primary', href: '#pay', style: 'margin-top:14px' }, t('Pay now'));
  if (o.status === 'preview_sent') cta = h('a', { class: 'btn btn-primary', href: '#design', style: 'margin-top:14px' }, t('See the design'));
  const contact = s.whatsapp ? h('a', { class: 'btn wa', href: waLink(s.whatsapp, t('Hi, this is about my order #{n}.', { n: o.number })), target: '_blank', rel: 'noopener' }, icon('chat'), t('Message the shop on WhatsApp')) : null;
  mount(main,
    h('section', { class: 'status-hero' },
      h('p', { class: 'num' }, t('Order #{n}', { n: o.number })),
      h('h1', null, title),
      h('p', { class: 'wrap-any' }, sub),
      cta),
    o.status === 'preview_sent' ? previewCard(o) : null,
    payCard(o, D.pay),
    o.status !== 'preview_sent' ? previewCard(o) : null,
    h('section', { class: 'card' }, h('h2', null, t('Progress')),
      h('ol', { class: 'timeline' }, steps.map((st, i) => h('li', { class: st.done ? 'done' : i === nowIdx ? 'now' : 'todo', 'aria-current': i === nowIdx ? 'step' : null },
        h('span', { class: 'dot', 'aria-hidden': 'true' }, st.done ? icon('check') : null),
        h('div', null, h('p', { class: 't' }, st.label), st.at ? h('p', { class: 'when' }, fmtTime(st.at)) : null))))),
    detailsCard(o),
    h('section', { class: 'card' },
      h('h2', null, t('Keep this page')),
      h('p', { class: 'muted', style: 'margin-bottom:12px' }, t('Bookmark this page or save the link. Anyone with the link can see this order.')),
      h('div', { class: 'row-btns' }, h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => copyText(location.href.split('#')[0]) }, icon('copy'), t('Copy link')), contact)),
    h('details', { class: 'card' }, h('summary', { style: 'cursor:pointer;min-height:44px;display:flex;align-items:center;font-weight:700' }, t('Full history')),
      h('ul', { class: 'hist' }, o.events.slice().reverse().map((e) => h('li', null,
        h('span', null, t(EVENT_TEXT[e.type] || e.type), e.type === 'date_changed' && e.data.to ? `: ${fmtDate(e.data.to)}` : '', (e.type === 'payment_claimed' || e.type === 'payment_confirmed') && e.data.amount ? `: ${money(e.data.amount)}` : ''),
        h('span', { class: 'when' }, fmtTime(e.at, { seconds: true })))))));
}

load();
setInterval(() => { if (document.visibilityState === 'visible' && !document.querySelector('dialog[open]')) load({ quiet: true }); }, 45000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && D) load({ quiet: true }); });
