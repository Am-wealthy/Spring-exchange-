import test from 'node:test';
import assert from 'node:assert/strict';
import {
  registerAvatarOverride,
  resolveAvatarForEntity,
  matchesSellerIdentity,
  applyAvatarOverridesToListings,
  applyAvatarOverridesToFlashDrops,
  applyAvatarOverridesToVideos,
} from './avatarSync';
import { CampusVideo, FlashDrop, Listing, StudentProfile } from '../types';

const baseProfile: StudentProfile = {
  id: 'firebase-uid-123',
  name: 'Chinedu Okafor',
  email: 'chinedu@gmail.com',
  gender: 'Male',
  department: 'Computer Science',
  level: 'ND2',
  matricNumber: 'FPO/CS/23/001',
  hostelZone: 'School Hostel',
  roomNumber: 'Block A 12',
  phone: '08012345678',
  availability: 'Free Now',
  avatarUrl: 'https://cdn.example.com/chinedu-new.jpg',
  hasCustomAvatar: true,
  isGoogleSignedIn: true,
  registrationCompleted: true,
};

test('registerAvatarOverride indexes userId, lowercased email, and lowercased name', () => {
  const map = registerAvatarOverride(
    {},
    { userId: 'u1', email: 'User@Gmail.com', name: 'Amaka Eze' },
    'https://cdn.example.com/amaka.png'
  );
  assert.equal(map['id:u1'], 'https://cdn.example.com/amaka.png');
  assert.equal(map['email:user@gmail.com'], 'https://cdn.example.com/amaka.png');
  assert.equal(map['name:amaka eze'], 'https://cdn.example.com/amaka.png');
});

test('resolveAvatarForEntity prioritizes active signed-in user avatar, then overrides, then fallback', () => {
  const overrides = registerAvatarOverride(
    {},
    { email: 'ada@gmail.com', name: 'Ada Nwosu' },
    'https://cdn.example.com/ada-override.jpg'
  );

  // Matches active signed-in profile by email
  assert.equal(
    resolveAvatarForEntity(
      { email: 'CHINEDU@GMAIL.COM', name: 'Chinedu Okafor' },
      'https://cdn.example.com/old.jpg',
      overrides,
      baseProfile
    ),
    'https://cdn.example.com/chinedu-new.jpg'
  );

  // Matches another seller via overrides
  assert.equal(
    resolveAvatarForEntity(
      { email: 'ada@gmail.com' },
      'https://cdn.example.com/default.jpg',
      overrides,
      baseProfile
    ),
    'https://cdn.example.com/ada-override.jpg'
  );

  // Unmatched seller keeps fallback
  assert.equal(
    resolveAvatarForEntity(
      { name: 'Someone Else' },
      'https://cdn.example.com/fallback.jpg',
      overrides,
      baseProfile
    ),
    'https://cdn.example.com/fallback.jpg'
  );
});

test('matchesSellerIdentity matches on userId, case-insensitive email, or case-insensitive name', () => {
  assert.equal(matchesSellerIdentity({ userId: 'u-1' }, { userId: 'u-1' }), true);
  assert.equal(matchesSellerIdentity({ email: 'A@GMAIL.COM' }, { email: 'a@gmail.com' }), true);
  assert.equal(matchesSellerIdentity({ name: 'Boboike' }, { name: ' boboike ' }), true);
  assert.equal(matchesSellerIdentity({ name: 'Alice' }, { name: 'Bob' }), false);
});

test('applyAvatarOverridesToListings and applyAvatarOverridesToFlashDrops sync seller avatars', () => {
  const listings: Listing[] = [
    {
      id: 'l-1',
      sellerId: 'firebase-uid-123',
      title: 'Scientific Calculator',
      listingType: 'product',
      category: 'Academic & Tech',
      price: 5500,
      sellerName: 'Chinedu Okafor',
      sellerEmail: 'chinedu@gmail.com',
      sellerAvatarUrl: 'https://cdn.example.com/old-default.jpg',
      department: 'CS',
      level: 'ND2',
      zone: 'School Hostel',
      locationDetails: 'Block A',
      whatsappNumber: '08012345678',
      availability: 'Free Now',
      isTopHustler: false,
      rating: 5,
      reviewCount: 1,
      imageUrl: 'https://cdn.example.com/calc.jpg',
      description: 'Clean',
      tags: [],
      deliveryAvailable: true,
      createdAt: '2025-01-01T00:00:00Z',
    },
  ];

  const drops: FlashDrop[] = [
    {
      id: 'd-1',
      sellerId: 'firebase-uid-123',
      sellerAvatarUrl: 'https://cdn.example.com/old-default.jpg',
      title: 'Hostel Fan',
      location: 'Block B',
      originalPrice: 12000,
      price: 8500,
      sellerName: 'Chinedu Okafor',
      sellerEmail: 'chinedu@gmail.com',
      whatsappNumber: '08012345678',
      minutesLeft: 15,
      tag: 'Flash',
      imageUrl: 'https://cdn.example.com/fan.jpg',
      createdAt: '2025-01-01T00:00:00Z',
    },
  ];

  const updatedListings = applyAvatarOverridesToListings(listings, {}, baseProfile);
  const updatedDrops = applyAvatarOverridesToFlashDrops(drops, {}, baseProfile);

  assert.equal(updatedListings[0].sellerAvatarUrl, baseProfile.avatarUrl);
  assert.equal(updatedDrops[0].sellerAvatarUrl, baseProfile.avatarUrl);
});

test('applyAvatarOverridesToVideos syncs uploader avatar and comment author avatars', () => {
  const overrides = registerAvatarOverride(
    {},
    { name: 'Amaka Eze' },
    'https://cdn.example.com/amaka-uploaded.jpg'
  );

  const videos: CampusVideo[] = [
    {
      id: 'v-1',
      uploaderId: 'firebase-uid-123',
      title: 'Hostel Tour',
      studentName: 'Chinedu Okafor',
      studentAvatarUrl: 'https://cdn.example.com/old.jpg',
      department: 'CS',
      level: 'ND2',
      activityType: 'Hostel Life',
      videoUrl: 'https://cdn.example.com/v1.mp4',
      thumbnailUrl: 'https://cdn.example.com/v1.jpg',
      likes: 10,
      comments: [
        {
          id: 'c-1',
          userId: 'firebase-uid-123',
          authorName: 'Chinedu Okafor',
          authorDepartment: 'CS',
          authorAvatarUrl: 'https://cdn.example.com/old.jpg',
          text: 'Welcome!',
          timestamp: '1m ago',
        },
        {
          id: 'c-2',
          authorName: 'Amaka Eze',
          authorDepartment: 'Mass Comm',
          authorAvatarUrl: 'https://cdn.example.com/default-amaka.jpg',
          text: 'Nice video!',
          timestamp: 'Just now',
        },
      ],
      caption: 'Tour',
      timestamp: '2m ago',
      duration: '0:25',
    },
  ];

  const updated = applyAvatarOverridesToVideos(videos, overrides, baseProfile);
  assert.equal(updated[0].studentAvatarUrl, baseProfile.avatarUrl);
  assert.equal(updated[0].comments[0].authorAvatarUrl, baseProfile.avatarUrl);
  assert.equal(updated[0].comments[1].authorAvatarUrl, 'https://cdn.example.com/amaka-uploaded.jpg');
});
