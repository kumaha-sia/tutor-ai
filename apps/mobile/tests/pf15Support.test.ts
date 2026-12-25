// PF15 Notifications/support/legal regression: unknown legal doc
// must not silently render Privacy, support form returns after a
// send, report rows ask for detail (distinct reports are distinct
// support rows, not one canned idempotent message forever).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';

const MOBILE = [path.join(__dirname, '../..'), path.join(__dirname, '../../apps/mobile'), path.join(__dirname, '../../../apps/mobile')]
  .find((d) => existsSync(path.join(d, 'App.tsx'))) ?? path.join(__dirname, '../..');
const read = (p: string) => readFileSync(path.join(MOBILE, p), 'utf8');
const profile = read('src/screens/progressProfile.tsx');
const hash = read('src/navigation/webHash.ts');

test('unknown legal doc falls back to Help, not Privacy', () => {
  assert.ok(hash.includes("if (doc !== 'terms' && doc !== 'privacy')"));
  assert.ok(!hash.includes("q.get('doc') === 'terms' ? 'terms' : 'privacy'"));
});

test('support form can send another message', () => {
  assert.ok(profile.includes("t('sendAnotherMessage')"));
});

test('report rows collect detail via dialog', () => {
  assert.ok(profile.includes("t('whatHappened')"));
  assert.ok(profile.includes('`${report.prefix}: ${detail}`'));
  assert.ok(!profile.includes('please review lesson/word content I flagged from Help'));
});
