"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { Card } from "@shared/ui/Card";
import { Button } from "@shared/ui/button";
import { Skeleton } from "@shared/ui/Skeleton";
import { useAthleteHome } from "../hooks/useAthleteHome";
import { AthleteHomeHeader } from "./AthleteHomeHeader";
import { HomeRingsStage } from "./HomeRingsStage";
import { HomeBentoRow } from "./HomeBentoRow";
import { HomeLatestRunCard } from "./HomeLatestRunCard";

const HomeSetupCard = dynamic(
  () => import("./HomeSetupCard").then((m) => m.HomeSetupCard),
  { ssr: false, loading: () => null },
);

/**
 * 「今日 (/)」移动端优先原生首页：
 * 1. 精简顶栏（日期 + 同步 + /me 设置）
 * 2. 无框 WHOOP 三圆环主视觉 + 一句话教练结论跳转条
 * 3. 双列 Bento（COROS 训练状态光谱卡 + Apple Fitness 近 7 天柱状图）
 * 4. 去社交纯净版 Strava 最近一次跑步轨迹卡
 */
export function AthleteHomeView() {
  const h = useAthleteHome();

  const shoeKm = h.activeShoe ? Math.round(h.activeShoe.mileage_m / 1000) : null;
  const shoeNearEnd = Boolean(h.activeShoe?.retirement_alert);

  return (
    <div className="page-stack mx-auto max-w-xl" data-testid="athlete-home-page">
      <AthleteHomeHeader
        today={h.today}
        primaryGoal={h.primaryGoal}
        connection={h.connection}
        syncing={h.syncing}
        onSync={() => void h.syncAction()}
      />

      {h.loading ? (
        <div className="space-y-4" aria-busy="true" data-testid="home-loading-skeleton">
          <div className="grid grid-cols-3 gap-3 py-2">
            <Skeleton variant="rectangular" height={96} className="rounded-2xl" />
            <Skeleton variant="rectangular" height={96} className="rounded-2xl" />
            <Skeleton variant="rectangular" height={96} className="rounded-2xl" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Skeleton variant="rectangular" height={156} className="rounded-2xl" />
            <Skeleton variant="rectangular" height={156} className="rounded-2xl" />
          </div>
          <Skeleton variant="rectangular" height={200} className="rounded-2xl" />
        </div>
      ) : h.error ? (
        <Card padding="md" accent="warn" className="gap-3">
          <p className="text-subheadline font-medium text-text-primary">今日数据暂时无法加载</p>
          <p className="text-caption1 text-text-secondary">{h.error}</p>
          <div>
            <Button variant="secondary" size="sm" onClick={() => void h.reloadHome()}>
              <RefreshCw className="size-3.5" aria-hidden="true" />
              重新加载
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
          <HomeRingsStage
            scenarioState={h.scenarioState}
            assessedScore={h.assessedScore}
            readiness={h.readiness}
            wellness90d={h.wellness90d}
            vdot={h.vdot}
            latestPmc={h.latestPmc}
            recentLoadTss7d={h.recentLoadTss7d}
          />

          <HomeBentoRow
            latestPmc={h.latestPmc}
            recentLoadTss7d={h.recentLoadTss7d}
            intensity28d={h.intensity28d}
          />

          <HomeLatestRunCard
            recentActivities={h.recentActivities}
            todayEvent={h.todayEvent}
          />

          {shoeNearEnd && h.activeShoe ? (
            <Link
              href="/me?section=gear"
              className="focus-ring flex items-center justify-between rounded-2xl border border-domain-warm/35 bg-surface-card px-4 py-3 text-caption1 text-text-secondary transition-colors hover:text-text-primary"
            >
              <span>
                跑鞋提醒：{h.activeShoe.name} 已跑 {shoeKm} km（接近更换寿命）
              </span>
              <span className="text-warning">查看 ›</span>
            </Link>
          ) : null}
        </>
      )}
    </div>
  );
}
