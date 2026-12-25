import { useCallback, useEffect, useRef, useState } from "react";
import { issuesFromErrorDetails } from "../../domain/curriculum";
import type {
  CurriculumImportResult,
  CurriculumIssue,
  CurriculumLevelStatus,
} from "../../domain/types";
import { ApiError } from "../../infrastructure/api/client";
import { curriculumApi } from "../../infrastructure/api/curriculum";
import { useToast } from "../../shared/components/toast";
import { errMessage } from "../../shared/lib/format";

export interface LevelIssues {
  issues: CurriculumIssue[];
  total: number;
  source: "status" | "validate" | "import";
}

/** Status kurikulum + aksi validate/import per level. Semua nyata
 *  ke endpoint admin; setelah impor status dimuat ulang dari server
 *  (bukan ditebak di klien). */
export function useCurriculum() {
  const toast = useToast();
  const [dir, setDir] = useState("");
  const [levels, setLevels] = useState<CurriculumLevelStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState<Record<string, "validate" | "import">>({});
  const [issuesByLevel, setIssuesByLevel] = useState<Record<string, LevelIssues>>({});
  const [resultByLevel, setResultByLevel] = useState<
    Record<string, CurriculumImportResult>
  >({});
  const startedRef = useRef(false);

  const load = useCallback(async () => {
    if (!startedRef.current) {
      setLoading(true);
      setError(null);
    }
    try {
      const data = await curriculumApi.status();
      setDir(data.dir ?? "");
      setLevels(data.levels ?? []);
      startedRef.current = true;
    } catch (err) {
      if (!startedRef.current) setError(err);
      else toast(errMessage(err), "err");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setBusyFor = (level: string, action: "validate" | "import" | null) =>
    setBusy((prev) => {
      const next = { ...prev };
      if (action) next[level] = action;
      else delete next[level];
      return next;
    });

  const validate = useCallback(
    async (level: string) => {
      setBusyFor(level, "validate");
      try {
        const res = await curriculumApi.validate(level);
        setIssuesByLevel((prev) => ({
          ...prev,
          [level]: { issues: res.issues ?? [], total: (res.issues ?? []).length, source: "validate" },
        }));
        if (res.valid) toast(`File ${res.file} valid — siap diimpor.`, "ok");
        else toast(`File ${res.file} tidak valid: ${res.issues.length} issue.`, "err");
        await load();
      } catch (err) {
        toast(errMessage(err), "err");
        await load();
      } finally {
        setBusyFor(level, null);
      }
    },
    [load, toast],
  );

  const importLevel = useCallback(
    async (level: string) => {
      setBusyFor(level, "import");
      try {
        const res = await curriculumApi.importLevel(level);
        setResultByLevel((prev) => ({ ...prev, [level]: res }));
        setIssuesByLevel((prev) => {
          const next = { ...prev };
          delete next[level];
          return next;
        });
        toast(
          `Kurikulum ${level} terimpor: ${res.counts.lessons} lesson ke course ${res.courseSlug}.`,
          "ok",
        );
        await load();
      } catch (err) {
        // 422: tampilkan semua issue validator, bukan hanya pesan.
        const issues =
          err instanceof ApiError ? issuesFromErrorDetails(err.details) : [];
        if (issues.length) {
          setIssuesByLevel((prev) => ({
            ...prev,
            [level]: { issues, total: issues.length, source: "import" },
          }));
        }
        toast(errMessage(err), "err");
        await load();
        // Lempar ulang agar modal konfirmasi import tetap terbuka
        // saat impor gagal (tidak menutup seolah berhasil).
        throw err;
      } finally {
        setBusyFor(level, null);
      }
    },
    [load, toast],
  );

  /** Issue tampil: hasil aksi terakhir, else dari status (maks 50). */
  const issuesFor = useCallback(
    (st: CurriculumLevelStatus): LevelIssues => {
      const own = issuesByLevel[st.level];
      if (own) return own;
      return {
        issues: st.file.issues ?? [],
        total: st.file.issueCount ?? (st.file.issues ?? []).length,
        source: "status",
      };
    },
    [issuesByLevel],
  );

  return {
    dir,
    levels,
    loading,
    error,
    busy,
    resultByLevel,
    issuesFor,
    refresh: load,
    validate,
    importLevel,
  };
}
