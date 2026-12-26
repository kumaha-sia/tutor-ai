import { Icon, type IconName } from "../../../shared/components/Icon";

function Sparkline({ values, color }: { values: number[]; color: string }) {
  const w = 118;
  const h = 44;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const pts = values.map(
    (v, i) =>
      [
        (i / (values.length - 1)) * w,
        h - 4 - ((v - min) / Math.max(max - min, 1)) * (h - 10),
      ] as const,
  );
  const line = "M" + pts.map((p) => p.map((n) => n.toFixed(1)).join(",")).join(" L");
  return (
    <svg className="kpi-spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
      <path d={`${line} L${w},${h} L0,${h} Z`} fill={color} opacity="0.20" />
      <path d={line} fill="none" stroke={color} strokeWidth="2.2" strokeLinejoin="round" />
    </svg>
  );
}

export function KpiCard({
  cls, icon, label, value, sub, spark, sparkColor,
}: {
  cls: string;
  icon: IconName;
  label: string;
  value: string;
  sub: string;
  spark?: number[] | null;
  sparkColor?: string;
}) {
  return (
    <div className={"card kpi " + cls}>
      <div className="kpi-top">
        <div className="kpi-icon">
          <Icon name={icon} />
        </div>
        <span className="kpi-label">{label}</span>
      </div>
      <div className="kpi-value">{value}</div>
      <div className="kpi-sub">{sub}</div>
      {spark && spark.length > 1 && sparkColor ? (
        <Sparkline values={spark} color={sparkColor} />
      ) : null}
    </div>
  );
}
