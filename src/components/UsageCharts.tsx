"use client";
import { useState } from "react";

/**
 * Small dependency free charts for the usage page. Each is a single series in
 * the accent color, so no legend is needed; values are direct labelled and a
 * table with the same numbers sits next to every chart.
 */

export function HBarChart({
  rows,
  format,
  label,
}: {
  rows: { key: string; label: string; value: number | null; dot?: string; note?: string }[];
  format: (v: number) => string;
  label: string;
}) {
  const max = Math.max(0, ...rows.map((r) => r.value ?? 0));
  return (
    <ul className="space-y-2" aria-label={label}>
      {rows.map((r) => (
        <li key={r.key} className="grid grid-cols-[7.5rem_1fr] items-center gap-3 text-sm sm:grid-cols-[9rem_1fr]">
          <span className="flex min-w-0 items-center gap-1.5">
            {r.dot && <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: r.dot }} aria-hidden />}
            <span className="truncate">{r.label}</span>
          </span>
          <span className="flex min-w-0 items-center gap-2" title={r.value === null ? r.note ?? "No usage data" : `${r.label}: ${format(r.value)}`}>
            {r.value === null ? (
              <span className="text-xs text-muted">{r.note ?? "No usage data"}</span>
            ) : (
              <>
                <span
                  className="h-3 rounded-r-[4px] bg-accent transition-[width] hover:brightness-110"
                  style={{ width: max > 0 ? `max(2px, ${(r.value / max) * 75}%)` : "2px" }}
                />
                <span className="shrink-0 text-xs tabular-nums text-muted">{format(r.value)}</span>
                {r.note && <span className="truncate text-[11px] text-muted">{r.note}</span>}
              </>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function LineChart({
  points,
  format,
  label,
}: {
  points: { x: string; y: number }[];
  format: (v: number) => string;
  label: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640;
  const H = 200;
  const pad = { l: 8, r: 8, t: 16, b: 24 };
  const max = Math.max(...points.map((p) => p.y), 0) || 1;
  const n = points.length;
  const x = (i: number) => pad.l + (n <= 1 ? (W - pad.l - pad.r) / 2 : (i / (n - 1)) * (W - pad.l - pad.r));
  const y = (v: number) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.y).toFixed(1)}`).join(" ");
  const tickEvery = Math.max(1, Math.ceil(n / 6));
  const h = hover !== null ? points[hover] : null;

  if (n === 0) return <p className="text-sm text-muted">No debates in this period.</p>;

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full overflow-visible"
        role="img"
        aria-label={label}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          const i = Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (n - 1));
          setHover(Math.max(0, Math.min(n - 1, n <= 1 ? 0 : i)));
        }}
      >
        <line x1={pad.l} x2={W - pad.r} y1={y(0)} y2={y(0)} stroke="var(--border)" />
        <line x1={pad.l} x2={W - pad.r} y1={y(max)} y2={y(max)} stroke="var(--border)" strokeDasharray="2 4" />
        <text x={pad.l} y={y(max) - 4} fontSize="10" fill="var(--muted)">
          {format(max)}
        </text>
        {points.map((p, i) =>
          i % tickEvery === 0 || i === n - 1 ? (
            <text key={p.x} x={x(i)} y={H - 6} fontSize="10" fill="var(--muted)" textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"}>
              {p.x.slice(5)}
            </text>
          ) : null,
        )}
        <path d={d} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {n <= 45 &&
          points.map((p, i) =>
            p.y > 0 ? <circle key={p.x} cx={x(i)} cy={y(p.y)} r="3" fill="var(--accent)" stroke="var(--surface)" strokeWidth="2" /> : null,
          )}
        {h && hover !== null && (
          <>
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={y(0)} stroke="var(--muted)" strokeDasharray="2 3" />
            <circle cx={x(hover)} cy={y(h.y)} r="5" fill="var(--accent)" stroke="var(--surface)" strokeWidth="2" />
          </>
        )}
      </svg>
      {h && hover !== null && (
        <div
          className="pointer-events-none absolute top-0 -translate-x-1/2 rounded-md border border-line bg-surface px-2 py-1 text-xs shadow"
          style={{ left: `${(x(hover) / W) * 100}%` }}
        >
          <div className="text-muted">{h.x}</div>
          <div className="font-medium tabular-nums">{format(h.y)}</div>
        </div>
      )}
    </div>
  );
}
