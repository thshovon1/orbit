import { memo, useId, useMemo, useRef, useState } from "react";
import { cx } from "./kit";

/** Monotone cubic path through points (no overshoot, so 0–100% data never dips below 0). */
function monotonePath(pts: [number, number][]) {
  const n = pts.length;
  if (n < 2) return n ? `M${pts[0][0]},${pts[0][1]}` : "";
  const dx: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(pts[i + 1][0] - pts[i][0]);
    m.push((pts[i + 1][1] - pts[i][1]) / (dx[i] || 1));
  }
  const t: number[] = [m[0]];
  for (let i = 1; i < n - 1; i++) t.push(m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2);
  t.push(m[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      t[i] = t[i + 1] = 0;
      continue;
    }
    const a = t[i] / m[i];
    const b = t[i + 1] / m[i];
    const h = a * a + b * b;
    if (h > 9) {
      const s = 3 / Math.sqrt(h);
      t[i] = s * a * m[i];
      t[i + 1] = s * b * m[i];
    }
  }
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += `C${pts[i][0] + h},${pts[i][1] + t[i] * h} ${pts[i + 1][0] - h},${pts[i + 1][1] - t[i + 1] * h} ${pts[i + 1][0]},${pts[i + 1][1]}`;
  }
  return d;
}

export interface AreaChartProps {
  data: { t: number; v: number | null }[];
  height?: number;
  min?: number;
  max?: number;
  unit?: string;
  format?: (v: number) => string;
  color?: string; // css color; defaults to accent
  label: string; // for a11y + tooltip
  className?: string;
  gridLines?: number;
}

