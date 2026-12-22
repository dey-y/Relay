import { SNKRS_CATALOG, CATEGORIES, renderSneakerSvg, formatEur } from './catalog.js';
import { Cart } from './cart.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const state = { filter: 'all', query: '', sort: 'featured', selected: null };
let cart;

export function filteredCatalog() {
  const query = state.query.toLowerCase();
  const products = SNKRS_CATALOG.filter((p) => (state.filter === 'all' || p.silhouette === state.filter) && (!query || `${p.name} ${p.colorway} ${p.sku}`.toLowerCase().includes(query)));
  if (state.sort === 'price-asc') products.sort((a, b) => a.priceEur - b.priceEur);
  if (state.sort === 'price-desc') products.sort((a, b) => b.priceEur - a.priceEur);
  if (state.sort === 'name-asc') products.sort((a, b) => a.name.localeCompare(b.name));
  if (state.sort === 'featured') products.sort((a, b) => a.featuredRank - b.featuredRank);
  return products;
}

function productCard(product) {
  return `<article class="product-card"><div class="product-media">${renderSneakerSvg(product)}<span class="product-badge">${product.badge}</span></div><div class="product-body"><div class="product-meta"><span class="product-silhouette">${product.silhouetteLabel}</span><span class="product-sku">${product.sku}</span></div><h3 class="product-title">${product.name}</h3><p class="product-colorway">${product.colorway}</p><div class="product-footer"><strong class="product-price">${formatEur(product.priceEur)}</strong><button class="btn-primary" data-product="${product.id}">Ver tallas</button></div></div></article>`;
}

export function renderCatalog() {
  const grid = $('#catalog-grid'); if (!grid) return;
  const products = filteredCatalog(); grid.innerHTML = products.map(productCard).join('');
  const count = $('#catalog-count'); if (count) count.textContent = `${products.length} pares`;
  const empty = $('#empty-state'); if (empty) empty.hidden = products.length > 0;
  $$('.product-card [data-product]').forEach((button) => button.addEventListener('click', () => openProduct(button.dataset.product)));
}

export function openProduct(id) {
  const product = SNKRS_CATALOG.find((item) => item.id === id); const modal = $('#product-modal'); const content = $('#modal-content');
  if (!product || !modal || !content) return; state.selected = product;
  content.innerHTML = `<div class="modal-grid"><div class="modal-media">${renderSneakerSvg(product)}</div><div class="modal-info"><span class="eyebrow">${product.silhouetteLabel} · ${product.sku}</span><h2 id="modal-title">${product.name}</h2><p>${product.description}</p><strong>${formatEur(product.priceEur)}</strong><fieldset><legend>Selecciona talla EU</legend><div class="size-grid">${product.sizesEu.map((size) => `<button class="size-btn" type="button" data-size="${size}">${size}</button>`).join('')}</div></fieldset><button class="btn-primary" data-add-to-cart disabled>Añadir al carrito</button></div></div>`;
  modal.hidden = false; modal.setAttribute('aria-hidden', 'false'); modal.classList.add('is-open'); let selected;
  $$('.size-btn', modal).forEach((button) => button.addEventListener('click', () => { selected = button.dataset.size; $$('.size-btn', modal).forEach((item) => item.classList.toggle('is-selected', item === button)); $('[data-add-to-cart]', modal).disabled = false; }));
  $('[data-add-to-cart]', modal).addEventListener('click', () => { if (selected) { cart.add(product.id, selected); closeModal(); openCart(); toast('Añadido a la bolsa'); } });
}

function closeModal() { const modal = $('#product-modal'); if (modal) { modal.hidden = true; modal.setAttribute('aria-hidden', 'true'); modal.classList.remove('is-open'); } }
function openCart() { $('#cart-drawer')?.classList.add('is-open'); $('#cart-drawer')?.setAttribute('aria-hidden', 'false'); $('#cart-backdrop')?.removeAttribute('hidden'); $('#cart-toggle')?.setAttribute('aria-expanded', 'true'); }
function closeCart() { $('#cart-drawer')?.classList.remove('is-open'); $('#cart-drawer')?.setAttribute('aria-hidden', 'true'); $('#cart-backdrop')?.setAttribute('hidden', ''); $('#cart-toggle')?.setAttribute('aria-expanded', 'false'); }
function toast(message) { const region = $('#toast-region'); if (region) { region.innerHTML = `<div class="toast">${message}</div>`; setTimeout(() => { region.innerHTML = ''; }, 2500); } }

export function renderCart() {
  const container = $('#cart-items'); if (!container) return; const items = cart.snapshot();
  container.innerHTML = items.length ? items.map(({ product, sizeEu, qty }) => `<div class="cart-item"><div class="cart-item-thumb" aria-hidden="true">${renderSneakerSvg(product)}</div><div class="cart-item-info"><strong>${product.name}</strong><small>Talla EU ${sizeEu}</small></div><div class="cart-item-controls"><button class="qty-btn" data-action="decrease" data-id="${product.id}" data-size="${sizeEu}">−</button><span>${qty}</span><button class="qty-btn" data-action="increase" data-id="${product.id}" data-size="${sizeEu}">+</button><button class="cart-remove-btn" data-action="remove" data-id="${product.id}" data-size="${sizeEu}">×</button></div></div>`).join('') : '<p class="empty-state">Tu bolsa está vacía.</p>';
  const totals = cart.totals; $('#cart-count').textContent = totals.count; $('#cart-subtotal').textContent = formatEur(totals.subtotal); $('#cart-total').textContent = formatEur(totals.total); $('#cart-shipping').textContent = totals.shipping ? formatEur(totals.shipping) : 'Gratis';
  $$('[data-action]', container).forEach((button) => button.addEventListener('click', () => { const item = cart.items.find((entry) => entry.id === button.dataset.id && entry.sizeEu === button.dataset.size); if (button.dataset.action === 'remove') cart.remove(button.dataset.id, button.dataset.size); else cart.setQuantity(button.dataset.id, button.dataset.size, item.qty + (button.dataset.action === 'increase' ? 1 : -1)); }));
}

export function init() {
  cart = new Cart({ catalog: SNKRS_CATALOG, onChange: renderCart }); renderCatalog(); renderCart();
  $$('#filter-bar [data-filter]').forEach((button) => button.addEventListener('click', () => { state.filter = button.dataset.filter; $$('#filter-bar [data-filter]').forEach((item) => { item.classList.toggle('is-active', item === button); item.setAttribute('aria-pressed', item === button); }); renderCatalog(); }));
  $('#search-input')?.addEventListener('input', (event) => { state.query = event.target.value; renderCatalog(); }); $('#sort-select')?.addEventListener('change', (event) => { state.sort = event.target.value; renderCatalog(); }); $('#reset-filters-btn')?.addEventListener('click', () => { state.filter = 'all'; state.query = ''; $('#search-input').value = ''; renderCatalog(); });
  $('#cart-toggle')?.addEventListener('click', openCart); $('#cart-close')?.addEventListener('click', closeCart); $('#cart-backdrop')?.addEventListener('click', closeCart); $('#modal-close')?.addEventListener('click', closeModal);
  $('#checkout-btn')?.addEventListener('click', () => { if (!cart.count) return; cart.clear(); $('#checkout-feedback').hidden = false; $('#checkout-feedback').textContent = 'Pedido simulado correctamente. ¡Gracias!'; }); document.addEventListener('keydown', (event) => { if (event.key === 'Escape') { closeModal(); closeCart(); } });
}
if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', init);
