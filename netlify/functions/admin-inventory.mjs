import { withLambda } from '@netlify/aws-lambda-compat';
import crypto from 'node:crypto';
import inventory from './_lib/inventory.js';

const { db, getAllStock, getThreshold } = inventory;

// Owner-only API behind the /admin page.
//
// Protected by HTTP Basic auth checked right here (user "admin", password =
// BASIC_AUTH_PASSWORD env var). The site-wide lock (edge-functions/site-lock.js)
// skips functions, so the function must check for itself.
//
// GET  → { threshold, items: [{ product, size, qty }] }
// POST { threshold?, updates?: [{ product, size, qty, expected }] }
//      Each update only applies if the current count still equals `expected`
//      (what the admin page showed). If a sale happened in between, that row
//      is returned in `conflicts` instead of silently overwriting the sale.

function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

function isAuthorized(event) {
  const expected = process.env.BASIC_AUTH_PASSWORD;
  if (!expected) return false; // never allow access when no password is configured
  const header = event.headers.authorization || event.headers.Authorization || '';
  const match = /^Basic\s+(.+)$/i.exec(header);
  if (!match) return false;
  const decoded = Buffer.from(match[1], 'base64').toString('utf8');
  const sep = decoded.indexOf(':');
  if (sep < 0) return false;
  return safeEqual(decoded.slice(0, sep), 'admin') && safeEqual(decoded.slice(sep + 1), expected);
}

const json = (statusCode, body, extraHeaders = {}) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extraHeaders },
  body: JSON.stringify(body),
});

export default withLambda(async (event) => {
  if (!isAuthorized(event)) {
    return json(401, { error: 'Unauthorized' }, { 'WWW-Authenticate': 'Basic realm="Vaani Admin", charset="UTF-8"' });
  }

  try {
    if (event.httpMethod === 'GET') {
      const [items, threshold] = await Promise.all([getAllStock(), getThreshold()]);
      return json(200, { threshold, items });
    }

    if (event.httpMethod !== 'POST') {
      return json(405, { error: 'Method Not Allowed' });
    }

    let body;
    try {
      body = JSON.parse(event.body || '{}');
    } catch {
      return json(400, { error: 'Invalid request body.' });
    }

    const isCount = (n) => Number.isInteger(n) && n >= 0 && n <= 100000;

    if (body.threshold !== undefined) {
      if (!isCount(body.threshold)) return json(400, { error: 'Threshold must be a whole number, 0 or more.' });
      await db().query(
        `INSERT INTO settings (key, value) VALUES ('low_stock_threshold', $1)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [String(body.threshold)]
      );
    }

    const updates = Array.isArray(body.updates) ? body.updates : [];
    const conflicts = [];
    let applied = 0;

    for (const u of updates) {
      if (typeof u.product !== 'string' || typeof u.size !== 'string' || !isCount(u.qty) || !isCount(u.expected)) {
        return json(400, { error: `Invalid stock value for ${u.product || '?'} (${u.size || '?'}).` });
      }
      const res = await db().query(
        `UPDATE inventory SET qty = $3, updated_at = now()
         WHERE product = $1 AND size = $2 AND qty = $4`,
        [u.product, u.size, u.qty, u.expected]
      );
      if (res.rowCount === 1) applied += 1;
      else conflicts.push({ product: u.product, size: u.size });
    }

    const [items, threshold] = await Promise.all([getAllStock(), getThreshold()]);
    return json(200, { applied, conflicts, threshold, items });
  } catch (err) {
    console.error('admin-inventory error:', err);
    return json(500, { error: 'Something went wrong talking to the database.' });
  }
});
