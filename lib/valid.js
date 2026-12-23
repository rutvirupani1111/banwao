// Input checks. Each one returns a clean value or throws a 400 that names the field.
import { fail } from './http.js';

// Characters nobody can see and that can hide or reorder text: controls, bidi overrides and
// isolates, zero-width space, BOM, soft hyphen, private use. Kept: tab, line breaks and
// ZWNJ/ZWJ (U+200C/U+200D), which Hindi, Gujarati and other Indian scripts need.
const HIDDEN = /(?![\t\n\u200C\u200D])[\p{Cc}\p{Co}\u00AD\u061C\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/gu;

const bad = (field, reason, extra = {}) => fail(400, 'invalid', { field, reason, ...extra });
export const chars = (s) => [...s].length;
// Letters as a person counts them: क्ष or a flag emoji is one, though it is several code points.
const SEG = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('en', { granularity: 'grapheme' }) : null;
export const letters = (s) => (SEG ? [...SEG.segment(s)].length : chars(s));

// One line of text: hidden characters removed, runs of spaces made one.
export function line(v, field, { max = 80, min = 0, required = false } = {}) {
  let s = typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v);
  s = s.replace(/\r\n?|\n/g, ' ').replace(HIDDEN, '').replace(/\s+/g, ' ').trim();
  if (!s && (required || min > 0)) bad(field, 'required');
  if (chars(s) > max) bad(field, 'too_long', { max });
  if (s && chars(s) < min) bad(field, 'too_short', { min });
  return s;
}

// Several lines: line breaks kept, at most one empty line in a row.
export function text(v, field, { max = 1000, required = false } = {}) {
  let s = typeof v === 'string' ? v : '';
  s = s.replace(/\r\n?/g, '\n').replace(HIDDEN, '').replace(/[^\S\n]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!s && required) bad(field, 'required');
  if (chars(s) > max) bad(field, 'too_long', { max });
  return s;
}

// Text to print on the product: kept exactly as typed, in any script. Only hidden characters
// that could fake the spelling are removed, and the ends are trimmed.
export function exact(v, field, { max = 60, required = false } = {}) {
  let s = typeof v === 'string' ? v : '';
  s = s.replace(/\r\n?/g, '\n').replace(HIDDEN, '').trim();
  if (!s && required) bad(field, 'required');
  if (letters(s) > max || chars(s) > max * 8) bad(field, 'too_long', { max });
  return s;
}

export function int(v, field, { min = 0, max = 1e9, required = true } = {}) {
  if ((v === '' || v === null || v === undefined) && !required) return null;
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\s*-?\d+\s*$/.test(v) ? Number(v) : NaN;
  if (!Number.isInteger(n)) bad(field, required && (v === '' || v === null || v === undefined) ? 'required' : 'format');
  if (n < min || n > max) bad(field, 'range', { min, max });
  return n;
}

export const bool = (v) => v === true || v === 'true' || v === 1 || v === '1';

export function oneOf(v, field, list) {
  if (!list.includes(v)) bad(field, 'format');
  return v;
}

export function email(v, field = 'email') {
  const s = line(v, field, { max: 254, required: true }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) bad(field, 'format');
  return s;
}

export function password(v, field = 'password') {
  const s = typeof v === 'string' ? v : '';
  if (!s) bad(field, 'required');
  if (s.length < 8) bad(field, 'too_short', { min: 8 });
  if (s.length > 200) bad(field, 'too_long', { max: 200 });
  return s;
}

// Phone numbers are stored as digits with the country code: 919876543210.
// A 10-digit Indian mobile number may be typed with or without +91 or a leading 0.
export function phone(v, field = 'phone', { required = true } = {}) {
  const raw = typeof v === 'string' ? v.trim() : '';
  if (!raw) { if (required) bad(field, 'required'); return ''; }
  const plus = raw.startsWith('+');
  let d = raw.replace(/[\s().-]/g, '').replace(/^\+/, '');
  if (!/^\d+$/.test(d)) bad(field, 'format');
  if (!plus && d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10 && /^[6-9]/.test(d)) return '91' + d;
  if (d.length === 12 && d.startsWith('91') && /^[6-9]/.test(d.slice(2))) return d;
  if (plus && d.length >= 8 && d.length <= 15 && !d.startsWith('0')) return d;
  return bad(field, 'format');
}

export function day(v, field = 'date') {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) bad(field, s ? 'format' : 'required');
  const d = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) bad(field, 'format');
  return s;
}

export const RESERVED = new Set(['api', 'app', 'login', 'signup', 'reset', 'demo', 'o', 's', 'privacy', 'terms', 'help',
  'assets', 'static', 'admin', 'about', 'settings', 'account', 'shop', 'shops', 'order', 'orders', 'status', 'banwao',
  'www', 'mail', 'support', 'blog', 'pricing', 'robots', 'sitemap', 'favicon', 'manifest', 'sw', 'offline', 'index',
  'new', 'null', 'undefined', 'test', 'official']);

export function slug(v, field = 'slug') {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (!s) bad(field, 'required');
  if (s.length < 3) bad(field, 'too_short', { min: 3 });
  if (s.length > 40) bad(field, 'too_long', { max: 40 });
  if (!/^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(s) || s.includes('--')) bad(field, 'format');
  if (RESERVED.has(s) || s.startsWith('demo-')) bad(field, 'reserved');
  return s;
}

export function upi(v, field = 'upi_id') {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) return '';
  if (s.length > 100 || !/^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,63}$/.test(s)) bad(field, 'format');
  return s;
}

// The reference number of a payment: 12 digits for UPI and IMPS, 16 to 22 letters and digits for NEFT.
export function utr(v, field = 'utr') {
  const s = (typeof v === 'string' ? v : '').replace(/[\s-]/g, '').toUpperCase();
  if (!s) bad(field, 'required');
  if (!/^([0-9]{12}|[A-Z0-9]{16,22})$/.test(s)) bad(field, 'format');
  return s;
}

export function instagram(v, field = 'instagram') {
  let s = typeof v === 'string' ? v.trim() : '';
  s = s.replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/^@/, '').replace(/\/.*$/, '');
  if (s && !/^[A-Za-z0-9._]{1,30}$/.test(s)) bad(field, 'format');
  return s;
}
