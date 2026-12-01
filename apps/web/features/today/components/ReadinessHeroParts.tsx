"use client";

import { formatPaceFromSeconds } from "@shared/lib/format";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { cn } from "@shared/lib/utils";
import type { TermKey } from "@shared/config/terms";
import { MetricInlineDisclosure } from "@shared/ui/MetricInlineDisclosure";
import type { BaselineCorridorItem } from "../lib/athlete-corridors";

const CORRIDOR_TERM: Record<BaselineCorridorItem["key"], TermKey> = {
  hrv: "HRV",
  rhr: "RHR",
  tsb: "TSB",
  acwr: "ACWR",
};

interface HeroFitnessStripProps {
  readonly vdot: number | null;
  readonly thresholdPaceS: number | null;
  readonly vo2max: number | null;
}

/**
 * 移动端嵌入暗色英雄卡顶部的跑力速览带（< 1024px）：
 * 把核心能力读数收进同一视觉焦点，避免首页顶部堆叠多余浅色小卡片。
 */
export function HeroFitnessStrip({
  vdot,
  thresholdPaceS,
  vo2max,
}: HeroFitnessStripProps) {
  return (
    <div
      aria-label="当前跑力快报"
      className="grid grid-cols-3 divide-x divide-border-dark rounded-xl border border-border-dark bg-surface-dark-soft/75 py-2 lg:hidden"
    >
      <div className="min-w-0 px-2 text-center">
        <div className="flex items-center justify-center gap-0.5 text-caption1 text-on-dark-soft">
          <span>跑力 VDOT</span>
          <MetricInlineDisclosure termKey="VDOT" />
        </div>
        <div className="num mt-0.5 text-subheadline font-semibold text-on-dark">
          {vdot != null ? vdot.toFixed(1) : NO_VALUE}
        </div>
      </div>

      <div className="min-w-0 px-2 text-center">
        <div className="flex items-center justify-center gap-0.5 text-caption1 text-on-dark-soft">
          <span>阈值配速</span>
          <MetricInlineDisclosure termKey="THRESHOLD_PACE" />
        </div>
        <div className="num mt-0.5 text-subheadline font-semibold text-on-dark">
          {thresholdPaceS != null ? formatPaceFromSeconds(thresholdPaceS) : NO_VALUE}
          {thresholdPaceS != null ? (
            <span className="ml-0.5 text-caption1 font-normal text-on-dark-soft">/km</span>
          ) : null}
        </div>
      </div>

      <div className="min-w-0 px-2 text-center">
        <div className="flex items-center justify-center gap-0.5 text-caption1 text-on-dark-soft">
          <span>VO2max</span>
          <MetricInlineDisclosure termKey="VO2MAX" align="right" />
        </div>
        <div className="num mt-0.5 text-subheadline font-semibold text-on-dark">
          {vo2max != null ? vo2max.toFixed(1) : NO_VALUE}
        </div>
      </div>
    </div>
  );
}

/**
 * 深曜雾紫焦点英雄卡内的 2×2 个人 90 天基线走廊格子。
 */
export function HeroCorridorGrid({ corridors }: { readonly corridors: readonly BaselineCorridorItem[] }) {
  return (
    <div data-testid="home-readings" className="grid grid-cols-2 gap-2.5">
      {corridors.map((c) => {
        const isWarn = c.status === "warn";
        const isMissing = c.status === "missing";
        return (
          <div
            key={c.key}
            data-corridor={c.key}
            className={cn(
              "space-y-1.5 rounded-xl border p-2.5 sm:p-3",
              isWarn
                ? "border-domain-warm/35 bg-tint-warm"
                : "border-border-dark/60 bg-surface-dark-elevated/90",
            )}
          >
            <div className="flex items-center justify-between gap-1 text-caption1">
              <span className="inline-flex items-center gap-0.5 text-on-dark-soft">
                <span>{c.label}</span>
                <MetricInlineDisclosure termKey={CORRIDOR_TERM[c.key]} />
              </span>
              {isWarn ? <span className="font-medium text-domain-warm">关注</span> : null}
            </div>
            <div className="num text-title3 font-semibold text-on-dark sm:text-title2">
              {c.valueText}
              {!isMissing && c.unit ? (
                <span className="ml-1 text-caption1 font-normal text-on-dark-soft">{c.unit}</span>
              ) : null}
            </div>
            <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-surface-dark-soft" aria-hidden="true">
              {c.bandStartPct != null && c.bandWidthPct != null ? (
                <span
                  style={{ left: `${c.bandStartPct}%`, width: `${c.bandWidthPct}%` }}
                  className={cn("absolute inset-y-0 rounded-full", isWarn ? "bg-band-warm" : "bg-band-recovery")}
                />
              ) : null}
              {c.markerPct != null ? (
                <span
                  style={{ left: `calc(${c.markerPct}% - 4px)` }}
                  className={cn(
                    "absolute top-0 size-1.5 rounded-full ring-2 ring-surface-dark-elevated",
                    isWarn ? "bg-fill-warm" : "bg-fill-recovery",
                  )}
                />
              ) : null}
            </div>
            <div className="text-caption1 text-on-dark-soft">{c.rangeLabel}</div>
          </div>
        );
      })}
    </div>
  );
}
