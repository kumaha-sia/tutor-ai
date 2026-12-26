import { useCallback, useEffect, useState } from "react";
import {
  paymentsApi, type PaymentGatewayConfig, type PaymentOrder,
} from "../../infrastructure/api/payments";
import { EmptyView, ErrorView, LoadingView, Modal, planLabel } from "../../shared/components/ui";
import { errMessage, fmtDateTime, fmtNum } from "../../shared/lib/format";
import { useToast } from "../../shared/components/toast";

const rp = (n: number) => "Rp" + n.toLocaleString("id-ID");

/* Status transaksi: label Indonesia + warna semantik (audit 70 P1-3).
   Status tak dikenal tampil apa adanya (underscore jadi spasi), abu-abu. */
const STATUS_META: Record<string, { label: string; cls: string }> = {
  paid: { label: "Lunas", cls: "ok" },
  pending: { label: "Menunggu", cls: "warn" },
  failed: { label: "Gagal", cls: "bad" },
  expired: { label: "Kedaluwarsa", cls: "plain" },
  cancelled: { label: "Dibatalkan", cls: "plain" },
  refund_requested: { label: "Refund diajukan", cls: "warn" },
  refunded: { label: "Refund selesai", cls: "info" },
  partially_refunded: { label: "Refund sebagian", cls: "info" },
};
const statusMeta = (s: string) =>
  STATUS_META[s] ?? { label: s.replace(/_/g, " "), cls: "plain" };

