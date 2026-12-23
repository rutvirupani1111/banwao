import { startPage, langPicker, api, t, $ } from './core.js?v=1';

await startPage();
$('#lang-slot').append(langPicker());

// A signed-in maker gets a direct way back to their orders.
api('GET', '/me?soft=1').then((r) => {
  if (!r.signedIn) return;
  const a = $('#signin');
  a.href = '/app';
  a.dataset.t = 'Open my orders';
  a.textContent = t('Open my orders');
}).catch(() => {});
