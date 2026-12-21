"use client";

import { useMemo } from "react";
import Link from "next/link";
import useSWR from "swr";
import { ChevronRight } from "lucide-react";
import { PageCard } from "@shared/ui/Card";
import { PageGrid, GridSpan } from "@shared/ui/PageGrid";
import { StatStrip, type StatItem } from "@shared/ui/StatStrip";
import { TelemetryChart } from "@shared/ui/TelemetryChart";
import { callOrvalValidated } from "@shared/api/orval-adapter";
import { physiologyApiV1AthletesMePhysiologyGet } from "@shared/api/generated/clients";
import * as Generated from "@shared/api/generated/model";
import { useProfile } from "@shared/hooks/use-profile";
import { formatPace, useAbility } from "@features/today/hooks/useAbility";
import { VdotEquivalenceCard } from "@features/today/components/VdotEquivalenceCard";
import { buildDistanceEquivalenceRows, vdotFromThresholdPace } from "@features/today/lib/vdot-equivalence";
import { usePersonalRecords } from "@features/performance/hooks/usePersonalRecords";
import { useThresholdHistory } from "@features/settings/hooks/useThresholdHistory";
import { useActivities } from "@features/activity/hooks/useActivities";
import { useSessionClassifications } from "@features/activity/hooks/useSessionClassifications";
import { activityDisplayName } from "@features/activity/lib/activity-display-name";
import { useCurrentReadings, useWellnessHistory } from "@features/health/lib/physiology-display";
import { getSportConfig } from "@shared/config/sport-config";
import { activityDetailUrl } from "@shared/config/training-nav";
import { formatPaceFromSeconds } from "@shared/lib/format";
import { AnalysisEnduranceRetentionCard } from "./AnalysisEnduranceRetentionCard";
import { InlineSparkline, type SparkSample } from "./InlineSparkline";

