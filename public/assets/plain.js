import { startPage, $ } from './core.js?v=2';
await startPage();
const retry = $('#retry');
if (retry) retry.addEventListener('click', () => location.reload());
