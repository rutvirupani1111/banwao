// Neon Postgres over HTTPS with plain fetch. No driver, no dependencies.
// DATABASE_URL is the connection string of the least-privilege role banwao_app.

let target = null;

function endpoint() {
  const url = process.env.DATABASE_URL;
  if (!url) throw Object.assign(new Error('DATABASE_URL is not set'), { dbDown: true });
  if (!target || target.url !== url) target = { url, sqlUrl: `https://${new URL(url).hostname}/sql` };
  return target;
}

// Neon takes parameters as text (or null) and Postgres casts them to the column type.
// Arrays are sent as Postgres array literals of numbers; objects as JSON.
function toParam(v) {
  if (v === null || v === undefined) return null;
  if (Array.isArray(v)) return `{${v.map((x) => Number(x)).filter(Number.isFinite).join(',')}}`;
  if (typeof v === 'object') return JSON.stringify(v);
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  return String(v);
}

// Neon already returns int4, bool, json and text natively. Fix up the rest.
const INT8 = 20, INT8_ARR = 1016, NUMERIC = 1700, TSTZ = 1184;
function isoTime(v) {
  if (typeof v !== 'string') return v;
  const s = v.replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1').replace(/([+-]\d\d)$/, '$1:00');
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? v : d.toISOString();
}
function shape(result) {
  const rows = Array.isArray(result.rows) ? result.rows : [];
  const fix = (result.fields || []).filter((f) => [INT8, INT8_ARR, NUMERIC, TSTZ].includes(f.dataTypeID));
  if (!fix.length) return rows;
  for (const row of rows) {
    for (const f of fix) {
      const v = row[f.name];
      if (v === null || v === undefined) continue;
      if (f.dataTypeID === INT8 || f.dataTypeID === NUMERIC) row[f.name] = Number(v);
      else if (f.dataTypeID === INT8_ARR) row[f.name] = v.map(Number);
      else row[f.name] = isoTime(v);
    }
  }
  return rows;
}

async function post(payload, extraHeaders = {}, attempt = 0) {
  const { url, sqlUrl } = endpoint();
  let res;
  try {
    res = await fetch(sqlUrl, {
      method: 'POST',
      headers: { 'Neon-Connection-String': url, 'Content-Type': 'application/json', ...extraHeaders },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(12000),
    });
  } catch (err) {
    // Only when the connection was never made (DNS, refused, connect timeout) is it certain that
    // nothing ran, so only then is one more try safe for writes as well as reads.
    const code = err && err.cause && err.cause.code;
    if (attempt === 0 && ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'UND_ERR_CONNECT_TIMEOUT'].includes(code)) {
      return post(payload, extraHeaders, 1);
    }
    throw Object.assign(new Error('Database is not reachable'), { dbDown: true });
  }
  const text = await res.text();
  if (!res.ok) {
    let body = {};
    try { body = JSON.parse(text); } catch { /* not JSON */ }
    const err = new Error(`Database error (${res.status}) ${body.message || ''}`.trim());
    err.pgCode = body.code;
    err.constraint = body.constraint;
    if (res.status >= 500 && !body.code) err.dbDown = true;
    throw err;
  }
  return JSON.parse(text);
}

export async function sql(query, params = []) {
  return shape(await post({ query, params: params.map(toParam) }));
}

export async function one(query, params = []) {
  const rows = await sql(query, params);
  return rows[0] || null;
}

// Several statements in one transaction and one request. Neon runs them in order and rolls all
// of them back if one fails. Read Committed gives each statement a fresh view, so a statement
// that runs after a row lock sees what the lock holder committed.
// statements: [[query, params], ...]. Returns one array of rows per statement.
export async function transaction(statements) {
  const data = await post(
    { queries: statements.map(([query, params = []]) => ({ query, params: params.map(toParam) })) },
    { 'Neon-Batch-Isolation-Level': 'ReadCommitted', 'Neon-Batch-Read-Only': 'false' }
  );
  const results = Array.isArray(data.results) ? data.results : [];
  return statements.map((_, i) => (results[i] ? shape(results[i]) : []));
}
