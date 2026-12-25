import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  apiBaseLabel, apiOverrideAllowed, clearTokens, getApiBase, normalizeApiBase, setApiBase,
} from "../../infrastructure/api/client";
import { Logo } from "../../shared/components/Icon";
import { Field } from "../../shared/components/ui";
import { useToast } from "../../shared/components/toast";
import { errMessage } from "../../shared/lib/format";

export function LoginPage({
  notice, onLogin,
}: {
  notice: string;
  onLogin: (email: string, password: string) => Promise<void>;
}) {
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [apiInput, setApiInput] = useState(getApiBase());
  const [, setApiVersion] = useState(0);
  const emailRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    emailRef.current?.focus();
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    const em = email.trim();
    if (!em || !password) {
      setError("Email dan kata sandi wajib diisi.");
      return;
    }
    setBusy(true);
    try {
      await onLogin(em, password);
    } catch (err) {
      setError(errMessage(err));
      setBusy(false);
      setPassword("");
    }
  };

  const applyApiBase = () => {
    const n = normalizeApiBase(apiInput);
    if (n === null) {
      setError("API base harus URL http(s) yang valid, atau kosong untuk same-origin.");
      return;
    }
    if (!setApiBase(n)) {
      setError("API base manual hanya boleh localhost pada build dev.");
      return;
    }
    clearTokens();
    setApiVersion((v) => v + 1);
    toast("API base diubah ke " + apiBaseLabel(), "ok");
  };

  return (
    <div className="login-wrap">
      <div className="card login-card">
        <Logo />
        <h1>Masuk Admin</h1>
        <p className="muted">Panel khusus admin LERIVO. Akun learner tidak bisa masuk ke sini.</p>
        {notice ? (
          <div className="alert info" style={{ marginTop: 16 }}>{notice}</div>
        ) : null}
        {error ? (
          <div className="alert error" role="alert" style={{ marginTop: 16 }}>{error}</div>
        ) : null}
        <form className="login-form" noValidate onSubmit={submit}>
          <Field label="Email">
            {(id) => (
              <input
                id={id} ref={emailRef} className="input" type="email" autoComplete="username"
                placeholder="admin@lerivo.app" required value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            )}
          </Field>
          <Field label="Kata sandi">
            {(id) => (
              <input
                id={id} className="input" type="password" autoComplete="current-password"
                placeholder="Kata sandi" required value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            )}
          </Field>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "Memeriksa…" : "Masuk"}
          </button>
        </form>

        {/* API base: produksi selalu same-origin (tanpa override, doc 41
            Tahap 0). Kontrol ganti API hanya tampil di build dev. */}
        <div className="api-box">
          <div>
            API server: <b className="mono">{apiBaseLabel()}</b>
          </div>
          {apiOverrideAllowed ? (
            <>
              <div className="tiny">
                Build dev: override hanya ke localhost, mis.
                ?api=http://localhost:PORT atau ubah di bawah. Login akan
                dikirim ke API server yang dipilih ini. Build produksi
                mengabaikan override dan selalu same-origin.
              </div>
              <div className="row">
                <input
                  className="input" type="url"
                  aria-label="API server dev (localhost saja)"
                  placeholder="http://localhost:8080 (kosong = same-origin)"
                  value={apiInput} onChange={(e) => setApiInput(e.target.value)}
                />
                <button type="button" className="btn btn-sm" onClick={applyApiBase}>
                  Pakai API ini
                </button>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
