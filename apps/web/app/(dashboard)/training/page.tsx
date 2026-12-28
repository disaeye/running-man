"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronRight, Dumbbell } from "lucide-react";
import { activityLocalDay } from "@shared/lib/training-day";
import { Card } from "@shared/ui/Card";
import { Button } from "@shared/ui/button";
import { HomeCalendarToolbar } from "@features/calendar/components/HomeCalendarToolbar";
import type { DaySheetMode } from "@features/calendar/components/CalendarDaySheet";
import { HomeTrainingSheets } from "@features/calendar/components/HomeTrainingSheets";
import { TrainingViewPanels } from "@features/calendar/components/TrainingViewPanels";
import { TrainingLogView } from "@features/activity/components/TrainingLogView";
import { resolveCalendarView, type CalendarView } from "@features/calendar/lib/calendar-view";
import {
  buildCalendarUrl,
  dailyTss,
  parseCalendarDateParam,
  parseSportFamilyParam,
} from "@features/calendar/lib/calendar-url-state";
import { defaultSportForFamily } from "@features/calendar/lib/workout-prescription";
import { useTrainingAddDefaults } from "@features/training/lib/training-add-defaults";
import { useHomeTraining } from "./use-home-training";

const VIEW_PREF_KEY = "rm:training:view:v1";

function readSavedView(): CalendarView | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(VIEW_PREF_KEY);
    return raw === "week" || raw === "month" || raw === "log" ? raw : null;
  } catch {
    return null;
  }
}

function saveViewPreference(next: CalendarView) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(VIEW_PREF_KEY, next);
  } catch {
    // Ignore storage failures in restricted browser modes.
  }
}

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
  const rawView = params.get("view");
  const view = resolveCalendarView(rawView);
  const family = parseSportFamilyParam(params.get("sport"));
  const explicitAnchor = parseCalendarDateParam(params.get("date"));

  const [editingDate, setEditingDate] = useState<string | null>(null);
  const [sheetMode, setSheetMode] = useState<DaySheetMode | undefined>(undefined);
  const [addOpen, setAddOpen] = useState(false);
  const [generateOpen, setGenerateOpen] = useState(false);

  const h = useHomeTraining(view, family, explicitAnchor, editingDate);
  const addDefaults = useTrainingAddDefaults();
  const scaleDays = useMemo(() => dailyTss(h.scaleActivities.data, h.timezone), [h.scaleActivities.data, h.timezone]);

  const patchUrl = (patch: Parameters<typeof buildCalendarUrl>[1]) =>
    router.replace(buildCalendarUrl(params, patch, "/training"), { scroll: false });

  useEffect(() => {
    if (rawView) return;
    const saved = readSavedView();
    if (saved && saved !== "week") {
      router.replace(buildCalendarUrl(new URLSearchParams(searchParams.toString()), { view: saved }, "/training"), {
        scroll: false,
      });
    }
  }, [rawView, router, searchParams]);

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
        family={family}
        onFamilyChange={(next) => patchUrl({ family: next })}
        isCurrentPeriod={h.isCurrentPeriod}
        syncing={h.syncing}
        connection={h.connection}
        syncCaption={h.syncCaption}
        onViewChange={(next) => {
          saveViewPreference(next);
          patchUrl({ view: next });
        }}
        onBackToToday={() => patchUrl({ date: null })}
        onSync={() => void h.startSync()}
        onOpenAdd={() => setAddOpen(true)}
      />

      <div className="flex items-center justify-between gap-2">
        {view !== "log" ? (
          <p className="num text-caption1 text-text-muted" data-testid="calendar-period-title">
            {h.periodTitle}
          </p>
        ) : (
          <p className="text-caption1 text-text-muted">历史训练与完赛明细</p>
        )}
        <Link
          href="/strength"
          className="focus-ring tactile inline-flex items-center gap-1 rounded-full border border-border-subtle bg-surface-card px-3 py-1 text-caption1 font-medium text-text-secondary transition-colors hover:border-border-default hover:text-text-primary"
        >
          <Dumbbell className="size-3.5 text-domain-warm" aria-hidden="true" />
          <span>力量工作台</span>
          <ChevronRight className="size-3.5 text-text-muted" aria-hidden="true" />
        </Link>
      </div>

      {view === "log" ? (
        <TrainingLogView />
      ) : (
        <div className="space-y-4">
          {h.resolved && !h.integration.loading && !h.activities.loading && !h.hasData ? (
            <Card padding="md" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-subheadline font-semibold text-text-primary">当前周期还没有课表或训练记录</p>
                <p className="mt-0.5 text-caption1 text-text-muted">
                  你可以直接手动排一堂课，或在系统设置中连接 Intervals.icu 自动同步历史训练。
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Button type="button" size="sm" variant="secondary" onClick={() => setAddOpen(true)}>
                  添加一堂训练
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link href="/settings?section=data">连接数据源</Link>
                </Button>
              </div>
            </Card>
          ) : null}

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
