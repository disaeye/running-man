"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { Dumbbell } from "lucide-react";
import { useIsDesktop } from "@shared/lib/use-breakpoint";
import { groupStreams, type ActivityDetail } from "@shared/types/activity";
import { strengthLogUrl } from "@shared/config/training-nav";
import { Button } from "@shared/ui/button";
import { PageCard } from "@shared/ui/Card";
import { PageGrid, GridSpan } from "@shared/ui/PageGrid";
import { SegmentedTabs } from "@shared/ui/SegmentedTabs";
import { Badge } from "@shared/ui/Badge";
import { DisclosureCard } from "@shared/ui/DisclosureCard";
import { getSportConfig } from "@shared/config/sport-config";
import { useActivityDetail } from "@features/activity/hooks/useActivityDetail";
import { useActivityStreams } from "@features/activity/hooks/useActivityStreams";
import { useActivityAnalysis, type ZoneResidence } from "@features/activity/hooks/useActivityAnalysis";
import { ActivityStreamCharts } from "@features/activity/components/ActivityStreamCharts";
import { ActivityKmSplits } from "@features/activity/components/ActivityKmSplits";
import { useActivityLaps } from "@features/activity/hooks/useActivityLaps";
import { GpsSection } from "@features/activity/components/GpsSection";
import { readGapSpeedPace, readIntervalSummary, resolveGpsState } from "@features/activity/lib/activity-detail";
import { useSplitSelection } from "@features/activity/lib/use-split-selection";
import { StrengthDetail } from "@features/activity/components/StrengthDetail";
import { StrengthSessionMetrics } from "@features/activity/components/StrengthSessionMetrics";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { ActivityGearCard } from "@features/activity/components/ActivityGearCard";
import { ActivityHeroStats } from "@features/activity/components/ActivityHeroStats";
import { ActivityLoadLevels } from "@features/activity/components/ActivityLoadLevels";
import { ActivityRaceToggle } from "@features/activity/components/ActivityRaceToggle";
import { ActivityWeatherCard } from "@features/activity/components/ActivityWeatherCard";
import { ActivityHrZonesCard } from "@features/activity/components/ActivityHrZonesCard";
import { ActivityDetailSkeleton } from "@features/activity/components/ActivityDetailSkeleton";

type MobileBreakdownTab = "splits" | "zones";

export function ActivityReport({
  activityId,
  classificationSlot,
}: {
  activityId: string;
  classificationSlot?: ReactNode;
}) {
  const query = useActivityDetail(activityId);
  if (query.loading) return <ActivityDetailSkeleton />;
  if (!query.data) {
    return (
      <PageCard>
        <p className="text-subheadline text-text-muted">还没有可回顾的训练记录</p>
      </PageCard>
    );
  }
  if (getSportConfig(query.data.sport).isStrength) {
    const act = query.data;
    return (
      <div className="content-arrival space-y-4">
        <div className="flex justify-end">
          <Button asChild size="sm">
            <Link href={strengthLogUrl(null, activityId)}>
              <Dumbbell className="size-4" aria-hidden="true" />
              编辑 / 补充力量动作
            </Link>
          </Button>
        </div>
        <StrengthSessionMetrics
          durationS={act.duration_s}
          calories={act.calories}
          avgHeartRate={act.avg_hr}
          rpe={act.rpe ?? null}
        />
        <ActivityLoadLevels
          activityId={activityId}
          isStrength
          intensityFactor={act.intensity_factor ?? null}
          trainingStress={act.tss ?? null}
          rpe={act.rpe ?? null}
          trimp={act.trimp ?? null}
        />
        <StrengthDetail activityId={activityId} />
      </div>
    );
  }
  return (
    <EnduranceReport
      activityId={activityId}
      activity={query.data}
      onReload={query.reload}
      classificationSlot={classificationSlot}
    />
  );
}

