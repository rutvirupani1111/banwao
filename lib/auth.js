// Accounts: scrypt password hashes, a recovery code for resets, and HttpOnly session cookies.
import { scrypt, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { sql, one } from './db.js';
import { parseCookies, cookie, fail } from './http.js';

const N = 16384, R = 8, P = 1, KEYLEN = 32;
export const SESSION_COOKIE = 'bw_session';
const SESSION_DAYS = 30;
export const isDev = () => process.env.BANWAO_DEV === '1';

function derive(secret, salt, n = N, r = R, p = P) {
  return new Promise((resolve, reject) => {
    scrypt(secret, salt, KEYLEN, { N: n, r, p, maxmem: 64 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

export async function hashSecret(secret) {
  const salt = randomBytes(16);
  const key = await derive(secret, salt);
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifySecret(secret, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, salt, hash] = parts;
  const want = Buffer.from(hash, 'base64');
  const got = await derive(secret, Buffer.from(salt, 'base64'), Number(n), Number(r), Number(p));
  return want.length === got.length && timingSafeEqual(want, got);
}

// Used when the email is unknown, so a wrong email takes as long as a wrong password.
let dummy = null;
export async function burnTime(secret) {
  if (!dummy) dummy = await hashSecret('not-a-real-password');
  await verifySecret(secret, dummy);
}

export const token = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const sha256 = (s) => createHash('sha256').update(s).digest('base64url');

// Recovery codes: 16 characters from an alphabet without look-alikes (no 0/O, 1/I/L), shown as 4 groups.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export function newRecoveryCode() {
  const bytes = randomBytes(16);
  let s = '';
  for (let i = 0; i < 16; i++) s += ALPHABET[bytes[i] % ALPHABET.length];
  return s.match(/.{4}/g).join('-');
}
export const normalizeRecovery = (v) => String(v || '').toUpperCase().replace(/[^0-9A-Z]/g, '');

export async function startSession(res, userId, { days = SESSION_DAYS } = {}) {
  const t = token();
  await sql(
    `insert into sessions (token_hash, user_id, expires_at) values ($1, $2, now() + make_interval(days => $3))`,
    [sha256(t), userId, days]
  );
  res.setHeader('Set-Cookie', cookie(SESSION_COOKIE, t, { maxAge: days * 86400, dev: isDev() }));
}

export function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', cookie(SESSION_COOKIE, '', { maxAge: 0, dev: isDev() }));
}

export async function endSession(req) {
  const t = parseCookies(req)[SESSION_COOKIE];
  if (t) await sql('delete from sessions where token_hash = $1', [sha256(t)]);
}

// The signed-in maker and their shop, or null.
export async function currentMaker(req) {
  const t = parseCookies(req)[SESSION_COOKIE];
  if (!t || t.length > 100) return null;
  const row = await one(
    `select s.token_hash, s.last_seen_at, u.id as user_id, u.email, u.is_demo as user_is_demo, u.lang, u.created_at as user_created_at,
            sh.*
       from sessions s
       join users u on u.id = s.user_id
       join shops sh on sh.owner_id = u.id
      where s.token_hash = $1 and s.expires_at > now()`,
    [sha256(t)]
  );
  if (!row) return null;
  if (Date.now() - new Date(row.last_seen_at).getTime() > 3600 * 1000) {
    await sql('update sessions set last_seen_at = now() where token_hash = $1', [row.token_hash]).catch(() => {});
  }
  const { token_hash, last_seen_at, user_id, email, user_is_demo: userDemo, lang, user_created_at, ...shop } = row;
  return { user: { id: user_id, email, isDemo: userDemo, lang, createdAt: user_created_at }, shop };
}

export async function requireMaker(req) {
  const me = await currentMaker(req);
  if (!me) fail(401, 'unauthorized');
  return me;
}
