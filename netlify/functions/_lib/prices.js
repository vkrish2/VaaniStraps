// Server-side source of truth for prices, in US dollars.
// This MUST be kept in sync with the prices shown in products.html.
// The browser only sends product names/sizes/quantities — the actual
// dollar amount charged always comes from this map, never from the client.

const PRICES = {
  'Elegant Pearl': 27,
  'Lavender Bloom': 27,
  'Lilac Silver': 27,
  'Simple Pearl': 27,
  'Sunny Duo': 27,
  'Triangle Beauty': 27,
  'Turquoise Pop': 27,
  'White Love': 27,
  'White Pop': 27,
  'Yellow Fun': 27,
  'Yellow Pop': 27,
  'Emerald Lagoon': 30,
  'Evil Eye': 30,
  'Kundan': 30,
  'Sunrise Bliss': 30,
  'Arm Cuff - Emerald': 12,
  'Arm Cuff - Gold': 12,
  'Arm Cuff - White Stone': 12,
};

// Flat-rate USPS shipping fee, in US dollars, added to every order.
const SHIPPING_FEE = 3;

module.exports = { PRICES, SHIPPING_FEE };
