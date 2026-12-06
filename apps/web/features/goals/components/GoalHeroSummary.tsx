"use client";

import useSWR from "swr";
import { usePersonalRecords } from "@features/performance/hooks/usePersonalRecords";
import { Badge } from "@shared/ui/Badge";
import { TextLink } from "@shared/ui/TextLink";
import { GoalTimeScale } from "@features/goals/components/GoalTimeScale";
import { elapsedFraction, findRaceRecord } from "@features/goals/lib/race-record";
import { activityDetailUrl } from "@shared/config/training-nav";
import { apiFetch } from "@shared/lib/api";
import { NO_VALUE } from "@shared/lib/use-data-state";
import type { Goal } from "@shared/types/goals";

interface PredictionResponse {
  predictions: { label: string; distance_m: number; time_s: number }[];
  confidence: string | null;
  data_sufficient: boolean;
}

function CountdownRing({ days, progress }: { readonly days: number; readonly progress: number | null }) {
  const size = 68;
  const r = 28;

  return (
    <div className="relative grid size-[68px] shrink-0 place-items-center" role="img" aria-label={`距离开赛 ${days} 天`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle cx={34} cy={34} r={r} fill="none" stroke="var(--color-surface-overlay)" strokeWidth={5.5} />
        {progress != null && progress > 0 ? (
          <circle cx={34} cy={34} r={r} fill="none" stroke="var(--color-primary)" strokeWidth={5.5}
            pathLength={100} strokeDasharray={progress < 1 ? `${progress * 100} 100` : undefined} />
        ) : null}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="num text-title2 font-bold leading-none text-accent-strong">{days}</span>
        <span className="mt-0.5 text-caption1 leading-none text-text-muted">天</span>
      </div>
    </div>
  );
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
  const pb = findRaceRecord(goal.race_distance_m, records.data);
  const predicted = prediction?.predictions.find(
    (point) => goal.race_distance_m != null && Math.abs(point.distance_m - goal.race_distance_m) <= 50,
  );

  const isAchieved = goal.status === "achieved";
  const isAbandoned = goal.status === "abandoned";
  const isPastDue = Boolean(today && goal.target_date && goal.target_date < today && goal.status === "active");
  const isRaceDay = Boolean(today && goal.target_date && goal.target_date === today && goal.status === "active");

  // 一句人话：这一页的结论，而不是又一个日期。
  const conclusion = isAchieved
    ? "这个目标已经达成"
    : isAbandoned
      ? "这个目标已放弃"
      : isRaceDay
        ? "今天就是比赛日"
        : isPastDue
          ? "比赛日已过，还没有记录成绩"
          : days == null
            ? "还没有设定比赛日期"
            : days > 0
              ? `距离比赛还有 ${days} 天`
              : "比赛日就是今天";

  return (
    <div data-testid="goal-race-summary" className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-1">
          {goal.is_primary ? <Badge dot variant="warm">主目标</Badge> : null}
          <h2 className="text-metric-xl font-bold tracking-tight text-text-primary">{goal.title}</h2>
          <p className="text-headline font-semibold text-text-primary">{conclusion}</p>
          <p className="num text-caption1 text-text-muted">
            {goal.target_date ?? NO_VALUE}
            {goal.race_distance_m ? ` · ${(goal.race_distance_m / 1000).toFixed(2)} km` : ""}
          </p>
        </div>

        <div className="shrink-0 text-right">
          {isAchieved ? (
            <Badge dot variant="success">已完赛</Badge>
          ) : isAbandoned ? (
            <Badge variant="neutral">已放弃</Badge>
          ) : isPastDue ? (
            <Badge dot variant="warning">待记录</Badge>
          ) : isRaceDay ? (
            <Badge dot variant="current">比赛日</Badge>
          ) : days == null ? (
            <div className="text-subheadline font-medium text-text-muted">{NO_VALUE}</div>
          ) : (
            <CountdownRing days={days} progress={elapsedFraction(days, goal.start_date ?? goal.created_at.slice(0, 10), goal.target_date)} />
          )}
        </div>
      </div>

      <GoalTimeScale
        distanceM={goal.race_distance_m}
        pbTimeS={pb?.valueSeconds ?? null}
        predictedTimeS={predicted?.time_s ?? null}
        targetTimeS={goal.race_target_time_s ?? null}
        actualTimeS={isAchieved ? goal.race_actual_time_s : null}
      />

      {goal.race_activity_id ? (
        <div className="flex justify-end">
          <TextLink href={activityDetailUrl(goal.race_activity_id, "/goals")} arrow>
            关联活动
          </TextLink>
        </div>
      ) : null}
    </div>
  );
}
