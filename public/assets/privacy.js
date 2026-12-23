import { startPage, langPicker, $ } from './core.js?v=1';
await startPage();
$('#lang-slot').append(langPicker());
