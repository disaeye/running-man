"use client";

import { cn } from "@shared/lib/utils";
import { PageCard } from "@shared/ui/Card";
import { Button } from "@shared/ui/button";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { periodLabel, type PeriodComparison, type MetricKey, type WeekDay } from "@features/calendar/lib/training-week";
import { DailyLoadPulse } from "@features/calendar/components/DailyLoadPulse";

const ROWS = [
  { key: "sessions", label: "次数", unit: "次", digits: 0 },
  { key: "distanceKm", label: "距离", unit: "km", digits: 1, dot: "bg-fill-strain" },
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

function DualCompletionRing({ distance, duration }: { readonly distance: number | null; readonly duration: number | null }) {
  const rings = [
    { label: "距离", radius: 26, pct: distance, stroke: "var(--color-fill-strain)" },
    { label: "时长", radius: 18, pct: duration, stroke: "var(--color-fill-recovery)" },
  ].flatMap((ring) => ring.pct == null ? [] : [{ ...ring, pct: ring.pct }]);
  if (!rings.length) return null;
  const label = rings.map(({ label, pct }) => `${label} ${Math.round(pct)}%`).join("，");
  return (
    <svg width={68} height={68} viewBox="0 0 68 68" className="-rotate-90 shrink-0" role="img" aria-label={`完成度：${label}`}>
      {rings.map(({ radius, pct, stroke }) => (
        <g key={radius}>
          <circle cx={34} cy={34} r={radius} fill="none" stroke="var(--color-surface-overlay)" strokeWidth={6} />
          {pct > 0 ? (
            <circle cx={34} cy={34} r={radius} fill="none" stroke={stroke} strokeWidth={6}
              pathLength={100} strokeDasharray={pct < 100 ? `${pct} 100` : undefined} />
          ) : null}
        </g>
      ))}
    </svg>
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
            <dd className="num mt-0.5 flex flex-wrap items-baseline gap-x-1 text-subheadline font-semibold text-text-primary sm:text-callout">
              <span>{actualKnown ? metric.actual.toFixed(row.digits) : NO_VALUE}</span>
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
  return (
    <PageCard
      testId="training-period-summary"
      title={`${prefix}${comparison.hasPlan ? "完成度" : "训练汇总"}`}
      subtitle={
        <span className="inline-flex flex-wrap items-center gap-x-2">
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
          <DualCompletionRing distance={metricRatio(comparison, "distanceKm")} duration={metricRatio(comparison, "durationMin")} />
          <PeriodMetrics comparison={comparison} />
        </div>
        {hasPulse && days ? <div className="lg:col-span-4"><DailyLoadPulse days={days} /></div> : null}
      </div>
    </PageCard>
  );
}
