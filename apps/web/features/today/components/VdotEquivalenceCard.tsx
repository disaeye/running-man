"use client";

import { useState } from "react";
import Link from "next/link";
import { Card } from "@shared/ui/Card";
import { Badge } from "@shared/ui/Badge";
import { MetricInlineDisclosure } from "@shared/ui/MetricInlineDisclosure";
import { SegmentedTabs } from "@shared/ui/SegmentedTabs";
import { TextLink } from "@shared/ui/TextLink";
import { formatClock, formatPaceFromSeconds } from "@shared/lib/format";
import { activityDetailUrl } from "@shared/config/training-nav";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { cn } from "@shared/lib/utils";
import type { TrainingPaces } from "../hooks/useAbility";
import type { VdotTrendPoint } from "../hooks/useAthleteHome";
import type { DistanceEquivalenceRow } from "../lib/vdot-equivalence";

type VdotViewMode = "eq" | "zones";

interface VdotEquivalenceCardProps {
  readonly vdot: number | null;
  readonly vdotSeries: readonly VdotTrendPoint[];
  readonly thresholdPaceS: number | null;
  readonly vo2max: number | null;
  readonly vo2maxObservedOn: string | null;
  readonly lthr: number | null;
  readonly trainingPaces: TrainingPaces | null;
  readonly equivalenceRows: readonly DistanceEquivalenceRow[];
}

const PACE_ZONES = [
  { key: "easy", code: "E 轻松跑", bar: "bg-fill-recovery" },
  { key: "marathon", code: "M 马拉松", bar: "bg-fill-recovery" },
  { key: "threshold", code: "T 乳酸阈", bar: "bg-fill-strain" },
  { key: "interval", code: "I 间歇", bar: "bg-fill-warm" },
  { key: "repetition", code: "R 重复速度", bar: "bg-fill-warm" },
] as const;

