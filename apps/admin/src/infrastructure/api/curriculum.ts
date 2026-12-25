import { api } from "./client";
import type {
  CurriculumImportResult,
  CurriculumStatusResponse,
  CurriculumValidateResponse,
} from "../../domain/types";

/* Endpoint admin kurikulum (docs/bmad/43): status file vs DB per
   level, validate, import idempoten. Kunci jawaban tidak pernah
   keluar dari API ini — hanya hitungan, hash, dan issue. */
export const curriculumApi = {
  status: () => api<CurriculumStatusResponse>("/v1/admin/curriculum/status"),
  validate: (level: string) =>
    api<CurriculumValidateResponse>(
      `/v1/admin/curriculum/${encodeURIComponent(level)}/validate`,
      { method: "POST" },
    ),
  importLevel: (level: string) =>
    api<CurriculumImportResult>(
      `/v1/admin/curriculum/${encodeURIComponent(level)}/import`,
      { method: "POST" },
    ),
};
