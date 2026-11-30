"use client";

import { StatStrip, type StatItem } from "@shared/ui/StatStrip";
import { formatDuration, formatPaceFromSeconds } from "@shared/lib/format";
import { NO_VALUE } from "@shared/lib/use-data-state";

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
}: ActivityHeroStatsProps) {
  const primaryItems: readonly StatItem[] = [
    {
      key: "distance",
      label: "距离",
      tone: "strain",
      value: distanceM != null ? (distanceM / 1000).toFixed(2) : null,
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
      label: tss != null ? "训练负荷 rTSS" : "消耗热量",
      tone: "warm",
      value: tss != null ? String(Math.round(tss)) : caloriesVal !== NO_VALUE ? caloriesVal : null,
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
      <StatStrip items={primaryItems} columns={4} />
      <div className="rounded-2xl border border-border-subtle bg-surface-card p-3 sm:p-4">
        <StatStrip items={secondaryItems} columns={4} compact bordered={false} />
      </div>
    </div>
  );
}
