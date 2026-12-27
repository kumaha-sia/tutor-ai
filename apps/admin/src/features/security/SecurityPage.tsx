/* Halaman Keamanan: switch MFA admin (TOTP) on/off.
   ON  = modal kata sandi -> secret manual + tautan otpauth (tanpa QR:
         tidak ada library QR di deps dan API QR eksternal dilarang
         karena secret tidak boleh keluar) -> kode konfirmasi ->
         10 kode pemulihan sekali tampil, wajib centang tersimpan.
   OFF = modal kata sandi + kode. Regenerasi kode pemulihan sama.
   Status selalu dari server; switch tidak berubah sebelum server
   mengonfirmasi. */
import { useState } from "react";
import { groupSecret, normalizeMfaCode } from "../../domain/mfa";
import type { MfaEnrollResponse } from "../../domain/types";
import { mfaApi } from "../../infrastructure/api/mfa";
import { Icon } from "../../shared/components/Icon";
import { useToast } from "../../shared/components/toast";
import {
  ErrorView, Field, LoadingView, Modal,
} from "../../shared/components/ui";
import { fmtDateTime, fmtNum } from "../../shared/lib/format";
import { MfaCodeField } from "./components/MfaCodeField";
import { RecoveryCodesView } from "./components/RecoveryCodesView";
import { mfaErrorMessage } from "./mfaErrors";
import { useMfaStatus } from "./useMfaStatus";

type ModalKind = "enroll" | "disable" | "recovery" | null;
type EnrollStep = "password" | "secret" | "codes";
type CodeMode = "totp" | "recovery";

