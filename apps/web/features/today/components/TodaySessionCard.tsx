"use client";

import Link from "next/link";
import { AlertTriangle, ArrowUpRight, Dumbbell, SlidersHorizontal } from "lucide-react";
import { Card } from "@shared/ui/Card";
import { Badge } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { StatStrip, type StatItem } from "@shared/ui/StatStrip";
import { activityDetailUrl, strengthLogUrl } from "@shared/config/training-nav";
import { formatDistance, formatDuration, formatPaceFromSeconds } from "@shared/lib/format";
import { workoutTypeLabel } from "@features/today/lib/session-label";
import {
  buildStructuredSteps,
  formatIntervalSummary,
} from "@features/today/lib/workout-steps";
import type { CalendarEventDTO } from "@features/calendar/components/types";
import type { CoachRecommendation } from "@features/today/hooks/useCoachContext";
import type { ActivitySummary } from "@shared/types/activity";

const RISK_LABEL: Readonly<Record<string, string>> = {
  readiness_low: "今日恢复就绪度偏低，建议控制训练强度",
  weekly_tss_near_limit: "本周负荷接近上限，注意留出恢复余量",
  insufficient_rest_days: "近期连续训练天数较多，建议安排休息日",
  acwr_high: "急慢性负荷比偏高，警惕过量风险",
  no_plan_tomorrow: "明日尚无训练计划，可提前排课",
};

const SKYLINE_STEP_OPACITY: Readonly<Record<string, string>> = {
  "bg-z1": "bg-on-dark/35", "bg-z2": "bg-on-dark/52", "bg-z3": "bg-on-dark/70", "bg-z4": "bg-on-dark/88", "bg-z5": "bg-on-dark",
};

const ZONE_META: readonly { zone: 1 | 2 | 3 | 4 | 5; code: string }[] = [
  { zone: 1, code: "Z1" }, { zone: 2, code: "Z2" }, { zone: 3, code: "Z3" }, { zone: 4, code: "Z4" }, { zone: 5, code: "Z5" },
];

function inferTargetZone(
  keyText: string,
  isStrength: boolean,
): { zone: 1 | 2 | 3 | 4 | 5; label: string } {
  if (isStrength) return { zone: 4, label: "神经肌肉力量刺激" };
  const s = keyText.toLowerCase();
  if (s.includes("recovery") || s.includes("恢复") || s.includes("rest")) {
    return { zone: 1, label: "Z1 主动恢复区" };
  }
  if (s.includes("interval") || s.includes("vo2") || s.includes("repetition") || s.includes("间歇")) {
    return { zone: 5, label: "Z5 最大摄氧区" };
  }
  if (s.includes("threshold") || s.includes("tempo") || s.includes("阈值") || s.includes("节奏")) {
    return { zone: 4, label: "Z4 乳酸阈值区" };
  }
  if (s.includes("steady") || s.includes("marathon") || s.includes("马拉松") || s.includes("稳态")) {
    return { zone: 3, label: "Z3 稳态有氧区" };
  }
  return { zone: 2, label: "Z2 有氧基础区" };
}

export interface TodaySessionCardProps {
  readonly todayKey: string;
  readonly goal: { readonly name: string; readonly targetDate: string | null } | null;
  readonly decision: CoachRecommendation | null;
  readonly todayEvent: CalendarEventDTO | null;
  readonly completedToday: ActivitySummary | null;
  readonly onOpenTodaySheet: (mode?: "review" | "log" | "plan") => void;
}

