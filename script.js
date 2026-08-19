/* ---------------------------------------------
   Cart state
   Stored in localStorage so it survives navigating
   between pages and closing/reopening the tab.
---------------------------------------------- */
const CART_KEY = 'vaani_cart_v1';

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
    existing.qty += qty;
  } else {
    cart.push({ key, name, price, image, size, qty });
  }

  saveCart(cart);
}

function updateCartCount() {
  const cart = getCart();
  const totalQty = cart.reduce((sum, item) => sum + item.qty, 0);
  document.querySelectorAll('.cart-count').forEach((el) => {
    el.textContent = totalQty;
  });
}

function formatPrice(n) {
  return `$${n.toFixed(2)}`;
}

/* ---------------------------------------------
   Product pages: Add to Cart buttons
---------------------------------------------- */
function wireAddToCartButtons() {
  document.querySelectorAll('.btn-add-cart').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const card = btn.closest('.product-card');
      if (!card) return;

      const name = card.dataset.name || card.querySelector('h3')?.textContent || 'Item';
      const price = parseFloat(card.dataset.price || '0');
      const image = card.dataset.image || '';
      const sizeSelect = card.querySelector('.size-select');
      const qtyInput = card.querySelector('.qty-input');

      const size = sizeSelect ? sizeSelect.value : (card.dataset.size || 'S');
      let qty = qtyInput ? parseInt(qtyInput.value, 10) : 1;
      if (!qty || qty < 1) qty = 1;

      addToCart({ name, price, image, size, qty });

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
   Nav toggle (mobile menu)
---------------------------------------------- */
function wireNavToggle() {
  const toggle = document.querySelector('.nav-toggle');
  const links = document.querySelector('.nav-links');
  if (!toggle || !links) return;
  toggle.addEventListener('click', () => {
    links.classList.toggle('open');
  });
}

/* ---------------------------------------------
   Category tabs on the products page
---------------------------------------------- */
function activateTab(targetId, { scrollToTop = false } = {}) {
  const tabButtons = document.querySelectorAll('.tab-btn');
  const targetBtn = document.querySelector(`.tab-btn[data-tab="${targetId}"]`);
  if (!targetBtn) return;

  tabButtons.forEach((b) => b.classList.remove('active'));
  targetBtn.classList.add('active');

  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === targetId);
  });

  if (scrollToTop) {
    // Jumping here from deep in a product grid — scroll back up to the
    // nav so the (now-active) panel is actually visible, not just active.
    const nav = document.querySelector('.category-nav');
    if (nav) nav.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } else {
    targetBtn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
  }
}

function wireCategoryTabs() {
  const tabButtons = document.querySelectorAll('.tab-btn');
  if (!tabButtons.length) return;

  tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      activateTab(btn.getAttribute('data-tab'));
    });
  });

  // If arriving via a link like products.html#luxury, open that tab.
  const hash = window.location.hash.replace('#', '');
  if (hash) {
    activateTab(hash);
  }
}

/* ---------------------------------------------
   "Sizing guide" links on product cards
---------------------------------------------- */
function wireSizingLinks() {
  document.querySelectorAll('.sizing-link').forEach((link) => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      activateTab('sizing', { scrollToTop: true });
    });
  });
}

/* ---------------------------------------------
   Product image toggle (e.g. "on model" vs "strap only")
---------------------------------------------- */
function wireImageToggles() {
  document.querySelectorAll('.product-image').forEach((wrap) => {
    const buttons = wrap.querySelectorAll('.img-toggle-btn');
    const img = wrap.querySelector('img');
    if (!buttons.length || !img) return;

    buttons.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (btn.classList.contains('active')) return;
        img.src = btn.dataset.image;
        buttons.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });
  });
}

