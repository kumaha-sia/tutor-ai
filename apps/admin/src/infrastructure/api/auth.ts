import { api } from "./client";
import type { AuthSession, Me } from "../../domain/types";

export const authApi = {
  login: (email: string, password: string) =>
    api<AuthSession>("/v1/auth/login", {
      method: "POST",
      noAuth: true,
      body: { email, password, deviceName: "LERIVO Admin Web", platform: "web" },
    }),
  logout: () => api<unknown>("/v1/auth/logout", { method: "POST" }),
  me: () => api<Me>("/v1/me"),
};
