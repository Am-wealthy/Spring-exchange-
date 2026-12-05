import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHURCH_LOGO_PALETTE,
  getMetaThemeColor,
  parseThemePreference,
  resolveEffectiveTheme,
  toggleDarkLightPreference,
} from './themePrefs';

test('parseThemePreference defaults invalid values to light', () => {
  assert.equal(parseThemePreference(null), 'light');
  assert.equal(parseThemePreference(''), 'light');
  assert.equal(parseThemePreference('sepia'), 'light');
  assert.equal(parseThemePreference('dark'), 'dark');
  assert.equal(parseThemePreference('system'), 'system');
});

test('resolveEffectiveTheme resolves light, dark, and system modes accurately', () => {
  assert.equal(resolveEffectiveTheme('light', true), 'light');
  assert.equal(resolveEffectiveTheme('dark', false), 'dark');
  assert.equal(resolveEffectiveTheme('system', true), 'dark');
  assert.equal(resolveEffectiveTheme('system', false), 'light');
});

test('toggleDarkLightPreference switches cleanly from effective state', () => {
  assert.equal(toggleDarkLightPreference('light', false), 'dark');
  assert.equal(toggleDarkLightPreference('dark', false), 'light');
  assert.equal(toggleDarkLightPreference('system', true), 'light');
  assert.equal(toggleDarkLightPreference('system', false), 'dark');
});

test('CHURCH_LOGO_PALETTE and getMetaThemeColor reflect Wordspring logo navy, green, and white', () => {
  assert.equal(CHURCH_LOGO_PALETTE.navy, '#0B1340');
  assert.equal(CHURCH_LOGO_PALETTE.green, '#4CC417');
  assert.equal(CHURCH_LOGO_PALETTE.white, '#FFFFFF');
  assert.equal(getMetaThemeColor('light'), '#0B1340');
  assert.equal(getMetaThemeColor('dark'), '#060A24');
});
