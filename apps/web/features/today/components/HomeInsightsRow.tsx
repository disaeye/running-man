"use client";

import { AlertTriangle, Flag } from "lucide-react";
import { Card } from "@shared/ui/Card";
import { GridSpan, PageGrid } from "@shared/ui/PageGrid";
import { TextLink } from "@shared/ui/TextLink";
import { formatDuration, formatPaceFromSeconds } from "@shared/lib/format";
import type { ShoeResponseOutput } from "@shared/api/generated/model/shoeResponse.zod";
import type { Goal } from "@shared/types/goals";
import type { IntensityPoint } from "@features/performance/components/PerformanceIntensity";
import type { VdotTrendPoint } from "../hooks/useAthleteHome";

export interface HomeInsightsRowProps {
  readonly intensity28d: readonly IntensityPoint[];
  readonly vdot: number | null;
  readonly vdotSeries: readonly VdotTrendPoint[];
  readonly thresholdPaceS: number | null;
  readonly latestPmc: { readonly tsb: number; readonly acwr: number | null } | null;
  readonly primaryGoal: Goal | null;
  readonly predictedTimeS: number | null;
  readonly activeShoe: ShoeResponseOutput | null;
}

function summarizeIntensity(points: readonly IntensityPoint[]) {
  let easy = 0;
  let tempo = 0;
  let high = 0;
  for (const pt of points) {
    const z = pt.zoneSeconds;
    easy += (z[0] ?? 0) + (z[1] ?? 0);
    tempo += z[2] ?? 0;
    high += (z[3] ?? 0) + (z[4] ?? 0);
  }
  const total = easy + tempo + high;
  if (total <= 0) return null;
  const easyPct = Math.round((easy / total) * 100);
  const tempoPct = Math.round((tempo / total) * 100);
  const highPct = Math.max(0, 100 - easyPct - tempoPct);
  const takeaway =
    easyPct >= 75
      ? "轻松有氧占比充足，强度结构健康。"
      : tempoPct >= 30
        ? "中强度（灰区）偏多，建议拉大轻松跑与质量课的差距。"
        : highPct >= 25
          ? "高强度占比偏高，留意恢复与伤病风险。"
          : "强度分布均衡，可保持当前节奏。";
  return { easyPct, tempoPct, highPct, takeaway };
}

