import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolvePreferredCheckoutMethod,
  canPayWithCampusWallet,
  applySquadVerificationToOrders,
} from './squadCheckout';
import { StudentOrder } from '../types';

test('resolvePreferredCheckoutMethod defaults to squad unless Supabase session & sufficient wallet exist', () => {
  assert.equal(
    resolvePreferredCheckoutMethod({
      isSupabaseItem: true,
      walletBalanceNaira: 10000,
      totalAmountNaira: 4500,
      hasSupabaseSession: true,
    }),
    'wallet'
  );

  // Firebase-only user without Supabase session should default to Squad
  assert.equal(
    resolvePreferredCheckoutMethod({
      isSupabaseItem: true,
      walletBalanceNaira: 10000,
      totalAmountNaira: 4500,
      hasSupabaseSession: false,
    }),
    'squad'
  );

  // Insufficient wallet balance should default to Squad
  assert.equal(
    resolvePreferredCheckoutMethod({
      isSupabaseItem: true,
      walletBalanceNaira: 1000,
      totalAmountNaira: 4500,
      hasSupabaseSession: true,
    }),
    'squad'
  );

  // Non-Supabase listing defaults to Squad
  assert.equal(
    resolvePreferredCheckoutMethod({
      isSupabaseItem: false,
      walletBalanceNaira: 10000,
      totalAmountNaira: 4500,
      hasSupabaseSession: true,
    }),
    'squad'
  );
});

test('canPayWithCampusWallet enforces Supabase item, session, and sufficient funds', () => {
  assert.equal(
    canPayWithCampusWallet({
      isSupabaseItem: true,
      walletBalanceNaira: 5000,
      totalAmountNaira: 5000,
      hasSupabaseSession: true,
    }),
    true
  );

  assert.equal(
    canPayWithCampusWallet({
      isSupabaseItem: true,
      walletBalanceNaira: 4999,
      totalAmountNaira: 5000,
      hasSupabaseSession: true,
    }),
    false
  );

  assert.equal(
    canPayWithCampusWallet({
      isSupabaseItem: false,
      walletBalanceNaira: 50000,
      totalAmountNaira: 5000,
      hasSupabaseSession: true,
    }),
    false
  );
});

test('applySquadVerificationToOrders updates matching order on success and failure without altering other orders', () => {
  const orders: StudentOrder[] = [
    {
      id: 'ord-1',
      orderNumber: 'GP-1001',
      listingId: 'l-1',
      listingTitle: 'Meat Pie Pack',
      listingType: 'product',
      category: 'Food & Snacks',
      price: 2500,
      quantity: 1,
      buyerName: 'Buyer',
      buyerPhone: '08011112222',
      sellerName: 'Vendor',
      sellerPhone: '08033334444',
      deliveryLocation: 'Block B Room 5',
      status: 'Order Placed',
      statusNote: 'Awaiting Squad payment verification',
      paymentStatus: 'Awaiting Squad Payment',
      paymentReference: 'SQD_REF_123',
      checkoutUrl: 'https://checkout.squadco.com/SQD_REF_123',
      createdAt: '2025-01-01T10:00:00Z',
      updatedAt: '2025-01-01T10:00:00Z',
      imageUrl: 'https://cdn.example.com/pie.jpg',
    },
    {
      id: 'ord-2',
      orderNumber: 'GP-1002',
      listingId: 'l-2',
      listingTitle: 'Charger',
      listingType: 'product',
      category: 'Academic & Tech',
      price: 4000,
      quantity: 1,
      buyerName: 'Buyer',
      buyerPhone: '08011112222',
      sellerName: 'Vendor 2',
      sellerPhone: '08055556666',
      deliveryLocation: 'Main Gate',
      status: 'Order Placed',
      statusNote: 'Pending',
      paymentStatus: 'Awaiting Squad Payment',
      paymentReference: 'SQD_REF_999',
      createdAt: '2025-01-01T10:00:00Z',
      updatedAt: '2025-01-01T10:00:00Z',
      imageUrl: 'https://cdn.example.com/charger.jpg',
    },
  ];

  const paidResult = applySquadVerificationToOrders(orders, 'SQD_REF_123', 'Paid via Squad', true);
  assert.equal(paidResult.matchedOrder?.paymentStatus, 'Paid via Squad');
  assert.match(paidResult.matchedOrder?.statusNote || '', /Paid & verified via Squad/);
  assert.equal(paidResult.orders[1].paymentStatus, 'Awaiting Squad Payment');

  const failedResult = applySquadVerificationToOrders(
    paidResult.orders,
    'SQD_REF_999',
    'Payment Failed',
    false
  );
  assert.equal(failedResult.matchedOrder?.paymentStatus, 'Payment Failed');
  assert.match(failedResult.matchedOrder?.statusNote || '', /Squad payment failed/);
});
