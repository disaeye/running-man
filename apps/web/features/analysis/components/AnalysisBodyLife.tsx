"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { Card, PageCard } from "@shared/ui/Card";
import { PageGrid, GridSpan } from "@shared/ui/PageGrid";
import { StatStrip, type StatItem } from "@shared/ui/StatStrip";
import { Button } from "@shared/ui/button";
import { Badge } from "@shared/ui/Badge";
import { TelemetryChart } from "@shared/ui/TelemetryChart";
import { useWellness } from "@features/health/hooks/useWellness";
import { SleepAnalysis } from "@features/health/components/SleepAnalysis";
import { BloodPressureChart } from "@features/health/components/BloodPressureChart";
import { NutritionChart } from "@features/health/components/NutritionChart";
import { SubjectiveRatingsChart, hasSubjectiveData } from "@features/health/components/SubjectiveRatingsChart";
import { MenstrualPhaseStrip } from "@features/health/components/MenstrualPhaseStrip";
import { WellnessMetricChart } from "@features/health/components/WellnessMetricChart";

export function AnalysisBodyLife({ from, to }: { from: string; to: string }) {
  const wellness = useWellness(from, to);
  const [showMoreMetrics, setShowMoreMetrics] = useState(false);

  const sorted = [...wellness.data].sort((a, b) => a.day.localeCompare(b.day));
  const latestHrv = [...sorted].reverse().find((p) => p.hrv != null)?.hrv ?? null;
  const latestRhr = [...sorted].reverse().find((p) => p.resting_hr != null)?.resting_hr ?? null;
  const sleepValues = sorted.map((p) => p.sleep_secs).filter((v): v is number => v != null && v > 0);
  const avgSleepH = sleepValues.length > 0 ? sleepValues.reduce((s, v) => s + v, 0) / sleepValues.length / 3600 : null;
  const weight = sorted.filter((point) => point.weight != null);
  const latestWeight = weight.at(-1)?.weight ?? null;
  const bodyFat = sorted.filter((point) => point.body_fat_pct != null).at(-1)?.body_fat_pct ?? null;

  const summaryItems: readonly StatItem[] = [
    { key: "hrv", label: "最新 HRV", tone: "recovery", value: latestHrv != null ? String(Math.round(latestHrv)) : null, unit: "ms", termKey: "HRV" },
    { key: "rhr", label: "静息心率", tone: "warm", value: latestRhr != null ? String(Math.round(latestRhr)) : null, unit: "bpm", termKey: "RHR" },
    { key: "sleep", label: "平均睡眠", tone: "sleep", value: avgSleepH != null ? avgSleepH.toFixed(1) : null, unit: "h" },
    {
      key: "weight",
      label: "最新体重",
      tone: "strain",
      value: latestWeight != null ? latestWeight.toFixed(1) : null,
      unit: "kg",
      delta: bodyFat != null ? `体脂率 ${bodyFat.toFixed(1)}%` : null,
    },
  ];

  const hasSpo2 = wellness.data.some((p) => p.spo2 != null);
  const hasBp = wellness.data.some((p) => p.systolic_bp != null || p.diastolic_bp != null);
  const hasNutrition = wellness.data.some((p) => p.kcal_consumed != null);
  const hasMenstrual = wellness.data.some((p) => p.menstrual_phase != null);
  const hasSecondary = hasSpo2 || hasBp || hasNutrition || hasMenstrual || hasSubjectiveData(wellness.data);

  return (
    <div className="space-y-4" data-testid="analysis-body">
      <Card padding="none">
        <div className="flex items-center gap-2 border-b border-border-subtle px-5 py-3.5 text-subheadline font-semibold text-text-primary">
          <span aria-hidden="true" className="h-3.5 w-1 shrink-0 rounded-full bg-fill-sleep" />
          <span>恢复与身体基线摘要</span>
        </div>
        <div className="p-4 sm:p-5">
          <StatStrip items={summaryItems} columns={4} bordered={false} />
        </div>
      </Card>

      <PageGrid>
        <GridSpan span={6}>
          <PageCard title="体重趋势" indicatorTone="strain" subtitle="每日晨起称重记录" action={<Badge dot variant="sleep">健康日志</Badge>} className="h-full">
            <TelemetryChart
              height={230}
              yScale
              labels={weight.map((point) => point.day.slice(5))}
              provenance={`数据来源：健康日志 · ${from} 至 ${to}`}
              lines={[
                {
                  data: weight.map((point) => point.weight ?? null),
                  colorKey: "weight",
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
              <span>更多已记录生理与主观指标</span>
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
