import { startPage, $ } from './core.js?v=1';
await startPage();
const retry = $('#retry');
if (retry) retry.addEventListener('click', () => location.reload());
