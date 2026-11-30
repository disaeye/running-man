"use client";

import useSWR from "swr";
import { usePersonalRecords } from "@features/performance/hooks/usePersonalRecords";
import { StatStrip, type StatItem } from "@shared/ui/StatStrip";
import { Badge } from "@shared/ui/Badge";
import { TextLink } from "@shared/ui/TextLink";
import { GoalTimeScale } from "@features/goals/components/GoalTimeScale";
import { formatClock, formatPaceFromSeconds } from "@shared/lib/format";
import { activityDetailUrl } from "@shared/config/training-nav";
import { apiFetch } from "@shared/lib/api";
import { NO_VALUE } from "@shared/lib/use-data-state";
import type { Goal } from "@shared/types/goals";

interface PredictionResponse {
  predictions: { label: string; distance_m: number; time_s: number }[];
  confidence: string | null;
  data_sufficient: boolean;
}

function distanceKey(distance: number) {
  if (Math.abs(distance - 5000) <= 25) return "5000";
  if (Math.abs(distance - 10000) <= 50) return "10000";
  if (Math.abs(distance - 21097.5) <= 50) return "half";
  if (Math.abs(distance - 42195) <= 50) return "marathon";
  return String(distance);
}

export function GoalHeroSummary({
  goal,
  days,
  today,
}: {
  goal: Goal;
  days: number | null;
  today?: string;
}) {
  const records = usePersonalRecords();
  const { data: prediction } = useSWR<PredictionResponse>(
    "/race/predict",
    () => apiFetch<PredictionResponse>("/race/predict"),
    { shouldRetryOnError: false },
  );
  const pb =
    records.data.find((record) => goal.race_distance_m != null && record.type.includes(distanceKey(goal.race_distance_m)))
      ?.value_formatted ?? null;
  const predicted = prediction?.predictions.find(
    (point) => goal.race_distance_m != null && Math.abs(point.distance_m - goal.race_distance_m) <= 50,
  );

  const isAchieved = goal.status === "achieved";
  const isAbandoned = goal.status === "abandoned";
  const isPastDue = Boolean(today && goal.target_date && goal.target_date < today && goal.status === "active");
  const isRaceDay = Boolean(today && goal.target_date && goal.target_date === today && goal.status === "active");

  const items: StatItem[] = [
    ...(isAchieved && goal.race_actual_time_s != null
      ? [
          {
            key: "actual",
            label: "实测完赛",
            tone: "recovery" as const,
            value: formatClock(goal.race_actual_time_s),
            delta: goal.race_distance_m
              ? `${formatPaceFromSeconds(Math.round(goal.race_actual_time_s / (goal.race_distance_m / 1000)))}/km`
              : null,
          },
        ]
      : []),
    {
      key: "target",
      label: "目标成绩",
      tone: "warm",
      value: goal.race_target_time_s ? formatClock(goal.race_target_time_s) : null,
      delta:
        goal.race_target_time_s && goal.race_distance_m
          ? `${formatPaceFromSeconds(Math.round(goal.race_target_time_s / (goal.race_distance_m / 1000)))}/km`
          : null,
    },
    {
      key: "pred",
      label: "当前预测",
      tone: "strain",
      value: predicted ? formatClock(predicted.time_s) : null,
      delta:
        predicted && goal.race_distance_m
          ? `${formatPaceFromSeconds(Math.round(predicted.time_s / (goal.race_distance_m / 1000)))}/km`
          : null,
    },
    {
      key: "pb",
      label: "历史 PB",
      tone: "recovery",
      value: pb,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge dot variant="dark">{goal.type === "event" ? "比赛目标" : "训练目标"}</Badge>
            {goal.is_primary ? <Badge dot variant="warm">主目标</Badge> : null}
          </div>
          <h2 className="text-title2 font-semibold text-on-dark">{goal.title}</h2>
          <p className="num text-caption1 text-on-dark-soft">
            {goal.target_date ?? "尚未设置比赛日期"}
            {goal.race_distance_m ? ` · ${(goal.race_distance_m / 1000).toFixed(2)} km` : ""}
          </p>
        </div>

        <div className="shrink-0 text-right">
          {isAchieved ? (
            <>
              <Badge dot variant="success">已完赛</Badge>
              {goal.race_actual_time_s != null ? (
                <div className="num mt-1 text-caption1 text-on-dark-soft">{formatClock(goal.race_actual_time_s)}</div>
              ) : null}
            </>
          ) : isAbandoned ? (
            <div className="text-title2 font-semibold text-on-dark-soft">已放弃</div>
          ) : isPastDue ? (
            <>
              <Badge dot variant="warning">已到赛期</Badge>
              <div className="mt-1 text-caption1 text-on-dark-soft">待记录完赛成绩</div>
            </>
          ) : isRaceDay ? (
            <>
              <div className="text-title2 font-semibold text-on-dark">比赛日</div>
              <div className="text-caption1 text-on-dark-soft">就在今天</div>
            </>
          ) : days == null ? (
            <div className="text-subheadline font-medium text-on-dark-soft">{NO_VALUE}</div>
          ) : (
            <div className="flex items-baseline justify-end gap-1">
              <span className="num text-display-sm font-semibold text-on-dark">{days}</span>
              <span className="text-caption1 text-on-dark-soft">天后开赛</span>
            </div>
          )}
        </div>
      </div>

      <StatStrip items={items} columns={items.length >= 4 ? 4 : 3} compact surface="dark" />

      <GoalTimeScale
        pbFormatted={pb}
        predictedTimeS={predicted?.time_s ?? null}
        targetTimeS={goal.race_target_time_s ?? null}
      />

      {goal.race_activity_id ? (
        <div className="flex justify-end">
          <TextLink
            href={activityDetailUrl(goal.race_activity_id, "/goals")}
            arrow
            className="text-on-dark underline decoration-border-dark hover:text-on-dark-soft"
          >
            查看关联完赛活动
          </TextLink>
        </div>
      ) : null}
    </div>
  );
}
