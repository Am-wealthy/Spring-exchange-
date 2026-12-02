import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addItemToCart,
  canAddListingToCart,
  clampWidgetPosition,
  filterCartProductsOnly,
  getCartTotals,
  getDefaultCartPosition,
  isDragGesture,
  removeItemFromCart,
  shouldShowFloatingCart,
  updateCartItemQuantity,
} from './cart';
import { Listing } from '../types';

const sampleFood: Listing = {
  id: 'food-1',
  title: 'Meat Pie & Tigernut',
  listingType: 'product',
  category: 'Food & Snacks',
  price: 1200,
  sellerName: 'Amaka Eze',
  department: 'Food Tech',
  level: 'ND2',
  zone: 'School Hostel',
  locationDetails: 'Block C Room 22',
  whatsappNumber: '08011112222',
  availability: 'Free Now',
  isTopHustler: true,
  rating: 4.9,
  reviewCount: 15,
  imageUrl: 'https://example.com/pie.jpg',
  description: 'Fresh meat pie',
  tags: ['snacks'],
  deliveryAvailable: true,
  createdAt: '2026-01-01T00:00:00Z',
};

const sampleSecondProduct: Listing = {
  ...sampleFood,
  id: 'thrift-1',
  title: 'Vintage Thrift Shirt',
  listingType: 'product',
  category: 'Fashion & Thrift',
  price: 4000,
  sellerName: 'Somtochukwu Obi',
};

const sampleSkill: Listing = {
  ...sampleFood,
  id: 'skill-1',
  title: 'Knotless Braids',
  listingType: 'skill',
  category: 'Hair & Beauty',
  price: 7500,
  sellerName: 'Chidinma O.',
};

test('addItemToCart adds products, increments quantities, and blocks skills from cart', () => {
  assert.equal(canAddListingToCart(sampleFood), true);
  assert.equal(canAddListingToCart(sampleSkill), false);

  let cart = addItemToCart([], sampleFood);
  assert.equal(cart.length, 1);
  assert.equal(cart[0].quantity, 1);

  cart = addItemToCart(cart, sampleFood, 2);
  assert.equal(cart.length, 1);
  assert.equal(cart[0].quantity, 3);

  // Attempting to add a skill returns the cart unchanged
  cart = addItemToCart(cart, sampleSkill, 1);
  assert.equal(cart.length, 1);
  assert.equal(cart[0].listing.id, sampleFood.id);

  // Saved storage filter strips any legacy skill entries
  const filtered = filterCartProductsOnly([
    { listing: sampleFood, quantity: 1, addedAt: '2026-01-01T00:00:00Z' },
    { listing: sampleSkill, quantity: 1, addedAt: '2026-01-01T00:00:00Z' },
  ]);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].listing.id, sampleFood.id);
});

test('updateCartItemQuantity updates count and removes item when <= 0', () => {
  let cart = addItemToCart([], sampleFood, 2);
  cart = updateCartItemQuantity(cart, sampleFood.id, 5);
  assert.equal(cart[0].quantity, 5);

  cart = updateCartItemQuantity(cart, sampleFood.id, 0);
  assert.equal(cart.length, 0);
});

test('removeItemFromCart and getCartTotals compute accurate counts and subtotals', () => {
  let cart = addItemToCart([], sampleFood, 2);
  cart = addItemToCart(cart, sampleSecondProduct, 1);

  const totals = getCartTotals(cart);
  assert.equal(totals.totalItems, 3);
  assert.equal(totals.subtotalNaira, 6400);
  assert.equal(totals.uniqueSellersCount, 2);

  cart = removeItemFromCart(cart, sampleFood.id);
  const afterRemove = getCartTotals(cart);
  assert.equal(afterRemove.totalItems, 1);
  assert.equal(afterRemove.subtotalNaira, 4000);
  assert.equal(afterRemove.uniqueSellersCount, 1);
});

test('clampWidgetPosition keeps floating cart inside safe viewport bounds', () => {
  const clampedLow = clampWidgetPosition(
    { x: -100, y: 10 },
    { width: 1440, height: 900 },
    { width: 120, height: 100, margin: 12, topSafe: 72, bottomSafe: 16 }
  );
  assert.equal(clampedLow.x, 12);
  assert.equal(clampedLow.y, 72);

  const clampedHigh = clampWidgetPosition(
    { x: 2000, y: 1500 },
    { width: 1440, height: 900 },
    { width: 120, height: 100, margin: 12, topSafe: 72, bottomSafe: 16 }
  );
  assert.equal(clampedHigh.x, 1308);
  assert.equal(clampedHigh.y, 784);
});

test('getDefaultCartPosition stays above mobile bottom nav and inside viewport', () => {
  const mobilePos = getDefaultCartPosition(
    { width: 390, height: 844 },
    { width: 112, height: 96 }
  );
  assert.equal(mobilePos.x, 14);
  assert.ok(mobilePos.y <= 844 - 96 - 76);
});

test('isDragGesture separates taps from drag movements', () => {
  assert.equal(isDragGesture({ x: 100, y: 100 }, { x: 103, y: 102 }), false);
  assert.equal(isDragGesture({ x: 100, y: 100 }, { x: 115, y: 102 }), true);
});

test('shouldShowFloatingCart hides floating cart on orders, profile, news, and videos tabs', () => {
  assert.equal(shouldShowFloatingCart('feed'), true);
  assert.equal(shouldShowFloatingCart('seller'), true);
  assert.equal(shouldShowFloatingCart('orders'), false);
  assert.equal(shouldShowFloatingCart('profile'), false);
  assert.equal(shouldShowFloatingCart('news'), false);
  assert.equal(shouldShowFloatingCart('videos'), false);
});
