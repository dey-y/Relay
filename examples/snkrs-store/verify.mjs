import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';

const root = new URL('.', import.meta.url);
const read = (file) => readFile(new URL(file, root), 'utf8');
const index = await read('index.html');
const catalog = await read('js/catalog.js');
const cart = await read('js/cart.js');
const app = await read('js/app.js');
const { addToCart, updateCartQty, removeFromCart, getCartTotals } = await import('./js/cart.js');

for (const file of ['index.html', 'js/catalog.js', 'js/cart.js', 'js/app.js', 'css/styles.css']) assert.ok(existsSync(new URL(file, root)), `${file} existe`);
for (const silhouette of ['jordan-1-low', 'jordan-1-mid', 'jordan-1-high', 'dunk-sb', 'jordan-4']) assert.match(catalog, new RegExp(`silhouette:\\s*['"]${silhouette}['"]`), `catálogo incluye ${silhouette}`);
for (const id of ['catalog-grid', 'filter-bar', 'search-input', 'sort-select', 'cart-toggle', 'cart-count', 'cart-drawer', 'cart-items', 'cart-subtotal', 'product-modal', 'checkout-btn']) assert.match(index, new RegExp(`id=["']${id}["']`), `DOM incluye #${id}`);
assert.match(cart, /relay_snkrs_cart_v1/); assert.match(cart, /localStorage/); assert.match(cart, /add\(/); assert.match(cart, /remove\(/); assert.match(cart, /setQuantity/);
for (const token of ['SNKRS_CATALOG', 'catalog-grid', 'data-filter', 'search-input', 'sort-select', 'product-modal', 'cart-items', 'checkout-btn']) assert.match(app, new RegExp(token), `app usa ${token}`);
const catalogItems = [{ id: 'demo', priceEur: 100 }];
let items = addToCart([], 'demo', 42); items = addToCart(items, 'demo', 42); assert.deepEqual(items, [{ id: 'demo', sizeEu: '42', qty: 2 }]);
items = updateCartQty(items, 'demo', 42, 3); assert.equal(items[0].qty, 3); assert.deepEqual(removeFromCart(items, 'demo', 42), []);
assert.deepEqual(getCartTotals([{ id: 'demo', sizeEu: '42', qty: 3 }], catalogItems), { subtotal: 300, shipping: 0, total: 300, count: 3 });
const css = await read('css/styles.css');
for (const token of ['.product-card', '.btn-primary', '.modal-grid', '.size-btn', '.cart-item', '.toast']) assert.match(css, new RegExp(token.replace('.', '\\.')), `CSS incluye ${token}`);
console.log('✓ snkrs-store: catálogo, contratos DOM, filtros y carrito verificados');
