// Request and response helpers shared by every API route.
import { createHash } from 'node:crypto';

export class HttpError extends Error {
  constructor(status, code, extra = {}) {
    super(code);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export const fail = (status, code, extra) => { throw new HttpError(status, code, extra); };

export function send(res, status, body, headers = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (!headers['Cache-Control']) res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(JSON.stringify(body));
}

export function sendError(res, err) {
  if (err instanceof HttpError) {
    const headers = {};
    if (err.status === 429 && err.extra.retryAfter) headers['Retry-After'] = String(err.extra.retryAfter);
    return send(res, err.status, { error: { code: err.code, ...err.extra } }, headers);
  }
  if (err && err.dbDown) return send(res, 503, { error: { code: 'db_unavailable' } });
  console.error('Unhandled API error:', err && err.message ? err.message : err);
  return send(res, 500, { error: { code: 'server_error' } });
}

const MAX_BODY = 3 * 1024 * 1024;

// Vercel parses JSON bodies into req.body. The local server does not, so read the stream then.
export async function readJson(req) {
  let body;
  try { body = req.body; } catch { fail(400, 'bad_request'); } // Vercel throws here on broken JSON
  if (body === undefined && typeof req.on === 'function') {
    body = await new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      req.on('data', (c) => {
        size += c.length;
        if (size > MAX_BODY) { reject(new HttpError(413, 'payload_too_large')); req.destroy(); return; }
        chunks.push(c);
      });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      req.on('error', reject);
    });
  }
  if (Buffer.isBuffer(body)) body = body.toString('utf8');
  if (typeof body === 'string') {
    try { body = body.trim() ? JSON.parse(body) : {}; } catch { fail(400, 'bad_request'); }
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'bad_request');
  return body;
}

export function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) {
      const k = part.slice(0, i).trim();
      try { out[k] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* skip bad cookie */ }
    }
  }
  return out;
}

export function cookie(name, value, { maxAge, dev }) {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAge}`];
  if (!dev) parts.push('Secure');
  return parts.join('; ');
}

// Writes from the browser must be same-origin JSON. A cross-site form cannot send JSON without
// a preflight, the session cookie is SameSite=Lax, and the Origin and Fetch Metadata headers
// are checked as well.
export function assertSameOrigin(req) {
  const ct = String(req.headers['content-type'] || '');
  if (!ct.toLowerCase().startsWith('application/json')) fail(415, 'bad_request');
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') fail(403, 'forbidden');
  const origin = req.headers.origin;
  if (origin) {
    let host;
    try { host = new URL(origin).host; } catch { fail(403, 'forbidden'); }
    const want = String(req.headers['x-forwarded-host'] || req.headers.host || '');
    if (host !== want) fail(403, 'forbidden');
  }
}

export function clientIp(req) {
  const raw = String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim()
    || (req.socket && req.socket.remoteAddress) || 'unknown';
  // One IPv6 home connection gets a whole /64, so count the /64 as one visitor.
  if (raw.includes(':')) return raw.split(':').slice(0, 4).join(':') + '::/64';
  return raw;
}

// IP addresses are never stored. Rate limits and records keep a salted hash.
export function ipHash(req) {
  return createHash('sha256').update(`${process.env.IP_SALT || 'dev-salt'}|${clientIp(req)}`).digest('base64url').slice(0, 22);
}

export function originOf(req) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost');
  const proto = String(req.headers['x-forwarded-proto'] || (host.startsWith('localhost') || host.startsWith('127.') ? 'http' : 'https'));
  return `${proto}://${host}`;
}
