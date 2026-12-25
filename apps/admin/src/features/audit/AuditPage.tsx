import { EmptyView, ErrorView, LoadingView } from "../../shared/components/ui";
import { fmtDateTime } from "../../shared/lib/format";
import { useAuditLog } from "./useAuditLog";

export function AuditPage() {
  const { items, hasMore, started, loading, error, loadingMore, loadMore, retry } = useAuditLog();

  return (
    <>
      <div className="card-head">
        <div className="grow">
          <h2>Audit Log</h2>
          <p>Semua mutasi admin tercatat di server (tanpa secret).</p>
        </div>
      </div>
      <section className="card">
        {loading && !started ? (
          <LoadingView label="Memuat audit log…" />
        ) : error && !started ? (
          <ErrorView error={error} onRetry={retry} />
        ) : !items.length ? (
          <EmptyView title="Audit log kosong" text="Belum ada aktivitas admin yang tercatat." />
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Waktu</th><th>Aktor</th><th>Aksi</th><th>Target</th><th>Detail</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it, i) => {
                  const detail =
                    it.detail && Object.keys(it.detail).length ? JSON.stringify(it.detail) : "—";
                  return (
                    <tr key={(it.createdAt ?? "") + i}>
                      <td className="muted">{fmtDateTime(it.createdAt)}</td>
                      <td className="mono" title={it.actorId ?? ""}>
                        {it.actorId ? String(it.actorId).slice(0, 8) + "…" : "—"}
                      </td>
                      <td>
                        <span className="badge info no-dot mono">{it.action || "—"}</span>
                      </td>
                      <td className="mono">{it.target || "—"}</td>
                      <td className="mono muted" title={detail}>
                        {detail.length > 90 ? detail.slice(0, 90) + "…" : detail}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {hasMore ? (
          <div className="pagination">
            <button type="button" className="btn btn-sm" disabled={loadingMore} onClick={loadMore}>
              Muat lebih lama
            </button>
          </div>
        ) : null}
      </section>
    </>
  );
}
