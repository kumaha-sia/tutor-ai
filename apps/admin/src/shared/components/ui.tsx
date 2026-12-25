/* Komponen UI murni: hanya menerima props, tanpa fetch/logika bisnis.
   Semua teks dari API dirender sebagai children React (escaping otomatis,
   anti-XSS) — tidak ada dangerouslySetInnerHTML di aplikasi ini. */
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { AdminUser } from "../../domain/types";
import { errMessage, initials, pick } from "../lib/format";

export function LoadingView({ label }: { label?: string }) {
  return (
    <div className="card state">
      <div className="spinner" />
      <p>{label ?? "Memuat data dari server…"}</p>
    </div>
  );
}

export function ErrorView({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div className="card state">
      <h3>Gagal memuat data</h3>
      <p>{errMessage(error)}</p>
      <button type="button" className="btn btn-primary" onClick={onRetry}>
        Coba lagi
      </button>
    </div>
  );
}

export function EmptyView({ title, text }: { title: string; text: string }) {
  return (
    <div className="state">
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  );
}

export function Field({
  label, hint, narrow, children,
}: {
  label: string;
  hint?: string;
  narrow?: boolean;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className={"field" + (narrow ? " narrow" : "")}>
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {hint ? <span className="tiny">{hint}</span> : null}
    </div>
  );
}

export function PlanBadge({ plan }: { plan: unknown }) {
  const p = String(plan || "free").toLowerCase();
  if (p === "free") return <span className="badge plain no-dot">Free</span>;
  return <span className="badge premium no-dot">♛ {p.charAt(0).toUpperCase() + p.slice(1)}</span>;
}

export function UserCell({ user }: { user: AdminUser }) {
  const name = (pick(user, ["name", "displayName"]) as string | undefined) || "—";
  const email = (pick(user, ["email"]) as string | undefined) || "";
  return (
    <div className="user-cell">
      <div className="avatar">{initials(name === "—" ? "" : name, email)}</div>
      <div>
        <b>{name}</b>
        <span className="tiny">{email}</span>
      </div>
    </div>
  );
}

/* Modal generik: onSubmit boleh async; lempar Error untuk menampilkan
   pesan dan membiarkan modal terbuka. Fokus awal ke field pertama,
   Escape/backdrop menutup, fokus kembali ke pemicu. */
export function Modal({
  title, bodyText, submitLabel, danger, onClose, onSubmit, children,
}: {
  title: string;
  bodyText?: string;
  submitLabel?: string;
  danger?: boolean;
  onClose: () => void;
  onSubmit: () => Promise<void>;
  children?: ReactNode;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const prevFocus = document.activeElement as HTMLElement | null;
    const first = formRef.current?.querySelector<HTMLElement>("input,select,textarea");
    (first ?? formRef.current?.querySelector<HTMLElement>("[type=submit]"))?.focus();
    if (first instanceof HTMLInputElement) first.select();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      prevFocus?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await onSubmit();
      onClose();
    } catch (err) {
      setError(errMessage(err));
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="card modal" role="dialog" aria-modal="true" aria-label={title}>
        <h2>{title}</h2>
        {bodyText ? <p className="body">{bodyText}</p> : null}
        <form ref={formRef} className="form" noValidate onSubmit={handleSubmit}>
          {children}
          {error ? (
            <div className="alert error" role="alert">{error}</div>
          ) : null}
          <div className="actions">
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>
              Batal
            </button>
            <button type="submit" className={"btn " + (danger ? "btn-danger" : "btn-primary")} disabled={busy}>
              {submitLabel ?? "Simpan"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
