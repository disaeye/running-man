"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { ChevronRight, RefreshCw } from "lucide-react";
import { Card } from "@shared/ui/Card";
import { Button } from "@shared/ui/button";
import { Skeleton } from "@shared/ui/Skeleton";
import { useAthleteHome } from "../hooks/useAthleteHome";
import { AthleteHomeHeader } from "./AthleteHomeHeader";
import { HomeRingsStage } from "./HomeRingsStage";
import { HomeBentoRow } from "./HomeBentoRow";
import { HomeLatestRunCard } from "./HomeLatestRunCard";
import { HomeCapabilityMapCard } from "./HomeCapabilityMapCard";

const HomeSetupCard = dynamic(
  () => import("./HomeSetupCard").then((m) => m.HomeSetupCard),
  { ssr: false, loading: () => null },
);

function formatPaceMinSec(secPerKm: number | null): string {
  if (secPerKm == null || !Number.isFinite(secPerKm) || secPerKm <= 0) return "--";
  const m = Math.floor(secPerKm / 60);
  const s = Math.round(secPerKm % 60);
  return `${m}'${String(s).padStart(2, "0")}"`;
}

/**
 * 「今日 (/)」响应式首页：
 * 移动端单列聚焦今日状态；桌面宽屏（>= lg）展开为 12 列双栏工作台。
 * 冷启动期左侧展示 3 步接入清单，右侧展示全站功能导览卡，帮助新用户快速建立产品心智。
 */
export function AthleteHomeView() {
  const h = useAthleteHome();

  const shoeKm = h.activeShoe ? Math.round(h.activeShoe.mileage_m / 1000) : null;
  const shoeNearEnd = Boolean(h.activeShoe?.retirement_alert);
  const pendingAdj = h.pendingAdjustments[0] ?? null;

  return (
    <div className="page-stack mx-auto max-w-xl lg:max-w-5xl" data-testid="athlete-home-page">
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
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <HomeSetupCard
              connection={h.connection}
              lastSync={h.lastSync}
              profile={h.profile}
              syncing={h.syncing}
              onSync={() => void h.syncAction()}
            />
          </div>
          <div className="lg:col-span-5">
            <HomeCapabilityMapCard />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <HomeRingsStage
              scenarioState={h.scenarioState}
              assessedScore={h.assessedScore}
              readiness={h.readiness}
              wellness90d={h.wellness90d}
              vdot={h.vdot}
              latestPmc={h.latestPmc}
              recentLoadTss7d={h.recentLoadTss7d}
            />

            <HomeLatestRunCard
              latestRun={h.latestRun}
              todayEvent={h.todayEvent}
            />
          </div>

          <div className="space-y-4 lg:col-span-5">
            <HomeBentoRow
              latestPmc={h.latestPmc}
              recentLoadTss7d={h.recentLoadTss7d}
              dailyKm7d={h.dailyKm7d}
              intensity28d={h.intensity28d}
            />

            {/* 紧凑能力摘要行：补齐 VDOT / 阈值配速 / LTHR 或 VO2max，带明确下钻导向 */}
            <Link
              href="/analysis?tab=performance"
              data-testid="home-ability-strip"
              className="focus-ring tactile block rounded-2xl border border-border-subtle bg-surface-card px-4 py-3.5 transition-colors hover:border-border-default hover:bg-surface-active/60"
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-caption1 font-medium text-text-muted">跑力与阈值快照</span>
                <span className="inline-flex items-center gap-0.5 text-caption1 text-text-secondary">
                  能力趋势
                  <ChevronRight className="size-3.5" aria-hidden="true" />
                </span>
              </div>
              <div aria-label="当前核心状态指标" className="grid grid-cols-3 gap-2">
                <div>
                  <span className="num block text-callout font-bold text-text-primary">
                    {h.vdot != null ? h.vdot.toFixed(1) : "--"}
                  </span>
                  <span className="text-caption1 text-text-secondary">跑力 VDOT</span>
                </div>
                <div>
                  <span className="num block text-callout font-bold text-text-primary">
                    {formatPaceMinSec(h.thresholdPaceS)}
                  </span>
                  <span className="text-caption1 text-text-secondary">阈值配速</span>
                </div>
                <div>
                  <span className="num block text-callout font-bold text-text-primary">
                    {h.lthr != null
                      ? `${Math.round(h.lthr)}`
                      : h.vo2max != null
                        ? `${Math.round(h.vo2max)}`
                        : "--"}
                  </span>
                  <span className="text-caption1 text-text-secondary">
                    {h.lthr != null ? "乳酸阈心率" : "最大摄氧量"}
                  </span>
                </div>
              </div>
            </Link>

            {pendingAdj ? (
              <Link
                href="/training"
                data-testid="home-pending-adjustment"
                className="focus-ring flex items-center justify-between gap-2 rounded-2xl border border-primary/30 bg-surface-card px-4 py-3 text-caption1 text-text-primary transition-colors hover:bg-surface-active/60"
              >
                <span className="truncate">
                  待确认课表微调：{pendingAdj.trigger_summary || pendingAdj.event_title || "教练建议调整近期训练安排"}
                </span>
                <ChevronRight className="size-4 shrink-0 text-primary" aria-hidden="true" />
              </Link>
            ) : null}

            {shoeNearEnd && h.activeShoe ? (
              <Link
                href="/me?section=gear"
                className="focus-ring flex items-center justify-between gap-2 rounded-2xl border border-domain-warm/35 bg-surface-card px-4 py-3 text-caption1 text-text-secondary transition-colors hover:text-text-primary"
              >
                <span className="truncate">
                  跑鞋提醒：{h.activeShoe.name} 已跑 {shoeKm} km（接近更换寿命）
                </span>
                <ChevronRight className="size-4 shrink-0 text-warning" aria-hidden="true" />
              </Link>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
