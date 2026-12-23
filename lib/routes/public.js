// Customer-facing API: the shop page, placing an order, photos, and the private status link.
import { sql, one, transaction } from '../db.js';
import { send, fail, readJson, ipHash } from '../http.js';
import { limit } from '../rate.js';
import { token } from '../auth.js';
import { line, text, int, day, phone, oneOf, utr as utrOf } from '../valid.js';
import { availability, dayStates, todayIn, addDays, leadFor } from '../dates.js';
import { priceOrder, fileUrl, balanceOf, stageOf } from '../orders.js';
import { qrSvg } from '../qr.js';
import { DEMO_LIMITS } from '../demo.js';
import { saveUpload } from './files.js';

export function publicShop(s) {
  return {
    slug: s.slug,
    name: s.name,
    about: s.about,
    city: s.city,
    whatsapp: s.is_demo ? '' : s.whatsapp,
    instagram: s.instagram,
    offersDelivery: s.offers_delivery,
    offersPickup: s.offers_pickup,
    deliveryNote: s.delivery_note,
    customRequests: s.custom_requests,
    policies: s.policies,
    advancePercent: s.advance_percent,
    revisions: s.revisions,
    leadDays: s.lead_days,
    workDays: s.work_days,
    payByUpi: Boolean(s.upi_id) || s.is_demo,
    isDemo: s.is_demo,
  };
}

export function publicProduct(p) {
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    price: p.price,
    priceFrom: p.price_from,
    leadDays: p.lead_days,
    maxQty: p.max_qty,
    options: p.options,
    photo: p.photo_key ? `/api/files/${p.photo_id}/${p.photo_key}` : null,
  };
}

async function shopBySlug(slug) {
  if (typeof slug !== 'string' || !/^[a-z0-9-]{3,40}$/.test(slug)) fail(404, 'not_found');
  const shop = await one('select * from shops where slug = $1', [slug]);
  if (!shop) fail(404, 'not_found');
  return shop;
}

export async function getShop(req, res, { slug }) {
  const shop = await shopBySlug(slug);
  const products = await sql(
    `select p.*, f.access_key as photo_key from products p left join files f on f.id = p.photo_id
      where p.shop_id = $1 and p.active order by p.position, p.id limit 200`,
    [shop.id]
  );
  const avail = await availability(shop, null, { span: 60 });
  const fresh = req.query.fresh === '1';
  send(res, 200, { shop: publicShop(shop), products: products.map(publicProduct), earliest: avail.earliest, today: avail.today }, {
    'Cache-Control': fresh || shop.is_demo ? 'no-store' : 'public, max-age=0, s-maxage=15, stale-while-revalidate=60',
  });
}

export async function getDates(req, res, { slug }) {
  const shop = await shopBySlug(slug);
  let product = null;
  if (req.query.product) {
    product = await one('select id, lead_days from products where id = $1 and shop_id = $2 and active', [int(req.query.product, 'product', { min: 1 }), shop.id]);
    if (!product) fail(404, 'not_found');
  }
  send(res, 200, await availability(shop, product, { span: 90 }));
}

export async function uploadReference(req, res, { slug }) {
  const shop = await shopBySlug(slug);
  const ip = ipHash(req);
  await limit([
    { key: `up:ip:h:${ip}`, max: 25, window: 3600 },
    { key: `up:shop:d:${shop.id}`, max: shop.is_demo ? DEMO_LIMITS.uploads : 300, window: 86400 },
  ]);
  const body = await readJson(req);
  const file = await saveUpload(shop, body, 'reference');
  send(res, 201, { file });
}

const IDEM = /^[A-Za-z0-9_-]{16,64}$/;

