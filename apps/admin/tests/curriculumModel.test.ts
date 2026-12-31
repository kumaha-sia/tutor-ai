/* Tes model murni status kurikulum admin (docs/bmad/44).
   Jalankan: npm test (node --test, type-stripping Node >= 22.6). */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  countRows,
  issuesFromErrorDetails,
  levelState,
  summarize,
} from "../src/domain/curriculum.ts";
import type { CurriculumLevelStatus } from "../src/domain/types.ts";

function status(over: Partial<CurriculumLevelStatus> = {}): CurriculumLevelStatus {
  return {
    level: "A1",
    file: {
      exists: true, name: "a1.json", valid: true, issueCount: 0, issues: [],
      counts: { modules: 4, lessons: 12, questions: 60, vocabulary: 60, pronunciation: 20, assessmentQuestions: 20 },
      hash: "abc",
    },
    database: {
      courseSlugs: ["a1-foundations"], lessons: 12, questions: 60,
      vocabulary: 60, pronunciation: 20, assessmentTypeSlug: "level-a1",
      assessmentTypeReady: true, assessmentQuestions: 20,
    },
    lastImport: {
      sourceFile: "a1.json", contentHash: "abc", version: 1,
      counts: { modules: 4, lessons: 12, questions: 60, vocabulary: 60, pronunciation: 20, assessmentQuestions: 20 },
      importedAt: "2026-12-26T00:00:00Z",
    },
    inSync: true,
    ...over,
  };
}

test("keadaan level: sinkron / berubah / belum impor / invalid / hilang", () => {
  assert.equal(levelState(status()), "in-sync");
  assert.equal(levelState(status({ inSync: false })), "out-of-sync");
  assert.equal(levelState(status({ lastImport: null, inSync: false })), "not-imported");
  const invalid = status();
  invalid.file = { ...invalid.file, valid: false, issueCount: 2 };
  assert.equal(levelState(invalid), "invalid");
  const missing = status();
  missing.file = { exists: false, valid: false, issueCount: 0, issues: [] };
  assert.equal(levelState(missing), "missing");
});

test("baris hitungan file vs database apa adanya", () => {
  const rows = countRows(status());
  assert.deepEqual(rows.map((r) => [r.label, r.file, r.database]), [
    ["Pelajaran", 12, 12],
    ["Soal pelajaran", 60, 60],
    ["Kosakata", 60, 60],
    ["Pelafalan", 20, 20],
    ["Soal asesmen", 20, 20],
  ]);
  const missing = status();
  missing.file = { exists: false, valid: false, issueCount: 0, issues: [] };
  assert.equal(countRows(missing)[0]?.file, null);
});

test("ringkasan dan issue dari details error 422", () => {
  const b1 = status({ level: "B1", inSync: false });
  assert.deepEqual(summarize([status(), b1]), {
    inSync: 1, valid: 2, total: 2, lessonsInDb: 24,
  });
  assert.deepEqual(
    issuesFromErrorDetails({ issues: [{ path: "modules[0]", message: "kosong" }, { x: 1 }] }),
    [{ path: "modules[0]", message: "kosong" }],
  );
  assert.deepEqual(issuesFromErrorDetails(undefined), []);
  assert.deepEqual(issuesFromErrorDetails({ issues: "bukan array" }), []);
});
