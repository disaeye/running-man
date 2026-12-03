"use client";

import { useMemo, useRef } from "react";
import { useChartConfig } from "@shared/hooks/useChartConfig";
import { useECharts } from "@shared/hooks/useECharts";
import { ChartDataSummary } from "@shared/ui/ChartDataSummary";
import { buildTelemetrySummary } from "@shared/ui/telemetry-chart-summary";
import {
  buildTelemetryOption,
  ensureTelemetryECharts,
  resolveSeriesColor,
  type TelemetryBarSeries,
  type TelemetryLineSeries,
  type TelemetryReferenceBand,
} from "@shared/ui/telemetry-chart-options";

interface TelemetryChartProps {
  readonly labels: readonly string[];
  readonly lines?: readonly TelemetryLineSeries[];
  readonly bars?: TelemetryBarSeries;
  readonly referenceBand?: TelemetryReferenceBand;
  readonly markZeroLine?: boolean;
  readonly invertY?: boolean;
  readonly yScale?: boolean;
  readonly yMin?: number;
  readonly yMax?: number;
  readonly formatYTick?: (value: number) => string;
  readonly height?: number;
  readonly provenance?: string;
  readonly emptyMessage?: string;
  readonly testId?: string;
}

/**
 * 全站唯一 ECharts 遥测图表原语。
 * 内置顶部最新读数栏、安全参考带、响应式画布与无障碍数据摘要。
 */
export function TelemetryChart({
  labels,
  lines = [],
  bars,
  referenceBand,
  markZeroLine = false,
  invertY = false,
  yScale = false,
  yMin,
  yMax,
  formatYTick,
  height = 240,
  provenance,
  emptyMessage = "该时间范围暂无数据",
  testId,
}: TelemetryChartProps) {
  ensureTelemetryECharts();
  const containerRef = useRef<HTMLDivElement>(null);
  const chartConfig = useChartConfig();

  const hasData = useMemo(() => {
    const lineHas = lines.some((l) => l.data.some((v) => v != null && Number.isFinite(v)));
    const barHas = Boolean(bars?.data.some((v) => v != null && Number.isFinite(v) && v > 0));
    return (lineHas || barHas) && labels.length > 0;
  }, [lines, bars, labels]);

  useECharts(
    containerRef,
    () =>
      buildTelemetryOption({
        colors: chartConfig.colors,
        labels,
        lines,
        bars,
        referenceBand,
        markZeroLine,
        invertY,
        yScale,
        yMin,
        yMax,
        formatYTick,
      }),
    [chartConfig.colors, labels, lines, bars, referenceBand, markZeroLine, invertY, yScale, yMin, yMax, formatYTick],
    { chartConfig },
  );

  const summaryItems = useMemo(
    () => buildTelemetrySummary(lines, bars, labels),
    [lines, bars, labels],
  );

  const latestHeader = useMemo(() => {
    const firstSeries = lines[0] ?? (bars ? { label: bars.label, data: bars.data, colorKey: bars.colorKey, format: bars.format } : null);
    if (!firstSeries) return null;
    let lastIdx = -1;
    for (let i = firstSeries.data.length - 1; i >= 0; i -= 1) {
      if (firstSeries.data[i] != null && Number.isFinite(firstSeries.data[i])) {
        lastIdx = i;
        break;
      }
    }
    if (lastIdx < 0) return null;
    const latestValues = lines
      .map((l) => {
        const val = l.data[lastIdx];
        if (val == null || !Number.isFinite(val)) return null;
        return {
          label: l.label,
          text: l.format ? l.format(val) : val.toFixed(1),
          color: resolveSeriesColor(chartConfig.colors, l.colorKey ?? "accent"),
          lineStyle: l.lineStyle ?? "solid",
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    const barEntry =
      bars && bars.data[lastIdx] != null && Number.isFinite(bars.data[lastIdx])
        ? [
            {
              label: bars.label,
              text: bars.format ? bars.format(bars.data[lastIdx]!) : bars.data[lastIdx]!.toFixed(1),
              color: resolveSeriesColor(chartConfig.colors, bars.colorKey ?? "dataEmphasis"),
              lineStyle: "bar" as const,
            },
          ]
        : [];
    return {
      at: labels[lastIdx] ?? "",
      entries: [...barEntry, ...latestValues],
    };
  }, [lines, bars, labels, chartConfig]);

  if (!hasData) {
    return (
      <div
        data-testid={testId}
        style={{ height }}
        className="flex items-center justify-center rounded-lg bg-surface-overlay/60 text-caption1 text-text-muted"
      >
        {emptyMessage}
      </div>
    );
  }

  return (
    <div data-testid={testId} className="space-y-2">
      {latestHeader && (latestHeader.entries.length > 0 || referenceBand?.label) ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-caption1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {latestHeader.at ? <span className="num text-text-muted">{latestHeader.at}</span> : null}
            {latestHeader.entries.map((entry) => (
              <span key={entry.label} className="num inline-flex items-center gap-1.5 text-text-primary">
                {entry.lineStyle === "dashed" || entry.lineStyle === "dotted" ? (
                  <span
                    aria-hidden="true"
                    className={`w-3.5 shrink-0 border-t-2 ${
                      entry.lineStyle === "dotted" ? "border-dotted" : "border-dashed"
                    }`}
                    style={{ borderColor: entry.color }}
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className={`shrink-0 ${
                      entry.lineStyle === "bar" ? "size-2 rounded-xs" : "size-2 rounded-full"
                    }`}
                    style={{ backgroundColor: entry.color }}
                  />
                )}
                <span>{entry.label}</span>
                <span className="font-semibold">{entry.text}</span>
              </span>
            ))}
          </div>
          {referenceBand?.label ? (
            <span className="text-caption1 font-medium text-success">{referenceBand.label}</span>
          ) : null}
        </div>
      ) : null}

      <div ref={containerRef} style={{ height }} className="w-full" />

      {provenance || summaryItems.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          {provenance ? <p className="text-caption1 text-text-muted">{provenance}</p> : <span />}
          {summaryItems.length > 0 ? <ChartDataSummary items={summaryItems} /> : null}
        </div>
      ) : null}
    </div>
  );
}
