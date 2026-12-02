import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canBuyerConfirmDelivery,
  computeDailyAdCostNaira,
  getNextVendorRpcStatus,
  isCloudinaryUrl,
  mapSupabaseFlashDrop,
  mapSupabaseOrderStatus,
  mapSupabaseOrderToStudentOrder,
  mapSupabaseProductToListing,
} from './supabaseMappers';

test('mapSupabaseOrderStatus translates DB statuses accurately', () => {
  assert.equal(mapSupabaseOrderStatus('pending_payment'), 'Order Placed');
  assert.equal(mapSupabaseOrderStatus('paid'), 'Order Placed');
  assert.equal(mapSupabaseOrderStatus('preparing'), 'Confirm and Preparing');
  assert.equal(mapSupabaseOrderStatus('shipped'), 'Delivered');
  assert.equal(mapSupabaseOrderStatus('delivered_by_vendor'), 'Delivered');
  assert.equal(mapSupabaseOrderStatus('completed'), 'Delivered');
  assert.equal(mapSupabaseOrderStatus('disputed'), 'Disputed');
  assert.equal(mapSupabaseOrderStatus('refunded'), 'Refunded');
  assert.equal(mapSupabaseOrderStatus('expired'), 'Refunded');
});

test('vendor forward transitions and buyer delivery confirmation guard', () => {
  assert.equal(getNextVendorRpcStatus('paid')?.nextDbStatus, 'preparing');
  assert.equal(getNextVendorRpcStatus('paid')?.label, 'Confirm');
  assert.equal(getNextVendorRpcStatus('preparing')?.nextDbStatus, 'delivered_by_vendor');
  assert.equal(getNextVendorRpcStatus('preparing')?.label, 'Delivered');
  assert.equal(getNextVendorRpcStatus('shipped')?.nextDbStatus, 'delivered_by_vendor');
  assert.equal(getNextVendorRpcStatus('delivered_by_vendor'), null);
  assert.equal(getNextVendorRpcStatus('completed'), null);

  assert.equal(canBuyerConfirmDelivery('paid'), false);
  assert.equal(canBuyerConfirmDelivery('preparing'), false);
  assert.equal(canBuyerConfirmDelivery('shipped'), true);
  assert.equal(canBuyerConfirmDelivery('delivered_by_vendor'), true);
});

test('isCloudinaryUrl and computeDailyAdCostNaira match SQL constraints', () => {
  assert.equal(isCloudinaryUrl('https://res.cloudinary.com/demo/image/upload/a.jpg'), true);
  assert.equal(isCloudinaryUrl('https://cloudinary.com/demo/video/upload/v.mp4'), true);
  assert.equal(isCloudinaryUrl('http://res.cloudinary.com/demo/image/upload/a.jpg'), false);
  assert.equal(isCloudinaryUrl('https://example.com/a.jpg'), false);

  assert.equal(computeDailyAdCostNaira(1), 1000);
  assert.equal(computeDailyAdCostNaira(7), 7000);
  assert.equal(computeDailyAdCostNaira(45), 30000);
});

