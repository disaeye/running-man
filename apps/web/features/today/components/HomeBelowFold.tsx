"use client";

import { GridSpan, PageGrid } from "@shared/ui/PageGrid";
import type { ShoeResponseOutput } from "@shared/api/generated/model/shoeResponse.zod";
import type { Goal } from "@shared/types/goals";
import type { ActivePlan } from "@features/goals/hooks/useActivePlan";
import type { CapabilityPillarItem } from "../lib/capability-pillars";
import { CapabilityPillarsCard } from "./CapabilityPillarsCard";
import { PrimaryGoalShoeCard } from "./PrimaryGoalShoeCard";

export interface HomeBelowFoldProps {
  readonly today: string;
  readonly pillars: readonly CapabilityPillarItem[];
  readonly goal: Goal | null;
  readonly activePlan: ActivePlan | null;
  readonly predictedTimeS: number | null;
  readonly activeShoe: ShoeResponseOutput | null;
}

export function HomeBelowFold({ today, pillars, goal, activePlan, predictedTimeS, activeShoe }: HomeBelowFoldProps) {
  return (
    <PageGrid>
      <GridSpan span={8}>
        <CapabilityPillarsCard pillars={pillars} />
      </GridSpan>
      <GridSpan span={4}>
        <PrimaryGoalShoeCard
          today={today}
          goal={goal}
          activePlan={activePlan}
          predictedTimeS={predictedTimeS}
          activeShoe={activeShoe}
        />
      </GridSpan>
    </PageGrid>
  );
}
