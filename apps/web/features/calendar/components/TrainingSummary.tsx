"use client";

import { cn } from "@shared/lib/utils";
import { PageCard } from "@shared/ui/Card";
import { NO_VALUE } from "@shared/lib/use-data-state";
import type { PeriodComparison, MetricKey, WeekDay } from "@features/calendar/lib/training-week";
import { periodLabel } from "@features/calendar/lib/training-week";
import { DailyLoadPulse } from "@features/calendar/components/DailyLoadPulse";

const ROWS: readonly {
  key: MetricKey;
  label: string;
  unit: string;
  digits: number;
  barColor: string;
  dotColor: string;
}[] = [
  { key: "sessions", label: "次数", unit: "次", digits: 0, barColor: "bg-fill-strain", dotColor: "bg-fill-strain" },
  { key: "distanceKm", label: "距离", unit: "km", digits: 1, barColor: "bg-fill-strain", dotColor: "bg-fill-strain" },
  { key: "durationMin", label: "时长", unit: "分钟", digits: 0, barColor: "bg-fill-recovery", dotColor: "bg-fill-recovery" },
  { key: "tss", label: "TSS", unit: "", digits: 0, barColor: "bg-fill-strain", dotColor: "bg-fill-strain" },
];

function familyText(family: string): string {
  if (family === "running") return "跑步";
  if (family === "strength") return "力量训练";
  if (family === "cycling") return "骑行";
  return "全部运动";
}

/**
 * 周期执行达成通栏：周视图下呈现 8:4 等高「4 项完成度 KPI + 7 日负荷脉冲柱图」。
 */
export function TrainingPeriodSummary({
  comparison,
  periodKind,
  isCurrentPeriod,
  days,
  onPlan,
}: {
  readonly comparison: PeriodComparison;
  readonly periodKind: "week" | "month";
  readonly isCurrentPeriod: boolean;
  readonly days?: readonly WeekDay[];
  readonly onPlan?: () => void;
}) {
  const rangeLabel = periodLabel(comparison.from, comparison.to);
  const noun = periodKind === "week" ? "周" : "月";
  const prefix = isCurrentPeriod ? `本${noun}` : `该${noun}`;
  const title = comparison.hasPlan ? `${prefix}完成度` : `${prefix}训练汇总`;
  const hasPulse = Boolean(days && days.length > 0);

  return (
    <PageCard
      testId="training-period-summary"
      title={title}
      indicatorTone="strain"
      subtitle={
        <span className="inline-flex flex-wrap items-center gap-x-2">
          <span data-testid="period-range">{rangeLabel}</span>
          <span>· {familyText(comparison.family)}</span>
          {!comparison.hasPlan ? <span>· 该{noun}尚未编排计划</span> : null}
        </span>
      }
      action={
        !comparison.hasPlan && onPlan ? (
          <button
            type="button"
            onClick={onPlan}
            className="tactile focus-ring inline-flex min-h-10 items-center rounded-lg px-2 text-subheadline font-medium text-accent-strong hover:bg-surface-overlay"
          >
            {isCurrentPeriod ? `编排本${noun}` : `编排该${noun}`}
          </button>
        ) : undefined
      }
    >
      <div className="grid grid-cols-4 gap-1.5 sm:hidden">
        {ROWS.map((row) => {
          const metric = comparison.metrics[row.key];
          const pKnown = comparison.plannedKnown[row.key];
          const aKnown = comparison.actualKnown[row.key];
          return (
            <div key={row.key} className="rounded-xl bg-surface-subtle px-2 py-1.5 text-center">
              <div className="text-caption1 text-text-muted">{row.label}</div>
              <div className="num mt-0.5 truncate text-subheadline font-semibold text-text-primary">
                {aKnown ? metric.actual.toFixed(row.key === "distanceKm" ? 1 : 0) : NO_VALUE}
                {pKnown ? (
                  <span className="text-caption1 font-normal text-text-muted">
                    /{metric.planned.toFixed(0)}
                  </span>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      <div className={cn("hidden gap-3 sm:grid sm:grid-cols-1", hasPulse ? "lg:grid-cols-12" : "")}>
        <div
          className={cn(
            "grid grid-cols-2 sm:grid-cols-4",
            periodKind === "month" ? "gap-2 sm:gap-2.5" : "gap-2.5",
            hasPulse ? "lg:col-span-8" : "",
          )}
        >
          {ROWS.map((row) => {
            const metric = comparison.metrics[row.key];
            const pKnown = comparison.plannedKnown[row.key];
            const aKnown = comparison.actualKnown[row.key];
            const pct =
              pKnown && aKnown && metric.planned > 0
                ? Math.min(100, Math.round((metric.actual / metric.planned) * 100))
                : null;
            return (
              <div
                key={row.key}
                className={cn(
                  "flex flex-col justify-between rounded-xl bg-surface-subtle",
                  periodKind === "month" ? "px-3 py-2 sm:px-4 sm:py-3" : "px-4 py-3",
                )}
              >
                <div className="flex items-center justify-between gap-2 text-caption1 text-text-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", row.dotColor)} />
                    <span>{row.label}</span>
                  </span>
                  {pct != null ? <span className="num font-medium text-text-secondary">{pct}%</span> : null}
                </div>
                <div className="num mt-1.5 flex items-baseline gap-1 text-title3 font-semibold text-text-primary">
                  <span>{aKnown ? metric.actual.toFixed(row.digits) : NO_VALUE}</span>
                  {pKnown ? (
                    <span className="text-caption1 font-normal text-text-muted">
                      / {metric.planned.toFixed(row.digits)}
                    </span>
                  ) : null}
                  {(aKnown || pKnown) && row.unit ? (
                    <span className="font-sans text-caption1 font-normal text-text-muted">{row.unit}</span>
                  ) : null}
                </div>
                {pKnown ? (
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-overlay">
                    <div
                      className={cn("h-full rounded-full transition-all duration-300", row.barColor)}
                      style={{ width: `${pct ?? 0}%` }}
                    />
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>

        {hasPulse && days ? (
          <div className="lg:col-span-4">
            <DailyLoadPulse days={days} />
          </div>
        ) : null}
      </div>
    </PageCard>
  );
}
