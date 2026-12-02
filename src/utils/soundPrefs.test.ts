import test from 'node:test';
import assert from 'node:assert/strict';
import {
  disableCampusSpeakers,
  enableCampusSpeakers,
  loadSoundEnabledPreference,
  parseSoundEnabledFlag,
} from './soundPrefs';

test('parseSoundEnabledFlag accurately parses stored boolean strings', () => {
  assert.equal(parseSoundEnabledFlag('true'), true);
  assert.equal(parseSoundEnabledFlag('1'), true);
  assert.equal(parseSoundEnabledFlag('false'), false);
  assert.equal(parseSoundEnabledFlag(null), false);
  assert.equal(parseSoundEnabledFlag(undefined), false);
});

test('speaker preference gracefully falls back in non-browser SSR environments', async () => {
  assert.equal(loadSoundEnabledPreference(), false);
  const res = await enableCampusSpeakers({ speakGreeting: false });
  assert.equal(res.enabled, true);
  disableCampusSpeakers();
});
