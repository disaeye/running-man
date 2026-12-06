"use client";

import { ChartFrame } from "@shared/ui/ChartFrame";
import { summarizeSeries, summaryItems } from "@shared/ui/chart-summary-helpers";
import type { CapabilityPillarItem } from "../lib/capability-pillars";

const SHORT_LABEL: Record<CapabilityPillarItem["key"], string> = {
  aerobic: "跑力",
  endurance: "耐力",
  polarization: "极化",
  strength: "力量",
  adherence: "执行",
};

/**
 * 五维能力画像。
 *
 * This was a radar chart: 1px rings, no fill, labels far from the shape, and it
 * took half a mobile screen to say one thing — "力量弱". A radar encodes each
 * value as an angle *and* a radius, so two pillars cannot be compared by eye,
 * and the polygon area grows with the number of axes rather than with ability.
 *
 * Horizontal bars compare by length, which is what a reader actually wants from
 * five percentages, and they fit the row list already beside them.
 */
export function CapabilityRadar({ pillars }: { readonly pillars: readonly CapabilityPillarItem[] }) {
  if (pillars.length < 3) return null;

  const description = pillars
    .map((pillar) => `${SHORT_LABEL[pillar.key]} ${pillar.pct == null ? "暂无数据" : `${pillar.pct}` + "%"}`)
    .join("，");

  // One summary row per pillar: a bar list is five independent readings, not a
  // time series, so each bar is its own "start = end" row.
  const summary = pillars.flatMap((pillar) =>
    summaryItems(
      summarizeSeries({
        label: SHORT_LABEL[pillar.key],
        values: [pillar.pct],
        format: (value) => `${Math.round(value)}%`,
      }),
    ),
  );

  return (
    <ChartFrame
      height="standard"
      summary={summary}
      ariaLabel={`五维跑步能力：${description}`}
      scrubLabel={(ratio) => {
        const index = Math.min(pillars.length - 1, Math.floor(ratio * pillars.length));
        const pillar = pillars[index];
        return pillar ? `${SHORT_LABEL[pillar.key]} ${pillar.pct == null ? "暂无数据" : `${Math.round(pillar.pct)}%`}` : "暂无数据";
      }}
      className="mx-auto w-full max-w-[244px]"
      testId="capability-bars"
    >
      <ul
        className="h-full space-y-2 select-none"
      >
      {pillars.map((pillar) => {
        const pct = pillar.pct != null && Number.isFinite(pillar.pct) ? Math.max(0, Math.min(100, pillar.pct)) : null;
        const bottleneck = pillar.isBottleneck;
        return (
          <li key={pillar.key} className="min-w-0">
            <div className="flex items-baseline justify-between gap-2 text-caption1">
              <span className={bottleneck ? "font-semibold text-domain-warm" : "text-text-secondary"}>
                {SHORT_LABEL[pillar.key]}
                {bottleneck ? " · 短板" : ""}
              </span>
              <span className="num font-semibold text-text-primary">
                {pct == null ? "暂无" : `${Math.round(pct)}%`}
              </span>
            </div>
            <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-surface-overlay">
              {pct == null ? null : (
                <span
                  aria-hidden="true"
                  style={{ width: `${pct}%` }}
                  className={`block h-full rounded-full ${bottleneck ? "bg-fill-warm" : "bg-chart-pace"}`}
                />
              )}
            </div>
          </li>
        );
        })}
      </ul>
    </ChartFrame>
  );
}
