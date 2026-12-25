/* Model murni status kurikulum per level (tanpa fetch/DOM):
   menurunkan keadaan tampil dari kontrak status API. */
import type {
  CurriculumIssue,
  CurriculumLevelStatus,
} from "./types";

export type CurriculumLevelState =
  | "missing"
  | "invalid"
  | "not-imported"
  | "out-of-sync"
  | "in-sync";

export function levelState(st: CurriculumLevelStatus): CurriculumLevelState {
  if (!st.file.exists) return "missing";
  if (!st.file.valid) return "invalid";
  if (!st.lastImport) return "not-imported";
  return st.inSync ? "in-sync" : "out-of-sync";
}

export const LEVEL_STATE_META: Record<
  CurriculumLevelState,
  { label: string; badge: string }
> = {
  missing: { label: "File tidak ada", badge: "bad" },
  invalid: { label: "File tidak valid", badge: "bad" },
  "not-imported": { label: "Belum diimpor", badge: "warn" },
  "out-of-sync": { label: "File berubah sejak impor", badge: "warn" },
  "in-sync": { label: "Sinkron", badge: "ok" },
};

export interface CountRow {
  label: string;
  file: number | null;
  database: number;
}

/** Baris perbandingan isi file vs yang terjangkau learner di DB. */
export function countRows(st: CurriculumLevelStatus): CountRow[] {
  const f = st.file.counts;
  const d = st.database;
  // Modul tidak punya hitungan DB di kontrak status; jumlah modul
  // file ditampilkan di meta kartu, bukan dikarang di tabel ini.
  return [
    { label: "Lesson", file: f?.lessons ?? null, database: d.lessons },
    { label: "Soal lesson", file: f?.questions ?? null, database: d.questions },
    { label: "Vocabulary", file: f?.vocabulary ?? null, database: d.vocabulary },
    { label: "Pronunciation", file: f?.pronunciation ?? null, database: d.pronunciation },
    {
      label: "Soal assessment",
      file: f?.assessmentQuestions ?? null,
      database: d.assessmentQuestions,
    },
  ];
}

export const shortHash = (hash?: string): string =>
  hash ? hash.slice(0, 12) + "…" : "—";

export interface CurriculumSummary {
  inSync: number;
  valid: number;
  total: number;
  lessonsInDb: number;
}

export function summarize(levels: CurriculumLevelStatus[]): CurriculumSummary {
  return {
    inSync: levels.filter((l) => levelState(l) === "in-sync").length,
    valid: levels.filter((l) => l.file.exists && l.file.valid).length,
    total: levels.length,
    lessonsInDb: levels.reduce((n, l) => n + l.database.lessons, 0),
  };
}

/** Issue dari error impor 422 (details.issues), toleran bentuk lain. */
export function issuesFromErrorDetails(details: unknown): CurriculumIssue[] {
  if (!details || typeof details !== "object") return [];
  const raw = (details as Record<string, unknown>).issues;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const rec = item as Record<string, unknown>;
    if (typeof rec.path !== "string" || typeof rec.message !== "string") return [];
    return [{ path: rec.path, message: rec.message }];
  });
}
