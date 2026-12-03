"use client";

import Link from "next/link";
import { CheckCircle2, ChevronRight, Dumbbell, Flame, Heart, Route } from "lucide-react";
import { Card } from "@shared/ui/Card";
import { Badge } from "@shared/ui/Badge";
import { TextLink } from "@shared/ui/TextLink";
import { strengthLogUrl } from "@shared/config/training-nav";
import { cn } from "@shared/lib/utils";
import type { CapabilityPillarItem } from "../lib/capability-pillars";
import { CapabilityRadar } from "./CapabilityRadar";

interface CapabilityPillarsCardProps {
  readonly pillars: readonly CapabilityPillarItem[];
}

const PILLAR_ICON = {
  aerobic: Flame,
  endurance: Route,
  polarization: Heart,
  strength: Dumbbell,
  adherence: CheckCircle2,
} as const;

const PILLAR_ANALYSIS_HREF: Record<CapabilityPillarItem["key"], string> = {
  aerobic: "/analysis?tab=performance&focus=aerobic",
  endurance: "/analysis?tab=performance&focus=endurance",
  polarization: "/analysis?tab=load&focus=polarization",
  strength: "/analysis?tab=strength&focus=strength",
  adherence: "/analysis?tab=load&focus=adherence",
};

/**
 * 五维能力画像卡：
 * 以五维雷达图直觉呈现当前跑步能力形态与短板顶点，右侧/下方搭配紧凑点击行直达分析。
 */
export function CapabilityPillarsCard({ pillars }: CapabilityPillarsCardProps) {
  const bottleneck = pillars.find((p) => p.isBottleneck);
  const deepLinkHref = bottleneck
    ? PILLAR_ANALYSIS_HREF[bottleneck.key]
    : "/analysis?tab=performance";
  const deepLinkLabel = bottleneck ? "补强短板" : "深入分析";

  return (
    <Card
      as="section"
      padding="md"
      data-testid="home-pillars-card"
      className="h-full justify-between gap-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-callout font-semibold tracking-tight text-text-primary">
          五维能力画像
        </h2>
        <TextLink href={deepLinkHref} arrow>{deepLinkLabel}</TextLink>
      </div>

      <div className="grid grid-cols-1 items-center gap-3 sm:grid-cols-[232px_1fr] sm:gap-5">
        <div className="flex items-center justify-center rounded-xl bg-surface-subtle/60 py-2">
          <CapabilityRadar pillars={pillars} />
        </div>

        <div className="divide-y divide-border-subtle">
          {pillars.map((row) => {
            const Icon = PILLAR_ICON[row.key];
            const isWarn = row.isBottleneck || row.status === "warn";
            const detailHref = PILLAR_ANALYSIS_HREF[row.key];
            const showStrengthCta = row.key === "strength" && isWarn;

            return (
              <div
                key={row.key}
                data-pillar-key={row.key}
                className={cn(
                  "flex items-center justify-between gap-2 transition-colors",
                  row.isBottleneck ? "my-1 rounded-xl bg-tint-warm px-3 py-1" : "py-0.5",
                )}
              >
                <Link
                  href={detailHref}
                  className={cn(
                    "focus-ring row-press flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 rounded-lg px-1.5 text-subheadline lg:min-h-10",
                    !row.isBottleneck && "-mx-1.5",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Icon
                      className={cn(
                        "size-4 shrink-0",
                        isWarn ? "text-domain-warm" : "text-domain-recovery",
                      )}
                      aria-hidden="true"
                    />
                    <span className="truncate font-medium text-text-primary">{row.title}</span>
                    {row.isBottleneck ? <Badge variant="warning" dot>短板</Badge> : null}
                  </span>

                  <span className="flex shrink-0 items-center gap-1.5">
                    {row.key !== "aerobic" && <span className="num font-semibold text-text-primary">{row.valueText}</span>}
                    <ChevronRight className="size-3.5 text-text-muted" aria-hidden="true" />
                  </span>
                </Link>

                {showStrengthCta ? (
                  <Link
                    href={strengthLogUrl(null, null, "/")}
                    className="focus-ring tactile inline-flex min-h-11 shrink-0 items-center rounded-full bg-surface-card px-2.5 text-caption1 font-medium text-accent-strong shadow-[var(--shadow-card)] hover:bg-surface-active lg:min-h-10"
                  >
                    去练
                  </Link>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </Card>
  );
}
