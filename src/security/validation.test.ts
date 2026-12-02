import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import {
  calculatePlatformFeeSplit,
  hasForbiddenRoleElevation,
  pickAllowedFields,
  sanitizePlainText,
  validateAdvertisementPayload,
  validateBookingWindow,
  validateDisputePayload,
  validateOrderStatusTransition,
  validateProductPayload,
  validateSkillPayload,
  validateWalletFundAmount,
} from './validation.ts';
import {
  getSchoolAdminEmail,
  isSchoolAdminRole,
  isSuperAdminRole,
  resolveRoleForVerifiedEmail,
  verifySchoolAdminCredentials,
  verifySuperAdminCredentials,
} from './adminPolicy.ts';
import {
  assignPreviewSchoolAdmin,
  getPreviewSuperAdminOverview,
  revokePreviewSchoolAdmin,
  verifyPreviewPasswordLogin,
} from './previewAdminStore.ts';
import {
  hashPassword,
  issueTokenPair,
  signCloudinaryParams,
  verifyAccessToken,
  verifyPassword,
  verifySquadWebhookSignature,
} from './crypto.ts';

test('Mass assignment allow-listing strips unapproved fields and detects admin elevation', () => {
  const untrustedBody = {
    email: 'student@poly.edu.ng',
    fullName: 'Adaeze',
    role: 'admin',
    walletBalance: 999999,
  };

  assert.equal(hasForbiddenRoleElevation(untrustedBody), true);
  const picked = pickAllowedFields(untrustedBody, ['email', 'fullName']);
  assert.deepEqual(picked, { email: 'student@poly.edu.ng', fullName: 'Adaeze' });
  assert.equal('role' in picked, false);
  assert.equal('walletBalance' in picked, false);
});

test('Comment XSS sanitizer strips scripts/HTML and enforces 500-char limit', () => {
  const dirty = '<script>alert("xss")</script><b>Nice</b> lecture! javascript:alert(1)';
  const cleaned = sanitizePlainText(dirty, 500);
  assert.equal(cleaned.includes('<script>'), false);
  assert.equal(cleaned.includes('<b>'), false);
  assert.equal(cleaned.includes('javascript:'), false);
  assert.equal(cleaned.includes('Nice lecture!'), true);

  const longText = 'a'.repeat(650);
  assert.equal(sanitizePlainText(longText, 500).length, 500);
});

test('Wallet funding enforces amount >= 100 Naira', () => {
  assert.equal(validateWalletFundAmount(99).valid, false);
  assert.equal(validateWalletFundAmount(-500).valid, false);
  const ok = validateWalletFundAmount(250);
  assert.equal(ok.valid, true);
  assert.equal(ok.amountKobo, 25000);
});

test('Product and Flash Drop validation enforces price > 0, stock >= 1, ends_at > starts_at', () => {
  assert.equal(
    validateProductPayload({
      title: 'Zobo Drink',
      description: 'Chilled zobo bottle',
      price: 0,
      stock_quantity: 5,
    }).valid,
    false
  );

  assert.equal(
    validateProductPayload({
      title: 'Zobo Drink',
      description: 'Chilled zobo bottle',
      price: 500,
      stock_quantity: 0,
    }).valid,
    false
  );

  assert.equal(
    validateProductPayload({
      title: 'Flash Thrift Tee',
      description: 'Vintage grade 1',
      price: 4000,
      stock_quantity: 5,
      is_flash_drop: true,
      flash_price: 2500,
      flash_stock: 2,
      starts_at: '2026-12-01T12:00:00Z',
      ends_at: '2026-12-01T11:00:00Z',
    }).valid,
    false
  );

  const validFlash = validateProductPayload({
    title: 'Flash Thrift Tee',
    description: 'Vintage grade 1',
    price: 4000,
    stock_quantity: 5,
    is_flash_drop: true,
    flash_price: 2500,
    flash_stock: 2,
    starts_at: '2026-12-01T10:00:00Z',
    ends_at: '2026-12-01T12:00:00Z',
  });
  assert.equal(validFlash.valid, true);
  assert.equal(validFlash.data?.flashPriceKobo, 250000);
});

