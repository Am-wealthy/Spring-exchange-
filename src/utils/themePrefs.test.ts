import test from 'node:test';
import assert from 'node:assert/strict';
import {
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
