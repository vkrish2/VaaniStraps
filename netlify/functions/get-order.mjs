import { withLambda } from '@netlify/aws-lambda-compat';
import Stripe from 'stripe';
import inventory from './_lib/inventory.js';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
const { getSessionResult } = inventory;

// Tells the success page how an order turned out — never the full session
// (no need to expose customer PII to the browser here).
//
// Response: { status, orderNumber, shortItems? }
//   status: "pending"   — payment done, webhook hasn't decided yet (page polls)
//           "confirmed" — stock taken and card charged
//           "rejected"  — something sold out; card hold released, not charged
export default withLambda(async (event) => {
  if (event.httpMethod !== 'GET') {
    return { statusCode: 405, body: 'Method Not Allowed' };
  }

  const sessionId = event.queryStringParameters?.session_id;
  if (!sessionId) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Missing session_id.' }) };
  }

  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);

    // With manual capture a finished checkout is "unpaid" (authorized only)
    // until the webhook captures it, so check the session is complete instead.
    if (session.status !== 'complete') {
      return { statusCode: 404, body: JSON.stringify({ error: 'Order not found.' }) };
    }

    const result = await getSessionResult(sessionId);
    const body = {
      status: result ? result.outcome : 'pending',
      orderNumber: session.metadata?.orderNumber || '',
    };
    if (result?.outcome === 'rejected') {
      body.shortItems = (result.short_items || []).map(({ product, size }) => ({ product, size }));
    }

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      body: JSON.stringify(body),
    };
  } catch (err) {
    console.error('get-order error:', err);
    return { statusCode: 404, body: JSON.stringify({ error: 'Order not found.' }) };
  }
});