test('Order lifecycle prevents premature completion by seller and blocks terminal edits', () => {
  assert.equal(
    validateOrderStatusTransition({
      currentStatus: 'paid',
      nextStatus: 'completed',
      isBuyer: false,
      isSeller: true,
      isAdmin: false,
    }).allowed,
    false
  );

  assert.equal(
    validateOrderStatusTransition({
      currentStatus: 'shipped',
      nextStatus: 'completed',
      isBuyer: true,
      isSeller: false,
      isAdmin: false,
    }).allowed,
    true
  );

  assert.equal(
    validateOrderStatusTransition({
      currentStatus: 'completed',
      nextStatus: 'refunded',
      isBuyer: false,
      isSeller: false,
      isAdmin: true,
    }).allowed,
    false
  );
});

test('Skill validation and booking window rules reject invalid rates and backward times', () => {
  assert.equal(
    validateSkillPayload({
      title: 'Knotless Braids',
      description: 'Neat hostel braiding',
      pricing_type: 'fixed',
      fixed_price: 0,
    }).valid,
    false
  );

  const base = Date.now();
  const futureStart = new Date(base + 3600_000).toISOString();
  const futureEnd = new Date(base + 7200_000).toISOString();
  assert.equal(validateBookingWindow(futureEnd, futureStart).valid, false);
  const validWin = validateBookingWindow(futureStart, futureEnd);
  assert.equal(validWin.valid, true);
  assert.equal(validWin.hours, 1);
});

test('Crypto: scrypt password hashing, JWT tokens, Squad HMAC-SHA512, and Cloudinary signature', async () => {
  const hash = await hashPassword('CampusSecure#2026');
  assert.equal(await verifyPassword('CampusSecure#2026', hash), true);
  assert.equal(await verifyPassword('wrong-password', hash), false);

  const pair = issueTokenPair({ id: 7, uid: 'u_7', email: 'a@b.com', role: 'student' });
  const decoded = verifyAccessToken(pair.accessToken);
  assert.equal(decoded.sub, 7);
  assert.equal(decoded.role, 'student');

  const secret = 'sq_test_secret_123456';
  const body = JSON.stringify({ Event: 'charge_successful', Body: { transaction_ref: 'REF-1' } });
  const sig = crypto.createHmac('sha512', secret).update(body).digest('hex').toUpperCase();
  assert.equal(verifySquadWebhookSignature(body, sig, secret), true);
  assert.equal(verifySquadWebhookSignature(body, 'deadbeef', secret), false);

  const cloudSig = signCloudinaryParams(
    { allowed_formats: 'mp4,mov', folder: 'gozie-poly/videos', timestamp: 1700000000 },
    'cloud_secret'
  );
  assert.equal(cloudSig.length, 40);
});

