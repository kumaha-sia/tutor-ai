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

const PLAN_LABELS: Record<string, string> = {
  free: "Gratis",
  trial: "Trial",
  premium: "Premium",
  premium_monthly: "Premium bulanan",
  premium_yearly: "Premium tahunan",
  premium_annual: "Premium tahunan",
};

export function planLabel(plan: unknown): string {
  const p = String(plan || "free").toLowerCase();
  return PLAN_LABELS[p] ?? p.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

export const roleLabel = (role: unknown): string => {
  const r = String(role ?? "learner").toLowerCase();
  return r === "learner" ? "Pembelajar" : r === "admin" ? "Admin" : r.replace(/_/g, " ");
};

export function PlanBadge({ plan }: { plan: unknown }) {
  const p = String(plan || "free").toLowerCase();
  if (p === "free") return <span className="badge plain no-dot">Gratis</span>;
  /* Trial = Premium masa percobaan, bukan berbayar: badge amber,
     tanpa mahkota Premium. */
  if (p === "trial") return <span className="badge warn no-dot">Trial</span>;
  return <span className="badge premium no-dot">♛ {planLabel(p)}</span>;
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
   pesan dan membiarkan modal terbuka; kembalikan false untuk lanjut
   ke langkah berikutnya tanpa menutup (alur multi-langkah MFA).
   preventClose mengunci Escape/backdrop/tombol Batal (mis. kode
   pemulihan sekali tampil sampai dicentang sudah disimpan).
   Fokus awal ke field pertama (dialog danger tanpa field: ke tombol
   Batal), Tab terperangkap di dalam dialog (focus trap), fokus
   kembali ke pemicu. */
export function Modal({
  title, bodyText, submitLabel, cancelLabel, danger, preventClose,
  onClose, onSubmit, children,
}: {
  title: string;
  bodyText?: string;
  submitLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  preventClose?: boolean;
  onClose: () => void;
  onSubmit: () => Promise<void | boolean>;
  children?: ReactNode;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  /* preventClose bisa berubah antar-langkah; handler Escape yang
     dipasang sekali membaca nilai terbaru lewat ref ini. */
  const preventCloseRef = useRef(preventClose);
  preventCloseRef.current = preventClose;

  useEffect(() => {
    const prevFocus = document.activeElement as HTMLElement | null;
    const first = formRef.current?.querySelector<HTMLElement>("input,select,textarea");
    const fallback = danger
      ? formRef.current?.querySelector<HTMLElement>("[type=button]")
      : formRef.current?.querySelector<HTMLElement>("[type=submit]");
    (first ?? fallback)?.focus();
    if (first instanceof HTMLInputElement) first.select();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !preventCloseRef.current) onClose();
      if (e.key !== "Tab" || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null);
      if (!focusable.length) return;
      const firstEl = focusable[0]!;
      const lastEl = focusable[focusable.length - 1]!;
      const active = document.activeElement;
      if (e.shiftKey && (active === firstEl || !dialogRef.current.contains(active))) {
        e.preventDefault();
        lastEl.focus();
      } else if (!e.shiftKey && (active === lastEl || !dialogRef.current.contains(active))) {
        e.preventDefault();
        firstEl.focus();
      }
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
      const keepOpen = (await onSubmit()) === false;
      if (keepOpen) {
        setBusy(false);
        return;
      }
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
        if (e.target === e.currentTarget && !preventClose) onClose();
      }}
    >
      <div ref={dialogRef} className="card modal" role="dialog" aria-modal="true"
        aria-labelledby={titleId} aria-busy={busy}>
        <h2 id={titleId}>{title}</h2>
        {bodyText ? <p className="body">{bodyText}</p> : null}
        <form ref={formRef} className="form" noValidate onSubmit={handleSubmit}>
          {children}
          {error ? (
            <div className="alert error" role="alert">{error}</div>
          ) : null}
          <div className="actions">
            {preventClose ? null : (
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>
                {cancelLabel ?? "Batal"}
              </button>
            )}
            <button type="submit" className={"btn " + (danger ? "btn-danger" : "btn-primary")} disabled={busy}>
              {busy ? "Memproses…" : (submitLabel ?? "Simpan")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
