import * as echarts from "echarts/core";
import type { EChartsCoreOption } from "echarts/core";
import { BarChart, LineChart } from "echarts/charts";
import {
  GridComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  TooltipComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import { v7DarkTheme, v7LightTheme } from "@shared/lib/chart-preset";
import { withAlpha, type ChartColors } from "@shared/lib/chart-tokens";
import type { ChartSummaryItem } from "@shared/ui/ChartDataSummary";
import {
  resolveSeriesColor,
  type TelemetryBarSeries,
  type TelemetryColorKey,
  type TelemetryLineSeries,
  type TelemetryReferenceBand,
} from "@shared/ui/telemetry-chart-types";

export type {
  TelemetryBarSeries,
  TelemetryColorKey,
  TelemetryLineSeries,
  TelemetryReferenceBand,
};
export { resolveSeriesColor };

let echartsRegistered = false;

export function ensureTelemetryECharts(): void {
  if (echartsRegistered) return;
  echarts.use([
    LineChart,
    BarChart,
    GridComponent,
    TooltipComponent,
    LegendComponent,
    MarkLineComponent,
    MarkAreaComponent,
    CanvasRenderer,
  ]);
  echarts.registerTheme("v7-light", v7LightTheme);
  echarts.registerTheme("v7-dark", v7DarkTheme);
  echartsRegistered = true;
}

export interface TelemetryOptionParams {
  readonly colors: ChartColors;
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

function buildTooltipFormatter(lines: readonly TelemetryLineSeries[], bars?: TelemetryBarSeries) {
  return (params: unknown) => {
    const list = Array.isArray(params) ? params : [params];
    const first = list[0] as { axisValueLabel?: string } | undefined;
    const header = first?.axisValueLabel
      ? `<div style="margin-bottom:4px;font-weight:600">${first.axisValueLabel}</div>`
      : "";
    const rows = list
      .map((item) => {
        const p = item as { seriesName?: string; value?: number | null; marker?: string };
        if (p.value == null || !Number.isFinite(p.value)) return "";
        const lineDef = lines.find((l) => l.label === p.seriesName);
        const fmt = lineDef?.format ?? (bars?.label === p.seriesName ? bars?.format : undefined);
        const txt = fmt ? fmt(p.value) : p.value.toFixed(1);
        return `<div style="display:flex;justify-content:space-between;gap:14px"><span>${p.marker ?? ""}${p.seriesName ?? ""}</span><span style="font-variant-numeric:tabular-nums;font-weight:600">${txt}</span></div>`;
      })
      .filter(Boolean)
      .join("");
    return header + rows;
  };
}

export function buildTelemetryOption({
  colors,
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
}: TelemetryOptionParams): EChartsCoreOption {
  const hints = [...(bars ? [bars.label] : []), ...lines.map((line) => line.label)];
  const seriesList: Record<string, unknown>[] = [];

  if (bars) {
    const barColor = resolveSeriesColor(colors, bars.colorKey ?? "dataEmphasis");
    seriesList.push({
      id: bars.id ?? `bar-${bars.label}`,
      name: bars.label,
      type: "bar",
      barMaxWidth: 20,
      itemStyle: {
        color: withAlpha(barColor, lines.length > 0 ? "38" : "d0"),
        borderRadius: [3, 3, 0, 0],
      },
      data: bars.data,
    });
  }

  lines.forEach((line, idx) => {
    const color = resolveSeriesColor(colors, line.colorKey ?? "accent");
    const validCount = line.data.filter((v) => v != null && Number.isFinite(v)).length;
    seriesList.push({
      id: line.id ?? `line-${line.label}`,
      name: line.label,
      type: "line",
      smooth: line.smooth ?? false,
      showSymbol: validCount <= 2,
      symbol: "circle",
      symbolSize: validCount === 1 ? 8 : 5,
      connectNulls: false,
      lineStyle: { color, width: 2.25, type: line.lineStyle ?? "solid" },
      itemStyle: { color },
      areaStyle: line.area
        ? {
            origin: invertY ? ("end" as const) : markZeroLine ? 0 : ("start" as const),
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: withAlpha(color, "42") },
              { offset: 1, color: withAlpha(color, "05") },
            ]),
          }
        : undefined,
      markArea:
        idx === 0 && referenceBand
          ? {
              silent: true,
              itemStyle: { color: withAlpha(colors.success, "14") },
              data: [[{ yAxis: referenceBand.min }, { yAxis: referenceBand.max }]],
            }
          : undefined,
      markLine:
        idx === 0 && markZeroLine
          ? {
              silent: true,
              symbol: "none",
              lineStyle: { color: colors.textMuted, type: "dashed", width: 1, opacity: 0.55 },
              data: [{ yAxis: 0 }],
              label: { show: false },
            }
          : undefined,
      data: line.data,
    });
  });

  return {
    legend: {
      show: false,
      data: hints,
    },
    grid: { left: 8, right: 12, top: 12, bottom: 8, containLabel: true },
    tooltip: {
      trigger: "axis",
      triggerOn: "mousemove|click",
      confine: true,
      enterable: false,
      axisPointer: { type: "line", snap: true },
      backgroundColor: colors.surfaceRaised,
      borderColor: colors.borderDefault,
      borderWidth: 1,
      textStyle: { color: colors.textPrimary, fontSize: 12 },
      formatter: buildTooltipFormatter(lines, bars),
    },
    xAxis: {
      type: "category",
      boundaryGap: lines.length === 0 && Boolean(bars),
      data: [...labels],
      axisLine: { lineStyle: { color: colors.borderSubtle } },
      axisLabel: { color: colors.textMuted, fontSize: 11, hideOverlap: true },
    },
    yAxis: {
      type: "value",
      inverse: invertY,
      scale: yScale,
      min:
        yMin ??
        (yScale
          ? (v: { min: number; max: number }) => {
              const pad = v.max > v.min ? (v.max - v.min) * 0.15 : Math.max(0.05, Math.abs(v.min) * 0.05);
              return v.min - pad;
            }
          : undefined),
      max:
        yMax ??
        (yScale
          ? (v: { min: number; max: number }) => {
              const pad = v.max > v.min ? (v.max - v.min) * 0.15 : Math.max(0.05, Math.abs(v.max) * 0.05);
              return v.max + pad;
            }
          : undefined),
      splitLine: { lineStyle: { color: colors.borderSubtle, type: "dashed", opacity: 0.65 } },
      axisLabel: { color: colors.textMuted, fontSize: 11, formatter: formatYTick },
    },
    series: seriesList,
  };
}

