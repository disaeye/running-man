"use client";

import { useRef, useState } from "react";
import dynamic from "next/dynamic";
import { DialogSkeleton } from "@shared/ui/DialogSkeleton";
import type { DaySheetMode } from "@features/calendar/components/CalendarDaySheet";
import type { ActivitySummary } from "@shared/types/activity";
import type { CalendarEventDTO } from "@features/calendar/components/types";
import type { WellnessPoint } from "@features/health/hooks/useWellness";

const CalendarDaySheet = dynamic(
  () => import("@features/calendar/components/CalendarDaySheet").then((m) => m.CalendarDaySheet),
  { ssr: false, loading: () => <DialogSkeleton /> },
);
const TrainingAddSheet = dynamic(
  () => import("@features/training/components/TrainingAddSheet").then((m) => m.TrainingAddSheet),
  { ssr: false, loading: () => <DialogSkeleton /> },
);
const PlanGenerateDialog = dynamic(
  () => import("@features/plan/components/PlanGenerateDialog").then((m) => m.PlanGenerateDialog),
  { ssr: false, loading: () => <DialogSkeleton /> },
);

interface HomeTrainingSheetsProps {
  readonly editingDate: string | null;
  readonly today: string;
  readonly defaultAddDate: string;
  readonly returnTo: string;
  readonly selectedActivities: readonly ActivitySummary[];
  readonly selectedEvents: readonly CalendarEventDTO[];
  readonly confirmedActivities: ReadonlyMap<string, ActivitySummary>;
  readonly sheetMode: DaySheetMode | undefined;
  readonly defaultSport: string;
  readonly wellness: WellnessPoint | null;
  readonly wellnessLoading: boolean;
  readonly wellnessError: string | null;
  readonly addOpen: boolean;
  readonly generateOpen: boolean;
  readonly trainingDays: number | undefined;
  readonly onRetryWellness: () => void;
  readonly onSave: () => void;
  readonly onCloseDaySheet: () => void;
  readonly onAddOpenChange: (open: boolean) => void;
  readonly onOpenGenerate: () => void;
  readonly onCloseGenerate: () => void;
  readonly onGenerated: () => Promise<void>;
}

export function HomeTrainingSheets({
  editingDate,
  today,
  defaultAddDate,
  returnTo,
  selectedActivities,
  selectedEvents,
  confirmedActivities,
  sheetMode,
  defaultSport,
  wellness,
  wellnessLoading,
  wellnessError,
  addOpen,
  generateOpen,
  trainingDays,
  onRetryWellness,
  onSave,
  onCloseDaySheet,
  onAddOpenChange,
  onOpenGenerate,
  onCloseGenerate,
  onGenerated,
}: HomeTrainingSheetsProps) {
  const generatePendingRef = useRef(false);
  const [daySheetMounted, setDaySheetMounted] = useState(editingDate != null);
  const [addMounted, setAddMounted] = useState(addOpen);
  const [generateMounted, setGenerateMounted] = useState(generateOpen);

  if (editingDate != null && !daySheetMounted) setDaySheetMounted(true);
  if (addOpen && !addMounted) setAddMounted(true);
  if (generateOpen && !generateMounted) setGenerateMounted(true);

  return (
    <>
      {daySheetMounted ? (
        <CalendarDaySheet
          selectedDate={editingDate}
          today={today}
          returnTo={returnTo}
          activities={selectedActivities}
          editingEvent={selectedEvents[0]}
          events={selectedEvents}
          confirmedActivities={confirmedActivities}
          initialMode={sheetMode}
          defaultSport={defaultSport}
          wellness={wellness}
          wellnessLoading={wellnessLoading}
          wellnessError={wellnessError}
          onRetryWellness={onRetryWellness}
          onSave={onSave}
          onClose={onCloseDaySheet}
          onActivitySaved={onSave}
        />
      ) : null}
      {addMounted ? (
        <TrainingAddSheet
          open={addOpen}
          date={defaultAddDate}
          defaultSport={defaultSport}
          onOpenChange={onAddOpenChange}
          onOpenGenerate={() => {
            generatePendingRef.current = true;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (generatePendingRef.current) {
              generatePendingRef.current = false;
              onOpenGenerate();
              return;
            }
            document.querySelector<HTMLElement>('[data-testid="training-add-button"]')?.focus();
          }}
          onSaved={onSave}
        />
      ) : null}
      {generateMounted ? (
        <PlanGenerateDialog
          open={generateOpen}
          onClose={onCloseGenerate}
          onGenerated={onGenerated}
          trainingDays={trainingDays}
        />
      ) : null}
    </>
  );
}
