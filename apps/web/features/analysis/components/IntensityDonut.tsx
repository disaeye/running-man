"use client";

import { cn } from "@shared/lib/utils";

export interface IntensityDonutSegment {
  readonly key: string;
  readonly label: string;
  readonly pct: number;
  readonly colorVar: string;
  readonly dotClass: string;
  readonly subLabel?: string;
}

interface IntensityDonutProps {
  readonly segments: readonly IntensityDonutSegment[];
  readonly lowPct: number;
  readonly ariaLabel?: string;
}

/**
 * 心率五区强度环形分布图（SVG 圆环 + 80/20 黄金低强度中心读数 + 五区图例）。
 */
export function IntensityDonut({
  segments,
  lowPct,
  ariaLabel = "心率五区强度环形分布",
}: IntensityDonutProps) {
  const size = 148;
  const strokeWidth = 18;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const total = Math.max(1, segments.reduce((sum, s) => sum + Math.max(0, s.pct), 0));
  const gap = segments.filter((s) => s.pct > 0).length > 1 ? 2.5 : 0;

  const arcs = segments.reduce<{ readonly items: { seg: IntensityDonutSegment; len: number; offset: number }[]; readonly offset: number }>(
    (state, seg) => {
      const frac = Math.max(0, seg.pct) / total;
      const rawLen = frac * circumference;
      const len = rawLen > gap ? rawLen - gap : rawLen;
      return {
        items: [...state.items, { seg, len, offset: -state.offset }],
        offset: state.offset + rawLen,
      };
    },
    { items: [], offset: 0 },
  ).items;

  const polarizedOk = lowPct >= 75;

  return (
    <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-[156px_1fr]">
      <div className="relative mx-auto grid size-[148px] shrink-0 place-items-center" role="img" aria-label={ariaLabel}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="var(--color-surface-overlay)"
            strokeWidth={strokeWidth}
          />
          {arcs.map(({ seg, len, offset }) =>
            seg.pct > 0 ? (
              <circle
                key={seg.key}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={seg.colorVar}
                strokeWidth={strokeWidth}
                strokeDasharray={`${len.toFixed(2)} ${circumference.toFixed(2)}`}
                strokeDashoffset={offset.toFixed(2)}
              />
            ) : null,
          )}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className={cn("num text-title1 font-bold leading-none", polarizedOk ? "text-domain-recovery" : "text-text-primary")}>
            {lowPct}%
          </span>
          <span className="mt-1 text-caption1 text-text-muted">Z1–Z2</span>
        </div>
      </div>

      <div className="space-y-1.5">
        {segments.map((seg) => (
          <div key={seg.key} className="flex items-center justify-between gap-2 text-caption1">
            <span className="flex min-w-0 items-center gap-2">
              <span className={cn("size-2.5 shrink-0 rounded-full", seg.dotClass)} aria-hidden="true" />
              <span className="truncate font-medium text-text-primary">{seg.label}</span>
              {seg.subLabel ? <span className="num text-text-muted">{seg.subLabel}</span> : null}
            </span>
            <span className="num shrink-0 font-semibold text-text-primary">{seg.pct}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}
