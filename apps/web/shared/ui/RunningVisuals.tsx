"use client";

import { cn } from "@shared/lib/utils";

/**
 * 几何跑鞋侧面轮廓 SVG（中底带真实寿命百分比能量槽）。
 * 严格使用主题 CSS 变量，日/夜模式自适应。
 */
export function ShoeWearSvg({
  pct,
  warn = false,
  className,
}: {
  readonly pct: number;
  readonly warn?: boolean;
  readonly className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, pct));
  const fillWidth = (clamped / 100) * 62;
  const fillColor = warn ? "var(--color-fill-warm)" : "var(--color-fill-recovery)";

  return (
    <svg
      viewBox="0 0 88 40"
      data-shoe-wear
      aria-hidden="true"
      className={cn("h-9 w-20 shrink-0 select-none", className)}
    >
      <path
        d="M12 24 L20 11 C22 14 27 16 33 14 L40 9 L55 18 C64 20 75 21 78 26 L78 29 L12 29 Z"
        fill="var(--color-primary)"
        fillOpacity={0.1}
        stroke={warn ? "var(--color-domain-warm)" : "var(--color-primary)"}
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <rect x="11" y="29" width="68" height="6" rx="3" fill="var(--color-surface-overlay)" />
      {fillWidth > 0 ? <rect x="14" y="30.5" width={fillWidth} height="3" rx="1.5" fill={fillColor} /> : null}
      <path
        d="M36 16 L43 20 M42 14 L48 18"
        stroke={warn ? "var(--color-domain-warm)" : "var(--color-primary)"}
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * 四距离 PB 几何勋章 SVG（5K / 10K / 半马 / 全马）。
 */
export function DistanceMedalSvg({
  code,
  achieved,
}: {
  readonly code: string;
  readonly achieved: boolean;
}) {
  const stroke = achieved ? "var(--color-fill-recovery)" : "var(--color-border-strong)";
  const fill = achieved ? "var(--color-fill-recovery)" : "var(--color-surface-overlay)";

  return (
    <svg viewBox="0 0 36 36" aria-hidden="true" className="size-8 shrink-0 select-none">
      <polygon
        points="18,2 31,9.5 31,26.5 18,34 5,26.5 5,9.5"
        fill={fill}
        fillOpacity={achieved ? 0.16 : 0.7}
        stroke={stroke}
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <text
        x="18"
        y="21.5"
        textAnchor="middle"
        fill={achieved ? "var(--color-domain-recovery)" : "var(--color-text-muted)"}
        fontSize="12.5"
        fontWeight="700"
      >
        {code}
      </text>
    </svg>
  );
}

/**
 * 4 阶段备赛路径图：节点连线 + 当前阶段高亮坐标点。
 */
export function PhaseTrackDiagram({
  phases,
}: {
  readonly phases: readonly {
    readonly name: string;
    readonly label: string;
    readonly start_date: string;
    readonly is_current: boolean;
  }[];
}) {
  const phaseLimit = 4;
  const current = phases.findIndex((phase) => phase.is_current);
  // Keep one completed phase for context when possible, then show what's next.
  const start = Math.min(Math.max(0, current - 1), Math.max(0, phases.length - phaseLimit));
  const items = phases.slice(start, start + phaseLimit);
  if (items.length === 0) return null;
  const currentIdx = current < 0 ? -1 : current - start;
  const progressPct = currentIdx > 0 ? 100 * currentIdx / (items.length - 1) : 0;

  return (
    <div className="pt-1" data-testid="home-phase-track">
      <div className="relative grid place-items-center" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }} aria-hidden="true">
        <div className="absolute inset-y-0" style={{ insetInline: `${50 / items.length}%` }}>
        <div className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-surface-overlay" />
        {currentIdx >= 0 ? (
          <div
            style={{ width: `${progressPct}%` }}
            className="absolute left-0 top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-fill-recovery transition-[width] duration-300"
          />
        ) : null}
        </div>
        {items.map((phase, idx) => {
          const passed = currentIdx > idx;
          return (
            <span
              key={`${phase.start_date}:${phase.name}`}
              className={cn(
                "relative z-10 block rounded-full transition-colors",
                phase.is_current
                  ? "size-3 bg-fill-recovery ring-4 ring-tint-recovery"
                  : passed
                    ? "size-2.5 bg-fill-recovery"
                    : "size-2 bg-border-strong",
              )}
            />
          );
        })}
      </div>
      <div className="mt-1.5 grid text-center" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
        {items.map((phase) => (
          <span
            key={`${phase.start_date}:${phase.name}`}
            aria-current={phase.is_current ? "step" : undefined}
            className={cn(
              "truncate text-caption1",
              phase.is_current ? "font-semibold text-domain-recovery" : "text-text-muted",
            )}
          >
            {phase.label}
          </span>
        ))}
      </div>
    </div>
  );
}
