// Regression tests for the learner+speech audit fixes: honest
// inter-level lock presentation, active-course picking skipping
// level-locked courses, and pronunciation XP from the server.
// Run: npm run test:learner-speech
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  lessonLockView,
  nextLessonCourseAware,
  pickActiveCourse,
  unlockLevelLabel,
} from '../src/domain/format';
import type { Course, Lesson } from '../src/domain/types';
import { parsePronunciationResponse } from '../src/data/speechCore';

const lesson = (partial: Partial<Lesson>): Lesson => ({
  id: 'l1', courseId: 'c1', title: 'Lesson', objective: '',
  level: 'B1', skill: 'grammar', kind: 'grammar', durationMinutes: 5,
  xpReward: 20, vocabularyIds: [], blocks: [], ...partial,
});

const course = (partial: Partial<Course>): Course => ({
  id: 'c1', title: 'Course', levelFrom: 'A1', levelTo: 'A1',
  description: '', outcome: '', topics: [], skills: [],
  icon: 'book-outline', proOnly: false, lessonIds: [],
  prerequisites: '', ...partial,
});

test('level-locked lesson view carries the unlock assessment', () => {
  const view = lessonLockView(lesson({
    locked: true, levelLocked: true, requiredLevel: 'B1',
    unlockAssessmentTypeId: 'level-a2',
  }), []);
  assert.equal(view.locked, true);
  assert.equal(view.levelLocked, true);
  assert.equal(view.requiredLevel, 'B1');
  assert.equal(view.unlockAssessmentTypeId, 'level-a2');
  assert.equal(unlockLevelLabel('level-a2'), 'A2');
  assert.equal(unlockLevelLabel('placement'), '');
  assert.equal(unlockLevelLabel(undefined), '');
});

test('prerequisite lock is not presented as a level lock', () => {
  const view = lessonLockView(lesson({
    locked: true, prerequisiteLessonId: 'l0',
  }), []);
  assert.equal(view.locked, true);
  assert.equal(view.levelLocked ?? false, false);
  assert.equal(view.prerequisiteLessonId, 'l0');
});

test('pickActiveCourse and nextLesson skip level-locked courses', () => {
  const lockedLesson = lesson({ id: 'b1-l1', courseId: 'b1', locked: true, levelLocked: true });
  const openLesson = lesson({ id: 'a1-l1', courseId: 'a1', level: 'A1' });
  const courses = [
    course({ id: 'b1', levelFrom: 'B1', levelTo: 'B1', levelLocked: true, locked: true, lessonIds: ['b1-l1'] }),
    course({ id: 'a1', lessonIds: ['a1-l1'] }),
  ];
  assert.equal(pickActiveCourse(courses, [], null, 'A1')?.id, 'a1');
  assert.equal(
    nextLessonCourseAware([lockedLesson, openLesson], courses, [], { estimatedLevel: 'A1' })?.id,
    'a1-l1');
  // A started lesson in a level-locked course is grandfathered by
  // the server (locked=false), so it is pickable again.
  const started = lesson({ id: 'b1-l1', courseId: 'b1', locked: false, levelLocked: false });
  const courses2 = [
    course({ id: 'b1', levelFrom: 'B1', levelTo: 'B1', levelLocked: false, lessonIds: ['b1-l1'] }),
  ];
  assert.equal(
    nextLessonCourseAware([started], courses2, [], { estimatedLevel: 'A1' })?.id,
    'b1-l1');
});

test('pronunciation response surfaces server XP', () => {
  const result = {
    displayText: 'Good morning.', accuracyScore: 91, fluencyScore: 88,
    completenessScore: 100, pronScore: 90, words: [],
  };
  const parsed = parsePronunciationResponse({
    referenceText: 'Good morning.', result, xpEarned: 5,
  });
  assert.equal(parsed.xpEarned, 5);
  const noXp = parsePronunciationResponse({
    referenceText: 'Good morning.', result,
  });
  assert.equal(noXp.xpEarned, undefined);
});
