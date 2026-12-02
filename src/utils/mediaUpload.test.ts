import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatUploadError,
  isTrustedMediaUrl,
  resolveNormalizedMime,
} from './mediaUploadHelpers.ts';

test('resolveNormalizedMime preserves MP4, MOV, WebM, M4V, 3GP even when mobile file.type is empty', () => {
  assert.equal(resolveNormalizedMime({ type: '', name: 'lecture_clip.MP4' }, true), 'video/mp4');
  assert.equal(resolveNormalizedMime({ type: '', name: 'iphone_video.MOV' }, true), 'video/quicktime');
  assert.equal(resolveNormalizedMime({ type: 'video/webm', name: 'recording.webm' }, true), 'video/webm');
  assert.equal(resolveNormalizedMime({ type: '', name: 'screen.m4v' }, true), 'video/x-m4v');
  assert.equal(resolveNormalizedMime({ type: '', name: 'cam.3gp' }, true), 'video/3gpp');
  assert.equal(resolveNormalizedMime({ type: '', name: 'photo.png' }, false), 'image/png');
  assert.equal(resolveNormalizedMime({ type: '', name: 'avatar.webp' }, false), 'image/webp');
});

test('formatUploadError replaces raw Failed to fetch and NetworkError messages with actionable guidance', () => {
  const fallback = 'Network connection interrupted while preparing media upload.';
  assert.equal(formatUploadError('Failed to fetch', fallback), fallback);
  assert.equal(formatUploadError('  failed to fetch ', fallback), fallback);
  assert.equal(formatUploadError('NetworkError when attempting to fetch resource.', fallback), fallback);
  assert.equal(formatUploadError('', fallback), fallback);
  assert.equal(formatUploadError('File exceeds maximum 50MB video limit.', fallback), 'File exceeds maximum 50MB video limit.');
});

test('isTrustedMediaUrl accepts Cloudinary and Supabase Storage public HTTPS URLs only', () => {
  assert.equal(isTrustedMediaUrl('https://res.cloudinary.com/demo/video/upload/clip.mp4'), true);
  assert.equal(
    isTrustedMediaUrl('https://staibouotybccefsayot.supabase.co/storage/v1/object/public/campus-media/video/123.mp4'),
    true
  );
  assert.equal(isTrustedMediaUrl('data:video/mp4;base64,AAAA'), false);
  assert.equal(isTrustedMediaUrl('http://insecure.example.com/clip.mp4'), false);
});
