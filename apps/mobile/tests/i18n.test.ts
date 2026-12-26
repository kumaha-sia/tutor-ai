// Full learner i18n (docs/bmad/53): catalog parity/completeness,
// interpolation, locale formatting, bilingual error copy, source audit
// (every referenced key exists; no hardcoded display sentences left in
// screens/components outside the documented material/dev whitelist),
// and language-preference persistence wiring.
// Run: npm run test:i18n
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  formatNumber, getCurrentLanguage, localeTag, setCurrentLanguage,
  strings, t, tPhrase, translate,
} from '../src/i18n/strings';
import { formatDate, formatDurationMinutes } from '../src/domain/format';
import { errorMessage, fieldErrors } from '../src/data/errorCopy';
import { RepositoryError } from '../src/data/repository';

const MOBILE = [path.join(__dirname, '../..'), path.join(__dirname, '../../apps/mobile'), path.join(__dirname, '../../../apps/mobile')]
  .find((d) => fs.existsSync(path.join(d, 'App.tsx'))) ?? path.join(__dirname, '../..');
const read = (rel: string) => fs.readFileSync(path.join(MOBILE, rel), 'utf8');

/** EN=ID is only allowed for brand/level/unit tokens and material. */
const IDENTICAL_OK = new Set([
  'xP', 'xP05CE', 'tOTALXP', 'eN', 'sep', 'nov', 'xPB91F', 'est', 'offline',
  'online', 'avatar', 'presentPerfectVsPastSimple', 'format', 'pRO', 'dELETE',
  'pro', 'leriTutor', 'appearanceLevel', 'homeLevelEyebrow',
  'homeLevelEyebrowPlain', 'assessmentLevelHeadline', 'assessmentTypeHeadline',
  'phraseAudio', 'phraseVideo', 'phraseFilter',
]);

test('catalog parity: ID has exactly the EN keys, none empty', () => {
  const enKeys = Object.keys(strings.en).sort();
  const idKeys = Object.keys(strings.id).sort();
  assert.deepEqual(idKeys, enKeys);
  assert.ok(enKeys.length >= 1900, `expected full catalog, got ${enKeys.length}`);
  for (const key of enKeys as (keyof typeof strings.en)[]) {
    assert.ok(strings.en[key].trim().length > 0, `empty EN ${key}`);
    assert.ok(strings.id[key].trim().length > 0, `empty ID ${key}`);
  }
});

test('no untranslated copy: ID differs from EN outside the whitelist', () => {
  const untranslated = (Object.keys(strings.en) as (keyof typeof strings.en)[])
    .filter((key) => strings.id[key] === strings.en[key] && !IDENTICAL_OK.has(key));
  assert.deepEqual(untranslated, []);
});

test('placeholders: ID never invents a slot EN does not have', () => {
  const slots = (s: string) => new Set(s.match(/\{v\d+\}/g) ?? []);
  for (const key of Object.keys(strings.en) as (keyof typeof strings.en)[]) {
    for (const slot of slots(strings.id[key])) {
      assert.ok(slots(strings.en[key]).has(slot), `${key} ID slot ${slot} not in EN`);
    }
  }
});

test('translate interpolates and t() follows the current language', () => {
  try {
    assert.equal(translate('en', 'questionOf', { v0: 2, v1: 5 }), 'Question 2 of 5');
    assert.equal(translate('id', 'questionOf', { v0: 2, v1: 5 }), 'Soal 2 dari 5');
    setCurrentLanguage('id');
    assert.equal(getCurrentLanguage(), 'id');
    assert.equal(t('getStarted'), 'Mulai');
    setCurrentLanguage('en');
    assert.equal(t('getStarted'), 'Get started');
  } finally {
    setCurrentLanguage('en');
  }
});

test('tPhrase translates stored English labels, passes unknown through', () => {
  try {
    setCurrentLanguage('id');
    assert.equal(tPhrase('Daily life'), 'Kehidupan sehari-hari');
    assert.equal(tPhrase('Inaccurate correction'), 'Koreksi tidak akurat');
    assert.equal(tPhrase('Some server label'), 'Some server label');
    setCurrentLanguage('en');
    assert.equal(tPhrase('Daily life'), 'Daily life');
  } finally {
    setCurrentLanguage('en');
  }
});

test('date/number/duration formatting follows the app language', () => {
  try {
    assert.equal(localeTag('id'), 'id-ID');
    assert.equal(localeTag('en'), 'en-GB');
    assert.equal(formatNumber(1234567, 'en'), '1,234,567');
    assert.equal(formatNumber(1234567, 'id'), '1.234.567');
    setCurrentLanguage('en');
    assert.equal(formatDate('2026-12-24'), '24 Dec 2026');
    assert.equal(formatDurationMinutes(90), '1 h 30 min');
    setCurrentLanguage('id');
    assert.equal(formatDate('2026-12-24'), '24 Des 2026');
    assert.equal(formatDurationMinutes(90), '1 j 30 mnt');
  } finally {
    setCurrentLanguage('en');
  }
});

