import { Icon } from "../../shared/components/Icon";
import { EmptyView, ErrorView, LoadingView } from "../../shared/components/ui";
import { fmtDateTime } from "../../shared/lib/format";
import { useSupportMessages } from "./useSupportMessages";

export function SupportPage() {
  const {
    items, hasMore, started, loading, refreshing, error, loadingMore,
    loadedAt, loadMore, refresh, retry,
  } = useSupportMessages();

  return (
    <>
      <div className="card-head">
        <div className="grow">
          <h2>Support</h2>
          <p>
            Pesan bantuan dari pengguna, terbaru di atas. Read-only: balas/ubah status
            belum ada endpoint backend, tindak lanjuti lewat kanal di luar panel ini.
            {loadedAt ? ` Dimuat ${loadedAt.toLocaleTimeString("id-ID")}.` : ""}
          </p>
        </div>
        <button
          type="button" className="btn btn-sm" disabled={loading || refreshing || loadingMore}
          onClick={() => void refresh()}
        >
          <Icon name="refresh" />
          <span>{refreshing ? "Memuat ulang…" : "Muat ulang"}</span>
        </button>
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