export function TodaySessionCard({
  todayKey,
  goal,
  decision,
  todayEvent,
  completedToday,
  onOpenTodaySheet,
}: TodaySessionCardProps) {
  const prescription = todayEvent?.workout_prescription ?? null;
  const structuredSteps = buildStructuredSteps(prescription?.segments ?? []);
  const workoutTitle = completedToday
    ? completedToday.name?.trim() || workoutTypeLabel(completedToday.sport)
    : todayEvent?.name?.trim() ||
      workoutTypeLabel(todayEvent?.training_type ?? todayEvent?.sport_type ?? decision?.workout_type ?? "easy");

  const paceText = decision?.pace_targets
    ? `${formatPaceFromSeconds(decision.pace_targets.min_s_per_km)}–${formatPaceFromSeconds(decision.pace_targets.max_s_per_km)}`
    : null;

  const isStrength =
    completedToday?.sport === "weight_training" ||
    completedToday?.sport === "workout" ||
    todayEvent?.sport_type === "weight_training";

  const targetZone = inferTargetZone(
    `${todayEvent?.training_type ?? ""} ${decision?.workout_type ?? ""} ${workoutTitle}`,
    isStrength,
  );

  const workoutItems: readonly StatItem[] = completedToday
    ? [
        {
          key: "dist",
          label: isStrength ? "时长" : "已完成距离",
          tone: "strain",
          value: isStrength
            ? formatDuration(completedToday.duration_s)
            : completedToday.distance_m != null
              ? formatDistance(completedToday.distance_m).split(" ")[0]
              : null,
          unit: isStrength ? undefined : "km",
        },
        {
          key: "dur",
          label: isStrength ? "平均心率" : "用时",
          tone: isStrength ? "warm" : "sleep",
          value: isStrength
            ? (completedToday.avg_hr != null ? String(Math.round(completedToday.avg_hr)) : null)
            : formatDuration(completedToday.duration_s),
          unit: isStrength ? "bpm" : undefined,
        },
        {
          key: "tss",
          label: "训练负荷 TSS",
          tone: "warm",
          value: completedToday.tss != null ? String(Math.round(completedToday.tss)) : null,
        },
      ]
    : [
        ...(todayEvent?.predicted_distance_m != null
          ? [
              {
                key: "plan_dist",
                label: "预计距离",
                tone: "strain" as const,
                value: (todayEvent.predicted_distance_m / 1000).toFixed(1),
                unit: "km",
              },
            ]
          : []),
        {
          key: "plan_dur",
          label: "计划时长",
          tone: "sleep",
          value:
            prescription?.duration_min ?? decision?.duration_min
              ? String(Math.round(prescription?.duration_min ?? decision?.duration_min ?? 0))
              : null,
          unit: "min",
        },
        {
          key: "plan_pace",
          label: "目标配速",
          tone: "warm",
          value: paceText,
        },
      ];

  return (
    <Card tone="dark" data-testid="home-workout" className="h-full justify-between gap-4">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge dot variant={completedToday ? "success" : todayEvent ? "dark" : "neutral"}>
              {completedToday ? "今日已完成" : todayEvent ? "今日计划" : "今日建议"}
            </Badge>
            {goal ? <span className="break-words text-caption1 text-on-dark-soft">{goal.name}</span> : null}
          </div>

          {completedToday ? (
            <div className="flex flex-wrap items-center gap-2">
              {isStrength ? (
                <Button asChild size="sm" variant="dark">
                  <Link href={strengthLogUrl(todayKey, completedToday.activity_id, "/training")}>
                    <Dumbbell className="size-3.5" aria-hidden="true" />
                    补充力量动作
                  </Link>
                </Button>
              ) : null}
              <Button asChild size="sm" variant="default">
                <Link href={activityDetailUrl(completedToday.activity_id, "/training")}>
                  查看复盘
                  <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </Link>
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="default" onClick={() => onOpenTodaySheet("log")}>
                补录完成
              </Button>
              <Button type="button" size="sm" variant="dark" onClick={() => onOpenTodaySheet("plan")}>
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                调整
              </Button>
            </div>
          )}
        </div>

        <div>
          <h2 className="text-title2 font-semibold text-on-dark">{workoutTitle}</h2>
          {decision?.reason ? (
            <p className="mt-1 text-subheadline text-on-dark-soft">{decision.reason}</p>
          ) : null}
        </div>

        <StatStrip items={workoutItems} columns={3} compact surface="dark" />

        {structuredSteps.length > 0 ? (
          <div className="space-y-2 rounded-xl bg-surface-dark-elevated/90 px-3.5 py-3">
            <div className="flex items-center justify-between text-caption1 text-on-dark-soft">
              <span>结构化课表天际线</span>
              <span className="num text-on-dark">{formatIntervalSummary(structuredSteps)}</span>
            </div>
            <div className="flex h-8 w-full items-end gap-0.5 overflow-hidden rounded-lg bg-surface-dark-soft/85 p-1">
              {structuredSteps.map((step) => (
                <div
                  key={step.key}
                  title={step.label}
                  style={{ width: `${step.widthPct}%`, height: `${step.heightPct}%` }}
                  className={`rounded-full ${SKYLINE_STEP_OPACITY[step.zoneClass] ?? "bg-on-dark/80"}`}
                />
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-2 rounded-xl bg-surface-dark-elevated/90 px-3.5 py-3">
            <div className="flex items-center justify-between text-caption1 text-on-dark-soft">
              <span>目标强度区间</span>
              <span className="num font-medium text-on-dark">{targetZone.label}</span>
            </div>
            <div
              role="img"
              aria-label={`五区强度目标指示：${targetZone.label}`}
              className="grid grid-cols-5 items-center gap-1.5"
            >
              {ZONE_META.map((item) => {
                const active = item.zone === targetZone.zone;
                return (
                  <div key={item.code} className="space-y-1">
                    <div
                      className={`w-full rounded-full transition-all ${
                        active ? "h-2.5 bg-on-dark" : "h-1.5 bg-on-dark/30"
                      }`}
                    />
                    <div
                      className={`num text-center text-caption1 leading-none ${
                        active ? "font-semibold text-on-dark" : "text-on-dark-soft"
                      }`}
                    >
                      {item.code}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {decision?.risks[0] ? (
        <div className="flex items-center gap-2 border-t border-border-dark pt-2.5 text-caption1 text-on-dark">
          <Badge variant="warning" dot className="shrink-0">风险提示</Badge>
          <span className="break-words text-on-dark-soft">
            <AlertTriangle className="mr-1 inline size-3.5 align-text-bottom text-on-dark" aria-hidden="true" />
            {RISK_LABEL[decision.risks[0]] ?? decision.risks[0]}
          </span>
        </div>
      ) : null}
    </Card>
  );
}
