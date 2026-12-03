"use client";

import { usePlanQuality } from "@features/plan/hooks/usePlanQuality";
import { gradeStyling } from "@features/plan/components/PlanQuality";

/**
 * 「计划质量评估」折叠态的单行结论：评级、活动与课表数量、实际与计划负荷比。
 * 折叠卡收起时也要携带信息，摘要句本身不再描述「里面有什么」。
 */
export function PlanQualityVerdict({ from, to }: { readonly from: string; readonly to: string }) {
  const { data, loading, error } = usePlanQuality({ from, to });
  if (loading) return <>正在评估…</>;
  if (error || !data) return <>暂无评分</>;
  const { actualTss, plannedTss } = data;
  const attainment = actualTss != null && plannedTss != null && plannedTss > 0
    ? Math.round((actualTss / plannedTss) * 100)
    : null;
  const parts = [
    gradeStyling(data.grade).label,
    `活动／课表 ${data.actualSessions}/${data.plannedSessions}`,
    attainment != null ? `计划负荷的 ${attainment}%` : null,
  ].filter(Boolean);
  return <>{parts.join(" · ")}</>;
}
