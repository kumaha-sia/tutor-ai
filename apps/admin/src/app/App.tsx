/* Shell aplikasi: routing hash, topbar (greeting/search/export),
   komposisi halaman per fitur. Logika tiap fitur ada di hooks-nya. */
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { Overview } from "../domain/types";
import { LoginPage } from "../features/auth/LoginPage";
import { useAuth } from "../features/auth/useAuth";
import { AnalyticsPage } from "../features/analytics/AnalyticsPage";
import { AuditPage } from "../features/audit/AuditPage";
import { CurriculumPage } from "../features/curriculum/CurriculumPage";
import { DashboardPage } from "../features/overview/DashboardPage";
import { exportOverviewReport } from "../features/overview/exportReport";
import { PaymentsPage } from "../features/payments/PaymentsPage";
import { ProvidersPage } from "../features/providers/ProvidersPage";
import { SupportPage } from "../features/support/SupportPage";
import { UsersPage } from "../features/users/UsersPage";
import { Icon } from "../shared/components/Icon";
import { ToastProvider, useToast } from "../shared/components/toast";
import { LoadingView } from "../shared/components/ui";
import { errMessage } from "../shared/lib/format";
import { PAGES, Sidebar, type PageId } from "./Sidebar";

function greetingText(): string {
  const h = new Date().getHours();
  if (h < 11) return "Selamat pagi";
  if (h < 15) return "Selamat siang";
  if (h < 19) return "Selamat sore";
  return "Selamat malam";
}

function pageFromHash(): PageId {
  const raw = location.hash.replace("#/", "");
  return PAGES.some((p) => p.id === raw) ? (raw as PageId) : "dashboard";
}

function Shell() {
  const toast = useToast();
  const { phase, me, loginNotice, login, logout } = useAuth();
  const [page, setPage] = useState<PageId>(() => pageFromHash());
  const [days, setDays] = useState(14);
  const [usersQuery, setUsersQuery] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [exporting, setExporting] = useState(false);
  const overviewCache = useRef<{ data: Overview; days: number } | null>(null);

  const navigate = useCallback((next: PageId) => {
    setPage(next);
    if (location.hash !== "#/" + next) history.replaceState(null, "", "#/" + next);
  }, []);

  useEffect(() => {
    const onHash = () => {
      if (phase !== "ready") return;
      const next = pageFromHash();
      setPage((prev) => (next !== prev ? next : prev));
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [phase]);

  /* Setelah login/boot sukses, samakan halaman dengan hash saat ini. */
  useEffect(() => {
    if (phase === "ready") navigate(pageFromHash());
  }, [phase, navigate]);

  const onSearch = (e: FormEvent) => {
    e.preventDefault();
    setUsersQuery(searchInput.trim());
    navigate("users");
  };

  const onExport = async () => {
    setExporting(true);
    try {
      await exportOverviewReport(days, overviewCache.current);
      toast("Report overview diunduh (JSON dari API).", "ok");
    } catch (err) {
      toast(errMessage(err), "err");
    } finally {
      setExporting(false);
    }
  };

  if (phase === "checking") return <LoadingView label="Memeriksa sesi…" />;
  if (phase === "login") return <LoginPage notice={loginNotice} onLogin={login} />;

  return (
    <div className="shell">
      <Sidebar me={me} page={page} onNavigate={navigate} onLogout={() => void logout()} />
      <main className="main">
        <div className="topbar">
          <div className="greeting">
            <h1>
              {greetingText()}, {(me?.name || "Admin").split(" ")[0]}
            </h1>
            <p>Ini yang sedang terjadi di LERIVO AI hari ini.</p>
          </div>
          <form className="search-box" role="search" onSubmit={onSearch}>
            <Icon name="search" />
            <input
              type="search" placeholder="Cari pengguna…" aria-label="Cari pengguna"
              style={{ border: 0, background: "transparent", padding: 0 }}
              value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
            />
          </form>
          <div className="date-pill">
            <Icon name="calendar" />
            <span>
              {new Date().toLocaleDateString("id-ID", {
                day: "numeric", month: "short", year: "numeric",
              })}
            </span>
          </div>
          <button type="button" className="btn btn-primary" disabled={exporting}
            onClick={() => void onExport()}>
            <Icon name="plus" />
            <span>Export Report</span>
          </button>
        </div>

        {page === "dashboard" ? (
          <DashboardPage
            days={days}
            onDaysChange={setDays}
            onOverview={(data, d) => {
              overviewCache.current = { data, days: d };
            }}
            onNavigate={navigate}
          />
        ) : page === "analytics" ? (
          <AnalyticsPage />
        ) : page === "users" ? (
          <UsersPage initialQuery={usersQuery} />
        ) : page === "providers" ? (
          <ProvidersPage />
        ) : page === "payments" ? (
          <PaymentsPage />
        ) : page === "curriculum" ? (
          <CurriculumPage />
        ) : page === "audit" ? (
          <AuditPage />
        ) : (
          <SupportPage />
        )}
      </main>
    </div>
  );
}

export function App() {
  return (
    <ToastProvider>
      <Shell />
    </ToastProvider>
  );
}
