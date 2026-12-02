import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPromotedTargetsToListings,
  buildMarketListingsFromRows,
  filterValidCachedListings,
} from './marketFeedCache';
import { Listing } from '../types';
import {
  PublicProfileRow,
  SupabaseProductRow,
  SupabaseSkillRow,
} from './supabaseMappers';

const VALID_SELLER_ID = '22ba9b88-70da-4e23-b068-9f2f874c44b6';
const VALID_PRODUCT_ID = '03bf97cd-510b-4c6a-ab5b-39ba9d7fcd49';
const VALID_SKILL_ID = '8a4e32f0-31c5-42d1-90a2-58b7e8fa1234';

test('filterValidCachedListings keeps only real UUID-backed registered listings and deduplicates', () => {
  const sampleValid: Listing = {
    id: VALID_PRODUCT_ID,
    dbUuid: VALID_PRODUCT_ID,
    sellerId: VALID_SELLER_ID,
    title: 'Piano',
    listingType: 'product',
    category: 'Academic & Tech',
    price: 45000,
    sellerName: 'Chinedu',
    department: 'Campus Store',
    level: 'ND2',
    zone: 'School Hostel',
    locationDetails: 'Block B Room 14',
    whatsappNumber: '08123456789',
    availability: 'Free Now',
    isTopHustler: false,
    deliveryAvailable: true,
    rating: 4.9,
    reviewCount: 1,
    imageUrl: 'https://res.cloudinary.com/demo/image/upload/piano.jpg',
    description: 'Clean keyboard',
    tags: ['piano'],
    createdAt: '2026-01-01T00:00:00Z',
  };

  const invalidDemo = {
    ...sampleValid,
    id: 'demo-item-1',
    dbUuid: undefined,
    sellerId: 'sample-seller',
    title: 'Fake Demo Item',
  };

  const result = filterValidCachedListings([invalidDemo, sampleValid, sampleValid, null, { id: 'x' }]);
  assert.equal(result.length, 1);
  assert.equal(result[0].title, 'Piano');
});

test('buildMarketListingsFromRows maps registered products and skills and filters unregistered rows', () => {
  const profileById = new Map<string, PublicProfileRow>([
    [
      VALID_SELLER_ID,
      { id: VALID_SELLER_ID, full_name: 'Ada Obi', avatar_url: null },
    ],
  ]);

  const prodRows: SupabaseProductRow[] = [
    {
      id: VALID_PRODUCT_ID,
      seller_id: VALID_SELLER_ID,
      title: 'Piano',
      description: 'Portable keyboard',
      category: 'Academic & Tech',
      price: 45000,
      is_flash_drop: false,
      original_price: null,
      flash_price: null,
      stock_quantity: 1,
      duration_minutes: null,
      expires_at: null,
      image_url: null,
      zone: 'School Hostel',
      is_active: true,
      created_at: '2026-05-01T10:00:00Z',
    },
    {
      id: '11111111-1111-4111-8111-111111111111',
      seller_id: '99999999-9999-4999-8999-999999999999', // unregistered seller
      title: 'Ghost Item',
      description: 'Should be filtered out',
      category: 'Food & Snacks',
      price: 500,
      is_flash_drop: false,
      original_price: null,
      flash_price: null,
      stock_quantity: 1,
      duration_minutes: null,
      expires_at: null,
      image_url: null,
      zone: 'School Hostel',
      is_active: true,
      created_at: '2026-05-01T10:00:00Z',
    },
  ];

  const skillRows: SupabaseSkillRow[] = [
    {
      id: VALID_SKILL_ID,
      provider_id: VALID_SELLER_ID,
      title: 'Laptop Repair',
      description: 'Fast BIOS and SSD upgrade',
      category: 'Academic & Tech',
      rate: 5000,
      zone: 'Main Gate',
      is_active: true,
      created_at: '2026-05-02T10:00:00Z',
    },
  ];

  const built = buildMarketListingsFromRows({
    prodRows,
    skillRows,
    profileById,
    promotedTargets: new Set([VALID_PRODUCT_ID]),
  });

  assert.equal(built.length, 2);
  assert.equal(built[0].id, VALID_PRODUCT_ID);
  assert.equal(built[0].isPromoted, true);
  assert.equal(built[1].id, VALID_SKILL_ID);
});

test('applyPromotedTargetsToListings promotes matching items to top', () => {
  const base: Listing[] = [
    {
      id: VALID_SKILL_ID,
      dbUuid: VALID_SKILL_ID,
      sellerId: VALID_SELLER_ID,
      title: 'Skill First',
      listingType: 'skill',
      category: 'Academic & Tech',
      price: 5000,
      sellerName: 'Ada Obi',
      department: 'Campus Store',
      level: 'ND2',
      zone: 'Main Gate',
      locationDetails: 'Main Gate Tech Hub',
      whatsappNumber: '08123456789',
      availability: 'Free Now',
      isTopHustler: false,
      deliveryAvailable: false,
      rating: 4.8,
      reviewCount: 2,
      imageUrl: 'https://res.cloudinary.com/demo/image/upload/skill.jpg',
      description: 'Repair',
      tags: ['repair'],
      createdAt: '2026-05-02T10:00:00Z',
    },
    {
      id: VALID_PRODUCT_ID,
      dbUuid: VALID_PRODUCT_ID,
      sellerId: VALID_SELLER_ID,
      title: 'Piano',
      listingType: 'product',
      category: 'Academic & Tech',
      price: 45000,
      sellerName: 'Ada Obi',
      department: 'Campus Store',
      level: 'ND2',
      zone: 'School Hostel',
      locationDetails: 'Hostel B',
      whatsappNumber: '08123456789',
      availability: 'Free Now',
      isTopHustler: false,
      deliveryAvailable: true,
      rating: 4.9,
      reviewCount: 1,
      imageUrl: 'https://res.cloudinary.com/demo/image/upload/piano.jpg',
      description: 'Keyboard',
      tags: ['piano'],
      createdAt: '2026-05-01T10:00:00Z',
    },
  ];

  const promoted = applyPromotedTargetsToListings(base, new Set([VALID_PRODUCT_ID]));
  assert.equal(promoted[0].id, VALID_PRODUCT_ID);
  assert.equal(promoted[0].isPromoted, true);
});
