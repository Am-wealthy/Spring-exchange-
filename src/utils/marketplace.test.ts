import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatNaira,
  cleanPhoneNumber,
  calculateDiscountPercent,
  validateFlashDropPrices,
  validateDetailedLocation,
  formatStudentEmailName,
  filterListings,
  generateCampusBioFallback,
  getOrderStatusStep,
  getNextOrderStatus,
  canShowBuyerOrderActions,
  sortListingsPromotedFirst,
  nairaToKobo,
  koboToNaira,
  buildSquadTransactionRef,
  isSquadPaymentSuccessful,
  mapSquadStatusToPaymentStatus,
  getUserOrderBuckets,
  ESCROW_AUTO_RELEASE_MS,
  computeAutoReleaseDeadlineIso,
  formatCountdownDuration,
  getOrderEscrowCountdown,
  shouldAutoReleaseOrder,
} from './marketplace';
import { validatePhoneImageFile } from './imageUpload';
import { Listing, StudentOrder } from '../types';

const mockListings: Listing[] = [
  {
    id: '1',
    title: 'Neat Knotless Braids & Wig Revamping',
    listingType: 'skill',
    category: 'Hair & Beauty',
    price: 7500,
    sellerName: 'Chidinma O.',
    department: 'Mass Comm',
    level: 'ND2',
    zone: 'Off-Campus Lodges',
    locationDetails: 'Peace Lodge, Perm Site',
    whatsappNumber: '08123456789',
    availability: 'Free Now',
    isTopHustler: true,
    rating: 4.9,
    reviewCount: 32,
    imageUrl: 'https://images.unsplash.com/photo-1589710751893-f9a6770ad71b?w=600&auto=format&fit=crop&q=80',
    description: 'Neat braids',
    tags: ['braids', 'hair', 'wigs'],
    deliveryAvailable: true,
    createdAt: new Date().toISOString(),
  },
  {
    id: '2',
    title: 'Meat Pie, Egg Roll & Chilled Tigernut Drink',
    listingType: 'product',
    category: 'Food & Snacks',
    price: 1200,
    sellerName: 'Amaka Eze',
    department: 'Food Tech',
    level: 'ND2',
    zone: 'School Hostel',
    locationDetails: 'Hostel Block C Room 12',
    whatsappNumber: '09087654321',
    availability: 'Free Now',
    isTopHustler: true,
    rating: 4.8,
    reviewCount: 45,
    imageUrl: 'https://images.unsplash.com/photo-1626082927389-6cd097cdc6ec?w=600&auto=format&fit=crop&q=80',
    description: 'Hot snacks',
    tags: ['meatpie', 'snacks', 'tigernut'],
    deliveryAvailable: true,
    createdAt: new Date().toISOString(),
  },
];

test('formatNaira formats numbers to Nigerian Naira representation', () => {
  assert.equal(formatNaira(1500), '₦1,500');
  assert.equal(formatNaira(7500), '₦7,500');
  assert.equal(formatNaira(0), '₦0');
});

test('cleanPhoneNumber formats Nigerian numbers into international format', () => {
  assert.equal(cleanPhoneNumber('08123456789'), '2348123456789');
  assert.equal(cleanPhoneNumber('+2347011223344'), '2347011223344');
});

test('calculateDiscountPercent computes slashed percentage discount accurately', () => {
  assert.equal(calculateDiscountPercent(1000, 600), 40);
  assert.equal(calculateDiscountPercent(4500, 3000), 33);
  assert.equal(calculateDiscountPercent(500, 600), 0);
});

test('validateFlashDropPrices ensures flash price is strictly lower than original price', () => {
  assert.equal(validateFlashDropPrices(1000, 600).valid, true);
  assert.equal(validateFlashDropPrices(1000, 1000).valid, false);
  assert.equal(validateFlashDropPrices(1000, 1200).valid, false);
  assert.equal(validateFlashDropPrices(0, 500).valid, false);
});

