import { api } from "./client";
import type { AdminUser, GrantPlanResponse, RevokePlanResponse, UsersResponse } from "../../domain/types";

export const usersApi = {
  list: (q: string, plan: string, limit: number, offset: number) => {
    const params = new URLSearchParams({ q, plan, limit: String(limit), offset: String(offset) });
    return api<UsersResponse | AdminUser[]>("/v1/admin/users?" + params.toString());
  },
  grantPlan: (userId: string, until: string, reason: string) =>
    api<GrantPlanResponse>(`/v1/admin/users/${encodeURIComponent(userId)}/grant-plan`, {
      method: "POST",
      body: { planId: "premium", until, reason },
    }),
  revokePlan: (userId: string, reason: string) =>
    api<RevokePlanResponse>(`/v1/admin/users/${encodeURIComponent(userId)}/revoke-plan`, {
      method: "POST",
      body: { reason },
    }),
};
