"use client";

import Link from "next/link";
import { Plus } from "lucide-react";
import { cn } from "@shared/lib/utils";
import { Badge, type BadgeVariant } from "@shared/ui/Badge";
import { SportGlyph } from "@shared/ui/SportGlyph";
import { getSportConfig } from "@shared/config/sport-config";
import { strengthLogUrl } from "@shared/config/training-nav";
import { formatDuration, formatPace } from "@shared/lib/format";
import { workoutTypeLabel } from "@features/today/lib/session-label";
import { NO_VALUE } from "@shared/lib/use-data-state";
import type { WeekDay } from "@features/calendar/lib/training-week";
import { dayLoadValue } from "@features/calendar/lib/period-metrics";
import { toneStyle, workoutDomainFromDay, workoutDomainFromEvent } from "@features/calendar/lib/workout-tone";
import type { DaySheetMode } from "@features/calendar/components/CalendarDaySheet";
import { weekdayOf } from "@features/calendar/components/WeekDayRow";
import { MiniRouteThumbnail } from "@features/activity/components/MiniRouteThumbnail";

const STATE_LABEL: Record<WeekDay["state"], string> = {
  completed: "已完成",
  partial: "部分完成",
  upcoming: "待完成",
  missed: "未完成",
  unplanned: "没有安排",
  empty: "没有安排",
};

const STATE_VARIANT: Record<WeekDay["state"], BadgeVariant> = {
  completed: "success",
  partial: "warning",
  // An upcoming plan is a neutral fact, not an interactive/current state.
  upcoming: "neutral",
  missed: "neutral",
  unplanned: "neutral",
  empty: "neutral",
};

interface TrainingWeekGridDesktopProps {
  readonly days: readonly WeekDay[];
  readonly today: string;
  readonly onSelectDate: (day: string, mode?: DaySheetMode) => void;
}

const CELL_WASH: Record<ReturnType<typeof workoutDomainFromDay>, string> = {
  strain: "bg-surface-subtle/85",
  warm: "bg-tint-warm/65",
  recovery: "bg-tint-recovery/50",
  sleep: "bg-tint-sleep/50",
  neutral: "bg-surface-subtle/85",
};

/**
 * 桌面端 M3 温暖色调 7 列周容器（无边框 14px 日容器 + 12px 卡片子项，零表格牢笼）。
 */
