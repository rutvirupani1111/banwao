// The maker's app: loads the signed-in shop, draws the menu, and routes between screens.
import { startPage, h, mount, icon, t, api, langPicker, setLang, $, errorText, fmtTime } from './core.js?v=2';
import { app, isDemo, shopUrl, refreshCounts } from './app-core.js?v=2';
import { ordersView, newOrderView } from './app-orders.js?v=2';
import { calendarView, productsView, productEdit, settingsView, shareView, signOut } from './app-more.js?v=2';

await startPage();

const NAV = () => [
  ['/app', 'orders', t('Orders')],
  ['/app/calendar', 'calendar', t('Calendar')],
  ['/app/products', 'box', t('Products')],
  ['/app/settings', 'sliders', t('Settings')],
];

function current(path) {
  if (path === '/app' || path.startsWith('/app/orders') || path === '/app/new') return '/app';
  if (path.startsWith('/app/products')) return '/app/products';
  if (path.startsWith('/app/settings') || path.startsWith('/app/share')) return '/app/settings';
  return path;
}

function badgeCount() {
  const c = app.counts;
  return c ? (c.stages.new || 0) + (c.claims || 0) : 0;
}

// The menu, redrawn on every route and when counts change.
function drawNav() {
  const here = current(location.pathname);
  const n = badgeCount();
  mount($('#side-nav'), NAV().map(([href, ic, label]) => h('a', { href, 'data-nav': '', 'aria-current': here === href ? 'page' : null },
    icon(ic), label, href === '/app' && n ? h('span', { class: 'side-nav-count', 'aria-label': t('{n} to act on', { n }) }, String(n)) : null)),
  h('a', { href: '/app/share', 'data-nav': '', 'aria-current': location.pathname === '/app/share' ? 'page' : null }, icon('share'), t('Share your link')));
  mount($('#bnav'), NAV().map(([href, ic, label]) => h('a', { href, 'data-nav': '', 'aria-current': here === href ? 'page' : null },
    icon(ic), h('span', null, label), href === '/app' && n ? h('span', { class: 'count', 'aria-label': t('{n} to act on', { n }) }, String(n)) : null)));
}

// The parts that change only with the language or the shop name.
function drawShell() {
  const S = app.me.shop;
  drawNav();
  $('#side-shop').textContent = S.name;
  $('#top-shop').textContent = S.name;
  const viewShop = () => h('a', { class: 'btn btn-secondary', href: `${shopUrl()}?fresh=1`, target: '_blank', rel: 'noopener' }, icon('eye'), h('span', null, t('View my page')));
  mount($('#side-foot'), viewShop(), langPicker(onLang), isDemo() ? h('a', { class: 'btn btn-primary', href: '/signup' }, t('Create your free shop'))
    : h('button', { class: 'btn btn-ghost', type: 'button', onclick: signOut }, icon('out'), t('Sign out')));
  mount($('#top-tools'), h('a', { class: 'btn btn-secondary btn-icon', href: `${shopUrl()}?fresh=1`, target: '_blank', rel: 'noopener', 'aria-label': t('View my page') }, icon('eye')), langPicker(onLang));
  if (isDemo()) {
    mount($('#banner'), h('div', { class: 'banner banner-demo' },
      h('span', null, t('Demo shop with sample orders. It is deleted {time}.', { time: fmtTime(app.me.demoEndsAt) })),
      h('a', { href: `${shopUrl()}?fresh=1`, target: '_blank', rel: 'noopener' }, t('Open the customer page')),
      h('a', { href: '/signup' }, t('Make my own shop'))));
  }
}

function onLang(l) {
  api('POST', '/account/lang', { lang: l }).catch(() => {});
  drawShell();
  route();
}

export function nav(path, { replace = false } = {}) {
  if (path === location.pathname + location.search + location.hash) { route(); return; }
  history[replace ? 'replaceState' : 'pushState'](null, '', path);
  route();
}
app.nav = nav;

let lastPath = '';
function route() {
  const path = location.pathname.replace(/\/+$/, '') || '/app';
  const prev = lastPath;
  lastPath = path;
  if (prev === '/app' && path !== '/app') app.list.scroll = window.scrollY;
  drawNav();
  const m = path.match(/^\/app\/orders\/(\d+)$/);
  const isOrders = path === '/app' || Boolean(m);
  const keepList = isOrders && (prev === '/app' || /^\/app\/orders\/\d+$/.test(prev));
  if (!keepList) mount($('#view'));
  if (path === '/app') ordersView(null);
  else if (m) ordersView(Number(m[1]));
  else if (path === '/app/new') newOrderView();
  else if (path === '/app/calendar') calendarView();
  else if (path === '/app/products') productsView();
  else if (path === '/app/products/new') productEdit(null);
  else if (/^\/app\/products\/\d+$/.test(path)) productEdit(Number(path.split('/').pop()));
  else if (path === '/app/settings') settingsView();
  else if (path === '/app/share') shareView();
  else { history.replaceState(null, '', '/app'); ordersView(null); }
  const wide = window.matchMedia('(min-width: 1120px)').matches;
  if (path === '/app' && /^\/app\/orders\/\d+$/.test(prev) && !wide) requestAnimationFrame(() => window.scrollTo(0, app.list.scroll || 0));
  else if (!(keepList && wide)) window.scrollTo(0, 0);
  if (prev) $('#view').focus({ preventScroll: true });
}

document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-nav]');
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin) return;
  e.preventDefault();
  nav(url.pathname + url.search + url.hash);
});
window.addEventListener('popstate', route);
window.addEventListener('counts', () => drawNav());
window.addEventListener('shopchange', () => drawShell());

async function boot() {
  try {
    app.me = await api('GET', '/me');
  } catch (err) {
    if (err.status === 401) { location.replace('/login'); return; }
    mount($('#view'), h('div', { class: 'errbox', role: 'alert', style: 'margin-top:20px' }, h('p', null, errorText(err)),
      h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => location.reload() }, icon('refresh'), t('Try again'))));
    return;
  }
  let saved = null;
  try { saved = localStorage.getItem('bw_lang'); } catch { /* ignore */ }
  if (!saved && app.me.user.lang && app.me.user.lang !== 'en') await setLang(app.me.user.lang);
  app.list.today = app.me.today;
  await refreshCounts();
  drawShell();
  route();
  setInterval(() => { if (document.visibilityState === 'visible') refreshCounts(); }, 60000);
}
boot();