export async function placeOrder(req, res, { slug }) {
  const shop = await shopBySlug(slug);
  const body = await readJson(req);
  if (body.website) fail(400, 'bad_request'); // a field people never see; only bots fill it
  const started = Number(body.startedAt);
  if (!Number.isFinite(started) || Date.now() - started < 2500) fail(400, 'too_fast');
  const idem = typeof body.idem === 'string' && IDEM.test(body.idem) ? body.idem : fail(400, 'bad_request');

  const again = await one('select number, status_token from orders where shop_id = $1 and idem_key = $2', [shop.id, idem]);
  if (again) return send(res, 200, { order: { number: again.number, token: again.status_token }, repeated: true });

  // Many phones in India share one public IPv4 address (carrier NAT), so attempts get a loose limit
  // and only orders that pass every check count toward the tighter one below.
  const ip = ipHash(req);
  await limit([
    { key: `ord:ip:h:${ip}`, max: 40, window: 3600 },
    { key: `ord:shop:d:${shop.id}`, max: 600, window: 86400 },
  ]);
  if (shop.is_demo) {
    const n = await one('select count(*)::int as n from orders where shop_id = $1', [shop.id]);
    if (n.n >= DEMO_LIMITS.orders) fail(409, 'demo_limit');
  }

  const kind = oneOf(body.kind, 'kind', ['product', 'custom']);
  let product = null;
  let priced = { choices: [], photoIds: [], total: null };
  let quantity = 1;
  let request = '';
  let budget = null;
  if (kind === 'product') {
    product = await one('select * from products where id = $1 and shop_id = $2 and active', [int(body.productId, 'productId', { min: 1 }), shop.id]);
    if (!product) fail(404, 'product_gone');
    quantity = int(body.quantity === undefined ? 1 : body.quantity, 'quantity', { min: 1, max: product.max_qty });
    priced = priceOrder(product, body.choices, quantity);
  } else {
    if (!shop.custom_requests) fail(400, 'invalid', { field: 'kind', reason: 'format' });
    request = text(body.request, 'request', { max: 2000, required: true });
    if ([...request].length < 10) fail(400, 'invalid', { field: 'request', reason: 'too_short', min: 10 });
    budget = int(body.budget, 'budget', { min: 0, max: 10000000, required: false });
    const photos = Array.isArray(body.photos) ? body.photos : [];
    if (photos.length > 3) fail(400, 'invalid', { field: 'photos', reason: 'too_many', max: 3 });
    priced.photoIds = photos.map((x) => int(x, 'photos', { min: 1 }));
    if (priced.photoIds.length) priced.choices = [{ id: 'photos', type: 'photo', label: 'Photos', files: priced.photoIds }];
  }

  const fulfilment = shop.offers_delivery && shop.offers_pickup
    ? oneOf(body.fulfilment, 'fulfilment', ['delivery', 'pickup'])
    : shop.offers_delivery ? 'delivery' : 'pickup';
  const name = line(body.name, 'name', { max: 80, required: true });
  const tel = phone(body.phone, 'phone');
  const address = fulfilment === 'delivery' ? text(body.address, 'address', { max: 400, required: true }) : null;
  const note = text(body.note, 'note', { max: 1000 });
  const due = day(body.date, 'date');

  // The date must be on or after the lead time, on a working day, not blocked. Fullness is checked again inside the insert.
  const today = todayIn(shop.timezone);
  const earliestByLead = addDays(today, leadFor(shop, product));
  const nextFree = async () => {
    const days = await dayStates(shop, due < earliestByLead ? earliestByLead : due, 90);
    const d = days.find((x) => x.state === 'open');
    return d ? d.d : null;
  };
  if (due < earliestByLead) fail(409, 'date_too_soon', { next: await nextFree() });
  if (due > addDays(today, 365)) fail(400, 'invalid', { field: 'date', reason: 'range' });
  const [state] = await dayStates(shop, due, 1);
  if (state.state === 'off' || state.state === 'blocked') fail(409, 'date_closed', { next: await nextFree() });
  if (state.state === 'full') fail(409, 'date_full', { next: await nextFree() });

  if (priced.photoIds.length) {
    const ok = await one(
      `select count(*)::int as n from files where id = any($1::bigint[]) and shop_id = $2 and purpose = 'reference' and order_id is null`,
      [priced.photoIds, shop.id]
    );
    if (ok.n !== new Set(priced.photoIds).size) fail(400, 'invalid', { field: 'photos', reason: 'expired' });
  }

  await limit([{ key: `ordok:ip:d:${shop.id}:${ip}`, max: 12, window: 86400 }]);
  const statusToken = token(16);
  const [, inserted, existing] = await transaction([
    ['select id from shops where id = $1 for update', [shop.id]],
    [`with ins as (
        insert into orders (shop_id, number, status, kind, product_id, product_name, choices, quantity, request, budget, due_date,
          fulfilment, customer_name, customer_phone, customer_address, customer_note, quoted_total, status_token, idem_key, source)
        select $1::bigint, (select coalesce(max(number), 1000) + 1 from orders where shop_id = $1::bigint), 'new', $2::text, $3::bigint, $4::text,
          $5::jsonb, $6::int, $7::text, $8::int, $9::date, $10::text, $11::text, $12::text, $13::text, $14::text, $15::int, $16::text, $17::text, 'link'
         where (select count(*) from orders where shop_id = $1 and due_date = $9::date and status <> 'cancelled')
               < (select orders_per_day from shops where id = $1)
        on conflict (shop_id, idem_key) where idem_key is not null do nothing
        returning id, number, status_token
      ), att as (
        update files set order_id = (select id from ins)
         where id = any($18::bigint[]) and shop_id = $1 and order_id is null and exists (select 1 from ins)
      ), ev as (
        insert into order_events (shop_id, order_id, actor, type, data)
        select $1, id, 'customer', 'placed', '{}'::jsonb from ins
      )
      select * from ins`,
      [shop.id, kind, product ? product.id : null, product ? product.name : '', JSON.stringify(priced.choices), quantity, request, budget, due,
        fulfilment, name, tel, address, note, priced.total, statusToken, idem, priced.photoIds]],
    ['select number, status_token from orders where shop_id = $1 and idem_key = $2', [shop.id, idem]],
  ]);
  if (inserted[0]) return send(res, 201, { order: { number: inserted[0].number, token: inserted[0].status_token } });
  if (existing[0]) return send(res, 200, { order: { number: existing[0].number, token: existing[0].status_token }, repeated: true });
  fail(409, 'date_full', { next: await nextFree() });
}

