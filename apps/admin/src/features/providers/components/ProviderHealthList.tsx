/* Panel Provider Health di dashboard — props-only, label status jujur
   dari domain (adapter belum dibangun tidak pernah tampil "Siap"). */
import type { FlatProvider } from "../../../domain/types";
import { capLabel, providerLabel, providerStatus } from "../../../domain/providers";
import { Icon } from "../../../shared/components/Icon";
import { EmptyView } from "../../../shared/components/ui";
import { errMessage, fmtUsdFromMicro } from "../../../shared/lib/format";

export function ProviderHealthList({
  providers, error, onRetry, onViewAll,
}: {
  providers: FlatProvider[];
  error: unknown;
  onRetry: () => void;
  onViewAll: () => void;
}) {
  return (
    <section className="card">
      <div className="card-head">
        <div className="grow">
          <h2>Kesehatan penyedia AI</h2>
          <p>Status nyata tumpukan AI dari konfigurasi server</p>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onViewAll}>
          Lihat semua →
        </button>
      </div>
      {error ? (
        <>
          <div className="alert error">{errMessage(error)}</div>
          <button type="button" className="btn btn-sm" onClick={onRetry}>
            Coba lagi
          </button>
        </>
      ) : !providers.length ? (
        <EmptyView title="Tidak ada penyedia" text="API tidak mengembalikan konfigurasi penyedia." />
      ) : (
        providers.map((p) => {
          const st = providerStatus(p.capability, p);
          return (
            <div key={p.capability + p.providerKey}>
              <div className="health-row">
                <div className="health-ico">{providerLabel(p.providerKey).charAt(0)}</div>
                <div className="grow">
                  <b>{providerLabel(p.providerKey)}</b>
                  <span className="tiny">
                    {capLabel(p.capability)} · {p.model || "model belum diatur"}
                  </span>
                </div>
                <span className={"badge " + st.cls}>{st.text}</span>
              </div>
              {p.budgetWarning ? (
                <div className="warn-strip">
                  <Icon name="warn" />
                  <span>
                    {providerLabel(p.providerKey)}: pemakaian hari ini sudah ≥80% anggaran harian (
                    {fmtUsdFromMicro((p.spentTodayMicroUsd || 0) + (p.reservedTodayMicroUsd || 0))}{" "}
                    dari {fmtUsdFromMicro(p.dailyBudgetMicroUsd)}).
                  </span>
                </div>
              ) : null}
            </div>
          );
        })
      )}
    </section>
  );
}
