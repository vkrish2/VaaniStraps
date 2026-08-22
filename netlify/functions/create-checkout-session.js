const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
const { PRICES, SHIPPING_FEE } = require('./_lib/prices');

// Short human-friendly code (e.g. "VS-K2AZQ8XM") generated before checkout
// so the same order can be found by eye in both Stripe and Airtable.
function generateOrderNumber() {
  const time = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 4).toUpperCase();
  return `VS-${time}${rand}`;
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method Not Allowed' };
  }

  let items;
  try {
    ({ items } = JSON.parse(event.body || '{}'));
  } catch (err) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Invalid request body.' }) };
  }

  if (!Array.isArray(items) || items.length === 0) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Your cart is empty.' }) };
  }

  try {
    const line_items = items.map((item) => {
      const unitPrice = PRICES[item.name];

      if (unitPrice === undefined) {
        throw new Error(`"${item.name}" is not available for purchase right now.`);
      }

      const qty = Math.max(1, Math.min(20, parseInt(item.qty, 10) || 1));

      return {
        price_data: {
          currency: 'usd',
          product_data: {
            name: `${item.name} — Size ${item.size || 'S'}`,
          },
          // Stripe wants the smallest currency unit (cents), never a float dollar amount.
          unit_amount: Math.round(unitPrice * 100),
        },
        quantity: qty,
      };
    });

    // Flat-rate USPS shipping, added as its own line item so it shows up
    // separately in Stripe and in the Airtable order (which just mirrors
    // whatever line items the Stripe session ends up with).
    line_items.push({
      price_data: {
        currency: 'usd',
        product_data: { name: 'Shipping (USPS)' },
        unit_amount: Math.round(SHIPPING_FEE * 100),
      },
      quantity: 1,
    });

    const siteUrl = process.env.SITE_URL || `https://${event.headers.host}`;
    const orderNumber = generateOrderNumber();

    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items,
      metadata: {
        orderNumber,
      },
      // Also stamp the order number onto the resulting PaymentIntent/Charge —
      // metadata on the Checkout Session alone doesn't propagate there, and
      // that's the page you're actually on when issuing a refund, so it needs
      // to be visible without clicking through to the session first.
      payment_intent_data: {
        metadata: {
          orderNumber,
        },
      },
      // Collects full name + billing address on the Stripe-hosted page.
      billing_address_collection: 'required',
      // Collects a phone number on the Stripe-hosted page.
      phone_number_collection: { enabled: true },
      // Collects a shipping address. Add more countries as you expand where you ship.
      shipping_address_collection: { allowed_countries: ['US'] },
      success_url: `${siteUrl}/success.html?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${siteUrl}/cart.html`,
    });

    return {
      statusCode: 200,
      body: JSON.stringify({ url: session.url }),
    };
  } catch (err) {
    console.error('create-checkout-session error:', err);
    return {
      statusCode: 400,
      body: JSON.stringify({ error: err.message || 'Could not start checkout.' }),
    };
  }
};
