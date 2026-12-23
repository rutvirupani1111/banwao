// Order rules shared by the customer pages and the maker's board.
import { line, text, exact, int, bool, oneOf } from './valid.js';
import { fail } from './http.js';

export const STATUSES = ['new', 'awaiting_advance', 'confirmed', 'preview_sent', 'changes_requested', 'approved', 'making', 'dispatched', 'delivered', 'cancelled'];
export const OPEN = STATUSES.filter((s) => s !== 'delivered' && s !== 'cancelled');

// The board's tabs. "Preview" holds orders whose preview is still to send, sent, or sent back for a change.
export const STAGES = {
  new: ['new'],
  advance: ['awaiting_advance'],
  preview: ['confirmed', 'preview_sent', 'changes_requested'],
  approved: ['approved'],
  making: ['making'],
  dispatched: ['dispatched'],
  delivered: ['delivered'],
  cancelled: ['cancelled'],
};
export const stageOf = (status) => Object.keys(STAGES).find((k) => STAGES[k].includes(status));

export const advanceFor = (total, pct) => (total ? Math.ceil((total * pct) / 100) : 0);

// ---------- Product options, as the maker sets them up ----------
const OPTION_TYPES = ['choice', 'text', 'photo', 'note'];

export function cleanOptions(raw) {
  if (!Array.isArray(raw)) return [];
  if (raw.length > 12) fail(400, 'invalid', { field: 'options', reason: 'too_many', max: 12 });
  const seen = new Set();
  return raw.map((o, i) => {
    const field = `options.${i}`;
    const type = oneOf(o && o.type, `${field}.type`, OPTION_TYPES);
    let id = typeof o.id === 'string' && /^[a-z0-9]{1,12}$/.test(o.id) ? o.id : `o${i + 1}`;
    while (seen.has(id)) id = `${id}x`.slice(-12);
    seen.add(id);
    const out = { id, type, label: line(o.label, `${field}.label`, { max: 40, required: true }), required: bool(o.required) };
    if (type === 'choice') {
      const choices = Array.isArray(o.choices) ? o.choices : [];
      if (choices.length < 2) fail(400, 'invalid', { field: `${field}.choices`, reason: 'too_few', min: 2 });
      if (choices.length > 20) fail(400, 'invalid', { field: `${field}.choices`, reason: 'too_many', max: 20 });
      out.choices = choices.map((c, j) => ({
        label: line(c && c.label, `${field}.choices.${j}.label`, { max: 50, required: true }),
        extra: int(c && c.extra !== undefined && c.extra !== '' ? c.extra : 0, `${field}.choices.${j}.extra`, { min: 0, max: 1000000 }),
      }));
    } else if (type === 'photo') {
      out.max = int(o.max || 1, `${field}.max`, { min: 1, max: 3 });
    } else {
      out.max = int(o.max || (type === 'text' ? 40 : 300), `${field}.max`, { min: 1, max: type === 'text' ? 200 : 1000 });
    }
    return out;
  });
}

// ---------- What the customer picked ----------
// input: { [optionId]: value } where a choice is its index, text is a string, photo is a list of upload ids.
// Returns the snapshot stored on the order, the photo ids to attach, and the price.
export function priceOrder(product, input, quantity) {
  const values = input && typeof input === 'object' ? input : {};
  const choices = [];
  const photoIds = [];
  let unit = product.price;
  for (const o of product.options || []) {
    const v = values[o.id];
    const field = `choice.${o.id}`;
    if (o.type === 'choice') {
      if (v === undefined || v === null || v === '') { if (o.required) fail(400, 'invalid', { field, reason: 'required' }); continue; }
      const idx = int(v, field, { min: 0, max: o.choices.length - 1 });
      const c = o.choices[idx];
      unit += c.extra;
      choices.push({ id: o.id, type: 'choice', label: o.label, value: c.label, extra: c.extra });
    } else if (o.type === 'text') {
      const s = exact(v, field, { max: o.max, required: o.required });
      if (s) choices.push({ id: o.id, type: 'text', label: o.label, value: s });
    } else if (o.type === 'note') {
      const s = text(v, field, { max: o.max, required: o.required });
      if (s) choices.push({ id: o.id, type: 'note', label: o.label, value: s });
    } else if (o.type === 'photo') {
      const list = Array.isArray(v) ? v : [];
      if (!list.length && o.required) fail(400, 'invalid', { field, reason: 'required' });
      if (list.length > o.max) fail(400, 'invalid', { field, reason: 'too_many', max: o.max });
      const ids = list.map((x) => int(x, field, { min: 1 }));
      photoIds.push(...ids);
      if (ids.length) choices.push({ id: o.id, type: 'photo', label: o.label, files: ids });
    }
  }
  return { choices, photoIds, unit, total: unit * quantity };
}

// ---------- How orders are shown ----------
export function phoneShow(p) {
  if (!p) return '';
  if (p.length === 12 && p.startsWith('91')) return `+91 ${p.slice(2, 7)} ${p.slice(7)}`;
  return `+${p}`;
}

export function fileUrl(f) {
  return f ? `/api/files/${f.id}/${f.access_key}` : null;
}

export function balanceOf(o) {
  return o.total === null || o.total === undefined ? null : Math.max(0, o.total - o.paid);
}

export function listItem(o) {
  return {
    id: o.id,
    number: o.number,
    status: o.status,
    stage: stageOf(o.status),
    kind: o.kind,
    title: o.kind === 'custom' ? o.request.slice(0, 80) : o.product_name,
    quantity: o.quantity,
    dueDate: o.due_date,
    customerName: o.customer_name,
    total: o.total,
    quotedTotal: o.quoted_total,
    advanceDue: o.advance_due,
    paid: o.paid,
    claims: o.claims || 0,
    source: o.source,
    createdAt: o.created_at,
    updatedAt: o.updated_at,
  };
}
