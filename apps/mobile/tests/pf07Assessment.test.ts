// PF07 Assessment regression (client side): matching meaning cannot be
// duplicated across rows, per-type icons, honest no-XP copy, and the
// seed skills metadata matches the questions served.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
const MOBILE = [path.join(__dirname, '../..'), path.join(__dirname, '../../apps/mobile'), path.join(__dirname, '../../../apps/mobile')]
  .find((d) => fs.existsSync(path.join(d, 'App.tsx'))) ?? path.join(__dirname, '../..');
const screen = fs.readFileSync(path.join(MOBILE, 'src/screens/assessment.tsx'), 'utf8');
const seed = fs.readFileSync(path.join(MOBILE, 'src/data/seed.ts'), 'utf8');

test('matching pick moves a meaning instead of duplicating it', () => {
  assert.ok(screen.includes("if (j !== i && next[j] === right) next[j] = '';"));
});
test('assessment center icons differ per type', () => {
  assert.ok(screen.includes("'compass'"));
  assert.ok(screen.includes("'checkmark-circle'"));
  assert.ok(!screen.includes('<IconTile icon="clipboard"'));
});
test('result explains zero XP honestly', () => {
  assert.ok(screen.includes('assessment XP is once per type per day'));
});
test('seed skills include spoken/writing placement, vocabulary periodic', () => {
  assert.ok(seed.includes("skills: ['grammar', 'vocabulary', 'listening', 'reading', 'speaking', 'writing']"));
  assert.ok(seed.includes("skills: ['speaking', 'listening', 'reading', 'writing', 'grammar', 'vocabulary']"));
});
