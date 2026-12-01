"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CalendarDays, CheckCircle2, SlidersHorizontal } from "lucide-react";
import { useSWRConfig } from "swr";
import { Card } from "@shared/ui/Card";
import { Badge, type BadgeVariant } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { MetricInlineDisclosure } from "@shared/ui/MetricInlineDisclosure";
import { ReadinessArcGauge } from "@shared/ui/ReadinessArcGauge";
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
import { READINESS_LEVEL_LABEL } from "../lib/readiness-level";
import { readinessFactorLabel } from "../lib/readiness-presentation";
import { workoutTypeLabel } from "../lib/session-label";
import { buildStructuredSteps } from "../lib/workout-steps";
import type { BaselineCorridorItem } from "../lib/athlete-corridors";
import { HeroCorridorGrid, HeroFitnessStrip } from "./ReadinessHeroParts";
import { TodayWorkoutExecuteDialog } from "./TodayWorkoutExecuteDialog";

const READINESS_BADGE: Record<string, BadgeVariant> = {
  high: "success", moderate: "info", recovery: "warning", rest: "error",
};
const STEP_TONE: Record<string, string> = {
  "bg-z1": "bg-fill-recovery/55", "bg-z2": "bg-fill-recovery", "bg-z3": "bg-fill-strain",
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
  readonly thresholdPaceS: number | null;
  readonly vo2max: number | null;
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
  hasTodayEvent: boolean,
): string {
  const negFactors = (readiness?.factors ?? [])
    .filter((f) => f.impact === "negative")
    .map((f) => f.detail?.trim() || readinessFactorLabel(f.name))
    .slice(0, 2);
  const allOk = corridors.length > 0 && corridors.every((c) => c.status === "ok");
  let normalizedReason = normalizeZhPunctuation(
    decisionReason?.replace(/\b(\d+)\s*min\b/g, "$1 分钟") ?? "",
  );
  if (!hasTodayEvent && normalizedReason.includes("没有具体课表")) {
    normalizedReason = "今日暂无固定课表，已按当前恢复状态生成参考建议";
  }
  if (negFactors.length > 0) {
    return `受 ${normalizeZhPunctuation(negFactors.join("、"))} 影响；${normalizedReason || "建议控制强度"}`;
  }
  if (assessedScore != null && assessedScore < 70 && allOk) {
    return normalizedReason || "HRV 与心率在基线内，建议低强度过渡";
  }
  return normalizedReason || "暂无睡眠与 HRV 记录";
}

export function ReadinessPrescriptionCard({
  today, readiness, assessedScore, decision, corridors,
  todayEvent, completedToday, pendingAdjustment,
  vdot, thresholdPaceS, vo2max,
  onReloadHome, className,
}: ReadinessPrescriptionCardProps) {
  const [executeOpen, setExecuteOpen] = useState(false);
  const [adjustBusy, setAdjustBusy] = useState(false);
  const { toast } = useToast();
  const { mutate } = useSWRConfig();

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
  const reasonText = buildReadinessExplanation(readiness, assessedScore, corridors, decision?.reason, Boolean(todayEvent));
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
    <Card as="section" padding="md" tone="dark" data-testid="home-readiness-hero" className={cn("h-full justify-between gap-3.5", className)}>
      <div data-testid="home-recovery" className="space-y-3.5">
        <HeroFitnessStrip
          vdot={vdot}
          thresholdPaceS={thresholdPaceS}
          vo2max={vo2max}
        />

        <div className="flex items-center gap-3.5 sm:gap-5">
          <ReadinessArcGauge
            score={assessedScore}
            level={assessedScore != null ? readiness?.level : null}
            surface="dark"
            size={108}
          />
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge dot variant={levelBadge}>{levelLabel}</Badge>
              <Badge variant={completedToday ? "success" : todayEvent ? "accent" : "dark"}>
                {completedToday ? "今日已完成" : todayEvent ? "今日计划" : "今日建议"}
              </Badge>
              <span className="inline-flex items-center gap-0.5 text-caption1 text-on-dark-soft">
                <span>状态处方</span>
                <MetricInlineDisclosure termKey="RECOVERY_SCORE" />
              </span>
            </div>

            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h2 className="text-title1 font-bold tracking-tight text-on-dark sm:text-display-sm">
                {workoutTitle}
              </h2>
              <span className="num text-callout font-semibold text-domain-recovery">
                {summaryText}
              </span>
            </div>

            <p className="break-words text-footnote leading-relaxed text-on-dark-soft">
              {reasonText}
            </p>
          </div>
        </div>

        <HeroCorridorGrid corridors={corridors} />
      </div>

      <div data-testid="home-workout" className="space-y-2.5 border-t border-border-dark pt-3">
        {pendingAdjustment ? (
          <div className="flex flex-col gap-2 rounded-xl border border-domain-warm/30 bg-tint-warm px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1 space-y-0.5 text-caption1 text-on-dark">
              <div className="inline-flex items-center gap-1 font-semibold text-domain-warm">
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                <span>课表负荷 {Math.round(pendingAdjustment.adjustment_pct) > 0 ? "+" : ""}{Math.round(pendingAdjustment.adjustment_pct)}%</span>
              </div>
              <p className="text-on-dark-soft">
                {normalizeZhPunctuation(pendingAdjustment.triggers[0]?.detail || pendingAdjustment.trigger_summary)}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button size="sm" variant="dark" disabled={adjustBusy} onClick={() => void handleAdjust("accept")}>采纳调整</Button>
              <Button size="sm" variant="ghost" className="text-on-dark-soft hover:bg-surface-dark-elevated hover:text-on-dark" disabled={adjustBusy} onClick={() => void handleAdjust("keep")}>保持原计划</Button>
            </div>
          </div>
        ) : null}

        {structuredSteps.length > 0 ? (
          <div className="flex h-7 w-full items-end gap-0.5 rounded-lg border border-border-dark/60 bg-surface-dark-soft/80 p-1" aria-hidden="true">
            {structuredSteps.map((step) => (
              <div key={step.key} title={step.label} style={{ width: `${step.widthPct}%`, height: `${step.heightPct}%` }} className={cn("rounded-xs", STEP_TONE[step.zoneClass] ?? "bg-fill-recovery")} />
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
            <Button type="button" size="default" variant="default" data-testid="home-primary-cta" onClick={() => setExecuteOpen(true)}>
              <CheckCircle2 className="size-4" aria-hidden="true" />
              <span>记录今日训练</span>
            </Button>
          )}
          <Button asChild size="default" variant="dark">
            <Link href="/training?view=week">
              <CalendarDays className="size-4" aria-hidden="true" />
              <span>本周课表</span>
            </Link>
          </Button>
        </div>
      </div>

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
    </Card>
  );
}
