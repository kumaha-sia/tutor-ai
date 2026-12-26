/* Grafik bar harian satu seri terpilih dari daily[] nyata (tanpa
   library chart, sekeluarga VoiceChart). Hari yang tidak dikirim
   server tidak digambar; bar nol tetap digambar sebagai garis dasar
   dengan tooltip 0 agar tidak terbaca hilang. Props-only. */
import { useState } from "react";
import type { DailyModel, DailySeriesKey } from "../../../domain/analytics";
import { DAILY_SERIES } from "../../../domain/analytics";
import { EmptyView } from "../../../shared/components/ui";
import { fmtDate, fmtNum } from "../../../shared/lib/format";

const W = 860;
const H = 280;
const PAD_L = 52;
const PAD_R = 16;
const PAD_T = 18;
const PAD_B = 34;

export function DailyChart({ daily }: { daily: DailyModel }) {
  const [series, setSeries] = useState<DailySeriesKey>("activeUsers");
  const [hover, setHover] = useState<number | null>(null);

  if (!daily.rows.length) {
    return (
      <EmptyView
        title="Belum ada data harian"
        text="API tidak mengembalikan deret harian untuk rentang ini."
      />
    );
  }

  const iw = W - PAD_L - PAD_R;
  const ih = H - PAD_T - PAD_B;
  const max = Math.max(daily.max[series], 1);
  const slot = iw / daily.rows.length;
  const barW = Math.max(2, Math.min(34, slot * 0.62));
  const x = (i: number) => PAD_L + slot * i + slot / 2;
  const y = (v: number) => PAD_T + ih - (v / max) * ih;
  const step = Math.max(1, Math.ceil(daily.rows.length / 7));
  const hovered = hover !== null ? daily.rows[hover] : undefined;
  const seriesLabel = DAILY_SERIES.find((s) => s.key === series)?.label ?? series;

  return (
    <>
      <div className="segmented analytics-series" role="group" aria-label="Seri grafik harian">
        {DAILY_SERIES.map((s) => (
          <button
            key={s.key} type="button" className={s.key === series ? "active" : ""}
            aria-pressed={s.key === series}
            onClick={() => setSeries(s.key)}
          >
            {s.label}
          </button>
        ))}
      </div>
      <div className="chart-wrap">
        <svg
          viewBox={`0 0 ${W} ${H}`} role="img"
          aria-label={`Grafik ${seriesLabel} per hari`}
        >
          <defs>
            <linearGradient id="analyticsBar" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#a855f7" />
              <stop offset="100%" stopColor="#f43f5e" stopOpacity=".55" />
            </linearGradient>
          </defs>
          {[0, 1, 2, 3, 4].map((g) => {
            const gy = PAD_T + ih - (g / 4) * ih;
            return (
              <g key={g}>
                <line x1={PAD_L} x2={W - PAD_R} y1={gy} y2={gy} stroke="rgba(129,140,248,.14)" />
                <text x={PAD_L - 9} y={gy + 4} textAnchor="end" fill="#767cb0" fontSize="11.5">
                  {fmtNum(Math.round((max * g) / 4))}
                </text>
              </g>
            );
          })}
          {daily.rows.map((d, i) => {
            const v = d[series];
            const top = y(v);
            return (
              <g key={d.date}>
                <rect
                  x={x(i) - barW / 2} y={v > 0 ? top : PAD_T + ih - 2}
                  width={barW} height={v > 0 ? PAD_T + ih - top : 2}
                  rx={Math.min(5, barW / 2)}
                  fill={hover === i ? "#e879f9" : "url(#analyticsBar)"}
                  opacity={hover === null || hover === i ? 1 : 0.55}
                >
                  <title>{`${fmtDate(d.date)}: ${fmtNum(v)} ${seriesLabel.toLowerCase()}`}</title>
                </rect>
                <rect
                  x={PAD_L + slot * i} y={PAD_T} width={slot} height={ih} fill="transparent"
                  tabIndex={0}
                  onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(i)} onBlur={() => setHover(null)}
                >
                  <title>{`${fmtDate(d.date)}: ${fmtNum(v)} ${seriesLabel.toLowerCase()}`}</title>
                </rect>
                {i % step === 0 || i === daily.rows.length - 1 ? (
                  <text
                    x={x(i)} y={H - 10} textAnchor="middle" fill="#767cb0" fontSize="11.5"
                  >
                    {fmtDate(d.date).replace(/ \d{4}$/, "")}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
        {hovered ? (
          <div
            className="chart-tip show"
            style={{
              left: `calc(${(x(hover!) / W) * 100}% - 70px)`,
              top: 2,
            }}
          >
            <div className="tiny">{fmtDate(hovered.date)}</div>
            <b>{fmtNum(hovered[series])}</b>
            <div className="small muted">{seriesLabel}</div>
          </div>
        ) : null}
      </div>
      <div className="chart-stats analytics-totals">
        {DAILY_SERIES.map((s) => (
          <div key={s.key} className="chart-stat">
            <div className="lbl">Total {s.label.toLowerCase()}</div>
            <div className="val">{fmtNum(daily.totals[s.key])}</div>
          </div>
        ))}
      </div>
    </>
  );
}
