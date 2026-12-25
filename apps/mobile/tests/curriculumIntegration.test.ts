// Integrasi kurikulum A1-C1 (docs/bmad/44): fallback tampilan course
// & vocab hasil impor, AssessmentTypeId slug server (level-a1..c1),
// dan keterjangkauan vocab/assessment/pronunciation dari detail course.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { courseDisplayCopy, vocabularyDisplayDefinition } from '../src/domain/format';
const MOBILE = [path.join(__dirname,'../..'),path.join(__dirname,'../../apps/mobile'),path.join(__dirname,'../../../apps/mobile')]
  .find((d)=>fs.existsSync(path.join(d,'App.tsx'))) ?? path.join(__dirname,'../..');
const homeLearn = fs.readFileSync(path.join(MOBILE,'src/screens/homeLearn.tsx'),'utf8');
const types = fs.readFileSync(path.join(MOBILE,'src/domain/types.ts'),'utf8');

test('course hasil impor tanpa outcome/prasyarat tidak tampil kosong', () => {
  const c = courseDisplayCopy({ description: 'Everyday English.', outcome: '', prerequisites: '' });
  assert.equal(c.outcome, ''); // H5: no duplicated description
  assert.match(c.prerequisites, /No prerequisites/);
  const authored = courseDisplayCopy({ description: 'D', outcome: 'O', prerequisites: 'P' });
  assert.deepEqual(authored, { description: 'D', outcome: 'O', prerequisites: 'P' });
});

test('vocab hasil impor menampilkan arti Indonesia sebagai definisi', () => {
  assert.equal(vocabularyDisplayDefinition({ definition: '', translationId: 'sopan' }), 'sopan');
  assert.equal(vocabularyDisplayDefinition({ definition: 'Polite.', translationId: 'sopan' }), 'Polite.');
  assert.equal(vocabularyDisplayDefinition({ definition: '' }), '');
});

test('assessment type id adalah slug server termasuk level-a1..c1', () => {
  assert.ok(types.includes('export type AssessmentTypeId = string;'));
});

test('detail course menjangkau vocab, assessment, pronunciation level', () => {
  const detail = homeLearn.slice(homeLearn.indexOf('CourseDetailScreen'), homeLearn.indexOf('LessonOverviewScreen'));
  assert.ok(detail.includes("t('wordsAtThisLevel'"), 'daftar kata per level');
  assert.ok(detail.includes("name: 'VocabularyDetail'"), 'kata membuka detail vocab');
  assert.ok(detail.includes('level-${c.levelFrom.toLowerCase()}'), 'assessment bank per level');
  assert.ok(detail.includes("name: 'AssessmentInstructions'"), 'assessment terjangkau');
  assert.ok(detail.includes("name: 'Pronunciation', level: c.levelFrom"), 'pronunciation per level');
});
