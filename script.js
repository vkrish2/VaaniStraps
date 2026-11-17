/* ---------------------------------------------
   Cart state
   Stored in localStorage so it survives navigating
   between pages and closing/reopening the tab.
   Prices stored here are for display only — the
   server (netlify/functions/_lib/prices.js) decides
   what is actually charged.
---------------------------------------------- */
const CART_KEY = 'vaani_cart_v1';
const SHIPPING_FEE = 3; // keep in sync with SHIPPING_FEE in _lib/prices.js

function getCart() {
  try {
    const raw = localStorage.getItem(CART_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (err) {
    console.error('Could not read cart from storage', err);
    return [];
  }
}

function saveCart(cart) {
  try {
    localStorage.setItem(CART_KEY, JSON.stringify(cart));
  } catch (err) {
    console.error('Could not save cart to storage', err);
  }
  updateCartCount();
}

// A single "line" in the cart is unique per product + size combo.
function makeLineKey(name, size) {
  return `${name}__${size}`;
}

function addToCart({ name, price, image, size, qty }) {
  const cart = getCart();
  const key = makeLineKey(name, size);
  const existing = cart.find((item) => item.key === key);

  if (existing) {
    existing.qty = Math.min(20, existing.qty + qty);
  } else {
    cart.push({ key, name, price, image, size, qty });
  }

  saveCart(cart);
}

function updateCartCount() {
  const totalQty = getCart().reduce((sum, item) => sum + item.qty, 0);
  document.querySelectorAll('.cart-count').forEach((el) => {
    el.textContent = totalQty;
  });
}

function formatPrice(n) {
  return `$${n.toFixed(2)}`;
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

/* ---------------------------------------------
   Product pages
---------------------------------------------- */
function wireImageToggles() {
  document.querySelectorAll('.image-toggle').forEach((toggle) => {
    const img = toggle.parentElement.querySelector('img');
    toggle.querySelectorAll('.img-toggle-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        toggle.querySelectorAll('.img-toggle-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        img.src = btn.dataset.image;
      });
    });
  });
}

function wireQuantitySteppers() {
  const MIN_QTY = 1;
  const MAX_QTY = 5;

  document.querySelectorAll('.qty-stepper').forEach((stepper) => {
    const valueEl = stepper.querySelector('.qty-value');
    const decBtn = stepper.querySelector('.qty-decrement');
    const incBtn = stepper.querySelector('.qty-increment');
    let qty = parseInt(valueEl.textContent, 10) || MIN_QTY;

    const render = () => {
      valueEl.textContent = qty;
      decBtn.disabled = qty <= MIN_QTY;
      incBtn.disabled = qty >= MAX_QTY;
    };

    decBtn.addEventListener('click', () => {
      qty = Math.max(MIN_QTY, qty - 1);
      render();
    });
    incBtn.addEventListener('click', () => {
      qty = Math.min(MAX_QTY, qty + 1);
      render();
    });

    render();
  });
}

// Reads everything needed for the cart straight from the product card.
// Cards can override the checkout name/size with data-name / data-size
// (used by Arm Cuffs, whose display name is just the colour).
function readProductCard(card) {
  const name = card.dataset.name || card.querySelector('h3')?.textContent.trim() || 'Item';
  const priceText = card.querySelector('.product-price')?.textContent || '0';
  const price = parseFloat(priceText.replace(/[^0-9.]/g, '')) || 0;
  const firstToggle = card.querySelector('.img-toggle-btn[data-image]');
  const image = firstToggle?.dataset.image || card.querySelector('.product-image img')?.getAttribute('src') || '';
  const sizeSelect = card.querySelector('.size-select');
  const size = sizeSelect ? sizeSelect.value : (card.dataset.size || 'One Size');
  const qty = parseInt(card.querySelector('.qty-value')?.textContent, 10) || 1;
  return { name, price, image, size, qty };
}

function wireAddToCartButtons() {
  document.querySelectorAll('.btn-add-cart').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const card = btn.closest('.product-card');
      if (!card) return;

      addToCart(readProductCard(card));

      const originalText = btn.textContent;
      btn.textContent = 'Added ✓';
      btn.classList.add('btn-added');
      setTimeout(() => {
        btn.textContent = originalText;
        btn.classList.remove('btn-added');
      }, 1200);
    });
  });
}

