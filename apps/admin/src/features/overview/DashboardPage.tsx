import type { Overview } from "../../domain/types";
import { flattenProviders } from "../../domain/providers";
import { EmptyView, ErrorView, LoadingView, PlanBadge, UserCell } from "../../shared/components/ui";
import { fmtCompact, fmtDate, fmtDateTime, fmtNum, fmtUsdFromMicro, pick } from "../../shared/lib/format";
import { ProviderHealthList } from "../providers/components/ProviderHealthList";
import { KpiCard } from "./components/KpiCard";
import { VoiceChart } from "./components/VoiceChart";
import { useOverview } from "./useOverview";

export function DashboardPage({
  days, onDaysChange, onOverview, onNavigate,
}: {
  days: number;
  onDaysChange: (days: number) => void;
  onOverview: (data: Overview, days: number) => void;
  onNavigate: (page: "users" | "providers") => void;
}) {
  const { loading, error, model, providers, providersError, reload } = useOverview(days, onOverview);

  if (loading && !model) return <LoadingView label="Memuat dashboard…" />;
  if (error || !model) return <ErrorView error={error} onRetry={reload} />;

  const { daily } = model;
  const peak = daily.length
    ? daily.reduce((a, b) => (b.voiceMinutes > a.voiceMinutes ? b : a), daily[0]!)
    : null;
  const totalVoice = daily.reduce((s, d) => s + d.voiceMinutes, 0);

  return (
    <>
      <div className="grid-kpi">
        <KpiCard
          cls="violet" icon="users" label="Active Users" value={fmtNum(model.active7)}
          sub={"7 hari terakhir" + (model.activeToday !== undefined ? ` · ${fmtNum(model.activeToday)} hari ini` : "")}
          spark={daily.map((d) => d.activeUsers)} sparkColor="#a78bfa"
        />
        <KpiCard
          cls="coral" icon="mic" label="Voice Minutes" value={fmtCompact(model.voice7)}
          sub="7 hari terakhir" spark={daily.map((d) => d.voiceMinutes)} sparkColor="#fb7185"
        />
        <KpiCard
          cls="orange" icon="dollar" label="Est. API Cost" value={fmtUsdFromMicro(model.costTodayMicro)}
          sub="Estimasi hari ini (semua provider)"
          spark={daily.every((d) => d.costMicro !== undefined) ? daily.map((d) => Number(d.costMicro)) : null}
          sparkColor="#fb923c"
        />
        <KpiCard
          cls="violet" icon="crown" label="Premium Users" value={fmtNum(model.premiumUsers)}
          sub={
            model.totalUsers !== undefined
              ? `dari ${fmtNum(model.totalUsers)} total pengguna`
              : "Pengguna dengan plan premium aktif"
          }
        />
        {/* Pendapatan nyata payment_orders, net refund (bukan estimasi). */}
        <KpiCard
          cls="orange" icon="dollar" label="Pendapatan"
          value={model.revenue7Minor === undefined ? "—" : "Rp" + Number(model.revenue7Minor).toLocaleString("id-ID")}
          sub={"7 hari terakhir, net refund" + (model.revenueTodayMinor !== undefined
            ? ` · Rp${Number(model.revenueTodayMinor).toLocaleString("id-ID")} hari ini` : "")}
        />
      </div>

      <div className="grid-main">
        <section className="card">
          <div className="card-head">
            <div className="grow">
              <h2>Voice Activity</h2>
              <p>Voice minutes &amp; active users per hari</p>
            </div>
            <div className="legend">
              <span>
                <span className="dot" style={{ background: "#c026d3" }} />
                Voice Minutes
              </span>
              <span>
                <span className="dot" style={{ background: "#fb923c" }} />
                Active Users
              </span>
            </div>
            <div className="segmented" role="group" aria-label="Rentang hari">
              {[7, 14, 30].map((d) => (
                <button
                  key={d} type="button" className={d === days ? "active" : ""}
                  aria-pressed={d === days}
                  onClick={() => {
                    if (days !== d) onDaysChange(d);
                  }}
                >
                  {d}D
                </button>
              ))}
            </div>
          </div>
          <VoiceChart daily={daily} />
          {daily.length && peak ? (
            <div className="chart-stats">
              {(
                [
                  // Semua hari 0 = belum ada puncak; jangan menunjuk hari
                  // pertama rentang seolah ada peak (F6).
                  ["Peak day", peak.voiceMinutes > 0
                    ? `${fmtNum(Math.round(peak.voiceMinutes * 10) / 10)} min · ${fmtDate(peak.date)}`
                    : "Belum ada sesi voice"],
                  ["Rata-rata / hari", fmtNum(Math.round((totalVoice / daily.length) * 10) / 10) + " min"],
                  [`Total ${days} hari`, fmtNum(Math.round(totalVoice * 10) / 10) + " min"],
                ] as const
              ).map(([lbl, val]) => (
                <div key={lbl} className="chart-stat">
                  <div className="lbl">{lbl}</div>
                  <div className="val">{val}</div>
                </div>
              ))}
            </div>
          ) : null}
        </section>

        <ProviderHealthList
          providers={flattenProviders(providers)}
          error={providersError}
          onRetry={reload}
          onViewAll={() => onNavigate("providers")}
        />
      </div>

      <section className="card">
        <div className="card-head">
          <div className="grow">
            <h2>Recent Users</h2>
            <p>Pendaftar terbaru</p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate("users")}>
            View All Users →
          </button>
        </div>
        {!model.recentUsers.length ? (
          <EmptyView title="Belum ada pengguna" text="Belum ada pendaftar yang dikembalikan API." />
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>User</th><th>Plan</th><th>Role</th><th>Last Active</th><th>Joined</th>
                </tr>
              </thead>
              <tbody>
                {model.recentUsers.map((u) => (
                  <tr key={u.id}>
                    <td><UserCell user={u} /></td>
                    <td><PlanBadge plan={pick(u, ["plan", "planSlug", "planId"])} /></td>
                    <td className="muted">{String(pick(u, ["role"]) ?? "learner")}</td>
                    <td className="muted">{fmtDateTime(pick(u, ["lastActiveAt"]))}</td>
                    <td className="muted">{fmtDate(pick(u, ["joinedAt", "createdAt"]))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
