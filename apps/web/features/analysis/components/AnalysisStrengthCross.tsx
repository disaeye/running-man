"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { ArrowUpRight, Dumbbell } from "lucide-react";
import { apiFetch } from "@shared/lib/api";
import { Card, PageCard } from "@shared/ui/Card";
import { PageGrid, GridSpan } from "@shared/ui/PageGrid";
import { StatStrip, type StatItem } from "@shared/ui/StatStrip";
import { Button } from "@shared/ui/button";
import { Badge } from "@shared/ui/Badge";
import { TelemetryChart } from "@shared/ui/TelemetryChart";
import { strengthLogUrl } from "@shared/config/training-nav";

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
  readonly date: string;
  readonly name: string | null;
  readonly duration_s: number | null;
  readonly rpe: number | null;
  readonly exercise_count: number;
  readonly set_count: number;
}

function windowDaysBetween(from: string, to: string): number {
  if (!from || !to) return 28;
  const diff = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  return Math.max(7, Math.min(365, diff || 28));
}

export function AnalysisStrengthCross({ from, to }: { readonly from: string; readonly to: string }) {
  const days = windowDaysBetween(from, to);
  const analytics = useSWR<KineticChainAnalyticsDTO>(
    from && to ? `/strength/analytics/kinetic-chains?days=${days}` : null,
    { fetcher: (url: string) => apiFetch<KineticChainAnalyticsDTO>(url) },
  );
  const workouts = useSWR<StrengthWorkoutRow[]>(
    from && to ? `/strength/workouts?from_date=${from}&to_date=${to}` : null,
    { fetcher: (url: string) => apiFetch<StrengthWorkoutRow[]>(url) },
  );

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
    { key: "sessions", label: "力量课程", tone: "warm", value: String(workouts.data?.length ?? 0), unit: "次" },
    { key: "sets", label: "有效总组数", tone: "strain", value: String(analytics.data?.total_hard_sets ?? 0), unit: "组" },
    { key: "vol", label: "累计总容量", tone: "recovery", value: String(Math.round(analytics.data?.total_volume_kg ?? 0)), unit: "kg" },
    { key: "chains", label: "覆盖动力链", tone: "sleep", value: chains.length > 0 ? `${activeChains}/${chains.length}` : null },
  ];

  return (
    <div className="space-y-4" data-testid="analysis-strength">
      <Card padding="none">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-5 py-3.5">
          <div className="flex items-center gap-2 text-subheadline font-semibold text-text-primary">
            <span aria-hidden="true" className="h-3.5 w-1 shrink-0 rounded-full bg-fill-warm" />
            <span>近 {days} 天跑者力量概览</span>
          </div>
          <Button asChild size="sm" variant="default">
            <Link href={strengthLogUrl(null, null, "/analysis?tab=strength")}>
              <Dumbbell className="size-3.5" aria-hidden="true" />
              记录力量
            </Link>
          </Button>
        </div>
        <div className="p-4 sm:p-5">
          <StatStrip items={summaryItems} columns={4} bordered={false} />
        </div>
      </Card>

      <PageGrid>
        <GridSpan span={6}>
          <PageCard title="跑者五大动力链有效组数" indicatorTone="recovery" subtitle="各动力链已完成组数 vs 周建议目标" className="h-full" testId="kinetic-chain-matrix">
            {chains.length > 0 ? (
              <div className="space-y-3">
                {chains.map((chain) => {
                  const target = Math.max(1, chain.target_sets || 6);
                  const pct = Math.min(100, Math.round((chain.hard_sets / target) * 100));
                  const fillColor =
                    chain.hard_sets >= target
                      ? "bg-fill-recovery"
                      : chain.hard_sets > 0
                        ? "bg-fill-strain"
                        : "bg-fill-warm/50";
                  const dotColor =
                    chain.hard_sets >= target
                      ? "bg-fill-recovery"
                      : chain.hard_sets > 0
                        ? "bg-fill-strain"
                        : "bg-fill-warm";
                  return (
                    <div key={chain.key} className="space-y-1">
                      <div className="flex items-center justify-between text-caption1">
                        <span className="inline-flex items-center gap-1.5 font-medium text-text-primary">
                          <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${dotColor}`} />
                          <span>{chain.label}</span>
                        </span>
                        <span className={`num ${chain.hard_sets === 0 ? "text-warning" : "text-text-secondary"}`}>
                          {chain.hard_sets} / {target} 组
                        </span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface-overlay">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${fillColor}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="h-36 animate-pulse rounded-xl bg-surface-overlay" />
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
                  height={200}
                  yScale
                  labels={activeExercise.points.map((p) => p.date.slice(5))}
                  provenance={`近 ${days} 天力量记录 · ${activeExercise.name_cn}`}
                  lines={[
                    {
                      data: seriesData,
                      colorKey: "accent",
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
                该周期尚无力量动作组数记录，可在力量工作台套用跑者模板开始。
              </p>
            )}
          </PageCard>
        </GridSpan>
      </PageGrid>

      <PageCard title="近期力量课">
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
                    {w.date} · {w.exercise_count} 动作 · {w.set_count} 组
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
          <p className="py-6 text-center text-subheadline text-text-muted">该时间窗内无力量课程。</p>
        )}
      </PageCard>
    </div>
  );
}
