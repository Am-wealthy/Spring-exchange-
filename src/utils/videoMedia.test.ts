import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVideoFramePreviewSrc,
  isRandomStockThumbnailUrl,
  resolveVideoPosterUrl,
} from './videoMedia';

test('isRandomStockThumbnailUrl rejects empty and Unsplash stock URLs', () => {
  assert.equal(isRandomStockThumbnailUrl(''), true);
  assert.equal(isRandomStockThumbnailUrl(null), true);
  assert.equal(isRandomStockThumbnailUrl(undefined), true);
  assert.equal(
    isRandomStockThumbnailUrl(
      'https://images.unsplash.com/photo-1517694712202-14dd9538aa97?w=600&auto=format&fit=crop&q=80'
    ),
    true
  );
  assert.equal(
    isRandomStockThumbnailUrl('https://plus.unsplash.com/premium_photo-123'),
    true
  );
});

test('isRandomStockThumbnailUrl accepts genuine captured thumbnails and data URLs', () => {
  assert.equal(
    isRandomStockThumbnailUrl(
      'https://staibouotybccefsayot.supabase.co/storage/v1/object/public/campus-media/image/abc-frame.jpg'
    ),
    false
  );
  assert.equal(isRandomStockThumbnailUrl('data:image/jpeg;base64,/9j/4AAQ'), false);
});

test('resolveVideoPosterUrl prefers Cloudinary first frame and filters stock thumbnails', () => {
  const cloudinaryVideo =
    'https://res.cloudinary.com/demo/video/upload/v1710000/campus/clip.mp4';
  assert.equal(
    resolveVideoPosterUrl(
      cloudinaryVideo,
      'https://images.unsplash.com/photo-1517694712202-14dd9538aa97?w=600'
    ),
    'https://res.cloudinary.com/demo/video/upload/so_0,f_auto,q_auto,w_640,c_limit/v1710000/campus/clip.jpg'
  );

  const supabaseVideo =
    'https://staibouotybccefsayot.supabase.co/storage/v1/object/public/campus-media/video/uid/123.mp4';
  assert.equal(
    resolveVideoPosterUrl(
      supabaseVideo,
      'https://images.unsplash.com/photo-1517694712202-14dd9538aa97?w=600'
    ),
    undefined
  );

  const realFrameThumb =
    'https://staibouotybccefsayot.supabase.co/storage/v1/object/public/campus-media/image/uid/123-frame.jpg';
  assert.equal(resolveVideoPosterUrl(supabaseVideo, realFrameThumb), realFrameThumb);
});

test('buildVideoFramePreviewSrc appends #t=0.05 idempotently', () => {
  const supabaseVideo =
    'https://staibouotybccefsayot.supabase.co/storage/v1/object/public/campus-media/video/uid/123.mp4';
  assert.equal(buildVideoFramePreviewSrc(supabaseVideo), `${supabaseVideo}#t=0.05`);
  assert.equal(buildVideoFramePreviewSrc(`${supabaseVideo}#t=0.1`), `${supabaseVideo}#t=0.1`);
  assert.equal(buildVideoFramePreviewSrc(''), '');
});
