"use client";

import Link from "next/link";
import { Flag } from "lucide-react";
import { Card, InsetGroup } from "@shared/ui/Card";
import { Badge } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { PhaseTrackDiagram, ShoeWearSvg } from "@shared/ui/RunningVisuals";
import { TextLink } from "@shared/ui/TextLink";
import { formatClock, formatPaceFromSeconds } from "@shared/lib/format";
import { cn } from "@shared/lib/utils";
import type { ShoeResponseOutput } from "@shared/api/generated/model/shoeResponse.zod";
import type { Goal } from "@shared/types/goals";
import type { ActivePlan } from "@features/goals/hooks/useActivePlan";

const SHOE_THRESHOLD_KM = 800;

interface PrimaryGoalShoeCardProps {
  readonly today: string;
  readonly goal: Goal | null;
  readonly activePlan: ActivePlan | null;
  readonly predictedTimeS: number | null;
  readonly activeShoe: ShoeResponseOutput | null;
}

function daysUntil(fromIso: string, toIso: string | null | undefined): number | null {
  if (!toIso) return null;
  const diff = Date.parse(`${toIso.slice(0, 10)}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`);
  if (!Number.isFinite(diff)) return null;
  return Math.round(diff / 86_400_000);
}

/**
 * 赛季主目标（4 阶段跑道路径）+ 主力跑鞋轮廓寿命卡。
 */
export function PrimaryGoalShoeCard({
  today,
  goal,
  activePlan,
  predictedTimeS,
  activeShoe,
}: PrimaryGoalShoeCardProps) {
  const daysLeft = goal ? daysUntil(today, goal.target_date) : null;
  const phases = goal && activePlan?.goal_id === goal.goal_id ? activePlan.phases : [];
  const mileageKm = activeShoe ? activeShoe.mileage_m / 1000 : 0;
  const shoeKm = Math.round(mileageKm);
  const shoePct = 100 * mileageKm / SHOE_THRESHOLD_KM;
  const shoeWarm = Boolean(activeShoe && (activeShoe.retirement_alert || shoePct >= 75));

  return (
    <Card
      as="section"
      padding="md"
      data-testid="home-goal-card"
      className="h-full justify-between gap-4"
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-subheadline font-semibold text-text-primary">
            <Flag className="size-3.5 text-accent-strong" aria-hidden="true" />
            <span>赛事与备赛周期</span>
          </h2>
          <TextLink href="/goals" arrow>目标管理</TextLink>
        </div>

        {goal ? (
          <InsetGroup className="space-y-3 bg-surface-subtle p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="break-words text-callout font-semibold text-text-primary">
                  {goal.title}
                </p>
                {goal.target_date ? (
                  <span className="num text-caption1 text-text-muted">{goal.target_date}</span>
                ) : null}
              </div>
              {daysLeft != null && daysLeft >= 0 ? (
                <div className="shrink-0 text-right">
                  <span className="num text-title2 font-bold text-accent-strong">{daysLeft}</span>
                  <span className="ml-0.5 text-caption1 text-text-muted">天</span>
                </div>
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-border-subtle pt-2.5 text-caption1">
              <div>
                <div className="text-text-muted">目标</div>
                <div className="num mt-0.5 text-subheadline font-semibold text-text-primary">
                  {goal.race_target_time_s != null ? formatClock(goal.race_target_time_s) : "未设定"}
                </div>
                {goal.race_target_time_s && goal.race_distance_m ? (
                  <div className="num text-text-muted">
                    {formatPaceFromSeconds(Math.round(goal.race_target_time_s / (goal.race_distance_m / 1000)))}/km
                  </div>
                ) : null}
              </div>
              <div>
                <div className="text-text-muted">预测</div>
                <div className="num mt-0.5 text-subheadline font-semibold text-domain-recovery">
                  {predictedTimeS != null ? formatClock(predictedTimeS) : "累积中"}
                </div>
                {predictedTimeS && goal.race_distance_m ? (
                  <div className="num text-text-muted">
                    {formatPaceFromSeconds(Math.round(predictedTimeS / (goal.race_distance_m / 1000)))}/km
                  </div>
                ) : null}
              </div>
            </div>

            <PhaseTrackDiagram phases={phases} />
          </InsetGroup>
        ) : (
          <InsetGroup className="flex items-center justify-between gap-2 bg-surface-subtle p-3.5">
            <span className="text-subheadline font-medium text-text-primary">暂无赛季目标</span>
            <Button asChild size="sm" variant="secondary">
              <Link href="/goals">设定目标</Link>
            </Button>
          </InsetGroup>
        )}
      </div>

      <InsetGroup
        className={cn(
          "space-y-2 p-3.5",
          shoeWarm ? "bg-tint-warm" : "bg-surface-subtle",
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-caption1 font-medium text-text-secondary">主力跑鞋</span>
          <TextLink href="/me?section=gear" arrow>装备库</TextLink>
        </div>

        {activeShoe ? (
          <div className="flex items-center gap-3">
            <ShoeWearSvg pct={shoePct} warn={shoeWarm} />
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-subheadline font-semibold text-text-primary">
                  {activeShoe.name}
                </span>
                {shoeWarm ? <Badge variant="warning" dot>换鞋</Badge> : null}
              </div>
              <div className="num flex items-center justify-between gap-2 text-caption1 text-text-muted">
                <span>{shoeKm} / {SHOE_THRESHOLD_KM} km</span>
                <span>{shoeWarm ? "接近寿命" : `余 ${Math.max(0, SHOE_THRESHOLD_KM - shoeKm)} km`}</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-footnote text-text-muted">未登记在役跑鞋</p>
            <Button asChild size="sm" variant="outline">
              <Link href="/me?section=gear">添加跑鞋</Link>
            </Button>
          </div>
        )}
      </InsetGroup>
    </Card>
  );
}
