"use client";

import { Badge } from "@shared/ui/Badge";
import type { Goal } from "@shared/types/goals";

/** 目标切换条：8px 圆角分段控件风格，主目标优先展示。 */
export function GoalSelector({ goals, selectedId, onSelect }: {
  goals: Goal[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2" data-testid="goal-selector">
      {goals.map((goal) => {
        const selected = selectedId === goal.goal_id;
        return (
          <button
            key={goal.goal_id}
            type="button"
            onClick={() => onSelect(goal.goal_id)}
            aria-pressed={selected}
            className={`focus-ring tactile flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-subheadline transition-colors ${
              selected
                ? "border-primary/40 bg-primary/10 font-semibold text-accent-strong"
                : "border-border-subtle bg-surface-overlay text-text-secondary hover:bg-surface-active hover:text-text-primary"
            }`}
          >
            <span className="max-w-40 truncate">{goal.title}</span>
            {goal.is_primary ? <Badge variant="current">主</Badge> : null}
            {goal.status !== "active" ? (
              <Badge variant="neutral">{goal.status === "achieved" ? "已达成" : "已放弃"}</Badge>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
