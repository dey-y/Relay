export const CART_STORAGE_KEY = 'relay_snkrs_cart_v1';
export const FREE_SHIPPING_THRESHOLD = 250;
export const SHIPPING_COST_EUR = 12;

const valid = (item) => item && typeof item.id === 'string' && item.sizeEu != null;
export function loadCart(storage = globalThis.localStorage) {
  if (!storage) return [];
  try { return JSON.parse(storage.getItem(CART_STORAGE_KEY) || '[]').filter(valid).map((item) => ({ id: item.id, sizeEu: String(item.sizeEu), qty: Math.max(1, Number(item.qty) || 1) })); } catch { return []; }
}
export function saveCart(items, storage = globalThis.localStorage) { if (storage) storage.setItem(CART_STORAGE_KEY, JSON.stringify(items)); return items; }
export function addToCart(items, id, sizeEu, qty = 1) {
  const next = items.map((item) => ({ ...item })); const size = String(sizeEu); const existing = next.find((item) => item.id === id && item.sizeEu === size);
  if (existing) existing.qty += Math.max(1, Number(qty) || 1); else next.push({ id, sizeEu: size, qty: Math.max(1, Number(qty) || 1) }); return next;
}
export function updateCartQty(items, id, sizeEu, qty) { const next = items.map((item) => ({ ...item })); const item = next.find((entry) => entry.id === id && entry.sizeEu === String(sizeEu)); if (item) item.qty = Number(qty); return next.filter((entry) => entry.qty > 0); }
export function removeFromCart(items, id, sizeEu) { return items.filter((item) => !(item.id === id && item.sizeEu === String(sizeEu))); }
export function clearCart() { return []; }
export function getCartTotals(items, catalog) {
  const subtotal = items.reduce((sum, item) => sum + (catalog.find((product) => product.id === item.id)?.priceEur || 0) * item.qty, 0);
  const shipping = subtotal === 0 || subtotal >= FREE_SHIPPING_THRESHOLD ? 0 : SHIPPING_COST_EUR;
  return { subtotal, shipping, total: subtotal + shipping, count: items.reduce((sum, item) => sum + item.qty, 0) };
}

export class Cart {
  constructor({ catalog = [], onChange = () => {}, storage = globalThis.localStorage } = {}) { this.catalog = catalog; this.onChange = onChange; this.storage = storage; this.items = loadCart(storage); }
  snapshot() { return this.items.map((item) => ({ ...item, product: this.catalog.find((product) => product.id === item.id) || null })); }
  commit(items) { this.items = items; saveCart(items, this.storage); this.onChange(this.snapshot()); }
  add(id, sizeEu, qty = 1) { if (!this.catalog.some((product) => product.id === id)) return false; this.commit(addToCart(this.items, id, sizeEu, qty)); return true; }
  remove(id, sizeEu) { this.commit(removeFromCart(this.items, id, sizeEu)); }
  setQuantity(id, sizeEu, qty) { this.commit(updateCartQty(this.items, id, sizeEu, qty)); }
  clear() { this.commit(clearCart()); }
  get count() { return getCartTotals(this.items, this.catalog).count; }
  get subtotal() { return getCartTotals(this.items, this.catalog).subtotal; }
  get totals() { return getCartTotals(this.items, this.catalog); }
}
