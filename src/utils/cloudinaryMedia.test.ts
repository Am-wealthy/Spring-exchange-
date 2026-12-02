import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPaginationRange,
  formatFriendlyRpcError,
  getCloudinaryVideoPosterUrl,
  isLegacyAdMediaUrlRpcError,
  isMissingRpcSchemaCacheError,
  optimizeCloudinaryImageUrl,
  optimizeCloudinaryVideoUrl,
} from './cloudinaryMedia';

test('optimizeCloudinaryImageUrl injects f_auto,q_auto idempotently and skips non-Cloudinary URLs', () => {
  const raw = 'https://res.cloudinary.com/demo/image/upload/v1700000/products/pie.jpg';
  const optimized = optimizeCloudinaryImageUrl(raw, { width: 800 });
  assert.equal(
    optimized,
    'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,w_800,c_limit/v1700000/products/pie.jpg'
  );
  // Idempotent on second pass
  assert.equal(optimizeCloudinaryImageUrl(optimized, { width: 800 }), optimized);

  // Non-Cloudinary URLs untouched
  const unsplash = 'https://images.unsplash.com/photo-123';
  assert.equal(optimizeCloudinaryImageUrl(unsplash), unsplash);
});

test('optimizeCloudinaryVideoUrl supports adaptive sp_auto streaming and f_auto,q_auto fallback', () => {
  const raw = 'https://res.cloudinary.com/demo/video/upload/v1700000/campus/reel.mp4';
  assert.equal(
    optimizeCloudinaryVideoUrl(raw),
    'https://res.cloudinary.com/demo/video/upload/f_auto,q_auto/v1700000/campus/reel.mp4'
  );
  assert.equal(
    optimizeCloudinaryVideoUrl(raw, { streamingProfile: true }),
    'https://res.cloudinary.com/demo/video/upload/sp_auto/v1700000/campus/reel.m3u8'
  );
});

test('getCloudinaryVideoPosterUrl extracts lightweight first-frame poster', () => {
  const raw = 'https://res.cloudinary.com/demo/video/upload/f_auto,q_auto/v1700/campus/reel.mp4';
  assert.equal(
    getCloudinaryVideoPosterUrl(raw),
    'https://res.cloudinary.com/demo/video/upload/so_0,f_auto,q_auto,w_640,c_limit/v1700/campus/reel.jpg'
  );
  assert.equal(getCloudinaryVideoPosterUrl('https://example.com/clip.mp4'), undefined);
});

test('buildPaginationRange computes deterministic 12-item pages', () => {
  assert.deepEqual(buildPaginationRange(0), { from: 0, to: 11 });
  assert.deepEqual(buildPaginationRange(1), { from: 12, to: 23 });
  assert.deepEqual(buildPaginationRange(-3), { from: 0, to: 11 });
});

test('formatFriendlyRpcError translates Postgres lock_timeout into user-friendly retry prompt', () => {
  assert.equal(
    formatFriendlyRpcError('canceling statement due to lock timeout', 'Failed'),
    'High traffic on this drop right now, please retry in a moment.'
  );
  assert.equal(
    formatFriendlyRpcError('High traffic, please retry', 'Failed'),
    'High traffic on this drop right now, please retry in a moment.'
  );
  assert.equal(formatFriendlyRpcError('Insufficient balance', 'Failed'), 'Insufficient balance');
});

test('isMissingRpcSchemaCacheError detects PostgREST missing submit_paid_ad schema cache error', () => {
  const err =
    'Could not find the function public.submit_paid_ad(p_caption, p_duration_days, p_idempotency_key, p_media_type, p_media_url, p_target_link, p_title) in the schema cache';
  assert.equal(isMissingRpcSchemaCacheError(err, 'submit_paid_ad'), true);
  assert.equal(isMissingRpcSchemaCacheError(err, 'checkout_satchel_item'), false);
  assert.equal(isMissingRpcSchemaCacheError('Insufficient balance', 'submit_paid_ad'), false);
  assert.match(formatFriendlyRpcError(err, 'Failed'), /07_submit_paid_ad_fix\.sql/i);
});

test('isLegacyAdMediaUrlRpcError detects Cloudinary-only ad URL errors and maps actionable guidance', () => {
  const rpcErr = 'Ad media_url must be a valid Cloudinary HTTPS URL';
  const checkErr = 'new row for relation "ads" violates check constraint "ads_media_url_check"';
  assert.equal(isLegacyAdMediaUrlRpcError(rpcErr), true);
  assert.equal(isLegacyAdMediaUrlRpcError(checkErr), true);
  assert.equal(isLegacyAdMediaUrlRpcError('Insufficient balance'), false);
  assert.match(formatFriendlyRpcError(rpcErr, 'Failed'), /07_submit_paid_ad_fix\.sql/i);
});
