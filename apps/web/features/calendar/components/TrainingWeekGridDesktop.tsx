"use client";

import Link from "next/link";
import { Plus } from "lucide-react";
import { cn } from "@shared/lib/utils";
import { Badge, type BadgeVariant } from "@shared/ui/Badge";
import { getSportConfig } from "@shared/config/sport-config";
import { strengthLogUrl } from "@shared/config/training-nav";
import { formatDuration, formatPace } from "@shared/lib/format";
import { workoutTypeLabel } from "@features/today/lib/session-label";
import { NO_VALUE } from "@shared/lib/use-data-state";
import type { WeekDay } from "@features/calendar/lib/training-week";
import { toneStyle, workoutDomainFromDay } from "@features/calendar/lib/workout-tone";
import type { DaySheetMode } from "@features/calendar/components/CalendarDaySheet";
import { weekdayOf } from "@features/calendar/components/WeekDayRow";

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
  upcoming: "accent",
  missed: "warning",
  unplanned: "neutral",
  empty: "neutral",
};

interface TrainingWeekGridDesktopProps {
  readonly days: readonly WeekDay[];
  readonly today: string;
  readonly onSelectDate: (day: string, mode?: DaySheetMode) => void;
}

function dayTss(day: WeekDay): number {
  const actual = day.activities.reduce((sum, a) => sum + (a.tss ?? 0), 0);
  if (actual > 0) return actual;
  return day.events.reduce((sum, e) => sum + (e.predicted_tss ?? 0), 0);
}

const CELL_WASH: Record<ReturnType<typeof workoutDomainFromDay>, string> = {
  strain: "bg-tint-strain/55",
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
  const peakTss = Math.max(40, ...days.map(dayTss));

  return (
    <div className="grid grid-cols-7 gap-2">
      {days.map((day) => {
        const isToday = day.day === today;
        const weekday = `周${"一二三四五六日"[weekdayOf(day.day)]}`;
        const strengthAct = day.activities.find(
          (a) => a.sport === "weight_training" || a.sport === "workout",
        );
        const domain = workoutDomainFromDay(day);
        const style = toneStyle(domain);
        const empty = day.events.length === 0 && day.activities.length === 0;
        const tssVal = dayTss(day);
        const tssPct = tssVal > 0 ? Math.min(100, Math.round((tssVal / peakTss) * 100)) : 0;

        return (
          <div
            key={day.day}
            data-testid={`plan-week-day-${day.day}`}
            className={cn(
              "flex min-h-[176px] flex-col justify-between rounded-xl p-2.5 transition-colors",
              isToday
                ? "bg-tint-strain ring-1 ring-inset ring-primary/45"
                : empty
                  ? "bg-surface-subtle/85"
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
                    "inline-flex items-center gap-1.5 text-caption1 font-medium",
                    isToday ? "text-accent-strong" : "text-text-secondary",
                  )}
                >
                  {!empty ? (
                    <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", style.dotClass)} />
                  ) : null}
                  <span>{weekday}</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  {isToday ? <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" /> : null}
                  <span className={cn("num text-caption1 font-semibold", isToday ? "text-accent-strong" : "text-text-primary")}>
                    {day.day.slice(5)}
                  </span>
                </span>
              </button>

              {empty ? (
                <button
                  type="button"
                  onClick={() => onSelectDate(day.day)}
                  className="focus-ring flex min-h-11 w-full items-center justify-center rounded-lg px-1 text-caption1 text-text-muted transition-colors hover:bg-surface-card/80 hover:text-text-primary"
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
                        <p className="line-clamp-2 text-caption1 font-medium text-text-primary">{title}</p>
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
                        <p className="line-clamp-2 text-caption1 font-semibold text-text-primary">{title}</p>
                        <p className="num mt-0.5 flex flex-wrap items-baseline gap-x-2 text-caption1 text-text-secondary">
                          <span>{dist}</span>
                          <span>{tss}</span>
                        </p>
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
                className="focus-ring mt-2 flex min-h-10 w-full items-center justify-center gap-1 rounded-lg border border-dashed border-border-subtle text-caption1 text-text-muted transition-colors hover:border-primary/40 hover:bg-surface-card hover:text-accent-strong"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                <span>排课</span>
              </button>
            ) : (
              <div className="mt-2 space-y-1.5">
                {tssPct > 0 ? (
                  <div
                    aria-hidden="true"
                    className="h-1.5 w-full overflow-hidden rounded-full bg-surface-card/85"
                  >
                    <div
                      style={{ width: `${tssPct}%` }}
                      className={cn("h-full rounded-full", style.barClass)}
                    />
                  </div>
                ) : null}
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
