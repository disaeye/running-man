export type CalendarView = "week" | "month" | "log";

export const CALENDAR_VIEWS: readonly CalendarView[] = ["week", "month", "log"];

export const CALENDAR_VIEW_LABELS: Readonly<Record<CalendarView, string>> = {
  week: "周历",
  month: "月历",
  log: "记录",
};

/** 解析 `?view=` 参数：兼容旧值 `list` → `log`，其余未知值回落到 `week`。 */
export function resolveCalendarView(raw: string | null): CalendarView {
  if (raw === "list") return "log";
  return CALENDAR_VIEWS.includes(raw as CalendarView) ? (raw as CalendarView) : "week";
}
