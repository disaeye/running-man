"use client";

import { useMemo } from "react";
import { PageCard } from "@shared/ui/Card";
import { Badge } from "@shared/ui/Badge";
import { TelemetryChart } from "@shared/ui/TelemetryChart";
import { usePmcData } from "@features/pmc/hooks/usePmcData";
import { useCalendarEvents } from "@features/calendar/hooks/useCalendarEvents";
import { activityLocalDay } from "@shared/lib/training-day";

function shiftDay(day: string, amount: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

export function GoalLoadForecast({ today, targetDate, timezone }: { today: string; targetDate: string | null; timezone: string }) {
  const from = shiftDay(today, -42);
  const to = targetDate && targetDate > today ? targetDate : shiftDay(today, 28);
  const pmc = usePmcData(from, today);
  const events = useCalendarEvents(shiftDay(today, 1), to);

  const future = useMemo(() => {
    const latest = pmc.data.at(-1);
    if (!latest) return [];
    let ctl = latest.ctl;
    const loads = new Map<string, number>();
    for (const event of events.events) {
      if (event.status === "deleted" || event.done || event.predicted_tss == null) continue;
      const day = activityLocalDay(event.start_time, timezone);
      loads.set(day, (loads.get(day) ?? 0) + event.predicted_tss);
    }
    const result: number[] = [];
    let day = today;
    while (day <= to && result.length < 366) {
      day = shiftDay(day, 1);
      const tss = loads.get(day) ?? 0;
      ctl += (tss - ctl) / 42;
      result.push(ctl);
    }
    return result;
  }, [events.events, pmc.data, timezone, today, to]);

  const forecastLabels = useMemo(() => {
    const history = pmc.data.map((point) => point.day);
    const days = [...history];
    let day = today;
    while (day <= to && days.length < history.length + 366) {
      day = shiftDay(day, 1);
      days.push(day);
    }
    return days.map((value) => value.slice(5));
  }, [pmc.data, today, to]);

  const futureSeries = useMemo(() => {
    if (future.length === 0 || pmc.data.length === 0) return [];
    const futureOffset = Math.max(0, pmc.data.length - 1);
    return [
      ...Array<number | null>(futureOffset).fill(null),
      pmc.data.at(-1)!.ctl,
      ...future,
    ];
  }, [future, pmc.data]);

  const plannedFuture = events.events.filter(
    (event) => event.status !== "deleted" && !event.done && activityLocalDay(event.start_time, timezone) > today,
  );
  const plannedDistanceKm = plannedFuture.reduce((sum, event) => sum + (event.predicted_distance_m ?? 0), 0) / 1000;
  const plannedTssDays = plannedFuture.filter((event) => (event.predicted_tss ?? 0) >= 80).length;
  const missingTss = plannedFuture.some((event) => event.predicted_tss == null);

  return (
    <PageCard
      title="预计负荷走势"
      subtitle="历史体能/状态与未来计划推演"
      className="h-full"
      action={<Badge variant="warning">规划预测</Badge>}
    >
      {!pmc.data.length ? (
        <p className="py-10 text-subheadline text-text-muted">尚无负荷记录，无法推演。</p>
      ) : (
        <div className="space-y-3">
          <TelemetryChart
            height={220}
            markZeroLine
            labels={forecastLabels}
            lines={[
              { data: pmc.data.map((point) => point.ctl), colorKey: "ctl", label: "CTL 体能", format: (v) => v.toFixed(1) },
              { data: pmc.data.map((point) => point.tsb), colorKey: "tsb", label: "TSB 状态", format: (v) => v.toFixed(1) },
              { data: futureSeries, colorKey: "ctl", lineStyle: "dashed", label: "计划 CTL 推演", format: (v) => v.toFixed(1) },
            ]}
          />
          <p className="text-caption1 text-text-muted">
            {future.length ? "虚线按已保存计划的预计 TSS 计算，未安排日期按休息处理。" : "尚无未来计划负荷，当前仅展示历史记录。"}
            {missingTss ? " 部分课表未估算负荷，推演偏低。" : ""}
          </p>
          <div className="flex flex-wrap items-center gap-2 border-t border-border-subtle pt-2.5 text-caption1">
            <Badge variant={plannedTssDays > 0 ? "accent" : "neutral"}>
              {plannedTssDays ? `${plannedTssDays} 节高强度课` : "课表未标记高强度"}
            </Badge>
            <Badge variant={plannedFuture.length > 0 ? "neutral" : "warning"}>
              {plannedFuture.length ? `未来 ${plannedFuture.length} 课 · ${plannedDistanceKm.toFixed(0)} km` : "计划未覆盖未来训练"}
            </Badge>
            <Badge variant={targetDate ? "success" : "neutral"}>
              {targetDate ? "比赛日已纳入推演" : "未设置减量日期"}
            </Badge>
          </div>
        </div>
      )}
    </PageCard>
  );
}
