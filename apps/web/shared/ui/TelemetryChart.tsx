"use client";

import { useMemo } from "react";
import dynamic from "next/dynamic";
import { useChartConfig } from "@shared/hooks/useChartConfig";
import { ChartFrame, type ChartHeight, type ChartLegendEntry } from "@shared/ui/ChartFrame";
import { Skeleton } from "@shared/ui/Skeleton";
import { buildTelemetrySummary } from "@shared/ui/telemetry-chart-summary";
import { scrubPointIndex, scrubValueLabel } from "@shared/lib/chart-scrub";
import {
  resolveSeriesColor,
  type TelemetryBarSeries,
  type TelemetryLineSeries,
  type TelemetryReferenceBand,
} from "@shared/ui/telemetry-chart-types";

const TelemetryCanvas = dynamic(
  () => import("@shared/ui/TelemetryCanvas").then((m) => m.TelemetryCanvas),
  {
    ssr: false,
    loading: () => <Skeleton variant="rectangular" height="100%" className="h-full w-full" />,
  },
);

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
  /** One of the three plot heights; a raw pixel height is no longer accepted. */
  readonly height?: ChartHeight;
  /** A conclusion, not a metric name. */
  readonly title?: string;
  readonly subtitle?: string;
  readonly provenance?: string;
  readonly emptyMessage?: string;
  readonly testId?: string;
}

/**
 * Chart frame + lazy ECharts adapter.
 *
 * `ChartFrame` owns the fixed-height plot box, legend, empty state and
 * accessible `ChartDataSummary`; ECharts loads dynamically inside that fixed
 * box only when there is data to draw, eliminating CLS and keeping ECharts out
 * of non-chart pages.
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
  height = "standard",
  title,
  subtitle,
  provenance,
  emptyMessage = "该时间范围暂无数据",
  testId,
}: TelemetryChartProps) {
  const chartConfig = useChartConfig();

  const hasData = useMemo(() => {
    const lineHas = lines.some((l) => l.data.some((v) => v != null && Number.isFinite(v)));
    const barHas = Boolean(bars?.data.some((v) => v != null && Number.isFinite(v) && v > 0));
    return (lineHas || barHas) && labels.length > 0;
  }, [lines, bars, labels]);

  const summaryItems = useMemo(
    () => buildTelemetrySummary(lines, bars, labels),
    [lines, bars, labels],
  );
  const accessibleLabel = title ?? lines[0]?.label ?? bars?.label ?? "趋势图";
  const scrubLabel = useMemo(() => {
    const series = [...(bars ? [bars] : []), ...lines];
    return (ratio: number) => {
      const index = scrubPointIndex(ratio, labels.length);
      const readings = series.flatMap((item) => {
        const value = item.data[index];
        if (value == null || !Number.isFinite(value)) return [];
        const text = item.format ? item.format(value) : String(value);
        return [scrubValueLabel(item.label, text)];
      });
      return `${labels[index] ?? ""} ${readings.join("，")}`.trim();
    };
  }, [bars, lines, labels]);

  /** Every series, with its latest reading — the legend ECharts had switched off. */
  const legend = useMemo<ChartLegendEntry[]>(() => {
    const entries: ChartLegendEntry[] = [];
    const lastIndex = (data: readonly (number | null)[]) => {
      for (let i = data.length - 1; i >= 0; i -= 1) {
        if (data[i] != null && Number.isFinite(data[i])) return i;
      }
      return -1;
    };
    if (bars) {
      const at = lastIndex(bars.data);
      entries.push({
        label: bars.label,
        color: resolveSeriesColor(chartConfig.colors, bars.colorKey),
        lineStyle: "bar",
        value: at >= 0 && bars.data[at] != null
          ? (bars.format ? bars.format(bars.data[at]!) : bars.data[at]!.toFixed(1))
          : undefined,
      });
    }
    for (const line of lines) {
      const at = lastIndex(line.data);
      entries.push({
        label: line.label,
        color: resolveSeriesColor(chartConfig.colors, line.colorKey),
        lineStyle: line.lineStyle ?? "solid",
        value: at >= 0 && line.data[at] != null
          ? (line.format ? line.format(line.data[at]!) : line.data[at]!.toFixed(1))
          : undefined,
      });
    }
    return entries;
  }, [lines, bars, chartConfig.colors]);

  return (
    <ChartFrame
      ariaLabel={accessibleLabel}
      title={title ?? legend[0]?.label ?? "趋势"}
      subtitle={subtitle}
      height={height}
      legend={legend.length > 1 ? legend : undefined}
      empty={hasData ? undefined : emptyMessage}
      provenance={provenance}
      summary={summaryItems}
      scrubLabel={scrubLabel}
      testId={testId}
    >
      {hasData ? (
        <TelemetryCanvas
          labels={labels}
          lines={lines}
          bars={bars}
          referenceBand={referenceBand}
          markZeroLine={markZeroLine}
          invertY={invertY}
          yScale={yScale}
          yMin={yMin}
          yMax={yMax}
          formatYTick={formatYTick}
        />
      ) : null}
    </ChartFrame>
  );
}