export function AnalysisPerformance({ from, to, focus }: { from: string; to: string; focus?: string }) {
  const { profile } = useProfile();
  const ability = useAbility();
  const recordsQuery = usePersonalRecords();
  const { entries } = useThresholdHistory();
  const activitiesQuery = useActivities(from, to);
  const activities = activitiesQuery.data;
  const { byActivityId } = useSessionClassifications();
  const vo2max = useCurrentReadings().vo2max;
  const wellnessHistory = useWellnessHistory();
  const physiology = useSWR("/athletes/me/physiology", {
    fetcher: () => callOrvalValidated((f) => physiologyApiV1AthletesMePhysiologyGet({}, f), Generated.PhysiologyResponse),
  });
  const insufficient = physiology.data != null && physiology.data.data_sufficient === false;

  const runActivities = activities.filter((activity) => getSportConfig(activity.sport).isRun);
  const efPoints = runActivities
    .map((activity) => ({
      day: activity.start_time.slice(0, 10),
      value:
        activity.avg_speed != null && activity.avg_speed > 0 && activity.avg_hr != null && activity.avg_hr > 0
          ? (activity.avg_speed * 60) / activity.avg_hr
          : null,
    }))
    .filter((point): point is { day: string; value: number } => point.value != null)
    .reverse();

  const lthrValue = profile?.lthr ?? null;
  const paceValue = profile?.threshold_pace ?? null;
  const vdot = ability.data?.vdot ?? (paceValue != null ? vdotFromThresholdPace(paceValue) : null);
  const equivalenceRows = useMemo(
    () => buildDistanceEquivalenceRows(vdot, recordsQuery.data),
    [vdot, recordsQuery.data],
  );

  const inWindow = (day: string) => (!from || day >= from) && (!to || day <= to);
  const thresholdWindow = entries.filter((entry) => inWindow(entry.effective_from));
  const thresholdSamples = (key: "lthr" | "hr_max" | "threshold_pace"): SparkSample[] =>
    thresholdWindow.map((entry) => ({ day: entry.effective_from, value: entry[key] }));

  const statItems: readonly StatItem[] = [
    {
      key: "vo2max",
      label: "VO2max",
      tone: "strain",
      value: vo2max != null ? vo2max.value.toFixed(1) : insufficient ? "样本不足" : null,
      unit: vo2max != null ? "ml/kg/min" : undefined,
      delta: vo2max != null ? vo2max.day.slice(5) : null,
      detail: <InlineSparkline samples={wellnessHistory.filter(({ day }) => inWindow(day)).map(({ day, vo2max }) => ({ day, value: vo2max }))} color="var(--color-chart-pace)" label="所选时段的 VO2max 走势" />,
    },
    {
      key: "lthr",
      label: "阈值心率",
      tone: "strain",
      value: lthrValue != null ? String(lthrValue) : insufficient ? "样本不足" : null,
      unit: lthrValue != null ? "bpm" : undefined,
      detail: <InlineSparkline samples={thresholdSamples("lthr")} color="var(--color-chart-heart-rate)" label="所选时段的阈值心率走势" />,
    },
    {
      key: "tp",
      label: "阈值配速",
      tone: "recovery",
      value: paceValue != null ? formatPace(paceValue) : insufficient ? "样本不足" : null,
      unit: paceValue != null ? "/km" : undefined,
      detail: <InlineSparkline samples={thresholdSamples("threshold_pace")} color="var(--color-fill-recovery)" label="所选时段的阈值配速走势，越高越快" invert />,
    },
    {
      key: "hrmax",
      label: "最大心率",
      tone: "sleep",
      value: profile?.hr_max != null ? String(profile.hr_max) : null,
      unit: "bpm",
      detail: <InlineSparkline samples={thresholdSamples("hr_max")} color="var(--color-fill-sleep)" label="所选时段的最大心率走势" />,
    },
  ];

  const paces = thresholdWindow.filter((entry) => entry.threshold_pace != null)
    .sort((a, b) => a.effective_from.localeCompare(b.effective_from));

  const supporting = runActivities
    .filter((activity) => activity.avg_speed != null && activity.avg_speed > 0)
    .slice(0, 5);

  return (
    <div className="space-y-4" data-testid="analysis-performance">
      <PageCard hero title="核心生理阈值与跑力基线">
        <StatStrip items={statItems} columns={4} bordered={false} emphasis />
      </PageCard>

      <VdotEquivalenceCard
        trainingPaces={ability.data?.trainingPaces ?? null}
        equivalenceRows={equivalenceRows}
      />

      <PageGrid>
        <GridSpan span={6}>
          <PageCard title="阈值配速趋势" indicatorTone="strain" className="h-full">
            <TelemetryChart
              height="standard"
              title="阈值配速，越高越快"
              invertY
              yScale
              formatYTick={(v) => formatPaceFromSeconds(Math.round(v))}
              labels={paces.map((entry) => entry.effective_from.slice(5, 10))}
              lines={[
                {
                  data: paces.map((entry) => entry.threshold_pace ?? null),
                  colorKey: "chartPace",
                  area: true,
                  label: "阈值配速",
                  format: (v) => `${formatPaceFromSeconds(Math.round(v))}/km`,
                },
              ]}
              emptyMessage="该时段阈值配速变更记录不足"
            />
          </PageCard>
        </GridSpan>

        <GridSpan span={6}>
          <PageCard title="有氧效率系数 EF" indicatorTone="strain" className="h-full">
            <TelemetryChart
              height="standard"
              title="有氧效率系数"
              yScale
              labels={efPoints.map((point) => point.day.slice(5))}
              lines={[
                {
                  data: efPoints.map((point) => point.value),
                  colorKey: "chartLoad",
                  area: true,
                  label: "效率 EF",
                  format: (v) => `${v.toFixed(2)} m/beat`,
                },
              ]}
              emptyMessage="所选范围内暂无同时包含配速和心率的跑步记录"
            />
          </PageCard>
        </GridSpan>
      </PageGrid>

      <AnalysisEnduranceRetentionCard
        vdot={vdot}
        highlight={focus === "endurance" || focus === "aerobic"}
      />

      <PageCard title="近期跑步">
        {activitiesQuery.loading ? (
          <p className="text-caption1 text-text-muted" role="status">正在加载近期跑步记录…</p>
        ) : activitiesQuery.error ? (
          <p className="text-caption1 text-error" role="alert">跑步记录加载失败：{activitiesQuery.error}</p>
        ) : supporting.length > 0 ? (
          <div className="divide-y divide-border-subtle">
            {supporting.map((activity) => (
              <Link
                key={activity.activity_id}
                href={activityDetailUrl(activity.activity_id, "/analysis?tab=performance")}
                className="row-press flex min-h-11 items-center justify-between gap-2 rounded-lg py-2.5 text-subheadline transition-colors hover:text-accent-strong"
              >
                <span className="min-w-0 break-words font-medium text-text-primary">
                  {activityDisplayName(activity, byActivityId.get(activity.activity_id))}
                  <span className="num ml-2 text-caption1 font-normal text-text-muted">{activity.start_time.slice(0, 10)}</span>
                </span>
                <span className="num flex shrink-0 items-center gap-1.5 text-text-secondary">
                  {formatPaceFromSeconds(Math.round(1000 / (activity.avg_speed ?? 1)))}/km
                  <ChevronRight className="size-4 text-text-muted" aria-hidden="true" />
                </span>
              </Link>
            ))}
          </div>
        ) : (
          <p className="text-caption1 text-text-muted">所选时间范围内没有可用的跑步活动</p>
        )}
      </PageCard>
    </div>
  );
}
