import { withLambda } from '@netlify/aws-lambda-compat';
import inventory from './_lib/inventory.js';

const { getAllStock, getThreshold } = inventory;

// Public stock status for the products and cart pages.
// Exact counts are only revealed when stock is low ("Only 3 left");
// otherwise the item is just reported as in stock.
//
// Response: { threshold, stock: { "<product>": { "<size>": { status, left } } } }
//   status: "in_stock" | "low" | "sold_out";  left: number, or null when in_stock
export default withLambda(async (event) => {
  if (event.httpMethod !== 'GET') {
    return { statusCode: 405, body: 'Method Not Allowed' };
  }

  try {
    const [rows, threshold] = await Promise.all([getAllStock(), getThreshold()]);
    const stock = {};
    for (const { product, size, qty } of rows) {
      const status = qty <= 0 ? 'sold_out' : qty <= threshold ? 'low' : 'in_stock';
      (stock[product] ||= {})[size] = { status, left: status === 'in_stock' ? null : Math.max(0, qty) };
    }

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      body: JSON.stringify({ threshold, stock }),
    };
  } catch (err) {
    console.error('stock error:', err);
    return { statusCode: 500, body: JSON.stringify({ error: 'Could not load stock.' }) };
  }
});
