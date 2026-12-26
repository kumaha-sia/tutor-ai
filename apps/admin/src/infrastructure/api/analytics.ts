import { api } from "./client";
import type { AnalyticsResponse } from "../../domain/types";

export const analyticsApi = {
  get: (days: number) => api<AnalyticsResponse>(`/v1/admin/analytics?days=${days}`),
};