/* ---------------------------------------------
   Nav, tabs, sizing guide
---------------------------------------------- */
function wireNavToggle() {
  const toggle = document.querySelector('.nav-toggle');
  const links = document.querySelector('.nav-links');
  if (!toggle || !links) return;
  toggle.addEventListener('click', () => {
    links.classList.toggle('open');
  });
}

function activateTab(targetId) {
  document.querySelectorAll('.tab-btn').forEach((b) => {
    b.classList.toggle('active', b.getAttribute('data-tab') === targetId);
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === targetId);
  });
}

function wireCategoryTabs() {
  const tabButtons = document.querySelectorAll('.tab-btn');
  if (!tabButtons.length) return;
  tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => activateTab(btn.getAttribute('data-tab')));
  });

  // Arriving via a link like products.html#luxury opens that tab.
  const hash = window.location.hash.replace('#', '');
  if (hash && document.querySelector(`.tab-btn[data-tab="${CSS.escape(hash)}"]`)) {
    activateTab(hash);
  }
}

function wireSizingGuideLinks() {
  document.querySelectorAll('.sizing-guide-link').forEach((link) => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      activateTab('sizing');
      document.querySelector('.category-nav')?.scrollIntoView({ behavior: 'smooth' });
    });
  });
}

/* ---------------------------------------------
   Cart page
---------------------------------------------- */
function renderCartRow(item) {
  const row = document.createElement('div');
  row.className = 'cart-row';
  row.dataset.key = item.key;

  const imageHtml = item.image
    ? `<img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.name)}">`
    : '<span class="cart-row-noimg">No photo</span>';

  row.innerHTML = `
    <div class="cart-row-item">
      <div class="cart-row-image">${imageHtml}</div>
      <div class="cart-row-name">${escapeHtml(item.name)}</div>
    </div>
    <div class="cart-row-size">${escapeHtml(item.size)}</div>
    <div class="cart-row-price">${formatPrice(item.price)}</div>
    <div class="cart-row-qty">
      <button type="button" class="qty-btn qty-decrease" aria-label="Decrease quantity">&minus;</button>
      <input type="number" class="cart-qty-input" min="1" max="20" value="${item.qty}">
      <button type="button" class="qty-btn qty-increase" aria-label="Increase quantity">+</button>
    </div>
    <div class="cart-row-subtotal">${formatPrice(item.price * item.qty)}</div>
    <button type="button" class="cart-remove" aria-label="Remove item">&times;</button>
  `;

  return row;
}

function renderCart() {
  const emptyEl = document.getElementById('cart-empty');
  const contentEl = document.getElementById('cart-content');
  const itemsEl = document.getElementById('cart-items');
  if (!itemsEl || !emptyEl || !contentEl) return; // not on the cart page

  const cart = getCart();

  if (!cart.length) {
    emptyEl.style.display = 'block';
    contentEl.style.display = 'none';
    updateCartTotals(cart);
    return;
  }

  emptyEl.style.display = 'none';
  contentEl.style.display = 'grid';

  itemsEl.innerHTML = '';
  cart.forEach((item) => itemsEl.appendChild(renderCartRow(item)));

  updateCartTotals(cart);
}

function updateCartTotals(cart) {
  const totalItemsEl = document.getElementById('cart-item-count');
  const totalPriceEl = document.getElementById('cart-total');
  if (!totalItemsEl || !totalPriceEl) return;

  totalItemsEl.textContent = cart.reduce((sum, item) => sum + item.qty, 0);
  totalPriceEl.textContent = formatPrice(cart.reduce((sum, item) => sum + item.price * item.qty, 0));
}

function changeLineQty(key, newQty) {
  let cart = getCart();
  const line = cart.find((item) => item.key === key);
  if (!line) return;

  if (newQty < 1) {
    cart = cart.filter((item) => item.key !== key);
  } else {
    line.qty = Math.min(20, newQty);
  }

  saveCart(cart);
  renderCart();
}

function removeLine(key) {
  saveCart(getCart().filter((item) => item.key !== key));
  renderCart();
}

