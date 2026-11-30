"use client";

import { useSWRConfig } from "swr";
import { Sparkles } from "lucide-react";
import { invalidateGoalDependents } from "@features/data/lib/invalidate-after-sync";
import { Card, PageCard } from "@shared/ui/Card";
import { PageGrid, GridSpan } from "@shared/ui/PageGrid";
import { Badge } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { RaceResultEntry } from "@features/goals/components/RaceResultEntry";
import { GoalHeroSummary } from "@features/goals/components/GoalHeroSummary";
import { GoalPhases } from "@features/goals/components/GoalPhases";
import { GoalProgress } from "@features/goals/components/GoalProgress";
import { GoalsPageSkeleton } from "@features/goals/components/GoalsPageSkeleton";
import { MilestoneList } from "@features/goals/components/MilestoneList";
import { GoalLoadForecast } from "@features/goals/components/GoalLoadForecast";
import { GoalAdjustments } from "@features/goals/components/GoalAdjustments";
import { useGoal, createMilestone, toggleMilestone, updateMilestone } from "@features/goals/hooks/useGoals";
import { useGoalRefresh } from "@features/goals/hooks/useGoalRefresh";
import { usePlanAdjustments } from "@features/goals/hooks/usePlanAdjustments";
import { useAthleteTimezone, athleteToday } from "@shared/lib/training-day";
import { GOAL_TYPES, type Goal } from "@shared/types/goals";

export function GoalDetailArea({ goalId, onGenerate }: {
  goalId: string;
  onGenerate: () => void;
}) {
  const { mutate } = useSWRConfig();
  const { goal, milestones, refresh, loading } = useGoal(goalId);
  const timezone = useAthleteTimezone();
  const adjustments = usePlanAdjustments();
  const { refreshGoal, loading: refreshLoading, error: refreshError } = useGoalRefresh();
  const pendingAdjustments = adjustments.data.filter((item) => item.status === "pending").length;
  const today = athleteToday(timezone);
  const days = goal?.target_date
    ? Math.max(0, Math.ceil((new Date(goal.target_date).getTime() - new Date(today).getTime()) / 86400000))
    : null;

  if (loading && !goal) return <GoalsPageSkeleton />;
  if (!goal) return null;

  const isEvent = goal.type === "event";
  const canGenerate = isEvent && goal.status === "active" && goal.target_date != null && goal.race_distance_m != null;
  const racePassed = isEvent && goal.status === "active" && goal.target_date != null && goal.target_date < today;

  const milestonesCard = (
    <PageCard title="里程碑" className={pendingAdjustments === 0 && milestones.length > 0 ? "h-full" : ""}>
      <MilestoneList
        milestones={milestones}
        goalId={goalId}
        goalUnit={goal.unit}
        onToggle={async (id) => {
          await toggleMilestone(goalId, id, !milestones.find((m) => m.milestone_id === id)?.achieved);
          await refresh();
        }}
        onSave={async (id, draft) => {
          if (id) await updateMilestone(goalId, id, draft);
          else await createMilestone(goalId, draft);
          await refresh();
        }}
      />
    </PageCard>
  );

  return (
    <div className="content-swap space-y-4">
      {isEvent ? (
        <>
          <PageGrid>
            <GridSpan span={5}>
              <Card tone="dark" className="h-full justify-between gap-4">
                <GoalHeroSummary goal={goal} days={days} today={today} />
                <DetailActions
                  dark
                  onGenerate={canGenerate ? onGenerate : undefined}
                  onRecordResult={
                    racePassed
                      ? () => void Promise.all([refresh(), invalidateGoalDependents(mutate, goalId)])
                      : undefined
                  }
                  goalForResult={racePassed ? goal : null}
                />
              </Card>
            </GridSpan>
            <GridSpan span={7}>
              <GoalLoadForecast today={today} targetDate={goal.target_date} timezone={timezone} />
            </GridSpan>
          </PageGrid>

          <PageGrid>
            <GridSpan span={7}>
              {goal.target_date ? (
                <GoalPhases goalId={goalId} today={today} onGenerate={canGenerate ? onGenerate : undefined} />
              ) : (
                <PageCard title="训练阶段" className="h-full">
                  <p className="text-subheadline text-text-muted">请先设置目标比赛日期以生成周期训练阶段。</p>
                </PageCard>
              )}
            </GridSpan>
            <GridSpan span={5} className="space-y-4">
              {pendingAdjustments > 0 ? (
                <GoalAdjustments adjustments={adjustments.data} onDecided={adjustments.reload} />
              ) : null}
              {milestonesCard}
            </GridSpan>
          </PageGrid>
        </>
      ) : (
        <>
          <Card variant="action">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-caption1 font-medium text-text-muted">
                  训练目标 · {(GOAL_TYPES[goal.type] ?? GOAL_TYPES.event).label}
                </div>
                <h2 className="mt-1 text-title2 font-semibold text-text-primary">{goal.title}</h2>
                <p className="mt-1 text-subheadline text-text-muted">
                  {goal.target_date ? `目标日期 ${goal.target_date}` : "未设置目标日期"}
                  {goal.start_date ? ` · 起算 ${goal.start_date}` : ""}
                </p>
              </div>
              {goal.is_primary ? <Badge variant="accent">主目标</Badge> : null}
            </div>
          </Card>

          <PageGrid>
            <GridSpan span={5}>
              <GoalProgress
                goal={goal}
                onRefresh={() =>
                  void refreshGoal(goalId)
                    .then(() => Promise.all([refresh(), invalidateGoalDependents(mutate, goalId)]))
                    .catch(() => undefined)
                }
                refreshLoading={refreshLoading}
                refreshError={refreshError}
              />
            </GridSpan>
            <GridSpan span={7}>
              <GoalLoadForecast today={today} targetDate={goal.target_date} timezone={timezone} />
            </GridSpan>
          </PageGrid>

          {milestonesCard}
        </>
      )}
    </div>
  );
}

export function DetailActions({ dark = false, onGenerate, onRecordResult, goalForResult }: {
  dark?: boolean;
  onGenerate?: () => void;
  onRecordResult?: () => void;
  goalForResult?: Goal | null;
}) {
  if (!onGenerate && !(onRecordResult && goalForResult)) return null;
  return (
    <div className={`flex flex-wrap items-center justify-end gap-2 border-t pt-3 ${dark ? "border-border-dark" : "border-border-subtle"}`}>
      {onGenerate ? (
        <Button type="button" variant={dark ? "default" : "secondary"} size="sm" onClick={onGenerate}>
          <Sparkles className={`size-3.5 ${dark ? "" : "text-accent-strong"}`} aria-hidden />
          生成 / 调整训练计划
        </Button>
      ) : null}
      {onRecordResult && goalForResult ? (
        <RaceResultEntry goal={goalForResult} onRecorded={onRecordResult} />
      ) : null}
    </div>
  );
}
