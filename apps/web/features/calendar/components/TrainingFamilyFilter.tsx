"use client";

import { SegmentedTabs } from "@shared/ui/SegmentedTabs";
import type { CalendarSportFamily } from "@features/calendar/lib/calendar-url-state";

const SPORT_FILTERS: readonly { value: CalendarSportFamily; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "running", label: "跑步" },
  { value: "strength", label: "力量" },
];

/** 日历运动项目过滤（8px 中性灰槽切换，零双层底线）。 */
export function TrainingFamilyFilter({
  family,
  onChange,
}: {
  readonly family: CalendarSportFamily;
  readonly onChange: (next: CalendarSportFamily) => void;
}) {
  return (
    <SegmentedTabs
      value={family}
      options={SPORT_FILTERS}
      onChange={onChange}
      ariaLabel="按运动类型筛选日历"
    />
  );
}
