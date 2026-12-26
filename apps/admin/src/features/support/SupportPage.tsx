import { Icon } from "../../shared/components/Icon";
import { EmptyView, ErrorView, LoadingView } from "../../shared/components/ui";
import { fmtDateTime } from "../../shared/lib/format";

/* Status pesan: label Indonesia + warna semantik; tak dikenal apa adanya. */
const STATUS_META: Record<string, { label: string; cls: string }> = {
  received: { label: "Diterima", cls: "info" },
  in_progress: { label: "Diproses", cls: "warn" },
  replied: { label: "Dibalas", cls: "ok" },
  resolved: { label: "Selesai", cls: "ok" },
  closed: { label: "Ditutup", cls: "plain" },
};
const statusMeta = (s?: string) =>
  STATUS_META[s || "received"] ?? { label: (s || "received").replace(/_/g, " "), cls: "plain" };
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
          <p>
            Pesan bantuan dari pengguna, terbaru di atas. Hanya-baca: balas/ubah status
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
          <LoadingView label="Memuat pesan dukungan…" />
        ) : error && !started ? (
          <ErrorView error={error} onRetry={retry} />
        ) : !items.length ? (
          <EmptyView
            title="Tidak ada pesan dukungan"
            text="Belum ada pengguna yang mengirim pesan bantuan."
          />
        ) : (
          items.map((m, i) => (
            <article key={(m.createdAt ?? "") + i} className="support-item">
              <div className="meta">
                <b>{m.email || m.userId || "—"}</b>
                <span className={"badge " + statusMeta(m.status).cls}>{statusMeta(m.status).label}</span>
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
