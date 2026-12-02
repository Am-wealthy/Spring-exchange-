import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendUniqueChatMessage,
  buildSkillChatRoomId,
  calculateSkillEscrowSplit,
  isSkillProviderForListing,
  resolveListingRecipientKey,
  sanitizeChatText,
  validateSkillOfferInput,
  type SkillChatMessage,
} from './skillChat';
import {
  canBuyerConfirmDelivery,
  mapSupabaseOrderToStudentOrder,
} from './supabaseMappers';

test('buildSkillChatRoomId is deterministic and symmetric between participants', () => {
  const roomBuyerFirst = buildSkillChatRoomId(
    'skill-123',
    'Ada.Okafor@gmail.com',
    'chidinma@gmail.com'
  );
  const roomSellerFirst = buildSkillChatRoomId(
    'skill-123',
    'chidinma@gmail.com',
    'ada.okafor@gmail.com'
  );
  assert.equal(roomBuyerFirst, roomSellerFirst);
  assert.equal(
    roomBuyerFirst,
    'skill:skill-123:ada.okafor@gmail.com::chidinma@gmail.com'
  );
});

test('appendUniqueChatMessage deduplicates by id and clientMessageId and sorts chronologically', () => {
  const msg1: SkillChatMessage = {
    id: 'm1',
    clientMessageId: 'c1',
    roomId: 'r1',
    listingId: 'skill-1',
    listingTitle: 'Knotless Braids',
    senderKey: 'buyer@gmail.com',
    senderName: 'Buyer',
    recipientKey: 'seller@gmail.com',
    recipientName: 'Seller',
    text: 'Are you free at 2pm?',
    createdAt: '2026-11-14T10:00:00.000Z',
  };
  const msg2: SkillChatMessage = {
    ...msg1,
    id: 'm2',
    clientMessageId: 'c2',
    senderKey: 'seller@gmail.com',
    senderName: 'Seller',
    text: 'Yes, I am at Peace Lodge.',
    createdAt: '2026-11-14T10:01:00.000Z',
  };

  let list = appendUniqueChatMessage([], msg2);
  list = appendUniqueChatMessage(list, msg1);
  assert.equal(list.length, 2);
  assert.equal(list[0].id, 'm1');
  assert.equal(list[1].id, 'm2');

  // Re-applying duplicate id or clientMessageId must be a no-op
  list = appendUniqueChatMessage(list, { ...msg1, id: 'm1-replayed' });
  assert.equal(list.length, 2);
});

test('sanitizeChatText trims whitespace, collapses blank lines, and caps length', () => {
  assert.equal(
    sanitizeChatText('   Hello!\n\n\n\nWhen are you free?  '),
    'Hello!\n\nWhen are you free?'
  );
  assert.equal(sanitizeChatText('a'.repeat(1200), 1000).length, 1000);
  assert.equal(
    resolveListingRecipientKey({ sellerName: 'Chidinma O.' }),
    'name:chidinma-o.'
  );
});

test('validateSkillOfferInput enforces positive agreedPrice, valid date, and description', () => {
  const bad = validateSkillOfferInput({
    agreedPrice: 0,
    scheduledDate: '',
    description: 'hi',
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.agreedPrice);
  assert.ok(bad.errors.scheduledDate);
  assert.ok(bad.errors.description);

  const ok = validateSkillOfferInput({
    agreedPrice: 8500,
    scheduledDate: '2026-11-20T14:30',
    description: 'Medium knotless braids at Hostel B Room 12',
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.agreedPriceNaira, 8500);
  assert.ok(ok.scheduledIso.startsWith('2026-11-20'));
  assert.equal(ok.cleanDescription, 'Medium knotless braids at Hostel B Room 12');
});

test('calculateSkillEscrowSplit computes exact 95% provider payout and 5% SupaAdmin fee', () => {
  const split1 = calculateSkillEscrowSplit(10000);
  assert.equal(split1.totalAmount, 10000);
  assert.equal(split1.sellerPayout95, 9500);
  assert.equal(split1.platformFee5, 500);

  const split2 = calculateSkillEscrowSplit(3550);
  assert.equal(split2.platformFee5, 177.5);
  assert.equal(split2.sellerPayout95, 3372.5);
  assert.equal(split2.sellerPayout95 + split2.platformFee5, split2.totalAmount);
});

test('isSkillProviderForListing verifies provider identity strictly for signed-in owners', () => {
  const listing = {
    sellerId: '11111111-1111-4111-8111-111111111111',
    sellerEmail: 'provider@gozie.edu.ng',
  };
  assert.equal(
    isSkillProviderForListing(listing, {
      id: '11111111-1111-4111-8111-111111111111',
      isGoogleSignedIn: true,
    }),
    true
  );
  assert.equal(
    isSkillProviderForListing(listing, {
      id: '22222222-2222-4222-8222-222222222222',
      email: 'buyer@gozie.edu.ng',
      isGoogleSignedIn: true,
    }),
    false
  );
  assert.equal(
    isSkillProviderForListing(listing, {
      id: '11111111-1111-4111-8111-111111111111',
      isGoogleSignedIn: false,
    }),
    false
  );
});

test('skill orders support buyer_confirm_delivery only on delivered status and map skill metadata', () => {
  assert.equal(canBuyerConfirmDelivery('paid', 'skill'), false);
  assert.equal(canBuyerConfirmDelivery('preparing', 'skill'), false);
  assert.equal(canBuyerConfirmDelivery('paid', 'product'), false);
  assert.equal(canBuyerConfirmDelivery('delivered_by_vendor', 'skill'), true);
  assert.equal(canBuyerConfirmDelivery('delivered_by_vendor', 'product'), true);

  const mapped = mapSupabaseOrderToStudentOrder(
    {
      id: 'ord-1',
      order_number: 'SKO-1234ABCD',
      buyer_id: 'buyer-1',
      seller_id: 'seller-1',
      product_id: null,
      skill_id: 'skill-1',
      offer_id: 'offer-1',
      listing_type: 'skill',
      quantity: 1,
      unit_price: 7500,
      total_amount: 7500,
      platform_fee: 0,
      seller_payout: 0,
      delivery_location: 'Skill Offer: Hostel C',
      status: 'paid',
      dispute_reason: null,
      dispute_evidence_urls: null,
      resolved_by: null,
      resolution_note: null,
      created_at: '2026-11-15T10:00:00.000Z',
      updated_at: '2026-11-15T10:00:00.000Z',
    },
    new Map(),
    new Map([
      ['buyer-1', { id: 'buyer-1', full_name: 'Adaeze N.', avatar_url: null }],
      ['seller-1', { id: 'seller-1', full_name: 'Chidi Tech', avatar_url: null }],
    ]),
    new Map([
      [
        'skill-1',
        {
          id: 'skill-1',
          provider_id: 'seller-1',
          title: 'Laptop Windows & Office Setup',
          description: 'Clean install',
          category: 'Academic & Tech',
          rate: 7500,
          zone: 'School Hostel',
          is_active: true,
          created_at: '2026-11-14T10:00:00.000Z',
        },
      ],
    ])
  );

  assert.equal(mapped.listingType, 'skill');
  assert.equal(mapped.listingTitle, 'Laptop Windows & Office Setup');
  assert.equal(mapped.sellerName, 'Chidi Tech');
});