export function buildTelemetrySummary(
  lines: readonly TelemetryLineSeries[],
  bars: TelemetryBarSeries | undefined,
  labels: readonly string[],
): ChartSummaryItem[] {
  const candidates = [
    ...lines.map((l) => ({ label: l.label, data: l.data, format: l.format })),
    ...(bars ? [{ label: bars.label, data: bars.data, format: bars.format }] : []),
  ];

  const items: ChartSummaryItem[] = [];
  for (const s of candidates) {
    const valid = s.data
      .map((val, idx) => ({ val, idx }))
      .filter((e): e is { val: number; idx: number } => e.val != null && Number.isFinite(e.val));
    if (valid.length === 0) continue;
    const fmt = s.format ?? ((v: number) => v.toFixed(1));
    let turning: string | null = null;
    if (valid.length >= 3) {
      let best = -1;
      let maxSwing = 0;
      for (let i = 1; i < valid.length - 1; i += 1) {
        const d1 = valid[i]!.val - valid[i - 1]!.val;
        const d2 = valid[i + 1]!.val - valid[i]!.val;
        if ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) {
          const swing = Math.abs(d1) + Math.abs(d2);
          if (swing > maxSwing) {
            maxSwing = swing;
            best = i;
          }
        }
      }
      if (best > 0) {
        const lbl = labels[valid[best]!.idx];
        turning = `${lbl ? `${lbl} ` : ""}${fmt(valid[best]!.val)}`;
      }
    }
    items.push({
      label: s.label,
      start: fmt(valid[0]!.val),
      turning,
      end: fmt(valid[valid.length - 1]!.val),
      points: valid.length,
    });
  }
  return items;
}
