import { startPage, langPicker, $ } from './core.js?v=3';
await startPage();
$('#lang-slot').append(langPicker());
