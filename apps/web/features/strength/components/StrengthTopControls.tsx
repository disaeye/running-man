"use client";

import { RotateCcw } from "lucide-react";
import { Card } from "@shared/ui/Card";
import { Badge } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { DateInput } from "@shared/ui/DateInput";
import { Input } from "@shared/ui/input";
import type { StoredStrengthDraft } from "../lib/strength-draft-storage";

const RPE_OPTIONS = [
  { value: 6, label: "轻松" },
  { value: 7, label: "稳健" },
  { value: 8, label: "刺激" },
  { value: 9, label: "极限" },
] as const;

interface StrengthTopControlsProps {
  readonly title: string;
  readonly day: string;
  readonly rpe: number;
  readonly isEditingWatch: boolean;
  readonly totals: { readonly sets: number; readonly vol: number };
  readonly exerciseCount: number;
  readonly watchMeta: { readonly durationS: number | null; readonly avgHr: number | null } | null;
  readonly pendingRestore: StoredStrengthDraft | null;
  readonly onTitleChange: (title: string) => void;
  readonly onDayChange: (day: string) => void;
  readonly onRpeChange: (rpe: number) => void;
  readonly onRestoreDraft: (draft: StoredStrengthDraft) => void;
  readonly onDiscardDraft: () => void;
}

export function StrengthTopControls({
  title,
  day,
  rpe,
  isEditingWatch,
  totals,
  exerciseCount,
  watchMeta,
  pendingRestore,
  onTitleChange,
  onDayChange,
  onRpeChange,
  onRestoreDraft,
  onDiscardDraft,
}: StrengthTopControlsProps) {
  return (
    <>
      {pendingRestore && exerciseCount === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-subtle bg-surface-subtle px-4 py-3 text-caption1">
          <span className="font-medium text-text-primary">
            检测到未保存的力量训练草稿（{pendingRestore.drafts.length} 个动作）
          </span>
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" variant="outline" onClick={onDiscardDraft}>
              丢弃
            </Button>
            <Button type="button" size="sm" onClick={() => onRestoreDraft(pendingRestore)}>
              <RotateCcw className="size-3.5" aria-hidden="true" />
              恢复草稿
            </Button>
          </div>
        </div>
      ) : null}

      <Card className="gap-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
          <Input value={title} onChange={(e) => onTitleChange(e.target.value)} aria-label="课程名称" className="sm:col-span-5" />
          {isEditingWatch ? (
            <Input type="date" value={day} disabled aria-label="训练日期" className="font-mono sm:col-span-3" />
          ) : (
            <DateInput value={day} onChange={onDayChange} aria-label="训练日期" className="sm:col-span-3" />
          )}
          <div className="flex items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface-overlay px-3 py-1 sm:col-span-4">
            <span className="text-caption1 text-text-muted">RPE</span>
            <div className="flex gap-1">
              {RPE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onRpeChange(opt.value)}
                  aria-pressed={rpe === opt.value}
                  title={`RPE ${opt.value} ${opt.label}`}
                    className={`focus-ring num flex min-h-11 min-w-11 items-center justify-center gap-0.5 rounded-lg px-1.5 text-caption1 transition-colors lg:min-h-10 lg:min-w-10 ${
                    rpe === opt.value
                      ? "bg-surface-raised font-semibold text-accent-strong shadow-[var(--shadow-card)]"
                      : "text-text-secondary hover:bg-surface-active hover:text-text-primary"
                  }`}
                >
                  <span>{opt.value}</span>
                  <span className="hidden text-caption1 sm:inline">{opt.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 这一页的结论是总容量：给它 display 级字号，动作数与组数作为依据。 */}
        <div className="num flex flex-wrap items-end justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="text-conclusion font-bold tracking-tight text-text-primary">
              {totals.vol}
              <span className="ml-1 text-caption1 font-normal text-text-muted">kg 总容量</span>
            </span>
            <span className="text-caption1 text-text-secondary">{exerciseCount} 个动作</span>
            <span className="text-caption1 text-text-secondary">{totals.sets} 组完成</span>
          </div>
          {watchMeta ? (
            <Badge variant="neutral">
              手表记录{watchMeta.durationS ? ` · ${Math.round(watchMeta.durationS / 60)} 分钟` : ""}
              {watchMeta.avgHr ? ` · ${watchMeta.avgHr} bpm` : ""}
            </Badge>
          ) : null}
        </div>
      </Card>
    </>
  );
}
