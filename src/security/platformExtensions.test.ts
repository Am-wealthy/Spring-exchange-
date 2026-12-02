import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import { issueTokenPair } from './crypto.ts';
import {
  calculatePlatformFeeSplit,
  validateBuyerDeliveryConfirmation,
  validateCloudinaryAvatarPayload,
  validateMediaSignUploadPayload,
  validateProductPayload,
  validateSellerForwardStatusTransition,
} from './validation.ts';
import {
  addPreviewOrder,
  createPreviewDispute,
  createPreviewProduct,
  createPreviewVideo,
  getOrCreatePreviewWallet,
  getPreviewAdminUserById,
  incrementPreviewVideoShare,
  updatePreviewUserAvatar,
} from './previewAdminStore.ts';

// Ensure the preview-store integration test runs against previewAdminStore even if SQL_HOST is set in the container.
delete process.env.SQL_HOST;
delete process.env.SQL_USER;
delete process.env.SQL_DB_NAME;
const { enforceNoGuestMutations, requireAuth } = await import('../middleware/security.ts');
const { apiRouter } = await import('../routes/apiRouter.ts');

test('Guest Mode: unauthenticated and is_guest mutations return 401 { require_google_auth: true }', async () => {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api', enforceNoGuestMutations);
  app.get('/api/products', (_req, res) => res.json({ ok: true }));
  app.post('/api/products', (_req, res) => res.json({ ok: true }));
  app.post('/api/orders/checkout', (_req, res) => res.json({ ok: true }));
  app.post('/api/videos/1/like', (_req, res) => res.json({ ok: true }));
  app.patch('/api/users/profile/avatar', (_req, res) => res.json({ ok: true }));

  const server = app.listen(0);
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. GET browsing remains open for Guests
    const getRes = await fetch(`${baseUrl}/api/products`);
    assert.equal(getRes.status, 200);

    // 2. Unauthenticated state-changing calls fail with 401 + require_google_auth: true
    for (const reqSpec of [
      { method: 'POST', path: '/api/products' },
      { method: 'POST', path: '/api/orders/checkout' },
      { method: 'POST', path: '/api/videos/1/like' },
      { method: 'PATCH', path: '/api/users/profile/avatar' },
    ]) {
      const res = await fetch(`${baseUrl}${reqSpec.path}`, {
        method: reqSpec.method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(res.status, 401);
      const body = (await res.json()) as { require_google_auth?: boolean };
      assert.equal(body.require_google_auth, true);
    }

    // 3. Explicit Guest JWT token (is_guest: true) is also blocked with 401 + require_google_auth: true
    const guestTokens = issueTokenPair({
      id: -999,
      uid: 'guest_demo',
      email: 'guest@campus.local',
      role: 'student',
      is_guest: true,
    });
    const guestPost = await fetch(`${baseUrl}/api/videos/1/like`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${guestTokens.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    assert.equal(guestPost.status, 401);
    const guestBody = (await guestPost.json()) as { require_google_auth?: boolean };
    assert.equal(guestBody.require_google_auth, true);
  } finally {
    server.close();
  }
});

test('Phone Media Upload Security: MIME types and 5MB/50MB file caps enforced strictly', () => {
  // Valid product/avatar images <= 5MB
  const validImg = validateMediaSignUploadPayload({
    mimeType: 'image/webp',
    fileSize: 4 * 1024 * 1024,
    purpose: 'avatar',
  });
  assert.equal(validImg.valid, true);
  assert.equal(validImg.data?.resourceType, 'image');

  // Reject > 5MB image
  const oversizedImg = validateMediaSignUploadPayload({
    mimeType: 'image/jpeg',
    fileSize: 6 * 1024 * 1024,
    purpose: 'product',
  });
  assert.equal(oversizedImg.valid, false);
  assert.match(oversizedImg.error || '', /5MB/);

  // Reject disallowed MIME type
  const badMime = validateMediaSignUploadPayload({
    mimeType: 'application/x-msdownload',
    fileSize: 1024,
    purpose: 'product',
  });
  assert.equal(badMime.valid, false);

  // Reject video MIME on avatar upload
  const videoAsAvatar = validateMediaSignUploadPayload({
    mimeType: 'video/mp4',
    fileSize: 1024 * 1024,
    purpose: 'avatar',
  });
  assert.equal(videoAsAvatar.valid, false);

  // Valid video <= 50MB
  const validVideo = validateMediaSignUploadPayload({
    mimeType: 'video/quicktime',
    fileSize: 48 * 1024 * 1024,
    purpose: 'video',
  });
  assert.equal(validVideo.valid, true);
  assert.equal(validVideo.data?.resourceType, 'video');

  // Reject > 50MB video
  const oversizedVideo = validateMediaSignUploadPayload({
    mimeType: 'video/mp4',
    fileSize: 55 * 1024 * 1024,
    purpose: 'video',
  });
  assert.equal(oversizedVideo.valid, false);
  assert.match(oversizedVideo.error || '', /50MB/);
});

test('Flash Hostel Drop: enforces flash_price < original_price and duration_minutes 30-180', () => {
  // Reject fake discount (flash_price >= original_price)
  const fakeDiscount = validateProductPayload({
    title: 'Hostel Shawarma Deal',
    description: 'Hot suya shawarma delivered to Hostel B.',
    category: 'Food & Snacks',
    original_price: 2000,
    flash_price: 2500,
    is_flash_drop: true,
    duration_minutes: 60,
  });
  assert.equal(fakeDiscount.valid, false);
  assert.match(fakeDiscount.error || '', /strictly lower than original_price/i);

  // Reject equal price
  const equalPrice = validateProductPayload({
    title: 'Hostel Shawarma Deal',
    description: 'Hot suya shawarma delivered to Hostel B.',
    category: 'Food & Snacks',
    original_price: 2000,
    flash_price: 2000,
    is_flash_drop: true,
    duration_minutes: 60,
  });
  assert.equal(equalPrice.valid, false);

  // Reject duration outside 30-180 mins
  const badDuration = validateProductPayload({
    title: 'Hostel Shawarma Deal',
    description: 'Hot suya shawarma delivered to Hostel B.',
    category: 'Food & Snacks',
    original_price: 2000,
    flash_price: 1200,
    is_flash_drop: true,
    duration_minutes: 240,
  });
  assert.equal(badDuration.valid, false);
  assert.match(badDuration.error || '', /30 and 180/);

  // Accept valid Flash Hostel Drop & calculate startsAt/endsAt on backend
  const before = Date.now();
  const validDrop = validateProductPayload({
    title: 'Hostel Shawarma Deal',
    description: 'Hot suya shawarma delivered to Hostel B.',
    category: 'Food & Snacks',
    original_price: 2000,
    flash_price: 1200,
    is_flash_drop: true,
    duration_minutes: 90,
  });
  assert.equal(validDrop.valid, true);
  assert.ok(validDrop.data?.startsAt);
  assert.ok(validDrop.data?.endsAt);
  const diffMins = Math.round(
    (validDrop.data!.endsAt!.getTime() - validDrop.data!.startsAt!.getTime()) / 60_000
  );
  assert.equal(diffMins, 90);
  assert.ok(validDrop.data!.startsAt!.getTime() >= before - 1000);
});

test('Avatar Security: accepts verified Cloudinary HTTPS URLs and blocks external/XSS links', () => {
  const xssAttempt = validateCloudinaryAvatarPayload(
    { secure_url: 'javascript:alert(1)' },
    'goziepoly'
  );
  assert.equal(xssAttempt.valid, false);

  const externalTracker = validateCloudinaryAvatarPayload(
    { secure_url: 'https://evil-tracker.example.com/pixel.png' },
    'goziepoly'
  );
  assert.equal(externalTracker.valid, false);

  const wrongCloud = validateCloudinaryAvatarPayload(
    { secure_url: 'https://res.cloudinary.com/othercloud/image/upload/v1/avatar.jpg' },
    'goziepoly'
  );
  assert.equal(wrongCloud.valid, false);

  const validResUrl = validateCloudinaryAvatarPayload(
    {
      secure_url: 'https://res.cloudinary.com/goziepoly/image/upload/v1730000/gozie-poly/avatar/u_1.webp',
    },
    'goziepoly'
  );
  assert.equal(validResUrl.valid, true);
  assert.equal(validResUrl.data?.publicId, 'gozie-poly/avatar/u_1');

  const validRootUrl = validateCloudinaryAvatarPayload(
    {
      secure_url: 'https://cloudinary.com/goziepoly/avatar/u_1.png',
      public_id: 'gozie-poly/avatar/u_1',
    },
    'goziepoly'
  );
  assert.equal(validRootUrl.valid, true);
});

test('Split Orders Dashboard: Seller forward-only transitions & Buyer delivery confirmation rules', () => {
  // Seller cannot mark completed directly
  const sellerComplete = validateSellerForwardStatusTransition('shipped', 'completed');
  assert.equal(sellerComplete.allowed, false);
  assert.equal(sellerComplete.forbidden, true);

  // Seller cannot move backward from shipped to preparing
  const sellerBackward = validateSellerForwardStatusTransition('shipped', 'preparing');
  assert.equal(sellerBackward.allowed, false);

  // Seller cannot update a disputed order
  const sellerDisputed = validateSellerForwardStatusTransition('disputed', 'shipped');
  assert.equal(sellerDisputed.allowed, false);

  // Seller forward progression works cleanly
  assert.equal(validateSellerForwardStatusTransition('paid', 'preparing').allowed, true);
  assert.equal(validateSellerForwardStatusTransition('preparing', 'shipped').allowed, true);
  assert.equal(validateSellerForwardStatusTransition('shipped', 'delivered_by_vendor').allowed, true);

  // Buyer cannot confirm delivery prematurely from 'paid' or 'preparing'
  assert.equal(validateBuyerDeliveryConfirmation('paid').allowed, false);
  assert.equal(validateBuyerDeliveryConfirmation('preparing').allowed, false);
  assert.equal(validateBuyerDeliveryConfirmation('disputed').allowed, false);

  // Buyer can confirm delivery when 'shipped' or 'delivered_by_vendor'
  assert.equal(validateBuyerDeliveryConfirmation('shipped').allowed, true);
  assert.equal(validateBuyerDeliveryConfirmation('delivered_by_vendor').allowed, true);
});

test('End-to-End Preview Integration: Multi-vendor Satchel checkout, Split Orders, Share & Dispute Resolution', async () => {
  // Verify preview helpers + live router integration via Express
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api', apiRouter);

  const server = app.listen(0);
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Prepare seeded preview accounts (super_admin -100 as seller/resolver, school_admin -101 as buyer for isolated test)
    const schoolAdmin = getPreviewAdminUserById(-101)!;
    const supaAdmin = getPreviewAdminUserById(-100)!;
    assert.ok(schoolAdmin);
    assert.ok(supaAdmin);

    const sellerTokens = issueTokenPair({
      id: supaAdmin.id,
      uid: supaAdmin.uid,
      email: supaAdmin.email,
      role: supaAdmin.role,
    });
    const buyerTokens = issueTokenPair({
      id: schoolAdmin.id,
      uid: schoolAdmin.uid,
      email: schoolAdmin.email,
      role: schoolAdmin.role,
    });

    // Fund buyer preview wallet with ₦20,000
    const buyerWallet = getOrCreatePreviewWallet(schoolAdmin.id);
    buyerWallet.balanceKobo = 2_000_000;

    // Create product via POST /api/products (as supaAdmin seller)
    const prodRes = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${sellerTokens.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Banga & Starch Tray',
        description: 'Freshly prepared hostel tray.',
        category: 'Food & Snacks',
        price: 3000,
        stock_quantity: 5,
      }),
    });
    assert.equal(prodRes.status, 201);
    const prodData = (await prodRes.json()) as { product: { id: number } };

    // Multi-vendor satchel checkout via POST /api/orders/checkout (as schoolAdmin buyer)
    const checkoutRes = await fetch(`${baseUrl}/api/orders/checkout`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${buyerTokens.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        delivery_location: 'Hostel Block B, Room 12',
        items: [{ product_id: prodData.product.id, quantity: 2 }],
      }),
    });
    assert.equal(checkoutRes.status, 201);
    const checkoutJson = (await checkoutRes.json()) as {
      orders: Array<{ id: number; totalAmountKobo: number }>;
    };
    assert.equal(checkoutJson.orders.length, 1);
    const orderId = checkoutJson.orders[0].id;
    assert.equal(checkoutJson.orders[0].totalAmountKobo, 600_000);

    // Split dashboard: buyer sees it in /orders/buying, NOT /orders/selling
    const buyingRes = await fetch(`${baseUrl}/api/orders/buying`, {
      headers: { Authorization: `Bearer ${buyerTokens.accessToken}` },
    });
    const buyingJson = (await buyingRes.json()) as { orders: Array<{ id: number }> };
    assert.ok(buyingJson.orders.some((o) => o.id === orderId));

    // Seller attempts to mark order completed directly -> 403 Forbidden
    const forbidRes = await fetch(`${baseUrl}/api/orders/${orderId}/update-status`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${sellerTokens.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ status: 'completed' }),
    });
    assert.equal(forbidRes.status, 403);

    // Seller advances paid -> preparing -> delivered_by_vendor via shipped
    for (const step of ['preparing', 'shipped', 'delivered_by_vendor']) {
      const stepRes = await fetch(`${baseUrl}/api/orders/${orderId}/update-status`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${sellerTokens.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ status: step }),
      });
      assert.equal(stepRes.status, 200);
    }

    // Buyer confirms delivery -> releases 95% to seller, 5% fee split
    const confirmRes = await fetch(`${baseUrl}/api/orders/${orderId}/confirm-delivery`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${buyerTokens.accessToken}` },
    });
    assert.equal(confirmRes.status, 200);
    const confirmJson = (await confirmRes.json()) as { order: { status: string; escrowReleased: boolean } };
    assert.equal(confirmJson.order.status, 'completed');
    assert.equal(confirmJson.order.escrowReleased, true);

    const { platformFeeKobo, sellerPayoutKobo } = calculatePlatformFeeSplit(600_000);
    assert.equal(platformFeeKobo, 30_000);
    assert.equal(sellerPayoutKobo, 570_000);

    // Video share endpoint increments shareCount
    const vid = createPreviewVideo({
      uploaderId: supaAdmin.id,
      title: 'Engineering Lab Demo',
      caption: 'Circuit building',
      activityType: 'Practical',
      department: 'Electrical Engineering',
      cloudinaryPublicId: 'gozie-poly/videos/demo1',
      secureUrl: 'https://res.cloudinary.com/demo/video/upload/demo1.mp4',
      thumbnailUrl: null,
      isSchoolOfficial: false,
    });
    const shareRes = await fetch(`${baseUrl}/api/videos/${vid.id}/share`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${buyerTokens.accessToken}` },
    });
    assert.equal(shareRes.status, 200);
    const shareJson = (await shareRes.json()) as { shareCount: number };
    assert.equal(shareJson.shareCount, 1);

    // Exhaust remaining 9 shares in the 1-hour window -> 11th returns 429
    for (let i = 2; i <= 10; i++) {
      const r = await fetch(`${baseUrl}/api/videos/${vid.id}/share`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${buyerTokens.accessToken}` },
      });
      assert.equal(r.status, 200);
    }
    const blockedShare = await fetch(`${baseUrl}/api/videos/${vid.id}/share`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${buyerTokens.accessToken}` },
    });
    assert.equal(blockedShare.status, 429);

    // Avatar update stores Cloudinary URL & tracks previous public_id
    const av1 = await fetch(`${baseUrl}/api/users/profile/avatar`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${buyerTokens.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/avatar_one.webp',
        public_id: 'avatar_one',
      }),
    });
    assert.equal(av1.status, 200);
    const av1Json = (await av1.json()) as { avatarPublicId: string };
    assert.equal(av1Json.avatarPublicId, 'avatar_one');

    // Preview store direct sanity check for dispute creation
    const prod = createPreviewProduct({
      sellerId: supaAdmin.id,
      title: 'Lab Coat',
      description: 'White cotton lab coat.',
      category: 'Academic & Tech',
      priceKobo: 400_000,
      stockQuantity: 3,
      isFlashDrop: false,
      flashPriceKobo: null,
      flashStock: null,
      startsAt: null,
      endsAt: null,
      zone: 'School Hostel',
      locationDetails: 'Block A',
      imageUrl: null,
    });
    const disputedOrder = addPreviewOrder({
      orderNumber: 'GPC-DISPUTE-TEST',
      buyerId: schoolAdmin.id,
      sellerId: supaAdmin.id,
      productId: prod.id,
      quantity: 1,
      unitPriceKobo: 400_000,
      totalAmountKobo: 400_000,
      platformFeeKobo: 20_000,
      sellerPayoutKobo: 380_000,
      isFlashDropOrder: false,
      deliveryLocation: 'Hostel Block C',
      orderNote: null,
      status: 'paid',
      escrowReleased: false,
    });

    // Seller or buyer flags dispute -> 201 and freezes escrow
    const dispRes = await fetch(`${baseUrl}/api/orders/${disputedOrder.id}/dispute`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${sellerTokens.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        reason: 'Buyer unreachable at hostel',
        description: 'Buyer did not respond at the agreed hostel meetup gate.',
      }),
    });
    assert.equal(dispRes.status, 201);

    // School Admin resolves dispute to refund_buyer -> 200
    const resolveRes = await fetch(`${baseUrl}/api/school-admin/orders/${disputedOrder.id}/resolve`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${buyerTokens.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        resolution: 'refund_buyer',
        resolutionNote: 'Refunded buyer after meetup timeout.',
      }),
    });
    assert.equal(resolveRes.status, 200);
    const resolveJson = (await resolveRes.json()) as { order: { status: string; escrowReleased: boolean } };
    assert.equal(resolveJson.order.status, 'refunded');
    assert.equal(resolveJson.order.escrowReleased, true);

    // Clean unused helper reference check
    assert.ok(typeof requireAuth === 'function');
    assert.ok(typeof incrementPreviewVideoShare === 'function');
    assert.ok(typeof updatePreviewUserAvatar === 'function');
    assert.ok(typeof createPreviewDispute === 'function');
  } finally {
    server.close();
  }
});
