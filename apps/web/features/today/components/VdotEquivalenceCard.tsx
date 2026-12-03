"use client";

import { useState } from "react";
import { Card } from "@shared/ui/Card";
import { SegmentedTabs } from "@shared/ui/SegmentedTabs";
import { TextLink } from "@shared/ui/TextLink";
import { formatPaceFromSeconds } from "@shared/lib/format";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { cn } from "@shared/lib/utils";
import type { TrainingPaces } from "../hooks/useAbility";
import type { DistanceEquivalenceRow } from "../lib/vdot-equivalence";
import { DistancePaceRuler } from "./VdotEquivalenceParts";

type VdotViewMode = "eq" | "zones";

interface VdotEquivalenceCardProps {
  readonly trainingPaces: TrainingPaces | null;
  readonly equivalenceRows: readonly DistanceEquivalenceRow[];
}

const PACE_ZONES = [
  { key: "easy", code: "E 轻松", bar: "bg-fill-recovery/65" },
  { key: "marathon", code: "M 马拉松", bar: "bg-fill-recovery" },
  { key: "threshold", code: "T 乳酸阈", bar: "bg-fill-strain" },
  { key: "interval", code: "I 间歇", bar: "bg-fill-warm/80" },
  { key: "repetition", code: "R 重复", bar: "bg-fill-warm" },
] as const;

export function VdotEquivalenceCard({
  trainingPaces,
  equivalenceRows,
}: VdotEquivalenceCardProps) {
  const [mode, setMode] = useState<VdotViewMode>("eq");

  const paceZones = PACE_ZONES.map((zone) => {
    const range = trainingPaces?.[zone.key];
    const min = range?.min_s_per_km;
    const max = range?.max_s_per_km;
    return { ...zone, range: min != null && max != null && Number.isFinite(min) && Number.isFinite(max) && min > 0 && max >= min ? { min, max } : null };
  });
  const zoneBounds = paceZones.flatMap(({ range }) => range ? [range.min, range.max] : []);
  const zoneLow = Math.min(...zoneBounds);
  const zoneHigh = Math.max(...zoneBounds);
  const zonePosition = (pace: number) => zoneHigh > zoneLow ? 4 + 92 * (pace - zoneLow) / (zoneHigh - zoneLow) : 50;

  return (
    <Card as="section" padding="md" data-testid="home-vdot-card" className="h-full justify-between gap-4">
      <div className="space-y-3.5">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between lg:flex-col lg:items-stretch xl:flex-row xl:items-center">
          <h2 className="text-callout font-semibold tracking-tight text-text-primary">
            耐力等效与配速标尺
          </h2>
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

        {mode === "eq" ? (
          <DistancePaceRuler rows={equivalenceRows} />
        ) : (
          <div className="space-y-2 pt-1" role="list" aria-label="五区训练配速阶梯，配速从左至右变慢">
            {zoneBounds.length > 0 ? <p className="text-right text-caption1 text-text-muted">快 → 慢 · /km</p> : null}
            {paceZones.map((z) => {
              const range = z.range;
              return (
                <div key={z.key} role="listitem" className="grid grid-cols-[4.5rem_minmax(0,1fr)_6.5rem] items-center gap-2">
                  <span className="text-caption1 font-semibold text-text-primary">{z.code}</span>
                  <div className="relative h-2 rounded-full bg-surface-overlay" aria-hidden="true">
                    {range ? range.min === range.max ? (
                      <span className={cn("absolute size-2 -translate-x-1/2 rounded-full", z.bar)} style={{ left: `${zonePosition(range.min)}%` }} />
                    ) : (
                      <span className={cn("absolute inset-y-0 rounded-full", z.bar)} style={{ left: `${zonePosition(range.min)}%`, width: `${zonePosition(range.max) - zonePosition(range.min)}%` }} />
                    ) : null}
                  </div>
                  <span className="num text-right text-caption1 font-semibold text-text-primary">
                    {range
                      ? `${formatPaceFromSeconds(range.min)}–${formatPaceFromSeconds(range.max)}`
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
