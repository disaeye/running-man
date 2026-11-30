"use client";

import { PageCard } from "@shared/ui/Card";
import { Badge } from "@shared/ui/Badge";
import type { PlanQualityResponse } from "@features/plan/hooks/usePlanQuality";

export function AnalysisPlanAdherenceCard({
  planQuality,
  highlight = false,
}: {
  readonly planQuality: PlanQualityResponse;
  readonly highlight?: boolean;
}) {
  const ratio =
    planQuality.target_tss > 0 ? planQuality.weekly_tss / planQuality.target_tss : null;
  const pct = ratio != null ? Math.min(130, Math.round(ratio * 100)) : null;
  const underTarget = ratio != null && ratio < 0.7;

  return (
    <PageCard
      title="计划执行依从度与周期质量"
      indicatorTone={underTarget ? "warm" : "recovery"}
      className={highlight ? "ring-1 ring-accent/40" : undefined}
      action={
        pct != null ? (
          <Badge dot variant={underTarget ? "warning" : "success"}>
            达成 {pct}%
          </Badge>
        ) : undefined
      }
    >
      <p className="text-subheadline text-text-primary">{planQuality.message}</p>
      <div className="num mt-2 flex flex-wrap gap-x-4 gap-y-1 text-caption1 text-text-muted">
        <span>
          实际 vs 计划负荷：{Math.round(planQuality.weekly_tss)} /{" "}
          {Math.round(planQuality.target_tss)} TSS
        </span>
        {planQuality.key_sessions_total > 0 ? (
          <span>
            关键课完成：{planQuality.key_sessions_completed} / {planQuality.key_sessions_total}
          </span>
        ) : null}
      </div>
    </PageCard>
  );
}