test('server error copy is bilingual', () => {
  const err = (code: string) => new RepositoryError(code, 'server', { status: 400 });
  try {
    setCurrentLanguage('en');
    assert.match(errorMessage(err('INVALID_CREDENTIALS')), /Email or password is incorrect/);
    setCurrentLanguage('id');
    assert.match(errorMessage(err('INVALID_CREDENTIALS')), /Email atau kata sandi salah/);
    assert.match(errorMessage(err('NETWORK_OFFLINE')), /Tidak dapat mencapai server LERIVO/);
    const fields = fieldErrors(new RepositoryError('VALIDATION_ERROR', 'x', {
      status: 422, details: { fields: { email: 'email harus valid' } },
    }));
    assert.equal(fields.email, 'Masukkan alamat email yang valid.');
  } finally {
    setCurrentLanguage('en');
  }
});

test('every t() key referenced in source exists; every screen uses t()', () => {
  const files = [
    'App.tsx',
    ...fs.readdirSync(path.join(MOBILE, 'src/screens')).map((f) => `src/screens/${f}`),
    ...fs.readdirSync(path.join(MOBILE, 'src/components')).map((f) => `src/components/${f}`),
    'src/state/AppContext.tsx', 'src/data/errorCopy.ts', 'src/data/voiceLive.ts',
    'src/data/httpClient.ts', 'src/data/api.ts', 'src/domain/format.ts',
  ];
  const known = new Set(Object.keys(strings.en));
  for (const rel of files) {
    const src = read(rel);
    for (const m of src.matchAll(/\bt\('([A-Za-z0-9]+)'/g)) {
      assert.ok(known.has(m[1]), `${rel} references missing key ${m[1]}`);
    }
    if (rel.startsWith('src/screens/') && rel.endsWith('.tsx')) {
      assert.ok(src.includes("t('"), `${rel} does not use t()`);
    }
  }
});

test('no hardcoded display sentences left in screens/components', () => {
  // Documented exceptions: learning material (tutor starter prompts,
  // demo conversation turn, example sentence), server-sent report
  // prefix, module constants rendered through tPhrase, dev errors.
  const allowed = [
    'Could you help me say that more naturally?',
    'Can you ask me a question about my day?',
    'Please correct me gently when I make a mistake.',
    'Great job! Try saying it once more, a little slower.',
    'I would like a coffee with oat milk, please.',
    'Report a content issue',
    'Report AI feedback',
    'Prices are real — checkout opens a secure Midtrans page (QRIS, e-wallet, virtual account or card).',
    'Preview prices — no payment is taken here.',
    'Leri the penguin',
    'Café table with latte art',
  ];
  const files = [
    ...fs.readdirSync(path.join(MOBILE, 'src/screens')).map((f) => `src/screens/${f}`),
    ...fs.readdirSync(path.join(MOBILE, 'src/components')).map((f) => `src/components/${f}`),
  ];
  const sentence = /'([A-Z][A-Za-z]+ [a-z]+ [a-z]+[^']*)'|"([A-Z][A-Za-z]+ [a-z]+ [a-z]+[^"]*)"/g;
  for (const rel of files) {
    const src = read(rel).replace(/\/\*[\s\S]*?\*\//g, '');
    for (const line of src.split('\n')) {
      if (line.trim().startsWith('//')) continue;
      for (const m of line.matchAll(sentence)) {
        const text = m[1] ?? m[2];
        if (allowed.some((a) => text.includes(a))) continue;
        assert.fail(`${rel}: hardcoded display copy: ${text}`);
      }
    }
  }
});

test('language preference persists locally and to the server', () => {
  const ctx = read('src/state/AppContext.tsx');
  // local draft restored before first render + applied to t();
  // doc 75: with no saved choice the device locale is the default,
  // and the resolved language is applied either way
  assert.match(ctx, /readDraftSync\(appLanguageKey\)/);
  assert.match(ctx, /savedLang === 'id' \|\| savedLang === 'en'/);
  assert.match(ctx, /setCurrentLanguage\(initialLang\)/);
  assert.match(ctx, /deviceLanguageSync\(\)/);
  // server preference from bootstrap wins and is cached locally
  assert.match(ctx, /data\.preferences\.accessibility\?\.appLanguage/);
  assert.match(ctx, /setCurrentLanguage\(bootLang\)/);
  // toggle: local write + queued server preference
  assert.match(ctx, /writeDraft\(appLanguageKey, p\.appLanguage\)/);
  assert.match(ctx, /queuePrefs\(\{ accessibility: p \}\)/);
  // toggle UI exists pre-login (Welcome) and in settings
  assert.match(read('src/screens/onboarding.tsx'), /setAccessibility\(\{ appLanguage: 'id' \}\)/);
  assert.match(read('src/screens/progressProfile.tsx'), /setAccessibility\(\{ appLanguage: 'id' \}\)/);
  // server requests carry the language so server copy can localize
  assert.match(read('src/data/httpClient.ts'), /'Accept-Language': appLanguage/);
});
