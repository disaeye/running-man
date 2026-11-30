"use client";

import { cn } from "@shared/lib/utils";
import type { WeekDay } from "@features/calendar/lib/training-week";
import { workoutDomainFromDay } from "@features/calendar/lib/workout-tone";
import { weekdayOf } from "@features/calendar/components/WeekDayRow";

interface DailyLoadPulseProps {
  readonly days: readonly WeekDay[];
}

function dayLoadValue(day: WeekDay): { value: number; isPlannedOnly: boolean } {
  const actual = day.activities.reduce((sum, a) => sum + (a.tss ?? 0), 0);
  if (day.activities.length > 0 && actual > 0) {
    return { value: actual, isPlannedOnly: false };
  }
  const planned = day.events.reduce((sum, e) => sum + (e.predicted_tss ?? 0), 0);
  if (planned > 0) {
    return { value: planned, isPlannedOnly: true };
  }
  return { value: 0, isPlannedOnly: false };
}

/**
 * 7 日每日 TSS 负荷脉冲柱状微图（嵌入周期摘要右栏，含实绩 vs 计划图例）。
 */
export function DailyLoadPulse({ days }: DailyLoadPulseProps) {
  const entries = days.map((day) => {
    const load = dayLoadValue(day);
    return {
      day: day.day,
      label: "一二三四五六日"[weekdayOf(day.day)] ?? "",
      isToday: day.isToday,
      domain: workoutDomainFromDay(day),
      ...load,
    };
  });
  const maxLoad = Math.max(40, ...entries.map((entry) => entry.value));
  const peak = Math.max(0, ...entries.map((entry) => entry.value));

  return (
    <div
      data-testid="daily-load-pulse"
      className="flex h-full flex-col justify-between rounded-xl bg-surface-subtle px-4 py-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-caption1">
        <span className="font-medium text-text-secondary">7 日负荷脉冲 (TSS)</span>
        <span className="num text-text-muted">
          {peak > 0 ? `峰值 ${Math.round(peak)}` : "暂无负荷"}
        </span>
      </div>

      <div
        role="img"
        aria-label="本周每日训练负荷 TSS 柱状脉冲"
        className="mt-2.5 grid h-14 grid-cols-7 items-end gap-2"
      >
        {entries.map((entry) => {
          const hasValue = entry.value > 0;
          const pct = hasValue ? Math.max(20, Math.round((entry.value / maxLoad) * 100)) : 0;
          const barClass = entry.isPlannedOnly
            ? entry.isToday
              ? "border border-primary bg-tint-strain"
              : "border border-dashed border-domain-strain/60 bg-tint-strain"
            : entry.domain === "warm"
              ? "bg-fill-warm"
              : "bg-fill-strain";

          return (
            <div
              key={entry.day}
              title={`${entry.day} · ${hasValue ? `TSS ${Math.round(entry.value)}` : "休息 / 无估值"}`}
              className="flex h-full flex-col items-center justify-end gap-1"
            >
              <div className="flex w-full flex-1 items-end">
                {hasValue ? (
                  <div
                    style={{ height: `${pct}%` }}
                    className={cn(
                      "w-full rounded-t-md transition-all duration-300",
                      barClass,
                      entry.isToday && !entry.isPlannedOnly ? "ring-1 ring-primary/60" : "",
                    )}
                  />
                ) : (
                  <div
                    className={cn(
                      "h-0.5 w-full rounded-full",
                      entry.isToday ? "bg-primary" : "bg-border-default",
                    )}
                  />
                )}
              </div>
              <span
                className={cn(
                  "text-caption1 leading-none",
                  entry.isToday
                    ? "font-semibold text-accent-strong underline decoration-primary decoration-2 underline-offset-2"
                    : "text-text-muted",
                )}
              >
                {entry.label}
              </span>
            </div>
          );
        })}
      </div>

      <div className="mt-2 flex items-center justify-end gap-3 text-caption1 text-text-muted">
        <span className="inline-flex items-center gap-1">
          <span aria-hidden="true" className="size-2 rounded-full bg-fill-strain" />
          实绩
        </span>
        <span className="inline-flex items-center gap-1">
          <span aria-hidden="true" className="size-2 rounded-full border border-dashed border-domain-strain bg-tint-strain" />
          计划
        </span>
      </div>
    </div>
  );
}
