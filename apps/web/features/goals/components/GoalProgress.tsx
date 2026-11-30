"use client";

import { Card } from "@shared/ui/Card";
import { CardHeader } from "@shared/ui/CardHeader";
import { StatStrip, type StatItem } from "@shared/ui/StatStrip";
import { Button } from "@shared/ui/button";
import { RefreshSpinner } from "./RefreshSpinner";
import type { Goal } from "@shared/types/goals";
import { goalReading } from "@features/goals/lib/goal-value";

interface GoalProgressProps {
  goal: Goal;
  onRefresh: () => void;
  refreshLoading: boolean;
  refreshError: string | null;
}

function baselinePct(goal: Goal): number | null {
  const baseline = goal.baseline_value;
  const target = goal.target_value;
  if (baseline == null || target == null || baseline === target) return null;
  const done = goal.direction === "decrease" ? baseline - goal.current_value : goal.current_value - baseline;
  const total = goal.direction === "decrease" ? baseline - target : target - baseline;
  if (total <= 0) return null;
  return Math.min(100, Math.max(0, (done / total) * 100));
}

function increasePct(goal: Goal): number | null {
  if (goal.type === "weight" && goal.baseline_value != null) return baselinePct(goal);
  const target = goal.target_value;
  if (target == null || target <= 0) return null;
  return Math.min(100, Math.max(0, (goal.current_value / target) * 100));
}

export function GoalProgress({ goal, onRefresh, refreshLoading, refreshError }: GoalProgressProps) {
  const pct = goal.direction === "decrease" ? baselinePct(goal) : increasePct(goal);
  const achieved = goal.status === "achieved";
  const progressPct = achieved ? 100 : pct;
  const current = goalReading(goal, goal.current_value);
  const target = goalReading(goal, goal.target_value);
  const baseline = goal.type === "weight" ? goalReading(goal, goal.baseline_value) : null;

  const items: StatItem[] = [
    ...(baseline ? [{ key: "baseline", label: "起始值", value: baseline.value, unit: baseline.unit ?? undefined }] : []),
    { key: "current", label: "当前值", value: current?.value ?? null, unit: current?.unit ?? undefined },
    { key: "target", label: "目标值", value: target?.value ?? null, unit: target?.unit ?? undefined },
    { key: "pct", label: "达成率", value: progressPct != null ? `${Math.round(progressPct)}%` : null },
  ];

  return (
    <Card padding="md" className="h-full space-y-4">
      <CardHeader
        title="目标进度"
        trailing={
          !achieved ? (
            <Button variant="secondary" size="sm" onClick={onRefresh} disabled={refreshLoading}>
              {refreshLoading ? (
                <span className="inline-flex items-center gap-1.5">
                  <RefreshSpinner />
                  刷新中…
                </span>
              ) : (
                "刷新进度"
              )}
            </Button>
          ) : undefined
        }
      />

      <StatStrip items={items} columns={items.length >= 4 ? 4 : 3} compact bordered={false} />

      {progressPct != null ? (
        <div className="space-y-1.5">
          <div className="flex justify-between text-caption1 text-text-muted">
            <span>
              {achieved ? "目标已达成" : goal.direction === "decrease" ? "正在向目标体重趋近" : "按起算日累计中"}
            </span>
            <span className="num font-medium text-text-primary">{Math.round(progressPct)}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-surface-overlay">
            <div
              className={`h-full rounded-full ${achieved ? "bg-fill-recovery" : "bg-primary"}`}
              style={{ width: `${Math.min(100, Math.max(0, progressPct))}%` }}
            />
          </div>
        </div>
      ) : (
        <p className="text-caption1 text-text-muted">尚未填写目标数值</p>
      )}

      {refreshError ? <p role="alert" className="text-caption1 text-error">{refreshError}</p> : null}
    </Card>
  );
}