test('validateDetailedLocation requires well-explained delivery directions', () => {
  assert.equal(validateDetailedLocation('Block B').valid, false);
  assert.equal(validateDetailedLocation('Room 14').valid, false);
  assert.equal(
    validateDetailedLocation('Hostel Block B, Room 14 beside the water tank').valid,
    true
  );
});

test('formatStudentEmailName extracts readable student display name from Gmail', () => {
  assert.equal(formatStudentEmailName('chidi.okafor@gmail.com'), 'Chidi Okafor');
  assert.equal(formatStudentEmailName('boboike600@gmail.com'), 'Boboike600');
});

test('getOrderStatusStep and getNextOrderStatus map and advance order states', () => {
  assert.equal(getOrderStatusStep('Order Placed'), 1);
  assert.equal(getOrderStatusStep('Confirm and Preparing'), 2);
  assert.equal(getOrderStatusStep('Delivered'), 3);
  assert.equal(getOrderStatusStep('Disputed'), 3);
  assert.equal(getOrderStatusStep('Refunded'), 3);

  const step1 = getNextOrderStatus('Order Placed');
  assert.equal(step1.nextStatus, 'Confirm and Preparing');
  assert.equal(step1.actionLabel, 'Confirm');
  const step2 = getNextOrderStatus('Confirm and Preparing');
  assert.equal(step2.nextStatus, 'Delivered');
  assert.equal(step2.actionLabel, 'Delivered');
  const step3 = getNextOrderStatus('Delivered');
  assert.equal(step3.nextStatus, null);
  assert.equal(getNextOrderStatus('Disputed').nextStatus, null);
  assert.equal(getNextOrderStatus('Refunded').nextStatus, null);

  assert.equal(canShowBuyerOrderActions({ status: 'Order Placed' }, false), false);
  assert.equal(canShowBuyerOrderActions({ status: 'Confirm and Preparing' }, false), false);
  assert.equal(canShowBuyerOrderActions({ status: 'Delivered' }, false), true);
  assert.equal(canShowBuyerOrderActions({ status: 'Delivered', dbStatus: 'delivered_by_vendor' }, false), true);
  assert.equal(canShowBuyerOrderActions({ status: 'Delivered', dbStatus: 'completed' }, false), false);
  assert.equal(canShowBuyerOrderActions({ status: 'Delivered' }, true), false);
  assert.equal(canShowBuyerOrderActions({ status: 'Disputed' }, false), false);
  assert.equal(canShowBuyerOrderActions({ status: 'Refunded' }, false), false);
});

test('sortListingsPromotedFirst pins First-List boosted items ahead of standard listings', () => {
  const sorted = sortListingsPromotedFirst([
    { ...mockListings[0], id: 'std', isPromoted: false, priorityRank: 0 },
    { ...mockListings[1], id: 'boosted', isPromoted: true, priorityRank: 100 },
  ]);
  assert.equal(sorted[0].id, 'boosted');
  assert.equal(sorted[1].id, 'std');
});

test('filterListings filters by category and search query', () => {
  const skills = filterListings(mockListings, { category: 'Hair & Beauty' });
  assert.equal(skills.length, 1);
  assert.equal(skills[0].listingType, 'skill');

  const search = filterListings(mockListings, { searchQuery: 'tigernut' });
  assert.equal(search.length, 1);
  assert.equal(search[0].sellerName, 'Amaka Eze');
});

test('generateCampusBioFallback returns non-empty copy mentioning website ordering', () => {
  const bio = generateCampusBioFallback('Fresh puff-puff', 'Hot Puff-Puff', 'Food & Snacks');
  assert.ok(bio.includes('Hot Puff-Puff'));
  assert.ok(bio.includes('Spring Market'));
});