// ---------- The customer's private status page ----------

async function orderByToken(tok) {
  if (typeof tok !== 'string' || !/^[A-Za-z0-9_-]{16,40}$/.test(tok)) fail(404, 'not_found');
  const o = await one(
    `select o.*, s.slug, s.name as shop_name, s.whatsapp as shop_whatsapp, s.upi_id, s.upi_name, s.revisions as revisions_max,
            s.is_demo, s.instagram as shop_instagram
       from orders o join shops s on s.id = o.shop_id where o.status_token = $1`,
    [tok]
  );
  if (!o) fail(404, 'not_found');
  return o;
}

// Which amount the customer should pay next: what is left of the advance, then the rest.
export function nextAmount(o) {
  const bal = balanceOf(o);
  if (!bal) return 0;
  const advLeft = Math.max(0, (o.advance_due || 0) - o.paid);
  return advLeft > 0 ? Math.min(advLeft, bal) : bal;
}

const CUSTOMER_EVENTS = new Set(['placed', 'created', 'accepted', 'declined', 'payment_claimed', 'payment_confirmed', 'payment_recorded', 'payment_rejected',
  'preview_sent', 'preview_approved', 'change_requested', 'making', 'dispatched', 'delivered', 'cancelled', 'date_changed', 'price_changed']);

export async function getStatus(req, res, { token: tok }) {
  await limit([{ key: `st:ip:m:${ipHash(req)}`, max: 120, window: 60 }]);
  const o = await orderByToken(tok);
  const [files, previews, payments, events] = await Promise.all([
    sql('select id, access_key, purpose from files where order_id = $1 and shop_id = $2', [o.id, o.shop_id]),
    sql('select id, version, note, file_ids, response, response_note, responded_at, created_at from previews where order_id = $1 order by version', [o.id]),
    sql('select amount, utr, method, state, created_by, created_at from payments where order_id = $1 order by id', [o.id]),
    sql('select at, actor, type, data from order_events where order_id = $1 order by id', [o.id]),
  ]);
  const byId = new Map(files.map((f) => [f.id, fileUrl(f)]));
  const amount = o.status === 'new' || o.status === 'cancelled' ? 0 : nextAmount(o);
  let pay = null;
  if (amount > 0) {
    if (o.is_demo) pay = { amount, demo: true };
    else if (o.upi_id) {
      const link = `upi://pay?pa=${encodeURIComponent(o.upi_id)}&pn=${encodeURIComponent(o.upi_name || o.shop_name)}&am=${amount}.00&cu=INR&tn=${encodeURIComponent(`Order ${o.number}`)}`;
      pay = { amount, upiId: o.upi_id, payee: o.upi_name || o.shop_name, link, qr: qrSvg(link, { label: 'UPI QR code' }) };
    } else pay = { amount, noUpi: true };
  }
  send(res, 200, {
    shop: { slug: o.slug, name: o.shop_name, whatsapp: o.is_demo ? '' : o.shop_whatsapp, instagram: o.shop_instagram, isDemo: o.is_demo },
    order: {
      number: o.number,
      status: o.status,
      stage: stageOf(o.status),
      kind: o.kind,
      productName: o.product_name,
      choices: o.choices.map((c) => (c.type === 'photo' ? { ...c, files: (c.files || []).map((id) => byId.get(id)).filter(Boolean) } : c)),
      quantity: o.quantity,
      request: o.request,
      budget: o.budget,
      dueDate: o.due_date,
      fulfilment: o.fulfilment,
      customerName: o.customer_name,
      phoneEnd: o.customer_phone ? o.customer_phone.slice(-4) : '',
      total: o.total,
      quotedTotal: o.quoted_total,
      advanceDue: o.advance_due,
      paid: o.paid,
      balance: balanceOf(o),
      revisionsUsed: o.revisions_used,
      revisionsMax: o.revisions_max,
      cancelReason: o.cancel_reason,
      dispatchNote: o.dispatch_note,
      createdAt: o.created_at,
      previews: previews.map((p) => ({
        id: p.id, version: p.version, note: p.note, images: p.file_ids.map((id) => byId.get(id)).filter(Boolean),
        response: p.response, responseNote: p.response_note, respondedAt: p.responded_at, createdAt: p.created_at,
      })),
      payments: payments.map((p) => ({ amount: p.amount, state: p.state, method: p.method, utrEnd: p.utr ? p.utr.slice(-4) : '', by: p.created_by, at: p.created_at })),
      events: events.filter((e) => CUSTOMER_EVENTS.has(e.type)).map((e) => ({ at: e.at, type: e.type, data: e.type === 'payment_claimed' || e.type === 'payment_confirmed' ? { amount: e.data.amount } : e.data })),
    },
    pay,
  }, { 'X-Robots-Tag': 'noindex' });
}

