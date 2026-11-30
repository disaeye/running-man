import type { WeekSummary } from "./build-week-summary";

export interface WeekSummaryMetricItem {
  readonly label: string;
  readonly value: string;
  readonly unit?: string;
  readonly note?: string;
  readonly ratio?: number;
}

/**
 * 周总结的三格核心读数。未规划课次时完成率返回 `未记录`。
 */
export function weekSummaryMetrics(summary: WeekSummary): WeekSummaryMetricItem[] {
  const rate =
    summary.total > 0 ? Math.round((summary.completed / summary.total) * 100) : null;

  return [
    {
      label: "课次",
      value: `${summary.completed}/${summary.total}`,
      note: `计划时长 ${Math.round(summary.plannedMinutes)} 分钟`,
    },
    {
      label: "实际时长",
      value: String(Math.round(summary.actualMinutes)),
      unit: "分钟",
      ratio:
        summary.plannedMinutes > 0
          ? (summary.actualMinutes / summary.plannedMinutes) * 100
          : undefined,
    },
    {
      label: "完成率",
      value: rate === null ? "未记录" : `${rate}%`,
    },
  ];
}
