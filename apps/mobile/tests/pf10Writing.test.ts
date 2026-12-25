// PF10 Writing regression: honest autosave label, feedback gate
// (10–500 words) before any request, draft flush before submit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
const MOBILE = [path.join(__dirname, '../..'), path.join(__dirname, '../../apps/mobile'), path.join(__dirname, '../../../apps/mobile')]
  .find((d) => existsSync(path.join(d, 'App.tsx'))) ?? path.join(__dirname, '../..');
import {
  writingDraftHint, writingFeedbackGate, writingWordCount,
} from '../src/domain/format';

test('word count matches server field counting', () => {
  assert.equal(writingWordCount(''), 0);
  assert.equal(writingWordCount('  I   get\nup  '), 3);
});

test('feedback gate floors and ceilings without a request', () => {
  assert.match(writingFeedbackGate(9) ?? '', /at least 10 words/);
  assert.equal(writingFeedbackGate(10), null);
  assert.equal(writingFeedbackGate(500), null);
  assert.match(writingFeedbackGate(501) ?? '', /up to 500 words/);
});

test('autosave hint never claims saved before the server confirms', () => {
  assert.match(writingDraftHint('saving', 12, true), /Saving draft/);
  assert.match(writingDraftHint('saved', 12, true), /Draft saved/);
  assert.match(writingDraftHint('error', 12, true), /not saved yet/);
  assert.match(writingDraftHint(undefined, 0, false), /Loading/);
});

test('submit flushes the draft and editor locks until draft loads', () => {
  const screen = readFileSync(path.join(MOBILE, 'src/screens/homeLearn.tsx'), 'utf8');
  assert.ok(screen.includes('await actions.saveWritingDraftNow(l.id)'));
  assert.ok(screen.includes('editable={draftLoaded}'));
  assert.ok(screen.includes('I agree — turn on AI processing'));
  const ctx = readFileSync(path.join(MOBILE, 'src/state/AppContext.tsx'), 'utf8');
  assert.ok(ctx.includes('draftSaveChain'));
  assert.ok(ctx.includes("writingDraftStatus: { ...s.writingDraftStatus, [lessonId]: 'error'"));
});