test('validatePhoneImageFile validates device image files properly', () => {
  assert.equal(validatePhoneImageFile(null).valid, false);
  assert.equal(
    validatePhoneImageFile({ type: 'application/pdf', size: 1024 } as File).valid,
    false
  );
  assert.equal(
    validatePhoneImageFile({ type: 'image/jpeg', size: 20 * 1024 * 1024 } as File).valid,
    false
  );
  assert.equal(
    validatePhoneImageFile({ type: 'image/jpeg', size: 1024 * 1024 } as File).valid,
    true
  );
});

test('nairaToKobo and koboToNaira convert NGN amounts accurately', () => {
  assert.equal(nairaToKobo(1200), 120000);
  assert.equal(nairaToKobo(600.5), 60050);
  assert.equal(nairaToKobo(0), 0);
  assert.equal(nairaToKobo(-50), 0);
  assert.equal(koboToNaira(150000), 1500);
  assert.equal(koboToNaira(0), 0);
});

test('buildSquadTransactionRef builds alphanumeric Squad references', () => {
  const ref = buildSquadTransactionRef('GPC-4821', 1731480000000);
  assert.match(ref, /^[A-Z0-9]+$/);
  assert.ok(ref.startsWith('GPC4821'));
});

test('isSquadPaymentSuccessful and mapSquadStatusToPaymentStatus interpret Squad statuses', () => {
  assert.equal(isSquadPaymentSuccessful('Success'), true);
  assert.equal(isSquadPaymentSuccessful('successful'), true);
  assert.equal(isSquadPaymentSuccessful('Pending'), false);
  assert.equal(isSquadPaymentSuccessful('Failed'), false);

  assert.equal(mapSquadStatusToPaymentStatus('Success'), 'Paid via Squad');
  assert.equal(mapSquadStatusToPaymentStatus('Pending'), 'Awaiting Squad Payment');
  assert.equal(mapSquadStatusToPaymentStatus('Abandoned'), 'Payment Failed');
  assert.equal(mapSquadStatusToPaymentStatus('Failed'), 'Payment Failed');
});

test('getUserOrderBuckets returns 0 active orders when guest or student has no orders', () => {
  const TEST_STUDENT_ORDERS: StudentOrder[] = [
    {
      id: 'ord-1',
      orderNumber: 'GPC-4182',
      listingId: 'listing-1',
      listingTitle: 'Meat Pie, Egg Roll & Chilled Tigernut Drink',
      listingType: 'product',
      category: 'Food & Snacks',
      price: 1200,
      quantity: 1,
      buyerName: 'Somtochukwu Obi',
      buyerDepartment: 'Business Admin ND2',
      buyerPhone: '08169900112',
      sellerName: 'Amaka Eze',
      sellerPhone: '08134455667',
      deliveryLocation: 'Hostel Block B, Room 14',
      status: 'Delivered',
      statusNote: 'Delivered.',
      createdAt: '2026-11-12T09:15:00Z',
      updatedAt: '2026-11-12T09:40:00Z',
      imageUrl: 'https://images.unsplash.com/photo-1626082927389-6cd097cdc6ec?w=600&auto=format&fit=crop&q=80',
    },
    {
      id: 'ord-in-1',
      orderNumber: 'GPC-5029',
      listingId: 'listing-6',
      listingTitle: 'First-Grade Okrika Thrift Shirts & Sneakers',
      listingType: 'product',
      category: 'Fashion & Thrift',
      price: 4000,
      quantity: 2,
      buyerName: 'Tunde Adeyemi',
      buyerDepartment: 'Accountancy ND1',
      buyerPhone: '08055443322',
      sellerName: 'Somtochukwu Obi',
      sellerPhone: '08169900112',
      deliveryLocation: 'Hostel Block A, Room 9',
      status: 'Order Placed',
      statusNote: 'New order.',
      createdAt: '2026-11-13T07:40:00Z',
      updatedAt: '2026-11-13T07:40:00Z',
      imageUrl: 'https://images.unsplash.com/photo-1523381210434-271e8be1f52b?w=600&auto=format&fit=crop&q=80',
    },
  ];

  const guestResult = getUserOrderBuckets(TEST_STUDENT_ORDERS, {
    name: 'Guest Student',
    email: '',
  });
  assert.equal(guestResult.myPurchases.length, 0);
  assert.equal(guestResult.incomingStoreOrders.length, 0);
  assert.equal(guestResult.activeOrdersCount, 0);

  const newStudentResult = getUserOrderBuckets(TEST_STUDENT_ORDERS, {
    name: 'Favour Ikeolisa',
    email: 'favourikeolisa856@gmail.com',
  });
  assert.equal(newStudentResult.activeOrdersCount, 0);

  const withOwnActiveOrder = getUserOrderBuckets(
    [
      ...TEST_STUDENT_ORDERS,
      {
        ...TEST_STUDENT_ORDERS[0],
        id: 'ord-user-1',
        buyerName: 'Favour Ikeolisa',
        buyerEmail: 'favourikeolisa856@gmail.com',
        status: 'Order Placed',
      },
    ],
    {
      name: 'Favour Ikeolisa',
      email: 'favourikeolisa856@gmail.com',
    }
  );
  assert.equal(withOwnActiveOrder.myPurchases.length, 1);
  assert.equal(withOwnActiveOrder.activeOrdersCount, 1);
});

