/* Halaman Analytics (docs/bmad/63, 66): funnel, retensi, event,
   deret harian, dan agregat push dari GET /v1/admin/analytics.
   Agregat saja — tidak ada drill-down per pengguna di halaman ini,
   dan tidak ada angka selain yang dikirim API (model murni di
   domain/analytics.ts menjaga denominator & suppressed jujur). */
import { useState } from "react";
import {
  eventRows,
  funnelStages,
  isAnalyticsEmpty,
  normalizeDaily,
  pctText,
  pushKindRows,
  pushStatusRows,
  registrationSourceRows,
  retentionDisplay,
  safeCount,
  type CountRow,
} from "../../domain/analytics";
import { EmptyView, ErrorView, LoadingView } from "../../shared/components/ui";
import { Icon } from "../../shared/components/Icon";
import { errMessage, fmtDateTime, fmtNum } from "../../shared/lib/format";
import { DailyChart } from "./components/DailyChart";
import { useAnalytics } from "./useAnalytics";

const RANGES = [7, 30, 90] as const;

function CountTable({
  title, rows, emptyText,
}: {
  title: string;
  rows: CountRow[];
  emptyText: string;
}) {
  return (
    <div className="analytics-subtable">
      <h3>{title}</h3>
      {rows.length ? (
        <ul className="analytics-count-list">
          {rows.map((r) => (
            <li key={r.key}>
              <span className="grow">
                {r.label}
                {r.label !== r.key ? <span className="tiny mono"> · {r.key}</span> : null}
              </span>
              <span className="muted small">{pctText(r.share)}</span>
              <b>{fmtNum(r.count)}</b>
            </li>
          ))}
        </ul>
      ) : (
        <p className="small muted">{emptyText}</p>
      )}
    </div>
  );
}

