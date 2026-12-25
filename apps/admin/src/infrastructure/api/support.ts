import { api } from "./client";
import type { SupportResponse } from "../../domain/types";

export const supportApi = {
  list: (cursor: string) => {
    const params = new URLSearchParams({ limit: "50" });
    if (cursor) params.set("cursor", cursor);
    return api<SupportResponse>("/v1/admin/support/messages?" + params.toString());
  },
};
