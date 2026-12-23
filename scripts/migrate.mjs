// Applies db/migrations/*.sql in name order, once each, as the database owner.
// Usage: OWNER_DATABASE_URL=postgresql://... node scripts/migrate.mjs
// Each file runs in one transaction over Neon's HTTPS endpoint, so a failed file changes nothing.
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const url = process.env.OWNER_DATABASE_URL;
if (!url) { console.error('Set OWNER_DATABASE_URL'); process.exit(1); }
const sqlUrl = `https://${new URL(url).hostname}/sql`;
const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'db', 'migrations');

async function post(payload, batch) {
  const res = await fetch(sqlUrl, {
    method: 'POST',
    headers: {
      'Neon-Connection-String': url,
      'Content-Type': 'application/json',
      ...(batch ? { 'Neon-Batch-Isolation-Level': 'ReadCommitted', 'Neon-Batch-Read-Only': 'false' } : {}),
    },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.message || `HTTP ${res.status}`);
  return body;
}

function statements(text) {
  return text
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n')
    .split(/;\s*(?:\n|$)/)
    .map((s) => s.trim())
    .filter(Boolean);
}

await post({ query: 'create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())', params: [] });
const done = new Set((await post({ query: 'select name from schema_migrations', params: [] })).rows.map((r) => r.name));

for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
  if (done.has(file)) { console.log('skip', file); continue; }
  const list = statements(readFileSync(join(dir, file), 'utf8'));
  list.push(`insert into schema_migrations (name) values ('${file.replace(/'/g, "''")}')`);
  await post({ queries: list.map((query) => ({ query, params: [] })) }, true);
  console.log('applied', file, `(${list.length - 1} statements)`);
}
