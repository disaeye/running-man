"use client";

import { useState } from "react";
import { Page } from "@shared/ui/PageHeader";
import { StatStrip } from "@shared/ui/StatStrip";
import { SegmentedTabs } from "@shared/ui/SegmentedTabs";
import { TelemetryChart } from "@shared/ui/TelemetryChart";
import { DisclosureCard } from "@shared/ui/DisclosureCard";
import { Button } from "@shared/ui/button";
import { Card } from "@shared/ui/Card";
import { ShowcaseHeading } from "./ShowcaseHeading";

const SPARK_DATA = [40, 55, 48, 62, 58, 70, 65, 72, 68, 80];
const SPARK_LABELS = SPARK_DATA.map((_, i) => `D${i + 1}`);

export function LayoutGallery() {
  const [segment, setSegment] = useState("run");

  return (
    <div className="flex flex-col gap-8">
      <div>
        <ShowcaseHeading title="Page & StatStrip" subtitle="Header + unified KPI strip" />
        <div className="mt-4">
          <Page
            meta="本周总结 · 11/13–11/19"
            title="训练日志"
            right={<Button size="sm" variant="outline">查看全部</Button>}
          >
            <StatStrip
              columns={4}
              items={[
                { key: "d", label: "距离", value: "48.2", unit: "km" },
                { key: "c", label: "CTL 体能", value: "54", termKey: "CTL" },
                { key: "t", label: "TSB 状态", value: "+4", termKey: "TSB" },
                { key: "r", label: "静息心率", value: null, unit: "bpm" },
              ]}
            />
          </Page>
        </div>
      </div>

      <div>
        <ShowcaseHeading title="SegmentedTabs" subtitle="Neutral gray track with elevated white/charcoal thumb" />
        <div className="mt-4 max-w-md">
          <SegmentedTabs
            value={segment}
            options={[
              { value: "run", label: "跑步" },
              { value: "strength", label: "力量" },
              { value: "all", label: "全部" },
            ]}
            onChange={setSegment}
          />
        </div>
      </div>

      <div>
        <ShowcaseHeading title="DisclosureCard" subtitle="Progressive disclosure card" />
        <div className="mt-4 max-w-lg">
          <DisclosureCard title="负荷 × 恢复对照" summary="点击展开详细指标说明与衍生图表">
            <p className="text-subheadline text-text-secondary">二层明晰内容与来源说明。</p>
          </DisclosureCard>
        </div>
      </div>

      <div>
        <ShowcaseHeading title="TelemetryChart" subtitle="Unified ECharts instrument canvas" />
        <Card padding="md" className="mt-4">
          <TelemetryChart
            height="stream"
            title="CTL 示意"
            labels={SPARK_LABELS}
            lines={[{ label: "CTL", data: SPARK_DATA, colorKey: "series1" }]}
          />
        </Card>
      </div>
    </div>
  );
}
