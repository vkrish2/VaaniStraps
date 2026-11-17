const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);

// Looks up just enough about a completed Checkout Session for the success
// page to display — never the full session (no need to expose customer
// PII to the browser here).
exports.handler = async (event) => {
  if (event.httpMethod !== 'GET') {
    return { statusCode: 405, body: 'Method Not Allowed' };
  }

  const sessionId = event.queryStringParameters?.session_id;
  if (!sessionId) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Missing session_id.' }) };
  }

  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);

    if (session.payment_status !== 'paid') {
      return { statusCode: 404, body: JSON.stringify({ error: 'Order not found.' }) };
    }

    return {
      statusCode: 200,
      body: JSON.stringify({ orderNumber: session.metadata?.orderNumber || '' }),
    };
  } catch (err) {
    console.error('get-order error:', err);
    return { statusCode: 404, body: JSON.stringify({ error: 'Order not found.' }) };
  }
};
