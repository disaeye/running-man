"use client";

import useSWR from "swr";
import { Plus } from "lucide-react";
import { apiFetch } from "@shared/lib/api";
import { Button } from "@shared/ui/button";
import { Badge } from "@shared/ui/Badge";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@shared/ui/sheet";
import { RUNNER_CHAIN_LABEL, type ExerciseDetailDTO } from "../types";

interface ExerciseDetailDialogProps {
  readonly exerciseId: number | null;
  readonly onClose: () => void;
  readonly onAddExercise?: (detail: ExerciseDetailDTO) => void;
}

export function ExerciseDetailDialog({
  exerciseId,
  onClose,
  onAddExercise,
}: ExerciseDetailDialogProps) {
  const { data: detail, isLoading } = useSWR<ExerciseDetailDTO>(
    exerciseId != null ? `/strength/exercises/${exerciseId}` : null,
    { fetcher: (url: string) => apiFetch<ExerciseDetailDTO>(url) },
  );

  const mediaSrc = detail?.gif_url ?? detail?.thumb_url ?? null;

  return (
    <Sheet open={exerciseId != null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent
        side="bottom"
        className="rounded-t-2xl sm:inset-x-auto sm:left-1/2 sm:w-[calc(100vw-2rem)] sm:max-w-lg sm:-translate-x-1/2"
      >
        <SheetHeader className="border-b border-border-subtle">
          <SheetTitle className="text-body font-semibold">
            {detail?.name_cn ?? (isLoading ? "加载动作说明…" : "动作说明")}
          </SheetTitle>
          {detail?.name_en ? (
            <p className="text-caption1 text-text-muted">{detail.name_en}</p>
          ) : null}
        </SheetHeader>

        <div className="space-y-4 px-4 pb-6 pt-3">
          {isLoading ? (
            <div className="h-44 animate-pulse rounded-xl bg-surface-overlay" />
          ) : detail ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="neutral">{detail.category}</Badge>
                {detail.equipment ? <Badge variant="neutral">{detail.equipment}</Badge> : null}
                {detail.runner_chain ? (
                  <Badge variant="neutral">{RUNNER_CHAIN_LABEL[detail.runner_chain] ?? detail.runner_chain}</Badge>
                ) : null}
                {detail.is_unilateral ? <Badge variant="warning">单侧</Badge> : null}
              </div>

              {mediaSrc ? (
                <div className="flex flex-col items-center gap-2 rounded-lg bg-surface-overlay p-3">
                  {/* Single active animation rendered only inside detail drawer */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={mediaSrc}
                    alt={`${detail.name_cn} 动作演示`}
                    width={160}
                    height={160}
                    className="size-[160px] rounded-lg bg-surface-card object-contain"
                  />
                  <span className="text-caption1 text-text-muted">
                    {detail.media_attribution ?? "© Gym visual"}
                  </span>
                </div>
              ) : (
                <div className="rounded-xl bg-surface-overlay px-3 py-2.5 text-caption1 text-text-muted">
                  当前仅同步动作结构数据，未缓存 GIF 动图（可在「我的 → 力量动作库」选择同步动图）。
                </div>
              )}

              <div className="space-y-1.5">
                <p className="text-caption1 font-medium text-text-secondary">
                  目标肌群：{detail.primary_muscles.join("、")}
                  {detail.secondary_muscles?.length ? ` · 协同：${detail.secondary_muscles.join("、")}` : ""}
                </p>
                {detail.instruction_steps?.length ? (
                  <ol className="list-decimal space-y-1.5 pl-4 text-subheadline text-text-primary">
                    {detail.instruction_steps.map((step, idx) => (
                      <li key={idx}>{step}</li>
                    ))}
                  </ol>
                ) : detail.instructions ? (
                  <p className="text-subheadline leading-relaxed text-text-primary">{detail.instructions}</p>
                ) : null}
              </div>

              {onAddExercise ? (
                <Button
                  type="button"
                  className="w-full"
                  onClick={() => {
                    onAddExercise(detail);
                    onClose();
                  }}
                >
                  <Plus className="size-4" aria-hidden="true" />
                  添加到本次训练
                </Button>
              ) : null}
            </>
          ) : (
            <p className="text-subheadline text-text-muted">未找到该动作详情。</p>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
