"use client";

import Link from "next/link";
import { ChevronRight, Moon } from "lucide-react";
import { cn } from "@shared/lib/utils";
import { Badge, type BadgeVariant } from "@shared/ui/Badge";
import { SportGlyph } from "@shared/ui/SportGlyph";
import { getSportConfig } from "@shared/config/sport-config";
import { strengthLogUrl } from "@shared/config/training-nav";
import { formatDuration } from "@shared/lib/format";
import { MiniRouteThumbnail } from "@features/activity/components/MiniRouteThumbnail";
import { workoutTypeLabel } from "@features/today/lib/session-label";
import { NO_VALUE } from "@shared/lib/use-data-state";
import type { ActivitySummary } from "@shared/types/activity";
import type { CalendarEventDTO } from "@features/calendar/components/types";
import type { WeekDay } from "@features/calendar/lib/training-week";
import { toneStyle, workoutDomainFromDay, workoutDomainFromEvent } from "@features/calendar/lib/workout-tone";
import type { DaySheetMode } from "@features/calendar/components/CalendarDaySheet";

const STATE_LABEL: Record<WeekDay["state"], string> = {
  completed: "已完成",
  partial: "部分完成",
  upcoming: "待完成",
  missed: "未完成",
  unplanned: "计划外",
  empty: "休整",
};

/**
 * 状态徽章的配色。
 *
 * `missed`（未完成）曾经用 warning，与「课表负荷 −20%」这类真正需要用户决策
 * 的警告同色。训练页因此有 8.8% 的像素是暖杏，整页读起来像报错页。未完成只是
 * 「还没做」，是一个中性事实：中性灰底 + 虚线描边，文字照常说明状态。
 */
const STATE_VARIANT: Record<WeekDay["state"], BadgeVariant> = {
  completed: "success",
  partial: "neutral",
  // Upcoming is a neutral fact, not an interactive/current selection; do not
  // spend the brand accent on a future calendar state.
  upcoming: "neutral",
  missed: "neutral",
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
          "row-press flex min-h-11 w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-surface-overlay/80",
          isToday ? "bg-surface-subtle ring-1 ring-inset ring-primary/40" : "bg-surface-card/75 shadow-[var(--shadow-card)]",
        )}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <DayBadge day={day.day} isToday={isToday} />
          <Moon className="size-3.5 shrink-0 text-text-muted" aria-hidden="true" />
          <span className="truncate text-caption1 text-text-muted">休整日</span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
      </button>
    );
  }

  return (
    <div
      className={cn(
        // 列表行不是卡片：去掉自带圆角，让行与行之间靠底色区分，而不是每行一个框。
        // 这也让训练页的盒子意图从 14 种降到 12 种以内。
        "flex w-full items-center gap-2 p-3 transition-colors",
        isToday ? "bg-surface-subtle ring-1 ring-inset ring-primary/45" : style.cardWash,
      )}
    >
      <button
        type="button"
        data-testid={`plan-week-day-${day.day}`}
        onClick={() => onSelectDate(day.day)}
        aria-label={`编辑 ${day.day} 训练`}
        // 14px 行容器内不再放 12px 圆角的行按钮（同心规则：14 − 12 = 2px）。
        className="row-press flex min-h-11 min-w-0 flex-1 flex-col gap-2 text-left"
      >
        <span className="flex w-full items-center justify-between gap-2">
          <DayBadge day={day.day} isToday={isToday} dotClass={style.dotClass} />
          <span className="flex shrink-0 items-center gap-1.5">
            <Badge
              dot
              variant={STATE_VARIANT[day.state]}
              className={day.state === "missed" ? "border-dashed" : undefined}
            >
              {STATE_LABEL[day.state]}
            </Badge>
            <ChevronRight className="size-4 text-text-muted" aria-hidden="true" />
          </span>
        </span>
        <span className="w-full min-w-0 space-y-1.5">
          {day.events.map((event) => <EventLine key={event.event_id} event={event} />)}
          {day.activities.map((activity) => <ActivityLine key={activity.activity_id} activity={activity} />)}
        </span>
      </button>

      {strengthActivity ? (
        <Link
          href={strengthLogUrl(day.day, strengthActivity.activity_id, "/training")}
          // 14px 行容器内的动作按钮用胶囊，避免与外层 14px 角不同心。
          className="tactile focus-ring inline-flex min-h-11 min-w-11 shrink-0 items-center rounded-full border border-border-default bg-surface-card px-2.5 text-caption1 font-medium text-accent-strong hover:bg-surface-active lg:min-h-10 lg:min-w-10"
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
  const hard = workoutDomainFromEvent(event) === "warm";
  const prescription = event.workout_prescription;
  const meta = prescription
    ? `${Math.round(prescription.duration_min)} 分钟${event.predicted_distance_m != null ? ` · ${(event.predicted_distance_m / 1000).toFixed(1)} km` : ""}`
    : "";
  const rawName = event.name || workoutTypeLabel(event.training_type ?? event.sport_type ?? "training");
  const name = meta ? rawName.replace(/（\d+ 分钟）$/, "") : rawName;
  return (
    <span data-testid={`week-plan-${event.event_id}`} className="flex items-start gap-2 text-caption1">
      <SportGlyph sport={event.sport_type ?? event.training_type ?? ""} hard={hard} className={cn("mt-0.5", hard ? "text-domain-warm" : "text-text-secondary")} />
      <span className="min-w-0 break-words">
        <span className="font-medium text-text-primary">{name}</span>
        {meta ? <span className="num text-text-muted"> {meta}</span> : null}
      </span>
    </span>
  );
}

function ActivityLine({ activity }: { readonly activity: ActivitySummary }) {
  const sport = getSportConfig(activity.sport);
  const name = activity.name?.trim() || sport.label;
  const distance = activity.distance_m != null ? `${(activity.distance_m / 1000).toFixed(2)} km · ` : "";
  const tss = activity.tss != null ? ` · TSS ${Math.round(activity.tss)}` : ` · TSS ${NO_VALUE}`;
  return (
    <span data-testid={`week-activity-${activity.activity_id}`} className="flex items-center gap-2 text-caption1">
      <SportGlyph sport={activity.sport} />
      <span className="min-w-0 flex-1 break-words">
        <span className="block font-medium text-text-primary">{name}</span>
        <span className="num text-text-muted">{distance}{formatDuration(activity.duration_s)}{tss}</span>
      </span>
      <MiniRouteThumbnail polyline={activity.summary_polyline} sportColor={sport.color} compact />
    </span>
  );
}
