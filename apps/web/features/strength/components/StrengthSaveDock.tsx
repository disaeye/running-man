"use client";

import { Button } from "@shared/ui/button";

interface StrengthSaveDockProps {
  readonly exerciseCount: number;
  readonly setsCount: number;
  readonly volumeKg: number;
  readonly disabled: boolean;
  readonly saving: boolean;
  readonly onSave: () => void;
}

export function StrengthSaveDock({
  exerciseCount,
  setsCount,
  volumeKg,
  disabled,
  saving,
  onSave,
}: StrengthSaveDockProps) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border-default bg-surface-card px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-[var(--shadow-lg)] lg:hidden">
      <div className="mx-auto flex max-w-screen-md items-center justify-between gap-3">
        <p className="num text-caption1 text-text-secondary">
          {exerciseCount} 动作 · {setsCount} 组 · {volumeKg} kg
        </p>
        <Button type="button" disabled={disabled} onClick={onSave}>
          {saving ? "保存中…" : "保存训练"}
        </Button>
      </div>
    </div>
  );
}
