// Default theme is light (Juragan, 24 Dec 2026): new users and anyone
// who has not chosen a theme see light even on a dark-mode device; a
// saved manual choice (dark/system) is still honoured.
// Run: npm run test:theme
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_THEME_MODE, resolveThemeMode } from '../src/theme/tokens';

test('default theme mode is light', () => {
  assert.equal(DEFAULT_THEME_MODE, 'light');
});

test('new user on a dark-mode device still sees light', () => {
  assert.equal(resolveThemeMode(DEFAULT_THEME_MODE, 'dark'), 'light');
  assert.equal(resolveThemeMode(DEFAULT_THEME_MODE, 'light'), 'light');
  assert.equal(resolveThemeMode(DEFAULT_THEME_MODE, null), 'light');
});

test('manual dark choice still works', () => {
  assert.equal(resolveThemeMode('dark', 'light'), 'dark');
  assert.equal(resolveThemeMode('dark', 'dark'), 'dark');
});

test('manual system choice still follows the device', () => {
  assert.equal(resolveThemeMode('system', 'dark'), 'dark');
  assert.equal(resolveThemeMode('system', 'light'), 'light');
});
