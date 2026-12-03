"use client";

import { Badge } from "@shared/ui/Badge";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { usePlanQuality } from "@features/plan/hooks/usePlanQuality";

type Grade = "A" | "B" | "C" | "D" | "F";
type GradeVariant = "success" | "warning" | "error" | "neutral";

interface GradeStyling {
  barClass: string;
  badgeVariant: GradeVariant;
  label: string;
}

const GRADE_STYLING: Record<Grade, GradeStyling> = {
  A: { barClass: "bg-success", badgeVariant: "success", label: "优秀" },
  B: { barClass: "bg-warning", badgeVariant: "warning", label: "良好" },
  C: { barClass: "bg-error", badgeVariant: "error", label: "一般" },
  D: { barClass: "bg-warning", badgeVariant: "neutral", label: "需改进" },
  F: { barClass: "bg-error", badgeVariant: "error", label: "不理想" },
};

export function gradeStyling(grade: Grade | null): { badgeVariant: GradeVariant; label: string; barClass: string } {
  if (grade && grade in GRADE_STYLING) return GRADE_STYLING[grade];
  return { badgeVariant: "neutral", label: "", barClass: "bg-text-muted" };
}

export function PlanQuality({ from, to }: { readonly from?: string; readonly to?: string }) {
  const range = from && to ? { from, to } : undefined;
  const { data, loading, error } = usePlanQuality(range);

  if (loading) {
    return (
      <p className="text-caption1 text-text-muted" data-testid="plan-quality-loading">
        正在评估训练计划…
      </p>
    );
  }

  if (error || !data) {
    return (
      <p className="text-caption1 text-text-muted" data-testid="plan-quality-empty">
        {error ? "评分服务暂不可用" : "暂无评分数据，请先制定训练计划"}
      </p>
    );
  }

  const { badgeVariant, label, barClass } = gradeStyling(data.grade);
  const pct = Math.min(100, Math.max(0, Math.round(data.score)));

  return (
    <div className="space-y-3" data-testid="plan-quality-card">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="num text-title1 font-semibold text-text-primary">{pct}</span>
          <span className="text-caption1 text-text-muted">/ 100</span>
          {label ? <span className="text-subheadline font-semibold text-text-primary">{label}</span> : null}
          {data.grade ? <Badge variant={badgeVariant}>{data.grade}</Badge> : null}
        </div>
      </div>

      <div className="h-2 w-full overflow-hidden rounded-full bg-surface-overlay">
        <div className={`h-full rounded-full ${barClass}`} style={{ width: `${pct}%` }} />
      </div>

      <p className="text-caption1 leading-snug text-text-secondary">{data.message}</p>

      <dl className="flex flex-wrap gap-6">
        <div>
          <dt className="text-caption1 text-text-muted">活动次数 / 课表节数</dt>
          <dd className="num text-subheadline font-semibold text-text-primary">
            {data.actualSessions}/{data.plannedSessions}
          </dd>
        </div>
        <div>
          <dt className="text-caption1 text-text-muted">实际 / 计划 TSS</dt>
          <dd className="num text-subheadline font-semibold text-text-primary">
            {data.actualTss == null ? NO_VALUE : Math.round(data.actualTss)} / {data.plannedTss == null ? NO_VALUE : Math.round(data.plannedTss)}
          </dd>
        </div>
      </dl>

      {data.concerns.length > 0 ? (
        <ul className="flex flex-col gap-1">
          {data.concerns.slice(0, 3).map((c, i) => (
            <li key={i} className="flex items-start gap-1.5 text-caption1 text-text-secondary">
              <span className="mt-[7px] inline-flex size-1 shrink-0 rounded-full bg-warning" aria-hidden />
              <span>{c}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
