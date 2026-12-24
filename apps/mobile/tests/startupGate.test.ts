// Unit tests for the startup gate (blank-screen fix, 24 Dec 2026).
// Run: npm run test:startup  (tsc -> /tmp, then node --test)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BOOT_GATE_TIMEOUT_MS, bootTimedOut, FONT_GATE_TIMEOUT_MS, fontGateState,
} from '../src/data/startupGate';

test('font gate: loaded fonts proceed as ready', () => {
  assert.equal(fontGateState(true, null, false), 'ready');
});

test('font gate: still loading within the limit waits', () => {
  assert.equal(fontGateState(false, null, false), 'loading');
});

test('font gate: a font error falls back instead of blanking forever', () => {
  assert.equal(fontGateState(false, new Error('font failed'), false), 'fallback');
});

test('font gate: a hung font load falls back after the timeout', () => {
  assert.equal(fontGateState(false, null, true), 'fallback');
  assert.ok(FONT_GATE_TIMEOUT_MS > 0 && FONT_GATE_TIMEOUT_MS <= 10000);
});

test('boot gate: only a still-loading bootstrap times out', () => {
  assert.equal(bootTimedOut('loading', BOOT_GATE_TIMEOUT_MS), true);
  assert.equal(bootTimedOut('loading', BOOT_GATE_TIMEOUT_MS - 1), false);
  assert.equal(bootTimedOut('ready', BOOT_GATE_TIMEOUT_MS * 2), false);
  assert.equal(bootTimedOut('signed-out', BOOT_GATE_TIMEOUT_MS * 2), false);
  assert.equal(bootTimedOut('error', BOOT_GATE_TIMEOUT_MS * 2), false);
});