test('Admin policy grants super_admin strictly to boboike600@gmail.com and configures admin@gmail.com school_admin', () => {
  assert.equal(resolveRoleForVerifiedEmail('boboike600@gmail.com'), 'super_admin');
  assert.equal(resolveRoleForVerifiedEmail('BOBOIKE600@GMAIL.COM'), 'super_admin');
  assert.equal(resolveRoleForVerifiedEmail('admin@gmail.com'), 'school_admin');
  assert.equal(resolveRoleForVerifiedEmail('ADMIN@GMAIL.COM'), 'school_admin');
  assert.equal(resolveRoleForVerifiedEmail('registrar@poly.edu.ng', 'school_admin'), 'school_admin');
  assert.equal(resolveRoleForVerifiedEmail('student@poly.edu.ng'), 'student');

  const prevSchoolPw = process.env.SCHOOL_ADMIN_PASSWORD;
  delete process.env.SCHOOL_ADMIN_PASSWORD;
  assert.equal(getSchoolAdminEmail(), 'admin@gmail.com');
  assert.equal(verifySchoolAdminCredentials('admin@gmail.com', '1234'), false);

  process.env.SCHOOL_ADMIN_PASSWORD = 'StrongSchoolPassword#99';
  try {
    assert.equal(verifySchoolAdminCredentials('admin@gmail.com', 'StrongSchoolPassword#99'), true);
    assert.equal(verifySchoolAdminCredentials(' ADMIN@GMAIL.COM ', 'StrongSchoolPassword#99'), true);
    assert.equal(verifySchoolAdminCredentials('admin@gmail.com', 'wrong'), false);
    assert.equal(verifySchoolAdminCredentials('other@gmail.com', 'StrongSchoolPassword#99'), false);
  } finally {
    if (prevSchoolPw === undefined) {
      delete process.env.SCHOOL_ADMIN_PASSWORD;
    } else {
      process.env.SCHOOL_ADMIN_PASSWORD = prevSchoolPw;
    }
  }

  assert.equal(isSuperAdminRole('super_admin', 'boboike600@gmail.com'), true);
  assert.equal(isSuperAdminRole('school_admin', 'boboike600@gmail.com'), false);
  assert.equal(isSuperAdminRole('super_admin', 'other@gmail.com'), false);

  assert.equal(isSchoolAdminRole('school_admin'), true);
  assert.equal(isSchoolAdminRole('super_admin'), true);
  assert.equal(isSchoolAdminRole('student'), false);
});

test('Platform 5% commission split computes exact integer kobo fees', () => {
  const split = calculatePlatformFeeSplit(100_000); // ₦1,000
  assert.equal(split.platformFeeKobo, 5_000); // ₦50 (5%)
  assert.equal(split.sellerPayoutKobo, 95_000); // ₦950 (95%)
});

test('Student advertisement validation enforces minimums, backend pricing, and media rules', () => {
  assert.equal(
    validateAdvertisementPayload({
      adType: 'admin_payment',
      title: 'Direct Admin Payment',
      description: 'Custom campus spotlight payment',
      amountNaira: 50,
    }).valid,
    false
  );

  assert.equal(
    validateAdvertisementPayload({
      adType: 'first_list',
      title: 'Boost Puff-Puff',
      description: 'Pin my hostel snack listing first',
      durationDays: 0,
    }).valid,
    false
  );

  assert.equal(
    validateAdvertisementPayload({
      adType: 'media_ad',
      title: 'Braiding Promo Reel',
      description: 'Special matric discount for students',
      durationDays: 2,
    }).valid,
    false
  );

  const boostedFirst = validateAdvertisementPayload({
    adType: 'first_list',
    title: 'Boost Puff-Puff',
    description: 'Pin my hostel snack listing first',
    durationDays: 3,
    amountNaira: 1, // Must be ignored by backend rate calculation (500 * 3 = 1500)
  });
  assert.equal(boostedFirst.valid, true);
  assert.equal(boostedFirst.data?.amountNaira, 1500);
  assert.equal(boostedFirst.data?.amountKobo, 150_000);

  const okMediaAd = validateAdvertisementPayload({
    adType: 'media_ad',
    title: 'Braiding Promo Reel',
    description: 'Special matric discount for students',
    durationDays: 2,
    amountNaira: 500, // Must be ignored by backend rate calculation (1000 * 2 = 2000)
    mediaUrl: 'https://res.cloudinary.com/demo/video/upload/v1/promo.mp4',
    mediaType: 'video',
  });
  assert.equal(okMediaAd.valid, true);
  assert.equal(okMediaAd.data?.amountNaira, 2000);
  assert.equal(okMediaAd.data?.amountKobo, 200_000);
});