function EnduranceReport({
  activityId,
  activity,
  onReload,
  classificationSlot,
}: {
  activityId: string;
  activity: ActivityDetail;
  onReload: () => void;
  classificationSlot?: ReactNode;
}) {
  const streamsQuery = useActivityStreams(activityId);
  const analysisQuery = useActivityAnalysis(activityId);
  const laps = useActivityLaps(activityId);
  const isDesktop = useIsDesktop();
  const [mobileTab, setMobileTab] = useState<MobileBreakdownTab>("splits");
  const { hoverTimeSec, change, selectSplitTime } = useSplitSelection(() => {});
  const streams = useMemo(() => groupStreams(streamsQuery.data), [streamsQuery.data]);
  const analysis = analysisQuery.data;

  const pace = activity.avg_speed && activity.avg_speed > 0 ? 1000 / activity.avg_speed : null;
  const zones: ZoneResidence[] = analysis?.zone_residence ?? [];
  const gpsState = resolveGpsState(activity, streams);
  const elevationGain = activity.elevation_gain_m != null ? Math.round(activity.elevation_gain_m).toString() : NO_VALUE;
  const caloriesVal = activity.calories != null ? Math.round(activity.calories).toString() : NO_VALUE;
  const thresholdDate = activity.start_time ? activity.start_time.slice(0, 10).replace(/-/g, "/") : null;
  const sportCfg = getSportConfig(activity.sport);
  const gapPace = sportCfg.isRun ? readGapSpeedPace(activity.raw_data) : null;
  const rawCadence = analysis?.biomechanics.avg_cadence_spm;
  const fallbackCadence = activity.avg_cadence != null && activity.avg_cadence > 0
    ? sportCfg.isRun && activity.avg_cadence <= 130 ? activity.avg_cadence * 2 : activity.avg_cadence
    : null;
  const cadenceSpm = rawCadence ?? fallbackCadence;
  const rpe = activity.rpe ?? null;
  const tssValue = activity.tss ?? analysis?.summary?.tss ?? null;
  const efValue = activity.avg_speed != null && activity.avg_speed > 0 && activity.avg_hr != null && activity.avg_hr > 0
    ? (activity.avg_speed * 60) / activity.avg_hr
    : null;

  const weatherSummary = activity.weather != null
    ? [
        activity.weather.avg_temp != null ? `${Math.round(activity.weather.avg_temp)}°C` : null,
        activity.weather.wind_speed != null ? `风速 ${activity.weather.wind_speed.toFixed(1)} km/h` : null,
      ].filter(Boolean).join(" · ")
    : null;

  const splitsCard = (
    <PageCard title="分段" className="h-full">
      <ActivityKmSplits
        streams={streams}
        laps={laps.laps}
        intervalSummary={readIntervalSummary(activity.raw_data)}
        onSelectTime={selectSplitTime}
      />
    </PageCard>
  );

  const zonesCard = <ActivityHrZonesCard zones={zones} thresholdDate={thresholdDate} />;

  const loadLevels = (
    <ActivityLoadLevels
      activityId={activityId}
      intensityFactor={activity.intensity_factor ?? analysis?.summary?.if_val ?? null}
      trainingStress={tssValue}
      rpe={rpe}
      trimp={activity.trimp ?? null}
    />
  );

  const metaRow = (
    <div className="flex flex-wrap items-center justify-between gap-2 text-caption1 text-text-muted">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="neutral">{activity.device_name ?? "未知设备"}</Badge>
        {activity.source ? <Badge variant="neutral">{activity.source}</Badge> : null}
      </div>
      <ActivityRaceToggle activityId={activityId} isRace={Boolean(activity.is_race)} onDone={onReload} />
    </div>
  );

  return (
    <div className="content-arrival space-y-4" data-testid="demo-activity-report">
      <ActivityHeroStats
        distanceM={activity.distance_m}
        durationS={activity.duration_s}
        paceSec={pace}
        avgHr={activity.avg_hr}
        maxHr={activity.max_hr}
        gapPaceSec={gapPace}
        elevationGain={elevationGain}
        caloriesVal={caloriesVal}
        cadenceSpm={cadenceSpm}
        tss={tssValue}
        isRun={sportCfg.isRun}
        activityId={activityId}
      />

      <PageGrid>
        {gpsState === "valid" ? (
          <GridSpan span={4}>
            <PageCard title="路线轨迹" className="h-full">
              <GpsSection gpsState={gpsState} streamMap={streams} hoverTimeSec={hoverTimeSec} />
            </PageCard>
          </GridSpan>
        ) : null}
        <GridSpan span={gpsState === "valid" ? 8 : 12}>
          <PageCard title="运动流遥测" className="h-full">
            {gpsState !== "valid" ? (
              <div className="mb-3">
                <GpsSection gpsState={gpsState} streamMap={streams} hoverTimeSec={hoverTimeSec} />
              </div>
            ) : null}
            <ActivityStreamCharts
              streams={streams}
              hoverTimeSec={hoverTimeSec}
              onHoverTime={change}
              activityStartTime={activity.start_time}
              activityDurationS={activity.duration_s}
              decouplingPct={analysis?.summary?.decoupling_pct ?? null}
              efficiencyFactor={efValue}
            />
          </PageCard>
        </GridSpan>
      </PageGrid>

      {classificationSlot ? (
        <PageGrid>
          <GridSpan span={7}>{loadLevels}</GridSpan>
          <GridSpan span={5}>{classificationSlot}</GridSpan>
        </PageGrid>
      ) : loadLevels}

      {isDesktop ? (
        <PageGrid>
          <GridSpan span={7}>{splitsCard}</GridSpan>
          <GridSpan span={5}>{zonesCard}</GridSpan>
        </PageGrid>
      ) : (
        <div className="space-y-3">
          <SegmentedTabs
            fullWidth
            ariaLabel="分段与强度视图"
            options={[
              { value: "splits" as const, label: "计圈分段" },
              { value: "zones" as const, label: "强度区间" },
            ]}
            value={mobileTab}
            onChange={setMobileTab}
          />
          {mobileTab === "splits" ? splitsCard : zonesCard}
        </div>
      )}

      {activity.weather != null || sportCfg.isRun ? (
        <DisclosureCard
          title="天气、装备与比赛标记"
          summary={[
            weatherSummary,
            activity.device_name ?? "未知设备",
            activity.is_race ? "比赛活动" : null,
            sportCfg.isRun ? "跑鞋关联" : null,
          ].filter(Boolean).join(" · ")}
        >
          <div className="space-y-4">
            {metaRow}
            {activity.weather != null ? <ActivityWeatherCard weather={activity.weather} /> : null}
            {sportCfg.isRun ? <ActivityGearCard activityId={activityId} activity={activity} /> : null}
          </div>
        </DisclosureCard>
      ) : metaRow}
    </div>
  );
}
