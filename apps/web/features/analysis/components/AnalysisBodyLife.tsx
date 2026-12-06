"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { ChevronDown, ChevronUp } from "lucide-react";
import { Card, PageCard } from "@shared/ui/Card";
import { PageGrid, GridSpan } from "@shared/ui/PageGrid";
import { Button } from "@shared/ui/button";
import { Badge } from "@shared/ui/Badge";
import { Skeleton } from "@shared/ui/Skeleton";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { TelemetryChart } from "@shared/ui/TelemetryChart";
import { useWellness } from "@features/health/hooks/useWellness";
import { SleepAnalysis } from "@features/health/components/SleepAnalysis";
import { hasSubjectiveData } from "@features/health/components/SubjectiveRatingsChart";
import { InlineSparkline } from "./InlineSparkline";

const ChartBoxSkeleton = () => (
  <Skeleton variant="rectangular" height={220} className="w-full" />
);

const SubjectiveRatingsChart = dynamic(
  () => import("@features/health/components/SubjectiveRatingsChart").then((m) => m.SubjectiveRatingsChart),
  { ssr: false, loading: ChartBoxSkeleton },
);
const WellnessMetricChart = dynamic(
  () => import("@features/health/components/WellnessMetricChart").then((m) => m.WellnessMetricChart),
  { ssr: false, loading: ChartBoxSkeleton },
);
const BloodPressureChart = dynamic(
  () => import("@features/health/components/BloodPressureChart").then((m) => m.BloodPressureChart),
  { ssr: false, loading: ChartBoxSkeleton },
);
const NutritionChart = dynamic(
  () => import("@features/health/components/NutritionChart").then((m) => m.NutritionChart),
  { ssr: false, loading: ChartBoxSkeleton },
);
const MenstrualPhaseStrip = dynamic(
  () => import("@features/health/components/MenstrualPhaseStrip").then((m) => m.MenstrualPhaseStrip),
  { ssr: false, loading: () => <Skeleton variant="rectangular" height={64} className="w-full" /> },
);