export function TrainingWeekGridDesktop({
  days,
  today,
  onSelectDate,
}: TrainingWeekGridDesktopProps) {
  const loads = days.map(dayLoadValue);
  const peakTss = Math.max(1, ...loads.map(({ value }) => value ?? 0));

  return (
    <div className="grid grid-cols-7 gap-2">
      {days.map((day, index) => {
        const isToday = day.day === today;
        const weekday = `周${"一二三四五六日"[weekdayOf(day.day)]}`;
        const strengthAct = day.activities.find(
          (a) => a.sport === "weight_training" || a.sport === "workout",
        );
        const domain = workoutDomainFromDay(day);
        const style = toneStyle(domain);
        const empty = day.events.length === 0 && day.activities.length === 0;
        const { kind, value } = loads[index] ?? dayLoadValue(day);
        const tssPct = (value ?? 0) / peakTss * 100;
        const loadLabel = `${kind === "planned" ? "计划" : "实绩"} ${value == null ? "负荷缺测" : `TSS ${Math.round(value)}`}`;

        return (
          <div
            key={day.day}
            data-testid={`plan-week-day-${day.day}`}
            className={cn(
              "group flex min-h-[164px] flex-col justify-between rounded-xl p-2.5 transition-colors",
              isToday
                ? "bg-surface-subtle/85 ring-1 ring-inset ring-primary/35"
                : empty
                  ? "bg-surface-subtle/75 hover:bg-surface-subtle"
                  : CELL_WASH[domain],
            )}
          >
            <div className="space-y-2">
              <button
                type="button"
                aria-label={`编辑 ${day.day} 训练`}
                onClick={() => onSelectDate(day.day)}
                className="focus-ring flex min-h-10 w-full items-center justify-between rounded-lg px-1.5 text-left hover:bg-surface-card/75"
              >
                <span
                  className={cn(
                    "text-caption1 font-medium",
                    isToday ? "font-semibold text-accent-strong" : "text-text-secondary",
                  )}
                >
                  {weekday}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span
                    className={cn(
                      "num text-caption1 font-semibold",
                      isToday
                        ? "rounded-full bg-primary px-2 py-0.5 text-on-primary"
                        : "text-text-primary",
                    )}
                  >
                    {day.day.slice(5)}
                  </span>
                </span>
              </button>

              {empty ? (
                <button
                  type="button"
                  onClick={() => onSelectDate(day.day)}
                  className="focus-ring flex min-h-11 w-full items-center justify-center rounded-lg px-1 text-caption1 text-text-muted/80 transition-colors hover:bg-surface-card/80 hover:text-text-primary"
                >
                  没有安排
                </button>
              ) : (
                <div className="space-y-1.5">
                  <div className="px-0.5">
                    <Badge dot variant={STATE_VARIANT[day.state]}>{STATE_LABEL[day.state]}</Badge>
                  </div>

                  {day.events.map((ev) => {
                    const rx = ev.workout_prescription;
                    const meta = rx
                      ? `${Math.round(rx.duration_min)} min${ev.predicted_distance_m != null ? ` · ${(ev.predicted_distance_m / 1000).toFixed(1)} km` : ""}`
                      : null;
                    const title = ev.name || workoutTypeLabel(ev.training_type ?? ev.sport_type ?? "training");
                    return (
                      <button
                        key={ev.event_id}
                        type="button"
                        data-testid={`week-plan-${ev.event_id}`}
                        onClick={() => onSelectDate(day.day, "review")}
                        className="focus-ring min-h-10 w-full rounded-lg bg-surface-card/75 p-2 text-left transition-colors hover:bg-surface-card"
                      >
                        <span className="flex items-start gap-1.5 text-caption1 font-medium text-text-primary">
                          <SportGlyph sport={ev.sport_type ?? ev.training_type ?? ""} hard={workoutDomainFromEvent(ev) === "warm"} />
                          <span className="line-clamp-2">{title}</span>
                        </span>
                        {meta ? <p className="num mt-0.5 text-caption1 text-text-muted">{meta}</p> : null}
                      </button>
                    );
                  })}

                  {day.activities.map((act) => {
                    const cfg = getSportConfig(act.sport);
                    const title = act.name?.trim() || cfg.label;
                    const dist =
                      !cfg.isStrength && act.distance_m != null
                        ? `${(act.distance_m / 1000).toFixed(1)} km${act.avg_speed ? ` · ${formatPace(act.avg_speed)}` : ""}`
                        : formatDuration(act.duration_s);
                    const tss = act.tss != null ? `TSS ${Math.round(act.tss)}` : `TSS ${NO_VALUE}`;
                    return (
                      <button
                        key={act.activity_id}
                        type="button"
                        data-testid={`week-activity-${act.activity_id}`}
                        onClick={() => onSelectDate(day.day, "review")}
                        className="focus-ring min-h-10 w-full rounded-lg bg-surface-card p-2 text-left shadow-[var(--shadow-card)] transition-colors hover:bg-surface-raised"
                      >
                        <span className="flex items-start gap-1.5 text-caption1 font-semibold text-text-primary">
                          <SportGlyph sport={act.sport} />
                          <span className="line-clamp-2">{title}</span>
                        </span>
                        <p className="num mt-0.5 flex flex-wrap items-baseline gap-x-2 text-caption1 text-text-secondary">
                          <span>{dist}</span>
                          <span>{tss}</span>
                        </p>
                        <MiniRouteThumbnail polyline={act.summary_polyline} sportColor={cfg.color} compact className="mt-1" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {empty ? (
              <button
                type="button"
                onClick={() => onSelectDate(day.day, "plan")}
                className="focus-ring mt-2 flex min-h-10 w-full items-center justify-center gap-1 rounded-lg text-caption1 text-text-muted opacity-65 transition-[background-color,color,opacity] hover:bg-surface-card hover:text-accent-strong group-hover:opacity-100"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                <span>排课</span>
              </button>
            ) : (
              <div className="mt-2 space-y-1.5">
                <div role="img" aria-label={loadLabel} title={loadLabel} className="flex h-2 items-center">
                  {value == null ? (
                    <span className="h-2 w-3 rounded-full border border-dashed border-text-muted" />
                  ) : value === 0 ? (
                    <span className={cn("size-2 rounded-full", kind === "planned" ? "border border-dashed border-chart-load" : style.barClass)} />
                  ) : (
                    <div className="h-1.5 w-full rounded-full bg-surface-card/85">
                      <div style={{ width: `${tssPct}%` }} className={cn("h-full min-w-px rounded-full", kind === "planned" ? "border border-dashed border-chart-load bg-chart-load/10" : style.barClass)} />
                    </div>
                  )}
                </div>
                {strengthAct ? (
                  <Link
                    href={strengthLogUrl(day.day, strengthAct.activity_id, "/training")}
                    className="focus-ring flex min-h-10 items-center justify-center rounded-lg bg-surface-card text-caption1 font-medium text-accent-strong shadow-[var(--shadow-card)] hover:bg-surface-raised"
                  >
                    补充动作
                  </Link>
                ) : null}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
