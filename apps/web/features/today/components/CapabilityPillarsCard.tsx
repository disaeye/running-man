"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Card } from "@shared/ui/Card";
import { Badge } from "@shared/ui/Badge";
import { MetricInlineDisclosure } from "@shared/ui/MetricInlineDisclosure";
import { TextLink } from "@shared/ui/TextLink";
import type { TermKey } from "@shared/config/terms";
import { strengthLogUrl } from "@shared/config/training-nav";
import { cn } from "@shared/lib/utils";
import type { CapabilityPillarItem } from "../lib/capability-pillars";

interface CapabilityPillarsCardProps {
  readonly pillars: readonly CapabilityPillarItem[];
}

const PILLAR_TERM: Partial<Record<CapabilityPillarItem["key"], TermKey>> = {
  aerobic: "VDOT",
  polarization: "POLARIZATION_80_20",
  strength: "KINETIC_CHAIN_14D",
};

const PILLAR_ANALYSIS_HREF: Record<CapabilityPillarItem["key"], string> = {
  aerobic: "/analysis?tab=performance&focus=aerobic",
  endurance: "/analysis?tab=performance&focus=endurance",
  polarization: "/analysis?tab=load&focus=polarization",
  strength: "/analysis?tab=strength&focus=strength",
  adherence: "/analysis?tab=load&focus=adherence",
};

/**
 * 五维真实能力画像卡（全部基于真实数据库指标计算，无虚构人群百分位）：
 * 各维度支持按自身归属精准下钻至 `/analysis` 对应 Tab；右上角总入口自动优先定位当前短板维度。
 */
export function CapabilityPillarsCard({ pillars }: CapabilityPillarsCardProps) {
  const bottleneck = pillars.find((p) => p.isBottleneck);
  const deepLinkHref = bottleneck
    ? PILLAR_ANALYSIS_HREF[bottleneck.key]
    : "/analysis?tab=performance";
  const deepLinkLabel = bottleneck ? "拆解短板" : "深入分析";

  return (
    <Card
      as="section"
      padding="md"
      data-testid="home-pillars-card"
      className="h-full justify-between gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-subheadline font-semibold text-text-primary">
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-fill-warm" />
            <span>五维能力画像</span>
          </h2>
        </div>
        <TextLink href={deepLinkHref} arrow>{deepLinkLabel}</TextLink>
      </div>

      <div className="divide-y divide-border-subtle">
        {pillars.map((row) => {
          const barWidth = row.pct != null ? Math.max(4, Math.min(100, row.pct)) : 0;
          const barClass =
            row.isBottleneck || row.status === "warn" ? "bg-fill-warm" : "bg-fill-recovery";
          const termKey = PILLAR_TERM[row.key];
          const detailHref = PILLAR_ANALYSIS_HREF[row.key];

          return (
            <div
              key={row.key}
              data-pillar-key={row.key}
              className={cn(
                "space-y-1.5 py-2.5 first:pt-0 last:pb-0 transition-colors",
                row.isBottleneck ? "my-1 rounded-xl bg-tint-warm px-3 py-2.5" : "",
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <Link
                    href={detailHref}
                    className="focus-ring inline-flex min-h-11 items-center gap-1 rounded-md text-subheadline font-medium text-text-primary hover:text-accent-strong lg:min-h-8"
                  >
                    <span>{row.title}</span>
                    <ChevronRight className="size-3.5 text-text-muted" aria-hidden="true" />
                  </Link>
                  {termKey ? <MetricInlineDisclosure termKey={termKey} /> : null}
                  {row.isBottleneck ? <Badge variant="warning" dot>优先补强</Badge> : null}
                </div>
                <span className="num shrink-0 text-subheadline font-semibold text-text-primary">
                  {row.valueText}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div
                  aria-hidden="true"
                  className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-overlay"
                >
                  {row.pct != null ? (
                    <div
                      style={{ width: `${barWidth}%` }}
                      className={cn("h-full rounded-full transition-all duration-300", barClass)}
                    />
                  ) : null}
                </div>
                <span className="flex shrink-0 items-center gap-2 text-caption1 text-text-muted">
                  <span>{row.targetText}</span>
                  {row.key === "strength" && (row.isBottleneck || row.status === "warn") ? (
                    <Link
                      href={strengthLogUrl(null, null, "/")}
                      className="focus-ring inline-flex min-h-11 items-center rounded-md px-1.5 font-medium text-accent-strong hover:underline whitespace-nowrap lg:min-h-8"
                    >
                      去练力量 →
                    </Link>
                  ) : null}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
