"use client";

import { PageCard } from "@shared/ui/Card";
import { Badge } from "@shared/ui/Badge";
import { NO_VALUE } from "@shared/lib/use-data-state";
import type { PlanQualityResponse } from "@features/plan/hooks/usePlanQuality";
import { cn } from "@shared/lib/utils";

function ComparisonPair({
  label,
  actual,
  target,
  unit,
  warn = false,
}: {
  readonly label: string;
  readonly actual: number | null;
  readonly target: number | null;
  readonly unit: string;
  readonly warn?: boolean;
}) {
  const maxVal = actual != null && target != null ? Math.max(1, actual, target) : null;

  return (
    <div className="space-y-1.5 rounded-xl bg-surface-subtle/80 p-3">
      <div className="flex items-center justify-between gap-2 text-caption1">
        <span className="font-medium text-text-secondary">{label}</span>
        <span className="num font-semibold text-text-primary">
          {actual == null ? NO_VALUE : Math.round(actual)} / {target == null ? NO_VALUE : Math.round(target)} {unit}
        </span>
      </div>
      {maxVal != null && actual != null && target != null ? <div className="space-y-1" aria-hidden="true" data-comparison-bars>
        <div className="h-2 w-full overflow-hidden rounded-full bg-surface-overlay">
          <div
            style={{ width: `${100 * actual / maxVal}%` }}
            className={cn("bar-grow h-full rounded-full", warn ? "bg-fill-warm" : "bg-fill-recovery")}
          />
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-overlay">
          <div
            style={{ width: `${100 * target / maxVal}%` }}
            className="h-full rounded-full bg-border-strong/60"
          />
        </div>
      </div> : null}
    </div>
  );
}

/**
 * 计划执行对比卡：以实际 vs 计划双条对比微图代替长句说教文案。
 */
export function AnalysisPlanAdherenceCard({
  planQuality,
  highlight = false,
}: {
  readonly planQuality: PlanQualityResponse;
  readonly highlight?: boolean;
}) {
  const { actualTss, plannedTss } = planQuality;
  const ratio = actualTss != null && plannedTss != null && plannedTss > 0 ? actualTss / plannedTss : null;
  const pct = ratio == null ? null : Math.round(ratio * 100);
  const outsidePlan = ratio != null && (ratio < 0.7 || ratio > 1.3);

  return (
    <PageCard
      title="计划执行对照"
      testId="plan-execution-comparison"
      className={highlight ? "ring-1 ring-accent/40" : undefined}
      action={
        pct != null ? (
          <Badge dot variant={outsidePlan ? "warning" : "neutral"}>
            计划负荷的 {pct}%
          </Badge>
        ) : undefined
      }
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <ComparisonPair
          label="实际 vs 计划负荷"
          actual={planQuality.actualTss}
          target={planQuality.plannedTss}
          unit="TSS"
          warn={outsidePlan}
        />
        <ComparisonPair
          label="活动次数 vs 课表节数"
          actual={planQuality.actualSessions}
          target={planQuality.plannedSessions}
          unit=""
        />
      </div>
    </PageCard>
  );
}