function wireCartPage() {
  const itemsEl = document.getElementById('cart-items');
  if (!itemsEl) return; // not on the cart page

  renderCart();

  // Event delegation: one set of listeners for all current & future rows
  itemsEl.addEventListener('click', (e) => {
    const row = e.target.closest('.cart-row');
    if (!row) return;
    const key = row.dataset.key;
    const input = row.querySelector('.cart-qty-input');

    if (e.target.classList.contains('qty-increase')) {
      changeLineQty(key, parseInt(input.value, 10) + 1);
    } else if (e.target.classList.contains('qty-decrease')) {
      changeLineQty(key, parseInt(input.value, 10) - 1);
    } else if (e.target.classList.contains('cart-remove')) {
      removeLine(key);
    }
  });

  itemsEl.addEventListener('change', (e) => {
    if (!e.target.classList.contains('cart-qty-input')) return;
    const key = e.target.closest('.cart-row').dataset.key;
    let qty = parseInt(e.target.value, 10);
    if (!qty || qty < 1) qty = 1;
    changeLineQty(key, qty);
  });

  const clearBtn = document.getElementById('clear-cart');
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      if (confirm('Remove all items from your cart?')) {
        saveCart([]);
        renderCart();
      }
    });
  }
}

/* ---------------------------------------------
   Checkout
---------------------------------------------- */
function showCheckoutError(message) {
  const errorEl = document.getElementById('checkout-error');
  if (!errorEl) return;
  errorEl.textContent = message;
  errorEl.classList.add('visible');
}

function clearCheckoutError() {
  const errorEl = document.getElementById('checkout-error');
  if (!errorEl) return;
  errorEl.textContent = '';
  errorEl.classList.remove('visible');
}

function wireCheckoutButton() {
  const checkoutBtn = document.getElementById('checkout-btn');
  if (!checkoutBtn) return; // not on the cart page

  checkoutBtn.addEventListener('click', () => {
    clearCheckoutError();
    if (!getCart().length) {
      showCheckoutError('Your cart is empty.');
      return;
    }
    window.location.href = 'shipping.html';
  });
}

async function startCheckout(cart, button) {
  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = 'Redirecting to secure checkout…';

  try {
    const response = await fetch('/.netlify/functions/create-checkout-session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // Only names/sizes/quantities are sent — the server sets the price.
      body: JSON.stringify({
        items: cart.map((item) => ({ name: item.name, size: item.size, qty: item.qty })),
      }),
    });

    let data;
    try {
      data = await response.json();
    } catch (parseErr) {
      // A non-JSON response (usually an HTML 404 page) means the serverless
      // function isn't running — e.g. served by a plain static server
      // instead of `netlify dev` or a real Netlify deploy.
      throw new Error(
        'Checkout isn\'t available yet — the site needs to be running via Netlify (netlify dev locally, or deployed on Netlify) for payments to work.'
      );
    }

    if (!response.ok || !data.url) {
      throw new Error(data.error || 'Could not start checkout. Please try again.');
    }

    window.location.href = data.url;
  } catch (err) {
    console.error('Checkout error:', err);
    showCheckoutError(err.message || 'Something went wrong. Please try again.');
    button.disabled = false;
    button.textContent = originalText;
  }
}

function wireShippingPage() {
  const form = document.getElementById('shipping-form');
  if (!form) return; // not on the shipping page

  const cart = getCart();
  if (!cart.length) {
    window.location.href = 'cart.html';
    return;
  }

  const subtotal = cart.reduce((sum, item) => sum + item.price * item.qty, 0);
  const totalQty = cart.reduce((sum, item) => sum + item.qty, 0);

  document.getElementById('shipping-item-count').textContent = totalQty;
  document.getElementById('shipping-subtotal').textContent = formatPrice(subtotal);
  document.getElementById('shipping-fee-display').textContent = formatPrice(SHIPPING_FEE);
  document.getElementById('shipping-total').textContent = formatPrice(subtotal + SHIPPING_FEE);

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    clearCheckoutError();

    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }

    startCheckout(getCart(), document.getElementById('shipping-next-btn'));
  });
}

// Keep the cart badge in sync if the cart changes in another open tab.
window.addEventListener('storage', (e) => {
  if (e.key === CART_KEY) {
    updateCartCount();
    renderCart();
  }
});

document.addEventListener('DOMContentLoaded', () => {
  wireImageToggles();
  wireNavToggle();
  wireCategoryTabs();
  wireQuantitySteppers();
  wireSizingGuideLinks();
  wireAddToCartButtons();
  wireCartPage();
  wireCheckoutButton();
  wireShippingPage();
  updateCartCount();
});
