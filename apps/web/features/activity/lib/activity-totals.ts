import type { StatItem } from "@shared/ui/StatStrip";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { formatDuration } from "@shared/lib/format";
import type { ActivitySummary } from "@shared/types/activity";

function average(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** 当前筛选条件下的四项汇总指标（使用主文字色 + 缺值隐藏单位）。 */
export function buildActivityTotals(activities: readonly ActivitySummary[]): StatItem[] {
  const count = activities.length;
  const distanceKm = activities.reduce((sum, item) => sum + (item.distance_m ?? 0), 0) / 1000;
  const durationS = activities.reduce((sum, item) => sum + (item.duration_s ?? 0), 0);
  const avgHr = average(activities.flatMap((item) => (item.avg_hr == null ? [] : [item.avg_hr])));

  return [
    {
      key: "count",
      label: "活动次数",
      tone: "strain",
      value: String(count),
      unit: "次",
    },
    {
      key: "distance",
      label: "累计距离",
      tone: "strain",
      value: count > 0 ? distanceKm.toFixed(1) : NO_VALUE,
      unit: "km",
    },
    {
      key: "duration",
      label: "累计时长",
      tone: "warm",
      value: count > 0 ? formatDuration(durationS) : NO_VALUE,
    },
    {
      key: "avg_hr",
      label: "平均心率",
      tone: "warm",
      value: avgHr != null ? String(Math.round(avgHr)) : NO_VALUE,
      unit: "bpm",
    },
  ];
}
