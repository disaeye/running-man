"use client";

import { useState } from "react";
import { Card } from "@shared/ui/Card";
import { MetricInlineDisclosure } from "@shared/ui/MetricInlineDisclosure";
import { SegmentedTabs } from "@shared/ui/SegmentedTabs";
import { TextLink } from "@shared/ui/TextLink";
import type { TrainingPaces } from "../hooks/useAbility";
import type { DistanceEquivalenceRow } from "../lib/vdot-equivalence";
import { equivalenceTakeaway } from "../lib/pace-ruler";
import { DistanceGapList } from "./VdotEquivalenceParts";
import { PaceZoneRuler } from "./VdotPaceZones";

type VdotViewMode = "eq" | "zones";

interface VdotEquivalenceCardProps {
  readonly trainingPaces: TrainingPaces | null;
  readonly equivalenceRows: readonly DistanceEquivalenceRow[];
}

const VIEW_OPTIONS = [
  { value: "eq", label: "耐力等效" },
  { value: "zones", label: "五区标尺" },
] as const;

/**
 * 「今日」右栏：当前跑力折算出的两件事——四个距离的等效成绩（与 PB 的差距），
 * 以及五个训练强度区间的配速。两张图共用同一条「快 → 慢」的配速语言。
 */
export function VdotEquivalenceCard({
  trainingPaces,
  equivalenceRows,
}: VdotEquivalenceCardProps) {
  const [mode, setMode] = useState<VdotViewMode>("eq");

  return (
    <Card as="section" padding="md" data-testid="home-vdot-card" className="h-full justify-between gap-4">
      <div className="space-y-3.5">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between lg:flex-col lg:items-stretch xl:flex-row xl:items-center">
          <h2 className="text-callout font-semibold tracking-tight text-text-primary">
            耐力等效与配速标尺
          </h2>
          <SegmentedTabs
            ariaLabel="跑力等效与五区标尺切换"
            options={[...VIEW_OPTIONS]}
            value={mode}
            onChange={setMode}
            className="w-full sm:w-auto"
          />
        </div>

        {mode === "eq" ? (
          <>
            <div className="flex items-start gap-1">
              <p className="min-w-0 flex-1 text-caption1 leading-relaxed text-text-secondary">
                {equivalenceTakeaway(equivalenceRows)}
              </p>
              <MetricInlineDisclosure
                label="等效成绩"
                align="right"
                explanation={{
                  summary: "按你当前的跑力 VDOT 折算，在该距离上能跑出的成绩。",
                  reference: "模型推算值，不是实测成绩",
                  note: "条形从中线伸向 PB：向左表示 PB 更快，向右表示更慢；越长差得越多。",
                }}
              />
            </div>
            <DistanceGapList rows={equivalenceRows} />
          </>
        ) : (
          <>
            <p className="text-caption1 leading-relaxed text-text-secondary">
              按当前跑力折算的五个训练强度配速，越靠左越快。
            </p>
            <PaceZoneRuler trainingPaces={trainingPaces} />
          </>
        )}
      </div>

      <div className="flex items-center justify-end border-t border-border-subtle pt-2.5 text-caption1 text-text-muted">
        <TextLink href="/settings?section=physiology#thresholds" arrow>调整生理阈值</TextLink>
      </div>
    </Card>
  );
}
