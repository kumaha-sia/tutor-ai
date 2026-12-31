// SECURITY_GATE item 20 (docs/bmad/82): the demo seed ships inside
// the production bundle and scores locally, so its answer keys are
// extractable. It must therefore contain ONLY demo questions —
// never the server assessment banks (placement aq1-aq10 in
// migration 0008, level banks aq-<level>-<n> from curriculum
// import) or their prompts/keys.
// Run: npm run test:gate20
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assessmentQuestions, lessons } from '../src/data/seed';

// Server placement bank prompts (services/api/migrations/
// 0008_assessments.sql). If the demo seed ever reuses one, its
// bundled correctIndex/acceptedAnswers leak the real key.
const serverPrompts = [
  'She ___ to work by train every day.',
  'I have lived here ___ 2020.',
  'the meeting was moved, so please check the new',
  '“Polite” is closest in meaning to',
  'Which platform does the train leave from?',
  'What should visitors do?',
  'If I ___ more time, I would travel more.',
  'What did you do last weekend?',
  'invite a friend to practise English with you this week',
];

test('demo assessment bank is demo-only, no server ids or prompts', () => {
  assert.ok(assessmentQuestions.length > 0);
  for (const q of assessmentQuestions) {
    assert.match(q.id, /^demo-aq\d+$/, `demo question id ${q.id}`);
    for (const prompt of serverPrompts) {
      assert.ok(
        !q.prompt.includes(prompt),
        `demo question ${q.id} reuses server prompt: ${prompt}`,
      );
    }
  }
});

test('demo lesson questions do not reuse server exercise ids', () => {
  const serverPrefixes = [
    'q-greet-', 'q-intro-', 'q-num-', 'q-fam-', 'q-rtn-', 'q-food-',
  ];
  for (const lesson of lessons) {
    for (const block of lesson.blocks ?? []) {
      if (!block.question) continue;
      assert.ok(
        !/^aq\d+$/.test(block.question.id),
        `demo lesson question id ${block.question.id} looks like a server id`,
      );
      for (const prefix of serverPrefixes) {
        assert.ok(
          !block.question.id.startsWith(prefix),
          `demo lesson question id ${block.question.id} reuses server prefix ${prefix}`,
        );
      }
    }
  }
});
