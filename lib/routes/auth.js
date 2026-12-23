// Sign up, sign in, sign out, and password reset with the recovery code.
import { sql, one, transaction } from '../db.js';
import { send, fail, readJson, ipHash } from '../http.js';
import { limit } from '../rate.js';
import { hashSecret, verifySecret, burnTime, newRecoveryCode, normalizeRecovery, startSession, endSession, clearSessionCookie, currentMaker } from '../auth.js';
import { line, email as emailOf, password as passwordOf, slug as slugOf, oneOf } from '../valid.js';
import { aiEnabled } from '../ai.js';
import { todayIn } from '../dates.js';
import { DEMO_HOURS } from '../demo.js';

export function shopSettings(s) {
  return {
    id: s.id, slug: s.slug, name: s.name, about: s.about, city: s.city, whatsapp: s.whatsapp, instagram: s.instagram,
    upiId: s.upi_id, upiName: s.upi_name, advancePercent: s.advance_percent, ordersPerDay: s.orders_per_day,
    leadDays: s.lead_days, workDays: s.work_days, revisions: s.revisions, offersDelivery: s.offers_delivery,
    offersPickup: s.offers_pickup, deliveryNote: s.delivery_note, customRequests: s.custom_requests, policies: s.policies,
    autoDeleteDays: s.auto_delete_days, timezone: s.timezone, isDemo: s.is_demo, createdAt: s.created_at,
  };
}

export async function signup(req, res) {
  const ip = ipHash(req);
  await limit([{ key: `su:ip:h:${ip}`, max: 6, window: 3600 }, { key: `su:ip:d:${ip}`, max: 20, window: 86400 }]);
  const body = await readJson(req);
  const shopName = line(body.shopName, 'shopName', { max: 60, required: true });
  const slug = slugOf(body.slug);
  const email = emailOf(body.email);
  const password = passwordOf(body.password);
  const lang = oneOf(body.lang || 'en', 'lang', ['en', 'hi', 'gu']);
  const code = newRecoveryCode();
  const [ph, rh] = await Promise.all([hashSecret(password), hashSecret(normalizeRecovery(code))]);
  let rows;
  try {
    [rows] = await transaction([
      [`with u as (insert into users (email, password_hash, recovery_hash, lang) values ($1, $2, $3, $4) returning id)
        insert into shops (owner_id, slug, name, upi_name) select id, $5, $6, $6 from u returning owner_id, slug`,
        [email, ph, rh, lang, slug, shopName]],
    ]);
  } catch (err) {
    if (err.pgCode === '23505') fail(409, String(err.message).includes('slug') || err.constraint === 'shops_slug_key' ? 'slug_taken' : 'email_taken');
    throw err;
  }
  await startSession(res, rows[0].owner_id);
  send(res, 201, { recoveryCode: code, slug: rows[0].slug });
}

export async function slugCheck(req, res) {
  await limit([{ key: `sl:ip:m:${ipHash(req)}`, max: 60, window: 60 }]);
  let s;
  try { s = slugOf(req.query.slug); } catch (err) { return send(res, 200, { available: false, reason: err.extra && err.extra.reason }); }
  const taken = await one('select 1 as x from shops where slug = $1', [s]);
  send(res, 200, { available: !taken, slug: s, reason: taken ? 'taken' : null });
}

export async function login(req, res) {
  const ip = ipHash(req);
  const body = await readJson(req);
  const email = emailOf(body.email);
  const password = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
  await limit([{ key: `li:ip:q:${ip}`, max: 12, window: 900 }, { key: `li:em:h:${email}`.slice(0, 120), max: 10, window: 3600 }]);
  const user = await one('select id, password_hash from users where lower(email) = $1 and not is_demo', [email]);
  if (!user) { await burnTime(password); fail(401, 'wrong_login'); }
  if (!(await verifySecret(password, user.password_hash))) fail(401, 'wrong_login');
  await sql('delete from sessions where user_id = $1 and expires_at < now()', [user.id]);
  await startSession(res, user.id);
  send(res, 200, { ok: true });
}

export async function logout(req, res) {
  await endSession(req);
  clearSessionCookie(res);
  send(res, 200, { ok: true });
}

