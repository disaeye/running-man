"use client";

import { Card, PageCard } from "@shared/ui/Card";
import { StatStrip } from "@shared/ui/StatStrip";
import { PlanActualDeltaGrid } from "@shared/ui/PlanActualDeltaGrid";
import { ProportionBar } from "@shared/ui/ProportionBar";
import { ChartShell } from "@shared/ui/ChartShell";
import { Badge } from "@shared/ui/Badge";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { ShowcaseHeading } from "./ShowcaseHeading";

export function CardsGallery() {
  return (
    <div className="flex flex-col gap-8">
      <div>
        <ShowcaseHeading title="Card & PageCard" subtitle="Content cards vs Action cards (12px radius, 1px hairline)" />
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card padding="sm"><p className="text-body text-text-primary">Card sm</p></Card>
          <Card padding="md"><p className="text-body text-text-primary">Card md</p></Card>
          <PageCard title="PageCard" action={<Badge variant="info">同步</Badge>}>
            <p className="text-subheadline text-text-secondary">统一 12px 圆角内容面板</p>
          </PageCard>
          <PageCard title="Action Card" hero>
            <p className="text-subheadline text-text-secondary">主行动/决策浮层卡</p>
          </PageCard>
        </div>
      </div>

      <div>
        <ShowcaseHeading title="StatStrip" subtitle="Hairline-divided KPI strip with primary-ink numerals" />
        <div className="mt-4 max-w-2xl">
          <StatStrip
            columns={4}
            items={[
              { key: "dist", label: "距离", value: "8.50", unit: "km" },
              { key: "gap", label: "GAP 目标", termKey: "GAP", value: "4:25", unit: "/km" },
              { key: "tss", label: "预计 TSS", termKey: "TSS", value: "62" },
              { key: "rhr", label: "静息心率", value: null, unit: "bpm" },
            ]}
          />
        </div>
      </div>

      <div>
        <ShowcaseHeading title="PlanActualDeltaGrid" subtitle="Aligned planned vs actual vs delta comparison" />
        <div className="mt-4 max-w-2xl">
          <PlanActualDeltaGrid
            rows={[
              { key: "dist", label: "距离", planned: "8.0 km", actual: "8.2 km", delta: { label: "距离 +0.2 km", tone: "neutral" } },
              { key: "pace", label: "配速", planned: "4:20–4:30 /km", actual: "4:26 /km", delta: { label: "配速达标 ✓", tone: "success" } },
              { key: "hr", label: "心率", planned: null, actual: null },
            ]}
          />
        </div>
      </div>

      <div>
        <ShowcaseHeading title="ProportionBar" subtitle="Shared multi-segment distribution bar" />
        <div className="mt-4 max-w-2xl">
          <ProportionBar
            columns={5}
            segments={[
              { key: "Z1", label: "Z1", pct: 25, colorClass: "bg-z1" },
              { key: "Z2", label: "Z2", pct: 55, colorClass: "bg-z2" },
              { key: "Z3", label: "Z3", pct: 12, colorClass: "bg-z3" },
              { key: "Z4", label: "Z4", pct: 6, colorClass: "bg-z4" },
              { key: "Z5", label: "Z5", pct: 2, colorClass: "bg-z5" },
            ]}
          />
        </div>
      </div>

      <div>
        <ShowcaseHeading title="ChartShell" subtitle="Provenance & empty states" />
        <ChartShell title="PMC 趋势" subtitle="过去 90 天" provenance="数据来源: Intervals.icu" className="mt-4">
          <div className="flex h-[120px] items-center justify-center text-subheadline text-text-muted">Chart placeholder</div>
        </ChartShell>
        <ChartShell title="空状态" empty emptyMessage={NO_VALUE} className="mt-4" />
      </div>
    </div>
  );
}