test('Order dispute validation sanitizes text and accepts valid evidence URLs', () => {
  assert.equal(
    validateDisputePayload({
      reason: 'Wrong item',
      description: 'Short',
    }).valid,
    false
  );

  const valid = validateDisputePayload({
    reason: 'Damaged food delivery',
    description: 'The meat pie container spilled inside the bag before delivery.',
    evidenceUrls: [
      { url: 'https://res.cloudinary.com/demo/image/upload/v1/proof.jpg', mediaType: 'image' },
      { url: 'javascript:alert(1)', mediaType: 'image' },
    ],
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.data?.evidenceUrls.length, 1);
});

test('Supa Admin credentials require configured env password and preview admin store works without PostgreSQL', () => {
  const prevSuperPw = process.env.SUPER_ADMIN_PASSWORD;
  delete process.env.SUPER_ADMIN_PASSWORD;
  assert.equal(verifySuperAdminCredentials('boboike600@gmail.com', 'ikebobo'), false);
  assert.equal(verifyPreviewPasswordLogin('boboike600@gmail.com', 'ikebobo'), null);

  process.env.SUPER_ADMIN_PASSWORD = 'StrongSupaPassword#2026';
  try {
    assert.equal(verifySuperAdminCredentials('boboike600@gmail.com', 'StrongSupaPassword#2026'), true);
    assert.equal(verifySuperAdminCredentials(' BOBOIKE600@GMAIL.COM ', 'StrongSupaPassword#2026'), true);
    assert.equal(verifySuperAdminCredentials('boboike600@gmail.com', 'wrongpass'), false);
    assert.equal(verifySuperAdminCredentials('admin@gmail.com', 'StrongSupaPassword#2026'), false);

    const supaUser = verifyPreviewPasswordLogin('boboike600@gmail.com', 'StrongSupaPassword#2026');
    assert.ok(supaUser);
    assert.equal(supaUser?.role, 'super_admin');
  } finally {
    if (prevSuperPw === undefined) {
      delete process.env.SUPER_ADMIN_PASSWORD;
    } else {
      process.env.SUPER_ADMIN_PASSWORD = prevSuperPw;
    }
  }

  const assigned = assignPreviewSchoolAdmin({
    email: 'dean.test@poly.edu.ng',
    fullName: 'Dean Test',
    password: 'SecretPass1',
  });
  assert.equal('error' in assigned, false);
  if (!('error' in assigned)) {
    const loggedIn = verifyPreviewPasswordLogin('dean.test@poly.edu.ng', 'SecretPass1');
    assert.ok(loggedIn);
    assert.equal(loggedIn?.role, 'school_admin');

    const overview = getPreviewSuperAdminOverview();
    assert.equal(overview.success, true);
    assert.equal(overview.users.some((u) => u.email === 'dean.test@poly.edu.ng'), true);

    const revoked = revokePreviewSchoolAdmin(assigned.user.id);
    assert.equal('error' in revoked, false);
    if (!('error' in revoked)) {
      assert.equal(revoked.user.role, 'student');
    }
  }
});

test('Sanitizes order delivery locations and blocks school_admin/super_admin role injection', () => {
  const dirtyLocation = '<img src=x onerror=alert(1)> Block B Room 12 javascript:void(0)';
  const cleanedLocation = sanitizePlainText(dirtyLocation, 300);
  assert.equal(cleanedLocation.includes('<img'), false);
  assert.equal(cleanedLocation.includes('javascript:'), false);
  assert.equal(cleanedLocation, 'Block B Room 12 void(0)');

  assert.equal(hasForbiddenRoleElevation({ role: 'school_admin' }), true);
  assert.equal(hasForbiddenRoleElevation({ role: 'super_admin' }), true);
  assert.equal(hasForbiddenRoleElevation({ is_super_admin: true }), true);
  assert.equal(hasForbiddenRoleElevation({ role: 'student' }), false);
});



