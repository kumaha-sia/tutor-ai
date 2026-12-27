import type { Me } from "../domain/types";
import { apiBaseLabel } from "../infrastructure/api/client";
import { Icon, Logo, type IconName } from "../shared/components/Icon";
import { initials } from "../shared/lib/format";

export type PageId = "dashboard" | "analytics" | "users" | "providers" | "payments" | "curriculum" | "audit" | "security" | "support";

/* Bahasa admin: Indonesia; istilah teknis baku (API key, webhook,
   refund, checkout, voice, event, push) tetap apa adanya. */
export const PAGES: { id: PageId; label: string; icon: IconName }[] = [
  { id: "dashboard", label: "Ringkasan", icon: "grid" },
  { id: "analytics", label: "Analitik", icon: "chart" },
  { id: "users", label: "Pengguna", icon: "users" },
  { id: "providers", label: "Penyedia AI", icon: "spark" },
  { id: "payments", label: "Pembayaran", icon: "dollar" },
  { id: "curriculum", label: "Kurikulum", icon: "book" },
  { id: "audit", label: "Log Audit", icon: "scroll" },
  { id: "security", label: "Keamanan", icon: "shield" },
  { id: "support", label: "Dukungan", icon: "headset" },
];

export function Sidebar({
  me, page, onNavigate, onLogout,
}: {
  me: Me | null;
  page: PageId;
  onNavigate: (page: PageId) => void;
  onLogout: () => void;
}) {
  return (
    <aside className="sidebar">
      <Logo />
      <div className="nav-label">MENU</div>
      <nav aria-label="Menu admin">
        {PAGES.map((p) => (
          <button
            key={p.id} type="button"
            className={"nav-item" + (p.id === page ? " active" : "")}
            aria-current={p.id === page ? "page" : undefined}
            aria-label={p.label} title={p.label}
            onClick={() => onNavigate(p.id)}
          >
            <Icon name={p.icon} />
            <span>{p.label}</span>
          </button>
        ))}
      </nav>
      <div className="sidebar-foot">
        <div className="admin-card">
          <div className="avatar">{initials(me?.name, me?.email)}</div>
          <div className="who">
            <b>{me?.name || me?.email || "Admin"}</b>
            <span className="tiny">Admin · {me?.email || ""}</span>
          </div>
          <button
            type="button" className="icon-btn" title="Keluar" aria-label="Keluar"
            onClick={onLogout}
          >
            <Icon name="logout" />
          </button>
        </div>
        <div className="api-base-note tiny mono">API: {apiBaseLabel()}</div>
      </div>
    </aside>
  );
}
