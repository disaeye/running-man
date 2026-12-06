"use client";

import { Card } from "@shared/ui/Card";
import { StatStrip, type StatItem } from "@shared/ui/StatStrip";
import { READER_TERMS } from "@shared/config/reader-terms";
import { formatDistance, formatDuration, formatPaceFromSeconds } from "@shared/lib/format";
import { splitUnit } from "@features/activity/components/SplitRow";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { sharedElementStyle } from "@shared/lib/shared-element";

interface ActivityHeroStatsProps {
  readonly distanceM: number | null | undefined;
  readonly durationS: number | null | undefined;
  readonly paceSec: number | null;
  readonly avgHr: number | null | undefined;
  readonly maxHr: number | null | undefined;
  readonly gapPaceSec: number | null;
  readonly elevationGain: string;
  readonly caloriesVal: string;
  readonly cadenceSpm: number | null;
  readonly tss?: number | null;
  readonly isRun: boolean;
  /** Pairs the distance reading with the list row it was opened from. */
  readonly activityId?: string;
}

/**
 * 活动详情顶部双层指标带：上层深曜石核心产出 4 格 + 下层日光生理效率 4 格。
 */
export function ActivityHeroStats({
  distanceM,
  durationS,
  paceSec,
  avgHr,
  maxHr,
  gapPaceSec,
  elevationGain,
  caloriesVal,
  cadenceSpm,
  tss,
  isRun,
  activityId,
}: ActivityHeroStatsProps) {
  const primaryItems: readonly StatItem[] = [
    {
      key: "distance",
      label: "距离",
      tone: "strain",
      value: distanceM != null ? splitUnit(formatDistance(distanceM)).value : null,
      // 距离是纯数值，可以 count-up；配速与用时是格式化字符串，不插值。
      numeric: distanceM != null ? distanceM / 1000 : null,
      format: (value) => value.toFixed(1),
      sharedElement: activityId ? sharedElementStyle("activity-distance", activityId) : undefined,
      unit: "km",
    },
    {
      key: "duration",
      label: "用时",
      tone: "sleep",
      value: durationS != null ? formatDuration(durationS) : null,
    },
    {
      key: "pace",
      label: "平均配速",
      tone: "strain",
      value: paceSec ? formatPaceFromSeconds(Math.round(paceSec)) : null,
      unit: "/km",
    },
    {
      key: "load",
      label: tss != null ? READER_TERMS.rTSS : "消耗热量",
      tone: "warm",
      value: tss != null ? String(Math.round(tss)) : caloriesVal !== NO_VALUE ? caloriesVal : null,
      numeric: tss,
      format: (value) => String(Math.round(value)),
      unit: tss != null ? undefined : "kcal",
      delta: tss != null && caloriesVal !== NO_VALUE ? `${caloriesVal} kcal` : null,
      termKey: tss != null ? "TSS" : undefined,
    },
  ];

  const secondaryItems: readonly StatItem[] = [
    {
      key: "gap",
      label: "等效配速 GAP",
      tone: "strain",
      value: gapPaceSec ? formatPaceFromSeconds(Math.round(gapPaceSec)) : null,
      unit: "/km",
      termKey: "GAP",
    },
    {
      key: "hr",
      label: "平均 / 最高心率",
      tone: "warm",
      value: avgHr != null ? String(Math.round(avgHr)) : null,
      unit: "bpm",
      delta: maxHr != null ? `峰值 ${Math.round(maxHr)} bpm` : null,
    },
    {
      key: "cadence",
      label: isRun ? "平均步频" : "平均踏/划频",
      tone: "recovery",
      value: cadenceSpm != null ? String(Math.round(cadenceSpm)) : null,
      unit: isRun ? "spm" : "rpm",
    },
    {
      key: "elevation",
      label: "累计爬升",
      tone: "sleep",
      value: elevationGain !== NO_VALUE ? elevationGain : null,
      unit: "m",
    },
  ];

  return (
    <div className="space-y-3">
      {/* 这一页的结论是距离：给它 display 级字号，其余三格保持常规读数。 */}
      <StatStrip items={primaryItems} columns={4} emphasis />
      <Card padding="sm">
        <StatStrip items={secondaryItems} columns={4} compact bordered={false} />
      </Card>
    </div>
  );
}
