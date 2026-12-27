/* Pesan error MFA Bahasa Indonesia dari kode error server.
   Duck-typing bentuk ApiError (status/code/details) agar modul ini
   bisa dites node --test tanpa mengimpor client (window). */
import { errMessage, fmtDateTime } from "../../shared/lib/format.ts";

export type MfaErrorContext =
  | "enroll"
  | "enroll-confirm"
  | "verify"
  | "disable"
  | "recovery";

interface ApiErrorLike {
  status?: unknown;
  code?: unknown;
  details?: Record<string, unknown>;
}

function asApiError(err: unknown): ApiErrorLike {
  return err && typeof err === "object" ? (err as ApiErrorLike) : {};
}

/** Waktu kunci dari error 429 MFA_LOCKED (details.lockedUntil). */
export function lockedUntilOf(err: unknown): string | null {
  const v = asApiError(err).details?.lockedUntil;
  return typeof v === "string" && v ? v : null;
}

export function mfaErrorMessage(err: unknown, context: MfaErrorContext): string {
  const { status, code } = asApiError(err);
  if (code === "MFA_LOCKED" || status === 429) {
    const until = lockedUntilOf(err);
    return until
      ? `Terlalu banyak kode salah. MFA terkunci sampai ${fmtDateTime(until)} — coba lagi sesudah itu.`
      : "Terlalu banyak kode salah. MFA terkunci sementara — coba lagi beberapa menit lagi.";
  }
  if (code === "INVALID_MFA_CODE") {
    return context === "disable" || context === "recovery"
      ? "Kode MFA salah atau sudah kedaluwarsa. Periksa aplikasi autentikator, lalu coba kode terbaru."
      : "Kode salah atau sudah kedaluwarsa. Periksa aplikasi autentikator, lalu coba kode terbaru.";
  }
  if (code === "INVALID_CREDENTIALS") return "Kata sandi salah.";
  if (code === "MFA_REQUIRED") {
    return "Sesi ini belum terverifikasi MFA. Masukkan kode MFA untuk melanjutkan.";
  }
  if (status === 409) {
    return "MFA sudah aktif untuk akun ini. Tutup dialog ini dan muat ulang status Keamanan.";
  }
  if (status === 422) {
    if (context === "enroll-confirm") {
      return "Pendaftaran MFA sudah kedaluwarsa. Masukkan kata sandi lagi untuk membuat secret baru.";
    }
    return "MFA belum aktif untuk akun ini. Muat ulang status Keamanan, lalu coba lagi.";
  }
  return errMessage(err);
}
