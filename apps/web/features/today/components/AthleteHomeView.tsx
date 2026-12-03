"use client";

import { GridSpan, PageGrid } from "@shared/ui/PageGrid";
import { useAthleteHome } from "../hooks/useAthleteHome";
import { AthleteHomeHeader } from "./AthleteHomeHeader";
import { CapabilityPillarsCard } from "./CapabilityPillarsCard";
import { HomeSetupCard } from "./HomeSetupCard";
import { PrimaryGoalShoeCard } from "./PrimaryGoalShoeCard";
import { ReadinessPrescriptionCard } from "./ReadinessPrescriptionCard";
import { VdotEquivalenceCard } from "./VdotEquivalenceCard";

/**
 * 「今日 (/)」中国原生双端驾驶舱：
 * - 移动端（< 1024px）：单层顶栏 + 雾紫焦点「今日状态与训练 Hero」（内嵌跑力快报、240° 弧仪、2×2 基线与主行动按钮）首屏直达
 * - 桌面端（>= 1024px）：7:5 上排（雾紫焦点 Hero 居左领衔 + 右侧 VDOT 四距离等效）与 8:4 下排（五维能力 + 主目标/跑鞋）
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

      <PageGrid>
        <GridSpan span={7}>
          <ReadinessPrescriptionCard
            today={h.today}
            readiness={h.readiness}
            assessedScore={h.assessedScore}
            decision={h.decision}
            corridors={h.corridors}
            todayEvent={h.todayEvent}
            completedToday={h.completedToday}
            pendingAdjustment={h.pendingAdjustments[0] ?? null}
            vdot={h.vdot}
            vdotSeries={h.vdotSeries}
            thresholdPaceS={h.thresholdPaceS}
            lthr={h.lthr}
            vo2max={h.vo2max}
            vo2maxObservedOn={h.vo2maxObservedOn}
            grade={h.grade}
            onReloadHome={h.reloadHome}
          />
        </GridSpan>
        <GridSpan span={5}>
          <VdotEquivalenceCard
            trainingPaces={h.ability?.trainingPaces ?? null}
            equivalenceRows={h.equivalenceRows}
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