export async function reset(req, res) {
  const ip = ipHash(req);
  const body = await readJson(req);
  const email = emailOf(body.email);
  await limit([{ key: `rs:ip:h:${ip}`, max: 6, window: 3600 }, { key: `rs:em:h:${email}`.slice(0, 120), max: 5, window: 3600 }]);
  const code = normalizeRecovery(body.code);
  if (code.length !== 16) fail(400, 'invalid', { field: 'code', reason: 'format' });
  const password = passwordOf(body.password);
  const user = await one('select id, recovery_hash from users where lower(email) = $1 and not is_demo', [email]);
  if (!user) { await burnTime(code); fail(401, 'wrong_code'); }
  if (!(await verifySecret(code, user.recovery_hash))) fail(401, 'wrong_code');
  const fresh = newRecoveryCode();
  const [ph, rh] = await Promise.all([hashSecret(password), hashSecret(normalizeRecovery(fresh))]);
  await transaction([
    ['update users set password_hash = $2, recovery_hash = $3, password_changed_at = now() where id = $1', [user.id, ph, rh]],
    ['delete from sessions where user_id = $1', [user.id]],
  ]);
  await startSession(res, user.id);
  send(res, 200, { recoveryCode: fresh });
}

export async function me(req, res) {
  const m = await currentMaker(req);
  if (!m && req.query.soft === '1') return send(res, 200, { signedIn: false });
  if (req.query.soft === '1') return send(res, 200, { signedIn: true, isDemo: m.user.isDemo, shopName: m.shop.name });
  if (!m) fail(401, 'unauthorized');
  const products = await one('select count(*)::int as n from products where shop_id = $1', [m.shop.id]);
  const orders = await one('select count(*)::int as n from orders where shop_id = $1', [m.shop.id]);
  send(res, 200, {
    signedIn: true,
    user: { email: m.user.isDemo ? '' : m.user.email, lang: m.user.lang, isDemo: m.user.isDemo },
    shop: shopSettings(m.shop),
    counts: { products: products.n, orders: orders.n },
    ai: aiEnabled(),
    today: todayIn(m.shop.timezone),
    demoEndsAt: m.user.isDemo ? new Date(new Date(m.user.createdAt).getTime() + DEMO_HOURS * 3600 * 1000).toISOString() : null,
  });
}

// ---------- Account settings ----------

async function checkPassword(m, password) {
  if (m.user.isDemo) fail(403, 'demo_only');
  const u = await one('select password_hash from users where id = $1', [m.user.id]);
  if (!(await verifySecret(typeof password === 'string' ? password : '', u.password_hash))) fail(401, 'wrong_password');
}

export async function changePassword(req, res, params, m) {
  await limit([{ key: `cp:u:h:${m.user.id}`, max: 8, window: 3600 }]);
  const body = await readJson(req);
  await checkPassword(m, body.current);
  const ph = await hashSecret(passwordOf(body.password));
  await transaction([
    ['update users set password_hash = $2, password_changed_at = now() where id = $1', [m.user.id, ph]],
    ['delete from sessions where user_id = $1', [m.user.id]],
  ]);
  await startSession(res, m.user.id);
  send(res, 200, { ok: true });
}

export async function newRecovery(req, res, params, m) {
  await limit([{ key: `nr:u:h:${m.user.id}`, max: 6, window: 3600 }]);
  const body = await readJson(req);
  await checkPassword(m, body.password);
  const code = newRecoveryCode();
  await sql('update users set recovery_hash = $2 where id = $1', [m.user.id, await hashSecret(normalizeRecovery(code))]);
  send(res, 200, { recoveryCode: code });
}

export async function deleteAccount(req, res, params, m) {
  await limit([{ key: `da:u:h:${m.user.id}`, max: 6, window: 3600 }]);
  const body = await readJson(req);
  await checkPassword(m, body.password);
  if (String(body.confirm || '').trim().toLowerCase() !== m.shop.slug) fail(400, 'invalid', { field: 'confirm', reason: 'format' });
  await sql('delete from users where id = $1', [m.user.id]);
  clearSessionCookie(res);
  send(res, 200, { ok: true });
}

export async function setLang(req, res, params, m) {
  const body = await readJson(req);
  const lang = oneOf(body.lang, 'lang', ['en', 'hi', 'gu']);
  await sql('update users set lang = $2 where id = $1', [m.user.id, lang]);
  send(res, 200, { ok: true });
}