function formatDeltaShort(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}秒`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem === 0 ? `${m}分` : `${m}分${rem}秒`;
}

function VdotSparkline({ points }: { readonly points: readonly VdotTrendPoint[] }) {
  if (points.length < 2) return null;
  const values = points.map((p) => p.vdot);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(0.5, max - min);
  const coords = points.map((p, i) => {
    const x = (i / (points.length - 1)) * 144 + 8;
    const y = 34 - ((p.vdot - min) / span) * 26;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  return (
    <svg width={160} height={40} viewBox="0 0 160 40" aria-hidden="true" className="block h-8 w-28 shrink-0 sm:h-10 sm:w-40">
      <polyline
        fill="none"
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={coords.join(" ")}
        className="stroke-[var(--color-fill-recovery)]"
      />
    </svg>
  );
}

export function VdotEquivalenceCard({
  vdot,
  vdotSeries,
  thresholdPaceS,
  vo2max,
  vo2maxObservedOn,
  lthr,
  trainingPaces,
  equivalenceRows,
}: VdotEquivalenceCardProps) {
  const [mode, setMode] = useState<VdotViewMode>("eq");
  const deltaVdot =
    vdotSeries.length >= 2 ? vdotSeries[vdotSeries.length - 1]!.vdot - vdotSeries[0]!.vdot : null;

  return (
    <Card as="section" padding="md" data-testid="home-vdot-card" className="h-full justify-between gap-4">
      <div className="space-y-4">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-subheadline font-semibold text-text-primary">
              <span aria-hidden="true" className="h-3.5 w-1 shrink-0 rounded-full bg-fill-recovery" />
              <span>有氧跑力与全距离等效</span>
              <MetricInlineDisclosure termKey="VDOT" />
            </h2>
          </div>
          <SegmentedTabs
            ariaLabel="跑力等效与五区标尺切换"
            options={[
              { value: "eq", label: "耐力等效" },
              { value: "zones", label: "五区标尺" },
            ]}
            value={mode}
            onChange={setMode}
            className="w-full sm:w-auto"
          />
        </div>

        <div className="flex items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-baseline gap-2.5">
              <span className="num text-display-md font-bold tracking-tight text-text-primary">
                {vdot != null ? vdot.toFixed(1) : NO_VALUE}
              </span>
              {deltaVdot != null && Math.abs(deltaVdot) >= 0.1 ? (
                <Badge dot variant={deltaVdot > 0 ? "success" : "warning"}>
                  {deltaVdot > 0 ? `+${deltaVdot.toFixed(1)}` : deltaVdot.toFixed(1)} 较基线
                </Badge>
              ) : (
                <span className="text-caption1 text-text-muted">Daniels 跑力指数</span>
              )}
            </div>
          </div>
          <VdotSparkline points={vdotSeries} />
        </div>

        {/* 移动端收起已由顶部快报卡展示的阈值配速与 VO2max，仅补位展示 LTHR 与观测标注 */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-y border-border-subtle py-2 text-caption1 lg:hidden">
          <span className="inline-flex items-center gap-1 text-text-secondary">
            <span>乳酸阈心率 LTHR</span>
            <MetricInlineDisclosure termKey="LTHR" />
            <span className="num font-semibold text-text-primary">
              {lthr != null ? `${Math.round(lthr)} bpm` : NO_VALUE}
            </span>
          </span>
          {vo2maxObservedOn ? (
            <span className="num text-text-muted">VO2max 观测于 {vo2maxObservedOn.slice(5)}</span>
          ) : null}
        </div>

        <div className="hidden grid-cols-3 gap-2 divide-x divide-border-subtle border-y border-border-subtle py-2.5 lg:grid">
          <div className="min-w-0 pr-2">
            <div className="flex items-center gap-1 text-caption1 text-text-muted">
              <span>阈值配速</span>
              <MetricInlineDisclosure termKey="THRESHOLD_PACE" />
            </div>
            <div className="num mt-0.5 text-callout font-semibold text-text-primary">
              {thresholdPaceS != null ? formatPaceFromSeconds(thresholdPaceS) : NO_VALUE}
              {thresholdPaceS != null ? <span className="ml-0.5 text-caption1 font-normal text-text-muted">/km</span> : null}
            </div>
          </div>
          <div className="min-w-0 px-2">
            <div className="flex items-center gap-1 text-caption1 text-text-muted">
              <span>VO2max</span>
              <MetricInlineDisclosure termKey="VO2MAX" />
            </div>
            <div className="num mt-0.5 text-callout font-semibold text-text-primary">
              {vo2max != null ? vo2max.toFixed(1) : NO_VALUE}
            </div>
            {vo2maxObservedOn ? <div className="num text-caption1 text-text-muted">观测 {vo2maxObservedOn.slice(5)}</div> : null}
          </div>
          <div className="min-w-0 pl-2">
            <div className="flex items-center gap-1 text-caption1 text-text-muted">
              <span>LTHR</span>
              <MetricInlineDisclosure termKey="LTHR" />
            </div>
            <div className="num mt-0.5 text-callout font-semibold text-text-primary">
              {lthr != null ? Math.round(lthr) : NO_VALUE}
              {lthr != null ? <span className="ml-0.5 text-caption1 font-normal text-text-muted">bpm</span> : null}
            </div>
          </div>
        </div>

        {mode === "eq" ? (
          <div className="space-y-1.5" role="table" aria-label="四距离耐力等效对照表">
            <div className="grid grid-cols-[3.5rem_1fr_auto] items-center gap-2 px-2 text-caption1 text-text-muted" role="row">
              <span>距离</span>
              <span>当前等效与配速</span>
              <span className="text-right">个人 PB 对照</span>
            </div>
            <div className="divide-y divide-border-subtle rounded-xl bg-surface-subtle px-2.5">
              {equivalenceRows.map((row) => (
                <div key={row.key} role="row" className="grid min-h-12 grid-cols-[3.5rem_1fr_auto] items-center gap-2 py-2">
                  <div className="text-subheadline font-semibold text-text-primary">{row.label}</div>
                  <div className="min-w-0">
                    <span className="num text-subheadline font-semibold text-text-primary">
                      {row.equivalentTimeS != null ? formatClock(row.equivalentTimeS) : NO_VALUE}
                    </span>
                    {row.equivalentPaceS != null ? (
                      <span className="num ml-1.5 text-caption1 text-text-muted">
                        {formatPaceFromSeconds(row.equivalentPaceS)}/km
                      </span>
                    ) : null}
                  </div>
                  <div className="flex items-center justify-end gap-1.5 text-right">
                    {row.pbFormatted && row.pbActivityId ? (
                      <Link
                        href={activityDetailUrl(row.pbActivityId, "/")}
                        className="focus-ring num inline-flex min-h-11 min-w-11 items-center justify-end gap-1.5 rounded-md px-1 text-caption1 font-medium text-accent-strong hover:underline"
                      >
                        <span>{row.pbFormatted}</span>
                        {row.deltaS != null ? (
                          <span
                            className={cn(
                              "rounded-full px-1.5 py-0.5 font-sans text-caption1",
                              row.deltaS > 0
                                ? "bg-tint-recovery text-domain-recovery"
                                : "bg-surface-overlay text-text-secondary",
                            )}
                          >
                            {row.deltaS > 0
                              ? `有望快${formatDeltaShort(row.deltaS)}`
                              : row.deltaS === 0
                                ? "持平 PB"
                                : `PB快${formatDeltaShort(-row.deltaS)}`}
                          </span>
                        ) : null}
                      </Link>
                    ) : (
                      <span className="text-caption1 text-text-muted">{NO_VALUE}</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-2 rounded-xl bg-surface-subtle p-3">
            {PACE_ZONES.map((z) => {
              const range = trainingPaces ? trainingPaces[z.key] : null;
              return (
                <div key={z.key} className="flex items-center justify-between gap-3 py-1">
                  <div className="flex items-center gap-2">
                    <span aria-hidden="true" className={cn("h-3.5 w-1.5 shrink-0 rounded-full", z.bar)} />
                    <span className="text-subheadline font-medium text-text-primary">{z.code}</span>
                  </div>
                  <span className="num text-subheadline font-semibold text-text-primary">
                    {range
                      ? `${formatPaceFromSeconds(range.min_s_per_km)}–${formatPaceFromSeconds(range.max_s_per_km)}/km`
                      : NO_VALUE}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2.5 text-caption1 text-text-muted">
        <span>依据个人实测阈值推算 · 无虚构均值对标</span>
        <TextLink href="/me" arrow>调整生理阈值</TextLink>
      </div>
    </Card>
  );
}
