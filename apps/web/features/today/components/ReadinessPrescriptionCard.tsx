"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CalendarDays, CheckCircle2, SlidersHorizontal } from "lucide-react";
import { useSWRConfig } from "swr";
import { HeroCard } from "@shared/ui/Card";
import { Badge, type BadgeVariant } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { useToast } from "@shared/ui/Toast";
import { activityDetailUrl } from "@shared/config/training-nav";
import { apiErrorMessage, apiFetch } from "@shared/lib/api";
import { formatPaceFromSeconds } from "@shared/lib/format";
import { cn } from "@shared/lib/utils";
import type { ActivitySummary } from "@shared/types/activity";
import type { CalendarEventDTO } from "@features/calendar/components/types";
import type { PlanAdjustment } from "@features/goals/hooks/usePlanAdjustments";
import { invalidatePlanDependents } from "@features/data/lib/invalidate-after-sync";
import type { CoachReadiness, CoachRecommendation } from "../hooks/useCoachContext";
import type { VdotTrendPoint } from "../hooks/useAthleteHome";
import type { AthleteGradePayload } from "../lib/grade-label";
import { READINESS_LEVEL_LABEL } from "../lib/readiness-level";
import { readinessFactorLabel } from "../lib/readiness-presentation";
import { workoutTypeLabel } from "../lib/session-label";
import { buildStructuredSteps } from "../lib/workout-steps";
import type { BaselineCorridorItem } from "../lib/athlete-corridors";
import { HeroCorridorGrid, HeroStatusSpotlight } from "./ReadinessHeroParts";
import dynamic from "next/dynamic";
import { DialogSkeleton } from "@shared/ui/DialogSkeleton";

// 打卡弹窗点开才需要：238 行组件 + 表单与请求依赖，不该进首屏 chunk。
const TodayWorkoutExecuteDialog = dynamic(
  () => import("./TodayWorkoutExecuteDialog").then((m) => m.TodayWorkoutExecuteDialog),
  { ssr: false, loading: () => <DialogSkeleton /> },
);

const READINESS_BADGE: Record<string, BadgeVariant> = {
  high: "success", moderate: "info", recovery: "warning", rest: "error",
};
const STEP_TONE: Record<string, string> = {
  "bg-z1": "bg-fill-recovery/55", "bg-z2": "bg-fill-recovery", "bg-z3": "bg-chart-load",
  "bg-z4": "bg-fill-warm/85", "bg-z5": "bg-fill-warm",
};

interface ReadinessPrescriptionCardProps {
  readonly today: string;
  readonly readiness: CoachReadiness | null;
  readonly assessedScore: number | null;
  readonly decision: CoachRecommendation | null;
  readonly corridors: readonly BaselineCorridorItem[];
  readonly todayEvent: CalendarEventDTO | null;
  readonly completedToday: ActivitySummary | null;
  readonly pendingAdjustment: PlanAdjustment | null;
  readonly vdot: number | null;
  readonly vdotSeries: readonly VdotTrendPoint[];
  readonly thresholdPaceS: number | null;
  readonly lthr: number | null;
  readonly vo2max: number | null;
  readonly vo2maxObservedOn: string | null;
  readonly grade: AthleteGradePayload | null;
  readonly onReloadHome: () => Promise<void>;
  readonly className?: string;
}

function normalizeZhPunctuation(text: string): string {
  return text.replace(/,\s*/g, "，");
}

function buildReadinessExplanation(
  readiness: CoachReadiness | null,
  assessedScore: number | null,
  corridors: readonly BaselineCorridorItem[],
  decisionReason: string | null | undefined,
): string {
  const negFactors = (readiness?.factors ?? [])
    .filter((f) => f.impact === "negative")
    .map((f) => f.detail?.trim() || readinessFactorLabel(f.name))
    .slice(0, 1);
  const allOk = corridors.length > 0 && corridors.every((c) => c.status === "ok");
  if (negFactors.length > 0) {
    return `${normalizeZhPunctuation(negFactors[0]!)} · 控制强度`;
  }
  if (assessedScore != null && allOk) {
    return assessedScore >= 70 ? "HRV 与心率在基线内 · 可按计划推进" : "HRV 与心率在基线内 · 宜低强度";
  }
  const normalizedReason = normalizeZhPunctuation(
    decisionReason?.replace(/\b(\d+)\s*min\b/g, "$1 分钟") ?? "",
  );
  if (normalizedReason && !normalizedReason.includes("没有具体课表")) {
    return normalizedReason;
  }
  return "暂无睡眠与 HRV 记录";
}

