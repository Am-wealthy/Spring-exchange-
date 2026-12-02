import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWebpFileName, validatePhoneImageFile } from './imageUpload';

test('buildWebpFileName normalizes any image extension to .webp', () => {
  assert.equal(buildWebpFileName('iphone_photo.HEIC'), 'iphone_photo.webp');
  assert.equal(buildWebpFileName('my-item.jpeg'), 'my-item.webp');
  assert.equal(buildWebpFileName('banner'), 'banner.webp');
});

test('validatePhoneImageFile enforces size and supported image checks cleanly', () => {
  assert.equal(validatePhoneImageFile(null).valid, false);
  const validFake = new File(['abc'], 'sample.jpg', { type: 'image/jpeg' });
  assert.equal(validatePhoneImageFile(validFake).valid, true);
  const invalidFake = new File(['abc'], 'archive.zip', { type: 'application/zip' });
  assert.equal(validatePhoneImageFile(invalidFake).valid, false);
});
