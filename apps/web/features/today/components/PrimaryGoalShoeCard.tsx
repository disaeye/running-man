"use client";

import Link from "next/link";
import { Flag, Footprints } from "lucide-react";
import { Card } from "@shared/ui/Card";
import { Badge } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { TextLink } from "@shared/ui/TextLink";
import { formatClock, formatPaceFromSeconds } from "@shared/lib/format";
import { cn } from "@shared/lib/utils";
import type { ShoeWithStats } from "@shared/types/gear";
import type { Goal } from "@shared/types/goals";
import type { ActivePlan } from "@features/goals/hooks/useActivePlan";

const SHOE_THRESHOLD_KM = 800;

interface PrimaryGoalShoeCardProps {
  readonly today: string;
  readonly goal: Goal | null;
  readonly activePlan: ActivePlan | null;
  readonly predictedTimeS: number | null;
  readonly activeShoe: ShoeWithStats | null;
}

function daysUntil(fromIso: string, toIso: string | null | undefined): number | null {
  if (!toIso) return null;
  const diff = Date.parse(`${toIso.slice(0, 10)}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`);
  if (!Number.isFinite(diff)) return null;
  return Math.round(diff / 86_400_000);
}

/**
 * 赛季主目标 + 4 阶段进度与主力跑鞋寿命状态卡：
 * 目标缺失或跑鞋未登记时诚实引导到 `/goals` 或 `/settings?section=gear`；
 * 仅当跑鞋接近 800km 阈值（>= 75% 或 retirement_alert）时呈现柔光暖琥珀提醒。
 */
export function PrimaryGoalShoeCard({
  today,
  goal,
  activePlan,
  predictedTimeS,
  activeShoe,
}: PrimaryGoalShoeCardProps) {
  const daysLeft = goal ? daysUntil(today, goal.target_date) : null;
  const phases = activePlan?.phases ?? [];
  const shoeKm = activeShoe ? Math.round(activeShoe.current_mileage_m / 1000) : 0;
  const shoePct = activeShoe ? Math.min(100, Math.round((shoeKm / SHOE_THRESHOLD_KM) * 100)) : 0;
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
            <span>近期赛事与周期</span>
          </h2>
          <TextLink href="/goals" arrow>目标管理</TextLink>
        </div>

        {goal ? (
          <div className="space-y-3 rounded-xl bg-surface-subtle p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="accent" dot>主目标</Badge>
                  {goal.target_date ? (
                    <span className="num text-caption1 text-text-muted">{goal.target_date}</span>
                  ) : null}
                </div>
                <p className="mt-1 break-words text-callout font-semibold text-text-primary">
                  {goal.title}
                </p>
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
                <div className="text-text-muted">目标成绩</div>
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
                <div className="text-text-muted">当前状态预测</div>
                <div className="num mt-0.5 text-subheadline font-semibold text-domain-recovery">
                  {predictedTimeS != null ? formatClock(predictedTimeS) : "数据积累中"}
                </div>
                {predictedTimeS && goal.race_distance_m ? (
                  <div className="num text-text-muted">
                    {formatPaceFromSeconds(Math.round(predictedTimeS / (goal.race_distance_m / 1000)))}/km
                  </div>
                ) : null}
              </div>
            </div>

            {phases.length > 0 ? (
              <div className="grid grid-cols-4 gap-1.5 pt-1">
                {phases.slice(0, 4).map((phase) => (
                  <div key={phase.name} className="space-y-1 text-center">
                    <div
                      className={cn(
                        "h-1.5 w-full rounded-full",
                        phase.is_current ? "bg-fill-recovery" : "bg-surface-overlay",
                      )}
                    />
                    <span
                      className={cn(
                        "block text-caption1",
                        phase.is_current ? "font-semibold text-domain-recovery" : "text-text-muted",
                      )}
                    >
                      {phase.label}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="space-y-2.5 rounded-xl bg-surface-subtle p-3.5">
            <p className="text-subheadline font-medium text-text-primary">暂无进行中的赛季目标</p>
            <p className="text-caption1 text-text-muted">
              创建参赛距离与目标成绩后，系统将计算周期阶段并跟踪达标差距。
            </p>
            <Button asChild size="sm" variant="secondary">
              <Link href="/goals">设定目标</Link>
            </Button>
          </div>
        )}
      </div>

      <div
        className={cn(
          "space-y-2 rounded-xl p-3.5",
          shoeWarm ? "bg-tint-warm" : "bg-surface-subtle",
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-caption1 font-medium text-text-secondary">
            <Footprints className="size-3.5 text-text-muted" aria-hidden="true" />
            <span>主力跑鞋寿命</span>
          </span>
          <TextLink href="/me?section=gear" arrow>装备库</TextLink>
        </div>

        {activeShoe ? (
          <>
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 break-words text-subheadline font-medium text-text-primary">
                {activeShoe.name}
              </span>
              <span className="num shrink-0 text-caption1 font-medium text-text-secondary">
                {shoeKm} / {SHOE_THRESHOLD_KM} km
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-overlay" aria-hidden="true">
              <div
                style={{ width: `${shoePct}%` }}
                className={cn("h-full rounded-full", shoeWarm ? "bg-fill-warm" : "bg-fill-recovery")}
              />
            </div>
            <div className="flex items-center justify-between gap-2 text-caption1 text-text-muted">
              <span>{shoeWarm ? "缓冲接近建议寿命，建议轮换" : `约余 ${Math.max(0, SHOE_THRESHOLD_KM - shoeKm)} km`}</span>
              {shoeWarm ? <Badge variant="warning" dot>需关注</Badge> : null}
            </div>
          </>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-footnote text-text-muted">尚未登记在役跑鞋，可在装备库追踪中底里程。</p>
            <Button asChild size="sm" variant="outline">
              <Link href="/me?section=gear">添加跑鞋</Link>
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}
