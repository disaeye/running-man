"use client";

import { useState } from "react";
import Link from "next/link";
import { Drawer } from "@shared/ui/Drawer";
import { SegmentedTabs } from "@shared/ui/SegmentedTabs";
import { Skeleton } from "@shared/ui/Skeleton";
import dynamic from "next/dynamic";
import { strengthLogUrl } from "@shared/config/training-nav";

const DrawerBodySkeleton = () => (
  <Skeleton variant="rectangular" height={160} className="w-full" />
);

const DayReviewSection = dynamic(
  () => import("@features/calendar/components/DayReviewSection").then((m) => m.DayReviewSection),
  { ssr: false, loading: DrawerBodySkeleton },
);
const WorkoutBuilderV2 = dynamic(
  () => import("@features/calendar/components/WorkoutBuilderV2").then((m) => m.WorkoutBuilderV2),
  { ssr: false, loading: DrawerBodySkeleton },
);
const ManualActivityForm = dynamic(
  () => import("@features/activity/components/ManualActivityForm").then((m) => m.ManualActivityForm),
  { ssr: false, loading: DrawerBodySkeleton },
);
import type { CalendarEventDTO } from "@features/calendar/components/types";
import type { ActivitySummary } from "@shared/types/activity";
import type { WellnessPoint } from "@features/health/hooks/useWellness";

export type DaySheetMode = "review" | "log" | "plan";

interface CalendarDaySheetProps {
  readonly selectedDate: string | null;
  readonly today: string;
  readonly returnTo: string;
  readonly activities: readonly ActivitySummary[];
  readonly editingEvent: CalendarEventDTO | undefined;
  readonly events?: readonly CalendarEventDTO[];
  readonly confirmedActivities: ReadonlyMap<string, ActivitySummary>;
  readonly initialMode?: DaySheetMode;
  readonly defaultSport?: string;
  readonly wellness: WellnessPoint | null;
  readonly wellnessLoading: boolean;
  readonly wellnessError: string | null;
  readonly onRetryWellness: () => void;
  readonly onSave: () => void;
  readonly onClose: () => void;
  readonly onActivitySaved: () => void;
}