/* ---------------------------------------------
   Cart page rendering
---------------------------------------------- */
function renderCartRow(item) {
  const row = document.createElement('div');
  row.className = 'cart-row';
  row.dataset.key = item.key;

  const subtotal = item.price * item.qty;
  const imageHtml = item.image
    ? `<img src="${item.image}" alt="${item.name}">`
    : '<span class="cart-row-noimg">No photo</span>';

  row.innerHTML = `
    <div class="cart-row-item">
      <div class="cart-row-image">${imageHtml}</div>
      <div class="cart-row-name">${item.name}</div>
    </div>
    <div class="cart-row-size">${item.size}</div>
    <div class="cart-row-price">${formatPrice(item.price)}</div>
    <div class="cart-row-qty">
      <button type="button" class="qty-btn qty-decrease" aria-label="Decrease quantity">&minus;</button>
      <input type="number" class="cart-qty-input" min="1" max="20" value="${item.qty}">
      <button type="button" class="qty-btn qty-increase" aria-label="Increase quantity">+</button>
    </div>
    <div class="cart-row-subtotal">${formatPrice(subtotal)}</div>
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
  cart.forEach((item) => {
    itemsEl.appendChild(renderCartRow(item));
  });

  updateCartTotals(cart);
}

function updateCartTotals(cart) {
  const totalItemsEl = document.getElementById('cart-item-count');
  const totalPriceEl = document.getElementById('cart-total');
  if (!totalItemsEl || !totalPriceEl) return;

  const totalQty = cart.reduce((sum, item) => sum + item.qty, 0);
  const totalPrice = cart.reduce((sum, item) => sum + item.price * item.qty, 0);

  totalItemsEl.textContent = totalQty;
  totalPriceEl.textContent = formatPrice(totalPrice);
}

function changeLineQty(key, newQty) {
  let cart = getCart();
  const line = cart.find((item) => item.key === key);
  if (!line) return;

  if (newQty < 1) {
    cart = cart.filter((item) => item.key !== key);
  } else {
    line.qty = newQty;
  }

  saveCart(cart);
  renderCart();
}

function removeLine(key) {
  const cart = getCart().filter((item) => item.key !== key);
  saveCart(cart);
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

    if (e.target.classList.contains('qty-increase')) {
      const input = row.querySelector('.cart-qty-input');
      changeLineQty(key, parseInt(input.value, 10) + 1);
    } else if (e.target.classList.contains('qty-decrease')) {
      const input = row.querySelector('.cart-qty-input');
      changeLineQty(key, parseInt(input.value, 10) - 1);
    } else if (e.target.classList.contains('cart-remove')) {
      removeLine(key);
    }
  });

  itemsEl.addEventListener('change', (e) => {
    if (!e.target.classList.contains('cart-qty-input')) return;
    const row = e.target.closest('.cart-row');
    const key = row.dataset.key;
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

/* ---------------------------------------------
   Shipping page: collect shipping details, add
   the flat shipping fee, then hand off to Stripe.
---------------------------------------------- */
const SHIPPING_FEE = 3;

async function startCheckout(cart, button) {
  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = 'Redirecting to secure checkout…';

  try {
    const response = await fetch('/.netlify/functions/create-checkout-session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: cart.map((item) => ({
          name: item.name,
          size: item.size,
          qty: item.qty,
          image: item.image,
        })),
      }),
    });

    let data;
    try {
      data = await response.json();
    } catch (parseErr) {
      // A non-JSON response (usually an HTML 404 page) means the
      // serverless function isn't actually running — most likely this
      // site is being served by a plain static server instead of
      // `netlify dev` or a real Netlify deploy.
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

/* ---------------------------------------------
   Keep the cart badge in sync across tabs
   (e.g. cart updated in another open tab)
---------------------------------------------- */
window.addEventListener('storage', (e) => {
  if (e.key === CART_KEY) {
    updateCartCount();
    renderCart();
  }
});

document.addEventListener('DOMContentLoaded', () => {
  wireAddToCartButtons();
  wireNavToggle();
  wireCategoryTabs();
  wireSizingLinks();
  wireImageToggles();
  wireCartPage();
  wireCheckoutButton();
  wireShippingPage();
  updateCartCount();
});
