// Fixed-window rate limits kept in Postgres, so they hold across every serverless instance.
import { sql } from './db.js';
import { fail } from './http.js';

// rules: [{ key, max, window }] with window in seconds. All rules are counted in one query.
// Throws 429 with Retry-After when any rule is over its limit.
export async function limit(rules) {
  const now = Math.floor(Date.now() / 1000);
  const values = [];
  const params = [];
  rules.forEach((r, i) => {
    values.push(`($${i * 2 + 1}, $${i * 2 + 2}, 1)`);
    params.push(r.key, Math.floor(now / r.window));
  });
  const rows = await sql(
    `insert into rate_hits (key, bucket, count) values ${values.join(', ')}
     on conflict (key, bucket) do update set count = rate_hits.count + 1
     returning key, count`,
    params
  );
  const counts = new Map(rows.map((r) => [r.key, r.count]));
  let wait = 0;
  for (const r of rules) {
    if ((counts.get(r.key) || 0) > r.max) wait = Math.max(wait, (Math.floor(now / r.window) + 1) * r.window - now);
  }
  if (wait) fail(429, 'too_many', { retryAfter: Math.max(1, wait) });
}