export function CalendarDaySheet({
  selectedDate,
  today,
  returnTo,
  activities,
  editingEvent,
  events,
  confirmedActivities,
  initialMode,
  defaultSport = "Run",
  wellness,
  wellnessLoading,
  wellnessError,
  onRetryWellness,
  onSave,
  onClose,
  onActivitySaved,
}: CalendarDaySheetProps) {
  const dayEvents = events?.length ? events : editingEvent ? [editingEvent] : [];
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const creatingPlan = selectedEventId === "__new__";
  const activeEvent = creatingPlan
    ? undefined
    : (dayEvents.find((item) => item.event_id === selectedEventId) ?? dayEvents[0]);
  const hasActivities = activities.length > 0;
  const hasContent = hasActivities || dayEvents.length > 0;

  const defaultMode: DaySheetMode = initialMode ?? (hasContent ? "review" : "plan");
  const [modeByDate, setMode] = useState<{ date: string; mode: DaySheetMode }>(
    selectedDate ? { date: selectedDate, mode: defaultMode } : { date: "", mode: "review" },
  );
  const [prevSession, setPrevSession] = useState<string>("");
  const sessionKey = `${selectedDate ?? ""}:${initialMode ?? ""}`;
  let mode: DaySheetMode =
    selectedDate != null && modeByDate.date === selectedDate ? modeByDate.mode : defaultMode;
  if (sessionKey !== prevSession) {
    setPrevSession(sessionKey);
    if (selectedDate != null) {
      setMode({ date: selectedDate, mode: defaultMode });
      setSelectedEventId(null);
    }
    mode = selectedDate != null ? defaultMode : mode;
  }

  const switchMode = (nextMode: DaySheetMode) =>
    setMode(
      selectedDate != null ? { date: selectedDate, mode: nextMode } : { date: modeByDate.date, mode: nextMode },
    );

  const title = !selectedDate
    ? ""
    : hasActivities
      ? `${selectedDate} 训练详情`
      : activeEvent
        ? `编辑计划 · ${selectedDate}`
        : `新建训练 · ${selectedDate}`;

  const modeOptions = [
    ...(hasContent ? [{ value: "review" as const, label: "当日概览" }] : []),
    { value: "plan" as const, label: dayEvents.length > 0 ? "编辑课表" : "编排计划" },
    { value: "log" as const, label: "补录活动" },
  ];

  return (
    <Drawer
      open={selectedDate != null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={title}
    >
      {selectedDate ? (
        <div className="space-y-4">
          <SegmentedTabs value={mode} options={modeOptions} onChange={switchMode} fullWidth />

          {dayEvents.length > 1 && mode !== "log" ? (
            <div className="flex flex-wrap items-center gap-1.5" aria-label="切换当日课表">
              {dayEvents.map((ev, index) => (
                <button
                  key={ev.event_id}
                  type="button"
                  onClick={() => setSelectedEventId(ev.event_id)}
                  aria-pressed={!creatingPlan && activeEvent?.event_id === ev.event_id}
                  className={`tactile focus-ring min-h-10 rounded-lg border px-3 text-caption1 ${
                    !creatingPlan && activeEvent?.event_id === ev.event_id
                      ? "border-primary/40 bg-primary/10 font-semibold text-accent-strong"
                      : "border-border-default bg-surface-overlay text-text-secondary"
                  }`}
                >
                  {ev.name || `课表 ${index + 1}`}
                </button>
              ))}
              {mode === "plan" ? (
                <button
                  type="button"
                  onClick={() => setSelectedEventId("__new__")}
                  aria-pressed={creatingPlan}
                  className={`tactile focus-ring min-h-10 rounded-lg border px-3 text-caption1 ${
                    creatingPlan
                      ? "border-primary/40 bg-primary/10 font-semibold text-accent-strong"
                      : "border-border-default bg-surface-overlay text-text-secondary"
                  }`}
                >
                  + 新增课表
                </button>
              ) : null}
            </div>
          ) : null}

          {mode === "review" ? (
            <DayReviewSection
              activities={activities}
              editingEvent={activeEvent}
              confirmedActivity={activeEvent ? confirmedActivities.get(activeEvent.event_id) : undefined}
              day={selectedDate}
              today={today}
              returnTo={returnTo}
              events={dayEvents}
              wellness={wellness}
              wellnessLoading={wellnessLoading}
              wellnessError={wellnessError}
              onRetryWellness={onRetryWellness}
              onSave={onSave}
              onSwitchMode={switchMode}
            />
          ) : null}

          {mode === "log" ? (
            <section className="flex flex-col gap-3" aria-label="记录实际训练">
              <ManualActivityForm
                key={selectedDate}
                initialDate={selectedDate}
                eventId={
                  activeEvent?.status === "planned" && !activeEvent.done
                    ? activeEvent.event_id
                    : undefined
                }
                onSaved={() => {
                  onActivitySaved();
                  onClose();
                }}
                onStrengthNavigate={onClose}
              />
              <Link
                href={strengthLogUrl(selectedDate, null, "/training")}
                onClick={onClose}
                data-testid="day-log-strength"
                className="tactile focus-ring flex min-h-11 items-center justify-between gap-3 rounded-lg border border-border-subtle bg-surface-overlay px-3 py-2 text-caption1 text-text-secondary hover:bg-surface-active"
              >
                <span>力量动作与组数</span>
                <span className="shrink-0 font-medium text-accent-strong">力量工作台 →</span>
              </Link>
            </section>
          ) : null}

          {mode === "plan" ? (
            <section className="flex flex-col gap-3" aria-label="计划训练">
              <WorkoutBuilderV2
                key={`${selectedDate}:${activeEvent?.event_id ?? "new"}`}
                date={selectedDate}
                allowDateEdit
                defaultSport={defaultSport}
                event={activeEvent}
                onSave={() => {
                  onSave();
                  onClose();
                }}
                onClose={onClose}
              />
            </section>
          ) : null}
        </div>
      ) : null}
    </Drawer>
  );
}
