// "Try the demo": every visitor gets a private copy of a sample shop, with sample orders in
// every stage, signed in as its owner. Copies are deleted 24 hours after they are made.
import { sql, transaction } from './db.js';
import { token, hashSecret, startSession } from './auth.js';
import { fail, ipHash } from './http.js';
import { limit } from './rate.js';
import { todayIn, addDays, weekday } from './dates.js';
import { demoArt } from './demo-art.js';

export const DEMO_HOURS = 24;
export const DEMO_LIMITS = { orders: 40, uploads: 30, products: 20, ai: 6 };
const MAX_LIVE_DEMOS = 600;

const SHOP = {
  name: 'Gulmohar Resin Studio',
  about: 'Handmade resin name plates, photo frames and keychains. Every design gets a preview before we make it.',
  city: 'Pune',
  advance_percent: 50,
  orders_per_day: 3,
  lead_days: 2,
  work_days: 0b1111110, // Monday to Saturday
  revisions: 2,
  delivery_note: 'Delivery in Pune by our rider. Other cities by courier, 3 to 5 days.',
  policies: 'Orders cannot be cancelled after the advance is paid.\nYou get a design preview before we make your order. Two changes are included.\nIf a parcel arrives damaged, please record a video while opening it.',
};

const PLATE_OPTIONS = [
  { id: 'size', type: 'choice', label: 'Size', required: true, choices: [{ label: 'Small, 8 x 12 in', extra: 0 }, { label: 'Large, 12 x 18 in', extra: 700 }] },
  { id: 'colour', type: 'choice', label: 'Colour', required: true, choices: [{ label: 'Ocean blue', extra: 0 }, { label: 'Rose pink', extra: 0 }, { label: 'White and gold', extra: 0 }] },
  { id: 'words', type: 'text', label: 'Name to print', required: true, max: 30 },
];
const FRAME_OPTIONS = [
  { id: 'pic', type: 'photo', label: 'Your photo', required: true, max: 1 },
  { id: 'words', type: 'text', label: 'Names or a date', required: false, max: 40 },
];
const KEY_OPTIONS = [
  { id: 'letter', type: 'text', label: 'Letter', required: true, max: 2 },
  { id: 'flakes', type: 'choice', label: 'Flakes', required: true, choices: [{ label: 'Gold', extra: 0 }, { label: 'Silver', extra: 0 }, { label: 'Rose gold', extra: 0 }] },
];

const PRODUCTS = [
  { key: 'plate', name: 'Name plate for your home', description: 'Resin name plate with dried flowers and gold flakes. Made for your door or wall.', price: 1400, lead_days: 5, max_qty: 3, options: PLATE_OPTIONS },
  { key: 'frame', name: 'Photo frame with real flowers', description: 'Your photo set in clear resin with dried flowers. Size 8 x 10 in.', price: 1800, lead_days: 7, max_qty: 3, options: FRAME_OPTIONS },
  { key: 'keychain', name: 'Initial keychain', description: 'One letter in resin with flakes, on a steel ring.', price: 249, lead_days: 3, max_qty: 20, options: KEY_OPTIONS },
];

// The n-th working day (Monday to Saturday) counted from `from`, where n = 0 is `from` itself if it is a working day.
function workDay(from, n) {
  let d = from;
  while (weekday(d) === 0) d = addDays(d, 1);
  for (let i = 0; i < n; i++) {
    d = addDays(d, 1);
    while (weekday(d) === 0) d = addDays(d, 1);
  }
  return d;
}
function pastWorkDay(from, n) {
  let d = addDays(from, -n);
  while (weekday(d) === 0) d = addDays(d, -1);
  return d;
}

