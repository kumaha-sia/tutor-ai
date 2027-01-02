// Atribusi UTM first-touch (doc 84): landing menyimpan, learner
// mengirim saat register. First-touch tidak ditimpa kunjungan
// berikutnya; nilai kotor dibuang.
// Run: npm run test:attribution
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  attributionFromRecord,
  attributionFromSearch,
  resolveFirstTouch,
} from '../src/data/attributionCore';

test('UTM dari query landing terbaca utuh', () => {
  assert.deepEqual(
    attributionFromSearch('?utm_source=threads&utm_medium=social&utm_campaign=launch'),
    { utmSource: 'threads', utmMedium: 'social', utmCampaign: 'launch' },
  );
});

test('tanpa UTM -> null, bukan objek kosong karangan', () => {
  assert.equal(attributionFromSearch(''), null);
  assert.equal(attributionFromSearch('?foo=bar'), null);
});

test('nilai kotor (spasi, email, terlalu panjang) dibuang per field', () => {
  assert.deepEqual(
    attributionFromSearch('?utm_source=threads&utm_campaign=halo dunia'),
    { utmSource: 'threads' },
  );
  assert.equal(attributionFromRecord({ utmSource: 'a@b.com' }), null);
  assert.equal(attributionFromRecord({ utmSource: 'x'.repeat(101) }), null);
  assert.equal(attributionFromRecord('bukan objek'), null);
  assert.equal(attributionFromRecord(null), null);
});

test('first-touch menang atas UTM kunjungan berikutnya', () => {
  const stored = { utmSource: 'threads', utmCampaign: 'launch' };
  const later = { utmSource: 'instagram', utmCampaign: 'promo' };
  assert.deepEqual(resolveFirstTouch(stored, later), {
    attribution: stored,
    shouldStore: false,
  });
});

test('UTM pertama dari URL disimpan; tanpa keduanya kosong', () => {
  const fresh = { utmSource: 'threads' };
  assert.deepEqual(resolveFirstTouch(null, fresh), {
    attribution: fresh,
    shouldStore: true,
  });
  assert.deepEqual(resolveFirstTouch(null, null), {
    attribution: null,
    shouldStore: false,
  });
});
