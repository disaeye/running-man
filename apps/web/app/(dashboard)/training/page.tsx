"use client";

import { Suspense, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { activityLocalDay } from "@shared/lib/training-day";
import { HomeSetupCard } from "@features/today/components/HomeSetupCard";
import { HomeCalendarToolbar } from "@features/calendar/components/HomeCalendarToolbar";
import type { DaySheetMode } from "@features/calendar/components/CalendarDaySheet";
import { HomeTrainingSheets } from "@features/calendar/components/HomeTrainingSheets";
import { TrainingFamilyFilter } from "@features/calendar/components/TrainingFamilyFilter";
import { TrainingViewPanels } from "@features/calendar/components/TrainingViewPanels";
import { TrainingLogView } from "@features/activity/components/TrainingLogView";
import { resolveCalendarView } from "@features/calendar/lib/calendar-view";
import {
  buildCalendarUrl,
  dailyTss,
  parseCalendarDateParam,
  parseSportFamilyParam,
} from "@features/calendar/lib/calendar-url-state";
import { defaultSportForFamily } from "@features/calendar/lib/workout-prescription";
import { useTrainingAddDefaults } from "@features/training/lib/training-add-defaults";
import { useHomeTraining } from "./use-home-training";

export default function TrainingPage() {
  return (
    <Suspense fallback={null}>
      <UnifiedTrainingHome />
    </Suspense>
  );
}

function UnifiedTrainingHome() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const params = new URLSearchParams(searchParams.toString());
  const view = resolveCalendarView(params.get("view"));
  const family = parseSportFamilyParam(params.get("sport"));
  const explicitAnchor = parseCalendarDateParam(params.get("date"));

  const [editingDate, setEditingDate] = useState<string | null>(null);
  const [sheetMode, setSheetMode] = useState<DaySheetMode | undefined>(undefined);
  const [addOpen, setAddOpen] = useState(false);
  const [generateOpen, setGenerateOpen] = useState(false);

  const h = useHomeTraining(view, family, explicitAnchor);
  const addDefaults = useTrainingAddDefaults();
  const scaleDays = useMemo(() => dailyTss(h.scaleActivities.data, h.timezone), [h.scaleActivities.data, h.timezone]);

  const patchUrl = (patch: Parameters<typeof buildCalendarUrl>[1]) =>
    router.replace(buildCalendarUrl(params, patch, "/training"), { scroll: false });
  const openDaySheet = (day: string, mode?: DaySheetMode) => {
    setSheetMode(mode);
    setEditingDate(day);
  };

  const selectedActivities = useMemo(
    () => (editingDate ? h.scopedActivities.filter((a) => activityLocalDay(a.start_time, h.timezone) === editingDate) : []),
    [editingDate, h.scopedActivities, h.timezone],
  );
  const selectedEvents = useMemo(
    () => (editingDate ? h.scopedEvents.filter((e) => e.status !== "deleted" && activityLocalDay(e.start_time, h.timezone) === editingDate) : []),
    [editingDate, h.scopedEvents, h.timezone],
  );

  return (
    <div className="page-stack" data-testid="training-calendar-page">
      <HomeCalendarToolbar
        view={view}
        isCurrentPeriod={h.isCurrentPeriod}
        syncing={h.syncing}
        connection={h.connection}
        syncCaption={h.syncCaption}
        onViewChange={(next) => patchUrl({ view: next })}
        onBackToToday={() => patchUrl({ date: null })}
        onSync={() => void h.startSync()}
        onOpenAdd={() => setAddOpen(true)}
      />

      {view === "log" ? (
        <TrainingLogView />
      ) : (
        <div className="space-y-4">
          {!h.coachQuery.loading && !h.activities.loading && !h.hasData ? (
            <HomeSetupCard
              connection={h.connection}
              lastSync={h.integration.data?.last_sync ?? null}
              profile={h.profileQuery.profile}
              syncing={h.syncing}
              onSync={() => void h.startSync()}
            />
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <TrainingFamilyFilter family={family} onChange={(next) => patchUrl({ family: next })} />
            <p className="num text-caption1 text-text-muted" data-testid="calendar-period-title">
              {h.periodTitle}
            </p>
          </div>

          <TrainingViewPanels
            view={view}
            resolved={h.resolved}
            loading={(h.activities.loading && h.activities.data.length === 0) || (h.events.loading && h.events.events.length === 0)}
            error={h.activities.error ?? h.events.error}
            model={h.model}
            today={h.today}
            anchor={h.anchor}
            timezone={h.timezone}
            scopedActivities={h.scopedActivities}
            scopedEvents={h.scopedEvents}
            scaleDays={scaleDays}
            isCurrentPeriod={h.isCurrentPeriod}
            onAnchorChange={(date) => patchUrl({ date })}
            onSelectDate={openDaySheet}
            onPlanPeriod={() => openDaySheet(h.isCurrentPeriod ? h.today : h.displayWeek.from, "plan")}
            onRetry={h.reloadAll}
          />
        </div>
      )}

      <HomeTrainingSheets
        editingDate={editingDate}
        today={h.today}
        defaultAddDate={addDefaults.date || h.today}
        returnTo={params.size ? `/training?${params}` : "/training"}
        selectedActivities={selectedActivities}
        selectedEvents={selectedEvents}
        confirmedActivities={h.model.confirmedActivities}
        sheetMode={sheetMode}
        defaultSport={defaultSportForFamily(family)}
        wellness={h.wellness.data[0] ?? null}
        wellnessLoading={h.wellness.loading}
        wellnessError={h.wellness.error}
        addOpen={addOpen}
        generateOpen={generateOpen}
        trainingDays={h.profileQuery.profile?.weekly_training_days ?? undefined}
        onRetryWellness={() => void h.wellness.reload()}
        onSave={h.reloadAll}
        onCloseDaySheet={() => {
          setEditingDate(null);
          setSheetMode(undefined);
        }}
        onAddOpenChange={setAddOpen}
        onOpenGenerate={() => setGenerateOpen(true)}
        onCloseGenerate={() => setGenerateOpen(false)}
        onGenerated={async () => {
          await h.regeneratePlanDeps();
          h.reloadAll();
        }}
      />
    </div>
  );
}
