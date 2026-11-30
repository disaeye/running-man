"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { PageCard } from "@shared/ui/Card";
import { Button } from "@shared/ui/button";
import type { ActivitySummary } from "@shared/types/activity";
import type { CalendarEventDTO } from "@features/calendar/components/types";
import { dayKeyOffset, weekdayIndex } from "@shared/lib/training-day";
import { groupTrainingByDay, trainingDayStatus } from "@features/calendar/lib/training-calendar";
import { loadScale } from "@features/calendar/lib/training-week";
import { shiftAnchorMonth } from "@features/calendar/lib/view-range";
import { JumpToDate } from "@features/calendar/components/JumpToDate";

const STATUS_DOT: Record<string, string> = {
  empty: "bg-transparent",
  planned: "bg-fill-warm",
  completed: "bg-fill-recovery",
  mixed: "bg-primary",
};

const STATUS_TEXT: Record<string, string> = {
  empty: "无训练",
  planned: "已计划",
  completed: "已完成",
  mixed: "完成 + 计划",
};

export function TrainingMonthView({
  activities,
  events,
  timezone,
  today,
  anchor,
  scaleDays,
  onAnchorChange,
  onSelectDate,
}: {
  readonly activities: readonly ActivitySummary[];
  readonly events: readonly CalendarEventDTO[];
  readonly timezone: string;
  readonly today: string;
  readonly anchor: string;
  readonly scaleDays: readonly number[];
  readonly onAnchorChange: (anchor: string | null) => void;
  readonly onSelectDate: (day: string) => void;
}) {
  const monthKey = anchor.slice(0, 7);
  const monthLabel = Number(monthKey.slice(5));
  const isCurrentMonth = monthKey === today.slice(0, 7);
  const firstOfMonth = `${monthKey}-01`;
  const gridStart = dayKeyOffset(firstOfMonth, -weekdayIndex(firstOfMonth));
  const days = Array.from({ length: 42 }, (_, index) => dayKeyOffset(gridStart, index));
  const grouped = groupTrainingByDay(activities, events, timezone);
  const scale = loadScale(scaleDays);

  const loadInfo = (iso: string): { tss: number | null; known: boolean } => {
    const items = grouped.get(iso);
    if (!items) return { tss: 0, known: true };
    if (items.activities.length > 0) {
      const recorded = items.activities.filter((a) => a.tss != null);
      if (recorded.length === 0) return { tss: null, known: false };
      return { tss: recorded.reduce((sum, a) => sum + (a.tss ?? 0), 0), known: true };
    }
    if (iso > today && items.events.length > 0) {
      const planned = items.events.filter((e) => e.predicted_tss != null);
      if (planned.length === 0) return { tss: null, known: false };
      return { tss: planned.reduce((sum, e) => sum + (e.predicted_tss ?? 0), 0), known: true };
    }
    return { tss: 0, known: true };
  };

  return (
    <PageCard
      title={`${monthKey.slice(0, 4)} 年 ${monthLabel} 月训练日历`}
      action={
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="xs"
            variant="secondary"
            data-testid="month-back-to-today"
            disabled={isCurrentMonth}
            onClick={() => onAnchorChange(null)}
          >
            本月
          </Button>
          <JumpToDate onJump={onAnchorChange} defaultDate={today} />
          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            aria-label="上一月"
            onClick={() => onAnchorChange(shiftAnchorMonth(anchor, -1))}
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            aria-label="下一月"
            onClick={() => onAnchorChange(shiftAnchorMonth(anchor, 1))}
          >
            <ChevronRight className="size-4" aria-hidden="true" />
          </Button>
        </div>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-caption1 text-text-muted" data-testid="month-legend">
        <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-full bg-fill-recovery" />已完成</span>
        <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-full bg-fill-warm" />已计划</span>
        <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-full bg-primary" />完成 + 计划</span>
        <span className="text-text-secondary">日内 4 格＝当日 TSS 负荷档</span>
        <span className="ml-auto">点击日期查看或排课</span>
      </div>

      <div className="grid grid-cols-7 gap-0.5 text-center text-caption1 text-text-muted sm:gap-1.5">
        {"一二三四五六日".split("").map((day) => <span key={day}>{day}</span>)}
      </div>

      <div className="-mx-1.5 mt-1.5 grid grid-cols-7 gap-0.5 sm:mx-0 sm:gap-1.5" data-testid="plan-month-grid">
        {days.map((iso) => {
          const items = grouped.get(iso);
          const status = trainingDayStatus(items);
          const info = loadInfo(iso);
          const tss = info.tss ?? 0;
          const level = scale(tss);
          const count = (items?.activities.length ?? 0) + (items?.events.length ?? 0);
          const inMonth = iso.slice(0, 7) === monthKey;
          const tssLabel = !info.known ? "，TSS 未记录" : tss ? `，TSS ${Math.round(tss)}，负荷 ${level} 档` : "";
          const label = `${iso}，${STATUS_TEXT[status]}${count ? `，${count} 项` : ""}${tssLabel}`;

          return (
            <button
              type="button"
              key={iso}
              data-testid={`plan-month-day-${iso}`}
              data-status={status}
              data-tss={info.known ? Math.round(tss) : ""}
              data-level={level}
              title={label}
              aria-label={label}
              onClick={() => onSelectDate(iso)}
              className={`tactile focus-ring relative flex min-h-14 flex-col justify-between rounded-lg border p-2 text-left transition-colors hover:bg-surface-overlay ${
                inMonth ? "border-border-subtle bg-surface-card" : "border-border-subtle/50 bg-surface-overlay/40 opacity-50"
              } ${iso === today ? "ring-1 ring-primary" : ""}`}
            >
              <div className="flex items-center justify-between">
                <span className={`num text-caption1 font-semibold ${iso === today ? "text-accent-strong" : "text-text-primary"}`}>
                  {Number(iso.slice(8))}
                </span>
                <i className={`size-2 rounded-full ${STATUS_DOT[status]}`} aria-hidden="true" />
              </div>
              <div className="mt-2 flex items-center gap-1" aria-hidden="true">
                {[1, 2, 3, 4].map((step) => (
                  <i key={step} className={`h-1.5 flex-1 rounded-full ${step <= level ? "bg-primary" : "bg-surface-overlay"}`} />
                ))}
              </div>
            </button>
          );
        })}
      </div>
    </PageCard>
  );
}
