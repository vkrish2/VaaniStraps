import { withLambda } from '@netlify/aws-lambda-compat';
import Stripe from 'stripe';
import prices from './_lib/prices.js';
import inventory from './_lib/inventory.js';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
const { PRICES, SHIPPING_FEE } = prices;
const { findShortItems } = inventory;

// Short human-friendly code (e.g. "VS-K2AZQ8XM") generated before checkout
// so the same order can be found by eye in both Stripe and Airtable.
function generateOrderNumber() {
  const time = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 4).toUpperCase();
  return `VS-${time}${rand}`;
}

export default withLambda(async (event) => {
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
    const cleaned = items.map((item) => {
      if (PRICES[item.name] === undefined) {
        throw new Error(`"${item.name}" is not available for purchase right now.`);
      }
      return {
        product: item.name,
        size: String(item.size || ''),
        qty: Math.max(1, Math.min(20, parseInt(item.qty, 10) || 1)),
      };
    });

    // Soft stock check so shoppers find out *before* paying. Nothing is held
    // here — the webhook makes the final, atomic decision after payment.
    const short = await findShortItems(cleaned);
    if (short.length) {
      return {
        statusCode: 409,
        body: JSON.stringify({
          error: `Sorry, some items in your cart are no longer available: ${short
            .map((s) =>
              s.available === null
                ? `${s.product} (${s.size}) isn't a size we carry`
                : s.available > 0
                ? `${s.product} (${s.size}) — only ${s.available} left`
                : `${s.product} (${s.size}) — sold out`
            )
            .join('; ')}. Please update your cart.`,
          short,
        }),
      };
    }

    const line_items = cleaned.map(({ product, size, qty }) => {
      const unitPrice = PRICES[product];

      return {
        price_data: {
          currency: 'usd',
          product_data: {
            name: `${product} — Size ${size}`,
            // Read back by the webhook to know exactly which stock row to take.
            metadata: { product, size },
          },
          // Stripe wants the smallest currency unit (cents), never a float dollar amount.
          unit_amount: Math.round(unitPrice * 100),
          // Prices are pre-tax; Stripe Tax adds sales tax on top. The product
          // tax category comes from the default set in Dashboard → Tax settings.
          tax_behavior: 'exclusive',
        },
        quantity: qty,
      };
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
        // Only authorize the card here. The webhook captures the money once
        // it has taken the stock, or cancels the hold (customer is never
        // charged) if something sold out in the meantime.
        capture_method: 'manual',
      },
      // Collects full name + billing address on the Stripe-hosted page.
      billing_address_collection: 'required',
      // Collects a phone number on the Stripe-hosted page.
      phone_number_collection: { enabled: true },
      // Collects a shipping address. Add more countries as you expand where you ship.
      // Stripe Tax uses this address to pick the right state/city rate.
      shipping_address_collection: { allowed_countries: ['US'] },
      // Flat-rate USPS shipping as a real Stripe shipping rate (not a product
      // line item) so Stripe Tax treats it as shipping — some states, incl.
      // Washington, tax shipping charges and some don't.
      shipping_options: [
        {
          shipping_rate_data: {
            type: 'fixed_amount',
            display_name: 'USPS Standard Shipping',
            fixed_amount: { amount: Math.round(SHIPPING_FEE * 100), currency: 'usd' },
            tax_behavior: 'exclusive',
            tax_code: 'txcd_92010001', // Stripe's tax code for shipping
          },
        },
      ],
      // Calculate and collect sales tax via Stripe Tax. Tax is only charged in
      // states where a registration is added in Dashboard → Tax → Registrations.
      automatic_tax: { enabled: true },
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
});
