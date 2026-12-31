/* Kartu status satu level kurikulum: murni props, tanpa fetch. */
import {
  LEVEL_STATE_META,
  countRows,
  levelState,
  shortHash,
} from "../../../domain/curriculum";
import type {
  CurriculumImportResult,
  CurriculumLevelStatus,
} from "../../../domain/types";
import { fmtDateTime, fmtNum } from "../../../shared/lib/format";
import type { LevelIssues } from "../useCurriculum";

export function LevelCard({
  status,
  issues,
  result,
  busyAction,
  onValidate,
  onImport,
}: {
  status: CurriculumLevelStatus;
  issues: LevelIssues;
  result?: CurriculumImportResult | undefined;
  busyAction?: "validate" | "import" | undefined;
  onValidate: () => void;
  onImport: () => void;
}) {
  const st = status;
  const state = levelState(st);
  const meta = LEVEL_STATE_META[state];
  const busy = Boolean(busyAction);
  const canImport = st.file.exists && st.file.valid && !busy;
  return (
    <section className="card level-card" aria-label={`Kurikulum level ${st.level}`}>
      <div className="head">
        <div className="level-badge" aria-hidden="true">{st.level}</div>
        <div className="grow">
          <h3>Level {st.level}</h3>
          <p className="tiny mono">
            {st.file.exists
              ? `${st.file.name ?? ""} · hash ${shortHash(st.file.hash)}`
              : "tidak ada file level ini di direktori kurikulum"}
          </p>
        </div>
        <span className={"badge " + meta.badge}>{meta.label}</span>
      </div>

      <div className="table-scroll">
        <table className="count-table">
          <thead>
            <tr><th>Isi</th><th>File</th><th>Di database</th></tr>
          </thead>
          <tbody>
            {countRows(st).map((row) => (
              <tr key={row.label}>
                <td>{row.label}</td>
                <td>{row.file === null ? "—" : fmtNum(row.file)}</td>
                <td>{fmtNum(row.database)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <dl className="level-meta">
        <div>
          <dt>Modul di file</dt>
          <dd>{st.file.counts ? fmtNum(st.file.counts.modules) : "—"}</dd>
        </div>
        <div>
          <dt>Kursus terbit</dt>
          <dd className="mono">
            {st.database.courseSlugs.length ? st.database.courseSlugs.join(", ") : "—"}
          </dd>
        </div>
        <div>
          <dt>Asesmen</dt>
          <dd className="mono">
            {st.database.assessmentTypeSlug}
            {st.database.assessmentTypeReady ? " · siap" : " · belum ada"}
          </dd>
        </div>
        <div>
          <dt>Impor terakhir</dt>
          <dd>
            {st.lastImport
              ? `${fmtDateTime(st.lastImport.importedAt)} · ${st.lastImport.sourceFile} · versi ${st.lastImport.version} · hash ${shortHash(st.lastImport.contentHash)}`
              : "belum pernah"}
          </dd>
        </div>
      </dl>

      {issues.total > 0 ? (
        <div className="issue-box" role="alert">
          <b>
            {fmtNum(issues.total)} masalah validasi
            {issues.source === "import" ? " — impor ditolak, tidak ada yang ditulis" : ""}
            {issues.total > issues.issues.length
              ? ` (menampilkan ${issues.issues.length} pertama; jalankan Validasi untuk daftar penuh)`
              : ""}
          </b>
          <ul>
            {issues.issues.map((issue, i) => (
              <li key={issue.path + i}>
                <span className="mono">{issue.path}</span> — {issue.message}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {result ? (
        <div className="alert success level-result" role="status">
          <span>
            Impor terakhir dari halaman ini: {fmtNum(result.counts.modules)} modul,{" "}
            {fmtNum(result.counts.lessons)} pelajaran, {fmtNum(result.counts.questions)} soal,{" "}
            {fmtNum(result.counts.vocabulary)} kosakata, {fmtNum(result.counts.pronunciation)}{" "}
            pelafalan, {fmtNum(result.counts.assessmentQuestions)} soal asesmen ke{" "}
            <span className="mono">{result.courseSlug}</span>.
            {result.archivedSeedCourse
              ? ` Kursus starter diarsipkan (${fmtNum(result.archivedSeedLessons)} pelajaran) — katalog learner kini hanya kurikulum nyata.`
              : ""}
            {result.archivedLessons
              ? ` ${fmtNum(result.archivedLessons)} pelajaran lama diarsipkan.`
              : ""}
          </span>
        </div>
      ) : null}

      <div className="card-actions">
        <button
          type="button" className="btn" disabled={!st.file.exists || busy}
          onClick={onValidate}
        >
          {busyAction === "validate" ? "Memvalidasi…" : "Validasi"}
        </button>
        <button
          type="button" className="btn btn-primary" disabled={!canImport}
          onClick={onImport}
          title={
            !st.file.exists
              ? "Tidak ada file untuk level ini"
              : !st.file.valid
                ? "Perbaiki masalah validasi dulu"
                : undefined
          }
        >
          {busyAction === "import"
            ? "Mengimpor…"
            : state === "in-sync"
              ? "Impor ulang"
              : "Impor"}
        </button>
        <span className="spacer" />
        <span className="tiny">
          {state === "in-sync"
            ? "File sama persis dengan impor terakhir."
            : state === "out-of-sync"
              ? "Impor untuk menerbitkan perubahan file."
              : state === "not-imported"
                ? "File valid, belum masuk database."
                : ""}
        </span>
      </div>
    </section>
  );
}
