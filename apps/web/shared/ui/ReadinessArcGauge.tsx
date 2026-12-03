import { cn } from "@shared/lib/utils";
import { NO_VALUE } from "@shared/lib/use-data-state";

export type ReadinessArcLevel = "high" | "moderate" | "recovery" | "rest" | null | undefined;

export interface ReadinessArcGaugeProps {
  readonly score: number | null | undefined;
  readonly level?: ReadinessArcLevel;
  readonly size?: number;
  readonly surface?: "light" | "dark";
  readonly className?: string;
}

const ARC_COLOR: Record<Exclude<ReadinessArcLevel, null | undefined>, string> = {
  high: "stroke-[var(--color-fill-recovery)]",
  moderate: "stroke-[var(--color-fill-recovery)]",
  recovery: "stroke-[var(--color-fill-warm)]",
  rest: "stroke-[var(--color-error)]",
};

/**
 * 240° 开放式径向圆弧就绪度仪（Design System 4.0）：
 * 默认使用晴空蓝主仪表弧，仅在需恢复 / 需休整时切换暖琥珀或危险红。
 */
export function ReadinessArcGauge({
  score,
  level,
  size = 104,
  surface = "light",
  className,
}: ReadinessArcGaugeProps) {
  const isDark = surface === "dark";
  const strokeWidth = 9;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const arcFraction = 240 / 360;
  const arcLength = circumference * arcFraction;
  const gapLength = circumference - arcLength;

  const hasScore = score != null && Number.isFinite(score);
  const clamped = hasScore ? Math.max(0, Math.min(100, score)) : 0;
  const activeLength = arcLength * (clamped / 100);
  const strokeClass =
    level && level in ARC_COLOR
      ? ARC_COLOR[level]
      : "stroke-[var(--color-fill-recovery)]";

  return (
    <div
      className={cn("relative inline-grid shrink-0 place-items-center select-none", className)}
      style={{ width: size, height: size }}
      role="img"
      aria-label={hasScore ? `今日就绪度 ${Math.round(clamped)} 分（满分 100）` : "今日就绪度未评估"}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="rotate-[150deg] overflow-visible"
        aria-hidden="true"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={`${arcLength} ${gapLength}`}
          className={isDark ? "stroke-[var(--color-border-dark)]" : "stroke-[var(--color-surface-active)]"}
        />
        {hasScore ? (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={`${arcLength} ${circumference}`}
            strokeDashoffset={arcLength - activeLength}
            style={{ "--arc-total": `${arcLength}` } as React.CSSProperties}
            className={cn("arc-sweep", strokeClass)}
          />
        ) : null}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center pt-1">
        <span
          className={cn(
            "num leading-none font-bold tracking-tight",
            hasScore
              ? size >= 112
                ? "text-metric-xl"
                : size >= 100
                  ? "text-display-md"
                  : "text-metric-lg"
              : "text-title3",
            isDark ? "text-on-dark" : "text-text-primary",
          )}
        >
          {hasScore ? Math.round(clamped) : NO_VALUE}
        </span>
        <span className={cn("mt-1 text-caption1 leading-none", isDark ? "text-on-dark-soft" : "text-text-muted")}>
          就绪度
        </span>
      </div>
    </div>
  );
}
