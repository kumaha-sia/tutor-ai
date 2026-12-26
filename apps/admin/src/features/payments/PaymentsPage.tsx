import { useCallback, useEffect, useState } from "react";
import {
  paymentsApi, type PaymentGatewayConfig, type PaymentOrder,
} from "../../infrastructure/api/payments";
import { EmptyView, ErrorView, LoadingView } from "../../shared/components/ui";
import { errMessage, fmtDateTime } from "../../shared/lib/format";
import { useToast } from "../../shared/components/toast";

const rp = (n: number) => "Rp" + n.toLocaleString("id-ID");

export function PaymentsPage() {
  const toast = useToast();
  const [cfg, setCfg] = useState<PaymentGatewayConfig | null>(null);
  const [orders, setOrders] = useState<PaymentOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [environment, setEnvironment] = useState("sandbox");
  const [enabled, setEnabled] = useState(false);
  const [clientKey, setClientKey] = useState("");
  const [serverKey, setServerKey] = useState("");
  const [signatureSecret, setSignatureSecret] = useState("");
  const [saving, setSaving] = useState(false);
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const pageSize = 20;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [c, list] = await Promise.all([paymentsApi.config(),
        paymentsApi.list({ status: statusFilter, q: search.trim(), limit: pageSize, offset })]);
      setCfg(c);
      setEnvironment(c.environment);
      setEnabled(c.enabled);
      setClientKey(c.clientKey);
      setOrders(list.items);
      setTotal(list.total);
      setError(null);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search, offset]);

  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    setSaving(true);
    try {
      const c = await paymentsApi.updateConfig({
        environment, enabled, clientKey,
        ...(serverKey ? { serverKey } : {}),
        ...(signatureSecret ? { signatureSecret } : {}),
      });
      setCfg(c);
      setServerKey("");
      setSignatureSecret("");
      toast("Konfigurasi gateway tersimpan");
    } catch (e) {
      toast(errMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const refund = async (o: PaymentOrder) => {
    const remaining = o.amountMinor - (o.refundAmountMinor ?? 0);
    if (!window.confirm(`Refund ${rp(remaining)} ke ${o.email}? Status final dari webhook gateway.`)) return;
    try {
      await paymentsApi.refund(o.orderId, "Refund oleh admin");
      toast("Refund diajukan ke gateway");
      void load();
    } catch (e) {
      toast(errMessage(e));
    }
  };

  if (loading && !cfg) return <LoadingView label="Memuat pembayaran…" />;
  if (error && !cfg) return <ErrorView error={error} onRetry={() => void load()} />;

  return (
    <>
      <div className="card-head">
        <div className="grow">
          <h2>Payments</h2>
          <p>
            Gateway lokal Midtrans Snap — Premium Rp49.000/bulan, checkout web
            QRIS/e-wallet/VA/kartu. Akun dan kredensial gateway dibuat pemilik;
            secret tersimpan terenkripsi dan tidak pernah ditampilkan lagi.
          </p>
        </div>
        <span className="badge plain">{cfg?.configured ? "Terkonfigurasi" : "Belum dikonfigurasi"}</span>
      </div>

      <section className="card">
        <h3>Konfigurasi Midtrans</h3>
        <p className="tiny">
          Webhook URL di dashboard Midtrans: <span className="mono">{cfg?.webhookUrl}</span>.
          Server Key untuk API, Signature Secret Key untuk verifikasi webhook
          (sejak Okt 2026 terpisah). Kosongkan secret untuk tidak mengubahnya.
        </p>
        <div className="toolbar">
          <div className="field">
            <label htmlFor="pg-env">Environment</label>
            <select id="pg-env" className="input" value={environment}
              onChange={(e) => setEnvironment(e.target.value)}>
              <option value="sandbox">Sandbox</option>
              <option value="production">Production</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="pg-client">Client Key</label>
            <input id="pg-client" className="input" value={clientKey}
              onChange={(e) => setClientKey(e.target.value)} placeholder="SB-Mid-client-…" />
          </div>
          <div className="field">
            <label htmlFor="pg-server">Server Key {cfg?.serverKeyMasked ? `(${cfg.serverKeyMasked})` : ""}</label>
            <input id="pg-server" className="input" type="password" value={serverKey}
              onChange={(e) => setServerKey(e.target.value)} placeholder="SB-Mid-server-…" autoComplete="off" />
          </div>
          <div className="field">
            <label htmlFor="pg-sig">Signature Secret {cfg?.signatureSecretMasked ? `(${cfg.signatureSecretMasked})` : ""}</label>
            <input id="pg-sig" className="input" type="password" value={signatureSecret}
              onChange={(e) => setSignatureSecret(e.target.value)} placeholder="Signature Secret Key" autoComplete="off" />
          </div>
        </div>
        <label className="switch">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          <span className="track" />
          <span>Aktifkan checkout</span>
        </label>
        <button type="button" className="btn" disabled={saving} onClick={() => void save()}>
          {saving ? "Menyimpan…" : "Simpan konfigurasi"}
        </button>
      </section>

      <section className="card">
        <div className="card-head">
          <div className="grow"><h3>Transaksi</h3>
            <p className="tiny">{total} order{search.trim() || statusFilter ? " cocok dengan filter" : ""}</p>
          </div>
          <input className="input" aria-label="Cari transaksi" type="search"
            placeholder="Cari email / order id…" value={search}
            onChange={(e) => { setSearch(e.target.value); setOffset(0); }} />
          <select className="input" aria-label="Filter status" value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setOffset(0); }}>
            <option value="">Semua status</option>
            {["pending", "paid", "failed", "expired", "cancelled", "refund_requested", "refunded", "partially_refunded"]
              .map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        {!orders.length ? (
          <EmptyView title="Belum ada transaksi" text="Order checkout Premium akan muncul di sini." />
        ) : (
          orders.map((o) => (
            <article key={o.orderId} className="support-item">
              <div className="meta">
                <b>{o.email}</b>
                <span className="badge plain">{o.status}</span>
                <span>{rp(o.amountMinor)}{(o.refundAmountMinor ?? 0) > 0
                  ? ` · refund ${rp(o.refundAmountMinor ?? 0)}` : ""}</span>
                <span className="tiny">{o.planId} · {o.paymentType || "—"} · {fmtDateTime(o.createdAt)}</span>
                <span className="tiny mono">{o.providerOrderId}</span>
                {o.status === "paid" || o.status === "partially_refunded" ? (
                  <button type="button" className="btn btn-sm" onClick={() => void refund(o)}>
                    {o.status === "partially_refunded" ? "Refund sisa" : "Refund"}
                  </button>
                ) : null}
              </div>
            </article>
          ))
        )}
        {total > pageSize ? (
          <div className="toolbar">
            <button type="button" className="btn btn-sm" disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - pageSize))}>← Sebelumnya</button>
            <span className="tiny">
              {offset + 1}–{Math.min(total, offset + orders.length)} dari {total}
            </span>
            <button type="button" className="btn btn-sm" disabled={offset + pageSize >= total}
              onClick={() => setOffset(offset + pageSize)}>Berikutnya →</button>
          </div>
        ) : null}
      </section>
    </>
  );
}
