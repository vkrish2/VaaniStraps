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
  // 'Arm Cuff' is still a placeholder product in the catalog — add its
  // real price here once it's a real listing, then it will be purchasable.
};

module.exports = { PRICES };
