"use client";

import { useState, useSyncExternalStore } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Card } from "@shared/ui/Card";
import { Button } from "@shared/ui/button";
import { periodLabel } from "@features/calendar/lib/training-week";
import type { WeekModel } from "@features/calendar/lib/training-week";
import { shiftAnchorWeek } from "@features/calendar/lib/view-range";
import type { DaySheetMode } from "@features/calendar/components/CalendarDaySheet";
import { WeekDayRow } from "@features/calendar/components/WeekDayRow";
import { TrainingWeekGridDesktop } from "@features/calendar/components/TrainingWeekGridDesktop";

const DESKTOP_MEDIA = "(min-width: 1024px)";

function subscribeDesktop(callback: () => void): () => void {
  const mql = window.matchMedia(DESKTOP_MEDIA);
  mql.addEventListener("change", callback);
  return () => mql.removeEventListener("change", callback);
}

function getDesktopSnapshot(): boolean {
  return window.matchMedia(DESKTOP_MEDIA).matches;
}

function getServerSnapshot(): boolean {
  return true;
}

export function TrainingWeekView({
  model,
  anchor,
  today,
  onAnchorChange,
  onSelectDate,
}: {
  readonly model: WeekModel;
  readonly anchor: string;
  readonly today: string;
  readonly onAnchorChange: (anchor: string | null) => void;
  readonly onSelectDate: (day: string, mode?: DaySheetMode) => void;
}) {
  const [direction, setDirection] = useState<"next" | "previous">("next");
  const isDesktop = useSyncExternalStore(subscribeDesktop, getDesktopSnapshot, getServerSnapshot);
  const isCurrentWeek = model.comparison.from <= today && today <= model.comparison.to;

  return (
    <Card padding="md" data-testid="plan-week-grid" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-subheadline font-semibold text-text-primary">周训练日程</h2>
          <span className="num text-caption1 text-text-muted">
            {periodLabel(model.comparison.from, model.comparison.to)}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="xs"
            variant="secondary"
            data-testid="week-back-to-today"
            disabled={isCurrentWeek}
            onClick={() => onAnchorChange(null)}
          >
            本周
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            aria-label="上一周"
            onClick={() => {
              setDirection("previous");
              onAnchorChange(shiftAnchorWeek(anchor, -1));
            }}
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            aria-label="下一周"
            onClick={() => {
              setDirection("next");
              onAnchorChange(shiftAnchorWeek(anchor, 1));
            }}
          >
            <ChevronRight className="size-4" aria-hidden="true" />
          </Button>
        </div>
      </div>

      <div key={model.comparison.from} data-week-direction={direction} className="week-shift">
        {isDesktop ? (
          <TrainingWeekGridDesktop
            days={model.days}
            today={today}
            onSelectDate={onSelectDate}
          />
        ) : (
          <div className="space-y-1.5">
            {model.days.map((day) => (
              <WeekDayRow key={day.day} day={day} today={today} onSelectDate={onSelectDate} />
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}
