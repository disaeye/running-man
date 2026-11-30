"use client";

import { formatPaceFromSeconds } from "@shared/lib/format";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { MetricInlineDisclosure } from "@shared/ui/MetricInlineDisclosure";

interface MobileVdotTickerProps {
  readonly vdot: number | null;
  readonly thresholdPaceS: number | null;
  readonly vo2max: number | null;
  readonly vo2maxObservedOn: string | null;
}

/**
 * 移动端首屏精简跑力快报条（< 1024px 展示）：
 * 直接带 (i) 解释入口与全历史 VO2max 最近有效观测，杜绝“首页报未记录、分析有数值”口径打架。
 */
export function MobileVdotTicker({
  vdot,
  thresholdPaceS,
  vo2max,
  vo2maxObservedOn,
}: MobileVdotTickerProps) {
  const vo2DateNote = vo2maxObservedOn ? `${vo2maxObservedOn.slice(5)} 观测` : null;

  return (
    <section
      aria-label="当前跑力快报"
      className="grid grid-cols-3 divide-x divide-border-subtle rounded-2xl border border-border-subtle bg-surface-card py-2.5 shadow-[var(--shadow-card)] lg:hidden"
    >
      <div className="min-w-0 px-2 text-center">
        <div className="flex items-center justify-center gap-0.5 text-caption1 text-text-muted">
          <span>跑力 VDOT</span>
          <MetricInlineDisclosure termKey="VDOT" />
        </div>
        <div className="num mt-0.5 text-subheadline font-semibold text-text-primary">
          {vdot != null ? vdot.toFixed(1) : NO_VALUE}
        </div>
      </div>

      <div className="min-w-0 px-2 text-center">
        <div className="flex items-center justify-center gap-0.5 text-caption1 text-text-muted">
          <span>阈值配速</span>
          <MetricInlineDisclosure termKey="THRESHOLD_PACE" />
        </div>
        <div className="num mt-0.5 text-subheadline font-semibold text-text-primary">
          {thresholdPaceS != null ? formatPaceFromSeconds(thresholdPaceS) : NO_VALUE}
          {thresholdPaceS != null ? (
            <span className="ml-0.5 text-caption1 font-normal text-text-muted">/km</span>
          ) : null}
        </div>
      </div>

      <div className="min-w-0 px-2 text-center">
        <div className="flex items-center justify-center gap-0.5 text-caption1 text-text-muted">
          <span>VO2max</span>
          <MetricInlineDisclosure termKey="VO2MAX" align="right" />
        </div>
        <div className="num mt-0.5 text-subheadline font-semibold text-text-primary">
          {vo2max != null ? vo2max.toFixed(1) : NO_VALUE}
        </div>
        {vo2max != null && vo2DateNote ? (
          <div className="num text-caption1 text-text-muted">{vo2DateNote}</div>
        ) : null}
      </div>
    </section>
  );
}
