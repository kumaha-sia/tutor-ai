import { api } from "./client";
import type {
  MfaConfirmResponse, MfaDisableResponse, MfaEnrollResponse,
  MfaRecoveryCodesResponse, MfaStatus, MfaVerifyResponse,
} from "../../domain/types";

/* MFA admin: GET status + POST verify bebas gate MFA_REQUIRED di
   server (supaya layar kode bisa bekerja); enroll/confirm/disable/
   recovery-codes ikut gate endpoint admin lain. Secret enroll dan
   recovery codes hanya tampil sekali pada respons ini. */
export const mfaApi = {
  status: () => api<MfaStatus>("/v1/admin/mfa"),
  enroll: (password: string) =>
    api<MfaEnrollResponse>("/v1/admin/mfa/enroll", {
      method: "POST",
      body: { password },
    }),
  confirmEnroll: (code: string) =>
    api<MfaConfirmResponse>("/v1/admin/mfa/enroll/confirm", {
      method: "POST",
      body: { code },
    }),
  verify: (code: string) =>
    api<MfaVerifyResponse>("/v1/admin/mfa/verify", {
      method: "POST",
      body: { code },
    }),
  disable: (password: string, code: string) =>
    api<MfaDisableResponse>("/v1/admin/mfa/disable", {
      method: "POST",
      body: { password, code },
    }),
  regenerateRecoveryCodes: (password: string, code: string) =>
    api<MfaRecoveryCodesResponse>("/v1/admin/mfa/recovery-codes", {
      method: "POST",
      body: { password, code },
    }),
};
