/* Layar verifikasi MFA sesudah login/boot bila MFA aktif dan sesi
   belum terverifikasi (juga tujuan handler 403 MFA_REQUIRED).
   Panel tidak dirender sama sekali sebelum kode diterima server. */
import { useEffect, useState, type FormEvent } from "react";
import { normalizeMfaCode } from "../../domain/mfa";
import { mfaApi } from "../../infrastructure/api/mfa";
import type { Me } from "../../domain/types";
import { Icon, Logo } from "../../shared/components/Icon";
import { fmtDateTime } from "../../shared/lib/format";
import { MfaCodeField } from "./components/MfaCodeField";
import { lockedUntilOf, mfaErrorMessage } from "./mfaErrors";

export function MfaVerifyPage({
  me, onVerify, onLogout,
}: {
  me: Me | null;
  onVerify: (code: string) => Promise<void>;
  onLogout: () => void;
}) {
  const [mode, setMode] = useState<"totp" | "recovery">("totp");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [lockedUntil, setLockedUntil] = useState<string | null>(null);
  const [, setTick] = useState(0);

  const locked =
    lockedUntil !== null && new Date(lockedUntil).getTime() > Date.now();

  /* Status bebas gate MFA: tampilkan kunci yang sudah berjalan
     sejak layar dibuka, bukan sesudah percobaan pertama. */
  useEffect(() => {
    let alive = true;
    mfaApi
      .status()
      .then((st) => {
        if (alive && st.lockedUntil) setLockedUntil(st.lockedUntil);
      })
      .catch(() => { /* layar kode tetap bisa dicoba */ });
    return () => {
      alive = false;
    };
  }, []);

  /* Hitung mundur kunci: tombol hidup lagi sendiri saat lewat. */
  useEffect(() => {
    if (!locked) return;
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [locked]);

  const switchMode = (next: "totp" | "recovery") => {
    setMode(next);
    setCode("");
    setError("");
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const clean = normalizeMfaCode(code);
    if (mode === "totp" && clean.length !== 6) {
      setError("Masukkan kode 6 digit dari aplikasi autentikator.");
      return;
    }
    if (mode === "recovery" && clean.replace(/-/g, "").length !== 16) {
      setError("Masukkan kode pemulihan lengkap (16 karakter).");
      return;
    }
    setError("");
    setBusy(true);
    try {
      await onVerify(clean);
      /* Sukses: fase berubah ke panel, komponen ini lepas. */
    } catch (err) {
      const until = lockedUntilOf(err);
      if (until) setLockedUntil(until);
      setError(mfaErrorMessage(err, "verify"));
      setCode("");
      setBusy(false);
    }
  };

  return (
    <div className="login-wrap">
      <div className="card login-card">
        <Logo />
        <h1>
          <span className="mfa-title-icon"><Icon name="shield" /></span>
          Verifikasi MFA
        </h1>
        <p className="muted">
          Akun {me?.email ? <b>{me.email}</b> : "admin ini"} dilindungi
          autentikasi dua faktor. Masukkan kode untuk membuka panel admin.
        </p>
        {locked ? (
          <div className="alert error" role="alert" style={{ marginTop: 16 }}>
            Terlalu banyak kode salah. MFA terkunci sampai{" "}
            {fmtDateTime(lockedUntil)} — tunggu sampai waktu itu, lalu coba lagi.
          </div>
        ) : error ? (
          <div className="alert error" role="alert" style={{ marginTop: 16 }}>
            {error}
          </div>
        ) : null}
        <form className="login-form" noValidate onSubmit={submit}>
          <MfaCodeField
            mode={mode} value={code} onChange={setCode}
            autoFocus disabled={busy || locked}
          />
          <button type="submit" className="btn btn-primary" disabled={busy || locked}>
            {busy ? "Memeriksa…" : locked ? "Terkunci sementara" : "Verifikasi & masuk"}
          </button>
        </form>
        <div className="mfa-verify-foot">
          {mode === "totp" ? (
            <button type="button" className="btn btn-ghost btn-sm"
              onClick={() => switchMode("recovery")}>
              Pakai kode pemulihan
            </button>
          ) : (
            <button type="button" className="btn btn-ghost btn-sm"
              onClick={() => switchMode("totp")}>
              Pakai kode aplikasi autentikator
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-sm" onClick={onLogout}>
            <Icon name="logout" />
            <span>Keluar</span>
          </button>
        </div>
      </div>
    </div>
  );
}
