/* Logika sesi admin: boot-check, login + verifikasi role, logout.
   Komponen halaman hanya menerima props/state dari hook ini. */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError, clearTokens, hasAccessToken, setSessionExpiredHandler, storeTokens,
} from "../../infrastructure/api/client";
import { authApi } from "../../infrastructure/api/auth";
import type { Me } from "../../domain/types";
import { errMessage } from "../../shared/lib/format";

export type AuthPhase = "checking" | "login" | "ready";

export function useAuth() {
  const [phase, setPhase] = useState<AuthPhase>("checking");
  const [me, setMe] = useState<Me | null>(null);
  const [loginNotice, setLoginNotice] = useState("");
  const booted = useRef(false);

  const toLogin = useCallback((notice: string) => {
    setMe(null);
    setLoginNotice(notice);
    setPhase("login");
  }, []);

  /* 401 yang gagal di-refresh di mana pun -> kembali ke login. */
  useEffect(() => {
    setSessionExpiredHandler(() =>
      toLogin("Sesi berakhir atau token kedaluwarsa. Silakan masuk lagi."),
    );
    return () => setSessionExpiredHandler(null);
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
        setMe(current);
        setPhase("ready");
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return; // handler sesi sudah ke login
        clearTokens();
        toLogin(errMessage(err) || "Gagal memeriksa sesi.");
      }
    })();
  }, [toLogin]);

  /** Login + role check. Non-admin: sesi dicabut di server, token dibuang. */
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
    setMe(current);
    setLoginNotice("");
    setPhase("ready");
  }, []);

  const logout = useCallback(async () => {
    try { await authApi.logout(); } catch { /* token tetap dibuang di bawah */ }
    clearTokens();
    history.replaceState(null, "", location.pathname + location.search);
    toLogin("Sudah keluar. Sampai jumpa.");
  }, [toLogin]);

  return { phase, me, loginNotice, login, logout, toLogin };
}