export function AnalyticsPage() {
  const [days, setDays] = useState<number>(30);
  const { loading, error, data, loadedDays, reload } = useAnalytics(days);

  const header = (
    <div className="card-head analytics-head">
      <div className="grow">
        <p>
          Corong aktivasi, retensi, event, dan push — agregat dari data operasional nyata.
          {data?.generatedAt ? ` Dihitung ${fmtDateTime(data.generatedAt)}.` : ""}
          {loading && data ? " Memuat rentang baru…" : ""}
        </p>
      </div>
      <div className="segmented" role="group" aria-label="Rentang hari analitik">
        {RANGES.map((d) => (
          <button
            key={d} type="button" className={d === days ? "active" : ""}
            aria-pressed={d === days}
            onClick={() => setDays(d)}
          >
            {d} hari
          </button>
        ))}
      </div>
      <button type="button" className="btn btn-ghost" disabled={loading} onClick={reload}>
        <Icon name="refresh" />
        <span>Muat ulang</span>
      </button>
    </div>
  );

  if (loading && !data) {
    return (
      <section className="card">
        {header}
        <LoadingView label="Memuat analitik dari server…" />
      </section>
    );
  }
  if (!data) {
    return (
      <section className="card">
        {header}
        <ErrorView error={error} onRetry={reload} />
      </section>
    );
  }

  const stages = funnelStages(data.funnel);
  const retention = retentionDisplay(data.retention);
  const events = eventRows(data.events);
  const daily = normalizeDaily(data.daily);
  const statusRows = pushStatusRows(data.push?.deliveriesByStatus);
  const kindRows = pushKindRows(data.push?.byKind);
  const sourceRows = registrationSourceRows(data.registrationsBySource);
  const rangeLabel = `${loadedDays ?? data.days ?? days} hari terakhir`;

  return (
    <>
      <section className="card analytics-top">
        {header}
        {error ? (
          <div className="alert error" role="alert">
            <Icon name="warn" />
            <span>
              Gagal memuat rentang {days} hari ({errMessage(error)}). Angka di bawah
              masih data {rangeLabel} sebelumnya.
            </span>
          </div>
        ) : null}
        {isAnalyticsEmpty(data) ? (
          <div className="alert info" role="status">
            <Icon name="chart" />
            <span>
              Belum ada aktivitas tercatat pada {rangeLabel}: corong, event, deret
              harian, dan push semuanya nol. Panel di bawah menampilkan nol apa
              adanya dari API, bukan perkiraan.
            </span>
          </div>
        ) : null}
        <p className="small muted">
          Corong dan retensi dihitung server dari tabel operasional (pengguna,
          onboarding, pelajaran, voice, pembayaran). Event hanya tercatat dari
          pengguna dengan persetujuan analitik aktif. Halaman ini agregat saja —
          tidak ada rincian per pengguna.
        </p>
      </section>

      <div className="grid-main analytics-grid">
        <section className="card" aria-label="Corong aktivasi">
          <div className="card-head">
            <div className="grow">
              <h2>Corong aktivasi</h2>
              <p>{rangeLabel} · konversi antar tahap dan dari total terdaftar</p>
            </div>
          </div>
          <ol className="funnel">
            {stages.map((s, i) => (
              <li key={s.key} className="funnel-stage">
                <div className="funnel-row">
                  <div className="grow">
                    <b>{s.label}</b>
                    <span className="tiny">{s.hint}</span>
                  </div>
                  <div className="funnel-count">{fmtNum(s.count)}</div>
                </div>
                <div className="funnel-bar" aria-hidden="true">
                  <div style={{ width: s.barPct + "%" }} />
                </div>
                <div className="funnel-meta small muted">
                  {i === 0 ? (
                    <span>Tahap awal (penyebut corong)</span>
                  ) : i === 1 ? null /* dariPrev == dariTerdaftar, jangan duplikat */
                  : s.fromPrev === null ? (
                    <span>Konversi dari tahap sebelumnya: — (tahap sebelumnya 0)</span>
                  ) : (
                    <span>
                      {pctText(s.fromPrev)} dari {stages[i - 1]?.label.toLowerCase()}
                    </span>
                  )}
                  {i === 0 ? null : (
                    <span>
                      {s.ofRegistered === null
                        ? "dari terdaftar: — (belum ada pendaftar)"
                        : `${pctText(s.ofRegistered)} dari terdaftar`}
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ol>
          <p className="tiny">
            Tahap lanjut bisa melebihi tahap awal bila aktivitas historis pengguna
            lama masuk rentang ini; persen ditampilkan apa adanya.
          </p>
        </section>

        <section className="card" aria-label="Retensi">
          <div className="card-head">
            <div className="grow">
              <h2>Retensi</h2>
              <p>Kembali aktif pada hari ke-1 / 7 / 30 setelah terdaftar</p>
            </div>
          </div>
          <div className="retention-grid">
            {retention.map((r) => (
              <div key={r.key} className="retention-card">
                <div className="lbl">{r.label}</div>
                {r.state === "ok" ? (
                  <>
                    <div className="retention-rate">{pctText(r.rate)}</div>
                    <p className="small muted">{r.note}</p>
                  </>
                ) : r.state === "suppressed" ? (
                  <>
                    <div className="retention-rate suppressed">Disembunyikan</div>
                    <p className="small muted">{r.note}</p>
                    <p className="tiny">
                      Eligible: {fmtNum(r.eligible)} · kembali: {fmtNum(r.retained)}
                    </p>
                  </>
                ) : (
                  <>
                    <div className="retention-rate suppressed">—</div>
                    <p className="small muted">{r.note}</p>
                  </>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>

      <section className="card analytics-block" aria-label="Aktivitas harian">
        <div className="card-head">
          <div className="grow">
            <h2>Aktivitas harian</h2>
            <p>
              Per hari pada {rangeLabel}
              {daily.allZero && daily.rows.length
                ? " · semua hari pada rentang ini nol"
                : ""}
            </p>
          </div>
        </div>
        <DailyChart daily={daily} />
      </section>

      <div className="analytics-grid-2">
        <section className="card" aria-label="Event produk">
          <div className="card-head">
            <div className="grow">
              <h2>Event produk</h2>
              <p>Hanya dari persetujuan analitik aktif · {rangeLabel}</p>
            </div>
          </div>
          {events.length ? (
            <div className="table-scroll">
              <table className="analytics-table">
                <thead>
                  <tr>
                    <th>Event</th>
                    <th className="num">Jumlah</th>
                    <th className="num">Pengguna</th>
                    <th className="num">Bagian</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((e) => (
                    <tr key={e.eventName}>
                      <td>
                        <span className="mono">{e.eventName}</span>
                        <div className="event-bar" aria-hidden="true">
                          <div style={{ width: e.barPct + "%" }} />
                        </div>
                      </td>
                      <td className="num">{fmtNum(e.count)}</td>
                      <td className="num">{fmtNum(e.users)}</td>
                      <td className="num">{pctText(e.share)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyView
              title="Belum ada event tercatat"
              text="Tidak ada event analitik pada rentang ini (event hanya dikirim bila persetujuan analitik pengguna aktif)."
            />
          )}
        </section>

        <section className="card" aria-label="Pendaftaran per source">
          <div className="card-head">
            <div className="grow">
              <h2>Pendaftaran per source</h2>
              <p>
                Atribusi UTM first-touch dari landing saat daftar · {rangeLabel}.
                “Langsung / tanpa UTM” berarti daftar tanpa kampanye.
              </p>
            </div>
          </div>
          <CountTable
            title="Source / medium / campaign"
            rows={sourceRows}
            emptyText="Belum ada pendaftaran pada rentang ini."
          />
        </section>

        <section className="card" aria-label="Push notifikasi">
          <div className="card-head">
            <div className="grow">
              <h2>Push notifikasi</h2>
              <p>Perangkat terdaftar dan agregat pengiriman · {rangeLabel}</p>
            </div>
          </div>
          <div className="push-devices">
            <div className="chart-stat">
              <div className="lbl">Perangkat terdaftar</div>
              <div className="val">{fmtNum(safeCount(data.push?.devices))}</div>
            </div>
            <div className="chart-stat">
              <div className="lbl">Perangkat aktif</div>
              <div className="val">{fmtNum(safeCount(data.push?.activeDevices))}</div>
            </div>
          </div>
          <CountTable
            title="Pengiriman per status"
            rows={statusRows}
            emptyText="Belum ada pengiriman push tercatat pada rentang ini."
          />
          <CountTable
            title="Pengiriman per jenis"
            rows={kindRows}
            emptyText="Belum ada pengiriman push tercatat pada rentang ini."
          />
          <p className="tiny">
            Token perangkat tidak pernah ditampilkan di admin. Status
            “dilewati / belum dikonfigurasi” berarti penyedia push belum
            diaktifkan; inbox in-app tetap berjalan.
          </p>
        </section>
      </div>
    </>
  );
}
