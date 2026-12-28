import { withLambda } from '@netlify/aws-lambda-compat';
import Stripe from 'stripe';
import inventory from './_lib/inventory.js';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
const { claimStockForSession, markAirtableSaved } = inventory;

export default withLambda(async (event) => {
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
      expand: ['customer_details', 'payment_intent'],
    });

    // Pull the purchased items straight from Stripe's own record of the
    // session rather than round-tripping our own JSON through metadata —
    // metadata values cap at 500 characters, so a cart with enough distinct
    // items would silently truncate mid-JSON and fail to parse.
    const lineItems = await stripe.checkout.sessions.listLineItems(session.id, {
      limit: 100,
      expand: ['data.price.product'],
    });

    // 1. Take the stock (all-or-nothing, once per session).
    const result = await claimStockForSession({
      sessionId: fullSession.id,
      orderNumber: fullSession.metadata?.orderNumber || '',
      items: lineItems.data.map(stockItemFromLineItem),
    });
    const confirmed = result.outcome === 'confirmed';

    // 2. Capture the money, or release the card hold so the customer is
    //    never charged for something we can't ship.
    await settlePayment(fullSession.payment_intent, confirmed, fullSession.id);

    // 3. Record the order in Airtable (skipped on a retried webhook that
    //    already saved it).
    if (result.airtable_saved) {
      return { statusCode: 200, body: JSON.stringify({ received: true }) };
    }

    const shippingAddress =
      fullSession.shipping_details?.address ||
      fullSession.collected_information?.shipping_details?.address ||
      fullSession.customer_details?.address;

    const cents = (n) => ((n || 0) / 100).toFixed(2);

    const order = {
      orderNumber: fullSession.metadata?.orderNumber || '',
      stripeSessionId: fullSession.id,
      createdAt: new Date().toISOString(),
      amountShipping: cents(fullSession.total_details?.amount_shipping),
      amountTax: cents(fullSession.total_details?.amount_tax),
      amountTotal: cents(fullSession.amount_total),
      currency: (fullSession.currency || 'usd').toUpperCase(),
      customerName: fullSession.customer_details?.name || '',
      customerEmail: fullSession.customer_details?.email || '',
      customerPhone: fullSession.customer_details?.phone || '',
      shippingAddress: formatAddress(shippingAddress),
      items: lineItems.data.map((li) => ({
        description: li.description,
        quantity: li.quantity,
        lineTotal: cents(li.amount_subtotal), // before tax
      })),
    };

    await saveOrder(order, confirmed ? 'New' : 'Rejected – out of stock');
    await markAirtableSaved(fullSession.id);

    return { statusCode: 200, body: JSON.stringify({ received: true }) };
  } catch (err) {
    // Return a 500 so Stripe retries the webhook automatically instead of
    // silently losing an order if our storage step fails.
    console.error('Failed to process order:', err);
    return { statusCode: 500, body: JSON.stringify({ error: 'Order processing failed.' }) };
  }
});

// Which stock row a Stripe line item belongs to. New sessions carry
// { product, size } in the product metadata; the description parse is a
// fallback for sessions created before that was added.
function stockItemFromLineItem(li) {
  const meta = li.price?.product?.metadata || {};
  if (meta.product && meta.size) {
    return { product: meta.product, size: meta.size, qty: li.quantity };
  }
  const m = /^(.*) — Size (.*)$/.exec(li.description || '');
  return { product: m ? m[1] : li.description, size: m ? m[2] : '', qty: li.quantity };
}

async function settlePayment(paymentIntent, confirmed, sessionId) {
  if (!paymentIntent || typeof paymentIntent !== 'object') {
    throw new Error(`Session ${sessionId} has no payment intent`);
  }
  if (paymentIntent.status !== 'requires_capture') {
    // Already captured/cancelled on an earlier delivery of this webhook
    // (or created before manual capture was turned on) — nothing to do.
    if (!confirmed && paymentIntent.status === 'succeeded') {
      console.error(
        `Order ${sessionId} was rejected for stock but payment ${paymentIntent.id} was already captured — refund it in Stripe.`
      );
    }
    return;
  }
  if (confirmed) {
    await stripe.paymentIntents.capture(paymentIntent.id, {}, { idempotencyKey: `capture-${sessionId}` });
  } else {
    await stripe.paymentIntents.cancel(
      paymentIntent.id,
      { cancellation_reason: 'abandoned' },
      { idempotencyKey: `cancel-${sessionId}` }
    );
  }
}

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
     Shipping Address | Items | Shipping | Tax | Total | Currency |
     Created At | Status | Tracking Number

   Items line totals are before tax. Shipping and Tax are the order-level
   amounts; Total is what the customer actually paid (items + shipping + tax).

   Status is set to "New" on creation, or "Rejected – out of stock" when
   an item sold out before payment finished (card hold released, customer
   not charged — email them by hand for now). Update Status (and Tracking
   Number) by hand in Airtable as orders are packed and shipped.
--------------------------------------------------------------------- */
async function saveOrder(order, status) {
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
      // Lets Airtable convert "4.21" into a number if the column is a
      // Number/Currency field rather than text.
      typecast: true,
      fields: {
        'Order Number': order.orderNumber,
        'Stripe Session ID': order.stripeSessionId,
        'Customer Name': order.customerName,
        Email: order.customerEmail,
        Phone: order.customerPhone,
        'Shipping Address': order.shippingAddress,
        Items: JSON.stringify(order.items),
        Shipping: order.amountShipping,
        Tax: order.amountTax,
        Total: order.amountTotal,
        Currency: order.currency,
        'Created At': order.createdAt,
        Status: status,
      },
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Airtable save failed: ${text}`);
  }
}
