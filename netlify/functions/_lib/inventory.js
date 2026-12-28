// Shared stock helpers. Stock counts live in Netlify Database (Postgres);
// see netlify/database/migrations for the tables.
const { getDatabase } = require('@netlify/database');

let pool;
function db() {
  // Created lazily so a function that never touches stock doesn't connect.
  if (!pool) {
    pool = getDatabase().pool;
    // The database sleeps when idle and drops open connections. Without this
    // listener that would crash the function; the pool just reconnects.
    pool.on('error', (err) => console.error('Idle database connection lost:', err.message));
  }
  return pool;
}

const DEFAULT_THRESHOLD = 5;

async function getThreshold(client = db()) {
  const { rows } = await client.query("SELECT value FROM settings WHERE key = 'low_stock_threshold'");
  const n = parseInt(rows[0]?.value, 10);
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_THRESHOLD;
}

async function getAllStock(client = db()) {
  const { rows } = await client.query(
    'SELECT product, size, qty FROM inventory ORDER BY sort_order, product, size'
  );
  return rows;
}

// Adds up quantities per product+size (the same strap could appear twice).
function combineItems(items) {
  const map = new Map();
  for (const it of items) {
    const key = `${it.product}__${it.size}`;
    const prev = map.get(key);
    if (prev) prev.qty += it.qty;
    else map.set(key, { product: it.product, size: it.size, qty: it.qty });
  }
  return [...map.values()];
}

// Read-only check used before sending the shopper to Stripe. Returns the
// items that can't be fully supplied right now (empty array = all good).
// This does NOT hold stock — the real decision happens in the webhook.
async function findShortItems(items) {
  const wanted = combineItems(items);
  const { rows } = await db().query(
    `SELECT product, size, qty FROM inventory
     WHERE (product, size) IN (SELECT * FROM unnest($1::text[], $2::text[]))`,
    [wanted.map((w) => w.product), wanted.map((w) => w.size)]
  );
  const onHand = new Map(rows.map((r) => [`${r.product}__${r.size}`, r.qty]));

  return wanted
    .map((w) => ({ ...w, available: onHand.get(`${w.product}__${w.size}`) ?? null }))
    .filter((w) => w.available === null || w.available < w.qty);
}

// Atomically takes stock for a whole order, exactly once per Stripe session.
// All-or-nothing: if any item is short, nothing is taken and the order is
// recorded as rejected.
//
// Returns the stored record: { outcome, short_items, airtable_saved, ... }.
// Calling it again for the same session just returns the first result.
async function claimStockForSession({ sessionId, orderNumber, items }) {
  const wanted = combineItems(items);
  const client = await db().connect();
  try {
    await client.query('BEGIN');

    // Lock this session's row (or reserve the id) so two concurrent webhook
    // deliveries for the same session can't both take stock.
    const existing = await client.query(
      'SELECT * FROM processed_sessions WHERE session_id = $1 FOR UPDATE',
      [sessionId]
    );
    if (existing.rows.length) {
      await client.query('COMMIT');
      return existing.rows[0];
    }

    // Lock the inventory rows in a fixed order (avoids deadlocks between
    // two orders touching the same items), then check every line.
    const sorted = [...wanted].sort((a, b) =>
      a.product === b.product ? a.size.localeCompare(b.size) : a.product.localeCompare(b.product)
    );
    const short = [];
    for (const w of sorted) {
      const { rows } = await client.query(
        'SELECT qty FROM inventory WHERE product = $1 AND size = $2 FOR UPDATE',
        [w.product, w.size]
      );
      const available = rows.length ? rows[0].qty : null;
      if (available === null || available < w.qty) short.push({ ...w, available });
    }

    if (!short.length) {
      for (const w of sorted) {
        await client.query(
          'UPDATE inventory SET qty = qty - $3, updated_at = now() WHERE product = $1 AND size = $2',
          [w.product, w.size, w.qty]
        );
      }
    }

    const outcome = short.length ? 'rejected' : 'confirmed';
    const inserted = await client.query(
      `INSERT INTO processed_sessions (session_id, order_number, outcome, items, short_items)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (session_id) DO NOTHING
       RETURNING *`,
      [sessionId, orderNumber, outcome, JSON.stringify(wanted), short.length ? JSON.stringify(short) : null]
    );

    if (!inserted.rows.length) {
      // Another delivery of the same webhook won the race — undo ours and use theirs.
      await client.query('ROLLBACK');
      const { rows } = await db().query('SELECT * FROM processed_sessions WHERE session_id = $1', [sessionId]);
      return rows[0];
    }

    await client.query('COMMIT');
    return inserted.rows[0];
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function markAirtableSaved(sessionId) {
  await db().query('UPDATE processed_sessions SET airtable_saved = true WHERE session_id = $1', [sessionId]);
}

async function getSessionResult(sessionId) {
  const { rows } = await db().query(
    'SELECT outcome, order_number, short_items FROM processed_sessions WHERE session_id = $1',
    [sessionId]
  );
  return rows[0] || null;
}

module.exports = {
  db,
  getThreshold,
  getAllStock,
  findShortItems,
  claimStockForSession,
  markAirtableSaved,
  getSessionResult,
};
