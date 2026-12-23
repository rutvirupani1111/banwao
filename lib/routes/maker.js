// The maker's side: the order board, one order, actions on it, products, dates, settings.
// Every query is scoped to the signed-in maker's shop id.
import { sql, one, transaction } from '../db.js';
import { send, fail, readJson, originOf, ipHash } from '../http.js';
import { limit } from '../rate.js';
import { token } from '../auth.js';
import { line, text, int, bool, day, phone, oneOf, utr as utrOf, upi as upiOf, slug as slugOf, instagram as igOf } from '../valid.js';
import { STAGES, OPEN, listItem, priceOrder, cleanOptions, advanceFor, phoneShow, fileUrl, balanceOf, stageOf } from '../orders.js';
import { dayStates, todayIn, addDays, leadFor, availability } from '../dates.js';
import { qrSvg } from '../qr.js';
import { parseChat, aiEnabled } from '../ai.js';
import { DEMO_LIMITS } from '../demo.js';
import { saveUpload } from './files.js';
import { shopSettings } from './auth.js';

const PAGE = 30;

// ---------- Board ----------

function encodeCursor(o, byDue) {
  return Buffer.from(JSON.stringify(byDue ? [o.due_date, o.id] : [o.updated_at, o.id])).toString('base64url');
}
function decodeCursor(c) {
  try {
    const v = JSON.parse(Buffer.from(String(c), 'base64url').toString('utf8'));
    if (Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' && Number.isInteger(v[1])) return v;
  } catch { /* fall through */ }
  return fail(400, 'bad_request');
}

export async function listOrders(req, res, params, m) {
  const stage = req.query.stage || 'open';
  const statuses = stage === 'open' ? OPEN : stage === 'all' ? Object.values(STAGES).flat() : STAGES[stage];
  if (!statuses) fail(400, 'bad_request');
  const byDue = !['delivered', 'cancelled', 'all'].includes(stage);
  const args = [m.shop.id, statuses.join(',')];
  let where = `o.shop_id = $1 and o.status = any(string_to_array($2, ','))`;
  const q = line(req.query.q, 'q', { max: 60 });
  if (q) {
    const digits = q.replace(/\D/g, '');
    args.push(`%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    let cond = `o.customer_name ilike $${args.length} escape '\\' or o.product_name ilike $${args.length} escape '\\'`;
    if (/^#?\d{1,7}$/.test(q)) { args.push(Number(digits)); cond += ` or o.number = $${args.length}`; }
    if (digits.length >= 4) { args.push(`%${digits}`); cond += ` or o.customer_phone like $${args.length}`; }
    where += ` and (${cond})`;
  }
  if (req.query.cursor) {
    const [k, id] = decodeCursor(req.query.cursor);
    args.push(k, id);
    where += byDue
      ? ` and (o.due_date, o.id) > ($${args.length - 1}::date, $${args.length})`
      : ` and (o.updated_at, o.id) < ($${args.length - 1}::timestamptz, $${args.length})`;
  }
  const order = byDue ? 'o.due_date asc, o.id asc' : 'o.updated_at desc, o.id desc';
  const rows = await sql(
    `select o.*, (select count(*)::int from payments p where p.order_id = o.id and p.state = 'claimed') as claims
       from orders o where ${where} order by ${order} limit ${PAGE + 1}`,
    args
  );
  const more = rows.length > PAGE;
  const page = rows.slice(0, PAGE);
  send(res, 200, { orders: page.map(listItem), next: more ? encodeCursor(page[page.length - 1], byDue) : null, today: todayIn(m.shop.timezone) });
}

export async function orderCounts(req, res, params, m) {
  const today = todayIn(m.shop.timezone);
  const [byStatus, extra] = await Promise.all([
    sql('select status, count(*)::int as n from orders where shop_id = $1 group by status', [m.shop.id]),
    one(
      `select (select count(*)::int from payments p join orders o on o.id = p.order_id where p.shop_id = $1 and p.state = 'claimed' and o.status <> 'cancelled') as claims,
              (select count(*)::int from orders where shop_id = $1 and due_date < $2 and status = any(string_to_array($3, ','))) as late,
              (select count(*)::int from orders where shop_id = $1 and due_date = $2 and status = any(string_to_array($3, ','))) as due_today`,
      [m.shop.id, today, OPEN.join(',')]
    ),
  ]);
  const stages = Object.fromEntries(Object.keys(STAGES).map((k) => [k, 0]));
  const statuses = {};
  for (const r of byStatus) { stages[stageOf(r.status)] += r.n; statuses[r.status] = r.n; }
  stages.open = OPEN.reduce((a, s) => a + (statuses[s] || 0), 0);
  send(res, 200, { stages, statuses, claims: extra.claims, late: extra.late, dueToday: extra.due_today, today });
}

// ---------- One order ----------

async function loadOrder(m, id) {
  const o = await one('select * from orders where id = $1 and shop_id = $2', [int(id, 'id', { min: 1 }), m.shop.id]);
  if (!o) fail(404, 'not_found');
  return o;
}

async function orderDetail(req, m, o) {
  const [files, previews, payments, events] = await Promise.all([
    sql('select id, access_key, purpose from files where order_id = $1 and shop_id = $2', [o.id, m.shop.id]),
    sql('select * from previews where order_id = $1 and shop_id = $2 order by version', [o.id, m.shop.id]),
    sql('select * from payments where order_id = $1 and shop_id = $2 order by id', [o.id, m.shop.id]),
    sql('select at, actor, type, data from order_events where order_id = $1 and shop_id = $2 order by id', [o.id, m.shop.id]),
  ]);
  const url = new Map(files.map((f) => [f.id, fileUrl(f)]));
  return {
    ...listItem(o),
    productId: o.product_id,
    choices: o.choices.map((c) => (c.type === 'photo' ? { ...c, files: (c.files || []).map((x) => url.get(x)).filter(Boolean) } : c)),
    request: o.request,
    budget: o.budget,
    fulfilment: o.fulfilment,
    phone: o.customer_phone || '',
    phoneShow: phoneShow(o.customer_phone),
    address: o.customer_address || '',
    note: o.customer_note,
    balance: balanceOf(o),
    revisionsUsed: o.revisions_used,
    revisionsMax: m.shop.revisions,
    cancelReason: o.cancel_reason,
    dispatchNote: o.dispatch_note,
    piiDeletedAt: o.pii_deleted_at,
    deliveredAt: o.delivered_at,
    statusUrl: `${originOf(req)}/o/${o.status_token}`,
    previews: previews.map((p) => ({
      id: p.id, version: p.version, note: p.note, images: p.file_ids.map((x) => url.get(x)).filter(Boolean),
      response: p.response, responseNote: p.response_note, respondedAt: p.responded_at, createdAt: p.created_at,
    })),
    payments: payments.map((p) => ({ id: p.id, amount: p.amount, utr: p.utr, method: p.method, state: p.state, by: p.created_by, at: p.created_at, decidedAt: p.decided_at })),
    events,
  };
}

export async function getOrder(req, res, { id }, m) {
  const o = await loadOrder(m, id);
  send(res, 200, { order: await orderDetail(req, m, o), shop: { advancePercent: m.shop.advance_percent, isDemo: m.shop.is_demo } });
}

// Moves an order from one of `from` to `to` (null keeps the status), with extra column updates,
// and writes the history line, in one statement. A "?" in a set clause takes the next value.
async function move(m, id, from, to, set, setArgs, type, data) {
  const args = [id, m.shop.id, to, from.join(','), type, JSON.stringify(data || {})];
  let next = 0;
  const extra = set.map((clause) => `, ${clause.replace('?', () => { args.push(setArgs[next++]); return `$${args.length}`; })}`).join('');
  const rows = await sql(
    `with u as (
       update orders set status = coalesce($3::text, status), updated_at = now()${extra}
        where id = $1 and shop_id = $2 and status = any(string_to_array($4, ','))
       returning *
     ), e as (
       insert into order_events (shop_id, order_id, actor, type, data) select shop_id, id, 'maker', $5::text, $6::jsonb from u
     )
     select * from u`,
    args
  );
  if (!rows[0]) fail(409, 'stale_state');
  return rows[0];
}

export async function orderAction(req, res, { id: rawId }, m) {
  const o = await loadOrder(m, rawId);
  const id = o.id;
  const b = await readJson(req);
  const action = String(b.action || '');
  const today = todayIn(m.shop.timezone);

  switch (action) {
    case 'accept': {
      const total = int(b.total, 'total', { min: 0, max: 100000000 });
      const advance = int(b.advance === undefined || b.advance === '' ? advanceFor(total, m.shop.advance_percent) : b.advance, 'advance', { min: 0, max: total });
      const to = advance > o.paid ? 'awaiting_advance' : 'confirmed';
      await move(m, id, ['new'], to, ['total = ?::int', 'advance_due = ?::int'], [total, advance], 'accepted', { total, advance });
      break;
    }
    case 'decline':
    case 'cancel': {
      const reason = line(b.reason, 'reason', { max: 300 });
      await move(m, id, action === 'decline' ? ['new'] : OPEN, 'cancelled', ['cancel_reason = ?::text'], [reason], action === 'decline' ? 'declined' : 'cancelled', { reason });
      break;
    }
    case 'set_price': {
      if (o.status === 'new' || o.status === 'cancelled' || o.status === 'delivered') fail(409, 'stale_state');
      const total = int(b.total, 'total', { min: 0, max: 100000000 });
      const advance = int(b.advance, 'advance', { min: 0, max: total });
      const to = o.status === 'awaiting_advance' && o.paid >= advance ? 'confirmed' : null;
      await move(m, id, [o.status], to, ['total = ?::int', 'advance_due = ?::int'], [total, advance], 'price_changed', { total, advance });
      break;
    }
    case 'confirm_payment':
    case 'reject_payment': {
      const pid = int(b.paymentId, 'paymentId', { min: 1 });
      const confirm = action === 'confirm_payment';
      const rows = await sql(
        `with p as (
           update payments set state = $4, decided_at = now()
            where id = $1 and order_id = $2 and shop_id = $3 and state = 'claimed' returning amount, utr
         ), u as (
           update orders o set paid = o.paid + case when $4 = 'confirmed' then p.amount else 0 end, updated_at = now(),
                  status = case when $4 = 'confirmed' and o.status = 'awaiting_advance' and o.paid + p.amount >= coalesce(o.advance_due, 0)
                                then 'confirmed' else o.status end
             from p where o.id = $2 and o.shop_id = $3 returning o.id, o.shop_id
         ), e as (
           insert into order_events (shop_id, order_id, actor, type, data)
           select u.shop_id, u.id, 'maker', $5, jsonb_build_object('amount', p.amount, 'utr', right(p.utr, 4)) from u, p
         )
         select * from u`,
        [pid, id, m.shop.id, confirm ? 'confirmed' : 'rejected', confirm ? 'payment_confirmed' : 'payment_rejected']
      );
      if (!rows[0]) fail(409, 'stale_state');
      break;
    }
    case 'record_payment': {
      if (o.status === 'new') fail(409, 'stale_state');
      const amount = int(b.amount, 'amount', { min: 1, max: 100000000 });
      const method = oneOf(b.method || 'upi', 'method', ['upi', 'cash', 'bank', 'other']);
      const ref = b.utr ? utrOf(b.utr) : '';
      try {
        await transaction([
          [`insert into payments (shop_id, order_id, amount, utr, method, state, created_by, decided_at) values ($1, $2, $3, $4, $5, 'confirmed', 'maker', now())`, [m.shop.id, id, amount, ref, method]],
          [`update orders set paid = paid + $3, updated_at = now(),
              status = case when status = 'awaiting_advance' and paid + $3 >= coalesce(advance_due, 0) then 'confirmed' else status end
             where id = $1 and shop_id = $2`, [id, m.shop.id, amount]],
          [`insert into order_events (shop_id, order_id, actor, type, data) values ($1, $2, 'maker', 'payment_recorded', $3::jsonb)`, [m.shop.id, id, JSON.stringify({ amount, method })]],
        ]);
      } catch (err) {
        if (err.pgCode === '23505') fail(409, 'utr_used');
        throw err;
      }
      break;
    }
    case 'send_preview': {
      const files = Array.isArray(b.files) ? b.files.map((x) => int(x, 'files', { min: 1 })) : [];
      if (!files.length) fail(400, 'invalid', { field: 'files', reason: 'required' });
      if (files.length > 4) fail(400, 'invalid', { field: 'files', reason: 'too_many', max: 4 });
      const note = text(b.note, 'note', { max: 500 });
      const ok = await one(`select count(*)::int as n from files where id = any($1::bigint[]) and shop_id = $2 and purpose = 'preview' and order_id is null`, [files, m.shop.id]);
      if (ok.n !== new Set(files).size) fail(400, 'invalid', { field: 'files', reason: 'expired' });
      const rows = await sql(
        `with o as (select id, shop_id from orders where id = $1 and shop_id = $2 and status = any(string_to_array($5, ',')) for update),
         p as (insert into previews (shop_id, order_id, version, note, file_ids)
               select o.shop_id, o.id, (select coalesce(max(version), 0) + 1 from previews where order_id = $1), $3, $4::bigint[] from o
               returning id, version),
         f as (update files set order_id = $1 where id = any($4::bigint[]) and shop_id = $2 and order_id is null and exists (select 1 from p)),
         u as (update orders set status = 'preview_sent', updated_at = now() where id = $1 and shop_id = $2 and exists (select 1 from p) returning id),
         e as (insert into order_events (shop_id, order_id, actor, type, data) select $2, $1, 'maker', 'preview_sent', jsonb_build_object('version', p.version) from p)
         select version from p`,
        [id, m.shop.id, note, files, ['awaiting_advance', 'confirmed', 'preview_sent', 'changes_requested'].join(',')]
      );
      if (!rows[0]) fail(409, 'stale_state');
      break;
    }
    case 'start_making':
      await move(m, id, ['awaiting_advance', 'confirmed', 'preview_sent', 'changes_requested', 'approved'], 'making', [], [], 'making', { approved: o.status === 'approved' });
      break;
    case 'dispatch': {
      const note = line(b.note, 'note', { max: 300 });
      await move(m, id, ['making', 'approved', 'confirmed'], 'dispatched', ['dispatch_note = ?::text'], [note], 'dispatched', { note, pickup: o.fulfilment === 'pickup' });
      break;
    }
    case 'deliver':
      await move(m, id, ['dispatched', 'making'], 'delivered', ['delivered_at = now()'], [], 'delivered', {});
      break;
    case 'change_date': {
      if (!OPEN.includes(o.status)) fail(409, 'stale_state');
      const to = day(b.date);
      if (to < today) fail(400, 'invalid', { field: 'date', reason: 'range' });
      if (to !== o.due_date && !bool(b.force)) {
        const [st] = await dayStates(m.shop, to, 1);
        if (st.state !== 'open') fail(409, st.state === 'full' ? 'date_full' : 'date_closed', { booked: st.booked });
      }
      await move(m, id, OPEN, null, ['due_date = ?::date'], [to], 'date_changed', { from: o.due_date, to });
      break;
    }
    case 'edit_details': {
      if (o.pii_deleted_at) fail(409, 'stale_state');
      const fulfilment = oneOf(b.fulfilment || o.fulfilment, 'fulfilment', ['delivery', 'pickup']);
      const name = line(b.name, 'name', { max: 80, required: true });
      const tel = phone(b.phone, 'phone', { required: false }) || null;
      const address = fulfilment === 'delivery' ? text(b.address, 'address', { max: 400 }) || null : null;
      const note = text(b.note, 'note', { max: 1000 });
      await move(m, id, [o.status], null,
        ['customer_name = ?::text', 'customer_phone = ?::text', 'customer_address = ?::text', 'customer_note = ?::text', 'fulfilment = ?::text'],
        [name, tel, address, note, fulfilment], 'details_changed', {});
      break;
    }
    case 'delete_pii':
      if (o.pii_deleted_at) fail(409, 'stale_state');
      await move(m, id, ['delivered', 'cancelled'], null, ['customer_phone = null', 'customer_address = null', 'pii_deleted_at = now()'], [], 'pii_deleted', {});
      break;
    default:
      fail(400, 'bad_request');
  }
  const fresh = await loadOrder(m, id);
  send(res, 200, { order: await orderDetail(req, m, fresh) });
}

// ---------- A new order typed in by the maker (from a DM or a call) ----------

export async function createOrder(req, res, params, m) {
  await limit([{ key: `mo:u:h:${m.user.id}`, max: 120, window: 3600 }]);
  const b = await readJson(req);
  if (m.shop.is_demo) {
    const n = await one('select count(*)::int as n from orders where shop_id = $1', [m.shop.id]);
    if (n.n >= DEMO_LIMITS.orders) fail(409, 'demo_limit');
  }
  const kind = oneOf(b.kind, 'kind', ['product', 'custom']);
  let product = null;
  let priced = { choices: [], photoIds: [], total: null };
  let quantity = 1;
  let request = '';
  if (kind === 'product') {
    product = await one('select * from products where id = $1 and shop_id = $2', [int(b.productId, 'productId', { min: 1 }), m.shop.id]);
    if (!product) fail(404, 'product_gone');
    quantity = int(b.quantity === undefined ? 1 : b.quantity, 'quantity', { min: 1, max: 999 });
    priced = priceOrder(product, b.choices, quantity);
  } else {
    request = text(b.request, 'request', { max: 2000, required: true });
  }
  const fulfilment = oneOf(b.fulfilment, 'fulfilment', ['delivery', 'pickup']);
  const name = line(b.name, 'name', { max: 80, required: true });
  const tel = phone(b.phone, 'phone', { required: false }) || null;
  const address = fulfilment === 'delivery' ? text(b.address, 'address', { max: 400 }) || null : null;
  const note = text(b.note, 'note', { max: 1000 });
  const due = day(b.date);
  const today = todayIn(m.shop.timezone);
  if (due < today) fail(400, 'invalid', { field: 'date', reason: 'range' });
  if (!bool(b.force)) {
    const [st] = await dayStates(m.shop, due, 1);
    if (st.state !== 'open') fail(409, st.state === 'full' ? 'date_full' : 'date_closed', { booked: st.booked });
  }
  const total = int(b.total, 'total', { min: 0, max: 100000000, required: false });
  const advance = total === null ? null : int(b.advance === undefined || b.advance === '' ? advanceFor(total, m.shop.advance_percent) : b.advance, 'advance', { min: 0, max: total });
  const paidNow = total === null ? 0 : int(b.paid || 0, 'paid', { min: 0, max: total });
  const status = total === null ? 'new' : paidNow >= advance ? 'confirmed' : 'awaiting_advance';
  const tok = token(16);
  const [, rows] = await transaction([
    ['select id from shops where id = $1 for update', [m.shop.id]],
    [`insert into orders (shop_id, number, status, kind, product_id, product_name, choices, quantity, request, due_date, fulfilment,
        customer_name, customer_phone, customer_address, customer_note, quoted_total, total, advance_due, paid, status_token, source)
      values ($1, (select coalesce(max(number), 1000) + 1 from orders where shop_id = $1), $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10,
        $11, $12, $13, $14, $15, $16, $17, $18, $19, 'manual')
      returning id, number`,
      [m.shop.id, status, kind, product ? product.id : null, product ? product.name : '', JSON.stringify(priced.choices), quantity, request, due, fulfilment,
        name, tel, address, note, priced.total, total, advance, paidNow, tok]],
    [`insert into order_events (shop_id, order_id, actor, type, data)
      select $1, id, 'maker', 'created', '{}'::jsonb from orders where status_token = $2`, [m.shop.id, tok]],
    [`insert into payments (shop_id, order_id, amount, method, state, created_by, decided_at)
      select $1, id, $3, 'other', 'confirmed', 'maker', now() from orders where status_token = $2 and $3::int > 0`, [m.shop.id, tok, paidNow]],
  ]);
  send(res, 201, { order: { id: rows[0].id, number: rows[0].number } });
}

// ---------- Uploads by the maker ----------

export async function makerUpload(req, res, params, m) {
  await limit([
    { key: `mu:u:h:${m.user.id}`, max: 120, window: 3600 },
    ...(m.shop.is_demo ? [{ key: `up:shop:d:${m.shop.id}`, max: DEMO_LIMITS.uploads, window: 86400 }] : []),
  ]);
  const body = await readJson(req);
  const purpose = oneOf(body.purpose, 'purpose', ['product', 'preview', 'reference']);
  send(res, 201, { file: await saveUpload(m.shop, body, purpose) });
}

// ---------- Products ----------

function makerProduct(p) {
  return {
    id: p.id, name: p.name, description: p.description, price: p.price, priceFrom: p.price_from, leadDays: p.lead_days,
    maxQty: p.max_qty, options: p.options, active: p.active, position: p.position,
    photoId: p.photo_id, photo: p.photo_key ? `/api/files/${p.photo_id}/${p.photo_key}` : null,
  };
}

export async function listProducts(req, res, params, m) {
  const rows = await sql(
    `select p.*, f.access_key as photo_key from products p left join files f on f.id = p.photo_id
      where p.shop_id = $1 order by p.position, p.id`,
    [m.shop.id]
  );
  send(res, 200, { products: rows.map(makerProduct) });
}

async function productInput(m, b) {
  const photoId = b.photoId ? int(b.photoId, 'photoId', { min: 1 }) : null;
  if (photoId) {
    const f = await one(`select id from files where id = $1 and shop_id = $2 and purpose = 'product'`, [photoId, m.shop.id]);
    if (!f) fail(400, 'invalid', { field: 'photoId', reason: 'expired' });
  }
  return {
    name: line(b.name, 'name', { max: 80, required: true }),
    description: text(b.description, 'description', { max: 500 }),
    price: int(b.price, 'price', { min: 0, max: 1000000 }),
    priceFrom: bool(b.priceFrom),
    leadDays: int(b.leadDays, 'leadDays', { min: 0, max: 180, required: false }),
    maxQty: int(b.maxQty === undefined || b.maxQty === '' ? 10 : b.maxQty, 'maxQty', { min: 1, max: 999 }),
    options: cleanOptions(b.options),
    active: b.active === undefined ? true : bool(b.active),
    photoId,
  };
}

export async function createProduct(req, res, params, m) {
  const p = await productInput(m, await readJson(req));
  const n = await one('select count(*)::int as n from products where shop_id = $1', [m.shop.id]);
  if (n.n >= (m.shop.is_demo ? DEMO_LIMITS.products : 100)) fail(409, 'too_many_products');
  const row = await one(
    `insert into products (shop_id, name, description, price, price_from, lead_days, max_qty, options, active, photo_id, position)
     values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, (select coalesce(max(position), -1) + 1 from products where shop_id = $1))
     returning id`,
    [m.shop.id, p.name, p.description, p.price, p.priceFrom, p.leadDays, p.maxQty, JSON.stringify(p.options), p.active, p.photoId]
  );
  send(res, 201, { id: row.id });
}

export async function updateProduct(req, res, { id }, m) {
  const p = await productInput(m, await readJson(req));
  const pid = int(id, 'id', { min: 1 });
  const old = await one('select photo_id from products where id = $1 and shop_id = $2', [pid, m.shop.id]);
  if (!old) fail(404, 'not_found');
  await transaction([
    [`update products set name = $3, description = $4, price = $5, price_from = $6, lead_days = $7, max_qty = $8, options = $9::jsonb,
        active = $10, photo_id = $11, updated_at = now() where id = $1 and shop_id = $2`,
      [pid, m.shop.id, p.name, p.description, p.price, p.priceFrom, p.leadDays, p.maxQty, JSON.stringify(p.options), p.active, p.photoId]],
    // A replaced photo is removed with the product page that used it.
    [`delete from files where id = $1 and shop_id = $2 and purpose = 'product' and $1 is distinct from $3::bigint`, [old.photo_id, m.shop.id, p.photoId]],
  ]);
  send(res, 200, { ok: true });
}

export async function deleteProduct(req, res, { id }, m) {
  const pid = int(id, 'id', { min: 1 });
  const rows = await sql('delete from products where id = $1 and shop_id = $2 returning photo_id', [pid, m.shop.id]);
  if (!rows[0]) fail(404, 'not_found');
  if (rows[0].photo_id) await sql(`delete from files where id = $1 and shop_id = $2 and purpose = 'product'`, [rows[0].photo_id, m.shop.id]);
  send(res, 200, { ok: true });
}

export async function reorderProducts(req, res, params, m) {
  const b = await readJson(req);
  const ids = Array.isArray(b.ids) ? b.ids.slice(0, 200).map((x) => int(x, 'ids', { min: 1 })) : fail(400, 'bad_request');
  await sql(
    `update products p set position = x.pos - 1, updated_at = now()
       from unnest($2::bigint[]) with ordinality as x(id, pos)
      where p.id = x.id and p.shop_id = $1`,
    [m.shop.id, ids]
  );
  send(res, 200, { ok: true });
}

// ---------- Shop settings ----------

export async function getSettings(req, res, params, m) {
  const blocked = await sql(`select day::text as d from blocked_days where shop_id = $1 and day >= $2 order by day limit 200`, [m.shop.id, todayIn(m.shop.timezone)]);
  send(res, 200, { shop: shopSettings(m.shop), blocked: blocked.map((r) => r.d), email: m.user.isDemo ? '' : m.user.email, isDemo: m.user.isDemo });
}

const SETTINGS = {
  name: (v) => ['name', line(v, 'name', { max: 60, required: true })],
  about: (v) => ['about', text(v, 'about', { max: 300 })],
  city: (v) => ['city', line(v, 'city', { max: 60 })],
  whatsapp: (v) => ['whatsapp', phone(v, 'whatsapp', { required: false })],
  instagram: (v) => ['instagram', igOf(v)],
  upiId: (v) => ['upi_id', upiOf(v)],
  upiName: (v) => ['upi_name', line(v, 'upiName', { max: 60 })],
  advancePercent: (v) => ['advance_percent', int(v, 'advancePercent', { min: 0, max: 100 })],
  ordersPerDay: (v) => ['orders_per_day', int(v, 'ordersPerDay', { min: 1, max: 500 })],
  leadDays: (v) => ['lead_days', int(v, 'leadDays', { min: 0, max: 180 })],
  workDays: (v) => ['work_days', int(v, 'workDays', { min: 1, max: 127 })],
  revisions: (v) => ['revisions', int(v, 'revisions', { min: 0, max: 10 })],
  offersDelivery: (v) => ['offers_delivery', bool(v)],
  offersPickup: (v) => ['offers_pickup', bool(v)],
  deliveryNote: (v) => ['delivery_note', line(v, 'deliveryNote', { max: 200 })],
  customRequests: (v) => ['custom_requests', bool(v)],
  policies: (v) => ['policies', text(v, 'policies', { max: 2000 })],
  autoDeleteDays: (v) => ['auto_delete_days', int(v, 'autoDeleteDays', { min: 1, max: 365, required: false })],
};

export async function updateSettings(req, res, params, m) {
  const b = await readJson(req);
  const sets = [];
  const args = [m.shop.id];
  for (const [k, fn] of Object.entries(SETTINGS)) {
    if (b[k] === undefined) continue;
    const [col, val] = fn(b[k]);
    args.push(val);
    sets.push(`${col} = $${args.length}`);
  }
  if (b.slug !== undefined && b.slug !== m.shop.slug) {
    if (m.shop.is_demo) fail(403, 'demo_only');
    args.push(slugOf(b.slug));
    sets.push(`slug = $${args.length}`);
  }
  const merged = { ...m.shop, ...Object.fromEntries(sets.map((s, i) => [s.split(' = ')[0], args[i + 1]])) };
  if (!merged.offers_delivery && !merged.offers_pickup) fail(400, 'invalid', { field: 'offersPickup', reason: 'required' });
  if (!sets.length) return send(res, 200, { shop: shopSettings(m.shop) });
  let row;
  try {
    row = await one(`update shops set ${sets.join(', ')}, updated_at = now() where id = $1 returning *`, args);
  } catch (err) {
    if (err.pgCode === '23505') fail(409, 'slug_taken');
    throw err;
  }
  send(res, 200, { shop: shopSettings(row) });
}

// ---------- Calendar ----------

export async function getCalendar(req, res, params, m) {
  const today = todayIn(m.shop.timezone);
  const from = req.query.from ? day(req.query.from, 'from') : today;
  const span = int(req.query.days || 42, 'days', { min: 1, max: 62 });
  const to = addDays(from, span - 1);
  const [days, orders] = await Promise.all([
    dayStates(m.shop, from, span),
    sql(`select id, number, customer_name, status, due_date, product_name, kind from orders
          where shop_id = $1 and due_date between $2 and $3 and status <> 'cancelled' order by due_date, number limit 600`, [m.shop.id, from, to]),
  ]);
  send(res, 200, {
    today, from, ordersPerDay: m.shop.orders_per_day, workDays: m.shop.work_days,
    days: days.map((d) => ({ ...d, orders: orders.filter((o) => o.due_date === d.d).map((o) => ({ id: o.id, number: o.number, name: o.customer_name, status: o.status, title: o.kind === 'custom' ? '' : o.product_name })) })),
  });
}

export async function blockDays(req, res, params, m, open) {
  const b = await readJson(req);
  const from = day(b.from, 'from');
  const to = b.to ? day(b.to, 'to') : from;
  if (to < from) fail(400, 'invalid', { field: 'to', reason: 'range' });
  if (to > addDays(from, 92)) fail(400, 'invalid', { field: 'to', reason: 'range', max: 93 });
  if (open) await sql('delete from blocked_days where shop_id = $1 and day between $2 and $3', [m.shop.id, from, to]);
  else {
    await sql(`insert into blocked_days (shop_id, day) select $1, d::date from generate_series($2::date, $3::date, interval '1 day') as d on conflict do nothing`, [m.shop.id, from, to]);
  }
  send(res, 200, { ok: true });
}

export async function makerDates(req, res, params, m) {
  let product = null;
  if (req.query.product) product = await one('select id, lead_days from products where id = $1 and shop_id = $2', [int(req.query.product, 'product', { min: 1 }), m.shop.id]);
  const today = todayIn(m.shop.timezone);
  const days = await dayStates(m.shop, today, 60);
  const avail = await availability(m.shop, product, { span: 60 });
  send(res, 200, { today, lead: leadFor(m.shop, product), earliest: avail.earliest, days });
}

// ---------- Paste a chat ----------

export async function aiParse(req, res, params, m) {
  if (!aiEnabled()) fail(503, 'ai_off');
  const ip = ipHash(req);
  await limit([
    { key: `ai:u:d:${m.user.id}`, max: m.shop.is_demo ? DEMO_LIMITS.ai : 40, window: 86400 },
    { key: `ai:ip:d:${ip}`, max: 60, window: 86400 },
    { key: 'ai:all:d', max: 900, window: 86400 },
  ]);
  const b = await readJson(req);
  const chat = text(b.chat, 'chat', { max: 4000, required: true });
  if ([...chat].length < 10) fail(400, 'invalid', { field: 'chat', reason: 'too_short', min: 10 });
  const products = await sql('select id, name, options from products where shop_id = $1 and active order by position, id limit 60', [m.shop.id]);
  const today = todayIn(m.shop.timezone);
  const d = await parseChat({ chat, today, products });

  // Keep only what passes the same checks as typed input. Anything odd is dropped, never trusted.
  const str = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim().slice(0, max) : '');
  const product = products.find((p) => str(d.product, 80).toLowerCase() === p.name.toLowerCase()) || null;
  const draft = {
    kind: product ? 'product' : 'custom',
    productId: product ? product.id : null,
    quantity: Number.isInteger(d.quantity) && d.quantity >= 1 && d.quantity <= 999 ? d.quantity : 1,
    name: str(d.customer_name, 80),
    phone: '',
    date: /^\d{4}-\d{2}-\d{2}$/.test(str(d.due_date, 10)) && str(d.due_date, 10) >= today ? str(d.due_date, 10) : '',
    fulfilment: d.fulfilment === 'delivery' || d.fulfilment === 'pickup' ? d.fulfilment : '',
    address: str(d.address, 400),
    note: str(d.note, 1000),
    request: str(d.request, 2000),
    choices: {},
  };
  try { draft.phone = phone(str(d.customer_phone, 20), 'phone', { required: false }); } catch { draft.phone = ''; }
  if (product) {
    const said = Array.isArray(d.choices) ? d.choices : [];
    const words = str(d.text_to_print, 200);
    for (const o of product.options || []) {
      if (o.type === 'text' && words && !draft.choices[o.id] && [...words].length <= o.max) draft.choices[o.id] = words;
      if (o.type === 'choice') {
        // Match the model's answer to one of the maker's own choices; then look for a choice name in the chat itself.
        const norm = (v) => String(v || '').toLowerCase().trim();
        const labels = o.choices.map((x) => norm(x.label));
        const named = said.filter((c) => c && (norm(c.label).includes(norm(o.label)) || norm(o.label).includes(norm(c.label))));
        let idx = -1;
        // Prefer an exact name, then the longest name that fits ("rose gold" before "gold").
        const best = (v) => {
          const exact = labels.indexOf(v);
          if (exact >= 0) return exact;
          const fits = labels.map((l, i) => [l, i]).filter(([l]) => l.length >= 2 && (v.includes(l) || (v.length >= 3 && l.includes(v))));
          return fits.length ? fits.sort((a, b) => b[0].length - a[0].length)[0][1] : -1;
        };
        for (const v of [...named, ...said].map((c) => norm(c && c.value)).filter(Boolean)) {
          idx = best(v);
          if (idx >= 0) break;
        }
        if (idx < 0) {
          const said2 = norm(chat);
          const hits = labels.map((l, i) => [l, i]).filter(([l]) => l.length >= 3 && said2.includes(l)).sort((a, b) => b[0].length - a[0].length);
          const longest = hits.filter((h) => !hits.some((o) => o !== h && o[0].includes(h[0])));
          if (longest.length === 1) idx = longest[0][1];
        }
        if (idx >= 0) draft.choices[o.id] = idx;
      }
    }
  }
  send(res, 200, { draft });
}

// ---------- Share ----------

export async function share(req, res, params, m) {
  const url = `${originOf(req)}/${m.shop.slug}`;
  send(res, 200, { url, qr: qrSvg(url, { label: 'QR code for your shop link' }) });
}

