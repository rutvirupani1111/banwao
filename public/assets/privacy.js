import { startPage, langPicker, $ } from './core.js?v=2';
await startPage();
$('#lang-slot').append(langPicker());
