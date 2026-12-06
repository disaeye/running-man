"use client";

import { cn } from "@shared/lib/utils";
import { PageCard } from "@shared/ui/Card";
import { Button } from "@shared/ui/button";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { periodLabel, type PeriodComparison, type MetricKey, type WeekDay } from "@features/calendar/lib/training-week";
import { DailyLoadPulse } from "@features/calendar/components/DailyLoadPulse";

const ROWS = [
  { key: "sessions", label: "次数", unit: "次", digits: 0 },
  { key: "distanceKm", label: "距离", unit: "km", digits: 1, dot: "bg-chart-pace" },
  { key: "durationMin", label: "时长", unit: "分钟", digits: 0, dot: "bg-fill-recovery" },
  { key: "tss", label: "TSS", unit: "", digits: 0 },
] as const;

const FAMILY_LABELS = { running: "跑步", strength: "力量训练", cycling: "骑行" } as const;

function metricRatio(comparison: PeriodComparison, key: MetricKey): number | null {
  const { actual, planned } = comparison.metrics[key];
  if (!comparison.hasPlan || !comparison.plannedKnown[key] || !comparison.actualKnown[key]
    || !Number.isFinite(actual) || !Number.isFinite(planned) || actual < 0 || planned <= 0) return null;
  return 100 * actual / planned;
}

/**
 * 完成度：数字 + 细进度条。
 *
 * This was two concentric rings in a 68px SVG. At 0/3 it drew as an empty ring,
 * which reads as a spinner that never finished loading rather than as "nothing
 * done yet" — the one state a training summary shows most often. A number says
 * it in one glance, and a thin bar still shows the proportion.
 */
function CompletionMeter({ distance, duration }: { readonly distance: number | null; readonly duration: number | null }) {
  const rows = [
    { label: "距离", pct: distance, fill: "bg-chart-pace" },
    { label: "时长", pct: duration, fill: "bg-fill-recovery" },
  ].flatMap((row) => row.pct == null ? [] : [{ ...row, pct: row.pct }]);
  if (!rows.length) return null;
  const label = rows.map(({ label, pct }) => `${label} ${Math.round(pct)}%`).join("，");
  return (
    <div role="img" aria-label={`完成度：${label}`} className="w-20 shrink-0 space-y-1.5">
      {rows.map(({ label, pct, fill }) => (
        <div key={label} className="min-w-0">
          <div className="flex items-baseline justify-between gap-1 text-caption1">
            <span className="text-text-muted">{label}</span>
            <span className="num font-semibold text-text-primary">{Math.round(pct)}%</span>
          </div>
          <div className="mt-0.5 h-1 w-full overflow-hidden rounded-full bg-surface-overlay">
            {pct > 0 ? <span aria-hidden="true" style={{ width: `${Math.min(100, pct)}%` }} className={`block h-full rounded-full ${fill}`} /> : null}
          </div>
        </div>
      ))}
    </div>
  );
}

function PeriodMetrics({ comparison }: { readonly comparison: PeriodComparison }) {
  return (
    <dl className="grid min-w-0 flex-1 grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-4">
      {ROWS.map((row) => {
        const metric = comparison.metrics[row.key];
        const plannedKnown = comparison.plannedKnown[row.key];
        const actualKnown = comparison.actualKnown[row.key];
        const pct = metricRatio(comparison, row.key);
        return (
          <div key={row.key} className="min-w-0">
            <dt className="flex flex-wrap items-center gap-x-1.5 text-caption1 text-text-muted">
              {pct != null && "dot" in row ? <span className={cn("size-1.5 shrink-0 rounded-full", row.dot)} aria-hidden="true" /> : null}
              {row.label}
              {pct != null && "dot" in row ? <span className="num font-medium text-text-secondary">{Math.round(pct)}%</span> : null}
            </dt>
            {/* 首屏的展示级数字：本周完成次数是这一页的结论 */}
            <dd className="num mt-0.5 flex flex-wrap items-baseline gap-x-1 font-semibold text-text-primary">
              <span className={row.key === "sessions" ? "text-metric-xl font-bold tracking-tight" : "text-subheadline sm:text-callout"}>
                {actualKnown ? metric.actual.toFixed(row.digits) : NO_VALUE}
              </span>
              {plannedKnown ? <span className="text-caption1 font-normal text-text-muted">/ {metric.planned.toFixed(row.digits)}</span> : null}
              {(actualKnown || plannedKnown) && row.unit ? <span className="text-caption1 font-normal text-text-muted">{row.unit}</span> : null}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

export function TrainingPeriodSummary({ comparison, periodKind, isCurrentPeriod, days, onPlan }: {
  readonly comparison: PeriodComparison;
  readonly periodKind: "week" | "month";
  readonly isCurrentPeriod: boolean;
  readonly days?: readonly WeekDay[];
  readonly onPlan?: () => void;
}) {
  const noun = periodKind === "week" ? "周" : "月";
  const prefix = `${isCurrentPeriod ? "本" : "该"}${noun}`;
  const family = FAMILY_LABELS[comparison.family as keyof typeof FAMILY_LABELS] ?? "全部运动";
  const hasPulse = Boolean(days?.length);
  // 一句人话：这一页的结论，而不是又一个指标名。
  const sessions = comparison.metrics.sessions;
  const planned = comparison.plannedKnown.sessions ? sessions.planned : null;
  const actual = comparison.actualKnown.sessions ? sessions.actual : null;
  const conclusion =
    actual == null
      ? `${prefix}还没有记录`
      : planned == null
        ? `${prefix}已完成 ${actual.toFixed(0)} 次训练`
        : actual >= planned
          ? `${prefix}计划已全部完成`
          : `${prefix}还差 ${(planned - actual).toFixed(0)} 次训练`;
  return (
    <PageCard
      testId="training-period-summary"
      hero
      title={conclusion}
      subtitle={
        <span className="inline-flex flex-wrap items-center gap-x-2">
          <span>{comparison.hasPlan ? "完成度" : "训练汇总"}</span>
          <span data-testid="period-range">{periodLabel(comparison.from, comparison.to)}</span>
          <span>· {family}</span>
          {!comparison.hasPlan ? <span>· 该{noun}尚未编排计划</span> : null}
        </span>
      }
      action={!comparison.hasPlan && onPlan ? (
        <Button type="button" variant="secondary" size="sm" onClick={onPlan}>编排{prefix}</Button>
      ) : undefined}
    >
      <div className={cn("grid items-center gap-3", hasPulse && "lg:grid-cols-12 lg:gap-4")}>
        <div className={cn("flex items-center gap-3.5", hasPulse && "lg:col-span-8")}>
          <CompletionMeter distance={metricRatio(comparison, "distanceKm")} duration={metricRatio(comparison, "durationMin")} />
          <PeriodMetrics comparison={comparison} />
        </div>
        {hasPulse && days ? <div className="lg:col-span-4"><DailyLoadPulse days={days} /></div> : null}
      </div>
    </PageCard>
  );
}
