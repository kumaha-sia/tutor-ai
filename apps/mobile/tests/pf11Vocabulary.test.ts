// PF11 Vocabulary regression: Word of Day rotates by date and is not
// pinned by a saved word; review cycles saved words; translation
// reveal resets per word; save toast waits for the server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import { nextSavedWordId, wordOfDayFor } from '../src/domain/format';

const MOBILE = [path.join(__dirname, '../..'), path.join(__dirname, '../../apps/mobile'), path.join(__dirname, '../../../apps/mobile')]
  .find((d) => existsSync(path.join(d, 'App.tsx'))) ?? path.join(__dirname, '../..');

const vocab = [
  { id: 'v-bill', level: 'A1', word: 'bill' },
  { id: 'v-delicious', level: 'A1', word: 'delicious' },
  { id: 'v-menu', level: 'A1', word: 'menu' },
  { id: 'v-order', level: 'A1', word: 'order' },
  { id: 'v-confident', level: 'B1', word: 'confident' },
];

test('word of day rotates across days at learner level', () => {
  const days = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24']
    .map((d) => wordOfDayFor(vocab, 'A1', [], d)?.word);
  assert.equal(new Set(days).size, 4);
  assert.ok(days.every((w) => w !== 'confident'));
  // Same day, same word (stable within the day).
  assert.equal(wordOfDayFor(vocab, 'A1', [], '2026-12-24')?.word,
    wordOfDayFor(vocab, 'A1', [], '2026-12-24')?.word);
});

test('saved word does not pin word of day', () => {
  const picked = wordOfDayFor(vocab, 'A1', ['v-bill'], '2026-12-21');
  assert.notEqual(picked?.id, 'v-bill');
});

test('review cycles saved words with wraparound', () => {
  assert.equal(nextSavedWordId(['a', 'b', 'c'], 'a'), 'b');
  assert.equal(nextSavedWordId(['a', 'b', 'c'], 'c'), 'a');
  assert.equal(nextSavedWordId(['a', 'b'], 'not-saved'), 'a');
  assert.equal(nextSavedWordId([], 'a'), undefined);
});

test('detail resets translation and toasts after server confirm', () => {
  const screen = readFileSync(path.join(MOBILE, 'src/screens/homeLearn.tsx'), 'utf8');
  assert.ok(screen.includes('useEffect(() => { setShowTranslation(false); }, [vocabularyId]);'));
  assert.ok(screen.includes("saved ? 'Saved for review' : `${v.level} word`"));
  assert.ok(screen.includes('Review next saved word'));
  assert.ok(screen.includes("name: 'Pronunciation', phrase: saySentence"));
  const ctx = readFileSync(path.join(MOBILE, 'src/state/AppContext.tsx'), 'utf8');
  assert.ok(ctx.includes('vocabToggleChain'));
});
