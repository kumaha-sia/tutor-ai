/* Logika sesi admin: boot-check, login + verifikasi role, logout,
   dan gerbang MFA (fase "mfa": sesi valid tapi belum terverifikasi
   kode TOTP/pemulihan, panel belum boleh dibuka).
   Komponen halaman hanya menerima props/state dari hook ini. */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError, clearTokens, hasAccessToken, setMfaRequiredHandler,
  setSessionExpiredHandler, storeTokens,
} from "../../infrastructure/api/client";
import { authApi } from "../../infrastructure/api/auth";
import { mfaApi } from "../../infrastructure/api/mfa";
import { needsMfaVerification } from "../../domain/mfa";
import type { Me } from "../../domain/types";
import { errMessage } from "../../shared/lib/format";

export type AuthPhase = "checking" | "login" | "mfa" | "ready";

export function useAuth() {
  const [phase, setPhase] = useState<AuthPhase>("checking");
  const [me, setMe] = useState<Me | null>(null);
  const [loginNotice, setLoginNotice] = useState("");
  const booted = useRef(false);
  const phaseRef = useRef<AuthPhase>("checking");
  phaseRef.current = phase;

  const toLogin = useCallback((notice: string) => {
    setMe(null);
    setLoginNotice(notice);
    setPhase("login");
  }, []);

  /* Terapkan profil /v1/me: panel hanya dibuka bila MFA tidak
     menghalangi sesi ini; selain itu layar kode dulu. */
  const applyMe = useCallback((current: Me) => {
    setMe(current);
    setPhase(needsMfaVerification(current) ? "mfa" : "ready");
  }, []);

  /* 401 yang gagal di-refresh di mana pun -> kembali ke login.
     403 MFA_REQUIRED dari endpoint admin mana pun -> layar kode
     (sesi tidak dibuang; cukup verifikasi ulang). */
  useEffect(() => {
    setSessionExpiredHandler(() =>
      toLogin("Sesi berakhir atau token kedaluwarsa. Silakan masuk lagi."),
    );
    setMfaRequiredHandler(() => {
      if (phaseRef.current === "login" || phaseRef.current === "checking") return;
      setMe((prev) =>
        prev
          ? { ...prev, mfaEnabled: true, mfaRequired: true, mfaSessionVerified: false }
          : prev,
      );
      setPhase("mfa");
    });
    return () => {
      setSessionExpiredHandler(null);
      setMfaRequiredHandler(null);
    };
  }, [toLogin]);

  /* Boot: token tersimpan diverifikasi ulang ke /v1/me. */
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    if (!hasAccessToken()) {
      setPhase("login");
      return;
    }
    void (async () => {
      try {
        const current = await authApi.me();
        if (current?.role !== "admin") {
          try { await authApi.logout(); } catch { /* abaikan */ }
          clearTokens();
          toLogin("Akun tersimpan bukan admin, jadi sesi dibuang. Masuk dengan akun admin.");
          return;
        }
        applyMe(current);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return; // handler sesi sudah ke login
        clearTokens();
        toLogin(errMessage(err) || "Gagal memeriksa sesi.");
      }
    })();
  }, [applyMe, toLogin]);

  /** Login + role check. Non-admin: sesi dicabut di server, token dibuang.
   *  Admin dengan MFA aktif: lanjut ke layar kode, bukan panel. */
  const login = useCallback(async (email: string, password: string) => {
    const sess = await authApi.login(email, password);
    if (!sess?.accessToken) throw new Error("Respons login tidak berisi accessToken.");
    storeTokens(sess);
    const current = await authApi.me();
    if (current?.role !== "admin") {
      try { await authApi.logout(); } catch { /* tetap buang token */ }
      clearTokens();
      throw new Error(
        `Akun ${email} bukan admin (role: ${current?.role || "tidak diketahui"}), jadi tidak bisa membuka panel admin.`,
      );
    }
    setLoginNotice("");
    applyMe(current);
  }, [applyMe]);

  /** Ambil ulang /v1/me (setelah MFA diaktifkan/dimatikan di halaman
   *  Keamanan, atau sesudah verifikasi) dan samakan fase dengannya.
   *  Kegagalan jaringan tidak mengubah fase yang sedang berjalan. */
  const refreshMe = useCallback(async (): Promise<Me | null> => {
    try {
      const current = await authApi.me();
      if (current?.role === "admin") {
        applyMe(current);
        return current;
      }
    } catch {
      /* fase saat ini dipertahankan; 401/403 sudah ditangani handler */
    }
    return null;
  }, [applyMe]);

  /** Verifikasi kode MFA sesi ini. 422 = MFA ternyata sudah tidak
   *  aktif (dimatikan dari sesi lain): segarkan profil dan lanjut. */
  const verifyMfa = useCallback(async (code: string) => {
    try {
      await mfaApi.verify(code);
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) {
        const current = await refreshMe();
        if (current && !needsMfaVerification(current)) return;
      }
      throw err;
    }
    try {
      const current = await authApi.me();
      if (current?.role === "admin") {
        applyMe(current);
        return;
      }
      throw new Error("Profil bukan admin.");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) throw err;
      /* Verify sudah sukses di server; profil gagal diambil ulang
         bukan alasan menahan admin di layar kode. */
      setMe((prev) =>
        prev
          ? { ...prev, mfaEnabled: true, mfaRequired: false, mfaSessionVerified: true }
          : prev,
      );
      setPhase("ready");
    }
  }, [applyMe, refreshMe]);

  const logout = useCallback(async () => {
    try { await authApi.logout(); } catch { /* token tetap dibuang di bawah */ }
    clearTokens();
    history.replaceState(null, "", location.pathname + location.search);
    toLogin("Sudah keluar. Sampai jumpa.");
  }, [toLogin]);

  return { phase, me, loginNotice, login, logout, toLogin, verifyMfa, refreshMe };
}
