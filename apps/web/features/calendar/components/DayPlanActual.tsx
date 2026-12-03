"use client";

import { StatStrip, type StatItem } from "@shared/ui/StatStrip";
import { PlanActualDeltaGrid, type PlanActualRowItem } from "@shared/ui/PlanActualDeltaGrid";
import { buildPlanActualDeltas } from "@features/calendar/lib/plan-actual-delta";
import { isKnownPeriodValue } from "@features/calendar/lib/period-metrics";
import {
  formatDistance,
  formatDuration,
  formatHeartRate,
  formatPace,
  formatPaceFromSeconds,
} from "@shared/lib/format";
import type { ActivitySummary } from "@shared/types/activity";
import type { CalendarEventDTO } from "@features/calendar/components/types";

interface DayPlanActualProps {
  readonly event: CalendarEventDTO | undefined;
  readonly activity: ActivitySummary | undefined;
}

export function DayPlanActual({ event, activity }: DayPlanActualProps) {
  if (!event) return null;

  const prescription = event.workout_prescription ?? null;
  const planPace =
    prescription?.pace_min_s_km != null && prescription.pace_max_s_km != null
      ? `${formatPaceFromSeconds(prescription.pace_min_s_km)}–${formatPaceFromSeconds(prescription.pace_max_s_km)} /km`
      : null;

  const distanceM = isKnownPeriodValue(activity?.distance_m) ? activity.distance_m : null;
  const durationS = isKnownPeriodValue(activity?.duration_s) ? activity.duration_s : null;
  const avgPace = distanceM != null && distanceM > 0 && durationS != null && durationS > 0 ? `${formatPace(distanceM / durationS)} /km` : null;
  const avgHr = activity?.avg_hr ?? null;
  const cadence = activity?.avg_cadence ?? null;
  const effectiveRpe = activity?.rpe ?? null;
  const stripItems: readonly StatItem[] = [
    { key: "rpe", label: "RPE", value: effectiveRpe == null ? null : String(effectiveRpe) },
  ];

  const classification = activity && event.session_classification?.session_classification.activity_id === activity.activity_id
    ? event.session_classification : null;
  const quality = classification?.quality ?? null;
  const execution = classification?.execution ?? null;
  const deltas = buildPlanActualDeltas({
    plannedDistanceM: event.predicted_distance_m ?? null,
    actualDistanceM: distanceM,
    plannedDurationMin: prescription?.duration_min ?? null,
    actualDurationS: durationS,
    paceMinS: prescription?.pace_min_s_km ?? null,
    paceMaxS: prescription?.pace_max_s_km ?? null,
  });

  const deltaByKey = new Map(deltas.filter((d) => d.key).map((d) => [d.key!, d]));
  const rows: PlanActualRowItem[] = [
    {
      key: "distance",
      label: "距离",
      planned: event.predicted_distance_m != null && event.predicted_distance_m > 0 ? formatDistance(event.predicted_distance_m) : null,
      actual: distanceM == null ? null : formatDistance(distanceM),
      delta: deltaByKey.get("distance") ?? null,
      missingNote: "活动没有距离数据",
    },
    {
      key: "duration",
      label: "时长",
      planned: prescription ? `${prescription.duration_min} 分钟` : null,
      actual: durationS == null ? null : formatDuration(durationS),
      delta: deltaByKey.get("duration") ?? null,
      missingNote: "活动没有用时数据",
    },
    {
      key: "pace",
      label: "配速",
      planned: planPace,
      actual: avgPace,
      delta: deltaByKey.get("pace") ?? null,
      missingNote: "没有带距离的训练",
    },
    {
      key: "avg_hr",
      label: "平均心率",
      planned: null,
      actual: avgHr == null ? null : formatHeartRate(avgHr),
      missingNote: "活动没有心率数据",
    },
    {
      key: "cadence",
      label: "步频",
      planned: null,
      actual: cadence == null ? null : `${Math.round(cadence)} spm`,
      missingNote: "活动没有步频数据",
    },
  ];

  return (
    <div className="flex flex-col gap-3" data-testid="day-plan-actual">
      <PlanActualDeltaGrid
        rows={activity ? rows : rows.filter((row) => row.planned != null).map(({ missingNote: _note, ...row }) => row)}
        summaryBadges={deltas}
        footnote={activity ? null : "暂无已确认的关联活动"}
      />
      {effectiveRpe != null ? (
        <div data-testid="day-plan-actual-metrics"><StatStrip items={stripItems} columns={2} compact /></div>
      ) : null}
      {quality ? <SegmentQuality quality={quality} workDistanceM={execution?.work_distance_m ?? null} /> : null}
    </div>
  );
}

function SegmentQuality({
  quality,
  workDistanceM,
}: {
  readonly quality: NonNullable<CalendarEventDTO["session_classification"]>["quality"];
  readonly workDistanceM: number | null;
}) {
  const distanceMatch = quality?.work_distance_match ?? null;
  const durationMatch = quality?.work_duration_match ?? null;
  const items: readonly StatItem[] = [
    { key: "dist_match", label: "课表距离达成", value: distanceMatch == null ? null : `${Math.round(distanceMatch * 100)}%` },
    { key: "dur_match", label: "课表时长达成", value: durationMatch == null ? null : `${Math.round(durationMatch * 100)}%` },
    { key: "work_dist", label: "质量段距离", value: workDistanceM == null ? null : formatDistance(workDistanceM) },
  ];
  return (
    <div data-testid="day-plan-actual-quality">
      <StatStrip items={items} columns={3} compact />
    </div>
  );
}