export function AnalysisBodyLife({ from, to }: { from: string; to: string }) {
  const wellness = useWellness(from, to);
  const [showMoreMetrics, setShowMoreMetrics] = useState(false);

  const sorted = [...wellness.data].sort((a, b) => a.day.localeCompare(b.day));
  const hrvSeries = sorted.map((p) => p.hrv).filter((v): v is number => v != null && Number.isFinite(v));
  const rhrSeries = sorted.map((p) => p.resting_hr).filter((v): v is number => v != null && Number.isFinite(v));
  const sleepValues = sorted.map((p) => p.sleep_secs).filter((v): v is number => v != null && v > 0).map((s) => s / 3600);
  const weight = sorted.filter((point) => point.weight != null);
  const weightSeries = weight.map((p) => p.weight!).filter((v) => Number.isFinite(v));

  const latestHrv = hrvSeries.at(-1) ?? null;
  const latestRhr = rhrSeries.at(-1) ?? null;
  const avgSleepH = sleepValues.length > 0 ? sleepValues.reduce((s, v) => s + v, 0) / sleepValues.length : null;
  const latestWeight = weightSeries.at(-1) ?? null;
  const bodyFat = sorted.filter((point) => point.body_fat_pct != null).at(-1)?.body_fat_pct ?? null;

  const tiles = [
    {
      key: "hrv",
      label: "最新 HRV",
      value: latestHrv != null ? String(Math.round(latestHrv)) : NO_VALUE,
      unit: latestHrv != null ? "ms" : undefined,
      series: sorted.map(({ day, hrv }) => ({ day, value: hrv })),
      color: "var(--color-fill-recovery)",
    },
    {
      key: "rhr",
      label: "静息心率",
      value: latestRhr != null ? String(Math.round(latestRhr)) : NO_VALUE,
      unit: latestRhr != null ? "bpm" : undefined,
      series: sorted.map(({ day, resting_hr }) => ({ day, value: resting_hr })),
      color: "var(--color-fill-warm)",
    },
    {
      key: "sleep",
      label: "平均睡眠",
      value: avgSleepH != null ? avgSleepH.toFixed(1) : NO_VALUE,
      unit: avgSleepH != null ? "h" : undefined,
      series: sorted.map(({ day, sleep_secs }) => ({ day, value: sleep_secs != null && sleep_secs > 0 ? sleep_secs / 3600 : null })),
      color: "var(--color-fill-sleep)",
    },
    {
      key: "weight",
      label: "最新体重",
      value: latestWeight != null ? latestWeight.toFixed(1) : NO_VALUE,
      unit: latestWeight != null ? "kg" : undefined,
      extra: bodyFat != null ? `体脂 ${bodyFat.toFixed(1)}%` : null,
      series: weight.map(({ day, weight }) => ({ day, value: weight })),
      color: "var(--color-primary)",
    },
  ];

  const hasSpo2 = wellness.data.some((p) => p.spo2 != null);
  const hasBp = wellness.data.some((p) => p.systolic_bp != null || p.diastolic_bp != null);
  const hasNutrition = wellness.data.some((p) => p.kcal_consumed != null);
  const hasMenstrual = wellness.data.some((p) => p.menstrual_phase != null);
  const hasSecondary = hasSpo2 || hasBp || hasNutrition || hasMenstrual || hasSubjectiveData(wellness.data);

  return (
    <div className="space-y-4" data-testid="analysis-body">
      <PageCard title="身体基线">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 lg:gap-0 lg:divide-x lg:divide-border-subtle">
          {tiles.map((tile) => (
            <div key={tile.key} className="flex flex-col justify-between lg:px-5 lg:first:pl-0 lg:last:pr-0">
              <div className="text-caption1 text-text-muted">{tile.label}</div>
              <div className="mt-1 flex items-baseline gap-1">
                <span className="num text-conclusion font-bold tracking-tight text-text-primary sm:text-metric-lg">
                  {tile.value}
                </span>
                {tile.unit ? <span className="text-caption1 text-text-muted">{tile.unit}</span> : null}
                {tile.extra ? <span className="num ml-1 text-caption1 text-text-muted">{tile.extra}</span> : null}
              </div>
              <InlineSparkline samples={tile.series} color={tile.color} label={`${tile.label}走势`} />
            </div>
          ))}
        </div>
      </PageCard>

      <PageGrid>
        <GridSpan span={6}>
          <PageCard title="体重趋势" action={<Badge dot variant="sleep">健康日志</Badge>} className="h-full">
            <TelemetryChart
              height="standard"
              title="体重趋势"
              yScale
              labels={weight.map((point) => point.day.slice(5))}
              lines={[
                {
                  data: weight.map((point) => point.weight ?? null),
                  colorKey: "chartAltitude",
                  area: true,
                  label: "体重",
                  format: (v) => `${v.toFixed(1)} kg`,
                },
              ]}
              emptyMessage="所选范围内暂无体重记录"
            />
          </PageCard>
        </GridSpan>
        <GridSpan span={6}>
          <SleepAnalysis data={wellness.data} className="h-full" />
        </GridSpan>
      </PageGrid>

      {hasSecondary ? (
        <div className="space-y-3">
          <div className="flex justify-center">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowMoreMetrics((prev) => !prev)}
              aria-expanded={showMoreMetrics}
            >
              <span>更多指标</span>
              {showMoreMetrics ? <ChevronUp className="size-4" aria-hidden="true" /> : <ChevronDown className="size-4" aria-hidden="true" />}
            </Button>
          </div>

          {showMoreMetrics ? (
            <PageGrid>
              {hasSubjectiveData(wellness.data) ? (
                <GridSpan span={6}><Card><SubjectiveRatingsChart data={wellness.data} /></Card></GridSpan>
              ) : null}
              {hasSpo2 ? (
                <GridSpan span={6}><Card><WellnessMetricChart metricKey="spo2" field="spo2" data={wellness.data} color="exercise" /></Card></GridSpan>
              ) : null}
              {hasBp ? (
                <GridSpan span={6}><Card><BloodPressureChart data={wellness.data} /></Card></GridSpan>
              ) : null}
              {hasNutrition ? (
                <GridSpan span={6}><Card><NutritionChart data={wellness.data} /></Card></GridSpan>
              ) : null}
              {hasMenstrual ? (
                <GridSpan span={12}><Card><MenstrualPhaseStrip data={wellness.data} /></Card></GridSpan>
              ) : null}
            </PageGrid>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
