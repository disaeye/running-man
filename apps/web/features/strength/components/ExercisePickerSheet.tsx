"use client";

import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@shared/ui/sheet";
import { ExerciseCatalogPanel } from "./ExerciseCatalogPanel";
import type { CatalogExerciseItem } from "../types";

interface ExercisePickerSheetProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSelectExercise: (exercise: CatalogExerciseItem) => void;
  readonly onInspectExercise: (exerciseId: number) => void;
}

export function ExercisePickerSheet({
  open,
  onOpenChange,
  onSelectExercise,
  onInspectExercise,
}: ExercisePickerSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col sm:max-w-lg" data-testid="exercise-picker-sheet">
        <SheetHeader className="border-b border-border-subtle">
          <SheetTitle className="text-body font-semibold">选择训练动作</SheetTitle>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {open ? (
            <ExerciseCatalogPanel
              enabled={open}
              onSelectExercise={(item) => {
                onSelectExercise(item);
                onOpenChange(false);
              }}
              onInspectExercise={onInspectExercise}
            />
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
