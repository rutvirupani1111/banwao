// State and small helpers shared by the maker's screens.
import { h, icon, t, api, toast, waLink, mount, errorText } from './core.js?v=1';

export const app = {
  me: null,
  counts: null,
  list: { stage: 'open', q: '', items: [], next: null, today: null, key: '' },
  nav: null, // set by app.js
};

export const isDemo = () => Boolean(app.me && app.me.shop.isDemo);
export const shop = () => app.me.shop;
export const shopUrl = () => `${location.origin}/${app.me.shop.slug}`;

export function go(path) { app.nav(path); }

export async function refreshCounts() {
  try {
    app.counts = await api('GET', '/orders/counts');
    window.dispatchEvent(new CustomEvent('counts'));
  } catch { /* the badge can wait */ }
}

export function pageHead(title, sub, ...tools) {
  return h('div', { class: 'page-head' }, h('div', { style: 'min-width:0' }, h('h1', null, title), sub ? h('p', { class: 'sub' }, sub) : null), tools.length ? h('div', { class: 'row-btns' }, tools) : null);
}

export function backLink(href, label) {
  return h('a', { class: 'btn btn-ghost back', href, 'data-nav': '' }, icon('back'), label);
}

// A WhatsApp button for a message to the customer. In the demo it explains instead of opening WhatsApp.
export function waButton(phone, text, label, cls = 'btn wa') {
  if (isDemo()) {
    return h('button', { class: cls, type: 'button', onclick: () => toast(t('WhatsApp is turned off in the demo. In your own shop this opens WhatsApp with the message ready.')) }, icon('chat'), label);
  }
  if (!phone) return h('button', { class: cls, type: 'button', disabled: true, title: t('No phone number') }, icon('chat'), label);
  return h('a', { class: cls, href: waLink(phone, text), target: '_blank', rel: 'noopener' }, icon('chat'), label);
}

export function callButton(phone) {
  if (isDemo()) return h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => toast(t('Calling is turned off in the demo.')) }, icon('phone'), t('Call'));
  if (!phone) return null;
  return h('a', { class: 'btn btn-secondary', href: `tel:+${phone}` }, icon('phone'), t('Call'));
}

export function errorBlock(err, retry) {
  return h('div', { class: 'errbox', role: 'alert' }, h('p', null, errorText(err)), retry ? h('button', { class: 'btn btn-secondary', type: 'button', onclick: retry }, icon('refresh'), t('Try again')) : null);
}

export function loading(n = 3) {
  return h('div', { 'aria-busy': 'true', 'aria-label': t('Loading') }, Array.from({ length: n }, () => h('div', { class: 'sk sk-slip', style: 'margin-bottom:10px' })));
}

export function flag(name) { try { return localStorage.getItem(`bw_${name}_${app.me.shop.id}`) === '1'; } catch { return false; } }
export function setFlag(name) { try { localStorage.setItem(`bw_${name}_${app.me.shop.id}`, '1'); } catch { /* ignore */ } }

export { mount };