test('product, flash drop, and order mappers preserve UUIDs and evidence types', () => {
  const prod = {
    id: '11111111-1111-4111-8111-111111111111',
    seller_id: '22222222-2222-4222-8222-222222222222',
    title: 'Hot Meat Pie & Zobo',
    description: 'Fresh batch',
    category: 'Food & Snacks',
    price: 700,
    is_flash_drop: true,
    original_price: 1000,
    flash_price: 700,
    stock_quantity: 5,
    duration_minutes: 60,
    expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
    image_url: 'https://res.cloudinary.com/demo/image/upload/pie.jpg',
    zone: 'School Hostel',
    is_active: true,
    created_at: new Date().toISOString(),
  };

  const sellerMap = new Map([
    [
      prod.seller_id,
      { id: prod.seller_id, full_name: 'Amaka Eze', avatar_url: null },
    ],
  ]);
  const listing = mapSupabaseProductToListing(prod, sellerMap.get(prod.seller_id));
  assert.equal(listing.dbUuid, prod.id);
  assert.equal(listing.price, 700);
  assert.equal(listing.sellerName, 'Amaka Eze');

  const drop = mapSupabaseFlashDrop(prod, sellerMap.get(prod.seller_id));
  assert.equal(drop.originalPrice, 1000);
  assert.equal(drop.price, 700);
  assert.ok(drop.minutesLeft >= 29);

  const order = mapSupabaseOrderToStudentOrder(
    {
      id: '33333333-3333-4333-8333-333333333333',
      order_number: 'GPC-1234ABCD',
      buyer_id: '44444444-4444-4444-8444-444444444444',
      seller_id: prod.seller_id,
      product_id: prod.id,
      quantity: 2,
      unit_price: 700,
      total_amount: 1400,
      platform_fee: 0,
      seller_payout: 0,
      delivery_location: 'Hostel Block B Room 12',
      status: 'disputed',
      dispute_reason: 'Cold snack delivered',
      dispute_evidence_urls: ['https://res.cloudinary.com/demo/video/upload/proof.mp4'],
      resolved_by: null,
      resolution_note: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
    new Map([[prod.id, prod]]),
    sellerMap
  );

  assert.equal(order.status, 'Disputed');
  assert.equal(order.dispute?.evidenceUrls[0].mediaType, 'video');
});

test('mapSupabaseOrderToStudentOrder surfaces seller vendor_note or notification fallback on buyer order card', () => {
  const prod = {
    id: '11111111-1111-4111-8111-111111111111',
    seller_id: '22222222-2222-4222-8222-222222222222',
    title: 'Hot Jollof Bowl',
    description: 'Hot food',
    category: 'Food & Snacks',
    price: 1500,
    is_flash_drop: false,
    original_price: null,
    flash_price: null,
    stock_quantity: 10,
    duration_minutes: null,
    expires_at: null,
    image_url: null,
    zone: 'School Hostel',
    is_active: true,
    created_at: new Date().toISOString(),
  };
  const baseRow = {
    id: '55555555-5555-4555-8555-555555555555',
    order_number: 'GPC-8888',
    buyer_id: '44444444-4444-4444-8444-444444444444',
    seller_id: prod.seller_id,
    product_id: prod.id,
    quantity: 1,
    unit_price: 1500,
    total_amount: 1500,
    platform_fee: 75,
    seller_payout: 1425,
    delivery_location: 'Hostel Block B',
    status: 'preparing',
    dispute_reason: null,
    dispute_evidence_urls: null,
    vendor_note: 'Confirmed! Cooking your jollof fresh now.',
    resolved_by: null,
    resolution_note: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  const withDirectVendorNote = mapSupabaseOrderToStudentOrder(
    baseRow,
    new Map([[prod.id, prod]]),
    new Map([[prod.seller_id, { id: prod.seller_id, full_name: 'Amaka Eze', avatar_url: null }]])
  );
  assert.equal(withDirectVendorNote.status, 'Confirm and Preparing');
  assert.equal(withDirectVendorNote.statusNote, 'Confirmed! Cooking your jollof fresh now.');

  const withNotificationFallback = mapSupabaseOrderToStudentOrder(
    { ...baseRow, status: 'delivered_by_vendor', vendor_note: null },
    new Map([[prod.id, prod]]),
    new Map([[prod.seller_id, { id: prod.seller_id, full_name: 'Amaka Eze', avatar_url: null }]]),
    undefined,
    new Map([[baseRow.id, 'Dropped at Hostel Block B gate!']])
  );
  assert.equal(withNotificationFallback.status, 'Delivered');
  assert.equal(withNotificationFallback.statusNote, 'Dropped at Hostel Block B gate!');
  assert.ok(withNotificationFallback.deliveredAt);
  assert.ok(withNotificationFallback.autoReleaseAt);
  assert.equal(
    Date.parse(withNotificationFallback.autoReleaseAt!) -
      Date.parse(withNotificationFallback.deliveredAt!),
    24 * 60 * 60 * 1000
  );

  const explicitDeliveredAt = '2026-11-16T08:00:00.000Z';
  const explicitAutoReleaseAt = '2026-11-17T08:00:00.000Z';
  const withExplicitTimer = mapSupabaseOrderToStudentOrder(
    {
      ...baseRow,
      status: 'delivered_by_vendor',
      delivered_at: explicitDeliveredAt,
      auto_release_at: explicitAutoReleaseAt,
    },
    new Map([[prod.id, prod]]),
    new Map([[prod.seller_id, { id: prod.seller_id, full_name: 'Amaka Eze', avatar_url: null }]])
  );
  assert.equal(withExplicitTimer.deliveredAt, explicitDeliveredAt);
  assert.equal(withExplicitTimer.autoReleaseAt, explicitAutoReleaseAt);
});
