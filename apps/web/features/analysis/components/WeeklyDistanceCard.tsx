"use client";

import { PageCard } from "@shared/ui/Card";
import { TelemetryChart } from "@shared/ui/TelemetryChart";
import { useWeeklyProgress } from "@features/today/hooks/useWeeklyProgress";

/** 周跑量对比柱图（6-col 与强度分布等高并排）。 */
export function WeeklyDistanceCard({ from, to }: { readonly from: string; readonly to: string }) {
  const weekly = useWeeklyProgress(from, to);

  return (
    <PageCard title="周跑量对比" className="h-full">
      <TelemetryChart
        height="standard"
        title="周跑量"
        labels={weekly.weeks.map((week) => week.week.slice(5))}
        bars={{
          label: "周跑量",
          colorKey: "series1",
          data: weekly.weeks.map((week) => week.actual_distance_m / 1000),
          format: (value) => `${value.toFixed(1)} km`,
        }}
        emptyMessage="该时间范围暂无周跑量数据"
      />
    </PageCard>
  );
}
