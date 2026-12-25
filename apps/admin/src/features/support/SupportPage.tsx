import { EmptyView, ErrorView, LoadingView } from "../../shared/components/ui";
import { fmtDateTime } from "../../shared/lib/format";
import { useSupportMessages } from "./useSupportMessages";

export function SupportPage() {
  const { items, hasMore, started, loading, error, loadingMore, loadMore, retry } =
    useSupportMessages();

  return (
    <>
      <div className="card-head">
        <div className="grow">
          <h2>Support</h2>
          <p>Pesan bantuan dari pengguna, terbaru di atas.</p>
        </div>
      </div>
      <section className="card">
        {loading && !started ? (
          <LoadingView label="Memuat pesan support…" />
        ) : error && !started ? (
          <ErrorView error={error} onRetry={retry} />
        ) : !items.length ? (
          <EmptyView
            title="Tidak ada pesan support"
            text="Belum ada pengguna yang mengirim pesan bantuan."
          />
        ) : (
          items.map((m, i) => (
            <article key={(m.createdAt ?? "") + i} className="support-item">
              <div className="meta">
                <b>{m.email || m.userId || "—"}</b>
                <span className="badge plain">{m.status || "received"}</span>
                <span className="tiny">{fmtDateTime(m.createdAt)}</span>
              </div>
              <p className="msg">{m.message || ""}</p>
            </article>
          ))
        )}
        {hasMore ? (
          <div className="pagination">
            <button type="button" className="btn btn-sm" disabled={loadingMore} onClick={loadMore}>
              Muat pesan lebih lama
            </button>
          </div>
        ) : null}
      </section>
    </>
  );
}