export function SecurityPage({
  onMfaStateChange,
}: {
  /** Segarkan profil /v1/me sesudah MFA aktif/nonaktif. */
  onMfaStateChange: () => Promise<unknown>;
}) {
  const toast = useToast();
  const { status, loading, error, reload } = useMfaStatus();
  const [modal, setModal] = useState<ModalKind>(null);
  const [enrollStep, setEnrollStep] = useState<EnrollStep>("password");
  const [recoveryStep, setRecoveryStep] = useState<"form" | "codes">("form");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [codeMode, setCodeMode] = useState<CodeMode>("totp");
  const [enrollment, setEnrollment] = useState<MfaEnrollResponse | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [codesSaved, setCodesSaved] = useState(false);

  const openModal = (kind: Exclude<ModalKind, null>) => {
    setPassword("");
    setCode("");
    setCodeMode("totp");
    setEnrollment(null);
    setRecoveryCodes([]);
    setCodesSaved(false);
    setEnrollStep("password");
    setRecoveryStep("form");
    setModal(kind);
  };

  const closeModal = () => {
    setModal(null);
    /* Secret/kode sekali tampil tidak ditahan di state sesudah tutup. */
    setEnrollment(null);
    setRecoveryCodes([]);
    setPassword("");
    setCode("");
    /* Status bisa berubah di tengah alur (pending enroll, dsb.). */
    void reload();
  };

  const requirePassword = () => {
    if (!password) throw new Error("Kata sandi wajib diisi.");
  };
  const requireCode = (): string => {
    const clean = normalizeMfaCode(code);
    if (codeMode === "totp" && clean.length !== 6) {
      throw new Error("Masukkan kode 6 digit dari aplikasi autentikator.");
    }
    if (codeMode === "recovery" && clean.replace(/-/g, "").length !== 16) {
      throw new Error("Masukkan kode pemulihan lengkap (16 karakter).");
    }
    return clean;
  };

  /* ---------- alur ON ---------- */
  const submitEnroll = async (): Promise<boolean> => {
    if (enrollStep === "password") {
      requirePassword();
      try {
        const out = await mfaApi.enroll(password);
        setEnrollment(out);
        setPassword("");
        setCode("");
        setEnrollStep("secret");
        return false; // modal lanjut ke langkah secret
      } catch (err) {
        if ((err as { status?: unknown })?.status === 409) void reload();
        throw new Error(mfaErrorMessage(err, "enroll"));
      }
    }
    if (enrollStep === "secret") {
      const clean = normalizeMfaCode(code);
      if (clean.length !== 6) {
        throw new Error("Masukkan kode 6 digit dari aplikasi autentikator.");
      }
      try {
        const out = await mfaApi.confirmEnroll(clean);
        setRecoveryCodes(out.recoveryCodes);
        setCodesSaved(false);
        setEnrollment(null);
        setCode("");
        setEnrollStep("codes");
        void reload();
        void onMfaStateChange();
        return false; // modal lanjut ke kode pemulihan
      } catch (err) {
        if ((err as { status?: unknown })?.status === 422) {
          /* Secret pending kedaluwarsa: mulai lagi dari kata sandi. */
          setEnrollment(null);
          setCode("");
          setEnrollStep("password");
          void reload();
        }
        throw new Error(mfaErrorMessage(err, "enroll-confirm"));
      }
    }
    /* codes */
    if (!codesSaved) {
      throw new Error("Centang dulu bahwa kode pemulihan sudah disimpan.");
    }
    toast("MFA aktif. Sesi lain sudah dicabut; login berikutnya wajib kode MFA.", "ok");
    return true;
  };

  /* ---------- alur OFF ---------- */
  const submitDisable = async (): Promise<boolean> => {
    requirePassword();
    const clean = requireCode();
    try {
      await mfaApi.disable(password, clean);
    } catch (err) {
      throw new Error(mfaErrorMessage(err, "disable"));
    }
    await reload();
    await onMfaStateChange();
    toast("MFA dimatikan. Sesi lain sudah dicabut.", "ok");
    return true;
  };

  /* ---------- regenerasi kode pemulihan ---------- */
  const submitRecovery = async (): Promise<boolean> => {
    if (recoveryStep === "form") {
      requirePassword();
      const clean = requireCode();
      try {
        const out = await mfaApi.regenerateRecoveryCodes(password, clean);
        setRecoveryCodes(out.recoveryCodes);
        setCodesSaved(false);
        setPassword("");
        setCode("");
        setRecoveryStep("codes");
        void reload();
        return false;
      } catch (err) {
        throw new Error(mfaErrorMessage(err, "recovery"));
      }
    }
    if (!codesSaved) {
      throw new Error("Centang dulu bahwa kode pemulihan baru sudah disimpan.");
    }
    toast("Kode pemulihan baru aktif; kode lama tidak berlaku lagi.", "ok");
    return true;
  };

  const copySecret = async () => {
    if (!enrollment) return;
    try {
      await navigator.clipboard.writeText(enrollment.secret);
      toast("Secret MFA disalin.", "ok");
    } catch {
      toast("Gagal menyalin otomatis. Ketik secret di atas secara manual.", "err");
    }
  };

  const codeModeToggle = (
    <div>
      <button
        type="button" className="btn btn-ghost btn-sm"
        onClick={() => {
          setCodeMode(codeMode === "totp" ? "recovery" : "totp");
          setCode("");
        }}
      >
        {codeMode === "totp"
          ? "Pakai kode pemulihan"
          : "Pakai kode aplikasi autentikator"}
      </button>
    </div>
  );

  const passwordField = (autoFocus: boolean) => (
    <Field label="Kata sandi akun admin">
      {(id) => (
        <input
          id={id} className="input" type="password" autoComplete="current-password"
          placeholder="Kata sandi" required autoFocus={autoFocus}
          value={password} onChange={(e) => setPassword(e.target.value)}
        />
      )}
    </Field>
  );

  const locked =
    status?.lockedUntil != null &&
    new Date(status.lockedUntil).getTime() > Date.now();
  const lowRecovery =
    status?.enabled === true && status.recoveryCodesRemaining <= 2;

  return (
    <>
      <div className="card-head">
        <div className="grow">
          <p>
            Autentikasi dua faktor (MFA) untuk akun admin Anda sendiri.
            Bila aktif, setiap login wajib kode dari aplikasi autentikator
            sebelum panel bisa dibuka.
          </p>
        </div>
      </div>

      {loading && !status ? (
        <LoadingView label="Memuat status MFA…" />
      ) : error || !status ? (
        <ErrorView error={error} onRetry={() => void reload()} />
      ) : (
        <section className="card security-card">
          <div className="security-row">
            <div className="kpi-icon security-icon">
              <Icon name="shield" />
            </div>
            <div className="grow">
              <h2>Autentikasi dua faktor (MFA)</h2>
              <p className="muted">
                {status.enabled
                  ? "Aktif — login berikutnya wajib kode MFA."
                  : status.pending
                    ? "Pendaftaran belum selesai — nyalakan lagi untuk membuat secret baru."
                    : "Nonaktif — panel hanya dilindungi kata sandi."}
              </p>
            </div>
            {status.enabled ? (
              <span className="badge ok">Aktif</span>
            ) : status.pending ? (
              <span className="badge warn">Menunggu konfirmasi</span>
            ) : (
              <span className="badge plain">Nonaktif</span>
            )}
            <label className="switch">
              <input
                type="checkbox" role="switch"
                aria-label="Autentikasi dua faktor (MFA)"
                checked={status.enabled}
                onChange={() => openModal(status.enabled ? "disable" : "enroll")}
              />
              <span className="track" />
              <span>{status.enabled ? "Aktif" : "Nonaktif"}</span>
            </label>
          </div>

          {locked ? (
            <div className="alert error" role="alert">
              MFA terkunci sampai {fmtDateTime(status.lockedUntil)} karena
              terlalu banyak kode salah. Verifikasi, penonaktifan, dan
              regenerasi kode baru bisa dicoba lagi sesudah itu.
            </div>
          ) : null}
          {lowRecovery ? (
            <div className="warn-strip">
              <Icon name="warn" />
              <span>
                Sisa kode pemulihan tinggal{" "}
                {fmtNum(status.recoveryCodesRemaining)}. Buat kode baru
                sebelum habis agar tidak terkunci dari panel.
              </span>
            </div>
          ) : null}

          <dl className="security-meta">
            <div>
              <dt>Status</dt>
              <dd>
                {status.enabled
                  ? `Aktif sejak ${fmtDateTime(status.enabledAt)}`
                  : status.pending
                    ? `Menunggu konfirmasi, kedaluwarsa ${fmtDateTime(status.pendingExpiresAt)}`
                    : "Nonaktif"}
              </dd>
            </div>
            <div>
              <dt>Sisa kode pemulihan</dt>
              <dd>
                {status.enabled
                  ? `${fmtNum(status.recoveryCodesRemaining)} dari 10 belum terpakai`
                  : "—"}
              </dd>
            </div>
            {status.enabled ? (
              <div>
                <dt>Sesi ini</dt>
                <dd>
                  {status.sessionVerified ?? status.mfaSessionVerified
                    ? "Sudah terverifikasi MFA"
                    : "Belum terverifikasi MFA"}
                </dd>
              </div>
            ) : null}
            {locked ? (
              <div>
                <dt>Terkunci sampai</dt>
                <dd>{fmtDateTime(status.lockedUntil)}</dd>
              </div>
            ) : null}
          </dl>

          <p className="muted small">
            Mengaktifkan atau mematikan MFA mencabut semua sesi admin lain.
            Kode pemulihan hanya ditampilkan sekali saat dibuat; server
            hanya menyimpan hash-nya.
          </p>

          {status.enabled ? (
            <div className="card-actions">
              <button type="button" className="btn"
                onClick={() => openModal("recovery")}>
                <Icon name="key" />
                <span>Buat ulang kode pemulihan</span>
              </button>
            </div>
          ) : null}
        </section>
      )}

      {modal === "enroll" ? (
        <Modal
          title={
            enrollStep === "password"
              ? "Aktifkan MFA"
              : enrollStep === "secret"
                ? "Tambahkan ke aplikasi autentikator"
                : "Simpan kode pemulihan"
          }
          bodyText={
            enrollStep === "password"
              ? "Masukkan kata sandi untuk membuat secret MFA baru. Langkah berikutnya secret ditampilkan sekali untuk dimasukkan ke aplikasi autentikator (mis. Google Authenticator, Authy, 1Password)."
              : enrollStep === "secret"
                ? "Masukkan secret ini ke aplikasi autentikator sebagai kunci manual (jenis: berbasis waktu/TOTP), atau buka tautannya di perangkat yang sama. Secret hanya tampil sekali dan pendaftaran kedaluwarsa " +
                  (enrollment ? fmtDateTime(enrollment.expiresAt) : "") + "."
                : "MFA sudah aktif. Simpan 10 kode pemulihan ini sekarang — kode ini tidak akan ditampilkan lagi."
          }
          submitLabel={
            enrollStep === "password"
              ? "Buat secret"
              : enrollStep === "secret"
                ? "Konfirmasi & aktifkan"
                : "Selesai"
          }
          preventClose={enrollStep === "codes" && !codesSaved}
          onClose={closeModal}
          onSubmit={submitEnroll}
        >
          {enrollStep === "password" ? passwordField(true) : null}
          {enrollStep === "secret" && enrollment ? (
            <>
              <Field label="Secret MFA (kunci manual)">
                {(id) => (
                  <input
                    id={id} className="input secret-box mono" type="text"
                    readOnly value={groupSecret(enrollment.secret)}
                    onFocus={(e) => e.target.select()}
                  />
                )}
              </Field>
              <div className="row-actions recovery-actions">
                <button type="button" className="btn btn-sm"
                  onClick={() => void copySecret()}>
                  Salin secret
                </button>
                <a className="btn btn-sm" href={enrollment.otpauthUri}>
                  Buka di aplikasi autentikator
                </a>
              </div>
              <p className="tiny">
                Tidak ada kode QR di halaman ini agar secret tidak pernah
                dikirim ke layanan luar. Di ponsel yang sama, tautan di
                atas membuka aplikasi autentikator; di perangkat lain,
                ketik secret manual.
              </p>
              <MfaCodeField mode="totp" value={code} onChange={setCode} autoFocus />
            </>
          ) : null}
          {enrollStep === "codes" ? (
            <RecoveryCodesView
              codes={recoveryCodes} saved={codesSaved}
              onSavedChange={setCodesSaved}
            />
          ) : null}
        </Modal>
      ) : null}

      {modal === "disable" ? (
        <Modal
          title="Matikan MFA?"
          bodyText="Panel kembali hanya dilindungi kata sandi, kode pemulihan dihapus, dan semua sesi admin lain dicabut. Konfirmasi dengan kata sandi + kode MFA."
          submitLabel="Ya, matikan MFA"
          danger
          onClose={closeModal}
          onSubmit={submitDisable}
        >
          {passwordField(true)}
          <MfaCodeField mode={codeMode} value={code} onChange={setCode} />
          {codeModeToggle}
        </Modal>
      ) : null}

      {modal === "recovery" ? (
        <Modal
          title={
            recoveryStep === "form"
              ? "Buat ulang kode pemulihan"
              : "Simpan kode pemulihan baru"
          }
          bodyText={
            recoveryStep === "form"
              ? "10 kode baru dibuat dan semua kode lama langsung tidak berlaku. Konfirmasi dengan kata sandi + kode MFA."
              : "Kode lama sudah tidak berlaku. Simpan 10 kode baru ini sekarang — kode ini tidak akan ditampilkan lagi."
          }
          submitLabel={recoveryStep === "form" ? "Buat kode baru" : "Selesai"}
          preventClose={recoveryStep === "codes" && !codesSaved}
          onClose={closeModal}
          onSubmit={submitRecovery}
        >
          {recoveryStep === "form" ? (
            <>
              {passwordField(true)}
              <MfaCodeField mode={codeMode} value={code} onChange={setCode} />
              {codeModeToggle}
            </>
          ) : (
            <RecoveryCodesView
              codes={recoveryCodes} saved={codesSaved}
              onSavedChange={setCodesSaved}
            />
          )}
        </Modal>
      ) : null}
    </>
  );
}
