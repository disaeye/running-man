"use client";

import { useRef } from "react";
import { useChartConfig } from "@shared/hooks/useChartConfig";
import { useECharts } from "@shared/hooks/useECharts";
import {
  buildTelemetryOption,
  ensureTelemetryECharts,
  type TelemetryBarSeries,
  type TelemetryLineSeries,
  type TelemetryReferenceBand,
} from "@shared/ui/telemetry-chart-options";

export interface TelemetryCanvasProps {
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
}

/**
 * ECharts-backed canvas adapter loaded lazily by `TelemetryChart` so pages
 * without active charts never pull ECharts into their initial bundle.
 */
export function TelemetryCanvas({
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
}: TelemetryCanvasProps) {
  ensureTelemetryECharts();
  const containerRef = useRef<HTMLDivElement>(null);
  const chartConfig = useChartConfig();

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
    [
      chartConfig.colors,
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
    ],
    { chartConfig },
  );

  return <div ref={containerRef} className="h-full w-full" />;
}
