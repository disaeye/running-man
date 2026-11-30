"use client";

import { SegmentedTabs } from "@shared/ui/SegmentedTabs";
import { CALENDAR_VIEW_LABELS, type CalendarView } from "@features/calendar/lib/calendar-view";

const OPTIONS = (Object.keys(CALENDAR_VIEW_LABELS) as CalendarView[]).map((value) => ({
  value,
  label: CALENDAR_VIEW_LABELS[value],
}));

/** 训练主工作台视图切换：周历 | 月历 | 记录（中性灰槽 + 白滑块）。 */
export function CalendarViewSwitch({
  view,
  onChange,
}: {
  readonly view: CalendarView;
  readonly onChange: (next: CalendarView) => void;
}) {
  return (
    <SegmentedTabs
      value={view}
      options={OPTIONS}
      onChange={onChange}
      ariaLabel="训练视图切换"
      className="flex w-full sm:inline-flex sm:w-auto [&>button]:flex-1 sm:[&>button]:flex-initial"
    />
  );
}