export async function startDemo(req, res) {
  const ip = ipHash(req);
  await limit([{ key: `demo:ip:h:${ip}`, max: 20, window: 3600 }, { key: `demo:ip:d:${ip}`, max: 60, window: 86400 }]);
  await sql(`delete from users where is_demo and created_at < now() - make_interval(hours => $1)`, [DEMO_HOURS]);
  const live = await sql('select count(*)::int as n from users where is_demo');
  if (live[0].n >= MAX_LIVE_DEMOS) fail(503, 'demo_busy');

  const rand = token(6).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6).padEnd(6, '7');
  const slug = `demo-${rand}`;
  const email = `${slug}@demo.banwao.invalid`;
  const unusable = await hashSecret(token(24));
  const art = demoArt();
  const fileRows = [
    ['product', 'plate'], ['product', 'frame'], ['product', 'keychain'],
    ['reference', 'photo'], ['reference', 'photo'], ['preview', 'previewDsouza'], ['preview', 'previewKeyA'], ['preview', 'previewPatel'],
  ].map(([purpose, name], i) => ({ purpose, name, idx: i, key: token(18), svg: art[name] }));
  const fk = (idx) => fileRows[idx].key;

  const [users, , files, products] = await transaction([
    [`insert into users (email, password_hash, recovery_hash, is_demo, lang) values ($1, $2, $2, true, 'en') returning id`, [email, unusable]],
    [`insert into shops (owner_id, slug, name, about, city, advance_percent, orders_per_day, lead_days, work_days, revisions,
        offers_delivery, offers_pickup, delivery_note, custom_requests, policies, upi_name, is_demo)
      select id, $2::text, $3::text, $4::text, $5::text, $6::int, $7::int, $8::int, $9::int, $10::int, true, true, $11::text, true, $12::text, $3::text, true from users where email = $1`,
      [email, slug, SHOP.name, SHOP.about, SHOP.city, SHOP.advance_percent, SHOP.orders_per_day, SHOP.lead_days, SHOP.work_days, SHOP.revisions, SHOP.delivery_note, SHOP.policies]],
    [`insert into files (shop_id, purpose, mime, bytes, access_key, data, width, height)
      select s.id, r.purpose, 'image/svg+xml', octet_length(convert_to(r.svg, 'UTF8')), r.key, convert_to(r.svg, 'UTF8'), 800, 600
        from shops s, jsonb_to_recordset($2::jsonb) as r(purpose text, key text, svg text, idx int)
       where s.slug = $1 order by r.idx returning id, access_key`,
      [slug, JSON.stringify(fileRows.map(({ purpose, key, svg, idx }) => ({ purpose, key, svg, idx })))]],
    [`insert into products (shop_id, name, description, price, lead_days, max_qty, options, photo_id, position)
      select s.id, r.name, r.description, r.price, r.lead_days, r.max_qty, r.options, (select f.id from files f where f.access_key = r.photo), r.position
        from shops s, jsonb_to_recordset($2::jsonb) as r(name text, description text, price int, lead_days int, max_qty int, options jsonb, photo text, position int)
       where s.slug = $1 returning id, name`,
      [slug, JSON.stringify(PRODUCTS.map((p, i) => ({ ...p, photo: fk(i), position: i })))]],
  ]);
  const userId = users[0].id;
  try {
    const fileId = new Map(files.map((f) => [f.access_key, f.id]));
    const pid = (i) => products.find((p) => p.name === PRODUCTS[i].name).id;
    const today = todayIn('Asia/Kolkata');
    const full = workDay(addDays(today, 5), 0); // the first day name plates can be made, already full
    const plate = (size, colour, words) => [
      { id: 'size', type: 'choice', label: 'Size', value: PLATE_OPTIONS[0].choices[size].label, extra: PLATE_OPTIONS[0].choices[size].extra },
      { id: 'colour', type: 'choice', label: 'Colour', value: PLATE_OPTIONS[1].choices[colour].label, extra: 0 },
      { id: 'words', type: 'text', label: 'Name to print', value: words },
    ];
    const O = (o) => ({ budget: null, request: '', note: '', address: null, phone: null, paid: 0, revisions: 0, dispatch: '', pii: false, delivered: false, quoted: o.total, ...o });
    const orders = [
      O({ n: 1001, status: 'new', kind: 'product', p: 0, choices: plate(1, 2, 'शर्मा निवास'), qty: 1, due: full, ful: 'delivery', name: 'Ritika Sharma', phone: '919000000101', address: 'B-204, Lake View Society, Baner, Pune 411045', note: 'For our new home. Please keep the flowers white.', total: null, quoted: 2100, advance: null, age: 2 }),
      O({ n: 1002, status: 'awaiting_advance', kind: 'product', p: 1, choices: [{ id: 'pic', type: 'photo', label: 'Your photo', files: [fileId.get(fk(3))] }, { id: 'words', type: 'text', label: 'Names or a date', value: 'Asha & Vikram, 14.02.2026' }], qty: 1, due: workDay(today, 9), ful: 'delivery', name: 'Asha Kulkarni', phone: '919000000102', address: 'Flat 12, Shanti Apartments, Kothrud, Pune 411038', total: 1800, advance: 900, age: 20 }),
      O({ n: 1003, status: 'preview_sent', kind: 'product', p: 0, choices: plate(0, 0, "The D'Souzas"), qty: 1, due: full, ful: 'pickup', name: 'Neha D\'Souza', phone: '919000000103', total: 1400, advance: 700, paid: 700, age: 50 }),
      O({ n: 1004, status: 'changes_requested', kind: 'product', p: 2, choices: [{ id: 'letter', type: 'text', label: 'Letter', value: 'A' }, { id: 'flakes', type: 'choice', label: 'Flakes', value: 'Gold', extra: 0 }], qty: 5, due: workDay(today, 2), ful: 'delivery', name: 'Kabir Joshi', phone: '919000000104', address: '7 Sai Krupa, Aundh, Pune 411007', note: 'Return gifts for a birthday.', total: 1245, advance: 623, paid: 623, revisions: 1, age: 70 }),
      O({ n: 1005, status: 'approved', kind: 'product', p: 0, choices: plate(1, 1, 'पटेल परिवार'), qty: 1, due: full, ful: 'delivery', name: 'Hetal Patel', phone: '919000000105', address: '22 Gulmohar Lane, Viman Nagar, Pune 411014', total: 2100, advance: 1050, paid: 1050, age: 96 }),
      O({ n: 1006, status: 'making', kind: 'product', p: 1, choices: [{ id: 'pic', type: 'photo', label: 'Your photo', files: [fileId.get(fk(4))] }, { id: 'words', type: 'text', label: 'Names or a date', value: 'Happy 25th, Mom and Dad' }], qty: 1, due: workDay(today, 3), ful: 'pickup', name: 'Simran Kaur', phone: '919000000106', total: 1800, advance: 900, paid: 900, age: 120 }),
      O({ n: 1007, status: 'dispatched', kind: 'product', p: 2, choices: [{ id: 'letter', type: 'text', label: 'Letter', value: 'R' }, { id: 'flakes', type: 'choice', label: 'Flakes', value: 'Silver', extra: 0 }], qty: 10, due: workDay(today, 1), ful: 'delivery', name: 'Arjun Rao', phone: '919000000107', address: '3rd floor, Orchid Towers, Hinjewadi, Pune 411057', total: 2490, advance: 1245, paid: 2490, dispatch: 'Sent by DTDC. Tracking 7X1234567.', age: 160 }),
      O({ n: 1008, status: 'delivered', kind: 'product', p: 0, choices: plate(0, 0, 'Iyer'), qty: 1, due: pastWorkDay(today, 3), ful: 'pickup', name: 'Meera Iyer', total: 1400, advance: 700, paid: 1400, pii: true, delivered: true, age: 260 }),
      O({ n: 1009, status: 'new', kind: 'custom', p: null, choices: [], qty: 1, request: 'A set of 4 resin coasters with blue waves, as a housewarming gift.', budget: 2000, due: workDay(today, 12), ful: 'pickup', name: 'Farhan Ali', phone: '919000000109', total: null, quoted: null, advance: null, age: 1 }),
    ];
    const orderRows = orders.map((o) => ({
      number: o.n, status: o.status, kind: o.kind, product_id: o.p === null ? null : pid(o.p), product_name: o.p === null ? '' : PRODUCTS[o.p].name,
      choices: o.choices, quantity: o.qty, request: o.request, budget: o.budget, due_date: o.due, fulfilment: o.ful,
      customer_name: o.name, customer_phone: o.pii ? null : o.phone, customer_address: o.pii || o.ful === 'pickup' ? null : o.address,
      customer_note: o.note, quoted_total: o.quoted, total: o.total, advance_due: o.advance, paid: o.paid, revisions_used: o.revisions,
      status_token: token(16), dispatch_note: o.dispatch, pii_deleted: o.pii, delivered: o.delivered, age: o.age,
    }));
    const events = [];
    const ev = (n, ago, actor, type, data = {}) => events.push({ number: n, ago, actor, type, data });
    for (const o of orders) ev(o.n, o.age, 'customer', 'placed');
    ev(1002, 18, 'maker', 'accepted', { total: 1800, advance: 900 });
    ev(1002, 3, 'customer', 'payment_claimed', { amount: 900, utr: '0123' });
    for (const n of [1003, 1004, 1005, 1006, 1007, 1008]) {
      const o = orders.find((x) => x.n === n);
      ev(n, o.age - 2, 'maker', 'accepted', { total: o.total, advance: o.advance });
      ev(n, o.age - 6, 'maker', 'payment_confirmed', { amount: o.advance, method: 'upi' });
    }
    ev(1003, 20, 'maker', 'preview_sent', { version: 1 });
    ev(1004, 40, 'maker', 'preview_sent', { version: 1 });
    ev(1004, 30, 'customer', 'change_requested', { version: 1, note: 'Please make the letter a little bigger.' });
    ev(1005, 60, 'maker', 'preview_sent', { version: 1 });
    ev(1005, 52, 'customer', 'preview_approved', { version: 1 });
    ev(1006, 100, 'maker', 'making');
    ev(1007, 140, 'maker', 'making');
    ev(1007, 30, 'maker', 'dispatched', { note: 'Sent by DTDC. Tracking 7X1234567.' });
    ev(1007, 29, 'maker', 'payment_confirmed', { amount: 1245, method: 'upi' });
    ev(1008, 230, 'maker', 'making');
    ev(1008, 90, 'maker', 'payment_confirmed', { amount: 700, method: 'cash' });
    ev(1008, 90, 'maker', 'delivered');
    ev(1008, 60, 'maker', 'pii_deleted');

    const payments = [
      { number: 1002, amount: 900, utr: '401234560123', state: 'claimed', who: 'customer', ago: 3 },
      { number: 1003, amount: 700, utr: '401234560311', state: 'confirmed', who: 'maker', ago: 44 },
      { number: 1004, amount: 623, utr: '401234560456', state: 'confirmed', who: 'maker', ago: 64 },
      { number: 1005, amount: 1050, utr: '401234560578', state: 'confirmed', who: 'maker', ago: 90 },
      { number: 1006, amount: 900, utr: '401234560690', state: 'confirmed', who: 'maker', ago: 114 },
      { number: 1007, amount: 1245, utr: '401234560701', state: 'confirmed', who: 'maker', ago: 154 },
      { number: 1007, amount: 1245, utr: '401234560788', state: 'confirmed', who: 'maker', ago: 29 },
      { number: 1008, amount: 700, utr: '401234560802', state: 'confirmed', who: 'maker', ago: 254 },
      { number: 1008, amount: 700, utr: '', state: 'confirmed', who: 'maker', ago: 90, method: 'cash' },
    ];
    const previews = [
      { number: 1003, version: 1, note: 'Here is your design. Tap Approve if it looks right.', file: fileId.get(fk(5)), response: null, response_note: '', ago: 20, rago: null },
      { number: 1004, version: 1, note: 'Letter A with gold flakes.', file: fileId.get(fk(6)), response: 'changes', response_note: 'Please make the letter a little bigger.', ago: 40, rago: 30 },
      { number: 1005, version: 1, note: 'Rose pink, large size.', file: fileId.get(fk(7)), response: 'approved', response_note: '', ago: 60, rago: 52 },
    ];
    const attach = [{ number: 1002, file: fileId.get(fk(3)) }, { number: 1006, file: fileId.get(fk(4)) }, ...previews.map((p) => ({ number: p.number, file: p.file }))];

    const shopId = `(select id from shops where slug = $1)`;
    await transaction([
      [`insert into orders (shop_id, number, status, kind, product_id, product_name, choices, quantity, request, budget, due_date, fulfilment,
          customer_name, customer_phone, customer_address, customer_note, quoted_total, total, advance_due, paid, revisions_used, status_token,
          source, dispatch_note, pii_deleted_at, delivered_at, created_at, updated_at)
        select ${shopId}, r.number, r.status, r.kind, r.product_id, r.product_name, r.choices, r.quantity, r.request, r.budget, r.due_date, r.fulfilment,
          r.customer_name, r.customer_phone, r.customer_address, r.customer_note, r.quoted_total, r.total, r.advance_due, r.paid, r.revisions_used, r.status_token,
          'demo', r.dispatch_note, case when r.pii_deleted then now() - interval '60 hours' end, case when r.delivered then now() - interval '90 hours' end,
          now() - make_interval(hours => r.age), now() - make_interval(hours => greatest(r.age - 8, 0))
          from jsonb_to_recordset($2::jsonb) as r(number int, status text, kind text, product_id bigint, product_name text, choices jsonb, quantity int,
            request text, budget int, due_date date, fulfilment text, customer_name text, customer_phone text, customer_address text, customer_note text,
            quoted_total int, total int, advance_due int, paid int, revisions_used int, status_token text, dispatch_note text, pii_deleted boolean, delivered boolean, age int)`,
        [slug, JSON.stringify(orderRows)]],
      [`update files f set order_id = o.id from jsonb_to_recordset($2::jsonb) as r(number int, file bigint), orders o
         where o.shop_id = ${shopId} and o.number = r.number and f.id = r.file`, [slug, JSON.stringify(attach)]],
      [`insert into payments (shop_id, order_id, amount, utr, method, state, created_by, created_at, decided_at)
        select o.shop_id, o.id, r.amount, r.utr, coalesce(r.method, 'upi'), r.state, r.who, now() - make_interval(hours => r.ago),
               case when r.state <> 'claimed' then now() - make_interval(hours => r.ago) end
          from jsonb_to_recordset($2::jsonb) as r(number int, amount int, utr text, state text, who text, ago int, method text)
          join orders o on o.shop_id = ${shopId} and o.number = r.number`, [slug, JSON.stringify(payments)]],
      [`insert into previews (shop_id, order_id, version, note, file_ids, response, response_note, responded_at, created_at)
        select o.shop_id, o.id, r.version, r.note, array[r.file], r.response, r.response_note,
               case when r.rago is not null then now() - make_interval(hours => r.rago) end, now() - make_interval(hours => r.ago)
          from jsonb_to_recordset($2::jsonb) as r(number int, version int, note text, file bigint, response text, response_note text, ago int, rago int)
          join orders o on o.shop_id = ${shopId} and o.number = r.number`, [slug, JSON.stringify(previews)]],
      [`insert into order_events (shop_id, order_id, at, actor, type, data)
        select o.shop_id, o.id, now() - make_interval(hours => r.ago), r.actor, r.type, r.data
          from jsonb_to_recordset($2::jsonb) as r(number int, ago int, actor text, type text, data jsonb)
          join orders o on o.shop_id = ${shopId} and o.number = r.number
         order by r.ago desc`, [slug, JSON.stringify(events)]],
    ]);
    await startSession(res, userId, { days: 1 });
    return { slug };
  } catch (err) {
    await sql('delete from users where id = $1', [userId]).catch(() => {});
    throw err;
  }
}
