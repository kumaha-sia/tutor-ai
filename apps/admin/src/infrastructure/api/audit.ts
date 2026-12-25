import { api } from "./client";
import type { AuditResponse } from "../../domain/types";

export const auditApi = {
  list: (cursor: string) => {
    const params = new URLSearchParams({ limit: "50" });
    if (cursor) params.set("cursor", cursor);
    return api<AuditResponse>("/v1/admin/audit-log?" + params.toString());
  },
};
