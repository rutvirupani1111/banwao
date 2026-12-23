// Makes a private copy of the sample shop for this visitor, then opens the maker's board.
import { startPage, langPicker, api, errorText, h, mount, t, $ } from './core.js?v=2';

await startPage();
$('#lang-slot').append(langPicker());
const box = $('#box');

async function start(force) {
  // Someone who already has a demo keeps it. Someone signed in to a real shop is asked first,
  // because opening a demo signs them out of their shop on this phone.
  if (!force) {
    const me = await api('GET', '/me?soft=1').catch(() => ({ signedIn: false }));
    if (me.signedIn && me.isDemo) { location.replace('/app'); return; }
    if (me.signedIn) {
      mount(box,
        h('h1', null, t('You are signed in to {shop}', { shop: me.shopName })),
        h('p', { class: 'muted', style: 'margin:8px 0 18px' }, t('Opening the demo signs you out of your shop on this phone.')),
        h('div', { class: 'row-btns' },
          h('a', { class: 'btn btn-primary', href: '/app' }, t('Go to my shop')),
          h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => { mount(box, h('div', { class: 'big-spin', 'aria-hidden': 'true' }), h('h1', null, t('Opening your demo shop'))); start(true); } }, t('Open the demo anyway'))));
      return;
    }
  }
  try {
    await api('POST', '/demo/start', {});
    location.replace('/app?welcome=1');
  } catch (err) {
    mount(box,
      h('h1', null, t('The demo could not open')),
      h('p', { class: 'muted', style: 'margin:8px 0 18px' }, errorText(err)),
      h('div', { class: 'row-btns' },
        h('button', { class: 'btn btn-primary', type: 'button', onclick: () => { mount(box, h('div', { class: 'big-spin', 'aria-hidden': 'true' }), h('h1', null, t('Opening your demo shop'))); start(true); } }, t('Try again')),
        h('a', { class: 'btn btn-secondary', href: '/' }, t('Go to the home page'))));
  }
}
start();
