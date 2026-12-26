/* Grafik area SVG buatan sendiri dari daily[] (tanpa library chart):
   menit voice gradien violet-magenta-coral (sumbu KIRI) + pengguna
   aktif oranye (sumbu KANAN) — dua seri beda skala, masing-masing
   dinormalisasi ke maksimumnya dan sumbunya dilabeli eksplisit agar
   tinggi garis tidak dibaca sebanding antarseri (audit 70 P0-4).
   Tooltip hover & fokus keyboard per titik. Props-only. */
import { useRef, useState } from "react";
import type { DailyPoint } from "../../../domain/types";
import { EmptyView } from "../../../shared/components/ui";
import { fmtCompact, fmtDate, fmtNum } from "../../../shared/lib/format";

type Pt = readonly [number, number];

function smoothPath(pts: Pt[]): string {
  if (pts.length < 2) return "";
  const first = pts[0]!;
  let d = `M${first[0].toFixed(1)},${first[1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[Math.min(pts.length - 1, i + 2)]!;
    const lo = Math.min(p1[1], p2[1]);
    const hi = Math.max(p1[1], p2[1]);
    const clampY = (y: number) => Math.min(hi, Math.max(lo, y));
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = clampY(p1[1] + (p2[1] - p0[1]) / 6);
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = clampY(p2[1] - (p3[1] - p1[1]) / 6);
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
}

const W = 860;
const H = 320;
const PAD_L = 52;
const PAD_R = 58; /* ruang label sumbu kanan (pengguna aktif) */
const PAD_T = 18;
const PAD_B = 34;

export function VoiceChart({ daily }: { daily: DailyPoint[] }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);

  if (!daily.length) {
    return (
      <div className="chart-wrap">
        <EmptyView
          title="Belum ada data harian"
          text="API tidak mengembalikan deret harian untuk rentang ini."
        />
      </div>
    );
  }

  const iw = W - PAD_L - PAD_R;
  const ih = H - PAD_T - PAD_B;
  const maxVoice = Math.max(...daily.map((d) => d.voiceMinutes), 1);
  const maxUsers = Math.max(...daily.map((d) => d.activeUsers), 1);
  const x = (i: number) => PAD_L + (daily.length === 1 ? iw / 2 : (i / (daily.length - 1)) * iw);
  const yV = (v: number) => PAD_T + ih - (v / maxVoice) * ih;
  const yU = (v: number) => PAD_T + ih - (v / maxUsers) * ih;
  const vPts: Pt[] = daily.map((d, i) => [x(i), yV(d.voiceMinutes)] as const);
  const uPts: Pt[] = daily.map((d, i) => [x(i), yU(d.activeUsers)] as const);
  const step = Math.max(1, Math.ceil(daily.length / 7));
  const hovered = hover !== null ? daily[hover] : undefined;
  const rect = wrapRef.current?.getBoundingClientRect();

  return (
    <div className="chart-wrap" ref={wrapRef}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Grafik menit voice (sumbu kiri) dan pengguna aktif (sumbu kanan) harian; dua skala terpisah">
        <defs>
          <linearGradient id="voiceGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#8b5cf6" />
            <stop offset="55%" stopColor="#d946ef" />
            <stop offset="100%" stopColor="#fb7185" />
          </linearGradient>
          <linearGradient id="voiceFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#a855f7" stopOpacity=".55" />
            <stop offset="100%" stopColor="#f43f5e" stopOpacity=".04" />
          </linearGradient>
        </defs>
        {[0, 1, 2, 3, 4].map((g) => {
          const gy = PAD_T + ih - (g / 4) * ih;
          return (
            <g key={g}>
              <line x1={PAD_L} x2={W - PAD_R} y1={gy} y2={gy} stroke="rgba(129,140,248,.14)" />
              <text x={PAD_L - 9} y={gy + 4} textAnchor="end" fill="#c4b5fd" fontSize="11.5">
                {fmtCompact((maxVoice * g) / 4)}
              </text>
              <text x={W - PAD_R + 9} y={gy + 4} textAnchor="start" fill="#fdba74" fontSize="11.5">
                {fmtCompact((maxUsers * g) / 4)}
              </text>
            </g>
          );
        })}
        <text x={PAD_L} y={PAD_T - 6} textAnchor="start" fill="#c4b5fd" fontSize="11" fontWeight="700">
          menit voice
        </text>
        <text x={W - 2} y={PAD_T - 6} textAnchor="end" fill="#fdba74" fontSize="11" fontWeight="700">
          pengguna aktif
        </text>
        {daily.map((d, i) =>
          i % step === 0 || i === daily.length - 1 ? (
            <text
              key={d.date + i} x={x(i)} y={H - 10} textAnchor="middle"
              fill="#9399c9" fontSize="11.5"
            >
              {fmtDate(d.date).replace(/ \d{4}$/, "")}
            </text>
          ) : null,
        )}
        <path
          d={smoothPath(vPts) + ` L${x(daily.length - 1)},${PAD_T + ih} L${x(0)},${PAD_T + ih} Z`}
          fill="url(#voiceFill)"
        />
        <path d={smoothPath(vPts)} fill="none" stroke="url(#voiceGrad)" strokeWidth="3" strokeLinecap="round" />
        <path d={smoothPath(uPts)} fill="none" stroke="#fb923c" strokeWidth="2.2" opacity=".92" strokeLinecap="round" />
        {daily.map((d, i) => (
          <g key={d.date + i}>
            <circle
              cx={x(i)} cy={yV(d.voiceMinutes)} r="5" fill="#fff" stroke="#d946ef"
              strokeWidth="2.5" tabIndex={0} opacity={hover === i ? 1 : 0}
              onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(i)} onBlur={() => setHover(null)}
            >
              <title>
                {`${fmtDate(d.date)}: ${fmtNum(d.voiceMinutes)} menit voice, ${fmtNum(d.activeUsers)} pengguna aktif`}
              </title>
            </circle>
            <rect
              x={x(i) - iw / Math.max(daily.length, 1) / 2} y={PAD_T}
              width={iw / Math.max(daily.length, 1)} height={ih} fill="transparent"
              onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
            />
          </g>
        ))}
      </svg>
      {hovered && rect ? (
        <div
          className="chart-tip show"
          style={{
            left: Math.min(
              Math.max((x(hover!) / W) * rect.width - 70, 4),
              Math.max(rect.width - 165, 4),
            ),
            top: Math.max((yV(hovered.voiceMinutes) / H) * rect.height - 96, 2),
          }}
        >
          <div className="tiny">{fmtDate(hovered.date)}</div>
          <b>{fmtNum(Math.round(hovered.voiceMinutes * 10) / 10)} menit voice</b>
          <div className="small muted">{fmtNum(hovered.activeUsers)} pengguna aktif</div>
        </div>
      ) : null}
      <p className="tiny chart-scale-note">
        Dua skala terpisah: garis gradien dibaca pada sumbu kiri (menit voice),
        garis oranye pada sumbu kanan (pengguna aktif) — tinggi kedua garis
        tidak sebanding satu sama lain.
      </p>
    </div>
  );
}
