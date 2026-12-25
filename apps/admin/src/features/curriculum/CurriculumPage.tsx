import { useState } from "react";
import { shortHash, summarize } from "../../domain/curriculum";
import { Icon } from "../../shared/components/Icon";
import { EmptyView, ErrorView, LoadingView, Modal } from "../../shared/components/ui";
import { fmtNum } from "../../shared/lib/format";
import { LevelCard } from "./components/LevelCard";
import { useCurriculum } from "./useCurriculum";

export function CurriculumPage() {
  const {
    dir, levels, loading, error, busy, resultByLevel, issuesFor,
    refresh, validate, importLevel,
  } = useCurriculum();
  // Simpan level saja; status konfirmasi selalu diambil segar dari
  // levels terakhir, bukan snapshot saat tombol diklik.
  const [confirmingLevel, setConfirmingLevel] = useState<string | null>(null);
  const confirming = levels.find((st) => st.level === confirmingLevel) ?? null;
  const summary = summarize(levels);
  const anyBusy = Object.keys(busy).length > 0;

  return (
    <>
      <div className="card-head">
        <div className="grow">
          <h2>Curriculum</h2>
          <p>
            Kurikulum CEFR A1–C1 dari file authoring tervalidasi. Validate memeriksa
            file; Import menerbitkannya ke katalog learner (idempoten, tercatat di
            audit log). Direktori file: <span className="mono">{dir || "—"}</span>
          </p>
        </div>
        <button
          type="button" className="btn" disabled={loading || anyBusy}
          onClick={() => void refresh()}
        >
          <Icon name="refresh" />
          <span>Muat ulang status</span>
        </button>
      </div>

      {loading && !levels.length ? (
        <LoadingView label="Memuat status kurikulum…" />
      ) : error && !levels.length ? (
        <ErrorView error={error} onRetry={() => void refresh()} />
      ) : !levels.length ? (
        <section className="card">
          <EmptyView
            title="Tidak ada status level"
            text="Server tidak mengembalikan level kurikulum apa pun."
          />
        </section>
      ) : (
        <>
          <div className="alert info" role="status">
            <span>
              {fmtNum(summary.inSync)} dari {fmtNum(summary.total)} level sinkron
              (file = impor terakhir) · {fmtNum(summary.valid)} file valid ·{" "}
              {fmtNum(summary.lessonsInDb)} lesson terbit terjangkau learner.
            </span>
          </div>
          <div className="level-grid">
            {levels.map((st) => (
              <LevelCard
                key={st.level}
                status={st}
                issues={issuesFor(st)}
                result={resultByLevel[st.level]}
                busyAction={busy[st.level]}
                onValidate={() => void validate(st.level)}
                onImport={() => setConfirmingLevel(st.level)}
              />
            ))}
          </div>
        </>
      )}

      {confirming ? (
        <Modal
          title={`Import kurikulum ${confirming.level}?`}
          bodyText={
            `File ${confirming.file.name ?? confirming.level} (hash ${shortHash(confirming.file.hash)}) ` +
            `diterbitkan ke katalog learner ` +
            `(${fmtNum(confirming.file.counts?.lessons ?? 0)} lesson, ` +
            `${fmtNum(confirming.file.counts?.assessmentQuestions ?? 0)} soal assessment). ` +
            "Konten lama level ini yang tidak ada lagi di file diarsipkan." +
            (confirming.level === "A1"
              ? " Course starter english-a1-foundations juga diarsipkan dari katalog learner."
              : "") +
            (confirming.file.valid
              ? ""
              : " Perhatian: status terakhir file ini tidak valid; server akan menolak impor.")
          }
          submitLabel={`Import ${confirming.level}`}
          onClose={() => setConfirmingLevel(null)}
          onSubmit={async () => {
            await importLevel(confirming.level);
          }}
        />
      ) : null}
    </>
  );
}
