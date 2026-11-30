"use client";

import { PageGrid, GridSpan } from "@shared/ui/PageGrid";
import type { CalendarEventDTO } from "@features/calendar/components/types";
import type { CoachReadiness, CoachRecommendation } from "@features/today/hooks/useCoachContext";
import type { ActivitySummary } from "@shared/types/activity";
import { TodaySessionCard } from "./TodaySessionCard";
import { TodayReadinessCard } from "./TodayReadinessCard";

interface HomeDecisionCockpitProps {
  readonly todayKey: string;
  readonly goal: { readonly name: string; readonly targetDate: string | null } | null;
  readonly decision: CoachRecommendation | null;
  readonly todayEvent: CalendarEventDTO | null;
  readonly completedToday: ActivitySummary | null;
  readonly readiness: CoachReadiness | null;
  readonly score: number | null;
  readonly latestPmc: { readonly tsb: number; readonly acwr: number | null } | null;
  readonly soreness: number | null;
  readonly onSorenessUpdated: () => void;
  readonly onOpenTodaySheet: (mode?: "review" | "log" | "plan") => void;
}

export function HomeDecisionCockpit({
  todayKey,
  goal,
  decision,
  todayEvent,
  completedToday,
  readiness,
  score,
  latestPmc,
  soreness,
  onSorenessUpdated,
  onOpenTodaySheet,
}: HomeDecisionCockpitProps) {
  return (
    <section aria-label="今日训练决策" data-testid="home-dashboard">
      <PageGrid>
        <GridSpan span={7}>
          <TodaySessionCard
            todayKey={todayKey}
            goal={goal}
            decision={decision}
            todayEvent={todayEvent}
            completedToday={completedToday}
            onOpenTodaySheet={onOpenTodaySheet}
          />
        </GridSpan>
        <GridSpan span={5}>
          <TodayReadinessCard
            todayKey={todayKey}
            readiness={readiness}
            score={score}
            latestPmc={latestPmc}
            soreness={soreness}
            onSorenessUpdated={onSorenessUpdated}
          />
        </GridSpan>
      </PageGrid>
    </section>
  );
}
