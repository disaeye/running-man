"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Card } from "@shared/ui/Card";
import { Button } from "@shared/ui/button";
import { GridSpan, PageGrid } from "@shared/ui/PageGrid";
import { Skeleton } from "@shared/ui/Skeleton";
import { useAthleteHome } from "../hooks/useAthleteHome";
import { AthleteHomeHeader } from "./AthleteHomeHeader";
import { HomeInsightsRow } from "./HomeInsightsRow";
import { HomeScenarioHero } from "./HomeScenarioHero";

const ReadinessPrescriptionCard = dynamic(
  () => import("./ReadinessPrescriptionCard").then((m) => m.ReadinessPrescriptionCard),
  { ssr: false, loading: () => <Skeleton variant="rectangular" height={340} className="w-full rounded-2xl" /> },
);

const HomeSetupCard = dynamic(
  () => import("./HomeSetupCard").then((m) => m.HomeSetupCard),
  { ssr: false, loading: () => null },
);

/**
 * 「今日 (/)」能力驱动的渐进式首页：
 * - 无数据时仅展示引导卡片，不渲染空图表或占位符
 * - 场景 2/3/4（陈旧 / 仅跑步记录 / 跑步+健康自训）使用轻量场景 Hero
 * - 场景 5（使用系统训练计划）完整展示训练处方与就绪度驾驶舱
 * - 下排固定呈现 28 天强度结构与跑力状态简报（跑鞋接近寿命时附带轻提醒）
 */
export function AthleteHomeView() {
  const h = useAthleteHome();
  const [slowDayKey, setSlowDayKey] = useState<string | null>(null);

  useEffect(() => {
    if (!h.loading) return;
    const timer = window.setTimeout(() => setSlowDayKey(h.today), 2500);
    return () => window.clearTimeout(timer);
  }, [h.loading, h.today]);

  const slowLoading = h.loading && slowDayKey === h.today;

  return (
    <div className="page-stack" data-testid="athlete-home-page">
      <AthleteHomeHeader
        today={h.today}
        primaryGoal={h.primaryGoal}
        connection={h.connection}
        syncing={h.syncing}
        onSync={() => void h.syncAction()}
      />

      {h.loading ? (
        <div className="space-y-4" aria-busy="true" data-testid="home-loading-skeleton">
          <Card padding="lg" className="space-y-3">
            <Skeleton variant="rectangular" height={24} className="w-28 rounded-full" />
            <Skeleton variant="rectangular" height={32} className="w-3/4 rounded-lg" />
            <Skeleton variant="rectangular" height={20} className="w-2/3 rounded-lg" />
            <div className="grid grid-cols-2 gap-2.5 pt-2 sm:grid-cols-4">
              <Skeleton variant="rectangular" height={58} className="w-full rounded-xl" />
              <Skeleton variant="rectangular" height={58} className="w-full rounded-xl" />
              <Skeleton variant="rectangular" height={58} className="w-full rounded-xl" />
              <Skeleton variant="rectangular" height={58} className="w-full rounded-xl" />
            </div>
            {slowLoading ? (
              <p className="pt-1 text-caption1 text-text-muted" role="status">
                云端服务唤醒中，通常需要几秒…
              </p>
            ) : null}
          </Card>
          <PageGrid>
            <GridSpan span={6}>
              <Card padding="md">
                <Skeleton variant="rectangular" height={140} className="w-full rounded-xl" />
              </Card>
            </GridSpan>
            <GridSpan span={6}>
              <Card padding="md">
                <Skeleton variant="rectangular" height={140} className="w-full rounded-xl" />
              </Card>
            </GridSpan>
          </PageGrid>
        </div>
      ) : h.error && !h.hasData ? (
        <Card padding="lg" className="space-y-3" data-testid="home-error-card">
          <h2 className="text-callout font-semibold text-text-primary">暂时无法加载今日数据</h2>
          <p className="text-caption1 text-text-secondary">
            云端服务可能正在重启或网络波动（{h.error}），稍等片刻后重试即可。
          </p>
          <div>
            <Button type="button" onClick={() => void h.reloadHome()}>
              <RefreshCw className="size-4" aria-hidden="true" />
              <span>重新加载</span>
            </Button>
          </div>
        </Card>
      ) : !h.hasData ? (
        <HomeSetupCard
          connection={h.connection}
          lastSync={h.lastSync}
          profile={h.profile}
          syncing={h.syncing}
          onSync={() => void h.syncAction()}
        />
      ) : (
        <>
          {h.scenarioState.scenario === "training_plan" ? (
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
          ) : (
            <HomeScenarioHero
              state={h.scenarioState}
              assessedScore={h.assessedScore}
              corridors={h.corridors}
              latestPmc={h.latestPmc}
              recentLoadTss7d={h.recentLoadTss7d}
              vdot={h.vdot}
              decision={h.decision}
              completedToday={h.completedToday}
              syncing={h.syncing}
              onSync={() => void h.syncAction()}
            />
          )}

          <HomeInsightsRow
            intensity28d={h.intensity28d}
            vdot={h.vdot}
            vdotSeries={h.vdotSeries}
            thresholdPaceS={h.thresholdPaceS}
            latestPmc={h.latestPmc}
            primaryGoal={h.primaryGoal}
            predictedTimeS={h.predictedTimeS}
            activeShoe={h.activeShoe}
          />
        </>
      )}
    </div>
  );
}
