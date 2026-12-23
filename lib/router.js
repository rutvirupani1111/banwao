// One serverless function serves the whole API (Vercel Hobby allows 12 per deployment).
import { send, sendError, fail, assertSameOrigin } from './http.js';
import { requireMaker } from './auth.js';
import { sql } from './db.js';
import * as pub from './routes/public.js';
import * as auth from './routes/auth.js';
import * as mk from './routes/maker.js';
import { serveFile } from './routes/files.js';
import { startDemo } from './demo.js';

const routes = [];
// who: 'any' (no sign-in), 'maker' (signed in; handler gets the maker as 4th argument)
function add(method, pattern, who, fn) {
  const keys = [];
  const re = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; })}$`);
  routes.push({ method, re, keys, who, fn });
}

add('GET', '/health', 'any', async (req, res) => {
  const t = Date.now();
  await sql('select 1');
  send(res, 200, { ok: true, db: Date.now() - t });
});

add('GET', '/shops/:slug', 'any', pub.getShop);
add('GET', '/shops/:slug/dates', 'any', pub.getDates);
add('POST', '/shops/:slug/uploads', 'any', pub.uploadReference);
add('POST', '/shops/:slug/orders', 'any', pub.placeOrder);
add('GET', '/status/:token', 'any', pub.getStatus);
add('POST', '/status/:token/payment', 'any', pub.claimPayment);
add('POST', '/status/:token/approve', 'any', (req, res, p) => pub.respondPreview(req, res, p, 'approve'));
add('POST', '/status/:token/change', 'any', (req, res, p) => pub.respondPreview(req, res, p, 'change'));
add('GET', '/files/:id/:key', 'any', serveFile);

add('POST', '/auth/signup', 'any', auth.signup);
add('GET', '/auth/slug', 'any', auth.slugCheck);
add('POST', '/auth/login', 'any', auth.login);
add('POST', '/auth/logout', 'any', auth.logout);
add('POST', '/auth/reset', 'any', auth.reset);
add('POST', '/demo/start', 'any', async (req, res) => send(res, 201, await startDemo(req, res)));
add('GET', '/me', 'any', auth.me);

add('POST', '/account/password', 'maker', auth.changePassword);
add('POST', '/account/recovery', 'maker', auth.newRecovery);
add('POST', '/account/delete', 'maker', auth.deleteAccount);
add('POST', '/account/lang', 'maker', auth.setLang);

add('GET', '/orders', 'maker', mk.listOrders);
add('GET', '/orders/counts', 'maker', mk.orderCounts);
add('POST', '/orders', 'maker', mk.createOrder);
add('GET', '/orders/:id', 'maker', mk.getOrder);
add('POST', '/orders/:id/action', 'maker', mk.orderAction);
add('POST', '/uploads', 'maker', mk.makerUpload);
add('GET', '/products', 'maker', mk.listProducts);
add('POST', '/products', 'maker', mk.createProduct);
add('POST', '/products/reorder', 'maker', mk.reorderProducts);
add('PUT', '/products/:id', 'maker', mk.updateProduct);
add('DELETE', '/products/:id', 'maker', mk.deleteProduct);
add('GET', '/shop', 'maker', mk.getSettings);
add('PUT', '/shop', 'maker', mk.updateSettings);
add('GET', '/calendar', 'maker', mk.getCalendar);
add('POST', '/calendar/block', 'maker', (req, res, p, m) => mk.blockDays(req, res, p, m, false));
add('POST', '/calendar/open', 'maker', (req, res, p, m) => mk.blockDays(req, res, p, m, true));
add('GET', '/dates', 'maker', mk.makerDates);
add('POST', '/ai/parse', 'maker', mk.aiParse);
add('GET', '/share', 'maker', mk.share);

// Daily clean-up, called by Vercel Cron with the CRON_SECRET bearer token.
add('GET', '/cron/daily', 'any', async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) fail(401, 'unauthorized');
  const run = async (q) => (await sql(`with d as (${q} returning 1) select count(*)::int as n from d`))[0].n;
  const out = {
    demos: await run(`delete from users where is_demo and created_at < now() - interval '24 hours'`),
    sessions: await run('delete from sessions where expires_at < now()'),
    looseFiles: await run(`delete from files where order_id is null and purpose <> 'product' and created_at < now() - interval '24 hours'`),
    productFiles: await run(`delete from files f where purpose = 'product' and created_at < now() - interval '24 hours'
                              and not exists (select 1 from products p where p.photo_id = f.id)`),
    rateRows: await run(`delete from rate_hits where created_at < now() - interval '2 days'`),
    privacy: await run(`update orders o set customer_phone = null, customer_address = null, pii_deleted_at = now()
                          from shops s where s.id = o.shop_id and s.auto_delete_days is not null and o.status = 'delivered'
                           and o.pii_deleted_at is null and o.delivered_at < now() - make_interval(days => s.auto_delete_days)`),
  };
  send(res, 200, { ok: true, ...out });
});

export async function handle(req, res) {
  try {
    const url = new URL(req.url || '/', 'http://local');
    const forwarded = url.searchParams.get('__p');
    url.searchParams.delete('__p');
    const path = forwarded !== null ? `/${forwarded.replace(/^\/+/, '')}` : url.pathname.replace(/^\/api/, '') || '/';
    // Vercel defines req.query as a lazy property; replace it rather than assign to it.
    Object.defineProperty(req, 'query', { value: Object.fromEntries(url.searchParams), writable: true, configurable: true, enumerable: true });
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    let found = null;
    let params = {};
    let pathMatched = false;
    for (const r of routes) {
      const mm = r.re.exec(path);
      if (!mm) continue;
      pathMatched = true;
      if (r.method !== method) continue;
      found = r;
      r.keys.forEach((k, i) => { params[k] = decodeURIComponent(mm[i + 1]); });
      break;
    }
    if (!found) fail(pathMatched ? 405 : 404, pathMatched ? 'method_not_allowed' : 'not_found');
    if (method !== 'GET') assertSameOrigin(req);
    if (found.who === 'maker') {
      const m = await requireMaker(req);
      return await found.fn(req, res, params, m);
    }
    return await found.fn(req, res, params);
  } catch (err) {
    return sendError(res, err);
  }
}
