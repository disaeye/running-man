"use client";

import { cn } from "@shared/lib/utils";
import { dayLoadValue } from "@features/calendar/lib/period-metrics";
import type { WeekDay } from "@features/calendar/lib/training-week";
import { workoutDomainFromDay } from "@features/calendar/lib/workout-tone";
import { weekdayOf } from "@features/calendar/components/WeekDayRow";

interface DailyLoadPulseProps {
  readonly days: readonly WeekDay[];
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
  const recorded = entries.flatMap(({ value }) => value == null ? [] : [value]);
  const peak = recorded.length > 0 ? Math.max(...recorded) : null;
  const maxLoad = Math.max(1, peak ?? 0);
  const hasTraining = entries.some(({ kind }) => kind !== "empty");
  const descriptions = entries.map(({ day, value, kind }) =>
    `${day}：${kind === "empty" ? "无训练" : `${kind === "planned" ? "计划" : "实绩"} ${value == null ? "负荷不完整" : `TSS ${Math.round(value)}`}`}`,
  );

  return (
    <div
      data-testid="daily-load-pulse"
      className="flex h-full flex-col justify-between rounded-xl bg-surface-subtle px-4 py-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-caption1">
        <span className="font-medium text-text-secondary">7 日负荷脉冲 (TSS)</span>
        <span className="num text-text-muted">
          {peak != null ? `已知峰值 ${Math.round(peak)}` : hasTraining ? "负荷未记录" : "本周无训练"}
        </span>
      </div>

      <div
        role="img"
        aria-label={`本周每日训练负荷，${descriptions.join("；")}`}
        className="mt-2.5 grid h-14 grid-cols-7 items-end gap-2"
      >
        {entries.map((entry, index) => {
          const pct = (entry.value ?? 0) / maxLoad * 100;
          const barClass = entry.kind === "planned"
            ? entry.isToday
              ? "border border-primary bg-tint-strain"
              : "border border-dashed border-domain-strain/60 bg-tint-strain"
            : entry.domain === "warm"
              ? "bg-fill-warm"
              : "bg-fill-strain";

          return (
            <div
              key={entry.day}
              title={descriptions[index]}
              data-pulse-day={entry.day}
              data-pulse-load={entry.kind !== "empty" && entry.value == null ? "missing" : entry.kind}
              className="flex h-full flex-col items-center justify-end gap-1"
            >
              <div aria-hidden="true" className="flex w-full flex-1 items-end justify-center">
                {pct > 0 ? (
                  <div
                    style={{ height: `${pct}%` }}
                    className={cn(
                      "min-h-px w-full rounded-t-md",
                      barClass,
                      entry.isToday && entry.kind === "actual" ? "ring-1 ring-primary/60" : "",
                    )}
                  />
                ) : entry.kind === "empty" ? (
                  <span data-pulse-mark="empty" className="h-px w-3 bg-text-muted" />
                ) : entry.value == null ? (
                  <span data-pulse-mark="missing" className="h-2 w-3 rounded-sm border border-dashed border-text-muted" />
                ) : (
                  <span data-pulse-mark="zero" className={cn("size-2 rounded-full", barClass)} />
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

      <div className="mt-2 flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-caption1 text-text-muted">
        <span className="inline-flex items-center gap-1">
          <span aria-hidden="true" className="size-2 rounded-full bg-fill-strain" />
          实绩
        </span>
        <span className="inline-flex items-center gap-1">
          <span aria-hidden="true" className="size-2 rounded-full border border-dashed border-domain-strain bg-tint-strain" />
          计划
        </span>
        <span className="inline-flex items-center gap-1">
          <span aria-hidden="true" className="h-2 w-3 rounded-sm border border-dashed border-text-muted" />
          缺测
        </span>
        <span className="inline-flex items-center gap-1">
          <span aria-hidden="true" className="h-px w-3 bg-text-muted" />
          无训练
        </span>
      </div>
    </div>
  );
}
