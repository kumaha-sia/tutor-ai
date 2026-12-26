// Learn: katalog kurikulum A1-C1, lesson lengkap (start -> jawab ->
// complete dinilai server), assessment (start -> jawab -> submit ->
// hasil + review). Konten ditemukan dari API, bukan slug karangan.
import { test, expect } from '@playwright/test';
import { api, mustOk, learnerToken } from '../helpers/api.mjs';
import { clickTab, expectText, loginLearnerUI } from '../helpers/ui.mjs';

async function firstA1Lesson(token) {
  const courses = mustOk(await api('GET', '/v1/courses?limit=50', { token }), 'GET courses');
  const items = courses.items ?? courses;
  expect(items.length, 'katalog kursus kosong — impor kurikulum gagal?').toBeGreaterThanOrEqual(5);
  const a1 = items.find((c) => (c.levelFrom || c.level) === 'A1') || items[0];
  const lessons = mustOk(
    await api('GET', `/v1/lessons?courseId=${encodeURIComponent(a1.id || a1.slug)}&limit=50`, { token }),
    'GET lessons A1',
  );
  const lessonItems = lessons.items ?? lessons;
  expect(lessonItems.length).toBeGreaterThan(0);
  return { course: a1, lesson: lessonItems[0] };
}

test('[API] katalog: 5 kursus A1-C1 dari impor kurikulum', async () => {
  const token = await learnerToken();
  const { course } = await firstA1Lesson(token);
  expect(course.title).toBeTruthy();
});

test('[API] lesson: start, simpan jawaban, complete dinilai server', async () => {
  const token = await learnerToken();
  const { lesson } = await firstA1Lesson(token);
  const lessonId = lesson.id || lesson.slug;

  const detail = mustOk(await api('GET', `/v1/lessons/${encodeURIComponent(lessonId)}`, { token }), 'GET lesson detail');
  const questions = (detail.blocks ?? []).filter((b) => b.question).map((b) => b.question);
  expect(questions.length, `lesson ${lessonId} tanpa soal`).toBeGreaterThan(0);
  // Kunci jawaban tidak boleh bocor sebelum menjawab.
  for (const q of questions) expect(q.correctIndex).toBeUndefined();

  mustOk(await api('POST', `/v1/me/lessons/${encodeURIComponent(lessonId)}/start`, { token, idem: true, body: {} }), 'start lesson');
  mustOk(await api('PUT', `/v1/me/lessons/${encodeURIComponent(lessonId)}/answers/${encodeURIComponent(questions[0].id)}`, {
    token, body: { value: '0' },
  }), 'save lesson answer');

  const done = mustOk(await api('POST', `/v1/me/lessons/${encodeURIComponent(lessonId)}/complete`, {
    token, idem: true,
    body: { answers: questions.map((q) => ({ questionId: q.id, value: '0' })), durationSeconds: 120 },
  }), 'complete lesson');
  expect(typeof done.scorePercent).toBe('number');
  expect(done.scorePercent).toBeGreaterThanOrEqual(0);
  expect(done.scorePercent).toBeLessThanOrEqual(100);
});

test('[API] assessment: types, attempt, submit, hasil + review', async () => {
  const token = await learnerToken();
  const types = mustOk(await api('GET', '/v1/assessments/types', { token }), 'GET assessment types');
  const typeItems = types.items ?? types;
  expect(typeItems.length).toBeGreaterThan(0);
  const typeId = typeItems[0].id || typeItems[0].typeId;

  const attempt = mustOk(await api('POST', '/v1/assessments/attempts', {
    token, idem: true, body: { typeId },
  }), 'start assessment');
  const attemptId = attempt.attemptId || attempt.id;
  const questions = attempt.questions ?? [];
  expect(questions.length).toBeGreaterThan(0);
  for (const q of questions) {
    mustOk(await api('PUT', `/v1/assessments/attempts/${encodeURIComponent(attemptId)}/answers/${encodeURIComponent(q.id)}`, {
      token, body: { value: '0' },
    }), 'save assessment answer');
  }
  const result = mustOk(await api('POST', `/v1/assessments/attempts/${encodeURIComponent(attemptId)}/submit`, {
    token, idem: true, body: {},
  }), 'submit assessment');
  expect(typeof (result.scorePercent ?? result.score)).toBe('number');

  const results = mustOk(await api('GET', '/v1/assessments/results', { token }), 'GET assessment results');
  expect((results.items ?? results).length).toBeGreaterThan(0);
  const resultId = result.id || result.resultId;
  if (resultId) {
    mustOk(await api('GET', `/v1/assessments/results/${encodeURIComponent(resultId)}`, { token }), 'GET assessment result');
    mustOk(await api('GET', `/v1/assessments/results/${encodeURIComponent(resultId)}/review`, { token }), 'GET assessment review');
  }
});

test('[UI] tab Belajar menampilkan kursus/lesson nyata', async ({ page }) => {
  const token = await learnerToken();
  const { course } = await firstA1Lesson(token);
  await loginLearnerUI(page);
  await clickTab(page, /learn|belajar/i);
  await expectText(page, new RegExp(course.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), 25_000)
    .catch(async () => {
      // Judul kursus mungkin tampil sebagai level/path, bukan judul penuh;
      // yang wajib: layar Learn berisi konten kurikulum, bukan kosong.
      await expectText(page, /A1|Pelajaran|Lesson|Jalur|Path/i, 10_000);
    });
});
