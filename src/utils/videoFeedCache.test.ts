import test from 'node:test';
import assert from 'node:assert/strict';
import { filterValidCachedVideos } from './videoFeedCache';

const VALID_VID_ID = '11111111-1111-4111-8111-111111111111';
const VALID_UPLOADER_ID = '22222222-2222-4222-8222-222222222222';

test('filterValidCachedVideos keeps only valid registered-creator videos and deduplicates', () => {
  const validItem = {
    id: VALID_VID_ID,
    dbUuid: VALID_VID_ID,
    uploaderId: VALID_UPLOADER_ID,
    studentName: 'Adaeze',
    department: 'Computer Science',
    level: 'ND2',
    activityType: 'Campus Hustle',
    title: 'Hostel Snack Promo',
    caption: 'Fresh meat pie',
    videoUrl: 'https://res.cloudinary.com/demo/video/upload/v1/sample.mp4',
    thumbnailUrl: 'https://res.cloudinary.com/demo/video/upload/so_0/v1/sample.jpg',
    likes: 4,
    isLiked: false,
    comments: [],
    timestamp: 'Just now',
    duration: '0:25',
  };

  const result = filterValidCachedVideos([
    validItem,
    { ...validItem }, // duplicate
    { ...validItem, id: 'not-a-uuid', dbUuid: 'not-a-uuid' },
    { ...validItem, id: '33333333-3333-4333-8333-333333333333', dbUuid: '33333333-3333-4333-8333-333333333333', uploaderId: 'bad' },
    { ...validItem, id: '44444444-4444-4444-8444-444444444444', dbUuid: '44444444-4444-4444-8444-444444444444', videoUrl: '' },
    null,
  ]);

  assert.equal(result.length, 1);
  assert.equal(result[0].id, VALID_VID_ID);
});
