"use client";

import { cn } from "@shared/lib/utils";
import { ChartFrame, type ChartLegendEntry } from "@shared/ui/ChartFrame";
import { summarizeSeries, summaryItems } from "@shared/ui/chart-summary-helpers";
import { READER_TERMS } from "@shared/config/reader-terms";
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

  const legend: ChartLegendEntry[] = [
    { label: "实绩", color: "var(--color-chart-load)" },
    { label: "计划", color: "var(--color-chart-load)", lineStyle: "dashed" },
    { label: "缺测", color: "var(--color-text-muted)", lineStyle: "dashed" },
    { label: "无训练", color: "var(--color-text-muted)", lineStyle: "bar" },
  ];

  // Seeded load per day, with the day as the label so the summary table reads
  // "10-24 TSS 64" instead of a bare number.
  const summary = summaryItems(
    summarizeSeries({
      label: "每日 TSS",
      values: entries.map((entry) => entry.value),
      labels: entries.map((entry) => entry.day.slice(5)),
      format: (value) => `TSS ${Math.round(value)}`,
    }),
  );

  return (
    <ChartFrame
      title="7 日负荷脉冲 (TSS)"
      subtitle={peak != null ? `${READER_TERMS.knownPeak} ${Math.round(peak)}` : hasTraining ? "负荷未记录" : "本周无训练"}
      height="stream"
      legend={legend}
      summary={summary}
      ariaLabel={`本周每日训练负荷，${descriptions.join("；")}`}
      scrubLabel={(ratio) => {
        const index = Math.min(entries.length - 1, Math.floor(ratio * entries.length));
        const entry = entries[index];
        return entry ? descriptions[index] ?? entry.day : "本周无训练";
      }}
      testId="daily-load-pulse"
    >
      <div
        role="img"
        aria-label={`本周每日训练负荷，${descriptions.join("；")}`}
        className="grid h-full grid-cols-7 items-end gap-2"
      >
        {entries.map((entry, index) => {
          const pct = (entry.value ?? 0) / maxLoad * 100;
          const barClass = entry.kind === "planned"
            ? entry.isToday
              ? "border border-primary bg-chart-load/10"
              : "border border-dashed border-chart-load/60 bg-chart-load/10"
            : entry.domain === "warm"
              ? "bg-fill-warm"
              : "bg-chart-load";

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
                    data-chart-bar
                    style={{ height: `${pct}%` }}
                    className={cn(
                      "min-h-px w-full rounded-t-lg",
                      barClass,
                      entry.isToday && entry.kind === "actual" ? "ring-1 ring-primary/60" : "",
                    )}
                  />
                ) : entry.kind === "empty" ? (
                  <span data-pulse-mark="empty" className="h-px w-3 bg-text-muted" />
                ) : entry.value == null ? (
                  <span data-pulse-mark="missing" className="h-2 w-3 rounded-full border border-dashed border-text-muted" />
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

    </ChartFrame>
  );
}
