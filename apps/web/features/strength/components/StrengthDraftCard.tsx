"use client";

import { Info, Plus, Trash2 } from "lucide-react";
import { Card } from "@shared/ui/Card";
import { Badge } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { Checkbox } from "@shared/ui/Checkbox";
import { Input } from "@shared/ui/input";
import { RUNNER_CHAIN_LABEL, type DraftStrengthExercise, type DraftStrengthSet } from "../types";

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
    <Card padding="none">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="truncate text-subheadline font-semibold text-text-primary">{item.name_cn}</h3>
          {item.runner_chain ? (
            <Badge variant="accent">{RUNNER_CHAIN_LABEL[item.runner_chain] ?? item.runner_chain}</Badge>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            aria-label={`查看 ${item.name_cn} 说明`}
            onClick={() => onInspect(item.exercise_id)}
            className="focus-ring inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-text-muted hover:bg-surface-overlay hover:text-text-primary"
          >
            <Info className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={`移除 ${item.name_cn}`}
            onClick={onRemoveExercise}
            className="focus-ring inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-text-muted hover:bg-surface-overlay hover:text-error"
          >
            <Trash2 className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="divide-y divide-border-subtle">
        {item.sets.map((s, idx) => (
          <div
            key={s.localId}
            className="grid grid-cols-12 items-center gap-2 px-4 py-2"
          >
            <span className="num col-span-1 text-center text-caption1 font-medium text-text-muted">
              #{idx + 1}
            </span>

            {!isRepsOnly ? (
              <div className="col-span-5 flex items-center gap-1 sm:col-span-4">
                <button
                  type="button"
                  aria-label="减 2.5kg"
                  onClick={() => {
                    const next = Math.max(0, (Number(s.weight_kg) || 0) - 2.5);
                    onUpdateSet(s.localId, { weight_kg: String(next) });
                  }}
                  className="focus-ring min-h-10 min-w-9 rounded-lg border border-border-subtle bg-surface-overlay text-caption1 text-text-secondary hover:bg-surface-active"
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
                  placeholder="kg"
                  className="px-2 text-center font-mono"
                />
                <button
                  type="button"
                  aria-label="加 2.5kg"
                  onClick={() => {
                    const next = (Number(s.weight_kg) || 0) + 2.5;
                    onUpdateSet(s.localId, { weight_kg: String(next) });
                  }}
                  className="focus-ring min-h-10 min-w-9 rounded-lg border border-border-subtle bg-surface-overlay text-caption1 text-text-secondary hover:bg-surface-active"
                >
                  +
                </button>
              </div>
            ) : null}

            {isDuration ? (
              <div className="col-span-3 flex items-center gap-1">
                <Input
                  type="number"
                  min="1"
                  value={s.duration_s}
                  onChange={(e) => onUpdateSet(s.localId, { duration_s: e.target.value })}
                  aria-label={`第 ${idx + 1} 组时长 秒`}
                  placeholder="秒"
                  className="px-2 text-center font-mono"
                />
                <span className="text-caption1 text-text-muted">s</span>
              </div>
            ) : (
              <div className={`${isRepsOnly ? "col-span-5" : "col-span-3"} flex items-center gap-1`}>
                <Input
                  type="number"
                  min="1"
                  value={s.reps}
                  onChange={(e) => onUpdateSet(s.localId, { reps: e.target.value })}
                  aria-label={`第 ${idx + 1} 组次数`}
                  placeholder="次"
                  className="px-2 text-center font-mono"
                />
                <span className="text-caption1 text-text-muted">次</span>
              </div>
            )}

            <button
              type="button"
              aria-pressed={s.is_per_side}
              onClick={() => onUpdateSet(s.localId, { is_per_side: !s.is_per_side })}
              className={`focus-ring col-span-2 min-h-10 rounded-lg border px-1.5 text-caption1 transition-colors ${
                s.is_per_side
                  ? "border-primary/40 bg-primary/10 font-medium text-accent-strong"
                  : "border-border-subtle bg-surface-overlay text-text-muted hover:text-text-primary"
              }`}
            >
              {s.is_per_side ? "单侧" : "双侧"}
            </button>

            <div className={`${isRepsOnly ? "col-span-4" : "col-span-2"} flex items-center justify-end gap-1`}>
              <Checkbox
                checked={s.completed}
                onChange={(checked) => onUpdateSet(s.localId, { completed: checked })}
                ariaLabel={`第 ${idx + 1} 组已完成`}
              />
              {item.sets.length > 1 ? (
                <button
                  type="button"
                  aria-label={`删除第 ${idx + 1} 组`}
                  onClick={() => onRemoveSet(s.localId)}
                  className="focus-ring inline-flex min-h-10 min-w-8 items-center justify-center rounded-lg text-caption1 text-text-muted hover:bg-surface-overlay hover:text-error"
                >
                  ×
                </button>
              ) : null}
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
