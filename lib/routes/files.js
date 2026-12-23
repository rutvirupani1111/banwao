// Photos. Phones shrink them before upload; the server checks the bytes, the size and the shop's
// storage, keeps them in Postgres, and serves them only to someone holding the link.
import { sql, one } from '../db.js';
import { fail } from '../http.js';
import { token } from '../auth.js';

const MAX_BYTES = 900 * 1024;
const SHOP_STORAGE = 150 * 1024 * 1024;
const DEMO_STORAGE = 12 * 1024 * 1024;

function sniff(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 8 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export async function saveUpload(shop, body, purpose) {
  const b64 = typeof body.data === 'string' ? body.data.replace(/^data:[^;]+;base64,/, '') : '';
  if (!b64 || b64.length > Math.ceil(MAX_BYTES / 3) * 4 + 8) fail(413, 'photo_too_big');
  const buf = Buffer.from(b64, 'base64');
  if (!buf.length) fail(400, 'unsupported_image');
  if (buf.length > MAX_BYTES) fail(413, 'photo_too_big');
  const mime = sniff(buf);
  if (!mime) fail(415, 'unsupported_image');
  const w = Number.isInteger(body.width) && body.width > 0 && body.width <= 10000 ? body.width : null;
  const h = Number.isInteger(body.height) && body.height > 0 && body.height <= 10000 ? body.height : null;
  const used = await one('select coalesce(sum(bytes), 0)::bigint as n from files where shop_id = $1', [shop.id]);
  if (used.n + buf.length > (shop.is_demo ? DEMO_STORAGE : SHOP_STORAGE)) fail(507, 'storage_full');
  const key = token(18);
  const row = await one(
    `insert into files (shop_id, purpose, mime, bytes, width, height, access_key, data)
     values ($1, $2, $3, $4, $5, $6, $7, decode($8, 'base64')) returning id`,
    [shop.id, purpose, mime, buf.length, w, h, key, buf.toString('base64')]
  );
  return { id: row.id, url: `/api/files/${row.id}/${key}` };
}

export async function serveFile(req, res, { id, key }) {
  if (!/^\d{1,15}$/.test(id) || !/^[A-Za-z0-9_-]{16,40}$/.test(key)) fail(404, 'not_found');
  const f = await one(
    `select mime, purpose, translate(encode(data, 'base64'), E'\\n', '') as b64 from files where id = $1 and access_key = $2`,
    [id, key]
  );
  if (!f) fail(404, 'not_found');
  const buf = Buffer.from(f.b64, 'base64');
  res.statusCode = 200;
  res.setHeader('Content-Type', f.mime);
  res.setHeader('Content-Length', String(buf.length));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  res.setHeader('Cache-Control', f.purpose === 'product' ? 'public, max-age=31536000, immutable' : 'private, max-age=604800, immutable');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.end(buf);
}
