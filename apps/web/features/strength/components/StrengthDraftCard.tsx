"use client";

import { Info, Plus, Trash2, X } from "lucide-react";
import { Card } from "@shared/ui/Card";
import { Button } from "@shared/ui/button";
import { Checkbox } from "@shared/ui/Checkbox";
import { Input } from "@shared/ui/input";
import { cn } from "@shared/lib/utils";
import type { DraftStrengthExercise, DraftStrengthSet } from "../types";
import { RunnerChainBadge } from "./RunnerChainBadge";

interface StrengthDraftCardProps {
  readonly item: DraftStrengthExercise;
  readonly onInspect: (exerciseId: number) => void;
  readonly onRemoveExercise: () => void;
  readonly onAddSet: () => void;
  readonly onRemoveSet: (setLocalId: string) => void;
  readonly onUpdateSet: (setLocalId: string, patch: Partial<DraftStrengthSet>) => void;
}

/**
 * 扁平表格化力量组数录入卡片（8px 紧凑表格，无弹簧手风琴或胶囊堆叠）。
 */
export function StrengthDraftCard({
  item,
  onInspect,
  onRemoveExercise,
  onAddSet,
  onRemoveSet,
  onUpdateSet,
}: StrengthDraftCardProps) {
  const isDuration = item.metric_mode === "duration";
  const isRepsOnly = item.metric_mode === "reps_only";

  return (
    <Card padding="none" data-testid="strength-draft-card">
      <div className="flex items-center justify-between gap-2 border-b border-border-subtle px-4 py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className="min-w-0 break-words text-subheadline font-semibold text-text-primary">{item.name_cn}</h3>
          {item.runner_chain ? <RunnerChainBadge chain={item.runner_chain} /> : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            aria-label={`查看 ${item.name_cn} 说明`}
            onClick={() => onInspect(item.exercise_id)}
            className="focus-ring inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text-muted hover:bg-surface-overlay hover:text-text-primary lg:min-h-10 lg:min-w-10"
          >
            <Info className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={`移除 ${item.name_cn}`}
            onClick={onRemoveExercise}
            className="focus-ring inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text-muted hover:bg-surface-overlay hover:text-error lg:min-h-10 lg:min-w-10"
          >
            <Trash2 className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="@container divide-y divide-border-subtle">
        {item.sets.map((s, idx) => (
          <div
            key={s.localId}
            data-testid="strength-set-row"
            className={cn(
              "grid items-center gap-1 px-2 py-2 @[32rem]:gap-2 @[32rem]:px-4",
              isRepsOnly
                ? "grid-cols-[1.25rem_minmax(0,1fr)_minmax(2.75rem,auto)_auto]"
                : "grid-cols-[1.25rem_minmax(0,1fr)_minmax(0,1fr)_minmax(2.75rem,auto)_auto] @[32rem]:grid-cols-[1.25rem_minmax(0,1.8fr)_minmax(0,1fr)_minmax(2.75rem,auto)_auto]",
            )}
          >
            <span className="num text-center text-caption1 font-medium text-text-muted">
              #{idx + 1}
            </span>

            {!isRepsOnly ? (
              <div className="flex min-w-0 items-center gap-1">
                <button
                  type="button"
                  aria-label="减 2.5kg"
                  onClick={() => {
                    const next = Math.max(0, (Number(s.weight_kg) || 0) - 2.5);
                    onUpdateSet(s.localId, { weight_kg: String(next) });
                  }}
                  className="focus-ring hidden min-h-11 min-w-11 rounded-lg border border-border-subtle bg-surface-overlay text-caption1 text-text-secondary hover:bg-surface-active @[32rem]:block"
                >
                  −
                </button>
                <Input
                  type="number"
                  min="0"
                  step="0.5"
                  value={s.weight_kg}
                  onChange={(e) => onUpdateSet(s.localId, { weight_kg: e.target.value })}
                  aria-label={`第 ${idx + 1} 组重量 kg`}
                  inputMode="decimal"
                  placeholder="kg"
                  className="num px-1 text-center"
                />
                <button
                  type="button"
                  aria-label="加 2.5kg"
                  onClick={() => {
                    const next = (Number(s.weight_kg) || 0) + 2.5;
                    onUpdateSet(s.localId, { weight_kg: String(next) });
                  }}
                  className="focus-ring hidden min-h-11 min-w-11 rounded-lg border border-border-subtle bg-surface-overlay text-caption1 text-text-secondary hover:bg-surface-active @[32rem]:block"
                >
                  +
                </button>
              </div>
            ) : null}

            {isDuration ? (
              <div className="flex min-w-0 items-center gap-1">
                <Input
                  type="number"
                  min="1"
                  value={s.duration_s}
                  onChange={(e) => onUpdateSet(s.localId, { duration_s: e.target.value })}
                  aria-label={`第 ${idx + 1} 组时长 秒`}
                  inputMode="numeric"
                  placeholder="秒"
                  className="num px-1 text-center"
                />
                <span className="text-caption1 text-text-muted">s</span>
              </div>
            ) : (
              <div className="flex min-w-0 items-center gap-1">
                <Input
                  type="number"
                  min="1"
                  value={s.reps}
                  onChange={(e) => onUpdateSet(s.localId, { reps: e.target.value })}
                  aria-label={`第 ${idx + 1} 组次数`}
                  inputMode="numeric"
                  placeholder="次"
                  className="num px-1 text-center"
                />
                <span className="text-caption1 text-text-muted">次</span>
              </div>
            )}

            <button
              type="button"
              aria-pressed={s.is_per_side}
              onClick={() => onUpdateSet(s.localId, { is_per_side: !s.is_per_side })}
              className={`focus-ring min-h-11 whitespace-nowrap rounded-lg border px-1.5 text-caption1 transition-colors ${
                s.is_per_side
                  ? "border-primary/40 bg-primary/10 font-medium text-accent-strong"
                  : "border-border-subtle bg-surface-overlay text-text-muted hover:text-text-primary"
              }`}
            >
              {s.is_per_side ? "单侧" : "双侧"}
            </button>

            <div className="flex items-center justify-end">
              <Checkbox
                checked={s.completed}
                onChange={(checked) => onUpdateSet(s.localId, { completed: checked })}
                ariaLabel={`第 ${idx + 1} 组已完成`}
                className="size-11"
              />
              {item.sets.length > 1 ? (
                <button
                  type="button"
                  aria-label={`删除第 ${idx + 1} 组`}
                  onClick={() => onRemoveSet(s.localId)}
                  className="focus-ring inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-text-muted hover:bg-surface-overlay hover:text-error"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              ) : <span className="size-11" aria-hidden="true" />}
            </div>
          </div>
        ))}
      </div>

      <div className="border-t border-border-subtle px-4 py-2.5">
        <Button type="button" size="sm" variant="outline" onClick={onAddSet}>
          <Plus className="size-3.5" aria-hidden="true" />
          +1 组
        </Button>
      </div>
    </Card>
  );
}
