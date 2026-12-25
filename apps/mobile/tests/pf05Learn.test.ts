// PF05 Learn/katalog regression: locked-tap feedback visible at the
// bottom of the path, search whitespace, single-level range label,
// honest XP-goal copy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { courseLevelRangeLabel, normalizeCatalogQuery } from '../src/domain/format';
const MOBILE = [path.join(__dirname,'../..'),path.join(__dirname,'../../apps/mobile'),path.join(__dirname,'../../../apps/mobile')]
  .find((d)=>fs.existsSync(path.join(d,'App.tsx'))) ?? path.join(__dirname,'../..');
const src = fs.readFileSync(path.join(MOBILE,'src/screens/homeLearn.tsx'),'utf8');

test('single-level course range collapses', () => {
  assert.equal(courseLevelRangeLabel('A1','A1'),'A1');
  assert.equal(courseLevelRangeLabel('A1','B1'),'A1–B1');
});
test('catalog query trims and collapses whitespace', () => {
  assert.equal(normalizeCatalogQuery('  ENGLISH '),'english');
  assert.equal(normalizeCatalogQuery('daily   life'),'daily life');
  assert.equal(normalizeCatalogQuery('   '),'');
});
test('locked taps toast as well as banner (visible at page bottom)', () => {
  const path_ = src.slice(src.indexOf('LearningPathScreen'), src.indexOf('CourseCatalogScreen'));
  assert.ok(/const showLocked = \(msg: string\) => \{ setLockedInfo\(msg\); actions\.showToast\(msg, 'info'\); \}/.test(path_));
  assert.ok((path_.match(/showLocked\(/g) ?? []).length >= 3, 'journey, finish pill, all-lessons');
  assert.ok(!/setLockedInfo\(course\.proOnly/.test(path_));
});
test('path XP copy does not claim next level / B2', () => {
  assert.ok(!src.includes('Progress to B2'));
  assert.ok(src.includes("t('ofYourXPGoal')"));
  assert.ok(!src.includes('Courses matched to your goal'));
});