const PAYMENT_TYPE_LABELS: Record<string, string> = {
  qris: "QRIS", gopay: "GoPay", ovo: "OVO", dana: "DANA",
  bank_transfer: "Transfer bank", credit_card: "Kartu kredit",
  echannel: "Mandiri Bill", cstore: "Gerai retail",
};
const paymentTypeLabel = (t: string) =>
  PAYMENT_TYPE_LABELS[t] ?? t.replace(/_/g, " ");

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
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [refunding, setRefunding] = useState<PaymentOrder | null>(null);
  const pageSize = 20;

  /* Pencarian di-debounce 350 ms (seperti Pengguna), bukan tiap ketikan. */
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setOffset(0);
    }, 350);
    return () => clearTimeout(t);
  }, [searchInput]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [c, list] = await Promise.all([paymentsApi.config(),
        paymentsApi.list({ status: statusFilter, q: search, limit: pageSize, offset })]);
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
      toast("Konfigurasi gateway tersimpan.", "ok");
    } catch (e) {
      toast(errMessage(e), "err");
    } finally {
      setSaving(false);
    }
  };

  if (loading && !cfg) return <LoadingView label="Memuat pembayaran…" />;
  if (error && !cfg) return <ErrorView error={error} onRetry={() => void load()} />;

  const refundRemaining = refunding
    ? refunding.amountMinor - (refunding.refundAmountMinor ?? 0)
    : 0;

  return (
    <>
      <div className="card-head">
        <div className="grow">
          <p>
            Gateway lokal Midtrans Snap — Premium Rp49.000/bulan, checkout web
            QRIS/e-wallet/VA/kartu. Akun dan kredensial gateway dibuat pemilik;
            secret tersimpan terenkripsi dan tidak pernah ditampilkan lagi.
          </p>
        </div>
        <span className={"badge " + (cfg?.configured ? "ok" : "warn")}>
          {cfg?.configured ? "Terkonfigurasi" : "Belum dikonfigurasi"}
        </span>
      </div>

      <section className="card">
        <h2 className="section-title">Konfigurasi Midtrans</h2>
        <p className="tiny">
          Webhook URL di dashboard Midtrans: <span className="mono">{cfg?.webhookUrl}</span>.
          Server Key untuk API, Signature Secret Key untuk verifikasi webhook
          (sejak Okt 2026 terpisah). Kosongkan secret untuk tidak mengubahnya.
        </p>
        <div className="toolbar" style={{ marginTop: 14 }}>
          <div className="field">
            <label htmlFor="pg-env">Lingkungan</label>
            <select id="pg-env" className="input" value={environment}
              onChange={(e) => setEnvironment(e.target.value)}>
              <option value="sandbox">Sandbox</option>
              <option value="production">Produksi</option>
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
        <div className="config-actions">
          <label className="switch">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
            <span className="track" />
            <span>Aktifkan checkout</span>
          </label>
          <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void save()}>
            {saving ? "Menyimpan…" : "Simpan konfigurasi"}
          </button>
        </div>
      </section>

      <section className="card" style={{ marginTop: 18 }}>
        <div className="card-head">
          <div className="grow"><h2 className="section-title">Transaksi</h2>
            <p className="tiny">{fmtNum(total)} order{search || statusFilter ? " cocok dengan filter" : ""}</p>
          </div>
          <input className="input filter-search" aria-label="Cari transaksi" type="search"
            placeholder="Cari email / order id…" value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)} />
          <select className="input filter-select" aria-label="Filter status" value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setOffset(0); }}>
            <option value="">Semua status</option>
            {Object.entries(STATUS_META)
              .map(([s, m]) => <option key={s} value={s}>{m.label}</option>)}
          </select>
        </div>
        {!orders.length ? (
          <EmptyView title="Belum ada transaksi" text="Order checkout Premium akan muncul di sini." />
        ) : (
          <div className="table-scroll">
            <table className="payments-table">
              <thead>
                <tr>
                  <th>Pengguna</th><th>Status</th><th className="num">Jumlah</th>
                  <th>Paket · metode</th><th>Waktu</th><th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => {
                  const st = statusMeta(o.status);
                  return (
                    <tr key={o.orderId}>
                      <td>
                        <b>{o.email}</b>
                        <span className="tiny mono block">{o.providerOrderId}</span>
                      </td>
                      <td><span className={"badge " + st.cls}>{st.label}</span></td>
                      <td className="num">
                        <b>{rp(o.amountMinor)}</b>
                        {(o.refundAmountMinor ?? 0) > 0 ? (
                          <span className="tiny block">refund {rp(o.refundAmountMinor ?? 0)}</span>
                        ) : null}
                      </td>
                      <td className="muted">{planLabel(o.planId)} · {o.paymentType ? paymentTypeLabel(o.paymentType) : "—"}</td>
                      <td className="muted nowrap">{fmtDateTime(o.createdAt)}</td>
                      <td>
                        {o.status === "paid" || o.status === "partially_refunded" ? (
                          <button type="button" className="btn btn-sm btn-danger"
                            aria-label={`Refund untuk ${o.email}`}
                            onClick={() => setRefunding(o)}>
                            {o.status === "partially_refunded" ? "Refund sisa" : "Refund"}
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {total > pageSize ? (
          <div className="pagination">
            <button type="button" className="btn btn-sm" disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - pageSize))}>← Sebelumnya</button>
            <span className="tiny">
              {offset + 1}–{Math.min(total, offset + orders.length)} dari {fmtNum(total)}
            </span>
            <button type="button" className="btn btn-sm" disabled={offset + pageSize >= total}
              onClick={() => setOffset(offset + pageSize)}>Berikutnya →</button>
          </div>
        ) : null}
      </section>

      {refunding ? (
        <Modal
          title="Refund transaksi?"
          bodyText={
            `Refund ${rp(refundRemaining)} ke ${refunding.email} ` +
            `(order ${refunding.providerOrderId}). Status final ditentukan ` +
            "webhook gateway; entitlement Premium dicabut server setelah " +
            "refund terkonfirmasi."
          }
          submitLabel="Ya, ajukan refund"
          danger
          onClose={() => setRefunding(null)}
          onSubmit={async () => {
            try {
              await paymentsApi.refund(refunding.orderId, "Refund oleh admin");
            } catch (e) {
              toast(errMessage(e), "err");
              throw e;
            }
            toast("Refund diajukan ke gateway.", "ok");
            void load();
          }}
        />
      ) : null}
    </>
  );
}