export async function claimPayment(req, res, { token: tok }) {
  const ip = ipHash(req);
  await limit([{ key: `pay:ip:h:${ip}`, max: 12, window: 3600 }, { key: `pay:tok:d:${tok}`.slice(0, 80), max: 8, window: 86400 }]);
  const o = await orderByToken(tok);
  const body = await readJson(req);
  if (o.status === 'new' || o.status === 'cancelled' || o.total === null) fail(409, 'stale_state');
  const bal = balanceOf(o);
  if (!bal) fail(409, 'nothing_due');
  const amount = int(body.amount, 'amount', { min: 1, max: bal });
  const ref = utrOf(body.utr);
  const pending = await one(`select count(*)::int as n from payments where order_id = $1 and state = 'claimed'`, [o.id]);
  if (pending.n >= 3) fail(409, 'claims_pending');
  try {
    await transaction([
      [`insert into payments (shop_id, order_id, amount, utr, method, state, created_by) values ($1, $2, $3, $4, 'upi', 'claimed', 'customer')`, [o.shop_id, o.id, amount, ref]],
      [`insert into order_events (shop_id, order_id, actor, type, data) values ($1, $2, 'customer', 'payment_claimed', $3::jsonb)`, [o.shop_id, o.id, JSON.stringify({ amount, utr: ref.slice(-4) })]],
      ['update orders set updated_at = now() where id = $1', [o.id]],
    ]);
  } catch (err) {
    if (err.pgCode === '23505') fail(409, 'utr_used');
    throw err;
  }
  send(res, 201, { ok: true });
}

export async function respondPreview(req, res, { token: tok }, kind) {
  const ip = ipHash(req);
  await limit([{ key: `rsp:ip:h:${ip}`, max: 20, window: 3600 }]);
  const body = await readJson(req);
  const previewId = int(body.previewId, 'previewId', { min: 1 });
  const ua = String(req.headers['user-agent'] || '').slice(0, 160);
  if (kind === 'approve') {
    const rows = await sql(
      `with o as (select id, shop_id from orders where status_token = $1 and status = 'preview_sent' for update),
       p as (update previews pv set response = 'approved', responded_at = now()
               from o where pv.id = $2 and pv.order_id = o.id and pv.response is null
                and pv.version = (select max(version) from previews where order_id = o.id)
             returning pv.id, pv.version, o.id as order_id, o.shop_id),
       u as (update orders set status = 'approved', updated_at = now() where id in (select order_id from p) returning id),
       e as (insert into order_events (shop_id, order_id, actor, type, data)
             select shop_id, order_id, 'customer', 'preview_approved', jsonb_build_object('version', version, 'device', $3::text, 'ip', $4::text) from p)
       select version from p`,
      [tok, previewId, ua, ip]
    );
    if (!rows[0]) fail(409, 'stale_state');
    return send(res, 200, { ok: true });
  }
  const note = text(body.note, 'note', { max: 1000, required: true });
  const rows = await sql(
    `with o as (select o.id, o.shop_id from orders o join shops s on s.id = o.shop_id
                 where o.status_token = $1 and o.status = 'preview_sent' and o.revisions_used < s.revisions for update of o),
     p as (update previews pv set response = 'changes', response_note = $3, responded_at = now()
             from o where pv.id = $2 and pv.order_id = o.id and pv.response is null
              and pv.version = (select max(version) from previews where order_id = o.id)
           returning pv.id, pv.version, o.id as order_id, o.shop_id),
     u as (update orders set status = 'changes_requested', revisions_used = revisions_used + 1, updated_at = now()
            where id in (select order_id from p) returning id),
     e as (insert into order_events (shop_id, order_id, actor, type, data)
           select shop_id, order_id, 'customer', 'change_requested', jsonb_build_object('version', version, 'note', $3::text, 'device', $4::text) from p)
     select version from p`,
    [tok, previewId, note, ua]
  );
  if (!rows[0]) {
    const o = await orderByToken(tok);
    if (o.status === 'preview_sent' && o.revisions_used >= o.revisions_max) fail(409, 'revisions_used_up');
    fail(409, 'stale_state');
  }
  send(res, 200, { ok: true });
}
