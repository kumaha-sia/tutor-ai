// PF06 Lesson regression: completion XP from best recorded attempt,
// player never starts a locked/wrong-mode lesson, honest grammar copy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { lessonHistoryXp, trustedLessonCompletion } from '../src/domain/format';
const MOBILE = [path.join(__dirname,'../..'),path.join(__dirname,'../../apps/mobile'),path.join(__dirname,'../../../apps/mobile')]
  .find((d)=>fs.existsSync(path.join(d,'App.tsx'))) ?? path.join(__dirname,'../..');
const src = fs.readFileSync(path.join(MOBILE,'src/screens/homeLearn.tsx'),'utf8');

test('history XP is the best attempt, fail does not mask pass', () => {
  const hist = [
    { lessonId:'l1', xpEarned:0 }, { lessonId:'l1', xpEarned:20 }, { lessonId:'l2', xpEarned:20 },
  ];
  assert.equal(lessonHistoryXp(hist,'l1'),20);
  assert.equal(lessonHistoryXp(hist,'nope'),undefined);
  const trusted = trustedLessonCompletion({
    claimedXp:20, claimedScore:100, lessonXpReward:20, isCompleted:true,
    historyXp: lessonHistoryXp(hist,'l1'),
  });
  assert.equal(trusted.xpEarned,20);
  // repeat pass claims +5: shown as +5, not the historical +20
  assert.equal(trustedLessonCompletion({
    claimedXp:5, lessonXpReward:20, isCompleted:true, historyXp:20,
  }).xpEarned,5);
  // inflated deep-link claim clamps to the recorded cap
  assert.equal(trustedLessonCompletion({
    claimedXp:999, lessonXpReward:20, isCompleted:true, historyXp:20,
  }).xpEarned,20);
});
test('player starts lesson only when openable', () => {
  const player = src.slice(src.indexOf('LessonPlayer'), src.indexOf('LessonContentScreen'));
  assert.ok(/const startable = Boolean\(lesson\.data\)/.test(player));
  assert.ok(/!lessonModeMismatch\(mode, lesson\.data!\.kind\)/.test(player));
  assert.ok(/if \(startable\) playerActions\.startLesson\(lessonId\)/.test(player));
  assert.ok(!/useEffect\(\(\) => \{ playerActions\.startLesson/.test(player));
});
test('grammar banner does not promise absent pattern/examples', () => {
  assert.ok(!src.includes('Pattern first, then examples'));
  assert.ok(src.includes('explanations for every answer arrive when you finish'));
});
