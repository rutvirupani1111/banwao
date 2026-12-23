// Calendar maths in the shop's own time zone. Dates are plain 'YYYY-MM-DD' strings.
import { sql } from './db.js';

export function todayIn(tz = 'Asia/Kolkata') {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export function addDays(d, n) {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

export const weekday = (d) => new Date(`${d}T00:00:00Z`).getUTCDay(); // 0 = Sunday
export const daysBetween = (a, b) => Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000);
export const isWorkDay = (shop, d) => (shop.work_days & (1 << weekday(d))) !== 0;

// Every day from `from` for `span` days, with how full it is.
// state: open | full | off (the shop does not work that weekday) | blocked (the maker closed it).
export async function dayStates(shop, from, span) {
  const to = addDays(from, span - 1);
  const [counts, blocked] = await Promise.all([
    sql(
      `select due_date::text as d, count(*)::int as n from orders
        where shop_id = $1 and status <> 'cancelled' and due_date between $2 and $3 group by 1`,
      [shop.id, from, to]
    ),
    sql('select day::text as d from blocked_days where shop_id = $1 and day between $2 and $3', [shop.id, from, to]),
  ]);
  const booked = new Map(counts.map((r) => [r.d, r.n]));
  const closed = new Set(blocked.map((r) => r.d));
  const out = [];
  for (let i = 0; i < span; i++) {
    const d = addDays(from, i);
    const n = booked.get(d) || 0;
    let state = 'open';
    if (closed.has(d)) state = 'blocked';
    else if (!isWorkDay(shop, d)) state = 'off';
    else if (n >= shop.orders_per_day) state = 'full';
    out.push({ d, booked: n, left: Math.max(0, shop.orders_per_day - n), state });
  }
  return out;
}

export const leadFor = (shop, product) =>
  product && product.lead_days !== null && product.lead_days !== undefined ? product.lead_days : shop.lead_days;

// What a customer can choose: the first day after the lead time, and the next free days.
export async function availability(shop, product, { span = 90 } = {}) {
  const today = todayIn(shop.timezone);
  const lead = leadFor(shop, product);
  const start = addDays(today, lead);
  const days = await dayStates(shop, start, span);
  const open = days.filter((x) => x.state === 'open');
  return {
    today,
    lead,
    start,
    earliest: open.length ? open[0].d : null,
    open: open.slice(0, 8).map((x) => x.d),
    unavailable: days.filter((x) => x.state !== 'open').map((x) => ({ d: x.d, state: x.state })),
    last: addDays(start, span - 1),
  };
}
