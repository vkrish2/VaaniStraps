const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);

exports.handler = async (event) => {
  const signature = event.headers['stripe-signature'];
  // Netlify sometimes base64-encodes the raw body; Stripe's signature check
  // needs the exact raw bytes it sent, so decode first if needed.
  const rawBody = event.isBase64Encoded ? Buffer.from(event.body, 'base64') : event.body;
  let stripeEvent;

  try {
    // constructEvent verifies the payload really came from Stripe using the
    // raw request body — this is what stops anyone from faking a "paid" order.
    stripeEvent = stripe.webhooks.constructEvent(
      rawBody,
      signature,
      process.env.STRIPE_WEBHOOK_SECRET
    );
  } catch (err) {
    console.error('Webhook signature verification failed:', err.message);
    return { statusCode: 400, body: `Webhook Error: ${err.message}` };
  }

  if (stripeEvent.type !== 'checkout.session.completed') {
    // Not an event we care about for order storage — acknowledge and ignore.
    return { statusCode: 200, body: JSON.stringify({ received: true }) };
  }

  const session = stripeEvent.data.object;

  try {
    // Re-fetch the session with customer_details expanded so we reliably
    // get name/email/phone/address regardless of which webhook payload version fired.
    const fullSession = await stripe.checkout.sessions.retrieve(session.id, {
      expand: ['customer_details'],
    });

    // Pull the purchased items straight from Stripe's own record of the
    // session rather than round-tripping our own JSON through metadata —
    // metadata values cap at 500 characters, so a cart with enough distinct
    // items would silently truncate mid-JSON and fail to parse.
    const lineItems = await stripe.checkout.sessions.listLineItems(session.id, { limit: 100 });

    const shippingAddress =
      fullSession.shipping_details?.address || fullSession.customer_details?.address;

    const order = {
      orderNumber: fullSession.metadata?.orderNumber || '',
      stripeSessionId: fullSession.id,
      createdAt: new Date().toISOString(),
      amountTotal: (fullSession.amount_total / 100).toFixed(2),
      currency: (fullSession.currency || 'usd').toUpperCase(),
      customerName: fullSession.customer_details?.name || '',
      customerEmail: fullSession.customer_details?.email || '',
      customerPhone: fullSession.customer_details?.phone || '',
      shippingAddress: formatAddress(shippingAddress),
      items: lineItems.data.map((li) => ({
        description: li.description,
        quantity: li.quantity,
        lineTotal: (li.amount_total / 100).toFixed(2),
      })),
    };

    await saveOrder(order);

    return { statusCode: 200, body: JSON.stringify({ received: true }) };
  } catch (err) {
    // Return a 500 so Stripe retries the webhook automatically instead of
    // silently losing an order if our storage step fails.
    console.error('Failed to process order:', err);
    return { statusCode: 500, body: JSON.stringify({ error: 'Order processing failed.' }) };
  }
};

function formatAddress(address) {
  if (!address) return '';
  return [address.line1, address.line2, address.city, address.state, address.postal_code, address.country]
    .filter(Boolean)
    .join(', ');
}

/* ---------------------------------------------------------------------
   Order storage.

   This default implementation writes each order as a new row in an
   Airtable base — no database to stand up, and easy for a non-technical
   shop owner to open and read. Swap this function out for Google Sheets,
   Supabase, or anything else without touching the rest of the file.

   Required environment variables:
     AIRTABLE_API_KEY   — Airtable Personal Access Token
     AIRTABLE_BASE_ID    — starts with "app..."
     AIRTABLE_TABLE_NAME — e.g. "Orders"

   Expected Airtable columns (exact names, case-sensitive):
     Order Number | Stripe Session ID | Customer Name | Email | Phone |
     Shipping Address | Items | Total | Currency | Created At |
     Status | Tracking Number

   Status is set to "New" on creation. Update it (and Tracking Number)
   by hand in Airtable as orders are packed and shipped.
--------------------------------------------------------------------- */
async function saveOrder(order) {
  const url = `https://api.airtable.com/v0/${process.env.AIRTABLE_BASE_ID}/${encodeURIComponent(
    process.env.AIRTABLE_TABLE_NAME
  )}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.AIRTABLE_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      fields: {
        'Order Number': order.orderNumber,
        'Stripe Session ID': order.stripeSessionId,
        'Customer Name': order.customerName,
        Email: order.customerEmail,
        Phone: order.customerPhone,
        'Shipping Address': order.shippingAddress,
        Items: JSON.stringify(order.items),
        Total: order.amountTotal,
        Currency: order.currency,
        'Created At': order.createdAt,
        Status: 'New',
      },
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Airtable save failed: ${text}`);
  }
}
