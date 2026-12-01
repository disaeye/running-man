"use client";

import { useState } from "react";
import { Card } from "@shared/ui/Card";
import { Badge } from "@shared/ui/Badge";
import { MetricInlineDisclosure } from "@shared/ui/MetricInlineDisclosure";
import { SegmentedTabs } from "@shared/ui/SegmentedTabs";
import { TextLink } from "@shared/ui/TextLink";
import { formatClock, formatPaceFromSeconds } from "@shared/lib/format";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { cn } from "@shared/lib/utils";
import type { TrainingPaces } from "../hooks/useAbility";
import type { VdotTrendPoint } from "../hooks/useAthleteHome";
import type { DistanceEquivalenceRow } from "../lib/vdot-equivalence";
import { PbCell, VdotSparkline } from "./VdotEquivalenceParts";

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
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between lg:flex-col lg:items-stretch xl:flex-row xl:items-center">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-subheadline font-semibold text-text-primary">
              <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-fill-recovery" />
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
              ) : null}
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
              <span>等效 · 配速</span>
              <span className="text-right">个人 PB</span>
            </div>
            <div className="divide-y divide-border-subtle rounded-xl bg-surface-subtle px-2.5">
              {equivalenceRows.map((row) => (
                <div key={row.key} role="row" className="grid min-h-12 grid-cols-[3.5rem_1fr_auto] items-center gap-2 py-2">
                  <div className="text-subheadline font-semibold text-text-primary">{row.label}</div>
                  <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
                    <span className="num whitespace-nowrap text-subheadline font-semibold text-text-primary">
                      {row.equivalentTimeS != null ? formatClock(row.equivalentTimeS) : NO_VALUE}
                    </span>
                    {row.equivalentPaceS != null ? (
                      <span className="num whitespace-nowrap text-caption1 text-text-muted">
                        {formatPaceFromSeconds(row.equivalentPaceS)}/km
                      </span>
                    ) : null}
                  </div>
                  <div className="flex items-center justify-end gap-1.5 text-right">
                    <PbCell row={row} />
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

      <div className="flex items-center justify-end border-t border-border-subtle pt-2.5 text-caption1 text-text-muted">
        <TextLink href="/me" arrow>调整生理阈值</TextLink>
      </div>
    </Card>
  );
}