test('24-hour escrow countdown activates on Delivered and triggers auto-release on expiry', () => {
  const deliveredAt = '2026-11-16T10:00:00.000Z';
  const deadline = computeAutoReleaseDeadlineIso(deliveredAt);
  assert.equal(deadline, '2026-11-17T10:00:00.000Z');
  assert.equal(formatCountdownDuration(ESCROW_AUTO_RELEASE_MS - 1000), '23h 59m 59s');
  assert.equal(formatCountdownDuration(-5000), '00h 00m 00s');

  const deliveredOrder = {
    status: 'Delivered' as const,
    dbStatus: 'delivered_by_vendor',
    dispute: null,
    deliveredAt,
    autoReleaseAt: deadline,
    updatedAt: deliveredAt,
  };

  // Before 24h deadline
  const midpointMs = Date.parse(deliveredAt) + 12 * 60 * 60 * 1000;
  const activeState = getOrderEscrowCountdown(deliveredOrder, midpointMs);
  assert.equal(activeState.isActive, true);
  assert.equal(activeState.isExpired, false);
  assert.equal(activeState.formattedRemaining, '12h 00m 00s');
  assert.equal(shouldAutoReleaseOrder(deliveredOrder, midpointMs), false);

  // At/after 24h deadline -> auto-release eligible
  const afterDeadlineMs = Date.parse(deadline) + 1000;
  const expiredState = getOrderEscrowCountdown(deliveredOrder, afterDeadlineMs);
  assert.equal(expiredState.isActive, true);
  assert.equal(expiredState.isExpired, true);
  assert.equal(expiredState.formattedRemaining, '00h 00m 00s');
  assert.equal(shouldAutoReleaseOrder(deliveredOrder, afterDeadlineMs), true);

  // If buyer clicked Confirm (completed) or Report Issue (disputed), timer stops & never auto-releases
  assert.equal(
    shouldAutoReleaseOrder({ ...deliveredOrder, dbStatus: 'completed' }, afterDeadlineMs),
    false
  );
  assert.equal(
    getOrderEscrowCountdown({ ...deliveredOrder, dbStatus: 'disputed' }, midpointMs).isActive,
    false
  );
  assert.equal(
    shouldAutoReleaseOrder(
      {
        ...deliveredOrder,
        dispute: {
          id: 'disp-1',
          reason: 'Not received',
          description: 'Issue reported before timer ended',
          evidenceUrls: [],
          status: 'open',
          createdAt: deliveredAt,
        },
      },
      afterDeadlineMs
    ),
    false
  );
});


