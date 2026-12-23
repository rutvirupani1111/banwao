// Makes a private copy of the sample shop for this visitor, then opens the maker's board.
import { startPage, langPicker, api, errorText, h, mount, t, $ } from './core.js?v=1';

await startPage();
$('#lang-slot').append(langPicker());
const box = $('#box');

async function start() {
  try {
    await api('POST', '/demo/start', {});
    location.replace('/app?welcome=1');
  } catch (err) {
    mount(box,
      h('h1', null, t('The demo could not open')),
      h('p', { class: 'muted', style: 'margin:8px 0 18px' }, errorText(err)),
      h('div', { class: 'row-btns' },
        h('button', { class: 'btn btn-primary', type: 'button', onclick: () => { mount(box, h('div', { class: 'big-spin', 'aria-hidden': 'true' }), h('h1', null, t('Opening your demo shop'))); start(); } }, t('Try again')),
        h('a', { class: 'btn btn-secondary', href: '/' }, t('Go to the home page'))));
  }
}
start();
