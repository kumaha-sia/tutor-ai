import { capLabel } from "../../domain/providers";
import { Icon } from "../../shared/components/Icon";
import { EmptyView, ErrorView, LoadingView } from "../../shared/components/ui";
import { ProviderCard } from "./components/ProviderCard";
import { useProviders } from "./useProviders";

export function ProvidersPage() {
  const { loading, error, capabilities, reload, saveProvider, setApiKey } = useProviders();

  if (loading) return <LoadingView label="Memuat konfigurasi provider…" />;
  if (error) return <ErrorView error={error} onRetry={reload} />;

  return (
    <>
      <div className="card-head">
        <div className="grow">
          <h2>AI Providers</h2>
          <p>
            Konfigurasi per capability. API key bersifat write-only: hanya versi masked yang
            ditampilkan server.
          </p>
        </div>
        <button type="button" className="btn btn-sm" onClick={reload}>
          <Icon name="refresh" />
          <span>Muat ulang</span>
        </button>
      </div>
      {!capabilities.length ? (
        <div className="card">
          <EmptyView title="Tidak ada provider" text="API tidak mengembalikan konfigurasi provider." />
        </div>
      ) : (
        capabilities.map((cap) => (
          <section key={cap.capability} className="cap-group">
            <div className="cap-title">
              <h2>{capLabel(cap.capability)}</h2>
              <span className="badge info no-dot mono">{cap.capability}</span>
            </div>
            <div className="provider-grid">
              {cap.providers.map((p) => (
                <ProviderCard
                  key={cap.capability + p.providerKey}
                  capability={cap.capability}
                  provider={p}
                  onSave={saveProvider}
                  onSetApiKey={setApiKey}
                />
              ))}
            </div>
          </section>
        ))
      )}
    </>
  );
}
