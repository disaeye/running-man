"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { cn } from "@shared/lib/utils";
import { Badge, type BadgeVariant } from "@shared/ui/Badge";
import { getSportConfig } from "@shared/config/sport-config";
import { strengthLogUrl } from "@shared/config/training-nav";
import { formatDuration } from "@shared/lib/format";
import { workoutTypeLabel } from "@features/today/lib/session-label";
import { NO_VALUE } from "@shared/lib/use-data-state";
import type { ActivitySummary } from "@shared/types/activity";
import type { CalendarEventDTO } from "@features/calendar/components/types";
import type { WeekDay } from "@features/calendar/lib/training-week";
import { toneStyle, workoutDomainFromDay } from "@features/calendar/lib/workout-tone";
import type { DaySheetMode } from "@features/calendar/components/CalendarDaySheet";

const STATE_LABEL: Record<WeekDay["state"], string> = {
  completed: "已完成",
  partial: "部分完成",
  upcoming: "待完成",
  missed: "未完成",
  unplanned: "计划外完成",
  empty: "没有安排",
};

const STATE_VARIANT: Record<WeekDay["state"], BadgeVariant> = {
  completed: "success",
  partial: "warning",
  upcoming: "accent",
  missed: "warning",
  unplanned: "neutral",
  empty: "neutral",
};

export function weekdayOf(day: string): number {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  return (new Date(Date.UTC(year, month - 1, date)).getUTCDay() + 6) % 7;
}

interface WeekDayRowProps {
  readonly day: WeekDay;
  readonly today: string;
  readonly onSelectDate: (day: string, mode?: DaySheetMode) => void;
}

export function WeekDayRow({ day, today, onSelectDate }: WeekDayRowProps) {
  const isToday = day.day === today;
  const empty = day.events.length === 0 && day.activities.length === 0;
  const strengthActivity = day.activities.find(
    (a) => a.sport === "weight_training" || a.sport === "workout",
  );
  const domain = workoutDomainFromDay(day);
  const style = toneStyle(domain);

  if (empty) {
    return (
      <button
        type="button"
        data-testid={`plan-week-day-${day.day}`}
        onClick={() => onSelectDate(day.day)}
        aria-label={`编辑 ${day.day} 训练`}
        className={cn(
          "flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-left transition-colors hover:bg-surface-overlay/80",
          isToday ? "bg-tint-strain ring-1 ring-inset ring-primary/40" : "bg-surface-subtle/85",
        )}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <DayBadge day={day.day} isToday={isToday} />
          <span className="truncate text-caption1 text-text-muted">没有安排</span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
      </button>
    );
  }

  return (
    <div
      className={cn(
        "flex w-full items-center gap-2 rounded-xl p-3 transition-colors",
        isToday ? "bg-tint-strain ring-1 ring-inset ring-primary/45" : style.cardWash,
      )}
    >
      <button
        type="button"
        data-testid={`plan-week-day-${day.day}`}
        onClick={() => onSelectDate(day.day)}
        aria-label={`编辑 ${day.day} 训练`}
        className="flex min-h-11 min-w-0 flex-1 items-center justify-between gap-3 text-left"
      >
        <span className="flex min-w-0 flex-1 items-start gap-3">
          <DayBadge day={day.day} isToday={isToday} dotClass={style.dotClass} />
          <span className="min-w-0 flex-1 space-y-1">
            {day.events.map((event) => <EventLine key={event.event_id} event={event} />)}
            {day.activities.map((activity) => <ActivityLine key={activity.activity_id} activity={activity} />)}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          <Badge dot variant={STATE_VARIANT[day.state]}>{STATE_LABEL[day.state]}</Badge>
          <ChevronRight className="size-4 text-text-muted" aria-hidden="true" />
        </span>
      </button>

      {strengthActivity ? (
        <Link
          href={strengthLogUrl(day.day, strengthActivity.activity_id, "/training")}
          className="tactile focus-ring inline-flex min-h-11 min-w-11 shrink-0 items-center rounded-lg border border-border-default bg-surface-card px-2.5 text-caption1 font-medium text-accent-strong hover:bg-surface-active lg:min-h-10 lg:min-w-10"
        >
          补充动作
        </Link>
      ) : null}
    </div>
  );
}

function DayBadge({
  day,
  isToday,
  dotClass,
}: {
  readonly day: string;
  readonly isToday: boolean;
  readonly dotClass?: string;
}) {
  const label = `周${"一二三四五六日"[weekdayOf(day)]}`;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-caption1",
        isToday
          ? "bg-primary font-semibold text-on-primary"
          : "bg-surface-card text-text-secondary shadow-[var(--shadow-card)]",
      )}
    >
      {!isToday && dotClass ? (
        <span className={cn("size-1.5 rounded-full", dotClass)} aria-hidden="true" />
      ) : null}
      <span>{label}</span>
      <span className="num font-semibold">{day.slice(5)}</span>
    </span>
  );
}

function EventLine({ event }: { readonly event: CalendarEventDTO }) {
  const prescription = event.workout_prescription;
  const meta = prescription
    ? `${Math.round(prescription.duration_min)} 分钟${event.predicted_distance_m != null ? ` · ${(event.predicted_distance_m / 1000).toFixed(1)} km` : ""}`
    : "";
  const rawName = event.name || workoutTypeLabel(event.training_type ?? event.sport_type ?? "training");
  const name = meta ? rawName.replace(/（\d+ 分钟）$/, "") : rawName;
  return (
    <span data-testid={`week-plan-${event.event_id}`} className="block text-caption1">
      <span className="font-medium text-text-muted">计划 · </span>
      <span className="font-medium text-text-primary">{name}</span>
      {meta ? <span className="num text-text-muted"> {meta}</span> : null}
    </span>
  );
}

function ActivityLine({ activity }: { readonly activity: ActivitySummary }) {
  const name = activity.name?.trim() || getSportConfig(activity.sport).label;
  const distance = activity.distance_m != null ? `${(activity.distance_m / 1000).toFixed(2)} km · ` : "";
  const tss = activity.tss != null ? ` · TSS ${Math.round(activity.tss)}` : ` · TSS ${NO_VALUE}`;
  return (
    <span data-testid={`week-activity-${activity.activity_id}`} className="block text-caption1">
      <span className="font-medium text-text-muted">实绩 · </span>
      <span className="font-medium text-text-primary">{name}</span>
      <span className="num text-text-muted"> {distance}{formatDuration(activity.duration_s)}{tss}</span>
    </span>
  );
}
