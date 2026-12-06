"use client";

import { EmptyState } from "@shared/ui/EmptyState";
import { useMemo, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { ArrowUpRight, Dumbbell } from "lucide-react";
import { apiFetch } from "@shared/lib/api";
import { PageCard } from "@shared/ui/Card";
import { PageGrid, GridSpan } from "@shared/ui/PageGrid";
import { StatStrip, type StatItem } from "@shared/ui/StatStrip";
import { Button } from "@shared/ui/button";
import { Badge } from "@shared/ui/Badge";
import { TelemetryChart } from "@shared/ui/TelemetryChart";
import { strengthLogUrl } from "@shared/config/training-nav";
import { activityLocalDay, useAthleteTimezoneState } from "@shared/lib/training-day";
import { KineticChainSilhouette } from "./KineticChainSilhouette";

interface ChainMetricDTO {
  readonly key: string;
  readonly label: string;
  readonly hard_sets: number;
  readonly target_sets: number;
  readonly volume_kg: number;
}

interface ExercisePointDTO {
  readonly date: string;
  readonly best_1rm_kg: number | null;
  readonly max_weight_kg: number | null;
  readonly max_duration_s: number | null;
  readonly sets: number;
}

interface ExerciseSeriesDTO {
  readonly exercise_id: number;
  readonly name_cn: string;
  readonly metric_mode: string;
  readonly runner_chain: string | null;
  readonly points: readonly ExercisePointDTO[];
}

interface KineticChainAnalyticsDTO {
  readonly window_days: number;
  readonly total_hard_sets: number;
  readonly total_volume_kg: number;
  readonly chains: readonly ChainMetricDTO[];
  readonly exercises: readonly ExerciseSeriesDTO[];
}

interface StrengthWorkoutRow {
  readonly activity_id: string;
  readonly start_time: string;
  readonly name: string | null;
  readonly duration_s: number | null;
  readonly exercise_count: number;
  readonly set_count: number;
}

export function AnalysisStrengthCross({ from, to }: { readonly from: string; readonly to: string }) {
  const range = from && to && from <= to ? new URLSearchParams({ from_date: from, to_date: to }) : null;
  const analytics = useSWR<KineticChainAnalyticsDTO>(
    range ? `/strength/analytics/kinetic-chains?${range}` : null,
    { fetcher: (url: string) => apiFetch<KineticChainAnalyticsDTO>(url) },
  );
  const workouts = useSWR<StrengthWorkoutRow[]>(
    range ? `/strength/workouts?${range}` : null,
    { fetcher: (url: string) => apiFetch<StrengthWorkoutRow[]>(url) },
  );

  const { timezone } = useAthleteTimezoneState();
  const exercises = useMemo(() => analytics.data?.exercises ?? [], [analytics.data]);
  const [selectedExId, setSelectedExId] = useState<number | null>(null);
  const activeExercise = useMemo(
    () => exercises.find((e) => e.exercise_id === selectedExId) ?? exercises[0] ?? null,
    [exercises, selectedExId],
  );

  const chains = analytics.data?.chains ?? [];
  const activeChains = chains.filter((c) => c.hard_sets > 0).length;
  const isDuration = activeExercise?.metric_mode === "duration";
  const seriesData = (activeExercise?.points ?? []).map((p) =>
    isDuration ? p.max_duration_s : (p.best_1rm_kg ?? p.max_weight_kg),
  );

  const summaryItems: readonly StatItem[] = [
    { key: "sessions", label: "力量课程", tone: "warm", value: workouts.data ? String(workouts.data.length) : null, unit: "次" },
    { key: "sets", label: "有效总组数", tone: "strain", value: analytics.data ? String(analytics.data.total_hard_sets) : null, unit: "组" },
    { key: "vol", label: "累计总容量", tone: "recovery", value: analytics.data ? String(Math.round(analytics.data.total_volume_kg)) : null, unit: "kg" },
    { key: "chains", label: "覆盖动力链", tone: "sleep", value: chains.length > 0 ? `${activeChains}/${chains.length}` : null },
  ];

  return (
    <div className="space-y-4" data-testid="analysis-strength">
      <PageCard
        title="力量概览"
        subtitle={range ? `${from} – ${to}` : undefined}
        action={
          <Button asChild size="sm" variant="default" className="rounded-full">
            <Link href={strengthLogUrl(null, null, "/analysis?tab=strength")}>
              <Dumbbell className="size-3.5" aria-hidden="true" />
              记录力量
            </Link>
          </Button>
        }
      >
        <StatStrip items={summaryItems} columns={4} bordered={false} />
      </PageCard>

      <PageGrid>
        <GridSpan span={6}>
          <PageCard title="跑者五大动力链" className="h-full" testId="kinetic-chain-matrix">
            {chains.length > 0 ? <KineticChainSilhouette chains={chains} /> : (
              <p className="py-6 text-center text-subheadline text-text-muted" role="status">
                {analytics.error ? "暂时无法读取动力链" : analytics.isLoading ? "正在读取动力链" : "暂无动力链记录"}
              </p>
            )}
          </PageCard>
        </GridSpan>

        <GridSpan span={6}>
          <PageCard title="核心动作进阶趋势" indicatorTone="strain" className="h-full">
            {exercises.length > 0 && activeExercise ? (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  {exercises.map((ex) => {
                    const selected = ex.exercise_id === activeExercise.exercise_id;
                    return (
                      <button
                        key={ex.exercise_id}
                        type="button"
                        onClick={() => setSelectedExId(ex.exercise_id)}
                        aria-pressed={selected}
                        className={`tactile focus-ring min-h-10 rounded-lg border px-3 text-caption1 font-medium transition-colors ${
                          selected
                            ? "border-primary/40 bg-primary/10 text-accent-strong"
                            : "border-border-subtle bg-surface-overlay text-text-secondary hover:bg-surface-active hover:text-text-primary"
                        }`}
                      >
                        {ex.name_cn}
                      </button>
                    );
                  })}
                </div>
                <TelemetryChart
                  height="standard"
                  title={`${activeExercise.name_cn} 力量趋势`}
                  yScale
                  labels={activeExercise.points.map((p) => p.date.slice(5))}
                  provenance={`${from} – ${to} · ${activeExercise.name_cn}`}
                  lines={[
                    {
                      data: seriesData,
                      colorKey: "series1",
                      area: true,
                      label: isDuration ? "单组最佳时长" : "预估 1RM / 负重",
                      format: (v) => (isDuration ? `${Math.round(v)}s` : `${v.toFixed(1)} kg`),
                    },
                  ]}
                  emptyMessage="该动作暂无有效进步点"
                />
              </div>
            ) : (
              <p className="py-8 text-center text-subheadline text-text-muted">
                暂无力量动作记录
              </p>
            )}
          </PageCard>
        </GridSpan>
      </PageGrid>

      <PageCard title="区间力量课">
        {workouts.data?.length ? (
          <div className="divide-y divide-border-subtle">
            {workouts.data.slice(0, 6).map((w) => (
              <Link
                key={w.activity_id}
                href={strengthLogUrl(null, w.activity_id, "/analysis?tab=strength")}
                className="flex min-h-11 items-center justify-between gap-2 py-2.5 text-subheadline transition-colors hover:text-accent-strong"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-text-primary">{w.name || "力量训练"}</div>
                  <div className="num text-caption1 text-text-muted">
                    {activityLocalDay(w.start_time, timezone)} · {w.exercise_count} 动作 · {w.set_count} 组
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {w.exercise_count === 0 ? <Badge variant="warning">待补动作</Badge> : null}
                  <ArrowUpRight className="size-4 text-text-muted" aria-hidden="true" />
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <EmptyState variant="inline" title="暂无力量课程" />
        )}
      </PageCard>
    </div>
  );
}
