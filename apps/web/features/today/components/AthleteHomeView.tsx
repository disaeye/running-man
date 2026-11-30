"use client";

import { GridSpan, PageGrid } from "@shared/ui/PageGrid";
import { useAthleteHome } from "../hooks/useAthleteHome";
import { AthleteHomeHeader } from "./AthleteHomeHeader";
import { CapabilityPillarsCard } from "./CapabilityPillarsCard";
import { HomeSetupCard } from "./HomeSetupCard";
import { MobileVdotTicker } from "./MobileVdotTicker";
import { PrimaryGoalShoeCard } from "./PrimaryGoalShoeCard";
import { ReadinessPrescriptionCard } from "./ReadinessPrescriptionCard";
import { VdotEquivalenceCard } from "./VdotEquivalenceCard";

/**
 * 「今日 (/)」中国原生双端驾驶舱：
 * - 移动端（< 1024px）：单层顶栏 + 52px 跑力快报 + 「今日状态与训练 Hero」首屏第一顺位
 * - 桌面端（>= 1024px）：7:5 上排（有氧跑力等效 + 今日就绪处方）与 8:4 下排（五维能力 + 主目标/跑鞋）
 */
export function AthleteHomeView() {
  const h = useAthleteHome();

  return (
    <div className="page-stack" data-testid="athlete-home-page">
      <AthleteHomeHeader
        today={h.today}
        name={h.profile?.name}
        grade={h.grade}
        lifetimeKm={h.lifetimeKm}
        primaryGoal={h.primaryGoal}
        connection={h.connection}
        syncing={h.syncing}
        onSync={() => void h.syncAction()}
      />

      <MobileVdotTicker
        vdot={h.vdot}
        thresholdPaceS={h.thresholdPaceS}
        vo2max={h.vo2max}
        vo2maxObservedOn={h.vo2maxObservedOn}
      />

      <PageGrid>
        <GridSpan span={7} className="order-2 lg:order-none">
          <VdotEquivalenceCard
            vdot={h.vdot}
            vdotSeries={h.vdotSeries}
            thresholdPaceS={h.thresholdPaceS}
            vo2max={h.vo2max}
            vo2maxObservedOn={h.vo2maxObservedOn}
            lthr={h.lthr}
            trainingPaces={h.ability?.trainingPaces ?? null}
            equivalenceRows={h.equivalenceRows}
          />
        </GridSpan>
        <GridSpan span={5} className="order-first lg:order-none">
          <ReadinessPrescriptionCard
            today={h.today}
            readiness={h.readiness}
            assessedScore={h.assessedScore}
            decision={h.decision}
            corridors={h.corridors}
            todayEvent={h.todayEvent}
            completedToday={h.completedToday}
            pendingAdjustment={h.pendingAdjustments[0] ?? null}
            onReloadHome={h.reloadHome}
          />
        </GridSpan>
      </PageGrid>

      {!h.loading && !h.hasData ? (
        <HomeSetupCard
          connection={h.connection}
          lastSync={h.lastSync}
          profile={h.profile}
          syncing={h.syncing}
          onSync={() => void h.syncAction()}
        />
      ) : null}

      <PageGrid>
        <GridSpan span={8}>
          <CapabilityPillarsCard pillars={h.pillars} />
        </GridSpan>
        <GridSpan span={4}>
          <PrimaryGoalShoeCard
            today={h.today}
            goal={h.primaryGoal}
            activePlan={h.activePlan}
            predictedTimeS={h.predictedTimeS}
            activeShoe={h.activeShoe}
          />
        </GridSpan>
      </PageGrid>
    </div>
  );
}
