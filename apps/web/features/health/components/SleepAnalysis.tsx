"use client";

import { useRef, useMemo } from "react";
import * as echarts from "echarts/core";
import { BarChart, LineChart } from "echarts/charts";
import { GridComponent, LegendComponent, MarkLineComponent, TooltipComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import { useChartConfig, type ChartConfig } from "@shared/hooks/useChartConfig";
import { useECharts } from "@shared/hooks/useECharts";
import { Card } from "@shared/ui/Card";
import { Badge } from "@shared/ui/Badge";
import { EmptyState } from "@shared/ui/EmptyState";
import { EMPTY_LABEL, NO_VALUE } from "@shared/lib/use-data-state";
import { formatDuration } from "@shared/lib/format";
import type { WellnessPoint } from "@features/health/hooks/useWellness";
import { SLEEP_TARGET_SECS, cumulativeSleepDebt, avg } from "./recovery";

echarts.use([BarChart, LineChart, GridComponent, LegendComponent, TooltipComponent, MarkLineComponent, CanvasRenderer]);

interface SleepAnalysisProps {
  /** Wellness points for at least the last 7 days (older points used for the trend). */
  data: WellnessPoint[];
  className?: string;
}

/** Build mini ECharts option for sleep duration + score dual-axis trend (last 28 days for readability). */
function buildOption(data: WellnessPoint[], chartConfig: ChartConfig): echarts.EChartsCoreOption {
  const c = chartConfig.colors;
  const recent = data.slice(-28);
  const days = recent.map((p) => p.day.slice(5));
  const hours = recent.map((p) => (p.sleep_secs ? +(p.sleep_secs / 3600).toFixed(1) : null));
  const scores = recent.map((p) => (p.sleep_score != null ? Math.round(p.sleep_score) : null));
  return {
    legend: { data: ["睡眠时长", "睡眠评分"], top: 0, textStyle: { color: c.textSecondary, fontSize: 11 } },
    grid: { left: 6, right: 8, top: 44, bottom: 8, containLabel: true },
    xAxis: {
      data: days,
      axisLabel: { hideOverlap: true, fontSize: 10 },
    },
    yAxis: [
      {
        type: "value",
        name: "h",
        nameTextStyle: { color: c.textMuted, fontSize: 10 },
      },
      {
        type: "value",
        name: "分",
        nameTextStyle: { color: c.textMuted, fontSize: 10 },
        axisLine: { show: false },
        splitLine: { show: false },
        axisLabel: { color: c.textMuted, fontSize: 10 },
        min: 0,
        max: 100,
      },
    ],
    series: [
      {
        name: "睡眠时长",
        type: "bar",
        barMaxWidth: 10,
        data: hours,
        itemStyle: { color: c.sleep, borderRadius: [3, 3, 0, 0] },
        markLine: {
          silent: true,
          symbol: "none",
          lineStyle: { color: c.textMuted, type: "dashed", width: 1 },
          data: [
            {
              yAxis: +(SLEEP_TARGET_SECS / 3600).toFixed(1),
              label: { formatter: "目标 7h", color: c.textMuted, fontSize: 10, position: "insideStartTop" },
            },
          ],
        },
      },
      {
        name: "睡眠评分",
        type: "line",
        yAxisIndex: 1,
        data: scores,
        smooth: true,
        connectNulls: true,
        showSymbol: false,
        lineStyle: { width: 1.5, color: c.success, opacity: 0.75 },
        itemStyle: { color: c.success },
      },
    ],
  };
}

/**
 * Sleep analysis section: last night + 7-day baseline + cumulative sleep debt
 * + small dual-axis trend chart (duration + score).
 */
export function SleepAnalysis({ data, className = "" }: SleepAnalysisProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartConfig = useChartConfig();
  const sortedData = useMemo(() => [...data].sort((a, b) => a.day.localeCompare(b.day)), [data]);
  useECharts(containerRef, () => buildOption(sortedData, chartConfig), [sortedData, chartConfig], {
    chartConfig,
  });

  const stats = useMemo(() => {
    const validSleep = sortedData.filter((p) => p.sleep_secs != null && p.sleep_secs > 0);
    const last = validSleep.at(-1);
    const lastScore = [...sortedData].reverse().find((p) => p.sleep_score != null);
    const anchorDay = sortedData.at(-1)?.day ?? null;
    const cutoffDay = anchorDay
      ? new Date(Date.parse(`${anchorDay}T00:00:00Z`) - 6 * 86400000).toISOString().slice(0, 10)
      : null;
    const recent = cutoffDay
      ? sortedData.filter((p) => p.day >= cutoffDay && p.day <= anchorDay!)
      : sortedData.slice(-7);
    const sleepValues = recent.map((p) => (p.sleep_secs != null && p.sleep_secs > 0 ? p.sleep_secs : null));
    const avgSecs = avg(sleepValues);
    const avgScore = avg(recent.map((p) => p.sleep_score));
    const debt = cumulativeSleepDebt(sleepValues);
    const debtNights = sleepValues.filter((v) => v != null).length;
    return { last, lastScore, avgSecs, avgScore, debt, debtNights };
  }, [sortedData]);

  const debtHours = stats.debt / 3600;
  const debtPerNight = stats.debtNights > 0 ? debtHours / stats.debtNights : 0;
  const debtVariant = debtVariantFromHours(debtHours);
  const hasData = data.some((p) => (p.sleep_secs != null && p.sleep_secs > 0) || p.sleep_score != null);

  return (
    <Card padding="md" className={className}>
      <header className="mb-4 flex items-baseline justify-between">
        <h3 className="flex items-center gap-2 text-caption1 font-semibold text-text-secondary">
          <span aria-hidden="true" className="h-3.5 w-1 shrink-0 rounded-full bg-fill-sleep" />
          <span>睡眠分析</span>
        </h3>
        <span className="text-caption1 text-text-muted">目标 {SLEEP_TARGET_SECS / 3600}h / 夜</span>
      </header>

      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 md:grid-cols-4">
        <SleepStat
          label="昨晚睡眠"
          value={stats.last?.sleep_secs != null ? formatDuration(stats.last.sleep_secs) : NO_VALUE}
          hint={stats.last ? stats.last.day.slice(5) : undefined}
        />
        <SleepStat
          label="7日均值"
          value={stats.avgSecs != null ? formatDuration(stats.avgSecs) : NO_VALUE}
          hint="最近7日"
        />
        <SleepStat
          label="睡眠评分"
          value={stats.lastScore?.sleep_score != null ? `${Math.round(stats.lastScore.sleep_score)}` : NO_VALUE}
          hint={stats.avgScore != null ? `7日均 ${Math.round(stats.avgScore)}` : undefined}
        />
        <div className="flex flex-col gap-1">
          <span className="text-caption1 text-text-secondary">7日睡眠负债</span>
          <div className="flex flex-wrap items-baseline gap-1.5">
            <span className="whitespace-nowrap font-mono text-title3 font-bold tabular-nums text-text-primary sm:text-title1">
              {stats.debtNights > 0 ? debtHours.toFixed(1) : NO_VALUE}
              {stats.debtNights > 0 ? (
                <span className="ml-1 font-sans text-caption1 font-normal text-text-muted">h</span>
              ) : null}
            </span>
            {stats.debtNights > 0 ? (
              <Badge variant={debtVariant} className="ml-auto shrink-0">
                {debtHours >= 4 ? "高" : debtHours >= 2 ? "中" : "低"}
              </Badge>
            ) : null}
          </div>
          {stats.debtNights > 0 ? (
            <span className="text-caption1 text-text-muted">
              平均 {debtPerNight.toFixed(1)}h / 夜
            </span>
          ) : null}
        </div>
      </div>

      <div className="relative">
        <div ref={containerRef} className="mt-3 h-[175px] w-full sm:mt-4 sm:h-[190px]" data-testid="sleep-trend-chart" />
        {!hasData && (
          <div className="absolute inset-0 flex items-center justify-center bg-surface-card">
            <EmptyState title={EMPTY_LABEL} />
          </div>
        )}
      </div>
    </Card>
  );
}

function SleepStat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-caption1 text-text-secondary">{label}</span>
      <span className="font-mono text-title3 font-bold tabular-nums text-text-primary sm:text-title1">{value}</span>
      {hint ? <span className="text-caption1 text-text-muted">{hint}</span> : null}
    </div>
  );
}

function debtVariantFromHours(hours: number): "success" | "warning" | "error" {
  if (hours >= 4) return "error";
  if (hours >= 2) return "warning";
  return "success";
}
