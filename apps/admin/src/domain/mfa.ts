/* Model murni MFA admin: keputusan layar verifikasi dan format
   tampilan secret/kode pemulihan. Tanpa fetch/DOM agar bisa dites
   node --test seperti model lain. */

/** Field MFA dari login/me; semua opsional (backend lama tidak
 *  mengirimnya -> tidak ada layar verifikasi). */
export interface MfaSessionFields {
  mfaEnabled?: boolean;
  mfaRequired?: boolean;
  mfaSessionVerified?: boolean;
}

/**
 * Sesi ini harus melewati layar kode MFA dulu sebelum panel dibuka:
 * MFA aktif untuk admin ini dan sesi belum terverifikasi. Server
 * menghitung mfaRequired = enabled && !verified; salah satu sinyal
 * cukup, dan field verified yang absen saat enabled dianggap belum
 * terverifikasi (aman: server tetap menolak 403 MFA_REQUIRED).
 */
export function needsMfaVerification(me: MfaSessionFields | null | undefined): boolean {
  if (!me) return false;
  if (me.mfaRequired === true) return true;
  return me.mfaEnabled === true && me.mfaSessionVerified !== true;
}

/** Secret base32 dikelompokkan 4-4 agar mudah diketik manual. */
export function groupSecret(secret: string): string {
  const clean = secret.replace(/\s+/g, "").toUpperCase();
  return clean.replace(/(.{4})(?=.)/g, "$1 ");
}

/** Kode dari input: buang spasi; tanda hubung kode pemulihan
 *  dipertahankan (server menormalisasi sendiri). */
export function normalizeMfaCode(code: string): string {
  return code.replace(/\s+/g, "").trim();
}

/** Isi file unduhan kode pemulihan (sekali tampil, jadi file harus
 *  menjelaskan dirinya sendiri). */
export function recoveryCodesFileText(codes: string[], generatedAt: Date): string {
  const when = generatedAt.toLocaleString("id-ID", {
    day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
  return [
    "Kode pemulihan MFA Admin LERIVO",
    `Dibuat: ${when}`,
    "",
    "Simpan file ini di tempat aman. Setiap kode hanya bisa dipakai sekali",
    "untuk masuk bila aplikasi autentikator tidak tersedia. Kode lama",
    "tidak berlaku lagi setelah kode baru dibuat.",
    "",
    ...codes,
    "",
  ].join("\n");
}
