import { api } from "./client";
import type { Overview } from "../../domain/types";

export const overviewApi = {
  get: (days: number) => api<Overview>(`/v1/admin/overview?days=${days}`),
};