export function ReadinessPrescriptionCard({
  today, readiness, assessedScore, decision, corridors,
  todayEvent, completedToday, pendingAdjustment,
  vdot, vdotSeries, thresholdPaceS, lthr, vo2max, vo2maxObservedOn, grade,
  onReloadHome, className,
}: ReadinessPrescriptionCardProps) {
  const [executeOpen, setExecuteOpen] = useState(false);
  const [executeMounted, setExecuteMounted] = useState(false);
  const [adjustBusy, setAdjustBusy] = useState(false);
  const { toast } = useToast();
  const { mutate } = useSWRConfig();

  const deltaVdot =
    vdotSeries.length >= 2 ? vdotSeries[vdotSeries.length - 1]!.vdot - vdotSeries[0]!.vdot : null;

  const prescription = todayEvent?.workout_prescription ?? null;
  const structuredSteps = buildStructuredSteps(prescription?.segments ?? []);
  const workoutTitle = completedToday
    ? completedToday.name?.trim() || workoutTypeLabel(completedToday.sport)
    : todayEvent?.name?.trim() ||
      workoutTypeLabel(todayEvent?.training_type ?? todayEvent?.sport_type ?? decision?.workout_type ?? "easy");
  const durationMin = prescription?.duration_min ?? decision?.duration_min ?? null;
  const paceText = decision?.pace_targets
    ? `${formatPaceFromSeconds(decision.pace_targets.min_s_per_km)}–${formatPaceFromSeconds(decision.pace_targets.max_s_per_km)}`
    : null;
  const levelLabel = readiness?.level && assessedScore != null ? READINESS_LEVEL_LABEL[readiness.level] : "待同步评估";
  const levelBadge: BadgeVariant =
    readiness?.level && assessedScore != null ? (READINESS_BADGE[readiness.level] ?? "neutral") : "neutral";
  const reasonText = buildReadinessExplanation(readiness, assessedScore, corridors, decision?.reason);
  const summaryText = completedToday
    ? completedToday.distance_m != null ? `${(completedToday.distance_m / 1000).toFixed(1)} km 已入库` : "已完成打卡"
    : durationMin && durationMin > 0
      ? `${Math.round(durationMin)} 分钟${paceText ? ` · ${paceText}/km` : ""}`
      : paceText ? `${paceText}/km` : "按体感轻松安排";

  const handleAdjust = async (action: "accept" | "keep") => {
    if (!pendingAdjustment) return;
    setAdjustBusy(true);
    try {
      await apiFetch(`/plan/adjustments/${pendingAdjustment.adjustment_id}/${action}`, { method: "POST" });
      await invalidatePlanDependents(mutate);
      await onReloadHome();
      toast(action === "accept" ? "已采纳负荷调整建议" : "已保留原训练计划", "success");
    } catch (caught) {
      toast(apiErrorMessage(caught, "处理计划调整失败"), "error");
    } finally {
      setAdjustBusy(false);
    }
  };

  return (
    <HeroCard as="section" data-testid="home-readiness-hero" className={cn("h-full justify-between", className)}>
      <div className="space-y-2.5 sm:space-y-3">
        <HeroStatusSpotlight
          assessedScore={assessedScore}
          level={readiness?.level}
          levelLabel={levelLabel}
          levelBadge={levelBadge}
          reasonText={reasonText}
          vdot={vdot}
          deltaVdot={deltaVdot}
          thresholdPaceS={thresholdPaceS}
          lthr={lthr}
          vo2max={vo2max}
          vo2maxObservedOn={vo2maxObservedOn}
          grade={grade}
        />

        <HeroCorridorGrid corridors={corridors} />
      </div>

      <div data-testid="home-workout" className="space-y-2 border-t border-border-subtle pt-2.5 sm:space-y-2.5 sm:pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Badge dot variant={completedToday ? "success" : todayEvent ? "current" : "neutral"}>
              {completedToday ? "今日已完成" : todayEvent ? "今日计划" : "今日建议"}
            </Badge>
            <span className="text-subheadline font-semibold text-text-primary sm:text-callout">
              {workoutTitle}
            </span>
          </div>
          <span className="num text-caption1 font-semibold text-domain-recovery sm:text-subheadline">
            {summaryText}
          </span>
        </div>
        {pendingAdjustment ? (
          // 依据区：整块橙色底会让首屏杏色占到 12%，读起来像报错页。改为中性底 +
          // 一条语义描边，保留「需要你决定」的信息而不与主角卡争视觉重量。
          <div className="flex flex-wrap items-center justify-between gap-2 border-l-2 border-domain-warm bg-surface-overlay/60 px-3 py-3">
            <div className="min-w-0 flex-1 space-y-0.5 text-caption1 text-text-primary">
              <div className="inline-flex items-center gap-1 font-semibold text-domain-warm">
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                <span>课表负荷 {Math.round(pendingAdjustment.adjustment_pct) > 0 ? "+" : ""}{Math.round(pendingAdjustment.adjustment_pct)}%</span>
              </div>
              <p className="text-text-secondary">
                {normalizeZhPunctuation(pendingAdjustment.triggers[0]?.detail || pendingAdjustment.trigger_summary)}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button size="sm" variant="secondary" disabled={adjustBusy} onClick={() => void handleAdjust("accept")}>采纳调整</Button>
              <Button size="sm" variant="ghost" disabled={adjustBusy} onClick={() => void handleAdjust("keep")}>保持原计划</Button>
            </div>
          </div>
        ) : null}

        {structuredSteps.length > 0 ? (
          <div className="flex h-7 w-full items-end gap-0.5 rounded-lg bg-surface-subtle p-1" aria-hidden="true">
            {structuredSteps.map((step) => (
              <div key={step.key} title={step.label} style={{ width: `${step.widthPct}%`, height: `${step.heightPct}%` }} className={cn("bar-grow rounded-full", STEP_TONE[step.zoneClass] ?? "bg-fill-recovery")} />
            ))}
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-2.5 pt-0.5">
          {completedToday ? (
            <Button asChild size="default" variant="default" data-testid="home-primary-cta">
              <Link href={activityDetailUrl(completedToday.activity_id, "/")}>
                <span>查看今日复盘</span>
                <ArrowUpRight className="size-4" aria-hidden="true" />
              </Link>
            </Button>
          ) : (
            <Button
              type="button"
              size="default"
              variant="default"
              data-testid="home-primary-cta"
              onClick={() => {
                setExecuteMounted(true);
                setExecuteOpen(true);
              }}
            >
              <CheckCircle2 className="size-4" aria-hidden="true" />
              <span>记录今日训练</span>
            </Button>
          )}
          <Button asChild size="default" variant="outline">
            <Link href="/training?view=week">
              <CalendarDays className="size-4" aria-hidden="true" />
              <span>本周课表</span>
            </Link>
          </Button>
        </div>
      </div>

      {/* 只在首次打开后挂载：避免首屏加载弹窗 chunk，同时保留关闭退场过渡。 */}
      {executeMounted ? (
        <TodayWorkoutExecuteDialog
          open={executeOpen}
          onOpenChange={setExecuteOpen}
          today={today}
          workoutTitle={workoutTitle}
          summaryText={summaryText}
          reasonText={reasonText}
          defaultDurationMin={durationMin}
          defaultDistanceKm={todayEvent?.predicted_distance_m != null ? todayEvent.predicted_distance_m / 1000 : null}
          eventId={todayEvent?.event_id ?? null}
          steps={structuredSteps}
          onLogged={onReloadHome}
        />
      ) : null}
    </HeroCard>
  );
}