export function HomeInsightsRow({
  intensity28d,
  vdot,
  vdotSeries,
  thresholdPaceS,
  latestPmc,
  primaryGoal,
  predictedTimeS,
  activeShoe,
}: HomeInsightsRowProps) {
  const intensity = summarizeIntensity(intensity28d);
  const firstVdot = vdotSeries[0]?.vdot ?? null;
  const lastVdot = vdotSeries[vdotSeries.length - 1]?.vdot ?? null;
  const deltaVdot =
    vdotSeries.length >= 2 && firstVdot != null && lastVdot != null
      ? lastVdot - firstVdot
      : null;

  const shoeMaxKm = activeShoe?.max_mileage_km ?? null;
  const shoeKm = activeShoe ? activeShoe.mileage_m / 1000 : null;
  const shoeNearLimit =
    shoeMaxKm != null && shoeMaxKm > 0 && shoeKm != null && shoeKm / shoeMaxKm >= 0.8;

  return (
    <div className="space-y-4">
      <PageGrid>
        <GridSpan span={6}>
          <Card as="section" padding="md" data-testid="home-intensity-card" className="h-full justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-callout font-semibold tracking-tight text-text-primary">
                近 28 天强度结构
              </h2>
              <TextLink href="/analysis?tab=load" arrow>
                负荷分析
              </TextLink>
            </div>

            {intensity ? (
              <div className="space-y-3">
                <div className="flex h-3 w-full overflow-hidden rounded-full bg-surface-subtle">
                  <div
                    className="bg-fill-recovery transition-all"
                    style={{ width: `${intensity.easyPct}%` }}
                    title={`轻松有氧 ${intensity.easyPct}%`}
                  />
                  <div
                    className="bg-chart-load transition-all"
                    style={{ width: `${intensity.tempoPct}%` }}
                    title={`节奏灰区 ${intensity.tempoPct}%`}
                  />
                  <div
                    className="bg-fill-warm transition-all"
                    style={{ width: `${intensity.highPct}%` }}
                    title={`高强度 ${intensity.highPct}%`}
                  />
                </div>
                <div className="grid grid-cols-3 gap-2 text-caption1">
                  <div>
                    <div className="text-text-muted">轻松 Z1–2</div>
                    <div className="num font-semibold text-text-primary">{intensity.easyPct}%</div>
                  </div>
                  <div>
                    <div className="text-text-muted">节奏 Z3</div>
                    <div className="num font-semibold text-text-primary">{intensity.tempoPct}%</div>
                  </div>
                  <div>
                    <div className="text-text-muted">高强 Z4–5</div>
                    <div className="num font-semibold text-text-primary">{intensity.highPct}%</div>
                  </div>
                </div>
                <p className="text-caption1 leading-relaxed text-text-secondary">
                  {intensity.takeaway}
                </p>
              </div>
            ) : (
              <p className="text-caption1 text-text-muted">
                积累含心率或配速的跑步记录后，这里会自动呈现近 28 天强度占比。
              </p>
            )}
          </Card>
        </GridSpan>

        <GridSpan span={6}>
          <Card as="section" padding="md" data-testid="home-trend-card" className="h-full justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-callout font-semibold tracking-tight text-text-primary">
                跑力与状态简报
              </h2>
              <TextLink href="/analysis?tab=performance" arrow>
                能力演进
              </TextLink>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div>
                <div className="text-caption1 text-text-muted">跑力 VDOT</div>
                <div className="num mt-0.5 text-title3 font-semibold text-text-primary">
                  {vdot != null ? vdot.toFixed(1) : "—"}
                </div>
                {deltaVdot != null && Math.abs(deltaVdot) >= 0.1 ? (
                  <div className="num text-caption1 text-text-secondary">
                    近期 {deltaVdot > 0 ? `+${deltaVdot.toFixed(1)}` : deltaVdot.toFixed(1)}
                  </div>
                ) : null}
              </div>

              <div>
                <div className="text-caption1 text-text-muted">阈值配速</div>
                <div className="num mt-0.5 text-title3 font-semibold text-text-primary">
                  {thresholdPaceS != null ? `${formatPaceFromSeconds(thresholdPaceS)}` : "—"}
                </div>
                {thresholdPaceS != null ? (
                  <div className="text-caption1 text-text-muted">/km</div>
                ) : null}
              </div>

              <div>
                <div className="text-caption1 text-text-muted">新鲜度 TSB</div>
                <div className="num mt-0.5 text-title3 font-semibold text-text-primary">
                  {latestPmc ? `${latestPmc.tsb >= 0 ? "+" : ""}${Math.round(latestPmc.tsb)}` : "—"}
                </div>
                {latestPmc?.acwr != null ? (
                  <div className="num text-caption1 text-text-muted">
                    ACWR {latestPmc.acwr.toFixed(2)}
                  </div>
                ) : null}
              </div>
            </div>

            {primaryGoal ? (
              <div className="flex items-center justify-between gap-2 border-t border-border-subtle pt-2.5 text-caption1">
                <span className="flex min-w-0 items-center gap-1.5 text-text-secondary">
                  <Flag className="size-3.5 shrink-0 text-accent-strong" aria-hidden="true" />
                  <span className="truncate">{primaryGoal.title}</span>
                </span>
                {predictedTimeS != null ? (
                  <span className="num shrink-0 font-medium text-text-primary">
                    当前预测 {formatDuration(predictedTimeS)}
                  </span>
                ) : null}
              </div>
            ) : null}
          </Card>
        </GridSpan>
      </PageGrid>

      {shoeNearLimit && activeShoe && shoeKm != null && shoeMaxKm != null ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-border-subtle bg-surface-card px-4 py-2.5 text-caption1">
          <span className="flex items-center gap-2 text-text-secondary">
            <AlertTriangle className="size-4 shrink-0 text-domain-warm" aria-hidden="true" />
            <span>
              跑鞋 <strong className="font-medium text-text-primary">{activeShoe.name}</strong> 已跑{" "}
              <span className="num">{Math.round(shoeKm)}/{Math.round(shoeMaxKm)} km</span>，接近更换阈值
            </span>
          </span>
          <TextLink href="/me?section=gear" arrow>
            管理装备
          </TextLink>
        </div>
      ) : null}
    </div>
  );
}