/** Single-series live area chart with a crosshair + tooltip on hover. */
export const AreaChart = memo(function AreaChart({ data, height = 140, min = 0, max, unit = "", format, color = "var(--a)", label, className, gridLines = 3 }: AreaChartProps) {
  const id = useId().replace(/:/g, "");
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const W = 600;
  const H = height;
  const padT = 8;
  const padB = 4;
  const pts = data.filter((d) => d.v !== null && Number.isFinite(d.v)) as { t: number; v: number }[];
  const hi = max ?? Math.max(1, ...pts.map((p) => p.v)) * 1.15;
  const lo = min;
  const fmt = format ?? ((v: number) => `${v.toFixed(v < 10 ? 1 : 0)}${unit}`);
  const xy = useMemo(() => {
    const n = pts.length;
    return pts.map((p, i) => [n <= 1 ? W : (i / (n - 1)) * W, padT + (1 - (p.v - lo) / (hi - lo || 1)) * (H - padT - padB)] as [number, number]);
  }, [pts, hi, lo, H]);
  const line = monotonePath(xy);
  const area = xy.length ? `${line}L${W},${H}L0,${H}Z` : "";
  const last = xy[xy.length - 1];
  const hp = hover !== null ? xy[hover] : null;

  const onMove = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    if (!xy.length) return;
    let best = 0;
    for (let i = 1; i < xy.length; i++) if (Math.abs(xy[i][0] - x) < Math.abs(xy[best][0] - x)) best = i;
    setHover(best);
  };

  return (
    <div className={cx("relative", className)}>
      <svg
        ref={ref}
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="block w-full overflow-visible"
        style={{ height: H }}
        role="img"
        aria-label={`${label}: latest ${pts.length ? fmt(pts[pts.length - 1].v) : "no data"}`}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id={`g${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity=".32" />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {Array.from({ length: gridLines }, (_, i) => {
          const y = padT + ((i + 1) / (gridLines + 1)) * (H - padT - padB);
          return <line key={i} x1="0" x2={W} y1={y} y2={y} stroke="var(--line)" strokeDasharray="2 4" vectorEffect="non-scaling-stroke" />;
        })}
        {area && <path d={area} fill={`url(#g${id})`} />}
        {line && <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
        {hp && <line x1={hp[0]} x2={hp[0]} y1={0} y2={H} stroke="var(--line-2)" vectorEffect="non-scaling-stroke" />}
      </svg>
      {/* dots drawn in HTML so they stay round under preserveAspectRatio=none */}
      {last && hover === null && (
        <span className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-[var(--panel-solid)]" style={{ left: `${(last[0] / W) * 100}%`, top: last[1], background: color }}>
          <span className="absolute inset-0 animate-ping rounded-full opacity-50" style={{ background: color }} />
        </span>
      )}
      {hp && hover !== null && (
        <>
          <span className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-[var(--panel-solid)]" style={{ left: `${(hp[0] / W) * 100}%`, top: hp[1], background: color }} />
          <div
            className="pointer-events-none absolute z-10 -translate-y-full rounded-lg border border-line-2 bg-panel-solid px-2 py-1 text-[11px] whitespace-nowrap shadow-lg"
            style={{ left: `clamp(0px, calc(${(hp[0] / W) * 100}% - 40px), calc(100% - 96px))`, top: Math.max(0, hp[1] - 10) }}
          >
            <div className="tabular font-semibold text-fg">{fmt(pts[hover].v)}</div>
            <div className="text-faint">{new Date(pts[hover].t).toLocaleTimeString()}</div>
          </div>
        </>
      )}
      {!pts.length && <div className="absolute inset-0 grid place-items-center text-xs text-faint">Collecting samples…</div>}
    </div>
  );
});

/** Radial gauge for one value in 0..1. */
export const Ring = memo(function Ring({ value, size = 92, stroke = 9, color, children, label }: { value: number; size?: number; stroke?: number; color?: string; children?: React.ReactNode; label: string }) {
  const id = useId().replace(/:/g, "");
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  return (
    <div className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }} role="meter" aria-valuenow={Math.round(v * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <svg width={size} height={size} className="-rotate-90">
        <defs>
          <linearGradient id={`r${id}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={color ?? "var(--a)"} />
            <stop offset="1" stopColor={color ?? "var(--a2)"} />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--panel-3)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={`url(#r${id})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v)}
          style={{ transition: "stroke-dashoffset .8s cubic-bezier(.22,1,.36,1)" }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
    </div>
  );
});

/** Tiny trend line for stat tiles (decorative; the tile carries the number). */
export const Sparkline = memo(function Sparkline({ values, className, color = "var(--a)", max }: { values: number[]; className?: string; color?: string; max?: number }) {
  const W = 120;
  const H = 32;
  const v = values.filter(Number.isFinite);
  if (v.length < 2) return <div className={className} style={{ height: H }} />;
  const hi = max ?? Math.max(...v) * 1.1;
  const lo = Math.min(0, ...v);
  const pts = v.map((x, i) => [(i / (v.length - 1)) * W, H - 2 - ((x - lo) / (hi - lo || 1)) * (H - 4)] as [number, number]);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={cx("block w-full", className)} style={{ height: H }} aria-hidden>
      <path d={monotonePath(pts)} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinecap="round" />
    </svg>
  );
});

/** Horizontal bar list (one hue, magnitude only) with per-bar hover title. */
export function BarList({ items, max, format }: { items: { label: string; value: number }[]; max?: number; format: (v: number) => string }) {
  const hi = max ?? Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="space-y-2">
      {items.map((it) => (
        <div key={it.label} className="group grid grid-cols-[52px_1fr_64px] items-center gap-3 text-xs" title={`${it.label}: ${format(it.value)}`}>
          <span className="text-muted">{it.label}</span>
          <div className="h-2 overflow-hidden rounded-full bg-panel-3">
            <div className="h-full rounded-full bg-accent transition-[width] duration-700 ease-[var(--ease-spring)] group-hover:brightness-125" style={{ width: `${(it.value / hi) * 100}%` }} />
          </div>
          <span className="tabular text-right text-fg">{format(it.value)}</span>
        </div>
      ))}
    </div>
  );
}
